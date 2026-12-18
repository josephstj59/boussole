/* ==========================================================================
   Boussole — Website ZIP Previewer.
   Construit une page d’aperçu isolée à partir d’une archive ZIP :
   - ressources locales (CSS, images, polices, scripts classiques) intégrées
     dans le document pour qu’il s’affiche dans une iframe srcdoc ;
   - les ressources externes restent des liens (chargées depuis Internet) ;
   - un petit script de liaison (injecté) permet la navigation entre pages
     locales et remonte les erreurs de chargement à la page Boussole.
   Le document d’aperçu est destiné à une iframe sandbox SANS allow-same-origin :
   les scripts importés ne peuvent pas accéder aux données de Boussole.
   ========================================================================== */

import { convertArchive } from './zip-html.js';
import { computeSiteRoot, LIMITS } from './web-project.js';

const TYPE_LABELS = {
  css: 'Feuille de style',
  image: 'Image',
  font: 'Police',
  script: 'Script',
  svg: 'SVG',
  media: 'Média',
  page: 'Page ou cadre',
  manifest: 'Manifeste PWA',
  other: 'Ressource',
  file: 'Fichier',
};

export const previewTypeLabel = (type) => TYPE_LABELS[type] || 'Ressource';

/** Construit une arborescence de dossiers/fichiers à partir des fichiers. */
export function buildFileTree(files) {
  const root = { name: '', path: '', type: 'folder', children: [] };
  const folderMap = new Map([['', root]]);
  const ensureFolder = (path) => {
    if (folderMap.has(path)) return folderMap.get(path);
    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const parent = ensureFolder(parentPath);
    const node = { name: path.split('/').pop(), path, type: 'folder', children: [] };
    parent.children.push(node);
    folderMap.set(path, node);
    return node;
  };
  for (const file of files) {
    const parent = ensureFolder(file.dir || '');
    parent.children.push({
      name: file.base || file.path.split('/').pop(),
      path: file.path,
      type: 'file',
      file,
    });
  }
  const sortNode = (node) => {
    node.children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, 'fr');
    });
    node.children.forEach((child) => {
      if (child.type === 'folder') sortNode(child);
    });
  };
  sortNode(root);
  return root;
}

/**
 * Résout un lien local vers une page HTML de l’archive. Gère les liens de
 * dossier (« sub/ » ou « / » → « sub/index.html », « index.html ») et les
 * chemins sans extension. Fonction autonome : elle est aussi injectée telle
 * quelle dans le script de l’aperçu sandbox.
 */
export function resolvePreviewPage(href, pagePath, pages, siteRoot) {
  if (!href) return null;
  const raw = String(href).split('#')[0].split('?')[0];
  if (!raw) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) || raw.indexOf('//') === 0) return null;
  const normalizePath = (path) => {
    const parts = [];
    String(path || '').replace(/\\/g, '/').split('/').forEach((seg) => {
      if (!seg || seg === '.') return;
      if (seg === '..') {
        if (parts.length) parts.pop();
        return;
      }
      parts.push(seg);
    });
    return parts.join('/');
  };
  const tryDecode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch (error) {
      return value;
    }
  };
  const pageDir = String(pagePath || '').split('/').slice(0, -1).join('/');
  const candidates = [];
  if (raw.charAt(0) === '/') {
    const rel = raw.replace(/^\/+/, '');
    if (siteRoot) candidates.push(normalizePath(siteRoot + '/' + rel));
    candidates.push(normalizePath(rel));
  } else {
    candidates.push(normalizePath((pageDir ? pageDir + '/' : '') + raw));
  }
  const names = [];
  candidates.forEach((base) => {
    names.push(base);
    if (!/\.(?:html?|xhtml)$/i.test(base)) {
      names.push(normalizePath((base ? base + '/' : '') + 'index.html'));
      names.push(base + '.html');
      names.push(base + '.htm');
    }
  });
  for (let i = 0; i < names.length; i += 1) {
    const candidate = names[i];
    const decoded = tryDecode(candidate);
    for (let j = 0; j < pages.length; j += 1) {
      const page = pages[j];
      if (page === candidate || page === decoded || page.toLowerCase() === decoded.toLowerCase()) return page;
    }
  }
  return null;
}

/** Script injecté dans l’aperçu : navigation entre pages locales, erreurs,
    formulaires. Il s’exécute dans l’iframe sandbox (origine opaque). */
function buildBootstrapScript(info) {
  const safeInfo = JSON.stringify(info).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script data-boussole-preview="1">(function(){
  var INFO = ${safeInfo};
  var sent = 0;
  function send(type, data) {
    try {
      if (sent > 60) return;
      sent += 1;
      parent.postMessage({ __boussolePreview: true, type: type, data: data || {}, page: INFO.page }, '*');
    } catch (e) {}
  }
  window.addEventListener('error', function (event) {
    var t = event && event.target;
    if (t && t !== window && t.tagName) {
      var url = t.currentSrc || t.src || t.href || '';
      if (url && url.indexOf('data:') !== 0) {
        send('error', { kind: 'resource', tag: String(t.tagName).toLowerCase(), url: String(url).slice(0, 300) });
      }
    } else if (event && event.message) {
      send('error', { kind: 'script', message: String(event.message).slice(0, 300), line: event.lineno || 0 });
    }
  }, true);
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    var msg = reason && (reason.message || reason);
    if (msg) send('error', { kind: 'promise', message: String(msg).slice(0, 300) });
  });
  var resolvePage = ${resolvePreviewPage.toString()};
  document.addEventListener('click', function (event) {
    var el = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!el || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (el.hasAttribute('download')) return;
    var href = el.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || /^javascript:/i.test(href)) return;
    var target = el.getAttribute('target');
    if (target && target !== '_self') return;
    var page = resolvePage(href, INFO.page, INFO.pages, INFO.siteRoot);
    if (page) {
      event.preventDefault();
      send('navigate', { path: page });
      return;
    }
    var raw = href.split('#')[0].split('?')[0];
    if (raw && raw.charAt(0) !== '#' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) && raw.indexOf('//') !== 0) {
      event.preventDefault();
      send('missing', { href: String(href).slice(0, 200) });
    }
  }, true);
  document.addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.target;
    var action = form && form.getAttribute ? (form.getAttribute('action') || '') : '';
    send('form', { action: String(action).slice(0, 200) });
  }, true);
  document.addEventListener('DOMContentLoaded', function () { send('ready', { title: document.title || '' }); });
  window.addEventListener('load', function () { send('loaded', { title: document.title || '' }); });
})();<\/script>`;
}

/**
 * Construit la page d’aperçu d’un fichier HTML de l’archive.
 * @returns {Promise<{html:string, pagePath:string, pages:string[], siteRoot:string, errors:Array, warnings:Array, report:object, stats:object}>}
 */
export async function buildPreviewPage({ archive, pagePath = '', onProgress = null } = {}) {
  if (!archive || !archive.entries) throw new Error('Archive manquante.');
  const result = await convertArchive({
    archive,
    mainPath: pagePath,
    options: {
      images: true,
      fonts: true,
      scripts: true,
      compress: false,
      minifyHtml: false,
      preview: true,
      forPreview: true,
    },
    onProgress,
  });

  const pages = archive.files.filter((file) => file.kind === 'html').map((file) => file.path);
  const siteRoot = computeSiteRoot(archive, result.mainPath);
  const bootstrap = buildBootstrapScript({ page: result.mainPath, pages, siteRoot });

  let html = result.html;
  const headMatch = /<head[^>]*>/i.exec(html);
  if (headMatch) {
    const at = headMatch.index + headMatch[0].length;
    html = `${html.slice(0, at)}${bootstrap}${html.slice(at)}`;
  } else {
    html = `${bootstrap}${html}`;
  }

  const errors = [
    ...result.report.missing.map((item) => ({
      kind: 'missing',
      label: `Fichier manquant : ${item.ref}`,
      detail: item.where ? `référencé dans ${item.where}` : '',
    })),
    ...result.report.skipped.map((item) => ({
      kind: 'skipped',
      label: `Ressource non chargée : ${item.ref}`,
      detail: item.reason,
    })),
  ];
  const warnings = [
    ...result.report.external.map((item) => ({
      kind: 'external',
      label: `Dépendance externe : ${item.ref}`,
      detail: `${previewTypeLabel(item.type)}${item.where ? ` · ${item.where}` : ''}`,
    })),
    ...result.report.server.map((item) => ({
      kind: 'server',
      label: item.detail,
      detail: 'Nécessite un serveur ou une API distante.',
    })),
    ...result.report.notes.map((note) => ({ kind: 'note', label: note, detail: '' })),
  ];

  return {
    html,
    pagePath: result.mainPath,
    pages,
    siteRoot,
    errors,
    warnings,
    report: result.report,
    stats: result.stats,
    verdict: result.verdict,
    bytes: new TextEncoder().encode(html).length,
  };
}

export { LIMITS };
