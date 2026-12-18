/* Client météo de Boussole.
   Interroge le relais same-origin /api/weather (qui utilise CLE_API_METEO si
   elle est configurée, sinon Open-Meteo). Si le relais n’est pas disponible
   (hébergement statique, panne), on retombe directement sur Open-Meteo.

   Les réponses sont mises en cache dans l’onglet (mémoire + sessionStorage)
   pour éviter les appels répétés : prévisions 10 min, qualité de l’air 15 min,
   modèles et UV 30 min, géocodage 12 h. Deux demandes identiques simultanées
   ne déclenchent qu’un seul appel réseau. */

const RELAY_TIMEOUT_MS = 16000;
const DIRECT_TIMEOUT_MS = 18000;
const CACHE_PREFIX = 'boussole:weather:v1:';
const MEMORY_LIMIT = 24;
const TTL_MS = {
  forecast: 10 * 60 * 1000,
  air: 15 * 60 * 1000,
  models: 30 * 60 * 1000,
  uv: 30 * 60 * 1000,
  geocode: 12 * 60 * 60 * 1000,
};

const OM_CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,uv_index';
const OM_HOURLY = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,uv_index,visibility,relative_humidity_2m';
const OM_DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,rain_sum,snowfall_sum,precipitation_hours,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant';
const OM_AIR = 'european_aqi,us_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone';
const OM_MODELS = 'ecmwf_ifs025,gfs_seamless,icon_seamless,meteofrance_seamless,ukmo_seamless';

const DIRECT = {
  geocode: (q) => `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=fr&format=json`,
  forecast: ({ latitude, longitude, days = 7 }) =>
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=${days}` +
    `&current=${OM_CURRENT}&hourly=${OM_HOURLY}&daily=${OM_DAILY}`,
  air: ({ latitude, longitude }) =>
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=${OM_AIR}&timezone=auto`,
  models: ({ latitude, longitude }) =>
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&timezone=auto` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&models=${OM_MODELS}&forecast_days=5`,
  uv: ({ latitude, longitude }) =>
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=uv_index_max&timezone=auto&forecast_days=1`,
};

const unavailable = () => new Error('Les données météo sont momentanément indisponibles. Réessayez dans un instant.');

/* ------------------------------ Cache local ------------------------------ */

const memoryCache = new Map();
const inflight = new Map();

function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

function readEntry(key) {
  const now = Date.now();
  const memory = memoryCache.get(key);
  if (memory) {
    if (now - memory.at < memory.ttl) return memory;
    memoryCache.delete(key);
  }
  const store = sessionStore();
  if (!store) return null;
  try {
    const raw = store.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || !entry.at || !entry.ttl || now - entry.at >= entry.ttl) {
      store.removeItem(CACHE_PREFIX + key);
      return null;
    }
    remember(key, entry);
    return entry;
  } catch {
    return null;
  }
}

function remember(key, entry) {
  memoryCache.set(key, entry);
  if (memoryCache.size > MEMORY_LIMIT) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
}

function writeEntry(key, entry) {
  remember(key, entry);
  const store = sessionStore();
  if (!store) return;
  try {
    store.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    /* quota de stockage atteint : le cache mémoire suffit pour l’onglet */
  }
}

function withCacheAt(value, at) {
  if (!value || typeof value !== 'object') return value;
  return { ...value, _cacheAt: at };
}

/* Renvoie la valeur en cache (avec _cacheAt = heure de récupération réelle)
   ou exécute le chargeur une seule fois pour des demandes simultanées. */
async function cachedCall(type, params, loader) {
  const key = `${type}|${JSON.stringify(params || {})}`;
  const hit = readEntry(key);
  if (hit) return withCacheAt(hit.value, hit.at);
  if (inflight.has(key)) {
    const shared = await inflight.get(key);
    return withCacheAt(shared.value, shared.at);
  }
  const promise = (async () => {
    const value = await loader();
    const entry = { at: Date.now(), ttl: TTL_MS[type] || TTL_MS.forecast, value };
    writeEntry(key, entry);
    return entry;
  })();
  inflight.set(key, promise);
  promise
    .finally(() => {
      if (inflight.get(key) === promise) inflight.delete(key);
    })
    .catch(() => {});
  const entry = await promise;
  return withCacheAt(entry.value, entry.at);
}

/** Vide le cache météo local (tests, effacement des données). */
export function resetWeatherClientCache() {
  memoryCache.clear();
  inflight.clear();
  const store = sessionStore();
  if (!store) return;
  try {
    const keys = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name && name.startsWith(CACHE_PREFIX)) keys.push(name);
    }
    keys.forEach((name) => store.removeItem(name));
  } catch {
    /* stockage indisponible */
  }
}

/* ------------------------------ Libellés --------------------------------- */

export function weatherSourceLabel(value) {
  if (value && typeof value === 'object') {
    const provider = String(value.provider || '').toLowerCase();
    if (provider === 'weatherapi') return 'WeatherAPI.com';
    if (provider === 'openweathermap') return 'OpenWeatherMap';
    if (provider === 'open-meteo') return 'Open-Meteo';
    return value.source || 'Open-Meteo';
  }
  const provider = String(value || '').toLowerCase();
  if (provider === 'weatherapi' || provider.includes('weatherapi')) return 'WeatherAPI.com';
  if (provider === 'openweathermap' || provider.includes('openweathermap')) return 'OpenWeatherMap';
  return 'Open-Meteo';
}

/* ------------------------------ Transport -------------------------------- */

function buildRelayUrl(type, params) {
  const endpoint = new URL('/api/weather', window.location.origin);
  endpoint.searchParams.set('type', type);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') endpoint.searchParams.set(key, String(value));
  }
  return endpoint.toString();
}

async function fetchJsonUrl(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      let message = '';
      let code = '';
      try {
        const data = await response.json();
        if (typeof data?.error === 'string') message = data.error;
        else if (data?.error?.message) message = data.error.message;
        code = data?.code || '';
      } catch {
        /* réponse non JSON */
      }
      const error = new Error(message || `Service météo indisponible (${response.status}).`);
      error.status = response.status;
      error.code = code;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Le service météo met trop de temps à répondre.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/* Appelle le relais ; en cas d’indisponibilité (404, 5xx, réseau), bascule sur
   Open-Meteo en direct. Les erreurs de demande (400) et de débit (429) sont
   renvoyées telles quelles. */
async function relayOrDirect(type, params, directCall) {
  try {
    return await fetchJsonUrl(buildRelayUrl(type, params), RELAY_TIMEOUT_MS);
  } catch (error) {
    const status = Number(error?.status) || 0;
    if (status === 429) throw new Error('Trop de demandes météo. Réessayez dans une minute.');
    if (status === 400) throw new Error(error.message || 'Demande météo invalide.');
    try {
      return await directCall();
    } catch {
      throw unavailable();
    }
  }
}

/* ------------------------------ API publique ----------------------------- */

/** Géocode une ville ; renvoie null si aucun lieu ne correspond. */
export async function geocodePlace(query) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Indiquez une ville.');
  const data = await cachedCall('geocode', { q: q.toLowerCase() }, () =>
    relayOrDirect('geocode', { q }, () => fetchJsonUrl(DIRECT.geocode(q), DIRECT_TIMEOUT_MS)),
  );
  const hit = Array.isArray(data?.results) ? data.results[0] : null;
  if (!hit) return null;
  return {
    name: hit.name || q,
    latitude: Number(hit.latitude),
    longitude: Number(hit.longitude),
    country: hit.country || '',
    admin1: hit.admin1 || '',
    provider: data.provider || 'open-meteo',
  };
}

export async function fetchForecast({ latitude, longitude, days = 7 } = {}) {
  const params = { latitude, longitude, days };
  const data = await cachedCall('forecast', params, () =>
    relayOrDirect('forecast', params, async () => {
      const direct = await fetchJsonUrl(DIRECT.forecast(params), DIRECT_TIMEOUT_MS);
      return { ...direct, provider: 'open-meteo', source: 'Open-Meteo' };
    }),
  );
  if (!data || !data.current) throw unavailable();
  const provider = data.provider || 'open-meteo';
  return { ...data, provider, source: data.source || weatherSourceLabel(provider) };
}

export async function fetchAirQuality({ latitude, longitude } = {}) {
  const data = await cachedCall('air', { latitude, longitude }, () =>
    relayOrDirect('air', { latitude, longitude }, async () => {
      const direct = await fetchJsonUrl(DIRECT.air({ latitude, longitude }), DIRECT_TIMEOUT_MS);
      return { ...direct, provider: 'open-meteo', source: 'Open-Meteo' };
    }),
  );
  if (!data || !data.current) throw unavailable();
  return data;
}

export async function fetchModels({ latitude, longitude } = {}) {
  return cachedCall('models', { latitude, longitude }, () =>
    relayOrDirect('models', { latitude, longitude }, () => fetchJsonUrl(DIRECT.models({ latitude, longitude }), DIRECT_TIMEOUT_MS)),
  );
}

export async function fetchUvIndex({ latitude, longitude } = {}) {
  const data = await cachedCall('uv', { latitude, longitude }, () =>
    relayOrDirect('uv', { latitude, longitude }, () => fetchJsonUrl(DIRECT.uv({ latitude, longitude }), DIRECT_TIMEOUT_MS)),
  );
  const value = Number(data?.daily?.uv_index_max?.[0]);
  return Number.isFinite(value) ? value : null;
}
