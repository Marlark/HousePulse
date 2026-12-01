'use strict';

/**
 * Widget backend API. The function name matches the key in the widget's "api" block.
 * The logic lives in the app (lib/app/insights.js).
 */
module.exports = {

  // GET /flow → { starting, hasBattery, hasSolar, days, soc, solarShare, serverTime }
  async getFlow({ homey }) {
    return homey.app.getBatteryFlow();
  },

  // GET /now → { live: { solar, grid, home, ev, sold } (W) or null }
  async getNow({ homey }) {
    return homey.app.getNow();
  },

};
