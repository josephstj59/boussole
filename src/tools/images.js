import './images.css';
import {
  icon, copyText, escapeHtml, showToast, formatFileSize, fmtFlex,
} from '../lib/ui.js';
import {
  downloadBlob, downloadText, fileToDataURL, fileToText, loadImage,
} from '../lib/toolkit.js';

/* ==========================================================================
   Images & graphisme — 28 outils qui travaillent dans le navigateur.
   Aucun fichier n’est envoyé sur un serveur.
   ========================================================================== */

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_SIDE = 4096;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const q = (root, selector) => root.querySelector(selector);

/* ------------------------------ Couleurs -------------------------------- */

function hexToRgb(hex) {
  let value = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(value)) value = value.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

const rgbToHex = ({ r, g, b }) =>
  `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;

function rgbToHsl({ r, g, b }) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb({ h, s, l }) {
  const hh = ((Number(h) % 360) + 360) % 360 / 360;
  const ss = clamp(Number(s), 0, 100) / 100;
  const ll = clamp(Number(l), 0, 100) / 100;
  if (ss === 0) {
    const v = Math.round(ll * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p, qq, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (qq - p) * 6 * tt;
    if (tt < 1 / 2) return qq;
    if (tt < 2 / 3) return p + (qq - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const qq = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - qq;
  return {
    r: Math.round(hue2rgb(p, qq, hh + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, qq, hh) * 255),
    b: Math.round(hue2rgb(p, qq, hh - 1 / 3) * 255),
  };
}

function rgbToCmyk({ r, g, b }) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const k = 1 - Math.max(rr, gg, bb);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: Math.round(((1 - rr - k) / (1 - k)) * 100),
    m: Math.round(((1 - gg - k) / (1 - k)) * 100),
    y: Math.round(((1 - bb - k) / (1 - k)) * 100),
    k: Math.round(k * 100),
  };
}

function parseColor(input) {
  const value = String(input || '').trim();
  const hex = hexToRgb(value);
  if (hex) return hex;
  const rgb = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/i.exec(value);
  if (rgb) return { r: clamp(Number(rgb[1]), 0, 255), g: clamp(Number(rgb[2]), 0, 255), b: clamp(Number(rgb[3]), 0, 255) };
  const hsl = /^hsla?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%/i.exec(value);
  if (hsl) return hslToRgb({ h: Number(hsl[1]), s: Number(hsl[2]), l: Number(hsl[3]) });
  return null;
}

const colorFormats = (rgb) => {
  const hsl = rgbToHsl(rgb);
  const cmyk = rgbToCmyk(rgb);
  return {
    hex: rgbToHex(rgb),
    rgb: `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`,
    hsl: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`,
    cmyk: `cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)`,
  };
};

/* ------------------------------ Canvas ---------------------------------- */

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Le navigateur n’a pas pu créer le fichier image.'));
    }, type, quality);
  });
}

async function downloadCanvas(canvas, filename, type = 'image/png', quality) {
  const blob = await canvasToBlob(canvas, type, quality);
  downloadBlob(filename, blob);
  showToast('Image téléchargée');
}

function drawCover(ctx, img, x, y, width, height) {
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const sw = img.naturalWidth * scale;
  const sh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (width - sw) / 2, y + (height - sh) / 2, sw, sh);
}

function drawContain(ctx, img, x, y, width, height) {
  const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
  const sw = img.naturalWidth * scale;
  const sh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (width - sw) / 2, y + (height - sh) / 2, sw, sh);
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text || '').split(/\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMultiline(ctx, text, x, y, maxWidth, lineHeight, { align = 'left', maxLines = 8 } = {}) {
  const lines = wrapLines(ctx, text, maxWidth).slice(0, maxLines);
  lines.forEach((line, index) => {
    const drawX = align === 'center' ? x : align === 'right' ? x - maxWidth : x;
    ctx.fillText(line, drawX, y + index * lineHeight);
  });
  return lines.length;
}

/* ------------------------------ Fichiers -------------------------------- */

function fileDropHTML(id, { multiple = false, accept = 'image/*', label = 'Choisir une image', hint = 'JPG, PNG, WebP, GIF ou SVG · 25 Mo maximum' } = {}) {
  return `
    <label class="file-drop" for="${id}-file">
      <span class="file-drop__icon">${icon('ImageUp')}</span>
      <strong>${escapeHtml(label)}</strong>
      <small>${escapeHtml(hint)}</small>
      <input type="file" id="${id}-file" data-file accept="${escapeHtml(accept)}"${multiple ? ' multiple' : ''} />
    </label>`;
}

async function readImageFiles(files, { multiple = false, maxFiles = 4 } = {}) {
  const list = [...files].filter(Boolean);
  if (!list.length) return [];
  if (!multiple && list.length > 1) throw new Error('Choisissez une seule image à la fois.');
  if (list.length > maxFiles) throw new Error(`${maxFiles} images maximum.`);
  const loaded = [];
  for (const file of list) {
    if (!file.type.startsWith('image/') && !file.name.toLowerCase().endsWith('.svg')) throw new Error(`« ${file.name} » n’est pas une image.`);
    if (file.size > MAX_IMAGE_BYTES) throw new Error(`« ${file.name} » dépasse 25 Mo.`);
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      loaded.push({ file, url, img, width: img.naturalWidth, height: img.naturalHeight });
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }
  return loaded;
}

function revokeImages(images) {
  images.forEach((item) => {
    if (item.url) URL.revokeObjectURL(item.url);
  });
}

function rangeHTML(id, label, { min = 0, max = 100, value = 50, step = 1, unit = '%' } = {}) {
  return `
    <div class="field">
      <div class="field-label-row">
        <label for="${id}">${escapeHtml(label)}</label>
        <output class="length-value" data-range-output="${id}" data-suffix="${escapeHtml(unit)}" for="${id}">${escapeHtml(String(value))}${escapeHtml(unit)}</output>
      </div>
      <input class="range" id="${id}" data-control type="range" min="${min}" max="${max}" step="${step}" value="${value}" />
    </div>`;
}

function syncRangeOutputs(root) {
  root.querySelectorAll('[data-range-output]').forEach((output) => {
    const input = root.querySelector(`#${output.dataset.rangeOutput}`);
    if (input) output.textContent = `${input.value}${output.dataset.suffix || ''}`;
  });
}

/* ------------------------- Fabrique d’atelier image ---------------------- */

function imageStudioTool(config) {
  const {
    id, title, category = 'Images & graphisme', icon: iconName, accent = 'blue', description,
    keywords = [], upload = true, multiple = false, maxFiles = 4, accept = 'image/*',
    controls = '', note = '', resultLabel = 'Aperçu', emptyText = 'Choisissez une image pour commencer.',
    downloadLabel = 'Télécharger l’image', actionsHTML = '', draw, bind, afterLoad,
    allowEmpty = !upload, checkerboard = false, downloadName, mime = 'image/png', quality,
    initial = true,
  } = config;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'image', 'photo', 'graphisme', 'canvas', 'télécharger'])],
    render() {
      return `
        <div class="tool-grid image-studio">
          <div class="tool-form">
            ${upload ? fileDropHTML(id, { multiple, accept, label: multiple ? 'Choisir des images' : 'Choisir une image', hint: multiple ? `2 à ${maxFiles} images · 25 Mo maximum chacune` : 'JPG, PNG, WebP, GIF ou SVG · 25 Mo maximum' }) : ''}
            ${controls}
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label">${escapeHtml(resultLabel)}</span><span class="result-badge" data-badge hidden></span></div>
            <div class="img-placeholder" data-empty>
              <span class="img-placeholder__icon">${icon('FileImage')}</span>
              <strong>Rien à afficher pour l’instant</strong>
              <p>${escapeHtml(emptyText)}</p>
            </div>
            <div data-panel hidden>
              <div class="preview-box${checkerboard ? ' is-checkerboard' : ''}"><canvas data-canvas></canvas></div>
              <div class="img-stats" data-stats></div>
              <p class="hint" data-status></p>
              ${actionsHTML ? `<div class="inline-actions image-actions" data-actions>${actionsHTML}</div>` : ''}
              <button type="button" class="btn btn--ink btn--block" data-download>${icon('Download')}<span>${escapeHtml(downloadLabel)}</span></button>
            </div>
          </aside>
        </div>`;
    },
    init(root) {
      const fileInput = q(root, '[data-file]');
      const canvas = q(root, '[data-canvas]');
      const emptyEl = q(root, '[data-empty]');
      const panel = q(root, '[data-panel]');
      const statsEl = q(root, '[data-stats]');
      const statusEl = q(root, '[data-status]');
      const badgeEl = q(root, '[data-badge]');
      const downloadBtn = q(root, '[data-download]');
      const state = { images: [], output: null, meta: null, pickedColor: null };

      function showEmpty(message = emptyText) {
        emptyEl.hidden = false;
        emptyEl.innerHTML = `
          <span class="img-placeholder__icon">${icon('FileImage')}</span>
          <strong>Rien à afficher pour l’instant</strong>
          <p>${escapeHtml(message)}</p>`;
        panel.hidden = true;
        downloadBtn.disabled = true;
      }

      function setStatus(message, isError = false) {
        statusEl.textContent = message || '';
        statusEl.classList.toggle('is-error', Boolean(isError));
      }

      function update() {
        syncRangeOutputs(root);
        if (upload && !state.images.length && !allowEmpty) {
          showEmpty();
          return;
        }
        let result;
        try {
          result = draw({ images: state.images, root, canvas, state });
        } catch (error) {
          console.error(`Erreur de rendu (${id})`, error);
          showEmpty(error?.message || 'Le rendu a échoué.');
          setStatus(error?.message || 'Le rendu a échoué.', true);
          return;
        }
        if (!result) {
          showEmpty();
          return;
        }
        emptyEl.hidden = true;
        panel.hidden = false;
        state.meta = result;
        state.output = canvas;
        statsEl.innerHTML = (result.stats || [])
          .map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`)
          .join('');
        setStatus(result.status || '', false);
        if (result.badge) {
          badgeEl.hidden = false;
          badgeEl.textContent = result.badge;
        } else {
          badgeEl.hidden = true;
        }
        downloadBtn.disabled = false;
        downloadBtn.dataset.filename = result.downloadName || downloadName || `${id}.png`;
        downloadBtn.dataset.mime = result.mime || mime;
        downloadBtn.dataset.quality = result.quality ?? quality ?? '';
      }

      if (fileInput) {
        fileInput.addEventListener('change', async () => {
          const files = [...fileInput.files];
          if (!files.length) return;
          try {
            const loaded = await readImageFiles(files, { multiple, maxFiles });
            revokeImages(state.images);
            state.images = loaded;
            state.pickedColor = null;
            if (afterLoad) afterLoad({ images: state.images, root, state });
            update();
            const drop = fileInput.closest('.file-drop');
            if (drop) {
              const small = drop.querySelector('small');
              if (small) small.textContent = `${loaded.length} image${loaded.length > 1 ? 's' : ''} chargée${loaded.length > 1 ? 's' : ''} · ${loaded.map((item) => `${item.width}×${item.height}`).join(' · ')}`;
            }
          } catch (error) {
            showToast(error.message || 'Image illisible.');
            setStatus(error.message || 'Image illisible.', true);
          }
        });
      }

      root.querySelectorAll('input:not([type="file"]), select, textarea').forEach((el) => {
        const eventName = el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'color' ? 'change' : 'input';
        el.addEventListener(eventName, update);
      });
      if (bind) bind({ root, state, update, canvas, panel, emptyEl, statusEl, downloadBtn });
      downloadBtn.addEventListener('click', async () => {
        if (!state.output) return;
        try {
          const type = downloadBtn.dataset.mime || 'image/png';
          const qualityValue = downloadBtn.dataset.quality ? Number(downloadBtn.dataset.quality) : undefined;
          await downloadCanvas(state.output, downloadBtn.dataset.filename || `${id}.png`, type, qualityValue);
        } catch (error) {
          showToast(error.message || 'Téléchargement impossible.');
        }
      });
      if (initial) update();
      else showEmpty();
      return () => revokeImages(state.images);
    },
  };
}

/* ==========================================================================
   1. Compresseur d’images
   ========================================================================== */

const compresseurImages = {
  id: 'compresseur-images',
  title: 'Compresseur d’images',
  category: 'Images & graphisme',
  icon: 'FileDown',
  accent: 'blue',
  description: 'Allégez une photo sans la déformer, avec un aperçu du poids gagné.',
  keywords: ['compresser', 'compression', 'image', 'photo', 'poids', 'optimiser', 'jpeg', 'webp', 'qualité'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${fileDropHTML('compress-img', { label: 'Choisir une image à alléger' })}
          <div class="field">
            <label for="compress-format">Format de sortie</label>
            <div class="select-wrap">
              <select class="select" id="compress-format">
                <option value="image/jpeg">JPEG · photo légère</option>
                <option value="image/webp">WebP · bon compromis</option>
                <option value="image/png">PNG · sans perte</option>
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
          ${rangeHTML('compress-quality', 'Qualité', { min: 10, max: 100, value: 80, step: 5 })}
          <div class="field">
            <label for="compress-width">Largeur maximale</label>
            <div class="control"><input class="input" id="compress-width" type="number" inputmode="numeric" min="64" max="8000" step="10" value="1920" /><span class="control__suffix">px</span></div>
            <p class="hint">L’image n’est jamais agrandie. Laissez une grande valeur pour conserver sa taille.</p>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Tout se passe dans votre navigateur. Le poids final dépend de la photo et du format choisi.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Image allégée</span><span class="result-badge" id="compress-badge" hidden></span></div>
          <div class="img-placeholder" id="compress-empty">
            <span class="img-placeholder__icon">${icon('FileImage')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image pour voir son poids après compression.</p>
          </div>
          <div id="compress-panel" hidden>
            <div class="preview-box"><img id="compress-preview" alt="Aperçu de l’image compressée" /></div>
            <div class="img-stats" id="compress-stats"></div>
            <p class="hint" id="compress-status"></p>
            <button type="button" class="btn btn--ink btn--block" id="compress-download">${icon('Download')}<span>Télécharger l’image</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('compress-img-file');
    const formatSelect = $('compress-format');
    const qualityInput = $('compress-quality');
    const widthInput = $('compress-width');
    const preview = $('compress-preview');
    const empty = $('compress-empty');
    const panel = $('compress-panel');
    const stats = $('compress-stats');
    const status = $('compress-status');
    const badge = $('compress-badge');
    const downloadBtn = $('compress-download');
    let source = null;
    let outputBlob = null;
    let outputURL = null;
    let job = 0;

    const syncRange = () => {
      const output = root.querySelector('[data-range-output="compress-quality"]');
      if (output) output.textContent = `${qualityInput.value} %`;
    };

    function reset() {
      if (outputURL) URL.revokeObjectURL(outputURL);
      outputURL = null;
      outputBlob = null;
      empty.hidden = false;
      panel.hidden = true;
      badge.hidden = true;
      downloadBtn.disabled = true;
    }

    async function refresh() {
      syncRange();
      const quality = clamp(Number(qualityInput.value) || 80, 10, 100);
      const maxWidth = clamp(Number(widthInput.value) || 1920, 64, 8000);
      const type = formatSelect.value;
      qualityInput.disabled = type === 'image/png';
      if (!source) {
        reset();
        return;
      }
      const myJob = ++job;
      const scale = Math.min(1, maxWidth / source.width);
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      const canvas = makeCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (type === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(source.img, 0, 0, width, height);
      try {
        const blob = await canvasToBlob(canvas, type, type === 'image/png' ? undefined : quality / 100);
        if (myJob !== job) return;
        if (outputURL) URL.revokeObjectURL(outputURL);
        outputBlob = blob;
        outputURL = URL.createObjectURL(blob);
        preview.src = outputURL;
        const diff = source.file.size - blob.size;
        const pct = source.file.size ? (diff / source.file.size) * 100 : 0;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = diff >= 0 ? `− ${fmtFlex(pct, 0)} %` : `+ ${fmtFlex(Math.abs(pct), 0)} %`;
        stats.innerHTML = `
          <div class="mini-stat"><span>Avant</span><strong>${formatFileSize(source.file.size)}</strong></div>
          <div class="mini-stat"><span>Après</span><strong>${formatFileSize(blob.size)}</strong></div>
          <div class="mini-stat"><span>Dimensions</span><strong>${width} × ${height}</strong></div>
          <div class="mini-stat"><span>Écart</span><strong data-direction="${diff >= 0 ? 'down' : 'up'}">${diff >= 0 ? '−' : '+'} ${formatFileSize(Math.abs(diff))}</strong></div>`;
        status.textContent = diff >= 0
          ? `Le fichier est ${fmtFlex(pct, 0)} % plus léger.`
          : 'Le nouveau fichier est plus lourd : essayez WebP ou baissez la qualité.';
        status.classList.toggle('is-error', diff < 0);
        downloadBtn.disabled = false;
      } catch (error) {
        if (myJob !== job) return;
        status.textContent = error.message || 'Compression impossible.';
        status.classList.add('is-error');
        panel.hidden = true;
        empty.hidden = false;
      }
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const [loaded] = await readImageFiles([file]);
        if (source?.url) URL.revokeObjectURL(source.url);
        source = loaded;
        widthInput.value = String(Math.min(1920, source.width));
        await refresh();
      } catch (error) {
        showToast(error.message || 'Image illisible.');
      }
    });
    [formatSelect, qualityInput, widthInput].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    downloadBtn.addEventListener('click', () => {
      if (!outputBlob) return;
      const ext = formatSelect.value === 'image/png' ? 'png' : formatSelect.value === 'image/webp' ? 'webp' : 'jpg';
      downloadBlob(`boussole-image-compressee.${ext}`, outputBlob);
      showToast('Image téléchargée');
    });
    syncRange();
    reset();
    return () => {
      if (source?.url) URL.revokeObjectURL(source.url);
      if (outputURL) URL.revokeObjectURL(outputURL);
    };
  },
};

/* ==========================================================================
   2. Redimensionneur
   ========================================================================== */

const redimensionneurImages = imageStudioTool({
  id: 'redimensionneur-images',
  title: 'Redimensionneur d’images',
  icon: 'Scaling',
  accent: 'red',
  description: 'Changez la largeur et la hauteur d’une image, avec ou sans proportions.',
  keywords: ['redimensionner', 'taille', 'largeur', 'hauteur', 'pixels', 'image', 'photo', 'format'],
  controls: `
    <div class="field-row">
      <div class="field"><label for="resize-width">Largeur</label><div class="control"><input class="input" id="resize-width" data-control type="number" inputmode="numeric" min="1" max="8000" step="1" value="1200" /><span class="control__suffix">px</span></div></div>
      <div class="field"><label for="resize-height">Hauteur</label><div class="control"><input class="input" id="resize-height" data-control type="number" inputmode="numeric" min="1" max="8000" step="1" value="800" /><span class="control__suffix">px</span></div></div>
    </div>
    <label class="check"><input type="checkbox" id="resize-lock" data-control checked /><span class="check__box">${icon('Check')}</span><span>Conserver les proportions</span></label>
    <div class="field">
      <label for="resize-format">Format</label>
      <div class="select-wrap"><select class="select" id="resize-format" data-control><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option></select>${icon('ChevronDown')}</div>
    </div>`,
  note: 'Les proportions sont calculées à partir de l’image d’origine. Le redimensionnement ne déforme pas la photo quand le cadenas est actif.',
  emptyText: 'Choisissez une image, puis ajustez sa largeur et sa hauteur.',
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const width = clamp(Number(q(root, '#resize-width').value) || source.width, 1, 8000);
    const height = clamp(Number(q(root, '#resize-height').value) || source.height, 1, 8000);
    canvas.width = Math.round(width);
    canvas.height = Math.round(height);
    const ctx = canvas.getContext('2d');
    const type = q(root, '#resize-format').value;
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(source.img, 0, 0, canvas.width, canvas.height);
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    return {
      stats: [['Original', `${source.width} × ${source.height}`], ['Nouvelle taille', `${canvas.width} × ${canvas.height}`]],
      downloadName: `boussole-image-${canvas.width}x${canvas.height}.${ext}`,
      mime: type,
      quality: type === 'image/png' ? undefined : 0.9,
      status: 'Aperçu à taille réelle dans le navigateur.',
    };
  },
  afterLoad({ images, root }) {
    const source = images[0];
    q(root, '#resize-width').value = String(Math.min(1920, source.width));
    q(root, '#resize-height').value = String(Math.round((Math.min(1920, source.width) / source.width) * source.height));
  },
  bind({ root, state, update }) {
    const width = q(root, '#resize-width');
    const height = q(root, '#resize-height');
    const lock = q(root, '#resize-lock');
    let syncing = false;
    width.addEventListener('input', () => {
      if (syncing || !lock.checked) return;
      const source = state.images[0];
      if (!source) return;
      syncing = true;
      height.value = String(Math.max(1, Math.round((Number(width.value) || 1) * (source.height / source.width))));
      syncing = false;
      update();
    });
    height.addEventListener('input', () => {
      if (syncing || !lock.checked) return;
      const source = state.images[0];
      if (!source) return;
      syncing = true;
      width.value = String(Math.max(1, Math.round((Number(height.value) || 1) * (source.width / source.height))));
      syncing = false;
      update();
    });
  },
});

/* ==========================================================================
   3. Recadrage
   ========================================================================== */

const CROP_RATIOS = {
  libre: { label: 'Libre', ratio: null },
  '16:9': { label: '16:9', ratio: 16 / 9 },
  '16:10': { label: '16:10', ratio: 16 / 10 },
  '4:3': { label: '4:3', ratio: 4 / 3 },
  '3:2': { label: '3:2', ratio: 3 / 2 },
  '1:1': { label: '1:1', ratio: 1 },
  '9:16': { label: '9:16', ratio: 9 / 16 },
};

const recadrageImages = imageStudioTool({
  id: 'recadrage-images',
  title: 'Recadrage d’images',
  icon: 'Crop',
  accent: 'yellow',
  description: 'Gardez seulement la partie utile d’une photo, avec des formats prédéfinis (16:9, 4:3, 1:1, 9:16…) ou une zone libre.',
  keywords: ['recadrer', 'recadrage', 'crop', 'couper', 'image', 'photo', 'cadre', 'screenshot cropper', 'ratio', 'format'],
  controls: `
    <div class="field">
      <label for="crop-ratio">Format prédéfini (centré)</label>
      <div class="select-wrap">
        <select class="select" id="crop-ratio" data-control>
          <option value="libre">Libre (zone personnalisée)</option>
          <option value="16:9">16:9 · écran / vidéo</option>
          <option value="16:10">16:10 · ordinateur portable</option>
          <option value="4:3">4:3 · classique</option>
          <option value="3:2">3:2 · photo</option>
          <option value="1:1">1:1 · carré</option>
          <option value="9:16">9:16 · mobile / story</option>
        </select>
        ${icon('ChevronDown')}
      </div>
      <p class="hint">Choisissez un format pour recadrer automatiquement au centre, ou réglez librement les pourcentages ci-dessous.</p>
    </div>
    <div class="field-row">
      <div class="field"><label for="crop-x">Décalage X</label><div class="control"><input class="input" id="crop-x" data-control type="number" min="0" max="95" step="1" value="10" /><span class="control__suffix">%</span></div></div>
      <div class="field"><label for="crop-y">Décalage Y</label><div class="control"><input class="input" id="crop-y" data-control type="number" min="0" max="95" step="1" value="10" /><span class="control__suffix">%</span></div></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="crop-w">Largeur gardée</label><div class="control"><input class="input" id="crop-w" data-control type="number" min="5" max="100" step="1" value="80" /><span class="control__suffix">%</span></div></div>
      <div class="field"><label for="crop-h">Hauteur gardée</label><div class="control"><input class="input" id="crop-h" data-control type="number" min="5" max="100" step="1" value="80" /><span class="control__suffix">%</span></div></div>
    </div>`,
  note: 'Un format prédéfini centre automatiquement la plus grande zone possible au ratio choisi. Modifier un pourcentage à la main repasse en mode libre. Tout est calculé dans le navigateur.',
  emptyText: 'Choisissez une image, puis réglez la zone à garder ou choisissez un format.',
  bind({ root, update }) {
    ['crop-x', 'crop-y', 'crop-w', 'crop-h'].forEach((id) => {
      const input = root.querySelector(`#${id}`);
      if (!input) return;
      input.addEventListener('input', () => {
        const ratio = root.querySelector('#crop-ratio');
        if (ratio && ratio.value !== 'libre') {
          ratio.value = 'libre';
          update();
        }
      });
    });
  },
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const ratioKey = q(root, '#crop-ratio')?.value || 'libre';
    const preset = CROP_RATIOS[ratioKey] || CROP_RATIOS.libre;
    let sx;
    let sy;
    let sw;
    let sh;
    let xPct;
    let yPct;
    let wPct;
    let hPct;
    if (preset.ratio) {
      const target = preset.ratio;
      if (source.width / source.height > target) {
        sh = source.height;
        sw = Math.max(1, Math.round(sh * target));
      } else {
        sw = source.width;
        sh = Math.max(1, Math.round(sw / target));
      }
      sx = Math.round((source.width - sw) / 2);
      sy = Math.round((source.height - sh) / 2);
      wPct = Math.round((sw / source.width) * 100);
      hPct = Math.round((sh / source.height) * 100);
      xPct = Math.round((sx / source.width) * 100);
      yPct = Math.round((sy / source.height) * 100);
      q(root, '#crop-x').value = String(xPct);
      q(root, '#crop-y').value = String(yPct);
      q(root, '#crop-w').value = String(wPct);
      q(root, '#crop-h').value = String(hPct);
    } else {
      xPct = clamp(Number(q(root, '#crop-x').value) || 0, 0, 95);
      yPct = clamp(Number(q(root, '#crop-y').value) || 0, 0, 95);
      wPct = clamp(Number(q(root, '#crop-w').value) || 80, 5, 100 - xPct);
      hPct = clamp(Number(q(root, '#crop-h').value) || 80, 5, 100 - yPct);
      sx = Math.round((xPct / 100) * source.width);
      sy = Math.round((yPct / 100) * source.height);
      sw = Math.max(1, Math.round((wPct / 100) * source.width));
      sh = Math.max(1, Math.round((hPct / 100) * source.height));
    }
    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext('2d').drawImage(source.img, sx, sy, sw, sh, 0, 0, sw, sh);
    return {
      stats: [['Format', preset.ratio ? preset.label : 'Libre'], ['Zone gardée', `${wPct} % × ${hPct} %`], ['Résultat', `${sw} × ${sh} px`]],
      downloadName: `boussole-recadrage-${preset.ratio ? ratioKey.replace(':', 'x') + '-' : ''}${sw}x${sh}.png`,
      status: preset.ratio
        ? `Format ${preset.label} centré sur l’image : zone de ${sw} × ${sh} px.`
        : `La zone commence à ${xPct} % de la largeur et ${yPct} % de la hauteur.`,
    };
  },
});

/* ==========================================================================
   4. Rotation
   ========================================================================== */

const rotationImages = imageStudioTool({
  id: 'rotation-images',
  title: 'Rotation d’images',
  icon: 'RotateCw',
  accent: 'blue',
  description: 'Faites pivoter une photo ou retournez-la en un clic.',
  keywords: ['rotation', 'pivoter', 'tourner', '90', '180', 'miroir', 'image', 'photo'],
  controls: `
    <div class="field">
      <span class="field-label">Orientation</span>
      <div class="pill-group" role="group" aria-label="Rotation de l’image">
        <button type="button" class="pill" data-rotate="-90">${icon('RotateCcw')} Gauche</button>
        <button type="button" class="pill" data-rotate="90">${icon('RotateCw')} Droite</button>
        <button type="button" class="pill" data-rotate="180">180°</button>
      </div>
    </div>
    <div class="field">
      <span class="field-label">Miroir</span>
      <div class="pill-group" role="group" aria-label="Miroir de l’image">
        <button type="button" class="pill" data-flip="h">${icon('FlipHorizontal2')} Horizontal</button>
        <button type="button" class="pill" data-flip="v">${icon('FlipVertical2')} Vertical</button>
        <button type="button" class="pill" data-reset>${icon('RefreshCw')} Réinitialiser</button>
      </div>
    </div>`,
  emptyText: 'Choisissez une image, puis tournez-la ou retournez-la.',
  draw({ images, canvas, state }) {
    if (!images.length) return null;
    const source = images[0];
    const rotation = state.rotation || 0;
    const flipH = Boolean(state.flipH);
    const flipV = Boolean(state.flipV);
    const swap = Math.abs(rotation) % 180 === 90;
    canvas.width = swap ? source.height : source.width;
    canvas.height = swap ? source.width : source.height;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(source.img, -source.width / 2, -source.height / 2);
    ctx.restore();
    return {
      stats: [['Rotation', `${((rotation % 360) + 360) % 360}°`], ['Miroir', `${flipH ? 'horizontal' : ''}${flipH && flipV ? ' + ' : ''}${flipV ? 'vertical' : ''}` || 'aucun'], ['Dimensions', `${canvas.width} × ${canvas.height}`]],
      downloadName: `boussole-image-tournee-${canvas.width}x${canvas.height}.png`,
      status: 'L’aperçu montre le résultat final.',
    };
  },
  bind({ root, state, update }) {
    root.querySelectorAll('[data-rotate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.rotation = ((state.rotation || 0) + Number(btn.dataset.rotate)) % 360;
        update();
      });
    });
    root.querySelectorAll('[data-flip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.flip === 'h') state.flipH = !state.flipH;
        else state.flipV = !state.flipV;
        update();
      });
    });
    q(root, '[data-reset]')?.addEventListener('click', () => {
      state.rotation = 0;
      state.flipH = false;
      state.flipV = false;
      update();
    });
  },
});

/* ==========================================================================
   5. Retournement
   ========================================================================== */

const retournementImages = imageStudioTool({
  id: 'retournement-images',
  title: 'Retournement d’images',
  icon: 'FlipHorizontal2',
  accent: 'red',
  description: 'Retournez une image horizontalement ou verticalement, comme dans un miroir.',
  keywords: ['retourner', 'miroir', 'flip', 'symétrie', 'image', 'photo'],
  controls: `
    <div class="field">
      <span class="field-label">Sens du retournement</span>
      <div class="pill-group" role="group" aria-label="Retournement">
        <button type="button" class="pill" data-flip="h">${icon('FlipHorizontal2')} Horizontal</button>
        <button type="button" class="pill" data-flip="v">${icon('FlipVertical2')} Vertical</button>
        <button type="button" class="pill" data-reset>${icon('RefreshCw')} Original</button>
      </div>
    </div>`,
  emptyText: 'Choisissez une image à retourner.',
  draw({ images, canvas, state }) {
    if (!images.length) return null;
    const source = images[0];
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(state.flipH ? canvas.width : 0, state.flipV ? canvas.height : 0);
    ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
    ctx.drawImage(source.img, 0, 0);
    ctx.restore();
    return {
      stats: [['Retournement', state.flipH ? 'horizontal' : state.flipV ? 'vertical' : 'aucun'], ['Dimensions', `${canvas.width} × ${canvas.height}`]],
      downloadName: 'boussole-image-retournee.png',
    };
  },
  bind({ root, state, update }) {
    root.querySelectorAll('[data-flip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.flip === 'h') {
          state.flipH = !state.flipH;
          state.flipV = false;
        } else {
          state.flipV = !state.flipV;
          state.flipH = false;
        }
        update();
      });
    });
    q(root, '[data-reset]')?.addEventListener('click', () => {
      state.flipH = false;
      state.flipV = false;
      update();
    });
  },
});

/* ==========================================================================
   6. Suppression d’un arrière-plan uni
   ========================================================================== */

const suppressionArrierePlan = imageStudioTool({
  id: 'suppression-arriere-plan',
  title: 'Supprimer un arrière-plan uni',
  icon: 'Eraser',
  accent: 'yellow',
  description: 'Rendez transparent un fond de couleur proche, directement dans le navigateur.',
  keywords: ['arrière-plan', 'arriere plan', 'fond', 'transparent', 'détourer', 'detourer', 'image', 'png'],
  controls: `
    <div class="field">
      <label for="bg-color">Couleur du fond</label>
      <div class="inline-actions">
        <input class="input color-input" id="bg-color" data-control type="color" value="#ffffff" />
        <button type="button" class="btn btn--ghost btn--sm" data-pick-corner>${icon('Pipette')} Prendre le coin</button>
      </div>
      <p class="hint">Cliquez aussi directement sur l’aperçu pour prélever une couleur.</p>
    </div>
    ${rangeHTML('bg-tolerance', 'Tolérance', { min: 0, max: 180, value: 55, step: 5, unit: '' })}
    <div class="note">${icon('Info')}<p>Cet outil convient aux fonds unis ou presque unis. Il ne détoure pas les cheveux, les objets complexes ou les arrière-plans détaillés.</p></div>`,
  emptyText: 'Choisissez une image avec un fond uni, puis ajustez la tolérance.',
  checkerboard: true,
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const scale = Math.min(1, 2200 / Math.max(source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, width, height);
    const target = hexToRgb(q(root, '#bg-color').value) || { r: 255, g: 255, b: 255 };
    const tolerance = clamp(Number(q(root, '#bg-tolerance').value) || 0, 0, 180);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    let transparent = 0;
    for (let i = 0; i < data.length; i += 4) {
      const distance = Math.sqrt(
        (data[i] - target.r) ** 2 + (data[i + 1] - target.g) ** 2 + (data[i + 2] - target.b) ** 2,
      );
      if (distance <= tolerance) {
        data[i + 3] = 0;
        transparent += 1;
      }
    }
    ctx.putImageData(imageData, 0, 0);
    const pct = (transparent / (width * height)) * 100;
    return {
      stats: [['Couleur retirée', rgbToHex(target)], ['Pixels transparents', `${fmtFlex(pct, 1)} %`], ['Dimensions', `${width} × ${height}`]],
      downloadName: 'boussole-image-detouree.png',
      status: 'Le damier indique les zones transparentes. Téléchargez en PNG pour conserver la transparence.',
    };
  },
  bind({ root, state, update, canvas }) {
    q(root, '[data-pick-corner]')?.addEventListener('click', () => {
      const source = state.images[0];
      if (!source) return;
      const temp = makeCanvas(1, 1);
      const ctx = temp.getContext('2d');
      ctx.drawImage(source.img, 0, 0, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      q(root, '#bg-color').value = rgbToHex({ r, g, b });
      update();
    });
    canvas.addEventListener('click', (event) => {
      const source = state.images[0];
      if (!source) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * source.width);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * source.height);
      const temp = makeCanvas(1, 1);
      const ctx = temp.getContext('2d');
      ctx.drawImage(source.img, -x, -y);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      q(root, '#bg-color').value = rgbToHex({ r, g, b });
      update();
    });
  },
});

/* ==========================================================================
   7. Codes-barres Code 128 B
   ========================================================================== */

const CODE128_PATTERNS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 ' +
  '122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 ' +
  '321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 ' +
  '211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 ' +
  '213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 ' +
  '121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 ' +
  '241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 ' +
  '412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 ' +
  '211214 211232 2331112'
).split(' ');

function encodeCode128B(text) {
  const value = String(text || '');
  if (!value) throw new Error('Saisissez un texte à encoder.');
  if ([...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126)) {
    throw new Error('Le Code 128 B accepte uniquement les caractères ASCII imprimables (lettres sans accents, chiffres, ponctuation).');
  }
  const codes = [...value].map((char) => char.charCodeAt(0) - 32);
  const start = 104;
  let checksum = start;
  codes.forEach((code, index) => {
    checksum += code * (index + 1);
  });
  checksum %= 103;
  return [start, ...codes, checksum, 106].map((valueCode) => CODE128_PATTERNS[valueCode]);
}

function barcodeSVG(text, { height = 90, moduleWidth = 2, showText = true } = {}) {
  const patterns = encodeCode128B(text);
  const quiet = 10;
  const modules = quiet * 2 + patterns.reduce((sum, pattern) => sum + [...pattern].reduce((s, digit) => s + Number(digit), 0), 0);
  const width = modules * moduleWidth;
  const textHeight = showText ? 24 : 0;
  const totalHeight = height + textHeight;
  let x = quiet * moduleWidth;
  const bars = [];
  for (const pattern of patterns) {
    [...pattern].forEach((digit, index) => {
      const barWidth = Number(digit) * moduleWidth;
      if (index % 2 === 0) {
        bars.push(`<rect x="${x}" y="0" width="${barWidth}" height="${height}" fill="#111111" />`);
      }
      x += barWidth;
    });
  }
  const label = showText
    ? `<text x="${width / 2}" y="${height + 18}" text-anchor="middle" font-family="monospace" font-size="14" fill="#111111">${escapeHtml(text)}</text>`
    : '';
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}" role="img" aria-label="Code-barres ${escapeHtml(text)}"><rect width="100%" height="100%" fill="#ffffff"/>${bars.join('')}${label}</svg>`,
    width,
    height: totalHeight,
    barHeight: height,
    moduleWidth,
    patterns,
  };
}

const codesBarres = {
  id: 'codes-barres',
  title: 'Générateur de codes-barres',
  category: 'Images & graphisme',
  icon: 'Barcode',
  accent: 'ink',
  description: 'Créez un code-barres Code 128 B lisible par les lecteurs du quotidien.',
  keywords: ['code-barres', 'code barre', 'barcode', 'code 128', 'étiquette', 'etiquette', 'produit', 'scan'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="barcode-text">Texte à encoder</label>
            <input class="input" id="barcode-text" type="text" value="BOUSSOLE-2026" maxlength="80" autocomplete="off" />
            <p class="hint">Lettres sans accents, chiffres et ponctuation ASCII. Le Code 128 B n’accepte pas les emojis.</p>
          </div>
          <div class="field-row">
            <div class="field"><label for="barcode-height">Hauteur des barres</label><div class="control"><input class="input" id="barcode-height" type="number" min="40" max="180" step="5" value="90" /><span class="control__suffix">px</span></div></div>
            <div class="field"><label for="barcode-module">Épaisseur</label><div class="control"><input class="input" id="barcode-module" type="number" min="1" max="5" step="1" value="2" /><span class="control__suffix">px</span></div></div>
          </div>
          <label class="check"><input type="checkbox" id="barcode-label" checked /><span class="check__box">${icon('Check')}</span><span>Afficher le texte sous les barres</span></label>
          <div class="note">${icon('Info')}<p>Code 128 B conforme à la norme ISO/IEC 15417. Vérifiez toujours le code avec le lecteur qui l’utilisera.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Code-barres</span><span class="result-badge" id="barcode-badge">Code 128 B</span></div>
          <div class="barcode-preview" id="barcode-preview"></div>
          <p class="hint" id="barcode-status"></p>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="barcode-svg">${icon('Download')}<span>SVG</span></button>
            <button type="button" class="btn btn--ink btn--sm" id="barcode-png">${icon('Download')}<span>PNG</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textInput = $('barcode-text');
    const heightInput = $('barcode-height');
    const moduleInput = $('barcode-module');
    const labelInput = $('barcode-label');
    const preview = $('barcode-preview');
    const status = $('barcode-status');
    const svgBtn = $('barcode-svg');
    const pngBtn = $('barcode-png');
    let current = null;

    function refresh() {
      try {
        current = barcodeSVG(textInput.value, {
          height: clamp(Number(heightInput.value) || 90, 40, 180),
          moduleWidth: clamp(Number(moduleInput.value) || 2, 1, 5),
          showText: labelInput.checked,
        });
        preview.innerHTML = current.svg;
        status.textContent = `${current.patterns.length} symboles · ${current.width} px de large.`;
        status.classList.remove('is-error');
        svgBtn.disabled = false;
        pngBtn.disabled = false;
      } catch (error) {
        current = null;
        preview.innerHTML = `<span class="barcode-empty">${icon('Barcode')}<small>Le code apparaîtra ici.</small></span>`;
        status.textContent = error.message;
        status.classList.add('is-error');
        svgBtn.disabled = true;
        pngBtn.disabled = true;
      }
    }

    [textInput, heightInput, moduleInput, labelInput].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    svgBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText('boussole-code-barres.svg', current.svg, 'image/svg+xml;charset=utf-8');
      showToast('Code-barres SVG téléchargé');
    });
    pngBtn.addEventListener('click', async () => {
      if (!current) return;
      const scale = 2;
      const canvas = makeCanvas(current.width * scale, current.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111111';
      let x = 10 * current.moduleWidth * scale;
      for (const pattern of current.patterns) {
        [...pattern].forEach((digit, index) => {
          const barWidth = Number(digit) * current.moduleWidth * scale;
          if (index % 2 === 0) ctx.fillRect(x, 0, barWidth, current.barHeight * scale);
          x += barWidth;
        });
      }
      if (labelInput.checked) {
        ctx.fillStyle = '#111111';
        ctx.font = `${14 * scale}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(textInput.value, canvas.width / 2, (current.barHeight + 18) * scale);
      }
      try {
        await downloadCanvas(canvas, 'boussole-code-barres.png');
      } catch (error) {
        showToast(error.message || 'Téléchargement impossible.');
      }
    });
    refresh();
  },
};

/* ==========================================================================
   8. Palettes de couleurs
   ========================================================================== */

function paletteFrom(baseHex, harmony) {
  const base = hexToRgb(baseHex) || { r: 40, g: 87, b: 245 };
  const hsl = rgbToHsl(base);
  let colors;
  if (harmony === 'complementaire') {
    colors = [0, 180, 150, 210, 30].map((offset) => hslToRgb({ ...hsl, h: hsl.h + offset }));
  } else if (harmony === 'analogique') {
    colors = [-60, -30, 0, 30, 60].map((offset) => hslToRgb({ ...hsl, h: hsl.h + offset }));
  } else if (harmony === 'triade') {
    colors = [0, 120, 240, 60, 180].map((offset) => hslToRgb({ ...hsl, h: hsl.h + offset }));
  } else if (harmony === 'claire') {
    colors = [-30, -15, 0, 15, 30].map((offset) => hslToRgb({ ...hsl, l: clamp(hsl.l + offset, 8, 92) }));
  } else {
    colors = [0, 1, 2, 3, 4].map(() => hslToRgb({ h: Math.random() * 360, s: 55 + Math.random() * 35, l: 35 + Math.random() * 35 }));
  }
  return colors.map((rgb) => rgbToHex(rgb));
}

const palettesCouleurs = {
  id: 'palettes-couleurs',
  title: 'Générateur de palettes',
  category: 'Images & graphisme',
  icon: 'Palette',
  accent: 'yellow',
  description: 'Trouvez cinq couleurs qui vont bien ensemble pour un projet ou une affiche.',
  keywords: ['palette', 'couleurs', 'harmonie', 'complémentaire', 'analogique', 'triade', 'design', 'hex'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="palette-base">Couleur de départ</label><input class="input color-input" id="palette-base" type="color" value="#2857f5" /></div>
          <div class="field">
            <label for="palette-harmony">Type d’harmonie</label>
            <div class="select-wrap"><select class="select" id="palette-harmony"><option value="complementaire">Complémentaire</option><option value="analogique">Analogique</option><option value="triade">Triade</option><option value="claire">Clair / foncé</option><option value="libre">Libre</option></select>${icon('ChevronDown')}</div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="palette-generate">${icon('RefreshCw')}<span>Nouvelle palette</span></button>
          <div class="note">${icon('Info')}<p>Cliquez sur une couleur pour copier son code hexadécimal. Les harmonies sont calculées localement.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Votre palette</span><span class="result-badge" id="palette-count">5 couleurs</span></div>
          <div class="palette-grid" id="palette-grid"></div>
          <p class="hint" id="palette-status">Cliquez sur une couleur pour la copier.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const base = $('palette-base');
    const harmony = $('palette-harmony');
    const grid = $('palette-grid');
    const status = $('palette-status');
    let colors = [];

    function refresh() {
      colors = paletteFrom(base.value, harmony.value);
      grid.innerHTML = colors.map((hex, index) => `
        <button type="button" class="palette-swatch" data-copy-color="${hex}" style="--swatch:${hex}" aria-label="Copier ${hex}">
          <span class="palette-swatch__color"></span>
          <strong>${hex}</strong>
          <small>${['Base', 'Accent', 'Clair', 'Foncé', 'Neutre'][index] || 'Couleur'}</small>
        </button>`).join('');
      grid.querySelectorAll('[data-copy-color]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await copyText(btn.dataset.copyColor);
          status.textContent = `${btn.dataset.copyColor} copié.`;
        });
      });
    }

    base.addEventListener('input', refresh);
    harmony.addEventListener('change', refresh);
    $('palette-generate').addEventListener('click', () => {
      base.value = rgbToHex(hslToRgb({ h: Math.random() * 360, s: 65, l: 48 }));
      refresh();
    });
    refresh();
  },
};

/* ==========================================================================
   9. Sélecteur de couleurs
   ========================================================================== */

const selecteurCouleurs = {
  id: 'selecteur-couleurs',
  title: 'Sélecteur de couleurs',
  category: 'Images & graphisme',
  icon: 'Pipette',
  accent: 'blue',
  description: 'Choisissez une couleur et récupérez ses codes HEX, RGB, HSL et CMJN.',
  keywords: ['couleur', 'sélecteur', 'color picker', 'hex', 'rgb', 'hsl', 'cmyk', 'code couleur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="picker-color">Couleur</label><input class="input color-input color-input--large" id="picker-color" type="color" value="#2857f5" /></div>
          <div class="note">${icon('Info')}<p>Utilisez la roue de votre navigateur ou saisissez une valeur précise. Chaque code se copie séparément.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Votre couleur</span><span class="result-badge" id="picker-badge">HEX</span></div>
          <div class="color-hero" id="picker-hero"></div>
          <div class="color-values" id="picker-values"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('picker-color');
    const hero = $('picker-hero');
    const values = $('picker-values');
    const badge = $('picker-badge');

    function refresh() {
      const rgb = hexToRgb(input.value) || { r: 40, g: 87, b: 245 };
      const formats = colorFormats(rgb);
      hero.style.background = formats.hex;
      badge.textContent = formats.hex.toUpperCase();
      values.innerHTML = Object.entries(formats).map(([key, value]) => `
        <div class="color-value-row">
          <span>${key.toUpperCase()}</span>
          <code>${escapeHtml(value)}</code>
          <button type="button" class="tracker-mini" data-copy-value="${escapeHtml(value)}" aria-label="Copier ${escapeHtml(value)}" title="Copier">${icon('Copy')}</button>
        </div>`).join('');
      values.querySelectorAll('[data-copy-value]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await copyText(btn.dataset.copyValue);
          showToast('Code couleur copié');
        });
      });
    }
    input.addEventListener('input', refresh);
    refresh();
  },
};

/* ==========================================================================
   10. Convertisseur de couleurs
   ========================================================================== */

const convertisseurCouleurs = {
  id: 'convertisseur-couleurs',
  title: 'Convertisseur de couleurs',
  category: 'Images & graphisme',
  icon: 'SwatchBook',
  accent: 'red',
  description: 'Passez d’un code HEX à RGB ou HSL, et inversement, sans erreur.',
  keywords: ['hex', 'rgb', 'hsl', 'cmyk', 'convertir', 'couleur', 'code'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="color-input">Code couleur</label>
            <input class="input" id="color-input" type="text" value="#2857f5" placeholder="#2857f5, rgb(40, 87, 245) ou hsl(226, 91%, 56%)" autocomplete="off" spellcheck="false" />
            <p class="hint">Formats acceptés : HEX, rgb(), rgba(), hsl() et hsla().</p>
          </div>
          <div class="note">${icon('Info')}<p>La conversion est instantanée et ne quitte pas votre navigateur.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Équivalents</span><span class="result-badge" id="color-badge" hidden></span></div>
          <div class="color-hero" id="color-hero"></div>
          <div class="color-values" id="color-values"></div>
          <p class="hint is-error" id="color-error" hidden></p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('color-input');
    const hero = $('color-hero');
    const values = $('color-values');
    const badge = $('color-badge');
    const error = $('color-error');

    function refresh() {
      const rgb = parseColor(input.value);
      if (!rgb) {
        hero.style.background = 'repeating-linear-gradient(45deg, #f4f1e9, #f4f1e9 8px, #fff 8px, #fff 16px)';
        values.innerHTML = '';
        badge.hidden = true;
        error.hidden = false;
        error.textContent = 'Couleur non reconnue. Essayez #2857f5, rgb(40, 87, 245) ou hsl(226, 91%, 56%).';
        return;
      }
      error.hidden = true;
      const formats = colorFormats(rgb);
      hero.style.background = formats.hex;
      badge.hidden = false;
      badge.textContent = formats.hex.toUpperCase();
      values.innerHTML = Object.entries(formats).map(([key, value]) => `
        <div class="color-value-row">
          <span>${key.toUpperCase()}</span>
          <code>${escapeHtml(value)}</code>
          <button type="button" class="tracker-mini" data-copy-value="${escapeHtml(value)}" aria-label="Copier ${escapeHtml(value)}" title="Copier">${icon('Copy')}</button>
        </div>`).join('');
      values.querySelectorAll('[data-copy-value]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await copyText(btn.dataset.copyValue);
          showToast('Code couleur copié');
        });
      });
    }
    input.addEventListener('input', refresh);
    refresh();
  },
};

/* ==========================================================================
   11. Pipette à couleur
   ========================================================================== */

const pipetteCouleur = imageStudioTool({
  id: 'pipette-couleur',
  title: 'Pipette à couleur',
  icon: 'Pipette',
  accent: 'yellow',
  description: 'Prélevez la couleur exacte d’un pixel sur une image.',
  keywords: ['pipette', 'couleur', 'pixel', 'prélever', 'prelever', 'eyedropper', 'image'],
  controls: `
    <div class="field">
      <span class="field-label">Pipette système</span>
      <button type="button" class="btn btn--ghost btn--sm" data-eyedropper hidden>${icon('Pipette')} Choisir une couleur à l’écran</button>
      <p class="hint">Disponible dans certains navigateurs récents. Sinon, cliquez sur l’image.</p>
    </div>`,
  actionsHTML: `<button type="button" class="btn btn--ghost btn--sm" data-copy-picked disabled>${icon('Copy')}<span>Copier la couleur</span></button>`,
  emptyText: 'Choisissez une image, puis cliquez sur un pixel pour lire sa couleur.',
  draw({ images, canvas, state }) {
    if (!images.length) return null;
    const source = images[0];
    const scale = Math.min(1, 1800 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, canvas.width, canvas.height);
    if (state.pickedColor) {
      const x = state.pickPoint?.x ?? canvas.width / 2;
      const y = state.pickPoint?.y ?? canvas.height / 2;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.stroke();
    }
    const formats = state.pickedColor ? colorFormats(state.pickedColor) : null;
    return {
      stats: formats
        ? [['Couleur', formats.hex], ['RGB', formats.rgb], ['HSL', formats.hsl]]
        : [['Couleur', 'Cliquez sur l’image'], ['Dimensions', `${canvas.width} × ${canvas.height}`]],
      downloadName: 'boussole-pipette.png',
      status: formats ? 'La couleur est prête à être copiée.' : 'Cliquez sur un pixel de l’aperçu.',
    };
  },
  bind({ root, state, update, canvas }) {
    const copyBtn = q(root, '[data-copy-picked]');
    const eyeBtn = q(root, '[data-eyedropper]');
    const setPicked = (rgb, point = null) => {
      state.pickedColor = rgb;
      state.pickPoint = point;
      if (copyBtn) copyBtn.disabled = false;
      update();
    };
    canvas.addEventListener('click', (event) => {
      const source = state.images[0];
      if (!source) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * source.width);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * source.height);
      const temp = makeCanvas(1, 1);
      const ctx = temp.getContext('2d');
      ctx.drawImage(source.img, -x, -y);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      setPicked({ r, g, b }, { x: (x / source.width) * canvas.width, y: (y / source.height) * canvas.height });
    });
    copyBtn?.addEventListener('click', async () => {
      if (!state.pickedColor) return;
      await copyText(colorFormats(state.pickedColor).hex);
      showToast('Couleur copiée');
    });
    if ('EyeDropper' in window) {
      eyeBtn.hidden = false;
      eyeBtn.addEventListener('click', async () => {
        try {
          const result = await new window.EyeDropper().open();
          const rgb = hexToRgb(result.sRGBHex);
          if (rgb) setPicked(rgb);
        } catch {
          /* L’utilisateur a annulé. */
        }
      });
    }
  },
});

/* ==========================================================================
   12. Créateur de dégradés
   ========================================================================== */

const createurDegrades = {
  id: 'createur-degrades',
  title: 'Créateur de dégradés',
  category: 'Images & graphisme',
  icon: 'PaintBucket',
  accent: 'red',
  description: 'Composez un dégradé CSS, copiez le code et téléchargez l’aperçu.',
  keywords: ['dégradé', 'degrade', 'gradient', 'css', 'couleur', 'fond', 'design'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field"><label for="gradient-a">Couleur 1</label><input class="input color-input" id="gradient-a" type="color" value="#ef442f" /></div>
            <div class="field"><label for="gradient-b">Couleur 2</label><input class="input color-input" id="gradient-b" type="color" value="#ffd02e" /></div>
          </div>
          <label class="check"><input type="checkbox" id="gradient-third" /><span class="check__box">${icon('Check')}</span><span>Ajouter une troisième couleur</span></label>
          <div class="field" id="gradient-third-field" hidden><label for="gradient-c">Couleur 3</label><input class="input color-input" id="gradient-c" type="color" value="#2857f5" /></div>
          <div class="field">
            <label for="gradient-type">Type</label>
            <div class="select-wrap"><select class="select" id="gradient-type"><option value="linear">Linéaire</option><option value="radial">Radial</option></select>${icon('ChevronDown')}</div>
          </div>
          ${rangeHTML('gradient-angle', 'Angle', { min: 0, max: 360, value: 135, step: 5, unit: '°' })}
          <div class="note">${icon('Info')}<p>Le code CSS est prêt à coller dans votre feuille de style. Le PNG est un aperçu de 1200 × 800 px.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu</span><span class="result-badge" id="gradient-badge">CSS</span></div>
          <div class="gradient-preview" id="gradient-preview"></div>
          <pre class="text-output gradient-code" id="gradient-code"></pre>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="gradient-copy">${icon('Copy')}<span>Copier le CSS</span></button>
            <button type="button" class="btn btn--ink btn--sm" id="gradient-download">${icon('Download')}<span>PNG</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const a = $('gradient-a');
    const b = $('gradient-b');
    const c = $('gradient-c');
    const third = $('gradient-third');
    const type = $('gradient-type');
    const angle = $('gradient-angle');
    const preview = $('gradient-preview');
    const code = $('gradient-code');
    let css = '';

    function refresh() {
      $('gradient-third-field').hidden = !third.checked;
      const colors = [a.value, b.value, ...(third.checked ? [c.value] : [])];
      css = type.value === 'radial'
        ? `radial-gradient(circle at center, ${colors.join(', ')})`
        : `linear-gradient(${angle.value}deg, ${colors.join(', ')})`;
      preview.style.background = css;
      code.textContent = `background: ${css};`;
      const output = root.querySelector('[data-range-output="gradient-angle"]');
      if (output) output.textContent = `${angle.value}°`;
    }

    [a, b, c, third, type, angle].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    $('gradient-copy').addEventListener('click', async () => {
      await copyText(`background: ${css};`);
      showToast('CSS copié');
    });
    $('gradient-download').addEventListener('click', async () => {
      const canvas = makeCanvas(1200, 800);
      const ctx = canvas.getContext('2d');
      const colors = [a.value, b.value, ...(third.checked ? [c.value] : [])];
      let gradient;
      if (type.value === 'radial') {
        gradient = ctx.createRadialGradient(600, 400, 0, 600, 400, 700);
      } else {
        const rad = ((Number(angle.value) - 90) * Math.PI) / 180;
        const x = Math.cos(rad) * 600;
        const y = Math.sin(rad) * 400;
        gradient = ctx.createLinearGradient(600 - x, 400 - y, 600 + x, 400 + y);
      }
      colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1200, 800);
      try {
        await downloadCanvas(canvas, 'boussole-degrade.png');
      } catch (error) {
        showToast(error.message || 'Téléchargement impossible.');
      }
    });
    refresh();
  },
};

/* ==========================================================================
   13. Miniatures
   ========================================================================== */

const createurMiniatures = imageStudioTool({
  id: 'createur-miniatures',
  title: 'Créateur de miniatures',
  icon: 'Frame',
  accent: 'red',
  description: 'Fabriquez une miniature 1280 × 720 pour YouTube, un blog ou les réseaux.',
  keywords: ['miniature', 'youtube', 'thumbnail', 'couverture', 'visuel', 'image', 'titre'],
  allowEmpty: true,
  controls: `
    <div class="field"><label for="thumb-title">Titre</label><input class="input" id="thumb-title" data-control type="text" value="Les petits outils qui changent la journée" maxlength="90" /></div>
    <div class="field"><label for="thumb-subtitle">Sous-titre</label><input class="input" id="thumb-subtitle" data-control type="text" value="Boussole · 25 raccourcis utiles" maxlength="100" /></div>
    <div class="field"><label for="thumb-badge">Badge</label><input class="input" id="thumb-badge" data-control type="text" value="NOUVEAU" maxlength="18" /></div>
    <div class="field-row">
      <div class="field"><label for="thumb-bg">Fond</label><input class="input color-input" id="thumb-bg" data-control type="color" value="#111111" /></div>
      <div class="field"><label for="thumb-accent">Accent</label><input class="input color-input" id="thumb-accent" data-control type="color" value="#ffd02e" /></div>
      <div class="field"><label for="thumb-text">Texte</label><input class="input color-input" id="thumb-text" data-control type="color" value="#ffffff" /></div>
    </div>
    ${rangeHTML('thumb-overlay', 'Voile sur la photo', { min: 0, max: 85, value: 45, step: 5 })}`,
  note: 'Sans image, un fond graphique est créé automatiquement. Avec une image, elle est recadrée pour remplir le format 16:9.',
  emptyText: 'Ajoutez une image ou laissez le fond graphique pour créer la miniature.',
  resultLabel: 'Miniature 1280 × 720',
  draw({ images, root, canvas }) {
    const width = 1280;
    const height = 720;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const bg = q(root, '#thumb-bg').value;
    const accent = q(root, '#thumb-accent').value;
    const textColor = q(root, '#thumb-text').value;
    if (images.length) {
      drawCover(ctx, images[0].img, 0, 0, width, height);
      const overlay = clamp(Number(q(root, '#thumb-overlay').value) || 0, 0, 85) / 100;
      ctx.fillStyle = `rgba(17, 17, 17, ${overlay})`;
      ctx.fillRect(0, 0, width, height);
    } else {
      const gradient = ctx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, bg);
      gradient.addColorStop(1, accent);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(1080, 120, 280, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(170, 640, 220, 0, Math.PI * 2);
      ctx.fill();
    }
    const badge = q(root, '#thumb-badge').value.trim();
    if (badge) {
      ctx.font = '800 26px sans-serif';
      const badgeWidth = ctx.measureText(badge.toUpperCase()).width + 36;
      ctx.fillStyle = accent;
      roundRectPath(ctx, 70, 70, badgeWidth, 52, 26);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillText(badge.toUpperCase(), 88, 105);
    }
    ctx.fillStyle = textColor;
    ctx.font = '900 76px sans-serif';
    ctx.textBaseline = 'top';
    drawMultiline(ctx, q(root, '#thumb-title').value, 70, 270, 1120, 84, { maxLines: 3 });
    ctx.font = '600 30px sans-serif';
    ctx.globalAlpha = 0.9;
    drawMultiline(ctx, q(root, '#thumb-subtitle').value, 70, 570, 1120, 38, { maxLines: 2 });
    ctx.globalAlpha = 1;
    return {
      stats: [['Format', '1280 × 720 px'], ['Ratio', '16:9'], ['Source', images.length ? 'photo + texte' : 'fond graphique']],
      downloadName: 'boussole-miniature-1280x720.png',
      status: 'Prête pour YouTube ou une carte de blog.',
    };
  },
});

/* ==========================================================================
   14. Mèmes
   ========================================================================== */

const createurMemes = imageStudioTool({
  id: 'createur-memes',
  title: 'Créateur de mèmes',
  icon: 'Laugh',
  accent: 'yellow',
  description: 'Ajoutez un texte haut et bas à une image, avec le look des mèmes.',
  keywords: ['mème', 'meme', 'image', 'texte', 'humour', 'créer', 'creer'],
  controls: `
    <div class="field"><label for="meme-top">Texte du haut</label><input class="input" id="meme-top" data-control type="text" value="QUAND TOUT EST CALCULÉ" maxlength="80" /></div>
    <div class="field"><label for="meme-bottom">Texte du bas</label><input class="input" id="meme-bottom" data-control type="text" value="EN UN SEUL CLIC" maxlength="80" /></div>
    <div class="field-row">
      <div class="field"><label for="meme-color">Couleur du texte</label><input class="input color-input" id="meme-color" data-control type="color" value="#ffffff" /></div>
      <div class="field"><label for="meme-outline">Contour</label><input class="input color-input" id="meme-outline" data-control type="color" value="#111111" /></div>
    </div>
    ${rangeHTML('meme-size', 'Taille du texte', { min: 24, max: 110, value: 58, step: 2, unit: 'px' })}`,
  note: 'Le texte est dessiné en majuscules avec un contour, comme sur les mèmes classiques.',
  emptyText: 'Choisissez une image, puis écrivez votre légende.',
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, canvas.width, canvas.height);
    const size = clamp(Number(q(root, '#meme-size').value) || 58, 24, 110);
    ctx.font = `900 ${size}px Impact, 'Arial Black', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = Math.max(3, size / 12);
    ctx.strokeStyle = q(root, '#meme-outline').value;
    ctx.fillStyle = q(root, '#meme-color').value;
    const drawMemeText = (text, y, fromBottom = false) => {
      if (!text.trim()) return;
      const lines = wrapLines(ctx, text.toUpperCase(), canvas.width - 40).slice(0, 3);
      const lineHeight = size * 1.05;
      const startY = fromBottom ? y - lines.length * lineHeight : y;
      lines.forEach((line, index) => {
        const yy = startY + index * lineHeight;
        ctx.strokeText(line, canvas.width / 2, yy);
        ctx.fillText(line, canvas.width / 2, yy);
      });
    };
    drawMemeText(q(root, '#meme-top').value, 18);
    drawMemeText(q(root, '#meme-bottom').value, canvas.height - 18, true);
    return {
      stats: [['Dimensions', `${canvas.width} × ${canvas.height}`], ['Texte', 'haut + bas']],
      downloadName: 'boussole-meme.png',
      status: 'Téléchargez l’image pour la partager.',
    };
  },
});

/* ==========================================================================
   15. Collages
   ========================================================================== */

const createurCollages = imageStudioTool({
  id: 'createur-collages',
  title: 'Créateur de collages',
  icon: 'LayoutGrid',
  accent: 'blue',
  description: 'Rassemblez 2 à 4 photos dans une grille propre, sans logiciel.',
  keywords: ['collage', 'photos', 'grille', 'assembler', 'images', 'montage'],
  multiple: true,
  maxFiles: 4,
  controls: `
    <div class="field"><label for="collage-layout">Disposition</label><div class="select-wrap"><select class="select" id="collage-layout" data-control><option value="2x2">Grille 2 × 2</option><option value="2x1">Deux colonnes</option><option value="1x2">Deux lignes</option></select>${icon('ChevronDown')}</div></div>
    <div class="field"><label for="collage-gap">Espace entre les photos</label><div class="control"><input class="input" id="collage-gap" data-control type="number" min="0" max="40" step="2" value="12" /><span class="control__suffix">px</span></div></div>`,
  note: 'Choisissez 2 à 4 images. Elles sont recadrées au centre pour remplir les cases sans déformation.',
  emptyText: 'Choisissez 2 à 4 images pour composer un collage.',
  draw({ images, root, canvas }) {
    if (images.length < 2) return null;
    const layout = q(root, '#collage-layout').value;
    const gap = clamp(Number(q(root, '#collage-gap').value) || 0, 0, 40);
    const cols = layout === '2x1' ? 2 : layout === '1x2' ? 1 : 2;
    const rows = layout === '1x2' ? Math.min(4, images.length) : Math.min(2, Math.ceil(images.length / cols));
    const width = 1200;
    const height = 1200;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const cellW = (width - gap * (cols + 1)) / cols;
    const cellH = (height - gap * (rows + 1)) / rows;
    images.slice(0, 4).forEach((image, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      if (row >= rows) return;
      const x = gap + col * (cellW + gap);
      const y = gap + row * (cellH + gap);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cellW, cellH);
      ctx.clip();
      drawCover(ctx, image.img, x, y, cellW, cellH);
      ctx.restore();
    });
    return {
      stats: [['Photos', String(images.length)], ['Disposition', layout.replace('x', ' × ')], ['Dimensions', `${width} × ${height}`]],
      downloadName: 'boussole-collage.png',
      status: 'Les photos sont recadrées pour remplir la grille.',
    };
  },
});

/* ==========================================================================
   16. Texte sur image
   ========================================================================== */

const ajoutTexteImage = imageStudioTool({
  id: 'ajout-texte-image',
  title: 'Ajouter du texte sur une image',
  icon: 'Type',
  accent: 'yellow',
  description: 'Écrivez un titre ou une légende directement sur une photo.',
  keywords: ['texte', 'image', 'légende', 'legende', 'titre', 'photo', 'annoter'],
  controls: `
    <div class="field"><label for="text-image-content">Texte</label><textarea class="textarea" id="text-image-content" data-control rows="3" maxlength="240">Votre message ici</textarea></div>
    <div class="field-row">
      <div class="field"><label for="text-image-x">Position X</label><div class="control"><input class="input" id="text-image-x" data-control type="number" min="0" max="100" value="50" /><span class="control__suffix">%</span></div></div>
      <div class="field"><label for="text-image-y">Position Y</label><div class="control"><input class="input" id="text-image-y" data-control type="number" min="0" max="100" value="80" /><span class="control__suffix">%</span></div></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="text-image-size">Taille</label><div class="control"><input class="input" id="text-image-size" data-control type="number" min="12" max="180" value="48" /><span class="control__suffix">px</span></div></div>
      <div class="field"><label for="text-image-color">Couleur</label><input class="input color-input" id="text-image-color" data-control type="color" value="#ffffff" /></div>
    </div>
    <div class="field"><label for="text-image-align">Alignement</label><div class="select-wrap"><select class="select" id="text-image-align" data-control><option value="center">Centré</option><option value="left">À gauche</option><option value="right">À droite</option></select>${icon('ChevronDown')}</div></div>
    <label class="check"><input type="checkbox" id="text-image-shadow" data-control checked /><span class="check__box">${icon('Check')}</span><span>Ajouter une ombre pour la lisibilité</span></label>`,
  note: 'Le texte est placé en pourcentage de l’image : il reste bien positionné quelle que soit sa taille.',
  emptyText: 'Choisissez une image, puis ajoutez votre texte.',
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const scale = Math.min(1, 2000 / Math.max(source.width, source.height));
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, canvas.width, canvas.height);
    const text = q(root, '#text-image-content').value.trim();
    if (text) {
      const size = clamp(Number(q(root, '#text-image-size').value) || 48, 12, 180);
      const x = (clamp(Number(q(root, '#text-image-x').value) || 50, 0, 100) / 100) * canvas.width;
      const y = (clamp(Number(q(root, '#text-image-y').value) || 80, 0, 100) / 100) * canvas.height;
      const align = q(root, '#text-image-align').value;
      ctx.font = `800 ${size}px sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = q(root, '#text-image-color').value;
      if (q(root, '#text-image-shadow').checked) {
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = Math.max(3, size / 8);
        ctx.shadowOffsetY = Math.max(1, size / 20);
      }
      const lines = wrapLines(ctx, text, canvas.width * 0.9).slice(0, 5);
      const lineHeight = size * 1.2;
      const startY = y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, index) => ctx.fillText(line, x, startY + index * lineHeight));
    }
    return {
      stats: [['Dimensions', `${canvas.width} × ${canvas.height}`], ['Texte', text ? `${text.length} caractères` : 'aucun']],
      downloadName: 'boussole-image-texte.png',
      status: 'Le texte est inclus dans l’image téléchargée.',
    };
  },
});

/* ==========================================================================
   17. Filigrane
   ========================================================================== */

const ajoutFiligrane = imageStudioTool({
  id: 'ajout-filigrane',
  title: 'Ajouter un filigrane',
  icon: 'Stamp',
  accent: 'ink',
  description: 'Protégez une image avec un texte répété ou discret.',
  keywords: ['filigrane', 'watermark', 'protéger', 'proteger', 'image', 'texte', 'copyright'],
  controls: `
    <div class="field"><label for="watermark-text">Texte du filigrane</label><input class="input" id="watermark-text" data-control type="text" value="© Boussole" maxlength="60" /></div>
    <div class="field"><label for="watermark-position">Placement</label><div class="select-wrap"><select class="select" id="watermark-position" data-control><option value="repeat">Répété en diagonale</option><option value="corner">Coin inférieur droit</option><option value="center">Centre</option></select>${icon('ChevronDown')}</div></div>
    <div class="field-row">
      <div class="field"><label for="watermark-size">Taille</label><div class="control"><input class="input" id="watermark-size" data-control type="number" min="10" max="120" value="34" /><span class="control__suffix">px</span></div></div>
      <div class="field"><label for="watermark-color">Couleur</label><input class="input color-input" id="watermark-color" data-control type="color" value="#ffffff" /></div>
    </div>
    ${rangeHTML('watermark-opacity', 'Opacité', { min: 5, max: 80, value: 28, step: 1 })}`,
  note: 'Le filigrane est dessiné dans l’image. Gardez une copie de l’original si vous devez le retirer plus tard.',
  emptyText: 'Choisissez une image, puis réglez votre filigrane.',
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const source = images[0];
    const scale = Math.min(1, 2000 / Math.max(source.width, source.height));
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, canvas.width, canvas.height);
    const text = q(root, '#watermark-text').value.trim();
    if (text) {
      const size = clamp(Number(q(root, '#watermark-size').value) || 34, 10, 120);
      const opacity = clamp(Number(q(root, '#watermark-opacity').value) || 28, 5, 80) / 100;
      const color = q(root, '#watermark-color').value;
      const position = q(root, '#watermark-position').value;
      ctx.font = `700 ${size}px sans-serif`;
      ctx.fillStyle = color;
      ctx.globalAlpha = opacity;
      if (position === 'repeat') {
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-Math.PI / 6);
        const stepX = Math.max(220, ctx.measureText(text).width + 90);
        const stepY = Math.max(100, size * 3.2);
        for (let y = -canvas.height; y < canvas.height; y += stepY) {
          for (let x = -canvas.width; x < canvas.width; x += stepX) {
            ctx.fillText(text, x, y);
          }
        }
        ctx.restore();
      } else if (position === 'center') {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, canvas.width / 2, canvas.height / 2);
      } else {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(text, canvas.width - 24, canvas.height - 24);
      }
      ctx.globalAlpha = 1;
    }
    return {
      stats: [['Dimensions', `${canvas.width} × ${canvas.height}`], ['Placement', q(root, '#watermark-position').value === 'repeat' ? 'répété' : q(root, '#watermark-position').value === 'center' ? 'centre' : 'coin']],
      downloadName: 'boussole-image-filigrane.png',
      status: 'Le filigrane est intégré au fichier téléchargé.',
    };
  },
});

/* ==========================================================================
   18. Favicon
   ========================================================================== */

const createurFavicon = {
  id: 'createur-favicon',
  title: 'Créateur de favicon',
  category: 'Images & graphisme',
  icon: 'Globe',
  accent: 'blue',
  description: 'Transformez un logo en favicon pour un site, avec toutes les tailles utiles.',
  keywords: ['favicon', 'icône', 'icone', 'site', 'web', 'logo', 'png', 'ico'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${fileDropHTML('favicon-img', { label: 'Choisir un logo ou une image carrée', hint: 'PNG, JPG, WebP ou SVG · 25 Mo maximum' })}
          <div class="note">${icon('Info')}<p>L’image est recadrée au centre en carré. Le pack contient les tailles 16, 32, 48, 64, 180, 192 et 512 px, plus un favicon.ico 32 px.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu du favicon</span><span class="result-badge" id="favicon-badge" hidden>512 px</span></div>
          <div class="img-placeholder" id="favicon-empty"><span class="img-placeholder__icon">${icon('Globe')}</span><strong>Rien à afficher pour l’instant</strong><p>Choisissez une image pour générer les favicons.</p></div>
          <div id="favicon-panel" hidden>
            <div class="preview-box favicon-preview"><canvas id="favicon-canvas"></canvas></div>
            <div class="favicon-sizes" id="favicon-sizes"></div>
            <div class="inline-actions">
              <button type="button" class="btn btn--ink btn--sm" id="favicon-zip">${icon('Download')}<span>Pack ZIP</span></button>
            </div>
            <p class="hint" id="favicon-status"></p>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('favicon-img-file');
    const empty = $('favicon-empty');
    const panel = $('favicon-panel');
    const canvas = $('favicon-canvas');
    const sizesEl = $('favicon-sizes');
    const status = $('favicon-status');
    const badge = $('favicon-badge');
    const zipBtn = $('favicon-zip');
    let source = null;
    const sizes = [16, 32, 48, 64, 180, 192, 512];

    function squareCanvas(size) {
      const out = makeCanvas(size, size);
      const ctx = out.getContext('2d');
      const side = Math.min(source.width, source.height);
      const sx = (source.width - side) / 2;
      const sy = (source.height - side) / 2;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source.img, sx, sy, side, side, 0, 0, size, size);
      return out;
    }

    function renderSizes() {
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      const side = Math.min(source.width, source.height);
      ctx.drawImage(source.img, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, 512, 512);
      sizesEl.innerHTML = sizes.map((size) => `<button type="button" class="favicon-size" data-size="${size}"><span>${size} px</span><small>PNG</small></button>`).join('');
      sizesEl.querySelectorAll('[data-size]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const size = Number(btn.dataset.size);
          const out = squareCanvas(size);
          try {
            await downloadCanvas(out, `favicon-${size}x${size}.png`);
          } catch (error) {
            showToast(error.message || 'Téléchargement impossible.');
          }
        });
      });
      empty.hidden = true;
      panel.hidden = false;
      badge.hidden = false;
      badge.textContent = '512 px';
      status.textContent = 'Cliquez sur une taille pour télécharger un PNG, ou prenez le pack complet.';
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const [loaded] = await readImageFiles([file]);
        if (source?.url) URL.revokeObjectURL(source.url);
        source = loaded;
        renderSizes();
      } catch (error) {
        showToast(error.message || 'Image illisible.');
      }
    });

    zipBtn.addEventListener('click', async () => {
      if (!source) return;
      try {
        const { zipSync } = await import('fflate/browser');
        const entries = {};
        for (const size of sizes) {
          const blob = await canvasToBlob(squareCanvas(size), 'image/png');
          entries[`favicon-${size}x${size}.png`] = new Uint8Array(await blob.arrayBuffer());
        }
        const icoPng = new Uint8Array(await (await canvasToBlob(squareCanvas(32), 'image/png')).arrayBuffer());
        const ico = new Uint8Array(6 + 16 + icoPng.length);
        const view = new DataView(ico.buffer);
        view.setUint16(0, 0, true);
        view.setUint16(2, 1, true);
        view.setUint16(4, 1, true);
        ico[6] = 32;
        ico[7] = 32;
        ico[8] = 0;
        ico[9] = 0;
        view.setUint16(10, 1, true);
        view.setUint16(12, 32, true);
        view.setUint32(14, icoPng.length, true);
        view.setUint32(18, 22, true);
        ico.set(icoPng, 22);
        entries['favicon.ico'] = ico;
        const zip = zipSync(entries, { level: 6 });
        downloadBlob('boussole-favicons.zip', new Blob([zip], { type: 'application/zip' }));
        showToast('Pack de favicons téléchargé');
      } catch (error) {
        console.error(error);
        showToast('Impossible de créer le pack ZIP.');
      }
    });
    return () => {
      if (source?.url) URL.revokeObjectURL(source.url);
    };
  },
};

/* ==========================================================================
   19. Fonds d’écran
   ========================================================================== */

const PALETTES_FOND = {
  boussole: ['#111111', '#ef442f', '#ffd02e', '#2857f5'],
  ocean: ['#071a33', '#0b4f6c', '#01baef', '#b8f2e6'],
  sunset: ['#2b1055', '#ef442f', '#ffd02e', '#ff8c42'],
  foret: ['#0b2b26', '#235347', '#8eb69b', '#daf1de'],
  monochrome: ['#111111', '#3a3a3a', '#8a8a8a', '#f4f1e9'],
};

const fondsEcran = imageStudioTool({
  id: 'fonds-ecran',
  title: 'Générateur de fonds d’écran',
  icon: 'Wallpaper',
  accent: 'blue',
  description: 'Créez un fond abstrait en 1920 × 1080, prêt pour votre écran.',
  keywords: ['fond', 'écran', 'ecran', 'wallpaper', 'abstrait', 'générateur', '1920', 'bureau'],
  upload: false,
  allowEmpty: true,
  controls: `
    <div class="field"><label for="wallpaper-palette">Palette</label><div class="select-wrap"><select class="select" id="wallpaper-palette" data-control><option value="boussole">Boussole</option><option value="ocean">Océan</option><option value="sunset">Coucher de soleil</option><option value="foret">Forêt</option><option value="monochrome">Monochrome</option></select>${icon('ChevronDown')}</div></div>
    <div class="field"><label for="wallpaper-pattern">Motif</label><div class="select-wrap"><select class="select" id="wallpaper-pattern" data-control><option value="cercles">Cercles</option><option value="vagues">Vagues</option><option value="grille">Grille</option><option value="formes">Formes libres</option></select>${icon('ChevronDown')}</div></div>
    <button type="button" class="btn btn--ink btn--block" data-regenerate>${icon('RefreshCw')}<span>Regénérer le fond</span></button>`,
  note: 'Chaque clic sur « Regénérer » crée une composition différente. Le fichier final est un PNG de 1920 × 1080 px.',
  emptyText: 'Le fond apparaîtra ici.',
  resultLabel: 'Fond d’écran 1920 × 1080',
  draw({ root, canvas, state }) {
    const width = 1920;
    const height = 1080;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const palette = PALETTES_FOND[q(root, '#wallpaper-palette').value] || PALETTES_FOND.boussole;
    const pattern = q(root, '#wallpaper-pattern').value;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(0.55, palette[1]);
    gradient.addColorStop(1, palette[2]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    const seed = state.seed || 1;
    let random = seed;
    const rnd = () => {
      random = (random * 1664525 + 1013904223) % 4294967296;
      return random / 4294967296;
    };
    ctx.globalAlpha = 0.34;
    if (pattern === 'cercles') {
      for (let i = 0; i < 18; i += 1) {
        ctx.fillStyle = palette[i % palette.length];
        ctx.beginPath();
        ctx.arc(rnd() * width, rnd() * height, 40 + rnd() * 280, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (pattern === 'vagues') {
      for (let i = 0; i < 9; i += 1) {
        ctx.strokeStyle = palette[(i + 1) % palette.length];
        ctx.lineWidth = 18 + rnd() * 42;
        ctx.beginPath();
        for (let x = -100; x <= width + 100; x += 40) {
          const y = height * 0.25 + i * 85 + Math.sin(x / 220 + i) * 55;
          if (x === -100) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (pattern === 'grille') {
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = palette[3];
      ctx.lineWidth = 3;
      for (let x = 0; x < width; x += 80) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
      }
      for (let y = 0; y < height; y += 80) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
      }
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = palette[2];
      ctx.beginPath();
      ctx.arc(width * 0.72, height * 0.38, 260, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 0; i < 12; i += 1) {
        ctx.fillStyle = palette[i % palette.length];
        ctx.save();
        ctx.translate(rnd() * width, rnd() * height);
        ctx.rotate(rnd() * Math.PI);
        ctx.fillRect(-120 - rnd() * 160, -60 - rnd() * 80, 240 + rnd() * 320, 120 + rnd() * 160);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '800 28px sans-serif';
    ctx.fillText('BOUSSOLE · FOND D’ÉCRAN', 70, height - 70);
    return {
      stats: [['Format', '1920 × 1080 px'], ['Palette', q(root, '#wallpaper-palette').selectedOptions[0].textContent], ['Motif', q(root, '#wallpaper-pattern').selectedOptions[0].textContent]],
      downloadName: 'boussole-fond-ecran.png',
      status: 'Un nouveau clic sur Regénérer crée une autre composition.',
    };
  },
  bind({ root, state, update }) {
    q(root, '[data-regenerate]')?.addEventListener('click', () => {
      state.seed = Math.floor(Math.random() * 1e9);
      update();
    });
  },
});

/* ==========================================================================
   20. Cartes de visite
   ========================================================================== */

const createurCartesVisite = imageStudioTool({
  id: 'createur-cartes-visite',
  title: 'Créateur de cartes de visite',
  icon: 'IdCard',
  accent: 'ink',
  description: 'Composez une carte de visite recto prête à imprimer ou à partager.',
  keywords: ['carte', 'visite', 'professionnelle', 'contact', 'entreprise', 'identité', 'identite'],
  upload: false,
  allowEmpty: true,
  controls: `
    <div class="field-row">
      <div class="field"><label for="card-name">Nom</label><input class="input" id="card-name" data-control type="text" value="Camille Martin" maxlength="50" /></div>
      <div class="field"><label for="card-role">Fonction</label><input class="input" id="card-role" data-control type="text" value="Créatrice d’outils utiles" maxlength="60" /></div>
    </div>
    <div class="field"><label for="card-company">Entreprise</label><input class="input" id="card-company" data-control type="text" value="Boussole" maxlength="50" /></div>
    <div class="field-row">
      <div class="field"><label for="card-phone">Téléphone</label><input class="input" id="card-phone" data-control type="text" value="06 12 34 56 78" maxlength="30" /></div>
      <div class="field"><label for="card-email">E-mail</label><input class="input" id="card-email" data-control type="text" value="bonjour@boussole.fr" maxlength="60" /></div>
    </div>
    <div class="field"><label for="card-site">Site web</label><input class="input" id="card-site" data-control type="text" value="boussole.fr" maxlength="60" /></div>
    <div class="field"><label for="card-color">Couleur d’accent</label><input class="input color-input" id="card-color" data-control type="color" value="#2857f5" /></div>`,
  note: 'Format 1050 × 600 px (ratio 85 × 55 mm). Pour l’impression, ajoutez une marge de sécurité chez votre imprimeur.',
  emptyText: 'La carte apparaîtra ici.',
  resultLabel: 'Carte de visite',
  draw({ root, canvas }) {
    const width = 1050;
    const height = 600;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const accent = q(root, '#card-color').value;
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 26, height);
    ctx.fillStyle = '#111111';
    ctx.font = '900 54px Georgia, serif';
    ctx.fillText(q(root, '#card-name').value || 'Votre nom', 80, 150);
    ctx.font = '600 26px sans-serif';
    ctx.fillStyle = '#4a473f';
    ctx.fillText(q(root, '#card-role').value || 'Votre fonction', 80, 195);
    ctx.fillStyle = accent;
    ctx.font = '800 24px sans-serif';
    ctx.fillText((q(root, '#card-company').value || 'Votre entreprise').toUpperCase(), 80, 270);
    ctx.fillStyle = '#111111';
    ctx.font = '500 22px sans-serif';
    const lines = [q(root, '#card-phone').value, q(root, '#card-email').value, q(root, '#card-site').value].filter(Boolean);
    lines.forEach((line, index) => ctx.fillText(line, 80, 360 + index * 38));
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(900, 480, 80, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((q(root, '#card-company').value || 'B').slice(0, 1).toUpperCase(), 900, 480);
    return {
      stats: [['Format', '1050 × 600 px'], ['Ratio', '85 × 55 mm'], ['Fond', 'blanc']],
      downloadName: 'boussole-carte-visite.png',
      status: 'Vérifiez les coordonnées avant de partager la carte.',
    };
  },
});

/* ==========================================================================
   21. Signatures visuelles
   ========================================================================== */

const signaturesVisuelles = imageStudioTool({
  id: 'signatures-visuelles',
  title: 'Générateur de signatures',
  icon: 'Signature',
  accent: 'yellow',
  description: 'Créez une signature texte sur fond transparent pour un document ou un e-mail.',
  keywords: ['signature', 'signer', 'nom', 'transparent', 'png', 'document'],
  upload: false,
  allowEmpty: true,
  controls: `
    <div class="field"><label for="signature-text">Texte de la signature</label><input class="input" id="signature-text" data-control type="text" value="Camille Martin" maxlength="60" /></div>
    <div class="field"><label for="signature-style">Style</label><div class="select-wrap"><select class="select" id="signature-style" data-control><option value="script">Manuscrite</option><option value="italic">Italique</option><option value="serif">Serif élégante</option><option value="sans">Moderne</option></select>${icon('ChevronDown')}</div></div>
    <div class="field-row">
      <div class="field"><label for="signature-size">Taille</label><div class="control"><input class="input" id="signature-size" data-control type="number" min="24" max="180" value="92" /><span class="control__suffix">px</span></div></div>
      <div class="field"><label for="signature-color">Couleur</label><input class="input color-input" id="signature-color" data-control type="color" value="#111111" /></div>
    </div>`,
  note: 'Le fond est transparent : le PNG se pose sur un document sans carré blanc autour.',
  emptyText: 'La signature apparaîtra ici.',
  checkerboard: true,
  resultLabel: 'Signature',
  draw({ root, canvas }) {
    const width = 1000;
    const height = 400;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const style = q(root, '#signature-style').value;
    const size = clamp(Number(q(root, '#signature-size').value) || 92, 24, 180);
    const font = style === 'script'
      ? `${size}px 'Brush Script MT', 'Segoe Script', cursive`
      : style === 'italic'
        ? `italic 700 ${size}px Georgia, serif`
        : style === 'serif'
          ? `700 ${size}px Georgia, serif`
          : `800 ${size}px sans-serif`;
    ctx.font = font;
    ctx.fillStyle = q(root, '#signature-color').value;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(q(root, '#signature-text').value || 'Votre nom', width / 2, height / 2 - 10);
    ctx.strokeStyle = q(root, '#signature-color').value;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(250, height / 2 + 60);
    ctx.bezierCurveTo(400, height / 2 + 30, 600, height / 2 + 95, 750, height / 2 + 55);
    ctx.stroke();
    return {
      stats: [['Dimensions', '1000 × 400 px'], ['Fond', 'transparent'], ['Style', q(root, '#signature-style').selectedOptions[0].textContent]],
      downloadName: 'boussole-signature.png',
      status: 'Le damier indique la transparence du PNG.',
    };
  },
});

/* ==========================================================================
   22. Extraction des couleurs d’une image
   ========================================================================== */

const extractionCouleurs = imageStudioTool({
  id: 'extraction-couleurs',
  title: 'Extraire les couleurs d’une image',
  icon: 'SwatchBook',
  accent: 'red',
  description: 'Repérez les couleurs dominantes d’une photo et copiez leurs codes.',
  keywords: ['extraire', 'couleurs', 'dominantes', 'palette', 'image', 'photo', 'hex'],
  actionsHTML: `<button type="button" class="btn btn--ghost btn--sm" data-copy-palette>${icon('Copy')}<span>Copier la palette</span></button>`,
  emptyText: 'Choisissez une image pour extraire sa palette.',
  draw({ images, canvas, state }) {
    if (!images.length) return null;
    const source = images[0];
    const sample = makeCanvas(220, Math.max(1, Math.round((220 / source.width) * source.height)));
    const sctx = sample.getContext('2d');
    sctx.drawImage(source.img, 0, 0, sample.width, sample.height);
    const data = sctx.getImageData(0, 0, sample.width, sample.height).data;
    const buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 80) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const current = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 };
      current.r += r;
      current.g += g;
      current.b += b;
      current.count += 1;
      buckets.set(key, current);
    }
    const palette = [...buckets.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((entry) => rgbToHex({ r: entry.r / entry.count, g: entry.g / entry.count, b: entry.b / entry.count }));
    state.palette = palette;
    const width = 900;
    const imageHeight = Math.round((width / source.width) * source.height);
    const stripHeight = 110;
    canvas.width = width;
    canvas.height = imageHeight + stripHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.img, 0, 0, width, imageHeight);
    const cell = width / Math.max(1, palette.length);
    palette.forEach((hex, index) => {
      ctx.fillStyle = hex;
      ctx.fillRect(index * cell, imageHeight, cell, stripHeight);
      ctx.fillStyle = index % 2 ? '#ffffff' : '#111111';
      ctx.font = '700 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(hex, index * cell + cell / 2, imageHeight + 64);
    });
    return {
      stats: palette.map((hex, index) => [`Couleur ${index + 1}`, hex]),
      downloadName: 'boussole-palette-image.png',
      status: 'Les couleurs dominantes sont calculées par regroupement de pixels.',
    };
  },
  bind({ root, state }) {
    q(root, '[data-copy-palette]')?.addEventListener('click', async () => {
      if (!state.palette?.length) return;
      await copyText(state.palette.join(', '));
      showToast('Palette copiée');
    });
  },
});

/* ==========================================================================
   23. SVG vers PNG
   ========================================================================== */

const svgVersPng = imageStudioTool({
  id: 'svg-vers-png',
  title: 'Convertir un SVG en PNG',
  icon: 'FileImage',
  accent: 'blue',
  description: 'Transformez un dessin vectoriel SVG en image PNG à la taille voulue.',
  keywords: ['svg', 'png', 'convertir', 'vectoriel', 'image', 'logo'],
  accept: 'image/svg+xml,.svg',
  controls: `
    <div class="field-row">
      <div class="field"><label for="svg-width">Largeur</label><div class="control"><input class="input" id="svg-width" data-control type="number" min="16" max="4000" value="1024" /><span class="control__suffix">px</span></div></div>
      <div class="field"><label for="svg-height">Hauteur</label><div class="control"><input class="input" id="svg-height" data-control type="number" min="16" max="4000" value="1024" /><span class="control__suffix">px</span></div></div>
    </div>`,
  note: 'Les images externes intégrées au SVG peuvent empêcher l’export pour des raisons de sécurité du navigateur. Utilisez de préférence un SVG autonome.',
  emptyText: 'Choisissez un fichier SVG à convertir.',
  checkerboard: true,
  draw({ images, root, canvas }) {
    if (!images.length) return null;
    const width = clamp(Number(q(root, '#svg-width').value) || 1024, 16, 4000);
    const height = clamp(Number(q(root, '#svg-height').value) || 1024, 16, 4000);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    drawContain(ctx, images[0].img, 0, 0, width, height);
    return {
      stats: [['Sortie', `${width} × ${height} px`], ['Source', images[0].file.name], ['Fond', 'transparent']],
      downloadName: `boussole-svg-${width}x${height}.png`,
      status: 'Le PNG conserve la transparence du SVG.',
    };
  },
});

/* ==========================================================================
   24. Optimiseur SVG
   ========================================================================== */

function optimizeSVG(source) {
  let svg = String(source || '').trim();
  if (!svg) throw new Error('Collez ou chargez un SVG.');
  if (!/<svg[\s>]/i.test(svg)) throw new Error('Le texte ne contient pas de balise <svg>.');
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, '')
    .replace(/<title[\s\S]*?<\/title>/gi, '')
    .replace(/<desc[\s\S]*?<\/desc>/gi, '')
    .replace(/\s+(?:inkscape|sodipodi|xmlns:inkscape|xmlns:sodipodi):[\w-]+="[^"]*"/gi, '')
    .replace(/\s+data-[\w-]+="[^"]*"/gi, '')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return svg;
}

const optimiseurSvg = {
  id: 'optimiseur-svg',
  title: 'Optimiseur SVG',
  category: 'Images & graphisme',
  icon: 'FileCode',
  accent: 'ink',
  description: 'Nettoyez un SVG des commentaires et métadonnées inutiles.',
  keywords: ['svg', 'optimiser', 'minifier', 'nettoyer', 'vectoriel', 'code'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${fileDropHTML('svgopt', { accept: 'image/svg+xml,.svg', label: 'Charger un fichier SVG', hint: 'ou collez le code ci-dessous' })}
          <div class="field"><label for="svgopt-input">Code SVG</label><textarea class="textarea" id="svgopt-input" rows="10" spellcheck="false" placeholder="<svg xmlns=…>"></textarea></div>
          <div class="note">${icon('Info')}<p>Les commentaires, métadonnées, titres et attributs d’éditeur sont retirés. Le dessin reste identique.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">SVG optimisé</span><span class="result-badge" id="svgopt-badge" hidden></span></div>
          <pre class="text-output" id="svgopt-output">Le SVG optimisé apparaîtra ici.</pre>
          <div class="img-stats" id="svgopt-stats"></div>
          <p class="hint is-error" id="svgopt-error" hidden></p>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="svgopt-copy" disabled>${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ink btn--sm" id="svgopt-download" disabled>${icon('Download')}<span>Télécharger</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('svgopt-input');
    const output = $('svgopt-output');
    const stats = $('svgopt-stats');
    const error = $('svgopt-error');
    const badge = $('svgopt-badge');
    const copyBtn = $('svgopt-copy');
    const downloadBtn = $('svgopt-download');
    let optimized = '';

    function refresh() {
      try {
        optimized = optimizeSVG(input.value);
        const before = new Blob([input.value]).size;
        const after = new Blob([optimized]).size;
        const saved = before ? ((before - after) / before) * 100 : 0;
        output.textContent = optimized;
        output.classList.add('has-content');
        stats.innerHTML = `<div class="mini-stat"><span>Avant</span><strong>${formatFileSize(before)}</strong></div><div class="mini-stat"><span>Après</span><strong>${formatFileSize(after)}</strong></div><div class="mini-stat"><span>Gain</span><strong>${fmtFlex(Math.max(0, saved), 1)} %</strong></div>`;
        badge.hidden = false;
        badge.textContent = saved > 0 ? `− ${fmtFlex(saved, 0)} %` : 'déjà propre';
        error.hidden = true;
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (err) {
        optimized = '';
        output.textContent = 'Le SVG optimisé apparaîtra ici.';
        output.classList.remove('has-content');
        stats.innerHTML = '';
        badge.hidden = true;
        error.hidden = false;
        error.textContent = err.message;
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
      }
    }

    input.addEventListener('input', refresh);
    $('svgopt-file').addEventListener('change', async () => {
      const file = $('svgopt-file').files?.[0];
      if (!file) return;
      try {
        input.value = await fileToText(file);
        refresh();
      } catch (err) {
        showToast(err.message || 'Lecture impossible.');
      }
    });
    copyBtn.addEventListener('click', async () => {
      if (!optimized) return;
      await copyText(optimized);
      showToast('SVG copié');
    });
    downloadBtn.addEventListener('click', () => {
      if (!optimized) return;
      downloadText('boussole-optimise.svg', optimized, 'image/svg+xml;charset=utf-8');
      showToast('SVG téléchargé');
    });
    refresh();
  },
};

/* ==========================================================================
   25. Créateur de GIF
   ========================================================================== */

const createurGif = {
  id: 'createur-gif',
  title: 'Créateur de GIF animé',
  category: 'Images & graphisme',
  icon: 'Film',
  accent: 'red',
  description: 'Assemblez plusieurs images en un GIF animé, sans serveur.',
  keywords: ['gif', 'animé', 'anime', 'animation', 'images', 'créer', 'creer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${fileDropHTML('gif-maker', { multiple: true, accept: 'image/*', label: 'Choisir 2 images ou plus', hint: 'JPG, PNG ou WebP · 12 images maximum · 25 Mo chacune' })}
          <div class="field-row">
            <div class="field"><label for="gif-delay">Durée par image</label><div class="control"><input class="input" id="gif-delay" type="number" min="80" max="2000" step="20" value="400" /><span class="control__suffix">ms</span></div></div>
            <div class="field"><label for="gif-width">Largeur maximale</label><div class="control"><input class="input" id="gif-width" type="number" min="120" max="800" step="20" value="480" /><span class="control__suffix">px</span></div></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="gif-generate" disabled>${icon('Play')}<span>Créer le GIF</span></button>
          <div class="note">${icon('Info')}<p>Le GIF est encodé dans votre navigateur. Pour un rendu plus net, utilisez des images de même taille.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">GIF animé</span><span class="result-badge" id="gif-badge" hidden></span></div>
          <div class="img-placeholder" id="gif-empty"><span class="img-placeholder__icon">${icon('Film')}</span><strong>Rien à afficher pour l’instant</strong><p>Choisissez au moins deux images, puis lancez la création.</p></div>
          <div id="gif-panel" hidden>
            <div class="preview-box"><img id="gif-preview" alt="Aperçu du GIF animé" /></div>
            <div class="img-stats" id="gif-stats"></div>
            <p class="hint" id="gif-status"></p>
            <button type="button" class="btn btn--ink btn--block" id="gif-download" disabled>${icon('Download')}<span>Télécharger le GIF</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('gif-maker-file');
    const generateBtn = $('gif-generate');
    const empty = $('gif-empty');
    const panel = $('gif-panel');
    const preview = $('gif-preview');
    const stats = $('gif-stats');
    const status = $('gif-status');
    const badge = $('gif-badge');
    const downloadBtn = $('gif-download');
    let images = [];
    let blob = null;
    let previewURL = null;

    fileInput.addEventListener('change', async () => {
      try {
        const loaded = await readImageFiles(fileInput.files, { multiple: true, maxFiles: 12 });
        revokeImages(images);
        images = loaded;
        generateBtn.disabled = images.length < 2;
        empty.hidden = false;
        panel.hidden = true;
        badge.hidden = true;
        if (images.length < 2) {
          empty.innerHTML = `<span class="img-placeholder__icon">${icon('Film')}</span><strong>Ajoutez encore une image</strong><p>Il faut au moins deux images pour créer une animation.</p>`;
        } else {
          empty.innerHTML = `<span class="img-placeholder__icon">${icon('Film')}</span><strong>${images.length} images prêtes</strong><p>Cliquez sur « Créer le GIF » pour lancer l’encodage.</p>`;
        }
      } catch (error) {
        showToast(error.message || 'Images illisibles.');
      }
    });

    generateBtn.addEventListener('click', async () => {
      if (images.length < 2) return;
      generateBtn.disabled = true;
      generateBtn.classList.add('is-busy');
      status.textContent = 'Encodage en cours…';
      try {
        const mod = await import('gifenc/dist/gifenc.esm.js');
        const gifApi = mod.GIFEncoder ? mod : (mod.default || mod);
        const { GIFEncoder, quantize, applyPalette } = gifApi;
        const maxWidth = clamp(Number($('gif-width').value) || 480, 120, 800);
        const delay = clamp(Number($('gif-delay').value) || 400, 80, 2000);
        const first = images[0];
        const width = Math.min(maxWidth, first.width);
        const height = Math.max(1, Math.round((width / first.width) * first.height));
        const gif = GIFEncoder();
        for (const item of images) {
          const canvas = makeCanvas(width, height);
          const ctx = canvas.getContext('2d');
          drawCover(ctx, item.img, 0, 0, width, height);
          const data = ctx.getImageData(0, 0, width, height).data;
          const palette = quantize(data, 256, { format: 'rgb444' });
          const index = applyPalette(data, palette, 'rgb444');
          gif.writeFrame(index, width, height, { palette, delay });
        }
        gif.finish();
        const bytes = gif.bytes();
        blob = new Blob([bytes], { type: 'image/gif' });
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = URL.createObjectURL(blob);
        preview.src = previewURL;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${images.length} images`;
        stats.innerHTML = `<div class="mini-stat"><span>Images</span><strong>${images.length}</strong></div><div class="mini-stat"><span>Dimensions</span><strong>${width} × ${height}</strong></div><div class="mini-stat"><span>Poids</span><strong>${formatFileSize(blob.size)}</strong></div>`;
        status.textContent = `GIF prêt · ${delay} ms par image.`;
        status.classList.remove('is-error');
        downloadBtn.disabled = false;
      } catch (error) {
        console.error(error);
        status.textContent = error.message || 'Encodage impossible.';
        status.classList.add('is-error');
        panel.hidden = true;
        empty.hidden = false;
      } finally {
        generateBtn.disabled = false;
        generateBtn.classList.remove('is-busy');
      }
    });

    downloadBtn.addEventListener('click', () => {
      if (!blob) return;
      downloadBlob('boussole-animation.gif', blob);
      showToast('GIF téléchargé');
    });
    return () => {
      revokeImages(images);
      if (previewURL) URL.revokeObjectURL(previewURL);
    };
  },
};

/* ==========================================================================
   26. Compresseur de GIF
   ========================================================================== */

const compresseurGif = {
  id: 'compresseur-gif',
  title: 'Compresseur de GIF',
  category: 'Images & graphisme',
  icon: 'FileDown',
  accent: 'yellow',
  description: 'Réduisez les dimensions et le nombre de couleurs d’un GIF animé.',
  keywords: ['gif', 'compresser', 'compression', 'optimiser', 'animation', 'poids'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${fileDropHTML('gif-compress', { accept: 'image/gif,.gif', label: 'Choisir un GIF', hint: 'GIF animé · 25 Mo maximum' })}
          <div class="field-row">
            <div class="field"><label for="gif-compress-width">Largeur maximale</label><div class="control"><input class="input" id="gif-compress-width" type="number" min="80" max="800" step="20" value="320" /><span class="control__suffix">px</span></div></div>
            <div class="field"><label for="gif-compress-colors">Couleurs</label><div class="control"><input class="input" id="gif-compress-colors" type="number" min="16" max="256" step="16" value="128" /><span class="control__suffix">max</span></div></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="gif-compress-go" disabled>${icon('RefreshCw')}<span>Compresser le GIF</span></button>
          <div class="note">${icon('Info')}<p>Le GIF est décodé puis ré-encodé localement. Une réduction de dimensions est le moyen le plus efficace d’alléger un GIF.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">GIF compressé</span><span class="result-badge" id="gif-compress-badge" hidden></span></div>
          <div class="img-placeholder" id="gif-compress-empty"><span class="img-placeholder__icon">${icon('Film')}</span><strong>Rien à afficher pour l’instant</strong><p>Choisissez un GIF animé à alléger.</p></div>
          <div id="gif-compress-panel" hidden>
            <div class="preview-box"><img id="gif-compress-preview" alt="Aperçu du GIF compressé" /></div>
            <div class="img-stats" id="gif-compress-stats"></div>
            <p class="hint" id="gif-compress-status"></p>
            <button type="button" class="btn btn--ink btn--block" id="gif-compress-download" disabled>${icon('Download')}<span>Télécharger le GIF</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('gif-compress-file');
    const goBtn = $('gif-compress-go');
    const empty = $('gif-compress-empty');
    const panel = $('gif-compress-panel');
    const preview = $('gif-compress-preview');
    const stats = $('gif-compress-stats');
    const status = $('gif-compress-status');
    const badge = $('gif-compress-badge');
    const downloadBtn = $('gif-compress-download');
    let sourceFile = null;
    let blob = null;
    let previewURL = null;

    fileInput.addEventListener('change', () => {
      sourceFile = fileInput.files?.[0] || null;
      goBtn.disabled = !sourceFile;
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      if (sourceFile) {
        empty.innerHTML = `<span class="img-placeholder__icon">${icon('Film')}</span><strong>${escapeHtml(sourceFile.name)}</strong><p>${formatFileSize(sourceFile.size)} · cliquez sur « Compresser le GIF ».</p>`;
      }
    });

    goBtn.addEventListener('click', async () => {
      if (!sourceFile) return;
      goBtn.disabled = true;
      status.textContent = 'Décodage du GIF…';
      try {
        const [gifuctModule, gifenc] = await Promise.all([
          import('gifuct-js'),
          import('gifenc/dist/gifenc.esm.js'),
        ]);
        const gifuct = gifuctModule.parseGIF ? gifuctModule : (gifuctModule.default || gifuctModule);
        const { parseGIF, decompressFrames } = gifuct;
        const gifApi = gifenc.GIFEncoder ? gifenc : (gifenc.default || gifenc);
        const { GIFEncoder, quantize, applyPalette } = gifApi;
        const buffer = await sourceFile.arrayBuffer();
        const parsed = parseGIF(buffer);
        const frames = decompressFrames(parsed, true);
        if (!frames.length) throw new Error('Aucune image trouvée dans ce GIF.');
        const sourceWidth = parsed.lsd?.width || frames[0].dims.width;
        const sourceHeight = parsed.lsd?.height || frames[0].dims.height;
        const maxWidth = clamp(Number($('gif-compress-width').value) || 320, 80, 800);
        const width = Math.min(maxWidth, sourceWidth);
        const height = Math.max(1, Math.round((width / sourceWidth) * sourceHeight));
        const colors = clamp(Number($('gif-compress-colors').value) || 128, 16, 256);
        const encoder = GIFEncoder();
        let previous = null;
        let beforePrevious = null;
        let lastDisposal = 0;
        let lastDims = null;
        for (const frame of frames) {
          const full = makeCanvas(sourceWidth, sourceHeight);
          const fctx = full.getContext('2d');
          if (previous) fctx.drawImage(previous, 0, 0);
          if (lastDisposal === 2 && lastDims) fctx.clearRect(lastDims.left, lastDims.top, lastDims.width, lastDims.height);
          if (lastDisposal === 3 && beforePrevious) fctx.drawImage(beforePrevious, 0, 0);
          const patch = makeCanvas(frame.dims.width, frame.dims.height);
          patch.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.patch), frame.dims.width, frame.dims.height), 0, 0);
          fctx.drawImage(patch, frame.dims.left, frame.dims.top);
          const scaled = makeCanvas(width, height);
          const sctx = scaled.getContext('2d');
          sctx.imageSmoothingQuality = 'high';
          sctx.drawImage(full, 0, 0, width, height);
          const data = sctx.getImageData(0, 0, width, height).data;
          const palette = quantize(data, colors, { format: 'rgb444' });
          const index = applyPalette(data, palette, 'rgb444');
          encoder.writeFrame(index, width, height, { palette, delay: Math.max(20, frame.delay || 100) });
          beforePrevious = previous;
          previous = full;
          lastDisposal = frame.disposalType;
          lastDims = frame.dims;
        }
        encoder.finish();
        blob = new Blob([encoder.bytes()], { type: 'image/gif' });
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = URL.createObjectURL(blob);
        preview.src = previewURL;
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        const diff = sourceFile.size - blob.size;
        const pct = sourceFile.size ? (diff / sourceFile.size) * 100 : 0;
        badge.textContent = diff >= 0 ? `− ${fmtFlex(pct, 0)} %` : `+ ${fmtFlex(Math.abs(pct), 0)} %`;
        stats.innerHTML = `<div class="mini-stat"><span>Avant</span><strong>${formatFileSize(sourceFile.size)}</strong></div><div class="mini-stat"><span>Après</span><strong>${formatFileSize(blob.size)}</strong></div><div class="mini-stat"><span>Images</span><strong>${frames.length}</strong></div><div class="mini-stat"><span>Dimensions</span><strong>${width} × ${height}</strong></div>`;
        status.textContent = diff >= 0 ? `GIF ${fmtFlex(pct, 0)} % plus léger.` : 'Le GIF est plus lourd : réduisez encore la largeur ou les couleurs.';
        status.classList.toggle('is-error', diff < 0);
        downloadBtn.disabled = false;
      } catch (error) {
        console.error(error);
        status.textContent = error.message || 'Compression impossible.';
        status.classList.add('is-error');
        panel.hidden = true;
        empty.hidden = false;
      } finally {
        goBtn.disabled = false;
      }
    });

    downloadBtn.addEventListener('click', () => {
      if (!blob) return;
      downloadBlob('boussole-gif-compresse.gif', blob);
      showToast('GIF téléchargé');
    });
    return () => {
      if (previewURL) URL.revokeObjectURL(previewURL);
    };
  },
};

/* ==========================================================================
   27. Posts pour les réseaux
   ========================================================================== */

const createurPosts = imageStudioTool({
  id: 'createur-posts',
  title: 'Créateur de posts',
  icon: 'LayoutDashboard',
  accent: 'blue',
  description: 'Créez un visuel carré 1080 × 1080 pour vos publications.',
  keywords: ['post', 'réseaux', 'reseaux', 'instagram', 'visuel', '1080', 'publication'],
  upload: false,
  allowEmpty: true,
  controls: `
    <div class="field"><label for="post-title">Titre</label><input class="input" id="post-title" data-control type="text" value="Un petit outil, une grande différence" maxlength="90" /></div>
    <div class="field"><label for="post-subtitle">Sous-titre</label><input class="input" id="post-subtitle" data-control type="text" value="Boussole · gratuit, local, sans compte" maxlength="100" /></div>
    <div class="field"><label for="post-badge">Badge</label><input class="input" id="post-badge" data-control type="text" value="À DÉCOUVRIR" maxlength="20" /></div>
    <div class="field-row">
      <div class="field"><label for="post-bg">Fond</label><input class="input color-input" id="post-bg" data-control type="color" value="#111111" /></div>
      <div class="field"><label for="post-accent">Accent</label><input class="input color-input" id="post-accent" data-control type="color" value="#ffd02e" /></div>
      <div class="field"><label for="post-text">Texte</label><input class="input color-input" id="post-text" data-control type="color" value="#ffffff" /></div>
    </div>`,
  note: 'Le visuel est carré, adapté à Instagram, Facebook ou LinkedIn. Le PNG est téléchargé en 1080 × 1080 px.',
  emptyText: 'Le visuel apparaîtra ici.',
  resultLabel: 'Post 1080 × 1080',
  draw({ root, canvas }) {
    const size = 1080;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const bg = q(root, '#post-bg').value;
    const accent = q(root, '#post-accent').value;
    const text = q(root, '#post-text').value;
    const gradient = ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, bg);
    gradient.addColorStop(1, accent);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(880, 180, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(160, 920, 220, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    const badge = q(root, '#post-badge').value.trim();
    if (badge) {
      ctx.font = '800 26px sans-serif';
      const badgeWidth = ctx.measureText(badge.toUpperCase()).width + 40;
      ctx.fillStyle = accent;
      roundRectPath(ctx, 80, 90, badgeWidth, 56, 28);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillText(badge.toUpperCase(), 100, 128);
    }
    ctx.fillStyle = text;
    ctx.font = '900 82px sans-serif';
    ctx.textBaseline = 'top';
    drawMultiline(ctx, q(root, '#post-title').value, 80, 390, 920, 92, { maxLines: 4 });
    ctx.font = '600 32px sans-serif';
    ctx.globalAlpha = 0.9;
    drawMultiline(ctx, q(root, '#post-subtitle').value, 80, 850, 920, 42, { maxLines: 2 });
    ctx.globalAlpha = 1;
    ctx.font = '800 22px sans-serif';
    ctx.fillText('BOUSSOLE', 80, 1000);
    return {
      stats: [['Format', '1080 × 1080 px'], ['Ratio', '1:1'], ['Usage', 'post social']],
      downloadName: 'boussole-post-1080.png',
      status: 'Le visuel est prêt à être publié.',
    };
  },
});

/* ==========================================================================
   28. Stories
   ========================================================================== */

const createurStories = imageStudioTool({
  id: 'createur-stories',
  title: 'Créateur de stories',
  icon: 'Smartphone',
  accent: 'red',
  description: 'Composez un visuel vertical 1080 × 1920 pour les stories.',
  keywords: ['story', 'stories', 'vertical', 'instagram', '1080', '1920', 'visuel'],
  upload: false,
  allowEmpty: true,
  controls: `
    <div class="field"><label for="story-title">Titre</label><input class="input" id="story-title" data-control type="text" value="Le raccourci du jour" maxlength="80" /></div>
    <div class="field"><label for="story-subtitle">Sous-titre</label><input class="input" id="story-subtitle" data-control type="text" value="Boussole · à portée de pouce" maxlength="100" /></div>
    <div class="field"><label for="story-badge">Badge</label><input class="input" id="story-badge" data-control type="text" value="NOUVEAU" maxlength="20" /></div>
    <div class="field-row">
      <div class="field"><label for="story-bg">Fond</label><input class="input color-input" id="story-bg" data-control type="color" value="#2857f5" /></div>
      <div class="field"><label for="story-accent">Accent</label><input class="input color-input" id="story-accent" data-control type="color" value="#ffd02e" /></div>
      <div class="field"><label for="story-text">Texte</label><input class="input color-input" id="story-text" data-control type="color" value="#ffffff" /></div>
    </div>`,
  note: 'Format vertical 9:16, adapté aux stories Instagram, Facebook et TikTok. Le PNG est téléchargé en 1080 × 1920 px.',
  emptyText: 'La story apparaîtra ici.',
  resultLabel: 'Story 1080 × 1920',
  draw({ root, canvas }) {
    const width = 1080;
    const height = 1920;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const bg = q(root, '#story-bg').value;
    const accent = q(root, '#story-accent').value;
    const text = q(root, '#story-text').value;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, bg);
    gradient.addColorStop(1, accent);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i += 1) {
      ctx.beginPath();
      ctx.arc(180 + i * 230, 350 + (i % 2) * 900, 220, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const badge = q(root, '#story-badge').value.trim();
    if (badge) {
      ctx.font = '800 30px sans-serif';
      const badgeWidth = ctx.measureText(badge.toUpperCase()).width + 44;
      ctx.fillStyle = accent;
      roundRectPath(ctx, 80, 160, badgeWidth, 64, 32);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillText(badge.toUpperCase(), 102, 204);
    }
    ctx.fillStyle = text;
    ctx.font = '900 100px sans-serif';
    ctx.textBaseline = 'top';
    drawMultiline(ctx, q(root, '#story-title').value, 80, 760, 920, 112, { maxLines: 4 });
    ctx.font = '600 38px sans-serif';
    ctx.globalAlpha = 0.9;
    drawMultiline(ctx, q(root, '#story-subtitle').value, 80, 1450, 920, 50, { maxLines: 3 });
    ctx.globalAlpha = 1;
    ctx.font = '800 26px sans-serif';
    ctx.fillText('BOUSSOLE', 80, 1780);
    return {
      stats: [['Format', '1080 × 1920 px'], ['Ratio', '9:16'], ['Usage', 'story verticale']],
      downloadName: 'boussole-story-1080x1920.png',
      status: 'La story est prête à être partagée.',
    };
  },
});

export const imagesTools = [
  compresseurImages,
  redimensionneurImages,
  recadrageImages,
  rotationImages,
  retournementImages,
  suppressionArrierePlan,
  codesBarres,
  palettesCouleurs,
  selecteurCouleurs,
  convertisseurCouleurs,
  pipetteCouleur,
  createurDegrades,
  createurMiniatures,
  createurMemes,
  createurCollages,
  ajoutTexteImage,
  ajoutFiligrane,
  createurFavicon,
  fondsEcran,
  createurCartesVisite,
  signaturesVisuelles,
  extractionCouleurs,
  svgVersPng,
  optimiseurSvg,
  createurGif,
  compresseurGif,
  createurPosts,
  createurStories,
];
