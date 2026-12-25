'use strict';

/** The condition "the solar surplus is above". */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const NOON = Date.parse('2026-06-15T10:00:00Z');

afterEach(() => mock.timers.reset());

const device = (id, capabilities) => new FakeDevice({ id, name: id, capabilities });

async function setUp() {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = [
    device('grid', { measure_power: 0 }),
    device('sun', { measure_power: 0 }),
    device('bat', { measure_power: 0, measure_battery: 93 }),
  ];
  const world = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: ['sun'], battery: ['bat'], ev: [], invert: {},
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'bat'], split });
  await flush();
  /** The grid and solar report now; the battery is left as it is. */
  const report = (grid, sun) => {
    world.devices.grid.report('measure_power', grid, new Date());
    world.devices.sun.report('measure_power', sun, new Date());
  };
  const above = (watts) => world.flowCard('solar_surplus_above').run({ watts });
  return { ...world, report, above };
}

test('a battery at rest, silent for over half an hour, still gives an answer', async () => {
  const { devices, report, above } = await setUp();
  devices.bat.report('measure_power', 0, new Date());
  mock.timers.tick(45 * MIN);
  report(-2000, 3000);
  assert.strictEqual(await above(1500), true);
  report(1500, 100);
  assert.strictEqual(await above(50), false);
});

test('a battery last seen working, and silent since, gives no answer', async () => {
  const { devices, report, above } = await setUp();
  devices.bat.report('measure_power', -2000, new Date());
  mock.timers.tick(45 * MIN);
  report(-2000, 3000);
  await assert.rejects(above(50));
});

test('what a selling battery sends out is not surplus', async () => {
  const { devices, report, above } = await setUp();
  report(-2000, 500);
  devices.bat.report('measure_power', -1800, new Date());
  assert.strictEqual(await above(150), true);
  assert.strictEqual(await above(250), false);
});

test('a grid value 20 minutes old still answers the condition, but does not start the trigger', async () => {
  const { app, devices, report, above } = await setUp();
  report(-2000, 3000);
  devices.bat.report('measure_power', 0, new Date());
  mock.timers.tick(20 * MIN); // a meter that only reports changes
  assert.strictEqual(await above(1500), true);
  assert.strictEqual(app.solarSurplus(), null, 'the trigger keeps the 10 minute limit');
  mock.timers.tick(15 * MIN);
  await assert.rejects(above(50), 'over 30 minutes is too old');
});
