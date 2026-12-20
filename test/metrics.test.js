'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const Metrics = require('../lib/Metrics');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

const MIN = 60 * 1000;

test('Metrics: counts, rates per minute and per day, and sizes', () => {
  const metrics = new Metrics({ now: 0 });
  metrics.count('a');
  metrics.count('a', 59);
  metrics.count('b', 2);
  metrics.size('ledger', '{"x":"åäö"}');
  const early = metrics.snapshot(9 * MIN);
  assert.strictEqual(early.counts.a.total, 60);
  assert.strictEqual(early.counts.a.perMinute, null, 'under 10 minutes is too little to tell');
  const snap = metrics.snapshot(10 * MIN);
  assert.deepStrictEqual(snap.counts.a, { total: 60, perMinute: 6, perDay: 8640 });
  assert.strictEqual(snap.counts.b.perMinute, 0.2);
  assert.strictEqual(snap.minutes, 10);
  assert.strictEqual(snap.storageBytes.total, Buffer.byteLength('{"x":"åäö"}'), 'bytes, not characters');
  assert.deepStrictEqual(Object.keys(snap.storageBytes.keys), ['ledger']);
  assert.strictEqual(metrics.get('missing'), 0);

  metrics.wrote('ledger', '{}');
  metrics.wrote('ledger', '{"a":1}');
  metrics.wrote('eventLog', '[]');
  const after = metrics.snapshot(10 * MIN);
  assert.strictEqual(after.counts.storageWrites.total, 3);
  assert.deepStrictEqual(after.storageWritesByKey.ledger, { total: 2, perDay: 288 });
  assert.strictEqual(after.storageBytes.keys.ledger, 7, 'the size of the last write');
});

test('diagnostics show the load: widget messages, storage writes, widget calls and start times', async () => {
  const grid = new FakeDevice({
    id: 'g', name: 'Grid', class: 'other', capabilities: { measure_power: 100 }, driverId: 'homey:app:x:y',
  });
  const { app, realtime } = await createApp({ devices: [grid] });
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['g|measure_power'] });
  await flush();
  grid.report('measure_power', 250);
  await flush();
  app.getHistory();
  app.getBatteryFlow();
  app.getNow();
  app.saveState();

  const { load, startup } = await app.buildDiagnostics({ anonymize: true });
  assert.ok(realtime.length > 0);
  assert.strictEqual(load.counts.subscribeCalls.total, 1);
  assert.strictEqual(load.counts.historyCalls.total, 1);
  assert.strictEqual(load.counts.batteryFlowCalls.total, 1);
  assert.strictEqual(load.counts.batteryNowCalls.total, 1);
  assert.ok(load.counts.realtimeValues.total >= 1, 'values sent to the widgets');
  assert.ok(load.counts.storageWrites.total >= 1, 'saveState wrote something');
  assert.ok(load.storageBytes.total > 0 && load.storageBytes.keys.ledger > 0);
  assert.ok(startup.readyAfterMs >= 0 && startup.restoredAfterMs >= 0);
  assert.ok(!JSON.stringify(load).includes('Grid'), 'no device names in the load figures');
});

test('every realtime message goes through sendRealtime, which counts it', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const files = [path.join(__dirname, '../app.js'), ...fs.readdirSync(path.join(__dirname, '../lib/app')).map((f) => path.join(__dirname, '../lib/app', f))];
  const calls = files.flatMap((file) => fs.readFileSync(file, 'utf8').split('\n')
    .map((line, i) => ({ file: path.basename(file), line: i + 1, text: line }))
    .filter(({ text }) => text.includes('homey.api.realtime(')));
  assert.deepStrictEqual(calls.map((c) => c.file), ['watchers.js'], 'only sendRealtime sends');
  const senders = files.flatMap((file) => fs.readFileSync(file, 'utf8').match(/sendRealtime\('realtime\w+'/g) || []);
  assert.ok(senders.length >= 6, 'every kind of message has a counter');
});

test('nothing is sent while no widget listens; a widget that subscribes gets the whole state', async () => {
  const grid = new FakeDevice({
    id: 'g', name: 'Grid', class: 'other', capabilities: { measure_power: 100 }, driverId: 'homey:app:x:y',
  });
  const { app, realtime, runTimeouts } = await createApp({ devices: [grid] });
  const listening = await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['g|measure_power'] });
  assert.strictEqual(listening.sources[0].power.value, 100);
  await flush();
  const sent = realtime.length;
  grid.report('measure_power', 300);
  await flush();
  assert.ok(realtime.length > sent, 'sent while the widget listens');

  // The dashboard is closed: after 5 minutes without a subscribe nothing more is sent
  app.widgetInstances.get('w1').lastSeen -= 6 * 60 * 1000;
  app.listenAfterStartUntil = 0; // the first minutes after the start are over
  assert.strictEqual(app.hasListeners(), false);
  const before = realtime.length;
  grid.report('measure_power', 900);
  runTimeouts(); // a value sent within a second of the last one waits for a timer
  await flush();
  assert.strictEqual(realtime.length, before, 'nothing sent without a listener');
  assert.ok(app.metrics.get('realtimeSkipped') > 0, 'what was not sent is counted');

  // Shown again: the subscribe answer has the value that was not sent
  const again = await app.subscribeWidget({ instanceId: 'w1', sourceIds: ['g|measure_power'] });
  assert.strictEqual(again.sources[0].power.value, 900);
  assert.strictEqual(app.hasListeners(), true);
});

test('changing the apps to wait for counts as a storage write', async () => {
  const { app } = await createApp({ devices: [] });
  const before = app.metrics.get('storageWrites');
  app.setWaitForApps(['com.example.app']);
  assert.strictEqual(app.metrics.get('storageWrites'), before + 1);
});

test('right after a start values are sent before any widget has subscribed again', async () => {
  const grid = new FakeDevice({
    id: 'g', name: 'Grid', class: 'other', capabilities: { measure_power: 100 }, driverId: 'homey:app:x:y',
  });
  const { app } = await createApp({ devices: [grid] });
  assert.strictEqual(app.widgetInstances.size, 0);
  assert.strictEqual(app.hasListeners(), true, 'an open widget may not have subscribed yet');
  app.listenAfterStartUntil = 0;
  assert.strictEqual(app.hasListeners(), false);
});

test('the first widget after a quiet spell gets the next change even if it is small', async () => {
  const { app } = await createApp({ devices: [] });
  app.listenAfterStartUntil = 0;
  app.lastVoltageShown = 'old';
  app.lastCurrentShown = 'old';
  app.lastEmittedSplit.set('k', {});
  await app.subscribeWidget({ instanceId: 'w1', sourceIds: [] });
  assert.strictEqual(app.lastVoltageShown, null);
  assert.strictEqual(app.lastCurrentShown, null);
  assert.strictEqual(app.lastEmittedSplit.size, 0);
  // A widget that already listens does not reset them
  app.lastVoltageShown = 'kept';
  await app.subscribeWidget({ instanceId: 'w2', sourceIds: [] });
  assert.strictEqual(app.lastVoltageShown, 'kept');
});

test('diagnostics count and time the home updates', async () => {
  const grid = new FakeDevice({
    id: 'g', name: 'Grid', class: 'other', capabilities: { measure_power: 100 }, driverId: 'homey:app:x:y',
  });
  const { app } = await createApp({ devices: [grid] });
  const before = app.metrics.get('homeUpdates');
  app.updateHome();
  app.updateHome();
  assert.strictEqual(app.metrics.get('homeUpdates'), before + 2);
  const { total } = app.metrics.snapshot().counts.homeUpdateMicros;
  assert.ok(Number.isInteger(total) && total >= 0, 'whole microseconds');
  assert.ok(app.metrics.get('homeUpdatesWithin1s') >= 1, 'the second one came at once');
  const report = await app.buildDiagnostics();
  for (const name of ['homeUpdates', 'homeUpdateMicros', 'homeUpdatesWithin1s']) assert.ok(name in report.load.counts, name);
});
