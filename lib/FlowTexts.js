'use strict';

/**
 * Ready-made sentences for the "summary" tag of the daily summary and charge session flow cards,
 * in Homey's language. Figures that are unknown are left out.
 */

const TEXTS = {
  en: {
    day: 'Yesterday', bought: 'bought {v}', sold: 'sold {v}', solar: 'solar {v}', selfSufficiency: 'self-sufficient {v}',
    ev: 'EV {v}', fromSolar: '{v} solar', batteryCharged: 'battery charged {v}', batteryFromGrid: '{v} from grid', batterySold: 'battery sold {v}',
    charge: 'The EV charged {kwh} in {time}', hours: '{h} h', minutes: '{m} min',
  },
  sv: {
    day: 'I går', bought: 'köpt {v}', sold: 'sålt {v}', solar: 'sol {v}', selfSufficiency: 'självförsörjning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri laddat {v}', batteryFromGrid: '{v} från nätet', batterySold: 'batteri sålt {v}',
    charge: 'Bilen laddade {kwh} på {time}', hours: '{h} h', minutes: '{m} min',
  },
  no: {
    day: 'I går', bought: 'kjøpt {v}', sold: 'solgt {v}', solar: 'sol {v}', selfSufficiency: 'selvforsyning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri ladet {v}', batteryFromGrid: '{v} fra nettet', batterySold: 'batteri solgt {v}',
    charge: 'Bilen ladet {kwh} på {time}', hours: '{h} t', minutes: '{m} min',
  },
  da: {
    day: 'I går', bought: 'købt {v}', sold: 'solgt {v}', solar: 'sol {v}', selfSufficiency: 'selvforsyning {v}',
    ev: 'bil {v}', fromSolar: '{v} sol', batteryCharged: 'batteri opladet {v}', batteryFromGrid: '{v} fra nettet', batterySold: 'batteri solgt {v}',
    charge: 'Bilen ladede {kwh} på {time}', hours: '{h} t', minutes: '{m} min',
  },
  de: {
    day: 'Gestern', bought: 'bezogen {v}', sold: 'eingespeist {v}', solar: 'Solar {v}', selfSufficiency: 'Autarkie {v}',
    ev: 'Auto {v}', fromSolar: '{v} Solar', batteryCharged: 'Speicher geladen {v}', batteryFromGrid: '{v} aus dem Netz', batterySold: 'Speicher eingespeist {v}',
    charge: 'Das Auto hat {kwh} in {time} geladen', hours: '{h} Std.', minutes: '{m} Min.',
  },
  nl: {
    day: 'Gisteren', bought: 'afgenomen {v}', sold: 'teruggeleverd {v}', solar: 'zon {v}', selfSufficiency: 'zelfvoorziening {v}',
    ev: 'auto {v}', fromSolar: '{v} zon', batteryCharged: 'batterij geladen {v}', batteryFromGrid: '{v} uit het net', batterySold: 'batterij teruggeleverd {v}',
    charge: 'De auto laadde {kwh} in {time}', hours: '{h} u', minutes: '{m} min',
  },
};

const known = (value) => typeof value === 'number' && Number.isFinite(value);

function formatters(language) {
  const lang = TEXTS[language] ? language : 'en';
  const t = TEXTS[lang];
  const one = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fill = (text, v) => text.replace('{v}', () => v);
  return {
    t,
    fill,
    kwh: (value) => `${one.format(value)} kWh`,
    percent: (share) => `${Math.round(share * 100)} %`,
  };
}

/** "Yesterday: bought 12.3 kWh, solar 8.0 kWh, …" from a history row (see lib/DayHistory.js). */
function daySummary(row, language) {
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
  return `${t.day}: ${parts.join(', ')}`;
}

/** "The EV charged 18.2 kWh in 3 h, 74 % solar". `solarShare` is null without solar panels. */
function chargeSummary({ kwh: energy, minutes, solarShare }, language) {
  const {
    t, fill, kwh, percent,
  } = formatters(language);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const time = [
    hours ? t.hours.replace('{h}', hours) : null,
    rest || !hours ? t.minutes.replace('{m}', rest) : null,
  ].filter(Boolean).join(' ');
  const text = t.charge.replace('{kwh}', kwh(energy)).replace('{time}', time);
  return known(solarShare) ? `${text}, ${fill(t.fromSolar, percent(solarShare))}` : text;
}

module.exports = { daySummary, chargeSummary };
