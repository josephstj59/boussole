import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';

/* --------------------------------------------------------------------------
   Boussole — Organisation
   Listes, calendriers, rappels, minuteurs et suivi. Tout est local.
-------------------------------------------------------------------------- */

const pad2 = (n) => String(n).padStart(2, '0');

const isoOf = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const todayISO = () => isoOf(new Date());

const parseISO = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
};

const addDays = (date, amount) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);

const startOfWeek = (date) => {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (copy.getDay() + 6) % 7;
  return addDays(copy, -offset);
};

const capitalize = (text) => (text ? text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1) : '');

const longDate = (iso) => {
  const date = parseISO(iso);
  if (!date) return '';
  return capitalize(new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(date));
};

const shortDate = (iso) => {
  const date = parseISO(iso);
  if (!date) return '';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
};

const monthTitle = (date) =>
  capitalize(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(date));

const uid = (prefix = 'org') => {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const parseTime = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

const formatMinutes = (minutes) => {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(safe / 60)} h ${pad2(safe % 60)}`;
};

const nextHourInput = () => {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return `${isoOf(date)}T${pad2(date.getHours())}:00`;
};

const formatReminderDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date invalide';
  return capitalize(new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(date));
};

const emptyState = (text) => `<p class="tracker-empty">${escapeHtml(text)}</p>`;

const progressBar = (percent, label = 'Progression') => `
  <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}" aria-label="${escapeHtml(label)}">
    <span style="width:${Math.max(0, Math.min(100, percent))}%"></span>
  </div>`;

/* ============================== Listes simples =========================== */

const listeTaches = trackerTool({
  id: 'liste-taches',
  title: 'Liste de tâches',
  category: 'Organisation',
  icon: 'ListTodo',
  accent: 'blue',
  description: 'Notez ce qu’il y a à faire, cochez au fil de la journée et gardez la tête légère.',
  keywords: ['tâches', 'taches', 'to-do', 'todo', 'liste', 'faire', 'organisation', 'quotidien', 'cocher'],
  mode: 'tasks',
  inputLabel: 'Nouvelle tâche',
  placeholder: 'Ex. : envoyer le colis…',
  preset: ['Appeler le dentiste', 'Préparer les documents pour demain', 'Réserver le restaurant'],
  note: 'Vos tâches restent dans ce navigateur. Elles ne sont envoyées nulle part.',
});

const gestionnaireRendezVous = trackerTool({
  id: 'gestionnaire-rendez-vous',
  title: 'Gestionnaire de rendez-vous',
  category: 'Organisation',
  icon: 'CalendarClock',
  accent: 'red',
  description: 'Gardez les rendez-vous, leur date, leur heure et le motif au même endroit.',
  keywords: ['rendez-vous', 'rdv', 'médecin', 'dentiste', 'agenda', 'date', 'heure', 'planning'],
  mode: 'tasks',
  inputLabel: 'Nouveau rendez-vous',
  placeholder: 'Ex. : contrôle chez le dentiste…',
  fields: [
    { id: 'date', label: 'Date', type: 'date', default: todayISO(), required: true },
    { id: 'time', label: 'Heure', type: 'time', default: '09:00' },
    { id: 'place', label: 'Lieu ou motif', type: 'text', placeholder: 'Ex. : cabinet du Dr Martin' },
  ],
  note: 'Les rendez-vous passés restent dans la liste jusqu’à ce que vous les supprimiez.',
});

const gestionnaireEvenements = trackerTool({
  id: 'gestionnaire-evenements',
  title: 'Gestionnaire d’événements',
  category: 'Organisation',
  icon: 'Ticket',
  accent: 'yellow',
  description: 'Anniversaires, sorties, réunions : notez les événements et leur lieu.',
  keywords: ['événement', 'evenement', 'anniversaire', 'sortie', 'réunion', 'reunion', 'invitation', 'date', 'lieu'],
  mode: 'tasks',
  inputLabel: 'Nouvel événement',
  placeholder: 'Ex. : anniversaire de Léa…',
  fields: [
    { id: 'date', label: 'Date', type: 'date', default: todayISO(), required: true },
    { id: 'time', label: 'Heure', type: 'time', default: '19:00' },
    { id: 'place', label: 'Lieu', type: 'text', placeholder: 'Ex. : chez Léa' },
  ],
});

const gestionnaireProjets = trackerTool({
  id: 'gestionnaire-projets',
  title: 'Gestionnaire de projets',
  category: 'Organisation',
  icon: 'Briefcase',
  accent: 'ink',
  description: 'Suivez l’avancement de vos projets, du premier pas à la dernière case cochée.',
  keywords: ['projet', 'projets', 'avancement', 'suivi', 'objectif', 'travail', 'organisation'],
  mode: 'progress',
  inputLabel: 'Nouveau projet',
  placeholder: 'Ex. : refaire la salle de bain…',
  currentLabel: 'Avancement actuel',
  targetLabel: 'Objectif final',
  unit: '%',
  startCurrent: 0,
  startTarget: 100,
  step: 5,
  note: 'Faites avancer un projet par pas de 5 %. La barre se remplit automatiquement.',
});

const sousTaches = {
  id: 'sous-taches',
  title: 'Tâches et sous-tâches',
  category: 'Organisation',
  icon: 'ListChecks',
  accent: 'blue',
  description: 'Découpez une grosse tâche en petites étapes cochables, sans rien perdre de vue.',
  keywords: ['sous-tâches', 'sous-taches', 'tâche', 'tache', 'étapes', 'etapes', 'checklist', 'projet'],
  render() {
    return '<div class="org-subtasks" data-subtasks-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-subtasks-root]');
    const KEY = 'boussole:org:sous-taches:v1';
    let tasks = readJSON(KEY, null);
    if (!Array.isArray(tasks)) {
      tasks = [
        {
          id: uid('task'),
          text: 'Préparer un week-end',
          done: false,
          subtasks: [
            { id: uid('sub'), text: 'Réserver le train', done: false },
            { id: uid('sub'), text: 'Trouver un hébergement', done: false },
            { id: uid('sub'), text: 'Faire la liste des affaires', done: false },
          ],
        },
      ];
      writeJSON(KEY, tasks);
    }

    const save = () => writeJSON(KEY, tasks);

    function render(focusTaskId = '') {
      const allSubs = tasks.flatMap((task) => task.subtasks || []);
      const doneSubs = allSubs.filter((sub) => sub.done).length;
      const pct = allSubs.length ? (doneSubs / allSubs.length) * 100 : 0;
      mount.innerHTML = `
        <div class="org-subtasks__head">
          <div class="stat-grid">
            <div class="stat-tile"><strong>${tasks.length}</strong><span>${tasks.length > 1 ? 'Tâches' : 'Tâche'}</span></div>
            <div class="stat-tile"><strong>${doneSubs}/${allSubs.length}</strong><span>Sous-tâches faites</span></div>
            <div class="stat-tile"><strong>${Math.round(pct)} %</strong><span>Progression</span></div>
          </div>
          ${progressBar(pct, 'Progression des sous-tâches')}
        </div>
        <form class="tracker-add" data-subtasks-add-task autocomplete="off">
          <div class="field tracker-add__main">
            <label for="subtasks-new">Nouvelle tâche</label>
            <input class="input" id="subtasks-new" data-subtasks-text type="text" placeholder="Ex. : organiser un déménagement…" maxlength="160" />
          </div>
          <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        <div class="org-subtasks__list">
          ${tasks.length ? tasks.map((task) => {
            const subs = task.subtasks || [];
            const done = subs.filter((sub) => sub.done).length;
            const taskPct = subs.length ? (done / subs.length) * 100 : task.done ? 100 : 0;
            return `
              <article class="org-task${task.done ? ' is-done' : ''}" data-task="${escapeHtml(task.id)}">
                <div class="org-task__head">
                  <button type="button" class="tracker-check" role="checkbox" aria-checked="${task.done}" aria-label="${task.done ? 'Marquer comme à faire' : 'Marquer comme fait'} : ${escapeHtml(task.text)}" data-subtasks-toggle-task>${task.done ? icon('Check') : ''}</button>
                  <div class="org-task__title">
                    <h3>${escapeHtml(task.text)}</h3>
                    <small>${subs.length ? `${done}/${subs.length} sous-tâche${subs.length > 1 ? 's' : ''}` : 'Aucune sous-tâche'}</small>
                  </div>
                  <button type="button" class="tracker-del" data-subtasks-delete-task aria-label="Supprimer la tâche : ${escapeHtml(task.text)}" title="Supprimer">${icon('X')}</button>
                </div>
                ${subs.length ? progressBar(taskPct, `Progression de ${task.text}`) : ''}
                <div class="org-task__subs">
                  ${subs.length ? subs.map((sub) => `
                    <div class="org-subtask${sub.done ? ' is-done' : ''}" data-sub="${escapeHtml(sub.id)}">
                      <button type="button" class="tracker-check" role="checkbox" aria-checked="${sub.done}" aria-label="${sub.done ? 'Marquer comme à faire' : 'Marquer comme fait'} : ${escapeHtml(sub.text)}" data-subtasks-toggle-sub>${sub.done ? icon('Check') : ''}</button>
                      <span>${escapeHtml(sub.text)}</span>
                      <button type="button" class="tracker-del" data-subtasks-delete-sub aria-label="Supprimer la sous-tâche : ${escapeHtml(sub.text)}" title="Supprimer">${icon('X')}</button>
                    </div>`).join('') : '<p class="org-subtask-empty">Découpez cette tâche en petites étapes.</p>'}
                </div>
                <form class="org-subtask-add" data-subtasks-add-sub autocomplete="off">
                  <label class="sr-only" for="subtask-${escapeHtml(task.id)}">Ajouter une sous-tâche à ${escapeHtml(task.text)}</label>
                  <input class="input" id="subtask-${escapeHtml(task.id)}" data-subtasks-sub-text type="text" placeholder="Ajouter une sous-tâche…" maxlength="160" />
                  <button type="submit" class="btn btn--ghost btn--sm" aria-label="Ajouter la sous-tâche">${icon('Plus')}</button>
                </form>
              </article>`;
          }).join('') : emptyState('Aucune tâche pour l’instant. Ajoutez la première ci-dessus.')}
        </div>
        <div class="tracker__foot">
          ${tasks.length ? `<button type="button" class="text-btn" data-subtasks-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
        </div>
        <div class="note">${icon('Info')}<p>Chaque tâche peut contenir ses propres sous-tâches. Tout est enregistré dans ce navigateur.</p></div>`;
      if (focusTaskId) {
        const taskEl = [...mount.querySelectorAll('[data-task]')].find((el) => el.dataset.task === focusTaskId);
        taskEl?.querySelector('[data-subtasks-sub-text]')?.focus();
      }
    }

    mount.addEventListener('submit', (event) => {
      const taskForm = event.target.closest('[data-subtasks-add-task]');
      if (taskForm) {
        event.preventDefault();
        const input = taskForm.querySelector('[data-subtasks-text]');
        const text = input.value.trim();
        if (!text) {
          showToast('Écrivez d’abord une tâche.');
          input.focus();
          return;
        }
        tasks.unshift({ id: uid('task'), text, done: false, subtasks: [] });
        save();
        render();
        return;
      }
      const subForm = event.target.closest('[data-subtasks-add-sub]');
      if (subForm) {
        event.preventDefault();
        const taskEl = subForm.closest('[data-task]');
        const task = tasks.find((item) => item.id === taskEl?.dataset.task);
        const input = subForm.querySelector('[data-subtasks-sub-text]');
        const text = input.value.trim();
        if (!task || !text) {
          showToast('Écrivez une sous-tâche.');
          input?.focus();
          return;
        }
        task.subtasks = task.subtasks || [];
        task.subtasks.push({ id: uid('sub'), text, done: false });
        save();
        render(task.id);
      }
    });

    mount.addEventListener('click', (event) => {
      const taskEl = event.target.closest('[data-task]');
      const task = taskEl ? tasks.find((item) => item.id === taskEl.dataset.task) : null;
      if (event.target.closest('[data-subtasks-toggle-task]') && task) {
        task.done = !task.done;
        if (Array.isArray(task.subtasks)) {
          task.subtasks = task.subtasks.map((sub) => ({ ...sub, done: task.done }));
        }
        save();
        render();
        return;
      }
      if (event.target.closest('[data-subtasks-delete-task]') && task) {
        tasks = tasks.filter((item) => item.id !== task.id);
        save();
        render();
        return;
      }
      const subEl = event.target.closest('[data-sub]');
      const sub = task && subEl ? (task.subtasks || []).find((item) => item.id === subEl.dataset.sub) : null;
      if (event.target.closest('[data-subtasks-toggle-sub]') && task && sub) {
        sub.done = !sub.done;
        if (Array.isArray(task.subtasks) && task.subtasks.length) {
          task.done = task.subtasks.every((entry) => entry.done);
        }
        save();
        render();
        return;
      }
      if (event.target.closest('[data-subtasks-delete-sub]') && task && sub) {
        task.subtasks = (task.subtasks || []).filter((item) => item.id !== sub.id);
        save();
        render();
        return;
      }
      if (event.target.closest('[data-subtasks-clear]')) {
        tasks = [];
        save();
        render();
        showToast('Tâches effacées.');
      }
    });

    render();
  },
};

const listeSouhaits = {
  id: 'liste-souhaits',
  title: 'Liste de souhaits',
  category: 'Organisation',
  icon: 'Gift',
  accent: 'red',
  description: 'Gardez les envies et leur prix, et voyez le total sans sortir la calculatrice.',
  keywords: ['souhaits', 'envies', 'cadeaux', 'achats', 'prix', 'budget', 'liste', 'anniversaire', 'noël', 'noel'],
  render() {
    return '<div class="org-wishlist" data-wishlist-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-wishlist-root]');
    const KEY = 'boussole:org:liste-souhaits:v1';
    let items = readJSON(KEY, []);
    if (!Array.isArray(items)) items = [];
    const save = () => writeJSON(KEY, items);

    function render() {
      const total = items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
      const average = items.length ? total / items.length : 0;
      mount.innerHTML = `
        <div class="stat-grid">
          <div class="stat-tile"><strong>${items.length}</strong><span>${items.length > 1 ? 'Envies' : 'Envie'}</span></div>
          <div class="stat-tile"><strong>${money(total)}</strong><span>Total estimé</span></div>
          <div class="stat-tile"><strong>${money(average)}</strong><span>Prix moyen</span></div>
        </div>
        <form class="tracker-add org-wishlist__add" data-wishlist-add autocomplete="off">
          <div class="field tracker-add__main">
            <label for="wishlist-text">Ce que vous aimeriez</label>
            <input class="input" id="wishlist-text" data-wishlist-text type="text" placeholder="Ex. : un vélo pour les balades…" maxlength="160" />
          </div>
          <div class="field">
            <label for="wishlist-price">Prix indicatif</label>
            <div class="control"><input class="input" id="wishlist-price" data-wishlist-price type="number" inputmode="decimal" min="0" step="0.01" placeholder="0,00" /><span class="control__suffix">€</span></div>
          </div>
          <div class="field">
            <label for="wishlist-link">Lien ou magasin <span class="label-optional">facultatif</span></label>
            <input class="input" id="wishlist-link" data-wishlist-link type="text" placeholder="Ex. : Decathlon" maxlength="300" />
          </div>
          <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        <div class="org-wishlist__list">
          ${items.length ? items.map((item) => {
            const link = String(item.link || '').trim();
            const safeLink = /^https?:\/\//i.test(link) ? link : '';
            return `
              <article class="org-wish${item.done ? ' is-done' : ''}" data-wish="${escapeHtml(item.id)}">
                <button type="button" class="tracker-check" role="checkbox" aria-checked="${Boolean(item.done)}" aria-label="${item.done ? 'Marquer comme à acheter' : 'Marquer comme acheté'} : ${escapeHtml(item.text)}" data-wishlist-toggle>${item.done ? icon('Check') : ''}</button>
                <div class="org-wish__body">
                  <h3>${escapeHtml(item.text)}</h3>
                  ${link ? (safeLink
                    ? `<a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link)}</a>`
                    : `<span class="org-wish__note">${escapeHtml(link)}</span>`) : ''}
                </div>
                <strong class="org-wish__price">${money(Number(item.price) || 0)}</strong>
                <button type="button" class="tracker-del" data-wishlist-delete aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
              </article>`;
          }).join('') : emptyState('Votre liste est vide. Ajoutez une première envie ci-dessus.')}
        </div>
        <div class="tracker__foot">
          ${items.length ? `<button type="button" class="text-btn" data-wishlist-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
        </div>
        <div class="note">${icon('Info')}<p>Le total est indicatif et ne comprend pas les frais de livraison. Vos souhaits restent dans ce navigateur.</p></div>`;
    }

    mount.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-wishlist-add]');
      if (!form) return;
      event.preventDefault();
      const textInput = form.querySelector('[data-wishlist-text]');
      const priceInput = form.querySelector('[data-wishlist-price]');
      const linkInput = form.querySelector('[data-wishlist-link]');
      const text = textInput.value.trim();
      const priceRaw = priceInput.value.trim();
      const price = priceRaw === '' ? 0 : num(priceRaw);
      if (!text) {
        showToast('Écrivez d’abord une envie.');
        textInput.focus();
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        showToast('Indiquez un prix positif ou laissez le champ vide.');
        priceInput.focus();
        return;
      }
      items.unshift({ id: uid('wish'), text, price, link: linkInput.value.trim(), done: false, createdAt: Date.now() });
      save();
      render();
    });

    mount.addEventListener('click', (event) => {
      if (event.target.closest('[data-wishlist-toggle]')) {
        const row = event.target.closest('[data-wish]');
        const item = items.find((entry) => entry.id === row?.dataset.wish);
        if (item) {
          item.done = !item.done;
          save();
          render();
        }
        return;
      }
      if (event.target.closest('[data-wishlist-delete]')) {
        const row = event.target.closest('[data-wish]');
        items = items.filter((item) => item.id !== row?.dataset.wish);
        save();
        render();
      }
      if (event.target.closest('[data-wishlist-clear]')) {
        items = [];
        save();
        render();
        showToast('Liste de souhaits effacée.');
      }
    });

    render();
  },
};

const listeAPlusTard = trackerTool({
  id: 'liste-a-plus-tard',
  title: 'À faire plus tard',
  category: 'Organisation',
  icon: 'Bookmark',
  accent: 'yellow',
  description: 'Une pile pour les idées et les envies qui ne sont pas urgentes, mais qu’on ne veut pas oublier.',
  keywords: ['plus tard', 'idées', 'idees', 'envies', 'articles', 'à lire', 'a lire', 'liste', 'bookmark'],
  mode: 'tasks',
  inputLabel: 'À garder pour plus tard',
  placeholder: 'Ex. : regarder ce documentaire…',
  preset: ['Regarder ce documentaire', 'Tester la recette de tarte', 'Écrire à un vieil ami', 'Trier les photos de vacances'],
});

const gestionnaireHabitudes = trackerTool({
  id: 'gestionnaire-habitudes',
  title: 'Gestionnaire d’habitudes',
  category: 'Organisation',
  icon: 'Repeat',
  accent: 'blue',
  description: 'Cochez vos habitudes jour après jour et regardez les séries se construire.',
  keywords: ['habitudes', 'routine', 'série', 'serie', 'quotidien', 'suivi', 'objectif', 'bien-être'],
  mode: 'habits',
  inputLabel: 'Nouvelle habitude',
  placeholder: 'Ex. : marcher 20 minutes…',
  preset: ['Boire 1,5 L d’eau', 'Marcher 20 minutes', 'Lire 10 pages'],
  note: 'La semaine commence le lundi. Les cases restent enregistrées pour chaque jour.',
});

const suiviObjectifs = trackerTool({
  id: 'suivi-objectifs',
  title: 'Suivi d’objectifs',
  category: 'Organisation',
  icon: 'Target',
  accent: 'red',
  description: 'Transformez une intention en objectif mesurable, puis avancez pas à pas.',
  keywords: ['objectif', 'objectifs', 'but', 'progression', 'suivi', 'pourcentage', 'motivation'],
  mode: 'progress',
  inputLabel: 'Nouvel objectif',
  placeholder: 'Ex. : mettre de côté pour les vacances…',
  currentLabel: 'Avancement actuel',
  targetLabel: 'Objectif final',
  unit: '%',
  startCurrent: 0,
  startTarget: 100,
  step: 5,
  preset: [
    { text: 'Mettre de côté pour les vacances', current: 35, target: 100 },
    { text: 'Apprendre à cuisiner 5 plats', current: 40, target: 100 },
  ],
});

const suiviRoutines = {
  id: 'suivi-routines',
  title: 'Suivi de routines',
  category: 'Organisation',
  icon: 'ListChecks',
  accent: 'yellow',
  description: 'Une routine du matin et du soir, cochée chaque jour, remise à zéro demain.',
  keywords: ['routine', 'matin', 'soir', 'habitudes', 'checklist', 'quotidien', 'organisation'],
  render() {
    return '<div class="org-routines" data-routines-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-routines-root]');
    const KEY = 'boussole:org:suivi-routines:v1';
    const PRESET = {
      matin: ['Ouvrir les volets', 'Boire un verre d’eau', 'Prendre le petit-déjeuner', 'S’habiller'],
      soir: ['Ranger le salon', 'Préparer les affaires de demain', 'Couper les écrans', 'Lire quelques pages'],
    };
    const makeItems = () => [
      ...PRESET.matin.map((text) => ({ id: uid('routine'), period: 'matin', text, done: false })),
      ...PRESET.soir.map((text) => ({ id: uid('routine'), period: 'soir', text, done: false })),
    ];
    let state = readJSON(KEY, null);
    if (!state || !Array.isArray(state.items)) {
      state = { date: todayISO(), items: makeItems() };
      writeJSON(KEY, state);
    } else if (state.date !== todayISO()) {
      state.items = state.items.map((item) => ({ ...item, done: false }));
      state.date = todayISO();
      writeJSON(KEY, state);
    }
    const save = () => writeJSON(KEY, state);

    function render() {
      const total = state.items.length;
      const done = state.items.filter((item) => item.done).length;
      const pct = total ? (done / total) * 100 : 0;
      const periodBlock = (period, title, subtitle) => {
        const items = state.items.filter((item) => item.period === period);
        return `
          <section class="org-routine-col org-routine-col--${period}">
            <div class="org-routine-col__head">
              <div>
                <h3>${title}</h3>
                <small>${subtitle}</small>
              </div>
              <span class="status-pill status-pill--${period === 'matin' ? 'yellow' : 'blue'}">${items.filter((item) => item.done).length}/${items.length}</span>
            </div>
            <div class="org-routine-list">
              ${items.length ? items.map((item) => `
                <div class="org-routine-item${item.done ? ' is-done' : ''}" data-routine="${escapeHtml(item.id)}">
                  <button type="button" class="tracker-check" role="checkbox" aria-checked="${item.done}" aria-label="${item.done ? 'Décocher' : 'Cocher'} : ${escapeHtml(item.text)}" data-routine-toggle>${item.done ? icon('Check') : ''}</button>
                  <span>${escapeHtml(item.text)}</span>
                  <button type="button" class="tracker-del" data-routine-delete aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
                </div>`).join('') : emptyState('Aucun geste pour ce moment.')}
            </div>
            <form class="org-routine-add" data-routine-add="${period}" autocomplete="off">
              <label class="sr-only" for="routine-${period}">Ajouter un geste à la routine du ${period}</label>
              <input class="input" id="routine-${period}" data-routine-text type="text" placeholder="Ajouter un geste…" maxlength="120" />
              <button type="submit" class="btn btn--ghost btn--sm" aria-label="Ajouter à la routine du ${period}">${icon('Plus')}</button>
            </form>
          </section>`;
      };
      mount.innerHTML = `
        <div class="stat-grid">
          <div class="stat-tile"><strong>${done}/${total}</strong><span>Gestes faits</span></div>
          <div class="stat-tile"><strong>${Math.round(pct)} %</strong><span>Routine du jour</span></div>
          <div class="stat-tile"><strong>${state.date === todayISO() ? 'Aujourd’hui' : shortDate(state.date)}</strong><span>Journée</span></div>
        </div>
        ${progressBar(pct, 'Progression de la routine')}
        <div class="org-routine-grid">
          ${periodBlock('matin', 'Le matin', 'Pour démarrer sans courir')}
          ${periodBlock('soir', 'Le soir', 'Pour fermer la journée')}
        </div>
        <div class="tracker__foot">
          <button type="button" class="text-btn" data-routine-reset>${icon('RotateCcw')}<span>Réinitialiser la journée</span></button>
        </div>
        <div class="note">${icon('Info')}<p>La routine se remet à zéro automatiquement au prochain jour. Vos gestes personnalisés restent enregistrés.</p></div>`;
    }

    mount.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-routine-add]');
      if (!form) return;
      event.preventDefault();
      const input = form.querySelector('[data-routine-text]');
      const text = input.value.trim();
      if (!text) {
        showToast('Écrivez d’abord un geste.');
        input.focus();
        return;
      }
      state.items.push({ id: uid('routine'), period: form.dataset.routineAdd, text, done: false });
      save();
      render();
    });

    mount.addEventListener('click', (event) => {
      const row = event.target.closest('[data-routine]');
      const item = row ? state.items.find((entry) => entry.id === row.dataset.routine) : null;
      if (event.target.closest('[data-routine-toggle]') && item) {
        item.done = !item.done;
        save();
        render();
        return;
      }
      if (event.target.closest('[data-routine-delete]') && item) {
        state.items = state.items.filter((entry) => entry.id !== item.id);
        save();
        render();
        return;
      }
      if (event.target.closest('[data-routine-reset]')) {
        state.items = state.items.map((entry) => ({ ...entry, done: false }));
        state.date = todayISO();
        save();
        render();
        showToast('Routine réinitialisée pour aujourd’hui.');
      }
    });

    render();
  },
};

const objectifsQuotidiens = {
  id: 'objectifs-quotidiens',
  title: 'Objectifs quotidiens',
  category: 'Organisation',
  icon: 'CheckCheck',
  accent: 'blue',
  description: 'Trois ou quatre petites victoires par jour, avec une liste propre à chaque date.',
  keywords: ['objectifs', 'quotidien', 'jour', 'checklist', 'habitudes', 'routine', 'quotidienne'],
  render() {
    return '<div class="org-daily" data-daily-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-daily-root]');
    const KEY = 'boussole:org:objectifs-quotidiens:v1';
    const PRESET = ['Boire 6 verres d’eau', 'Marcher 20 minutes', 'Ranger 10 minutes', 'Noter une chose positive'];
    let data = readJSON(KEY, {});
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    let selected = todayISO();

    const ensureDay = (iso) => {
      if (!Array.isArray(data[iso])) {
        data[iso] = PRESET.map((text) => ({ id: uid('daily'), text, done: false }));
        writeJSON(KEY, data);
      }
      return data[iso];
    };

    const save = () => writeJSON(KEY, data);

    function render() {
      const items = ensureDay(selected);
      const done = items.filter((item) => item.done).length;
      const pct = items.length ? (done / items.length) * 100 : 0;
      const isToday = selected === todayISO();
      mount.innerHTML = `
        <div class="org-daybar">
          <button type="button" class="org-icon-btn" data-daily-nav="-1" aria-label="Jour précédent" title="Jour précédent">${icon('ChevronLeft')}</button>
          <div class="org-daybar__center">
            <strong>${escapeHtml(isToday ? 'Aujourd’hui' : shortDate(selected))}</strong>
            <small>${escapeHtml(longDate(selected))}</small>
          </div>
          <button type="button" class="org-icon-btn" data-daily-nav="1" aria-label="Jour suivant" title="Jour suivant">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-daily-today${isToday ? ' disabled' : ''}>Aujourd’hui</button>
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${done}/${items.length}</strong><span>Objectifs cochés</span></div>
          <div class="stat-tile"><strong>${Math.round(pct)} %</strong><span>Journée</span></div>
          <div class="stat-tile"><strong>${items.length - done}</strong><span>Encore à faire</span></div>
        </div>
        ${progressBar(pct, 'Progression des objectifs du jour')}
        <form class="tracker-add" data-daily-add autocomplete="off">
          <div class="field tracker-add__main">
            <label for="daily-new">Nouvel objectif pour ce jour</label>
            <input class="input" id="daily-new" data-daily-text type="text" placeholder="Ex. : appeler un proche…" maxlength="140" />
          </div>
          <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        <div class="tracker-list">
          ${items.length ? items.map((item) => `
            <div class="tracker-item${item.done ? ' is-done' : ''}" data-daily="${escapeHtml(item.id)}">
              <button type="button" class="tracker-check" role="checkbox" aria-checked="${item.done}" aria-label="${item.done ? 'Décocher' : 'Cocher'} : ${escapeHtml(item.text)}" data-daily-toggle>${item.done ? icon('Check') : ''}</button>
              <div class="tracker-item__body"><span class="tracker-item__text tracker-item__text--static">${escapeHtml(item.text)}</span></div>
              <button type="button" class="tracker-del" data-daily-delete aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
            </div>`).join('') : emptyState('Aucun objectif pour cette date. Ajoutez-en un ci-dessus.')}
        </div>
        <div class="tracker__foot">
          ${done ? `<button type="button" class="text-btn" data-daily-uncheck>${icon('RotateCcw')}<span>Tout décocher</span></button>` : ''}
        </div>
        <div class="note">${icon('Info')}<p>Chaque date garde sa propre liste. Revenez demain : une nouvelle journée commence avec ses objectifs.</p></div>`;
    }

    mount.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-daily-add]');
      if (!form) return;
      event.preventDefault();
      const input = form.querySelector('[data-daily-text]');
      const text = input.value.trim();
      if (!text) {
        showToast('Écrivez d’abord un objectif.');
        input.focus();
        return;
      }
      ensureDay(selected).push({ id: uid('daily'), text, done: false });
      save();
      render();
    });

    mount.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-daily-nav]');
      if (nav) {
        const date = parseISO(selected) || new Date();
        selected = isoOf(addDays(date, Number(nav.dataset.dailyNav)));
        render();
        return;
      }
      if (event.target.closest('[data-daily-today]')) {
        selected = todayISO();
        render();
        return;
      }
      const row = event.target.closest('[data-daily]');
      const items = data[selected] || [];
      const item = row ? items.find((entry) => entry.id === row.dataset.daily) : null;
      if (event.target.closest('[data-daily-toggle]') && item) {
        item.done = !item.done;
        save();
        render();
        return;
      }
      if (event.target.closest('[data-daily-delete]') && item) {
        data[selected] = items.filter((entry) => entry.id !== item.id);
        save();
        render();
        return;
      }
      if (event.target.closest('[data-daily-uncheck]')) {
        data[selected] = items.map((entry) => ({ ...entry, done: false }));
        save();
        render();
      }
    });

    render();
  },
};

/* ============================== Calendrier mensuel ======================= */

const calendrierMensuel = {
  id: 'calendrier-mensuel',
  title: 'Calendrier mensuel',
  category: 'Organisation',
  icon: 'CalendarDays',
  accent: 'red',
  description: 'Un calendrier du mois avec une note par jour, pour ne plus oublier les petites choses.',
  keywords: ['calendrier', 'mois', 'date', 'agenda', 'notes', 'anniversaire', 'planning', 'jour'],
  render() {
    return '<div class="org-calendar" data-calendar-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-calendar-root]');
    const KEY = 'boussole:org:calendrier-mensuel:v1';
    let notes = readJSON(KEY, {});
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) notes = {};
    let view = new Date();
    view = new Date(view.getFullYear(), view.getMonth(), 1);
    let selected = todayISO();

    const save = () => writeJSON(KEY, notes);
    const noteFor = (iso) => String(notes[iso] || '');

    function render() {
      const year = view.getFullYear();
      const month = view.getMonth();
      const first = new Date(year, month, 1);
      const start = addDays(first, -((first.getDay() + 6) % 7));
      const days = Array.from({ length: 42 }, (_, index) => addDays(start, index));
      const selectedNote = noteFor(selected);
      const annotated = Object.values(notes).filter((value) => String(value || '').trim()).length;
      mount.innerHTML = `
        <div class="org-calendar__toolbar">
          <button type="button" class="org-icon-btn" data-calendar-nav="-1" aria-label="Mois précédent" title="Mois précédent">${icon('ChevronLeft')}</button>
          <div class="org-calendar__title">
            <h3>${escapeHtml(monthTitle(view))}</h3>
            <small data-calendar-count>${annotated} jour${annotated > 1 ? 's' : ''} annoté${annotated > 1 ? 's' : ''}</small>
          </div>
          <button type="button" class="org-icon-btn" data-calendar-nav="1" aria-label="Mois suivant" title="Mois suivant">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-calendar-today>Aujourd’hui</button>
        </div>
        <div class="org-calendar__weekdays" aria-hidden="true">
          ${['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((day) => `<span>${day}</span>`).join('')}
        </div>
        <div class="org-calendar__grid" role="grid" aria-label="Calendrier de ${escapeHtml(monthTitle(view))}">
          ${days.map((date) => {
            const iso = isoOf(date);
            const outside = date.getMonth() !== month;
            const hasNote = Boolean(noteFor(iso).trim());
            const isToday = iso === todayISO();
            const isSelected = iso === selected;
            return `<button type="button" class="org-calendar__day${outside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${hasNote ? ' has-note' : ''}" role="gridcell" data-calendar-day="${iso}" aria-label="${escapeHtml(longDate(iso))}${hasNote ? ', note enregistrée' : ''}" aria-pressed="${isSelected}">
              <span>${date.getDate()}</span>
              ${hasNote ? '<i aria-hidden="true"></i>' : ''}
            </button>`;
          }).join('')}
        </div>
        <section class="org-calendar__editor" aria-labelledby="calendar-editor-title">
          <div class="org-calendar__editor-head">
            <div>
              <p class="kicker">NOTE DU JOUR</p>
              <h3 id="calendar-editor-title">${escapeHtml(longDate(selected))}</h3>
            </div>
            ${selectedNote ? `<button type="button" class="text-btn" data-calendar-clear>${icon('Trash2')}<span>Effacer</span></button>` : ''}
          </div>
          <label class="sr-only" for="calendar-note">Note pour le ${escapeHtml(longDate(selected))}</label>
          <textarea class="textarea" id="calendar-note" data-calendar-note rows="4" placeholder="Un rendez-vous, une idée, un souvenir…">${escapeHtml(selectedNote)}</textarea>
          <div class="org-calendar__editor-foot">
            <span class="hint">Une note par jour, enregistrée automatiquement.</span>
            <span class="org-save-status" data-calendar-status aria-live="polite">${selectedNote ? 'Enregistrée localement' : ''}</span>
          </div>
        </section>`;
    }

    mount.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-calendar-nav]');
      if (nav) {
        view = new Date(view.getFullYear(), view.getMonth() + Number(nav.dataset.calendarNav), 1);
        render();
        return;
      }
      if (event.target.closest('[data-calendar-today]')) {
        const now = new Date();
        view = new Date(now.getFullYear(), now.getMonth(), 1);
        selected = todayISO();
        render();
        return;
      }
      const day = event.target.closest('[data-calendar-day]');
      if (day) {
        selected = day.dataset.calendarDay;
        const date = parseISO(selected);
        if (date && (date.getMonth() !== view.getMonth() || date.getFullYear() !== view.getFullYear())) {
          view = new Date(date.getFullYear(), date.getMonth(), 1);
        }
        render();
        return;
      }
      if (event.target.closest('[data-calendar-clear]')) {
        delete notes[selected];
        save();
        render();
        showToast('Note effacée.');
      }
    });

    mount.addEventListener('input', (event) => {
      if (!event.target.matches('[data-calendar-note]')) return;
      const iso = selected;
      const value = event.target.value;
      if (value.trim()) notes[iso] = value;
      else delete notes[iso];
      save();
      const status = mount.querySelector('[data-calendar-status]');
      if (status) status.textContent = value.trim() ? 'Enregistrée localement' : '';
      const dayButton = mount.querySelector(`[data-calendar-day="${iso}"]`);
      if (dayButton) {
        dayButton.classList.toggle('has-note', Boolean(value.trim()));
        if (value.trim() && !dayButton.querySelector('i')) {
          const dot = document.createElement('i');
          dot.setAttribute('aria-hidden', 'true');
          dayButton.append(dot);
        } else if (!value.trim()) {
          dayButton.querySelector('i')?.remove();
        }
      }
      const annotated = Object.values(notes).filter((entry) => String(entry || '').trim()).length;
      const count = mount.querySelector('[data-calendar-count]');
      if (count) count.textContent = `${annotated} jour${annotated > 1 ? 's' : ''} annoté${annotated > 1 ? 's' : ''}`;
    });

    render();
  },
};

/* ============================ Calendrier hebdomadaire ==================== */

const calendrierHebdomadaire = {
  id: 'calendrier-hebdomadaire',
  title: 'Calendrier hebdomadaire',
  category: 'Organisation',
  icon: 'CalendarRange',
  accent: 'blue',
  description: 'Une semaine sous les yeux, des événements par jour et une heure pour chaque chose.',
  keywords: ['calendrier', 'semaine', 'hebdomadaire', 'événements', 'evenements', 'agenda', 'planning', 'heure'],
  render() {
    return '<div class="org-week" data-week-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-week-root]');
    const KEY = 'boussole:org:calendrier-hebdomadaire:v1';
    let events = readJSON(KEY, {});
    if (!events || typeof events !== 'object' || Array.isArray(events)) events = {};
    let weekStart = startOfWeek(new Date());
    const save = () => writeJSON(KEY, events);

    const rangeLabel = () => {
      const end = addDays(weekStart, 6);
      const sameMonth = weekStart.getMonth() === end.getMonth() && weekStart.getFullYear() === end.getFullYear();
      const endLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(end);
      if (sameMonth) return `${weekStart.getDate()} – ${endLabel}`;
      const startLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(weekStart);
      return `${startLabel} – ${endLabel}`;
    };

    function render() {
      const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
      mount.innerHTML = `
        <div class="org-week__toolbar">
          <button type="button" class="org-icon-btn" data-week-nav="-1" aria-label="Semaine précédente" title="Semaine précédente">${icon('ChevronLeft')}</button>
          <div class="org-week__title">
            <h3>${escapeHtml(rangeLabel())}</h3>
            <small>Semaine du lundi au dimanche</small>
          </div>
          <button type="button" class="org-icon-btn" data-week-nav="1" aria-label="Semaine suivante" title="Semaine suivante">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-week-today>Cette semaine</button>
        </div>
        <div class="org-week__grid">
          ${days.map((date) => {
            const iso = isoOf(date);
            const dayEvents = [...(Array.isArray(events[iso]) ? events[iso] : [])].sort((a, b) => String(a.time).localeCompare(String(b.time)));
            const isToday = iso === todayISO();
            const weekday = capitalize(new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date));
            return `
              <section class="org-week__day${isToday ? ' is-today' : ''}" aria-label="${escapeHtml(longDate(iso))}">
                <header class="org-week__dayhead">
                  <span>${escapeHtml(weekday)}</span>
                  <strong>${date.getDate()}</strong>
                  ${isToday ? '<small>Aujourd’hui</small>' : ''}
                </header>
                <div class="org-week__events">
                  ${dayEvents.length ? dayEvents.map((entry) => `
                    <div class="org-week__event" data-week-event="${escapeHtml(entry.id)}" data-week-day="${iso}">
                      <time>${escapeHtml(entry.time || '—')}</time>
                      <span>${escapeHtml(entry.title)}</span>
                      <button type="button" class="tracker-del" data-week-delete aria-label="Supprimer : ${escapeHtml(entry.title)}" title="Supprimer">${icon('X')}</button>
                    </div>`).join('') : '<p class="org-week__empty">Rien de prévu.</p>'}
                </div>
                <form class="org-week__add" data-week-add="${iso}" autocomplete="off">
                  <label class="sr-only" for="week-time-${iso}">Heure de l’événement du ${escapeHtml(longDate(iso))}</label>
                  <input class="input" id="week-time-${iso}" data-week-time type="time" value="09:00" aria-label="Heure" />
                  <label class="sr-only" for="week-title-${iso}">Titre de l’événement du ${escapeHtml(longDate(iso))}</label>
                  <input class="input" id="week-title-${iso}" data-week-title type="text" placeholder="Ajouter un événement…" maxlength="120" />
                  <button type="submit" class="org-icon-btn org-icon-btn--small" aria-label="Ajouter l’événement">${icon('Plus')}</button>
                </form>
              </section>`;
          }).join('')}
        </div>
        <div class="note">${icon('Info')}<p>Chaque événement est enregistré dans ce navigateur. Vous pouvez ajouter plusieurs événements à la même heure.</p></div>`;
    }

    mount.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-week-add]');
      if (!form) return;
      event.preventDefault();
      const iso = form.dataset.weekAdd;
      const titleInput = form.querySelector('[data-week-title]');
      const timeInput = form.querySelector('[data-week-time]');
      const title = titleInput.value.trim();
      if (!title) {
        showToast('Écrivez le titre de l’événement.');
        titleInput.focus();
        return;
      }
      if (!Array.isArray(events[iso])) events[iso] = [];
      events[iso].push({ id: uid('event'), time: timeInput.value || '09:00', title });
      save();
      render();
    });

    mount.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-week-nav]');
      if (nav) {
        weekStart = addDays(weekStart, Number(nav.dataset.weekNav) * 7);
        render();
        return;
      }
      if (event.target.closest('[data-week-today]')) {
        weekStart = startOfWeek(new Date());
        render();
        return;
      }
      if (event.target.closest('[data-week-delete]')) {
        const row = event.target.closest('[data-week-event]');
        const iso = row?.dataset.weekDay;
        if (iso && Array.isArray(events[iso])) {
          events[iso] = events[iso].filter((entry) => entry.id !== row.dataset.weekEvent);
          save();
          render();
        }
      }
    });

    render();
  },
};

/* ============================== Agenda quotidien ========================= */

const agendaQuotidien = {
  id: 'agenda-quotidien',
  title: 'Agenda quotidien',
  category: 'Organisation',
  icon: 'CalendarClock',
  accent: 'yellow',
  description: 'Une journée heure par heure, avec une note libre dans chaque créneau.',
  keywords: ['agenda', 'journée', 'journee', 'heure', 'créneaux', 'creneaux', 'planning', 'quotidien'],
  render() {
    return '<div class="org-agenda" data-agenda-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-agenda-root]');
    const KEY = 'boussole:org:agenda-quotidien:v1';
    let data = readJSON(KEY, {});
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    let selected = todayISO();
    const hours = Array.from({ length: 15 }, (_, index) => `${pad2(index + 7)}:00`);
    const save = () => writeJSON(KEY, data);

    function render() {
      const day = data[selected] && typeof data[selected] === 'object' ? data[selected] : {};
      const filled = hours.filter((hour) => String(day[hour] || '').trim()).length;
      const isToday = selected === todayISO();
      mount.innerHTML = `
        <div class="org-daybar">
          <button type="button" class="org-icon-btn" data-agenda-nav="-1" aria-label="Jour précédent" title="Jour précédent">${icon('ChevronLeft')}</button>
          <div class="org-daybar__center">
            <strong>${escapeHtml(isToday ? 'Aujourd’hui' : shortDate(selected))}</strong>
            <small>${escapeHtml(longDate(selected))}</small>
          </div>
          <button type="button" class="org-icon-btn" data-agenda-nav="1" aria-label="Jour suivant" title="Jour suivant">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-agenda-today${isToday ? ' disabled' : ''}>Aujourd’hui</button>
        </div>
        <div class="org-agenda__meta">
          <label class="org-inline-field" for="agenda-date">Aller à une date
            <input class="input" id="agenda-date" data-agenda-date type="date" value="${selected}" />
          </label>
          <span class="hint">${filled} créneau${filled > 1 ? 'x' : ''} rempli${filled > 1 ? 's' : ''}</span>
        </div>
        <div class="org-agenda__slots">
          ${hours.map((hour) => {
            const value = String(day[hour] || '');
            return `
              <div class="org-agenda__slot${value.trim() ? ' has-text' : ''}" data-agenda-row="${hour}">
                <label for="agenda-${hour}">${hour}</label>
                <input class="input" id="agenda-${hour}" data-agenda-slot="${hour}" type="text" value="${escapeHtml(value)}" placeholder="Note pour ce créneau…" maxlength="180" />
              </div>`;
          }).join('')}
        </div>
        <div class="org-agenda__foot">
          <span class="org-save-status" data-agenda-status aria-live="polite">Enregistré localement</span>
          <button type="button" class="text-btn" data-agenda-clear>${icon('Trash2')}<span>Effacer cette journée</span></button>
        </div>
        <div class="note">${icon('Info')}<p>Les notes sont enregistrées au fil de la frappe. Chaque date garde son propre agenda.</p></div>`;
    }

    mount.addEventListener('input', (event) => {
      if (event.target.matches('[data-agenda-slot]')) {
        const hour = event.target.dataset.agendaSlot;
        if (!data[selected] || typeof data[selected] !== 'object') data[selected] = {};
        if (event.target.value.trim()) data[selected][hour] = event.target.value;
        else delete data[selected][hour];
        save();
        const row = event.target.closest('[data-agenda-row]');
        row?.classList.toggle('has-text', Boolean(event.target.value.trim()));
        const status = mount.querySelector('[data-agenda-status]');
        if (status) status.textContent = 'Enregistré localement';
        return;
      }
      if (event.target.matches('[data-agenda-date]') && event.target.value) {
        selected = event.target.value;
        render();
      }
    });

    mount.addEventListener('change', (event) => {
      if (event.target.matches('[data-agenda-date]') && event.target.value) {
        selected = event.target.value;
        render();
      }
    });

    mount.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-agenda-nav]');
      if (nav) {
        const date = parseISO(selected) || new Date();
        selected = isoOf(addDays(date, Number(nav.dataset.agendaNav)));
        render();
        return;
      }
      if (event.target.closest('[data-agenda-today]')) {
        selected = todayISO();
        render();
        return;
      }
      if (event.target.closest('[data-agenda-clear]')) {
        delete data[selected];
        save();
        render();
        showToast('Journée effacée.');
      }
    });

    render();
  },
};

/* ================================= Rappels =============================== */

const rappels = {
  id: 'rappels',
  title: 'Rappels',
  category: 'Organisation',
  icon: 'Bell',
  accent: 'red',
  description: 'Notez un rappel avec sa date et son heure. Il reste visible et peut vous alerter.',
  keywords: ['rappel', 'rappels', 'notification', 'alarme', 'date', 'heure', 'mémo', 'memo', 'oublier'],
  render() {
    return '<div class="org-reminders" data-reminders-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-reminders-root]');
    const KEY = 'boussole:org:rappels:v1';
    let items = readJSON(KEY, []);
    if (!Array.isArray(items)) items = [];
    const save = () => writeJSON(KEY, items);
    let interval = null;

    const notificationSupported = 'Notification' in window;
    const permission = () => (notificationSupported ? Notification.permission : 'unsupported');

    function notificationLabel() {
      if (!notificationSupported) return 'Notifications non disponibles';
      if (Notification.permission === 'granted') return 'Notifications activées';
      if (Notification.permission === 'denied') return 'Notifications refusées';
      return 'Activer les notifications';
    }

    function renderStats() {
      const now = Date.now();
      const upcoming = items.filter((item) => !item.done && new Date(item.when).getTime() > now).length;
      const done = items.filter((item) => item.done).length;
      const due = items.filter((item) => !item.done && new Date(item.when).getTime() <= now).length;
      const stats = mount.querySelector('[data-reminders-stats]');
      if (stats) {
        stats.innerHTML = `
          <div class="stat-tile"><strong>${upcoming}</strong><span>À venir</span></div>
          <div class="stat-tile"><strong>${due}</strong><span>À traiter</span></div>
          <div class="stat-tile"><strong>${done}</strong><span>Faits</span></div>`;
      }
    }

    function renderList() {
      const now = Date.now();
      const list = mount.querySelector('[data-reminders-list]');
      if (!list) return;
      const sorted = [...items].sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return new Date(a.when).getTime() - new Date(b.when).getTime();
      });
      list.innerHTML = sorted.length ? sorted.map((item) => {
        const due = !item.done && new Date(item.when).getTime() <= now;
        return `
          <div class="tracker-item org-reminder${item.done ? ' is-done' : ''}${due ? ' is-due' : ''}" data-reminder="${escapeHtml(item.id)}">
            <button type="button" class="tracker-check" role="checkbox" aria-checked="${item.done}" aria-label="${item.done ? 'Marquer comme à faire' : 'Marquer comme fait'} : ${escapeHtml(item.text)}" data-reminder-toggle>${item.done ? icon('Check') : ''}</button>
            <div class="tracker-item__body">
              <span class="tracker-item__text tracker-item__text--static">${escapeHtml(item.text)}</span>
              <div class="tracker-item__meta">
                <span class="tracker-chip">${icon('Clock')} ${escapeHtml(formatReminderDate(item.when))}</span>
                ${due ? '<span class="status-pill status-pill--red">À traiter</span>' : ''}
              </div>
            </div>
            <button type="button" class="tracker-del" data-reminder-delete aria-label="Supprimer le rappel : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
          </div>`;
      }).join('') : emptyState('Aucun rappel pour l’instant. Ajoutez-en un ci-dessus.');
      renderStats();
      const notifBtn = mount.querySelector('[data-reminders-notify]');
      if (notifBtn) {
        notifBtn.textContent = notificationLabel();
        notifBtn.disabled = !notificationSupported || Notification.permission === 'granted';
      }
    }

    function checkDue() {
      const now = Date.now();
      let changed = false;
      for (const item of items) {
        if (item.done || item.notified) continue;
        if (new Date(item.when).getTime() > now) continue;
        item.notified = true;
        changed = true;
        if (notificationSupported && Notification.permission === 'granted') {
          try {
            new Notification('Boussole — rappel', { body: item.text, tag: item.id });
          } catch {
            /* Certains navigateurs refusent la notification sans geste utilisateur. */
          }
        }
        showToast(`Rappel : ${item.text}`);
      }
      if (changed) {
        save();
        renderList();
      } else {
        renderStats();
      }
    }

    mount.innerHTML = `
      <div class="org-reminders__head">
        <div class="stat-grid" data-reminders-stats></div>
        <div class="org-reminders__notify">
          <span class="hint">Les rappels restent visibles ici. Les notifications sont facultatives.</span>
          <button type="button" class="btn btn--ghost btn--sm" data-reminders-notify>${escapeHtml(notificationLabel())}</button>
        </div>
      </div>
      <form class="tracker-add org-reminders__add" data-reminders-add autocomplete="off">
        <div class="field tracker-add__main">
          <label for="reminder-text">Rappel</label>
          <input class="input" id="reminder-text" data-reminder-text type="text" placeholder="Ex. : sortir les poubelles…" maxlength="160" />
        </div>
        <div class="field">
          <label for="reminder-when">Quand ?</label>
          <input class="input" id="reminder-when" data-reminder-when type="datetime-local" value="${nextHourInput()}" />
        </div>
        <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
      </form>
      <div class="tracker-list" data-reminders-list></div>
      <div class="tracker__foot">
        ${items.length ? `<button type="button" class="text-btn" data-reminders-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
      </div>
      <div class="note">${icon('Info')}<p>Les notifications ne fonctionnent que si vous les autorisez et que cette page reste ouverte. Sans autorisation, le rappel s’affiche quand même dans la liste.</p></div>`;

    mount.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-reminders-add]');
      if (!form) return;
      event.preventDefault();
      const textInput = form.querySelector('[data-reminder-text]');
      const whenInput = form.querySelector('[data-reminder-when]');
      const text = textInput.value.trim();
      const when = whenInput.value;
      if (!text) {
        showToast('Écrivez d’abord le rappel.');
        textInput.focus();
        return;
      }
      if (!when || Number.isNaN(new Date(when).getTime())) {
        showToast('Choisissez une date et une heure valides.');
        whenInput.focus();
        return;
      }
      items.push({ id: uid('reminder'), text, when, done: false, notified: false });
      save();
      renderList();
      textInput.value = '';
      whenInput.value = nextHourInput();
      checkDue();
    });

    mount.addEventListener('click', async (event) => {
      const row = event.target.closest('[data-reminder]');
      const item = row ? items.find((entry) => entry.id === row.dataset.reminder) : null;
      if (event.target.closest('[data-reminder-toggle]') && item) {
        item.done = !item.done;
        if (item.done) item.notified = true;
        save();
        renderList();
        return;
      }
      if (event.target.closest('[data-reminder-delete]') && item) {
        items = items.filter((entry) => entry.id !== item.id);
        save();
        renderList();
        return;
      }
      if (event.target.closest('[data-reminders-clear]')) {
        items = [];
        save();
        renderList();
        showToast('Rappels effacés.');
        return;
      }
      if (event.target.closest('[data-reminders-notify]')) {
        if (!notificationSupported) {
          showToast('Les notifications ne sont pas disponibles dans ce navigateur.');
          return;
        }
        try {
          const result = await Notification.requestPermission();
          if (result === 'granted') showToast('Notifications activées.');
          else showToast('Notifications non autorisées : les rappels restent dans la liste.');
        } catch {
          showToast('Impossible de demander l’autorisation.');
        }
        renderList();
      }
    });

    renderList();
    checkDue();
    interval = setInterval(checkDue, 20000);
    return () => clearInterval(interval);
  },
};

/* ================================ Bloc-notes ============================= */

const blocNotes = {
  id: 'bloc-notes',
  title: 'Bloc-notes',
  category: 'Organisation',
  icon: 'NotebookText',
  accent: 'yellow',
  description: 'Une page blanche qui s’enregistre toute seule, pour les idées qui passent.',
  keywords: ['bloc-notes', 'bloc notes', 'note', 'notes', 'texte', 'idées', 'idees', 'mémo', 'memo', 'sauvegarde'],
  render() {
    return `
      <div class="org-note-editor">
        <div class="field">
          <div class="field-label-row">
            <label class="field-label" for="org-note-text">Votre bloc-notes</label>
            <span class="length-value" data-note-count>0 caractère</span>
          </div>
          <textarea class="textarea textarea--tall" id="org-note-text" data-note-text rows="12" placeholder="Idées, courses, pensées… tout ce qui vous passe par la tête." spellcheck="true"></textarea>
        </div>
        <div class="org-note-editor__foot">
          <span class="org-save-status" data-note-status aria-live="polite">Enregistré localement</span>
          <div class="tool-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-note-clear>${icon('Trash2')}<span>Effacer</span></button>
            <button type="button" class="btn btn--ink btn--sm" data-note-copy>${icon('Copy')}<span>Copier</span></button>
          </div>
        </div>
        <div class="note">${icon('Info')}<p>Le texte est enregistré dans ce navigateur à chaque frappe. Il ne quitte pas votre appareil.</p></div>
      </div>`;
  },
  init(root) {
    const KEY = 'boussole:org:bloc-notes:v1';
    const textarea = root.querySelector('[data-note-text]');
    const count = root.querySelector('[data-note-count]');
    const status = root.querySelector('[data-note-status]');
    const copyBtn = root.querySelector('[data-note-copy]');
    const clearBtn = root.querySelector('[data-note-clear]');
    let clearTimer = null;
    let armed = false;
    const stored = readJSON(KEY, '');
    textarea.value = typeof stored === 'string' ? stored : '';

    function updateCount() {
      const length = Array.from(textarea.value).length;
      count.textContent = `${fmtFlex(length, 0)} caractère${length > 1 ? 's' : ''}`;
      copyBtn.disabled = !textarea.value;
    }

    function save() {
      writeJSON(KEY, textarea.value);
      status.textContent = `Enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    }

    textarea.addEventListener('input', () => {
      updateCount();
      save();
    });

    copyBtn.addEventListener('click', () => {
      if (textarea.value) copyText(textarea.value, copyBtn);
    });

    clearBtn.addEventListener('click', () => {
      if (!textarea.value) return;
      if (!armed) {
        armed = true;
        clearBtn.classList.add('is-danger');
        clearBtn.innerHTML = `${icon('Trash2')}<span>Confirmer l’effacement</span>`;
        clearTimeout(clearTimer);
        clearTimer = setTimeout(() => {
          armed = false;
          clearBtn.classList.remove('is-danger');
          clearBtn.innerHTML = `${icon('Trash2')}<span>Effacer</span>`;
        }, 3000);
        return;
      }
      clearTimeout(clearTimer);
      armed = false;
      textarea.value = '';
      clearBtn.classList.remove('is-danger');
      clearBtn.innerHTML = `${icon('Trash2')}<span>Effacer</span>`;
      updateCount();
      save();
      textarea.focus();
      showToast('Bloc-notes effacé.');
    });

    updateCount();
    return () => clearTimeout(clearTimer);
  },
};

const notesRapides = trackerTool({
  id: 'notes-rapides',
  title: 'Notes rapides',
  category: 'Organisation',
  icon: 'NotebookPen',
  accent: 'blue',
  description: 'Attrapez une idée au vol avec un titre et quelques lignes, sans chercher un carnet.',
  keywords: ['notes', 'note rapide', 'idée', 'idee', 'carnet', 'mémo', 'memo', 'pense-bête'],
  mode: 'notes',
  titleLabel: 'Titre de la note',
  inputLabel: 'Contenu',
  placeholder: 'Écrivez ici ce que vous ne voulez pas oublier…',
  addLabel: 'Ajouter la note',
  preset: [{ title: 'Bienvenue', body: 'Vos notes rapides restent dans ce navigateur. Vous pouvez les supprimer à tout moment.' }],
});

const carnetNotes = trackerTool({
  id: 'carnet-notes',
  title: 'Carnet de notes',
  category: 'Organisation',
  icon: 'Library',
  accent: 'ink',
  description: 'Un carnet organisé par titres pour les listes, les comptes rendus et les projets.',
  keywords: ['carnet', 'notes', 'cahier', 'titre', 'compte rendu', 'idées', 'organisation'],
  mode: 'notes',
  titleLabel: 'Titre',
  inputLabel: 'Note',
  placeholder: 'Détails, idées, compte rendu…',
  addLabel: 'Ajouter au carnet',
  note: 'Les notes sont enregistrées dans ce navigateur. Aucun compte n’est nécessaire.',
});

/* ============================== Liste de courses ========================= */

const listeCourses = trackerTool({
  id: 'liste-courses',
  title: 'Liste de courses',
  category: 'Organisation',
  icon: 'ShoppingCart',
  accent: 'red',
  description: 'Une liste prête à l’emploi, à cocher dans le magasin et à réutiliser.',
  keywords: ['courses', 'supermarché', 'supermarche', 'liste', 'alimentation', 'acheter', 'magasin', 'checklist'],
  mode: 'tasks',
  inputLabel: 'Ajouter un article',
  placeholder: 'Ex. : bananes…',
  preset: ['Pain', 'Lait', 'Œufs', 'Pâtes', 'Tomates', 'Café', 'Beurre', 'Salade'],
  note: 'Cochez les articles au fur et à mesure, puis retirez les articles cochés en un clic.',
});

/* ================================ Export ================================= */

/* ================================ Chronomètre ============================ */

const formatChrono = (milliseconds) => {
  const totalCentis = Math.max(0, Math.floor(milliseconds / 10));
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return hours
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)},${pad2(centis)}`
    : `${pad2(minutes)}:${pad2(seconds)},${pad2(centis)}`;
};

const chronometre = {
  id: 'chronometre',
  title: 'Chronomètre',
  category: 'Organisation',
  icon: 'Timer',
  accent: 'blue',
  description: 'Chronométrez une activité, gardez des tours et repartez de zéro quand vous voulez.',
  keywords: ['chronomètre', 'chronometre', 'temps', 'durée', 'duree', 'tours', 'mesurer', 'minuteur'],
  render() {
    return `
      <div class="org-timer">
        <div class="org-timer__display" data-chrono-display aria-live="off">00:00,00</div>
        <p class="org-timer__hint">Précision au centième de seconde. Les tours sont gardés tant que la fenêtre reste ouverte.</p>
        <div class="org-timer__actions">
          <button type="button" class="btn btn--ink" data-chrono-toggle>${icon('Play')}<span>Démarrer</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-lap disabled>${icon('Plus')}<span>Tour</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>
        </div>
        <div class="org-laps" data-chrono-laps aria-live="polite">
          <p class="org-laps__empty">Aucun tour pour l’instant.</p>
        </div>
      </div>`;
  },
  init(root) {
    const display = root.querySelector('[data-chrono-display]');
    const toggle = root.querySelector('[data-chrono-toggle]');
    const lapBtn = root.querySelector('[data-chrono-lap]');
    const resetBtn = root.querySelector('[data-chrono-reset]');
    const lapsEl = root.querySelector('[data-chrono-laps]');
    let elapsed = 0;
    let startedAt = 0;
    let running = false;
    let raf = null;
    let laps = [];

    function paint() {
      display.textContent = formatChrono(elapsed + (running ? performance.now() - startedAt : 0));
    }

    function updateButtons() {
      toggle.innerHTML = running
        ? `${icon('Pause')}<span>Pause</span>`
        : `${icon('Play')}<span>${elapsed > 0 ? 'Reprendre' : 'Démarrer'}</span>`;
      lapBtn.disabled = !running && elapsed === 0;
      resetBtn.disabled = !running && elapsed === 0 && laps.length === 0;
    }

    function renderLaps() {
      if (!laps.length) {
        lapsEl.innerHTML = '<p class="org-laps__empty">Aucun tour pour l’instant.</p>';
        return;
      }
      lapsEl.innerHTML = `<ol class="org-laps__list">${laps.map((lap, index) => `
        <li>
          <span>Tour ${laps.length - index}</span>
          <strong>${formatChrono(lap.total)}</strong>
          <small>+ ${formatChrono(lap.split)}</small>
        </li>`).join('')}</ol>`;
    }

    function loop() {
      paint();
      if (running) raf = requestAnimationFrame(loop);
    }

    function start() {
      if (running) return;
      startedAt = performance.now();
      running = true;
      updateButtons();
      raf = requestAnimationFrame(loop);
    }

    function pause() {
      if (!running) return;
      elapsed += performance.now() - startedAt;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      paint();
      updateButtons();
    }

    function reset() {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      running = false;
      elapsed = 0;
      laps = [];
      paint();
      renderLaps();
      updateButtons();
    }

    toggle.addEventListener('click', () => {
      if (running) pause();
      else start();
    });
    lapBtn.addEventListener('click', () => {
      const total = elapsed + (running ? performance.now() - startedAt : 0);
      const previous = laps[0]?.total || 0;
      laps.unshift({ total, split: total - previous });
      renderLaps();
      updateButtons();
    });
    resetBtn.addEventListener('click', reset);

    paint();
    updateButtons();
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  },
};

/* ================================= Pomodoro ============================== */

const pomodoro = {
  id: 'pomodoro',
  title: 'Pomodoro',
  category: 'Organisation',
  icon: 'Hourglass',
  accent: 'red',
  description: 'Travaillez par blocs de 25 minutes, puis offrez-vous une vraie pause de 5 minutes.',
  keywords: ['pomodoro', 'concentration', 'focus', 'minuteur', 'pause', 'productivité', 'productivite', 'travail'],
  render() {
    return `
      <div class="org-pomodoro">
        <div class="org-pomodoro__top">
          <span class="status-pill status-pill--red" data-pomo-phase>Concentration</span>
          <span class="hint" data-pomo-cycle>Session 1</span>
        </div>
        <div class="org-pomodoro__display" data-pomo-display aria-live="off">25:00</div>
        <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Progression du pomodoro"><span data-pomo-bar style="width:0%"></span></div>
        <div class="org-timer__actions">
          <button type="button" class="btn btn--ink" data-pomo-toggle>${icon('Play')}<span>Démarrer</span></button>
          <button type="button" class="btn btn--ghost" data-pomo-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>
        </div>
        <p class="org-pomodoro__status" data-pomo-status aria-live="polite">Prêt pour 25 minutes de concentration.</p>
        <div class="org-pomodoro__settings">
          <div class="field">
            <label for="pomo-focus">Concentration</label>
            <div class="control"><input class="input" id="pomo-focus" data-pomo-focus type="number" inputmode="numeric" min="1" max="180" step="1" value="25" /><span class="control__suffix">min</span></div>
          </div>
          <div class="field">
            <label for="pomo-break">Pause</label>
            <div class="control"><input class="input" id="pomo-break" data-pomo-break type="number" inputmode="numeric" min="1" max="60" step="1" value="5" /><span class="control__suffix">min</span></div>
          </div>
          <label class="check org-pomodoro__sound">
            <input type="checkbox" data-pomo-sound checked />
            <span class="check__box">${icon('Check')}</span>
            <span>Jouer un son à la fin d’une phase</span>
          </label>
        </div>
        <div class="note">${icon('Info')}<p>Le changement de phase est automatique, mais la phase suivante attend que vous cliquiez sur « Démarrer ». Le minuteur tourne tant que cette fenêtre reste ouverte.</p></div>
      </div>`;
  },
  init(root) {
    const display = root.querySelector('[data-pomo-display]');
    const phaseEl = root.querySelector('[data-pomo-phase]');
    const cycleEl = root.querySelector('[data-pomo-cycle]');
    const bar = root.querySelector('[data-pomo-bar]');
    const progress = bar?.parentElement;
    const toggle = root.querySelector('[data-pomo-toggle]');
    const resetBtn = root.querySelector('[data-pomo-reset]');
    const statusEl = root.querySelector('[data-pomo-status]');
    const focusInput = root.querySelector('[data-pomo-focus]');
    const breakInput = root.querySelector('[data-pomo-break]');
    const soundInput = root.querySelector('[data-pomo-sound]');
    let focusMin = 25;
    let breakMin = 5;
    let phase = 'focus';
    let remainingMs = focusMin * 60000;
    let running = false;
    let endAt = 0;
    let interval = null;
    let audioCtx = null;
    let session = 1;

    const durationFor = (value) => (value === 'focus' ? focusMin : breakMin) * 60000;

    function paint() {
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      display.textContent = `${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`;
      phaseEl.textContent = phase === 'focus' ? 'Concentration' : 'Pause';
      phaseEl.className = `status-pill status-pill--${phase === 'focus' ? 'red' : 'blue'}`;
      cycleEl.textContent = `Session ${session}`;
      const total = durationFor(phase) || 1;
      const pct = Math.max(0, Math.min(100, ((total - remainingMs) / total) * 100));
      bar.style.width = `${pct}%`;
      progress?.setAttribute('aria-valuenow', String(Math.round(pct)));
      toggle.innerHTML = running
        ? `${icon('Pause')}<span>Pause</span>`
        : `${icon('Play')}<span>${remainingMs < durationFor(phase) && remainingMs > 0 ? 'Reprendre' : 'Démarrer'}</span>`;
    }

    function ensureAudio() {
      if (!soundInput.checked) return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
      } catch {
        audioCtx = null;
      }
    }

    function playBeep() {
      if (!soundInput.checked || !audioCtx) return;
      try {
        const now = audioCtx.currentTime;
        [0, 0.22, 0.44].forEach((offset) => {
          const oscillator = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.16);
          oscillator.connect(gain);
          gain.connect(audioCtx.destination);
          oscillator.start(now + offset);
          oscillator.stop(now + offset + 0.18);
        });
      } catch {
        /* Le son est un bonus : on ne bloque jamais le minuteur. */
      }
    }

    function stopTicker() {
      if (interval) clearInterval(interval);
      interval = null;
    }

    function start() {
      if (running) return;
      if (remainingMs <= 0) remainingMs = durationFor(phase);
      ensureAudio();
      running = true;
      endAt = performance.now() + remainingMs;
      stopTicker();
      interval = setInterval(tick, 200);
      paint();
    }

    function pause() {
      if (!running) return;
      remainingMs = Math.max(0, endAt - performance.now());
      running = false;
      stopTicker();
      paint();
    }

    function completePhase() {
      stopTicker();
      running = false;
      playBeep();
      const finished = phase;
      if (finished === 'focus') {
        session += 1;
        phase = 'break';
        remainingMs = durationFor('break');
        statusEl.textContent = 'Concentration terminée. La pause est prête : cliquez sur Démarrer.';
        showToast('Concentration terminée. Place à la pause !');
      } else {
        phase = 'focus';
        remainingMs = durationFor('focus');
        statusEl.textContent = 'Pause terminée. La prochaine concentration est prête.';
        showToast('Pause terminée. On reprend ?');
      }
      paint();
    }

    function tick() {
      remainingMs = Math.max(0, endAt - performance.now());
      if (remainingMs <= 0) completePhase();
      else paint();
    }

    function reset() {
      stopTicker();
      running = false;
      phase = 'focus';
      session = 1;
      remainingMs = durationFor('focus');
      statusEl.textContent = `Prêt pour ${focusMin} minutes de concentration.`;
      paint();
    }

    function readSettings() {
      const previousFocus = focusMin;
      const previousBreak = breakMin;
      const focus = Math.round(num(focusInput.value));
      const pauseValue = Math.round(num(breakInput.value));
      focusMin = Number.isFinite(focus) ? Math.max(1, Math.min(180, focus)) : 25;
      breakMin = Number.isFinite(pauseValue) ? Math.max(1, Math.min(60, pauseValue)) : 5;
      focusInput.value = String(focusMin);
      breakInput.value = String(breakMin);
      const changed = focusMin !== previousFocus || breakMin !== previousBreak;
      if (!running && changed) {
        remainingMs = durationFor(phase);
        statusEl.textContent = phase === 'focus'
          ? `Prêt pour ${focusMin} minutes de concentration.`
          : `Pause de ${breakMin} minutes prête.`;
      }
      paint();
    }

    toggle.addEventListener('click', () => {
      if (running) pause();
      else start();
    });
    resetBtn.addEventListener('click', reset);
    [focusInput, breakInput].forEach((input) => {
      input.addEventListener('change', readSettings);
      input.addEventListener('blur', readSettings);
    });
    soundInput.addEventListener('change', () => {
      if (soundInput.checked) ensureAudio();
    });

    paint();
    return () => {
      stopTicker();
      if (audioCtx) {
        try { audioCtx.close(); } catch { /* déjà fermé */ }
      }
    };
  },
};

/* ============================== Compte à rebours ========================= */

const toLocalInput = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const compteARebours = {
  id: 'compte-a-rebours',
  title: 'Compte à rebours',
  category: 'Organisation',
  icon: 'AlarmClock',
  accent: 'yellow',
  description: 'Comptez les jours, les heures et les secondes avant un événement important.',
  keywords: ['compte à rebours', 'compte a rebours', 'countdown', 'date', 'événement', 'evenement', 'départ', 'depart', 'attente'],
  render() {
    return `
      <div class="org-countdown">
        <div class="field">
          <label for="countdown-target">Date et heure cibles</label>
          <input class="input" id="countdown-target" data-countdown-target type="datetime-local" />
          <p class="hint">Choisissez une date future. Le compte à rebours se met à jour chaque seconde.</p>
        </div>
        <div class="org-countdown__grid" aria-live="off">
          <div><strong data-countdown-days>00</strong><span>Jours</span></div>
          <div><strong data-countdown-hours>00</strong><span>Heures</span></div>
          <div><strong data-countdown-minutes>00</strong><span>Minutes</span></div>
          <div><strong data-countdown-seconds>00</strong><span>Secondes</span></div>
        </div>
        <p class="org-countdown__status" data-countdown-status aria-live="polite"></p>
        <div class="note">${icon('Info')}<p>Le compte à rebours reste enregistré dans ce navigateur. Il reprend automatiquement à la réouverture.</p></div>
      </div>`;
  },
  init(root) {
    const KEY = 'boussole:org:compte-a-rebours:v1';
    const input = root.querySelector('[data-countdown-target]');
    const daysEl = root.querySelector('[data-countdown-days]');
    const hoursEl = root.querySelector('[data-countdown-hours]');
    const minutesEl = root.querySelector('[data-countdown-minutes]');
    const secondsEl = root.querySelector('[data-countdown-seconds]');
    const status = root.querySelector('[data-countdown-status]');
    const defaultTarget = new Date();
    defaultTarget.setDate(defaultTarget.getDate() + 7);
    defaultTarget.setHours(0, 0, 0, 0);
    let target = readJSON(KEY, toLocalInput(defaultTarget));
    if (typeof target !== 'string' || Number.isNaN(new Date(target).getTime())) target = toLocalInput(defaultTarget);
    input.value = target;
    let interval = null;

    function tick() {
      const targetMs = new Date(target).getTime();
      const diff = targetMs - Date.now();
      const safe = Math.max(0, diff);
      const totalSeconds = Math.floor(safe / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      daysEl.textContent = String(days).padStart(2, '0');
      hoursEl.textContent = pad2(hours);
      minutesEl.textContent = pad2(minutes);
      secondsEl.textContent = pad2(seconds);
      if (diff <= 0) {
        status.textContent = 'C’est le moment ! La date choisie est atteinte.';
      } else {
        const date = new Date(targetMs);
        status.textContent = `Rendez-vous le ${capitalize(new Intl.DateTimeFormat('fr-FR', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(date))}.`;
      }
    }

    function restart() {
      if (interval) clearInterval(interval);
      tick();
      interval = setInterval(tick, 1000);
    }

    input.addEventListener('change', () => {
      if (!input.value || Number.isNaN(new Date(input.value).getTime())) {
        status.textContent = 'Choisissez une date et une heure valides.';
        return;
      }
      target = input.value;
      writeJSON(KEY, target);
      restart();
    });

    restart();
    return () => clearInterval(interval);
  },
};

/* ============================== Temps de travail ========================= */

const tempsTravail = calcTool({
  id: 'temps-travail',
  title: 'Temps de travail',
  category: 'Organisation',
  icon: 'Clock',
  accent: 'blue',
  description: 'Calculez une durée de travail à partir des horaires et de la pause.',
  keywords: ['temps de travail', 'heures', 'durée', 'duree', 'pause', 'journée', 'journee', 'pointage', 'salaire'],
  fields: [
    { id: 'start', label: 'Heure de début', type: 'time', default: '09:00' },
    { id: 'end', label: 'Heure de fin', type: 'time', default: '17:00' },
    { id: 'pause', label: 'Pause', type: 'number', default: 60, min: 0, max: 720, step: 5, unit: 'min' },
  ],
  resultLabel: 'Temps travaillé',
  compute(values) {
    const start = parseTime(values.start);
    const end = parseTime(values.end);
    const pause = Number(values.pause);
    if (start === null || end === null || !Number.isFinite(pause) || pause < 0 || pause > 720) return null;
    let amplitude = end - start;
    const overnight = amplitude < 0;
    if (overnight) amplitude += 1440;
    const worked = Math.max(0, amplitude - pause);
    const decimal = worked / 60;
    return {
      label: 'Temps travaillé',
      value: formatMinutes(worked),
      sub: `${fmtFlex(decimal, 2)} heures décimales${overnight ? ' · horaires de nuit' : ''}`,
      rows: [
        ['Début', values.start],
        ['Fin', `${values.end}${overnight ? ' (le lendemain)' : ''}`],
        ['Amplitude horaire', formatMinutes(amplitude)],
        ['Pause', formatMinutes(pause)],
        ['Temps travaillé', formatMinutes(worked), true],
      ],
      copy: `Temps travaillé : ${formatMinutes(worked)} (${fmtFlex(decimal, 2)} heures décimales), de ${values.start} à ${values.end} avec ${formatMinutes(pause)} de pause.`,
    };
  },
  note: 'Si l’heure de fin est antérieure à l’heure de début, le calcul passe par minuit. La pause est déduite de l’amplitude horaire.',
});

/* =========================== Planning hebdomadaire ======================= */

const planningHebdomadaire = {
  id: 'planning-hebdomadaire',
  title: 'Planning hebdomadaire',
  category: 'Organisation',
  icon: 'CalendarRange',
  accent: 'ink',
  description: 'Un planning lundi-dimanche avec matin, après-midi et soir, à remplir comme un tableau.',
  keywords: ['planning', 'semaine', 'hebdomadaire', 'matin', 'après-midi', 'apres-midi', 'soir', 'organisation', 'tableau'],
  render() {
    return '<div class="org-weekplan" data-weekplan-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-weekplan-root]');
    const KEY = 'boussole:org:planning-hebdomadaire:v1';
    let plans = readJSON(KEY, {});
    if (!plans || typeof plans !== 'object' || Array.isArray(plans)) plans = {};
    let weekStart = startOfWeek(new Date());
    const slots = [
      { id: 'matin', label: 'Matin' },
      { id: 'apresmidi', label: 'Après-midi' },
      { id: 'soir', label: 'Soir' },
    ];
    const save = () => writeJSON(KEY, plans);

    const rangeLabel = () => {
      const end = addDays(weekStart, 6);
      const endLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(end);
      if (weekStart.getMonth() === end.getMonth() && weekStart.getFullYear() === end.getFullYear()) {
        return `${weekStart.getDate()} – ${endLabel}`;
      }
      return `${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(weekStart)} – ${endLabel}`;
    };

    function render() {
      const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
      mount.innerHTML = `
        <div class="org-week__toolbar">
          <button type="button" class="org-icon-btn" data-weekplan-nav="-1" aria-label="Semaine précédente" title="Semaine précédente">${icon('ChevronLeft')}</button>
          <div class="org-week__title">
            <h3>${escapeHtml(rangeLabel())}</h3>
            <small>Planning de la semaine</small>
          </div>
          <button type="button" class="org-icon-btn" data-weekplan-nav="1" aria-label="Semaine suivante" title="Semaine suivante">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-weekplan-today>Cette semaine</button>
        </div>
        <div class="org-weekplan__grid">
          ${days.map((date) => {
            const iso = isoOf(date);
            const isToday = iso === todayISO();
            const weekday = capitalize(new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date));
            const dayPlan = plans[iso] && typeof plans[iso] === 'object' ? plans[iso] : {};
            return `
              <section class="org-weekplan__day${isToday ? ' is-today' : ''}" aria-label="${escapeHtml(longDate(iso))}">
                <header class="org-weekplan__dayhead">
                  <span>${escapeHtml(weekday)}</span>
                  <strong>${date.getDate()}</strong>
                  <small>${new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(date)}</small>
                </header>
                ${slots.map((slot) => `
                  <label class="org-weekplan__slot">
                    <span>${slot.label}</span>
                    <textarea class="textarea" data-plan-slot="${slot.id}" data-plan-day="${iso}" rows="2" placeholder="Rien de prévu…" aria-label="${escapeHtml(longDate(iso))} — ${slot.label}">${escapeHtml(String(dayPlan[slot.id] || ''))}</textarea>
                  </label>`).join('')}
              </section>`;
          }).join('')}
        </div>
        <div class="org-weekplan__foot">
          <span class="org-save-status" data-weekplan-status aria-live="polite">Enregistré localement</span>
          <span class="hint">Chaque case est sauvegardée au fil de la frappe.</span>
        </div>
        <div class="note">${icon('Info')}<p>Le planning est indépendant pour chaque semaine. Revenez sur une semaine passée pour retrouver vos notes.</p></div>`;
    }

    mount.addEventListener('input', (event) => {
      if (!event.target.matches('[data-plan-slot]')) return;
      const iso = event.target.dataset.planDay;
      const slot = event.target.dataset.planSlot;
      if (!plans[iso] || typeof plans[iso] !== 'object') plans[iso] = {};
      if (event.target.value.trim()) plans[iso][slot] = event.target.value;
      else delete plans[iso][slot];
      save();
      const status = mount.querySelector('[data-weekplan-status]');
      if (status) status.textContent = 'Enregistré localement';
    });

    mount.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-weekplan-nav]');
      if (nav) {
        weekStart = addDays(weekStart, Number(nav.dataset.weekplanNav) * 7);
        render();
        return;
      }
      if (event.target.closest('[data-weekplan-today]')) {
        weekStart = startOfWeek(new Date());
        render();
      }
    });

    render();
  },
};

/* ================================ Kanban ================================= */

const tableauKanban = trackerTool({
  id: 'tableau-kanban',
  title: 'Tableau Kanban',
  category: 'Organisation',
  icon: 'SquareKanban',
  accent: 'blue',
  description: 'Trois colonnes pour voir ce qui est à faire, en cours et terminé.',
  keywords: ['kanban', 'tableau', 'colonnes', 'à faire', 'en cours', 'terminé', 'projet', 'organisation'],
  mode: 'kanban',
  columns: ['À faire', 'En cours', 'Terminé'],
  preset: [
    { text: 'Définir les priorités de la semaine', col: 0 },
    { text: 'Préparer le dossier en cours', col: 1 },
    { text: 'Envoyer le message important', col: 2 },
  ],
  note: 'Déplacez les cartes avec les flèches. Le tableau est enregistré dans ce navigateur.',
});

/* ============================ Suivi de progression ======================= */

const suiviProgression = trackerTool({
  id: 'suivi-progression',
  title: 'Suivi de progression',
  category: 'Organisation',
  icon: 'ChartColumn',
  accent: 'yellow',
  description: 'Plusieurs objectifs, plusieurs barres : voyez d’un coup d’œil ce qui avance.',
  keywords: ['progression', 'suivi', 'objectifs', 'barres', 'avancement', 'pourcentage', 'motivation'],
  mode: 'progress',
  inputLabel: 'Nouvel objectif',
  placeholder: 'Ex. : lire 12 livres cette année…',
  currentLabel: 'Valeur actuelle',
  targetLabel: 'Objectif',
  unit: '',
  step: 1,
  preset: [
    { text: 'Lire 12 livres cette année', current: 4, target: 12 },
    { text: 'Économiser 1 000 €', current: 350, target: 1000 },
    { text: 'Apprendre 20 nouveaux mots', current: 8, target: 20 },
  ],
  note: 'Chaque objectif a sa propre barre. Utilisez les boutons + et − pour faire avancer le compteur.',
});

export const organisationTools = [
  listeTaches,
  calendrierMensuel,
  calendrierHebdomadaire,
  agendaQuotidien,
  gestionnaireRendezVous,
  gestionnaireEvenements,
  gestionnaireProjets,
  sousTaches,
  rappels,
  notesRapides,
  blocNotes,
  carnetNotes,
  listeCourses,
  listeSouhaits,
  listeAPlusTard,
  gestionnaireHabitudes,
  suiviObjectifs,
  suiviRoutines,
  objectifsQuotidiens,
  chronometre,
  pomodoro,
  compteARebours,
  tempsTravail,
  planningHebdomadaire,
  tableauKanban,
  suiviProgression,
];
