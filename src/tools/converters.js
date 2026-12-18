import './converters.css';
import {
  CONVERTER_CATEGORY, CONVERTER_OPTION_INFO, CONVERTER_SPECS, defaultOptions,
} from '../lib/converters/registry.js';
import { runConversion } from '../lib/converters/index.js';
import { detectRealFamily } from '../lib/converters/core.js';
import {
  icon, escapeHtml, formatFileSize, showToast,
} from '../lib/ui.js';
import { downloadBlob } from '../lib/toolkit.js';

/* ==========================================================================
   Boussole — Convertisseurs de fichiers : interface commune.
   Un seul gabarit pour tous les outils : dépôt, formats acceptés, aperçu,
   paramètres, conversion avec progression réelle, résultats et tailles.
   ========================================================================== */

const TOKEN_LABELS = {
  pdf: 'PDF', docx: 'DOCX', pptx: 'PPTX', xlsx: 'XLSX', xls: 'XLS', odt: 'ODT', epub: 'EPUB', rtf: 'RTF',
  txt: 'TXT', md: 'Markdown', html: 'HTML', css: 'CSS', scss: 'SCSS', csv: 'CSV', json: 'JSON',
  xml: 'XML', yaml: 'YAML', base64: 'Base64', jpg: 'JPG', jpeg: 'JPG', png: 'PNG', webp: 'WebP',
  avif: 'AVIF', gif: 'GIF', bmp: 'BMP', tiff: 'TIFF', ico: 'ICO', svg: 'SVG', mp3: 'MP3', wav: 'WAV',
  m4a: 'M4A', aac: 'AAC', ogg: 'OGG', opus: 'OPUS', flac: 'FLAC', mp4: 'MP4', webm: 'WebM',
  mov: 'MOV', mkv: 'MKV', avi: 'AVI', zip: 'ZIP', rar: 'RAR', '7z': '7Z', tar: 'TAR', gz: 'GZ',
  'image:jpg': 'JPG', 'image:png': 'PNG', 'image:webp': 'WebP', 'image:gif': 'GIF', 'image:bmp': 'BMP',
  'image:tiff': 'TIFF', 'image:ico': 'ICO', 'image:svg': 'SVG', 'image:avif': 'AVIF', 'image:heic': 'HEIC',
  'audio:mp3': 'MP3', 'audio:wav': 'WAV', 'audio:m4a': 'M4A', 'audio:flac': 'FLAC', 'audio:ogg': 'OGG',
  'audio:aac': 'AAC', 'audio:wma': 'WMA', 'audio:aiff': 'AIFF', 'audio:opus': 'OPUS',
  'audio:oggopus': 'OGG / OPUS', audio: 'Audio (MP3, WAV, M4A, FLAC, OGG, AAC, WMA, AIFF, OPUS)',
  'video:mp4': 'MP4', 'video:webm': 'WebM', 'video:mov': 'MOV', 'video:mkv': 'MKV', 'video:avi': 'AVI',
  'video:flv': 'FLV', 'video:wmv': 'WMV', 'video:mpeg': 'MPEG', 'video:3gp': '3GP', 'video:m4v': 'M4V',
  video: 'Vidéo (MP4, WebM, MOV, MKV, AVI, FLV, WMV, MPEG, 3GP, M4V)', image: 'Image',
  targz: 'TAR.GZ',
};

const tokenLabel = (token) => TOKEN_LABELS[token] || String(token || '').toUpperCase();
const fromLabel = (spec) => spec.from.map(tokenLabel).join(' / ');
const toLabel = (spec) => (spec.extract ? 'Fichiers extraits' : tokenLabel(spec.to));
const extListLabel = (spec) => {
  const exts = spec.accept.split(',').map((part) => part.trim()).filter((part) => part.startsWith('.'));
  const uniq = [...new Set(exts)];
  return uniq.length ? uniq.join(', ') : 'format pris en charge';
};
const maxFilesFor = (spec) => spec.maxFiles || ({ media: 4, documents: 6, archives: 10, image: 20, format: 20 }[spec.engine] || 10);
const maxMo = (spec) => Math.round((spec.maxBytes || 100 * 1024 * 1024) / (1024 * 1024));
const filesWord = (count) => `${count} fichier${count > 1 ? 's' : ''}`;

const TEXT_PREVIEW_EXTS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'css', 'scss', 'yaml', 'yml', 'rtf', 'b64', 'base64', 'js', 'log']);
const IMAGE_PREVIEW_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico']);
const AUDIO_PREVIEW_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wma', 'aiff', 'aif']);
const VIDEO_PREVIEW_EXTS = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv', 'mpeg', 'mpg', '3gp', 'm4v']);
const THUMB_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'ico', 'avif']);

const extOf = (name) => {
  const match = /\.([^./\\]+)$/.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
};

function metadataHint(spec) {
  if (spec.metadataNote) return spec.metadataNote;
  if (spec.engine === 'format') return 'Les formats texte et XML ne stockent pas de métadonnées : ce choix n’a pas d’effet ici.';
  if (spec.engine === 'image') return 'Conserver préserve les métadonnées EXIF dans les sorties JPG et PNG lorsque la source en contient ; Supprimer les retire. Certains formats de sortie (WebP, AVIF, ICO) ne peuvent pas toutes les porter.';
  if (spec.engine === 'archives' && spec.extract) return 'Les dates d’origine sont conservées dans l’archive ZIP de « Tout télécharger » ; un téléchargement individuel porte la date du jour.';
  return 'Conserver préserve les métadonnées prises en charge quand la source et le format de sortie le permettent ; Supprimer les retire ou les omet.';
}

function optionFieldHTML(spec, key) {
  const info = CONVERTER_OPTION_INFO[key];
  if (!info) return '';
  const id = `cv-${spec.id}-opt-${key}`;
  if (info.kind === 'range') {
    return `<div class="field">
      <div class="field-label-row">
        <label for="${id}">${escapeHtml(info.label)}</label>
        <output for="${id}" data-opt-out="${key}">${escapeHtml(info.default)}${escapeHtml(info.suffix || '')}</output>
      </div>
      <div class="cv-range-row">
        <input id="${id}" type="range" min="${info.min}" max="${info.max}" step="${info.step}" value="${info.default}" data-opt="${key}" />
      </div>
      ${info.hint ? `<p class="cv-hint">${escapeHtml(info.hint)}</p>` : ''}
    </div>`;
  }
  if (info.kind === 'dimensions') {
    return `<div class="field field--full">
      <label for="${id}-w">${escapeHtml(info.label)} <span class="cv-hint">(optionnel)</span></label>
      <div class="cv-dim-row">
        <div class="control"><input class="input" id="${id}-w" type="number" min="1" max="12000" step="1" inputmode="numeric" placeholder="Largeur auto (px)" data-opt="maxWidth" /><span class="control__suffix">px</span></div>
        <div class="control"><input class="input" id="${id}-h" type="number" min="1" max="12000" step="1" inputmode="numeric" placeholder="Hauteur auto (px)" data-opt="maxHeight" /><span class="control__suffix">px</span></div>
      </div>
      <label class="check"><input type="checkbox" data-opt="upscale" /><span class="check__box">${icon('Check')}</span><span class="check__label">Agrandir si l’image est plus petite que la taille demandée</span></label>
      <p class="cv-hint">Laissez vide pour conserver la taille d’origine. Un seul champ suffit : les proportions sont toujours conservées.</p>
    </div>`;
  }
  if (info.kind === 'select') {
    return `<div class="field">
      <label for="${id}">${escapeHtml(info.label)}</label>
      <div class="select-wrap"><select class="select" id="${id}" data-opt="${key}">
        ${info.options.map((option) => `<option value="${escapeHtml(option.value)}"${String(option.value) === String(info.default) ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}
      </select>${icon('ChevronDown')}</div>
      ${info.hint ? `<p class="cv-hint">${escapeHtml(info.hint)}</p>` : ''}
    </div>`;
  }
  return '';
}

function optionsHTML(spec) {
  const fields = (spec.options || []).map((key) => optionFieldHTML(spec, key)).join('');
  const metaId = `cv-${spec.id}-meta`;
  return `<section class="cv-options" aria-label="Paramètres de conversion">
    <h3 class="cv-options__title">${icon('Settings2')}<span>Paramètres de conversion</span></h3>
    ${fields ? `<div class="cv-options__grid">${fields}</div>` : ''}
    <div class="field">
      <label for="${metaId}">Métadonnées</label>
      <div class="select-wrap"><select class="select" id="${metaId}" data-opt="keepMetadata">
        <option value="true" selected>Conserver les métadonnées</option>
        <option value="false">Supprimer les métadonnées</option>
      </select>${icon('ChevronDown')}</div>
      <p class="cv-hint">${escapeHtml(metadataHint(spec))}</p>
    </div>
  </section>`;
}

export function renderConverter(spec) {
  const inputId = `cv-${spec.id}-file`;
  const maxFiles = maxFilesFor(spec);
  return `<form class="tool-grid cv-tool" data-converter="${escapeHtml(spec.id)}" data-conv-form novalidate>
    <div class="tool-form cv-form">
      <div class="cv-flow">
        <span class="cv-format">${escapeHtml(fromLabel(spec))}</span>
        <span class="cv-flow__arrow" aria-hidden="true">${icon('ArrowRight')}</span>
        <span class="cv-format cv-format--to">${escapeHtml(toLabel(spec))}</span>
      </div>
      <div class="cv-drop-wrap" data-drop-wrap>
        <label class="file-drop cv-drop" for="${inputId}" data-drop tabindex="0">
          <span class="file-drop__icon">${icon(spec.icon)}</span>
          <strong data-drop-title>Déposez ${maxFiles > 1 ? 'vos fichiers' : 'votre fichier'} ici ou cliquez pour choisir</strong>
          <span class="cv-drop__formats">Formats acceptés : ${escapeHtml(extListLabel(spec))}</span>
          <span class="cv-drop__limits">${maxMo(spec)} Mo maximum par fichier${maxFiles > 1 ? ` · ${maxFiles} fichiers maximum par série` : ''}</span>
          <input type="file" id="${inputId}" data-file-input accept="${escapeHtml(spec.accept)}" multiple />
        </label>
      </div>
      <div class="cv-selected" data-selected hidden></div>
      <p class="cv-status" data-status role="status" aria-live="polite">Aucun fichier sélectionné. Ajoutez un fichier pour commencer.</p>
      ${optionsHTML(spec)}
      <div class="cv-actions">
        <button type="submit" class="btn btn--ink btn--block" data-convert disabled>${icon('Play')}<span>Convertir</span></button>
        <button type="button" class="btn btn--ghost" data-reset disabled>${icon('RefreshCw')}<span>Recommencer</span></button>
      </div>
      <div class="cv-progress" data-progress hidden>
        <div class="cv-progress__head"><span data-progress-label>Préparation…</span><strong data-progress-pct>0 %</strong></div>
        <div class="cv-progress__track" role="progressbar" aria-label="Progression de la conversion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-progress-track><span class="cv-progress__bar" data-progress-bar></span></div>
      </div>
      <div class="note cv-note">${icon('Info')}<p><strong>À savoir :</strong> ${escapeHtml(spec.limitations)}</p></div>
    </div>
    <aside class="result-card cv-result" aria-live="polite">
      <div class="result-head"><span class="result-label">Aperçu et résultat</span><span class="cv-local-badge">${icon('ShieldCheck')}<span>100 % local</span></span></div>
      <div class="cv-preview" data-preview hidden></div>
      <div data-results>
        <div class="cv-empty">
          <span class="cv-empty__icon">${icon('FileCheck')}</span>
          <strong>Votre conversion apparaîtra ici</strong>
          <p>Déposez un fichier, vérifiez l’aperçu, réglez les options puis cliquez sur « Convertir ». Aucun fichier n’est envoyé sur Internet.</p>
        </div>
      </div>
    </aside>
  </form>`;
}

function emptyResultsHTML() {
  return `<div class="cv-empty">
    <span class="cv-empty__icon">${icon('FileCheck')}</span>
    <strong>Votre conversion apparaîtra ici</strong>
    <p>Déposez un fichier, vérifiez l’aperçu, réglez les options puis cliquez sur « Convertir ». Aucun fichier n’est envoyé sur Internet.</p>
  </div>`;
}

function safeZipPath(name) {
  const parts = String(name || 'fichier').replace(/\\/g, '/').split('/').filter((part) => part && part !== '.' && part !== '..');
  return parts.join('/') || 'fichier';
}

function uniqueName(name, taken) {
  if (!taken.has(name)) { taken.add(name); return name; }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let index = 2;
  while (taken.has(`${base} (${index})${ext}`)) index += 1;
  const result = `${base} (${index})${ext}`;
  taken.add(result);
  return result;
}

export function initConverter(root, spec) {
  const q = (name) => root.querySelector(`[data-${name}]`);
  const form = root;
  const input = q('file-input');
  const dropWrap = q('drop-wrap');
  const drop = q('drop');
  const selectedEl = q('selected');
  const statusEl = q('status');
  const previewEl = q('preview');
  const resultsEl = q('results');
  const convertBtn = q('convert');
  const resetBtn = q('reset');
  const progressEl = q('progress');
  const progressLabel = q('progress-label');
  const progressPct = q('progress-pct');
  const progressBar = q('progress-bar');
  const progressTrack = q('progress-track');
  const maxFiles = maxFilesFor(spec);
  const state = {
    files: [], results: [], processing: false, disposed: false,
    previewUrl: '', previewToken: 0, thumbUrls: [],
  };

  const setStatus = (message, tone = '') => {
    statusEl.textContent = message || '';
    if (tone) statusEl.dataset.tone = tone;
    else delete statusEl.dataset.tone;
  };

  const setProgress = (value, label = '') => {
    const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
    progressEl.hidden = false;
    progressBar.style.width = `${pct}%`;
    progressPct.textContent = `${pct} %`;
    progressTrack.setAttribute('aria-valuenow', String(pct));
    if (label) progressLabel.textContent = label;
  };

  const revokePreview = () => {
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = '';
  };
  const revokeThumbs = () => {
    state.thumbUrls.forEach((url) => URL.revokeObjectURL(url));
    state.thumbUrls = [];
  };

  function readOptions() {
    const out = defaultOptions(spec);
    root.querySelectorAll('[data-opt]').forEach((el) => {
      const key = el.dataset.opt;
      if (el.type === 'checkbox') out[key] = el.checked;
      else if (key === 'keepMetadata') out[key] = el.value !== 'false';
      else out[key] = el.value;
    });
    return out;
  }

  function resetOptions() {
    const defaults = defaultOptions(spec);
    root.querySelectorAll('[data-opt]').forEach((el) => {
      const key = el.dataset.opt;
      if (el.type === 'checkbox') el.checked = Boolean(defaults[key]);
      else if (key === 'keepMetadata') el.value = 'true';
      else if (key in defaults) el.value = String(defaults[key]);
    });
    root.querySelectorAll('[data-opt-out]').forEach((out) => {
      const key = out.dataset.optOut;
      const info = CONVERTER_OPTION_INFO[key];
      const el = root.querySelector(`[data-opt="${key}"]`);
      if (el && info) out.textContent = `${el.value}${info.suffix || ''}`;
    });
  }

  function updateSelected() {
    const count = state.files.length;
    selectedEl.hidden = count === 0;
    if (count) {
      selectedEl.innerHTML = state.files.map((file, index) => `<div class="cv-file-row">
        <span class="cv-file-row__icon">${icon(iconForFile(file))}</span>
        <span class="cv-file-row__main"><strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong><small>${formatFileSize(file.size)}${count === 1 ? '' : ` · fichier ${index + 1} sur ${count}`}</small></span>
        <button type="button" class="cv-icon-btn" data-remove="${index}" aria-label="Retirer ${escapeHtml(file.name)}" title="Retirer ce fichier"${state.processing ? ' disabled' : ''}>${icon('X')}</button>
      </div>`).join('');
      selectedEl.querySelectorAll('[data-remove]').forEach((button) => {
        button.addEventListener('click', () => {
          if (state.processing) return;
          state.files.splice(Number(button.dataset.remove), 1);
          clearResults();
          updateSelected();
          renderPreview();
          if (!state.files.length) setStatus('Aucun fichier sélectionné. Ajoutez un fichier pour commencer.');
          else setStatus(`${filesWord(state.files.length)} prêt${state.files.length > 1 ? 's' : ''} à convertir.`);
        });
      });
    } else {
      selectedEl.innerHTML = '';
    }
    if (!state.processing) {
      convertBtn.disabled = count === 0;
      resetBtn.disabled = count === 0 && !state.results.length && progressEl.hidden;
    }
    drop.classList.toggle('is-disabled', state.processing);
    root.querySelectorAll('.cv-options input, .cv-options select').forEach((el) => { el.disabled = state.processing; });
  }

  function iconForFile(file) {
    const ext = extOf(file.name);
    if (IMAGE_PREVIEW_EXTS.has(ext) || ext === 'tiff' || ext === 'heic' || ext === 'heif') return 'Image';
    if (AUDIO_PREVIEW_EXTS.has(ext)) return 'Music';
    if (VIDEO_PREVIEW_EXTS.has(ext)) return 'Film';
    if (['zip', 'rar', '7z', 'tar', 'gz', 'tgz'].includes(ext)) return 'FileArchive';
    return 'FileText';
  }

  function setLocked(locked) {
    state.processing = locked;
    drop.classList.toggle('is-disabled', locked);
    drop.setAttribute('aria-disabled', String(locked));
    input.disabled = locked;
    root.querySelectorAll('.cv-options input, .cv-options select').forEach((el) => { el.disabled = locked; });
    if (locked) {
      convertBtn.disabled = true;
      resetBtn.disabled = true;
      selectedEl.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    } else {
      updateSelected();
    }
  }

  function clearResults() {
    state.results = [];
    revokeThumbs();
    resultsEl.innerHTML = emptyResultsHTML();
  }

  function filePreviewKind(file) {
    const ext = extOf(file.name);
    if (IMAGE_PREVIEW_EXTS.has(ext)) return 'image';
    if (AUDIO_PREVIEW_EXTS.has(ext)) return 'audio';
    if (VIDEO_PREVIEW_EXTS.has(ext)) return 'video';
    if (ext === 'pdf') return 'pdf';
    if (TEXT_PREVIEW_EXTS.has(ext)) return 'text';
    return 'card';
  }

  async function renderPreview() {
    revokePreview();
    const token = (state.previewToken += 1);
    const file = state.files[0];
    if (!file) {
      previewEl.hidden = true;
      previewEl.innerHTML = '';
      return;
    }
    const kind = filePreviewKind(file);
    previewEl.hidden = false;
    const head = (extra = '') => `<div class="cv-preview__head"><strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong><small>${formatFileSize(file.size)}${extra ? ` · ${escapeHtml(extra)}` : ''}</small></div>`;
    const fallback = (text) => `<div class="cv-preview__fallback">${icon(iconForFile(file))}<strong>${escapeHtml(file.name)}</strong><small>${escapeHtml(text)}</small></div>`;
    let body = '';
    try {
      if (kind === 'image' || kind === 'audio' || kind === 'video' || kind === 'pdf') {
        state.previewUrl = URL.createObjectURL(file);
        if (kind === 'image') body = `<img src="${state.previewUrl}" alt="Aperçu de ${escapeHtml(file.name)}" />`;
        else if (kind === 'audio') body = `<audio controls preload="metadata" src="${state.previewUrl}">Votre navigateur ne peut pas lire cet audio.</audio>`;
        else if (kind === 'video') body = `<video controls preload="metadata" playsinline muted src="${state.previewUrl}">Votre navigateur ne peut pas lire cette vidéo.</video>`;
        else body = `<iframe src="${state.previewUrl}#page=1&view=FitH" title="Aperçu du PDF ${escapeHtml(file.name)}"></iframe>`;
      } else if (kind === 'text') {
        const text = await file.slice(0, 3000).text();
        if (token !== state.previewToken) return;
        body = `<pre>${escapeHtml(text || '(fichier vide)')}${file.size > 3000 ? '\n…' : ''}</pre>`;
      } else {
        body = fallback(previewFallbackText(file));
      }
    } catch {
      if (token !== state.previewToken) return;
      body = fallback('Aperçu indisponible pour ce fichier.');
    }
    const counter = state.files.length > 1 ? `aperçu du 1er fichier sur ${state.files.length}` : '';
    previewEl.innerHTML = `${head(counter)}<div class="cv-preview__body" data-preview-body>${body}</div>`;
    if (kind === 'image') {
      const img = previewEl.querySelector('img');
      if (img) img.addEventListener('error', () => {
        if (token !== state.previewToken) return;
        const host = previewEl.querySelector('[data-preview-body]');
        if (host) host.innerHTML = fallback('Le navigateur ne peut pas afficher cet aperçu ; la conversion reste possible.');
      });
    }
    if (file.size <= 8 * 1024 * 1024) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (token !== state.previewToken) return;
        const detected = await detectRealFamily(bytes, file.name);
        if (token !== state.previewToken) return;
        const small = previewEl.querySelector('.cv-preview__head small');
        const detectedLabel = spec.from?.includes('base64') ? 'contenu Base64' : detected?.label;
        if (small && detectedLabel) small.textContent = `${formatFileSize(file.size)} · ${detectedLabel}${counter ? ` · ${counter}` : ''}`;
      } catch { /* l’aperçu reste utilisable sans le format détecté */ }
    }
  }

  function previewFallbackText(file) {
    const ext = extOf(file.name);
    if (ext === 'heic' || ext === 'heif') return 'Aperçu HEIC non pris en charge par le navigateur ; la conversion le décodera localement.';
    if (ext === 'tiff' || ext === 'tif') return 'Aperçu TIFF non pris en charge par le navigateur ; la conversion décodera l’image localement.';
    if (['docx', 'xlsx', 'pptx', 'odt', 'epub', 'rtf'].includes(ext)) return 'Document prêt à convertir. Le résultat sera affiché avec sa taille après conversion.';
    if (['zip', 'rar', '7z', 'tar', 'gz', 'tgz'].includes(ext)) return 'Archive prête à convertir. Les fichiers extraits apparaîtront dans le résultat.';
    return 'Aperçu non disponible pour ce format ; la conversion reste entièrement locale.';
  }

  function addFiles(list) {
    if (state.processing) return;
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    const existing = new Set(state.files.map((file) => `${file.name}|${file.size}|${file.lastModified}`));
    const rejected = [];
    let overflow = 0;
    const added = [];
    for (const file of incoming) {
      if (!(file instanceof File)) continue;
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (existing.has(key)) continue;
      if (file.size === 0) { rejected.push(`« ${file.name} » est vide.`); continue; }
      if (file.size > spec.maxBytes) { rejected.push(`« ${file.name} » dépasse la limite de ${maxMo(spec)} Mo.`); continue; }
      if (state.files.length + added.length >= maxFiles) { overflow += 1; continue; }
      existing.add(key);
      added.push(file);
    }
    if (added.length) {
      state.files.push(...added);
      clearResults();
      updateSelected();
      renderPreview();
      if (!rejected.length && !overflow) setStatus(`${filesWord(state.files.length)} prêt${state.files.length > 1 ? 's' : ''} à convertir.`);
      else setStatus(`${filesWord(added.length)} ajouté${added.length > 1 ? 's' : ''}. ${rejected.join(' ')}${overflow ? ` ${overflow} fichier(s) ignoré(s) : ${maxFiles} fichiers maximum par série.` : ''}`.trim(), 'error');
    } else if (rejected.length || overflow) {
      setStatus(`${rejected.join(' ')}${overflow ? ` ${maxFiles} fichiers maximum par série.` : ''}`.trim(), 'error');
    }
    input.value = '';
  }

  function downloadOutput(resultIndex, outputIndex) {
    const item = state.results[resultIndex]?.outputs?.[outputIndex];
    if (!item) return;
    const name = safeZipPath(item.name).split('/').pop() || 'fichier';
    downloadBlob(name, new Blob([item.bytes], { type: item.mime || 'application/octet-stream' }));
    showToast('Téléchargement lancé');
  }

  function renderResults() {
    revokeThumbs();
    if (!state.results.length) {
      if (!state.processing) resultsEl.innerHTML = emptyResultsHTML();
      return;
    }
    const okResults = state.results.filter((item) => !item.error && item.outputs.length);
    const errorResults = state.results.filter((item) => item.error || !item.outputs.length);
    const allOutputs = okResults.flatMap((item) => item.outputs);
    const summary = `<div class="cv-summary">
      <span>${icon(errorResults.length && !okResults.length ? 'CircleAlert' : 'CircleCheck')}</span>
      <div>
        <strong>${okResults.length ? `${filesWord(okResults.length)} converti${okResults.length > 1 ? 's' : ''}${errorResults.length ? ` · ${filesWord(errorResults.length)} en erreur` : ''}` : `${filesWord(errorResults.length)} en erreur`}</strong>
        <span>Traitement local dans votre navigateur${allOutputs.length > 1 ? ` · ${allOutputs.length} fichiers produits` : ''}. ${okResults.length ? 'Téléchargez le résultat ci-dessous.' : 'Corrigez le fichier ou l’outil choisi, puis réessayez.'}</span>
      </div>
    </div>`;
    const groups = state.results.map((entry, resultIndex) => {
      const source = entry.file;
      if (entry.error || !entry.outputs.length) {
        return `<div class="cv-result-group">
          <div class="cv-result-source"><strong title="${escapeHtml(source.name)}">${escapeHtml(source.name)}</strong><small>${formatFileSize(source.size)}</small></div>
          <div class="cv-error-box">${icon('CircleAlert')}<span>${escapeHtml(entry.error || 'Aucun fichier produit.')}</span></div>
        </div>`;
      }
      const totalOut = entry.outputs.reduce((sum, item) => sum + item.bytes.length, 0);
      const delta = totalOut - source.size;
      const pct = source.size ? Math.round((delta / source.size) * 100) : 0;
      const deltaLabel = pct === 0 ? 'taille identique' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`;
      const rows = entry.outputs.map((item, outputIndex) => {
        const ext = (item.ext || extOf(item.name) || '').toLowerCase();
        let thumb = '';
        if (THUMB_EXTS.has(ext) && item.bytes.length <= 20 * 1024 * 1024) {
          const url = URL.createObjectURL(new Blob([item.bytes], { type: item.mime || 'application/octet-stream' }));
          state.thumbUrls.push(url);
          thumb = `<img class="cv-thumb" src="${url}" alt="" loading="lazy" />`;
        }
        return `<div class="cv-output-row">
          ${thumb}
          <span class="cv-output-row__main"><strong title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</strong><small>${formatFileSize(item.bytes.length)} · ${escapeHtml(ext.toUpperCase() || 'fichier')}</small></span>
          <button type="button" class="cv-download" data-download="${resultIndex}:${outputIndex}">${icon('Download')}<span>Télécharger</span></button>
        </div>`;
      }).join('');
      const warnings = entry.warnings?.length
        ? `<ul class="cv-warnings">${entry.warnings.map((warning) => `<li>${icon('Info')}<span>${escapeHtml(warning)}</span></li>`).join('')}</ul>`
        : '';
      return `<div class="cv-result-group">
        <div class="cv-result-source"><strong title="${escapeHtml(source.name)}">${escapeHtml(source.name)}</strong><small>${formatFileSize(source.size)}</small></div>
        <div class="cv-size-flow" aria-label="Taille avant et après conversion">
          <span class="cv-size-pill">Origine : ${formatFileSize(source.size)}</span>
          <span class="cv-size-arrow" aria-hidden="true">→</span>
          <span class="cv-size-pill cv-size-pill--out">Converti : ${formatFileSize(totalOut)}</span>
          <span class="cv-hint">(${deltaLabel}${entry.outputs.length > 1 ? ` · ${entry.outputs.length} fichiers` : ''})</span>
        </div>
        <div class="cv-output-list">${rows}</div>
        ${warnings}
      </div>`;
    }).join('');
    const allButton = allOutputs.length > 1
      ? `<div class="cv-all-actions"><button type="button" class="btn btn--ink btn--sm" data-download-all>${icon('FileArchive')}<span>Tout télécharger en ZIP (${allOutputs.length} fichiers)</span></button></div>`
      : '';
    resultsEl.innerHTML = `${summary}${groups}${allButton}`;
    resultsEl.querySelectorAll('[data-download]').forEach((button) => {
      button.addEventListener('click', () => {
        const [resultIndex, outputIndex] = button.dataset.download.split(':').map(Number);
        downloadOutput(resultIndex, outputIndex);
      });
    });
    resultsEl.querySelector('[data-download-all]')?.addEventListener('click', downloadAll);
  }

  async function downloadAll() {
    const items = state.results.filter((entry) => !entry.error).flatMap((entry) => entry.outputs);
    if (items.length < 2) return;
    try {
      const { zipSync } = await import('fflate');
      const entries = {};
      const taken = new Set();
      for (const item of items) {
        const name = uniqueName(safeZipPath(item.name), taken);
        entries[name] = item.bytes;
      }
      const zip = zipSync(entries, { level: 0 });
      downloadBlob('boussole-conversions.zip', new Blob([zip], { type: 'application/zip' }));
      showToast('Archive ZIP téléchargée');
    } catch (error) {
      setStatus(error?.message || 'Impossible de préparer l’archive ZIP.', 'error');
    }
  }

  async function convertAll() {
    if (state.processing || !state.files.length) return;
    const files = [...state.files];
    const options = readOptions();
    const total = files.length;
    state.results = [];
    revokeThumbs();
    resultsEl.innerHTML = `<div class="cv-empty"><span class="cv-empty__icon">${icon('LoaderCircle')}</span><strong>Conversion en cours…</strong><p>Le traitement se fait dans votre navigateur. Le résultat s’affichera ici.</p></div>`;
    setLocked(true);
    setStatus(`Conversion de ${filesWord(total)} en cours…`);
    setProgress(0.01, `Préparation de « ${files[0].name} »…`);
    try {
      for (let index = 0; index < total; index += 1) {
        if (state.disposed) return;
        const file = files[index];
        const label = total > 1 ? `Conversion de « ${file.name} » (${index + 1}/${total})…` : `Conversion de « ${file.name} »…`;
        progressLabel.textContent = label;
        try {
          const result = await runConversion(spec, file, options, (local) => {
            if (state.disposed) return;
            const overall = (index + Math.max(0, Math.min(1, Number(local) || 0))) / total;
            setProgress(overall, label);
          });
          if (state.disposed) return;
          state.results.push({ file, outputs: result.outputs, warnings: result.warnings || [] });
        } catch (error) {
          if (state.disposed) return;
          state.results.push({ file, outputs: [], warnings: [], error: error?.message || 'La conversion a échoué.' });
        }
        renderResults();
      }
      const ok = state.results.filter((entry) => !entry.error && entry.outputs.length).length;
      const errors = total - ok;
      setProgress(1, 'Terminé.');
      if (ok) {
        setStatus(errors ? `${filesWord(ok)} converti${ok > 1 ? 's' : ''}, ${filesWord(errors)} en erreur.` : `${filesWord(ok)} converti${ok > 1 ? 's' : ''} avec succès.`, errors ? '' : 'success');
        showToast(errors ? 'Conversion terminée avec des erreurs' : 'Conversion terminée');
      } else {
        setStatus('Aucune conversion n’a abouti. Lisez les messages d’erreur pour corriger.', 'error');
      }
    } finally {
      if (!state.disposed) {
        setLocked(false);
        updateSelected();
      }
    }
  }

  function resetAll() {
    if (state.processing) return;
    state.files = [];
    state.previewToken += 1;
    revokePreview();
    clearResults();
    input.value = '';
    resetOptions();
    updateSelected();
    renderPreview();
    progressEl.hidden = true;
    setStatus('Aucun fichier sélectionné. Ajoutez un fichier pour commencer.');
    drop.focus({ preventScroll: true });
  }

  /* ------------------------------ Événements ------------------------------ */

  input.addEventListener('change', () => addFiles(input.files));
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!state.processing) input.click();
    }
  });

  let dragDepth = 0;
  const canDrop = () => !state.processing;
  dropWrap.addEventListener('dragenter', (event) => {
    if (!canDrop()) return;
    event.preventDefault();
    dragDepth += 1;
    drop.classList.add('is-dragover');
  });
  dropWrap.addEventListener('dragover', (event) => {
    if (!canDrop()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    drop.classList.add('is-dragover');
  });
  dropWrap.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) drop.classList.remove('is-dragover');
  });
  dropWrap.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    drop.classList.remove('is-dragover');
    if (!canDrop()) return;
    addFiles(event.dataTransfer?.files || []);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    convertAll();
  });
  resetBtn.addEventListener('click', resetAll);
  root.querySelectorAll('input[type="range"][data-opt]').forEach((range) => {
    range.addEventListener('input', () => {
      const info = CONVERTER_OPTION_INFO[range.dataset.opt];
      const out = root.querySelector(`[data-opt-out="${range.dataset.opt}"]`);
      if (out && info) out.textContent = `${range.value}${info.suffix || ''}`;
    });
  });

  updateSelected();
  renderPreview();

  return () => {
    state.disposed = true;
    state.previewToken += 1;
    revokePreview();
    revokeThumbs();
    state.files = [];
    state.results = [];
  };
}

export const converterTools = CONVERTER_SPECS.map((spec) => ({
  id: spec.id,
  title: spec.title,
  category: CONVERTER_CATEGORY,
  subcategory: spec.subcategory,
  icon: spec.icon,
  accent: spec.accent,
  description: spec.description,
  keywords: spec.keywords,
  render() { return renderConverter(spec); },
  init(root) { return initConverter(root, spec); },
}));

export { CONVERTER_SPECS };
