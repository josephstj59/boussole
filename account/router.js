/* Boussole — routes /api/account/* et /api/calendar/*. */

import {
  handleCalendarConnect,
  handleCalendarDisconnect,
  handleCalendarStatus,
  handleCalendarSync,
  isCalendarConfigured,
} from './calendar.js';
import {
  HttpError,
  errorResponse,
  getSupabaseConfig,
  jsonResponse,
  mapSupabaseError,
} from './http.js';

function methodNotAllowed(allowed) {
  return new Response(JSON.stringify({ error: 'method_not_allowed', message: 'Méthode non autorisée.' }), {
    status: 405,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      allow: allowed,
    },
  });
}

/** Routeur du compte : configuration publique, statut et Google Agenda. */
export async function handleAccount(request, env, ctx, url, fetchImpl = fetch) {
  const path = url?.pathname || new URL(request.url).pathname;
  try {
    if (path === '/api/account/config') {
      if (request.method !== 'GET') return methodNotAllowed('GET');
      const supabase = getSupabaseConfig(env);
      return jsonResponse({
        configured: Boolean(supabase),
        supabaseUrl: supabase?.url || '',
        supabaseAnonKey: supabase?.anonKey || '',
        calendarConfigured: isCalendarConfigured(env),
        guideUrl: 'https://github.com/josephstj59/boussole/blob/main/docs/GOOGLE-SUPABASE-CLOUDFLARE.md',
      });
    }
    if (path === '/api/account/status') {
      if (request.method !== 'GET') return methodNotAllowed('GET');
      return await handleCalendarStatus(request, env, url, fetchImpl);
    }
    if (path === '/api/calendar/connect') {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      return await handleCalendarConnect(request, env, url, fetchImpl);
    }
    if (path === '/api/calendar/sync') {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      return await handleCalendarSync(request, env, url, fetchImpl);
    }
    if (path === '/api/calendar/disconnect') {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      return await handleCalendarDisconnect(request, env, url, fetchImpl);
    }
    return errorResponse(404, 'not_found', 'Route de compte inconnue.');
  } catch (error) {
    const mapped = error instanceof HttpError ? error : mapSupabaseError(error);
    if (mapped.status >= 500) console.error('Erreur compte/agenda', mapped.code, mapped.message);
    return errorResponse(mapped.status, mapped.code, mapped.message, mapped.extra || {});
  }
}
