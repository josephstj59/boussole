/* ==========================================================================
   Boussole — socle commun des outils de projets Web.
   Lecture sûre des archives ZIP (limites, chemins, bombes de décompression),
   résolution des chemins, types de fichiers, encodage, détection du fichier
   HTML principal et création d’archives ZIP.
   Tout le traitement reste dans le navigateur.
   ========================================================================== */

export const LIMITS = {
  maxZipBytes: 50 * 1024 * 1024,
  maxFiles: 1000,
  maxTotalUncompressed: 120 * 1024 * 1024,
  maxSingleFile: 25 * 1024 * 1024,
  maxInlineAsset: 8 * 1024 * 1024,
  maxInlinedTotal: 60 * 1024 * 1024,
  maxDisplayFiles: 400,
};

export class ArchiveError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ArchiveError';
  }
}

export const utf8 = (text) => new TextEncoder().encode(String(text ?? ''));

export const formatLimitMo = (bytes) => {
  const mo = bytes / (1024 * 1024);
  return `${mo.toLocaleString('fr-FR', { maximumFractionDigits: mo < 10 ? 1 : 0 })} Mo`;
};

/* --------------------------------- Chemins ------------------------------- */

export function baseOf(path) {
  const clean = String(path ?? '').replace(/\\/g, '/');
  return clean.split('/').filter(Boolean).pop() || '';
}

export function dirOf(path) {
  const clean = String(path ?? '').replace(/\\/g, '/');
  const parts = clean.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export function extOf(path) {
  const base = baseOf(path);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

/** Normalise un chemin d’archive et refuse tout chemin dangereux (ZIP Slip). */
export function normalizeArchivePath(raw) {
  if (typeof raw !== 'string' || !raw) return { ok: false, reason: 'chemin vide' };
  if (raw.includes('\0')) return { ok: false, reason: 'octet nul' };
  const name = raw.replace(/\\/g, '/');
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return { ok: false, reason: 'chemin absolu' };
  const segments = [];
  for (const seg of name.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return { ok: false, reason: 'remontée de dossier (..)' };
    segments.push(seg);
  }
  if (!segments.length) return { ok: false, reason: 'chemin vide' };
  return { ok: true, path: segments.join('/') };
}

export function isIgnoredArchivePath(path) {
  const segments = String(path).split('/');
  if (segments.some((seg) => seg === '__MACOSX')) return true;
  const base = segments[segments.length - 1] || '';
  return base === '.DS_Store' || base === 'Thumbs.db' || base === 'desktop.ini';
}

/** Joint un chemin relatif à un dossier de base ; renvoie null si le chemin
    remonte au-dessus de la racine. */
export function joinPath(baseDir, rel) {
  const parts = baseDir ? String(baseDir).split('/').filter(Boolean) : [];
  for (const seg of String(rel ?? '').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

export function stripQueryHash(ref) {
  return String(ref ?? '').split('#')[0].split('?')[0];
}

/* ---------------------------------- Types -------------------------------- */

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'cur', 'jfif']);
const FONT_EXT = new Set(['woff2', 'woff', 'ttf', 'otf', 'eot']);
const CSS_EXT = new Set(['css']);
const JS_EXT = new Set(['js', 'mjs', 'cjs']);
const HTML_EXT = new Set(['html', 'htm', 'xhtml']);
const MEDIA_EXT = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mp3', 'wav', 'flac', 'm4a', 'aac', 'mov', 'm4v', 'vtt', 'srt']);
const DATA_EXT = new Set(['json', 'xml', 'txt', 'csv', 'md', 'yml', 'yaml', 'map', 'webmanifest', 'pdf', 'wasm']);

export const IMAGE_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
  svg: 'image/svg+xml',
};

export const FONT_MIME = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

export const FONT_EXTENSIONS = FONT_EXT;
export const IMAGE_EXTENSIONS = IMAGE_EXT;

export function kindOfPath(path) {
  const ext = extOf(path);
  if (HTML_EXT.has(ext)) return 'html';
  if (CSS_EXT.has(ext)) return 'css';
  if (JS_EXT.has(ext)) return 'js';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (FONT_EXT.has(ext)) return 'font';
  if (MEDIA_EXT.has(ext)) return 'media';
  if (DATA_EXT.has(ext)) return 'data';
  return 'other';
}

export function mimeFor(path, category = '') {
  const ext = extOf(path);
  if (category === 'font' || FONT_EXT.has(ext)) return FONT_MIME[ext] || '';
  if (IMAGE_MIME[ext]) return IMAGE_MIME[ext];
  if (ext === 'css') return 'text/css';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'text/javascript';
  if (ext === 'json' || ext === 'webmanifest' || ext === 'map') return 'application/json';
  if (ext === 'html' || ext === 'htm') return 'text/html';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'avif') return 'image/avif';
  if (ext === 'ico') return 'image/x-icon';
  if (ext === 'woff2') return 'font/woff2';
  if (ext === 'woff') return 'font/woff';
  if (ext === 'ttf') return 'font/ttf';
  if (ext === 'otf') return 'font/otf';
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return 'audio/ogg';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'xml') return 'application/xml';
  if (ext === 'txt' || ext === 'md' || ext === 'csv' || ext === 'vtt') return 'text/plain';
  if (ext === 'wasm') return 'application/wasm';
  return 'application/octet-stream';
}

/** Type de script d’après l’attribut type et l’extension du fichier. */
export function scriptKind(typeAttr, src = '') {
  const type = String(typeAttr || '').trim().toLowerCase().split(';')[0].trim();
  if (type === 'module') return 'module';
  const classic = ['', 'text/javascript', 'application/javascript', 'application/ecmascript', 'text/ecmascript', 'text/jscript', 'text/livescript'];
  if (classic.includes(type)) {
    return /\.mjs(?:$|[?#])/i.test(String(src || '')) ? 'module' : 'classic';
  }
  return 'data';
}

/** Détecte une syntaxe de module ES (import/export de haut niveau). */
export function looksLikeModule(code) {
  const src = String(code ?? '');
  if (/\bimport\.meta\b/.test(src)) return true;
  if (/(^|[;{}\n])\s*import\s+(?:[\w*{}\s,$]+\s+from\s+)?['"]/.test(src)) return true;
  if (/(^|[;{}\n])\s*export\s+(?:default\b|const\b|let\b|var\b|function\b|async\b|class\b|\{|\*)/.test(src)) return true;
  return false;
}

/* ------------------------------ Encodage / Base64 ------------------------ */

export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function detectHtmlCharset(bytes) {
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096)).toLowerCase();
  const meta = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9_-]+)/.exec(head);
  if (meta) return meta[1];
  const content = /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([a-z0-9_-]+)/.exec(head);
  return content ? content[1] : '';
}

export function detectCssCharset(bytes) {
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 256));
  const m = /@charset\s+["']([^"']+)["']/i.exec(head);
  return m ? m[1] : '';
}

function normalizeCharsetLabel(label) {
  const clean = String(label || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'iso-8859-1' || clean === 'latin1' || clean === 'iso8859-1') return 'windows-1252';
  if (clean === 'utf8') return 'utf-8';
  return clean;
}

export function decodeBytes(bytes, hint = '') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let label = normalizeCharsetLabel(hint);
  if (!label) {
    if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) label = 'utf-8';
    else if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) label = 'utf-16le';
    else if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) label = 'utf-16be';
    else label = 'utf-8';
  }
  let text;
  try {
    text = new TextDecoder(label).decode(u8);
  } catch {
    text = new TextDecoder('utf-8').decode(u8);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function decodeText(bytes, hint = '') {
  return decodeBytes(bytes, hint);
}

/* ------------------------------ Références Web --------------------------- */

/** Classe une référence : 'ignore' (ancre, data:, mailto:…), 'external' (http,
    https, //, autre schéma) ou 'local'. */
export function classifyRef(ref) {
  const value = String(ref ?? '').trim();
  if (!value) return 'ignore';
  if (value.startsWith('#')) return 'ignore';
  if (/^(?:data|blob|about|javascript|mailto|tel|sms|callto|geo|irc|magnet):/i.test(value)) return 'ignore';
  if (value.startsWith('//')) return 'external';
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return 'external';
  return 'local';
}

/** Indique si une référence est une URL externe http(s) ou protocole-relatif. */
export function isHttpExternal(ref) {
  const value = String(ref ?? '').trim();
  if (value.startsWith('//')) return true;
  return /^https?:\/\//i.test(value);
}

/** Normalise une URL http(s) (protocole-relatif accepté avec base https). */
export function normalizeAbsoluteUrl(ref, base = 'https://local.invalid/') {
  const value = String(ref ?? '').trim();
  if (!value) return '';
  try {
    if (value.startsWith('//')) return new URL(`https:${value}`).href;
    return new URL(value, base).href;
  } catch {
    return '';
  }
}

/** Parse un attribut srcset en [{ url, descriptor }]. */
export function parseSrcset(input) {
  const text = String(input ?? '');
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(text[i])) i += 1;
    if (i >= n) break;
    const start = i;
    let urlEnd = i;
    if (text.slice(i, i + 5).toLowerCase() === 'data:') {
      while (urlEnd < n && !/\s/.test(text[urlEnd])) urlEnd += 1;
    } else {
      while (urlEnd < n && !/[\s,]/.test(text[urlEnd])) urlEnd += 1;
    }
    const url = text.slice(start, urlEnd);
    i = urlEnd;
    while (i < n && /\s/.test(text[i])) i += 1;
    const descStart = i;
    while (i < n && text[i] !== ',') i += 1;
    const descriptor = text.slice(descStart, i).trim();
    if (url) out.push({ url, descriptor });
    if (i < n && text[i] === ',') i += 1;
  }
  return out;
}

export function formatSrcset(parts) {
  return parts
    .filter((part) => part && part.url)
    .map((part) => (part.descriptor ? `${part.url} ${part.descriptor}` : part.url))
    .join(', ');
}

/** Remplace les fermetures de balise dans un contenu brut (script/style). */
export function escapeClosingTag(code, tagName) {
  const re = new RegExp(`</(${tagName})`, 'gi');
  return String(code ?? '').replace(re, '<\\/$1');
}

/* ------------------------------ Lecture ZIP ------------------------------ */

const ZIP_MAGIC = (u8) =>
  u8.length >= 4 &&
  u8[0] === 0x50 &&
  u8[1] === 0x4b &&
  ((u8[2] === 0x03 && u8[3] === 0x04) || (u8[2] === 0x05 && u8[3] === 0x06) || (u8[2] === 0x07 && u8[3] === 0x08));

async function resolveZipLib(zipLib) {
  if (zipLib) return zipLib;
  return import('fflate');
}

/**
 * Lit une archive ZIP en mémoire, avec des limites strictes :
 * taille du ZIP, nombre de fichiers, taille décompressée totale et par fichier.
 * Refuse les chemins dangereux (ZIP Slip) et les archives malformées.
 * Renvoie { zipSize, files, entries, lowerIndex, totalUncompressed, ignoredCount }.
 */
export async function readArchive(bytes, { limits = LIMITS, zipLib = null } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!u8.byteLength) throw new ArchiveError('Le fichier est vide.');
  if (u8.byteLength > limits.maxZipBytes) {
    throw new ArchiveError(`L’archive dépasse la limite de ${formatLimitMo(limits.maxZipBytes)}.`);
  }
  if (!ZIP_MAGIC(u8)) throw new ArchiveError('Ce fichier n’est pas une archive ZIP valide.');
  const fflate = await resolveZipLib(zipLib);

  const meta = [];
  const rejected = [];
  let ignoredCount = 0;
  let totalDeclared = 0;

  try {
    fflate.unzipSync(u8, {
      filter: (info) => {
        if (String(info.name).endsWith('/')) return false;
        const norm = normalizeArchivePath(info.name);
        if (!norm.ok) {
          rejected.push({ name: info.name, reason: norm.reason });
          return false;
        }
        if (isIgnoredArchivePath(norm.path)) {
          ignoredCount += 1;
          return false;
        }
        if (meta.length >= limits.maxFiles) {
          throw new ArchiveError(`L’archive contient plus de ${limits.maxFiles} fichiers : elle est refusée.`);
        }
        if (info.originalSize > limits.maxSingleFile) {
          throw new ArchiveError(`Le fichier « ${norm.path} » dépasse la limite de ${formatLimitMo(limits.maxSingleFile)}.`);
        }
        totalDeclared += info.originalSize;
        if (totalDeclared > limits.maxTotalUncompressed) {
          throw new ArchiveError(
            `Le contenu décompressé dépasse la limite de ${formatLimitMo(limits.maxTotalUncompressed)} : archive refusée.`,
          );
        }
        if (info.compression !== 0 && info.compression !== 8) {
          throw new ArchiveError(`Méthode de compression ZIP non prise en charge pour « ${norm.path} ».`);
        }
        meta.push({ rawName: info.name, path: norm.path, declaredSize: info.originalSize });
        return false;
      },
    });
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('Archive ZIP illisible ou corrompue.');
  }

  if (rejected.length) {
    const sample = String(rejected[0].name).slice(0, 80);
    throw new ArchiveError(`Archive refusée : chemin de fichier dangereux (« ${sample} », ${rejected[0].reason}).`);
  }
  if (!meta.length) throw new ArchiveError('Cette archive ne contient aucun fichier exploitable.');

  const allowed = new Set(meta.map((item) => item.rawName));
  let raw;
  try {
    raw = fflate.unzipSync(u8, { filter: (info) => allowed.has(info.name) });
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('Archive ZIP illisible ou corrompue.');
  }

  const byPath = new Map();
  let duplicates = 0;
  for (const item of meta) {
    const data = raw[item.rawName];
    if (!data) continue;
    if (data.byteLength > limits.maxSingleFile) {
      throw new ArchiveError(`Le fichier « ${item.path} » dépasse la limite de ${formatLimitMo(limits.maxSingleFile)}.`);
    }
    if (byPath.has(item.path)) duplicates += 1;
    byPath.set(item.path, {
      path: item.path,
      bytes: data,
      size: data.byteLength,
      ext: extOf(item.path),
      kind: kindOfPath(item.path),
      base: baseOf(item.path),
      dir: dirOf(item.path),
    });
  }

  const files = Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path, 'fr'));
  const entries = new Map(files.map((file) => [file.path, file]));
  const lowerIndex = new Map();
  for (const file of files) {
    const key = file.path.toLowerCase();
    if (!lowerIndex.has(key)) lowerIndex.set(key, file.path);
  }
  const totalUncompressed = files.reduce((sum, file) => sum + file.bytes.length, 0);
  if (totalUncompressed > limits.maxTotalUncompressed) {
    throw new ArchiveError(
      `Le contenu décompressé dépasse la limite de ${formatLimitMo(limits.maxTotalUncompressed)} : archive refusée.`,
    );
  }

  return {
    zipSize: u8.byteLength,
    files,
    entries,
    lowerIndex,
    totalUncompressed,
    ignoredCount,
    duplicates,
  };
}

/** Reconstruit un index de recherche à partir d’une Map de fichiers. */
export function archiveFromEntries(entries, { zipSize = 0, sourceName = '' } = {}) {
  const files = Array.from(entries.values()).sort((a, b) => a.path.localeCompare(b.path, 'fr'));
  const map = new Map(files.map((file) => [file.path, file]));
  const lowerIndex = new Map();
  for (const file of files) {
    const key = file.path.toLowerCase();
    if (!lowerIndex.has(key)) lowerIndex.set(key, file.path);
  }
  return {
    zipSize,
    sourceName,
    files,
    entries: map,
    lowerIndex,
    totalUncompressed: files.reduce((sum, file) => sum + file.bytes.length, 0),
    ignoredCount: 0,
    duplicates: 0,
  };
}

export function makeFileEntry(path, bytes) {
  const data = bytes instanceof Uint8Array ? bytes : utf8(bytes);
  return {
    path,
    bytes: data,
    size: data.byteLength,
    ext: extOf(path),
    kind: kindOfPath(path),
    base: baseOf(path),
    dir: dirOf(path),
  };
}

/** Cherche une entrée à partir d’un chemin déjà normalisé (insensible à la casse
    en repli). */
export function lookupPath(path, archive) {
  if (!path) return null;
  const exact = archive.entries.get(path);
  if (exact) return exact;
  const lower = path.toLowerCase();
  const alt = archive.lowerIndex?.get(lower);
  return alt ? archive.entries.get(alt) || null : null;
}

/** Clés candidates pour retrouver une URL dans la table des ressources
    téléchargées (URL absolue, sans fragment, protocole-relatif). */
export function urlLookupKeys(rawRef) {
  const ref = String(rawRef ?? '').trim();
  if (!ref) return [];
  const keys = new Set();
  const add = (value) => {
    if (value) keys.add(value);
  };
  const withoutHash = ref.split('#')[0];
  add(ref);
  add(withoutHash);
  if (ref.startsWith('//')) add(`https:${ref}`);
  if (/^https?:\/\//i.test(withoutHash)) {
    try {
      const url = new URL(withoutHash);
      add(url.href);
      if (url.protocol === 'https:') add(`//${url.host}${url.pathname}${url.search}`);
    } catch {
      /* URL invalide : clé brute seulement */
    }
  }
  return [...keys];
}

/**
 * Résout une référence locale (ou une URL externe mappée vers un fichier local)
 * dans une archive. Renvoie :
 *   { entry, path } | { missing: true, path } | { external: true } | { ignored: true } | { invalid: true }
 */
export function resolveEntry(rawRef, baseDir, archive, { siteRoot = '', externalMap = null } = {}) {
  const ref = String(rawRef ?? '').trim();
  if (!ref) return { invalid: true };

  if (externalMap && externalMap.size) {
    for (const key of urlLookupKeys(ref)) {
      const mapped = externalMap.get(key);
      if (mapped) {
        const hit = lookupPath(mapped, archive);
        if (hit) return { entry: hit, path: hit.path };
      }
    }
  }

  const cls = classifyRef(ref);
  if (cls === 'external') return { external: true };
  if (cls === 'ignore') return { ignored: true };

  const normalized = ref.replace(/\\/g, '/');
  const clean = stripQueryHash(normalized).trim();
  if (!clean) return { invalid: true };

  const safeDecode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };

  for (const variant of [clean, safeDecode(clean)]) {
    if (!variant) continue;
    if (variant.startsWith('/')) {
      const rel = variant.replace(/^\/+/, '');
      const candidates = [];
      if (siteRoot) candidates.push(joinPath(siteRoot, rel));
      candidates.push(joinPath('', rel));
      for (const candidate of candidates) {
        const hit = lookupPath(candidate, archive);
        if (hit) return { entry: hit, path: hit.path };
      }
    } else {
      const joined = joinPath(baseDir, variant);
      if (joined === null) return { invalid: true };
      const hit = lookupPath(joined, archive);
      if (hit) return { entry: hit, path: hit.path };
    }
  }

  const shown = safeDecode(stripQueryHash(ref).replace(/^\/+/, '')) || ref;
  return { missing: true, path: shown };
}

/**
 * Détermine la racine du site : si tous les fichiers partagent un dossier
 * englobant (par exemple « mon-site/ »), les chemins absolus « /css/x.css »
 * sont résolus dans ce dossier d’abord.
 */
export function computeSiteRoot(archive, mainPath = '') {
  const files = archive?.files || [];
  if (!files.length) return '';
  const first = (mainPath || files[0].path).split('/')[0];
  if (!first) return '';
  const prefix = `${first}/`;
  const allInside = files.every((file) => file.path.startsWith(prefix));
  return allInside ? first : '';
}

/* ------------------------ Détection du HTML principal -------------------- */

/** Classe les fichiers HTML de l’archive : le fichier principal probable
    d’abord (index.html à la racine ou dans un dossier englobant). */
export function detectMainCandidates(files) {
  const htmlFiles = files.filter((file) => file.kind === 'html');
  const scored = htmlFiles.map((file) => {
    const path = file.path;
    const lower = path.toLowerCase();
    const base = baseOf(path).toLowerCase();
    const dir = dirOf(path).toLowerCase();
    const depth = path.split('/').length - 1;
    let score = 0;
    if (base === 'index.html' || base === 'index.htm') score += 120;
    else if (base === 'default.html' || base === 'home.html' || base === 'accueil.html') score += 45;
    else score += 12;
    score -= depth * 7;
    if (/(^|\/)(dist|build|public|www|site|src|app)\//.test(`${dir}/`)) score += 4;
    if (/(404|error|not[-_]?found|maintenance|test|demo|example|sample|template)/i.test(base)) score -= 35;
    if (/(node_modules|bower_components|vendor|examples?|docs?)\//i.test(lower)) score -= 45;
    try {
      const head = new TextDecoder('windows-1252').decode(file.bytes.subarray(0, 6000)).toLowerCase();
      if (/<html[\s>]/.test(head)) score += 12;
      if (/<!doctype\s+html/.test(head)) score += 10;
      if (/<body[\s>]/.test(head)) score += 6;
      if (head.length < 120) score -= 20;
    } catch {
      /* contenu illisible : le nom suffit */
    }
    return { path, score };
  });
  scored.sort((a, b) => b.score - a.score || a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path, 'fr'));
  return scored.map((item) => item.path);
}

/* ------------------------------ Création ZIP ----------------------------- */

/**
 * Crée une archive ZIP à partir d’une liste de fichiers :
 *   [{ path, bytes }] ou [{ path, text }], ou une Map path → bytes/texte.
 * Renvoie un Uint8Array.
 */
export async function createZip(files, { level = 6, zipLib = null, date = null } = {}) {
  const fflate = await resolveZipLib(zipLib);
  const source = files instanceof Map ? Array.from(files.entries()).map(([path, value]) => ({ path, ...(value) })) : files;
  const entries = {};
  for (const item of source) {
    if (!item || !item.path) continue;
    const norm = normalizeArchivePath(String(item.path).replace(/^\/+/, ''));
    if (!norm.ok) throw new ArchiveError(`Chemin de fichier invalide : « ${String(item.path).slice(0, 60)} ».`);
    const data = item.bytes instanceof Uint8Array ? item.bytes : utf8(item.text ?? item.bytes ?? '');
    entries[norm.path] = data;
  }
  if (!Object.keys(entries).length) throw new ArchiveError('Aucun fichier à archiver.');
  const opts = { level };
  if (date) opts.mtime = date;
  return fflate.zipSync(entries, opts);
}

/* --------------------------------- Outils -------------------------------- */

export function uniqueBy(list, keyFn) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function truncateText(value, max = 80) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function percentLabel(value) {
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

/** Compare la taille finale à l’archive ZIP et aux fichiers sources. */
export function compareSizes(finalBytes, zipBytes, sourceBytes) {
  const describe = (base) => {
    if (!Number.isFinite(base) || base <= 0) {
      return { direction: 'equal', percent: 0, text: 'référence indisponible' };
    }
    const diff = finalBytes - base;
    const percent = (Math.abs(diff) / base) * 100;
    if (diff > 0) return { direction: 'increase', percent, text: `+${percentLabel(percent)} (augmentation)` };
    if (diff < 0) return { direction: 'decrease', percent, text: `−${percentLabel(percent)} (compression)` };
    return { direction: 'equal', percent: 0, text: 'taille identique' };
  };
  return {
    finalBytes,
    zipBytes,
    sourceBytes,
    vsZip: describe(zipBytes),
    vsSource: describe(sourceBytes),
  };
}

/** Extrait et décode un data URI. Renvoie { mime, base64, bytes } ou null. */
export function parseDataUri(uri) {
  const match = /^data:([^;,]*)((?:;[^;,]*)*),([\s\S]*)$/i.exec(String(uri ?? ''));
  if (!match) return null;
  const mime = (match[1] || 'text/plain').trim().toLowerCase();
  const params = (match[2] || '').toLowerCase();
  const payload = match[3];
  const isBase64 = /;base64\b/.test(params);
  try {
    const bytes = isBase64
      ? base64ToBytes(payload.replace(/\s+/g, ''))
      : utf8(decodeURIComponent(payload));
    return { mime, base64: isBase64, bytes };
  } catch {
    return null;
  }
}

const DATA_MIME_TABLE = {
  'image/png': ['image', 'png'],
  'image/jpeg': ['image', 'jpg'],
  'image/jpg': ['image', 'jpg'],
  'image/gif': ['image', 'gif'],
  'image/webp': ['image', 'webp'],
  'image/svg+xml': ['image', 'svg'],
  'image/avif': ['image', 'avif'],
  'image/bmp': ['image', 'bmp'],
  'image/x-ms-bmp': ['image', 'bmp'],
  'image/x-icon': ['image', 'ico'],
  'image/vnd.microsoft.icon': ['image', 'ico'],
  'font/woff2': ['font', 'woff2'],
  'font/woff': ['font', 'woff'],
  'application/font-woff': ['font', 'woff'],
  'application/x-font-woff': ['font', 'woff'],
  'font/ttf': ['font', 'ttf'],
  'font/sfnt': ['font', 'ttf'],
  'application/x-font-ttf': ['font', 'ttf'],
  'font/otf': ['font', 'otf'],
  'application/x-font-opentype': ['font', 'otf'],
  'font/eot': ['font', 'eot'],
  'application/vnd.ms-fontobject': ['font', 'eot'],
};

/** Catégorie ('image' | 'font') et extension d’un type MIME de data URI. */
export function dataMimeInfo(mime) {
  const entry = DATA_MIME_TABLE[String(mime || '').toLowerCase().split(';')[0].trim()];
  return entry ? { kind: entry[0], ext: entry[1] } : null;
}

/** Hachage court et stable (FNV-1a 32 bits) pour nommer les fichiers. */
export function shortHash(text) {
  let hash = 0x811c9dc5;
  const value = String(text ?? '');
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 8);
}
