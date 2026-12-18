/* Relais IA (/api/ai) : état public, quotas durables (D1) et exécution des
   tâches via le fournisseur détecté. Aucune clé ni erreur brute du fournisseur
   n’est renvoyée au navigateur. */

import { jsonError } from './fetch-proxy.js';
import { AIError, jsonResponse, parseJsonLoose } from './util.js';
import {
  providerConfig,
  prepareProvider,
  getAIStatus as readAIStatus,
  executeProviderTask,
  publicLimits,
  resetAICache,
} from './providers.js';
import { getCachedCapabilities, noteCapabilityFailure } from './caps.js';
import {
  buildTask,
  taskCost,
  AI_MAX_TEXT_CHARS,
  AI_MAX_SUBJECT_CHARS,
  AI_MAX_DOC_CHARS,
  AI_MAX_CHAT_MESSAGES,
  AI_MAX_IMAGE_BYTES,
  AI_MAX_AUDIO_BYTES,
} from './tasks.js';

export { resetAICache, AI_MAX_TEXT_CHARS, AI_MAX_SUBJECT_CHARS, AI_MAX_DOC_CHARS };

export const AI_QUOTA = {
  perMinute: 12,
  perIpDay: 80,
  globalDay: 300,
  mediaPerIpDay: 12,
  mediaGlobalDay: 60,
  weights: { text: 1, vision: 2, audio: 2, image: 4, tts: 4 },
};

const AI_MAX_BODY_BYTES = 12 * 1024 * 1024;
const AI_TEXT_BODY_BYTES = 128 * 1024;
const AI_RATE_WINDOW_MS = 60 * 1000;
const aiRateBuckets = new Map();
const aiSchemaReady = new WeakMap();

const LIMITS = publicLimits(AI_QUOTA, {
  text: AI_MAX_TEXT_CHARS,
  subject: AI_MAX_SUBJECT_CHARS,
  document: AI_MAX_DOC_CHARS,
  chatMessages: AI_MAX_CHAT_MESSAGES,
  imageBytes: AI_MAX_IMAGE_BYTES,
  audioBytes: AI_MAX_AUDIO_BYTES,
});

function isSameOriginAiRequest(request) {
  // Les navigateurs récents indiquent l’origine de la requête : un appel
  // depuis un autre site arrive avec « cross-site » et il est refusé. Derrière
  // un proxy de prévisualisation, l’en-tête Host peut différer de l’origine
  // publique : on ne compare donc l’en-tête Origin que s’il n’y a pas de
  // Sec-Fetch-Site.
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

const aiGlobalBucket = { dayStart: 0, count: 0, mediaCount: 0 };

/* Limite en mémoire par isolat (repli si D1 est absent ou en panne).
   commit=false vérifie sans consommer ; commit=true consomme le quota. */
function memoryQuotaCheck(ip, now = Date.now(), cost = 1, media = false, { commit = false } = {}) {
  // Sans en-tête Cloudflare (tests, tâches internes), on ne limite pas.
  if (!ip) return { ok: true };
  const dayStart = Math.floor(now / 86400000) * 86400000;
  const limited = (code, message) => ({ ok: false, status: 429, code, message });
  const bucket = aiRateBuckets.get(ip);
  const minuteReset = !bucket || now - bucket.start >= AI_RATE_WINDOW_MS;
  const count = minuteReset ? 0 : bucket.count;
  const sameDay = Boolean(bucket) && bucket.dayStart === dayStart;
  const dayCount = sameDay ? bucket.dayCount : 0;
  const mediaCount = sameDay ? bucket.mediaCount : 0;
  const globalSame = aiGlobalBucket.dayStart === dayStart;
  const globalCount = globalSame ? aiGlobalBucket.count : 0;
  const globalMedia = globalSame ? aiGlobalBucket.mediaCount : 0;
  if (count + cost > AI_QUOTA.perMinute) {
    return limited('ai_rate_limited', 'Trop de demandes au modèle IA. Patientez une minute avant de réessayer.');
  }
  if (dayCount + cost > AI_QUOTA.perIpDay) {
    return limited('ai_quota_reached', 'Quota quotidien du modèle IA atteint pour cette connexion. Réessayez demain.');
  }
  if (media && mediaCount + 1 > AI_QUOTA.mediaPerIpDay) {
    return limited('ai_media_quota', 'Quota quotidien des outils IA multimédias atteint pour cette connexion. Réessayez demain.');
  }
  if (globalCount + cost > AI_QUOTA.globalDay) {
    return limited('ai_quota_reached', 'Le quota quotidien du modèle IA est atteint. Réessayez demain.');
  }
  if (media && globalMedia + 1 > AI_QUOTA.mediaGlobalDay) {
    return limited('ai_media_quota', 'Le quota quotidien des outils IA multimédias est atteint. Réessayez demain.');
  }
  if (!commit) return { ok: true };
  if (aiRateBuckets.size > 500) {
    for (const [key, old] of aiRateBuckets) {
      if (now - old.dayStart >= 86400000) aiRateBuckets.delete(key);
    }
  }
  let target = bucket;
  if (!target) {
    target = { start: now, count: 0, dayStart, dayCount: 0, mediaCount: 0 };
    aiRateBuckets.set(ip, target);
  }
  if (minuteReset) {
    target.start = now;
    target.count = 0;
  }
  if (!sameDay) {
    target.dayStart = dayStart;
    target.dayCount = 0;
    target.mediaCount = 0;
  }
  target.count += cost;
  target.dayCount += cost;
  if (media) target.mediaCount += 1;
  if (!globalSame) {
    aiGlobalBucket.dayStart = dayStart;
    aiGlobalBucket.count = 0;
    aiGlobalBucket.mediaCount = 0;
  }
  aiGlobalBucket.count += cost;
  if (media) aiGlobalBucket.mediaCount += 1;
  return { ok: true };
}

async function hashAiIp(ip) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
  return [...new Uint8Array(digest).slice(0, 12)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function ensureAIQuotaSchema(db) {
  if (!db || typeof db.prepare !== 'function') return Promise.resolve(false);
  let ready = aiSchemaReady.get(db);
  if (!ready) {
    ready = Promise.resolve()
      .then(() => db.prepare('CREATE TABLE IF NOT EXISTS ai_usage (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)').run())
      .then(() => true)
      .catch(() => {
        aiSchemaReady.delete(db);
        return false;
      });
    aiSchemaReady.set(db, ready);
  }
  return ready;
}

async function consumeAIQuota(db, key, now, resetAt, limit, amount = 1) {
  const row = await db
    .prepare(
      'INSERT INTO ai_usage (key, count, reset_at) VALUES (?1, ?5, ?2) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN reset_at <= ?3 THEN ?5 ELSE count + ?5 END, reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END WHERE reset_at <= ?3 OR count + ?5 <= ?4 RETURNING count',
    )
    .bind(key, resetAt, now, limit, amount)
    .first();
  return Boolean(row);
}

async function readAIUsage(db, key, now) {
  const row = await db.prepare('SELECT count, reset_at FROM ai_usage WHERE key = ?1').bind(key).first();
  if (!row || Number(row.reset_at) <= now) return 0;
  return Number(row.count) || 0;
}

/* Vérifie tous les plafonds D1 sans rien consommer. */
async function d1QuotaCheck(db, ipHash, now, cost, media, dayKey, minuteStart) {
  const limited = (code, message) => ({ ok: false, status: 429, code, message });
  if (ipHash) {
    const minute = await readAIUsage(db, `ipm:${ipHash}:${minuteStart}`, now);
    if (minute + cost > AI_QUOTA.perMinute) return limited('ai_rate_limited', 'Trop de demandes au modèle IA. Patientez une minute avant de réessayer.');
    const ipDay = await readAIUsage(db, `ipd:${ipHash}:${dayKey}`, now);
    if (ipDay + cost > AI_QUOTA.perIpDay) return limited('ai_quota_reached', 'Quota quotidien du modèle IA atteint pour cette connexion. Réessayez demain.');
    if (media) {
      const ipMedia = await readAIUsage(db, `med:${ipHash}:${dayKey}`, now);
      if (ipMedia + 1 > AI_QUOTA.mediaPerIpDay) return limited('ai_media_quota', 'Quota quotidien des outils IA multimédias atteint pour cette connexion. Réessayez demain.');
    }
  }
  const global = await readAIUsage(db, `all:${dayKey}`, now);
  if (global + cost > AI_QUOTA.globalDay) return limited('ai_quota_reached', 'Le quota quotidien du modèle IA est atteint. Réessayez demain.');
  if (media) {
    const globalMedia = await readAIUsage(db, `medall:${dayKey}`, now);
    if (globalMedia + 1 > AI_QUOTA.mediaGlobalDay) return limited('ai_media_quota', 'Le quota quotidien des outils IA multimédias est atteint. Réessayez demain.');
  }
  return { ok: true };
}

/* Contrôle préalable sans consommation, avant toute récupération externe
   (Open-Meteo, page Web, YouTube). */
async function peekAIQuota(request, env, cost = 1, media = false) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  const now = Date.now();
  const db = env?.DB;
  if (db && typeof db.prepare === 'function') {
    try {
      if (await ensureAIQuotaSchema(db)) {
        const minuteStart = Math.floor(now / AI_RATE_WINDOW_MS) * AI_RATE_WINDOW_MS;
        const dayStart = Math.floor(now / 86400000) * 86400000;
        const dayKey = new Date(dayStart).toISOString().slice(0, 10);
        const ipHash = ip ? await hashAiIp(ip) : '';
        return await d1QuotaCheck(db, ipHash, now, cost, media, dayKey, minuteStart);
      }
    } catch {
      /* D1 indisponible : repli en mémoire */
    }
  }
  return memoryQuotaCheck(ip, now, cost, media, { commit: false });
}

/* Quota durable si le binding D1 « DB » est présent ; sinon limite en mémoire
   par isolat. Les adresses IP sont hachées avant d’être stockées. */
async function checkAIQuota(request, env, cost = 1, media = false) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  const now = Date.now();
  const db = env?.DB;
  if (db && typeof db.prepare === 'function') {
    try {
      if (await ensureAIQuotaSchema(db)) {
        const minuteStart = Math.floor(now / AI_RATE_WINDOW_MS) * AI_RATE_WINDOW_MS;
        const dayStart = Math.floor(now / 86400000) * 86400000;
        const nextDay = dayStart + 86400000;
        const dayKey = new Date(dayStart).toISOString().slice(0, 10);
        const ipHash = ip ? await hashAiIp(ip) : '';
        const state = await d1QuotaCheck(db, ipHash, now, cost, media, dayKey, minuteStart);
        if (!state.ok) return state;
        const limited = (code, message) => ({ ok: false, status: 429, code, message });
        const okGlobal = await consumeAIQuota(db, `all:${dayKey}`, now, nextDay, AI_QUOTA.globalDay, cost);
        if (!okGlobal) return limited('ai_quota_reached', 'Le quota quotidien du modèle IA est atteint. Réessayez demain.');
        if (media) {
          const okMediaGlobal = await consumeAIQuota(db, `medall:${dayKey}`, now, nextDay, AI_QUOTA.mediaGlobalDay, 1);
          if (!okMediaGlobal) return limited('ai_media_quota', 'Le quota quotidien des outils IA multimédias est atteint. Réessayez demain.');
        }
        if (ipHash) {
          const okMinute = await consumeAIQuota(db, `ipm:${ipHash}:${minuteStart}`, now, minuteStart + AI_RATE_WINDOW_MS, AI_QUOTA.perMinute, cost);
          if (!okMinute) return limited('ai_rate_limited', 'Trop de demandes au modèle IA. Patientez une minute avant de réessayer.');
          const okIpDay = await consumeAIQuota(db, `ipd:${ipHash}:${dayKey}`, now, nextDay, AI_QUOTA.perIpDay, cost);
          if (!okIpDay) return limited('ai_quota_reached', 'Quota quotidien du modèle IA atteint pour cette connexion. Réessayez demain.');
          if (media) {
            const okMedia = await consumeAIQuota(db, `med:${ipHash}:${dayKey}`, now, nextDay, AI_QUOTA.mediaPerIpDay, 1);
            if (!okMedia) return limited('ai_media_quota', 'Quota quotidien des outils IA multimédias atteint pour cette connexion. Réessayez demain.');
          }
        }
        return { ok: true };
      }
    } catch {
      /* D1 indisponible : on retombe sur la limite en mémoire. */
    }
  }
  return memoryQuotaCheck(ip, now, cost, media, { commit: true });
}

async function readLimitedText(request, maxBytes) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) return { tooLarge: true, text: '' };
  if (!request.body) return { tooLarge: false, text: '' };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* le flux est déjà fermé */
      }
      return { tooLarge: true, text: '' };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, text: new TextDecoder().decode(bytes) };
}

export async function getAIStatus(env = {}, fetchImpl = fetch) {
  return readAIStatus(env, fetchImpl, LIMITS);
}

/* Messages clairs pour les capacités images / voix non disponibles. */
function capabilityUnavailableMessage(kind, reason = '') {
  if (kind === 'image') {
    if (reason === 'quota') return 'La génération et la modification d’images ne sont pas disponibles avec la clé IA actuelle : le quota du fournisseur pour les images est insuffisant.';
    if (reason === 'model') return 'Le modèle d’images n’est pas disponible avec la clé IA actuelle.';
    return 'La génération et la modification d’images ne sont pas disponibles avec la clé IA actuelle.';
  }
  if (reason === 'quota') return 'La synthèse vocale n’est pas disponible avec la clé IA actuelle (quota du fournisseur insuffisant).';
  if (reason === 'model') return 'Le modèle de synthèse vocale n’est pas disponible avec la clé IA actuelle.';
  return 'La synthèse vocale n’est pas disponible avec la clé IA actuelle.';
}

/* Classe les échecs d’une vraie demande qui prouvent qu’une capacité est
   indisponible. Les erreurs passagères (réseau, modèle occupé) ne sont pas
   mémorisées. */
function capabilityFailureReason(error) {
  if (!(error instanceof AIError)) return '';
  if (error.code === 'feature_unavailable') return /quota/i.test(error.message) ? 'quota' : '';
  if (error.code === 'ai_model_unavailable') return 'model';
  if (error.code === 'ai_auth') return 'auth';
  if (error.code === 'ai_empty_image' || error.code === 'ai_empty_audio') return 'unsupported';
  return '';
}

export async function handleAI(request, env = {}, fetchImpl = fetch) {
  if (request.method === 'GET') {
    return jsonResponse(await getAIStatus(env, fetchImpl));
  }
  if (request.method !== 'POST') return jsonError(405, 'Méthode non autorisée.', 'method_not_allowed');
  if (!isSameOriginAiRequest(request)) return jsonError(403, 'Requête refusée.', 'forbidden');

  const cfg = providerConfig(env);
  if (!cfg) {
    return jsonError(503, 'Le modèle IA n’est pas configuré sur le serveur. Utilisez le mode local en attendant.', 'ai_not_configured');
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return jsonError(415, 'Format de requête non pris en charge.', 'unsupported_media_type');
  }

  let body;
  try {
    body = await readLimitedText(request, AI_MAX_BODY_BYTES);
  } catch {
    return jsonError(400, 'Requête invalide.', 'invalid_request');
  }
  if (body.tooLarge) return jsonError(413, 'Fichier ou texte trop volumineux pour le modèle IA.', 'payload_too_large');

  let payload;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return jsonError(400, 'Requête invalide.', 'invalid_json');
  }
  const taskName = typeof payload?.task === 'string' ? payload.task : '';
  const mediaTask = ['image', 'vision', 'audio', 'tts'].includes(taskName);
  if (!mediaTask && body.text.length > AI_TEXT_BODY_BYTES) {
    return jsonError(413, 'Texte trop long pour le modèle IA.', 'payload_too_large');
  }

  const prepared = await prepareProvider(cfg, fetchImpl);
  if (prepared.invalid) {
    return jsonError(503, 'Le modèle IA n’est pas disponible pour le moment (clé refusée ou droits insuffisants).', 'ai_auth');
  }
  if (taskName === 'image' || taskName === 'tts') {
    // On ne teste jamais une capacité avec un appel de génération dédié :
    // seule une demande réelle peut révéler un quota insuffisant, et ce
    // résultat est ensuite réutilisé. Un échec déjà connu bloque tout de suite.
    const cachedCaps = await getCachedCapabilities(cfg, env);
    if (cachedCaps?.[taskName]?.ok === false) {
      return jsonError(503, capabilityUnavailableMessage(taskName, cachedCaps[taskName].reason), 'feature_unavailable');
    }
  }

  const preMedia = ['image', 'tts', 'vision', 'audio'].includes(taskName);
  const preCost = taskName === 'image' || taskName === 'tts' ? 4 : taskName === 'vision' || taskName === 'audio' ? 2 : 1;
  const preQuota = await peekAIQuota(request, env, preCost, preMedia);
  if (!preQuota.ok) return jsonError(preQuota.status, preQuota.message, preQuota.code);

  let built;
  try {
    built = await buildTask(payload, cfg, fetchImpl, env);
  } catch (error) {
    if (error instanceof AIError) return jsonError(error.status, error.message, error.code);
    return jsonError(500, 'Erreur interne du relais IA.', 'ai_internal');
  }
  if (built.error) return jsonError(built.error.status, built.error.message, built.error.code);

  const { cost, media } = taskCost(built);
  const quota = await checkAIQuota(request, env, cost, media);
  if (!quota.ok) return jsonError(quota.status, quota.message, quota.code);

  let out;
  try {
    out = await executeProviderTask(cfg, built, fetchImpl);
  } catch (error) {
    if (taskName === 'image' || taskName === 'tts') {
      const reason = capabilityFailureReason(error);
      if (reason) {
        await noteCapabilityFailure(cfg, env, taskName, reason);
        return jsonError(503, capabilityUnavailableMessage(taskName, reason), 'feature_unavailable');
      }
    }
    if (error instanceof AIError) return jsonError(error.status, error.message, error.code);
    return jsonError(502, 'Le modèle IA est momentanément injoignable. Réessayez.', 'ai_unreachable');
  }

  const response = {
    text: out.text || '',
    model: out.model || built.model || cfg.textModel || '',
  };
  if (out.image) response.image = out.image;
  if (out.audio) response.audio = out.audio;
  if (built.json) {
    const parsed = parseJsonLoose(out.text);
    if (!parsed || typeof parsed !== 'object') {
      return jsonError(502, 'Le modèle IA n’a pas renvoyé un format exploitable. Réessayez.', 'ai_bad_json');
    }
    response.data = parsed;
  }
  if (built.meta) {
    for (const key of ['checks', 'score', 'page', 'pages', 'sources', 'fetchedAt', 'video', 'place']) {
      if (built.meta[key] !== undefined) response[key] = built.meta[key];
    }
  }
  return jsonResponse(response);
}
