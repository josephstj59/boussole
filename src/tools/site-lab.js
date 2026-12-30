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

export const SITE_RESET = `<button type="button" class="btn btn--ghost btn--sm" data-lab-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>`;

export async function inspectUrl(url, { signal } = {}) {
  let response;
  try {
    response = await fetch(`/api/site/inspect?url=${encodeURIComponent(url)}`, {
      signal,
      headers: { accept: 'application/json' },
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('Le relais Boussole est indisponible. Vérifiez votre connexion puis réessayez.');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* réponse illisible */
  }
  if (!response.ok) throw new Error(data?.error || `L’inspection du site a échoué (code ${response.status}).`);
  return data;
}

export async function fetchText(url, { signal } = {}) {
  try {
    const page = await fetchPage(url, { signal });
    return { status: page.status, contentType: page.contentType, text: page.html, finalUrl: page.finalUrl, truncated: page.truncated };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return { status: 0, contentType: '', text: '', finalUrl: url, truncated: false, error: error?.message || 'Lecture impossible.' };
  }
}

const pageTitle = (html) => {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
  return match ? match[1].replace(/\s+/g, ' ').trim().slice(0, 180) : '';
};

export const hostOf = (url) => {
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return 'site'; }
};

export const formatMs = (ms) => {
  const value = Number(ms) || 0;
  return value >= 1000 ? `${(value / 1000).toFixed(2).replace('.', ',')} s` : `${Math.round(value)} ms`;
};

/* ==========================================================================
   1. Website Down Checker
   ========================================================================== */

const websiteDownChecker = {
  id: 'website-down-checker',
  title: 'Website Down Checker',
  category: 'Sites Web et SEO',
  icon: 'Activity',
  accent: 'red',
  description: 'Vérifiez en quelques secondes si un site répond, avec son code HTTP, son temps de réponse et ses redirections.',
  keywords: ['site en ligne', 'site hors ligne', 'down checker', 'disponibilité', 'statut', 'vérifier un site', 'website down', 'ping', 'panne', 'uptime'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="wdc-url">Adresse du site à vérifier</label>
            <div class="lab-url-row">
              <input class="input" id="wdc-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-wdc="go">${icon('Activity')}<span>Vérifier</span></button>
            </div>
            <p class="hint">Le test est lancé depuis le relais Boussole (une requête GET, 12 s maximum).</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-wdc="again" disabled>${icon('RefreshCw')}<span>Revérifier</span></button>
            ${SITE_RESET}
          </div>
          <p class="plus-status" data-wdc="status" role="status" aria-live="polite">Indiquez l’adresse d’un site public à tester.</p>
          <div class="note">${icon('Info')}<p>Un site peut refuser les robots (403), bloquer les requêtes automatisées ou répondre depuis un autre serveur selon votre région : un code d’erreur ne signifie pas toujours que le site est en panne pour les visiteurs. Les adresses locales ou privées sont refusées.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Disponibilité</span>${copyButton('wdc-copy')}</div>
          <div class="lab-verdict" data-wdc="verdict">
            <div class="lab-verdict__icon">${icon('Globe')}</div>
            <div><strong data-wdc="headline">Aucun test lancé</strong><p data-wdc="sub">Le verdict s’affichera ici.</p></div>
          </div>
          <div class="breakdown" data-wdc="rows"></div>
          <div class="lab-history" data-wdc="history"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-wdc="${name}"]`);
    const $ = (id) => root.querySelector(`#${id}`);
    const urlInput = $('wdc-url');
    const goBtn = q('go');
    const againBtn = q('again');
    const status = q('status');
    const verdict = q('verdict');
    const headline = q('headline');
    const sub = q('sub');
    const rows = q('rows');
    const historyEl = q('history');
    const copyBtn = $('wdc-copy');
    let controller = null;
    let lastUrl = '';
    let history = loadPrefs('down-checker', []);
    if (!Array.isArray(history)) history = [];
    let report = '';

    function renderHistory() {
      if (!history.length) {
        historyEl.innerHTML = '';
        return;
      }
      historyEl.innerHTML = `<div class="lab-history__head"><span>Dernières vérifications</span><button type="button" class="lab-link" data-wdc="clear-history">Effacer</button></div>${history.map((item) => `<div class="lab-history__row"><span class="lab-dot lab-dot--${escapeHtml(item.level)}"></span><span class="lab-history__url" title="${escapeHtml(item.url)}">${escapeHtml(item.url.replace(/^https?:\/\//, '').slice(0, 42))}</span><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.time)}</small></div>`).join('')}`;
      const clear = root.querySelector('[data-wdc="clear-history"]');
      if (clear) clear.addEventListener('click', () => {
        history = [];
        savePrefs('down-checker', []);
        renderHistory();
      });
    }

    function paint(level, label, detail, data, url) {
      verdict.dataset.level = level;
      verdict.querySelector('.lab-verdict__icon').innerHTML = icon(level === 'up' ? 'CircleCheck' : level === 'warn' ? 'CircleAlert' : 'CircleX');
      headline.textContent = label;
      sub.textContent = detail;
      if (!data) {
        rows.innerHTML = '';
        copyBtn.disabled = true;
        report = '';
        return;
      }
      const lines = [
        ['Code HTTP', data.status ? `${data.status} ${data.statusText || ''}`.trim() : 'Aucune réponse'],
        ['Temps de réponse', formatMs(data.headersMs)],
        ['Durée totale', formatMs(data.totalMs)],
        ['Adresse finale', data.finalUrl || url],
        ['Redirections', String((data.redirects || []).length)],
        ['Type de contenu', data.contentType || 'Non précisé'],
        ['Vérifié le', new Date(data.fetchedAt || Date.now()).toLocaleString('fr-FR')],
      ];
      rows.innerHTML = lines.map(([k, v]) => `<div class="breakdown__row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');
      report = [`Website Down Checker — Boussole`, `Adresse testée : ${url}`, `Verdict : ${label} — ${detail}`, ...lines.map(([k, v]) => `${k} : ${v}`)].join('\n');
      copyBtn.disabled = false;
    }

    async function check() {
      let url;
      try {
        url = normalizeHttpUrl(urlInput.value).toString();
      } catch (error) {
        setStatus(status, error.message, 'error');
        urlInput.focus();
        return;
      }
      if (controller) controller.abort();
      controller = new AbortController();
      lastUrl = url;
      urlInput.value = url;
      goBtn.disabled = true;
      againBtn.disabled = true;
      copyBtn.disabled = true;
      verdict.dataset.level = 'pending';
      verdict.querySelector('.lab-verdict__icon').innerHTML = icon('LoaderCircle');
      headline.textContent = 'Vérification en cours…';
      sub.textContent = `Connexion à ${hostOf(url)}.`;
      rows.innerHTML = '';
      setStatus(status, `Test de ${url}…`);
      try {
        const data = await inspectUrl(url, { signal: controller.signal });
        if (data.error) {
          const v = siteVerdict({ status: 0, error: data.error });
          paint('warn', 'Réponse incomplète', data.error, data, url);
          history = [{ url, label: 'Incomplet', level: 'warn', time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) }, ...history].slice(0, 6);
          savePrefs('down-checker', history);
          renderHistory();
          setStatus(status, data.error, 'error');
          return;
        }
        const result = siteVerdict({ status: data.status });
        paint(result.level, result.label, result.detail, data, url);
        history = [{ url, label: result.label, level: result.level, time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) }, ...history].slice(0, 6);
        savePrefs('down-checker', history);
        renderHistory();
        setStatus(status, `${result.label} · ${formatMs(data.headersMs)} · HTTP ${data.status}.`, result.level === 'up' ? 'success' : result.level === 'warn' ? '' : 'error');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        const result = siteVerdict({ status: 0, error: error?.message || 'Site injoignable.' });
        paint('down', result.label, result.detail, { status: 0, headersMs: 0, totalMs: 0, finalUrl: url, redirects: [], contentType: '', fetchedAt: new Date().toISOString() }, url);
        setStatus(status, result.detail, 'error');
      } finally {
        goBtn.disabled = false;
        againBtn.disabled = !lastUrl;
      }
    }

    goBtn.addEventListener('click', check);
    againBtn.addEventListener('click', check);
    urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); check(); } });
    copyBtn.addEventListener('click', () => { if (report) copyText(report, copyBtn); });
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      lastUrl = '';
      againBtn.disabled = true;
      verdict.dataset.level = '';
      verdict.querySelector('.lab-verdict__icon').innerHTML = icon('Globe');
      headline.textContent = 'Aucun test lancé';
      sub.textContent = 'Le verdict s’affichera ici.';
      rows.innerHTML = '';
      copyBtn.disabled = true;
      history = [];
      savePrefs('down-checker', []);
      clearPrefs('down-checker');
      renderHistory();
      setStatus(status, 'Indiquez l’adresse d’un site public à tester.');
      report = '';
    });
    renderHistory();
    copyBtn.disabled = true;
    return () => { if (controller) controller.abort(); };
  },
};

/* ==========================================================================
   2. Website Technology Detector
   ========================================================================== */

const websiteTechDetector = {
  id: 'website-tech-detector',
  title: 'Website Technology Detector',
  category: 'Sites Web et SEO',
  icon: 'Layers',
  accent: 'blue',
  description: 'Détectez les technologies d’un site (CMS, framework JavaScript, serveur, mesure d’audience) à partir de son HTML et de ses en-têtes.',
  keywords: ['technologies', 'stack', 'cms', 'wordpress', 'framework', 'détecter', 'website technology', 'whatruns', 'wappalyzer', 'site web'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="wtd-url">Adresse du site à analyser</label>
            <div class="lab-url-row">
              <input class="input" id="wtd-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-wtd="go">${icon('Layers')}<span>Détecter</span></button>
            </div>
          </div>
          <div class="inline-actions">${SITE_RESET}</div>
          <p class="plus-status" data-wtd="status" role="status" aria-live="polite">Indiquez un site public à analyser.</p>
          <div class="note">${icon('Info')}<p>L’analyse porte sur le HTML initial et les en-têtes HTTP. Les technologies chargées uniquement après exécution de scripts (applications monopages, anti-bots) peuvent ne pas être détectées. Certains sites bloquent l’accès automatisé : le message l’indiquera.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Technologies détectées</span>${copyButton('wtd-copy')}</div>
          <div class="plus-cards" data-wtd="cards"></div>
          <div data-wtd="list" class="lab-tech-list"><p class="hint">Le résultat s’affichera ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-wtd="${name}"]`);
    const urlInput = root.querySelector('#wtd-url');
    const goBtn = q('go');
    const status = q('status');
    const cards = q('cards');
    const list = q('list');
    const copyBtn = root.querySelector('#wtd-copy');
    let controller = null;
    let currentText = '';

    async function run() {
      let url;
      try { url = normalizeHttpUrl(urlInput.value).toString(); } catch (error) { setStatus(status, error.message, 'error'); urlInput.focus(); return; }
      urlInput.value = url;
      if (controller) controller.abort();
      controller = new AbortController();
      goBtn.disabled = true;
      copyBtn.disabled = true;
      cards.innerHTML = '';
      list.innerHTML = '<p class="hint">Analyse en cours…</p>';
      setStatus(status, `Analyse de ${url}…`);
      try {
        const data = await inspectUrl(url, { signal: controller.signal });
        if (data.error) throw new Error(data.error);
        const technologies = detectTechnologies({ html: data.body, headers: data.headers, url: data.finalUrl || url });
        const title = pageTitle(data.body);
        const categories = [...new Set(technologies.map((item) => item.category))];
        cards.innerHTML = [
          ['Technologies', String(technologies.length)],
          ['Catégories', String(categories.length)],
          ['Code HTTP', String(data.status || '—')],
          ['Taille lue', formatFileSize(data.bytes || 0)],
        ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        if (!technologies.length) {
          list.innerHTML = `<p class="hint">Aucune technologie connue détectée dans le HTML ou les en-têtes${data.status === 403 || data.status === 401 ? ' (le site a peut-être refusé l’accès)' : ''}.</p>${title ? `<p class="hint">Titre de la page : ${escapeHtml(title)}</p>` : ''}`;
          currentText = `Website Technology Detector — Boussole\n${url}\nAucune technologie connue détectée.${title ? `\nTitre : ${title}` : ''}`;
          copyBtn.disabled = false;
          setStatus(status, `Analyse terminée : aucune technologie reconnue${data.status >= 400 ? ` (HTTP ${data.status})` : ''}.`, data.status >= 400 ? '' : 'success');
          return;
        }
        list.innerHTML = categories.map((category) => `
          <section class="lab-tech-group">
            <h3>${escapeHtml(category)}</h3>
            <div class="lab-tech-items">
              ${technologies.filter((item) => item.category === category).map((item) => `<div class="lab-tech-item"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.evidence)}</small></div>`).join('')}
            </div>
          </section>`).join('') + (title ? `<p class="hint" style="margin-top:10px">Titre de la page : ${escapeHtml(title)}</p>` : '');
        currentText = [`Website Technology Detector — Boussole`, `Site : ${url}${data.finalUrl && data.finalUrl !== url ? ` (final : ${data.finalUrl})` : ''}`, `Code HTTP : ${data.status}`, title ? `Titre : ${title}` : '', '', ...categories.flatMap((category) => [`${category} :`, ...technologies.filter((item) => item.category === category).map((item) => `  - ${item.name} (${item.evidence})`), ''])].join('\n').trim();
        copyBtn.disabled = false;
        setStatus(status, `${technologies.length} technologie${technologies.length > 1 ? 's' : ''} détectée${technologies.length > 1 ? 's' : ''} dans ${categories.length} catégorie${categories.length > 1 ? 's' : ''}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        list.innerHTML = `<p class="hint">${escapeHtml(error?.message || 'Analyse impossible.')}</p>`;
        currentText = '';
        setStatus(status, error?.message || 'Analyse impossible.', 'error');
      } finally {
        goBtn.disabled = false;
      }
    }

    goBtn.addEventListener('click', run);
    urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
    copyBtn.addEventListener('click', () => { if (currentText) copyText(currentText, copyBtn); });
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      cards.innerHTML = '';
      list.innerHTML = '<p class="hint">Le résultat s’affichera ici.</p>';
      copyBtn.disabled = true;
      currentText = '';
      setStatus(status, 'Indiquez un site public à analyser.');
    });
    copyBtn.disabled = true;
    return () => { if (controller) controller.abort(); };
  },
};

/* ==========================================================================
   3. Website Font Finder
   ========================================================================== */

export const siteLabTools = [
  websiteDownChecker,
  websiteTechDetector,
];
