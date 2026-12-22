'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const F = require('../widgets/energy_flow_dash/public/js/flow-logic');

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
const source = (overrides = {}) => ({
  missing: false, available: true, hasPower: true, power: 0, powerTs: 0, hasSoc: false, soc: null, name: 'x', today: null, ...overrides,
});
const suggestion = {
  roles: {
    grid: [{ id: 'grid', name: 'Grid meter' }],
    solar: [{ id: 'solar', name: 'Inverter' }],
    ev: [{ id: 'zappi', name: 'Charger' }],
    battery: [{ id: 'bat', name: 'Battery' }],
    car: [{ id: 'car', name: 'Car' }],
    home: [],
  },
};
const ids = (list) => list.map((s) => s.id);

/* ---------------- Choosing sources ---------------- */

test('pickSources: nothing configured → every role uses the suggestion', () => {
  const { roles, autoUsedRoles } = F.pickSources({}, suggestion);
  assert.deepStrictEqual(ids(roles.grid), ['grid']);
  assert.deepStrictEqual(ids(roles.ev), ['zappi']);
  assert.deepStrictEqual(autoUsedRoles, ['grid', 'solar', 'ev', 'battery', 'car']);
});

test('pickSources: choosing one device keeps the suggestions for the other roles (regression)', () => {
  const { roles, autoUsedRoles } = F.pickSources({ ev_device: { id: 'other', name: 'Other charger' } }, suggestion);
  assert.deepStrictEqual(ids(roles.ev), ['other']);
  assert.deepStrictEqual(ids(roles.grid), ['grid']);
  assert.deepStrictEqual(ids(roles.solar), ['solar']);
  assert.deepStrictEqual(ids(roles.battery), ['bat']);
  assert.deepStrictEqual(ids(roles.car), ['car']);
  assert.ok(!autoUsedRoles.includes('ev'));
});

test('pickSources: "None" turns a role off instead of falling back to the suggestion', () => {
  const { roles, autoUsedRoles } = F.pickSources({ ev_device: { id: F.NONE_ID, name: 'None' } }, suggestion);
  assert.deepStrictEqual(roles.ev, []);
  assert.ok(!autoUsedRoles.includes('ev'));
  assert.deepStrictEqual(ids(roles.grid), ['grid']);
});

test('pickSources: second slot only, duplicates removed, no suggestion available', () => {
  const settings = {
    solar_device_2: { id: 's2', name: 'Inverter 2' },
    battery_device: { id: 'b', name: 'B' },
    battery_device_2: { id: 'b', name: 'B again' },
  };
  const { roles, autoUsedRoles } = F.pickSources(settings, null);
  assert.deepStrictEqual(ids(roles.solar), ['s2']);
  assert.deepStrictEqual(ids(roles.battery), ['b']);
  assert.deepStrictEqual(roles.grid, []);
  assert.deepStrictEqual(autoUsedRoles, []);
});

/* ---------------- Aggregation ---------------- */

test('lacksPower: a missing, offline, unreported or stale power counts; rest and level-only do not', () => {
  const lacks = (overrides) => F.lacksPower([source(), source(overrides)], 100000, 1000);
  assert.strictEqual(lacks({ power: 500, powerTs: 99500 }), false, 'fresh');
  assert.strictEqual(lacks({ power: 0 }), false, 'resting, however old');
  assert.strictEqual(lacks({ hasPower: false, power: null, hasSoc: true }), false, 'charge level only');
  assert.strictEqual(lacks({ power: 500 }), true, 'stale');
  assert.strictEqual(lacks({ power: null }), true);
  assert.strictEqual(lacks({ available: false }), true);
  assert.strictEqual(lacks({ missing: true, hasPower: false, power: null }), true);
});

test('aggregateRole: sums power with the right sign per role', () => {
  const now = 1000;
  const grid = F.aggregateRole('grid', [source({ power: 1500 })], { now, invert: { grid: true } });
  assert.strictEqual(grid.power, -1500);
  const solar = F.aggregateRole('solar', [source({ power: -3000 }), source({ power: 2000 })], { now });
  assert.strictEqual(solar.power, 5000, 'solar is always positive, two inverters add up');
});

test('aggregateRole: averages state of charge, ignores missing/offline sources', () => {
  const info = F.aggregateRole('battery', [
    source({ hasSoc: true, soc: 40, power: 500 }),
    source({ hasSoc: true, soc: 80, power: 500 }),
    source({ hasSoc: true, soc: 10, power: 9000, available: false }),
  ], { now: 0 });
  assert.strictEqual(info.soc, 60);
  assert.strictEqual(info.power, 1000);
});

test('aggregateRole: stale only when no fresh value is left; idle values never go stale', () => {
  const staleMs = 10 * 60 * 1000;
  const now = 60 * 60 * 1000;
  const old = source({ power: 2000, powerTs: now - 20 * 60 * 1000 });
  const fresh = source({ power: 500, powerTs: now - 1000 });

  const onlyOld = F.aggregateRole('ev', [old], { now, staleMs });
  assert.strictEqual(onlyOld.power, null);
  assert.strictEqual(onlyOld.staleSince, old.powerTs);
  assert.strictEqual(F.statusKey('ev', onlyOld, onlyOld.power), 'lastSeen');

  const mixed = F.aggregateRole('ev', [old, fresh], { now, staleMs });
  assert.strictEqual(mixed.power, 500);
  assert.strictEqual(mixed.staleSince, null);

  const nightSolar = F.aggregateRole('solar', [source({ power: 0, powerTs: 0 })], { now, staleMs });
  assert.strictEqual(nightSolar.staleSince, null, 'solar at 0 W during the night is not "old"');

  const never = F.aggregateRole('ev', [old], { now, staleMs: 0 });
  assert.strictEqual(never.power, 2000, 'staleMs 0 = never mark as old');
});

test('aggregateRole + statusKey: missing, offline and not set', () => {
  assert.strictEqual(F.statusKey('grid', F.aggregateRole('grid', [], { now: 0 }), null), 'notSet');
  const missing = F.aggregateRole('grid', [source({ missing: true })], { now: 0 });
  assert.strictEqual(F.statusKey('grid', missing, null), 'missing');
  const offline = F.aggregateRole('grid', [source({ available: false })], { now: 0 });
  assert.strictEqual(F.statusKey('grid', offline, null), 'offline');
});

test('statusKey and towardHome follow the flow direction', () => {
  const info = { configured: true, allMissing: false, allOffline: false, staleSince: null };
  assert.strictEqual(F.statusKey('grid', info, 800), 'import');
  assert.strictEqual(F.statusKey('grid', info, -800), 'export');
  assert.strictEqual(F.statusKey('battery', info, -800), 'discharging');
  assert.strictEqual(F.statusKey('battery', info, 5), 'idle');
  assert.strictEqual(F.towardHome('grid', 800), true);
  assert.strictEqual(F.towardHome('grid', -800), false);
  assert.strictEqual(F.towardHome('battery', -800), true);
  assert.strictEqual(F.towardHome('ev', 3000), false);
  assert.strictEqual(F.towardHome('solar', 5), null);
});

test('aggregateToday: invert flips only integrated directions, marks estimates only when they contributed', () => {
  // Named meters (imported/exported) are right whatever the power sign: invert must not swap them
  const meter = { inKwh: 6.4, outKwh: 9.1, inSource: 'meter', outSource: 'meter' };
  const grid = F.aggregateToday('grid', [source({ today: meter })], { grid: true });
  assert.deepStrictEqual(grid, { in: 6.4, out: 9.1, approximate: false });

  // Integrated from an inverted power sign: swapped
  const integrated = { inKwh: 2, outKwh: 5, inSource: 'integrated', outSource: 'integrated' };
  assert.deepStrictEqual(F.aggregateToday('grid', [source({ today: integrated })], { grid: true }),
    { in: 5, out: 2, approximate: true });
  assert.deepStrictEqual(F.aggregateToday('battery', [source({ today: integrated })], { battery: true }),
    { in: 5, out: 2, approximate: true });

  // Import meter + integrated export with inverted sign: the integrated half measured imports
  const mixed = { inKwh: 7, outKwh: 7, inSource: 'meter', outSource: 'integrated' };
  assert.deepStrictEqual(F.aggregateToday('grid', [source({ today: mixed })], { grid: true }),
    { in: 7, out: 0, approximate: false });

  // Solar with a real production meter and an integrated (but zero) reverse direction
  const solar = F.aggregateToday('solar', [source({ today: { inKwh: 28, outKwh: 0, inSource: 'meter', outSource: 'integrated' } })]);
  assert.strictEqual(solar.approximate, false);

  const ev = F.aggregateToday('ev', [source({ today: { inKwh: 11.2, outKwh: 0, inSource: 'integrated', outSource: 'integrated' } })]);
  assert.strictEqual(ev.approximate, true);
  assert.strictEqual(F.aggregateToday('ev', [source()]), null);
});

/* ---------------- Home and self-sufficiency ---------------- */

test('calcHome: same numbers as checked by hand in the screenshots', () => {
  assert.strictEqual(F.calcHome({ grid: -1850, solar: 7420, battery: 1200, ev: 3680 }), 690);
  assert.strictEqual(F.calcHome({ grid: 850, solar: 4100, battery: 900, ev: 2300 }), 1750);
  assert.strictEqual(F.calcHome({ grid: -1200, solar: 5600, battery: -800, ev: null }), 5200);
  assert.strictEqual(F.calcHome({ grid: null, solar: 5000 }), null);
});

test('signHintKind: points at the setting that would fix a negative consumption', () => {
  // Grid sign inverted: really importing 2000 W, reported as -2000
  const gridWrong = { grid: -2000, solar: 0, battery: 0, ev: 0 };
  assert.strictEqual(F.signHintKind(F.calcHome(gridWrong), gridWrong), 'grid');
  // Battery sign inverted: really discharging 1500 W, reported as +1500 (charging)
  const batteryWrong = { grid: 200, solar: 0, battery: 1500, ev: 0 };
  assert.strictEqual(F.signHintKind(F.calcHome(batteryWrong), batteryWrong), 'battery');
});

test('energy mix: every consumer gets the same share of solar', () => {
  // 3 kW solar + 2 kW import → 60 % solar
  const m = F.energyMix({ grid: 2000, solar: 3000, ev: 1000, battery: 0 });
  close(m.solarShare, 0.6);
  assert.strictEqual(m.home, 4000);
  // The battery's solar share comes along when it discharges
  close(F.energyMix({ grid: 0, solar: 0, battery: -2000 }, 0.75).solarShare, 0.75);
  close(F.energyMix({ grid: 1000, solar: 1000, battery: -2000 }, 0.5).solarShare, 0.5);
  assert.strictEqual(F.energyMix({ grid: -500, solar: 0, battery: 0 }).solarShare, 0, 'nothing flows in');
});

test('solar part of a consumer: the same share as the whole mix', () => {
  const powers = { grid: 1000, solar: 3000, ev: 3200, battery: 0 };
  close(F.solarPart(powers, 0, 3200), 2400);
  close(F.solarPart(powers, 0, 500), 375);
  close(F.solarPart({ grid: -1000, solar: 7000, ev: 3680 }, 0, 3680), 3680); // exporting: all solar
  close(F.solarPart({ grid: 0, solar: 0, ev: 2000, battery: -2000 }, 0.5, 2000), 1000); // from the battery
  assert.strictEqual(F.solarPart({ grid: null, solar: 3000, ev: 3200 }, 0, 3200), null);
  assert.strictEqual(F.solarPart(powers, 0, 5), null, 'idle consumer');
  assert.strictEqual(F.solarPart(powers, 0, null), null);
  assert.strictEqual(F.solarPart({ grid: 3000, solar: 0, ev: 3000 }, 0, 3000), null, 'no sun');
});

test('flow dots are coloured by source', () => {
  assert.deepStrictEqual(F.dotSources({ grid: 1000, solar: 3000 }, 0, 3), ['solar', 'solar', 'grid']);
  assert.deepStrictEqual(F.dotSources({ grid: -500, solar: 3000 }, 0, 3), ['solar', 'solar', 'solar']);
  assert.deepStrictEqual(F.dotSources({ grid: 9000, solar: 500 }, 0, 3), ['grid', 'grid', 'grid'], '5 % solar colours no dot');
  assert.deepStrictEqual(F.dotSources({ grid: 100, solar: 1000, battery: -2000 }, 0, 3), ['solar', 'battery', 'battery']);
});

test('self-sufficiency now and today', () => {
  assert.strictEqual(F.selfSufficiencyNow({ grid: -1850, solar: 7000, ev: 3680, battery: 1200 }), 1, 'exporting');
  close(F.selfSufficiencyNow({ grid: 1000, solar: 3000, ev: 0, battery: 0 }), 0.75);
  assert.strictEqual(F.selfSufficiencyNow({ grid: 0, solar: 0, ev: 0, battery: -2000 }), 0, 'battery charged from the grid');
  assert.strictEqual(F.selfSufficiencyNow({ grid: 0, solar: 0, ev: 0, battery: -2000 }, 1), 1, 'battery charged from solar');
  assert.strictEqual(F.selfSufficiencyNow({ grid: 0, solar: 5, ev: 0, battery: 0 }), null, 'no meaningful use');
  assert.strictEqual(F.selfSufficiencyNow({ grid: null, solar: 500 }), null);

  close(F.selfSufficiencyToday({ useKwh: 20, useSolarKwh: 5 }), 0.25);
  assert.strictEqual(F.selfSufficiencyToday({ useKwh: 0.05, useSolarKwh: 0 }), null);
  assert.strictEqual(F.selfSufficiencyToday(null), null);
});

test('solar self-consumption now and today', () => {
  // 4 kW solar, selling 1 kW: 75 % used in the house
  close(F.selfConsumptionNow({ grid: -1000, solar: 4000 }), 0.75);
  assert.strictEqual(F.selfConsumptionNow({ grid: 500, solar: 3000 }), 1, 'buying: all solar used');
  // A grid-charged battery sells 6 kW alongside 4 kW solar: the sale is 40 % solar
  close(F.selfConsumptionNow({ grid: -6000, solar: 4000, battery: -6000 }), 1 - (6000 * 0.4) / 4000);
  assert.strictEqual(F.selfConsumptionNow({ grid: -100, solar: 5 }), null, 'no meaningful production');
  assert.strictEqual(F.selfConsumptionNow({ grid: null, solar: 3000 }), null);

  close(F.selfConsumptionToday({ solarKwh: 28.4, solarSoldKwh: 9.1 }), 1 - 9.1 / 28.4);
  assert.strictEqual(F.selfConsumptionToday({ solarKwh: 0.05, solarSoldKwh: 0 }), null, 'night');
  assert.strictEqual(F.selfConsumptionToday(null), null);
});

test('solar at night: hinted once it adds up', () => {
  assert.strictEqual(F.solarAtNight({ nightSolarKwh: 0.1 }), false);
  assert.strictEqual(F.solarAtNight({ nightSolarKwh: 0.3 }), false, 'dusk readings are not enough');
  assert.strictEqual(F.solarAtNight({ nightSolarKwh: 1.2 }), true);
  assert.strictEqual(F.solarAtNight(null), false);
});

test('extra node: never suggested, flows away from Home, shown as "consuming"', () => {
  const { roles, autoUsedRoles } = F.pickSources({ extra_device: { id: 'hp', name: 'Heat pump' } }, {
    roles: { ...suggestion.roles, extra: [{ id: 'nope', name: 'x' }] },
  });
  assert.deepStrictEqual(ids(roles.extra), ['hp']);
  assert.ok(!autoUsedRoles.includes('extra'));
  assert.deepStrictEqual(F.pickSources({}, suggestion).roles.extra, [], 'not filled from a suggestion');

  const info = { configured: true, allMissing: false, allOffline: false, staleSince: null };
  assert.strictEqual(F.statusKey('extra', info, 1800), 'consuming');
  assert.strictEqual(F.statusKey('extra', info, 3), 'idle');
  assert.strictEqual(F.towardHome('extra', 1800), false);
  assert.strictEqual(F.aggregateRole('extra', [source({ power: -1800 })], { now: 0 }).power, 1800, 'always positive');
});

test('extra node: Home shows the rest of the house; self-sufficiency still uses everything', () => {
  const powers = { grid: 3000, solar: 0, battery: 0, ev: 0, extra: 1800 };
  const total = F.calcHome(powers); // the extra consumer is fed from Home, so it is part of this
  assert.strictEqual(total, 3000);
  assert.strictEqual(F.homeRest(total, powers.extra), 1200);
  assert.strictEqual(F.homeRest(total, null), 3000);
  assert.strictEqual(F.homeRest(500, 1800), 0, 'never negative');
  assert.strictEqual(F.homeRest(null, 1800), null);
  assert.strictEqual(F.selfSufficiencyNow(powers), 0, 'all from the grid, extra consumer included');
});

test('second extra node: like the first one, never suggested, and Home shows what is left of both', () => {
  const { roles, autoUsedRoles } = F.pickSources({ extra2_device: { id: 'sauna', name: 'Sauna' } }, {
    roles: { ...suggestion.roles, extra2: [{ id: 'nope', name: 'x' }] },
  });
  assert.deepStrictEqual(ids(roles.extra2), ['sauna']);
  assert.deepStrictEqual(ids(roles.extra), []);
  assert.ok(!autoUsedRoles.includes('extra2'));
  const info = { configured: true, allMissing: false, allOffline: false, staleSince: null };
  assert.strictEqual(F.statusKey('extra2', info, 6000), 'consuming');
  assert.strictEqual(F.towardHome('extra2', 6000), false);
  assert.ok(F.NODE_ROLES.includes('extra2'));
  // Home: the whole consumption minus both; a consumer without a value takes nothing off.
  assert.strictEqual(F.homeRest(9000, 1800, 6000), 1200);
  assert.strictEqual(F.homeRest(9000, 1800, null), 7200);
  assert.strictEqual(F.homeRest(9000, undefined, 6000), 3000);
  assert.strictEqual(F.homeRest(5000, 1800, 6000), 0, 'never negative');
  assert.strictEqual(F.homeRest(9000), 9000, 'without extra consumers it is the whole');
});

test('only grid, solar, EV, battery and car are ever filled automatically', () => {
  assert.deepStrictEqual(F.autoRoles({}), ['grid', 'solar', 'ev', 'battery', 'car']);
  const allChosen = {
    grid_device: { id: 'g' }, solar_device: { id: 's' }, ev_device: { id: 'e' }, battery_device: { id: 'b' }, car_device: { id: 'c' },
  };
  assert.deepStrictEqual(F.autoRoles(allChosen), [], 'no suggestions needed although home and extra are empty');
});

test('the same device in both extra fields is one extra consumer, not two (Home is not reduced twice)', () => {
  const { roles } = F.pickSources({ extra_device: { id: 'hp', name: 'Heat pump' }, extra2_device: { id: 'hp', name: 'Heat pump' } }, null);
  assert.deepStrictEqual(ids(roles.extra), ['hp']);
  assert.deepStrictEqual(ids(roles.extra2), [], 'left out of the second');
  const other = F.pickSources({ extra_device: { id: 'hp' }, extra2_device: { id: 'sauna' } }, null).roles;
  assert.deepStrictEqual([ids(other.extra), ids(other.extra2)], [['hp'], ['sauna']]);
});
