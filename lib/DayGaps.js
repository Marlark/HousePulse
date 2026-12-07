'use strict';

/**
 * For how many of today's minutes values were missing, for the history's data quality mark. A
 * minute is missing when the app says so at its tick (see lib/app/insights.js), or when the app
 * wasn't running. Time off that began on an earlier day is not counted here: that day's row
 * already lacks `complete`, and today's meters start from the stored readings.
 *
 * The same minute count also gives (null when not counted today):
 * - how long the home bought no power from the grid (`offGridMs`, idea 1),
 * - how long the home battery was below the reserve level the user chose (`lowMs`, idea 2),
 * - and the battery's lowest charge level of the day (`minSoc`).
 * A minute with an unknown value counts as neither.
 */

// Ticks come every minute: a longer pause means the app wasn't running.
const OFF_AFTER_MS = 3 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

class DayGaps {

  /**
   * @param {object} opts
   * @param {(ts: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {object} [opts.data] Persisted state from toJSON().
   */
  constructor({ today, data }) {
    this.today = today;
    this.date = null;
    this.ms = 0;
    this.lastTickAt = null;
    this.resetDay();
    if (data && typeof data.date === 'string' && isNumber(data.ms) && isNumber(data.lastTickAt)) {
      ({ date: this.date, ms: this.ms, lastTickAt: this.lastTickAt } = data);
      for (const key of ['offGridMs', 'lowMs', 'minSoc']) {
        if (isNumber(data[key])) this[key] = data[key];
      }
    }
  }

  resetDay() {
    this.ms = 0;
    this.offGridMs = null;
    this.lowMs = null;
    this.minSoc = null;
  }

  /**
   * Once a minute.
   * @param {boolean} missing Values are missing now.
   * @param {number} now
   * @param {object} [state] offGrid, low: true / false, or null when unknown or not counted;
   *   soc: the battery's charge level (%) or null.
   */
  tick(missing, now, { offGrid = null, low = null, soc = null } = {}) {
    const date = this.today(now);
    if (date !== this.date) {
      this.date = date;
      this.resetDay();
    }
    const since = this.lastTickAt === null ? 0 : now - this.lastTickAt;
    if (since > OFF_AFTER_MS) {
      if (this.today(this.lastTickAt) === date) this.ms += since;
    } else if (since > 0) {
      const minute = Math.min(since, MINUTE_MS);
      if (missing) this.ms += minute;
      if (typeof offGrid === 'boolean') this.offGridMs = (this.offGridMs || 0) + (offGrid ? minute : 0);
      if (typeof low === 'boolean') this.lowMs = (this.lowMs || 0) + (low ? minute : 0);
    }
    if (isNumber(soc)) this.minSoc = this.minSoc === null ? soc : Math.min(this.minSoc, soc);
    this.lastTickAt = now;
  }

  /** Missing minutes of `date`, or null when that day is not being counted. */
  minutes(date) {
    return date === this.date ? Math.round(this.ms / MINUTE_MS) : null;
  }

  /** The day's other counts: { offGridMinutes, batteryLowMinutes, batteryMinSoc }, null when not known. */
  figures(date) {
    const today = date === this.date;
    const toMinutes = (ms) => (today && ms !== null ? Math.round(ms / MINUTE_MS) : null);
    return {
      offGridMinutes: toMinutes(this.offGridMs),
      batteryLowMinutes: toMinutes(this.lowMs),
      batteryMinSoc: today ? this.minSoc : null,
    };
  }

  toJSON() {
    if (this.date === null) return null;
    const out = { date: this.date, ms: this.ms, lastTickAt: this.lastTickAt };
    for (const key of ['offGridMs', 'lowMs', 'minSoc']) {
      if (this[key] !== null) out[key] = this[key];
    }
    return out;
  }

}

module.exports = DayGaps;
