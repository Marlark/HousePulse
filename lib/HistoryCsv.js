'use strict';

/**
 * The daily history (lib/DayHistory.js) as CSV: comma separated, dot decimals, ISO dates and
 * English column names with units, the same in every language so that tools can rely on it.
 * An unknown figure is an empty cell.
 */

// [column, history field, factor, decimals]
const COLUMNS = [
  ['bought_kwh', 'bought', 1, 3],
  ['sold_kwh', 'sold', 1, 3],
  ['solar_kwh', 'solar', 1, 3],
  ['ev_kwh', 'ev', 1, 3],
  ['self_sufficiency_pct', 'selfSufficiency', 100, 1],
  ['ev_solar_share_pct', 'evSolarShare', 100, 1],
  ['battery_charged_kwh', 'batteryCharged', 1, 3],
  ['battery_from_grid_kwh', 'batteryFromGrid', 1, 3],
  ['battery_to_home_kwh', 'batteryToHome', 1, 3],
  ['battery_to_ev_kwh', 'batteryToEv', 1, 3],
  ['battery_sold_kwh', 'batterySold', 1, 3],
  ['battery_meter_in_kwh', 'batteryIn', 1, 3],
  ['battery_meter_out_kwh', 'batteryOut', 1, 3],
  ['battery_level_pct', 'batterySoc', 1, 1],
  ['max_grid_voltage_v', 'maxVolts', 1, 1],
  ['values_missing_min', 'gapMinutes', 1, 0],
  // Added in 1.2.7, at the end so that sheets reading the columns by position keep working.
  ['without_grid_min', 'offGridMinutes', 1, 0],
  ['battery_lowest_level_pct', 'batteryMinSoc', 1, 1],
  ['battery_below_reserve_min', 'batteryLowMinutes', 1, 0],
];
const HEADER = ['date', 'complete', ...COLUMNS.map(([name]) => name)];

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
// Counts and levels alone say nothing about the day (as in DayHistory.record).
const NOT_DATA = new Set(['batterySoc', 'gapMinutes', 'offGridMinutes', 'batteryMinSoc', 'batteryLowMinutes']);
const hasData = (row) => COLUMNS.some(([, field]) => !NOT_DATA.has(field) && isNumber(row[field]));

/**
 * @param {object[]} rows History rows with `date`, oldest first. Days without data are left out.
 * @param {string} today A day still going on is never complete.
 * @returns {{ csv: string, days: number, from: string|null, to: string|null }}
 */
function historyCsv(rows, today) {
  const used = rows.filter(hasData);
  const lines = used.map((row) => [
    row.date,
    row.complete === 1 && row.date !== today ? 'yes' : 'no',
    ...COLUMNS.map(([, field, factor, decimals]) => (isNumber(row[field])
      ? String(Number((row[field] * factor).toFixed(decimals))) : '')),
  ].join(','));
  return {
    csv: `${[HEADER.join(','), ...lines].join('\r\n')}\r\n`,
    days: used.length,
    from: used.length ? used[0].date : null,
    to: used.length ? used[used.length - 1].date : null,
  };
}

module.exports = { historyCsv, HEADER };
