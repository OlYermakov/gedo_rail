/** Cache busting for GitHub Pages (it lets browsers cache files for 10 minutes).
 * Every local asset reference carries `?v=<hash of dist/>`, so a browser can
 * never combine a new index.html with an old app.js or engine.js.
 *
 *   node scripts/stamp.mjs          rewrite the version in place
 *   node scripts/stamp.mjs --check  exit 1 if the version is stale
 */
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, readdirSync} from 'node:fs';

const DIST = new URL('../dist/', import.meta.url);
const VERSIONED = /(\.\/(?:app|engine|i18n|docs|demo|explain|method)\.js|\.\/(?:style|drafting)\.css|\.\/(?:favicon|instrument)\.svg)(?:\?v=[0-9a-f]*)?(?=['"])/g;
const files = readdirSync(DIST).filter(name => /\.(html|js|css|svg)$/.test(name)).sort();
const read = name => readFileSync(new URL(name, DIST), 'utf8');
const unstamped = text => text.replace(VERSIONED, '$1');

export function computeVersion() {
  const hash = createHash('sha256');
  for (const name of files) hash.update(`${name}\0${unstamped(read(name))}\0`);
  return hash.digest('hex').slice(0, 10);
}

export function staleFiles(version = computeVersion()) {
  return files.filter(name => {
    const text = read(name);
    return text !== text.replace(VERSIONED, `$1?v=${version}`);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const version = computeVersion();
  if (process.argv.includes('--check')) {
    const stale = staleFiles(version);
    if (stale.length) { console.error(`Asset version is stale in ${stale.join(', ')}. Run: npm run stamp`); process.exit(1); }
    console.log(`Asset version ${version} is current.`);
  } else {
    for (const name of files) {
      const text = read(name), next = text.replace(VERSIONED, `$1?v=${version}`);
      if (next !== text) writeFileSync(new URL(name, DIST), next);
    }
    console.log(`Stamped asset version ${version}.`);
  }
}
