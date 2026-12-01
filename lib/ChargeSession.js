'use strict';

/**
 * One EV charging session, from the charger's power: how long it charged, how much energy, and
 * how much of that was solar. Counted moment by moment with its own totals, so a session that
 * runs over midnight (when today's totals start over) stays whole.
 *
 * A session starts when the charger draws at least CHARGING_MIN_W and ends when it has stayed
 * below that for END_AFTER_MS (chargers pause and ramp). When the charger's power is unknown, it
 * ends only after UNKNOWN_END_AFTER_MS.
 */

// Above a charger's standby draw, well below the slowest charging (about 1.4 kW).
const CHARGING_MIN_W = 300;
const END_AFTER_MS = 15 * 60 * 1000;
const UNKNOWN_END_AFTER_MS = 60 * 60 * 1000;
// Still charging when values come back within this (app restarted): the same session.
const RESUME_WITHIN_MS = 3 * 60 * 60 * 1000;
// Shorter than this is a plug-in test or preheating, not a charge worth a message.
const MIN_SESSION_KWH = 0.5;
// Gaps longer than this are not counted (app restart, devices silent).
const MAX_INTEGRATION_GAP_MS = 10 * 60 * 1000;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

class ChargeSession {

  constructor({ data } = {}) {
    this.session = null; // { key, startedAt, lastChargingAt, kwh, solarKwh }
    this.held = null; // { watts, share, ts }: what is counted up to the next update
    if (data && typeof data === 'object' && typeof data.key === 'string'
      && [data.startedAt, data.lastChargingAt, data.kwh, data.solarKwh].every(isNumber)) {
      const {
        key, startedAt, lastChargingAt, kwh, solarKwh,
      } = data;
      this.session = {
        key, startedAt, lastChargingAt, kwh, solarKwh,
      };
    }
  }

  reset() {
    this.session = null;
    this.held = null;
  }

  /**
   * @param {object} sample
   * @param {string} sample.key The chargers followed; another set starts over.
   * @param {number|null} sample.watts The chargers' power, or null when unknown.
   * @param {number|null} sample.solarShare Solar part (0–1) of what flows into the house right now;
   *   null keeps the last known one.
   * @returns {object|null} A session that just ended: { kwh, solarKwh, durationMs, startedAt, endedAt }.
   */
  update({ key, watts, solarShare }, now = Date.now()) {
    if (this.session && this.session.key !== key) this.reset();

    const { held } = this;
    if (this.session && held && held.watts >= CHARGING_MIN_W) {
      const dt = now - held.ts;
      if (dt > 0 && dt <= MAX_INTEGRATION_GAP_MS) {
        const kwh = (held.watts * dt) / 3.6e9; // W·ms → kWh
        this.session.kwh += kwh;
        this.session.solarKwh += kwh * held.share;
        this.session.lastChargingAt = now;
      }
    }

    const known = isNumber(watts);
    const share = isNumber(solarShare) ? Math.max(0, Math.min(1, solarShare)) : (held ? held.share : 0);
    this.held = known ? { watts, share, ts: now } : null;

    let ended = null;
    if (this.session) {
      const quiet = now - this.session.lastChargingAt;
      const idle = known && watts < CHARGING_MIN_W;
      const resumed = known && !idle && quiet <= RESUME_WITHIN_MS;
      if ((idle && quiet >= END_AFTER_MS) || (quiet > UNKNOWN_END_AFTER_MS && !resumed)) ended = this.finish();
    }

    if (known && watts >= CHARGING_MIN_W) {
      if (!this.session) {
        this.session = {
          key, startedAt: now, lastChargingAt: now, kwh: 0, solarKwh: 0,
        };
      }
      this.session.lastChargingAt = now;
    }
    return ended;
  }

  finish() {
    const {
      kwh, solarKwh, startedAt, lastChargingAt,
    } = this.session;
    this.session = null;
    if (kwh < MIN_SESSION_KWH) return null;
    return {
      kwh, solarKwh, durationMs: lastChargingAt - startedAt, startedAt, endedAt: lastChargingAt,
    };
  }

  toJSON() {
    return this.session ? { ...this.session } : null;
  }

}

module.exports = ChargeSession;
module.exports.CHARGING_MIN_W = CHARGING_MIN_W;
module.exports.END_AFTER_MS = END_AFTER_MS;
module.exports.UNKNOWN_END_AFTER_MS = UNKNOWN_END_AFTER_MS;
module.exports.MIN_SESSION_KWH = MIN_SESSION_KWH;
