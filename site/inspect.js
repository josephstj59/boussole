/* Boussole — inspection de sites Web (/api/site/inspect).
   Le navigateur ne peut ni lire les en-têtes d’un autre site ni mesurer sa
   réponse (CORS). Ce relais renvoie, pour une adresse http(s) publique :
   statut, en-têtes, temps de réponse, redirections et début du corps texte.
   Garde-fous : même origine, GET uniquement, adresses publiques seulement,
   redirections revalidées, 12 s de délai, corps limité à 700 Ko, cookies
   du site cible jamais renvoyés. */

import { isAllowedPublicUrl, readCapped, jsonError } from '../ai/fetch-proxy.js';

const MAX_BODY_BYTES = 700 * 1024;
const TIMEOUT_MS = 12000;
const MAX_HOPS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const TEXT_TYPE = /^(?:text\/|application\/(?:xhtml\+xml|xml|json|ld\+json|rss\+xml|atom\+xml|javascript|x-javascript))/i;
const HIDDEN_HEADERS = new Set(['set-cookie', 'set-cookie2']);

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Limitation simple par visiteur (mémoire de l’isolate Cloudflare) : au plus
// 40 inspections par minute et par adresse IP, pour éviter qu’un script
// automatisé n’utilise le relais comme proxy sans limite.
const RATE_LIMIT = 40;
const RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map();

function isRateLimited(request, now) {
  const key = request.headers.get('cf-connecting-ip') || 'local';
  const time = now();
  let bucket = rateBuckets.get(key);
  if (!bucket || time - bucket.start >= RATE_WINDOW_MS || time < bucket.start) {
    bucket = { start: time, count: 0 };
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 400) {
      for (const [otherKey, other] of rateBuckets) {
        if (time - other.start >= RATE_WINDOW_MS || time < other.start) rateBuckets.delete(otherKey);
      }
      while (rateBuckets.size > 400) rateBuckets.delete(rateBuckets.keys().next().value);
    }
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT;
}

export async function handleSiteInspect(request, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return jsonError(403, 'Requête refusée.');
  if (request.method !== 'GET') return jsonError(405, 'Méthode non autorisée. Utilisez GET.');
  if (isRateLimited(request, now)) {
    return jsonError(429, 'Trop de demandes d’inspection. Patientez une minute puis réessayez.');
  }

  const target = new URL(request.url).searchParams.get('url') || '';
  if (!target) return jsonError(400, 'Adresse manquante.');
  if (!isAllowedPublicUrl(target)) {
    return jsonError(400, 'Cette adresse n’est pas autorisée. Utilisez une adresse http(s) publique, sans identifiants.');
  }

  const started = now();
  let current = new URL(target).toString();
  const redirects = [];
  let response = null;
  let finalUrl = current;
  let timer = null;
  let controller = null;

  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetchImpl(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; Boussole/1.0; +https://boussole.freebuff.site)',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/css;q=0.8,*/*;q=0.5',
          'accept-language': 'fr-FR,fr;q=0.9,en;q=0.6',
        },
      });
    } catch (error) {
      clearTimeout(timer);
      if (redirects.length) {
        return json(200, {
          url: target,
          finalUrl: redirects[redirects.length - 1].url,
          status: 0,
          statusText: '',
          ok: false,
          headersMs: now() - started,
          totalMs: now() - started,
          redirects,
          headers: [],
          contentType: '',
          truncated: false,
          bytes: 0,
          body: '',
          fetchedAt: new Date(now()).toISOString(),
          error: error?.name === 'AbortError'
            ? 'Le site a redirigé puis ne répond plus (délai de 12 s dépassé).'
            : 'La dernière redirection n’a pas pu être jointe.',
        });
      }
      return jsonError(
        error?.name === 'AbortError' ? 504 : 502,
        error?.name === 'AbortError'
          ? 'Le site met trop de temps à répondre (délai de 12 s dépassé).'
          : 'Impossible de joindre ce site. Vérifiez l’adresse et votre connexion.',
      );
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location') || '';
      try {
        if (res.body && typeof res.body.cancel === 'function') await res.body.cancel();
      } catch {
        /* flux déjà fermé */
      }
      clearTimeout(timer);
      if (!location) {
        response = res;
        finalUrl = current;
        break;
      }
      let next;
      try {
        next = new URL(location, current).toString();
      } catch {
        return jsonError(502, 'Le site a renvoyé une redirection invalide.');
      }
      redirects.push({ url: current, status: res.status, location: next });
      if (!isAllowedPublicUrl(next)) {
        return jsonError(400, 'Redirection bloquée : elle mène vers une adresse locale ou privée.');
      }
      if (hop === MAX_HOPS) return jsonError(502, 'Trop de redirections successives (5 maximum).');
      current = next;
      continue;
    }

    response = res;
    finalUrl = current;
    break;
  }

  if (!response) return jsonError(502, 'Aucune réponse exploitable du site.');

  const headersMs = now() - started;
  const headers = [];
  response.headers.forEach((value, name) => {
    if (HIDDEN_HEADERS.has(String(name).toLowerCase())) return;
    headers.push({ name, value });
  });
  headers.sort((a, b) => a.name.localeCompare(b.name) || a.value.localeCompare(b.value));

  const contentType = response.headers.get('content-type') || '';
  let body = '';
  let truncated = false;
  let bytes = 0;
  if (TEXT_TYPE.test(contentType) || !contentType) {
    try {
      const capped = await readCapped(response, MAX_BODY_BYTES);
      truncated = capped.truncated || Number(response.headers.get('content-length') || 0) > MAX_BODY_BYTES;
      bytes = capped.bytes.byteLength;
      body = new TextDecoder('utf-8').decode(capped.bytes);
    } catch {
      body = '';
    }
  } else {
    try {
      if (response.body && typeof response.body.cancel === 'function') await response.body.cancel();
    } catch {
      /* flux déjà fermé */
    }
  }
  clearTimeout(timer);
  if (timer) await wait(0);

  return json(200, {
    url: target,
    finalUrl,
    status: response.status,
    statusText: response.statusText || '',
    ok: response.ok === true || (response.status >= 200 && response.status < 400),
    headersMs,
    totalMs: now() - started,
    redirects,
    headers,
    contentType,
    truncated,
    bytes,
    body,
    fetchedAt: new Date(now()).toISOString(),
  });
}
