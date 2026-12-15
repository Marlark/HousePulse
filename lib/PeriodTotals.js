'use strict';

/**
 * kWh per month and per year. The daily history only keeps 62 days, so each finished day is added
 * here once: every stored day after `through` and before today. That also catches up days that
 * ended while the app was stopped, and on the first run adds the days already stored.
 *
 *   months['2026-06'], years['2026'] = { bought, sold, solar, ev }
 *   dayCounts['2026-06'] = how many days were added to the month
 *
 * A figure no day had is null (for example solar without solar panels), not 0.
 */

const FIELDS = ['bought', 'sold', 'solar', 'ev'];
const KEEP_MONTHS = 25;
const KEEP_YEARS = 10;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const emptyTotals = () => Object.fromEntries(FIELDS.map((field) => [field, null]));

/** The sum of two sets of figures; null only where neither has the figure. */
function add(totals, figures) {
  const sum = emptyTotals();
  for (const field of FIELDS) {
    const values = [totals, figures].map((from) => (from ? from[field] : null)).filter(isNumber);
    if (values.length) sum[field] = Math.round(values.reduce((a, b) => a + b, 0) * 1000) / 1000;
  }
  return sum;
}

function restore(data, keyRe) {
  const map = new Map();
  if (data && typeof data === 'object') {
    for (const [key, totals] of Object.entries(data)) {
      if (keyRe.test(key) && totals && typeof totals === 'object') map.set(key, add(null, totals));
    }
  }
  return map;
}

function trim(map, keep) {
  for (const key of [...map.keys()].sort().slice(0, -keep)) map.delete(key);
}

class PeriodTotals {

  constructor({ data } = {}) {
    this.months = restore(data && data.months, /^\d{4}-\d{2}$/);
    this.years = restore(data && data.years, /^\d{4}$/);
    this.dayCounts = new Map(Object.entries((data && data.dayCounts) || {})
      .filter(([key, count]) => /^\d{4}-\d{2}$/.test(key) && isNumber(count)));
    this.since = data && DATE_RE.test(data.since) ? data.since : null; // the first day added
    this.through = data && DATE_RE.test(data.through) ? data.through : null; // the last one
  }

  /**
   * Add the finished days not added yet.
   * @param {Map<string, object>} days date -> row, see lib/DayHistory.js
   * @param {string} today YYYY-MM-DD; it and later dates are not finished
   */
  fold(days, today) {
    const dates = [...days.keys()]
      .filter((date) => date < today && (this.through === null || date > this.through))
      .sort();
    for (const date of dates) {
      const row = days.get(date);
      for (const [map, key] of [[this.months, date.slice(0, 7)], [this.years, date.slice(0, 4)]]) {
        map.set(key, add(map.get(key), row));
      }
      this.dayCounts.set(date.slice(0, 7), (this.dayCounts.get(date.slice(0, 7)) || 0) + 1);
      if (this.since === null) this.since = date;
      this.through = date;
    }
    trim(this.months, KEEP_MONTHS);
    trim(this.years, KEEP_YEARS);
    trim(this.dayCounts, KEEP_MONTHS);
  }

  /**
   * Add days that were stored later than their date (an imported file, see DayHistory.importDays).
   * fold() only adds days after `through`, so the earlier ones are added here, each once: the caller
   * gives only days that were not stored before.
   * @param {Map<string, object>} days date -> row
   * @param {string[]} dates the days to add
   */
  addEarlier(days, dates) {
    for (const date of [...dates].sort()) {
      const row = days.get(date);
      if (!row || this.through === null || date > this.through) continue; // fold() takes those
      for (const [map, key] of [[this.months, date.slice(0, 7)], [this.years, date.slice(0, 4)]]) {
        map.set(key, add(map.get(key), row));
      }
      this.dayCounts.set(date.slice(0, 7), (this.dayCounts.get(date.slice(0, 7)) || 0) + 1);
      if (this.since === null || date < this.since) this.since = date;
    }
    trim(this.months, KEEP_MONTHS);
    trim(this.years, KEEP_YEARS);
    trim(this.dayCounts, KEEP_MONTHS);
  }

  /** A month's figures with `days`, the number of days in them, or null without any. */
  month(key) {
    const totals = this.months.get(key);
    return totals ? { ...totals, days: this.dayCounts.get(key) || 0 } : null;
  }

  /**
   * This month's and this year's figures, today's (still counting) included.
   * @param {string} today YYYY-MM-DD
   * @param {object|null} figures Today's figures so far
   */
  current(today, figures) {
    // A day already added (the clock or time zone moved back) is not counted twice.
    const live = this.through !== null && today <= this.through ? null : figures;
    return {
      month: add(this.months.get(today.slice(0, 7)), live),
      year: add(this.years.get(today.slice(0, 4)), live),
      since: this.since || today,
      date: today,
    };
  }

  toJSON() {
    const object = (map) => Object.fromEntries([...map.entries()].sort());
    return {
      months: object(this.months), years: object(this.years), dayCounts: object(this.dayCounts), since: this.since, through: this.through,
    };
  }

}

module.exports = PeriodTotals;
module.exports.FIELDS = FIELDS;
