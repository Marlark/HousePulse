'use strict';

const Homey = require('homey');
const StopFile = require('./lib/StopFile');
const EnergyLedger = require('./lib/EnergyLedger');
const SolarSplit = require('./lib/SolarSplit');
const EventLog = require('./lib/EventLog');
const Metrics = require('./lib/Metrics');
const HomeSetup = require('./lib/HomeSetup');
const PowerPeaks = require('./lib/PowerPeaks');
const GridVoltage = require('./lib/GridVoltage');
const PhaseCurrent = require('./lib/PhaseCurrent');
const SolarDropout = require('./lib/SolarDropout');
const BatteryCapacity = require('./lib/BatteryCapacity');
const BaseLoad = require('./lib/BaseLoad');
const DayCurve = require('./lib/DayCurve');
const Records = require('./lib/Records');
const DayHistory = require('./lib/DayHistory');
const ThresholdWatch = require('./lib/ThresholdWatch');
const ChargeSession = require('./lib/ChargeSession');
const PowerHistory = require('./lib/PowerHistory');
const ChargeLog = require('./lib/ChargeLog');
const PeriodTotals = require('./lib/PeriodTotals');
const BatteryNight = require('./lib/BatteryNight');
const DayPeaks = require('./lib/DayPeaks');
const DayGaps = require('./lib/DayGaps');
const DaySnapshots = require('./lib/DaySnapshots');
const {
  MAX_SOURCES_PER_INSTANCE, MAX_SOURCE_ID_LENGTH, INSTANCE_TTL_MS, SOURCE_RETENTION_MS,
  TICK_INTERVAL_MS, SAVE_INTERVAL_MS, HOURLY_SAVE_KEYS, HOURLY_SAVE_MS, CURVE_SAVE_KEYS, CURVE_SAVE_MS, MAX_RECENT_ERRORS, HOUR_MS, EVENT_LOG_SETTING, DEBUG_ENABLED,
  DEBUG_STATUS_INTERVAL_MS, NONE_ID, HOME_SETUP_SETTING, PEAKS_SETTING, VOLTAGE_SETTING, HISTORY_SETTING,
  CHARGE_SETTING, POWER_HISTORY_SETTING, CURRENT_SETTING, CHARGE_LOG_SETTING, PERIOD_TOTALS_SETTING, BATTERY_NIGHT_SETTING,
  DAY_PEAKS_SETTING, DAY_GAPS_SETTING, DAY_SNAPSHOTS_SETTING, CAPACITY_SETTING, BASE_LOAD_SETTING, PHASE_HISTORY_SETTING, DAY_CURVE_SETTING, RECORDS_SETTING, BASE_ALARM_SETTING, SUMMARY_DAY_SETTING, FLOW_MEMORY_SETTING, STOPPED_SETTING,
} = require('./lib/app/constants');

// The app's methods, one module per responsibility (see the header of each file).
const PARTS = [
  require('./lib/app/startup'),
  require('./lib/app/devices'),
  require('./lib/app/watchers'),
  require('./lib/app/totals'),
  require('./lib/app/home'),
  require('./lib/app/insights'),
  require('./lib/app/reports'),
  require('./lib/app/details'),
  require('./lib/app/gridRewards'),
  require('./lib/app/homeMeter'),
  require('./lib/app/widgetData'),
  require('./lib/app/setup'),
  require('./lib/app/watchdog'),
  require('./lib/app/diagnostics'),
];

/**
 * HousePulse: the backend of the dashboard widgets and the virtual devices.
 *
 * This file holds the life cycle (start, tick, save, stop), logging and the widget's subscribe
 * call. Everything else lives in lib/app/:
 *   startup.js     waiting for other apps at startup, app list for the settings page
 *   devices.js     Homey Web API, device pickers and suggestions
 *   watchers.js    listening to devices, live values and availability
 *   totals.js      today's kWh and the energy mix pushed to the widgets
 *   home.js        the devices the app-wide features follow, and their flow cards
 *   insights.js    power peaks, grid voltage, phase currents and the daily history
 *   reports.js     the daily summary and charging session flow cards
 *   details.js     the last 24 hours of power, for the widget's node details
 *   widgetData.js  what the phase current, compact and base load widgets show
 *   homeMeter.js   the virtual devices: home meter and today's figures (drivers/)
 *   watchdog.js    self-repair, silent devices, event log
 *   setup.js       the settings page's overview of the followed devices, and its checklist
 *   diagnostics.js the diagnostics report and debug logging
 */
class HousePulseApp extends Homey.App {

  async onInit() {
    this.apiPromise = null;
    // What the last stop wrote to the file is at least as new as the settings: take it first.
    this.userdataDir = this.userdataDir || '/userdata';
    const stopFile = StopFile.take(this.userdataDir);
    for (const [key, value] of Object.entries(stopFile ? stopFile.state : {})) this.homey.settings.set(key, value);
    // Did Homey let the app stop (and save) the last time? Shown in the diagnostics report.
    const stoppedAt = this.homey.settings.get(STOPPED_SETTING);
    if (stoppedAt) this.homey.settings.set(STOPPED_SETTING, null);
    this.metrics = new Metrics(); // how much work the app does (diagnostics report)
    // Right after a start no widget has subscribed yet, but open ones still listen: send anyway
    // until they have had time to subscribe again.
    this.listenAfterStartUntil = Date.now() + INSTANCE_TTL_MS;

    // deviceId -> watcher (see ensureWatcher)
    this.watchers = new Map();
    // widget instanceId -> { sourceIds: Set<string>, lastSeen: number }
    this.widgetInstances = new Map();
    // sourceId -> last time a widget asked for it
    this.tracked = this.homey.settings.get('trackedDevices') || {};

    this.ledger = new EnergyLedger({
      getTimezone: () => this.homey.clock.getTimezone(),
      onLate: (sourceId, dir, kwh, date) => this.addLateEnergy(sourceId, dir, kwh, date),
      data: this.homey.settings.get('ledger'),
    });
    // How much of today's EV and battery charging came from solar, per widget role setup.
    this.split = new SolarSplit({
      today: (now) => this.ledger.today(now),
      startOfDay: (now) => this.ledger.startOfDay(now),
      isNight: (now) => this.isNight(now),
      // The entered capacity is that of the home's battery, not of another widget's choice.
      capacityOf: ({ battery }) => {
        const home = this.homeSetup.config;
        return home && String(home.battery) === String(battery) ? home.batteryCapacity : undefined;
      },
      data: this.homey.settings.get('solarSplit'),
    });
    // key -> totals last sent to the widgets
    this.lastEmittedSplit = new Map();
    // What the app-wide features follow and have counted (see lib/app/home.js and insights.js).
    const today = (now) => this.ledger.today(now);
    this.homeSetup = new HomeSetup({ data: this.homey.settings.get(HOME_SETUP_SETTING) });
    this.peaks = new PowerPeaks({ today, data: this.homey.settings.get(PEAKS_SETTING) });
    this.voltage = new GridVoltage({ today, data: this.homey.settings.get(VOLTAGE_SETTING) });
    this.phases = new PhaseCurrent({ today, data: this.homey.settings.get(CURRENT_SETTING) });
    const flowMemory = this.homey.settings.get(FLOW_MEMORY_SETTING) || {};
    this.solarDropout = new SolarDropout({ today, data: flowMemory.solarStopped });
    this.history = new DayHistory({ data: this.homey.settings.get(HISTORY_SETTING) });
    this.thresholds = new ThresholdWatch({ data: flowMemory.thresholds });
    this.charge = new ChargeSession({ data: this.homey.settings.get(CHARGE_SETTING) });
    this.powerHistory = new PowerHistory({ data: this.homey.settings.get(POWER_HISTORY_SETTING) });
    // The current of each phase over 24 hours, in tenths of an ampere (see tickPhaseHistory).
    this.phaseHistory = new PowerHistory({ data: this.homey.settings.get(PHASE_HISTORY_SETTING) });
    this.chargeLog = new ChargeLog({ data: this.homey.settings.get(CHARGE_LOG_SETTING) });
    this.periodTotals = new PeriodTotals({ data: this.homey.settings.get(PERIOD_TOTALS_SETTING) });
    this.batteryNight = new BatteryNight({ data: this.homey.settings.get(BATTERY_NIGHT_SETTING) });
    this.dayPeaks = new DayPeaks({ data: this.homey.settings.get(DAY_PEAKS_SETTING) });
    this.dayGaps = new DayGaps({ today, data: this.homey.settings.get(DAY_GAPS_SETTING) });
    this.daySnapshots = new DaySnapshots({ data: this.homey.settings.get(DAY_SNAPSHOTS_SETTING) });
    this.batteryCapacity = new BatteryCapacity({ data: this.homey.settings.get(CAPACITY_SETTING) });
    this.baseLoad = new BaseLoad({ data: this.homey.settings.get(BASE_LOAD_SETTING) });
    this.dayCurve = new DayCurve({ data: this.homey.settings.get(DAY_CURVE_SETTING) });
    // The best days so far (kept apart from the 62 days of the history).
    this.records = new Records({ data: this.homey.settings.get(RECORDS_SETTING) });
    // For the base load card, so it runs once per night.
    // { date, since }: the night looked at last, and the day the devices changed last.
    this.baseAlarm = { date: null, since: null, ...this.homey.settings.get(BASE_ALARM_SETTING) };
    // The last day the summaries were seen to (see sendDueSummaries), or null before the first.
    this.summaryDay = this.homey.settings.get(SUMMARY_DAY_SETTING) || null;
    this.flowArgs = new Map(); // trigger card id -> the arguments the user's flows use
    this.voltageKeys = new Set(); // "<deviceId>|<capability>" currently read as grid voltage
    this.currentKeys = new Set(); // the same for the phase currents
    this.lastCurrentSentAt = 0;
    this.meterDevices = new Map(); // chosen voltage/current meter -> when it was last looked for
    this.peakHours = new Map(flowMemory.peakHours); // peak flow limit -> start of the hour it last ran in
    // What happened to the devices (diagnostics), and the watchdog's state per device.
    this.eventLog = new EventLog({ data: this.homey.settings.get(EVENT_LOG_SETTING) });
    this.health = new Map(); // deviceId -> see healthOf()
    this.restoreSilences(flowMemory.silent);
    this.appStates = new Map(); // appId -> last seen state
    this.lastHealthCheck = Date.now();
    this.healthBusy = false;
    // What is in storage now, so saveState() only writes changes.
    this.savedJson = {
      ledger: JSON.stringify(this.ledger.toJSON()),
      solarSplit: JSON.stringify(this.split.toJSON()),
      [EVENT_LOG_SETTING]: JSON.stringify(this.eventLog.toJSON()),
      trackedDevices: JSON.stringify(this.tracked),
      ...Object.fromEntries(Object.entries(this.homeState()).map(([key, value]) => [key, JSON.stringify(value)])),
    };
    for (const [key, json] of Object.entries(this.savedJson)) this.metrics.size(key, json);
    this.deviceCache = null;

    this.registerAutocompleteListeners();
    this.registerFlowCards();
    this.createFreeCurrentToken();
    this.tickTimer = this.homey.setInterval(() => this.onTick(), TICK_INTERVAL_MS);
    this.saveTimer = this.homey.setInterval(() => this.saveState({ scheduled: true }), SAVE_INTERVAL_MS);
    this.curveTimer = this.homey.setInterval(() => this.saveState({ only: CURVE_SAVE_KEYS }), CURVE_SAVE_MS);

    this.homey.on('unload', () => this.saveAtStop());

    if (DEBUG_ENABLED) {
      this.debugStats = {
        realtimeEvents: 0, todayEvents: 0, statusEvents: 0, subscribeCalls: 0, startedAt: Date.now(),
      };
      this.debugTimer = this.homey.setInterval(() => this.logDebugStatus(), DEBUG_STATUS_INTERVAL_MS);
      this.debug('Debug mode ON (homey app run). Status is logged every', DEBUG_STATUS_INTERVAL_MS / 1000, 's');
      this.logDebugInventory().catch((err) => this.debug('Inventory failed:', err.message));
      this.getAppsOverview()
        .then(({ apps, waitFor }) => this.debug(`Apps: ${apps.length} other app(s), waiting for [${waitFor.join(', ')}],`
          + ` with widget devices: [${apps.filter((x) => x.usedByWidget).map((x) => `${x.name} (${x.state})`).join(', ')}]`))
        .catch((err) => this.error('App list failed:', err.message));
      // Self-check that the diagnostics report (app settings page) can be built.
      this.homey.setTimeout(() => this.buildDiagnostics({ anonymize: true })
        .then((r) => this.debug(`Diagnostics self-check OK: ${r.devices.length} devices, ${r.sources.length} sources,`
          + ` ${JSON.stringify(r).length} bytes, example: ${JSON.stringify(r.devices.find((d) => d.energy.length) || null)}`))
        .catch((err) => this.error('Diagnostics self-check failed:', err.message)), 5000);
    }

    // Wait for the apps the user depends on, then resume listening to sources from before the
    // restart. Runs in the background: onInit() must return quickly or Homey thinks we hang.
    this.startup = {
      cleanStopAt: stoppedAt ? new Date(stoppedAt).toISOString() : null,
      // The same for the file written at the stop: set while cleanStopAt is not means the app was
      // told to stop, but its settings did not reach storage.
      stopFileAt: stopFile ? new Date(stopFile.at).toISOString() : null,
      state: 'waiting', startedAt: Date.now(), readyAt: null, waitedFor: [], waitedMs: 0, timedOut: false, pending: [],
    };
    this.startupPromise = this.waitForDependencies()
      .then(() => this.restoreSources())
      .then(() => { this.startup.restoredAt = Date.now(); })
      .then(() => this.ensureMeterDevices())
      .then(() => this.refreshHome())
      .catch((err) => this.error('Could not restore listeners:', err.message));

    this.log('HousePulse initialized');
  }

  /**
   * The last save before the app goes away. From both onUninit() and Homey's 'unload' event, as
   * it is not documented which of them a stop for an install or a Homey update gets to.
   */
  saveAtStop() {
    try {
      this.ledger.tick();
      this.updateSplit();
      this.updatePeaks();
    } catch (err) {
      this.error('Could not count up to the stop:', err.message); // save what there is anyway
    }
    // The file first: it is written at once.
    const failed = StopFile.write(this.userdataDir, this.currentState());
    if (failed) this.error('Could not write the stop file:', failed);
    this.saveState();
    this.homey.settings.set(STOPPED_SETTING, Date.now());
  }

  async onUninit() {
    this.homey.clearInterval(this.tickTimer);
    this.homey.clearInterval(this.saveTimer);
    this.homey.clearInterval(this.curveTimer);
    this.clearFreeCurrent();
    if (this.debugTimer) this.homey.clearInterval(this.debugTimer);

    this.saveAtStop();
    for (const deviceId of [...this.watchers.keys()]) {
      await this.destroyWatcher(deviceId);
    }
    await this.stopSteering();
    this.widgetInstances.clear();
  }

  /* ------------------------------------------------------------------ */
  /* Waiting for other apps at startup                                   */
  /* ------------------------------------------------------------------ */

  debug(...args) {
    if (DEBUG_ENABLED) this.log('[DEBUG]', ...args);
  }

  /** Keep the most recent errors for the diagnostics page, then log as usual. */
  error(...args) {
    if (!this.recentErrors) this.recentErrors = [];
    this.recentErrors.push({
      at: new Date().toISOString(),
      message: args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '),
    });
    if (this.recentErrors.length > MAX_RECENT_ERRORS) this.recentErrors.shift();
    super.error(...args);
  }

  /**
   * Called from the widget's api.js. Registers which sources a widget instance shows,
   * makes sure they are listened to, and returns a snapshot of current values.
   */
  async subscribeWidget({
    instanceId, sourceIds, split, light = false,
  }) {
    if (typeof instanceId !== 'string' || instanceId.length === 0 || instanceId.length > 128) {
      throw new Error('Invalid widget instance id');
    }
    // A light renewal says only "this widget is still here". The full one (below) is needed now
    // and then: it corrects missed events and clock differences, and sends the whole snapshot.
    if (light === true) return this.renewWidget(instanceId);
    if (!Array.isArray(sourceIds)) {
      throw new Error('sourceIds must be an array');
    }

    const wanted = new Set(sourceIds
      .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= MAX_SOURCE_ID_LENGTH && id !== NONE_ID)
      .slice(0, MAX_SOURCES_PER_INSTANCE));

    const now = Date.now();
    this.metrics.count('subscribeCalls');
    // The first widget after a quiet spell: what was last sent is no longer what widgets show.
    if (!this.hasListeners(now)) this.resetRealtimeBaselines();
    const previous = this.widgetInstances.get(instanceId);
    // The roles (grid, solar, EV, battery) for "charged from solar". Only sources this widget shows.
    let splitKey = null;
    if (split && typeof split === 'object') {
      const own = { invert: split.invert };
      for (const role of ['grid', 'solar', 'other', 'ev', 'battery']) {
        own[role] = Array.isArray(split[role]) ? split[role].filter((id) => wanted.has(id)) : [];
      }
      splitKey = this.split.configure(own, now);
      const meter = (id) => (typeof id === 'string' && id !== NONE_ID && id.length <= MAX_SOURCE_ID_LENGTH ? id : '');
      this.offerHomeSetup({
        ...own,
        voltageDevice: meter(split.voltageDevice),
        currentDevice: meter(split.currentDevice),
        batteryCapacity: split.batteryCapacity,
        batteryReserve: split.batteryReserve,
        mainFuse: split.mainFuse,
      }, instanceId, now);
      this.updateFreeCurrent(now); // a lower fuse or another meter counts at once
    }
    // `split`: the roles as sent, for the figures a light renewal brings along (see renewWidget).
    this.widgetInstances.set(instanceId, {
      sourceIds: wanted, lastSeen: now, splitKey, split: split && typeof split === 'object' ? split : null,
    });
    // Hour precision is plenty for the 7-day retention, and avoids a storage write every minute.
    const trackedAt = Math.floor(now / HOUR_MS) * HOUR_MS;
    for (const sourceId of wanted) this.tracked[sourceId] = trackedAt;

    if (DEBUG_ENABLED) {
      this.debugStats.subscribeCalls++;
      const previousIds = previous ? previous.sourceIds : new Set();
      this.debug(`Subscribe from ${instanceId}${previous ? ' (refresh)' : ' (new)'}:`, {
        sources: [...wanted],
        added: [...wanted].filter((id) => !previousIds.has(id)),
        removed: [...previousIds].filter((id) => !wanted.has(id)),
      });
    }

    // Sources this widget deliberately dropped (setting changed, e.g. to "None") are released
    // right away unless another active widget still shows them. A widget that merely stops
    // reporting (dashboard closed) keeps its sources for SOURCE_RETENTION_MS instead.
    if (previous) {
      for (const sourceId of previous.sourceIds) {
        if (wanted.has(sourceId) || this.isSourceUsedByOtherInstance(sourceId, instanceId)) continue;
        if (this.homeSetup.uses(sourceId)) continue;
        this.debug(`Releasing ${sourceId}: removed from widget ${instanceId}`);
        await this.forgetSource(sourceId, { keepToday: true });
      }
    }

    if (this.isStarting) {
      return {
        starting: true,
        waitingFor: this.startup.pending.map((app) => app.name),
        sources: [],
        debug: DEBUG_ENABLED,
        serverTime: Date.now(),
      };
    }

    await Promise.all([...wanted].map((sourceId) => this.ensureSource(sourceId)));
    await this.ensureMeterDevices(now);
    this.ensureVoltage(now);
    this.ensureCurrent(now);
    const snapshot = [...wanted].map((sourceId) => this.getSourceSnapshot(sourceId));

    if (DEBUG_ENABLED) {
      for (const s of snapshot) {
        if (s.missing) this.debug(`  ${s.id}: MISSING (deleted, no access or capability gone)`);
        else this.debug(`  ${s.name} [${s.id}]: available=${s.available} power=${JSON.stringify(s.power)}`
          + ` soc=${JSON.stringify(s.soc)} today=${JSON.stringify(s.today)}`);
      }
    }

    // `debug` tells the widget to show its debug footer; false on installed apps.
    return {
      sources: snapshot,
      split: splitKey ? { key: splitKey, ...this.split.get(splitKey) } : null,
      voltage: this.voltageFor(split && split.grid, now),
      current: this.currentFor(split && split.grid, now),
      periods: this.periodsFor(split, now),
      yesterday: this.yesterdayFor(split, now),
      debug: DEBUG_ENABLED,
      timeZone: this.homey.clock.getTimezone(), // the widgets show clock times in Homey's zone
      serverTime: Date.now(),
    };
  }

  /**
   * The light renewal of a widget that has subscribed in full before: keep its instance and its
   * sources alive, without configuring the roles, checking the meters or building a snapshot.
   * An instance the app does not know (the app restarted) is told to subscribe in full.
   */
  renewWidget(instanceId, now = Date.now()) {
    const known = this.widgetInstances.get(instanceId);
    if (!known || this.isStarting) return { light: false, serverTime: now };
    this.metrics.count('renewCalls');
    if (!this.hasListeners(now)) this.resetRealtimeBaselines();
    known.lastSeen = now;
    const trackedAt = Math.floor(now / HOUR_MS) * HOUR_MS;
    for (const sourceId of known.sourceIds) this.tracked[sourceId] = trackedAt;
    // Not carried by events, and compared with today's totals that are: the month and year totals
    // and yesterday at this time. Both are cheap to make.
    return {
      light: true,
      periods: this.periodsFor(known.split, now),
      yesterday: this.yesterdayFor(known.split, now),
      serverTime: now,
    };
  }

  isSourceUsedByOtherInstance(sourceId, instanceId) {
    for (const [otherId, entry] of this.widgetInstances) {
      if (otherId !== instanceId && entry.sourceIds.has(sourceId)) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Sources and device watchers                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Run one step of a tick. A step that throws is logged and the others still run: otherwise one
   * bug would skip the midnight save and the cleanups below it, every minute, for as long as it lasts.
   */
  tickStep(label, fn) {
    try {
      const result = fn();
      if (result && typeof result.catch === 'function') result.catch((err) => this.error(`Tick step "${label}" failed:`, err.message));
    } catch (err) {
      this.error(`Tick step "${label}" failed:`, err.message);
    }
  }

  onTick() {
    const now = Date.now();
    const step = (label, fn) => this.tickStep(label, fn);

    // A new day: save yesterday's end and today's fresh start right away.
    const date = this.ledger.today(now);
    const endedDate = this.lastTickDate;
    const newDay = endedDate !== undefined && endedDate !== date;
    this.lastTickDate = date;

    step('home setup', () => this.pinHomeSetup(now));
    // Midnight reset + integrate held power for sources without kWh meters.
    step('ledger', () => this.ledger.tick(now));
    step('split', () => this.updateSplit(now));
    step('home', () => this.tickHome(now));
    step('power history', () => this.recordPowers(now));
    step('split events', () => this.emitSplits(now));
    step('health', () => this.checkHealth(now));
    if (newDay) {
      if (!this.isStarting) {
        step('close day', () => this.history.close(endedDate));
        step('records', () => this.foldRecords(now)); // before the save below
      }
    }
    // Not only at midnight: also after a start, for a day that ended while the app was down.
    step('summaries', () => this.sendDueSummaries(now));
    if (newDay) step('save', () => this.saveState());
    step('today values', () => {
      for (const watcher of this.watchers.values()) {
        for (const [sourceId, source] of watcher.sources) {
          if (source.power) this.emitToday(watcher, sourceId);
        }
      }
    });

    step('widget instances', () => {
      for (const [instanceId, entry] of [...this.widgetInstances.entries()]) {
        if (now - entry.lastSeen > INSTANCE_TTL_MS) {
          this.widgetInstances.delete(instanceId);
          this.debug(`Widget instance ${instanceId} went away (no subscribe for ${INSTANCE_TTL_MS / 60000} min)`);
        }
      }
    });

    step('old sources', () => {
      for (const [sourceId, ts] of Object.entries(this.tracked)) {
        if (now - ts > SOURCE_RETENTION_MS) {
          this.debug(`Forgetting ${sourceId}: no widget has shown it for ${SOURCE_RETENTION_MS / 86400000} days`);
          this.forgetSource(sourceId).catch((err) => this.error('Error forgetting source:', err.message));
        }
      }
    });
  }

  /** Everything that is saved: settings key -> value. */
  currentState() {
    return {
      ledger: this.ledger.toJSON(),
      trackedDevices: this.tracked,
      solarSplit: this.split.toJSON(),
      [EVENT_LOG_SETTING]: this.eventLog.toJSON(),
      ...this.homeState(),
    };
  }

  /**
   * Persist today's totals and the tracked sources, but only what actually changed since the
   * last save: every write ends up in Homey's flash storage.
   * `scheduled`: the 15-minute timer. It writes the keys in HOURLY_SAVE_KEYS at most once an hour.
   * `only`: write just these keys (the curves, on their own timer).
   * Other saves (a new day, a stop) write every change at once.
   */
  saveState({ scheduled = false, only = null } = {}) {
    try {
      // Drop ledger entries of released sources once their day is over.
      this.ledger.pruneReleased((sourceId) => sourceId in this.tracked);

      this.split.prune();
      for (const key of [...this.lastEmittedSplit.keys()]) {
        if (!this.split.entries.has(key)) this.lastEmittedSplit.delete(key);
      }

      const state = this.currentState();
      const now = Date.now();
      if (!this.hourlySavedAt) this.hourlySavedAt = new Map(); // key -> when it was last written
      for (const [key, value] of Object.entries(state)) {
        const json = JSON.stringify(value);
        if ((only && !only.has(key)) || json === this.savedJson[key]) continue;
        if (HOURLY_SAVE_KEYS.has(key)) {
          if (scheduled && now - (this.hourlySavedAt.get(key) || 0) < HOURLY_SAVE_MS) continue;
          this.hourlySavedAt.set(key, now);
        }
        this.homey.settings.set(key, value);
        this.savedJson[key] = json;
        this.metrics.wrote(key, json);
      }
    } catch (err) {
      this.error('Could not save state:', err.message);
    }
  }

}

for (const part of PARTS) {
  Object.defineProperties(HousePulseApp.prototype, Object.getOwnPropertyDescriptors(part));
}

module.exports = HousePulseApp;
