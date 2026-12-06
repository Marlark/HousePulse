'use strict';

/**
 * Waiting for other apps at startup, and the app list for the settings page.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const AppDependencies = require('../AppDependencies');
const {
  ENERGY_CAP_RE, WAIT_FOR_APPS_SETTING, DEPENDENCY_POLL_MS, DEPENDENCY_MAX_WAIT_MS,
} = require('./constants');

module.exports = {
  getWaitForApps() {
    return AppDependencies.normaliseIds(this.homey.settings.get(WAIT_FOR_APPS_SETTING), this.homey.manifest.id);
  },

  setWaitForApps(ids) {
    const clean = AppDependencies.normaliseIds(ids, this.homey.manifest.id);
    this.homey.settings.set(WAIT_FOR_APPS_SETTING, clean);
    this.metrics.count('storageWrites');
    this.metrics.size(WAIT_FOR_APPS_SETTING, JSON.stringify(clean));
    this.log(`Apps to wait for at startup: ${clean.length ? clean.join(', ') : 'none'}`);
    return clean;
  },

  get isStarting() {
    return this.startup.state !== 'ready';
  },

  async waitForDependencies() {
    const ids = this.getWaitForApps();
    this.startup.waitedFor = ids;
    if (ids.length) this.log(`Waiting for ${ids.length} app(s) to run: ${ids.join(', ')}`);

    let lastPending = '';
    const result = await AppDependencies.waitForApps({
      ids,
      getApps: async () => (await this.getApi()).apps.getApps(),
      sleep: (ms) => new Promise((resolve) => this.homey.setTimeout(resolve, ms)),
      intervalMs: DEPENDENCY_POLL_MS,
      maxWaitMs: DEPENDENCY_MAX_WAIT_MS,
      onPending: (pending) => {
        this.startup.pending = pending;
        const text = pending.map((app) => `${app.name} (${app.state})`).join(', ');
        if (text !== lastPending) this.log(`Still waiting for: ${text}`);
        lastPending = text;
      },
      onError: (err) => this.debug('App list not available yet:', err.message),
    });

    Object.assign(this.startup, {
      state: 'ready', readyAt: Date.now(), waitedMs: result.waitedMs, timedOut: result.timedOut, pending: result.pending,
    });
    if (result.timedOut) {
      this.error(`Started anyway after ${Math.round(result.waitedMs / 1000)} s; not running: `
        + `${result.pending.map((app) => `${app.name} (${app.state})`).join(', ')}`);
    } else if (ids.length) {
      this.log(`All apps run after ${Math.round(result.waitedMs / 1000)} s, starting`);
    }
  },

  /** For the settings page: installed apps, which to wait for, and how the last start went. */
  async getAppsOverview() {
    const api = await this.getApi();
    const apps = Object.values(await api.apps.getApps() || {});
    const { devices } = await this.getDevicesCached();

    // Apps owning devices that report power, energy or battery level (the candidates), and
    // among them the apps owning devices that widgets show (the ones worth waiting for).
    const energyAppIds = new Set();
    for (const device of Object.values(devices)) {
      const appId = AppDependencies.appIdFromDriver(device.driverId);
      if (appId && Array.isArray(device.capabilities) && device.capabilities.some((cap) => ENERGY_CAP_RE.test(cap))) {
        energyAppIds.add(appId);
      }
    }
    const usedAppIds = new Set();
    for (const sourceId of Object.keys(this.tracked)) {
      const device = devices[EnergyRoles.parseSourceId(sourceId).deviceId];
      const appId = device && AppDependencies.appIdFromDriver(device.driverId);
      if (appId) usedAppIds.add(appId);
    }

    const ownId = this.homey.manifest.id;
    const list = apps
      .filter((app) => app && app.id && app.id !== ownId)
      .map((app) => ({
        id: app.id,
        name: app.name || app.id,
        state: app.state || 'unknown',
        enabled: app.enabled !== false,
        usedByWidget: usedAppIds.has(app.id),
        hasEnergyDevices: energyAppIds.has(app.id) || usedAppIds.has(app.id),
      }))
      .sort((a, b) => (b.usedByWidget - a.usedByWidget) || a.name.localeCompare(b.name));

    return { apps: list, waitFor: this.getWaitForApps(), startup: this.startup };
  },
};
