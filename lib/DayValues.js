'use strict';

/**
 * The values of the "today's figures" device (drivers/day_figures) from today's history figures:
 * kWh with one decimal and shares as whole percent, so Insights is only written when a figure
 * really changes. Unknown figures are null.
 */

const KWH = {
  hp_bought_today: 'bought',
  hp_sold_today: 'sold',
  hp_solar_today: 'solar',
  hp_ev_today: 'ev',
  hp_battery_charged_today: 'batteryIn',
  hp_battery_discharged_today: 'batteryOut',
};
const PERCENT = {
  hp_self_sufficiency_today: 'selfSufficiency',
  hp_ev_solar_share_today: 'evSolarShare',
};

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

/** { capability: value } for every capability of the device. */
function values(figures) {
  const read = (field, scale, factor) => (figures && isNumber(figures[field])
    ? Math.round(figures[field] * scale) / factor : null);
  return Object.fromEntries([
    ...Object.entries(KWH).map(([capability, field]) => [capability, read(field, 10, 10)]),
    ...Object.entries(PERCENT).map(([capability, field]) => [capability, read(field, 100, 1)]),
  ]);
}

module.exports = { values };
