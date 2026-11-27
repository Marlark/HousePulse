'use strict';

const Homey = require('homey');
const DayValues = require('../../lib/DayValues');

/**
 * Today's figures as capabilities, so Homey logs them in Insights. The app works them out
 * (lib/app/insights.js) and calls report().
 */
class DayFiguresDevice extends Homey.Device {

  async onInit() {
    this.written = new Map(); // capability -> the value last written
  }

  /** @param {object|null} figures See todayFigures(); null without any followed device. */
  async report(figures) {
    if (!this.written) return; // not set up yet
    for (const [capability, value] of Object.entries(DayValues.values(figures))) {
      // Only changes: every write ends up in Insights.
      if (this.written.has(capability) && this.written.get(capability) === value) continue;
      this.written.set(capability, value);
      await this.setCapabilityValue(capability, value).catch((err) => {
        this.written.delete(capability); // try again next time
        throw err;
      });
    }
  }

}

module.exports = DayFiguresDevice;
