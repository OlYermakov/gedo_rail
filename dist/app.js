import {parseXML, calculate, writeGSI, writeCSV, parseReference, compare, MAX_FILE_BYTES} from './engine.js?v=fe8b1c1029';
import {LANGS, translate, localeOf, detectLanguage} from './i18n.js?v=fe8b1c1029';

const $ = id => document.getElementById(id);
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const LANG_KEY = 'gedo-rail-lang';
const PAGE_SIZE = 50;

// ---------- language ----------
let lang = detectLanguage(new URLSearchParams(location.search).get('lang'), readSavedLang());
function readSavedLang() { try { return localStorage.getItem(LANG_KEY); } catch { return null; } }
function saveLang(value) { try { localStorage.setItem(LANG_KEY, value); } catch { /* storage unavailable */ } }
const t = (key, params) => translate(lang, key, params);
const fmt = (n, d = 3) => Number(n).toLocaleString(localeOf(lang), {minimumFractionDigits: d, maximumFractionDigits: d});
const int = n => Number(n).toLocaleString(localeOf(lang));
/** Translate an error thrown by the engine (coded) or by the browser (plain). */
const errorText = e => (e?.code ? t(`err.${e.code}`, e.params) : String(e?.message ?? e));
/** A message is stored as data, so it can be re-rendered in another language. */
const msg = (key, params = {}) => ({key, params});
const errMsg = e => (e?.code ? msg(`err.${e.code}`, e.params) : {raw: String(e?.message ?? e)});
const num = (value, digits) => ({num: value, digits}); // formatted in the current locale at display time
const show = m => (!m ? '' : m.num !== undefined ? fmt(m.num, m.digits) : (m.raw ?? t(m.key, resolve(m.params))));
// Params may hold nested messages (e.g. an engine error inside a notice).
const resolve = params => Object.fromEntries(Object.entries(params || {}).map(([k, v]) => [k, v && typeof v === 'object' ? show(v) : v]));

function applyStaticTranslations() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml); // trusted dictionary markup
  for (const el of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [attr, key] = pair.split(':'); el.setAttribute(attr, t(key)); }
  }
  for (const button of document.querySelectorAll('[data-lang]')) button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
}
function setLanguage(next) {
  if (!LANGS.includes(next) || next === lang) return;
  lang = next; saveLang(lang);
  applyStaticTranslations(); render(); renderNotice(); renderReferenceLabel();
}

// ---------- state ----------
const state = {
  parsed: null, rows: [], breaks: [], reference: null, qc: null, filename: '', referenceName: '',
  page: 0, selected: null, hover: null, revision: 0, refRevision: 0, plot: [],
  notice: null,            // {parts: [message], type}
  upload: null,            // {title: message, subtitle: message} while not showing a parsed project
  refStatus: msg('ref.optional')
};

function notice(parts = [], type = '') { state.notice = parts.length ? {parts, type} : null; renderNotice(); }
function renderNotice() {
  const n = state.notice, el = $('notice');
  el.textContent = n ? n.parts.map(show).join(' ') : '';
  el.className = `notice ${n?.type || ''}`; el.hidden = !n;
}
function setRefStatus(m) { state.refStatus = m; renderReferenceLabel(); }
function renderReferenceLabel() { $('reference-label').textContent = show(state.refStatus); }
function setUpload(title, subtitle) { state.upload = {title, subtitle}; renderUpload(); }
function renderUpload() {
  const p = state.parsed;
  if (p) {
    $('upload-title').textContent = state.filename;
    $('upload-subtitle').textContent = t('upload.read', {count: p.metadata.count});
  } else if (state.upload) {
    $('upload-title').textContent = show(state.upload.title);
    $('upload-subtitle').textContent = show(state.upload.subtitle);
  } else {
    $('upload-title').textContent = t('src.dropTitle');
    $('upload-subtitle').innerHTML = t('src.dropSubtitleHtml');
  }
}

function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function baseName() { return state.filename.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]/gu, '_') || 'GEDO'; }
const selectedRows = () => state.rows.filter(r => $('export-selection').value.includes(r.side));

function updateExports() {
  const rows = selectedRows();
  $('export-count').textContent = rows.length ? int(rows.length) : '—';
  $('download-csv').disabled = !state.rows.length;
  let error = '';
  if (rows.length) { try { writeGSI(rows); } catch (e) { error = errorText(e); } }
  $('download-gsi').disabled = !rows.length || !!error;
  $('export-error').hidden = !error; $('export-error').textContent = error;
}

function reset() {
  if (state.reference) setRefStatus(msg('ref.waiting', {name: state.referenceName}));
  Object.assign(state, {parsed: null, rows: [], breaks: [], qc: null, page: 0, selected: null, hover: null, plot: []});
  render();
}

async function loadXML(text, name, isDemo = false, revision = ++state.revision) {
  if (revision !== state.revision) return;
  reset(); state.filename = name;
  notice([msg('notice.reading')]);
  setUpload({raw: name}, msg('upload.preparing'));
  await new Promise(resolve => setTimeout(resolve, 25));
  try {
    if (revision !== state.revision) return;
    const parsed = parseXML(text);
    const {rows, breaks} = calculate(parsed.points);
    Object.assign(state, {parsed, rows, breaks, selected: rows[0].name});
    updateComparison(); render();
    const parts = [isDemo ? msg('notice.demo') : msg('notice.done', {sections: parsed.points.length, points: rows.length})];
    let warn = false;
    if (parsed.excluded.length) { parts.push(msg('notice.excluded', {list: parsed.excluded.join(', ')})); warn = true; }
    if (breaks.length) { parts.push(msg('notice.breaks', {list: breaks.map(b => `${b[0]} / ${b[1]}`).join('; ')})); warn = true; }
    const rawMax = Math.max(...parsed.points.flatMap(p => p.raw_residual.map(Math.abs)));
    if (rawMax > 1) { parts.push(msg('notice.rawResidual', {mm: num(rawMax, 2)})); warn = true; }
    if (state.reference && !state.qc) { parts.push(msg('notice.refMismatch')); warn = true; }
    notice(parts, warn ? 'warning' : '');
  } catch (e) {
    reset();
    setUpload(msg('upload.failedTitle'), msg('upload.failedSubtitle'));
    notice([errMsg(e)], 'error');
  }
}

async function loadFile(file) {
  if (!file) return;
  const revision = ++state.revision;
  reset(); state.filename = file.name;
  setUpload({raw: file.name}, msg('upload.reading'));
  if (file.size > MAX_FILE_BYTES) { notice([msg('notice.xmlTooLarge')], 'error'); return; }
  if (!/\.xml$/i.test(file.name)) { notice([msg('notice.wrongExt')], 'error'); return; }
  try {
    const text = await file.text();
    if (revision !== state.revision) return;
    await loadXML(text, file.name, false, revision);
  } catch (e) {
    if (revision !== state.revision) return;
    reset(); notice([msg('notice.readFailed', {error: errMsg(e)})], 'error');
  }
}

function updateComparison() {
  state.qc = null;
  if (state.reference && state.rows.length) {
    try {
      state.qc = compare(state.rows, state.reference);
      setRefStatus(msg('ref.matched', {name: state.referenceName}));
    } catch (e) {
      setRefStatus(msg('ref.failed', {name: state.referenceName, error: errMsg(e)}));
    }
  }
}

async function loadReference(file) {
  if (!file) return;
  const revision = ++state.refRevision;
  Object.assign(state, {reference: null, qc: null, referenceName: file.name});
  setRefStatus(msg('ref.reading'));
  $('clear-reference').hidden = false;
  renderQC(); renderTable();
  try {
    if (file.size > MAX_FILE_BYTES) throw Object.assign(new Error(), {notice: msg('notice.csvTooLarge')});
    const text = await file.text();
    if (revision !== state.refRevision) return;
    state.reference = parseReference(text);
    setRefStatus(msg('ref.waiting', {name: file.name}));
    updateComparison(); renderQC(); renderTable();
    if (state.rows.length && !state.qc) notice([msg('notice.refNotMatch', {detail: state.refStatus})], 'warning');
    else notice([msg(state.rows.length ? 'notice.compared' : 'notice.refReady')]);
  } catch (e) {
    if (revision !== state.refRevision) return;
    setRefStatus(msg('ref.error', {name: file.name}));
    notice([e.notice || errMsg(e)], 'error');
  }
}

function clearReference() {
  ++state.refRevision;
  Object.assign(state, {reference: null, qc: null, referenceName: ''});
  $('reference-file').value = '';
  setRefStatus(msg('ref.optional'));
  $('clear-reference').hidden = true;
  notice(); renderQC(); renderTable();
}

// ---------- rendering ----------
const sideName = side => t({L: 'side.left', C: 'side.axis', R: 'side.right'}[side]);

function render() {
  const p = state.parsed, m = p?.metadata;
  $('project-details').hidden = !p; $('plot-empty').hidden = !!p; $('plot-note').hidden = !p;
  renderUpload();
  if (p) {
    const chainage = [...new Set(p.points.map(x => x.orientation[3]))].map(x => t(x === 'Ascending' ? 'details.ascending' : 'details.descending')).join(', ');
    $('project-details').innerHTML = [
      [t('details.project'), m.project], [t('details.line'), m.lines.join(', ')],
      [t('details.prism'), t('details.leftLeft')], [t('details.chainage'), chainage]
    ].map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
    let length = 0;
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1], b = p.points[i];
      if (b.context === a.context && !state.breaks.some(x => x[0] === a.name && x[1] === b.name)) length += Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    }
    $('metric-sections').textContent = int(m.count);
    $('metric-sections-note').textContent = t('m.sectionsNote', {rail: int(m.count * 2), segments: state.breaks.length + 1});
    $('metric-length').textContent = `${fmt(length, 2)} ${t('unit.m')}`;
    $('metric-gauge').textContent = `${fmt(m.gaugeMin, 1)}–${fmt(m.gaugeMax, 1)}`;
    $('metric-cant').textContent = `${fmt(m.cantMin, 1)}…${fmt(m.cantMax, 1)}`;
    $('metric-gauge').classList.add('range-value'); $('metric-cant').classList.add('range-value');
    $('geometry-caption').textContent = t('geo.captionLoaded', {lines: m.lines.join(', '), count: m.count});
  } else {
    for (const id of ['metric-sections', 'metric-length', 'metric-gauge', 'metric-cant']) $(id).textContent = '—';
    $('metric-sections-note').textContent = t('m.waiting');
    $('geometry-caption').textContent = t('geo.caption');
  }
  updateExports(); renderQC(); renderTable(); renderCross(); requestAnimationFrame(drawPlan);
}

function renderQC() {
  const q = state.qc; $('qc-section').hidden = !q;
  if (!q) return;
  const railBad = ['L', 'R'].reduce((s, k) => s + q.stats[k].XY_gt_1mm.length, 0), railN = q.stats.L.n + q.stats.R.n;
  const mm = t('unit.mm');
  const headline = `${t('qc.headline', {ok: railN - railBad, total: railN})} ${railBad ? t('qc.over', {n: railBad}) : t('qc.none')}`;
  const stats = ['L', 'C', 'R'].map(s => {
    const x = q.stats[s];
    return `<div class="qc-stat"><strong>${esc(t({L: 'qc.left', C: 'qc.axis', R: 'qc.right'}[s]))} · ${esc(t('qc.points', {n: x.n}))}</strong>` +
      `<span>${esc(t('qc.maxXY'))} <b>${fmt(x.dXY_mm.max_abs, 3)} ${mm}</b></span>` +
      `<span>${esc(t('qc.rmsXY'))} <b>${fmt(x.dXY_mm.rms, 3)} ${mm}</b></span>` +
      `<span>${esc(t('qc.maxH'))} <b>${fmt(x.dH_mm.max_abs, 3)} ${mm}</b></span></div>`;
  }).join('');
  $('qc-summary').innerHTML = `<div class="qc-headline ${railBad ? 'warning' : ''}">${esc(headline)}</div><div class="qc-stats">${stats}</div>`;
}

function filteredRows() {
  const search = $('table-search').value.trim().toLowerCase();
  return (state.qc?.rows || state.rows).filter(r => $('table-side').value.includes(r.side) && (!search || r.point.toLowerCase().includes(search)));
}

function renderTable() {
  const rows = filteredRows(), pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages - 1);
  const start = state.page * PAGE_SIZE, chunk = rows.slice(start, start + PAGE_SIZE);
  $('table-count').textContent = rows.length;
  $('coordinates-body').innerHTML = chunk.length
    ? chunk.map(r => `<tr data-section="${esc(r.name)}" class="${r.name === state.selected ? 'selected' : ''}" tabindex="0" aria-label="${esc(t('tbl.row', {name: r.name}))}">` +
      `<td>${esc(r.point)}</td><td><span class="side-pill ${r.side}">${esc(sideName(r.side))}</span></td>` +
      `<td>${fmt(r.E, 4)}</td><td>${fmt(r.N, 4)}</td><td>${fmt(r.H, 4)}</td><td>${fmt(r.gauge_mm, 1)}</td>` +
      `<td class="${r.dXY_mm > 1 ? 'bad-residual' : ''}">${r.dXY_mm === undefined ? '—' : fmt(r.dXY_mm, 3)}</td></tr>`).join('')
    : `<tr><td colspan="7" class="table-empty">${esc(t(state.rows.length ? 'tbl.noMatch' : 'tbl.empty'))}</td></tr>`;
  $('table-range').textContent = rows.length ? t('tbl.range', {from: start + 1, to: start + chunk.length, total: rows.length}) : t('tbl.noData');
  $('page-number').textContent = `${state.page + 1} / ${pages}`;
  $('page-prev').disabled = state.page === 0; $('page-next').disabled = state.page >= pages - 1;
}

function selectSection(name) { state.selected = name; renderCross(); renderTable(); drawPlan(); }

function renderCross() {
  const r = state.rows.filter(row => row.name === state.selected), mm = t('unit.mm');
  $('section-name').textContent = state.selected ? t('cross.section', {name: state.selected}) : '—';
  $('section-gauge').textContent = r.length ? `${fmt(r[0].gauge_mm, 1)} ${mm}` : '—';
  const dh = r.length ? (r[2].H - r[0].H) * 1000 : 0;
  $('section-dh').textContent = r.length ? `${dh > 0 ? '+' : ''}${fmt(dh, 1)} ${mm}` : '—';
  // Real tilt exaggerated 4x so a few millimetres of cant are visible; clamped to ±10°.
  const angle = Math.max(-10, Math.min(10, Math.atan2(dh, r.length ? r[0].gauge_mm : 1435) * 180 / Math.PI * 4));
  $('cross-rig').style.transform = `rotate(${-angle}deg)`;
}

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function drawPlan() {
  const canvas = $('plan'), rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const w = rect.width, h = rect.height; state.plot = [];
  if (!state.rows.length) return;
  const colors = {L: cssVar('--rail-l'), C: cssVar('--rail-c'), R: cssVar('--rail-r')};
  const ink = cssVar('--ink'), muted = cssVar('--muted'), surface = cssVar('--surface'), accent = cssVar('--accent');
  const mono = `500 11px ${cssVar('--mono')}`;
  const rows = state.rows, Es = rows.map(r => r.E), Ns = rows.map(r => r.N);
  const minE = Math.min(...Es), maxE = Math.max(...Es), minN = Math.min(...Ns), maxN = Math.max(...Ns);
  const scale = Math.min((w - 110) / Math.max(maxE - minE, 0.1), (h - 100) / Math.max(maxN - minN, 0.1));
  const midE = (minE + maxE) / 2, midN = (minN + maxN) / 2, xy = r => [w / 2 + (r.E - midE) * scale, h / 2 - (r.N - midN) * scale - 4];
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const side of ['L', 'R', 'C']) {
    const pts = rows.filter(row => row.side === side);
    const path = () => { ctx.beginPath(); let prev = null; for (const r of pts) { const [x, y] = xy(r); if (!prev || prev.segment !== r.segment) ctx.moveTo(x, y); else ctx.lineTo(x, y); prev = r; } };
    if (side !== 'C') { // soft glow under each rail
      path(); ctx.strokeStyle = colors[side]; ctx.globalAlpha = .18; ctx.lineWidth = 8; ctx.stroke(); ctx.globalAlpha = 1;
    }
    path(); ctx.strokeStyle = colors[side]; ctx.lineWidth = side === 'C' ? 1.2 : 2.4; ctx.setLineDash(side === 'C' ? [4, 5] : []); ctx.stroke(); ctx.setLineDash([]);
  }
  const centers = rows.filter(r => r.side === 'C');
  const label = (text, x, y, color) => {
    ctx.font = mono; const tw = ctx.measureText(text).width, bw = tw + 14, bh = 22;
    const bx = Math.min(Math.max(x + 10, 6), w - bw - 6), by = Math.min(Math.max(y - bh - 8, 6), h - bh - 6);
    ctx.fillStyle = surface; ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 6) : ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink; ctx.fillText(text, bx + 7, by + 15);
  };
  for (let i = 0; i < centers.length; i++) {
    const r = centers[i], [x, y] = xy(r); state.plot.push({x, y, name: r.name});
    if (i === 0 || i === centers.length - 1) {
      ctx.fillStyle = muted; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.font = mono; ctx.fillText(r.name, x + 8, y + 14);
    }
  }
  const mark = (name, strong) => {
    const p = state.plot.find(q => q.name === name); if (!p) return;
    if (strong) { ctx.fillStyle = accent; ctx.globalAlpha = .22; ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.fillStyle = strong ? accent : surface; ctx.strokeStyle = strong ? surface : accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, strong ? 6 : 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    label(name, p.x, p.y, strong ? accent : muted);
  };
  if (state.hover && state.hover !== state.selected) mark(state.hover, false);
  if (state.selected) mark(state.selected, true);
  // north arrow
  ctx.strokeStyle = muted; ctx.fillStyle = muted; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(w - 24, 46); ctx.lineTo(w - 24, 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w - 24, 16); ctx.lineTo(w - 29, 26); ctx.lineTo(w - 19, 26); ctx.closePath(); ctx.fill();
  ctx.font = `600 11px ${cssVar('--mono')}`; ctx.fillText('N', w - 28, 60);
  // scale bar
  const desired = 80 / scale, power = 10 ** Math.floor(Math.log10(desired)), bar = [1, 2, 5, 10].map(x => x * power).find(x => x >= desired) || power * 10;
  const bx = w - 24 - bar * scale, by = h - 22;
  ctx.lineWidth = 3; ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + bar * scale / 2, by); ctx.stroke();
  ctx.strokeStyle = muted; ctx.beginPath(); ctx.moveTo(bx + bar * scale / 2, by); ctx.lineTo(bx + bar * scale, by); ctx.stroke();
  ctx.fillStyle = muted; ctx.font = mono; const txt = `${fmt(bar, bar < 1 ? 1 : 0)} ${t('unit.m')}`;
  ctx.fillText(txt, bx + bar * scale - ctx.measureText(txt).width, by - 8);
}

function demoXML() {
  const xmlText = text => esc(text);
  const points = Array.from({length: 36}, (_, i) => {
    const s = i * 1.1, E = 5000 + 0.35 * s + 0.002 * s * s, N = 10000 + 0.93 * s, H = 120 + 0.002 * s;
    const dx = E - 5000, dy = N - 10000, dz = H - 120, D = Math.hypot(dx, dy, dz);
    const az = Math.atan2(dx, dy) * 200 / Math.PI, z = D ? Math.acos(dz / D) * 200 / Math.PI : 100;
    return `<PointRecord><Name>D${100 + i}</Name><Deleted>False</Deleted><Classification>Normal</Classification><LineName>DEMO</LineName><ComputedGrid><East>${E}</East><North>${N}</North><Elevation>${H}</Elevation></ComputedGrid><Circle><HorizontalCircle>${az}</HorizontalCircle><VerticalCircle>${z}</VerticalCircle><EDMDistance>${D + 0.035}</EDMDistance></Circle><SensorValues><Gauge>${1.435 + 0.001 * Math.sin(i * 0.2)}</Gauge><Inclination>${3 * Math.sin(i * 0.1)}</Inclination><TrueChainage>${s}</TrueChainage></SensorValues></PointRecord>`;
  }).join('');
  return `<?xml version="1.0"?><JOBFile product="GEDO Rec" jobName="${xmlText(t('demo.project'))}" version="2.4.2.0"><Fieldbook><UnitsRecord><Distance>Metres</Distance><Angles>Gons</Angles></UnitsRecord><StationRecord ID="DEMO"><Name>${xmlText(t('demo.station'))}</Name><ScaleFactor>1</ScaleFactor><Orientation>0</Orientation><InstrumentHeight>0</InstrumentHeight><Grid><East>5000</East><North>10000</North><Elevation>120</Elevation></Grid></StationRecord><TargetRecord><TargetHeight>0.1</TargetHeight><PrismConstant>-0.035</PrismConstant><TargetType>1</TargetType></TargetRecord><TrolleyRecord ID="DEMO"><Name>GedoCE_2.0</Name><Version>2.0</Version><FixSide><VerticalOffset>0.11</VerticalOffset><HorizontalOffset>-0.0004</HorizontalOffset></FixSide></TrolleyRecord><AlignmentRecord><CantBase>1.5</CantBase><ReferenceGauge>1.435</ReferenceGauge></AlignmentRecord><TrolleyOriRecord><FixSide>Left</FixSide><PrismSide>Left</PrismSide><HeightRefSide>Left</HeightRefSide><Chainage>Ascending</Chainage></TrolleyOriRecord>${points}</Fieldbook></JOBFile>`;
}

// ---------- events ----------
$('xml-file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
$('reference-file').addEventListener('change', e => { loadReference(e.target.files[0]); e.target.value = ''; });
$('clear-reference').addEventListener('click', clearReference);
for (const event of ['dragenter', 'dragover']) $('drop-zone').addEventListener(event, e => { e.preventDefault(); $('drop-zone').classList.add('dragging'); });
for (const event of ['dragleave', 'drop']) $('drop-zone').addEventListener(event, e => {
  e.preventDefault(); $('drop-zone').classList.remove('dragging');
  if (event === 'drop') loadFile(e.dataTransfer.files[0]);
});
$('export-selection').addEventListener('change', updateExports);
$('download-gsi').addEventListener('click', () => {
  try { download(writeGSI(selectedRows()), `${baseName()}_${$('export-selection').value}.gsi`, 'text/plain;charset=ascii'); }
  catch (e) { notice([errMsg(e)], 'error'); }
});
$('download-csv').addEventListener('click', () => download(writeCSV(state.rows), `${baseName()}_coordinates.csv`, 'text/csv;charset=utf-8'));
$('download-qc').addEventListener('click', () => { if (state.qc) download(writeCSV(state.qc.rows), `${baseName()}_QC.csv`, 'text/csv;charset=utf-8'); });
for (const id of ['table-side', 'table-search']) $(id).addEventListener(id === 'table-search' ? 'input' : 'change', () => { state.page = 0; renderTable(); });
$('page-prev').addEventListener('click', () => { state.page--; renderTable(); });
$('page-next').addEventListener('click', () => { state.page++; renderTable(); });
$('coordinates-body').addEventListener('click', e => { const tr = e.target.closest('[data-section]'); if (tr) selectSection(tr.dataset.section); });
$('coordinates-body').addEventListener('keydown', e => {
  if (['Enter', ' '].includes(e.key)) { const tr = e.target.closest('[data-section]'); if (tr) { e.preventDefault(); selectSection(tr.dataset.section); } }
});
function nearestSection(e) {
  const r = $('plan').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let best = null, dist = Infinity;
  for (const p of state.plot) { const d = Math.hypot(p.x - x, p.y - y); if (d < dist) { best = p; dist = d; } }
  return best && dist < 35 ? best.name : null;
}
$('plan').addEventListener('click', e => { const name = nearestSection(e); if (name) selectSection(name); });
$('plan').addEventListener('mousemove', e => { const name = nearestSection(e); if (name !== state.hover) { state.hover = name; $('plan').style.cursor = name ? 'pointer' : 'crosshair'; drawPlan(); } });
$('plan').addEventListener('mouseleave', () => { if (state.hover) { state.hover = null; drawPlan(); } });
window.addEventListener('resize', () => requestAnimationFrame(drawPlan));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => requestAnimationFrame(drawPlan));
$('help-button').addEventListener('click', () => $('help-dialog').showModal());
$('close-help').addEventListener('click', () => $('help-dialog').close());
$('help-dialog').addEventListener('click', e => {
  if (e.target === $('help-dialog')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
  }
});
$('demo-button').addEventListener('click', () => { clearReference(); loadXML(demoXML(), 'GEDO_demo.xml', true); });
for (const button of document.querySelectorAll('[data-lang]')) button.addEventListener('click', () => setLanguage(button.dataset.lang));

applyStaticTranslations();
render(); renderReferenceLabel();
