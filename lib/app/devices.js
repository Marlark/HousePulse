'use strict';

/**
 * Access to Homey's Web API, and the device pickers and automatic suggestions in the widget settings.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const { HomeyAPI } = require('homey-api');
const EnergyRoles = require('../EnergyRoles');
const { voltageCapabilities } = require('../GridVoltage');
const { currentCapabilities } = require('../PhaseCurrent');
const {
  WIDGET_ID, MAX_AUTOCOMPLETE_RESULTS, DEVICE_CACHE_MS, NONE_ID, LABELS, SETTING_ROLES,
} = require('./constants');

module.exports = {
  labels() {
    return LABELS[this.homey.i18n.getLanguage()] || LABELS.en;
  }

  /* ------------------------------------------------------------------ */
  /* Debug helpers (no-ops unless running via `homey app run`)           */
  /* ------------------------------------------------------------------ */,

  /** Lazily create the Web API client so a temporary failure doesn't crash the app. */
  async getApi() {
    if (!this.apiPromise) {
      // Only clear the promise if it is still this one: a reset may have replaced it meanwhile.
      const promise = HomeyAPI.createAppAPI({ homey: this.homey }).catch((err) => {
        if (this.apiPromise === promise) this.apiPromise = null;
        throw err;
      });
      this.apiPromise = promise;
    }
    return this.apiPromise;
  },

  async getLiveReport() {
    try {
      const api = await this.getApi();
      return await api.energy.getLiveReport({});
    } catch (err) {
      this.debug('Live energy report not available:', err.message);
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Widget settings: device pickers and auto-suggestion                 */
  /* ------------------------------------------------------------------ */,

  registerAutocompleteListeners() {
    const widget = this.homey.dashboards.getWidget(WIDGET_ID);

    for (const [settingId, role] of Object.entries(SETTING_ROLES)) {
      widget.registerSettingAutocompleteListener(settingId, async (query) => {
        const results = await this.searchSources(query, role);
        this.debug(`Autocomplete ${settingId} query="${query}" → ${results.length} entr(ies)`);
        return results;
      });
    }
  },

  /**
   * Devices, zones and Homey's live report, cached for DEVICE_CACHE_MS. The pickers call this on
   * every keystroke and every widget start asks for suggestions; with 100+ devices fetching the
   * full list each time is wasted work for Homey. (Diagnostics always fetch fresh data.)
   */
  async getDevicesCached() {
    if (!this.deviceCache || Date.now() - this.deviceCache.at > DEVICE_CACHE_MS) {
      const api = await this.getApi();
      const cache = {
        at: Date.now(),
        promise: Promise.all([api.devices.getDevices(), api.zones.getZones(), this.getLiveReport()])
          .then(([devices, zones, liveReport]) => ({ devices, zones, liveReport })),
      };
      cache.promise.catch(() => {
        if (this.deviceCache === cache) this.deviceCache = null; // don't cache failures
      });
      this.deviceCache = cache;
    }
    return this.deviceCache.promise;
  },

  async searchSources(query, role) {
    const { devices, zones } = await this.getDevicesCached();
    const labels = this.labels();
    const needle = String(query || '').trim().toLowerCase();
    const matches = (text) => !needle || text.toLowerCase().includes(needle);

    const zoneName = (device) => (zones[device.zone] ? zones[device.zone].name : null);
    // The voltage and current meters are whole devices; the app picks their capabilities.
    const meterTypes = { voltage: [voltageCapabilities, 'V'], current: [currentCapabilities, 'A'] };
    const meterEntries = (device, [pick, unit]) => (pick(device).length ? [{
      id: device.id,
      name: device.name,
      description: [zoneName(device), unit].filter(Boolean).join(' — '),
      score: pick(device).length, // three phases first: likely the main meter
    }] : []);

    const entries = Object.values(devices)
      .filter((device) => !this.isOwnDevice(device))
      .flatMap((device) => (meterTypes[role] ? meterEntries(device, meterTypes[role]) : EnergyRoles.pickerEntries(device, role, {
        zoneName: zoneName(device),
        socOnlyLabel: labels.socOnly,
      })))
      .filter((entry) => matches(entry.name) || matches(entry.description))
      .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name))
      .slice(0, MAX_AUTOCOMPLETE_RESULTS)
      .map(({ id, name, description }) => ({ id, name, description }));

    const noneMatches = Object.values(LABELS).some((l) => matches(l.none));
    const none = noneMatches ? [{ id: NONE_ID, name: labels.none, description: labels.noneDescription }] : [];
    return none.concat(entries);
  },

  /** Suggested sources per role, for widgets that have no configuration yet. */
  async suggestSources() {
    // Devices and live report from the same moment, so the grid meter can be matched.
    const { devices, liveReport } = await this.getDevicesCached();
    const suggestion = EnergyRoles.suggest(Object.values(devices).filter((d) => !this.isOwnDevice(d)), liveReport);
    this.debug('Suggest for unconfigured widget:', JSON.stringify(suggestion));
    return { roles: suggestion };
  }

  /* ------------------------------------------------------------------ */
  /* Widget subscriptions                                                */
  /* ------------------------------------------------------------------ */,
};
