import qrcode from 'qrcode-generator';
import {
  icon, escapeHtml, copyText, showToast, formatFileSize,
} from '../lib/ui.js';
import { downloadBlob } from '../lib/toolkit.js';

/* ==========================================================================
   Dossier « Partage et liens » — 2 outils connectés au backend Boussole :
   1. File Transfer    (/api/transfers, stockage R2 + métadonnées D1)
   2. Link Shortener   (/api/links, redirections /s/:slug + statistiques D1)
   Aucune IA n’est utilisée. Aucun résultat n’est simulé : si le backend ou le
   stockage n’est pas disponible, l’outil l’indique et désactive l’action.
   ========================================================================== */

const TRANSFERS_KEY = 'boussole:transfers:v1';
const LINKS_KEY = 'boussole:links:v1';
const MAX_STORED = 200;
const DANGEROUS_EXTENSION = /\.(exe|msi|msp|bat|cmd|com|scr|ps1|psm1|vbs|vbe|hta|lnk|reg|jar|wsf|wsh|cpl|pif|gadget|application|appref-ms|url)$/i;

const TRANSFER_EXPIRY_LABELS = {
  3600: '1 heure',
  86400: '24 heures',
  604800: '7 jours',
  2592000: '30 jours',
};
const LINK_EXPIRY_LABELS = {
  '': 'Jamais (jusqu’à suppression)',
  3600: '1 heure',
  86400: '24 heures',
  604800: '7 jours',
  2592000: '30 jours',
  7776000: '90 jours',
};

const utf8Encoder = new TextEncoder();
qrcode.stringToBytes = (text) => Array.from(utf8Encoder.encode(text));

/* --------------------------------- Utils --------------------------------- */

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

function readStore(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Le stockage local peut être bloqué : la session reste utilisable. */
  }
}

function formatDateTime(timestamp) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
}

function dayShort(dateString) {
  const parts = String(dateString || '').split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : String(dateString || '');
}

function longDate(dateString) {
  const value = new Date(`${dateString}T12:00:00Z`);
  if (Number.isNaN(value.getTime())) return String(dateString || '');
  try {
    return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(value);
  } catch {
    return String(dateString || '');
  }
}

let regionNames = null;
function countryLabel(code) {
  const value = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(value)) return value || 'Inconnu';
  try {
    if (!regionNames) regionNames = new Intl.DisplayNames(['fr'], { type: 'region' });
    return regionNames.of(value) || value;
  } catch {
    return value;
  }
}

function hostOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function fileFormat(file) {
  const extension = /\.([a-z0-9]{1,10})$/i.exec(file.name || '');
  if (extension) return extension[1].toUpperCase();
  if (file.type && file.type.includes('/')) return file.type.split('/')[1].toUpperCase();
  return 'FICHIER';
}

function abortError() {
  const error = new Error('Envoi annulé.');
  error.name = 'AbortError';
  return error;
}

async function readApi(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Le serveur a répondu ${response.status}.`);
    error.status = response.status;
    error.code = data?.code;
    throw error;
  }
  return data;
}

async function requestJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      ...options,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.');
  }
  return readApi(response);
}

function drawQr(canvas, text, size = 240) {
  if (!canvas) return false;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    const total = count + quiet * 2;
    const scale = Math.max(1, Math.floor(size / total));
    const drawn = scale * total;
    const offset = Math.floor((size - drawn) / 2);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#111111';
    const origin = offset + quiet * scale;
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) ctx.fillRect(origin + col * scale, origin + row * scale, scale, scale);
      }
    }
    return true;
  } catch {
    return false;
  }
}

/* ==========================================================================
   1. File Transfer — transfert de fichiers par lien (R2 + D1)
   ========================================================================== */

const fileTransfer = {
  id: 'file-transfer',
  title: 'File Transfer',
  category: 'Partage et liens',
  icon: 'Send',
  accent: 'blue',
  description: 'Envoyez un ou plusieurs fichiers par un lien de téléchargement temporaire, avec progression réelle, expiration, mot de passe facultatif et téléchargement individuel ou en ZIP.',
  keywords: ['file transfer', 'transfert de fichiers', 'envoyer', 'partager', 'fichiers', 'lien', 'gros fichiers', 'wetransfer', 'zip', 'mot de passe', 'expiration'],
  render() {
    return `
      <div class="share-tool">
        <div class="share-limits" data-ft="limits" role="status" aria-live="polite">
          <span class="ai-spinner" aria-hidden="true"></span><span>Vérification des capacités réelles du serveur…</span>
        </div>
        <div class="tool-grid">
          <div class="tool-form">
            <form class="share-form" data-ft="form" novalidate>
              <label class="file-drop share-drop" for="ft-files" data-ft="drop">
                <span class="file-drop__icon">${icon('Upload')}</span>
                <strong>Choisir un ou plusieurs fichiers</strong>
                <small data-ft="drop-hint">PDF, images, vidéos, audio, documents, ZIP et autres fichiers courants</small>
                <input type="file" id="ft-files" data-ft="input" multiple disabled />
              </label>
              <div data-ft="selection" hidden>
                <div class="share-selection-head">
                  <span data-ft="selection-count"></span>
                  <button type="button" class="text-btn" data-ft="clear">Tout retirer</button>
                </div>
                <div class="plus-file-list" data-ft="files"></div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="ft-expiry">Durée de validité du lien</label>
                  <div class="select-wrap">
                    <select class="select" id="ft-expiry" data-ft="expiry" disabled>
                      <option value="3600">1 heure</option>
                      <option value="86400" selected>24 heures</option>
                      <option value="604800">7 jours</option>
                      <option value="2592000">30 jours</option>
                    </select>
                    ${icon('ChevronDown')}
                  </div>
                </div>
                <div class="field">
                  <label for="ft-password">Mot de passe <span class="hint">(facultatif)</span></label>
                  <input class="input" id="ft-password" data-ft="password" type="password" autocomplete="new-password" maxlength="64" placeholder="6 caractères minimum" disabled />
                </div>
              </div>
              <div class="share-hp" aria-hidden="true">
                <label for="ft-website">Ne pas remplir ce champ</label>
                <input id="ft-website" data-ft="hp" type="text" tabindex="-1" autocomplete="off" />
              </div>
              <button type="submit" class="btn btn--ink btn--block" data-ft="send" disabled>${icon('Send')}<span>Envoyer les fichiers</span></button>
              <div class="share-progress" data-ft="progress" hidden>
                <div class="share-progress__head">
                  <span data-ft="progress-label">Envoi en cours…</span>
                  <strong data-ft="progress-pct">0 %</strong>
                </div>
                <div class="plus-progress" data-ft="bar" role="progressbar" aria-label="Progression réelle de l’envoi" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-ft="bar-fill"></span></div>
                <p class="hint" data-ft="progress-detail"></p>
              </div>
              <p class="plus-status" data-ft="status" role="status" aria-live="polite"></p>
            </form>
          </div>
          <aside class="result-card share-result" aria-live="polite">
            <div data-ft="result-empty">
              <div class="result-head"><span class="result-label">Lien de partage</span></div>
              <div class="share-empty-illustration">${icon('Send')}</div>
              <h3 class="share-result__title">Prêt à envoyer</h3>
              <p class="hint">Ajoutez vos fichiers, choisissez la durée de validité, puis cliquez sur « Envoyer les fichiers ». Le lien de téléchargement apparaîtra ici une fois l’envoi terminé.</p>
              <div class="share-steps">
                <div><span>1</span><span>Sélectionnez jusqu’à <strong data-ft="max-files">5</strong> fichiers.</span></div>
                <div><span>2</span><span>La barre de progression indique les octets réellement envoyés.</span></div>
                <div><span>3</span><span>Partagez le lien : le destinataire télécharge sans compte, fichier par fichier ou en ZIP.</span></div>
              </div>
            </div>
            <div data-ft="result" hidden></div>
          </aside>
        </div>
        <section class="share-section" aria-labelledby="ft-history-title">
          <div class="share-section__head">
            <div>
              <h3 id="ft-history-title">Mes transferts sur cet appareil</h3>
              <p class="hint">Lien, suivi et suppression. Les jetons de gestion restent dans ce navigateur (200 transferts mémorisés au maximum).</p>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-ft="refresh-history">${icon('RefreshCw')}<span>Actualiser</span></button>
          </div>
          <div class="share-history" data-ft="history"><div class="share-empty-row">Chargement des transferts enregistrés…</div></div>
        </section>
        <div class="note">${icon('ShieldCheck')}<p>Les fichiers sont stockés dans le stockage objet Cloudflare R2 de Boussole. L’accès est coupé immédiatement à l’expiration ; les fichiers sont ensuite supprimés du stockage lors du nettoyage automatique suivant (déclenché par l’activité de partage, au plus toutes les 5 minutes), et au plus tard une heure après pour un envoi jamais finalisé. Le lien de partage contient un identifiant aléatoire ; le jeton qui permet de supprimer le transfert n’y figure jamais. Les programmes exécutables et scripts sont refusés.</p></div>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ft="${name}"]`);
    const controller = new AbortController();
    const form = q('form');
    const drop = q('drop');
    const input = q('input');
    const selection = q('selection');
    const filesEl = q('files');
    const selectionCount = q('selection-count');
    const clearBtn = q('clear');
    const expiry = q('expiry');
    const password = q('password');
    const hp = q('hp');
    const sendBtn = q('send');
    const progress = q('progress');
    const progressLabel = q('progress-label');
    const progressPct = q('progress-pct');
    const progressDetail = q('progress-detail');
    const progressBar = q('bar');
    const progressFill = q('bar-fill');
    const status = q('status');
    const limitsEl = q('limits');
    const resultEmpty = q('result-empty');
    const resultEl = q('result');
    const historyEl = q('history');
    const refreshBtn = q('refresh-history');

    let disposed = false;
    let config = null;
    let transferEnabled = false;
    let selectedFiles = [];
    let sending = false;
    let activeXhr = null;
    let partialTransfer = null;
    let historyEntries = readStore(TRANSFERS_KEY)
      .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.ownerToken === 'string')
      .slice(0, MAX_STORED);
    const historyStatus = new Map();
    let historySeq = 0;

    const persistTransfers = () => writeStore(TRANSFERS_KEY, historyEntries.slice(0, MAX_STORED));

    function setLimits(message, tone = '') {
      limitsEl.innerHTML = `${tone === 'error' ? icon('CircleAlert') : icon('Server')}<span>${message}</span>`;
      if (tone) limitsEl.dataset.tone = tone;
      else delete limitsEl.dataset.tone;
    }

    function updateSendState() {
      sendBtn.disabled = sending || !transferEnabled || !selectedFiles.length;
    }

    function setProgress(percent, label = '', detail = '') {
      const value = Math.max(0, Math.min(100, Number(percent) || 0));
      progressFill.style.width = `${value}%`;
      progressBar.setAttribute('aria-valuenow', String(Math.round(value)));
      progressPct.textContent = `${Math.round(value)} %`;
      progressLabel.textContent = label || 'Envoi en cours…';
      progressDetail.textContent = detail || '';
    }

    function validateFiles(files) {
      const cfg = config.transfer;
      if (files.length > cfg.maxFiles) {
        return `Ce transfert accepte ${cfg.maxFiles} fichiers au maximum (${files.length} sélectionnés).`;
      }
      const tooBig = files.find((file) => file.size > cfg.maxFileBytes);
      if (tooBig) {
        return `« ${tooBig.name} » dépasse la limite de ${formatFileSize(cfg.maxFileBytes)} par fichier.`;
      }
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (total > cfg.maxTotalBytes) {
        return `La sélection pèse ${formatFileSize(total)} ; la limite par transfert est de ${formatFileSize(cfg.maxTotalBytes)}.`;
      }
      const dangerous = files.find((file) => DANGEROUS_EXTENSION.test(file.name || ''));
      if (dangerous) {
        return `« ${dangerous.name} » est un programme exécutable ou un script : ce type de fichier est refusé pour protéger le destinataire.`;
      }
      return '';
    }

    function renderSelection() {
      selection.hidden = selectedFiles.length === 0;
      selectionCount.textContent = `${selectedFiles.length} fichier${selectedFiles.length > 1 ? 's' : ''} · ${formatFileSize(selectedFiles.reduce((sum, file) => sum + file.size, 0))}`;
      filesEl.innerHTML = selectedFiles.map((file, index) => `
        <div class="plus-file-row">
          <span class="file-drop__icon share-file-ico" aria-hidden="true">${icon('FileText')}</span>
          <div class="plus-file-row__main">
            <strong>${escapeHtml(file.name)}</strong>
            <small>${escapeHtml(fileFormat(file))} · ${formatFileSize(file.size)}</small>
          </div>
          <button type="button" class="share-remove" data-ft-remove="${index}" aria-label="Retirer ${escapeHtml(file.name)}" title="Retirer"${sending ? ' disabled' : ''}>${icon('X')}</button>
        </div>`).join('');
      updateSendState();
    }

    function applyFiles(fileList) {
      if (sending) return;
      const files = Array.from(fileList || []);
      if (!files.length) return;
      if (!transferEnabled || !config) {
        setStatus(status, 'Le service de transfert n’est pas disponible pour le moment.', 'error');
        input.value = '';
        return;
      }
      const error = validateFiles(files);
      if (error) {
        selectedFiles = [];
        input.value = '';
        renderSelection();
        setStatus(status, error, 'error');
        return;
      }
      selectedFiles = files;
      renderSelection();
      setStatus(status, '');
    }

    function setFormBusy(busy) {
      sending = busy;
      input.disabled = busy || !transferEnabled;
      expiry.disabled = busy || !transferEnabled;
      password.disabled = busy || !transferEnabled;
      clearBtn.disabled = busy;
      filesEl.querySelectorAll('button').forEach((button) => { button.disabled = busy; });
      updateSendState();
    }

    function fillConfigUi() {
      const cfg = config.transfer;
      if (!transferEnabled) {
        setLimits('Service indisponible : le stockage des fichiers n’est pas connecté sur cet hébergement. Aucun envoi ne sera simulé.', 'error');
        setStatus(status, 'Le backend de transfert ou son stockage objet n’est pas disponible. Réessayez plus tard.', 'error');
        input.disabled = true;
        expiry.disabled = true;
        password.disabled = true;
        updateSendState();
        return;
      }
      setLimits(
        `<strong>Stockage connecté :</strong> ${cfg.maxFiles} fichiers max · ${formatFileSize(cfg.maxFileBytes)} par fichier · ${formatFileSize(cfg.maxTotalBytes)} par transfert · stockage partagé limité à ${formatFileSize(cfg.storageSoftLimitBytes)}. Accès coupé dès l’expiration ; nettoyage automatique du stockage.`,
        'success',
      );
      q('max-files').textContent = String(cfg.maxFiles);
      q('drop-hint').textContent = `PDF, images, vidéos, audio, documents, ZIP… jusqu’à ${cfg.maxFiles} fichiers · ${formatFileSize(cfg.maxFileBytes)} par fichier`;
      const currentExpiry = expiry.value;
      expiry.innerHTML = cfg.expiryOptions
        .map((seconds) => `<option value="${seconds}">${escapeHtml(TRANSFER_EXPIRY_LABELS[seconds] || `${Math.round(seconds / 3600)} h`)}</option>`)
        .join('');
      if (cfg.expiryOptions.includes(Number(currentExpiry))) expiry.value = currentExpiry;
      else if (cfg.expiryOptions.includes(86400)) expiry.value = '86400';
      password.maxLength = cfg.passwordMaxLength;
      password.placeholder = `${cfg.passwordMinLength} caractères minimum`;
      input.disabled = false;
      expiry.disabled = false;
      password.disabled = false;
      updateSendState();
    }

    function uploadWithXhr(url, file, token, onProgress) {
      return new Promise((resolve, reject) => {
        if (disposed) {
          reject(abortError());
          return;
        }
        const xhr = new XMLHttpRequest();
        activeXhr = xhr;
        xhr.open('POST', url, true);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
        xhr.setRequestHeader('X-File-Type', file.type || 'application/octet-stream');
        xhr.upload.onprogress = (event) => {
          if (Number.isFinite(event.loaded)) onProgress(Math.min(event.loaded, file.size));
        };
        xhr.onload = () => {
          if (activeXhr === xhr) activeXhr = null;
          let data = null;
          try { data = JSON.parse(xhr.responseText || '{}'); } catch { data = null; }
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress(file.size);
            resolve(data || {});
          } else {
            const error = new Error(data?.error || `Le serveur a refusé le fichier (code ${xhr.status}).`);
            error.status = xhr.status;
            error.code = data?.code;
            reject(error);
          }
        };
        xhr.onerror = () => {
          if (activeXhr === xhr) activeXhr = null;
          reject(new Error('La connexion a été interrompue pendant l’envoi.'));
        };
        xhr.onabort = () => {
          if (activeXhr === xhr) activeXhr = null;
          reject(abortError());
        };
        try {
          xhr.send(file);
        } catch {
          activeXhr = null;
          reject(new Error('Le navigateur n’a pas pu démarrer l’envoi du fichier.'));
        }
      });
    }

    function showResult(summary, { fileCount, passwordProtected, files }) {
      const link = summary.shareUrl;
      resultEmpty.hidden = true;
      resultEl.hidden = false;
      resultEl.innerHTML = `
        <div class="result-head"><span class="result-label">Transfert prêt</span></div>
        <div class="share-success-badge">${icon('Check')}<span>Envoi terminé</span></div>
        <div class="field">
          <label for="ft-share-link">Lien de partage à envoyer</label>
          <div class="share-link-box">
            <input class="input" id="ft-share-link" data-ft="share-link" type="text" readonly value="${escapeHtml(link)}" aria-label="Lien de partage du transfert" />
            <button type="button" class="btn btn--ink btn--sm" data-ft-result-action="copy">${icon('Copy')}<span>Copier</span></button>
          </div>
        </div>
        <div class="plus-cards share-mini-cards">
          <div class="plus-card"><span>Fichiers envoyés</span><strong>${fileCount} · ${formatFileSize(summary.totalSize)}</strong></div>
          <div class="plus-card"><span>Expire le</span><strong>${escapeHtml(formatDateTime(summary.expiresAt))}</strong></div>
          <div class="plus-card"><span>Accès</span><strong>${passwordProtected ? 'Mot de passe requis' : 'Lien seul'}</strong></div>
        </div>
        <div class="share-chips">
          ${files.slice(0, 5).map((file) => `<span class="plus-chip">${escapeHtml(file.name)}</span>`).join('')}
        </div>
        <div class="share-dash-actions" style="margin-top:12px">
          <a class="btn btn--ghost btn--sm" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Ouvrir la page destinataire</span></a>
          <button type="button" class="btn btn--yellow btn--sm" data-ft-result-action="new">${icon('Plus')}<span>Nouveau transfert</span></button>
        </div>
        <p class="hint" style="margin:10px 0 0">Toute personne qui possède ce lien${passwordProtected ? ' et le mot de passe' : ''} peut télécharger les fichiers jusqu’à l’expiration. Le jeton de suppression reste privé dans ce navigateur.</p>`;
      const linkInput = resultEl.querySelector('[data-ft="share-link"]');
      linkInput.addEventListener('focus', () => linkInput.select());
      resultEl.querySelector('[data-ft-result-action="copy"]').addEventListener('click', (event) => {
        copyText(link, event.currentTarget);
      });
      resultEl.querySelector('[data-ft-result-action="new"]').addEventListener('click', resetToForm);
      form.hidden = true;
    }

    function resetToForm() {
      if (sending) return;
      resultEl.hidden = true;
      resultEl.innerHTML = '';
      resultEmpty.hidden = false;
      form.hidden = false;
      progress.hidden = true;
      setStatus(status, '');
      renderSelection();
      setFormBusy(false);
      updateSendState();
    }

    function renderHistory() {
      if (!historyEntries.length) {
        historyEl.innerHTML = '<div class="share-empty-row">Aucun transfert enregistré sur cet appareil. Les transferts que vous créez ici apparaissent avec leur lien et leur bouton de suppression.</div>';
        return;
      }
      const labels = {
        ready: { label: 'Prêt', cls: 'plus-chip--ok' },
        expired: { label: 'Expiré', cls: 'plus-chip--bad' },
        deleted: { label: 'Supprimé', cls: 'plus-chip--bad' },
        uploading: { label: 'En cours', cls: '' },
      };
      historyEl.innerHTML = historyEntries.map((entry) => {
        const st = historyStatus.get(entry.id);
        const shortId = entry.id.slice(0, 8);
        if (!st || st.loading) {
          return `<div class="share-history-row"><div class="share-history-row__head"><span class="share-history-row__title">Transfert ${escapeHtml(shortId)}…</span><span class="plus-chip"><span class="ai-spinner" aria-hidden="true"></span>Vérification…</span></div></div>`;
        }
        if (st.error) {
          return `<div class="share-history-row">
            <div class="share-history-row__head"><span class="share-history-row__title">Transfert ${escapeHtml(shortId)}…</span><span class="plus-chip plus-chip--bad">Statut indisponible</span></div>
            <p class="share-history-row__meta">${escapeHtml(st.error)}</p>
            <div class="share-history-row__actions"><button type="button" class="btn btn--ghost btn--sm" data-ft="refresh-history-row">${icon('RefreshCw')}<span>Réessayer</span></button></div>
          </div>`;
        }
        const info = labels[st.status] || { label: st.status || 'Inconnu', cls: '' };
        const ready = st.status === 'ready';
        const link = st.shareUrl || `${window.location.origin}/t/${entry.id}`;
        const title = ready ? 'Lien de transfert prêt' : st.status === 'expired' ? 'Transfert expiré' : st.status === 'deleted' ? 'Transfert supprimé' : 'Transfert en préparation';
        const meta = [
          `Créé le ${formatDateTime(st.createdAt || entry.createdAt)}`,
          `Expire le ${formatDateTime(st.expiresAt || entry.expiresAt)}`,
          ...(ready ? [`${st.fileCount} fichier${st.fileCount > 1 ? 's' : ''} (${formatFileSize(st.totalSize)})`, `${st.downloads} téléchargement${st.downloads > 1 ? 's' : ''}`] : []),
          ...(st.status === 'expired' ? ['les fichiers ne sont plus disponibles'] : []),
          ...(st.status === 'deleted' ? ['les fichiers ont été supprimés'] : []),
        ].join(' · ');
        return `<div class="share-history-row">
          <div class="share-history-row__head"><span class="share-history-row__title">${escapeHtml(title)}</span><span class="plus-chip ${info.cls}">${escapeHtml(info.label)}</span></div>
          <p class="share-history-row__meta">${escapeHtml(meta)}</p>
          ${ready ? `<div class="share-history-row__link"><code>${escapeHtml(link)}</code><button type="button" class="btn btn--ink btn--sm" data-ft-history-copy="${escapeHtml(link)}">${icon('Copy')}<span>Copier</span></button><a class="btn btn--ghost btn--sm" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Ouvrir</span></a></div>` : ''}
          <div class="share-history-row__actions">
            <button type="button" class="btn btn--ghost btn--sm share-btn-danger" data-ft-history-delete="${escapeHtml(entry.id)}">${icon('Trash2')}<span>${ready ? 'Supprimer le transfert' : 'Retirer et supprimer'}</span></button>
          </div>
        </div>`;
      }).join('');
    }

    async function loadHistoryStatuses({ keepExisting = false } = {}) {
      if (!historyEntries.length) {
        historyStatus.clear();
        renderHistory();
        return;
      }
      const seq = (historySeq += 1);
      const entries = [...historyEntries];
      for (const entry of entries) {
        const existing = historyStatus.get(entry.id);
        if (!keepExisting || !existing || existing.loading) historyStatus.set(entry.id, { loading: true });
      }
      renderHistory();
      await Promise.all(entries.map(async (entry) => {
        try {
          const data = await requestJson(`/api/transfers/${entry.id}/status`, {
            headers: { authorization: `Bearer ${entry.ownerToken}` },
            signal: controller.signal,
          });
          if (disposed || seq !== historySeq) return;
          historyStatus.set(entry.id, data);
        } catch (error) {
          if (disposed || seq !== historySeq || error?.name === 'AbortError') return;
          if (error?.status === 404) {
            historyEntries = historyEntries.filter((item) => item.id !== entry.id);
            persistTransfers();
            historyStatus.delete(entry.id);
          } else {
            historyStatus.set(entry.id, { error: error?.message || 'Statut indisponible.' });
          }
        }
      }));
      if (!disposed && seq === historySeq) renderHistory();
    }

    async function deleteTransfer(entry, button) {
      if (sending) {
        showToast('Attendez la fin de l’envoi en cours.');
        return;
      }
      if (!window.confirm('Supprimer définitivement ce transfert et tous ses fichiers ? Cette action est irréversible.')) return;
      button.disabled = true;
      setStatus(status, 'Suppression du transfert…');
      try {
        const response = await fetch(`/api/transfers/${encodeURIComponent(entry.id)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${entry.ownerToken}` },
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!response.ok && response.status !== 404) await readApi(response);
        historyEntries = historyEntries.filter((item) => item.id !== entry.id);
        persistTransfers();
        historyStatus.delete(entry.id);
        renderHistory();
        setStatus(status, 'Transfert supprimé : les fichiers ne sont plus accessibles.', 'success');
        showToast('Transfert supprimé');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Suppression impossible. Réessayez.', 'error');
        button.disabled = false;
      }
    }

    drop.addEventListener('dragover', (event) => {
      if (sending || !transferEnabled) return;
      event.preventDefault();
      drop.classList.add('is-dragover');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-dragover'));
    drop.addEventListener('drop', (event) => {
      drop.classList.remove('is-dragover');
      if (sending || !transferEnabled) return;
      event.preventDefault();
      if (event.dataTransfer?.files?.length) applyFiles(event.dataTransfer.files);
    });
    input.addEventListener('change', () => applyFiles(input.files));
    clearBtn.addEventListener('click', () => {
      if (sending) return;
      selectedFiles = [];
      input.value = '';
      renderSelection();
      setStatus(status, '');
    });
    selection.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ft-remove]');
      if (!button || sending) return;
      selectedFiles = selectedFiles.filter((_, index) => index !== Number(button.dataset.ftRemove));
      input.value = '';
      renderSelection();
      setStatus(status, '');
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (sending) return;
      if (!config || !transferEnabled) {
        setStatus(status, 'Le service de transfert n’est pas disponible pour le moment.', 'error');
        return;
      }
      if (!selectedFiles.length) {
        setStatus(status, 'Choisissez au moins un fichier à envoyer.', 'error');
        return;
      }
      const validationError = validateFiles(selectedFiles);
      if (validationError) {
        setStatus(status, validationError, 'error');
        return;
      }
      if (historyEntries.length >= MAX_STORED) {
        setStatus(status, `Ce navigateur conserve déjà ${MAX_STORED} transferts. Supprimez un ancien transfert dans la liste ci-dessous avant d’en créer un nouveau.`, 'error');
        return;
      }
      const passwordValue = password.value;
      const cfg = config.transfer;
      if (passwordValue && passwordValue.length < cfg.passwordMinLength) {
        setStatus(status, `Le mot de passe doit contenir au moins ${cfg.passwordMinLength} caractères (ou rester vide).`, 'error');
        password.focus();
        return;
      }
      if (passwordValue.length > cfg.passwordMaxLength) {
        setStatus(status, `Le mot de passe ne doit pas dépasser ${cfg.passwordMaxLength} caractères.`, 'error');
        password.focus();
        return;
      }

      const files = [...selectedFiles];
      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      const expiresIn = Number(expiry.value);
      setFormBusy(true);
      resultEl.hidden = true;
      resultEmpty.hidden = false;
      progress.hidden = false;
      setProgress(0, 'Création du transfert…', `${files.length} fichier${files.length > 1 ? 's' : ''} · ${formatFileSize(totalBytes)}`);
      setStatus(status, 'Transfert en cours de préparation…');

      let succeeded = false;
      try {
        const created = await requestJson('/api/transfers', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            expiresIn,
            password: passwordValue || undefined,
            hp: hp.value,
          }),
          signal: controller.signal,
        });
        partialTransfer = { id: created.id, token: created.ownerToken };
        let completedBytes = 0;

        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          if (disposed) throw abortError();
          const ratio = totalBytes ? completedBytes / totalBytes : index / files.length;
          setProgress(
            ratio * 100,
            `Envoi de « ${file.name} » (${index + 1}/${files.length})`,
            `${formatFileSize(completedBytes)} / ${formatFileSize(totalBytes)} envoyés`,
          );
          await uploadWithXhr(`/api/transfers/${created.id}/files`, file, created.ownerToken, (loaded) => {
            if (disposed) return;
            const overall = completedBytes + loaded;
            const percent = totalBytes ? (overall / totalBytes) * 100 : ((index + loaded / Math.max(1, file.size)) / files.length) * 100;
            setProgress(
              totalBytes ? percent : Math.min(99, percent),
              `Envoi de « ${file.name} » (${index + 1}/${files.length})`,
              `${formatFileSize(overall)} / ${formatFileSize(totalBytes)} envoyés`,
            );
          });
          completedBytes += file.size;
          setProgress(
            totalBytes ? (completedBytes / totalBytes) * 100 : 99,
            `Envoi de « ${file.name} » (${index + 1}/${files.length})`,
            `${formatFileSize(completedBytes)} / ${formatFileSize(totalBytes)} envoyés`,
          );
        }

        setProgress(99, 'Finalisation du lien de partage…', `${files.length} fichier${files.length > 1 ? 's' : ''} envoyé${files.length > 1 ? 's' : ''}`);
        const summary = await requestJson(`/api/transfers/${created.id}/complete`, {
          method: 'POST',
          headers: { authorization: `Bearer ${created.ownerToken}` },
          signal: controller.signal,
        });
        partialTransfer = null;
        succeeded = true;
        setProgress(100, 'Transfert terminé', `${formatFileSize(summary.totalSize)} envoyés · lien prêt`);
        const entry = {
          id: created.id,
          ownerToken: created.ownerToken,
          createdAt: summary.createdAt,
          expiresAt: summary.expiresAt,
        };
        historyEntries = [entry, ...historyEntries.filter((item) => item.id !== entry.id)].slice(0, MAX_STORED);
        persistTransfers();
        showResult(summary, { fileCount: summary.files.length, passwordProtected: summary.passwordProtected, files: summary.files });
        selectedFiles = [];
        input.value = '';
        password.value = '';
        renderSelection();
        setStatus(status, 'Transfert terminé : le lien est prêt à être partagé.', 'success');
        showToast('Transfert terminé');
        loadHistoryStatuses({ keepExisting: true });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        const message = error?.message || 'L’envoi a échoué.';
        if (partialTransfer) {
          const target = partialTransfer;
          partialTransfer = null;
          try {
            await fetch(`/api/transfers/${encodeURIComponent(target.id)}`, {
              method: 'DELETE',
              headers: { authorization: `Bearer ${target.token}` },
              credentials: 'same-origin',
              keepalive: true,
            });
          } catch {
            /* le transfert non finalisé sera nettoyé automatiquement après une heure */
          }
          setStatus(status, `${message} Le transfert partiel a été annulé.`, 'error');
        } else {
          setStatus(status, message, 'error');
        }
        progress.hidden = true;
      } finally {
        if (!disposed) {
          setFormBusy(false);
          if (succeeded) updateSendState();
        }
      }
    });

    historyEl.addEventListener('click', (event) => {
      const copyBtn = event.target.closest('[data-ft-history-copy]');
      if (copyBtn) {
        copyText(copyBtn.dataset.ftHistoryCopy || '', copyBtn);
        return;
      }
      if (event.target.closest('[data-ft="refresh-history-row"]')) {
        loadHistoryStatuses();
        return;
      }
      const deleteBtn = event.target.closest('[data-ft-history-delete]');
      if (deleteBtn) {
        const entry = historyEntries.find((item) => item.id === deleteBtn.dataset.ftHistoryDelete);
        if (entry) deleteTransfer(entry, deleteBtn);
      }
    });

    refreshBtn.addEventListener('click', () => {
      setStatus(status, 'Actualisation des transferts…');
      loadHistoryStatuses().then(() => {
        if (!disposed) setStatus(status, 'Liste des transferts actualisée.', 'success');
      });
    });

    (async () => {
      try {
        const data = await requestJson('/api/share/config', { signal: controller.signal });
        if (disposed) return;
        config = data;
        transferEnabled = Boolean(data?.transfer?.enabled);
        fillConfigUi();
        await loadHistoryStatuses();
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return;
        setLimits('Impossible de joindre le backend de partage. Vérifiez la connexion puis rouvrez l’outil. Aucun envoi ne sera simulé.', 'error');
        setStatus(status, 'Le backend de partage est injoignable. Vérifiez votre connexion puis rouvrez l’outil.', 'error');
        input.disabled = true;
        expiry.disabled = true;
        password.disabled = true;
        updateSendState();
        historyEl.innerHTML = '<div class="share-empty-row">Impossible de charger les transferts : le backend ne répond pas.</div>';
      }
    })();

    return () => {
      disposed = true;
      controller.abort();
      if (activeXhr) {
        try { activeXhr.abort(); } catch { /* ignoré */ }
      }
      if (partialTransfer) {
        const target = partialTransfer;
        partialTransfer = null;
        try {
          fetch(`/api/transfers/${encodeURIComponent(target.id)}`, {
            method: 'DELETE',
            headers: { authorization: `Bearer ${target.token}` },
            credentials: 'same-origin',
            keepalive: true,
          }).catch(() => {});
        } catch {
          /* ignoré : le nettoyage automatique prendra le relais */
        }
      }
    };
  },
};

/* ==========================================================================
   2. Link Shortener — raccourcisseur avec tableau de bord (D1)
   ========================================================================== */

const linkShortener = {
  id: 'link-shortener',
  title: 'Link Shortener',
  category: 'Partage et liens',
  icon: 'Link2',
  accent: 'yellow',
  description: 'Raccourcissez une adresse Web, personnalisez la fin du lien, obtenez un QR code et suivez les clics, visiteurs uniques, pays et statistiques quotidiennes.',
  keywords: ['link shortener', 'raccourcisseur', 'raccourcir', 'lien court', 'url courte', 'short link', 'qr code', 'statistiques', 'clics', 'redirection', 'lien'],
  render() {
    return `
      <div class="share-tool">
        <div class="share-limits" data-ls="limits" role="status" aria-live="polite">
          <span class="ai-spinner" aria-hidden="true"></span><span>Vérification des capacités réelles du serveur…</span>
        </div>
        <div class="tool-grid">
          <div class="tool-form">
            <form class="share-form" data-ls="form" novalidate>
              <div class="field">
                <label for="ls-url">Adresse longue à raccourcir</label>
                <input class="input" id="ls-url" data-ls="url" type="text" inputmode="url" placeholder="https://exemple.fr/une-adresse-tres-longue" autocomplete="url" spellcheck="false" disabled />
              </div>
              <div class="field">
                <label for="ls-alias">Fin personnalisée du lien <span class="hint">(facultatif)</span></label>
                <div class="share-alias">
                  <span class="share-alias__prefix" aria-hidden="true">/s/</span>
                  <input class="input" id="ls-alias" data-ls="alias" type="text" maxlength="32" placeholder="mon-lien" autocomplete="off" autocapitalize="none" spellcheck="false" disabled aria-describedby="ls-alias-hint" />
                </div>
                <p class="hint" id="ls-alias-hint">3 à 32 lettres minuscules, chiffres ou tirets. Laissez vide pour un code aléatoire de 8 caractères, difficile à deviner.</p>
              </div>
              <div class="field">
                <label for="ls-expiry">Date d’expiration <span class="hint">(facultative)</span></label>
                <div class="select-wrap">
                  <select class="select" id="ls-expiry" data-ls="expiry" disabled>
                    <option value="">Jamais (jusqu’à suppression)</option>
                    <option value="3600">1 heure</option>
                    <option value="86400">24 heures</option>
                    <option value="604800">7 jours</option>
                    <option value="2592000">30 jours</option>
                    <option value="7776000">90 jours</option>
                  </select>
                  ${icon('ChevronDown')}
                </div>
              </div>
              <div class="share-hp" aria-hidden="true">
                <label for="ls-website">Ne pas remplir ce champ</label>
                <input id="ls-website" data-ls="hp" type="text" tabindex="-1" autocomplete="off" />
              </div>
              <button type="submit" class="btn btn--ink btn--block" data-ls="submit" disabled>${icon('Link2')}<span>Raccourcir mon lien</span></button>
              <p class="plus-status" data-ls="status" role="status" aria-live="polite"></p>
            </form>
            <div class="note">${icon('ShieldCheck')}<p>Avant création, l’adresse est vérifiée : seules les URL http(s) publiques sont acceptées. Les adresses locales ou IP, les raccourcisseurs imbriqués et les liens directs vers des exécutables sont refusés. Les domaines signalés pour malwares sont bloqués via le filtre DNS Cloudflare 1.1.1.2 ; le filtrage anti-hameçonnage Safe Browsing s’ajoute si une clé est configurée sur le serveur.</p></div>
          </div>
          <aside class="result-card share-result" aria-live="polite">
            <div data-ls="result-empty">
              <div class="result-head"><span class="result-label">Votre lien court</span></div>
              <div class="share-empty-illustration">${icon('Link2')}</div>
              <h3 class="share-result__title">Un lien long, un lien net</h3>
              <p class="hint">Collez votre adresse, personnalisez éventuellement la fin et cliquez sur « Raccourcir mon lien ». Le lien court, son QR code et les statistiques s’affichent ici.</p>
              <div class="share-steps">
                <div><span>1</span><span>Le lien est créé et redirigé par le serveur Boussole.</span></div>
                <div><span>2</span><span>Partagez le lien court ou téléchargez son QR code.</span></div>
                <div><span>3</span><span>Suivez les clics et désactivez ou supprimez le lien à tout moment.</span></div>
              </div>
            </div>
            <div data-ls="result" hidden></div>
          </aside>
        </div>
        <section class="share-section" aria-labelledby="ls-dashboard-title">
          <div class="share-section__head">
            <div>
              <h3 id="ls-dashboard-title">Mes liens et statistiques</h3>
              <p class="hint">Les jetons de gestion restent dans ce navigateur : un autre appareil ne peut pas gérer vos liens sans ce navigateur (200 liens mémorisés au maximum).</p>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-ls="refresh">${icon('RefreshCw')}<span>Actualiser</span></button>
          </div>
          <div class="share-saved-list" data-ls="saved-list"></div>
          <div data-ls="dashboard"><div class="share-empty-row">Créez un lien pour voir son tableau de bord ici.</div></div>
        </section>
        <div class="note">${icon('ShieldCheck')}<p>Statistiques respectueuses de la vie privée : aucun cookie de suivi, aucune adresse IP ni aucun User-Agent n’est enregistré. Les clics sont agrégés par jour (UTC) ; les visiteurs uniques sont estimés sur 30 jours par une empreinte HMAC pseudonymisée (IP + navigateur) conservée 30 jours au maximum puis supprimée, et le pays approximatif vient uniquement de Cloudflare lorsqu’il est fourni. Les robots et aperçus de liens ne sont pas comptés.</p></div>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ls="${name}"]`);
    const controller = new AbortController();
    const form = q('form');
    const urlInput = q('url');
    const aliasInput = q('alias');
    const expirySelect = q('expiry');
    const hp = q('hp');
    const submitBtn = q('submit');
    const status = q('status');
    const limitsEl = q('limits');
    const resultEmpty = q('result-empty');
    const resultEl = q('result');
    const savedListEl = q('saved-list');
    const dashboardEl = q('dashboard');
    const refreshBtn = q('refresh');

    let disposed = false;
    let config = null;
    let linksEnabled = false;
    let submitting = false;
    let saved = readStore(LINKS_KEY)
      .filter((entry) => entry && typeof entry.slug === 'string' && typeof entry.manageToken === 'string')
      .map((entry) => ({
        ...entry,
        shortUrl: entry.shortUrl || `${window.location.origin}/s/${entry.slug}`,
      }))
      .slice(0, MAX_STORED);
    let selectedSlug = null;
    let selectedEntry = null;
    let selectedDashboard = null;
    let dashboardSeq = 0;
    let currentResult = null;

    const persistLinks = () => writeStore(LINKS_KEY, saved.slice(0, MAX_STORED));
    const findEntry = (slug) => saved.find((entry) => entry.slug === slug) || null;

    function setLimits(message, tone = '') {
      limitsEl.innerHTML = `${tone === 'error' ? icon('CircleAlert') : icon('Server')}<span>${message}</span>`;
      if (tone) limitsEl.dataset.tone = tone;
      else delete limitsEl.dataset.tone;
    }

    function updateSubmit() {
      submitBtn.disabled = submitting || !config || !linksEnabled;
    }

    function fillConfigUi() {
      const cfg = config.links;
      if (!linksEnabled) {
        setLimits('Service indisponible : le backend des liens courts n’est pas connecté sur cet hébergement. Aucun lien ne sera simulé.', 'error');
        setStatus(status, 'Le backend du raccourcisseur n’est pas disponible. Réessayez plus tard.', 'error');
        urlInput.disabled = true;
        aliasInput.disabled = true;
        expirySelect.disabled = true;
        updateSubmit();
        return;
      }
      setLimits(
        `<strong>Service connecté :</strong> ${cfg.maxPerHour} liens par heure et ${cfg.maxPerDay} par jour et par connexion · adresses jusqu’à ${cfg.maxUrlLength} caractères · statistiques sur ${cfg.statsDays} jours, visiteurs uniques estimés sur ${cfg.visitorRetentionDays || 30} jours.`,
        'success',
      );
      urlInput.maxLength = cfg.maxUrlLength;
      aliasInput.minLength = cfg.aliasMinLength;
      aliasInput.maxLength = cfg.aliasMaxLength;
      const current = expirySelect.value;
      expirySelect.innerHTML = (cfg.expiryOptions || [null, 3600, 86400, 604800, 2592000, 7776000])
        .map((seconds) => {
          const value = seconds === null || seconds === undefined ? '' : String(seconds);
          return `<option value="${value}">${escapeHtml(LINK_EXPIRY_LABELS[value] || `${value} s`)}</option>`;
        })
        .join('');
      expirySelect.value = Array.from(expirySelect.options).some((option) => option.value === current) ? current : '';
      urlInput.disabled = false;
      aliasInput.disabled = false;
      expirySelect.disabled = false;
      updateSubmit();
    }

    function renderSavedList() {
      if (!saved.length) {
        savedListEl.innerHTML = '';
        return;
      }
      savedListEl.innerHTML = saved.map((entry) => {
        const active = entry.slug === selectedSlug;
        return `<button type="button" class="share-saved-item${active ? ' is-active' : ''}" data-ls-select="${escapeHtml(entry.slug)}" aria-pressed="${active}">
          <span class="share-saved-item__main">
            <strong>/s/${escapeHtml(entry.slug)}</strong>
            <small>${escapeHtml(hostOf(entry.targetUrl) || 'Destination enregistrée sur le serveur')}${entry.createdAt ? ` · ${escapeHtml(formatDateTime(entry.createdAt))}` : ''}</small>
          </span>
          ${icon('ChevronRight')}
        </button>`;
      }).join('');
    }

    function showResult(created) {
      currentResult = created;
      resultEmpty.hidden = true;
      resultEl.hidden = false;
      resultEl.innerHTML = `
        <div class="result-head"><span class="result-label">Votre lien court</span></div>
        <div class="share-success-badge">${icon('Check')}<span>Lien créé</span></div>
        <div class="share-link-box">
          <input class="input" data-ls="short-url" type="text" readonly value="${escapeHtml(created.shortUrl)}" aria-label="Lien court généré" />
          <button type="button" class="btn btn--ink btn--sm" data-ls-result-action="copy">${icon('Copy')}<span>Copier</span></button>
        </div>
        <p class="hint" data-ls="expiry-note" style="margin:8px 0 0"></p>
        <div class="share-qr">
          <canvas data-ls="qr" width="240" height="240" role="img" aria-label="QR code du lien court"></canvas>
          <p class="hint" style="margin:0;text-align:center">Scannez ce QR code pour ouvrir la destination.</p>
        </div>
        <div class="plus-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-ls-result-action="download-qr">${icon('Download')}<span>Télécharger le QR code</span></button>
          <button type="button" class="btn btn--yellow btn--sm" data-ls-result-action="new">${icon('Plus')}<span>Nouveau lien</span></button>
        </div>`;
      q('expiry-note').textContent = created.expiresAt
        ? `Expire le ${formatDateTime(created.expiresAt)}. Après cette date, le lien affiche une page « expiré ».`
        : 'Sans date d’expiration : le lien reste actif jusqu’à sa désactivation ou sa suppression.';
      const shortInput = q('short-url');
      shortInput.addEventListener('focus', () => shortInput.select());
      if (!drawQr(q('qr'), created.shortUrl, 240)) {
        const wrap = resultEl.querySelector('.share-qr');
        if (wrap) wrap.hidden = true;
      }
    }

    function resetResult() {
      currentResult = null;
      resultEl.hidden = true;
      resultEl.innerHTML = '';
      resultEmpty.hidden = false;
    }

    function renderEmptyDashboard(message = 'Créez un lien pour voir son tableau de bord ici.') {
      dashboardEl.innerHTML = `<div class="share-empty-row">${escapeHtml(message)}</div>`;
    }

    function renderDashboard(entry, dash) {
      const statusInfo = {
        active: { label: 'Actif', cls: 'plus-chip--ok' },
        disabled: { label: 'Désactivé', cls: 'plus-chip--bad' },
        expired: { label: 'Expiré', cls: 'plus-chip--bad' },
      }[dash.status] || { label: dash.status, cls: '' };
      const maxClicks = Math.max(1, ...dash.daily.map((day) => Number(day.clicks) || 0));
      const total30 = dash.daily.reduce((sum, day) => sum + (Number(day.clicks) || 0), 0);
      const bars = dash.daily.map((day, index) => {
        const clicks = Number(day.clicks) || 0;
        const height = clicks ? Math.max(5, Math.round((clicks / maxClicks) * 100)) : 0;
        const label = `${longDate(day.date)} : ${clicks} clic${clicks > 1 ? 's' : ''}`;
        const showLabel = index === 0 || index === dash.daily.length - 1 || index % 5 === 0;
        return `<div class="share-bar" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
          <div class="share-bar__track"><span class="share-bar__fill" style="height:${height}%"></span></div>
          <span class="share-bar__label">${showLabel ? escapeHtml(dayShort(day.date)) : ''}</span>
        </div>`;
      }).join('');
      const dailyRows = [...dash.daily].reverse().map((day) => `<tr><td>${escapeHtml(longDate(day.date))}</td><td>${Number(day.clicks) || 0}</td></tr>`).join('');
      const countriesHtml = dash.countries.length
        ? `<div class="plus-chips">${dash.countries.map((country) => `<span class="plus-chip plus-chip--info">${escapeHtml(countryLabel(country.code))} · ${Number(country.clicks) || 0} clic${Number(country.clicks) > 1 ? 's' : ''}</span>`).join('')}</div>`
        : `<p class="hint" style="margin:0">${dash.clicks > 0 ? 'Pays indisponibles pour ces clics : l’environnement d’exécution n’a pas fourni de pays approximatif.' : 'Aucun clic pour l’instant : aucune donnée de pays n’est enregistrée.'}</p>`;
      const canToggle = dash.status === 'active' || dash.status === 'disabled';
      const toggleAction = dash.status === 'disabled' ? 'enable' : 'disable';
      const toggleLabel = dash.status === 'disabled' ? 'Réactiver le lien' : 'Désactiver le lien';
      const disabledNote = dash.status === 'disabled'
        ? `<p class="note note--error" style="margin:0">Ce lien est désactivé : les visiteurs voient une page « lien désactivé » au lieu d’être redirigés.</p>`
        : dash.status === 'expired'
          ? `<p class="note note--error" style="margin:0">Ce lien est expiré depuis le ${escapeHtml(formatDateTime(dash.expiresAt))}. Il ne redirige plus et ne peut plus être réactivé.</p>`
          : '';
      dashboardEl.innerHTML = `
        <div class="share-dash">
          <div class="share-dash__top">
            <div>
              <div class="share-dash__url">${escapeHtml(dash.shortUrl)}</div>
              <div class="share-dash__target">Destination : <a href="${escapeHtml(dash.targetUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(dash.targetUrl)}</a></div>
            </div>
            <span class="plus-chip ${statusInfo.cls}">${escapeHtml(statusInfo.label)}</span>
          </div>
          ${disabledNote}
          <div class="share-dash-actions">
            <button type="button" class="btn btn--ink btn--sm" data-ls-copy="${escapeHtml(dash.shortUrl)}">${icon('Copy')}<span>Copier le lien</span></button>
            <a class="btn btn--ghost btn--sm" href="${escapeHtml(dash.shortUrl)}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Ouvrir</span></a>
            ${canToggle ? `<button type="button" class="btn btn--ghost btn--sm" data-ls-action="${toggleAction}">${icon(toggleAction === 'disable' ? 'Ban' : 'RefreshCw')}<span>${toggleLabel}</span></button>` : ''}
            <button type="button" class="btn btn--ghost btn--sm share-btn-danger" data-ls-action="delete">${icon('Trash2')}<span>Supprimer</span></button>
          </div>
          <div class="plus-cards share-stat-cards">
            <div class="plus-card"><span>Clics totaux</span><strong>${Number(dash.clicks) || 0}</strong></div>
            <div class="plus-card"><span>Visiteurs uniques estimés (30 j)</span><strong>${Number(dash.uniqueClicks) || 0}</strong></div>
            <div class="plus-card"><span>Dernier clic</span><strong>${dash.lastClickAt ? escapeHtml(formatDateTime(dash.lastClickAt)) : 'Aucun'}</strong></div>
            <div class="plus-card"><span>Créé le</span><strong>${escapeHtml(formatDateTime(dash.createdAt))}</strong></div>
            <div class="plus-card"><span>Expiration</span><strong>${dash.expiresAt ? escapeHtml(formatDateTime(dash.expiresAt)) : 'Jamais'}</strong></div>
            <div class="plus-card"><span>Clics sur 30 jours</span><strong>${total30}</strong></div>
          </div>
          <p class="hint" style="margin:0">Visiteurs uniques estimés sur 30 jours : sans cookie, via une empreinte HMAC pseudonymisée (IP + navigateur) conservée 30 jours au maximum puis supprimée. Les robots et aperçus de liens ne sont pas comptés ; aucune IP ni aucun User-Agent n’est enregistré.</p>
          <div>
            <div class="share-section__head" style="margin-bottom:6px"><div><h4 style="margin:0;font-size:14px">Clics par jour (30 derniers jours, UTC)</h4></div></div>
            <div class="share-chart-wrap">
              <div class="share-chart" role="img" aria-label="Graphique des clics quotidiens sur 30 jours : ${total30} clic${total30 > 1 ? 's' : ''} au total.">${bars}</div>
            </div>
            <details class="share-details" style="margin-top:8px">
              <summary>Voir les valeurs jour par jour</summary>
              <div class="plus-table-scroll" style="margin-top:6px;max-height:220px;overflow:auto">
                <table class="data-table"><thead><tr><th>Jour (UTC)</th><th>Clics</th></tr></thead><tbody>${dailyRows}</tbody></table>
              </div>
            </details>
          </div>
          <div>
            <h4 style="margin:0 0 6px;font-size:14px">Pays approximatifs des visiteurs</h4>
            ${countriesHtml}
            <p class="hint" style="margin:6px 0 0">Pays fourni par Cloudflare (code pays seulement, sans position précise) et conservé sous forme agrégée.</p>
          </div>
          <div class="share-dash__qr">
            <canvas data-ls="dash-qr" width="160" height="160" role="img" aria-label="QR code du lien court ${escapeHtml(dash.slug)}"></canvas>
            <div style="flex:1 1 160px;min-width:0">
              <p style="margin:0 0 8px;color:var(--ink);font-size:13px;font-weight:700">QR code du lien court</p>
              <button type="button" class="btn btn--ghost btn--sm" data-ls-action="download-qr">${icon('Download')}<span>Télécharger le QR code</span></button>
            </div>
          </div>
        </div>`;
      const qrCanvas = dashboardEl.querySelector('[data-ls="dash-qr"]');
      if (qrCanvas && !drawQr(qrCanvas, dash.shortUrl, 160)) {
        const wrap = qrCanvas.closest('.share-dash__qr');
        if (wrap) wrap.hidden = true;
      }
    }

    function showDashboardError(message, entry = null) {
      const canRemove = Boolean(entry);
      dashboardEl.innerHTML = `<div class="share-dash">
        <p class="note note--error" style="margin:0">${escapeHtml(message)}</p>
        <div class="share-dash-actions">
          ${canRemove ? `<button type="button" class="btn btn--ghost btn--sm" data-ls-action="retry">${icon('RefreshCw')}<span>Réessayer</span></button>` : ''}
          <button type="button" class="btn btn--ghost btn--sm share-btn-danger" data-ls-action="remove-local" data-ls-slug="${escapeHtml(entry?.slug || '')}">${icon('Trash2')}<span>Retirer de ce navigateur</span></button>
        </div>
      </div>`;
    }

    async function loadDashboard(entry) {
      const seq = (dashboardSeq += 1);
      selectedSlug = entry.slug;
      selectedEntry = entry;
      selectedDashboard = null;
      dashboardEl.innerHTML = `<div class="share-empty-row"><span class="ai-spinner" aria-hidden="true"></span> Chargement du tableau de bord de /s/${escapeHtml(entry.slug)}…</div>`;
      try {
        const dash = await requestJson(`/api/links/${encodeURIComponent(entry.slug)}`, {
          headers: { authorization: `Bearer ${entry.manageToken}` },
          signal: controller.signal,
        });
        if (disposed || seq !== dashboardSeq) return;
        selectedDashboard = dash;
        renderDashboard(entry, dash);
      } catch (error) {
        if (disposed || seq !== dashboardSeq || error?.name === 'AbortError') return;
        if (error?.status === 404) {
          showDashboardError('Ce lien est introuvable ou a été supprimé. Vous pouvez retirer cette entrée de ce navigateur.', entry);
        } else if (error?.status === 403 || error?.status === 401) {
          showDashboardError('Le jeton de gestion de ce lien n’est pas valide dans ce navigateur. Retirez l’entrée ou recréez un lien.', entry);
        } else {
          showDashboardError(error?.message || 'Impossible de charger le tableau de bord.', entry);
        }
      }
    }

    function removeLocalEntry(slug) {
      saved = saved.filter((entry) => entry.slug !== slug);
      persistLinks();
      if (selectedSlug === slug) {
        selectedSlug = null;
        selectedEntry = null;
        selectedDashboard = null;
      }
      renderSavedList();
      if (saved.length) {
        loadDashboard(saved[0]);
      } else {
        renderEmptyDashboard();
      }
    }

    async function toggleLink(entry, action, button) {
      button.disabled = true;
      setStatus(status, action === 'disable' ? 'Désactivation du lien…' : 'Réactivation du lien…');
      try {
        const dash = await requestJson(`/api/links/${encodeURIComponent(entry.slug)}`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${entry.manageToken}`,
          },
          body: JSON.stringify({ action }),
          signal: controller.signal,
        });
        if (disposed) return;
        selectedDashboard = dash;
        renderDashboard(entry, dash);
        setStatus(status, action === 'disable' ? 'Lien désactivé : les visiteurs voient une page claire au lieu d’être redirigés.' : 'Lien réactivé : les redirections fonctionnent de nouveau.', 'success');
        showToast(action === 'disable' ? 'Lien désactivé' : 'Lien réactivé');
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return;
        if (error?.status === 404) {
          showDashboardError('Ce lien est introuvable ou a été supprimé.', entry);
        } else {
          setStatus(status, error?.message || 'Modification impossible. Réessayez.', 'error');
          button.disabled = false;
        }
      }
    }

    async function deleteLink(entry, button) {
      if (!window.confirm('Supprimer définitivement ce lien court et ses statistiques ? Cette action est irréversible.')) return;
      button.disabled = true;
      setStatus(status, 'Suppression du lien…');
      try {
        const response = await fetch(`/api/links/${encodeURIComponent(entry.slug)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${entry.manageToken}` },
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!response.ok && response.status !== 404) await readApi(response);
        if (disposed) return;
        if (currentResult?.slug === entry.slug) resetResult();
        removeLocalEntry(entry.slug);
        setStatus(status, 'Lien supprimé : il ne redirige plus et ses statistiques sont effacées.', 'success');
        showToast('Lien supprimé');
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Suppression impossible. Réessayez.', 'error');
        button.disabled = false;
      }
    }

    function downloadQrFrom(canvas, filename) {
      if (!canvas) return;
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('Téléchargement du QR code impossible.');
          return;
        }
        downloadBlob(filename, blob);
        showToast('QR code téléchargé');
      }, 'image/png');
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitting) return;
      if (!config || !linksEnabled) {
        setStatus(status, 'Le service de raccourcissement n’est pas disponible pour le moment.', 'error');
        return;
      }
      const rawUrl = urlInput.value.trim();
      if (!rawUrl) {
        setStatus(status, 'Collez une adresse Web à raccourcir.', 'error');
        urlInput.focus();
        return;
      }
      const alias = aliasInput.value.trim().toLowerCase();
      if (saved.length >= MAX_STORED) {
        setStatus(status, `Ce navigateur conserve déjà ${MAX_STORED} liens. Supprimez un ancien lien dans la liste ci-dessous avant d’en créer un nouveau.`, 'error');
        return;
      }
      submitting = true;
      updateSubmit();
      setStatus(status, 'Vérification de l’adresse et création du lien…');
      try {
        const created = await requestJson('/api/links', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            url: rawUrl,
            alias: alias || undefined,
            expiresIn: expirySelect.value ? Number(expirySelect.value) : null,
            hp: hp.value,
          }),
          signal: controller.signal,
        });
        if (disposed) return;
        const entry = {
          slug: created.slug,
          manageToken: created.manageToken,
          shortUrl: created.shortUrl,
          targetUrl: created.targetUrl,
          createdAt: created.createdAt,
          expiresAt: created.expiresAt,
        };
        saved = [entry, ...saved.filter((item) => item.slug !== entry.slug)].slice(0, MAX_STORED);
        persistLinks();
        selectedSlug = entry.slug;
        selectedEntry = entry;
        showResult(created);
        urlInput.value = '';
        aliasInput.value = '';
        hp.value = '';
        expirySelect.value = '';
        renderSavedList();
        setStatus(status, 'Lien court créé. Le tableau de bord est affiché ci-dessous.', 'success');
        showToast('Lien court créé');
        loadDashboard(entry);
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Création du lien impossible. Réessayez.', 'error');
        if (error?.code === 'invalid_alias' || error?.code === 'alias_taken') aliasInput.focus();
        else urlInput.focus();
      } finally {
        submitting = false;
        if (!disposed) updateSubmit();
      }
    });

    aliasInput.addEventListener('input', () => {
      const cleaned = aliasInput.value.toLowerCase().replace(/\s+/g, '-');
      if (cleaned !== aliasInput.value) aliasInput.value = cleaned;
    });

    resultEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ls-result-action]');
      if (!button || !currentResult) return;
      const action = button.dataset.lsResultAction;
      if (action === 'copy') {
        copyText(currentResult.shortUrl, button);
      } else if (action === 'download-qr') {
        downloadQrFrom(q('qr'), `boussole-qr-${currentResult.slug}.png`);
      } else if (action === 'new') {
        resetResult();
        urlInput.focus();
      }
    });

    savedListEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ls-select]');
      if (!button) return;
      const entry = findEntry(button.dataset.lsSelect);
      if (!entry) return;
      renderSavedList();
      loadDashboard(entry);
    });

    dashboardEl.addEventListener('click', (event) => {
      const copyBtn = event.target.closest('[data-ls-copy]');
      if (copyBtn) {
        copyText(copyBtn.dataset.lsCopy || '', copyBtn);
        return;
      }
      const button = event.target.closest('[data-ls-action]');
      if (!button) return;
      const action = button.dataset.lsAction;
      const entry = selectedEntry;
      if (action === 'retry' && entry) {
        loadDashboard(entry);
      } else if (action === 'remove-local') {
        removeLocalEntry(button.dataset.lsSlug || selectedSlug || '');
      } else if (action === 'disable' || action === 'enable') {
        if (entry) toggleLink(entry, action, button);
      } else if (action === 'delete') {
        if (entry) deleteLink(entry, button);
      } else if (action === 'download-qr') {
        const canvas = dashboardEl.querySelector('[data-ls="dash-qr"]');
        const slug = selectedDashboard?.slug || (entry && entry.slug) || 'lien';
        downloadQrFrom(canvas, `boussole-qr-${slug}.png`);
      }
    });

    refreshBtn.addEventListener('click', () => {
      if (!selectedEntry) {
        renderSavedList();
        setStatus(status, 'Aucun lien sélectionné à actualiser.', '');
        return;
      }
      setStatus(status, 'Actualisation du tableau de bord…');
      loadDashboard(selectedEntry).then(() => {
        if (!disposed && selectedDashboard) setStatus(status, 'Tableau de bord actualisé.', 'success');
      });
    });

    (async () => {
      try {
        const data = await requestJson('/api/share/config', { signal: controller.signal });
        if (disposed) return;
        config = data;
        linksEnabled = Boolean(data?.links?.enabled);
        fillConfigUi();
        renderSavedList();
        if (linksEnabled && saved.length) {
          selectedSlug = saved[0].slug;
          selectedEntry = saved[0];
          renderSavedList();
          loadDashboard(saved[0]);
        } else if (!linksEnabled) {
          renderEmptyDashboard('Le backend des liens courts n’est pas connecté sur cet hébergement.');
        }
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return;
        limitsEl.innerHTML = `${icon('CircleAlert')}<span>Impossible de joindre le backend de partage. Vérifiez la connexion puis rouvrez l’outil. Aucun lien ne sera simulé.</span>`;
        limitsEl.dataset.tone = 'error';
        setStatus(status, 'Le backend de partage est injoignable. Vérifiez votre connexion puis rouvrez l’outil.', 'error');
        urlInput.disabled = true;
        aliasInput.disabled = true;
        expirySelect.disabled = true;
        updateSubmit();
        renderEmptyDashboard('Impossible de charger les liens : le backend ne répond pas.');
      }
    })();

    return () => {
      disposed = true;
      controller.abort();
    };
  },
};

export const shareTools = [fileTransfer, linkShortener];
