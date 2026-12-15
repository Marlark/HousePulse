'use strict';

/**
 * Draws the widget previews for the Homey App Store (guideline 1.10): simple shapes only,
 * no text, no screenshot, transparent background, 1024×1024, a light and a dark version.
 *
 *   node tools/make-previews.js
 *
 * Writes widgets/<widget>/preview-{light,dark}.png, using a local Chrome or Edge to
 * turn the SVG into PNG. Set CHROME_PATH if your browser is somewhere else.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const SIZE = 1024;
const WIDGETS = path.join(__dirname, '..', 'widgets');

// Few colours: one neutral, plus the brand green and the solar orange as accents.
const THEMES = {
  light: {
    disc: '#ffffff', neutral: '#c3c8d0', faint: '#e3e6ea', shadow: 0.16,
  },
  dark: {
    disc: '#2c2c2e', neutral: '#6b7079', faint: '#45474d', shadow: 0.45,
  },
};
const GREEN = '#1e9e6a';
const ORANGE = '#f5a524';

const NODES = {
  solar: { x: 512, y: 150, color: ORANGE },
  grid: { x: 176, y: 460, color: null },
  home: { x: 512, y: 460, color: GREEN },
  battery: { x: 848, y: 460, color: GREEN },
  ev: { x: 512, y: 770, color: null },
};
const RADIUS = 100;

/** An icon built from basic shapes, centred on (0, 0). */
function icon(name, color) {
  const stroke = `fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"`;
  switch (name) {
    case 'solar': {
      const rays = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const p = (r) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
        return `M${p(38)}L${p(52)}`;
      }).join('');
      return `<circle r="21" fill="${color}"/><path d="${rays}" ${stroke}/>`;
    }
    case 'grid':
      return `<path d="M12 -56L-34 10H-4L-14 56L34 -12H2Z" fill="${color}"/>`;
    case 'home':
      return `<path d="M-48 -4L0 -46L48 -4M-32 -10V42H32V-10" ${stroke}/>`;
    case 'battery':
      return `<rect x="-28" y="-36" width="56" height="84" rx="10" ${stroke}/>`
        + `<rect x="-12" y="-52" width="24" height="12" rx="4" fill="${color}"/>`
        + `<rect x="-14" y="2" width="28" height="30" rx="4" fill="${color}"/>`;
    case 'ev':
      return `<path d="M-46 24V0L-30 -32H30L46 0V24Z" ${stroke}/>`
        + `<circle cx="-24" cy="38" r="11" fill="${color}"/><circle cx="24" cy="38" r="11" fill="${color}"/>`;
    default:
      throw new Error(`No icon: ${name}`);
  }
}

/** A line from a node to Home with two dots on it. */
function connector(from, theme) {
  const to = NODES.home;
  const a = NODES[from];
  const length = Math.hypot(to.x - a.x, to.y - a.y);
  const at = (d) => ({ x: a.x + ((to.x - a.x) * d) / length, y: a.y + ((to.y - a.y) * d) / length });
  const start = at(RADIUS + 18);
  const end = at(length - RADIUS - 18);
  const color = a.color || theme.neutral;
  const dots = [0.22, 0.78].map((f) => {
    const x = start.x + (end.x - start.x) * f;
    const y = start.y + (end.y - start.y) * f;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="${color}"/>`;
  }).join('');
  return `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${theme.faint}" stroke-width="12" stroke-linecap="round"/>${dots}`;
}

function node(name, theme) {
  const { x, y, color } = NODES[name];
  const accent = color || theme.neutral;
  return `<g transform="translate(${x} ${y})">`
    + `<circle r="${RADIUS}" fill="${theme.disc}" filter="url(#shadow)"/>`
    + `<circle r="${RADIUS - 8}" fill="none" stroke="${accent}" stroke-width="16"/>`
    + `${icon(name, accent)}</g>`;
}

/** The "today" row under the flow, as rounded bars. */
function summary(theme) {
  const rows = [
    { y: 920, widths: [150, 190, 150] },
    { y: 964, widths: [200, 170] },
  ];
  const gap = 56;
  return rows.map(({ y, widths }) => {
    let x = (SIZE - widths.reduce((s, w) => s + w, 0) - gap * (widths.length - 1)) / 2;
    return widths.map((w, i) => {
      const dot = [ORANGE, theme.neutral, GREEN][i];
      const bar = `<circle cx="${x + 10}" cy="${y}" r="10" fill="${dot}"/>`
        + `<rect x="${x + 30}" y="${y - 9}" width="${w - 30}" height="18" rx="9" fill="${theme.neutral}"/>`;
      x += w + gap;
      return bar;
    }).join('');
  }).join('');
}

function svg(theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
    + '<defs><filter id="shadow" x="-30%" y="-30%" width="160%" height="170%">'
    + `<feDropShadow dx="0" dy="8" stdDeviation="14" flood-color="#000000" flood-opacity="${theme.shadow}"/></filter></defs>`
    + `${['solar', 'grid', 'battery', 'ev'].map((n) => connector(n, theme)).join('')}`
    + `${Object.keys(NODES).map((n) => node(n, theme)).join('')}`
    + `${summary(theme)}</svg>`;
}

/** The history widget: grouped bars per day over a row of share bars. */
function historySvg(theme) {
  const grouped = (days, baseline, colors, barW) => days.map((values, i) => {
    const slot = 880 / days.length;
    const groupW = values.length * barW + (values.length - 1) * 6;
    const x0 = 72 + i * slot + (slot - groupW) / 2;
    return values.map((h, j) => `<rect x="${(x0 + j * (barW + 6)).toFixed(1)}" y="${baseline - h}" width="${barW}" height="${h}" rx="7" fill="${colors[j]}"/>`).join('');
  }).join('');
  const lines = [180, 340, 500, 760, 900].map((y) => `<line x1="72" y1="${y}" x2="952" y2="${y}" stroke="${theme.faint}" stroke-width="6" stroke-linecap="round"/>`).join('');
  const energy = [[150, 220, 60], [220, 170, 40], [110, 330, 140], [250, 120, 30], [90, 380, 190], [170, 260, 90], [130, 300, 110]];
  const share = [[110, 70], [90, 50], [170, 130], [60, 40], [190, 160], [130, 100], [150, 120]];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
    + lines
    + grouped(energy, 500, [theme.neutral, ORANGE, theme.faint], 28)
    + grouped(share, 900, [GREEN, theme.neutral], 36)
    + '</svg>';
}

/** The battery flow widget: bands into a battery from the left and out of it to the right. */
function batteryFlowSvg(theme) {
  const band = (x0, y0, x1, y1, h, color) => {
    const m = (x0 + x1) / 2;
    return `<path d="M${x0} ${y0}C${m} ${y0} ${m} ${y1} ${x1} ${y1}V${y1 + h}C${m} ${y1 + h} ${m} ${y0 + h} ${x0} ${y0 + h}Z" fill="${color}" opacity="0.45"/>`;
  };
  const node = (x, y, h, color) => `<rect x="${x}" y="${y}" width="44" height="${h}" rx="14" fill="${color}"/>`;
  const BLUE = '#3b82f6';
  const PINK = '#d9467a';
  const PURPLE = '#8b5cf6';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
    + band(124, 190, 424, 252, 110, ORANGE) + band(124, 480, 424, 362, 410, BLUE)
    + band(600, 252, 900, 150, 220, GREEN) + band(600, 472, 900, 458, 80, PURPLE) + band(600, 552, 900, 640, 220, PINK)
    + node(80, 190, 110, ORANGE) + node(80, 480, 410, BLUE)
    + node(900, 150, 220, GREEN) + node(900, 458, 80, PURPLE) + node(900, 640, 220, PINK)
    + `<rect x="468" y="188" width="88" height="40" rx="12" fill="${theme.neutral}"/>`
    + `<rect x="436" y="470" width="152" height="330" rx="22" fill="${GREEN}" opacity="0.35"/>`
    + `<rect x="424" y="228" width="176" height="584" rx="34" fill="none" stroke="${theme.neutral}" stroke-width="20"/>`
    + '</svg>';
}

/** The phase current widget: a bar per phase with the fuse's limit line. */
function phaseSvg(theme) {
  const bars = [[220, 620], [480, 380], [740, 160]].map(([y, w]) => `<rect x="72" y="${y}" width="880" height="96" rx="48" fill="${theme.faint}"/>`
    + `<rect x="72" y="${y}" width="${w}" height="96" rx="48" fill="#3b82f6"/>`
    + `<rect x="838" y="${y - 14}" width="16" height="124" rx="8" fill="#e5484d"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${bars}</svg>`;
}

/** The compact widget: grid, solar and home in one row. */
function compactSvg(theme) {
  const circles = [[190, '#3b82f6'], [512, ORANGE], [834, '#64748b']].map(([x, color]) => `<circle cx="${x}" cy="452" r="112" fill="none" stroke="${color}" stroke-width="44"/>`
    + `<rect x="${x - 100}" y="640" width="200" height="40" rx="20" fill="${theme.neutral}"/>`
    + `<rect x="${x - 70}" y="710" width="140" height="28" rx="14" fill="${theme.faint}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${circles}</svg>`;
}

/** The base load widget: a night by night line falling slowly, with its trend. */
function baseLoadSvg(theme) {
  const lines = [330, 560, 790].map((y) => `<line x1="72" y1="${y}" x2="952" y2="${y}" stroke="${theme.faint}" stroke-width="6" stroke-linecap="round"/>`).join('');
  const nights = '72,390 160,430 248,470 336,520 424,450 512,500 600,570 688,540 776,620 864,690 952,650';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
    + `<rect x="72" y="150" width="240" height="70" rx="20" fill="${theme.neutral}"/><rect x="360" y="150" width="240" height="70" rx="20" fill="${theme.faint}"/>`
    + lines
    + `<polyline points="${nights}" fill="none" stroke="${theme.neutral}" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<line x1="72" y1="410" x2="952" y2="670" stroke="${ORANGE}" stroke-width="22" stroke-linecap="round"/></svg>`;
}

/** The day curve widget: solar area, home line and grid line over one day. */
function curveSvg(theme) {
  const lines = [250, 460, 670].map((y) => `<line x1="72" y1="${y}" x2="952" y2="${y}" stroke="${theme.faint}" stroke-width="6" stroke-linecap="round"/>`).join('');
  const solar = '72,670 250,670 330,560 430,380 512,300 600,360 700,520 780,640 860,670';
  const home = '72,600 200,620 300,560 420,580 520,500 640,540 760,420 860,480 952,540';
  const grid = '72,560 200,580 300,610 420,690 520,720 640,640 760,480 860,440 952,500';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
    + `<rect x="72" y="110" width="150" height="40" rx="20" fill="${theme.neutral}"/><rect x="250" y="110" width="150" height="40" rx="20" fill="${theme.faint}"/>`
    + lines
    + `<polygon points="${solar}" fill="${ORANGE}" fill-opacity="0.22"/>`
    + `<polyline points="${solar}" fill="none" stroke="${ORANGE}" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<polyline points="${home}" fill="none" stroke="#64748b" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<polyline points="${grid}" fill="none" stroke="#3b82f6" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/** The records widget: three rows, each with a name, a figure and a date. */
function recordsSvg(theme) {
  const rows = [[250, ORANGE], [500, '#1e9e6a'], [750, '#3b82f6']].map(([y, color]) => `<rect x="72" y="${y - 60}" width="360" height="44" rx="22" fill="${theme.neutral}"/>`
    + `<rect x="72" y="${y + 4}" width="220" height="30" rx="15" fill="${theme.faint}"/>`
    + `<rect x="592" y="${y - 70}" width="360" height="80" rx="40" fill="${color}"/>`
    + `<line x1="72" y1="${y + 70}" x2="952" y2="${y + 70}" stroke="${theme.faint}" stroke-width="6" stroke-linecap="round"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${rows}</svg>`;
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('No Chrome or Edge found. Set CHROME_PATH.');
  return found;
}

/** Size, colour type and the alpha of the top-left pixel of a PNG. */
function inspectPng(file) {
  const png = fs.readFileSync(file);
  const idat = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const colorType = png[25];
  // For the first pixel of the first row every PNG filter leaves the bytes unchanged.
  const pixels = zlib.inflateSync(Buffer.concat(idat));
  return {
    width: png.readUInt32BE(16), height: png.readUInt32BE(20), colorType, cornerAlpha: colorType === 6 ? pixels[4] : 255,
  };
}

const browser = findBrowser();
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-preview-'));
const DRAWINGS = {
  energy_flow_dash: svg, energy_history: historySvg, battery_flow: batteryFlowSvg, phase_current: phaseSvg,
  compact_flow: compactSvg,
  base_load: baseLoadSvg,
  day_curve: curveSvg,
  records: recordsSvg,
};
// Widget folders can be given as arguments to draw only those.
const only = process.argv.slice(2);
for (const [widget, draw] of Object.entries(DRAWINGS)) {
  if (only.length && !only.includes(widget)) continue;
  for (const [name, theme] of Object.entries(THEMES)) {
    const page = path.join(work, `${widget}-${name}.svg`);
    const target = path.join(WIDGETS, widget, `preview-${name}.png`);
    fs.writeFileSync(page, draw(theme));
    execFileSync(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
      `--window-size=${SIZE},${SIZE}`, '--default-background-color=00000000',
      `--screenshot=${target}`, pathToFileURL(page).href,
    ], { stdio: 'ignore' });
    const info = inspectPng(target);
    if (info.width !== SIZE || info.height !== SIZE || info.colorType !== 6 || info.cornerAlpha !== 0) {
      throw new Error(`${target} is not a ${SIZE}×${SIZE} transparent PNG: ${JSON.stringify(info)}`);
    }
    console.log(`${widget}/preview-${name}.png: ${info.width}×${info.height}, transparent background`);
  }
}
