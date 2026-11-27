'use strict';

/*
 * Every text the user can see exists in every language, with the same placeholders.
 * The places are listed in helpers/texts.js; the languages in helpers/languages.js.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const LANGUAGES = require('./helpers/languages');
const {
  ROOT, read, json, composeFiles, translatedObjects, flatten, languageTables, placeholders, storeText,
} = require('./helpers/texts');

const sorted = (list) => [...list].sort();

/** What is wrong with one text, given as { language: text }. */
function problems(where, texts) {
  const found = [];
  for (const lang of LANGUAGES) {
    const text = texts[lang];
    if (typeof text !== 'string' || !text.trim()) found.push(`${where}: no "${lang}"`);
    else if (placeholders(text) !== placeholders(texts.en)) {
      found.push(`${where}: "${lang}" has [${placeholders(text)}], English has [${placeholders(texts.en)}]`);
    }
  }
  for (const lang of Object.keys(texts)) {
    if (!LANGUAGES.includes(lang)) found.push(`${where}: "${lang}" is not one of the app's languages`);
  }
  return found;
}

/** Every key of any language, checked in all of them. */
function tableProblems(where, tables) {
  const keys = new Set(Object.values(tables).flatMap((table) => Object.keys(table)));
  const found = Object.keys(tables).filter((lang) => !LANGUAGES.includes(lang))
    .map((lang) => `${where}: "${lang}" is not one of the app's languages`);
  for (const key of keys) {
    found.push(...problems(`${where} ${key}`, Object.fromEntries(LANGUAGES
      .map((lang) => [lang, tables[lang] && tables[lang][key]])
      .filter(([, text]) => text !== undefined))));
  }
  return found;
}

const report = (found) => assert.ok(found.length === 0, `${found.length} problem(s):\n${found.slice(0, 40).join('\n')}`);

test('compose files and the store changelog: every text in every language', () => {
  let count = 0;
  const found = composeFiles().flatMap((file) => translatedObjects(json(file)).flatMap(([at, texts]) => {
    count++;
    return problems(`${file} ${at.join('.')}`, texts);
  }));
  assert.ok(count > 100, `only ${count} texts found`);
  report(found);
});

/** Paths of texts written as one plain string, which the check above can't see. */
function plainTexts(value, at = []) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    // "name" is a text only at the top; further down it is an argument's or tag's id.
    const isText = ['title', 'titleFormatted', 'hint', 'placeholder'].includes(key)
      || (at.length === 0 && ['name', 'description'].includes(key));
    if (isText && typeof child === 'string') return [[...at, key].join('.')];
    return plainTexts(child, [...at, key]);
  });
}

test('compose files: no text is written as one plain string', () => {
  report(composeFiles().filter((file) => file !== '.homeychangelog.json')
    .flatMap((file) => plainTexts(json(file)).map((at) => `${file} ${at}: plain text, not one per language`)));
});

test('locales: one file per language, all with the same keys', () => {
  assert.deepStrictEqual(sorted(fs.readdirSync(path.join(ROOT, 'locales'))), sorted(LANGUAGES.map((lang) => `${lang}.json`)));
  report(tableProblems('locales', Object.fromEntries(LANGUAGES.map((lang) => [lang, flatten(json(`locales/${lang}.json`))]))));
});

test('widget pages, flow texts, picker labels and condition errors: every text in every language', () => {
  const tables = languageTables();
  assert.ok(Object.keys(tables).length >= 5);
  report(Object.entries(tables).flatMap(([where, table]) => tableProblems(where, table)));
});

test('store texts: one per language, two plain paragraphs without links', () => {
  const found = [];
  for (const lang of LANGUAGES) {
    const file = storeText(lang);
    if (!fs.existsSync(path.join(ROOT, file))) {
      found.push(`${file} is missing`);
      continue;
    }
    // Rules from the App Store review: plain text, no headings, lists or links.
    const text = read(file).replace(/\r\n/g, '\n').trim();
    if (text.split('\n\n').length !== 2) found.push(`${file}: not two paragraphs`);
    if (/https?:|^\s*(#|[-*•]\s)/m.test(text)) found.push(`${file}: has a link, heading or list`);
  }
  report(found);
});
