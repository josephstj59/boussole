import './sites.css';
import {
  icon, escapeHtml, showToast, copyText, formatFileSize,
} from '../lib/ui.js';
import { downloadText, downloadBlob } from '../lib/toolkit.js';
import {
  fetchPage, fetchBinary, checkUrl, parsePage, statusMessage, clonePage,
  extractCssReferences, extractFontFamilies, decodeText, safeFilename, groupLabel, RESOURCE_GROUPS,
} from '../lib/webpage.js';

/* ==========================================================================
   Outils pour les sites Web et les liens
   Lecture d’une page, extraction de ses fichiers et copie locale.
   ========================================================================== */

const CATEGORY = 'Outils pour les sites Web et les liens';

const escapeAttr = (value) => escapeHtml(value);

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'page';
  }
};

const downloadNameFor = (url, fallback = 'page') => {
  const base = safeFilename(url, fallback).replace(/\.html?$/i, '');
  return `${base || fallback}.html`;
};

const setStatus = (element, message, tone = '') => {
  element.textContent = message;
  element.dataset.tone = tone;
};

/* --------------------------- Coloration HTML ----------------------------- */

function highlightHtml(source) {
  const parts = String(source || '').split(/(<[^>]*>)/g);
  return parts
    .map((part) => {
      if (!part.startsWith('<')) return escapeHtml(part);
      const escaped = escapeHtml(part);
      if (/^<!--/.test(part)) return `<span class="tok-comment">${escaped}</span>`;
      if (/^<!/.test(part)) return `<span class="tok-meta">${escaped}</span>`;
      const match = /^(<\/?)([a-zA-Z][\w:-]*)([\s\S]*?)(\/?>)$/.exec(escaped);
      if (!match) return escaped;
      const [, open, tag, attrs, close] = match;
      const highlighted = attrs.replace(
        /([\w:-]+)(=)(&quot;[\s\S]*?&quot;|&#39;[\s\S]*?&#39;)/g,
        '<span class="tok-attr">$1</span>$2<span class="tok-string">$3</span>',
      );
      return `<span class="tok-punct">${open}</span><span class="tok-tag">${tag}</span>${highlighted}<span class="tok-punct">${close}</span>`;
    })
    .join('');
}

const CODE_LIMIT = 250000;

const failureReason = (status) => {
  if (status === 'too-large') return 'trop gros';
  if (status === 'quota') return 'quota dépassé';
  if (status === 'error') return 'erreur réseau';
  return String(status);
};

function codeBlock(source, label = '', scope = '') {
  const text = String(source || '');
  const visible = text.slice(0, CODE_LIMIT);
  const note = text.length > visible.length
    ? `<p class="hint">Affichage limité aux ${CODE_LIMIT.toLocaleString('fr-FR')} premiers caractères. Le téléchargement contient tout le code.</p>`
    : '';
  const actions = scope
    ? `<div class="site-actions">
        <button type="button" class="btn btn--ghost btn--sm" data-hs-copy="${scope}">${icon('Copy')}<span>Copier ${escapeHtml(label)}</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-hs-download="${scope}">${icon('Download')}<span>Télécharger ${escapeHtml(scope)}.html</span></button>
      </div>`
    : '';
  return `${actions}
    <div class="site-code-head">
      <span>${label ? `${escapeHtml(label)} · ` : ''}${text.length.toLocaleString('fr-FR')} caractères</span>
    </div>
    <pre class="site-code" tabindex="0"><code>${highlightHtml(visible)}</code></pre>
    ${note}`;
}

/* ==========================================================================
   1. Extracteur de code source HTML
   ========================================================================== */

const htmlSource = {
  id: 'extracteur-html',
  title: 'Extracteur de code source HTML',
  category: CATEGORY,
  icon: 'FileCode',
  accent: 'blue',
  description: 'Récupérez le code HTML d’une page Web, son titre, ses balises Meta et ses liens à partir de son adresse.',
  keywords: [
    'html', 'code source', 'source', 'page web', 'url', 'extraire', 'extraction',
    'head', 'body', 'meta', 'open graph', 'balises', 'liens', 'site web',
  ],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-hs="form">
          <div class="field">
            <label for="hs-url">Adresse de la page</label>
            <div class="site-fetch__row">
              <input class="input" id="hs-url" data-hs="url" type="url" inputmode="url" placeholder="https://exemple.fr/page" autocomplete="url" spellcheck="false" />
              <button class="btn btn--ink" type="submit" data-hs="go">${icon('Download')}<span>Extraire la page</span></button>
            </div>
            <p class="hint">Collez le lien complet. Les pages derrière une connexion, un paywall ou un blocage automatisé peuvent être refusées.</p>
          </div>
        </form>
        <p class="site-status" data-hs="status" role="status" aria-live="polite"></p>
        <div data-hs="result" hidden></div>
        <div class="note">${icon('Info')}<p>Respectez les droits d’auteur et les conditions d’utilisation des sites. Ne réutilisez pas le code d’une page sans autorisation.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-hs="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let current = null;

    function previewMarkup() {
      const doc = new DOMParser().parseFromString(current.html, 'text/html');
      doc.querySelectorAll('script, iframe, object, embed, base, meta[http-equiv="refresh" i]').forEach((el) => el.remove());
      doc.querySelectorAll('*').forEach((el) => {
        for (const attr of [...el.attributes]) {
          if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
        }
      });
      const base = doc.createElement('base');
      base.href = current.parsed.baseUrl || current.finalUrl;
      doc.head.prepend(base);
      return `<!doctype html>\n${doc.documentElement.outerHTML}`;
    }

    function metadataExport() {
      const { parsed, finalUrl, html, status: httpStatus, contentType, bytes, url } = current;
      return {
        url,
        finalUrl,
        statut: httpStatus,
        type: contentType,
        tailleOctets: bytes,
        titre: parsed.title || '',
        description: parsed.description || '',
        langue: parsed.lang || '',
        encodage: parsed.charset || '',
        canonique: parsed.canonical || '',
        meta: parsed.meta.map((item) => ({ nom: item.key, contenu: item.value })),
        openGraph: parsed.openGraph.map((item) => ({ nom: item.key, contenu: item.value })),
        twitter: parsed.twitter.map((item) => ({ nom: item.key, contenu: item.value })),
        longueurHtml: html.length,
        liens: parsed.links.length,
        liensInternes: parsed.links.filter((link) => link.internal).length,
        liensExternes: parsed.links.filter((link) => !link.internal).length,
      };
    }

    function metadataText() {
      const data = metadataExport();
      const lines = [
        'Métadonnées de la page — Boussole',
        `URL : ${data.url}`,
        `Adresse finale : ${data.finalUrl}`,
        `Statut HTTP : ${data.statut || '—'}`,
        `Type : ${data.type || '—'}`,
        `Taille : ${formatFileSize(data.tailleOctets)}`,
        '',
        `Titre : ${data.titre || '—'}`,
        `Description : ${data.description || '—'}`,
        `Langue : ${data.langue || '—'}`,
        `Encodage : ${data.encodage || '—'}`,
        `Adresse canonique : ${data.canonique || '—'}`,
        '',
        '== Balises Meta ==',
        ...(data.meta.length ? data.meta.map((item) => `${item.nom} : ${item.contenu}`) : ['Aucune']),
        '',
        '== Open Graph ==',
        ...(data.openGraph.length ? data.openGraph.map((item) => `${item.nom} : ${item.contenu}`) : ['Aucune']),
        '',
        '== Twitter Card ==',
        ...(data.twitter.length ? data.twitter.map((item) => `${item.nom} : ${item.contenu}`) : ['Aucune']),
        '',
        `Liens : ${data.liens} (${data.liensInternes} internes, ${data.liensExternes} externes)`,
      ];
      return lines.join('\n');
    }

    function filterLinks() {
      const list = result.querySelector('[data-hs-links-list]');
      if (!list) return;
      const searchInput = result.querySelector('[data-hs-link-search]');
      const filterSelect = result.querySelector('[data-hs-link-filter]');
      const countEl = result.querySelector('[data-hs-links-count]');
      const query = (searchInput?.value || '').trim().toLocaleLowerCase('fr');
      const mode = filterSelect?.value || 'all';
      let visible = 0;
      list.querySelectorAll('[data-site-link]').forEach((item) => {
        const internal = item.dataset.siteInternal === '1';
        const haystack = item.dataset.siteSearch || '';
        const show = (mode === 'all' || (mode === 'internal' && internal) || (mode === 'external' && !internal)) && (!query || haystack.includes(query));
        item.hidden = !show;
        if (show) visible += 1;
      });
      const total = current.parsed.links.length;
      if (countEl) countEl.textContent = `${visible} lien${visible > 1 ? 's' : ''} affiché${visible > 1 ? 's' : ''} sur ${total}${total > 800 ? ' (800 premiers analysés dans la liste)' : ''}.`;
    }

    function renderResult() {
      const { parsed, html, finalUrl, status: httpStatus, contentType, bytes, truncated } = current;
      const metaRows = parsed.meta.length
        ? parsed.meta.map((item) => `<div class="site-meta__row"><span>${escapeHtml(item.key)}</span><strong>${escapeHtml(item.value)}</strong></div>`).join('')
        : '<p class="hint">Aucune balise Meta trouvée.</p>';
      const ogRows = parsed.openGraph.length
        ? parsed.openGraph.map((item) => `<div class="site-meta__row"><span>${escapeHtml(item.key)}</span><strong>${escapeHtml(item.value)}</strong></div>`).join('')
        : '<p class="hint">Aucune balise Open Graph trouvée.</p>';
      const twitterRows = parsed.twitter.length
        ? parsed.twitter.map((item) => `<div class="site-meta__row"><span>${escapeHtml(item.key)}</span><strong>${escapeHtml(item.value)}</strong></div>`).join('')
        : '<p class="hint">Aucune balise Twitter Card trouvée.</p>';
      const internalCount = parsed.links.filter((link) => link.internal).length;
      const externalCount = parsed.links.length - internalCount;
      const links = parsed.links.slice(0, 800);
      const linkRows = links.length
        ? links.map((link) => `
          <li class="site-link" data-site-link data-site-internal="${link.internal ? '1' : '0'}" data-site-search="${escapeAttr(`${link.text} ${link.url}`.toLocaleLowerCase('fr'))}">
            <a href="${escapeAttr(link.url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(link.text)}</a>
            <span>${escapeHtml(link.url)}</span>
            <span class="site-families"><span class="site-chip">${link.internal ? 'Interne' : 'Externe'}</span>${link.host ? `<span class="site-chip">${escapeHtml(link.host)}</span>` : ''}</span>
          </li>`).join('')
        : '<li class="site-empty">Aucun lien trouvé sur cette page.</li>';

      result.innerHTML = `
        <div class="site-summary">
          <div><span>Adresse finale</span><strong>${escapeHtml(finalUrl)}</strong></div>
          <div><span>Statut</span><strong>${httpStatus || '—'}${httpStatus === 200 ? ' OK' : ''}</strong></div>
          <div><span>Type</span><strong>${escapeHtml(contentType || '—')}</strong></div>
          <div><span>Taille</span><strong>${formatFileSize(bytes)}${truncated ? ' (tronquée)' : ''}</strong></div>
        </div>
        <div class="site-tabs" role="tablist" aria-label="Vues du code source">
          <button type="button" class="site-tab is-active" data-hs-tab="code" role="tab" aria-selected="true">Code complet</button>
          <button type="button" class="site-tab" data-hs-tab="head" role="tab" aria-selected="false">HEAD</button>
          <button type="button" class="site-tab" data-hs-tab="body" role="tab" aria-selected="false">BODY</button>
          <button type="button" class="site-tab" data-hs-tab="infos" role="tab" aria-selected="false">Métadonnées</button>
          <button type="button" class="site-tab" data-hs-tab="links" role="tab" aria-selected="false">Liens <span>${parsed.links.length}</span></button>
          <button type="button" class="site-tab" data-hs-tab="preview" role="tab" aria-selected="false">Aperçu</button>
        </div>
        <div class="site-panel" data-hs-panel="code">
          <div class="site-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-hs-copy>${icon('Copy')}<span>Copier le HTML</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-download>${icon('Download')}<span>Télécharger .html</span></button>
          </div>
          ${codeBlock(html, 'Code complet')}
        </div>
        <div class="site-panel" data-hs-panel="head" hidden>${codeBlock(parsed.headHtml, 'HEAD', 'head')}</div>
        <div class="site-panel" data-hs-panel="body" hidden>${codeBlock(parsed.bodyHtml, 'BODY', 'body')}</div>
        <div class="site-panel" data-hs-panel="infos" hidden>
          <div class="site-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-hs-meta-copy>${icon('Copy')}<span>Copier les métadonnées</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-meta-txt>${icon('FileText')}<span>Exporter en TXT</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-meta-json>${icon('FileJson')}<span>Exporter en JSON</span></button>
          </div>
          <div class="site-facts">
            <div><span>Titre</span><strong>${escapeHtml(parsed.title || '—')}</strong></div>
            <div><span>Description</span><strong>${escapeHtml(parsed.description || '—')}</strong></div>
            <div><span>Langue</span><strong>${escapeHtml(parsed.lang || '—')}</strong></div>
            <div><span>Encodage</span><strong>${escapeHtml(parsed.charset || '—')}</strong></div>
            <div><span>Adresse canonique</span><strong>${escapeHtml(parsed.canonical || '—')}</strong></div>
          </div>
          <h3 class="site-subtitle">Balises Meta</h3>
          <div class="site-meta">${metaRows}</div>
          <h3 class="site-subtitle">Open Graph</h3>
          <div class="site-meta">${ogRows}</div>
          <h3 class="site-subtitle">Twitter Card</h3>
          <div class="site-meta">${twitterRows}</div>
        </div>
        <div class="site-panel" data-hs-panel="links" hidden>
          <div class="site-actions">
            <input class="input" type="search" data-hs-link-search placeholder="Filtrer les liens par texte ou adresse…" aria-label="Rechercher dans les liens" style="flex:1 1 200px;min-width:0" />
            <div class="select-wrap"><select class="select" data-hs-link-filter aria-label="Type de lien">
              <option value="all">Tous les liens (${parsed.links.length})</option>
              <option value="internal">Internes (${internalCount})</option>
              <option value="external">Externes (${externalCount})</option>
            </select>${icon('ChevronDown')}</div>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-links-copy>${icon('Copy')}<span>Copier la liste</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-links-txt>${icon('FileText')}<span>TXT</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hs-links-csv>${icon('FileSpreadsheet')}<span>CSV</span></button>
          </div>
          <p class="hint" data-hs-links-count></p>
          <ul class="site-links" data-hs-links-list>${linkRows}</ul>
        </div>
        <div class="site-panel" data-hs-panel="preview" hidden>
          <div class="site-actions">
            <button type="button" class="btn btn--ink btn--sm" data-hs-preview>${icon('Eye')}<span>Afficher l’aperçu</span></button>
          </div>
          <p class="hint">L’aperçu charge la page dans un cadre isolé, sans JavaScript. Certains sites refusent de s’afficher dans un cadre.</p>
          <div data-hs-preview-host hidden></div>
        </div>`;
      result.hidden = false;
      filterLinks();
      const searchInput = result.querySelector('[data-hs-link-search]');
      const filterSelect = result.querySelector('[data-hs-link-filter]');
      searchInput?.addEventListener('input', filterLinks);
      filterSelect?.addEventListener('change', filterLinks);
    }

    function visibleLinks() {
      return [...result.querySelectorAll('[data-site-link]')]
        .filter((item) => !item.hidden)
        .map((item) => {
          const anchor = item.querySelector('a');
          const spans = item.querySelectorAll(':scope > span');
          const url = anchor?.getAttribute('href') || '';
          const text = anchor?.textContent || '';
          const internal = item.dataset.siteInternal === '1';
          try {
            const host = new URL(url).hostname.replace(/^www\./i, '');
            return { url, text, internal, host };
          } catch {
            return { url, text, internal, host: '' };
          }
        });
    }

    result.addEventListener('click', (event) => {
      const metaCopy = event.target.closest('[data-hs-meta-copy]');
      if (metaCopy) {
        copyText(metadataText(), metaCopy);
        return;
      }
      if (event.target.closest('[data-hs-meta-txt]')) {
        downloadText(`${safeFilename(current.finalUrl, 'page')}-metadonnees.txt`, `${metadataText()}\n`, 'text/plain;charset=utf-8');
        showToast('Métadonnées téléchargées');
        return;
      }
      if (event.target.closest('[data-hs-meta-json]')) {
        downloadText(`${safeFilename(current.finalUrl, 'page')}-metadonnees.json`, `${JSON.stringify(metadataExport(), null, 2)}\n`, 'application/json;charset=utf-8');
        showToast('Métadonnées JSON téléchargées');
        return;
      }
      const linksCopy = event.target.closest('[data-hs-links-copy]');
      if (linksCopy) {
        const links = visibleLinks();
        if (!links.length) {
          showToast('Aucun lien à copier');
          return;
        }
        copyText(links.map((link) => link.url).join('\n'), linksCopy);
        return;
      }
      if (event.target.closest('[data-hs-links-txt]')) {
        const links = visibleLinks();
        if (!links.length) {
          showToast('Aucun lien à exporter');
          return;
        }
        const body = links.map((link) => `${link.internal ? 'Interne' : 'Externe'}\t${link.url}\t${link.text.replace(/[\r\n\t]+/g, ' ')}`).join('\n');
        downloadText(`${safeFilename(current.finalUrl, 'page')}-liens.txt`, `Liens de la page — Boussole\n${current.finalUrl}\n\n${body}\n`, 'text/plain;charset=utf-8');
        showToast('Liens exportés en TXT');
        return;
      }
      if (event.target.closest('[data-hs-links-csv]')) {
        const links = visibleLinks();
        if (!links.length) {
          showToast('Aucun lien à exporter');
          return;
        }
        const cell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const csv = ['type;hote;url;texte', ...links.map((link) => [cell(link.internal ? 'interne' : 'externe'), cell(link.host), cell(link.url), cell(link.text)].join(';'))].join('\r\n');
        downloadText(`${safeFilename(current.finalUrl, 'page')}-liens.csv`, `\uFEFF${csv}\r\n`, 'text/csv;charset=utf-8');
        showToast('Liens exportés en CSV');
        return;
      }
      const tab = event.target.closest('[data-hs-tab]');
      if (tab) {
        result.querySelectorAll('[data-hs-tab]').forEach((button) => {
          const active = button === tab;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-selected', String(active));
        });
        result.querySelectorAll('[data-hs-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.hsPanel !== tab.dataset.hsTab;
        });
        return;
      }
      const copyBtn = event.target.closest('[data-hs-copy]');
      if (copyBtn) {
        const scope = copyBtn.dataset.hsCopy || 'full';
        const source = scope === 'head' ? current.parsed.headHtml : scope === 'body' ? current.parsed.bodyHtml : current.html;
        copyText(source, copyBtn);
        return;
      }
      const downloadBtn = event.target.closest('[data-hs-download]');
      if (downloadBtn) {
        const scope = downloadBtn.dataset.hsDownload || 'full';
        const source = scope === 'head' ? current.parsed.headHtml : scope === 'body' ? current.parsed.bodyHtml : current.html;
        const name = scope === 'full' ? downloadNameFor(current.finalUrl) : `${scope}.html`;
        downloadText(name, source, 'text/html;charset=utf-8');
        showToast(scope === 'full' ? 'Page téléchargée en HTML' : `Contenu ${scope.toUpperCase()} téléchargé`);
        return;
      }
      if (event.target.closest('[data-hs-preview]')) {
        const host = result.querySelector('[data-hs-preview-host]');
        if (!host) return;
        host.hidden = false;
        host.innerHTML = `<iframe class="site-preview" sandbox="" referrerpolicy="no-referrer" title="Aperçu de la page"></iframe>`;
        host.querySelector('iframe').srcdoc = previewMarkup();
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const raw = urlInput.value.trim();
      if (!raw) {
        setStatus(status, 'Collez l’adresse d’une page Web.', 'error');
        urlInput.focus();
        return;
      }
      go.disabled = true;
      result.hidden = true;
      result.innerHTML = '';
      setStatus(status, 'Récupération de la page…');
      try {
        const page = await fetchPage(raw, { signal: controller.signal });
        if (page.status >= 400) throw new Error(statusMessage(page.status));
        if (!/html|xml/i.test(page.contentType)) {
          throw new Error(`Cette adresse ne renvoie pas une page HTML (${page.contentType || 'type inconnu'}).`);
        }
        current = { ...page, parsed: parsePage(page.html, page.finalUrl) };
        renderResult();
        setStatus(
          status,
          `Page récupérée : ${formatFileSize(page.bytes)}${page.truncated ? ' (limitée à 4 Mo)' : ''}.`,
          'success',
        );
      } catch (error) {
        if (error?.name === 'AbortError' && controller.signal.aborted) return;
        setStatus(status, error?.message || 'Impossible de récupérer cette page.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    return () => controller.abort();
  },
};

/* ==========================================================================
   2. Extracteur de fichiers d’une page Web
   ========================================================================== */

const fileExtractor = {
  id: 'extracteur-fichiers-page',
  title: 'Extracteur de fichiers d’une page Web',
  category: CATEGORY,
  icon: 'FolderOpen',
  accent: 'yellow',
  description: 'Listez les fichiers CSS, JavaScript, images, polices et icônes d’une page, puis téléchargez-les ou exportez la liste.',
  keywords: [
    'fichiers', 'ressources', 'css', 'javascript', 'images', 'polices', 'fonts',
    'icônes', 'svg', 'page web', 'url', 'extraire', 'télécharger', 'csv', 'txt',
  ],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-wf="form">
          <div class="field">
            <label for="wf-url">Adresse de la page</label>
            <div class="site-fetch__row">
              <input class="input" id="wf-url" data-wf="url" type="url" inputmode="url" placeholder="https://exemple.fr/page" autocomplete="url" spellcheck="false" />
              <button class="btn btn--ink" type="submit" data-wf="go">${icon('Search')}<span>Analyser la page</span></button>
            </div>
            <p class="hint">Boussole lit la page et ses feuilles de style pour repérer les fichiers associés. Les ressources protégées ou bloquées sont signalées.</p>
          </div>
        </form>
        <p class="site-status" data-wf="status" role="status" aria-live="polite"></p>
        <div data-wf="result" hidden></div>
        <div class="note">${icon('Info')}<p>Les fichiers restent la propriété de leurs auteurs. Vérifiez la licence et les conditions d’utilisation avant de les réutiliser.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-wf="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let current = null;
    let resources = [];
    let families = [];
    const checks = new Map();

    function groupMarkup(group) {
      const items = resources.filter((item) => item.group === group.id);
      if (!items.length) return '';
      return `
        <section class="site-group">
          <h3>${icon(group.icon)}<span>${escapeHtml(group.label)}</span><span class="site-group__count">${items.length}</span></h3>
          <ul class="site-list">
            ${items.map((item) => `
              <li class="site-item">
                <div class="site-item__main">
                  <strong>${escapeHtml(item.label)}</strong>
                  <span class="site-item__url" title="${escapeAttr(item.url)}">${escapeHtml(item.url)}</span>
                </div>
                <span class="site-item__check" data-check-for="${escapeAttr(item.url)}">—</span>
                <button type="button" class="btn btn--ghost btn--sm" data-download-url="${escapeAttr(item.url)}" data-download-name="${escapeAttr(item.label)}">${icon('Download')}<span>Télécharger</span></button>
              </li>`).join('')}
          </ul>
        </section>`;
    }

    function renderResult() {
      const groups = RESOURCE_GROUPS.map(groupMarkup).join('');
      const familyChips = families.length
        ? `<div class="site-families"><h3>Polices déclarées</h3><div class="site-chips">${families.map((name) => `<span class="site-chip">${escapeHtml(name)}</span>`).join('')}</div></div>`
        : '';
      result.innerHTML = `
        <div class="site-summary">
          <div><span>Page</span><strong>${escapeHtml(current.parsed.title || current.finalUrl)}</strong></div>
          <div><span>Ressources</span><strong>${resources.length}</strong></div>
          <div><span>Liens</span><strong>${current.parsed.links.length}</strong></div>
          <div><span>Familles</span><strong>${families.length}</strong></div>
        </div>
        <div class="site-actions">
          <button type="button" class="btn btn--ink btn--sm" data-wf-check>${icon('CheckCheck')}<span>Vérifier les ressources</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-wf-export="txt">${icon('FileText')}<span>Exporter en TXT</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-wf-export="csv">${icon('FileSpreadsheet')}<span>Exporter en CSV</span></button>
        </div>
        <p class="site-status" data-wf="check-status" role="status" aria-live="polite"></p>
        ${current.parsed.inlineSvgCount ? `<p class="hint">${current.parsed.inlineSvgCount} élément${current.parsed.inlineSvgCount > 1 ? 's' : ''} SVG intégré${current.parsed.inlineSvgCount > 1 ? 's' : ''} directement dans le HTML (non listé${current.parsed.inlineSvgCount > 1 ? 's' : ''} comme fichier séparé).</p>` : ''}
        ${familyChips}
        ${groups || '<p class="hint">Aucun fichier repéré sur cette page.</p>'}`;
      result.hidden = false;
    }

    async function downloadResource(url, name, button) {
      button.disabled = true;
      try {
        const asset = await fetchBinary(url, { signal: controller.signal });
        if (asset.status >= 400) throw new Error(statusMessage(asset.status));
        if (asset.bytes.byteLength > 20 * 1024 * 1024) throw new Error('Fichier trop volumineux (plus de 20 Mo).');
        downloadBlob(name || safeFilename(url), new Blob([asset.bytes], { type: asset.contentType }));
        showToast('Fichier téléchargé');
      } catch (error) {
        if (!(error?.name === 'AbortError' && controller.signal.aborted)) showToast(error?.message || 'Téléchargement impossible');
      } finally {
        button.disabled = false;
      }
    }

    async function checkResources() {
      const checkStatus = q('check-status');
      const items = resources.slice(0, 80);
      const cells = new Map();
      result.querySelectorAll('[data-check-for]').forEach((cell) => cells.set(cell.dataset.checkFor, cell));
      const queue = [...items];
      let done = 0;
      setStatus(checkStatus, `Vérification 0/${items.length}…`);
      const workers = Array.from({ length: 5 }, async () => {
        while (queue.length) {
          const item = queue.shift();
          const cell = cells.get(item.url);
          if (cell) {
            cell.textContent = '…';
            cell.dataset.tone = '';
          }
          try {
            const check = await checkUrl(item.url, { signal: controller.signal });
            checks.set(item.url, check.status);
            if (cell) {
              if (check.status === 405) {
                cell.textContent = 'HEAD refusé';
                cell.dataset.tone = '';
              } else {
                cell.textContent = check.status ? String(check.status) : '—';
                cell.dataset.tone = check.status >= 200 && check.status < 400 ? 'ok' : check.status >= 400 ? 'bad' : '';
              }
            }
          } catch (error) {
            if (error?.name === 'AbortError' && controller.signal.aborted) return;
            if (cell) {
              cell.textContent = 'erreur';
              cell.dataset.tone = 'bad';
            }
          }
          done += 1;
          setStatus(checkStatus, `Vérification ${done}/${items.length}…`);
        }
      });
      await Promise.all(workers);
      setStatus(checkStatus, `Vérification terminée : ${items.length} ressources contrôlées.`, 'success');
    }

    function exportList(format) {
      const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const lines = resources.map((item) => {
        const check = checks.get(item.url);
        if (format === 'csv') {
          return [groupLabel(item.group), item.url, item.label, check || ''].map(csvCell).join(';');
        }
        return `[${groupLabel(item.group)}] ${item.url}${check ? ` (${check})` : ''}`;
      });
      const header = format === 'csv'
        ? 'catégorie;url;nom;statut\n'
        : `Ressources de ${current.finalUrl}\n\n`;
      downloadText(
        `ressources-${hostOf(current.finalUrl)}.${format}`,
        header + lines.join('\n'),
        format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8',
      );
      showToast(`Liste exportée en ${format.toUpperCase()}`);
    }

    result.addEventListener('click', (event) => {
      const download = event.target.closest('[data-download-url]');
      if (download) {
        downloadResource(download.dataset.downloadUrl, download.dataset.downloadName, download);
        return;
      }
      if (event.target.closest('[data-wf-check]')) {
        checkResources();
        return;
      }
      const exportButton = event.target.closest('[data-wf-export]');
      if (exportButton) exportList(exportButton.dataset.wfExport);
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const raw = urlInput.value.trim();
      if (!raw) {
        setStatus(status, 'Collez l’adresse d’une page Web.', 'error');
        urlInput.focus();
        return;
      }
      go.disabled = true;
      result.hidden = true;
      result.innerHTML = '';
      checks.clear();
      setStatus(status, 'Analyse de la page…');
      try {
        const page = await fetchPage(raw, { signal: controller.signal });
        if (page.status >= 400) throw new Error(statusMessage(page.status));
        if (!/html|xml/i.test(page.contentType)) {
          throw new Error(`Cette adresse ne renvoie pas une page HTML (${page.contentType || 'type inconnu'}).`);
        }
        const parsed = parsePage(page.html, page.finalUrl);
        const map = new Map(parsed.resources.map((item) => [item.url, item]));
        const add = (url, group) => {
          if (!url || map.has(url)) return;
          map.set(url, { url, group, label: safeFilename(url) });
        };
        const fontNames = new Set();
        const cssItems = [...map.values()].filter((item) => item.group === 'css').slice(0, 10);
        if (cssItems.length) setStatus(status, `Analyse de ${cssItems.length} feuille${cssItems.length > 1 ? 's' : ''} de style…`);
        await Promise.all(cssItems.map(async (item) => {
          try {
            const asset = await fetchBinary(item.url, { signal: controller.signal });
            if (asset.status >= 400) return;
            const text = decodeText(asset.bytes, asset.contentType);
            extractFontFamilies(text).forEach((name) => fontNames.add(name));
            const refs = extractCssReferences(text, item.url);
            refs.fonts.forEach((url) => add(url, 'fonts'));
            refs.images.forEach((url) => add(url, 'images'));
            refs.icons.forEach((url) => add(url, 'icons'));
          } catch (error) {
            if (error?.name === 'AbortError' && controller.signal.aborted) throw error;
          }
        }));
        current = { ...page, parsed };
        resources = [...map.values()];
        families = [...fontNames];
        renderResult();
        setStatus(
          status,
          `${resources.length} fichier${resources.length > 1 ? 's' : ''} repéré${resources.length > 1 ? 's' : ''} sur ${hostOf(page.finalUrl)}.`,
          'success',
        );
      } catch (error) {
        if (error?.name === 'AbortError' && controller.signal.aborted) return;
        setStatus(status, error?.message || 'Impossible d’analyser cette page.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    return () => controller.abort();
  },
};

/* ==========================================================================
   3. Cloneur de page HTML
   ========================================================================== */

const pageCloner = {
  id: 'cloneur-page-html',
  title: 'Cloneur de page HTML',
  category: CATEGORY,
  icon: 'FolderArchive',
  accent: 'red',
  description: 'Créez une copie locale d’une page Web avec son HTML, ses styles et ses images, puis téléchargez le tout en ZIP.',
  keywords: [
    'clone', 'cloner', 'copie', 'page web', 'html', 'zip', 'archive', 'site',
    'hors ligne', 'télécharger', 'sauvegarde', 'miroir',
  ],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-cl="form">
          <div class="field">
            <label for="cl-url">Adresse de la page</label>
            <div class="site-fetch__row">
              <input class="input" id="cl-url" data-cl="url" type="url" inputmode="url" placeholder="https://exemple.fr/page" autocomplete="url" spellcheck="false" />
            </div>
          </div>
          <label class="check site-consent">
            <input type="checkbox" data-cl="right" />
            <span class="check__box">${icon('Check')}</span>
            <span class="check__label">Je confirme que je peux copier cette page : contenu libre, site personnel ou autorisation du titulaire.</span>
          </label>
          <button class="btn btn--ink btn--block" type="submit" data-cl="go" disabled>${icon('FolderArchive')}<span>Cloner la page</span></button>
          <p class="hint">La copie contient le HTML, les feuilles de style, les images, les polices et les scripts accessibles. Les pages protégées ou trop lourdes sont limitées.</p>
        </form>
        <p class="site-status" data-cl="status" role="status" aria-live="polite"></p>
        <div data-cl="result" hidden></div>
        <div class="note">${icon('Info')}<p>Cet outil ne contourne aucune protection. Il respecte les droits d’auteur et les conditions d’utilisation des sites. Une page derrière une connexion ou un paywall ne sera pas copiée.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-cl="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const consent = q('right');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let current = null;

    consent.addEventListener('change', () => {
      go.disabled = !consent.checked;
    });

    function renderClone() {
      const { page, assets, failed, totalBytes } = current;
      const failedRows = failed.length
        ? `<details class="site-failed"><summary>${failed.length} fichier${failed.length > 1 ? 's' : ''} non récupéré${failed.length > 1 ? 's' : ''}</summary><ul>${failed.map((item) => `<li><span>${escapeHtml(item.label)}</span><code>${escapeHtml(item.url)}</code><em>${escapeHtml(failureReason(item.status))}</em></li>`).join('')}</ul></details>`
        : '';
      const fileRows = assets.length
        ? `<details class="site-files"><summary>Voir les ${assets.length} fichiers copiés</summary><ul>${assets.map((item) => `<li><span>${escapeHtml(item.name)}</span><em>${formatFileSize(item.bytes.byteLength)}</em></li>`).join('')}</ul></details>`
        : '';
      result.innerHTML = `
        <div class="site-summary">
          <div><span>Page</span><strong>${escapeHtml(page.finalUrl)}</strong></div>
          <div><span>Fichiers</span><strong>${assets.length}</strong></div>
          <div><span>Taille</span><strong>${formatFileSize(totalBytes)}</strong></div>
          <div><span>Échecs</span><strong>${failed.length}</strong></div>
        </div>
        <div class="site-actions">
          <button type="button" class="btn btn--ink btn--sm" data-cl-preview>${icon('Eye')}<span>Prévisualiser</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-cl-zip>${icon('Download')}<span>Télécharger le ZIP</span></button>
        </div>
        <div data-cl-preview-host hidden>
          <iframe class="site-preview" sandbox="" referrerpolicy="no-referrer" title="Aperçu de la copie"></iframe>
          <p class="hint">Aperçu local avec les fichiers récupérés. Les scripts sont désactivés.</p>
        </div>
        ${failedRows}
        ${fileRows}`;
      result.hidden = false;
    }

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-cl-preview]')) {
        const host = result.querySelector('[data-cl-preview-host]');
        if (!host) return;
        host.hidden = false;
        host.querySelector('iframe').srcdoc = current.previewHtml;
        return;
      }
      if (event.target.closest('[data-cl-zip]')) {
        downloadBlob('copie-page.zip', new Blob([current.zip], { type: 'application/zip' }));
        showToast('Archive ZIP téléchargée');
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const raw = urlInput.value.trim();
      if (!raw) {
        setStatus(status, 'Collez l’adresse d’une page Web.', 'error');
        urlInput.focus();
        return;
      }
      if (!consent.checked) {
        setStatus(status, 'Confirmez d’abord que vous pouvez copier cette page.', 'error');
        return;
      }
      go.disabled = true;
      result.hidden = true;
      result.innerHTML = '';
      setStatus(status, 'Récupération de la page…');
      try {
        const clone = await clonePage(raw, {
          signal: controller.signal,
          onProgress: ({ done, total, label }) => {
            setStatus(status, `Téléchargement des fichiers… ${done}/${total} · ${label}`);
          },
        });
        current = clone;
        renderClone();
        setStatus(
          status,
          `Copie prête : ${clone.assets.length} fichier${clone.assets.length > 1 ? 's' : ''}, ${formatFileSize(clone.totalBytes)}${clone.failed.length ? `, ${clone.failed.length} échec${clone.failed.length > 1 ? 's' : ''}` : ''}.`,
          'success',
        );
      } catch (error) {
        if (error?.name === 'AbortError' && controller.signal.aborted) return;
        setStatus(status, error?.message || 'Impossible de copier cette page.', 'error');
      } finally {
        go.disabled = !consent.checked;
      }
    });

    return () => controller.abort();
  },
};

export const sitesTools = [htmlSource, fileExtractor, pageCloner];
