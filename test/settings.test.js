'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Settings = require('../settings/settings');

const ROOT = path.join(__dirname, '..');
const LANGUAGES = require('./helpers/languages');
const locales = Object.fromEntries(LANGUAGES.map((lang) => [lang,
  JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${lang}.json`), 'utf8'))]));
const pageHtml = fs.readFileSync(path.join(ROOT, 'settings', 'index.html'), 'utf8');
const lookup = (obj, key) => key.split('.').reduce((o, part) => (o ? o[part] : undefined), obj);
const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * The real settings page in jsdom, without its scripts (/homey.js only exists on Homey):
 * settings.js is driven directly with the page's document, so markup and script must match.
 */
function fakePage() {
  const dom = new JSDOM(pageHtml.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'https://homey.local/settings/' });
  const doc = dom.window.document;
  doc.execCommand = () => false; // jsdom has no clipboard commands
  const els = new Proxy({}, { get: (_, id) => doc.getElementById(id) });
  const fire = (el, type) => el.dispatchEvent(new dom.window.Event(type));
  return { dom, doc, els, fire };
}

const NO_APPS = { apps: [], waitFor: [], startup: { state: 'ready', waitedFor: [], waitedMs: 0 } };

function fakeHomey({ lang = 'en', respond = (p) => ({ path: p }), apps = NO_APPS } = {}) {
  const calls = [];
  return {
    calls,
    readyCalled: false,
    __: (key) => lookup(locales[lang], key),
    ready() { this.readyCalled = true; },
    api(method, apiPath, body, callback) {
      calls.push({ method, path: apiPath, body });
      let result;
      if (apiPath === '/apps') result = apps;
      else if (apiPath === '/wait-for-apps') result = { waitFor: body.ids };
      else result = respond(apiPath);
      if (result instanceof Error) callback(result);
      else callback(null, result);
    },
  };
}

const fakeWindow = ({ search = '', dark = false, clipboard } = {}) => ({
  location: { search },
  matchMedia: () => ({ matches: dark, addEventListener() {} }),
  navigator: { clipboard },
});

/* ---------------- Translations ---------------- */

test('every text the settings page uses exists in all languages', () => {
  const keys = [...pageHtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  const scriptKeys = [...fs.readFileSync(path.join(ROOT, 'settings', 'settings.js'), 'utf8')
    .matchAll(/'(settings\.[a-zA-Z]+)'/g)].map((m) => m[1]);
  const all = [...new Set([...keys, ...scriptKeys])];
  assert.ok(all.length >= 8, `found only ${all.length} keys`);
  for (const lang of LANGUAGES) {
    for (const key of all) assert.ok(lookup(locales[lang], key), `${lang}: missing ${key}`);
  }
});

/* ---------------- The followed devices ---------------- */

test('every text built for the followed devices exists in all languages', () => {
  const keys = [
    ...['grid', 'solar', 'ev', 'battery', 'voltage', 'current'].flatMap((r) => [`setupRole_${r}`, `setupUse_${r}`]),
    ...['bought', 'sold', 'solar', 'ev', 'charged', 'discharged'].map((k) => `setupKwh_${k}`),
    ...['grid', 'solar', 'ev', 'battery', 'capacity', 'voltage', 'current']
      .flatMap((id) => [`setupCheck_${id}_ok`, `setupCheck_${id}_missing`]),
    'setupCheck_solarNight_missing',
  ];
  for (const lang of LANGUAGES) {
    for (const key of keys) assert.ok(lookup(locales[lang], `settings.${key}`), `${lang}: missing ${key}`);
  }
});

test('the followed devices are listed with their values, kWh source and a checklist', () => {
  const page = fakePage();
  const setup = {
    starting: false,
    configured: true,
    timeZone: 'Europe/Stockholm',
    checklist: [{ id: 'grid', ok: true }, { id: 'ev', ok: false }],
    roles: [{
      role: 'grid',
      sources: [{
        name: 'Elmätare', missing: false, available: true, power: 'measure_power', soc: null, lastAt: Date.parse('2026-06-15T10:00:00Z'),
        energy: [{ label: 'bought', meter: 'meter_power.imported' }, { label: 'sold', meter: null }],
      }],
    }],
    meters: [{ role: 'voltage', values: [{ name: 'Mätare', capability: 'measure_voltage.phase1', lastAt: null }] }],
  };
  Settings.init(fakeHomey({ lang: 'sv', respond: (p) => (p === '/setup' ? setup : {}) }), page.doc, fakeWindow());
  const text = page.els['setup-devices'].textContent;
  assert.match(text, /Nät: Elmätare.*measure_power.*meter_power\.imported.*Nätspänning: Mätare.*measure_voltage\.phase1/s);
  assert.ok(text.includes(lookup(locales.sv, 'settings.setupFromPower')));
  assert.strictEqual(page.els['setup-checklist'].children.length, 2);
  assert.strictEqual(page.doc.querySelectorAll('.check--missing').length, 1);
});

test('without a followed setup, the page says how to get one', () => {
  const page = fakePage();
  Settings.init(fakeHomey({ respond: (p) => (p === '/setup' ? { starting: false, configured: false } : {}) }), page.doc, fakeWindow());
  assert.strictEqual(page.els['setup-result'].hidden, true);
  assert.strictEqual(page.els['setup-status'].textContent, lookup(locales.en, 'settings.setupNone'));
});

/* ---------------- Behaviour ---------------- */

test('init translates the page, loads an anonymized report and tells Homey it is ready', () => {
  const page = fakePage();
  const homey = fakeHomey({ lang: 'sv', respond: () => ({ app: { id: 'x' }, anonymized: true }) });
  Settings.init(homey, page.doc, fakeWindow());

  assert.strictEqual(page.doc.querySelector('[data-i18n="settings.title"]').textContent, 'Diagnostik');
  assert.deepStrictEqual(homey.calls.map((c) => c.path), ['/apps', '/setup', '/events', '/diagnostics?anonymize=1']);
  assert.deepStrictEqual(JSON.parse(page.els.report.value), { app: { id: 'x' }, anonymized: true });
  assert.strictEqual(page.els.status.textContent, locales.sv.settings.ready);
  assert.strictEqual(homey.readyCalled, true);
});

test('unticking "hide names" reloads the report with names', () => {
  const page = fakePage();
  const homey = fakeHomey();
  Settings.init(homey, page.doc, fakeWindow());
  page.els.anonymize.checked = false;
  page.fire(page.els.anonymize, 'change');
  assert.strictEqual(homey.calls.at(-1).path, '/diagnostics?anonymize=0');
  page.fire(page.els.refresh, 'click');
  assert.strictEqual(homey.calls.filter((c) => c.path.startsWith('/diagnostics')).length, 3);
});

test('an API error is shown instead of a report', () => {
  const page = fakePage();
  Settings.init(fakeHomey({ respond: () => new Error('App is not running') }), page.doc, fakeWindow());
  assert.strictEqual(page.els.status.textContent, `${locales.en.settings.error}: App is not running`);
  assert.strictEqual(page.els.report.value, '');
});

test('copy: clipboard API, then execCommand fallback, then "copy manually"', async () => {
  // 1. Clipboard API works
  let copied = null;
  let page = fakePage();
  Settings.init(fakeHomey(), page.doc, fakeWindow({ clipboard: { writeText: async (t) => { copied = t; } } }));
  page.fire(page.els.copy, 'click');
  await tick();
  assert.strictEqual(copied, page.els.report.value);
  assert.strictEqual(page.els.status.textContent, locales.en.settings.copied);

  // 2. Clipboard API refused → select the text and use execCommand
  page = fakePage();
  page.doc.execCommand = () => true;
  let selected = false;
  page.els.report.select = () => { selected = true; };
  Settings.init(fakeHomey(), page.doc, fakeWindow({ clipboard: { writeText: async () => { throw new Error('denied'); } } }));
  page.fire(page.els.copy, 'click');
  await tick();
  assert.ok(selected);
  assert.strictEqual(page.els.status.textContent, locales.en.settings.copied);

  // 3. Nothing works (no clipboard API at all) → ask the user to copy the selected text
  page = fakePage();
  Settings.init(fakeHomey(), page.doc, fakeWindow());
  page.fire(page.els.copy, 'click');
  await tick();
  assert.strictEqual(page.els.status.textContent, locales.en.settings.copyManually);
});

/* ---------------- Theme ---------------- */

test('theme follows ?theme=, a dark-mode class, then the device setting', () => {
  const page = fakePage();
  assert.strictEqual(Settings.detectTheme(fakeWindow(), page.doc), 'light');
  assert.strictEqual(Settings.detectTheme(fakeWindow({ dark: true }), page.doc), 'dark');
  assert.strictEqual(Settings.detectTheme(fakeWindow({ search: '?theme=light', dark: true }), page.doc), 'light');
  assert.strictEqual(Settings.detectTheme(fakeWindow({ search: '?webview=1&theme=dark' }), page.doc), 'dark');
  page.doc.documentElement.classList.add('homey-dark-mode');
  assert.strictEqual(Settings.detectTheme(fakeWindow(), page.doc), 'dark');

  const themed = fakePage();
  Settings.applyTheme(fakeWindow({ dark: true }), themed.doc);
  assert.strictEqual(themed.doc.documentElement.getAttribute('data-theme'), 'dark');
});

test('the dark theme redefines Homey\'s own color variables', () => {
  for (const variable of ['--homey-color-text', '--homey-color-text-light', '--homey-color-line',
    '--homey-color-component', '--homey-color-highlight']) {
    assert.match(pageHtml, new RegExp(`html\\[data-theme="dark"\\][^}]*${variable}:`), `${variable} not overridden`);
  }
});

test('dark theme: a tapped (hovered) checkbox keeps readable text', () => {
  // Homey's own CSS sets label.homey-form-checkbox:hover { color: var(--homey-color-black) }, and
  // on a touch screen the label stays in :hover after a tap. Load that rule after the page's own
  // styles (like Homey does) and check that the dark theme still wins.
  const page = fakePage();
  const homeyCss = page.doc.createElement('style');
  homeyCss.textContent = ':root { --homey-color-black: #000000; } label.homey-form-checkbox:hover { color: var(--homey-color-black); }';
  page.doc.head.appendChild(homeyCss);
  page.doc.documentElement.setAttribute('data-theme', 'dark');

  const rule = [...page.doc.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .filter((r) => r.selectorText && r.selectorText.includes('label.homey-form-checkbox:hover'));
  const ours = rule.find((r) => r.selectorText.startsWith('html[data-theme="dark"]'));
  assert.ok(ours, 'dark override for the hover rule exists');
  assert.strictEqual(ours.style.color, 'var(--homey-color-text)');
  // Higher specificity than Homey's rule (1 attribute + 1 element more), so it wins regardless of order
  assert.ok(ours.selectorText.split(',').every((sel) => sel.trim().startsWith('html[data-theme="dark"] label.')));
});

/* ---------------- Apps to wait for at startup ---------------- */

const APPS = {
  apps: [
    { id: 'com.solar', name: 'Solar', state: 'running', enabled: true, usedByWidget: true, hasEnergyDevices: true },
    { id: 'com.charger', name: 'Charger', state: 'running', enabled: true, usedByWidget: true, hasEnergyDevices: true },
    { id: 'com.plug', name: 'Plug', state: 'running', enabled: true, usedByWidget: false, hasEnergyDevices: true },
    { id: 'com.alarm', name: 'Alarm', state: 'crashed', enabled: true, usedByWidget: false, hasEnergyDevices: false },
    { id: 'com.lights', name: 'Lights', state: 'running', enabled: true, usedByWidget: false, hasEnergyDevices: false },
    { id: 'com.old', name: 'Old', state: 'stopped', enabled: false, usedByWidget: false, hasEnergyDevices: false },
  ],
  waitFor: ['com.solar', 'com.lights'],
  startup: { state: 'ready', waitedFor: ['com.solar'], waitedMs: 34000, timedOut: false, pending: [] },
};

function appsPage(apps = APPS) {
  const page = fakePage();
  const homey = fakeHomey({ lang: 'sv', apps });
  Settings.init(homey, page.doc, fakeWindow());
  const rows = (listId) => [...page.els[listId].querySelectorAll('label')];
  const ids = (listId) => rows(listId).map((row) => row.querySelector('input').value);
  const box = (id) => page.doc.querySelector(`input[value="${id}"]`);
  return {
    ...page, homey, rows, ids, box,
  };
}

test('groupApps: widget and chosen apps first, then energy apps, then the rest', () => {
  const groups = Settings.groupApps(APPS.apps, APPS.waitFor);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.map((a) => a.id)])), {
    main: ['com.solar', 'com.charger', 'com.lights'], // Lights is chosen: never hidden
    energy: ['com.plug'],
    other: ['com.alarm', 'com.old'],
  });
});

test('apps: only the relevant apps are shown, the rest behind "show more" buttons', () => {
  const p = appsPage();
  assert.deepStrictEqual(p.ids('apps'), ['com.solar', 'com.charger', 'com.lights']);
  assert.strictEqual(p.els['apps-energy'].hidden, true);
  assert.strictEqual(p.els['apps-all-section'].hidden, true);
  assert.strictEqual(p.els['more-energy'].textContent, 'Visa fler appar med energienheter (1)');
  assert.strictEqual(p.els['more-all'].textContent, 'Visa alla övriga appar (2)');

  p.fire(p.els['more-energy'], 'click');
  assert.strictEqual(p.els['apps-energy'].hidden, false);
  assert.strictEqual(p.els['more-energy'].hidden, true, 'the button goes away once used');
  assert.deepStrictEqual(p.ids('apps-energy'), ['com.plug']);

  p.fire(p.els['more-all'], 'click');
  assert.strictEqual(p.els['apps-all-section'].hidden, false);
  assert.deepStrictEqual(p.ids('apps-all'), ['com.alarm', 'com.old']);
});

test('apps: rows show state and mark widget apps; ticking one saves the whole choice', () => {
  const p = appsPage();
  const meta = (id) => p.box(id).closest('label').querySelector('.app__meta').textContent;
  assert.strictEqual(meta('com.solar'), 'körs · har enheter i widgeten');
  assert.strictEqual(meta('com.alarm'), 'kraschad');
  assert.strictEqual(meta('com.old'), 'avstängd');
  assert.strictEqual(p.els['wait-status'].textContent, 'Senaste start: väntade 34 s på apparna.');
  assert.strictEqual(p.box('com.solar').checked, true);

  p.box('com.alarm').checked = true;
  p.fire(p.box('com.alarm'), 'change');
  assert.deepStrictEqual(p.homey.calls.at(-1), {
    method: 'PUT', path: '/wait-for-apps', body: { ids: ['com.solar', 'com.lights', 'com.alarm'] },
  });
  assert.strictEqual(p.els['wait-message'].textContent, locales.sv.settings.waitSaved);
});

test('apps: "choose the widget\'s apps" ticks them all at once, then is disabled', () => {
  const p = appsPage();
  const button = p.els['pick-widget-apps'];
  assert.strictEqual(button.hidden, false);
  assert.strictEqual(button.textContent, 'Välj widgetens appar');
  assert.strictEqual(button.disabled, false, 'Charger is not ticked yet');

  p.fire(button, 'click');
  assert.deepStrictEqual(p.homey.calls.at(-1).body.ids.sort(), ['com.charger', 'com.lights', 'com.solar']);
  assert.strictEqual(p.box('com.charger').checked, true);
  assert.strictEqual(button.disabled, true);

  p.box('com.charger').checked = false; // unticking one enables it again
  p.fire(p.box('com.charger'), 'change');
  assert.strictEqual(button.disabled, false);
});

test('apps: the button is hidden when no app has devices in a widget', () => {
  const p = appsPage({ ...APPS, apps: APPS.apps.map((a) => ({ ...a, usedByWidget: false })), waitFor: [] });
  assert.strictEqual(p.els['pick-widget-apps'].hidden, true);
});

test('apps: search filters "all other apps" by name or id', () => {
  const p = appsPage();
  p.fire(p.els['more-all'], 'click');
  const visible = () => p.rows('apps-all').filter((row) => !row.hidden).map((row) => row.querySelector('input').value);

  p.els['app-search'].value = 'ALA';
  p.fire(p.els['app-search'], 'input');
  assert.deepStrictEqual(visible(), ['com.alarm']);

  p.els['app-search'].value = 'com.old';
  p.fire(p.els['app-search'], 'input');
  assert.deepStrictEqual(visible(), ['com.old']);
  assert.strictEqual(p.els['app-search-empty'].hidden, true);

  p.els['app-search'].value = 'nothing like this';
  p.fire(p.els['app-search'], 'input');
  assert.deepStrictEqual(visible(), []);
  assert.strictEqual(p.els['app-search-empty'].hidden, false);
  assert.strictEqual(p.els['app-search'].placeholder, 'Sök app');
});

test('apps: empty sections have no "show more" button', () => {
  const p = appsPage({ ...APPS, apps: APPS.apps.slice(0, 2) });
  assert.strictEqual(p.els['more-energy'].hidden, true);
  assert.strictEqual(p.els['more-all'].hidden, true);
});

test('apps: last start texts', () => {
  const tr = (key) => lookup(locales.en, key);
  assert.strictEqual(Settings.startupText({ state: 'ready', waitedFor: [] }, tr), 'Last start: did not wait for any apps.');
  assert.strictEqual(Settings.startupText({ state: 'waiting', pending: [{ name: 'Solar' }] }, tr), 'Starting: waiting for Solar.');
  assert.strictEqual(Settings.startupText({
    state: 'ready', waitedFor: ['a'], waitedMs: 600000, timedOut: true, pending: [{ name: 'Solar' }],
  }, tr), 'Last start: started anyway after 600 s. Not running: Solar.');
});

test('apps: every app state has a text in every language', () => {
  for (const lang of LANGUAGES) {
    for (const state of ['running', 'starting', 'stopping', 'stopped', 'crashed', 'unknown']) {
      assert.ok(lookup(locales[lang], `settings.state_${state}`), `${lang}: state_${state}`);
    }
  }
});

test('recent events: one sentence per event in the user\'s language, with time and detail', () => {
  const page = fakePage();
  const respond = (apiPath) => (apiPath === '/events' ? {
    timeZone: 'Europe/Stockholm',
    events: [
      {
        at: '2026-06-15T10:00:00Z', type: 'device_silent', name: 'SDongle A', detail: 'no update for 15 min',
      },
      { at: '2026-06-15T09:00:00Z', type: 'api_reset', name: null, detail: null },
    ],
  } : {});
  Settings.init(fakeHomey({ lang: 'sv', respond }), page.doc, fakeWindow());
  const rows = [...page.els.events.querySelectorAll('li')];
  assert.strictEqual(rows[0].querySelector('.event__text').textContent, locales.sv.settings.event_device_silent.replace('{name}', 'SDongle A'));
  assert.match(rows[0].querySelector('.app__meta').textContent, /12:00( PM)? · no update for 15 min$/);
  assert.strictEqual(rows[1].querySelector('.event__text').textContent, locales.sv.settings.event_api_reset);
  assert.strictEqual(page.els['events-status'].textContent, '');
});

test('recent events: says so when there are none or they cannot be loaded', () => {
  for (const [result, text] of [[{ events: [] }, locales.en.settings.eventsNone], [new Error('boom'), `${locales.en.settings.eventsError}: boom`]]) {
    const page = fakePage();
    Settings.init(fakeHomey({ respond: (apiPath) => (apiPath === '/events' ? result : {}) }), page.doc, fakeWindow());
    assert.strictEqual(page.els['events-status'].textContent, text);
  }
});

test('history export: shows the CSV with a download link; says when there is nothing', () => {
  for (const [result, check] of [
    [{
      filename: 'h.csv', csv: 'date,x\r\n', days: 2, from: '2026-06-14', to: '2026-06-15',
    }, (page) => {
      assert.strictEqual(page.els['export-result'].hidden, false);
      assert.strictEqual(page.els['export-csv'].value.replace(/\r/g, ''), 'date,x\n');
      assert.strictEqual(page.els['export-download'].getAttribute('download'), 'h.csv');
      assert.ok(page.els['export-download'].href.startsWith('data:text/csv'));
      assert.ok(page.els['export-status'].textContent.includes('2026-06-14'));
    }],
    [{ days: 0 }, (page) => {
      assert.strictEqual(page.els['export-result'].hidden, true);
      assert.strictEqual(page.els['export-status'].textContent, locales.en.settings.exportEmpty);
    }],
  ]) {
    const page = fakePage();
    Settings.init(fakeHomey({ respond: (apiPath) => (apiPath === '/history-csv' ? result : {}) }), page.doc, fakeWindow());
    page.fire(page.els['export-create'], 'click');
    check(page);
  }
});

test('recent events: a device that keeps switching shows how many changes, since when and its state now', () => {
  const page = fakePage();
  const respond = (apiPath) => (apiPath === '/events' ? {
    timeZone: 'Europe/Stockholm',
    events: [{
      at: '2026-06-15T10:00:00Z', type: 'device_flapping', name: 'Luna', detail: '7 changes', count: 7, state: 'unavailable', since: '2026-06-15T08:00:00Z',
    }],
  } : {});
  Settings.init(fakeHomey({ lang: 'sv', respond }), page.doc, fakeWindow());
  const [row] = [...page.els.events.querySelectorAll('li')];
  assert.strictEqual(row.querySelector('.event__text').textContent, locales.sv.settings.event_device_flapping.replace('{name}', 'Luna'));
  const meta = row.querySelector('.app__meta').textContent;
  assert.match(meta, /7 ändringar sedan .*10:00( AM)?, nu otillgänglig$/);
  assert.ok(!meta.includes('7 changes'), 'the English detail is not shown');
});

/* ---------------- Tabs ---------------- */

test('the page has three tabs; the overview shows first and each tab shows only its own sections', () => {
  const page = fakePage();
  Settings.init(fakeHomey(), page.doc, fakeWindow());
  const panels = ['overview', 'startup', 'tools'].map((id) => page.els[`panel-${id}`]);
  assert.deepStrictEqual(panels.map((p) => p.hidden), [false, true, true]);
  assert.strictEqual(page.els['tab-overview'].getAttribute('aria-selected'), 'true');
  // Every section lives in exactly one panel
  const where = (id) => panels.findIndex((p) => p.contains(page.els[id]));
  assert.deepStrictEqual(['setup-checklist', 'events'].map(where), [0, 0]);
  assert.strictEqual(where('apps'), 1);
  assert.deepStrictEqual(['export-create', 'import-csv', 'report', 'backup-create', 'reset-records'].map(where), [2, 2, 2, 2, 2]);
  assert.strictEqual(page.doc.querySelectorAll('h2').length, 8, 'no section was lost');
  // The tab names come from the texts
  assert.strictEqual(page.els['tab-tools'].textContent, locales.en.settings.tabTools);
});

test('clicking a tab shows its panel; the arrow keys, Home and End move between the tabs', () => {
  const page = fakePage();
  Settings.init(fakeHomey(), page.doc, fakeWindow());
  const shown = () => ['overview', 'startup', 'tools'].filter((id) => !page.els[`panel-${id}`].hidden);
  page.els['tab-startup'].click();
  assert.deepStrictEqual(shown(), ['startup']);
  assert.strictEqual(page.els['tab-startup'].tabIndex, 0);
  assert.strictEqual(page.els['tab-overview'].tabIndex, -1);
  const key = (el, name) => el.dispatchEvent(new page.dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  key(page.els['tab-startup'], 'ArrowRight');
  assert.deepStrictEqual(shown(), ['tools']);
  key(page.els['tab-tools'], 'ArrowRight');
  assert.deepStrictEqual(shown(), ['overview'], 'wraps round');
  key(page.els['tab-overview'], 'ArrowLeft');
  assert.deepStrictEqual(shown(), ['tools']);
  key(page.els['tab-tools'], 'Home');
  assert.deepStrictEqual(shown(), ['overview']);
  key(page.els['tab-overview'], 'End');
  assert.deepStrictEqual(shown(), ['tools']);
  assert.strictEqual(page.doc.activeElement, page.els['tab-tools']);
});

test('history import: a check first, the import only after a good check, wrong lines are listed', () => {
  const calls = [];
  const answers = [
    { ok: true, dryRun: true, added: 3, existing: 2, today: 1, tooOld: 0, from: '2026-06-10', to: '2026-06-12' },
    { ok: true, dryRun: true, added: 3, existing: 0, today: 0, tooOld: 0, from: '2026-06-10', to: '2026-06-12' },
    { ok: true, dryRun: false, added: 3 },
    { ok: false, error: 'wrong_lines', problems: [{ line: 4, reason: 'bad_date' }] },
    { ok: true, dryRun: true, added: 0, existing: 2, today: 0, tooOld: 0, from: null, to: null },
  ];
  const page = fakePage();
  const respond = (apiPath) => (apiPath === '/history-import' ? answers.shift() : {});
  const homey = fakeHomey({ respond });
  Settings.init(homey, page.doc, fakeWindow());
  const { settings } = locales.en;
  const sent = () => homey.calls.filter((c) => c.path === '/history-import');
  assert.strictEqual(page.els['import-do'].disabled, true, 'nothing to import before a check');

  page.els['import-csv'].value = 'date,bought_kwh\n2026-06-10,1';
  page.fire(page.els['import-check'], 'click');
  assert.strictEqual(sent()[0].body.dryRun, true);
  assert.strictEqual(page.els['import-do'].disabled, false);
  assert.ok(page.els['import-status'].textContent.includes('2026-06-12'));
  assert.ok(page.els['import-status'].textContent.includes(settings.importLeftOut.split('{')[0]));

  // Changing the text takes the import away until the next check.
  page.fire(page.els['import-csv'], 'input');
  assert.strictEqual(page.els['import-do'].disabled, true);
  page.fire(page.els['import-check'], 'click');
  assert.strictEqual(page.els['import-do'].disabled, false);
  page.fire(page.els['import-do'], 'click');
  assert.strictEqual(sent()[2].body.dryRun, false);
  assert.strictEqual(page.els['import-status'].textContent, settings.importDone.replace('{added}', '3'));

  page.fire(page.els['import-check'], 'click');
  assert.ok(page.els['import-status'].textContent.includes(settings.importWhy_wrong_lines));
  assert.strictEqual(page.els['import-problems'].hidden, false);
  assert.strictEqual(page.els['import-problems'].textContent, settings.importLine_bad_date.replace('{line}', '4'));
  assert.strictEqual(page.els['import-do'].disabled, true);

  page.fire(page.els['import-check'], 'click');
  assert.strictEqual(page.els['import-status'].textContent, settings.importNothing);
  assert.strictEqual(page.els['import-do'].disabled, true);
});

test('history import: an answer that comes after the text was changed does not enable the import', () => {
  const page = fakePage();
  let late = null;
  const homey = fakeHomey();
  const api = homey.api.bind(homey);
  homey.api = (method, apiPath, body, callback) => {
    if (apiPath !== '/history-import') return api(method, apiPath, body, callback);
    late = () => callback(null, { ok: true, dryRun: true, added: 1, existing: 0, today: 0, tooOld: 0, from: '2026-06-10', to: '2026-06-10' });
    return undefined;
  };
  Settings.init(homey, page.doc, fakeWindow());
  page.els['import-csv'].value = 'date,bought_kwh\n2026-06-10,1';
  page.fire(page.els['import-check'], 'click');
  page.els['import-csv'].value = 'date,bought_kwh\n2026-06-10,2';
  page.fire(page.els['import-csv'], 'input');
  late();
  assert.strictEqual(page.els['import-do'].disabled, true);
});
