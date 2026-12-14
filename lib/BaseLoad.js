'use strict';

/**
 * The home's base load: what it still uses in the quietest part of the night. Between 01:00 and
 * 05:00 the home's consumption is read once a minute and averaged per quarter hour, and the night's
 * figure is the lowest of those averages. A quarter hour is short enough to fall between a heat
 * pump's or a water heater's runs, and long enough that one odd reading doesn't count.
 *
 * Only the night going on is kept here (saved, so a restart during the night keeps what was
 * counted). The finished figure goes into the day's row (lib/DayHistory.js).
 */

const FROM_HOUR = 1;
const TO_HOUR = 5;
const SLOT_MINUTES = 15;
const SLOTS = ((TO_HOUR - FROM_HOUR) * 60) / SLOT_MINUTES;
// A quarter hour with fewer readings (one a minute) says too little.
const MIN_SAMPLES = 10;
// Half the night must have been counted, or the quietest part may simply be missing.
const MIN_SLOTS = SLOTS / 2;

class BaseLoad {

  constructor({ data } = {}) {
    this.date = null;
    this.slots = new Map(); // slot -> [sum of watts, readings]
    if (data && typeof data.date === 'string' && Array.isArray(data.slots)) {
      this.date = data.date;
      for (const row of data.slots) {
        if (Array.isArray(row) && row.length === 3 && row.every(Number.isFinite)) this.slots.set(row[0], [row[1], row[2]]);
      }
    }
  }

  /** Forget the night going on: other devices measure the home now. */
  reset() {
    this.date = null;
    this.slots.clear();
  }

  /** Count a reading taken at `hour`:`minute` on `date` (local time). Outside the night: ignored. */
  add(watts, { date, hour, minute }) {
    if (hour < FROM_HOUR || hour >= TO_HOUR || !Number.isFinite(watts)) return;
    if (date !== this.date) {
      this.date = date;
      this.slots.clear();
    }
    const slot = (hour - FROM_HOUR) * (60 / SLOT_MINUTES) + Math.floor(minute / SLOT_MINUTES);
    const [sum, count] = this.slots.get(slot) || [0, 0];
    this.slots.set(slot, [sum + watts, count + 1]);
  }

  /** The night's figure (W) once the night of `date` is over, or null. */
  figure({ date, hour }) {
    if (date !== this.date || hour < TO_HOUR) return null;
    const averages = [...this.slots.values()].filter(([, count]) => count >= MIN_SAMPLES).map(([sum, count]) => sum / count);
    return averages.length >= MIN_SLOTS ? Math.round(Math.min(...averages)) : null;
  }

  toJSON() {
    if (!this.date) return null;
    return { date: this.date, slots: [...this.slots].map(([slot, [sum, count]]) => [slot, Math.round(sum), count]) };
  }

}

module.exports = BaseLoad;
module.exports.FROM_HOUR = FROM_HOUR;
module.exports.TO_HOUR = TO_HOUR;
