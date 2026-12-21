'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const LANGUAGES = require('./helpers/languages');
const { JSDOM, requestInterceptor } = require('jsdom');

const PUBLIC = path.join(__dirname, '..', 'widgets', 'energy_flow_dash', 'public');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise(() => {});

// Close every widget after each test (also when it failed), so no timers keep the process alive.
const openWidgets = [];
afterEach(() => { for (const w of openWidgets.splice(0)) w.close(); });

/** Serves the files the page loads on demand (the language files) from the widget folder, as Homey does. */
const widgetFiles = requestInterceptor((request) => {
  const prefix = 'https://homey.local/widget/';
  const file = request.url.startsWith(prefix) ? path.join(PUBLIC, request.url.slice(prefix.length)) : null;
  if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/javascript' } });
});

const hangingFiles = requestInterceptor(() => new Promise(() => {}));
const noFiles = requestInterceptor(() => new Response('not found', { status: 404 }));

/**
 * Load the real widget (index.html + flow-logic.js) in jsdom with a fake Homey.
 * Timeouts are shortened in this test copy only, so tests run in milliseconds.
 */
function loadWidget({
  settings = {}, api, language = 'en', fastRenewal = false, languageWaitMs = null, languageFiles = 'serve',
} = {}) {
  let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const logic = fs.readFileSync(path.join(PUBLIC, 'js', 'flow-logic.js'), 'utf8');
  const shorten = [
    ['<script src="js/flow-logic.js"></script>', `<script>${logic}</script>`],
    ['const API_TIMEOUT_MS = 10 * 1000;', 'const API_TIMEOUT_MS = 60;'],
    ['const SUGGEST_RETRY_MS = 15 * 1000;', 'const SUGGEST_RETRY_MS = 60;'],
    ['const STARTING_RETRY_MS = 5 * 1000;', 'const STARTING_RETRY_MS = 40;'],
    ['const SIGN_HINT_AFTER_MS = 3 * 60 * 1000;', 'const SIGN_HINT_AFTER_MS = 0;'],
  ];
  if (languageWaitMs !== null) shorten.push(['const LANGUAGE_WAIT_MS = 3 * 1000;', `const LANGUAGE_WAIT_MS = ${languageWaitMs};`]);
  if (fastRenewal) shorten.push(['const RESUBSCRIBE_INTERVAL_MS = 60 * 1000;', 'const RESUBSCRIBE_INTERVAL_MS = 30;']);
  for (const [from, to] of shorten) {
    assert.ok(html.includes(from), `widget changed, update the test: ${from}`);
    html = html.replace(from, () => to);
  }
  html = html.replace(/<link rel="stylesheet"[^>]*>/, '');

  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://homey.local/widget/', resources: { interceptors: [{ serve: widgetFiles, missing: noFiles, hang: hangingFiles }[languageFiles]] },
  });
  const handlers = {};
  const homey = {
    calls: [],
    callsAtReady: null,
    readyCalls: 0,
    getSettings: () => settings,
    on: (event, fn) => { handlers[event] = fn; },
    ready() { this.readyCalls++; this.callsAtReady = this.calls.length; },
    setHeight() {},
    getWidgetInstanceId: () => 'test-widget',
    i18n: { getLanguage: () => language },
    api(method, apiPath, body) {
      this.calls.push({ method, path: apiPath, body });
      return api(apiPath, body);
    },
  };
  dom.window.console.error = () => {}; // expected errors (timeouts) are part of the tests
  dom.window.onHomeyReady(homey);

  const doc = dom.window.document;
  openWidgets.push({ close: () => dom.window.close() });
  const node = (role) => doc.querySelector(`[data-node="${role}"]`);
  return {
    dom,
    homey,
    emit: (event, data) => handlers[event](data),
    text: (selector) => (doc.querySelector(selector) || {}).textContent,
    value: (role) => node(role).querySelector('[data-value]').textContent,
    status: (role) => node(role).querySelector('[data-status]').textContent,
    hasClass: (role, cls) => node(role).classList.contains(cls),
    isHidden: (id) => doc.getElementById(id).hidden,
    subscribes: () => homey.calls.filter((c) => c.path === '/subscribe'),
    close: () => dom.window.close(),
  };
}

/* ---------------- Fixtures ---------------- */

const now = () => Date.now();
const snap = (id, { power = null, soc = null, today = null, available = true, missing = false } = {}) => ({
  id, deviceId: id.split('|')[0], name: id, available, missing,
  power: power === null ? null : { capability: 'measure_power', value: power, ts: now() },
  soc: soc === null ? null : { capability: 'measure_battery', value: soc, ts: now() },
  today,
});
const DEVICES = {
  grid: snap('grid', { power: 800, today: { inKwh: 5.2, outKwh: 3.1, inSource: 'meter', outSource: 'meter' } }),
  solar: snap('solar', { power: 4100 }),
  zappi: snap('zappi', { power: 2300 }),
  bat: snap('bat', { power: 900, soc: 62 }),
  car: snap('car', { soc: 41 }),
};
const SUGGESTION = {
  roles: {
    grid: [{ id: 'grid', name: 'Meter' }], solar: [{ id: 'solar', name: 'Inverter' }], ev: [{ id: 'zappi', name: 'Charger' }],
    battery: [{ id: 'bat', name: 'Battery' }], car: [{ id: 'car', name: 'Car' }], home: [],
  },
};
const subscribeWith = (devices = DEVICES, extra = {}) => (body) => ({
  sources: body.sourceIds.map((id) => devices[id] || snap(id, { missing: true })), debug: false, serverTime: now(), ...extra,
});
function api({ suggest = async () => SUGGESTION, subscribe = subscribeWith() } = {}) {
  return (apiPath, body) => (apiPath === '/suggest' ? suggest() : Promise.resolve(subscribe(body)));
}

test('the solar node shows solar and wind together, each part under the name', async () => {
  const devices = { ...DEVICES, solar: snap('solar', { power: 3000 }), mill: snap('mill', { power: 1000 }) };
  const w = loadWidget({
    settings: { other_device: { id: 'mill', name: 'Mill' }, other_type: 'wind' },
    api: (apiPath, body) => (apiPath === '/details' ? Promise.resolve({ sources: [] }) : api({ subscribe: subscribeWith(devices) })(apiPath, body)),
  });
  await wait(30);
  assert.strictEqual(w.value('solar'), '4.00 kW');
  assert.strictEqual(w.status('solar'), 'Solar 75 %\nWind 25 %');
  assert.strictEqual(w.text('[data-node="solar"] [data-label]'), 'Production');
  assert.ok(w.hasClass('solar', 'has-mix'));
  w.dom.window.document.querySelector('[data-node="solar"]').click();
  await wait(30);
  assert.match(w.text('#details-devices'), /Solar.*3\.00 kW.*Wind.*1\.00 kW/s);
});

/* ---------------- Startup ---------------- */

test('loads only the language in use: English none, Swedish one', async () => {
  const english = loadWidget({ api: () => never(), language: 'en' });
  const swedish = loadWidget({ api: () => never(), language: 'sv' });
  await wait(30);
  const loaded = (w) => JSON.parse(w.dom.window.eval('JSON.stringify(Object.keys(STRINGS))'));
  assert.deepStrictEqual(loaded(english), ['en']);
  assert.deepStrictEqual(loaded(swedish), ['en', 'sv']);
  assert.strictEqual(swedish.text('#message-title'), 'Letar efter energienheter…');
});

test('a language file that never answers does not hold the start: ready and English texts', async () => {
  const w = loadWidget({
    api: () => never(), language: 'sv', languageFiles: 'hang', languageWaitMs: 50,
  });
  await wait(150);
  assert.strictEqual(w.homey.readyCalls, 1);
  assert.strictEqual(w.text('#message-title'), 'Looking for energy devices…');
});

test('every language has a file that sets its own texts', async () => {
  for (const code of LANGUAGES.filter((c) => c !== 'en')) {
    const w = loadWidget({ api: () => never(), language: code });
    await wait(30);
    const title = JSON.parse(w.dom.window.eval(`JSON.stringify(STRINGS.${code} && STRINGS.${code}.searchingTitle)`));
    assert.ok(title && title !== 'Looking for energy devices…', `${code} has its own texts`);
    assert.strictEqual(w.text('#message-title'), title);
    w.close();
  }
  const page = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  assert.ok(page.includes(`const LANGUAGES = ${JSON.stringify(LANGUAGES).replace(/"/g, "'").replace(/,/g, ', ')};`), 'the page lists the app languages');
});

test('a language whose file does not load falls back to English', async () => {
  // The language code is known, but its file does not load: the page must still start.
  const missing = loadWidget({ api: () => never(), language: 'it', languageFiles: 'missing' });
  await wait(40);
  assert.strictEqual(missing.text('#message-title'), 'Looking for energy devices…');
  assert.strictEqual(missing.homey.readyCalls, 1);
});

test('tells Homey it is ready immediately, even when the app never answers', async () => {
  const w = loadWidget({ api: () => never() });
  await wait(5);
  assert.strictEqual(w.homey.readyCalls, 1, 'ready() although no API call has answered');
  assert.strictEqual(w.homey.callsAtReady, 0, 'ready() before it talks to the app');
  await wait(20);
  assert.strictEqual(w.isHidden('message'), false);
  assert.strictEqual(w.text('#message-title'), 'Looking for energy devices…');
});

test('suggestions: one subscribe with the full set, and the "picked automatically" note', async () => {
  const w = loadWidget({ settings: { ev_device: { id: 'zappi', name: 'Zappi' } }, api: api() });
  await wait(50);
  assert.strictEqual(w.subscribes().length, 1, 'no subscribe with a partial set first');
  assert.deepStrictEqual([...w.subscribes()[0].body.sourceIds].sort(), ['bat', 'car', 'grid', 'solar', 'zappi']);
  assert.strictEqual(w.isHidden('auto-note'), false);
  assert.strictEqual(w.value('grid'), '800 W');
  assert.strictEqual(w.status('grid'), 'Import');
});

test('suggestions time out: the chosen devices still show, other roles wait with "…"', async () => {
  const w = loadWidget({ settings: { ev_device: { id: 'zappi', name: 'Zappi' } }, api: api({ suggest: never }) });
  await wait(20);
  assert.strictEqual(w.status('ev'), '…');
  await wait(150); // past the (shortened) timeout
  assert.deepStrictEqual([...w.subscribes()[0].body.sourceIds], ['zappi']);
  assert.strictEqual(w.status('ev'), 'Charging');
  assert.strictEqual(w.status('grid'), '…', 'still waiting for a suggestion, not "Not set"');
});

test('suggestions arrive after a failed attempt: the widget fills in', async () => {
  let attempts = 0;
  const suggest = async () => {
    attempts++;
    if (attempts === 1) throw new Error('app starting');
    return SUGGESTION;
  };
  const w = loadWidget({ api: api({ suggest }) });
  await wait(250);
  assert.ok(attempts >= 2);
  assert.strictEqual(w.isHidden('flow'), false);
  assert.strictEqual(w.value('solar'), '4.10 kW');
});

test('"None" everywhere and nothing suggested: asks to configure', async () => {
  const settings = { grid_device: { id: '__none__', name: 'None' } };
  const w = loadWidget({ settings, api: api({ suggest: async () => ({ roles: {} }) }) });
  await wait(50);
  assert.strictEqual(w.text('#message-title'), 'No devices selected');
});

test('a failing first subscribe shows an error instead of an empty widget', async () => {
  const settings = { grid_device: { id: 'grid', name: 'Meter' }, ev_device: { id: '__none__' }, solar_device: { id: '__none__' },
    battery_device: { id: '__none__' }, car_device: { id: '__none__' }, home_device: { id: '__none__' } };
  const w = loadWidget({ settings, api: () => Promise.reject(new Error('boom')) });
  await wait(30);
  assert.strictEqual(w.text('#message-title'), 'Could not load devices');
});

/* ---------------- Solar part of a consumer ---------------- */

const SOLAR_MIX = {
  ...DEVICES, grid: snap('grid', { power: 1000 }), solar: snap('solar', { power: 3000 }),
  zappi: snap('zappi', { power: 3200 }), bat: snap('bat', { power: 0, soc: 62 }), pump: snap('pump', { power: 500 }),
};

test('the line to the EV charger shows how much of its power is solar', async () => {
  const w = loadWidget({ api: api({ subscribe: subscribeWith(SOLAR_MIX) }), language: 'sv' });
  await wait(50);
  const conn = w.dom.window.document.querySelector('[data-conn="ev"]');
  const colours = () => [...conn.querySelectorAll('.conn__dot')].map((d) => d.style.getPropertyValue('--dot-color'));
  assert.strictEqual(w.isHidden('ev-solar'), false);
  assert.strictEqual(w.text('#ev-solar-value'), '2,40 kW');
  assert.strictEqual(w.text('#ev-solar-of'), 'av 3,20 kW');
  assert.deepStrictEqual(colours(), ['var(--ef-solar)', 'var(--ef-solar)', 'var(--ef-grid)']);
  // The stagger of the dots counts children: three dots after the line, the label last.
  assert.strictEqual(conn.querySelectorAll('.conn__dot').length, 3);
  assert.strictEqual(conn.lastElementChild.id, 'ev-solar');

  w.emit('energy_update', { deviceId: 'zappi', capability: 'measure_power', value: 0, ts: now() });
  await wait(40);
  assert.strictEqual(w.isHidden('ev-solar'), true);
  assert.deepStrictEqual(colours(), ['', '', ''], 'back to the EV colour');
});

test('no solar label when the solar device produces at night (its value includes the battery)', async () => {
  const subscribe = subscribeWith(SOLAR_MIX, { split: { nightSolarKwh: 1.2 } });
  const w = loadWidget({ api: api({ subscribe }) });
  await wait(50);
  assert.strictEqual(w.isHidden('solar-hint'), false);
  assert.strictEqual(w.isHidden('ev-solar'), true);
});

test('the extra node\'s details show its solar part right now', async () => {
  const live = api({ subscribe: subscribeWith(SOLAR_MIX) });
  const w = loadWidget({ settings: { extra_device: { id: 'pump', name: 'Pump' } }, language: 'sv',
    api: (apiPath, body) => (apiPath === '/details' ? never() : live(apiPath, body)) });
  await wait(50);
  w.dom.window.document.querySelector('[data-node="extra"]').click();
  await wait(40);
  assert.match(w.text('#details-today'), /Sol just nu: 375 W/);
});

/* ---------------- Live updates ---------------- */

test('live values, status changes and today\'s totals update the view', async () => {
  const w = loadWidget({ api: api(), language: 'sv' });
  await wait(50);

  w.emit('energy_update', { deviceId: 'grid', capability: 'measure_power', value: -2350, ts: now() });
  await wait(40);
  assert.strictEqual(w.value('grid'), '2,35 kW', 'Swedish number format');
  assert.strictEqual(w.status('grid'), 'Säljer');

  w.emit('energy_update', { deviceId: 'bat', capability: 'measure_battery', value: 15, ts: now() });
  await wait(40);
  assert.strictEqual(w.text('[data-node="battery"] [data-badge]'), '15 %');
  assert.ok(w.hasClass('battery', 'is-low'));

  w.emit('energy_status', { deviceId: 'solar', available: false, missing: false });
  await wait(40);
  assert.ok(w.hasClass('solar', 'is-offline'));
  assert.strictEqual(w.status('solar'), 'Offline');

  w.emit('energy_today', { sourceId: 'grid', inKwh: 7.25, outKwh: 3.1, inSource: 'meter', outSource: 'meter' });
  await wait(40);
  assert.strictEqual(w.text('[data-today="import"] [data-value]'), '7,3 kWh');
});

test('"charged from solar" is shown on the EV item and updated live', async () => {
  const calls = [];
  const base = api();
  const w = loadWidget({
    language: 'sv',
    api: async (apiPath, body) => {
      calls.push({ path: apiPath, body });
      const result = await base(apiPath, body);
      if (apiPath === '/subscribe') {
        return {
          ...result,
          split: {
            key: 'k1', evKwh: 10, evSolarKwh: 6.8, batteryKwh: 0, batterySolarKwh: 0,
          },
        };
      }
      return result;
    },
  });
  await wait(50);
  const sent = calls.find((c) => c.path === '/subscribe').body.split;
  assert.ok(Array.isArray(sent.grid) && Array.isArray(sent.ev) && sent.invert, 'the widget sends its roles');

  w.emit('energy_today', { sourceId: 'zappi', inKwh: 10, outKwh: 0, inSource: 'meter', outSource: 'meter' });
  await wait(40);
  assert.strictEqual(w.text('[data-today="ev"] [data-value]'), '10,0 kWh · 68 % sol');

  w.emit('energy_split', {
    key: 'other', evKwh: 10, evSolarKwh: 1, batteryKwh: 0, batterySolarKwh: 0,
  });
  w.emit('energy_split', {
    key: 'k1', evKwh: 12, evSolarKwh: 9, batteryKwh: 0, batterySolarKwh: 0,
  });
  await wait(40);
  assert.strictEqual(w.text('[data-today="ev"] [data-value]'), '10,0 kWh · 75 % sol', 'other widgets\' keys are ignored');
});

/** A widget whose subscribe also returns the app's moment-by-moment totals. */
function withSplit(split, language = 'sv') {
  const base = api();
  return loadWidget({
    language,
    api: async (apiPath, body) => {
      const result = await base(apiPath, body);
      return apiPath === '/subscribe' ? { ...result, split: { key: 'k1', ...split } } : result;
    },
  });
}

test('self-sufficiency and solar self-use today come from the app\'s moment-by-moment totals', async () => {
  const w = withSplit({
    useKwh: 20, useSolarKwh: 5, solarKwh: 10, solarSoldKwh: 3, batterySolarShare: 0,
  });
  await wait(50);
  assert.strictEqual(w.text('[data-today="selfUse"] [data-label]'), 'Egenanvändning sol');
  const selfUse = w.text('[data-today="selfUse"] [data-value]');
  assert.ok(selfUse.includes('70 % idag'), selfUse);
  const self = w.text('[data-today="self"] [data-value]');
  assert.ok(self.includes('25 % idag'), self);

  w.emit('energy_split', {
    key: 'k1', useKwh: 20, useSolarKwh: 10, solarKwh: 10, solarSoldKwh: 3, batterySolarShare: 0,
  });
  await wait(40);
  assert.ok(w.text('[data-today="self"] [data-value]').includes('50 % idag'));
});

test('a solar device that produces at night gets a hint', async () => {
  const w = withSplit({ nightSolarKwh: 0, solarKwh: 5 }, 'en');
  await wait(50);
  assert.strictEqual(w.isHidden('solar-hint'), true);
  w.emit('energy_split', { key: 'k1', nightSolarKwh: 2.5, solarKwh: 5 });
  await wait(40);
  assert.strictEqual(w.isHidden('solar-hint'), false);
  assert.ok(w.text('#solar-hint').includes('PV input'));
});

test('the car\'s state of charge is shown on the EV charger', async () => {
  const w = loadWidget({ api: api() });
  await wait(50);
  assert.strictEqual(w.text('[data-node="ev"] [data-badge]'), '41 %');
  assert.ok(w.hasClass('ev', 'has-soc'));
});

test('home consumption is calculated, and a wrong grid sign triggers the hint', async () => {
  const w = loadWidget({ api: api() });
  await wait(50);
  // 800 + 4100 - 900 - 2300
  assert.strictEqual(w.value('home'), '1.70 kW');
  assert.strictEqual(w.isHidden('sign-hint'), true);

  // Grid meter with the wrong sign: really importing, reported as a big export
  w.emit('energy_update', { deviceId: 'grid', capability: 'measure_power', value: -6000, ts: now() });
  await wait(40);
  assert.strictEqual(w.value('home'), '0 W');
  assert.strictEqual(w.isHidden('sign-hint'), false);
  assert.match(w.text('#sign-hint'), /Invert grid sign/);
});

test('debug footer only when the app runs in debug mode', async () => {
  const normal = loadWidget({ api: api() });
  await wait(50);
  assert.strictEqual(normal.isHidden('debug'), true);

  const debug = loadWidget({ api: api({ subscribe: subscribeWith(DEVICES, { debug: true }) }) });
  await wait(50);
  assert.strictEqual(debug.isHidden('debug'), false);
  assert.match(debug.text('#debug'), /DEBUG · test-widget · AUTO/);
});

/* ---------------- Performance ---------------- */

test('an update that changes nothing visible does not touch the page', async () => {
  const w = loadWidget({ api: api() });
  await wait(60);
  const { window } = w.dom;
  let mutations = 0;
  const observer = new window.MutationObserver((list) => { mutations += list.length; });
  observer.observe(window.document.body, { subtree: true, childList: true, attributes: true, characterData: true });

  // Same value again (meters often repeat themselves): re-render, but nothing to change
  w.emit('energy_update', { deviceId: 'grid', capability: 'measure_power', value: 800, ts: now() });
  await wait(40);
  assert.strictEqual(mutations, 0, `${mutations} DOM mutation(s) for an unchanged value`);

  // A real change touches the page
  w.emit('energy_update', { deviceId: 'grid', capability: 'measure_power', value: 900, ts: now() });
  await wait(40);
  assert.ok(mutations > 0);
  assert.strictEqual(w.value('grid'), '900 W');
  observer.disconnect();
});

test('flow animations only animate transform and opacity (no layout work per frame)', () => {
  const css = fs.readFileSync(path.join(PUBLIC, 'css', 'style.css'), 'utf8');
  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)];
  assert.ok(keyframes.length >= 2, 'keyframes found');
  for (const [, name, body] of keyframes) {
    const properties = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    for (const property of properties) {
      assert.ok(['transform', 'opacity'].includes(property), `@keyframes ${name} animates "${property}"`);
    }
  }
});

/* ---------------- Extra consumer node ---------------- */

const withHeatPump = { ...DEVICES, hp: snap('hp', { power: 1200, today: { inKwh: 6.5, outKwh: 0, inSource: 'meter', outSource: 'integrated' } }) };

test('the extra node is hidden until a device is chosen', async () => {
  const w = loadWidget({ api: api() });
  await wait(50);
  assert.strictEqual(w.dom.window.document.querySelector('[data-node="extra"]').hidden, true);
  assert.ok(w.dom.window.document.querySelector('[data-conn="extra"]').classList.contains('is-hidden'));
});

test('extra node: shown with its type name, and Home shows the rest of the house', async () => {
  const settings = { extra_device: { id: 'hp', name: 'Heat pump device' } };
  const w = loadWidget({ settings, api: api({ subscribe: subscribeWith(withHeatPump) }) });
  await wait(60);
  const doc = w.dom.window.document;
  assert.strictEqual(doc.querySelector('[data-node="extra"]').hidden, false);
  assert.strictEqual(w.text('[data-node="extra"] [data-label]'), 'Heat pump', 'default name from the type');
  assert.strictEqual(w.value('extra'), '1.20 kW');
  assert.strictEqual(w.status('extra'), 'Consuming');
  // whole home 800 + 4100 - 900 - 2300 = 1700 W, of which 1200 W is the heat pump
  assert.strictEqual(w.value('home'), '500 W');
  assert.strictEqual(w.text('[data-today="extra"] [data-label]'), 'Heat pump');
  assert.strictEqual(w.text('[data-today="extra"] [data-value]'), '6.5 kWh');
  assert.ok(doc.querySelector('[data-conn="extra"]').classList.contains('is-active'));
});

test('second extra node: bottom left, its own name and icon, and Home shows what is left of both', async () => {
  const devices = { ...withHeatPump, sauna: snap('sauna', { power: 600, today: { inKwh: 2.5, outKwh: 0, inSource: 'meter', outSource: 'integrated' } }) };
  const settings = {
    extra_device: { id: 'hp', name: 'x' }, extra2_device: { id: 'sauna', name: 'y' }, extra2_type: 'sauna', extra2_name: ' Bastun ',
  };
  const w = loadWidget({ settings, api: api({ subscribe: subscribeWith(devices) }), language: 'sv' });
  await wait(60);
  const doc = w.dom.window.document;
  assert.strictEqual(doc.querySelector('[data-node="extra2"]').hidden, false);
  assert.strictEqual(w.text('[data-node="extra2"] [data-label]'), 'Bastun');
  assert.strictEqual(w.text('[data-node="extra"] [data-label]'), 'Värmepump', 'the first one keeps its own type');
  assert.strictEqual(w.value('extra2'), '600 W');
  assert.strictEqual(w.status('extra2'), 'Förbrukar');
  // whole home 1700 W, of which 1200 W the heat pump and 600 W the sauna: 0, never below
  assert.strictEqual(w.value('home'), '0 W');
  const icons = [...doc.querySelectorAll('[data-node="extra2"] [data-extra-icon]')].filter((i) => !i.hasAttribute('hidden'));
  assert.deepStrictEqual(icons.map((i) => i.dataset.extraIcon), ['sauna']);
  assert.strictEqual(w.text('[data-today="extra2"] [data-label]'), 'Bastun');
  assert.strictEqual(w.text('[data-today="extra2"] [data-value]'), '2,5 kWh');
  assert.ok(doc.querySelector('[data-conn="extra2"]').classList.contains('is-active'));
  assert.ok(doc.getElementById('flow').classList.contains('has-extra2'), 'the EV label moves onto its line');
});

test('second extra node: hidden until a device is chosen, and alone it leaves the first and Home as before', async () => {
  const none = loadWidget({ api: api() });
  const only2 = loadWidget({ settings: { extra2_device: { id: 'hp', name: 'x' } }, api: api({ subscribe: subscribeWith(withHeatPump) }) });
  await wait(60);
  const doc = none.dom.window.document;
  assert.strictEqual(doc.querySelector('[data-node="extra2"]').hidden, true);
  assert.ok(doc.querySelector('[data-conn="extra2"]').classList.contains('is-hidden'));
  assert.strictEqual(doc.getElementById('flow').classList.contains('has-extra2'), false);
  assert.strictEqual(only2.dom.window.document.querySelector('[data-node="extra"]').hidden, true);
  assert.strictEqual(only2.text('[data-node="extra2"] [data-label]'), 'Consumer', 'the type defaults to "other"');
  assert.strictEqual(only2.value('home'), '500 W');
});

test('extra node: own name and icon from the settings', async () => {
  const settings = { extra_device: { id: 'hp', name: 'x' }, extra_type: 'sauna', extra_name: '  Bastun  ' };
  const w = loadWidget({ settings, api: api({ subscribe: subscribeWith(withHeatPump) }), language: 'sv' });
  await wait(60);
  // The hidden *attribute* is what hides an <svg> (it has no .hidden property in browsers)
  const icons = [...w.dom.window.document.querySelectorAll('[data-node="extra"] [data-extra-icon]')].filter((i) => !i.hasAttribute('hidden'));
  assert.deepStrictEqual(icons.map((i) => i.dataset.extraIcon), ['sauna']);
  assert.strictEqual(w.text('[data-node="extra"] [data-label]'), 'Bastun', 'trimmed custom name');
  assert.strictEqual(w.status('extra'), 'Förbrukar');
});

test('nodes: own names from the settings; empty means the standard name', async () => {
  const settings = {
    grid_name: '  Elnätet ', solar_name: 'Taket', home_name: '   ', battery_name: 'Luna', ev_name: 'Kia',
  };
  const w = loadWidget({ settings, api: api(), language: 'sv' });
  await wait(60);
  assert.strictEqual(w.text('[data-node="grid"] [data-label]'), 'Elnätet', 'trimmed');
  assert.strictEqual(w.text('[data-node="solar"] [data-label]'), 'Taket');
  assert.strictEqual(w.text('[data-node="battery"] [data-label]'), 'Luna');
  assert.strictEqual(w.text('[data-node="ev"] [data-label]'), 'Kia');
  const standard = loadWidget({ api: api(), language: 'sv' });
  await wait(60);
  assert.strictEqual(w.text('[data-node="home"] [data-label]'), standard.text('[data-node="home"] [data-label]'), 'only spaces: the standard name');
  assert.notStrictEqual(standard.text('[data-node="grid"] [data-label]'), 'Elnätet');
});

test('the moving dots can be turned off in the settings', async () => {
  const on = loadWidget({ api: api() });
  const off = loadWidget({ settings: { reduce_motion: true }, api: api() });
  await wait(30);
  assert.strictEqual(on.dom.window.document.documentElement.classList.contains('no-motion'), false);
  assert.strictEqual(off.dom.window.document.documentElement.classList.contains('no-motion'), true);
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../widgets/energy_flow_dash/public/css/style.css'), 'utf8');
  assert.match(css, /\.no-motion \.conn\.is-active \.conn__dot \{\s*animation: none;/);
});

test('while the app waits for other apps at startup, the widget says so and asks again', async () => {
  let starting = true;
  const subscribe = (body) => (starting
    ? { starting: true, waitingFor: ['Huawei Solar', 'myenergi'], sources: [], debug: false, serverTime: now() }
    : subscribeWith()(body));
  const w = loadWidget({ language: 'sv', api: api({ subscribe }) });
  await wait(30);
  assert.strictEqual(w.isHidden('message'), false);
  assert.strictEqual(w.text('#message-title'), 'Väntar på appar…');
  assert.strictEqual(w.text('#message-text'), 'HousePulse startar när de här apparna körs: Huawei Solar, myenergi.');

  starting = false;
  await wait(250); // past the (shortened) retry, with room for a slow test machine
  assert.ok(w.subscribes().length >= 2, 'asked again');
  assert.strictEqual(w.isHidden('message'), true);
  assert.strictEqual(w.value('grid'), '800 W');
});

test('the widget pauses while not visible and catches up when shown again', async () => {
  const w = loadWidget({ api: api() });
  await wait(50);
  const doc = w.dom.window.document;
  const setVisibility = (state) => {
    Object.defineProperty(doc, 'visibilityState', { value: state, configurable: true });
    doc.dispatchEvent(new w.dom.window.Event('visibilitychange'));
  };

  setVisibility('hidden');
  assert.ok(doc.documentElement.classList.contains('is-paused'), 'flow animation paused');

  const before = w.subscribes().length;
  setVisibility('visible');
  await wait(20);
  assert.ok(!doc.documentElement.classList.contains('is-paused'));
  assert.strictEqual(w.subscribes().length, before + 1, 'fresh values at once');
});

/* ---------------- Battery solar share and grid voltage ---------------- */

const FOLLOWED = {
  split: { key: 'k1', batterySolarShare: 0.62, batteryShareKnown: true },
  voltage: { gridKey: '["grid"]', current: 238, max: 247, maxAt: Date.now() },
};
const followedApi = (extra) => api({ subscribe: subscribeWith(DEVICES, extra) });

test('the battery node shows how much of its contents is solar, once enough is counted', async () => {
  const w = loadWidget({ language: 'sv', api: followedApi(FOLLOWED) });
  await wait(60);
  const share = () => w.dom.window.document.querySelector('[data-node="battery"] [data-share]');
  assert.strictEqual(share().textContent, '62 % sol');
  assert.strictEqual(share().hidden, false);
  w.emit('energy_split', { key: 'k1', batterySolarShare: 0, batteryShareKnown: false });
  await wait(40);
  assert.strictEqual(share().hidden, true, 'nothing counted: not "0 %"');
});

test('grid voltage: today\'s highest in the totals, a warning close to where inverters switch off', async () => {
  const w = loadWidget({ api: followedApi(FOLLOWED) });
  await wait(60);
  assert.strictEqual(w.text('[data-today="voltage"] [data-value]'), '247 V');
  assert.strictEqual(w.isHidden('voltage-hint'), true);
  w.emit('energy_voltage', { gridKey: '["other"]', current: 260, max: 260 });
  w.emit('energy_voltage', { gridKey: '["grid"]', current: 251, max: 251 });
  await wait(40);
  assert.strictEqual(w.isHidden('voltage-hint'), false);
  assert.match(w.text('#voltage-hint'), /251 V/);
});

/* ---------------- Node details ---------------- */

test('tapping a node shows today, the 24-hour curve and the values read; tapping again closes', async () => {
  const curve = Array.from({ length: 96 }, (_, i) => (i < 90 ? null : i === 93 ? -500 : 800));
  const base = api();
  const w = loadWidget({
    language: 'sv',
    api: (apiPath, body) => (apiPath === '/details'
      ? Promise.resolve({
        bucketMs: 900000, end: now(), serverTime: now(),
        sources: body.sourceIds.map((id) => ({ id, curve, meters: { in: id === 'grid' ? 'meter_power.imported' : null, out: null } })),
      })
      : base(apiPath, body)),
  });
  await wait(60);
  const doc = w.dom.window.document;
  const grid = doc.querySelector('[data-node="grid"]');
  assert.strictEqual(w.isHidden('details'), true);

  grid.dispatchEvent(new w.dom.window.MouseEvent('click', { bubbles: true }));
  await wait(60);
  assert.strictEqual(w.isHidden('details'), false);
  assert.strictEqual(grid.getAttribute('aria-expanded'), 'true');
  assert.strictEqual(w.text('#details-title'), 'Nät');
  assert.match(w.text('#details-today'), /^Idag: Köpt 5,2 kWh · Sålt 3,1 kWh$/);
  assert.strictEqual(doc.getElementById('details-chart').hasAttribute('hidden'), false, 'the curve is visible');
  assert.ok(doc.querySelector('#details-chart .details__line').getAttribute('d').startsWith('M'));
  assert.match(w.text('#details-reads'), /measure_power: 800 W/);
  assert.match(w.text('#details-reads'), /kWh från meter_power\.imported/);
  assert.strictEqual(w.text('#details-note'), 'Under linjen: sålt.');

  const home = doc.querySelector('[data-node="home"]');
  home.dispatchEvent(new w.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(60);
  assert.strictEqual(w.text('#details-title'), 'Hem');
  assert.match(w.text('#details-note'), /Beräknat/);

  doc.getElementById('details-close').dispatchEvent(new w.dom.window.MouseEvent('click', { bubbles: true }));
  await wait(20);
  assert.strictEqual(w.isHidden('details'), true);
});

test('node details say so when they cannot be loaded', async () => {
  const base = api();
  const w = loadWidget({ api: (apiPath, body) => (apiPath === '/details' ? Promise.reject(new Error('no')) : base(apiPath, body)) });
  await wait(60);
  w.dom.window.document.querySelector('[data-node="solar"]').dispatchEvent(new w.dom.window.MouseEvent('click', { bubbles: true }));
  await wait(60);
  assert.strictEqual(w.text('#details-note'), 'Could not load the details.');
  assert.match(w.text('#details-reads'), /measure_power/);
});

test('phase current: shown per phase with today\'s highest, and a warning close to the main fuse', async () => {
  const current = {
    gridKey: '["grid"]', phases: [{ phase: 'L1', amps: 8 }, { phase: 'L2', amps: 12 }], max: 17, maxPhase: 'L2', maxAt: 1,
  };
  const w = loadWidget({ settings: { main_fuse: '20' }, api: followedApi({ ...FOLLOWED, current }) });
  await wait(60);
  assert.strictEqual(w.text('[data-today="current"] [data-value]'), 'L1 8 A · L2 12 A · max 17 A');
  assert.strictEqual(w.isHidden('fuse-hint'), true);
  w.emit('energy_current', { ...current, gridKey: '["other"]', phases: [{ phase: 'L1', amps: 20 }] });
  w.emit('energy_current', { ...current, phases: [{ phase: 'L1', amps: 18.4 }] });
  await wait(40);
  assert.strictEqual(w.isHidden('fuse-hint'), false);
  assert.match(w.text('#fuse-hint'), /L1 is at 18 A, close to the 20 A main fuse/);
});

test('phase current: no warning without a chosen main fuse, and the meter settings are sent', async () => {
  const current = {
    gridKey: '["grid"]', phases: [{ phase: 'L1', amps: 62 }], max: 62, maxPhase: 'L1', maxAt: 1,
  };
  const w = loadWidget({
    settings: { current_device: { id: 'dtsu', name: 'DTSU' }, battery_capacity: 21 },
    api: followedApi({ ...FOLLOWED, current }),
  });
  await wait(60);
  assert.strictEqual(w.isHidden('fuse-hint'), true);
  const { split } = w.subscribes().at(-1).body;
  assert.deepStrictEqual([split.currentDevice, split.batteryCapacity], ['dtsu', 21]);
});

test('the battery details say where its output went today, with each part\'s share', async () => {
  const devices = {
    ...DEVICES,
    bat: snap('bat', {
      power: -900, soc: 62, today: { inKwh: 9, outKwh: 10.2, inSource: 'meter', outSource: 'meter' },
    }),
  };
  const base = api({
    subscribe: subscribeWith(devices, {
      ...FOLLOWED,
      split: {
        ...FOLLOWED.split, batteryDischargedKwh: 10, batteryHomeKwh: 6, batteryEvKwh: 0.01, batterySoldKwh: 4,
      },
    }),
  });
  const w = loadWidget({
    language: 'sv',
    api: (apiPath, body) => (apiPath === '/details'
      ? Promise.resolve({
        bucketMs: 900000, end: now(), serverTime: now(), sources: [],
      })
      : base(apiPath, body)),
  });
  await wait(60);
  w.dom.window.document.querySelector('[data-node="battery"]').dispatchEvent(new w.dom.window.MouseEvent('click', { bubbles: true }));
  await wait(60);
  const text = w.text('#details-today');
  assert.match(text, /Batteri till huset ≈ 6,0 kWh \(60 %\) · Batteri sålt ≈ 4,0 kWh \(40 %\)/);
  assert.ok(!text.includes('till bilen'), 'nothing to the EV: left out');
});

test('month and year totals show under today, and hide with it', async () => {
  const totals = (bought) => ({
    bought, sold: 0, solar: 212, ev: null,
  });
  const periods = {
    month: totals(80), year: totals(950), since: '2026-06-14', date: '2026-06-20',
  };
  const subscribe = subscribeWith(DEVICES, { periods });
  const w = loadWidget({ api: api({ subscribe }), language: 'sv' });
  const hidden = loadWidget({ api: api({ subscribe }), settings: { show_today: false } });
  const none = loadWidget({ api: api() });
  await wait(60);
  assert.match(w.text('#periods-month'), /^Denna månad \(sedan 14 juni\): Sol 212 kWh · Köpt 80,0 kWh$/);
  assert.match(w.text('#periods-year'), /^I år \(sedan 14 juni\): .*Köpt 950 kWh/);
  assert.strictEqual(hidden.isHidden('periods'), true);
  assert.strictEqual(none.isHidden('periods'), true);
});

test('arrows compare today with yesterday at the same time, only for clear differences', async () => {
  // Bought 5.2 and sold 3.1 kWh today (see DEVICES.grid).
  const yesterday = {
    bought: 3, sold: 3.05, solar: null, ev: null,
  };
  const w = loadWidget({ api: api({ subscribe: subscribeWith(DEVICES, { yesterday }) }), language: 'sv' });
  const none = loadWidget({ api: api() });
  await wait(60);
  const arrow = (key) => w.dom.window.document.querySelector(`[data-today="${key}"] .today__arrow`);
  assert.strictEqual(arrow('import').textContent, '↑');
  assert.strictEqual(arrow('import').getAttribute('aria-label'), 'Igår vid samma tid: 3,0 kWh');
  assert.strictEqual(arrow('export').hidden, true, 'too small a difference');
  assert.strictEqual(w.isHidden('arrows-note'), false);
  assert.strictEqual(none.isHidden('arrows-note'), true);
});

/* ---------------- Old answers ---------------- */

test('an answer older than the live value on screen does not put the old power back', async () => {
  let calls = 0;
  const w = loadWidget({
    api: api({
      subscribe: (body) => {
        calls++;
        const result = subscribeWith()(body);
        // The second answer was made before the charger stopped, and arrives after it.
        if (calls > 1) result.sources = result.sources.map((s) => (s.id === 'zappi' ? { ...s, power: { ...s.power, value: 7000, ts: now() - 5000 } } : s));
        return result;
      },
    }),
  });
  await wait(50);
  assert.strictEqual(w.value('ev'), '2.30 kW');
  w.emit('energy_update', { deviceId: 'zappi', capability: 'measure_power', value: 0, ts: now() });
  await wait(40);
  assert.strictEqual(w.value('ev'), '0 W');
  w.dom.window.document.dispatchEvent(new w.dom.window.Event('visibilitychange'));
  await wait(40);
  assert.ok(calls >= 2, 'a second subscribe ran');
  assert.strictEqual(w.value('ev'), '0 W', 'still the newer value');
});

test('the answer of an older subscribe is dropped when a newer one has started', async () => {
  let calls = 0;
  const w = loadWidget({
    api: api({
      subscribe: (body) => {
        calls++;
        const result = subscribeWith()(body);
        if (calls === 2) { // slow and old: answers after the third
          const slow = new Promise((resolve) => setTimeout(() => resolve({
            ...result, sources: result.sources.map((s) => (s.id === 'solar' ? { ...s, power: { ...s.power, value: 100 } } : s)),
          }), 30));
          return slow;
        }
        return result;
      },
    }),
  });
  await wait(50);
  const doc = w.dom.window.document;
  doc.dispatchEvent(new w.dom.window.Event('visibilitychange')); // call 2: slow
  doc.dispatchEvent(new w.dom.window.Event('visibilitychange')); // call 3: quick, 4.1 kW
  await wait(50);
  assert.ok(calls >= 3);
  assert.strictEqual(w.value('solar'), '4.10 kW', 'the old, slow answer (100 W) was not applied');
});

test('the details close with Escape, and focus goes back to the node from the close button', async () => {
  const live = api();
  const w = loadWidget({
    api: (apiPath, body) => (apiPath === '/details'
      ? Promise.resolve({
        bucketMs: 900000, end: now(), serverTime: now(), sources: [],
      })
      : live(apiPath, body)),
  });
  await wait(50);
  const doc = w.dom.window.document;
  const grid = doc.querySelector('[data-node="grid"]');
  grid.click();
  await wait(40);
  assert.strictEqual(grid.getAttribute('aria-expanded'), 'true');
  doc.dispatchEvent(new w.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(grid.getAttribute('aria-expanded'), 'false', 'Escape closes it');

  grid.click();
  await wait(40);
  const close = doc.getElementById('details-close');
  close.focus();
  assert.strictEqual(doc.activeElement, close);
  close.click();
  assert.strictEqual(grid.getAttribute('aria-expanded'), 'false');
  assert.strictEqual(doc.activeElement, grid, 'focus is not lost when the panel is hidden');
});

test('clock times follow the time zone the app sends, not the device\'s', async () => {
  const measuredAt = Date.UTC(2026, 5, 15, 12, 0); // 12:00 UTC is 02:00 the next day in Kiribati (UTC+14)
  const live = api({
    subscribe: (body) => {
      const result = subscribeWith()(body);
      result.timeZone = 'Pacific/Kiritimati';
      result.sources = result.sources.map((s) => (s.id === 'grid' ? { ...s, power: { ...s.power, ts: measuredAt } } : s));
      return result;
    },
  });
  const w = loadWidget({
    language: 'en',
    api: (apiPath, body) => (apiPath === '/details'
      ? Promise.resolve({
        bucketMs: 900000, end: now(), serverTime: now(), sources: [],
      })
      : live(apiPath, body)),
  });
  await wait(50);
  w.dom.window.document.querySelector('[data-node="grid"]').click();
  await wait(40);
  assert.match(w.text('#details-reads'), /\(02:00( AM)?\)/, 'the time is in the zone the app sent');
});

/* ---------------- Light renewal ---------------- */

test('the every-minute call is a light "still here", and the full subscribe stays at one', async () => {
  const live = api();
  const w = loadWidget({
    fastRenewal: true,
    api: (apiPath, body) => (body && body.light ? Promise.resolve({ light: true, serverTime: now() }) : live(apiPath, body)),
  });
  await wait(150);
  const lights = w.homey.calls.filter((c) => c.path === '/subscribe' && c.body && c.body.light);
  assert.ok(lights.length >= 2, 'it renewed lightly more than once');
  assert.strictEqual(JSON.stringify(lights[0].body), JSON.stringify({ instanceId: 'test-widget', light: true }), 'and without sources or settings');
  assert.strictEqual(w.homey.calls.filter((c) => c.path === '/subscribe' && !(c.body && c.body.light)).length, 1, 'one full subscribe');
});

test('an app that does not know the widget makes it subscribe in full again', async () => {
  const live = api();
  const w = loadWidget({
    fastRenewal: true,
    api: (apiPath, body) => (body && body.light ? Promise.resolve({ light: false, serverTime: now() }) : live(apiPath, body)),
  });
  await wait(150);
  const full = w.homey.calls.filter((c) => c.path === '/subscribe' && !(c.body && c.body.light)).length;
  const lights = w.homey.calls.filter((c) => c.path === '/subscribe' && c.body && c.body.light).length;
  assert.ok(lights >= 1, 'it tried the light renewal first');
  assert.ok(full >= 2, 'the app said it does not know it: ' + full + ' full subscribes');
});

test('with two batteries the details list each one, and not with one', async () => {
  const devices = {
    ...DEVICES,
    bat: snap('bat', {
      power: 1600, soc: 86, today: { inKwh: 4.1, outKwh: 1.2, inSource: 'meter', outSource: 'meter' },
    }),
    bat2: snap('bat2', { power: -900, soc: 64 }),
  };
  const two = {
    roles: { ...SUGGESTION.roles, battery: [{ id: 'bat', name: 'Garage' }, { id: 'bat2', name: 'Cellar' }] },
  };
  const base = api({ suggest: async () => two, subscribe: subscribeWith(devices) });
  const details = (body) => Promise.resolve({ bucketMs: 900000, end: now(), sources: body.sourceIds.map((id) => ({ id, curve: Array(96).fill(null), meters: { in: null, out: null } })) });
  const w = loadWidget({
    settings: { battery_device: { id: 'bat', name: 'Garage' }, battery_device_2: { id: 'bat2', name: 'Cellar' } },
    api: (apiPath, body) => (apiPath === '/details' ? details(body) : base(apiPath, body)),
    language: 'en',
  });
  await wait(60);
  const click = (role) => w.dom.window.document.querySelector(`[data-node="${role}"]`)
    .dispatchEvent(new w.dom.window.MouseEvent('click', { bubbles: true }));
  click('battery');
  await wait(60);
  const rows = [...w.dom.window.document.querySelectorAll('.details__device')].map((row) => row.textContent);
  assert.strictEqual(rows.length, 2);
  assert.match(rows[0], /1\.60 kW.*Charging.*86 %.*Today: Battery charged 4\.1 kWh · Discharged 1\.2 kWh/);
  assert.match(rows[1], /900 W.*Discharging.*64 %/);
  click('grid');
  assert.strictEqual(w.isHidden('details-devices'), true);
});

test('the battery says when it is full, only with its capacity set', async () => {
  const run = async (settings) => {
    const w = loadWidget({ settings, api: api(), language: 'en' });
    await wait(60);
    return w.dom.window.document.querySelector('[data-node="battery"] [data-eta]');
  };
  const set = await run({ battery_capacity: 10 });
  assert.match(set.textContent, /^full ≈ \d{1,2}[:.]\d{2}/);
  assert.strictEqual(set.hidden, false);
  assert.strictEqual((await run({})).hidden, true);
});
