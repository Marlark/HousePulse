'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const EnergyLedger = require('../lib/EnergyLedger');

const getTimezone = () => 'Europe/Stockholm';
const T = (iso) => Date.parse(iso);
const close = (actual, expected, msg) => assert.ok(Math.abs(actual - expected) < 1e-6, `${msg || ''} ${actual} ≠ ${expected}`);

test('pickMeters falls back to common capability names', () => {
  assert.deepStrictEqual(EnergyLedger.pickMeters(['measure_power', 'meter_power', 'meter_power.exported']),
    { in: 'meter_power', out: 'meter_power.exported' });
  assert.deepStrictEqual(EnergyLedger.pickMeters(['measure_power', 'meter_power', 'meter_power.imported', 'meter_power.exported']),
    { in: 'meter_power.imported', out: 'meter_power.exported' });
  assert.deepStrictEqual(EnergyLedger.pickMeters(['meter_power.charged', 'meter_power.discharged']),
    { in: 'meter_power.charged', out: 'meter_power.discharged' });
  assert.deepStrictEqual(EnergyLedger.pickMeters(['measure_power']), { in: null, out: null });
});

test('meter: counts from the first reading; a meter reset keeps today’s total', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: 'meter_power.exported' });
  ledger.onMeter('grid', 'meter_power', 21000, T('2026-11-08T10:00:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 21003.5, T('2026-11-08T12:00:00+01:00'));
  close(ledger.get('grid').inKwh, 3.5);
  ledger.onMeter('grid', 'meter_power', 2, T('2026-11-08T13:00:00+01:00'));
  close(ledger.get('grid').inKwh, 3.5, 'meter reset does not wipe today');
  ledger.onMeter('grid', 'meter_power', 3, T('2026-11-08T14:00:00+01:00'));
  close(ledger.get('grid').inKwh, 4.5, 'and counting continues from the new reading');
});

test('meter: a slightly lower reading (rounding jitter) is ignored, not a reset', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: null });
  const t0 = T('2026-11-09T08:00:00+01:00');
  ledger.onMeter('grid', 'meter_power', 21518.73, t0);
  ledger.onMeter('grid', 'meter_power', 21535.18000000002, t0 + 2 * 3600e3);
  // Two registers with different precision alternate
  for (let i = 1; i <= 100; i++) {
    ledger.onMeter('grid', 'meter_power', i % 2 ? 21535.17 : 21535.18000000002, t0 + 2 * 3600e3 + i * 1000);
  }
  close(ledger.get('grid').inKwh, 16.45000000002, 'jitter neither resets nor adds up');
  ledger.onMeter('grid', 'meter_power', 21536.18, t0 + 3 * 3600e3);
  close(ledger.get('grid').inKwh, 17.45000000002);
});

test('meter: a bogus 0 reading and the jump back are not counted', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: null });
  const t0 = T('2026-11-09T08:00:00+01:00');
  ledger.onMeter('grid', 'meter_power', 21500, t0);
  ledger.onMeter('grid', 'meter_power', 21510, t0 + 3600e3);
  ledger.onMeter('grid', 'meter_power', 0, t0 + 3600e3 + 10e3);
  ledger.onMeter('grid', 'meter_power', 21510.01, t0 + 3600e3 + 20e3);
  close(ledger.get('grid').inKwh, 10, 'bogus value changed nothing');
  ledger.onMeter('grid', 'meter_power', 21512, t0 + 2 * 3600e3);
  close(ledger.get('grid').inKwh, 11.99, 'counting continues normally');
});

test('meter: resets at midnight and interpolates the midnight reading', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T23:50:00+01:00'));
  ledger.tick(T('2026-11-09T00:00:30+01:00'));
  close(ledger.get('grid').inKwh, 0, 'reset at midnight');
  // 1 kWh between 23:50 and 00:10 → half of it belongs to the new day
  ledger.onMeter('grid', 'meter_power', 101, T('2026-11-09T00:10:00+01:00'));
  close(ledger.get('grid').inKwh, 0.5);
  assert.strictEqual(ledger.get('grid').date, '2026-11-09');
});

test('meter: app off over midnight does not count yesterday’s energy as today’s', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T22:00:00+01:00'));
  const saved = JSON.parse(JSON.stringify(ledger.toJSON()));

  // Restart at 02:00: 8 kWh used 22:00–02:00 at a steady rate → 4 kWh since midnight
  const restarted = new EnergyLedger({ getTimezone, data: saved });
  restarted.configure('grid', { in: 'meter_power', out: null });
  restarted.onMeter('grid', 'meter_power', 108, T('2026-11-09T02:00:00+01:00'));
  close(restarted.get('grid').inKwh, 4);
});

test('meter: data saved without timestamps (older version) still rolls over', () => {
  const ledger = new EnergyLedger({
    getTimezone,
    data: {
      grid: {
        date: '2026-11-08',
        meters: { in: 'meter_power', out: null },
        in: { kwh: 5, baseline: 95, last: 100 },
        out: { kwh: 0, baseline: null, last: null },
      },
    },
  });
  ledger.onMeter('grid', 'meter_power', 102, T('2026-11-09T08:00:00+01:00'));
  close(ledger.get('grid').inKwh, 2);
});

test('integration: holds power between reports, skips long gaps', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('ev', { in: null, out: null });
  const start = T('2026-11-08T10:00:00+01:00');
  ledger.onPower('ev', 2000, start);
  for (let m = 1; m <= 30; m++) ledger.tick(start + m * 60000);
  close(ledger.get('ev').inKwh, 1, '2 kW for 30 min');

  ledger.onPower('ev', -1000, T('2026-11-08T10:30:00+01:00'));
  ledger.onPower('ev', 0, T('2026-11-08T10:36:00+01:00'));
  close(ledger.get('ev').outKwh, 0.1, '-1 kW for 6 min');

  ledger.onPower('ev', 5000, T('2026-11-08T11:00:00+01:00'));
  ledger.onPower('ev', 0, T('2026-11-08T12:00:00+01:00'));
  close(ledger.get('ev').inKwh, 1, 'a 60 min gap is not integrated');
  assert.strictEqual(ledger.get('ev').inSource, 'integrated');
});

test('persistence round trip', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('a', { in: 'meter_power', out: null });
  ledger.onMeter('a', 'meter_power', 10, T('2026-11-08T10:00:00+01:00'));
  ledger.onMeter('a', 'meter_power', 12.5, T('2026-11-08T11:00:00+01:00'));
  const copy = new EnergyLedger({ getTimezone, data: JSON.parse(JSON.stringify(ledger.toJSON())) });
  close(copy.get('a').inKwh, 2.5);
});

test('meter: a stored reading from before midnight and jitter after it keep the midnight split', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T23:00:00+01:00'));
  // App restarts at 00:30 and seeds with the device's stored value, measured at 23:30
  const now = T('2026-11-09T00:30:00+01:00');
  ledger.onMeter('grid', 'meter_power', 100.5, now, T('2026-11-08T23:30:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 100.49, now + 1000); // jitter
  close(ledger.get('grid').inKwh, 0, 'nothing from yesterday counted');
  // 1 kWh between 23:30 and 00:30:10, 1810 s of 3610 s after midnight
  ledger.onMeter('grid', 'meter_power', 101.5, T('2026-11-09T00:30:10+01:00'));
  close(ledger.get('grid').inKwh, 1810 / 3610, 'the part of 23:30–00:30:10 after midnight');
});

test('power: clearing the held power stops the counting, and the next report starts it again', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('bat', { in: null, out: null });
  const t0 = T('2026-11-10T10:00:00+01:00');
  ledger.onPower('bat', -4000, t0);
  ledger.tick(t0 + 5 * 60e3);
  close(ledger.get('bat').outKwh, 4 * 5 / 60, 'five minutes at 4 kW');
  ledger.clearPower('bat', t0 + 6 * 60e3);
  const counted = ledger.get('bat').outKwh;
  close(counted, 4 * 6 / 60, 'what was held is counted up to the clearing');
  for (let m = 7; m <= 120; m++) ledger.tick(t0 + m * 60e3); // two hours with nothing reported
  close(ledger.get('bat').outKwh, counted, 'nothing is added while the power is unknown');
  assert.strictEqual(ledger.getPower('bat'), null);
  ledger.onPower('bat', -1000, t0 + 121 * 60e3);
  for (let m = 122; m <= 181; m++) ledger.tick(t0 + m * 60e3);
  close(ledger.get('bat').outKwh, counted + 1, 'and an hour at 1 kW counts again');
});

test('power: a stored value keeps the time it was measured', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('inv', { in: null, out: null });
  const now = T('2026-11-10T12:00:00+01:00');
  ledger.onPower('inv', 2500, now, now - 3 * 3600e3);
  assert.deepStrictEqual(ledger.getPower('inv'), { value: 2500, ts: now - 3 * 3600e3 });
  ledger.onPower('inv', 2400, now + 60e3, now + 3600e3); // a time in the future is not believed
  assert.strictEqual(ledger.getPower('inv').ts, now + 60e3);
});

test('power: a held value counts for two hours after it was reported', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('ev', { in: null, out: null });
  const t0 = T('2026-11-10T10:00:00+01:00');
  ledger.onPower('ev', 3000, t0);
  for (let m = 1; m <= 240; m++) ledger.tick(t0 + m * 60e3);
  close(ledger.get('ev').inKwh, 6, '3 kW for 2 of the 4 silent hours');
  ledger.onPower('ev', 3000, t0 + 240 * 60e3);
  ledger.tick(t0 + 245 * 60e3);
  close(ledger.get('ev').inKwh, 6.25, 'a new report counts again');

  ledger.configure('old', { in: null, out: null });
  ledger.onPower('old', 3000, t0, t0 - 110 * 60e3); // stored value, 110 minutes old
  for (let m = 1; m <= 60; m++) ledger.tick(t0 + m * 60e3);
  close(ledger.get('old').inKwh, 0.5, 'only what is left of its two hours');
});

test('released sources: the entry is dropped on a later day, kept when the source comes back', () => {
  const ledger = new EnergyLedger({ getTimezone });
  const tracked = new Set(['a', 'b']);
  const isTracked = (id) => tracked.has(id);
  ledger.configure('a', { in: null, out: null });
  ledger.configure('b', { in: null, out: null });
  const day1 = T('2026-11-10T10:00:00+01:00');
  tracked.delete('a');
  tracked.delete('b');
  ledger.pruneReleased(isTracked, day1);
  ledger.tick(day1 + 12 * 3600e3); // the minute tick moves every entry's date on
  ledger.pruneReleased(isTracked, day1 + 12 * 3600e3);
  assert.ok(ledger.get('a') && ledger.get('b'), 'kept for the rest of the day');
  tracked.add('b'); // added again the same day
  ledger.pruneReleased(isTracked, day1 + 13 * 3600e3);
  const day2 = T('2026-11-11T10:00:00+01:00');
  ledger.tick(day2);
  ledger.pruneReleased(isTracked, day2);
  assert.strictEqual(ledger.get('a'), null, 'dropped on the next day, even though tick() moved its date');
  assert.ok(ledger.get('b'), 'a source that is tracked again stays');
  const restored = new EnergyLedger({ getTimezone, data: JSON.parse(JSON.stringify(ledger)) });
  assert.ok(restored.get('b'));
});

test('midnight: power held across it counts only from midnight in the new day', () => {
  const ledger = new EnergyLedger({ getTimezone });
  ledger.configure('ev', { in: null, out: null });
  const t0 = T('2026-11-10T23:59:00+01:00');
  ledger.onPower('ev', 6000, t0);
  ledger.tick(t0 + 30e3); // 23:59:30
  close(ledger.get('ev').inKwh, 6 * 30 / 3600, 'before midnight: all of it');
  ledger.tick(t0 + 90e3); // 00:00:30
  close(ledger.get('ev').inKwh, 6 * 30 / 3600, 'the new day only has the half minute after midnight');
  ledger.tick(t0 + 150e3);
  close(ledger.get('ev').inKwh, 6 * 90 / 3600);
});

test('meter: the part of the midnight increase before midnight is reported for the day that ended', () => {
  const late = [];
  const ledger = new EnergyLedger({ getTimezone, onLate: (...args) => late.push(args) });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T23:00:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 104, T('2026-11-09T01:00:00+01:00'));
  close(ledger.get('grid').inKwh, 2);
  assert.strictEqual(late.length, 1);
  assert.deepStrictEqual([late[0][0], late[0][1], late[0][3]], ['grid', 'in', '2026-11-08']);
  close(late[0][2], 2);
  ledger.onMeter('grid', 'meter_power', 105, T('2026-11-09T02:00:00+01:00'));
  assert.strictEqual(late.length, 1, 'only once');
});

test('meter: after days without readings, only the share of the day before is reported', () => {
  const late = [];
  const ledger = new EnergyLedger({ getTimezone, onLate: (...args) => late.push(args) });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-06T12:00:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 160, T('2026-11-09T00:00:00+01:00') + 12 * 3600e3); // 72 h, 60 kWh
  assert.strictEqual(late[0][3], '2026-11-08');
  close(late[0][2], 20, '24 of the 72 hours');
  close(ledger.get('grid').inKwh, 10);
});

test('midnight: what was counted after the history row was written is reported for the ended day', () => {
  const late = [];
  const ledger = new EnergyLedger({ getTimezone, onLate: (...args) => late.push(args) });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.configure('ev', { in: null, out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T23:00:00+01:00'));
  ledger.onPower('ev', 6000, T('2026-11-08T23:58:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 101, T('2026-11-08T23:59:00+01:00'));
  ledger.tick(T('2026-11-08T23:59:00+01:00'));
  ledger.markRecorded(ledger.today(T('2026-11-08T23:59:00+01:00')));
  ledger.onMeter('grid', 'meter_power', 101.5, T('2026-11-08T23:59:40+01:00'));
  ledger.tick(T('2026-11-09T00:00:00+01:00') + 30e3);
  assert.deepStrictEqual(late.map(([id, dir, , date]) => [id, dir, date]),
    [['grid', 'in', '2026-11-08'], ['ev', 'in', '2026-11-08']]);
  close(late[0][2], 0.5);
  close(late[1][2], 0.1, 'the last minute of 6 kW');
  ledger.tick(T('2026-11-09T00:01:00+01:00'));
  assert.strictEqual(late.length, 2, 'only once');
});
