import './maison.css';
import {
  icon, num, fmt, fmtFlex, money, escapeHtml, copyText, copyButton, breakdownRows, showToast,
} from '../lib/ui.js';
import {
  calcTool, generatorTool, textTool, fieldHTML, readFields, uid,
} from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';

const CAT = 'Maison & quotidien';
const WEEK_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const pad2 = (value) => String(value).padStart(2, '0');

/* ------------------------------ Aides locales ---------------------------- */

function localISO(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function addDaysISO(days, base = new Date()) {
  return localISO(addDays(base, days));
}

function parseLocalDate(iso) {
  if (typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function daysFromToday(iso) {
  const target = parseLocalDate(iso);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function formatDateFR(iso, { weekday = false, year = true } = {}) {
  const date = parseLocalDate(iso);
  if (!date) return '—';
  return date.toLocaleDateString('fr-FR', {
    weekday: weekday ? 'long' : undefined,
    day: 'numeric',
    month: 'long',
    year: year ? 'numeric' : undefined,
  });
}

function readRaw(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Stockage indisponible : les données restent en mémoire. */
  }
}

function seedObject(key, makeDefault) {
  const raw = readRaw(key);
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      /* On repart du modèle par défaut. */
    }
  }
  const seed = makeDefault();
  writeStore(key, seed);
  return seed;
}

/* ======================================================================== */
/* 1. Planning de ménage hebdomadaire                                       */
/* ======================================================================== */

const MENAGE_KEY = 'boussole:tool:planning-menage:v1';

function menageSeed() {
  return {
    Lundi: [
      { id: uid('mng'), text: 'Lancer une lessive', done: false },
      { id: uid('mng'), text: 'Sortir les poubelles', done: false },
    ],
    Mardi: [{ id: uid('mng'), text: 'Dépoussiérer les meubles', done: false }],
    Mercredi: [{ id: uid('mng'), text: 'Nettoyer la salle de bain', done: false }],
    Jeudi: [{ id: uid('mng'), text: 'Passer l’aspirateur', done: false }],
    Vendredi: [
      { id: uid('mng'), text: 'Ranger et compléter la liste de courses', done: false },
      { id: uid('mng'), text: 'Nettoyer la cuisine', done: false },
    ],
    Samedi: [{ id: uid('mng'), text: 'Laver les vitres ou une zone oubliée', done: false }],
    Dimanche: [{ id: uid('mng'), text: 'Préparer les repas de la semaine', done: false }],
  };
}

function loadMenage() {
  const state = seedObject(MENAGE_KEY, menageSeed);
  for (const day of WEEK_DAYS) {
    if (!Array.isArray(state[day])) state[day] = [];
    state[day] = state[day]
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({ id: String(item.id || uid('mng')), text: String(item.text || ''), done: Boolean(item.done) }))
      .filter((item) => item.text);
  }
  return state;
}

const planningMenage = {
  id: 'planning-menage',
  title: 'Planning de ménage',
  category: CAT,
  icon: 'CalendarRange',
  accent: 'blue',
  description: 'Répartissez les tâches de la maison sur la semaine et cochez-les au fil des jours.',
  keywords: ['planning', 'ménage', 'menage', 'semaine', 'tâches', 'taches', 'maison', 'organisation', 'corvées', 'nettoyage', 'hebdomadaire'],
  render() {
    return `<div class="week-planner-tool" data-menage-root></div>`;
  },
  init(root) {
    const mount = root.querySelector('[data-menage-root]');
    const state = loadMenage();

    function render() {
      let total = 0;
      let done = 0;
      for (const day of WEEK_DAYS) {
        total += state[day].length;
        done += state[day].filter((item) => item.done).length;
      }
      const pct = total ? Math.round((done / total) * 100) : 0;

      mount.innerHTML = `
        <div class="tracker__head">
          <div class="stat-grid tracker-stats">
            <div class="stat-tile"><strong>${total}</strong><span>Tâches de la semaine</span></div>
            <div class="stat-tile"><strong>${done}</strong><span>Déjà faites</span></div>
            <div class="stat-tile"><strong>${total - done}</strong><span>Restantes</span></div>
          </div>
          <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progression du ménage">
            <span style="width:${pct}%"></span>
          </div>
        </div>
        <div class="week-planner">
          ${WEEK_DAYS.map((day, dayIndex) => {
            const tasks = state[day];
            const dayDone = tasks.filter((item) => item.done).length;
            const inputId = `menage-add-${dayIndex}`;
            return `
              <section class="plan-day" aria-label="${escapeHtml(day)}">
                <div class="plan-day__head">
                  <h3>${escapeHtml(day)}</h3>
                  <span class="plan-day__count">${dayDone}/${tasks.length}</span>
                </div>
                <div class="plan-day__list">
                  ${tasks.length ? tasks.map((item) => `
                    <div class="plan-day__item${item.done ? ' is-done' : ''}" data-day="${day}" data-id="${escapeHtml(item.id)}">
                      <button type="button" class="tracker-check" role="checkbox" aria-checked="${item.done}" aria-label="${item.done ? 'Marquer comme à faire' : 'Marquer comme fait'} : ${escapeHtml(item.text)}" data-action="toggle">${item.done ? icon('Check') : ''}</button>
                      <button type="button" class="plan-day__text" data-action="toggle">${escapeHtml(item.text)}</button>
                      <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
                    </div>`).join('') : '<p class="plan-day__empty">Rien de prévu.</p>'}
                </div>
                <form class="plan-day__add" data-day="${day}" autocomplete="off">
                  <label class="sr-only" for="${inputId}">Ajouter une tâche pour ${escapeHtml(day)}</label>
                  <input class="input" id="${inputId}" type="text" maxlength="120" placeholder="Ajouter une tâche…" />
                  <button type="submit" class="btn btn--ghost btn--sm" aria-label="Ajouter pour ${escapeHtml(day)}">${icon('Plus')}</button>
                </form>
              </section>`;
          }).join('')}
        </div>
        <div class="tracker__foot">
          ${total ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
        </div>
        <p class="tracker-footnote">${icon('Info')} Votre planning est enregistré dans ce navigateur.</p>`;

      mount.querySelectorAll('.plan-day__add').forEach((form) => {
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const input = form.querySelector('input');
          const text = input.value.trim();
          if (!text) {
            showToast('Écrivez la tâche à ajouter.');
            input.focus();
            return;
          }
          state[form.dataset.day].push({ id: uid('mng'), text, done: false });
          writeStore(MENAGE_KEY, state);
          render();
        });
      });
      mount.querySelectorAll('.plan-day__item').forEach((row) => {
        const day = row.dataset.day;
        const item = state[day].find((entry) => entry.id === row.dataset.id);
        if (!item) return;
        row.querySelectorAll('[data-action="toggle"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            item.done = !item.done;
            writeStore(MENAGE_KEY, state);
            render();
          });
        });
        row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
          state[day] = state[day].filter((entry) => entry.id !== item.id);
          writeStore(MENAGE_KEY, state);
          render();
        });
      });
      mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
        for (const day of WEEK_DAYS) state[day] = [];
        writeStore(MENAGE_KEY, state);
        render();
        showToast('Planning vidé.');
      });
    }

    render();
  },
};

/* ======================================================================== */
/* 2. Tâches ménagères (liste locale)                                       */
/* ======================================================================== */

const tachesMenageres = trackerTool({
  id: 'taches-menageres',
  title: 'Tâches ménagères',
  category: CAT,
  icon: 'Sparkles',
  accent: 'red',
  description: 'Une liste de corvées prête à l’emploi, avec leur fréquence, à cocher ou à compléter.',
  keywords: ['ménage', 'menage', 'tâches', 'taches', 'ménagères', 'menageres', 'liste', 'nettoyage', 'quotidien', 'fréquence', 'maison', 'checklist'],
  mode: 'tasks',
  inputLabel: 'Ajouter une tâche ménagère',
  addLabel: 'Ajouter',
  placeholder: 'Ex. : nettoyer les miroirs…',
  totalLabel: 'Tâches',
  fields: [
    {
      id: 'frequence', label: 'Fréquence', type: 'select', default: 'Hebdomadaire',
      options: ['Quotidien', 'Hebdomadaire', 'Mensuel', 'Saisonnier'],
    },
  ],
  preset: [
    { text: 'Faire les lits', frequence: 'Quotidien' },
    { text: 'Aérer les pièces 10 minutes', frequence: 'Quotidien' },
    { text: 'Ranger la cuisine et vider l’évier', frequence: 'Quotidien' },
    { text: 'Passer un coup de balai dans les pièces de vie', frequence: 'Hebdomadaire' },
    { text: 'Dépoussiérer les meubles', frequence: 'Hebdomadaire' },
    { text: 'Nettoyer la salle de bain', frequence: 'Hebdomadaire' },
    { text: 'Aspirer les sols et les tapis', frequence: 'Hebdomadaire' },
    { text: 'Changer les draps', frequence: 'Hebdomadaire' },
    { text: 'Nettoyer le réfrigérateur', frequence: 'Mensuel' },
    { text: 'Détartrer la robinetterie et la douche', frequence: 'Mensuel' },
    { text: 'Laver les vitres', frequence: 'Mensuel' },
    { text: 'Trier les placards et jeter ce qui est périmé', frequence: 'Saisonnier' },
    { text: 'Retourner le matelas et laver les rideaux', frequence: 'Saisonnier' },
    { text: 'Nettoyer les filtres de la hotte et de la VMC', frequence: 'Saisonnier' },
  ],
  note: 'Cochez une tâche quand elle est faite, puis décochez-la pour la semaine suivante. Tout est conservé sur cet appareil.',
});

/* ======================================================================== */
/* 3. Planning de lessive                                                   */
/* ======================================================================== */

const LESSIVE_KEY = 'boussole:tool:planning-lessive:v1';

const LESSIVE_TEXTILES = {
  coton: { label: 'Coton (t-shirts, jeans, draps)', temp: 40, max: 60, program: 'Coton', essorage: 'Essorage normal (800 à 1 200 tr/min)', sechage: 'Séchage à l’air ou sèche-linge modéré' },
  synthetique: { label: 'Synthétique (polyester, viscose…)', temp: 40, max: 40, program: 'Synthétique', essorage: 'Essorage modéré (600 à 800 tr/min)', sechage: 'Étendre sur cintre pour éviter les plis' },
  delicat: { label: 'Délicat (soie, dentelle, fin)', temp: 30, max: 30, program: 'Délicat / rideau', essorage: 'Essorage doux ou sans essorage', sechage: 'Sécher à plat ou sur cintre, à l’ombre' },
  laine: { label: 'Laine et cachemire', temp: 30, max: 30, program: 'Laine / lavage à la main', essorage: 'Sans essorage ou essorage laine', sechage: 'Sécher à plat sur une serviette' },
  linge: { label: 'Linge de maison (draps, serviettes)', temp: 60, max: 60, program: 'Coton', essorage: 'Essorage normal', sechage: 'Séchage à l’air ou sèche-linge' },
  sport: { label: 'Sport et textiles techniques', temp: 30, max: 40, program: 'Sport / synthétique', essorage: 'Essorage modéré', sechage: 'Séchage à l’air, jamais de sèche-linge' },
};

const LESSIVE_COULEURS = {
  blanc: { label: 'Blanc', program: 'Coton / Blanc', conseil: 'Lavez le blanc avec le blanc, sans couleurs vives.' },
  clair: { label: 'Clair ou pastel', program: 'Couleurs / Délicat', conseil: 'Séparez des couleurs foncées pour éviter les transferts.' },
  couleur: { label: 'Couleurs vives', program: 'Couleurs', conseil: 'Retournez les vêtements et lavez à froid ou tiède pour préserver les teintes.' },
  fonce: { label: 'Foncé ou noir', program: 'Couleurs foncées', conseil: 'Utilisez une lessive pour couleurs foncées et évitez la surcharge du tambour.' },
};

const LESSIVE_SALISSURE = {
  normale: { label: 'Salissure normale', delta: 0, conseil: 'Un lavage classique suffit.' },
  taches: { label: 'Quelques taches', delta: 0, conseil: 'Prétraitez les taches avant le lavage, sans frotter trop fort.' },
  tresSale: { label: 'Très sale ou sport', delta: 10, conseil: 'Ajoutez un prélavage ou un cycle intensif, sans dépasser la température maximale du textile.' },
};

function loadLessivePlan() {
  const raw = readRaw(LESSIVE_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((lot) => lot && typeof lot === 'object' && lot.text) : [];
  } catch {
    return [];
  }
}

const planningLessive = {
  id: 'planning-lessive',
  title: 'Planning de lessive',
  category: CAT,
  icon: 'WashingMachine',
  accent: 'yellow',
  description: 'Trouvez la bonne température et le bon programme, puis gardez vos lots de linge à faire.',
  keywords: ['lessive', 'linge', 'machine', 'lavage', 'température', 'temperature', 'programme', 'textile', 'laine', 'coton', 'planning', 'maison'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="lessive-textile">Type de textile</label>
            <div class="select-wrap">
              <select class="select" id="lessive-textile">
                ${Object.entries(LESSIVE_TEXTILES).map(([id, item]) => `<option value="${id}">${escapeHtml(item.label)}</option>`).join('')}
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="lessive-couleur">Couleur</label>
              <div class="select-wrap">
                <select class="select" id="lessive-couleur">
                  ${Object.entries(LESSIVE_COULEURS).map(([id, item]) => `<option value="${id}">${escapeHtml(item.label)}</option>`).join('')}
                </select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <div class="field">
              <label for="lessive-salissure">Salissure</label>
              <div class="select-wrap">
                <select class="select" id="lessive-salissure">
                  ${Object.entries(LESSIVE_SALISSURE).map(([id, item]) => `<option value="${id}">${escapeHtml(item.label)}</option>`).join('')}
                </select>
                ${icon('ChevronDown')}
              </div>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="lessive-add">${icon('Plus')}<span>Ajouter ce lot au planning</span></button>
          <div class="note">${icon('Info')}<p>Repères indicatifs : lisez toujours l’étiquette du vêtement. Pour la laine et la soie, un programme à la main reste le plus sûr.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Température conseillée</span>${copyButton('lessive-copy')}</div>
          <div class="result-value" id="lessive-result">40 °C</div>
          <p class="result-sub" id="lessive-sub"></p>
          <div class="breakdown" id="lessive-breakdown"></div>
        </aside>
      </div>
      <div class="laundry-plan">
        <div class="laundry-plan__head">
          <div>
            <p class="section-label">${icon('ListChecks')} Mes lots de lessive</p>
            <h3>Planning enregistré</h3>
          </div>
          <span class="plan-day__count" id="lessive-plan-count">0 lot</span>
        </div>
        <div class="tracker-list" id="lessive-plan-list"></div>
        <div class="tracker__foot" id="lessive-plan-foot"></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textileSelect = $('lessive-textile');
    const couleurSelect = $('lessive-couleur');
    const salissureSelect = $('lessive-salissure');
    const result = $('lessive-result');
    const sub = $('lessive-sub');
    const breakdown = $('lessive-breakdown');
    const copyBtn = $('lessive-copy');
    const addBtn = $('lessive-add');
    const listEl = $('lessive-plan-list');
    const countEl = $('lessive-plan-count');
    const footEl = $('lessive-plan-foot');
    let lots = loadLessivePlan();
    let copyValue = '';
    let currentLot = null;

    function computeLot() {
      const textile = LESSIVE_TEXTILES[textileSelect.value] || LESSIVE_TEXTILES.coton;
      const couleur = LESSIVE_COULEURS[couleurSelect.value] || LESSIVE_COULEURS.blanc;
      const salissure = LESSIVE_SALISSURE[salissureSelect.value] || LESSIVE_SALISSURE.normale;
      let temp = textile.temp;
      if (couleurSelect.value === 'blanc' && (textileSelect.value === 'coton' || textileSelect.value === 'linge')) temp = 60;
      if (salissure.delta > 0 && !['laine', 'delicat'].includes(textileSelect.value)) {
        temp = Math.min(textile.max, temp + salissure.delta);
      }
      const program = couleur.program.startsWith('Coton') && textile.program === 'Coton' ? couleur.program : (textileSelect.value === 'linge' && couleurSelect.value === 'blanc' ? 'Coton / Blanc' : textile.program);
      const separate = couleurSelect.value === 'blanc'
        ? 'Lavez le blanc séparément des couleurs.'
        : couleurSelect.value === 'fonce'
          ? 'Lavez les foncés ensemble, et séparément des blancs.'
          : 'Gardez les couleurs proches et les textiles délicats à part.';
      return { textile, couleur, salissure, temp, program, separate };
    }

    function refresh() {
      const lot = computeLot();
      currentLot = lot;
      result.textContent = `${lot.temp} °C`;
      sub.textContent = `${lot.textile.label} · ${lot.couleur.label}`;
      const conseils = [
        lot.salissure.conseil,
        lot.couleur.conseil,
        lot.textile.sechage,
        'Ne remplissez pas le tambour à plus des trois quarts.',
      ];
      breakdown.innerHTML = breakdownRows([
        ['Programme', lot.program],
        ['Couleur', lot.couleur.label],
        ['Essorage', lot.textile.essorage],
        ['Séchage', lot.textile.sechage],
        ['Tri', lot.separate],
        ['Conseil', escapeHtml(conseils[0])],
      ]);
      copyValue = `Lessive ${lot.textile.label.toLowerCase()} · ${lot.couleur.label} : ${lot.temp} °C, programme ${lot.program}. ${lot.salissure.conseil}`;
      copyBtn.disabled = false;
    }

    function saveLots() {
      writeStore(LESSIVE_KEY, lots);
    }

    function renderPlan() {
      countEl.textContent = `${lots.length} lot${lots.length > 1 ? 's' : ''}`;
      listEl.innerHTML = lots.length
        ? lots.map((lot) => `
            <div class="tracker-item${lot.done ? ' is-done' : ''}" data-id="${escapeHtml(lot.id)}">
              <button type="button" class="tracker-check" role="checkbox" aria-checked="${lot.done}" aria-label="${lot.done ? 'Marquer comme à laver' : 'Marquer comme lavé'} : ${escapeHtml(lot.text)}" data-action="toggle">${lot.done ? icon('Check') : ''}</button>
              <div class="tracker-item__body">
                <button type="button" class="tracker-item__text" data-action="toggle">${escapeHtml(lot.text)}</button>
                <div class="tracker-item__meta"><span class="tracker-chip">${escapeHtml(lot.program)}</span><span class="tracker-chip">${escapeHtml(lot.temp)} °C</span></div>
              </div>
              <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(lot.text)}" title="Supprimer">${icon('X')}</button>
            </div>`).join('')
        : '<p class="tracker-empty">Aucun lot pour l’instant. Choisissez un textile puis ajoutez-le au planning.</p>';
      footEl.innerHTML = lots.length
        ? `<button type="button" class="text-btn" data-action="clear-done">${icon('CheckCheck')}<span>Retirer les lots lavés</span></button><button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>`
        : '';
      listEl.querySelectorAll('.tracker-item').forEach((row) => {
        const lot = lots.find((entry) => entry.id === row.dataset.id);
        if (!lot) return;
        row.querySelectorAll('[data-action="toggle"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            lot.done = !lot.done;
            saveLots();
            renderPlan();
          });
        });
        row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
          lots = lots.filter((entry) => entry.id !== lot.id);
          saveLots();
          renderPlan();
        });
      });
      footEl.querySelector('[data-action="clear-done"]')?.addEventListener('click', () => {
        lots = lots.filter((lot) => !lot.done);
        saveLots();
        renderPlan();
        showToast('Lots lavés retirés.');
      });
      footEl.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
        lots = [];
        saveLots();
        renderPlan();
        showToast('Planning de lessive vidé.');
      });
    }

    addBtn.addEventListener('click', () => {
      if (!currentLot) return;
      const text = `${currentLot.textile.label.split(' (')[0]} · ${currentLot.couleur.label}`;
      lots.unshift({
        id: uid('lot'),
        text,
        temp: currentLot.temp,
        program: currentLot.program,
        done: false,
        createdAt: Date.now(),
      });
      saveLots();
      renderPlan();
      showToast('Lot ajouté au planning.');
    });

    [textileSelect, couleurSelect, salissureSelect].forEach((select) => select.addEventListener('change', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
    renderPlan();
  },
};

/* ======================================================================== */
/* 4. Gestionnaire de repas                                                 */
/* ======================================================================== */

const REPAS_KEY = 'boussole:tool:gestionnaire-repas:v1';

function repasSeed() {
  return {
    Lundi: { dejeuner: 'Salade de lentilles, œuf mollet et feta', diner: 'Soupe de légumes et tartines au fromage frais' },
    Mardi: { dejeuner: 'Poulet grillé, taboulé de chou-fleur', diner: 'Omelette aux champignons et salade verte' },
    Mercredi: { dejeuner: 'Pâtes au pesto de roquette et tomates cerises', diner: 'Velouté de brocoli et croûtons' },
    Jeudi: { dejeuner: 'Papillote de saumon, riz et courgettes', diner: 'Galettes de sarrasin complètes' },
    Vendredi: { dejeuner: 'Dahl de lentilles corail et riz', diner: 'Pizza maison et salade croquante' },
    Samedi: { dejeuner: 'Tacos de haricots noirs, avocat et maïs', diner: 'Gratin de courgettes au chèvre' },
    Dimanche: { dejeuner: 'Rôti de poulet aux herbes et pommes de terre', diner: 'Soupe de potimarron et pain grillé' },
  };
}

function loadRepas() {
  const state = seedObject(REPAS_KEY, repasSeed);
  for (const day of WEEK_DAYS) {
    if (!state[day] || typeof state[day] !== 'object') state[day] = { dejeuner: '', diner: '' };
    state[day] = { dejeuner: String(state[day].dejeuner || ''), diner: String(state[day].diner || '') };
  }
  return state;
}

const gestionnaireRepas = {
  id: 'gestionnaire-repas',
  title: 'Gestionnaire de repas',
  category: CAT,
  icon: 'Utensils',
  accent: 'red',
  description: 'Planifiez les déjeuners et dîners de la semaine ; vos idées de menus restent enregistrées.',
  keywords: ['repas', 'menus', 'semaine', 'planning', 'déjeuner', 'diner', 'dîner', 'cuisine', 'courses', 'organisation', 'meal prep'],
  render() {
    return `<div class="meal-planner-tool" data-meal-root></div>`;
  },
  init(root) {
    const mount = root.querySelector('[data-meal-root]');
    const state = loadRepas();

    function countFilled() {
      let filled = 0;
      for (const day of WEEK_DAYS) {
        if (state[day].dejeuner.trim()) filled += 1;
        if (state[day].diner.trim()) filled += 1;
      }
      return filled;
    }

    function updateCount() {
      const filled = countFilled();
      const pct = Math.round((filled / (WEEK_DAYS.length * 2)) * 100);
      const countEl = mount.querySelector('[data-meal-count]');
      const bar = mount.querySelector('[data-meal-bar]');
      if (countEl) countEl.textContent = `${filled} repas sur ${WEEK_DAYS.length * 2}`;
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.parentElement?.setAttribute('aria-valuenow', String(pct));
      }
    }

    function render() {
      const filled = countFilled();
      const pct = Math.round((filled / (WEEK_DAYS.length * 2)) * 100);
      mount.innerHTML = `
        <div class="tracker__head">
          <div class="stat-grid tracker-stats">
            <div class="stat-tile"><strong data-meal-count>${filled} repas sur ${WEEK_DAYS.length * 2}</strong><span>Semaine planifiée</span></div>
            <div class="stat-tile"><strong>${WEEK_DAYS.length}</strong><span>Jours</span></div>
          </div>
          <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Repas planifiés">
            <span data-meal-bar style="width:${pct}%"></span>
          </div>
        </div>
        <div class="meal-week">
          ${WEEK_DAYS.map((day, index) => `
            <section class="meal-day" aria-label="${escapeHtml(day)}">
              <h3>${escapeHtml(day)}</h3>
              <div class="field">
                <label for="repas-${index}-dejeuner">Déjeuner</label>
                <input class="input" id="repas-${index}-dejeuner" data-meal-day="${day}" data-meal-slot="dejeuner" type="text" maxlength="140" autocomplete="off" placeholder="Ex. : salade complète" value="${escapeHtml(state[day].dejeuner)}" />
              </div>
              <div class="field">
                <label for="repas-${index}-diner">Dîner</label>
                <input class="input" id="repas-${index}-diner" data-meal-day="${day}" data-meal-slot="diner" type="text" maxlength="140" autocomplete="off" placeholder="Ex. : soupe et tartines" value="${escapeHtml(state[day].diner)}" />
              </div>
            </section>`).join('')}
        </div>
        <div class="tracker__foot">
          <button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>
        </div>
        <p class="tracker-footnote">${icon('Info')} Modifiez librement chaque repas : tout est enregistré sur cet appareil au fil de la frappe.</p>`;

      mount.querySelectorAll('[data-meal-day]').forEach((input) => {
        input.addEventListener('input', () => {
          state[input.dataset.mealDay][input.dataset.mealSlot] = input.value;
          writeStore(REPAS_KEY, state);
          updateCount();
        });
      });
      mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
        for (const day of WEEK_DAYS) state[day] = { dejeuner: '', diner: '' };
        writeStore(REPAS_KEY, state);
        render();
        showToast('Semaine de repas effacée.');
      });
    }

    render();
  },
};

/* ======================================================================== */
/* 5. Menus de la semaine (générateur)                                      */
/* ======================================================================== */

const MENU_BANK = [
  { name: 'Salade de quinoa aux légumes rôtis', tags: ['veg', 'ete', 'leger'] },
  { name: 'Omelette aux champignons et salade verte', tags: ['veg', 'rapide', 'eco'] },
  { name: 'Pâtes au pesto de roquette et tomates cerises', tags: ['veg', 'rapide', 'ete'] },
  { name: 'Curry de pois chiches au lait de coco et riz', tags: ['veg', 'eco', 'hiver'] },
  { name: 'Soupe de potimarron et croûtons', tags: ['veg', 'eco', 'hiver', 'leger'] },
  { name: 'Gratin de courgettes au chèvre', tags: ['veg', 'hiver'] },
  { name: 'Risotto aux petits pois', tags: ['veg', 'ete'] },
  { name: 'Tacos de haricots noirs, avocat et maïs', tags: ['veg', 'rapide', 'ete'] },
  { name: 'Dahl de lentilles corail et naan', tags: ['veg', 'eco', 'hiver'] },
  { name: 'Wok de nouilles sautées aux légumes', tags: ['veg', 'rapide', 'eco'] },
  { name: 'Galettes de sarrasin complètes', tags: ['veg', 'rapide', 'eco'] },
  { name: 'Poêlée de gnocchi, épinards et parmesan', tags: ['veg', 'rapide', 'hiver'] },
  { name: 'Chili sin carne et riz', tags: ['veg', 'eco', 'hiver'] },
  { name: 'Buddha bowl de saison', tags: ['veg', 'ete', 'leger'] },
  { name: 'Tarte fine aux légumes du soleil', tags: ['veg', 'ete'] },
  { name: 'Velouté de brocoli et tartines au fromage frais', tags: ['veg', 'hiver', 'leger'] },
  { name: 'Lasagnes de légumes', tags: ['veg', 'eco', 'hiver'] },
  { name: 'Sandwich falafel et crudités', tags: ['veg', 'rapide', 'eco', 'ete'] },
  { name: 'Pot-au-feu de légumes et pois chiches', tags: ['veg', 'eco', 'hiver'] },
  { name: 'Salade de lentilles, œuf mollet et feta', tags: ['veg', 'eco', 'ete', 'leger'] },
  { name: 'Filet de poisson pané, purée maison et haricots verts', tags: ['hiver'] },
  { name: 'Poulet rôti aux herbes et pommes de terre', tags: ['hiver'] },
  { name: 'Papillote de saumon, riz et courgettes', tags: ['rapide', 'ete', 'leger'] },
  { name: 'Spaghetti bolognaise maison', tags: ['eco', 'hiver'] },
  { name: 'Blanquette de dinde aux carottes', tags: ['hiver'] },
  { name: 'Steak haché, ratatouille et semoule', tags: ['ete'] },
  { name: 'Tajine de poulet aux citrons confits', tags: ['hiver'] },
  { name: 'Crêpes complètes jambon-fromage', tags: ['rapide', 'eco'] },
  { name: 'Salade niçoise', tags: ['ete', 'rapide', 'leger'] },
  { name: 'Poulet grillé et taboulé de chou-fleur', tags: ['ete', 'leger', 'rapide'] },
  { name: 'Hachis parmentier de bœuf', tags: ['eco', 'hiver'] },
  { name: 'Riz sauté aux crevettes et petits légumes', tags: ['rapide', 'ete', 'leger'] },
  { name: 'Côte de porc, compote de pommes et purée', tags: ['hiver'] },
  { name: 'Quiche lorraine et salade verte', tags: ['eco', 'rapide', 'hiver'] },
  { name: 'Poêlée de crevettes à l’ail et brocolis', tags: ['rapide', 'leger', 'hiver'] },
  { name: 'Soupe de poisson et croûtons à l’ail', tags: ['hiver', 'leger'] },
  { name: 'Poke bowl saumon, riz et concombre', tags: ['ete', 'leger', 'rapide'] },
  { name: 'Rôti de veau, carottes fondantes et pommes de terre', tags: ['hiver'] },
];

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const menusSemaine = generatorTool({
  id: 'menus-semaine',
  title: 'Menus de la semaine',
  category: CAT,
  icon: 'ChefHat',
  accent: 'yellow',
  description: 'Un menu équilibré sur sept jours, déjeuners et dîners compris, à régénérer ou à copier.',
  keywords: ['menus', 'menu', 'semaine', 'repas', 'planning', 'équilibré', 'equilibre', 'végétarien', 'vegetarien', 'rapide', 'petit budget', 'générateur', 'courses'],
  buttonLabel: 'Générer une semaine de menus',
  resultLabel: 'Votre menu de la semaine',
  display: 'text',
  fields: [
    {
      id: 'regime', label: 'Style de menus', type: 'select', default: 'equilibre',
      options: [
        { value: 'equilibre', label: 'Équilibré, sans contrainte' },
        { value: 'vegetarien', label: 'Végétarien' },
        { value: 'rapide', label: 'Rapide (30 minutes max)' },
        { value: 'eco', label: 'Petit budget' },
        { value: 'leger', label: 'Léger' },
      ],
    },
    {
      id: 'saison', label: 'Saison', type: 'select', default: 'toutes',
      options: [
        { value: 'toutes', label: 'Toutes saisons' },
        { value: 'ete', label: 'Printemps – été' },
        { value: 'hiver', label: 'Automne – hiver' },
      ],
    },
  ],
  note: 'Ces menus sont des suggestions. Adaptez les portions, textures et aliments à vos goûts, à vos allergies et aux restes disponibles.',
  generate(values) {
    const regime = ['equilibre', 'vegetarien', 'rapide', 'eco', 'leger'].includes(values.regime) ? values.regime : 'equilibre';
    const saison = ['toutes', 'ete', 'hiver'].includes(values.saison) ? values.saison : 'toutes';
    let pool = regime === 'equilibre' ? [...MENU_BANK] : MENU_BANK.filter((dish) => dish.tags.includes(regime));
    if (!pool.length) pool = [...MENU_BANK];
    // Les plats de saison passent devant, puis on alterne déjeuner et dîner.
    const ordered = shuffled(pool).sort((a, b) => Number(b.tags.includes(saison)) - Number(a.tags.includes(saison)));
    const picks = [];
    let index = 0;
    while (picks.length < WEEK_DAYS.length * 2) {
      const dish = ordered[index % ordered.length];
      picks.push(dish.name);
      index += 1;
      if (index % ordered.length === 0) ordered.sort(() => Math.random() - 0.5);
    }
    // Évite qu’un même plat tombe deux fois de suite le même jour.
    for (let i = 2; i < picks.length; i += 2) {
      if (picks[i] === picks[i + 1] && ordered.length > 1) {
        const alternative = ordered.find((dish) => dish.name !== picks[i]);
        if (alternative) picks[i + 1] = alternative.name;
      }
    }
    const labels = { equilibre: 'équilibré', vegetarien: 'végétarien', rapide: 'rapide', eco: 'petit budget', leger: 'léger' };
    const seasonLabels = { toutes: 'toutes saisons', ete: 'printemps – été', hiver: 'automne – hiver' };
    const lines = [
      `MENU DE LA SEMAINE — style ${labels[regime]}, ${seasonLabels[saison]}`,
      '',
    ];
    WEEK_DAYS.forEach((day, dayIndex) => {
      lines.push(day.toUpperCase());
      lines.push(`  Déjeuner : ${picks[dayIndex * 2]}`);
      lines.push(`  Dîner    : ${picks[dayIndex * 2 + 1]}`);
      lines.push('');
    });
    lines.push('Petit-déjeuner : alternez flocons d’avoine ou pain complet, un fruit de saison et une source de protéines (yaourt, œuf, fromage frais).');
    lines.push('Astuce : cuisinez une portion en plus le dimanche pour le déjeuner du lundi.');
    return {
      value: lines.join('\n'),
      sub: '7 déjeuners et 7 dîners, générés localement',
      copy: lines.join('\n'),
    };
  },
});

/* ======================================================================== */
/* 6. Portions de recette                                                   */
/* ======================================================================== */

const portionsRecettes = textTool({
  id: 'portions-recettes',
  title: 'Portions de recette',
  category: CAT,
  icon: 'CookingPot',
  accent: 'red',
  description: 'Adaptez les quantités d’une recette au nombre de convives, sans recalculer chaque ligne.',
  keywords: ['portions', 'recette', 'quantités', 'quantites', 'cuisine', 'convives', 'ingrédients', 'ingredients', 'adapter', 'proportions'],
  inputLabel: 'Ingrédients, un par ligne',
  placeholder: 'Ex. : 200 g de farine',
  defaultValue: '200 g de farine\n150 g de sucre\n3 œufs\n100 ml de lait\n1 pincée de sel',
  rows: 8,
  controls: [
    { id: 'servingsFrom', label: 'Portions de la recette', type: 'number', default: 4, min: 1, step: 1, unit: 'pers.' },
    { id: 'servingsTo', label: 'Portions souhaitées', type: 'number', default: 6, min: 1, step: 1, unit: 'pers.' },
  ],
  outputLabel: 'Recette adaptée',
  downloadExt: 'txt',
  downloadName: 'recette-adaptee',
  note: 'Les lignes sans quantité (« sel », « poivre ») restent inchangées. Vérifiez les temps de cuisson et le volume du moule après adaptation.',
  run(input, values) {
    const from = Number(values.servingsFrom);
    const to = Number(values.servingsTo);
    if (!Number.isFinite(from) || from <= 0 || !Number.isFinite(to) || to <= 0) {
      throw new Error('Indiquez un nombre de portions supérieur à 0.');
    }
    const factor = to / from;
    const lines = String(input || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return { output: '', note: 'Ajoutez les ingrédients de votre recette.' };
    const scaled = lines.map((line) => {
      const bullet = /^[-•*]\s+/.test(line) ? '• ' : '';
      const content = line.replace(/^[-•*]\s+/, '');
      const match = /^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s*(.*)$/.exec(content);
      if (!match) return `${bullet}${content}`;
      let quantity;
      if (match[1].includes('/')) {
        const [a, b] = match[1].split('/').map((part) => Number(part.trim()));
        quantity = b ? a / b : NaN;
      } else {
        quantity = num(match[1]);
      }
      if (!Number.isFinite(quantity)) return `${bullet}${content}`;
      const rest = match[2].trim();
      return `${bullet}${fmtFlex(quantity * factor, 2)}${rest ? ` ${rest}` : ''}`;
    });
    const header = `Portions : ${fmtFlex(from, 0)} → ${fmtFlex(to, 0)} (facteur × ${fmtFlex(factor, 2)})`;
    return {
      output: [header, '', ...scaled, '', 'Conseil : goûtez et ajustez l’assaisonnement en fin de préparation.'].join('\n'),
      note: 'Les quantités sont arrondies à deux décimales maximum. Pour les œufs, arrondissez à l’unité la plus proche.',
    };
  },
});

/* ======================================================================== */
/* 7. Grammes ↔ millilitres                                                 */
/* ======================================================================== */

const DENSITES = [
  { id: 'eau', label: 'Eau', density: 1 },
  { id: 'farine', label: 'Farine', density: 0.53 },
  { id: 'sucre', label: 'Sucre en poudre', density: 0.85 },
  { id: 'semoule', label: 'Semoule', density: 0.8 },
  { id: 'riz', label: 'Riz cru', density: 0.85 },
  { id: 'cacao', label: 'Cacao en poudre', density: 0.42 },
  { id: 'lait', label: 'Lait', density: 1.03 },
  { id: 'creme', label: 'Crème liquide', density: 1 },
  { id: 'huile', label: 'Huile', density: 0.92 },
  { id: 'beurre', label: 'Beurre fondu', density: 0.91 },
  { id: 'miel', label: 'Miel', density: 1.42 },
  { id: 'chapelure', label: 'Chapelure', density: 0.5 },
  { id: 'sirop', label: 'Sirop d’érable', density: 1.37 },
];

const DENSITE_OPTIONS = DENSITES.map((item) => ({ value: item.id, label: `${item.label} — ${fmt(item.density, 2)} g/ml` }));

const grammesMillilitres = calcTool({
  id: 'grammes-millilitres',
  title: 'Grammes ↔ millilitres',
  category: CAT,
  icon: 'Scale',
  accent: 'blue',
  description: 'Convertissez un poids en volume (et inversement) selon la densité de l’ingrédient.',
  keywords: ['grammes', 'millilitres', 'conversion', 'cuisine', 'ingrédient', 'ingredient', 'densité', 'densite', 'poids', 'volume', 'farine', 'sucre', 'lait', 'huile'],
  fields: [
    { id: 'ingredient', label: 'Ingrédient', type: 'select', default: 'farine', options: DENSITE_OPTIONS },
    { id: 'quantite', label: 'Quantité', type: 'number', default: 200, min: 0, step: 'any' },
    {
      id: 'unite', label: 'Unité de départ', type: 'select', default: 'g',
      options: [
        { value: 'g', label: 'Grammes (g)' },
        { value: 'ml', label: 'Millilitres (ml)' },
        { value: 'cl', label: 'Centilitres (cl)' },
      ],
    },
  ],
  note: 'Les densités sont des moyennes : elles varient selon le tassement, l’humidité et la marque. Pour la pâtisserie, pesez quand c’est possible.',
  resultLabel: 'Équivalent',
  compute(values) {
    const ingredient = DENSITES.find((item) => item.id === values.ingredient);
    const quantity = Number(values.quantite);
    if (!ingredient || !Number.isFinite(quantity) || quantity < 0) return null;
    let grams;
    let ml;
    if (values.unite === 'g') {
      grams = quantity;
      ml = quantity / ingredient.density;
    } else if (values.unite === 'ml') {
      ml = quantity;
      grams = quantity * ingredient.density;
    } else {
      ml = quantity * 10;
      grams = ml * ingredient.density;
    }
    const main = values.unite === 'g' ? `${fmtFlex(ml, 1)} ml` : `${fmtFlex(grams, 1)} g`;
    const unitLabel = values.unite === 'g' ? 'g' : values.unite === 'ml' ? 'ml' : 'cl';
    return {
      label: values.unite === 'g' ? 'Volume équivalent' : 'Poids équivalent',
      value: main,
      sub: `${fmtFlex(quantity, 2)} ${unitLabel} de ${ingredient.label.toLowerCase()} = ${main}`,
      rows: [
        ['Ingrédient', `${ingredient.label} (densité ${fmt(ingredient.density, 2)} g/ml)`],
        ['Poids', `${fmtFlex(grams, 1)} g`],
        ['Volume', `${fmtFlex(ml, 1)} ml`],
        ['Cuillères à soupe (15 ml)', fmtFlex(ml / 15, 1)],
        ['Cuillères à café (5 ml)', fmtFlex(ml / 5, 1)],
        ['Tasses (250 ml)', fmtFlex(ml / 250, 2)],
      ],
      copy: `${fmtFlex(quantity, 2)} ${unitLabel} de ${ingredient.label.toLowerCase()} = ${fmtFlex(grams, 1)} g = ${fmtFlex(ml, 1)} ml`,
    };
  },
});

/* ======================================================================== */
/* 8. Cuillères ↔ grammes                                                   */
/* ======================================================================== */

const cuilleresGrammes = calcTool({
  id: 'cuilleres-grammes',
  title: 'Cuillères ↔ grammes',
  category: CAT,
  icon: 'Soup',
  accent: 'yellow',
  description: 'Passez des cuillères aux grammes pour vos recettes, selon l’ingrédient utilisé.',
  keywords: ['cuillères', 'cuilleres', 'grammes', 'cuillère à soupe', 'cuillère à café', 'conversion', 'cuisine', 'recette', 'ingrédient', 'ingredient', 'poids', 'volume'],
  fields: [
    { id: 'ingredient', label: 'Ingrédient', type: 'select', default: 'farine', options: DENSITE_OPTIONS },
    { id: 'quantite', label: 'Quantité', type: 'number', default: 2, min: 0, step: 'any' },
    {
      id: 'unite', label: 'Unité de départ', type: 'select', default: 'tbsp',
      options: [
        { value: 'tbsp', label: 'Cuillères à soupe' },
        { value: 'tsp', label: 'Cuillères à café' },
        { value: 'ml', label: 'Millilitres (ml)' },
        { value: 'g', label: 'Grammes (g)' },
      ],
    },
  ],
  note: 'Repères : 1 cuillère à soupe = 15 ml, 1 cuillère à café = 5 ml. Une cuillère rase est plus précise qu’une cuillère bombée.',
  resultLabel: 'Poids équivalent',
  compute(values) {
    const ingredient = DENSITES.find((item) => item.id === values.ingredient);
    const quantity = Number(values.quantite);
    if (!ingredient || !Number.isFinite(quantity) || quantity < 0) return null;
    let ml;
    let grams;
    if (values.unite === 'g') {
      grams = quantity;
      ml = quantity / ingredient.density;
    } else {
      if (values.unite === 'tbsp') ml = quantity * 15;
      else if (values.unite === 'tsp') ml = quantity * 5;
      else ml = quantity;
      grams = ml * ingredient.density;
    }
    const unitLabels = { tbsp: 'c. à soupe', tsp: 'c. à café', ml: 'ml', g: 'g' };
    const main = `${fmtFlex(grams, 1)} g`;
    return {
      value: main,
      sub: `${fmtFlex(quantity, 2)} ${unitLabels[values.unite]} de ${ingredient.label.toLowerCase()} = ${main}`,
      rows: [
        ['Ingrédient', `${ingredient.label} (densité ${fmt(ingredient.density, 2)} g/ml)`],
        ['Poids', `${fmtFlex(grams, 1)} g`],
        ['Volume', `${fmtFlex(ml, 1)} ml`],
        ['Cuillères à soupe (15 ml)', fmtFlex(ml / 15, 2)],
        ['Cuillères à café (5 ml)', fmtFlex(ml / 5, 2)],
      ],
      copy: `${fmtFlex(quantity, 2)} ${unitLabels[values.unite]} de ${ingredient.label.toLowerCase()} = ${fmtFlex(grams, 1)} g (${fmtFlex(ml, 1)} ml)`,
    };
  },
});

/* ======================================================================== */
/* 9. Budget alimentaire                                                   */
/* ======================================================================== */

const budgetAlimentaire = calcTool({
  id: 'budget-alimentaire',
  title: 'Budget alimentaire',
  category: CAT,
  icon: 'Wallet',
  accent: 'blue',
  description: 'Répartissez un budget mensuel entre les courses et les repas pris à l’extérieur.',
  keywords: ['budget', 'alimentaire', 'courses', 'nourriture', 'repas', 'mensuel', 'hebdomadaire', 'économie', 'economie', 'famille', 'maison'],
  fields: [
    { id: 'budgetMensuel', label: 'Budget alimentaire mensuel', type: 'number', default: 520, min: 0, step: 10, unit: '€' },
    { id: 'personnes', label: 'Nombre de personnes', type: 'number', default: 2, min: 1, step: 1, integer: true },
    { id: 'partCourses', label: 'Part réservée aux courses', type: 'number', default: 75, min: 0, max: 100, step: 5, unit: '%' },
  ],
  note: 'Budget indicatif. Les prix varient selon les magasins, les saisons et les habitudes ; ajustez la part des courses à votre situation.',
  resultLabel: 'Budget par personne',
  compute(values) {
    const budget = Number(values.budgetMensuel);
    const people = Math.floor(Number(values.personnes));
    const share = Number(values.partCourses);
    if (!Number.isFinite(budget) || budget < 0 || !Number.isFinite(people) || people < 1 || !Number.isFinite(share) || share < 0 || share > 100) return null;
    const perPersonMonth = budget / people;
    const weeklyTotal = (budget * 12) / 52;
    const weeklyPerPerson = weeklyTotal / people;
    const dailyPerPerson = perPersonMonth / 30.44;
    const courses = (budget * share) / 100;
    const outside = budget - courses;
    return {
      value: `${money(perPersonMonth)} / mois`,
      sub: `par personne · ${money(weeklyPerPerson)} par semaine`,
      rows: [
        ['Budget mensuel total', money(budget)],
        ['Budget hebdomadaire', money(weeklyTotal)],
        ['Par personne et par jour', money(dailyPerPerson)],
        [`Courses (${fmtFlex(share, 0)} %)`, money(courses)],
        ['Repas hors domicile / extras', money(outside)],
        ['Budget mensuel par personne', money(perPersonMonth), true],
      ],
      copy: `Budget alimentaire : ${money(budget)} par mois pour ${people} personne${people > 1 ? 's' : ''}, soit ${money(perPersonMonth)} par personne et par mois (${money(weeklyPerPerson)} par semaine). Courses : ${money(courses)}, hors domicile : ${money(outside)}.`,
    };
  },
});

/* ======================================================================== */
/* 10 et 11. Frigo et dates de péremption                                   */
/* ======================================================================== */

function makeExpiryTool(config) {
  const {
    id, title, icon: iconName, accent, description, keywords, storageKey,
    nameLabel, placeholder, addLabel, withQuantity = false, defaultDays = 3,
    preset = () => [], note = '', emptyText = 'Aucun produit suivi pour l’instant.',
  } = config;

  return {
    id, title, category: CAT, icon: iconName, accent, description, keywords,
    render() {
      return `<div class="expiry-tool" data-expiry-root></div>`;
    },
    init(root) {
      const mount = root.querySelector('[data-expiry-root]');
      let items = [];

      function load() {
        const raw = readRaw(storageKey);
        if (raw === null) {
          items = preset().map((item) => ({ id: uid('exp'), ...item }));
          writeStore(storageKey, items);
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          items = Array.isArray(parsed)
            ? parsed.filter((item) => item && typeof item === 'object' && item.name && parseLocalDate(item.date))
              .map((item) => ({ id: String(item.id || uid('exp')), name: String(item.name), qty: String(item.qty || ''), date: item.date }))
            : [];
        } catch {
          items = [];
        }
      }

      function save() {
        writeStore(storageKey, items);
      }

      function statusOf(date) {
        const days = daysFromToday(date);
        if (days === null) return { label: 'Date invalide', tone: 'ink', detail: '' };
        if (days < 0) return { label: 'Périmé', tone: 'red', detail: `depuis ${Math.abs(days)} j` };
        if (days === 0) return { label: 'Aujourd’hui', tone: 'yellow', detail: 'à consommer' };
        if (days <= 3) return { label: 'Bientôt', tone: 'yellow', detail: `dans ${days} j` };
        return { label: 'OK', tone: 'blue', detail: `dans ${days} j` };
      }

      function render() {
        const sorted = [...items].sort((a, b) => (parseLocalDate(a.date)?.getTime() || Infinity) - (parseLocalDate(b.date)?.getTime() || Infinity));
        const expired = items.filter((item) => (daysFromToday(item.date) ?? 0) < 0).length;
        const soon = items.filter((item) => {
          const days = daysFromToday(item.date);
          return days !== null && days >= 0 && days <= 3;
        }).length;
        const addScope = `${id}-add`;
        const fields = [
          { id: 'name', label: nameLabel, type: 'text', placeholder, required: true },
          ...(withQuantity ? [{ id: 'qty', label: 'Quantité (facultatif)', type: 'text', placeholder: 'Ex. : 1 pot, 500 g…' }] : []),
          { id: 'date', label: 'Date de péremption', type: 'date', default: addDaysISO(defaultDays), required: true },
        ];
        mount.innerHTML = `
          <div class="tracker__head">
            <div class="stat-grid tracker-stats">
              <div class="stat-tile"><strong>${items.length}</strong><span>Produits suivis</span></div>
              <div class="stat-tile"><strong>${soon}</strong><span>À consommer vite</span></div>
              <div class="stat-tile"><strong>${expired}</strong><span>Périmés</span></div>
            </div>
          </div>
          <form class="tracker-add expiry-add" data-action="add-form" autocomplete="off">
            ${fields.map((field) => fieldHTML(addScope, field)).join('')}
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>${escapeHtml(addLabel)}</span></button>
          </form>
          <div class="tracker-list expiry-list">
            ${sorted.length ? sorted.map((item) => {
              const status = statusOf(item.date);
              return `
                <div class="tracker-item expiry-item" data-id="${escapeHtml(item.id)}">
                  <div class="tracker-item__body">
                    <span class="tracker-item__text tracker-item__text--static">${escapeHtml(item.name)}</span>
                    <div class="tracker-item__meta">
                      ${item.qty ? `<span class="tracker-chip">${escapeHtml(item.qty)}</span>` : ''}
                      <span class="tracker-chip">${escapeHtml(formatDateFR(item.date))}</span>
                    </div>
                  </div>
                  <span class="status-pill status-pill--${status.tone}">${escapeHtml(status.label)}</span>
                  <span class="expiry-days">${escapeHtml(status.detail)}</span>
                  <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.name)}" title="Supprimer">${icon('X')}</button>
                </div>`;
            }).join('') : `<p class="tracker-empty">${escapeHtml(emptyText)}</p>`}
          </div>
          <div class="tracker__foot">
            ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;

        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const values = readFields(fields, form);
          const name = String(values.name || '').trim();
          if (!name) {
            showToast('Indiquez le nom du produit.');
            return;
          }
          if (!parseLocalDate(values.date)) {
            showToast('Choisissez une date valide.');
            return;
          }
          items.push({ id: uid('exp'), name, qty: withQuantity ? String(values.qty || '').trim() : '', date: values.date });
          save();
          render();
        });
        mount.querySelectorAll('.expiry-item').forEach((row) => {
          row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((item) => item.id !== row.dataset.id);
            save();
            render();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          render();
          showToast('Liste effacée.');
        });
      }

      load();
      render();
    },
  };
}

const inventaireFrigo = makeExpiryTool({
  id: 'inventaire-frigo',
  title: 'Inventaire du frigo',
  category: CAT,
  icon: 'Snowflake',
  accent: 'blue',
  description: 'Gardez un œil sur ce qui reste dans le frigo et sur les dates à ne pas dépasser.',
  keywords: ['frigo', 'réfrigérateur', 'refrigerateur', 'inventaire', 'aliments', 'péremption', 'peremption', 'dates', 'courses', 'gaspillage', 'cuisine'],
  storageKey: 'boussole:tool:inventaire-frigo:v1',
  nameLabel: 'Aliment',
  placeholder: 'Ex. : yaourt nature',
  addLabel: 'Ajouter au frigo',
  withQuantity: true,
  defaultDays: 3,
  preset: () => [
    { name: 'Yaourt nature', qty: '4 pots', date: addDaysISO(3) },
    { name: 'Lait demi-écrémé', qty: '1 brique', date: addDaysISO(5) },
    { name: 'Épinards frais', qty: '1 sachet', date: addDaysISO(1) },
  ],
  note: 'Les dates sont enregistrées dans ce navigateur. Les exemples peuvent être supprimés : ajoutez vos propres aliments.',
  emptyText: 'Votre frigo est vide dans Boussole. Ajoutez un premier aliment.',
});

const datesPeremption = makeExpiryTool({
  id: 'dates-peremption',
  title: 'Dates de péremption',
  category: CAT,
  icon: 'CalendarClock',
  accent: 'red',
  description: 'Suivez les dates limites de vos produits et voyez tout de suite ce qu’il faut consommer.',
  keywords: ['péremption', 'peremption', 'date limite', 'DLC', 'DDM', 'produits', 'frigo', 'gaspillage', 'aliments', 'cosmétiques', 'cosmetiques'],
  storageKey: 'boussole:tool:dates-peremption:v1',
  nameLabel: 'Produit',
  placeholder: 'Ex. : lait entier',
  addLabel: 'Ajouter le produit',
  withQuantity: false,
  defaultDays: 7,
  preset: () => [
    { name: 'Lait entier', qty: '', date: addDaysISO(2) },
    { name: 'Yaourt nature', qty: '', date: addDaysISO(5) },
  ],
  note: 'Une date dépassée ne signifie pas toujours que le produit est dangereux : fiez-vous aux indications du fabricant et à vos sens. Les exemples sont modifiables.',
  emptyText: 'Aucun produit suivi. Ajoutez une date pour anticiper.',
});

/* ======================================================================== */
/* 12. Produits ménagers                                                    */
/* ======================================================================== */

const STOCK_KEY = 'boussole:tool:produits-menagers:v1';
const STOCK_CATEGORIES = ['Cuisine', 'Salle de bain', 'Lessive', 'Entretien', 'Autre'];
const STOCK_UNITS = ['unité', 'flacon', 'boîte', 'rouleau', 'litre', 'sachet'];

function stockSeed() {
  return [
    { id: uid('stock'), name: 'Liquide vaisselle', category: 'Cuisine', qty: 1, unit: 'flacon' },
    { id: uid('stock'), name: 'Lessive', category: 'Lessive', qty: 2, unit: 'flacon' },
    { id: uid('stock'), name: 'Papier toilette', category: 'Salle de bain', qty: 6, unit: 'rouleau' },
    { id: uid('stock'), name: 'Éponges', category: 'Cuisine', qty: 3, unit: 'unité' },
  ];
}

function loadStock() {
  const raw = readRaw(STOCK_KEY);
  if (raw === null) {
    const seed = stockSeed();
    writeStore(STOCK_KEY, seed);
    return seed;
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item === 'object' && item.name)
        .map((item) => ({ id: String(item.id || uid('stock')), name: String(item.name), category: STOCK_CATEGORIES.includes(item.category) ? item.category : 'Autre', qty: Math.max(0, Number(item.qty) || 0), unit: STOCK_UNITS.includes(item.unit) ? item.unit : 'unité' }))
      : [];
  } catch {
    return [];
  }
}

const produitsMenagers = {
  id: 'produits-menagers',
  title: 'Produits ménagers',
  category: CAT,
  icon: 'SprayCan',
  accent: 'yellow',
  description: 'Un inventaire simple des produits d’entretien, avec les quantités et les stocks bas.',
  keywords: ['produits', 'ménagers', 'menagers', 'inventaire', 'stock', 'lessive', 'vaisselle', 'entretien', 'maison', 'courses', 'quantité'],
  render() {
    return `<div class="stock-tool" data-stock-root></div>`;
  },
  init(root) {
    const mount = root.querySelector('[data-stock-root]');
    let items = loadStock();
    const addScope = 'stock-add';
    const addFields = [
      { id: 'name', label: 'Produit', type: 'text', placeholder: 'Ex. : nettoyant vitres', required: true },
      { id: 'category', label: 'Catégorie', type: 'select', default: 'Entretien', options: STOCK_CATEGORIES },
      { id: 'qty', label: 'Quantité', type: 'number', default: 1, min: 0, step: 1, integer: true },
      { id: 'unit', label: 'Unité', type: 'select', default: 'unité', options: STOCK_UNITS },
    ];

    function save() {
      writeStore(STOCK_KEY, items);
    }

    function render() {
      const low = items.filter((item) => item.qty <= 1).length;
      const empty = items.filter((item) => item.qty <= 0).length;
      const sorted = [...items].sort((a, b) => STOCK_CATEGORIES.indexOf(a.category) - STOCK_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name, 'fr'));
      mount.innerHTML = `
        <div class="tracker__head">
          <div class="stat-grid tracker-stats">
            <div class="stat-tile"><strong>${items.length}</strong><span>Références</span></div>
            <div class="stat-tile"><strong>${low}</strong><span>Stock bas</span></div>
            <div class="stat-tile"><strong>${empty}</strong><span>Épuisés</span></div>
          </div>
        </div>
        <form class="tracker-add stock-add" data-action="add-form" autocomplete="off">
          ${addFields.map((field) => fieldHTML(addScope, field)).join('')}
          <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        <div class="tracker-list stock-list">
          ${sorted.length ? sorted.map((item) => `
            <div class="tracker-item stock-item" data-id="${escapeHtml(item.id)}">
              <div class="tracker-item__body">
                <span class="tracker-item__text tracker-item__text--static">${escapeHtml(item.name)}</span>
                <div class="tracker-item__meta"><span class="tracker-chip">${escapeHtml(item.category)}</span>${item.qty <= 1 ? `<span class="tracker-chip stock-low">${item.qty <= 0 ? 'Épuisé' : 'Stock bas'}</span>` : ''}</div>
              </div>
              <div class="stock-qty">
                <button type="button" class="tracker-mini" data-step="-1" aria-label="Retirer un ${escapeHtml(item.unit)} de ${escapeHtml(item.name)}">${icon('Minus')}</button>
                <strong>${fmtFlex(item.qty, 0)} <small>${escapeHtml(item.unit)}</small></strong>
                <button type="button" class="tracker-mini" data-step="1" aria-label="Ajouter un ${escapeHtml(item.unit)} de ${escapeHtml(item.name)}">${icon('Plus')}</button>
              </div>
              <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.name)}" title="Supprimer">${icon('X')}</button>
            </div>`).join('') : '<p class="tracker-empty">Aucun produit ménager. Ajoutez le premier ci-dessus.</p>'}
        </div>
        <div class="tracker__foot">
          ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
        </div>
        <div class="note">${icon('Info')}<p>Inventaire local. Pensez à vérifier les produits dangereux et à les ranger hors de portée des enfants.</p></div>`;

      const form = mount.querySelector('[data-action="add-form"]');
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const values = readFields(addFields, form);
        const name = String(values.name || '').trim();
        const qty = Number(values.qty);
        if (!name) {
          showToast('Indiquez le nom du produit.');
          return;
        }
        if (!Number.isFinite(qty) || qty < 0) {
          showToast('La quantité doit être un nombre positif.');
          return;
        }
        items.push({ id: uid('stock'), name, category: values.category, qty: Math.floor(qty), unit: values.unit });
        save();
        render();
      });
      mount.querySelectorAll('.stock-item').forEach((row) => {
        const item = items.find((entry) => entry.id === row.dataset.id);
        if (!item) return;
        row.querySelectorAll('[data-step]').forEach((btn) => {
          btn.addEventListener('click', () => {
            item.qty = Math.max(0, Math.min(999, item.qty + Number(btn.dataset.step)));
            save();
            render();
          });
        });
        row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
          items = items.filter((entry) => entry.id !== item.id);
          save();
          render();
        });
      });
      mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
        items = [];
        save();
        render();
        showToast('Inventaire vidé.');
      });
    }

    render();
  },
};

/* ======================================================================== */
/* 13. Checklist de déménagement                                            */
/* ======================================================================== */

const checklistDemenagement = trackerTool({
  id: 'checklist-demenagement',
  title: 'Checklist de déménagement',
  category: CAT,
  icon: 'Truck',
  accent: 'blue',
  description: 'Les étapes d’un déménagement, de la réservation du camion au premier carton ouvert.',
  keywords: ['déménagement', 'demenagement', 'checklist', 'cartons', 'emménagement', 'emmenagement', 'organisation', 'liste', 'maison', 'préparation', 'preparation'],
  mode: 'tasks',
  inputLabel: 'Ajouter une étape',
  addLabel: 'Ajouter',
  placeholder: 'Ex. : réserver le camion…',
  totalLabel: 'Étapes',
  fields: [
    {
      id: 'phase', label: 'Moment', type: 'select', default: 'Avant',
      options: ['Avant', 'Emballage', 'Jour J', 'Après'],
    },
  ],
  preset: [
    { text: 'Trier et désencombrer pièce par pièce', phase: 'Avant' },
    { text: 'Demander des devis aux déménageurs', phase: 'Avant' },
    { text: 'Réserver le camion ou le stationnement', phase: 'Avant' },
    { text: 'Prévenir EDF, eau, internet et l’assurance', phase: 'Avant' },
    { text: 'Faire suivre le courrier et changer les adresses', phase: 'Avant' },
    { text: 'Numéroter les cartons par pièce', phase: 'Emballage' },
    { text: 'Emballer les objets fragiles et les liquides à part', phase: 'Emballage' },
    { text: 'Préparer un carton « première nuit »', phase: 'Emballage' },
    { text: 'Vider et nettoyer le réfrigérateur', phase: 'Emballage' },
    { text: 'Démonter les meubles et garder les vis dans un sachet', phase: 'Emballage' },
    { text: 'Relever les compteurs de l’ancien logement', phase: 'Jour J' },
    { text: 'Faire l’état des lieux de sortie', phase: 'Jour J' },
    { text: 'Vérifier que tous les cartons sont chargés', phase: 'Jour J' },
    { text: 'Garder les papiers importants sur soi', phase: 'Jour J' },
    { text: 'Ouvrir les compteurs et faire l’état des lieux d’entrée', phase: 'Après' },
    { text: 'Mettre à jour la carte grise, la mutuelle et la banque', phase: 'Après' },
    { text: 'Commander internet et vérifier les clés', phase: 'Après' },
  ],
  note: 'Cochez les étapes au fil de l’avancement. Vous pouvez ajouter vos propres démarches (école, médecin, syndic…).',
});

/* ======================================================================== */
/* 14. Cartons de déménagement                                              */
/* ======================================================================== */

const calculCartons = calcTool({
  id: 'calcul-cartons',
  title: 'Cartons de déménagement',
  category: CAT,
  icon: 'Package',
  accent: 'yellow',
  description: 'Estimez le nombre de cartons nécessaires pour emballer un logement.',
  keywords: ['cartons', 'déménagement', 'demenagement', 'volume', 'emballage', 'boîtes', 'boites', 'estimation', 'maison', 'calcul'],
  fields: [
    { id: 'surface', label: 'Surface du logement', type: 'number', default: 60, min: 0, step: 1, unit: 'm²' },
    { id: 'volumeConnu', label: 'Volume à emballer connu (facultatif)', type: 'number', default: 0, min: 0, step: 0.5, unit: 'm³', hint: 'Laissez 0 pour estimer à partir de la surface.' },
    { id: 'volumeCarton', label: 'Volume d’un carton', type: 'number', default: 60, min: 1, step: 5, unit: 'L' },
    { id: 'remplissage', label: 'Remplissage utile', type: 'number', default: 70, min: 10, max: 100, step: 5, unit: '%' },
    { id: 'marge', label: 'Marge de sécurité', type: 'number', default: 15, min: 0, max: 100, step: 5, unit: '%' },
  ],
  note: 'Estimation pour les objets à emballer (base de 0,06 m³ par m²), hors gros meubles. Prévoyez aussi du papier, du ruban et quelques cartons de réserve.',
  resultLabel: 'Cartons estimés',
  compute(values) {
    const surface = Number(values.surface);
    const known = Number(values.volumeConnu);
    const cartonL = Number(values.volumeCarton);
    const fill = Number(values.remplissage);
    const margin = Number(values.marge);
    if (![surface, known, cartonL, fill, margin].every(Number.isFinite) || surface < 0 || known < 0 || cartonL <= 0 || fill < 10 || fill > 100 || margin < 0) return null;
    const volume = known > 0 ? known : surface * 0.06;
    if (volume <= 0) return null;
    const usefulPerBox = (cartonL / 1000) * (fill / 100);
    const boxes = Math.ceil((volume / usefulPerBox) * (1 + margin / 100));
    return {
      value: `${fmtFlex(boxes, 0)} cartons`,
      sub: `pour environ ${fmtFlex(volume, 1)} m³ d’objets à emballer`,
      rows: [
        ['Volume à emballer', `${fmtFlex(volume, 1)} m³`],
        ['Volume utile par carton', `${fmtFlex(usefulPerBox * 1000, 0)} L`],
        ['Marge de sécurité', `${fmtFlex(margin, 0)} %`],
        ['Cartons estimés', `${fmtFlex(boxes, 0)}`, true],
      ],
      copy: `Déménagement : environ ${fmtFlex(boxes, 0)} cartons pour ${fmtFlex(volume, 1)} m³ d’objets (cartons de ${fmtFlex(cartonL, 0)} L, remplissage ${fmtFlex(fill, 0)} %, marge ${fmtFlex(margin, 0)} %).`,
    };
  },
});

/* ======================================================================== */
/* 15. Peinture                                                             */
/* ======================================================================== */

const calculPeinture = calcTool({
  id: 'calcul-peinture',
  title: 'Peinture pour une pièce',
  category: CAT,
  icon: 'PaintBucket',
  accent: 'red',
  description: 'Calculez la surface à peindre, les litres nécessaires et le nombre de pots.',
  keywords: ['peinture', 'peindre', 'murs', 'litres', 'pots', 'surface', 'travaux', 'maison', 'bricolage', 'calcul'],
  fields: [
    { id: 'longueur', label: 'Longueur de la pièce', type: 'number', default: 5, min: 0, step: 0.1, unit: 'm' },
    { id: 'largeur', label: 'Largeur de la pièce', type: 'number', default: 4, min: 0, step: 0.1, unit: 'm' },
    { id: 'hauteur', label: 'Hauteur sous plafond', type: 'number', default: 2.5, min: 0.1, step: 0.1, unit: 'm' },
    { id: 'portes', label: 'Portes', type: 'number', default: 1, min: 0, step: 1, integer: true },
    { id: 'fenetres', label: 'Fenêtres', type: 'number', default: 1, min: 0, step: 1, integer: true },
    { id: 'couches', label: 'Nombre de couches', type: 'number', default: 2, min: 1, max: 5, step: 1, integer: true },
    { id: 'rendement', label: 'Rendement de la peinture', type: 'number', default: 10, min: 1, step: 0.5, unit: 'm²/L' },
    { id: 'pot', label: 'Taille des pots', type: 'number', default: 5, min: 0.5, step: 0.5, unit: 'L' },
  ],
  note: 'Estimation hors plafond. Une porte compte pour 1,6 m² et une fenêtre pour 1,5 m². Prévoyez un peu plus pour les retouches et les murs très absorbants.',
  resultLabel: 'Peinture nécessaire',
  compute(values) {
    const l = Number(values.longueur);
    const w = Number(values.largeur);
    const h = Number(values.hauteur);
    const doors = Number(values.portes);
    const windows = Number(values.fenetres);
    const coats = Number(values.couches);
    const yieldPerL = Number(values.rendement);
    const potL = Number(values.pot);
    if (![l, w, h, doors, windows, coats, yieldPerL, potL].every(Number.isFinite) || l < 0 || w < 0 || h <= 0 || doors < 0 || windows < 0 || coats < 1 || yieldPerL <= 0 || potL <= 0) return null;
    const wallArea = 2 * (l + w) * h;
    const openings = doors * 1.6 + windows * 1.5;
    const area = Math.max(0, wallArea - openings);
    const liters = (area * coats) / yieldPerL;
    const pots = Math.ceil(liters / potL);
    return {
      value: `${fmtFlex(pots, 0)} pot${pots > 1 ? 's' : ''} de ${fmtFlex(potL, 1)} L`,
      sub: `${fmtFlex(liters, 1)} L pour ${fmtFlex(area, 1)} m² sur ${fmtFlex(coats, 0)} couche${coats > 1 ? 's' : ''}`,
      rows: [
        ['Surface des murs', `${fmtFlex(wallArea, 1)} m²`],
        ['Portes et fenêtres déduites', `${fmtFlex(openings, 1)} m²`],
        ['Surface à peindre', `${fmtFlex(area, 1)} m²`],
        ['Peinture nécessaire', `${fmtFlex(liters, 1)} L`],
        ['Pots à prévoir', `${fmtFlex(pots, 0)} × ${fmtFlex(potL, 1)} L`, true],
      ],
      copy: `Peinture : ${fmtFlex(area, 1)} m² à peindre sur ${fmtFlex(coats, 0)} couche(s), soit ${fmtFlex(liters, 1)} L et ${fmtFlex(pots, 0)} pot(s) de ${fmtFlex(potL, 1)} L.`,
    };
  },
});

/* ======================================================================== */
/* 16. Papier peint                                                         */
/* ======================================================================== */

const calculPapierPeint = calcTool({
  id: 'calcul-papier-peint',
  title: 'Papier peint',
  category: CAT,
  icon: 'Wallpaper',
  accent: 'blue',
  description: 'Estimez le nombre de rouleaux de papier peint, raccord compris.',
  keywords: ['papier peint', 'rouleaux', 'lé', 'les', 'raccord', 'murs', 'travaux', 'maison', 'bricolage', 'calcul'],
  fields: [
    { id: 'longueur', label: 'Longueur de la pièce', type: 'number', default: 5, min: 0, step: 0.1, unit: 'm' },
    { id: 'largeur', label: 'Largeur de la pièce', type: 'number', default: 4, min: 0, step: 0.1, unit: 'm' },
    { id: 'hauteur', label: 'Hauteur des murs', type: 'number', default: 2.5, min: 0.1, step: 0.1, unit: 'm' },
    { id: 'portes', label: 'Portes', type: 'number', default: 1, min: 0, step: 1, integer: true },
    { id: 'fenetres', label: 'Fenêtres', type: 'number', default: 1, min: 0, step: 1, integer: true },
    { id: 'largeurRouleau', label: 'Largeur du rouleau', type: 'number', default: 0.53, min: 0.1, step: 0.01, unit: 'm' },
    { id: 'longueurRouleau', label: 'Longueur du rouleau', type: 'number', default: 10, min: 1, step: 0.5, unit: 'm' },
    { id: 'raccord', label: 'Raccord du motif', type: 'number', default: 0.32, min: 0, step: 0.01, unit: 'm', hint: '0 pour un motif libre.' },
  ],
  note: 'Estimation simplifiée : les portes comptent pour 0,9 m de largeur et les fenêtres pour 1,2 m. Prévoyez un rouleau de réserve pour les coupes et les raccords.',
  resultLabel: 'Rouleaux nécessaires',
  compute(values) {
    const l = Number(values.longueur);
    const w = Number(values.largeur);
    const h = Number(values.hauteur);
    const doors = Number(values.portes);
    const windows = Number(values.fenetres);
    const rollW = Number(values.largeurRouleau);
    const rollL = Number(values.longueurRouleau);
    const repeat = Number(values.raccord);
    if (![l, w, h, doors, windows, rollW, rollL, repeat].every(Number.isFinite) || l < 0 || w < 0 || h <= 0 || doors < 0 || windows < 0 || rollW <= 0 || rollL <= 0 || repeat < 0) return null;
    const perimeter = 2 * (l + w);
    const effective = Math.max(0, perimeter - doors * 0.9 - windows * 1.2);
    const strips = Math.ceil(effective / rollW);
    const stripHeight = h + repeat;
    const stripsPerRoll = Math.floor(rollL / stripHeight);
    if (stripsPerRoll <= 0) return null;
    const rolls = Math.ceil(strips / stripsPerRoll);
    return {
      value: `${fmtFlex(rolls, 0)} rouleau${rolls > 1 ? 'x' : ''}`,
      sub: `${fmtFlex(strips, 0)} lés de ${fmtFlex(stripHeight, 2)} m à découper`,
      rows: [
        ['Périmètre utile', `${fmtFlex(effective, 1)} m`],
        ['Lés nécessaires', `${fmtFlex(strips, 0)}`],
        ['Lés par rouleau', `${fmtFlex(stripsPerRoll, 0)}`],
        ['Rouleaux à prévoir', `${fmtFlex(rolls, 0)}`, true],
      ],
      copy: `Papier peint : ${fmtFlex(rolls, 0)} rouleau(x) de ${fmtFlex(rollW, 2)} m × ${fmtFlex(rollL, 1)} m pour ${fmtFlex(strips, 0)} lés (raccord ${fmtFlex(repeat, 2)} m).`,
    };
  },
});

/* ======================================================================== */
/* 17. Carrelage                                                            */
/* ======================================================================== */

const calculCarrelage = calcTool({
  id: 'calcul-carrelage',
  title: 'Carrelage',
  category: CAT,
  icon: 'Grid3x3',
  accent: 'yellow',
  description: 'Calculez le nombre de carreaux et de boîtes, chutes comprises.',
  keywords: ['carrelage', 'carreaux', 'boîtes', 'boites', 'surface', 'chutes', 'travaux', 'maison', 'bricolage', 'calcul'],
  fields: [
    { id: 'longueur', label: 'Longueur de la pièce', type: 'number', default: 4, min: 0, step: 0.1, unit: 'm' },
    { id: 'largeur', label: 'Largeur de la pièce', type: 'number', default: 3, min: 0, step: 0.1, unit: 'm' },
    { id: 'surfaceConnue', label: 'Surface connue (facultatif)', type: 'number', default: 0, min: 0, step: 0.1, unit: 'm²', hint: 'Laissez 0 pour calculer longueur × largeur.' },
    { id: 'carreauLong', label: 'Longueur d’un carreau', type: 'number', default: 30, min: 1, step: 1, unit: 'cm' },
    { id: 'carreauLarg', label: 'Largeur d’un carreau', type: 'number', default: 30, min: 1, step: 1, unit: 'cm' },
    { id: 'chutes', label: 'Chutes et coupes', type: 'number', default: 10, min: 0, max: 50, step: 1, unit: '%' },
    { id: 'parBoite', label: 'Carreaux par boîte', type: 'number', default: 10, min: 1, step: 1, integer: true },
  ],
  note: 'Prévoyez toujours quelques carreaux de réserve pour les coupes et les remplacements futurs. Vérifiez le calepinage avec votre carreleur.',
  resultLabel: 'Carreaux nécessaires',
  compute(values) {
    const l = Number(values.longueur);
    const w = Number(values.largeur);
    const known = Number(values.surfaceConnue);
    const tileL = Number(values.carreauLong);
    const tileW = Number(values.carreauLarg);
    const waste = Number(values.chutes);
    const perBox = Number(values.parBoite);
    if (![l, w, known, tileL, tileW, waste, perBox].every(Number.isFinite) || l < 0 || w < 0 || known < 0 || tileL <= 0 || tileW <= 0 || waste < 0 || waste > 50 || perBox < 1) return null;
    const surface = known > 0 ? known : l * w;
    if (surface <= 0) return null;
    const tileArea = (tileL / 100) * (tileW / 100);
    const tiles = Math.ceil((surface * (1 + waste / 100)) / tileArea);
    const boxes = Math.ceil(tiles / perBox);
    return {
      value: `${fmtFlex(tiles, 0)} carreaux`,
      sub: `${fmtFlex(boxes, 0)} boîte${boxes > 1 ? 's' : ''} de ${fmtFlex(perBox, 0)} · ${fmtFlex(surface, 1)} m²`,
      rows: [
        ['Surface à couvrir', `${fmtFlex(surface, 1)} m²`],
        ['Surface d’un carreau', `${fmtFlex(tileArea * 10000, 0)} cm²`],
        ['Chutes prévues', `${fmtFlex(waste, 0)} %`],
        ['Carreaux nécessaires', `${fmtFlex(tiles, 0)}`],
        ['Boîtes à acheter', `${fmtFlex(boxes, 0)}`, true],
      ],
      copy: `Carrelage : ${fmtFlex(surface, 1)} m², ${fmtFlex(tiles, 0)} carreaux de ${fmtFlex(tileL, 0)} × ${fmtFlex(tileW, 0)} cm (${fmtFlex(waste, 0)} % de chutes), soit ${fmtFlex(boxes, 0)} boîte(s) de ${fmtFlex(perBox, 0)}.`,
    };
  },
});

/* ======================================================================== */
/* 18. Surface au sol                                                       */
/* ======================================================================== */

const calculSurfaceSol = calcTool({
  id: 'calcul-surface-sol',
  title: 'Surface au sol',
  category: CAT,
  icon: 'Ruler',
  accent: 'blue',
  description: 'Additionnez la surface de plusieurs pièces, y compris une pièce en L découpée en rectangles.',
  keywords: ['surface', 'sol', 'superficie', 'mètres carrés', 'metres carres', 'pièces', 'pieces', 'maison', 'travaux', 'calcul'],
  fields: [
    {
      id: 'pieces', label: 'Pièces et dimensions', type: 'textarea', rows: 6, wide: true,
      default: 'Salon : 5 × 4\nCuisine : 3,2 × 2,5\nChambre : 3,5 × 3',
      hint: 'Une ligne par pièce, au format « Nom : longueur × largeur » en mètres. Pour une pièce en L, ajoutez deux lignes.',
    },
  ],
  note: 'Les dimensions doivent être exprimées en mètres. Pour une pièce en L, découpez-la en deux rectangles et additionnez leurs surfaces.',
  resultLabel: 'Surface totale',
  compute(values) {
    const lines = String(values.pieces || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return null;
    const rows = [];
    let total = 0;
    for (const line of lines) {
      const cleaned = line.replace(/^[-•*]\s*/, '');
      const match = /^(.*?)\s*(?:[:=]|->)?\s*(\d+(?:[.,]\d+)?)\s*(?:m)?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:m)?$/i.exec(cleaned);
      if (!match) continue;
      const label = (match[1] || `Pièce ${rows.length + 1}`).replace(/[:=]\s*$/, '').trim();
      const a = num(match[2]);
      const b = num(match[3]);
      if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) continue;
      const area = a * b;
      total += area;
      rows.push([label || `Pièce ${rows.length + 1}`, `${fmt(area, 2)} m²`]);
    }
    if (!rows.length) return null;
    rows.push(['Surface totale', `${fmt(total, 2)} m²`, true]);
    return {
      value: `${fmt(total, 2)} m²`,
      sub: `${rows.length - 1} pièce${rows.length - 1 > 1 ? 's' : ''} prise${rows.length - 1 > 1 ? 's' : ''} en compte`,
      rows,
      copy: `Surface au sol : ${fmt(total, 2)} m² (${rows.slice(0, -1).map(([label, area]) => `${label} ${area}`).join(', ')}).`,
    };
  },
});

/* ======================================================================== */
/* 19. Consommation d’eau                                                   */
/* ======================================================================== */

const consommationEau = calcTool({
  id: 'consommation-eau',
  title: 'Consommation d’eau',
  category: CAT,
  icon: 'Droplets',
  accent: 'blue',
  description: 'Estimez les litres d’eau utilisés à la maison et leur coût mensuel.',
  keywords: ['eau', 'consommation', 'douche', 'bain', 'chasse d’eau', 'lessive', 'vaisselle', 'litres', 'mètres cubes', 'facture', 'maison', 'économie'],
  fields: [
    { id: 'personnes', label: 'Personnes dans le foyer', type: 'number', default: 3, min: 1, step: 1, integer: true },
    { id: 'douches', label: 'Douches par personne et par jour', type: 'number', default: 1, min: 0, step: 0.5 },
    { id: 'duree', label: 'Durée moyenne d’une douche', type: 'number', default: 8, min: 0, step: 1, unit: 'min' },
    { id: 'debit', label: 'Débit de la douche', type: 'number', default: 10, min: 1, step: 1, unit: 'L/min' },
    { id: 'chasses', label: 'Chasses par personne et par jour', type: 'number', default: 4, min: 0, step: 1 },
    { id: 'volumeChasse', label: 'Volume d’une chasse', type: 'number', default: 9, min: 1, step: 1, unit: 'L' },
    { id: 'bains', label: 'Bains par semaine', type: 'number', default: 1, min: 0, step: 1 },
    { id: 'lessives', label: 'Lessives par semaine', type: 'number', default: 3, min: 0, step: 1 },
    { id: 'vaisselle', label: 'Eau pour la vaisselle', type: 'number', default: 15, min: 0, step: 1, unit: 'L/jour' },
    { id: 'prixM3', label: 'Prix de l’eau', type: 'number', default: 4.5, min: 0, step: 0.1, unit: '€/m³' },
  ],
  note: 'Estimation : un bain compte pour 150 L et une lessive pour 50 L. Le prix de l’eau inclut souvent l’assainissement ; vérifiez votre facture.',
  resultLabel: 'Consommation estimée',
  compute(values) {
    const people = Math.floor(Number(values.personnes));
    const showers = Number(values.douches);
    const duration = Number(values.duree);
    const flow = Number(values.debit);
    const flushes = Number(values.chasses);
    const flushVolume = Number(values.volumeChasse);
    const baths = Number(values.bains);
    const laundry = Number(values.lessives);
    const dishes = Number(values.vaisselle);
    const price = Number(values.prixM3);
    if (![people, showers, duration, flow, flushes, flushVolume, baths, laundry, dishes, price].every(Number.isFinite) || people < 1 || showers < 0 || duration < 0 || flow <= 0 || flushes < 0 || flushVolume <= 0 || baths < 0 || laundry < 0 || dishes < 0 || price < 0) return null;
    const showerL = people * showers * duration * flow;
    const toiletL = people * flushes * flushVolume;
    const weeklyExtras = baths * 150 + laundry * 50;
    const daily = showerL + toiletL + dishes + weeklyExtras / 7;
    const monthlyM3 = (daily * 30.44) / 1000;
    const yearlyM3 = (daily * 365) / 1000;
    const monthlyCost = monthlyM3 * price;
    return {
      value: `${fmt(monthlyM3, 1)} m³ / mois`,
      sub: `${fmtFlex(daily, 0)} L par jour · ${money(monthlyCost)} par mois`,
      rows: [
        ['Douches', `${fmtFlex(showerL, 0)} L/jour`],
        ['Chasses d’eau', `${fmtFlex(toiletL, 0)} L/jour`],
        ['Vaisselle', `${fmtFlex(dishes, 0)} L/jour`],
        ['Bains et lessives', `${fmtFlex(weeklyExtras / 7, 0)} L/jour en moyenne`],
        ['Consommation annuelle', `${fmt(yearlyM3, 1)} m³`],
        ['Coût mensuel estimé', money(monthlyCost), true],
      ],
      copy: `Eau : environ ${fmt(monthlyM3, 1)} m³ par mois (${fmtFlex(daily, 0)} L/jour), soit ${money(monthlyCost)} par mois au prix de ${fmtFlex(price, 2)} €/m³.`,
    };
  },
});

/* ======================================================================== */
/* 20. Chauffage                                                            */
/* ======================================================================== */

const calculChauffage = calcTool({
  id: 'calcul-chauffage',
  title: 'Puissance de chauffage',
  category: CAT,
  icon: 'Heater',
  accent: 'red',
  description: 'Estimez la puissance nécessaire pour chauffer une pièce et le coût annuel indicatif.',
  keywords: ['chauffage', 'radiateur', 'puissance', 'watts', 'isolation', 'température', 'temperature', 'consommation', 'maison', 'travaux', 'calcul'],
  fields: [
    { id: 'surface', label: 'Surface à chauffer', type: 'number', default: 70, min: 1, step: 1, unit: 'm²' },
    { id: 'hauteur', label: 'Hauteur sous plafond', type: 'number', default: 2.5, min: 1, step: 0.1, unit: 'm' },
    {
      id: 'isolation', label: 'Isolation du logement', type: 'select', default: 'moyenne',
      options: [
        { value: 'bonne', label: 'Bonne (récent ou rénové)' },
        { value: 'moyenne', label: 'Moyenne' },
        { value: 'faible', label: 'Faible (logement ancien)' },
      ],
    },
    { id: 'temperature', label: 'Température visée', type: 'number', default: 20, min: 15, max: 24, step: 1, unit: '°C' },
    { id: 'heures', label: 'Chauffage par jour', type: 'number', default: 8, min: 0, max: 24, step: 1, unit: 'h' },
    { id: 'jours', label: 'Jours de chauffe par an', type: 'number', default: 180, min: 0, max: 365, step: 1, unit: 'jours' },
    { id: 'prixKwh', label: 'Prix de l’énergie', type: 'number', default: 0.25, min: 0, step: 0.01, unit: '€/kWh' },
  ],
  note: 'Estimation de dimensionnement, pas un diagnostic thermique. La puissance réelle dépend des murs, des vitres, de l’étanchéité et de la ventilation. La consommation annuelle est estimée à 55 % de la puissance maximale pour tenir compte des cycles. Faites valider une installation par un professionnel.',
  resultLabel: 'Puissance estimée',
  compute(values) {
    const surface = Number(values.surface);
    const height = Number(values.hauteur);
    const temp = Number(values.temperature);
    const hours = Number(values.heures);
    const days = Number(values.jours);
    const price = Number(values.prixKwh);
    const baseByIsolation = { bonne: 30, moyenne: 40, faible: 55 };
    const base = baseByIsolation[values.isolation] ?? 40;
    if (![surface, height, temp, hours, days, price].every(Number.isFinite) || surface <= 0 || height <= 0 || temp < 15 || temp > 24 || hours < 0 || hours > 24 || days < 0 || days > 365 || price < 0) return null;
    const volume = surface * height;
    const tempFactor = 1 + (temp - 20) * 0.07;
    const power = volume * base * tempFactor;
    const radiators = Math.ceil(power / 1500);
    const kwh = (power / 1000) * hours * days * 0.55;
    const cost = kwh * price;
    return {
      value: `${fmtFlex(power, 0)} W`,
      sub: `≈ ${fmtFlex(radiators, 0)} radiateur${radiators > 1 ? 's' : ''} de 1 500 W · ${money(cost)} par an`,
      rows: [
        ['Volume à chauffer', `${fmtFlex(volume, 1)} m³`],
        ['Besoin spécifique', `${fmtFlex(base, 0)} W/m³ (isolation ${values.isolation})`],
        ['Puissance estimée', `${fmtFlex(power, 0)} W`],
        ['Radiateurs de 1 500 W', `${fmtFlex(radiators, 0)}`],
        ['Consommation annuelle estimée', `${fmtFlex(kwh, 0)} kWh`],
        ['Coût annuel indicatif', money(cost), true],
      ],
      copy: `Chauffage : environ ${fmtFlex(power, 0)} W pour ${fmtFlex(volume, 1)} m³, soit ${fmtFlex(radiators, 0)} radiateur(s) de 1 500 W. Coût annuel indicatif : ${money(cost)}.`,
    };
  },
});

/* ======================================================================== */
/* 21. Planning d’entretien de la maison                                    */
/* ======================================================================== */

const planningEntretien = trackerTool({
  id: 'planning-entretien',
  title: 'Entretien de la maison',
  category: CAT,
  icon: 'Settings2',
  accent: 'yellow',
  description: 'Les petits entretiens qui évitent les grosses réparations, classés par fréquence.',
  keywords: ['entretien', 'maison', 'planning', 'maintenance', 'filtre', 'VMC', 'chaudière', 'radiateur', 'gouttière', 'gouttiere', 'détecteur', 'detecteur', 'checklist'],
  mode: 'tasks',
  inputLabel: 'Ajouter un entretien',
  addLabel: 'Ajouter',
  placeholder: 'Ex. : nettoyer le filtre de la hotte…',
  totalLabel: 'Entretiens',
  fields: [
    {
      id: 'frequence', label: 'Fréquence', type: 'select', default: 'Mensuel',
      options: ['Hebdomadaire', 'Mensuel', 'Saisonnier', 'Annuel'],
    },
  ],
  preset: [
    { text: 'Nettoyer les joints de la salle de bain', frequence: 'Hebdomadaire' },
    { text: 'Vérifier et nettoyer le filtre de la hotte', frequence: 'Mensuel' },
    { text: 'Tester les détecteurs de fumée', frequence: 'Mensuel' },
    { text: 'Nettoyer le filtre du lave-linge', frequence: 'Mensuel' },
    { text: 'Détartrer les robinets et la douche', frequence: 'Mensuel' },
    { text: 'Nettoyer les grilles d’aération', frequence: 'Mensuel' },
    { text: 'Purger les radiateurs', frequence: 'Saisonnier' },
    { text: 'Nettoyer les filtres de la VMC', frequence: 'Saisonnier' },
    { text: 'Vérifier les joints des fenêtres et portes', frequence: 'Saisonnier' },
    { text: 'Nettoyer les gouttières et les descentes d’eau', frequence: 'Saisonnier' },
    { text: 'Faire ramoner le conduit de cheminée', frequence: 'Annuel' },
    { text: 'Faire entretenir la chaudière', frequence: 'Annuel' },
  ],
  note: 'Ces repères sont généraux. Suivez les notices de vos appareils et les obligations locales (ramonage, chaudière, détecteurs).',
});

export const maisonTools = [
  planningMenage,
  tachesMenageres,
  planningLessive,
  gestionnaireRepas,
  menusSemaine,
  portionsRecettes,
  grammesMillilitres,
  cuilleresGrammes,
  budgetAlimentaire,
  inventaireFrigo,
  datesPeremption,
  produitsMenagers,
  checklistDemenagement,
  calculCartons,
  calculPeinture,
  calculPapierPeint,
  calculCarrelage,
  calculSurfaceSol,
  consommationEau,
  calculChauffage,
  planningEntretien,
];
