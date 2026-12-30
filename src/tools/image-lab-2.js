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
import { RESET_BUTTON, checkImageFile } from './image-lab.js';

const contactSheetGenerator = {
  id: 'contact-sheet-generator',
  title: 'Contact Sheet Generator',
  category: 'Images et photographie',
  icon: 'Images',
  accent: 'ink',
  description: 'Réunissez plusieurs photos sur une planche contact en grille, avec titres, légendes et export PNG ou JPEG.',
  keywords: ['planche contact', 'contact sheet', 'grille photos', 'mosaïque', 'vignettes', 'planche', 'photos', 'index'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="cs-files">
            <span class="file-drop__icon">${icon('Images')}</span>
            <strong>Choisir plusieurs images</strong>
            <small>Jusqu’à 48 images · 20 Mo par image · PNG, JPG, WebP, GIF, AVIF</small>
            <input type="file" id="cs-files" accept="image/*" multiple />
          </label>
          <div class="field">
            <label for="cs-title">Titre de la planche (facultatif)</label>
            <input class="input" id="cs-title" type="text" maxlength="60" placeholder="Ex. : Été 2026 — sélection" data-cs="title" />
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="cs-cols">Colonnes</label>
              <div class="control"><input class="input" id="cs-cols" type="number" min="1" max="8" step="1" value="4" data-cs="cols" /><span class="control__suffix">col.</span></div>
            </div>
            <div class="field">
              <label for="cs-cell">Largeur des vignettes</label>
              <div class="select-wrap"><select class="select" id="cs-cell" data-cs="cell">
                <option value="200">200 px</option>
                <option value="280" selected>280 px</option>
                <option value="360">360 px</option>
                <option value="440">440 px</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cs-ratio">Format des vignettes</label>
              <div class="select-wrap"><select class="select" id="cs-ratio" data-cs="ratio">
                <option value="1.5">Paysage 3:2</option>
                <option value="1.3333">Paysage 4:3</option>
                <option value="1" selected>Carré 1:1</option>
                <option value="0.75">Portrait 3:4</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cs-gap">Espacement</label>
              <div class="control"><input class="input" id="cs-gap" type="number" min="0" max="40" step="2" value="12" data-cs="gap" /><span class="control__suffix">px</span></div>
            </div>
            <div class="field">
              <label for="cs-bg">Fond</label>
              <input class="input lab-color" id="cs-bg" type="color" value="#f4f1e9" data-cs="bg" />
            </div>
            <div class="field">
              <label for="cs-format">Format d’export</label>
              <div class="select-wrap"><select class="select" id="cs-format" data-cs="format">
                <option value="png">PNG (sans perte)</option>
                <option value="jpeg">JPEG (plus léger)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" data-cs="labels" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Afficher le nom des fichiers sous chaque photo</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-cs="run" disabled>${icon('LayoutGrid')}<span>Créer la planche</span></button>
            ${RESET_BUTTON}
          </div>
          <p class="plus-status" data-cs="status" role="status" aria-live="polite">Choisissez plusieurs images pour composer une planche contact.</p>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Planche contact</span><span class="result-badge" data-cs="badge" hidden></span></div>
          <div class="img-placeholder" data-cs="empty">
            <span class="img-placeholder__icon">${icon('Images')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Sélectionnez des photos puis cliquez sur « Créer la planche ».</p>
          </div>
          <div data-cs="panel" hidden>
            <div class="lab-canvas-wrap"><canvas data-cs="preview" aria-label="Aperçu de la planche contact"></canvas></div>
            <div class="img-stats" data-cs="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-cs="download">${icon('Download')}<span>Télécharger la planche</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cs="${name}"]`);
    const fileInput = root.querySelector('#cs-files');
    const runBtn = q('run');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const preview = q('preview');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let entries = [];
    let failed = [];
    let ready = false;
    let mime = 'image/png';
    const sortMode = 'name';

    const truncateLabel = (ctx, text, maxWidth) => {
      let label = String(text || '');
      if (ctx.measureText(label).width <= maxWidth) return label;
      while (label.length > 1 && ctx.measureText(`${label}…`).width > maxWidth) label = label.slice(0, -1);
      return `${label}…`;
    };

    function build() {
      if (!entries.length) {
        setStatus(status, 'Choisissez au moins une image lisible.', 'error');
        return;
      }
      try {
        const cols = clamp(Math.round(Number(q('cols').value) || 4), 1, 8);
        const cellWidth = clamp(Number(q('cell').value) || 280, 120, 520);
        const ratio = Number(q('ratio').value) || 1;
        const gap = clamp(Math.round(Number(q('gap').value) || 0), 0, 40);
        const padding = 24;
        const background = q('bg').value || '#ffffff';
        const labelsOn = q('labels').checked;
        const title = q('title').value.trim().slice(0, 60);
        const labelHeight = labelsOn ? 24 : 0;
        const cellHeight = Math.round(cellWidth / ratio) + labelHeight;
        const sorted = [...entries].sort((a, b) => (sortMode === 'name' ? a.name.localeCompare(b.name, 'fr', { numeric: true }) : 0));
        const layout = computeGridLayout({ count: sorted.length, columns: cols, cellWidth, cellHeight, gap, padding });
        const titleHeight = title ? 46 : 0;
        const width = Math.max(1, layout.width);
        const height = Math.max(1, layout.height + titleHeight);
        if (width > 8000 || height > 8000) throw new Error('La planche serait trop grande (8000 px maximum). Réduisez le nombre d’images, les colonnes ou la taille des vignettes.');
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
        if (title) {
          ctx.fillStyle = '#111111';
          ctx.font = '700 24px "DM Sans", system-ui, sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText(truncateLabel(ctx, title, width - padding * 2), padding, padding + 4);
        }
        sorted.forEach((entry, index) => {
          const cell = layout.cells[index];
          const y = cell.y + titleHeight;
          ctx.save();
          ctx.beginPath();
          ctx.rect(cell.x, y, cell.w, cell.h - labelHeight);
          ctx.clip();
          ctx.fillStyle = '#dedbd2';
          ctx.fillRect(cell.x, y, cell.w, cell.h - labelHeight);
          const image = entry.image;
          const scale = Math.max((cell.w) / image.naturalWidth, (cell.h - labelHeight) / image.naturalHeight);
          const drawW = image.naturalWidth * scale;
          const drawH = image.naturalHeight * scale;
          ctx.drawImage(image, cell.x + (cell.w - drawW) / 2, y + (cell.h - labelHeight - drawH) / 2, drawW, drawH);
          ctx.restore();
          ctx.strokeStyle = 'rgba(17, 17, 17, 0.18)';
          ctx.lineWidth = 1;
          ctx.strokeRect(cell.x + 0.5, y + 0.5, cell.w - 1, cell.h - labelHeight - 1);
          if (labelsOn) {
            ctx.fillStyle = '#333333';
            ctx.font = '500 13px "DM Sans", system-ui, sans-serif';
            ctx.textBaseline = 'middle';
            ctx.fillText(truncateLabel(ctx, entry.name, cell.w - 4), cell.x + 2, y + cell.h - labelHeight / 2 + 1);
          }
        });
        preview.width = width;
        preview.height = height;
        preview.getContext('2d').drawImage(canvas, 0, 0);
        mime = q('format').value === 'jpeg' ? 'image/jpeg' : 'image/png';
        ready = true;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${sorted.length} photo${sorted.length > 1 ? 's' : ''}`;
        stats.innerHTML = [
          ['Images', String(sorted.length)],
          ['Grille', `${layout.cols} × ${layout.rows}`],
          ['Dimensions', `${width} × ${height} px`],
          ['Export', mime === 'image/jpeg' ? 'JPEG' : 'PNG'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        const skipped = failed.length ? ` · ${failed.length} image${failed.length > 1 ? 's' : ''} ignorée${failed.length > 1 ? 's' : ''}` : '';
        setStatus(status, `Planche prête : ${sorted.length} photo${sorted.length > 1 ? 's' : ''} sur ${layout.cols} colonne${layout.cols > 1 ? 's' : ''} (${width} × ${height} px)${skipped}.`, failed.length ? '' : 'success');
      } catch (error) {
        ready = false;
        setStatus(status, error?.message || 'Création de la planche impossible.', 'error');
      }
    }

    fileInput.addEventListener('change', async () => {
      const files = [...(fileInput.files || [])].slice(0, 48);
      entries = [];
      failed = [];
      ready = false;
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      if (!files.length) { setStatus(status, 'Choisissez plusieurs images pour composer une planche contact.'); return; }
      setStatus(status, `Lecture de ${files.length} image${files.length > 1 ? 's' : ''}…`);
      for (const file of files) {
        try {
          checkImageFile(file);
          const image = await loadImageFile(file);
          entries.push({ name: file.name, image });
        } catch (error) {
          failed.push({ name: file.name, message: error?.message || 'illisible' });
        }
      }
      if (!entries.length) {
        setStatus(status, failed[0]?.message || 'Aucune image lisible dans la sélection.', 'error');
        return;
      }
      runBtn.disabled = false;
      setStatus(status, `${entries.length} image${entries.length > 1 ? 's' : ''} prête${entries.length > 1 ? 's' : ''}${failed.length ? `, ${failed.length} ignorée${failed.length > 1 ? 's' : ''}` : ''}. Cliquez sur « Créer la planche ».`, failed.length ? '' : 'success');
      build();
    });
    runBtn.addEventListener('click', build);
    downloadBtn.addEventListener('click', async () => {
      if (!ready) return;
      try {
        const ext = mime === 'image/jpeg' ? 'jpg' : 'png';
        await downloadCanvas(preview, `boussole-planche-contact.${ext}`, mime, 0.92);
        showToast('Planche contact téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    root.querySelector('[data-img-reset]').addEventListener('click', () => {
      fileInput.value = '';
      entries = [];
      failed = [];
      ready = false;
      q('title').value = '';
      q('cols').value = '4';
      q('cell').value = '280';
      q('ratio').value = '1';
      q('gap').value = '12';
      q('bg').value = '#f4f1e9';
      q('format').value = 'png';
      q('labels').checked = true;
      runBtn.disabled = true;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      downloadBtn.disabled = true;
      stats.innerHTML = '';
      setStatus(status, 'Choisissez plusieurs images pour composer une planche contact.');
    });
    downloadBtn.disabled = true;
  },
};

/* ==========================================================================
   4. Halftone Generator
   ========================================================================== */

export const imageLabTools2 = [
  contactSheetGenerator,
];
