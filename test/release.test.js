'use strict';

/**
 * A release changes the version in several files and needs a store text in every language.
 * These tests fail when one is forgotten. tools/release.js does the changes.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const release = require('../tools/release');
const LANGUAGES = require('./helpers/languages');

const ROOT = path.join(__dirname, '..');
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const readText = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/* ---------------- The repository agrees with itself ---------------- */

test('every file holds the same version', () => {
  const version = readJson('package.json').version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.strictEqual(readJson('.homeycompose/app.json').version, version, '.homeycompose/app.json');
  assert.strictEqual(readJson('app.json').version, version, 'app.json (run npm run validate to build it)');
  const lock = readJson('package-lock.json');
  assert.strictEqual(lock.version, version, 'package-lock.json');
  assert.strictEqual(lock.packages[''].version, version, 'package-lock.json, root entry');
});

test('the CHANGELOG has the current version, newest first, and links that compare it', () => {
  const version = readJson('package.json').version;
  const text = readText('CHANGELOG.md');
  const headings = [...text.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
  assert.strictEqual(headings[0], 'Unreleased');
  assert.strictEqual(headings[1], version, 'the newest release is the current version');
  assert.ok(text.includes(`[Unreleased]: https://github.com/Marlark/HousePulse/compare/v${version}...HEAD`), 'the Unreleased link');
  assert.match(text, new RegExp(`^\\[${version.replace(/\./g, '\\.')}\\]: .*\\.\\.\\.v${version.replace(/\./g, '\\.')}$`, 'm'), 'the link of the version');
});

test('the store text of the current version exists in every language', () => {
  const version = readJson('package.json').version;
  const entry = readJson('.homeychangelog.json')[version];
  assert.ok(entry, `.homeychangelog.json has no entry for ${version}`);
  for (const lang of LANGUAGES) {
    assert.ok(typeof entry[lang] === 'string' && entry[lang].trim().length > 20, `${lang}: store text for ${version}`);
  }
  assert.deepStrictEqual(Object.keys(entry).sort(), [...LANGUAGES].sort(), 'no other language keys');
});

/* ---------------- tools/release.js ---------------- */

test('isNewer compares the numbers, not the text', () => {
  assert.strictEqual(release.isNewer('1.2.10', '1.2.9'), true);
  assert.strictEqual(release.isNewer('1.3.0', '1.2.9'), true);
  assert.strictEqual(release.isNewer('2.0.0', '1.99.99'), true);
  assert.strictEqual(release.isNewer('1.2.2', '1.2.2'), false);
  assert.strictEqual(release.isNewer('1.2.1', '1.2.2'), false);
});

test('setVersion changes the first version only, and says when the old one is not there', () => {
  const text = '{\n  "id": "x",\n  "version": "1.2.2",\n  "dependencies": { "a": { "version": "1.2.2" } }\n}\n';
  assert.strictEqual(release.setVersion(text, '1.2.2', '1.2.3', 'f'), text.replace('"version": "1.2.2",', '"version": "1.2.3",'));
  assert.throws(() => release.setVersion(text, '9.9.9', '1.2.3', 'f'), /not found/);
});

test('releaseChangelog turns Unreleased into the version and updates the links', () => {
  const text = [
    '# Changelog', '', '## [Unreleased]', '', '### Fixed', '', '- Something.', '', '## [1.2.2] – 2026-12-05', '', '- Older.', '',
    '[Unreleased]: https://github.com/Marlark/HousePulse/compare/v1.2.2...HEAD',
    '[1.2.2]: https://github.com/Marlark/HousePulse/compare/v1.2.1...v1.2.2', '',
  ].join('\n');
  const out = release.releaseChangelog(text, '1.2.2', '1.2.3', '2026-12-24');
  assert.match(out, /## \[Unreleased\]\n\n## \[1\.2\.3\] – 2026-12-24\n\n### Fixed\n\n- Something\./);
  assert.ok(out.includes('[Unreleased]: https://github.com/Marlark/HousePulse/compare/v1.2.3...HEAD\n[1.2.3]: https://github.com/Marlark/HousePulse/compare/v1.2.2...v1.2.3\n[1.2.2]:'));
  assert.throws(() => release.releaseChangelog(text.replace('### Fixed\n\n- Something.\n\n', ''), '1.2.2', '1.2.3', '2026-12-24'), /nothing under/);
  assert.throws(() => release.releaseChangelog(text, '1.2.1', '1.2.3', '2026-12-24'), /does not compare from v1\.2\.1/);
});

test('release changes every file, and nothing at all when one does not fit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-release-'));
  try {
    fs.mkdirSync(path.join(dir, '.homeycompose'));
    for (const file of ['package.json', 'package-lock.json', '.homeycompose/app.json', 'app.json', 'CHANGELOG.md']) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
    }
    const from = readJson('package.json').version;
    const [major, minor, patch] = from.split('.').map(Number);
    const to = `${major}.${minor}.${patch + 1}`;

    // With nothing under Unreleased it must refuse, and change nothing.
    const changelog = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog.replace(/## \[Unreleased\]\n[\s\S]*?(?=\n## \[)/, '## [Unreleased]\n'));
    const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
    assert.throws(() => release.release(to, '2030-01-01', dir), /nothing under/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), before, 'package.json is untouched');

    const log = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8').replace('## [Unreleased]\n', '## [Unreleased]\n\n### Fixed\n\n- A thing.\n');
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), log);
    assert.strictEqual(release.release(to, '2030-01-01', dir), from);
    const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.strictEqual(read('package.json').version, to);
    assert.strictEqual(read('.homeycompose/app.json').version, to);
    assert.strictEqual(read('app.json').version, to);
    assert.strictEqual(read('package-lock.json').version, to);
    assert.strictEqual(read('package-lock.json').packages[''].version, to);
    assert.match(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), new RegExp(`## \\[${to.replace(/\./g, '\\.')}\\] – 2030-01-01`));
    assert.throws(() => release.release(from, '2030-01-01', dir), /not newer/);
    assert.throws(() => release.release('1.2', '2030-01-01', dir), /not a version/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('localDate is the local date, with the month and day padded', () => {
  assert.strictEqual(release.localDate(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.strictEqual(release.localDate(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});

test('release refuses a date that does not exist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'housepulse-release-'));
  try {
    assert.throws(() => release.release('99.0.0', '2026-13-45', dir), /not a date/);
    assert.throws(() => release.release('99.0.0', '2026-02-30', dir), /not a date/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
