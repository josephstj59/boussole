/* --------------------------------------------------------------------------
   Boussole — composants communs des outils IA : statut du modèle, champs
   fichiers, chargement, rendu des résultats (texte, image, audio, tableau,
   diaporama, HTML, contrôles SEO), copie, téléchargement et historique.
-------------------------------------------------------------------------- */

import { icon, escapeHtml, copyText, showToast } from './ui.js';
import { fieldHTML, readFields, downloadBlob, downloadText } from './toolkit.js';
import { getAIStatus } from './ai.js';
import {
  MAX_DOC_BYTES, MAX_IMAGE_BYTES, MAX_AUDIO_BYTES, DOC_ACCEPT, formatSize,
  downloadDataUrl, downloadCsv, downloadXlsx, slidesDocument, downloadPdf,
} from './doc-tools.js';

export const AI_CATEGORY = 'Intelligence artificielle';
export const HISTORY_KEY = 'boussole:ia-history:v1';

/* ------------------------------ Statut IA -------------------------------- */

let statusCache = null;
let statusAt = 0;
let statusPromise = null;

/** Statut mis en cache 90 s en mémoire (et 5 min dans l’onglet par getAIStatus). */
export function getCachedStatus(force = false) {
  const now = Date.now();
  if (!force && statusCache && now - statusAt < 90000) return Promise.resolve(statusCache);
  if (!force && statusPromise) return statusPromise;
  if (force) statusCache = null;
  statusPromise = getAIStatus({ force })
    .then((status) => {
      statusCache = status;
      statusAt = Date.now();
      statusPromise = null;
      return status;
    })
    .catch(() => {
      statusPromise = null;
      return getAIStatus({ force });
    });
  return statusPromise;
}

export function invalidateStatus() {
  statusCache = null;
  statusAt = 0;
}

/** Message clair si une capacité nécessaire n’est pas disponible. */
export function capabilityMessage(status, requires = ['text']) {
  if (!status) return '';
  if (!status.configured) {
    if (status.unreachable) return 'Le relais IA est injoignable pour le moment. Réessayez dans un instant.';
    if (status.reason === 'invalid_key') return 'La clé IA est refusée par le fournisseur : les outils IA sont indisponibles.';
    if (status.reason === 'discovery_failed') return 'Le fournisseur IA ne répond pas correctement : les outils IA sont indisponibles pour le moment.';
    return 'Le modèle IA n’est pas configuré sur le serveur : cet outil est indisponible.';
  }
  const caps = status.capabilities || {};
  for (const need of requires) {
    if (need === 'text' && !caps.text) return 'Le modèle de texte IA n’est pas disponible.';
    if (need === 'vision' && !caps.vision) return 'L’analyse d’images n’est pas disponible avec le fournisseur IA configuré.';
    if (need === 'audio' && !caps.audio) return 'La transcription audio n’est pas disponible avec le fournisseur IA configuré.';
    if (need === 'tts' && !caps.tts) {
      return status.disabled?.tts === 'quota'
        ? 'La synthèse vocale n’est pas disponible avec la clé IA actuelle (quota du fournisseur insuffisant).'
        : 'La synthèse vocale n’est pas disponible avec le fournisseur IA configuré.';
    }
    if (need === 'image' || need === 'imageEdit') {
      const ok = need === 'image' ? caps.image : caps.imageEdit;
      if (!ok) {
        const reason = status.disabled?.image;
        if (reason === 'quota') return 'La génération et la modification d’images ne sont pas disponibles avec la clé IA actuelle : le quota du fournisseur pour les images est insuffisant.';
        if (reason === 'model') return 'Le modèle d’images n’est pas disponible avec la clé IA actuelle.';
        return 'La génération et la modification d’images ne sont pas disponibles avec le fournisseur IA configuré.';
      }
    }
  }
  return '';
}

export function statusLine(status) {
  if (!status) return 'Vérification du modèle IA…';
  if (!status.configured) return capabilityMessage(status, ['text']) || 'Modèle IA indisponible.';
  const label = status.providerLabel ? ` · ${status.providerLabel}` : '';
  return `IA prête : ${status.model}${label}`;
}

/** Texte des quotas et de l’économie d’appels, affiché sous le bandeau.
    Renvoie une chaîne vide si le serveur n’expose pas ses limites. */
export function limitsLine(status) {
  const quota = status?.limits?.quota;
  if (!status?.configured || !quota) return '';
  const parts = [];
  if (quota.perIpDay) parts.push(`${quota.perIpDay} demandes/jour par connexion`);
  if (quota.perMinute) parts.push(`${quota.perMinute}/minute`);
  if (quota.mediaPerIpDay) parts.push(`images et voix : ${quota.mediaPerIpDay}/jour`);
  if (!parts.length) return '';
  return `IA sur demande uniquement (aucun appel à l’ouverture). Quota : ${parts.join(', ')}. Un résultat identique est réutilisé 15 min dans cet onglet.`;
}

/** Bandeau de statut réutilisable par les outils personnalisés. */
export function createStatusBanner(root, requires = ['text']) {
  const el = root.querySelector('[data-ai="status"]');
  const textEl = root.querySelector('[data-ai="status-text"]');
  const limitsEl = root.querySelector('[data-ai="limits"]');
  let status = null;
  let blocked = '';
  const paint = () => {
    if (!el || !textEl) return;
    if (limitsEl) {
      const line = limitsLine(status);
      limitsEl.textContent = line;
      limitsEl.hidden = !line;
    }
    if (!status) {
      el.dataset.state = 'checking';
      textEl.textContent = 'Vérification du modèle IA…';
      return;
    }
    blocked = capabilityMessage(status, requires);
    if (blocked) {
      el.dataset.state = 'error';
      textEl.textContent = blocked;
    } else {
      el.dataset.state = 'ok';
      textEl.textContent = statusLine(status);
    }
  };
  const load = async (force = false) => {
    status = await getCachedStatus(force);
    paint();
    return status;
  };
  return {
    load,
    paint,
    get status() { return status; },
    get blocked() { return blocked; },
  };
}

export function statusBannerHTML() {
  return `<div class="ai-status" data-ai="status" data-state="checking"><span class="ai-status__dot" aria-hidden="true"></span><span data-ai="status-text">Vérification du modèle IA…</span></div><p class="ai-limits" data-ai="limits" hidden></p>`;
}

/* ------------------------------ Historique ------------------------------- */

export function getAIHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((item) => item && typeof item.id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordAIUse(id, title = '') {
  try {
    const list = getAIHistory().filter((item) => item.id !== id);
    list.unshift({ id, title, at: Date.now() });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 24)));
    window.dispatchEvent(new CustomEvent('boussole:ai-history'));
  } catch {
    /* stockage indisponible : l’outil fonctionne quand même */
  }
}

/* --------------------------- Rendu du texte IA --------------------------- */

/** Transforme un texte Markdown simple en HTML sûr (tout est échappé). */
export function formatAIText(text) {
  const escaped = escapeHtml(String(text || '').trim());
  const lines = escaped.split(/\r?\n/);
  const inline = (value) => value
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  let html = '';
  let list = null;
  let inCode = false;
  let code = [];
  const closeList = () => {
    if (list) {
      html += `</${list}>`;
      list = null;
    }
  };
  for (const raw of lines) {
    if (/^```/.test(raw.trim())) {
      closeList();
      if (inCode) {
        html += `<pre class="ai-code-block"><code>${code.join('\n')}</code></pre>`;
        code = [];
        inCode = false;
      } else inCode = true;
      continue;
    }
    if (inCode) {
      code.push(raw);
      continue;
    }
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    let match;
    if ((match = /^(#{1,4})\s+(.*)$/.exec(line))) {
      closeList();
      const level = Math.min(4, match[1].length + 2);
      html += `<h${level}>${inline(match[2])}</h${level}>`;
      continue;
    }
    if ((match = /^[-*•]\s+(.*)$/.exec(line))) {
      if (list !== 'ul') {
        closeList();
        html += '<ul>';
        list = 'ul';
      }
      html += `<li>${inline(match[1])}</li>`;
      continue;
    }
    if ((match = /^\d+[.)]\s+(.*)$/.exec(line))) {
      if (list !== 'ol') {
        closeList();
        html += '<ol>';
        list = 'ol';
      }
      html += `<li>${inline(match[1])}</li>`;
      continue;
    }
    closeList();
    html += `<p>${inline(line)}</p>`;
  }
  if (inCode) html += `<pre class="ai-code-block"><code>${code.join('\n')}</code></pre>`;
  closeList();
  return html;
}

/* --------------------------- Rendu des résultats ------------------------- */

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

function formatWhen(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function sourcesHTML(sources, fetchedAt) {
  const list = (Array.isArray(sources) ? sources : [])
    .map((source) => {
      if (!source) return '';
      const href = safeUrl(source.url);
      const label = escapeHtml(source.name || source.title || source.url || 'Source');
      return href
        ? `<li>${icon('Link')}<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a></li>`
        : `<li>${icon('Link')}<span>${label}</span></li>`;
    })
    .filter(Boolean)
    .join('');
  const when = formatWhen(fetchedAt);
  if (!list && !when) return '';
  return `<div class="ai-sources">${list ? `<p class="ai-sources__title">Sources</p><ul>${list}</ul>` : ''}${when ? `<p class="ai-sources__when">Données récupérées le ${escapeHtml(when)}</p>` : ''}</div>`;
}

function renderTable(container, table, result, ctx) {
  const columns = Array.isArray(table.columns) ? table.columns.map(String) : [];
  const rows = (Array.isArray(table.rows) ? table.rows : []).map((row) =>
    Array.isArray(row) ? row : columns.map((col) => row?.[col] ?? ''));
  const wrap = document.createElement('div');
  wrap.className = 'ai-table-wrap';
  const tableEl = document.createElement('table');
  tableEl.className = 'ai-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  columns.forEach((col) => {
    const th = document.createElement('th');
    th.textContent = col;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  tableEl.appendChild(thead);
  const tbody = document.createElement('tbody');
  rows.slice(0, 200).forEach((row) => {
    const tr = document.createElement('tr');
    columns.forEach((_, index) => {
      const td = document.createElement('td');
      td.textContent = row[index] ?? '';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  tableEl.appendChild(tbody);
  wrap.appendChild(tableEl);
  container.appendChild(wrap);
  if (rows.length > 200) {
    const more = document.createElement('p');
    more.className = 'ai-result-note';
    more.textContent = `Aperçu limité aux 200 premières lignes sur ${rows.length}. Le téléchargement contient tout.`;
    container.appendChild(more);
  }
  const actions = document.createElement('div');
  actions.className = 'ai-result-actions';
  const base = (result.filename || 'boussole-tableau').replace(/\.[a-z0-9]+$/i, '');
  const csvBtn = document.createElement('button');
  csvBtn.type = 'button';
  csvBtn.className = 'btn btn--ghost btn--sm';
  csvBtn.innerHTML = `${icon('Download')}<span>CSV</span>`;
  csvBtn.addEventListener('click', () => downloadCsv(`${base}.csv`, columns, rows));
  const xlsxBtn = document.createElement('button');
  xlsxBtn.type = 'button';
  xlsxBtn.className = 'btn btn--ghost btn--sm';
  xlsxBtn.innerHTML = `${icon('Download')}<span>Excel (.xlsx)</span>`;
  xlsxBtn.addEventListener('click', () => downloadXlsx(`${base}.xlsx`, columns, rows, result.sheetName || 'Données'));
  actions.append(csvBtn, xlsxBtn);
  container.appendChild(actions);
  ctx.setCopy?.([columns, ...rows].map((row) => row.join('\t')).join('\n'));
}

function renderSlides(container, data, result, ctx) {
  const slides = Array.isArray(data?.slides) ? data.slides : [];
  const pages = [
    { title: data?.title || 'Présentation', subtitle: data?.subtitle || '', bullets: [], cover: true },
    ...slides.map((slide) => ({
      title: slide?.title || 'Diapositive',
      bullets: Array.isArray(slide?.bullets) ? slide.bullets : [],
      notes: slide?.notes || '',
    })),
  ];
  let index = 0;
  const deck = document.createElement('div');
  deck.className = 'ai-slides';
  const stage = document.createElement('div');
  stage.className = 'ai-slide';
  const nav = document.createElement('div');
  nav.className = 'ai-slides-nav';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--ghost btn--sm';
  prev.innerHTML = `${icon('ChevronLeft')}<span>Précédent</span>`;
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--ghost btn--sm';
  next.innerHTML = `<span>Suivant</span>${icon('ChevronRight')}`;
  const count = document.createElement('span');
  count.className = 'ai-slides-count';
  nav.append(prev, count, next);
  const paint = () => {
    const page = pages[index];
    stage.innerHTML = '';
    const num = document.createElement('span');
    num.className = 'ai-slide-num';
    num.textContent = `${index + 1} / ${pages.length}`;
    const title = document.createElement('h3');
    title.textContent = page.title;
    stage.append(num, title);
    if (page.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'ai-slide-sub';
      sub.textContent = page.subtitle;
      stage.appendChild(sub);
    }
    if (page.bullets.length) {
      const ul = document.createElement('ul');
      page.bullets.forEach((bullet) => {
        const li = document.createElement('li');
        li.textContent = bullet;
        ul.appendChild(li);
      });
      stage.appendChild(ul);
    }
    if (page.notes) {
      const notes = document.createElement('p');
      notes.className = 'ai-slide-notes';
      notes.textContent = `Notes : ${page.notes}`;
      stage.appendChild(notes);
    }
    count.textContent = `${index + 1} / ${pages.length}`;
    prev.disabled = index === 0;
    next.disabled = index === pages.length - 1;
  };
  prev.addEventListener('click', () => {
    index = Math.max(0, index - 1);
    paint();
  });
  next.addEventListener('click', () => {
    index = Math.min(pages.length - 1, index + 1);
    paint();
  });
  deck.append(stage, nav);
  container.appendChild(deck);
  const actions = document.createElement('div');
  actions.className = 'ai-result-actions';
  const dl = document.createElement('button');
  dl.type = 'button';
  dl.className = 'btn btn--ghost btn--sm';
  dl.innerHTML = `${icon('Download')}<span>Télécharger la présentation (.html)</span>`;
  dl.addEventListener('click', () => {
    downloadText(`${(result.filename || 'presentation').replace(/\.[a-z0-9]+$/i, '')}.html`, slidesDocument(data), 'text/html;charset=utf-8');
    showToast('Présentation téléchargée');
  });
  actions.appendChild(dl);
  container.appendChild(actions);
  paint();
  ctx.setCopy?.(pages.map((page) => `${page.title}\n${page.bullets.map((b) => `- ${b}`).join('\n')}`).join('\n\n'));
}

function renderChecks(container, result, ctx) {
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const head = document.createElement('div');
  head.className = 'ai-score';
  if (typeof result.score === 'number') {
    const badge = document.createElement('div');
    badge.className = `ai-score__badge${result.score >= 80 ? ' is-good' : result.score >= 55 ? ' is-mid' : ' is-low'}`;
    badge.innerHTML = `<strong>${result.score}</strong><span>/100</span>`;
    head.appendChild(badge);
    const label = document.createElement('div');
    label.className = 'ai-score__label';
    label.innerHTML = `<strong>Score SEO automatique</strong><span>${checks.filter((c) => c.status === 'ok').length} contrôle${checks.filter((c) => c.status === 'ok').length > 1 ? 's' : ''} réussi${checks.filter((c) => c.status === 'ok').length > 1 ? 's' : ''} sur ${checks.length}</span>`;
    head.appendChild(label);
  }
  container.appendChild(head);
  if (checks.length) {
    const ul = document.createElement('ul');
    ul.className = 'ai-checks';
    checks.forEach((check) => {
      const li = document.createElement('li');
      li.className = `ai-check ai-check--${check.status || 'info'}`;
      const iconName = check.status === 'ok' ? 'CircleCheck' : check.status === 'warn' ? 'TriangleAlert' : check.status === 'fail' ? 'CircleX' : 'Info';
      li.innerHTML = `${icon(iconName)}<div><strong>${escapeHtml(check.label || check.id || 'Contrôle')}</strong>${check.detail ? `<p>${escapeHtml(check.detail)}</p>` : ''}${check.advice && check.status !== 'ok' ? `<small>Conseil : ${escapeHtml(check.advice)}</small>` : ''}</div>`;
      ul.appendChild(li);
    });
    container.appendChild(ul);
  }
  if (result.text) {
    const text = document.createElement('div');
    text.className = 'ai-text';
    text.innerHTML = formatAIText(result.text);
    container.appendChild(text);
  }
  ctx.setCopy?.(result.text || checks.map((c) => `[${c.status}] ${c.label} : ${c.detail || ''}`).join('\n'));
}

function renderHtmlResult(container, result, ctx) {
  const html = String(result.html || '');
  const frame = document.createElement('iframe');
  frame.className = 'ai-html-frame';
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
  frame.setAttribute('title', 'Aperçu de la page générée');
  frame.srcdoc = html;
  container.appendChild(frame);
  const actions = document.createElement('div');
  actions.className = 'ai-result-actions';
  const dl = document.createElement('button');
  dl.type = 'button';
  dl.className = 'btn btn--ghost btn--sm';
  dl.innerHTML = `${icon('Download')}<span>Télécharger .html</span>`;
  dl.addEventListener('click', () => {
    downloadText(`${(result.filename || 'page-generee').replace(/\.[a-z0-9]+$/i, '')}.html`, html, 'text/html;charset=utf-8');
    showToast('Fichier HTML téléchargé');
  });
  actions.append(dl);
  container.appendChild(actions);
  const details = document.createElement('details');
  details.className = 'ai-code';
  const summary = document.createElement('summary');
  summary.textContent = 'Voir le code HTML';
  const pre = document.createElement('pre');
  pre.textContent = html;
  details.append(summary, pre);
  container.appendChild(details);
  ctx.setCopy?.(html);
}

/** Affiche un résultat complet dans un conteneur. */
export function renderAIResult(container, rawResult, ctx = {}) {
  if (!container) return;
  const result = typeof rawResult === 'string' ? { text: rawResult } : rawResult || {};
  container.innerHTML = '';
  container.classList.add('has-content');
  let copyValue = '';

  if (result.html) {
    renderHtmlResult(container, result, ctx);
    copyValue = String(result.html);
  }
  if (result.image?.dataUrl) {
    const figure = document.createElement('figure');
    figure.className = 'ai-image-result';
    const img = document.createElement('img');
    img.src = result.image.dataUrl;
    img.alt = result.imageAlt || 'Image générée par IA';
    img.loading = 'lazy';
    figure.appendChild(img);
    const actions = document.createElement('div');
    actions.className = 'ai-result-actions';
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn btn--ghost btn--sm';
    dl.innerHTML = `${icon('Download')}<span>Télécharger l’image</span>`;
    const ext = /png/.test(result.image.mimeType || '') ? 'png' : /webp/.test(result.image.mimeType || '') ? 'webp' : 'jpg';
    dl.addEventListener('click', () => downloadDataUrl(`${(result.filename || 'image-boussole').replace(/\.[a-z0-9]+$/i, '')}.${ext}`, result.image.dataUrl));
    actions.appendChild(dl);
    figure.appendChild(actions);
    container.appendChild(figure);
    if (!copyValue && result.text) copyValue = result.text;
  }
  if (result.audio?.dataUrl) {
    const wrap = document.createElement('div');
    wrap.className = 'ai-audio-result';
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.src = result.audio.dataUrl;
    audio.preload = 'metadata';
    wrap.appendChild(audio);
    const actions = document.createElement('div');
    actions.className = 'ai-result-actions';
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn btn--ghost btn--sm';
    dl.innerHTML = `${icon('Download')}<span>Télécharger l’audio</span>`;
    const ext = /wav/.test(result.audio.mimeType || '') ? 'wav' : /mpeg|mp3/.test(result.audio.mimeType || '') ? 'mp3' : 'ogg';
    dl.addEventListener('click', () => downloadDataUrl(`${(result.filename || 'voix-boussole').replace(/\.[a-z0-9]+$/i, '')}.${ext}`, result.audio.dataUrl));
    actions.appendChild(dl);
    wrap.appendChild(actions);
    container.appendChild(wrap);
  }
  if (result.slides) renderSlides(container, result.slides, result, { setCopy: (value) => { copyValue = value; } });
  if (result.table) renderTable(container, result.table, result, { setCopy: (value) => { copyValue = value; } });
  if (result.checks) renderChecks(container, result, { setCopy: (value) => { copyValue = value; } });
  if (result.text && !result.checks) {
    const text = document.createElement('div');
    text.className = 'ai-text';
    text.innerHTML = formatAIText(result.text);
    container.appendChild(text);
    if (!copyValue) copyValue = result.text;
  }
  if (result.pdf) {
    const actions = document.createElement('div');
    actions.className = 'ai-result-actions';
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn btn--ghost btn--sm';
    dl.innerHTML = `${icon('FileDown')}<span>Télécharger en PDF</span>`;
    dl.addEventListener('click', async () => {
      dl.disabled = true;
      try {
        await downloadPdf(result.pdf.filename || 'document-boussole.pdf', result.pdf.blocks || []);
        showToast('PDF téléchargé');
      } catch {
        showToast('Création du PDF impossible.');
      } finally {
        dl.disabled = false;
      }
    });
    actions.appendChild(dl);
    container.appendChild(actions);
  }
  if (Array.isArray(result.files) && result.files.length) {
    const actions = document.createElement('div');
    actions.className = 'ai-result-actions';
    result.files.forEach((item) => {
      if (!item || !item.content) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--ghost btn--sm';
      btn.innerHTML = `${icon('Download')}<span>${escapeHtml(item.label || 'Télécharger')}</span>`;
      btn.addEventListener('click', () => downloadText(item.filename || 'resultat.txt', String(item.content), item.mime || 'text/plain;charset=utf-8'));
      actions.appendChild(btn);
    });
    if (actions.children.length) container.appendChild(actions);
  }
  if (result.note) {
    const note = document.createElement('p');
    note.className = 'ai-result-note';
    note.textContent = result.note;
    container.appendChild(note);
  }
  const sources = sourcesHTML(result.sources, result.fetchedAt);
  if (sources) container.insertAdjacentHTML('beforeend', sources);
  ctx.setCopy?.(copyValue);
}

/** Carte de résultat standard pour les outils personnalisés. */
export function resultCardHTML(id, label = 'Résultat', emptyText = 'Le résultat apparaîtra ici.') {
  return `
    <aside class="result-card ai-result-card" aria-live="polite">
      <div class="result-head"><span class="result-label">${escapeHtml(label)}</span><button type="button" class="result-copy" data-ai-copy="${escapeHtml(id)}" aria-label="Copier le résultat" title="Copier le résultat" disabled>${icon('Copy')}</button></div>
      <div class="ai-result" data-ai-result="${escapeHtml(id)}"><p class="ai-placeholder">${escapeHtml(emptyText)}</p></div>
    </aside>`;
}

export function createResultView(root, id) {
  const container = root.querySelector(`[data-ai-result="${id}"]`);
  const copyBtn = root.querySelector(`[data-ai-copy="${id}"]`);
  let copyValue = '';
  const setCopy = (value) => {
    copyValue = value || '';
    if (copyBtn) copyBtn.disabled = !copyValue;
  };
  copyBtn?.addEventListener('click', () => copyText(copyValue, copyBtn));
  return {
    container,
    copyBtn,
    setCopy,
    loading(text = 'Génération en cours…') {
      if (!container) return;
      container.classList.remove('has-content');
      container.innerHTML = `<div class="ai-loading" role="status"><span class="ai-spinner" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div>`;
      setCopy('');
    },
    error(message) {
      if (!container) return;
      container.classList.remove('has-content');
      container.innerHTML = `<div class="ai-error" role="alert">${icon('CircleAlert')}<div><strong>Impossible de terminer.</strong><p>${escapeHtml(message || 'Une erreur est survenue.')}</p></div></div>`;
      setCopy('');
    },
    render(result) {
      renderAIResult(container, result, { setCopy, toolId: id });
    },
  };
}

/* ------------------------------ Champs fichiers -------------------------- */

function fileFieldHTML(scope, field) {
  const id = `${scope}-${field.id}`;
  const kind = field.type;
  const accept = field.accept || (kind === 'image' ? 'image/png,image/jpeg,image/webp' : kind === 'audio' ? 'audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/m4a,audio/ogg,audio/webm,audio/flac' : DOC_ACCEPT);
  const buttonLabel = field.buttonLabel || (kind === 'image' ? 'Choisir une image' : kind === 'audio' ? 'Choisir un audio' : 'Choisir un fichier');
  const hint = field.hint ? `<p class="hint">${escapeHtml(field.hint)}</p>` : '';
  return `
    <div class="field field--wide ai-file-field">
      <label for="${escapeHtml(id)}">${escapeHtml(field.label || field.id)}</label>
      <div class="ai-file-row">
        <input type="file" id="${escapeHtml(id)}" class="sr-only ai-file-input" data-ai-file="${escapeHtml(field.id)}" accept="${escapeHtml(accept)}" />
        <label class="btn btn--ghost btn--sm" for="${escapeHtml(id)}">${icon('Upload')}<span>${escapeHtml(buttonLabel)}</span></label>
        <span class="ai-file-name" data-ai-file-name="${escapeHtml(field.id)}">Aucun fichier</span>
      </div>
      <div class="ai-file-preview" data-ai-file-preview="${escapeHtml(field.id)}" hidden></div>
      ${hint}
    </div>`;
}

function fieldsMarkup(scope, fields) {
  return fields
    .map((field) => (['file', 'image', 'audio'].includes(field.type) ? fileFieldHTML(scope, field) : fieldHTML(scope, field)))
    .join('');
}

/* ------------------------------ Fabrique d’outil ------------------------- */

/**
 * Outil IA standard : champs, bouton, chargement, rendu riche et erreurs.
 * config.run(values, ctx) renvoie un résultat (texte, image, audio, tableau…).
 */
export function aiTool(config) {
  const {
    id, title, category = AI_CATEGORY, icon: iconName = 'Sparkles', accent = 'blue', description,
    keywords = [], fields = [], actionLabel = 'Générer', progressText = 'Génération en cours…',
    resultLabel = 'Résultat', emptyText = 'Le résultat apparaîtra ici.', note = '',
    requires = ['text'], run, onInit = null, local = false, family = '', families = null,
  } = config;
  const usesAI = !local && requires.length > 0;

  const basicFields = fields.filter((field) => !['file', 'image', 'audio'].includes(field.type));
  const fileFields = fields.filter((field) => ['file', 'image', 'audio'].includes(field.type));

  return {
    id, title, category, icon: iconName, accent, description,
    family, families: Array.isArray(families) ? families : family ? [family] : [],
    keywords: [...new Set([...keywords, 'ia', 'intelligence artificielle'])],
    render() {
      return `
        <div class="tool-grid ai-tool" data-ai-tool="${escapeHtml(id)}">
          <div class="tool-form">
            ${usesAI ? statusBannerHTML() : ''}
            <div class="control-grid">${fieldsMarkup(id, fields)}</div>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
            <button type="button" class="btn btn--ink btn--block ai-run" data-ai="run"${usesAI ? ' disabled' : ''}>${icon('Sparkles')}<span>${escapeHtml(actionLabel)}</span></button>
            <p class="ai-progress" data-ai="progress" hidden role="status" aria-live="polite"><span class="ai-spinner" aria-hidden="true"></span><span data-ai="progress-text">${escapeHtml(progressText)}</span></p>
          </div>
          ${resultCardHTML(id, resultLabel, emptyText)}
        </div>`;
    },
    init(root) {
      const banner = createStatusBanner(root, requires);
      const view = createResultView(root, id);
      const runBtn = root.querySelector('[data-ai="run"]');
      const progress = root.querySelector('[data-ai="progress"]');
      const progressTextEl = root.querySelector('[data-ai="progress-text"]');
      const files = new Map();
      const previewUrls = new Map();
      let busy = false;

      const syncButton = () => {
        if (!runBtn) return;
        runBtn.disabled = busy || (usesAI && Boolean(banner.blocked));
        runBtn.classList.toggle('is-busy', busy);
      };

      const setProgress = (text) => {
        if (progressTextEl && text) progressTextEl.textContent = text;
      };

      const clearFile = (fieldId) => {
        files.delete(fieldId);
        const input = root.querySelector(`[data-ai-file="${fieldId}"]`);
        if (input) input.value = '';
        const nameEl = root.querySelector(`[data-ai-file-name="${fieldId}"]`);
        if (nameEl) nameEl.textContent = 'Aucun fichier';
        const preview = root.querySelector(`[data-ai-file-preview="${fieldId}"]`);
        if (preview) {
          preview.hidden = true;
          preview.innerHTML = '';
        }
        const oldUrl = previewUrls.get(fieldId);
        if (oldUrl) {
          URL.revokeObjectURL(oldUrl);
          previewUrls.delete(fieldId);
        }
      };

      fileFields.forEach((field) => {
        const input = root.querySelector(`[data-ai-file="${field.id}"]`);
        if (!input) return;
        input.addEventListener('change', () => {
          const file = input.files?.[0];
          if (!file) {
            clearFile(field.id);
            return;
          }
          const limit = field.type === 'image' ? MAX_IMAGE_BYTES : field.type === 'audio' ? MAX_AUDIO_BYTES : MAX_DOC_BYTES;
          if (file.size > limit) {
            showToast(`Fichier trop lourd : ${formatSize(limit)} maximum.`);
            clearFile(field.id);
            return;
          }
          if (field.type === 'image' && !/^image\//.test(file.type || '')) {
            showToast('Choisissez une image (JPG, PNG ou WebP).');
            clearFile(field.id);
            return;
          }
          if (field.type === 'audio' && !/^audio\/|video\/webm|video\/mp4/.test(file.type || '')) {
            showToast('Choisissez un fichier audio.');
            clearFile(field.id);
            return;
          }
          files.set(field.id, file);
          const nameEl = root.querySelector(`[data-ai-file-name="${field.id}"]`);
          if (nameEl) nameEl.textContent = `${file.name} · ${formatSize(file.size)}`;
          const preview = root.querySelector(`[data-ai-file-preview="${field.id}"]`);
          const oldUrl = previewUrls.get(field.id);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          if (preview) {
            preview.innerHTML = '';
            if (field.type === 'image') {
              const url = URL.createObjectURL(file);
              previewUrls.set(field.id, url);
              const img = document.createElement('img');
              img.src = url;
              img.alt = 'Aperçu de l’image choisie';
              preview.appendChild(img);
              preview.hidden = false;
            } else if (field.type === 'audio') {
              const url = URL.createObjectURL(file);
              previewUrls.set(field.id, url);
              const audio = document.createElement('audio');
              audio.controls = true;
              audio.src = url;
              audio.preload = 'metadata';
              preview.appendChild(audio);
              preview.hidden = false;
            } else {
              preview.hidden = true;
            }
          }
        });
      });

      const readValues = () => {
        const values = readFields(basicFields, root);
        fileFields.forEach((field) => {
          values[field.id] = files.get(field.id) || null;
        });
        return values;
      };

      const validate = (values) => {
        for (const field of fields) {
          if (!field.required) continue;
          const value = values[field.id];
          if (['file', 'image', 'audio'].includes(field.type)) {
            if (!value) throw new Error(`Choisissez un fichier pour « ${field.label || field.id} ».`);
          } else if (field.type === 'checkbox') {
            if (!value) throw new Error(`Cochez « ${field.label || field.id} » pour continuer.`);
          } else if (value === undefined || value === null || String(value).trim() === '') {
            throw new Error(`Complétez le champ « ${field.label || field.id} ».`);
          }
        }
      };

      async function execute() {
        if (busy || (usesAI && banner.blocked)) return;
        let values;
        try {
          values = readValues();
          validate(values);
        } catch (error) {
          view.error(error.message);
          return;
        }
        busy = true;
        syncButton();
        if (progress) progress.hidden = false;
        setProgress(progressText);
        view.loading(progressText);
        try {
          const out = await run(values, { root, status: banner.status, setProgress, values });
          view.render(out);
          recordAIUse(id, title);
        } catch (error) {
          view.error(error?.message || 'Une erreur est survenue. Réessayez dans un instant.');
          if (error?.code === 'feature_unavailable' || error?.code === 'ai_not_configured') {
            await banner.load(true);
          }
        } finally {
          busy = false;
          if (progress) progress.hidden = true;
          syncButton();
        }
      }

      runBtn?.addEventListener('click', execute);
      root.querySelectorAll('[data-field]').forEach((el) => {
        if (el.tagName === 'SELECT' || el.type === 'checkbox') return;
        el.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            execute();
          }
        });
      });

      if (usesAI) banner.load().then(() => syncButton());
      else syncButton();
      if (typeof onInit === 'function') onInit(root, { execute, refreshStatus: () => banner.load(true), getStatus: () => banner.status });
    },
  };
}

/* ------------------------------ Petits plus ------------------------------ */

export function aiNotice(text) {
  return `<div class="note note--ai">${icon('Info')}<p>${escapeHtml(text)}</p></div>`;
}

export function aiErrorHTML(message) {
  return `<div class="ai-error" role="alert">${icon('CircleAlert')}<div><strong>Impossible de terminer.</strong><p>${escapeHtml(message)}</p></div></div>`;
}

export { downloadBlob, downloadText };
