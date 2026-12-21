'use strict';

/**
 * The settings page's checklist: what is in place, and what is missing for a feature to work.
 * Works on the overview from lib/app/setup.js. The texts are settings.setupCheck_<id>_ok and
 * settings.setupCheck_<id>_missing in locales/.
 */

/**
 * @param {object} overview { roles: [{ role, sources: [{ missing, power, energy }] }],
 *   meters: [{ role, values: [] }] }
 * @param {object} extra batteryCapacity (kWh or null), capacityEstimate ({ kwh, count } from the
 *   battery's charges, or null), mainFuse (A or null), solarAtNight (boolean)
 * @returns {{ id: string, ok: boolean, estimate?: object }[]}
 */
function setupChecklist({ roles, meters }, {
  batteryCapacity = null, capacityEstimate = null, mainFuse = null, solarAtNight = false,
} = {}) {
  const sources = (role) => (roles.find((entry) => entry.role === role) || { sources: [] }).sources;
  const some = (role, test) => sources(role).some((source) => !source.missing && test(source));
  const hasPower = (source) => Boolean(source.power);
  const found = (role) => meters.some((entry) => entry.role === role && entry.values.length > 0);

  const list = [
    { id: 'grid', ok: some('grid', hasPower) },
    // Solar and the EV charger also count with only a kWh meter, but their live figures need power.
    // Wind or micro-CHP is own production too: the same figures work with it.
    { id: 'solar', ok: some('solar', hasPower) || some('other', hasPower) },
    { id: 'ev', ok: some('ev', hasPower) },
    { id: 'battery', ok: some('battery', hasPower) },
  ];
  if (sources('battery').length) {
    // A suggestion only: the capacity the user entered is never changed.
    list.push({ id: 'capacity', ok: Boolean(batteryCapacity), ...(capacityEstimate ? { estimate: capacityEstimate } : {}) });
  }
  list.push({ id: 'voltage', ok: found('voltage') }, { id: 'current', ok: found('current') });
  if (found('current')) list.push({ id: 'fuse', ok: Boolean(mainFuse) });
  // Only shown when something is wrong: there is nothing to confirm otherwise.
  if (solarAtNight) list.push({ id: 'solarNight', ok: false });
  return list;
}

module.exports = { setupChecklist };
