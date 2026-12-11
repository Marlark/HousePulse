'use strict';

/**
 * The details view of a widget node: each source's power over the last 24 hours (see
 * lib/PowerHistory.js) and which kWh meters are read.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const PowerHistory = require('../PowerHistory');
const { MAX_SOURCES_PER_INSTANCE, MAX_SOURCE_ID_LENGTH } = require('./constants');

module.exports = {
  /** Take a source's current power into its history. On every power report and every minute. */
  recordPower(sourceId, now = Date.now()) {
    const watched = this.watchedSource(sourceId);
    if (!watched || !watched.source.power) return;
    // An old value still counts while the device is available: many devices only report when the
    // value changes, so a charger resting at 0 W is silent for hours. Unknown only when the device
    // is unavailable or has never reported.
    const power = watched.watcher.available ? this.ledger.getPower(sourceId) : null;
    this.powerHistory.update(sourceId, power ? power.value : null, now);
  },

  /** From onTick(). */
  recordPowers(now = Date.now()) {
    for (const watcher of this.watchers.values()) {
      for (const sourceId of watcher.sources.keys()) this.recordPower(sourceId, now);
    }
    this.powerHistory.prune(now);
  },

  /** Called from the widget's api.js when a node's details are open. */
  getDetails({ sourceIds } = {}, now = Date.now()) {
    if (!Array.isArray(sourceIds)) throw new Error('sourceIds must be an array');
    const ids = sourceIds
      .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= MAX_SOURCE_ID_LENGTH)
      .slice(0, MAX_SOURCES_PER_INSTANCE);

    return {
      bucketMs: PowerHistory.BUCKET_MS,
      // Where the last quarter hour of the curves ends.
      end: (Math.floor(now / PowerHistory.BUCKET_MS) + 1) * PowerHistory.BUCKET_MS,
      sources: ids.map((id) => {
        this.recordPower(id, now);
        const watched = this.watchedSource(id);
        return {
          id,
          curve: this.powerHistory.curve(id, now),
          meters: watched ? watched.source.meters : { in: null, out: null },
        };
      }),
      serverTime: now,
    };
  },
};
