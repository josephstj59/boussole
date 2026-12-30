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
import { shadowDefaults } from './dev-lab.js';

const boxShadowGenerator = {
  id: 'box-shadow-generator',
  title: 'Box Shadow Generator',
  category: 'Développement et programmation',
  icon: 'Layers',
  accent: 'ink',
  description: 'Créez des ombres CSS simples ou multiples (décalage, flou, étendue, couleur, opacité, inset), avec aperçu en direct et code prêt à copier.',
  keywords: ['box-shadow', 'ombre', 'css', 'ombre portée', 'design', 'style', 'générateur', 'box shadow', 'ui', 'néomorphisme'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-section-head"><h3 class="lab-subtitle">Calques d’ombre</h3><button type="button" class="btn btn--ghost btn--sm" data-bsg="add">${icon('Plus')}<span>Ajouter un calque</span></button></div>
          <div class="lab-shadow-layers" data-bsg="layers"></div>
          <div class="field">
            <label for="bsg-shape">Forme de l’aperçu</label>
            <div class="select-wrap"><select class="select" id="bsg-shape" data-bsg="shape">
              <option value="rounded">Carte arrondie</option><option value="square">Carré</option><option value="circle">Cercle</option><option value="pill">Bouton pilule</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-bsg="copy">${icon('Copy')}<span>Copier le CSS</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-bsg="download">${icon('Download')}<span>.css</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-bsg="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-bsg="status" role="status" aria-live="polite">Réglez les calques : l’aperçu et le code se mettent à jour en direct.</p>
          <div class="note">${icon('Info')}<p>Chaque calque produit une ombre dans la liste <code>box-shadow</code>, dans l’ordre d’affichage : le premier calque est dessiné au-dessus des suivants. Les valeurs sont limitées à ±200 px pour garder un rendu raisonnable. Les réglages sont mémorisés dans ce navigateur.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu et code</span><span class="result-badge" data-bsg="badge">1 calque</span></div>
          <div class="lab-shadow-stage"><div class="lab-shadow-box is-rounded" data-bsg="preview"></div></div>
          <pre class="text-output" data-bsg="code" tabindex="0"></pre>
          <div class="breakdown" data-bsg="breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-bsg="${name}"]`);
    const layersEl = q('layers');
    const shapeSel = q('shape');
    const preview = q('preview');
    const codeEl = q('code');
    const badge = q('badge');
    const breakdown = q('breakdown');
    const status = q('status');
    let layers = shadowDefaults();

    function layerHTML(layer, index) {
      const id = (name) => `bsg-${index}-${name}`;
      const numberRow = (name, label, min, max, step) => `
        <div class="field">
          <div class="field-label-row"><label for="${id(name)}">${label}</label><output class="length-value" data-bsg-out="${index}-${name}" for="${id(name)}">${layer[name]}${name === 'opacity' ? '' : ' px'}</output></div>
          <input class="range" id="${id(name)}" type="range" min="${min}" max="${max}" step="${step}" value="${layer[name]}" data-bsg-layer="${index}" data-bsg-prop="${name}" />
        </div>`;
      return `
        <fieldset class="lab-layer" data-bsg-layer-card="${index}">
          <legend class="lab-layer__legend">Calque ${index + 1}${layers.length > 1 ? `<button type="button" class="lab-icon-btn lab-icon-btn--danger" data-bsg-remove="${index}" aria-label="Supprimer le calque ${index + 1}" title="Supprimer ce calque">${icon('Trash2')}</button>` : ''}</legend>
          <div class="control-grid">
            ${numberRow('x', 'Décalage X', -100, 100, 1)}
            ${numberRow('y', 'Décalage Y', -100, 100, 1)}
            ${numberRow('blur', 'Flou', 0, 100, 1)}
            ${numberRow('spread', 'Étendue', -50, 50, 1)}
            ${numberRow('opacity', 'Opacité', 0, 1, 0.01)}
            <div class="field">
              <label for="${id('color')}">Couleur</label>
              <div class="lab-color-row"><input type="color" id="${id('color')}" value="${escapeHtml(layer.color)}" data-bsg-layer="${index}" data-bsg-prop="color" /><code data-bsg-out="${index}-color">${escapeHtml(layer.color)}</code></div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" data-bsg-layer="${index}" data-bsg-prop="inset" ${layer.inset ? 'checked' : ''} /><span class="check__box">${icon('Check')}</span><span class="check__label">Ombre intérieure (inset)</span></label>
        </fieldset>`;
    }
    function formatOut(prop, value) {
      return prop === 'opacity' ? Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : `${value} px`;
    }
    function refresh() {
      layers = layers.map((layer) => normalizeShadowLayer(layer));
      const shadow = buildBoxShadow(layers);
      preview.style.boxShadow = shadow;
      preview.dataset.shape = shapeSel.value;
      const css = `.carte {\n  box-shadow: ${shadow};\n}`;
      codeEl.textContent = css;
      codeEl.dataset.code = css;
      badge.textContent = `${layers.length} calque${layers.length > 1 ? 's' : ''}`;
      breakdown.innerHTML = layers.map((layer, index) => `<div class="breakdown__row"><div><span>Calque ${index + 1}${layer.inset ? ' (inset)' : ''}</span><small>${layer.x} px / ${layer.y} px · flou ${layer.blur} px · étendue ${layer.spread} px</small></div><strong>${Math.round(layer.opacity * 100)} %</strong></div>`).join('');
      savePrefs('box-shadow-generator', { layers, shape: shapeSel.value });
    }
    function renderLayers() {
      layersEl.innerHTML = layers.map((layer, index) => layerHTML(layer, index)).join('');
      refresh();
    }
    layersEl.addEventListener('input', (event) => {
      const target = event.target.closest('[data-bsg-layer]');
      if (!target) return;
      const index = Number(target.dataset.bsgLayer);
      const prop = target.dataset.bsgProp;
      const layer = layers[index];
      if (!layer) return;
      if (prop === 'color') layer.color = target.value;
      else if (prop === 'inset') layer.inset = target.checked;
      else layer[prop] = Number(target.value);
      const out = layersEl.querySelector(`[data-bsg-out="${index}-${prop}"]`);
      if (out) out.textContent = prop === 'color' ? layer.color : formatOut(prop, layer[prop]);
      refresh();
    });
    layersEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-bsg-remove]');
      if (!button) return;
      const index = Number(button.dataset.bsgRemove);
      if (layers.length <= 1) return;
      layers.splice(index, 1);
      renderLayers();
      setStatus(status, 'Calque supprimé.', 'success');
    });
    q('add').addEventListener('click', () => {
      if (layers.length >= 4) { setStatus(status, 'Quatre calques au maximum pour garder une ombre lisible.', 'error'); return; }
      layers.push({ x: 0, y: Math.round((Math.random() - 0.5) * 20), blur: 30, spread: 0, color: ['#2563eb', '#dc2626', '#f59e0b', '#111111'][layers.length % 4], opacity: 0.35, inset: false });
      renderLayers();
      setStatus(status, `Calque ${layers.length} ajouté (4 maximum).`, 'success');
    });
    shapeSel.addEventListener('change', () => refresh());
    q('copy').addEventListener('click', () => copyText(codeEl.textContent, q('copy')));
    q('download').addEventListener('click', () => {
      downloadText('ombre.css', `${codeEl.textContent}\n`, 'text/css;charset=utf-8');
      showToast('Fichier CSS téléchargé');
    });
    q('reset').addEventListener('click', () => {
      layers = shadowDefaults();
      shapeSel.value = 'rounded';
      clearPrefs('box-shadow-generator');
      renderLayers();
      setStatus(status, 'Générateur d’ombres réinitialisé.', 'success');
    });
    const saved = loadPrefs('box-shadow-generator', null);
    if (saved && typeof saved === 'object' && Array.isArray(saved.layers) && saved.layers.length) {
      layers = saved.layers.slice(0, 4).map((layer) => normalizeShadowLayer(layer));
      if (['rounded', 'square', 'circle', 'pill'].includes(saved.shape)) shapeSel.value = saved.shape;
    }
    renderLayers();
  },
};

/* ==========================================================================
   4. SVG Path Editor
   ========================================================================== */

export const SVG_W = 400;
export const SVG_H = 300;
export const SVG_DEFAULT_PATH = 'M 40 200 C 90 60 180 60 200 150 S 310 240 360 100';

export const devLabTools2 = [
  boxShadowGenerator,
];
