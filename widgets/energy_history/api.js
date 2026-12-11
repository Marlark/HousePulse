'use strict';

/**
 * Widget backend API. Each exported function name matches a key in the "api" block of
 * widget.compose.json. The figures are collected by the app (see lib/app/insights.js).
 */
module.exports = {

  // GET /history?days=7 → { starting, configured, days (the last 7, or 30 without the query), peaks, voltage, timeZone, serverTime }
  async getHistory({ homey, query }) {
    const days = Number.parseInt(query && query.days, 10);
    return homey.app.getHistory(Date.now(), { days: Number.isFinite(days) ? days : undefined });
  },

};
