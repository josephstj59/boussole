/* --------------------------------------------------------------------------
   Boussole — fabrique de listes et de carnets locaux.
   Modes : tâches (tasks), notes, dépenses/revenus (ledger), kanban,
   progression (progress) et habitudes (habits). Tout est gardé dans le
   navigateur avec localStorage, sous le préfixe « boussole: ».
-------------------------------------------------------------------------- */

import {
  icon, fmtFlex, money, copyText, escapeHtml, showToast, copyButton, breakdownRows,
} from './ui.js';
import { fieldHTML, readFields, uid } from './toolkit.js';

const pad2 = (n) => String(n).padStart(2, '0');
const localISO = (date = new Date()) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

function safeParse(raw, fallback) {
  try {
    const data = JSON.parse(raw);
    return data ?? fallback;
  } catch {
    return fallback;
  }
}

function normalizePreset(config) {
  const preset = config.preset || [];
  return preset.map((entry) => {
    if (typeof entry === 'string') return { id: uid('it'), text: entry, done: false, createdAt: Date.now() };
    return {
      id: uid('it'),
      text: entry.text || '',
      done: Boolean(entry.done),
      createdAt: Date.now(),
      ...entry,
    };
  });
}

function extraFieldsOf(config, mode) {
  if (Array.isArray(config.fields) && config.fields.length) return config.fields;
  if (mode === 'ledger') {
    return [
      { id: 'amount', label: config.amountLabel || 'Montant', type: 'number', unit: config.currency === false ? '' : '€', default: '', required: true, step: 'any' },
    ];
  }
  return [];
}

function formatExtra(field, raw) {
  if (raw === undefined || raw === null || raw === '' || (typeof raw === 'number' && !Number.isFinite(raw))) return '';
  if (field.type === 'select') {
    const opt = (field.options || []).find((o) => String(typeof o === 'string' ? o : o.value ?? o.id) === String(raw));
    const label = typeof opt === 'string' ? opt : opt?.label;
    return label || String(raw);
  }
  if (field.type === 'number') {
    return `${fmtFlex(Number(raw), 2)}${field.unit ? ` ${field.unit}` : ''}`;
  }
  return `${raw}${field.unit ? ` ${field.unit}` : ''}`;
}

const EMPTY_TEXT = {
  tasks: 'Votre liste est vide. Ajoutez un premier élément ci-dessus.',
  notes: 'Aucune note pour l’instant. Écrivez la première ci-dessus.',
  ledger: 'Aucune entrée pour l’instant. Ajoutez la première ci-dessus.',
  kanban: 'Aucune carte. Ajoutez une tâche dans une colonne.',
  progress: 'Aucun objectif pour l’instant. Ajoutez-en un ci-dessus.',
  habits: 'Aucune habitude pour l’instant. Ajoutez la première ci-dessus.',
};

export function trackerTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'blue', description, keywords = [],
    mode = 'tasks', note = '', storageKey = `boussole:tool:${id}:v1`,
  } = config;
  const extraFields = extraFieldsOf(config, mode === 'tasks' || mode === 'ledger' || mode === 'notes' ? mode : 'tasks').filter(
    (f) => !(mode === 'notes' && f.id === 'body'),
  );
  const columns = config.columns || ['À faire', 'En cours', 'Terminé'];

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'liste', 'suivi', 'sauvegarde', 'local', 'carnet'])],
    render() {
      return `<div class="tracker" data-tracker-root></div>`;
    },
    init(root) {
      const mount = root.querySelector('[data-tracker-root]');
      let items = [];

      /* ------------------------------ Stockage ------------------------------ */
      function load() {
        let raw = null;
        try {
          raw = localStorage.getItem(storageKey);
        } catch {
          raw = null;
        }
        if (raw === null) {
          items = normalizePreset(config);
          save();
        } else {
          const parsed = safeParse(raw, []);
          items = Array.isArray(parsed) ? parsed : [];
        }
      }

      function save() {
        try {
          localStorage.setItem(storageKey, JSON.stringify(items));
        } catch {
          /* Stockage indisponible : la liste reste en mémoire. */
        }
      }

      /* ------------------------------ Fragments ----------------------------- */
      function fieldsMarkup(scope, fields) {
        return `<div class="tracker-add__fields">${fields.map((f) => fieldHTML(scope, f)).join('')}</div>`;
      }

      function metaChips(item) {
        const chips = [];
        for (const field of extraFields) {
          if (mode === 'ledger' && field.id === 'amount') continue;
          const value = formatExtra(field, item[field.id]);
          if (value) chips.push(`<span class="tracker-chip">${escapeHtml(field.label)} : ${escapeHtml(value)}</span>`);
        }
        return chips.length ? `<div class="tracker-item__meta">${chips.join('')}</div>` : '';
      }

      function amountOf(item) {
        const field = extraFields.find((f) => f.id === 'amount') || { id: 'amount' };
        const value = Number(item[field.id]);
        return Number.isFinite(value) ? value : 0;
      }

      function displayAmount(value) {
        const fmtMoney = config.formatAmount || ((v) => (config.currency === false ? fmtFlex(v, 2) : money(v)));
        return fmtMoney(value);
      }

      function renderHeader(tiles) {
        return `<div class="stat-grid tracker-stats">${tiles
          .map(([value, label]) => `<div class="stat-tile"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></div>`)
          .join('')}</div>`;
      }

      /* ------------------------------ Mode tâches ---------------------------- */
      function renderTasks() {
        const total = items.length;
        const done = items.filter((item) => item.done).length;
        const remaining = total - done;
        const donePct = total ? Math.round((done / total) * 100) : 0;
        const addScope = `${id}-add`;
        mount.innerHTML = `
          <div class="tracker__head">
            ${renderHeader([[total, config.totalLabel || 'Éléments'], [done, config.doneLabel || 'Cochés'], [remaining, 'Restants']])}
            <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${donePct}" aria-label="Progression">
              <span style="width:${donePct}%"></span>
            </div>
          </div>
          <form class="tracker-add" data-action="add-form" autocomplete="off">
            <div class="field tracker-add__main">
              <label for="${id}-add-text">${escapeHtml(config.inputLabel || 'Ajouter un élément')}</label>
              <input class="input" id="${id}-add-text" data-add="text" type="text" placeholder="${escapeHtml(config.placeholder || 'Ex. : appeler le dentiste…')}" maxlength="200" />
            </div>
            ${fieldsMarkup(addScope, extraFields)}
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>${escapeHtml(config.addLabel || 'Ajouter')}</span></button>
          </form>
          <div class="tracker-list" role="list">
            ${total ? items.map((item) => `
              <div class="tracker-item${item.done ? ' is-done' : ''}" role="listitem" data-id="${escapeHtml(item.id)}">
                <button type="button" class="tracker-check" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${item.done ? 'Marquer comme à faire' : 'Marquer comme fait'} : ${escapeHtml(item.text)}" data-action="toggle">${item.done ? icon('Check') : ''}</button>
                <div class="tracker-item__body">
                  <button type="button" class="tracker-item__text" data-action="toggle">${escapeHtml(item.text)}</button>
                  ${metaChips(item)}
                </div>
                <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
              </div>`).join('') : `<p class="tracker-empty">${escapeHtml(config.emptyText || EMPTY_TEXT.tasks)}</p>`}
          </div>
          <div class="tracker__foot">
            ${done ? `<button type="button" class="text-btn" data-action="clear-done">${icon('CheckCheck')}<span>Retirer les éléments cochés</span></button>` : ''}
            ${total ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;
        bindTasks({ addScope, done });
      }

      function bindTasks({ addScope, done }) {
        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const textInput = form.querySelector('[data-add="text"]');
          const text = textInput.value.trim();
          if (!text) {
            showToast('Écrivez d’abord un libellé.');
            textInput.focus();
            return;
          }
          const values = readFields(extraFields, form);
          for (const field of extraFields) {
            if (field.required && (field.type === 'number' ? !Number.isFinite(values[field.id]) : !String(values[field.id] || '').trim())) {
              showToast(`Complétez le champ « ${field.label} ».`);
              return;
            }
          }
          items.unshift({ id: uid('it'), text, done: false, createdAt: Date.now(), ...values });
          save();
          renderTasks();
        });
        mount.querySelectorAll('.tracker-item').forEach((row) => {
          const item = items.find((it) => it.id === row.dataset.id);
          if (!item) return;
          row.querySelectorAll('[data-action="toggle"]').forEach((btn) => {
            btn.addEventListener('click', () => {
              item.done = !item.done;
              save();
              renderTasks();
            });
          });
          row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== item.id);
            save();
            renderTasks();
          });
        });
        mount.querySelector('[data-action="clear-done"]')?.addEventListener('click', () => {
          items = items.filter((it) => !it.done);
          save();
          renderTasks();
          showToast('Éléments cochés retirés.');
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderTasks();
          showToast('Liste effacée.');
        });
      }

      /* ------------------------------- Mode notes ---------------------------- */
      function renderNotes() {
        mount.innerHTML = `
          <div class="tracker__head">${renderHeader([[items.length, items.length > 1 ? 'Notes' : 'Note']])}</div>
          <form class="tracker-add tracker-add--notes" data-action="add-form" autocomplete="off">
            <div class="field">
              <label for="${id}-note-title">${escapeHtml(config.titleLabel || 'Titre')}</label>
              <input class="input" id="${id}-note-title" data-add="title" type="text" placeholder="Ex. : idées de week-end" maxlength="120" />
            </div>
            <div class="field">
              <label for="${id}-note-body">${escapeHtml(config.inputLabel || 'Votre note')}</label>
              <textarea class="textarea" id="${id}-note-body" data-add="body" rows="4" placeholder="${escapeHtml(config.placeholder || 'Écrivez ici…')}"></textarea>
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>${escapeHtml(config.addLabel || 'Ajouter la note')}</span></button>
          </form>
          <div class="tracker-list tracker-notes">
            ${items.length ? items.map((item) => `
              <article class="tracker-note" data-id="${escapeHtml(item.id)}">
                <div class="tracker-note__head">
                  <div>
                    <h3>${escapeHtml(item.title || 'Sans titre')}</h3>
                    <small>${new Date(item.createdAt || Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
                  </div>
                  <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer la note : ${escapeHtml(item.title || 'Sans titre')}" title="Supprimer">${icon('X')}</button>
                </div>
                <p>${escapeHtml(item.body || '').replace(/\n/g, '<br />')}</p>
              </article>`).join('') : `<p class="tracker-empty">${escapeHtml(config.emptyText || EMPTY_TEXT.notes)}</p>`}
          </div>
          <div class="tracker__foot">
            ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;
        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const title = form.querySelector('[data-add="title"]').value.trim();
          const body = form.querySelector('[data-add="body"]').value.trim();
          if (!title && !body) {
            showToast('Écrivez un titre ou une note.');
            return;
          }
          items.unshift({ id: uid('nt'), title: title || 'Sans titre', body, createdAt: Date.now() });
          save();
          renderNotes();
        });
        mount.querySelectorAll('.tracker-note').forEach((card) => {
          card.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== card.dataset.id);
            save();
            renderNotes();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderNotes();
          showToast('Notes effacées.');
        });
      }

      /* ------------------------ Mode dépenses / revenus ---------------------- */
      function renderLedger() {
        const total = items.reduce((sum, item) => sum + amountOf(item), 0);
        const count = items.length;
        const average = count ? total / count : 0;
        const addScope = `${id}-add`;
        const totalLabel = config.totalLabel || 'Total';
        const withAmount = extraFields.map((f) => (f.id === 'amount' && config.currency === false ? { ...f, unit: '' } : f));
        mount.innerHTML = `
          <div class="tracker__head">
            ${renderHeader([[displayAmount(total), totalLabel], [count, count > 1 ? 'Entrées' : 'Entrée'], [displayAmount(average), 'Moyenne']])}
          </div>
          <form class="tracker-add tracker-add--ledger" data-action="add-form" autocomplete="off">
            <div class="field tracker-add__main">
              <label for="${id}-add-text">${escapeHtml(config.inputLabel || 'Libellé')}</label>
              <input class="input" id="${id}-add-text" data-add="text" type="text" placeholder="${escapeHtml(config.placeholder || 'Ex. : courses…')}" maxlength="200" />
            </div>
            ${fieldsMarkup(addScope, withAmount)}
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>${escapeHtml(config.addLabel || 'Ajouter')}</span></button>
          </form>
          <div class="tracker-list" role="list">
            ${count ? items.map((item) => `
              <div class="tracker-item tracker-item--ledger" role="listitem" data-id="${escapeHtml(item.id)}">
                <div class="tracker-item__body">
                  <span class="tracker-item__text tracker-item__text--static">${escapeHtml(item.text)}</span>
                  ${metaChips(item)}
                </div>
                <strong class="tracker-amount">${escapeHtml(displayAmount(amountOf(item)))}</strong>
                <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
              </div>`).join('') : `<p class="tracker-empty">${escapeHtml(config.emptyText || EMPTY_TEXT.ledger)}</p>`}
          </div>
          <div class="tracker__foot">
            ${count ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;
        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const textInput = form.querySelector('[data-add="text"]');
          const text = textInput.value.trim();
          if (!text) {
            showToast('Écrivez un libellé.');
            textInput.focus();
            return;
          }
          const values = readFields(extraFields, form);
          for (const field of extraFields) {
            if (field.required && (field.type === 'number' ? !Number.isFinite(values[field.id]) : !String(values[field.id] ?? '').trim())) {
              showToast(`Complétez le champ « ${field.label} ».`);
              return;
            }
          }
          items.unshift({ id: uid('ld'), text, createdAt: Date.now(), ...values });
          save();
          renderLedger();
        });
        mount.querySelectorAll('.tracker-item').forEach((row) => {
          row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== row.dataset.id);
            save();
            renderLedger();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderLedger();
          showToast('Entrées effacées.');
        });
      }

      /* ------------------------------ Mode kanban ---------------------------- */
      function renderKanban() {
        mount.innerHTML = `
          <div class="tracker__head">${renderHeader([[items.length, 'Cartes'], [columns.length, 'Colonnes']])}</div>
          <div class="kanban" style="--cols:${columns.length}">
            ${columns.map((col, colIndex) => {
              const colItems = items.filter((item) => Number(item.col) === colIndex);
              return `
                <section class="kanban__col" data-col="${colIndex}" aria-label="${escapeHtml(col)}">
                  <header class="kanban__head">
                    <h3>${escapeHtml(col)}</h3>
                    <span class="kanban__count">${colItems.length}</span>
                  </header>
                  <div class="kanban__cards">
                    ${colItems.length ? colItems.map((item) => `
                      <article class="kanban__card" data-id="${escapeHtml(item.id)}">
                        <p>${escapeHtml(item.text)}</p>
                        <div class="kanban__actions">
                          ${colIndex > 0 ? `<button type="button" class="tracker-mini" data-move="-1" aria-label="Déplacer vers ${escapeHtml(columns[colIndex - 1])}" title="Déplacer à gauche">${icon('ChevronLeft')}</button>` : ''}
                          ${colIndex < columns.length - 1 ? `<button type="button" class="tracker-mini" data-move="1" aria-label="Déplacer vers ${escapeHtml(columns[colIndex + 1])}" title="Déplacer à droite">${icon('ChevronRight')}</button>` : ''}
                          <button type="button" class="tracker-mini tracker-mini--danger" data-action="delete" aria-label="Supprimer la carte" title="Supprimer">${icon('X')}</button>
                        </div>
                      </article>`).join('') : '<p class="kanban__empty">Glissez une idée ici.</p>'}
                  </div>
                  <form class="kanban__add" data-add-col="${colIndex}" autocomplete="off">
                    <label class="sr-only" for="${id}-kanban-${colIndex}">Ajouter dans ${escapeHtml(col)}</label>
                    <input class="input" id="${id}-kanban-${colIndex}" type="text" placeholder="Ajouter une carte…" maxlength="180" />
                    <button type="submit" class="btn btn--ghost btn--sm" aria-label="Ajouter dans ${escapeHtml(col)}">${icon('Plus')}</button>
                  </form>
                </section>`;
            }).join('')}
          </div>
          <div class="tracker__foot">
            ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;

        mount.querySelectorAll('.kanban__add').forEach((form) => {
          form.addEventListener('submit', (event) => {
            event.preventDefault();
            const input = form.querySelector('input');
            const text = input.value.trim();
            if (!text) return;
            items.push({ id: uid('kb'), text, col: Number(form.dataset.addCol), createdAt: Date.now() });
            save();
            renderKanban();
          });
        });
        mount.querySelectorAll('.kanban__card').forEach((card) => {
          const item = items.find((it) => it.id === card.dataset.id);
          if (!item) return;
          card.querySelectorAll('[data-move]').forEach((btn) => {
            btn.addEventListener('click', () => {
              item.col = Math.max(0, Math.min(columns.length - 1, Number(item.col) + Number(btn.dataset.move)));
              save();
              renderKanban();
            });
          });
          card.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== item.id);
            save();
            renderKanban();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderKanban();
          showToast('Tableau effacé.');
        });
      }

      /* ---------------------------- Mode progression ------------------------- */
      function renderProgress() {
        const step = Number(config.step) || 1;
        const totalCurrent = items.reduce((sum, it) => sum + (Number(it.current) || 0), 0);
        const totalTarget = items.reduce((sum, it) => sum + (Number(it.target) || 0), 0);
        const overall = totalTarget > 0 ? Math.min(100, Math.round((totalCurrent / totalTarget) * 100)) : 0;
        const unit = config.unit || '';
        const numText = (value) => `${fmtFlex(value, 2)}${unit ? ` ${unit}` : ''}`;
        const addScope = `${id}-add`;
        const addFields = [
          { id: 'current', label: config.currentLabel || 'Valeur actuelle', type: 'number', default: config.startCurrent ?? 0, unit, step: 'any' },
          { id: 'target', label: config.targetLabel || 'Objectif', type: 'number', default: config.startTarget ?? 100, unit, step: 'any', required: true },
        ];
        mount.innerHTML = `
          <div class="tracker__head">
            ${renderHeader([[`${overall} %`, 'Progression globale'], [numText(totalCurrent), "Valeur actuelle"], [numText(totalTarget), 'Objectif total']])}
          </div>
          <form class="tracker-add tracker-add--progress" data-action="add-form" autocomplete="off">
            <div class="field tracker-add__main">
              <label for="${id}-add-text">${escapeHtml(config.inputLabel || 'Nouvel objectif')}</label>
              <input class="input" id="${id}-add-text" data-add="text" type="text" placeholder="${escapeHtml(config.placeholder || 'Ex. : mettre de côté pour les vacances')}" maxlength="140" />
            </div>
            ${fieldsMarkup(addScope, addFields)}
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
          </form>
          <div class="tracker-list tracker-progress-list">
            ${items.length ? items.map((item) => {
              const current = Number(item.current) || 0;
              const target = Number(item.target) || 0;
              const pct = target > 0 ? Math.max(0, Math.min(100, Math.round((current / target) * 100))) : 0;
              return `
                <article class="tracker-progress-item${pct >= 100 ? ' is-complete' : ''}" data-id="${escapeHtml(item.id)}">
                  <div class="tracker-progress-item__top">
                    <h3>${escapeHtml(item.text)}</h3>
                    <span class="status-pill status-pill--${pct >= 100 ? 'blue' : 'yellow'}">${pct >= 100 ? 'Atteint' : `${pct} %`}</span>
                    <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
                  </div>
                  <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progression de ${escapeHtml(item.text)}"><span style="width:${pct}%"></span></div>
                  <div class="tracker-progress-item__bottom">
                    <button type="button" class="tracker-mini" data-step="-${step}" aria-label="Diminuer de ${step}">${icon('Minus')}</button>
                    <span class="tracker-progress-item__value">${numText(current)} / ${numText(target)}</span>
                    <button type="button" class="tracker-mini" data-step="${step}" aria-label="Augmenter de ${step}">${icon('Plus')}</button>
                  </div>
                </article>`;
            }).join('') : `<p class="tracker-empty">${escapeHtml(config.emptyText || EMPTY_TEXT.progress)}</p>`}
          </div>
          <div class="tracker__foot">
            ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;

        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const textInput = form.querySelector('[data-add="text"]');
          const text = textInput.value.trim();
          if (!text) {
            showToast('Donnez un nom à votre objectif.');
            textInput.focus();
            return;
          }
          const values = readFields(addFields, form);
          const current = Number.isFinite(values.current) ? values.current : 0;
          const target = values.target;
          if (!Number.isFinite(target) || target <= 0) {
            showToast('L’objectif doit être un nombre supérieur à 0.');
            return;
          }
          items.push({ id: uid('pg'), text, current: Math.max(0, current), target, createdAt: Date.now() });
          save();
          renderProgress();
        });
        mount.querySelectorAll('.tracker-progress-item').forEach((card) => {
          const item = items.find((it) => it.id === card.dataset.id);
          if (!item) return;
          card.querySelectorAll('[data-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const delta = Number(btn.dataset.step);
              item.current = Math.max(0, Math.min(Number(item.target) || Infinity, (Number(item.current) || 0) + delta));
              save();
              renderProgress();
            });
          });
          card.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== item.id);
            save();
            renderProgress();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderProgress();
          showToast('Objectifs effacés.');
        });
      }

      /* ----------------------------- Mode habitudes -------------------------- */
      function weekDates() {
        const now = new Date();
        const day = (now.getDay() + 6) % 7; // lundi = 0
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
        return Array.from({ length: 7 }, (_, i) => {
          const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
          return { iso: localISO(d), dayNumber: d.getDate(), label: ['L', 'M', 'M', 'J', 'V', 'S', 'D'][i] };
        });
      }

      function habitStreak(item, dates) {
        // Série de jours consécutifs terminés en remontant depuis aujourd'hui (ou hier si aujourd'hui n'est pas encore coché).
        const todayIso = localISO();
        let cursor = new Date();
        let streak = 0;
        let allowTodaySkip = true;
        for (let i = 0; i < 400; i += 1) {
          const iso = localISO(cursor);
          const checked = Boolean(item.days?.[iso]);
          if (checked) {
            streak += 1;
            allowTodaySkip = false;
          } else if (!(allowTodaySkip && iso === todayIso)) {
            break;
          }
          allowTodaySkip = false;
          cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
        }
        return streak;
      }

      function renderHabits() {
        const dates = weekDates();
        const todayIso = localISO();
        const todayDone = items.filter((it) => it.days?.[todayIso]).length;
        const weekCells = items.reduce(
          (sum, it) => sum + dates.filter((d) => it.days?.[d.iso]).length,
          0,
        );
        const bestStreak = items.reduce((best, it) => Math.max(best, habitStreak(it, dates)), 0);
        mount.innerHTML = `
          <div class="tracker__head">
            ${renderHeader([[`${todayDone}/${items.length}`, "Aujourd’hui"], [weekCells, 'Cases de la semaine'], [bestStreak, 'Meilleure série (jours)']])}
          </div>
          <form class="tracker-add" data-action="add-form" autocomplete="off">
            <div class="field tracker-add__main">
              <label for="${id}-add-text">${escapeHtml(config.inputLabel || 'Nouvelle habitude')}</label>
              <input class="input" id="${id}-add-text" data-add="text" type="text" placeholder="${escapeHtml(config.placeholder || 'Ex. : boire un verre d’eau au réveil')}" maxlength="140" />
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
          </form>
          <div class="habits">
            <div class="habits__days" aria-hidden="true">
              <span class="habits__name">Habitude</span>
              ${dates.map((d) => `<span class="habits__day${d.iso === todayIso ? ' is-today' : ''}"><b>${d.label}</b><small>${d.dayNumber}</small></span>`).join('')}
              <span class="habits__streak">Série</span>
              <span></span>
            </div>
            ${items.length ? items.map((item) => {
              const streak = habitStreak(item, dates);
              return `
                <div class="habits__row" data-id="${escapeHtml(item.id)}">
                  <span class="habits__name">${escapeHtml(item.text)}</span>
                  ${dates.map((d) => {
                    const checked = Boolean(item.days?.[d.iso]);
                    return `<button type="button" class="habit-day${checked ? ' is-done' : ''}${d.iso === todayIso ? ' is-today' : ''}" data-day="${d.iso}" aria-pressed="${checked}" aria-label="${escapeHtml(item.text)} — ${checked ? 'fait' : 'à faire'} le ${d.dayNumber}">${checked ? icon('Check') : ''}</button>`;
                  }).join('')}
                  <span class="habits__streak">${streak} j</span>
                  <button type="button" class="tracker-del" data-action="delete" aria-label="Supprimer l’habitude : ${escapeHtml(item.text)}" title="Supprimer">${icon('X')}</button>
                </div>`;
            }).join('') : `<p class="tracker-empty">${escapeHtml(config.emptyText || EMPTY_TEXT.habits)}</p>`}
          </div>
          <div class="tracker__foot">
            ${items.length ? `<button type="button" class="text-btn" data-action="clear-all">${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}`;

        const form = mount.querySelector('[data-action="add-form"]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const input = form.querySelector('[data-add="text"]');
          const text = input.value.trim();
          if (!text) {
            showToast('Écrivez le nom de l’habitude.');
            input.focus();
            return;
          }
          items.push({ id: uid('hb'), text, days: {}, createdAt: Date.now() });
          save();
          renderHabits();
        });
        mount.querySelectorAll('.habits__row').forEach((row) => {
          const item = items.find((it) => it.id === row.dataset.id);
          if (!item) return;
          row.querySelectorAll('.habit-day').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (!item.days) item.days = {};
              const key = btn.dataset.day;
              if (item.days[key]) delete item.days[key];
              else item.days[key] = true;
              save();
              renderHabits();
            });
          });
          row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
            items = items.filter((it) => it.id !== item.id);
            save();
            renderHabits();
          });
        });
        mount.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
          items = [];
          save();
          renderHabits();
          showToast('Habitudes effacées.');
        });
      }

      /* -------------------------------- Montage ------------------------------ */
      load();
      if (mode === 'notes') renderNotes();
      else if (mode === 'ledger') renderLedger();
      else if (mode === 'kanban') renderKanban();
      else if (mode === 'progress') renderProgress();
      else if (mode === 'habits') renderHabits();
      else renderTasks();
    },
  };
}
