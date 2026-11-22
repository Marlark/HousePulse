'use strict';

/**
 * A short log of what happened to the devices the widgets use: missing, back, unavailable,
 * reconnected, silent, other apps restarting. Shown in the diagnostics report, so a user can
 * see afterwards why the widget had no data. Persisted, so it survives a restart.
 */

const MAX_EVENTS = 50;

class EventLog {

  /**
   * @param {object} [opts]
   * @param {object[]} [opts.data] Persisted entries from toJSON().
   * @param {number} [opts.max]
   */
  constructor({ data, max = MAX_EVENTS } = {}) {
    this.max = max;
    this.entries = Array.isArray(data)
      ? data.filter((e) => e && typeof e.type === 'string' && typeof e.at === 'string').slice(-max)
      : [];
  }

  /**
   * Add an event. `fields` are plain values: deviceId, device (name), app, detail…
   * Returns the entry.
   */
  add(type, fields = {}, now = Date.now()) {
    const entry = { at: new Date(now).toISOString(), type, ...fields };
    this.entries.push(entry);
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    return entry;
  }

  /** Newest first. */
  list() {
    return [...this.entries].reverse();
  }

  toJSON() {
    return this.entries;
  }

}

module.exports = EventLog;
module.exports.MAX_EVENTS = MAX_EVENTS;
