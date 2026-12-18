/* Boussole — utilitaires serveur pour le compte et Google Agenda. */

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function errorResponse(status, code, message, extra = {}) {
  return jsonResponse({ error: code, message, ...extra }, status);
}

export async function readJsonBody(request, maxBytes = 1_000_000) {
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'La demande est trop volumineuse.');
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new HttpError(400, 'invalid_json', 'Corps de requête JSON invalide.');
  }
}

export function getBearerToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : '';
}

/** Valide et normalise la configuration Supabase publique. */
export function getSupabaseConfig(env) {
  const rawUrl = String(env?.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(env?.SUPABASE_ANON_KEY || '').trim();
  if (!rawUrl || !anonKey) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.pathname && parsed.pathname !== '/') return null;
  return { url: parsed.origin, anonKey };
}

export class SupabaseError extends Error {
  constructor(status, code, message, details = '') {
    super(message || 'Erreur Supabase.');
    this.name = 'SupabaseError';
    this.status = status;
    this.code = code || '';
    this.details = details;
  }
}

export function isSchemaMissingError(error) {
  const code = String(error?.code || '');
  const text = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202'
    || text.includes('does not exist') || text.includes('could not find the table');
}

/** Appelle l’API REST Supabase avec la clé publique et le jeton utilisateur. */
export async function supabaseRequest(env, path, { method = 'GET', token = '', body, headers = {}, fetchImpl = fetch } = {}) {
  const config = getSupabaseConfig(env);
  if (!config) {
    throw new HttpError(503, 'account_not_configured', 'Le service de compte n’est pas configuré sur le serveur.');
  }
  const requestHeaders = {
    apikey: config.anonKey,
    Authorization: `Bearer ${token || config.anonKey}`,
    ...headers,
  };
  if (body !== undefined) requestHeaders['content-type'] = 'application/json';
  let response;
  try {
    response = await fetchImpl(`${config.url}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new HttpError(502, 'supabase_unreachable', 'Supabase ne répond pas pour le moment. Réessayez dans un instant.');
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const code = data && typeof data === 'object' ? String(data.code || '') : '';
    const message = data && typeof data === 'object'
      ? String(data.message || data.msg || data.error_description || data.error || '')
      : String(data || '');
    throw new SupabaseError(response.status, code, message, data && typeof data === 'object' ? String(data.details || '') : '');
  }
  return { data, headers: response.headers };
}

/** Vérifie le jeton Supabase auprès du serveur Auth et renvoie l’utilisateur. */
export async function requireSupabaseUser(request, env, fetchImpl = fetch) {
  const token = getBearerToken(request);
  if (!token) {
    throw new HttpError(401, 'auth_required', 'Connectez-vous avec Google pour continuer.');
  }
  let result;
  try {
    result = await supabaseRequest(env, '/auth/v1/user', { token, fetchImpl });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof SupabaseError && (error.status === 401 || error.status === 403)) {
      throw new HttpError(401, 'session_expired', 'Votre session a expiré. Reconnectez-vous avec Google.');
    }
    if (error instanceof SupabaseError) {
      if (isSchemaMissingError(error)) {
        throw new HttpError(503, 'supabase_schema_missing', 'La base Supabase n’est pas encore initialisée. Exécutez supabase/schema.sql dans l’éditeur SQL Supabase.');
      }
      throw new HttpError(502, 'supabase_error', 'Le service de compte Supabase a renvoyé une erreur.');
    }
    throw error;
  }
  const user = result.data;
  if (!user || typeof user !== 'object' || !user.id) {
    throw new HttpError(401, 'session_expired', 'Votre session a expiré. Reconnectez-vous avec Google.');
  }
  const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};
  return {
    token,
    user: {
      id: String(user.id),
      email: typeof user.email === 'string' ? user.email : '',
      name: String(metadata.full_name || metadata.name || '').slice(0, 120),
      avatar: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : '',
    },
  };
}

/** Traduit les erreurs Supabase liées au schéma ou au réseau en HttpError lisible. */
export function mapSupabaseError(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof SupabaseError) {
    if (isSchemaMissingError(error)) {
      return new HttpError(
        503,
        'supabase_schema_missing',
        'La base Supabase n’est pas initialisée. Exécutez le fichier supabase/schema.sql dans Supabase → SQL Editor, puis réessayez.',
      );
    }
    if (error.status === 401 || error.status === 403) {
      return new HttpError(403, 'supabase_forbidden', 'Supabase a refusé l’accès aux données de ce compte. Vérifiez les politiques RLS du schéma.');
    }
    return new HttpError(502, 'supabase_error', 'Supabase a renvoyé une erreur. Réessayez dans un instant.');
  }
  console.error('Erreur de compte inattendue', error);
  return new HttpError(500, 'server_error', 'Le service de compte a rencontré une erreur inattendue.');
}
