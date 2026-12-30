import {
  icon, escapeHtml, showToast, debounce,
} from '../lib/ui.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs, loadImageFile, imageToCanvas, downloadCanvas,
  safeBaseName,
} from '../lib/lab-utils.js';
import {
  makeSeamlessRGBA, adjustBrightnessContrast, anaglyphRGBA, computeGridLayout, halftoneDotRadius,
  patternColorAt, PATTERN_TYPES,
} from '../lib/image-lab.js';

const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const RESET_BUTTON = `<button type="button" class="btn btn--ghost btn--sm" data-img-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>`;

export function checkImageFile(file, maxBytes = IMAGE_MAX_BYTES) {
  if (!file) throw new Error('Choisissez une image (PNG, JPG, WebP, GIF ou AVIF).');
  if (file.size > maxBytes) {
    throw new Error(`« ${file.name} » dépasse ${Math.round(maxBytes / 1048576)} Mo. Utilisez une image plus légère.`);
  }
}

export function updateRangeLabel(input, output, suffix = '') {
  if (input && output) output.textContent = `${input.value}${suffix}`;
}

/* ==========================================================================
   1. Seamless Texture Generator
   ========================================================================== */

const seamlessTextureGenerator = {
  id: 'seamless-texture-generator',
  title: 'Seamless Texture Generator',
  category: 'Images et photographie',
  icon: 'Grid3x3',
  accent: 'blue',
  description: 'Transformez une image en texture répétable sans raccord visible, avec fondu réglable, aperçu 2 × 2 et export PNG.',
  keywords: ['texture', 'seamless', 'sans raccord', 'motif répétable', 'tile', 'fond', 'pattern', 'seamless texture'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="stg-file">
            <span class="file-drop__icon">${icon('ImagePlus')}</span>
            <strong>Choisir une image</strong>
            <small>PNG, JPG, WebP, GIF ou AVIF · 20 Mo maximum · traitement local</small>
            <input type="file" id="stg-file" accept="image/*" />
          </label>
          <div class="control-grid">
            <div class="field">
              <label for="stg-mode">Méthode</label>
              <div class="select-wrap"><select class="select" id="stg-mode" data-stg="mode">
                <option value="blend">Décalage + fondu (recommandé)</option>
                <option value="mirror">Miroir (raccord garanti)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="stg-size">Taille de sortie</label>
              <div class="select-wrap"><select class="select" id="stg-size" data-stg="size">
                <option value="512">512 px max</option>
                <option value="768">768 px max</option>
                <option value="1024" selected>1024 px max</option>
                <option value="1280">1280 px max</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="field">
            <div class="field-label-row"><label for="stg-blend">Largeur du fondu</label><output class="length-value" data-stg="blend-out">20 %</output></div>
            <input class="range" id="stg-blend" type="range" min="5" max="50" step="1" value="20" data-stg="blend" />
            <p class="hint">Plus le fondu est large, plus le raccord est doux, mais plus les zones mélangées sont visibles.</p>
          </div>
          <div class="control-grid">
            <div class="field">
              <div class="field-label-row"><label for="stg-brightness">Luminosité</label><output class="length-value" data-stg="brightness-out">0</output></div>
              <input class="range" id="stg-brightness" type="range" min="-50" max="50" step="1" value="0" data-stg="brightness" />
            </div>
            <div class="field">
              <div class="field-label-row"><label for="stg-contrast">Contraste</label><output class="length-value" data-stg="contrast-out">0</output></div>
              <input class="range" id="stg-contrast" type="range" min="-50" max="50" step="1" value="0" data-stg="contrast" />
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-stg="run" disabled>${icon('RefreshCw')}<span>Générer la texture</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-stg="status" role="status" aria-live="polite">Choisissez une image pour créer une texture sans raccord.</p>
          <div class="note">${icon('ShieldCheck')}<p>L’image reste dans votre navigateur. La méthode « décalage + fondu » mélange l’image avec sa version décalée d’une demi-taille pour rendre les bords continus ; la méthode « miroir » duplique l’image en symétrie, ce qui garantit un raccord invisible.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Texture répétable</span><span class="result-badge" data-stg="badge" hidden></span></div>
          <div class="img-placeholder" data-stg="empty">
            <span class="img-placeholder__icon">${icon('Grid3x3')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image puis lancez la génération.</p>
          </div>
          <div data-stg="panel" hidden>
            <div class="lab-canvas-wrap"><canvas data-stg="preview" width="480" height="480" aria-label="Aperçu de la texture répétée deux fois par deux"></canvas></div>
            <p class="hint">Aperçu répété 2 × 2 : les raccords doivent être invisibles au centre et sur les bords.</p>
            <div class="img-stats" data-stg="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-stg="download">${icon('Download')}<span>Télécharger la texture (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-stg="${name}"]`);
    const fileInput = root.querySelector('#stg-file');
    const modeSel = q('mode');
    const sizeSel = q('size');
    const blend = q('blend');
    const brightness = q('brightness');
    const contrast = q('contrast');
    const runBtn = q('run');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const preview = q('preview');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let image = null;
    let fileName = '';
    let output = null;
    let objectUrl = '';

    function paintLabels() {
      updateRangeLabel(blend, q('blend-out'), ' %');
      updateRangeLabel(brightness, q('brightness-out'), '');
      updateRangeLabel(contrast, q('contrast-out'), '');
    }
    function save() {
      savePrefs('seamless-texture', {
        mode: modeSel.value, size: sizeSel.value, blend: blend.value, brightness: brightness.value, contrast: contrast.value,
      });
    }
    function resetResult() {
      output = null;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      stats.innerHTML = '';
    }
    function drawPreview(tile) {
      const ctx = preview.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, preview.width, preview.height);
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 2; col += 1) {
          ctx.drawImage(tile, col * 240, row * 240, 240, 240);
        }
      }
    }
    function generate() {
      if (!image) return;
      try {
        const maxSize = Number(sizeSel.value) || 1024;
        const blendValue = clamp(Number(blend.value) / 100, 0.05, 0.5);
        const bright = Number(brightness.value) || 0;
        const contr = Number(contrast.value) || 0;
        const out = document.createElement('canvas');
        if (modeSel.value === 'mirror') {
          const base = imageToCanvas(image, Math.max(64, Math.floor(maxSize / 2)));
          const data = base.ctx.getImageData(0, 0, base.width, base.height);
          const adjusted = bright || contr ? adjustBrightnessContrast(data.data, bright, contr) : data.data;
          const temp = document.createElement('canvas');
          temp.width = base.width;
          temp.height = base.height;
          temp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(adjusted), base.width, base.height), 0, 0);
          out.width = base.width * 2;
          out.height = base.height * 2;
          const ctx = out.getContext('2d');
          ctx.drawImage(temp, 0, 0);
          ctx.save(); ctx.translate(out.width, 0); ctx.scale(-1, 1); ctx.drawImage(temp, 0, 0); ctx.restore();
          ctx.save(); ctx.translate(0, out.height); ctx.scale(1, -1); ctx.drawImage(temp, 0, 0); ctx.restore();
          ctx.save(); ctx.translate(out.width, out.height); ctx.scale(-1, -1); ctx.drawImage(temp, 0, 0); ctx.restore();
        } else {
          const base = imageToCanvas(image, maxSize);
          const source = base.ctx.getImageData(0, 0, base.width, base.height);
          let pixels = makeSeamlessRGBA(source.data, base.width, base.height, { blend: blendValue });
          if (bright || contr) pixels = adjustBrightnessContrast(pixels, bright, contr);
          out.width = base.width;
          out.height = base.height;
          out.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), base.width, base.height), 0, 0);
        }
        output = out;
        drawPreview(out);
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = modeSel.value === 'mirror' ? 'Miroir' : 'Fondu';
        stats.innerHTML = [
          ['Dimensions', `${out.width} × ${out.height} px`],
          ['Méthode', modeSel.value === 'mirror' ? 'Miroir (symétrie)' : `Décalage + fondu ${Math.round(blendValue * 100)} %`],
          ['Source', fileName],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setStatus(status, `Texture prête : ${out.width} × ${out.height} px. Vérifiez l’aperçu répété puis téléchargez le PNG.`, 'success');
      } catch (error) {
        resetResult();
        setStatus(status, error?.message || 'Génération impossible avec ces réglages.', 'error');
      }
    }
    const schedule = debounce(() => { paintLabels(); save(); if (image) generate(); }, 160);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      image = null;
      runBtn.disabled = true;
      resetResult();
      if (!file) { setStatus(status, 'Choisissez une image pour créer une texture sans raccord.'); return; }
      setStatus(status, `Lecture de « ${file.name} »…`);
      try {
        checkImageFile(file);
        image = await loadImageFile(file);
        fileName = file.name;
        runBtn.disabled = false;
        generate();
      } catch (error) {
        image = null;
        setStatus(status, error?.message || 'Lecture de l’image impossible.', 'error');
      }
    });
    runBtn.addEventListener('click', generate);
    [modeSel, sizeSel].forEach((el) => el.addEventListener('change', schedule));
    [blend, brightness, contrast].forEach((el) => el.addEventListener('input', () => { paintLabels(); schedule(); }));
    downloadBtn.addEventListener('click', async () => {
      if (!output) return;
      try {
        await downloadCanvas(output, `boussole-texture-${safeBaseName(fileName, 'image')}-sans-raccord.png`, 'image/png');
        showToast('Texture téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      fileInput.value = '';
      image = null;
      fileName = '';
      modeSel.value = 'blend';
      sizeSel.value = '1024';
      blend.value = '20';
      brightness.value = '0';
      contrast.value = '0';
      runBtn.disabled = true;
      paintLabels();
      savePrefs('seamless-texture', {});
      clearPrefs('seamless-texture');
      resetResult();
      setStatus(status, 'Choisissez une image pour créer une texture sans raccord.');
    });
    const prefs = loadPrefs('seamless-texture', null);
    if (prefs && typeof prefs === 'object') {
      if (['blend', 'mirror'].includes(prefs.mode)) modeSel.value = prefs.mode;
      if (['512', '768', '1024', '1280'].includes(String(prefs.size))) sizeSel.value = String(prefs.size);
      if (prefs.blend !== undefined) blend.value = String(clamp(Number(prefs.blend) || 20, 5, 50));
      if (prefs.brightness !== undefined) brightness.value = String(clamp(Number(prefs.brightness) || 0, -50, 50));
      if (prefs.contrast !== undefined) contrast.value = String(clamp(Number(prefs.contrast) || 0, -50, 50));
    }
    paintLabels();
    downloadBtn.disabled = true;
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  },
};

/* ==========================================================================
   2. 3D Anaglyph Generator
   ========================================================================== */

const anaglyph3dGenerator = {
  id: '3d-anaglyph-generator',
  title: '3D Anaglyph Generator',
  category: 'Images et photographie',
  icon: 'Eye',
  accent: 'red',
  description: 'Transformez une image en anaglyphe 3D rouge et cyan, à regarder avec des lunettes 3D classiques, et exportez le résultat.',
  keywords: ['anaglyphe', '3d', 'rouge cyan', 'relief', 'lunettes 3d', 'stéréo', 'anaglyph', 'image 3d'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="ag-file">
            <span class="file-drop__icon">${icon('ImagePlus')}</span>
            <strong>Choisir une image</strong>
            <small>PNG, JPG, WebP, GIF ou AVIF · 20 Mo maximum · traitement local</small>
            <input type="file" id="ag-file" accept="image/*" />
          </label>
          <div class="field">
            <div class="field-label-row"><label for="ag-shift">Décalage stéréo (profondeur)</label><output class="length-value" data-ag="shift-out">8 px</output></div>
            <input class="range" id="ag-shift" type="range" min="1" max="30" step="1" value="8" data-ag="shift" />
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="ag-mode">Disposition des couleurs</label>
              <div class="select-wrap"><select class="select" id="ag-mode" data-ag="mode">
                <option value="red-cyan">Rouge à gauche, cyan à droite (classique)</option>
                <option value="cyan-red">Cyan à gauche, rouge à droite</option>
                <option value="mono">Luminance décalée (rouge / cyan)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field field--check">
              <label class="check"><input type="checkbox" data-ag="relief" /><span class="check__box">${icon('Check')}</span><span class="check__label">Relief selon la luminosité</span></label>
              <p class="hint">Les zones claires sont plus décalées que les zones sombres.</p>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-ag="run" disabled>${icon('RefreshCw')}<span>Créer l’anaglyphe</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-ag="status" role="status" aria-live="polite">Choisissez une image pour créer un anaglyphe 3D.</p>
          <div class="note">${icon('Info')}<p>Un anaglyphe créé à partir d’une seule photo est un effet artistique : le relief est simulé par le décalage des canaux rouge et cyan. Pour un vrai relief stéréo, il faut deux photos prises d’un point de vue légèrement différent. À regarder avec des lunettes 3D rouge/cyan.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Anaglyphe 3D</span><span class="result-badge" data-ag="badge" hidden></span></div>
          <div class="img-placeholder" data-ag="empty">
            <span class="img-placeholder__icon">${icon('Eye')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image puis réglez la profondeur.</p>
          </div>
          <div data-ag="panel" hidden>
            <div class="lab-canvas-wrap"><canvas data-ag="preview" aria-label="Aperçu de l’image en anaglyphe rouge et cyan"></canvas></div>
            <div class="img-stats" data-ag="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-ag="download">${icon('Download')}<span>Télécharger l’anaglyphe (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ag="${name}"]`);
    const fileInput = root.querySelector('#ag-file');
    const shift = q('shift');
    const mode = q('mode');
    const relief = q('relief');
    const runBtn = q('run');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const preview = q('preview');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let image = null;
    let fileName = '';
    let ready = false;

    function generate() {
      if (!image) return;
      try {
        const base = imageToCanvas(image, 1500);
        const source = base.ctx.getImageData(0, 0, base.width, base.height);
        const shiftValue = Number(shift.value) || 8;
        const pixels = anaglyphRGBA(source.data, base.width, base.height, {
          shift: shiftValue, mode: mode.value, relief: relief.checked,
        });
        preview.width = base.width;
        preview.height = base.height;
        preview.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), base.width, base.height), 0, 0);
        ready = true;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${shiftValue} px`;
        stats.innerHTML = [
          ['Dimensions', `${base.width} × ${base.height} px`],
          ['Décalage', `${shiftValue} px`],
          ['Mode', mode.options[mode.selectedIndex]?.text || mode.value],
          ['Relief', relief.checked ? 'Selon la luminosité' : 'Uniforme'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setStatus(status, `Anaglyphe prêt (${base.width} × ${base.height} px)${base.scaled ? ' — image réduite à 1500 px pour limiter la mémoire' : ''}.`, 'success');
      } catch (error) {
        ready = false;
        setStatus(status, error?.message || 'Création de l’anaglyphe impossible.', 'error');
      }
    }
    const schedule = debounce(generate, 120);
    q('shift-out') && updateRangeLabel(shift, q('shift-out'), ' px');

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      image = null;
      ready = false;
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      if (!file) { setStatus(status, 'Choisissez une image pour créer un anaglyphe 3D.'); return; }
      setStatus(status, `Lecture de « ${file.name} »…`);
      try {
        checkImageFile(file);
        image = await loadImageFile(file);
        fileName = file.name;
        runBtn.disabled = false;
        generate();
      } catch (error) {
        setStatus(status, error?.message || 'Lecture de l’image impossible.', 'error');
      }
    });
    shift.addEventListener('input', () => { updateRangeLabel(shift, q('shift-out'), ' px'); schedule(); });
    mode.addEventListener('change', schedule);
    relief.addEventListener('change', schedule);
    runBtn.addEventListener('click', generate);
    downloadBtn.addEventListener('click', async () => {
      if (!ready) return;
      try {
        await downloadCanvas(preview, `boussole-anaglyphe-${safeBaseName(fileName, 'image')}.png`, 'image/png');
        showToast('Anaglyphe téléchargé');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      fileInput.value = '';
      image = null;
      ready = false;
      fileName = '';
      shift.value = '8';
      updateRangeLabel(shift, q('shift-out'), ' px');
      mode.value = 'red-cyan';
      relief.checked = false;
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      stats.innerHTML = '';
      setStatus(status, 'Choisissez une image pour créer un anaglyphe 3D.');
    });
    downloadBtn.disabled = true;
    updateRangeLabel(shift, q('shift-out'), ' px');
  },
};

/* ==========================================================================
   3. Contact Sheet Generator
   ========================================================================== */

export const imageLabTools = [
  seamlessTextureGenerator,
  anaglyph3dGenerator,
];
