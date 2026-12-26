'use strict';

/** Constants shared by app.js and the modules in lib/app/. */

const WIDGET_ID = 'energy_flow_dash';
const EVENTS = {
  value: 'energy_update', // { deviceId, capability, value, ts }
  status: 'energy_status', // { deviceId, available, missing }
  today: 'energy_today', // { sourceId, inKwh, outKwh, inSource, outSource, date }
  split: 'energy_split', // { key, date, evKwh, evSolarKwh, batteryKwh, batterySolarKwh }
  voltage: 'energy_voltage', // { gridKey, current, max, maxAt }
  current: 'energy_current', // { gridKey, phases: [{ phase, amps }], max, maxPhase, maxAt }
};

const MAX_SOURCES_PER_INSTANCE = 15; // 12 device settings + margin
const MAX_AUTOCOMPLETE_RESULTS = 60;
const MAX_SOURCE_ID_LENGTH = 200;

// Widget instances re-subscribe every minute; this is only used for debug bookkeeping.
const INSTANCE_TTL_MS = 5 * 60 * 1000;
// Sources keep being listened to (so today's kWh stays correct while no dashboard is open)
// until no widget has asked for them for this long.
const SOURCE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const TICK_INTERVAL_MS = 60 * 1000;
// Every write ends up in Homey's flash storage. The app looks for changes every 15 minutes, and
// writes every change right after midnight and when the app stops.
const SAVE_INTERVAL_MS = 15 * 60 * 1000;
// These keys change at almost every save (a diagnostics report showed about 96 writes a day each),
// so the 15-minute save writes them at most once an hour. An app that is stopped without getting to
// save (a power cut) loses up to an hour of these. A stop that Homey announces loses nothing: the
// state also goes to a file then (lib/StopFile.js).
const HOURLY_SAVE_KEYS = new Set(['ledger', 'solarSplit', 'dayHistory', 'daySnapshots', 'dayGaps', 'powerPeaks', 'baseLoad', 'batteryNight']);
// A little under an hour, so a timer that fires a moment early does not wait 15 more minutes.
const HOURLY_SAVE_MS = 59 * 60 * 1000;
// The curves are drawn from these, so a lost hour shows as a hole: they are saved often, without
// relying on the save at stop.
const CURVE_SAVE_KEYS = new Set(['dayCurve', 'powerHistory', 'phaseHistory']);
const CURVE_SAVE_MS = 5 * 60 * 1000;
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
const IDLE_SILENT_MS = 6 * 60 * 60 * 1000; // the same for a device at rest, which may write nothing for hours
const MISSED_GRACE_MS = 60 * 1000; // time for an update to reach our listener
const MISSING_RETRY_MS = 5 * 60 * 1000; // look for a missing device again
const RECONNECT_MIN_INTERVAL_MS = 10 * 60 * 1000; // per device, unless forced
const EVENT_LOG_SETTING = 'eventLog';
const RECENT_EVENTS = 10; // shown on the settings page
const FLOW_SILENT = 'source_silent';
const FLOW_BACK = 'source_back';

// Flow cards and insights that follow one widget's devices (see lib/HomeSetup.js)
const FLOW_SURPLUS = 'solar_surplus';
const FLOW_EV_BATTERY = 'ev_from_battery';
// The card runs again after the battery's power to the EV was below this share of its limit.
const EV_BATTERY_REARM_RATIO = 0.8;
const FLOW_PEAK = 'peak_forecast';
const FLOW_VOLTAGE = 'voltage_high';
const FLOW_EXPORTING = 'is_exporting';
const FLOW_BATTERY_BELOW = 'battery_below';
const FLOW_SURPLUS_ABOVE = 'solar_surplus_above';
const FLOW_CAR_FROM_BATTERY = 'car_from_battery';
const FLOW_SELF_SUFFICIENCY = 'self_sufficiency_above';
const FLOW_PHASE = 'phase_current_high';
const FLOW_SOLAR_STOPPED = 'solar_stopped';
// "The home battery has stood still": below this (W, all followed batteries together) it counts as
// standing still, and the card runs again only after it has worked above BATTERY_WORKING_W.
const FLOW_BATTERY_IDLE = 'battery_idle';
const FLOW_BASE_LOAD = 'base_load_high';
const FLOW_NEW_RECORD = 'new_record';
const FLOW_WEEK_SUMMARY = 'week_summary';
// How many earlier nights the usual base load needs.
const BASE_USUAL_MIN_NIGHTS = 3;
const BATTERY_IDLE_W = 50;
const BATTERY_WORKING_W = 200;
// A battery at these levels has a reason to stand still: almost empty while the house buys power,
// or almost full while power goes out to the grid.
const BATTERY_EMPTY_PCT = 10;
const BATTERY_FULL_PCT = 95;
// With a reserve level set, a battery at most this much above it is almost empty.
const BATTERY_RESERVE_MARGIN_PCT = 2;
// "Without the grid" (idea 1): buying at most this much (W) is meter noise or a battery's control margin.
const OFF_GRID_W = 50;
const HOME_METER_DRIVER = 'home_meter';
const DAY_FIGURES_DRIVER = 'day_figures';
const CURRENT_SETTING = 'phaseCurrent';
// A current flow runs again after the current dropped this much below its limit.
const CURRENT_REARM_A = 2;
// The sun this far above the horizon (degrees) is enough for the panels to produce. Kept low:
// at 55–70° north the winter sun never gets much higher.
const SUN_UP_DEG = 3;
const FLOW_DAY_SUMMARY = 'day_summary';
const FLOW_CHARGE_DONE = 'charge_done';
// How old a charger's value may be and still count for the charging session.
const CHARGE_MAX_AGE_MS = 3 * 60 * 60 * 1000;
const HOME_SETUP_SETTING = 'homeSetup';
const PEAKS_SETTING = 'powerPeaks';
const VOLTAGE_SETTING = 'gridVoltage';
const HISTORY_SETTING = 'dayHistory';
const CHARGE_SETTING = 'chargeSession';
const CHARGE_LOG_SETTING = 'chargeLog';
const PERIOD_TOTALS_SETTING = 'periodTotals';
const BATTERY_NIGHT_SETTING = 'batteryNight';
const DAY_PEAKS_SETTING = 'dayPeaks';
const DAY_GAPS_SETTING = 'dayGaps';
const DAY_SNAPSHOTS_SETTING = 'daySnapshots';
// The home battery's capacity estimated from its charges (lib/BatteryCapacity.js). Changes only when a charge ends.
const CAPACITY_SETTING = 'capacityEstimates';
// The night going on for the base load (lib/BaseLoad.js). Changes only between 01:00 and 05:00.
const BASE_LOAD_SETTING = 'baseLoad';
const PHASE_HISTORY_SETTING = 'phaseHistory';
// Today's grid, solar and home curve for the Day Curve widget (lib/DayCurve.js).
const DAY_CURVE_SETTING = 'dayCurve';
const RECORDS_SETTING = 'records';
const BASE_ALARM_SETTING = 'baseAlarm';
const SUMMARY_DAY_SETTING = 'summaryDay';
// Which flow triggers have run already, so a restart doesn't run them again.
const FLOW_MEMORY_SETTING = 'flowMemory';
// When the app last saved while stopping. Read and cleared at start.
const STOPPED_SETTING = 'stoppedAt';
const FLOW_MONTH_SUMMARY = 'month_summary';
// The global flow tag with the amps left on the most loaded phase.
const FREE_CURRENT_TOKEN = 'free_current';
const FREE_CURRENT_TITLE = {
  en: 'Free current on the main fuse (A)',
  sv: 'Ledig ström på huvudsäkringen (A)',
  no: 'Ledig strøm på hovedsikringen (A)',
  da: 'Ledig strøm på hovedsikringen (A)',
  de: 'Freier Strom an der Hauptsicherung (A)',
  nl: 'Vrije stroom op de hoofdzekering (A)',
  fr: 'Courant disponible sur le disjoncteur principal (A)',
  es: 'Corriente libre en el fusible principal (A)',
  it: 'Corrente libera sul fusibile principale (A)',
  pl: 'Wolny prąd na bezpieczniku głównym (A)',
};
// Older phase values than this don't count for the free current.
const FREE_CURRENT_MAX_AGE_MS = 90 * 1000;
// A steady phase of a meter that writes a value only when it changes counts this long, but only
// while the same meter has reported another phase within FREE_CURRENT_MAX_AGE_MS.
const FREE_CURRENT_STEADY_MAX_AGE_MS = 5 * 60 * 1000;
const FREE_CURRENT_RAISE_MIN_MS = 10 * 1000;
const POWER_HISTORY_SETTING = 'powerHistory';
const EXPORTING_MIN_W = 10;
// Flows and peaks ignore a grid value older than this: grid meters report often.
const GRID_MAX_AGE_MS = 10 * 60 * 1000;
// A surplus flow runs again after the surplus has been below this share of its limit.
const SURPLUS_REARM_RATIO = 0.8;
// A forecast in the first minutes is only the current power, so wait a little.
const PEAK_MIN_ELAPSED_MS = 5 * 60 * 1000;
// A voltage flow runs again after the voltage dropped this much below its limit.
const VOLTAGE_REARM_V = 2;
const VOLTAGE_MIN_GAP_MS = 15 * 60 * 1000;
// Why a condition can't answer: it stops the flow with this message instead of guessing.
const NO_DATA = {
  en: 'HousePulse has no current value. Check that the HousePulse Live widget has a grid meter and the devices this card needs, and that they report.',
  sv: 'HousePulse har inget aktuellt värde. Kontrollera att widgeten HousePulse Live har en elmätare och de enheter kortet behöver, och att de rapporterar.',
  no: 'HousePulse har ingen fersk verdi. Sjekk at widgeten HousePulse Live har en strømmåler og enhetene kortet trenger, og at de rapporterer.',
  da: 'HousePulse har ingen aktuel værdi. Tjek, at widgetten HousePulse Live har en elmåler og de enheder, kortet kræver, og at de rapporterer.',
  de: 'HousePulse hat keinen aktuellen Wert. Prüfe, ob das Widget HousePulse Live einen Stromzähler und die benötigten Geräte hat und ob sie melden.',
  nl: 'HousePulse heeft geen actuele waarde. Controleer of de widget HousePulse Live een energiemeter en de benodigde apparaten heeft en of ze melden.',
  fr: 'HousePulse n\'a pas de valeur actuelle. Vérifiez que le widget HousePulse Live a un compteur de réseau et les appareils dont cette carte a besoin, et qu\'ils envoient des données.',
  es: 'HousePulse no tiene ningún valor actual. Comprueba que el widget HousePulse Live tenga un contador de red y los dispositivos que necesita esta tarjeta, y que informan.',
  it: 'HousePulse non ha un valore attuale. Controlla che il widget HousePulse Live abbia un contatore di rete e i dispositivi che questa scheda richiede, e che inviino dati.',
  pl: 'HousePulse nie ma bieżącej wartości. Sprawdź, czy widżet HousePulse Live ma licznik sieci i urządzenia, których potrzebuje ta karta, i czy one zgłaszają dane.',
};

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
  fr: {
    none: '— Aucun —',
    noneDescription: 'Retirer l\'appareil du widget',
    socOnly: 'Niveau de charge uniquement',
  },
  es: {
    none: '— Ninguno —',
    noneDescription: 'Quitar el dispositivo del widget',
    socOnly: 'Solo nivel de carga',
  },
  it: {
    none: '— Nessuno —',
    noneDescription: 'Rimuovi il dispositivo dal widget',
    socOnly: 'Solo livello di carica',
  },
  pl: {
    none: '— Brak —',
    noneDescription: 'Usuń urządzenie z widżetu',
    socOnly: 'Tylko poziom naładowania',
  },
};

// Widget setting id → role
const SETTING_ROLES = {
  grid_device: 'grid',
  solar_device: 'solar',
  solar_device_2: 'solar',
  other_device: 'other',
  ev_device: 'ev',
  ev_device_2: 'ev',
  car_device: 'car',
  battery_device: 'battery',
  battery_device_2: 'battery',
  home_device: 'home',
  extra_device: 'extra',
  extra2_device: 'extra2',
  voltage_device: 'voltage',
  current_device: 'current',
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
  HOURLY_SAVE_KEYS,
  HOURLY_SAVE_MS,
  CURVE_SAVE_KEYS,
  CURVE_SAVE_MS,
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
  IDLE_SILENT_MS,
  MISSED_GRACE_MS,
  MISSING_RETRY_MS,
  RECONNECT_MIN_INTERVAL_MS,
  EVENT_LOG_SETTING,
  RECENT_EVENTS,
  FLOW_SILENT,
  FLOW_BACK,
  FLOW_SURPLUS,
  FLOW_EV_BATTERY,
  FLOW_PEAK,
  FLOW_VOLTAGE,
  FLOW_EXPORTING,
  FLOW_BATTERY_BELOW,
  FLOW_SURPLUS_ABOVE,
  FLOW_CAR_FROM_BATTERY,
  FLOW_SELF_SUFFICIENCY,
  FLOW_PHASE,
  FLOW_SOLAR_STOPPED,
  FLOW_BATTERY_IDLE,
  BATTERY_IDLE_W,
  BATTERY_WORKING_W,
  BATTERY_EMPTY_PCT,
  BATTERY_FULL_PCT,
  BATTERY_RESERVE_MARGIN_PCT,
  OFF_GRID_W,
  HOME_METER_DRIVER,
  DAY_FIGURES_DRIVER,
  CURRENT_SETTING,
  CURRENT_REARM_A,
  SUN_UP_DEG,
  FLOW_DAY_SUMMARY,
  FLOW_CHARGE_DONE,
  CHARGE_MAX_AGE_MS,
  HOME_SETUP_SETTING,
  PEAKS_SETTING,
  VOLTAGE_SETTING,
  HISTORY_SETTING,
  CHARGE_SETTING,
  CHARGE_LOG_SETTING,
  PERIOD_TOTALS_SETTING,
  BATTERY_NIGHT_SETTING,
  DAY_PEAKS_SETTING,
  DAY_GAPS_SETTING,
  DAY_SNAPSHOTS_SETTING,
  CAPACITY_SETTING,
  BASE_LOAD_SETTING,
  PHASE_HISTORY_SETTING,
  DAY_CURVE_SETTING,
  RECORDS_SETTING,
  BASE_ALARM_SETTING,
  SUMMARY_DAY_SETTING,
  FLOW_MEMORY_SETTING,
  STOPPED_SETTING,
  FLOW_BASE_LOAD,
  FLOW_NEW_RECORD,
  FLOW_WEEK_SUMMARY,
  BASE_USUAL_MIN_NIGHTS,
  FLOW_MONTH_SUMMARY,
  FREE_CURRENT_TOKEN,
  FREE_CURRENT_TITLE,
  FREE_CURRENT_MAX_AGE_MS,
  FREE_CURRENT_STEADY_MAX_AGE_MS,
  FREE_CURRENT_RAISE_MIN_MS,
  POWER_HISTORY_SETTING,
  EXPORTING_MIN_W,
  GRID_MAX_AGE_MS,
  SURPLUS_REARM_RATIO,
  EV_BATTERY_REARM_RATIO,
  PEAK_MIN_ELAPSED_MS,
  VOLTAGE_REARM_V,
  VOLTAGE_MIN_GAP_MS,
  NO_DATA,
  DEBUG_ENABLED,
  DEBUG_STATUS_INTERVAL_MS,
  NONE_ID,
  LABELS,
  SETTING_ROLES,
};
