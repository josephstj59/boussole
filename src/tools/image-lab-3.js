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
import { RESET_BUTTON, checkImageFile, updateRangeLabel } from './image-lab.js';

const halftoneGenerator = {
  id: 'halftone-generator',
  title: 'Halftone Generator',
  category: 'Images et photographie',
  icon: 'Palette',
  accent: 'yellow',
  description: 'Appliquez un effet de trame de bande dessinée à une photo : points ou carrés, angle, contraste et couleurs personnalisables.',
  keywords: ['halftone', 'trame', 'bande dessinée', 'bd', 'points', 'sérigraphie', 'pop art', 'effet', 'imprimerie'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="ht-file">
            <span class="file-drop__icon">${icon('ImagePlus')}</span>
            <strong>Choisir une image</strong>
            <small>PNG, JPG, WebP, GIF ou AVIF · 20 Mo maximum · traitement local</small>
            <input type="file" id="ht-file" accept="image/*" />
          </label>
          <div class="control-grid">
            <div class="field">
              <label for="ht-style">Forme de la trame</label>
              <div class="select-wrap"><select class="select" id="ht-style" data-ht="style">
                <option value="dots">Points ronds</option>
                <option value="squares">Carrés</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <div class="field-label-row"><label for="ht-cell">Taille de la trame</label><output class="length-value" data-ht="cell-out">9 px</output></div>
              <input class="range" id="ht-cell" type="range" min="4" max="24" step="1" value="9" data-ht="cell" />
            </div>
            <div class="field">
              <div class="field-label-row"><label for="ht-angle">Angle</label><output class="length-value" data-ht="angle-out">45°</output></div>
              <input class="range" id="ht-angle" type="range" min="0" max="90" step="5" value="45" data-ht="angle" />
            </div>
            <div class="field">
              <div class="field-label-row"><label for="ht-contrast">Contraste</label><output class="length-value" data-ht="contrast-out">1,2</output></div>
              <input class="range" id="ht-contrast" type="range" min="0.5" max="2.5" step="0.1" value="1.2" data-ht="contrast" />
            </div>
          </div>
          <div class="control-grid">
            <div class="field"><label for="ht-ink">Couleur de l’encre</label><input class="input lab-color" id="ht-ink" type="color" value="#111111" data-ht="ink" /></div>
            <div class="field"><label for="ht-paper">Couleur du fond</label><input class="input lab-color" id="ht-paper" type="color" value="#f4f1e9" data-ht="paper" /></div>
            <div class="field">
              <label for="ht-size">Taille maximale</label>
              <div class="select-wrap"><select class="select" id="ht-size" data-ht="size">
                <option value="800">800 px</option>
                <option value="1200" selected>1200 px</option>
                <option value="1600">1600 px</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-ht="run" disabled>${icon('RefreshCw')}<span>Appliquer la trame</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-ht="status" role="status" aria-live="polite">Choisissez une image pour appliquer une trame demi-teinte.</p>
          <div class="note">${icon('Info')}<p>Chaque point grossit dans les zones sombres et rétrécit dans les zones claires, comme en imprimerie. Une trame fine (petite taille) donne plus de détails ; une trame large donne un look bande dessinée.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Image en demi-teinte</span><span class="result-badge" data-ht="badge" hidden></span></div>
          <div class="img-placeholder" data-ht="empty">
            <span class="img-placeholder__icon">${icon('Palette')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image puis réglez la trame.</p>
          </div>
          <div data-ht="panel" hidden>
            <div class="lab-canvas-wrap"><canvas data-ht="preview" aria-label="Aperçu de l’image en trame demi-teinte"></canvas></div>
            <div class="img-stats" data-ht="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-ht="download">${icon('Download')}<span>Télécharger la trame (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ht="${name}"]`);
    const fileInput = root.querySelector('#ht-file');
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

    function paintLabels() {
      updateRangeLabel(q('cell'), q('cell-out'), ' px');
      updateRangeLabel(q('angle'), q('angle-out'), '°');
      q('contrast-out').textContent = Number(q('contrast').value).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    }

    function generate() {
      if (!image) return;
      try {
        const maxSize = Number(q('size').value) || 1200;
        const base = imageToCanvas(image, maxSize);
        const w = base.width;
        const h = base.height;
        const source = base.ctx.getImageData(0, 0, w, h).data;
        const cell = clamp(Number(q('cell').value) || 9, 4, 24);
        const angle = (clamp(Number(q('angle').value) || 0, 0, 90) * Math.PI) / 180;
        const contrast = clamp(Number(q('contrast').value) || 1, 0.5, 2.5);
        const ink = q('ink').value || '#111111';
        const paper = q('paper').value || '#ffffff';
        const style = q('style').value;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, w, h);
        const luminanceAt = (x, y, radius) => {
          let sum = 0;
          let count = 0;
          const offsets = [[0, 0], [-radius, -radius], [radius, -radius], [-radius, radius], [radius, radius]];
          for (const [ox, oy] of offsets) {
            const px = clamp(Math.round(x + ox), 0, w - 1);
            const py = clamp(Math.round(y + oy), 0, h - 1);
            const offset = (py * w + px) * 4;
            sum += (0.299 * source[offset] + 0.587 * source[offset + 1] + 0.114 * source[offset + 2]) / 255;
            count += 1;
          }
          return sum / count;
        };
        const cx = w / 2;
        const cy = h / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const diagonal = Math.ceil(Math.hypot(w, h) / 2) + cell;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle = ink;
        for (let gy = -diagonal; gy <= diagonal; gy += cell) {
          for (let gx = -diagonal; gx <= diagonal; gx += cell) {
            const outX = gx * cos - gy * sin;
            const outY = gx * sin + gy * cos;
            if (outX < -cell || outY < -cell || outX > w + cell || outY > h + cell) continue;
            const lum = luminanceAt(cx + outX, cy + outY, cell * 0.28);
            const radius = halftoneDotRadius(lum, contrast) * cell * 0.64;
            if (radius < 0.35) continue;
            if (style === 'squares') {
              ctx.fillRect(gx - radius, gy - radius, radius * 2, radius * 2);
            } else {
              ctx.beginPath();
              ctx.arc(gx, gy, radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();
        preview.width = w;
        preview.height = h;
        preview.getContext('2d').drawImage(canvas, 0, 0);
        ready = true;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${cell} px`;
        stats.innerHTML = [
          ['Dimensions', `${w} × ${h} px`],
          ['Trame', `${style === 'squares' ? 'Carrés' : 'Points'} · ${cell} px`],
          ['Angle', `${q('angle').value}°`],
          ['Contraste', q('contrast-out').textContent],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setStatus(status, `Trame appliquée (${w} × ${h} px)${base.scaled ? ` — image réduite à ${maxSize} px` : ''}.`, 'success');
      } catch (error) {
        ready = false;
        setStatus(status, error?.message || 'Application de la trame impossible.', 'error');
      }
    }
    const schedule = debounce(() => { paintLabels(); generate(); }, 160);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      image = null;
      ready = false;
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      if (!file) { setStatus(status, 'Choisissez une image pour appliquer une trame demi-teinte.'); return; }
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
    ['cell', 'angle', 'contrast'].forEach((name) => q(name).addEventListener('input', schedule));
    ['style', 'ink', 'paper', 'size'].forEach((name) => q(name).addEventListener('change', schedule));
    runBtn.addEventListener('click', generate);
    downloadBtn.addEventListener('click', async () => {
      if (!ready) return;
      try {
        await downloadCanvas(preview, `boussole-trame-${safeBaseName(fileName, 'image')}.png`, 'image/png');
        showToast('Image en demi-teinte téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      fileInput.value = '';
      image = null;
      ready = false;
      fileName = '';
      q('style').value = 'dots';
      q('cell').value = '9';
      q('angle').value = '45';
      q('contrast').value = '1.2';
      q('ink').value = '#111111';
      q('paper').value = '#f4f1e9';
      q('size').value = '1200';
      paintLabels();
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      stats.innerHTML = '';
      setStatus(status, 'Choisissez une image pour appliquer une trame demi-teinte.');
    });
    paintLabels();
    downloadBtn.disabled = true;
  },
};

/* ==========================================================================
   5. Pattern Generator
   ========================================================================== */

const DEFAULT_PALETTE = ['#2857f5', '#f4f1e9', '#ef442f'];

const patternGenerator = {
  id: 'pattern-generator',
  title: 'Pattern Generator',
  category: 'Images et photographie',
  icon: 'Shapes',
  accent: 'blue',
  description: 'Générez des motifs géométriques sans raccord (damier, rayures, pois, chevrons, vagues…) avec vos couleurs, puis exportez le carreau en PNG.',
  keywords: ['motif', 'pattern', 'géométrique', 'répétable', 'seamless', 'damier', 'rayures', 'pois', 'fond', 'texture'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field">
              <label for="pat-type">Motif</label>
              <div class="select-wrap"><select class="select" id="pat-type" data-pat="type">
                ${PATTERN_TYPES.map((type) => `<option value="${type.id}">${escapeHtml(type.label)}</option>`).join('')}
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="pat-size">Taille du carreau</label>
              <div class="select-wrap"><select class="select" id="pat-size" data-pat="size">
                <option value="256">256 × 256 px</option>
                <option value="512" selected>512 × 512 px</option>
                <option value="1024">1024 × 1024 px</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <div class="field-label-row"><label for="pat-density">Densité</label><output class="length-value" data-pat="density-out">2×</output></div>
              <input class="range" id="pat-density" type="range" min="1" max="4" step="1" value="2" data-pat="density" />
            </div>
          </div>
          <div class="control-grid lab-colors">
            <div class="field"><label for="pat-a">Couleur A</label><input class="input lab-color" id="pat-a" type="color" value="${DEFAULT_PALETTE[0]}" data-pat="colorA" /></div>
            <div class="field"><label for="pat-b">Couleur B</label><input class="input lab-color" id="pat-b" type="color" value="${DEFAULT_PALETTE[1]}" data-pat="colorB" /></div>
            <div class="field"><label for="pat-c">Couleur C</label><input class="input lab-color" id="pat-c" type="color" value="${DEFAULT_PALETTE[2]}" data-pat="colorC" /></div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-pat="run">${icon('RefreshCw')}<span>Régénérer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-pat="shuffle">${icon('Shuffle')}<span>Couleurs au hasard</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-pat="status" role="status" aria-live="polite">Le motif se met à jour automatiquement.</p>
          <div class="note">${icon('Info')}<p>Chaque motif est calculé pour être périodique : répété bord à bord, il ne montre aucun raccord. L’aperçu est répété 2 × 2 ; le fichier téléchargé est un seul carreau.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu du motif</span><span class="result-badge" data-pat="badge">512 × 512</span></div>
          <div class="lab-canvas-wrap"><canvas data-pat="preview" width="480" height="480" aria-label="Aperçu du motif répété deux fois par deux"></canvas></div>
          <p class="hint">Aperçu répété 2 × 2.</p>
          <div class="img-stats" data-pat="stats"></div>
          <button type="button" class="btn btn--ink btn--block" data-pat="download">${icon('Download')}<span>Télécharger le carreau (PNG)</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-pat="${name}"]`);
    const preview = q('preview');
    const badge = q('badge');
    const stats = q('stats');
    const status = q('status');
    const downloadBtn = q('download');
    let tile = null;

    function hexToRgb(hex) {
      const value = String(hex || '').replace('#', '');
      const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.padEnd(6, '0').slice(0, 6);
      const int = Number.parseInt(full, 16) || 0;
      return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
    }
    function generate() {
      const type = q('type').value;
      const size = clamp(Number(q('size').value) || 512, 128, 1024);
      const density = clamp(Number(q('density').value) || 2, 1, 4);
      const palette = [q('colorA').value, q('colorB').value, q('colorC').value].map(hexToRgb);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const imageData = ctx.createImageData(size, size);
      const data = imageData.data;
      for (let y = 0; y < size; y += 1) {
        const v = (y / size) * density;
        for (let x = 0; x < size; x += 1) {
          const u = (x / size) * density;
          const index = patternColorAt(type, u, v, palette.length);
          const color = palette[index];
          const offset = (y * size + x) * 4;
          data[offset] = color[0];
          data[offset + 1] = color[1];
          data[offset + 2] = color[2];
          data[offset + 3] = 255;
        }
      }
      ctx.putImageData(imageData, 0, 0);
      tile = canvas;
      const pctx = preview.getContext('2d');
      pctx.clearRect(0, 0, preview.width, preview.height);
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 2; col += 1) {
          pctx.drawImage(canvas, col * 240, row * 240, 240, 240);
        }
      }
      badge.textContent = `${size} × ${size}`;
      q('density-out').textContent = `${density}×`;
      const typeLabel = PATTERN_TYPES.find((item) => item.id === type)?.label || type;
      stats.innerHTML = [
        ['Motif', typeLabel],
        ['Carreau', `${size} × ${size} px`],
        ['Densité', `${density}×`],
      ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      downloadBtn.disabled = false;
      savePrefs('pattern-generator', {
        type, size: q('size').value, density: q('density').value,
        colorA: q('colorA').value, colorB: q('colorB').value, colorC: q('colorC').value,
      });
      setStatus(status, `Motif « ${typeLabel} » généré en ${size} × ${size} px.`, 'success');
    }
    const schedule = debounce(generate, 120);
    ['type', 'size'].forEach((name) => q(name).addEventListener('change', generate));
    ['colorA', 'colorB', 'colorC'].forEach((name) => q(name).addEventListener('input', schedule));
    q('density').addEventListener('input', () => { q('density-out').textContent = `${q('density').value}×`; schedule(); });
    q('run').addEventListener('click', generate);
    q('shuffle').addEventListener('click', () => {
      const rand = () => `#${Array.from({ length: 3 }, () => Math.floor(Math.random() * 200 + 30).toString(16).padStart(2, '0')).join('')}`;
      q('colorA').value = rand();
      q('colorB').value = rand();
      q('colorC').value = rand();
      generate();
    });
    downloadBtn.addEventListener('click', async () => {
      if (!tile) return;
      try {
        await downloadCanvas(tile, `boussole-motif-${q('type').value}-${tile.width}.png`, 'image/png');
        showToast('Motif téléchargé');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      q('type').value = 'damier';
      q('size').value = '512';
      q('density').value = '2';
      q('colorA').value = DEFAULT_PALETTE[0];
      q('colorB').value = DEFAULT_PALETTE[1];
      q('colorC').value = DEFAULT_PALETTE[2];
      clearPrefs('pattern-generator');
      generate();
    });
    const prefs = loadPrefs('pattern-generator', null);
    if (prefs && typeof prefs === 'object') {
      if (PATTERN_TYPES.some((item) => item.id === prefs.type)) q('type').value = prefs.type;
      if (['256', '512', '1024'].includes(String(prefs.size))) q('size').value = String(prefs.size);
      if (prefs.density !== undefined) q('density').value = String(clamp(Number(prefs.density) || 2, 1, 4));
      for (const key of ['colorA', 'colorB', 'colorC']) {
        if (/^#[0-9a-f]{6}$/i.test(String(prefs[key] || ''))) q(key).value = prefs[key];
      }
    }
    generate();
  },
};

/* ==========================================================================
   6. Photo Mosaic Generator
   ========================================================================== */

export const imageLabTools3 = [
  halftoneGenerator,
  patternGenerator,
];
