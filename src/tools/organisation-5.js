import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool, downloadText } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import { isoOf, todayISO, addDays, startOfWeek, capitalize, longDate, readJSON, writeJSON } from './organisation.js';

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

export const organisationTools5 = [
  planningHebdomadaire,
  tableauKanban,
  suiviProgression,
];
