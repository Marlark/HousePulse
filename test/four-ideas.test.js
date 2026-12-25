'use strict';

/** Battery time estimate, the week against the week before, and the base load and record cards. */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const DayHistory = require('../lib/DayHistory');
const { mondayOf } = require('../lib/DayHistory');
const { weekCompare } = require('../lib/WeekCompare');
const { batteryEta } = require('../widgets/energy_flow_dash/public/js/flow-logic');
const { createApp } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

// Noon in Stockholm.
const NOON = Date.parse('2026-06-15T10:00:00Z');
afterEach(() => mock.timers.reset());

test('battery time: full or empty (to the reserve) at the power now, and nothing when it cannot be said', () => {
  assert.deepStrictEqual(batteryEta(50, 2000, 10), { full: true, minutes: 150 });
  assert.deepStrictEqual(batteryEta(50, -1000, 10, 10), { full: false, minutes: 240 });
  assert.strictEqual(batteryEta(50, 50, 10), null, 'too little power');
  assert.strictEqual(batteryEta(10, -1000, 10, 10), null, 'at the reserve already');
  assert.strictEqual(batteryEta(100, 1000, 10), null, 'full already');
  assert.strictEqual(batteryEta(50, 1000, 0), null, 'no capacity set');
  assert.strictEqual(batteryEta(null, 1000, 10), null);
  assert.strictEqual(batteryEta(0, 100, 100), null, 'more than a day away');
});

test('week against week: only figures that all 14 days have, today left out', () => {
  const history = new DayHistory();
  for (let i = 1; i <= 14; i++) {
    const date = `2026-06-${String(i).padStart(2, '0')}`;
    history.record(date, {
      complete: 1, solar: i <= 7 ? 10 : 12, bought: i === 3 ? null : 2, selfSufficiency: i <= 7 ? 0.5 : 0.7,
    });
  }
  history.record('2026-06-15', { solar: 99 });
  const compared = () => weekCompare(history.list(62, '2026-06-15'), '2026-06-15');
  assert.strictEqual(compared(), null, 'the first of the 14 days may have started late');
  history.record('2026-05-31', { complete: 1, solar: 10 }); // the app ran over the midnight before them
  const compare = weekCompare(history.list(62, '2026-06-15'), '2026-06-15');
  assert.deepStrictEqual(compare.solar, { now: 84, before: 70 });
  assert.deepStrictEqual(compare.selfSufficiency, { now: 0.7, before: 0.5 });
  assert.strictEqual(compare.bought, null, 'one day is missing');
  history.record('2026-06-05', { solar: 10 });
  assert.strictEqual(compared(), null, 'nor a day whose end, or start, the app did not see');
  history.record('2026-06-05', { complete: 1, solar: 10 });
  assert.ok(compared());
  history.record('2026-06-02', { complete: 1, solar: 10, gapMinutes: 360 });
  assert.strictEqual(weekCompare(history.list(62, '2026-06-15'), '2026-06-15'), null, 'a day cut short is not compared');
  assert.strictEqual(weekCompare(history.list(62, '2026-07-30'), '2026-07-30'), null);
});

async function app() {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  return createApp({ devices: [], homeMeters: [] });
}

test('base load card: once a night, against the average of the week before', async () => {
  const world = await app();
  const home = world.app;
  for (const [date, baseLoad] of [['2026-06-12', 200], ['2026-06-13', 200], ['2026-06-14', 200]]) {
    home.history.record(date, { bought: 1, baseLoad });
  }
  for (let minute = 0; minute < 120; minute++) {
    home.baseLoad.add(300, { date: '2026-06-15', hour: 1 + Math.floor(minute / 60), minute: minute % 60 });
  }
  const fired = () => world.flowTriggers.filter((f) => f.id === 'base_load_high');
  home.checkBaseLoad(Date.now());
  home.checkBaseLoad(Date.now());
  assert.deepStrictEqual(fired().map((f) => [f.tokens, f.state]), [[{ watts: 300, usual: 200, rise: 50 }, { rise: 50 }]]);
  const listener = world.homey.flow.getTriggerCard('base_load_high').runListener;
  assert.strictEqual(await listener({ percent: 30 }, { rise: 50 }), true);
  assert.strictEqual(await listener({ percent: 60 }, { rise: 50 }), false);
  assert.strictEqual(home.homeState().baseAlarm.date, '2026-06-15', 'kept over a restart');

  // After other devices were chosen, the earlier nights are not the usual ones.
  home.baseAlarm = { date: null, since: '2026-06-13' };
  home.checkBaseLoad(Date.now());
  assert.strictEqual(fired().length, 1);
});

test('new record card: not for the first value, then when a finished day beats it', async () => {
  const world = await app();
  const home = world.app;
  const day = (date, solar) => home.history.record(date, { solar, complete: 1 });
  const fired = () => world.flowTriggers.filter((f) => f.id === 'new_record').map((f) => f.tokens);
  day('2026-06-10', 10);
  day('2026-06-11', 20);
  home.foldRecords(Date.now());
  assert.deepStrictEqual(fired(), []);
  day('2026-06-12', 25);
  home.foldRecords(Date.now());
  home.foldRecords(Date.now());
  assert.deepStrictEqual(fired(), [{ record: 'Most solar in a day', value: '25.0 kWh', date: '2026-06-12' }]);
});

test('week summary: Monday to Sunday, summed, with the car\'s solar share and the days counted', async () => {
  assert.deepStrictEqual(['2026-06-08', '2026-06-14', '2026-06-15'].map(mondayOf), ['2026-06-08', '2026-06-08', '2026-06-15']);
  const world = await app();
  const home = world.app;
  home.history.record('2026-06-07', { bought: 99 }); // the week before
  home.history.record('2026-06-08', {
    bought: 2, sold: 1, solar: 10, ev: 10, evSolarShare: 0.2, selfSufficiency: 0.6,
  });
  home.history.record('2026-06-14', {
    bought: 3, sold: 4, solar: 20, ev: 30, evSolarShare: 0.6, selfSufficiency: 0.8,
  });
  home.sendWeekSummary('2026-06-08');
  const [card] = world.flowTriggers.filter((f) => f.id === 'week_summary');
  assert.deepStrictEqual(card.tokens, {
    summary: 'Last week: bought 5.0 kWh, sold 5.0 kWh, solar 30.0 kWh, EV 40.0 kWh (50 % solar), self-sufficient 70 % (2 of 7 days counted). Days with missing values: 2',
    week_start: '2026-06-08', bought: 5, sold: 5, solar: 30, ev: 40, ev_solar_share: 50, self_sufficiency: 70, days: 2, incomplete_days: 2,
  });
  home.sendWeekSummary('2026-05-04');
  assert.strictEqual(world.flowTriggers.filter((f) => f.id === 'week_summary').length, 1, 'nothing stored: no card');
});
