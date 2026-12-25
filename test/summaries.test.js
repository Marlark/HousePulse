'use strict';

/**
 * Battery trade per day, the daily summary and charging session flow cards, the 24-hour power
 * history and the virtual home meter.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const SolarSplit = require('../lib/SolarSplit');
const ChargeSession = require('../lib/ChargeSession');
const PowerHistory = require('../lib/PowerHistory');
const MeterCount = require('../lib/MeterCount');
const FlowTexts = require('../lib/FlowTexts');
const FlowLogic = require('../widgets/energy_flow_dash/public/js/flow-logic');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
// Noon in Stockholm, on a whole hour.
const NOON = Date.parse('2026-06-15T10:00:00Z');
const near = (actual, expected, margin, message) => assert.ok(
  Math.abs(actual - expected) <= margin, `${message || ''} ${actual} is not within ${margin} of ${expected}`,
);

afterEach(() => mock.timers.reset());

/* ---------------- Battery trade ---------------- */

test('a battery trading with the grid: charged from the grid and sold are counted apart', () => {
  const split = new SolarSplit({ today: () => '2026-06-15' });
  const key = split.configure({
    grid: ['g'], solar: ['s'], battery: ['b'], ev: [],
  }, 0);
  const run = (powers, from, minutes) => {
    for (let m = 0; m <= minutes; m++) {
      split.update((id) => ({ value: powers[id], ts: from + m * MIN }), from + m * MIN);
    }
  };
  run({ g: 5000, s: 0, b: 5000 }, 0, 60); // buys 5 kWh into the battery
  run({ g: -4000, s: 0, b: -5000 }, 61 * MIN, 60); // sells 4 kWh of it, 1 kWh used at home
  const totals = split.get(key, 121 * MIN);
  near(totals.batteryKwh, 5, 0.1);
  near(totals.batteryKwh - totals.batterySolarKwh, 5, 0.1, 'all from the grid');
  near(totals.batterySoldKwh, 4, 0.1);
  near(totals.batteryDischargedKwh, 5, 0.1);
  near(totals.batteryHomeKwh, 1, 0.1);
  assert.strictEqual(totals.batteryEvKwh, 0);
});

/** One hour with the same powers (W), counted minute by minute. */
function anHour(powers) {
  const split = new SolarSplit({ today: () => '2026-06-15' });
  const key = split.configure({
    grid: ['g'], solar: ['s'], battery: ['b'], ev: ['e'],
  }, 0);
  for (let m = 0; m <= 60; m++) split.update((id) => ({ value: powers[id], ts: m * MIN }), m * MIN);
  return split.get(key, 60 * MIN);
}

test('where the battery\'s output went: home, EV and grid, each its part of the mix', () => {
  // 6 kW from the battery and 2 kW solar: 4 kW to the EV, 2 kW sold, 2 kW used at home.
  const totals = anHour({
    g: -2000, s: 2000, b: -6000, e: 4000,
  });
  near(totals.batteryEvKwh, 3, 0.01);
  near(totals.batterySoldKwh, 1.5, 0.01);
  near(totals.batteryHomeKwh, 1.5, 0.01);
});

test('where the battery\'s output went: still adds up when the meters don\'t', () => {
  // More goes to the EV and the grid than comes in: nothing is left for the home.
  const totals = anHour({
    g: -3000, s: 0, b: -5000, e: 4000,
  });
  near(totals.batteryDischargedKwh, 5, 0.01);
  near(totals.batteryHomeKwh + totals.batteryEvKwh + totals.batterySoldKwh, 5, 0.01);
  assert.ok(totals.batteryHomeKwh >= 0 && totals.batteryEvKwh >= 0);
  near(totals.batterySoldKwh, 3, 0.01);
});

test('solar sold while the battery charges is not the battery\'s', () => {
  const split = new SolarSplit({ today: () => '2026-06-15' });
  const key = split.configure({
    grid: ['g'], solar: ['s'], battery: ['b'], ev: [],
  }, 0);
  for (let m = 0; m <= 60; m++) {
    split.update((id) => ({ value: { g: -2000, s: 5000, b: 2000 }[id], ts: m * MIN }), m * MIN);
  }
  const totals = split.get(key, 60 * MIN);
  assert.strictEqual(totals.batterySoldKwh, 0);
  near(totals.batteryKwh - totals.batterySolarKwh, 0, 0.001);
});

/* ---------------- The charging session ---------------- */

/** Feed a session minute by minute; returns the sessions that ended. */
function feed(charge, from, minutes, watts, solarShare = 0.5) {
  const ended = [];
  for (let m = 0; m < minutes; m++) {
    const result = charge.update({ key: 'ev', watts, solarShare }, from + m * MIN);
    if (result) ended.push(result);
  }
  return ended;
}

test('a charging session ends after 15 quiet minutes, with energy, time and solar share', () => {
  const charge = new ChargeSession();
  assert.deepStrictEqual(feed(charge, 0, 180, 6000), []);
  assert.deepStrictEqual(feed(charge, 180 * MIN, 15, 4), [], 'a pause is not the end yet');
  const [ended] = feed(charge, 195 * MIN, 3, 4);
  near(ended.kwh, 18, 0.15);
  near(ended.solarKwh, 9, 0.1);
  near(ended.durationMs, 180 * MIN, MIN);
  assert.deepStrictEqual(feed(charge, 200 * MIN, 60, 0), [], 'only once');
});

test('a short pause keeps one session; unknown values end it only after an hour', () => {
  const charge = new ChargeSession();
  feed(charge, 0, 30, 3000);
  assert.deepStrictEqual(feed(charge, 30 * MIN, 10, 0), []);
  feed(charge, 40 * MIN, 30, 3000);
  assert.deepStrictEqual(feed(charge, 70 * MIN, 55, null), []);
  const [ended] = feed(charge, 125 * MIN, 10, null);
  near(ended.kwh, 3, 0.2);
});

test('still charging after the app was off for a while: one session, not two', () => {
  const first = new ChargeSession();
  feed(first, 0, 60, 6000);
  const restarted = new ChargeSession({ data: JSON.parse(JSON.stringify(first)) });
  assert.deepStrictEqual(feed(restarted, 2 * HOUR + 30 * MIN, 30, 6000), []);
  assert.strictEqual(feed(restarted, 3 * HOUR, 30, 0).length, 1);
});

test('a charger that only reports changes keeps its session through hours of silence', async () => {
  const { devices, app, fired } = await setUp();
  devices.car.report('measure_power', 3700, new Date());
  for (let m = 0; m < 120; m++) {
    devices.grid.report('measure_power', 4000, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  assert.strictEqual(fired('charge_done').length, 0);
  near(app.charge.toJSON().kwh, 7.4, 0.2);
});

test('a battery chosen only for its charge level has no battery trade', async () => {
  const { app, split } = await setUp();
  await app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid', 'sun', 'bat|measure_battery'], split: { ...split, battery: ['bat|measure_battery'] },
  });
  await flush();
  assert.strictEqual(app.todayFigures().batteryCharged, null);
});

test('a plug-in test is no session', () => {
  const charge = new ChargeSession();
  feed(charge, 0, 5, 2000);
  assert.deepStrictEqual(feed(charge, 5 * MIN, 30, 0), []);
  assert.strictEqual(charge.toJSON(), null);
});

test('a session survives a restart, and one that ended while the app was off is reported once', () => {
  const first = new ChargeSession();
  feed(first, 0, 60, 6000);
  const saved = JSON.parse(JSON.stringify(first));
  const soon = new ChargeSession({ data: saved });
  assert.deepStrictEqual(feed(soon, 63 * MIN, 5, 6000), []);
  near(soon.toJSON().kwh, 6.3, 0.2, 'the restart gap is not counted');

  const late = new ChargeSession({ data: saved });
  const ended = feed(late, 8 * HOUR, 30, 0);
  assert.strictEqual(ended.length, 1);
  near(ended[0].durationMs, 59 * MIN, MIN);
});

/* ---------------- Summary texts ---------------- */

test('summary texts leave out unknown figures', () => {
  assert.strictEqual(FlowTexts.chargeSummary({ kwh: 18.2, minutes: 180, solarShare: 0.74 }, 'sv'), 'Bilen laddade 18,2 kWh på 3 h, 74 % sol');
  assert.strictEqual(FlowTexts.chargeSummary({ kwh: 3, minutes: 45, solarShare: null }, 'en'), 'The EV charged 3.0 kWh in 45 min');
  assert.strictEqual(FlowTexts.daySummary({ bought: 12.34, solar: null, selfSufficiency: 0.5 }, 'xx'), 'Yesterday: bought 12.3 kWh, self-sufficient 50 %');
});

/* ---------------- The app ---------------- */

const device = (id, capabilities, extra = {}) => new FakeDevice({
  id, name: id, capabilities, ...extra,
});

async function setUp({ ev = true, homeMeters = [] } = {}) {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = [
    device('grid', { measure_power: 0 }),
    device('sun', { measure_power: 0 }),
    device('bat', { measure_power: 0, measure_battery: 40 }),
    device('car', { measure_power: 0 }),
  ];
  const world = await createApp({ devices, homeMeters });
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

test('the daily summary runs once after midnight, with the day\'s figures and no empty tags', async () => {
  const { app, pass, fired } = await setUp();
  await pass(120, {
    grid: 3000, sun: 0, bat: 2000, car: 0,
  });
  assert.strictEqual(fired('day_summary').length, 0);
  await pass(11 * 60, {
    grid: 500, sun: 0, bat: 0, car: 0,
  });
  const [summary, ...more] = fired('day_summary');
  assert.deepStrictEqual(more, []);
  const { tokens } = summary;
  assert.strictEqual(tokens.date, '2026-06-15');
  near(tokens.battery_charged, 4, 0.2);
  near(tokens.battery_from_grid, 4, 0.2);
  assert.match(tokens.summary, /^Yesterday: /);
  for (const [name, value] of Object.entries(tokens)) {
    if (name === 'summary' || name === 'date') assert.strictEqual(typeof value, 'string', name);
    else assert.ok(Number.isFinite(value), `${name} = ${value}`);
  }
  assert.strictEqual(app.getHistory().days.at(-2).batteryFromGrid > 3.5, true);
});

test('history keeps where the battery\'s output went, per day', async () => {
  const { app, pass } = await setUp();
  await pass(30, {
    grid: 0, sun: 0, bat: -3000, car: 2000,
  });
  const today = app.getHistory().days.at(-1);
  near(today.batteryToEv, 1, 0.1);
  near(today.batteryToHome, 0.5, 0.1);
  assert.strictEqual(today.batterySold, 0);
});

test('every tag in the flow card definitions is sent', async () => {
  const { pass, fired } = await setUp();
  await pass(60, {
    grid: 6000, sun: 0, bat: 0, car: 5000,
  });
  await pass(13 * 60, {
    grid: 300, sun: 0, bat: 0, car: 0,
  });
  for (const id of ['day_summary', 'charge_done']) {
    const card = require(`../.homeycompose/flow/triggers/${id}.json`);
    assert.deepStrictEqual(Object.keys(fired(id)[0].tokens).sort(), card.tokens.map((t) => t.name).sort(), id);
  }
});

test('charge flow: energy, minutes and solar share; also through the app\'s saved state', async () => {
  const { app, pass, fired } = await setUp();
  await pass(60, {
    grid: 1000, sun: 5000, bat: 0, car: 5000,
  });
  app.saveState();
  assert.ok(app.homey.settings.get('chargeSession').kwh > 4);
  await pass(20, {
    grid: 300, sun: 0, bat: 0, car: 0,
  });
  const [done] = fired('charge_done');
  near(done.tokens.energy, 5, 0.2);
  near(done.tokens.duration, 60, 2);
  near(done.tokens.solar_share, 83, 3);
  assert.match(done.tokens.summary, /^The EV charged 5\.0 kWh in /);
});

test('no EV charger chosen: no charging session', async () => {
  const { app, pass, fired } = await setUp({ ev: false });
  await pass(60, {
    grid: 6000, sun: 0, bat: 0, car: 5000,
  });
  await pass(30, { grid: 300, car: 0 });
  assert.strictEqual(fired('charge_done').length, 0);
  assert.strictEqual(app.charge.toJSON(), null);
});

/* ---------------- 24 hours of power ---------------- */

test('power history: time-weighted quarter hours, gaps stay empty, 24 hours are kept', () => {
  const history = new PowerHistory();
  history.update('a', 1000, 0);
  history.update('a', 4000, 10 * MIN);
  history.update('a', null, 15 * MIN);
  history.update('a', 500, 45 * MIN);
  history.update('a', 500, 50 * MIN);
  const curve = history.curve('a', 50 * MIN);
  assert.strictEqual(curve.length, PowerHistory.BUCKETS);
  assert.deepStrictEqual(curve.slice(-4), [2000, null, null, 500]);
  const restored = new PowerHistory({ data: JSON.parse(JSON.stringify(history)) });
  assert.deepStrictEqual(restored.curve('a', 50 * MIN), curve);
  history.prune(25 * HOUR);
  assert.deepStrictEqual(history.toJSON(), {});
});

test('details API: curves and the kWh meters read, saved with the app\'s state', async () => {
  const { app, homey, pass } = await setUp();
  await pass(40, {
    grid: 1500, sun: 200, bat: 0, car: 0,
  });
  const api = require('../widgets/energy_flow_dash/api');
  const result = await api.details({ homey, body: { sourceIds: ['grid', 'nothing', 7] } });
  assert.deepStrictEqual(result.sources.map((s) => s.id), ['grid', 'nothing']);
  assert.strictEqual(result.sources[0].curve.at(-2), 1500);
  assert.deepStrictEqual(result.sources[0].meters, { in: null, out: null });
  assert.ok(result.sources[1].curve.every((v) => v === null));
  app.saveState();
  assert.ok(homey.settings.get('powerHistory').grid.length >= 2);
  await assert.rejects(api.details({ homey, body: {} }));
});

test('power history: a value held since its last report fills the empty quarter hours, and only those', () => {
  const history = new PowerHistory();
  history.update('a', 800, 5 * HOUR);
  history.update('a', 800, 5 * HOUR + 5 * MIN); // counted before: stays
  history.fillSince('a', 0, 3 * HOUR + 10 * MIN, 5 * HOUR + 5 * MIN);
  const curve = history.curve('a', 5 * HOUR + 5 * MIN);
  assert.deepStrictEqual(curve.slice(-9, -1), Array(8).fill(0), 'from the report until the quarter hour counted before');
  assert.strictEqual(curve.at(-1), 800, 'the quarter hour already counted keeps its own figure');
  assert.strictEqual(curve.at(-10), null, 'nothing before the report');
  history.fillSince('b', 5, -48 * HOUR, 0);
  assert.strictEqual(history.curve('b', 0).filter((v) => v === 5).length, PowerHistory.BUCKETS - 1, 'at most 24 hours, the quarter hour just starting has nothing yet');
});

test('after a restart a silent device shows its held value for the time since it reported', async () => {
  const { app } = await setUp();
  const curve = app.getDetails({ sourceIds: ['car'] }).sources[0].curve;
  // The test devices last reported an hour ago: the value counts from then, not as a gap.
  assert.deepStrictEqual(curve.slice(-5, -1), [0, 0, 0, 0], JSON.stringify(curve.slice(-6)));
  assert.strictEqual(curve.at(-6), null, 'and not before it reported');
});

test('details curve: a device that reports only changes stays on its last value, with no gap', async () => {
  const { app, devices } = await setUp();
  devices.car.report('measure_power', 700, new Date());
  mock.timers.tick(MIN);
  app.onTick();
  devices.car.report('measure_power', 0, new Date()); // the charger stops, and then says nothing
  for (let m = 0; m < 3 * 60; m++) {
    mock.timers.tick(MIN);
    app.onTick();
  }
  const curve = app.getDetails({ sourceIds: ['car'] }).sources[0].curve;
  assert.deepStrictEqual(curve.slice(-10), Array(10).fill(0), 'three hours of silence are 0 W, not a gap');
});

test('role and home curves: signs, the extra consumer, and unknown instead of a wrong figure', () => {
  assert.deepStrictEqual(FlowLogic.roleCurve('grid', [[100, null], [-40, null]], { grid: true }), [-60, null]);
  assert.deepStrictEqual(FlowLogic.roleCurve('solar', [[-100, 5]]), [100, 5]);
  assert.strictEqual(FlowLogic.roleCurve('ev', []), null);
  assert.deepStrictEqual(FlowLogic.homeCurve({ grid: [1000, 1000, -5000], solar: [500, null, 0] }), [1500, null, 0]);
  assert.deepStrictEqual(FlowLogic.homeCurve({ grid: [1000], battery: [-500], extra: [600] }), [900]);
  // An extra consumer without a value (offline, or nothing since a restart) leaves no gap.
  assert.deepStrictEqual(FlowLogic.homeCurve({ grid: [1000, 1000], extra: [600, null] }), [400, 1000]);
  // Two extra consumers: both come off; one without a value takes nothing off.
  assert.deepStrictEqual(FlowLogic.homeCurve({
    grid: [9000, 9000, 9000], extra: [1800, 1800, null], extra2: [6000, null, 6000],
  }), [1200, 7200, 3000]);
  assert.strictEqual(FlowLogic.homeCurve({ grid: null }), null);
});

/* ---------------- The virtual home meter ---------------- */

test('the meter only counts known power and never goes down', () => {
  const count = new MeterCount(10);
  count.add(6000, 0);
  count.add(6000, 5 * MIN);
  near(count.kwh, 10.5, 0.001);
  count.add(null, 10 * MIN);
  count.add(-500, 15 * MIN);
  count.add(6000, 20 * MIN);
  count.add(6000, 3 * HOUR);
  near(count.kwh, 11, 0.001);
  assert.strictEqual(new MeterCount(NaN).kwh, 0);
});

test('home consumption for the meter: like the Home node, and unknown when a value is missing', async () => {
  const reports = [];
  const meter = { report: async (watts) => reports.push(watts) };
  const { app, devices, pass } = await setUp({ homeMeters: [meter] });
  await pass(2, {
    grid: 1000, sun: 3000, bat: 1500, car: 1200,
  });
  assert.strictEqual(app.homeConsumption(), 1300);
  assert.strictEqual(reports.at(-1), 1300);

  devices.bat.setAvailable(false);
  assert.strictEqual(app.homeConsumption(), null, 'not 2800: the battery\'s power is unknown');
  devices.bat.setAvailable(true);

  devices.grid.report('measure_power', -5000, new Date());
  assert.strictEqual(app.homeConsumption(), null, 'clearly negative: a sign is wrong');
});

test('an idle charger that only reports changes keeps counting as 0; a sleeping inverter at night too', async () => {
  const { app, devices } = await setUp();
  const report = (id, value) => devices[id].report('measure_power', value, new Date());
  report('sun', 0);
  report('bat', 0);
  report('car', 0);
  mock.timers.tick(2 * HOUR);
  report('grid', 700);
  assert.strictEqual(app.homeConsumption(), 700);
  mock.timers.tick(12 * HOUR); // the middle of the night in June
  devices.sun.setAvailable(false);
  report('grid', 400);
  assert.strictEqual(app.homeConsumption(), 400);
});

test('HousePulse never reads or suggests its own meter', async () => {
  const own = new FakeDevice({
    id: 'virtual', name: 'Home consumption', capabilities: { measure_power: 500, meter_power: 1 }, driverId: 'homey:app:io.github.marlark.housepulse:home_meter',
  });
  const other = device('plug', { measure_power: 5 });
  const { app, autocomplete } = await createApp({ devices: [own, other] });
  const ids = (await autocomplete.home_device('')).map((r) => r.id);
  assert.deepStrictEqual(ids, ['__none__', 'plug']);
  assert.strictEqual(app.isOwnDevice(own), true);
  assert.strictEqual(app.isOwnDevice(other), false);
});

test('the meter device keeps its kWh across restarts, writes now and then and shows unknown', async () => {
  require('./helpers/fakeHomey');
  const HomeMeterDevice = require('../drivers/home_meter/device');
  const writes = [];
  const store = { kwh: 41.5 };
  const capabilities = { meter_power: 42 };
  const meter = new HomeMeterDevice();
  Object.assign(meter, {
    homey: { setInterval: () => 1, clearInterval: () => {} },
    getStoreValue: (key) => store[key],
    setStoreValue: async (key, value) => { store[key] = value; },
    getCapabilityValue: (key) => capabilities[key],
    setCapabilityValue: async (key, value) => {
      writes.push([key, value]);
      capabilities[key] = value;
    },
    error: () => {},
  });
  await meter.onInit();
  assert.strictEqual(capabilities.meter_power, 42, 'the higher of the two');
  writes.length = 0;
  await meter.report(6000, 100000);
  await meter.report(6000, 101000);
  assert.strictEqual(writes.length, 2, 'not on every report');
  await meter.report(6000, 100000 + 5 * MIN);
  near(capabilities.meter_power, 42.5, 0.002);
  await meter.report(null, 100000 + 5 * MIN + 1000);
  assert.strictEqual(capabilities.measure_power, null, 'unknown shows at once');
  await meter.onUninit();
  near(store.kwh, 42.5, 0.002);
});

test('totals: an unavailable device and a released source stop adding up their last power', async () => {
  const { app, devices } = await setUp();
  devices.bat.report('measure_power', -4000, new Date());
  mock.timers.tick(MIN);
  app.onTick();
  const before = app.ledger.get('bat').outKwh;
  assert.ok(before > 0.05, 'counted while it works');
  devices.bat.setAvailable(false);
  for (let m = 0; m < 120; m++) {
    mock.timers.tick(MIN);
    app.onTick();
  }
  near(app.ledger.get('bat').outKwh, before, 0.001, 'nothing is added after the change');
  assert.strictEqual(app.ledger.getPower('bat'), null);

  devices.car.report('measure_power', 3000, new Date());
  mock.timers.tick(MIN);
  app.onTick();
  await app.forgetSource('car', { keepToday: true }); // removed from its widget, today's total is kept
  const kept = app.ledger.get('car').inKwh;
  assert.ok(kept > 0.04);
  for (let m = 0; m < 60; m++) {
    mock.timers.tick(MIN);
    app.onTick();
  }
  near(app.ledger.get('car').inKwh, kept, 0.001, 'a released source does not go on counting');
});

test('totals: a device that comes back without a new report goes on from the value it holds', async () => {
  const { app, devices } = await setUp();
  devices.car.report('measure_power', 3000, new Date());
  mock.timers.tick(MIN);
  app.onTick();
  devices.car.setAvailable(false);
  for (let m = 0; m < 30; m++) {
    mock.timers.tick(MIN);
    app.onTick();
  }
  const away = app.ledger.get('car').inKwh;
  devices.car.setAvailable(true); // the same 3 kW, so the device says nothing more
  assert.strictEqual(app.ledger.getPower('car').value, 3000, 'the value it holds is taken back');
  for (let m = 0; m < 60; m++) {
    mock.timers.tick(MIN);
    app.onTick();
  }
  near(app.ledger.get('car').inKwh, away + 3, 0.06, 'the hour after it came back counts; the time away does not');
});

test('midnight: the split counts only the part of an interval that falls in the new day', () => {
  const MID = 10 * MIN;
  const split = new SolarSplit({
    today: (now) => (now < MID ? 'day1' : 'day2'),
    startOfDay: (now) => (now < MID ? 0 : MID),
  });
  const key = split.configure({
    grid: ['g'], solar: ['s'], battery: [], ev: ['e'],
  }, 0);
  const power = (id) => ({ value: { g: 6000, s: 0, e: 6000 }[id], ts: 0 });
  split.update(power, 9.5 * MIN);
  split.update(power, 10.5 * MIN); // 30 s before midnight, 30 s after
  near(split.get(key, 10.5 * MIN).evKwh, 6 * 30 / 3600, 0.0001, 'only the half minute after midnight');
});

test('light renewal: keeps a known widget alive without a snapshot, and tells an unknown one to subscribe in full', async () => {
  const { app, pass } = await setUp(); // subscribes the widget "w1"
  mock.timers.tick(10 * MIN);
  const before = app.widgetInstances.get('w1').lastSeen;
  const answer = await app.subscribeWidget({ instanceId: 'w1', light: true });
  assert.strictEqual(answer.light, true);
  assert.strictEqual(answer.sources, undefined, 'no snapshot');
  assert.ok('periods' in answer && 'yesterday' in answer, 'the month totals and the comparison with yesterday come along');
  assert.ok(app.widgetInstances.get('w1').lastSeen > before, 'the widget counts as seen now');
  assert.deepStrictEqual(Object.keys(await app.subscribeWidget({ instanceId: 'never-seen', light: true })).sort(), ['light', 'serverTime']);
  assert.strictEqual((await app.subscribeWidget({ instanceId: 'never-seen', light: true })).light, false);
  await pass(1);
});

/* ---------------- Down over midnight ---------------- */

/** One hour of use on Monday 2026-06-15, a save, and a start of the app again at `at`. */
async function restartAt(at) {
  const first = await setUp();
  await first.pass(60, {
    grid: 1000, sun: 0, bat: 0, car: 0,
  });
  first.app.saveState();
  const start = async (time) => {
    mock.timers.setTime(Date.parse(time));
    const world = await createApp({ devices: Object.values(first.devices), homeMeters: [], store: first.store });
    await world.app.startupPromise;
    await flush();
    world.app.onTick();
    world.app.onTick();
    await flush();
    return (id) => world.flowTriggers.filter((f) => f.id === id).map((f) => f.tokens);
  };
  return { start, fired: await start(at) };
}

test('down over midnight: yesterday\'s summary comes after the start, once, and says it is incomplete', async () => {
  const { start, fired } = await restartAt('2026-06-16T07:00:00Z');
  const [summary, ...more] = fired('day_summary');
  assert.deepStrictEqual(more, []);
  assert.strictEqual(summary.date, '2026-06-15');
  near(summary.bought, 1, 0.1);
  assert.match(summary.summary, /not the whole day counted/);
  assert.strictEqual(fired('week_summary').length, 0, 'the week is not over');
  assert.strictEqual((await start('2026-06-16T08:00:00Z'))('day_summary').length, 0, 'not again');
});

test('down over a week and a month shift: last week\'s and last month\'s summaries, nothing older as "yesterday"', async () => {
  const week = await restartAt('2026-06-23T07:00:00Z');
  assert.deepStrictEqual(week.fired('week_summary').map((tokens) => tokens.week_start), ['2026-06-15']);
  assert.strictEqual(week.fired('day_summary').length, 0, 'the 15th was not yesterday');
  assert.strictEqual(week.fired('month_summary').length, 0);
  const month = await week.start('2026-07-02T07:00:00Z');
  assert.deepStrictEqual(month('month_summary').map((tokens) => tokens.month), ['2026-06']);
  assert.deepStrictEqual(month('week_summary').map((tokens) => tokens.week_start), ['2026-06-22']);
});
