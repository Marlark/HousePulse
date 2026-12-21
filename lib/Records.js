'use strict';

/**
 * The best days so far, for the Records widget: the most solar in a day, the highest
 * self-sufficiency and the most minutes in one day without buying from the grid.
 *
 * The figures come from the day rows of the history (lib/DayHistory.js), which keeps only 62 days.
 * The records are kept apart from it, so they stay when their day is gone. Only days the app saw
 * from start to end count: the app ran over the midnight that ended the day (`complete`) and over
 * the one that began it (the day before is `complete` too). A day with an hour or more of missing
 * values does not count either, as its figures are too low or wrong. The 'no buying' figure is the
 * minutes of the day without buying (DayGaps), not the longest single stretch. Looking at a day again changes nothing, so the app can go
 * through all stored days every minute, and again after an import.
 */

const MAX_GAP_MINUTES = 60;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (date) => typeof date === 'string' && DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T12:00:00Z`));
const dayBefore = (date) => new Date(Date.parse(`${date}T12:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
// What a record is called, the day row's field it comes from, and the largest value that is believable.
const KINDS = {
  solar: { field: 'solar', max: 1000 }, // kWh
  self: { field: 'selfSufficiency', max: 1 }, // a share, 0–1 (the widget shows it as %)
  noBuy: { field: 'offGridMinutes', max: 1500 }, // minutes in the day (25 hours on the day the clock goes back)
};

class Records {

  constructor({ data } = {}) {
    this.best = { solar: null, self: null, noBuy: null };
    this.since = null; // the first day that was counted
    this.after = null; // days up to and including this one are not counted (see reset)
    if (data && typeof data === 'object') {
      if (isDate(data.after)) this.after = data.after;
      for (const [kind, { max }] of Object.entries(KINDS)) {
        const saved = data.best && data.best[kind];
        if (saved && isDate(saved.date) && Number.isFinite(saved.value) && saved.value > 0 && saved.value <= max) {
          this.best[kind] = { date: saved.date, value: saved.value };
        }
      }
      if (isDate(data.since)) this.since = data.since;
      // Records without a first day (damaged data): they still stand, from their own dates.
      const dates = Object.values(this.best).filter(Boolean).map((b) => b.date).sort();
      if (!this.since && dates.length) [this.since] = dates;
    }
  }

  /** Count one day row; true if a record or the first day changed. */
  consider(date, row) {
    if (!isDate(date) || !row || row.complete !== 1) return false;
    if (this.after && date <= this.after) return false;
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
      // The day before must be whole too: it ended with the midnight that began this day. The oldest
      // stored day cannot be checked, and is left out.
      const before = days.get(dayBefore(date));
      if (date < today && before && before.complete === 1 && this.consider(date, row)) changed = true;
    }
    return changed;
  }

  /**
   * Forget the records. The history still holds the days they came from, so those up to `today`
   * are not counted again: counting starts with tomorrow.
   */
  reset(today = null) {
    this.best = { solar: null, self: null, noBuy: null };
    this.since = null;
    this.after = isDate(today) ? today : null;
  }

  /** Take the better records of a backup. Returns how many were taken. */
  merge(other) {
    let taken = 0;
    for (const kind of Object.keys(KINDS)) {
      const theirs = other.best[kind];
      const mine = this.best[kind];
      if (theirs && (!mine || theirs.value > mine.value || (theirs.value === mine.value && theirs.date < mine.date))) {
        this.best[kind] = { ...theirs };
        taken += 1;
      }
    }
    if (other.since && (!this.since || other.since < this.since)) this.since = other.since;
    // A reset made before the backup holds for the days restored from it too.
    if (other.after && (!this.after || other.after > this.after)) this.after = other.after;
    return taken;
  }

  toJSON() {
    if (!this.since && !this.after) return null;
    return { since: this.since, best: this.best, ...(this.after ? { after: this.after } : {}) };
  }

}

module.exports = Records;
module.exports.MAX_GAP_MINUTES = MAX_GAP_MINUTES;
