'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const DayHistory = require('../lib/DayHistory');
const { evReport } = require('../lib/EvReport');

const rows = (days, today) => {
  const history = new DayHistory();
  for (const [date, figures] of Object.entries(days)) history.record(date, figures);
  return history.list(62, today);
};

test('car charging: the last 7 days, this month and last month, solar only where known', () => {
  const report = evReport(rows({
    '2026-05-01': { bought: 1, ev: 10, evSolarShare: 1 },
    '2026-05-20': { ev: 10, evSolarShare: 0 },
    '2026-06-01': { ev: 5 },
    '2026-06-09': { ev: 4, evSolarShare: 0.5 }, // 8 days before today: not in the week
    '2026-06-10': { ev: 6, evSolarShare: 0.5 },
    '2026-06-16': { ev: 2 },
  }, '2026-06-16'), '2026-06-16');
  assert.deepStrictEqual(evReport(rows({ '2026-06-16': { ev: 4, evSolarShare: 0.25 } }, '2026-06-16'), '2026-06-16').week, {
    kwh: 4, solarKwh: 1, solarShare: 0.25,
  });
  assert.deepStrictEqual(report.week, { kwh: 8, solarKwh: null, solarShare: null }, 'one day has no share');
  assert.deepStrictEqual(report.month, { kwh: 17, solarKwh: null, solarShare: null });
  assert.deepStrictEqual(report.lastMonth, { kwh: 20, solarKwh: 10, solarShare: 0.5 });
});

test('car charging: no figures without charging, and no last month without its first day', () => {
  const report = evReport(rows({ '2026-05-20': { ev: 10 }, '2026-06-16': { bought: 3 } }, '2026-06-16'), '2026-06-16');
  assert.deepStrictEqual(report, { week: null, month: null, lastMonth: null });
});
