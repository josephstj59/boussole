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
import { SITE_RESET, inspectUrl, fetchText, hostOf } from './site-lab.js';

const websiteFontFinder = {
  id: 'website-font-finder',
  title: 'Website Font Finder',
  category: 'Sites Web et SEO',
  icon: 'Type',
  accent: 'ink',
  description: 'Identifiez les polices utilisées par un site : déclarations CSS, polices Google Fonts, @font-face et fichiers de police liés.',
  keywords: ['polices', 'fonts', 'font finder', 'typographie', 'google fonts', 'css', 'identifier police', 'website font'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="wff-url">Adresse du site à analyser</label>
            <div class="lab-url-row">
              <input class="input" id="wff-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-wff="go">${icon('Type')}<span>Chercher les polices</span></button>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="wff-css" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Analyser aussi les feuilles de style liées (4 maximum)</span></label>
          <div class="inline-actions">${SITE_RESET}</div>
          <p class="plus-status" data-wff="status" role="status" aria-live="polite">Indiquez un site public à analyser.</p>
          <div class="note">${icon('Info')}<p>Les polices sont déduites du HTML, des styles en ligne et des feuilles CSS accessibles. Une police chargée uniquement par JavaScript ou protégée par le site peut manquer. Les polices système (sans-serif, serif…) ne sont pas listées.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Polices détectées</span>${copyButton('wff-copy')}</div>
          <div class="plus-cards" data-wff="cards"></div>
          <div data-wff="list" class="lab-font-list"><p class="hint">Le résultat s’affichera ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-wff="${name}"]`);
    const urlInput = root.querySelector('#wff-url');
    const cssCheck = root.querySelector('#wff-css');
    const goBtn = q('go');
    const status = q('status');
    const cards = q('cards');
    const list = q('list');
    const copyBtn = root.querySelector('#wff-copy');
    let controller = null;
    let currentText = '';
    const fontPrefs = loadPrefs('font-finder', null);
    if (fontPrefs && typeof fontPrefs.css === 'boolean') cssCheck.checked = fontPrefs.css;

    async function run() {
      let url;
      try { url = normalizeHttpUrl(urlInput.value).toString(); } catch (error) { setStatus(status, error.message, 'error'); urlInput.focus(); return; }
      urlInput.value = url;
      if (controller) controller.abort();
      controller = new AbortController();
      goBtn.disabled = true;
      copyBtn.disabled = true;
      cards.innerHTML = '';
      list.innerHTML = '<p class="hint">Lecture de la page…</p>';
      setStatus(status, `Recherche des polices de ${url}…`);
      try {
        const data = await inspectUrl(url, { signal: controller.signal });
        if (data.error) throw new Error(data.error);
        const baseUrl = data.finalUrl || url;
        const html = data.body || '';
        const cssUrls = [];
        for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
          const tag = match[0];
          if (!/rel\s*=\s*["'][^"']*stylesheet/i.test(tag)) continue;
          const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.replace(/&amp;/g, '&');
          if (!href) continue;
          try {
            const absolute = new URL(href, baseUrl).toString();
            if (/^https?:\/\//i.test(absolute) && !cssUrls.includes(absolute) && !/fonts\.googleapis\.com/i.test(absolute)) cssUrls.push(absolute);
          } catch { /* ignoré */ }
        }
        const cssTexts = [];
        let cssLoaded = 0;
        if (cssCheck.checked) {
          for (const cssUrl of cssUrls.slice(0, 4)) {
            setStatus(status, `Lecture des feuilles de style (${cssLoaded + 1}/4)…`);
            const sheet = await fetchText(cssUrl, { signal: controller.signal });
            if (sheet.status >= 200 && sheet.status < 400 && sheet.text) {
              cssTexts.push(sheet.text);
              cssLoaded += 1;
            }
          }
        }
        const fonts = extractFonts(html, cssTexts);
        cards.innerHTML = [
          ['Familles', String(fonts.families.length)],
          ['Feuilles CSS lues', String(cssLoaded)],
          ['@font-face', String(fonts.fontFaces.length)],
          ['Liens Google Fonts', String(fonts.googleLinks.length)],
        ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        if (!fonts.families.length && !fonts.fontFaces.length) {
          list.innerHTML = `<p class="hint">Aucune police nommée trouvée${html.length ? '' : ' : la page n’a pas pu être lue ou est vide'}. Le site utilise peut-être les polices par défaut du navigateur ou charge ses styles autrement.</p>`;
          setStatus(status, 'Aucune police nommée détectée.', '');
          currentText = `Website Font Finder — Boussole\n${url}\nAucune police nommée détectée.`;
          copyBtn.disabled = false;
          return;
        }
        list.innerHTML = `
          ${fonts.families.length ? `<div class="lab-font-items">${fonts.families.map((font) => `<div class="lab-font-item"><div><strong style="font-family: '${escapeHtml(font.name.replace(/'/g, ''))}', sans-serif">${escapeHtml(font.name)}</strong><small>${escapeHtml(font.sources.join(' · '))}</small></div><span class="lab-badge">${font.count} usage${font.count > 1 ? 's' : ''}</span></div>`).join('')}</div>` : ''}
          ${fonts.googleLinks.length ? `<div class="lab-subsection"><h3>Feuilles Google Fonts</h3>${fonts.googleLinks.map((link) => `<p class="lab-mono lab-break">${escapeHtml(link)}</p>`).join('')}</div>` : ''}
          ${fonts.fontFaces.length ? `<div class="lab-subsection"><h3>Fichiers de police déclarés</h3>${fonts.fontFaces.map((face) => `<div class="lab-face"><strong>${escapeHtml(face.family)}${face.weight ? ` · ${escapeHtml(face.weight)}` : ''}</strong><small class="lab-break">${escapeHtml(face.src || 'source non précisée')}</small></div>`).join('')}</div>` : ''}`;
        currentText = [
          'Website Font Finder — Boussole', `Site : ${url}`, '',
          'Familles de polices :',
          ...fonts.families.map((font) => `  • ${font.name} — ${font.count} usage${font.count > 1 ? 's' : ''} (${font.sources.join(', ')})`),
          ...(fonts.googleLinks.length ? ['', 'Google Fonts :', ...fonts.googleLinks.map((link) => `  ${link}`)] : []),
          ...(fonts.fontFaces.length ? ['', 'Fichiers de police :', ...fonts.fontFaces.map((face) => `  • ${face.family}${face.weight ? ` (${face.weight})` : ''} — ${face.src}`)] : []),
        ].join('\n');
        copyBtn.disabled = false;
        setStatus(status, `${fonts.families.length} famille${fonts.families.length > 1 ? 's' : ''} de police${fonts.families.length > 1 ? 's' : ''} détectée${fonts.families.length > 1 ? 's' : ''}.`, 'success');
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
    cssCheck.addEventListener('change', () => savePrefs('font-finder', { css: cssCheck.checked }));
    copyBtn.addEventListener('click', () => { if (currentText) copyText(currentText, copyBtn); });
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      cssCheck.checked = true;
      savePrefs('font-finder', { css: true });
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
   4. Sitemap Visualizer
   ========================================================================== */

const MAX_SITEMAPS = 6;
const MAX_URLS = 600;

function renderTreeNode(node, depth = 0) {
  const leaf = !node.children.length;
  const label = depth === 0 ? escapeHtml(node.name) : `${escapeHtml(node.name)}${leaf && node.isPage && !/\/$/.test(node.path) ? '' : '/'}`;
  const title = node.url ? `<a href="${escapeHtml(node.url)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
  if (leaf) {
    return `<li class="lab-tree__leaf">${title}${node.url ? `<small class="lab-break">${escapeHtml(node.url)}</small>` : ''}</li>`;
  }
  return `<li><details ${depth < 2 ? 'open' : ''}><summary>${title} <span class="lab-badge">${node.count}</span></summary>${node.url ? `<p class="lab-tree__url lab-break">${escapeHtml(node.url)}</p>` : ''}<ul>${node.children.slice(0, 80).map((child) => renderTreeNode(child, depth + 1)).join('')}${node.children.length > 80 ? '<li class="hint">… autres entrées non affichées</li>' : ''}</ul></details></li>`;
}

const sitemapVisualizer = {
  id: 'sitemap-visualizer',
  title: 'Sitemap Visualizer',
  category: 'Sites Web et SEO',
  icon: 'FolderTree',
  accent: 'yellow',
  description: 'Découvrez le sitemap d’un site et affichez son arborescence de pages, avec export de la liste.',
  keywords: ['sitemap', 'arborescence', 'plan du site', 'urls', 'robots.txt', 'seo', 'sitemap visualizer', 'visualiser', 'xml'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="smv-url">Adresse du site</label>
            <div class="lab-url-row">
              <input class="input" id="smv-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-smv="go">${icon('FolderTree')}<span>Analyser</span></button>
            </div>
            <p class="hint">Le sitemap est recherché dans robots.txt, dans les balises du site puis aux adresses usuelles (/sitemap.xml, /sitemap_index.xml, /wp-sitemap.xml…).</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-smv="copy" disabled>${icon('Copy')}<span>Copier la liste</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-smv="download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
            ${SITE_RESET}
          </div>
          <p class="plus-status" data-smv="status" role="status" aria-live="polite">Indiquez un site public pour rechercher son sitemap.</p>
          <div class="note">${icon('Info')}<p>Seuls les sitemaps XML standards sont lus (index et listes d’URL), dans la limite de ${MAX_SITEMAPS} fichiers et ${MAX_URLS} adresses. Un site peut ne pas publier de sitemap, le protéger ou utiliser un format différent : un message clair s’affiche alors. Les pages listées ne sont pas visitées.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Arborescence du site</span></div>
          <div class="plus-cards" data-smv="cards"></div>
          <div class="lab-tree-wrap" data-smv="tree"><p class="hint">L’arborescence s’affichera ici après l’analyse.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-smv="${name}"]`);
    const urlInput = root.querySelector('#smv-url');
    const goBtn = q('go');
    const copyBtn = q('copy');
    const downloadBtn = q('download');
    const status = q('status');
    const cards = q('cards');
    const treeEl = q('tree');
    let controller = null;
    let currentText = '';
    let currentBase = 'site';

    async function run() {
      let url;
      try { url = normalizeHttpUrl(urlInput.value).toString(); } catch (error) { setStatus(status, error.message, 'error'); urlInput.focus(); return; }
      urlInput.value = url;
      if (controller) controller.abort();
      controller = new AbortController();
      goBtn.disabled = true;
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      cards.innerHTML = '';
      treeEl.innerHTML = '<p class="hint">Recherche du sitemap…</p>';
      setStatus(status, `Recherche du sitemap de ${url}…`);
      try {
        const origin = new URL(url).origin;
        const robots = await fetchText(`${origin}/robots.txt`, { signal: controller.signal });
        const page = await fetchText(url, { signal: controller.signal });
        const candidates = discoverSitemapUrls({
          origin,
          robotsTxt: robots.status >= 200 && robots.status < 400 ? robots.text : '',
          html: page.status >= 200 && page.status < 400 ? page.text : '',
          baseUrl: page.finalUrl || url,
        });
        const queue = [...candidates];
        const visited = new Set();
        const sources = [];
        const found = [];
        const failures = [];
        let readCount = 0;
        let truncated = false;
        while (queue.length && readCount < MAX_SITEMAPS && found.length < MAX_URLS) {
          const next = queue.shift();
          if (!next || visited.has(next)) continue;
          visited.add(next);
          setStatus(status, `Lecture du sitemap ${readCount + 1}/${MAX_SITEMAPS}…`);
          const result = await fetchText(next, { signal: controller.signal });
          if (result.status === 0) { failures.push(`${next} : ${result.error || 'injoignable'}`); continue; }
          if (result.status >= 400) { failures.push(`${next} : HTTP ${result.status}`); continue; }
          const parsed = parseSitemapXml(result.text);
          if (parsed.type === 'unknown') { failures.push(`${next} : ${parsed.error || 'format non reconnu'}`); continue; }
          readCount += 1;
          sources.push({ url: next, type: parsed.type, count: parsed.type === 'urlset' ? parsed.urls.length : parsed.sitemaps.length });
          if (parsed.type === 'sitemapindex') {
            for (const child of parsed.sitemaps) {
              if (!visited.has(child.loc) && queue.length < 20) queue.push(child.loc);
            }
          } else {
            for (const entry of parsed.urls) {
              if (found.length >= MAX_URLS) { truncated = true; break; }
              found.push(entry.loc);
            }
          }
        }
        if (!found.length) {
          const details = failures.length ? `<ul class="lab-failures">${failures.slice(0, 5).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` : '';
          treeEl.innerHTML = `<p class="hint">Aucun sitemap XML exploitable trouvé. Le site n’en publie peut-être pas, le protège ou utilise une autre méthode.</p>${details}`;
          setStatus(status, 'Aucun sitemap XML exploitable trouvé pour ce site.', 'error');
          return;
        }
        const base = page.finalUrl || url;
        currentBase = safeBaseName(hostOf(base), 'site');
        const tree = buildSitemapTree(found, base);
        cards.innerHTML = [
          ['Sitemaps lus', String(readCount)],
          ['URLs trouvées', String(found.length) + (truncated ? '+' : '')],
          ['Pages A-Z', 'arborescence'],
        ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        treeEl.innerHTML = `<div class="lab-sources">${sources.map((source) => `<span class="plus-chip">${source.type === 'sitemapindex' ? 'Index' : 'Liste'} · ${escapeHtml(source.url.replace(/^https?:\/\//, '').slice(0, 46))} · ${source.count}</span>`).join(' ')}</div><ul class="lab-tree">${renderTreeNode(tree)}</ul>${truncated ? `<p class="hint">Limite de ${MAX_URLS} adresses atteinte : la liste est tronquée.</p>` : ''}`;
        const lines = [
          'Sitemap Visualizer — Boussole',
          `Site : ${base}`,
          `Sitemaps lus : ${readCount} · URLs : ${found.length}${truncated ? ' (tronqué)' : ''}`,
          ...sources.map((source) => `Source : ${source.url}`),
          '',
          ...sitemapTreeToText(tree, 0, [], 500),
        ];
        currentText = lines.join('\n');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        setStatus(status, `${found.length} URL${found.length > 1 ? 's' : ''} trouvée${found.length > 1 ? 's' : ''} dans ${readCount} sitemap${readCount > 1 ? 's' : ''}${truncated ? ' (liste tronquée)' : ''}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        treeEl.innerHTML = `<p class="hint">${escapeHtml(error?.message || 'Analyse impossible.')}</p>`;
        setStatus(status, error?.message || 'Analyse impossible.', 'error');
      } finally {
        goBtn.disabled = false;
      }
    }

    goBtn.addEventListener('click', run);
    urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
    copyBtn.addEventListener('click', () => { if (currentText) copyText(currentText, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!currentText) return;
      downloadText(`boussole-sitemap-${currentBase}.txt`, `${currentText}\n`, 'text/plain;charset=utf-8');
      showToast('Liste du sitemap téléchargée');
    });
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      cards.innerHTML = '';
      treeEl.innerHTML = '<p class="hint">L’arborescence s’affichera ici après l’analyse.</p>';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      currentText = '';
      setStatus(status, 'Indiquez un site public pour rechercher son sitemap.');
    });
    return () => { if (controller) controller.abort(); };
  },
};

/* ==========================================================================
   5. HTTP Header Inspector
   ========================================================================== */

export const siteLabTools2 = [
  websiteFontFinder,
  sitemapVisualizer,
];
