'use strict';

/**
 * Draws the icon and store images of the virtual drivers, on white, without text: a house with a
 * bolt for the home meter, and three bars under a sun for today's figures.
 *
 *   node tools/make-driver-images.js
 *
 * Writes drivers/<driver>/assets/, using a local Chrome or Edge to turn the SVG into PNG.
 * Set CHROME_PATH if your browser is somewhere else.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const SIZES = { small: 75, large: 500, xlarge: 1000 };
const HOUSE = 'M180 470L480 190L780 470M260 420V780H700V420';
const BOLT = 'M515 405L400 595H475L445 735L565 540H488Z';

const BARS = 'M250 760V560M480 760V440M710 760V320';
const SUN = '<circle cx="280" cy="270" r="90"';

const line = (d, colour, width = 56) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
// What each driver shows, in the given colours (main shape, accent).
const DRIVERS = {
  home_meter: (main, accent) => `${line(HOUSE, main)}<path d="${BOLT}" fill="${accent}"/>`,
  day_figures: (main, accent) => `${line(BARS, main, 130)}${SUN} fill="${accent}"/>`,
};

const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found. Set CHROME_PATH.');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-driver-'));
const wanted = process.argv.slice(2);
for (const [driver, draw] of Object.entries(DRIVERS)) {
  if (wanted.length && !wanted.includes(driver)) continue;
  const assets = path.join(__dirname, '..', 'drivers', driver, 'assets');
  fs.mkdirSync(path.join(assets, 'images'), { recursive: true });
  // The device icon: one colour on transparent, as Homey wants it.
  fs.writeFileSync(path.join(assets, 'icon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 960">${draw('#000', '#000')}</svg>\n`);
  const page = path.join(work, `${driver}.svg`);
  fs.writeFileSync(page, '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 960 960">'
    + `<rect width="960" height="960" fill="#ffffff"/>${draw('#1e9e6a', '#f5a524')}</svg>`);
  for (const [name, size] of Object.entries(SIZES)) {
    const target = path.join(assets, 'images', `${name}.png`);
    // Rendered at 1000 px and scaled: headless browsers have a minimum window size.
    execFileSync(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${size / 1000}`,
      '--window-size=1000,1000', `--screenshot=${target}`, pathToFileURL(page).href,
    ], { stdio: 'ignore' });
    const png = fs.readFileSync(target);
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    if (width !== size || height !== size) throw new Error(`${target} is ${width}×${height}, expected ${size}×${size}`);
    console.log(`${driver}/${name}.png: ${width}×${height}`);
  }
}
