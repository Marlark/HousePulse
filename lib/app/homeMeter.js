'use strict';

/**
 * The virtual devices: the home meter (drivers/home_meter), the home's calculated consumption as a
 * device, and today's figures (drivers/day_figures). Both have Insights and work in flows.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const { rolePowers, MAX_POWER_AGE_MS } = require('../SolarSplit');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const { HOME_METER_DRIVER, DAY_FIGURES_DRIVER } = require('./constants');

module.exports = {
  /**
   * The home's consumption (W) from the followed devices, like the widget's calculated Home node
   * (without the EV charger), or null. Stricter than other figures, because it is added up into
   * a meter: every followed device needs a value, or the missing one's power would silently be
   * counted as the home's (or left out).
   */
  homeConsumption(now = Date.now()) {
    return this.homeFrom(this.completePowers(['grid', 'solar', 'other', 'ev', 'battery'], now));
  },

  /** The home's consumption (W) from the powers of every role (see homeConsumption), or null. */
  homeFrom(powers) {
    if (!powers) return null;
    const home = FlowLogic.calcHome(powers);
    // Clearly negative means a sign is wrong: don't count nonsense.
    return home < FlowLogic.HOME_CALC_WARNING_W ? null : Math.max(0, home);
  },

  /**
   * The role powers (see rolePowers) when every followed source of these roles has a value (see
   * meterInput), otherwise null.
   */
  completePowers(roles, now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config) return null;
    const values = new Map();
    for (const role of roles) {
      for (const sourceId of config[role] || []) {
        const watched = this.watchedSource(sourceId);
        if (!watched) return null;
        // A battery chosen only for its charge level has no power to count.
        if (!watched.source.power && watched.source.soc) continue;
        const value = this.meterInput(role, sourceId, watched, now);
        if (value === null) return null;
        values.set(sourceId, value);
      }
    }
    // Without the grid among the roles asked for, its value is not needed for the others.
    return rolePowers(config, (id) => (values.has(id) ? { value: values.get(id), ts: now } : null), now, { needsGrid: roles.includes('grid') });
  },

  /** One source's power for the home meter, or null when it is unknown. */
  meterInput(role, sourceId, watched, now) {
    const power = this.ledger.getPower(sourceId);
    const { available } = watched.watcher;
    const old = !power || (typeof power.ts === 'number' && now - power.ts > MAX_POWER_AGE_MS);
    if (available && !old) return power.value;
    // Many devices report only changes, so a value near 0 stays true (an idle charger).
    if (available && power && role !== 'grid' && Math.abs(power.value) < FlowLogic.IDLE_THRESHOLD_W) return 0;
    // Many inverters sleep at night: no solar then, rather than no figure all night.
    return role === 'solar' && this.isNight(now) ? 0 : null;
  },

  /** The paired home meter devices (at most one), or none while Homey is still setting up. */
  homeMeters() {
    return this.pairedDevices(HOME_METER_DRIVER);
  },

  /** The paired "today's figures" devices (at most one). */
  dayDevices() {
    return this.pairedDevices(DAY_FIGURES_DRIVER);
  },

  pairedDevices(driverId) {
    try {
      return this.homey.drivers.getDriver(driverId).getDevices();
    } catch (err) {
      return [];
    }
  },

  /** Today's figures (see todayFigures), or null without any followed device. */
  updateDayDevices(figures, now = Date.now()) {
    for (const device of this.dayDevices()) {
      device.report(figures, now).catch((err) => this.error('Could not update the figures device:', err.message));
    }
  },

  updateHomeMeter(now = Date.now()) {
    const meters = this.homeMeters();
    if (!meters.length) return;
    const watts = this.homeConsumption(now);
    for (const meter of meters) {
      meter.report(watts, now).catch((err) => this.error('Could not update the home meter:', err.message));
    }
  },

  /** HousePulse's own devices must never be read as a source: the app would feed itself. */
  isOwnDevice(device) {
    const driver = String(device.driverId || device.driverUri || '');
    return driver.split(':').includes(this.homey.manifest.id);
  },
};
