'use strict';

/**
 * What the car was charged with over the last 7 days, this month and last month, from the day rows
 * of the history (lib/DayHistory.js), for the Energy History widget.
 *
 *   { week, month, lastMonth }, each { kwh, solarKwh, solarShare (0–1) } or null without charging.
 *
 * The solar figures are null unless every day with charging has a known share. The history keeps 62
 * days, so last month is left out unless its first day is still stored.
 */

const { daysBefore } = require('./DayHistory');

const round = (v) => Math.round(v * 1000) / 1000;

function sum(rows) {
  let kwh = 0;
  let knownKwh = 0;
  let solarKwh = 0;
  for (const { ev, evSolarShare } of rows) {
    if (!(ev > 0)) continue;
    kwh += ev;
    if (typeof evSolarShare !== 'number') continue;
    knownKwh += ev;
    solarKwh += ev * evSolarShare;
  }
  if (!(kwh >= 0.05)) return null;
  // A solar figure only for all the charging shown: for a part of it, the line would not add up.
  const all = knownKwh > 0 && kwh - knownKwh < 0.05;
  return {
    kwh: round(kwh),
    solarKwh: all ? round(solarKwh) : null,
    solarShare: all ? round(solarKwh / knownKwh) : null,
  };
}

/** `rows`: the stored days (with `date`), `today`: the date going on. */
function evReport(rows, today) {
  const month = today.slice(0, 7);
  const lastMonth = daysBefore(`${month}-01`, 1).slice(0, 7);
  const between = (from, to) => rows.filter(({ date }) => date >= from && date <= to);
  // Rows without any figure pad the list: last month is whole only if something is stored from its start.
  const wholeLastMonth = rows.some(({ date, ...figures }) => date <= `${lastMonth}-01` && Object.values(figures).some((v) => v !== null));
  return {
    week: sum(between(daysBefore(today, 6), today)),
    month: sum(between(`${month}-01`, today)),
    lastMonth: wholeLastMonth ? sum(between(`${lastMonth}-01`, `${lastMonth}-31`)) : null,
  };
}

module.exports = { evReport };
