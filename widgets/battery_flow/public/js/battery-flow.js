/*
 * HousePulse – Battery Flows: sums and layout, without any DOM, so the tests can use it.
 * The widget page loads it as window.BatteryFlow; the tests require() it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BatteryFlow = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const PERIODS = { today: 1, week: 7, month: 30 };
  // Smaller than this (kWh) is left out.
  const MIN_KWH = 0.05;
  // Every part gets at least this much height, so two labels never overlap.
  const MIN_SLOT = 40;
  const SLOT_GAP = 4;
  // A band thinner than this would not be seen.
  const MIN_BAND = 2;
  // The height (px) of the larger side's energy.
  const BAND_HEIGHT = 170;

  const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
  // A day counts when it has both sides: what went in and where it went.
  const isCounted = (day) => ['batteryCharged', 'batteryFromGrid', 'batteryToHome', 'batterySold']
    .every((field) => isNumber(day[field]));

  /**
   * Sums for a period. `days` are the app's rows, oldest first, ending with today.
   * @returns {null|{ days, wanted, incomplete, sources: object[], targets: object[], charged,
   *   discharged }} incomplete: counted earlier days whose end the app didn't see. sources and targets are [{ id, kwh }]; `ev` is only there when a charger is followed.
   */
  function periodTotals(days, period) {
    const wanted = PERIODS[period];
    const recent = days.slice(-wanted);
    const used = recent.filter(isCounted);
    if (!used.length) return null;
    const sum = (value) => used.reduce((total, day) => total + value(day), 0);
    const hasEv = used.some((day) => isNumber(day.batteryToEv));
    const sources = [
      { id: 'solar', kwh: sum((d) => Math.max(0, d.batteryCharged - d.batteryFromGrid)) },
      { id: 'grid', kwh: sum((d) => d.batteryFromGrid) },
    ];
    const targets = [
      { id: 'home', kwh: sum((d) => d.batteryToHome) },
      ...(hasEv ? [{ id: 'ev', kwh: sum((d) => (isNumber(d.batteryToEv) ? d.batteryToEv : 0)) }] : []),
      { id: 'sold', kwh: sum((d) => d.batterySold) },
    ];
    const total = (list) => list.reduce((a, node) => a + node.kwh, 0);
    const today = recent[recent.length - 1]; // still going on, so never "whole"
    const incomplete = used.filter((day) => day !== today && day.complete !== 1).length;
    return {
      days: used.length, wanted, incomplete, sources, targets, charged: total(sources), discharged: total(targets),
    };
  }

  /** Whole percentages of the shown parts that add up to 100 (largest remainder). */
  function shares(values) {
    const total = values.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return values.map(() => 0);
    const exact = values.map((v) => (v / total) * 100);
    const result = exact.map(Math.floor);
    const order = exact.map((v, i) => [v - result[i], i]).sort((a, b) => b[0] - a[0]);
    const missing = 100 - result.reduce((a, b) => a + b, 0);
    for (let i = 0; i < missing; i++) result[order[i][1]]++;
    return result;
  }

  /**
   * Where everything goes, in px from the top of the drawing. One scale for both sides, fitted to
   * the larger one, so the bands can be compared.
   * @returns {{ height, battery: { y, height }, sources: object[], targets: object[] }}
   *   a node: { id, kwh, share, slotY, slotHeight, y, band, batteryY }
   */
  function layout(totals) {
    const largest = Math.max(totals.charged, totals.discharged);
    const scale = largest > 0 ? BAND_HEIGHT / largest : 0;
    const side = (list) => {
      const shown = list.filter((node) => node.kwh >= MIN_KWH);
      const percent = shares(shown.map((node) => node.kwh));
      const nodes = shown.map((node, i) => {
        const band = Math.max(MIN_BAND, node.kwh * scale);
        return {
          ...node, share: percent[i], band, slotHeight: Math.max(MIN_SLOT, band),
        };
      });
      return {
        nodes,
        height: nodes.reduce((a, n) => a + n.slotHeight, 0) + SLOT_GAP * Math.max(0, nodes.length - 1),
        bands: nodes.reduce((a, n) => a + n.band, 0),
      };
    };
    const left = side(totals.sources);
    const right = side(totals.targets);
    const battery = Math.max(left.bands, right.bands, 80);
    const height = Math.max(left.height, right.height, battery + 8);
    const place = ({ nodes, height: used, bands }) => {
      let slotY = (height - used) / 2;
      let batteryY = (height - bands) / 2;
      return nodes.map((node) => {
        const placed = {
          ...node, slotY, y: slotY + (node.slotHeight - node.band) / 2, batteryY,
        };
        slotY += node.slotHeight + SLOT_GAP;
        batteryY += node.band;
        return placed;
      });
    };
    return {
      height,
      battery: { y: (height - battery) / 2, height: battery },
      sources: place(left),
      targets: place(right),
    };
  }

  return {
    periodTotals, shares, layout, PERIODS, MIN_KWH, MIN_SLOT,
  };
}));
