import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
import {
  handleWeather,
  resetWeatherCache,
  resolveProvider,
  collectWeatherData,
  weatherApiToWmo,
  owmToWmo,
} from '../ai/weather-proxy.js';
import { buildWeatherRequest } from '../ai/weather.js';
import {
  fetchForecast, fetchAirQuality, geocodePlace, resetWeatherClientCache,
} from '../src/lib/weather-client.js';

function makeSessionStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
  };
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const weatherRequest = (query, init = {}) =>
  new Request(`https://boussole.freebuff.site/api/weather?${query}`, init);

const SECRET = 'wapi-secret-key-123';
const WAPI_ENV = { CLE_API_METEO: SECRET };

const WAPI_FORECAST = {
  location: { name: 'Lyon', tz_id: 'Europe/Paris' },
  current: {
    last_updated: '2026-12-17 11:00', temp_c: 9.4, feelslike_c: 7.8, humidity: 72,
    precip_mm: 0.2, condition: { code: 1063, text: 'Patchy rain possible' }, cloud: 65,
    pressure_mb: 1012, wind_kph: 18, wind_deg: 210, gust_kph: 30, vis_km: 9, uv: 1.5, is_day: 1,
  },
  forecast: {
    forecastday: [
      {
        date: '2026-12-17',
        day: {
          maxtemp_c: 11, mintemp_c: 5, avgtemp_c: 8, maxwind_kph: 24, totalprecip_mm: 3.2,
          totalsnow_cm: 0, uv: 2, condition: { code: 1183, text: 'Light rain' }, daily_chance_of_rain: 80,
        },
        astro: { sunrise: '08:20 AM', sunset: '05:05 PM' },
        hour: [
          {
            time: '2026-12-17 00:00', temp_c: 6, feelslike_c: 4, chance_of_rain: 60, precip_mm: 0.5,
            condition: { code: 1183, text: 'Light rain' }, cloud: 80, wind_kph: 12, gust_kph: 20,
            uv: 0, vis_km: 10, humidity: 85,
          },
          {
            time: '2026-12-17 12:00', temp_c: 10, feelslike_c: 9, chance_of_rain: 80, precip_mm: 1.2,
            condition: { code: 1183, text: 'Light rain' }, cloud: 70, wind_kph: 20, gust_kph: 32,
            uv: 2, vis_km: 8, humidity: 70,
          },
        ],
      },
      {
        date: '2026-12-18',
        day: {
          maxtemp_c: 9, mintemp_c: 3, maxwind_kph: 18, totalprecip_mm: 0, totalsnow_cm: 0, uv: 1,
          condition: { code: 1000, text: 'Sunny' }, daily_chance_of_rain: 10,
        },
        astro: { sunrise: '08:21 AM', sunset: '05:06 PM' },
        hour: [
          {
            time: '2026-12-18 12:00', temp_c: 8, feelslike_c: 6, chance_of_rain: 10, precip_mm: 0,
            condition: { code: 1000, text: 'Sunny' }, cloud: 10, wind_kph: 15, gust_kph: 24,
            uv: 2, vis_km: 10, humidity: 60,
          },
        ],
      },
    ],
  },
};

test('relais météo : accès, validation et méthode', async () => {
  resetWeatherCache();
  const cross = await handleWeather(
    weatherRequest('type=geocode&q=Paris', { headers: { 'sec-fetch-site': 'cross-site' } }),
    {},
    async () => json({}),
  );
  assert.equal(cross.status, 403);

  const post = await handleWeather(weatherRequest('type=geocode&q=Paris', { method: 'POST' }), {}, async () => json({}));
  assert.equal(post.status, 405);

  const noQuery = await handleWeather(weatherRequest('type=geocode&q='), {}, async () => json({}));
  assert.equal(noQuery.status, 400);
  assert.equal((await noQuery.json()).code, 'invalid_query');

  const noCoords = await handleWeather(weatherRequest('type=forecast'), {}, async () => json({}));
  assert.equal(noCoords.status, 400);
  assert.equal((await noCoords.json()).code, 'invalid_coordinates');

  for (const query of [
    'type=forecast&latitude=95&longitude=2',
    'type=forecast&latitude=48&longitude=200',
    'type=forecast&latitude=abc&longitude=2',
  ]) {
    const res = await handleWeather(weatherRequest(query), {}, async () => json({}));
    assert.equal(res.status, 400, query);
    assert.equal((await res.json()).code, 'invalid_coordinates');
  }

  for (const days of ['0', '15', '2.5', 'abc']) {
    const res = await handleWeather(weatherRequest(`type=forecast&latitude=48&longitude=2&days=${days}`), {}, async () => json({}));
    assert.equal(res.status, 400, `days=${days}`);
    assert.equal((await res.json()).code, 'invalid_days');
  }

  const unknown = await handleWeather(weatherRequest('type=radar'), {}, async () => json({}));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).code, 'invalid_type');
});

test('relais météo : repli Open-Meteo sans clé (géocodage, prévisions, air, UV, modèles)', async () => {
  resetWeatherCache();
  const urls = [];
  const mockFetch = async (url) => {
    urls.push(String(url));
    const target = String(url);
    if (target.includes('geocoding-api.open-meteo.com')) {
      return json({
        results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France', admin1: 'Île-de-France' }],
      });
    }
    if (target.includes('air-quality-api.open-meteo.com')) {
      return json({ current: { european_aqi: 34, pm2_5: 9.2, pm10: 14, ozone: 55 } });
    }
    if (target.includes('models=ecmwf_ifs025')) {
      return json({ daily: { time: ['2026-12-17'], temperature_2m_max_ecmwf_ifs025: [11] } });
    }
    if (target.includes('daily=uv_index_max')) {
      return json({ daily: { time: ['2026-12-17'], uv_index_max: [2.4] } });
    }
    if (target.includes('api.open-meteo.com/v1/forecast')) {
      return json({
        timezone: 'Europe/Paris',
        current: { time: '2026-12-17T10:00', temperature_2m: 11.5, weather_code: 2 },
        hourly: { time: ['2026-12-17T10:00'], temperature_2m: [11.5] },
        daily: { time: ['2026-12-17'], weather_code: [2], temperature_2m_max: [13], temperature_2m_min: [5] },
      });
    }
    throw new Error(`URL inattendue : ${target}`);
  };

  const geo = await handleWeather(weatherRequest('type=geocode&q=Paris'), {}, mockFetch);
  assert.equal(geo.status, 200);
  const geoData = await geo.json();
  assert.equal(geoData.results[0].name, 'Paris');
  assert.equal(geoData.provider, 'open-meteo');

  const forecast = await handleWeather(weatherRequest('type=forecast&latitude=48.85&longitude=2.35&days=6'), {}, mockFetch);
  assert.equal(forecast.status, 200);
  const forecastData = await forecast.json();
  assert.equal(forecastData.provider, 'open-meteo');
  assert.equal(forecastData.source, 'Open-Meteo');
  assert.equal(forecastData.current.temperature_2m, 11.5);
  assert.ok(urls.some((url) => url.includes('forecast_days=14')));
  assert.ok(urls.some((url) => url.includes('hourly=temperature_2m')));

  const air = await handleWeather(weatherRequest('type=air&latitude=48.85&longitude=2.35'), {}, mockFetch);
  assert.equal(air.status, 200);
  assert.equal((await air.json()).current.european_aqi, 34);

  const uv = await handleWeather(weatherRequest('type=uv&latitude=48.85&longitude=2.35'), {}, mockFetch);
  assert.equal(uv.status, 200);
  assert.equal((await uv.json()).daily.uv_index_max[0], 2.4);

  const models = await handleWeather(weatherRequest('type=models&latitude=48.85&longitude=2.35'), {}, mockFetch);
  assert.equal(models.status, 200);
  assert.ok(urls.some((url) => url.includes('models=ecmwf_ifs025')));
  assert.ok(urls.every((url) => !url.includes('appid=') && !url.includes('key=')));
});

test('relais météo : détection WeatherAPI.com et normalisation au format Open-Meteo', async () => {
  resetWeatherCache();
  const urls = [];
  const mockFetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.startsWith('https://api.weatherapi.com/v1/search.json')) {
      if (target.includes('q=Paris')) {
        return json([{ name: 'Paris', lat: 48.85, lon: 2.35, country: 'France', region: 'Île-de-France' }]);
      }
      return json([{ name: 'Lyon', lat: 45.76, lon: 4.83, country: 'France', region: 'Auvergne-Rhône-Alpes' }]);
    }
    if (target.startsWith('https://api.weatherapi.com/v1/forecast.json')) {
      return json(WAPI_FORECAST);
    }
    throw new Error(`URL inattendue : ${target}`);
  };

  const forecast = await handleWeather(
    weatherRequest('type=forecast&latitude=45.76&longitude=4.83&days=7'),
    WAPI_ENV,
    mockFetch,
  );
  assert.equal(forecast.status, 200);
  const rawText = await forecast.text();
  assert.ok(!rawText.includes(SECRET), 'la clé ne doit jamais apparaître dans la réponse');
  const data = JSON.parse(rawText);
  assert.equal(data.provider, 'weatherapi');
  assert.equal(data.source, 'WeatherAPI.com');
  assert.equal(data.timezone, 'Europe/Paris');
  assert.equal(data.current.time, '2026-12-17T11:00');
  assert.equal(data.current.temperature_2m, 9.4);
  assert.equal(data.current.weather_code, 80);
  assert.equal(data.current.wind_speed_10m, 18);
  assert.equal(data.current.visibility, 9000);
  assert.equal(data.current.uv_index, 1.5);
  assert.equal(data.hourly.time.length, 3);
  assert.equal(data.hourly.time[0], '2026-12-17T00:00');
  assert.equal(data.hourly.precipitation_probability[1], 80);
  assert.equal(data.daily.time.length, 2);
  assert.equal(data.daily.temperature_2m_max[0], 11);
  assert.equal(data.daily.temperature_2m_min[0], 5);
  assert.equal(data.daily.apparent_temperature_max[0], 9);
  assert.equal(data.daily.sunrise[0], '2026-12-17T08:20');
  assert.equal(data.daily.sunset[0], '2026-12-17T17:05');
  assert.equal(data.daily.weather_code[0], 61);
  assert.equal(data.daily.weather_code[1], 0);
  assert.equal(data.daily.precipitation_sum[0], 3.2);
  assert.equal(data.daily.precipitation_hours[0], 2);
  assert.equal(data.daily.uv_index_max[0], 2);
  assert.equal(data.daily.wind_gusts_10m_max[0], 32);
  assert.equal(data.daily.wind_direction_10m_dominant[0], null);
  assert.ok(urls.some((url) => url.includes('/forecast.json') && url.includes('days=14')));

  const geo = await handleWeather(weatherRequest('type=geocode&q=Lyon'), WAPI_ENV, mockFetch);
  assert.equal(geo.status, 200);
  const geoText = await geo.text();
  assert.ok(!geoText.includes(SECRET));
  const geoData = JSON.parse(geoText);
  assert.equal(geoData.provider, 'weatherapi');
  assert.equal(geoData.results[0].name, 'Lyon');
  assert.equal(geoData.results[0].admin1, 'Auvergne-Rhône-Alpes');

  // La détection du fournisseur n’est faite qu’une fois par clé (isolat).
  const probes = urls.filter((url) => url.includes('search.json') && url.includes('q=Paris'));
  assert.equal(probes.length, 1);
});

test('relais météo : détection OpenWeatherMap et normalisation au format Open-Meteo', async () => {
  resetWeatherCache();
  const KEY = 'owm-secret-key-456';
  const env = { CLE_API_METEO: KEY };
  const offset = 3600;
  const localTs = (day, hour) => Date.UTC(2026, 11, day, hour, 0, 0) / 1000 - offset;
  const list = [9, 12, 15, 18, 21].map((hour, index) => ({
    dt: localTs(17, hour),
    main: { temp: 8 + index, feels_like: 7 + index, temp_min: 7 + index, temp_max: 9 + index, pressure: 1014, humidity: 72 },
    weather: [{ id: 800, description: 'ciel dégagé' }],
    clouds: { all: 40 },
    wind: { speed: 4, deg: 190, gust: 7 },
    visibility: 10000,
    pop: 0.3,
    rain: { '3h': 1.2 },
  })).concat([0, 3, 6, 9, 12].map((hour, index) => ({
    dt: localTs(18, hour),
    main: { temp: 5 + index, feels_like: 4 + index, temp_min: 4 + index, temp_max: 6 + index, pressure: 1016, humidity: 65 },
    weather: [{ id: 500, description: 'pluie légère' }],
    clouds: { all: 70 },
    wind: { speed: 3, deg: 180, gust: 5 },
    visibility: 9000,
    pop: 0.6,
    rain: { '3h': 0.5 },
  })));

  const urls = [];
  const mockFetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.includes('api.weatherapi.com')) return json({ error: { code: 2006, message: 'Invalid key' } }, 401);
    if (target.includes('api.openweathermap.org/geo/1.0/direct')) {
      return json([{ name: 'Lyon', local_names: { fr: 'Lyon' }, lat: 45.76, lon: 4.83, country: 'FR', state: 'Auvergne-Rhône-Alpes' }]);
    }
    if (target.includes('api.openweathermap.org/data/2.5/weather')) {
      return json({
        dt: localTs(17, 10), timezone: offset, name: 'Lyon',
        main: { temp: 9, feels_like: 7.5, humidity: 70, pressure: 1015, temp_min: 8, temp_max: 10 },
        weather: [{ id: 500, description: 'pluie légère' }],
        wind: { speed: 5, deg: 200, gust: 8 },
        clouds: { all: 60 }, visibility: 10000, rain: { '1h': 0.4 },
      });
    }
    if (target.includes('api.openweathermap.org/data/2.5/forecast')) {
      return json({
        city: { name: 'Lyon', timezone: offset, sunrise: localTs(17, 8), sunset: localTs(17, 17) },
        list,
      });
    }
    throw new Error(`URL inattendue : ${target}`);
  };

  const geo = await handleWeather(weatherRequest('type=geocode&q=Lyon'), env, mockFetch);
  assert.equal(geo.status, 200);
  const geoText = await geo.text();
  assert.ok(!geoText.includes(KEY));
  const geoData = JSON.parse(geoText);
  assert.equal(geoData.provider, 'openweathermap');
  assert.equal(geoData.results[0].name, 'Lyon');
  assert.equal(geoData.results[0].admin1, 'Auvergne-Rhône-Alpes');

  const forecast = await handleWeather(
    weatherRequest('type=forecast&latitude=45.76&longitude=4.83&days=3'),
    env,
    mockFetch,
  );
  assert.equal(forecast.status, 200);
  const text = await forecast.text();
  assert.ok(!text.includes(KEY), 'la clé OpenWeatherMap ne doit pas fuiter');
  const data = JSON.parse(text);
  assert.equal(data.provider, 'openweathermap');
  assert.equal(data.source, 'OpenWeatherMap');
  assert.equal(data.current.time, '2026-12-17T10:00');
  assert.equal(data.current.temperature_2m, 9);
  assert.equal(data.current.feels_like, undefined);
  assert.equal(data.current.apparent_temperature, 7.5);
  assert.equal(data.current.wind_speed_10m, 18);
  assert.equal(data.current.wind_gusts_10m, 28.8);
  assert.equal(data.current.weather_code, 61);
  assert.equal(data.current.precipitation, 0.4);
  assert.equal(data.current.is_day, 1);
  assert.equal(data.hourly.time.length, 10);
  assert.equal(data.hourly.time[0], '2026-12-17T09:00');
  assert.equal(data.hourly.temperature_2m[0], 8);
  assert.equal(data.hourly.precipitation_probability[0], 30);
  assert.equal(data.hourly.wind_speed_10m[0], 14.4);
  assert.equal(data.hourly.visibility[0], 10000);
  assert.deepEqual(data.daily.time, ['2026-12-17', '2026-12-18']);
  assert.equal(data.daily.weather_code[0], 0);
  assert.equal(data.daily.weather_code[1], 61);
  assert.equal(data.daily.temperature_2m_max[0], 13);
  assert.equal(data.daily.temperature_2m_min[0], 7);
  assert.equal(data.daily.apparent_temperature_max[0], 11);
  assert.equal(data.daily.precipitation_sum[0], 6);
  assert.equal(data.daily.precipitation_hours[0], 5);
  assert.equal(data.daily.precipitation_probability_max[0], 30);
  assert.equal(data.daily.wind_speed_10m_max[0], 14.4);
  assert.equal(data.daily.wind_gusts_10m_max[0], 25.2);
  assert.equal(data.daily.sunrise[0], '2026-12-17T08:00');
  assert.equal(data.daily.sunrise[1], null);
  assert.ok(urls.some((url) => url.includes('geo/1.0/direct') && url.includes('q=Paris')), 'sonde OWM');
});

test('relais météo : clé refusée partout → repli Open-Meteo sans fuite', async () => {
  resetWeatherCache();
  const KEY = 'cle-refusee-789';
  const urls = [];
  const mockFetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.includes('api.weatherapi.com') || target.includes('api.openweathermap.org')) {
      return json({ error: 'clé invalide' }, 401);
    }
    if (target.includes('geocoding-api.open-meteo.com')) {
      return json({ results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France' }] });
    }
    throw new Error(`URL inattendue : ${target}`);
  };
  const res = await handleWeather(weatherRequest('type=geocode&q=Paris'), { CLE_API_METEO: KEY }, mockFetch);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes(KEY));
  const data = JSON.parse(text);
  assert.equal(data.provider, 'open-meteo');
  assert.ok(urls.some((url) => url.includes('api.weatherapi.com/v1/search.json')));
  assert.ok(urls.some((url) => url.includes('api.openweathermap.org/geo/1.0/direct')));
  assert.ok(urls.some((url) => url.includes('geocoding-api.open-meteo.com')));
});

test('relais météo : fournisseur forcé, cache partagé et codes météo', async () => {
  resetWeatherCache();
  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    const target = String(url);
    assert.ok(!target.includes('weatherapi.com') && !target.includes('openweathermap.org'));
    if (target.includes('geocoding-api.open-meteo.com')) {
      return json({ results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35 }] });
    }
    return json({ current: { temperature_2m: 10 }, hourly: {}, daily: {} });
  };
  const forcedEnv = { CLE_API_METEO: 'cle-ignoree', METEO_PROVIDER: 'open-meteo' };
  assert.equal(await resolveProvider(forcedEnv, mockFetch), 'open-meteo');
  assert.equal(calls, 0, 'aucune sonde quand le fournisseur est forcé');

  const first = await handleWeather(weatherRequest('type=forecast&latitude=48.85&longitude=2.35&days=7'), forcedEnv, mockFetch);
  const second = await handleWeather(weatherRequest('type=forecast&latitude=48.85&longitude=2.35&days=7'), forcedEnv, mockFetch);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(calls, 1, 'la deuxième requête identique vient du cache');
  const data = await (await handleWeather(weatherRequest('type=forecast&latitude=48.85&longitude=2.35&days=7'), forcedEnv, mockFetch)).json();
  assert.equal(data.provider, 'open-meteo');

  resetWeatherCache();
  await handleWeather(weatherRequest('type=forecast&latitude=48.85&longitude=2.35&days=7'), forcedEnv, mockFetch);
  assert.equal(calls, 2, 'le cache est vidé par resetWeatherCache');

  assert.equal(weatherApiToWmo(1000), 0);
  assert.equal(weatherApiToWmo(1063), 80);
  assert.equal(weatherApiToWmo(1213), 71);
  assert.equal(weatherApiToWmo(1276), 95);
  assert.equal(weatherApiToWmo(9999, 'Heavy snow'), 71);
  assert.equal(owmToWmo(202), 99);
  assert.equal(owmToWmo(500), 61);
  assert.equal(owmToWmo(600), 71);
  assert.equal(owmToWmo(800), 0);
  assert.equal(owmToWmo(804), 3);
});

test('météo : la tâche IA partage CLE_API_METEO et gère le repli à 3 jours', async () => {
  resetWeatherCache();
  const urls = [];
  const wapiMock = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.startsWith('https://api.weatherapi.com/v1/search.json')) {
      return json([{ name: 'Paris', lat: 48.85, lon: 2.35, country: 'France', region: 'Île-de-France' }]);
    }
    if (target.startsWith('https://api.weatherapi.com/v1/forecast.json')) {
      if (target.includes('days=14')) return json({ error: { code: 1002, message: 'limite du forfait' } }, 400);
      return json(WAPI_FORECAST);
    }
    if (target.includes('air-quality-api.open-meteo.com')) return json({ current: { european_aqi: 28 } });
    if (target.includes('models=ecmwf_ifs025')) {
      return json({ daily: { time: ['2026-12-17', '2026-12-18'], temperature_2m_max_ecmwf_ifs025: [12, 11], temperature_2m_min_ecmwf_ifs025: [5, 4], precipitation_sum_ecmwf_ifs025: [0, 2.5] } });
    }
    throw new Error(`URL inattendue : ${target}`);
  };

  const collected = await collectWeatherData({ latitude: 48.85, longitude: 2.35, days: 7, env: WAPI_ENV, fetchImpl: wapiMock });
  assert.equal(collected.forecast.provider, 'weatherapi');
  assert.ok(collected.forecast.daily.time.length < 7);
  assert.ok(urls.some((url) => url.includes('forecast.json') && url.includes('days=14')));
  assert.ok(urls.some((url) => url.includes('forecast.json') && url.includes('days=3')), 'repli à 3 jours avec une clé gratuite');

  const req = await buildWeatherRequest({ lat: 48.85, lon: 2.35, place: 'Paris', mode: 'summary' }, wapiMock, WAPI_ENV);
  assert.ok(!req.error, JSON.stringify(req.error));
  assert.equal(req.meta.provider, 'weatherapi');
  assert.equal(req.meta.forecastDays, 2);
  assert.equal(req.meta.sources[0].url, 'https://www.weatherapi.com/');
  assert.ok(req.meta.sources.some((source) => source.url === 'https://open-meteo.com/'));
  assert.ok(req.system.includes('WeatherAPI.com'));
  const promptText = req.contents[0].parts[0].text;
  assert.ok(promptText.includes('WeatherAPI.com'));
  assert.ok(promptText.includes('nombre_jours_previsions'));
  assert.ok(!JSON.stringify(req).includes(SECRET), 'la clé API ne doit pas fuiter dans la requête IA');

  resetWeatherCache();
  const omMock = async (url) => {
    const target = String(url);
    if (target.includes('air-quality-api.open-meteo.com')) return json({ current: { european_aqi: 20 } });
    if (target.includes('models=ecmwf_ifs025')) return json({ daily: { time: ['2026-12-17'] } });
    if (target.includes('api.open-meteo.com/v1/forecast')) {
      return json({
        timezone: 'Europe/Paris',
        current: { time: '2026-12-17T10:00', temperature_2m: 11 },
        current_units: {},
        hourly: { time: [] },
        daily: { time: ['2026-12-17'], weather_code: [2], temperature_2m_max: [13], temperature_2m_min: [5] },
      });
    }
    throw new Error(`URL inattendue : ${target}`);
  };
  const withoutKey = await buildWeatherRequest({ lat: 48.85, lon: 2.35, place: 'Paris' }, omMock, {});
  assert.ok(!withoutKey.error, JSON.stringify(withoutKey.error));
  assert.equal(withoutKey.meta.provider, 'open-meteo');
  assert.equal(withoutKey.meta.sources[0].url, 'https://open-meteo.com/');
  resetWeatherCache();
});

test('relais météo : limitation de débit par IP et route du Worker', async () => {
  resetWeatherCache();
  for (let i = 0; i < 60; i += 1) {
    const res = await handleWeather(
      weatherRequest('type=radar', { headers: { 'cf-connecting-ip': '203.0.113.10' } }),
      {},
      async () => json({}),
    );
    assert.equal(res.status, 400);
  }
  const limited = await handleWeather(
    weatherRequest('type=radar', { headers: { 'cf-connecting-ip': '203.0.113.10' } }),
    {},
    async () => json({}),
  );
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, 'rate_limited');
  resetWeatherCache();

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    json({ results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France' }] });
  try {
    const res = await worker.fetch(weatherRequest('type=geocode&q=Paris'), {
      ASSETS: { fetch: () => new Response('asset') },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.results[0].name, 'Paris');
  } finally {
    globalThis.fetch = realFetch;
    resetWeatherCache();
  }
});

test('relais météo : une seule copie 14 jours en cache, tronquée selon les jours demandés', async () => {
  resetWeatherCache();
  let forecastCalls = 0;
  const dates = Array.from({ length: 14 }, (_, i) => `2026-12-${String(17 + i).padStart(2, '0')}`);
  const hours = dates.flatMap((date) => [`${date}T00:00`, `${date}T12:00`]);
  const mockFetch = async (url) => {
    const target = String(url);
    if (target.includes('air-quality-api.open-meteo.com')) return json({ current: { european_aqi: 22 } });
    if (target.includes('models=ecmwf_ifs025')) return json({ daily: { time: [dates[0]] } });
    if (target.includes('api.open-meteo.com/v1/forecast')) {
      forecastCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return json({
        timezone: 'Europe/Paris',
        current: { time: '2026-12-17T10:00', temperature_2m: 10 },
        hourly: { time: hours, temperature_2m: hours.map(() => 10) },
        daily: {
          time: dates,
          weather_code: dates.map(() => 2),
          temperature_2m_max: dates.map(() => 12),
          temperature_2m_min: dates.map(() => 4),
        },
      });
    }
    throw new Error(`URL inattendue : ${target}`);
  };
  const env = { METEO_PROVIDER: 'open-meteo' };
  const query = (days) => handleWeather(weatherRequest(`type=forecast&latitude=48.85&longitude=2.35&days=${days}`), env, mockFetch);

  // Deux demandes simultanées de durées différentes : un seul appel fournisseur (14 jours).
  const [three, seven] = await Promise.all([query(3).then((r) => r.json()), query(7).then((r) => r.json())]);
  assert.equal(forecastCalls, 1, 'une seule copie 14 jours est récupérée');
  assert.equal(three.daily.time.length, 3);
  assert.equal(three.hourly.time.length, 6);
  assert.equal(seven.daily.time.length, 7);
  assert.equal(seven.hourly.time.length, 14);
  assert.deepEqual(three.daily.time, dates.slice(0, 3));

  const fourteen = await query(14).then((r) => r.json());
  assert.equal(forecastCalls, 1, 'la copie 14 jours vient du cache');
  assert.equal(fourteen.daily.time.length, 14);
  assert.equal(fourteen.hourly.time.length, 28);

  // La tâche IA météo partage le même cache de prévisions.
  const collected = await collectWeatherData({ latitude: 48.85, longitude: 2.35, days: 2, env, fetchImpl: mockFetch });
  assert.equal(forecastCalls, 1, 'collectWeatherData réutilise les prévisions en cache');
  assert.equal(collected.forecast.daily.time.length, 2);
  assert.equal(collected.air.current.european_aqi, 22);
  assert.ok(Array.isArray(collected.models.daily.time));
  const collectedAgain = await collectWeatherData({ latitude: 48.85, longitude: 2.35, days: 5, env, fetchImpl: mockFetch });
  assert.equal(collectedAgain.forecast.daily.time.length, 5);
  assert.equal(forecastCalls, 1);
  resetWeatherCache();
});

test('client météo : cache local et déduplication des requêtes', async () => {
  resetWeatherClientCache();
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.sessionStorage;
  const originalFetch = globalThis.fetch;
  globalThis.window = { location: { origin: 'https://boussole.freebuff.site' } };
  globalThis.sessionStorage = makeSessionStorage();
  const calls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    calls.push(target);
    await new Promise((resolve) => setTimeout(resolve, 8));
    if (target.includes('type=geocode')) {
      return json({ results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France' }], provider: 'open-meteo' });
    }
    return json({
      current: { temperature_2m: 11, time: '2026-12-17T10:00' },
      hourly: { time: [] },
      daily: { time: [] },
      provider: 'open-meteo',
      source: 'Open-Meteo',
    });
  };
  try {
    const [a, b] = await Promise.all([
      fetchForecast({ latitude: 48.85, longitude: 2.35, days: 7 }),
      fetchForecast({ latitude: 48.85, longitude: 2.35, days: 7 }),
    ]);
    assert.equal(calls.length, 1, 'deux demandes simultanées identiques → un seul appel');
    assert.equal(typeof a._cacheAt, 'number');
    assert.equal(b._cacheAt, a._cacheAt);
    assert.equal(a.current.temperature_2m, 11);
    const c = await fetchForecast({ latitude: 48.85, longitude: 2.35, days: 7 });
    assert.equal(calls.length, 1, 'la troisième demande vient du cache de session');
    assert.equal(c._cacheAt, a._cacheAt);

    await fetchAirQuality({ latitude: 48.85, longitude: 2.35 });
    await fetchAirQuality({ latitude: 48.85, longitude: 2.35 });
    assert.equal(calls.length, 2, 'la qualité de l’air est mise en cache');

    const first = await geocodePlace('Paris');
    await geocodePlace('paris');
    assert.equal(calls.length, 3, 'le géocodage est mis en cache sans tenir compte de la casse');
    assert.deepEqual(first, {
      name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France', admin1: '', provider: 'open-meteo',
    });

    resetWeatherClientCache();
    await fetchForecast({ latitude: 48.85, longitude: 2.35, days: 7 });
    assert.equal(calls.length, 4, 'resetWeatherClientCache vide le cache local');
  } finally {
    resetWeatherClientCache();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = originalStorage;
  }
});
