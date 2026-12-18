import {
  ACTIVITY_LEVELS, dailyEnergy, clamp, secureRandomInt,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, optionsHTML, copyText, escapeHtml, showToast,
  copyButton, breakdownRows,
} from '../lib/ui.js';
import { calcTool, generatorTool, uid } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import './sante.css';

/* ------------------------------- Utilitaires ----------------------------- */

const pad2 = (n) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Stockage local indisponible : on continue en mémoire. */
  }
}

function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}:${pad2(sec)}`;
}

function formatPace(minutesPerKm) {
  if (!Number.isFinite(minutesPerKm) || minutesPerKm <= 0) return '—';
  const totalSeconds = Math.round(minutesPerKm * 60);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m} min ${pad2(s)} s/km`;
}

function formatRaceTime(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const totalSeconds = Math.round(minutes * 60);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h > 0 ? `${h} h ${pad2(m)} min ${pad2(s)} s` : `${m} min ${pad2(s)} s`;
}

function beep(frequency = 660, duration = 0.16) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
    oscillator.addEventListener('ended', () => ctx.close().catch(() => {}));
  } catch {
    /* Le son est un bonus : l’outil reste utilisable sans audio. */
  }
}

/* ============================ Besoins caloriques ========================= */

const besoinsCaloriques = calcTool({
  id: 'besoins-caloriques',
  title: 'Besoins caloriques',
  category: 'Santé & bien-être',
  icon: 'Flame',
  accent: 'red',
  description: 'Estimez vos calories d’entretien et l’apport adapté à votre objectif.',
  keywords: ['calories', 'calorie', 'besoin', 'alimentation', 'poids', 'perte', 'prise', 'masse', 'métabolisme', 'nutrition'],
  fields: [
    { id: 'sexe', label: 'Sexe biologique', type: 'select', options: [{ value: 'femme', label: 'Femme' }, { value: 'homme', label: 'Homme' }], default: 'femme' },
    { id: 'age', label: 'Âge', type: 'number', default: 30, min: 15, max: 100, unit: 'ans' },
    { id: 'taille', label: 'Taille', type: 'number', default: 170, min: 100, max: 250, unit: 'cm' },
    { id: 'poids', label: 'Poids', type: 'number', default: 65, min: 30, max: 400, unit: 'kg' },
    { id: 'activite', label: 'Activité quotidienne', type: 'select', options: ACTIVITY_LEVELS.map((level) => ({ value: level.id, label: `${level.label} — ${level.hint}` })), default: 'moderee', wide: true },
    { id: 'objectif', label: 'Objectif', type: 'select', options: [{ value: 'maintien', label: 'Maintenir mon poids' }, { value: 'perte', label: 'Perdre du poids (−400 kcal)' }, { value: 'prise', label: 'Prendre du poids (+300 kcal)' }], default: 'maintien', wide: true },
  ],
  resultLabel: 'Apport estimé',
  note: 'Estimation basée sur la formule de Mifflin-St Jeor. Un déficit ou un excédent important doit être discuté avec un professionnel de santé.',
  compute(v) {
    if (![v.age, v.taille, v.poids].every(Number.isFinite) || v.age < 15 || v.taille < 100 || v.poids < 30) return null;
    const info = dailyEnergy({ sex: v.sexe, age: v.age, height: v.taille, weight: v.poids, activity: v.activite });
    const delta = v.objectif === 'perte' ? -400 : v.objectif === 'prise' ? 300 : 0;
    const target = info.maintenance + delta;
    const label = v.objectif === 'perte' ? 'Apport pour perdre du poids' : v.objectif === 'prise' ? 'Apport pour prendre du poids' : 'Apport d’entretien';
    return {
      label,
      value: `${fmtFlex(target, 0)} kcal`,
      sub: 'par jour, estimation indicative',
      rows: [
        ['Métabolisme de base', `${fmtFlex(info.bmr, 0)} kcal`],
        ['Dépense d’entretien', `${fmtFlex(info.maintenance, 0)} kcal`],
        ['Ajustement objectif', `${delta > 0 ? '+' : ''}${fmtFlex(delta, 0)} kcal`],
        ['Apport conseillé', `${fmtFlex(target, 0)} kcal`, true],
      ],
      copy: `${label} : ${fmtFlex(target, 0)} kcal par jour (entretien estimé : ${fmtFlex(info.maintenance, 0)} kcal).`,
    };
  },
});

/* ============================ Métabolisme de base ======================== */

const metabolismeBase = calcTool({
  id: 'metabolisme-base',
  title: 'Métabolisme de base',
  category: 'Santé & bien-être',
  icon: 'Gauge',
  accent: 'blue',
  description: 'Calculez l’énergie que votre corps dépense au repos complet.',
  keywords: ['métabolisme', 'metabolisme', 'base', 'bmr', 'repos', 'calories', 'énergie', 'dépense'],
  fields: [
    { id: 'sexe', label: 'Sexe biologique', type: 'select', options: [{ value: 'femme', label: 'Femme' }, { value: 'homme', label: 'Homme' }], default: 'femme' },
    { id: 'age', label: 'Âge', type: 'number', default: 30, min: 15, max: 100, unit: 'ans' },
    { id: 'taille', label: 'Taille', type: 'number', default: 170, min: 100, max: 250, unit: 'cm' },
    { id: 'poids', label: 'Poids', type: 'number', default: 65, min: 30, max: 400, unit: 'kg' },
  ],
  resultLabel: 'Métabolisme de base',
  note: 'Le métabolisme de base correspond à la dépense au repos. Il ne remplace pas une évaluation médicale ou diététique.',
  compute(v) {
    if (![v.age, v.taille, v.poids].every(Number.isFinite) || v.age < 15 || v.taille < 100 || v.poids < 30) return null;
    const info = dailyEnergy({ sex: v.sexe, age: v.age, height: v.taille, weight: v.poids, activity: 'sedentaire' });
    return {
      value: `${fmtFlex(info.bmr, 0)} kcal`,
      sub: 'par jour au repos',
      rows: [
        ['Métabolisme de base', `${fmtFlex(info.bmr, 0)} kcal/j`],
        ['Équivalent', `${fmtFlex(info.bmr * 4.184, 0)} kJ/j`],
        ['Par heure', `${fmtFlex(info.bmr / 24, 0)} kcal/h`],
        ['Formule', 'Mifflin-St Jeor'],
      ],
      copy: `Métabolisme de base estimé : ${fmtFlex(info.bmr, 0)} kcal par jour.`,
    };
  },
});

/* ========================== Dépense énergétique ========================== */

const MET_ACTIVITIES = [
  { id: 'marche', label: 'Marche tranquille', met: 3.5 },
  { id: 'marche-rapide', label: 'Marche rapide', met: 4.8 },
  { id: 'course', label: 'Course à pied', met: 8.3 },
  { id: 'velo', label: 'Vélo', met: 7 },
  { id: 'natation', label: 'Natation', met: 6 },
  { id: 'yoga', label: 'Yoga', met: 2.5 },
  { id: 'musculation', label: 'Musculation', met: 5 },
  { id: 'danse', label: 'Danse', met: 5 },
  { id: 'jardinage', label: 'Jardinage', met: 3.8 },
  { id: 'menage', label: 'Ménage', met: 3 },
  { id: 'football', label: 'Football', met: 7 },
  { id: 'tennis', label: 'Tennis', met: 7 },
  { id: 'randonnee', label: 'Randonnée', met: 6 },
];

const depenseEnergetique = calcTool({
  id: 'depense-energetique',
  title: 'Dépense énergétique',
  category: 'Santé & bien-être',
  icon: 'Activity',
  accent: 'yellow',
  description: 'Estimez les calories brûlées pendant une activité, selon votre poids et sa durée.',
  keywords: ['dépense', 'energie', 'calories', 'sport', 'activité', 'met', 'course', 'vélo', 'natation', 'marche'],
  fields: [
    { id: 'activite', label: 'Activité', type: 'select', options: MET_ACTIVITIES.map((a) => ({ value: a.id, label: `${a.label} (MET ${a.met})` })), default: 'course', wide: true },
    { id: 'poids', label: 'Poids', type: 'number', default: 65, min: 30, max: 400, unit: 'kg' },
    { id: 'duree', label: 'Durée', type: 'number', default: 45, min: 1, max: 600, unit: 'min' },
  ],
  resultLabel: 'Calories brûlées',
  note: 'Estimation basée sur les équivalents MET. La dépense réelle varie avec l’intensité, la condition physique et la température.',
  compute(v) {
    const activity = MET_ACTIVITIES.find((a) => a.id === v.activite);
    if (!activity || !Number.isFinite(v.poids) || v.poids < 30 || !Number.isFinite(v.duree) || v.duree <= 0) return null;
    const kcal = (activity.met * 3.5 * v.poids / 200) * v.duree;
    return {
      value: `${fmtFlex(kcal, 0)} kcal`,
      sub: `${activity.label} · ${fmtFlex(v.duree, 0)} min`,
      rows: [
        ['Activité', activity.label],
        ['Intensité MET', fmtFlex(activity.met, 1)],
        ['Calories par minute', `${fmtFlex(kcal / v.duree, 1)} kcal`],
        ['Calories brûlées', `${fmtFlex(kcal, 0)} kcal`, true],
      ],
      copy: `${activity.label} pendant ${fmtFlex(v.duree, 0)} min : environ ${fmtFlex(kcal, 0)} kcal brûlées.`,
    };
  },
});

/* ================================ Hydratation ============================ */

const hydratation = calcTool({
  id: 'hydratation',
  title: 'Besoins en eau',
  category: 'Santé & bien-être',
  icon: 'Droplets',
  accent: 'blue',
  description: 'Estimez la quantité d’eau à boire selon votre poids, votre activité et la chaleur.',
  keywords: ['eau', 'hydratation', 'boire', 'verres', 'litres', 'soif', 'chaleur', 'sport'],
  fields: [
    { id: 'poids', label: 'Poids', type: 'number', default: 65, min: 30, max: 400, unit: 'kg' },
    { id: 'activite', label: 'Activité physique', type: 'number', default: 30, min: 0, max: 600, unit: 'min/jour' },
    { id: 'chaud', label: 'Faire une croix s’il fait chaud', type: 'checkbox', default: false, wide: true },
  ],
  resultLabel: 'Eau conseillée',
  note: 'Repère général : environ 30 ml par kilo, plus une compensation pour l’activité. Les besoins augmentent avec la chaleur et diminuent avec certains régimes. En cas de maladie rénale ou cardiaque, suivez l’avis médical.',
  compute(v) {
    if (!Number.isFinite(v.poids) || v.poids < 30 || !Number.isFinite(v.activite) || v.activite < 0) return null;
    const base = v.poids * 30;
    const sport = (v.activite / 30) * 350;
    const chaleur = v.chaud ? 500 : 0;
    const total = base + sport + chaleur;
    return {
      value: `${fmtFlex(total / 1000, 2)} L`,
      sub: `${fmtFlex(total, 0)} ml · environ ${Math.ceil(total / 250)} verres de 250 ml`,
      rows: [
        ['Besoin de base', `${fmtFlex(base, 0)} ml`],
        ['Activité physique', `+ ${fmtFlex(sport, 0)} ml`],
        ['Chaleur', `+ ${fmtFlex(chaleur, 0)} ml`],
        ['Total conseillé', `${fmtFlex(total, 0)} ml`, true],
      ],
      copy: `Hydratation conseillée : environ ${fmtFlex(total / 1000, 2)} L par jour (${Math.ceil(total / 250)} verres de 250 ml).`,
    };
  },
});

/* ============================== Compteur d’eau =========================== */

const compteurEau = {
  id: 'compteur-eau',
  title: 'Compteur de verres d’eau',
  category: 'Santé & bien-être',
  icon: 'GlassWater',
  accent: 'blue',
  description: 'Suivez votre hydratation du jour, verre après verre, sans compte.',
  keywords: ['eau', 'verre', 'hydratation', 'compteur', 'suivi', 'boire', 'objectif'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="water-goal">Objectif quotidien</label>
            <div class="control"><input class="input" id="water-goal" type="number" inputmode="numeric" value="8" min="1" max="30" step="1" /><span class="control__suffix">verres</span></div>
            <p class="hint">Un verre est compté comme 250 ml. Ajustez l’objectif à vos besoins.</p>
          </div>
          <div class="note">${icon('Info')}<p>Le compteur est remis à zéro chaque jour. Vos données restent dans ce navigateur.</p></div>
        </div>
        <aside class="result-card health-counter" aria-live="polite">
          <div class="result-head"><span class="result-label">Aujourd’hui</span><span class="health-counter__icon">${icon('GlassWater')}</span></div>
          <div class="health-big" id="water-count">0</div>
          <p class="result-sub" id="water-sub">sur 8 verres · 0 ml</p>
          <div class="health-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Hydratation du jour"><span id="water-bar"></span></div>
          <div class="health-actions">
            <button type="button" class="btn btn--ink" data-water="add">${icon('Plus')}<span>Un verre</span></button>
            <button type="button" class="btn btn--ghost" data-water="remove">${icon('Minus')}<span>Retirer</span></button>
            <button type="button" class="btn btn--ghost" data-water="reset">${icon('RotateCcw')}<span>Reset</span></button>
          </div>
          <div class="breakdown" id="water-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:compteur-eau:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    const goalInput = $('water-goal');
    const countEl = $('water-count');
    const subEl = $('water-sub');
    const bar = $('water-bar');
    const progress = root.querySelector('.health-progress');
    const breakdown = $('water-breakdown');
    let state = readJSON(key, { date: todayISO(), count: 0, goal: 8 });
    if (!state || state.date !== todayISO()) state = { date: todayISO(), count: 0, goal: Number(state?.goal) || 8 };
    state.count = Math.max(0, Number(state.count) || 0);
    state.goal = clamp(Number(state.goal) || 8, 1, 30);
    goalInput.value = String(state.goal);

    function paint() {
      const pct = Math.min(100, Math.round((state.count / state.goal) * 100));
      countEl.textContent = String(state.count);
      subEl.textContent = `sur ${state.goal} verres · ${fmtFlex(state.count * 250, 0)} ml`;
      bar.style.width = `${pct}%`;
      progress.setAttribute('aria-valuenow', String(pct));
      breakdown.innerHTML = breakdownRows([
        ['Verres bus', `${state.count} / ${state.goal}`],
        ['Volume', `${fmtFlex(state.count * 250, 0)} ml`],
        ['Objectif', `${fmtFlex(state.goal * 250, 0)} ml`],
        ['Progression', `${pct} %`, true],
      ]);
      writeJSON(key, state);
    }

    goalInput.addEventListener('input', () => {
      const value = Math.floor(num(goalInput.value));
      if (!Number.isFinite(value) || value < 1) return;
      state.goal = clamp(value, 1, 30);
      paint();
    });
    root.querySelectorAll('[data-water]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.water;
        if (action === 'add') state.count += 1;
        else if (action === 'remove') state.count = Math.max(0, state.count - 1);
        else if (action === 'reset') state.count = 0;
        paint();
        if (action === 'add' && state.count === state.goal) showToast('Objectif d’hydratation atteint !');
      });
    });
    paint();
  },
};

/* =============================== Suivi du sommeil ======================== */

const QUALITY_LABELS = ['Très mauvaise', 'Mauvaise', 'Moyenne', 'Bonne', 'Excellente'];

const suiviSommeil = {
  id: 'suivi-sommeil',
  title: 'Suivi du sommeil',
  category: 'Santé & bien-être',
  icon: 'MoonStar',
  accent: 'ink',
  description: 'Notez vos nuits et repérez la durée moyenne de votre sommeil.',
  keywords: ['sommeil', 'nuit', 'dormir', 'coucher', 'réveil', 'suivi', 'durée', 'qualité', 'fatigue'],
  render() {
    return `
      <div class="health-stack">
        <form class="health-form" id="sleep-form" autocomplete="off">
          <div class="field-row field-row--3">
            <div class="field"><label for="sleep-date">Date</label><input class="input" id="sleep-date" type="date" /></div>
            <div class="field"><label for="sleep-bed">Coucher</label><input class="input" id="sleep-bed" type="time" value="23:00" /></div>
            <div class="field"><label for="sleep-wake">Réveil</label><input class="input" id="sleep-wake" type="time" value="07:00" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label for="sleep-quality">Qualité ressentie</label><div class="select-wrap"><select class="select" id="sleep-quality">${QUALITY_LABELS.map((label, i) => `<option value="${i + 1}"${i === 3 ? ' selected' : ''}>${label}</option>`).join('')}</select>${icon('ChevronDown')}</div></div>
            <div class="field health-form__action"><button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter la nuit</span></button></div>
          </div>
        </form>
        <div class="stat-grid" id="sleep-stats"></div>
        <div class="health-list" id="sleep-list"></div>
        <div class="health-footer"><button type="button" class="text-btn" id="sleep-clear">${icon('Trash2')}<span>Tout effacer</span></button></div>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:suivi-sommeil:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let entries = readJSON(key, []);
    if (!Array.isArray(entries)) entries = [];
    $('sleep-date').value = todayISO();

    function duration(entry) {
      const bed = timeToMinutes(entry.bed);
      const wake = timeToMinutes(entry.wake);
      if (bed === null || wake === null) return 0;
      return wake >= bed ? wake - bed : 1440 - bed + wake;
    }

    function paint() {
      const list = $('sleep-list');
      const stats = $('sleep-stats');
      const total = entries.reduce((sum, entry) => sum + duration(entry), 0);
      const avg = entries.length ? total / entries.length : 0;
      const avgQuality = entries.length ? entries.reduce((sum, entry) => sum + Number(entry.quality || 0), 0) / entries.length : 0;
      stats.innerHTML = `
        <div class="stat-tile"><strong>${entries.length}</strong><span>Nuits notées</span></div>
        <div class="stat-tile"><strong>${entries.length ? formatClock(avg * 60) : '—'}</strong><span>Durée moyenne</span></div>
        <div class="stat-tile"><strong>${entries.length ? `${fmtFlex(avgQuality, 1)}/5` : '—'}</strong><span>Qualité moyenne</span></div>`;
      list.innerHTML = entries.length
        ? entries.map((entry) => {
            const mins = duration(entry);
            return `<article class="health-entry">
              <div class="health-entry__main">
                <strong>${escapeHtml(entry.date)}</strong>
                <span>${escapeHtml(entry.bed)} → ${escapeHtml(entry.wake)}</span>
              </div>
              <div class="health-entry__meta">
                <span class="status-pill status-pill--blue">${formatClock(mins * 60)}</span>
                <span class="health-quality">${QUALITY_LABELS[Number(entry.quality) - 1] || '—'}</span>
                <button type="button" class="tracker-del" data-delete="${escapeHtml(entry.id)}" aria-label="Supprimer cette nuit" title="Supprimer">${icon('X')}</button>
              </div>
            </article>`;
          }).join('')
        : '<p class="tracker-empty">Aucune nuit notée pour l’instant.</p>';
      list.querySelectorAll('[data-delete]').forEach((btn) => {
        btn.addEventListener('click', () => {
          entries = entries.filter((entry) => entry.id !== btn.dataset.delete);
          writeJSON(key, entries);
          paint();
        });
      });
    }

    $('sleep-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const date = $('sleep-date').value;
      const bed = $('sleep-bed').value;
      const wake = $('sleep-wake').value;
      if (!date || !bed || !wake) {
        showToast('Renseignez la date, le coucher et le réveil.');
        return;
      }
      entries.unshift({ id: uid('sleep'), date, bed, wake, quality: Number($('sleep-quality').value) });
      writeJSON(key, entries);
      paint();
      showToast('Nuit ajoutée.');
    });
    $('sleep-clear').addEventListener('click', () => {
      entries = [];
      writeJSON(key, entries);
      paint();
      showToast('Suivi du sommeil effacé.');
    });
    paint();
  },
};

/* ============================= Suivi d’activité ========================== */

const suiviActivite = trackerTool({
  id: 'suivi-activite',
  title: 'Journal d’activité physique',
  category: 'Santé & bien-être',
  icon: 'Activity',
  accent: 'red',
  description: 'Cumulez vos minutes d’activité et gardez une trace de vos séances.',
  keywords: ['activité', 'sport', 'journal', 'minutes', 'marche', 'course', 'vélo', 'suivi', 'entraînement'],
  mode: 'ledger',
  inputLabel: 'Activité',
  placeholder: 'Ex. : marche rapide au parc…',
  addLabel: 'Ajouter la séance',
  totalLabel: 'Minutes cumulées',
  currency: false,
  formatAmount: (value) => `${fmtFlex(value, 0)} min`,
  fields: [
    { id: 'amount', label: 'Durée', type: 'number', unit: 'min', required: true, default: 30, min: 1, step: 1 },
    { id: 'type', label: 'Type', type: 'select', options: ['Marche', 'Course', 'Vélo', 'Natation', 'Musculation', 'Yoga', 'Autre'], default: 'Marche' },
    { id: 'intensite', label: 'Intensité', type: 'select', options: ['Douce', 'Modérée', 'Intense'], default: 'Modérée' },
  ],
  note: 'Objectif de repère pour un adulte : au moins 150 minutes d’activité modérée par semaine, réparties sur plusieurs jours.',
});

/* ============================== Compteur de pas ========================== */

const compteurPas = {
  id: 'compteur-pas',
  title: 'Compteur de pas',
  category: 'Santé & bien-être',
  icon: 'Footprints',
  accent: 'yellow',
  description: 'Ajoutez vos pas et suivez votre objectif quotidien, sans montre connectée.',
  keywords: ['pas', 'marche', 'compteur', 'objectif', 'distance', 'quotidien', 'activité'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="steps-goal">Objectif quotidien</label>
            <div class="control"><input class="input" id="steps-goal" type="number" inputmode="numeric" value="10000" min="1000" max="50000" step="500" /><span class="control__suffix">pas</span></div>
          </div>
          <div class="field">
            <label for="steps-add">Ajouter des pas</label>
            <div class="control"><input class="input" id="steps-add" type="number" inputmode="numeric" value="1000" min="1" max="50000" step="100" /><span class="control__suffix">pas</span></div>
          </div>
          <div class="note">${icon('Info')}<p>La distance est estimée avec une foulée moyenne de 0,70 m. Le compteur repart à zéro chaque jour.</p></div>
        </div>
        <aside class="result-card health-counter" aria-live="polite">
          <div class="result-head"><span class="result-label">Aujourd’hui</span><span class="health-counter__icon">${icon('Footprints')}</span></div>
          <div class="health-big" id="steps-count">0</div>
          <p class="result-sub" id="steps-sub">sur 10 000 pas · 0 km</p>
          <div class="health-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Objectif de pas"><span id="steps-bar"></span></div>
          <div class="health-actions">
            <button type="button" class="btn btn--ink" data-steps="add">${icon('Plus')}<span>Ajouter</span></button>
            <button type="button" class="btn btn--ghost" data-steps="remove">${icon('Minus')}<span>Retirer</span></button>
            <button type="button" class="btn btn--ghost" data-steps="reset">${icon('RotateCcw')}<span>Reset</span></button>
          </div>
          <div class="breakdown" id="steps-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:compteur-pas:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let state = readJSON(key, { date: todayISO(), count: 0, goal: 10000 });
    if (!state || state.date !== todayISO()) state = { date: todayISO(), count: 0, goal: Number(state?.goal) || 10000 };
    state.count = Math.max(0, Number(state.count) || 0);
    state.goal = clamp(Number(state.goal) || 10000, 1000, 50000);
    $('steps-goal').value = String(state.goal);

    function paint() {
      const pct = Math.min(100, Math.round((state.count / state.goal) * 100));
      $('steps-count').textContent = fmtFlex(state.count, 0);
      $('steps-sub').textContent = `sur ${fmtFlex(state.goal, 0)} pas · ${fmtFlex((state.count * 0.7) / 1000, 2)} km`;
      $('steps-bar').style.width = `${pct}%`;
      root.querySelector('.health-progress').setAttribute('aria-valuenow', String(pct));
      $('steps-breakdown').innerHTML = breakdownRows([
        ['Pas comptés', fmtFlex(state.count, 0)],
        ['Distance estimée', `${fmtFlex((state.count * 0.7) / 1000, 2)} km`],
        ['Objectif', fmtFlex(state.goal, 0)],
        ['Progression', `${pct} %`, true],
      ]);
      writeJSON(key, state);
    }

    $('steps-goal').addEventListener('input', () => {
      const value = Math.floor(num($('steps-goal').value));
      if (!Number.isFinite(value) || value < 1000) return;
      state.goal = clamp(value, 1000, 50000);
      paint();
    });
    root.querySelectorAll('[data-steps]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.steps;
        if (action === 'add') {
          const add = Math.floor(num($('steps-add').value));
          if (!Number.isFinite(add) || add <= 0) {
            showToast('Entrez un nombre de pas valide.');
            return;
          }
          state.count += add;
        } else if (action === 'remove') {
          const remove = Math.floor(num($('steps-add').value));
          state.count = Math.max(0, state.count - (Number.isFinite(remove) ? remove : 0));
        } else {
          state.count = 0;
        }
        paint();
      });
    });
    paint();
  },
};

/* ================================ Allure de course ======================= */

const allureCourse = calcTool({
  id: 'allure-course',
  title: 'Allure de course',
  category: 'Santé & bien-être',
  icon: 'Timer',
  accent: 'blue',
  description: 'Calculez votre allure au kilomètre et vos temps de passage sur 5 et 10 km.',
  keywords: ['allure', 'course', 'running', 'min/km', 'pace', '5 km', '10 km', 'temps', 'vitesse'],
  fields: [
    { id: 'distance', label: 'Distance', type: 'number', default: 10, min: 0.1, max: 500, step: 0.1, unit: 'km' },
    { id: 'heures', label: 'Heures', type: 'number', default: 0, min: 0, max: 48, step: 1, integer: true, unit: 'h' },
    { id: 'minutes', label: 'Minutes', type: 'number', default: 50, min: 0, max: 59, step: 1, integer: true, unit: 'min' },
    { id: 'secondes', label: 'Secondes', type: 'number', default: 0, min: 0, max: 59, step: 1, integer: true, unit: 's' },
  ],
  resultLabel: 'Allure moyenne',
  note: 'Allure constante, hors dénivelé et arrêts. Pour progresser, mieux vaut courir régulièrement que forcer sur une seule séance.',
  compute(v) {
    const totalMin = (Number(v.heures) || 0) * 60 + (Number(v.minutes) || 0) + (Number(v.secondes) || 0) / 60;
    if (!Number.isFinite(v.distance) || v.distance <= 0 || totalMin <= 0) return null;
    const pace = totalMin / v.distance;
    const speed = 60 / pace;
    return {
      value: formatPace(pace),
      sub: `${fmtFlex(speed, 2)} km/h sur ${fmtFlex(v.distance, 2)} km`,
      rows: [
        ['Temps total', formatRaceTime(totalMin)],
        ['Allure', formatPace(pace)],
        ['Vitesse moyenne', `${fmtFlex(speed, 2)} km/h`],
        ['Passage au 5 km', formatRaceTime(pace * 5)],
        ['Passage au 10 km', formatRaceTime(pace * 10), true],
      ],
      copy: `Allure : ${formatPace(pace)} (${fmtFlex(speed, 2)} km/h). 5 km en ${formatRaceTime(pace * 5)}, 10 km en ${formatRaceTime(pace * 10)}.`,
    };
  },
});

/* =============================== Vitesse de course ======================= */

const vitesseCourse = calcTool({
  id: 'vitesse-course',
  title: 'Vitesse de course',
  category: 'Santé & bien-être',
  icon: 'Gauge',
  accent: 'red',
  description: 'Passez d’une distance et d’un temps à votre vitesse moyenne.',
  keywords: ['vitesse', 'course', 'km/h', 'allure', 'distance', 'temps', 'sport'],
  fields: [
    { id: 'distance', label: 'Distance', type: 'number', default: 5, min: 0.1, max: 500, step: 0.1, unit: 'km' },
    { id: 'minutes', label: 'Minutes', type: 'number', default: 25, min: 0, max: 1000, step: 1, integer: true, unit: 'min' },
    { id: 'secondes', label: 'Secondes', type: 'number', default: 0, min: 0, max: 59, step: 1, integer: true, unit: 's' },
  ],
  resultLabel: 'Vitesse moyenne',
  compute(v) {
    const totalMin = (Number(v.minutes) || 0) + (Number(v.secondes) || 0) / 60;
    if (!Number.isFinite(v.distance) || v.distance <= 0 || totalMin <= 0) return null;
    const speed = (v.distance / totalMin) * 60;
    const pace = totalMin / v.distance;
    return {
      value: `${fmtFlex(speed, 2)} km/h`,
      sub: `soit ${formatPace(pace)}`,
      rows: [
        ['Distance', `${fmtFlex(v.distance, 2)} km`],
        ['Temps', formatRaceTime(totalMin)],
        ['Allure', formatPace(pace)],
        ['Vitesse', `${fmtFlex(speed, 2)} km/h`, true],
      ],
      copy: `Vitesse moyenne : ${fmtFlex(speed, 2)} km/h (${formatPace(pace)}) sur ${fmtFlex(v.distance, 2)} km.`,
    };
  },
});

/* ============================= Distance sportive ========================= */

const distanceSportive = calcTool({
  id: 'distance-sportive',
  title: 'Distance parcourue',
  category: 'Santé & bien-être',
  icon: 'Route',
  accent: 'yellow',
  description: 'Estimez la distance parcourue à partir de votre allure ou de votre vitesse.',
  keywords: ['distance', 'sport', 'course', 'allure', 'vitesse', 'durée', 'parcourue'],
  fields: [
    { id: 'mode', label: 'Je connais…', type: 'select', options: [{ value: 'allure', label: 'Mon allure (min/km)' }, { value: 'vitesse', label: 'Ma vitesse (km/h)' }], default: 'allure', wide: true },
    { id: 'valeur', label: 'Valeur', type: 'number', default: 6, min: 0.1, step: 0.1 },
    { id: 'duree', label: 'Durée', type: 'number', default: 45, min: 1, max: 600, unit: 'min' },
  ],
  resultLabel: 'Distance estimée',
  compute(v) {
    if (!Number.isFinite(v.valeur) || v.valeur <= 0 || !Number.isFinite(v.duree) || v.duree <= 0) return null;
    const distance = v.mode === 'allure' ? v.duree / v.valeur : (v.valeur * v.duree) / 60;
    const pace = v.mode === 'allure' ? v.valeur : 60 / v.valeur;
    return {
      value: `${fmtFlex(distance, 2)} km`,
      sub: `${fmtFlex(v.duree, 0)} min à ${v.mode === 'allure' ? formatPace(v.valeur) : `${fmtFlex(v.valeur, 2)} km/h`}`,
      rows: [
        ['Durée', `${fmtFlex(v.duree, 0)} min`],
        ['Allure équivalente', formatPace(pace)],
        ['Distance', `${fmtFlex(distance, 2)} km`, true],
      ],
      copy: `Distance estimée : ${fmtFlex(distance, 2)} km en ${fmtFlex(v.duree, 0)} min.`,
    };
  },
});

/* ============================ Chronomètre sportif ======================== */

const chronometreSportif = {
  id: 'chronometre-sportif',
  title: 'Chronomètre sportif',
  category: 'Santé & bien-être',
  icon: 'TimerReset',
  accent: 'ink',
  description: 'Chronométrez vos séries et gardez vos temps intermédiaires.',
  keywords: ['chronomètre', 'chronometre', 'temps', 'tours', 'sport', 'série', 'mesure', 'stopwatch'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Le chronomètre continue tant que la fenêtre reste ouverte. Les temps intermédiaires ne sont pas enregistrés après la fermeture.</p></div>
          <div class="health-actions health-actions--stack">
            <button type="button" class="btn btn--ink" data-stopwatch="start">${icon('Play')}<span>Démarrer</span></button>
            <button type="button" class="btn btn--ghost" data-stopwatch="lap">${icon('Clock')}<span>Tour</span></button>
            <button type="button" class="btn btn--ghost" data-stopwatch="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
        </div>
        <aside class="result-card health-counter" aria-live="polite">
          <div class="result-head"><span class="result-label">Chronomètre</span><span class="health-counter__icon">${icon('TimerReset')}</span></div>
          <div class="stopwatch-display" id="sw-display">00:00.00</div>
          <p class="result-sub" id="sw-status">Prêt à démarrer</p>
          <div class="lap-list" id="sw-laps"><p class="tracker-empty">Aucun tour enregistré.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const display = $('sw-display');
    const status = $('sw-status');
    const lapsEl = $('sw-laps');
    const startBtn = root.querySelector('[data-stopwatch="start"]');
    let elapsed = 0;
    let startedAt = 0;
    let running = false;
    let timer = null;
    let laps = [];

    function formatMs(ms) {
      const total = Math.max(0, Math.floor(ms));
      const h = Math.floor(total / 3600000);
      const m = Math.floor((total % 3600000) / 60000);
      const s = Math.floor((total % 60000) / 1000);
      const cs = Math.floor((total % 1000) / 10);
      return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}.${pad2(cs)}` : `${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
    }

    function paint() {
      const current = running ? performance.now() - startedAt : elapsed;
      display.textContent = formatMs(current);
      status.textContent = running ? 'En cours' : current > 0 ? 'En pause' : 'Prêt à démarrer';
      startBtn.innerHTML = running ? `${icon('Pause')}<span>Pause</span>` : `${icon('Play')}<span>${current > 0 ? 'Reprendre' : 'Démarrer'}</span>`;
    }

    function tick() {
      paint();
    }

    function start() {
      if (running) {
        elapsed = performance.now() - startedAt;
        running = false;
        clearInterval(timer);
        timer = null;
      } else {
        startedAt = performance.now() - elapsed;
        running = true;
        timer = setInterval(tick, 31);
      }
      paint();
    }

    function lap() {
      if (!running && elapsed === 0) return;
      const current = running ? performance.now() - startedAt : elapsed;
      laps.unshift(current);
      lapsEl.innerHTML = laps.map((ms, index) => `<div class="lap-row"><span>Tour ${laps.length - index}</span><strong>${formatMs(ms)}</strong></div>`).join('');
    }

    function reset() {
      clearInterval(timer);
      timer = null;
      running = false;
      elapsed = 0;
      laps = [];
      lapsEl.innerHTML = '<p class="tracker-empty">Aucun tour enregistré.</p>';
      paint();
    }

    startBtn.addEventListener('click', start);
    root.querySelector('[data-stopwatch="lap"]').addEventListener('click', lap);
    root.querySelector('[data-stopwatch="reset"]').addEventListener('click', reset);
    paint();
    return () => clearInterval(timer);
  },
};

/* ========================= Minuteur d’entraînement ======================= */

const minuteurEntrainement = {
  id: 'minuteur-entrainement',
  title: 'Minuteur HIIT',
  category: 'Santé & bien-être',
  icon: 'Dumbbell',
  accent: 'red',
  description: 'Alternez effort et repos avec un minuteur d’intervalle simple.',
  keywords: ['hiit', 'minuteur', 'entraînement', 'intervalle', 'effort', 'repos', 'séries', 'sport', 'timer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row field-row--3">
            <div class="field"><label for="hiit-work">Effort</label><div class="control"><input class="input" id="hiit-work" type="number" value="30" min="5" max="600" step="5" /><span class="control__suffix">s</span></div></div>
            <div class="field"><label for="hiit-rest">Repos</label><div class="control"><input class="input" id="hiit-rest" type="number" value="15" min="0" max="600" step="5" /><span class="control__suffix">s</span></div></div>
            <div class="field"><label for="hiit-rounds">Séries</label><div class="control"><input class="input" id="hiit-rounds" type="number" value="8" min="1" max="50" step="1" /><span class="control__suffix">x</span></div></div>
          </div>
          <div class="health-actions">
            <button type="button" class="btn btn--ink" data-hiit="start">${icon('Play')}<span>Démarrer</span></button>
            <button type="button" class="btn btn--ghost" data-hiit="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <div class="note">${icon('Info')}<p>Échauffez-vous avant de commencer et adaptez les intensités à votre niveau. Arrêtez en cas de douleur ou d’essoufflement anormal.</p></div>
        </div>
        <aside class="result-card health-counter" aria-live="polite">
          <div class="result-head"><span class="result-label">Minuteur HIIT</span><span class="health-counter__icon">${icon('Dumbbell')}</span></div>
          <div class="hiit-phase" id="hiit-phase">Prêt</div>
          <div class="health-big" id="hiit-time">00:30</div>
          <p class="result-sub" id="hiit-sub">Série 0 / 8</p>
          <div class="health-progress"><span id="hiit-bar"></span></div>
          <div class="breakdown" id="hiit-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const phaseEl = $('hiit-phase');
    const timeEl = $('hiit-time');
    const subEl = $('hiit-sub');
    const bar = $('hiit-bar');
    const startBtn = root.querySelector('[data-hiit="start"]');
    let work = 30;
    let rest = 15;
    let rounds = 8;
    let phase = 'work';
    let round = 1;
    let remaining = work;
    let running = false;
    let timer = null;

    function readSettings() {
      work = clamp(Math.floor(num($('hiit-work').value)) || 30, 5, 600);
      rest = clamp(Math.floor(num($('hiit-rest').value)) || 0, 0, 600);
      rounds = clamp(Math.floor(num($('hiit-rounds').value)) || 8, 1, 50);
    }

    function paint() {
      const total = phase === 'work' ? work : rest;
      const pct = total > 0 ? Math.max(0, Math.min(100, ((total - remaining) / total) * 100)) : 100;
      phaseEl.textContent = phase === 'work' ? 'Effort' : 'Repos';
      phaseEl.dataset.phase = phase;
      timeEl.textContent = formatClock(remaining);
      subEl.textContent = `Série ${round} / ${rounds}`;
      bar.style.width = `${pct}%`;
      $('hiit-breakdown').innerHTML = breakdownRows([
        ['Effort', `${work} s`],
        ['Repos', `${rest} s`],
        ['Séries', String(rounds)],
        ['Phase', phase === 'work' ? 'Effort' : 'Repos', true],
      ]);
      startBtn.innerHTML = running ? `${icon('Pause')}<span>Pause</span>` : `${icon('Play')}<span>${remaining < (phase === 'work' ? work : rest) ? 'Reprendre' : 'Démarrer'}</span>`;
    }

    function nextPhase() {
      if (phase === 'work') {
        if (rest > 0) {
          phase = 'rest';
          remaining = rest;
        } else if (round >= rounds) {
          finish();
          return;
        } else {
          round += 1;
          remaining = work;
        }
      } else if (round >= rounds) {
        finish();
        return;
      } else {
        round += 1;
        phase = 'work';
        remaining = work;
      }
      beep(phase === 'work' ? 880 : 520, 0.12);
      paint();
    }

    function finish() {
      clearInterval(timer);
      timer = null;
      running = false;
      remaining = 0;
      paint();
      phaseEl.textContent = 'Terminé';
      timeEl.textContent = '00:00';
      subEl.textContent = `${rounds} séries terminées`;
      bar.style.width = '100%';
      startBtn.innerHTML = `${icon('Play')}<span>Recommencer</span>`;
      beep(1040, 0.4);
    }

    function tick() {
      remaining -= 1;
      if (remaining <= 0) {
        nextPhase();
        return;
      }
      paint();
    }

    function toggle() {
      if (running) {
        running = false;
        clearInterval(timer);
        timer = null;
        paint();
        return;
      }
      readSettings();
      if (remaining <= 0) {
        phase = 'work';
        round = 1;
        remaining = work;
      }
      running = true;
      timer = setInterval(tick, 1000);
      paint();
    }

    function reset() {
      clearInterval(timer);
      timer = null;
      running = false;
      readSettings();
      phase = 'work';
      round = 1;
      remaining = work;
      paint();
    }

    startBtn.addEventListener('click', toggle);
    root.querySelector('[data-hiit="reset"]').addEventListener('click', reset);
    ['hiit-work', 'hiit-rest', 'hiit-rounds'].forEach((id) => $(id).addEventListener('input', () => {
      if (!running) {
        readSettings();
        remaining = phase === 'work' ? work : rest;
        paint();
      }
    }));
    paint();
    return () => clearInterval(timer);
  },
};

/* ========================= Programmes sportifs ========================== */

const PROGRAM_GOALS = {
  force: {
    label: 'Renforcer la force',
    sessions: [
      'Échauffement 8 min + squat 4×8, pompes 4×8, gainage 3×30 s',
      'Échauffement 8 min + fentes 4×10, tirage horizontal 4×10, gainage latéral 3×30 s',
      'Échauffement 8 min + soulevé de terre léger 4×6, développé épaules 3×8, abdos 3×15',
    ],
  },
  cardio: {
    label: 'Améliorer le cardio',
    sessions: [
      'Marche rapide 10 min + 6×(1 min rapide / 2 min facile) + retour au calme',
      'Footing facile 30 à 40 min, conversation possible',
      'Vélo ou natation 35 min à intensité modérée',
    ],
  },
  perte: {
    label: 'Bouger pour perdre du poids',
    sessions: [
      'Marche 40 min + 3 séries de 10 squats et 10 pompes adaptées',
      'Circuit 3 tours : 30 s montées de genoux, 30 s squats, 30 s gainage, 60 s repos',
      'Vélo, natation ou danse 35 min à intensité modérée',
    ],
  },
  mobilite: {
    label: 'Gagner en mobilité',
    sessions: [
      'Routine mobilité hanches et épaules 20 min + marche 15 min',
      'Yoga doux 25 min + étirements du dos 10 min',
      'Mobilité chevilles et thorax 15 min + marche 20 min',
    ],
  },
};

const generateurProgrammesSportifs = generatorTool({
  id: 'generateur-programmes-sportifs',
  title: 'Programme sportif de la semaine',
  category: 'Santé & bien-être',
  icon: 'Dumbbell',
  accent: 'yellow',
  description: 'Composez un programme simple selon votre objectif, votre niveau et votre matériel.',
  keywords: ['programme', 'sport', 'entraînement', 'semaine', 'musculation', 'cardio', 'débutant', 'fitness'],
  display: 'text',
  buttonLabel: 'Créer mon programme',
  resultLabel: 'Votre semaine',
  fields: [
    { id: 'objectif', label: 'Objectif', type: 'select', options: Object.entries(PROGRAM_GOALS).map(([value, goal]) => ({ value, label: goal.label })), default: 'force', wide: true },
    { id: 'niveau', label: 'Niveau', type: 'select', options: ['Débutant', 'Intermédiaire', 'Avancé'], default: 'Débutant' },
    { id: 'jours', label: 'Séances par semaine', type: 'number', default: 3, min: 2, max: 6, step: 1, integer: true },
    { id: 'materiel', label: 'Matériel', type: 'select', options: ['Aucun matériel', 'Haltères / élastiques', 'Salle de sport'], default: 'Aucun matériel', wide: true },
  ],
  note: 'Programme général de bien-être, pas un plan médical personnalisé. En cas de douleur, de grossesse ou de pathologie, demandez conseil à un professionnel.',
  generate(v) {
    const goal = PROGRAM_GOALS[v.objectif] || PROGRAM_GOALS.force;
    const days = clamp(Math.floor(Number(v.jours)) || 3, 2, 6);
    const level = v.niveau || 'Débutant';
    const equipment = v.materiel || 'Aucun matériel';
    const dayNames = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    const spacing = days === 2 ? [0, 3] : days === 3 ? [0, 2, 4] : days === 4 ? [0, 1, 3, 5] : days === 5 ? [0, 1, 2, 4, 5] : [0, 1, 2, 3, 4, 5];
    const lines = [
      `Objectif : ${goal.label}`,
      `Niveau : ${level} · ${days} séances · ${equipment}`,
      '',
    ];
    spacing.forEach((dayIndex, index) => {
      const session = goal.sessions[index % goal.sessions.length];
      const volume = level === 'Débutant' ? '2 à 3 tours' : level === 'Intermédiaire' ? '3 à 4 tours' : '4 à 5 tours';
      lines.push(`${dayNames[dayIndex].toUpperCase()} — ${session}`);
      lines.push(`Volume indicatif : ${volume}. Repos 60 à 90 s entre les séries.`);
      lines.push('');
    });
    lines.push('Les autres jours : marche légère, étirements ou repos.');
    lines.push('Échauffement 5 à 10 min avant chaque séance, retour au calme après.');
    return {
      value: lines.join('\n'),
      sub: `${goal.label} · ${days} séances par semaine`,
      copy: lines.join('\n'),
    };
  },
});

/* ============================= Suivi des séances ========================= */

const suiviSeances = trackerTool({
  id: 'suivi-seances',
  title: 'Journal des séances de sport',
  category: 'Santé & bien-être',
  icon: 'Dumbbell',
  accent: 'ink',
  description: 'Gardez la trace de vos séances et cumulez les minutes d’entraînement.',
  keywords: ['séances', 'sport', 'journal', 'entraînement', 'musculation', 'cardio', 'suivi', 'minutes'],
  mode: 'ledger',
  inputLabel: 'Séance',
  placeholder: 'Ex. : footing au parc…',
  addLabel: 'Ajouter la séance',
  totalLabel: 'Minutes cumulées',
  currency: false,
  formatAmount: (value) => `${fmtFlex(value, 0)} min`,
  fields: [
    { id: 'amount', label: 'Durée', type: 'number', unit: 'min', required: true, default: 45, min: 1, step: 1 },
    { id: 'type', label: 'Type', type: 'select', options: ['Course', 'Marche', 'Vélo', 'Natation', 'Musculation', 'Yoga', 'Sport collectif', 'Autre'], default: 'Course' },
    { id: 'intensite', label: 'Intensité', type: 'select', options: ['Douce', 'Modérée', 'Intense'], default: 'Modérée' },
  ],
  note: 'Un journal régulier aide à voir la constance. Il ne remplace pas un suivi médical ou un programme personnalisé.',
});

/* ============================ Journal de bien-être ======================= */

const MOODS = [
  { value: '1', label: 'Très bas', emoji: '😞' },
  { value: '2', label: 'Bas', emoji: '🙁' },
  { value: '3', label: 'Neutre', emoji: '😐' },
  { value: '4', label: 'Bien', emoji: '🙂' },
  { value: '5', label: 'Très bien', emoji: '😄' },
];

const journalBienEtre = {
  id: 'journal-bien-etre',
  title: 'Journal de bien-être',
  category: 'Santé & bien-être',
  icon: 'HeartPulse',
  accent: 'red',
  description: 'Notez votre humeur et votre énergie pour prendre du recul sur votre semaine.',
  keywords: ['bien-être', 'humeur', 'émotion', 'énergie', 'journal', 'santé mentale', 'suivi', 'moral'],
  render() {
    return `
      <div class="health-stack">
        <form class="health-form" id="mood-form" autocomplete="off">
          <div class="field-row field-row--3">
            <div class="field"><label for="mood-date">Date</label><input class="input" id="mood-date" type="date" /></div>
            <div class="field"><label for="mood-level">Humeur</label><div class="select-wrap"><select class="select" id="mood-level">${MOODS.map((mood) => `<option value="${mood.value}"${mood.value === '4' ? ' selected' : ''}>${mood.emoji} ${mood.label}</option>`).join('')}</select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="mood-energy">Énergie</label><div class="select-wrap"><select class="select" id="mood-energy">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === 3 ? ' selected' : ''}>${n}/5</option>`).join('')}</select>${icon('ChevronDown')}</div></div>
          </div>
          <div class="field"><label for="mood-note">Note du jour <span class="label-optional">facultative</span></label><textarea class="textarea" id="mood-note" rows="3" placeholder="Ce qui a marqué la journée…"></textarea></div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter au journal</span></button>
        </form>
        <div class="stat-grid" id="mood-stats"></div>
        <div class="health-list" id="mood-list"></div>
        <div class="health-footer"><button type="button" class="text-btn" id="mood-clear">${icon('Trash2')}<span>Tout effacer</span></button></div>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:journal-bien-etre:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let entries = readJSON(key, []);
    if (!Array.isArray(entries)) entries = [];
    $('mood-date').value = todayISO();

    function paint() {
      const avgMood = entries.length ? entries.reduce((sum, entry) => sum + Number(entry.mood || 0), 0) / entries.length : 0;
      const avgEnergy = entries.length ? entries.reduce((sum, entry) => sum + Number(entry.energy || 0), 0) / entries.length : 0;
      $('mood-stats').innerHTML = `
        <div class="stat-tile"><strong>${entries.length}</strong><span>Jours notés</span></div>
        <div class="stat-tile"><strong>${entries.length ? `${fmtFlex(avgMood, 1)}/5` : '—'}</strong><span>Humeur moyenne</span></div>
        <div class="stat-tile"><strong>${entries.length ? `${fmtFlex(avgEnergy, 1)}/5` : '—'}</strong><span>Énergie moyenne</span></div>`;
      $('mood-list').innerHTML = entries.length
        ? entries.map((entry) => {
            const mood = MOODS.find((m) => m.value === String(entry.mood)) || MOODS[2];
            return `<article class="health-entry health-entry--mood">
              <div class="health-entry__main">
                <strong>${mood.emoji} ${escapeHtml(entry.date)}</strong>
                <span>${escapeHtml(mood.label)} · énergie ${escapeHtml(String(entry.energy))}/5</span>
                ${entry.note ? `<p>${escapeHtml(entry.note)}</p>` : ''}
              </div>
              <button type="button" class="tracker-del" data-delete="${escapeHtml(entry.id)}" aria-label="Supprimer cette entrée" title="Supprimer">${icon('X')}</button>
            </article>`;
          }).join('')
        : '<p class="tracker-empty">Aucune entrée pour l’instant.</p>';
      $('mood-list').querySelectorAll('[data-delete]').forEach((btn) => {
        btn.addEventListener('click', () => {
          entries = entries.filter((entry) => entry.id !== btn.dataset.delete);
          writeJSON(key, entries);
          paint();
        });
      });
    }

    $('mood-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const date = $('mood-date').value;
      if (!date) {
        showToast('Choisissez une date.');
        return;
      }
      entries.unshift({ id: uid('mood'), date, mood: Number($('mood-level').value), energy: Number($('mood-energy').value), note: $('mood-note').value.trim() });
      $('mood-note').value = '';
      writeJSON(key, entries);
      paint();
      showToast('Journée ajoutée au journal.');
    });
    $('mood-clear').addEventListener('click', () => {
      entries = [];
      writeJSON(key, entries);
      paint();
      showToast('Journal effacé.');
    });
    paint();
  },
};

/* ============================ Minuteur de méditation ==================== */

const minuteurMeditation = {
  id: 'minuteur-meditation',
  title: 'Minuteur de méditation',
  category: 'Santé & bien-être',
  icon: 'Brain',
  accent: 'blue',
  description: 'Une pause guidée par le temps, avec une cloche douce à la fin.',
  keywords: ['méditation', 'meditation', 'minuteur', 'calme', 'respiration', 'pleine conscience', 'pause', 'relaxation'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <span class="field-label" id="med-duration-label">Durée de la pause</span>
            <div class="pill-group" role="group" aria-labelledby="med-duration-label">
              ${[3, 5, 10, 20].map((minutes) => `<button type="button" class="pill${minutes === 5 ? ' is-active' : ''}" data-med-min="${minutes}" aria-pressed="${minutes === 5}">${minutes} min</button>`).join('')}
            </div>
          </div>
          <div class="health-actions">
            <button type="button" class="btn btn--ink" data-med="start">${icon('Play')}<span>Démarrer</span></button>
            <button type="button" class="btn btn--ghost" data-med="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <div class="note">${icon('Info')}<p>Asseyez-vous confortablement, laissez le souffle trouver son rythme. Ce minuteur est une aide à la pause, pas un soin médical.</p></div>
        </div>
        <aside class="result-card health-counter" aria-live="polite">
          <div class="result-head"><span class="result-label">Méditation</span><span class="health-counter__icon">${icon('Brain')}</span></div>
          <div class="meditation-ring" id="med-ring" style="--progress:0"><div class="meditation-ring__inner"><span class="health-big" id="med-time">05:00</span><small id="med-status">Prêt</small></div></div>
          <div class="health-actions">
            <button type="button" class="btn btn--ghost" data-med="sound">${icon('Volume2')}<span>Cloche</span></button>
          </div>
          <div class="breakdown" id="med-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const timeEl = $('med-time');
    const statusEl = $('med-status');
    const ring = $('med-ring');
    const startBtn = root.querySelector('[data-med="start"]');
    let duration = 5 * 60;
    let remaining = duration;
    let running = false;
    let finished = false;
    let timer = null;

    function paint() {
      timeEl.textContent = formatClock(remaining);
      statusEl.textContent = finished ? 'Terminé' : running ? 'En cours' : remaining === duration ? 'Prêt' : 'En pause';
      const pct = duration > 0 ? Math.max(0, Math.min(100, ((duration - remaining) / duration) * 100)) : 0;
      ring.style.setProperty('--progress', String(pct));
      startBtn.innerHTML = running ? `${icon('Pause')}<span>Pause</span>` : `${icon('Play')}<span>${remaining < duration ? 'Reprendre' : 'Démarrer'}</span>`;
      $('med-breakdown').innerHTML = breakdownRows([
        ['Durée choisie', `${Math.round(duration / 60)} min`],
        ['Temps restant', formatClock(remaining)],
        ['Progression', `${Math.round(pct)} %`, true],
      ]);
    }

    function selectDuration(minutes) {
      if (running) return;
      duration = minutes * 60;
      remaining = duration;
      finished = false;
      root.querySelectorAll('[data-med-min]').forEach((btn) => {
        const active = Number(btn.dataset.medMin) === minutes;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      paint();
    }

    function toggle() {
      if (running) {
        running = false;
        clearInterval(timer);
        timer = null;
        paint();
        return;
      }
      if (remaining <= 0) {
        remaining = duration;
        finished = false;
      }
      running = true;
      timer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          remaining = 0;
          running = false;
          finished = true;
          clearInterval(timer);
          timer = null;
          beep(440, 0.8);
        }
        paint();
      }, 1000);
      paint();
    }

    function reset() {
      clearInterval(timer);
      timer = null;
      running = false;
      finished = false;
      remaining = duration;
      paint();
    }

    root.querySelectorAll('[data-med-min]').forEach((btn) => {
      btn.addEventListener('click', () => selectDuration(Number(btn.dataset.medMin)));
    });
    startBtn.addEventListener('click', toggle);
    root.querySelector('[data-med="reset"]').addEventListener('click', reset);
    root.querySelector('[data-med="sound"]').addEventListener('click', () => beep(440, 0.8));
    paint();
    return () => clearInterval(timer);
  },
};

export const santeTools = [
  besoinsCaloriques,
  metabolismeBase,
  depenseEnergetique,
  hydratation,
  compteurEau,
  suiviSommeil,
  suiviActivite,
  compteurPas,
  allureCourse,
  vitesseCourse,
  distanceSportive,
  chronometreSportif,
  minuteurEntrainement,
  generateurProgrammesSportifs,
  suiviSeances,
  journalBienEtre,
  minuteurMeditation,
];
