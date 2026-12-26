'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const DayHistory = require('../lib/DayHistory');

const PUBLIC = path.join(__dirname, '..', 'widgets', 'energy_history', 'public');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const open = [];
afterEach(() => { for (const dom of open.splice(0)) dom.window.close(); });

function loadWidget({
  result, settings = {}, language = 'sv', failQuery = false, onCall = () => {},
}) {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace(/<link rel="stylesheet"[^>]*>/, '');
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
      calls.push(apiPath);
      onCall(apiPath);
      if (failQuery && apiPath.includes('?')) throw new Error(failQuery === 'timeout' ? 'Timed out after 60 ms' : '404');
      return result();
    },
  });
  const doc = dom.window.document;
  return {
    doc, calls, all: (selector) => [...doc.querySelectorAll(selector)], $: (selector) => doc.querySelector(selector),
  };
}

function response({ configured = true, filled = true } = {}) {
  const history = new DayHistory();
  if (filled) {
    history.record('2026-06-14', {
      bought: 4.5, sold: 12, solar: 22, selfSufficiency: 0.81, maxVolts: 251,
    });
    history.record('2026-06-15', {
      bought: 1.25, sold: 3, solar: 9, selfSufficiency: 0.9,
    });
  }
  return {
    starting: false,
    configured,
    days: history.list(30, '2026-06-15'),
    peaks: configured ? { average: 0.8, forecast: 2.4, top: [{ date: '2026-06-03', kw: 6.2, start: Date.parse('2026-06-03T15:00:00Z') }] } : null,
    voltage: configured ? { current: 236, max: 249, maxAt: Date.parse('2026-06-15T11:00:00Z') } : null,
    timeZone: 'Europe/Stockholm',
    serverTime: Date.now(),
  };
}

test('bars per day, today\'s figures, and another day when tapped', async () => {
  const w = loadWidget({ result: () => response() });
  await wait(50);
  assert.deepStrictEqual(w.calls, ['/history?days=7'], 'only the days it shows are asked for');
  assert.strictEqual(w.all('[data-chart="energy"] .bar').length, 6);
  assert.strictEqual(w.all('[data-chart="share"] .bar').length, 2);
  assert.strictEqual(w.all('[data-chart="share"] .legend__item').length, 1, 'no car series without a car');
  assert.match(w.$('#readout').textContent, /Idag.*Köpt 1,3 kWh.*Självförsörjning 90\s?%/);

  w.all('[data-chart="energy"] .hit')[5].dispatchEvent(new w.doc.defaultView.MouseEvent('click'));
  assert.match(w.$('#readout').textContent, /Köpt 4,5 kWh.*Högsta spänning 251 V/);

  w.$('#table-toggle').click();
  assert.strictEqual(w.all('#table tr').length, 8);
});

test('today tapped: after midnight the widget shows the new day, not the tapped date', async () => {
  let answer = response();
  const w = loadWidget({ result: () => answer });
  await wait(50);
  w.all('[data-chart="energy"] .hit')[6].dispatchEvent(new w.doc.defaultView.MouseEvent('click'));

  const history = new DayHistory();
  history.record('2026-06-16', { bought: 7.5 });
  answer = { ...response(), days: history.list(30, '2026-06-16') };
  w.doc.dispatchEvent(new w.doc.defaultView.Event('visibilitychange'));
  await wait(50);
  assert.match(w.$('#readout').textContent, /Idag.*Köpt 7,5 kWh/);
});

test('peaks and voltage can be turned off; 30 days shows 30', async () => {
  const shown = loadWidget({ result: () => response() });
  const hidden = loadWidget({ result: () => response(), settings: { show_peaks: false, days: '30' } });
  await wait(60);
  assert.match(shown.$('#peaks').textContent, /prognos 2,4 kW.*6,2 kW.*högst i dag 249 V kl\. 13:00/s);
  assert.strictEqual(hidden.$('#peaks').hidden, true);
  assert.strictEqual(hidden.all('[data-chart="energy"] .hit').length, 30);
  assert.strictEqual(shown.all('[data-chart="energy"] .hit').length, 7);
});

test('without followed devices it says what to do', async () => {
  const w = loadWidget({ result: () => response({ configured: false, filled: false }), language: 'en' });
  await wait(50);
  assert.strictEqual(w.$('#content').hidden, true);
  assert.match(w.$('#message').textContent, /Add the HousePulse Live widget/);
});

test('battery health: efficiency and cycles, why one is missing, and it can be turned off', async () => {
  const period = {
    days: 7, charged: 70, discharged: 63, efficiency: 0.914, cycles: 3, missing: null,
  };
  const withBattery = (battery) => () => ({ ...response(), battery });
  const shown = loadWidget({ result: withBattery({ week: period, month: { ...period, days: 30, efficiency: null, cycles: null, missing: 'capacity' } }) });
  const waiting = loadWidget({ result: withBattery({ week: null, month: null }) });
  const hidden = loadWidget({ result: withBattery({ week: period, month: null }), settings: { show_battery: false } });
  await wait(60);
  assert.match(shown.$('#battery').textContent, /Senaste 7 dagarna verkningsgrad 91\s?% · 3,0 hela cykler.*Senaste 30 dagarna verkningsgraden kräver batteriets kapacitet/s);
  assert.match(waiting.$('#battery').textContent, /efter 7 hela dagar/);
  assert.strictEqual(hidden.$('#battery').hidden, true);
});

test('the latest charges are listed with time, energy and solar share', async () => {
  const charge = (hour, kwh, solarShare) => ({
    startedAt: Date.parse(`2026-06-15T${hour}:00:00Z`), endedAt: Date.parse(`2026-06-15T${hour}:45:00Z`), kwh, solarShare,
  });
  const charges = [charge('10', 12.5, 0.74), charge('08', 3, null)];
  const w = loadWidget({ result: () => ({ ...response(), charges }) });
  const none = loadWidget({ result: () => response() });
  await wait(60);
  assert.match(w.$('#charges').textContent, /Senaste laddningarna.*15 juni.*12:00 – 12:45.*12,5 kWh · 74\s?% sol.*3,0 kWh/s);
  assert.strictEqual(none.$('#charges').hidden, true);
});

test('today\'s peaks with their times, and a mark on days with missing values', async () => {
  const result = response();
  result.days.at(-1).gapMinutes = 80;
  result.days.at(-2).gapMinutes = 5;
  result.dayPeaks = { solar: { watts: 6200, at: Date.parse('2026-06-15T11:30:00Z') }, use: null, import: null };
  const w = loadWidget({ result: () => result });
  await wait(50);
  assert.match(w.$('#day-peaks').textContent, /Dagens toppar.*Sol 6,2 kW kl\. 13:30/s);
  assert.strictEqual(w.all('[data-chart="energy"] .gap-mark').length, 1, 'only the long gap is marked');
  assert.match(w.$('#readout').textContent, /Värden saknas i 1 h 20 min/);
  w.$('#table-toggle').click();
  assert.match(w.$('#table').textContent, /Värden saknas.*1 h 20 min/s);
});

test('hours without the grid show as a time, and not at all when no day has them', async () => {
  const history = new DayHistory();
  history.record('2026-06-15', { bought: 1, sold: 3, solar: 9, offGridMinutes: 95 });
  const result = () => ({ ...response(), days: history.list(30, '2026-06-15') });
  const w = loadWidget({ result });
  await wait(50);
  assert.match(w.$('#readout').textContent, /Utan nät 1 h 35 min/);
  const without = loadWidget({ result: () => response() });
  await wait(50);
  assert.doesNotMatch(without.$('#readout').textContent, /Utan nät/);
});

test('the battery\'s lowest level and its time below the reserve level', async () => {
  const history = new DayHistory();
  history.record('2026-06-15', { bought: 1, batteryCharged: 4, batteryMinSoc: 12, batteryLowMinutes: 50 });
  const w = loadWidget({ result: () => ({ ...response(), days: history.list(30, '2026-06-15') }) });
  await wait(50);
  assert.match(w.$('#readout').textContent, /Lägsta batterinivå 12\s?%.*Batteri under reserv 50 min/);
});

test('the minute refresh does not draw again when nothing changed, and does when it did', async () => {
  let answer = response();
  const w = loadWidget({ result: () => ({ ...answer, serverTime: Date.now() }) });
  await wait(50);
  const bar = w.$('[data-chart="energy"] .bar');
  bar.setAttribute('data-marker', 'kept');

  w.doc.dispatchEvent(new w.doc.defaultView.Event('visibilitychange')); // asks again, same figures
  await wait(50);
  assert.strictEqual(w.calls.length, 2, 'it did ask');
  assert.strictEqual(w.$('[data-chart="energy"] .bar').getAttribute('data-marker'), 'kept', 'but the drawing was left alone');

  const changed = response();
  changed.days[changed.days.length - 1].bought = 7;
  answer = changed;
  w.doc.dispatchEvent(new w.doc.defaultView.Event('visibilitychange'));
  await wait(50);
  assert.strictEqual(w.$('[data-chart="energy"] .bar').getAttribute('data-marker'), null, 'new figures are drawn');
});

test('a day can be picked with the keyboard, and the focus stays on it', async () => {
  const w = loadWidget({ result: () => response() });
  await wait(50);
  const hits = w.all('[data-chart="energy"] .hit');
  assert.strictEqual(hits[0].getAttribute('tabindex'), '0');
  assert.strictEqual(hits[0].getAttribute('role'), 'button');
  assert.ok(hits[0].getAttribute('aria-label').length > 5, 'it says what the day holds');

  hits[5].dispatchEvent(new w.doc.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.match(w.$('#readout').textContent, /Köpt 4,5 kWh/, 'Enter picks the day');
  assert.strictEqual(w.doc.activeElement.getAttribute('data-date'), '2026-06-14', 'and the focus is on that day again');
});

test('if asking for the days does not work, the widget asks for all of them as before', async () => {
  const paths = [];
  const w = loadWidget({
    result: () => response(),
    failQuery: true,
    onCall: (apiPath) => paths.push(apiPath),
  });
  await wait(80);
  assert.deepStrictEqual(paths, ['/history?days=7', '/history'], 'first the query, then without it');
  assert.ok(w.all('[data-chart="energy"] .bar').length > 0, 'and it shows the days');
});

test('a timeout does not turn the days query off: it is tried again next time', async () => {
  const paths = [];
  const w = loadWidget({ result: () => response(), failQuery: 'timeout', onCall: (apiPath) => paths.push(apiPath) });
  await wait(60);
  w.doc.dispatchEvent(new w.doc.defaultView.Event('visibilitychange')); // load again
  await wait(60);
  assert.deepStrictEqual(paths, ['/history?days=7', '/history?days=7'], 'the query again, not the plain call');
});

test('where the solar went: split for the picked day and for the days shown', async () => {
  const history = new DayHistory();
  history.record('2026-06-14', {
    solar: 20, sold: 7, batterySold: 2, batteryCharged: 6, batteryFromGrid: 1, ev: 8, evSolarShare: 0.5,
  });
  history.record('2026-06-15', {
    solar: 10, sold: 30, batteryCharged: 0, batterySold: 0, ev: 0,
  });
  const answer = () => ({ ...response(), days: history.list(7, '2026-06-15') });
  const w = loadWidget({ result: answer, language: 'en' });
  await wait(50);
  const bars = () => w.all('#solar-use .use').map((use) => use.textContent);
  assert.strictEqual(bars().length, 2);
  // Parts that add up to more than the day's solar are scaled to it.
  assert.match(bars()[0], /Today.*Sold 10\.0 kWh · 100 %/);
  assert.doesNotMatch(bars()[0], /Used at home/);
  w.all('[data-chart="energy"] .hit')[5].dispatchEvent(new w.doc.defaultView.MouseEvent('click'));
  // Day 14: 5 to the battery (6 less 1 from the grid), 4 to the car, 5 sold (7 less 2), 6 at home.
  assert.match(bars()[0], /Used at home 6\.0 kWh · 30 %.*To the battery 5\.0 kWh · 25 %.*To the car 4\.0 kWh · 20 %.*Sold 5\.0 kWh · 25 %/);
  assert.match(bars()[1], /Last 2 days.*Sold 15\.0 kWh/);
});

test('where the solar went: not guessed when the battery or the car figures are unknown, and battery solar to the car counts once', async () => {
  const history = new DayHistory();
  // A battery with kWh meters only: what it charged and sold is not known.
  history.record('2026-06-14', {
    solar: 10, sold: 30, batteryIn: 5, batteryOut: 20,
  });
  history.record('2026-06-15', {
    solar: 20, sold: 2, batteryCharged: 10, batteryFromGrid: 0, batterySold: 0, batteryToEv: 8, ev: 8, evSolarShare: 1,
  });
  const w = loadWidget({ result: () => ({ ...response(), days: history.list(7, '2026-06-15') }), language: 'en' });
  await wait(50);
  const bars = w.all('#solar-use .use').map((use) => use.textContent);
  assert.match(bars[0], /Used at home 8\.0 kWh · 40 %.*To the battery 10\.0 kWh · 50 %.*Sold 2\.0 kWh · 10 %/);
  assert.doesNotMatch(bars[0], /To the car/);
  assert.strictEqual(bars.length, 1, 'one day with figures: no period bar, the unknown day is not counted');
});

test('car charging report: shown when the app sends one, hidden without', async () => {
  const evReport = {
    week: { kwh: 40, solarKwh: 10, solarShare: 0.25 }, month: { kwh: 90, solarKwh: null, solarShare: null }, lastMonth: null,
  };
  const w = loadWidget({ result: () => ({ ...response(), evReport }), language: 'en' });
  const none = loadWidget({ result: () => response(), language: 'en' });
  await wait(50);
  assert.match(w.$('#car-report').textContent, /Car charging.*Last 7 days 40\.0 kWh · 10\.0 kWh from solar \(25 %\).*This month 90\.0 kWh/);
  assert.doesNotMatch(w.$('#car-report').textContent, /Last month/);
  assert.strictEqual(none.$('#car-report').hidden, true);
});

test('week against week: the figures and their change, hidden without', async () => {
  const weekCompare = {
    solar: { now: 84, before: 70 }, bought: null, sold: { now: 1, before: 0.2 }, selfSufficiency: { now: 0.7, before: 0.5 },
  };
  const w = loadWidget({ result: () => ({ ...response(), weekCompare }), language: 'en' });
  const none = loadWidget({ result: () => response(), language: 'en' });
  await wait(50);
  const text = w.$('#weeks').textContent;
  assert.match(text, /Solar 84\.0 kWh \+20 % from the week before/);
  assert.match(text, /Self-sufficient 70\s?% \+20 points from the week before/);
  assert.match(text, /Sold 1\.0 kWh(?! \+)/, 'no percent of almost nothing');
  assert.strictEqual(none.$('#weeks').hidden, true);
});
