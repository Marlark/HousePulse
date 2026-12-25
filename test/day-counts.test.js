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
        if (id === 'soc') {
          if (value !== undefined) world.devices.bat.report('measure_battery', value, new Date());
        }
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

test('the battery\'s lowest level and the time below the reserve level', async () => {
  const { pass, today, app } = await setUp({ extra: { batteryReserve: 20 } });
  assert.strictEqual(app.homeSetup.config.batteryReserve, 20);
  await pass(10, { grid: 500, sun: 0, bat: -1000, soc: 30 });
  await pass(40, { soc: 15 });
  await pass(20, { bat: 1000, soc: 25 });
  const row = today();
  assert.strictEqual(row.batteryMinSoc, 15);
  assert.ok(row.batteryLowMinutes >= 39 && row.batteryLowMinutes <= 41, `about 40 min, got ${row.batteryLowMinutes}`);
});

test('without a reserve level only the lowest level is kept', async () => {
  const { pass, today } = await setUp();
  await pass(5, { grid: 500, sun: 0, bat: 0, soc: 42 });
  assert.strictEqual(today().batteryMinSoc, 42);
  assert.strictEqual(today().batteryLowMinutes, null, 'no reserve level chosen');
});

test('a level that is not reported again still counts below the reserve', async () => {
  const { pass, today } = await setUp({ extra: { batteryReserve: 50 } });
  await pass(1, { grid: 500, sun: 0, bat: 0, soc: 40 });
  // From here only the power is reported: many batteries write their level only when it changes.
  await pass(30, { soc: undefined });
  const minutes = today().batteryLowMinutes;
  assert.ok(minutes >= 30 && minutes <= 31, `the held level counts, got ${minutes}`);
});

test('a reserve level outside 1–99 % is ignored', async () => {
  const { app } = await setUp({ extra: { batteryReserve: 150 } });
  assert.strictEqual(app.homeSetup.config.batteryReserve, undefined);
});

test('the CSV export has the new day figures as the last columns', () => {
  const { historyCsv, HEADER } = require('../lib/HistoryCsv');
  assert.deepStrictEqual(HEADER.slice(-8), ['values_missing_min', 'without_grid_min', 'battery_lowest_level_pct', 'battery_below_reserve_min', 'base_load_w', 'battery_lasted_night', 'battery_empty_at_min', 'grid_rewards_min']);
  const rows = [
    { date: '2026-06-14', offGridMinutes: 300, batteryMinSoc: 8 }, // counts alone: no row
    {
      date: '2026-06-15', bought: 2, offGridMinutes: 95, batteryMinSoc: 12.5, batteryLowMinutes: 40,
    },
  ];
  const lines = historyCsv(rows, '2026-06-15').csv.split('\r\n');
  assert.strictEqual(lines.length, 3);
  assert.match(lines[1], /,95,12\.5,40,,,,$/);
});

test('meter energy reported after midnight is added to the day that ended and to its month, once', async () => {
  const start = Date.parse('2026-06-30T23:00:00+02:00');
  mock.timers.enable({ apis: ['Date'], now: start });
  const grid = device('grid', { measure_power: 500, meter_power: 100 });
  grid.capabilitiesObj.meter_power.lastUpdated = new Date(start);
  const { app, homey } = await createApp({ devices: [grid], homeMeters: [] });
  app.homey.clock.getTimezone = () => 'Europe/Stockholm';
  const split = { grid: ['grid'], solar: [], battery: [], ev: [], invert: {} };
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid'], split });
  await flush();
  grid.report('meter_power', 100, new Date());
  app.onTick();
  mock.timers.tick(30 * MIN); // 23:30
  grid.report('meter_power', 101, new Date());
  mock.timers.tick(29 * MIN);
  app.onTick();
  mock.timers.tick(2 * MIN); // 00:01
  app.onTick();
  assert.strictEqual(app.history.days.get('2026-06-30').bought, 1);

  mock.timers.tick(29 * MIN); // 00:30, an hour after the last reading
  grid.report('meter_power', 105, new Date());
  app.onTick();
  assert.strictEqual(app.history.days.get('2026-06-30').bought, 3, 'half of the 4 kWh');
  assert.strictEqual(app.periodTotals.month('2026-06').bought, 3);
  assert.strictEqual(app.ledger.get('grid').inKwh, 2);
  assert.strictEqual(homey.settings.get('dayHistory')['2026-06-30'].bought, 3, 'saved at once');
});
