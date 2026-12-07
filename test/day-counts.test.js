'use strict';

/**
 * Counts per day from the minute ticks: hours without the grid (idea 1), and the home battery's
 * lowest level and time below the reserve level (idea 2). See lib/DayGaps.js.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const DayGaps = require('../lib/DayGaps');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const NOON = Date.parse('2026-06-15T10:00:00Z');

afterEach(() => mock.timers.reset());

const device = (id, capabilities) => new FakeDevice({ id, name: id, capabilities });

async function setUp({ solar = true, battery = true, extra = {} } = {}) {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = [device('grid', { measure_power: 0 })];
  if (solar) devices.push(device('sun', { measure_power: 0 }));
  if (battery) devices.push(device('bat', { measure_power: 0, measure_battery: 50 }));
  const world = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: solar ? ['sun'] : [], battery: battery ? ['bat'] : [], ev: [], invert: {}, ...extra,
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: devices.map((d) => d.id), split });
  await flush();
  let last = {};
  const pass = async (count, powers = {}) => {
    last = { ...last, ...powers };
    for (let m = 0; m < count; m++) {
      for (const [id, value] of Object.entries(last)) {
        if (id === 'soc') world.devices.bat.report('measure_battery', value, new Date());
        else if (value !== undefined) world.devices[id].report('measure_power', value, new Date());
      }
      mock.timers.tick(MIN);
      world.app.onTick();
    }
    await flush();
  };
  const today = () => world.app.history.list(1, world.app.ledger.today())[0];
  return { ...world, pass, today };
}

test('DayGaps counts the minutes without the grid; unknown minutes count as neither', () => {
  const day = () => 'd1';
  const gaps = new DayGaps({ today: day });
  assert.strictEqual(gaps.figures('d1').offGridMinutes, null, 'nothing counted yet');
  for (let m = 0; m <= 30; m++) gaps.tick(false, m * MIN, { offGrid: m > 10 ? true : (m > 5 ? null : false) });
  assert.strictEqual(gaps.figures('d1').offGridMinutes, 20, 'minutes 11–30');
  const restarted = new DayGaps({ today: day, data: JSON.parse(JSON.stringify(gaps)) });
  assert.strictEqual(restarted.figures('d1').offGridMinutes, 20, 'kept over a restart');
  assert.strictEqual(restarted.figures('d0').offGridMinutes, null, 'another day');
});

test('the history row says how long the home went without buying from the grid', async () => {
  const { pass, today } = await setUp();
  await pass(30, { grid: 800, sun: 0, bat: 0 });
  await pass(45, { grid: -500, sun: 3000, bat: 2000 });
  await pass(15, { grid: 30, sun: 1500, bat: 0 }); // a few watts bought: meter noise
  await pass(10, { grid: 400, sun: 0 });
  const minutes = today().offGridMinutes;
  assert.ok(minutes >= 59 && minutes <= 61, `about 60 min, got ${minutes}`);
});

test('without solar and battery, hours without the grid are not counted', async () => {
  const { pass, today } = await setUp({ solar: false, battery: false });
  await pass(20, { grid: 0 });
  assert.strictEqual(today().offGridMinutes, null);
});

test('without a grid value, the minutes count as neither', async () => {
  const { pass, today, devices } = await setUp();
  await pass(10, { grid: 0, sun: 1000, bat: 0 });
  devices.grid.setAvailable(false);
  await flush();
  await pass(60, { grid: undefined });
  const minutes = today().offGridMinutes;
  assert.ok(minutes >= 9 && minutes <= 11, `about 10 min, got ${minutes}`);
});
