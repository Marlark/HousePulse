'use strict';

/**
 * What the app works out over time from the followed devices (see lib/app/home.js): the hour's
 * power and the month's peaks, the grid voltage and phase currents, and one row of figures per day
 * for the history widget.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const EnergyRoles = require('../EnergyRoles');
const { voltageCapabilities } = require('../GridVoltage');
const PhaseCurrent = require('../PhaseCurrent');

const { currentCapabilities } = PhaseCurrent;
const { batteryHealth } = require('../BatteryHealth');
const { KEEP_DAYS } = require('../DayHistory');
const { historyCsv } = require('../HistoryCsv');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const {
  EVENTS, HOME_SETUP_SETTING, PEAKS_SETTING, VOLTAGE_SETTING, HISTORY_SETTING, CHARGE_SETTING, POWER_HISTORY_SETTING,
  CURRENT_SETTING, MISSING_RETRY_MS,
} = require('./constants');

const MAX_HISTORY_DAYS = 30;
// The config's own meters, which need not be a source of any widget role.
const METER_SETTINGS = ['voltageDevice', 'currentDevice'];
// A stored voltage older than this says nothing about the grid now.
const VOLTAGE_SEED_MAX_AGE_MS = 30 * 60 * 1000;
const CURRENT_EMIT_MIN_MS = 3 * 1000;
const gridKeyOf = (ids) => JSON.stringify([...ids].sort());

module.exports = {
  /** What is saved to storage (see saveState). */
  homeState() {
    return {
      [HOME_SETUP_SETTING]: this.homeSetup.toJSON(),
      [PEAKS_SETTING]: this.peaks.toJSON(),
      [VOLTAGE_SETTING]: this.voltage.toJSON(),
      [CURRENT_SETTING]: this.phases.toJSON(),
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
   * Watch the devices chosen for the grid voltage and the phase currents, which need not be a
   * source of any widget role. A device that can't be found is tried again every
   * MISSING_RETRY_MS.
   */
  async ensureMeterDevices(now = Date.now()) {
    const config = this.homeSetup.config || {};
    const wanted = METER_SETTINGS.map((key) => config[key]).filter(Boolean);
    for (const [deviceId] of [...this.meterDevices]) {
      if (wanted.includes(deviceId)) continue;
      this.meterDevices.delete(deviceId);
      const old = this.watchers.get(deviceId);
      if (old && old.meterOnly && !old.sources.size) await this.destroyWatcher(deviceId);
    }
    await Promise.all([...new Set(wanted)].map((deviceId) => this.ensureMeterDevice(deviceId, now)));
  },

  async ensureMeterDevice(deviceId, now) {
    if (this.watchers.has(deviceId) || now - (this.meterDevices.get(deviceId) || 0) < MISSING_RETRY_MS) return;
    this.meterDevices.set(deviceId, now);
    await this.ensureWatcher(deviceId);
    const watcher = this.watchers.get(deviceId);
    if (!watcher) return;
    watcher.meterOnly = true;
    const health = this.health.get(deviceId);
    if (health && health.missingSince && watcher.device) {
      this.logEvent('device_back', watcher, { detail: `missing for ${Math.round((now - health.missingSince) / 60000)} min` });
      health.missingSince = null;
    }
    this.meterDevices.set(deviceId, 0); // found: a reconnect may look for it again right away
  },

  /**
   * The capabilities that `pick` finds on the devices of these sources: [{ watcher, capability }].
   */
  meterCapabilities(sourceIds, pick) {
    const list = [];
    for (const deviceId of new Set(sourceIds.map((id) => EnergyRoles.parseSourceId(id).deviceId))) {
      const watcher = this.watchers.get(deviceId);
      if (!watcher || !watcher.device) continue;
      for (const capability of pick(watcher.device)) list.push({ watcher, capability });
    }
    return list;
  },

  /**
   * Listen to these capabilities, and hand a newly listened one's stored value to `seed` unless
   * it is older than `maxAgeMs`. Returns the keys now read.
   */
  followCapabilities(list, known, maxAgeMs, seed, now) {
    const keys = new Set();
    for (const { watcher, capability } of list) {
      const key = EnergyRoles.makeSourceId(watcher.deviceId, capability);
      keys.add(key);
      const isNew = !known.has(key) || !watcher.capabilityInstances.has(capability);
      this.ensureCapability(watcher, capability);
      if (!isNew) continue;
      const stored = watcher.device.capabilitiesObj && watcher.device.capabilitiesObj[capability];
      const measured = stored && stored.lastUpdated ? new Date(stored.lastUpdated).getTime() : NaN;
      if (now - measured <= maxAgeMs) seed(key, capability, stored.value, Math.min(measured, now));
    }
    return keys;
  },

  /**
   * Listen to the phase voltages: of the chosen voltage meter, otherwise of the grid meter, and
   * when that has none, of the solar inverter's grid side.
   */
  ensureVoltage(now = Date.now()) {
    const { config } = this.homeSetup;
    const found = (sourceIds) => this.meterCapabilities(sourceIds, voltageCapabilities);
    let list = [];
    if (config && config.voltageDevice) {
      list = found([config.voltageDevice]);
    } else if (config) {
      list = found(config.grid);
      if (!list.length) list = found(config.solar);
    }
    this.voltageKeys = this.followCapabilities(list, this.voltageKeys, VOLTAGE_SEED_MAX_AGE_MS,
      (key, capability, value, ts) => this.voltage.add(key, value, ts), now);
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

  /* ---------------- Phase currents ---------------- */

  /**
   * Listen to the current per phase: of the chosen current meter; otherwise of the voltage meter
   * when it reports currents; otherwise of the grid meter. Unless chosen as the current meter,
   * never of a solar, EV or battery device: their current is not what goes through the main fuse.
   */
  ensureCurrent(now = Date.now()) {
    const { config } = this.homeSetup;
    const found = (sourceIds) => this.meterCapabilities(sourceIds, currentCapabilities);
    let list = [];
    if (config && config.currentDevice) {
      list = found([config.currentDevice]);
    } else if (config) {
      const others = [...config.solar, ...config.ev, ...config.battery]
        .map((id) => EnergyRoles.parseSourceId(id).deviceId);
      if (config.voltageDevice && !others.includes(config.voltageDevice)) list = found([config.voltageDevice]);
      if (!list.length) list = found(config.grid);
    }
    this.currentKeys = this.followCapabilities(list, this.currentKeys, PhaseCurrent.MAX_AGE_MS,
      (key, capability, value, ts) => this.phases.add(key, capability, value, ts), now);
    this.phases.retain(this.currentKeys);
  },

  /** A capability reported: take it if it is one of the phase currents. */
  onCurrent(deviceId, capabilityId, value, now) {
    const key = EnergyRoles.makeSourceId(deviceId, capabilityId);
    if (!this.currentKeys.has(key)) return;
    this.phases.add(key, capabilityId, value, now);
    this.checkCurrentFlows(now);
    this.emitCurrent(now);
  },

  /** The phase currents for a widget showing these grid sources, or null for another meter. */
  currentFor(gridIds, now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !Array.isArray(gridIds) || gridKeyOf(gridIds) !== gridKeyOf(config.grid)) return null;
    const current = this.phases.get(now);
    return {
      gridKey: gridKeyOf(config.grid), ...(current || {
        phases: [], max: null, maxPhase: null, maxAt: null,
      }),
    };
  },

  /** Push the currents to the widgets when a shown figure changed. */
  emitCurrent(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config) return;
    const payload = this.currentFor(config.grid, now);
    const shown = JSON.stringify([payload.gridKey, payload.phases.map((p) => [p.phase, Math.round(p.amps)]),
      payload.max && Math.round(payload.max)]);
    if (shown === this.lastCurrentShown) return;
    // Meters report currents all the time: at most one push every few seconds, and the
    // next report or tick sends what was held back.
    if (now - this.lastCurrentSentAt < CURRENT_EMIT_MIN_MS) return;
    this.lastCurrentShown = shown;
    this.lastCurrentSentAt = now;
    this.homey.api.realtime(EVENTS.current, payload);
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
    // What the battery's own meters (or its power) counted, for the battery health. Unlike the
    // trade figures below, it needs no solar. A battery with only a charge level has neither.
    const counted = config.battery.filter((id) => {
      const watched = this.watchedSource(id);
      return Boolean(watched && (watched.source.power || watched.source.meters.in || watched.source.meters.out));
    });
    // A second source may be there only for the charge level (it counts nothing).
    const stored = counted.length ? total('battery') : null;
    // Battery trade is counted moment by moment with the energy mix, so it needs solar too.
    const hasBatteryPower = config.battery.some((id) => {
      const watched = this.watchedSource(id);
      return Boolean(watched && watched.source.power);
    });
    const battery = split && hasBatteryPower ? split : null;
    return {
      batteryIn: stored ? stored.in : null,
      batteryOut: stored ? stored.out : null,
      batterySoc: this.batterySoc(),
      batteryCharged: battery ? battery.batteryKwh : null,
      batteryFromGrid: battery ? Math.max(0, battery.batteryKwh - battery.batterySolarKwh) : null,
      batterySold: battery ? battery.batterySoldKwh : null,
      batteryToHome: battery ? battery.batteryHomeKwh : null,
      batteryToEv: battery && config.ev.length ? battery.batteryEvKwh : null,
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
    this.updateDayDevices(figures, now);
  },

  /** Everything the battery flow widget shows (see widgets/battery_flow/api.js). */
  getBatteryFlow(now = Date.now()) {
    if (this.isStarting) return { starting: true, serverTime: now };
    this.recordHistory(now);
    const { config } = this.homeSetup;
    const split = this.homeSplit(now); // null without solar
    const batteries = config ? config.battery.map((id) => this.watchedSource(id)) : [];
    return {
      starting: false,
      hasBattery: batteries.length > 0,
      // The flows are counted from power: without any power value there will never be figures.
      noPower: batteries.length > 0 && batteries.every((watched) => watched && !watched.source.power),
      hasSolar: Boolean(config && config.solar.length),
      days: this.history.list(MAX_HISTORY_DAYS, this.ledger.today(now)).map(({
        date, batteryCharged, batteryFromGrid, batteryToHome, batteryToEv, batterySold, complete,
      }) => ({
        date, batteryCharged, batteryFromGrid, batteryToHome, batteryToEv, batterySold, complete,
      })),
      soc: this.batterySoc(),
      solarShare: split && split.batteryShareKnown ? split.batterySolarShare : null,
      serverTime: now,
    };
  },

  /** All stored days as a CSV file, for the settings page. */
  getHistoryCsv(now = Date.now()) {
    this.recordHistory(now);
    const today = this.ledger.today(now);
    const result = historyCsv(this.history.list(KEEP_DAYS, today), today);
    return { filename: `housepulse-history-${today}.csv`, ...result };
  },

  /** Efficiency and cycles from the finished days, or null without a followed battery. */
  batteryHealth(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !config.battery.length) return null;
    const finished = this.history.list(KEEP_DAYS, this.ledger.today(now)).slice(0, -1);
    return batteryHealth(finished, config.batteryCapacity || null);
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
      current: config ? this.phases.get(now) : null,
      battery: this.batteryHealth(now),
      timeZone: this.homey.clock.getTimezone(),
      serverTime: now,
    };
  },
};
