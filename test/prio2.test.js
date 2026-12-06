'use strict';

/**
 * The monthly summary card, the free current flow tag, today's peaks, the data quality count, the
 * comparison with yesterday and the battery's live figures.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const DayPeaks = require('../lib/DayPeaks');
const DayGaps = require('../lib/DayGaps');
const DaySnapshots = require('../lib/DaySnapshots');
const DayHistory = require('../lib/DayHistory');
const HomeSetup = require('../lib/HomeSetup');
const PeriodTotals = require('../lib/PeriodTotals');
const FlowTexts = require('../lib/FlowTexts');

delete process.env.DEBUG;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
// Noon in Stockholm, on a whole hour.
const NOON = Date.parse('2026-06-15T10:00:00Z');
const near = (actual, expected, margin, message) => assert.ok(
  Math.abs(actual - expected) <= margin, `${message || ''} ${actual} is not within ${margin} of ${expected}`,
);

afterEach(() => mock.timers.reset());

const device = (id, capabilities) => new FakeDevice({ id, name: id, capabilities });

async function setUp({
  now = NOON, mainFuse = 0, currents = false, extraCurrent = null,
} = {}) {
  mock.timers.enable({ apis: ['Date'], now });
  const devices = [
    device('grid', {
      measure_power: 0,
      ...(currents ? { 'measure_current.phase1': 0, 'measure_current.phase2': 0, 'measure_current.phase3': 0 } : {}),
      ...(extraCurrent ? { [extraCurrent]: 0 } : {}),
    }),
    device('sun', { measure_power: 0 }),
    device('bat', { measure_power: 0, measure_battery: 40 }),
    device('car', { measure_power: 0 }),
  ];
  const world = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: ['sun'], battery: ['bat'], ev: ['car'], invert: {}, mainFuse,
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

const IDLE = {
  grid: 500, sun: 0, bat: 0, car: 0,
};

/* ---------------- Monthly summary ---------------- */

test('the monthly summary runs once, after the month\'s last day, with every tag', async () => {
  // 30 June, noon in Stockholm.
  const { pass, fired } = await setUp({ now: Date.parse('2026-06-30T10:00:00Z') });
  await pass(11 * 60, IDLE);
  assert.strictEqual(fired('month_summary').length, 0);
  await pass(2 * 60);
  const [run, ...more] = fired('month_summary');
  assert.deepStrictEqual(more, []);
  assert.strictEqual(run.tokens.month, '2026-06');
  assert.strictEqual(run.tokens.days, 1);
  near(run.tokens.bought, 6, 0.2);
  assert.match(run.tokens.summary, /^June 2026: bought 6\.0 kWh.*\(1 of 30 days counted\)$/);
  const card = require('../.homeycompose/flow/triggers/month_summary.json');
  assert.deepStrictEqual(Object.keys(run.tokens).sort(), card.tokens.map((t) => t.name).sort());
});

test('an ordinary midnight sends no monthly summary', async () => {
  const { pass, fired } = await setUp();
  await pass(13 * 60, IDLE);
  assert.strictEqual(fired('day_summary').length, 1);
  assert.strictEqual(fired('month_summary').length, 0);
});

test('month day counts are kept over a restart; the text is Swedish in Swedish', () => {
  const totals = new PeriodTotals();
  const row = {
    bought: 1, sold: 0, solar: null, ev: null,
  };
  totals.fold(new Map([['2026-11-29', row], ['2026-11-30', row]]), '2026-12-01');
  const again = new PeriodTotals({ data: JSON.parse(JSON.stringify(totals)) });
  assert.strictEqual(again.month('2026-11').days, 2);
  assert.strictEqual(again.month('2026-10'), null);
  assert.strictEqual(FlowTexts.monthSummary('2026-11', again.month('2026-11'), 30, 'sv'),
    'November 2026: köpt 2,0 kWh, sålt 0,0 kWh (2 av 30 dagar räknade)');
});

/* ---------------- Free current on the main fuse ---------------- */

async function withFuse(mainFuse = 20, extraCurrent = null) {
  const world = await setUp({ mainFuse, currents: true, extraCurrent });
  const report = (values) => values.forEach((v, i) => world.devices.grid.report(`measure_current.phase${i + 1}`, v, new Date()));
  /** Report, and again 11 seconds later: more room is only told once it has lasted. */
  const amps = (values) => {
    report(values);
    mock.timers.tick(11 * 1000);
    report(values);
  };
  return {
    ...world, amps, once: report, tag: () => world.flowTokens.get('free_current').value,
  };
}

test('the free current tag follows the most loaded phase, rounded down; less room is told at once', async () => {
  const { amps, once, tag, pass } = await withFuse();
  assert.strictEqual(tag(), 0, 'nothing known yet');
  mock.timers.tick(MIN);
  amps([4, 11.4, 6]);
  await flush();
  assert.strictEqual(tag(), 8);
  once([4, 18, 6]);
  await flush();
  assert.strictEqual(tag(), 2, 'at once');
  // One higher reading is not enough, however long since the last change.
  mock.timers.tick(MIN);
  once([4, 5, 6]);
  await flush();
  assert.strictEqual(tag(), 2);
  amps([4, 25, 6]);
  await flush();
  assert.strictEqual(tag(), 0, 'never negative');
  await pass(1, IDLE);
});

test('the free current is 0 when a phase is silent, the device is gone or no fuse is set', async () => {
  const { amps, tag, app, pass, devices } = await withFuse();
  mock.timers.tick(MIN);
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(tag(), 14);
  // Only two phases keep reporting. The third one's value is a steady one (meters write only changes)
  // while the same meter reports the others, but only for five minutes.
  for (let m = 0; m < 2; m++) {
    devices.grid.report('measure_current.phase1', 4, new Date());
    devices.grid.report('measure_current.phase2', 5, new Date());
    await pass(1, IDLE);
  }
  assert.strictEqual(app.freeCurrent(), 14, 'a steady phase of a meter that still reports the others');
  for (let m = 0; m < 5; m++) {
    devices.grid.report('measure_current.phase1', 4, new Date());
    devices.grid.report('measure_current.phase2', 5, new Date());
    await pass(1, IDLE);
  }
  assert.strictEqual(app.freeCurrent(), null, 'not for ever');
  assert.strictEqual(tag(), 0);
  amps([4, 5, 6]);
  app.healthOf('grid').missingSince = Date.now();
  assert.strictEqual(app.freeCurrent(), null, 'a missing device');
  app.healthOf('grid').missingSince = null;
  assert.strictEqual(app.freeCurrent(), 14);
  devices.grid.setAvailable(false);
  await flush();
  assert.strictEqual(app.freeCurrent(), null);

  mock.timers.reset();
  const noFuse = await withFuse(0);
  noFuse.amps([1, 1, 1]);
  assert.strictEqual(noFuse.app.freeCurrent(), null);
});

test('the tag expires by itself when the meter goes silent, and is cleared when the app stops', async () => {
  const { amps, tag, app, runTimeouts } = await withFuse();
  mock.timers.tick(MIN);
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(tag(), 14);
  mock.timers.tick(2 * MIN);
  runTimeouts();
  await flush();
  assert.strictEqual(tag(), 0);
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(tag(), 14);
  const token = app.freeCurrentToken;
  await app.onUninit();
  assert.strictEqual(token.value, 0);
});

test('no free current from one value, a missing phase, or the current of the inverter', async () => {
  const { amps, app } = await withFuse();
  mock.timers.tick(MIN);
  amps([4, 5, 6]);
  assert.strictEqual(app.freeCurrent(), 14);
  const keys = [...app.currentKeys];
  app.currentKeys = new Set(keys.slice(0, 2));
  assert.strictEqual(app.freeCurrent(), null, 'two phases');
  app.currentKeys = new Set(keys);
  app.phases.values.get(keys[2]).phase = '';
  assert.strictEqual(app.freeCurrent(), null, 'a sum or average is not a phase');
  amps([4, 5, 6]);
  const { config } = app.homeSetup;
  app.homeSetup.current.config = { ...config, solar: ['grid|measure_power'] };
  assert.strictEqual(app.freeCurrent(), null, 'the grid meter is also the inverter');
  app.homeSetup.current.config = { ...config, solar: ['grid|measure_power'], currentDevice: 'grid' };
  assert.strictEqual(app.freeCurrent(), 14, 'the user chose it as the current meter');
  app.homeSetup.current.config = { ...config, ev: ['grid|measure_power'], currentDevice: 'grid' };
  assert.strictEqual(app.freeCurrent(), null, 'never the charger, also when chosen');
});

test('widgets with the same devices but different fuses: the lowest counts', async () => {
  const { amps, app, split } = await withFuse(35);
  await app.subscribeWidget({ instanceId: 'w2', sourceIds: ['grid', 'sun', 'bat', 'car'], split: { ...split, mainFuse: 25 } });
  await flush();
  assert.strictEqual(app.homeSetup.mainFuse(), 25);
  amps([4, 5, 6]);
  assert.strictEqual(app.freeCurrent(), 19);
  // Also with another current meter chosen, and also after a restart.
  await app.subscribeWidget({ instanceId: 'w2', sourceIds: ['grid', 'sun', 'bat', 'car'], split: { ...split, mainFuse: 16, currentDevice: 'other' } });
  const restarted = new HomeSetup({ data: JSON.parse(JSON.stringify(app.homeSetup)) });
  assert.strictEqual(restarted.mainFuse(), 16);
  await app.subscribeWidget({ instanceId: 'w2', sourceIds: ['grid', 'sun', 'bat', 'car'], split: { ...split, mainFuse: 0 } });
  assert.strictEqual(app.homeSetup.mainFuse(), 35);
});

/* ---------------- Today's peaks ---------------- */

test('today\'s peaks: solar and bought from live values, use as a minute average', async () => {
  const { app, pass, devices } = await setUp();
  await pass(3, {
    grid: 2000, sun: 3000, bat: 0, car: 0,
  });
  // One moment where only the battery has reported its discharge: no false peak in use.
  devices.bat.report('measure_power', -9000, new Date());
  devices.bat.report('measure_power', 0, new Date());
  await pass(3);
  const { solar, use, import: bought } = app.getHistory().dayPeaks;
  assert.strictEqual(solar.watts, 3000);
  assert.strictEqual(bought.watts, 2000);
  near(use.watts, 5000, 100);
  assert.ok(solar.at >= NOON && solar.at <= Date.now());
});

test('peaks start over on a new day and for other devices', () => {
  const peaks = new DayPeaks();
  const day = { key: 'a', date: '2026-06-15' };
  peaks.add('solar', 4000, day, 1);
  peaks.add('solar', 3000, day, 2);
  peaks.add('use', 5, day, 3);
  assert.deepStrictEqual(peaks.get('a', '2026-06-15'), { solar: { watts: 4000, at: 1 }, use: null, import: null });
  assert.strictEqual(peaks.get('b', '2026-06-15'), null);
  assert.strictEqual(new DayPeaks({ data: JSON.parse(JSON.stringify(peaks)) }).get('a', '2026-06-15').solar.watts, 4000);
  peaks.add('solar', 100, { key: 'a', date: '2026-06-16' }, 4);
  assert.strictEqual(peaks.get('a', '2026-06-16').solar.watts, 100);
});

test('after a restart, a silent idle charger does not stop the use peak', async () => {
  const { app, devices } = await setUp();
  // As read at startup: the charger's stored 0 W, not a report.
  const watcher = app.watchers.get('car');
  watcher.received.set('measure_power', { value: 0, at: Date.now(), seeded: true });
  const run = () => {
    for (let m = 0; m < 7; m++) {
      for (const [id, value] of [['grid', 3000], ['sun', 0], ['bat', 0]]) devices[id].report('measure_power', value, new Date());
      mock.timers.tick(MIN);
      app.onTick();
    }
  };
  run();
  await flush();
  near(app.getHistory().dayPeaks.use.watts, 3000, 100);
  // A stored value that is not near 0 may be old: no use peak from it.
  watcher.received.set('measure_power', { value: 7000, at: Date.now(), seeded: true });
  assert.strictEqual(app.isReportedLive('ev'), false);
});

/* ---------------- Data quality ---------------- */

test('missing minutes: while something is missing, and while the app was off the same day', () => {
  const today = (ts) => (ts < 100 * HOUR ? 'd1' : 'd2');
  const gaps = new DayGaps({ today });
  for (let m = 0; m <= 10; m++) gaps.tick(m > 5, m * MIN);
  assert.strictEqual(gaps.minutes('d1'), 5);
  const restarted = new DayGaps({ today, data: JSON.parse(JSON.stringify(gaps)) });
  restarted.tick(false, 70 * MIN);
  assert.strictEqual(restarted.minutes('d1'), 65, '5 missing and 60 off');
  restarted.tick(false, 101 * HOUR); // off since the day before: not counted here
  assert.strictEqual(restarted.minutes('d2'), 0);
  assert.strictEqual(restarted.minutes('d1'), null);
});

test('the history row says how long values were missing; a count alone makes no row', async () => {
  const { app, pass, devices } = await setUp();
  await pass(5, IDLE);
  devices.car.setAvailable(false);
  await flush();
  // Everything but the car keeps reporting (a report would mean it is back).
  for (let m = 0; m < 10; m++) {
    devices.grid.report('measure_power', 500, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  await flush();
  near(app.getHistory().days.at(-1).gapMinutes, 10, 1);
  assert.match(app.getHistoryCsv().csv, /values_missing_min/);
  const history = new DayHistory();
  history.record('2026-06-15', { gapMinutes: 200 });
  assert.strictEqual(history.days.size, 0);
});

/* ---------------- Yesterday at the same time ---------------- */

test('yesterday at this time is read between its two nearest samples, and only for the day before', () => {
  const snapshots = new DaySnapshots();
  const at = (date, minute) => ({ date, minute, key: 'a' });
  const figures = (bought) => ({
    bought, sold: 0, solar: null, ev: 1,
  });
  for (let minute = 0; minute <= 720; minute += 15) snapshots.record(at('2026-06-14', minute), figures(minute / 60));
  snapshots.record(at('2026-06-15', 0), figures(0));
  const value = snapshots.at(at('2026-06-15', 607));
  near(value.bought, 607 / 60, 0.01);
  assert.strictEqual(value.solar, null);
  assert.strictEqual(snapshots.at(at('2026-06-15', 900)), null, 'yesterday has nothing that late');
  assert.strictEqual(snapshots.at({ date: '2026-06-15', minute: 607, key: 'b' }), null);
  const saved = new DaySnapshots({ data: JSON.parse(JSON.stringify(snapshots)) });
  near(saved.at(at('2026-06-15', 607)).bought, 607 / 60, 0.01);
  // After two days off, the stored day is not yesterday.
  saved.record(at('2026-06-18', 0), figures(0));
  assert.strictEqual(saved.at(at('2026-06-18', 10)), null);
});

test('the app compares with yesterday, only for a widget with the followed devices', async () => {
  const { app, split, pass } = await setUp();
  await pass(24 * 60 + 30, {
    grid: 1000, sun: 0, bat: 0, car: 0,
  });
  // 16 June 12:30. Yesterday started at noon, so by 12:30 about 0.5 kWh had been bought.
  near(app.yesterdayFor(split).bought, 0.5, 0.1);
  assert.strictEqual(app.yesterdayFor({ ...split, grid: ['other'] }), null);
  app.saveState();
  assert.ok(app.homey.settings.get('daySnapshots').yesterday);
});

/* ---------------- The battery right now ---------------- */

test('a charger that has been idle and silent for hours does not make "right now" unknown', async () => {
  const { app, devices } = await setUp();
  devices.car.report('measure_power', 0, new Date());
  for (let m = 0; m < 4 * 60; m++) {
    for (const [id, value] of [['grid', 9000], ['sun', 0], ['bat', 8500]]) devices[id].report('measure_power', value, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  await flush();
  near(app.getNow().live.grid, 8500, 5);
});

test('the battery\'s live figures: where charging comes from and where discharge goes', async () => {
  const { app, pass } = await setUp();
  await pass(2, {
    grid: 1000, sun: 3000, bat: 2000, car: 0,
  });
  const charging = app.getNow().live;
  near(charging.solar, 1500, 5);
  near(charging.grid, 500, 5);
  assert.strictEqual(charging.home + charging.ev + charging.sold, 0);
  await pass(2, {
    grid: -1000, sun: 0, bat: -4000, car: 2000,
  });
  const out = app.getNow().live;
  assert.strictEqual(out.solar + out.grid, 0);
  near(out.sold, 1000, 5);
  near(out.ev, 2000, 5);
  near(out.home, 1000, 5);
});

test('free current: a steady phase counts while its meter reports the others, never when the whole meter is silent', async () => {
  const { amps, app, devices } = await withFuse();
  mock.timers.tick(MIN);
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(app.freeCurrent(), 14);
  // 2 minutes on, phase 1 and 2 have reported again (phase 3 has not changed)
  mock.timers.tick(2 * MIN);
  devices.grid.report('measure_current.phase1', 4, new Date());
  devices.grid.report('measure_current.phase2', 5, new Date());
  assert.strictEqual(app.freeCurrent(), 14);
  // Nothing from the meter for 3 more minutes: no phase is fresh, so none counts
  mock.timers.tick(3 * MIN);
  assert.strictEqual(app.freeCurrent(), null);
});

test('free current: the check is set for the moment the next value stops counting, not the steady limit', async () => {
  const { amps, app, timeoutDelays } = await withFuse();
  mock.timers.tick(MIN);
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(app.freeCurrent(), 14);
  const delay = timeoutDelays.get(app.freeCurrentTimer);
  // The values are fresh for 90 s (and one more second): after that the steady phases take over
  assert.ok(delay >= 90 * 1000 && delay <= 91 * 1000, `the timer is set for ${delay} ms`);
});

test('free current: a value that is not a phase (an average) does not keep a steady phase alive', async () => {
  const { amps, app, devices } = await withFuse(20, 'measure_current.avg');
  mock.timers.tick(MIN);
  devices.grid.report('measure_current.avg', 5, new Date());
  amps([4, 5, 6]);
  await flush();
  assert.strictEqual(app.freeCurrent(), 14);
  // Two minutes on, only the average reports. No real phase has been heard from in the last 90 s.
  mock.timers.tick(2 * MIN);
  devices.grid.report('measure_current.avg', 5, new Date());
  assert.strictEqual(app.freeCurrent(), null);
});
