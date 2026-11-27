'use strict';

/**
 * One row of figures per day, for the history widget. The app writes today's figures every minute,
 * so what a day ends with is what it showed the last minute before midnight.
 *
 *   { bought, sold, solar, ev (kWh), selfSufficiency, evSolarShare (0–1), maxVolts,
 *     batteryCharged, batteryFromGrid, batterySold (kWh) }
 *
 * batteryFromGrid is the part of the battery's charging that was not solar.
 *
 * Unknown figures are null.
 */

const FIELDS = ['bought', 'sold', 'solar', 'ev', 'selfSufficiency', 'evSolarShare', 'maxVolts',
  'batteryCharged', 'batteryFromGrid', 'batterySold'];
const KEEP_DAYS = 62;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar date `days` before a YYYY-MM-DD date. */
function daysBefore(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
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
    if (FIELDS.every((field) => row[field] === null)) return;
    this.days.set(date, row);
    for (const old of [...this.days.keys()].sort().slice(0, -KEEP_DAYS)) this.days.delete(old);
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
module.exports.KEEP_DAYS = KEEP_DAYS;
