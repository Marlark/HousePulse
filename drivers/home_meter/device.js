'use strict';

const Homey = require('homey');
const MeterCount = require('../../lib/MeterCount');
const { SAVE_INTERVAL_MS } = require('../../lib/app/constants');

// Values arrive many times a second from some meters; Homey only needs them now and then.
const MIN_WRITE_INTERVAL_MS = 10 * 1000;
const STORE_KEY = 'kwh';

/**
 * The home's calculated consumption: power now (measure_power) and an increasing kWh counter
 * (meter_power). The app works out the power (lib/app/homeMeter.js) and calls report().
 */
class HomeMeterDevice extends Homey.Device {

  async onInit() {
    // Homey keeps the last capability value, the store is written less often: take the higher,
    // so the counter never goes backwards after a restart or a power cut.
    const stored = Number(this.getStoreValue(STORE_KEY)) || 0;
    const shown = Number(this.getCapabilityValue('meter_power')) || 0;
    this.count = new MeterCount(Math.max(stored, shown));
    this.savedKwh = stored;
    this.writtenAt = 0;
    this.writtenWatts = undefined;
    await this.setCapabilityValue('meter_power', this.count.kwh)
      .catch((err) => this.error('Could not set the meter:', err.message));
    this.saveTimer = this.homey.setInterval(
      () => this.save().catch((err) => this.error('Could not save the meter:', err.message)),
      SAVE_INTERVAL_MS,
    );
  }

  /** The home's consumption now (W), or null when unknown. */
  async report(watts, now = Date.now()) {
    if (!this.count) return; // not set up yet
    const kwh = this.count.add(watts, now);
    const rounded = watts === null ? null : Math.round(watts);
    const unknownChanged = (rounded === null) !== (this.writtenWatts === null);
    if (!unknownChanged && now - this.writtenAt < MIN_WRITE_INTERVAL_MS) return;
    this.writtenAt = now;
    this.writtenWatts = rounded;
    await this.setCapabilityValue('measure_power', rounded);
    await this.setCapabilityValue('meter_power', Math.round(kwh * 1000) / 1000);
  }

  async save() {
    if (!this.count || this.count.kwh === this.savedKwh) return;
    const { kwh } = this.count;
    await this.setStoreValue(STORE_KEY, kwh);
    this.savedKwh = kwh;
  }

  async onUninit() {
    this.homey.clearInterval(this.saveTimer);
    await this.save();
  }

  async onDeleted() {
    this.homey.clearInterval(this.saveTimer);
  }

}

module.exports = HomeMeterDevice;
