'use strict';

/**
 * The last 7 finished days against the 7 before them, from the day rows of the history
 * (lib/DayHistory.js), for the Energy History widget.
 *
 *   { solar, bought, sold, selfSufficiency }, each { now, before } or null.
 *
 * A figure is compared only when all 14 days are whole and have it: a week with a day missing or
 * cut short would look lower than it was. Today is left out, as it is not over. Self-sufficiency is the average of the days.
 */

const { daysBefore } = require('./DayHistory');
const { MAX_GAP_MINUTES } = require('./Records');

const KINDS = ['solar', 'bought', 'sold', 'selfSufficiency'];
const round = (v) => Math.round(v * 1000) / 1000;

function weekCompare(rows, today) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const week = (first) => Array.from({ length: 7 }, (_, i) => byDate.get(daysBefore(today, first - i)));
  const current = week(7);
  const earlier = week(14);
  const result = Object.fromEntries(KINDS.map((kind) => {
    const total = (days) => {
      // As for the records: days seen from start to end, without an hour or more of missing values.
      const values = days.map((row) => (row && row.complete === 1 && !(row.gapMinutes >= MAX_GAP_MINUTES) ? row[kind] : null));
      if (!values.every((v) => typeof v === 'number')) return null;
      const sum = values.reduce((a, b) => a + b, 0);
      return round(kind === 'selfSufficiency' ? sum / values.length : sum);
    };
    const now = total(current);
    const before = total(earlier);
    return [kind, now === null || before === null ? null : { now, before }];
  }));
  return Object.values(result).some(Boolean) ? result : null;
}

module.exports = { weekCompare };
