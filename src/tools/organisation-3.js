import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool, downloadText } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import { pad2, isoOf, todayISO, parseISO, addDays, startOfWeek, capitalize, longDate, shortDate, uid, readJSON, writeJSON, nextHourInput, formatReminderDate, emptyState } from './organisation.js';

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

export const organisationTools3 = [
  calendrierHebdomadaire,
  agendaQuotidien,
  rappels,
  notesRapides,
  blocNotes,
];
