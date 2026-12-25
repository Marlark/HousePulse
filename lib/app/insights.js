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
const { historyCsv, parseHistoryCsv } = require('../HistoryCsv');
const { buildBackup, parseBackup, restoreBackup } = require('../Backup');
const { evReport } = require('../EvReport');
const { weekCompare } = require('../WeekCompare');
const { hasOwnProduction, MAX_POWER_AGE_MS } = require('../SolarSplit');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const {
  EVENTS, HOME_SETUP_SETTING, PEAKS_SETTING, VOLTAGE_SETTING, HISTORY_SETTING, CHARGE_SETTING, POWER_HISTORY_SETTING,
  CURRENT_SETTING, MISSING_RETRY_MS, CHARGE_LOG_SETTING, PERIOD_TOTALS_SETTING, BATTERY_NIGHT_SETTING,
  DAY_PEAKS_SETTING, DAY_GAPS_SETTING, DAY_SNAPSHOTS_SETTING, CAPACITY_SETTING, BASE_LOAD_SETTING, PHASE_HISTORY_SETTING, DAY_CURVE_SETTING, RECORDS_SETTING, BASE_ALARM_SETTING, SUMMARY_DAY_SETTING, FLOW_MEMORY_SETTING, FREE_CURRENT_TOKEN, FREE_CURRENT_TITLE,
  FREE_CURRENT_MAX_AGE_MS, FREE_CURRENT_STEADY_MAX_AGE_MS, FREE_CURRENT_RAISE_MIN_MS, OFF_GRID_W,
  BATTERY_EMPTY_PCT, BATTERY_RESERVE_MARGIN_PCT,
} = require('./constants');

const MAX_HISTORY_DAYS = 30;
// The history and battery widgets ask once a minute. An answer is kept this long, so several
// dashboards (or wall tablets) showing them share the work. It is also dropped at every tick.
const ANSWER_CACHE_MS = 30 * 1000;
// recordHistory() ran this recently (the tick runs it every minute): a widget call need not.
const RECORD_FRESH_MS = 30 * 1000;
// Today's highest use is an average over this long (see tickDayPeaks).
const USE_PEAK_MS = 5 * 60 * 1000;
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
      [CHARGE_LOG_SETTING]: this.chargeLog.toJSON(),
      [PERIOD_TOTALS_SETTING]: this.periodTotals.toJSON(),
      [BATTERY_NIGHT_SETTING]: this.batteryNight.toJSON(),
      [DAY_PEAKS_SETTING]: this.dayPeaks.toJSON(),
      [DAY_GAPS_SETTING]: this.dayGaps.toJSON(),
      [DAY_SNAPSHOTS_SETTING]: this.daySnapshots.toJSON(),
      [CAPACITY_SETTING]: this.batteryCapacity.toJSON(),
      [BASE_LOAD_SETTING]: this.baseLoad.toJSON(),
      [PHASE_HISTORY_SETTING]: this.phaseHistory.toJSON(),
      [DAY_CURVE_SETTING]: this.dayCurve.toJSON(),
      [RECORDS_SETTING]: this.records.toJSON(),
      [BASE_ALARM_SETTING]: this.baseAlarm,
      [SUMMARY_DAY_SETTING]: this.summaryDay,
      [FLOW_MEMORY_SETTING]: {
        thresholds: this.thresholds.toJSON(),
        peakHours: [...this.peakHours],
        solarStopped: this.solarDropout.toJSON(),
        silent: this.silences(),
      },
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
      // What the listener starts from, so the health check can notice updates it misses.
      if (stored && !watcher.received.has(capability)) watcher.received.set(capability, { value: stored.value, at: now, seeded: true });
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
    this.sendRealtime('realtimeVoltage', EVENTS.voltage, payload);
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
      const others = [...config.solar, ...(config.other || []), ...config.ev, ...config.battery]
        .map((id) => EnergyRoles.parseSourceId(id).deviceId);
      if (config.voltageDevice && !others.includes(config.voltageDevice)) list = found([config.voltageDevice]);
      if (!list.length) list = found(config.grid);
    }
    this.currentKeys = this.followCapabilities(list, this.currentKeys, PhaseCurrent.STEADY_MAX_AGE_MS,
      (key, capability, value, ts) => this.phases.add(key, capability, value, ts), now);
    this.phases.retain(this.currentKeys);
  },

  /** A capability reported: take it if it is one of the phase currents. */
  onCurrent(deviceId, capabilityId, value, now) {
    const key = EnergyRoles.makeSourceId(deviceId, capabilityId);
    if (!this.currentKeys.has(key)) return;
    this.phases.add(key, capabilityId, value, now);
    this.checkCurrentFlows(now);
    this.updateFreeCurrent(now);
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
    this.sendRealtime('realtimeCurrent', EVENTS.current, payload);
  },

  /* ---------------- Free current on the main fuse ---------------- */

  /**
   * Amps left on the most loaded phase, rounded down, or null. Careful on purpose, since a flow
   * may raise a charger's current with it: L1, L2 and L3 all need a recent value (one value, a
   * sum or an average could hide a full phase; a phase that has not changed counts for up to
   * FREE_CURRENT_STEADY_MAX_AGE_MS while its meter reports another phase), and unless the user chose the current meter, it
   * must not also be the solar or battery device (its current is not the main fuse's). Never
   * the EV charger.
   */
  freeCurrent(now = Date.now()) {
    const { config } = this.homeSetup;
    const fuse = this.homeSetup.mainFuse(now);
    if (!config || !fuse) return null;
    // A charger is refused also when chosen: more current to the car would then show as more room.
    const others = [...config.ev, ...(config.currentDevice ? [] : [...config.solar, ...(config.other || []), ...config.battery])]
      .map((id) => EnergyRoles.parseSourceId(id).deviceId);
    const phases = new Set();
    let highest = 0;
    // Meters that write a value only when it changes: a steady phase counts a little longer, as
    // long as the same meter has just reported another phase.
    const reporting = new Set();
    for (const key of this.currentKeys) {
      const value = this.phases.values.get(key);
      if (value && ['L1', 'L2', 'L3'].includes(value.phase) && now - value.ts <= FREE_CURRENT_MAX_AGE_MS) reporting.add(EnergyRoles.parseSourceId(key).deviceId);
    }
    for (const key of this.currentKeys) {
      const { deviceId } = EnergyRoles.parseSourceId(key);
      const value = this.phases.values.get(key);
      const watcher = this.watchers.get(deviceId);
      if (others.includes(deviceId)) return null;
      const health = this.health.get(deviceId);
      if (health && health.missingSince) return null;
      if (!value || !watcher || !watcher.available) return null;
      const age = now - value.ts;
      if (age > FREE_CURRENT_MAX_AGE_MS && !(age <= FREE_CURRENT_STEADY_MAX_AGE_MS && reporting.has(deviceId))) return null;
      phases.add(value.phase);
      highest = Math.max(highest, value.amps);
    }
    if (!['L1', 'L2', 'L3'].every((phase) => phases.has(phase))) return null;
    return Math.max(0, Math.floor(fuse - highest));
  },

  /** The global flow tag with the free current. A tag can't be empty: unknown is 0 A. */
  createFreeCurrentToken() {
    const language = this.homey.i18n.getLanguage();
    this.freeCurrentSent = 0;
    this.freeCurrentRaise = null;
    this.homey.flow.createToken(FREE_CURRENT_TOKEN, {
      type: 'number', title: FREE_CURRENT_TITLE[language] || FREE_CURRENT_TITLE.en, value: 0,
    }).then((token) => {
      this.freeCurrentToken = token;
      this.updateFreeCurrent();
    }).catch((err) => this.error('Could not create the free current tag:', err.message));
  },

  updateFreeCurrent(now = Date.now()) {
    if (!this.freeCurrentToken) return;
    const free = this.isStarting ? null : this.freeCurrent(now);
    const amps = free === null ? 0 : free;
    this.expireFreeCurrent(free, now);
    // Less room is told at once. More room only after it has lasted, as the lowest seen.
    if (amps <= this.freeCurrentSent) {
      this.freeCurrentRaise = null;
      if (amps < this.freeCurrentSent) this.setFreeCurrent(amps);
      return;
    }
    const raise = this.freeCurrentRaise;
    this.freeCurrentRaise = { since: raise ? raise.since : now, amps: raise ? Math.min(raise.amps, amps) : amps };
    if (now - this.freeCurrentRaise.since < FREE_CURRENT_RAISE_MIN_MS) return;
    this.setFreeCurrent(this.freeCurrentRaise.amps);
    this.freeCurrentRaise = null;
  },

  setFreeCurrent(amps) {
    this.freeCurrentSent = amps;
    this.freeCurrentToken.setValue(amps).catch((err) => this.error('Could not set the free current tag:', err.message));
  },

  /** A meter that goes silent must not leave its last room in the tag until the next tick. */
  expireFreeCurrent(free, now) {
    this.homey.clearTimeout(this.freeCurrentTimer);
    this.freeCurrentTimer = null;
    if (free === null) return;
    // Check again at the next moment a phase can stop counting: when a value passes either limit.
    const moments = [];
    for (const key of this.currentKeys) {
      const { ts } = this.phases.values.get(key);
      for (const limit of [FREE_CURRENT_MAX_AGE_MS, FREE_CURRENT_STEADY_MAX_AGE_MS]) {
        if (ts + limit + 1000 > now) moments.push(ts + limit + 1000);
      }
    }
    if (!moments.length) return;
    this.freeCurrentTimer = this.homey.setTimeout(() => this.updateFreeCurrent(), Math.max(1000, Math.min(...moments) - now));
  },

  /** When the app stops, nobody keeps the tag current. */
  clearFreeCurrent() {
    this.homey.clearTimeout(this.freeCurrentTimer);
    if (this.freeCurrentToken) this.setFreeCurrent(0);
    this.freeCurrentToken = null;
  },

  /* ---------------- Today's peaks ---------------- */

  /** The followed devices, as a key: other devices start peaks and comparisons over. */
  followedKey() {
    const { config } = this.homeSetup;
    return JSON.stringify([...['grid', 'solar', 'ev', 'battery'].map((role) => config[role]), config.invert,
      ...(config.other ? [config.other] : [])]);
  },

  addDayPeak(kind, watts, now) {
    this.dayPeaks.add(kind, watts, { key: this.followedKey(), date: this.ledger.today(now) }, now);
  },

  /**
   * No possibly old values in a role: every source with a power value has reported since the app
   * started, or its stored value is near 0 (an idle charger doesn't report, see meterInput).
   */
  isReportedLive(role) {
    return (this.homeSetup.config[role] || []).every((sourceId) => {
      const watched = this.watchedSource(sourceId);
      if (!watched) return false;
      // A battery chosen only for its charge level has no power to count.
      if (!watched.source.power) return true;
      const received = watched.watcher.received.get(watched.source.power);
      return Boolean(received && (!received.seeded || Math.abs(received.value) < FlowLogic.IDLE_THRESHOLD_W));
    });
  },

  /** Solar and bought power, from the live values. */
  updateDayPeaks(now = Date.now()) {
    const powers = this.homePowers(now);
    if (!powers) return;
    if (this.isReportedLive('grid')) this.addDayPeak('import', Math.max(0, powers.grid), now);
    if (powers.solar !== null && !this.isNight(now) && this.isReportedLive('solar')) this.addDayPeak('solar', powers.solar, now);
  },

  /**
   * Use (home + EV) as an average over USE_PEAK_MS, from a running energy count. Not from single
   * readings: meters report at different moments, which makes short false peaks in a calculated
   * figure, a few kW when a large battery starts or stops. Averaging makes them small.
   */
  tickDayPeaks(now = Date.now()) {
    if (this.isStarting || !this.homeSetup.config) return;
    // Stored values from before a restart may be old.
    const live = ['grid', 'solar', 'other', 'ev', 'battery'].every((role) => this.isReportedLive(role));
    const split = this.homeSplit(now);
    let sample = null;
    if (split) {
      sample = { kwh: split.useKwh };
    } else {
      // Without solar there are no totals: count one reading per minute.
      const powers = this.completePowers(['grid', 'solar', 'ev', 'battery'], now);
      const last = (this.useSamples || []).at(-1);
      if (powers) {
        const watts = Math.max(0, FlowLogic.calcHome(powers) + (powers.ev || 0));
        sample = { kwh: (last ? last.kwh + (watts * (now - last.at)) / 3.6e9 : 0) };
      }
    }
    if (!sample || !live) {
      this.useSamples = [];
      return;
    }
    Object.assign(sample, { key: this.followedKey(), date: this.ledger.today(now), at: now });
    const previous = (this.useSamples || []).at(-1);
    // A gap, a new day or other devices start the average over.
    const joined = previous && previous.key === sample.key && previous.date === sample.date && now - previous.at <= 3 * 60 * 1000;
    const samples = [...(joined ? this.useSamples : []), sample];
    while (samples.length > 1 && now - samples[1].at >= USE_PEAK_MS) samples.shift();
    this.useSamples = samples;
    const ms = now - samples[0].at;
    if (ms >= USE_PEAK_MS) this.addDayPeak('use', ((sample.kwh - samples[0].kwh) * 3.6e9) / ms, now);
  },

  /* ---------------- Data quality ---------------- */

  /**
   * Is something missing right now: no recent grid value, or a followed device unavailable or
   * gone? Other values are not judged by age: many devices only report changes.
   */
  tickDayGaps(now = Date.now()) {
    if (this.isStarting || !this.homeSetup.config) return;
    const gone = this.homeSetup.sourceIds().some((sourceId) => {
      const watched = this.watchedSource(sourceId);
      return !watched || !watched.watcher.available;
    });
    const { batteryReserve } = this.homeSetup.config;
    const soc = this.homeSetup.config.battery.length ? this.batterySoc() : null;
    this.dayGaps.tick(gone || !this.homePowers(now), now, {
      offGrid: this.offGrid(now),
      // Many batteries report their level only when it changes: the last value holds (batterySoc).
      low: batteryReserve && soc !== null ? soc < batteryReserve : null,
      soc,
    });
    // Without a reserve level, "empty" is the same level as for the battery-idle card.
    const emptyAt = batteryReserve ? batteryReserve + BATTERY_RESERVE_MARGIN_PCT : BATTERY_EMPTY_PCT;
    this.batteryNight.tick(soc === null ? null : soc <= emptyAt, now, this.localClock(now));
  },

  /**
   * The followed home battery's charge level and kWh meters, for the capacity estimate, or null.
   * Only one battery device, with a "charged" kWh meter of its own (several batteries would mix).
   */
  batteryReading() {
    const { config } = this.homeSetup;
    if (!config || !config.battery.length) return null;
    const batteries = config.battery.map((id) => this.watchedSource(id));
    if (batteries.some((watched) => !watched || !watched.watcher.available)) return null;
    if (new Set(batteries.map((watched) => watched.watcher.deviceId)).size !== 1) return null;
    const metered = batteries.find((watched) => watched.source.meters && watched.source.meters.in);
    if (!metered) return null;
    const value = (cap) => {
      const last = cap ? metered.watcher.received.get(cap) : null;
      return last && typeof last.value === 'number' ? last.value : null;
    };
    return { soc: this.batterySoc(), charged: value(metered.source.meters.in) };
  },

  /** Once a minute: follow the battery's charges for the capacity estimate. */
  tickBatteryCapacity(now = Date.now()) {
    // No battery followed, e.g. another widget took over for a while: keep the estimates.
    if (this.isStarting || !this.homeSetup.config || !this.homeSetup.config.battery.length) return;
    this.batteryCapacity.follow(JSON.stringify(this.homeSetup.config.battery));
    const estimate = this.batteryCapacity.update(this.batteryReading(), now);
    if (estimate !== null) this.debug(`Battery capacity estimated from a charge: ${estimate} kWh`);
  },

  /**
   * The home buys (almost) no power from the grid now: true / false, or null when that is not
   * known, or not counted because there is no solar or home battery to run the home on.
   * Many grid meters only report changes, so an older grid value counts (see MAX_POWER_AGE_MS).
   */
  offGrid(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || (!hasOwnProduction(config) && !config.battery.length)) return null;
    const powers = this.homePowers(now, MAX_POWER_AGE_MS);
    return powers ? powers.grid <= OFF_GRID_W : null;
  },

  /* ---------------- Yesterday at the same time ---------------- */

  /** Minutes since midnight in Homey's time zone. */
  minuteOfDay(now) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: this.homey.clock.getTimezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(now));
    const part = (type) => Number(parts.find((p) => p.type === type).value);
    return part('hour') * 60 + part('minute');
  },

  snapshotTime(now) {
    return { date: this.ledger.today(now), minute: this.minuteOfDay(now), key: this.followedKey() };
  },

  /** Yesterday's totals at this time of day, for a widget showing the followed devices. */
  yesterdayFor(roles, now = Date.now()) {
    if (!this.followsRoles(roles)) return null;
    return this.daySnapshots.at(this.snapshotTime(now));
  },

  /** Does a widget with these roles show the devices the month totals and comparisons count? */
  followsRoles(roles) {
    const { config } = this.homeSetup;
    if (!config || !roles) return false;
    return ['grid', 'solar', 'ev']
      .every((role) => Array.isArray(roles[role]) && gridKeyOf(roles[role]) === gridKeyOf(config[role]));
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
      // Once in the day's row it stays: after a power cut the saved night may be only part of it.
      baseLoad: (this.history.days.get(date) || {}).baseLoad ?? this.baseLoad.figure(this.localClock(now)),
      gapMinutes: this.dayGaps.minutes(date),
      ...this.nightFigures(date, now),
      gridRewardMinutes: this.steeredToday(date),
      ...this.dayGaps.figures(date),
    };
  },

  /**
   * Energy of a day that ended which its row does not have (see EnergyLedger.onLate): add it to
   * that day, and to its month and year.
   */
  addLateEnergy(sourceId, dir, kwh, date) {
    const { config } = this.homeSetup;
    if (!config) return;
    // The history's fields per role and meter direction, counted like todayFigures().
    const fields = {
      grid: { in: 'bought', out: 'sold' },
      solar: { in: 'solar', out: 'solar' },
      ev: { in: 'ev', out: 'ev' },
      battery: { in: 'batteryIn', out: 'batteryOut' },
    };
    const today = this.ledger.get(sourceId);
    const metered = (key) => Boolean(today) && today[`${key}Source`] === 'meter';
    const other = dir === 'in' ? 'out' : 'in';
    const figures = {};
    for (const [role, byDir] of Object.entries(fields)) {
      if (!config[role].includes(sourceId)) continue;
      // Like FlowLogic.aggregateToday: with an inverted sign, what was counted from power belongs
      // to the other direction, and is unknown when that one has a meter.
      const flip = (role === 'grid' || role === 'battery') && config.invert && config.invert[role] && !metered(dir);
      if (!flip) figures[byDir[dir]] = kwh;
      else if (!metered(other)) figures[byDir[other]] = kwh;
    }
    const added = this.history.addLate(date, figures);
    if (!added) return;
    this.periodTotals.addLate(date, added);
    this.answerCache = null;
    // At once: the meter reading, the day and the totals must not be saved apart, or a restart
    // could add this energy a second time.
    this.saveState();
  },

  /** The day's minutes under Grid Rewards. The stored figure stays if the curve started over. */
  steeredToday(date) {
    const known = [(this.history.days.get(date) || {}).gridRewardMinutes, this.dayCurve.steeredMinutes(date)]
      .filter((minutes) => typeof minutes === 'number');
    return known.length ? Math.max(...known) : null;
  },

  /** The night that ended on the morning of `date`. A stored answer stays after the next night began. */
  nightFigures(date, now) {
    const row = this.history.days.get(date) || {};
    const night = this.batteryNight.figures(date, this.localClock(now));
    return { nightLasted: row.nightLasted ?? night.nightLasted, nightEmptyAt: row.nightEmptyAt ?? night.nightEmptyAt };
  },

  /** An answer built at most ANSWER_CACHE_MS ago for the same key, or a new one. */
  cachedAnswer(key, now, build) {
    const hit = this.answerCache && this.answerCache.get(key);
    if (hit && now >= hit.at && now - hit.at < ANSWER_CACHE_MS) {
      this.metrics.count('answerCacheHits');
      return hit.value;
    }
    const value = build();
    // After building: building may record the history, which drops the kept answers.
    if (!this.answerCache) this.answerCache = new Map();
    this.answerCache.set(key, { at: now, value });
    return value;
  },

  /** recordHistory(), unless the tick did it a moment ago. */
  recordHistoryIfStale(now) {
    if (this.lastRecordedAt !== undefined && now >= this.lastRecordedAt && now - this.lastRecordedAt < RECORD_FRESH_MS) return;
    this.recordHistory(now);
  },

  recordHistory(now = Date.now()) {
    if (this.isStarting) return;
    this.lastRecordedAt = now;
    this.answerCache = null; // new figures: the kept answers are out of date
    const figures = this.todayFigures(now);
    if (figures) {
      this.history.record(this.ledger.today(now), figures);
      this.ledger.markRecorded(this.ledger.today(now));
      this.daySnapshots.record(this.snapshotTime(now), figures);
    }
    // Also without figures now: days stored earlier may still have to be added.
    this.periodTotals.fold(this.history.days, this.ledger.today(now));
    this.foldRecords(now);
    this.updateDayDevices(figures, now);
  },

  /**
   * This month's and this year's kWh for a widget showing the followed grid meter, solar and EV
   * chargers, or null (the totals are counted for those devices only).
   */
  periodsFor(roles, now = Date.now()) {
    if (!this.followsRoles(roles)) return null;
    return this.periodTotals.current(this.ledger.today(now), this.todayFigures(now));
  },

  /** Everything the battery flow widget shows (see widgets/battery_flow/api.js). */
  getBatteryFlow(now = Date.now()) {
    this.metrics.count('batteryFlowCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    return this.cachedAnswer('batteryFlow', now, () => this.buildBatteryFlow(now));
  },

  buildBatteryFlow(now) {
    this.recordHistoryIfStale(now);
    const { config } = this.homeSetup;
    const split = this.homeSplit(now); // null without solar
    const batteries = config ? config.battery.map((id) => this.watchedSource(id)) : [];
    return {
      starting: false,
      hasBattery: batteries.length > 0,
      // The flows are counted from power: without any power value there will never be figures.
      noPower: batteries.length > 0 && batteries.every((watched) => watched && !watched.source.power),
      hasSolar: Boolean(config && hasOwnProduction(config)), // its flows count all own production
      days: this.history.list(MAX_HISTORY_DAYS, this.ledger.today(now)).map(({
        date, batteryCharged, batteryFromGrid, batteryToHome, batteryToEv, batterySold, complete, gridRewardMinutes,
      }) => ({
        date, batteryCharged, batteryFromGrid, batteryToHome, batteryToEv, batterySold, complete, gridRewardMinutes,
      })),
      soc: this.batterySoc(),
      solarShare: split && split.batteryShareKnown ? split.batterySolarShare : null,
      serverTime: now,
    };
  },

  /** For the settings page: forget the records of the Records widget. */
  resetRecords(now = Date.now()) {
    if (this.isStarting) throw new Error('HousePulse is still starting');
    this.records.reset(this.ledger.today(now));
    this.answerCache = null;
    this.saveState(); // at once, so a restart does not bring them back
    this.log('Records reset');
    return { ok: true };
  },

  /** Days, month and year totals and records in one file, for the settings page. */
  getBackup(now = Date.now()) {
    if (this.isStarting) throw new Error('HousePulse is still starting');
    this.recordHistory(now);
    return {
      filename: `housepulse-backup-${this.ledger.today(now)}.json`,
      backup: buildBackup({ history: this.history, totals: this.periodTotals, records: this.records }, now),
    };
  },

  /** Add a file made by getBackup(). With `dryRun` the answer only says what would be added. */
  restoreBackupText(text, { dryRun = true, now = Date.now() } = {}) {
    if (this.isStarting) throw new Error('HousePulse is still starting');
    const backup = parseBackup(text);
    if (!backup.ok) return backup;
    const result = restoreBackup(backup, { history: this.history, totals: this.periodTotals, records: this.records }, this.ledger.today(now), { dryRun });
    if (!dryRun) {
      this.answerCache = null;
      this.saveState();
      this.log(`Backup restored: ${result.days} days, ${result.months} months, ${result.records} records`);
    }
    return { ok: true, dryRun, ...result };
  },

  /** All stored days as a CSV file, for the settings page. */
  getHistoryCsv(now = Date.now()) {
    this.recordHistory(now);
    const today = this.ledger.today(now);
    const result = historyCsv(this.history.list(KEEP_DAYS, today), today);
    return { filename: `housepulse-history-${today}.csv`, ...result };
  },

  /**
   * Read a CSV file made by getHistoryCsv() and add its days. The file is checked whole first, and a
   * day that is stored already is never changed (see DayHistory.importDays). With `dryRun` nothing
   * is stored: the answer says what would be added.
   * @returns {{ ok: boolean, error?: string, problems?: object[], dryRun?: boolean, added?: number }}
   */
  importHistoryCsv(text, { dryRun = true, now = Date.now() } = {}) {
    const parsed = parseHistoryCsv(text);
    if (!parsed.ok) return parsed;
    const today = this.ledger.today(now);
    const { dates, ...result } = this.history.importDays(parsed.rows, today, { dryRun });
    if (!dryRun && result.added) {
      this.answerCache = null; // new days: the kept answers are out of date
      // In this order: fold() moves `through` on, and addEarlier() would then add its days again.
      this.periodTotals.addEarlier(this.history.days, dates); // days up to the last one counted
      this.periodTotals.fold(this.history.days, today); // and those after it
      this.records.fold(this.history.days, today);
      this.saveState();
      this.log(`History import: ${result.added} days (${result.from} to ${result.to})`);
    }
    return { ok: true, dryRun, ...result };
  },

  /** Efficiency and cycles from the finished days, or null without a followed battery. */
  batteryHealth(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !config.battery.length) return null;
    const finished = this.history.list(KEEP_DAYS, this.ledger.today(now)).slice(0, -1);
    return batteryHealth(finished, config.batteryCapacity || null);
  },

  /** Everything the history widget shows (see widgets/energy_history/api.js). */
  getHistory(now = Date.now(), { days } = {}) {
    this.metrics.count('historyCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    // Only the days the widget shows (its own setting): 7 or 30. Anything else gets all of them.
    const count = Number.isInteger(days) && days >= 1 && days <= MAX_HISTORY_DAYS ? days : MAX_HISTORY_DAYS;
    return this.cachedAnswer(`history|${count}`, now, () => this.buildHistory(now, count));
  },

  buildHistory(now, count) {
    this.recordHistoryIfStale(now);
    const { config } = this.homeSetup;
    const { forecast, average } = this.peaks.status(now);
    return {
      starting: false,
      configured: Boolean(config),
      days: this.history.list(count, this.ledger.today(now)),
      peaks: config ? { average, forecast, top: this.peaks.top(now) } : null,
      voltage: config ? this.voltage.get(now) : null,
      dayPeaks: config ? this.dayPeaks.get(this.followedKey(), this.ledger.today(now)) : null,
      current: config ? this.phases.get(now) : null,
      battery: this.batteryHealth(now),
      charges: config && config.ev.length ? this.chargeLog.list() : [],
      ...(config && config.other ? { otherProduction: true } : {}),
      // These two look at all stored days, not only the ones the widget shows.
      months: config ? this.periodTotals.list(this.ledger.today(now), this.todayFigures(now)) : [],
      weekCompare: weekCompare(this.history.list(KEEP_DAYS, this.ledger.today(now)), this.ledger.today(now)),
      evReport: config && config.ev.length
        ? evReport(this.history.list(KEEP_DAYS, this.ledger.today(now)), this.ledger.today(now)) : null,
      timeZone: this.homey.clock.getTimezone(),
      serverTime: now,
    };
  },
};
