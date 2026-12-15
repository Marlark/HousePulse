'use strict';

/**
 * The last 24 hours of power per source, for the details view of a widget node: the average of
 * each quarter hour, weighted by time. The last value is held between reports.
 *
 * Quarter hours, not minutes: this is saved with the rest of the state, and every write ends up
 * in Homey's flash storage.
 */

const BUCKET_MS = 15 * 60 * 1000;
const BUCKETS = 96;
// Gaps longer than this are not counted (app restart, devices silent).
const MAX_GAP_MS = 10 * 60 * 1000;
// A quarter hour with less than this counted has no figure.
const MIN_COVERED_MS = 30 * 1000;

const bucketOf = (ts) => Math.floor(ts / BUCKET_MS);

class PowerHistory {

  constructor({ data } = {}) {
    this.series = new Map(); // sourceId -> Map(bucket -> { wattMs, ms })
    this.held = new Map(); // sourceId -> { watts, ts }
    if (data && typeof data === 'object') {
      for (const [sourceId, rows] of Object.entries(data)) {
        if (!Array.isArray(rows)) continue;
        const buckets = new Map();
        for (const row of rows) {
          if (!Array.isArray(row) || !row.every(Number.isFinite) || row.length !== 3) continue;
          const [bucket, watts, seconds] = row;
          buckets.set(bucket, { wattMs: watts * seconds * 1000, ms: seconds * 1000 });
        }
        if (buckets.size) this.series.set(sourceId, buckets);
      }
    }
  }

  /** Count the held value up to now, then hold `watts` (null = unknown from now on). */
  update(sourceId, watts, now = Date.now()) {
    const held = this.held.get(sourceId);
    if (held && now > held.ts && now - held.ts <= MAX_GAP_MS) {
      let from = held.ts;
      while (from < now) {
        const bucket = bucketOf(from);
        const to = Math.min(now, (bucket + 1) * BUCKET_MS);
        this.add(sourceId, bucket, held.watts, to - from);
        from = to;
      }
    }
    if (typeof watts === 'number' && Number.isFinite(watts)) this.held.set(sourceId, { watts, ts: now });
    else this.held.delete(sourceId);
  }

  /**
   * A device that only reports when its value changes has held `watts` since `since` (the time
   * of its last report), also while HousePulse was not running. Give the quarter hours from then
   * until `now` that value where nothing was counted. Time that was counted stays as it is.
   */
  fillSince(sourceId, watts, since, now = Date.now()) {
    if (!Number.isFinite(watts) || !Number.isFinite(since)) return;
    const from = Math.max(since, now - BUCKETS * BUCKET_MS);
    for (let bucket = bucketOf(from); bucket <= bucketOf(now); bucket++) {
      const overlap = Math.min(now, (bucket + 1) * BUCKET_MS) - Math.max(from, bucket * BUCKET_MS);
      const counted = (this.series.get(sourceId) || new Map()).get(bucket);
      const missing = overlap - (counted ? counted.ms : 0);
      if (missing > 0) this.add(sourceId, bucket, watts, missing);
    }
  }

  add(sourceId, bucket, watts, ms) {
    let buckets = this.series.get(sourceId);
    if (!buckets) {
      buckets = new Map();
      this.series.set(sourceId, buckets);
    }
    const entry = buckets.get(bucket) || { wattMs: 0, ms: 0 };
    entry.wattMs += watts * ms;
    entry.ms += ms;
    buckets.set(bucket, entry);
  }

  /** BUCKETS average powers (W or null), oldest first; the last one is the current quarter hour. */
  curve(sourceId, now = Date.now()) {
    const buckets = this.series.get(sourceId);
    const first = bucketOf(now) - BUCKETS + 1;
    return Array.from({ length: BUCKETS }, (_, i) => {
      const entry = buckets && buckets.get(first + i);
      return entry && entry.ms >= MIN_COVERED_MS ? Math.round(entry.wattMs / entry.ms) : null;
    });
  }

  /** Forget everything: the source is another one now. */
  clear() {
    this.series.clear();
    this.held.clear();
  }

  /** Drop what is older than 24 hours. */
  prune(now = Date.now()) {
    const first = bucketOf(now) - BUCKETS + 1;
    for (const [sourceId, buckets] of this.series) {
      for (const bucket of buckets.keys()) {
        if (bucket < first) buckets.delete(bucket);
      }
      if (!buckets.size) this.series.delete(sourceId);
    }
  }

  toJSON() {
    const out = {};
    for (const [sourceId, buckets] of this.series) {
      out[sourceId] = [...buckets].map(([bucket, { wattMs, ms }]) => [bucket, Math.round(wattMs / ms), Math.round(ms / 1000)]);
    }
    return out;
  }

}

module.exports = PowerHistory;
module.exports.BUCKET_MS = BUCKET_MS;
module.exports.BUCKETS = BUCKETS;
