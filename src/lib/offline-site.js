/* ==========================================================================
   Boussole — HTML to Offline Website.
   Transforme un fichier HTML ou un projet ZIP en version hors connexion :
   - mode « single » : un seul fichier HTML autonome (CSS, images, polices,
     scripts compatibles intégrés) ;
   - mode « project » : projet complet (fichiers locaux + ressources externes
     téléchargées quand c’est possible, chemins réécrits, README, ZIP) ;
   - mode « local » : ressources locales uniquement, aucun téléchargement.
   Les ressources externes passent par le relais /api/fetch de Boussole
   (aucune clé, aucun compte) avec des limites strictes. Un rapport détaille
   ce qui reste externe, les API distantes et ce qui nécessite un serveur.
   ========================================================================== */

import {
  LIMITS,
  utf8,
  baseOf,
  dirOf,
  extOf,
  classifyRef,
  isHttpExternal,
  stripQueryHash,
  resolveEntry,
  computeSiteRoot,
  detectMainCandidates,
  decodeText,
  detectHtmlCharset,
  detectCssCharset,
  parseSrcset,
  formatSrcset,
  scriptKind,
  looksLikeModule,
  archiveFromEntries,
  makeFileEntry,
  createZip,
  normalizeAbsoluteUrl,
  shortHash,
  urlLookupKeys,
  FONT_EXTENSIONS,
  truncateText,
} from './web-project.js';
import { convertArchive, extractModuleSpecifiers } from './zip-html.js';

export const DOWNLOAD_LIMITS = {
  maxFiles: 60,
  maxTotalBytes: 25 * 1024 * 1024,
  maxPerResource: 4 * 1024 * 1024,
  maxCssDepth: 3,
  concurrency: 3,
  timeoutMs: 20000,
};

const CSS_REF_RE =
  /(@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|"([^"]*)"|'([^']*)')(\s*[^;]*);)|(url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\))/gi;

const FOLDER_BY_CATEGORY = { css: 'css', js: 'js', image: 'images', font: 'fonts', other: 'other' };

const MODE_LABELS = {
  single: 'HTML unique',
  project: 'Projet complet',
  local: 'Ressources locales uniquement',
};

/* ------------------------------ Petits outils ---------------------------- */

export function sanitizeHtmlFilename(name, fallback = 'index.html') {
  const base = baseOf(String(name || '')).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '');
  if (!base) return fallback;
  return /\.html?$/i.test(base) ? base : `${base}.html`;
}

export function relativePath(fromDir, toPath) {
  const from = fromDir ? String(fromDir).split('/').filter(Boolean) : [];
  const to = String(toPath).split('/').filter(Boolean);
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i += 1;
  const up = from.length - i;
  const parts = [...Array(up).fill('..'), ...to.slice(i)];
  return parts.join('/') || './';
}

export function slugFromUrl(url) {
  try {
    const parsed = new URL(url);
    const base = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
    const clean = base
      .replace(/\.[^.]+$/, '')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return clean || parsed.hostname.replace(/[^a-z0-9.-]+/gi, '-').slice(0, 30) || 'fichier';
  } catch {
    return 'fichier';
  }
}

export function categoryFromHint(url, hintType, contentType) {
  const ct = String(contentType || '').toLowerCase();
  const ext = extOf(stripQueryHash(url));
  if (ct.includes('text/css') || ext === 'css') return 'css';
  if (ct.includes('javascript') || ct.includes('ecmascript') || ['js', 'mjs', 'cjs'].includes(ext)) return 'js';
  if (ct.startsWith('font/') || /font|woff|ttf|otf/.test(ct) || FONT_EXTENSIONS.has(ext)) return 'font';
  if (ct.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico', 'cur'].includes(ext)) return 'image';
  if (hintType === 'css') return 'css';
  if (hintType === 'script') return 'js';
  if (hintType === 'font') return 'font';
  if (hintType === 'image') return 'image';
  return 'other';
}

export function extensionFor(category, url, contentType) {
  const ext = extOf(stripQueryHash(url));
  if (ext && /^[a-z0-9]{1,5}$/.test(ext)) return ext;
  const ct = String(contentType || '').toLowerCase();
  const map = [
    ['text/css', 'css'],
    ['text/javascript', 'js'],
    ['application/javascript', 'js'],
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/gif', 'gif'],
    ['image/webp', 'webp'],
    ['image/svg+xml', 'svg'],
    ['image/avif', 'avif'],
    ['image/x-icon', 'ico'],
    ['font/woff2', 'woff2'],
    ['font/woff', 'woff'],
    ['font/ttf', 'ttf'],
    ['font/otf', 'otf'],
  ];
  for (const [key, value] of map) if (ct.includes(key)) return value;
  if (category === 'css') return 'css';
  if (category === 'js') return 'js';
  return 'bin';
}

function charsetFromContentType(contentType) {
  const m = /charset=([^;]+)/i.exec(String(contentType || ''));
  return m ? m[1].trim().replace(/["']/g, '') : '';
}

/** Réécrit les url() et @import d’une feuille de style via resolveRef(ref).
    resolveRef renvoie le nouveau chemin, ou null pour laisser tel quel. */
export function rewriteCssRefs(css, resolveRef) {
  return String(css ?? '').replace(
    CSS_REF_RE,
    (match, importWhole, i1, i2, i3, i4, i5, media, urlWhole, u1, u2, u3) => {
      if (importWhole) {
        const ref = String(i1 ?? i2 ?? i3 ?? i4 ?? i5 ?? '').trim();
        if (!ref) return match;
        const replacement = resolveRef(ref);
        return replacement ? `@import url("${replacement}")${media || ''};` : match;
      }
      const ref = String(u1 ?? u2 ?? u3 ?? '').trim();
      if (!ref) return match;
      const replacement = resolveRef(ref);
      return replacement ? `url("${replacement}")` : match;
    },
  );
}

function ensureUtf8Meta(doc) {
  const head = doc.head || doc.documentElement;
  if (!head) return;
  doc.querySelectorAll('meta[charset]').forEach((meta) => meta.remove());
  doc.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    if ((meta.getAttribute('http-equiv') || '').toLowerCase() === 'content-type') {
      meta.setAttribute('content', 'text/html; charset=utf-8');
    }
  });
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  head.insertBefore(meta, head.firstChild);
}

function lookupExternalMap(map, rawRef, absUrl) {
  for (const key of urlLookupKeys(rawRef)) {
    if (map.has(key)) return map.get(key);
  }
  if (absUrl) {
    for (const key of urlLookupKeys(absUrl)) {
      if (map.has(key)) return map.get(key);
    }
  }
  return '';
}

/* -------------------------- Collecte des constats ------------------------ */

function createFindings() {
  return {
    forms: [],
    serverNeeds: [],
    apis: [],
    localApis: [],
    externalModules: [],
    moduleNeeds: [],
    externalSkipped: [],
    missing: [],
    notes: [],
    serverProject: [],
    offline: [],
    remaining: [],
  };
}

function scanCodeFindings(code, source, findings, { isModule = false } = {}) {
  const src = String(code ?? '');
  const patterns = [
    [/\bfetch\s*\(/, 'api', 'Appels réseau fetch()', 'Remplacez les appels par des données statiques (JSON local) ou hébergez l’API sur un serveur (Cloudflare Workers, Vercel Functions…).'],
    [/\bXMLHttpRequest\b/, 'xhr', 'Requêtes AJAX (XMLHttpRequest)', 'Remplacez les appels par des données statiques (JSON local) ou hébergez l’API sur un serveur (Cloudflare Workers, Vercel Functions…).'],
    [/\baxios\s*[.(]/, 'api', 'Requêtes AJAX (axios)', 'Remplacez les appels par des données statiques (JSON local) ou hébergez l’API sur un serveur (Cloudflare Workers, Vercel Functions…).'],
    [/\$\.ajax\s*\(|\bjQuery\.ajax\s*\(/, 'xhr', 'Requêtes AJAX (jQuery)', 'Remplacez les appels par des données statiques (JSON local) ou hébergez l’API sur un serveur (Cloudflare Workers, Vercel Functions…).'],
    [/\bnew\s+WebSocket\s*\(/, 'ws', 'Connexion WebSocket', 'Nécessite un serveur temps réel : impossible dans un dossier statique hors connexion.'],
    [/\bnew\s+EventSource\s*\(/, 'sse', 'Flux temps réel (EventSource)', 'Nécessite un serveur : impossible dans un dossier statique hors connexion.'],
    [/\bnavigator\.serviceWorker\b/, 'sw', 'Service worker (PWA)', 'Un service worker exige HTTPS et un hébergement ; il n’est pas nécessaire pour ouvrir le site depuis un dossier local.'],
    [/\bimport\s*\(/, 'module', 'Import dynamique de module', 'Regroupez les modules avec un bundleur (Vite, esbuild) ou servez le dossier avec un serveur HTTP local.'],
  ];
  for (const [re, kind, label, solution] of patterns) {
    if (re.test(src)) findings.serverNeeds.push({ kind, label, source, solution });
  }

  for (const m of src.matchAll(/\bfetch\s*\(\s*(['"`])([^'"`]+)\1/g)) {
    const url = m[2];
    if (/^(?:https?:)?\/\//i.test(url)) findings.apis.push({ url, source });
    else if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) findings.localApis.push({ url, source });
  }
  for (const m of src.matchAll(/['"`]((?:https?:\/\/|\/)[^'"`\s]*(?:\/api\/|\/graphql|\/wp-json\/)[^'"`\s]*)['"`]/g)) {
    const url = m[1];
    if (/^https?:\/\//i.test(url)) findings.apis.push({ url, source });
    else findings.localApis.push({ url, source });
  }

  const specs = extractModuleSpecifiers(src);
  for (const spec of specs) {
    if (/^(?:https?:)?\/\//i.test(spec)) findings.externalModules.push({ url: spec, where: source });
    else if (!/^(?:data|blob):/i.test(spec)) findings.moduleNeeds.push({ ref: spec, where: source });
  }
  if (isModule && specs.length) {
    findings.serverNeeds.push({
      kind: 'module',
      label: 'Modules ES avec import',
      source,
      solution: 'Servez le dossier avec un serveur HTTP local (npx serve, python -m http.server) ou regroupez les modules avec un bundleur (Vite, esbuild).',
    });
  }
  if (/\b(?:stripe|paypal|checkout)\b/i.test(src)) {
    findings.offline.push('Paiement en ligne détecté : nécessite un service externe et une connexion.');
  }
}

function scanCssForExternal(cssText, baseUrl, { externalBase, depth, addRequest }) {
  const text = String(cssText ?? '');
  const resolve = (ref) => {
    const cls = classifyRef(ref);
    if (cls === 'ignore') return '';
    if (cls === 'external') {
      if (!isHttpExternal(ref)) return '';
      return normalizeAbsoluteUrl(ref, baseUrl || 'https://local.invalid/');
    }
    if (!externalBase) return '';
    try {
      return new URL(ref, baseUrl).href;
    } catch {
      return '';
    }
  };
  for (const m of text.matchAll(/@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|"([^"]*)"|'([^']*)')\s*([^;]*);/gi)) {
    const ref = String(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim();
    if (!ref) continue;
    const abs = resolve(ref);
    if (abs) addRequest(abs, 'css', depth + 1);
  }
  for (const m of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi)) {
    const ref = String(m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!ref) continue;
    const abs = resolve(ref);
    if (!abs) continue;
    const ext = extOf(stripQueryHash(abs));
    addRequest(abs, FONT_EXTENSIONS.has(ext) ? 'font' : 'image', depth);
  }
}

function externalUrlFromRef(ref) {
  const value = String(ref ?? '').trim();
  if (!value) return '';
  if (classifyRef(value) !== 'external' || !isHttpExternal(value)) return '';
  return normalizeAbsoluteUrl(value);
}

function scanHtmlForExternal(doc, { pagePath, addRequest, findings }) {
  const relTokens = (el) => (el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);

  doc.querySelectorAll('link[rel]').forEach((el) => {
    const rel = relTokens(el);
    const href = el.getAttribute('href') || '';
    if (!href) return;
    if (rel.includes('stylesheet')) {
      const abs = externalUrlFromRef(href);
      if (abs) addRequest(abs, 'css', 0);
    } else if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
      const abs = externalUrlFromRef(href);
      if (abs) addRequest(abs, 'image', 0);
    } else if (rel.includes('manifest')) {
      const abs = externalUrlFromRef(href);
      if (abs) findings.externalSkipped.push({ url: abs, type: 'manifest', where: pagePath, reason: 'manifeste PWA non téléchargé' });
    }
  });

  doc.querySelectorAll('script[src]').forEach((el) => {
    const src = el.getAttribute('src') || '';
    const abs = externalUrlFromRef(src);
    if (!abs) return;
    const kind = scriptKind(el.getAttribute('type') || '', src);
    if (kind === 'module') {
      findings.externalModules.push({ url: abs, where: pagePath });
      return;
    }
    addRequest(abs, 'script', 0);
  });

  const imageRefs = [];
  doc.querySelectorAll('img[src]').forEach((el) => imageRefs.push(el.getAttribute('src')));
  doc.querySelectorAll('input[type="image" i][src]').forEach((el) => imageRefs.push(el.getAttribute('src')));
  doc.querySelectorAll('video[poster]').forEach((el) => imageRefs.push(el.getAttribute('poster')));
  doc.querySelectorAll('link[rel][href]').forEach((el) => {
    const rel = relTokens(el);
    if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
      imageRefs.push(el.getAttribute('href'));
    }
  });
  doc.querySelectorAll('source[src]').forEach((el) => {
    if (el.parentElement?.localName === 'picture') imageRefs.push(el.getAttribute('src'));
  });
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    for (const part of parseSrcset(el.getAttribute('srcset') || '')) imageRefs.push(part.url);
  });
  for (const ref of imageRefs) {
    const abs = externalUrlFromRef(ref);
    if (abs) addRequest(abs, 'image', 0);
  }

  doc.querySelectorAll('video[src], audio[src], source[src], track[src], iframe[src], embed[src], object[data]').forEach((el) => {
    if (el.localName === 'source' && el.parentElement?.localName === 'picture') return;
    const attr = el.hasAttribute('src') ? 'src' : 'data';
    const value = el.getAttribute(attr) || '';
    const abs = externalUrlFromRef(value);
    if (abs) {
      findings.externalSkipped.push({
        url: abs,
        type: el.localName === 'iframe' ? 'page' : 'media',
        where: pagePath,
        reason: el.localName === 'iframe' ? 'cadre externe non téléchargé' : 'média externe non téléchargé (volume)',
      });
    }
  });

  doc.querySelectorAll('style').forEach((el) => {
    if (el.closest('svg')) return;
    scanCssForExternal(el.textContent || '', '', { externalBase: false, depth: 0, addRequest });
  });
  doc.querySelectorAll('[style]').forEach((el) => {
    scanCssForExternal(el.getAttribute('style') || '', '', { externalBase: false, depth: 0, addRequest });
  });

  doc.querySelectorAll('form').forEach((el) => {
    const action = (el.getAttribute('action') || '').trim();
    if (!action || action.startsWith('#') || /^javascript:/i.test(action)) return;
    findings.forms.push({ action, page: pagePath, hasPassword: Boolean(el.querySelector('input[type="password"]')) });
  });

  doc.querySelectorAll('script:not([src])').forEach((el) => {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const code = el.textContent || '';
    if (!code.trim()) return;
    scanCodeFindings(code, `${pagePath} (script inline)`, findings, { isModule: type === 'module' });
  });
}

function detectServerProject(entries, findings) {
  const files = Array.from(entries.values());
  const pkgFile = entries.get('package.json') || files.find((file) => file.base === 'package.json' && !file.dir);
  if (pkgFile) {
    try {
      const pkg = JSON.parse(decodeText(pkgFile.bytes));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const serverFrameworks = [
        'express', 'fastify', 'koa', '@hapi/hapi', '@nestjs/core', 'next', 'nuxt', '@remix-run/node',
        'restify', 'polka', 'micro', 'socket.io', 'ws', 'pg', 'mysql', 'mysql2', 'mongoose', 'prisma',
        '@prisma/client', 'sequelize', 'typeorm', 'sqlite3', 'better-sqlite3', 'bcrypt', 'jsonwebtoken',
        'passport', 'hono', 'elysia',
      ];
      const found = serverFrameworks.filter((name) => deps[name]);
      if (found.length) {
        findings.serverProject.push({
          file: pkgFile.path,
          detail: `Dépendances serveur dans package.json : ${found.join(', ')}.`,
        });
      }
    } catch {
      /* package.json illisible : ignoré */
    }
  }
  const php = files.filter((file) => file.ext === 'php');
  if (php.length) {
    findings.serverProject.push({ file: php[0].path, detail: `${php.length} fichier(s) PHP détecté(s) : un interpréteur PHP est nécessaire.` });
  }
  if (entries.has('composer.json')) findings.serverProject.push({ file: 'composer.json', detail: 'Projet PHP (composer.json) : nécessite PHP côté serveur.' });
  if (entries.has('requirements.txt') || entries.has('manage.py') || entries.has('app.py') || entries.has('wsgi.py')) {
    findings.serverProject.push({ file: 'requirements.txt', detail: 'Projet Python détecté : nécessite un serveur Python (Flask, Django…).' });
  }
  if (entries.has('Dockerfile') || entries.has('docker-compose.yml')) {
    findings.serverProject.push({ file: 'Dockerfile', detail: 'Configuration Docker détectée : le projet est prévu pour tourner sur un serveur.' });
  }
  const serverFiles = files.filter((file) => /^(?:server|backend|api)\.(?:js|ts|mjs|cjs|py|rb|go)$/i.test(file.base));
  if (serverFiles.length) {
    findings.serverProject.push({
      file: serverFiles[0].path,
      detail: `Fichier(s) serveur détecté(s) : ${serverFiles.slice(0, 3).map((file) => file.path).join(', ')}.`,
    });
  }
}

/* ------------------------------- Téléchargement -------------------------- */

async function fetchExternal(url) {
  const endpoint = new URL('/api/fetch', window.location.origin);
  endpoint.searchParams.set('url', url);
  let relayAvailable = true;
  try {
    const response = await fetch(endpoint.toString(), { headers: { accept: 'application/json' } });
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      relayAvailable = false;
    } else if (!response.ok) {
      let message = `HTTP ${response.status}`;
      try {
        const data = await response.json();
        if (data?.error) message = data.error;
      } catch {
        /* réponse non JSON */
      }
      return { ok: false, error: message };
    } else {
      const status = Number(response.headers.get('x-boussole-status') || 0);
      const finalUrl = response.headers.get('x-boussole-url') || url;
      const contentType = response.headers.get('x-boussole-type') || 'application/octet-stream';
      const truncated = response.headers.get('x-boussole-truncated') === '1';
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (status >= 400) return { ok: false, error: `HTTP ${status}`, finalUrl };
      if (truncated || bytes.length > DOWNLOAD_LIMITS.maxPerResource) {
        return { ok: false, error: 'fichier trop volumineux (limite 4 Mo)', finalUrl };
      }
      return { ok: true, bytes, contentType, finalUrl };
    }
  } catch {
    relayAvailable = false;
  }

  if (!relayAvailable) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_LIMITS.timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, mode: 'cors', credentials: 'omit' });
      if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > DOWNLOAD_LIMITS.maxPerResource) {
        return { ok: false, error: 'fichier trop volumineux (limite 4 Mo)' };
      }
      return {
        ok: true,
        bytes: new Uint8Array(buffer),
        contentType: response.headers.get('content-type') || 'application/octet-stream',
        finalUrl: response.url || url,
      };
    } catch (error) {
      return { ok: false, error: error?.name === 'AbortError' ? 'délai dépassé' : 'accès refusé (CORS ou réseau)' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: 'relais indisponible' };
}

/* --------------------------------- Rapport ------------------------------- */

function buildOfflineReport({ mode, findings, downloaded, failed, requested, entries, downloadedBytes, converterReport = null }) {
  const localCounts = { html: 0, css: 0, js: 0, image: 0, font: 0, other: 0 };
  const downloadedPaths = new Set(downloaded.map((item) => item.path));
  for (const file of entries.values()) {
    if (downloadedPaths.has(file.path) || file.path === 'README.md') continue;
    if (file.kind === 'html') localCounts.html += 1;
    else if (file.kind === 'css') localCounts.css += 1;
    else if (file.kind === 'js') localCounts.js += 1;
    else if (file.kind === 'image') localCounts.image += 1;
    else if (file.kind === 'font') localCounts.font += 1;
    else localCounts.other += 1;
  }
  const downloadedCounts = { css: 0, js: 0, image: 0, font: 0, other: 0 };
  for (const item of downloaded) downloadedCounts[item.category] = (downloadedCounts[item.category] || 0) + 1;

  // Ressources externes encore nécessaires
  const remainingMap = new Map();
  const addRemaining = (url, type, where, reason) => {
    const key = String(url || '').trim();
    if (!key) return;
    if (remainingMap.has(key)) {
      const existing = remainingMap.get(key);
      if (!existing.reason && reason) existing.reason = reason;
      return;
    }
    remainingMap.set(key, { url: key, type: type || 'other', where: where || '', reason: reason || 'non téléchargé' });
  };
  for (const item of failed) addRemaining(item.url, item.type, '', item.reason || 'téléchargement impossible');
  for (const item of findings.remaining) addRemaining(item.url, item.type, item.where, item.reason);
  for (const item of findings.externalSkipped) addRemaining(item.url, item.type, item.where, item.reason);
  for (const item of findings.externalModules) addRemaining(item.url, 'script', item.where, 'module ES externe non téléchargé (nécessite un bundler)');
  if (mode === 'local') {
    for (const item of requested) addRemaining(item.url, item.type, '', 'non téléchargé (mode ressources locales uniquement)');
  }
  if (converterReport) {
    for (const item of converterReport.external) addRemaining(item.ref, item.type, item.where, 'ressource externe non intégrée');
  }
  const remainingExternal = Array.from(remainingMap.values());

  // Fichiers manquants
  const missingMap = new Map();
  const addMissing = (ref, where) => {
    const key = `${ref}|${where || ''}`;
    if (!missingMap.has(key)) missingMap.set(key, { ref, where: where || '' });
  };
  for (const item of findings.missing) addMissing(item.ref, item.where);
  if (converterReport) for (const item of converterReport.missing) addMissing(item.ref, item.where);
  const missing = Array.from(missingMap.values());

  // API distantes
  const apiMap = new Map();
  for (const item of findings.apis) {
    const key = item.url;
    if (!apiMap.has(key)) apiMap.set(key, { url: item.url, source: item.source });
  }
  const apis = Array.from(apiMap.values());

  // Serveur / solutions
  const serverMap = new Map();
  const addServer = (kind, label, detail, solution) => {
    const key = `${kind}|${label}`;
    if (!serverMap.has(key)) serverMap.set(key, { kind, label, detail: detail || '', solution: solution || '' });
  };
  for (const item of findings.serverNeeds) addServer(item.kind, item.label, `détecté dans ${item.source}`, item.solution);
  for (const form of findings.forms) {
    addServer(
      'form',
      `Formulaire (action « ${truncateText(form.action, 60)} »)`,
      `dans ${form.page}`,
      'Utilisez un service de formulaires (Netlify Forms, Formspree) ou une fonction serveur (Cloudflare Workers, Vercel Functions).',
    );
    if (form.hasPassword) {
      addServer(
        'auth',
        'Authentification / comptes utilisateurs',
        `formulaire de connexion dans ${form.page}`,
        'L’authentification nécessite un serveur ou un service (Firebase Auth, Supabase Auth, Auth0…).',
      );
    }
  }
  const localApiSeen = new Set();
  for (const item of findings.localApis) {
    if (localApiSeen.has(item.url)) continue;
    localApiSeen.add(item.url);
    addServer(
      'api-local',
      `API locale « ${truncateText(item.url, 60)} »`,
      `appelée dans ${item.source}`,
      'Ces routes /api/… doivent être servies par un serveur. Hébergez-les sur Cloudflare Workers, Vercel Functions ou Netlify Functions, ou remplacez-les par des fichiers JSON statiques.',
    );
  }
  const moduleSeen = new Set();
  for (const item of findings.moduleNeeds) {
    if (moduleSeen.has(item.ref)) continue;
    moduleSeen.add(item.ref);
    addServer(
      'module',
      `Module ES « ${truncateText(item.ref, 50)} »`,
      `importé dans ${item.where}`,
      'Servez le dossier avec un serveur HTTP local (npx serve, python -m http.server) ou regroupez les modules avec un bundleur (Vite, esbuild).',
    );
  }
  for (const item of findings.serverProject) {
    addServer(
      'backend',
      'Projet serveur détecté',
      `${item.file} : ${item.detail}`,
      'Un dossier statique ne suffit pas pour un backend. Hébergez le projet sur une plateforme avec serveur (Cloudflare Workers/Pages Functions, Vercel, Render, Railway) ou exportez une version statique.',
    );
  }
  if (converterReport) {
    const seenKinds = new Set(Array.from(serverMap.values()).map((item) => item.kind));
    for (const item of converterReport.server) {
      if (seenKinds.has(item.kind)) continue;
      seenKinds.add(item.kind);
      addServer(item.kind, item.detail, item.source ? `dans ${item.source}` : '', 'Fonction serveur ou API : hébergez-la côté serveur ou remplacez-la par des données statiques.');
    }
  }
  const serverNeeds = Array.from(serverMap.values());

  // Fonctionnalités impossibles hors ligne
  const offlineImpossible = [];
  const addOffline = (text) => {
    if (text && !offlineImpossible.includes(text)) offlineImpossible.push(text);
  };
  for (const text of findings.offline) addOffline(text);
  if (apis.length) addOffline(`Les appels aux API distantes (${apis.length}) ne fonctionneront pas hors connexion.`);
  if (localApiSeen.size) addOffline(`Les routes API locales (${localApiSeen.size}) nécessitent un serveur.`);
  if (findings.forms.some((form) => form.hasPassword)) addOffline('L’authentification et les comptes utilisateurs nécessitent un serveur.');
  if (findings.serverProject.length) addOffline('Le backend détecté ne peut pas fonctionner dans un simple dossier statique.');
  if (moduleSeen.size || findings.externalModules.length) addOffline('Les modules ES nécessitent un serveur HTTP ou un bundler.');
  if (findings.serverNeeds.some((item) => ['ws', 'sse'].includes(item.kind))) addOffline('Les connexions temps réel (WebSocket, EventSource) nécessitent un serveur.');

  // Ressources non intégrées (mode HTML unique)
  const notIntegrated = converterReport
    ? converterReport.skipped.map((item) => ({ ref: item.ref, type: item.type, reason: item.reason, where: item.where }))
    : [];

  // Remarques
  const notes = [];
  const addNote = (text) => {
    if (text && !notes.includes(text)) notes.push(text);
  };
  for (const note of findings.notes) addNote(note);
  if (converterReport) for (const note of converterReport.notes) addNote(note);
  if (mode === 'local') addNote('Mode ressources locales : aucune ressource externe n’a été téléchargée.');
  if (mode === 'single') addNote('Mode HTML unique : seule la page principale est intégrée ; les autres pages locales ne sont pas incluses.');
  if (converterReport?.stats?.removedPreloads) addNote(`${converterReport.stats.removedPreloads} lien(s) de préchargement local retiré(s).`);

  // Verdict
  const hardKinds = new Set(['backend', 'auth', 'api-local', 'form', 'api', 'xhr', 'ws', 'sse']);
  const hardServer = serverNeeds.some((item) => hardKinds.has(item.kind));
  const softServer = serverNeeds.some((item) => !hardKinds.has(item.kind));
  const remainingCount = remainingExternal.length;
  let verdict;
  if (hardServer) {
    verdict = {
      status: 'server',
      label: 'Serveur nécessaire',
      text: 'Ce projet ne peut pas fonctionner entièrement hors connexion : certaines fonctions nécessitent un serveur ou une API. Consultez les solutions proposées.',
    };
  } else if (remainingCount || apis.length || softServer || notIntegrated.length) {
    const total = remainingCount + apis.length + (softServer ? 1 : 0) + notIntegrated.length;
    verdict = {
      status: 'partial',
      label: 'Hors connexion partiel',
      text: `Le site s’ouvre hors connexion pour le contenu local, mais ${total} élément${total > 1 ? 's' : ''} reste${total > 1 ? 'nt' : ''} externe${total > 1 ? 's' : ''} ou nécessite${total > 1 ? 'nt' : ''} un serveur.`,
    };
  } else {
    verdict = {
      status: 'ready',
      label: 'Prêt hors connexion',
      text: 'Toutes les ressources détectées sont locales ou téléchargées ; aucune dépendance externe ni fonction serveur détectée.',
    };
  }

  return {
    mode,
    verdict,
    integrated: {
      local: localCounts,
      downloaded: downloadedCounts,
      downloadedFiles: downloaded.map((item) => ({ url: item.url, path: item.path, category: item.category, size: item.size })),
      downloadedBytes,
    },
    remainingExternal,
    apis,
    serverNeeds,
    offlineImpossible,
    missing,
    notIntegrated,
    notes,
    counts: {
      remaining: remainingExternal.length,
      apis: apis.length,
      server: serverNeeds.length,
      missing: missing.length,
      offline: offlineImpossible.length,
      notIntegrated: notIntegrated.length,
    },
  };
}

/* --------------------------------- README -------------------------------- */

export function buildOfflineReadme({ mode = 'project', sourceName = '', mainPath = 'index.html', report, files = [], downloaded = [] } = {}) {
  const lines = [];
  lines.push('# Site Web hors connexion', '');
  lines.push(`- Source : \`${sourceName || 'projet'}\``);
  lines.push(`- Mode : ${MODE_LABELS[mode] || mode}`);
  lines.push(`- Page principale : \`${mainPath}\``);
  lines.push(`- Date de génération : ${new Date().toLocaleDateString('fr-FR')}`, '');
  lines.push('## Utilisation', '');
  lines.push('1. Décompressez l’archive ZIP dans un dossier.');
  lines.push(`2. Ouvrez \`${mode === 'single' ? 'index.html' : mainPath}\` dans un navigateur : le site s’affiche sans connexion pour les ressources locales.`);
  if (report?.serverNeeds?.some((item) => ['module', 'api-local'].includes(item.kind))) {
    lines.push('3. Certaines fonctions utilisent des modules ES ou des appels réseau : lancez un petit serveur local dans le dossier (`npx serve .` ou `python -m http.server 8000`) puis ouvrez `http://localhost:8000/`.');
  }
  lines.push('', '## Contenu', '');
  const shown = files.slice(0, 200);
  for (const file of shown) lines.push(`- \`${file.path}\`${file.downloaded ? ' (téléchargé)' : ''}`);
  if (files.length > shown.length) lines.push(`- … et ${files.length - shown.length} autre(s) fichier(s).`);
  lines.push('');

  if (downloaded.length) {
    lines.push('## Ressources téléchargées', '');
    for (const item of downloaded.slice(0, 100)) lines.push(`- \`${item.path}\` ← ${item.url}`);
    if (downloaded.length > 100) lines.push(`- … et ${downloaded.length - 100} autre(s).`);
    lines.push('');
  }

  if (report?.remainingExternal?.length) {
    lines.push('## Ressources externes encore nécessaires', '');
    for (const item of report.remainingExternal.slice(0, 100)) lines.push(`- ${item.url}${item.reason ? ` — ${item.reason}` : ''}`);
    if (report.remainingExternal.length > 100) lines.push(`- … et ${report.remainingExternal.length - 100} autre(s).`);
    lines.push('');
  }

  if (report?.apis?.length) {
    lines.push('## API distantes utilisées', '');
    for (const item of report.apis) lines.push(`- ${item.url} (${item.source})`);
    lines.push('');
  }

  if (report?.serverNeeds?.length) {
    lines.push('## Fonctions nécessitant un serveur et solutions', '');
    for (const item of report.serverNeeds) {
      lines.push(`- **${item.label}**${item.detail ? ` — ${item.detail}` : ''}`);
      if (item.solution) lines.push(`  - Solution : ${item.solution}`);
    }
    lines.push('');
  }

  if (report?.offlineImpossible?.length) {
    lines.push('## Fonctionnalités impossibles à rendre hors ligne', '');
    for (const text of report.offlineImpossible) lines.push(`- ${text}`);
    lines.push('');
  }

  if (report?.missing?.length) {
    lines.push('## Fichiers manquants', '');
    for (const item of report.missing.slice(0, 60)) lines.push(`- ${item.ref}${item.where ? ` (${item.where})` : ''}`);
    lines.push('');
  }

  if (report?.notIntegrated?.length) {
    lines.push('## Ressources non intégrées', '');
    for (const item of report.notIntegrated.slice(0, 60)) lines.push(`- ${item.ref} — ${item.reason}`);
    lines.push('');
  }

  if (report?.notes?.length) {
    lines.push('## Remarques', '');
    for (const note of report.notes) lines.push(`- ${note}`);
    lines.push('');
  }

  lines.push('## Limites', '');
  lines.push('- Les fonctionnalités qui dépendent d’un serveur (comptes, base de données, paiement, API privées, routes serveur) ne fonctionnent pas dans un dossier statique, même hors connexion.');
  lines.push('- Les ressources externes non téléchargées (accès refusé, CORS, trop volumineuses ou hors limites) restent des liens et nécessitent Internet.');
  lines.push('- Les modules ES et les appels `fetch` vers des fichiers locaux nécessitent un serveur HTTP local ou un bundleur.');
  lines.push('');
  return lines.join('\n');
}

/* ------------------------------- Conversion ------------------------------ */

/**
 * Construit la version hors connexion d’un site (HTML seul ou projet ZIP).
 * @param {object} params
 * @param {{type:'zip', archive:object, name?:string}|{type:'html', htmlText:string, filename?:string}} params.source
 * @param {{mode?:'single'|'project'|'local', compress?:boolean}} [params.options]
 * @param {(percent:number, label:string)=>void} [params.onProgress]
 */
export async function buildOfflineSite({ source, options = {}, onProgress = null } = {}) {
  if (!source) throw new Error('Importez un fichier HTML ou une archive ZIP.');
  const mode = ['single', 'project', 'local'].includes(options.mode) ? options.mode : 'project';
  const compress = Boolean(options.compress);
  const progress = (percent, label) => {
    if (typeof onProgress === 'function') onProgress(percent, label);
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  progress(4, 'Préparation du projet…');
  await tick();

  // 1. Archive virtuelle de travail
  const entries = new Map();
  let sourceName = '';
  let mainPath = '';
  let zipSize = 0;
  if (source.type === 'zip') {
    for (const [path, file] of source.archive.entries) entries.set(path, { ...file });
    zipSize = source.archive.zipSize || 0;
    sourceName = source.name || source.archive.sourceName || 'archive.zip';
    mainPath = detectMainCandidates(Array.from(entries.values()))[0] || '';
  } else {
    const name = sanitizeHtmlFilename(source.filename || 'index.html');
    entries.set(name, makeFileEntry(name, utf8(source.htmlText || '')));
    mainPath = name;
    sourceName = source.filename || name;
  }
  if (!mainPath) throw new Error('Aucun fichier HTML trouvé dans ce projet.');
  let archive = archiveFromEntries(entries, { zipSize, sourceName });
  const siteRoot = computeSiteRoot(archive, mainPath);

  const findings = createFindings();
  const externalMap = new Map();
  const downloaded = [];
  const failed = [];
  const requested = [];
  const requestQueue = [];
  const requestedSet = new Set();
  const addRequest = (url, type, depth = 0) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const clean = url.split('#')[0];
    if (requestedSet.has(clean)) return;
    if (depth > DOWNLOAD_LIMITS.maxCssDepth) return;
    requestedSet.add(clean);
    const item = { url: clean, type, depth };
    requested.push(item);
    requestQueue.push(item);
  };

  // 2. Analyse des pages HTML, CSS et JS locales
  progress(10, 'Analyse des ressources utilisées…');
  await tick();
  const htmlPaths = archive.files.filter((file) => file.kind === 'html').map((file) => file.path);
  for (const htmlPath of htmlPaths) {
    const file = entries.get(htmlPath);
    const text = decodeText(file.bytes, detectHtmlCharset(file.bytes));
    const doc = new DOMParser().parseFromString(text, 'text/html');
    scanHtmlForExternal(doc, { pagePath: htmlPath, addRequest, findings });
  }
  for (const file of archive.files.filter((item) => item.kind === 'css')) {
    const css = decodeText(file.bytes, detectCssCharset(file.bytes));
    scanCssForExternal(css, '', { externalBase: false, depth: 0, addRequest });
  }
  for (const file of archive.files.filter((item) => item.kind === 'js')) {
    const code = decodeText(file.bytes);
    scanCodeFindings(code, file.path, findings, { isModule: file.ext === 'mjs' || looksLikeModule(code) });
  }
  detectServerProject(entries, findings);

  // 3. Téléchargement des ressources externes (sauf mode local)
  let downloadedBytes = 0;
  if (mode !== 'local' && requestQueue.length) {
    progress(16, 'Téléchargement des ressources externes…');
    await tick();
    const queue = requestQueue.splice(0);
    const totalInitial = queue.length;
    let processed = 0;
    while (queue.length) {
      if (downloaded.length >= DOWNLOAD_LIMITS.maxFiles) {
        for (const item of queue.splice(0)) {
          failed.push({ url: item.url, type: item.type, reason: `limite de ${DOWNLOAD_LIMITS.maxFiles} fichiers téléchargés atteinte` });
        }
        break;
      }
      const batch = queue.splice(0, DOWNLOAD_LIMITS.concurrency);
      const results = await Promise.all(batch.map(async (item) => ({ item, res: await fetchExternal(item.url) })));
      for (const { item, res } of results) {
        processed += 1;
        const ratio = Math.min(1, processed / Math.max(1, totalInitial));
        progress(16 + Math.round(ratio * 44), 'Téléchargement des ressources externes…');
        if (!res.ok) {
          failed.push({ url: item.url, type: item.type, reason: res.error || 'téléchargement impossible' });
          continue;
        }
        if (downloadedBytes + res.bytes.length > DOWNLOAD_LIMITS.maxTotalBytes) {
          failed.push({ url: item.url, type: item.type, reason: 'limite totale de téléchargement atteinte (25 Mo)' });
          continue;
        }
        const finalUrl = res.finalUrl || item.url;
        const category = categoryFromHint(finalUrl, item.type, res.contentType);
        const ext = extensionFor(category, finalUrl, res.contentType);
        const folder = FOLDER_BY_CATEGORY[category] || 'other';
        let path = `assets/${folder}/${slugFromUrl(finalUrl)}-${shortHash(item.url)}.${ext}`;
        let suffix = 1;
        while (entries.has(path)) {
          path = `assets/${folder}/${slugFromUrl(finalUrl)}-${shortHash(item.url)}-${suffix}.${ext}`;
          suffix += 1;
        }
        entries.set(path, makeFileEntry(path, res.bytes));
        downloadedBytes += res.bytes.length;
        downloaded.push({ url: item.url, finalUrl, path, category, contentType: res.contentType, size: res.bytes.length });
        externalMap.set(item.url, path);
        externalMap.set(finalUrl, path);
        if (item.url.startsWith('//')) externalMap.set(`https:${item.url}`, path);
        if (finalUrl.startsWith('//')) externalMap.set(`https:${finalUrl}`, path);

        if (category === 'css' && item.depth < DOWNLOAD_LIMITS.maxCssDepth) {
          const cssText = decodeText(res.bytes, detectCssCharset(res.bytes) || charsetFromContentType(res.contentType));
          scanCssForExternal(cssText, finalUrl, { externalBase: true, depth: item.depth, addRequest });
          while (requestQueue.length) queue.push(requestQueue.shift());
        }
      }
      await tick();
    }
  }

  archive = archiveFromEntries(entries, { zipSize, sourceName });

  // 4. Réécriture des feuilles de style (locales et téléchargées)
  progress(64, 'Adaptation des feuilles de style…');
  await tick();
  const downloadedByPath = new Map(downloaded.map((item) => [item.path, item]));
  const recordRemaining = (url, type, where, reason = 'non téléchargé') => {
    findings.remaining.push({ url, type, where, reason });
  };
  for (const file of Array.from(entries.values()).filter((item) => item.kind === 'css')) {
    const original = decodeText(file.bytes, detectCssCharset(file.bytes));
    const info = downloadedByPath.get(file.path);
    const baseUrl = info?.finalUrl || '';
    const externalBase = Boolean(baseUrl);
    const rewritten = rewriteCssRefs(original, (ref) => {
      const cls = classifyRef(ref);
      if (cls === 'ignore') return null;
      if (cls === 'external') {
        if (!isHttpExternal(ref)) return null;
        const abs = normalizeAbsoluteUrl(ref, baseUrl || 'https://local.invalid/');
        const mapped = lookupExternalMap(externalMap, ref, abs);
        if (mapped) return relativePath(dirOf(file.path), mapped);
        recordRemaining(ref, 'css', file.path, 'ressource CSS externe non téléchargée');
        return null;
      }
      if (externalBase) {
        const abs = normalizeAbsoluteUrl(ref, baseUrl);
        const mapped = lookupExternalMap(externalMap, ref, abs);
        if (mapped) return relativePath(dirOf(file.path), mapped);
        recordRemaining(abs || ref, 'css', file.path, 'ressource CSS externe non téléchargée');
        return null;
      }
      return null;
    });
    if (rewritten !== original) entries.set(file.path, makeFileEntry(file.path, utf8(rewritten)));
  }
  archive = archiveFromEntries(entries, { zipSize, sourceName });

  // 5. Réécriture des pages HTML
  progress(74, 'Réécriture des pages HTML…');
  await tick();
  let modifiedPages = 0;
  for (const htmlPath of htmlPaths) {
    const file = entries.get(htmlPath);
    const originalText = decodeText(file.bytes, detectHtmlCharset(file.bytes));
    const doc = new DOMParser().parseFromString(originalText, 'text/html');
    const baseDir = dirOf(htmlPath);
    let changed = false;

    const resolveExternal = (ref, type, where, reason = 'non téléchargé') => {
      if (classifyRef(ref) !== 'external' || !isHttpExternal(ref)) return null;
      const abs = normalizeAbsoluteUrl(ref);
      const mapped = lookupExternalMap(externalMap, ref, abs);
      if (mapped) {
        changed = true;
        return relativePath(baseDir, mapped);
      }
      recordRemaining(ref, type, where, reason);
      return null;
    };
    const checkLocal = (ref, where) => {
      if (classifyRef(ref) !== 'local') return;
      const res = resolveEntry(ref, baseDir, archive, { siteRoot });
      if (res.missing) findings.missing.push({ ref: res.path, where });
    };

    const baseEl = doc.querySelector('base[href]');
    if (baseEl) {
      baseEl.remove();
      changed = true;
      findings.notes.push('Balise <base href> retirée : les chemins relatifs ont été adaptés.');
    }

    const relTokens = (el) => (el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    doc.querySelectorAll('link[rel]').forEach((el) => {
      const rel = relTokens(el);
      const href = el.getAttribute('href') || '';
      if (!href) return;
      if (rel.includes('stylesheet')) {
        const next = resolveExternal(href, 'css', htmlPath);
        if (next) {
          el.setAttribute('href', next);
          el.removeAttribute('integrity');
          el.removeAttribute('crossorigin');
        } else {
          checkLocal(href, htmlPath);
        }
      } else if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
        const next = resolveExternal(href, 'image', htmlPath);
        if (next) el.setAttribute('href', next);
        else checkLocal(href, htmlPath);
      } else if (rel.includes('manifest')) {
        const next = resolveExternal(href, 'manifest', htmlPath, 'manifeste PWA externe non téléchargé');
        if (next) el.setAttribute('href', next);
      }
    });

    doc.querySelectorAll('script[src]').forEach((el) => {
      const src = el.getAttribute('src') || '';
      const kind = scriptKind(el.getAttribute('type') || '', src);
      if (kind === 'module') {
        const cls = classifyRef(src);
        if (cls === 'external') {
          recordRemaining(src, 'script', htmlPath, 'module ES externe non téléchargé (nécessite un bundler)');
          findings.externalModules.push({ url: src, where: htmlPath });
        } else if (cls === 'local') {
          const res = resolveEntry(src, baseDir, archive, { siteRoot });
          if (res.entry) findings.moduleNeeds.push({ ref: res.entry.path, where: htmlPath });
          else if (res.missing) findings.missing.push({ ref: res.path, where: htmlPath });
        }
        return;
      }
      const next = resolveExternal(src, 'script', htmlPath);
      if (next) {
        el.setAttribute('src', next);
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      } else {
        checkLocal(src, htmlPath);
      }
    });

    const rewriteImageAttr = (el, attr) => {
      const value = el.getAttribute(attr) || '';
      if (!value) return;
      const next = resolveExternal(value, 'image', htmlPath);
      if (next) el.setAttribute(attr, next);
      else checkLocal(value, htmlPath);
    };
    doc.querySelectorAll('img[src]').forEach((el) => rewriteImageAttr(el, 'src'));
    doc.querySelectorAll('input[type="image" i][src]').forEach((el) => rewriteImageAttr(el, 'src'));
    doc.querySelectorAll('video[poster]').forEach((el) => rewriteImageAttr(el, 'poster'));
    doc.querySelectorAll('link[rel][href]').forEach((el) => {
      const rel = relTokens(el);
      if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
        rewriteImageAttr(el, 'href');
      }
    });
    doc.querySelectorAll('source[src]').forEach((el) => {
      if (el.parentElement?.localName === 'picture') rewriteImageAttr(el, 'src');
    });
    doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
      const parts = parseSrcset(el.getAttribute('srcset') || '');
      let localChanged = false;
      const next = parts.map((part) => {
        const cls = classifyRef(part.url);
        if (cls === 'external' && isHttpExternal(part.url)) {
          const abs = normalizeAbsoluteUrl(part.url);
          const mapped = lookupExternalMap(externalMap, part.url, abs);
          if (mapped) {
            localChanged = true;
            changed = true;
            return { ...part, url: relativePath(baseDir, mapped) };
          }
          recordRemaining(part.url, 'image', htmlPath, 'image externe non téléchargée');
          return part;
        }
        if (cls === 'local') checkLocal(part.url, htmlPath);
        return part;
      });
      if (localChanged) el.setAttribute('srcset', formatSrcset(next));
    });

    const rewriteInlineCss = (css) =>
      rewriteCssRefs(css, (ref) => {
        const cls = classifyRef(ref);
        if (cls === 'external' && isHttpExternal(ref)) {
          const abs = normalizeAbsoluteUrl(ref);
          const mapped = lookupExternalMap(externalMap, ref, abs);
          if (mapped) {
            changed = true;
            return relativePath(baseDir, mapped);
          }
          recordRemaining(ref, 'css', htmlPath, 'ressource CSS externe non téléchargée');
          return null;
        }
        if (cls === 'local') checkLocal(ref, htmlPath);
        return null;
      });

    doc.querySelectorAll('style').forEach((el) => {
      if (el.closest('svg')) return;
      const css = el.textContent || '';
      const rewritten = rewriteInlineCss(css);
      if (rewritten !== css) {
        el.textContent = rewritten;
        changed = true;
      }
    });
    doc.querySelectorAll('[style]').forEach((el) => {
      const style = el.getAttribute('style') || '';
      if (!style) return;
      const rewritten = rewriteInlineCss(style);
      if (rewritten !== style) {
        el.setAttribute('style', rewritten);
        changed = true;
      }
    });

    doc.querySelectorAll('video[src], audio[src], source[src], track[src], iframe[src], embed[src], object[data]').forEach((el) => {
      if (el.localName === 'source' && el.parentElement?.localName === 'picture') return;
      const attr = el.hasAttribute('src') ? 'src' : 'data';
      const value = el.getAttribute(attr) || '';
      const cls = classifyRef(value);
      if (cls === 'external' && isHttpExternal(value)) {
        recordRemaining(value, el.localName === 'iframe' ? 'page' : 'media', htmlPath, el.localName === 'iframe' ? 'cadre externe non téléchargé' : 'média externe non téléchargé');
      } else if (cls === 'local') {
        checkLocal(value, htmlPath);
      }
    });

    if (changed) {
      ensureUtf8Meta(doc);
      const html = `<!doctype html>\n${doc.documentElement.outerHTML}`;
      entries.set(htmlPath, makeFileEntry(htmlPath, utf8(html)));
      modifiedPages += 1;
    }
  }
  archive = archiveFromEntries(entries, { zipSize, sourceName });

  // 6. Sortie
  const baseName = (baseOf(sourceName).replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 50)) || 'site';

  if (mode === 'single') {
    progress(84, 'Intégration en fichier HTML unique…');
    await tick();
    const single = await convertArchive({
      archive,
      mainPath,
      options: { images: true, fonts: true, scripts: true, compress, minifyHtml: false, preview: false },
      onProgress: (percent, label) => progress(84 + Math.round(percent * 0.12), label),
    });
    const report = buildOfflineReport({
      mode,
      findings,
      downloaded,
      failed,
      requested,
      entries,
      downloadedBytes,
      converterReport: single.report,
    });
    const readme = buildOfflineReadme({
      mode,
      sourceName,
      mainPath,
      report,
      files: [
        { path: 'index.html', size: single.bytes },
        { path: 'README.md', size: 0 },
      ],
      downloaded,
    });
    const readmeBytes = utf8(readme);
    const files = [
      { path: 'index.html', size: single.bytes },
      { path: 'README.md', size: readmeBytes.length },
    ];
    progress(97, 'Création de l’archive ZIP…');
    await tick();
    const zipBytes = await createZip(
      [
        { path: 'index.html', bytes: utf8(single.html) },
        { path: 'README.md', bytes: readmeBytes },
      ],
      { level: compress ? 9 : 6 },
    );
    progress(100, 'Site hors connexion prêt.');
    return {
      mode,
      outputName: `${baseName}-hors-connexion.zip`,
      zipBytes,
      singleHtml: single.html,
      singleBytes: single.bytes,
      files,
      readme,
      report,
      verdict: report.verdict,
      comparison: single.comparison,
      stats: {
        files: files.length,
        downloaded: downloaded.length,
        downloadedBytes,
        modifiedPages,
        zipBytes: zipBytes.length,
        singleBytes: single.bytes,
      },
    };
  }

  // Mode projet complet ou ressources locales
  const preliminaryReport = buildOfflineReport({ mode, findings, downloaded, failed, requested, entries, downloadedBytes });
  const readme = buildOfflineReadme({
    mode,
    sourceName,
    mainPath,
    report: preliminaryReport,
    files: Array.from(entries.values()).map((file) => ({ path: file.path, size: file.bytes.length, downloaded: downloadedByPath.has(file.path) })),
    downloaded,
  });
  entries.set('README.md', makeFileEntry('README.md', utf8(readme)));
  archive = archiveFromEntries(entries, { zipSize, sourceName });
  const report = buildOfflineReport({ mode, findings, downloaded, failed, requested, entries, downloadedBytes });
  const files = Array.from(entries.values())
    .map((file) => ({ path: file.path, size: file.bytes.length, downloaded: downloadedByPath.has(file.path) }))
    .sort((a, b) => a.path.localeCompare(b.path, 'fr'));

  progress(90, 'Création de l’archive ZIP…');
  await tick();
  const zipBytes = await createZip(
    files.map((file) => ({ path: file.path, bytes: entries.get(file.path).bytes })),
    { level: compress ? 9 : 6 },
  );
  progress(100, 'Site hors connexion prêt.');
  return {
    mode,
    outputName: `${baseName}-hors-connexion.zip`,
    zipBytes,
    files,
    readme,
    report,
    verdict: report.verdict,
    stats: {
      files: files.length,
      downloaded: downloaded.length,
      downloadedBytes,
      modifiedPages,
      zipBytes: zipBytes.length,
    },
  };
}

export { LIMITS };
