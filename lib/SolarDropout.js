'use strict';

/**
 * Notices a solar device that suddenly stops producing in daylight, one device at a time, so a
 * second inverter that keeps producing doesn't hide it.
 *
 * "Suddenly": it produced at least PRODUCING_W no more than RECENT_MS before it dropped to about
 * zero. Evening, clouds and slowly building snow take the production down over a longer time, or
 * not all the way to zero. It must then stay there for STOPPED_FOR_MS, with the sun up all that
 * time. A short time without a value (the device unavailable) starts the time over, but the drop
 * still counts. Reports at most once a day per device.
 */

const PRODUCING_W = 500;
// Standby draw and measuring noise. Even a dark, overcast sky gives more than this.
const STOPPED_W = 20;
const RECENT_MS = 15 * 60 * 1000;
const STOPPED_FOR_MS = 15 * 60 * 1000;

class SolarDropout {

  /**
   * @param {object} opts
   * @param {(ts: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {object} [opts.data] What toJSON() gave before a restart.
   */
  constructor({ today, data }) {
    this.today = today;
    // source id -> { producing: { watts, ts }, dropped, stoppedAt, firedDate }
    this.states = new Map();
    for (const [id, firedDate] of Object.entries(data || {})) this.states.set(id, this.freshState(firedDate));
  }

  freshState(firedDate = null) {
    return {
      producing: null, dropped: false, stoppedAt: null, firedDate,
    };
  }

  /** The day each device last ran the flow, so it stays at most once a day over a restart. */
  toJSON() {
    return Object.fromEntries([...this.states]
      .filter(([, { firedDate }]) => firedDate !== null)
      .map(([id, { firedDate }]) => [id, firedDate]));
  }

  /** Forget the devices no longer followed. */
  retain(sourceIds) {
    for (const id of [...this.states.keys()]) {
      if (!sourceIds.includes(id)) this.states.delete(id);
    }
  }

  /**
   * @param {string} sourceId
   * @param {number|null} watts The device's production, null when unknown.
   * @param {boolean} sunUp High enough for the panels to produce.
   * @returns {{ powerBefore: number, minutes: number }|null} when it has stopped
   */
  update(sourceId, watts, sunUp, now = Date.now()) {
    let state = this.states.get(sourceId);
    if (!state) {
      state = this.freshState();
      this.states.set(sourceId, state);
    }
    if (!sunUp) {
      state.producing = null;
      state.dropped = false;
    }
    if (!sunUp || typeof watts !== 'number' || !Number.isFinite(watts)) {
      state.stoppedAt = null;
      return null;
    }

    const production = Math.abs(watts);
    if (production > STOPPED_W) {
      state.stoppedAt = null;
      state.dropped = false;
      if (production >= PRODUCING_W) state.producing = { watts: production, ts: now };
      return null;
    }

    if (!state.dropped) {
      if (!state.producing || now - state.producing.ts > RECENT_MS) return null;
      state.dropped = true;
    }
    if (state.stoppedAt === null) state.stoppedAt = now;
    const date = this.today(now);
    if (now - state.stoppedAt < STOPPED_FOR_MS || state.firedDate === date) return null;
    state.firedDate = date;
    return { powerBefore: state.producing.watts, minutes: Math.round((now - state.stoppedAt) / 60000) };
  }

}

module.exports = SolarDropout;
module.exports.PRODUCING_W = PRODUCING_W;
module.exports.STOPPED_W = STOPPED_W;
module.exports.STOPPED_FOR_MS = STOPPED_FOR_MS;
