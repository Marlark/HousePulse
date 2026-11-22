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
