import {parseXML, calculate, writeGSI, writeCSV, parseReference, compare, MAX_FILE_BYTES} from './engine.js?v=1af3e36e3c';
import {LANGS, translate, localeOf, detectLanguage} from './i18n.js?v=1af3e36e3c';
import {demoXML} from './demo.js?v=1af3e36e3c';
import {sectionSteps, renderSteps} from './explain.js?v=1af3e36e3c';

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
const show = m => (!m ? '' : Array.isArray(m) ? m.map(show).join(', ') : m.num !== undefined ? fmt(m.num, m.digits) : (m.raw ?? t(m.key, resolve(m.params))));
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
  view: {z: 1, px: 0, py: 0}, // plan zoom factor and pan offset in CSS pixels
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
  Object.assign(state, {parsed: null, rows: [], breaks: [], qc: null, page: 0, selected: null, hover: null, plot: [], view: {z: 1, px: 0, py: 0}});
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
    const {rows, breaks, merged, outliers} = calculate(parsed.points);
    Object.assign(state, {parsed, rows, breaks, selected: rows[0].name});
    updateComparison(); render();
    const parts = [isDemo ? msg('notice.demo') : msg('notice.done', {sections: rows.length / 3, points: rows.length})];
    let warn = false;
    if (parsed.excluded.length) { parts.push(msg('notice.excluded', {list: parsed.excluded.join(', ')})); warn = true; }
    if (outliers.length) { parts.push(msg('notice.outliers', {list: outliers.map(([name, across, vertical]) => msg('notice.outlierItem', {name, dist: num(Math.max(Math.abs(across), Math.abs(vertical)), 2)}))})); warn = true; }
    if (merged.length) { parts.push(msg('notice.closePairs', {list: merged.map(([a, b, dist]) => msg('notice.closeItem', {a, b, dist: num(dist, 3)}))})); warn = true; }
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
  $('project-details').hidden = !p; $('plot-empty').hidden = !!p; $('plot-note').hidden = !p; $('plan-wrap').classList.toggle('has-data', !!p);
  renderUpload();
  if (p) {
    const chainage = [...new Set(p.points.map(x => x.orientation[3]))].map(x => t(x === 'Ascending' ? 'details.ascending' : 'details.descending')).join(', ');
    $('project-details').innerHTML = [
      [t('details.project'), m.project], [t('details.line'), m.lines.join(', ')],
      [t('details.prism'), [...new Set(p.points.map(x => t(x.orientation[0] === 'Left' ? 'details.leftSide' : 'details.rightSide')))].join(', ')],
      [t('details.heightRef'), [...new Set(p.points.map(x => t(x.orientation[2] === 'Left' ? 'details.leftRail' : 'details.rightRail')))].join(', ')],
      [t('details.chainage'), chainage]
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
  // A rail point counts as an exceedance only across the track or in height: those check the calculation.
  // The along-track part mostly reflects GEDO Office's own, less smoothed estimate of the track direction.
  const railBad = ['L', 'R'].reduce((s, k) => s + q.stats[k].across_or_H_gt_1mm.length, 0), railN = q.stats.L.n + q.stats.R.n;
  const mm = t('unit.mm');
  const headline = `${t('qc.headline', {ok: railN - railBad, total: railN})} ${railBad ? t('qc.over', {n: railBad}) : t('qc.none')}`;
  const stats = ['L', 'C', 'R'].map(s => {
    const x = q.stats[s];
    return `<div class="qc-stat"><strong>${esc(t({L: 'qc.left', C: 'qc.axis', R: 'qc.right'}[s]))} · ${esc(t('qc.points', {n: x.n}))}</strong>` +
      `<span>${esc(t('qc.maxAcross'))} <b>${fmt(x.dAcross_mm.max_abs, 3)} ${mm}</b></span>` +
      `<span>${esc(t('qc.maxH'))} <b>${fmt(x.dH_mm.max_abs, 3)} ${mm}</b></span>` +
      `<span class="qc-along">${esc(t('qc.maxAlong'))} <b>${fmt(x.dAlong_mm.max_abs, 2)} ${mm}</b></span></div>`;
  }).join('');
  const unmatched = q.summary.unmatched, list = unmatched.slice(0, 12).join(', ') + (unmatched.length > 12 ? ', …' : '');
  $('qc-summary').innerHTML = `<div class="qc-headline ${railBad ? 'warning' : ''}">${esc(headline)}</div><div class="qc-stats">${stats}</div>` +
    `<p class="qc-note">${esc(t('qc.alongNote', {max: fmt(q.summary.maxAlong, 1)}))}</p>` +
    (unmatched.length ? `<p class="qc-note">${esc(t('qc.unmatched', {count: unmatched.length, list}))}</p>` : '');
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
      `<td class="${Math.abs(r.dAcross_mm) > 1 || Math.abs(r.dH_mm) > 1 ? 'bad-residual' : ''}">${r.dAcross_mm === undefined ? '—' : fmt(r.dAcross_mm, 3)}</td></tr>`).join('')
    : `<tr><td colspan="7" class="table-empty">${esc(t(state.rows.length ? 'tbl.noMatch' : 'tbl.empty'))}</td></tr>`;
  $('table-range').textContent = rows.length ? t('tbl.range', {from: start + 1, to: start + chunk.length, total: rows.length}) : t('tbl.noData');
  $('page-number').textContent = `${state.page + 1} / ${pages}`;
  $('page-prev').disabled = state.page === 0; $('page-next').disabled = state.page >= pages - 1;
}

function selectSection(name, fromPlan = false) {
  state.selected = name; renderCross(); renderTable(); drawPlan();
  if (!fromPlan && state.view.z > 1) { // keep the chosen section in view when zoomed in
    const p = state.plot.find(q => q.name === name), {w, h} = state.planSize || {};
    if (p && (p.x < 40 || p.x > w - 40 || p.y < 40 || p.y > h - 40)) { state.view.px -= p.x - w / 2; state.view.py -= p.y - h / 2; drawPlan(); }
  }
}

function renderCross() {
  const r = state.rows.filter(row => row.name === state.selected), mm = t('unit.mm');
  $('section-name').textContent = state.selected ? t('cross.section', {name: state.selected}) : '—';
  $('section-gauge').textContent = r.length ? `${fmt(r[0].gauge_mm, 1)} ${mm}` : '—';
  const dh = r.length ? (r[2].H - r[0].H) * 1000 : 0;
  $('section-dh').textContent = r.length ? `${dh > 0 ? '+' : ''}${fmt(dh, 1)} ${mm}` : '—';
  // Real tilt exaggerated 4x so a few millimetres of cant are visible; clamped to ±10°.
  const angle = Math.max(-10, Math.min(10, Math.atan2(dh, r.length ? r[0].gauge_mm : 1435) * 180 / Math.PI * 4));
  $('cross-rig').style.transform = `rotate(${-angle}deg)`;
  renderExplain();
  $('cross-coords').innerHTML = r.length
    ? r.map(row => `<tr class="${row.side.toLowerCase()}"><th>${esc(row.point)}</th><td>${fmt(row.E, 4)}</td><td>${fmt(row.N, 4)}</td><td>${fmt(row.H, 4)}</td></tr>`).join('')
    : '<tr><td colspan="4">—</td></tr>';
}

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function drawPlan() {
  const canvas = $('plan'), rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const w = rect.width, h = rect.height; state.plot = []; state.planSize = {w, h};
  if (!state.rows.length) return;
  const colors = {L: cssVar('--rail-l'), C: cssVar('--rail-c'), R: cssVar('--rail-r')};
  const ink = cssVar('--ink'), muted = cssVar('--muted'), surface = cssVar('--surface'), accent = cssVar('--accent');
  const monoFamily = cssVar('--mono'), mono = `500 11px ${monoFamily}`;
  const rows = state.rows, Es = rows.map(r => r.E), Ns = rows.map(r => r.N);
  const minE = Math.min(...Es), maxE = Math.max(...Es), minN = Math.min(...Ns), maxN = Math.max(...Ns);
  const base = Math.min((w - 110) / Math.max(maxE - minE, 0.1), (h - 100) / Math.max(maxN - minN, 0.1));
  state.planBase = base;
  const {z, px, py} = state.view, scale = base * z;
  const midE = (minE + maxE) / 2, midN = (minN + maxN) / 2, xy = r => [w / 2 + (r.E - midE) * scale + px, h / 2 - (r.N - midN) * scale - 4 + py];
  $('zoom-level').textContent = `${z < 10 ? fmt(z, 1) : Math.round(z)}×`;
  $('zoom-out').disabled = z <= 1; $('zoom-in').disabled = z >= maxZoom();
  canvas.style.touchAction = z > 1 ? 'none' : 'pan-y'; // zoomed in: one finger pans the plan; otherwise it scrolls the page
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const gaugePx = 1.435 * scale, detailed = gaugePx > 14;
  // cross lines L–R for every section once the gauge is wide enough to see
  if (detailed) {
    const byName = new Map(); for (const r of rows) { if (!byName.has(r.name)) byName.set(r.name, {}); byName.get(r.name)[r.side] = r; }
    ctx.strokeStyle = muted; ctx.globalAlpha = .45; ctx.lineWidth = 1;
    for (const sec of byName.values()) { if (!sec.L || !sec.R) continue; const [x1, y1] = xy(sec.L), [x2, y2] = xy(sec.R); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  for (const side of ['L', 'R', 'C']) {
    const pts = rows.filter(row => row.side === side);
    const path = () => { ctx.beginPath(); let prev = null; for (const r of pts) { const [x, y] = xy(r); if (!prev || prev.segment !== r.segment) ctx.moveTo(x, y); else ctx.lineTo(x, y); prev = r; } };
    if (side !== 'C' && !detailed) { path(); ctx.strokeStyle = colors[side]; ctx.globalAlpha = .18; ctx.lineWidth = 8; ctx.stroke(); ctx.globalAlpha = 1; }
    path(); ctx.strokeStyle = colors[side]; ctx.lineWidth = side === 'C' ? 1.2 : 2.4; ctx.setLineDash(side === 'C' ? [4, 5] : []); ctx.stroke(); ctx.setLineDash([]);
    if (detailed) { // individual computed points
      const radius = Math.min(5, 2 + gaugePx / 60);
      ctx.fillStyle = colors[side]; ctx.strokeStyle = surface; ctx.lineWidth = 1.5;
      for (const r of pts) { const [x, y] = xy(r); if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
  }
  const centers = rows.filter(r => r.side === 'C');
  const label = (text, x, y, color) => {
    ctx.font = mono; const tw = ctx.measureText(text).width, bw = tw + 14, bh = 22;
    const bx = Math.min(Math.max(x + 10, 6), w - bw - 6), by = Math.min(Math.max(y - bh - 8, 6), h - bh - 6);
    ctx.fillStyle = surface; ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 6) : ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink; ctx.fillText(text, bx + 7, by + 15);
  };
  // section names when they are far enough apart, otherwise only the first and last one
  let spacing = Infinity;
  for (let i = 1; i < centers.length; i++) { const [a, b] = [xy(centers[i - 1]), xy(centers[i])]; spacing = Math.min(spacing, Math.hypot(a[0] - b[0], a[1] - b[1]) || Infinity); }
  ctx.font = mono;
  for (let i = 0; i < centers.length; i++) {
    const r = centers[i], [x, y] = xy(r); state.plot.push({x, y, name: r.name});
    if (spacing > 44 || i === 0 || i === centers.length - 1) {
      if (x < -40 || x > w + 40 || y < -20 || y > h + 20) continue;
      if (!detailed) { ctx.fillStyle = muted; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = muted; ctx.fillText(r.name, x + 8, y + 16);
    }
  }
  const mark = (name, strong) => {
    const p = state.plot.find(q => q.name === name); if (!p || p.x < -6 || p.x > w + 6 || p.y < -6 || p.y > h + 6) return; // off-screen: no misleading clamped label
    if (strong) { ctx.fillStyle = accent; ctx.globalAlpha = .22; ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.fillStyle = strong ? accent : surface; ctx.strokeStyle = strong ? surface : accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, strong ? 6 : 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    label(name, p.x, p.y, strong ? accent : muted);
  };
  if (state.hover && state.hover !== state.selected) mark(state.hover, false);
  if (state.selected) mark(state.selected, true);
  // north arrow (below the zoom tools)
  ctx.strokeStyle = muted; ctx.fillStyle = muted; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(w - 24, 86); ctx.lineTo(w - 24, 62); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w - 24, 56); ctx.lineTo(w - 29, 66); ctx.lineTo(w - 19, 66); ctx.closePath(); ctx.fill();
  ctx.font = `600 11px ${monoFamily}`; ctx.fillText('N', w - 28, 100);
  // scale bar: 1-2-5 steps, from metres down to millimetres
  const desired = 80 / scale, power = 10 ** Math.floor(Math.log10(desired)), bar = [1, 2, 5, 10].map(x => x * power).find(x => x >= desired) || power * 10;
  const bx = w - 24 - bar * scale, by = h - 22;
  ctx.lineWidth = 3; ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + bar * scale / 2, by); ctx.stroke();
  ctx.strokeStyle = muted; ctx.beginPath(); ctx.moveTo(bx + bar * scale / 2, by); ctx.lineTo(bx + bar * scale, by); ctx.stroke();
  ctx.fillStyle = muted; ctx.font = mono;
  const txt = bar >= 1 ? `${fmt(bar, 0)} ${t('unit.m')}` : `${fmt(bar * 1000, bar * 1000 >= 1 ? 0 : 1)} ${t('unit.mm')}`;
  ctx.fillText(txt, bx + bar * scale - ctx.measureText(txt).width, by - 8);
}

// ---------- plan zoom & pan ----------
// Deepest zoom still shows a whole cross-section (about 1.8 m) across the plan.
const maxZoom = () => { const {w = 0, h = 0} = state.planSize || {}; return Math.max(1, Math.min(w, h * 1.6) / 1.8 / (state.planBase || 1)); };
function zoomAt(factor, sx, sy) {
  const v = state.view, {w, h} = state.planSize || {w: 0, h: 0};
  const z = Math.min(maxZoom(), Math.max(1, v.z * factor)), f = z / v.z;
  if (f === 1) return;
  const u = sx - w / 2, q = sy - h / 2;
  v.px = z === 1 ? 0 : u - (u - v.px) * f; v.py = z === 1 ? 0 : q - (q - v.py) * f; v.z = z;
  drawPlan();
}
function zoomFit() { state.view = {z: 1, px: 0, py: 0}; drawPlan(); }
function zoomStep(factor) {
  const {w, h} = state.planSize || {w: 0, h: 0}, p = state.selected && state.plot.find(q => q.name === state.selected);
  zoomAt(factor, p ? p.x : w / 2, p ? p.y : h / 2);
}

function renderExplain() {
  const name = state.selected, point = state.parsed?.points.find(p => p.name === name);
  const rows = Object.fromEntries(state.rows.filter(r => r.name === name).map(r => [r.side, r]));
  $('calc-card').hidden = !point || !rows.L;
  if ($('calc-card').hidden) return;
  $('calc-heading').textContent = t('ex.heading', {name});
  $('calc-body').innerHTML = renderSteps(sectionSteps(point, rows.L), rows, {t, fmt, esc});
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
const pointers = new Map(); let drag = null, pinch = null;
const local = e => { const r = $('plan').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
$('plan').addEventListener('wheel', e => {
  if (!state.rows.length) return;
  e.preventDefault();
  const [x, y] = local(e), step = e.deltaMode === 1 ? 0.12 : 0.0022;
  zoomAt(Math.exp(-e.deltaY * step), x, y);
}, {passive: false});
$('plan').addEventListener('pointerdown', e => {
  if (!state.rows.length) return;
  pointers.set(e.pointerId, local(e)); $('plan').setPointerCapture(e.pointerId);
  if (pointers.size === 1) drag = {start: local(e), px: state.view.px, py: state.view.py, moved: false, pan: e.pointerType !== 'touch' || state.view.z > 1};
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = {d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]}; if (drag) drag.moved = true;
  }
});
$('plan').addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) { // plain hover
    const name = nearestSection(e);
    if (name !== state.hover) { state.hover = name; $('plan').style.cursor = name ? 'pointer' : state.view.z > 1 ? 'grab' : 'crosshair'; drawPlan(); }
    return;
  }
  pointers.set(e.pointerId, local(e));
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    state.view.px += m[0] - pinch.m[0]; state.view.py += m[1] - pinch.m[1];
    zoomAt(d / pinch.d, m[0], m[1]); pinch = {d, m}; drawPlan();
  } else if (drag && drag.pan) {
    const [x, y] = local(e), dx = x - drag.start[0], dy = y - drag.start[1];
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.moved && state.view.z > 1) { state.view.px = drag.px + dx; state.view.py = drag.py + dy; $('plan').style.cursor = 'grabbing'; drawPlan(); }
  }
});
const endPointer = e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    if (drag && !drag.moved && e.type === 'pointerup') { const name = nearestSection(e); if (name) selectSection(name, true); }
    drag = null; $('plan').style.cursor = state.view.z > 1 ? 'grab' : 'crosshair';
  }
};
$('plan').addEventListener('pointerup', endPointer);
$('plan').addEventListener('pointercancel', endPointer);
$('plan').addEventListener('pointerleave', () => { if (state.hover && !pointers.size) { state.hover = null; drawPlan(); } });
$('plan').addEventListener('dblclick', e => { if (state.rows.length) { const [x, y] = local(e); zoomAt(2, x, y); } });
$('zoom-in').addEventListener('click', () => zoomStep(1.8));
$('zoom-out').addEventListener('click', () => zoomStep(1 / 1.8));
$('zoom-fit').addEventListener('click', zoomFit);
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
$('demo-button').addEventListener('click', () => { clearReference(); loadXML(demoXML({project: t('demo.project'), station: t('demo.station')}), 'GEDO_demo.xml', true); });
for (const button of document.querySelectorAll('[data-lang]')) button.addEventListener('click', () => setLanguage(button.dataset.lang));

applyStaticTranslations();
render(); renderReferenceLabel();

// Offline support and installation as an app (Windows, Android). Silently skipped where unsupported.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
