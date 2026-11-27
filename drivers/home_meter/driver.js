'use strict';

const Homey = require('homey');

/** The virtual home meter: one per Homey, nothing to discover. */
class HomeMeterDriver extends Homey.Driver {

  async onPairListDevices() {
    const { name } = this.manifest;
    return [{
      name: name[this.homey.i18n.getLanguage()] || name.en,
      data: { id: 'home-meter' },
    }];
  }

}

module.exports = HomeMeterDriver;
