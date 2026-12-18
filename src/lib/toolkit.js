/* --------------------------------------------------------------------------
   Boussole — boîte à outils commune aux outils générés.
   Quatre familles : calculatrices, convertisseurs, transformations de texte
   et générateurs. Chaque fabrique renvoie un outil Boussole standard
   ({ id, title, category, icon, accent, description, keywords, render, init }).
-------------------------------------------------------------------------- */

import {
  icon, num, fmt, fmtFlex, optionsHTML, copyText, escapeHtml, copyButton, breakdownRows,
  showToast, debounce,
} from './ui.js';
import { formatSmart } from './calc.js';

const escapeAttr = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const uid = (prefix = 'id') => {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
};

/* ------------------------------ Téléchargements -------------------------- */

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

/* ------------------------------ Lecture de fichiers ---------------------- */

export function fileToText(file) {
  if (file && typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsText(file);
  });
}

export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(file);
  });
}

export function fileToArrayBuffer(file) {
  if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsArrayBuffer(file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible ou format non pris en charge.'));
    img.src = src;
  });
}

/* ------------------------------ Champs de formulaire --------------------- */

export function fieldHTML(scope, field) {
  const id = `${scope}-${field.id}`;
  const labelText = escapeHtml(field.label || field.id);
  const hint = field.hint ? `<p class="hint">${escapeHtml(field.hint)}</p>` : '';
  const attrs = [
    `id="${escapeAttr(id)}"`,
    `data-field="${escapeAttr(field.id)}"`,
    field.placeholder ? `placeholder="${escapeAttr(field.placeholder)}"` : '',
    field.min !== undefined ? `min="${escapeAttr(field.min)}"` : '',
    field.max !== undefined ? `max="${escapeAttr(field.max)}"` : '',
    field.required ? 'required' : '',
    field.disabled ? 'disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (field.type === 'checkbox') {
    return `
      <div class="field field--check">
        <label class="check">
          <input type="checkbox" id="${escapeAttr(id)}" data-field="${escapeAttr(field.id)}"${field.default ? ' checked' : ''} />
          <span class="check__box">${icon('Check')}</span>
          <span class="check__label">${labelText}</span>
        </label>
        ${hint}
      </div>`;
  }

  if (field.type === 'select') {
    const options = (field.options || [])
      .map((opt) => {
        const value = typeof opt === 'string' ? opt : opt.value ?? opt.id;
        const label = typeof opt === 'string' ? opt : opt.label ?? String(value);
        return `<option value="${escapeAttr(value)}"${String(value) === String(field.default ?? '') ? ' selected' : ''}>${escapeHtml(label)}</option>`;
      })
      .join('');
    return `
      <div class="field${field.wide ? ' field--wide' : ''}">
        <label for="${escapeAttr(id)}">${labelText}</label>
        <div class="select-wrap">
          <select class="select" ${attrs}>${options}</select>
          ${icon('ChevronDown')}
        </div>
        ${hint}
      </div>`;
  }

  if (field.type === 'textarea') {
    return `
      <div class="field${field.wide ? ' field--wide' : ''}">
        <label for="${escapeAttr(id)}">${labelText}</label>
        <textarea class="textarea" ${attrs} rows="${field.rows || 4}">${escapeHtml(field.default ?? '')}</textarea>
        ${hint}
      </div>`;
  }

  const inputType = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : field.type === 'color' ? 'color' : 'text';
  const inputMode = field.type === 'number' ? ` inputmode="${field.integer ? 'numeric' : 'decimal'}"` : '';
  const step = field.step !== undefined ? `step="${escapeAttr(field.step)}"` : field.type === 'number' ? 'step="any"' : '';
  const value = field.default !== undefined && field.default !== null ? escapeAttr(field.default) : '';
  const control = field.unit
    ? `<div class="control"><input class="input" type="${inputType}"${inputMode} ${attrs} ${step} value="${value}" /><span class="control__suffix">${escapeHtml(field.unit)}</span></div>`
    : `<input class="input" type="${inputType}"${inputMode} ${attrs} ${step} value="${value}" />`;
  return `
    <div class="field${field.wide ? ' field--wide' : ''}">
      <label for="${escapeAttr(id)}">${labelText}</label>
      ${control}
      ${hint}
    </div>`;
}

export function fieldsHTML(scope, fields = []) {
  return fields.map((field) => fieldHTML(scope, field)).join('');
}

export function readField(field, root) {
  const el = root.querySelector(`[data-field="${field.id}"]`);
  if (!el) return undefined;
  if (field.type === 'checkbox') return Boolean(el.checked);
  if (field.type === 'number') return num(el.value);
  return el.value;
}

export function readFields(fields = [], root) {
  const out = {};
  for (const field of fields) out[field.id] = readField(field, root);
  return out;
}

/* ------------------------------- Calculatrice ---------------------------- */

/**
 * Calcule en direct à partir de champs.
 * compute(values) renvoie { label?, value, sub?, rows?, copy?, note? } ou null.
 */
export function calcTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'blue', description, keywords = [],
    fields = [], compute, note = '', resultLabel = 'Résultat', emptyText = 'Complétez les champs pour voir le résultat.',
  } = config;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'calculatrice', 'calcul', 'calculer'])],
    render() {
      return `
        <div class="tool-grid">
          <div class="tool-form">
            <div class="control-grid">${fieldsHTML(id, fields)}</div>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label" data-out="label">${escapeHtml(resultLabel)}</span>${copyButton(`${id}-copy`)}</div>
            <div class="result-value" data-out="value">—</div>
            <p class="result-sub" data-out="sub">${escapeHtml(emptyText)}</p>
            <div class="breakdown" data-out="rows"></div>
          </aside>
        </div>`;
    },
    init(root) {
      const copyBtn = root.querySelector(`#${id}-copy`);
      const outLabel = root.querySelector('[data-out="label"]');
      const outValue = root.querySelector('[data-out="value"]');
      const outSub = root.querySelector('[data-out="sub"]');
      const outRows = root.querySelector('[data-out="rows"]');
      let copyValue = '';

      function refresh() {
        let out = null;
        try {
          out = compute(readFields(fields, root));
        } catch (error) {
          console.error(`Erreur de calcul (${id})`, error);
          out = null;
        }
        if (!out) {
          outLabel.textContent = resultLabel;
          outValue.textContent = '—';
          outSub.textContent = emptyText;
          outRows.innerHTML = '';
          copyValue = '';
          copyBtn.disabled = true;
          return;
        }
        outLabel.textContent = out.label || resultLabel;
        outValue.textContent = out.value ?? '—';
        outSub.textContent = out.sub || '';
        outRows.innerHTML = Array.isArray(out.rows) && out.rows.length ? breakdownRows(out.rows) : '';
        copyValue = out.copy || `${out.label || resultLabel} : ${out.value}${out.sub ? ` (${out.sub})` : ''}`;
        copyBtn.disabled = !copyValue || out.value === '—';
      }

      root.querySelectorAll('input, select, textarea').forEach((el) => {
        el.addEventListener('input', refresh);
        el.addEventListener('change', refresh);
      });
      copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
      refresh();
    },
  };
}

/* ------------------------------- Convertisseur --------------------------- */

/**
 * units: [{ id, label, symbol }]
 * convert(value, fromId, toId) -> number|null
 */
export function converterTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'blue', description, keywords = [],
    units, convert, defaultValue = 1, defaultFrom, defaultTo, note = '',
    format = (v, unit) => `${formatSmart(v, 8)}${unit?.symbol ? ` ${unit.symbol}` : ''}`,
    rowUnitIds = null, resultLabel = 'Résultat',
  } = config;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'convertisseur', 'conversion', 'convertir'])],
    render() {
      const from = defaultFrom || units[0].id;
      const to = defaultTo || (units[1]?.id ?? units[0].id);
      return `
        <div class="tool-grid">
          <div class="tool-form">
            <div class="field">
              <label for="${id}-value">Valeur à convertir</label>
              <div class="control"><input class="input" id="${id}-value" data-cf="value" type="number" inputmode="decimal" value="${escapeAttr(defaultValue)}" step="any" /></div>
            </div>
            <div class="unit-row">
              <div class="field">
                <label for="${id}-from">De</label>
                <div class="select-wrap"><select class="select" id="${id}-from" data-cf="from">${optionsHTML(units, from)}</select>${icon('ChevronDown')}</div>
              </div>
              <button type="button" class="swap-btn" data-cf="swap" aria-label="Inverser les unités" title="Inverser les unités">${icon('ArrowLeftRight')}</button>
              <div class="field">
                <label for="${id}-to">Vers</label>
                <div class="select-wrap"><select class="select" id="${id}-to" data-cf="to">${optionsHTML(units, to)}</select>${icon('ChevronDown')}</div>
              </div>
            </div>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label" data-cf="label">${escapeHtml(resultLabel)}</span>${copyButton(`${id}-copy`)}</div>
            <div class="result-value" data-cf="result">—</div>
            <p class="result-sub" data-cf="sub"></p>
            <div class="breakdown" data-cf="rows"></div>
          </aside>
        </div>`;
    },
    init(root) {
      const q = (sel) => root.querySelector(`[data-cf="${sel}"]`);
      const valueInput = q('value');
      const fromSelect = q('from');
      const toSelect = q('to');
      const result = q('result');
      const sub = q('sub');
      const rows = q('rows');
      const copyBtn = root.querySelector(`#${id}-copy`);
      let copyValue = '';

      const unitById = (unitId) => units.find((unit) => String(unit.id) === String(unitId));

      function refresh() {
        const raw = num(valueInput.value);
        const fromUnit = unitById(fromSelect.value);
        const toUnit = unitById(toSelect.value);
        let out = null;
        if (Number.isFinite(raw) && fromUnit && toUnit) {
          try {
            out = convert(raw, fromUnit.id, toUnit.id);
          } catch (error) {
            console.error(`Erreur de conversion (${id})`, error);
          }
        }
        if (out === null || !Number.isFinite(out)) {
          result.textContent = '—';
          sub.textContent = 'Entrez une valeur numérique valide.';
          rows.innerHTML = '';
          copyValue = '';
          copyBtn.disabled = true;
          return;
        }
        const main = format(out, toUnit);
        result.textContent = main;
        sub.textContent = `${format(raw, fromUnit)} = ${main}`;
        const visible = rowUnitIds
          ? units.filter((unit) => rowUnitIds.includes(String(unit.id)) || String(unit.id) === String(toUnit.id))
          : units.filter((unit) => String(unit.id) !== String(fromUnit.id));
        rows.innerHTML = breakdownRows(
          visible.map((unit) => {
            const converted = String(unit.id) === String(fromUnit.id) ? raw : convert(raw, fromUnit.id, unit.id);
            const label = String(unit.label || unit.id).replace(/\s*\(.*\)\s*$/, '');
            return [label, format(converted, unit), String(unit.id) === String(toUnit.id)];
          }),
        );
        copyValue = `${format(raw, fromUnit)} = ${main}`;
        copyBtn.disabled = false;
      }

      q('swap').addEventListener('click', () => {
        const raw = num(valueInput.value);
        let out = null;
        if (Number.isFinite(raw)) {
          try { out = convert(raw, fromSelect.value, toSelect.value); } catch { out = null; }
        }
        const previousFrom = fromSelect.value;
        fromSelect.value = toSelect.value;
        toSelect.value = previousFrom;
        if (out !== null && Number.isFinite(out)) valueInput.value = String(Number(out.toPrecision(10)));
        refresh();
      });
      [fromSelect, toSelect].forEach((select) => select.addEventListener('change', refresh));
      valueInput.addEventListener('input', refresh);
      copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
      refresh();
    },
  };
}

/* ---------------------- Outils de transformation de texte ---------------- */

/**
 * run(input, values, secondInput) -> string | { output, note } (sync ou async).
 * live par défaut si aucun actionLabel n'est fourni.
 */
export function textTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'blue', description, keywords = [],
    inputLabel = 'Votre texte', placeholder = 'Collez ou tapez votre texte ici…', defaultValue = '',
    second = null, controls = [], run, actionLabel = '', live = !actionLabel,
    outputLabel = 'Résultat', downloadExt = '', downloadName = '', note = '',
    input = true, rows = 5, emptyText = 'Le résultat apparaîtra ici.', instant = false, onInit = null,
    autorun = true,
  } = config;
  const supportsInput = input !== false;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'texte', 'transformer', 'convertir'])],
    render() {
      const controlsMarkup = controls.length
        ? `<div class="control-grid">${fieldsHTML(`${id}-c`, controls)}</div>`
        : '';
      const inputMarkup = supportsInput
        ? `<div class="field">
            <label for="${id}-input">${escapeHtml(inputLabel)}</label>
            <textarea class="textarea" id="${id}-input" data-tt="input" rows="${rows}" spellcheck="false" placeholder="${escapeAttr(placeholder)}">${escapeHtml(defaultValue)}</textarea>
          </div>`
        : '';
      const secondMarkup = second
        ? `<div class="field">
            <label for="${id}-second">${escapeHtml(second.label || 'Second texte')}</label>
            <textarea class="textarea" id="${id}-second" data-tt="second" rows="${rows}" spellcheck="false" placeholder="${escapeAttr(second.placeholder || '')}">${escapeHtml(second.defaultValue || '')}</textarea>
          </div>`
        : '';
      return `
        <div class="tool-grid">
          <div class="tool-form">
            ${controlsMarkup}
            ${inputMarkup}
            ${secondMarkup}
            ${actionLabel ? `<button type="button" class="btn btn--ink btn--block" data-tt="run">${icon('Play')}<span>${escapeHtml(actionLabel)}</span></button>` : ''}
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card text-result-card" aria-live="polite">
            <div class="result-head"><span class="result-label">${escapeHtml(outputLabel)}</span>${copyButton(`${id}-copy`)}</div>
            <pre class="text-output" data-tt="output" tabindex="0">${escapeHtml(emptyText)}</pre>
            <p class="text-output__note" data-tt="note" hidden></p>
            ${downloadExt ? `<div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" data-tt="download" disabled>${icon('Download')}<span>Télécharger</span></button></div>` : ''}
          </aside>
        </div>`;
    },
    init(root) {
      const q = (name) => root.querySelector(`[data-tt="${name}"]`);
      const inputEl = q('input');
      const secondEl = q('second');
      const outputEl = q('output');
      const noteEl = q('note');
      const copyBtn = root.querySelector(`#${id}-copy`);
      const downloadBtn = q('download');
      const runBtn = q('run');
      let seq = 0;
      let currentOutput = '';
      let failed = false;

      const setEmpty = (message = emptyText) => {
        currentOutput = '';
        failed = false;
        outputEl.textContent = message;
        outputEl.classList.remove('has-content');
        noteEl.hidden = true;
        noteEl.textContent = '';
        copyBtn.disabled = true;
        if (downloadBtn) downloadBtn.disabled = true;
      };

      async function execute() {
        if (runBtn && runBtn.disabled) return;
        const mySeq = ++seq;
        const inputValue = supportsInput ? inputEl.value : '';
        const secondValue = secondEl ? secondEl.value : '';
        const values = readFields(controls, root);
        if (runBtn) {
          runBtn.disabled = true;
          runBtn.classList.add('is-busy');
          noteEl.hidden = false;
          noteEl.textContent = 'Traitement en cours…';
          noteEl.classList.remove('is-error');
        }
        try {
          const res = await run(inputValue, values, secondValue);
          if (mySeq !== seq) return;
          const output = typeof res === 'string' ? res : res?.output ?? '';
          const dynamicNote = typeof res === 'string' || res?.note === undefined ? '' : res.note;
          const text = String(output ?? '');
          if (!text && supportsInput && !inputValue.trim()) {
            setEmpty();
            return;
          }
          currentOutput = text;
          failed = false;
          outputEl.textContent = text || 'Aucun résultat.';
          outputEl.classList.toggle('has-content', Boolean(text));
          noteEl.hidden = !dynamicNote;
          noteEl.textContent = dynamicNote || '';
          noteEl.classList.remove('is-error');
          copyBtn.disabled = !text;
          if (downloadBtn) downloadBtn.disabled = !text;
        } catch (error) {
          if (mySeq !== seq) return;
          failed = true;
          currentOutput = '';
          outputEl.textContent = '—';
          outputEl.classList.remove('has-content');
          noteEl.hidden = false;
          noteEl.textContent = error?.message || 'Le traitement a échoué.';
          noteEl.classList.add('is-error');
          copyBtn.disabled = true;
          if (downloadBtn) downloadBtn.disabled = true;
        } finally {
          if (runBtn && mySeq === seq) {
            runBtn.disabled = false;
            runBtn.classList.remove('is-busy');
          }
        }
      }

      const schedule = live && !instant ? debounce(execute, 140) : execute;
      if (supportsInput) inputEl.addEventListener('input', () => (live ? schedule() : null));
      if (secondEl) secondEl.addEventListener('input', () => (live ? schedule() : null));
      root.querySelectorAll('[data-field]').forEach((el) => {
        const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => (live ? schedule() : null));
      });
      if (runBtn) runBtn.addEventListener('click', () => execute());
      if (supportsInput) {
        inputEl.addEventListener('keydown', (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            execute();
          }
        });
      }
      copyBtn.addEventListener('click', () => copyText(currentOutput, copyBtn));
      if (downloadBtn) {
        downloadBtn.addEventListener('click', () => {
          if (!currentOutput || failed) return;
          const ext = downloadExt.startsWith('.') ? downloadExt : `.${downloadExt}`;
          const mime = ext === '.html' ? 'text/html;charset=utf-8' : ext === '.json' ? 'application/json;charset=utf-8' : ext === '.csv' ? 'text/csv;charset=utf-8' : ext === '.md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
          const base = downloadName || id;
          downloadText(`${base}${ext}`, currentOutput, mime);
          showToast('Fichier téléchargé');
        });
      }

      if (autorun) execute();
      else setEmpty();
      if (typeof onInit === 'function') onInit(root, { execute });
    },
  };
}

/* -------------------------------- Générateur ----------------------------- */

/**
 * generate(values) -> { label?, value, sub?, rows?, copy?, note? }.
 * display: 'value' (grand résultat) ou 'text' (texte long).
 */
export function generatorTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'yellow', description, keywords = [],
    fields = [], generate, note = '', buttonLabel = 'Générer', resultLabel = 'Résultat',
    display = 'value', instant = false, onInit = null, autorun = true,
  } = config;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'générateur', 'generateur', 'générer', 'aléatoire'])],
    render() {
      return `
        <div class="tool-grid">
          <div class="tool-form">
            <div class="control-grid">${fieldsHTML(id, fields)}</div>
            <button type="button" class="btn btn--ink btn--block" data-gen="run">${icon('RefreshCw')}<span>${escapeHtml(buttonLabel)}</span></button>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label" data-gen="label">${escapeHtml(resultLabel)}</span>${copyButton(`${id}-copy`)}</div>
            ${display === 'text'
              ? `<pre class="text-output has-content" data-gen="value" tabindex="0">—</pre>`
              : `<div class="result-value" data-gen="value">—</div>`}
            <p class="result-sub" data-gen="sub"></p>
            <div class="breakdown" data-gen="rows"></div>
            <p class="text-output__note" data-gen="note" hidden></p>
          </aside>
        </div>`;
    },
    init(root) {
      const q = (name) => root.querySelector(`[data-gen="${name}"]`);
      const copyBtn = root.querySelector(`#${id}-copy`);
      const runBtn = q('run');
      const valueEl = q('value');
      const labelEl = q('label');
      const subEl = q('sub');
      const rowsEl = q('rows');
      const noteEl = q('note');
      let copyValue = '';
      let busy = false;

      async function execute() {
        if (busy) return;
        busy = true;
        if (runBtn) {
          runBtn.disabled = true;
          runBtn.classList.add('is-busy');
        }
        noteEl.hidden = false;
        noteEl.textContent = 'Traitement en cours…';
        noteEl.classList.remove('is-error');
        let out = null;
        try {
          out = await generate(readFields(fields, root));
        } catch (error) {
          console.error(`Erreur de génération (${id})`, error);
          out = {
            value: '—',
            sub: '',
            note: error?.message || 'Génération impossible avec ces réglages.',
            error: true,
          };
        } finally {
          busy = false;
          if (runBtn) {
            runBtn.disabled = false;
            runBtn.classList.remove('is-busy');
          }
        }
        if (!out) return;
        labelEl.textContent = out.label || resultLabel;
        valueEl.textContent = out.value ?? '—';
        subEl.textContent = out.sub || '';
        rowsEl.innerHTML = Array.isArray(out.rows) && out.rows.length ? breakdownRows(out.rows) : '';
        noteEl.hidden = !out.note;
        noteEl.textContent = out.note || '';
        noteEl.classList.toggle('is-error', Boolean(out.error));
        copyValue = out.copy || `${out.label || resultLabel} : ${out.value ?? ''}${out.sub ? ` (${out.sub})` : ''}`;
        copyBtn.disabled = !copyValue || out.value === '—';
        if (runBtn && !out.error) {
          runBtn.classList.remove('is-flash');
          void runBtn.offsetWidth;
          runBtn.classList.add('is-flash');
        }
      }

      runBtn.addEventListener('click', execute);
      root.querySelectorAll('[data-field]').forEach((el) => {
        if (el.tagName !== 'TEXTAREA') {
          el.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              execute();
            }
          });
        }
      });
      copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
      if (autorun) execute();
      else copyBtn.disabled = true;
      if (typeof onInit === 'function') onInit(root, { execute });
    },
  };
}

/* ----------------------------- Petits utilitaires ------------------------ */

export function splitLines(text) {
  return String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${fmtFlex(count, 0)} ${Math.abs(count) > 1 ? plural : singular}`;
}

export { fmt, fmtFlex };
