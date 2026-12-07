'use strict';

/**
 * The "home battery has stood still" flow card: runs once per still period, not when the battery
 * has a reason to stand still (almost empty or almost full), and again after it has worked.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const NOON = Date.parse('2026-06-15T10:00:00Z');

afterEach(() => mock.timers.reset());

const device = (id, capabilities) => new FakeDevice({ id, name: id, capabilities });

async function setUp({ minutes = 30, soc = 40, battery = ['bat'] } = {}) {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = [
    device('grid', { measure_power: 0 }),
    device('sun', { measure_power: 0 }),
    device('bat', { measure_power: 0, measure_battery: soc }),
  ];
  const world = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: ['sun'], battery, ev: [], invert: {},
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', ...battery], split });
  await flush();
  world.homey.flow.getTriggerCard('battery_idle').args = [{ minutes }];
  await world.app.refreshFlowArgs('battery_idle');

  let last = {};
  /** `count` minutes of the given powers, reported and ticked every minute (onTick, as in the app). */
  const pass = async (count, powers = {}) => {
    last = { ...last, ...powers };
    for (let m = 0; m < count; m++) {
      for (const [id, value] of Object.entries(last)) {
        if (value !== undefined) world.devices[id].report('measure_power', value, new Date());
      }
      mock.timers.tick(MIN);
      world.app.onTick();
    }
    await flush();
  };
  const fired = () => world.flowTriggers.filter((f) => f.id === 'battery_idle');
  return { ...world, pass, fired };
}

test('runs once when the battery has stood still long enough, and again after it has worked', async () => {
  const { pass, fired, app } = await setUp({ minutes: 30 });
  await pass(25, { grid: 1000, sun: 0, bat: 0 });
  assert.strictEqual(fired().length, 0, 'not still long enough');
  await pass(10);
  assert.strictEqual(fired().length, 1);
  assert.deepStrictEqual(fired()[0].tokens, { minutes: 30, soc: 40 });
  assert.deepStrictEqual(fired()[0].state, { minutes: 30 }, 'only flows with the same time run');
  await pass(60);
  assert.strictEqual(fired().length, 1, 'once per still period');

  await pass(3, { bat: 100 });
  await pass(40, { bat: 0 });
  assert.strictEqual(fired().length, 1, 'working at 100 W is not enough to run it again');

  await pass(3, { bat: -1500, grid: 0 });
  await pass(35, { bat: 0, grid: 1000 });
  assert.strictEqual(fired().length, 2, 'again after it has worked');
  const events = app.eventLog.toJSON().filter((e) => e.type === 'battery_idle');
  assert.strictEqual(events.length, 2);
  assert.strictEqual(events[0].detail, 'still for 30 min');
});

test('a battery that moves a little still counts as standing still', async () => {
  const { pass, fired } = await setUp({ minutes: 20 });
  await pass(25, { grid: 500, sun: 0, bat: 30 });
  assert.strictEqual(fired().length, 1);
});

test('working the battery starts the time over', async () => {
  const { pass, fired } = await setUp({ minutes: 30 });
  await pass(20, { grid: 1000, sun: 0, bat: 0 });
  await pass(1, { bat: 800 });
  await pass(20, { bat: 0 });
  assert.strictEqual(fired().length, 0);
});

test('almost empty while the house buys power: a reason to stand still', async () => {
  const { pass, fired } = await setUp({ minutes: 30, soc: 8 });
  await pass(60, { grid: 1000, sun: 0, bat: 0 });
  assert.strictEqual(fired().length, 0, 'empty and buying');
  await pass(40, { grid: -1500, sun: 2000 });
  assert.strictEqual(fired().length, 1, 'empty while selling solar: it should charge');
  assert.strictEqual(fired()[0].tokens.soc, 8);
});

test('almost full while power goes out to the grid: a reason to stand still', async () => {
  const { pass, fired } = await setUp({ minutes: 30, soc: 97 });
  await pass(60, { grid: -2000, sun: 2500, bat: 0 });
  assert.strictEqual(fired().length, 0, 'full and selling');
  await pass(40, { grid: 1500, sun: 0 });
  assert.strictEqual(fired().length, 1, 'full while buying: it could discharge');
});

test('no value from the battery: unknown, not standing still', async () => {
  const { pass, fired, devices } = await setUp({ minutes: 10 });
  await pass(5, { grid: 1000, sun: 0, bat: 0 });
  devices.bat.setAvailable(false);
  await flush();
  await pass(30, { bat: undefined }); // an unavailable device sends nothing
  assert.strictEqual(fired().length, 0);
});

test('two batteries, one charging and one discharging, are not standing still', async () => {
  const world = await setUp({ minutes: 10 });
  const { app } = world;
  app.homeSetup.config.battery.push('bat2');
  const sources = new Map([['bat', 1500], ['bat2', -1500]]);
  app.watchedSource = (id) => ({ watcher: { available: true, deviceId: id }, source: { power: 'measure_power' } });
  app.ledger.getPower = (id) => ({ value: sources.get(id), ts: Date.now() });
  assert.strictEqual(app.batteryActivity(), 3000);
});

test('a "level only" battery source (no power) does not stop the card', async () => {
  const world = await setUp({ minutes: 10, battery: ['bat', 'bat|measure_battery'] });
  assert.ok(world.app.watchedSource('bat|measure_battery'), 'the level-only source is followed');
  await world.pass(15, { grid: 1000, sun: 0, bat: 0 });
  assert.strictEqual(world.fired().length, 1);
});

test('almost full and the grid value unknown: no time counts', async () => {
  const { pass, fired, devices } = await setUp({ minutes: 20, soc: 97 });
  await pass(2, { grid: 1000, sun: 0, bat: 0 });
  devices.grid.setAvailable(false);
  await flush();
  await pass(60, { grid: undefined });
  assert.strictEqual(fired().length, 0);
});

test('with a reserve level set, "almost empty" is that level instead of 10 %', async () => {
  const { pass, fired, app } = await setUp({ minutes: 30, soc: 21 });
  app.homeSetup.config.batteryReserve = 20;
  await pass(60, { grid: 1000, sun: 0, bat: 0 });
  assert.strictEqual(fired().length, 0, 'stopped just above its reserve while buying: a reason');
  app.homeSetup.config.batteryReserve = 10;
  await pass(40);
  assert.strictEqual(fired().length, 1, 'with a lower reserve, 21 % is not almost empty');
});

test('every tag of the card is sent', async () => {
  const { pass, fired } = await setUp({ minutes: 5 });
  await pass(10, { grid: 1000, sun: 0, bat: 0 });
  const card = require('../.homeycompose/flow/triggers/battery_idle.json');
  assert.deepStrictEqual(Object.keys(fired()[0].tokens).sort(), card.tokens.map((t) => t.name).sort());
  assert.deepStrictEqual(card.args.map((a) => a.name), ['minutes']);
});
