import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MESSAGES, LANGS, DEFAULT_LANG, translate, detectLanguage} from '../dist/i18n.js';
import {EngineError, parseXML} from '../dist/engine.js';
import {DOMParser} from '@xmldom/xmldom';

globalThis.DOMParser ??= DOMParser;
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

test('German is the default language; explicit choices win', () => {
  assert.equal(DEFAULT_LANG, 'de');
  assert.deepEqual(LANGS, ['uk', 'en', 'de']);
  assert.equal(detectLanguage(), 'de');
  assert.equal(detectLanguage(null, undefined), 'de');
  assert.equal(detectLanguage('ru'), 'de');
  assert.equal(detectLanguage('EN'), 'en');
  assert.equal(detectLanguage(null, 'uk'), 'uk');
  assert.equal(detectLanguage('en', 'uk'), 'en');
});

test('every language has the same keys and the same placeholders', () => {
  const keys = Object.keys(MESSAGES.en).sort();
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(MESSAGES[lang]).sort(), keys, lang);
    for (const key of keys) {
      assert.ok(MESSAGES[lang][key].trim(), `${lang} ${key} is empty`);
      assert.deepEqual(placeholders(MESSAGES[lang][key]), placeholders(MESSAGES.en[key]), `${lang} ${key}`);
    }
  }
});

test('no Russian text: Ukrainian has no Russian-only letters, other languages no Cyrillic', () => {
  for (const [key, text] of Object.entries(MESSAGES.uk)) assert.doesNotMatch(text, /[ыэъёЫЭЪЁ]/, key);
  for (const lang of ['en', 'de']) for (const [key, text] of Object.entries(MESSAGES[lang])) assert.doesNotMatch(text, /[Ѐ-ӿ]/, `${lang} ${key}`);
  for (const file of ['../dist/index.html', '../dist/method.html', '../dist/app.js', '../dist/method.js', '../dist/explain.js', '../dist/demo.js', '../dist/engine.js', '../index.html', '../README.md', 'README.md']) {
    // The Ukrainian language-switch label is the only Cyrillic allowed outside the dictionary.
    assert.doesNotMatch(read(file).replace(/УКР/g, ''), /[Ѐ-ӿ]/, file);
  }
});

test('every key used by the page and the app exists', () => {
  const html = read('../dist/index.html') + read('../dist/method.html'), app = read('../dist/app.js') + read('../dist/method.js') + read('../dist/explain.js'), engine = read('../dist/engine.js');
  const used = new Set([
    ...[...html.matchAll(/data-i18n(?:-html)?="([\w.]+)"/g)].map(m => m[1]),
    ...[...html.matchAll(/data-i18n-attr="([^"]+)"/g)].flatMap(m => m[1].split(';').map(p => p.split(':')[1])),
    ...[...app.matchAll(/\b(?:t|msg)\('([\w.]+)'/g)].map(m => m[1]),
    ...[...app.matchAll(/'((?:side|qc|details|notice|tbl|ref|upload|ex|doc)\.[\w]+)'/g)].map(m => m[1]),
    ...[...engine.matchAll(/fail\('(\w+)'/g)].map(m => `err.${m[1]}`)
  ]);
  assert.ok(used.size > 100, `only ${used.size} keys found`);
  for (const key of used) assert.ok(key in MESSAGES.en, `missing key ${key}`);
});

test('engine errors carry a code, params and an English message', () => {
  assert.throws(() => parseXML('<x/>'), error => error instanceof EngineError && error.code === 'notGedo' && error.message === translate('en', 'err.notGedo'));
  assert.throws(() => parseXML(''), error => error.code === 'emptyFile');
  assert.equal(translate('uk', 'err.shortSegment', {segment: 2, count: 3}), 'Сегмент 2: перерізів лише 3. Для розрахунку потрібно щонайменше п’ять.');
  assert.equal(translate('de', 'err.tooClose', {a: 'P1', b: 'P2'}), 'P1 / P2: wiederholte oder zu nahe Messung.');
});
