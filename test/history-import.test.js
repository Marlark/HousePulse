'use strict';

/*
 * Import of a history file (priority 1): the file is checked whole, nothing that is stored is
 * changed, and a damaged file gives nothing.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { createApp, FakeDevice, flush } = require('./helpers/fakeHomey');
const DayHistory = require('../lib/DayHistory');
const { historyCsv, parseHistoryCsv } = require('../lib/HistoryCsv');

afterEach(() => mock.timers.reset());

const TODAY = '2026-06-15';
const FULL_ROW = {
  bought: 2.5, sold: 1.25, solar: 10, ev: 3, selfSufficiency: 0.42, evSolarShare: 0.5, batteryCharged: 4, batteryFromGrid: 1, batteryToHome: 3,
  batteryToEv: 0.5, batterySold: 0.25, batteryIn: 4.5, batteryOut: 3.75, batterySoc: 61, maxVolts: 243.5, gapMinutes: 12, offGridMinutes: 300,
  batteryMinSoc: 8.5, batteryLowMinutes: 40, complete: 1,
};

test('a file made by the export is read back with the same figures', () => {
  const rows = [{ date: '2026-06-13', ...FULL_ROW }, { date: '2026-06-14', bought: 1 }];
  const parsed = parseHistoryCsv(historyCsv(rows, TODAY).csv);
  assert.strictEqual(parsed.ok, true);
  const history = new DayHistory();
  history.importDays(parsed.rows, TODAY);
  assert.deepStrictEqual(history.days.get('2026-06-13'), {
    ...FULL_ROW, baseLoad: null, nightLasted: null, nightEmptyAt: null, gridRewardMinutes: null,
  });
  assert.strictEqual(history.days.get('2026-06-14').bought, 1);
  assert.strictEqual(history.days.get('2026-06-14').sold, null);
  assert.strictEqual(history.days.get('2026-06-14').complete, 0);
});

test('a spreadsheet file with ; and decimal commas, quotes, a BOM and extra columns is read', () => {
  const text = '﻿"date";"bought_kwh";"solar_kwh";"my note"\r\n2026-06-10;"1,5";2;hello\r\n\r\n2026-06-11;;3,25;x\r\n';
  const parsed = parseHistoryCsv(text);
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(parsed.ignored, ['my note']);
  assert.deepStrictEqual(parsed.rows.map((r) => [r.date, r.bought, r.solar]), [['2026-06-10', 1.5, 2], ['2026-06-11', null, 3.25]]);
});

test('one wrong line and nothing is read; the answer names the first lines', () => {
  const head = 'date,complete,bought_kwh\n';
  for (const [body, reason] of [
    ['2026-02-30,yes,1', 'bad_date'],
    ['15/06/2026,yes,1', 'bad_date'],
    ['2026-06-10,yes,abc', 'bad_number'],
    ['2026-06-10,yes,-1', 'bad_number'],
    ['2026-06-10,yes,99999', 'bad_number'],
    ['2026-06-10,yes,1,2', 'cell_count'],
    ['2026-06-10,yes,\n', 'no_figures'],
    ['2026-06-10,yes,1\n2026-06-10,yes,2', 'double_date'],
  ]) {
    const result = parseHistoryCsv(`${head}2026-06-09,yes,1\n${body}`);
    assert.strictEqual(result.ok, false, body);
    assert.strictEqual(result.error, 'wrong_lines');
    assert.strictEqual(result.problems[0].reason, reason, body);
    assert.strictEqual(result.problems[0].line, reason === 'double_date' ? 4 : 3);
  }
  // Percent columns must be 0–100; a level above 100 is wrong.
  assert.strictEqual(parseHistoryCsv('date,battery_level_pct,bought_kwh\n2026-06-10,101,1').ok, false);
  assert.strictEqual(parseHistoryCsv('date,self_sufficiency_pct\n2026-06-10,100').ok, true);
});

test('files that are not history files are refused with a reason', () => {
  const error = (text) => parseHistoryCsv(text).error;
  assert.strictEqual(error(''), 'empty');
  assert.strictEqual(error('   \n  '), 'empty');
  assert.strictEqual(error(undefined), 'empty');
  assert.strictEqual(error('date,bought_kwh\n'), 'empty');
  assert.strictEqual(error('name,value\na,1'), 'no_date_column');
  assert.strictEqual(error('date,colour\n2026-06-10,red'), 'no_columns');
  assert.strictEqual(error('x'.repeat(300001)), 'too_big');
  assert.strictEqual(error(`date,bought_kwh\n${'2026-06-10,1\n'.repeat(1001)}`), 'too_big');
});

test('importing never changes a stored day, today, a day to come or a day older than the history keeps', () => {
  const history = new DayHistory();
  history.record('2026-06-10', { bought: 7, complete: 1 });
  const rows = ['2026-06-10', '2026-06-11', '2026-06-15', '2026-06-16', '2026-04-01', '2026-04-14', '2026-04-15']
    .map((date) => ({ date, bought: 1, complete: 1 }));
  const dry = history.importDays(rows, TODAY, { dryRun: true });
  assert.strictEqual(history.days.size, 1, 'a check stores nothing');
  const result = history.importDays(rows, TODAY);
  assert.deepStrictEqual(result, {
    added: 2, existing: 1, today: 2, tooOld: 2, from: '2026-04-15', to: '2026-06-11', dates: ['2026-06-11', '2026-04-15'],
  });
  assert.deepStrictEqual(dry, result);
  assert.strictEqual(history.days.get('2026-06-10').bought, 7, 'the stored day is the same');
  assert.deepStrictEqual([...history.days.keys()].sort(), ['2026-04-15', '2026-06-10', '2026-06-11']);
});

/* ---------------- In the app ---------------- */

const NOON = Date.parse('2026-06-15T11:00:00Z');
async function setUp() {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const grid = new FakeDevice({ id: 'grid', name: 'Meter', capabilities: { measure_power: 0, meter_power: 100 } });
  const world = await createApp({ devices: [grid] });
  await flush();
  return world;
}

test('app: the check stores nothing, the import stores and saves, and the days show in the export', async () => {
  const { app, homey } = await setUp();
  const csv = 'date,complete,bought_kwh,solar_kwh\n2026-06-10,yes,4,2\n2026-06-11,yes,5,\n';
  const checked = app.importHistoryCsv(csv, { dryRun: true });
  assert.deepStrictEqual([checked.ok, checked.added, checked.from, checked.to], [true, 2, '2026-06-10', '2026-06-11']);
  assert.strictEqual(app.history.days.has('2026-06-10'), false);

  const done = app.importHistoryCsv(csv, { dryRun: false });
  assert.strictEqual(done.added, 2);
  assert.strictEqual(app.history.days.get('2026-06-10').bought, 4);
  assert.strictEqual(homey.settings.get('dayHistory')['2026-06-11'].bought, 5, 'saved at once');
  assert.match(app.getHistoryCsv().csv, /2026-06-10,yes,4,/);

  // The same file again: everything exists, so nothing is added.
  const again = app.importHistoryCsv(csv, { dryRun: false });
  assert.deepStrictEqual([again.added, again.existing], [0, 2]);

  const bad = app.importHistoryCsv('date,bought_kwh\n2026-06-09,1\nnope,2', { dryRun: false });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(app.history.days.has('2026-06-09'), false, 'a wrong file gives nothing');
});

test('app API: only a real import is stored; a check is the default', async () => {
  const { app, homey } = await setUp();
  const api = require('../api');
  const csv = 'date,bought_kwh\n2026-06-10,4\n';
  await assert.rejects(api.importHistory({ homey, body: {} }), /csv must be a string/);
  assert.strictEqual((await api.importHistory({ homey, body: { csv } })).dryRun, true);
  assert.strictEqual(app.history.days.size, 0);
  assert.strictEqual((await api.importHistory({ homey, body: { csv, dryRun: false } })).added, 1);
  assert.strictEqual(app.history.days.size, 1);
});

/* ---------------- Review findings ---------------- */

const PeriodTotals = require('../lib/PeriodTotals');

test('days imported a day after the install reach the month and year totals, each once', async () => {
  const { app } = await setUp();
  // The app has run since yesterday: the last day counted is yesterday.
  app.history.record('2026-06-14', { bought: 10 });
  app.periodTotals.fold(app.history.days, TODAY);
  assert.strictEqual(app.periodTotals.through, '2026-06-14');
  const csv = 'date,bought_kwh\n2026-06-01,5\n2026-06-02,6\n2026-06-14,99\n';
  assert.strictEqual(app.importHistoryCsv(csv, { dryRun: false }).added, 2, 'the stored day is left alone');
  const month = app.periodTotals.month('2026-06');
  assert.deepStrictEqual([month.bought, month.days], [21, 3]);
  assert.strictEqual(app.periodTotals.since, '2026-06-01');
  app.importHistoryCsv(csv, { dryRun: false });
  assert.strictEqual(app.periodTotals.month('2026-06').bought, 21, 'a second import adds nothing');
  // Days after the last one counted are added by fold(), also once.
  const totals = new PeriodTotals();
  const days = new Map([['2026-06-02', { bought: 1 }]]);
  totals.fold(days, TODAY);
  days.set('2026-06-01', { bought: 4 });
  totals.addEarlier(days, ['2026-06-01', '2026-06-20']);
  assert.deepStrictEqual([totals.month('2026-06').bought, totals.month('2026-06').days], [5, 2]);
});

test('days newer than the last one counted are counted once, also on the day of the install', async () => {
  const { app } = await setUp();
  const month = () => [app.periodTotals.month('2026-06').bought, app.periodTotals.month('2026-06').days];
  // Nothing counted yet.
  assert.strictEqual(app.periodTotals.through, null);
  app.importHistoryCsv('date,bought_kwh\n2026-06-10,10\n2026-06-11,10\n', { dryRun: false });
  assert.deepStrictEqual(month(), [20, 2]);
  // Days both before and after the last one counted, in one file.
  app.importHistoryCsv('date,bought_kwh\n2026-06-09,5\n2026-06-12,7\n', { dryRun: false });
  assert.deepStrictEqual(month(), [32, 4]);
  assert.strictEqual(app.periodTotals.current(TODAY, null).year.bought, 32);
});

test('a day of 25 hours, very large days and odd number forms: the app\'s own file is read, other forms are not', () => {
  const long = historyCsv([{ date: '2026-06-10', batteryLowMinutes: 1500, offGridMinutes: 1500, gapMinutes: 1500, bought: 5000 }], TODAY).csv;
  assert.strictEqual(parseHistoryCsv(long).ok, true);
  for (const bad of ['0x10', '1e3', '0b11', ' ', '1.', '.5', '--1', '1,5,5']) {
    assert.strictEqual(parseHistoryCsv(`date,bought_kwh\n2026-06-10,"${bad}"`).ok, false, bad);
  }
  const twice = parseHistoryCsv('date,bought_kwh,bought_kwh\n2026-06-10,1,');
  assert.deepStrictEqual([twice.ok, twice.error], [false, 'double_column']);
  assert.strictEqual(parseHistoryCsv('date,date,bought_kwh\n2026-06-10,2026-06-10,1').error, 'double_column');
});

test('the base load of a night is in the export (last column) and comes back with the import', () => {
  const { HEADER } = require('../lib/HistoryCsv');
  assert.strictEqual(HEADER[HEADER.length - 4], 'base_load_w');
  const csv = historyCsv([{ date: '2026-06-13', bought: 3, baseLoad: 1291.4 }, { date: '2026-06-14', bought: 2 }], TODAY).csv;
  assert.match(csv.split('\r\n')[1], /,1291,,,$/);
  const history = new DayHistory();
  history.importDays(parseHistoryCsv(csv).rows, TODAY);
  assert.strictEqual(history.days.get('2026-06-13').baseLoad, 1291);
  assert.strictEqual(history.days.get('2026-06-14').baseLoad, null);
  // A file from before the column still reads, and a base load alone is no day.
  assert.strictEqual(parseHistoryCsv('date,bought_kwh\n2026-06-10,1').ok, true);
  assert.strictEqual(parseHistoryCsv('date,base_load_w\n2026-06-10,300').error, 'wrong_lines');
  assert.strictEqual(parseHistoryCsv('date,bought_kwh,base_load_w\n2026-06-10,1,-5').ok, false);
});
