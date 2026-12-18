/* Relais de lecture de pages Web (/api/fetch).
   Le navigateur ne peut pas lire librement une autre origine (CORS).
   Cette route récupère la page côté serveur, avec des limites strictes :
   http(s) uniquement, pas d’adresse privée, 4 Mo maximum, 15 s de délai.
   Le mode « redirects » suit la chaîne de redirections sans lire le corps. */

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 5;
const MAX_TRACE_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.home',
  '.corp',
  '.nip.io',
  '.sslip.io',
  '.xip.io',
  '.localtest.me',
  '.lvh.me',
];

export const jsonError = (status, message, code = '') => {
  const body = { error: message };
  if (code) body.code = code;
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function isPrivateHost(hostname) {
  let host = String(hostname || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  host = host.replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host === 'metadata.google.internal') return true;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  // Toute adresse IPv6 littérale est refusée : cela couvre ::1, fc00::/7,
  // fe80::/10 et les formes IPv4 mappées ou compatibles (::ffff:127.0.0.1…).
  if (host.includes(':')) return true;
  // Un nom public comporte au moins un point (ex. exemple.fr).
  if (!host.includes('.')) return true;

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((part) => part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  return false;
}

export function isAllowedPublicUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  if (parsed.username || parsed.password) return false;
  return !isPrivateHost(parsed.hostname);
}

export async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    let truncated = false;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) chunks.push(value.subarray(0, remaining));
        total = maxBytes;
        truncated = true;
        try {
          await reader.cancel();
        } catch {
          /* le flux est déjà fermé */
        }
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes, truncated: truncated || declared > maxBytes };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    bytes: bytes.slice(0, maxBytes),
    truncated: bytes.byteLength > maxBytes || declared > maxBytes,
  };
}

export async function proxyFetch(target, method, fetchImpl = fetch) {
  let current = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let url;
    try {
      url = new URL(current);
    } catch {
      return { error: 'Adresse invalide.' };
    }
    if (!['http:', 'https:'].includes(url.protocol) || isPrivateHost(url.hostname)) {
      return { error: 'Cette adresse n’est pas autorisée.' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent':
            'Mozilla/5.0 (compatible; Boussole/1.0; +https://boussole.freebuff.site)',
          accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,text/css;q=0.8,image/*;q=0.7,*/*;q=0.5',
          'accept-language': 'fr-FR,fr;q=0.9,en;q=0.6',
        },
      });
    } catch (error) {
      clearTimeout(timer);
      return {
        error:
          error?.name === 'AbortError'
            ? 'Le site met trop de temps à répondre (15 s).'
            : 'Impossible de joindre ce site. Vérifiez l’adresse et votre connexion.',
      };
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      clearTimeout(timer);
      const location = response.headers.get('location');
      if (!location) return { response, finalUrl: url.toString(), cleanup: () => {} };
      try {
        current = new URL(location, url).toString();
      } catch {
        return { error: 'Redirection invalide.' };
      }
      continue;
    }

    return { response, finalUrl: url.toString(), cleanup: () => clearTimeout(timer) };
  }

  return { error: 'Trop de redirections successives.' };
}

/* Suit une chaîne de redirections (10 sauts maximum) et renvoie chaque étape.
   Aucun corps de page n’est lu : la réponse est annulée dès les en-têtes reçus. */
export async function traceRedirects(target, { fetchImpl = fetch, maxHops = MAX_TRACE_REDIRECTS } = {}) {
  let current = String(target || '').trim();
  if (!isAllowedPublicUrl(current)) return { error: 'Cette adresse n’est pas autorisée.' };
  const hops = [];
  const seen = new Set();

  for (let index = 0; index <= maxHops; index += 1) {
    const normal = new URL(current).toString();
    if (seen.has(normal)) {
      hops.push({ url: normal, status: 0, location: '', note: 'Boucle détectée : cette adresse a déjà été visitée.' });
      return { startUrl: new URL(target).toString(), finalUrl: normal, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: true, limited: false };
    }
    seen.add(normal);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(normal, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent':
            'Mozilla/5.0 (compatible; Boussole/1.0; +https://boussole.freebuff.site)',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
          'accept-language': 'fr-FR,fr;q=0.9,en;q=0.6',
        },
      });
    } catch (error) {
      clearTimeout(timer);
      if (hops.length) {
        hops.push({ url: normal, status: 0, location: '', note: error?.name === 'AbortError' ? 'Délai dépassé (15 s).' : 'Impossible de joindre cette étape.' });
        return { startUrl: new URL(target).toString(), finalUrl: hops[hops.length - 2]?.url || normal, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: false, limited: false, partial: true };
      }
      return {
        error:
          error?.name === 'AbortError'
            ? 'Le site met trop de temps à répondre (15 s).'
            : 'Impossible de joindre ce site. Vérifiez l’adresse et votre connexion.',
      };
    }
    clearTimeout(timer);

    const locationHeader = response.headers.get('location') || '';
    try {
      if (response.body && typeof response.body.cancel === 'function') await response.body.cancel();
    } catch {
      /* flux déjà fermé */
    }

    if (REDIRECT_STATUSES.has(response.status) && locationHeader) {
      let next;
      try {
        next = new URL(locationHeader, normal).toString();
      } catch {
        hops.push({ url: normal, status: response.status, location: locationHeader, note: 'Adresse de redirection invalide.' });
        return { startUrl: new URL(target).toString(), finalUrl: normal, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: false, limited: false, partial: true };
      }
      if (!isAllowedPublicUrl(next)) {
        hops.push({ url: normal, status: response.status, location: next, note: 'Redirection bloquée vers une adresse locale ou privée.' });
        return { startUrl: new URL(target).toString(), finalUrl: normal, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: false, limited: false, partial: true, blocked: true };
      }
      hops.push({ url: normal, status: response.status, location: next, note: '' });
      if (index === maxHops) {
        return { startUrl: new URL(target).toString(), finalUrl: next, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: false, limited: true };
      }
      current = next;
      continue;
    }

    hops.push({
      url: normal,
      status: response.status,
      location: '',
      note: REDIRECT_STATUSES.has(response.status) ? 'Redirection sans en-tête Location.' : '',
    });
    return {
      startUrl: new URL(target).toString(),
      finalUrl: normal,
      hops,
      redirects: hops.filter((h) => h.status >= 300).length,
      loop: false,
      limited: false,
      partial: false,
      contentType: response.headers.get('content-type') || '',
    };
  }

  return { startUrl: new URL(target).toString(), finalUrl: current, hops, redirects: hops.filter((h) => h.status >= 300).length, loop: false, limited: true };
}

export async function handleFetch(request) {
  // Seules les requêtes de la page Boussole elle-même sont acceptées.
  // Les clients sans en-tête Sec-Fetch-Site (curl, tests) restent acceptés.
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') {
    return jsonError(403, 'Requête refusée.');
  }

  const requestUrl = new URL(request.url);
  const target = requestUrl.searchParams.get('url');
  if (!target) return jsonError(400, 'Adresse manquante.');

  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return jsonError(400, 'Adresse invalide.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return jsonError(400, 'Seules les adresses http et https sont acceptées.');
  }
  if (parsed.username || parsed.password) {
    return jsonError(400, 'Les adresses avec identifiants ne sont pas acceptées.');
  }
  if (isPrivateHost(parsed.hostname)) {
    return jsonError(400, 'Les adresses locales ou privées ne sont pas accessibles.');
  }

  if (requestUrl.searchParams.get('mode') === 'redirects') {
    const trace = await traceRedirects(parsed.toString());
    if (trace.error) return jsonError(502, trace.error);
    return jsonResponse(200, trace);
  }

  const method = requestUrl.searchParams.get('method') === 'HEAD' ? 'HEAD' : 'GET';
  const result = await proxyFetch(parsed.toString(), method);
  if (result.error) return jsonError(502, result.error);

  const { response, finalUrl, cleanup } = result;
  const headers = new Headers();
  headers.set('cache-control', 'no-store');
  headers.set('x-boussole-url', finalUrl);
  headers.set('x-boussole-status', String(response.status));
  headers.set('x-boussole-type', response.headers.get('content-type') || 'application/octet-stream');

  if (method === 'HEAD') {
    cleanup();
    headers.set('x-boussole-length', response.headers.get('content-length') || '');
    return new Response(null, { status: 200, headers });
  }

  try {
    const { bytes, truncated } = await readCapped(response, MAX_BYTES);
    headers.set('x-boussole-truncated', truncated ? '1' : '0');
    headers.set('x-boussole-bytes', String(bytes.byteLength));
    // Le contenu vient d’un site tiers : on ne le laisse jamais s’exécuter
    // sous l’origine de Boussole. Le type d’origine reste dans x-boussole-type.
    headers.set('content-type', 'application/octet-stream');
    headers.set('x-content-type-options', 'nosniff');
    return new Response(bytes, { status: 200, headers });
  } catch (error) {
    return jsonError(
      502,
      error?.name === 'AbortError'
        ? 'Le site met trop de temps à répondre (15 s).'
        : 'La réponse du site n’a pas pu être lue.',
    );
  } finally {
    cleanup();
  }
}
