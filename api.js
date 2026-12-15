'use strict';

/**
 * App-level API, used by the app settings page (settings/index.html).
 * Function names match the keys in the "api" block of app.json.
 */
module.exports = {

  // GET /diagnostics?anonymize=1
  async getDiagnostics({ homey, query }) {
    return homey.app.buildDiagnostics({ anonymize: query && query.anonymize === '1' });
  },

  // GET /events: the latest things that happened to the devices
  async getEvents({ homey }) {
    return homey.app.getRecentEvents();
  },

  // GET /history-csv → { filename, csv, days, from, to }
  async getHistoryCsv({ homey }) {
    return homey.app.getHistoryCsv();
  },

  // POST /history-import { csv: string, dryRun?: boolean } → { ok, added, existing, today, tooOld, from, to }
  // or { ok: false, error, problems }. Without dryRun: false nothing is stored.
  async importHistory({ homey, body }) {
    if (!body || typeof body.csv !== 'string') throw new Error('csv must be a string');
    return homey.app.importHistoryCsv(body.csv, { dryRun: body.dryRun !== false });
  },

  // GET /setup: the followed devices, where their figures come from, and a checklist
  async getSetup({ homey }) {
    return homey.app.getSetup();
  },

  // GET /apps: installed apps, which ones to wait for at startup, and how the last start went
  async getApps({ homey }) {
    return homey.app.getAppsOverview();
  },

  // PUT /wait-for-apps { ids: string[] }
  async setWaitForApps({ homey, body }) {
    if (!body || !Array.isArray(body.ids)) throw new Error('ids must be an array');
    return { waitFor: homey.app.setWaitForApps(body.ids) };
  },

};
