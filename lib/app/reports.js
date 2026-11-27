'use strict';

/**
 * Flow cards that report something that has finished: the daily summary just after midnight, and
 * the EV charging session (see lib/ChargeSession.js).
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const FlowTexts = require('../FlowTexts');
const { MAX_POWER_AGE_MS } = require('../SolarSplit');
const { FLOW_DAY_SUMMARY, FLOW_CHARGE_DONE, CHARGE_MAX_AGE_MS } = require('./constants');

const round = (value, decimals = 0) => Math.round(value * 10 ** decimals) / 10 ** decimals;
// Flow tags can't be empty: an unknown figure is 0, and left out of the summary text.
const kwhTag = (value) => (value === null ? 0 : round(value, 2));
const percentTag = (share) => (share === null ? 0 : round(share * 100));

module.exports = {
  /**
   * The day that just ended, as its history row: what HousePulse showed the last minute before
   * midnight. From onTick() on the first tick of a new day.
   */
  sendDaySummary(date) {
    const row = this.history.days.get(date);
    if (!row) return;
    this.runTrigger(FLOW_DAY_SUMMARY, {
      summary: FlowTexts.daySummary(row, this.homey.i18n.getLanguage()),
      date,
      bought: kwhTag(row.bought),
      sold: kwhTag(row.sold),
      solar: kwhTag(row.solar),
      self_sufficiency: percentTag(row.selfSufficiency),
      ev: kwhTag(row.ev),
      ev_solar_share: percentTag(row.evSolarShare),
      battery_charged: kwhTag(row.batteryCharged),
      battery_from_grid: kwhTag(row.batteryFromGrid),
      battery_sold: kwhTag(row.batterySold),
    });
  },

  /**
   * The followed chargers' power (W), or null when none is known. Older values count than
   * elsewhere: many chargers only report changes, and a steady charge can last for hours.
   */
  chargerPower(now) {
    let total = null;
    for (const sourceId of this.homeSetup.config.ev) {
      const watched = this.watchedSource(sourceId);
      const power = watched && watched.watcher.available ? this.ledger.getPower(sourceId) : null;
      if (!power || (typeof power.ts === 'number' && now - power.ts > CHARGE_MAX_AGE_MS)) continue;
      total = (total || 0) + Math.abs(power.value);
    }
    return total;
  },

  /** Follow the charging session of the followed EV chargers. From updateHome(). */
  updateCharge(now = Date.now()) {
    const { config } = this.homeSetup;
    if (!config || !config.ev.length) {
      this.charge.reset();
      return;
    }
    const powers = this.homePowers(now, MAX_POWER_AGE_MS);
    const split = this.homeSplit(now); // null without solar
    const ended = this.charge.update({
      key: JSON.stringify(config.ev),
      watts: this.chargerPower(now),
      // Without current values for the mix, the session keeps the last known solar share.
      solarShare: powers && split ? FlowLogic.energyMix(powers, split.batterySolarShare).solarShare : null,
    }, now);
    if (!ended) return;

    const minutes = Math.round(ended.durationMs / 60000);
    const solarShare = split ? Math.min(1, ended.solarKwh / ended.kwh) : null;
    this.runTrigger(FLOW_CHARGE_DONE, {
      summary: FlowTexts.chargeSummary({ kwh: ended.kwh, minutes, solarShare }, this.homey.i18n.getLanguage()),
      energy: round(ended.kwh, 2),
      duration: minutes,
      solar_share: percentTag(solarShare),
    });
  },
};
