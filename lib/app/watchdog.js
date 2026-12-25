'use strict';

/**
 * Self-repair and watchdog: devices that disappear and come back, other apps restarting, listeners
 * that stop working and devices that go silent (flow cards), with the event log.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const AppDependencies = require('../AppDependencies');
const DeviceHealth = require('../DeviceHealth');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const {
  HEALTH_CHECK_MS, SILENT_MS, IDLE_SILENT_MS, MISSED_GRACE_MS, MISSING_RETRY_MS, RECONNECT_MIN_INTERVAL_MS,
  FLOW_SILENT, FLOW_BACK, RECENT_EVENTS,
} = require('./constants');

/** The API's answer for a device that does not exist (homey-api: APIErrorNotFound, status 404). */
// Failed health checks in a row, with an error that does not say "not found", before a device counts as gone.
const FAILED_CHECKS_MISSING = 3;
const isNotFound = (err) => Boolean(err) && (err.statusCode === 404 || /not found/i.test(String(err.message)));

module.exports = {
  markMissing(deviceId, watcher, detail) {
    const health = this.healthOf(deviceId);
    if (!health.missingSince) {
      health.missingSince = Date.now();
      health.lastRetry = Date.now();
      this.logEvent('device_missing', watcher || { deviceId, name: health.name }, { detail });
    }
    this.emitStatus(deviceId, { available: false, missing: true });
    this.updateFreeCurrent();
  },

  /** The devices the "stopped reporting" flow has run for: deviceId -> last update time. */
  silences() {
    const followed = new Set(Object.keys(this.tracked).map((id) => EnergyRoles.parseSourceId(id).deviceId));
    return Object.fromEntries([...this.health]
      .filter(([deviceId, health]) => health.notified && followed.has(deviceId))
      .map(([deviceId, health]) => [deviceId, health.silentSince]));
  },

  /** After a restart: don't run that flow again, but do run "reports again" when it does. */
  restoreSilences(silent) {
    for (const [deviceId, silentSince] of Object.entries(silent || {})) {
      Object.assign(this.healthOf(deviceId), { silentSince, notified: true });
    }
  },

  healthOf(deviceId) {
    if (!this.health.has(deviceId)) {
      this.health.set(deviceId, {
        silentSince: null, // last update time of a silent device
        notified: false, // the "stopped reporting" flow ran for this silence
        reconnectedAt: 0,
        strikes: 0, // health checks in a row that found missed updates
        missingSince: null,
        lastRetry: 0,
        name: null,
      });
    }
    return this.health.get(deviceId);
  },

  /**
   * The latest events for the settings page, newest first. The page is the user's own, so names
   * are shown. App events carry the app's name when Homey can tell it.
   */
  async getRecentEvents() {
    const events = this.eventLog.list().slice(0, RECENT_EVENTS);
    let apps = new Map();
    if (events.some((e) => e.app && !e.device)) {
      try {
        apps = AppDependencies.indexApps(await (await this.getApi()).apps.getApps());
      } catch (err) {
        this.debug('App names not available:', err.message);
      }
    }
    return {
      timeZone: this.homey.clock.getTimezone(),
      events: events.map(({
        at, type, device, app, detail, count, state, since,
      }) => ({
        at,
        type,
        name: device || (apps.get(app) && apps.get(app).name) || app || null,
        detail: detail || null,
        // A device that keeps switching: how many changes, since when and what it is now.
        ...(type === 'device_flapping' ? { count, state, since } : {}),
      })),
    };
  },

  logEvent(type, watcher, fields = {}) {
    const name = watcher ? watcher.name : null;
    if (watcher && watcher.deviceId && name) this.healthOf(watcher.deviceId).name = name;
    const entry = this.eventLog.add(type, {
      deviceId: watcher ? watcher.deviceId : undefined,
      device: name || undefined,
      app: watcher && watcher.appId ? watcher.appId : undefined,
      ...fields,
    });
    this.debug(`Event: ${type}`, entry);
  },

  /**
   * Stop listening to a device and start again from a fresh copy, keeping its sources and
   * today's totals. `force` skips the per-device rate limit.
   */
  async reconnectDevice(deviceId, reason, { force = false } = {}) {
    const watcher = this.watchers.get(deviceId);
    if (!watcher) return false;
    const health = this.healthOf(deviceId);
    const now = Date.now();
    if (!force && now - health.reconnectedAt < RECONNECT_MIN_INTERVAL_MS) return false;
    health.reconnectedAt = now;
    const sourceIds = [...watcher.sources.keys()];
    this.logEvent('reconnected', watcher, { detail: reason });
    await this.destroyWatcher(deviceId);
    this.deviceCache = null;
    await Promise.all(sourceIds.map((sourceId) => this.ensureSource(sourceId)));
    return true;
  },

  /** Drop the connection to Homey's Web API and start over (when listeners stop working). */
  async resetApi(reason) {
    this.logEvent('api_reset', null, { detail: reason });
    // Let go of the old connection first: a watcher created while the loop below waits must get
    // the new one, not one that is about to be closed.
    const old = this.apiPromise;
    this.apiPromise = null;
    for (const deviceId of [...this.watchers.keys()]) await this.destroyWatcher(deviceId);
    await this.stopSteering(); // its listeners end with the old connection, without a word
    // Close the old connection: letting go of the object leaves its socket and subscriptions
    // open, and a reset that repeats would pile them up.
    if (old) {
      old.then((api) => { if (api && typeof api.destroy === 'function') api.destroy(); })
        .catch((err) => this.debug('Could not close the old API connection:', err.message));
    }
    this.deviceCache = null;
    await this.restoreSources();
  },

  /**
   * Self-repair and watchdog, from onTick():
   *  - every minute: notice other apps stopping and running again (then listen to their devices
   *    afresh), and look for missing devices every MISSING_RETRY_MS;
   *  - every HEALTH_CHECK_MS: compare each watched device with a fresh copy from Homey to catch
   *    changed capabilities, updates our listener missed (reconnect; twice in a row: reset the
   *    API connection) and silent devices (reconnect once, then the "stopped reporting" flow).
   */
  async checkHealth(now = Date.now()) {
    if (this.healthBusy || this.isStarting) return;
    this.healthBusy = true;
    try {
      await this.checkApps();
      await this.retryMissing(now);
      if (now - this.lastHealthCheck >= HEALTH_CHECK_MS) {
        this.lastHealthCheck = now;
        await this.checkDevices(now);
      }
    } catch (err) {
      this.error('Health check failed:', err.message);
    } finally {
      this.healthBusy = false;
    }
  },

  async checkApps() {
    const appIds = new Set([...this.watchers.values()].map((w) => w.appId).filter(Boolean));
    for (const id of this.getWaitForApps()) appIds.add(id);
    if (!appIds.size) return;
    const apps = AppDependencies.indexApps(await (await this.getApi()).apps.getApps());
    for (const appId of appIds) {
      const app = apps.get(appId);
      let state = 'missing';
      if (app) state = app.enabled === false ? 'disabled' : app.state || 'unknown';
      const previous = this.appStates.get(appId);
      this.appStates.set(appId, state);
      if (previous === undefined || previous === state) continue;
      const running = state === AppDependencies.READY_STATE;
      this.eventLog.add(running ? 'app_running' : 'app_stopped', { app: appId, detail: `${previous} → ${state}` });
      if (!running) continue;
      // The app runs again: its devices may have been re-created, so listen to them afresh.
      for (const watcher of [...this.watchers.values()].filter((w) => w.appId === appId)) {
        await this.reconnectDevice(watcher.deviceId, `app ${appId} running again`, { force: true });
      }
    }
  },

  async retryMissing(now) {
    const tried = new Set();
    for (const sourceId of Object.keys(this.tracked)) {
      const { deviceId } = EnergyRoles.parseSourceId(sourceId);
      const watcher = this.watchers.get(deviceId);
      if (watcher && watcher.sources.has(sourceId)) continue;
      const health = this.healthOf(deviceId);
      if (!tried.has(deviceId)) {
        if (now - health.lastRetry < MISSING_RETRY_MS) continue;
        health.lastRetry = now;
        tried.add(deviceId);
        this.deviceCache = null;
      }
      await this.ensureSource(sourceId);
    }
  },

  async checkDevices(now) {
    const api = await this.getApi();
    let missedTwice = false;
    for (const watcher of [...this.watchers.values()]) {
      if (!watcher.device) continue;
      let fresh;
      try {
        fresh = await api.devices.getDevice({ id: watcher.deviceId, $cache: false });
      } catch (err) {
        // Only a device that is gone counts as missing. A timeout or a dropped connection says
        // nothing about the device: leave it be, and look again at the next check.
        // Unless it keeps failing: an error we do not recognise as "gone" three checks in a row
        // (about 15 minutes) is taken as gone, and the usual retry looks for the device again.
        const failing = this.healthOf(watcher.deviceId);
        failing.failedChecks = (failing.failedChecks || 0) + 1;
        if (!isNotFound(err) && failing.failedChecks < FAILED_CHECKS_MISSING) {
          this.debug(`Health check of ${watcher.name || watcher.deviceId} failed, will try again:`, err.message);
          continue;
        }
        failing.failedChecks = 0;
        this.markMissing(watcher.deviceId, watcher, err.message);
        await this.destroyWatcher(watcher.deviceId);
        continue;
      }
      const health = this.healthOf(watcher.deviceId);
      health.failedChecks = 0;
      const appState = watcher.appId ? this.appStates.get(watcher.appId) : undefined;
      const appRunning = appState === undefined || appState === AppDependencies.READY_STATE;

      if ('available' in fresh) this.setAvailable(watcher, fresh.available !== false, fresh);

      // Capabilities changed and we did not get (or act on) the update event.
      if (DeviceHealth.capabilitiesChanged(watcher.capabilityList, fresh.capabilities)) {
        await this.reconnectDevice(watcher.deviceId, 'capabilities changed', { force: true });
        continue;
      }

      // Homey has newer values than our listener received: the listener stopped working.
      // With those no source needs: the voltages and currents of a meter.
      const needed = [...new Set([
        ...DeviceHealth.neededCapabilities([...watcher.sources.values()]), ...watcher.capabilityInstances.keys(),
      ])];
      const missed = DeviceHealth.missedUpdates(fresh, needed, watcher.received, now, MISSED_GRACE_MS);
      if (missed.length) {
        health.strikes++;
        if (health.strikes >= 2) missedTwice = true;
        await this.reconnectDevice(watcher.deviceId, `missed updates of ${missed.join(', ')}`, { force: true });
        continue;
      }
      health.strikes = 0;

      // Silent: none of the device's values has been updated for a while, although its app runs.
      // Only for devices that report power: a car (battery level only) sleeps for hours.
      const reportsPower = [...watcher.sources.values()].some((source) => source.power);
      // A device at rest may write nothing for hours, so it gets a much longer limit (see isSilent).
      const powerCapabilities = [...watcher.sources.values()].map((source) => source.power).filter(Boolean);
      const silent = reportsPower && appRunning && fresh.available !== false
        && DeviceHealth.isSilent(fresh, now, SILENT_MS, { powerCapabilities, idleWatts: FlowLogic.IDLE_THRESHOLD_W, idleSilentMs: IDLE_SILENT_MS });
      if (silent) {
        if (!health.silentSince) {
          health.silentSince = DeviceHealth.lastActivity(fresh);
          // First try: listen again (helps when the problem is on our side).
          await this.reconnectDevice(watcher.deviceId, 'silent', { force: true });
          continue;
        }
        if (!health.notified) {
          health.notified = true;
          const minutes = Math.round((now - health.silentSince) / 60000);
          this.logEvent('device_silent', watcher, { detail: `no update for ${minutes} min` });
          this.triggerFlow(FLOW_SILENT, watcher, minutes);
        }
      } else if (health.silentSince && DeviceHealth.lastActivity(fresh) > health.silentSince) {
        // Only a new value ends a silence. A stopped app or an unavailable device also makes
        // `silent` false, although nothing was heard from the device.
        const minutes = Math.round((now - health.silentSince) / 60000);
        if (health.notified) {
          this.logEvent('device_reporting', watcher, { detail: `silent for ${minutes} min` });
          this.triggerFlow(FLOW_BACK, watcher, minutes);
        }
        health.silentSince = null;
        health.notified = false;
      }
    }
    if (missedTwice) {
      for (const health of this.health.values()) health.strikes = 0;
      await this.resetApi('listeners missed updates twice in a row');
    }
  },

  triggerFlow(cardId, watcher, minutes) {
    try {
      const card = this.homey.flow.getTriggerCard(cardId);
      card.trigger({ device: watcher.name || watcher.deviceId, app: watcher.appId || '', minutes })
        .catch((err) => this.error(`Flow ${cardId} failed:`, err.message));
    } catch (err) {
      this.error(`Flow ${cardId} failed:`, err.message);
    }
  },
};
