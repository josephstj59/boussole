/* Relais météo (/api/weather).
   Le navigateur interroge ce point d’entrée same-origin : le Worker utilise la
   clé CLE_API_METEO si elle est configurée (WeatherAPI.com ou OpenWeatherMap,
   détectés automatiquement), sinon il interroge Open-Meteo sans clé. La clé ne
   quitte jamais le Worker et n’apparaît ni dans les réponses ni dans les
   erreurs. Les réponses sont normalisées au format Open-Meteo attendu par les
   outils météo de Boussole. */

import { jsonError, readCapped } from './fetch-proxy.js';
import { str } from './util.js';

const TIMEOUT_MS = 12000;
const PROBE_TIMEOUT_MS = 8000;
const MAX_BYTES = 2 * 1024 * 1024;
const FORECAST_DAYS_MAX = 14;
const FORECAST_TTL_MS = 10 * 60 * 1000;
const AIR_TTL_MS = 15 * 60 * 1000;
const MODELS_TTL_MS = 30 * 60 * 1000;
const UV_TTL_MS = 30 * 60 * 1000;
const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_LIMIT = 200;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 60;
const RATE_BUCKETS_LIMIT = 5000;

const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const OPEN_METEO_AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WEATHERAPI_BASE = 'https://api.weatherapi.com/v1';
const OWM_BASE = 'https://api.openweathermap.org';

const PROVIDERS = ['weatherapi', 'openweathermap', 'open-meteo'];

const OM_CURRENT_FIELDS = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,uv_index';
const OM_HOURLY_FIELDS = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,uv_index,visibility,relative_humidity_2m';
const OM_DAILY_FIELDS = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,rain_sum,snowfall_sum,precipitation_hours,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant';
const OM_AIR_FIELDS = 'european_aqi,us_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone';
const OM_MODELS = 'ecmwf_ifs025,gfs_seamless,icon_seamless,meteofrance_seamless,ukmo_seamless';

const responseCache = new Map();
const providerCache = new Map();
const rateBuckets = new Map();
const pendingFetches = new Map();

/** Vide les caches et compteurs (tests, changement de configuration). */
export function resetWeatherCache() {
  responseCache.clear();
  providerCache.clear();
  rateBuckets.clear();
  pendingFetches.clear();
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function hashText(value) {
  let hash = 0x811c9dc5;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function cleanKey(env) {
  return typeof env?.CLE_API_METEO === 'string' ? env.CLE_API_METEO.trim() : '';
}

function forcedProvider(env) {
  const forced = str(env?.METEO_PROVIDER).toLowerCase();
  return PROVIDERS.includes(forced) ? forced : '';
}

function envFingerprint(env, key) {
  return hashText(`${forcedProvider(env)}|${key}`);
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function kmhFromMps(value) {
  const n = numOrNull(value);
  return n === null ? null : Math.round(n * 3.6 * 10) / 10;
}

function maxOf(list) {
  const values = list.filter((n) => Number.isFinite(n));
  return values.length ? Math.max(...values) : null;
}

function minOf(list) {
  const values = list.filter((n) => Number.isFinite(n));
  return values.length ? Math.min(...values) : null;
}

/* ------------------------------- Transport ------------------------------- */

async function fetchJson(fetchImpl, url, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response || typeof response.ok !== 'boolean') return { ok: false, httpStatus: 0 };
    if (!response.ok) return { ok: false, httpStatus: Number(response.status) || 0 };
    const { bytes, truncated } = await readCapped(response, MAX_BYTES);
    if (truncated) return { ok: false, httpStatus: 502, truncated: true };
    const text = new TextDecoder().decode(bytes);
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, httpStatus: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------- Cache / débit --------------------------- */

function cacheGet(key) {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > hit.ttl) {
    responseCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttl) {
  if (responseCache.size >= CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.set(key, { at: Date.now(), ttl, value });
}

/* Cache partagé avec déduplication : deux demandes identiques simultanées
   (deux outils ouverts en même temps, par exemple) ne déclenchent qu’un seul
   appel au fournisseur. Les échecs ne sont jamais mis en cache. */
function cachedLoad(key, ttl, loader) {
  const hit = cacheGet(key);
  if (hit) return Promise.resolve(hit);
  if (pendingFetches.has(key)) return pendingFetches.get(key);
  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      pendingFetches.delete(key);
      if (value !== null && value !== undefined) cacheSet(key, value, ttl);
      return value;
    })
    .catch((error) => {
      pendingFetches.delete(key);
      throw error;
    });
  pendingFetches.set(key, promise);
  return promise;
}

function allowRequest(ip) {
  if (!ip) return true;
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(ip, bucket);
    if (rateBuckets.size > RATE_BUCKETS_LIMIT) {
      for (const [key, value] of rateBuckets) {
        if (now - value.start >= RATE_WINDOW_MS) rateBuckets.delete(key);
      }
    }
  }
  bucket.count += 1;
  return bucket.count <= RATE_LIMIT;
}

/* --------------------------- Détection fournisseur ----------------------- */

export async function resolveProvider(env, fetchImpl = fetch) {
  const forced = forcedProvider(env);
  if (forced) return forced;
  const key = cleanKey(env);
  if (!key) return 'open-meteo';
  const fingerprint = hashText(key);
  if (providerCache.has(fingerprint)) return providerCache.get(fingerprint);

  const weatherApiProbe = await fetchJson(
    fetchImpl,
    `${WEATHERAPI_BASE}/search.json?key=${encodeURIComponent(key)}&q=Paris`,
    PROBE_TIMEOUT_MS,
  );
  if (weatherApiProbe.ok && Array.isArray(weatherApiProbe.data)) {
    providerCache.set(fingerprint, 'weatherapi');
    return 'weatherapi';
  }

  const owmProbe = await fetchJson(
    fetchImpl,
    `${OWM_BASE}/geo/1.0/direct?q=Paris&limit=1&appid=${encodeURIComponent(key)}`,
    PROBE_TIMEOUT_MS,
  );
  if (owmProbe.ok && Array.isArray(owmProbe.data)) {
    providerCache.set(fingerprint, 'openweathermap');
    return 'openweathermap';
  }

  providerCache.set(fingerprint, 'open-meteo');
  return 'open-meteo';
}

async function withProviderFallback(env, key, fetchImpl, tasks) {
  const provider = await resolveProvider(env, fetchImpl);
  const order =
    provider === 'weatherapi'
      ? ['weatherapi', 'openweathermap', 'openMeteo']
      : provider === 'openweathermap'
        ? ['openweathermap', 'openMeteo']
        : ['openMeteo'];
  for (const name of order) {
    if ((name === 'weatherapi' || name === 'openweathermap') && !key) continue;
    try {
      const result = await tasks[name]();
      if (result) return result;
    } catch {
      /* Ce fournisseur a échoué : on essaie le suivant. */
    }
  }
  return null;
}

/**
 * Récupère les prévisions via le fournisseur configuré (CLE_API_METEO :
 * WeatherAPI.com ou OpenWeatherMap, sinon Open-Meteo) ainsi que la qualité de
 * l’air et les modèles Open-Meteo. Point d’entrée partagé par /api/weather et
 * par la tâche IA météo (/api/ai, task « weather »). Renvoie null si les
 * prévisions sont indisponibles.
 */
function forecastKey(latitude, longitude, fingerprint) {
  return `forecast|${latitude}|${longitude}|${fingerprint}`;
}

/* Tronque des prévisions complètes (14 jours) au nombre de jours demandé.
   Une seule copie 14 jours est ainsi mise en cache et partagée entre les
   outils (météo 6/7 jours, météo intelligente 14 jours, tâche IA météo),
   quel que soit le nombre de jours demandé. */
function sliceForecast(payload, days) {
  if (!payload || !Number.isFinite(days)) return payload;
  const wanted = Math.max(1, Math.min(FORECAST_DAYS_MAX, Math.floor(days)));
  const out = { ...payload };
  const daily = payload.daily;
  const dailyTimes = Array.isArray(daily?.time) ? daily.time : [];
  let dayCount = wanted;
  if (dailyTimes.length) {
    dayCount = Math.min(wanted, dailyTimes.length);
    if (dayCount < dailyTimes.length) {
      const nextDaily = { ...daily };
      for (const field of Object.keys(daily)) {
        if (Array.isArray(daily[field])) nextDaily[field] = daily[field].slice(0, dayCount);
      }
      out.daily = nextDaily;
    }
  }
  const hourly = payload.hourly;
  if (hourly && Array.isArray(hourly.time) && hourly.time.length && dailyTimes.length) {
    const lastDate = String(dailyTimes[dayCount - 1] || '');
    let cut = hourly.time.length;
    if (lastDate) {
      const index = hourly.time.findIndex((time) => String(time).slice(0, 10) > lastDate);
      if (index >= 0) cut = index;
    }
    if (cut < hourly.time.length) {
      const nextHourly = { ...hourly };
      for (const field of Object.keys(hourly)) {
        if (Array.isArray(hourly[field])) nextHourly[field] = hourly[field].slice(0, cut);
      }
      out.hourly = nextHourly;
    }
  }
  return out;
}

function fullForecast({ latitude, longitude, env, key, fingerprint, fetchImpl }) {
  return cachedLoad(forecastKey(latitude, longitude, fingerprint), FORECAST_TTL_MS, async () => {
    const payload = await withProviderFallback(env, key, fetchImpl, {
      weatherapi: () => weatherapiForecast({ latitude, longitude, days: FORECAST_DAYS_MAX }, key, fetchImpl),
      openweathermap: () => owmForecast({ latitude, longitude, days: FORECAST_DAYS_MAX }, key, fetchImpl),
      openMeteo: () => openMeteoForecast({ latitude, longitude, days: FORECAST_DAYS_MAX }, fetchImpl),
    });
    if (!payload || !payload.current) throw new Error('forecast_unavailable');
    return payload;
  });
}

export async function collectWeatherData({ latitude, longitude, days = 7, env = {}, fetchImpl = fetch } = {}) {
  const key = cleanKey(env);
  const fingerprint = envFingerprint(env, key);
  let full;
  try {
    full = await fullForecast({ latitude, longitude, env, key, fingerprint, fetchImpl });
  } catch {
    return null;
  }
  const [air, models] = await Promise.all([
    cachedLoad(`air|${latitude}|${longitude}|${fingerprint}`, AIR_TTL_MS, () => openMeteoAir({ latitude, longitude }, fetchImpl)).catch(() => null),
    cachedLoad(`models|${latitude}|${longitude}|${fingerprint}`, MODELS_TTL_MS, () => openMeteoModels({ latitude, longitude }, fetchImpl)).catch(() => null),
  ]);
  return { forecast: sliceForecast(full, days), air, models };
}

/* ------------------------------ Géocodage -------------------------------- */

async function openMeteoGeocode(query, fetchImpl) {
  const url = `${OPEN_METEO_GEOCODE_URL}?name=${encodeURIComponent(query)}&count=1&language=fr&format=json`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !res.data) throw new Error('geocode_unavailable');
  const results = (Array.isArray(res.data.results) ? res.data.results : []).slice(0, 1).map((item) => ({
    name: item.name || '',
    latitude: numOrNull(item.latitude),
    longitude: numOrNull(item.longitude),
    country: item.country || '',
    admin1: item.admin1 || '',
  }));
  return { results, provider: 'open-meteo', source: 'Open-Meteo' };
}

async function weatherapiGeocode(query, key, fetchImpl) {
  const url = `${WEATHERAPI_BASE}/search.json?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&lang=fr`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !Array.isArray(res.data)) throw new Error('geocode_unavailable');
  const results = res.data.slice(0, 1).map((item) => ({
    name: item.name || '',
    latitude: numOrNull(item.lat),
    longitude: numOrNull(item.lon),
    country: item.country || '',
    admin1: item.region || '',
  }));
  return { results, provider: 'weatherapi', source: 'WeatherAPI.com' };
}

async function owmGeocode(query, key, fetchImpl) {
  const url = `${OWM_BASE}/geo/1.0/direct?q=${encodeURIComponent(query)}&limit=1&appid=${encodeURIComponent(key)}`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !Array.isArray(res.data)) throw new Error('geocode_unavailable');
  const results = res.data.slice(0, 1).map((item) => ({
    name: item.local_names?.fr || item.name || '',
    latitude: numOrNull(item.lat),
    longitude: numOrNull(item.lon),
    country: item.country || '',
    admin1: item.state || '',
  }));
  return { results, provider: 'openweathermap', source: 'OpenWeatherMap' };
}

/* --------------------------- Codes météo → WMO --------------------------- */

const WEATHERAPI_WMO = {
  1000: 0, 1003: 2, 1006: 3, 1009: 3, 1030: 45, 1063: 80, 1066: 85, 1069: 66, 1072: 56, 1087: 95,
  1114: 75, 1117: 75, 1135: 45, 1147: 48,
  1150: 51, 1153: 53, 1168: 56, 1171: 57,
  1180: 61, 1183: 61, 1186: 63, 1189: 63, 1192: 65, 1195: 65, 1198: 66, 1201: 67,
  1204: 66, 1207: 67, 1210: 71, 1213: 71, 1216: 73, 1219: 73, 1222: 75, 1225: 75, 1237: 77,
  1240: 80, 1243: 81, 1246: 82, 1249: 66, 1252: 67, 1255: 85, 1258: 86, 1261: 77, 1264: 77,
  1273: 95, 1276: 95, 1279: 95, 1282: 95,
};

/** Convertit un code WeatherAPI.com en code WMO (open-meteo). */
export function weatherApiToWmo(code, text = '') {
  const num = Number(code);
  if (Number.isFinite(num) && WEATHERAPI_WMO[num] !== undefined) return WEATHERAPI_WMO[num];
  const t = String(text || '').toLowerCase();
  if (/thunder|orage|tonnerre/.test(t)) return 95;
  if (/sleet|freezing rain|vergl/.test(t)) return 66;
  if (/snow|neige|blizzard/.test(t)) return 71;
  if (/drizzle|bruine/.test(t)) return 53;
  if (/rain|pluie|shower|averse/.test(t)) return 61;
  if (/fog|mist|brouillard|brume/.test(t)) return 45;
  if (/overcast|couvert/.test(t)) return 3;
  if (/cloud|nuage/.test(t)) return 2;
  if (/sunny|clear|dégagé|soleil/.test(t)) return 0;
  return 3;
}

/** Convertit un code de condition OpenWeatherMap en code WMO (open-meteo). */
export function owmToWmo(id) {
  const n = Number(id);
  if (!Number.isFinite(n)) return 3;
  if (n >= 200 && n < 300) {
    if (n === 202 || n === 212) return 99;
    if (n === 201 || n === 211 || n === 221 || n === 232) return 96;
    return 95;
  }
  if (n >= 300 && n < 400) {
    if (n === 300 || n === 301 || n === 310) return 51;
    if (n === 302 || n === 311 || n === 312 || n === 313 || n === 314) return 53;
    return 55;
  }
  if (n >= 500 && n < 600) {
    if (n === 500) return 61;
    if (n === 501) return 63;
    if (n === 511) return 66;
    if (n === 520) return 80;
    if (n === 521) return 81;
    if (n === 531) return 82;
    return 65;
  }
  if (n >= 600 && n < 700) {
    if (n === 600) return 71;
    if (n === 601) return 73;
    if (n === 602) return 75;
    if (n === 611 || n === 612 || n === 613 || n === 615 || n === 616) return 66;
    if (n === 620 || n === 621) return 85;
    if (n === 622) return 86;
    return 73;
  }
  if (n >= 700 && n < 800) return n === 771 || n === 781 ? 95 : 45;
  if (n === 800) return 0;
  if (n === 801) return 1;
  if (n === 802) return 2;
  return 3;
}

/* ------------------------------- Prévisions ------------------------------ */

function openMeteoForecast({ latitude, longitude, days }, fetchImpl) {
  const url =
    `${OPEN_METEO_FORECAST_URL}?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=${days}` +
    `&current=${OM_CURRENT_FIELDS}&hourly=${OM_HOURLY_FIELDS}&daily=${OM_DAILY_FIELDS}`;
  return fetchJson(fetchImpl, url).then((res) => {
    if (!res.ok || !res.data || !res.data.current) throw new Error('forecast_unavailable');
    return { ...res.data, provider: 'open-meteo', source: 'Open-Meteo' };
  });
}

function isoFromSpace(value) {
  return String(value || '').trim().replace(' ', 'T').slice(0, 16);
}

function parseAstroToIso(date, text) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(String(text || '').trim());
  if (!match || !date) return null;
  let hour = Number(match[1]);
  const minutes = match[2];
  const suffix = (match[3] || '').toUpperCase();
  if (suffix === 'AM' && hour === 12) hour = 0;
  else if (suffix === 'PM' && hour < 12) hour += 12;
  return `${date}T${String(hour).padStart(2, '0')}:${minutes}`;
}

function emptyHourly() {
  return {
    time: [], temperature_2m: [], apparent_temperature: [], precipitation_probability: [],
    precipitation: [], snowfall: [], weather_code: [], cloud_cover: [], wind_speed_10m: [],
    wind_gusts_10m: [], uv_index: [], visibility: [], relative_humidity_2m: [],
  };
}

function emptyDaily() {
  return {
    time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [],
    apparent_temperature_max: [], apparent_temperature_min: [], sunrise: [], sunset: [],
    uv_index_max: [], precipitation_sum: [], rain_sum: [], snowfall_sum: [],
    precipitation_hours: [], precipitation_probability_max: [], wind_speed_10m_max: [],
    wind_gusts_10m_max: [], wind_direction_10m_dominant: [],
  };
}

async function weatherapiForecast({ latitude, longitude, days }, key, fetchImpl) {
  const buildUrl = (count) =>
    `${WEATHERAPI_BASE}/forecast.json?key=${encodeURIComponent(key)}&q=${encodeURIComponent(`${latitude},${longitude}`)}` +
    `&days=${count}&lang=fr&aqi=no&alerts=no`;
  let res = await fetchJson(fetchImpl, buildUrl(Math.min(14, Math.max(1, days))));
  if ((!res.ok || !res.data || res.data.error) && days > 3) {
    res = await fetchJson(fetchImpl, buildUrl(3));
  }
  if (!res.ok || !res.data || Array.isArray(res.data) || res.data.error) {
    throw new Error('forecast_unavailable');
  }
  const data = res.data;
  const forecastDays = Array.isArray(data.forecast?.forecastday) ? data.forecast.forecastday : [];
  const cur = data.current || {};
  const current = {
    time: isoFromSpace(cur.last_updated),
    temperature_2m: numOrNull(cur.temp_c),
    apparent_temperature: numOrNull(cur.feelslike_c),
    relative_humidity_2m: numOrNull(cur.humidity),
    precipitation: numOrNull(cur.precip_mm),
    weather_code: weatherApiToWmo(cur.condition?.code, cur.condition?.text),
    cloud_cover: numOrNull(cur.cloud),
    pressure_msl: numOrNull(cur.pressure_mb),
    wind_speed_10m: numOrNull(cur.wind_kph),
    wind_direction_10m: numOrNull(cur.wind_deg),
    wind_gusts_10m: numOrNull(cur.gust_kph),
    visibility: cur.vis_km === undefined || cur.vis_km === null ? null : Math.round(Number(cur.vis_km) * 1000),
    uv_index: numOrNull(cur.uv),
    is_day: cur.is_day === undefined ? 1 : Number(cur.is_day) ? 1 : 0,
  };
  const hourly = emptyHourly();
  const daily = emptyDaily();
  for (const fd of forecastDays) {
    const hours = Array.isArray(fd.hour) ? fd.hour : [];
    for (const h of hours) {
      hourly.time.push(isoFromSpace(h.time));
      hourly.temperature_2m.push(numOrNull(h.temp_c));
      hourly.apparent_temperature.push(numOrNull(h.feelslike_c));
      hourly.precipitation_probability.push(numOrNull(h.chance_of_rain ?? h.chance_of_snow));
      hourly.precipitation.push(numOrNull(h.precip_mm));
      hourly.snowfall.push(numOrNull(h.snow_cm) ?? 0);
      hourly.weather_code.push(weatherApiToWmo(h.condition?.code, h.condition?.text));
      hourly.cloud_cover.push(numOrNull(h.cloud));
      hourly.wind_speed_10m.push(numOrNull(h.wind_kph));
      hourly.wind_gusts_10m.push(numOrNull(h.gust_kph));
      hourly.uv_index.push(numOrNull(h.uv));
      hourly.visibility.push(h.vis_km === undefined || h.vis_km === null ? null : Math.round(Number(h.vis_km) * 1000));
      hourly.relative_humidity_2m.push(numOrNull(h.humidity));
    }
    const day = fd.day || {};
    const feels = hours.map((h) => Number(h.feelslike_c)).filter(Number.isFinite);
    const chances = hours.map((h) => Number(h.chance_of_rain ?? h.chance_of_snow ?? 0)).filter(Number.isFinite);
    const gusts = hours.map((h) => Number(h.gust_kph)).filter(Number.isFinite);
    const precipHours = hours.filter((h) => Number(h.precip_mm) > 0.1).length;
    daily.time.push(String(fd.date || ''));
    daily.weather_code.push(weatherApiToWmo(day.condition?.code, day.condition?.text));
    daily.temperature_2m_max.push(numOrNull(day.maxtemp_c));
    daily.temperature_2m_min.push(numOrNull(day.mintemp_c));
    daily.apparent_temperature_max.push(feels.length ? Math.max(...feels) : numOrNull(day.maxtemp_c));
    daily.apparent_temperature_min.push(feels.length ? Math.min(...feels) : numOrNull(day.mintemp_c));
    daily.sunrise.push(parseAstroToIso(fd.date, fd.astro?.sunrise));
    daily.sunset.push(parseAstroToIso(fd.date, fd.astro?.sunset));
    daily.uv_index_max.push(numOrNull(day.uv));
    daily.precipitation_sum.push(numOrNull(day.totalprecip_mm) ?? 0);
    daily.rain_sum.push(numOrNull(day.totalprecip_mm) ?? 0);
    daily.snowfall_sum.push(numOrNull(day.totalsnow_cm) ?? 0);
    daily.precipitation_hours.push(precipHours);
    daily.precipitation_probability_max.push(
      chances.length ? Math.max(...chances) : numOrNull(day.daily_chance_of_rain),
    );
    daily.wind_speed_10m_max.push(numOrNull(day.maxwind_kph));
    daily.wind_gusts_10m_max.push(gusts.length ? Math.max(...gusts) : null);
    daily.wind_direction_10m_dominant.push(null);
  }
  return {
    timezone: data.location?.tz_id || 'auto',
    current,
    current_units: { temperature_2m: '°C', wind_speed_10m: 'km/h', precipitation: 'mm' },
    hourly,
    daily,
    provider: 'weatherapi',
    source: 'WeatherAPI.com',
  };
}

function owmLocalIso(unixSeconds, offsetSeconds) {
  const n = Number(unixSeconds);
  if (!Number.isFinite(n)) return '';
  return new Date((n + Number(offsetSeconds || 0)) * 1000).toISOString().slice(0, 16);
}

async function owmForecast({ latitude, longitude, days }, key, fetchImpl) {
  const coords = `lat=${latitude}&lon=${longitude}&appid=${encodeURIComponent(key)}&units=metric&lang=fr`;
  const [curRes, fcRes] = await Promise.all([
    fetchJson(fetchImpl, `${OWM_BASE}/data/2.5/weather?${coords}`),
    fetchJson(fetchImpl, `${OWM_BASE}/data/2.5/forecast?${coords}`),
  ]);
  if (!curRes.ok || !curRes.data || !fcRes.ok || !fcRes.data || !Array.isArray(fcRes.data.list)) {
    throw new Error('forecast_unavailable');
  }
  const cur = curRes.data;
  const fc = fcRes.data;
  const offset = Number(fc.city?.timezone ?? cur.timezone ?? 0) || 0;
  const list = fc.list || [];
  const currentIso = owmLocalIso(cur.dt, offset);
  const currentHour = Number(currentIso.slice(11, 13));
  const current = {
    time: currentIso,
    temperature_2m: numOrNull(cur.main?.temp),
    apparent_temperature: numOrNull(cur.main?.feels_like),
    relative_humidity_2m: numOrNull(cur.main?.humidity),
    precipitation: numOrNull(cur.rain?.['1h'] ?? cur.snow?.['1h']) ?? 0,
    weather_code: owmToWmo(cur.weather?.[0]?.id),
    cloud_cover: numOrNull(cur.clouds?.all),
    pressure_msl: numOrNull(cur.main?.pressure),
    wind_speed_10m: kmhFromMps(cur.wind?.speed),
    wind_direction_10m: numOrNull(cur.wind?.deg),
    wind_gusts_10m: kmhFromMps(cur.wind?.gust),
    visibility: numOrNull(cur.visibility),
    uv_index: null,
    is_day: currentHour >= 6 && currentHour < 20 ? 1 : 0,
  };
  const hourly = emptyHourly();
  const dayMap = new Map();
  for (const item of list) {
    const iso = owmLocalIso(item.dt, offset);
    const code = owmToWmo(item.weather?.[0]?.id);
    const rain = numOrNull(item.rain?.['3h']) ?? 0;
    const snow = numOrNull(item.snow?.['3h']) ?? 0;
    const temp = numOrNull(item.main?.temp);
    const feels = numOrNull(item.main?.feels_like);
    const pop = item.pop === null || item.pop === undefined ? null : Math.round(Number(item.pop) * 100);
    const wind = kmhFromMps(item.wind?.speed);
    const gust = kmhFromMps(item.wind?.gust);
    const visibility = numOrNull(item.visibility);
    const cloud = numOrNull(item.clouds?.all);
    const humidity = numOrNull(item.main?.humidity);
    hourly.time.push(iso);
    hourly.temperature_2m.push(temp);
    hourly.apparent_temperature.push(feels);
    hourly.precipitation_probability.push(pop);
    hourly.precipitation.push(rain + snow);
    hourly.snowfall.push(snow);
    hourly.weather_code.push(code);
    hourly.cloud_cover.push(cloud);
    hourly.wind_speed_10m.push(wind);
    hourly.wind_gusts_10m.push(gust);
    hourly.uv_index.push(null);
    hourly.visibility.push(visibility);
    hourly.relative_humidity_2m.push(humidity);

    const date = iso.slice(0, 10);
    if (!dayMap.has(date)) {
      dayMap.set(date, {
        date, entries: [], tempsMax: [], tempsMin: [], feels: [], prec: 0, rain: 0, snow: 0,
        precHours: 0, pops: [], winds: [], gusts: [],
      });
    }
    const d = dayMap.get(date);
    d.entries.push({ iso, code });
    const tMax = numOrNull(item.main?.temp_max);
    const tMin = numOrNull(item.main?.temp_min);
    if (temp !== null) { d.tempsMax.push(temp); d.tempsMin.push(temp); }
    if (tMax !== null) d.tempsMax.push(tMax);
    if (tMin !== null) d.tempsMin.push(tMin);
    if (feels !== null) d.feels.push(feels);
    d.prec += rain + snow;
    d.rain += rain;
    d.snow += snow;
    if (rain + snow > 0.1) d.precHours += 1;
    if (pop !== null) d.pops.push(pop);
    if (wind !== null) d.winds.push(wind);
    if (gust !== null) d.gusts.push(gust);
  }
  const wanted = Math.max(1, Math.min(14, days));
  const daily = emptyDaily();
  const dates = [...dayMap.keys()].slice(0, wanted);
  for (const date of dates) {
    const d = dayMap.get(date);
    const noon = d.entries.find((entry) => entry.iso.slice(11, 13) === '12') || d.entries[Math.floor(d.entries.length / 2)] || d.entries[0];
    daily.time.push(date);
    daily.weather_code.push(noon ? noon.code : 3);
    daily.temperature_2m_max.push(maxOf(d.tempsMax));
    daily.temperature_2m_min.push(minOf(d.tempsMin));
    daily.apparent_temperature_max.push(maxOf(d.feels));
    daily.apparent_temperature_min.push(minOf(d.feels));
    const sunrise = owmLocalIso(fc.city?.sunrise, offset);
    const sunset = owmLocalIso(fc.city?.sunset, offset);
    daily.sunrise.push(date === dates[0] ? sunrise : null);
    daily.sunset.push(date === dates[0] ? sunset : null);
    daily.uv_index_max.push(null);
    daily.precipitation_sum.push(Math.round(d.prec * 10) / 10);
    daily.rain_sum.push(Math.round(d.rain * 10) / 10);
    daily.snowfall_sum.push(Math.round(d.snow * 10) / 10);
    daily.precipitation_hours.push(d.precHours);
    daily.precipitation_probability_max.push(maxOf(d.pops));
    daily.wind_speed_10m_max.push(maxOf(d.winds));
    daily.wind_gusts_10m_max.push(maxOf(d.gusts));
    daily.wind_direction_10m_dominant.push(null);
  }
  if (daily.time.length && current.temperature_2m !== null) {
    if (daily.temperature_2m_max[0] !== null) {
      daily.temperature_2m_max[0] = Math.max(daily.temperature_2m_max[0], current.temperature_2m);
    }
    if (daily.temperature_2m_min[0] !== null) {
      daily.temperature_2m_min[0] = Math.min(daily.temperature_2m_min[0], current.temperature_2m);
    }
  }
  return {
    timezone: fc.city?.name || 'auto',
    current,
    current_units: { temperature_2m: '°C', wind_speed_10m: 'km/h', precipitation: 'mm' },
    hourly,
    daily,
    provider: 'openweathermap',
    source: 'OpenWeatherMap',
  };
}

/* --------------------- Air, UV et comparaison de modèles ----------------- */

async function openMeteoAir({ latitude, longitude }, fetchImpl) {
  const url = `${OPEN_METEO_AIR_URL}?latitude=${latitude}&longitude=${longitude}&current=${OM_AIR_FIELDS}&timezone=auto`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !res.data) throw new Error('air_unavailable');
  return { ...res.data, provider: 'open-meteo', source: 'Open-Meteo' };
}

async function openMeteoModels({ latitude, longitude }, fetchImpl) {
  const url =
    `${OPEN_METEO_FORECAST_URL}?latitude=${latitude}&longitude=${longitude}&timezone=auto` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&models=${OM_MODELS}&forecast_days=5`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !res.data) throw new Error('models_unavailable');
  return { ...res.data, provider: 'open-meteo', source: 'Open-Meteo' };
}

async function openMeteoUv({ latitude, longitude }, fetchImpl) {
  const url = `${OPEN_METEO_FORECAST_URL}?latitude=${latitude}&longitude=${longitude}&daily=uv_index_max&timezone=auto&forecast_days=1`;
  const res = await fetchJson(fetchImpl, url);
  if (!res.ok || !res.data) throw new Error('uv_unavailable');
  return { ...res.data, provider: 'open-meteo', source: 'Open-Meteo' };
}

/* ------------------------------- Requête --------------------------------- */

function parseCoordinates(url) {
  const latRaw = url.searchParams.get('latitude');
  const lonRaw = url.searchParams.get('longitude');
  if (latRaw === null || lonRaw === null || latRaw === '' || lonRaw === '') {
    return { error: 'Latitude et longitude manquantes.' };
  }
  const latitude = Number(String(latRaw).replace(',', '.'));
  const longitude = Number(String(lonRaw).replace(',', '.'));
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return { error: 'Latitude invalide (valeur attendue entre -90 et 90).' };
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { error: 'Longitude invalide (valeur attendue entre -180 et 180).' };
  }
  return {
    latitude: Math.round(latitude * 10000) / 10000,
    longitude: Math.round(longitude * 10000) / 10000,
  };
}

function parseDays(raw) {
  if (raw === null || raw === '') return { days: 7 };
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > 14) {
    return { error: 'Le nombre de jours doit être un entier compris entre 1 et 14.' };
  }
  return { days };
}

export async function handleWeather(request, env = {}, fetchImpl = fetch) {
  if (request.method !== 'GET') return jsonError(405, 'Méthode non autorisée.');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return jsonError(403, 'Requête refusée.');
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (ip && !allowRequest(ip)) {
    return jsonError(429, 'Trop de demandes météo. Réessayez dans une minute.', 'rate_limited');
  }

  const url = new URL(request.url);
  const type = url.searchParams.get('type') || 'forecast';
  const key = cleanKey(env);
  const fingerprint = envFingerprint(env, key);

  try {
    if (type === 'geocode') {
      const q = str(url.searchParams.get('q') || '').slice(0, 80);
      if (!q) return jsonError(400, 'Indiquez une ville.', 'invalid_query');
      const cacheKey = `geocode|${q.toLowerCase()}|${fingerprint}`;
      const payload = await cachedLoad(cacheKey, GEOCODE_TTL_MS, async () => {
        const result = await withProviderFallback(env, key, fetchImpl, {
          weatherapi: () => weatherapiGeocode(q, key, fetchImpl),
          openweathermap: () => owmGeocode(q, key, fetchImpl),
          openMeteo: () => openMeteoGeocode(q, fetchImpl),
        });
        if (!result) throw new Error('geocode_unavailable');
        return result;
      });
      return jsonResponse(payload);
    }

    if (type === 'forecast' || type === 'uv' || type === 'air' || type === 'models') {
      const coords = parseCoordinates(url);
      if (coords.error) return jsonError(400, coords.error, 'invalid_coordinates');
      const { latitude, longitude } = coords;

      if (type === 'forecast') {
        const parsedDays = parseDays(url.searchParams.get('days'));
        if (parsedDays.error) return jsonError(400, parsedDays.error, 'invalid_days');
        const full = await fullForecast({ latitude, longitude, env, key, fingerprint, fetchImpl });
        return jsonResponse(sliceForecast(full, parsedDays.days));
      }

      const runners = {
        air: () => openMeteoAir({ latitude, longitude }, fetchImpl),
        models: () => openMeteoModels({ latitude, longitude }, fetchImpl),
        uv: () => openMeteoUv({ latitude, longitude }, fetchImpl),
      };
      const ttl = type === 'air' ? AIR_TTL_MS : type === 'models' ? MODELS_TTL_MS : UV_TTL_MS;
      const payload = await cachedLoad(`${type}|${latitude}|${longitude}|${fingerprint}`, ttl, runners[type]);
      return jsonResponse(payload);
    }

    return jsonError(400, 'Type de demande météo inconnu.', 'invalid_type');
  } catch {
    return jsonError(
      502,
      'Les données météo sont momentanément indisponibles. Réessayez dans un instant.',
      'weather_unavailable',
    );
  }
}
