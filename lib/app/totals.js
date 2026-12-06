'use strict';

/**
 * Today's totals pushed to the widgets: kWh per source (lib/EnergyLedger.js) and the energy mix
 * (lib/SolarSplit.js: self-sufficiency, solar self-use, charged from solar).
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const Sun = require('../Sun');
const {
  EVENTS, TODAY_EMIT_MIN_DELTA_KWH, SPLIT_EMIT_MIN_DELTA_KWH, DEBUG_ENABLED, SUN_UP_DEG,
} = require('./constants');

module.exports = {
  /** Push today's totals for a source when they changed noticeably. */
  emitToday(watcher, sourceId) {
    const today = this.ledger.get(sourceId);
    if (!today) return;

    const last = watcher.lastEmittedToday.get(sourceId);
    const changed = !last
      || Math.abs(today.inKwh - last.in) >= TODAY_EMIT_MIN_DELTA_KWH
      || Math.abs(today.outKwh - last.out) >= TODAY_EMIT_MIN_DELTA_KWH;
    if (!changed) return;

    watcher.lastEmittedToday.set(sourceId, { in: today.inKwh, out: today.outKwh });
    if (DEBUG_ENABLED) this.debugStats.todayEvents++;
    this.metrics.count('realtimeToday');
    this.homey.api.realtime(EVENTS.today, { sourceId, ...today });
  },

  /**
   * Whether the sun is down at Homey's location (for spotting a "solar" value that includes the
   * battery). Without a location the check is off.
   */
  isNight(now) {
    try {
      const geo = this.homey.geolocation;
      return Sun.isNight(now, geo.getLatitude(), geo.getLongitude());
    } catch (err) {
      return false;
    }
  },

  /** True while the sun is high enough for solar panels to produce (false when unknown). */
  isSunUp(now) {
    try {
      const geo = this.homey.geolocation;
      const latitude = geo.getLatitude();
      const longitude = geo.getLongitude();
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
      return Sun.elevation(now, latitude, longitude) > SUN_UP_DEG;
    } catch (err) {
      return false;
    }
  },

  /** Integrate "charged from solar" up to now with the latest powers. */
  updateSplit(now = Date.now()) {
    this.split.update((sourceId) => this.ledger.getPower(sourceId), now);
  },

  /** Push the "charged from solar" totals that changed noticeably. */
  emitSplits(now = Date.now()) {
    for (const key of this.split.entries.keys()) {
      const totals = this.split.get(key, now);
      const last = this.lastEmittedSplit.get(key);
      const changed = !last || last.date !== totals.date
        || ['evKwh', 'evSolarKwh', 'batteryKwh', 'batterySolarKwh', 'batteryDischargedKwh', 'batterySoldKwh',
          'batteryEvKwh', 'batteryHomeKwh', 'useKwh', 'useSolarKwh', 'solarKwh', 'solarSoldKwh', 'nightSolarKwh']
          .some((k) => Math.abs(totals[k] - last[k]) >= SPLIT_EMIT_MIN_DELTA_KWH)
        // The battery node shows its solar share: send it when it moves a whole percent.
        || totals.batteryShareKnown !== last.batteryShareKnown
        || Math.abs(totals.batterySolarShare - last.batterySolarShare) >= 0.01;
      if (!changed) continue;
      this.lastEmittedSplit.set(key, totals);
      this.metrics.count('realtimeSplit');
      this.homey.api.realtime(EVENTS.split, { key, ...totals });
    }
  },
};
