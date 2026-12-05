'use strict';

/**
 * Pure checks behind the device watchdog (see checkHealth in lib/app/watchdog.js). A device the
 * widget uses can stop delivering data in a few ways:
 *
 *   - its app stops, crashes or restarts, and its devices come back later;
 *   - its app loses contact with the hardware: the device stays "available" but its values
 *     stop being updated ("silent");
 *   - HousePulse's own listener stops receiving updates, while Homey has newer values ("missed").
 *
 * A fresh copy of the device from Homey tells these apart.
 */

/** Time (ms) of the most recent update of any capability of a device, or null. */
function lastActivity(device) {
  let latest = null;
  for (const obj of Object.values((device && device.capabilitiesObj) || {})) {
    const ts = obj && obj.lastUpdated ? new Date(obj.lastUpdated).getTime() : NaN;
    if (Number.isFinite(ts) && (latest === null || ts > latest)) latest = ts;
  }
  return latest;
}

/**
 * Capabilities whose value in a fresh copy of the device differs from what our listener last
 * received, while Homey updated it more than `graceMs` ago (so the event had time to arrive).
 * @param {object} device Fresh device from Homey.
 * @param {string[]} capabilities The capabilities we listen to.
 * @param {Map<string, {value: *, at: number}>} received What the listener got last, per capability.
 * @param {number} now
 * @param {number} graceMs
 */
function missedUpdates(device, capabilities, received, now, graceMs) {
  const missed = [];
  for (const cap of capabilities) {
    const obj = device && device.capabilitiesObj && device.capabilitiesObj[cap];
    if (!obj) continue;
    const updated = obj.lastUpdated ? new Date(obj.lastUpdated).getTime() : NaN;
    if (!Number.isFinite(updated) || now - updated < graceMs) continue;
    const last = received.get(cap);
    if (last && last.at >= updated) continue; // we saw this update (or a later one)
    if (last && last.value === obj.value) continue; // same value: nothing to miss
    if (!last) continue; // nothing received yet: can't tell
    missed.push(cap);
  }
  return missed;
}

/**
 * Whether a device counts as silent: no capability updated for `silentMs`.
 *
 * Many apps write a value only when it changes, so a battery or inverter at rest (0 W, the same
 * charge level) is quiet for hours without being broken. With `powerCapabilities` and `idleWatts`
 * a device whose power values are all below `idleWatts` (at rest) gets the longer `idleSilentMs`
 * instead. A missing (null) power value does not count as rest.
 */
function isSilent(device, now, silentMs, {
  powerCapabilities = null, idleWatts = 0, idleSilentMs = silentMs,
} = {}) {
  const latest = lastActivity(device);
  if (latest === null || now - latest <= silentMs) return false;
  if (!powerCapabilities || !powerCapabilities.length) return true;
  const values = powerCapabilities.map((cap) => {
    const obj = device && device.capabilitiesObj && device.capabilitiesObj[cap];
    return obj ? obj.value : null;
  });
  const atRest = values.every((value) => typeof value === 'number' && Math.abs(value) < idleWatts);
  return !atRest || now - latest > idleSilentMs;
}

/** The capabilities a set of sources needs ({ power, soc, meters: { in, out } } each). */
function neededCapabilities(sources) {
  const caps = new Set();
  for (const s of sources) {
    for (const cap of [s.power, s.soc, s.meters && s.meters.in, s.meters && s.meters.out]) {
      if (cap) caps.add(cap);
    }
  }
  return [...caps];
}

/** Whether two capability lists differ (order ignored). */
function capabilitiesChanged(before, after) {
  const a = new Set(before || []);
  const b = new Set(after || []);
  if (a.size !== b.size) return true;
  for (const cap of a) if (!b.has(cap)) return true;
  return false;
}

module.exports = {
  lastActivity, missedUpdates, isSilent, neededCapabilities, capabilitiesChanged,
};
