'use strict';

/**
 * What the smaller widgets show (widgets/phase_current, compact_flow and base_load). They have no
 * device settings of their own: they show the devices the app already follows for the Energy Flow
 * widget (see lib/HomeSetup.js), and ask for their figures every now and then.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const { KEEP_DAYS } = require('../DayHistory');
const PowerHistory = require('../PowerHistory');
const DayCurve = require('../DayCurve');

module.exports = {
  /** The date and time of day in Homey's time zone. */
  localClock(now = Date.now()) {
    const minutes = this.minuteOfDay(now);
    return { date: this.ledger.today(now), hour: Math.floor(minutes / 60), minute: minutes % 60 };
  },

  /**
   * One reading of the followed devices for the minute's counting (base load and day curve): grid,
   * solar and the home's consumption (W), each null, not 0, when a followed device has no value
   * (see completePowers). Worked out once for both, from tickHome().
   */
  minuteReadings(now = Date.now()) {
    const { config } = this.homeSetup;
    if (this.isStarting || !config) return null; // not every device is read yet
    const all = this.completePowers(['grid', 'solar', 'other', 'ev', 'battery'], now);
    if (all) {
      return {
        grid: all.grid,
        solar: config.solar.length ? all.solar : null,
        home: this.homeFrom(all),
        battery: config.battery.length ? all.battery : null,
        ev: config.ev.length ? all.ev : null,
      };
    }
    // One device without a value stops the home figure, but not the figures of the others.
    const one = (role) => {
      if (!config[role].length) return null;
      const powers = this.completePowers(role === 'grid' ? ['grid'] : ['grid', role], now);
      return powers ? powers[role] : null;
    };
    return {
      grid: one('grid'), solar: one('solar'), home: null, battery: one('battery'), ev: one('ev'),
    };
  },

  /** From tickHome(): one reading of the home's consumption a minute for the night's base load. */
  tickBaseLoad(now = Date.now(), readings = this.minuteReadings(now)) {
    if (readings && readings.home !== null) this.baseLoad.add(readings.home, this.localClock(now));
  },

  /** From tickHome(): one reading a minute of grid, solar and home for the curve of the day (W). */
  tickDayCurve(now = Date.now(), readings = this.minuteReadings(now)) {
    if (!readings) return;
    // 100 while a Grid Rewards session controls the battery: a quarter's average is its share (%).
    // The session is known also when a meter has no value for a while.
    const steered = this.homeSetup.config.battery.length ? this.steeringNow() : null;
    this.dayCurve.add(steered === null ? readings : { ...readings, gridRewards: steered ? 100 : 0 }, this.localClock(now));
  },

  /** Day Curve widget: the quarter-hour curves of today, and today's kWh. */
  getDayCurveView(now = Date.now()) {
    this.metrics.count('dayCurveViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const { config } = this.homeSetup;
    if (!config) return { starting: false, configured: false, serverTime: now };
    this.homeSetup.use(now);
    const clock = this.localClock(now);
    const today = this.cachedAnswer('compactToday', now, () => {
      const figures = this.todayFigures(now);
      return { bought: figures.bought, sold: figures.sold, solar: figures.solar };
    });
    return {
      starting: false,
      configured: true,
      hasSolar: config.solar.length > 0,
      hasBattery: config.battery.length > 0,
      hasEv: config.ev.length > 0,
      date: clock.date,
      slotMinutes: DayCurve.SLOT_MINUTES,
      // The quarter hour going on: what comes after it has not happened.
      nowSlot: clock.hour * (60 / DayCurve.SLOT_MINUTES) + Math.floor(clock.minute / DayCurve.SLOT_MINUTES),
      // When the quarter hour going on ends (server time): the curve has a new point then.
      nextSlotAt: now - (now % 60000) + (DayCurve.SLOT_MINUTES - (clock.minute % DayCurve.SLOT_MINUTES)) * 60000,
      curves: this.dayCurve.curves(clock.date),
      today,
      serverTime: now,
    };
  },

  /** Records widget: the best days so far, and from when they are counted. */
  getRecordsView(now = Date.now()) {
    this.metrics.count('recordsViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    this.homeSetup.use(now);
    this.foldRecords(now);
    const { best, since } = this.records.toJSON() || { best: {}, since: null };
    const pick = (kind) => (best[kind] ? { value: best[kind].value, date: best[kind].date } : null);
    return {
      starting: false,
      configured: Boolean(this.homeSetup.config),
      since,
      solar: pick('solar'),
      self: pick('self'),
      noBuy: pick('noBuy'),
      serverTime: now,
    };
  },

  /** Base load widget: the figure of every stored night, oldest first. */
  getBaseLoadView(now = Date.now()) {
    this.metrics.count('baseLoadViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const today = this.ledger.today(now);
    this.homeSetup.use(now);
    return {
      starting: false,
      configured: Boolean(this.homeSetup.config),
      today,
      nights: this.history.list(KEEP_DAYS, today)
        .filter((day) => day.baseLoad !== null && day.baseLoad !== undefined)
        .map(({ date, baseLoad }) => ({ date, watts: baseLoad })),
      serverTime: now,
    };
  },

  /**
   * Compact widget: grid, solar and home right now (W, null when unknown), and today's kWh.
   * Counted like the home meter: a followed device without a value leaves the figure unknown.
   */
  getCompactView(now = Date.now()) {
    this.metrics.count('compactViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const { config } = this.homeSetup;
    if (!config) return { starting: false, configured: false, serverTime: now };
    this.homeSetup.use(now);
    const hasSolar = config.solar.length > 0;
    const grid = this.completePowers(['grid'], now);
    const solar = hasSolar ? this.completePowers(['grid', 'solar'], now) : null;
    const today = this.cachedAnswer('compactToday', now, () => {
      const figures = this.todayFigures(now);
      return { bought: figures.bought, sold: figures.sold, solar: figures.solar };
    });
    return {
      starting: false,
      configured: true,
      hasSolar,
      grid: grid ? grid.grid : null,
      solar: solar ? solar.solar : null,
      home: this.homeConsumption(now),
      today,
      serverTime: now,
    };
  },

  /**
   * From tickHome(): the current of each phase into its 24-hour curve, in tenths of an ampere (the
   * curve keeps whole numbers). A phase that has no value now is unknown from now on.
   */
  tickPhaseHistory(now = Date.now()) {
    if (this.isStarting) return;
    const live = this.homeSetup.config ? this.phases.get(now) : null;
    const now10 = new Map();
    for (const { phase, amps } of live ? live.phases : []) now10.set(phase, Math.max(now10.get(phase) || 0, amps));
    for (const phase of new Set([...now10.keys(), ...this.phaseHistory.held.keys()])) {
      this.phaseHistory.update(phase, now10.has(phase) ? Math.round(now10.get(phase) * 10) : null, now);
    }
    this.phaseHistory.prune(now);
  },

  /** Phase current widget: the current per phase, today's highest of each, and the main fuse. */
  getPhaseView(now = Date.now()) {
    this.metrics.count('phaseViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const { config } = this.homeSetup;
    this.homeSetup.use(now);
    const live = config ? this.phases.get(now) : null;
    const peaks = config ? this.phases.dayPeaks(now) : {};
    const curveOf = (phase) => this.phaseHistory.curve(phase, now).map((v) => (v === null ? null : v / 10));
    const curves = config ? Object.fromEntries([...this.phaseHistory.series.keys()].map((phase) => [phase, curveOf(phase)])) : {};
    const names = new Set([...(live ? live.phases.map((p) => p.phase) : []), ...Object.keys(peaks), ...Object.keys(curves)]);
    return {
      starting: false,
      configured: Boolean(config),
      fuse: config ? this.homeSetup.mainFuse(now) : null,
      phases: [...names].sort((a, b) => a.localeCompare(b)).map((phase) => {
        // Meters with the same phase name: the highest, as in the curve and in today's highest.
        const current = live && live.phases.filter((p) => p.phase === phase).sort((a, b) => b.amps - a.amps)[0];
        return {
          phase,
          amps: current ? current.amps : null,
          max: peaks[phase] ? peaks[phase].amps : null,
          maxAt: peaks[phase] ? peaks[phase].at : null,
          curve: curves[phase] || null,
        };
      }),
      bucketMs: PowerHistory.BUCKET_MS,
      // Where the last quarter hour of the curves ends.
      end: (Math.floor(now / PowerHistory.BUCKET_MS) + 1) * PowerHistory.BUCKET_MS,
      timeZone: this.homey.clock.getTimezone(),
      serverTime: now,
    };
  },
};
