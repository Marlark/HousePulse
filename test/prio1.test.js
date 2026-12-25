'use strict';

/**
 * The battery figures of the day summary, the "EV charging from the home battery" flow card, the
 * charge history, the month and year totals and the settings page's overview.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const ChargeLog = require('../lib/ChargeLog');
const PeriodTotals = require('../lib/PeriodTotals');
const { setupChecklist } = require('../lib/SetupCheck');
const FlowLogic = require('../widgets/energy_flow_dash/public/js/flow-logic');

delete process.env.DEBUG;

const MIN = 60 * 1000;
// Noon in Stockholm, on a whole hour.
const NOON = Date.parse('2026-06-15T10:00:00Z');
const near = (actual, expected, margin, message) => assert.ok(
  Math.abs(actual - expected) <= margin, `${message || ''} ${actual} is not within ${margin} of ${expected}`,
);

afterEach(() => mock.timers.reset());

const device = (id, capabilities) => new FakeDevice({ id, name: id, capabilities });

async function setUp({ ev = true } = {}) {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = [
    device('grid', { measure_power: 0 }),
    device('sun', { measure_power: 0 }),
    device('bat', { measure_power: 0, measure_battery: 40 }),
    device('car', { measure_power: 0 }),
  ];
  const world = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: ['sun'], battery: ['bat'], ev: ev ? ['car'] : [], invert: {},
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'bat', 'car'], split });
  await flush();

  let last = {};
  const report = (powers) => {
    last = { ...last, ...powers };
    for (const [id, value] of Object.entries(last)) world.devices[id].report('measure_power', value, new Date());
  };
  /** `minutes` of the given powers, reported and ticked every minute. */
  const pass = async (minutes, powers = {}) => {
    for (let m = 0; m < minutes; m++) {
      report(powers);
      mock.timers.tick(MIN);
      world.app.onTick();
    }
    await flush();
  };
  const fired = (id) => world.flowTriggers.filter((f) => f.id === id);
  return {
    ...world, split, pass, report, fired,
  };
}

/* ---------------- The settings page's overview ---------------- */

test('the overview lists each followed source, its kWh source and last value, and what is missing', async () => {
  const { app, pass } = await setUp({ ev: false });
  await pass(2, {
    grid: 500, sun: 1000, bat: 0, car: 0,
  });
  const setup = app.getSetup();
  assert.strictEqual(setup.configured, true);
  const [grid] = setup.roles.find((r) => r.role === 'grid').sources;
  assert.strictEqual(grid.name, 'grid');
  assert.strictEqual(grid.power, 'measure_power');
  assert.deepStrictEqual(grid.energy, [{ label: 'bought', meter: null }, { label: 'sold', meter: null }]);
  assert.strictEqual(grid.lastAt, Date.now() - MIN, 'the report just before the last tick');
  const ok = Object.fromEntries(setup.checklist.map((c) => [c.id, c.ok]));
  assert.deepStrictEqual(ok, {
    grid: true, solar: true, ev: false, battery: true, capacity: false, voltage: false, current: false,
  });
});

test('the last value is when the device measured it, not when the app read it', async () => {
  const { app } = await setUp();
  const watcher = app.watchers.get('grid');
  const measured = new Date(NOON - 48 * 60 * MIN);
  watcher.device.capabilitiesObj.measure_power.lastUpdated = measured.toISOString();
  watcher.received.set('measure_power', { value: 0, at: NOON, seeded: true });
  assert.strictEqual(app.lastReported(watcher, 'measure_power'), measured.getTime());
});

test('the checklist warns when the solar value produces at night', () => {
  const overview = { roles: [], meters: [] };
  assert.ok(!setupChecklist(overview).some((c) => c.id === 'solarNight' || c.id === 'capacity'));
  assert.deepStrictEqual(setupChecklist(overview, { solarAtNight: true }).at(-1), { id: 'solarNight', ok: false });
});

/* ---------------- Charge history ---------------- */

test('a finished charge is listed with its times, energy and solar share, and survives a restart', async () => {
  const { app, pass } = await setUp();
  await pass(60, {
    grid: 1000, sun: 5000, bat: 0, car: 5000,
  });
  assert.deepStrictEqual(app.getHistory().charges, [], 'still charging');
  await pass(20, {
    grid: 300, sun: 0, bat: 0, car: 0,
  });
  const [charge, ...more] = app.getHistory().charges;
  assert.deepStrictEqual(more, []);
  near(charge.kwh, 5, 0.2);
  near(charge.solarShare, 0.83, 0.03);
  near(charge.endedAt - charge.startedAt, 60 * MIN, 2 * MIN);
  app.saveState();
  assert.deepStrictEqual(new ChargeLog({ data: app.homey.settings.get('chargeLog') }).list(), app.chargeLog.list());
});

test('the charge list keeps the newest 20 and drops broken rows', () => {
  const log = new ChargeLog({ data: [{ startedAt: 1, endedAt: 2, kwh: 'x' }, null] });
  assert.deepStrictEqual(log.list(), []);
  for (let i = 1; i <= 25; i++) log.add({ startedAt: i, endedAt: i + 1, kwh: i, solarShare: null });
  assert.strictEqual(log.list().length, 20);
  assert.strictEqual(log.list()[0].kwh, 25);
  assert.strictEqual(log.list()[0].solarShare, null);
});

/* ---------------- Month and year totals ---------------- */

const day = (bought, solar = null) => ({
  bought, sold: 0, solar, ev: null,
});

test('finished days are added once; a day missed while stopped is caught up', () => {
  const totals = new PeriodTotals();
  const days = new Map([['2026-06-14', day(2, 5)], ['2026-06-15', day(3, 6)]]);
  totals.fold(days, '2026-06-15');
  totals.fold(days, '2026-06-15');
  assert.deepStrictEqual(totals.current('2026-06-15', day(1, 1)).month, {
    bought: 3, sold: 0, solar: 6, ev: null,
  });
  // The app was off for days: after a restart, both stored days are added, and only once.
  const restarted = new PeriodTotals({ data: JSON.parse(JSON.stringify(totals)) });
  days.set('2026-06-16', day(4));
  restarted.fold(days, '2026-06-20');
  const result = restarted.current('2026-06-20', null);
  assert.strictEqual(result.month.bought, 9);
  assert.strictEqual(result.year.bought, 9);
  assert.strictEqual(result.month.ev, null, 'no day had it');
  assert.strictEqual(result.since, '2026-06-14');
});

test('a new month and a new year start over; today is not counted twice', () => {
  const totals = new PeriodTotals();
  totals.fold(new Map([['2026-12-31', day(5)]]), '2027-01-01');
  const next = totals.current('2027-01-01', day(1));
  assert.strictEqual(next.month.bought, 1);
  assert.strictEqual(next.year.bought, 1);
  assert.strictEqual(totals.years.get('2026').bought, 5);
  // The clock moved back to a day already added.
  assert.strictEqual(totals.current('2026-12-31', day(5)).year.bought, 5);
});

test('the app counts month totals across midnight, and only for a widget with the followed devices', async () => {
  const { app, split, pass } = await setUp();
  await pass(14 * 60, {
    grid: 1000, sun: 0, bat: 0, car: 0,
  });
  const periods = app.periodsFor(split);
  assert.strictEqual(periods.since, '2026-06-15');
  near(periods.month.bought, 14, 0.3);
  near(periods.year.bought, 14, 0.3);
  assert.strictEqual(app.periodsFor({ ...split, grid: ['other'] }), null);
  assert.strictEqual(app.periodsFor({ ...split, ev: [] }), null);
  assert.strictEqual(app.periodsFor(null), null);
  app.saveState();
  assert.strictEqual(app.homey.settings.get('periodTotals').through, '2026-06-15');
});

/* ---------------- The day summary's battery figures ---------------- */

test('the day summary says how much of the battery went to the home and to the EV', async () => {
  const { pass, fired } = await setUp();
  await pass(60, {
    grid: 0, sun: 0, bat: -3000, car: 2000,
  });
  await pass(13 * 60, {
    grid: 300, sun: 0, bat: 0, car: 0,
  });
  const [{ tokens }] = fired('day_summary');
  near(tokens.battery_to_ev, 2, 0.15);
  near(tokens.battery_to_home, 1, 0.15);
});

/* ---------------- EV charging from the home battery ---------------- */

test('battery output: export and the EV get their part of the mix, the home the rest', () => {
  // 6 kW from the battery and 2 kW solar: half of the supply to the EV.
  const out = FlowLogic.batteryOutput(FlowLogic.energyMix({
    grid: -2000, solar: 2000, battery: -6000, ev: 4000,
  }));
  near(out.sold, 1500, 1);
  near(out.ev, 3000, 1);
  near(out.home, 1500, 1);
  assert.deepStrictEqual(FlowLogic.batteryOutput(FlowLogic.energyMix({ grid: 3000, ev: 3000, battery: 0 })), { sold: 0, ev: 0, home: 0 });
});

async function batteryCard({ watts = 1000, minutes = 3 } = {}) {
  const world = await setUp();
  const card = world.homey.flow.getTriggerCard('ev_from_battery');
  card.args = [{ watts, minutes }];
  await world.app.refreshFlowArgs('ev_from_battery');
  return world;
}

test('the card runs once after the battery has fed the EV long enough, and again after a pause', async () => {
  const { pass, fired } = await batteryCard();
  await pass(2, {
    grid: 0, sun: 0, bat: -3000, car: 2000,
  });
  assert.strictEqual(fired('ev_from_battery').length, 0, 'not held long enough');
  await pass(10);
  const [run, ...more] = fired('ev_from_battery');
  assert.deepStrictEqual(more, [], 'once, also over many ticks');
  near(run.tokens.power, 2000, 20);
  near(run.tokens.share, 100, 1);
  assert.deepStrictEqual(run.state, { watts: 1000, minutes: 3 });

  await pass(3, { bat: 0, grid: 2000 });
  await pass(6, { bat: -3000, grid: 0 });
  assert.strictEqual(fired('ev_from_battery').length, 2);
});

test('the card stays quiet without a grid value, and when the EV charges from the grid', async () => {
  const world = await batteryCard({ minutes: 1 });
  await world.pass(10, {
    grid: 2000, sun: 0, bat: 0, car: 2000,
  });
  assert.strictEqual(world.fired('ev_from_battery').length, 0);
  world.devices.grid.setAvailable(false);
  await flush();
  assert.strictEqual(world.app.evFromBattery(), null);
});

test('at night, an inverter that reported 0 W hours ago doesn\'t silence the card', async () => {
  const world = await batteryCard({ minutes: 1 });
  world.devices.sun.report('measure_power', 0, new Date());
  // Only the grid, battery and charger report from here on.
  for (let m = 0; m < 45; m++) {
    for (const [id, value] of [['grid', 0], ['bat', -3000], ['car', 2000]]) {
      world.devices[id].report('measure_power', value, new Date());
    }
    mock.timers.tick(MIN);
    world.app.onTick();
  }
  await flush();
  near(world.app.evFromBattery().watts, 2000, 20);
  assert.strictEqual(world.fired('ev_from_battery').length, 1);
});

test('a charger value larger than everything flowing in is not believed', async () => {
  const world = await batteryCard({ minutes: 1 });
  await world.pass(5, {
    grid: 0, sun: 0, bat: -2000, car: 7000,
  });
  assert.strictEqual(world.app.evFromBattery(), null);
  assert.strictEqual(world.fired('ev_from_battery').length, 0);
});

test('every tag of the new card is sent', async () => {
  const { pass, fired } = await batteryCard({ minutes: 1 });
  await pass(5, {
    grid: 0, sun: 0, bat: -3000, car: 2000,
  });
  const card = require('../.homeycompose/flow/triggers/ev_from_battery.json');
  assert.deepStrictEqual(Object.keys(fired('ev_from_battery')[0].tokens).sort(), card.tokens.map((t) => t.name).sort());
});

test('the EV from battery condition accepts a 20 minute old grid value, the trigger does not', async () => {
  const world = await batteryCard();
  await world.pass(2, {
    grid: 0, sun: 0, bat: -3000, car: 2000,
  });
  mock.timers.tick(20 * MIN);
  for (const [id, value] of [['sun', 0], ['bat', -3000], ['car', 2000]]) {
    world.devices[id].report('measure_power', value, new Date());
  }
  assert.strictEqual(await world.flowCard('car_from_battery').run({ watts: 1000 }), true);
  assert.strictEqual(world.app.evFromBattery(), null);
});
