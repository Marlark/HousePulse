'use strict';

/**
 * Battery health over the last finished days, from the daily history (lib/DayHistory.js): the
 * round-trip efficiency (out ÷ in, counted by the battery's own meters) and the number of full
 * cycles.
 *
 * Out ÷ in alone is wrong when the battery holds more or less at the end of the period than at
 * its start. With the capacity known, that difference is counted in. Without it, the efficiency
 * is only worked out when the two charge levels are about the same.
 */

const MIN_DAYS = 7;
// Less than this charged says little: the meters' rounding and the charge level weigh too much.
const MIN_CHARGED_KWH = 5;
// Without the capacity, the charge levels may differ this much (percentage points).
const MAX_SOC_DIFFERENCE = 5;
// Outside this range something is wrong (meters, capacity), not the battery.
const MIN_EFFICIENCY = 0.4;
const MAX_EFFICIENCY = 1.05;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

const isWhole = (row) => row.complete === 1 && isNumber(row.batteryIn) && isNumber(row.batteryOut);

/**
 * The last whole days in a row with both meter values, at most `maxDays`, or null with fewer than
 * `minDays`. `rows` are finished days, oldest first.
 *
 * @returns {null|{ days, charged, discharged, efficiency, cycles, missing }}
 *   efficiency 0–1 or null; `missing` then says why: 'charged' (too little), 'level' (no charge
 *   level), 'capacity' (levels differ and the capacity is unknown) or 'implausible'.
 */
function batteryPeriod(rows, { capacity = null, minDays = MIN_DAYS, maxDays = MIN_DAYS } = {}) {
  let first = rows.length;
  while (first > 0 && rows.length - first < maxDays && isWhole(rows[first - 1])) first--;
  let used = rows.slice(first);
  // The charge level at the start is the one the day before ended with. When that day is not
  // there, the oldest day only gives the start level.
  let before = rows[first - 1];
  if ((!before || before.complete !== 1 || !isNumber(before.batterySoc)) && used.length > minDays) [before, ...used] = used;
  // Without any day before there is no start level yet: still collecting.
  if (!before || used.length < minDays) return null;

  const sum = (field) => used.reduce((total, row) => total + row[field], 0);
  const charged = sum('batteryIn');
  const discharged = sum('batteryOut');
  const known = isNumber(capacity) && capacity > 0;
  const result = {
    days: used.length, charged, discharged, efficiency: null, cycles: known ? discharged / capacity : null, missing: null,
  };

  // A day that wasn't seen to its end has no end-of-day level.
  const start = before.complete === 1 ? before.batterySoc : null;
  const end = used[used.length - 1].batterySoc;
  if (charged < MIN_CHARGED_KWH) result.missing = 'charged';
  else if (!isNumber(start) || !isNumber(end)) result.missing = 'level';
  else if (!known && Math.abs(end - start) > MAX_SOC_DIFFERENCE) result.missing = 'capacity';
  else {
    const stored = known ? ((end - start) / 100) * capacity : 0;
    const efficiency = (discharged + stored) / charged;
    if (efficiency >= MIN_EFFICIENCY && efficiency <= MAX_EFFICIENCY) result.efficiency = Math.min(1, efficiency);
    else result.missing = 'implausible';
  }
  return result;
}

/** The last week, and the last 30 days once there is more than a week. */
function batteryHealth(rows, capacity = null) {
  const week = batteryPeriod(rows, { capacity });
  const month = batteryPeriod(rows, { capacity, minDays: MIN_DAYS + 1, maxDays: 30 });
  return { week, month, capacityKnown: isNumber(capacity) && capacity > 0 };
}

module.exports = { batteryHealth, batteryPeriod, MIN_DAYS };
