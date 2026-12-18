/* Boussole — utilitaires serveur pour « Partage et liens ».
   Module Worker uniquement : aucune clé ni logique secrète ne part vers le client. */

export const TRANSFER_LIMITS = Object.freeze({
  maxFiles: 5,
  maxFileBytes: 25 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  storageSoftLimitBytes: 1500 * 1024 * 1024,
  expiryOptions: [3600, 86400, 604800, 2592000],
  passwordMinLength: 6,
  passwordMaxLength: 64,
  uploadingTtlMs: 60 * 60 * 1000,
  tombstoneMs: 30 * 24 * 60 * 60 * 1000,
});

export const LINK_LIMITS = Object.freeze({
  maxUrlLength: 2048,
  aliasMinLength: 3,
  aliasMaxLength: 32,
  expiryOptions: [null, 3600, 86400, 604800, 2592000, 7776000],
  maxPerHour: 12,
  maxPerDay: 40,
  globalPerDay: 300,
  statsDays: 30,
  visitorRetentionDays: 30,
});

export const RATE_LIMITS = Object.freeze({
  transferCreatePerHour: 6,
  transferCreatePerDay: 20,
  transferGlobalPerDay: 120,
  linkCreatePerHour: LINK_LIMITS.maxPerHour,
  linkCreatePerDay: LINK_LIMITS.maxPerDay,
  linkGlobalPerDay: LINK_LIMITS.globalPerDay,
  unlockPerWindow: 8,
});

export const SHARE_API_MAX_JSON_BYTES = 16 * 1024;
export const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/* --------------------------------- JSON ---------------------------------- */

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

export function errorResponse(status, code, message, extra = {}, headers = {}) {
  return jsonResponse({ error: message, code, ...extra }, status, headers);
}

export function methodNotAllowed(allow) {
  return errorResponse(405, 'method_not_allowed', 'Méthode non autorisée.', {}, { allow });
}

/* ------------------------------ Texte / HTML ------------------------------ */

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} o`;
  if (value < 1024 * 1024) return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value / 1024)} Ko`;
  if (value < 1024 * 1024 * 1024) return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value / (1024 * 1024))} Mo`;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value / (1024 * 1024 * 1024))} Go`;
}

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Date lisible côté serveur, en UTC, sans dépendre de la locale ICU du Worker. */
export function formatUtcFr(timestamp) {
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return 'date inconnue';
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${date.getUTCDate()} ${MONTHS_FR[date.getUTCMonth()]} ${date.getUTCFullYear()} à ${hh}:${mm} UTC`;
}

export function utcDayString(timestamp) {
  return new Date(Number(timestamp)).toISOString().slice(0, 10);
}

export function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/* --------------------------------- Crypto -------------------------------- */

const textEncoder = new TextEncoder();

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function bytesToBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(byteLength = 24) {
  return bytesToBase64Url(randomBytes(byteLength));
}

export function randomSlug(length = 8) {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  return out;
}

export function timingSafeEqual(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(String(text)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', textEncoder.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function hmacBase64Url(secret, text) {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(String(text)));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function hmacHex(secret, text) {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(String(text)));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const PBKDF2_ITERATIONS = 100000;

export async function hashPassword(password, saltBase64Url = '') {
  const salt = saltBase64Url ? base64UrlToBytes(saltBase64Url) : randomBytes(16);
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return {
    salt: bytesToBase64Url(salt),
    hash: `${PBKDF2_ITERATIONS}$${bytesToBase64Url(new Uint8Array(bits))}`,
  };
}

export async function verifyPassword(password, storedHash, storedSalt) {
  const match = /^(\d+)\$([A-Za-z0-9_-]+)$/.exec(String(storedHash || ''));
  if (!match || !storedSalt) return false;
  const iterations = Number(match[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) return false;
  try {
    const salt = base64UrlToBytes(storedSalt);
    const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
    return timingSafeEqual(bytesToBase64Url(new Uint8Array(bits)), match[2]);
  } catch {
    return false;
  }
}

/* --------------------------------- CRC32 --------------------------------- */

let crcTable = null;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

export function crc32(bytes) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/* --------------------------- Requêtes / cookies -------------------------- */

/** Refuse les mutations venues d’un autre site. Même logique que le relais IA. */
export function isSameOrigin(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function readJsonBody(request, maxBytes = SHARE_API_MAX_JSON_BYTES) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    return { error: errorResponse(415, 'unsupported_media_type', 'Le corps doit être envoyé en JSON.') };
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { error: errorResponse(413, 'payload_too_large', 'Demande trop volumineuse.') };
  }
  let text;
  try {
    text = await request.text();
  } catch {
    return { error: errorResponse(400, 'invalid_body', 'Impossible de lire la demande.') };
  }
  if (textEncoder.encode(text).byteLength > maxBytes) {
    return { error: errorResponse(413, 'payload_too_large', 'Demande trop volumineuse.') };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: errorResponse(400, 'invalid_json', 'Le JSON envoyé est invalide.') };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: errorResponse(400, 'invalid_request', 'Requête invalide.') };
  }
  return { data };
}

export function parseCookies(header) {
  const out = {};
  String(header || '')
    .split(';')
    .forEach((part) => {
      const index = part.indexOf('=');
      if (index < 1) return;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (name) out[name] = value;
    });
  return out;
}

export function clientIp(request, env) {
  const direct = request.headers.get('cf-connecting-ip');
  if (direct) return direct;
  if (env && env.BOUSSOLE_DEV === '1') {
    const dev = request.headers.get('x-boussole-dev-ip');
    if (dev) return dev;
  }
  return '0.0.0.0';
}

export function countryFromRequest(request) {
  const raw = request.cf && typeof request.cf.country === 'string' ? request.cf.country.toUpperCase() : '';
  if (!/^[A-Z]{2}$/.test(raw) || raw === 'XX' || raw === 'T1') return '';
  return raw;
}

const BOT_PATTERN = /\b([a-z0-9_-]*bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|discordbot|slackbot|embedly|curl|wget|python-requests|python-urllib|go-http-client|headlesschrome|phantomjs|lighthouse)\b/i;

/** Les robots et aperçus de liens ne sont pas comptés dans les statistiques. */
export function isLikelyBot(userAgent) {
  const ua = String(userAgent || '');
  if (!ua.trim()) return false;
  return BOT_PATTERN.test(ua) || /^node$|^undici$/i.test(ua);
}

export function absoluteUrl(request, path) {
  return `${new URL(request.url).origin}${path}`;
}

export function isHttps(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

/* --------------------------- Validation d’adresse ------------------------- */

const SHORTENER_HOSTS = new Set([
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'v.gd', 'ow.ly', 'buff.ly',
  'rebrand.ly', 'cutt.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 'lnkd.in', 't.ly', 's.id', 'trib.al',
  'shorte.st', 'adf.ly', 'bc.vc', 'soo.gd', 'clck.ru', 'u.to', 'x.gd', 'shrtco.de', '9qr.de',
  'linktr.ee', 'urlz.fr', 'lest.li', 'minu.me', 'goo.su', 'clc.am', 'bl.ink', 'snip.ly',
]);

const DANGEROUS_EXTENSION = /\.(exe|msi|msp|bat|cmd|com|scr|ps1|psm1|vbs|vbe|hta|lnk|reg|jar|wsf|wsh|cpl|pif|gadget|application|appref-ms|url)$/i;

export function isIpLiteralHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host.includes(':')) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function isPrivateIpv4(host) {
  const parts = host.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

/** Hôtes locaux, privés, réservés ou manifestement invalides. */
export function isBlockedHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')
    || host.endsWith('.lan') || host.endsWith('.home.arpa') || host.endsWith('.localdomain') || host.endsWith('.intranet')
    || host.endsWith('.corp') || host.endsWith('.test') || host.endsWith('.invalid')) return true;
  if (isIpLiteralHost(host)) {
    if (host.includes(':')) return true;
    if (host.replace(/^\[|\]$/g, '').includes(':')) return true;
    return isPrivateIpv4(host);
  }
  if (!host.includes('.')) return true;
  const labels = host.split('.');
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return true;
  return false;
}

export function isShortenerHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  for (const entry of SHORTENER_HOSTS) {
    if (host === entry || host.endsWith(`.${entry}`)) return true;
  }
  return false;
}

export function hasDangerousExtension(pathname) {
  return DANGEROUS_EXTENSION.test(String(pathname || ''));
}
