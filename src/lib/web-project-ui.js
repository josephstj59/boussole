/* ==========================================================================
   Boussole — briques d’interface communes à la suite « Création et conversion
   de sites Web » (ZIP to Single HTML, Single HTML to ZIP, Website ZIP
   Previewer, HTML to Offline Website). Aucune dépendance au DOM au chargement.
   ========================================================================== */

import { icon, escapeHtml, formatFileSize } from './ui.js';
import { downloadBlob } from './toolkit.js';

export const KIND_ICONS = {
  html: 'FileCode',
  css: 'Palette',
  js: 'Braces',
  image: 'Image',
  font: 'Type',
  media: 'Film',
  data: 'FileJson',
  other: 'FileText',
};

export const kindIcon = (kind) => KIND_ICONS[kind] || 'FileText';

export const downloadBytes = (name, bytes, mime = 'application/octet-stream') => {
  downloadBlob(name, new Blob([bytes], { type: mime }));
};

export const errorText = (error) => {
  const message = error && error.message ? error.message : String(error || '');
  return message || 'Une erreur inattendue est survenue.';
};

export const TYPE_LABELS = {
  css: 'CSS',
  script: 'Script',
  js: 'Script',
  image: 'Image',
  font: 'Police',
  media: 'Média',
  html: 'Page',
  other: 'Ressource',
};

export const typeLabel = (type) => TYPE_LABELS[type] || 'Ressource';

const VERDICT_TONES = { autonomous: 'ok', ready: 'ok', partial: 'warn', server: 'err' };

export function verdictHTML(verdict) {
  if (!verdict) return '';
  const tone = VERDICT_TONES[verdict.status] || 'warn';
  const iconName = tone === 'ok' ? 'CircleCheck' : tone === 'err' ? 'CircleX' : 'TriangleAlert';
  return `<div class="wp-verdict wp-verdict--${tone}" role="status">
    ${icon(iconName)}
    <div><strong>${escapeHtml(verdict.label || '')}</strong><p>${escapeHtml(verdict.text || '')}</p></div>
  </div>`;
}

export function chipsHTML(chips) {
  const list = (chips || []).filter(Boolean);
  if (!list.length) return '';
  return `<div class="wp-chips">${list
    .map((chip) => {
      const tone = chip.tone ? ` wp-chip--${chip.tone}` : '';
      const value = chip.value !== undefined && chip.value !== null && chip.value !== ''
        ? `<strong>${escapeHtml(String(chip.value))}</strong>`
        : '';
      return `<span class="wp-chip${tone}">${chip.icon ? icon(chip.icon) : ''}<span>${escapeHtml(chip.label)}</span>${value}</span>`;
    })
    .join('')}</div>`;
}

export function statsHTML(stats) {
  const list = (stats || []).filter(Boolean);
  if (!list.length) return '';
  return `<div class="wp-stats">${list
    .map(
      (stat) => `<div class="wp-stat">
        <span class="wp-stat__label">${escapeHtml(stat.label)}</span>
        <strong class="wp-stat__value">${escapeHtml(String(stat.value))}</strong>
        ${stat.hint ? `<span class="wp-stat__hint">${escapeHtml(stat.hint)}</span>` : ''}
      </div>`,
    )
    .join('')}</div>`;
}

export function listSection({
  title,
  iconName = 'Info',
  tone = 'neutral',
  items = [],
  render = null,
  emptyText = '',
  count = null,
}) {
  const list = items || [];
  const total = count === null ? list.length : count;
  const body = list.length
    ? `<ul class="wp-report__list">${list
        .map((item) => `<li>${render ? render(item) : escapeHtml(String(item))}</li>`)
        .join('')}</ul>`
    : emptyText
      ? `<p class="wp-report__empty">${escapeHtml(emptyText)}</p>`
      : '';
  return `<section class="wp-report__section wp-report__section--${tone}">
    <h4 class="wp-report__title">${icon(iconName)}<span>${escapeHtml(title)}</span><span class="wp-count">${total}</span></h4>
    ${body}
  </section>`;
}

export function fileListHTML(files, { downloadable = false, highlight = null, limit = 0 } = {}) {
  const list = Array.isArray(files) ? files : [];
  const shown = limit > 0 ? list.slice(0, limit) : list;
  const rows = shown
    .map((file) => {
      const name = file.path || file.name || '';
      const size = Number.isFinite(file.size) ? file.size : file.bytes?.length || 0;
      const kind = file.kind || '';
      const isNew = highlight && highlight.has(name);
      return `<li class="wp-file${isNew ? ' is-new' : ''}">
        <span class="wp-file__icon">${icon(kindIcon(kind))}</span>
        <span class="wp-file__name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
        <span class="wp-file__size">${formatFileSize(size)}</span>
        ${
          downloadable
            ? `<button type="button" class="wp-file__btn" data-download="${escapeHtml(name)}" title="Télécharger ${escapeHtml(name)}" aria-label="Télécharger ${escapeHtml(name)}">${icon('Download')}</button>`
            : ''
        }
      </li>`;
    })
    .join('');
  const rest = list.length - shown.length;
  const more = rest > 0
    ? `<li class="wp-file wp-file--more">… et ${rest} autre${rest > 1 ? 's' : ''} fichier${rest > 1 ? 's' : ''}</li>`
    : '';
  return `<ul class="wp-filelist">${rows}${more}</ul>`;
}

export function fileChipHTML(name, size, iconName = 'FileArchive') {
  return `<div class="wp-file-chip">
    <span class="wp-file-chip__icon">${icon(iconName)}</span>
    <span class="wp-file-chip__body">
      <strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong>
      <small>${formatFileSize(size)}</small>
    </span>
  </div>`;
}

export function progressHTML(id) {
  return `<div class="wp-progress" id="${id}" hidden>
    <div class="wp-progress__bar"><span></span></div>
    <span class="wp-progress__label" role="status" aria-live="polite"></span>
  </div>`;
}

export function setProgress(root, id, percent, label) {
  const box = root.querySelector(`#${id}`);
  if (!box) return;
  box.hidden = false;
  const bar = box.querySelector('.wp-progress__bar > span');
  const text = box.querySelector('.wp-progress__label');
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, Number(percent) || 0))}%`;
  if (text) text.textContent = label || '';
}

export function hideProgress(root, id) {
  const box = root.querySelector(`#${id}`);
  if (!box) return;
  box.hidden = true;
  const bar = box.querySelector('.wp-progress__bar > span');
  if (bar) bar.style.width = '0%';
  const text = box.querySelector('.wp-progress__label');
  if (text) text.textContent = '';
}

export function alertHTML(message, tone = 'err') {
  const iconName = tone === 'err' ? 'CircleAlert' : tone === 'ok' ? 'CircleCheck' : 'Info';
  return `<div class="wp-alert wp-alert--${tone}" role="${tone === 'err' ? 'alert' : 'status'}">${icon(iconName)}<p>${escapeHtml(message)}</p></div>`;
}

export function bindDrop(zone, input, onFile) {
  if (!zone || !input) return;
  const handle = (file) => {
    if (file) onFile(file);
  };
  input.addEventListener('change', () => {
    handle(input.files && input.files[0]);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach((eventName) => {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.add('is-over');
    });
  });
  ['dragleave', 'dragend', 'drop'].forEach((eventName) => {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.remove('is-over');
    });
  });
  zone.addEventListener('drop', (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    handle(file);
  });
}

/** Rapport d’intégration commun (ZIP to Single HTML, mode HTML unique hors ligne). */
export function conversionReportHTML(report) {
  if (!report) return '';
  return [
    listSection({
      title: 'Ressources externes non intégrées',
      iconName: 'ExternalLink',
      tone: 'warn',
      items: report.external,
      emptyText: 'Aucune ressource externe détectée.',
      render: (item) =>
        `<strong>${escapeHtml(item.ref)}</strong><span class="wp-meta">${escapeHtml(typeLabel(item.type))}${item.where ? ` · ${escapeHtml(item.where)}` : ''}</span>`,
    }),
    listSection({
      title: 'Fichiers manquants',
      iconName: 'FileWarning',
      tone: 'err',
      items: report.missing,
      emptyText: 'Aucun fichier référencé ne manque.',
      render: (item) =>
        `<strong>${escapeHtml(item.ref)}</strong>${item.where ? `<span class="wp-meta">référencé dans ${escapeHtml(item.where)}</span>` : ''}`,
    }),
    listSection({
      title: 'Ressources non intégrées',
      iconName: 'CircleMinus',
      tone: 'warn',
      items: report.skipped,
      emptyText: 'Toutes les ressources locales ont été intégrées.',
      render: (item) =>
        `<strong>${escapeHtml(item.ref)}</strong><span class="wp-meta">${escapeHtml(item.reason || '')}${item.where ? ` · ${escapeHtml(item.where)}` : ''}</span>`,
    }),
    listSection({
      title: 'Fonctions serveur ou API détectées',
      iconName: 'Server',
      tone: 'warn',
      items: report.server,
      emptyText: 'Aucune fonction serveur détectée dans le document.',
      render: (item) =>
        `<strong>${escapeHtml(item.detail)}</strong>${item.source ? `<span class="wp-meta">${escapeHtml(item.source)}</span>` : ''}`,
    }),
    listSection({
      title: 'Remarques',
      iconName: 'Info',
      tone: 'neutral',
      items: report.notes,
      emptyText: 'Aucune remarque.',
      render: (item) => escapeHtml(item),
    }),
  ].join('');
}
