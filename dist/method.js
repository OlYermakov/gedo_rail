/** Method page: translations, language switch and the live worked example. */
import {parseXML, calculate, writeGSI} from './engine.js?v=061d7463dc';
import {LANGS, translate, localeOf, detectLanguage} from './i18n.js?v=061d7463dc';
import {demoXML} from './demo.js?v=061d7463dc';
import {sectionSteps, renderSteps} from './explain.js?v=061d7463dc';

const LANG_KEY = 'gedo-rail-lang';
const EXAMPLE_SECTION = 'D105';
const $ = id => document.getElementById(id);
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let lang = detectLanguage(new URLSearchParams(location.search).get('lang'), (() => { try { return localStorage.getItem(LANG_KEY); } catch { return null; } })());
const t = (key, params) => translate(lang, key, params);
const fmt = (n, d = 3) => Number(n).toLocaleString(localeOf(lang), {minimumFractionDigits: d, maximumFractionDigits: d});

function applyStaticTranslations() {
  document.documentElement.lang = lang;
  document.title = `GEDO Rail — ${t('doc.nav')}`;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml); // trusted dictionary markup
  for (const el of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [attr, key] = pair.split(':'); el.setAttribute(attr, t(key)); }
  }
  for (const button of document.querySelectorAll('[data-lang]')) button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
}

function renderExample() {
  try {
    const parsed = parseXML(demoXML({project: t('demo.project'), station: t('demo.station')}));
    const {rows} = calculate(parsed.points);
    const point = parsed.points.find(p => p.name === EXAMPLE_SECTION);
    const bySide = Object.fromEntries(rows.filter(r => r.name === EXAMPLE_SECTION).map(r => [r.side, r]));
    $('example-title').textContent = t('doc.exampleSection', {name: EXAMPLE_SECTION});
    $('example').innerHTML = renderSteps(sectionSteps(point, bySide.L), bySide, {t, fmt, esc});
    $('gsi-example').textContent = writeGSI([bySide.L, bySide.C, bySide.R]).trimEnd();
  } catch (e) {
    $('example').textContent = String(e?.message ?? e);
  }
}

for (const button of document.querySelectorAll('[data-lang]')) button.addEventListener('click', () => {
  if (!LANGS.includes(button.dataset.lang) || button.dataset.lang === lang) return;
  lang = button.dataset.lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* storage unavailable */ }
  applyStaticTranslations(); renderExample();
});
// Keep the language when going back to the converter.
for (const link of document.querySelectorAll('a[href="./"]')) link.addEventListener('click', () => { try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ } });

applyStaticTranslations();
renderExample();

// Offline support and installation as an app (Windows, Android). Silently skipped where unsupported.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
