'use strict';

const Homey = require('homey');

/** Today's figures as a virtual device: one per Homey, nothing to discover. */
class DayFiguresDriver extends Homey.Driver {

  async onPairListDevices() {
    const { name } = this.manifest;
    return [{
      name: name[this.homey.i18n.getLanguage()] || name.en,
      data: { id: 'day-figures' },
    }];
  }

}

module.exports = DayFiguresDriver;
