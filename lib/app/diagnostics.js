'use strict';

/**
 * Diagnostics: the report on the settings page, runtime stats, and debug logging (homey app run).
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const { redactor } = require('../Redact');
const {
  MB, ENERGY_CAP_RE,
} = require('./constants');

module.exports = {
  logDebugStatus() {
    const uptimeMin = ((Date.now() - this.debugStats.startedAt) / 60000).toFixed(1);
    this.debug(`Status after ${uptimeMin} min:`, {
      widgetInstances: [...this.widgetInstances.entries()].map(([id, entry]) => ({
        id,
        sources: [...entry.sourceIds],
        lastSeenSecondsAgo: Math.round((Date.now() - entry.lastSeen) / 1000),
      })),
      watchedDevices: [...this.watchers.values()].map((watcher) => ({
        name: watcher.name,
        available: watcher.available,
        capabilities: [...watcher.capabilityInstances.keys()],
        sources: [...watcher.sources.entries()].map(([sourceId, s]) => ({
          sourceId, power: s.power, soc: s.soc, meters: s.meters, today: this.ledger.get(sourceId),
        })),
      })),
      ...this.debugStats,
      runtime: this.runtimeStats(),
    });
  },

  /** Memory use and uptime of the app process (Homey limits how much memory an app may use). */
  runtimeStats() {
    const mb = (bytes) => (typeof bytes === 'number' ? Math.round((bytes / MB) * 10) / 10 : null);
    let memoryMB = null;
    try {
      const mem = process.memoryUsage();
      memoryMB = {
        rss: mb(mem.rss), heapUsed: mb(mem.heapUsed), heapTotal: mb(mem.heapTotal), external: mb(mem.external),
      };
    } catch (err) {
      // Homey's app sandbox can't read the resident set size: process.memoryUsage() throws
      // "ENOENT ... uv_resident_set_memory". V8's own heap statistics still work there.
      try {
        // Loaded here, inside the try: if the sandbox ever blocks it, only this stat is lost.
        // eslint-disable-next-line global-require
        const heap = require('node:v8').getHeapStatistics();
        memoryMB = {
          rss: null, heapUsed: mb(heap.used_heap_size), heapTotal: mb(heap.total_heap_size), external: mb(heap.external_memory),
        };
      } catch (e) { /* leave memoryMB null */ }
    }
    return {
      memoryMB,
      uptimeMinutes: Math.round(process.uptime() / 60),
      watchedDevices: this.watchers.size,
      sources: Object.keys(this.tracked).length,
    };
  },

  /**
   * Diagnostics report for the app settings page: how the user's devices present themselves
   * (class, Homey energy metadata, chosen kWh meters, driver) and what the widget does with
   * them. Lets users of any brand send a useful bug report without developer tools.
   * @param {object} opts
   * @param {boolean} opts.anonymize Replace device and zone names with neutral labels.
   */
  async buildDiagnostics({ anonymize = false } = {}) {
    const api = await this.getApi();
    const [devicesById, zones] = await Promise.all([api.devices.getDevices(), api.zones.getZones()]);
    const devices = Object.values(devicesById);
    const liveReport = await this.getLiveReport();
    const now = Date.now();

    const labels = new Map();
    const nameOf = (device) => {
      if (!device) return null;
      if (!anonymize) return device.name;
      if (!labels.has(device.id)) labels.set(device.id, `Device ${labels.size + 1}`);
      return labels.get(device.id);
    };
    const zoneOf = (device) => {
      const zone = device && zones[device.zone];
      if (!zone) return null;
      return anonymize ? `Zone ${Object.keys(zones).indexOf(device.zone) + 1}` : zone.name;
    };
    // Free text (errors, event details) may name a device or a zone, also one that is gone or has
    // been renamed since.
    const freeText = () => {
      if (!anonymize) return (text) => text;
      const device = (id) => () => (devicesById[id] ? nameOf(devicesById[id]) : '(missing device)');
      const past = [
        ...[...this.health].map(([id, health]) => [id, health.name]),
        ...[...this.watchers.values()].map((watcher) => [watcher.deviceId, watcher.name]),
        ...this.eventLog.list().map((event) => [event.deviceId, event.device]),
        ...Object.keys(this.tracked).map((sourceId) => [EnergyRoles.parseSourceId(sourceId).deviceId]),
      ];
      return redactor([
        ...devices.flatMap((d) => [[d.id, device(d.id)], [d.name, device(d.id)]]),
        ...past.flatMap(([id, name]) => (id ? [[id, device(id)], [name, device(id)]] : [])),
        ...Object.entries(zones).flatMap(([id, zone]) => {
          const label = () => `Zone ${Object.keys(zones).indexOf(id) + 1}`;
          return [[id, label], [zone.name, label]];
        }),
      ]);
    };

    // The report also lists voltage and current values, so a meter whose values the app can't read shows.
    // At most a dozen of them, since a battery can have a voltage per cell.
    const listedCaps = (d) => {
      const all = d.capabilities || [];
      return [...all.filter((cap) => ENERGY_CAP_RE.test(cap)), ...all.filter((cap) => /^measure_(voltage|current)/.test(cap)).slice(0, 12)];
    };
    const valueOf = (d, cap) => {
      const obj = d.capabilitiesObj && d.capabilitiesObj[cap];
      if (!obj) return null;
      const ts = obj.lastUpdated ? new Date(obj.lastUpdated).getTime() : null;
      return { value: obj.value, ageSeconds: Number.isFinite(ts) ? Math.round((now - ts) / 1000) : null };
    };

    const relevant = devices.filter((d) => listedCaps(d).length);
    const suggestion = EnergyRoles.suggest(devices, liveReport);
    const suggestionNames = {};
    for (const [role, list] of Object.entries(suggestion)) {
      suggestionNames[role] = list.map((item) => {
        const { deviceId, capabilityId } = EnergyRoles.parseSourceId(item.id);
        return [nameOf(devicesById[deviceId]), capabilityId].filter(Boolean).join(' / ');
      });
    }

    const redact = freeText();

    return {
      generatedAt: new Date(now).toISOString(),
      app: { id: this.homey.manifest.id, version: this.homey.manifest.version },
      runtime: this.runtimeStats(),
      // Work since the app started: messages to widgets, storage writes, widget calls, bytes in storage.
      load: this.metrics.snapshot(now),
      startup: {
        ...this.startup,
        // How long the app took to be ready, and to listen to its devices again (ms).
        readyAfterMs: this.startup.readyAt ? this.startup.readyAt - this.startup.startedAt : null,
        restoredAfterMs: this.startup.restoredAt ? this.startup.restoredAt - this.startup.startedAt : null,
        waitFor: this.getWaitForApps(),
      },
      homey: {
        version: this.homey.version,
        platform: this.homey.platform,
        platformVersion: this.homey.platformVersion,
        language: this.homey.i18n.getLanguage(),
        timezone: this.homey.clock.getTimezone(),
      },
      anonymized: anonymize,
      // The devices the flow cards, power peaks, voltage and history follow (lib/HomeSetup.js).
      followed: this.homeSetup.config ? {
        ...Object.fromEntries(['grid', 'solar', 'other', 'ev', 'battery'].map((role) => [role,
          (this.homeSetup.config[role] || []).map((id) => {
            const { deviceId, capabilityId } = EnergyRoles.parseSourceId(id);
            return [nameOf(devicesById[deviceId]) || '(missing)', capabilityId].filter(Boolean).join(' / ');
          })])),
        voltageMeter: this.homeSetup.config.voltageDevice
          ? nameOf(devicesById[this.homeSetup.config.voltageDevice]) || '(missing)' : null,
        voltageValues: this.voltageKeys.size,
        currentMeter: this.homeSetup.config.currentDevice
          ? nameOf(devicesById[this.homeSetup.config.currentDevice]) || '(missing)' : null,
        currentValues: this.currentKeys.size,
        // The widget settings the figures depend on.
        mainFuse: this.homeSetup.mainFuse(now) || null,
        batteryCapacity: this.homeSetup.config.batteryCapacity || null,
        batteryReserve: this.homeSetup.config.batteryReserve || null,
        batteryCapacityEstimate: this.batteryCapacity.suggestion(),
        invert: this.homeSetup.config.invert || null,
      } : null,
      widgets: [...this.widgetInstances.values()].map((entry) => ({
        sources: entry.sourceIds.size,
        lastSeenSecondsAgo: Math.round((now - entry.lastSeen) / 1000),
      })),
      sources: Object.keys(this.tracked).map((sourceId) => {
        const { deviceId, capabilityId } = EnergyRoles.parseSourceId(sourceId);
        const watcher = this.watchers.get(deviceId);
        const source = watcher && watcher.sources.get(sourceId);
        const device = devicesById[deviceId];
        const config = this.homeSetup.config || {};
        const roles = ['grid', 'solar', 'other', 'ev', 'battery'].filter((role) => (config[role] || []).includes(sourceId));
        return {
          device: nameOf(device) || '(missing)',
          capability: capabilityId,
          // The role the app follows it as; null for the others (car, extra consumer, home meter).
          followedAs: roles.length ? roles.join('+') : null,
          watched: Boolean(source),
          available: watcher ? watcher.available : null,
          power: source && source.power ? { capability: source.power, ...valueOf(device, source.power) } : null,
          soc: source && source.soc ? { capability: source.soc, ...valueOf(device, source.soc) } : null,
          kwhMeters: source ? source.meters : null,
          today: this.ledger.get(sourceId),
        };
      }),
      homeyLiveReport: liveReport ? {
        gridW: liveReport.totalCumulative ? liveReport.totalCumulative.W : null,
        consumedW: liveReport.totalConsumed ? liveReport.totalConsumed.W : null,
        generatedW: liveReport.totalGenerated ? liveReport.totalGenerated.W : null,
      } : null,
      autoSuggestion: suggestionNames,
      devices: relevant.map((d) => {
        const e = d.energyObj || {};
        return {
          name: nameOf(d),
          zone: zoneOf(d),
          class: d.class,
          virtualClass: d.virtualClass || null,
          driver: d.driverId || d.driverUri || null,
          available: d.available !== false,
          energy: ['cumulative', 'generator', 'homeBattery', 'evCharger', 'electricCar'].filter((k) => e[k]),
          kwhMeters: EnergyRoles.pickMeters(d, 'measure_power'),
          capabilities: Object.fromEntries(listedCaps(d).map((cap) => [cap, valueOf(d, cap)])),
        };
      }),
      recentErrors: (this.recentErrors || []).map((e) => ({ ...e, message: redact(e.message) })),
      // Newest first. Names follow the anonymize choice like everything else.
      events: this.eventLog.list().map(({
        deviceId, device, source, detail, ...rest
      }) => ({
        ...rest,
        ...(detail ? { detail: redact(String(detail)) } : {}),
        // A source id holds a device id: only shown when the report is not anonymized.
        ...(source && !anonymize ? { source } : {}),
        device: deviceId ? (nameOf(devicesById[deviceId]) || (anonymize ? '(missing device)' : device)) : undefined,
      })),
    };
  },

  /**
   * Debug only: log every energy-relevant device with its class, Homey energy metadata and
   * power/meter/battery capabilities, Homey's own live energy report, and what the widget
   * would suggest. Lets users of other brands send a log showing how their devices look.
   */
  async logDebugInventory() {
    const api = await this.getApi();
    const devices = Object.values(await api.devices.getDevices());
    const relevant = devices.filter((d) => Array.isArray(d.capabilities)
      && d.capabilities.some((cap) => ENERGY_CAP_RE.test(cap)));

    this.debug(`Inventory: ${relevant.length} energy-relevant device(s) of ${devices.length}`);
    for (const d of relevant) {
      const caps = d.capabilities.filter((cap) => ENERGY_CAP_RE.test(cap));
      const e = d.energyObj || {};
      const flags = ['cumulative', 'generator', 'homeBattery', 'evCharger', 'electricCar'].filter((k) => e[k]);
      this.debug(`  ${d.name} | class=${d.class}/${d.virtualClass || '-'} | energy=[${flags.join(',')}]`
        + ` | meters=${JSON.stringify(EnergyRoles.pickMeters(d, 'measure_power'))} | ${caps.join(', ')}`);
    }

    const liveReport = await this.getLiveReport();
    this.debug('Homey live report: grid', liveReport && liveReport.totalCumulative,
      'consumed', liveReport && liveReport.totalConsumed, 'generated', liveReport && liveReport.totalGenerated);
    this.debug('Auto-suggestion:', JSON.stringify(EnergyRoles.suggest(devices, liveReport)));
  }

  /* ------------------------------------------------------------------ */
  /* Homey Web API                                                       */
  /* ------------------------------------------------------------------ */,
};
