'use strict';

/**
 * Today's running totals at each quarter of the local clock, for today and yesterday, to compare
 * with yesterday at the same time of day. One sample per quarter: the first one in it.
 *
 *   { today: { date, key, samples: { quarter: [minute, bought, sold, solar, ev] } }, yesterday }
 *
 * On the days the clocks change, an hour is missing or counted once: the comparison then has a
 * gap or is up to an hour off.
 */

const FIELDS = ['bought', 'sold', 'solar', 'ev'];
const SLOT_MINUTES = 15;
// The samples on both sides of the asked time must be this close to it.
const MAX_DISTANCE_MIN = 20;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

function dayBefore(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function restore(day) {
  if (!day || typeof day.date !== 'string' || typeof day.key !== 'string' || typeof day.samples !== 'object') return null;
  const samples = Object.fromEntries(Object.entries(day.samples || {})
    .filter(([, sample]) => Array.isArray(sample) && isNumber(sample[0])));
  return { date: day.date, key: day.key, samples };
}

class DaySnapshots {

  constructor({ data } = {}) {
    this.today = restore(data && data.today);
    this.yesterday = restore(data && data.yesterday);
  }

  /**
   * @param {{ date: string, minute: number, key: string }} at Local date and minute of the day;
   *   `key` names the followed devices (others start over).
   * @param {object} figures Today's totals so far (kWh or null).
   */
  record({ date, minute, key }, figures) {
    if (!this.today || this.today.date !== date || this.today.key !== key) {
      if (this.today && this.today.date !== date) this.yesterday = this.today;
      this.today = { date, key, samples: {} };
    }
    // Only the day just before counts as yesterday, also after a long stop.
    if (this.yesterday && (this.yesterday.date !== dayBefore(date) || this.yesterday.key !== key)) this.yesterday = null;
    const slot = Math.floor(minute / SLOT_MINUTES);
    if (this.today.samples[slot]) return;
    this.today.samples[slot] = [minute, ...FIELDS.map((field) => (isNumber(figures[field])
      ? Math.round(figures[field] * 100) / 100 : null))];
  }

  /** Yesterday's totals at this minute of the day, or null when they aren't known. */
  at({ date, minute, key }) {
    const day = this.yesterday;
    if (!day || day.date !== dayBefore(date) || day.key !== key) return null;
    const samples = Object.values(day.samples).sort((a, b) => a[0] - b[0]);
    const before = samples.filter((s) => s[0] <= minute).pop();
    const after = samples.find((s) => s[0] >= minute);
    if (!before || !after || minute - before[0] > MAX_DISTANCE_MIN || after[0] - minute > MAX_DISTANCE_MIN) return null;
    const part = after[0] === before[0] ? 0 : (minute - before[0]) / (after[0] - before[0]);
    return Object.fromEntries(FIELDS.map((field, i) => {
      const [a, b] = [before[i + 1], after[i + 1]];
      return [field, isNumber(a) && isNumber(b) ? a + (b - a) * part : null];
    }));
  }

  toJSON() {
    return this.today ? { today: this.today, yesterday: this.yesterday } : null;
  }

}

module.exports = DaySnapshots;
