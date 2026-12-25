'use strict';

/**
 * Tracks today's energy (kWh) per device, in two directions:
 *   in  = energy while measure_power is positive (grid import, solar production,
 *         EV charging, battery charging)
 *   out = energy while measure_power is negative (grid export, battery discharging)
 *
 * For each direction the ledger prefers a cumulative meter capability (accurate, and it
 * survives app restarts because the midnight baseline is persisted). Without one it
 * integrates measure_power over time, holding the last value between reports (at most
 * MAX_HELD_MS).
 */

// First match wins. Totals in kWh, increasing over time.
const IN_METERS = ['meter_power.imported', 'meter_power.import', 'meter_power.charged', 'meter_power'];
const OUT_METERS = ['meter_power.exported', 'meter_power.export', 'meter_power.discharged', 'meter_power.returned'];

// Gaps longer than this (e.g. app restart, device silent) are not integrated: we can't
// know what happened in between.
const MAX_INTEGRATION_GAP_MS = 10 * 60 * 1000;

// A reported power is held and added up at most this long. Many devices only report changes, so
// the limit is long; without one a device that stops reporting would count on for ever.
const MAX_HELD_MS = 2 * 60 * 60 * 1000;

// Meter sanity limits. Meters only count up, but integrations sometimes report a slightly
// lower value (rounding, two registers with different precision) or a bogus one (0 after a
// failed read). Such readings must never wipe or inflate today's total.
// - A drop smaller than this is noise: the reading is ignored.
const METER_NOISE_KWH = 1;
// - An increase faster than this is impossible for a home (and the jump back after a bogus
//   reading): it is not counted. kW, plus a fixed allowance for meters that report rarely.
const METER_MAX_KW = 250;
const METER_MAX_JUMP_SLACK_KWH = 1;

const DIRECTIONS = ['in', 'out'];

// Less than this is lost in the rounding of a day's row, so it is not worth a save.
const LATE_MIN_KWH = 0.0005;

/** The next meter reading is where counting starts from. */
function forgetReading(d) {
  d.last = null;
  d.lastTs = null;
  d.pending = null;
}

/** Until when the held power counts (see MAX_HELD_MS). */
function heldUntil({ ts, reportedAt }) {
  return (reportedAt ?? ts) + MAX_HELD_MS;
}

function emptyDirection() {
  // last/lastTs: the previous meter reading. pending: set at midnight, so the next reading
  // only counts the part of its increase that falls after midnight. recorded (set by
  // markRecorded): the kWh the day's row in the history got last.
  return {
    kwh: 0, last: null, lastTs: null, pending: null,
  };
}

// Building an Intl.DateTimeFormat is slow, and every power report asks for the date several
// times: one formatter per time zone and kind is made once and kept.
const formatters = new Map();
function formatter(kind, timeZone, options) {
  const key = `${kind}|${timeZone}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(kind === 'date' ? 'sv-SE' : 'en-GB', { timeZone, ...options });
    formatters.set(key, format);
  }
  return format;
}

/** The wall clock in the given timezone: { hour, minute, second }. */
function clockTime(now, timeZone) {
  const parts = formatter('time', timeZone, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** Timestamp of the most recent local midnight in the given timezone. */
function startOfDay(now, timeZone) {
  try {
    const { hour, minute, second } = clockTime(now, timeZone);
    return now - ((hour * 3600 + minute * 60 + second) * 1000 + (now % 1000));
  } catch (err) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
}

class EnergyLedger {

  /**
   * @param {object} opts
   * @param {() => string} opts.getTimezone IANA timezone used to decide when "today" starts.
   * @param {(deviceId: string, dir: 'in'|'out', kwh: number, date: string) => void} [opts.onLate]
   *   Energy of a day that ended which its history row does not have: meter energy from before
   *   midnight first reported after it, or what was counted after the row was last written.
   * @param {object} [opts.data] Previously persisted state from toJSON().
   */
  constructor({ getTimezone, onLate = () => {}, data }) {
    this.getTimezone = getTimezone;
    this.onLate = onLate;
    this.entries = new Map();

    if (data && typeof data === 'object') {
      for (const [deviceId, entry] of Object.entries(data)) {
        if (entry && entry.date && entry.in && entry.out) {
          // Held power is not restored: the gap since shutdown is unknown.
          this.entries.set(deviceId, { ...entry, power: { value: null, ts: null } });
        }
      }
    }
  }

  static pickMeters(capabilities = []) {
    return {
      in: IN_METERS.find((cap) => capabilities.includes(cap)) || null,
      out: OUT_METERS.find((cap) => capabilities.includes(cap)) || null,
    };
  }

  /** The most recent local midnight in Homey's timezone. */
  startOfDay(now = Date.now()) {
    return startOfDay(now, this.getTimezone());
  }

  /** Local calendar date (YYYY-MM-DD) in Homey's timezone. */
  today(now = Date.now()) {
    try {
      return formatter('date', this.getTimezone()).format(new Date(now));
    } catch (err) {
      return new Date(now).toISOString().slice(0, 10);
    }
  }

  /**
   * Create or update the entry for a device. Today's total is always kept: right after a restart a
   * device may not have its meters yet, because its app is still setting it up. Only the last
   * reading is dropped when another meter takes over, as the two can't be compared.
   */
  configure(deviceId, meters) {
    let entry = this.entries.get(deviceId);
    if (!entry) {
      entry = {
        date: this.today(),
        meters: { in: null, out: null },
        in: emptyDirection(),
        out: emptyDirection(),
        power: { value: null, ts: null },
      };
      this.entries.set(deviceId, entry);
    }
    for (const dir of DIRECTIONS) {
      if (entry.meters[dir] === meters[dir]) continue;
      const d = entry[dir];
      // The meter the last reading is from, also remembered while the device is without it.
      const known = entry.meters[dir] || d.meter || null;
      entry.meters[dir] = meters[dir];
      delete d.meter;
      if (!meters[dir]) {
        if (known) d.meter = known;
      } else if (known !== meters[dir]) {
        forgetReading(d);
      }
    }
    return entry;
  }

  remove(deviceId) {
    this.entries.delete(deviceId);
  }

  /** The history row of `date` was just written from these totals (see rollover). */
  markRecorded(date) {
    for (const entry of this.entries.values()) {
      if (entry.date !== date) continue;
      for (const dir of DIRECTIONS) entry[dir].recorded = entry[dir].kwh;
    }
  }

  /**
   * Reset today's totals when the date has changed. For meters, the increase between the last
   * reading before midnight and the first one after is split linearly at midnight. This stays
   * correct when the app was off over midnight, instead of counting the energy between
   * shutdown and midnight as today's.
   *
   * What the ended day counted after its row was last written (up to a minute) is reported with
   * onLate, or it would be lost with the reset.
   */
  rollover(deviceId, entry, now) {
    const date = this.today(now);
    if (entry.date === date) return;

    const ended = entry.date;
    const midnight = startOfDay(now, this.getTimezone());
    // Held power up to midnight still belongs to the day that ended.
    const { value, ts } = entry.power;
    if (value !== null && ts !== null && ts < midnight && now - ts <= MAX_INTEGRATION_GAP_MS) {
      const dir = value >= 0 ? 'in' : 'out';
      const dt = Math.max(0, Math.min(midnight, heldUntil(entry.power)) - ts);
      if (!entry.meters[dir]) entry[dir].kwh += (Math.abs(value) * dt) / 3.6e9;
    }
    const unrecorded = [];
    entry.date = date;
    entry.dayStart = midnight; // integrate() counts only what falls after it
    for (const dir of DIRECTIONS) {
      const d = entry[dir];
      const rest = typeof d.recorded === 'number' ? d.kwh - d.recorded : 0;
      if (rest >= LATE_MIN_KWH) unrecorded.push({ dir, kwh: rest });
      delete d.recorded;
      d.kwh = 0;
      d.pending = null;
      // Without a timestamp (data saved by an older version) the next increase counts fully.
      if (typeof d.lastTs === 'number' && d.lastTs < midnight) {
        d.pending = { midnight };
      }
    }
    // After the reset, so that a save made by the listener holds the new day.
    for (const { dir, kwh } of unrecorded) this.onLate(deviceId, dir, kwh, ended);
  }

  /** Add the held power since its timestamp to the integrated direction(s). */
  integrate(entry, now) {
    const { value, ts } = entry.power;
    entry.power.ts = now;
    if (value === null || ts === null) return;

    const gap = now - ts;
    if (gap <= 0 || gap > MAX_INTEGRATION_GAP_MS) return;
    // The interval that spans midnight: the part before it belongs to the day that ended.
    const from = entry.dayStart ? Math.max(ts, entry.dayStart) : ts;
    const dt = Math.max(0, Math.min(now, heldUntil(entry.power)) - from);

    const kwh = (Math.abs(value) * dt) / 3.6e9; // W·ms → kWh
    const dir = value >= 0 ? 'in' : 'out';
    if (entry.meters[dir] || !kwh) return;
    entry[dir].kwh += kwh;
    // Counted from power instead: a meter that comes back must not count the same energy again.
    forgetReading(entry[dir]);
  }

  /**
   * A power report. `reportedAt` is when the device measured it: a value read from storage at
   * start-up can be hours old, and must not look as if it had just arrived.
   */
  onPower(deviceId, value, now = Date.now(), reportedAt = now) {
    const entry = this.entries.get(deviceId);
    if (!entry || typeof value !== 'number' || !Number.isFinite(value)) return;

    this.rollover(deviceId, entry, now);
    this.integrate(entry, now);
    entry.power.value = value;
    entry.power.reportedAt = Math.min(reportedAt, now);
  }

  /**
   * Forget the held power: the device is unavailable, missing or no longer watched. Without this
   * the last value would be added up for as long as the entry exists. Counting goes on with the
   * next report. What was held is counted up to now first.
   */
  clearPower(deviceId, now = Date.now()) {
    const entry = this.entries.get(deviceId);
    if (!entry) return;
    this.rollover(deviceId, entry, now);
    this.integrate(entry, now);
    entry.power.value = null;
    entry.power.reportedAt = null;
  }

  /**
   * Drop the entries of sources that are no longer tracked, once the day they were released is
   * over (until then a source added again continues its total). The day is noted here, not read
   * from `entry.date`: tick() moves that to today for every entry, so it never differs.
   */
  pruneReleased(isTracked, now = Date.now()) {
    const today = this.today(now);
    for (const [deviceId, entry] of [...this.entries]) {
      if (isTracked(deviceId)) delete entry.releasedOn;
      else if (!entry.releasedOn) entry.releasedOn = today;
      else if (entry.releasedOn !== today) this.entries.delete(deviceId);
    }
  }

  /** Last reported power of a source: { value, ts } or null. */
  getPower(deviceId) {
    const entry = this.entries.get(deviceId);
    if (!entry || entry.power.value === null) return null;
    return { value: entry.power.value, ts: entry.power.reportedAt ?? null };
  }

  /**
   * A meter reading. `now` decides which day it is; `at` is when the device measured the value
   * (defaults to now). They differ when seeding from a stored value that may be hours old.
   */
  onMeter(deviceId, capabilityId, value, now = Date.now(), at = now) {
    const entry = this.entries.get(deviceId);
    if (!entry || typeof value !== 'number' || !Number.isFinite(value)) return;

    const dir = DIRECTIONS.find((key) => entry.meters[key] === capabilityId);
    if (!dir) return;

    this.rollover(deviceId, entry, now);
    const d = entry[dir];
    const hasTs = typeof d.lastTs === 'number';
    if (hasTs && at < d.lastTs) return; // older than what we already have

    const accept = () => {
      d.last = value;
      d.lastTs = at;
      // A reading from before midnight (e.g. a stored value) leaves the midnight split for later.
      if (d.pending && at >= d.pending.midnight) d.pending = null;
    };

    // First reading ever: today's total counts from here.
    if (d.last === null) return accept();

    const delta = value - d.last;
    if (delta < 0) {
      // Small drop: noise, keep the higher reading. Big drop: the meter was reset or replaced
      // (or sent a bogus value): continue from the new reading, today's total is kept.
      if (-delta >= METER_NOISE_KWH) accept();
      return undefined;
    }

    const elapsed = hasTs ? at - d.lastTs : null;
    const maxDelta = elapsed !== null ? (METER_MAX_KW * elapsed) / 3.6e6 + METER_MAX_JUMP_SLACK_KWH : Infinity;
    let late = null;
    if (delta <= maxDelta) {
      // At midnight, only the part of the increase after midnight belongs to today.
      let fraction = 1;
      if (d.pending && elapsed > 0) {
        const { midnight } = d.pending;
        fraction = Math.min(1, Math.max(0, (at - midnight) / elapsed));
        // The part within the day that ended. Earlier days of a longer gap are not known.
        const from = Math.max(d.lastTs, startOfDay(midnight - 1, this.getTimezone()));
        const kwh = (delta * Math.max(0, Math.min(at, midnight) - from)) / elapsed;
        if (kwh > 0) late = { kwh, date: this.today(midnight - 1) };
      }
      d.kwh += delta * fraction;
    }
    accept();
    // After accept(), so that a save made by the listener holds this reading too.
    if (late) this.onLate(deviceId, dir, late.kwh, late.date);
    return undefined;
  }

  /** Periodic update: roll over at midnight and integrate held power up to now. */
  tick(now = Date.now()) {
    for (const [deviceId, entry] of this.entries) {
      this.rollover(deviceId, entry, now);
      this.integrate(entry, now);
    }
  }

  get(deviceId) {
    const entry = this.entries.get(deviceId);
    if (!entry) return null;
    return {
      date: entry.date,
      inKwh: entry.in.kwh,
      outKwh: entry.out.kwh,
      inSource: entry.meters.in ? 'meter' : 'integrated',
      outSource: entry.meters.out ? 'meter' : 'integrated',
    };
  }

  toJSON() {
    const out = {};
    for (const [deviceId, entry] of this.entries) {
      out[deviceId] = {
        date: entry.date, meters: entry.meters, in: entry.in, out: entry.out,
      };
      if (entry.releasedOn) out[deviceId].releasedOn = entry.releasedOn;
    }
    return out;
  }

}

module.exports = EnergyLedger;
module.exports.clockTime = clockTime;
