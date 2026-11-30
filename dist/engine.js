/** GEDO Rec XML -> rail coordinates. RECONSTRUCTED 1.0 browser port.
 * Preserves the independently supplied Python model, including its first-order
 * grade correction. Only GedoCE_2.0 with Left/Left/Left has reference coverage.
 * No network or storage access. All distances are metres unless labelled mm.
 */
export const ENGINE_VERSION = 'RECONSTRUCTED 1.0 · browser 1.0';
export const POINT_CODE = '50';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_POINTS = 20000;
const fail = message => { throw new Error(message); };
const children = element => Array.from(element?.childNodes || []).filter(n => n.nodeType === 1);
function find(element, path) {
  return path.split('/').reduce((node, part) => children(node).find(n => n.nodeName === part), element);
}
function required(element, path) {
  const value = find(element, path)?.textContent?.trim();
  if (!value) fail(`Отсутствует обязательное поле ${path}.`);
  return value;
}
function numberText(value, label) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) fail(`Некорректное число в ${label}.`);
  const result = Number(value);
  if (!Number.isFinite(result)) fail(`Неконечное число в ${label}.`);
  return result;
}
const num = (element, path) => numberText(required(element, path), path);
const grid = (element, path) => ['East', 'North', 'Elevation'].map(key => num(element, `${path}/${key}`));
const keyOf = (name, side) => `${name}\u0000${side}`;
function checkTextSize(text) {
  if (typeof text !== 'string' || !text.trim()) fail('Файл пуст.');
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) fail('Размер файла превышает 20 МБ.');
}
export function parseXML(text) {
  checkTextSize(text);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('XML с DTD или объявлениями сущностей не поддерживается.');
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName('parsererror').length || root.nodeName === 'parsererror') fail('Не удалось прочитать XML. Проверьте структуру файла.');
  if (root.nodeName !== 'JOBFile' || root.namespaceURI || root.getAttribute('product') !== 'GEDO Rec') fail('Ожидается XML проекта GEDO Rec с корнем JOBFile.');
  const book = find(root, 'Fieldbook');
  if (!book) fail('В XML отсутствует Fieldbook.');
  const state = {}, points = [], excluded = [], seen = new Set();
  const records = new Set(['UnitsRecord', 'StationRecord', 'TargetRecord', 'TrolleyRecord', 'AlignmentRecord', 'TrolleyOriRecord', 'WeatherRecord']);
  for (const element of children(book)) {
    if (records.has(element.nodeName)) state[element.nodeName] = element;
    if (element.nodeName !== 'PointRecord') continue;
    const name = required(element, 'Name');
    const deleted = required(element, 'Deleted');
    if (deleted === 'True' || required(element, 'Classification') !== 'Normal') { excluded.push(name); continue; }
    if (deleted !== 'False') fail(`${name}: некорректный признак Deleted.`);
    if (!find(element, 'SensorValues')) fail(`${name}: отсутствуют SensorValues.`);
    if (seen.has(name)) fail(`Повторяется имя сечения ${name}. Разделите съёмки или исправьте имена.`);
    seen.add(name);
    const needed = ['UnitsRecord', 'StationRecord', 'TargetRecord', 'TrolleyRecord', 'AlignmentRecord', 'TrolleyOriRecord'];
    for (const field of needed) if (!state[field]) fail(`${name}: перед точкой отсутствует ${field}.`);
    const [u, st, tar, tr, al, ori] = needed.map(k => state[k]);
    if (required(u, 'Distance') !== 'Metres' || required(u, 'Angles') !== 'Gons') fail('Поддерживаются только метры и гоны (Metres / Gons).');
    if (required(tr, 'Name') !== 'GedoCE_2.0' || required(tr, 'Version') !== '2.0') fail('Поддерживается только тележка GedoCE_2.0 версии 2.0.');
    const orientation = ['FixSide', 'PrismSide', 'HeightRefSide', 'Chainage'].map(k => required(ori, k));
    if (orientation.slice(0, 3).some(v => v !== 'Left') || !['Ascending', 'Descending'].includes(orientation[3])) fail(`${name}: неподдерживаемая ориентация ${orientation.join(' / ')}. Проверена только Left / Left / Left.`);
    const h = num(tr, 'FixSide/VerticalOffset') + num(tar, 'TargetHeight'), d = num(tr, 'FixSide/HorizontalOffset');
    const gauge = num(element, 'SensorValues/Gauge'), theta = num(element, 'SensorValues/Inclination') * Math.PI / 200;
    const chain = num(element, 'SensorValues/TrueChainage'), base = num(al, 'CantBase'), nominal = num(al, 'ReferenceGauge');
    const p = grid(element, 'ComputedGrid');
    if (!(gauge > 0 && base > 0 && nominal > 0 && h > 0 && Math.abs(theta) < Math.PI / 2)) fail(`${name}: некорректные геометрические параметры.`);
    if (num(st, 'ScaleFactor') !== 1) fail('Масштаб станции, отличный от 1, пока не проверен.');
    if (state.WeatherRecord && required(state.WeatherRecord, 'Active') !== 'False') fail('Активные атмосферные поправки пока не проверены.');
    const az = (num(element, 'Circle/HorizontalCircle') + num(st, 'Orientation')) * Math.PI / 200;
    const zen = num(element, 'Circle/VerticalCircle') * Math.PI / 200;
    const prismConstant = num(tar, 'PrismConstant'), dist = num(element, 'Circle/EDMDistance') + prismConstant;
    const origin = grid(st, 'Grid'); origin[2] += num(st, 'InstrumentHeight');
    const check = [Math.sin(az) * Math.sin(zen), Math.cos(az) * Math.sin(zen), Math.cos(zen)].map((v, i) => origin[i] + dist * v);
    const line = required(element, 'LineName'), station = required(st, 'Name');
    const context = JSON.stringify([line, st.getAttribute('ID') || null, tr.getAttribute('ID') || null, h, d, base, nominal, orientation, prismConstant, required(tar, 'TargetType')]);
    points.push({name, line, p, gauge, theta, chain, h, d, base, nominal, orientation, station, context, raw_residual: check.map((v, i) => (v - p[i]) * 1000)});
    if (points.length > MAX_POINTS) fail(`Слишком много сечений: предел ${MAX_POINTS}.`);
  }
  if (!points.length) fail('В проекте нет действительных измерений пути.');
  return {points, excluded, metadata: {
    project: root.getAttribute('jobName') || 'Проект GEDO', version: root.getAttribute('version') || '',
    timestamp: root.getAttribute('TimeStamp') || '', count: points.length,
    lines: [...new Set(points.map(p => p.line))], stations: [...new Set(points.map(p => p.station))],
    orientations: [...new Map(points.map(p => [p.orientation.join('/'), p.orientation])).values()],
    orientation: points[0].orientation, line: points[0].line, station: points[0].station,
    chainageStart: points[0].chain, chainageEnd: points.at(-1).chain,
    gaugeMin: Math.min(...points.map(p => p.gauge)) * 1000, gaugeMax: Math.max(...points.map(p => p.gauge)) * 1000,
    cantMin: Math.min(...points.map(p => p.base * Math.sin(p.theta))) * 1000,
    cantMax: Math.max(...points.map(p => p.base * Math.sin(p.theta))) * 1000
  }};
}
export function segments(points, maxGap = 3, minStep = 0.001) {
  if (!points.length) fail('Нет точек для расчёта.');
  if (!Number.isFinite(maxGap) || !(0 < minStep && minStep < maxGap)) fail('Порог разрыва должен быть больше 0,001 м.');
  const runs = [], breaks = []; let run = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1], q = points[i];
    const step = Math.hypot(q.p[0] - prev.p[0], q.p[1] - prev.p[1]), ds = q.chain - prev.chain;
    const sign = q.orientation[3] === 'Ascending' ? 1 : -1;
    let reason = null;
    if (q.context !== prev.context) reason = 'configuration/station/line changed';
    else if (step < minStep || Math.abs(ds) < minStep) fail(`${prev.name} / ${q.name}: повторное или слишком близкое измерение.`);
    else if (step > maxGap || Math.abs(ds) > maxGap) reason = 'gap';
    else if (ds * sign <= 0) reason = 'chainage reversal';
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
    if (norm <= scale * Number.EPSILON * 32) fail('Неустойчивая оценка направления: вырожденное окно измерений.');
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
export function calculate(points, maxGap = 3) {
  const {runs, breaks} = segments(points, maxGap), rows = [];
  runs.forEach((run, segmentIndex) => {
    if (run.length < 5) fail(`В сегменте ${segmentIndex + 1} только ${run.length} сечений. Для расчёта нужно не менее пяти.`);
    const s = [0];
    for (let i = 1; i < run.length; i++) s.push(s[i - 1] + Math.hypot(run[i].p[0] - run[i - 1].p[0], run[i].p[1] - run[i - 1].p[1]));
    for (let i = 0; i < run.length; i++) {
      const q = run[i], j = Math.min(Math.max(i - 2, 0), run.length - 5), window = run.slice(j, j + 5);
      const u = s.slice(j, j + 5).map(value => value - s[i]);
      const A = u.map(value => [1, value, value * value, value * value * value]);
      const V = window.map(p => p.p.map((value, axis) => value - q.p[axis]));
      const coeff = leastSquares(A, V), tangent = coeff[1].slice(0, 2), norm = Math.hypot(...tangent);
      if (norm < 1e-8 || tangent[0] * (window[4].p[0] - window[0].p[0]) + tangent[1] * (window[4].p[1] - window[0].p[1]) <= 0) fail(`${q.name}: не удалось определить направление пути.`);
      const t = tangent.map(v => v / norm), n = [t[1], -t[0]], grade = coeff[1][2];
      const {theta: a, h, d, gauge: g} = q;
      const lateral = h * Math.sin(a) - d * Math.cos(a);
      const L = [q.p[0] + n[0] * lateral + t[0] * (h * grade), q.p[1] + n[1] * lateral + t[1] * (h * grade), q.p[2] - (d * Math.sin(a) + h * Math.cos(a))];
      const delta = [n[0] * g * Math.cos(a), n[1] * g * Math.cos(a), g * Math.sin(a)];
      for (const [side, fraction] of [['L', 0], ['C', 0.5], ['R', 1]]) {
        const xyz = L.map((v, axis) => v + fraction * delta[axis]);
        if (!xyz.every(Number.isFinite)) fail(`${q.name}: результат расчёта не является конечным числом.`);
        rows.push({name: q.name, point: q.name + side, code: POINT_CODE, side, line: q.line, chainage_m: q.chain, gauge_mm: g * 1000,
          cant_mm: q.base * Math.sin(a) * 1000, E: xyz[0], N: xyz[1], H: xyz[2], segment: segmentIndex + 1,
          grade, tE: t[0], tN: t[1], window: window.map(p => p.name).join('|')});
      }
    }
  });
  return {rows, breaks};
}
// Round the shortest decimal representation, exactly as Decimal(str(float(x)))
// with ROUND_HALF_UP. BigInt avoids lost digits at GSI's 16-digit boundary.
export function millimeters(value) {
  if (!Number.isFinite(value)) fail('Координата должна быть конечным числом.');
  const negative = value < 0, [mantissa, exponent = '0'] = Math.abs(value).toString().toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  let integer = BigInt(whole + fraction), power = Number(exponent) - fraction.length + 3;
  if (power >= 0) integer *= 10n ** BigInt(power);
  else { const divisor = 10n ** BigInt(-power); integer = integer / divisor + ((integer % divisor) * 2n >= divisor ? 1n : 0n); }
  return negative ? -integer : integer;
}
export function writeGSI(rows) {
  if (!rows.length) fail('Нет точек для экспорта.');
  if (rows.length > 9999) fail('GSI содержит более 9999 точек. Выберите один рельс или разделите исходный проект.');
  const names = new Set();
  const output = rows.map((row, i) => {
    const name = row.point;
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(name) || name.startsWith('0')) fail(`Имя ${name} не подходит для GSI: нужно до 16 латинских букв, цифр, _ или -, без ведущего 0.`);
    if (names.has(name)) fail(`Повторяется имя точки GSI ${name}.`); names.add(name);
    const words = [`11${String(i + 1).padStart(4, '0')}+${name.padStart(16, '0')}`];
    for (const [wi, axis] of [['81', 'E'], ['82', 'N'], ['83', 'H']]) {
      const value = millimeters(row[axis]), absolute = value < 0n ? -value : value;
      if (absolute >= 10n ** 16n) fail('Координата превышает допустимую ширину поля GSI.');
      words.push(`${wi}..00${value < 0n ? '-' : '+'}${String(absolute).padStart(16, '0')}`);
    }
    words.push(`71....+${POINT_CODE.padStart(16, '0')}`);
    return `*${words.join(' ')} \r\n`;
  }).join('');
  const decoded = readGSI(output);
  decoded.forEach((r, i) => {
    if (r.point !== rows[i].point || r.code !== POINT_CODE || ['E', 'N', 'H'].some(axis => r[axis] !== millimeters(rows[i][axis]))) fail('Ошибка обратной проверки GSI.');
  });
  return output;
}
export function readGSI(text) {
  return text.split(/\r?\n/).filter(Boolean).map((line, i) => {
    if (!line.startsWith('*')) fail('Ожидается GSI-16.');
    const words = line.slice(1).trim().split(/\s+/);
    if (![4, 5].includes(words.length) || !/^11\d{4}\+[0-9A-Za-z_-]{16}$/.test(words[0]) || Number(words[0].slice(2, 6)) !== i + 1) fail('Некорректный блок GSI.');
    const result = {point: words[0].slice(7).replace(/^0+/, '')};
    [['81', 'E'], ['82', 'N'], ['83', 'H']].forEach(([wi, axis], j) => {
      if (!new RegExp(`^${wi}\\.\\.00[+-]\\d{16}$`).test(words[j + 1])) fail('Некорректное слово координат GSI.');
      result[axis] = BigInt(words[j + 1].slice(6));
    });
    if (words.length === 5) {
      if (!/^71\.\.\.\.\+\d{16}$/.test(words[4])) fail('Некорректное слово кода точки GSI.');
      result.code = words[4].slice(7).replace(/^0+/, '') || '0';
    }
    return result;
  });
}
const csvValue = value => {
  const text = String(value ?? ''); return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export function writeCSV(rows) {
  if (!rows.length) fail('Нет строк для экспорта.');
  const fields = Object.keys(rows[0]);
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
      if (closed) fail('Некорректные кавычки в CSV GEDO Office.');
      field += c;
    }
  }
  if (quoted) fail('Незакрытые кавычки в CSV GEDO Office.');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
export function parseReference(text) {
  checkTextSize(text); const data = parseCommaCSV(text), result = new Map();
  const settings = ['Berechnung der Achse: D = gemessene Spurweite / 2', 'Lagebezug fuer Schienenpunkte: Schieneninnenkante', 'Hoehenbezug fuer Schienenpunkte: Schieneninnenkante'];
  if (settings.some((value, i) => data[i + 1]?.length !== 1 || data[i + 1][0] !== value)) fail('CSV GEDO Office должен использовать измеренную ширину колеи и Schieneninnenkante для плана и высоты.');
  const expected = ['Name', 'Code', ...['Links', 'Mitte', 'Rechts'].flatMap(side => ['Rechtsw.', 'Hochw.', 'Hoehe'].map(k => `${k}(${side})[m]`))];
  if (expected.some((value, i) => data[4]?.[i] !== value)) fail('Неожиданные столбцы CSV. Загрузите экспорт All lines из GEDO Office.');
  for (const row of data.slice(5)) {
    if (!row[0]) continue;
    if (row.length < 15) fail(`Неполная строка CSV для ${row[0]}.`);
    for (const [k, side] of [...'LCR'].entries()) {
      const key = keyOf(row[0], side);
      if (result.has(key)) fail(`Повторяется сечение ${row[0]} в эталоне.`);
      const xyz = row.slice(2 + 3 * k, 5 + 3 * k).map((v, j) => numberText(v.trim(), `${row[0]} / ${side} / ${j}`));
      result.set(key, {xyz, cant: numberText(row[11].trim(), 'возвышение'), gauge: numberText(row[12].trim(), 'ширина колеи'), chain: numberText(row[13].trim(), 'километраж'), line: row[14]});
    }
    if (result.size > MAX_POINTS * 3) fail('Слишком много сечений в CSV.');
  }
  if (!result.size) fail('В эталонном CSV нет точек.'); return result;
}
export function compare(rows, reference) {
  const refs = typeof reference === 'string' ? parseReference(reference) : reference;
  if (!(refs instanceof Map)) fail('Некорректный эталон сравнения.');
  const keys = new Set(rows.map(r => keyOf(r.name, r.side)));
  if (keys.size !== refs.size || [...keys].some(k => !refs.has(k))) fail('Наборы сечений XML и CSV не совпадают. Используйте экспорт этого же проекта.');
  const qc = rows.map(row => {
    const ref = refs.get(keyOf(row.name, row.side));
    if (ref.line !== row.line || Math.abs(ref.chain - row.chainage_m) > 0.001 || Math.abs(ref.gauge - row.gauge_mm) > 0.051) fail(`Сечение ${row.point}: линия, километраж или ширина не совпадают с эталоном.`);
    const [dE_mm, dN_mm, dH_mm] = ['E', 'N', 'H'].map((axis, i) => (row[axis] - ref.xyz[i]) * 1000);
    const dXY_mm = Math.hypot(dE_mm, dN_mm);
    return {...row, ref_E: ref.xyz[0], ref_N: ref.xyz[1], ref_H: ref.xyz[2], ref_cant_mm: ref.cant, dCant_mm: row.cant_mm - ref.cant,
      dE_mm, dN_mm, dH_mm, dXY_mm, d3D_mm: Math.hypot(dXY_mm, dH_mm)};
  });
  const stats = {};
  for (const side of 'LCR') {
    const sub = qc.filter(r => r.side === side), n = sub.length;
    stats[side] = {n};
    for (const field of ['dE_mm', 'dN_mm', 'dH_mm', 'dXY_mm', 'd3D_mm']) {
      const values = sub.map(r => r[field]);
      stats[side][field] = {max_abs: values.reduce((max, v) => Math.max(max, Math.abs(v)), 0), rms: n ? Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / n) : 0};
    }
    stats[side].XY_gt_1mm = sub.filter(r => r.dXY_mm > 1).map(r => ({point: r.point, dXY_mm: r.dXY_mm}));
    stats[side].H_gt_1mm = sub.filter(r => Math.abs(r.dH_mm) > 1).map(r => r.point);
  }
  const rails = qc.filter(r => r.side !== 'C');
  const summary = {
    points: qc.length, railPoints: rails.length,
    maxXY: qc.reduce((max, r) => Math.max(max, r.dXY_mm), 0), maxH: qc.reduce((max, r) => Math.max(max, Math.abs(r.dH_mm)), 0),
    rmsXY: Math.sqrt(qc.reduce((sum, r) => sum + r.dXY_mm ** 2, 0) / qc.length),
    over1mm: qc.filter(r => r.dXY_mm > 1 || Math.abs(r.dH_mm) > 1).length,
    railWithin1mm: rails.filter(r => r.dXY_mm <= 1).length,
    cantMaxDifference: qc.reduce((max, r) => Math.max(max, Math.abs(r.dCant_mm)), 0)
  };
  return {rows: qc, stats, summary};
}
