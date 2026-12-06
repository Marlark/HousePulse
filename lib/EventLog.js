'use strict';

/**
 * A short log of what happened to the devices the widgets use: missing, back, unavailable,
 * reconnected, silent, other apps restarting. Shown in the diagnostics report, so a user can
 * see afterwards why the widget had no data. Persisted, so it survives a restart.
 */

const MAX_EVENTS = 50;

const FLAP_TYPES = new Set(['device_available', 'device_unavailable']);
const FLAPPING_TYPE = 'device_flapping';
const FLAP_MIN_CHANGES = 4;
const FLAP_WINDOW_MS = 60 * 60 * 1000;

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
  add(type, rawFields = {}, now = Date.now()) {
    // A field without a value (a device without a name) must not erase what an earlier change knew.
    const fields = Object.fromEntries(Object.entries(rawFields).filter(([, value]) => value !== undefined));
    if (FLAP_TYPES.has(type) && fields.deviceId) {
      const merged = this.mergeFlapping(type, fields, now);
      if (merged) return merged;
    }
    const entry = { at: new Date(now).toISOString(), type, ...fields };
    this.entries.push(entry);
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    return entry;
  }

  /**
   * A device that keeps going unavailable and available again would fill the whole log. From
   * FLAP_MIN_CHANGES changes within FLAP_WINDOW_MS of each other they become one "flapping" entry
   * with a count, which stays the newest while it goes on. Returns the entry, or null when this
   * change is an ordinary one.
   */
  mergeFlapping(type, fields, now) {
    const own = (entry) => entry.deviceId === fields.deviceId
      && (FLAP_TYPES.has(entry.type) || entry.type === FLAPPING_TYPE);
    const stamp = new Date(now).toISOString();
    const state = type === 'device_available' ? 'available' : 'unavailable';

    // The changes of this device, newest first, as long as each follows the one before closely.
    const chain = [];
    let later = now;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (!own(entry)) continue;
      if (later - Date.parse(entry.at) > FLAP_WINDOW_MS) break;
      chain.push(entry);
      later = Date.parse(entry.at);
    }
    if (!chain.length) return null;

    const [latest] = chain;
    if (latest.type === FLAPPING_TYPE) {
      this.entries.splice(this.entries.indexOf(latest), 1);
      const count = (latest.count || 0) + 1;
      // The name and app come from the latest change, so a renamed device shows its new name.
      const entry = {
        ...latest, ...fields, at: stamp, since: latest.since || latest.at, count, state, detail: `${count} changes`,
      };
      this.entries.push(entry);
      return entry;
    }
    if (chain.length + 1 < FLAP_MIN_CHANGES) return null;

    for (const old of chain) this.entries.splice(this.entries.indexOf(old), 1);
    const count = chain.length + 1;
    const since = chain[chain.length - 1].at; // the first change of this run
    const entry = {
      at: stamp, type: FLAPPING_TYPE, ...fields, since, count, state, detail: `${count} changes`,
    };
    this.entries.push(entry);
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
