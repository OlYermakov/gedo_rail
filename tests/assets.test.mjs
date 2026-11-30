import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {computeVersion, staleFiles} from '../scripts/stamp.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every local asset reference carries the current version (run `npm run stamp` after changing dist/)', () => {
  assert.deepEqual(staleFiles(), []);
  const version = computeVersion();
  const html = read('../dist/index.html'), app = read('../dist/app.js'), engine = read('../dist/engine.js');
  for (const ref of ['./style.css', './app.js', './favicon.svg']) assert.ok(html.includes(`${ref}?v=${version}`), ref);
  for (const ref of ['./engine.js', './i18n.js']) assert.ok(app.includes(`'${ref}?v=${version}'`), ref);
  assert.ok(engine.includes(`'./i18n.js?v=${version}'`));
  // No unversioned local imports remain.
  assert.doesNotMatch(app + engine, /from '\.\/[\w]+\.js'/);
  assert.doesNotMatch(html, /(?:src|href)="\.\/[\w]+\.(?:js|css|svg)"/);
});

test('home-screen icons: linked on every page, right size, no transparency (iOS fills it black)', () => {
  const png = name => { const d = readFileSync(new URL(`../dist/${name}`, import.meta.url)); return {w: d.readUInt32BE(16), h: d.readUInt32BE(20), colorType: d[25]}; };
  for (const page of ['../dist/index.html', '../dist/method.html']) {
    const html = read(page);
    assert.match(html, /<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png">/, page);
    assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/, page);
    assert.match(html, /<meta name="apple-mobile-web-app-title" content="GEDO Rail">/, page);
  }
  assert.deepEqual(png('apple-touch-icon.png'), {w: 180, h: 180, colorType: 2});
  const manifest = JSON.parse(read('../dist/manifest.webmanifest'));
  assert.equal(manifest.short_name, 'GEDO Rail');
  for (const icon of manifest.icons) {
    const [w, h] = icon.sizes.split('x').map(Number), info = png(icon.src);
    assert.deepEqual([info.w, info.h], [w, h], icon.src);
  }
});

test('installable as an app: own window on desktop/Android, offline service worker on every page', () => {
  const manifest = JSON.parse(read('../dist/manifest.webmanifest'));
  // minimal-ui: own window on Windows/Android; iOS does not support it and keeps Safari (downloads work there).
  assert.equal(manifest.display, 'minimal-ui');
  assert.equal(manifest.start_url, './');
  for (const script of ['../dist/app.js', '../dist/method.js']) assert.match(read(script), /navigator\.serviceWorker\.register\('\.\/sw\.js'\)/, script);
  const sw = read('../dist/sw.js');
  assert.match(sw, /fetch\(request\)\.then/); // network first: updates arrive immediately
  assert.match(sw, /caches\.match/);         // cache only as offline fallback
});
