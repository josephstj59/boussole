import './securite-fichiers.css';
import './lock-universal.css';
import { icon, escapeHtml, showToast, copyText, formatFileSize } from '../lib/ui.js';
import { downloadBlob } from '../lib/toolkit.js';
import { passwordStrength, isPdfBytes, isZipBytes, isSecureContainer, MAX_FILE_BYTES } from '../lib/securefile.js';
import { isOleCompound } from '../lib/ooxml-crypto.js';
import {
  MAX_UNIVERSAL_FILES,
  MAX_UNIVERSAL_TOTAL_BYTES,
  planUniversalProtection,
  protectUniversalFiles,
  unlockUniversalFile,
  validateNewPassword,
} from '../lib/universal-lock.js';

/* ------------------------------------------------------------------ */
/*  Fragments HTML                                                     */
/* ------------------------------------------------------------------ */

function localBadge() {
  return `<span class="sec-localbadge">${icon('ShieldCheck')}<span>100 % local</span></span>`;
}

function emptyResultHTML(title, text, iconName = 'ShieldCheck') {
  return `<div class="sec-empty">${icon(iconName)}<strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div>`;
}

function busyResultHTML(title = 'Traitement en cours…') {
  return `<div class="sec-empty sec-empty--busy">${icon('LoaderCircle')}<strong>${escapeHtml(title)}</strong><p>Le fichier reste sur votre appareil et n’est jamais envoyé.</p></div>`;
}

function successAlertHTML(title, message) {
  return `<div class="sec-alert sec-alert--success" role="status">${icon('CircleCheck')}<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div></div>`;
}

function errorAlertHTML(message, title = 'Action impossible') {
  return `<div class="sec-alert sec-alert--error" role="alert">${icon('CircleAlert')}<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div></div>`;
}

function infoAlertHTML(message, title = 'À savoir') {
  return `<div class="sec-alert sec-alert--info">${icon('Info')}<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div></div>`;
}

function detailsHTML(rows) {
  const items = (rows || []).filter(Boolean);
  if (!items.length) return '';
  return `<dl class="sec-details">${items
    .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd></div>`)
    .join('')}</dl>`;
}

function fileCardHTML(name, meta = '') {
  return `<div class="sec-filecard">${icon('FileCheck')}<div><strong>${escapeHtml(name)}</strong>${
    meta ? `<small>${escapeHtml(meta)}</small>` : ''
  }</div></div>`;
}

function dropZoneHTML({ id, multiple = false, label, hint }) {
  return `<div class="field sec-dropfield">
    <label class="file-drop sec-drop" for="${id}">
      <span class="file-drop__icon">${icon('FileUp')}</span>
      <strong>${escapeHtml(label)}</strong>
      <small>${escapeHtml(hint)}</small>
      <input type="file" id="${id}" data-drop-input${multiple ? ' multiple' : ''} />
    </label>
    <div class="sec-selection" data-selection hidden></div>
  </div>`;
}

function passwordMeterHTML() {
  return `<div class="sec-meter" data-pw-meter hidden>
    <div class="sec-meter__bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <span class="sec-meter__label" data-pw-label></span>
  </div>`;
}

function protectPasswordHTML() {
  return `<div class="sec-passgroup" data-pwgroup>
    <div class="field sec-pass-field"><label for="lmf-pw">Mot de passe</label><div class="sec-pass">
      <input type="password" id="lmf-pw" data-pw="main" autocomplete="new-password" spellcheck="false" placeholder="Au moins 8 caractères" />
      <button type="button" class="sec-pass__toggle" data-pw-toggle="main" aria-label="Afficher le mot de passe">${icon('Eye')}</button>
    </div>${passwordMeterHTML()}</div>
    <div class="field sec-pass-field"><label for="lmf-pw-confirm">Confirmer le mot de passe</label><div class="sec-pass">
      <input type="password" id="lmf-pw-confirm" data-pw="confirm" autocomplete="new-password" spellcheck="false" placeholder="Saisissez-le à nouveau" />
      <button type="button" class="sec-pass__toggle" data-pw-toggle="confirm" aria-label="Afficher la confirmation">${icon('Eye')}</button>
    </div></div>
  </div>`;
}

function unlockPasswordHTML() {
  return `<div data-pwgroup>
    <div class="field sec-pass-field"><label for="lmf-unlock-pw">Mot de passe du fichier</label><div class="sec-pass">
      <input type="password" id="lmf-unlock-pw" data-pw="main" autocomplete="current-password" spellcheck="false" placeholder="Saisissez le mot de passe de protection" />
      <button type="button" class="sec-pass__toggle" data-pw-toggle="main" aria-label="Afficher le mot de passe">${icon('Eye')}</button>
    </div></div>
  </div>`;
}

function progressHTML(scope) {
  return `<div class="lmf-progress" data-progress="${scope}" hidden>
    <div class="lmf-progress__head"><span data-progress-label>Traitement en cours…</span><strong data-progress-percent>0 %</strong></div>
    <div class="lmf-progress__track" role="progressbar" aria-label="Progression du traitement" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <span class="lmf-progress__bar" data-progress-bar></span>
    </div>
  </div>`;
}

function submitButtonHTML(label, iconName) {
  return `<button type="submit" class="btn btn--ink btn--block" data-submit>${icon(iconName)}<span>${escapeHtml(label)}</span></button>`;
}

function statusHTML() {
  return `<p class="file-status sec-status" data-status role="status" aria-live="polite"></p>`;
}

function resultCardHTML({ label, emptyTitle, emptyText, emptyIcon }) {
  return `<aside class="result-card file-result sec-result" aria-live="polite">
    <div class="result-head"><span class="result-label">${escapeHtml(label)}</span>${localBadge()}</div>
    <div data-result>${emptyResultHTML(emptyTitle, emptyText, emptyIcon)}</div>
  </aside>`;
}

/* ------------------------------------------------------------------ */
/*  Liaisons génériques                                                */
/* ------------------------------------------------------------------ */

function bindPasswords(root) {
  const group = root.querySelector('[data-pwgroup]') || root;
  if (!group.querySelector('[data-pw]')) return { clear() {}, values: () => ({ pw: '', confirm: '' }) };
  const main = group.querySelector('[data-pw="main"]');
  const confirmInput = group.querySelector('[data-pw="confirm"]');
  const meter = group.querySelector('[data-pw-meter]');
  const label = group.querySelector('[data-pw-label]');

  function clear() {
    group.querySelectorAll('[data-pw]').forEach((input) => {
      input.value = '';
      input.type = 'password';
    });
    group.querySelectorAll('[data-pw-toggle]').forEach((toggle) => {
      toggle.innerHTML = icon('Eye');
      toggle.setAttribute('aria-label', 'Afficher le mot de passe');
    });
    if (meter) meter.hidden = true;
    if (label) label.textContent = '';
  }

  group.querySelectorAll('[data-pw-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const input = group.querySelector(`[data-pw="${toggle.dataset.pwToggle}"]`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.innerHTML = icon(show ? 'EyeOff' : 'Eye');
      toggle.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    });
  });

  if (main && meter && label) {
    main.addEventListener('input', () => {
      const value = main.value;
      if (!value) {
        meter.hidden = true;
        label.textContent = '';
        return;
      }
      const result = passwordStrength(value);
      meter.hidden = false;
      meter.dataset.score = String(result.score);
      label.textContent = result.label;
      label.title = result.hints?.join(' ') || '';
      label.style.color = `var(--sec-meter-${result.score})`;
    });
  }

  return {
    clear,
    values: () => ({ pw: main?.value || '', confirm: confirmInput?.value || '' }),
  };
}

function bindDrop(root, { multiple = false, onChange = () => {} }) {
  const label = root.querySelector('.sec-drop');
  const input = root.querySelector('[data-drop-input]');
  const selection = root.querySelector('[data-selection]');
  if (!label || !input || !selection) return { files: () => [], clear() {}, setDisabled() {} };
  let files = [];
  let locked = false;

  function renderSelection() {
    if (!files.length) {
      selection.hidden = true;
      selection.innerHTML = '';
      label.classList.remove('has-file');
      return;
    }
    label.classList.add('has-file');
    selection.hidden = false;
    if (!multiple && files.length === 1) {
      const file = files[0];
      selection.innerHTML = `<div class="sec-filechip">${icon('FileCheck')}<div><strong>${escapeHtml(file.name)}</strong><small>${escapeHtml(
        formatFileSize(file.size),
      )}</small></div><button type="button" class="btn btn--ghost btn--sm" data-clear-files>${icon('X')}<span>Retirer</span></button></div>`;
      return;
    }
    const total = files.reduce((sum, file) => sum + file.size, 0);
    const rows = files
      .map(
        (file, index) =>
          `<li><span class="sec-filelist__name">${icon('FileText')}<span>${escapeHtml(file.name)}</span></span><small>${escapeHtml(
            formatFileSize(file.size),
          )}</small><button type="button" class="sec-iconbtn" data-remove-file="${index}" aria-label="Retirer ${escapeHtml(file.name)}">${icon('X')}</button></li>`,
      )
      .join('');
    selection.innerHTML = `<div class="sec-selection__head"><strong>${files.length} fichier${files.length > 1 ? 's' : ''}</strong><span>${escapeHtml(
      formatFileSize(total),
    )}</span></div><ul class="sec-filelist">${rows}</ul><div class="sec-selection__foot"><button type="button" class="btn btn--ghost btn--sm" data-clear-files>${icon(
      'Trash2',
    )}<span>Tout retirer</span></button></div>`;
  }

  function setFiles(list) {
    if (locked) return;
    let next = Array.from(list || []);
    if (!multiple) next = next.slice(0, 1);
    if (multiple) {
      const seen = new Set();
      next = next.filter((file) => {
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    files = next;
    try {
      const transfer = new DataTransfer();
      files.forEach((file) => transfer.items.add(file));
      input.files = transfer.files;
    } catch {
      /* certains navigateurs ne permettent pas de réassigner input.files */
    }
    renderSelection();
    onChange(files, '');
  }

  input.addEventListener('change', () => {
    if (!locked && input.files?.length) setFiles(input.files);
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    label.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      label.classList.add('is-dragging');
    });
  });
  ['dragleave', 'dragend'].forEach((eventName) => {
    label.addEventListener(eventName, (event) => {
      event.preventDefault();
      label.classList.remove('is-dragging');
    });
  });
  label.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    label.classList.remove('is-dragging');
    if (!locked && event.dataTransfer?.files?.length) setFiles(event.dataTransfer.files);
  });

  selection.addEventListener('click', (event) => {
    if (locked) return;
    const clearBtn = event.target.closest('[data-clear-files]');
    if (clearBtn) {
      files = [];
      try {
        input.value = '';
      } catch {
        /* ignoré */
      }
      renderSelection();
      onChange(files, '');
      return;
    }
    const removeBtn = event.target.closest('[data-remove-file]');
    if (removeBtn) {
      const index = Number(removeBtn.dataset.removeFile);
      if (Number.isInteger(index)) {
        const next = files.slice();
        next.splice(index, 1);
        if (next.length) setFiles(next);
        else {
          files = [];
          try {
            input.value = '';
          } catch {
            /* ignoré */
          }
          renderSelection();
          onChange(files, '');
        }
      }
    }
  });

  return {
    files: () => files,
    clear() {
      files = [];
      try {
        input.value = '';
      } catch {
        /* ignoré */
      }
      renderSelection();
    },
    setDisabled(disabled) {
      locked = Boolean(disabled);
      input.disabled = locked;
      label.classList.remove('is-dragging');
      label.classList.toggle('is-disabled', locked);
    },
  };
}

function setBusy(root, busy, label = 'Traitement…') {
  const button = root.querySelector('[data-submit]');
  if (!button) return;
  if (!button.dataset.idleHtml) button.dataset.idleHtml = button.innerHTML;
  button.disabled = busy;
  button.innerHTML = busy ? `${icon('LoaderCircle', 'sec-spin')}<span>${escapeHtml(label)}</span>` : button.dataset.idleHtml;
}

function setStatus(root, message, tone = '') {
  const element = root.querySelector('[data-status]');
  if (!element) return;
  element.textContent = message || '';
  if (tone) element.dataset.tone = tone;
  else delete element.dataset.tone;
}

function makeProgress(root, scope) {
  const wrap = root.querySelector(`[data-progress="${scope}"]`);
  const bar = wrap?.querySelector('[data-progress-bar]');
  const track = wrap?.querySelector('[role="progressbar"]');
  const labelEl = wrap?.querySelector('[data-progress-label]');
  const percentEl = wrap?.querySelector('[data-progress-percent]');
  let current = 0;

  function update(fraction, label = '') {
    if (!wrap) return;
    const value = Math.max(0, Math.min(1, Number.isFinite(Number(fraction)) ? Number(fraction) : 0));
    current = Math.max(current, value);
    const percent = Math.round(current * 100);
    if (bar) bar.style.width = `${percent}%`;
    if (track) {
      track.setAttribute('aria-valuenow', String(percent));
      track.setAttribute('aria-valuetext', `${percent} %`);
    }
    if (percentEl) percentEl.textContent = `${percent} %`;
    if (label && labelEl) labelEl.textContent = label;
  }

  return {
    show(label = 'Préparation…') {
      if (!wrap) return;
      current = 0;
      wrap.hidden = false;
      update(0, label);
    },
    update,
    hide() {
      if (wrap) wrap.hidden = true;
    },
  };
}

function friendlyError(error, fallback) {
  if (typeof error?.code === 'string' && error.message) return error.message;
  if (error?.name === 'NotReadableError') return 'Le fichier n’a pas pu être lu. Vérifiez qu’il n’est pas ouvert ailleurs.';
  if (error?.name === 'QuotaExceededError' || /memory|allocation/i.test(String(error?.message || ''))) {
    return 'Le fichier est trop volumineux pour la mémoire disponible de ce navigateur.';
  }
  if (error?.name === 'SecurityError' || error?.name === 'InvalidStateError') {
    return 'Le navigateur a bloqué l’opération. Vérifiez que la page est ouverte en HTTPS.';
  }
  return fallback;
}

function selectionError(files) {
  if (!files.length) return 'Ajoutez au moins un fichier à protéger.';
  if (files.length > MAX_UNIVERSAL_FILES) return `Maximum ${MAX_UNIVERSAL_FILES} fichiers à la fois.`;
  let total = 0;
  for (const file of files) {
    if (!file || file.size === 0) {
      return `« ${file?.name || 'fichier'} » est vide : retirez-le ou vérifiez-le.`;
    }
    if (file.size > MAX_FILE_BYTES) {
      return `« ${file.name} » dépasse la limite de 150 Mo par fichier.`;
    }
    total += file.size;
  }
  if (total > MAX_UNIVERSAL_TOTAL_BYTES) return 'Le total des fichiers dépasse la limite de 300 Mo.';
  return '';
}

async function probeItems(files) {
  const items = [];
  for (const file of files) {
    let head = new Uint8Array(0);
    let tail = new Uint8Array(0);
    try {
      head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      // La fin d’un fichier unique aide à reconnaître un DOCX/XLSX renommé (répertoire central du ZIP).
      if (files.length === 1 && file.size > 1024) {
        tail = new Uint8Array(await file.slice(Math.max(0, file.size - 131072)).arrayBuffer());
      }
    } catch {
      /* détection facultative : le traitement signalera une erreur de lecture */
    }
    items.push({ name: file.name, size: file.size, head, tail });
  }
  return items;
}

function planIcon(plan) {
  if (plan.method === 'pdf') return 'FileText';
  if (plan.method === 'xlsx') return 'FileSpreadsheet';
  if (plan.method === 'docx') return 'FileLock2';
  if (plan.method === 'zip-existing') return 'FolderArchive';
  return 'FolderLock';
}

function planPreviewHTML(plan) {
  if (!plan) return '';
  if (plan.blocked) return errorAlertHTML(plan.blockedReason, 'Document déjà protégé');
  return `<span class="sec-detected__label">${icon(planIcon(plan))} ${escapeHtml(plan.label)}</span><span>${escapeHtml(
    plan.explanation,
  )}</span><span class="lmf-planfile">${icon('Download')}<span>Fichier généré : <strong>${escapeHtml(plan.outputName)}</strong></span></span>${
    plan.notice ? `<span class="lmf-plannote">${icon('Info')}<span>${escapeHtml(plan.notice)}</span></span>` : ''
  }`;
}

function renderResultHTML(result, mode) {
  const isProtect = mode === 'protect';
  const title = isProtect ? 'Fichier protégé' : 'Fichier déverrouillé';
  const message = isProtect
    ? `Le fichier est prêt au format ${result.formatLabel}. Conservez le mot de passe : il sera demandé à l’ouverture du fichier.`
    : `Le fichier est restauré au format ${result.formatLabel} et s’ouvre sans mot de passe.`;
  const rows = [
    [isProtect ? 'Format protégé' : 'Format restauré', result.formatLabel],
    [isProtect ? 'Méthode de protection' : 'Méthode de déverrouillage', result.methodLabel],
    ...(isProtect && result.software ? [['Logiciel de destination', result.software]] : []),
    [
      'Taille du fichier',
      `${formatFileSize(result.bytes.length)}${result.sourceSize ? ` (source : ${formatFileSize(result.sourceSize)})` : ''}`,
    ],
    ['Fichier(s) d’origine', (result.sourceNames || []).join(' · ') || '—'],
  ];
  const bullets = (result.details || []).length
    ? `<ul class="lmf-bullets">${result.details.map((line) => `<li>${icon('CircleCheck')}<span>${escapeHtml(line)}</span></li>`).join('')}</ul>`
    : '';
  const notice = result.notice ? `<p class="lmf-notice">${icon('Info')}<span>${escapeHtml(result.notice)}</span></p>` : '';
  const steps = (result.instructions || []).length
    ? `<div class="lmf-instructions"><h4>${icon(isProtect ? 'KeyRound' : 'CircleHelp')}<span>${
        isProtect ? 'Pour ouvrir le fichier avec un logiciel externe' : 'Après le déverrouillage'
      }</span></h4><ol>${result.instructions.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol></div>`
    : '';
  return (
    successAlertHTML(title, message) +
    fileCardHTML(result.name, `${result.formatLabel} · ${formatFileSize(result.bytes.length)}`) +
    detailsHTML(rows) +
    bullets +
    notice +
    steps +
    `<div class="sec-actions">
      <button type="button" class="btn btn--ink btn--block" data-sec-download>${icon('Download')}<span>${escapeHtml(
        isProtect ? 'Télécharger le fichier protégé' : 'Télécharger le fichier déverrouillé',
      )}</span></button>
      <button type="button" class="btn btn--ghost btn--sm" data-copy-name>${icon('Copy')}<span>Copier le nom du fichier</span></button>
      <button type="button" class="btn btn--ghost btn--sm" data-sec-reset>${icon('RefreshCw')}<span>Recommencer</span></button>
    </div>`
  );
}

/* ------------------------------------------------------------------ */
/*  Aperçus                                                            */
/* ------------------------------------------------------------------ */

async function previewUnlockFile(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    if (isSecureContainer(head)) {
      return {
        tone: 'info',
        title: 'Coffre Boussole',
        text: 'Ce fichier est un coffre .boussole : utilisez l’outil Unlock My File pour le restaurer.',
      };
    }
    if (isPdfBytes(head)) {
      return { tone: 'ok', icon: 'FileText', text: 'PDF protégé détecté → vérification du mot de passe et des permissions avant déverrouillage.' };
    }
    if (isOleCompound(head)) {
      return { tone: 'ok', icon: 'FileLock2', text: 'Document Word/Excel chiffré détecté → déchiffrement Microsoft Office Agile (mot de passe requis).' };
    }
    if (isZipBytes(head)) {
      return { tone: 'ok', icon: 'FolderArchive', text: 'Archive ZIP ou document Open XML détecté → vérification du chiffrement puis extraction.' };
    }
    return { tone: 'error', text: 'Format non reconnu : choisissez un PDF, un DOCX/XLSX chiffré par Office ou une archive ZIP protégée.' };
  } catch {
    return { tone: 'error', text: 'Le fichier n’a pas pu être lu.' };
  }
}

/* ------------------------------------------------------------------ */
/*  Outil                                                              */
/* ------------------------------------------------------------------ */

const PROTECT_EMPTY = {
  emptyTitle: 'Votre fichier reste sur cet appareil',
  emptyText:
    'Déposez un fichier à protéger. La meilleure méthode native est choisie automatiquement, puis le résultat prêt à télécharger apparaît ici.',
  emptyIcon: 'FileLock2',
};

const UNLOCK_EMPTY = {
  emptyTitle: 'Prêt à déverrouiller',
  emptyText:
    'Choisissez un PDF protégé, un document Word/Excel chiffré par Office ou une archive ZIP protégée, puis saisissez son mot de passe.',
  emptyIcon: 'LockOpen',
};

function unlockSelectionError(file) {
  if (!file) return 'Choisissez d’abord un fichier à déverrouiller.';
  if (file.size === 0) return 'Ce fichier est vide.';
  if (file.size > MAX_UNIVERSAL_TOTAL_BYTES) return 'Ce fichier dépasse la limite de 300 Mo.';
  return '';
}

const lockMyFileUniversal = {
  id: 'lock-my-file-universal',
  title: 'Lock My File – Universal Compatible',
  icon: 'FileLock2',
  accent: 'blue',
  category: 'Sécurité des fichiers',
  description:
    'Protégez et déverrouillez PDF, Word, Excel, ZIP, images et autres fichiers dans des formats standards, ouvrables avec les logiciels habituels sans passer par Boussole.',
  keywords: [
    'lock my file', 'universal', 'compatible', 'protéger', 'verrouiller', 'déverrouiller', 'mot de passe',
    'chiffrement', 'pdf', 'aes-256', 'word', 'docx', 'excel', 'xlsx', 'zip', '7-zip', 'winrar', 'image',
    'archive', 'office', 'agile', 'sécurité', 'confidentialité', 'déchiffrer', 'ouvrir',
  ],
  render() {
    return `<div class="sec-tool lmf-tool">
      <div class="lmf-topbar">
        <div class="seg lmf-tabs" role="tablist" aria-label="Choisir l’action">
          <button type="button" class="seg__btn is-active" id="lmf-tab-protect" role="tab" aria-selected="true" aria-controls="lmf-panel-protect" data-tab="protect">${icon('Lock')}<span>Protéger</span></button>
          <button type="button" class="seg__btn" id="lmf-tab-unlock" role="tab" aria-selected="false" aria-controls="lmf-panel-unlock" data-tab="unlock" tabindex="-1">${icon('LockOpen')}<span>Déverrouiller</span></button>
        </div>
        <span class="lmf-tagline">${icon('ShieldCheck')}<span>Formats standards, ouvrables hors de Boussole</span></span>
      </div>

      <section class="lmf-panel" id="lmf-panel-protect" role="tabpanel" aria-labelledby="lmf-tab-protect" data-panel="protect">
        <div class="tool-grid">
          <form class="tool-form sec-form" data-form="protect" novalidate>
            ${dropZoneHTML({
              id: 'lmf-protect-file',
              multiple: true,
              label: 'Déposez votre fichier ici ou cliquez pour parcourir',
              hint: 'PDF, DOCX, XLSX, ZIP, images, autres fichiers · 150 Mo par fichier, 300 Mo au total',
            })}
            <div class="sec-detected" data-detected hidden></div>
            ${protectPasswordHTML()}
            <p class="sec-hintline">${icon('ShieldCheck')}<span>Sécurité : chiffrement réel dans votre navigateur, 100 % local. Le mot de passe n’est jamais enregistré ni envoyé ; oublié, il est impossible à récupérer.</span></p>
            ${submitButtonHTML('Protéger mon fichier', 'Lock')}
            ${progressHTML('protect')}
            ${statusHTML()}
          </form>
          ${resultCardHTML({ label: 'Fichier protégé', ...PROTECT_EMPTY })}
        </div>
        <p class="note sec-footnote lmf-footnote">
          <strong>Protection automatique par format :</strong> PDF → chiffrement PDF natif AES-256 · DOCX → chiffrement natif Microsoft Office, le fichier reste au format .docx · XLSX → chiffrement natif Microsoft Office, le fichier reste au format .xlsx · ZIP → archive ZIP AES-256 (WinZip AES) · images et autres fichiers → archive ZIP AES-256 contenant le fichier intact. Les anciens formats .doc/.xls et les formats sans chiffrement natif sont aussi placés dans une archive ZIP AES-256 plutôt que de simuler une protection.
        </p>
      </section>

      <section class="lmf-panel" id="lmf-panel-unlock" role="tabpanel" aria-labelledby="lmf-tab-unlock" data-panel="unlock" hidden>
        <div class="tool-grid">
          <form class="tool-form sec-form" data-form="unlock" novalidate>
            ${dropZoneHTML({
              id: 'lmf-unlock-file',
              label: 'Déposez le fichier protégé ici ou cliquez pour parcourir',
              hint: 'PDF, DOCX, XLSX chiffrés ou archive ZIP protégée · 300 Mo maximum',
            })}
            <div class="sec-detected" data-detected hidden></div>
            ${unlockPasswordHTML()}
            <p class="sec-hintline">${icon('ShieldCheck')}<span>Le mot de passe correct est obligatoire. Il sert localement au déchiffrement puis il est effacé de l’interface.</span></p>
            ${submitButtonHTML('Déverrouiller le fichier', 'LockOpen')}
            ${progressHTML('unlock')}
            ${statusHTML()}
          </form>
          ${resultCardHTML({ label: 'Fichier restauré', ...UNLOCK_EMPTY })}
        </div>
        <p class="note sec-footnote lmf-footnote">
          <strong>Déverrouillage pris en charge :</strong> PDF protégés par mot de passe · documents Word et Excel chiffrés avec Microsoft Office (Agile Encryption) · archives ZIP AES-256 ou ZipCrypto (extraction du fichier s’il n’y en a qu’un, sinon ZIP sans mot de passe). Pour un PDF, si le mot de passe saisi est le mot de passe utilisateur et que la modification du contenu est interdite par ses permissions, le mot de passe propriétaire est exigé. Les coffres <code>.boussole</code> restent gérés par <strong>Unlock My File</strong>.
        </p>
      </section>
    </div>`;
  },
  init(root) {
    const tabs = Array.from(root.querySelectorAll('[data-tab]'));
    const panels = {
      protect: root.querySelector('[data-panel="protect"]'),
      unlock: root.querySelector('[data-panel="unlock"]'),
    };
    function activateTab(name) {
      tabs.forEach((tab) => {
        const active = tab.dataset.tab === name;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      });
      Object.entries(panels).forEach(([key, panel]) => {
        panel.hidden = key !== name;
      });
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activateTab(tab.dataset.tab));
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        activateTab(next.dataset.tab);
        next.focus();
      });
    });

    /* ------------------------------ Protéger ---------------------------- */
    const protectPanel = panels.protect;
    const protectForm = protectPanel.querySelector('[data-form="protect"]');
    const protectResult = protectPanel.querySelector('[data-result]');
    const protectDetected = protectPanel.querySelector('[data-detected]');
    const protectPasswords = bindPasswords(protectPanel);
    const protectProgress = makeProgress(protectPanel, 'protect');
    let protectOutput = null;
    let protectBusy = false;
    let protectToken = 0;

    const protectEmptyHTML = () => emptyResultHTML(PROTECT_EMPTY.emptyTitle, PROTECT_EMPTY.emptyText, PROTECT_EMPTY.emptyIcon);

    function resetProtectResult() {
      if (protectOutput?.bytes) protectOutput.bytes.fill(0);
      protectOutput = null;
      protectResult.innerHTML = protectEmptyHTML();
      setStatus(protectPanel, '');
    }

    async function showPlanPreview(files) {
      const token = ++protectToken;
      if (!files.length) {
        protectDetected.hidden = true;
        protectDetected.innerHTML = '';
        return;
      }
      const error = selectionError(files);
      if (error) {
        protectDetected.hidden = false;
        protectDetected.innerHTML = errorAlertHTML(error, 'Sélection à corriger');
        return;
      }
      const items = await probeItems(files);
      if (token !== protectToken) return;
      const plan = planUniversalProtection(items);
      protectDetected.hidden = false;
      protectDetected.innerHTML = planPreviewHTML(plan);
    }

    const protectDrop = bindDrop(protectPanel, {
      multiple: true,
      onChange(files) {
        if (protectBusy) return;
        protectProgress.hide();
        protectToken += 1;
        protectPasswords.clear();
        resetProtectResult();
        showPlanPreview(files);
      },
    });

    protectForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (protectBusy) return;
      const files = protectDrop.files();
      const selectionProblem = files.length ? selectionError(files) : 'Choisissez d’abord un ou plusieurs fichiers à protéger.';
      if (selectionProblem) {
        protectResult.innerHTML = errorAlertHTML(selectionProblem);
        setStatus(protectPanel, selectionProblem, 'error');
        return;
      }
      const { pw, confirm } = protectPasswords.values();
      let passwordProblem = '';
      try {
        validateNewPassword(pw, confirm);
      } catch (error) {
        passwordProblem = friendlyError(error, 'Mot de passe à corriger.');
      }
      if (passwordProblem) {
        protectResult.innerHTML = errorAlertHTML(passwordProblem, 'Mot de passe à corriger');
        setStatus(protectPanel, passwordProblem, 'error');
        return;
      }
      protectBusy = true;
      protectDrop.setDisabled(true);
      setBusy(protectPanel, true, 'Protection en cours…');
      setStatus(protectPanel, 'Protection en cours…');
      protectResult.innerHTML = busyResultHTML('Protection en cours…');
      protectProgress.show('Préparation…');
      try {
        const result = await protectUniversalFiles(files, {
          password: pw,
          confirmation: confirm,
          onProgress: (fraction, label) => protectProgress.update(fraction, label),
        });
        protectOutput = result;
        protectProgress.update(1, 'Terminé.');
        protectResult.innerHTML = renderResultHTML(result, 'protect');
        setStatus(protectPanel, 'Fichier protégé avec succès.', 'success');
        protectPasswords.clear();
      } catch (error) {
        const message = friendlyError(error, 'La protection du fichier a échoué. Réessayez avec un autre fichier.');
        protectProgress.hide();
        protectResult.innerHTML = errorAlertHTML(message);
        setStatus(protectPanel, message, 'error');
      } finally {
        protectBusy = false;
        protectDrop.setDisabled(false);
        setBusy(protectPanel, false);
      }
    });

    protectResult.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && protectOutput) {
        downloadBlob(protectOutput.name, new Blob([protectOutput.bytes], { type: protectOutput.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      const copyBtn = event.target.closest('[data-copy-name]');
      if (copyBtn && protectOutput) {
        copyText(protectOutput.name, copyBtn);
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        protectDrop.clear();
        protectPasswords.clear();
        protectDetected.hidden = true;
        protectDetected.innerHTML = '';
        protectProgress.hide();
        protectToken += 1;
        resetProtectResult();
      }
    });

    /* ---------------------------- Déverrouiller ------------------------- */
    const unlockPanel = panels.unlock;
    const unlockForm = unlockPanel.querySelector('[data-form="unlock"]');
    const unlockResult = unlockPanel.querySelector('[data-result]');
    const unlockDetected = unlockPanel.querySelector('[data-detected]');
    const unlockPasswords = bindPasswords(unlockPanel);
    const unlockProgress = makeProgress(unlockPanel, 'unlock');
    let unlockOutput = null;
    let unlockBusy = false;
    let unlockToken = 0;

    const unlockEmptyHTML = () => emptyResultHTML(UNLOCK_EMPTY.emptyTitle, UNLOCK_EMPTY.emptyText, UNLOCK_EMPTY.emptyIcon);

    function resetUnlockResult() {
      if (unlockOutput?.bytes) unlockOutput.bytes.fill(0);
      unlockOutput = null;
      unlockResult.innerHTML = unlockEmptyHTML();
      setStatus(unlockPanel, '');
    }

    async function showUnlockPreview(file) {
      const token = ++unlockToken;
      if (!file) {
        unlockDetected.hidden = true;
        unlockDetected.innerHTML = '';
        return;
      }
      const problem = unlockSelectionError(file);
      if (problem) {
        unlockDetected.hidden = false;
        unlockDetected.innerHTML = errorAlertHTML(problem, 'Sélection à corriger');
        return;
      }
      const preview = await previewUnlockFile(file);
      if (token !== unlockToken) return;
      unlockDetected.hidden = false;
      if (preview.tone === 'error') {
        unlockDetected.innerHTML = errorAlertHTML(preview.text, 'Format à vérifier');
      } else if (preview.tone === 'info') {
        unlockDetected.innerHTML = infoAlertHTML(preview.text, preview.title);
      } else {
        unlockDetected.innerHTML = `<span class="sec-detected__label">${icon(preview.icon || 'FileLock2')} Fichier détecté</span><span>${escapeHtml(
          preview.text,
        )}</span>`;
      }
    }

    const unlockDrop = bindDrop(unlockPanel, {
      multiple: false,
      onChange(files) {
        if (unlockBusy) return;
        unlockProgress.hide();
        unlockToken += 1;
        unlockPasswords.clear();
        resetUnlockResult();
        showUnlockPreview(files[0]);
      },
    });

    unlockForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (unlockBusy) return;
      const file = unlockDrop.files()[0];
      const unlockProblem = unlockSelectionError(file);
      if (unlockProblem) {
        unlockResult.innerHTML = errorAlertHTML(unlockProblem);
        setStatus(unlockPanel, unlockProblem, 'error');
        return;
      }
      const { pw } = unlockPasswords.values();
      if (!pw) {
        const message = 'Saisissez le mot de passe du fichier.';
        unlockResult.innerHTML = errorAlertHTML(message, 'Mot de passe manquant');
        setStatus(unlockPanel, message, 'error');
        return;
      }
      unlockBusy = true;
      unlockDrop.setDisabled(true);
      setBusy(unlockPanel, true, 'Déverrouillage en cours…');
      setStatus(unlockPanel, 'Déverrouillage en cours…');
      unlockResult.innerHTML = busyResultHTML('Déverrouillage en cours…');
      unlockProgress.show('Lecture du fichier…');
      try {
        const result = await unlockUniversalFile(file, {
          password: pw,
          onProgress: (fraction, label) => unlockProgress.update(fraction, label),
        });
        unlockOutput = result;
        unlockProgress.update(1, 'Terminé.');
        unlockResult.innerHTML = renderResultHTML(result, 'unlock');
        setStatus(unlockPanel, 'Fichier déverrouillé avec succès.', 'success');
        unlockPasswords.clear();
      } catch (error) {
        const message = friendlyError(error, 'Le déverrouillage du fichier a échoué. Vérifiez le mot de passe et le fichier.');
        unlockProgress.hide();
        unlockResult.innerHTML = errorAlertHTML(message);
        setStatus(unlockPanel, message, 'error');
      } finally {
        unlockBusy = false;
        unlockDrop.setDisabled(false);
        setBusy(unlockPanel, false);
      }
    });

    unlockResult.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && unlockOutput) {
        downloadBlob(unlockOutput.name, new Blob([unlockOutput.bytes], { type: unlockOutput.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      const copyBtn = event.target.closest('[data-copy-name]');
      if (copyBtn && unlockOutput) {
        copyText(unlockOutput.name, copyBtn);
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        unlockDrop.clear();
        unlockPasswords.clear();
        unlockDetected.hidden = true;
        unlockDetected.innerHTML = '';
        unlockProgress.hide();
        unlockToken += 1;
        resetUnlockResult();
      }
    });

    return () => {
      protectPasswords.clear();
      unlockPasswords.clear();
      if (protectOutput?.bytes) protectOutput.bytes.fill(0);
      if (unlockOutput?.bytes) unlockOutput.bytes.fill(0);
    };
  },
};

export const lockUniversalTools = [lockMyFileUniversal];
