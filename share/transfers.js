/* Boussole — File Transfer (/api/transfers, /t/:id).
   - Les fichiers sont stockés dans R2 (env.FILES), les métadonnées dans D1.
   - Envoi direct octet par octet par fichier (XHR côté navigateur pour une
     progression réelle). Jeton propriétaire séparé du lien de partage.
   - Mot de passe facultatif : PBKDF2-SHA256, cookie de session HttpOnly signé.
   - Téléchargement individuel ou ZIP (méthode « stored », flux sans compression
     pour limiter la mémoire et le CPU du Worker).
   - Expiration et suppression : accès bloqué immédiatement, objets R2 purgés
     par le gestionnaire de nettoyage (voir db.js). */

import {
  TRANSFER_LIMITS, RATE_LIMITS, jsonResponse, errorResponse, methodNotAllowed, isSameOrigin,
  readJsonBody, randomToken, sha256Hex, hmacBase64Url, timingSafeEqual, hashPassword, verifyPassword,
  crc32, dosDateTime, formatBytes, formatUtcFr, isHttps, absoluteUrl, parseCookies, hasDangerousExtension,
} from './util.js';
import {
  ensureShareSchema, getShareSecret, enforceRateChecks, rateLimitedResponse, requestIdentity,
  purgeTransferFiles, sumActiveTransferBytes,
} from './db.js';
import {
  renderTransferNoticePage, renderTransferRecipientPage, renderTransferPasswordPage,
  renderTransferUnavailablePage, htmlResponse,
} from './pages.js';

// Un cookie par transfert : déverrouiller un transfert protégé n’écrase jamais
// l’accès à un autre transfert protégé déjà déverrouillé dans le même navigateur.
const TRANSFER_COOKIE_PREFIX = 'boussole_transfer_';
const transferCookieName = (id) => `${TRANSFER_COOKIE_PREFIX}${id}`;
const UNLOCK_WINDOW_SEC = 15 * 60;
const textEncoder = new TextEncoder();

const MIME_BY_EXT = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic',
  heif: 'image/heif', ico: 'image/x-icon', tif: 'image/tiff', tiff: 'image/tiff',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', m4v: 'video/x-m4v', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4',
  flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/opus',
  txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown',
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json',
  xml: 'application/xml', yaml: 'application/yaml', yml: 'application/yaml',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar', gz: 'application/gzip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation', rtf: 'application/rtf', epub: 'application/epub+zip',
  apk: 'application/vnd.android.package-archive',
};

/* ------------------------------ Utilitaires ------------------------------ */

export function publicTransferConfig(env) {
  const enabled = Boolean(env && env.DB && env.FILES);
  return {
    enabled,
    maxFiles: TRANSFER_LIMITS.maxFiles,
    maxFileBytes: TRANSFER_LIMITS.maxFileBytes,
    maxTotalBytes: TRANSFER_LIMITS.maxTotalBytes,
    storageSoftLimitBytes: TRANSFER_LIMITS.storageSoftLimitBytes,
    expiryOptions: TRANSFER_LIMITS.expiryOptions,
    passwordMinLength: TRANSFER_LIMITS.passwordMinLength,
    passwordMaxLength: TRANSFER_LIMITS.passwordMaxLength,
    uploadingTtlMinutes: Math.round(TRANSFER_LIMITS.uploadingTtlMs / 60000),
  };
}

function extractOwnerToken(request) {
  const auth = request.headers.get('authorization') || '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return (request.headers.get('x-transfer-token') || '').trim();
}

async function loadTransfer(env, id) {
  return env.DB.prepare(
    `SELECT id, owner_hash, password_hash, password_salt, created_at, expires_at, ready_at, status,
            status_at, total_size, file_count, downloads, last_download_at
     FROM transfers WHERE id = ?`,
  ).bind(id).first();
}

async function loadTransferFiles(env, id) {
  const { results } = await env.DB.prepare(
    `SELECT id, name, size, mime, crc32, created_at, downloads, r2_key
     FROM transfer_files WHERE transfer_id = ? ORDER BY created_at ASC, id ASC`,
  ).bind(id).all();
  return results || [];
}

function effectiveStatus(row, now) {
  if (row.status === 'uploading') {
    if (Number(row.expires_at) <= now || Number(row.created_at) <= now - TRANSFER_LIMITS.uploadingTtlMs) return 'expired';
    return 'uploading';
  }
  if (row.status === 'ready') return Number(row.expires_at) <= now ? 'expired' : 'ready';
  return row.status;
}

function publicFile(file) {
  return { id: file.id, name: file.name, size: Number(file.size), mime: file.mime };
}

async function authenticateOwner(request, env, id) {
  const token = extractOwnerToken(request);
  const row = await loadTransfer(env, id);
  if (!row) return { response: errorResponse(404, 'transfer_not_found', 'Ce transfert est introuvable ou a été supprimé.') };
  if (!token) return { response: errorResponse(401, 'token_required', 'Jeton de gestion du transfert manquant.') };
  const hash = await sha256Hex(token);
  if (!timingSafeEqual(hash, row.owner_hash)) {
    return { response: errorResponse(403, 'forbidden', 'Ce jeton ne permet pas de gérer ce transfert.') };
  }
  return { row };
}

function parseTransferExpiry(raw, now) {
  const seconds = raw === undefined || raw === null || raw === '' ? 86400 : Number(raw);
  if (!Number.isInteger(seconds) || !TRANSFER_LIMITS.expiryOptions.includes(seconds)) {
    return { error: 'Durée d’expiration invalide. Choisissez 1 heure, 24 heures, 7 jours ou 30 jours.' };
  }
  return { seconds, value: now + seconds * 1000 };
}

function parsePassword(raw) {
  if (raw === undefined || raw === null || raw === '') return { password: null };
  if (typeof raw !== 'string') return { error: 'Le mot de passe doit être du texte.' };
  if (!raw.trim() || raw.length < TRANSFER_LIMITS.passwordMinLength) {
    return { error: `Le mot de passe doit contenir au moins ${TRANSFER_LIMITS.passwordMinLength} caractères.` };
  }
  if (raw.length > TRANSFER_LIMITS.passwordMaxLength) {
    return { error: `Le mot de passe ne doit pas dépasser ${TRANSFER_LIMITS.passwordMaxLength} caractères.` };
  }
  return { password: raw };
}

export function sanitizeFileName(raw) {
  let name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  name = name.replace(/[<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/g, '');
  if (!name) name = 'fichier';
  const chars = Array.from(name);
  if (chars.length > 150) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    const base = dot > 0 && extension ? name.slice(0, dot) : name;
    name = `${Array.from(base).slice(0, 150 - extension.length).join('')}${extension}`;
  }
  return name;
}

function cleanMime(raw, name) {
  const value = String(raw || '').split(';')[0].trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9.+-]{0,62}\/[a-z0-9][a-z0-9.+-]{0,62}$/.test(value)) return value;
  const extension = /\.([a-z0-9]{1,10})$/i.exec(name || '');
  return (extension && MIME_BY_EXT[extension[1].toLowerCase()]) || 'application/octet-stream';
}

function contentDisposition(name) {
  const ascii = String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_') || 'fichier';
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

async function signAccessCookie(secret, id, expiresAt) {
  const payload = `${id}.${expiresAt}`;
  const signature = await hmacBase64Url(secret, `transfer-access:${payload}`);
  return `${payload}.${signature}`;
}

async function verifyAccessCookie(secret, value, id, expiresAt, now) {
  const parts = String(value || '').split('.');
  if (parts.length !== 3) return false;
  const [cookieId, cookieExpires, signature] = parts;
  if (cookieId !== id) return false;
  const expiry = Number(cookieExpires);
  if (!Number.isInteger(expiry) || expiry !== Number(expiresAt) || expiry <= now) return false;
  const expected = await hmacBase64Url(secret, `transfer-access:${cookieId}.${cookieExpires}`);
  return timingSafeEqual(signature, expected);
}

async function transferAccessGranted(env, request, row, secret, now) {
  if (!row.password_hash) return true;
  const cookies = parseCookies(request.headers.get('cookie'));
  return verifyAccessCookie(secret, cookies[transferCookieName(row.id)], row.id, row.expires_at, now);
}

async function buildAccessCookie(request, secret, id, expiresAt, now) {
  const value = await signAccessCookie(secret, id, expiresAt);
  const maxAge = Math.max(60, Math.min(30 * 86400, Math.floor((Number(expiresAt) - now) / 1000)));
  // Le cookie doit être envoyé à la page /t/:id ET aux routes /api/transfers/:id/* :
  // il est donc limité à l’origine (Path=/) mais son nom contient l’identifiant du
  // transfert et sa valeur est signée pour ce seul transfert.
  return `${transferCookieName(id)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(request) ? '; Secure' : ''}`;
}

async function readBodyWithLimit(request, maxBytes) {
  if (!request.body) return { bytes: new Uint8Array(0) };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignoré */ }
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { failed: true };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes };
}

/* ------------------------------- Création -------------------------------- */

export async function handleTransferCreate(request, env, ctx) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!env.FILES) return errorResponse(503, 'storage_unavailable', 'Le stockage des fichiers n’est pas disponible sur cet hébergement.');
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  await ensureShareSchema(env);
  const { data, error } = await readJsonBody(request);
  if (error) return error;
  if (typeof data.hp === 'string' && data.hp.trim()) {
    return errorResponse(400, 'spam_detected', 'Création refusée.');
  }
  const now = Date.now();
  const secret = await getShareSecret(env);
  const ipDay = await requestIdentity(secret, request, env, now);
  const limited = await enforceRateChecks(env, [
    { scope: 'transfer-create-ip-hour', identity: ipDay, windowSec: 3600, limit: RATE_LIMITS.transferCreatePerHour, now },
    { scope: 'transfer-create-ip-day', identity: ipDay, windowSec: 86400, limit: RATE_LIMITS.transferCreatePerDay, now },
    { scope: 'transfer-create-global-day', identity: 'global', windowSec: 86400, limit: RATE_LIMITS.transferGlobalPerDay, now },
  ]);
  if (limited) return rateLimitedResponse(limited, 'Limite de création de transferts atteinte pour cette connexion.');

  const expiry = parseTransferExpiry(data.expiresIn, now);
  if (expiry.error) return errorResponse(400, 'invalid_expiry', expiry.error);
  const password = parsePassword(data.password);
  if (password.error) return errorResponse(400, 'invalid_password', password.error);

  const id = randomToken(16);
  const ownerToken = randomToken(32);
  const ownerHash = await sha256Hex(ownerToken);
  let passwordHash = null;
  let passwordSalt = null;
  if (password.password) {
    const hashed = await hashPassword(password.password);
    passwordHash = hashed.hash;
    passwordSalt = hashed.salt;
  }
  await env.DB.prepare(
    `INSERT INTO transfers (id, owner_hash, password_hash, password_salt, created_at, expires_at, ready_at, status, status_at, total_size, file_count, downloads, last_download_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'uploading', NULL, 0, 0, 0, NULL)`,
  ).bind(id, ownerHash, passwordHash, passwordSalt, now, expiry.value).run();

  return jsonResponse({
    id,
    ownerToken,
    createdAt: now,
    expiresAt: expiry.value,
    passwordProtected: Boolean(passwordHash),
    limits: publicTransferConfig(env),
  }, 201);
}

/* --------------------------------- Envoi --------------------------------- */

async function releaseReservation(env, id, bytes) {
  try {
    await env.DB.prepare(
      `UPDATE transfers
       SET file_count = CASE WHEN file_count > 0 THEN file_count - 1 ELSE 0 END,
           total_size = CASE WHEN total_size >= ? THEN total_size - ? ELSE 0 END
       WHERE id = ?`,
    ).bind(bytes, bytes, id).run();
  } catch {
    /* libération best-effort ; le transfert non finalisé expire de toute façon */
  }
}

export async function handleTransferUpload(request, env, id) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!env.FILES) return errorResponse(503, 'storage_unavailable', 'Le stockage des fichiers n’est pas disponible sur cet hébergement.');
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  await ensureShareSchema(env);
  const auth = await authenticateOwner(request, env, id);
  if (auth.response) return auth.response;
  const now = Date.now();
  const status = effectiveStatus(auth.row, now);
  if (status === 'expired') return errorResponse(410, 'transfer_expired', 'Ce transfert a expiré : aucun fichier ne peut plus être ajouté.');
  if (status !== 'uploading') return errorResponse(409, 'transfer_not_editable', 'Ce transfert est déjà terminé ou supprimé.');

  const rawLength = request.headers.get('content-length');
  if (rawLength === null || !/^\d+$/.test(rawLength.trim())) {
    return errorResponse(411, 'length_required', 'La taille du fichier doit être annoncée (Content-Length).');
  }
  const length = Number(rawLength.trim());
  if (!Number.isSafeInteger(length) || length < 0) return errorResponse(400, 'invalid_size', 'Taille de fichier invalide.');
  if (length > TRANSFER_LIMITS.maxFileBytes) {
    return errorResponse(413, 'file_too_large', `Chaque fichier est limité à ${formatBytes(TRANSFER_LIMITS.maxFileBytes)}.`);
  }

  let rawName;
  try {
    rawName = decodeURIComponent(request.headers.get('x-file-name') || '');
  } catch {
    return errorResponse(400, 'invalid_file_name', 'Nom de fichier invalide.');
  }
  if (!rawName.trim()) return errorResponse(400, 'invalid_file_name', 'Le nom du fichier est manquant.');
  const name = sanitizeFileName(rawName);
  if (hasDangerousExtension(name)) {
    return errorResponse(415, 'unsupported_file_type', 'Les programmes exécutables et scripts (exe, msi, bat, cmd, ps1, jar…) ne sont pas acceptés pour protéger les destinataires.');
  }
  const mime = cleanMime(request.headers.get('x-file-type'), name);

  const usedBytes = await sumActiveTransferBytes(env, now);
  if (usedBytes + length > TRANSFER_LIMITS.storageSoftLimitBytes) {
    return errorResponse(507, 'storage_full', 'Le stockage partagé est temporairement plein. Réessayez après l’expiration de transferts existants.');
  }

  const reservation = await env.DB.prepare(
    `UPDATE transfers
     SET file_count = file_count + 1, total_size = total_size + ?
     WHERE id = ? AND status = 'uploading' AND expires_at > ?
       AND file_count < ? AND total_size + ? <= ?`,
  ).bind(length, id, now, TRANSFER_LIMITS.maxFiles, length, TRANSFER_LIMITS.maxTotalBytes).run();
  if (!Number(reservation && reservation.meta && reservation.meta.changes)) {
    const fresh = await loadTransfer(env, id);
    if (!fresh) return errorResponse(404, 'transfer_not_found', 'Ce transfert est introuvable ou a été supprimé.');
    const freshStatus = effectiveStatus(fresh, now);
    if (freshStatus === 'expired') return errorResponse(410, 'transfer_expired', 'Ce transfert a expiré : aucun fichier ne peut plus être ajouté.');
    if (freshStatus !== 'uploading') return errorResponse(409, 'transfer_not_editable', 'Ce transfert est déjà terminé ou supprimé.');
    if (Number(fresh.file_count) >= TRANSFER_LIMITS.maxFiles) {
      return errorResponse(400, 'too_many_files', `Ce transfert est limité à ${TRANSFER_LIMITS.maxFiles} fichiers.`);
    }
    return errorResponse(413, 'total_too_large', `La taille totale d’un transfert est limitée à ${formatBytes(TRANSFER_LIMITS.maxTotalBytes)}.`);
  }

  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    await releaseReservation(env, id, length);
  };

  const read = await readBodyWithLimit(request, TRANSFER_LIMITS.maxFileBytes);
  if (read.tooLarge) {
    await release();
    return errorResponse(413, 'file_too_large', `Chaque fichier est limité à ${formatBytes(TRANSFER_LIMITS.maxFileBytes)}.`);
  }
  if (read.failed || !read.bytes) {
    await release();
    return errorResponse(400, 'upload_failed', 'Lecture du fichier interrompue. Réessayez.');
  }
  const bytes = read.bytes;
  if (bytes.byteLength !== length) {
    await release();
    return errorResponse(400, 'size_mismatch', 'La taille reçue ne correspond pas à la taille annoncée. Réessayez.');
  }

  // Le transfert a pu être supprimé ou expiré pendant la lecture du corps :
  // on vérifie à nouveau avant d’écrire dans R2 pour ne pas laisser d’objet orphelin.
  const afterReadRow = await loadTransfer(env, id);
  const afterReadStatus = afterReadRow ? effectiveStatus(afterReadRow, Date.now()) : 'missing';
  if (afterReadStatus !== 'uploading') {
    await release();
    if (afterReadStatus === 'expired') return errorResponse(410, 'transfer_expired', 'Ce transfert a expiré : aucun fichier ne peut plus être ajouté.');
    if (afterReadStatus === 'missing' || afterReadStatus === 'deleted') return errorResponse(410, 'transfer_deleted', 'Ce transfert a été supprimé : aucun fichier ne peut plus être ajouté.');
    return errorResponse(409, 'transfer_not_editable', 'Ce transfert est déjà terminé ou supprimé.');
  }

  const fileId = crypto.randomUUID();
  const r2Key = `transfers/${id}/${fileId}`;
  let checksum;
  try {
    checksum = crc32(bytes);
    await env.FILES.put(r2Key, bytes, {
      httpMetadata: { contentType: mime, contentDisposition: 'attachment' },
      customMetadata: { transferId: id, fileId },
    });
  } catch {
    await release();
    return errorResponse(502, 'storage_error', 'L’enregistrement du fichier a échoué. Réessayez.');
  }

  try {
    await env.DB.prepare(
      `INSERT INTO transfer_files (id, transfer_id, r2_key, name, size, mime, crc32, created_at, downloads)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    ).bind(fileId, id, r2Key, name, bytes.byteLength, mime, checksum, now).run();
  } catch {
    await env.FILES.delete(r2Key).catch(() => {});
    await release();
    return errorResponse(500, 'storage_error', 'Le fichier n’a pas pu être référencé. Réessayez.');
  }

  return jsonResponse({ file: { id: fileId, name, size: bytes.byteLength, mime } }, 201);
}

/* ------------------------------ Finalisation ----------------------------- */

async function buildReadySummary(env, request, row, now) {
  const files = await loadTransferFiles(env, row.id);
  return {
    id: row.id,
    shareUrl: absoluteUrl(request, `/t/${row.id}`),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    fileCount: files.length,
    totalSize: files.reduce((sum, file) => sum + Number(file.size), 0),
    passwordProtected: Boolean(row.password_hash),
    files: files.map(publicFile),
  };
}

export async function handleTransferComplete(request, env, id) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  await ensureShareSchema(env);
  const auth = await authenticateOwner(request, env, id);
  if (auth.response) return auth.response;
  const now = Date.now();
  const status = effectiveStatus(auth.row, now);
  if (status === 'ready') return jsonResponse(await buildReadySummary(env, request, auth.row, now));
  if (status === 'expired' || status === 'deleted') {
    return errorResponse(410, status === 'deleted' ? 'transfer_deleted' : 'transfer_expired', 'Ce transfert n’est plus disponible.');
  }
  const aggregate = await env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS total FROM transfer_files WHERE transfer_id = ?',
  ).bind(id).first();
  const count = Number(aggregate && aggregate.n) || 0;
  const total = Number(aggregate && aggregate.total) || 0;
  if (count < 1) return errorResponse(400, 'no_files', 'Ajoutez au moins un fichier avant de créer le lien.');
  if (count > TRANSFER_LIMITS.maxFiles) return errorResponse(400, 'too_many_files', 'Trop de fichiers pour un même transfert.');
  if (total > TRANSFER_LIMITS.maxTotalBytes) return errorResponse(413, 'total_too_large', 'La taille totale du transfert dépasse la limite.');

  const updated = await env.DB.prepare(
    `UPDATE transfers SET status = 'ready', ready_at = ?, file_count = ?, total_size = ?
     WHERE id = ? AND status = 'uploading' AND expires_at > ?`,
  ).bind(now, count, total, id, now).run();
  if (!Number(updated && updated.meta && updated.meta.changes)) {
    const fresh = await loadTransfer(env, id);
    if (fresh && fresh.status === 'ready') return jsonResponse(await buildReadySummary(env, request, fresh, now));
    return errorResponse(410, 'transfer_expired', 'Ce transfert a expiré avant la finalisation.');
  }
  const fresh = await loadTransfer(env, id);
  return jsonResponse(await buildReadySummary(env, request, fresh, now));
}

/* --------------------------- Gestion propriétaire ------------------------ */

export async function handleTransferStatus(request, env, id) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  await ensureShareSchema(env);
  const auth = await authenticateOwner(request, env, id);
  if (auth.response) return auth.response;
  const now = Date.now();
  const status = effectiveStatus(auth.row, now);
  const files = status === 'uploading' || status === 'ready' ? await loadTransferFiles(env, id) : [];
  return jsonResponse({
    id,
    status,
    createdAt: Number(auth.row.created_at),
    expiresAt: Number(auth.row.expires_at),
    readyAt: auth.row.ready_at ? Number(auth.row.ready_at) : null,
    passwordProtected: Boolean(auth.row.password_hash),
    fileCount: status === 'ready' ? files.length : Number(auth.row.file_count) || 0,
    totalSize: status === 'ready' ? files.reduce((sum, file) => sum + Number(file.size), 0) : Number(auth.row.total_size) || 0,
    downloads: Number(auth.row.downloads) || 0,
    lastDownloadAt: auth.row.last_download_at ? Number(auth.row.last_download_at) : null,
    shareUrl: status === 'ready' ? absoluteUrl(request, `/t/${id}`) : null,
    files: files.map(publicFile),
  });
}

export async function handleTransferDelete(request, env, id) {
  if (request.method !== 'DELETE') return methodNotAllowed('DELETE');
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  await ensureShareSchema(env);
  const auth = await authenticateOwner(request, env, id);
  if (auth.response) return auth.response;
  if (auth.row.status === 'deleted') return jsonResponse({ deleted: true });
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE transfers SET status = 'deleted', status_at = ?, total_size = 0, file_count = 0 WHERE id = ?`,
  ).bind(now, id).run();
  try {
    await purgeTransferFiles(env, id);
  } catch {
    /* Accès déjà bloqué ; le nettoyage périodique réessaiera la suppression R2. */
  }
  return jsonResponse({ deleted: true });
}

/* --------------------------- Métadonnées publiques ----------------------- */

export async function handleTransferMeta(request, env, id) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  if (!env.FILES) return errorResponse(503, 'storage_unavailable', 'Le stockage des fichiers n’est pas disponible sur cet hébergement.');
  await ensureShareSchema(env);
  const row = await loadTransfer(env, id);
  const now = Date.now();
  if (!row) return errorResponse(404, 'transfer_not_found', 'Ce transfert est introuvable ou a été supprimé.');
  const status = effectiveStatus(row, now);
  if (status === 'uploading') return errorResponse(404, 'transfer_not_ready', 'Ce transfert n’est pas encore prêt.');
  if (status === 'deleted') return errorResponse(410, 'transfer_deleted', 'Ce transfert a été supprimé par son expéditeur.');
  if (status === 'expired') {
    return errorResponse(410, 'transfer_expired', 'Ce lien de transfert a expiré.', { expiresAt: Number(row.expires_at) });
  }
  if (row.password_hash) {
    const secret = await getShareSecret(env);
    const allowed = await transferAccessGranted(env, request, row, secret, now);
    if (!allowed) {
      return errorResponse(401, 'password_required', 'Ce transfert est protégé par mot de passe.', {
        passwordProtected: true,
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
        fileCount: Number(row.file_count) || 0,
        totalSize: Number(row.total_size) || 0,
      });
    }
  }
  const files = await loadTransferFiles(env, id);
  return jsonResponse({
    id,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    passwordProtected: Boolean(row.password_hash),
    fileCount: files.length,
    totalSize: files.reduce((sum, file) => sum + Number(file.size), 0),
    downloads: Number(row.downloads) || 0,
    files: files.map(publicFile),
  });
}

/* ------------------------------- Mot de passe ---------------------------- */

export async function handleTransferUnlock(request, env, id) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  await ensureShareSchema(env);
  const row = await loadTransfer(env, id);
  const now = Date.now();
  if (!row) return errorResponse(404, 'transfer_not_found', 'Ce transfert est introuvable ou a été supprimé.');
  const status = effectiveStatus(row, now);
  if (status === 'uploading') return errorResponse(404, 'transfer_not_ready', 'Ce transfert n’est pas encore prêt.');
  if (status === 'deleted') return errorResponse(410, 'transfer_deleted', 'Ce transfert a été supprimé par son expéditeur.');
  if (status === 'expired') return errorResponse(410, 'transfer_expired', 'Ce lien de transfert a expiré.', { expiresAt: Number(row.expires_at) });
  if (!row.password_hash) return jsonResponse({ ok: true });

  const secret = await getShareSecret(env);
  const identity = await requestIdentity(secret, request, env, now, id);
  const limited = await enforceRateChecks(env, [
    { scope: 'transfer-unlock', identity, windowSec: UNLOCK_WINDOW_SEC, limit: RATE_LIMITS.unlockPerWindow, now },
  ]);
  if (limited) return rateLimitedResponse(limited, 'Trop de tentatives de mot de passe.');

  const { data, error } = await readJsonBody(request);
  if (error) return error;
  if (typeof data.password !== 'string' || !data.password || data.password.length > 128) {
    return errorResponse(400, 'invalid_request', 'Saisissez le mot de passe du transfert.');
  }
  const valid = await verifyPassword(data.password, row.password_hash, row.password_salt);
  if (!valid) return errorResponse(401, 'invalid_password', 'Mot de passe incorrect.');
  const cookie = await buildAccessCookie(request, secret, id, row.expires_at, now);
  return jsonResponse({ ok: true, expiresAt: Number(row.expires_at) }, 200, { 'set-cookie': cookie });
}

/* ------------------------------- Téléchargement -------------------------- */

async function transferDownloadGuard(env, request, id, now) {
  const row = await loadTransfer(env, id);
  if (!row) return { page: renderTransferNoticePage('missing') };
  const status = effectiveStatus(row, now);
  if (status === 'uploading') return { page: renderTransferNoticePage('missing') };
  if (status === 'deleted') return { page: renderTransferNoticePage('deleted') };
  if (status === 'expired') return { page: renderTransferNoticePage('expired', { expiresAt: Number(row.expires_at) }) };
  if (row.password_hash) {
    const secret = await getShareSecret(env);
    const allowed = await transferAccessGranted(env, request, row, secret, now);
    if (!allowed) {
      return {
        redirect: new Response(null, {
          status: 302,
          headers: { location: `/t/${encodeURIComponent(id)}`, 'cache-control': 'no-store' },
        }),
      };
    }
  }
  return { row };
}

function sendPage(page, head = false) {
  return htmlResponse(head ? '' : page.html, page.status);
}

async function recordTransferDownload(env, transferId, fileId, now, { zipFile = true } = {}) {
  const db = env.DB;
  const statements = [
    db.prepare('UPDATE transfers SET downloads = downloads + 1, last_download_at = ? WHERE id = ?').bind(now, transferId),
  ];
  if (zipFile && fileId) {
    statements.push(db.prepare('UPDATE transfer_files SET downloads = downloads + 1 WHERE id = ?').bind(fileId));
  }
  if (typeof db.batch === 'function') await db.batch(statements);
  else for (const statement of statements) await statement.run();
}

export async function handleTransferFile(request, env, id, fileId) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
  if (!env.FILES) {
    const page = renderTransferUnavailablePage(503);
    return sendPage(page, request.method === 'HEAD');
  }
  await ensureShareSchema(env);
  const now = Date.now();
  const guard = await transferDownloadGuard(env, request, id, now);
  if (guard.redirect) return guard.redirect;
  if (guard.page) return sendPage(guard.page, request.method === 'HEAD');
  const row = guard.row;
  const file = await env.DB.prepare(
    'SELECT id, name, size, mime, r2_key FROM transfer_files WHERE id = ? AND transfer_id = ?',
  ).bind(fileId, id).first();
  if (!file) return sendPage(renderTransferNoticePage('file_missing'), request.method === 'HEAD');
  let object;
  try {
    object = await env.FILES.get(file.r2_key);
  } catch {
    object = null;
  }
  if (!object) return sendPage(renderTransferNoticePage('file_missing'), request.method === 'HEAD');

  if (request.method === 'GET') {
    try { await recordTransferDownload(env, id, fileId, now); } catch { /* statistiques facultatives */ }
  }
  const headers = {
    'content-type': file.mime || 'application/octet-stream',
    'content-length': String(Number(file.size)),
    'content-disposition': contentDisposition(file.name),
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "sandbox; default-src 'none'",
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
  };
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  const body = object.body !== undefined && object.body !== null ? object.body : await object.arrayBuffer();
  return new Response(body, { status: 200, headers });
}

/* ---------------------------------- ZIP ---------------------------------- */

function dedupeNames(names) {
  const used = new Map();
  return names.map((raw) => {
    const name = raw || 'fichier';
    const key = name.toLowerCase();
    const count = (used.get(key) || 0) + 1;
    used.set(key, count);
    if (count === 1) return name;
    const dot = name.lastIndexOf('.');
    if (dot > 0) return `${name.slice(0, dot)} (${count})${name.slice(dot)}`;
    return `${name} (${count})`;
  });
}

function makeZipPlan(files, now = new Date()) {
  const names = dedupeNames(files.map((file) => file.name));
  const { time, date } = dosDateTime(now instanceof Date ? now : new Date(now));
  let offset = 0;
  const entries = [];
  const centrals = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const nameBytes = textEncoder.encode(names[index]);
    const size = Number(file.size) >>> 0;
    const checksum = Number(file.crc32) >>> 0;
    const localOffset = offset;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, localOffset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    entries.push({ key: file.r2_key, local });

    offset = localOffset + local.length + size;
  }
  const centralOffset = offset;
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const central = new Uint8Array(centralSize);
  let cursor = 0;
  for (const part of centrals) {
    central.set(part, cursor);
    cursor += part.length;
  }
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralOffset, true);
  ev.setUint16(20, 0, true);
  return { entries, central, eocd, totalLength: centralOffset + centralSize + 22 };
}

function createStoredZipStream(bucket, plan) {
  let index = 0;
  let reader = null;
  let tailSent = false;
  return new ReadableStream({
    async pull(controller) {
      try {
        if (reader) {
          const { done, value } = await reader.read();
          if (done) {
            reader = null;
          } else {
            controller.enqueue(value);
            return;
          }
        }
        if (index < plan.entries.length) {
          const entry = plan.entries[index];
          index += 1;
          controller.enqueue(entry.local);
          const object = await bucket.get(entry.key);
          if (!object) throw new Error('Fichier absent du stockage.');
          if (object.body && typeof object.body.getReader === 'function') {
            reader = object.body.getReader();
            return;
          }
          const data = object.body instanceof Uint8Array
            ? object.body
            : new Uint8Array(await object.arrayBuffer());
          if (data.byteLength) controller.enqueue(data);
          return;
        }
        if (!tailSent) {
          tailSent = true;
          controller.enqueue(plan.central);
          controller.enqueue(plan.eocd);
          controller.close();
        }
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

export async function handleTransferZip(request, env, id) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
  if (!env.FILES) return sendPage(renderTransferUnavailablePage(503), request.method === 'HEAD');
  await ensureShareSchema(env);
  const now = Date.now();
  const guard = await transferDownloadGuard(env, request, id, now);
  if (guard.redirect) return guard.redirect;
  if (guard.page) return sendPage(guard.page, request.method === 'HEAD');
  const files = await loadTransferFiles(env, id);
  if (!files.length) return sendPage(renderTransferNoticePage('file_missing'), request.method === 'HEAD');
  if (typeof env.FILES.head === 'function') {
    const heads = await Promise.all(files.map((file) => env.FILES.head(file.r2_key).catch(() => null)));
    if (heads.some((head) => !head)) return sendPage(renderTransferNoticePage('file_missing'), request.method === 'HEAD');
  }
  const plan = makeZipPlan(files, new Date(now));
  const headers = {
    'content-type': 'application/zip',
    'content-length': String(plan.totalLength),
    'content-disposition': `attachment; filename="boussole-transfert-${id.slice(0, 8)}.zip"`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
  };
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  try { await recordTransferDownload(env, id, null, now, { zipFile: false }); } catch { /* facultatif */ }
  const stream = createStoredZipStream(env.FILES, plan);
  return new Response(stream, { status: 200, headers });
}

/* ----------------------------- Page /t/:id ------------------------------- */

export async function handleTransferPage(request, env, ctx, id) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
  }
  const head = request.method === 'HEAD';
  if (!env.DB || !env.FILES) {
    return sendPage(renderTransferUnavailablePage(503), head);
  }
  await ensureShareSchema(env);
  const row = await loadTransfer(env, id);
  const now = Date.now();
  if (!row) return sendPage(renderTransferNoticePage('missing'), head);
  const status = effectiveStatus(row, now);
  if (status === 'uploading') return sendPage(renderTransferNoticePage('missing'), head);
  if (status === 'deleted') return sendPage(renderTransferNoticePage('deleted'), head);
  if (status === 'expired') return sendPage(renderTransferNoticePage('expired', { expiresAt: Number(row.expires_at) }), head);

  const files = await loadTransferFiles(env, id);
  if (row.password_hash) {
    let secret;
    try { secret = await getShareSecret(env); } catch { return sendPage(renderTransferUnavailablePage(503), head); }
    const allowed = await transferAccessGranted(env, request, row, secret, now);
    if (!allowed) {
      const page = renderTransferPasswordPage({
        id,
        transfer: row,
        fileCount: row.file_count || files.length,
        totalSize: row.total_size || files.reduce((sum, file) => sum + Number(file.size), 0),
      });
      return sendPage(page, head);
    }
  }
  const page = renderTransferRecipientPage({ id, transfer: row, files });
  return sendPage(page, head);
}

/* --------------------------------- Routage ------------------------------- */

export async function handleTransfersRoute(request, env, ctx, url) {
  const path = url.pathname;
  if (path === '/api/transfers') return handleTransferCreate(request, env, ctx);

  const pageMatch = /^\/t\/([A-Za-z0-9_-]{16,32})\/?$/.exec(path);
  if (pageMatch) return handleTransferPage(request, env, ctx, pageMatch[1]);

  const fileMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/files\/([A-Za-z0-9-]{8,40})$/.exec(path);
  if (fileMatch) return handleTransferFile(request, env, fileMatch[1], fileMatch[2]);

  const zipMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/zip$/.exec(path);
  if (zipMatch) return handleTransferZip(request, env, zipMatch[1]);

  const uploadMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/files$/.exec(path);
  if (uploadMatch) return handleTransferUpload(request, env, uploadMatch[1]);

  const completeMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/complete$/.exec(path);
  if (completeMatch) return handleTransferComplete(request, env, completeMatch[1]);

  const statusMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/status$/.exec(path);
  if (statusMatch) return handleTransferStatus(request, env, statusMatch[1]);

  const unlockMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})\/unlock$/.exec(path);
  if (unlockMatch) return handleTransferUnlock(request, env, unlockMatch[1]);

  const metaMatch = /^\/api\/transfers\/([A-Za-z0-9_-]{16,32})$/.exec(path);
  if (metaMatch) {
    if (request.method === 'DELETE') return handleTransferDelete(request, env, metaMatch[1]);
    return handleTransferMeta(request, env, metaMatch[1]);
  }

  if (path === '/t' || path === '/t/' || path.startsWith('/t/')) {
    return sendPage(renderTransferNoticePage('missing'), request.method === 'HEAD');
  }
  if (path.startsWith('/api/transfers')) {
    return errorResponse(404, 'not_found', 'Route inconnue.');
  }
  return null;
}
