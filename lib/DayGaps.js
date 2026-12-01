'use strict';

/**
 * For how many of today's minutes values were missing, for the history's data quality mark. A
 * minute is missing when the app says so at its tick (see lib/app/insights.js), or when the app
 * wasn't running. Time off that began on an earlier day is not counted here: that day's row
 * already lacks `complete`, and today's meters start from the stored readings.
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
    if (data && typeof data.date === 'string' && isNumber(data.ms) && isNumber(data.lastTickAt)) {
      ({ date: this.date, ms: this.ms, lastTickAt: this.lastTickAt } = data);
    }
  }

  tick(missing, now) {
    const date = this.today(now);
    if (date !== this.date) {
      this.date = date;
      this.ms = 0;
    }
    const since = this.lastTickAt === null ? 0 : now - this.lastTickAt;
    if (since > OFF_AFTER_MS) {
      if (this.today(this.lastTickAt) === date) this.ms += since;
    } else if (missing && since > 0) {
      this.ms += Math.min(since, MINUTE_MS);
    }
    this.lastTickAt = now;
  }

  /** Missing minutes of `date`, or null when that day is not being counted. */
  minutes(date) {
    return date === this.date ? Math.round(this.ms / MINUTE_MS) : null;
  }

  toJSON() {
    return this.date === null ? null : { date: this.date, ms: this.ms, lastTickAt: this.lastTickAt };
  }

}

module.exports = DayGaps;
