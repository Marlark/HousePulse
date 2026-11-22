'use strict';

/** Constants shared by app.js and the modules in lib/app/. */

const WIDGET_ID = 'energy_flow_dash';
const EVENTS = {
  value: 'energy_update', // { deviceId, capability, value, ts }
  status: 'energy_status', // { deviceId, available, missing }
  today: 'energy_today', // { sourceId, inKwh, outKwh, inSource, outSource, date }
  split: 'energy_split', // { key, date, evKwh, evSolarKwh, batteryKwh, batterySolarKwh }
};

const MAX_SOURCES_PER_INSTANCE = 12; // 10 device settings + margin
const MAX_AUTOCOMPLETE_RESULTS = 60;
const MAX_SOURCE_ID_LENGTH = 200;

// Widget instances re-subscribe every minute; this is only used for debug bookkeeping.
const INSTANCE_TTL_MS = 5 * 60 * 1000;
// Sources keep being listened to (so today's kWh stays correct while no dashboard is open)
// until no widget has asked for them for this long.
const SOURCE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const TICK_INTERVAL_MS = 60 * 1000;
// Today's totals change all day, so most saves write something. Every write ends up in Homey's
// flash storage: 15 minutes keeps that to ~100 a day. We also save right after midnight and when
// the app stops, so at most 15 minutes of counting is lost on a sudden power cut.
const SAVE_INTERVAL_MS = 15 * 60 * 1000;
const TODAY_EMIT_MIN_DELTA_KWH = 0.01;
const SPLIT_EMIT_MIN_DELTA_KWH = 0.01;
const MAX_RECENT_ERRORS = 20;
const REALTIME_MIN_INTERVAL_MS = 1000;
const DEVICE_CACHE_MS = 30 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MB = 1024 * 1024;
// Capabilities that make a device energy-relevant (power, energy meters, battery level).
const ENERGY_CAP_RE = /^(measure_power|meter_power|measure_battery)/;

// Waiting for other apps at startup (see lib/AppDependencies.js).
const WAIT_FOR_APPS_SETTING = 'waitForApps';
const DEPENDENCY_POLL_MS = 5 * 1000;
const DEPENDENCY_MAX_WAIT_MS = 10 * 60 * 1000;

// Self-repair and watchdog (see checkHealth)
const HEALTH_CHECK_MS = 5 * 60 * 1000; // fresh look at every watched device
const SILENT_MS = 15 * 60 * 1000; // no capability updated for this long = silent
const MISSED_GRACE_MS = 60 * 1000; // time for an update to reach our listener
const MISSING_RETRY_MS = 5 * 60 * 1000; // look for a missing device again
const RECONNECT_MIN_INTERVAL_MS = 10 * 60 * 1000; // per device, unless forced
const EVENT_LOG_SETTING = 'eventLog';
const FLOW_SILENT = 'source_silent';
const FLOW_BACK = 'source_back';

// Homey sets DEBUG=1 only when the app runs via `homey app run`. Never on installed apps.
const DEBUG_ENABLED = process.env.DEBUG === '1';
const DEBUG_STATUS_INTERVAL_MS = 60 * 1000;

// Autocomplete settings can't be cleared in Homey, so every picker offers this entry instead.
// The widget treats it as "no device selected". Must match NONE_ID in the widget's index.html.
const NONE_ID = '__none__';
const LABELS = {
  en: { none: '— None —', noneDescription: 'Remove the device from the widget', socOnly: 'State of charge only' },
  sv: { none: '— Ingen —', noneDescription: 'Ta bort enheten från widgeten', socOnly: 'Endast laddnivå' },
  no: { none: '— Ingen —', noneDescription: 'Fjern enheten fra widgeten', socOnly: 'Kun ladenivå' },
  da: { none: '— Ingen —', noneDescription: 'Fjern enheden fra widgetten', socOnly: 'Kun ladeniveau' },
  de: { none: '— Keine —', noneDescription: 'Gerät aus dem Widget entfernen', socOnly: 'Nur Ladestand' },
  nl: { none: '— Geen —', noneDescription: 'Apparaat uit de widget verwijderen', socOnly: 'Alleen laadniveau' },
};

// Widget setting id → role
const SETTING_ROLES = {
  grid_device: 'grid',
  solar_device: 'solar',
  solar_device_2: 'solar',
  ev_device: 'ev',
  ev_device_2: 'ev',
  car_device: 'car',
  battery_device: 'battery',
  battery_device_2: 'battery',
  home_device: 'home',
  extra_device: 'extra',
};

module.exports = {
  WIDGET_ID,
  EVENTS,
  MAX_SOURCES_PER_INSTANCE,
  MAX_AUTOCOMPLETE_RESULTS,
  MAX_SOURCE_ID_LENGTH,
  INSTANCE_TTL_MS,
  SOURCE_RETENTION_MS,
  TICK_INTERVAL_MS,
  SAVE_INTERVAL_MS,
  TODAY_EMIT_MIN_DELTA_KWH,
  SPLIT_EMIT_MIN_DELTA_KWH,
  MAX_RECENT_ERRORS,
  REALTIME_MIN_INTERVAL_MS,
  DEVICE_CACHE_MS,
  HOUR_MS,
  MB,
  ENERGY_CAP_RE,
  WAIT_FOR_APPS_SETTING,
  DEPENDENCY_POLL_MS,
  DEPENDENCY_MAX_WAIT_MS,
  HEALTH_CHECK_MS,
  SILENT_MS,
  MISSED_GRACE_MS,
  MISSING_RETRY_MS,
  RECONNECT_MIN_INTERVAL_MS,
  EVENT_LOG_SETTING,
  FLOW_SILENT,
  FLOW_BACK,
  DEBUG_ENABLED,
  DEBUG_STATUS_INTERVAL_MS,
  NONE_ID,
  LABELS,
  SETTING_ROLES,
};
