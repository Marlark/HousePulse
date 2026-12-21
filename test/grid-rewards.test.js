'use strict';

/** When Tibber Grid Rewards controlled the home battery. */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const DayCurve = require('../lib/DayCurve');
const DayHistory = require('../lib/DayHistory');
const { buildBackup, parseBackup, restoreBackup } = require('../lib/Backup');
const PeriodTotals = require('../lib/PeriodTotals');
const Records = require('../lib/Records');
const { createApp, FakeDevice, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;
afterEach(() => mock.timers.reset());

const APP = 'homey:app:io.github.marlark.tibbergridrewards';
const battery = (state = 'available') => new FakeDevice({
  id: 'grb', name: 'GR Batt', driverId: `${APP}:flex-device`, capabilities: { grid_reward_state: state, battery_activity: 'x' },
});
const car = () => new FakeDevice({
  id: 'grc', name: 'GR EV', driverId: `${APP}:flex-device`, capabilities: { grid_reward_state: 'delivering', flex_plugged_in: true },
});

async function app(devices) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T10:00:00Z') });
  const world = await createApp({ devices });
  await world.app.findSteering(Date.now());
  return world;
}

test('without the app there is nothing to say', async () => {
  const { app: home } = await app([]);
  assert.strictEqual(home.steeringNow(), null);
});

test('only the battery of that app counts, and follows its state', async () => {
  const device = battery();
  const { app: home } = await app([device, car()]);
  assert.strictEqual(home.steeringNow(), false, 'the car delivering is not the battery');
  device.report('grid_reward_state', 'delivering');
  assert.strictEqual(home.steeringNow(), true);
  device.setAvailable(false);
  assert.strictEqual(home.steeringNow(), null);
});

test('looking again keeps one listener, and stopping removes it', async () => {
  const device = battery('delivering');
  const { app: home } = await app([device]);
  await home.findSteering(Date.now() + 61 * 60000);
  assert.strictEqual(device.activeInstances('grid_reward_state').length, 1);
  await home.stopSteering();
  assert.strictEqual(device.activeInstances().length, 0);
});

test('the curve gives the share of a quarter and the minutes of the day', () => {
  const curve = new DayCurve();
  for (let minute = 0; minute < 15; minute++) curve.add({ gridRewards: minute < 6 ? 100 : 0 }, { date: '2026-06-15', hour: 0, minute });
  assert.strictEqual(curve.curves('2026-06-15').gridRewards[0], 40);
  assert.strictEqual(curve.steeredMinutes('2026-06-15'), 6);
  assert.strictEqual(curve.steeredMinutes('2026-06-16'), null);
  assert.strictEqual(new DayCurve({ data: curve.toJSON() }).steeredMinutes('2026-06-15'), 6);
});

test('the minutes are kept in a backup', () => {
  const history = new DayHistory();
  history.record('2026-06-14', { bought: 1, gridRewardMinutes: 90 });
  const text = buildBackup({ history, totals: new PeriodTotals(), records: new Records() });
  const to = { history: new DayHistory(), totals: new PeriodTotals(), records: new Records() };
  restoreBackup(parseBackup(text), to, '2026-06-15', { dryRun: false });
  assert.strictEqual(to.history.days.get('2026-06-14').gridRewardMinutes, 90);
});

test('a failed look keeps the listener in use and tries again soon', async () => {
  const device = battery('delivering');
  const { app: home } = await app([device]);
  const connect = device.connect.bind(device);
  device.connect = async () => { throw new Error('busy'); };
  const later = Date.now() + 61 * 60000;
  await assert.rejects(home.findSteering(later), /busy/);
  assert.strictEqual(home.steeringNow(), true);
  assert.strictEqual(device.activeInstances().length, 1);
  device.connect = connect;
  home.deviceCache = null;
  await home.findSteering(later + 5 * 60000);
  assert.strictEqual(device.activeInstances().length, 1);
});

test('a new API connection and a deleted device leave no old state behind', async () => {
  const device = battery('delivering');
  const { app: home } = await app([device]);
  device.remove();
  assert.strictEqual(home.steeringNow(), null);
  await home.resetApi('test');
  assert.strictEqual(device.activeInstances().length, 0);
  await home.findSteering(Date.now());
  assert.strictEqual(home.steeringNow(), true, 'looks again at once');
});

test('other followed devices do not restart the minutes of the day', () => {
  const curve = new DayCurve();
  const add = (minute, values) => curve.add(values, { date: '2026-06-15', hour: 1, minute });
  for (let minute = 0; minute < 10; minute++) add(minute, { grid: 100, gridRewards: 100 });
  curve.reset();
  for (let minute = 10; minute < 15; minute++) add(minute, { grid: 200, gridRewards: 100 });
  assert.strictEqual(curve.steeredMinutes('2026-06-15'), 15);
  assert.strictEqual(curve.curves('2026-06-15').grid[4], 200);
  curve.add({ gridRewards: 0 }, { date: '2026-06-16', hour: 0, minute: 0 });
  assert.strictEqual(curve.steeredMinutes('2026-06-16'), 0);
});

test('app: a delivering minute reaches both widgets, also while the grid meter is silent', async () => {
  const MIN = 60 * 1000;
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T10:00:00Z') });
  const grid = new FakeDevice({ id: 'grid', name: 'Meter', capabilities: { measure_power: 0 } });
  const sun = new FakeDevice({ id: 'sun', name: 'Solar', capabilities: { measure_power: 0 } });
  const bat = new FakeDevice({ id: 'bat', name: 'Battery', capabilities: { measure_power: 0, measure_battery: 40 } });
  const { app: home, homey } = await createApp({ devices: [grid, sun, bat, battery('delivering')] });
  await home.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid', 'sun', 'bat'],
    split: {
      grid: ['grid'], solar: ['sun'], ev: [], battery: ['bat'], invert: {},
    },
  });
  for (let i = 0; i < 45; i++) {
    mock.timers.tick(MIN);
    if (i < 30) grid.report('measure_power', 1000); // then nothing: its value grows old
    sun.report('measure_power', 1000);
    bat.report('measure_power', 2000);
    home.onTick();
    await flush();
  }
  const flow = await require('../widgets/battery_flow/api').getFlow({ homey });
  // The first minute only starts the look for the device.
  assert.strictEqual(flow.days.at(-1).gridRewardMinutes, 44);
  const view = home.getDayCurveView(Date.now());
  const quarters = view.curves.gridRewards.filter((share) => share !== null);
  assert.ok(quarters.length >= 2 && quarters.every((share) => share === 100), String(quarters));
});
