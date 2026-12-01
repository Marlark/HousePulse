'use strict';

/**
 * The latest finished EV charging sessions (see lib/ChargeSession.js), newest first:
 *
 *   { startedAt, endedAt (ms), kwh, solarShare (0–1, or null without solar) }
 */

const KEEP_SESSIONS = 20;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v) => Math.round(v * 1000) / 1000;

function clean(session) {
  if (!session || typeof session !== 'object') return null;
  const {
    startedAt, endedAt, kwh, solarShare,
  } = session;
  if (![startedAt, endedAt, kwh].every(isNumber)) return null;
  return {
    startedAt,
    endedAt,
    kwh: round(kwh),
    solarShare: isNumber(solarShare) ? round(Math.max(0, Math.min(1, solarShare))) : null,
  };
}

class ChargeLog {

  constructor({ data } = {}) {
    this.sessions = (Array.isArray(data) ? data : []).map(clean).filter(Boolean).slice(0, KEEP_SESSIONS);
  }

  add(session) {
    const row = clean(session);
    if (row) this.sessions = [row, ...this.sessions].slice(0, KEEP_SESSIONS);
  }

  list(count = KEEP_SESSIONS) {
    return this.sessions.slice(0, count).map((session) => ({ ...session }));
  }

  toJSON() {
    return this.list();
  }

}

module.exports = ChargeLog;
module.exports.KEEP_SESSIONS = KEEP_SESSIONS;
