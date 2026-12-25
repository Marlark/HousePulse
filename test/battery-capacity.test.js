'use strict';

/**
 * The home battery's capacity estimated from its charges (idea 11): a suggestion on the settings
 * page, never a change to the capacity the user entered.
 */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const BatteryCapacity = require('../lib/BatteryCapacity');
const { setupChecklist } = require('../lib/SetupCheck');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

const MIN = 60 * 1000;

afterEach(() => mock.timers.reset());

/** A charge of a battery with `capacity` kWh from `from` % to `to` %, one reading a minute. */
function charge(estimator, {
  capacity = 10, from = 20, to = 80, start = 0, startKwh = 1000, perMinutePct = 0.5,
} = {}) {
  let t = start;
  let exact = from + 0.4; // the real level, between two whole percents
  let result = null;
  while (exact < to) {
    const kwh = startKwh + ((exact - from - 0.4) / 100) * capacity;
    const out = estimator.update({ soc: Math.floor(exact), charged: kwh, discharged: 500 }, t);
    if (out !== null) result = out;
    exact += perMinutePct;
    t += MIN;
  }
  return { t, result, endKwh: startKwh + ((to - from) / 100) * capacity };
}

test('a long charge gives the capacity, counted from whole-percent steps', () => {
  const estimator = new BatteryCapacity();
  const { t, endKwh } = charge(estimator, { capacity: 10, from: 20, to: 80 });
  // Then it stands still: the charge ends after the pause.
  let estimate = null;
  for (let m = 0; m <= 50 && estimate === null; m++) {
    estimate = estimator.update({ soc: 79, charged: endKwh, discharged: 500 }, t + m * MIN);
  }
  assert.ok(estimate !== null, 'the charge ended');
  assert.ok(Math.abs(estimate - 10) <= 0.3, `about 10 kWh, got ${estimate}`);
  assert.deepStrictEqual(estimator.suggestion(), { kwh: estimate, count: 1 });
});

test('a short charge, a discharge on the way, or a missing value gives no estimate', () => {
  const short = new BatteryCapacity();
  const { t } = charge(short, { from: 40, to: 60 });
  short.update({ soc: 55, charged: 0, discharged: 501 }, t);
  assert.strictEqual(short.suggestion(), null, 'only 20 % gained');

  const unknown = new BatteryCapacity();
  charge(unknown, { from: 10, to: 30 });
  unknown.update({ soc: null, charged: 1002 }, 0);
  charge(unknown, { from: 30, to: 50, startKwh: 1002 });
  unknown.update({ soc: 40, charged: 1004 }, 99 * MIN);
  assert.strictEqual(unknown.suggestion(), null, 'a gap splits the charge in two short ones');
});

test('the suggestion is the median of the latest five, and a new battery starts over', () => {
  const estimator = new BatteryCapacity({ data: { key: 'a', estimates: [9, 30, 10, 10.4, 9.8, 10.2] } });
  assert.deepStrictEqual(estimator.suggestion(), { kwh: 10.2, count: 5 }, 'the oldest dropped; a stray value does not move it');
  estimator.follow('a');
  assert.strictEqual(estimator.suggestion().count, 5, 'the same batteries keep their estimates');
  estimator.follow('b');
  assert.strictEqual(estimator.suggestion(), null);
  assert.strictEqual(estimator.toJSON(), null);
});

test('the checklist shows the estimate as a suggestion, and the entered capacity stays', () => {
  const overview = { roles: [{ role: 'battery', sources: [{ power: 'measure_power' }] }], meters: [] };
  const estimate = { kwh: 10.2, count: 3 };
  const missing = setupChecklist(overview, { capacityEstimate: estimate }).find((item) => item.id === 'capacity');
  assert.deepStrictEqual(missing, { id: 'capacity', ok: false, estimate });
  const entered = setupChecklist(overview, { batteryCapacity: 20.5, capacityEstimate: estimate }).find((item) => item.id === 'capacity');
  assert.deepStrictEqual(entered, { id: 'capacity', ok: true, estimate });
});

test('the app follows the battery\'s charges and saves the estimate; the capacity setting is untouched', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T10:00:00Z') });
  const devices = [
    new FakeDevice({ id: 'grid', name: 'grid', capabilities: { measure_power: 0 } }),
    new FakeDevice({
      id: 'bat',
      name: 'bat',
      capabilities: {
        measure_power: 0, measure_battery: 20, 'meter_power.charged': 1000, 'meter_power.discharged': 500,
      },
    }),
  ];
  const { app, homey } = await createApp({ devices, homeMeters: [] });
  const split = {
    grid: ['grid'], solar: [], battery: ['bat'], ev: [], invert: {}, batteryCapacity: 15,
  };
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'bat'], split });
  await flush();
  assert.strictEqual(app.split.capacityOf({ battery: ['bat'] }), 15, 'caps what the split counts into this battery');
  assert.strictEqual(app.split.capacityOf({ battery: ['other'] }), undefined, 'not another battery');
  const bat = devices[1];
  // 20 % → 80 % of a 10 kWh battery, 0.5 % a minute, then a long pause.
  let exact = 20.4;
  for (let m = 0; m < 180; m++) {
    if (exact < 80) {
      bat.report('measure_battery', Math.floor(exact), new Date());
      bat.report('meter_power.charged', 1000 + ((exact - 20.4) / 100) * 10, new Date());
      bat.report('measure_power', 3000, new Date());
      exact += 0.5;
    } else {
      bat.report('measure_power', 0, new Date());
    }
    devices[0].report('measure_power', 500, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  await flush();
  const suggestion = app.batteryCapacity.suggestion();
  assert.ok(suggestion && Math.abs(suggestion.kwh - 10) <= 0.3, `about 10 kWh, got ${JSON.stringify(suggestion)}`);
  assert.strictEqual(app.homeSetup.config.batteryCapacity, 15, 'the entered capacity is not changed');
  app.saveState();
  assert.deepStrictEqual(homey.settings.get('capacityEstimates').estimates, [suggestion.kwh]);
  assert.strictEqual(app.getSetup().checklist.find((item) => item.id === 'capacity').estimate, undefined, 'not from one charge');
  app.batteryCapacity.estimates.push(10.1);
  assert.deepStrictEqual(app.getSetup().checklist.find((item) => item.id === 'capacity').estimate, app.batteryCapacity.suggestion(), 'from two charges');
  const kept = app.batteryCapacity.suggestion();
  app.homeSetup.config.battery = [];
  app.tickBatteryCapacity();
  assert.deepStrictEqual(app.batteryCapacity.suggestion(), kept, 'no battery followed for a while: the estimates stay');
  app.homeSetup.config.battery = ['bat'];
  const { followed } = await app.buildDiagnostics({ anonymize: true });
  assert.deepStrictEqual(followed.batteryCapacityEstimate, app.batteryCapacity.suggestion());
});

test('a kWh meter that reports only every half hour still gives the right capacity', () => {
  const estimator = new BatteryCapacity();
  const capacity = 15;
  const powerKw = 3; // 3 kW for 15 kWh: 20 % an hour
  let meter = 1000;
  let estimate = null;
  for (let m = 0; m <= 400 && estimate === null; m++) {
    const charging = m < 240; // four hours: 10 % → 90 %
    const exact = 10.4 + (Math.min(m, 240) * powerKw * 100) / (60 * capacity);
    if (m % 30 === 0) meter = 1000 + (Math.min(m, 240) * powerKw) / 60; // the meter reports now
    estimate = estimator.update({ soc: Math.floor(exact), charged: meter }, m * MIN);
    if (!charging && estimate === null && m > 330) break;
  }
  assert.ok(estimate !== null, 'the charge counted');
  assert.ok(Math.abs(estimate - capacity) <= 0.5, `about 15 kWh, got ${estimate}`);
});

test('one step down is rounding; a real drop in the level ends the charge', () => {
  const estimator = new BatteryCapacity();
  const { t } = charge(estimator, { from: 20, to: 70 });
  assert.notStrictEqual(estimator.charge, null, 'still charging');
  const kwh = estimator.last.kwh;
  estimator.update({ soc: 68, charged: kwh }, t); // one step down: rounding
  assert.notStrictEqual(estimator.charge, null);
  const estimate = estimator.update({ soc: 66, charged: kwh }, t + MIN);
  assert.ok(estimate !== null, 'a real drop ends it, and it counted');
});
