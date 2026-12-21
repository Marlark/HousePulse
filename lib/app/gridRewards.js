'use strict';

/**
 * When a session of the app Tibber Grid Rewards controls the home battery, for the Day Curve and
 * Battery Flow widgets. Only the state of that app's battery device is read: no money, no new
 * permission, and without the app nothing is shown.
 *
 * The car's device of that app is left alone: its sessions do not touch the home battery. That app
 * asks Tibber every few minutes, so a mark can be that much late.
 *
 * The listeners are kept apart from the followed devices (watchers.js): the device reports rarely,
 * and must not be taken for one that stopped reporting.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const AppDependencies = require('../AppDependencies');

const GRID_REWARDS_APP = 'io.github.marlark.tibbergridrewards';
const STATE = 'grid_reward_state';
// Only a battery's device of that app has this; a car's does not.
const BATTERY_ONLY = 'battery_activity';
// Looking for the devices again also replaces listeners that stopped working.
const LOOK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

module.exports = {
  /** From tickHome(): look for the battery devices, now and then. */
  async findSteering(now = Date.now()) {
    if (this.steeringNext !== undefined && now < this.steeringNext && this.steeringNext - now <= LOOK_MS) return;
    this.steeringNext = now + LOOK_MS;
    const look = (this.steeringLook || 0) + 1;
    this.steeringLook = look;
    const found = new Map();
    try {
      const { devices } = await this.getDevicesCached();
      const batteries = Object.values(devices).filter((device) => AppDependencies.appIdFromDriver(device.driverId) === GRID_REWARDS_APP
        && [STATE, BATTERY_ONLY].every((capability) => (device.capabilities || []).includes(capability)));
      const api = batteries.length ? await this.getApi() : null;
      for (const { id } of batteries) found.set(id, await this.listenSteering(api, id));
    } catch (err) {
      // The listeners in use stay; try again soon.
      this.steeringNext = now + RETRY_MS;
      await this.closeSteering(found);
      throw err;
    }
    // Stopped, or looked again, while waiting: these are not wanted.
    if (look !== this.steeringLook) {
      await this.closeSteering(found);
      return;
    }
    const old = this.steering;
    this.steering = found;
    await this.closeSteering(old);
  },

  async listenSteering(api, id) {
    const device = await api.devices.getDevice({ id });
    await device.connect();
    const stored = device.capabilitiesObj && device.capabilitiesObj[STATE];
    const entry = {
      device, state: stored ? stored.value : null, instance: null, onDelete: null,
    };
    entry.instance = device.makeCapabilityInstance(STATE, (value) => { entry.state = value; });
    entry.onDelete = () => { entry.state = null; };
    device.on('delete', entry.onDelete);
    return entry;
  },

  async closeSteering(entries) {
    for (const { instance, device, onDelete } of entries ? entries.values() : []) {
      try {
        device.removeListener('delete', onDelete);
        instance.destroy();
        await device.disconnect();
      } catch (err) {
        this.debug('Could not stop listening for Grid Rewards:', err.message);
      }
    }
  },

  /** Stop listening; the next tick looks again (also used when the Web API is replaced). */
  async stopSteering() {
    const old = this.steering;
    this.steering = new Map();
    this.steeringNext = undefined;
    this.steeringLook = (this.steeringLook || 0) + 1;
    await this.closeSteering(old);
  },

  /** True while a session controls the home battery, false when not, null when it cannot be told. */
  steeringNow() {
    const known = [...(this.steering || new Map()).values()]
      .filter(({ device, state }) => device.available !== false && typeof state === 'string' && state !== 'unknown');
    return known.length ? known.some(({ state }) => state === 'delivering') : null;
  },
};
