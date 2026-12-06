'use strict';

/**
 * Prepare a release: change the version in every file that holds it and turn the CHANGELOG's
 * "Unreleased" part into the new version.
 *
 *   node tools/release.js 1.2.3            (the date is today's)
 *   node tools/release.js 1.2.3 --date 2026-12-24
 *
 * It does not write the store text: that needs ten translations, and goes in
 * .homeychangelog.json under the new version. test/release.test.js fails until it is there.
 * After it, run `npm run validate` (this builds app.json again) and `npm test`.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SEMVER = /^\d+\.\d+\.\d+$/;
const REPO = 'https://github.com/Marlark/HousePulse';

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const write = (root, file, text) => fs.writeFileSync(path.join(root, file), text);

/** A version with its dots made literal, for a regular expression. */
const dots = (version) => version.replace(/[.]/g, String.raw`\.`);

/** `"version": "<version>"`, with what comes before it in group 1. */
const versionPattern = (version, flags) => new RegExp(String.raw`("version":\s*)"${dots(version)}"`, flags);

/** Today's date where the release is made (not UTC: a late release is not dated yesterday). */
function localDate(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** True when `a` is a later version than `b`. */
function isNewer(a, b) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

/** The text with the first `"version": "<from>"` changed (the file's own version, not a dependency's). */
function setVersion(text, from, to, file) {
  const pattern = versionPattern(from);
  if (!pattern.test(text)) throw new Error(`${file}: version ${from} not found`);
  return text.replace(pattern, `$1"${to}"`);
}

/** package-lock.json holds the version twice: for the package and for its root entry. */
function setLockVersion(text, from, to) {
  const lock = JSON.parse(text);
  if (lock.version !== from || lock.packages[''].version !== from) {
    throw new Error(`package-lock.json: expected version ${from} in both places`);
  }
  const pattern = versionPattern(from, 'g');
  let count = 0;
  const changed = text.replace(pattern, (match, head) => {
    count++;
    return count <= 2 ? `${head}"${to}"` : match;
  });
  if (count < 2) throw new Error('package-lock.json: the version was not found in both places');
  return changed;
}

/**
 * The CHANGELOG with "Unreleased" turned into the new version, an empty "Unreleased" above it,
 * and the comparison links updated.
 */
function releaseChangelog(text, from, to, date) {
  const heading = '## [Unreleased]\n';
  if (!text.includes(heading)) throw new Error('CHANGELOG.md: no "## [Unreleased]" heading');
  const unreleasedLink = new RegExp(String.raw`^\[Unreleased\]: ${REPO}/compare/v${dots(from)}\.\.\.HEAD$`, 'm');
  if (!unreleasedLink.test(text)) throw new Error(`CHANGELOG.md: the [Unreleased] link does not compare from v${from}`);
  const afterHeading = text.slice(text.indexOf(heading) + heading.length);
  const nextHeading = afterHeading.search(/^## \[/m);
  const body = afterHeading.slice(0, nextHeading === -1 ? undefined : nextHeading).trim();
  if (!body) throw new Error('CHANGELOG.md: nothing under "Unreleased" to release');
  return text
    .replace(heading, `${heading}\n## [${to}] – ${date}\n`)
    .replace(unreleasedLink, `[Unreleased]: ${REPO}/compare/v${to}...HEAD\n[${to}]: ${REPO}/compare/v${from}...v${to}`);
}

/** Change every file under `root`. Returns the version that was replaced. */
function release(to, date, root = ROOT) {
  if (!SEMVER.test(to)) throw new Error(`"${to}" is not a version like 1.2.3`);
  const parsed = new Date(date);
  const realDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  if (!realDate) throw new Error(`"${date}" is not a date like 2026-12-24`);
  const from = JSON.parse(read(root, 'package.json')).version;
  if (!isNewer(to, from)) throw new Error(`${to} is not newer than ${from}`);
  const files = {
    'package.json': (text) => setVersion(text, from, to, 'package.json'),
    'package-lock.json': (text) => setLockVersion(text, from, to),
    '.homeycompose/app.json': (text) => setVersion(text, from, to, '.homeycompose/app.json'),
    'CHANGELOG.md': (text) => releaseChangelog(text, from, to, date),
  };
  // app.json in the root is built from .homeycompose; changed here too so nothing is out of step.
  if (fs.existsSync(path.join(root, 'app.json'))) files['app.json'] = (text) => setVersion(text, from, to, 'app.json');
  // Work out every change first, so a file that does not fit changes nothing.
  const changed = Object.entries(files).map(([file, change]) => [file, change(read(root, file))]);
  for (const [file, text] of changed) write(root, file, text);
  return from;
}

module.exports = {
  isNewer, localDate, setVersion, setLockVersion, releaseChangelog, release,
};

if (require.main === module) {
  const [version, flag, date] = process.argv.slice(2);
  try {
    if (!version) throw new Error('Usage: node tools/release.js 1.2.3 [--date YYYY-MM-DD]');
    if (flag && (flag !== '--date' || !date)) throw new Error('Use --date YYYY-MM-DD');
    const from = release(version, date || localDate());
    console.log(`Version ${from} → ${version}. Still to do:`);
    console.log(`  1. Add "${version}" to .homeychangelog.json: the store text, in every language.`);
    console.log('  2. npm run validate && npm test');
    console.log('  3. Commit, merge, and tag v' + version + '.');
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
