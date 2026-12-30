import {
  icon, escapeHtml, copyText, showToast, formatFileSize,
} from '../lib/ui.js';
import { downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs,
} from '../lib/lab-utils.js';
import {
  decodeJwt, JWT_CLAIMS, jwtTimeInfo, validateCron, describeCron, nextCronRuns,
  parseSvgPath, serializeSvgPath, svgDocumentFromPath, ANIMATION_TYPES, buildAnimationCss,
  normalizeShadowLayer, buildBoxShadow, textToAsciiBanner, imageToAscii,
} from '../lib/dev-lab.js';
import { SVG_W, SVG_H, SVG_DEFAULT_PATH } from './dev-lab-2.js';

const svgPathEditor = {
  id: 'svg-path-editor',
  title: 'SVG Path Editor',
  category: 'Développement et programmation',
  icon: 'PenLine',
  accent: 'blue',
  description: 'Modifiez visuellement un tracé SVG : déplacez les points d’ancrage et les poignées de courbe à la souris ou au doigt, ajoutez des segments, puis copiez le résultat.',
  keywords: ['svg', 'path', 'tracé', 'éditeur', 'vecteur', 'courbe', 'bézier', 'svg path editor', 'dessin', 'graphique', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-svg-stage">
            <svg class="lab-svg-canvas" data-svg="canvas" viewBox="0 0 ${SVG_W} ${SVG_H}" role="application" aria-label="Éditeur de tracé SVG : faites glisser les points pour modifier la courbe">
              <defs><pattern id="svg-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(28,27,24,0.08)" stroke-width="1" /></pattern></defs>
              <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="#fffdf8" /><rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="url(#svg-grid)" />
              <g data-svg="guides"></g>
              <path data-svg="path" fill="none" stroke="#1c1b18" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
              <g data-svg="handles"></g>
            </svg>
          </div>
          <p class="hint">Faites glisser les ronds pour déplacer les points (les petits losanges sont les poignées de courbe). Le canevas mesure 400 × 300 unités.</p>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-svg="add-line">${icon('Plus')}<span>Segment</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="add-curve">${icon('Plus')}<span>Courbe</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="close">${icon('Combine')}<span>Fermer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="remove-last">${icon('Minus')}<span>Dernier point</span></button>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="svg-x">Point sélectionné — X</label>
              <div class="control"><input class="input" id="svg-x" type="number" step="0.5" min="0" max="${SVG_W}" value="0" data-svg="pt-x" disabled /><span class="control__suffix">u</span></div>
            </div>
            <div class="field">
              <label for="svg-y">Point sélectionné — Y</label>
              <div class="control"><input class="input" id="svg-y" type="number" step="0.5" min="0" max="${SVG_H}" value="0" data-svg="pt-y" disabled /><span class="control__suffix">u</span></div>
            </div>
            <div class="field">
              <label for="svg-stroke">Couleur du trait</label>
              <div class="lab-color-row"><input type="color" id="svg-stroke" value="#1c1b18" data-svg="stroke" /><code data-svg="stroke-code">#1c1b18</code></div>
            </div>
            <div class="field">
              <label for="svg-width">Épaisseur du trait</label>
              <div class="control"><input class="input" id="svg-width" type="number" min="1" max="20" step="1" value="3" data-svg="width" /><span class="control__suffix">u</span></div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" data-svg="fill-on" /><span class="check__box">${icon('Check')}</span><span class="check__label">Remplir la forme</span></label>
          <div class="field" data-svg="fill-field" hidden>
            <label for="svg-fill">Couleur de remplissage</label>
            <div class="lab-color-row"><input type="color" id="svg-fill" value="#f59e0b" data-svg="fill" /><code data-svg="fill-code">#f59e0b</code></div>
          </div>
          <div class="field">
            <label for="svg-import">Importer un attribut « d » existant (commandes M, L, H, V, C, S, Q, T, Z)</label>
            <textarea class="textarea mono" id="svg-import" rows="2" spellcheck="false" placeholder="M 40 200 C 90 60 180 60 200 150"></textarea>
            <div class="inline-actions" style="margin-top:6px"><button type="button" class="btn btn--ghost btn--sm" data-svg="import">${icon('Upload')}<span>Importer le tracé</span></button></div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink btn--sm" data-svg="copy-d">${icon('Copy')}<span>Copier le tracé (d)</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="copy-svg">${icon('Copy')}<span>Copier le SVG</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="download">${icon('Download')}<span>Télécharger .svg</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-svg="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-svg="status" role="status" aria-live="polite">Faites glisser un point pour modifier le tracé.</p>
          <div class="note">${icon('Info')}<p>Les commandes relatives et raccourcies (H, V, S, T) sont converties en segments et courbes absolus (M, L, C, Q, Z) pour l’édition. Les arcs (A) ne sont pas pris en charge. Le rendu et l’export sont entièrement locaux.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Code du tracé</span><span class="result-badge" data-svg="badge">3 commandes</span></div>
          <label class="lab-sr-only" for="svg-out">Attribut d du tracé</label>
          <textarea class="textarea mono" id="svg-out" rows="4" readonly data-svg="out"></textarea>
          <h3 class="lab-subtitle">Document SVG exporté</h3>
          <pre class="text-output" data-svg="svg-code" tabindex="0"></pre>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-svg="${name}"]`);
    const canvas = q('canvas');
    const guides = q('guides');
    const pathEl = q('path');
    const handles = q('handles');
    const out = q('out');
    const svgCode = q('svg-code');
    const badge = q('badge');
    const status = q('status');
    const ptX = q('pt-x');
    const ptY = q('pt-y');
    const strokeInput = q('stroke');
    const strokeCode = q('stroke-code');
    const widthInput = q('width');
    const fillOn = q('fill-on');
    const fillField = q('fill-field');
    const fillInput = q('fill');
    const fillCode = q('fill-code');
    const importArea = root.querySelector('#svg-import');
    let commands = parseSvgPath(SVG_DEFAULT_PATH);
    let selected = null;
    let drag = null;
    let saveTimer = 0;

    const fmt = (value) => {
      const rounded = Math.round(Number(value) * 10) / 10;
      return String(Object.is(rounded, -0) ? 0 : rounded);
    };
    const roundTo = (value, max) => clamp(Math.round(Number(value) * 10) / 10, 0, max);
    function anchorList() {
      const list = [];
      for (let ci = 0; ci < commands.length; ci += 1) {
        const command = commands[ci];
        command.pts.forEach((point, pi) => {
          const control = (command.type === 'C' && pi < 2) || (command.type === 'Q' && pi === 0);
          list.push({ ci, pi, point, control });
        });
      }
      return list;
    }
    function fillValue() {
      return fillOn.checked ? fillInput.value : 'none';
    }
    function svgText() {
      return svgDocumentFromPath(out.value, { width: SVG_W, height: SVG_H, stroke: strokeInput.value, fill: fillValue(), strokeWidth: Number(widthInput.value) || 3 });
    }
    function scheduleSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        savePrefs('svg-path-editor', {
          d: out.value, stroke: strokeInput.value, strokeWidth: Number(widthInput.value) || 3,
          fillOn: fillOn.checked, fill: fillInput.value,
        });
      }, 350);
    }
    function updateOutputs() {
      const d = serializeSvgPath(commands);
      out.value = d;
      pathEl.setAttribute('d', d);
      pathEl.setAttribute('stroke', strokeInput.value);
      pathEl.setAttribute('stroke-width', String(clamp(Number(widthInput.value) || 3, 1, 20)));
      pathEl.setAttribute('fill', fillValue());
      svgCode.textContent = svgText();
      badge.textContent = `${commands.length} commande${commands.length > 1 ? 's' : ''}`;
    }
    function syncSelectionInputs() {
      if (!selected || !commands[selected.ci]?.pts?.[selected.pi]) {
        selected = null;
        ptX.disabled = true;
        ptY.disabled = true;
        return;
      }
      const point = commands[selected.ci].pts[selected.pi];
      ptX.disabled = false;
      ptY.disabled = false;
      ptX.value = fmt(point.x);
      ptY.value = fmt(point.y);
    }
    function renderHandles() {
      let prev = { x: 0, y: 0 };
      let start = { x: 0, y: 0 };
      const guideParts = [];
      const handleParts = [];
      const line = (a, b) => `<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="rgba(37,99,235,0.45)" stroke-width="1" stroke-dasharray="4 4" />`;
      commands.forEach((command, ci) => {
        if (command.type === 'Z') {
          guideParts.push(`<line x1="${fmt(prev.x)}" y1="${fmt(prev.y)}" x2="${fmt(start.x)}" y2="${fmt(start.y)}" stroke="rgba(120,113,100,0.35)" stroke-width="1" stroke-dasharray="2 5" />`);
          prev = { ...start };
          return;
        }
        const pts = command.pts;
        if (command.type === 'M') {
          start = { ...pts[0] };
          prev = { ...pts[0] };
        } else if (command.type === 'L') {
          guideParts.push(`<line x1="${fmt(prev.x)}" y1="${fmt(prev.y)}" x2="${fmt(pts[0].x)}" y2="${fmt(pts[0].y)}" stroke="rgba(120,113,100,0.22)" stroke-width="1" />`);
          prev = { ...pts[0] };
        } else if (command.type === 'C') {
          guideParts.push(line(prev, pts[0]));
          guideParts.push(line(pts[1], pts[2]));
          prev = { ...pts[2] };
        } else if (command.type === 'Q') {
          guideParts.push(line(prev, pts[0]));
          guideParts.push(line(pts[0], pts[1]));
          prev = { ...pts[1] };
        }
        pts.forEach((point, pi) => {
          const control = (command.type === 'C' && pi < 2) || (command.type === 'Q' && pi === 0);
          const isSelected = selected && selected.ci === ci && selected.pi === pi;
          const radius = control ? 5.5 : 7.5;
          handleParts.push(`<circle class="lab-svg-handle${control ? ' is-control' : ''}${isSelected ? ' is-selected' : ''}" data-svg-cmd="${ci}" data-svg-pt="${pi}" cx="${fmt(point.x)}" cy="${fmt(point.y)}" r="${radius}" fill="${control ? '#ffffff' : '#2563eb'}" stroke="${control ? '#2563eb' : '#ffffff'}" stroke-width="2" />`);
        });
      });
      guides.innerHTML = guideParts.join('');
      handles.innerHTML = handleParts.join('');
    }
    function renderAll() {
      updateOutputs();
      renderHandles();
      syncSelectionInputs();
      scheduleSave();
    }
    function toSvgPoint(event) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: roundTo(((event.clientX - rect.left) / Math.max(1, rect.width)) * SVG_W, SVG_W),
        y: roundTo(((event.clientY - rect.top) / Math.max(1, rect.height)) * SVG_H, SVG_H),
      };
    }
    function endDrag(event) {
      if (!drag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
      try { if (drag.pointerId !== undefined && canvas.hasPointerCapture?.(drag.pointerId)) canvas.releasePointerCapture(drag.pointerId); } catch { /* ignoré */ }
      drag = null;
    }
    canvas.addEventListener('pointerdown', (event) => {
      const target = event.target.closest?.('[data-svg-cmd]');
      if (!target) return;
      event.preventDefault();
      const ci = Number(target.dataset.svgCmd);
      const pi = Number(target.dataset.svgPt);
      selected = { ci, pi };
      drag = { ci, pi, pointerId: event.pointerId };
      try { canvas.setPointerCapture?.(event.pointerId); } catch { /* ignoré */ }
      renderHandles();
      syncSelectionInputs();
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const command = commands[drag.ci];
      if (!command?.pts?.[drag.pi]) return;
      const point = toSvgPoint(event);
      command.pts[drag.pi] = point;
      updateOutputs();
      renderHandles();
      ptX.value = fmt(point.x);
      ptY.value = fmt(point.y);
      scheduleSave();
    });
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', () => { drag = null; });
    ptX.addEventListener('input', () => {
      if (!selected || !commands[selected.ci]?.pts?.[selected.pi]) return;
      commands[selected.ci].pts[selected.pi].x = roundTo(ptX.value, SVG_W);
      updateOutputs();
      renderHandles();
      scheduleSave();
    });
    ptY.addEventListener('input', () => {
      if (!selected || !commands[selected.ci]?.pts?.[selected.pi]) return;
      commands[selected.ci].pts[selected.pi].y = roundTo(ptY.value, SVG_H);
      updateOutputs();
      renderHandles();
      scheduleSave();
    });
    [ptX, ptY].forEach((input) => input.addEventListener('change', () => syncSelectionInputs()));

    function endAnchor() {
      let current = { x: 40, y: 40 };
      let start = current;
      for (const command of commands) {
        if (command.type === 'M') { current = { ...command.pts[0] }; start = { ...current }; }
        else if (command.pts.length) current = { ...command.pts[command.pts.length - 1] };
        else if (command.type === 'Z') current = { ...start };
      }
      return current;
    }
    q('add-line').addEventListener('click', () => {
      const anchor = endAnchor();
      commands.push({ type: 'L', pts: [{ x: roundTo(anchor.x + 40, SVG_W), y: roundTo(anchor.y + 30, SVG_H) }] });
      selected = { ci: commands.length - 1, pi: 0 };
      renderAll();
      setStatus(status, 'Segment ajouté : faites glisser le nouveau point pour l’ajuster.', 'success');
    });
    q('add-curve').addEventListener('click', () => {
      const anchor = endAnchor();
      const end = { x: roundTo(anchor.x + 60, SVG_W), y: roundTo(anchor.y - 40, SVG_H) };
      commands.push({
        type: 'C',
        pts: [
          { x: roundTo(anchor.x + 20, SVG_W), y: roundTo(anchor.y - 40, SVG_H) },
          { x: roundTo(anchor.x + 40, SVG_W), y: roundTo(anchor.y - 50, SVG_H) },
          end,
        ],
      });
      selected = { ci: commands.length - 1, pi: 2 };
      renderAll();
      setStatus(status, 'Courbe ajoutée : déplacez ses points et ses poignées pour la dessiner.', 'success');
    });
    q('close').addEventListener('click', () => {
      if (commands.length < 2) { setStatus(status, 'Ajoutez au moins un segment avant de fermer le tracé.', 'error'); return; }
      if (commands[commands.length - 1].type === 'Z') { setStatus(status, 'Le tracé est déjà fermé (commande Z).', ''); return; }
      commands.push({ type: 'Z', pts: [] });
      renderAll();
      setStatus(status, 'Tracé fermé (commande Z).', 'success');
    });
    q('remove-last').addEventListener('click', () => {
      if (commands.length <= 1) { setStatus(status, 'Impossible de supprimer le point de départ : le tracé doit commencer par une commande M.', 'error'); return; }
      commands.pop();
      if (selected && selected.ci >= commands.length) selected = null;
      renderAll();
      setStatus(status, 'Dernière commande supprimée.', 'success');
    });
    q('import').addEventListener('click', () => {
      const text = importArea.value.trim();
      if (!text) { setStatus(status, 'Collez d’abord un attribut « d » à importer.', 'error'); return; }
      try {
        const parsed = parseSvgPath(text);
        const outside = parsed.some((command) => command.pts.some((point) => point.x < 0 || point.x > SVG_W || point.y < 0 || point.y > SVG_H));
        commands = parsed;
        selected = null;
        // Les points hors du canevas sont ramenés dans la zone visible pour rester éditables.
        commands.forEach((command) => command.pts.forEach((point) => {
          point.x = roundTo(point.x, SVG_W);
          point.y = roundTo(point.y, SVG_H);
        }));
        renderAll();
        setStatus(status, outside
          ? 'Tracé importé, mais certains points sortaient du canevas 400 × 300 : ils ont été ramenés dans la zone visible.'
          : 'Tracé importé : faites glisser les points pour l’ajuster.', outside ? '' : 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Tracé SVG illisible.', 'error');
      }
    });
    strokeInput.addEventListener('input', () => { strokeCode.textContent = strokeInput.value; renderAll(); });
    widthInput.addEventListener('input', () => {
      widthInput.value = String(clamp(Math.round(Number(widthInput.value) || 3), 1, 20));
      renderAll();
    });
    fillOn.addEventListener('change', () => {
      fillField.hidden = !fillOn.checked;
      renderAll();
    });
    fillInput.addEventListener('input', () => { fillCode.textContent = fillInput.value; renderAll(); });
    q('copy-d').addEventListener('click', () => copyText(out.value, q('copy-d')));
    q('copy-svg').addEventListener('click', () => copyText(svgText(), q('copy-svg')));
    q('download').addEventListener('click', () => {
      downloadText('trace.svg', svgText(), 'image/svg+xml;charset=utf-8');
      showToast('Fichier SVG téléchargé');
    });
    q('reset').addEventListener('click', () => {
      commands = parseSvgPath(SVG_DEFAULT_PATH);
      selected = null;
      strokeInput.value = '#1c1b18'; strokeCode.textContent = '#1c1b18';
      widthInput.value = '3';
      fillOn.checked = false; fillField.hidden = true;
      fillInput.value = '#f59e0b'; fillCode.textContent = '#f59e0b';
      importArea.value = '';
      clearPrefs('svg-path-editor');
      renderAll();
      setStatus(status, 'Éditeur réinitialisé avec le tracé d’exemple.', 'success');
    });
    const saved = loadPrefs('svg-path-editor', null);
    if (saved && typeof saved === 'object') {
      if (typeof saved.d === 'string' && saved.d.trim()) {
        try { commands = parseSvgPath(saved.d); } catch { commands = parseSvgPath(SVG_DEFAULT_PATH); }
      }
      if (/^#[0-9a-f]{6}$/i.test(saved.stroke || '')) { strokeInput.value = saved.stroke; strokeCode.textContent = saved.stroke; }
      if (saved.strokeWidth !== undefined) widthInput.value = String(clamp(Math.round(Number(saved.strokeWidth) || 3), 1, 20));
      if (typeof saved.fillOn === 'boolean') { fillOn.checked = saved.fillOn; fillField.hidden = !saved.fillOn; }
      if (/^#[0-9a-f]{6}$/i.test(saved.fill || '')) { fillInput.value = saved.fill; fillCode.textContent = saved.fill; }
    }
    renderAll();
    return () => { clearTimeout(saveTimer); endDrag(); };
  },
};

/* ==========================================================================
   5. Cron Expression Generator
   ========================================================================== */

export const CRON_PRESETS = [
  { value: '0 9 * * 1-5', label: 'Jours ouvrés à 09:00' },
  { value: '0 9 * * *', label: 'Chaque jour à 09:00' },
  { value: '30 8 * * 1', label: 'Chaque lundi à 08:30' },
  { value: '0 * * * *', label: 'Toutes les heures (à l’heure pile)' },
  { value: '*/15 * * * *', label: 'Toutes les 15 minutes' },
  { value: '0 0 1 * *', label: 'Le 1er de chaque mois à minuit' },
  { value: '0 18 * * 1-5', label: 'Jours ouvrés à 18:00' },
  { value: '0 8,12,18 * * *', label: 'Chaque jour à 08:00, 12:00 et 18:00' },
  { value: '* * * * *', label: 'Chaque minute' },
];
export const CRON_DEFAULT = '0 9 * * 1-5';
export const CRON_FIELDS = [
  { key: 'minute', label: 'Minute', hint: '0-59 · * · */5 · 1,15 · 10-20' },
  { key: 'hour', label: 'Heure', hint: '0-23 · * · */2 · 9,17' },
  { key: 'dom', label: 'Jour du mois', hint: '1-31 · * · 1,15' },
  { key: 'month', label: 'Mois', hint: '1-12 · * · 1-6' },
  { key: 'dow', label: 'Jour de la semaine', hint: '0 = dimanche … 6 = samedi · 7 = dimanche · 1-5 = lundi-vendredi' },
];

export const devLabTools3 = [
  svgPathEditor,
];
