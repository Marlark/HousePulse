'use strict';

/**
 * The devices the app-wide features follow (see lib/HomeSetup.js), their live values, and the
 * flow cards that use them: solar surplus, power peak, grid voltage, phase current and "solar
 * stopped" triggers, and the "exporting", "battery below" and "self-sufficiency above" conditions.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const { performance } = require('node:perf_hooks');
const EnergyRoles = require('../EnergyRoles');

const { rolePowers, hasOwnProduction, MAX_POWER_AGE_MS } = require('../SolarSplit');
const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const {
  HOUR_MS, NO_DATA, FLOW_SURPLUS, FLOW_PEAK, FLOW_VOLTAGE, FLOW_EXPORTING, FLOW_BATTERY_BELOW,
  FLOW_SURPLUS_ABOVE, FLOW_CAR_FROM_BATTERY,
  FLOW_SELF_SUFFICIENCY, EXPORTING_MIN_W, SURPLUS_REARM_RATIO, PEAK_MIN_ELAPSED_MS, VOLTAGE_REARM_V,
  VOLTAGE_MIN_GAP_MS, GRID_MAX_AGE_MS, FLOW_PHASE, FLOW_SOLAR_STOPPED, CURRENT_REARM_A,
  FLOW_EV_BATTERY, EV_BATTERY_REARM_RATIO, FLOW_BATTERY_IDLE, FLOW_BASE_LOAD, BATTERY_IDLE_W, BATTERY_WORKING_W,
  BATTERY_EMPTY_PCT, BATTERY_FULL_PCT, BATTERY_RESERVE_MARGIN_PCT,
} = require('./constants');
const { CHARGING_MIN_W } = require('../ChargeSession');

// How often the arguments of the flow cards are read again, as a safety net.
const FLOW_ARGS_REFRESH_MS = 30 * 60 * 1000;
const TRIGGERS_WITH_ARGS = [FLOW_SURPLUS, FLOW_PEAK, FLOW_VOLTAGE, FLOW_PHASE, FLOW_EV_BATTERY, FLOW_BATTERY_IDLE];
// Meters report at different moments: this much of the charger's power may not add up.
const EV_MISMATCH_SHARE = 0.1;
// Above an inverter's standby readings.
const NIGHT_SOLAR_W = 50;
const evBatteryKey = ({ watts, minutes }) => `${FLOW_EV_BATTERY}:${watts}:${minutes}`;
const phaseKey = ({ amps, minutes }) => `${FLOW_PHASE}:${amps}:${minutes}`;
const surplusKey = ({ watts, minutes }) => `${FLOW_SURPLUS}:${watts}:${minutes}`;
const voltageKey = ({ volts }) => `${FLOW_VOLTAGE}:${volts}`;
const batteryIdleKey = ({ minutes }) => `${FLOW_BATTERY_IDLE}:${minutes}`;
const round = (value, decimals = 0) => Math.round(value * 10 ** decimals) / 10 ** decimals;

module.exports = {
  /* ---------------- The followed devices ---------------- */

  /** A widget subscribed with these roles (see subscribeWidget). */
  offerHomeSetup(roles, instanceId, now) {
    const { meterKey, voltageKey, currentKey } = this.homeSetup;
    const measuring = () => {
      const { config } = this.homeSetup;
      return config && JSON.stringify([config.grid, config.solar, config.ev, config.battery, config.invert,
        ...(config.other ? [config.other] : [])]);
    };
    const measured = measuring();
    this.homeSetup.offer(roles, instanceId, now);
    if (measured && measuring() !== measured) {
      this.baseLoad.reset();
      this.dayCurve.reset();
      // Earlier nights were measured with other devices: the usual base load starts over.
      this.baseAlarm.since = this.ledger.today(now);
    }
    const changed = (before, after) => before !== null && before !== after;
    // Another meter: its peaks and voltages are not comparable with the old one's.
    if (changed(meterKey, this.homeSetup.meterKey)) {
      this.answerCache = null; // the kept history answers hold the old peaks
      this.peaks.reset();
      this.voltage.reset();
      this.phases.reset();
      this.phaseHistory.clear();
      return;
    }
    if (changed(voltageKey, this.homeSetup.voltageKey)) this.voltage.reset();
    if (changed(currentKey, this.homeSetup.currentKey)) {
      this.phases.reset();
      this.phaseHistory.clear();
    }
  },

  /**
   * Keep listening to the followed devices although no dashboard is open: the flow cards and the
   * history need them.
   */
  pinHomeSetup(now = Date.now()) {
    // A paired home meter keeps needing the devices, also when no dashboard shows them.
    if (!this.homeMeters().length && !this.dayDevices().length) this.homeSetup.expire(now);
    const { config } = this.homeSetup;
    if (!config) return;
    const trackedAt = Math.floor(now / HOUR_MS) * HOUR_MS;
    for (const sourceId of this.homeSetup.sourceIds()) this.tracked[sourceId] = trackedAt;
    this.split.configure(config, now); // keeps counting "from solar" (needs solar)
  },

  /**
   * Current powers per role (grid > 0 import, battery > 0 charging), or null without a grid value.
   * Stricter than the widget's totals, because flows and peaks act on it: a device that is
   * unavailable or gone doesn't count, and the grid value must be recent. Conditions allow an
   * older one (`gridMaxAge`), because some meters only report when the value changes.
   */
  homePowers(now = Date.now(), gridMaxAge = GRID_MAX_AGE_MS) {
    const { config } = this.homeSetup;
    if (!config) return null;
    return rolePowers(config, (sourceId) => {
      const watched = this.watchedSource(sourceId);
      if (!watched || !watched.watcher.available) return null;
      const power = this.ledger.getPower(sourceId);
      if (power && config.grid.includes(sourceId) && now - power.ts > gridMaxAge) return null;
      return power;
    }, now);
  },

  /** The watched source behind a source id, or null. */
  watchedSource(sourceId) {
    const { deviceId } = EnergyRoles.parseSourceId(sourceId);
    const watcher = this.watchers.get(deviceId);
    const source = watcher && watcher.sources.get(sourceId);
    return source ? { watcher, source } : null;
  },

  /**
   * Power going out to the grid that does not come from the home battery (W), or null. A battery
   * that sells to the grid is not solar surplus to start a charger on.
   */
  solarSurplus(now = Date.now(), gridMaxAge = undefined) {
    const powers = this.homePowers(now, gridMaxAge);
    // Without the battery's value we can't tell whether the export is the battery's. A resting
    // battery may write nothing for hours: completePowers() counts an old value near 0 as 0.
    const battery = powers && this.completePowers(['grid', 'battery'], now);
    if (!battery) return null;
    const { exp, discharge } = FlowLogic.energyMix({ ...powers, battery: battery.battery });
    return Math.max(0, exp - discharge);
  },

  /**
   * How much of the EV's charging comes from the home battery right now, as { watts, share (0–1) },
   * or null when that can't be told. Counted like today's "battery to EV" (batteryOutput()).
   */
  evFromBattery(now = Date.now(), gridMaxAge = undefined) {
    const { config } = this.homeSetup;
    if (!config || !config.ev.length || !config.battery.length) return null;
    const powers = this.livePowers(now, gridMaxAge);
    if (!powers) return null;
    const { ev } = powers;
    if (ev < CHARGING_MIN_W) return { watts: 0, share: 0 };
    const watts = FlowLogic.batteryOutput(FlowLogic.energyMix(powers)).ev;
    return { watts, share: Math.min(1, watts / ev) };
  },

  /**
   * Grid, solar, home battery and EV power (W; EV 0 without a charger) that fit together, or
   * null. The grid value must be recent, as for the other flows (homePowers). A missing battery
   * or solar value would give the battery the wrong part of the mix; a sleeping inverter and an
   * old value near 0 count as 0 (completePowers).
   */
  livePowers(now = Date.now(), gridMaxAge = undefined) {
    const { config } = this.homeSetup;
    if (!config) return null;
    const powers = this.homePowers(now, gridMaxAge) && this.completePowers(['grid', 'solar', 'other', 'battery'], now);
    if (!powers || powers.battery === null) return null;
    // "Solar" while the sun is down includes a battery: the mix would count it twice.
    if (powers.solar >= NIGHT_SOLAR_W && this.isNight(now)) return null;
    const ev = config.ev.length ? this.chargerPower(now) : 0;
    if (ev === null) return null;
    const mix = FlowLogic.energyMix({ ...powers, ev });
    // The charger's value may be hours old: drawing clearly more than all that flows in, it is.
    if (ev + mix.charge + mix.exp - mix.supply > -FlowLogic.HOME_CALC_WARNING_W + ev * EV_MISMATCH_SHARE) return null;
    return { ...powers, ev };
  },

  /** What the home battery does right now, for its widget: { solar, grid, home, ev, sold } (W). */
  getNow(now = Date.now()) {
    this.metrics.count('batteryNowCalls');
    const { config } = this.homeSetup;
    const powers = !this.isStarting && config && hasOwnProduction(config) && config.battery.length ? this.livePowers(now) : null;
    if (!powers) return { live: null };
    const mix = FlowLogic.energyMix(powers);
    const out = FlowLogic.batteryOutput(mix);
    // While charging, nothing comes out of the battery: the mix is solar and grid.
    const solar = mix.charge * mix.solarShare; // own production, also wind and the like
    return {
      live: {
        solar: Math.round(solar), grid: Math.round(mix.charge - solar), home: Math.round(out.home), ev: Math.round(out.ev), sold: Math.round(out.sold),
        ...(this.steeringNow() ? { steered: true } : {}),
      },
    };
  },

  /** Average charge level (%) of the followed home batteries, or null. */
  batterySoc() {
    const { config } = this.homeSetup;
    if (!config) return null;
    const levels = [];
    for (const sourceId of config.battery) {
      const watched = this.watchedSource(sourceId);
      if (!watched || !watched.source.soc || !watched.watcher.available) continue;
      const last = watched.watcher.received.get(watched.source.soc);
      if (last && typeof last.value === 'number' && Number.isFinite(last.value)) levels.push(last.value);
    }
    return levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : null;
  },

  /** Today's "from solar" totals of the followed devices, or null (needs solar). */
  homeSplit(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !hasOwnProduction(config)) return null;
    return this.split.get(this.split.configure(config, now), now);
  },

  /** Self-sufficiency (0–1) 'now' or 'today', worked out like in the widget, or null. */
  selfSufficiency(period, now = Date.now(), gridMaxAge = undefined) {
    const totals = this.homeSplit(now);
    if (!totals) return null;
    if (period === 'today') return FlowLogic.selfSufficiencyToday(totals);
    const powers = this.homePowers(now, gridMaxAge);
    if (!powers || (powers.solar === null && (powers.other ?? null) === null)) return null;
    return FlowLogic.selfSufficiencyNow(powers, totals.batterySolarShare);
  },

  /* ---------------- Flow cards ---------------- */

  registerFlowCards() {
    // Runs for the flows that ask for no more than the night's base load rose by.
    this.homey.flow.getTriggerCard(FLOW_BASE_LOAD)
      .registerRunListener(async (args, state) => state.rise >= args.percent);

    for (const cardId of TRIGGERS_WITH_ARGS) {
      const card = this.homey.flow.getTriggerCard(cardId);
      // Only the flows with the same arguments as what happened run.
      card.registerRunListener(async (args, state) => Object.keys(state).every((key) => args[key] === state[key]));
      card.on('update', () => this.refreshFlowArgs(cardId));
      this.refreshFlowArgs(cardId);
    }

    const answer = (value) => {
      if (value === null) {
        const language = this.homey.i18n.getLanguage();
        throw new Error(NO_DATA[language] || NO_DATA.en);
      }
      return value;
    };
    const condition = (cardId, check) => this.homey.flow.getConditionCard(cardId)
      .registerRunListener(async (args) => check(args));

    condition(FLOW_EXPORTING, () => {
      const powers = this.homePowers(Date.now(), MAX_POWER_AGE_MS);
      return -answer(powers ? powers.grid : null) > EXPORTING_MIN_W;
    });
    // The same figures as the triggers of the same name, right now.
    condition(FLOW_SURPLUS_ABOVE, ({ watts }) => answer(this.solarSurplus(Date.now(), MAX_POWER_AGE_MS)) > watts);
    condition(FLOW_CAR_FROM_BATTERY, ({ watts }) => {
      const current = this.evFromBattery(Date.now(), MAX_POWER_AGE_MS);
      return answer(current ? current.watts : null) > watts;
    });
    condition(FLOW_BATTERY_BELOW, ({ percent }) => answer(this.batterySoc()) < percent);
    condition(FLOW_SELF_SUFFICIENCY, ({ period, percent }) => answer(this.selfSufficiency(period, Date.now(), MAX_POWER_AGE_MS)) * 100 > percent);
  },

  /** The arguments used in the user's flows: what each trigger has to watch for. */
  async refreshFlowArgs(cardId) {
    try {
      const values = await this.homey.flow.getTriggerCard(cardId).getArgumentValues();
      this.flowArgs.set(cardId, Array.isArray(values) ? values : []);
    } catch (err) {
      this.error(`Could not read the flows using ${cardId}:`, err.message);
    }
  },

  runTrigger(cardId, tokens, state) {
    this.homey.flow.getTriggerCard(cardId).trigger(tokens, state)
      .catch((err) => this.error(`Flow ${cardId} failed:`, err.message));
  },

  checkSurplusFlows(now) {
    const list = this.flowArgs.get(FLOW_SURPLUS) || [];
    if (!list.length) return;
    const surplus = this.solarSurplus(now);
    for (const { watts, minutes } of list) {
      const fire = this.thresholds.check(surplusKey({ watts, minutes }), {
        value: surplus, limit: watts, rearmBelow: watts * SURPLUS_REARM_RATIO, holdMs: minutes * 60 * 1000,
      }, now);
      if (fire) this.runTrigger(FLOW_SURPLUS, { surplus: round(surplus) }, { watts, minutes });
    }
  },

  checkEvFromBatteryFlows(now) {
    const list = this.flowArgs.get(FLOW_EV_BATTERY) || [];
    if (!list.length) return;
    const current = this.evFromBattery(now);
    for (const { watts, minutes } of list) {
      const fire = this.thresholds.check(evBatteryKey({ watts, minutes }), {
        value: current ? current.watts : null,
        limit: watts,
        rearmBelow: watts * EV_BATTERY_REARM_RATIO,
        holdMs: minutes * 60 * 1000,
      }, now);
      if (fire) {
        this.runTrigger(FLOW_EV_BATTERY, { power: round(current.watts), share: round(current.share * 100) }, { watts, minutes });
      }
    }
  },

  /** Once per clock hour and limit, when the hour's forecast goes over it. */
  checkPeakFlows(now) {
    const list = this.flowArgs.get(FLOW_PEAK) || [];
    if (!list.length || !this.homeSetup.config) return;
    const {
      start, forecast, average, elapsedMs,
    } = this.peaks.status(now);
    if (forecast === null || elapsedMs < PEAK_MIN_ELAPSED_MS) return;
    for (const limit of new Set(list.map((args) => args.limit))) {
      if (forecast <= limit || this.peakHours.get(limit) === start) continue;
      this.peakHours.set(limit, start);
      const third = this.peaks.top(now)[2];
      this.runTrigger(FLOW_PEAK, {
        forecast: round(forecast, 2), average: round(average, 2), third_peak: third ? round(third.kw, 2) : 0,
      }, { limit });
    }
  },

  checkVoltageFlows(now) {
    const list = this.flowArgs.get(FLOW_VOLTAGE) || [];
    if (!list.length) return;
    const current = this.voltage.current(now);
    for (const { volts } of list) {
      const fire = this.thresholds.check(voltageKey({ volts }), {
        value: current, limit: volts, rearmBelow: volts - VOLTAGE_REARM_V, minGapMs: VOLTAGE_MIN_GAP_MS,
      }, now);
      if (fire) this.runTrigger(FLOW_VOLTAGE, { voltage: round(current, 1) }, { volts });
    }
  },

  checkCurrentFlows(now) {
    const list = this.flowArgs.get(FLOW_PHASE) || [];
    if (!list.length) return;
    const highest = this.phases.highest(now);
    for (const { amps, minutes } of list) {
      const fire = this.thresholds.check(phaseKey({ amps, minutes }), {
        value: highest ? highest.amps : null, limit: amps, rearmBelow: amps - CURRENT_REARM_A, holdMs: minutes * 60 * 1000,
      }, now);
      if (fire) this.runTrigger(FLOW_PHASE, { current: round(highest.amps, 1), phase: highest.phase }, { amps, minutes });
    }
  },

  /**
   * How hard the followed home batteries work right now (W, each battery's power counted as a
   * positive number, so one charging and one discharging don't cancel out), or null when it can't
   * be told or the batteries have a reason to stand still (see BATTERY_EMPTY_PCT).
   */
  batteryActivity(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !config.battery.length) return null;
    let activity = null;
    for (const sourceId of config.battery) {
      const watched = this.watchedSource(sourceId);
      // A "level only" source (charge level, no power) says nothing about the power.
      if (watched && !watched.source.power) continue;
      if (!watched || !watched.watcher.available) return null;
      const power = this.ledger.getPower(sourceId);
      if (!power || typeof power.value !== 'number' || !Number.isFinite(power.value)) return null;
      activity = (activity || 0) + Math.abs(power.value);
    }
    if (activity === null || activity > BATTERY_IDLE_W) return activity;
    // Standing still: is there a reason? Many grid meters only report changes (see MAX_POWER_AGE_MS).
    const soc = this.batterySoc();
    if (soc === null) return activity;
    // With a reserve level set in the widget, "almost empty" is that level (a battery often stops
    // a little above it); otherwise BATTERY_EMPTY_PCT.
    const { batteryReserve } = this.homeSetup.config;
    const empty = soc <= (batteryReserve ? batteryReserve + BATTERY_RESERVE_MARGIN_PCT : BATTERY_EMPTY_PCT);
    const full = soc >= BATTERY_FULL_PCT;
    if (!empty && !full) return activity;
    const powers = this.homePowers(now, MAX_POWER_AGE_MS);
    // Almost empty or full and the grid unknown: it may well have a reason, so no time counts.
    if (!powers) return null;
    // A little either way around 0 W is meter noise or the battery's own control margin.
    if (empty && powers.grid >= -EXPORTING_MIN_W) return null;
    if (full && powers.grid <= EXPORTING_MIN_W) return null;
    return activity;
  },

  /** Runs once per still period and duration; again after the batteries have worked. */
  checkBatteryIdleFlows(now) {
    const list = this.flowArgs.get(FLOW_BATTERY_IDLE) || [];
    if (!list.length) return;
    const activity = this.batteryActivity(now);
    for (const { minutes } of list) {
      // ThresholdWatch looks for a value at or above a limit: negated, "at or below" becomes that.
      const fire = this.thresholds.check(batteryIdleKey({ minutes }), {
        value: activity === null ? null : -activity,
        limit: -BATTERY_IDLE_W,
        rearmBelow: -BATTERY_WORKING_W,
        holdMs: minutes * 60 * 1000,
      }, now);
      if (!fire) continue;
      const soc = this.batterySoc();
      const watched = this.watchedSource(this.homeSetup.config.battery[0]);
      this.logEvent('battery_idle', watched ? watched.watcher : null, { detail: `still for ${minutes} min` });
      this.runTrigger(FLOW_BATTERY_IDLE, { minutes, soc: soc === null ? 0 : round(soc) }, { minutes });
    }
  },

  /**
   * Each followed solar device on its own, so a second inverter that still produces doesn't hide
   * one that stopped. A device that is unavailable is left to the "stopped reporting" flow.
   */
  checkSolarStopped(now) {
    const { config } = this.homeSetup;
    this.solarDropout.retain(config.solar);
    const sunUp = config.solar.length > 0 && this.isSunUp(now);
    for (const sourceId of config.solar) {
      const watched = this.watchedSource(sourceId);
      const power = watched && watched.watcher.available ? this.ledger.getPower(sourceId) : null;
      const stopped = this.solarDropout.update(sourceId, power ? power.value : null, sunUp, now);
      if (!stopped) continue;
      const { watcher } = watched;
      this.logEvent('solar_stopped', watcher, { detail: `from ${round(stopped.powerBefore)} W` });
      this.runTrigger(FLOW_SOLAR_STOPPED, {
        device: watcher.name || watcher.deviceId, power: round(stopped.powerBefore), minutes: stopped.minutes,
      });
    }
  },

  /** A followed value changed (also called every minute, so durations run out in time). */
  updateHome(now = Date.now()) {
    if (this.isStarting) return;
    // Counted and timed for the diagnostics report: is it worth running this less often?
    const started = performance.now();
    // Under a second after the one before: running at most once a second would have saved this one.
    if (started - this.lastHomeUpdateAt < 1000) this.metrics.count('homeUpdatesWithin1s');
    this.lastHomeUpdateAt = started;
    this.runHomeUpdate(now);
    this.metrics.count('homeUpdates');
    this.metrics.count('homeUpdateMicros', Math.round((performance.now() - started) * 1000));
  },

  /** The work of updateHome(). */
  runHomeUpdate(now) {
    this.updateHomeMeter(now); // also without a setup: the meter then shows no value
    if (!this.homeSetup.config) return;
    this.updatePeaks(now);
    this.updateCharge(now);
    this.updateDayPeaks(now);
    this.checkSolarStopped(now);
    this.checkSurplusFlows(now);
    this.checkEvFromBatteryFlows(now);
    this.checkBatteryIdleFlows(now);
    this.checkPeakFlows(now);
  },

  /** From onTick(). */
  tickHome(now) {
    // Forget the state of limits that no flow uses any more.
    if (TRIGGERS_WITH_ARGS.every((id) => this.flowArgs.has(id))) {
      this.thresholds.retain([
        ...this.flowArgs.get(FLOW_SURPLUS).map(surplusKey),
        ...this.flowArgs.get(FLOW_VOLTAGE).map(voltageKey),
        ...this.flowArgs.get(FLOW_PHASE).map(phaseKey),
        ...this.flowArgs.get(FLOW_EV_BATTERY).map(evBatteryKey),
        ...this.flowArgs.get(FLOW_BATTERY_IDLE).map(batteryIdleKey),
      ]);
    }
    this.ensureMeterDevices(now)
      .catch((err) => this.error('Could not watch the grid meters:', err.message));
    this.ensureVoltage(now);
    this.ensureCurrent(now);
    this.updateHome(now);
    this.checkVoltageFlows(now);
    this.checkCurrentFlows(now);
    this.updateFreeCurrent(now);
    this.emitVoltage(now);
    this.emitCurrent(now);
    this.findSteering(now).catch((err) => this.error('Could not look for Grid Rewards:', err.message));
    const readings = this.minuteReadings(now); // worked out once for both
    this.tickBaseLoad(now, readings); // before recordHistory: the day's row holds the figure
    this.tickDayCurve(now, readings);
    this.tickDayPeaks(now);
    this.tickPhaseHistory(now);
    this.tickDayGaps(now); // before recordHistory: the day's row holds the count
    this.tickBatteryCapacity(now);
    this.recordHistory(now);
    this.checkBaseLoad(now);
    // The cards tell when a flow changes (card.on('update') above): this is only a safety net, so
    // it does not need to ask Homey for the flows' arguments every minute.
    if (!this.lastFlowArgsRefresh || now - this.lastFlowArgsRefresh >= FLOW_ARGS_REFRESH_MS) {
      this.lastFlowArgsRefresh = now;
      for (const cardId of TRIGGERS_WITH_ARGS) this.refreshFlowArgs(cardId);
    }
  },

  /** After startup, when the devices are listened to again. */
  refreshHome() {
    this.pinHomeSetup();
    this.ensureVoltage();
    this.ensureCurrent();
    this.updateHome();
  },
};
