/*
 * HousePulse – app settings page: apps to wait for at startup, and diagnostics.
 *
 * Shared by settings/index.html (window.HousePulseSettings) and the tests (require).
 * Everything that touches the page goes through the `doc` / `win` arguments so it can be
 * tested without a browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HousePulseSettings = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  /**
   * Homey's own settings stylesheet has no dark mode, so the page follows the device:
   * an explicit ?theme= parameter or a dark-mode class if Homey ever provides one,
   * otherwise prefers-color-scheme (what the Homey app's web view reports).
   */
  function detectTheme(win, doc) {
    let param = null;
    try {
      param = new URLSearchParams((win.location && win.location.search) || '').get('theme');
    } catch (err) { /* ignore */ }
    if (param === 'dark' || param === 'light') return param;

    const cls = doc.documentElement && doc.documentElement.classList;
    if (cls && (cls.contains('homey-dark-mode') || cls.contains('dark'))) return 'dark';
    if (win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  }

  /** Set data-theme on <html> now, and follow later changes of the device setting. */
  function applyTheme(win, doc) {
    const apply = () => doc.documentElement.setAttribute('data-theme', detectTheme(win, doc));
    apply();
    if (win.matchMedia) {
      const query = win.matchMedia('(prefers-color-scheme: dark)');
      if (query && typeof query.addEventListener === 'function') query.addEventListener('change', apply);
    }
  }

  /**
   * Split the apps into what the settings page shows:
   *   main:   apps with devices in a widget, and apps already chosen (never hidden)
   *   energy: other apps owning devices with power, energy or battery level (behind "show more")
   *   other:  everything else (behind "show all", with search)
   * Each group keeps the order the app sent (widget apps first, then by name).
   */
  function groupApps(apps, waitFor) {
    const chosen = new Set(waitFor);
    const groups = { main: [], energy: [], other: [] };
    for (const app of apps) {
      if (app.usedByWidget || chosen.has(app.id)) groups.main.push(app);
      else if (app.hasEnergyDevices) groups.energy.push(app);
      else groups.other.push(app);
    }
    return groups;
  }

  /** "Last start" line for the wait-for-apps section. */
  function startupText(startup, tr) {
    if (!startup) return '';
    const names = (list) => (list || []).map((app) => app.name).join(', ');
    const seconds = String(Math.round((startup.waitedMs || 0) / 1000));
    if (startup.state === 'ready' && !(startup.waitedFor || []).length) return tr('settings.lastNoWait');
    if (startup.state !== 'ready') return tr('settings.lastWaiting').replace('{apps}', names(startup.pending) || '…');
    if (startup.timedOut) {
      return tr('settings.lastTimedOut').replace('{s}', seconds).replace('{apps}', names(startup.pending));
    }
    return tr('settings.lastWaited').replace('{s}', seconds);
  }

  function init(Homey, doc, win) {
    const $ = (id) => doc.getElementById(id);
    const tr = (key) => Homey.__(key) || key;

    for (const el of doc.querySelectorAll('[data-i18n]')) el.textContent = tr(el.dataset.i18n);

    /* ---------- Apps to wait for at startup ---------- */

    let boxes = []; // { box, app, label } for every rendered app

    function checkedIds() {
      return boxes.filter(({ box }) => box.checked).map(({ box }) => box.value);
    }

    /** "Choose the widget's apps" only makes sense while one of them is not ticked yet. */
    function updatePickButton() {
      const widgetBoxes = boxes.filter(({ app }) => app.usedByWidget);
      $('pick-widget-apps').hidden = widgetBoxes.length === 0;
      $('pick-widget-apps').disabled = widgetBoxes.every(({ box }) => box.checked);
    }

    function saveApps() {
      updatePickButton();
      Homey.api('PUT', '/wait-for-apps', { ids: checkedIds() }, (err) => {
        $('wait-message').textContent = err ? `${tr('settings.waitError')}: ${err.message || err}` : tr('settings.waitSaved');
      });
    }

    function pickWidgetApps() {
      for (const { box, app } of boxes) if (app.usedByWidget) box.checked = true;
      saveApps();
    }

    function appRow(app, chosen, group) {
      const label = doc.createElement('label');
      label.className = 'homey-form-checkbox app';
      const box = doc.createElement('input');
      box.type = 'checkbox';
      box.className = 'homey-form-checkbox-input';
      box.value = app.id;
      box.checked = chosen.has(app.id);
      box.addEventListener('change', saveApps);
      const mark = doc.createElement('span');
      mark.className = 'homey-form-checkbox-checkmark';
      const text = doc.createElement('span');
      text.className = 'homey-form-checkbox-text';
      text.textContent = app.name;
      const meta = doc.createElement('span');
      meta.className = 'app__meta';
      const state = app.enabled ? tr(`settings.state_${app.state}`) : tr('settings.disabled');
      meta.textContent = [state, app.usedByWidget ? tr('settings.waitUsed') : null].filter(Boolean).join(' · ');
      if (app.usedByWidget) meta.classList.add('app__meta--used');
      text.appendChild(meta);
      label.append(box, mark, text);
      boxes.push({
        box, app, label, group,
      });
      return label;
    }

    /** A "show more" button that reveals its section once. Hidden when the section is empty. */
    function setupMore(buttonId, sectionId, textKey, count) {
      const button = $(buttonId);
      button.hidden = count === 0;
      button.textContent = tr(textKey).replace('{n}', String(count));
      $(sectionId).hidden = true;
      button.onclick = () => {
        $(sectionId).hidden = false;
        button.hidden = true;
      };
    }

    /** Search among "all other apps", by name or id. */
    function filterAll() {
      const query = $('app-search').value.trim().toLowerCase();
      let shown = 0;
      for (const { app, label, group } of boxes) {
        if (group !== 'other') continue;
        const match = !query || app.name.toLowerCase().includes(query) || app.id.toLowerCase().includes(query);
        label.hidden = !match;
        if (match) shown++;
      }
      $('app-search-empty').hidden = shown > 0;
    }

    function renderApps({ apps = [], waitFor = [], startup = null } = {}) {
      $('wait-status').textContent = startupText(startup, tr);
      boxes = [];
      const groups = groupApps(apps, waitFor);
      const chosen = new Set(waitFor);
      for (const [group, listId] of [['main', 'apps'], ['energy', 'apps-energy'], ['other', 'apps-all']]) {
        const list = $(listId);
        list.textContent = '';
        for (const app of groups[group]) list.appendChild(appRow(app, chosen, group));
      }
      setupMore('more-energy', 'apps-energy', 'settings.moreEnergy', groups.energy.length);
      setupMore('more-all', 'apps-all-section', 'settings.moreAll', groups.other.length);
      $('app-search').value = '';
      $('app-search-empty').hidden = true;
      updatePickButton();
      $('wait-message').textContent = apps.length ? '' : tr('settings.waitNone');
    }

    function loadApps() {
      $('wait-message').textContent = tr('settings.waitLoading');
      Homey.api('GET', '/apps', null, (err, result) => {
        if (err) {
          $('wait-message').textContent = `${tr('settings.waitError')}: ${err.message || err}`;
          return;
        }
        renderApps(result);
      });
    }

    /* ---------- The followed devices ---------- */

    const fill = (key, name, value) => tr(key).replace(`{${name}}`, () => value);

    function listItem(className, title, lines) {
      const item = doc.createElement('li');
      item.className = className;
      const text = doc.createElement('span');
      text.textContent = title;
      item.append(text, ...lines.map((line) => {
        const meta = doc.createElement('span');
        meta.className = 'app__meta';
        meta.textContent = line;
        return meta;
      }));
      return item;
    }

    const checkRow = ({ id, ok, estimate }) => listItem(
      `event check${ok ? '' : ' check--missing'}`,
      tr(`settings.setupCheck_${id}_${ok ? 'ok' : 'missing'}`),
      estimate ? [tr('settings.setupCapacityEstimate')
        .replace('{kwh}', estimate.kwh.toLocaleString(undefined, { maximumFractionDigits: 1 }))
        .replace('{count}', String(estimate.count))] : [],
    );

    const lastValue = (at, timeZone) => (at === null
      ? tr('settings.setupNoValue') : fill('settings.setupLastValue', 'time', eventTime(at, timeZone)));

    function sourceRow(role, source, timeZone) {
      const lines = [tr(`settings.setupUse_${role}`)];
      if (source.missing) lines.push(tr('settings.setupMissing'));
      else {
        if (!source.available) lines.push(tr('settings.setupOffline'));
        lines.push(source.power ? fill('settings.setupPower', 'cap', source.power) : tr('settings.setupNoPower'));
        if (source.soc) lines.push(fill('settings.setupSoc', 'cap', source.soc));
        for (const { label, meter } of source.energy) {
          const from = meter ? fill('settings.setupFromMeter', 'cap', meter) : tr('settings.setupFromPower');
          lines.push(`${tr(`settings.setupKwh_${label}`)}: ${from}`);
        }
        lines.push(lastValue(source.lastAt, timeZone));
      }
      return listItem('event', `${tr(`settings.setupRole_${role}`)}: ${source.name}`, lines);
    }

    /** Voltage and current: one row per device, with the values read from it. */
    function meterRows(role, values, timeZone) {
      const byName = new Map();
      for (const value of values) byName.set(value.name, [...(byName.get(value.name) || []), value]);
      return [...byName].map(([name, list]) => {
        const times = list.map((v) => v.lastAt).filter((at) => at !== null);
        return listItem('event', `${tr(`settings.setupRole_${role}`)}: ${name}`, [
          tr(`settings.setupUse_${role}`),
          fill('settings.setupReads', 'cap', list.map((v) => v.capability).join(', ')),
          lastValue(times.length ? Math.max(...times) : null, timeZone),
        ]);
      });
    }

    function renderSetup(result) {
      const shown = Boolean(result && result.configured);
      $('setup-result').hidden = !shown;
      if (!shown) {
        $('setup-status').textContent = tr(result && result.starting ? 'settings.setupStarting' : 'settings.setupNone');
        return;
      }
      $('setup-status').textContent = '';
      $('setup-checklist').replaceChildren(...result.checklist.map(checkRow));
      $('setup-devices').replaceChildren(
        ...result.roles.flatMap(({ role, sources }) => sources.map((source) => sourceRow(role, source, result.timeZone))),
        ...result.meters.flatMap(({ role, values }) => meterRows(role, values, result.timeZone)),
      );
    }

    function loadSetup() {
      $('setup-status').textContent = tr('settings.setupLoading');
      Homey.api('GET', '/setup', null, (err, result) => {
        if (err) {
          $('setup-result').hidden = true;
          $('setup-status').textContent = `${tr('settings.setupError')}: ${err.message || err}`;
          return;
        }
        renderSetup(result);
      });
    }

    /* ---------- Recent events ---------- */

    function eventTime(at, timeZone) {
      const options = {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      };
      try {
        return new Date(at).toLocaleString(undefined, { ...options, timeZone });
      } catch (err) {
        return new Date(at).toLocaleString(undefined, options);
      }
    }

    function eventRow({
      at, type, name, detail, count, state, since,
    }, timeZone) {
      const item = doc.createElement('li');
      item.className = 'event';
      const text = doc.createElement('span');
      text.className = 'event__text';
      const key = `settings.event_${type}`;
      const sentence = tr(key);
      text.textContent = sentence === key ? type : sentence.replace('{name}', name || tr('settings.event_unknownName'));
      const meta = doc.createElement('span');
      meta.className = 'app__meta';
      let more = detail;
      if (type === 'device_flapping' && count && since && (state === 'available' || state === 'unavailable')) {
        more = tr(`settings.eventFlapping_${state}`).replace('{count}', String(count)).replace('{time}', eventTime(since, timeZone));
      }
      meta.textContent = [eventTime(at, timeZone), more].filter(Boolean).join(' · ');
      item.append(text, meta);
      return item;
    }

    function loadEvents() {
      $('events-status').textContent = tr('settings.eventsLoading');
      Homey.api('GET', '/events', null, (err, result) => {
        if (err) {
          $('events-status').textContent = `${tr('settings.eventsError')}: ${err.message || err}`;
          return;
        }
        const events = (result && result.events) || [];
        const list = $('events');
        list.textContent = '';
        for (const event of events) list.appendChild(eventRow(event, result.timeZone));
        $('events-status').textContent = events.length ? '' : tr('settings.eventsNone');
      });
    }

    /* ---------- Diagnostics ---------- */

    function load() {
      $('status').textContent = tr('settings.loading');
      const anonymize = $('anonymize').checked ? '1' : '0';
      Homey.api('GET', `/diagnostics?anonymize=${anonymize}`, null, (err, report) => {
        if (err) {
          $('status').textContent = `${tr('settings.error')}: ${err.message || err}`;
          return;
        }
        $('report').value = JSON.stringify(report, null, 2);
        $('status').textContent = tr('settings.ready');
      });
    }

    /** Copy a text area's text, and say how it went in `statusId`. */
    async function copyText(areaId, statusId) {
      try {
        await win.navigator.clipboard.writeText($(areaId).value);
        $(statusId).textContent = tr('settings.copied');
      } catch (err) {
        // The clipboard API may be unavailable in the Homey app: select the text instead.
        $(areaId).focus();
        $(areaId).select();
        let ok = false;
        try {
          ok = doc.execCommand('copy');
        } catch (e) { /* ignore */ }
        $(statusId).textContent = tr(ok ? 'settings.copied' : 'settings.copyManually');
      }
    }

    const copy = () => copyText('report', 'status');

    /* ---------- History export ---------- */

    function createExport() {
      $('export-status').textContent = tr('settings.exportLoading');
      $('export-result').hidden = true;
      Homey.api('GET', '/history-csv', null, (err, result) => {
        if (err) {
          $('export-status').textContent = `${tr('settings.exportError')}: ${err.message || err}`;
          return;
        }
        if (!result || !result.days) {
          $('export-status').textContent = tr('settings.exportEmpty');
          return;
        }
        $('export-csv').value = result.csv;
        // A link with the file in it. Not every web view can save it: copying always works.
        const link = $('export-download');
        link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(result.csv)}`;
        link.setAttribute('download', result.filename);
        $('export-result').hidden = false;
        $('export-status').textContent = tr('settings.exportReady')
          .replace('{from}', result.from).replace('{to}', result.to);
      });
    }

    /* ---------- History import ---------- */

    // The file is checked first (nothing is stored). Only after a good check can it be imported, and
    // changing the text takes that away again.
    function importMessage(key, values = {}) {
      return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), tr(key));
    }
    function importReset(status = '') {
      $('import-do').disabled = true;
      $('import-status').textContent = status;
      $('import-problems').hidden = true;
      $('import-problems').textContent = '';
    }
    function importShowFailure(result) {
      $('import-status').textContent = `${tr('settings.importError')}. ${tr(`settings.importWhy_${result.error}`)}`;
      const list = $('import-problems');
      list.textContent = '';
      for (const problem of result.problems || []) {
        const item = doc.createElement('li');
        item.textContent = importMessage(`settings.importLine_${problem.reason}`, { line: problem.line });
        list.appendChild(item);
      }
      list.hidden = !list.children.length;
    }
    let importRequest = 0;
    function importSend(dryRun) {
      const csv = $('import-csv').value;
      importReset(tr(dryRun ? 'settings.importChecking' : 'settings.importWorking'));
      importRequest += 1;
      const mine = importRequest;
      Homey.api('POST', '/history-import', { csv, dryRun }, (err, result) => {
        // The text was changed (or checked again) while this answer was on its way: it is out of date.
        if (mine !== importRequest || (dryRun && $('import-csv').value !== csv)) return;
        if (err) {
          importReset(`${tr('settings.importError')}: ${err.message || err}`);
          return;
        }
        if (!result || !result.ok) {
          importReset();
          importShowFailure(result || { error: 'empty', problems: [] });
          return;
        }
        if (!dryRun) {
          importReset(importMessage('settings.importDone', { added: result.added }));
          return;
        }
        const left = result.existing + result.tooOld + result.today;
        if (!result.added) {
          importReset(tr('settings.importNothing'));
          return;
        }
        importReset([
          importMessage('settings.importReady', { added: result.added, from: result.from, to: result.to }),
          left ? importMessage('settings.importLeftOut', { existing: result.existing, old: result.tooOld, today: result.today }) : '',
        ].filter(Boolean).join(' '));
        $('import-do').disabled = false;
      });
    }
    function importPickFile(event) {
      const [file] = event.target.files || [];
      if (!file) return;
      if (file.size > 300000) {
        importReset(`${tr('settings.importError')}. ${tr('settings.importWhy_too_big')}`);
        event.target.value = '';
        return;
      }
      const reader = new win.FileReader();
      reader.onload = () => {
        $('import-csv').value = String(reader.result || '');
        importSend(true);
      };
      reader.onerror = () => importReset(tr('settings.importFileError'));
      reader.readAsText(file);
      event.target.value = '';
    }

    /* ---------- Backup and records ---------- */

    function createBackup() {
      $('backup-status').textContent = tr('settings.backupLoading');
      $('backup-result').hidden = true;
      Homey.api('GET', '/backup', null, (err, result) => {
        if (err) {
          $('backup-status').textContent = `${tr('settings.backupError')}: ${err.message || err}`;
          return;
        }
        $('backup-text').value = result.backup;
        const link = $('backup-download');
        link.href = `data:application/json;charset=utf-8,${encodeURIComponent(result.backup)}`;
        link.setAttribute('download', result.filename);
        $('backup-result').hidden = false;
        $('backup-status').textContent = tr('settings.backupReady');
      });
    }

    // As for the CSV import: checked first, and changing the text takes the go-ahead away again.
    let restoreRequest = 0;
    function restoreReset(status = '') {
      $('restore-do').disabled = true;
      $('restore-status').textContent = status;
    }
    function restoreSend(dryRun) {
      const backup = $('restore-input').value;
      restoreReset(tr(dryRun ? 'settings.restoreChecking' : 'settings.restoreWorking'));
      restoreRequest += 1;
      const mine = restoreRequest;
      Homey.api('POST', '/backup-restore', { backup, dryRun }, (err, result) => {
        if (mine !== restoreRequest) return;
        if (err) {
          restoreReset(`${tr('settings.restoreError')}: ${err.message || err}`);
          return;
        }
        if (!result || !result.ok) {
          restoreReset(`${tr('settings.restoreError')}. ${tr(`settings.restoreWhy_${(result && result.error) || 'invalid'}`)}`);
          return;
        }
        const kept = result.kept ? importMessage('settings.restoreKept', { kept: result.kept }) : '';
        const nothing = !result.days && !result.months && !result.records;
        const key = dryRun ? 'settings.restoreReady' : 'settings.restoreDone';
        const main = dryRun && nothing ? tr('settings.restoreNothing') : importMessage(key, result);
        restoreReset([main, kept].filter(Boolean).join(' '));
        if (dryRun && !nothing) $('restore-do').disabled = false;
      });
    }
    function restorePickFile(event) {
      const [file] = event.target.files || [];
      if (!file) return;
      if (file.size > 300000) {
        restoreReset(`${tr('settings.restoreError')}. ${tr('settings.restoreWhy_too_big')}`);
        event.target.value = '';
        return;
      }
      const reader = new win.FileReader();
      reader.onload = () => {
        $('restore-input').value = String(reader.result || '');
        restoreSend(true);
      };
      reader.onerror = () => restoreReset(tr('settings.restoreWhy_file'));
      reader.readAsText(file);
      event.target.value = '';
    }

    // Two presses, as it cannot be undone.
    function askReset(ask) {
      $('reset-sure').hidden = !ask;
      $('reset-records').hidden = ask;
    }
    function resetRecords() {
      askReset(false);
      Homey.api('POST', '/records-reset', {}, (err) => {
        $('reset-status').textContent = err ? `${tr('settings.resetError')}: ${err.message || err}` : tr('settings.resetDone');
      });
    }

    /* ---------- Tabs ---------- */

    const tabs = [...doc.querySelectorAll('[role="tab"]')];
    function selectTab(tab, focus = false) {
      for (const other of tabs) {
        const selected = other === tab;
        other.setAttribute('aria-selected', String(selected));
        other.tabIndex = selected ? 0 : -1;
        $(other.getAttribute('aria-controls')).hidden = !selected;
      }
      if (focus) tab.focus();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => selectTab(tab));
      // Arrow keys, Home and End move between the tabs, as in a native tab bar.
      tab.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        let next = null;
        if (step) next = tabs[(index + step + tabs.length) % tabs.length];
        else if (event.key === 'Home') [next] = tabs;
        else if (event.key === 'End') next = tabs[tabs.length - 1];
        if (!next) return;
        event.preventDefault();
        selectTab(next, true);
      });
    });

    $('refresh').addEventListener('click', load);
    $('anonymize').addEventListener('change', load);
    $('copy').addEventListener('click', copy);
    $('events-refresh').addEventListener('click', loadEvents);
    $('export-create').addEventListener('click', createExport);
    $('backup-create').addEventListener('click', createBackup);
    $('backup-copy').addEventListener('click', () => copyText('backup-text', 'backup-status'));
    $('restore-check').addEventListener('click', () => restoreSend(true));
    $('restore-do').addEventListener('click', () => restoreSend(false));
    $('restore-input').addEventListener('input', () => { restoreRequest += 1; restoreReset(); });
    $('restore-file').addEventListener('change', restorePickFile);
    $('restore-input').placeholder = tr('settings.restorePlaceholder');
    $('reset-records').addEventListener('click', () => askReset(true));
    $('reset-no').addEventListener('click', () => askReset(false));
    $('reset-yes').addEventListener('click', resetRecords);
    $('import-check').addEventListener('click', () => importSend(true));
    $('import-do').addEventListener('click', () => importSend(false));
    $('import-csv').addEventListener('input', () => { importRequest += 1; importReset(); });
    $('import-file').addEventListener('change', importPickFile);
    $('export-copy').addEventListener('click', () => copyText('export-csv', 'export-status'));
    $('pick-widget-apps').addEventListener('click', pickWidgetApps);
    $('app-search').addEventListener('input', filterAll);
    $('app-search').placeholder = tr('settings.searchApps');
    $('import-csv').placeholder = tr('settings.importPlaceholder');

    $('setup-refresh').addEventListener('click', loadSetup);

    loadApps();
    loadSetup();
    loadEvents();
    load();
    Homey.ready();
    return {
      load, copy, loadApps, loadEvents, loadSetup,
    };
  }

  return {
    detectTheme, applyTheme, init, startupText, groupApps,
  };
}));
