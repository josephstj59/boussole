/* Boussole — relais de téléchargement YouTube (outils YTMP3 et YTMP4).
   Le navigateur envoie un lien YouTube et un format ; le Worker interroge
   l’API tierce « YouTube Info & Download API » (RapidAPI) avec la clé
   RAPIDAPI_KEY, gardée dans l’environnement, suit la progression et renvoie
   un lien de téléchargement temporaire. Aucun fichier ne transite par le
   Worker. */

import { isAllowedPublicUrl, jsonError } from '../ai/fetch-proxy.js';
import { parseYoutubeId } from '../ai/url-tasks.js';

export const YOUTUBE_API_HOST = 'youtube-info-download-api.p.rapidapi.com';
const API_BASE = `https://${YOUTUBE_API_HOST}`;
const PROGRESS_BASE = 'https://p.savenow.to/api/progress';

export const YTDL_LIMITS = {
  mp3Bitrates: [128, 192, 256, 320],
  mp4Qualities: ['360', '480', '720', '1080'],
  defaultBitrate: 320,
  defaultQuality: '720',
  perIpWindowMs: 10 * 60 * 1000,
  perIpMax: 15,
  pollIntervalMs: 1500,
  pollBudgetMs: 55000,
  maxBodyBytes: 4096,
};

const REQUEST_TIMEOUT_MS = 15000;
const PROGRESS_TIMEOUT_MS = 10000;
const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const JOB_FAILED_MESSAGE = 'La conversion a échoué. Vérifiez que la vidéo est accessible puis réessayez.';
const PROGRESS_UNAVAILABLE_MESSAGE = 'Le service de téléchargement ne répond pas pour le moment. Réessayez dans un instant.';

const rateBuckets = new Map();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function methodNotAllowed(allowed) {
  return json({ error: 'Méthode non autorisée.', code: 'method_not_allowed' }, 405, { allow: allowed });
}

const jobFailed = () => jsonError(502, JOB_FAILED_MESSAGE, 'youtube_job_failed');
const progressUnavailable = () => jsonError(503, PROGRESS_UNAVAILABLE_MESSAGE, 'youtube_progress_unavailable');

/** Configuration réelle du service : seule la présence de la clé est publiée. */
export function getYoutubeConfig(env) {
  const key = String(env?.RAPIDAPI_KEY || '').trim();
  return key ? { key } : null;
}

function publicConfig() {
  return {
    mp3Bitrates: [...YTDL_LIMITS.mp3Bitrates],
    mp4Qualities: [...YTDL_LIMITS.mp4Qualities],
    defaultBitrate: YTDL_LIMITS.defaultBitrate,
    defaultQuality: YTDL_LIMITS.defaultQuality,
  };
}

function isSameOrigin(request) {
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

function clientIp(request, env) {
  const direct = request.headers.get('cf-connecting-ip');
  if (direct) return direct;
  if (env && env.BOUSSOLE_DEV === '1') {
    const dev = request.headers.get('x-boussole-dev-ip');
    if (dev) return dev;
  }
  return '';
}

/* Limite en mémoire par isolat : freine les abus qui consommeraient le quota
   quotidien de l’API. Sans en-tête Cloudflare (tests, tâches internes), on ne
   limite pas. */
function consumeRateLimit(ip, now) {
  if (!ip) return { ok: true };
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= YTDL_LIMITS.perIpWindowMs) {
    rateBuckets.set(ip, { start: now, count: 1 });
    if (rateBuckets.size > 500) {
      for (const [key, old] of rateBuckets) {
        if (now - old.start >= YTDL_LIMITS.perIpWindowMs) rateBuckets.delete(key);
      }
    }
    return { ok: true };
  }
  if (bucket.count >= YTDL_LIMITS.perIpMax) return { ok: false };
  bucket.count += 1;
  return { ok: true };
}

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function shortText(value, max = 200) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function httpsUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function resolveSelection(body) {
  const videoId = parseYoutubeId(body.url);
  if (!videoId) {
    return { error: 'Collez une adresse YouTube valide (youtube.com/watch?v=…, youtu.be/… ou une vidéo Shorts).' };
  }
  const wanted = String(body.format || '').toLowerCase();
  if (wanted === 'mp3') {
    const raw = body.bitrate === undefined || body.bitrate === null || body.bitrate === ''
      ? YTDL_LIMITS.defaultBitrate
      : Number(body.bitrate);
    if (!YTDL_LIMITS.mp3Bitrates.includes(raw)) {
      return { error: 'Débit MP3 non pris en charge (128, 192, 256 ou 320 kbps).' };
    }
    return {
      videoId,
      format: 'mp3',
      quality: String(raw),
      apiParams: { format: 'mp3', audio_quality: String(raw) },
    };
  }
  if (wanted === 'mp4') {
    const cleaned = body.quality === undefined || body.quality === null || body.quality === ''
      ? YTDL_LIMITS.defaultQuality
      : String(body.quality).toLowerCase().replace(/p$/, '');
    if (!YTDL_LIMITS.mp4Qualities.includes(cleaned)) {
      return { error: 'Qualité vidéo non prise en charge (360p, 480p, 720p ou 1080p).' };
    }
    return { videoId, format: 'mp4', quality: cleaned, apiParams: { format: cleaned } };
  }
  return { error: 'Choisissez le format MP3 ou MP4.' };
}

async function startJob(selection, key, fetchImpl) {
  const params = new URLSearchParams({
    url: `https://www.youtube.com/watch?v=${selection.videoId}`,
    ...selection.apiParams,
  });
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, `${API_BASE}/ajax/download.php?${params.toString()}`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-rapidapi-host': YOUTUBE_API_HOST,
        'x-rapidapi-key': key,
      },
    });
  } catch (error) {
    console.error('YTDL : API injoignable', error?.name || error);
    return {
      error: jsonError(502, 'Le service de téléchargement YouTube ne répond pas pour le moment. Réessayez dans un instant.', 'youtube_unreachable'),
    };
  }
  const data = await readJson(response);
  if (response.status === 401 || response.status === 403) {
    console.error('YTDL : clé RAPIDAPI_KEY refusée', response.status, shortText(data?.message, 160));
    return {
      error: jsonError(502, 'Le service de téléchargement YouTube est mal configuré (clé RAPIDAPI_KEY refusée).', 'youtube_provider_auth'),
    };
  }
  if (response.status === 429) {
    return {
      error: jsonError(429, 'Le service de téléchargement est saturé pour le moment. Réessayez dans quelques minutes.', 'youtube_provider_busy'),
    };
  }
  if (!response.ok || !data || data.success !== true) {
    console.error('YTDL : démarrage refusé', response.status, shortText(data?.message || data?.error, 200));
    const rejected = response.status === 400 || response.status === 404 || response.status === 422;
    return {
      error: jsonError(
        rejected ? 400 : 502,
        rejected
          ? 'Cette vidéo ou ce format n’est pas disponible. Vérifiez le lien puis réessayez.'
          : 'Le service de téléchargement a rencontré une erreur. Réessayez dans un instant.',
        'youtube_provider_error',
      ),
    };
  }
  const id = typeof data.id === 'string' ? data.id.trim() : '';
  const progressUrl = httpsUrl(data.progress_url);
  if (!id || !JOB_ID_PATTERN.test(id) || !progressUrl) {
    console.error('YTDL : réponse de démarrage incomplète', response.status, shortText(data?.id, 80));
    return {
      error: jsonError(502, 'Le service de téléchargement a renvoyé une réponse incomplète.', 'youtube_provider_error'),
    };
  }
  return {
    job: {
      id,
      progressUrl: isAllowedPublicUrl(progressUrl) ? progressUrl : `${PROGRESS_BASE}?id=${encodeURIComponent(id)}`,
      title: shortText(data.title || data.info?.title, 200),
      thumbnail: httpsUrl(data.info?.image || data.thumbnail_url || ''),
    },
  };
}

async function pollProgress(progressUrl, fetchImpl) {
  let response;
  try {
    response = await fetchWithTimeout(
      fetchImpl,
      progressUrl,
      { method: 'GET', headers: { accept: 'application/json' } },
      PROGRESS_TIMEOUT_MS,
    );
  } catch {
    return { state: 'unavailable' };
  }
  const data = await readJson(response);
  if (response.status === 404) return { state: 'not_found' };
  if (!response.ok || !data || typeof data !== 'object') return { state: 'unavailable' };
  const progress = Math.max(0, Math.min(1000, Number(data.progress) || 0));
  const rawSuccess = data.success === 1 || data.success === true;
  const downloadUrl = httpsUrl(data.download_url);
  if (progress >= 1000) {
    if (rawSuccess && downloadUrl) return { state: 'ready', progress: 1000, downloadUrl };
    return { state: 'failed', progress: 1000, detail: shortText(data.message || data.text, 200) };
  }
  return { state: 'pending', progress };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* Suit la progression du travail. Le budget total reste sous la limite de
   réponse d’un Worker : au-delà, le client poursuit avec /api/youtube/progress. */
async function waitForJob(job, opts) {
  const started = opts.now();
  let lastProgress = 0;
  let notFound = 0;
  for (;;) {
    const polled = await pollProgress(job.progressUrl, opts.fetchImpl);
    if (polled.state === 'ready' || polled.state === 'failed') return polled;
    if (polled.state === 'not_found') {
      // Un premier 404 juste après le démarrage peut être une course côté service.
      notFound += 1;
      if (notFound >= 2) return polled;
    } else {
      notFound = 0;
      if (polled.state === 'pending') lastProgress = polled.progress;
    }
    if (opts.now() - started >= opts.pollBudgetMs) return { state: 'pending', progress: lastProgress };
    await opts.sleep(opts.pollIntervalMs);
    if (opts.now() - started >= opts.pollBudgetMs) return { state: 'pending', progress: lastProgress };
  }
}

async function handleDownload(request, env, opts) {
  if (!isSameOrigin(request)) return jsonError(403, 'Requête refusée.', 'forbidden');
  const config = getYoutubeConfig(env);
  if (!config) {
    return jsonError(
      503,
      'Le service de téléchargement YouTube n’est pas configuré sur ce serveur (variable RAPIDAPI_KEY manquante).',
      'youtube_not_configured',
    );
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > YTDL_LIMITS.maxBodyBytes) {
    return jsonError(413, 'La demande est trop volumineuse.', 'payload_too_large');
  }
  const text = await request.text();
  if (text.length > YTDL_LIMITS.maxBodyBytes) {
    return jsonError(413, 'La demande est trop volumineuse.', 'payload_too_large');
  }
  let body = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      return jsonError(400, 'Corps de requête JSON invalide.', 'invalid_json');
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError(400, 'Corps de requête JSON invalide.', 'invalid_json');
  }
  const selection = resolveSelection(body);
  if (selection.error) return jsonError(400, selection.error, 'invalid_request');

  const ip = clientIp(request, env);
  if (!consumeRateLimit(ip, opts.now()).ok) {
    return jsonError(
      429,
      'Trop de téléchargements demandés depuis cette connexion. Patientez quelques minutes avant de réessayer.',
      'youtube_rate_limited',
    );
  }

  const started = await startJob(selection, config.key, opts.fetchImpl);
  if (started.error) return started.error;
  const { job } = started;
  const outcome = await waitForJob(job, opts);
  const base = {
    id: job.id,
    title: job.title,
    thumbnail: job.thumbnail,
    format: selection.format,
    quality: selection.quality,
  };
  if (outcome.state === 'ready') {
    return json({ status: 'ready', ...base, downloadUrl: outcome.downloadUrl });
  }
  if (outcome.state === 'failed' || outcome.state === 'not_found') {
    console.error('YTDL : conversion échouée', job.id, outcome.detail || outcome.state);
    return jobFailed();
  }
  return json({ status: 'pending', ...base, progress: outcome.progress || 0, progressUrl: job.progressUrl }, 202);
}

async function handleProgress(request, url, opts) {
  if (!isSameOrigin(request)) return jsonError(403, 'Requête refusée.', 'forbidden');
  const id = String(url.searchParams.get('id') || '').trim();
  if (!JOB_ID_PATTERN.test(id)) {
    return jsonError(400, 'Identifiant de téléchargement invalide.', 'youtube_invalid_job');
  }
  const result = await pollProgress(`${PROGRESS_BASE}?id=${encodeURIComponent(id)}`, opts.fetchImpl);
  if (result.state === 'ready') return json({ status: 'ready', id, progress: 1000, downloadUrl: result.downloadUrl });
  if (result.state === 'pending') return json({ status: 'pending', id, progress: result.progress });
  if (result.state === 'not_found') return jsonError(404, 'Ce téléchargement n’existe plus. Relancez-le.', 'youtube_job_not_found');
  if (result.state === 'failed') return jobFailed();
  return progressUnavailable();
}

/** Routeur /api/youtube/* : configuration publique, téléchargement et suivi. */
export async function handleYoutube(request, env, ctx, url, options = {}) {
  const path = url?.pathname || new URL(request.url).pathname;
  const opts = {
    fetchImpl: options.fetchImpl || fetch,
    sleep: options.sleep || defaultSleep,
    now: options.now || (() => Date.now()),
    pollBudgetMs: options.pollBudgetMs ?? YTDL_LIMITS.pollBudgetMs,
    pollIntervalMs: options.pollIntervalMs ?? YTDL_LIMITS.pollIntervalMs,
  };
  try {
    if (path === '/api/youtube/config') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
      const configured = Boolean(getYoutubeConfig(env));
      if (request.method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
      return json({ configured, ...(configured ? publicConfig() : {}) });
    }
    if (path === '/api/youtube/download') {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      return await handleDownload(request, env, opts);
    }
    if (path === '/api/youtube/progress') {
      if (request.method !== 'GET') return methodNotAllowed('GET');
      return await handleProgress(request, url, opts);
    }
    return jsonError(404, 'Route inconnue.', 'not_found');
  } catch (error) {
    console.error('YTDL : erreur inattendue', error?.name || error);
    return jsonError(500, 'Le service de téléchargement a rencontré une erreur inattendue.', 'server_error');
  }
}
