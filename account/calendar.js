/* Boussole — service Worker du compte et de Google Agenda.
   - Le jeton d’accès Supabase de l’utilisateur est vérifié à chaque appel.
   - Le jeton de rafraîchissement Google est chiffré dans Supabase.
   - La synchronisation ne touche qu’aux événements créés par Boussole,
     repérés par leurs propriétés privées (boussoleSource / boussoleKey). */

import {
  CALENDAR_GOOGLE_SCOPE,
  calendarEventHash,
  canonicalEventFromGoogle,
  canonicalizeCalendarEvent,
  eventToGoogleResource,
  normalizeTimeZone,
} from '../shared/calendar-model.js';
import { decryptSecret, encryptSecret, isValidEncryptionKey } from './crypto.js';
import {
  HttpError,
  SupabaseError,
  jsonResponse,
  mapSupabaseError,
  readJsonBody,
  requireSupabaseUser,
  supabaseRequest,
} from './http.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_SCOPE_FULL = 'https://www.googleapis.com/auth/calendar';
const MAX_LOCAL_EVENTS = 2000;

class GoogleApiError extends Error {
  constructor(status, message) {
    super(message || 'Erreur Google Agenda.');
    this.name = 'GoogleApiError';
    this.status = status;
  }
}

export function getCalendarEnv(env) {
  const clientId = String(env?.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env?.GOOGLE_CLIENT_SECRET || '').trim();
  const encryptionKey = String(env?.TOKEN_ENCRYPTION_KEY || '').trim();
  if (!clientId || !clientSecret || !isValidEncryptionKey(encryptionKey)) return null;
  return { clientId, clientSecret, encryptionKey };
}

export function isCalendarConfigured(env) {
  return Boolean(getCalendarEnv(env));
}

function requireCalendarEnv(env) {
  const config = getCalendarEnv(env);
  if (!config) {
    throw new HttpError(
      503,
      'calendar_not_configured',
      'Google Agenda n’est pas configuré sur le serveur. Ajoutez GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET et TOKEN_ENCRYPTION_KEY dans les variables du Worker Cloudflare.',
    );
  }
  return config;
}

function hasCalendarScope(scope) {
  const scopes = String(scope || '').split(/\s+/).filter(Boolean);
  return scopes.includes(CALENDAR_GOOGLE_SCOPE) || scopes.includes(CALENDAR_SCOPE_FULL);
}

function mapGoogleTokenError(status, payload) {
  const code = String(payload?.error || '');
  const description = String(payload?.error_description || payload?.error || '').slice(0, 240);
  if (status === 400 && (code === 'invalid_grant' || code === 'invalid_token' || code === 'unauthorized_client')) {
    return new HttpError(
      409,
      'calendar_reconnect_required',
      'Google a refusé l’autorisation Agenda (jeton expiré ou révoqué). Reconnectez-vous avec Google en acceptant l’accès à Google Agenda.',
      { googleError: code },
    );
  }
  if (code === 'invalid_client' || status === 401) {
    return new HttpError(
      503,
      'calendar_config_invalid',
      'GOOGLE_CLIENT_ID ou GOOGLE_CLIENT_SECRET est incorrect côté Worker Cloudflare.',
    );
  }
  return new HttpError(
    502,
    'calendar_google_unavailable',
    `Google Agenda n’a pas répondu correctement (${description || status}). Réessayez dans un instant.`,
  );
}

/** Échange un jeton de rafraîchissement Google contre un jeton d’accès. */
export async function fetchGoogleAccessToken(env, refreshToken, fetchImpl = fetch) {
  const { clientId, clientSecret } = requireCalendarEnv(env);
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  let response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
  } catch {
    throw new HttpError(502, 'calendar_google_unavailable', 'Impossible de joindre Google pour le moment. Vérifiez la connexion Internet.');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data?.access_token) {
    throw mapGoogleTokenError(response.status, data || {});
  }
  return {
    accessToken: String(data.access_token),
    scope: typeof data.scope === 'string' ? data.scope : '',
    expiresIn: Number(data.expires_in) || 3600,
  };
}

async function googleCalendarRequest(accessToken, path, { method = 'GET', body, fetchImpl = fetch } = {}) {
  const headers = { Authorization: `Bearer ${accessToken}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetchImpl(`${GOOGLE_CALENDAR_API}/${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new HttpError(502, 'calendar_google_unavailable', 'Impossible de joindre Google Agenda pour le moment.');
  }
  if (response.status === 204) return null;
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || `Erreur HTTP ${response.status}`;
    throw new GoogleApiError(response.status, String(message).slice(0, 300));
  }
  return data;
}

function mapGoogleApiError(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof GoogleApiError) {
    if (error.status === 401) {
      return new HttpError(
        409,
        'calendar_reconnect_required',
        'Google Agenda a refusé le jeton d’accès. Reconnectez-vous avec Google pour réautoriser l’agenda.',
      );
    }
    if (error.status === 403) {
      const lower = error.message.toLowerCase();
      if (lower.includes('scope') || lower.includes('insufficient') || lower.includes('permission')) {
        return new HttpError(
          403,
          'calendar_scope_missing',
          'L’autorisation Google Agenda est insuffisante. Reconnectez-vous avec Google et cochez l’accès à Google Agenda.',
        );
      }
      if (lower.includes('rate') || lower.includes('quota')) {
        return new HttpError(429, 'calendar_rate_limited', 'Google Agenda limite temporairement les requêtes. Réessayez dans quelques minutes.');
      }
      return new HttpError(403, 'calendar_forbidden', `Google Agenda a refusé l’opération : ${error.message}`);
    }
    if (error.status === 429) {
      return new HttpError(429, 'calendar_rate_limited', 'Google Agenda limite temporairement les requêtes. Réessayez dans quelques minutes.');
    }
    return new HttpError(502, 'calendar_google_error', `Google Agenda a renvoyé une erreur : ${error.message}`);
  }
  return mapSupabaseError(error);
}

async function listGoogleEvents(accessToken, fetchImpl) {
  const events = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({
      maxResults: '2500',
      showDeleted: 'false',
      privateExtendedProperty: 'boussoleSource=boussole',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleCalendarRequest(accessToken, `calendars/primary/events?${params.toString()}`, { fetchImpl });
    if (Array.isArray(data?.items)) {
      for (const item of data.items) {
        if (!item || item.status === 'cancelled') continue;
        const key = item.extendedProperties?.private?.boussoleKey;
        if (typeof key !== 'string' || !key) continue;
        events.push(item);
      }
    }
    pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
    if (!pageToken) break;
  }
  return events;
}

async function insertGoogleEvent(accessToken, event, timeZone, fetchImpl) {
  const resource = eventToGoogleResource(event, timeZone);
  const created = await googleCalendarRequest(accessToken, 'calendars/primary/events', {
    method: 'POST',
    body: resource,
    fetchImpl,
  });
  if (!created?.id) {
    throw new HttpError(502, 'calendar_google_error', 'Google Agenda n’a pas renvoyé l’événement créé.');
  }
  return created;
}

async function patchGoogleEvent(accessToken, eventId, event, timeZone, fetchImpl) {
  const resource = eventToGoogleResource(event, timeZone);
  return googleCalendarRequest(accessToken, `calendars/primary/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: resource,
    fetchImpl,
  });
}

async function createOrPatchGoogleEvent(accessToken, existing, event, timeZone, fetchImpl) {
  if (!existing) return insertGoogleEvent(accessToken, event, timeZone, fetchImpl);
  try {
    return await patchGoogleEvent(accessToken, existing.id, event, timeZone, fetchImpl);
  } catch (error) {
    if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) {
      return insertGoogleEvent(accessToken, event, timeZone, fetchImpl);
    }
    throw error;
  }
}

async function deleteGoogleEvent(accessToken, eventId, fetchImpl) {
  try {
    await googleCalendarRequest(accessToken, `calendars/primary/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      fetchImpl,
    });
    return true;
  } catch (error) {
    if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) return false;
    throw error;
  }
}

function credentialPath(userId, select = 'user_id,refresh_token_encrypted,scope,calendar_timezone,connected_at,updated_at,last_sync_at') {
  const params = new URLSearchParams({ user_id: `eq.${userId}`, select });
  return `/rest/v1/boussole_google_calendar?${params.toString()}`;
}

async function getCredential(env, token, userId, fetchImpl) {
  const { data } = await supabaseRequest(env, credentialPath(userId), { token, fetchImpl });
  return Array.isArray(data) && data.length ? data[0] : null;
}

function linksPath(userId, extra = '') {
  const params = new URLSearchParams({ user_id: `eq.${userId}`, select: 'local_key,google_event_id,local_hash,google_updated_at' });
  if (extra) {
    for (const [key, value] of new URLSearchParams(extra)) params.set(key, value);
  }
  return `/rest/v1/boussole_calendar_links?${params.toString()}`;
}

async function getLinks(env, token, userId, fetchImpl) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const { data } = await supabaseRequest(env, linksPath(userId, `limit=${pageSize}&offset=${offset}`), { token, fetchImpl });
    if (!Array.isArray(data) || !data.length) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}

async function upsertLinks(env, token, rows, fetchImpl) {
  for (let index = 0; index < rows.length; index += 100) {
    const chunk = rows.slice(index, index + 100);
    await supabaseRequest(env, '/rest/v1/boussole_calendar_links?on_conflict=user_id,local_key', {
      method: 'POST',
      token,
      body: chunk,
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      fetchImpl,
    });
  }
}

function postgrestIn(values) {
  return `in.(${values.map((value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`;
}

async function deleteLinks(env, token, userId, localKeys, fetchImpl) {
  for (let index = 0; index < localKeys.length; index += 40) {
    const chunk = localKeys.slice(index, index + 40);
    const params = new URLSearchParams({ user_id: `eq.${userId}`, local_key: postgrestIn(chunk) });
    await supabaseRequest(env, `/rest/v1/boussole_calendar_links?${params.toString()}`, {
      method: 'DELETE',
      token,
      headers: { Prefer: 'return=minimal' },
      fetchImpl,
    });
  }
}

function sameInstant(left, right) {
  const a = Date.parse(String(left || ''));
  const b = Date.parse(String(right || ''));
  if (Number.isFinite(a) && Number.isFinite(b)) return a === b;
  return String(left || '') === String(right || '');
}

function remoteFieldsFromCanonical(event) {
  return {
    title: event.title,
    date: event.date,
    time: event.allDay ? null : event.time,
    allDay: Boolean(event.allDay),
    location: event.location || '',
  };
}

/* ------------------------------ Points d’API ----------------------------- */

export async function handleCalendarStatus(request, env, url, fetchImpl = fetch) {
  const { token, user } = await requireSupabaseUser(request, env, fetchImpl);
  let credential;
  try {
    credential = await getCredential(env, token, user.id, fetchImpl);
  } catch (error) {
    throw mapSupabaseError(error);
  }
  return jsonResponse({
    configured: isCalendarConfigured(env),
    connected: Boolean(credential),
    calendarTimeZone: credential?.calendar_timezone || '',
    connectedAt: credential?.connected_at || null,
    lastSyncAt: credential?.last_sync_at || null,
  });
}

export async function handleCalendarConnect(request, env, url, fetchImpl = fetch) {
  const { token, user } = await requireSupabaseUser(request, env, fetchImpl);
  const { encryptionKey } = requireCalendarEnv(env);
  const body = await readJsonBody(request, 20_000);
  const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
  if (refreshToken.length < 20 || refreshToken.length > 4096) {
    throw new HttpError(400, 'invalid_refresh_token', 'Jeton Google manquant. Reconnectez-vous avec Google et acceptez l’accès à Google Agenda.');
  }
  const timeZone = normalizeTimeZone(body.timeZone, 'Europe/Paris');

  let tokenData;
  try {
    tokenData = await fetchGoogleAccessToken(env, refreshToken, fetchImpl);
  } catch (error) {
    throw mapGoogleApiError(error);
  }
  if (tokenData.scope && !hasCalendarScope(tokenData.scope)) {
    throw new HttpError(
      409,
      'calendar_scope_missing',
      'L’autorisation Google Agenda n’a pas été accordée. Cliquez sur « Autoriser Google Agenda » et cochez la case Google Agenda.',
    );
  }
  const encrypted = await encryptSecret(refreshToken, encryptionKey);
  const row = {
    user_id: user.id,
    refresh_token_encrypted: encrypted,
    scope: tokenData.scope || CALENDAR_GOOGLE_SCOPE,
    calendar_timezone: timeZone,
    connected_at: new Date().toISOString(),
  };
  try {
    await supabaseRequest(env, '/rest/v1/boussole_google_calendar?on_conflict=user_id', {
      method: 'POST',
      token,
      body: row,
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      fetchImpl,
    });
  } catch (error) {
    throw mapSupabaseError(error);
  }
  return jsonResponse({ connected: true, calendarTimeZone: timeZone, scope: row.scope });
}

export async function handleCalendarDisconnect(request, env, url, fetchImpl = fetch) {
  const { token, user } = await requireSupabaseUser(request, env, fetchImpl);
  try {
    const params = new URLSearchParams({ user_id: `eq.${user.id}` });
    await supabaseRequest(env, `/rest/v1/boussole_google_calendar?${params.toString()}`, {
      method: 'DELETE',
      token,
      headers: { Prefer: 'return=minimal' },
      fetchImpl,
    });
  } catch (error) {
    throw mapSupabaseError(error);
  }
  return jsonResponse({ connected: false });
}

export async function handleCalendarSync(request, env, url, fetchImpl = fetch) {
  const { token, user } = await requireSupabaseUser(request, env, fetchImpl);
  const { encryptionKey } = requireCalendarEnv(env);
  const body = await readJsonBody(request, 1_500_000);
  if (!Array.isArray(body.events)) {
    throw new HttpError(400, 'invalid_events', 'La liste des événements à synchroniser est manquante.');
  }
  if (body.events.length > MAX_LOCAL_EVENTS) {
    throw new HttpError(413, 'too_many_events', `La synchronisation est limitée à ${MAX_LOCAL_EVENTS} événements à la fois.`);
  }
  const localMap = new Map();
  for (const raw of body.events) {
    const event = canonicalizeCalendarEvent(raw);
    if (event && !localMap.has(event.key)) localMap.set(event.key, event);
  }

  let credential;
  let links;
  try {
    credential = await getCredential(env, token, user.id, fetchImpl);
    if (!credential) {
      throw new HttpError(409, 'calendar_not_connected', 'Google Agenda n’est pas connecté à ce compte. Autorisez Google Agenda dans Compte & synchro.');
    }
    links = await getLinks(env, token, user.id, fetchImpl);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw mapSupabaseError(error);
  }

  let refreshToken;
  try {
    refreshToken = await decryptSecret(credential.refresh_token_encrypted, encryptionKey);
  } catch {
    throw new HttpError(409, 'calendar_reconnect_required', 'Le jeton Google Agenda n’est plus lisible. Reconnectez Google Agenda dans Compte & synchro.');
  }

  let tokenData;
  try {
    tokenData = await fetchGoogleAccessToken(env, refreshToken, fetchImpl);
  } catch (error) {
    throw mapGoogleApiError(error);
  }
  if ((tokenData.scope && !hasCalendarScope(tokenData.scope)) || (credential.scope && !hasCalendarScope(credential.scope))) {
    throw new HttpError(403, 'calendar_scope_missing', 'L’autorisation Google Agenda est insuffisante. Reconnectez Google Agenda pour accorder l’accès aux événements.');
  }

  const timeZone = normalizeTimeZone(body.timeZone, normalizeTimeZone(credential.calendar_timezone, 'Europe/Paris'));
  const accessToken = tokenData.accessToken;
  const stats = { pushed: 0, pulled: 0, deletedInGoogle: 0, deletedInBoussole: 0 };
  const changes = [];
  const linkUpserts = new Map();
  const linkDeletes = new Set();

  try {
    const googleEvents = await listGoogleEvents(accessToken, fetchImpl);
    const googleById = new Map();
    const googleByKey = new Map();
    for (const googleEvent of googleEvents) {
      googleById.set(googleEvent.id, googleEvent);
      const key = googleEvent.extendedProperties?.private?.boussoleKey;
      if (key && !googleByKey.has(key)) googleByKey.set(key, googleEvent);
    }
    const linksByKey = new Map(links.map((row) => [row.local_key, row]));
    const nowIso = new Date().toISOString();

    const saveLink = (localKey, googleEvent, localHash) => {
      linkUpserts.set(localKey, {
        user_id: user.id,
        local_key: localKey,
        google_event_id: googleEvent.id,
        local_hash: localHash,
        google_updated_at: googleEvent.updated || nowIso,
      });
    };

    for (const [key, localEvent] of [...localMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const link = linksByKey.get(key) || null;
      const googleEvent = link
        ? (googleById.get(link.google_event_id) || googleByKey.get(key) || null)
        : (googleByKey.get(key) || null);
      const localHash = calendarEventHash(localEvent);

      if (!link) {
        const saved = await createOrPatchGoogleEvent(accessToken, googleEvent, localEvent, timeZone, fetchImpl);
        saveLink(key, saved, localHash);
        stats.pushed += 1;
        continue;
      }

      if (!googleEvent) {
        if (link.local_hash !== localHash) {
          const created = await insertGoogleEvent(accessToken, localEvent, timeZone, fetchImpl);
          saveLink(key, created, localHash);
          stats.pushed += 1;
        } else {
          changes.push({ key, action: 'delete' });
          linkDeletes.add(key);
          stats.deletedInBoussole += 1;
        }
        continue;
      }

      const googleChanged = !sameInstant(googleEvent.updated, link.google_updated_at);
      const localChanged = link.local_hash !== localHash;

      if (localChanged) {
        const saved = await createOrPatchGoogleEvent(accessToken, googleEvent, localEvent, timeZone, fetchImpl);
        saveLink(key, saved, localHash);
        stats.pushed += 1;
      } else if (googleChanged) {
        const remoteCanonical = canonicalEventFromGoogle(googleEvent, timeZone);
        if (remoteCanonical) {
          changes.push({
            key,
            action: 'upsert',
            event: remoteFieldsFromCanonical(remoteCanonical),
          });
          saveLink(key, googleEvent, calendarEventHash(remoteCanonical));
          stats.pulled += 1;
        } else {
          // Événement Google illisible (données supprimées) : on le recrée depuis Boussole.
          const saved = await insertGoogleEvent(accessToken, localEvent, timeZone, fetchImpl);
          saveLink(key, saved, localHash);
          stats.pushed += 1;
        }
      }
    }

    // Un événement local supprimé entraîne la suppression de sa copie Google.
    for (const link of links) {
      if (localMap.has(link.local_key)) continue;
      const googleEvent = googleById.get(link.google_event_id);
      if (googleEvent) {
        const deleted = await deleteGoogleEvent(accessToken, googleEvent.id, fetchImpl);
        if (deleted) stats.deletedInGoogle += 1;
      }
      linkDeletes.add(link.local_key);
    }
  } catch (error) {
    throw mapGoogleApiError(error);
  }

  const syncedAt = new Date().toISOString();
  try {
    const upserts = [...linkUpserts.values()];
    if (upserts.length) await upsertLinks(env, token, upserts, fetchImpl);
    const deletes = [...linkDeletes].filter((key) => !linkUpserts.has(key));
    if (deletes.length) await deleteLinks(env, token, user.id, deletes, fetchImpl);
    const params = new URLSearchParams({ user_id: `eq.${user.id}` });
    await supabaseRequest(env, `/rest/v1/boussole_google_calendar?${params.toString()}`, {
      method: 'PATCH',
      token,
      body: { last_sync_at: syncedAt },
      headers: { Prefer: 'return=minimal' },
      fetchImpl,
    });
  } catch (error) {
    throw mapSupabaseError(error);
  }

  return jsonResponse({ syncedAt, timeZone, changes, stats });
}
