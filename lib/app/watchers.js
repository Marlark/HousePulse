'use strict';

/**
 * Listening to the devices the widgets show: one watcher per device, the capabilities each source
 * needs, live values (throttled) and availability pushed to the widgets.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const AppDependencies = require('../AppDependencies');
const DeviceHealth = require('../DeviceHealth');
const {
  EVENTS, SOURCE_RETENTION_MS, REALTIME_MIN_INTERVAL_MS, DEBUG_ENABLED, INSTANCE_TTL_MS,
} = require('./constants');

module.exports = {
  /**
   * Whether a HousePulse Live widget listens: one has subscribed within INSTANCE_TTL_MS. An open
   * dashboard subscribes every minute, and a hidden one stops (and subscribes again at once when
   * it is shown).
   */
  hasListeners(now = Date.now()) {
    if (now < this.listenAfterStartUntil) return true;
    for (const entry of this.widgetInstances.values()) {
      if (now - entry.lastSeen <= INSTANCE_TTL_MS) return true;
    }
    return false;
  },

  /**
   * Send a realtime message to the widgets, counted under `counter`. With no widget listening it
   * is not sent: a widget gets the whole state when it subscribes, so nothing is lost.
   */
  /**
   * Forget what was last sent, so the next change is sent even when it lies within the usual
   * step of the value sent before the widgets stopped listening.
   */
  resetRealtimeBaselines() {
    this.lastEmittedSplit.clear();
    this.lastVoltageShown = null;
    this.lastCurrentShown = null;
    for (const watcher of this.watchers.values()) watcher.lastEmittedToday.clear();
  },

  sendRealtime(counter, event, payload) {
    if (!this.hasListeners()) {
      this.metrics.count('realtimeSkipped');
      return;
    }
    this.metrics.count(counter);
    this.homey.api.realtime(event, payload);
  },

  async restoreSources() {
    const cutoff = Date.now() - SOURCE_RETENTION_MS;
    const ids = Object.entries(this.tracked).filter(([, ts]) => ts >= cutoff).map(([id]) => id);
    this.debug(`Restoring ${ids.length} source(s)`);
    await Promise.all(ids.map((id) => this.ensureSource(id)));
  },

  /** Make sure a source's device is watched and the capabilities it needs are listened to. */
  async ensureSource(sourceId) {
    const { deviceId, capabilityId } = EnergyRoles.parseSourceId(sourceId);
    await this.ensureWatcher(deviceId);

    const watcher = this.watchers.get(deviceId);
    if (!watcher || !watcher.device) return;
    const existing = watcher.sources.get(sourceId);
    // A source that found nothing to read (its app had not set up the capabilities yet) is
    // resolved again, instead of staying empty until HousePulse restarts.
    if (existing && (existing.power || existing.soc)) return;

    const { device } = watcher;
    const { power, soc } = EnergyRoles.resolveSource(device, capabilityId);
    const meters = EnergyRoles.pickMeters(device, power);
    watcher.sources.set(sourceId, { power, soc, meters });
    if (existing && (power || soc)) {
      this.logEvent('source_resolved', watcher, { source: sourceId, detail: [power, soc].filter(Boolean).join(', ') });
    }

    // Seed today's ledger with the current readings.
    const values = device.capabilitiesObj || {};
    this.ledger.configure(sourceId, meters);
    // Stored values can be hours old: pass when they were measured, so the next report's
    // increase is judged over the right time span.
    const now = Date.now();
    for (const meter of [meters.in, meters.out]) {
      if (!meter || !values[meter]) continue;
      const measured = values[meter].lastUpdated ? new Date(values[meter].lastUpdated).getTime() : NaN;
      this.ledger.onMeter(sourceId, meter, values[meter].value, now, Number.isFinite(measured) ? Math.min(measured, now) : now);
    }
    // The stored power gets the time it was measured, like the meters; and an unavailable device's
    // value is not taken at all, because it may be what it said hours before it went away.
    if (watcher.available) this.seedPower(sourceId, power, values, now, { fillHistory: true });
    // What the listener starts from, to notice later if it misses updates.
    for (const cap of [power, soc, meters.in, meters.out]) {
      // `seeded`: `at` is when we read the stored value, not when the device reported it.
      if (cap && values[cap] && !watcher.received.has(cap)) {
        watcher.received.set(cap, { value: values[cap].value, at: now, seeded: true });
      }
    }
    const health = this.health.get(deviceId);
    if (health && health.missingSince) {
      this.logEvent('device_back', watcher, { detail: `missing for ${Math.round((now - health.missingSince) / 60000)} min` });
      health.missingSince = null;
    }

    for (const cap of [power, soc, meters.in, meters.out]) {
      if (cap) this.ensureCapability(watcher, cap);
    }

    this.debug(`Source ${sourceId} (${watcher.name}): power=${power || '-'} soc=${soc || '-'}`
      + ` kWh in=${meters.in || (power ? 'integrated' : '-')} out=${meters.out || (power ? 'integrated' : '-')}`);
  },

  ensureWatcher(deviceId) {
    const existing = this.watchers.get(deviceId);
    if (existing) return existing.ready;

    const watcher = {
      deviceId,
      device: null,
      name: null,
      available: true,
      capabilityInstances: new Map(),
      sources: new Map(), // sourceId -> { power, soc, meters }
      lastEmittedToday: new Map(), // sourceId -> { in, out }
      throttle: new Map(), // capabilityId -> { lastSent, timer, pending } (see emitValue)
      received: new Map(), // capabilityId -> { value, at }: what the listener got last
      appId: null,
      capabilityList: [],
      handlers: null,
      ready: null,
    };
    this.watchers.set(deviceId, watcher);

    watcher.ready = this.attachWatcher(watcher).catch((err) => {
      // A device that is already known to be missing is tried again every few minutes for days:
      // only the first failure is an error, or the list of recent errors fills with the same line.
      const known = Boolean(this.healthOf(deviceId).missingSince);
      (known ? this.debug : this.error).call(this, `Could not watch device ${deviceId}:`, err.message);
      this.markMissing(deviceId, null, err.message);
      // Drop the watcher so the next subscribe retries; the snapshot reports it as missing.
      if (this.watchers.get(deviceId) === watcher) this.watchers.delete(deviceId);
    });
    return watcher.ready;
  },

  async attachWatcher(watcher) {
    const api = await this.getApi();
    const device = await api.devices.getDevice({ id: watcher.deviceId });

    watcher.device = device;
    watcher.name = device.name;
    watcher.available = device.available !== false;
    watcher.appId = AppDependencies.appIdFromDriver(device.driverId || device.driverUri);
    watcher.capabilityList = [...(device.capabilities || [])];

    // Device-level changes: availability, rename, deletion.
    watcher.handlers = {
      update: (props) => this.onDeviceUpdate(watcher, props),
      delete: () => this.onDeviceDeleted(watcher),
    };
    device.on('update', watcher.handlers.update);
    device.on('delete', watcher.handlers.delete);
    await device.connect();
  },

  ensureCapability(watcher, capabilityId) {
    if (watcher.capabilityInstances.has(capabilityId)) return;
    if (!(watcher.device.capabilities || []).includes(capabilityId)) return;

    watcher.capabilityInstances.set(capabilityId, watcher.device.makeCapabilityInstance(
      capabilityId,
      (value, instance) => this.onCapabilityValue(watcher, capabilityId, value, instance),
    ));
  },

  /** Take a device's stored power into the ledger, with the time it was measured. */
  seedPower(sourceId, power, values, now = Date.now(), { fillHistory = false } = {}) {
    if (!power || !values[power]) return;
    const measured = values[power].lastUpdated ? new Date(values[power].lastUpdated).getTime() : NaN;
    this.ledger.onPower(sourceId, values[power].value, now, Number.isFinite(measured) ? measured : now);
    // The value has held since the device reported it, also while HousePulse was not running
    // (after a restart): the 24 hour curve shows that stretch instead of a gap. Not when the
    // device comes back from unavailable: nothing is known about the time it was away.
    if (fillHistory && Number.isFinite(measured) && typeof values[power].value === 'number') {
      this.powerHistory.fillSince(sourceId, values[power].value, Math.min(measured, now), now);
    }
  },

  /**
   * The device is back. Many devices only report when a value changes, so nothing may come for
   * hours: take the value they hold now, unless a report already gave one (onCapabilityValue
   * stores it before it calls setAvailable).
   */
  reseedHeldPower(watcher, device) {
    const values = (device && device.capabilitiesObj) || {};
    const now = Date.now();
    for (const [sourceId, { power }] of watcher.sources) {
      if (this.ledger.getPower(sourceId) === null) this.seedPower(sourceId, power, values, now);
    }
  },

  /** The held power of every source of a watcher is unknown from now on (see EnergyLedger.clearPower). */
  clearHeldPower(watcher) {
    const now = Date.now();
    for (const sourceId of watcher.sources.keys()) this.ledger.clearPower(sourceId, now);
  },

  async destroyWatcher(deviceId) {
    const watcher = this.watchers.get(deviceId);
    if (!watcher) return;

    this.watchers.delete(deviceId);
    // Nothing reports for these sources any more: stop adding up their last power.
    this.clearHeldPower(watcher);
    await watcher.ready;

    for (const instance of watcher.capabilityInstances.values()) {
      try {
        instance.destroy();
      } catch (err) {
        this.error(`Error destroying capability listener for ${deviceId}:`, err.message);
      }
    }
    watcher.capabilityInstances.clear();

    for (const state of watcher.throttle.values()) {
      if (state.timer) this.homey.clearTimeout(state.timer);
    }
    watcher.throttle.clear();

    if (watcher.device && watcher.handlers) {
      watcher.device.off('update', watcher.handlers.update);
      watcher.device.off('delete', watcher.handlers.delete);
      watcher.device.disconnect().catch(() => {});
    }
    this.debug(`Stopped watching ${watcher.name || deviceId}`);
  },

  /**
   * Stop tracking a source; stop watching its device when no sources are left.
   * keepToday keeps today's ledger entry, so a source re-added the same day continues its
   * total (e.g. when another, currently closed, dashboard also shows it). saveState() drops
   * such untracked entries once the day is over.
   */
  async forgetSource(sourceId, { keepToday = false } = {}) {
    delete this.tracked[sourceId];
    if (!keepToday) this.ledger.remove(sourceId);
    else this.ledger.clearPower(sourceId); // kept for today's total, but it no longer counts on

    const { deviceId } = EnergyRoles.parseSourceId(sourceId);
    const watcher = this.watchers.get(deviceId);
    if (!watcher) return;
    watcher.sources.delete(sourceId);
    watcher.lastEmittedToday.delete(sourceId);
    if (watcher.sources.size === 0) await this.destroyWatcher(deviceId);
  },

  /**
   * A value from a device. An error is logged here: thrown, it would end up in homey-api's event
   * emitter, and it would skip the steps after it (the split, the flows, the widgets).
   */
  onCapabilityValue(watcher, capabilityId, value, instance) {
    try {
      this.handleCapabilityValue(watcher, capabilityId, value, instance);
    } catch (err) {
      this.error(`Error handling ${capabilityId} of ${watcher.name || watcher.deviceId}:`, err.message);
    }
  },

  handleCapabilityValue(watcher, capabilityId, value, instance) {
    const now = Date.now();
    watcher.received.set(capabilityId, { value, at: now });
    let isLive = false;
    const meterSources = [];

    for (const [sourceId, source] of watcher.sources) {
      if (source.power === capabilityId) {
        this.ledger.onPower(sourceId, value, now);
        isLive = true;
      }
      if (source.soc === capabilityId) isLive = true;
      if (source.meters.in === capabilityId || source.meters.out === capabilityId) {
        this.ledger.onMeter(sourceId, capabilityId, value, now);
        meterSources.push(sourceId);
      }
    }

    // A report means the device is alive again, even if no 'update' event arrived.
    if (!watcher.available) this.setAvailable(watcher, true);

    for (const [sourceId, source] of watcher.sources) {
      if (source.power === capabilityId) this.recordPower(sourceId, now);
    }

    this.onVoltage(watcher.deviceId, capabilityId, value, now);
    this.onCurrent(watcher.deviceId, capabilityId, value, now);

    for (const sourceId of meterSources) this.emitToday(watcher, sourceId);
    if (!isLive) return;
    if (this.split.entries.size) this.updateSplit(now);
    this.updateHome(now);

    this.debug(`Update ${watcher.name} ${capabilityId} = ${value}`);
    this.emitValue(watcher, capabilityId, value, instance && instance.lastChanged ? instance.lastChanged.getTime() : now);
  },

  /**
   * Push a live value to the widgets at most once per REALTIME_MIN_INTERVAL_MS per device and
   * capability. Meters that report every second would otherwise send 60 messages a minute to
   * every widget. Values in between are coalesced: the latest one is sent when the interval
   * ends, so the widget always ends up with the newest value. (Today's kWh still use every report.)
   */
  emitValue(watcher, capabilityId, value, ts) {
    const payload = { deviceId: watcher.deviceId, capability: capabilityId, value, ts };
    let state = watcher.throttle.get(capabilityId);
    if (!state) {
      state = { lastSent: 0, timer: null, pending: null };
      watcher.throttle.set(capabilityId, state);
    }

    const wait = state.lastSent + REALTIME_MIN_INTERVAL_MS - Date.now();
    if (wait <= 0 && !state.timer) {
      state.lastSent = Date.now();
      this.sendValue(payload);
      return;
    }

    state.pending = payload;
    if (state.timer) return;
    state.timer = this.homey.setTimeout(() => {
      state.timer = null;
      const pending = state.pending;
      state.pending = null;
      if (!pending || this.watchers.get(watcher.deviceId) !== watcher) return; // watcher was stopped
      state.lastSent = Date.now();
      this.sendValue(pending);
    }, Math.max(0, wait));
  },

  sendValue(payload) {
    if (DEBUG_ENABLED) this.debugStats.realtimeEvents++;
    this.sendRealtime('realtimeValues', EVENTS.value, payload);
  },

  onDeviceUpdate(watcher, props) {
    if (!props) return;
    if (typeof props.name === 'string') watcher.name = props.name;
    if ('available' in props) this.setAvailable(watcher, props.available !== false);
    // The device's app added or removed capabilities (e.g. after it restarted): listen again.
    if (Array.isArray(props.capabilities) && DeviceHealth.capabilitiesChanged(watcher.capabilityList, props.capabilities)) {
      this.reconnectDevice(watcher.deviceId, 'capabilities changed', { force: true })
        .catch((err) => this.error('Reconnect failed:', err.message));
    }
  },

  /** `device`: a fresh copy of the device when the caller has one (the health check). */
  setAvailable(watcher, available, device = watcher.device) {
    if (watcher.available === available) return;
    watcher.available = available;
    if (!available) this.clearHeldPower(watcher); // the flows skip it too; the totals must agree
    else this.reseedHeldPower(watcher, device);
    this.debug(`${watcher.name} is now ${available ? 'available' : 'UNAVAILABLE'}`);
    this.logEvent(available ? 'device_available' : 'device_unavailable', watcher);
    this.emitStatus(watcher.deviceId, { available, missing: false });
    this.updateFreeCurrent(); // a meter that went away takes its room with it
  },

  /**
   * The device disappeared. Apps sometimes remove and re-add their devices (or lose them until
   * they restart), so the source is not forgotten: it stays tracked with today's totals, shows
   * as missing, and checkHealth() looks for it again. A device that never comes back is
   * forgotten after the usual 7 days without a widget showing it.
   */
  onDeviceDeleted(watcher) {
    this.debug(`${watcher.name} was DELETED`);
    this.markMissing(watcher.deviceId, watcher, 'deleted');
    this.destroyWatcher(watcher.deviceId).catch((err) => this.error('Error removing deleted device:', err.message));
  },

  emitStatus(deviceId, status) {
    if (DEBUG_ENABLED) this.debugStats.statusEvents++;
    this.sendRealtime('realtimeStatus', EVENTS.status, { deviceId, ...status });
  },

  getSourceSnapshot(sourceId) {
    const { deviceId } = EnergyRoles.parseSourceId(sourceId);
    const watcher = this.watchers.get(deviceId);
    const source = watcher && watcher.sources.get(sourceId);
    if (!watcher || !watcher.device || !source || (!source.power && !source.soc)) {
      return { id: sourceId, deviceId, missing: true };
    }

    const read = (cap) => {
      if (!cap) return null;
      const obj = watcher.device.capabilitiesObj && watcher.device.capabilitiesObj[cap];
      const ts = obj && obj.lastUpdated ? new Date(obj.lastUpdated).getTime() : null;
      return { capability: cap, value: obj ? obj.value : null, ts: Number.isFinite(ts) ? ts : null };
    };

    return {
      id: sourceId,
      deviceId,
      name: watcher.name,
      available: watcher.available,
      power: read(source.power),
      soc: read(source.soc),
      today: source.power ? this.ledger.get(sourceId) : null,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Periodic work                                                       */
  /* ------------------------------------------------------------------ */,
};
