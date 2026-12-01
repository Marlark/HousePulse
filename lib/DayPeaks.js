'use strict';

/**
 * Today's highest solar power, use (home + EV) and bought power, with when each happened.
 *
 *   { key, date, solar, use, import }, each figure { watts, at } or null
 *
 * `key` names the followed devices: other devices start the day's peaks over.
 */

const KINDS = ['solar', 'use', 'import'];
// Below this there is no peak worth showing.
const MIN_WATTS = 10;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const empty = (key, date) => ({
  key, date, solar: null, use: null, import: null,
});

class DayPeaks {

  constructor({ data } = {}) {
    this.state = null;
    if (!data || typeof data.key !== 'string' || typeof data.date !== 'string') return;
    this.state = empty(data.key, data.date);
    for (const kind of KINDS) {
      const peak = data[kind];
      if (peak && isNumber(peak.watts) && isNumber(peak.at)) this.state[kind] = { watts: peak.watts, at: peak.at };
    }
  }

  add(kind, watts, { key, date }, now) {
    if (!isNumber(watts) || watts < MIN_WATTS) return;
    if (!this.state || this.state.key !== key || this.state.date !== date) this.state = empty(key, date);
    const peak = this.state[kind];
    // Whole watts: the peak is only saved again when it really rose.
    const rounded = Math.round(watts);
    if (!peak || rounded > peak.watts) this.state[kind] = { watts: rounded, at: now };
  }

  /** { solar, use, import } for these devices today, or null without any. */
  get(key, date) {
    const { state } = this;
    if (!state || state.key !== key || state.date !== date) return null;
    return Object.fromEntries(KINDS.map((kind) => [kind, state[kind] && { ...state[kind] }]));
  }

  toJSON() {
    return this.state;
  }

}

module.exports = DayPeaks;
