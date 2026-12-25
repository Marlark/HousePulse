'use strict';

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const HomeSetup = require('../lib/HomeSetup');
const ThresholdWatch = require('../lib/ThresholdWatch');
const PowerPeaks = require('../lib/PowerPeaks');
const GridVoltage = require('../lib/GridVoltage');
const DayHistory = require('../lib/DayHistory');

delete process.env.DEBUG; // debug logging off, like an installed app

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
// Noon in Stockholm, on a whole hour.
const NOON = Date.parse('2026-06-15T10:00:00Z');
const day = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });

afterEach(() => mock.timers.reset());

/* ---------------- Which devices the app follows ---------------- */

const roles = (grid, solar = ['sun']) => ({
  grid: [grid], solar, ev: [], battery: [], invert: {},
});

test('followed devices: the same widget changes them at once, another widget only when the first is quiet', () => {
  const setup = new HomeSetup();
  setup.offer(roles('a'), 'w1', 0);
  setup.offer(roles('b'), 'w2', MIN);
  assert.deepStrictEqual(setup.config.grid, ['a'], 'two dashboards do not take turns');
  setup.offer(roles('a', ['sun2']), 'w1', 2 * MIN);
  assert.deepStrictEqual(setup.config.solar, ['sun2']);
  // Same meter, other devices: probably a re-added widget.
  setup.offer(roles('a', ['sun3']), 'w3', 2 * MIN + HomeSetup.SAME_GRID_TAKEOVER_MS + 1);
  assert.deepStrictEqual(setup.config.solar, ['sun3']);
  const later = 2 * MIN + HomeSetup.SAME_GRID_TAKEOVER_MS + 1 + HomeSetup.TAKEOVER_MS + 1;
  setup.offer(roles('b'), 'w2', later);
  assert.deepStrictEqual(setup.config.grid, ['b']);
  assert.deepStrictEqual(new HomeSetup({ data: setup.toJSON() }).config, setup.config, 'survives a restart');
  setup.offer({ grid: [], solar: ['sun'] }, 'w2', later + 1);
  assert.strictEqual(setup.config, null, 'the followed widget removed its grid meter');
});

/* ---------------- Limits that hold for a while ---------------- */

test('a limit fires once after its duration, and again only after clearly dropping', () => {
  const watch = new ThresholdWatch();
  const check = (value, at) => watch.check('k', {
    value, limit: 1000, rearmBelow: 800, holdMs: 5 * MIN,
  }, at);
  assert.strictEqual(check(1500, 0), false);
  assert.strictEqual(check(900, 3 * MIN), false, 'a dip restarts the duration');
  assert.strictEqual(check(1500, 4 * MIN), false);
  assert.strictEqual(check(1500, 8 * MIN), false);
  assert.strictEqual(check(1500, 9 * MIN), true);
  assert.strictEqual(check(900, 10 * MIN), false, 'above 80 %: still armed off');
  assert.strictEqual(check(1500, 20 * MIN), false);
  assert.strictEqual(check(500, 21 * MIN), false);
  assert.strictEqual(check(1500, 22 * MIN), false);
  assert.strictEqual(check(1500, 27 * MIN), true);
  assert.strictEqual(check(null, 28 * MIN), false);
});

/* ---------------- Power peaks ---------------- */

const peaksFrom = (data) => new PowerPeaks({ today: day, data });
/** Hold `watts` from `from` for `minutes`, reporting every minute. */
const hold = (peaks, watts, from, minutes) => {
  for (let i = 0; i <= minutes; i++) peaks.update(watts, from + i * MIN);
};

test('peaks: hourly average, forecast, and the three highest hours on different days', () => {
  const peaks = peaksFrom();
  hold(peaks, 4000, NOON, 30);
  const status = peaks.status(NOON + 30 * MIN);
  assert.ok(Math.abs(status.average - 2) < 1e-6, 'half an hour at 4 kW');
  assert.ok(Math.abs(status.forecast - 4) < 1e-6);

  hold(peaks, 4000, NOON + 30 * MIN, 30);
  hold(peaks, 6000, NOON + HOUR, 60); // same day, higher
  for (const [dayNo, watts] of [[1, 3000], [2, 5000], [3, 1000]]) hold(peaks, watts, NOON + dayNo * 24 * HOUR, 61);

  const top = peaks.top(NOON + 4 * 24 * HOUR);
  assert.deepStrictEqual(top.map((p) => [p.date, Math.round(p.kw * 10) / 10]),
    [['2026-06-15', 6], ['2026-06-17', 5], ['2026-06-16', 3]], 'one per day');
  assert.deepStrictEqual(peaksFrom(JSON.parse(JSON.stringify(peaks))).top(NOON + 4 * 24 * HOUR), top, 'survives a restart');
});

test('peaks: gaps are not counted, selling is not buying', () => {
  const peaks = peaksFrom();
  peaks.update(5000, NOON);
  peaks.update(5000, NOON + 40 * MIN); // app was off or the meter silent
  assert.strictEqual(peaks.status(NOON + 40 * MIN).average, 0);
  hold(peaks, -3000, NOON + 40 * MIN, 5);
  assert.strictEqual(peaks.status(NOON + 45 * MIN).average, 0);
  peaks.update(null, NOON + 46 * MIN);
  assert.strictEqual(peaks.status(NOON + 46 * MIN).forecast, null);
});

/* ---------------- Grid voltage ---------------- */

test('voltage: phases count, solar strings and batteries do not', () => {
  const device = new FakeDevice({
    id: 'inv',
    name: 'Inverter',
    capabilities: {
      measure_voltage: 231, 'measure_voltage.phase2': 232, 'measure_voltage.pv1': 230, 'measure_voltage.battery': 240, measure_power: 1,
    },
  });
  assert.deepStrictEqual(GridVoltage.voltageCapabilities(device), ['measure_voltage', 'measure_voltage.phase2']);

  const voltage = new GridVoltage({ today: day });
  voltage.add('a', 232, NOON);
  voltage.add('b', 251, NOON + MIN);
  voltage.add('b', 238, NOON + 2 * MIN);
  voltage.add('c', 400, NOON + 2 * MIN); // line to line
  assert.deepStrictEqual(voltage.get(NOON + 3 * MIN), { current: 238, max: 251, maxAt: NOON + MIN });
  assert.strictEqual(voltage.get(NOON + 3 * HOUR).current, null, 'old values are not "now"');
  assert.strictEqual(voltage.get(NOON + 24 * HOUR), null, 'a new day starts over');
});

/* ---------------- Daily history ---------------- */

test('history: calendar days in order, gaps stay empty, old days are dropped', () => {
  const history = new DayHistory();
  history.record('2026-03-28', { bought: 1.23456 });
  history.record('2026-03-30', { solar: 5 });
  history.record('2026-03-31', { solar: null });
  const list = history.list(4, '2026-03-30');
  assert.deepStrictEqual(list.map((d) => [d.date, d.bought, d.solar]),
    [['2026-03-27', null, null], ['2026-03-28', 1.235, null], ['2026-03-29', null, null], ['2026-03-30', null, 5]]);
  for (let i = 1; i <= 80; i++) history.record(day(NOON + i * 24 * HOUR), { bought: i });
  assert.strictEqual(Object.keys(history.toJSON()).length, DayHistory.KEEP_DAYS);
});

/* ---------------- The app: flow cards ---------------- */

const meter = () => new FakeDevice({
  id: 'grid',
  name: 'Meter',
  capabilities: {
    measure_power: 0, meter_power: 100, 'meter_power.exported': 50, 'measure_voltage.phase1': 232,
  },
  energyObj: { cumulative: true, cumulativeImportedCapability: 'meter_power', cumulativeExportedCapability: 'meter_power.exported' },
});
const panels = () => new FakeDevice({ id: 'sun', name: 'Solar', capabilities: { measure_power: 0 } });
const homeBattery = () => new FakeDevice({ id: 'bat', name: 'Battery', capabilities: { measure_power: 0, measure_battery: 40 } });

const SPLIT = {
  grid: ['grid'], solar: ['sun'], ev: [], battery: ['bat'], invert: { grid: false, battery: false },
};

async function setUp({ store = {}, args = {}, split = SPLIT } = {}) {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const world = await createApp({ devices: [meter(), panels(), homeBattery()], store });
  for (const [cardId, list] of Object.entries(args)) {
    world.flowCard(cardId).args = list;
    await world.app.refreshFlowArgs(cardId);
  }
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'bat'], split });
  // Report values, then let time pass minute by minute like the app's tick.
  const report = (values) => {
    for (const [id, watts] of Object.entries(values)) world.devices[id].report('measure_power', watts);
  };
  const pass = async (minutes, values) => {
    for (let i = 0; i < minutes; i++) {
      mock.timers.tick(MIN);
      if (values) report(values);
      world.app.onTick();
      await flush();
    }
  };
  const fired = (id) => world.flowTriggers.filter((f) => f.id === id);
  return { ...world, report, pass, fired };
}

test('solar surplus flow: after the duration, once, with the flow\'s own arguments', async () => {
  const { pass, fired, flowCard } = await setUp({ args: { solar_surplus: [{ watts: 2000, minutes: 5 }, { watts: 5000, minutes: 1 }] } });
  const sunny = { grid: -3000, sun: 4000, bat: 0 };
  await pass(5, sunny);
  assert.strictEqual(fired('solar_surplus').length, 0);
  await pass(3, sunny);
  assert.deepStrictEqual(fired('solar_surplus'), [{ id: 'solar_surplus', tokens: { surplus: 3000 }, state: { watts: 2000, minutes: 5 } }]);
  const card = flowCard('solar_surplus');
  assert.strictEqual(await card.runListener({ watts: 2000, minutes: 5 }, { watts: 2000, minutes: 5 }), true);
  assert.strictEqual(await card.runListener({ watts: 5000, minutes: 1 }, { watts: 2000, minutes: 5 }), false);
});

test('a battery selling to the grid is not solar surplus', async () => {
  const { app, pass, fired } = await setUp({ args: { solar_surplus: [{ watts: 1000, minutes: 1 }] } });
  await pass(5, { grid: -5000, sun: 0, bat: -5200 });
  assert.strictEqual(app.solarSurplus(), 0);
  assert.strictEqual(fired('solar_surplus').length, 0);
});

test('conditions: exporting, battery below and self-sufficiency above', async () => {
  const { pass, report, flowCard } = await setUp();
  report({ grid: -500, sun: 2000, bat: 1000 });
  assert.strictEqual(await flowCard('is_exporting').run({}), true);
  assert.strictEqual(await flowCard('battery_below').run({ percent: 50 }), true);
  assert.strictEqual(await flowCard('battery_below').run({ percent: 30 }), false);
  assert.strictEqual(await flowCard('self_sufficiency_above').run({ period: 'now', percent: 90 }), true);
  report({ grid: 1500, sun: 500, bat: 0 });
  assert.strictEqual(await flowCard('is_exporting').run({}), false);
  assert.strictEqual(await flowCard('self_sufficiency_above').run({ period: 'now', percent: 50 }), false);
  await pass(30, { grid: 0, sun: 1000, bat: 0 });
  assert.strictEqual(await flowCard('self_sufficiency_above').run({ period: 'today', percent: 90 }), true);
});

test('conditions without any value stop the flow with an explanation instead of guessing', async () => {
  const { flowCard } = await createApp({ language: 'sv' });
  for (const [id, args] of [['is_exporting', {}], ['battery_below', { percent: 50 }], ['self_sufficiency_above', { period: 'now', percent: 5 }]]) {
    await assert.rejects(flowCard(id).run(args), /HousePulse har inget aktuellt värde/, id);
  }
});

test('peak flow: not in the first minutes, once per hour', async () => {
  const { pass, fired } = await setUp({ args: { peak_forecast: [{ limit: 3 }] } });
  const heavy = { grid: 6000, sun: 0, bat: 0 };
  await pass(4, heavy);
  assert.strictEqual(fired('peak_forecast').length, 0);
  await pass(30, heavy);
  assert.strictEqual(fired('peak_forecast').length, 1);
  assert.ok(fired('peak_forecast')[0].tokens.forecast > 3);
  await pass(40, heavy); // into the next hour
  assert.strictEqual(fired('peak_forecast').length, 2);
});

test('voltage flow: from the meter\'s phase voltage, shown to the widget that shows that meter', async () => {
  const {
    app, devices, realtime, fired,
  } = await setUp({ args: { voltage_high: [{ volts: 250 }] } });
  devices.grid.report('measure_voltage.phase1', 251);
  devices.grid.report('measure_voltage.phase1', 251.5);
  assert.deepStrictEqual(fired('voltage_high').map((f) => f.tokens), [{ voltage: 251 }]);
  const pushed = realtime.filter((e) => e.event === 'energy_voltage').at(-1).data;
  assert.strictEqual(Math.round(pushed.current), 252);
  const same = await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'bat'], split: SPLIT });
  assert.strictEqual(same.voltage.max, 251.5);
  assert.strictEqual(app.voltageFor(['other']), null);
});

/* ---------------- The app: history and keeping the devices ---------------- */

test('history keeps yesterday after midnight, and is saved', async () => {
  const {
    app, devices, pass, store,
  } = await setUp();
  await pass(2, { grid: 1000, sun: 500, bat: 0 });
  devices.grid.report('measure_voltage.phase1', 232);
  devices.grid.report('meter_power', 107);
  devices.grid.report('meter_power.exported', 52);
  await pass(1);
  await pass(13 * 60); // past midnight
  const result = app.getHistory();
  const [yesterday, today] = result.days.slice(-2);
  assert.strictEqual(yesterday.date, '2026-06-15');
  assert.deepStrictEqual([yesterday.bought, yesterday.sold], [7, 2]);
  assert.strictEqual(yesterday.maxVolts, 232);
  assert.strictEqual(today.bought, 0);
  assert.strictEqual(result.configured, true);
  app.saveState();
  assert.strictEqual(store.dayHistory['2026-06-15'].bought, 7);
});

test('history: energy reported in the last minute before midnight is on the day that ended', async () => {
  const {
    app, devices, pass,
  } = await setUp();
  await pass(2, { grid: 1000, sun: 500, bat: 0 });
  // Up to the last tick before midnight (22:00 UTC), then a reading after it.
  await pass(Math.floor((Date.parse('2026-06-15T22:00:00Z') - Date.now()) / MIN) - 1);
  devices.grid.report('meter_power', 107);
  await pass(3);
  const [yesterday, today] = app.getHistory().days.slice(-2);
  assert.strictEqual(yesterday.date, '2026-06-15');
  assert.deepStrictEqual([yesterday.bought, today.bought], [7, 0]);
});

test('the followed devices are still listened to after weeks without a dashboard, also after a restart', async () => {
  const world = await setUp();
  mock.timers.tick(30 * 24 * HOUR);
  world.app.onTick();
  await flush();
  assert.deepStrictEqual(Object.keys(world.app.tracked).sort(), ['bat', 'grid', 'sun']);
  assert.strictEqual(world.app.watchers.size, 3);
  world.app.saveState();
  await world.app.onUninit();

  const again = await createApp({ devices: [meter(), panels(), homeBattery()], store: world.store });
  assert.deepStrictEqual(again.app.homeSetup.config.grid, ['grid']);
  assert.strictEqual(again.app.watchers.size, 3);
});

test('another grid meter starts new peaks and voltage', async () => {
  const world = await setUp();
  await world.pass(65, { grid: 3000, sun: 0, bat: 0 });
  assert.strictEqual(world.app.peaks.top().length, 1);
  await world.app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['sun', 'bat'], split: { ...SPLIT, grid: ['sun'] },
  });
  assert.strictEqual(world.app.peaks.top().length, 0);
});

test('the history API returns the last 30 days', async () => {
  const { homey } = await setUp();
  const api = require('../widgets/energy_history/api');
  assert.strictEqual((await api.getHistory({ homey })).days.length, 30);
});

test('the history API gives only the days asked for, and anything else gets all of them', async () => {
  const { homey } = await setUp();
  const api = require('../widgets/energy_history/api');
  assert.strictEqual((await api.getHistory({ homey, query: { days: '7' } })).days.length, 7);
  assert.strictEqual((await api.getHistory({ homey, query: { days: '30' } })).days.length, 30);
  for (const query of [{ days: 'x' }, { days: '0' }, { days: '999' }, { days: '-3' }, {}, undefined]) {
    assert.strictEqual((await api.getHistory({ homey, query })).days.length, 30, JSON.stringify(query));
  }
});

test('history and battery answers are kept for a short while, and dropped when new figures are recorded', async () => {
  const { app, pass } = await setUp();
  const t0 = Date.now();
  const first = app.getHistory(t0, { days: 7 });
  assert.strictEqual(app.getHistory(t0 + 10 * 1000, { days: 7 }), first, 'the same answer within 30 seconds');
  assert.notStrictEqual(app.getHistory(t0 + 10 * 1000, { days: 30 }), first, 'another number of days is another answer');
  const flow = app.getBatteryFlow(t0);
  assert.strictEqual(app.getBatteryFlow(t0 + 5 * 1000), flow);
  assert.notStrictEqual(app.getBatteryFlow(t0 + 31 * 1000), flow, 'older than 30 seconds: built again');
  await pass(1); // a tick records the history: the kept answers are out of date
  assert.notStrictEqual(app.getHistory(Date.now(), { days: 7 }), first);
});

/* ---------------- Lost contact, changed meters, a separate voltage meter ---------------- */

test('a meter that lost contact adds nothing to the peaks and runs no flow', async () => {
  const {
    app, devices, pass, fired, flowCard,
  } = await setUp({ args: { peak_forecast: [{ limit: 3 }] } });
  await pass(2, { grid: 6000, sun: 0, bat: 0 });
  devices.grid.setAvailable(false);
  const before = app.peaks.status().average;
  await pass(20);
  assert.ok(app.peaks.status().average <= before + 0.11, 'at most the last minute');
  assert.strictEqual(fired('peak_forecast').length, 0);
  await assert.rejects(flowCard('is_exporting').run({}));
});

test('a grid value that stopped changing counts for ten minutes only', async () => {
  const { app, pass, flowCard } = await setUp();
  await pass(1, { grid: 6000, sun: 0, bat: 0 });
  await pass(15); // available, but no new report
  assert.strictEqual(await flowCard('is_exporting').run({}), false, 'a condition still answers');
  await pass(15);
  assert.strictEqual(app.homePowers(), null);
  assert.ok(app.peaks.status().average < 1.2);
});

test('another grid meter starts over also when "None" was chosen in between, and after a restart', () => {
  const setup = new HomeSetup();
  setup.offer(roles('a'), 'w1', 0);
  const first = setup.meterKey;
  setup.offer({ grid: [] }, 'w1', MIN);
  const saved = new HomeSetup({ data: JSON.parse(JSON.stringify(setup)) });
  assert.strictEqual(saved.config, null);
  assert.strictEqual(saved.meterKey, first);
});

test('right after a restart another dashboard does not take over', () => {
  const setup = new HomeSetup();
  setup.offer(roles('a'), 'w1', NOON + 59 * MIN);
  const restarted = new HomeSetup({ data: JSON.parse(JSON.stringify(setup)), now: NOON + 61 * MIN });
  restarted.offer(roles('a', ['other']), 'w2', NOON + 62 * MIN);
  assert.deepStrictEqual(restarted.config.solar, ['sun']);
});

test('a separate voltage meter can be chosen, like a three-phase meter beside the grid meter', async () => {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const grid = new FakeDevice({ id: 'grid', name: 'Pulse', capabilities: { measure_power: 100 } });
  const phases = new FakeDevice({
    id: 'dtsu', name: 'DTSU666', capabilities: { 'measure_voltage.phase1': 231, 'measure_voltage.phase2': 230 },
  });
  const strings = new FakeDevice({ id: 'sun', name: 'SUN2000', capabilities: { measure_power: 0, 'measure_voltage.pv1': 233 } });
  const world = await createApp({ devices: [grid, phases, strings] });
  assert.deepStrictEqual((await world.autocomplete.voltage_device('')).map((r) => r.id), ['__none__', 'dtsu']);

  const split = {
    grid: ['grid'], solar: ['sun'], ev: [], battery: [], voltageDevice: 'dtsu',
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun'], split });
  phases.report('measure_voltage.phase2', 249);
  assert.strictEqual(world.app.voltage.get().current, 249);

  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun'], split: { ...split, voltageDevice: '__none__' } });
  assert.strictEqual(world.app.voltage.get(), null, 'solar strings are not the grid');
  assert.strictEqual(world.app.watchers.has('dtsu'), false, 'released');
});

/* ---------------- Names with an underscore (Fronius: measure_voltage_l1) ---------------- */

test('voltage and current: values named with an underscore are read from the grid meter', async () => {
  const fronius = new FakeDevice({
    id: 'grid',
    name: 'Fronius Grid 1 Primärzähler',
    capabilities: {
      measure_power: 583,
      meter_power: 8171,
      'meter_power.exported': 26139,
      measure_frequency_grid: 49.9,
      measure_voltage_l1: 235.6,
      measure_voltage_l2: 234.5,
      measure_voltage_l3: 236.7,
      measure_current_l1: 1.2,
      measure_current_l2: 1.5,
      measure_current_l3: 1,
    },
    energyObj: { cumulative: true, cumulativeImportedCapability: 'meter_power', cumulativeExportedCapability: 'meter_power.exported' },
  });
  assert.deepStrictEqual(GridVoltage.voltageCapabilities(fronius), ['measure_voltage_l1', 'measure_voltage_l2', 'measure_voltage_l3']);

  mock.timers.enable({ apis: ['Date'], now: NOON });
  const { app } = await createApp({ devices: [fronius, panels()] });
  await app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid', 'sun'], split: { ...SPLIT, grid: ['grid'], battery: [] },
  });
  await flush();
  const voltage = app.voltage.get(NOON);
  assert.ok(voltage && Math.round(voltage.current * 10) === 2367, 'the highest phase voltage is read');
  const current = app.phases.get(NOON);
  assert.deepStrictEqual(current.phases.map((p) => p.phase).sort(), ['L1', 'L2', 'L3']);
  assert.strictEqual(current.max, 1.5);
});

test('voltage: with an underscore only phase names count', () => {
  const of = (...capabilities) => GridVoltage.voltageCapabilities({ capabilities });
  assert.deepStrictEqual(of('measure_voltage_l1', 'measure_voltage_phase2', 'measure_voltage_max', 'measure_voltage_avg',
    'measure_voltage_dc', 'measure_voltage_pv1', 'measure_voltage_battery', 'measure_voltage_input'),
  ['measure_voltage_l1', 'measure_voltage_phase2']);
});

test('phase current: a meter that reports a steady phase rarely still shows all phases, but the free current stays strict', async () => {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const ago = (minutes) => new Date(NOON - minutes * MIN);
  const fronius = new FakeDevice({
    id: 'grid',
    name: 'Fronius',
    capabilities: {
      measure_power: 583, meter_power: 1, 'meter_power.exported': 2, measure_current_l1: 1.2, measure_current_l2: 1.5, measure_current_l3: 1,
    },
    energyObj: { cumulative: true, cumulativeImportedCapability: 'meter_power', cumulativeExportedCapability: 'meter_power.exported' },
  });
  // As the user's meter: L1 last changed 27 minutes ago, L2 2 minutes and L3 4 minutes ago
  fronius.capabilitiesObj.measure_current_l1.lastUpdated = ago(27);
  fronius.capabilitiesObj.measure_current_l2.lastUpdated = ago(2);
  fronius.capabilitiesObj.measure_current_l3.lastUpdated = ago(4);
  const { app } = await createApp({ devices: [fronius, panels()] });
  await app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid', 'sun'], split: { ...SPLIT, battery: [], mainFuse: 20 },
  });
  await flush();
  assert.deepStrictEqual(app.phases.get(NOON).phases.map((p) => p.phase), ['L1', 'L2', 'L3']);
  // Switching a charger's current is never based on a value that old
  assert.strictEqual(app.freeCurrent(NOON), null);
});
