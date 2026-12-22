'use strict';

/**
 * Self-repair and watchdog: devices that disappear and come back, apps that restart,
 * listeners that stop working and devices that go silent.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const EventLog = require('../lib/EventLog');
const DeviceHealth = require('../lib/DeviceHealth');
const HomeSetup = require('../lib/HomeSetup');
const LANGUAGES = require('./helpers/languages');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const SOLAR_APP = 'com.example.solar';
const driver = `homey:app:${SOLAR_APP}:dongle`;

function dongle(capabilities = { measure_power: 900, 'measure_power.solar': 4200, 'measure_power.battery': 0 }) {
  return new FakeDevice({ id: 'dongle', name: 'SDongle A', capabilities, driverId: driver });
}
const running = () => ({ [SOLAR_APP]: { id: SOLAR_APP, name: 'Solar', state: 'running', enabled: true } });
const types = (app) => app.eventLog.list().map((e) => e.type);

/* ---------------- Pure helpers ---------------- */

test('event log keeps the newest entries and survives a restart', () => {
  const log = new EventLog({ max: 3 });
  for (let i = 0; i < 5; i++) log.add('t', { detail: String(i) }, Date.UTC(2026, 0, 1, 0, i));
  assert.deepStrictEqual(log.list().map((e) => e.detail), ['4', '3', '2']);
  const restored = new EventLog({ data: JSON.parse(JSON.stringify(log.toJSON())), max: 3 });
  assert.strictEqual(restored.list()[0].detail, '4');
  assert.deepStrictEqual(new EventLog({ data: [null, { type: 'x' }] }).list(), [], 'bad entries dropped');
});

test('device health: activity, silence and missed updates', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const device = {
    capabilitiesObj: {
      measure_power: { value: 500, lastUpdated: new Date(now - 20 * MIN) },
      meter_power: { value: 10, lastUpdated: new Date(now - 30 * MIN) },
    },
  };
  assert.strictEqual(DeviceHealth.lastActivity(device), now - 20 * MIN);
  assert.strictEqual(DeviceHealth.isSilent(device, now, 15 * MIN), true);
  assert.strictEqual(DeviceHealth.isSilent(device, now, 25 * MIN), false);

  const received = new Map([['measure_power', { value: 400, at: now - 25 * MIN }], ['meter_power', { value: 10, at: now - 40 * MIN }]]);
  assert.deepStrictEqual(DeviceHealth.missedUpdates(device, ['measure_power', 'meter_power'], received, now, MIN), ['measure_power'],
    'newer, different value not received; meter has the same value');
  received.set('measure_power', { value: 500, at: now - 19 * MIN });
  assert.deepStrictEqual(DeviceHealth.missedUpdates(device, ['measure_power'], received, now, MIN), []);
  assert.strictEqual(DeviceHealth.capabilitiesChanged(['a', 'b'], ['b', 'a']), false);
  assert.strictEqual(DeviceHealth.capabilitiesChanged(['a'], ['a', 'b']), true);
});

/* ---------------- A: self-repair ---------------- */

test('a device that disappears is looked for again and continues where it was', async () => {
  const { app, devices, realtime } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });

  devices.dongle.remove();
  const original = devices.dongle;
  delete devices.dongle;
  await flush();
  assert.ok(types(app).includes('device_missing'));

  // Not back yet: retried, still missing
  await app.checkHealth(Date.now() + 6 * MIN);
  assert.ok(!app.watchers.has('dongle'));

  // The app re-creates the device (same id): found at the next retry
  devices.dongle = dongle();
  await app.checkHealth(Date.now() + 12 * MIN);
  assert.ok(app.watchers.get('dongle').sources.has('dongle|measure_power.solar'));
  assert.ok(types(app).includes('device_back'));
  devices.dongle.report('measure_power.solar', 3100);
  assert.strictEqual(realtime.filter((e) => e.event === 'energy_update').at(-1).data.value, 3100);
  assert.notStrictEqual(devices.dongle, original);
});

test('a value that is missing when HousePulse connects is picked up once the app adds it', async () => {
  // The solar app has just restarted: the dongle has no solar value yet
  const { app, devices, realtime } = await createApp({ devices: [dongle({ measure_power: 900 })], apps: running() });
  const result = await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  assert.strictEqual(result.sources[0].missing, true);

  devices.dongle.setCapabilities({ measure_power: 900, 'measure_power.solar': 2500 });
  await flush();
  assert.ok(types(app).includes('reconnected'));
  devices.dongle.report('measure_power.solar', 2600);
  assert.strictEqual(realtime.filter((e) => e.event === 'energy_update').at(-1).data.value, 2600);
});

test('when the device\'s app runs again after a crash, its devices are listened to afresh', async () => {
  const apps = running();
  const { app, devices } = await createApp({ devices: [dongle()], apps });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  await app.checkHealth(Date.now()); // learns the app state

  apps[SOLAR_APP].state = 'crashed';
  await app.checkHealth(Date.now());
  apps[SOLAR_APP].state = 'running';
  await app.checkHealth(Date.now());

  assert.deepStrictEqual(types(app).filter((t) => t.startsWith('app_') || t === 'reconnected').reverse(),
    ['app_stopped', 'app_running', 'reconnected']);
  assert.strictEqual(devices.dongle.activeInstances('measure_power.solar').length, 1, 'one fresh listener');
});

/* ---------------- B: watchdog ---------------- */

test('updates our listener missed lead to a reconnect; twice in a row resets the API connection', async () => {
  const { app, devices } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const t0 = Date.now();

  // Homey got a new value a minute later, but our listener was not told
  devices.dongle.updateSilently('measure_power.solar', 1234, new Date(t0 + MIN));
  await app.checkHealth(t0 + 6 * MIN);
  assert.ok(app.eventLog.list().some((e) => e.type === 'reconnected' && /missed updates/.test(e.detail)));

  // Again after the reconnect: the connection itself is broken
  devices.dongle.updateSilently('measure_power.solar', 999, new Date(t0 + 9 * MIN));
  await app.checkHealth(t0 + 12 * MIN);
  assert.ok(types(app).includes('api_reset'));
  assert.ok(app.watchers.get('dongle').sources.has('dongle|measure_power.solar'), 'listening again after the reset');
});

test('a silent device: reconnect first, then the flow, then "reports again"', async () => {
  const { app, devices, flowTriggers } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const t0 = Date.now(); // the fake device's values are an hour old: silent

  await app.checkHealth(t0 + 6 * MIN);
  assert.ok(app.eventLog.list().some((e) => e.type === 'reconnected' && e.detail === 'silent'));
  assert.strictEqual(flowTriggers.length, 0, 'no flow before the reconnect had a chance');

  await app.checkHealth(t0 + 12 * MIN);
  assert.strictEqual(flowTriggers.length, 1);
  assert.strictEqual(flowTriggers[0].id, 'source_silent');
  assert.strictEqual(flowTriggers[0].tokens.device, 'SDongle A');
  assert.strictEqual(flowTriggers[0].tokens.app, SOLAR_APP);
  assert.ok(flowTriggers[0].tokens.minutes >= 60);

  await app.checkHealth(t0 + 18 * MIN);
  assert.strictEqual(flowTriggers.length, 1, 'only once per silence');

  devices.dongle.report('measure_power.solar', 2000, new Date(t0 + 20 * MIN));
  await app.checkHealth(t0 + 24 * MIN);
  assert.deepStrictEqual(flowTriggers.map((f) => f.id), ['source_silent', 'source_back']);
  assert.ok(types(app).includes('device_reporting'));
});

test('a silent device whose app stops or that goes unavailable is not reported as back', async () => {
  const apps = running();
  const { app, devices, flowTriggers } = await createApp({ devices: [dongle()], apps });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const t0 = Date.now();
  await app.checkHealth(t0 + 6 * MIN);
  await app.checkHealth(t0 + 12 * MIN);

  apps[SOLAR_APP].state = 'crashed';
  await app.checkHealth(t0 + 18 * MIN);
  apps[SOLAR_APP].state = 'running';
  devices.dongle.setAvailable(false);
  await app.checkHealth(t0 + 24 * MIN);
  assert.deepStrictEqual(flowTriggers.map((f) => f.id), ['source_silent']);
  assert.ok(!types(app).includes('device_reporting'));

  devices.dongle.setAvailable(true);
  devices.dongle.report('measure_power.solar', 2000, new Date(t0 + 26 * MIN));
  await app.checkHealth(t0 + 30 * MIN);
  assert.deepStrictEqual(flowTriggers.map((f) => f.id), ['source_silent', 'source_back']);
});

test('a device whose app is stopped is not reported as silent', async () => {
  const apps = running();
  apps[SOLAR_APP].state = 'stopped';
  const { app, flowTriggers } = await createApp({ devices: [dongle()], apps });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const t0 = Date.now();
  await app.checkHealth(t0 + 6 * MIN);
  await app.checkHealth(t0 + 12 * MIN);
  assert.strictEqual(flowTriggers.length, 0);
  assert.ok(!types(app).includes('device_silent'));
});

/* ---------------- D: event log in diagnostics ---------------- */

test('events are in the diagnostics report (names hidden when anonymised) and saved', async () => {
  const { app, devices, store } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  devices.dongle.setAvailable(false);
  devices.dongle.setAvailable(true);

  const plain = await app.buildDiagnostics({ anonymize: false });
  assert.deepStrictEqual(plain.events.slice(0, 2).map((e) => [e.type, e.device]),
    [['device_available', 'SDongle A'], ['device_unavailable', 'SDongle A']]);
  assert.ok(!('deviceId' in plain.events[0]) || plain.events[0].deviceId === undefined);
  const anon = await app.buildDiagnostics({ anonymize: true });
  assert.ok(anon.events.every((e) => e.device !== 'SDongle A'));

  app.saveState();
  assert.ok(store.eventLog.some((e) => e.type === 'device_unavailable'));
});

test('a car that only reports its battery level is never called silent (cars sleep)', async () => {
  const car = new FakeDevice({
    id: 'car', name: 'EV', cls: 'vehicle', virtualClass: 'car', capabilities: { measure_battery: 60 }, driverId: driver,
  });
  const { app, flowTriggers } = await createApp({ devices: [car], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['car'] });
  const t0 = Date.now();
  await app.checkHealth(t0 + 6 * MIN);
  await app.checkHealth(t0 + 12 * MIN);
  assert.strictEqual(flowTriggers.length, 0);
  assert.ok(!types(app).includes('reconnected'));
});

/* ---------------- A device at rest is not silent ---------------- */

test('isSilent: a device at rest (0 W) is not silent, one that stopped while working is', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const device = (watts) => ({ capabilitiesObj: { measure_power: { value: watts, lastUpdated: new Date(now - 3 * 60 * MIN) } } });
  const options = { powerCapabilities: ['measure_power'], idleWatts: 10, idleSilentMs: 6 * 60 * MIN };
  assert.strictEqual(DeviceHealth.isSilent(device(0), now, 15 * MIN, options), false, 'at rest');
  assert.strictEqual(DeviceHealth.isSilent(device(-1470), now, 15 * MIN, options), true, 'stopped while discharging');
  assert.strictEqual(DeviceHealth.isSilent(device(0), now, 15 * MIN), true, 'without the options it is the old rule');
});

test('isSilent: a device at rest still goes silent after the long limit; a missing power value is not rest', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const device = (watts, hours) => ({ capabilitiesObj: { measure_power: { value: watts, lastUpdated: new Date(now - hours * 60 * MIN) } } });
  const options = { powerCapabilities: ['measure_power'], idleWatts: 10, idleSilentMs: 6 * 60 * MIN };
  assert.strictEqual(DeviceHealth.isSilent(device(0, 5), now, 15 * MIN, options), false, 'at rest for 5 h');
  assert.strictEqual(DeviceHealth.isSilent(device(0, 7), now, 15 * MIN, options), true, 'at rest for 7 h');
  assert.strictEqual(DeviceHealth.isSilent(device(null, 1), now, 15 * MIN, options), true, 'null power');
  assert.strictEqual(DeviceHealth.isSilent(device(10, 1), now, 15 * MIN, options), true, 'exactly 10 W is working');
});

test('a battery at rest that writes nothing for hours is not reconnected or reported as silent', async () => {
  const battery = new FakeDevice({
    id: 'luna', name: 'Luna', capabilities: { measure_power: 0, measure_battery: 28 }, driverId: driver,
  });
  const { app, flowTriggers } = await createApp({ devices: [battery], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['luna'] });
  const t0 = Date.now(); // the fake device's values are an hour old
  await app.checkHealth(t0 + 6 * MIN);
  await app.checkHealth(t0 + 12 * MIN);
  assert.strictEqual(flowTriggers.length, 0);
  assert.ok(!types(app).includes('reconnected') && !types(app).includes('device_silent'));
});

test('a meter read only for the grid voltage is reconnected when its updates are missed', async () => {
  const grid = new FakeDevice({ id: 'grid', name: 'Grid', capabilities: { measure_power: 500 }, driverId: driver });
  const meter = new FakeDevice({ id: 'dtsu', name: 'DTSU', capabilities: { 'measure_voltage.phase1': 231 }, driverId: driver });
  const { app } = await createApp({ devices: [grid, meter], apps: running() });
  await app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid'], split: { grid: ['grid'], solar: [], ev: [], battery: [], voltageDevice: 'dtsu' },
  });
  const t0 = Date.now();

  meter.updateSilently('measure_voltage.phase1', 240, new Date(t0 + MIN));
  await app.checkHealth(t0 + 6 * MIN);
  assert.ok(app.eventLog.list().some((e) => e.type === 'reconnected' && /missed updates/.test(e.detail) && e.deviceId === 'dtsu'));
});

test('the main fuse of a widget not seen for a day is no longer saved', () => {
  const setup = new HomeSetup({ now: 0 });
  const roles = { grid: ['grid'], solar: [], ev: [], battery: [], mainFuse: 25 };
  setup.offer(roles, 'old', 0);
  setup.offer(roles, 'new', 25 * 60 * MIN);
  assert.deepStrictEqual(setup.toJSON().fuses.map(([id]) => id), ['new']);
});

/* ---------------- A device that keeps changing availability ---------------- */

test('event log: a device going unavailable and available over and over becomes one entry with a count', () => {
  const log = new EventLog();
  const at = (minutes) => Date.UTC(2026, 0, 1, 3, minutes);
  const device = { deviceId: 'd3', device: 'Luna', app: 'com.example' };
  const other = { deviceId: 'd2', device: 'Inverter', app: 'com.example' };
  for (let i = 0; i < 3; i++) {
    log.add('device_unavailable', device, at(i * 10));
    log.add('device_unavailable', other, at(i * 10));
    log.add('device_available', device, at(i * 10 + 5));
  }
  // Three changes of "Luna" are still single entries; the fourth makes them one
  log.add('device_unavailable', device, at(30));
  const luna = log.list().filter((e) => e.deviceId === 'd3');
  assert.strictEqual(luna.length, 1);
  assert.deepStrictEqual([luna[0].type, luna[0].count, luna[0].state, luna[0].device], ['device_flapping', 7, 'unavailable', 'Luna']);
  assert.strictEqual(luna[0].detail, '7 changes');
  // The other device keeps its own entries
  assert.ok(log.list().filter((e) => e.deviceId === 'd2').every((e) => e.type === 'device_unavailable'));
  // It stays the newest and counts on
  log.add('device_available', device, at(33));
  assert.strictEqual(log.list()[0].count, 8);
  assert.strictEqual(log.list().filter((e) => e.deviceId === 'd3').length, 1);
});

test('event log: changes more than an hour apart are not flapping', () => {
  const log = new EventLog();
  const device = { deviceId: 'd3', device: 'Luna' };
  for (let i = 0; i < 6; i++) log.add(i % 2 ? 'device_available' : 'device_unavailable', device, Date.UTC(2026, 0, 1, i * 2));
  assert.strictEqual(log.list().length, 6);
  assert.ok(log.list().every((e) => e.type !== 'device_flapping'));
});

test('the flapping event has a text in every language', () => {
  for (const lang of LANGUAGES) {
    const { settings } = require(`../locales/${lang}.json`);
    assert.ok(/\{name\}/.test(settings.event_device_flapping || ''), `${lang}: event_device_flapping`);
  }
});

test('event log: the flapping entry keeps when it began, the latest state and the latest name', () => {
  const log = new EventLog();
  const at = (minutes) => Date.UTC(2026, 0, 1, 3, minutes);
  const device = (name) => ({ deviceId: 'd3', device: name, app: 'com.example' });
  for (let i = 0; i < 4; i++) log.add(i % 2 ? 'device_available' : 'device_unavailable', device('Luna'), at(i * 5));
  log.add('device_unavailable', device('Luna 2'), at(20));
  const [entry] = log.list();
  assert.strictEqual(entry.type, 'device_flapping');
  assert.strictEqual(entry.count, 5);
  assert.strictEqual(entry.since, new Date(at(0)).toISOString(), 'the first change of the run');
  assert.strictEqual(entry.state, 'unavailable');
  assert.strictEqual(entry.device, 'Luna 2', 'a renamed device shows its new name');
});

test('event log: a saved flapping entry without a count counts on, and a full log stays at its limit', () => {
  const at = (minutes) => Date.UTC(2026, 0, 1, 3, minutes);
  const saved = [{
    at: new Date(at(0)).toISOString(), type: 'device_flapping', deviceId: 'd3', device: 'Luna',
  }];
  const log = new EventLog({ data: saved });
  log.add('device_available', { deviceId: 'd3', device: 'Luna' }, at(5));
  assert.strictEqual(log.list()[0].count, 1);

  const full = new EventLog({ max: 5 });
  for (let i = 0; i < 5; i++) full.add('device_missing', { deviceId: `x${i}` }, at(i));
  for (let i = 0; i < 8; i++) full.add(i % 2 ? 'device_available' : 'device_unavailable', { deviceId: 'd3' }, at(10 + i));
  assert.ok(full.list().length <= 5, 'never more than the limit');
  assert.strictEqual(full.list()[0].type, 'device_flapping');
});

test('the recent events carry the flapping count, state and start for the settings page', async () => {
  const { app } = await createApp({ devices: [] });
  const watcher = { deviceId: 'd3', name: 'Luna' };
  for (let i = 0; i < 4; i++) app.logEvent(i % 2 ? 'device_available' : 'device_unavailable', watcher);
  const { events } = await app.getRecentEvents();
  const [first] = events;
  assert.strictEqual(first.type, 'device_flapping');
  assert.strictEqual(first.count, 4);
  assert.strictEqual(first.state, 'available');
  assert.ok(first.since);
});

test('event log: a change without a device name does not erase the name an earlier change had', () => {
  const log = new EventLog();
  const at = (minutes) => Date.UTC(2026, 0, 1, 3, minutes);
  for (let i = 0; i < 4; i++) log.add(i % 2 ? 'device_available' : 'device_unavailable', { deviceId: 'd', device: 'Luna' }, at(i * 5));
  log.add('device_unavailable', { deviceId: 'd', device: undefined, app: undefined }, at(20));
  assert.strictEqual(log.list()[0].device, 'Luna');
  // The same when the very change that makes the run flapping has no name
  const other = new EventLog();
  for (let i = 0; i < 3; i++) other.add(i % 2 ? 'device_available' : 'device_unavailable', { deviceId: 'd', device: 'Luna' }, at(i * 5));
  other.add('device_available', { deviceId: 'd', device: undefined }, at(15));
  assert.strictEqual(other.list()[0].type, 'device_flapping');
});

/* ---------------- Errors of the health check ---------------- */

test('a failed health check is not a missing device, unless the API says it is gone', async () => {
  const { app } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const api = await app.getApi();
  const getDevice = api.devices.getDevice;

  api.devices.getDevice = async () => { throw new Error('socket hang up'); };
  await app.checkHealth(Date.now() + 6 * MIN);
  assert.ok(app.watchers.has('dongle'), 'a timeout leaves the device watched');
  assert.ok(!types(app).includes('device_missing'));

  api.devices.getDevice = async () => { throw Object.assign(new Error('Device is gone'), { statusCode: 404 }); };
  await app.checkHealth(Date.now() + 12 * MIN);
  assert.ok(!app.watchers.has('dongle'), 'a 404 means it was removed');
  assert.ok(types(app).includes('device_missing'));
  api.devices.getDevice = getDevice;
});

test('a tick step that throws does not stop the others, and a throwing value handler does not escape', async () => {
  const { app, devices } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const errors = [];
  app.error = (...args) => errors.push(args.join(' '));

  let ticked = 0;
  app.ledger.tick = () => { throw new Error('boom'); };
  app.updateSplit = () => { ticked++; };
  assert.doesNotThrow(() => app.onTick());
  assert.strictEqual(ticked, 1, 'the next step still ran');
  assert.ok(errors.some((line) => line.includes('ledger') && line.includes('boom')));

  app.recordPower = () => { throw new Error('bang'); };
  assert.doesNotThrow(() => devices.dongle.report('measure_power.solar', 100, new Date()));
  assert.ok(errors.some((line) => line.includes('bang')));
});

test('a device whose health check keeps failing with an unknown error is taken as gone after three checks', async () => {
  const { app } = await createApp({ devices: [dongle()], apps: running() });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['dongle|measure_power.solar'] });
  const api = await app.getApi();
  api.devices.getDevice = async () => { throw new Error('device_unreachable'); };

  await app.checkHealth(Date.now() + 6 * MIN);
  await app.checkHealth(Date.now() + 12 * MIN);
  assert.ok(app.watchers.has('dongle'), 'two failures in a row are still tolerated');
  await app.checkHealth(Date.now() + 18 * MIN);
  assert.ok(!app.watchers.has('dongle'), 'the third one is taken as gone');
  assert.ok(types(app).includes('device_missing'));
});
