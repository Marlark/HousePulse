'use strict';

/**
 * Power peaks for capacity tariffs: the average power bought from the grid in each clock hour,
 * and the month's three highest hours on three different days.
 *
 * An hour's average in kW equals the energy bought in that hour in kWh. It is integrated from the
 * live grid power (holding the last value between reports), so it is an estimate: the grid
 * company's own meter decides the bill. Time without a current meter value (app not running,
 * meter unavailable or silent) is not counted.
 *
 * Clock hours are counted from UTC, which matches local hours in time zones a whole number of
 * hours from UTC (all of the Nordics).
 */

const HOUR_MS = 60 * 60 * 1000;
// Longer gaps are not integrated (app restart, meter silent).
const MAX_INTEGRATION_GAP_MS = 10 * 60 * 1000;
const TOP_DAYS = 3;
const KEEP_MONTHS = 2;

const hourStart = (ts) => Math.floor(ts / HOUR_MS) * HOUR_MS;

class PowerPeaks {

  /**
   * @param {object} opts
   * @param {(ts: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {object} [opts.data] Persisted state from toJSON().
   */
  constructor({ today, data }) {
    this.today = today;
    this.hour = null; // { start, kwh }
    this.months = {}; // 'YYYY-MM' -> { 'YYYY-MM-DD': { kw, start } }
    this.last = null; // { watts, ts }: not persisted, the gap since a restart is unknown
    if (data && typeof data === 'object') {
      if (data.hour && Number.isFinite(data.hour.start) && Number.isFinite(data.hour.kwh)) this.hour = { ...data.hour };
      if (data.months && typeof data.months === 'object') this.months = JSON.parse(JSON.stringify(data.months));
    }
  }

  /** Forget everything: the grid meter changed, so old values are another meter's. */
  reset() {
    this.hour = null;
    this.months = {};
    this.last = null;
  }

  /** Integrate the held power up to now, then hold `importW` (null = unknown). */
  update(importW, now = Date.now()) {
    const { last } = this;
    if (last && now < last.ts) return;
    if (last && last.watts !== null && now - last.ts <= MAX_INTEGRATION_GAP_MS) {
      let from = last.ts;
      while (from < now) {
        const to = Math.min(now, hourStart(from) + HOUR_MS);
        this.roll(from);
        this.hour.kwh += (last.watts * (to - from)) / 3.6e9; // W·ms → kWh
        from = to;
      }
    }
    this.roll(now);
    const watts = typeof importW === 'number' && Number.isFinite(importW) ? Math.max(0, importW) : null;
    this.last = { watts, ts: now };
  }

  /** Move to the hour of `ts`, filing the finished one. */
  roll(ts) {
    const start = hourStart(ts);
    if (this.hour && this.hour.start === start) return;
    if (this.hour) this.file(this.hour);
    this.hour = { start, kwh: 0 };
  }

  file({ start, kwh }) {
    if (!(kwh > 0)) return;
    const date = this.today(start);
    const month = date.slice(0, 7);
    const days = this.months[month] || {};
    this.months[month] = days;
    if (!days[date] || kwh > days[date].kw) days[date] = { kw: kwh, start };
    for (const old of Object.keys(this.months).sort().slice(0, -KEEP_MONTHS)) delete this.months[old];
  }

  /**
   * The running hour: `average` = bought so far as an hourly average (kW), `forecast` = where the
   * hour ends if the current power holds (null when unknown), `elapsedMs` since the hour began.
   */
  status(now = Date.now()) {
    const start = hourStart(now);
    const average = this.hour && this.hour.start === start ? this.hour.kwh : 0;
    const watts = this.last && now - this.last.ts <= MAX_INTEGRATION_GAP_MS ? this.last.watts : null;
    return {
      start,
      average,
      forecast: watts === null ? null : average + (watts / 1000) * ((start + HOUR_MS - now) / HOUR_MS),
      elapsedMs: now - start,
    };
  }

  /** This month's highest finished hours on different days: [{ date, kw, start }], highest first. */
  top(now = Date.now()) {
    const days = this.months[this.today(now).slice(0, 7)] || {};
    return Object.entries(days)
      .map(([date, { kw, start }]) => ({ date, kw, start }))
      .sort((a, b) => b.kw - a.kw)
      .slice(0, TOP_DAYS);
  }

  toJSON() {
    return { hour: this.hour, months: this.months };
  }

}

module.exports = PowerPeaks;
module.exports.HOUR_MS = HOUR_MS;
