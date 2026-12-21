'use strict';

/**
 * Test doubles for the Homey runtime: the `homey` module (Homey.App), the `homey-api` module
 * (HomeyAPI.createAppAPI) and devices that behave like homey-api devices. app.js is loaded
 * unchanged; only these two modules are swapped out.
 */

const Module = require('node:module');
const { EventEmitter } = require('node:events');

let currentApi = null;

class FakeApp {
  log() {}

  error(...args) {
    this.loggedErrors = this.loggedErrors || [];
    this.loggedErrors.push(args.join(' '));
  }
}

class FakeDriver {}
class FakeHomeyDevice {}

const fakeHomeyModule = { App: FakeApp, Driver: FakeDriver, Device: FakeHomeyDevice };
const fakeHomeyApiModule = { HomeyAPI: { createAppAPI: async () => currentApi } };

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'homey') return fakeHomeyModule;
  if (request === 'homey-api') return fakeHomeyApiModule;
  return originalLoad.call(this, request, parent, isMain);
};

/** A device like the ones homey-api returns: capability values, events, capability instances. */
class FakeDevice extends EventEmitter {
  constructor({
    id, name, cls = 'sensor', virtualClass = null, zone = 'z1', capabilities = {}, energyObj = {},
    available = true, driverId = 'homey:app:com.example:driver',
  }) {
    super();
    Object.assign(this, { id, name, class: cls, virtualClass, zone, energyObj, available, driverId });
    this.capabilities = Object.keys(capabilities);
    this.capabilitiesObj = {};
    for (const [cap, value] of Object.entries(capabilities)) {
      // Last measured an hour ago: realistic, and leaves room for the test reports that follow.
      this.capabilitiesObj[cap] = { value, lastUpdated: new Date(Date.now() - 3600e3), title: cap };
    }
    this.instances = []; // capability instances handed out (and whether they were destroyed)
    this.connected = false;
  }

  async connect() { this.connected = true; }

  async disconnect() { this.connected = false; }

  makeCapabilityInstance(capabilityId, listener) {
    const instance = {
      capabilityId, listener, destroyed: false, lastChanged: null,
      destroy() { this.destroyed = true; },
    };
    this.instances.push(instance);
    return instance;
  }

  activeInstances(capabilityId) {
    return this.instances.filter((i) => !i.destroyed && (!capabilityId || i.capabilityId === capabilityId));
  }

  /** The device reports a new value, like a real driver calling setCapabilityValue. */
  report(capabilityId, value, at = new Date()) {
    this.capabilitiesObj[capabilityId] = { ...this.capabilitiesObj[capabilityId], value, lastUpdated: at };
    for (const instance of this.activeInstances(capabilityId)) {
      instance.lastChanged = at;
      instance.listener(value, instance);
    }
  }

  /** Homey has a newer value, but our listener is not told (a listener that stopped working). */
  updateSilently(capabilityId, value, at = new Date()) {
    this.capabilitiesObj[capabilityId] = { ...this.capabilitiesObj[capabilityId], value, lastUpdated: at };
  }

  /** The app changes the device's capabilities (e.g. after it restarted). */
  setCapabilities(capabilities) {
    for (const [cap, value] of Object.entries(capabilities)) {
      if (!this.capabilitiesObj[cap]) this.capabilitiesObj[cap] = { value, lastUpdated: new Date(), title: cap };
    }
    this.capabilities = Object.keys(capabilities);
    this.emit('update', { capabilities: this.capabilities });
  }

  setAvailable(available) {
    this.available = available;
    this.emit('update', { available });
  }

  remove() {
    this.emit('delete');
  }
}

/**
 * Create the app with fake devices.
 * @returns {Promise<{ app, homey, devices, realtime, autocomplete, store }>}
 */
async function createApp({
  devices = [], zones = { z1: { name: 'Garage' } }, liveReport = null, store = {}, language = 'en',
  apps = {}, // id -> { id, name, state, enabled }; tests may change states later
  homeMeters = [], // the paired home meter devices (objects with report())
  dayDevices = [], // the paired "today's figures" devices (objects with report())
  userdataDir = 'no-such-folder', // the app's /userdata
} = {}) {
  const byId = Object.fromEntries(devices.map((d) => [d.id, d]));
  const apiCalls = { getDevices: 0 };
  currentApi = {
    devices: {
      getDevices: async () => {
        apiCalls.getDevices++;
        return byId;
      },
      getDevice: async ({ id }) => {
        if (!byId[id]) throw new Error(`Device not found: ${id}`);
        return byId[id];
      },
    },
    zones: { getZones: async () => zones },
    energy: { getLiveReport: async () => liveReport },
    apps: {
      getApps: async () => {
        if (apps.failNext) {
          apps.failNext = false;
          throw new Error('Not ready');
        }
        return Object.fromEntries(Object.entries(apps).filter(([, app]) => app && typeof app === 'object'));
      },
    },
  };

  const realtime = [];
  const flowTriggers = [];
  const autocomplete = {};
  // Flow cards, like Homey's: one object per card. Tests set `card.args` (the arguments the
  // user's flows use) and call `card.run(args)` for a condition.
  const flowCards = new Map();
  const flowCard = (id) => {
    if (!flowCards.has(id)) {
      const card = {
        args: [],
        runListener: null,
        listeners: {},
        registerRunListener(fn) { this.runListener = fn; return this; },
        getArgumentValues: async () => card.args,
        on(event, fn) { this.listeners[event] = fn; return this; },
        run: (args) => card.runListener(args, {}),
        trigger: async (tokens, state) => { flowTriggers.push({ id, tokens, ...(state ? { state } : {}) }); },
      };
      flowCards.set(id, card);
    }
    return flowCards.get(id);
  };
  const settingsWrites = [];
  const flowTokens = new Map();
  const timeouts = new Map(); // id -> fn; run with runTimeouts()
  const timeoutDelays = new Map(); // id -> the delay (ms) it was set with
  let nextTimeout = 1;
  const homey = {
    manifest: { id: 'io.github.marlark.housepulse', version: '1.0.0' },
    version: '12.2.0',
    // Homey's own events ('unload'): tests call `homey.listeners.unload()`.
    listeners: {},
    on(event, fn) { this.listeners[event] = fn; },
    platform: 'local',
    platformVersion: 2,
    settings: {
      get: (key) => (key in store ? JSON.parse(JSON.stringify(store[key])) : null),
      set: (key, value) => {
        settingsWrites.push(key);
        store[key] = JSON.parse(JSON.stringify(value));
      },
    },
    clock: { getTimezone: () => 'Europe/Stockholm' },
    geolocation: { getLatitude: () => 55.43, getLongitude: () => 13.82 },
    i18n: { getLanguage: () => language },
    api: { realtime: (event, data) => realtime.push({ event, data }) },
    flow: {
      getTriggerCard: flowCard,
      getConditionCard: flowCard,
      // Global flow tags: tests read `flowTokens.get(id).value`.
      createToken: async (id, options) => {
        const token = { ...options, async setValue(value) { this.value = value; } };
        flowTokens.set(id, token);
        return token;
      },
    },
    drivers: { getDriver: (id) => ({ getDevices: () => (id === 'day_figures' ? dayDevices : homeMeters) }) },
    dashboards: {
      getWidget: () => ({ registerSettingAutocompleteListener: (id, fn) => { autocomplete[id] = fn; } }),
    },
    // Timers never fire on their own: tests call app.onTick() / app.saveState() directly, and
    // runTimeouts() runs pending timeouts (regardless of their delay).
    setInterval: () => ({}),
    clearInterval: () => {},
    setTimeout: (fn, ms) => {
      const id = nextTimeout++;
      timeouts.set(id, fn);
      timeoutDelays.set(id, ms);
      return id;
    },
    clearTimeout: (id) => { timeouts.delete(id); timeoutDelays.delete(id); },
  };
  const runTimeouts = () => {
    const pending = [...timeouts.entries()];
    timeouts.clear();
    for (const [, fn] of pending) fn();
    return pending.length;
  };

  delete require.cache[require.resolve('../../app')];
  const HousePulseApp = require('../../app');
  const app = new HousePulseApp();
  app.homey = homey;
  app.userdataDir = userdataDir;
  homey.app = app; // like Homey: api.js reaches the app through homey.app
  await app.onInit();
  await flush();
  return {
    app, homey, devices: byId, realtime, autocomplete, store, settingsWrites, apiCalls, runTimeouts, pendingTimeouts: timeouts, timeoutDelays, flowTriggers, flowCard, flowTokens,
  };
}

/** Let pending promise chains (e.g. restoring sources after start) finish. */
async function flush() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

module.exports = { FakeDevice, createApp, flush };
