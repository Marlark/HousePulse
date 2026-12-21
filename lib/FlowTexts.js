'use strict';

/**
 * Ready-made sentences for the "summary" tag of the daily summary and charge session flow cards,
 * in Homey's language. Figures that are unknown are left out.
 */

const { MAX_GAP_MINUTES } = require('./Records');

const TEXTS = {
  en: {
    day: 'Yesterday', bought: 'bought {v}', sold: 'sold {v}', solar: 'solar {v}', selfSufficiency: 'self-sufficient {v}',
    ev: 'EV {v}', fromSolar: '{v} solar', batteryCharged: 'battery charged {v}', batteryFromGrid: '{v} from grid', batterySold: 'battery sold {v}',
    charge: 'The EV charged {kwh} in {time}', hours: '{h} h', minutes: '{m} min',
    recordSolar: 'Most solar in a day', recordSelf: 'Highest self-sufficiency', recordNoBuy: 'Most time without buying in a day',
    week: 'Last week',
    missingFor: 'values missing for {time}', partDay: 'not the whole day counted', incompleteDays: 'days with missing values: {n}',
  },
  sv: {
    day: 'I går', bought: 'köpt {v}', sold: 'sålt {v}', solar: 'sol {v}', selfSufficiency: 'självförsörjning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri laddat {v}', batteryFromGrid: '{v} från nätet', batterySold: 'batteri sålt {v}',
    charge: 'Bilen laddade {kwh} på {time}', hours: '{h} h', minutes: '{m} min',
    recordSolar: 'Mest sol på en dag', recordSelf: 'Högsta självförsörjning', recordNoBuy: 'Mest tid utan att köpa på en dag',
    week: 'Förra veckan',
    missingFor: 'värden saknas i {time}', partDay: 'inte hela dagen räknad', incompleteDays: 'dagar med saknade värden: {n}',
  },
  no: {
    day: 'I går', bought: 'kjøpt {v}', sold: 'solgt {v}', solar: 'sol {v}', selfSufficiency: 'selvforsyning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri ladet {v}', batteryFromGrid: '{v} fra nettet', batterySold: 'batteri solgt {v}',
    charge: 'Bilen ladet {kwh} på {time}', hours: '{h} t', minutes: '{m} min',
    recordSolar: 'Mest sol på en dag', recordSelf: 'Høyeste selvforsyning', recordNoBuy: 'Mest tid uten å kjøpe på en dag',
    week: 'Forrige uke',
    missingFor: 'verdier mangler i {time}', partDay: 'ikke hele dagen registrert', incompleteDays: 'dager med manglende verdier: {n}',
  },
  da: {
    day: 'I går', bought: 'købt {v}', sold: 'solgt {v}', solar: 'sol {v}', selfSufficiency: 'selvforsyning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri opladet {v}', batteryFromGrid: '{v} fra nettet', batterySold: 'batteri solgt {v}',
    charge: 'Bilen ladede {kwh} på {time}', hours: '{h} t', minutes: '{m} min',
    recordSolar: 'Mest sol på en dag', recordSelf: 'Højeste selvforsyning', recordNoBuy: 'Mest tid uden at købe på en dag',
    week: 'Sidste uge',
    missingFor: 'værdier mangler i {time}', partDay: 'ikke hele dagen talt', incompleteDays: 'dage med manglende værdier: {n}',
  },
  de: {
    day: 'Gestern', bought: 'bezogen {v}', sold: 'eingespeist {v}', solar: 'Solar {v}', selfSufficiency: 'Autarkie {v}',
    ev: 'Auto {v}', fromSolar: '{v} Solar', batteryCharged: 'Speicher geladen {v}', batteryFromGrid: '{v} aus dem Netz', batterySold: 'Speicher eingespeist {v}',
    charge: 'Das Auto hat {kwh} in {time} geladen', hours: '{h} Std.', minutes: '{m} Min.',
    recordSolar: 'Meiste Solarenergie an einem Tag', recordSelf: 'Höchste Eigenversorgung', recordNoBuy: 'Meiste Zeit ohne Bezug an einem Tag',
    week: 'Letzte Woche',
    missingFor: 'Werte fehlen für {time}', partDay: 'nicht der ganze Tag gezählt', incompleteDays: 'Tage mit fehlenden Werten: {n}',
  },
  nl: {
    day: 'Gisteren', bought: 'afgenomen {v}', sold: 'teruggeleverd {v}', solar: 'zon {v}', selfSufficiency: 'zelfvoorziening {v}',
    ev: 'auto {v}', fromSolar: '{v} zon', batteryCharged: 'batterij geladen {v}', batteryFromGrid: '{v} uit het net', batterySold: 'batterij teruggeleverd {v}',
    charge: 'De auto laadde {kwh} in {time}', hours: '{h} u', minutes: '{m} min',
    recordSolar: 'Meeste zon op een dag', recordSelf: 'Hoogste zelfvoorziening', recordNoBuy: 'Meeste tijd zonder afname op een dag',
    week: 'Vorige week',
    missingFor: 'waarden ontbreken gedurende {time}', partDay: 'niet de hele dag geteld', incompleteDays: 'dagen met ontbrekende waarden: {n}',
  },
  fr: {
    day: 'Hier',
    bought: 'acheté {v}',
    sold: 'vendu {v}',
    solar: 'solaire {v}',
    selfSufficiency: 'autosuffisance {v}',
    ev: 'voiture {v}',
    fromSolar: '{v} solaire',
    batteryCharged: 'batterie chargée {v}',
    batteryFromGrid: '{v} du réseau',
    batterySold: 'batterie vendue {v}',
    charge: 'La voiture a chargé {kwh} en {time}',
    hours: '{h} h',
    minutes: '{m} min',
    recordSolar: 'Plus de solaire en un jour', recordSelf: 'Autosuffisance maximale', recordNoBuy: 'Plus de temps sans achat en un jour',
    week: 'La semaine dernière',
    missingFor: 'valeurs manquantes pendant {time}', partDay: 'journée non comptée en entier', incompleteDays: 'jours avec des valeurs manquantes : {n}',
  },
  es: {
    day: 'Ayer',
    bought: 'comprado {v}',
    sold: 'vendido {v}',
    solar: 'solar {v}',
    selfSufficiency: 'autosuficiencia {v}',
    ev: 'coche {v}',
    fromSolar: '{v} solar',
    batteryCharged: 'batería cargada {v}',
    batteryFromGrid: '{v} de la red',
    batterySold: 'batería vendida {v}',
    charge: 'El coche cargó {kwh} en {time}',
    hours: '{h} h',
    minutes: '{m} min',
    recordSolar: 'Más solar en un día', recordSelf: 'Mayor autosuficiencia', recordNoBuy: 'Más tiempo sin comprar en un día',
    week: 'La semana pasada',
    missingFor: 'faltan valores durante {time}', partDay: 'no se contó el día entero', incompleteDays: 'días con valores que faltan: {n}',
  },
  it: {
    day: 'Ieri',
    bought: 'acquistato {v}',
    sold: 'venduto {v}',
    solar: 'solare {v}',
    selfSufficiency: 'autosufficienza {v}',
    ev: 'auto {v}',
    fromSolar: '{v} solare',
    batteryCharged: 'batteria caricata {v}',
    batteryFromGrid: '{v} dalla rete',
    batterySold: 'batteria venduta {v}',
    charge: 'L\'auto ha caricato {kwh} in {time}',
    hours: '{h} h',
    minutes: '{m} min',
    recordSolar: 'Più solare in un giorno', recordSelf: 'Massima autosufficienza', recordNoBuy: 'Più tempo senza prelievo in un giorno',
    week: 'La settimana scorsa',
    missingFor: 'valori mancanti per {time}', partDay: 'giorno non conteggiato per intero', incompleteDays: 'giorni con valori mancanti: {n}',
  },
  pl: {
    day: 'Wczoraj',
    bought: 'kupiono {v}',
    sold: 'sprzedano {v}',
    solar: 'fotowoltaika {v}',
    selfSufficiency: 'samowystarczalność {v}',
    ev: 'EV {v}',
    fromSolar: '{v} z fotowoltaiki',
    batteryCharged: 'bateria naładowana {v}',
    batteryFromGrid: '{v} z sieci',
    batterySold: 'bateria sprzedana {v}',
    charge: 'Samochód naładował {kwh} w ciągu {time}',
    hours: '{h} h',
    minutes: '{m} min',
    recordSolar: 'Najwięcej słońca w dniu', recordSelf: 'Najwyższa samowystarczalność', recordNoBuy: 'Najwięcej czasu bez pobierania w dniu',
    week: 'Zeszły tydzień',
    missingFor: 'brak wartości przez {time}', partDay: 'nie policzono całego dnia', incompleteDays: 'dni z brakującymi wartościami: {n}',
  },
};

// How much of the month the monthly summary covers.
const MONTH_DAYS = {
  en: '{days} of {all} days counted',
  sv: '{days} av {all} dagar räknade',
  no: '{days} av {all} dager talt',
  da: '{days} af {all} dage talt',
  de: '{days} von {all} Tagen gezählt',
  nl: '{days} van {all} dagen geteld',
  fr: '{days} jours comptés sur {all}',
  es: '{days} de {all} días contados',
  it: '{days} giorni contati su {all}',
  pl: 'policzone dni: {days} z {all}',
};

const known = (value) => typeof value === 'number' && Number.isFinite(value);

/** "3 h 20 min" in the texts' language. */
function duration(t, minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [
    hours ? t.hours.replace('{h}', hours) : null,
    rest || !hours ? t.minutes.replace('{m}', rest) : null,
  ].filter(Boolean).join(' ');
}

function formatters(language) {
  const lang = TEXTS[language] ? language : 'en';
  const t = TEXTS[lang];
  const one = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fill = (text, v) => text.replace('{v}', () => v);
  return {
    lang,
    t,
    fill,
    kwh: (value) => `${one.format(value)} kWh`,
    percent: (share) => `${Math.round(share * 100)} %`,
  };
}

/**
 * "Yesterday: bought 12.3 kWh, solar 8.0 kWh, …" from a history row (see lib/DayHistory.js).
 * `partial` (see isPartial there) says why the figures may be too low.
 */
function daySummary(row, language, { partial = false } = {}) {
  const {
    t, fill, kwh, percent,
  } = formatters(language);
  const parts = [];
  const add = (key, format) => { if (known(row[key])) parts.push(fill(t[key], format(row[key]))); };
  add('bought', kwh);
  add('sold', kwh);
  add('solar', kwh);
  add('selfSufficiency', percent);
  if (known(row.ev)) {
    const share = known(row.evSolarShare) ? ` (${fill(t.fromSolar, percent(row.evSolarShare))})` : '';
    parts.push(`${fill(t.ev, kwh(row.ev))}${share}`);
  }
  if (known(row.batteryCharged)) {
    const grid = known(row.batteryFromGrid) ? ` (${fill(t.batteryFromGrid, kwh(row.batteryFromGrid))})` : '';
    parts.push(`${fill(t.batteryCharged, kwh(row.batteryCharged))}${grid}`);
  }
  add('batterySold', kwh);
  let note = '';
  if (partial) {
    note = row.gapMinutes >= MAX_GAP_MINUTES ? t.missingFor.replace('{time}', duration(t, row.gapMinutes)) : t.partDay;
    note = ` (${note})`;
  }
  return `${t.day}: ${parts.join(', ')}${note}`;
}

/** "The EV charged 18.2 kWh in 3 h, 74 % solar". `solarShare` is null without solar panels. */
function chargeSummary({ kwh: energy, minutes, solarShare }, language) {
  const {
    t, fill, kwh, percent,
  } = formatters(language);
  const time = duration(t, minutes);
  const text = t.charge.replace('{kwh}', kwh(energy)).replace('{time}', time);
  return known(solarShare) ? `${text}, ${fill(t.fromSolar, percent(solarShare))}` : text;
}

/** "2026-11: bought 312.0 kWh, … (30 of 30 days)" for a month's totals (see lib/PeriodTotals.js). */
function monthSummary(month, totals, daysInMonth, language) {
  const {
    t, fill, kwh,
  } = formatters(language);
  const name = new Intl.DateTimeFormat(TEXTS[language] ? language : 'en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-15T12:00:00Z`));
  const parts = ['bought', 'sold', 'solar', 'ev'].filter((key) => known(totals[key])).map((key) => fill(t[key], kwh(totals[key])));
  const days = MONTH_DAYS[TEXTS[language] ? language : 'en'].replace('{days}', totals.days).replace('{all}', daysInMonth);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${parts.join(', ')} (${days})`;
}

/** The tags of the new record card: what was beaten and its value, in Homey's language. */
function recordText(kind, value, language) {
  const {
    t, lang, kwh, percent,
  } = formatters(language);
  if (kind === 'solar') return { record: t.recordSolar, value: kwh(value) };
  if (kind === 'self') return { record: t.recordSelf, value: percent(value) };
  const whole = Math.round(value);
  const time = [t.hours.replace('{h}', new Intl.NumberFormat(lang).format(Math.floor(whole / 60))), t.minutes.replace('{m}', whole % 60)];
  return { record: t.recordNoBuy, value: time.join(' ') };
}

/** "Last week: bought 72 kWh, …" from the week's totals (see sendWeekSummary). */
function weekSummary(totals, language) {
  const {
    t, lang, fill, kwh, percent,
  } = formatters(language);
  const parts = ['bought', 'sold', 'solar'].filter((key) => known(totals[key])).map((key) => fill(t[key], kwh(totals[key])));
  if (known(totals.ev)) {
    const share = known(totals.evSolarShare) ? ` (${fill(t.fromSolar, percent(totals.evSolarShare))})` : '';
    parts.push(`${fill(t.ev, kwh(totals.ev))}${share}`);
  }
  if (known(totals.selfSufficiency)) parts.push(fill(t.selfSufficiency, percent(totals.selfSufficiency)));
  const days = totals.days < 7 ? ` (${MONTH_DAYS[lang].replace('{days}', totals.days).replace('{all}', 7)})` : '';
  const missing = totals.incompleteDays > 0 ? `. ${t.incompleteDays.replace('{n}', totals.incompleteDays)}` : '';
  return `${t.week}: ${parts.join(', ')}${days}${missing}`;
}

module.exports = {
  weekSummary,
  recordText,
  daySummary, chargeSummary, monthSummary, TEXTS, MONTH_DAYS,
};
