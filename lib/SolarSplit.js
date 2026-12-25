'use strict';

/**
 * Where today's energy came from, counted moment by moment:
 *   - self-sufficiency: share of the house's use (home + EV) covered by own solar
 *   - solar self-use:   share of the solar production not sold to the grid
 *   - charged from solar: share of the EV and home battery charging that was solar
 *
 * At every moment the energy flowing into the house comes from three supplies: solar
 * production, grid import and battery discharge. Every consumer (home, EV, battery charging,
 * export) gets the same mix (proportional split). The battery remembers how much of what it
 * holds came from solar, so its discharge brings that share along: a battery charged from the
 * grid at night does not count as solar the next day, one charged from the panels does.
 *
 *   solar share of the mix = (solar + discharge × battery's solar share) ÷ (solar + import + discharge)
 *
 * Counting per moment, instead of from the day's totals, keeps the figures right when a battery
 * trades with the grid (buys at night, sells later): that energy is bought and sold without
 * being used, which made the old "1 − bought ÷ consumption" collapse to 0 %.
 *
 * It also notes solar production while the sun is down. A hybrid inverter's own power and kWh
 * meter often include the battery, so a "solar" device that produces at night is a sign that
 * the wrong value was chosen.
 *
 * One entry per role configuration (which sources are grid, solar, EV and battery, plus the
 * sign settings), shared by widgets with the same devices. The app keeps counting while no
 * dashboard is open, like the kWh totals.
 */

// The energy mix is shared with the widget, so its "now" figures and these totals agree.
const { energyMix: mix, batteryOutput } = require('../widgets/energy_flow_dash/public/js/flow-logic');

const SPLIT_ROLES = ['grid', 'solar', 'ev', 'battery'];

// Gaps longer than this are not integrated (app restart, devices silent).
const MAX_INTEGRATION_GAP_MS = 10 * 60 * 1000;
// A source that hasn't reported for this long is ignored (its last value is unreliable).
// Generous, because many devices only report when the value changes.
const MAX_POWER_AGE_MS = 30 * 60 * 1000;
// Configurations no widget has shown for this long are dropped.
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
// Below this much counted energy in the battery, its solar share is not shown: too little to tell.
const BATTERY_SHARE_MIN_KWH = 0.5;
// What the battery is assumed to hold at most when its capacity isn't known. Charging losses make
// "charged − discharged" creep upwards over time; capping it keeps the solar share following recent
// days.
const BATTERY_STORE_MAX_KWH = 40;
// Production below this (W) at night is ignored (inverter standby readings).
const NIGHT_SOLAR_MIN_W = 50;

const MAX_SOURCES_PER_ROLE = 8;

function emptyTotals() {
  return {
    evKwh: 0,
    evSolarKwh: 0,
    batteryKwh: 0,
    batterySolarKwh: 0,
    batteryDischargedKwh: 0, // all of it went to the three places below
    batterySoldKwh: 0, // the battery's part of what went to the grid
    batteryEvKwh: 0, // its part of the EV charging
    batteryHomeKwh: 0, // the rest: the home
    useKwh: 0, // home + EV
    useSolarKwh: 0,
    solarKwh: 0,
    solarSoldKwh: 0,
    nightSolarKwh: 0,
  };
}

function emptyStore() {
  return { kwh: 0, solarKwh: 0 };
}

/** Is there any own production to count: solar or another source? */
function hasOwnProduction(config) {
  return Boolean(config.solar.length || (config.other && config.other.length));
}

/**
 * Validated, canonical configuration, or null when there is nothing to count: needs grid and
 * solar (just grid with `needsSolar: false`). EV and battery are optional.
 */
function normaliseConfig(raw, { needsSolar = true } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const config = { invert: { grid: false, battery: false } };
  for (const role of SPLIT_ROLES) {
    const ids = Array.isArray(raw[role]) ? raw[role] : [];
    config[role] = [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 256))]
      .sort()
      .slice(0, MAX_SOURCES_PER_ROLE);
  }
  if (raw.invert && typeof raw.invert === 'object') {
    config.invert.grid = raw.invert.grid === true;
    config.invert.battery = raw.invert.battery === true;
  }
  // Other own production (wind, micro-CHP): there only when chosen, so that the keys of the saved
  // totals of everyone without it stay the same.
  const other = [...new Set((Array.isArray(raw.other) ? raw.other : [])
    .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 256 && !config.solar.includes(id)))]
    .sort()
    .slice(0, MAX_SOURCES_PER_ROLE);
  if (other.length) config.other = other;
  if (!config.grid.length || (needsSolar && !hasOwnProduction(config))) return null;
  return config;
}

function configKey(config) {
  return JSON.stringify(config);
}

/**
 * Current role powers in W, normalised like the widget: grid > 0 import, battery > 0
 * charging, solar and EV positive. Returns null when the grid power is unknown, unless
 * `needsGrid` is false (for figures that do not depend on it).
 * `getPower(sourceId)` → { value, ts } (ts = when it was reported) or null.
 */
function rolePowers(config, getPower, now, { needsGrid = true } = {}) {
  const powers = {};
  for (const role of config.other ? [...SPLIT_ROLES, 'other'] : SPLIT_ROLES) {
    let total = null;
    for (const id of config[role]) {
      const p = getPower(id);
      if (!p || typeof p.value !== 'number' || !Number.isFinite(p.value)) continue;
      if (typeof p.ts === 'number' && now - p.ts > MAX_POWER_AGE_MS) continue;
      let w = p.value;
      if (role === 'grid' && config.invert.grid) w = -w;
      else if (role === 'battery' && config.invert.battery) w = -w;
      else if (role === 'solar' || role === 'other' || role === 'ev') w = Math.abs(w);
      total = (total || 0) + w;
    }
    powers[role] = total;
  }
  return needsGrid && powers.grid === null ? null : powers;
}

/** Solar share (0–1) of what flows into the house right now, with a battery holding no solar. */
function solarFraction(powers) {
  return mix(powers, 0).solarShare;
}

class SolarSplit {

  /**
   * @param {object} opts
   * @param {(now: number) => string} opts.today Local date (YYYY-MM-DD) for a timestamp.
   * @param {(now: number) => boolean} [opts.isNight] Whether the sun is down (for the night check).
   * @param {(config: object) => number|undefined} [opts.capacityOf] The battery's capacity in
   *   kWh for a configuration, when the user has entered it.
   * @param {object} [opts.data] Persisted state from toJSON().
   */
  constructor({
    today, isNight = () => false, startOfDay = null, capacityOf = () => undefined, data,
  }) {
    this.today = today;
    this.startOfDay = startOfDay; // optional: splits the interval that spans midnight
    this.isNight = isNight;
    this.capacityOf = capacityOf;
    // key -> { config, date, seenAt, totals, store, state }
    this.entries = new Map();
    if (data && typeof data === 'object') {
      for (const [key, saved] of Object.entries(data)) {
        const config = normaliseConfig(saved && saved.config);
        if (!config || configKey(config) !== key) continue;
        const store = saved.store && Number.isFinite(saved.store.kwh) && Number.isFinite(saved.store.solarKwh)
          ? { kwh: saved.store.kwh, solarKwh: saved.store.solarKwh } : emptyStore();
        this.entries.set(key, {
          config,
          date: typeof saved.date === 'string' ? saved.date : null,
          seenAt: Number.isFinite(saved.seenAt) ? saved.seenAt : 0,
          totals: { ...emptyTotals(), ...(saved.totals || {}) },
          store,
          state: null,
        });
      }
    }
  }

  /** Register a widget's roles. Returns the entry key, or null when there is nothing to count. */
  configure(rawConfig, now = Date.now()) {
    const config = normaliseConfig(rawConfig);
    if (!config) return null;
    const key = configKey(config);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        config, date: this.today(now), seenAt: now, totals: emptyTotals(), store: emptyStore(), state: null,
      };
      this.entries.set(key, entry);
    }
    entry.seenAt = now;
    return key;
  }

  /** All source ids used by any configuration. */
  sourceIds() {
    const ids = new Set();
    for (const { config } of this.entries.values()) {
      for (const role of [...SPLIT_ROLES, 'other']) (config[role] || []).forEach((id) => ids.add(id));
    }
    return ids;
  }

  /**
   * Integrate the previous powers up to now, then take the current ones. Call it whenever a
   * power value changes and periodically.
   */
  update(getPower, now = Date.now()) {
    const date = this.today(now);
    for (const entry of this.entries.values()) {
      let from = null; // where counting starts for the interval that spans midnight
      if (entry.date !== date) {
        entry.date = date;
        entry.totals = emptyTotals(); // the battery's contents carry over to the new day
        if (this.startOfDay) from = this.startOfDay(now);
      }

      const s = entry.state;
      if (s) {
        const gap = now - s.ts;
        // Only the part after midnight belongs to the new day.
        const dt = from === null ? gap : now - Math.max(s.ts, from);
        if (gap > 0 && gap <= MAX_INTEGRATION_GAP_MS) this.integrate(entry, s, (w) => (w * dt) / 3.6e9); // W·ms → kWh
      }

      const powers = rolePowers(entry.config, getPower, now);
      entry.state = powers ? {
        ...mix(powers, this.batteryShare(entry)),
        night: this.isNight(now),
        pv: Math.max(0, powers.solar || 0), // the night check is about solar only
        ts: now,
      } : null;
    }
  }

  integrate(entry, s, toKwh) {
    const t = entry.totals;
    const share = s.solarShare;
    t.evKwh += toKwh(s.car);
    t.evSolarKwh += toKwh(s.car * share);
    t.batteryKwh += toKwh(s.charge);
    t.batterySolarKwh += toKwh(s.charge * share);
    // Where the battery's output went (see batteryOutput()).
    if (s.supply > 0 && s.discharge > 0) {
      const out = batteryOutput(s);
      t.batteryDischargedKwh += toKwh(s.discharge);
      t.batterySoldKwh += toKwh(out.sold);
      t.batteryEvKwh += toKwh(out.ev);
      t.batteryHomeKwh += toKwh(out.home);
    }
    t.useKwh += toKwh(s.home + s.car);
    t.useSolarKwh += toKwh((s.home + s.car) * share);
    t.solarKwh += toKwh(s.sun);
    t.solarSoldKwh += toKwh(s.exp * share);
    if (s.night && s.pv >= NIGHT_SOLAR_MIN_W) t.nightSolarKwh += toKwh(s.pv);

    // The battery: what goes in brings the current mix, what comes out takes its average share.
    const store = entry.store;
    const outShare = this.batteryShare(entry);
    store.kwh += toKwh(s.charge - s.discharge);
    store.solarKwh += toKwh(s.charge * share - s.discharge * outShare);
    if (store.kwh <= 0 || store.solarKwh < 0) {
      store.solarKwh = Math.max(0, Math.min(store.solarKwh, store.kwh));
      store.kwh = Math.max(0, store.kwh);
    }
    const max = this.capacityOf(entry.config) || BATTERY_STORE_MAX_KWH;
    if (store.kwh > max) {
      store.solarKwh *= max / store.kwh;
      store.kwh = max;
    }
    store.solarKwh = Math.min(store.solarKwh, store.kwh);
  }

  /** The solar share (0–1) of what the battery holds. */
  batteryShare(entry) {
    const { kwh, solarKwh } = entry.store;
    return kwh > 0.05 ? Math.max(0, Math.min(1, solarKwh / kwh)) : 0;
  }

  /**
   * Today's figures for a key: the totals (kWh) plus `batterySolarShare` and `batteryShareKnown`
   * (whether enough has been counted into the battery to show that share), or null.
   */
  get(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    const battery = {
      batterySolarShare: this.batteryShare(entry),
      batteryShareKnown: entry.store.kwh >= BATTERY_SHARE_MIN_KWH,
    };
    if (entry.date !== this.today(now)) return { date: this.today(now), ...emptyTotals(), ...battery };
    return { date: entry.date, ...entry.totals, ...battery };
  }

  /** Drop configurations no widget has shown for a week. */
  prune(now = Date.now()) {
    for (const [key, entry] of [...this.entries]) {
      if (now - entry.seenAt > RETENTION_MS) this.entries.delete(key);
    }
  }

  toJSON() {
    const out = {};
    for (const [key, entry] of this.entries) {
      // Hour precision for seenAt: plenty for the retention, and fewer storage writes.
      out[key] = {
        config: entry.config,
        date: entry.date,
        seenAt: Math.floor(entry.seenAt / 3600000) * 3600000,
        totals: entry.totals,
        store: entry.store,
      };
    }
    return out;
  }

}

module.exports = SolarSplit;
module.exports.normaliseConfig = normaliseConfig;
module.exports.hasOwnProduction = hasOwnProduction;
module.exports.rolePowers = rolePowers;
module.exports.solarFraction = solarFraction;
module.exports.mix = mix;
module.exports.MAX_POWER_AGE_MS = MAX_POWER_AGE_MS;
module.exports.BATTERY_STORE_MAX_KWH = BATTERY_STORE_MAX_KWH;
