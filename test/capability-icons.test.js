'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, '.homeycompose/capabilities');

// Without an icon of its own, Homey shows an empty box for a value on the device.
test('every own capability has an icon that exists', () => {
  for (const file of fs.readdirSync(DIR)) {
    const { icon } = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
    assert.ok(icon && fs.existsSync(path.join(ROOT, icon)), file);
  }
});
