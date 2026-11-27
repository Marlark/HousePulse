'use strict';

/**
 * What the app works out over time from the followed devices (see lib/app/home.js): the hour's
 * power and the month's peaks, the grid voltage, and one row of figures per day for the history
 * widget.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const { voltageCapabilities } = require('../GridVoltage');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const {
  EVENTS, HOME_SETUP_SETTING, PEAKS_SETTING, VOLTAGE_SETTING, HISTORY_SETTING, CHARGE_SETTING, POWER_HISTORY_SETTING,
  MISSING_RETRY_MS,
} = require('./constants');

const MAX_HISTORY_DAYS = 30;
// A stored voltage older than this says nothing about the grid now.
const VOLTAGE_SEED_MAX_AGE_MS = 30 * 60 * 1000;
const gridKeyOf = (ids) => JSON.stringify([...ids].sort());

module.exports = {
  /** What is saved to storage (see saveState). */
  homeState() {
    return {
      [HOME_SETUP_SETTING]: this.homeSetup.toJSON(),
      [PEAKS_SETTING]: this.peaks.toJSON(),
      [VOLTAGE_SETTING]: this.voltage.toJSON(),
      [HISTORY_SETTING]: this.history.toJSON(),
      [CHARGE_SETTING]: this.charge.toJSON(),
      [POWER_HISTORY_SETTING]: this.powerHistory.toJSON(),
    };
  },

  /* ---------------- Power peaks ---------------- */

  updatePeaks(now = Date.now()) {
    const powers = this.homePowers(now);
    this.peaks.update(powers ? Math.max(0, powers.grid) : null, now);
  },

  /* ---------------- Grid voltage ---------------- */

  /**
   * Watch the device chosen for the grid voltage, which need not be a source of any widget role.
   * A device that can't be found is tried again every MISSING_RETRY_MS.
   */
  async ensureVoltageDevice(now = Date.now()) {
    const wanted = (this.homeSetup.config && this.homeSetup.config.voltageDevice) || null;
    const previous = this.voltageDeviceId;
    this.voltageDeviceId = wanted;
    if (previous && previous !== wanted) {
      const old = this.watchers.get(previous);
      if (old && old.voltageOnly && !old.sources.size) await this.destroyWatcher(previous);
      this.voltageTriedAt = 0;
    }
    if (!wanted || this.watchers.has(wanted) || now - (this.voltageTriedAt || 0) < MISSING_RETRY_MS) return;
    this.voltageTriedAt = now;
    await this.ensureWatcher(wanted);
    const watcher = this.watchers.get(wanted);
    if (!watcher) return;
    watcher.voltageOnly = true;
    this.voltageTriedAt = 0; // found: a reconnect may look for it again right away
  },

  /**
   * Listen to the phase voltages: of the chosen voltage meter, otherwise of the grid meter, and
   * when that has none, of the solar inverter's grid side.
   */
  ensureVoltage(now = Date.now()) {
    const { config } = this.homeSetup;
    const found = (sourceIds) => {
      const list = [];
      for (const deviceId of new Set(sourceIds.map((id) => EnergyRoles.parseSourceId(id).deviceId))) {
        const watcher = this.watchers.get(deviceId);
        if (!watcher || !watcher.device) continue;
        for (const capability of voltageCapabilities(watcher.device)) list.push({ watcher, capability });
      }
      return list;
    };
    let list = [];
    if (config && config.voltageDevice) {
      list = found([config.voltageDevice]);
    } else if (config) {
      list = found(config.grid);
      if (!list.length) list = found(config.solar);
    }

    const keys = new Set();
    for (const { watcher, capability } of list) {
      const key = EnergyRoles.makeSourceId(watcher.deviceId, capability);
      keys.add(key);
      const isNew = !this.voltageKeys.has(key) || !watcher.capabilityInstances.has(capability);
      this.ensureCapability(watcher, capability);
      if (!isNew) continue;
      const stored = watcher.device.capabilitiesObj && watcher.device.capabilitiesObj[capability];
      const measured = stored && stored.lastUpdated ? new Date(stored.lastUpdated).getTime() : NaN;
      if (now - measured <= VOLTAGE_SEED_MAX_AGE_MS) this.voltage.add(key, stored.value, Math.min(measured, now));
    }
    this.voltageKeys = keys;
  },

  /** A capability reported: take it if it is one of the grid voltages. */
  onVoltage(deviceId, capabilityId, value, now) {
    const key = EnergyRoles.makeSourceId(deviceId, capabilityId);
    if (!this.voltageKeys.has(key)) return;
    this.voltage.add(key, value, now);
    this.checkVoltageFlows(now);
    this.emitVoltage(now);
  },

  /** The voltage for a widget showing these grid sources, or null when it shows another meter. */
  voltageFor(gridIds, now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !Array.isArray(gridIds) || gridKeyOf(gridIds) !== gridKeyOf(config.grid)) return null;
    const voltage = this.voltage.get(now);
    return { gridKey: gridKeyOf(config.grid), ...(voltage || { current: null, max: null, maxAt: null }) };
  },

  /** Push the voltage to the widgets when a whole volt changed. */
  emitVoltage(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config) return;
    const payload = this.voltageFor(config.grid, now);
    const shown = JSON.stringify([payload.gridKey, payload.current && Math.round(payload.current), payload.max && Math.round(payload.max)]);
    if (shown === this.lastVoltageShown) return;
    this.lastVoltageShown = shown;
    this.homey.api.realtime(EVENTS.voltage, payload);
  },

  /* ---------------- Daily history ---------------- */

  /** Today's figures of the followed devices, counted like the widget's "Today" row. */
  todayFigures(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config) return null;
    const date = this.ledger.today(now);
    const total = (role) => FlowLogic.aggregateToday(role, config[role]
      .map((sourceId) => this.ledger.get(sourceId))
      .filter((today) => today && today.date === date)
      .map((today) => ({ today })), config.invert);
    const grid = total('grid');
    const solar = config.solar.length ? total('solar') : null;
    const ev = config.ev.length ? total('ev') : null;
    const split = this.homeSplit(now);
    const voltage = this.voltage.get(now);
    // Battery trade is counted moment by moment with the energy mix, so it needs solar too.
    const hasBatteryPower = config.battery.some((id) => {
      const watched = this.watchedSource(id);
      return Boolean(watched && watched.source.power);
    });
    const battery = split && hasBatteryPower ? split : null;
    return {
      batteryCharged: battery ? battery.batteryKwh : null,
      batteryFromGrid: battery ? Math.max(0, battery.batteryKwh - battery.batterySolarKwh) : null,
      batterySold: battery ? battery.batterySoldKwh : null,
      bought: grid ? grid.in : null,
      sold: grid ? grid.out : null,
      solar: solar ? solar.in + solar.out : null,
      ev: ev ? ev.in + ev.out : null,
      selfSufficiency: FlowLogic.selfSufficiencyToday(split),
      evSolarShare: split && split.evKwh >= 0.05 ? Math.min(1, split.evSolarKwh / split.evKwh) : null,
      maxVolts: voltage ? voltage.max : null,
    };
  },

  recordHistory(now = Date.now()) {
    if (this.isStarting) return;
    const figures = this.todayFigures(now);
    if (figures) this.history.record(this.ledger.today(now), figures);
  },

  /** Everything the history widget shows (see widgets/energy_history/api.js). */
  getHistory(now = Date.now()) {
    if (this.isStarting) return { starting: true, serverTime: now };
    this.recordHistory(now);
    const { config } = this.homeSetup;
    const { forecast, average } = this.peaks.status(now);
    return {
      starting: false,
      configured: Boolean(config),
      days: this.history.list(MAX_HISTORY_DAYS, this.ledger.today(now)),
      peaks: config ? { average, forecast, top: this.peaks.top(now) } : null,
      voltage: config ? this.voltage.get(now) : null,
      timeZone: this.homey.clock.getTimezone(),
      serverTime: now,
    };
  },
};
