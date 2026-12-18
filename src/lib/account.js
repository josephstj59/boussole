/* Boussole — compte Google, synchronisation Supabase et Google Agenda.
   - Connexion : Supabase Auth avec le fournisseur Google (PKCE).
   - Données : synchronisation automatique des clés localStorage « boussole: »
     dans la table Supabase boussole_sync_documents (RLS par utilisateur).
   - Agenda : le Worker Cloudflare garde le jeton Google chiffré et
     synchronise les rendez-vous, événements, agendas et rappels avec Google
     Calendar (voir shared/calendar-model.js). */

import { showToast } from './ui.js';
import {
  SYNC_META_KEY,
  SYNC_TABLE,
  SYNC_TIMES_KEY,
  buildSyncPlan,
  finalizeSyncBase,
  isSyncableKey,
  mergeLocalTimes,
  nextLocalTimesAfterSync,
  sanitizeBase,
  sanitizeLocalTimes,
} from './account-core.js';
import {
  CALENDAR_GOOGLE_SCOPE,
  CALENDAR_SOURCE_KEYS,
  applyCalendarChanges,
  extractCalendarEvents,
} from '../../shared/calendar-model.js';

const OAUTH_PENDING_KEY = 'boussole:account:oauth-pending';
const ACCOUNT_GUIDE_FALLBACK = 'https://github.com/josephstj59/boussole/blob/main/docs/GOOGLE-SUPABASE-CLOUDFLARE.md';
const SYNC_INTERVAL_MS = 60_000;
const CALENDAR_AUTO_INTERVAL_MS = 5 * 60_000;
const RECONNECT_CODES = new Set(['calendar_not_connected', 'calendar_reconnect_required', 'calendar_scope_missing']);

const state = {
  configLoaded: false,
  configured: false,
  calendarConfigured: false,
  guideUrl: ACCOUNT_GUIDE_FALLBACK,
  authStatus: 'loading',
  authBusy: false,
  authError: '',
  user: null,
  sync: { status: 'idle', lastSyncAt: null, error: '', errorCode: '', pushed: 0, pulled: 0 },
  calendar: {
    available: false,
    connected: false,
    status: 'idle',
    lastSyncAt: null,
    connectedAt: null,
    timeZone: '',
    error: '',
    errorCode: '',
    needsAuthorization: false,
    busy: false,
    stats: null,
  },
  setupError: '',
};

let config = null;
let supabase = null;
let hooks = {};
const listeners = new Set();
let activeUserId = '';
let pendingAccountOpen = false;
let initialising = null;
let backgroundStarted = false;

let syncTimer = 0;
let calendarTimer = 0;
let syncRunning = null;
let syncQueued = false;
let syncQueuedReason = '';
let calendarRunning = null;
let calendarQueued = false;
let calendarQueuedAuto = true;
let connectInFlight = null;
let deviceId = '';

let applyingCloudWrites = false;
let suppressScheduling = false;
let localTimesCache = {};
let persistTimesTimer = 0;

/* ------------------------------ État / abonnés --------------------------- */

function cloneState() {
  return {
    ...state,
    user: state.user ? { ...state.user } : null,
    sync: { ...state.sync },
    calendar: { ...state.calendar, stats: state.calendar.stats ? { ...state.calendar.stats } : null },
  };
}

export function getAccountState() {
  return cloneState();
}

export function subscribeAccount(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  const snapshot = cloneState();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch (error) {
      console.error('Erreur d’abonné au compte', error);
    }
  }
}

export function isAccountSignedIn() {
  return state.authStatus === 'signed_in' && Boolean(state.user);
}

/* --------------------------- Stockage local / meta ----------------------- */

function getDeviceId() {
  if (deviceId) return deviceId;
  try {
    deviceId = globalThis.crypto?.randomUUID?.() || `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  } catch {
    deviceId = `dev-${Date.now().toString(36)}`;
  }
  return deviceId;
}

function loadMeta() {
  try {
    const raw = localStorage.getItem(SYNC_META_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { version: 1, userId: '', base: {}, lastSyncAt: null };
    }
    return {
      version: 1,
      userId: typeof parsed.userId === 'string' ? parsed.userId : '',
      base: sanitizeBase(parsed.base),
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
    };
  } catch {
    return { version: 1, userId: '', base: {}, lastSyncAt: null };
  }
}

function saveMeta(meta) {
  try {
    localStorage.setItem(SYNC_META_KEY, JSON.stringify({
      version: 1,
      userId: meta.userId || '',
      base: sanitizeBase(meta.base),
      lastSyncAt: meta.lastSyncAt || null,
    }));
  } catch {
    /* Stockage plein ou bloqué : la synchronisation réessaiera plus tard. */
  }
}

function loadTimes() {
  let stored = {};
  try {
    const raw = localStorage.getItem(SYNC_TIMES_KEY);
    if (raw) stored = sanitizeLocalTimes(JSON.parse(raw));
  } catch {
    /* ignoré */
  }
  // Les mutations locales récentes sont dans localTimesCache avant d’être
  // écrites sur disque (débounce de 350 ms) : on ne les perd jamais.
  return mergeLocalTimes(stored, localTimesCache);
}

function persistTimesNow() {
  clearTimeout(persistTimesTimer);
  persistTimesTimer = 0;
  try {
    if (Object.keys(localTimesCache).length) localStorage.setItem(SYNC_TIMES_KEY, JSON.stringify(localTimesCache));
    else localStorage.removeItem(SYNC_TIMES_KEY);
  } catch {
    /* ignoré */
  }
}

function schedulePersistTimes() {
  if (persistTimesTimer) return;
  persistTimesTimer = setTimeout(persistTimesNow, 350);
}

function handleStorageMutation(key, value, removed) {
  if (!isSyncableKey(key)) return;
  if (applyingCloudWrites) return;
  localTimesCache[key] = Date.now();
  schedulePersistTimes();
  if (suppressScheduling) return;
  scheduleAfterLocalChange(key);
  scheduleCloud('local', 1400);
  if (state.calendar.connected && CALENDAR_SOURCE_KEYS.includes(key)) scheduleCalendar('local', 3600);
  void value;
  void removed;
}

function installStoragePatch() {
  if (typeof Storage === 'undefined' || typeof window === 'undefined') return;
  globalThis.__boussoleStorageMutation = handleStorageMutation;
  if (globalThis.__boussoleStoragePatched || !window.localStorage) return;
  const proto = Storage.prototype;
  const originalSet = proto.setItem;
  const originalRemove = proto.removeItem;
  proto.setItem = function patchedSetItem(key, value) {
    const result = originalSet.call(this, key, value);
    try {
      if (this === window.localStorage) globalThis.__boussoleStorageMutation?.(String(key), String(value), false);
    } catch {
      /* ne jamais casser un enregistrement local */
    }
    return result;
  };
  proto.removeItem = function patchedRemoveItem(key) {
    const result = originalRemove.call(this, key);
    try {
      if (this === window.localStorage) globalThis.__boussoleStorageMutation?.(String(key), undefined, true);
    } catch {
      /* ignoré */
    }
    return result;
  };
  globalThis.__boussoleStoragePatched = true;
}

function localStorageEntries() {
  const entries = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !isSyncableKey(key)) continue;
      const value = localStorage.getItem(key);
      if (typeof value === 'string') entries[key] = value;
    }
  } catch {
    /* stockage inaccessible */
  }
  return entries;
}

function writeLocalEntry(key, value) {
  if (value === null || value === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

function clearLocalSyncableKeys() {
  const keys = Object.keys(localStorageEntries());
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignoré */
    }
  }
  return keys;
}

/* ------------------------------ Erreurs lisibles ------------------------- */

function friendlyAuthError(error) {
  const code = String(error?.code || error?.error_code || '');
  const message = String(error?.message || error?.error_description || error || '');
  const lower = message.toLowerCase();
  if (code === 'access_denied' || lower.includes('access_denied') || lower.includes('denied')) {
    return 'Connexion Google annulée ou refusée. Réessayez et acceptez les autorisations demandées.';
  }
  if (code === 'invalid_request' || /redirect/i.test(lower) || /redirect_uri_mismatch/i.test(lower)) {
    return 'Adresse de retour refusée. Vérifiez l’adresse du site dans Supabase (Authentication → URL Configuration) et dans Google Cloud (URI de redirection autorisé).';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider') || lower.includes('validation_failed')) {
    return 'Le fournisseur Google n’est pas activé dans Supabase. Suivez l’étape « Activer Google dans Supabase » du guide.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Connexion impossible : vérifiez Internet, l’adresse Supabase et la clé publique dans les variables Cloudflare.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Adresse e-mail non confirmée. Confirmez-la dans Google puis réessayez.';
  }
  return message ? `Connexion Google impossible : ${message.slice(0, 180)}` : 'Connexion Google impossible pour le moment.';
}

function friendlySyncError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  const lower = message.toLowerCase();
  if (code === '42P01' || code === 'PGRST205' || lower.includes('could not find the table') || lower.includes('does not exist')) {
    return 'La base Supabase n’est pas initialisée. Exécutez le fichier supabase/schema.sql dans Supabase → SQL Editor, puis réessayez.';
  }
  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Supabase a refusé l’accès (règles RLS). Vérifiez que supabase/schema.sql a bien été exécuté et que vous êtes connecté.';
  }
  if (error?.status === 401 || code === 'PGRST301' || lower.includes('jwt') || lower.includes('session')) {
    return 'Votre session a expiré. Reconnectez-vous avec Google.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Connexion impossible. Vérifiez Internet puis réessayez.';
  }
  return 'Synchronisation impossible pour le moment. Réessayez dans un instant.';
}

function calendarErrorMessage(data, status) {
  const code = String(data?.error || '');
  const message = String(data?.message || '');
  if (message) return message;
  if (status === 401) return 'Votre session a expiré. Reconnectez-vous avec Google.';
  if (code === 'calendar_not_configured') {
    return 'Google Agenda n’est pas configuré sur le serveur (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY).';
  }
  return 'La synchronisation Google Agenda a échoué. Réessayez dans un instant.';
}

/* ------------------------------- Configuration --------------------------- */

async function loadConfig() {
  try {
    const response = await fetch('/api/account/config', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    config = {
      configured: Boolean(data.configured && data.supabaseUrl && data.supabaseAnonKey),
      supabaseUrl: typeof data.supabaseUrl === 'string' ? data.supabaseUrl : '',
      supabaseAnonKey: typeof data.supabaseAnonKey === 'string' ? data.supabaseAnonKey : '',
      calendarConfigured: Boolean(data.calendarConfigured),
      guideUrl: typeof data.guideUrl === 'string' && data.guideUrl ? data.guideUrl : ACCOUNT_GUIDE_FALLBACK,
    };
  } catch {
    config = { configured: false, supabaseUrl: '', supabaseAnonKey: '', calendarConfigured: false, guideUrl: ACCOUNT_GUIDE_FALLBACK };
    state.setupError = 'Impossible de lire la configuration du serveur (/api/account/config).';
  }
  state.configLoaded = true;
  state.configured = Boolean(config.configured);
  state.calendarConfigured = Boolean(config.calendarConfigured);
  state.calendar.available = state.calendarConfigured;
  state.guideUrl = config.guideUrl;
}

/* Le module Supabase est chargé à la demande depuis un CDN épinglé : aucune
   dépendance npm n’est ajoutée au build Cloudflare. Deux miroirs sont essayés. */
const SUPABASE_CDN_URLS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm',
  'https://esm.sh/@supabase/supabase-js@2.120.1',
];

async function loadSupabaseModule() {
  let lastError = null;
  for (const url of SUPABASE_CDN_URLS) {
    try {
      const mod = await import(/* @vite-ignore */ url);
      if (mod && typeof mod.createClient === 'function') return mod;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error('Impossible de charger le module de connexion Supabase. Vérifiez votre connexion puis réessayez.', { cause: lastError });
}

async function getSupabaseClient() {
  if (!config?.configured) return null;
  if (!supabase) {
    const { createClient } = await loadSupabaseModule();
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return supabase;
}

async function getSession(sb = supabase) {
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) return null;
    return data?.session || null;
  } catch {
    return null;
  }
}

function mapUser(user) {
  const metadata = user?.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};
  return {
    id: String(user?.id || ''),
    email: typeof user?.email === 'string' ? user.email : '',
    name: String(metadata.full_name || metadata.name || '').slice(0, 120),
    avatar: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : '',
  };
}

function cleanAuthQuery() {
  try {
    const url = new URL(window.location.href);
    const keys = ['code', 'state', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'expires_in', 'token_type', 'provider_token', 'provider_refresh_token'];
    let changed = false;
    for (const key of keys) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const query = url.searchParams.toString();
      window.history.replaceState(null, '', `${url.pathname}${query ? `?${query}` : ''}${url.hash}`);
    }
  } catch {
    /* ignoré */
  }
}

/* --------------------------- Auth : session et OAuth --------------------- */

function setAuthError(message) {
  state.authError = message;
  if (state.authStatus !== 'signed_in') state.authStatus = 'signed_out';
  emit();
}

function requestOpenAccountPanel() {
  try {
    hooks.onRequestAccountPanel?.();
  } catch {
    /* ignoré */
  }
}

function resetSignedOutState({ keepError = false } = {}) {
  activeUserId = '';
  clearTimeout(syncTimer);
  clearTimeout(calendarTimer);
  state.authStatus = 'signed_out';
  state.user = null;
  state.authBusy = false;
  state.sync = { status: 'idle', lastSyncAt: null, error: '', errorCode: '', pushed: 0, pulled: 0 };
  state.calendar = {
    ...state.calendar,
    connected: false,
    status: 'idle',
    lastSyncAt: null,
    connectedAt: null,
    error: '',
    errorCode: '',
    needsAuthorization: false,
    busy: false,
    stats: null,
  };
  if (!keepError) state.authError = '';
  emit();
}

async function refreshCalendarStatus() {
  const session = await getSession();
  if (!session?.access_token) return;
  try {
    const response = await fetch('/api/account/status', {
      headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/json' },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = calendarErrorMessage(data, response.status);
      state.calendar.error = message;
      state.calendar.errorCode = data.error || 'status_failed';
      if (data.error === 'supabase_schema_missing') state.setupError = message;
      emit();
      return;
    }
    state.calendar.available = Boolean(data.configured) && state.calendarConfigured;
    state.calendar.connected = Boolean(data.connected);
    state.calendar.connectedAt = data.connectedAt || null;
    state.calendar.timeZone = data.calendarTimeZone || '';
    state.calendar.lastSyncAt = data.lastSyncAt ? Date.parse(data.lastSyncAt) || null : state.calendar.lastSyncAt;
    if (state.calendar.connected) {
      state.calendar.error = '';
      state.calendar.errorCode = '';
      state.calendar.needsAuthorization = false;
    }
    emit();
  } catch {
    state.calendar.error = 'Impossible de vérifier l’état de Google Agenda pour le moment.';
    emit();
  }
}

async function maybeConnectCalendarFromSession(session, { force = false } = {}) {
  if (!config?.calendarConfigured || !session?.access_token) {
    if (!state.calendar.connected && config?.configured && !config.calendarConfigured) {
      state.calendar.needsAuthorization = false;
    }
    return false;
  }
  const refreshToken = typeof session.provider_refresh_token === 'string' ? session.provider_refresh_token.trim() : '';
  const shouldConnect = force || !state.calendar.connected || state.calendar.needsAuthorization || Boolean(state.calendar.errorCode);
  if (!shouldConnect) return true;
  if (!refreshToken) {
    if (!state.calendar.connected) state.calendar.needsAuthorization = true;
    emit();
    return false;
  }
  if (connectInFlight) return connectInFlight;
  state.calendar.busy = true;
  state.calendar.status = 'connecting';
  state.calendar.error = '';
  emit();
  connectInFlight = (async () => {
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
      const response = await fetch('/api/calendar/connect', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ refreshToken, timeZone }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        state.calendar.connected = false;
        state.calendar.error = calendarErrorMessage(data, response.status);
        state.calendar.errorCode = data.error || 'connect_failed';
        state.calendar.needsAuthorization = RECONNECT_CODES.has(data.error) || data.error === 'invalid_refresh_token' || data.error === 'calendar_refresh_refused';
        return false;
      }
      state.calendar.connected = true;
      state.calendar.needsAuthorization = false;
      state.calendar.error = '';
      state.calendar.errorCode = '';
      state.calendar.timeZone = data.calendarTimeZone || timeZone;
      state.calendar.status = 'idle';
      return true;
    } catch {
      state.calendar.connected = false;
      state.calendar.error = 'Connexion à Google Agenda impossible. Vérifiez Internet puis réessayez.';
      state.calendar.errorCode = 'network_error';
      state.calendar.needsAuthorization = true;
      return false;
    } finally {
      state.calendar.busy = false;
      connectInFlight = null;
      emit();
    }
  })();
  return connectInFlight;
}

async function activateSession(session, { freshOAuth = false, initial = false } = {}) {
  if (!session?.user) {
    resetSignedOutState();
    return;
  }
  const user = mapUser(session.user);
  const changedUser = activeUserId !== user.id;
  activeUserId = user.id;
  state.authStatus = 'signed_in';
  state.user = user;
  state.authError = '';
  state.authBusy = false;
  emit();

  if (changedUser) {
    // Nouveau compte : on récupère immédiatement les données du compte.
    await refreshCalendarStatus();
  }

  const connected = await maybeConnectCalendarFromSession(session, { force: freshOAuth });
  if (connected && freshOAuth) showToast('Google Agenda connecté.');

  if (changedUser || freshOAuth || initial) {
    try {
      await syncCloud('login');
    } catch {
      /* l’état d’erreur est déjà affiché dans le panneau Compte */
    }
    if (state.calendar.connected) scheduleCalendar('login', 1200);
  }
}

function handleAuthEvent(event, session) {
  if (event === 'SIGNED_OUT') {
    if (state.authStatus === 'signed_in') resetSignedOutState();
    return;
  }
  if (!session?.user) return;
  const freshOAuth = event === 'SIGNED_IN';
  activateSession(session, { freshOAuth: freshOAuth && pendingAccountOpen, initial: false }).then(() => {
    if (pendingAccountOpen) {
      pendingAccountOpen = false;
      requestOpenAccountPanel();
    }
  }).catch(() => {});
}

export async function signInWithGoogle() {
  if (!config?.configured) {
    setAuthError('Le service de compte n’est pas configuré sur le serveur. Ajoutez SUPABASE_URL et SUPABASE_ANON_KEY dans Cloudflare, puis rechargez la page.');
    return;
  }
  state.authBusy = true;
  state.authError = '';
  emit();
  try {
    const sb = await getSupabaseClient();
    if (!sb) throw new Error('Client Supabase indisponible.');
    const scopes = ['openid', 'email', 'profile'];
    if (config.calendarConfigured) scopes.push(CALENDAR_GOOGLE_SCOPE);
    try {
      sessionStorage.setItem(OAUTH_PENDING_KEY, '1');
    } catch {
      pendingAccountOpen = true;
    }
    const redirectTo = `${window.location.origin}${window.location.pathname.replace(/index\.html$/, '')}`;
    const { data, error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        scopes: scopes.join(' '),
        queryParams: { access_type: 'offline', prompt: 'consent' },
        skipBrowserRedirect: true,
      },
    });
    if (error) throw error;
    if (!data?.url) throw new Error('Adresse de connexion Google absente.');
    window.location.assign(data.url);
  } catch (error) {
    try {
      sessionStorage.removeItem(OAUTH_PENDING_KEY);
    } catch {
      /* ignoré */
    }
    state.authBusy = false;
    state.authError = friendlyAuthError(error);
    emit();
  }
}

export async function authorizeCalendar() {
  await signInWithGoogle();
}

export async function signOut() {
  try {
    if (syncRunning) await syncRunning.catch(() => {});
    else if (state.user) await syncCloud('before-signout').catch(() => {});
  } catch {
    /* on se déconnecte quand même */
  }
  clearTimeout(syncTimer);
  clearTimeout(calendarTimer);
  const sb = supabase;
  if (sb) {
    try {
      await sb.auth.signOut();
    } catch {
      try {
        await sb.auth.signOut({ scope: 'local' });
      } catch {
        /* ignoré */
      }
    }
  }
  resetSignedOutState();
  showToast('Déconnecté. Vos données locales restent sur cet appareil.');
}

/* ------------------------- Synchronisation Supabase ---------------------- */

function setSyncError(error) {
  const info = {
    status: 'error',
    error: friendlySyncError(error),
    errorCode: String(error?.code || 'sync_failed'),
  };
  state.sync = { ...state.sync, ...info };
  emit();
}

async function fetchAllServerRows(sb) {
  const rows = [];
  const pageSize = 500;
  for (let from = 0; from < 20000; from += pageSize) {
    const { data, error } = await sb
      .from(SYNC_TABLE)
      .select('doc_key,value,deleted,updated_at')
      .order('doc_key', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!Array.isArray(data) || !data.length) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}

async function pushRows(sb, userId, pushes) {
  const pushedRows = [];
  for (let index = 0; index < pushes.length; index += 50) {
    const chunk = pushes.slice(index, index + 50);
    const payload = chunk.map((row) => ({
      user_id: userId,
      doc_key: row.doc_key,
      value: row.deleted ? null : row.value,
      deleted: Boolean(row.deleted),
      device_id: getDeviceId(),
    }));
    const { data, error } = await sb
      .from(SYNC_TABLE)
      .upsert(payload, { onConflict: 'user_id,doc_key' })
      .select('doc_key,value,deleted,updated_at');
    if (error) throw error;
    if (Array.isArray(data)) pushedRows.push(...data);
  }
  return pushedRows;
}

async function runCloudSync(reason) {
  const sb = await getSupabaseClient();
  if (!sb) return { skipped: true, changedKeys: [] };
  const session = await getSession(sb);
  if (!session?.user) {
    state.sync = { ...state.sync, status: 'idle' };
    emit();
    return { skipped: true, changedKeys: [] };
  }
  const userId = session.user.id;
  let meta = loadMeta();

  if (meta.userId && meta.userId !== userId) {
    // Un autre compte Google se connecte sur ce navigateur : on ne mélange
    // jamais les données locales de l’ancien compte avec le nouveau.
    applyingCloudWrites = true;
    suppressScheduling = true;
    let removedKeys = [];
    try {
      removedKeys = clearLocalSyncableKeys();
      try {
        localStorage.removeItem(SYNC_TIMES_KEY);
      } catch {
        /* ignoré */
      }
      localTimesCache = {};
      meta = { version: 1, userId, base: {}, lastSyncAt: null };
      saveMeta(meta);
      persistTimesNow();
    } finally {
      applyingCloudWrites = false;
      suppressScheduling = false;
    }
    if (removedKeys.length) {
      try {
        hooks.onDataApplied?.({ keys: removedKeys, reason: 'account-switch' });
      } catch (error) {
        console.error('Erreur de rechargement après changement de compte', error);
      }
    }
  } else if (!meta.userId) {
    meta.userId = userId;
  }

  state.sync = { ...state.sync, status: 'syncing', error: '', errorCode: '' };
  emit();

  try {
    const localTimes = loadTimes();
    localTimesCache = { ...localTimes };
    const serverRows = await fetchAllServerRows(sb);
    const localEntries = localStorageEntries();
    const plan = buildSyncPlan({
      local: localEntries,
      base: sanitizeBase(meta.base),
      server: serverRows,
      localTimes,
    });
    const pushedRows = plan.pushes.length ? await pushRows(sb, userId, plan.pushes) : [];
    const nextBase = finalizeSyncBase(plan, pushedRows);

    const appliedKeys = [];
    const failedKeys = new Set();
    if (plan.writesLocal.length) {
      applyingCloudWrites = true;
      suppressScheduling = true;
      try {
        for (const write of plan.writesLocal) {
          try {
            writeLocalEntry(write.key, write.value);
            appliedKeys.push(write.key);
          } catch {
            failedKeys.add(write.key);
          }
        }
      } finally {
        applyingCloudWrites = false;
        suppressScheduling = false;
      }
    }
    for (const key of failedKeys) {
      const previous = sanitizeBase(meta.base)[key];
      if (previous) nextBase[key] = previous;
      else delete nextBase[key];
    }

    // Conserver les modifications enregistrées pendant que la requête réseau
    // était en cours (localTimesCache plus récent que l’instantané localTimes).
    const nextTimes = nextLocalTimesAfterSync(localTimes, plan, { latestTimes: localTimesCache });
    for (const key of failedKeys) {
      const time = Math.max(Number(localTimes[key]) || 0, Number(nextTimes[key]) || 0);
      if (time) nextTimes[key] = time;
    }
    localTimesCache = nextTimes;
    persistTimesNow();
    const lastSyncAt = new Date().toISOString();
    saveMeta({ version: 1, userId, base: nextBase, lastSyncAt });
    state.sync = {
      status: 'synced',
      lastSyncAt: Date.now(),
      error: '',
      errorCode: '',
      pushed: plan.pushes.length,
      pulled: appliedKeys.length,
    };
    emit();
    if (appliedKeys.length) {
      try {
        hooks.onDataApplied?.({ keys: appliedKeys, reason });
      } catch (error) {
        console.error('Erreur de rechargement après synchronisation', error);
      }
    }
    return { changedKeys: appliedKeys, pushed: plan.pushes.length, pulled: appliedKeys.length };
  } catch (error) {
    setSyncError(error);
    throw error;
  }
}

function syncCloud(reason = 'auto') {
  if (!state.user) return Promise.resolve({ skipped: true, changedKeys: [] });
  syncQueuedReason = reason;
  if (syncRunning) {
    syncQueued = true;
    return syncRunning;
  }
  syncRunning = (async () => {
    let result = { skipped: true, changedKeys: [] };
    do {
      syncQueued = false;
      const nextReason = syncQueuedReason || reason;
      syncQueuedReason = '';
      result = await runCloudSync(nextReason);
    } while (syncQueued);
    return result;
  })().finally(() => {
    syncRunning = null;
  });
  return syncRunning;
}

function scheduleCloud(reason = 'auto', delay = 1400) {
  if (!state.user) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = 0;
    syncCloud(reason).catch(() => {});
  }, Math.max(0, delay));
}

/* --------------------------- Synchronisation agenda ---------------------- */

async function requestCalendarSyncApi(events) {
  const session = await getSession();
  if (!session?.access_token) {
    const error = new Error('Connectez-vous avec Google pour synchroniser l’agenda.');
    error.code = 'auth_required';
    throw error;
  }
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  let response;
  try {
    response = await fetch('/api/calendar/sync', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({ events, timeZone }),
    });
  } catch {
    const error = new Error('Connexion impossible. Vérifiez Internet puis réessayez.');
    error.code = 'network_error';
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(calendarErrorMessage(data, response.status));
    error.code = data.error || 'calendar_sync_failed';
    error.status = response.status;
    throw error;
  }
  return data;
}

async function runCalendarSyncOnce({ auto = false } = {}) {
  if (!state.user) throw new Error('Connectez-vous avec Google pour synchroniser l’agenda.');
  if (!state.calendar.connected) throw new Error('Google Agenda n’est pas connecté. Autorisez Google Agenda dans Compte & synchro.');
  state.calendar = { ...state.calendar, status: 'syncing', busy: true, error: '', errorCode: '' };
  emit();
  try {
    const entries = localStorageEntries();
    const events = extractCalendarEvents(entries);
    const data = await requestCalendarSyncApi(events);
    const changes = Array.isArray(data.changes) ? data.changes : [];
    const applied = applyCalendarChanges(entries, changes);
    const changedKeys = applied.changedStorageKeys.filter((key) => typeof applied.entries[key] === 'string');

    suppressScheduling = true;
    const appliedNow = [];
    try {
      for (const key of changedKeys) {
        const before = entries[key];
        const after = applied.entries[key];
        if (before === after) continue;
        try {
          localStorage.setItem(key, after);
          appliedNow.push(key);
        } catch {
          /* écriture locale impossible : ignoré */
        }
      }
    } finally {
      suppressScheduling = false;
    }
    persistTimesNow();

    const syncedAt = data.syncedAt ? Date.parse(data.syncedAt) || Date.now() : Date.now();
    state.calendar = {
      ...state.calendar,
      connected: true,
      status: 'synced',
      busy: false,
      lastSyncAt: syncedAt,
      error: '',
      errorCode: '',
      needsAuthorization: false,
      stats: data.stats || null,
    };
    emit();
    if (appliedNow.length) {
      try {
        hooks.onDataApplied?.({ keys: appliedNow, reason: 'calendar' });
      } catch (error) {
        console.error('Erreur de rechargement après synchronisation agenda', error);
      }
      try {
        await syncCloud('calendar-pull');
      } catch {
        /* l’erreur de synchronisation est déjà affichée */
      }
    }
    return { ...data, appliedKeys: appliedNow, auto };
  } catch (error) {
    const code = String(error?.code || 'calendar_sync_failed');
    const reconnect = RECONNECT_CODES.has(code);
    state.calendar = {
      ...state.calendar,
      connected: reconnect ? false : state.calendar.connected,
      status: 'error',
      busy: false,
      error: error.message || 'Synchronisation Google Agenda impossible.',
      errorCode: code,
      needsAuthorization: reconnect ? true : state.calendar.needsAuthorization,
    };
    emit();
    throw error;
  }
}

function calendarSyncNowInternal(options = {}) {
  if (calendarRunning) {
    calendarQueued = true;
    calendarQueuedAuto = Boolean(options.auto);
    return calendarRunning;
  }
  calendarRunning = (async () => {
    let result = null;
    do {
      calendarQueued = false;
      const opts = { auto: calendarQueued ? calendarQueuedAuto : Boolean(options.auto) };
      result = await runCalendarSyncOnce(opts);
    } while (calendarQueued);
    return result;
  })().finally(() => {
    calendarRunning = null;
  });
  return calendarRunning;
}

async function runAutoCalendarSync() {
  if (!state.user || !state.calendar.connected) return null;
  try {
    await syncCloud('before-calendar').catch(() => {});
    if (!state.user || !state.calendar.connected) return null;
    return await calendarSyncNowInternal({ auto: true });
  } catch {
    return null;
  }
}

function scheduleCalendar(reason = 'local', delay = 3600) {
  if (!state.user || !state.calendar.connected) return;
  clearTimeout(calendarTimer);
  calendarTimer = setTimeout(() => {
    calendarTimer = 0;
    runAutoCalendarSync();
    void reason;
  }, Math.max(0, delay));
}

export async function syncCalendarNow({ auto = false } = {}) {
  try {
    const result = await calendarSyncNowInternal({ auto });
    if (!auto) {
      const stats = result?.stats || {};
      const parts = [];
      if (stats.pushed) parts.push(`${stats.pushed} envoyé${stats.pushed > 1 ? 's' : ''}`);
      if (stats.pulled) parts.push(`${stats.pulled} récupéré${stats.pulled > 1 ? 's' : ''}`);
      if (stats.deletedInGoogle) parts.push(`${stats.deletedInGoogle} supprimé${stats.deletedInGoogle > 1 ? 's' : ''} dans Google`);
      showToast(parts.length ? `Google Agenda synchronisé : ${parts.join(', ')}.` : 'Google Agenda est à jour.');
    }
    return result;
  } catch (error) {
    if (!auto) showToast(error.message || 'Synchronisation Google Agenda impossible.');
    return null;
  }
}

/** Synchronisation complète demandée depuis le panneau Compte. */
export async function syncNow() {
  if (!state.user) {
    showToast('Connectez-vous avec Google pour synchroniser.');
    return false;
  }
  clearTimeout(syncTimer);
  clearTimeout(calendarTimer);
  try {
    await syncCloud('manual');
    let calendarResult = null;
    if (state.calendar.connected) {
      try {
        calendarResult = await calendarSyncNowInternal({ auto: true });
      } catch (error) {
        showToast(error?.message || friendlySyncError(error));
        return false;
      }
    }
    if (calendarResult) {
      const stats = calendarResult.stats || {};
      const parts = [];
      if (stats.pushed) parts.push(`${stats.pushed} envoyé${stats.pushed > 1 ? 's' : ''}`);
      if (stats.pulled) parts.push(`${stats.pulled} récupéré${stats.pulled > 1 ? 's' : ''}`);
      showToast(parts.length ? `Synchronisation terminée : ${parts.join(', ')}.` : 'Synchronisation terminée : tout est à jour.');
    } else {
      showToast('Synchronisation terminée : tout est à jour.');
    }
    return true;
  } catch (error) {
    showToast(friendlySyncError(error));
    return false;
  }
}

export async function disconnectCalendar() {
  if (!state.user) return false;
  state.calendar.busy = true;
  emit();
  try {
    const session = await getSession();
    if (!session?.access_token) throw new Error('Session absente.');
    const response = await fetch('/api/calendar/disconnect', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/json' },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(calendarErrorMessage(data, response.status));
    state.calendar = { ...state.calendar, connected: false, busy: false, status: 'idle', error: '', errorCode: '', needsAuthorization: false };
    emit();
    showToast('Google Agenda déconnecté. Les événements déjà copiés restent dans Google Agenda.');
    return true;
  } catch (error) {
    state.calendar = { ...state.calendar, busy: false, error: error.message || 'Déconnexion impossible.' };
    emit();
    showToast(error.message || 'Déconnexion de Google Agenda impossible.');
    return false;
  }
}

/* ------------------------------ Effacement ------------------------------- */

/** Supprime les données synchronisées du compte (Supabase) et les copies
    Google Agenda créées par Boussole. Ne touche pas aux données locales :
    les appelants décident de les effacer ou non. */
export async function deleteAccountCloudData() {
  if (!state.user) return { skipped: true, googleCleanup: true };
  let googleCleanup = true;
  if (state.calendar.connected) {
    try {
      await requestCalendarSyncApi([]);
      state.calendar = { ...state.calendar, lastSyncAt: Date.now(), stats: null };
    } catch (error) {
      googleCleanup = false;
      console.warn('Nettoyage Google Agenda impossible', error?.message || error);
    }
  }
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('Service de compte indisponible.');
  const session = await getSession(sb);
  if (!session?.user) return { skipped: true, googleCleanup };
  const { error } = await sb.from(SYNC_TABLE).delete().eq('user_id', session.user.id);
  if (error) {
    const wrapped = new Error(friendlySyncError(error));
    wrapped.code = error.code;
    throw wrapped;
  }
  const { error: linksError } = await sb.from('boussole_calendar_links').delete().eq('user_id', session.user.id);
  if (linksError) {
    const wrapped = new Error(friendlySyncError(linksError));
    wrapped.code = linksError.code;
    throw wrapped;
  }
  const { error: credentialError } = await sb.from('boussole_google_calendar').delete().eq('user_id', session.user.id);
  if (credentialError) {
    const wrapped = new Error(friendlySyncError(credentialError));
    wrapped.code = credentialError.code;
    throw wrapped;
  }
  clearTimeout(syncTimer);
  clearTimeout(calendarTimer);
  saveMeta({ version: 1, userId: session.user.id, base: {}, lastSyncAt: null });
  localTimesCache = {};
  persistTimesNow();
  state.sync = { status: 'idle', lastSyncAt: null, error: '', errorCode: '', pushed: 0, pulled: 0 };
  state.calendar = {
    ...state.calendar,
    connected: false,
    status: 'idle',
    lastSyncAt: null,
    connectedAt: null,
    error: '',
    errorCode: '',
    needsAuthorization: false,
    busy: false,
    stats: null,
  };
  emit();
  return { cloudDeleted: true, googleCleanup };
}

/** Efface les données Boussole de l’appareil et, si un compte est connecté,
    les données synchronisées du compte ainsi que les copies Google Agenda. */
export async function wipeAccountData() {
  const cloud = await deleteAccountCloudData();
  let keys = [];
  applyingCloudWrites = true;
  suppressScheduling = true;
  try {
    keys = clearLocalSyncableKeys();
    try {
      localStorage.removeItem(SYNC_META_KEY);
      localStorage.removeItem(SYNC_TIMES_KEY);
    } catch {
      /* ignoré */
    }
  } finally {
    applyingCloudWrites = false;
    suppressScheduling = false;
  }
  localTimesCache = {};
  persistTimesNow();
  emit();
  if (keys.length) {
    try {
      hooks.onDataApplied?.({ keys, reason: 'wipe' });
    } catch (error) {
      console.error('Erreur de rechargement après effacement', error);
    }
  }
  return { ...cloud, removedLocalKeys: keys.length };
}

/* ---------------------- Synchronisation en arrière-plan ------------------ */

async function autoTick() {
  if (!state.user || document.visibilityState === 'hidden') return;
  try {
    await syncCloud('auto');
  } catch {
    return;
  }
  if (state.calendar.connected && Date.now() - (state.calendar.lastSyncAt || 0) > CALENDAR_AUTO_INTERVAL_MS) {
    await runAutoCalendarSync();
  }
}

function startBackgroundSync() {
  if (backgroundStarted) return;
  backgroundStarted = true;
  setInterval(() => {
    autoTick();
  }, SYNC_INTERVAL_MS);
  window.addEventListener('online', () => {
    if (!state.user) return;
    scheduleCloud('online', 300);
    if (state.calendar.connected) scheduleCalendar('online', 1500);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.user) return;
    scheduleCloud('visible', 200);
    if (state.calendar.connected) scheduleCalendar('visible', 1200);
  });
  window.addEventListener('storage', (event) => {
    if (!event.key || !isSyncableKey(event.key)) return;
    try {
      hooks.onDataApplied?.({ keys: [event.key], reason: 'external-tab' });
    } catch {
      /* ignoré */
    }
    if (state.user) {
      scheduleCloud('external-tab', 600);
      if (state.calendar.connected && CALENDAR_SOURCE_KEYS.includes(event.key)) scheduleCalendar('external-tab', 2000);
    }
  });
}

/* --------------------------------- Init ---------------------------------- */

export async function initAccount(nextHooks = {}) {
  hooks = nextHooks || {};
  installStoragePatch();
  if (initialising) return initialising;
  initialising = (async () => {
    localTimesCache = loadTimes();
    const search = new URLSearchParams(window.location.search);
    const oauthError = search.get('error_description') || search.get('error');
    const hasAuthParams = search.has('code') || search.has('error') || search.has('state') || search.has('access_token');
    try {
      if (sessionStorage.getItem(OAUTH_PENDING_KEY) === '1') {
        pendingAccountOpen = true;
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
      }
    } catch {
      /* ignoré */
    }
    if (hasAuthParams) pendingAccountOpen = true;

    await loadConfig();
    state.authStatus = 'loading';
    emit();

    if (!config.configured) {
      state.authStatus = 'signed_out';
      state.authBusy = false;
      emit();
      return;
    }
    const sb = await getSupabaseClient();
    if (!sb) {
      state.authStatus = 'signed_out';
      emit();
      return;
    }

    if (oauthError) {
      // Une erreur OAuth (par exemple « Reconnecter Google Agenda » annulé)
      // ne doit pas masquer une session Supabase déjà active sur cet appareil.
      let existingSession = null;
      try {
        const { data } = await sb.auth.getSession();
        existingSession = data?.session || null;
      } catch {
        existingSession = null;
      }
      cleanAuthQuery();
      const authError = friendlyAuthError({ error_description: oauthError });
      if (existingSession?.user) {
        await activateSession(existingSession, { freshOAuth: false, initial: false });
        state.authError = authError;
        state.authBusy = false;
        emit();
        startBackgroundSync();
        if (pendingAccountOpen) {
          pendingAccountOpen = false;
          requestOpenAccountPanel();
        }
        return;
      }
      state.authError = authError;
      state.authStatus = 'signed_out';
      state.authBusy = false;
      emit();
      if (pendingAccountOpen) {
        pendingAccountOpen = false;
        requestOpenAccountPanel();
      }
      return;
    }

    let session = null;
    try {
      const { data, error } = await sb.auth.getSession();
      if (error && !search.has('code')) state.authError = friendlyAuthError(error);
      session = data?.session || null;
    } catch {
      session = null;
    }
    cleanAuthQuery();

    if (session?.user) {
      await activateSession(session, { freshOAuth: pendingAccountOpen, initial: true });
    } else {
      state.authStatus = 'signed_out';
      emit();
    }
    startBackgroundSync();
    if (pendingAccountOpen) {
      pendingAccountOpen = false;
      requestOpenAccountPanel();
    }

    sb.auth.onAuthStateChange((event, nextSession) => {
      // Supabase recommande de différer les appels asynchrones hors du callback.
      setTimeout(() => handleAuthEvent(event, nextSession), 0);
    });
  })();
  try {
    await initialising;
  } catch (error) {
    console.error('Initialisation du compte impossible', error);
    state.authStatus = 'signed_out';
    state.setupError = 'Initialisation du compte impossible. Rechargez la page.';
    emit();
  } finally {
    initialising = null;
  }
}

/** Vide les minuteurs internes (tests ou démontage). */
export function resetAccountForTests() {
  clearTimeout(syncTimer);
  clearTimeout(calendarTimer);
  clearTimeout(persistTimesTimer);
  syncRunning = null;
  calendarRunning = null;
  connectInFlight = null;
  listeners.clear();
  initialising = null;
  backgroundStarted = false;
}
