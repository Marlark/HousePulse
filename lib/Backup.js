'use strict';

/**
 * One file with what HousePulse has counted: the days of the history, the month and year totals and
 * the records. For moving to a new Homey. Settings are not in it: they belong to the widgets.
 *
 * Restoring only adds. A stored day is never changed, a month is never counted twice, and a record
 * is only replaced by a better one.
 */

const DayHistory = require('./DayHistory');
const PeriodTotals = require('./PeriodTotals');
const Records = require('./Records');
const { LIMITS, validDate } = require('./HistoryCsv');

const FORMAT = 1;
const MAX_TEXT = 300000;

const copyOf = (value) => (value ? JSON.parse(JSON.stringify(value)) : null);
const entries = (value) => (value && typeof value === 'object' ? Object.entries(value) : []);
const within = (value, [min, max]) => typeof value === 'number' && value >= min && value <= max;

// The file may have been edited or damaged: what a real HousePulse cannot have written is left out,
// as a date that does not exist would stop the app's counting every minute.

/** Days with a real date, without figures outside what the CSV import accepts. */
function cleanDays(days) {
  return Object.fromEntries(entries(days)
    .filter(([date, row]) => validDate(date) && row && typeof row === 'object')
    .map(([date, row]) => [date, Object.fromEntries(Object.entries(row)
      .filter(([field, value]) => (LIMITS[field] ? within(value, LIMITS[field]) : field === 'complete' && within(value, [0, 1]))))]));
}

/** Totals without months, years or dates that have not happened yet. */
function cleanTotals(data, today) {
  const past = (date) => (typeof date === 'string' && validDate(date) && date < today ? date : null);
  const upTo = (value, pattern, last, clean) => Object.fromEntries(entries(value)
    .filter(([key]) => pattern.test(key) && key <= last)
    .map(([key, v]) => [key, clean(v)]));
  const figures = (totals) => Object.fromEntries(entries(totals).filter(([, v]) => within(v, [0, 10000000])));
  const month = /^\d{4}-(0[1-9]|1[0-2])$/;
  return {
    months: upTo(data && data.months, month, today.slice(0, 7), figures),
    years: upTo(data && data.years, /^\d{4}$/, today.slice(0, 4), figures),
    dayCounts: upTo(data && data.dayCounts, month, today.slice(0, 7), (n) => (within(n, [0, 31]) ? n : 0)),
    since: past(data && data.since),
    through: past(data && data.through),
  };
}

/** Records from days that have happened; the classes check the values. */
function cleanRecords(data, today) {
  if (!data || typeof data !== 'object') return null;
  const past = (date) => typeof date === 'string' && validDate(date) && date < today;
  return {
    since: past(data.since) ? data.since : null,
    after: past(data.after) || data.after === today ? data.after : null,
    best: Object.fromEntries(entries(data.best).filter(([, best]) => best && past(best.date))),
  };
}

function buildBackup({ history, totals, records }, now = Date.now()) {
  return JSON.stringify({
    app: 'HousePulse', format: FORMAT, createdAt: new Date(now).toISOString(), days: history.toJSON(), totals: totals.toJSON(), records: records.toJSON(),
  });
}

/** `{ ok: true, data }` or `{ ok: false, error: 'too_big' | 'invalid' | 'newer' }`. */
function parseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'invalid' };
  if (text.length > MAX_TEXT) return { ok: false, error: 'too_big' };
  let data;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch (err) {
    return { ok: false, error: 'invalid' };
  }
  if (!data || data.app !== 'HousePulse' || !Number.isInteger(data.format)) return { ok: false, error: 'invalid' };
  if (data.format > FORMAT) return { ok: false, error: 'newer' };
  return { ok: true, data };
}

/**
 * Adds a read backup to what the app has. With `dryRun` nothing is changed.
 * @returns {{ days: number, months: number, kept: number, records: number }}
 */
function restoreBackup(backup, { history, totals, records }, today, { dryRun = true } = {}) {
  const target = dryRun ? {
    history: new DayHistory({ data: copyOf(history.toJSON()) }),
    totals: new PeriodTotals({ data: copyOf(totals.toJSON()) }),
    records: new Records({ data: copyOf(records.toJSON()) }),
  } : { history, totals, records };

  // record() leaves out a day without any figure, which would count as a day in its month.
  const days = new DayHistory();
  for (const [date, row] of Object.entries(cleanDays(backup.data.days))) days.record(date, row);
  const theirs = new PeriodTotals({ data: cleanTotals(backup.data.totals, today) });
  const theirRecords = new Records({ data: cleanRecords(backup.data.records, today) });
  const rows = [...days.days.entries()].map(([date, row]) => ({ date, ...row }));
  // This Homey's own finished days first: the backup's last day may be later than theirs.
  target.totals.fold(target.history.days, today);
  const { added, dates } = target.history.importDays(rows, today);
  const merged = target.totals.merge(theirs);
  // The restored days were not here before, so a month kept as it was has none of them. A month
  // from the backup has those up to the last day the backup counted.
  const { through } = theirs;
  target.totals.addEarlier(target.history.days, dates.filter((date) => (through === null || date > through)
    || merged.keptMonths.includes(date.slice(0, 7))));
  target.totals.fold(target.history.days, today);
  const taken = target.records.merge(theirRecords);
  // Counted here and now, so that the restored days never send a "new record" card later.
  target.records.fold(target.history.days, today);
  return {
    days: added, months: merged.taken, kept: merged.keptMonths.length, records: taken,
  };
}

module.exports = {
  buildBackup, parseBackup, restoreBackup, FORMAT, MAX_TEXT,
};
