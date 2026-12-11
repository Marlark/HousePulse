'use strict';

/**
 * Every place the app keeps texts for the user, read from the source files. Used by
 * test/translations.test.js; a new place for texts belongs here.
 */

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const jsonFilesIn = (dir) => (fs.existsSync(path.join(ROOT, dir))
  ? fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .map((file) => `${dir}/${String(file).replace(/\\/g, '/')}`)
    .filter((file) => file.endsWith('.json'))
  : []);

const foldersIn = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => `${dir}/${entry.name}`);

/** The JSON files whose texts are objects like { "en": …, "sv": … }. The root app.json is generated from these. */
function composeFiles() {
  return [
    ...jsonFilesIn('.homeycompose'),
    ...foldersIn('widgets').map((dir) => `${dir}/widget.compose.json`),
    ...foldersIn('drivers').map((dir) => `${dir}/driver.compose.json`),
    '.homeychangelog.json',
  ];
}

/** [path inside the file, the per-language object] for every translated text in a JSON value. */
function translatedObjects(value, at = []) {
  if (!value || typeof value !== 'object') return [];
  if (typeof value.en === 'string') return [[at, value]];
  return Object.entries(value).flatMap(([key, child]) => translatedObjects(child, [...at, key]));
}

/** Nested { a: { b: 'x' } } as { 'a.b': 'x' }. */
function flatten(value, prefix = '') {
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => (child && typeof child === 'object'
    ? Object.entries(flatten(child, `${prefix}${key}.`))
    : [[`${prefix}${key}`, child]])));
}

/** The STRINGS table of a widget page, read by running its script (Homey never calls it here). */
function widgetStrings(file) {
  // Scripts the page loads are put inline: the page's own script may use them right away.
  const html = read(file).replace(/<link rel="stylesheet"[^>]*>/, '').replace(/<script src="([^"]*)"><\/script>/g,
    (all, src) => (src.startsWith('/') ? '' : `<script>${read(path.posix.join(path.posix.dirname(file), src))}</script>`));
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://homey.local/widget/' });
  // Some widgets keep the other languages in js/lang/<code>.js and load only the one in use.
  const langDir = path.posix.join(path.posix.dirname(file), 'js', 'lang');
  if (fs.existsSync(path.join(ROOT, langDir))) {
    for (const name of fs.readdirSync(path.join(ROOT, langDir)).sort()) dom.window.eval(read(`${langDir}/${name}`));
  }
  const strings = JSON.parse(dom.window.eval('JSON.stringify(STRINGS)'));
  dom.window.close();
  return strings;
}

/** The tables that are { language: { key: text } }, by name. */
function languageTables() {
  const constants = require('../../lib/app/constants');
  const { TEXTS } = require('../../lib/FlowTexts');
  return {
    ...Object.fromEntries(foldersIn('widgets').map((dir) => [`${dir}/public/index.html`, widgetStrings(`${dir}/public/index.html`)])),
    'lib/FlowTexts.js TEXTS': TEXTS,
    'lib/app/constants.js LABELS': constants.LABELS,
    'lib/app/constants.js NO_DATA': Object.fromEntries(Object.entries(constants.NO_DATA).map(([lang, text]) => [lang, { text }])),
  };
}

/**
 * What a translation must keep: the names the app or Homey fills in ({name}, [[arg]], __name__)
 * and Homey's !{{is|isn't}} in condition titles (the words differ, the pattern must be there).
 */
const placeholders = (text) => (String(text).match(/!\{\{[^{}|]*\|[^{}|]*\}\}|\{\w+\}|\[\[\w+\]\]|__\w+__/g) || [])
  .map((found) => (found.startsWith('!') ? '!{{|}}' : found)).sort().join(' ');

const storeText = (lang) => (lang === 'en' ? 'README.txt' : `README.${lang}.txt`);

module.exports = {
  ROOT, read, json, composeFiles, translatedObjects, flatten, languageTables, placeholders, storeText,
};
