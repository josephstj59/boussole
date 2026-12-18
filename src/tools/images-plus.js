import {
  icon, escapeHtml, copyText, showToast, formatFileSize, copyButton,
} from '../lib/ui.js';
import {
  downloadBlob, downloadText, loadImage,
} from '../lib/toolkit.js';
import { parseImageMetadata } from '../lib/exif.js';

/* ==========================================================================
   Vague « Images et multimédia » — 6 nouveaux outils, 100 % locaux (canvas).
   ========================================================================== */

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

const makeCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
};

const canvasToBlob = (canvas, type = 'image/png', quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Le navigateur n’a pas pu créer l’image.'))), type, quality);
});

async function readImageFile(file) {
  if (!file) throw new Error('Choisissez une image.');
  if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name)) {
    throw new Error(`« ${file.name} » n’est pas une image reconnue.`);
  }
  if (file.size > MAX_IMAGE_BYTES) throw new Error(`« ${file.name} » dépasse 25 Mo.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    if (!img.naturalWidth || !img.naturalHeight) throw new Error(`« ${file.name} » a des dimensions invalides.`);
    return { file, url, img, width: img.naturalWidth, height: img.naturalHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function revoke(...items) {
  items.forEach((item) => { if (item?.url) URL.revokeObjectURL(item.url); });
}

/* ==========================================================================
   1. Image Metadata Viewer
   ========================================================================== */

const imageMetadataViewer = {
  id: 'image-metadata-viewer',
  title: 'Image Metadata Viewer',
  category: 'Images et photographie',
  icon: 'ScanText',
  accent: 'blue',
  description: 'Consultez les métadonnées d’une image : dimensions, appareil photo, date de prise de vue, réglages EXIF et coordonnées GPS.',
  keywords: ['exif', 'métadonnées', 'metadonnees', 'image', 'photo', 'gps', 'appareil photo', 'métadonnées image', 'metadata'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="im-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image</strong>
            <small>JPEG, PNG, WebP, GIF, BMP ou TIFF · 25 Mo maximum · lecture locale</small>
            <input type="file" id="im-file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff" />
          </label>
          <p class="plus-status" data-im="status" role="status" aria-live="polite">Aucune image sélectionnée.</p>
          <div class="plus-preview" data-im="preview" hidden><img data-im="image" alt="Aperçu de l’image analysée" /></div>
          <div class="note">${icon('ShieldCheck')}<p>Les métadonnées sont lues directement dans les octets du fichier, dans votre navigateur. Les photos de téléphone contiennent souvent une position GPS précise : vérifiez avant de partager.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Métadonnées de l’image</span>${copyButton('im-copy')}</div>
          <div class="result-value" data-im="headline" style="font-size:20px">—</div>
          <p class="result-sub" data-im="sub">Choisissez une image pour afficher ses informations.</p>
          <div data-im="content"></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-im="download" disabled>${icon('Download')}<span>Télécharger le rapport</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-im="${name}"]`);
    const fileInput = root.querySelector('#im-file');
    const status = q('status');
    const preview = q('preview');
    const image = q('image');
    const headline = q('headline');
    const sub = q('sub');
    const content = q('content');
    const copyBtn = root.querySelector('#im-copy');
    const downloadBtn = q('download');
    let objectUrl = '';
    let report = '';

    copyBtn.addEventListener('click', () => { if (report) copyText(report, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!report) return;
      downloadText('boussole-metadonnees-image.txt', `${report}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport téléchargé');
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      report = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      content.innerHTML = '';
      headline.textContent = '—';
      sub.textContent = 'Lecture des métadonnées…';
      setStatus(status, `Analyse de « ${file.name} »…`);
      try {
        let imgInfo = {};
        let objectUrlForImage = '';
        try {
          const loaded = await readImageFile(file);
          objectUrlForImage = loaded.url;
          imgInfo = { width: loaded.width, height: loaded.height };
          image.src = loaded.url;
          preview.hidden = false;
        } catch (error) {
          if (/dépasse 25 Mo/.test(error.message || '')) throw error;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta = parseImageMetadata(bytes, {
          name: file.name,
          size: file.size,
          lastModified: file.lastModified,
          width: imgInfo.width,
          height: imgInfo.height,
        });
        objectUrl = objectUrlForImage;
        headline.textContent = `${meta.format} · ${meta.width || imgInfo.width || '?'} × ${meta.height || imgInfo.height || '?'} px`;
        const tags = [meta.hasExif ? `${meta.exifCount} balise${meta.exifCount > 1 ? 's' : ''} EXIF` : 'Aucune donnée EXIF', `${meta.sections.length} rubrique${meta.sections.length > 1 ? 's' : ''}`];
        sub.textContent = tags.join(' · ');
        content.innerHTML = meta.sections.map((section) => `
          <h3 class="site-subtitle" style="margin:14px 0 6px">${escapeHtml(section.name)}</h3>
          <div class="breakdown">
            ${section.entries.map((entry) => `<div class="breakdown__row"><span>${escapeHtml(entry.label)}</span><strong>${escapeHtml(entry.value)}</strong></div>`).join('')}
          </div>
          ${section.name === 'Localisation GPS' && meta.gps ? `<p class="hint" style="margin-top:6px">Position : ${meta.gps.lat.toFixed(5)}, ${meta.gps.lon.toFixed(5)}${meta.gps.altitude !== null ? ` · altitude ${meta.gps.altitude.toFixed(1)} m` : ''} · <a href="https://www.openstreetmap.org/?mlat=${meta.gps.lat}&amp;mlon=${meta.gps.lon}#map=15/${meta.gps.lat}/${meta.gps.lon}" target="_blank" rel="noopener noreferrer">Voir sur OpenStreetMap</a></p>` : ''}
        `).join('');
        report = [
          'Image Metadata Viewer — Boussole',
          `Fichier : ${file.name}`,
          ...meta.sections.flatMap((section) => ['', `== ${section.name} ==`, ...section.entries.map((entry) => `${entry.label} : ${entry.value}`)]),
        ].join('\n');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        setStatus(status, `Métadonnées lues : ${meta.exifCount} balise${meta.exifCount > 1 ? 's' : ''} EXIF${meta.gps ? ', position GPS présente' : ''}.`, 'success');
      } catch (error) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = '';
        preview.hidden = true;
        content.innerHTML = '';
        headline.textContent = '—';
        sub.textContent = error?.message || 'Lecture des métadonnées impossible.';
        setStatus(status, error?.message || 'Lecture des métadonnées impossible.', 'error');
      }
    });

    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  },
};

/* ==========================================================================
   2. Image Comparison
   ========================================================================== */

const imageComparison = {
  id: 'image-comparison',
  title: 'Image Comparison',
  category: 'Images et photographie',
  icon: 'ArrowLeftRight',
  accent: 'yellow',
  description: 'Comparez deux images côte à côte ou avec un rideau interactif, et téléchargez l’image de comparaison.',
  keywords: ['comparer', 'comparaison', 'image', 'différence', 'rideau', 'avant après', 'image comparison', 'côte à côte'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="cmp-a">Image A</label>
            <input class="input" id="cmp-a" data-cmp-file="a" type="file" accept="image/*" />
          </div>
          <div class="field">
            <label for="cmp-b">Image B</label>
            <input class="input" id="cmp-b" data-cmp-file="b" type="file" accept="image/*" />
          </div>
          <div class="field" data-cmp="mode-field" hidden>
            <label for="cmp-mode">Mode d’affichage</label>
            <div class="select-wrap"><select class="select" id="cmp-mode" data-cmp="mode">
              <option value="curtain">Rideau interactif (A à gauche, B à droite)</option>
              <option value="side">Côte à côte</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="field" data-cmp="curtain-field" hidden>
            <div class="field-label-row"><label for="cmp-split">Position du rideau</label><output class="length-value" data-cmp="split-out" for="cmp-split">50 %</output></div>
            <input class="range" id="cmp-split" type="range" min="0" max="100" value="50" />
          </div>
          <p class="plus-status" data-cmp="status" role="status" aria-live="polite">Choisissez deux images pour les comparer.</p>
          <div class="note">${icon('ShieldCheck')}<p>Les deux images restent dans votre navigateur. Si leurs dimensions diffèrent, chacune est ajustée sans déformation dans un cadre commun.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Comparaison</span></div>
          <div class="img-placeholder" data-cmp="empty">
            <span class="img-placeholder__icon">${icon('Images')}</span>
            <strong>Rien à comparer pour l’instant</strong>
            <p>Sélectionnez une image A et une image B.</p>
          </div>
          <div data-cmp="panel" hidden>
            <div class="plus-preview plus-preview--checker"><canvas data-cmp="canvas"></canvas></div>
            <div class="img-stats" data-cmp="stats"></div>
            <p class="hint" data-cmp="caption"></p>
            <button type="button" class="btn btn--ink btn--block" data-cmp="download">${icon('Download')}<span>Télécharger la comparaison (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cmp="${name}"]`);
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const stats = q('stats');
    const caption = q('caption');
    const modeSelect = q('mode');
    const modeField = q('mode-field');
    const curtainField = q('curtain-field');
    const splitInput = root.querySelector('#cmp-split');
    const splitOut = q('split-out');
    const downloadBtn = q('download');
    const state = { a: null, b: null };
    let outputBlob = null;

    function draw() {
      if (!state.a || !state.b) {
        empty.hidden = false;
        panel.hidden = true;
        return;
      }
      const { a, b } = state;
      const maxW = 1000;
      const maxH = 700;
      const mode = modeSelect.value;
      let width;
      let height;
      if (mode === 'side') {
        const cellW = Math.max(a.width, b.width);
        const cellH = Math.max(a.height, b.height);
        const scale = Math.min(maxW / (cellW * 2 + 16), maxH / cellH, 1);
        width = Math.round((cellW * 2 + 16) * scale);
        height = Math.round(cellH * scale);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f4f1e9';
        ctx.fillRect(0, 0, width, height);
        const drawContain = (img, x, y, w, h) => {
          const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
          const iw = img.naturalWidth * s;
          const ih = img.naturalHeight * s;
          ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
        };
        const gap = Math.round(16 * scale);
        const cellWidth = Math.round(cellW * scale);
        drawContain(a.img, 0, 0, cellWidth, height);
        drawContain(b.img, cellWidth + gap, 0, cellWidth, height);
        ctx.fillStyle = '#111';
        ctx.font = '700 14px system-ui, sans-serif';
        ctx.fillText('A', 8, 20);
        ctx.fillText('B', cellWidth + gap + 8, 20);
      } else {
        const scale = Math.min(maxW / Math.max(a.width, b.width), maxH / Math.max(a.height, b.height), 1);
        width = Math.max(1, Math.round(Math.max(a.width, b.width) * scale));
        height = Math.max(1, Math.round(Math.max(a.height, b.height) * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f4f1e9';
        ctx.fillRect(0, 0, width, height);
        const drawContain = (img, clipX, clipW) => {
          ctx.save();
          ctx.beginPath();
          ctx.rect(clipX, 0, clipW, height);
          ctx.clip();
          const s = Math.min(width / img.naturalWidth, height / img.naturalHeight);
          const iw = img.naturalWidth * s;
          const ih = img.naturalHeight * s;
          ctx.drawImage(img, (width - iw) / 2, (height - ih) / 2, iw, ih);
          ctx.restore();
        };
        const split = Math.round((Number(splitInput.value) / 100) * width);
        drawContain(a.img, 0, split);
        drawContain(b.img, split, width - split);
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(split, 0);
        ctx.lineTo(split, height);
        ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.font = '700 14px system-ui, sans-serif';
        ctx.fillText('A', 8, 20);
        ctx.textAlign = 'right';
        ctx.fillText('B', width - 8, 20);
        ctx.textAlign = 'left';
      }
      empty.hidden = true;
      panel.hidden = false;
      const diffDims = a.width !== b.width || a.height !== b.height;
      stats.innerHTML = [
        ['Image A', `${a.width} × ${a.height} · ${formatFileSize(a.file.size)}`],
        ['Image B', `${b.width} × ${b.height} · ${formatFileSize(b.file.size)}`],
        ['Dimensions', diffDims ? 'Différentes (ajustées)' : 'Identiques'],
        ['Format', `${(a.file.type || 'image').replace('image/', '').toUpperCase()} / ${(b.file.type || 'image').replace('image/', '').toUpperCase()}`],
      ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      caption.textContent = mode === 'curtain'
        ? `Rideau à ${splitInput.value} % : à gauche l’image A, à droite l’image B. Faites glisser le curseur pour comparer.`
        : 'Les deux images sont affichées côte à côte, ajustées dans le même cadre.';
      outputBlob = null;
    }

    async function load(slot, file) {
      const previous = state[slot];
      if (previous) revoke(previous);
      state[slot] = null;
      if (!file) { draw(); return; }
      setStatus(status, `Chargement de l’image ${slot.toUpperCase()}…`);
      try {
        const loaded = await readImageFile(file);
        state[slot] = loaded;
        if (state.a && state.b) {
          modeField.hidden = false;
          curtainField.hidden = modeSelect.value !== 'curtain';
          empty.hidden = true;
          panel.hidden = false;
          setStatus(status, 'Images chargées : ajustez le rideau ou changez de mode.', 'success');
          draw();
        } else {
          empty.hidden = false;
          panel.hidden = true;
          modeField.hidden = true;
          curtainField.hidden = true;
          setStatus(status, state.a ? 'Image A chargée. Choisissez maintenant l’image B.' : 'Image B chargée. Choisissez maintenant l’image A.');
        }
      } catch (error) {
        setStatus(status, error?.message || 'Image illisible.', 'error');
      }
    }

    root.querySelectorAll('[data-cmp-file]').forEach((input) => {
      input.addEventListener('change', () => load(input.dataset.cmpFile, input.files?.[0] || null));
    });
    splitInput.addEventListener('input', () => {
      splitOut.textContent = `${splitInput.value} %`;
      if (state.a && state.b) draw();
    });
    modeSelect.addEventListener('change', () => {
      curtainField.hidden = modeSelect.value !== 'curtain';
      if (state.a && state.b) draw();
    });
    downloadBtn.addEventListener('click', async () => {
      if (!state.a || !state.b) return;
      try {
        if (!outputBlob) outputBlob = await canvasToBlob(canvas, 'image/png');
        downloadBlob('boussole-comparaison.png', outputBlob);
        showToast('Comparaison téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    return () => { revoke(state.a, state.b); };
  },
};

/* ==========================================================================
   3. Image to Pixel Art
   ========================================================================== */

const PIXEL_PALETTES = {
  original: { label: 'Couleurs d’origine', colors: null },
  gameboy: { label: 'Game Boy (4 verts)', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
  retro: { label: 'Rétro 16 couleurs', colors: ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179', '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57'] },
  gray: { label: 'Niveaux de gris (6)', colors: ['#000000', '#2b2b2b', '#555555', '#808080', '#b3b3b3', '#ffffff'] },
  pastel: { label: 'Pastel (8)', colors: ['#f7d6e0', '#f2b5d4', '#b8e0d2', '#95b8d1', '#809bce', '#d6eadf', '#eac4d5', '#f6e2b3'] },
  sepia: { label: 'Sépia (6)', colors: ['#2b1d0e', '#4a3219', '#6b4a2a', '#93704a', '#c4a484', '#efe0c8'] },
};

const hexToRgbTuple = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function nearestColor(r, g, b, palette) {
  let best = palette[0];
  let bestDist = Infinity;
  for (const color of palette) {
    const [pr, pg, pb] = color.rgb;
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) { bestDist = dist; best = color; }
  }
  return best.rgb;
}

const imagePixelArt = {
  id: 'image-pixel-art',
  title: 'Image to Pixel Art',
  category: 'Images et photographie',
  icon: 'Grid3x3',
  accent: 'red',
  description: 'Transformez une image en pixel art : choisissez la résolution, la palette de couleurs et l’agrandissement.',
  keywords: ['pixel art', 'pixeliser', 'image', 'rétro', 'mosaïque', 'pixels', 'pixel art', 'jeu vidéo'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="px-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image</strong>
            <small>JPG, PNG, WebP, GIF ou BMP · 25 Mo maximum</small>
            <input type="file" id="px-file" accept="image/*" />
          </label>
          <div class="plus-steps-controls">
            <div class="field">
              <label for="px-cols">Résolution (colonnes)</label>
              <div class="select-wrap"><select class="select" id="px-cols">
                <option value="32">32 pixels · très rétro</option>
                <option value="48">48 pixels</option>
                <option value="64" selected>64 pixels · classique</option>
                <option value="96">96 pixels</option>
                <option value="128">128 pixels · détaillé</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="px-scale">Agrandissement</label>
              <div class="select-wrap"><select class="select" id="px-scale">
                <option value="4">× 4</option>
                <option value="6">× 6</option>
                <option value="8" selected>× 8</option>
                <option value="10">× 10</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="px-palette">Palette</label>
              <div class="select-wrap"><select class="select" id="px-palette">
                ${Object.entries(PIXEL_PALETTES).map(([id, palette]) => `<option value="${id}"${id === 'original' ? ' selected' : ''}>${escapeHtml(palette.label)}</option>`).join('')}
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <label class="check"><input type="checkbox" id="px-grid" /><span class="check__box">${icon('Check')}</span><span class="check__label">Ajouter une fine grille entre les pixels</span></label>
          <p class="plus-status" data-px="status" role="status" aria-live="polite">Aucune image sélectionnée.</p>
          <div class="note">${icon('Info')}<p>Chaque bloc de pixels prend la couleur moyenne de la zone correspondante. Le rendu est calculé localement et reste net à l’agrandissement.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Pixel art</span><span class="result-badge" data-px="badge" hidden></span></div>
          <div class="img-placeholder" data-px="empty">
            <span class="img-placeholder__icon">${icon('Grid3x3')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image pour la transformer en pixel art.</p>
          </div>
          <div data-px="panel" hidden>
            <div class="preview-box"><canvas data-px="canvas"></canvas></div>
            <div class="img-stats" data-px="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-px="download">${icon('Download')}<span>Télécharger le pixel art (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-px="${name}"]`);
    const fileInput = root.querySelector('#px-file');
    const colsSelect = root.querySelector('#px-cols');
    const scaleSelect = root.querySelector('#px-scale');
    const paletteSelect = root.querySelector('#px-palette');
    const gridCheck = root.querySelector('#px-grid');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let source = null;

    function draw() {
      if (!source) return;
      try {
        const cols = clamp(Math.round(Number(colsSelect.value)) || 64, 8, 256);
        const rows = Math.max(1, Math.round((cols * source.height) / source.width));
        const scale = clamp(Math.round(Number(scaleSelect.value)) || 8, 1, 16);
        const paletteDef = PIXEL_PALETTES[paletteSelect.value] || PIXEL_PALETTES.original;
        const palette = paletteDef.colors ? paletteDef.colors.map((hex) => ({ hex, rgb: hexToRgbTuple(hex) })) : null;

        const sample = makeCanvas(cols, rows);
        const sctx = sample.getContext('2d', { willReadFrequently: true });
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(source.img, 0, 0, cols, rows);
        const data = sctx.getImageData(0, 0, cols, rows).data;

        canvas.width = cols * scale;
        canvas.height = rows * scale;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        for (let y = 0; y < rows; y += 1) {
          for (let x = 0; x < cols; x += 1) {
            const index = (y * cols + x) * 4;
            const alpha = data[index + 3];
            if (alpha < 8) continue;
            const r = data[index];
            const g = data[index + 1];
            const b = data[index + 2];
            const [nr, ng, nb] = palette ? nearestColor(r, g, b, palette) : [r, g, b];
            ctx.fillStyle = `rgba(${nr}, ${ng}, ${nb}, ${Math.max(0.15, alpha / 255).toFixed(2)})`;
            ctx.fillRect(x * scale, y * scale, scale, scale);
          }
        }
        if (gridCheck.checked) {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
          ctx.lineWidth = 1;
          for (let x = 1; x < cols; x += 1) {
            ctx.beginPath();
            ctx.moveTo(x * scale + 0.5, 0);
            ctx.lineTo(x * scale + 0.5, rows * scale);
            ctx.stroke();
          }
          for (let y = 1; y < rows; y += 1) {
            ctx.beginPath();
            ctx.moveTo(0, y * scale + 0.5);
            ctx.lineTo(cols * scale, y * scale + 0.5);
            ctx.stroke();
          }
        }
        empty.hidden = true;
        panel.hidden = false;
        stats.innerHTML = [
          ['Grille', `${cols} × ${rows} pixels`],
          ['Sortie', `${canvas.width} × ${canvas.height} px`],
          ['Palette', paletteDef.colors ? paletteDef.label : 'Couleurs d’origine'],
          ['Source', `${source.width} × ${source.height} px`],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        badge.hidden = false;
        badge.textContent = `${cols} × ${rows}`;
        downloadBtn.dataset.filename = `boussole-pixel-art-${cols}x${rows}.png`;
        setStatus(status, `Pixel art généré en ${cols} × ${rows} pixels logiques.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Rendu impossible.', 'error');
      }
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (source) revoke(source);
      source = null;
      try {
        setStatus(status, 'Chargement de l’image…');
        source = await readImageFile(file);
        draw();
      } catch (error) {
        setStatus(status, error?.message || 'Image illisible.', 'error');
      }
    });
    [colsSelect, scaleSelect, paletteSelect].forEach((el) => el.addEventListener('change', draw));
    gridCheck.addEventListener('change', draw);
    downloadBtn.addEventListener('click', async () => {
      if (!source) return;
      try {
        const blob = await canvasToBlob(canvas, 'image/png');
        downloadBlob(downloadBtn.dataset.filename || 'boussole-pixel-art.png', blob);
        showToast('Pixel art téléchargé');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    return () => revoke(source);
  },
};

/* ==========================================================================
   4. Image Blur Tool — flou d’une zone sélectionnée à la souris/au doigt
   ========================================================================== */

const imageBlurTool = {
  id: 'image-blur',
  title: 'Image Blur Tool',
  category: 'Images et photographie',
  icon: 'Droplets',
  accent: 'blue',
  description: 'Floutez une ou plusieurs zones précises d’une image (visage, plaque, document…) en les sélectionnant à la souris ou au doigt.',
  keywords: ['flouter', 'flou', 'blur', 'censurer', 'masquer', 'zone', 'image', 'confidentialité', 'image blur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="bl-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image à flouter</strong>
            <small>JPG, PNG, WebP ou BMP · 25 Mo maximum · glissez sur l’image pour délimiter la zone</small>
            <input type="file" id="bl-file" accept="image/*" />
          </label>
          <div class="field">
            <div class="field-label-row"><label for="bl-strength">Force du flou</label><output class="length-value" data-bl="strength-out" for="bl-strength">14 px</output></div>
            <input class="range" id="bl-strength" type="range" min="2" max="50" step="1" value="14" />
          </div>
          <label class="check"><input type="checkbox" id="bl-all" /><span class="check__box">${icon('Check')}</span><span class="check__label">Flouter toute l’image (ignorer la sélection)</span></label>
          <div class="plus-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-bl="undo" disabled>${icon('RotateCcw')}<span>Annuler la dernière zone</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-bl="clear" disabled>${icon('RefreshCw')}<span>Tout effacer</span></button>
          </div>
          <p class="plus-status" data-bl="status" role="status" aria-live="polite">Aucune image sélectionnée.</p>
          <div class="note">${icon('ShieldCheck')}<p>Le flou est appliqué définitivement aux pixels exportés (pas un simple calque). Augmentez la force pour les informations sensibles. Tout reste local.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Zone à flouter</span><span class="result-badge" data-bl="badge" hidden></span></div>
          <div class="img-placeholder" data-bl="empty">
            <span class="img-placeholder__icon">${icon('Droplets')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image, puis tracez un rectangle sur la zone à flouter.</p>
          </div>
          <div data-bl="panel" hidden>
            <div class="plus-canvas-scroll"><canvas data-bl="canvas"></canvas></div>
            <p class="hint" data-bl="hint" style="margin-top:8px"></p>
            <div class="img-stats" data-bl="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-bl="download">${icon('Download')}<span>Télécharger l’image floutée (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-bl="${name}"]`);
    const fileInput = root.querySelector('#bl-file');
    const strength = root.querySelector('#bl-strength');
    const strengthOut = q('strength-out');
    const allCheck = root.querySelector('#bl-all');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const hint = q('hint');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    const undoBtn = q('undo');
    const clearBtn = q('clear');
    let source = null;
    let output = null;
    let zones = [];
    let draft = null;
    let viewScale = 1;
    const supportsCanvasFilter = (() => {
      try { return 'filter' in document.createElement('canvas').getContext('2d'); } catch { return false; }
    })();

    function applyBlur(ctx, sourceCanvas, rect, radius) {
      const pad = Math.ceil(radius * 3);
      const x0 = Math.max(0, Math.floor(rect.x) - pad);
      const y0 = Math.max(0, Math.floor(rect.y) - pad);
      const x1 = Math.min(sourceCanvas.width, Math.ceil(rect.x + rect.w) + pad);
      const y1 = Math.min(sourceCanvas.height, Math.ceil(rect.y + rect.h) + pad);
      const w = x1 - x0;
      const h = y1 - y0;
      if (w < 1 || h < 1) return;
      const temp = makeCanvas(w, h);
      const tctx = temp.getContext('2d');
      tctx.filter = `blur(${radius}px)`;
      tctx.drawImage(sourceCanvas, x0, y0, w, h, 0, 0, w, h);
      tctx.filter = 'none';
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.drawImage(temp, x0, y0);
      ctx.restore();
    }

    function buildOutput() {
      if (!source) return;
      output = makeCanvas(source.width, source.height);
      const ctx = output.getContext('2d');
      ctx.drawImage(source.img, 0, 0);
      const radius = Number(strength.value) || 14;
      if (allCheck.checked) {
        const temp = makeCanvas(source.width, source.height);
        const tctx = temp.getContext('2d');
        tctx.filter = `blur(${radius}px)`;
        tctx.drawImage(source.img, 0, 0);
        tctx.filter = 'none';
        ctx.clearRect(0, 0, source.width, source.height);
        ctx.drawImage(temp, 0, 0);
      } else if (zones.length) {
        const base = makeCanvas(source.width, source.height);
        base.getContext('2d').drawImage(source.img, 0, 0);
        for (const zone of zones) applyBlur(ctx, base, zone, radius);
      }
    }

    function renderPreview() {
      if (!source) return;
      buildOutput();
      const maxDisplay = 760;
      viewScale = Math.min(1, maxDisplay / Math.max(source.width, source.height));
      const displayW = Math.max(1, Math.round(source.width * viewScale));
      const displayH = Math.max(1, Math.round(source.height * viewScale));
      canvas.width = displayW;
      canvas.height = displayH;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(output, 0, 0, displayW, displayH);

      // Mention visuelle quand toute l’image est floutée.
      if (allCheck.checked) {
        ctx.fillStyle = 'rgba(17,17,17,.72)';
        ctx.font = '700 13px system-ui, sans-serif';
        ctx.fillText('Flou appliqué à toute l’image', 10, 22);
      }
      if (draft) {
        ctx.strokeStyle = '#ffd02e';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(draft.x * viewScale, draft.y * viewScale, draft.w * viewScale, draft.h * viewScale);
        ctx.fillStyle = 'rgba(255, 208, 46, 0.18)';
        ctx.fillRect(draft.x * viewScale, draft.y * viewScale, draft.w * viewScale, draft.h * viewScale);
        ctx.setLineDash([]);
      }
      for (const zone of zones) {
        ctx.strokeStyle = '#2b59ff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(zone.x * viewScale, zone.y * viewScale, zone.w * viewScale, zone.h * viewScale);
      }
      empty.hidden = true;
      panel.hidden = false;
      const radius = Number(strength.value) || 14;
      stats.innerHTML = [
        ['Zones floutées', String(zones.length)],
        ['Force', `${radius} px`],
        ['Image', `${source.width} × ${source.height} px`],
      ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      badge.hidden = false;
      badge.textContent = `${zones.length} zone${zones.length > 1 ? 's' : ''}`;
      undoBtn.disabled = !zones.length;
      clearBtn.disabled = !zones.length && !draft;
      hint.textContent = allCheck.checked
        ? 'Toute l’image est floutée. Décochez la case pour ne flouter que des zones.'
        : zones.length
          ? 'Glissez à nouveau pour ajouter une autre zone. Les rectangles bleus rappellent les zones déjà floutées.'
          : 'Glissez sur l’image (ou posez le doigt puis déplacez-le) pour délimiter la zone à flouter.';
    }

    function eventToImage(event) {
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * source.width;
      const y = ((event.clientY - rect.top) / rect.height) * source.height;
      return { x: clamp(x, 0, source.width), y: clamp(y, 0, source.height) };
    }

    let startPoint = null;
    canvas.addEventListener('pointerdown', (event) => {
      if (!source || allCheck.checked) return;
      event.preventDefault();
      canvas.setPointerCapture?.(event.pointerId);
      startPoint = eventToImage(event);
      draft = { x: startPoint.x, y: startPoint.y, w: 0, h: 0 };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!startPoint || !draft) return;
      const point = eventToImage(event);
      draft = {
        x: Math.min(startPoint.x, point.x),
        y: Math.min(startPoint.y, point.y),
        w: Math.abs(point.x - startPoint.x),
        h: Math.abs(point.y - startPoint.y),
      };
      renderPreview();
    });
    const finishDraft = () => {
      if (!startPoint || !draft) return;
      const minSize = Math.max(4, Math.round(Math.min(source.width, source.height) * 0.01));
      if (draft.w >= minSize && draft.h >= minSize) {
        zones.push({ x: Math.round(draft.x), y: Math.round(draft.y), w: Math.round(draft.w), h: Math.round(draft.h) });
      }
      startPoint = null;
      draft = null;
      renderPreview();
    };
    canvas.addEventListener('pointerup', finishDraft);
    canvas.addEventListener('pointercancel', () => { startPoint = null; draft = null; renderPreview(); });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!supportsCanvasFilter) {
        setStatus(status, 'Le flou d’image n’est pas pris en charge par ce navigateur. Mettez-le à jour ou utilisez Chrome, Firefox ou Safari récent.', 'error');
        return;
      }
      if (source) revoke(source);
      source = null;
      zones = [];
      draft = null;
      try {
        setStatus(status, 'Chargement de l’image…');
        source = await readImageFile(file);
        allCheck.checked = false;
        renderPreview();
        setStatus(status, 'Image chargée. Glissez sur l’image pour choisir une zone à flouter.', 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Image illisible.', 'error');
      }
    });
    strength.addEventListener('input', () => {
      strengthOut.textContent = `${strength.value} px`;
      if (source) renderPreview();
    });
    allCheck.addEventListener('change', () => { if (source) renderPreview(); });
    undoBtn.addEventListener('click', () => {
      zones.pop();
      renderPreview();
    });
    clearBtn.addEventListener('click', () => {
      zones = [];
      draft = null;
      startPoint = null;
      renderPreview();
    });
    downloadBtn.addEventListener('click', async () => {
      if (!source || !output) return;
      try {
        buildOutput();
        const blob = await canvasToBlob(output, 'image/png');
        downloadBlob(`boussole-image-floutee-${zones.length || 'complete'}.png`, blob);
        showToast('Image floutée téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    return () => revoke(source);
  },
};

/* ==========================================================================
   5. Sprite Sheet Generator
   ========================================================================== */

const spriteSheetGenerator = {
  id: 'sprite-sheet-generator',
  title: 'Sprite Sheet Generator',
  category: 'Images et photographie',
  icon: 'LayoutGrid',
  accent: 'yellow',
  description: 'Assemblez plusieurs images en une planche de sprites (grille PNG) avec ses coordonnées prêtes pour un jeu ou une animation.',
  keywords: ['sprite', 'sprites', 'planche', 'sprite sheet', 'grille', 'images', 'jeu', 'animation', 'atlas'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="ss-file">
            <span class="file-drop__icon">${icon('Images')}</span>
            <strong>Choisir les images de la planche</strong>
            <small>2 à 30 images · 25 Mo maximum chacune · l’ordre de sélection est conservé</small>
            <input type="file" id="ss-file" accept="image/*" multiple />
          </label>
          <div class="plus-steps-controls">
            <div class="field">
              <label for="ss-cols">Colonnes</label>
              <div class="select-wrap"><select class="select" id="ss-cols">
                <option value="auto" selected>Automatique (grille équilibrée)</option>
                <option value="2">2</option><option value="3">3</option><option value="4">4</option>
                <option value="5">5</option><option value="6">6</option><option value="8">8</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="ss-cell">Taille des cellules</label>
              <div class="select-wrap"><select class="select" id="ss-cell">
                <option value="auto" selected>Automatique (plus grande image, max 256 px)</option>
                <option value="64">64 × 64 px</option><option value="128">128 × 128 px</option>
                <option value="256">256 × 256 px</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="ss-gap">Espacement</label>
              <div class="control"><input class="input" id="ss-gap" type="number" min="0" max="32" step="1" value="2" /><span class="control__suffix">px</span></div>
            </div>
            <div class="field">
              <label for="ss-bg">Fond</label>
              <div class="select-wrap"><select class="select" id="ss-bg">
                <option value="transparent" selected>Transparent</option>
                <option value="#ffffff">Blanc</option>
                <option value="#111111">Noir</option>
                <option value="#f4f1e9">Crème</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-ss="build">${icon('LayoutGrid')}<span>Créer la planche de sprites</span></button>
          <p class="plus-status" data-ss="status" role="status" aria-live="polite">Aucune image sélectionnée.</p>
          <div class="note">${icon('Info')}<p>Chaque image est réduite si besoin pour tenir dans sa cellule sans déformation. Le fichier JSON téléchargé donne les coordonnées de chaque sprite.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Planche de sprites</span><span class="result-badge" data-ss="badge" hidden></span></div>
          <div class="img-placeholder" data-ss="empty">
            <span class="img-placeholder__icon">${icon('LayoutGrid')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez au moins deux images puis créez la planche.</p>
          </div>
          <div data-ss="panel" hidden>
            <div class="plus-preview plus-preview--checker"><canvas data-ss="canvas"></canvas></div>
            <div class="img-stats" data-ss="stats"></div>
            <div class="plus-file-list" data-ss="files" style="margin-bottom:10px"></div>
            <div class="plus-actions">
              <button type="button" class="btn btn--ink btn--sm" data-ss="download-png">${icon('Download')}<span>Planche PNG</span></button>
              <button type="button" class="btn btn--ghost btn--sm" data-ss="download-json">${icon('FileJson')}<span>Coordonnées JSON</span></button>
            </div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ss="${name}"]`);
    const fileInput = root.querySelector('#ss-file');
    const colsSelect = root.querySelector('#ss-cols');
    const cellSelect = root.querySelector('#ss-cell');
    const gapInput = root.querySelector('#ss-gap');
    const bgSelect = root.querySelector('#ss-bg');
    const buildBtn = q('build');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const stats = q('stats');
    const filesEl = q('files');
    const badge = q('badge');
    const downloadPng = q('download-png');
    const downloadJson = q('download-json');
    let images = [];
    let sheetMeta = null;

    const cleanup = () => {
      images.forEach((item) => revoke(item));
      images = [];
    };

    fileInput.addEventListener('change', async () => {
      cleanup();
      sheetMeta = null;
      empty.hidden = false;
      panel.hidden = true;
      badge.hidden = true;
      filesEl.innerHTML = '';
      const files = [...(fileInput.files || [])];
      if (!files.length) {
        setStatus(status, 'Aucune image sélectionnée.', 'error');
        return;
      }
      if (files.length < 2) {
        setStatus(status, 'Choisissez au moins deux images pour créer une planche.', 'error');
        return;
      }
      if (files.length > 30) {
        setStatus(status, '30 images maximum par planche.', 'error');
        return;
      }
      buildBtn.disabled = true;
      setStatus(status, `Chargement des images… 0/${files.length}`);
      try {
        for (let index = 0; index < files.length; index += 1) {
          const loaded = await readImageFile(files[index]);
          images.push(loaded);
          setStatus(status, `Chargement des images… ${index + 1}/${files.length}`);
        }
        setStatus(status, `${images.length} images prêtes. Cliquez sur « Créer la planche de sprites ».`, 'success');
      } catch (error) {
        cleanup();
        setStatus(status, error?.message || 'Chargement impossible.', 'error');
      } finally {
        buildBtn.disabled = false;
      }
    });

    function buildSheet() {
      if (images.length < 2) {
        setStatus(status, 'Choisissez d’abord au moins deux images.', 'error');
        return;
      }
      try {
        const count = images.length;
        const cols = colsSelect.value === 'auto' ? Math.ceil(Math.sqrt(count)) : clamp(Number(colsSelect.value) || 1, 1, 12);
        const rows = Math.ceil(count / cols);
        let cell;
        if (cellSelect.value === 'auto') {
          cell = clamp(Math.max(...images.map((item) => Math.max(item.width, item.height))), 16, 256);
        } else {
          cell = clamp(Number(cellSelect.value) || 128, 16, 512);
        }
        const gap = clamp(Math.round(Number(gapInput.value) || 0), 0, 32);
        const bg = bgSelect.value;
        const width = cols * cell + (cols - 1) * gap;
        const height = rows * cell + (rows - 1) * gap;
        if (width > 4096 || height > 4096) throw new Error('La planche dépasserait 4096 × 4096 px. Réduisez le nombre de colonnes, la taille des cellules ou l’espacement.');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        if (bg !== 'transparent') {
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, width, height);
        }
        const frames = [];
        images.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const x = col * (cell + gap);
          const y = row * (cell + gap);
          const scale = Math.min(cell / item.width, cell / item.height);
          const w = Math.max(1, Math.round(item.width * scale));
          const h = Math.max(1, Math.round(item.height * scale));
          const dx = x + Math.round((cell - w) / 2);
          const dy = y + Math.round((cell - h) / 2);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(item.img, dx, dy, w, h);
          frames.push({ index, name: item.file.name, x: dx, y: dy, width: w, height: h, column: col, row });
        });
        sheetMeta = { width, height, cell, columns: cols, rows, gap, count, frames };
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${cols} × ${rows}`;
        stats.innerHTML = [
          ['Images', String(count)],
          ['Grille', `${cols} colonnes × ${rows} lignes`],
          ['Dimensions', `${width} × ${height} px`],
          ['Cellules', `${cell} × ${cell} px`],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        filesEl.innerHTML = frames.slice(0, 30).map((frame) => `<div class="plus-file-row"><div class="plus-file-row__main"><strong>${escapeHtml(frame.name)}</strong><small>Cellule ${frame.column + 1}, ligne ${frame.row + 1} · ${frame.width} × ${frame.height} px à (${frame.x}, ${frame.y})</small></div><span class="plus-chip">#${frame.index + 1}</span></div>`).join('');
        setStatus(status, `Planche créée : ${count} sprites sur ${cols} colonnes (${width} × ${height} px).`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Création de la planche impossible.', 'error');
      }
    }

    buildBtn.addEventListener('click', buildSheet);
    [colsSelect, cellSelect, bgSelect].forEach((el) => el.addEventListener('change', () => { if (sheetMeta) buildSheet(); }));
    gapInput.addEventListener('change', () => { if (sheetMeta) buildSheet(); });

    downloadPng.addEventListener('click', async () => {
      if (!sheetMeta) return;
      try {
        const blob = await canvasToBlob(canvas, 'image/png');
        downloadBlob(`boussole-sprite-sheet-${sheetMeta.width}x${sheetMeta.height}.png`, blob);
        showToast('Planche téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });
    downloadJson.addEventListener('click', () => {
      if (!sheetMeta) return;
      const payload = {
        generator: 'Boussole — Sprite Sheet Generator',
        image: `boussole-sprite-sheet-${sheetMeta.width}x${sheetMeta.height}.png`,
        width: sheetMeta.width,
        height: sheetMeta.height,
        cell: { width: sheetMeta.cell, height: sheetMeta.cell },
        columns: sheetMeta.columns,
        rows: sheetMeta.rows,
        spacing: sheetMeta.gap,
        frames: sheetMeta.frames,
      };
      downloadText('boussole-sprite-sheet.json', `${JSON.stringify(payload, null, 2)}\n`, 'application/json;charset=utf-8');
      showToast('Coordonnées JSON téléchargées');
    });

    return cleanup;
  },
};

/* ==========================================================================
   6. GIF Frame Extractor
   ========================================================================== */

const gifFrameExtractor = {
  id: 'gif-frame-extractor',
  title: 'GIF Frame Extractor',
  category: 'Images et photographie',
  icon: 'Film',
  accent: 'ink',
  description: 'Extrayez chaque image d’un GIF animé en PNG, avec la durée d’affichage, en aperçu ou dans une archive ZIP.',
  keywords: ['gif', 'images', 'extraire', 'frames', 'animation', 'png', 'zip', 'gif frame extractor'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="gf-file">
            <span class="file-drop__icon">${icon('Film')}</span>
            <strong>Choisir un GIF animé</strong>
            <small>GIF · 25 Mo maximum · 200 images maximum · décodage local</small>
            <input type="file" id="gf-file" accept="image/gif,.gif" />
          </label>
          <div class="plus-actions">
            <button type="button" class="btn btn--ink" data-gf="extract" disabled>${icon('Scissors')}<span>Extraire les images</span></button>
          </div>
          <p class="plus-status" data-gf="status" role="status" aria-live="polite">Aucun GIF sélectionné.</p>
          <div class="note">${icon('Info')}<p>Les images sont recomposées telles qu’elles apparaissent à l’écran (transparence et effacement entre images gérés). Le GIF d’origine n’est pas modifié.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Images du GIF</span><span class="result-badge" data-gf="badge" hidden></span></div>
          <div class="img-placeholder" data-gf="empty">
            <span class="img-placeholder__icon">${icon('Film')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez un GIF puis cliquez sur « Extraire les images ».</p>
          </div>
          <div data-gf="panel" hidden>
            <div class="plus-preview plus-preview--checker"><canvas data-gf="canvas"></canvas></div>
            <div class="field" style="margin-top:10px">
              <div class="field-label-row"><label for="gf-range">Image affichée</label><output class="length-value" data-gf="range-out" for="gf-range">1 / 1</output></div>
              <input class="range" id="gf-range" type="range" min="1" max="1" step="1" value="1" />
            </div>
            <p class="hint" data-gf="meta"></p>
            <div class="img-stats" data-gf="stats"></div>
            <div class="plus-actions" style="margin-bottom:10px">
              <button type="button" class="btn btn--ink btn--sm" data-gf="download-one">${icon('Download')}<span>Image affichée (PNG)</span></button>
              <button type="button" class="btn btn--ghost btn--sm" data-gf="download-zip">${icon('FileArchive')}<span>Toutes les images (ZIP)</span></button>
            </div>
            <div class="plus-chips" data-gf="thumbs"></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-gf="${name}"]`);
    const fileInput = root.querySelector('#gf-file');
    const extractBtn = q('extract');
    const status = q('status');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const range = root.querySelector('#gf-range');
    const rangeOut = q('range-out');
    const meta = q('meta');
    const stats = q('stats');
    const badge = q('badge');
    const thumbs = q('thumbs');
    const downloadOne = q('download-one');
    const downloadZip = q('download-zip');
    let file = null;
    let frames = [];
    let delays = [];
    let width = 0;
    let height = 0;
    let viewIndex = 0;
    let busy = false;

    fileInput.addEventListener('change', () => {
      file = fileInput.files?.[0] || null;
      frames = [];
      extractBtn.disabled = !file;
      panel.hidden = true;
      badge.hidden = true;
      empty.hidden = false;
      empty.innerHTML = `<span class="img-placeholder__icon">${icon('Film')}</span><strong>${file ? escapeHtml(file.name) : 'Rien à afficher pour l’instant'}</strong><p>${file ? `${formatFileSize(file.size)} · cliquez sur « Extraire les images ».` : 'Choisissez un GIF puis cliquez sur « Extraire les images ».'}</p>`;
      setStatus(status, file ? `${file.name} sélectionné (${formatFileSize(file.size)}).` : 'Aucun GIF sélectionné.');
    });

    function showFrame(index) {
      if (!frames.length) return;
      viewIndex = clamp(index, 0, frames.length - 1);
      const frame = frames[viewIndex];
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(frame.canvas, 0, 0);
      rangeOut.textContent = `${viewIndex + 1} / ${frames.length}`;
      range.value = String(viewIndex + 1);
      meta.textContent = `Image ${viewIndex + 1} sur ${frames.length} · durée d’affichage : ${frame.delay} ms · ${width} × ${height} px`;
      thumbs.querySelectorAll('[data-gf-thumb]').forEach((btn) => btn.classList.toggle('is-active', Number(btn.dataset.gfThumb) === viewIndex));
    }

    extractBtn.addEventListener('click', async () => {
      if (!file || busy) return;
      busy = true;
      extractBtn.disabled = true;
      frames = [];
      panel.hidden = true;
      badge.hidden = true;
      setStatus(status, 'Décodage du GIF…');
      try {
        if (file.size > MAX_IMAGE_BYTES) throw new Error('Ce GIF dépasse 25 Mo.');
        const module = await import('gifuct-js');
        const gifuct = module.parseGIF ? module : (module.default || module);
        const { parseGIF, decompressFrames } = gifuct;
        if (typeof parseGIF !== 'function' || typeof decompressFrames !== 'function') throw new Error('Le décodeur GIF n’a pas pu être chargé.');
        const buffer = await file.arrayBuffer();
        const parsed = parseGIF(buffer);
        const decoded = decompressFrames(parsed, true);
        if (!decoded.length) throw new Error('Aucune image trouvée dans ce GIF.');
        if (decoded.length > 200) throw new Error(`Ce GIF contient ${decoded.length} images : la limite est de 200 images par extraction.`);
        width = parsed.lsd?.width || decoded[0].dims.width;
        height = parsed.lsd?.height || decoded[0].dims.height;
        if (width * height > 4096 * 4096) throw new Error('Ce GIF est trop grand pour être décodé dans le navigateur.');
        let previous = null;
        let beforePrevious = null;
        let lastDisposal = 0;
        let lastDims = null;
        for (let index = 0; index < decoded.length; index += 1) {
          const frame = decoded[index];
          const full = makeCanvas(width, height);
          const fctx = full.getContext('2d');
          if (previous) fctx.drawImage(previous, 0, 0);
          if (lastDisposal === 2 && lastDims) fctx.clearRect(lastDims.left, lastDims.top, lastDims.width, lastDims.height);
          if (lastDisposal === 3 && beforePrevious) fctx.drawImage(beforePrevious, 0, 0);
          const patch = makeCanvas(frame.dims.width, frame.dims.height);
          patch.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.patch), frame.dims.width, frame.dims.height), 0, 0);
          fctx.drawImage(patch, frame.dims.left, frame.dims.top);
          frames.push({ canvas: full, delay: Math.max(0, Number(frame.delay) || 0) });
          beforePrevious = previous;
          previous = full;
          lastDisposal = frame.disposalType;
          lastDims = frame.dims;
          if (index % 10 === 0) setStatus(status, `Recomposition des images… ${index + 1}/${decoded.length}`);
        }
        range.max = String(frames.length);
        range.value = '1';
        rangeOut.textContent = `1 / ${frames.length}`;
        thumbs.innerHTML = frames.slice(0, 60).map((_, index) => `<button type="button" class="pill${index === 0 ? ' is-active' : ''}" data-gf-thumb="${index}">${index + 1}</button>`).join('') + (frames.length > 60 ? `<span class="hint">+ ${frames.length - 60} autres (curseur)</span>` : '');
        const totalDuration = frames.reduce((sum, item) => sum + item.delay, 0);
        stats.innerHTML = [
          ['Images', String(frames.length)],
          ['Dimensions', `${width} × ${height} px`],
          ['Durée totale', `${(totalDuration / 1000).toFixed(2)} s`],
          ['Durée moyenne', `${Math.round(totalDuration / frames.length)} ms`],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${frames.length} image${frames.length > 1 ? 's' : ''}`;
        viewIndex = 0;
        showFrame(0);
        setStatus(status, `${frames.length} image${frames.length > 1 ? 's' : ''} extraite${frames.length > 1 ? 's' : ''} du GIF.`, 'success');
      } catch (error) {
        frames = [];
        panel.hidden = true;
        badge.hidden = true;
        empty.hidden = false;
        setStatus(status, error?.message || 'Extraction impossible. Vérifiez que le fichier est bien un GIF animé.', 'error');
      } finally {
        busy = false;
        extractBtn.disabled = !file;
      }
    });

    range.addEventListener('input', () => showFrame(Number(range.value) - 1));
    thumbs.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-gf-thumb]');
      if (btn) showFrame(Number(btn.dataset.gfThumb));
    });

    downloadOne.addEventListener('click', async () => {
      if (!frames.length) return;
      try {
        const blob = await canvasToBlob(frames[viewIndex].canvas, 'image/png');
        downloadBlob(`boussole-gif-image-${String(viewIndex + 1).padStart(3, '0')}.png`, blob);
        showToast('Image téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    downloadZip.addEventListener('click', async () => {
      if (!frames.length) return;
      const originalLabel = downloadZip.querySelector('span')?.textContent;
      downloadZip.disabled = true;
      if (originalLabel) downloadZip.querySelector('span').textContent = 'Préparation du ZIP…';
      try {
        const { zipSync, strToU8 } = await import('fflate');
        const entries = {};
        for (let index = 0; index < frames.length; index += 1) {
          const blob = await canvasToBlob(frames[index].canvas, 'image/png');
          entries[`image-${String(index + 1).padStart(3, '0')}.png`] = new Uint8Array(await blob.arrayBuffer());
          if (index % 10 === 0) setStatus(status, `Préparation du ZIP… ${index + 1}/${frames.length}`);
        }
        const total = frames.reduce((sum, item) => sum + item.delay, 0);
        entries['infos.txt'] = strToU8(`Images extraites du GIF « ${file?.name || 'animation.gif'} » par Boussole\nNombre d’images : ${frames.length}\nDimensions : ${width} × ${height} px\nDurée totale : ${(total / 1000).toFixed(2)} s\n\nDélais (ms) : ${frames.map((item) => item.delay).join(', ')}\n`);
        const zipped = zipSync(entries, { level: 0 });
        downloadBlob(`boussole-gif-images-${frames.length}.zip`, new Blob([zipped], { type: 'application/zip' }));
        showToast('Archive ZIP téléchargée');
        setStatus(status, `${frames.length} images exportées dans le ZIP.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Création du ZIP impossible.', 'error');
      } finally {
        downloadZip.disabled = false;
        if (originalLabel) downloadZip.querySelector('span').textContent = originalLabel;
      }
    });
  },
};

export const imagesPlusTools = [
  imageMetadataViewer,
  imageComparison,
  imagePixelArt,
  imageBlurTool,
  spriteSheetGenerator,
  gifFrameExtractor,
];
