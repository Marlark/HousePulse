/*
 * HousePulse – HousePulse Live widget logic.
 *
 * Pure functions with no DOM access, shared by the widget (window.FlowLogic) and the tests
 * (require). Keep it free of browser- or Node-only APIs.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlowLogic = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  // Roles with their own node in the flow. 'extra' and 'extra2' are optional big consumers (heat
  // pump, sauna, pool…) fed from Home, shown bottom right and bottom left.
  const NODE_ROLES = ['grid', 'solar', 'ev', 'battery', 'extra', 'extra2'];
  // Widget settings that feed each role. 'car' and 'home' have no node of their own:
  // the car's SoC is shown on the EV charger, the home meter drives the centre node.
  const ROLE_SETTINGS = {
    grid: ['grid_device'],
    solar: ['solar_device', 'solar_device_2'],
    other: ['other_device'], // wind, micro-CHP …: shown in the solar node, counted as own production
    ev: ['ev_device', 'ev_device_2'],
    battery: ['battery_device', 'battery_device_2'],
    car: ['car_device'],
    home: ['home_device'],
    extra: ['extra_device'],
    extra2: ['extra2_device'],
  };
  const ALL_ROLES = Object.keys(ROLE_SETTINGS);
  // Roles the app can suggest devices for. Home and the extra node are always the user's choice.
  const SUGGESTED_ROLES = ['grid', 'solar', 'ev', 'battery', 'car'];
  // "— None —" entry in the device pickers (see NONE_ID in lib/app/constants.js): means no device.
  const NONE_ID = '__none__';

  const IDLE_THRESHOLD_W = 10;
  const HOME_CALC_WARNING_W = -100;
  // "≈" is shown when an estimated (integrated) direction contributed at least this much.
  const APPROXIMATE_MIN_KWH = 0.005;
  // Solar production while the sun is down (kWh today) before the widget says the solar value
  // most likely includes the battery.
  const SOLAR_AT_NIGHT_KWH = 0.5;

  const sum = (values) => values.reduce((a, b) => a + b, 0);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  /* ---------------- Choosing sources ---------------- */

  function isSet(settings, key) {
    return Boolean(settings[key] && settings[key].id);
  }

  /**
   * Roles the user hasn't touched (no device and no "None" in any of the role's settings).
   * Those use the app's suggestions; every other role uses the settings as they are.
   */
  function autoRoles(settings) {
    return SUGGESTED_ROLES.filter((role) => !ROLE_SETTINGS[role].some((key) => isSet(settings, key)));
  }

  /**
   * Decide which sources each role shows.
   * @param {object} settings Widget settings ({ grid_device: { id, name }, ... })
   * @param {object|null} suggestion Result of GET /suggest ({ roles: { grid: [{ id, name }] } })
   * @returns {{ roles: Object<string, {id: string, name: ?string}[]>, autoUsedRoles: string[] }}
   */
  function pickSources(settings, suggestion) {
    const auto = autoRoles(settings);
    const roles = {};
    const autoUsedRoles = [];

    for (const role of ALL_ROLES) {
      const picked = auto.includes(role)
        ? ((suggestion && suggestion.roles && suggestion.roles[role]) || [])
        : ROLE_SETTINGS[role].map((key) => settings[key]);

      // The same device in both extra fields counts once (it would be taken off Home twice).
      // The other production is never counted as solar too, also when the app suggests it as solar.
      let taken = [];
      if (role === 'extra2') taken = roles.extra.map((item) => item.id);
      else if (role === 'solar' && isSet(settings, 'other_device')) taken = [settings.other_device.id];
      const seen = new Set(taken);
      // The same device as a whole and as one of its values would be counted twice.
      const overlaps = (id) => taken.some((other) => id === other || id.startsWith(`${other}|`) || other.startsWith(`${id}|`));
      roles[role] = [];
      for (const item of picked) {
        const id = item && typeof item === 'object' ? item.id : null;
        if (!id || id === NONE_ID || seen.has(id) || overlaps(id)) continue;
        seen.add(id);
        roles[role].push({ id, name: item.name || null });
      }
      if (auto.includes(role) && roles[role].length) autoUsedRoles.push(role);
    }
    return { roles, autoUsedRoles };
  }

  /* ---------------- Per-role aggregation ---------------- */

  /** Normalised sign: grid +import/-export, battery +charging/-discharging, others positive. */
  function normalise(role, watts, invert = {}) {
    if (role === 'grid') return invert.grid ? -watts : watts;
    if (role === 'battery') return invert.battery ? -watts : watts;
    return Math.abs(watts);
  }

  /** A non-idle power value that hasn't been reported for longer than staleMs. */
  function isStale(source, now, staleMs) {
    return staleMs > 0
      && source.powerTs !== null && source.powerTs !== undefined
      && now - source.powerTs > staleMs
      && Math.abs(source.power) >= IDLE_THRESHOLD_W;
  }

  /**
   * Whether one of these sources should have a power value but has no current one, so a figure
   * worked out from them would count it as 0. A source chosen only for its charge level has none.
   */
  function lacksPower(list, now, staleMs = 0) {
    return list.some((s) => !(s.hasSoc && !s.hasPower)
      && (s.missing || !s.available || s.power === null || isStale(s, now, staleMs)));
  }

  /**
   * Combine the sources of one role into what the widget shows.
   * @param {string} role
   * @param {object[]} list Source states ({ missing, available, hasPower, power, powerTs, hasSoc, soc, name })
   */
  function aggregateRole(role, list, { now, staleMs = 0, invert = {} } = {}) {
    const live = list.filter((s) => !s.missing && s.available);
    const powered = live.filter((s) => s.hasPower && s.power !== null);
    const fresh = powered.filter((s) => !isStale(s, now, staleMs));
    const stale = powered.filter((s) => isStale(s, now, staleMs));
    const socs = live.filter((s) => s.hasSoc && s.soc !== null).map((s) => s.soc);
    const allMissing = list.length > 0 && list.every((s) => s.missing);

    return {
      configured: list.length > 0,
      allMissing,
      allOffline: list.length > 0 && live.length === 0 && !allMissing,
      hasPower: list.some((s) => s.hasPower),
      power: fresh.length ? sum(fresh.map((s) => normalise(role, s.power, invert))) : null,
      // Only "stale" when nothing fresh is left to show.
      staleSince: fresh.length === 0 && stale.length ? Math.min(...stale.map((s) => s.powerTs)) : null,
      soc: socs.length ? sum(socs) / socs.length : null,
      names: list.map((s) => s.name).filter(Boolean),
    };
  }

  /**
   * Status text key for a node: notSet, missing, offline, lastSeen, idle, import, export,
   * producing, charging, discharging, consuming.
   */
  function statusKey(role, info, watts) {
    if (!info.configured) return 'notSet';
    if (info.allMissing) return 'missing';
    if (info.allOffline) return 'offline';
    if (info.staleSince !== null) return 'lastSeen';
    if (watts === null || Math.abs(watts) < IDLE_THRESHOLD_W) return 'idle';
    switch (role) {
      case 'grid': return watts > 0 ? 'import' : 'export';
      case 'solar': return 'producing';
      case 'ev': return 'charging';
      case 'battery': return watts > 0 ? 'charging' : 'discharging';
      case 'extra':
      case 'extra2': return 'consuming';
      default: return 'idle';
    }
  }

  /** true = energy moving toward Home, false = away from Home, null = no flow. */
  function towardHome(role, watts) {
    if (watts === null || Math.abs(watts) < IDLE_THRESHOLD_W) return null;
    switch (role) {
      case 'grid': return watts > 0;
      case 'solar': return true;
      case 'battery': return watts < 0;
      case 'ev': return false;
      case 'extra':
      case 'extra2': return false;
      default: return null;
    }
  }

  /** Today's kWh for a role as { in, out, approximate }, or null when there is no data yet. */
  function aggregateToday(role, list, invert = {}) {
    const withData = list.filter((s) => !s.missing && s.today);
    if (!withData.length) return null;
    const flip = (role === 'grid' && invert.grid) || (role === 'battery' && invert.battery);

    let inKwh = 0;
    let outKwh = 0;
    let approximate = false;
    for (const { today } of withData) {
      // Named kWh meters (imported/exported, charged/discharged) are right regardless of the
      // power sign. Only integrated directions follow the sign, so only those are flipped.
      // When one direction is a meter and the other integrated, the integrated one measured
      // the wrong direction and is unknown.
      const inMeter = today.inSource === 'meter';
      const outMeter = today.outSource === 'meter';
      const part = (meter, ownKwh, otherMeter, otherKwh) => {
        if (!flip || meter) return { kwh: ownKwh, integrated: !meter };
        if (otherMeter) return { kwh: 0, integrated: false };
        return { kwh: otherKwh, integrated: true };
      };
      const pin = part(inMeter, today.inKwh, outMeter, today.outKwh);
      const pout = part(outMeter, today.outKwh, inMeter, today.inKwh);
      inKwh += pin.kwh;
      outKwh += pout.kwh;
      if ((pin.integrated && pin.kwh >= APPROXIMATE_MIN_KWH)
        || (pout.integrated && pout.kwh >= APPROXIMATE_MIN_KWH)) approximate = true;
    }
    return { in: inKwh, out: outKwh, approximate };
  }

  /* ---------------- Battery ---------------- */

  // Below this power the time would be a wild guess; beyond a day it says nothing.
  const ETA_MIN_W = 100;
  const ETA_MAX_MINUTES = 24 * 60;

  /**
   * When the battery is full or empty at the power it has now: { full, minutes }, or null. `soc` in %,
   * `watts` + charging, `capacity` in kWh. Empty means down to the reserve level, if one is set.
   */
  function batteryEta(soc, watts, capacity, reserve = 0) {
    if (soc === null || watts === null || !(capacity > 0) || Math.abs(watts) < ETA_MIN_W) return null;
    const full = watts > 0;
    const percent = full ? 100 - soc : soc - (reserve > 0 ? reserve : 0);
    if (!(percent >= 1)) return null;
    const minutes = Math.round(((percent / 100) * capacity * 1000 / Math.abs(watts)) * 60);
    return minutes <= ETA_MAX_MINUTES ? { full, minutes } : null;
  }

  /* ---------------- Home and self-sufficiency ---------------- */

  /**
   * Calculated home consumption in W (may be negative when a sign is wrong), or null
   * without a grid value. In: grid import + solar + battery discharge; out: battery charge + EV.
   */
  function calcHome(powers) {
    if (powers.grid === null || powers.grid === undefined) return null;
    return powers.grid + (powers.solar || 0) + (powers.other || 0) - (powers.battery || 0) - (powers.ev || 0);
  }

  /**
   * What the Home node shows when extra consumers are shown separately: the rest of the house.
   * `total` is the whole home consumption (measured or calculated), which includes the extra
   * consumers, since they are fed from Home. Give the power of each of them; one without a value
   * takes nothing off.
   */
  function homeRest(total, ...extraPowers) {
    if (total === null || total === undefined) return null;
    return Math.max(0, total - extraPowers.reduce((sum, power) => sum + Math.max(0, power || 0), 0));
  }

  /**
   * For a persistently negative calculated consumption: which single sign setting would make
   * it plausible? 'grid', 'battery' or 'unknown'.
   */
  function signHintKind(raw, powers) {
    const fixedByGrid = raw - 2 * powers.grid >= HOME_CALC_WARNING_W;
    const fixedByBattery = powers.battery !== null && powers.battery !== undefined
      && Math.abs(powers.battery) >= IDLE_THRESHOLD_W
      && raw + 2 * powers.battery >= HOME_CALC_WARNING_W;
    if (fixedByGrid && !fixedByBattery) return 'grid';
    if (fixedByBattery && !fixedByGrid) return 'battery';
    return 'unknown';
  }

  /*
   * Self-sufficiency and solar self-use are counted with one energy mix: at every moment the
   * energy flowing into the house comes from solar, grid import and battery discharge, and every
   * consumer (home, EV, battery charging, export) gets the same mix. A battery brings the solar
   * share of what it holds (the app keeps track of it, see lib/SolarSplit.js), so energy bought
   * at night and stored does not count as own energy.
   */

  /**
   * The energy mix right now from role powers (W): the flows and `solarShare`, the solar part
   * (0–1) of what flows into the house. `batteryShare` is the solar share of the battery's contents.
   */
  // `solar` in the mix and in the totals means all own production: solar and `other`.
  function energyMix({
    grid, solar, other, ev, battery,
  }, batteryShare = 0) {
    const sun = Math.max(0, solar || 0) + Math.max(0, other || 0);
    const imp = Math.max(0, grid || 0);
    const exp = Math.max(0, -(grid || 0));
    const charge = Math.max(0, battery || 0);
    const discharge = Math.max(0, -(battery || 0));
    const car = Math.max(0, ev || 0);
    const supply = sun + imp + discharge;
    const solarShare = supply > 0 ? Math.min(1, (sun + discharge * clamp01(batteryShare || 0)) / supply) : 0;
    return {
      sun, imp, exp, charge, discharge, car, supply, solarShare,
      home: Math.max(0, supply - charge - car - exp),
    };
  }

  /**
   * Where the battery's output goes right now (W), from an energyMix(). Export and the EV get the
   * same mix as every other consumer; the home gets the rest, so the three add up to the output,
   * also when the meters don't (more going out than coming in).
   */
  function batteryOutput({
    supply, discharge, exp, car,
  }) {
    if (!(supply > 0 && discharge > 0)) return { sold: 0, ev: 0, home: 0 };
    const sold = Math.min(discharge, (exp * discharge) / supply);
    const ev = Math.min(discharge - sold, (car * discharge) / supply);
    return { sold, ev, home: Math.max(0, discharge - sold - ev) };
  }

  /** Self-sufficiency now: share (0–1) of the house's use (home + EV) covered by solar, or null. */
  function selfSufficiencyNow(powers, batteryShare = 0) {
    if (powers.grid === null || powers.grid === undefined) return null;
    const m = energyMix(powers, batteryShare);
    if (m.home + m.car < IDLE_THRESHOLD_W) return null;
    return m.solarShare;
  }

  /**
   * How much of a consumer's power (W) is solar right now: with one energy mix, every consumer
   * gets the same share. null without a grid value, or when the consumer or its solar part is idle.
   */
  function solarPart(powers, batteryShare, watts) {
    if (powers.grid === null || powers.grid === undefined) return null;
    if (!(watts >= IDLE_THRESHOLD_W)) return null;
    const part = watts * energyMix(powers, batteryShare).solarShare;
    return part >= IDLE_THRESHOLD_W ? part : null;
  }

  /**
   * Colours for a connector's `count` flow dots by where the power comes from: the solar share of
   * them 'solar' (rounded, so a very small share colours none), the rest the larger other source,
   * 'grid' or 'battery'.
   */
  function dotSources(powers, batteryShare, count) {
    const m = energyMix(powers, batteryShare);
    const solarDots = Math.round(m.solarShare * count);
    const other = m.discharge * (1 - clamp01(batteryShare || 0)) > m.imp ? 'battery' : 'grid';
    return Array.from({ length: count }, (_, i) => (i < solarDots ? 'solar' : other));
  }

  /** Self-sufficiency today from the app's totals (see lib/SolarSplit.js), or null. */
  function selfSufficiencyToday(totals) {
    if (!totals || !(totals.useKwh >= 0.1)) return null;
    return clamp01(totals.useSolarKwh / totals.useKwh);
  }

  /** Solar self-use now: share (0–1) of the solar production not sold, or null. */
  function selfConsumptionNow(powers, batteryShare = 0) {
    if (powers.grid === null || powers.grid === undefined) return null;
    const m = energyMix(powers, batteryShare);
    if (m.sun < IDLE_THRESHOLD_W) return null;
    return clamp01(1 - (m.exp * m.solarShare) / m.sun);
  }

  /** Solar self-use today from the app's totals, or null. */
  function selfConsumptionToday(totals) {
    if (!totals || !(totals.solarKwh >= 0.1)) return null;
    return clamp01(1 - totals.solarSoldKwh / totals.solarKwh);
  }

  /**
   * The solar device reported production while the sun was down: its value most likely
   * includes the battery (common for a hybrid inverter's own power and kWh meter).
   */
  function solarAtNight(totals) {
    return Boolean(totals && totals.nightSolarKwh >= SOLAR_AT_NIGHT_KWH);
  }

  /* ---------------- Node details: the last 24 hours ---------------- */

  /**
   * A role's power curve from its sources' curves (same length, W or null): summed and
   * sign-normalised like the live value. A point without any value is null.
   */
  function roleCurve(role, curves, invert = {}) {
    if (!curves.length) return null;
    return curves[0].map((_, i) => {
      const values = curves.map((curve) => curve[i]).filter((v) => v !== null && v !== undefined);
      return values.length ? sum(values.map((v) => normalise(role, v, invert))) : null;
    });
  }

  /**
   * The Home node's calculated curve from the role curves. A role that is null is not set up; a
   * point where a set-up role has no value is unknown rather than counted as 0. With extra
   * consumers, the curve is the rest of the house, like the Home node: where an extra consumer
   * has no value, nothing is taken off for it.
   */
  function homeCurve({
    grid, solar = null, other = null, ev = null, battery = null, extra = null, extra2 = null,
  }) {
    if (!grid) return null;
    return grid.map((_, i) => {
      const at = (curve) => (curve ? curve[i] : 0);
      if ([grid, solar, other, ev, battery].some((curve) => at(curve) === null)) return null;
      const total = Math.max(0, calcHome({
        grid: at(grid), solar: at(solar), other: at(other), ev: at(ev), battery: at(battery),
      }));
      return extra || extra2 ? homeRest(total, at(extra), at(extra2)) : total;
    });
  }

  /* ---------------- Animation ---------------- */

  /** Seconds for one dot to cross a connector: faster for higher power. */
  function flowDuration(watts) {
    const kw = Math.min(Math.abs(watts) / 1000, 11);
    return Math.max(0.6, 2.8 - Math.log2(1 + kw) * 0.6);
  }

  /** Connector thickness in px: 2 px when idle-ish, up to 6 px around 7 kW and above. */
  function flowWeight(watts) {
    const kw = Math.abs(watts) / 1000;
    return 2 + Math.min(4, Math.log2(1 + kw) * 1.4);
  }

  return {
    NODE_ROLES,
    ROLE_SETTINGS,
    ALL_ROLES,
    SUGGESTED_ROLES,
    NONE_ID,
    IDLE_THRESHOLD_W,
    HOME_CALC_WARNING_W,
    toNumber,
    autoRoles,
    pickSources,
    batteryEta,
    normalise,
    isStale,
    lacksPower,
    aggregateRole,
    statusKey,
    towardHome,
    aggregateToday,
    calcHome,
    homeRest,
    roleCurve,
    homeCurve,
    signHintKind,
    energyMix,
    batteryOutput,
    solarPart,
    dotSources,
    selfSufficiencyNow,
    selfSufficiencyToday,
    selfConsumptionNow,
    selfConsumptionToday,
    solarAtNight,
    flowDuration,
    flowWeight,
  };
}));
