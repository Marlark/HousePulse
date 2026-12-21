'use strict';

/**
 * The curve of the day going on, for the Day Curve widget: grid, solar and the home's use, each as
 * the average of every quarter hour since midnight (local time). The app reads them once a minute
 * (see tickDayCurve in lib/app/widgetData.js).
 *
 * Only today is kept, and it is saved with the rest of the state, so a restart loses nothing but the
 * minutes the app was stopped (a quarter hour with fewer than MIN_SAMPLES readings has no figure).
 */

const SLOT_MINUTES = 15;
const SLOTS = (24 * 60) / SLOT_MINUTES;
// gridRewards is not a power: 100 in a minute a Grid Rewards session controlled the battery, else 0.
const SERIES = ['grid', 'solar', 'home', 'battery', 'ev', 'gridRewards'];
// One reading a minute: a quarter hour with fewer is mostly missing.
const MIN_SAMPLES = 3;

class DayCurve {

  constructor({ data } = {}) {
    this.date = null;
    this.series = Object.fromEntries(SERIES.map((name) => [name, new Map()])); // name -> slot -> [sum, readings]
    if (data && typeof data.date === 'string' && data.series && typeof data.series === 'object') {
      this.date = data.date;
      for (const name of SERIES) {
        for (const row of Array.isArray(data.series[name]) ? data.series[name] : []) {
          if (Array.isArray(row) && row.length === 3 && row.every(Number.isFinite) && row[0] >= 0 && row[0] < SLOTS) {
            this.series[name].set(row[0], [row[1], row[2]]);
          }
        }
      }
    }
  }

  /**
   * Forget the powers: other devices are followed now, and their figures do not fit with the old.
   * The Grid Rewards minutes are not from those devices, and stay.
   */
  reset() {
    for (const name of SERIES) if (name !== 'gridRewards') this.series[name].clear();
    if (!this.series.gridRewards.size) this.date = null; // nothing left to keep
  }

  /**
   * Count one reading of each figure (W, or null when unknown) taken at `hour`:`minute` on `date`.
   * The first reading of a new day starts a new curve.
   */
  add(values, { date, hour, minute }) {
    if (date !== this.date) {
      for (const name of SERIES) this.series[name].clear();
      this.date = date;
    }
    const slot = hour * (60 / SLOT_MINUTES) + Math.floor(minute / SLOT_MINUTES);
    for (const name of SERIES) {
      const watts = values[name];
      if (!Number.isFinite(watts)) continue;
      const [sum, count] = this.series[name].get(slot) || [0, 0];
      this.series[name].set(slot, [sum + watts, count + 1]);
    }
  }

  /**
   * The quarter-hour averages (W, rounded; null without enough readings) of the day `date`, for each
   * figure that has any; `null` for one without. Another day than the one counted has none.
   * @returns {{ grid: (number|null)[]|null, solar: (number|null)[]|null, home: (number|null)[]|null }}
   */
  curves(date) {
    return Object.fromEntries(SERIES.map((name) => {
      const map = date === this.date ? this.series[name] : new Map();
      const values = Array.from({ length: SLOTS }, (_, slot) => {
        const [sum, count] = map.get(slot) || [0, 0];
        return count >= MIN_SAMPLES ? Math.round(sum / count) : null;
      });
      return [name, values.some((v) => v !== null) ? values : null];
    }));
  }

  /** The minutes of the day `date` that a Grid Rewards session controlled the battery, or null. */
  steeredMinutes(date) {
    const map = date === this.date ? this.series.gridRewards : new Map();
    return map.size ? Math.round([...map.values()].reduce((sum, [percents]) => sum + percents, 0) / 100) : null;
  }

  toJSON() {
    if (!this.date) return null;
    return {
      date: this.date,
      series: Object.fromEntries(SERIES.map((name) => [name,
        [...this.series[name]].map(([slot, [sum, count]]) => [slot, Math.round(sum), count])])),
    };
  }

}

module.exports = DayCurve;
module.exports.SLOT_MINUTES = SLOT_MINUTES;
module.exports.SLOTS = SLOTS;
