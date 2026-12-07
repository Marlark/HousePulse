'use strict';

/**
 * Estimates the home battery's usable capacity (kWh) from its own charging, as a suggestion for the
 * capacity setting (idea 11). Never sets it.
 *
 * During one charge the battery's "charged" meter (kWh) and its charge level (%) both rise:
 * capacity ≈ kWh charged / level gained × 100. The level is a whole percent, so a short charge says
 * little: the charge is measured from the first change of the level to the last one (both at a
 * whole-percent step), and only when it gained at least MIN_GAIN_PCT without discharging on the way.
 * Charging losses make the estimate a few percent too high. The suggestion is the median of the
 * latest KEEP estimates.
 */

const MIN_GAIN_PCT = 30;
// No rise in the level for this long ends the charge.
const PAUSE_MS = 45 * 60 * 1000;
// Meters that count a few watt-hours of standby are not discharging.
const DISCHARGE_KWH = 0.05;
const KEEP = 5;
const MIN_KWH = 1;
const MAX_KWH = 500;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

class BatteryCapacity {

  constructor({ data } = {}) {
    this.estimates = Array.isArray(data && data.estimates)
      ? data.estimates.filter((e) => isNumber(e) && e >= MIN_KWH && e <= MAX_KWH).slice(-KEEP) : [];
    this.key = data && typeof data.key === 'string' ? data.key : null; // which batteries
    this.charge = null; // { firstSoc, firstKwh, lastSoc, lastKwh, lastRiseAt, out } once the level rose
    this.last = null; // { soc, kwh, out } of the previous reading
  }

  /**
   * Once a minute.
   * @param {object} reading soc (%), charged (kWh meter), discharged (kWh meter or null); null when unknown
   * @returns {number|null} a new estimate (kWh) when a charge just ended and counted
   */
  update(reading, now) {
    const { soc, charged, discharged = null } = reading || {};
    if (!isNumber(soc) || !isNumber(charged)) {
      this.charge = null;
      this.last = null;
      return null;
    }
    const out = isNumber(discharged) ? discharged : null;
    const prev = this.last;
    this.last = { soc, kwh: charged, out };
    if (!prev) return null;

    const dischargedNow = (out !== null && prev.out !== null && out - prev.out > DISCHARGE_KWH) || soc < prev.soc
      || charged < prev.kwh; // a meter that was reset
    if (dischargedNow) return this.finish();

    if (soc > prev.soc) {
      if (!this.charge) {
        // The first step: from here the level is at a whole-percent boundary.
        this.charge = {
          firstSoc: soc, firstKwh: charged, lastSoc: soc, lastKwh: charged, lastRiseAt: now,
        };
      } else {
        Object.assign(this.charge, { lastSoc: soc, lastKwh: charged, lastRiseAt: now });
      }
      return null;
    }
    if (this.charge && now - this.charge.lastRiseAt > PAUSE_MS) return this.finish();
    return null;
  }

  /** End the charge being followed; its estimate when it counts. */
  finish() {
    const { charge } = this;
    this.charge = null;
    if (!charge) return null;
    const gain = charge.lastSoc - charge.firstSoc;
    const kwh = charge.lastKwh - charge.firstKwh;
    if (gain < MIN_GAIN_PCT || !(kwh > 0)) return null;
    const estimate = Math.round((kwh / gain) * 100 * 10) / 10;
    if (estimate < MIN_KWH || estimate > MAX_KWH) return null;
    this.estimates = [...this.estimates, estimate].slice(-KEEP);
    return estimate;
  }

  /** { kwh, count }: the median of the kept estimates, or null without any. */
  suggestion() {
    if (!this.estimates.length) return null;
    const sorted = [...this.estimates].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const kwh = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { kwh: Math.round(kwh * 10) / 10, count: sorted.length };
  }

  /** The estimates are for these batteries: another choice starts over. */
  follow(key) {
    if (key === this.key) return;
    this.key = key;
    this.estimates = [];
    this.charge = null;
    this.last = null;
  }

  toJSON() {
    return this.estimates.length ? { key: this.key, estimates: this.estimates } : null;
  }

}

module.exports = BatteryCapacity;
module.exports.MIN_GAIN_PCT = MIN_GAIN_PCT;
module.exports.PAUSE_MS = PAUSE_MS;
