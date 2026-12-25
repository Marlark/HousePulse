'use strict';

/**
 * Flow cards that report something that has finished: the daily summary just after midnight, and
 * the EV charging session (see lib/ChargeSession.js).
 *
 * Methods of the HousePulse app (app.js puts them on the app class), so `this` is the app.
 */

const FlowLogic = require('../../widgets/energy_flow_dash/public/js/flow-logic');
const FlowTexts = require('../FlowTexts');
const { daysBefore, isPartial, mondayOf } = require('../DayHistory');
const { MAX_POWER_AGE_MS } = require('../SolarSplit');
const { FLOW_MONTH_SUMMARY, FLOW_DAY_SUMMARY, FLOW_NEW_RECORD, FLOW_WEEK_SUMMARY, FLOW_BASE_LOAD, BASE_USUAL_MIN_NIGHTS, FLOW_CHARGE_DONE, CHARGE_MAX_AGE_MS } = require('./constants');

const round = (value, decimals = 0) => Math.round(value * 10 ** decimals) / 10 ** decimals;
// Flow tags can't be empty: an unknown figure is 0, and left out of the summary text.
const kwhTag = (value) => (value === null ? 0 : round(value, 2));
const percentTag = (share) => (share === null ? 0 : round(share * 100));

module.exports = {
  /**
   * The summaries of what has ended since the last day seen (saved, so a midnight the app was down
   * for counts too): yesterday's, last week's and last month's. Nothing older is sent, as the
   * cards speak of yesterday and last month. From onTick().
   */
  sendDueSummaries(now = Date.now()) {
    // After the sources are back: their meters may still add to the day that ended.
    if (this.isStarting || !this.startup.restoredAt) return;
    const date = this.ledger.today(now);
    const last = this.summaryDay;
    if (last && date <= last) return;
    this.summaryDay = date;
    if (!last) return;
    this.tickStep('day summary', () => this.sendDaySummary(daysBefore(date, 1)));
    if (mondayOf(last) !== mondayOf(date)) this.tickStep('week summary', () => this.sendWeekSummary(daysBefore(mondayOf(date), 7)));
    // The month's last day was added to it by this tick (see recordHistory).
    if (last.slice(0, 7) !== date.slice(0, 7)) {
      this.tickStep('month summary', () => this.sendMonthSummary(daysBefore(`${date.slice(0, 7)}-01`, 1).slice(0, 7)));
    }
    this.saveState(); // at once, so they are not sent again after a crash
  },

  /**
   * The day that just ended, as its history row: what HousePulse showed the last minute it ran
   * that day.
   */
  sendDaySummary(date) {
    const row = this.history.days.get(date);
    if (!row) return;
    this.runTrigger(FLOW_DAY_SUMMARY, {
      summary: FlowTexts.daySummary(row, this.homey.i18n.getLanguage(), { partial: isPartial(this.history.days, date) }),
      date,
      missing_minutes: typeof row.gapMinutes === 'number' ? row.gapMinutes : 0,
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
   * The week (Monday to Sunday) that just ended, from its history rows. From sendDueSummaries() in
   * a new week. A figure is the sum of the days that have it; `days` says how many days
   * there are.
   */
  sendWeekSummary(monday) {
    const rows = Array.from({ length: 7 }, (_, i) => this.history.days.get(daysBefore(monday, -i))).filter(Boolean);
    const known = (key) => rows.map((row) => row[key]).filter((v) => typeof v === 'number');
    const sum = (key) => (known(key).length ? known(key).reduce((a, b) => a + b, 0) : null);
    const totals = {
      bought: sum('bought'), sold: sum('sold'), solar: sum('solar'), ev: sum('ev'), days: rows.length,
    };
    if (['bought', 'sold', 'solar', 'ev'].every((key) => totals[key] === null)) return;
    totals.incompleteDays = Array.from({ length: 7 }, (_, i) => daysBefore(monday, -i))
      .filter((date) => this.history.days.has(date) && isPartial(this.history.days, date)).length;
    const shares = known('selfSufficiency');
    totals.selfSufficiency = shares.length ? sum('selfSufficiency') / shares.length : null;
    // The car's solar share only when every day with charging has one (as in the car report).
    const charged = rows.filter((row) => row.ev > 0);
    totals.evSolarShare = charged.length && charged.every((row) => typeof row.evSolarShare === 'number')
      ? charged.reduce((a, row) => a + row.ev * row.evSolarShare, 0) / charged.reduce((a, row) => a + row.ev, 0) : null;
    this.runTrigger(FLOW_WEEK_SUMMARY, {
      summary: FlowTexts.weekSummary(totals, this.homey.i18n.getLanguage()),
      week_start: monday,
      bought: kwhTag(totals.bought),
      sold: kwhTag(totals.sold),
      solar: kwhTag(totals.solar),
      ev: kwhTag(totals.ev),
      ev_solar_share: percentTag(totals.evSolarShare),
      self_sufficiency: percentTag(totals.selfSufficiency),
      days: totals.days,
      incomplete_days: totals.incompleteDays,
    });
  },

  /**
   * The month that just ended, from the month totals (lib/PeriodTotals.js). From sendDueSummaries()
   * in a new month, after the month's last day has been added.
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

  /**
   * Count the stored days for the records, and run the card for a record that was beaten. The first
   * value of a record is no news, and neither is what an import brings (it does not come here).
   */
  foldRecords(now = Date.now()) {
    const before = { ...this.records.best };
    if (!this.records.fold(this.history.days, this.ledger.today(now))) return;
    for (const [kind, best] of Object.entries(this.records.best)) {
      if (!before[kind] || !(best.value > before[kind].value)) continue;
      this.runTrigger(FLOW_NEW_RECORD, { ...FlowTexts.recordText(kind, best.value, this.homey.i18n.getLanguage()), date: best.date });
    }
  },

  /**
   * From tickHome(): once a night, after it is over, compare its base load with the average of the
   * week before. The flows say how much higher it must be to run.
   */
  checkBaseLoad(now = Date.now()) {
    if (this.isStarting) return;
    const clock = this.localClock(now);
    if (this.baseAlarm.date === clock.date) return;
    const watts = this.baseLoad.figure(clock);
    if (watts === null) return;
    this.baseAlarm = { ...this.baseAlarm, date: clock.date };
    this.saveState(); // at once, so it does not run again after a crash
    const earlier = Array.from({ length: 7 }, (_, i) => daysBefore(clock.date, i + 1))
      // The night of the day the devices changed, and before it, may be the old devices'.
      .filter((date) => !this.baseAlarm.since || date > this.baseAlarm.since)
      .map((date) => this.history.days.get(date))
      .map((row) => (row ? row.baseLoad : null))
      .filter((value) => typeof value === 'number' && value > 0);
    if (earlier.length < BASE_USUAL_MIN_NIGHTS) return;
    const usual = earlier.reduce((a, b) => a + b, 0) / earlier.length;
    const rise = Math.round((watts / usual - 1) * 100);
    if (rise > 0) this.runTrigger(FLOW_BASE_LOAD, { watts, usual: Math.round(usual), rise }, { rise });
  },
};
