import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool, downloadText } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';

export const pad2 = (n) => String(n).padStart(2, '0');

export const isoOf = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

export const todayISO = () => isoOf(new Date());

export const parseISO = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
};

export const addDays = (date, amount) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);

export const startOfWeek = (date) => {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (copy.getDay() + 6) % 7;
  return addDays(copy, -offset);
};

export const capitalize = (text) => (text ? text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1) : '');

export const longDate = (iso) => {
  const date = parseISO(iso);
  if (!date) return '';
  return capitalize(new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(date));
};

export const shortDate = (iso) => {
  const date = parseISO(iso);
  if (!date) return '';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
};

export const monthTitle = (date) =>
  capitalize(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(date));

export const uid = (prefix = 'org') => {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
};

export function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const parseTime = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

export const formatMinutes = (minutes) => {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(safe / 60)} h ${pad2(safe % 60)}`;
};

export const nextHourInput = () => {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return `${isoOf(date)}T${pad2(date.getHours())}:00`;
};

export const formatReminderDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date invalide';
  return capitalize(new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(date));
};

export const emptyState = (text) => `<p class="tracker-empty">${escapeHtml(text)}</p>`;

export const progressBar = (percent, label = 'Progression') => `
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

export const organisationTools = [
  listeTaches,
  gestionnaireRendezVous,
  gestionnaireEvenements,
  gestionnaireProjets,
  sousTaches,
  listeSouhaits,
  listeAPlusTard,
  gestionnaireHabitudes,
  suiviObjectifs,
];
