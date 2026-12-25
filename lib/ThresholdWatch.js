'use strict';

/**
 * "Value at or above a limit, for a while": decides when a flow trigger should run. One state per
 * key (per limit and duration a flow uses).
 *
 * It runs once. It is ready again after the value has dropped below `rearmBelow` (a margin under
 * the limit, so a value hovering at the limit doesn't run the flow over and over).
 *
 * That it has run is kept over a restart (toJSON), so the same limit doesn't run again while the
 * value stays high. How long the value has been high is not kept: the duration starts over.
 */
// Older than this, the app has most likely missed the value dropping below the limit meanwhile.
const MEMORY_MAX_AGE_MS = 12 * 60 * 60 * 1000;

class ThresholdWatch {

  constructor({ data, now = Date.now() } = {}) {
    this.states = new Map(); // key -> { since, fired, firedAt }
    for (const [key, { fired, firedAt }] of Object.entries(data || {})) {
      if (now - firedAt < MEMORY_MAX_AGE_MS) this.states.set(key, { since: null, fired, firedAt });
    }
  }

  /** The limits that have run: key -> { fired, firedAt }. */
  toJSON() {
    return Object.fromEntries([...this.states]
      .filter(([, { firedAt }]) => firedAt !== null)
      .map(([key, { fired, firedAt }]) => [key, { fired, firedAt }]));
  }

  /**
   * @param {string} key
   * @param {object} opts value (null = unknown), limit, rearmBelow, holdMs, minGapMs
   * @param {number} now
   * @returns {boolean} true when the flow should run now
   */
  check(key, {
    value, limit, rearmBelow = limit, holdMs = 0, minGapMs = 0,
  }, now) {
    let state = this.states.get(key);
    if (!state) {
      state = { since: null, fired: false, firedAt: null };
      this.states.set(key, state);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      state.since = null; // unknown: the duration starts over
      return false;
    }
    if (state.fired && value < rearmBelow) state.fired = false;
    if (value < limit) {
      state.since = null;
      return false;
    }
    if (state.since === null) state.since = now;
    if (state.fired || now - state.since < holdMs) return false;
    if (state.firedAt !== null && now - state.firedAt < minGapMs) return false;
    state.fired = true;
    state.firedAt = now;
    return true;
  }

  /** Drop the states of limits no flow uses any more. */
  retain(keys) {
    const wanted = new Set(keys);
    for (const key of [...this.states.keys()]) {
      if (!wanted.has(key)) this.states.delete(key);
    }
  }

}

module.exports = ThresholdWatch;
