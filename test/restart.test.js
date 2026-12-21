'use strict';

/** What is left of today's figures after the app (or Homey) has started again. */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const EnergyLedger = require('../lib/EnergyLedger');
const { CURVE_SAVE_KEYS } = require('../lib/app/constants');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

const METERS = { measure_power: 1500, meter_power: 1000, 'meter_power.exported': 200 };
const meter = (capabilities) => new FakeDevice({
  id: 'grid',
  name: 'Main meter',
  capabilities,
  energyObj: { cumulative: true, cumulativeImportedCapability: 'meter_power', cumulativeExportedCapability: 'meter_power.exported' },
});

async function countedThenStopped() {
  const device = meter(METERS);
  const world = await createApp({ devices: [device] });
  await world.app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid'], split: { grid: ['grid'], solar: [], ev: [], battery: [] },
  });
  device.report('meter_power', 1007);
  world.app.onTick();
  await world.app.onUninit();
  return world.store;
}

const today = (app) => app.history.list(1, app.ledger.today())[0];

test('a device that is not ready after a restart keeps today’s kWh and history', async () => {
  const store = await countedThenStopped();
  const device = meter({}); // its app has not set up the capabilities yet
  const { app } = await createApp({ devices: [device], store });
  app.onTick();
  assert.strictEqual(app.ledger.get('grid').inKwh, 7);
  assert.strictEqual(today(app).bought, 7);

  device.setCapabilities({ ...METERS, meter_power: 1008 });
  await flush();
  app.onTick();
  assert.strictEqual(app.ledger.get('grid').inKwh, 8, 'what the meter counted meanwhile is added');
  assert.strictEqual(today(app).bought, 8);
});

test('the diagnostics say whether the app was stopped cleanly the last time', async () => {
  const store = await countedThenStopped();
  const clean = await createApp({ devices: [meter(METERS)], store });
  assert.ok(clean.app.startup.cleanStopAt);
  const unclean = await createApp({ devices: [meter(METERS)], store }); // no onUninit in between
  assert.strictEqual(unclean.app.startup.cleanStopAt, null);
});

test('the curves are saved on their own five-minute timer, without a stop', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T10:00:00Z') });
  const device = meter(METERS);
  const world = await createApp({ devices: [device] });
  await world.app.subscribeWidget({
    instanceId: 'w1', sourceIds: ['grid'], split: { grid: ['grid'], solar: [], ev: [], battery: [] },
  });
  world.app.saveState();
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(60 * 1000);
    device.report('measure_power', 1500 + i);
    world.app.onTick();
  }
  const writes = world.settingsWrites.length;
  world.app.saveState({ only: CURVE_SAVE_KEYS });
  assert.deepStrictEqual(world.settingsWrites.slice(writes).filter((key) => !CURVE_SAVE_KEYS.has(key)), []);
  assert.deepStrictEqual(world.store.dayCurve, JSON.parse(JSON.stringify(world.app.dayCurve.toJSON())));
  assert.deepStrictEqual(world.store.powerHistory, JSON.parse(JSON.stringify(world.app.powerHistory.toJSON())));
});

test('the unload event alone saves the state too', async () => {
  const device = meter(METERS);
  const world = await createApp({ devices: [device] });
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid'] });
  device.report('meter_power', 1003);
  world.homey.listeners.unload();
  assert.strictEqual(world.store.ledger.grid.in.kwh, 3);
  assert.ok(world.store.stoppedAt);
});

test('settings lost at the stop are taken from the stop file', async (t) => {
  const userdataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-'));
  t.after(() => fs.rmSync(userdataDir, { recursive: true, force: true }));
  const device = meter(METERS);
  const world = await createApp({ devices: [device], userdataDir });
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid'] });
  world.app.saveState();
  const asStored = JSON.parse(JSON.stringify(world.store)); // what is left if the last writes are lost
  device.report('meter_power', 1003);
  await world.app.onUninit();

  const { app } = await createApp({ devices: [meter({ ...METERS, meter_power: 1003 })], store: asStored, userdataDir });
  assert.strictEqual(app.ledger.get('grid').inKwh, 3);
  assert.ok(app.startup.stopFileAt);
  assert.strictEqual(app.startup.cleanStopAt, null);
  assert.deepStrictEqual(fs.readdirSync(userdataDir), [], 'used once');
});

const T = (iso) => Date.parse(iso);
const ledgerWithReading = () => {
  const ledger = new EnergyLedger({ getTimezone: () => 'Europe/Stockholm' });
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 100, T('2026-11-08T10:00:00+01:00'));
  ledger.onMeter('grid', 'meter_power', 102, T('2026-11-08T11:00:00+01:00'));
  return ledger;
};

test('energy counted from power while the meter is gone is not counted again', () => {
  const ledger = ledgerWithReading();
  ledger.configure('grid', { in: null, out: null });
  ledger.onPower('grid', 6000, T('2026-11-08T11:00:00+01:00'));
  ledger.tick(T('2026-11-08T11:10:00+01:00')); // 1 kWh from power
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 103, T('2026-11-08T11:10:00+01:00'));
  assert.strictEqual(ledger.get('grid').inKwh, 3);
});

test('another meter starts from its own reading and keeps today’s kWh', () => {
  const ledger = ledgerWithReading();
  ledger.configure('grid', { in: null, out: null });
  ledger.configure('grid', { in: 'meter_power.other', out: null });
  ledger.onMeter('grid', 'meter_power.other', 5000, T('2026-11-08T12:00:00+01:00'));
  assert.strictEqual(ledger.get('grid').inKwh, 2);
});

test('a meter gone over midnight does not give yesterday’s energy to today', () => {
  const ledger = ledgerWithReading();
  ledger.configure('grid', { in: null, out: null });
  ledger.tick(T('2026-11-09T01:00:00+01:00'));
  ledger.configure('grid', { in: 'meter_power', out: null });
  ledger.onMeter('grid', 'meter_power', 108, T('2026-11-09T01:00:00+01:00')); // 6 kWh, 11:00–01:00
  const kwh = ledger.get('grid').inKwh;
  assert.ok(kwh > 0.4 && kwh < 0.5, `${kwh}`); // one hour of the fourteen
});
