import {
  daysBetween, weekdaysBetween, calendarDiff, addDateDuration, formatFrenchDate, todayISO,
  computeAge, convertTimeZone, getZonedWallClock, pickWinners, secureRandomInt, clamp,
  parseISODate,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, segHTML, bindTabs, optionsHTML, copyText, showToast, escapeHtml,
  capitalizeFirst, fmtFlex as flex, copyButton, breakdownRows,
} from '../lib/ui.js';

const plural = (count, singular, pluralForm = `${singular}s`) => `${fmtFlex(count, 0)} ${count > 1 ? pluralForm : singular}`;

function ymdPhrase({ years, months, days }) {
  const parts = [];
  if (years) parts.push(plural(years, 'an'));
  if (months) parts.push(plural(months, 'mois', 'mois'));
  if (days) parts.push(plural(days, 'jour'));
  if (!parts.length) return '0 jour';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}`;
}

/* ================================== Dates =============================== */

const dates = {
  id: 'dates',
  title: 'Calculatrice de dates',
  category: 'Calculs & maths',
  icon: 'CalendarDays',
  accent: 'blue',
  description: 'Comptez les jours entre deux dates ou ajoutez une durée à une date.',
  keywords: ['date', 'dates', 'jours', 'semaines', 'mois', 'années', 'calendrier', 'échéance', 'délai', 'ajouter', 'calculatrice'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Type de calcul', [
            { value: 'diff', label: 'Entre deux dates' },
            { value: 'add', label: 'Ajouter une durée' },
          ], 'diff')}
          <div data-panel="diff">
            <div class="field-row">
              <div class="field">
                <label for="date-start">Date de début</label>
                <input class="input" id="date-start" type="date" />
              </div>
              <div class="field">
                <label for="date-end">Date de fin</label>
                <input class="input" id="date-end" type="date" />
              </div>
            </div>
            <div class="pill-group" role="group" aria-label="Raccourcis de dates">
              <button type="button" class="pill" data-date-preset="today">Aujourd’hui</button>
              <button type="button" class="pill" data-date-preset="30">Dans 30 jours</button>
              <button type="button" class="pill" data-date-preset="swap">${icon('ArrowLeftRight')} Inverser</button>
            </div>
            <p class="hint">Le jour de fin n’est pas compté dans le nombre de jours. Les jours de semaine vont du lundi au vendredi, hors jours fériés.</p>
          </div>
          <div data-panel="add" hidden>
            <div class="field">
              <label for="date-base">Date de départ</label>
              <input class="input" id="date-base" type="date" />
            </div>
            <div class="field-row">
              <div class="field">
                <label for="date-shift">Décalage</label>
                <div class="stepper">
                  <button type="button" class="stepper__btn" data-shift-step="-1" aria-label="Diminuer le décalage">${icon('Minus')}</button>
                  <input class="input stepper__input" id="date-shift" type="number" inputmode="numeric" value="14" min="0" max="9999" step="1" />
                  <button type="button" class="stepper__btn" data-shift-step="1" aria-label="Augmenter le décalage">${icon('Plus')}</button>
                </div>
              </div>
              <div class="field">
                <label for="date-unit">Unité</label>
                <div class="select-wrap">
                  <select class="select" id="date-unit">
                    <option value="days">Jours</option>
                    <option value="weeks">Semaines</option>
                    <option value="months">Mois</option>
                    <option value="years">Années</option>
                  </select>
                  ${icon('ChevronDown')}
                </div>
              </div>
            </div>
            <div class="field">
              <span class="field-label" id="date-dir-label">Direction</span>
              <div class="pill-group" role="group" aria-labelledby="date-dir-label">
                <button type="button" class="pill is-active" data-date-dir="add" aria-pressed="true">${icon('Plus')} Ajouter</button>
                <button type="button" class="pill" data-date-dir="subtract" aria-pressed="false">${icon('Minus')} Retirer</button>
              </div>
            </div>
            <p class="hint">Pour les mois et les années, la date est ramenée au dernier jour du mois si besoin (31 janvier + 1 mois = 28 ou 29 février).</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" id="date-rlabel">Jours d’écart</span>${copyButton('date-copy')}</div>
          <div class="result-value" id="date-result">—</div>
          <p class="result-sub" id="date-sub"></p>
          <div class="breakdown" id="date-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const startInput = $('date-start');
    const endInput = $('date-end');
    const baseInput = $('date-base');
    const shiftInput = $('date-shift');
    const unitSelect = $('date-unit');
    const result = $('date-result');
    const sub = $('date-sub');
    const rlabel = $('date-rlabel');
    const copyBtn = $('date-copy');
    let mode = 'diff';
    let direction = 'add';
    let copyValue = '';

    const today = todayISO();
    startInput.value = today;
    endInput.value = addDateDuration(today, 30, 'days');
    baseInput.value = today;

    const UNIT_NAMES = {
      days: ['jour', 'jours'],
      weeks: ['semaine', 'semaines'],
      months: ['mois', 'mois'],
      years: ['an', 'ans'],
    };

    function resetPresentation() {
      result.classList.remove('result-value--text');
    }

    function refreshDiff() {
      resetPresentation();
      const start = startInput.value;
      const end = endInput.value;
      rlabel.textContent = 'Jours d’écart';
      const total = daysBetween(start, end);
      if (total === null) {
        result.textContent = '—';
        sub.textContent = 'Choisissez deux dates valides.';
        $('date-breakdown').innerHTML = breakdownRows([['Écart calendaire', '—'], ['Total', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const abs = Math.abs(total);
      result.textContent = `${total < 0 ? '− ' : ''}${plural(abs, 'jour')}`;
      if (total < 0) sub.textContent = 'La date de fin précède la date de début.';
      else if (total === 0) sub.textContent = 'Les deux dates sont identiques.';
      else sub.textContent = `Du ${formatFrenchDate(start)} au ${formatFrenchDate(end)}, jour de fin non compris`;

      const diff = calendarDiff(start, end);
      const out = abs === 0 ? '0 jour' : ymdPhrase(diff);
      const weeks = Math.floor(abs / 7);
      const restDays = abs % 7;
      const weekdays = weekdaysBetween(start, end);
      $('date-breakdown').innerHTML = breakdownRows([
        ['Écart calendaire', out],
        ['Semaines et jours', `${plural(weeks, 'semaine')} et ${plural(restDays, 'jour')}`],
        ['Jours de semaine (lun.–ven.)', `${fmtFlex(weekdays, 0)} j`],
        [total < 0 ? 'Écart (valeur absolue)' : 'Total', plural(abs, 'jour'), total >= 0],
      ]);
      copyValue = `Du ${formatFrenchDate(start)} au ${formatFrenchDate(end)} : ${plural(abs, 'jour')}${total < 0 ? ' (date de fin antérieure)' : ''}, soit ${out}.`;
      copyBtn.disabled = false;
    }

    function refreshAdd() {
      result.classList.add('result-value--text');
      const base = baseInput.value;
      const amount = num(shiftInput.value);
      const unit = unitSelect.value;
      const valid = Boolean(parseISODate(base)) && Number.isFinite(amount) && Number.isInteger(amount) && amount >= 0 && amount <= 9999 && Boolean(UNIT_NAMES[unit]);
      rlabel.textContent = direction === 'add' ? 'Date d’arrivée' : 'Date obtenue';
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Choisissez une date et un décalage entier entre 0 et 9 999.';
        $('date-breakdown').innerHTML = breakdownRows([['Date de départ', '—'], ['Date d’arrivée', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const outISO = addDateDuration(base, amount, unit, direction);
      if (!outISO) {
        result.textContent = '—';
        sub.textContent = 'Impossible de calculer cette date.';
        $('date-breakdown').innerHTML = breakdownRows([['Date de départ', '—'], ['Date d’arrivée', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const dateLong = formatFrenchDate(outISO, { long: true });
      const weekday = capitalizeFirst(formatFrenchDate(outISO, { weekday: true, long: true }).split(' ')[0]);
      const names = UNIT_NAMES[unit];
      const unitWord = amount === 0 ? '' : ` ${amount > 1 ? names[1] : names[0]}`;
      const operation = amount === 0 ? 'Aucun décalage' : `${direction === 'add' ? '+ ' : '− '}${fmtFlex(amount, 0)}${unitWord}`;
      result.textContent = capitalizeFirst(dateLong);
      sub.textContent = `C’est un ${weekday.toLowerCase()}`;
      $('date-breakdown').innerHTML = breakdownRows([
        ['Date de départ', capitalizeFirst(formatFrenchDate(base))],
        ['Décalage', operation],
        ['Date d’arrivée', `${capitalizeFirst(dateLong)}<br><small>${weekday}</small>`, true],
      ]);
      copyValue = `${capitalizeFirst(formatFrenchDate(outISO, { weekday: true }))} (${operation})`;
      copyBtn.disabled = false;
    }

    function refresh() {
      if (mode === 'diff') refreshDiff();
      else refreshAdd();
    }

    bindTabs(root, (value) => {
      mode = value;
      root.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== value;
      });
      refresh();
    });

    [startInput, endInput].forEach((el) => el.addEventListener('input', refresh));
    root.querySelectorAll('[data-date-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.datePreset;
        if (preset === 'today') {
          startInput.value = today;
          endInput.value = today;
        } else if (preset === '30') {
          startInput.value = today;
          endInput.value = addDateDuration(today, 30, 'days');
        } else if (preset === 'swap') {
          const tmp = startInput.value;
          startInput.value = endInput.value;
          endInput.value = tmp;
        }
        refresh();
      });
    });

    [baseInput, shiftInput, unitSelect].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    root.querySelectorAll('[data-shift-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = Number.isFinite(num(shiftInput.value)) ? Math.trunc(num(shiftInput.value)) : 0;
        const next = clamp(current + Number(btn.dataset.shiftStep), 0, 9999);
        shiftInput.value = String(next);
        refresh();
      });
    });
    root.querySelectorAll('[data-date-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        direction = btn.dataset.dateDir;
        root.querySelectorAll('[data-date-dir]').forEach((other) => {
          other.classList.toggle('is-active', other === btn);
          other.setAttribute('aria-pressed', String(other === btn));
        });
        refresh();
      });
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* =================================== Âge ================================ */

const age = {
  id: 'age',
  title: 'Calculer un âge exact',
  category: 'Calculs & maths',
  icon: 'Cake',
  accent: 'yellow',
  description: 'Trouvez un âge au jour près et le nombre de jours avant le prochain anniversaire.',
  keywords: ['âge', 'age', 'naissance', 'anniversaire', 'ans', 'mois', 'date', 'bébé', 'calculer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="age-birth">Date de naissance</label>
            <input class="input" id="age-birth" type="date" value="1990-06-15" />
          </div>
          <div class="field">
            <div class="field-label-row">
              <label for="age-at">À la date du</label>
              <button type="button" class="text-btn" id="age-today">${icon('Clock')}<span>Aujourd’hui</span></button>
            </div>
            <input class="input" id="age-at" type="date" />
          </div>
          <div class="note">
            ${icon('Info')}
            <p>L’âge est compté en années, mois et jours calendaires. Pour une date de naissance future, le calcul ne peut pas aboutir.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Âge à cette date</span>${copyButton('age-copy')}</div>
          <div class="result-value" id="age-result">—</div>
          <p class="result-sub" id="age-sub"></p>
          <div class="breakdown" id="age-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const birthInput = $('age-birth');
    const atInput = $('age-at');
    const copyBtn = $('age-copy');
    const result = $('age-result');
    const sub = $('age-sub');
    let copyValue = '';

    const today = todayISO();
    atInput.value = today;

    function refresh() {
      const birth = birthInput.value;
      const at = atInput.value;
      const info = computeAge(birth, at);
      if (!info.valid) {
        result.textContent = '—';
        sub.textContent = info.reason === 'future'
          ? 'La date de naissance est postérieure à la date de référence.'
          : 'Choisissez deux dates valides.';
        $('age-breakdown').innerHTML = breakdownRows([['Âge détaillé', '—'], ['En jours', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const yearsLabel = info.years > 1 ? 'ans' : 'an';
      result.textContent = `${fmtFlex(info.years, 0)} ${yearsLabel}`;
      const detailed = ymdPhrase({ years: info.years, months: info.months, days: info.days });
      sub.textContent = `${capitalizeFirst(formatFrenchDate(birth))} → ${capitalizeFirst(formatFrenchDate(at))}`;
      const nextIsToday = info.daysToNextBirthday === 0;
      const nextRow = nextIsToday
        ? `<span class="pill pill--static">C’est aujourd’hui !</span>`
        : `${capitalizeFirst(formatFrenchDate(info.nextBirthdayISO))}<br><small>dans ${plural(info.daysToNextBirthday, 'jour')}</small>`;
      $('age-breakdown').innerHTML = breakdownRows([
        ['Âge détaillé', detailed],
        ['En mois', fmtFlex(info.totalMonths, 0)],
        ['En semaines', fmtFlex(info.totalWeeks, 0)],
        ['En jours', fmtFlex(info.totalDays, 0)],
        ['Prochain anniversaire', nextRow],
      ]);
      copyValue = `${detailed} au ${formatFrenchDate(at)}${nextIsToday ? ' — joyeux anniversaire !' : ` — prochain anniversaire le ${formatFrenchDate(info.nextBirthdayISO)} (dans ${plural(info.daysToNextBirthday, 'jour')})`}.`;
      copyBtn.disabled = false;
    }

    [birthInput, atInput].forEach((el) => el.addEventListener('input', refresh));
    $('age-today').addEventListener('click', () => {
      atInput.value = todayISO();
      refresh();
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ============================= Fuseaux horaires ========================= */

const CITIES = [
  { zone: 'Europe/Paris', city: 'Paris', country: 'France' },
  { zone: 'Europe/London', city: 'Londres', country: 'Royaume-Uni' },
  { zone: 'Europe/Lisbon', city: 'Lisbonne', country: 'Portugal' },
  { zone: 'Africa/Casablanca', city: 'Casablanca', country: 'Maroc' },
  { zone: 'Africa/Dakar', city: 'Dakar', country: 'Sénégal' },
  { zone: 'America/New_York', city: 'New York', country: 'États-Unis' },
  { zone: 'America/Toronto', city: 'Montréal', country: 'Canada' },
  { zone: 'America/Los_Angeles', city: 'Los Angeles', country: 'États-Unis' },
  { zone: 'America/Mexico_City', city: 'Mexico', country: 'Mexique' },
  { zone: 'America/Sao_Paulo', city: 'São Paulo', country: 'Brésil' },
  { zone: 'Africa/Cairo', city: 'Le Caire', country: 'Égypte' },
  { zone: 'Africa/Lagos', city: 'Lagos', country: 'Nigéria' },
  { zone: 'Africa/Johannesburg', city: 'Johannesburg', country: 'Afrique du Sud' },
  { zone: 'Europe/Moscow', city: 'Moscou', country: 'Russie' },
  { zone: 'Europe/Istanbul', city: 'Istanbul', country: 'Turquie' },
  { zone: 'Asia/Dubai', city: 'Dubaï', country: 'Émirats arabes unis' },
  { zone: 'Asia/Kolkata', city: 'Mumbai', country: 'Inde' },
  { zone: 'Asia/Bangkok', city: 'Bangkok', country: 'Thaïlande' },
  { zone: 'Asia/Singapore', city: 'Singapour', country: 'Singapour' },
  { zone: 'Asia/Hong_Kong', city: 'Hong Kong', country: 'Chine' },
  { zone: 'Asia/Tokyo', city: 'Tokyo', country: 'Japon' },
  { zone: 'Australia/Sydney', city: 'Sydney', country: 'Australie' },
  { zone: 'Pacific/Auckland', city: 'Auckland', country: 'Nouvelle-Zélande' },
];

const cityOptions = CITIES.map((c) => ({ id: c.zone, label: `${c.city} · ${c.country}` }));
const cityName = (zone) => CITIES.find((c) => c.zone === zone)?.city || zone;

function offsetLabel(minutes) {
  const sign = minutes >= 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function shiftWords(minutes) {
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

function diffDisplay(minutes) {
  if (minutes === 0) return 'Même heure';
  return `${minutes > 0 ? '+' : '−'} ${shiftWords(minutes)}`;
}

const fuseaux = {
  id: 'fuseaux',
  title: 'Convertisseur de fuseaux horaires',
  category: 'Conversions & pratique',
  icon: 'Globe2',
  accent: 'red',
  description: 'Savez-vous quelle heure il est à Tokyo quand vous appelez Paris ?',
  keywords: ['fuseau', 'horaire', 'heure', 'monde', 'décalage', 'voyage', 'international', 'appel', 'timezone', 'ville', 'étranger'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="tz-row">
            <div class="field">
              <label for="tz-from">Départ</label>
              <div class="select-wrap">
                <select class="select" id="tz-from">${optionsHTML(cityOptions, 'Europe/Paris')}</select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <button type="button" class="swap-btn" id="tz-swap" aria-label="Inverser les villes" title="Inverser les villes">${icon('ArrowLeftRight')}</button>
            <div class="field">
              <label for="tz-to">Arrivée</label>
              <div class="select-wrap">
                <select class="select" id="tz-to">${optionsHTML(cityOptions, 'Asia/Tokyo')}</select>
                ${icon('ChevronDown')}
              </div>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="tz-date">Date</label>
              <input class="input" id="tz-date" type="date" />
            </div>
            <div class="field">
              <label for="tz-time">Heure locale au départ</label>
              <input class="input" id="tz-time" type="time" />
            </div>
          </div>
          <button type="button" class="btn btn--ghost" id="tz-now">${icon('Clock')}<span>Maintenant</span></button>
          <div class="note">
            ${icon('Info')}
            <p>Les heures d’été et d’hiver sont prises en compte automatiquement pour chaque ville.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" id="tz-rlabel">Heure à l’arrivée</span>${copyButton('tz-copy')}</div>
          <div class="result-value" id="tz-result">—</div>
          <p class="result-sub" id="tz-sub"></p>
          <div class="breakdown" id="tz-breakdown"></div>
          <div class="note note--plain" id="tz-explain" hidden></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fromSelect = $('tz-from');
    const toSelect = $('tz-to');
    const dateInput = $('tz-date');
    const timeInput = $('tz-time');
    const result = $('tz-result');
    const sub = $('tz-sub');
    const rlabel = $('tz-rlabel');
    const copyBtn = $('tz-copy');
    const explain = $('tz-explain');
    let copyValue = '';

    function setNow() {
      const wall = getZonedWallClock(new Date(), fromSelect.value);
      dateInput.value = wall.date;
      timeInput.value = wall.time;
    }

    function refresh() {
      const fromZone = fromSelect.value;
      const toZone = toSelect.value;
      const fromCity = cityName(fromZone);
      const toCity = cityName(toZone);
      rlabel.textContent = `Heure à ${toCity}`;
      let data = null;
      try {
        data = convertTimeZone(dateInput.value, timeInput.value, fromZone, toZone);
      } catch {
        data = null;
      }
      if (!data) {
        result.textContent = '—';
        sub.textContent = 'Choisissez une date et une heure valides.';
        $('tz-breakdown').innerHTML = breakdownRows([['Départ', '—'], ['Décalage', '—', true]]);
        explain.hidden = true;
        copyBtn.disabled = true;
        return;
      }
      result.textContent = data.target.time;
      sub.textContent = capitalizeFirst(data.target.date);
      $('tz-breakdown').innerHTML = breakdownRows([
        ['Départ', `${data.source.time} · ${escapeHtml(fromCity)}<br><small>${capitalizeFirst(formatFrenchDate(dateInput.value))} · ${offsetLabel(data.sourceOffsetMinutes)}</small>`],
        ['Décalage horaire', diffDisplay(data.diffMinutes), true],
        ['Arrivée', `${data.target.time} · ${escapeHtml(toCity)}<br><small>${offsetLabel(data.targetOffsetMinutes)}</small>`],
      ]);
      explain.hidden = false;
      if (data.diffMinutes === 0) {
        explain.innerHTML = `${icon('Info')}<p>${escapeHtml(fromCity)} et ${escapeHtml(toCity)} sont à la même heure à cette date.</p>`;
      } else if (data.diffMinutes > 0) {
        explain.innerHTML = `${icon('Info')}<p>${escapeHtml(toCity)} a ${shiftWords(data.diffMinutes)} d’avance sur ${escapeHtml(fromCity)}. Quand il est ${data.source.time} à ${escapeHtml(fromCity)}, il est ${data.target.time} à ${escapeHtml(toCity)}.</p>`;
      } else {
        explain.innerHTML = `${icon('Info')}<p>${escapeHtml(fromCity)} a ${shiftWords(data.diffMinutes)} d’avance sur ${escapeHtml(toCity)}. Quand il est ${data.source.time} à ${escapeHtml(fromCity)}, il est ${data.target.time} à ${escapeHtml(toCity)}.</p>`;
      }
      copyValue = `À ${toCity}, le ${data.target.date}, il est ${data.target.time} (soit ${data.source.time} à ${fromCity}, décalage ${diffDisplay(data.diffMinutes)}).`;
      copyBtn.disabled = false;
    }

    [fromSelect, toSelect, dateInput, timeInput].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    $('tz-now').addEventListener('click', () => {
      setNow();
      refresh();
    });
    $('tz-swap').addEventListener('click', () => {
      const oldFrom = fromSelect.value;
      const oldTo = toSelect.value;
      let instant = null;
      try {
        const data = convertTimeZone(dateInput.value, timeInput.value, oldFrom, oldTo);
        instant = data ? new Date(data.instantMs) : null;
      } catch {
        instant = null;
      }
      fromSelect.value = oldTo;
      toSelect.value = oldFrom;
      if (instant) {
        const wall = getZonedWallClock(instant, oldTo);
        dateInput.value = wall.date;
        timeInput.value = wall.time;
      }
      refresh();
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));

    setNow();
    refresh();
  },
};

/* ============================= Tirage au sort =========================== */

const DEFAULT_NAMES = 'Camille\nLouis\nInès\nNoah\nJade\nGabin';

const tirage = {
  id: 'tirage',
  title: 'Tirage au sort',
  category: 'Jeux & divertissement',
  icon: 'Shuffle',
  accent: 'ink',
  description: 'Départagez, désignez un volontaire ou organisez un petit concours en un clic.',
  keywords: ['tirage', 'sort', 'au sort', 'hasard', 'gagnant', 'concours', 'équipe', 'prénom', 'liste', 'désigner', 'tombola'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <div class="field-label-row">
              <label for="draw-names">Participants</label>
              <span class="length-value" id="draw-count">0 participant</span>
            </div>
            <textarea class="textarea" id="draw-names" rows="7" spellcheck="false" placeholder="Un prénom ou une idée par ligne">${DEFAULT_NAMES}</textarea>
            <p class="hint">Un participant par ligne. Les lignes vides sont ignorées.</p>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="draw-pick">Nombre de gagnants</label>
              <div class="stepper">
                <button type="button" class="stepper__btn" data-pick-step="-1" aria-label="Retirer un gagnant">${icon('Minus')}</button>
                <input class="input stepper__input" id="draw-pick" type="number" inputmode="numeric" value="1" min="1" max="20" step="1" />
                <button type="button" class="stepper__btn" data-pick-step="1" aria-label="Ajouter un gagnant">${icon('Plus')}</button>
              </div>
            </div>
            <div class="field field--center">
              <label class="check">
                <input type="checkbox" id="draw-remove" />
                <span class="check__box">${icon('Check')}</span>
                <span class="check__label">Retirer les gagnants de la liste</span>
              </label>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block btn--large" id="draw-go">${icon('Dices')}<span>Lancer le tirage</span></button>
        </div>
        <aside class="result-card draw-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat du tirage</span>${copyButton('draw-copy')}</div>
          <div class="draw-empty" id="draw-empty">
            <span class="draw-empty__icon">${icon('Dices')}</span>
            <strong>Le sort n’a pas encore parlé.</strong>
            <p>Ajoutez vos participants puis lancez le tirage.</p>
          </div>
          <div id="draw-area" hidden>
            <div class="draw-winners" id="draw-winners"></div>
            <p class="result-sub" id="draw-sub"></p>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textarea = $('draw-names');
    const pickInput = $('draw-pick');
    const removeCheck = $('draw-remove');
    const drawBtn = $('draw-go');
    const copyBtn = $('draw-copy');
    const area = $('draw-area');
    const empty = $('draw-empty');
    const winnersEl = $('draw-winners');
    const subEl = $('draw-sub');
    let rolling = false;
    let rollTimer = null;
    let finalTimer = null;
    let winners = [];

    const parseEntries = () => textarea.value.split('\n').map((line) => line.trim()).filter(Boolean);

    function clampPick() {
      const raw = num(pickInput.value);
      const value = Number.isFinite(raw) ? clamp(Math.floor(raw), 1, 20) : 1;
      pickInput.value = String(value);
      return value;
    }

    function paintCount() {
      const count = parseEntries().length;
      $('draw-count').textContent = `${fmtFlex(count, 0)} participant${count > 1 ? 's' : ''}`;
    }

    function showEmpty() {
      empty.hidden = false;
      area.hidden = true;
      winnersEl.innerHTML = '';
      subEl.textContent = '';
      copyBtn.disabled = true;
      $('draw-empty').innerHTML = `
        <span class="draw-empty__icon">${icon('Dices')}</span>
        <strong>Le sort n’a pas encore parlé.</strong>
        <p>Ajoutez vos participants puis lancez le tirage.</p>`;
    }

    function showWinners(list, rollingNow = false) {
      empty.hidden = true;
      area.hidden = false;
      winnersEl.classList.toggle('is-rolling', rollingNow);
      winnersEl.classList.toggle('is-single', list.length === 1);
      winnersEl.innerHTML = list
        .map(
          (name, index) => `
          <div class="winner-ticket${rollingNow ? ' is-rolling' : ''}" style="--i:${index}">
            <span class="winner-rank">${list.length > 1 ? index + 1 : icon('Sparkles')}</span>
            <strong>${escapeHtml(name)}</strong>
          </div>`,
        )
        .join('');
    }

    function finish(entries, wanted, requested) {
      winners = pickWinners(entries, wanted, secureRandomInt);
      showWinners(winners, false);
      const adjusted = wanted < requested ? ` · ${requested} demandé${requested > 1 ? 's' : ''}, ajusté${requested > 1 ? 's' : ''}` : '';
      subEl.textContent = `${winners.length} gagnant${winners.length > 1 ? 's' : ''} sur ${entries.length} participant${entries.length > 1 ? 's' : ''}${adjusted}`;
      copyBtn.disabled = false;
      rolling = false;
      drawBtn.disabled = false;
      drawBtn.innerHTML = `${icon('Dices')}<span>Relancer le tirage</span>`;
      drawBtn.classList.remove('is-rolling');
      textarea.disabled = false;
      pickInput.disabled = false;
      removeCheck.disabled = false;

      if (removeCheck.checked) {
        const remaining = [...entries];
        for (const winner of winners) {
          const index = remaining.indexOf(winner);
          if (index >= 0) remaining.splice(index, 1);
        }
        textarea.value = remaining.join('\n');
        paintCount();
      }
    }

    drawBtn.addEventListener('click', () => {
      if (rolling) return;
      const entries = parseEntries();
      if (!entries.length) {
        showToast('Ajoutez au moins un participant.');
        textarea.focus();
        return;
      }
      const requested = clampPick();
      const wanted = Math.min(requested, entries.length);
      rolling = true;
      winners = [];
      copyBtn.disabled = true;
      drawBtn.disabled = true;
      drawBtn.classList.add('is-rolling');
      drawBtn.innerHTML = `${icon('Dices')}<span>Tirage en cours…</span>`;
      textarea.disabled = true;
      pickInput.disabled = true;
      removeCheck.disabled = true;

      let ticks = 0;
      rollTimer = setInterval(() => {
        ticks += 1;
        if (ticks >= 9) {
          clearInterval(rollTimer);
          rollTimer = null;
          finish(entries, wanted, requested);
        } else {
          const preview = [];
          for (let i = 0; i < wanted; i += 1) preview.push(entries[secureRandomInt(entries.length)]);
          showWinners(preview, true);
          subEl.textContent = 'Roulement des boules…';
        }
      }, 75);
    });

    textarea.addEventListener('input', () => {
      paintCount();
      if (!rolling && winners.length) {
        winners = [];
        showEmpty();
      }
    });
    pickInput.addEventListener('input', () => {
      if (pickInput.value.trim() !== '') pickInput.value = String(clampPick());
    });
    pickInput.addEventListener('blur', () => clampPick());
    root.querySelectorAll('[data-pick-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = clampPick();
        pickInput.value = String(clamp(current + Number(btn.dataset.pickStep), 1, 20));
      });
    });
    copyBtn.addEventListener('click', () => {
      if (!winners.length) return;
      const text = winners.length === 1 ? winners[0] : winners.map((name, i) => `${i + 1}. ${name}`).join('\n');
      copyText(text, copyBtn);
    });

    paintCount();
    showEmpty();

    return () => {
      if (rollTimer) clearInterval(rollTimer);
      if (finalTimer) clearTimeout(finalTimer);
    };
  },
};

export const timeTools = [dates, age, fuseaux, tirage];
