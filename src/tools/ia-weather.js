import { icon, escapeHtml, showToast } from '../lib/ui.js';
import { callAI } from '../lib/ai.js';
import {
  AI_CATEGORY, createStatusBanner, createResultView, statusBannerHTML, recordAIUse,
} from '../lib/ai-ui.js';
import {
  geocodePlace, fetchForecast, fetchAirQuality, fetchModels, weatherSourceLabel,
} from '../lib/weather-client.js';

const PLACE_KEY = 'boussole:weather-place:v1';
const DEFAULT_PLACE = { name: 'Paris, France', latitude: 48.8566, longitude: 2.3522 };

const AI_MODES = [
  { value: 'summary', label: 'Résumé météo quotidien' },
  { value: 'simple', label: 'Expliquer la météo simplement' },
  { value: 'best-time', label: 'Meilleurs moments pour sortir' },
  { value: 'clothing', label: 'Vêtements à porter' },
  { value: 'sport', label: 'Sport en extérieur' },
  { value: 'garden', label: 'Jardinage' },
  { value: 'travel', label: 'Voyager ou se déplacer' },
  { value: 'compare', label: 'Comparer les modèles météo' },
  { value: 'uncertainty', label: 'Comprendre les incertitudes' },
  { value: 'question', label: 'Poser une question sur la météo' },
];

const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

async function geocode(city) {
  const hit = await geocodePlace(city);
  if (!hit) return null;
  const parts = [hit.name, hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : '', hit.country].filter(Boolean);
  return {
    name: parts.join(', '),
    latitude: Number(hit.latitude),
    longitude: Number(hit.longitude),
  };
}

async function loadWeather(place) {
  const [forecast, air, models] = await Promise.allSettled([
    fetchForecast({ latitude: place.latitude, longitude: place.longitude, days: 14 }),
    fetchAirQuality({ latitude: place.latitude, longitude: place.longitude }),
    fetchModels({ latitude: place.latitude, longitude: place.longitude }),
  ]);
  if (forecast.status !== 'fulfilled' || !forecast.value?.current) {
    throw new Error('Les données météo réelles sont momentanément indisponibles. Réessayez dans un instant.');
  }
  // Heure de récupération réelle des données (et non de lecture du cache).
  const stamp = forecast.value?._cacheAt
    || (air.status === 'fulfilled' ? air.value?._cacheAt : 0)
    || (models.status === 'fulfilled' ? models.value?._cacheAt : 0)
    || Date.now();
  return {
    forecast: forecast.value,
    air: air.status === 'fulfilled' ? air.value : null,
    models: models.status === 'fulfilled' ? models.value : null,
    fetchedAt: new Date(stamp).toISOString(),
    sourceLabel: weatherSourceLabel(forecast.value),
  };
}

function weatherInfo(code, isDay = 1) {
  const map = {
    0: ['Ciel dégagé', isDay ? 'Sun' : 'Moon'],
    1: ['Principalement dégagé', isDay ? 'Sun' : 'Moon'],
    2: ['Partiellement nuageux', 'CloudSun'],
    3: ['Couvert', 'Cloud'],
    45: ['Brouillard', 'CloudFog'],
    48: ['Brouillard givrant', 'CloudFog'],
    51: ['Bruine légère', 'CloudDrizzle'],
    53: ['Bruine', 'CloudDrizzle'],
    55: ['Bruine dense', 'CloudDrizzle'],
    56: ['Bruine verglaçante', 'CloudDrizzle'],
    57: ['Bruine verglaçante dense', 'CloudDrizzle'],
    61: ['Pluie légère', 'CloudRain'],
    63: ['Pluie modérée', 'CloudRain'],
    65: ['Pluie forte', 'CloudRain'],
    66: ['Pluie verglaçante', 'CloudRain'],
    67: ['Pluie verglaçante forte', 'CloudRain'],
    71: ['Neige légère', 'CloudSnow'],
    73: ['Neige modérée', 'CloudSnow'],
    75: ['Neige forte', 'CloudSnow'],
    77: ['Grains de neige', 'CloudSnow'],
    80: ['Averses légères', 'CloudRain'],
    81: ['Averses', 'CloudRain'],
    82: ['Averses violentes', 'CloudRain'],
    85: ['Averses de neige', 'CloudSnow'],
    86: ['Averses de neige fortes', 'CloudSnow'],
    95: ['Orage', 'CloudLightning'],
    96: ['Orage avec grêle', 'CloudLightning'],
    99: ['Orage avec forte grêle', 'CloudLightning'],
  };
  return map[code] || ['Météo inconnue', 'Cloud'];
}

const windLabel = (deg) => (Number.isFinite(Number(deg)) ? `${DIRECTIONS[Math.round(Number(deg) / 45) % 8]} (${Math.round(Number(deg))}°)` : '—');
const uvLevel = (uv) => {
  const value = Number(uv);
  if (!Number.isFinite(value)) return '';
  if (value >= 11) return 'extrême';
  if (value >= 8) return 'très élevé';
  if (value >= 6) return 'élevé';
  if (value >= 3) return 'modéré';
  return 'faible';
};
const aqiLevel = (aqi) => {
  const value = Number(aqi);
  if (!Number.isFinite(value)) return '';
  if (value <= 20) return 'bon';
  if (value <= 40) return 'correct';
  if (value <= 60) return 'moyen';
  if (value <= 80) return 'mauvais';
  if (value <= 100) return 'très mauvais';
  return 'extrêmement mauvais';
};

const round1 = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10) / 10;
};
const fmtNum = (value, unit = '') => {
  const n = round1(value);
  if (n === null) return '—';
  return `${String(n).replace('.', ',')}${unit ? ` ${unit}` : ''}`;
};
const timeHM = (iso) => (/T(\d{2}:\d{2})/.exec(String(iso || '')) || [])[1] || '';
const dayLabel = (dateStr) => {
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return String(dateStr || '');
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const tomorrow = new Date(today.getTime() + 86400000);
  const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  if (dateStr === todayStr) return 'Aujourd’hui';
  if (dateStr === tomorrowStr) return 'Demain';
  return date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
};
const shortDate = (dateStr) => {
  const date = new Date(`${dateStr}T12:00:00`);
  return Number.isNaN(date.getTime()) ? dateStr : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};
const formatWhen = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const MODELS = [
  ['ecmwf_ifs025', 'ECMWF'],
  ['gfs_seamless', 'GFS'],
  ['icon_seamless', 'ICON'],
  ['meteofrance_seamless', 'Météo-France'],
  ['ukmo_seamless', 'UKMO'],
];

const weatherTool = {
  id: 'meteo-ia',
  title: 'Météo intelligente',
  category: AI_CATEGORY,
  family: 'meteo',
  families: ['meteo'],
  icon: 'CloudSun',
  accent: 'blue',
  description: 'Météo réelle complète (actuelle, horaire, 7 à 14 jours, air, UV, soleil, carte, 5 modèles) et réponses IA appuyées sur les données météo réelles.',
  keywords: ['météo', 'meteo', 'prévisions', 'pluie', 'température', 'vent', 'qualité de l’air', 'uv', 'canicule', 'gel', 'orage', 'neige', 'carte météo', 'sortir', 'vêtements', 'sport', 'jardinage'],

  render() {
    return `
      <div class="weather" data-weather>
        <div class="weather-search">
          <div class="field weather-search__field">
            <label class="sr-only" for="weather-city">Ville ou lieu</label>
            <input class="input" id="weather-city" data-w="city" type="search" placeholder="Rechercher une ville (ex. : Lyon, Montréal, Dakar)" autocomplete="off" spellcheck="false" />
          </div>
          <button type="button" class="btn btn--ink" data-w="search">${icon('Search')}<span>Rechercher</span></button>
          <button type="button" class="btn btn--ghost" data-w="geo">${icon('MapPin')}<span>Ma position</span></button>
        </div>
        <div class="weather-status" data-w="status" role="status" hidden></div>

        <div class="weather-empty" data-w="empty">
          ${icon('CloudSun')}
          <p><strong>Choisissez un lieu pour afficher la météo réelle.</strong></p>
          <p>Prévisions heure par heure, 7 à 14 jours, qualité de l’air, UV, carte interactive, comparaison de 5 modèles et conseils IA.</p>
        </div>

        <div class="weather-content" data-w="content" hidden>
          <section class="weather-now">
            <div class="weather-now__head">
              <div>
                <p class="weather-place" data-w="place">—</p>
                <p class="weather-updated" data-w="updated">—</p>
              </div>
              <span class="weather-now__icon" data-w="now-icon" aria-hidden="true"></span>
            </div>
            <div class="weather-now__main">
              <div class="weather-temp"><span data-w="temp">—</span><small>°C</small></div>
              <div class="weather-now__desc">
                <p class="weather-label" data-w="label">—</p>
                <p class="weather-feels">Ressenti <strong data-w="feels">—</strong> · Aujourd’hui <strong data-w="minmax">—</strong></p>
              </div>
            </div>
            <div class="weather-metrics" data-w="metrics"></div>
            <div class="weather-risks" data-w="risks"></div>
          </section>

          <div class="weather-grid">
            <section class="weather-card weather-card--wide">
              <h3>Prochaines 24 heures</h3>
              <div class="weather-hours" data-w="hours"></div>
            </section>

            <section class="weather-card">
              <div class="weather-card__head">
                <h3>Prévisions</h3>
                <div class="weather-days-tabs" data-w="days-tabs" role="group" aria-label="Nombre de jours de prévision">
                  <button type="button" data-days="7" class="is-active" aria-pressed="true">7 jours</button>
                  <button type="button" data-days="10" aria-pressed="false">10 jours</button>
                  <button type="button" data-days="14" aria-pressed="false">14 jours</button>
                </div>
              </div>
              <div class="weather-days" data-w="days"></div>
              <p class="hint">Prévisions sur 14 jours maximum selon le fournisseur météo et le lieu. Les valeurs peuvent évoluer.</p>
            </section>

            <section class="weather-card">
              <h3>Carte météo interactive</h3>
              <div class="weather-map" data-w="map"></div>
              <p class="hint">Carte OpenStreetMap centrée sur le lieu. <a data-w="map-link" href="#" target="_blank" rel="noopener noreferrer">Ouvrir en grand</a></p>
            </section>

            <section class="weather-card weather-card--wide">
              <div class="weather-card__head">
                <h3>Comparaison de 5 modèles météo</h3>
                <span class="weather-badge">Open-Meteo</span>
              </div>
              <div class="weather-models" data-w="models"></div>
              <p class="hint">Température maximale / minimale et pluie prévues par chaque modèle. L’écart indique la dispersion des modèles : plus il est petit, plus la prévision est robuste.</p>
            </section>

            <section class="weather-card weather-card--wide weather-ai">
              <h3>${icon('Sparkles')} Analyse et conseils par l’IA</h3>
              ${statusBannerHTML()}
              <div class="control-grid">
                <div class="field">
                  <label for="weather-ai-mode">Demande</label>
                  <div class="select-wrap">
                    <select class="select" id="weather-ai-mode" data-w="ai-mode">
                      ${AI_MODES.map((mode) => `<option value="${mode.value}">${escapeHtml(mode.label)}</option>`).join('')}
                    </select>${icon('ChevronDown')}
                  </div>
                </div>
                <div class="field" data-w="question-wrap" hidden>
                  <label for="weather-question">Votre question</label>
                  <input class="input" id="weather-question" data-w="question" type="text" placeholder="Ex. : puis-je courir à 18 h ? faut-il un parapluie demain ?" />
                </div>
              </div>
              <button type="button" class="btn btn--ink" data-w="ai-run" disabled>${icon('Sparkles')}<span>Demander à l’IA</span></button>
              <p class="ai-progress" data-w="ai-progress" hidden role="status"><span class="ai-spinner" aria-hidden="true"></span><span>Analyse des données météo réelles…</span></p>
              <aside class="result-card ai-result-card weather-ai__result" aria-live="polite">
                <div class="result-head">
                  <span class="result-label">Réponse de l’IA</span>
                  <button type="button" class="result-copy" data-ai-copy="meteo-ia-ai" aria-label="Copier la réponse" title="Copier la réponse" disabled>${icon('Copy')}</button>
                </div>
                <div class="ai-result" data-ai-result="meteo-ia-ai"><p class="ai-placeholder">Le résumé et les conseils de l’IA s’appuient sur les données météo réelles du lieu affiché. L’IA n’est appelée que lorsque vous cliquez sur le bouton ; la source et l’heure de récupération des données seront indiquées.</p></div>
              </aside>
            </section>
          </div>
        </div>

        <div class="note">${icon('Info')}<p>Sources : service météo de Boussole (API météo configurée ou <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>) pour les prévisions, Open-Meteo pour la qualité de l’air et la comparaison de modèles, et <a href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> pour la carte. Les risques de gel, neige, orage et canicule sont estimés à partir des données : ce ne sont pas des alertes officielles. Les prévisions, l’air et les modèles sont mis en cache 10 à 30 minutes et le géocodage 12 heures pour éviter les appels répétés ; l’IA n’est appelée que sur votre clic.</p></div>
      </div>`;
  },

  init(root) {
    const q = (name) => root.querySelector(`[data-w="${name}"]`);
    const cityInput = q('city');
    const statusEl = q('status');
    const emptyEl = q('empty');
    const contentEl = q('content');
    const aiBtn = q('ai-run');
    const aiProgress = q('ai-progress');
    const aiModeEl = q('ai-mode');
    const questionWrap = q('question-wrap');
    const questionEl = q('question');
    const aiView = createResultView(root, 'meteo-ia-ai');
    const banner = createStatusBanner(root, ['text']);

    const state = { place: null, data: null, days: 7, aiBusy: false, weatherBusy: false };

    const setStatus = (message, isError = false) => {
      if (!message) {
        statusEl.hidden = true;
        statusEl.textContent = '';
        return;
      }
      statusEl.hidden = false;
      statusEl.classList.toggle('is-error', isError);
      statusEl.innerHTML = `${isError ? icon('CircleAlert') : '<span class="ai-spinner" aria-hidden="true"></span>'}<span>${escapeHtml(message)}</span>`;
    };

    const syncAiButton = () => {
      aiBtn.disabled = state.aiBusy || !state.place || Boolean(banner.blocked);
      aiBtn.classList.toggle('is-busy', state.aiBusy);
      aiProgress.hidden = !state.aiBusy;
      questionWrap.hidden = aiModeEl.value !== 'question';
    };

    const riskChips = (forecast) => {
      const daily = forecast.daily || {};
      const hourly = forecast.hourly || {};
      const dates = daily.time || [];
      const risks = [];
      const frost = dates.filter((_, i) => Number(daily.temperature_2m_min?.[i]) <= 0);
      if (frost.length) risks.push({ icon: 'Snowflake', tone: 'blue', label: 'Risque de gel', detail: `${frost.length} jour${frost.length > 1 ? 's' : ''} avec une minimale ≤ 0 °C (${frost.slice(0, 4).map(shortDate).join(', ')}${frost.length > 4 ? '…' : ''})` });
      const snow = dates.filter((_, i) => Number(daily.snowfall_sum?.[i]) > 0.1 || [71, 73, 75, 77, 85, 86].includes(Number(daily.weather_code?.[i])));
      if (snow.length) risks.push({ icon: 'CloudSnow', tone: 'blue', label: 'Risque de neige', detail: `${snow.length} jour${snow.length > 1 ? 's' : ''} concerné${snow.length > 1 ? 's' : ''} (${snow.slice(0, 4).map(shortDate).join(', ')}${snow.length > 4 ? '…' : ''})` });
      const stormDays = dates.filter((_, i) => [95, 96, 99].includes(Number(daily.weather_code?.[i])));
      const stormHours = (hourly.weather_code || []).slice(0, 24).some((code) => [95, 96, 99].includes(Number(code)));
      if (stormDays.length || stormHours) risks.push({ icon: 'CloudLightning', tone: 'yellow', label: 'Risque d’orage', detail: stormDays.length ? `${stormDays.length} jour${stormDays.length > 1 ? 's' : ''} avec orage possible (${stormDays.slice(0, 4).map(shortDate).join(', ')}${stormDays.length > 4 ? '…' : ''})` : 'Orage possible dans les prochaines 24 heures' });
      const heat = dates.filter((_, i) => Number(daily.temperature_2m_max?.[i]) >= 35 || Number(daily.apparent_temperature_max?.[i]) >= 38);
      if (heat.length) risks.push({ icon: 'Flame', tone: 'red', label: 'Risque de forte chaleur', detail: `${heat.length} jour${heat.length > 1 ? 's' : ''} ≥ 35 °C (${heat.slice(0, 4).map(shortDate).join(', ')}${heat.length > 4 ? '…' : ''}) — pensez à vous hydrater` });
      return risks;
    };

    const renderCurrent = () => {
      const { forecast, air, fetchedAt } = state.data;
      const current = forecast.current || {};
      const units = forecast.current_units || {};
      const daily = forecast.daily || {};
      const [label, iconName] = weatherInfo(Number(current.weather_code), current.is_day ?? 1);
      q('place').textContent = state.place.name;
      q('updated').textContent = `Données ${state.data.sourceLabel || weatherSourceLabel(forecast)} · mises à jour le ${formatWhen(fetchedAt)}`;
      q('now-icon').innerHTML = icon(iconName);
      q('temp').textContent = round1(current.temperature_2m) === null ? '—' : String(round1(current.temperature_2m)).replace('.', ',');
      q('label').textContent = label;
      q('feels').textContent = fmtNum(current.apparent_temperature, '°C');
      q('minmax').textContent = `${fmtNum(daily.temperature_2m_max?.[0], '°C')} / ${fmtNum(daily.temperature_2m_min?.[0], '°C')}`;

      const aqi = air?.current?.european_aqi;
      const metrics = [
        ['Wind', 'Vent', `${fmtNum(current.wind_speed_10m, 'km/h')} · ${windLabel(current.wind_direction_10m)}`],
        ['Gauge', 'Rafales', fmtNum(current.wind_gusts_10m, 'km/h')],
        ['Droplets', 'Précipitations', fmtNum(current.precipitation, 'mm')],
        ['Umbrella', 'Humidité', fmtNum(current.relative_humidity_2m, '%')],
        ['Gauge', 'Pression', fmtNum(current.pressure_msl, 'hPa')],
        ['Sun', 'Indice UV', current.uv_index === undefined || current.uv_index === null ? '—' : `${fmtNum(current.uv_index)} (${uvLevel(current.uv_index)})`],
        ['Leaf', 'Qualité de l’air', aqi === undefined || aqi === null ? 'Indisponible' : `AQI ${fmtNum(aqi)} (${aqiLevel(aqi)})${air?.current?.pm2_5 !== undefined ? ` · PM2,5 ${fmtNum(air.current.pm2_5, 'µg/m³')}` : ''}`],
        ['Cloud', 'Couverture nuageuse', fmtNum(current.cloud_cover, '%')],
        ['Eye', 'Visibilité', current.visibility === undefined || current.visibility === null ? '—' : `${fmtNum(Number(current.visibility) / 1000, 'km')}`],
        ['Sunrise', 'Lever du soleil', timeHM(daily.sunrise?.[0]) || '—'],
        ['Sunset', 'Coucher du soleil', timeHM(daily.sunset?.[0]) || '—'],
        ['Thermometer', 'Température ressentie', fmtNum(current.apparent_temperature, '°C')],
      ];
      q('metrics').innerHTML = metrics
        .map(([iconName2, title, value]) => `<div class="weather-metric">${icon(iconName2)}<div><span>${escapeHtml(title)}</span><strong>${escapeHtml(value)}</strong></div></div>`)
        .join('');

      const risks = riskChips(forecast);
      q('risks').innerHTML = risks.length
        ? `<p class="weather-risks__title">Risques estimés sur 14 jours</p><div class="weather-risk-list">${risks.map((risk) => `<div class="weather-risk weather-risk--${risk.tone}">${icon(risk.icon)}<div><strong>${escapeHtml(risk.label)}</strong><span>${escapeHtml(risk.detail)}</span></div></div>`).join('')}</div>`
        : `<p class="weather-risks__none">${icon('CircleCheck')} Aucun risque notable détecté sur 14 jours (gel, neige, orage, forte chaleur).</p>`;
    };

    const renderHours = () => {
      const hourly = state.data.forecast.hourly || {};
      const currentTime = String(state.data.forecast.current?.time || '').slice(0, 13);
      let start = (hourly.time || []).findIndex((time) => String(time).slice(0, 13) >= currentTime);
      if (start < 0) start = 0;
      const cards = [];
      for (let i = start; i < Math.min((hourly.time || []).length, start + 24); i += 1) {
        const [label, iconName] = weatherInfo(Number(hourly.weather_code?.[i]), Number(String(hourly.time[i]).slice(11, 13)) >= 7 && Number(String(hourly.time[i]).slice(11, 13)) < 20 ? 1 : 0);
        const rain = hourly.precipitation_probability?.[i];
        const isNow = i === start;
        cards.push(`
          <div class="weather-hour${isNow ? ' is-now' : ''}" title="${escapeHtml(label)}">
            <span class="weather-hour__time">${isNow ? 'Maintenant' : timeHM(hourly.time[i])}</span>
            <span class="weather-hour__icon">${icon(iconName)}</span>
            <strong>${fmtNum(hourly.temperature_2m?.[i], '°C')}</strong>
            <span class="weather-hour__rain">${rain !== undefined && rain !== null ? `${icon('Droplets')}${Math.round(Number(rain))} %` : '—'}</span>
            <span class="weather-hour__wind">${fmtNum(hourly.wind_speed_10m?.[i], 'km/h')}</span>
          </div>`);
      }
      q('hours').innerHTML = cards.join('') || '<p class="hint">Prévisions horaires indisponibles.</p>';
    };

    const renderDays = () => {
      const daily = state.data.forecast.daily || {};
      const count = Math.min(state.days, (daily.time || []).length);
      const rows = [];
      for (let i = 0; i < count; i += 1) {
        const [label, iconName] = weatherInfo(Number(daily.weather_code?.[i]), 1);
        const rain = daily.precipitation_probability_max?.[i];
        const uv = daily.uv_index_max?.[i];
        rows.push(`
          <div class="weather-day">
            <div class="weather-day__date"><strong>${escapeHtml(dayLabel(daily.time[i]))}</strong><span>${escapeHtml(label)}</span></div>
            <span class="weather-day__icon" title="${escapeHtml(label)}">${icon(iconName)}</span>
            <div class="weather-day__temps"><strong>${fmtNum(daily.temperature_2m_max?.[i], '°C')}</strong><span>${fmtNum(daily.temperature_2m_min?.[i], '°C')}</span></div>
            <div class="weather-day__meta">
              <span title="Probabilité de précipitations">${icon('Droplets')}${rain === undefined || rain === null ? '—' : `${Math.round(Number(rain))} %`}</span>
              <span title="Vent maximal / rafales">${icon('Wind')}${fmtNum(daily.wind_speed_10m_max?.[i])}${daily.wind_gusts_10m_max?.[i] !== undefined ? `–${fmtNum(daily.wind_gusts_10m_max?.[i])}` : ''} km/h</span>
              <span title="Indice UV maximal">${icon('Sun')}UV ${uv === undefined || uv === null ? '—' : fmtNum(uv)}</span>
              <span title="Pluie prévue">${icon('CloudRain')}${fmtNum(daily.precipitation_sum?.[i], 'mm')}</span>
            </div>
          </div>`);
      }
      q('days').innerHTML = rows.join('') || '<p class="hint">Prévisions quotidiennes indisponibles.</p>';
      root.querySelectorAll('[data-days]').forEach((btn) => {
        const active = Number(btn.dataset.days) === state.days;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    };

    const renderModels = () => {
      const models = state.data.models?.daily;
      const host = q('models');
      if (!models || !Array.isArray(models.time) || !models.time.length) {
        host.innerHTML = '<p class="hint">La comparaison de modèles n’est pas disponible pour ce lieu en ce moment.</p>';
        return;
      }
      const dates = models.time.slice(0, 5);
      const get = (name, field) => models[`${field}_${name}`] || [];
      const body = dates.map((date, i) => {
        const tmaxValues = [];
        const cells = MODELS.map(([id, label]) => {
          const tmax = get(id, 'temperature_2m_max')[i];
          const tmin = get(id, 'temperature_2m_min')[i];
          const rain = get(id, 'precipitation_sum')[i];
          if (Number.isFinite(Number(tmax)) && tmax !== null) tmaxValues.push(Number(tmax));
          return `<td><strong>${fmtNum(tmax, '°')}</strong> / ${fmtNum(tmin, '°')}<small>${rain === undefined || rain === null ? '' : `${fmtNum(rain, 'mm')} de pluie`}</small></td>`;
        }).join('');
        const spread = tmaxValues.length > 1 ? Math.max(...tmaxValues) - Math.min(...tmaxValues) : null;
        const spreadLabel = spread === null ? '—' : `±${String(round1(spread)).replace('.', ',')}°`;
        return `<tr><th scope="row">${escapeHtml(dayLabel(date))}</th>${cells}<td class="weather-models__spread">${spreadLabel}</td></tr>`;
      }).join('');
      host.innerHTML = `
        <div class="weather-models__scroll">
          <table class="weather-models__table">
            <thead><tr><th scope="col">Jour</th>${MODELS.map(([, label]) => `<th scope="col">${escapeHtml(label)}</th>`).join('')}<th scope="col">Écart Tmax</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>`;
    };

    const renderMap = () => {
      const { latitude: lat, longitude: lon } = state.place;
      const d = 0.35;
      const bbox = [lon - d, lat - d * 0.7, lon + d, lat + d * 0.7].map((n) => n.toFixed(4)).join(',');
      const embed = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&amp;layer=mapnik&amp;marker=${encodeURIComponent(`${lat},${lon}`)}`;
      q('map').innerHTML = `<iframe title="Carte autour de ${escapeHtml(state.place.name)}" src="${embed}" loading="lazy" referrerpolicy="no-referrer"></iframe>`;
      const link = q('map-link');
      link.href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=11/${lat}/${lon}`;
    };

    const renderAll = () => {
      if (!state.data || !state.place) {
        contentEl.hidden = true;
        emptyEl.hidden = false;
        return;
      }
      emptyEl.hidden = true;
      contentEl.hidden = false;
      renderCurrent();
      renderHours();
      renderDays();
      renderModels();
      renderMap();
      syncAiButton();
    };

    const resetAi = () => {
      aiView.container.innerHTML = '<p class="ai-placeholder">Le résumé et les conseils de l’IA s’appuient sur les données météo réelles du lieu affiché. L’IA n’est appelée que lorsque vous cliquez sur le bouton ; la source et l’heure de récupération des données seront indiquées.</p>';
      aiView.setCopy('');
    };

    const setPlace = async (place, { save = true } = {}) => {
      if (state.weatherBusy) return;
      state.weatherBusy = true;
      setStatus(`Chargement des données météo réelles pour ${place.name}…`);
      try {
        const data = await loadWeather(place);
        state.place = place;
        state.data = data;
        if (save) {
          try {
            localStorage.setItem(PLACE_KEY, JSON.stringify(place));
          } catch {
            /* stockage indisponible */
          }
        }
        cityInput.value = place.name;
        renderAll();
        resetAi();
        setStatus('');
      } catch (error) {
        setStatus(error?.message || 'Impossible de récupérer les données météo.', true);
        if (!state.data) {
          contentEl.hidden = true;
          emptyEl.hidden = false;
        }
      } finally {
        state.weatherBusy = false;
        syncAiButton();
      }
    };

    const searchCity = async () => {
      const query = cityInput.value.trim();
      if (!query) {
        showToast('Entrez le nom d’une ville.');
        cityInput.focus();
        return;
      }
      if (state.weatherBusy) return;
      state.weatherBusy = true;
      setStatus(`Recherche de « ${query} »…`);
      try {
        const place = await geocode(query);
        if (!place) {
          setStatus(`Ville introuvable : « ${query} ». Vérifiez l’orthographe ou essayez une ville plus proche.`, true);
          state.weatherBusy = false;
          return;
        }
        state.weatherBusy = false;
        await setPlace(place);
      } catch {
        setStatus('Recherche de ville indisponible pour le moment. Réessayez dans un instant.', true);
        state.weatherBusy = false;
      }
    };

    const locateMe = () => {
      if (!navigator.geolocation) {
        setStatus('La géolocalisation n’est pas prise en charge par ce navigateur. Cherchez votre ville.', true);
        return;
      }
      if (state.weatherBusy) return;
      setStatus('Recherche de votre position…');
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = Number(position.coords.latitude.toFixed(4));
          const lon = Number(position.coords.longitude.toFixed(4));
          setPlace({ name: `Ma position (${lat.toFixed(2)}, ${lon.toFixed(2)})`, latitude: lat, longitude: lon });
        },
        (error) => {
          const message = error?.code === 1
            ? 'Localisation refusée. Autorisez la position dans votre navigateur ou cherchez une ville.'
            : 'Position indisponible pour le moment. Cherchez une ville à la place.';
          setStatus(message, true);
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
      );
    };

    const askAI = async () => {
      if (state.aiBusy || !state.place || !state.data || banner.blocked) return;
      const mode = aiModeEl.value;
      const question = questionEl.value.trim();
      if (mode === 'question' && !question) {
        aiView.error('Écrivez votre question sur la météo avant de demander à l’IA.');
        questionEl.focus();
        return;
      }
      state.aiBusy = true;
      syncAiButton();
      const progressText = 'L’IA analyse les données météo réelles…';
      aiProgress.querySelector('span:last-child').textContent = progressText;
      aiView.loading(progressText);
      try {
        const res = await callAI('weather', {
          lat: state.place.latitude,
          lon: state.place.longitude,
          place: state.place.name,
          mode,
          question: mode === 'question' ? question : '',
        }, { timeoutMs: 95000 });
        aiView.render({
          text: res.text,
          sources: res.sources?.length ? res.sources : [{ name: 'Open-Meteo (prévisions, air, modèles)', url: 'https://open-meteo.com/' }],
          fetchedAt: res.fetchedAt || state.data.fetchedAt,
          note: 'Analyse générée à partir des données météo réelles pour ce lieu. Les risques estimés ne sont pas des alertes officielles.',
        });
        recordAIUse('meteo-ia', 'Météo intelligente');
      } catch (error) {
        aiView.error(error?.message || 'L’analyse IA a échoué. Réessayez dans un instant.');
        if (error?.code === 'feature_unavailable' || error?.code === 'ai_not_configured') await banner.load(true);
      } finally {
        state.aiBusy = false;
        syncAiButton();
      }
    };

    q('search').addEventListener('click', searchCity);
    cityInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        searchCity();
      }
    });
    q('geo').addEventListener('click', locateMe);
    q('days-tabs').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-days]');
      if (!btn) return;
      state.days = Number(btn.dataset.days) || 7;
      renderDays();
    });
    aiModeEl.addEventListener('change', syncAiButton);
    questionEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        askAI();
      }
    });
    aiBtn.addEventListener('click', askAI);

    // Lieu par défaut : dernier lieu mémorisé ou Paris.
    let initial = DEFAULT_PLACE;
    try {
      const saved = JSON.parse(localStorage.getItem(PLACE_KEY) || 'null');
      if (saved && Number.isFinite(Number(saved.latitude)) && Number.isFinite(Number(saved.longitude)) && typeof saved.name === 'string') {
        initial = { name: saved.name, latitude: Number(saved.latitude), longitude: Number(saved.longitude) };
      }
    } catch {
      initial = DEFAULT_PLACE;
    }
    syncAiButton();
    banner.load().then(syncAiButton);
    setPlace(initial, { save: false });
  },
};

export const weatherTools = [weatherTool];
