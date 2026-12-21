'use strict';

/** Own production besides solar (wind, micro-CHP): it counts like solar, also at night. */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');
const SolarSplit = require('../lib/SolarSplit');
const HomeSetup = require('../lib/HomeSetup');
const FlowLogic = require('../widgets/energy_flow_dash/public/js/flow-logic');

delete process.env.DEBUG;

const NIGHT = Date.parse('2026-12-15T23:00:00Z');

afterEach(() => mock.timers.reset());

test('the saved keys of a setup without other production stay as they were', () => {
  const config = SolarSplit.normaliseConfig({
    grid: ['grid'], solar: ['sun'], ev: [], battery: [], other: [], invert: {},
  });
  assert.strictEqual(JSON.stringify(config), '{"invert":{"grid":false,"battery":false},"grid":["grid"],"solar":["sun"],"ev":[],"battery":[]}');

  const split = new SolarSplit({ today: () => '2026-12-15' });
  const key = split.configure({ grid: ['grid'], solar: ['sun'] }, NIGHT);
  const restored = new SolarSplit({ today: () => '2026-12-15', data: JSON.parse(JSON.stringify(split.toJSON())) });
  assert.strictEqual(restored.configure(config, NIGHT), key);
  assert.strictEqual(restored.entries.size, 1);
});

test('other production alone is enough to count, and is kept with the followed devices', () => {
  const raw = { grid: ['grid'], solar: [], other: ['mill'] };
  assert.deepStrictEqual(SolarSplit.normaliseConfig(raw).other, ['mill']);
  const setup = new HomeSetup();
  setup.offer(raw, 'w1', NIGHT);
  assert.deepStrictEqual(setup.sourceIds(), ['grid', 'mill']);
});

test('the other production is added in the energy mix, and is never solar too', () => {
  const powers = {
    grid: 500, solar: 1000, other: 500, ev: 0, battery: 0,
  };
  assert.strictEqual(FlowLogic.calcHome(powers), 2000);
  assert.strictEqual(FlowLogic.selfSufficiencyNow(powers), 0.75);
  const { roles } = FlowLogic.pickSources({ other_device: { id: 'mill' } }, { roles: { solar: [{ id: 'mill' }, { id: 'sun' }] } });
  assert.deepStrictEqual(roles.solar.map((s) => s.id), ['sun']);
  assert.deepStrictEqual(roles.other.map((s) => s.id), ['mill']);
  // The same device, once as a whole and once as one of its values, is one device.
  const part = FlowLogic.pickSources({ other_device: { id: 'mill|measure_power.wind' } }, { roles: { solar: [{ id: 'mill' }] } });
  assert.deepStrictEqual(part.roles.solar, []);
});

test('at night, wind is production and not a fault of the solar device', async () => {
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  const device = (id) => new FakeDevice({ id, name: id, capabilities: { measure_power: 0 } });
  const world = await createApp({ devices: [device('grid'), device('sun'), device('mill'), device('bat')], homeMeters: [] });
  const split = {
    grid: ['grid'], solar: ['sun'], other: ['mill'], battery: ['bat'], ev: [], invert: {},
  };
  await world.app.subscribeWidget({ instanceId: 'w1', sourceIds: ['grid', 'sun', 'mill', 'bat'], split });
  await flush();
  const report = () => {
    world.devices.grid.report('measure_power', -200, new Date());
    world.devices.sun.report('measure_power', 0, new Date());
    world.devices.mill.report('measure_power', 1200, new Date());
    world.devices.bat.report('measure_power', 0, new Date());
  };
  for (let i = 0; i < 60; i++) {
    report();
    mock.timers.tick(60 * 1000);
    world.app.updateSplit(Date.now());
  }
  report();

  assert.strictEqual(world.app.homeConsumption(), 1000);
  assert.strictEqual(world.app.solarSurplus(), 200);
  assert.ok(world.app.livePowers(), 'the flows that need the mix keep working');
  const totals = world.app.homeSplit();
  assert.strictEqual(totals.nightSolarKwh, 0);
  assert.ok(totals.solarKwh > 1, 'wind counts as own production');
  assert.ok(FlowLogic.selfSufficiencyToday(totals) > 0.99);
});
