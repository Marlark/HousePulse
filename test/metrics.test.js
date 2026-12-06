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
  const early = metrics.snapshot(30 * 1000);
  assert.strictEqual(early.counts.a.total, 60);
  assert.strictEqual(early.counts.a.perMinute, null, 'less than a minute is too little to tell');
  const snap = metrics.snapshot(10 * MIN);
  assert.deepStrictEqual(snap.counts.a, { total: 60, perMinute: 6, perDay: 8640 });
  assert.strictEqual(snap.counts.b.perMinute, 0.2);
  assert.strictEqual(snap.minutes, 10);
  assert.strictEqual(snap.storageBytes.total, Buffer.byteLength('{"x":"åäö"}'), 'bytes, not characters');
  assert.deepStrictEqual(Object.keys(snap.storageBytes.keys), ['ledger']);
  assert.strictEqual(metrics.get('missing'), 0);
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

test('every realtime message to the widgets is counted', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const files = [path.join(__dirname, '../app.js'), ...fs.readdirSync(path.join(__dirname, '../lib/app')).map((f) => path.join(__dirname, '../lib/app', f))];
  const lines = [];
  for (const file of files) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i, all) => {
      if (/homey\.api\.realtime\(/.test(line)) lines.push({ file: path.basename(file), line: i + 1, before: all[i - 1] });
    });
  }
  assert.ok(lines.length >= 6, 'the realtime calls are found');
  for (const { file, line, before } of lines) {
    assert.match(before, /metrics\.count\('realtime\w+'\)/, `${file}:${line} sends a realtime message that is not counted`);
  }
});

test('changing the apps to wait for counts as a storage write', async () => {
  const { app } = await createApp({ devices: [] });
  const before = app.metrics.get('storageWrites');
  app.setWaitForApps(['com.example.app']);
  assert.strictEqual(app.metrics.get('storageWrites'), before + 1);
});
