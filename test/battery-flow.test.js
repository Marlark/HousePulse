'use strict';

/* The Battery Flows widget: its sums and layout, the page, and the app's figures for it. */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createApp, FakeDevice, flush } = require('./helpers/fakeHomey');
const BatteryFlow = require('../widgets/battery_flow/public/js/battery-flow');

const PUBLIC = path.join(__dirname, '..', 'widgets', 'battery_flow', 'public');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const open = [];
afterEach(() => {
  for (const dom of open.splice(0)) dom.window.close();
  mock.timers.reset();
});

const day = (date, charged, fromGrid, home, ev, sold) => ({
  date, batteryCharged: charged, batteryFromGrid: fromGrid, batteryToHome: home, batteryToEv: ev, batterySold: sold,
});
const EMPTY = day('d', null, null, null, null, null);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const kwhOf = (nodes) => Object.fromEntries(nodes.map((n) => [n.id, n.kwh]));

/* ---------------- Sums and layout ---------------- */

test('periods: today is the last row; solar is what was not from the grid; days without both sides don\'t count', () => {
  const days = [
    day('a', 10, 8, 4, 1, 3),
    // Sold is known, but not where the rest went (from before that was counted).
    {
      ...day('b', 10, 10, null, null, 5),
    },
    EMPTY,
    day('d', 22, 20, 9, 2, 10),
  ];
  const today = BatteryFlow.periodTotals(days, 'today');
  assert.deepStrictEqual(kwhOf(today.sources), { solar: 2, grid: 20 });
  assert.deepStrictEqual(kwhOf(today.targets), { home: 9, ev: 2, sold: 10 });
  assert.deepStrictEqual([today.charged, today.discharged, today.days, today.wanted], [22, 21, 1, 1]);
  const week = BatteryFlow.periodTotals(days, 'week');
  assert.deepStrictEqual([week.days, week.wanted, week.charged, week.discharged], [2, 7, 32, 29]);
  assert.strictEqual(BatteryFlow.periodTotals([EMPTY], 'month'), null);
});

test('periods: without a charger there is no EV part, and solar never goes below zero', () => {
  const totals = BatteryFlow.periodTotals([day('a', 5, 5.001, 3, null, 1)], 'today');
  assert.deepStrictEqual(totals.targets.map((n) => n.id), ['home', 'sold']);
  assert.strictEqual(totals.sources[0].kwh, 0);
});

test('shares are whole and add up to 100', () => {
  assert.deepStrictEqual(BatteryFlow.shares([9, 2, 10]), [43, 9, 48]);
  assert.deepStrictEqual(BatteryFlow.shares([1, 1, 1]).reduce((a, b) => a + b), 100);
  assert.deepStrictEqual(BatteryFlow.shares([0, 0]), [0, 0]);
});

test('layout: fits a large total, keeps room for every label, hides nothing-parts', () => {
  const totals = BatteryFlow.periodTotals([day('a', 660, 600, 600, 0.3, 0.01)], 'today');
  const place = BatteryFlow.layout(totals);
  assert.ok(place.height < 320, `height ${place.height}`);
  assert.deepStrictEqual(place.targets.map((n) => n.id), ['home', 'ev'], 'sold under 0.05 kWh is left out');
  const ev = place.targets[1];
  assert.ok(ev.band >= 2 && ev.slotHeight >= BatteryFlow.MIN_SLOT);
  for (const side of [place.sources, place.targets]) {
    for (let i = 1; i < side.length; i++) assert.ok(side[i].slotY >= side[i - 1].slotY + side[i - 1].slotHeight);
    for (const n of side) assert.ok(n.slotY >= -1e-9 && n.slotY + n.slotHeight <= place.height + 1e-9);
  }
  // One scale for both sides.
  near(place.sources[1].band / 600, place.targets[0].band / 600);
});

/* ---------------- The page ---------------- */

function loadWidget({ result, settings = {}, language = 'sv' }) {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
    .replace(/<link rel="stylesheet"[^>]*>/, '')
    .replace('<script src="js/battery-flow.js"></script>', () => `<script>${fs.readFileSync(path.join(PUBLIC, 'js', 'battery-flow.js'), 'utf8')}</script>`);
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://homey.local/widget/' });
  open.push(dom);
  const calls = [];
  dom.window.console.error = () => {};
  dom.window.onHomeyReady({
    getSettings: () => settings,
    ready() {},
    setHeight() {},
    i18n: { getLanguage: () => language },
    api: async (method, apiPath) => {
      calls.push(`${method} ${apiPath}`);
      const value = result(apiPath);
      if (value instanceof Error) throw value;
      return value;
    },
  });
  const doc = dom.window.document;
  return {
    doc,
    calls,
    $: (id) => doc.getElementById(id),
    nodes: () => [...doc.querySelectorAll('[data-node]')].map((n) => n.getAttribute('data-node')),
    tab: (period) => doc.querySelector(`[data-period="${period}"]`),
    click: (el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })),
  };
}

const answer = (extra = {}) => () => ({
  starting: false,
  hasBattery: true,
  hasSolar: true,
  days: [day('a', 100, 90, 40, 5, 45), EMPTY, day('c', 22, 20, 9, 2, 10)],
  soc: 64,
  solarShare: 0.09,
  serverTime: 0,
  ...extra,
});

test('page: today\'s parts with shares and totals; the tabs change the period', async () => {
  const w = loadWidget({ result: answer() });
  await wait(60);
  assert.deepStrictEqual(w.calls, ['GET /flow', 'GET /now']);
  assert.deepStrictEqual(w.nodes(), ['solar', 'grid', 'home', 'ev', 'sold']);
  const text = w.$('drawing').textContent;
  assert.match(text, /Huset9,0 kWh43\s%/);
  assert.match(text, /64\s%/);
  assert.match(text, /9\s% sol/);
  assert.match(w.$('charged').textContent, /Laddat22,0 kWh/);
  assert.match(w.$('difference').textContent, /\+1,0 kWh/);
  assert.strictEqual(w.tab('today').getAttribute('aria-pressed'), 'true');
  assert.ok(!w.$('note').textContent.includes('Räknade dagar'));

  w.click(w.tab('week'));
  assert.match(w.$('charged').textContent, /122 kWh/);
  assert.match(w.$('note').textContent, /Räknade dagar: 2 av 7/);
  assert.strictEqual(w.tab('week').getAttribute('aria-pressed'), 'true');
});

test('page: the first period follows the setting; unknown level shows a dash; no charger, no EV', async () => {
  const w = loadWidget({
    settings: { period: 'month' },
    result: answer({ soc: null, solarShare: null, days: [day('a', 10, 4, 6, null, 2)] }),
  });
  await wait(60);
  assert.strictEqual(w.tab('month').getAttribute('aria-pressed'), 'true');
  assert.deepStrictEqual(w.nodes(), ['solar', 'grid', 'home', 'sold']);
  assert.match(w.$('drawing').textContent, /—/);
  assert.ok(!w.$('drawing').textContent.includes('% sol'));
});

test('page: says what is missing, that the app is starting, and when a period is empty', async () => {
  const noBattery = loadWidget({ result: answer({ hasBattery: false }) });
  const noSolar = loadWidget({ result: answer({ hasSolar: false }) });
  const starting = loadWidget({ result: () => ({ starting: true }) });
  const empty = loadWidget({ result: answer({ days: [EMPTY] }) });
  const failed = loadWidget({ result: () => new Error('no') });
  await wait(60);
  assert.match(noBattery.$('message').textContent, /hembatteri/);
  assert.match(noSolar.$('message').textContent, /solcellsväxelriktare/);
  assert.match(starting.$('message').textContent, /startar/);
  assert.strictEqual(empty.$('figures').hidden, true);
  assert.match(empty.$('empty').textContent, /Ingen batterienergi/);
  assert.match(failed.$('message').textContent, /Kunde inte hämta/);
});

test('page: a shown part that rounds to nothing says "<1 %", not "0 %"', async () => {
  const w = loadWidget({ result: answer({ days: [day('a', 700, 600, 600, 0.1, 99)] }) });
  await wait(60);
  assert.match(w.doc.querySelector('[data-node="ev"]').textContent, /<1\s%/);
});

test('periods: earlier days the app did not see end are counted, and told apart', () => {
  const whole = { ...day('a', 10, 8, 4, 1, 3), complete: 1 };
  const cut = { ...day('b', 10, 8, 4, 1, 3), complete: null };
  const today = { ...day('c', 1, 1, 0, 0, 0), complete: null };
  assert.strictEqual(BatteryFlow.periodTotals([whole, cut, today], 'week').incomplete, 1);
  assert.strictEqual(BatteryFlow.periodTotals([whole, cut, today], 'today').incomplete, 0);
});

test('page: says that level and solar share are now; warns about cut-off days; a battery without power', async () => {
  const w = loadWidget({ settings: { period: 'week' }, result: answer() });
  const noPower = loadWidget({ result: answer({ noPower: true }) });
  await wait(60);
  assert.match(w.$('drawing').textContent, /nu64\s%/);
  assert.match(w.$('note').textContent, /Dagar där slutet kan saknas: 1\./);
  assert.match(noPower.$('message').textContent, /rapporterar effekt/);
  assert.strictEqual(noPower.$('content').hidden, true);
});

test('page: what the battery does right now, with moving lines only on the parts that carry power', async () => {
  const withLive = (live) => (apiPath) => (apiPath === '/now' ? { live } : answer()());
  const idle = {
    solar: 0, grid: 0, home: 0, ev: 0, sold: 0,
  };
  const giving = loadWidget({ result: withLive({ ...idle, home: 900, ev: 2100, sold: 20 }) });
  const charging = loadWidget({ result: withLive({ ...idle, solar: 1500, grid: 500 }) });
  const resting = loadWidget({ result: withLive(idle) });
  const unknown = loadWidget({ result: withLive(null) });
  await wait(60);
  const moving = (w) => [...w.doc.querySelectorAll('.flow-now.is-flowing')].map((el) => el.getAttribute('data-live'));
  assert.strictEqual(giving.$('live').textContent, 'Just nu: ger 3,0 kW (Huset 900 W · Bilen 2,1 kW)');
  assert.deepStrictEqual(moving(giving), ['home', 'ev']);
  assert.strictEqual(charging.$('live').textContent, 'Just nu: laddar 2,0 kW (Sol 1,5 kW · Nät 500 W)');
  assert.deepStrictEqual(moving(charging), ['solar', 'grid']);
  assert.strictEqual(resting.$('live').textContent, 'Just nu: batteriet vilar');
  assert.strictEqual(unknown.$('live').textContent, 'Just nu: okänt');
  assert.deepStrictEqual(moving(unknown), []);
  // The lines keep moving after another period is chosen.
  giving.click(giving.tab('week'));
  assert.deepStrictEqual(moving(giving), ['home', 'ev']);
});

/* ---------------- The app ---------------- */

test('app: the flow figures, the level now, and what is missing', async () => {
  const MIN = 60 * 1000;
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T11:00:00Z') });
  const devices = [
    new FakeDevice({ id: 'grid', name: 'Meter', capabilities: { measure_power: 0 } }),
    new FakeDevice({ id: 'sun', name: 'Solar', capabilities: { measure_power: 0 } }),
    new FakeDevice({ id: 'bat', name: 'Battery', capabilities: { measure_power: 0, measure_battery: 40 } }),
  ];
  const { app, homey, devices: byId } = await createApp({ devices });
  const api = require('../widgets/battery_flow/api');
  const before = await api.getFlow({ homey });
  assert.deepStrictEqual([before.starting, before.hasBattery, before.hasSolar], [false, false, false]);

  await app.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid', 'sun', 'bat'],
    split: {
      grid: ['grid'], solar: ['sun'], ev: [], battery: ['bat'], invert: {},
    },
  });
  for (let i = 0; i < 30; i++) {
    mock.timers.tick(MIN);
    byId.grid.report('measure_power', 1000);
    byId.sun.report('measure_power', 1000);
    byId.bat.report('measure_power', 2000);
    app.onTick();
    await flush();
  }
  const result = await api.getFlow({ homey });
  assert.deepStrictEqual([result.hasBattery, result.hasSolar, result.soc], [true, true, 40]);
  assert.strictEqual(result.days.length, 30);
  const today = result.days.at(-1);
  assert.deepStrictEqual(Object.keys(today).sort(),
    ['batteryCharged', 'batteryFromGrid', 'batterySold', 'batteryToEv', 'batteryToHome', 'complete', 'date', 'gridRewardMinutes']);
  assert.strictEqual(result.noPower, false);
  const totals = BatteryFlow.periodTotals(result.days, 'today');
  assert.ok(Math.abs(totals.charged - 1) < 0.1, `charged ${totals.charged}`);
  assert.ok(Math.abs(totals.sources[0].kwh - totals.sources[1].kwh) < 0.05, 'half solar, half grid');
  assert.strictEqual(today.batteryToEv, null, 'no charger');
});
