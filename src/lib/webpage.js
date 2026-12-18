/* --------------------------------------------------------------------------
   Boussole — lecture, analyse et copie de pages Web.
   Le navigateur ne peut pas lire une autre origine directement : les requêtes
   passent par /api/fetch (worker en production, relais Vite en développement).
-------------------------------------------------------------------------- */

export const RESOURCE_GROUPS = [
  { id: 'css', label: 'Feuilles de style', icon: 'Palette' },
  { id: 'js', label: 'Scripts JavaScript', icon: 'CodeXml' },
  { id: 'fonts', label: 'Polices', icon: 'Type' },
  { id: 'icons', label: 'Icônes et SVG', icon: 'Shapes' },
  { id: 'images', label: 'Images', icon: 'Image' },
  { id: 'media', label: 'Vidéos et sons', icon: 'Film' },
  { id: 'other', label: 'Autres fichiers', icon: 'File' },
];

const GROUP_ORDER = RESOURCE_GROUPS.map((group) => group.id);

export const groupLabel = (id) => RESOURCE_GROUPS.find((group) => group.id === id)?.label || 'Autres fichiers';

export function normalizeUrl(value) {
  let text = String(value || '').trim();
  if (!text) throw new Error('Collez l’adresse d’une page Web.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('Cette adresse n’est pas valide. Exemple : https://exemple.fr/page');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Seules les adresses http et https sont acceptées.');
  }
  if (url.username || url.password) {
    throw new Error('Les adresses avec identifiants ne sont pas acceptées.');
  }
  return url;
}

export function statusMessage(status) {
  if (!status) return 'Aucune réponse du site.';
  if (status === 401) return 'Page protégée : une connexion est nécessaire (401).';
  if (status === 403) return 'Accès refusé par le site (403).';
  if (status === 404) return 'Page introuvable (404).';
  if (status === 410) return 'Page supprimée (410).';
  if (status === 429) return 'Le site limite les requêtes (429). Réessayez plus tard.';
  if (status === 451) return 'Page indisponible pour des raisons légales (451).';
  if (status >= 500) return `Le site a renvoyé une erreur (${status}).`;
  if (status >= 400) return `Le site a refusé la requête (${status}).`;
  return '';
}

async function requestProxy(url, { method = 'GET', signal } = {}) {
  const endpoint = new URL('/api/fetch', window.location.origin);
  endpoint.searchParams.set('url', url);
  if (method === 'HEAD') endpoint.searchParams.set('method', 'HEAD');

  let response;
  try {
    response = await fetch(endpoint.toString(), { signal, headers: { accept: 'application/json' } });
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (signal?.aborted) throw error;
      throw new Error('Le site met trop de temps à répondre. Réessayez.');
    }
    throw new Error('Le relais Boussole est indisponible. Vérifiez votre connexion.');
  }

  if (!response.ok) {
    let message = 'La page n’a pas pu être récupérée.';
    try {
      const data = await response.json();
      if (data?.error) message = data.error;
    } catch {
      /* réponse non JSON */
    }
    throw new Error(message);
  }

  return response;
}

export function decodeText(bytes, contentType = '') {
  const charset = /charset=([^;]+)/i.exec(contentType)?.[1]?.trim().replace(/["']/g, '') || 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function fetchPage(input, { signal } = {}) {
  const url = normalizeUrl(input);
  const response = await requestProxy(url.toString(), { signal });
  const contentType = response.headers.get('x-boussole-type') || '';
  const status = Number(response.headers.get('x-boussole-status') || 0);
  const finalUrl = response.headers.get('x-boussole-url') || url.toString();
  const truncated = response.headers.get('x-boussole-truncated') === '1';
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  return {
    url: url.toString(),
    finalUrl,
    status,
    contentType,
    truncated,
    bytes: bytes.byteLength,
    html: decodeText(bytes, contentType),
  };
}

export async function fetchBinary(input, { signal } = {}) {
  const url = normalizeUrl(input);
  const response = await requestProxy(url.toString(), { signal });
  const status = Number(response.headers.get('x-boussole-status') || 0);
  const contentType = response.headers.get('x-boussole-type') || 'application/octet-stream';
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { url: url.toString(), status, contentType, bytes };
}

export async function checkUrl(input, { signal } = {}) {
  const url = normalizeUrl(input);
  const response = await requestProxy(url.toString(), { method: 'HEAD', signal });
  return {
    status: Number(response.headers.get('x-boussole-status') || 0),
    contentType: response.headers.get('x-boussole-type') || '',
  };
}

/* ------------------------------- Analyse --------------------------------- */

export function safeFilename(url, fallback = 'fichier') {
  try {
    const path = new URL(url).pathname;
    const base = decodeURIComponent(path.split('/').filter(Boolean).pop() || '');
    const clean = base
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    return clean || fallback;
  } catch {
    return fallback;
  }
}

/* Découpe un attribut srcset en respectant les data: URLs, qui contiennent
   des virgules. Chaque entrée garde son descripteur (1x, 2w…). */
function splitSrcset(value) {
  const text = String(value || '').trim();
  if (!text) return [];
  const out = [];
  const pattern = /(data:[^\s]+|\S+?)(?:\s+(\d+(?:\.\d+)?[wx]))?\s*(?:,|$)/g;
  let match;
  while ((match = pattern.exec(text))) {
    const url = match[1].replace(/,$/, '');
    if (url) out.push({ url, descriptor: match[2] || '' });
    if (pattern.lastIndex >= text.length) break;
  }
  return out;
}

function srcsetUrls(value) {
  return splitSrcset(value)
    .map((item) => item.url)
    .filter((url) => url && !/^data:/i.test(url));
}

function addResource(map, raw, baseUrl, group, label = '') {
  if (!raw) return;
  const value = String(raw).trim();
  if (!value || /^(data:|blob:|javascript:|mailto:|tel:|#)/i.test(value)) return;
  let url;
  try {
    url = new URL(value, baseUrl);
  } catch {
    return;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return;
  const href = url.toString();
  const existing = map.get(href);
  if (existing) {
    if (GROUP_ORDER.indexOf(group) < GROUP_ORDER.indexOf(existing.group)) {
      map.set(href, { url: href, group, label: label || safeFilename(href) });
    }
    return;
  }
  map.set(href, { url: href, group, label: label || safeFilename(href) });
}

export function parsePage(html, baseUrl) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const baseTag = doc.querySelector('base[href]');
  let effectiveBase = baseUrl;
  if (baseTag) {
    try {
      effectiveBase = new URL(baseTag.getAttribute('href'), baseUrl).toString();
    } catch {
      effectiveBase = baseUrl;
    }
  }

  const meta = [];
  doc.querySelectorAll('meta').forEach((el) => {
    const key =
      el.getAttribute('name') ||
      el.getAttribute('property') ||
      el.getAttribute('http-equiv') ||
      (el.hasAttribute('charset') ? 'charset' : '');
    const value = el.getAttribute('content') || el.getAttribute('charset') || '';
    if (key && value) meta.push({ key, value });
  });
  const openGraph = meta.filter((item) => item.key.toLowerCase().startsWith('og:'));
  const twitter = meta.filter((item) => item.key.toLowerCase().startsWith('twitter:'));
  const metaByKey = (key) => meta.find((item) => item.key.toLowerCase() === key.toLowerCase())?.value || '';

  const title = doc.title?.trim() || metaByKey('og:title') || '';
  const description = metaByKey('description') || metaByKey('og:description') || metaByKey('twitter:description') || '';
  const canonicalTag = doc.querySelector('link[rel="canonical"][href]');
  let canonical = '';
  if (canonicalTag) {
    try {
      canonical = new URL(canonicalTag.getAttribute('href'), effectiveBase).toString();
    } catch {
      canonical = '';
    }
  }

  const links = [];
  const seenLinks = new Set();
  let baseHost = '';
  try {
    baseHost = new URL(effectiveBase).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    baseHost = '';
  }
  doc.querySelectorAll('a[href]').forEach((el) => {
    const raw = el.getAttribute('href');
    if (!raw || /^(#|javascript:|mailto:|tel:|data:)/i.test(raw.trim())) return;
    let parsedLink;
    try {
      parsedLink = new URL(raw, effectiveBase);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(parsedLink.protocol)) return;
    const url = parsedLink.toString();
    if (seenLinks.has(url)) return;
    seenLinks.add(url);
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim() || el.getAttribute('title') || url;
    const host = parsedLink.hostname.replace(/^www\./i, '').toLowerCase();
    links.push({ url, text: text.slice(0, 160), host, internal: Boolean(baseHost) && host === baseHost });
  });

  const resources = new Map();
  doc.querySelectorAll('link[href]').forEach((el) => {
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    const href = el.getAttribute('href');
    if (rel.includes('stylesheet')) addResource(resources, href, effectiveBase, 'css');
    if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('mask-icon')) {
      addResource(resources, href, effectiveBase, 'icons');
    }
    if (rel.includes('modulepreload')) addResource(resources, href, effectiveBase, 'js');
    if (rel.includes('preload')) {
      const as = (el.getAttribute('as') || '').toLowerCase();
      if (as === 'style') addResource(resources, href, effectiveBase, 'css');
      else if (as === 'script') addResource(resources, href, effectiveBase, 'js');
      else if (as === 'font') addResource(resources, href, effectiveBase, 'fonts');
      else if (as === 'image') addResource(resources, href, effectiveBase, 'images');
    }
    if (rel.includes('manifest') || rel.includes('alternate')) addResource(resources, href, effectiveBase, 'other');
  });

  doc.querySelectorAll('script[src]').forEach((el) => addResource(resources, el.getAttribute('src'), effectiveBase, 'js'));

  doc.querySelectorAll('img[src], img[data-src], img[data-lazy-src]').forEach((el) => {
    addResource(resources, el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('data-lazy-src'), effectiveBase, 'images');
  });
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    srcsetUrls(el.getAttribute('srcset')).forEach((url) => addResource(resources, url, effectiveBase, 'images'));
  });
  doc.querySelectorAll('picture source[src]').forEach((el) => addResource(resources, el.getAttribute('src'), effectiveBase, 'images'));
  doc.querySelectorAll('img[src$=".svg" i], img[src*=".svg?" i]').forEach((el) => {
    addResource(resources, el.getAttribute('src'), effectiveBase, 'icons');
  });

  doc.querySelectorAll('video[src], audio[src], video[poster], track[src]').forEach((el) => {
    addResource(
      resources,
      el.getAttribute('src') || el.getAttribute('poster'),
      effectiveBase,
      'media',
    );
  });
  doc.querySelectorAll('video source[src], audio source[src]').forEach((el) => {
    addResource(resources, el.getAttribute('src'), effectiveBase, 'media');
  });

  doc.querySelectorAll('object[data], embed[src], iframe[src]').forEach((el) => {
    addResource(resources, el.getAttribute('data') || el.getAttribute('src'), effectiveBase, 'other');
  });

  doc.querySelectorAll('meta[property="og:image" i], meta[name="twitter:image" i]').forEach((el) => {
    addResource(resources, el.getAttribute('content'), effectiveBase, 'images');
  });

  return {
    title,
    description,
    lang: doc.documentElement.getAttribute('lang') || '',
    charset: metaByKey('charset') || '',
    canonical,
    baseUrl: effectiveBase,
    meta,
    openGraph,
    twitter,
    links,
    resources: [...resources.values()],
    headHtml: doc.head?.innerHTML || '',
    bodyHtml: doc.body?.innerHTML || '',
    inlineSvgCount: doc.querySelectorAll('svg').length,
  };
}

export function extractCssReferences(css, cssUrl) {
  const text = String(css || '');
  const fonts = [];
  const images = [];
  const icons = [];
  const imports = [];
  const resolve = (raw) => {
    try {
      return new URL(raw, cssUrl).toString();
    } catch {
      return '';
    }
  };

  for (const match of text.matchAll(/@import\s+(?:url\(\s*)?(['"])([^'"]+)\1/gi)) {
    const abs = resolve(match[2]);
    if (abs) imports.push(abs);
  }
  const importSet = new Set(imports);

  // Les polices déclarées dans @font-face sont reconnues même sans extension.
  const fontUrls = new Set();
  for (const block of text.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    for (const match of block[1].matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      const abs = resolve(match[2].trim());
      if (abs) fontUrls.add(abs);
    }
  }

  for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
    const raw = match[2].trim();
    if (!raw || /^(data:|blob:|#)/i.test(raw)) continue;
    const abs = resolve(raw);
    if (!abs || importSet.has(abs)) continue;
    const clean = abs.split(/[?#]/)[0].toLowerCase();
    if (fontUrls.has(abs) || /\.(woff2?|ttf|otf|eot)$/i.test(clean)) fonts.push(abs);
    else if (/\.svg$/i.test(clean)) icons.push(abs);
    else if (/\.css$/i.test(clean)) imports.push(abs);
    else images.push(abs);
  }

  return {
    fonts: [...new Set(fonts)],
    images: [...new Set(images)],
    icons: [...new Set(icons)],
    imports: [...new Set(imports)],
  };
}

export function extractFontFamilies(css) {
  const names = new Set();
  for (const match of String(css || '').matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().replace(/^['"]|['"]$/g, '');
      if (
        name &&
        !name.startsWith('$') &&
        !name.startsWith('--') &&
        !name.includes('(') &&
        !/^(inherit|initial|unset|revert|revert-layer|sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+)$/i.test(name)
      ) {
        names.add(name);
      }
    }
  }
  return [...names].slice(0, 40);
}

/* ------------------------------- Réécriture ------------------------------ */

export function rewriteCssUrls(css, baseUrl, mapUrl) {
  const rewrite = (raw) => {
    const value = String(raw || '').trim();
    if (!value || /^(data:|blob:|#)/i.test(value)) return null;
    try {
      const abs = new URL(value, baseUrl).toString();
      // Une ressource non copiée garde son adresse absolue d’origine :
      // une URL relative deviendrait fausse dans le dossier local.
      return mapUrl(abs) || abs;
    } catch {
      return null;
    }
  };

  return String(css || '')
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, raw) => {
      const mapped = rewrite(raw);
      return mapped ? `url("${mapped}")` : match;
    })
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (match, quote, raw) => {
      const mapped = rewrite(raw);
      return mapped ? `@import "${mapped}"` : match;
    });
}

export function rewritePageHtml(html, baseUrl, mapUrl) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('base').forEach((el) => el.remove());
  doc.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]').forEach((el) => el.remove());

  const rewriteAttr = (el, attr) => {
    const raw = el.getAttribute(attr);
    if (!raw) return;
    if (/^(data:|blob:|#)/i.test(raw.trim())) return;
    try {
      const parsedUrl = new URL(raw, baseUrl);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        el.removeAttribute(attr);
        return;
      }
      const abs = parsedUrl.toString();
      const mapped = mapUrl(abs);
      if (mapped) {
        el.setAttribute(attr, mapped);
        // Le contenu local n’a plus la même empreinte que la ressource distante.
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      } else {
        el.setAttribute(attr, abs);
      }
    } catch {
      /* attribut illisible */
    }
  };

  doc.querySelectorAll('link[href]').forEach((el) => rewriteAttr(el, 'href'));
  doc.querySelectorAll('script[src]').forEach((el) => rewriteAttr(el, 'src'));
  doc.querySelectorAll('img[src], source[src], video[src], audio[src], track[src], embed[src], iframe[src]').forEach((el) => {
    rewriteAttr(el, 'src');
  });
  doc.querySelectorAll('object[data]').forEach((el) => rewriteAttr(el, 'data'));
  doc.querySelectorAll('video[poster]').forEach((el) => rewriteAttr(el, 'poster'));

  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    const parts = splitSrcset(el.getAttribute('srcset')).map(({ url: raw, descriptor }) => {
      if (/^data:/i.test(raw)) return `${raw}${descriptor ? ` ${descriptor}` : ''}`;
      try {
        const abs = new URL(raw, baseUrl).toString();
        return `${mapUrl(abs) || abs}${descriptor ? ` ${descriptor}` : ''}`;
      } catch {
        return `${raw}${descriptor ? ` ${descriptor}` : ''}`;
      }
    });
    if (parts.length) el.setAttribute('srcset', parts.join(', '));
  });

  doc.querySelectorAll('[style]').forEach((el) => {
    el.setAttribute('style', rewriteCssUrls(el.getAttribute('style'), baseUrl, mapUrl));
  });
  doc.querySelectorAll('style').forEach((el) => {
    el.textContent = rewriteCssUrls(el.textContent, baseUrl, mapUrl);
  });

  doc.querySelectorAll('a[href]').forEach((el) => {
    const raw = el.getAttribute('href');
    if (!raw || raw.trim().startsWith('#')) return;
    try {
      const parsedUrl = new URL(raw, baseUrl);
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsedUrl.protocol)) {
        el.setAttribute('href', parsedUrl.toString());
      } else {
        el.removeAttribute('href');
      }
    } catch {
      el.removeAttribute('href');
    }
  });

  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

export function bytesToDataUrl(bytes, mime = 'application/octet-stream') {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export function buildPreviewHtml(html, baseUrl, { dataMap = new Map(), cssTexts = new Map() } = {}) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script, noscript, iframe, object, embed, base, meta[http-equiv="refresh" i], meta[http-equiv="Content-Security-Policy" i]').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    }
  });

  const resolve = (raw) => {
    try {
      const parsedUrl = new URL(raw, baseUrl);
      return ['http:', 'https:'].includes(parsedUrl.protocol) ? parsedUrl.toString() : '';
    } catch {
      return '';
    }
  };

  doc.querySelectorAll('link[rel]').forEach((link) => {
    const rel = (link.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    const href = resolve(link.getAttribute('href'));
    if (rel.includes('stylesheet')) {
      const css = cssTexts.get(href);
      if (css) {
        const style = doc.createElement('style');
        style.textContent = css;
        link.replaceWith(style);
      } else if (href) {
        link.setAttribute('href', href);
      } else {
        link.remove();
      }
      return;
    }
    if (rel.some((value) => value.includes('icon'))) {
      const data = dataMap.get(href);
      if (data) link.setAttribute('href', data);
      else link.remove();
    }
  });

  doc.querySelectorAll('img, source').forEach((el) => {
    const src = el.getAttribute('src');
    if (src && !/^data:/i.test(src)) {
      const abs = resolve(src);
      const data = dataMap.get(abs);
      if (data) el.setAttribute('src', data);
      else if (abs) el.setAttribute('src', abs);
    }
    const srcset = el.getAttribute('srcset');
    if (srcset) {
      const first = splitSrcset(srcset)[0];
      if (first && /^data:/i.test(first.url)) {
        /* data: déjà local, on conserve la valeur */
      } else {
        const abs = first ? resolve(first.url) : '';
        const data = dataMap.get(abs);
        if (data) el.setAttribute('srcset', data);
        else if (abs) el.setAttribute('srcset', abs);
        else el.removeAttribute('srcset');
      }
    }
  });

  // Les médias et leurs affiches ne sont pas toujours dans le cache local :
  // on les rend absolus pour que l’aperçu les charge depuis le site d’origine.
  doc.querySelectorAll('video[src], audio[src], track[src], video[poster]').forEach((el) => {
    const attr = el.hasAttribute('src') ? 'src' : 'poster';
    const raw = el.getAttribute(attr);
    if (!raw || /^(data:|blob:)/i.test(raw)) return;
    const abs = resolve(raw);
    if (abs) el.setAttribute(attr, abs);
  });

  doc.querySelectorAll('[style]').forEach((el) => {
    el.setAttribute('style', rewriteCssUrls(el.getAttribute('style'), baseUrl, (url) => dataMap.get(url)));
  });
  doc.querySelectorAll('style').forEach((el) => {
    el.textContent = rewriteCssUrls(el.textContent, baseUrl, (url) => dataMap.get(url));
  });

  const base = doc.createElement('base');
  base.href = baseUrl;
  doc.head.prepend(base);
  if (!doc.querySelector('meta[charset]')) {
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    doc.head.prepend(meta);
  }

  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

/* --------------------------------- Copie --------------------------------- */

const MAX_ASSETS = 80;
const MAX_ASSET_BYTES = 6 * 1024 * 1024;
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;

const extensionFromMime = (mime) => {
  const value = String(mime || '').toLowerCase();
  if (value.includes('text/css')) return '.css';
  if (value.includes('javascript') || value.includes('ecmascript')) return '.js';
  if (value.includes('image/svg')) return '.svg';
  if (value.includes('image/png')) return '.png';
  if (value.includes('image/jpeg')) return '.jpg';
  if (value.includes('image/gif')) return '.gif';
  if (value.includes('image/webp')) return '.webp';
  if (value.includes('image/avif')) return '.avif';
  if (value.includes('image/x-icon') || value.includes('image/vnd.microsoft.icon')) return '.ico';
  if (value.includes('font/woff2')) return '.woff2';
  if (value.includes('font/woff')) return '.woff';
  if (value.includes('font/ttf')) return '.ttf';
  if (value.includes('font/otf')) return '.otf';
  if (value.includes('application/json')) return '.json';
  if (value.includes('application/pdf')) return '.pdf';
  return '';
};

export async function clonePage(input, { onProgress = () => {}, signal } = {}) {
  const page = await fetchPage(input, { signal });
  if (page.status >= 400) throw new Error(statusMessage(page.status));
  if (!/html|xml/i.test(page.contentType)) {
    throw new Error(`Cette adresse ne renvoie pas une page HTML (${page.contentType || 'type inconnu'}).`);
  }

  const parsed = parsePage(page.html, page.finalUrl);
  const queue = [...parsed.resources];
  const seen = new Set(queue.map((item) => item.url));
  const assets = new Map();
  const cssTexts = new Map();
  const failed = [];
  let totalBytes = 0;
  let cursor = 0;

  const add = (url, group) => {
    if (!url || seen.has(url) || queue.length >= MAX_ASSETS) return;
    seen.add(url);
    queue.push({ url, group, label: safeFilename(url) });
  };

  const worker = async () => {
    while (cursor < queue.length && assets.size < MAX_ASSETS) {
      const item = queue[cursor];
      cursor += 1;
      if (item.url === page.finalUrl) continue;
      onProgress({ done: assets.size + failed.length, total: Math.min(queue.length, MAX_ASSETS), label: item.label });
      try {
        const asset = await fetchBinary(item.url, { signal });
        if (asset.status >= 400) {
          failed.push({ ...item, status: asset.status });
          continue;
        }
        if (asset.bytes.byteLength > MAX_ASSET_BYTES) {
          failed.push({ ...item, status: 'too-large' });
          continue;
        }
        if (totalBytes + asset.bytes.byteLength > MAX_TOTAL_BYTES) {
          failed.push({ ...item, status: 'quota' });
          continue;
        }
        totalBytes += asset.bytes.byteLength;
        assets.set(item.url, { ...item, bytes: asset.bytes, contentType: asset.contentType, name: '' });
        if (item.group === 'css') {
          const text = decodeText(asset.bytes, asset.contentType);
          cssTexts.set(item.url, text);
          const refs = extractCssReferences(text, item.url);
          refs.fonts.forEach((url) => add(url, 'fonts'));
          refs.images.forEach((url) => add(url, 'images'));
          refs.icons.forEach((url) => add(url, 'icons'));
          refs.imports.forEach((url) => add(url, 'css'));
        }
      } catch (error) {
        if (error?.name === 'AbortError' && signal?.aborted) throw error;
        failed.push({ ...item, status: 'error' });
      }
    }
  };

  await Promise.all(Array.from({ length: 4 }, worker));

  let counter = 0;
  for (const [url, entry] of assets) {
    counter += 1;
    const base = safeFilename(url, `fichier-${counter}`);
    const ext = base.includes('.') ? '' : extensionFromMime(entry.contentType);
    entry.name = `${String(counter).padStart(3, '0')}-${base}${ext}`;
  }

  const htmlMap = new Map();
  const cssMap = new Map();
  for (const [url, entry] of assets) {
    htmlMap.set(url, `assets/${entry.name}`);
    cssMap.set(url, entry.name);
  }

  const rewrittenCss = new Map();
  for (const [url, text] of cssTexts) {
    rewrittenCss.set(url, rewriteCssUrls(text, url, (abs) => cssMap.get(abs)));
  }

  const html = rewritePageHtml(page.html, parsed.baseUrl, (abs) => htmlMap.get(abs));

  const dataMap = new Map();
  let previewBytes = 0;
  for (const [url, entry] of assets) {
    if (entry.group === 'css') continue;
    if (entry.bytes.byteLength > 2 * 1024 * 1024) continue;
    if (previewBytes + entry.bytes.byteLength > MAX_PREVIEW_BYTES) continue;
    previewBytes += entry.bytes.byteLength;
    dataMap.set(url, bytesToDataUrl(entry.bytes, entry.contentType));
  }
  const previewCss = new Map();
  for (const [url, text] of cssTexts) {
    previewCss.set(url, rewriteCssUrls(text, url, (abs) => dataMap.get(abs)));
  }
  const previewHtml = buildPreviewHtml(page.html, parsed.baseUrl, { dataMap, cssTexts: previewCss });

  const readme = [
    'Boussole — copie locale d’une page Web',
    '',
    `Source : ${page.finalUrl}`,
    `Copiée le : ${new Date().toLocaleString('fr-FR')}`,
    `Fichiers : ${assets.size}`,
    `Taille des ressources : ${totalBytes} octets`,
    '',
    'Cette copie a été créée à la demande de l’utilisateur.',
    'Respectez les droits d’auteur, les licences et les conditions d’utilisation du site source.',
    'Les pages protégées par une connexion ou un paywall ne sont pas copiées.',
    '',
    'Les scripts d’origine sont conservés dans index.html. Ils peuvent ne pas fonctionner',
    'hors ligne ou depuis un fichier local. L’aperçu intégré à Boussole les désactive.',
  ].join('\n');

  const { zipSync, strToU8 } = await import('fflate');
  const entries = {
    'index.html': strToU8(html),
    'LISEZ-MOI.txt': strToU8(readme),
  };
  for (const [url, entry] of assets) {
    const rewritten = entry.group === 'css' ? rewrittenCss.get(url) : null;
    entries[`assets/${entry.name}`] = rewritten ? strToU8(rewritten) : entry.bytes;
  }
  const zip = zipSync(entries, { level: 6 });

  return {
    page,
    assets: [...assets.values()],
    failed,
    totalBytes,
    previewHtml,
    zip,
  };
}
