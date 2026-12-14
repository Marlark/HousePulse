'use strict';

/**
 * Current per phase from a meter at the grid connection: right now, and today's highest, to see
 * how close the house comes to its main fuse.
 */

// Sub-values are named with a dot (measure_current.phase1) or, by some apps, an underscore (measure_current_l1).
const CURRENT_CAP = /^measure_current([._]|$)/;
// Not a phase of the mains: solar strings and batteries (direct current), sums and the neutral.
const NOT_PHASE = /pv|\bdc|_dc|dc_|batt|string|mppt|solar.?input|total|sum|neutral|^\s*n\b/i;
const MAX_AMPS = 1000;
// Current changes all the time: a phase not reported for this long is no longer "now".
const MAX_AGE_MS = 10 * 60 * 1000;
// A phase that has not changed (some meters report only changes) still counts for this long, while the meter is alive.
const STEADY_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const PHASE_SUFFIX = /^(?:phase[ _-]?|l)?([123abc])$/i;
const PHASE_NUMBER = {
  1: 1, 2: 2, 3: 3, a: 1, b: 2, c: 3,
};

/** What follows 'measure_current' and its separator ('' for the plain capability). */
const suffixOf = (capability) => capability.slice('measure_current'.length).replace(/^[._]/, '');

/** The capabilities of a device that look like the current on the grid's phases. */
function currentCapabilities(device) {
  const capabilities = Array.isArray(device.capabilities) ? device.capabilities : [];
  const found = capabilities.filter((cap) => {
    if (!CURRENT_CAP.test(cap)) return false;
    const suffix = suffixOf(cap);
    // With an underscore (measure_current_l1) only a phase name counts: not _limit, _max, _setpoint ...
    if (cap.charAt('measure_current'.length) === '_' && !PHASE_SUFFIX.test(suffix)) return false;
    const obj = device.capabilitiesObj && device.capabilitiesObj[cap];
    return !NOT_PHASE.test(suffix) && !NOT_PHASE.test((obj && obj.title) || '');
  });
  // Beside values per phase, the plain one is a sum or an average.
  const perPhase = found.filter((cap) => cap !== 'measure_current');
  return perPhase.length ? perPhase : found;
}

/** "L1"–"L3" for the usual names, otherwise the capability's own suffix ('' without one). */
function phaseName(capability) {
  const suffix = suffixOf(capability);
  const match = PHASE_SUFFIX.exec(suffix);
  return match ? `L${PHASE_NUMBER[match[1].toLowerCase()]}` : suffix;
}

class PhaseCurrent {

  /**
   * @param {object} opts
   * @param {(ts: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {object} [opts.data] Persisted state from toJSON().
   */
  constructor({ today, data }) {
    this.today = today;
    this.values = new Map(); // key (device + capability) -> { phase, amps, ts }
    this.peak = null; // { date, amps, phase, at, phases: { name: { amps, at } } }
    if (data && typeof data.date === 'string' && Number.isFinite(data.amps)) this.peak = { ...data };
  }

  /** Forget everything: the devices measuring the grid changed. */
  reset() {
    this.values.clear();
    this.peak = null;
  }

  /** Only these keys are read now. */
  retain(keys) {
    for (const key of [...this.values.keys()]) {
      if (!keys.has(key)) this.values.delete(key);
    }
  }

  add(key, capability, value, ts = Date.now()) {
    // Some meters count the current as negative while exporting: it loads the fuse all the same.
    const amps = typeof value === 'number' ? Math.abs(value) : NaN;
    if (!(amps <= MAX_AMPS)) {
      this.values.delete(key);
      return;
    }
    const phase = phaseName(capability);
    this.values.set(key, { phase, amps, ts });
    const date = this.today(ts);
    if (this.peak && this.peak.date > date) return; // a stored value from an earlier day
    if (!this.peak || this.peak.date !== date) {
      this.peak = {
        date, amps, phase, at: ts, phases: {},
      };
    } else if (amps > this.peak.amps) {
      Object.assign(this.peak, { amps, phase, at: ts });
    }
    // Stored before the highest per phase was kept: it starts counting now.
    if (!this.peak.phases) this.peak.phases = {};
    const own = this.peak.phases[phase];
    if (!own || amps > own.amps) this.peak.phases[phase] = { amps, at: ts };
  }

  /** Today's highest of each phase: { name: { amps, at } }. */
  dayPeaks(now = Date.now()) {
    const { peak } = this;
    return peak && peak.date === this.today(now) && peak.phases ? peak.phases : {};
  }

  /**
   * The phases that count as "now": reported within MAX_AGE_MS, or (for a meter that reports a value
   * only when it changes) a steady phase up to STEADY_MAX_AGE_MS old while the same meter has
   * reported another phase within MAX_AGE_MS.
   */
  fresh(now) {
    const entries = [...this.values.entries()];
    const meterOf = (key) => key.split('|')[0];
    const reporting = new Set(entries.filter(([, v]) => now - v.ts <= MAX_AGE_MS).map(([key]) => meterOf(key)));
    return entries
      .filter(([key, v]) => now - v.ts <= MAX_AGE_MS || (now - v.ts <= STEADY_MAX_AGE_MS && reporting.has(meterOf(key))))
      .map(([, v]) => v);
  }

  /** The phase with the highest current right now ({ phase, amps }), or null. */
  highest(now = Date.now()) {
    const fresh = this.fresh(now);
    return fresh.length ? fresh.reduce((a, b) => (b.amps > a.amps ? b : a)) : null;
  }

  /** { phases: [{ phase, amps }], max, maxPhase, maxAt } (max = today's highest), or null. */
  get(now = Date.now()) {
    const phases = this.fresh(now)
      .map(({ phase, amps }) => ({ phase, amps }))
      .sort((a, b) => a.phase.localeCompare(b.phase));
    const peak = this.peak && this.peak.date === this.today(now) ? this.peak : null;
    if (!phases.length && !peak) return null;
    return {
      phases,
      max: peak ? peak.amps : null,
      maxPhase: peak ? peak.phase : null,
      maxAt: peak ? peak.at : null,
    };
  }

  toJSON() {
    return this.peak;
  }

}

module.exports = PhaseCurrent;
module.exports.currentCapabilities = currentCapabilities;
module.exports.phaseName = phaseName;
module.exports.MAX_AGE_MS = MAX_AGE_MS;
module.exports.STEADY_MAX_AGE_MS = STEADY_MAX_AGE_MS;
