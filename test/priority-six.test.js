'use strict';

/** Incomplete days, the two new conditions, months, record reset, the night and the backup. */

const { test } = require('node:test');
const assert = require('node:assert');
const DayHistory = require('../lib/DayHistory');
const PeriodTotals = require('../lib/PeriodTotals');
const Records = require('../lib/Records');
const BatteryNight = require('../lib/BatteryNight');
const FlowTexts = require('../lib/FlowTexts');
const { buildBackup, parseBackup, restoreBackup } = require('../lib/Backup');
const { historyCsv, parseHistoryCsv } = require('../lib/HistoryCsv');

const { daysBefore, isPartial } = DayHistory;
const day = (n) => `2026-06-${String(n).padStart(2, '0')}`;

function filled(from, to, figures = {}) {
  const history = new DayHistory();
  for (let n = from; n <= to; n++) {
    history.record(day(n), {
      bought: 1, sold: 2, solar: 3, ev: 0, selfSufficiency: 0.5, complete: 1, gapMinutes: 0, offGridMinutes: 100, ...figures,
    });
  }
  return history;
}
const totalsOf = (history, today) => {
  const totals = new PeriodTotals();
  totals.fold(history.days, today);
  return totals;
};

test('a day is partial without both midnights or with an hour of missing values', () => {
  const history = filled(1, 3);
  assert.strictEqual(isPartial(history.days, day(2)), false);
  assert.strictEqual(isPartial(history.days, day(1)), true, 'nothing covers its start');
  history.days.get(day(3)).gapMinutes = 60;
  assert.strictEqual(isPartial(history.days, day(3)), true);
});

test('the summaries say when figures are incomplete', () => {
  const row = { bought: 1, gapMinutes: 125 };
  assert.match(FlowTexts.daySummary(row, 'sv', { partial: true }), /värden saknas i 2 h 5 min/);
  assert.match(FlowTexts.daySummary({ bought: 1, gapMinutes: 0 }, 'en', { partial: true }), /not the whole day counted/);
  assert.doesNotMatch(FlowTexts.daySummary(row, 'en'), /missing/);
  const week = { bought: 1, days: 7, incompleteDays: 2 };
  assert.match(FlowTexts.weekSummary(week, 'en'), /\. Days with missing values: 2/);
  for (const language of Object.keys(FlowTexts.TEXTS)) {
    const text = FlowTexts.daySummary(row, language, { partial: true }) + FlowTexts.weekSummary(week, language);
    assert.doesNotMatch(text, /undefined|\{/, language);
  }
});

test('records that are reset do not come back from the stored days', () => {
  const history = filled(1, 9);
  const records = new Records();
  records.fold(history.days, day(10));
  assert.ok(records.best.solar);
  records.reset(day(10));
  assert.strictEqual(records.fold(history.days, day(10)), false);
  assert.strictEqual(records.best.solar, null);
  const restored = new Records({ data: JSON.parse(JSON.stringify(records.toJSON())) });
  assert.strictEqual(restored.fold(history.days, day(10)), false, 'also after a restart');
  history.record(day(10), { solar: 1, complete: 1 });
  history.record(day(11), { solar: 2, complete: 1 });
  assert.strictEqual(restored.fold(history.days, day(12)), true);
  assert.strictEqual(restored.best.solar.date, day(11), 'counting starts the day after the reset');
});

test('a night runs from 18:00 to 08:00 and belongs to its morning', () => {
  const night = new BatteryNight();
  let now = 0;
  const tick = (empty, date, hour, minute = 0) => {
    now += 60000;
    night.tick(empty, now, { date, hour, minute });
  };
  const clock = (date, hour) => ({ date, hour, minute: 0 });
  tick(false, day(1), 22);
  tick(true, day(2), 3, 40);
  tick(true, day(2), 5);
  assert.deepStrictEqual(night.figures(day(2), clock(day(2), 9)), { nightLasted: 0, nightEmptyAt: 220 });
  assert.deepStrictEqual(night.figures(day(1), clock(day(2), 9)), { nightLasted: null, nightEmptyAt: null });
  for (let m = 0; m < 14 * 60; m++) tick(false, m < 6 * 60 ? day(2) : day(3), (18 + Math.floor(m / 60)) % 24, m % 60);
  assert.strictEqual(night.figures(day(3), clock(day(3), 7)).nightLasted, null, 'the night is not over');
  assert.strictEqual(night.figures(day(3), clock(day(3), 8)).nightLasted, 1);
  const short = new BatteryNight();
  short.tick(false, 0, { date: day(5), hour: 7, minute: 0 });
  assert.strictEqual(short.figures(day(5), clock(day(5), 9)).nightLasted, null, 'too little was watched');
});

test('the night is in the CSV file and comes back', () => {
  const history = filled(1, 1, { nightLasted: 0, nightEmptyAt: 220 });
  const { csv } = historyCsv(history.list(3, day(3)), day(3));
  const { rows } = parseHistoryCsv(csv);
  assert.strictEqual(rows[0].nightLasted, 0);
  assert.strictEqual(rows[0].nightEmptyAt, 220);
});

test('months include today and are oldest first', () => {
  const totals = totalsOf(filled(1, 9), day(10));
  const [june, ...more] = totals.list(day(10), { solar: 1, bought: null, sold: null, ev: null });
  assert.strictEqual(more.length, 0);
  assert.strictEqual(june.solar, 28);
  assert.strictEqual(june.days, 10);
});

test('a backup restores to an empty app, and twice changes nothing', () => {
  const old = filled(1, 9);
  const records = new Records();
  records.fold(old.days, day(10));
  const text = buildBackup({ history: old, totals: totalsOf(old, day(10)), records });
  const app = { history: new DayHistory(), totals: new PeriodTotals(), records: new Records() };
  const preview = restoreBackup(parseBackup(text), app, day(10));
  assert.strictEqual(preview.days, 9);
  assert.strictEqual(app.history.days.size, 0, 'a dry run changes nothing');
  restoreBackup(parseBackup(text), app, day(10), { dryRun: false });
  assert.strictEqual(app.totals.month('2026-06').solar, 27);
  assert.strictEqual(app.totals.years.get('2026').solar, 27);
  assert.strictEqual(app.records.best.solar.value, 3);
  const again = restoreBackup(parseBackup(text), app, day(10), { dryRun: false });
  assert.deepStrictEqual(again, {
    days: 0, months: 0, kept: 0, records: 0,
  });
  assert.strictEqual(app.totals.month('2026-06').solar, 27);
});

test('days counted after the backup are added to it, never twice', () => {
  const old = filled(1, 9);
  const text = buildBackup({ history: old, totals: totalsOf(old, day(10)), records: new Records() });
  const later = filled(12, 14);
  const app = { history: later, totals: totalsOf(later, day(15)), records: new Records() };
  restoreBackup(parseBackup(text), app, day(15), { dryRun: false });
  assert.strictEqual(app.totals.month('2026-06').solar, 36, '9 days of the backup and 3 new ones');
  assert.strictEqual(app.totals.years.get('2026').solar, 36);
  app.totals.fold(app.history.days, day(15));
  assert.strictEqual(app.totals.month('2026-06').solar, 36);
});

test('a month that overlaps in part gets only the restored days', () => {
  const old = filled(1, 9);
  const text = buildBackup({ history: old, totals: totalsOf(old, day(10)), records: new Records() });
  const here = filled(5, 14);
  const app = { history: here, totals: totalsOf(here, day(15)), records: new Records() };
  const result = restoreBackup(parseBackup(text), app, day(15), { dryRun: false });
  assert.strictEqual(result.kept, 1);
  assert.strictEqual(app.totals.month('2026-06').solar, 42, 'days 1 to 14, each once');
  assert.strictEqual(app.totals.month('2026-06').days, 14);
  assert.strictEqual(app.totals.years.get('2026').solar, 42);
  restoreBackup(parseBackup(text), app, day(15), { dryRun: false });
  assert.strictEqual(app.totals.month('2026-06').solar, 42);
});

const empty = () => ({ history: new DayHistory(), totals: new PeriodTotals(), records: new Records() });
const file = (parts) => JSON.stringify({ app: 'HousePulse', format: 1, ...parts });

test('a backup from later days is added, also when this Homey counted first', () => {
  const later = filled(11, 20);
  const text = buildBackup({ history: later, totals: totalsOf(later, day(21)), records: new Records() });
  const here = filled(1, 10);
  const app = { history: here, totals: totalsOf(here, day(11)), records: new Records() };
  restoreBackup(parseBackup(text), app, day(21), { dryRun: false });
  assert.strictEqual(app.totals.month('2026-06').solar, 60);
  assert.strictEqual(app.totals.month('2026-06').days, 20);
  assert.strictEqual(app.totals.years.get('2026').solar, 60);
});

test('what HousePulse cannot have written is not restored', () => {
  const app = empty();
  const text = file({
    days: {
      '2026-06-00': { bought: 1, complete: 1 }, '2026-06-03': { bought: -1, complete: 1 }, '2026-02-31': { bought: 1 }, '2026-06-02': { bought: -500, sold: 2, nightEmptyAt: 99999 },
    },
    totals: {
      months: { '2026-13': { solar: 1 }, '2099-12': { solar: 1 }, '2026-05': { solar: -4, bought: 2 } },
      years: { 2099: { solar: 1 } }, since: '2026-05-01', through: '2099-12-31',
    },
    records: { since: '2099-01-01', best: { solar: { date: '2099-01-01', value: 5 } } },
  });
  restoreBackup(parseBackup(text), app, day(10), { dryRun: false });
  assert.deepStrictEqual([...app.history.days.keys()], ['2026-06-02']);
  assert.strictEqual(app.history.days.get('2026-06-02').bought, null);
  assert.strictEqual(app.history.days.get('2026-06-02').nightEmptyAt, null);
  assert.deepStrictEqual([...app.totals.months.keys()].sort(), ['2026-05', '2026-06'], 'June is the one good day');
  assert.strictEqual(app.totals.months.get('2026-05').solar, null);
  assert.strictEqual(app.totals.through, '2026-06-02', 'not the year 2099');
  assert.strictEqual(app.records.best.solar, null);
});

test('a reset made before the backup is not undone by its days', () => {
  const old = filled(1, 9);
  old.days.get(day(3)).solar = 50;
  const records = new Records();
  records.reset(day(5));
  records.fold(old.days, day(10));
  const text = buildBackup({ history: old, totals: totalsOf(old, day(10)), records });
  const app = empty();
  restoreBackup(parseBackup(text), app, day(10), { dryRun: false });
  assert.strictEqual(app.records.fold(app.history.days, day(10)), false, 'no card later');
  assert.strictEqual(app.records.best.solar.value, 3);
});

test('other files are not backups', () => {
  assert.strictEqual(parseBackup('date,complete').error, 'invalid');
  assert.strictEqual(parseBackup('{"app":"Other","format":1}').error, 'invalid');
  assert.strictEqual(parseBackup('{"app":"HousePulse","format":2}').error, 'newer');
  assert.strictEqual(parseBackup(`{"a":"${'x'.repeat(300000)}"}`).error, 'too_big');
  assert.ok(parseBackup('{"app":"HousePulse","format":1}').ok);
  assert.strictEqual(daysBefore(day(2), 1), day(1));
});

/* ---------------- In the app ---------------- */

const { mock, afterEach } = require('node:test');
const { createApp } = require('./helpers/fakeHomey');

delete process.env.DEBUG;
afterEach(() => mock.timers.reset());

test('after a reset no record card fires for the old days, and a backup goes through the app', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T10:00:00Z') });
  const world = await createApp({ devices: [], homeMeters: [] });
  const home = world.app;
  for (const [date, solar] of [['2026-06-10', 10], ['2026-06-11', 20], ['2026-06-12', 30]]) {
    home.history.record(date, { solar, complete: 1 });
    home.foldRecords(Date.now());
  }
  const fired = () => world.flowTriggers.filter((f) => f.id === 'new_record').length;
  const before = fired();
  const { backup } = home.getBackup();
  assert.deepStrictEqual(home.resetRecords(), { ok: true });
  home.foldRecords(Date.now());
  home.foldRecords(Date.now());
  assert.strictEqual(fired(), before);
  assert.strictEqual(home.records.best.solar, null);
  assert.strictEqual(home.restoreBackupText(backup).dryRun, true, 'a check unless told otherwise');
  assert.strictEqual(home.restoreBackupText('nonsense').ok, false);
});
