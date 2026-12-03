'use strict';

/*
 * Solar production stopped, current per phase, battery health, today's figures as a device and the
 * event log on the settings page.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, FakeDevice, flush } = require('./helpers/fakeHomey');
const SolarDropout = require('../lib/SolarDropout');
const PhaseCurrent = require('../lib/PhaseCurrent');
const DayValues = require('../lib/DayValues');
const { batteryHealth, batteryPeriod } = require('../lib/BatteryHealth');

const ROOT = path.join(__dirname, '..');
const MIN = 60 * 1000;
const JUNE_NOON = Date.parse('2026-06-15T11:00:00Z');
// The winter sun at 55° north is only about 13° up at noon.
const NOVEMBER_NOON = Date.parse('2026-11-27T11:00:00Z');
const NOVEMBER_DUSK = Date.parse('2026-11-27T14:20:00Z'); // the sun just below 3°
const LANGUAGES = require('./helpers/languages');

afterEach(() => mock.timers.reset());

const grid = () => new FakeDevice({
  id: 'grid',
  name: 'DTSU666',
  capabilities: {
    measure_power: 500,
    'measure_current.phase1': 5,
    'measure_current.phase2': 6,
    'measure_current.phase3': 7,
  },
});
const solar = (id, name) => new FakeDevice({ id, name, capabilities: { measure_power: 0 } });
const battery = () => new FakeDevice({
  id: 'bat',
  name: 'LUNA',
  capabilities: {
    measure_power: 0, measure_battery: 40, 'meter_power.charged': 100, 'meter_power.discharged': 80,
  },
});

const SPLIT = {
  grid: ['grid'], solar: ['sun', 'sun2'], ev: [], battery: ['bat'], invert: { grid: false, battery: false },
};

async function setUp({
  at = JUNE_NOON, args = {}, split = SPLIT, dayDevices = [],
} = {}) {
  mock.timers.enable({ apis: ['Date'], now: at });
  const world = await createApp({
    devices: [grid(), solar('sun', 'Roof'), solar('sun2', 'Garage roof'), battery()], dayDevices,
  });
  for (const [cardId, list] of Object.entries(args)) {
    world.flowCard(cardId).args = list;
    await world.app.refreshFlowArgs(cardId);
  }
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'sun2', 'bat'], split });
  // Minute by minute like the app's tick, reporting the given power or capability values.
  const pass = async (minutes, values = {}) => {
    for (let i = 0; i < minutes; i++) {
      mock.timers.tick(MIN);
      for (const [key, value] of Object.entries(values)) {
        const [id, capability = 'measure_power'] = key.split(':');
        world.devices[id].report(capability, value);
      }
      world.app.onTick();
      await flush();
    }
  };
  const fired = (id) => world.flowTriggers.filter((f) => f.id === id);
  return { ...world, pass, fired };
}

/* ---------------- Solar production stopped ---------------- */

for (const [name, at] of [['June', JUNE_NOON], ['November', NOVEMBER_NOON]]) {
  test(`solar stopped (${name} noon): one inverter drops to 0 while the other still produces`, async () => {
    const { pass, fired, app } = await setUp({ at });
    await pass(5, { sun: 1500, sun2: 900 });
    await pass(14, { sun: 0, sun2: 900 });
    assert.strictEqual(fired('solar_stopped').length, 0);
    await pass(30, { sun: 0, sun2: 900 });
    assert.deepStrictEqual(fired('solar_stopped').map((f) => f.tokens), [{ device: 'Roof', power: 1500, minutes: 15 }]);
    assert.strictEqual(app.eventLog.list().filter((e) => e.type === 'solar_stopped').length, 1);
    // Back and gone again the same day: only once a day per device.
    await pass(5, { sun: 1500 });
    await pass(30, { sun: 0 });
    assert.strictEqual(fired('solar_stopped').length, 1);
  });
}

test('solar stopped: not at dusk, not when production fades, not when it was low before', async () => {
  const dusk = await setUp({ at: NOVEMBER_DUSK });
  await dusk.pass(3, { sun: 800 });
  await dusk.pass(30, { sun: 0 });
  assert.strictEqual(dusk.fired('solar_stopped').length, 0);
  mock.timers.reset();

  const fading = await setUp();
  await fading.pass(3, { sun: 1500 });
  await fading.pass(20, { sun: 200 });
  await fading.pass(30, { sun: 0 });
  assert.strictEqual(fading.fired('solar_stopped').length, 0);
});

test('solar stopped: an unavailable device and an unknown value start the time over', () => {
  const watch = new SolarDropout({ today: () => '2026-06-15' });
  assert.strictEqual(watch.update('a', 2000, true, 0), null);
  assert.strictEqual(watch.update('a', 0, true, MIN), null);
  assert.strictEqual(watch.update('a', null, true, 10 * MIN), null);
  assert.strictEqual(watch.update('a', 0, true, 20 * MIN), null, 'too long since it produced');
});

test('solar stopped: a short outage after the drop starts the time over but keeps the drop', () => {
  const watch = new SolarDropout({ today: () => '2026-06-15' });
  watch.update('a', 2000, true, 0);
  watch.update('a', 0, true, MIN);
  watch.update('a', null, true, 20 * MIN);
  assert.strictEqual(watch.update('a', 0, true, 21 * MIN), null);
  assert.deepStrictEqual(watch.update('a', 0, true, 36 * MIN), { powerBefore: 2000, minutes: 15 });
});

/* ---------------- Current per phase ---------------- */

test('a chosen meter that was missing is logged as back', async () => {
  const { app } = await setUp();
  const meter = new FakeDevice({ id: 'extra', name: 'Phase meter', capabilities: { measure_voltage: 230 } });
  app.homeSetup.current.config.voltageDevice = 'extra';
  app.markMissing('extra', null, 'gone');
  const api = await app.getApi();
  const original = api.devices.getDevice;
  api.devices.getDevice = async (query) => (query.id === 'extra' ? meter : original(query));
  await app.ensureMeterDevices();
  assert.ok(app.eventLog.list().some((e) => e.type === 'device_back'));
});

test('phase currents are not taken from a voltage meter that is also the solar device', async () => {
  const { app } = await setUp({
    split: {
      ...SPLIT, grid: ['sun2'], solar: ['grid'], voltageDevice: 'grid',
    },
  });
  assert.strictEqual(app.phases.get(), null);
});

test('current capabilities: phases count; solar strings, sums and a plain sum beside phases do not', () => {
  const of = (...capabilities) => PhaseCurrent.currentCapabilities({ capabilities });
  assert.deepStrictEqual(of('measure_current.pv1', 'measure_current.pv2'), []);
  assert.deepStrictEqual(of('measure_current', 'measure_current.total'), ['measure_current']);
  assert.deepStrictEqual(of('measure_current', 'measure_current.a', 'measure_current.b', 'measure_current.c'),
    ['measure_current.a', 'measure_current.b', 'measure_current.c']);
  assert.deepStrictEqual(['measure_current.L2', 'measure_current.phase3', 'measure_current.a', 'measure_current'].map(PhaseCurrent.phaseName),
    ['L2', 'L3', 'L1', '']);
});

test('current flow: after its duration, exactly once over ten minutes, with the phase', async () => {
  const { pass, fired, app } = await setUp({ args: { phase_current_high: [{ amps: 16, minutes: 2 }] } });
  await pass(10, { 'grid:measure_current.phase1': 8, 'grid:measure_current.phase2': -18, 'grid:measure_current.phase3': 9 });
  assert.deepStrictEqual(fired('phase_current_high').map((f) => f.tokens), [{ current: 18, phase: 'L2' }]);
  const shown = app.currentFor(['grid']);
  assert.deepStrictEqual(shown.phases.map((p) => [p.phase, p.amps]), [['L1', 8], ['L2', 18], ['L3', 9]]);
  assert.deepStrictEqual([shown.max, shown.maxPhase], [18, 'L2']);
  assert.strictEqual(app.currentFor(['other']), null);
});

test('current flow without a duration runs once, not every minute', async () => {
  const { pass, fired } = await setUp({ args: { phase_current_high: [{ amps: 16, minutes: 0 }] } });
  await pass(10, { 'grid:measure_current.phase1': 20 });
  assert.strictEqual(fired('phase_current_high').length, 1);
});

test('current pushes reach the widget, and never come from the solar device', async () => {
  const {
    pass, realtime, app,
  } = await setUp({ split: { ...SPLIT, grid: ['sun'], solar: ['grid'] } });
  await pass(2, { 'grid:measure_current.phase1': 20 });
  assert.strictEqual(realtime.filter((r) => r.event === 'energy_current' && r.data.phases.length).length, 0);
  assert.strictEqual(app.phases.get(), null);
});

/* ---------------- Battery health ---------------- */

const day = (batteryIn, batteryOut, batterySoc) => ({
  batteryIn, batteryOut, batterySoc, complete: 1,
});

test('battery health: a day the app did not see end does not count', () => {
  const rows = Array.from({ length: 12 }, () => day(10, 9, 50));
  rows[8] = { ...rows[8], complete: null };
  assert.strictEqual(batteryPeriod(rows), null);
});

test('history: a day is whole only when the app ran over its midnight', async () => {
  const { pass, app } = await setUp({ at: Date.parse('2026-06-15T21:57:00Z') }); // 23:57 in Stockholm
  await pass(6, { grid: 500 });
  const [yesterday, today] = app.history.list(2, '2026-06-16');
  assert.deepStrictEqual([yesterday.complete, today.complete], [1, null]);
});

test('battery health: the change in charge level is counted with a known capacity', () => {
  const rows = [day(null, null, 80), ...Array.from({ length: 6 }, () => day(10, 9, 50)), day(10, 9, 60)];
  const result = batteryPeriod(rows, { capacity: 10 });
  assert.strictEqual(result.days, 7);
  // 63 out, 70 in, and 2 kWh less stored than at the start.
  assert.ok(Math.abs(result.efficiency - 61 / 70) < 1e-9);
  assert.ok(Math.abs(result.cycles - 6.3) < 1e-9);
});

test('battery health: without the capacity only about equal charge levels give an efficiency', () => {
  const week = (end) => [day(null, null, 50), ...Array.from({ length: 6 }, () => day(10, 9, 20)), day(10, 9, end)];
  assert.ok(Math.abs(batteryPeriod(week(54)).efficiency - 0.9) < 1e-9);
  assert.deepStrictEqual([batteryPeriod(week(80)).efficiency, batteryPeriod(week(80)).missing], [null, 'capacity']);
  assert.strictEqual(batteryPeriod(week(54)).cycles, null);
});

test('battery health: needs 7 days in a row; the oldest can give only the start level', () => {
  const full = (n) => Array.from({ length: n }, () => day(10, 9, 50));
  assert.strictEqual(batteryPeriod(full(7)), null);
  assert.strictEqual(batteryPeriod(full(8)).days, 7);
  assert.strictEqual(batteryPeriod([...full(8), day(null, null, null), ...full(3)]), null);
  assert.strictEqual(batteryHealth(full(8)).month, null);
  assert.strictEqual(batteryHealth(full(20)).month.days, 19);
});

test('battery health: little charging or impossible meter values give no efficiency', () => {
  const rows = (batteryIn, batteryOut) => Array.from({ length: 8 }, () => day(batteryIn, batteryOut, 50));
  assert.strictEqual(batteryPeriod(rows(0.1, 0.1)).missing, 'charged');
  assert.strictEqual(batteryPeriod(rows(10, 14)).missing, 'implausible');
});

test('history keeps the battery meters and charge level, also without solar', async () => {
  const { pass, app } = await setUp({ split: { ...SPLIT, solar: [], batteryCapacity: 21 } });
  await pass(5, { 'bat:meter_power.charged': 100, 'bat:meter_power.discharged': 80 });
  await pass(5, { 'bat:meter_power.charged': 102, 'bat:meter_power.discharged': 81 });
  const today = app.getHistory().days.at(-1);
  assert.deepStrictEqual([today.batteryIn, today.batteryOut, today.batterySoc, today.batteryCharged], [2, 1, 40, null]);
  assert.strictEqual(app.homeSetup.config.batteryCapacity, 21);
  assert.deepStrictEqual(app.getHistory().battery, { week: null, month: null, capacityKnown: true });
});

test('history counts the battery meters beside a second source that only has the charge level', async () => {
  const split = { ...SPLIT, battery: ['bat', 'level'] };
  mock.timers.enable({ apis: ['Date'], now: JUNE_NOON });
  const level = new FakeDevice({ id: 'level', name: 'Level', capabilities: { measure_battery: 40 } });
  const world = await createApp({ devices: [grid(), solar('sun', 'Roof'), solar('sun2', 'Garage'), battery(), level] });
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'sun2', 'bat', 'level'], split });
  mock.timers.tick(5 * MIN);
  world.devices.bat.report('meter_power.charged', 102);
  assert.strictEqual(world.app.getHistory().days.at(-1).batteryIn, 2);
});

/* ---------------- Today's figures ---------------- */

test('day figures: rounded values, whole percent, null when unknown', () => {
  const values = DayValues.values({ bought: 1.26, selfSufficiency: 0.456, solar: null });
  assert.deepStrictEqual([values.hp_bought_today, values.hp_self_sufficiency_today, values.hp_solar_today], [1.3, 46, null]);
  assert.ok(Object.values(DayValues.values(null)).every((v) => v === null));
});

test('day figures: the driver has exactly the capabilities the app writes, and they are all defined', () => {
  const driver = require('../drivers/day_figures/driver.compose.json');
  assert.deepStrictEqual([...driver.capabilities].sort(), Object.keys(DayValues.values(null)).sort());
  for (const id of driver.capabilities) {
    const capability = require(`../.homeycompose/capabilities/${id}.json`);
    assert.deepStrictEqual([capability.type, capability.insights, capability.setable], ['number', true, false], id);
  }
  assert.strictEqual(driver.energy, undefined, 'daily figures must not reach Homey Energy');
});

test('day figures: the paired device gets today\'s figures every minute', async () => {
  const reports = [];
  const { pass } = await setUp({ dayDevices: [{ report: async (figures) => reports.push(figures) }] });
  await pass(2, { grid: 600 });
  assert.ok(reports.length >= 2);
  assert.strictEqual(typeof reports.at(-1).bought, 'number');
});

/* ---------------- Event log on the settings page ---------------- */

test('events API: the ten newest, with device and app names', async () => {
  const { app, homey } = await createApp({ apps: { solarapp: { id: 'solarapp', name: 'Solar App', state: 'running' } } });
  for (let i = 0; i < 12; i++) app.eventLog.add('device_back', { device: `Meter ${i}` });
  app.eventLog.add('app_stopped', { app: 'solarapp', detail: 'running → stopped' });
  const result = await require('../api').getEvents({ homey });
  assert.strictEqual(result.events.length, 10);
  assert.deepStrictEqual([result.events[0].name, result.events[0].type], ['Solar App', 'app_stopped']);
  assert.strictEqual(result.events[1].name, 'Meter 11');
  assert.strictEqual(result.timeZone, 'Europe/Stockholm');
});

test('every event type the app logs has a text in every language', () => {
  const dir = path.join(ROOT, 'lib', 'app');
  const source = fs.readdirSync(dir).map((file) => fs.readFileSync(path.join(dir, file), 'utf8')).join('\n');
  const types = new Set();
  // Every quoted name in the first argument, also in "a ? 'x' : 'y'".
  for (const [, first] of source.matchAll(/(?:logEvent|eventLog\.add)\(([^,\n;{]+)[,)]/g)) {
    for (const [, type] of first.matchAll(/'([a-z][a-z_]*)'/g)) types.add(type);
  }
  assert.ok(types.size >= 12 && types.has('reconnected'), `found only ${[...types]}`);
  for (const lang of LANGUAGES) {
    const { settings } = require(`../locales/${lang}.json`);
    for (const type of [...types, 'unknownName']) assert.ok(settings[`event_${type}`], `${lang}: event_${type}`);
  }
});

test('flow cards: every tag in the new definitions is sent', async () => {
  const { pass, fired } = await setUp({ args: { phase_current_high: [{ amps: 6, minutes: 0 }] } });
  await pass(5, { sun: 1500 });
  await pass(20, { sun: 0, 'grid:measure_current.phase1': 12 });
  for (const id of ['solar_stopped', 'phase_current_high']) {
    const card = require(`../.homeycompose/flow/triggers/${id}.json`);
    assert.deepStrictEqual(Object.keys(fired(id)[0].tokens).sort(), card.tokens.map((t) => t.name).sort(), id);
  }
});

/* ---------------- CSV export ---------------- */

test('history CSV: fixed format, empty cells when unknown, days without data left out', () => {
  const { historyCsv, HEADER } = require('../lib/HistoryCsv');
  const rows = [
    { date: '2026-06-13', bought: null, batterySoc: 50 },
    {
      date: '2026-06-14', bought: 1.23456, selfSufficiency: 0.4567, sold: 0, solar: null, complete: 1,
    },
    { date: '2026-06-15', bought: 2, complete: 1 },
  ];
  const result = historyCsv(rows, '2026-06-15');
  const lines = result.csv.split('\r\n');
  assert.strictEqual(lines[0], HEADER.join(','));
  const cells = Object.fromEntries(HEADER.map((name, i) => [name, lines[1].split(',')[i]]));
  assert.deepStrictEqual([cells.date, cells.complete, cells.bought_kwh, cells.sold_kwh, cells.solar_kwh, cells.self_sufficiency_pct],
    ['2026-06-14', 'yes', '1.235', '0', '', '45.7']);
  assert.match(lines[2], /^2026-06-15,no,2,/, 'today is not complete');
  assert.deepStrictEqual([result.days, result.from, result.to, lines.length], [2, '2026-06-14', '2026-06-15', 4]);
});

test('history CSV API: all stored days, not only the widget\'s 30', async () => {
  const { app, homey } = await setUp();
  for (let i = 1; i <= 40; i++) {
    app.history.record(new Date(JUNE_NOON - i * 24 * 60 * MIN).toISOString().slice(0, 10), { bought: i });
  }
  const result = await require('../api').getHistoryCsv({ homey });
  assert.ok(result.days >= 40);
  assert.match(result.filename, /^housepulse-history-2026-06-15\.csv$/);
});

test('current capabilities: an underscore works like a dot (Fronius: measure_current_l1)', () => {
  const of = (...capabilities) => PhaseCurrent.currentCapabilities({ capabilities });
  assert.deepStrictEqual(of('measure_current_l1', 'measure_current_l2', 'measure_current_l3'),
    ['measure_current_l1', 'measure_current_l2', 'measure_current_l3']);
  assert.deepStrictEqual(of('measure_current_pv1', 'measure_current_total'), []);
  assert.deepStrictEqual(['measure_current_l1', 'measure_current_l2', 'measure_current_phase3', 'measure_current_a'].map(PhaseCurrent.phaseName),
    ['L1', 'L2', 'L3', 'L1']);
});

test('current capabilities: with an underscore only phase names count, and the plain value stays', () => {
  const of = (...capabilities) => PhaseCurrent.currentCapabilities({ capabilities });
  assert.deepStrictEqual(of('measure_current', 'measure_current_limit'), ['measure_current']);
  assert.deepStrictEqual(of('measure_current_l1', 'measure_current_l2', 'measure_current_l3', 'measure_current_l1_max', 'measure_current_max'),
    ['measure_current_l1', 'measure_current_l2', 'measure_current_l3']);
});

test('phase current: a steady phase still counts while the same meter reports another one', () => {
  const MIN = 60 * 1000;
  const now = Date.parse('2026-06-15T12:00:00Z');
  const make = () => new PhaseCurrent({ today: () => '2026-06-15' });
  const phases = (current) => current.get(now).phases.map((p) => p.phase);

  const steady = make();
  steady.add('meter|measure_current_l1', 'measure_current_l1', 1.2, now - 27 * MIN);
  steady.add('meter|measure_current_l2', 'measure_current_l2', 1.5, now - 2 * MIN);
  steady.add('meter|measure_current_l3', 'measure_current_l3', 1, now - 4 * MIN);
  assert.deepStrictEqual(phases(steady), ['L1', 'L2', 'L3']);

  // No phase of the meter was reported lately: the meter is silent, all are old
  const silent = make();
  silent.add('meter|measure_current_l1', 'measure_current_l1', 1.2, now - 27 * MIN);
  silent.add('meter|measure_current_l2', 'measure_current_l2', 1.5, now - 20 * MIN);
  assert.strictEqual(silent.get(now).phases.length, 0);

  // Too old even beside a fresh phase
  const ancient = make();
  ancient.add('meter|measure_current_l1', 'measure_current_l1', 1.2, now - 3 * 60 * MIN);
  ancient.add('meter|measure_current_l2', 'measure_current_l2', 1.5, now - MIN);
  assert.deepStrictEqual(phases(ancient), ['L2']);

  // Another meter's fresh phase does not keep this meter's old phase
  const other = make();
  other.add('a|measure_current_l1', 'measure_current_l1', 1.2, now - 27 * MIN);
  other.add('b|measure_current_l2', 'measure_current_l2', 1.5, now - MIN);
  assert.deepStrictEqual(phases(other), ['L2']);
});
