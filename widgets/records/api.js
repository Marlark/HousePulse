'use strict';

/**
 * Widget backend API. Each exported function name matches a key in the "api" block of
 * widget.compose.json. The records are kept by the app (see lib/Records.js).
 */
module.exports = {

  // GET /records
  async getRecords({ homey }) {
    return homey.app.getRecordsView(Date.now());
  },

};
