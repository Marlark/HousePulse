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
const { FLOW_MONTH_SUMMARY, FLOW_DAY_SUMMARY, FLOW_CHARGE_DONE, CHARGE_MAX_AGE_MS } = require('./constants');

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
      battery_to_home: kwhTag(row.batteryToHome),
      battery_to_ev: kwhTag(row.batteryToEv),
    });
  },

  /**
   * The month that just ended, from the month totals (lib/PeriodTotals.js). From onTick() on the
   * first tick of a new month, after the month's last day has been added.
   */
  sendMonthSummary(month) {
    const totals = this.periodTotals.month(month);
    if (!totals || ['bought', 'sold', 'solar', 'ev'].every((key) => totals[key] === null)) return;
    const [year, number] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, number, 0)).getUTCDate();
    this.runTrigger(FLOW_MONTH_SUMMARY, {
      summary: FlowTexts.monthSummary(month, totals, daysInMonth, this.homey.i18n.getLanguage()),
      month,
      bought: kwhTag(totals.bought),
      sold: kwhTag(totals.sold),
      solar: kwhTag(totals.solar),
      ev: kwhTag(totals.ev),
      days: totals.days,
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
      if (!power) continue;
      // An idle charger doesn't report for days: a value near 0 stays true.
      const old = typeof power.ts === 'number' && now - power.ts > CHARGE_MAX_AGE_MS;
      if (old && Math.abs(power.value) >= FlowLogic.IDLE_THRESHOLD_W) continue;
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
    this.chargeLog.add({
      startedAt: ended.startedAt, endedAt: ended.endedAt, kwh: ended.kwh, solarShare,
    });
    this.runTrigger(FLOW_CHARGE_DONE, {
      summary: FlowTexts.chargeSummary({ kwh: ended.kwh, minutes, solarShare }, this.homey.i18n.getLanguage()),
      energy: round(ended.kwh, 2),
      duration: minutes,
      solar_share: percentTag(solarShare),
    });
  },
};
