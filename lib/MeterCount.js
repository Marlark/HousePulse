'use strict';

/**
 * A cumulative kWh counter fed with power, for the virtual home meter. It only ever goes up:
 * Homey Energy works with the difference between readings, so a drop would corrupt it.
 */

// Gaps longer than this are not counted (app restart, values unknown).
const MAX_GAP_MS = 10 * 60 * 1000;

class MeterCount {

  constructor(kwh = 0) {
    this.kwh = Number.isFinite(kwh) && kwh > 0 ? kwh : 0;
    this.held = null; // { watts, ts }
  }

  /** Count the held power up to now, then hold `watts` (null = unknown, nothing is counted). */
  add(watts, now = Date.now()) {
    const { held } = this;
    if (held) {
      const dt = now - held.ts;
      if (dt > 0 && dt <= MAX_GAP_MS) this.kwh += (held.watts * dt) / 3.6e9; // W·ms → kWh
    }
    this.held = typeof watts === 'number' && Number.isFinite(watts) ? { watts: Math.max(0, watts), ts: now } : null;
    return this.kwh;
  }

}

module.exports = MeterCount;
