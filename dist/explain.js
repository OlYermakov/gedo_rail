/** Step-by-step breakdown of one cross-section.
 * `sectionSteps` repeats the formulas of engine.js `calculate` with named
 * intermediate values; tests/explain.test.mjs checks that it reproduces the
 * engine's L, C and R exactly. `renderSteps` turns them into HTML.
 */
import {writeGSI, millimeters} from './engine.js?v=1af3e36e3c';

export function sectionSteps(point, rowL) {
  const [PE, PN, PH] = point.p, theta = point.theta, {h, d, gauge: g, base: b, fixSign: sigma, refSign} = point;
  const t = [rowL.tE, rowL.tN], n = [t[1], -t[0]], k = rowL.grade;
  const sin = Math.sin(theta), cos = Math.cos(theta), phi = sigma * theta;
  const lateral = sigma * (h * sin - d * cos); // cross shift prism -> rail on the fixed side F, along n
  const along = h * k;                         // along-track shift prism -> F, along t
  const drop = d * sin + h * cos;              // prism height above F
  const F = [PE + n[0] * lateral + t[0] * along, PN + n[1] * lateral + t[1] * along, PH - drop];
  const gc = g * Math.cos(phi), gs = g * Math.sin(phi); // L -> R
  const L = sigma === 1 ? F : [F[0] - n[0] * gc, F[1] - n[1] * gc, F[2] - gs];
  const R = sigma === 1 ? [F[0] + n[0] * gc, F[1] + n[1] * gc, F[2] + gs] : F;
  const C = L.map((v, i) => v + 0.5 * (R[i] - v));
  const bearing = ((Math.atan2(t[0], t[1]) * 200 / Math.PI) + 400) % 400; // gon, clockwise from north
  return {P: [PE, PN, PH], theta, inclinationGon: theta * 200 / Math.PI, g, h, d, b, t, n, k, bearing, sigma, refSign, phi,
    orientation: point.orientation.slice(0, 3).join(' / '), fixed: sigma === 1 ? 'L' : 'R', other: sigma === 1 ? 'R' : 'L',
    lateral, along, drop, F, L, R, C, gc, gs, cant: refSign * b * Math.sin(phi), window: rowL.window.split('|'), chain: point.chain};
}

/** HTML for the breakdown. `t` translates keys, `fmt(value, digits)` formats numbers for the current language. */
export function renderSteps(steps, rows, {t, fmt, esc}) {
  const m = v => fmt(v, 4), mm = v => fmt(v * 1000, 3), unit = key => esc(t(key));
  const xyz = v => `(${m(v[0])}; ${m(v[1])}; ${m(v[2])})`;
  const vec = v => `(${fmt(v[0], 6)}; ${fmt(v[1], 6)})`;
  const signed = v => (v < 0 ? `(${fmt(v, 4)})` : fmt(v, 4));
  const mmIn = v => (v < 0 ? `(${mm(v)})` : mm(v)); // negative values inside a formula get brackets
  const row = (label, formula, value, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th><td class="calc-formula">${formula}</td><td class="calc-value">${value}</td></tr>`;
  const table = rowsHtml => `<table class="calc-table"><thead><tr><th>${unit('ex.colQuantity')}</th><th>${unit('ex.colFormula')}</th><th>${unit('ex.colValue')}</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
  const step = (num, key, body) => `<section class="calc-step"><h4><span class="calc-num">${num}</span>${unit(key)}</h4>${body}</section>`;
  const M = ` ${unit('unit.m')}`, MM = ` ${unit('unit.mm')}`, s = steps;

  const s1 = table(
    row(unit('ex.orientation'), 'FixSide / PrismSide / HeightRefSide', esc(s.orientation)) +
    row(unit('ex.prism'), 'P = (E; N; H)', xyz(s.P) + M) +
    row(unit('ex.incl'), 'θ = Inclination · π / 200', `${fmt(s.inclinationGon, 4)} gon = ${fmt(s.theta, 6)} rad`) +
    row(unit('ex.sigma'), 'σ = +1 (Left) / −1 (Right)', s.sigma > 0 ? '+1' : '−1') +
    row(unit('ex.phi'), 'φ = σ·θ', `${fmt(s.phi, 6)} rad`) +
    row(unit('ex.gauge'), 'g', m(s.g) + M) +
    row(unit('ex.h'), 'h = VerticalOffset + TargetHeight', m(s.h) + M) +
    row(unit('ex.d'), 'd = HorizontalOffset', m(s.d) + M) +
    row(unit('ex.base'), 'b = CantBase', m(s.b) + M) +
    row(unit('ex.chain'), 'TrueChainage', m(s.chain) + M));

  const s2 = `<p class="calc-note">${esc(t('ex.windowNote', {count: s.window.length, list: s.window.join(', ')}))}</p>` + table(
    row(unit('ex.tangent'), 't = (dE/ds; dN/ds) / |…|', vec(s.t)) +
    row(unit('ex.azimuth'), 'atan2(t<sub>E</sub>, t<sub>N</sub>)', `${fmt(s.bearing, 4)} gon`) +
    row(unit('ex.normal'), 'n = (t<sub>N</sub>; −t<sub>E</sub>)', vec(s.n)) +
    row(unit('ex.grade'), 'k = dH/ds', `${fmt(s.k, 6)} = ${fmt(s.k * 1000, 3)} ‰`));

  const F = s.fixed, Fc = `calc-result ${F.toLowerCase()}`, O = s.other, Oc = `calc-result ${O.toLowerCase()}`;
  const s3 = table(
    row(unit('ex.lateral'), `σ·(h·sin θ − d·cos θ)<br><small>= ${s.sigma > 0 ? '+' : '−'}(${m(s.h)}·sin θ − ${signed(s.d)}·cos θ)</small>`, mm(s.lateral) + MM) +
    row(unit('ex.along'), `h·k<br><small>= ${m(s.h)} · ${s.k < 0 ? `(${fmt(s.k, 6)})` : fmt(s.k, 6)}</small>`, mm(s.along) + MM) +
    row(unit('ex.drop'), `d·sin θ + h·cos θ`, mm(s.drop) + MM) +
    row(`${F}<sub>E</sub>`, `P<sub>E</sub> + n<sub>E</sub>·${mmIn(s.lateral)} mm + t<sub>E</sub>·${mmIn(s.along)} mm`, m(s.F[0]) + M, Fc) +
    row(`${F}<sub>N</sub>`, `P<sub>N</sub> + n<sub>N</sub>·${mmIn(s.lateral)} mm + t<sub>N</sub>·${mmIn(s.along)} mm`, m(s.F[1]) + M, Fc) +
    row(`${F}<sub>H</sub>`, `P<sub>H</sub> − ${mm(s.drop)} mm`, m(s.F[2]) + M, Fc));

  const other = s.sigma > 0 ? 'L + (n<sub>E</sub>·g·cos φ; n<sub>N</sub>·g·cos φ; g·sin φ)' : 'R − (n<sub>E</sub>·g·cos φ; n<sub>N</sub>·g·cos φ; g·sin φ)';
  const s4 = table(
    row(unit('ex.gcos'), 'g·cos φ', mm(s.gc) + MM) +
    row(unit('ex.gsin'), 'g·sin φ', mm(s.gs) + MM) +
    row(O, other, xyz(s[O]) + M, Oc) +
    row('C', '(L + R) / 2', xyz(s.C) + M, 'calc-result c') +
    row(unit('ex.cant'), `${s.refSign > 0 ? '' : '−'}b·sin φ`, mm(s.cant) + MM));

  let gsi = '';
  try { gsi = writeGSI(['L', 'C', 'R'].map(side => rows[side])).trim().split(/\r?\n/).map(line => `<code>${esc(line.trim())}</code>`).join(''); }
  catch { gsi = `<p class="calc-note">${unit('ex.gsiUnavailable')}</p>`; }
  const s5 = table(['L', 'C', 'R'].map(side => {
    const r = rows[side], mmInt = ['E', 'N', 'H'].map(axis => String(millimeters(r[axis])));
    return row(esc(r.point), `${m(r.E)} → ${mmInt[0]}<br>${m(r.N)} → ${mmInt[1]}<br>${m(r.H)} → ${mmInt[2]}`, MM.trim(), `calc-result ${side.toLowerCase()}`);
  }).join('')) + `<p class="calc-note">${unit('ex.gsiNote')}</p><div class="calc-gsi">${gsi}</div>`;

  // The breakdown must reproduce the engine; flag it loudly if it ever does not.
  const off = Math.max(...['L', 'C', 'R'].flatMap(side => ['E', 'N', 'H'].map((axis, i) => Math.abs(steps[side][i] - rows[side][axis]))));
  const check = off < 1e-6 ? `<p class="calc-ok">✓ ${unit('ex.check')}</p>` : `<p class="calc-bad">${unit('ex.mismatch')}</p>`;

  const titled = (num, key, params, body) => `<section class="calc-step"><h4><span class="calc-num">${num}</span>${esc(t(key, params))}</h4>${body}</section>`;
  return step(1, 'ex.s1', s1) + step(2, 'ex.s2', s2) + titled(3, 'ex.s3', {rail: F}, s3) + titled(4, 'ex.s4', {rail: O}, s4) + step(5, 'ex.s5', s5) + check;
}
