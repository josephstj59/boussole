/* Boussole — schéma D1, limitation de débit et nettoyage du partage.
   Aucune donnée n’est stockée en mémoire comme source de vérité : D1 et R2
   restent les seuls stockages persistants. */

import {
  TRANSFER_LIMITS, LINK_LIMITS, RATE_LIMITS, randomToken, hmacBase64Url, clientIp, utcDayString,
} from './util.js';

const schemaPromises = new WeakMap();

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS share_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS share_rate (
    bucket TEXT NOT NULL,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (bucket, window_start)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_share_rate_expires ON share_rate (expires_at)`,
  `CREATE TABLE IF NOT EXISTS short_links (
    id TEXT PRIMARY KEY,
    target_url TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    disabled_at INTEGER,
    owner_hash TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    last_click_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_short_links_expires ON short_links (expires_at)`,
  `CREATE TABLE IF NOT EXISTS short_link_days (
    link_id TEXT NOT NULL,
    day TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (link_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS short_link_countries (
    link_id TEXT NOT NULL,
    country TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (link_id, country)
  )`,
  `CREATE TABLE IF NOT EXISTS short_link_visitors (
    link_id TEXT NOT NULL,
    visitor_hash TEXT NOT NULL,
    first_seen_at INTEGER NOT NULL,
    PRIMARY KEY (link_id, visitor_hash)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_short_link_visitors_seen ON short_link_visitors (link_id, first_seen_at)`,
  `CREATE INDEX IF NOT EXISTS idx_short_link_visitors_age ON short_link_visitors (first_seen_at)`,
  `CREATE INDEX IF NOT EXISTS idx_short_link_days_day ON short_link_days (day)`,
  `CREATE INDEX IF NOT EXISTS idx_short_link_countries_link ON short_link_countries (link_id)`,
  `CREATE TABLE IF NOT EXISTS transfers (
    id TEXT PRIMARY KEY,
    owner_hash TEXT NOT NULL,
    password_hash TEXT,
    password_salt TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    ready_at INTEGER,
    status TEXT NOT NULL DEFAULT 'uploading',
    status_at INTEGER,
    total_size INTEGER NOT NULL DEFAULT 0,
    file_count INTEGER NOT NULL DEFAULT 0,
    downloads INTEGER NOT NULL DEFAULT 0,
    last_download_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transfers_status_expires ON transfers (status, expires_at)`,
  `CREATE TABLE IF NOT EXISTS transfer_files (
    id TEXT PRIMARY KEY,
    transfer_id TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime TEXT NOT NULL,
    crc32 INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    downloads INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transfer_files_transfer ON transfer_files (transfer_id)`,
];

export function ensureShareSchema(env) {
  if (!env || !env.DB) return Promise.reject(new Error('Base de données indisponible.'));
  const db = env.DB;
  if (schemaPromises.has(db)) return schemaPromises.get(db);
  const promise = (async () => {
    for (const sql of SCHEMA_STATEMENTS) await db.prepare(sql).run();
  })();
  schemaPromises.set(db, promise);
  promise.catch(() => schemaPromises.delete(db));
  return promise;
}

export async function getShareSecret(env) {
  await ensureShareSchema(env);
  const read = () => env.DB.prepare('SELECT value FROM share_meta WHERE key = ?').bind('hmac_secret').first();
  let row = await read();
  if (!row || !row.value) {
    const generated = randomToken(32);
    await env.DB.prepare('INSERT OR IGNORE INTO share_meta (key, value) VALUES (?, ?)').bind('hmac_secret', generated).run();
    row = await read();
  }
  if (!row || !row.value) throw new Error('Secret serveur indisponible.');
  return row.value;
}

/** Compteur atomique par fenêtre (D1). L’identité fournie est déjà un hachage. */
export async function consumeRate(env, { scope, identity, windowSec, limit, now = Date.now() }) {
  const windowStart = Math.floor(now / 1000 / windowSec) * windowSec;
  const bucket = `${scope}:${identity}`;
  const expiresAt = (windowStart + windowSec) * 1000;
  await env.DB.prepare(
    `INSERT INTO share_rate (bucket, window_start, count, expires_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1`,
  ).bind(bucket, windowStart, expiresAt).run();
  const row = await env.DB.prepare('SELECT count FROM share_rate WHERE bucket = ? AND window_start = ?')
    .bind(bucket, windowStart)
    .first();
  const count = Number(row && row.count) || 0;
  return {
    allowed: count <= limit,
    count,
    limit,
    retryAfterSec: Math.max(1, Math.ceil((expiresAt - now) / 1000)),
  };
}

/** Identité de débit anonyme : HMAC de l’adresse IP avec un sel tournant chaque jour. */
export async function requestIdentity(secret, request, env, now, salt = '') {
  const ip = clientIp(request, env);
  return (await hmacBase64Url(secret, `rate:${utcDayString(now)}:${salt}:${ip}`)).slice(0, 32);
}

export async function enforceRateChecks(env, checks) {
  for (const check of checks) {
    const result = await consumeRate(env, check);
    if (!result.allowed) return result;
  }
  return null;
}

export async function rateLimitedResponse(result, message) {
  const minutes = Math.max(1, Math.ceil(result.retryAfterSec / 60));
  return new Response(
    JSON.stringify({
      error: `${message} Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
      code: 'rate_limited',
    }),
    {
      status: 429,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'retry-after': String(result.retryAfterSec),
        'x-content-type-options': 'nosniff',
      },
    },
  );
}

/* ------------------------------- Nettoyage -------------------------------- */

/** Supprime les objets R2 puis les lignes D1 d’un transfert. Lève en cas d’échec R2. */
export async function purgeTransferFiles(env, transferId) {
  const { results } = await env.DB.prepare('SELECT r2_key FROM transfer_files WHERE transfer_id = ?').bind(transferId).all();
  const rows = results || [];
  if (!rows.length) return 0;
  if (!env.FILES) throw new Error('Stockage objet indisponible.');
  await env.FILES.delete(rows.map((row) => row.r2_key));
  await env.DB.prepare('DELETE FROM transfer_files WHERE transfer_id = ?').bind(transferId).run();
  return rows.length;
}

export async function deleteLinkData(env, linkId) {
  await env.DB.prepare('DELETE FROM short_link_days WHERE link_id = ?').bind(linkId).run();
  await env.DB.prepare('DELETE FROM short_link_countries WHERE link_id = ?').bind(linkId).run();
  await env.DB.prepare('DELETE FROM short_link_visitors WHERE link_id = ?').bind(linkId).run();
  await env.DB.prepare('DELETE FROM short_links WHERE id = ?').bind(linkId).run();
}

export async function sumActiveTransferBytes(env, now = Date.now()) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(total_size), 0) AS total FROM transfers WHERE status IN ('uploading', 'ready') AND expires_at > ?`,
  ).bind(now).first();
  return Number(row && row.total) || 0;
}

/**
 * Nettoyage automatique, appelé à chaque requête de partage (au plus toutes les
 * 5 minutes par isolat). Il supprime les fichiers R2 des transferts expirés,
 * les transferts jamais finalisés après 1 h, les restes de suppression et les
 * liens courts expirés depuis plus de 7 jours.
 */
export async function cleanupShareStorage(env, { now = Date.now() } = {}) {
  if (!env || !env.DB) return { purged: 0, tombstones: 0, links: 0, files: 0 };
  await ensureShareSchema(env);
  const stats = { purged: 0, tombstones: 0, links: 0, files: 0 };
  const staleUploadBefore = now - TRANSFER_LIMITS.uploadingTtlMs;
  const tombstoneCutoff = now - TRANSFER_LIMITS.tombstoneMs;

  // 1) Transferts actifs arrivés à expiration, ou jamais finalisés depuis 1 h.
  const active = await env.DB.prepare(
    `SELECT id FROM transfers
     WHERE status IN ('uploading', 'ready')
       AND (expires_at <= ? OR (status = 'uploading' AND created_at <= ?))
     LIMIT 20`,
  ).bind(now, staleUploadBefore).all();
  for (const row of active.results || []) {
    await env.DB.prepare(
      `UPDATE transfers SET status = 'expired', status_at = ?, total_size = 0, file_count = 0
       WHERE id = ? AND status IN ('uploading', 'ready')`,
    ).bind(now, row.id).run();
    try {
      stats.files += await purgeTransferFiles(env, row.id);
      stats.purged += 1;
    } catch {
      /* Les fichiers restent référencés : le prochain nettoyage réessaiera. */
    }
  }

  // 2) Tombstones : finir de purger les fichiers restants, puis retirer après 30 jours.
  const tombstones = await env.DB.prepare(
    `SELECT id, status_at FROM transfers
     WHERE status IN ('deleted', 'expired')
       AND (status_at <= ? OR EXISTS (SELECT 1 FROM transfer_files f WHERE f.transfer_id = transfers.id))
     LIMIT 20`,
  ).bind(tombstoneCutoff).all();
  for (const row of tombstones.results || []) {
    let filesLeft = true;
    try {
      stats.files += await purgeTransferFiles(env, row.id);
      filesLeft = false;
    } catch {
      filesLeft = true;
    }
    if (!filesLeft && (Number(row.status_at) || 0) <= tombstoneCutoff) {
      await env.DB.prepare("DELETE FROM transfers WHERE id = ? AND status IN ('deleted', 'expired')").bind(row.id).run();
      stats.tombstones += 1;
    }
  }

  // 3) Liens courts expirés depuis plus de 7 jours : supprimer le lien et ses statistiques.
  const linkCutoff = now - 7 * 24 * 60 * 60 * 1000;
  const links = await env.DB.prepare(
    'SELECT id FROM short_links WHERE expires_at IS NOT NULL AND expires_at <= ? LIMIT 20',
  ).bind(linkCutoff).all();
  for (const row of links.results || []) {
    await deleteLinkData(env, row.id);
    stats.links += 1;
  }

  // 4) Purger les compteurs de débit échus.
  await env.DB.prepare('DELETE FROM share_rate WHERE expires_at <= ?').bind(now).run();

  // 5) Rétention bornée des statistiques : empreintes visiteurs conservées au
  //    maximum 30 jours, série quotidienne limitée à la fenêtre affichée (30 j).
  const visitorCutoff = now - LINK_LIMITS.visitorRetentionDays * 24 * 60 * 60 * 1000;
  await env.DB.prepare('DELETE FROM short_link_visitors WHERE first_seen_at <= ?').bind(visitorCutoff).run();
  const oldestDay = utcDayString(now - LINK_LIMITS.statsDays * 24 * 60 * 60 * 1000);
  await env.DB.prepare('DELETE FROM short_link_days WHERE day < ?').bind(oldestDay).run();
  return stats;
}

let lastCleanupAt = 0;
let cleanupRunning = false;

/** Planifie le nettoyage sans ralentir la réponse (waitUntil si disponible). */
export function maybeCleanup(env, ctx, now = Date.now()) {
  if (!env || !env.DB || cleanupRunning) return;
  if (now - lastCleanupAt < 5 * 60 * 1000) return;
  lastCleanupAt = now;
  cleanupRunning = true;
  const task = cleanupShareStorage(env, { now })
    .catch(() => {
      lastCleanupAt = 0;
    })
    .finally(() => {
      cleanupRunning = false;
    });
  if (ctx && typeof ctx.waitUntil === 'function') {
    try {
      ctx.waitUntil(task);
      return;
    } catch {
      /* on laisse la promesse s’exécuter sans attendre */
    }
  }
  task.catch(() => {});
}

export { RATE_LIMITS };
