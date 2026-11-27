'use strict';

/**
 * Widget backend API. Each exported function name matches a key in the "api" block of
 * widget.compose.json. The figures are collected by the app (see lib/app/insights.js).
 */
module.exports = {

  // GET /history → { starting, configured, days (the last 30), peaks, voltage, timeZone, serverTime }
  async getHistory({ homey }) {
    return homey.app.getHistory();
  },

};
