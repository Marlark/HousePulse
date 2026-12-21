'use strict';

/**
 * The state as it was when the app stopped, in a file written at once. Homey's settings.set()
 * made while the app stops does not reach storage (seen at `homey app install` on Homey 13.7.0).
 */

const fs = require('fs');
const path = require('path');

const FILE = 'stop-state.json';

/** Write `state` now. Returns an error message, or null. */
function write(dir, state, now = Date.now()) {
  try {
    fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ at: now, state }));
    return null;
  } catch (err) {
    return err.message;
  }
}

/** The file of the last stop as { at, state }, or null. It is removed: it counts only once. */
function take(dir) {
  const file = path.join(dir, FILE);
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.unlinkSync(file);
    return data && typeof data.at === 'number' && data.state && typeof data.state === 'object' ? data : null;
  } catch (err) {
    return null; // no file, or half written
  }
}

module.exports = { write, take, FILE };
