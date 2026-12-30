import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool, downloadText } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import { isoOf, todayISO, parseISO, addDays, longDate, shortDate, monthTitle, uid, readJSON, writeJSON, emptyState, progressBar } from './organisation.js';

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

export const organisationTools2 = [
  calendrierMensuel,
  suiviRoutines,
  objectifsQuotidiens,
];
