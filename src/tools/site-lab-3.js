import {
  icon, escapeHtml, copyText, showToast, copyButton, formatFileSize,
} from '../lib/ui.js';
import { downloadText, loadImage } from '../lib/toolkit.js';
import { normalizeHttpUrl } from '../lib/net-tools.js';
import { fetchPage } from '../lib/webpage.js';
import {
  loadPrefs, savePrefs, clearPrefs, setStatus, safeBaseName,
} from '../lib/lab-utils.js';
import {
  detectTechnologies, extractFonts, parseSitemapXml, discoverSitemapUrls, buildSitemapTree,
  sitemapTreeToText, auditHeaders, headersToRaw, classifyHeader, framePolicy, siteVerdict,
} from '../lib/web-inspect.js';
import '../styles/lab.css';
import '../styles/lab-2.css';
import { SITE_RESET, inspectUrl, hostOf, formatMs } from './site-lab.js';

const httpHeaderInspector = {
  id: 'http-header-inspector',
  title: 'HTTP Header Inspector',
  category: 'Sites Web et SEO',
  icon: 'FileSearch',
  accent: 'blue',
  description: 'Inspectez les en-têtes HTTP d’une page, leur classement et les principaux en-têtes de sécurité présents ou manquants.',
  keywords: ['en-têtes http', 'http headers', 'headers', 'sécurité', 'hsts', 'csp', 'cache', 'cookies', 'inspecter', 'serveur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="hhi-url">Adresse de la page à inspecter</label>
            <div class="lab-url-row">
              <input class="input" id="hhi-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-hhi="go">${icon('FileSearch')}<span>Inspecter</span></button>
            </div>
          </div>
          <div class="field" data-hhi="filter-wrap" hidden>
            <label for="hhi-filter">Filtrer les en-têtes</label>
            <input class="input" id="hhi-filter" type="search" placeholder="Ex. : cache, security, content…" autocomplete="off" />
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-hhi="copy-raw" disabled>${icon('Copy')}<span>Copier les en-têtes</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hhi="download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
            ${SITE_RESET}
          </div>
          <p class="plus-status" data-hhi="status" role="status" aria-live="polite">Indiquez une page publique à inspecter.</p>
          <div class="note">${icon('Info')}<p>Les en-têtes sont lus sur la réponse finale, après redirections. Les cookies envoyés par le site ne sont jamais affichés. Un audit de sécurité indicatif compare les en-têtes aux bonnes pratiques courantes : il ne remplace pas un test de sécurité complet.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">En-têtes HTTP</span>${copyButton('hhi-copy')}</div>
          <div class="plus-cards" data-hhi="cards"></div>
          <div class="lab-audit" data-hhi="audit"></div>
          <div class="lab-headers" data-hhi="headers"><p class="hint">Les en-têtes s’afficheront ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-hhi="${name}"]`);
    const urlInput = root.querySelector('#hhi-url');
    const goBtn = q('go');
    const status = q('status');
    const cards = q('cards');
    const auditEl = q('audit');
    const headersEl = q('headers');
    const filterWrap = q('filter-wrap');
    const filterInput = root.querySelector('#hhi-filter');
    const copyBtn = root.querySelector('#hhi-copy');
    const copyRawBtn = q('copy-raw');
    const downloadBtn = q('download');
    let controller = null;
    let rawText = '';
    let summaryText = '';
    let lastHost = 'site';
    let groupsHtml = [];

    function applyFilter() {
      const term = filterInput.value.trim().toLowerCase();
      for (const row of headersEl.querySelectorAll('.lab-header-row')) {
        row.hidden = Boolean(term) && !row.dataset.search.includes(term);
      }
      for (const group of headersEl.querySelectorAll('.lab-header-group')) {
        const anyVisible = [...group.querySelectorAll('.lab-header-row')].some((row) => !row.hidden);
        group.hidden = !anyVisible;
      }
    }

    async function run() {
      let url;
      try { url = normalizeHttpUrl(urlInput.value).toString(); } catch (error) { setStatus(status, error.message, 'error'); urlInput.focus(); return; }
      urlInput.value = url;
      if (controller) controller.abort();
      controller = new AbortController();
      goBtn.disabled = true;
      copyBtn.disabled = true;
      copyRawBtn.disabled = true;
      downloadBtn.disabled = true;
      filterWrap.hidden = true;
      cards.innerHTML = '';
      auditEl.innerHTML = '';
      headersEl.innerHTML = '<p class="hint">Inspection en cours…</p>';
      setStatus(status, `Lecture des en-têtes de ${url}…`);
      try {
        const data = await inspectUrl(url, { signal: controller.signal });
        if (data.error) throw new Error(data.error);
        const headers = data.headers || [];
        lastHost = safeBaseName(hostOf(data.finalUrl || url), 'site');
        const groups = new Map();
        for (const item of headers) {
          const group = classifyHeader(item.name);
          if (!groups.has(group)) groups.set(group, []);
          groups.get(group).push(item);
        }
        const order = ['Sécurité', 'Cache et performance', 'Cookies', 'CORS', 'Contenu', 'Serveur et réseau', 'Autres'];
        const statusLine = `HTTP ${data.status} ${data.statusText || ''}`.trim();
        rawText = headersToRaw(headers, { statusLine });
        const audit = auditHeaders(headers);
        const present = audit.filter((item) => item.status !== 'missing').length;
        cards.innerHTML = [
          ['Code HTTP', String(data.status || '—')],
          ['En-têtes', String(headers.length)],
          ['Temps (en-têtes)', formatMs(data.headersMs)],
          ['Sécurité', `${present}/${audit.length}`],
        ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        auditEl.innerHTML = `<h3 class="lab-subtitle">${icon('ShieldCheck')} Audit indicatif des en-têtes de sécurité</h3><div class="lab-audit__list">${audit.map((item) => `<div class="lab-audit__item lab-audit__item--${item.status}"><span class="lab-audit__mark">${icon(item.status === 'present' ? 'Check' : item.status === 'warn' ? 'CircleAlert' : 'X')}</span><div><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.note)} — ${escapeHtml(item.advice)}</small>${item.value ? `<code class="lab-break">${escapeHtml(item.value.slice(0, 260))}</code>` : ''}</div></div>`).join('')}</div>`;
        const orderedGroups = [...groups.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        headersEl.innerHTML = orderedGroups.map((group) => `<section class="lab-header-group"><h4>${escapeHtml(group)} <span class="lab-badge">${groups.get(group).length}</span></h4>${groups.get(group).map((item) => `<div class="lab-header-row" data-search="${escapeHtml(`${item.name} ${item.value}`.toLowerCase())}"><code class="lab-header-name">${escapeHtml(item.name)}</code><span class="lab-header-value lab-break">${escapeHtml(item.value)}</span></div>`).join('')}</section>`).join('');
        filterWrap.hidden = false;
        filterInput.value = '';
        applyFilter();
        summaryText = [
          'HTTP Header Inspector — Boussole',
          `URL : ${url}`, data.finalUrl !== url ? `URL finale : ${data.finalUrl}` : '',
          `Statut : ${statusLine} · en-têtes en ${formatMs(data.headersMs)} · total ${formatMs(data.totalMs)}`,
          data.redirects?.length ? `Redirections : ${data.redirects.map((hop) => `${hop.status} → ${hop.location}`).join(' | ')}` : '',
          '',
          'Audit de sécurité indicatif :',
          ...audit.map((item) => `  [${item.status === 'present' ? 'OK' : item.status === 'warn' ? '!' : 'MANQUANT'}] ${item.label} — ${item.note}`),
          '',
          'En-têtes :',
          rawText,
        ].filter((line) => line !== '').join('\n');
        copyBtn.disabled = false;
        copyRawBtn.disabled = false;
        downloadBtn.disabled = false;
        setStatus(status, `${headers.length} en-tête${headers.length > 1 ? 's' : ''} reçu${headers.length > 1 ? 's' : ''} · HTTP ${data.status} · ${formatMs(data.headersMs)}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        headersEl.innerHTML = `<p class="hint">${escapeHtml(error?.message || 'Inspection impossible.')}</p>`;
        rawText = '';
        summaryText = '';
        setStatus(status, error?.message || 'Inspection impossible.', 'error');
      } finally {
        goBtn.disabled = false;
      }
    }

    goBtn.addEventListener('click', run);
    urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
    filterInput.addEventListener('input', applyFilter);
    copyBtn.addEventListener('click', () => { if (summaryText) copyText(summaryText, copyBtn); });
    copyRawBtn.addEventListener('click', () => { if (rawText) copyText(rawText, copyRawBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!rawText) return;
      downloadText(`boussole-en-tetes-${lastHost}.txt`, `${summaryText}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport d’en-têtes téléchargé');
    });
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      filterWrap.hidden = true;
      cards.innerHTML = '';
      auditEl.innerHTML = '';
      headersEl.innerHTML = '<p class="hint">Les en-têtes s’afficheront ici.</p>';
      copyBtn.disabled = true;
      copyRawBtn.disabled = true;
      downloadBtn.disabled = true;
      rawText = '';
      summaryText = '';
      setStatus(status, 'Indiquez une page publique à inspecter.');
    });
    return () => { if (controller) controller.abort(); };
  },
};

/* ==========================================================================
   6. Responsive Website Tester
   ========================================================================== */

export const RESPONSIVE_PRESETS = [
  { id: 'mobile', label: 'Mobile', icon: 'Smartphone', width: 390, height: 844 },
  { id: 'tablet', label: 'Tablette', icon: 'Tablet', width: 768, height: 1024 },
  { id: 'laptop', label: 'Ordinateur', icon: 'Monitor', width: 1366, height: 768 },
  { id: 'desktop', label: 'Grand écran', icon: 'Monitor', width: 1920, height: 1080 },
];

export const siteLabTools3 = [
  httpHeaderInspector,
];
