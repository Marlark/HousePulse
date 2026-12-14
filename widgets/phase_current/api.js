'use strict';

/**
 * Widget backend API. Each exported function name matches a key in the "api" block of
 * widget.compose.json. The figures are collected by the app (see lib/app/widgetData.js).
 */
module.exports = {

  // GET /phases
  async getPhases({ homey }) {
    return homey.app.getPhaseView(Date.now());
  },

};
