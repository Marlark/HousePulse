'use strict';

/**
 * What the smaller widgets show (widgets/phase_current, compact_flow and base_load). They have no
 * device settings of their own: they show the devices the app already follows for the Energy Flow
 * widget (see lib/HomeSetup.js), and ask for their figures every now and then.
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

module.exports = {
  /**
   * Compact widget: grid, solar and home right now (W, null when unknown), and today's kWh.
   * Counted like the home meter: a followed device without a value leaves the figure unknown.
   */
  getCompactView(now = Date.now()) {
    this.metrics.count('compactViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const { config } = this.homeSetup;
    if (!config) return { starting: false, configured: false, serverTime: now };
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

  /** Phase current widget: the current per phase, today's highest of each, and the main fuse. */
  getPhaseView(now = Date.now()) {
    this.metrics.count('phaseViewCalls');
    if (this.isStarting) return { starting: true, serverTime: now };
    const { config } = this.homeSetup;
    const live = config ? this.phases.get(now) : null;
    const peaks = config ? this.phases.dayPeaks(now) : {};
    const names = new Set([...(live ? live.phases.map((p) => p.phase) : []), ...Object.keys(peaks)]);
    return {
      starting: false,
      configured: Boolean(config),
      fuse: config ? this.homeSetup.mainFuse(now) : null,
      phases: [...names].sort((a, b) => a.localeCompare(b)).map((phase) => {
        const current = live && live.phases.find((p) => p.phase === phase);
        return {
          phase,
          amps: current ? current.amps : null,
          max: peaks[phase] ? peaks[phase].amps : null,
          maxAt: peaks[phase] ? peaks[phase].at : null,
        };
      }),
      timeZone: this.homey.clock.getTimezone(),
      serverTime: now,
    };
  },
};
