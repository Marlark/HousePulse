'use strict';

/**
 * Draws the icon and store images of the virtual home meter driver: a house with a bolt, on
 * white, without text.
 *
 *   node tools/make-driver-images.js
 *
 * Writes drivers/home_meter/assets/, using a local Chrome or Edge to turn the SVG into PNG.
 * Set CHROME_PATH if your browser is somewhere else.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ASSETS = path.join(__dirname, '..', 'drivers', 'home_meter', 'assets');
const SIZES = { small: 75, large: 500, xlarge: 1000 };
const HOUSE = 'M180 470L480 190L780 470M260 420V780H700V420';
const BOLT = 'M515 405L400 595H475L445 735L565 540H488Z';

// The device icon: one colour on transparent, as Homey wants it.
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 960">'
  + `<path d="${HOUSE}" fill="none" stroke="#000" stroke-width="56" stroke-linecap="round" stroke-linejoin="round"/>`
  + `<path d="${BOLT}" fill="#000"/></svg>\n`;

const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 960 960">'
  + '<rect width="960" height="960" fill="#ffffff"/>'
  + `<path d="${HOUSE}" fill="none" stroke="#1e9e6a" stroke-width="56" stroke-linecap="round" stroke-linejoin="round"/>`
  + `<path d="${BOLT}" fill="#f5a524"/></svg>`;

const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found. Set CHROME_PATH.');

fs.mkdirSync(path.join(ASSETS, 'images'), { recursive: true });
fs.writeFileSync(path.join(ASSETS, 'icon.svg'), icon);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-driver-'));
const page = path.join(work, 'picture.svg');
fs.writeFileSync(page, picture);
for (const [name, size] of Object.entries(SIZES)) {
  const target = path.join(ASSETS, 'images', `${name}.png`);
  // Rendered at 1000 px and scaled: headless browsers have a minimum window size.
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${size / 1000}`,
    '--window-size=1000,1000', `--screenshot=${target}`, pathToFileURL(page).href,
  ], { stdio: 'ignore' });
  const png = fs.readFileSync(target);
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  if (width !== size || height !== size) throw new Error(`${target} is ${width}×${height}, expected ${size}×${size}`);
  console.log(`${name}.png: ${width}×${height}`);
}
