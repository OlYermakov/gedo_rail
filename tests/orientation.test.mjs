// Optional check against real GEDO Rec / GEDO Office pairs in all trolley orientations.
// The data are not part of the repository:  GEDO_ORIENTATION_DIR=/path/to/folder npm run test:orientation
// The folder (searched recursively) holds GEDO Rec XML files and GEDO Office "All lines" CSV exports; every CSV
// is paired with the XML that contains all of its sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, basename} from 'node:path';
import {DOMParser} from '@xmldom/xmldom';
import {parseXML, calculate, parseReference} from '../dist/engine.js';

globalThis.DOMParser ??= DOMParser;
const dir = process.env.GEDO_ORIENTATION_DIR;
const LIMIT_MM = 0.1; // GEDO Office rounds coordinates to 0.1 mm

const files = root => readdirSync(root).flatMap(name => {
  const path = join(root, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});

if (!dir) {
  test('real orientation data (skipped: set GEDO_ORIENTATION_DIR)', {skip: true}, () => {});
} else {
  const all = files(dir);
  const projects = all.filter(f => f.toLowerCase().endsWith('.xml')).map(f => {
    const parsed = parseXML(readFileSync(f, 'utf8'));
    return {file: f, parsed, result: calculate(parsed.points)};
  });
  for (const csvFile of all.filter(f => f.toLowerCase().endsWith('.csv'))) {
    const refs = parseReference(readFileSync(csvFile, 'utf8'));
    const names = new Set([...refs.keys()].map(k => k.split('\u0000')[0]));
    const project = projects.find(p => [...names].every(n => p.parsed.points.some(q => q.name === n)));
    test(`${basename(csvFile)}: across the track, height and cant agree with GEDO Office within ${LIMIT_MM} mm`, () => {
      assert.ok(project, 'no XML contains all sections of this CSV');
      const rows = project.result.rows.filter(r => names.has(r.name));
      assert.ok(rows.length >= names.size * 3 - 6, 'almost every reference section must be computed');
      let worst = {across: 0, height: 0, cant: 0};
      for (const r of rows) {
        const ref = refs.get(`${r.name}\u0000${r.side}`), n = [r.tN, -r.tE];
        const dE = (r.E - ref.xyz[0]) * 1000, dN = (r.N - ref.xyz[1]) * 1000;
        worst = {across: Math.max(worst.across, Math.abs(dE * n[0] + dN * n[1])), height: Math.max(worst.height, Math.abs((r.H - ref.xyz[2]) * 1000)), cant: Math.max(worst.cant, Math.abs(r.cant_mm - ref.cant))};
      }
      const orientation = project.parsed.metadata.orientations.map(o => o.join('/')).join(', ');
      for (const [k, v] of Object.entries(worst)) assert.ok(v <= LIMIT_MM, `${orientation}: ${k} differs by ${v.toFixed(3)} mm`);
    });
  }
}
