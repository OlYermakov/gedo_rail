/** GEDO Rec XML -> rail coordinates. RECONSTRUCTED 1.0 browser port.
 * Preserves the independently supplied Python model, including its first-order
 * grade correction. GedoCE_2.0 with FixSide = PrismSide (Left or Right) and
 * HeightRefSide Left or Right is covered by GEDO Office reference exports.
 * No network or storage access. All distances are metres unless labelled mm.
 */
import {translate} from './i18n.js?v=1af3e36e3c';
export const ENGINE_VERSION = 'RECONSTRUCTED 1.0 · browser 1.0';
export const POINT_CODE = '50';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_POINTS = 20000;
/** Errors carry a stable `code` and `params`; the UI translates them.
 * `message` is English so Node.js callers and tests get readable text. */
export class EngineError extends Error {
  constructor(code, params = {}) {
    super(translate('en', `err.${code}`, params));
    this.name = 'EngineError'; this.code = code; this.params = params;
  }
}
const fail = (code, params) => { throw new EngineError(code, params); };
const children = element => Array.from(element?.childNodes || []).filter(n => n.nodeType === 1);
function find(element, path) {
  return path.split('/').reduce((node, part) => children(node).find(n => n.nodeName === part), element);
}
function required(element, path) {
  const value = find(element, path)?.textContent?.trim();
  if (!value) fail('missingField', {path});
  return value;
}
function numberText(value, label) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) fail('invalidNumber', {label});
  const result = Number(value);
  if (!Number.isFinite(result)) fail('nonfiniteNumber', {label});
  return result;
}
const num = (element, path) => numberText(required(element, path), path);
const grid = (element, path) => ['East', 'North', 'Elevation'].map(key => num(element, `${path}/${key}`));
const keyOf = (name, side) => `${name}\u0000${side}`;
function checkTextSize(text) {
  if (typeof text !== 'string' || !text.trim()) fail('emptyFile');
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) fail('fileTooLarge');
}
/** Cant as GEDO Office reports it: height of the other rail above the height-reference rail, from the cant base. */
const cantOf = p => p.refSign * p.base * Math.sin(p.fixSign * p.theta);
export function parseXML(text) {
  checkTextSize(text);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('dtd');
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName('parsererror').length || root.nodeName === 'parsererror') fail('xmlUnreadable');
  if (root.nodeName !== 'JOBFile' || root.namespaceURI || root.getAttribute('product') !== 'GEDO Rec') fail('notGedo');
  const book = find(root, 'Fieldbook');
  if (!book) fail('noFieldbook');
  const state = {}, points = [], excluded = [], seen = new Set();
  const records = new Set(['UnitsRecord', 'StationRecord', 'TargetRecord', 'TrolleyRecord', 'AlignmentRecord', 'TrolleyOriRecord', 'WeatherRecord']);
  for (const element of children(book)) {
    if (records.has(element.nodeName)) state[element.nodeName] = element;
    if (element.nodeName !== 'PointRecord') continue;
    const name = required(element, 'Name');
    const deleted = required(element, 'Deleted');
    if (deleted === 'True' || required(element, 'Classification') !== 'Normal') { excluded.push(name); continue; }
    if (deleted !== 'False') fail('badDeleted', {name});
    if (!find(element, 'SensorValues')) fail('noSensorValues', {name});
    if (seen.has(name)) fail('duplicateSection', {name});
    seen.add(name);
    const needed = ['UnitsRecord', 'StationRecord', 'TargetRecord', 'TrolleyRecord', 'AlignmentRecord', 'TrolleyOriRecord'];
    for (const field of needed) if (!state[field]) fail('missingRecord', {name, record: field});
    const [u, st, tar, tr, al, ori] = needed.map(k => state[k]);
    if (required(u, 'Distance') !== 'Metres' || required(u, 'Angles') !== 'Gons') fail('units');
    if (required(tr, 'Name') !== 'GedoCE_2.0' || required(tr, 'Version') !== '2.0') fail('trolley');
    const orientation = ['FixSide', 'PrismSide', 'HeightRefSide', 'Chainage'].map(k => required(ori, k));
    // Verified against GEDO Office: prism on the fixed side (Left/Left or Right/Right), height reference on either side.
    const sides = ['Left', 'Right'];
    if (!sides.includes(orientation[0]) || orientation[1] !== orientation[0] || !sides.includes(orientation[2]) || !['Ascending', 'Descending'].includes(orientation[3])) fail('orientation', {name, orientation: orientation.join(' / ')});
    // fixSign: +1 trolley fixed side left, -1 right (the trolley is turned round, its inclination sensor reads the opposite sign).
    // refSign: +1 heights referenced to the left rail, -1 to the right rail (only changes the sign of the reported cant).
    const fixSign = orientation[0] === 'Left' ? 1 : -1, refSign = orientation[2] === 'Left' ? 1 : -1;
    const h = num(tr, 'FixSide/VerticalOffset') + num(tar, 'TargetHeight'), d = num(tr, 'FixSide/HorizontalOffset');
    const gauge = num(element, 'SensorValues/Gauge'), theta = num(element, 'SensorValues/Inclination') * Math.PI / 200;
    const chain = num(element, 'SensorValues/TrueChainage'), base = num(al, 'CantBase'), nominal = num(al, 'ReferenceGauge');
    const p = grid(element, 'ComputedGrid');
    if (!(gauge > 0 && base > 0 && nominal > 0 && h > 0 && Math.abs(theta) < Math.PI / 2)) fail('geometry', {name});
    if (num(st, 'ScaleFactor') !== 1) fail('scale');
    if (state.WeatherRecord && required(state.WeatherRecord, 'Active') !== 'False') fail('weather');
    const az = (num(element, 'Circle/HorizontalCircle') + num(st, 'Orientation')) * Math.PI / 200;
    const zen = num(element, 'Circle/VerticalCircle') * Math.PI / 200;
    const prismConstant = num(tar, 'PrismConstant'), dist = num(element, 'Circle/EDMDistance') + prismConstant;
    const origin = grid(st, 'Grid'); origin[2] += num(st, 'InstrumentHeight');
    const check = [Math.sin(az) * Math.sin(zen), Math.cos(az) * Math.sin(zen), Math.cos(zen)].map((v, i) => origin[i] + dist * v);
    const line = required(element, 'LineName'), station = required(st, 'Name');
    // Everything that changes the geometry. The chainage direction does not (it only decides what counts as running
    // backwards), so a change of that setting alone does not split the survey.
    const context = JSON.stringify([line, st.getAttribute('ID') || null, tr.getAttribute('ID') || null, h, d, base, nominal, orientation.slice(0, 3), prismConstant, required(tar, 'TargetType')]);
    points.push({name, line, p, gauge, theta, chain, h, d, base, nominal, orientation, fixSign, refSign, station, context, raw_residual: check.map((v, i) => (v - p[i]) * 1000)});
    if (points.length > MAX_POINTS) fail('tooManySections', {max: MAX_POINTS});
  }
  if (!points.length) fail('noValidPoints');
  return {points, excluded, metadata: {
    project: root.getAttribute('jobName') || 'GEDO', version: root.getAttribute('version') || '',
    timestamp: root.getAttribute('TimeStamp') || '', count: points.length,
    lines: [...new Set(points.map(p => p.line))], stations: [...new Set(points.map(p => p.station))],
    orientations: [...new Map(points.map(p => [p.orientation.join('/'), p.orientation])).values()],
    orientation: points[0].orientation, line: points[0].line, station: points[0].station,
    chainageStart: points[0].chain, chainageEnd: points.at(-1).chain,
    gaugeMin: Math.min(...points.map(p => p.gauge)) * 1000, gaugeMax: Math.max(...points.map(p => p.gauge)) * 1000,
    cantMin: Math.min(...points.map(cantOf)) * 1000,
    cantMax: Math.max(...points.map(cantOf)) * 1000
  }};
}
export function segments(points, maxGap = 3, minStep = 0.001) {
  if (!points.length) fail('noPoints');
  if (!Number.isFinite(maxGap) || !(0 < minStep && minStep < maxGap)) fail('gapThreshold');
  const runs = [], breaks = []; let run = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1], q = points[i];
    const step = Math.hypot(q.p[0] - prev.p[0], q.p[1] - prev.p[1]), ds = q.chain - prev.chain;
    const sign = q.orientation[3] === 'Ascending' ? 1 : -1;
    let reason = null;
    if (q.context !== prev.context) reason = 'configuration/station/line changed';
    // A duplicate is decided by position. Real GEDO Rec files contain sections where the trolley moved but
    // TrueChainage did not update (same value as before); those are valid and must not stop the calculation.
    else if (step < minStep) fail('tooClose', {a: prev.name, b: q.name});
    // Gaps are decided by position: the chainage counter can be reset or slip (real files: a jump of 254 m
    // across 0.5 m, or 6.4 m across 2 m). A backwards chainage step only counts when it is plausible as movement.
    else if (step > maxGap) reason = 'gap';
    else if (ds * sign < -minStep && Math.abs(ds) <= maxGap) reason = 'chainage reversal';
    if (reason) { runs.push(run); breaks.push([prev.name, q.name, reason]); run = []; }
    run.push(q);
  }
  runs.push(run); return {runs, breaks};
}
// Householder QR solves the local 5 x 4 least-squares problem for all three axes.
// A and V use coordinates relative to the current observation, never global ENH.
function leastSquares(A, V) {
  const R = A.map(row => [...row]), B = V.map(row => [...row]);
  const m = R.length, n = R[0].length;
  const scale = Math.max(...R.flat().map(Math.abs));
  for (let k = 0; k < n; k++) {
    const x = R.slice(k).map(row => row[k]), norm = Math.hypot(...x);
    if (norm <= scale * Number.EPSILON * 32) fail('degenerate');
    const alpha = x[0] >= 0 ? -norm : norm;
    x[0] -= alpha; const length = Math.hypot(...x), v = x.map(value => value / length);
    for (let col = k; col < n; col++) {
      let dot = 0; for (let r = k; r < m; r++) dot += v[r - k] * R[r][col];
      for (let r = k; r < m; r++) R[r][col] -= 2 * v[r - k] * dot;
    }
    for (let col = 0; col < 3; col++) {
      let dot = 0; for (let r = k; r < m; r++) dot += v[r - k] * B[r][col];
      for (let r = k; r < m; r++) B[r][col] -= 2 * v[r - k] * dot;
    }
    R[k][k] = alpha;
  }
  const result = Array.from({length: n}, () => [0, 0, 0]);
  for (let i = n - 1; i >= 0; i--) for (let col = 0; col < 3; col++) {
    let val = B[i][col]; for (let j = i + 1; j < n; j++) val -= R[i][j] * result[j][col];
    result[i][col] = val / R[i][i];
  }
  return result;
}
/** Direction window: as many consecutive nodes as fit into WINDOW_SPAN metres (at the segment's median node
 * spacing), at least 5, at most MAX_WINDOW, odd. Chosen by simulation against known geometry (straights,
 * clothoids, R 100-600 m, spacing 0.5-3 m, noise 0-1 mm) and by two independent real passes over the same
 * rails: more nodes average out the measurement noise of the prism positions, a longer span adds bias in
 * curves; about 12 m balances both. At a spacing of 3 m or more this is the original 5-node window. */
export const WINDOW_SPAN = 12, MIN_WINDOW = 5, MAX_WINDOW = 11;
export function windowSize(s) {
  const steps = s.slice(1).map((v, k) => v - s[k]).sort((a, b) => a - b), median = steps[Math.floor(steps.length / 2)] || Infinity;
  let w = MIN_WINDOW;
  while (w + 2 <= MAX_WINDOW && (w + 1) * median <= WINDOW_SPAN) w += 2;
  const available = s.length % 2 ? s.length : s.length - 1;
  return Math.max(MIN_WINDOW, Math.min(w, available));
}
/** Sections closer than this (horizontally) are not used as separate nodes for the direction estimate. */
export const MIN_DIRECTION_SPACING = 0.25;
/** A prism on a trolley that stands on the rails cannot leave the line of its neighbours by this much. */
export const OUTLIER_LIMIT = 0.10;
/** Removes gross outliers (prism not on the track) one at a time, worst first. Each section is compared with
 * the straight line through its nearest usable neighbours within maxGap (same configuration): the previous
 * and next one, or two on one side at the ends. Neighbours closer than MIN_DIRECTION_SPACING to the section
 * or to each other are skipped. Returns [name, across_m, vertical_m] for every removed section. */
export function implausible(points, maxGap = 3) {
  const keep = points.slice(), removed = [];
  const dist = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
  const deviation = (q, a, b) => {
    const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], len = Math.hypot(dx, dy);
    const ex = q.p[0] - a.p[0], ey = q.p[1] - a.p[1], along = (ex * dx + ey * dy) / len;
    return {across: (ex * dy - ey * dx) / len, vertical: q.p[2] - (a.p[2] + (b.p[2] - a.p[2]) * along / len)};
  };
  for (;;) {
    let worst = null;
    keep.forEach((q, i) => {
      const side = step => {
        const found = [];
        for (let j = i + step; j >= 0 && j < keep.length && found.length < 2; j += step) {
          const c = keep[j];
          if (c.context !== q.context || dist(c, q) > maxGap) break;
          if (dist(c, q) >= MIN_DIRECTION_SPACING && (!found.length || dist(c, found[found.length - 1]) >= MIN_DIRECTION_SPACING)) found.push(c);
        }
        return found;
      };
      const prev = side(-1), next = side(1);
      const pair = prev.length && next.length ? [prev[0], next[0]] : next.length === 2 ? next : prev.length === 2 ? [prev[1], prev[0]] : null;
      if (!pair) return;
      const dev = deviation(q, pair[0], pair[1]), size = Math.max(Math.abs(dev.across), Math.abs(dev.vertical));
      if (size > OUTLIER_LIMIT && (!worst || size > worst.size)) worst = {i, size, ...dev};
    });
    if (!worst) break;
    removed.push([keep[worst.i].name, worst.across, worst.vertical]);
    keep.splice(worst.i, 1);
  }
  return {keep, removed};
}

export function calculate(points, maxGap = 3) {
  const {keep, removed: outliers} = implausible(points, maxGap);
  if (!keep.length) fail('noPoints');
  const {runs, breaks} = segments(keep, maxGap), rows = [], merged = [];
  runs.forEach((run, segmentIndex) => {
    // Direction nodes: a re-measurement a few centimetres from the previous section (even slightly behind it)
    // would bend the fitted curve; it replaces that section as a node, the later measurement wins.
    // Every section still gets coordinates from its own prism position. With normal spacing nodes = sections.
    const nodes = [], nodeOf = [];
    run.forEach((q, i) => {
      const last = nodes.length ? run[nodes[nodes.length - 1]] : null;
      const gap = last ? Math.hypot(q.p[0] - last.p[0], q.p[1] - last.p[1]) : Infinity;
      if (gap < MIN_DIRECTION_SPACING) { merged.push([last.name, q.name, gap]); nodes[nodes.length - 1] = i; }
      else nodes.push(i);
      nodeOf[i] = nodes.length - 1;
    });
    if (nodes.length < 5) fail('shortSegment', {segment: segmentIndex + 1, count: nodes.length});
    const node = k => run[nodes[k]], s = [0];
    for (let k = 1; k < nodes.length; k++) s.push(s[k - 1] + Math.hypot(node(k).p[0] - node(k - 1).p[0], node(k).p[1] - node(k - 1).p[1]));
    const w = windowSize(s);
    for (let i = 0; i < run.length; i++) {
      const q = run[i], at = nodeOf[i], o = node(at), j = Math.min(Math.max(at - (w - 1) / 2, 0), nodes.length - w);
      const window = nodes.slice(j, j + w).map(k => run[k]);
      const u = s.slice(j, j + w).map(value => value - s[at]);
      const A = u.map(value => [1, value, value * value, value * value * value]);
      const V = window.map(p => p.p.map((value, axis) => value - o.p[axis]));
      const coeff = leastSquares(A, V), tangent = coeff[1].slice(0, 2), norm = Math.hypot(...tangent);
      const last = window[window.length - 1];
      if (norm < 1e-8 || tangent[0] * (last.p[0] - window[0].p[0]) + tangent[1] * (last.p[1] - window[0].p[1]) <= 0) fail('direction', {name: q.name});
      const t = tangent.map(v => v / norm), n = [t[1], -t[0]], grade = coeff[1][2];
      const {theta: a, h, d, gauge: g} = q;
      // The prism stands on the fixed side; F is that rail's point. For a turned trolley (fixSign -1) the
      // cross shift changes sign and the rail tilt is phi = -theta. Height formula is the same for both.
      const fix = q.fixSign, phi = fix * a;
      const lateral = fix * (h * Math.sin(a) - d * Math.cos(a));
      const F = [q.p[0] + n[0] * lateral + t[0] * (h * grade), q.p[1] + n[1] * lateral + t[1] * (h * grade), q.p[2] - (d * Math.sin(a) + h * Math.cos(a))];
      const delta = [n[0] * g * Math.cos(phi), n[1] * g * Math.cos(phi), g * Math.sin(phi)]; // L -> R
      const L = fix === 1 ? F : F.map((v, axis) => v - delta[axis]);
      for (const [side, fraction] of [['L', 0], ['C', 0.5], ['R', 1]]) {
        const xyz = L.map((v, axis) => v + fraction * delta[axis]);
        if (!xyz.every(Number.isFinite)) fail('nonfiniteResult', {name: q.name});
        rows.push({name: q.name, point: q.name + side, code: POINT_CODE, side, line: q.line, chainage_m: q.chain, gauge_mm: g * 1000,
          cant_mm: cantOf(q) * 1000, E: xyz[0], N: xyz[1], H: xyz[2], segment: segmentIndex + 1,
          grade, tE: t[0], tN: t[1], window: window.map(p => p.name).join('|')});
      }
    }
  });
  return {rows, breaks, merged, outliers};
}
// Round the shortest decimal representation, exactly as Decimal(str(float(x)))
// with ROUND_HALF_UP. BigInt avoids lost digits at GSI's 16-digit boundary.
export function millimeters(value) {
  if (!Number.isFinite(value)) fail('coordNonfinite');
  const negative = value < 0, [mantissa, exponent = '0'] = Math.abs(value).toString().toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  let integer = BigInt(whole + fraction), power = Number(exponent) - fraction.length + 3;
  if (power >= 0) integer *= 10n ** BigInt(power);
  else { const divisor = 10n ** BigInt(-power); integer = integer / divisor + ((integer % divisor) * 2n >= divisor ? 1n : 0n); }
  return negative ? -integer : integer;
}
export function writeGSI(rows) {
  if (!rows.length) fail('noExportPoints');
  if (rows.length > 9999) fail('gsiTooMany');
  const names = new Set();
  const output = rows.map((row, i) => {
    const name = row.point;
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(name) || name.startsWith('0')) fail('gsiBadName', {name});
    if (names.has(name)) fail('gsiDuplicate', {name}); names.add(name);
    const words = [`11${String(i + 1).padStart(4, '0')}+${name.padStart(16, '0')}`];
    for (const [wi, axis] of [['81', 'E'], ['82', 'N'], ['83', 'H']]) {
      const value = millimeters(row[axis]), absolute = value < 0n ? -value : value;
      if (absolute >= 10n ** 16n) fail('gsiFieldWidth');
      words.push(`${wi}..00${value < 0n ? '-' : '+'}${String(absolute).padStart(16, '0')}`);
    }
    words.push(`71....+${POINT_CODE.padStart(16, '0')}`);
    return `*${words.join(' ')} \r\n`;
  }).join('');
  const decoded = readGSI(output);
  decoded.forEach((r, i) => {
    if (r.point !== rows[i].point || r.code !== POINT_CODE || ['E', 'N', 'H'].some(axis => r[axis] !== millimeters(rows[i][axis]))) fail('gsiRoundtrip');
  });
  return output;
}
export function readGSI(text) {
  return text.split(/\r?\n/).filter(Boolean).map((line, i) => {
    if (!line.startsWith('*')) fail('gsiExpected');
    const words = line.slice(1).trim().split(/\s+/);
    if (![4, 5].includes(words.length) || !/^11\d{4}\+[0-9A-Za-z_-]{16}$/.test(words[0]) || Number(words[0].slice(2, 6)) !== i + 1) fail('gsiBadBlock');
    const result = {point: words[0].slice(7).replace(/^0+/, '')};
    [['81', 'E'], ['82', 'N'], ['83', 'H']].forEach(([wi, axis], j) => {
      if (!new RegExp(`^${wi}\\.\\.00[+-]\\d{16}$`).test(words[j + 1])) fail('gsiBadCoordWord');
      result[axis] = BigInt(words[j + 1].slice(6));
    });
    if (words.length === 5) {
      if (!/^71\.\.\.\.\+\d{16}$/.test(words[4])) fail('gsiBadCodeWord');
      result.code = words[4].slice(7).replace(/^0+/, '') || '0';
    }
    return result;
  });
}
const csvValue = value => {
  const text = String(value ?? ''); return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export function writeCSV(rows) {
  if (!rows.length) fail('noRows');
  const fields = [...new Set(rows.flatMap(row => Object.keys(row)))]; // rows may differ (e.g. sections without a reference)
  return '\uFEFF' + [fields.map(csvValue).join(';'), ...rows.map(row => fields.map(k => csvValue(row[k])).join(';'))].join('\r\n') + '\r\n';
}
function parseCommaCSV(text) {
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; closed = true; } }
      else field += c;
    } else if (c === '"' && !field.length && !closed) quoted = true;
    else if (c === ',') { row.push(field); field = ''; closed = false; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = ''; closed = false;
    } else {
      if (closed) fail('csvQuotes');
      field += c;
    }
  }
  if (quoted) fail('csvUnclosed');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
export function parseReference(text) {
  checkTextSize(text); const data = parseCommaCSV(text), result = new Map();
  const settings = ['Berechnung der Achse: D = gemessene Spurweite / 2', 'Lagebezug fuer Schienenpunkte: Schieneninnenkante', 'Hoehenbezug fuer Schienenpunkte: Schieneninnenkante'];
  if (settings.some((value, i) => data[i + 1]?.length !== 1 || data[i + 1][0] !== value)) fail('refSettings');
  const expected = ['Name', 'Code', ...['Links', 'Mitte', 'Rechts'].flatMap(side => ['Rechtsw.', 'Hochw.', 'Hoehe'].map(k => `${k}(${side})[m]`))];
  if (expected.some((value, i) => data[4]?.[i] !== value)) fail('refColumns');
  for (const row of data.slice(5)) {
    if (!row[0]) continue;
    if (row.length < 15) fail('refIncomplete', {name: row[0]});
    for (const [k, side] of [...'LCR'].entries()) {
      const key = keyOf(row[0], side);
      if (result.has(key)) fail('refDuplicate', {name: row[0]});
      const xyz = row.slice(2 + 3 * k, 5 + 3 * k).map((v, j) => numberText(v.trim(), `${row[0]} / ${side} / ${j}`));
      result.set(key, {xyz, cant: numberText(row[11].trim(), 'cant'), gauge: numberText(row[12].trim(), 'gauge'), chain: numberText(row[13].trim(), 'chainage'), line: row[14]});
    }
    if (result.size > MAX_POINTS * 3) fail('refTooMany');
  }
  if (!result.size) fail('refEmpty'); return result;
}
export function compare(rows, reference) {
  const refs = typeof reference === 'string' ? parseReference(reference) : reference;
  if (!(refs instanceof Map)) fail('badReference');
  // Every reference section must exist in the project (otherwise it is another project's export). GEDO Office
  // exports often leave sections out; those are listed in `unmatched` and simply not compared.
  const keys = new Set(rows.map(r => keyOf(r.name, r.side)));
  if (!refs.size || [...refs.keys()].some(k => !keys.has(k))) fail('setsMismatch');
  const unmatched = [...new Set(rows.filter(r => !refs.has(keyOf(r.name, r.side))).map(r => r.name))];
  const qc = rows.map(row => {
    const ref = refs.get(keyOf(row.name, row.side));
    if (!ref) return {...row};
    if (ref.line !== row.line || Math.abs(ref.chain - row.chainage_m) > 0.001 || Math.abs(ref.gauge - row.gauge_mm) > 0.051) fail('sectionMismatch', {point: row.point});
    const [dE_mm, dN_mm, dH_mm] = ['E', 'N', 'H'].map((axis, i) => (row[axis] - ref.xyz[i]) * 1000);
    const dXY_mm = Math.hypot(dE_mm, dN_mm);
    // Split the plan difference along our track direction: across the track it checks the computation itself;
    // along the track it mainly shows how differently GEDO Office estimates the direction of the track.
    const dAcross_mm = dE_mm * row.tN - dN_mm * row.tE, dAlong_mm = dE_mm * row.tE + dN_mm * row.tN;
    return {...row, ref_E: ref.xyz[0], ref_N: ref.xyz[1], ref_H: ref.xyz[2], ref_cant_mm: ref.cant, dCant_mm: row.cant_mm - ref.cant,
      dE_mm, dN_mm, dH_mm, dXY_mm, d3D_mm: Math.hypot(dXY_mm, dH_mm), dAcross_mm, dAlong_mm};
  });
  const compared = qc.filter(r => r.dXY_mm !== undefined), stats = {};
  for (const side of 'LCR') {
    const sub = compared.filter(r => r.side === side), n = sub.length;
    stats[side] = {n};
    for (const field of ['dE_mm', 'dN_mm', 'dH_mm', 'dXY_mm', 'd3D_mm', 'dAcross_mm', 'dAlong_mm']) {
      const values = sub.map(r => r[field]);
      stats[side][field] = {max_abs: values.reduce((max, v) => Math.max(max, Math.abs(v)), 0), rms: n ? Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / n) : 0};
    }
    stats[side].XY_gt_1mm = sub.filter(r => r.dXY_mm > 1).map(r => ({point: r.point, dXY_mm: r.dXY_mm}));
    stats[side].H_gt_1mm = sub.filter(r => Math.abs(r.dH_mm) > 1).map(r => r.point);
    stats[side].across_or_H_gt_1mm = sub.filter(r => Math.abs(r.dAcross_mm) > 1 || Math.abs(r.dH_mm) > 1).map(r => r.point);
  }
  const rails = compared.filter(r => r.side !== 'C');
  const summary = {
    points: compared.length, railPoints: rails.length, unmatched,
    maxXY: compared.reduce((max, r) => Math.max(max, r.dXY_mm), 0), maxH: compared.reduce((max, r) => Math.max(max, Math.abs(r.dH_mm)), 0),
    rmsXY: Math.sqrt(compared.reduce((sum, r) => sum + r.dXY_mm ** 2, 0) / compared.length),
    maxAcross: compared.reduce((max, r) => Math.max(max, Math.abs(r.dAcross_mm)), 0),
    maxAlong: compared.reduce((max, r) => Math.max(max, Math.abs(r.dAlong_mm)), 0),
    over1mm: compared.filter(r => Math.abs(r.dAcross_mm) > 1 || Math.abs(r.dH_mm) > 1).length,
    railWithin1mm: rails.filter(r => Math.abs(r.dAcross_mm) <= 1 && Math.abs(r.dH_mm) <= 1).length,
    cantMaxDifference: compared.reduce((max, r) => Math.max(max, Math.abs(r.dCant_mm)), 0)
  };
  return {rows: qc, stats, summary};
}
