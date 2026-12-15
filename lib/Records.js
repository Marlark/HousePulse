'use strict';

/**
 * The best days so far, for the Records widget: the most solar in a day, the highest
 * self-sufficiency and the most minutes in one day without buying from the grid.
 *
 * The figures come from the day rows of the history (lib/DayHistory.js), which keeps only 62 days.
 * The records are kept apart from it, so they stay when their day is gone. Only days the app saw
 * from start to end count (`complete`), and not days with an hour or more of missing values, as
 * those figures are too low or wrong. Looking at a day again changes nothing, so the app can go
 * through all stored days every minute, and again after an import.
 */

const MAX_GAP_MINUTES = 60;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// What a record is called, the day row's field it comes from, and the largest value that is believable.
const KINDS = {
  solar: { field: 'solar', max: 1000 }, // kWh
  self: { field: 'selfSufficiency', max: 100 }, // %
  noBuy: { field: 'offGridMinutes', max: 1500 }, // minutes (25 hours on the day the clock goes back)
};

class Records {

  constructor({ data } = {}) {
    this.best = { solar: null, self: null, noBuy: null };
    this.since = null; // the first day that was counted
    if (data && typeof data === 'object') {
      for (const [kind, { max }] of Object.entries(KINDS)) {
        const saved = data.best && data.best[kind];
        if (saved && DATE_RE.test(saved.date) && Number.isFinite(saved.value) && saved.value > 0 && saved.value <= max) {
          this.best[kind] = { date: saved.date, value: saved.value };
        }
      }
      if (typeof data.since === 'string' && DATE_RE.test(data.since)) this.since = data.since;
    }
  }

  /** Count one day row; true if a record or the first day changed. */
  consider(date, row) {
    if (!DATE_RE.test(date) || !row || row.complete !== 1) return false;
    if (typeof row.gapMinutes === 'number' && row.gapMinutes >= MAX_GAP_MINUTES) return false;
    let changed = false;
    if (!this.since || date < this.since) {
      this.since = date;
      changed = true;
    }
    for (const [kind, { field, max }] of Object.entries(KINDS)) {
      const value = row[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) continue;
      const best = this.best[kind];
      // The same value on a later day does not take the record from the day that had it first.
      if (!best || value > best.value || (value === best.value && date < best.date)) {
        this.best[kind] = { date, value };
        changed = true;
      }
    }
    return changed;
  }

  /** Go through all stored days before `today` (a day going on is not finished). */
  fold(days, today) {
    let changed = false;
    for (const [date, row] of days) {
      if (date < today && this.consider(date, row)) changed = true;
    }
    return changed;
  }

  reset() {
    this.best = { solar: null, self: null, noBuy: null };
    this.since = null;
  }

  toJSON() {
    if (!this.since) return null;
    return { since: this.since, best: this.best };
  }

}

module.exports = Records;
module.exports.MAX_GAP_MINUTES = MAX_GAP_MINUTES;
