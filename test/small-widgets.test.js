'use strict';

/** The phase current, compact and base load widgets: what the app answers and what the pages show. */

const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const BaseLoad = require('../lib/BaseLoad');
const DayCurve = require('../lib/DayCurve');
const Records = require('../lib/Records');
const HomeSetup = require('../lib/HomeSetup');
const PhaseCurrent = require('../lib/PhaseCurrent');
const { FakeDevice, createApp, flush } = require('./helpers/fakeHomey');

delete process.env.DEBUG;

const ROOT = path.join(__dirname, '..', 'widgets');
const MIN = 60 * 1000;
// Noon in Stockholm.
const NOON = Date.parse('2026-06-15T10:00:00Z');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const open = [];
afterEach(() => {
  mock.timers.reset();
  for (const dom of open.splice(0)) dom.window.close();
});

function loadWidget(widget, result, { language = 'en', settings = {} } = {}) {
  const html = fs.readFileSync(path.join(ROOT, widget, 'public', 'index.html'), 'utf8')
    .replace(/<link rel="stylesheet"[^>]*>/, '');
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://homey.local/widget/' });
  open.push(dom);
  // Other languages are loaded from their file by the page: here it is put in the page at once.
  const langFile = path.join(ROOT, widget, 'public', 'js', 'lang', `${language}.js`);
  if (fs.existsSync(langFile)) dom.window.eval(fs.readFileSync(langFile, 'utf8'));
  const calls = [];
  dom.window.console.error = () => {};
  dom.window.onHomeyReady({
    getSettings: () => settings,
    ready() {},
    setHeight() {},
    i18n: { getLanguage: () => language },
    api: async (method, apiPath) => {
      calls.push(apiPath);
      return result();
    },
  });
  const doc = dom.window.document;
  return {
    calls, $: (selector) => doc.querySelector(selector), all: (selector) => [...doc.querySelectorAll(selector)],
  };
}

async function setUp({ mainFuse = 20, now = NOON } = {}) {
  mock.timers.enable({ apis: ['Date'], now });
  const grid = new FakeDevice({
    id: 'grid',
    name: 'grid',
    capabilities: {
      measure_power: 0, 'measure_current.phase1': 0, 'measure_current.phase2': 0, 'measure_current.phase3': 0,
    },
  });
  const world = await createApp({ devices: [grid], homeMeters: [] });
  await world.app.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid'],
    split: {
      grid: ['grid'], solar: [], battery: [], ev: [], invert: {}, mainFuse,
    },
  });
  await flush();
  const report = async (values) => {
    for (const [capability, value] of Object.entries(values)) world.devices.grid.report(capability, value, new Date());
    mock.timers.tick(MIN);
    world.app.onTick();
    await flush();
  };
  return { ...world, report };
}

/* ---------------- Phase current ---------------- */

test('highest per phase: kept per day, an older stored value still loads, and a reset clears it', () => {
  const today = (ts) => new Date(ts).toISOString().slice(0, 10);
  const current = new PhaseCurrent({ today, data: { date: '2026-06-15', amps: 9, phase: 'L1', at: NOON } });
  assert.deepStrictEqual(current.dayPeaks(NOON), {}, 'nothing per phase was stored before');
  current.add('g|a', 'measure_current.phase1', 4, NOON);
  current.add('g|b', 'measure_current.phase2', 12, NOON + MIN);
  current.add('g|b', 'measure_current.phase2', 3, NOON + 2 * MIN);
  assert.deepStrictEqual(current.dayPeaks(NOON + 2 * MIN), {
    L1: { amps: 4, at: NOON }, L2: { amps: 12, at: NOON + MIN },
  });
  assert.strictEqual(current.get(NOON + 2 * MIN).max, 12, 'the one highest value is as before');
  const restored = new PhaseCurrent({ today, data: JSON.parse(JSON.stringify(current.toJSON())) });
  assert.strictEqual(restored.dayPeaks(NOON).L2.amps, 12);
  assert.deepStrictEqual(restored.dayPeaks(NOON + 24 * 60 * MIN), {}, 'a new day starts over');
  current.reset();
  assert.deepStrictEqual(current.dayPeaks(NOON), {});
});

test('phase view: live values, today\'s highest and the main fuse of the followed meter', async () => {
  const { app, report } = await setUp();
  await report({ 'measure_current.phase1': 2, 'measure_current.phase2': 19, 'measure_current.phase3': 1 });
  await report({ 'measure_current.phase2': 3 });
  const view = app.getPhaseView();
  assert.strictEqual(view.configured, true);
  assert.strictEqual(view.fuse, 20);
  assert.deepStrictEqual(view.phases.map((p) => [p.phase, p.amps, p.max]), [['L1', 2, 2], ['L2', 3, 19], ['L3', 1, 1]]);
});

test('phase widget: a bar per phase, the limit line, and a warning close to the fuse', async () => {
  const w = loadWidget('phase_current', () => ({
    starting: false,
    configured: true,
    fuse: 20,
    timeZone: 'Europe/Stockholm',
    phases: [
      {
        phase: 'L1', amps: 2.6, max: 9.8, maxAt: NOON,
      },
      {
        phase: 'L3', amps: null, max: 18.6, maxAt: NOON,
      },
    ],
  }));
  await wait(20);
  assert.deepStrictEqual(w.calls, ['/phases']);
  assert.strictEqual(w.all('.phase').length, 2);
  assert.match(w.$('.phase').textContent, /Phase 1.*2\.6 A.*max 9\.8 A today/);
  assert.strictEqual(w.$('.phase__limit').style.left, '90%');
  assert.match(w.$('#warning').textContent, /Phase 3 reached 18\.6 A at 12:00( PM)?, close to the 20 A main fuse/);
  assert.match(w.$('#note').textContent, /90 %.*18\.0 A/);
});

test('phase widget: says what to do without a setup, without currents and without a fuse', async () => {
  const none = loadWidget('phase_current', () => ({
    starting: false, configured: false, fuse: null, phases: [],
  }));
  const empty = loadWidget('phase_current', () => ({
    starting: false, configured: true, fuse: null, phases: [],
  }));
  const noFuse = loadWidget('phase_current', () => ({
    starting: false,
    configured: true,
    fuse: null,
    phases: [{
      phase: 'L1', amps: 5, max: 30, maxAt: NOON,
    }],
  }), { language: 'sv' });
  await wait(20);
  assert.match(none.$('#message').textContent, /Add the HousePulse Live widget/);
  assert.match(empty.$('#message').textContent, /No phase currents yet/);
  assert.strictEqual(noFuse.$('#warning').hidden, true);
  assert.strictEqual(noFuse.$('.phase__limit'), null);
  assert.match(noFuse.$('#note').textContent, /Ange huvudsäkringen/);
});

/* ---------------- Compact widget ---------------- */

async function setUpHome() {
  mock.timers.enable({ apis: ['Date'], now: NOON });
  const devices = ['grid', 'sun', 'bat'].map((id) => new FakeDevice({ id, name: id, capabilities: { measure_power: 0 } }));
  const world = await createApp({ devices, homeMeters: [] });
  await world.app.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid', 'sun', 'bat'],
    split: {
      grid: ['grid'], solar: ['sun'], battery: ['bat'], ev: [], invert: {},
    },
  });
  await flush();
  return world;
}

test('compact view: grid, solar, home and today, and unknown rather than a wrong home figure', async () => {
  const { app, devices } = await setUpHome();
  devices.grid.report('measure_power', -500, new Date());
  devices.sun.report('measure_power', 3000, new Date());
  devices.bat.report('measure_power', 1000, new Date());
  mock.timers.tick(MIN);
  app.onTick();
  const view = app.getCompactView();
  assert.deepStrictEqual([view.grid, view.solar, view.home], [-500, 3000, 1500]);
  assert.ok(view.today.sold >= 0 && view.today.bought >= 0);

  devices.bat.setAvailable(false);
  await flush();
  assert.strictEqual(app.getCompactView().home, null);
});

const compact = (extra = {}) => ({
  starting: false,
  configured: true,
  hasSolar: true,
  grid: -1150,
  solar: 0,
  home: 640,
  today: { bought: 39.1, sold: 2.2, solar: 0 },
  ...extra,
});

test('compact widget: three sizes, the grid\'s direction, and no solar node without solar', async () => {
  const small = loadWidget('compact_flow', () => compact(), { settings: { size: 'small' } });
  const medium = loadWidget('compact_flow', () => compact({ hasSolar: false, solar: null }));
  const large = loadWidget('compact_flow', () => compact(), { settings: { size: 'large' } });
  const none = loadWidget('compact_flow', () => ({ starting: false, configured: false }));
  await wait(20);
  assert.deepStrictEqual(small.calls, ['/compact']);
  assert.strictEqual(small.all('.node').length, 3);
  assert.strictEqual(small.$('.node__label'), null);
  assert.strictEqual(small.$('#today').hidden, true);
  assert.strictEqual(medium.all('.node').length, 2);
  assert.match(medium.$('.node--grid').textContent, /1\.15 kW.*Grid · selling/);
  assert.strictEqual(medium.$('#today').hidden, true);
  assert.match(large.$('#today').textContent, /Bought 39\.1 kWh.*Sold 2\.2 kWh.*Solar 0\.0 kWh/);
  assert.match(none.$('#message').textContent, /Add the HousePulse Live widget/);
});

/* ---------------- Base load ---------------- */

test('night figure: the lowest quarter-hour average, only after the night, and kept over a restart', () => {
  const night = new BaseLoad();
  const at = (hour, minute) => ({ date: '2026-06-15', hour, minute });
  night.add(50, at(0, 30)); // before the night
  for (let m = 0; m < 120; m++) night.add(m >= 30 && m < 45 ? 200 : 900, at(1 + Math.floor(m / 60), m % 60));
  night.add(0, at(3, 0)); // one reading alone is no quarter hour
  assert.strictEqual(night.figure(at(3, 30)), null, 'the night is not over');
  assert.strictEqual(night.figure(at(5, 0)), 200);
  assert.strictEqual(new BaseLoad({ data: JSON.parse(JSON.stringify(night.toJSON())) }).figure(at(5, 0)), 200);
  assert.strictEqual(night.figure({ date: '2026-06-16', hour: 6 }), null);

  const short = new BaseLoad();
  for (let m = 0; m < 60; m++) short.add(300, at(1, m));
  assert.strictEqual(short.figure(at(5, 0)), null, 'one hour is too little of the night');
});

test('base load: counted from the home\'s consumption over a night into the day\'s row', async () => {
  const { app, devices } = await setUpHome();
  // To 00:00 in Stockholm on the 16th, then minute by minute to 05:10.
  mock.timers.tick(Date.parse('2026-06-15T22:00:00Z') - Date.now());
  for (let m = 1; m <= 310; m++) {
    devices.grid.report('measure_power', m > 150 && m <= 180 ? 300 : 800, new Date());
    devices.sun.report('measure_power', 0, new Date());
    devices.bat.report('measure_power', 0, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  await flush();
  const view = app.getBaseLoadView();
  assert.deepStrictEqual(view.nights, [{ date: '2026-06-16', watts: 300 }]);
  assert.strictEqual(view.today, '2026-06-16');
});

test('base load widget: last night against the week before, a trend, and an empty state', async () => {
  const nights = Array.from({ length: 10 }, (_, i) => ({ date: `2026-06-${String(6 + i).padStart(2, '0')}`, watts: i === 9 ? 240 : 300 }));
  const w = loadWidget('base_load', () => ({
    starting: false, configured: true, today: '2026-06-15', nights,
  }));
  const empty = loadWidget('base_load', () => ({
    starting: false, configured: true, today: '2026-06-15', nights: [],
  }));
  await wait(20);
  assert.deepStrictEqual(w.calls, ['/baseload']);
  assert.match(w.$('#figures').textContent, /Last night240 W.*Week before300 W.*Change−20 %/);
  assert.ok(w.$('.nights') && w.$('.trend'));
  assert.match(w.$('#yearly').textContent, /2\.6 MWh a year.*291 W/);
  assert.match(empty.$('#message').textContent, /No night counted yet/);
});

test('the small widgets keep the followed devices, without taking over from a HousePulse Live widget', () => {
  const DAY = 24 * 60 * MIN;
  const raw = {
    grid: ['grid'], solar: [], battery: [], ev: [], invert: {},
  };
  const setup = new HomeSetup();
  setup.offer(raw, 'w1', NOON);
  setup.use(NOON + 80 * DAY);
  setup.expire(NOON + 100 * DAY);
  assert.ok(setup.config, 'used 20 days ago');
  const restored = new HomeSetup({ data: JSON.parse(JSON.stringify(setup.toJSON())), now: NOON + 100 * DAY });
  restored.expire(NOON + 100 * DAY);
  assert.ok(restored.config);
  // Another widget with another grid meter still takes over after a quiet day.
  setup.offer({ ...raw, grid: ['other'] }, 'w2', NOON + 100 * DAY);
  assert.deepStrictEqual(setup.config.grid, ['other']);
  restored.expire(NOON + 200 * DAY);
  assert.strictEqual(restored.config, null);
});

test('base load: other devices measuring the home start the night over', async () => {
  const { app } = await setUpHome();
  app.baseLoad.add(300, { date: '2026-06-15', hour: 1, minute: 0 });
  await app.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid', 'sun'],
    split: {
      grid: ['grid'], solar: ['sun'], battery: [], ev: [], invert: {},
    },
  });
  await flush();
  assert.strictEqual(app.baseLoad.toJSON(), null);
});

test('a widget whose call fails tries again soon', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'base_load', 'public', 'index.html'), 'utf8');
  assert.match(html, /showMessage\(t\.error\);\s+if \(!retryTimer\) retryTimer = setTimeout/);
  let calls = 0;
  const quick = html.replace('const STARTING_RETRY_MS = 5 * 1000;', 'const STARTING_RETRY_MS = 5;')
    .replace(/<link rel="stylesheet"[^>]*>/, '');
  const dom = new JSDOM(quick, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://homey.local/widget/' });
  open.push(dom);
  dom.window.console.error = () => {};
  dom.window.onHomeyReady({
    getSettings: () => ({}),
    ready() {},
    setHeight() {},
    i18n: { getLanguage: () => 'en' },
    api: async () => {
      calls++;
      if (calls === 1) throw new Error('not yet');
      return {
        starting: false, configured: true, today: '2026-06-15', nights: [],
      };
    },
  });
  await wait(60);
  assert.strictEqual(calls, 2);
  assert.match(dom.window.document.querySelector('#message').textContent, /No night counted yet/);
});

/* ---------------- Phase curve (24 hours) ---------------- */

test('phase curve: each phase\'s current over 24 hours in quarter hours, kept over a restart, cleared with the meter', async () => {
  const { app, report } = await setUp();
  for (let i = 0; i < 20; i++) await report({ 'measure_current.phase1': 4.4, 'measure_current.phase2': i < 10 ? 12 : 2, 'measure_current.phase3': 0 });
  const view = app.getPhaseView();
  assert.strictEqual(view.bucketMs, 15 * MIN);
  const l1 = view.phases.find((p) => p.phase === 'L1').curve;
  assert.strictEqual(l1.length, 96);
  assert.strictEqual(l1.filter((v) => v !== null).length >= 1, true);
  assert.strictEqual(l1.find((v) => v !== null), 4.4, 'amperes with a decimal, not tenths');
  const l2 = view.phases.find((p) => p.phase === 'L2').curve.filter((v) => v !== null);
  assert.ok(l2.every((v) => v >= 2 && v <= 12));
  // What is saved comes back after a restart; a gap is unknown, not zero.
  const saved = JSON.parse(JSON.stringify(app.phaseHistory.toJSON()));
  assert.ok(Object.keys(saved).includes('L1'));
  const PowerHistory = require('../lib/PowerHistory');
  const restored = new PowerHistory({ data: saved });
  assert.strictEqual(restored.curve('L1', Date.now()).filter((v) => v !== null).length, l1.filter((v) => v !== null).length);
  assert.strictEqual(restored.curve('L1', Date.now() + 3 * 60 * 60 * 1000)[95], null);
  app.phaseHistory.clear();
  assert.deepStrictEqual(app.phaseHistory.toJSON(), {});
});

test('phase curve: a phase that stops reporting is unknown from then on', async () => {
  const { app, report } = await setUp();
  await report({ 'measure_current.phase1': 5 });
  await report({ 'measure_current.phase1': 5 });
  mock.timers.tick(30 * MIN); // nothing reports: the value is no longer "now" after 10 minutes
  for (let i = 0; i < 30; i++) { mock.timers.tick(MIN); app.onTick(); }
  assert.strictEqual(app.phaseHistory.held.has('L1'), false);
});

test('phase widget: tapping a phase shows its curve with the highest value, a gap stays a gap, tapping again closes it', async () => {
  const curve = Array.from({ length: 96 }, (_, i) => (i < 40 ? null : (i === 60 ? 12.5 : 4)));
  const w = loadWidget('phase_current', () => ({
    starting: false,
    configured: true,
    fuse: 20,
    timeZone: 'Europe/Stockholm',
    bucketMs: 15 * MIN,
    end: NOON,
    phases: [
      {
        phase: 'L1', amps: 2.6, max: 9.8, maxAt: NOON, curve,
      },
      {
        phase: 'L2', amps: 1, max: 2, maxAt: NOON, curve: Array(96).fill(null),
      },
    ],
  }));
  await wait(20);
  assert.strictEqual(w.all('.curve').length, 0);
  assert.match(w.$('#note').textContent, /Tap a phase for its 24-hour curve/);
  w.all('.phase__tap')[0].click();
  assert.strictEqual(w.all('.curve').length, 1);
  assert.match(w.$('.curve__title').textContent, /Last 24 hours · Highest: 12\.5 A at /);
  assert.strictEqual(w.all('.curve__line').length, 1);
  assert.strictEqual((w.$('.curve__line').getAttribute('d').match(/M/g) || []).length, 1, 'one run of values');
  assert.ok(w.$('.curve__limit'), 'the red line');
  assert.strictEqual(w.$('.phase__tap').getAttribute('aria-expanded'), 'true');
  // Another phase without a curve says so; the first one closes.
  w.all('.phase__tap')[1].click();
  assert.strictEqual(w.all('.curve').length, 1);
  assert.match(w.$('.curve').textContent, /No curve yet/);
  w.all('.phase__tap')[1].click();
  assert.strictEqual(w.all('.curve').length, 0);
});

test('phase widget: the keyboard focus stays on the phase over a redraw and when a curve opens', async () => {
  const curve = Array.from({ length: 96 }, () => 3);
  const w = loadWidget('phase_current', () => ({
    starting: false,
    configured: true,
    fuse: 20,
    timeZone: 'Europe/Stockholm',
    bucketMs: 15 * MIN,
    end: NOON,
    phases: [
      {
        phase: 'L1', amps: 2, max: 3, maxAt: NOON, curve,
      },
      {
        phase: 'L2', amps: 2, max: 3, maxAt: NOON, curve,
      },
    ],
  }));
  await wait(20);
  const tapOf = (phase) => w.all('.phase__tap').find((tap) => tap.dataset.phase === phase);
  tapOf('L2').focus();
  const view = w.$('body').ownerDocument.defaultView;
  tapOf('L2').dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(20);
  assert.strictEqual(w.all('.curve').length, 1, 'Enter opens the curve');
  assert.strictEqual(w.$('body').ownerDocument.activeElement.dataset.phase, 'L2', 'and the focus is still on the phase');
});

test('phase view: meters with the same phase name give the highest, like the curve and today\'s highest', () => {
  const view = require('../lib/app/widgetData').getPhaseView.call({
    metrics: { count() {} },
    isStarting: false,
    homeSetup: { config: {}, use() {}, mainFuse: () => 20 },
    phases: {
      get: () => ({ phases: [{ phase: 'L1', amps: 2 }, { phase: 'L1', amps: 12 }] }),
      dayPeaks: () => ({}),
    },
    phaseHistory: { series: new Map(), curve: () => Array(96).fill(null) },
    homey: { clock: { getTimezone: () => 'Europe/Stockholm' } },
  }, NOON);
  assert.strictEqual(view.phases.find((p) => p.phase === 'L1').amps, 12);
});

/* ---------------- Day curve ---------------- */

test('day curve: quarter-hour averages, too few readings stay empty, a new day starts over, and a restart keeps it', () => {
  const curve = new DayCurve();
  const at = (hour, minute) => ({ date: '2026-06-15', hour, minute });
  assert.deepStrictEqual(curve.curves('2026-06-15'), {
    grid: null, solar: null, home: null, battery: null, ev: null, gridRewards: null,
  });
  for (let m = 0; m < 15; m++) curve.add({ grid: m < 10 ? 100 : 300, solar: null, home: 500 }, at(1, m));
  curve.add({ grid: 5000, solar: null, home: 5000 }, at(1, 15)); // one reading alone is no quarter hour
  const day = curve.curves('2026-06-15');
  assert.strictEqual(day.grid[4], 167);
  assert.strictEqual(day.grid[5], null);
  assert.strictEqual(day.home[4], 500);
  assert.strictEqual(day.solar, null, 'a figure that was never known has no curve');
  assert.strictEqual(day.grid.length, DayCurve.SLOTS);
  assert.strictEqual(curve.curves('2026-06-16').grid, null, 'another day has none');

  const restored = new DayCurve({ data: JSON.parse(JSON.stringify(curve.toJSON())) });
  assert.deepStrictEqual(restored.curves('2026-06-15'), day);
  assert.strictEqual(new DayCurve({ data: { date: 'x', series: { grid: [[999, 1, 1], 'bad'] } } }).curves('x').grid, null);

  curve.add({ grid: 1, solar: 1, home: 1 }, { date: '2026-06-16', hour: 0, minute: 0 });
  assert.strictEqual(curve.curves('2026-06-15').grid, null, 'the new day replaced the old');
  curve.reset();
  assert.strictEqual(curve.toJSON(), null);
});

test('day curve: counted each minute from grid, solar and home, shown with the quarter hour going on', async () => {
  const { app, devices } = await setUpHome();
  // To 10:00 in Stockholm on the 16th (08:00 UTC), then an hour.
  mock.timers.tick(Date.parse('2026-06-16T07:59:00Z') - Date.now());
  for (let m = 0; m < 60; m++) {
    devices.grid.report('measure_power', -500, new Date());
    devices.sun.report('measure_power', 3000, new Date());
    devices.bat.report('measure_power', 1000, new Date());
    mock.timers.tick(MIN);
    app.onTick();
  }
  await flush();
  const view = app.getDayCurveView();
  assert.strictEqual(view.starting, false);
  assert.strictEqual(view.hasSolar, true);
  assert.strictEqual(view.date, '2026-06-16');
  assert.strictEqual(view.slotMinutes, 15);
  assert.strictEqual(view.nextSlotAt, Date.parse('2026-06-16T09:00:00Z'), 'the quarter hour ends at 11:00');
  assert.strictEqual(view.nowSlot, 43, '10:59 is in the 44th quarter hour');
  const slot = 4 * 10 + 2; // 10:30
  assert.deepStrictEqual([view.curves.grid[slot], view.curves.solar[slot], view.curves.home[slot]], [-500, 3000, 1500]);
  assert.strictEqual(view.curves.grid[0], null);
  assert.ok(view.today && 'bought' in view.today);
  assert.strictEqual(view.hasBattery, true);
  assert.strictEqual(view.hasEv, false);
  assert.strictEqual(view.curves.battery[slot], 1000, 'positive is charging');
  assert.strictEqual(view.curves.ev, null);
  assert.ok(app.homeState().dayCurve, 'saved with the rest');
});

test('day curve: not counted while the app starts, and started over when other devices are followed', async () => {
  const { app } = await setUpHome();
  const ready = app.startup.state;
  app.startup.state = 'starting';
  app.tickDayCurve(Date.now());
  assert.strictEqual(app.dayCurve.toJSON(), null);
  assert.deepStrictEqual(app.getDayCurveView(), { starting: true, serverTime: Date.now() });
  app.startup.state = ready;

  app.dayCurve.add({ grid: 1, solar: 1, home: 1 }, { date: '2026-06-15', hour: 1, minute: 0 });
  await app.subscribeWidget({
    instanceId: 'w1',
    sourceIds: ['grid', 'sun'],
    split: {
      grid: ['grid'], solar: ['sun'], battery: [], ev: [], invert: {},
    },
  });
  await flush();
  assert.strictEqual(app.dayCurve.toJSON(), null);
});

test('day curve widget: legend, a tap shows the quarter hour, a gap stays a gap, and an empty state', async () => {
  const slots = DayCurve.SLOTS;
  const filled = (value) => Array.from({ length: slots }, (_, i) => (i >= 40 && i < 50 && i !== 45 ? value : null));
  const view = (curves, extra = {}) => () => ({
    starting: false, configured: true, hasSolar: true, date: '2026-06-15', slotMinutes: 15, nowSlot: 50, curves, today: { bought: 8.1, sold: 2.2, solar: 12.3 }, ...extra,
  });
  const w = loadWidget('day_curve', view({ grid: filled(-500), solar: filled(3000), home: filled(1500) }));
  const empty = loadWidget('day_curve', view({ grid: null, solar: null, home: null }));
  const none = loadWidget('day_curve', () => ({ starting: false, configured: false }));
  await wait(20);
  assert.deepStrictEqual(w.calls, ['/daycurve']);
  assert.match(w.$('#legend').textContent, /Solar.*Home.*Grid/);
  assert.strictEqual(w.all('.line--grid').length, 2, 'a hole in the middle makes two lines');
  assert.ok(w.$('.now-line'));
  assert.match(w.$('#readout').textContent, /Tap the chart/);
  assert.match(w.$('#totals').textContent, /Today.*Bought 8\.1 kWh.*Sold 2\.2 kWh.*Solar 12\.3 kWh/);
  assert.match(empty.$('#message').textContent, /No curve yet today/);
  assert.match(none.$('#message').textContent, /HousePulse Live widget/);
  assert.strictEqual(w.$('#legend').textContent.includes('Solar'), true);

  // Taps: a tap shows the quarter hour, the same tap again closes it, and a drag is not undone by its click.
  const rect = { left: 0, width: 300, top: 0, height: 130, right: 300, bottom: 130 };
  w.$('#chart').getBoundingClientRect = () => rect;
  const win = w.$('#chart').ownerDocument.defaultView;
  const fire = (type, x, extra = {}) => w.$('#chart').dispatchEvent(new win.MouseEvent(type, { clientX: x, bubbles: true, ...extra }));
  const x42 = 24 + (42.5 / 96) * (300 - 28);
  fire('pointerdown', x42);
  fire('click', x42);
  assert.match(w.$('#readout').textContent, /10:30–10:45.*Solar 3\.0 kW.*Home 1\.5 kW.*Grid 500 W \(selling\)/);
  fire('pointerdown', x42);
  fire('click', x42);
  assert.match(w.$('#readout').textContent, /Tap the chart/, 'the same place again closes it');
  fire('pointerdown', x42);
  fire('pointermove', x42 + 12, { buttons: 1 });
  fire('click', x42 + 12);
  assert.match(w.$('#readout').textContent, /11:30–11:45/, 'a drag keeps the values');
  assert.doesNotMatch(w.$('#readout').textContent, /Tap the chart/);

  // The battery and the EV charger have a line only when asked for.
  const more = loadWidget('day_curve', view({
    grid: filled(-500), solar: filled(3000), home: filled(1500), battery: filled(-800), ev: filled(4000),
  }, { hasBattery: true, hasEv: true }));
  await wait(20);
  assert.strictEqual(more.all('.line--battery').length, 0);
  assert.match(more.$('#note').textContent, /Tap Battery or EV charger/);
  const toggle = more.$('.legend__battery');
  assert.strictEqual(toggle.getAttribute('aria-pressed'), 'false');
  toggle.click();
  assert.ok(more.all('.line--battery').length > 0);
  assert.strictEqual(more.$('.legend__battery').getAttribute('aria-pressed'), 'true');
  assert.strictEqual(more.all('.line--ev').length, 0, 'the other is still off');
  more.$('.legend__battery').click();
  assert.strictEqual(more.all('.line--battery').length, 0, 'tapped again: off');

  const noSun = loadWidget('day_curve', view({ grid: filled(-500), solar: null, home: filled(1500) }, { hasSolar: false }));
  await wait(20);
  assert.doesNotMatch(noSun.$('#legend').textContent, /Solar/);
  assert.doesNotMatch(noSun.$('#totals').textContent, /Solar/);
});

test('minute readings: one device without a value stops the home figure, not grid and solar', async () => {
  const { app, devices } = await setUpHome();
  devices.grid.report('measure_power', 400, new Date());
  devices.sun.report('measure_power', 1000, new Date());
  devices.bat.report('measure_power', 0, new Date());
  assert.deepStrictEqual(app.minuteReadings(), { grid: 400, solar: 1000, home: 1400, battery: 0, ev: null });
  devices.bat.setAvailable(false);
  await flush();
  assert.deepStrictEqual(app.minuteReadings(), { grid: 400, solar: 1000, home: null, battery: null, ev: null });
});

test('minute readings: without a grid value, solar and battery are still read', async () => {
  const { app, devices } = await setUpHome();
  devices.sun.report('measure_power', 1000, new Date());
  devices.bat.report('measure_power', 200, new Date());
  devices.grid.setAvailable(false);
  await flush();
  assert.deepStrictEqual(app.minuteReadings(), { grid: null, solar: 1000, home: null, battery: 200, ev: null });
  const compact = app.getCompactView();
  assert.deepStrictEqual([compact.grid, compact.solar, compact.home], [null, 1000, null]);
});

/* ---------------- Records ---------------- */

test('records: the best complete days, kept when the day is gone, and nothing from a day with missing values', () => {
  const records = new Records();
  const row = (extra) => ({
    complete: 1, solar: 10, selfSufficiency: 0.5, offGridMinutes: 100, gapMinutes: 0, ...extra,
  });
  const days = new Map([
    ['2026-06-09', row({ solar: 99, selfSufficiency: 1 })], // the oldest day: what came before it is not known
    ['2026-06-10', row({ solar: 30, selfSufficiency: 0.7 })],
    ['2026-06-11', row({ solar: 42, selfSufficiency: 0.95, offGridMinutes: 600, gapMinutes: 90 })], // too much missing
    ['2026-06-12', row({ solar: 35, selfSufficiency: 0.9, offGridMinutes: 400 })],
    ['2026-06-13', row({ solar: 35, complete: 0 })], // not followed from start to end
    ['2026-06-14', row({ solar: 77 })], // the day before did not end with the app running: its start is missing
    ['2026-06-15', row({ solar: 50 })], // today: not finished
  ]);
  assert.strictEqual(records.fold(days, '2026-06-15'), true);
  assert.deepStrictEqual(records.toJSON(), {
    since: '2026-06-10',
    best: {
      solar: { date: '2026-06-12', value: 35 },
      self: { date: '2026-06-12', value: 0.9 },
      noBuy: { date: '2026-06-12', value: 400 },
    },
  });
  assert.strictEqual(records.fold(days, '2026-06-15'), false, 'going through the days again changes nothing');
  // The same value on a later day does not take the record.
  records.consider('2026-06-20', row({ solar: 35 }));
  assert.strictEqual(records.best.solar.date, '2026-06-12');
  // The day is gone from the history, the record stays, and it comes back after a restart.
  const restored = new Records({ data: JSON.parse(JSON.stringify(records.toJSON())) });
  restored.fold(new Map(), '2026-07-01');
  assert.deepStrictEqual(restored.toJSON(), records.toJSON());
  assert.strictEqual(new Records({ data: { since: 'x', best: { solar: { date: 'x', value: -3 } } } }).toJSON(), null);
  // Without its first day, saved records stand from their own dates.
  assert.strictEqual(new Records({ data: { best: { solar: { date: '2026-06-12', value: 35 } } } }).toJSON().since, '2026-06-12');
  assert.strictEqual(new Records({ data: { best: { solar: { date: '2026-13-45', value: 35 } } } }).toJSON(), null);
});

test('records: the app counts the stored days and the widget shows them', async () => {
  const { app } = await setUpHome();
  app.history.record('2026-06-13', {
    solar: 38.4, selfSufficiency: 0.88, offGridMinutes: 1100, bought: 1, complete: 1,
  });
  app.history.record('2026-06-14', {
    solar: 12, selfSufficiency: 0.4, offGridMinutes: 100, bought: 5, complete: 1,
  });
  app.history.record('2026-06-12', {
    solar: 5, selfSufficiency: 0.2, offGridMinutes: 50, bought: 9, complete: 1,
  });
  const view = app.getRecordsView();
  assert.strictEqual(view.since, '2026-06-13', '12 June is the oldest: its start is not known');
  assert.deepStrictEqual([view.solar, view.self, view.noBuy], [
    { value: 38.4, date: '2026-06-13' }, { value: 0.88, date: '2026-06-13' }, { value: 1100, date: '2026-06-13' },
  ]);
  assert.ok(app.homeState().records, 'saved with the rest');

  const w = loadWidget('records', () => view);
  const empty = loadWidget('records', () => ({
    starting: false, configured: true, since: null, solar: null, self: null, noBuy: null,
  }));
  await wait(20);
  assert.deepStrictEqual(w.calls, ['/records']);
  assert.match(w.$('.record--solar').textContent, /Most solar in a day.*38\.4 kWh/);
  assert.match(w.$('.record--self').textContent, /88 %/);
  assert.match(w.$('.record--noBuy').textContent, /Most time without buying.*18 h 20 min/);
  assert.match(w.$('#note').textContent, /Counted from.*2026/);
  assert.match(empty.$('#message').textContent, /No record yet/);
});

test('without a language from Homey the small widgets go by the browser', async () => {
  for (const widget of ['base_load', 'compact_flow', 'day_curve', 'phase_current', 'records']) {
    const html = fs.readFileSync(path.join(ROOT, widget, 'public', 'index.html'), 'utf8');
    const dom = new JSDOM(html.replace(/<link rel="stylesheet"[^>]*>/, ''), { runScripts: 'dangerously', url: 'https://homey.local/widget/' });
    open.push(dom);
    Object.defineProperty(dom.window.navigator, 'language', { value: 'nb-NO' });
    assert.strictEqual(dom.window.pickLanguage({}), 'no', widget);
    assert.strictEqual(dom.window.pickLanguage({ i18n: { getLanguage: () => 'sv' } }), 'sv', widget);
  }
});
