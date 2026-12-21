'use strict';

/**
 * Did the home battery last the night? A night runs from 18:00 to 08:00 and belongs to the date of
 * its morning. Once a minute the app says whether the battery is at its empty level: the first time
 * it is, the night is run out. A night counts as lasted only when most of it was watched, so that a
 * night the app was off does not look like a good one.
 */

const EVENING_HOUR = 18;
const MORNING_HOUR = 8;
const MINUTE_MS = 60 * 1000;
const MIN_WATCHED_MINUTES = 12 * 60;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const nextDate = (date) => new Date(Date.parse(`${date}T12:00:00Z`) + 24 * 60 * MINUTE_MS).toISOString().slice(0, 10);

class BatteryNight {

  constructor({ data } = {}) {
    this.date = null; // the morning's date
    this.emptyAt = null; // minute of the day when the battery was first empty
    this.watchedMs = 0;
    this.lastTickAt = null;
    if (data && typeof data.date === 'string' && isNumber(data.watchedMs)) {
      this.date = data.date;
      this.watchedMs = data.watchedMs;
      if (isNumber(data.emptyAt)) this.emptyAt = data.emptyAt;
      if (isNumber(data.lastTickAt)) this.lastTickAt = data.lastTickAt;
    }
  }

  /**
   * @param {boolean|null} empty The battery is at its empty level now; null when unknown.
   * @param {{ date: string, hour: number, minute: number }} clock Local time.
   */
  tick(empty, now, { date, hour, minute }) {
    let night = null;
    if (hour >= EVENING_HOUR) night = nextDate(date);
    else if (hour < MORNING_HOUR) night = date;
    const since = this.lastTickAt === null ? 0 : now - this.lastTickAt;
    this.lastTickAt = now;
    if (night === null || typeof empty !== 'boolean') return;
    if (night !== this.date) {
      this.date = night;
      this.emptyAt = null;
      this.watchedMs = 0;
    }
    if (since > 0) this.watchedMs += Math.min(since, MINUTE_MS);
    if (empty && this.emptyAt === null) this.emptyAt = hour * 60 + minute;
  }

  /** { nightLasted: 1 | 0 | null, nightEmptyAt } for the morning `date`, as it is known at `clock`. */
  figures(date, clock) {
    const none = { nightLasted: null, nightEmptyAt: null };
    if (date !== this.date) return none;
    if (this.emptyAt !== null) return { nightLasted: 0, nightEmptyAt: this.emptyAt };
    const over = clock.date > date || (clock.date === date && clock.hour >= MORNING_HOUR);
    return over && this.watchedMs >= MIN_WATCHED_MINUTES * MINUTE_MS ? { nightLasted: 1, nightEmptyAt: null } : none;
  }

  toJSON() {
    if (this.date === null) return null;
    return {
      date: this.date, emptyAt: this.emptyAt, watchedMs: this.watchedMs, lastTickAt: this.lastTickAt,
    };
  }

}

module.exports = BatteryNight;
