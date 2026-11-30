import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {computeVersion, staleFiles} from '../scripts/stamp.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every local asset reference carries the current version (run `npm run stamp` after changing dist/)', () => {
  assert.deepEqual(staleFiles(), []);
  const version = computeVersion();
  const html = read('../dist/index.html'), app = read('../dist/app.js'), engine = read('../dist/engine.js');
  for (const ref of ['./style.css', './drafting.css', './app.js', './favicon.svg', './instrument.svg']) assert.ok(html.includes(`${ref}?v=${version}`), ref);
  for (const ref of ['./engine.js', './i18n.js']) assert.ok(app.includes(`'${ref}?v=${version}'`), ref);
  assert.ok(engine.includes(`'./i18n.js?v=${version}'`));
  // No unversioned local imports remain.
  assert.doesNotMatch(app + engine, /from '\.\/[\w]+\.js'/);
  assert.doesNotMatch(html, /(?:src|href)="\.\/[\w]+\.(?:js|css|svg)"/);
});
