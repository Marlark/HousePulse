'use strict';

const test = require('node:test');
const assert = require('node:assert');
const ThresholdWatch = require('../lib/ThresholdWatch');
const SolarDropout = require('../lib/SolarDropout');
const { FakeDevice, createApp } = require('./helpers/fakeHomey');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const over = { value: 2000, limit: 1000, rearmBelow: 800 };

test('a limit that has run stays run over a restart, until the value drops', () => {
  const now = Date.now();
  const first = new ThresholdWatch();
  assert.strictEqual(first.check('a', over, now), true);
  const saved = JSON.parse(JSON.stringify(first.toJSON()));

  const second = new ThresholdWatch({ data: saved, now: now + 5 * MIN });
  assert.strictEqual(second.check('a', over, now + 5 * MIN), false);
  second.check('a', { ...over, value: 100 }, now + 6 * MIN);
  assert.strictEqual(second.check('a', over, now + 7 * MIN), true);

  // Down for so long that the value has most likely dropped meanwhile.
  const late = new ThresholdWatch({ data: saved, now: now + 13 * HOUR });
  assert.strictEqual(late.check('a', over, now + 13 * HOUR), true);
});

test('the shortest time between two runs holds over a restart', () => {
  const now = Date.now();
  const opts = { ...over, minGapMs: HOUR };
  const first = new ThresholdWatch();
  first.check('a', opts, now);
  first.check('a', { ...opts, value: 100 }, now + MIN);

  const second = new ThresholdWatch({ data: first.toJSON(), now: now + 2 * MIN });
  assert.strictEqual(second.check('a', opts, now + 2 * MIN), false);
});

test('"solar stopped" stays at most once a day over a restart', () => {
  const today = () => '2026-06-15';
  const stop = (watch, from) => {
    watch.update('s', 2000, true, from);
    watch.update('s', 0, true, from + MIN);
    return watch.update('s', 0, true, from + 17 * MIN);
  };
  const first = new SolarDropout({ today });
  assert.ok(stop(first, 0));
  assert.strictEqual(stop(new SolarDropout({ today, data: first.toJSON() }), HOUR), null);
});

test('the app saves what its flows have run and reads it back after a restart', async () => {
  const meter = () => new FakeDevice({
    id: 'grid', name: 'Meter', capabilities: { measure_power: 100 },
  });
  const store = {};
  const first = await createApp({ devices: [meter()], store });
  first.app.thresholds.check('a', over, Date.now());
  first.app.peakHours.set(5, 1234);
  first.app.tracked.grid = Date.now();
  Object.assign(first.app.healthOf('grid'), { silentSince: 99, notified: true });
  first.app.saveState();

  const second = await createApp({ devices: [meter()], store });
  assert.strictEqual(second.app.thresholds.states.get('a').fired, true);
  assert.strictEqual(second.app.peakHours.get(5), 1234);
  assert.strictEqual(second.app.healthOf('grid').notified, true);
  assert.strictEqual(second.app.healthOf('grid').silentSince, 99);
});
