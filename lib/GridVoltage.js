'use strict';

/**
 * Grid voltage: the highest phase voltage right now and today's highest. Solar inverters switch
 * off when it gets too high (around 253 V in 230 V grids).
 */

// Sub-values are named with a dot (measure_voltage.phase1) or, by some apps, an underscore (measure_voltage_l1).
const VOLTAGE_CAP = /^measure_voltage([._]|$)/;
// The phase names an underscore may be followed by: l1, phase2, a ...
const UNDERSCORE_PHASE = /^(?:phase[ _-]?|l)?[123abc]$/i;
// Voltages that are not the grid's: solar strings and batteries are direct current.
const NOT_MAINS = /pv|\bdc|_dc|dc_|batt|string|mppt|solar.?input/i;
// A phase voltage of a 230 V grid. Leaves out line-to-line (400 V) values and 0 from idle inputs.
const MIN_VOLTS = 180;
const MAX_VOLTS = 280;
// A phase not reported for this long is no longer "now".
const MAX_AGE_MS = 30 * 60 * 1000;

/** The capabilities of a device that look like the grid's phase voltage. */
function voltageCapabilities(device) {
  const capabilities = Array.isArray(device.capabilities) ? device.capabilities : [];
  return capabilities.filter((cap) => {
    if (!VOLTAGE_CAP.test(cap)) return false;
    // With an underscore (measure_voltage_l1) only a phase name counts: not _max, _avg, _input ...
    if (cap.charAt('measure_voltage'.length) === '_' && !UNDERSCORE_PHASE.test(cap.slice('measure_voltage_'.length))) return false;
    const obj = device.capabilitiesObj && device.capabilitiesObj[cap];
    return !NOT_MAINS.test(`${cap.slice('measure_voltage'.length)} ${(obj && obj.title) || ''}`);
  });
}

class GridVoltage {

  /**
   * @param {object} opts
   * @param {(ts: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {object} [opts.data] Persisted state from toJSON().
   */
  constructor({ today, data }) {
    this.today = today;
    this.values = new Map(); // key (device + capability) -> { volts, ts }
    this.peak = null; // { date, volts, at }
    if (data && typeof data.date === 'string' && Number.isFinite(data.volts)) this.peak = { ...data };
  }

  /** Forget everything: the devices measuring the grid changed. */
  reset() {
    this.values.clear();
    this.peak = null;
  }

  add(key, value, ts = Date.now()) {
    if (typeof value !== 'number' || !(value >= MIN_VOLTS && value <= MAX_VOLTS)) {
      this.values.delete(key);
      return;
    }
    this.values.set(key, { volts: value, ts });
    const date = this.today(ts);
    if (this.peak && this.peak.date > date) return; // a stored value from an earlier day
    if (!this.peak || this.peak.date !== date || value > this.peak.volts) this.peak = { date, volts: value, at: ts };
  }

  /** The highest phase voltage right now, or null. */
  current(now = Date.now()) {
    const fresh = [...this.values.values()].filter((v) => now - v.ts <= MAX_AGE_MS).map((v) => v.volts);
    return fresh.length ? Math.max(...fresh) : null;
  }

  /** { current, max, maxAt } (max = today's highest), or null without any value. */
  get(now = Date.now()) {
    const current = this.current(now);
    const peak = this.peak && this.peak.date === this.today(now) ? this.peak : null;
    if (current === null && !peak) return null;
    return { current, max: peak ? peak.volts : null, maxAt: peak ? peak.at : null };  }

  toJSON() {
    return this.peak;
  }

}

module.exports = GridVoltage;
module.exports.voltageCapabilities = voltageCapabilities;
