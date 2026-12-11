'use strict';

/**
 * Widget backend API. Each exported function name matches a key in the widget's "api"
 * block in app.json, and is called from the widget frontend via Homey.api(method, path, body).
 *
 * The logic lives in the app (app.js, lib/app/) so device listeners can be shared between several widget
 * instances that show the same devices.
 */
module.exports = {

  // POST /subscribe  { instanceId, sourceIds, split } → { sources, split, voltage, current, debug, serverTime }
  //                   { instanceId, light: true } → { light: true | false, serverTime }: "still here" without
  //                   the snapshot; false means the app does not know the instance (subscribe in full)
  // split: { grid, solar, ev, battery: [sourceId], invert: { grid, battery } } for "charged from solar",
  //        voltageDevice, currentDevice, batteryCapacity, mainFuse (see lib/HomeSetup.js)
  async subscribe({ homey, body }) {
    const {
      instanceId, sourceIds, split, light,
    } = body || {};
    return homey.app.subscribeWidget({
      instanceId, sourceIds, split, light: light === true,
    });
  },

  // POST /details  { sourceIds } → { bucketMs, end, sources: [{ id, curve, meters }], serverTime }
  async details({ homey, body }) {
    return homey.app.getDetails({ sourceIds: (body || {}).sourceIds });
  },

  // GET /suggest → { roles: { grid: [{ id, name }], solar: [...], ... } }
  async suggest({ homey }) {
    return homey.app.suggestSources();
  },

};
