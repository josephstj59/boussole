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

const photoMosaicGenerator = {
  id: 'photo-mosaic-generator',
  title: 'Photo Mosaic Generator',
  category: 'Images et photographie',
  icon: 'LayoutGrid',
  accent: 'red',
  description: 'Recomposez une image principale en mosaïque de petites photos choisies pour leurs couleurs, avec fusion réglable et export PNG.',
  keywords: ['mosaïque', 'mosaic', 'photo mosaic', 'collage', 'vignettes', 'photos', 'pixel', 'montage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="mos-main">
            <span class="file-drop__icon">${icon('ImagePlus')}</span>
            <strong>1. Image principale</strong>
            <small>Celle que la mosaïque doit représenter · 20 Mo maximum</small>
            <input type="file" id="mos-main" accept="image/*" />
          </label>
          <label class="file-drop" for="mos-tiles">
            <span class="file-drop__icon">${icon('Images')}</span>
            <strong>2. Images de remplissage (au moins 2)</strong>
            <small>Jusqu’à 80 vignettes · 20 Mo par image · plus il y en a, plus la mosaïque est fidèle</small>
            <input type="file" id="mos-tiles" accept="image/*" multiple />
          </label>
          <div class="control-grid">
            <div class="field">
              <label for="mos-cols">Colonnes de vignettes</label>
              <div class="control"><input class="input" id="mos-cols" type="number" min="8" max="72" step="1" value="36" data-mos="cols" /><span class="control__suffix">col.</span></div>
            </div>
            <div class="field">
              <label for="mos-width">Largeur finale</label>
              <div class="select-wrap"><select class="select" id="mos-width" data-mos="width">
                <option value="800">800 px</option>
                <option value="1200" selected>1200 px</option>
                <option value="1600">1600 px</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <div class="field-label-row"><label for="mos-overlay">Fusion avec l’original</label><output class="length-value" data-mos="overlay-out">15 %</output></div>
              <input class="range" id="mos-overlay" type="range" min="0" max="60" step="5" value="15" data-mos="overlay" />
            </div>
            <div class="field">
              <div class="field-label-row"><label for="mos-gap">Espace entre vignettes</label><output class="length-value" data-mos="gap-out">0 px</output></div>
              <input class="range" id="mos-gap" type="range" min="0" max="4" step="1" value="0" data-mos="gap" />
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-mos="run" disabled>${icon('LayoutGrid')}<span>Créer la mosaïque</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-mos="status" role="status" aria-live="polite">Ajoutez une image principale et au moins deux images de remplissage.</p>
          <div class="note">${icon('Info')}<p>Chaque case de la grille reçoit la vignette dont la couleur moyenne se rapproche le plus de la zone correspondante de l’image principale. Tout est calculé dans votre navigateur ; les images ne sont jamais envoyées.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Mosaïque photo</span><span class="result-badge" data-mos="badge" hidden></span></div>
          <div class="img-placeholder" data-mos="empty">
            <span class="img-placeholder__icon">${icon('LayoutGrid')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image principale et des vignettes, puis lancez la création.</p>
          </div>
          <div data-mos="panel" hidden>
            <div class="lab-canvas-wrap"><canvas data-mos="preview" aria-label="Aperçu de la mosaïque photo"></canvas></div>
            <div class="img-stats" data-mos="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-mos="download">${icon('Download')}<span>Télécharger la mosaïque (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-mos="${name}"]`);
    const mainInput = root.querySelector('#mos-main');
    const tilesInput = root.querySelector('#mos-tiles');
    const runBtn = q('run');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const preview = q('preview');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let mainImage = null;
    let tileImages = [];
    let ready = false;

    function paintLabels() {
      updateRangeLabel(q('overlay'), q('overlay-out'), ' %');
      updateRangeLabel(q('gap'), q('gap-out'), ' px');
    }
    function updateReady() {
      runBtn.disabled = !(mainImage && tileImages.length >= 2);
      if (mainImage && tileImages.length >= 2) {
        setStatus(status, `Prêt : 1 image principale et ${tileImages.length} vignette${tileImages.length > 1 ? 's' : ''}.`);
      }
    }
    function averageColorOf(data, step) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let index = 0; index < data.length; index += 4 * step) {
        r += data[index];
        g += data[index + 1];
        b += data[index + 2];
        count += 1;
      }
      return count ? [r / count, g / count, b / count] : [0, 0, 0];
    }
    function makeTile(image) {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
      const dw = image.naturalWidth * scale;
      const dh = image.naturalHeight * scale;
      ctx.drawImage(image, (size - dw) / 2, (size - dh) / 2, dw, dh);
      const avg = averageColorOf(ctx.getImageData(0, 0, size, size).data, 5);
      return { canvas, avg };
    }

    function createMosaic() {
      if (!mainImage || tileImages.length < 2) return;
      try {
        const targetWidth = clamp(Number(q('width').value) || 1200, 400, 1600);
        const requestedCols = clamp(Math.round(Number(q('cols').value) || 36), 8, 72);
        const overlay = clamp(Number(q('overlay').value) || 0, 0, 60) / 100;
        const gap = clamp(Math.round(Number(q('gap').value) || 0), 0, 4);
        const cell = Math.max(8, Math.floor(targetWidth / requestedCols));
        const cols = Math.max(1, Math.floor(targetWidth / cell));
        const rows = Math.max(1, Math.round((mainImage.naturalHeight / mainImage.naturalWidth) * cols));
        const outW = cols * cell;
        const outH = rows * cell;
        if (outW * outH > 1600 * 1600) throw new Error('La mosaïque serait trop grande. Réduisez la largeur finale ou le nombre de colonnes.');
        // Image principale recadrée « cover » aux dimensions de la grille.
        const source = document.createElement('canvas');
        source.width = outW;
        source.height = outH;
        const sctx = source.getContext('2d', { willReadFrequently: true });
        const cover = Math.max(outW / mainImage.naturalWidth, outH / mainImage.naturalHeight);
        const dw = mainImage.naturalWidth * cover;
        const dh = mainImage.naturalHeight * cover;
        sctx.drawImage(mainImage, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
        const sourceData = sctx.getImageData(0, 0, outW, outH).data;
        const analysis = document.createElement('canvas');
        analysis.width = cell;
        analysis.height = cell;
        const actx = analysis.getContext('2d', { willReadFrequently: true });
        const output = document.createElement('canvas');
        output.width = outW;
        output.height = outH;
        const octx = output.getContext('2d');
        octx.fillStyle = gap ? '#111111' : '#ffffff';
        octx.fillRect(0, 0, outW, outH);
        const cache = new Map();
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            // Couleur moyenne de la zone : échantillonnage direct dans l’image source.
            const x0 = col * cell;
            const y0 = row * cell;
            let r = 0;
            let g = 0;
            let b = 0;
            let count = 0;
            const step = Math.max(1, Math.floor(cell / 8));
            for (let y = y0; y < Math.min(outH, y0 + cell); y += step) {
              for (let x = x0; x < Math.min(outW, x0 + cell); x += step) {
                const offset = (y * outW + x) * 4;
                r += sourceData[offset];
                g += sourceData[offset + 1];
                b += sourceData[offset + 2];
                count += 1;
              }
            }
            const avg = count ? [r / count, g / count, b / count] : [0, 0, 0];
            const key = `${Math.round(avg[0] / 12)}-${Math.round(avg[1] / 12)}-${Math.round(avg[2] / 12)}`;
            let best = cache.get(key);
            if (best === undefined) {
              let bestIndex = 0;
              let bestDistance = Infinity;
              for (let index = 0; index < tileImages.length; index += 1) {
                const tile = tileImages[index];
                const dr = tile.avg[0] - avg[0];
                const dg = tile.avg[1] - avg[1];
                const db = tile.avg[2] - avg[2];
                const distance = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
                if (distance < bestDistance) {
                  bestDistance = distance;
                  bestIndex = index;
                }
              }
              best = bestIndex;
              cache.set(key, best);
            }
            octx.drawImage(tileImages[best].canvas, x0 + gap / 2, y0 + gap / 2, cell - gap, cell - gap);
          }
        }
        if (overlay > 0) {
          octx.globalAlpha = overlay;
          octx.drawImage(source, 0, 0);
          octx.globalAlpha = 1;
        }
        preview.width = outW;
        preview.height = outH;
        preview.getContext('2d').drawImage(output, 0, 0);
        ready = true;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${cols} × ${rows}`;
        stats.innerHTML = [
          ['Grille', `${cols} × ${rows} cases`],
          ['Vignettes', String(tileImages.length)],
          ['Dimensions', `${outW} × ${outH} px`],
          ['Fusion', `${Math.round(overlay * 100)} %`],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setStatus(status, `Mosaïque prête : ${cols * rows} cases, ${tileImages.length} vignettes (${outW} × ${outH} px).`, 'success');
      } catch (error) {
        ready = false;
        setStatus(status, error?.message || 'Création de la mosaïque impossible.', 'error');
      }
    }

    mainInput.addEventListener('change', async () => {
      const file = mainInput.files?.[0];
      mainImage = null;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      if (!file) { updateReady(); return; }
      try {
        checkImageFile(file);
        setStatus(status, `Lecture de l’image principale…`);
        mainImage = await loadImageFile(file);
        updateReady();
      } catch (error) {
        setStatus(status, error?.message || 'Lecture de l’image principale impossible.', 'error');
      }
    });
    tilesInput.addEventListener('change', async () => {
      const files = [...(tilesInput.files || [])].slice(0, 80);
      tileImages = [];
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      if (!files.length) { updateReady(); return; }
      let ignored = 0;
      setStatus(status, `Analyse de ${files.length} vignette${files.length > 1 ? 's' : ''}…`);
      for (const file of files) {
        try {
          checkImageFile(file);
          const image = await loadImageFile(file);
          tileImages.push(makeTile(image));
        } catch {
          ignored += 1;
        }
      }
      updateReady();
      if (tileImages.length < 2) {
        runBtn.disabled = true;
        setStatus(status, `Il faut au moins 2 vignettes lisibles (${ignored} fichier${ignored > 1 ? 's' : ''} ignoré${ignored > 1 ? 's' : ''}).`, 'error');
      } else {
        setStatus(status, `${tileImages.length} vignette${tileImages.length > 1 ? 's' : ''} analysée${tileImages.length > 1 ? 's' : ''}${ignored ? `, ${ignored} ignorée${ignored > 1 ? 's' : ''}` : ''}.${mainImage ? ' Lancez la création.' : ' Ajoutez maintenant l’image principale.'}`, 'success');
      }
    });
    q('overlay').addEventListener('input', () => { updateRangeLabel(q('overlay'), q('overlay-out'), ' %'); if (ready) createMosaic(); });
    q('gap').addEventListener('input', () => { updateRangeLabel(q('gap'), q('gap-out'), ' px'); if (ready) createMosaic(); });
    runBtn.addEventListener('click', createMosaic);
    downloadBtn.addEventListener('click', async () => {
      if (!ready) return;
      try {
        await downloadCanvas(preview, 'boussole-mosaique-photo.png', 'image/png');
        showToast('Mosaïque téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      mainInput.value = '';
      tilesInput.value = '';
      mainImage = null;
      tileImages = [];
      ready = false;
      q('cols').value = '36';
      q('width').value = '1200';
      q('overlay').value = '15';
      q('gap').value = '0';
      paintLabels();
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      stats.innerHTML = '';
      setStatus(status, 'Ajoutez une image principale et au moins deux images de remplissage.');
    });
    paintLabels();
    downloadBtn.disabled = true;
    runBtn.disabled = true;
  },
};

export const imageLabTools4 = [
  photoMosaicGenerator,
];
