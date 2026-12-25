'use strict';

/**
 * One row of figures per day, for the history widget. The app writes today's figures every minute,
 * so what a day ends with is what it showed the last minute before midnight.
 *
 *   { bought, sold, solar, ev (kWh), selfSufficiency, evSolarShare (0–1), maxVolts,
 *     batteryCharged, batteryFromGrid, batterySold, batteryToHome, batteryToEv, batteryIn, batteryOut (kWh), batterySoc (%) }
 *
 * batteryFromGrid is the part of the battery's charging that was not solar. batteryToHome,
 * batteryToEv and batterySold are where the battery's output went. batteryIn and
 * batteryOut are all it was charged and discharged, and batterySoc its charge level (at the end
 * of a finished day), for the battery health (lib/BatteryHealth.js). `complete` is 1 once the app
 * ran over the midnight that ended the day; otherwise the end of the day may be missing.
 *
 * `gapMinutes` is for how long values were missing that day, and `offGridMinutes` for how long the
 * home bought no power from the grid (see lib/DayGaps.js). `batteryMinSoc` is the home battery's
 * lowest level (%), and `batteryLowMinutes` how long it was below the reserve level the user chose.
 *
 * `baseLoad` is the home's lowest steady use during the night that began the day (W, see
 * lib/BaseLoad.js).
 *
 * Unknown figures are null.
 */

const FIELDS = ['bought', 'sold', 'solar', 'ev', 'selfSufficiency', 'evSolarShare', 'maxVolts',
  'batteryCharged', 'batteryFromGrid', 'batterySold', 'batteryToHome', 'batteryToEv', 'batteryIn', 'batteryOut', 'batterySoc', 'complete', 'gapMinutes', 'offGridMinutes',
  'batteryMinSoc', 'batteryLowMinutes', 'baseLoad', 'nightLasted', 'nightEmptyAt',
  'gridRewardMinutes'];
const { MAX_GAP_MINUTES } = require('./Records');

const KEEP_DAYS = 62;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar date `days` before a YYYY-MM-DD date. */
function daysBefore(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** The Monday of the week a YYYY-MM-DD date is in. */
function mondayOf(date) {
  return daysBefore(date, (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7);
}

/**
 * True when a finished day's figures may be too low: the app did not run over both midnights of the
 * day, or an hour or more of values is missing (the same days the records leave out).
 */
function isPartial(days, date) {
  const row = days.get(date);
  const before = days.get(daysBefore(date, 1));
  if (!row || row.complete !== 1 || !before || before.complete !== 1) return true;
  return row.gapMinutes >= MAX_GAP_MINUTES;
}

function clean(figures) {
  const row = {};
  for (const field of FIELDS) {
    const v = figures ? figures[field] : null;
    // Three decimals are plenty, and small changes then don't cause storage writes.
    row[field] = typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
  }
  return row;
}

class DayHistory {

  constructor({ data } = {}) {
    this.days = new Map(); // date -> row
    if (data && typeof data === 'object') {
      for (const [date, row] of Object.entries(data)) {
        if (DATE_RE.test(date) && row && typeof row === 'object') this.days.set(date, clean(row));
      }
    }
  }

  /** Store a day's figures. A day without any figure is not stored. */
  record(date, figures) {
    const row = clean(figures);
    // A charge level or a count of missing minutes alone says nothing about the day.
    if (FIELDS.every((field) => ['batterySoc', 'complete', 'gapMinutes', 'offGridMinutes', 'batteryMinSoc', 'batteryLowMinutes', 'baseLoad', 'nightLasted', 'nightEmptyAt', 'gridRewardMinutes'].includes(field) || row[field] === null)) return;
    this.days.set(date, row);
    for (const old of [...this.days.keys()].sort().slice(0, -KEEP_DAYS)) this.days.delete(old);
  }

  /**
   * Add days read from a file (lib/HistoryCsv.js). A day that is stored already is never changed, and
   * neither is today or a day to come. A day older than what the history keeps is left out.
   * @returns {{ added: number, existing: number, today: number, tooOld: number, from: string|null, to: string|null, dates: string[] }}
   *   `dates` are the days added (or that would be, with `dryRun`).
   */
  importDays(rows, today, { dryRun = false } = {}) {
    const oldest = daysBefore(today, KEEP_DAYS - 1);
    const result = {
      added: 0, existing: 0, today: 0, tooOld: 0, from: null, to: null, dates: [],
    };
    for (const given of rows) {
      const { date } = given;
      if (date >= today) result.today += 1;
      else if (date < oldest) result.tooOld += 1;
      else if (this.days.has(date)) result.existing += 1;
      else {
        if (!dryRun) this.days.set(date, clean(given));
        result.added += 1;
        result.dates.push(date);
        if (result.from === null || date < result.from) result.from = date;
        if (result.to === null || date > result.to) result.to = date;
      }
    }
    return result;
  }

  /**
   * Add kWh that became known after the day ended (a meter that reports seldom). Only figures the
   * day already has are changed. Returns what was added, or null.
   */
  addLate(date, figures) {
    const row = this.days.get(date);
    if (!row) return null;
    const added = {};
    for (const [field, kwh] of Object.entries(figures)) {
      if (typeof row[field] !== 'number') continue;
      row[field] = Math.round((row[field] + kwh) * 1000) / 1000;
      added[field] = kwh;
    }
    return Object.keys(added).length ? added : null;
  }

  /** The app was running when this day ended: its row is whole. */
  close(date) {
    const row = this.days.get(date);
    if (row) row.complete = 1;
  }

  /** The `count` calendar days ending with `today`, oldest first; days without data have no figures. */
  list(count, today) {
    return Array.from({ length: count }, (_, i) => {
      const date = daysBefore(today, count - 1 - i);
      return { date, ...clean(this.days.get(date)) };
    });
  }

  toJSON() {
    return Object.fromEntries([...this.days.entries()].sort());
  }

}

module.exports = DayHistory;
module.exports.daysBefore = daysBefore;
module.exports.mondayOf = mondayOf;
module.exports.isPartial = isPartial;
module.exports.KEEP_DAYS = KEEP_DAYS;
