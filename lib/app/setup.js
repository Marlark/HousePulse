'use strict';

/**
 * What the settings page shows about the followed devices (see lib/app/home.js): which devices
 * and values are read, where today's kWh come from, when each value last came, and a checklist.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const { setupChecklist } = require('../SetupCheck');

// The kWh figures each role counts: [label (settings.setupKwh_<label>), ledger direction].
const ENERGY = {
  grid: [['bought', 'in'], ['sold', 'out']],
  solar: [['solar', 'in']],
  other: [['other', 'in']], // wind, micro-CHP: listed only when chosen
  ev: [['ev', 'in']],
  battery: [['charged', 'in'], ['discharged', 'out']],
};

module.exports = {
  /** When a capability last reported (ms), or null. */
  lastReported(watcher, capability) {
    if (!capability) return null;
    const received = watcher.received.get(capability);
    if (received && !received.seeded) return received.at;
    const stored = watcher.device && watcher.device.capabilitiesObj && watcher.device.capabilitiesObj[capability];
    const at = stored && stored.lastUpdated ? new Date(stored.lastUpdated).getTime() : NaN;
    return Number.isFinite(at) ? at : null;
  },

  /** One followed source as the settings page shows it. */
  setupSource(role, sourceId) {
    const watched = this.watchedSource(sourceId);
    if (!watched) {
      const { deviceId } = EnergyRoles.parseSourceId(sourceId);
      const watcher = this.watchers.get(deviceId);
      return {
        name: (watcher && watcher.name) || deviceId, missing: true, available: false, power: null, soc: null, lastAt: null, energy: [],
      };
    }
    const { watcher, source } = watched;
    // kWh are only counted for sources with a power value (see lib/EnergyLedger.js).
    const today = source.power ? this.ledger.get(sourceId) : null;
    return {
      name: watcher.name || watcher.deviceId,
      missing: false,
      available: watcher.available,
      power: source.power || null,
      soc: source.soc || null,
      lastAt: this.lastReported(watcher, source.power || source.soc),
      energy: today ? ENERGY[role].map(([label, direction]) => ({
        label,
        meter: today[`${direction}Source`] === 'meter' ? source.meters[direction] : null,
      })) : [],
    };
  },

  /** The voltage or current values read: [{ name, capability, lastAt }]. */
  setupMeterValues(keys) {
    return [...keys].map((key) => {
      const { deviceId, capabilityId } = EnergyRoles.parseSourceId(key);
      const watcher = this.watchers.get(deviceId);
      return watcher ? {
        name: watcher.name || deviceId, capability: capabilityId, lastAt: this.lastReported(watcher, capabilityId),
      } : null;
    }).filter(Boolean).sort((a, b) => a.capability.localeCompare(b.capability));
  },

  /** The capacity estimate for the checklist: only from two charges on, so one odd charge isn't shown. */
  shownCapacityEstimate() {
    const suggestion = this.homeSetup.config.battery.length ? this.batteryCapacity.suggestion() : null;
    return suggestion && suggestion.count >= 2 ? suggestion : null;
  },

  /** For the settings page: { starting } or { configured, roles, meters, checklist, timeZone }. */
  getSetup(now = Date.now()) {
    if (this.isStarting) return { starting: true };
    const { config } = this.homeSetup;
    if (!config) return { starting: false, configured: false };
    const roles = Object.keys(ENERGY).filter((role) => config[role]).map((role) => ({
      role, sources: config[role].map((sourceId) => this.setupSource(role, sourceId)),
    }));
    const meters = [
      { role: 'voltage', values: this.setupMeterValues(this.voltageKeys) },
      { role: 'current', values: this.setupMeterValues(this.currentKeys) },
    ];
    const overview = { roles, meters };
    return {
      starting: false,
      configured: true,
      ...overview,
      checklist: setupChecklist(overview, {
        batteryCapacity: config.batteryCapacity || null,
        capacityEstimate: this.shownCapacityEstimate(),
        mainFuse: config.mainFuse || null,
        solarAtNight: FlowLogic.solarAtNight(this.homeSplit(now)),
      }),
      timeZone: this.homey.clock.getTimezone(),
    };
  },
};
