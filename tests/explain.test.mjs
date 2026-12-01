import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from '@xmldom/xmldom';
import {parseXML, calculate} from '../dist/engine.js';
import {demoXML} from '../dist/demo.js';
import {sectionSteps, renderSteps} from '../dist/explain.js';
import {translate} from '../dist/i18n.js';

globalThis.DOMParser ??= DOMParser;

// Same structure as the demo, but with strong cant, a steep grade and a non-zero prism offset.
function steepXML() {
  return demoXML().replace(/<Inclination>[^<]*<\/Inclination>/g, (m, i) => m)
    .replace('<HorizontalOffset>-0.0004</HorizontalOffset>', '<HorizontalOffset>0.0123</HorizontalOffset>')
    .replace(/<Elevation>([^<]*)<\/Elevation><\/ComputedGrid>/g, (m, h) => `<Elevation>${Number(h) * 1.0 + (Number(h) - 120) * 20}</Elevation></ComputedGrid>`)
    .replace(/<Inclination>([^<]*)<\/Inclination>/g, (m, v) => `<Inclination>${Number(v) * 2 + 4}</Inclination>`);
}

const turned = (xml, height) => xml.replace('<FixSide>Left</FixSide><PrismSide>Left</PrismSide><HeightRefSide>Left</HeightRefSide>', `<FixSide>Right</FixSide><PrismSide>Right</PrismSide><HeightRefSide>${height}</HeightRefSide>`);
for (const [label, xml] of [['demo', demoXML()], ['steep, canted, offset prism', steepXML()], ['turned trolley, height reference left', turned(steepXML(), 'Left')], ['turned trolley, height reference right', turned(steepXML(), 'Right')]]) {
  test(`breakdown reproduces the engine for every section (${label})`, () => {
    const parsed = parseXML(xml), {rows} = calculate(parsed.points);
    let worst = 0;
    for (const point of parsed.points) {
      const bySide = Object.fromEntries(rows.filter(r => r.name === point.name).map(r => [r.side, r]));
      const steps = sectionSteps(point, bySide.L);
      for (const side of ['L', 'C', 'R']) ['E', 'N', 'H'].forEach((axis, i) => { worst = Math.max(worst, Math.abs(steps[side][i] - bySide[side][axis])); });
      // the intermediate values have their documented meaning
      assert.ok(Math.abs(Math.hypot(...steps.t) - 1) < 1e-12);
      assert.ok(Math.abs(steps.t[0] * steps.n[0] + steps.t[1] * steps.n[1]) < 1e-12);
      assert.ok(Math.abs(Math.hypot(steps.R[0] - steps.L[0], steps.R[1] - steps.L[1], steps.R[2] - steps.L[2]) - point.gauge) < 1e-9);
      assert.ok(Math.abs(steps.cant - bySide.L.cant_mm / 1000) < 1e-12);
    }
    assert.ok(worst < 1e-9, `largest difference ${worst} m`);
  });
}

test('rendered breakdown confirms agreement and contains every step', () => {
  const parsed = parseXML(demoXML()), {rows} = calculate(parsed.points);
  const point = parsed.points[5], bySide = Object.fromEntries(rows.filter(r => r.name === point.name).map(r => [r.side, r]));
  for (const lang of ['de', 'en', 'uk']) {
    const html = renderSteps(sectionSteps(point, bySide.L), bySide, {t: (k, p) => translate(lang, k, p), fmt: (v, d) => Number(v).toFixed(d), esc: s => String(s)});
    assert.match(html, /calc-ok/);
    assert.doesNotMatch(html, /calc-bad/);
    for (const [key, params] of [['ex.s1'], ['ex.s2'], ['ex.s3', {rail: 'L'}], ['ex.s4', {rail: 'R'}], ['ex.s5']]) assert.ok(html.includes(translate(lang, key, params)), `${lang} ${key}`);
    assert.match(html, /\*110001\+0{11}D105L /);
  }
});
