'use strict';

/**
 * Which devices the app-wide features follow (flow cards, power peaks, grid voltage, history).
 *
 * Devices are chosen per widget, but a flow card has no widget: the app follows one HousePulse Live
 * widget's grid, solar, EV and battery devices. It stays with that widget while it is in use,
 * so two dashboards with different devices don't take turns:
 *   - the same widget changing its devices is followed at once;
 *   - another widget with the same grid meter takes over when the first has been quiet 10 minutes;
 *   - any other widget takes over when the first has been quiet for a day.
 */

const { normaliseConfig } = require('./SolarSplit');

const SAME_GRID_TAKEOVER_MS = 10 * 60 * 1000;
const TAKEOVER_MS = 24 * 60 * 60 * 1000;
// The devices keep being listened to (for the flow cards and the history) without an open
// dashboard for this long after a widget last showed them.
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const gridKey = (config) => JSON.stringify(config.grid);

/**
 * The roles, plus the devices chosen for the grid voltage (`voltageDevice`) and the phase currents
 * (`currentDevice`), the home battery's capacity in kWh (`batteryCapacity`), its reserve level in %
 * (`batteryReserve`) and the main fuse in amps (`mainFuse`), if given.
 */
function withExtras(raw) {
  const config = normaliseConfig(raw, { needsSolar: false });
  if (!config) return config;
  for (const key of ['voltageDevice', 'currentDevice']) {
    if (typeof raw[key] === 'string' && raw[key]) config[key] = raw[key];
  }
  const capacity = Number(raw.batteryCapacity);
  if (Number.isFinite(capacity) && capacity > 0) config.batteryCapacity = capacity;
  const reserve = Number(raw.batteryReserve);
  if (Number.isFinite(reserve) && reserve >= 1 && reserve <= 99) config.batteryReserve = reserve;
  const fuse = Number(raw.mainFuse);
  if (Number.isFinite(fuse) && fuse >= 1 && fuse <= 1000) config.mainFuse = fuse;
  return config;
}

class HomeSetup {

  constructor({ data, now = Date.now() } = {}) {
    this.current = null; // { config, instanceId, seenAt, usedAt? }
    // The meters last followed, kept when there is no setup for a while.
    this.meterKey = null;
    this.voltageKey = null;
    this.currentKey = null;
    // Widgets get the chance to report again after a restart before one counts as quiet.
    this.loadedAt = null;
    this.fuses = new Map(); // widget instanceId -> { grid, fuse, seenAt }
    // Saved, so a lower fuse still counts after a restart, before its widget is shown again.
    for (const entry of Array.isArray(data && data.fuses) ? data.fuses : []) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string' && entry[2] > 0) {
        this.fuses.set(entry[0], { grid: entry[1], fuse: entry[2], seenAt: Number(entry[3]) || 0 });
      }
    }
    if (data && typeof data === 'object') {
      if (typeof data.meterKey === 'string') this.meterKey = data.meterKey;
      if (typeof data.voltageKey === 'string') this.voltageKey = data.voltageKey;
      if (typeof data.currentKey === 'string') this.currentKey = data.currentKey;
      const config = withExtras(data.config);
      if (config && typeof data.instanceId === 'string') {
        this.current = { config, instanceId: data.instanceId, seenAt: Number(data.seenAt) || 0 };
        if (Number(data.usedAt) > 0) this.current.usedAt = Number(data.usedAt);
        this.loadedAt = now;
      }
    }
  }

  /** The followed devices ({ grid, solar, ev, battery, invert }), or null. */
  get config() {
    return this.current ? this.current.config : null;
  }

  /**
   * The main fuse (A), or null. Widgets showing the followed devices may be set differently:
   * the lowest of those seen the last day counts, so no widget can promise too much room.
   */
  mainFuse(now = Date.now()) {
    const { config } = this;
    if (!config) return null;
    const grid = gridKey(config);
    const others = [...this.fuses.values()]
      .filter((entry) => entry.grid === grid && now - entry.seenAt <= TAKEOVER_MS)
      .map((entry) => entry.fuse);
    const all = [config.mainFuse, ...others].filter(Boolean);
    return all.length ? Math.min(...all) : null;
  }

  /** A widget reports its devices. Needs a grid meter. */
  offer(rawConfig, instanceId, now = Date.now()) {
    const config = withExtras(rawConfig);
    const { current } = this;
    const owner = current && current.instanceId === instanceId;
    if (config && config.mainFuse) this.fuses.set(instanceId, { grid: gridKey(config), fuse: config.mainFuse, seenAt: now });
    else this.fuses.delete(instanceId);
    // mainFuse() no longer counts these, and a removed widget never reports again.
    for (const [id, { seenAt }] of this.fuses) {
      if (now - seenAt > TAKEOVER_MS) this.fuses.delete(id);
    }
    if (!config) {
      if (owner) this.current = null; // the followed widget no longer has a grid meter
      return;
    }
    if (!current || owner) {
      this.current = { config, instanceId, seenAt: now };
    } else if (same(current.config, config)) {
      current.seenAt = now;
    } else {
      const quiet = now - Math.max(current.seenAt, this.loadedAt || 0);
      const sameGrid = same(current.config.grid, config.grid);
      if (quiet > (sameGrid ? SAME_GRID_TAKEOVER_MS : TAKEOVER_MS)) this.current = { config, instanceId, seenAt: now };
    }
    this.rememberMeters();
  }

  rememberMeters() {
    const { config } = this;
    if (!config) return;
    this.meterKey = JSON.stringify(config.grid);
    this.voltageKey = config.voltageDevice || '';
    // The currents come from either device, so a change of either means other meters.
    this.currentKey = JSON.stringify([config.currentDevice || '', config.voltageDevice || '']);
  }

  /**
   * A widget without its own devices showed the followed ones: they are still wanted. Kept apart
   * from seenAt, which decides which HousePulse Live widget is followed.
   */
  use(now = Date.now()) {
    // Hour precision: the widgets ask every few seconds, and each change is a storage write.
    if (this.current) this.current.usedAt = Math.floor(now / HOUR_MS) * HOUR_MS;
  }

  /** Forget a setup no widget has shown for a long time. */
  expire(now = Date.now()) {
    if (this.current && now - Math.max(this.current.seenAt, this.current.usedAt || 0) > RETENTION_MS) this.current = null;
  }

  sourceIds() {
    const { config } = this;
    if (!config) return [];
    return [...new Set([...config.grid, ...config.solar, ...(config.other || []), ...config.ev, ...config.battery])];
  }

  uses(sourceId) {
    return this.sourceIds().includes(sourceId);
  }

  toJSON() {
    if (this.meterKey === null) return null;
    const meters = { meterKey: this.meterKey, voltageKey: this.voltageKey, currentKey: this.currentKey };
    // Hour precision for seenAt, like below.
    if (this.fuses.size) {
      meters.fuses = [...this.fuses].map(([id, { grid, fuse, seenAt }]) => [id, grid, fuse, Math.floor(seenAt / HOUR_MS) * HOUR_MS]);
    }
    if (!this.current) return meters;
    // Hour precision for seenAt: plenty for the retention, and fewer storage writes.
    return { ...meters, ...this.current, seenAt: Math.floor(this.current.seenAt / HOUR_MS) * HOUR_MS };
  }

}

module.exports = HomeSetup;
module.exports.SAME_GRID_TAKEOVER_MS = SAME_GRID_TAKEOVER_MS;
module.exports.TAKEOVER_MS = TAKEOVER_MS;
module.exports.RETENTION_MS = RETENTION_MS;
