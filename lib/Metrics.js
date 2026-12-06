'use strict';

/**
 * Counts how much work the app does, so the diagnostics report can show it: realtime messages to
 * the widgets, writes to Homey's storage and calls from the widgets. The counts start when the app
 * starts. A rate is the count divided by the minutes the app has run, so it is only a rough guide.
 * It is always on, and costs one addition per event.
 */

const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;
// The first minutes after a start are busy (the widgets subscribe and everything is sent once),
// so a rate worked out from them says too much.
const MIN_RATE_MINUTES = 10;

class Metrics {
  constructor({ now = Date.now() } = {}) {
    this.startedAt = now;
    this.counts = new Map();
    this.sizes = new Map(); // storage key -> bytes of the last value written
    this.writes = new Map(); // storage key -> how many times it was written
  }

  count(name, amount = 1) {
    this.counts.set(name, (this.counts.get(name) || 0) + amount);
  }

  /** The size in bytes of what is in storage under this key. */
  size(key, json) {
    this.sizes.set(key, Buffer.byteLength(json));
  }

  /** A write to storage: counted in total and per key, and the key's new size. */
  wrote(key, json) {
    this.count('storageWrites');
    this.writes.set(key, (this.writes.get(key) || 0) + 1);
    this.size(key, json);
  }

  get(name) {
    return this.counts.get(name) || 0;
  }

  /**
   * { minutes, counts: { name: { total, perMinute, perDay } }, storageBytes: { total, keys },
   *   storageWritesByKey: { key: { total, perDay } } }.
   * Rates need MIN_RATE_MINUTES of data to mean anything: before that they are null.
   */
  snapshot(now = Date.now()) {
    const minutes = (now - this.startedAt) / MINUTE_MS;
    const round = (value) => Math.round(value * 10) / 10;
    const counts = {};
    for (const [name, total] of [...this.counts.entries()].sort()) {
      counts[name] = {
        total,
        perMinute: minutes >= MIN_RATE_MINUTES ? round(total / minutes) : null,
        perDay: minutes >= MIN_RATE_MINUTES ? Math.round((total / minutes) * DAY_MINUTES) : null,
      };
    }
    const keys = Object.fromEntries([...this.sizes.entries()].sort());
    const writes = Object.fromEntries([...this.writes.entries()].sort().map(([key, total]) => [key, {
      total,
      perDay: minutes >= MIN_RATE_MINUTES ? Math.round((total / minutes) * DAY_MINUTES) : null,
    }]));
    return {
      minutes: Math.round(minutes * 10) / 10,
      counts,
      storageBytes: { total: [...this.sizes.values()].reduce((sum, bytes) => sum + bytes, 0), keys },
      storageWritesByKey: writes,
    };
  }
}

module.exports = Metrics;
