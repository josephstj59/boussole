/* Boussole — Link Shortener (/api/links, /s/:slug).
   - Validation stricte de la destination, filtrage local + DNS malwares
     (Cloudflare 1.1.1.2) + Google Safe Browsing facultatif via
     SAFE_BROWSING_API_KEY (secret serveur).
   - Identifiants aléatoires difficiles à deviner, alias personnalisé facultatif.
   - Statistiques agrégées : clics, visiteurs uniques estimés sur 30 jours par
     empreinte HMAC pseudonymisée (conservée 30 jours au maximum, puis purgée),
     pays approximatif fourni par Cloudflare, série quotidienne. Aucune adresse
     IP ni aucun User-Agent n’est stocké. */

import {
  LINK_LIMITS, RATE_LIMITS, jsonResponse, errorResponse, methodNotAllowed, isSameOrigin,
  readJsonBody, randomSlug, randomToken, sha256Hex, hmacHex, timingSafeEqual,
  isBlockedHostname, isIpLiteralHost, isShortenerHost, hasDangerousExtension, clientIp,
  utcDayString, isLikelyBot, countryFromRequest, absoluteUrl,
} from './util.js';
import {
  ensureShareSchema, getShareSecret, enforceRateChecks, rateLimitedResponse, requestIdentity,
  deleteLinkData,
} from './db.js';
import { renderShortLinkNoticePage, htmlResponse } from './pages.js';

const RESERVED_ALIASES = new Set([
  'api', 's', 't', 'admin', 'new', 'about', 'app', 'assets', 'favicon', 'manifest', 'robots',
  'index', 'static', 'transfer', 'transfers', 'link', 'links', 'short', 'url', 'www', 'help',
  'support', 'partage', 'share', 'boussole', 'login', 'signin', 'dashboard', 'create', 'delete',
]);

const SLUG_PATTERN = /^[A-Za-z0-9-]{3,32}$/;
const STATS_DAYS = LINK_LIMITS.statsDays;
const VISITOR_RETENTION_MS = LINK_LIMITS.visitorRetentionDays * 24 * 60 * 60 * 1000;

/* --------------------------- Validation d’URL ---------------------------- */

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Interroge Cloudflare 1.1.1.2 (blocage malwares) en DNS-over-HTTPS.
 * En cas d’erreur réseau, on continue : les filtres locaux restent appliqués.
 */
async function checkDnsSafety(hostname, fetchImpl = fetch) {
  try {
    const url = `https://security.cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`;
    const response = await fetchWithTimeout(fetchImpl, url, { headers: { accept: 'application/dns-json' } }, 3000);
    if (!response.ok) return { blocked: false, nxdomain: false };
    const data = await response.json();
    if (!data || typeof data !== 'object') return { blocked: false, nxdomain: false };
    if (Number(data.Status) === 3) return { blocked: false, nxdomain: true };
    const answers = Array.isArray(data.Answer) ? data.Answer : [];
    const blocked = answers.some((answer) => {
      const value = String(answer && answer.data ? answer.data : '').trim();
      return answer && (answer.type === 1 || answer.type === 28) && (value === '0.0.0.0' || value === '127.0.0.1' || value === '::' || value === '::1');
    });
    return { blocked, nxdomain: false };
  } catch {
    return { blocked: false, nxdomain: false };
  }
}

async function checkSafeBrowsing(url, apiKey, fetchImpl = fetch) {
  if (!apiKey) return false;
  try {
    const endpoint = `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(apiKey)}`;
    const response = await fetchWithTimeout(fetchImpl, endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client: { clientId: 'boussole-share', clientVersion: '1.0.0' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMLESS_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'],
          threatEntryTypes: ['URL'],
          threatEntries: [{ url }],
        },
      }),
    }, 3500);
    if (!response.ok) return false;
    const data = await response.json();
    return Boolean(data && Array.isArray(data.matches) && data.matches.length > 0);
  } catch {
    return false;
  }
}

/**
 * Vérifie et normalise l’URL à raccourcir.
 * Renvoie { ok:true, url, hostname } ou { ok:false, status, code, error }.
 */
export async function validateShortTarget(rawValue, {
  selfHost = '', lookupDns = true, safeBrowsingKey = '', fetchImpl = fetch,
} = {}) {
  if (typeof rawValue !== 'string') {
    return { ok: false, status: 400, code: 'invalid_url', error: 'Indiquez une adresse Web à raccourcir.' };
  }
  const raw = rawValue.trim();
  if (!raw) return { ok: false, status: 400, code: 'empty_url', error: 'Collez une adresse Web à raccourcir.' };
  if (raw.length > LINK_LIMITS.maxUrlLength + 20) {
    return { ok: false, status: 400, code: 'url_too_long', error: `L’adresse dépasse la limite de ${LINK_LIMITS.maxUrlLength} caractères.` };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) {
    return { ok: false, status: 400, code: 'invalid_url', error: 'L’adresse contient des espaces ou des caractères de contrôle.' };
  }
  if (raw.includes('\\')) {
    return { ok: false, status: 400, code: 'invalid_url', error: 'L’adresse contient une barre oblique inversée, ce n’est pas une URL Web valide.' };
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw);
  const candidate = hasScheme ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, status: 400, code: 'invalid_url', error: 'Cette adresse n’est pas une URL valide. Exemple : https://exemple.fr/page.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, status: 400, code: 'invalid_scheme', error: 'Seules les adresses http:// et https:// peuvent être raccourcies.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, status: 400, code: 'credentials_url', error: 'Les adresses contenant un identifiant ou un mot de passe ne sont pas acceptées.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, status: 400, code: 'invalid_port', error: 'Seuls les ports Web standards (80 et 443) sont acceptés.' };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    return { ok: false, status: 400, code: 'invalid_url', error: 'Cette adresse ne contient pas de nom de domaine valide.' };
  }
  if (isBlockedHostname(hostname)) {
    return { ok: false, status: 400, code: 'private_url', error: 'Les adresses locales, privées ou réservées ne peuvent pas être raccourcies.' };
  }
  if (isIpLiteralHost(hostname)) {
    return { ok: false, status: 400, code: 'ip_url_blocked', error: 'Les adresses IP ne sont pas acceptées pour un lien court. Utilisez un nom de domaine.' };
  }
  if (selfHost && hostname === String(selfHost).toLowerCase()) {
    return { ok: false, status: 400, code: 'self_url', error: 'Le domaine de Boussole ne peut pas être raccourci ici, pour éviter les boucles de redirection.' };
  }
  if (isShortenerHost(hostname)) {
    return { ok: false, status: 400, code: 'shortener_url', error: 'Cette adresse est déjà un lien raccourci. Collez plutôt l’adresse de destination finale.' };
  }
  if (hasDangerousExtension(parsed.pathname)) {
    return { ok: false, status: 400, code: 'unsafe_file_url', error: 'Les liens directs vers des fichiers exécutables ou scripts ne sont pas acceptés.' };
  }
  const normalized = parsed.toString();
  if (normalized.length > LINK_LIMITS.maxUrlLength) {
    return { ok: false, status: 400, code: 'url_too_long', error: `L’adresse dépasse la limite de ${LINK_LIMITS.maxUrlLength} caractères.` };
  }

  if (lookupDns) {
    const dns = await checkDnsSafety(hostname, fetchImpl);
    if (dns.nxdomain) {
      return { ok: false, status: 400, code: 'domain_not_found', error: 'Ce domaine n’existe pas ou n’est pas joignable. Vérifiez l’adresse.' };
    }
    if (dns.blocked) {
      return { ok: false, status: 400, code: 'unsafe_url', error: 'Ce domaine est bloqué par le filtre de sécurité (malwares).' };
    }
    if (await checkSafeBrowsing(normalized, safeBrowsingKey, fetchImpl)) {
      return { ok: false, status: 400, code: 'unsafe_url', error: 'Cette adresse est signalée comme dangereuse (hameçonnage ou malwares).' };
    }
  }
  return { ok: true, url: normalized, hostname };
}

/* ----------------------------- Alias / expiration ------------------------ */

function parseAlias(raw) {
  if (raw === undefined || raw === null) return { alias: null };
  if (typeof raw !== 'string') return { error: 'L’alias doit être du texte.' };
  if (!raw.trim()) return { alias: null };
  const alias = raw.trim().toLowerCase();
  if (alias.length < LINK_LIMITS.aliasMinLength || alias.length > LINK_LIMITS.aliasMaxLength) {
    return { error: `L’alias doit contenir entre ${LINK_LIMITS.aliasMinLength} et ${LINK_LIMITS.aliasMaxLength} caractères.` };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])$/.test(alias) || alias.includes('--')) {
    return { error: 'L’alias accepte seulement les lettres minuscules, les chiffres et les tirets simples (sans tiret au début ni à la fin).' };
  }
  if (RESERVED_ALIASES.has(alias)) {
    return { error: 'Cet alias est réservé par le service. Choisissez-en un autre.' };
  }
  return { alias };
}

function parseExpiry(raw, { required = false, now = Date.now() } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (required) return { error: 'Choisissez une durée d’expiration.' };
    return { value: null, seconds: null };
  }
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || !LINK_LIMITS.expiryOptions.includes(seconds)) {
    return { error: 'Durée d’expiration invalide.' };
  }
  return { value: now + seconds * 1000, seconds };
}

/* ------------------------------- Création -------------------------------- */

function extractOwnerToken(request) {
  const auth = request.headers.get('authorization') || '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return (request.headers.get('x-manage-token') || '').trim();
}

async function authenticateLink(request, env, slug) {
  const token = extractOwnerToken(request);
  if (!token) return { response: errorResponse(401, 'token_required', 'Jeton de gestion manquant.') };
  const row = await env.DB.prepare(
    'SELECT id, target_url, created_at, expires_at, disabled_at, owner_hash, clicks, last_click_at FROM short_links WHERE id = ?',
  ).bind(slug).first();
  if (!row) return { response: errorResponse(404, 'link_not_found', 'Ce lien est introuvable ou a été supprimé.') };
  const hash = await sha256Hex(token);
  if (!timingSafeEqual(hash, row.owner_hash)) {
    return { response: errorResponse(403, 'forbidden', 'Ce jeton ne permet pas de gérer ce lien.') };
  }
  return { row };
}

function linkStatus(row, now) {
  if (row.disabled_at) return 'disabled';
  if (row.expires_at && Number(row.expires_at) <= now) return 'expired';
  return 'active';
}

export async function buildLinkDashboard(env, row, origin, now = Date.now()) {
  const oldestDay = utcDayString(now - (STATS_DAYS - 1) * 86400000);
  const visitorCutoff = now - VISITOR_RETENTION_MS;
  const [uniqueRow, daysResult, countriesResult] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM short_link_visitors WHERE link_id = ? AND first_seen_at >= ?').bind(row.id, visitorCutoff).first(),
    env.DB.prepare('SELECT day, clicks FROM short_link_days WHERE link_id = ? AND day >= ?').bind(row.id, oldestDay).all(),
    env.DB.prepare('SELECT country, clicks FROM short_link_countries WHERE link_id = ? ORDER BY clicks DESC, country ASC LIMIT 12').bind(row.id).all(),
  ]);
  const byDay = new Map((daysResult.results || []).map((entry) => [entry.day, Number(entry.clicks) || 0]));
  const daily = [];
  for (let offset = STATS_DAYS - 1; offset >= 0; offset -= 1) {
    const day = utcDayString(now - offset * 86400000);
    daily.push({ date: day, clicks: byDay.get(day) || 0 });
  }
  return {
    slug: row.id,
    shortUrl: `${origin}/s/${row.id}`,
    targetUrl: row.target_url,
    createdAt: Number(row.created_at),
    expiresAt: row.expires_at ? Number(row.expires_at) : null,
    disabledAt: row.disabled_at ? Number(row.disabled_at) : null,
    status: linkStatus(row, now),
    clicks: Number(row.clicks) || 0,
    uniqueClicks: Number(uniqueRow && uniqueRow.n) || 0,
    lastClickAt: row.last_click_at ? Number(row.last_click_at) : null,
    daily,
    countries: (countriesResult.results || []).map((entry) => ({ code: entry.country, clicks: Number(entry.clicks) || 0 })),
  };
}

export async function handleShortLinkCreate(request, env, ctx, options = {}) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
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
    { scope: 'link-create-ip-hour', identity: ipDay, windowSec: 3600, limit: RATE_LIMITS.linkCreatePerHour, now },
    { scope: 'link-create-ip-day', identity: ipDay, windowSec: 86400, limit: RATE_LIMITS.linkCreatePerDay, now },
    { scope: 'link-create-global-day', identity: 'global', windowSec: 86400, limit: RATE_LIMITS.linkGlobalPerDay, now },
  ]);
  if (limited) return rateLimitedResponse(limited, 'Limite de création de liens atteinte pour cette connexion.');

  const selfHost = new URL(request.url).hostname;
  const validation = await validateShortTarget(data.url, {
    selfHost,
    lookupDns: options.lookupDns !== false,
    safeBrowsingKey: env.SAFE_BROWSING_API_KEY || '',
    fetchImpl: options.fetchImpl || fetch,
  });
  if (!validation.ok) return errorResponse(validation.status || 400, validation.code, validation.error);

  const parsedAlias = parseAlias(data.alias);
  if (parsedAlias.error) return errorResponse(400, 'invalid_alias', parsedAlias.error);
  const parsedExpiry = parseExpiry(data.expiresIn, { required: false, now });
  if (parsedExpiry.error) return errorResponse(400, 'invalid_expiry', parsedExpiry.error);

  const ownerToken = randomToken(32);
  const ownerHash = await sha256Hex(ownerToken);
  let slug = parsedAlias.alias;
  let inserted = false;

  for (let attempt = 0; attempt < (slug ? 1 : 6); attempt += 1) {
    if (!slug) slug = randomSlug(8);
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO short_links (id, target_url, created_at, expires_at, disabled_at, owner_hash, clicks, last_click_at)
       VALUES (?, ?, ?, ?, NULL, ?, 0, NULL)`,
    ).bind(slug, validation.url, now, parsedExpiry.value, ownerHash).run();
    const changes = Number(result && result.meta && result.meta.changes);
    // D1 renvoie meta.changes = 0 quand INSERT OR IGNORE n’insère rien.
    if (!Number.isFinite(changes) || changes > 0) {
      inserted = true;
      break;
    }
    if (parsedAlias.alias) {
      return errorResponse(409, 'alias_taken', 'Cet alias est déjà utilisé. Choisissez-en un autre ou laissez le champ vide.');
    }
    slug = null;
  }
  if (!inserted) {
    return errorResponse(503, 'slug_unavailable', 'Impossible de générer un lien unique pour le moment. Réessayez.');
  }

  return jsonResponse({
    slug,
    shortUrl: absoluteUrl(request, `/s/${slug}`),
    targetUrl: validation.url,
    createdAt: now,
    expiresAt: parsedExpiry.value,
    manageToken: ownerToken,
  }, 201);
}

export async function handleShortLinkManage(request, env, slug, options = {}) {
  if (!SLUG_PATTERN.test(slug)) return errorResponse(404, 'link_not_found', 'Ce lien est introuvable ou a été supprimé.');
  await ensureShareSchema(env);
  const method = request.method;
  if (!['GET', 'PATCH', 'DELETE'].includes(method)) return methodNotAllowed('GET, PATCH, DELETE');
  if (method !== 'GET' && !isSameOrigin(request)) {
    return errorResponse(403, 'forbidden', 'Requête refusée : origine non autorisée.');
  }
  const auth = await authenticateLink(request, env, slug);
  if (auth.response) return auth.response;
  const now = Date.now();
  const origin = new URL(request.url).origin;

  if (method === 'GET') {
    return jsonResponse(await buildLinkDashboard(env, auth.row, origin, now));
  }

  if (method === 'PATCH') {
    const { data, error } = await readJsonBody(request);
    if (error) return error;
    const action = String(data.action || '');
    if (action === 'disable') {
      await env.DB.prepare('UPDATE short_links SET disabled_at = COALESCE(disabled_at, ?) WHERE id = ?').bind(now, slug).run();
    } else if (action === 'enable') {
      if (auth.row.expires_at && Number(auth.row.expires_at) <= now) {
        return errorResponse(409, 'link_expired', 'Ce lien est expiré : il ne peut plus être réactivé.');
      }
      await env.DB.prepare('UPDATE short_links SET disabled_at = NULL WHERE id = ?').bind(slug).run();
    } else {
      return errorResponse(400, 'invalid_action', 'Action attendue : « disable » ou « enable ».');
    }
    const updated = await env.DB.prepare(
      'SELECT id, target_url, created_at, expires_at, disabled_at, owner_hash, clicks, last_click_at FROM short_links WHERE id = ?',
    ).bind(slug).first();
    if (!updated) return errorResponse(404, 'link_not_found', 'Ce lien est introuvable ou a été supprimé.');
    return jsonResponse(await buildLinkDashboard(env, updated, origin, now));
  }

  await deleteLinkData(env, slug);
  return jsonResponse({ deleted: true });
}

/* ------------------------------ Redirection ------------------------------ */

async function recordLinkClick(env, request, row, now) {
  const userAgent = request.headers.get('user-agent') || '';
  if (isLikelyBot(userAgent)) return;
  const secret = await getShareSecret(env);
  const ip = clientIp(request, env);
  const visitorHash = (await hmacHex(secret, `visitor:${row.id}:${ip}:${userAgent}`)).slice(0, 32);
  const day = utcDayString(now);
  const country = countryFromRequest(request);
  const db = env.DB;
  const statements = [
    db.prepare('UPDATE short_links SET clicks = clicks + 1, last_click_at = ? WHERE id = ?').bind(now, row.id),
    db.prepare(
      `INSERT INTO short_link_days (link_id, day, clicks) VALUES (?, ?, 1)
       ON CONFLICT(link_id, day) DO UPDATE SET clicks = clicks + 1`,
    ).bind(row.id, day),
    // Rétention bornée : les empreintes de plus de 30 jours sont retirées avant
    // l’enregistrement du visiteur, ce qui limite aussi la taille de la table D1.
    db.prepare('DELETE FROM short_link_visitors WHERE link_id = ? AND first_seen_at < ?').bind(row.id, now - VISITOR_RETENTION_MS),
    db.prepare(
      `INSERT OR IGNORE INTO short_link_visitors (link_id, visitor_hash, first_seen_at) VALUES (?, ?, ?)`,
    ).bind(row.id, visitorHash, now),
  ];
  if (country) {
    statements.push(
      db.prepare(
        `INSERT INTO short_link_countries (link_id, country, clicks) VALUES (?, ?, 1)
         ON CONFLICT(link_id, country) DO UPDATE SET clicks = clicks + 1`,
      ).bind(row.id, country),
    );
  }
  if (typeof db.batch === 'function') {
    await db.batch(statements);
  } else {
    for (const statement of statements) await statement.run();
  }
}

function pageResult(result, head) {
  if (!head) return htmlResponse(result.html, result.status);
  return htmlResponse('', result.status);
}

export async function handleShortLinkRedirect(request, env, ctx, slug) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
  }
  await ensureShareSchema(env);
  if (!SLUG_PATTERN.test(slug)) {
    return pageResult(renderShortLinkNoticePage('missing'), request.method === 'HEAD');
  }
  const row = await env.DB.prepare(
    'SELECT id, target_url, created_at, expires_at, disabled_at, clicks FROM short_links WHERE id = ?',
  ).bind(slug).first();
  const now = Date.now();
  if (!row) {
    return pageResult(renderShortLinkNoticePage('missing'), request.method === 'HEAD');
  }
  if (row.disabled_at) {
    return pageResult(renderShortLinkNoticePage('disabled'), request.method === 'HEAD');
  }
  if (row.expires_at && Number(row.expires_at) <= now) {
    return pageResult(renderShortLinkNoticePage('expired', { expiresAt: Number(row.expires_at) }), request.method === 'HEAD');
  }
  const target = String(row.target_url || '');
  if (!/^https?:\/\//i.test(target)) {
    return pageResult(renderShortLinkNoticePage('missing'), request.method === 'HEAD');
  }
  if (request.method === 'GET') {
    try {
      await recordLinkClick(env, request, row, now);
    } catch {
      /* Une panne de statistiques ne doit jamais empêcher la redirection. */
    }
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: target,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
    },
  });
}

/* --------------------------------- Routage ------------------------------- */

export async function handleLinksRoute(request, env, ctx, url, options = {}) {
  const path = url.pathname;
  if (path === '/api/links' || path === '/api/links/') {
    return handleShortLinkCreate(request, env, ctx, options);
  }
  const apiMatch = /^\/api\/links\/([^/]+)$/.exec(path);
  if (apiMatch) {
    let slug;
    try {
      slug = decodeURIComponent(apiMatch[1]);
    } catch {
      return errorResponse(404, 'link_not_found', 'Ce lien est introuvable ou a été supprimé.');
    }
    return handleShortLinkManage(request, env, slug, options);
  }
  if (path.startsWith('/api/links/')) {
    return errorResponse(404, 'not_found', 'Route inconnue.');
  }
  const shortMatch = /^\/s\/([^/]+)\/?$/.exec(path);
  if (shortMatch) {
    let slug;
    try {
      slug = decodeURIComponent(shortMatch[1]);
    } catch {
      return pageResult(renderShortLinkNoticePage('missing'), request.method === 'HEAD');
    }
    return handleShortLinkRedirect(request, env, ctx, slug);
  }
  if (path === '/s' || path === '/s/') {
    return pageResult(renderShortLinkNoticePage('missing'), request.method === 'HEAD');
  }
  return null;
}

export function publicLinkConfig() {
  return {
    enabled: true,
    maxUrlLength: LINK_LIMITS.maxUrlLength,
    aliasMinLength: LINK_LIMITS.aliasMinLength,
    aliasMaxLength: LINK_LIMITS.aliasMaxLength,
    expiryOptions: LINK_LIMITS.expiryOptions,
    maxPerHour: LINK_LIMITS.maxPerHour,
    maxPerDay: LINK_LIMITS.maxPerDay,
    statsDays: STATS_DAYS,
    visitorRetentionDays: LINK_LIMITS.visitorRetentionDays,
    uniqueMethod: 'hmac',
  };
}
