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
  // Added with the Base Load widget: the home's lowest steady use during the night (W).
  ['base_load_w', 'baseLoad', 1, 0],
  // The night (18:00–08:00) that ended that morning: 1 the battery lasted, and when it did not.
  ['battery_lasted_night', 'nightLasted', 1, 0],
  ['battery_empty_at_min', 'nightEmptyAt', 1, 0],
  ['grid_rewards_min', 'gridRewardMinutes', 1, 0],
];
const HEADER = ['date', 'complete', ...COLUMNS.map(([name]) => name)];

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
// Counts and levels alone say nothing about the day (as in DayHistory.record).
const NOT_DATA = new Set(['batterySoc', 'gapMinutes', 'offGridMinutes', 'batteryMinSoc', 'batteryLowMinutes', 'baseLoad', 'nightLasted', 'nightEmptyAt', 'gridRewardMinutes']);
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

/* ---------------- Reading a file again ---------------- */

const MAX_TEXT = 300000;
const MAX_LINES = 1000;
// The widest range each column can have in a real day (after the factor is taken away).
const LIMITS = {
  bought: [0, 6000], sold: [0, 6000], solar: [0, 6000], ev: [0, 6000],
  selfSufficiency: [0, 1], evSolarShare: [0, 1],
  batteryCharged: [0, 6000], batteryFromGrid: [0, 6000], batteryToHome: [0, 6000], batteryToEv: [0, 6000],
  batterySold: [0, 6000], batteryIn: [0, 6000], batteryOut: [0, 6000],
  batterySoc: [0, 100], batteryMinSoc: [0, 100], maxVolts: [0, 1000],
  // 1500 minutes: a day of 25 hours, when the clock goes back (lib/DayGaps.js counts real minutes).
  baseLoad: [0, 100000],
  nightLasted: [0, 1], nightEmptyAt: [0, 1439], gridRewardMinutes: [0, 1500],
  gapMinutes: [0, 1500], offGridMinutes: [0, 1500], batteryLowMinutes: [0, 1500],
};
const byName = new Map(COLUMNS.map((column) => [column[0], column]));

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** One line into cells: `,`, `;` or a tab between them, and quotes around a cell are removed. */
function cells(line, delimiter) {
  return line.split(delimiter).map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim());
}

/**
 * Reads a file made by historyCsv() again. The whole file is checked first: one wrong line and
 * nothing is read, so a damaged or wrong file never gives half a result. Spreadsheet programs
 * often save with `;` between cells and a decimal comma, which is accepted too. Columns are found by
 * name (not by place), unknown columns are ignored and missing ones become unknown figures.
 *
 * @param {string} text
 * @returns {{ ok: true, rows: object[], ignored: string[] }
 *   | { ok: false, error: string, problems: { line: number, reason: string }[] }}
 *   error is one of: empty, too_big, no_date_column, double_column, no_columns, wrong_lines
 */
function parseHistoryCsv(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty', problems: [] };
  if (text.length > MAX_TEXT) return { ok: false, error: 'too_big', problems: [] };
  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/)
    .map((line, index) => ({ line: index + 1, text: line }))
    .filter((entry) => entry.text.trim() !== '');
  if (lines.length > MAX_LINES) return { ok: false, error: 'too_big', problems: [] };

  const head = lines[0].text;
  const delimiter = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const names = cells(head, delimiter).map((name) => name.toLowerCase());
  const dateAt = names.indexOf('date');
  if (dateAt < 0) return { ok: false, error: 'no_date_column', problems: [] };
  const completeAt = names.indexOf('complete');
  const known = [];
  const ignored = [];
  let duplicate = false;
  names.forEach((name, index) => {
    if (index === dateAt || index === completeAt) return;
    if (byName.has(name) && known.some((k) => k.column === byName.get(name))) duplicate = true;
    else if (byName.has(name)) known.push({ index, column: byName.get(name) });
    else if (name) ignored.push(name);
  });
  if (duplicate || names.indexOf('date') !== names.lastIndexOf('date')) return { ok: false, error: 'double_column', problems: [] };
  if (!known.length) return { ok: false, error: 'no_columns', problems: [] };

  const problems = [];
  const rows = [];
  const seen = new Set();
  const decimalComma = delimiter !== ',';
  for (const entry of lines.slice(1)) {
    const parts = cells(entry.text, delimiter);
    const date = parts[dateAt] || '';
    let reason = null;
    const row = { date, complete: 0 };
    if (parts.length !== names.length) reason = 'cell_count';
    else if (!validDate(date)) reason = 'bad_date';
    else if (seen.has(date)) reason = 'double_date';
    else {
      seen.add(date);
      if (completeAt >= 0) row.complete = /^(yes|1|true)$/i.test(parts[completeAt]) ? 1 : 0;
      for (const { index, column: [, field, factor] } of known) {
        const raw = parts[index];
        if (raw === '') { row[field] = null; continue; }
        const text = decimalComma ? raw.replace(',', '.') : raw;
        const number = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN; // no 0x10 or 1e3
        const [low, high] = LIMITS[field];
        const value = number / factor;
        if (!Number.isFinite(number) || value < low - 1e-9 || value > high + 1e-9) { reason = 'bad_number'; break; }
        row[field] = value;
      }
      if (!reason && !hasData(row)) reason = 'no_figures';
    }
    if (reason) problems.push({ line: entry.line, reason });
    else rows.push(row);
  }
  if (problems.length) return { ok: false, error: 'wrong_lines', problems: problems.slice(0, 5) };
  if (!rows.length) return { ok: false, error: 'empty', problems: [] };
  return { ok: true, rows, ignored };
}

module.exports = {
  historyCsv, parseHistoryCsv, HEADER, LIMITS, validDate,
};
