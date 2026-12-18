import './securite-fichiers.css';
import { icon, escapeHtml, showToast, copyText, formatFileSize } from '../lib/ui.js';
import { downloadBlob, downloadText } from '../lib/toolkit.js';
import {
  CONTAINER_EXTENSION,
  MIN_PASSWORD_LENGTH,
  MAX_FILE_BYTES,
  MAX_ARCHIVE_BYTES,
  encryptFile,
  decryptFile,
  isSecureContainer,
  passwordStrength,
  detectFileKind,
  isImageKind,
  isPdfBytes,
  isZipBytes,
  isOleBytes,
  protectPdf,
  unlockPdf,
  createEncryptedZip,
  inspectZip,
  decryptZip,
  readZipEntries,
  removeMetadata,
  toHex,
  cleanFilename,
} from '../lib/securefile.js';

/* ------------------------------------------------------------------ */
/*  Helpers communs                                                    */
/* ------------------------------------------------------------------ */

const KIND_LABELS = {
  pdf: 'PDF',
  jpeg: 'Image JPEG',
  png: 'Image PNG',
  webp: 'Image WebP',
  gif: 'Image GIF',
  svg: 'Image SVG',
  zip: 'Archive ZIP',
  office: 'Document Office',
  odf: 'Document OpenDocument',
  ole: 'Document Office (OLE)',
  other: 'Fichier',
};

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain',
};

function extOf(name) {
  const match = /\.([^.]+)$/.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

function baseName(name) {
  const clean = String(name || 'fichier');
  const dot = clean.lastIndexOf('.');
  return (dot > 0 ? clean.slice(0, dot) : clean) || 'fichier';
}

function labelForKind(kind) {
  return KIND_LABELS[kind] || KIND_LABELS.other;
}

function mimeOfName(name, fallback = 'application/octet-stream') {
  return MIME_BY_EXT[extOf(name)] || fallback;
}

function isOfficeLike(name) {
  return ['docx', 'xlsx', 'pptx', 'docm', 'xlsm', 'pptm', 'odt', 'ods', 'odp', 'doc', 'xls', 'ppt'].includes(extOf(name));
}

async function readBytes(file) {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw Object.assign(new Error('Le fichier n’a pas pu être lu. Vérifiez qu’il n’est pas ouvert ou déplacé ailleurs.'), { code: 'read' });
  }
}

function checkSize(file, maxBytes, message) {
  if (!file) return 'Choisissez d’abord un fichier.';
  if (file.size === 0) return 'Ce fichier est vide.';
  if (file.size > maxBytes) {
    return message || `Ce fichier dépasse la taille maximale de ${formatFileSize(maxBytes)}.`;
  }
  return '';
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

function validatePasswordPair(pw, confirm) {
  if (!pw) return 'Choisissez un mot de passe.';
  if (pw.length < MIN_PASSWORD_LENGTH) return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  if (pw.length > 256) return 'Le mot de passe ne doit pas dépasser 256 caractères.';
  if (pw !== confirm) return 'Les deux mots de passe ne correspondent pas.';
  return '';
}

function masked(value) {
  return value ? '••••••••' : 'Non renseigné';
}

/* ------------------------------------------------------------------ */
/*  Fragments HTML                                                     */
/* ------------------------------------------------------------------ */

function localBadge() {
  return `<span class="sec-localbadge">${icon('ShieldCheck')}<span>100 % local</span></span>`;
}

function emptyResultHTML(title, text) {
  return `<div class="sec-empty">${icon('ShieldCheck')}<strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div>`;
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

function downloadActionsHTML(label = 'Télécharger le fichier') {
  return `<div class="sec-actions"><button type="button" class="btn btn--ink btn--block" data-sec-download>${icon('Download')}<span>${escapeHtml(
    label,
  )}</span></button><button type="button" class="btn btn--ghost btn--sm" data-sec-reset>${icon('RefreshCw')}<span>Recommencer</span></button></div>`;
}

function resultCardHTML({ label, emptyTitle, emptyText }) {
  return `<aside class="result-card file-result sec-result" aria-live="polite">
    <div class="result-head"><span class="result-label">${escapeHtml(label)}</span>${localBadge()}</div>
    <div data-result>${emptyResultHTML(emptyTitle, emptyText)}</div>
  </aside>`;
}

function submitButtonHTML(label, iconName = 'ShieldCheck') {
  return `<button type="submit" class="btn btn--ink btn--block" data-submit>${icon(iconName)}<span>${escapeHtml(label)}</span></button>`;
}

function statusHTML() {
  return `<p class="file-status sec-status" data-status role="status" aria-live="polite"></p>`;
}

function dropZoneHTML({ id, multiple = false, label, hint, accept = '' }) {
  return `<div class="field sec-dropfield">
    <label class="file-drop sec-drop" for="${id}">
      <span class="file-drop__icon">${icon('FileUp')}</span>
      <strong>${escapeHtml(label)}</strong>
      <small>${escapeHtml(hint)}</small>
      <input type="file" id="${id}" data-drop-input accept="${escapeHtml(accept)}"${multiple ? ' multiple' : ''} />
    </label>
    <div class="sec-selection" data-selection hidden></div>
  </div>`;
}

function passwordFieldsHTML({ id, label = 'Mot de passe', placeholder = 'Au moins 8 caractères', confirm = true, meter = true }) {
  return `<div class="sec-passgroup" data-pwgroup>
    ${meter ? `<div class="field sec-pass-field"><label for="${id}-pw">${escapeHtml(label)}</label><div class="sec-pass">
      <input type="password" id="${id}-pw" data-pw="main" autocomplete="new-password" spellcheck="false" placeholder="${escapeHtml(placeholder)}" />
      <button type="button" class="sec-pass__toggle" data-pw-toggle="main" aria-label="Afficher le mot de passe">${icon('Eye')}</button>
    </div>${passwordMeterHTML()}</div>` : ''}
    ${
      confirm
        ? `<div class="field sec-pass-field"><label for="${id}-pw-confirm">Confirmer le mot de passe</label><div class="sec-pass">
      <input type="password" id="${id}-pw-confirm" data-pw="confirm" autocomplete="new-password" spellcheck="false" placeholder="Saisissez-le à nouveau" />
      <button type="button" class="sec-pass__toggle" data-pw-toggle="confirm" aria-label="Afficher la confirmation">${icon('Eye')}</button>
    </div></div>`
        : ''
    }
  </div>`;
}

function passwordMeterHTML() {
  return `<div class="sec-meter" data-pw-meter hidden>
    <div class="sec-meter__bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <span class="sec-meter__label" data-pw-label></span>
  </div>`;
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

function bindDrop(root, { multiple = false, accept = '', validate = null, onChange = () => {} }) {
  const label = root.querySelector('.sec-drop');
  const input = root.querySelector('[data-drop-input]');
  const selection = root.querySelector('[data-selection]');
  if (!label || !input || !selection) return { files: () => [], clear() {} };
  let files = [];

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
    if (accept) {
      const tokens = accept.split(',').map((token) => token.trim().toLowerCase()).filter(Boolean);
      if (tokens.length) {
        next = next.filter((file) => {
          const name = file.name.toLowerCase();
          const type = (file.type || '').toLowerCase();
          return tokens.some((token) => {
            if (token.startsWith('.')) return name.endsWith(token);
            if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1));
            return type === token;
          });
        });
      }
    }
    if (list?.length && !next.length) {
      files = [];
      renderSelection();
      onChange(files, accept && accept !== IMAGE_ACCEPT ? 'Format de fichier non pris en charge pour cet outil.' : 'Aucun fichier compatible sélectionné.');
      return;
    }
    if (validate) {
      const error = validate(next);
      if (error) {
        files = [];
        renderSelection();
        onChange(files, error);
        return;
      }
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
    if (input.files?.length) setFiles(input.files);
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
    if (event.dataTransfer?.files?.length) setFiles(event.dataTransfer.files);
  });

  selection.addEventListener('click', (event) => {
    if (event.target.closest('[data-clear-files]')) {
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
        setFiles(next);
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

/* ------------------------------------------------------------------ */
/*  1. Protect My File                                                 */
/* ------------------------------------------------------------------ */

async function previewProtectMode(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (isPdfBytes(head)) return { mode: 'pdf', text: 'PDF détecté → protection native par mot de passe (AES-256).' };
    if (isZipBytes(head)) {
      if (isOfficeLike(file.name)) {
        return { mode: 'container', text: 'Document Office ou OpenDocument détecté → coffre Boussole (AES-256-GCM).' };
      }
      return { mode: 'zip', text: 'Archive ZIP détectée → chiffrement AES-256 de son contenu.' };
    }
    if ((file.type || '').startsWith('image/') || isImageKind(detectFileKind(head, file.name))) {
      return { mode: 'container', text: 'Image détectée → coffre Boussole chiffré (AES-256-GCM).' };
    }
  } catch {
    /* détection facultative */
  }
  return { mode: 'container', text: 'Fichier détecté → coffre Boussole chiffré (AES-256-GCM), lisible avec Unlock My File.' };
}

const protectMyFile = {
  id: 'protect-my-file',
  title: 'Protect My File',
  icon: 'FileLock',
  accent: 'blue',
  category: 'Sécurité des fichiers',
  description: 'Protégez un PDF, une image, un document Word, Excel, une archive ZIP ou tout autre fichier avec un mot de passe.',
  keywords: [
    'protéger', 'fichier', 'mot de passe', 'verrouiller', 'chiffrer', 'pdf', 'zip', 'image', 'word', 'excel',
    'protection', 'sécurité', 'protect file', 'password', 'coffre', 'boussole', 'sécuriser', 'confidentiel',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'pmf-file',
            label: 'Déposez votre fichier ici ou cliquez pour parcourir',
            hint: 'Tous formats : PDF, ZIP, image, Word, Excel, texte… · 150 Mo maximum',
          })}
          <div class="sec-detected" data-detected hidden></div>
          ${passwordFieldsHTML({ id: 'pmf' })}
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Mot de passe oublié = fichier irrécupérable. Boussole ne l’enregistre nulle part.</span></p>
          ${submitButtonHTML('Protéger le fichier', 'FileLock')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Fichier protégé',
          emptyTitle: 'Votre fichier reste sur cet appareil',
          emptyText: 'Le chiffrement s’effectue entièrement dans votre navigateur. Le résultat prêt à télécharger apparaîtra ici.',
        })}
      </div>
      <p class="note sec-footnote">Protection intelligente : un PDF reçoit une protection native AES-256, une archive ZIP est chiffrée en AES-256, les images et documents (Word, Excel…) sont placés dans un coffre <strong>.boussole</strong> (AES-256-GCM) à ouvrir avec <strong>Unlock My File</strong>.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const detected = root.querySelector('[data-detected]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;
    let token = 0;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Votre fichier reste sur cet appareil',
        'Le chiffrement s’effectue entièrement dans votre navigateur. Le résultat prêt à télécharger apparaîtra ici.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      onChange(files, error) {
        resetResult();
        passwords.clear();
        const file = files[0];
        if (error) {
          detected.hidden = false;
          detected.innerHTML = errorAlertHTML(error);
          return;
        }
        if (!file) {
          detected.hidden = true;
          detected.innerHTML = '';
          return;
        }
        const current = ++token;
        previewProtectMode(file).then((info) => {
          if (current !== token) return;
          detected.hidden = false;
          detected.innerHTML = `<span class="sec-detected__label">${icon(info.mode === 'pdf' ? 'FileText' : info.mode === 'zip' ? 'FolderArchive' : 'FileLock')} Protection prévue</span><span>${escapeHtml(
            info.text,
          )}</span>`;
        });
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord un fichier à protéger.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, MAX_FILE_BYTES, 'Ce fichier dépasse la limite de 150 Mo pour ce traitement.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      const { pw, confirm } = passwords.values();
      const pwError = validatePasswordPair(pw, confirm);
      if (pwError) {
        result.innerHTML = errorAlertHTML(pwError, 'Mot de passe à corriger');
        setStatus(root, pwError, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Protection en cours…');
      setStatus(root, 'Lecture et chiffrement du fichier…');
      result.innerHTML = busyResultHTML('Protection en cours…');
      let bytes;
      let tempEntries = null;
      try {
        bytes = await readBytes(file);
        const kind = detectFileKind(bytes, file.name);
        if (kind === 'pdf') {
          const protectedPdf = await protectPdf(bytes, { userPassword: pw, ownerPassword: pw });
          output = {
            name: `${baseName(file.name) || 'document'}-protege.pdf`,
            bytes: protectedPdf.bytes,
            mime: 'application/pdf',
          };
          result.innerHTML =
            successAlertHTML('PDF protégé', 'Le PDF s’ouvre désormais avec le mot de passe choisi. Sans lui, son contenu reste chiffré en AES-256.') +
            fileCardHTML(output.name, `PDF · ${formatFileSize(output.bytes.length)} · protection native AES-256`) +
            detailsHTML([
              ['Format', 'PDF'],
              ['Protection', 'Mot de passe à l’ouverture (AES-256)'],
              ['Pages', String(protectedPdf.pages)],
            ]) +
            downloadActionsHTML('Télécharger le PDF protégé');
          setStatus(root, 'PDF protégé avec succès.', 'success');
        } else if (kind === 'zip') {
          const info = await inspectZip(bytes);
          if (info.encrypted) {
            throw Object.assign(
              new Error('Cette archive ZIP est déjà protégée par mot de passe. Utilisez Unlock My File pour la déverrouiller.'),
              { code: 'encrypted' },
            );
          }
          setStatus(root, 'Chiffrement des fichiers de l’archive (AES-256)…');
          tempEntries = await readZipEntries(bytes);
          const zipped = await createEncryptedZip(tempEntries, pw);
          const zipCount = tempEntries.length;
          output = { name: `${baseName(file.name) || 'archive'}-protegee.zip`, bytes: zipped, mime: 'application/zip' };
          result.innerHTML =
            successAlertHTML('Archive ZIP protégée', 'Les fichiers de l’archive sont chiffrés en AES-256. Le mot de passe est demandé à l’ouverture.') +
            fileCardHTML(output.name, `ZIP · ${formatFileSize(output.bytes.length)} · ${zipCount} fichier${zipCount > 1 ? 's' : ''}`) +
            detailsHTML([
              ['Format', 'Archive ZIP'],
              ['Protection', 'AES-256 (WinZip AES)'],
              ['Fichiers', String(zipCount)],
            ]) +
            downloadActionsHTML('Télécharger l’archive protégée');
          setStatus(root, 'Archive ZIP protégée avec succès.', 'success');
        } else {
          setStatus(root, 'Chiffrement AES-256-GCM (PBKDF2, 600 000 itérations)…');
          const encrypted = await encryptFile(bytes, { name: file.name, type: file.type || mimeOfName(file.name), password: pw });
          output = {
            name: `${cleanFilename(file.name)}${CONTAINER_EXTENSION}`,
            bytes: encrypted,
            mime: 'application/octet-stream',
          };
          result.innerHTML =
            successAlertHTML('Fichier protégé', 'Le fichier est chiffré dans un coffre .boussole. Seul ce mot de passe permet de le récupérer avec Unlock My File.') +
            fileCardHTML(output.name, `Coffre Boussole · ${formatFileSize(output.bytes.length)}`) +
            detailsHTML([
              ['Format d’origine', labelForKind(kind)],
              ['Protection', 'Coffre Boussole · AES-256-GCM'],
              ['Dérivation de clé', 'PBKDF2-SHA-256 · 600 000 itérations'],
              ['Fichier d’origine', file.name],
            ]) +
            downloadActionsHTML('Télécharger le coffre .boussole');
          setStatus(root, 'Fichier protégé avec succès.', 'success');
        }
        passwords.clear();
      } catch (error) {
        const message = friendlyError(error, 'La protection du fichier a échoué. Réessayez avec un autre fichier.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (tempEntries) tempEntries.forEach((entry) => entry.bytes?.fill?.(0));
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        detected.hidden = true;
        detected.innerHTML = '';
        token += 1;
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  2. Unlock My File                                                  */
/* ------------------------------------------------------------------ */

async function previewUnlockKind(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (isSecureContainer(head)) return 'Coffre Boussole (.boussole) détecté → déchiffrement AES-256-GCM.';
    if (isPdfBytes(head)) return 'PDF détecté → vérification du mot de passe puis suppression de la protection.';
    if (isZipBytes(head)) return 'Archive ZIP détectée → déchiffrement AES-256 ou ZipCrypto.';
    if (isOleBytes(head)) return 'Document Office chiffré (OLE) détecté.';
  } catch {
    /* détection facultative */
  }
  return '';
}

const unlockMyFile = {
  id: 'unlock-my-file',
  title: 'Unlock My File',
  icon: 'Unlock',
  accent: 'yellow',
  category: 'Sécurité des fichiers',
  description: 'Déverrouillez un coffre .boussole, un PDF protégé par mot de passe ou une archive ZIP chiffrée.',
  keywords: [
    'déverrouiller', 'débloquer', 'ouvrir', 'mot de passe', 'coffre', 'boussole', 'pdf', 'zip', 'archive',
    'chiffré', 'protégé', 'unlock', 'décrypter', 'déchiffrer', 'retirer mot de passe', 'sécurité',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'umf-file',
            label: 'Déposez le fichier protégé ici ou cliquez pour parcourir',
            hint: 'Coffre .boussole, PDF protégé ou archive ZIP chiffrée · 150 Mo maximum',
          })}
          <div class="sec-detected" data-detected hidden></div>
          <div class="field sec-pass-field">
            <label for="umf-pw">Mot de passe de protection</label>
            <div class="sec-pass">
              <input type="password" id="umf-pw" data-pw="main" autocomplete="current-password" spellcheck="false" placeholder="Saisissez le mot de passe du fichier" />
              <button type="button" class="sec-pass__toggle" data-pw-toggle="main" aria-label="Afficher le mot de passe">${icon('Eye')}</button>
            </div>
          </div>
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Le mot de passe est utilisé localement pour déchiffrer, puis effacé de l’interface.</span></p>
          ${submitButtonHTML('Déverrouiller le fichier', 'Unlock')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Fichier restauré',
          emptyTitle: 'Prêt à déverrouiller',
          emptyText: 'Choisissez un coffre .boussole, un PDF protégé ou un ZIP chiffré, puis saisissez son mot de passe.',
        })}
      </div>
      <p class="note sec-footnote">Formats pris en charge : coffres <strong>.boussole</strong> créés par Boussole (AES-256-GCM), PDF protégés par mot de passe, archives ZIP chiffrées AES-256 ou ZipCrypto. Les documents Office verrouillés par le chiffrement propriétaire de Microsoft ne sont pas pris en charge.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const detected = root.querySelector('[data-detected]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;
    let token = 0;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Prêt à déverrouiller',
        'Choisissez un coffre .boussole, un PDF protégé ou un ZIP chiffré, puis saisissez son mot de passe.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      onChange(files, error) {
        resetResult();
        passwords.clear();
        const file = files[0];
        if (error) {
          detected.hidden = false;
          detected.innerHTML = errorAlertHTML(error);
          return;
        }
        if (!file) {
          detected.hidden = true;
          detected.innerHTML = '';
          return;
        }
        const current = ++token;
        previewUnlockKind(file).then((text) => {
          if (current !== token) return;
          detected.hidden = false;
          detected.innerHTML = text
            ? `<span class="sec-detected__label">${icon('LockOpen')} Fichier protégé</span><span>${escapeHtml(text)}</span>`
            : `<span class="sec-detected__label">${icon('Info')} Format à vérifier</span><span>Le format sera vérifié pendant le déverrouillage.</span>`;
        });
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord un fichier protégé.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, MAX_FILE_BYTES, 'Ce fichier dépasse la limite de 150 Mo pour ce traitement.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      const { pw } = passwords.values();
      if (!pw) {
        const message = 'Saisissez le mot de passe qui protège ce fichier.';
        result.innerHTML = errorAlertHTML(message, 'Mot de passe manquant');
        setStatus(root, message, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Déverrouillage en cours…');
      setStatus(root, 'Vérification du fichier et du mot de passe…');
      result.innerHTML = busyResultHTML('Déverrouillage en cours…');
      let bytes;
      try {
        bytes = await readBytes(file);
        if (isSecureContainer(bytes)) {
          setStatus(root, 'Déchiffrement AES-256-GCM (PBKDF2, 600 000 itérations)…');
          const opened = await decryptFile(bytes, { password: pw });
          output = { name: opened.name, bytes: opened.bytes, mime: opened.type || mimeOfName(opened.name) };
          result.innerHTML =
            successAlertHTML('Coffre déverrouillé', 'Le fichier d’origine a été restauré. Il est prêt à être téléchargé.') +
            fileCardHTML(output.name, `${labelForKind(detectFileKind(output.bytes, output.name))} · ${formatFileSize(output.bytes.length)}`) +
            detailsHTML([
              ['Format', 'Coffre Boussole (.boussole)'],
              ['Chiffrement retiré', 'AES-256-GCM'],
              ['Taille restaurée', formatFileSize(output.bytes.length)],
            ]) +
            downloadActionsHTML('Télécharger le fichier restauré');
          setStatus(root, 'Fichier déverrouillé avec succès.', 'success');
        } else if (isPdfBytes(bytes)) {
          setStatus(root, 'Vérification du mot de passe du PDF…');
          const unlocked = await unlockPdf(bytes, { password: pw });
          output = { name: `${baseName(file.name) || 'document'}-deverrouille.pdf`, bytes: unlocked.bytes, mime: 'application/pdf' };
          result.innerHTML =
            successAlertHTML('PDF déverrouillé', 'La protection par mot de passe a été retirée. Le PDF s’ouvre maintenant sans mot de passe.') +
            fileCardHTML(output.name, `PDF · ${formatFileSize(output.bytes.length)}`) +
            detailsHTML([
              ['Format', 'PDF'],
              ['Pages', String(unlocked.pages)],
              ['Protection retirée', 'Mot de passe d’ouverture'],
            ]) +
            downloadActionsHTML('Télécharger le PDF déverrouillé');
          setStatus(root, 'PDF déverrouillé avec succès.', 'success');
        } else if (isZipBytes(bytes)) {
          setStatus(root, 'Analyse de l’archive ZIP…');
          const info = await inspectZip(bytes);
          if (!info.encrypted) {
            throw Object.assign(new Error('Cette archive ZIP n’est pas protégée par mot de passe : il n’y a rien à déverrouiller.'), {
              code: 'not-encrypted',
            });
          }
          setStatus(root, `Déchiffrement de ${info.entries.filter((entry) => !entry.directory).length} fichier(s)…`);
          const opened = await decryptZip(bytes, pw);
          output = { name: `${baseName(file.name) || 'archive'}-deverrouille.zip`, bytes: opened.bytes, mime: 'application/zip' };
          result.innerHTML =
            successAlertHTML('Archive ZIP déverrouillée', 'Le contenu a été déchiffré et réuni dans une nouvelle archive ZIP sans mot de passe.') +
            fileCardHTML(output.name, `ZIP · ${formatFileSize(output.bytes.length)} · ${opened.files.length} fichier${opened.files.length > 1 ? 's' : ''}`) +
            detailsHTML([
              ['Format', 'Archive ZIP'],
              ['Chiffrement retiré', 'AES-256 ou ZipCrypto'],
              ['Fichiers restaurés', String(opened.files.length)],
            ]) +
            downloadActionsHTML('Télécharger l’archive déverrouillée');
          setStatus(root, 'Archive ZIP déverrouillée avec succès.', 'success');
        } else if (isOleBytes(bytes)) {
          throw Object.assign(
            new Error(
              'Ce fichier Office est verrouillé directement par Word, Excel ou PowerPoint. Boussole ne prend pas en charge ce chiffrement propriétaire. Astuce : protégez vos documents Office avec Protect My File (coffre .boussole), puis déverrouillez-les ici.',
            ),
            { code: 'unsupported' },
          );
        } else {
          throw Object.assign(
            new Error(
              'Ce fichier n’est pas un fichier protégé reconnu. Formats acceptés : coffre .boussole, PDF protégé par mot de passe ou archive ZIP chiffrée.',
            ),
            { code: 'format' },
          );
        }
        passwords.clear();
      } catch (error) {
        const message = friendlyError(error, 'Le déverrouillage a échoué. Vérifiez le fichier et le mot de passe.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        detected.hidden = true;
        detected.innerHTML = '';
        token += 1;
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  3. Encrypt My File                                                 */
/* ------------------------------------------------------------------ */

const encryptMyFile = {
  id: 'encrypt-my-file',
  title: 'Encrypt My File',
  icon: 'KeyRound',
  accent: 'red',
  category: 'Sécurité des fichiers',
  description: 'Chiffrez n’importe quel fichier avec AES-256-GCM et un mot de passe, dans un coffre sécurisé .boussole.',
  keywords: [
    'chiffrer', 'crypter', 'encrypter', 'chiffrement', 'aes', 'aes-256', 'aes-256-gcm', 'mot de passe',
    'sécuriser', 'coffre', 'boussole', 'pbkdf2', 'confidentialité', 'encrypt', 'fichier', 'sécurité',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'emf-file',
            label: 'Déposez le fichier à chiffrer ici ou cliquez pour parcourir',
            hint: 'Tous formats · 150 Mo maximum · chiffrement AES-256-GCM',
          })}
          ${passwordFieldsHTML({ id: 'emf' })}
          <div class="sec-tech">
            <div class="sec-tech__item">${icon('KeyRound')}<div><strong>AES-256-GCM</strong><small>Chiffrement authentifié</small></div></div>
            <div class="sec-tech__item">${icon('ShieldCheck')}<div><strong>PBKDF2-SHA-256</strong><small>600 000 itérations</small></div></div>
            <div class="sec-tech__item">${icon('Lock')}<div><strong>Coffre .boussole</strong><small>Sel et IV uniques</small></div></div>
          </div>
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Le mot de passe n’est jamais enregistré ni envoyé. Sans lui, le fichier ne peut pas être déchiffré.</span></p>
          ${submitButtonHTML('Chiffrer le fichier', 'KeyRound')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Fichier chiffré',
          emptyTitle: 'Chiffrement local AES-256-GCM',
          emptyText: 'Votre fichier est chiffré dans un coffre .boussole que seul Unlock My File pourra rouvrir avec le bon mot de passe.',
        })}
      </div>
      <p class="note sec-footnote">Chaque chiffrement génère un sel aléatoire de 16 octets et un IV de 12 octets : deux chiffrements du même fichier avec le même mot de passe donnent des résultats différents. Le nom, le type et la date du fichier d’origine sont chiffrés à l’intérieur du coffre.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Chiffrement local AES-256-GCM',
        'Votre fichier est chiffré dans un coffre .boussole que seul Unlock My File pourra rouvrir avec le bon mot de passe.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      onChange() {
        resetResult();
        passwords.clear();
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord un fichier à chiffrer.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, MAX_FILE_BYTES, 'Ce fichier dépasse la limite de 150 Mo pour ce traitement.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      const { pw, confirm } = passwords.values();
      const pwError = validatePasswordPair(pw, confirm);
      if (pwError) {
        result.innerHTML = errorAlertHTML(pwError, 'Mot de passe à corriger');
        setStatus(root, pwError, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Chiffrement en cours…');
      setStatus(root, 'Dérivation de la clé (PBKDF2, 600 000 itérations) puis chiffrement AES-256-GCM…');
      result.innerHTML = busyResultHTML('Chiffrement en cours…');
      let bytes;
      try {
        bytes = await readBytes(file);
        const encrypted = await encryptFile(bytes, { name: file.name, type: file.type || mimeOfName(file.name), password: pw });
        output = {
          name: `${cleanFilename(file.name)}${CONTAINER_EXTENSION}`,
          bytes: encrypted,
          mime: 'application/octet-stream',
        };
        result.innerHTML =
          successAlertHTML('Fichier chiffré', 'Le fichier est chiffré en AES-256-GCM dans un coffre .boussole. Conservez le mot de passe : il est indispensable pour le déchiffrer.') +
          fileCardHTML(output.name, `Coffre Boussole · ${formatFileSize(output.bytes.length)}`) +
          detailsHTML([
            ['Format d’origine', extOf(file.name).toUpperCase() || 'Fichier'],
            ['Chiffrement', 'AES-256-GCM (authentifié)'],
            ['Dérivation de clé', 'PBKDF2-SHA-256 · 600 000 itérations'],
            ['Sel / IV', '16 octets / 12 octets, aléatoires'],
            ['Fichier d’origine', file.name],
          ]) +
          downloadActionsHTML('Télécharger le coffre .boussole');
        setStatus(root, 'Fichier chiffré avec succès.', 'success');
        passwords.clear();
      } catch (error) {
        const message = friendlyError(error, 'Le chiffrement du fichier a échoué. Réessayez avec un autre fichier.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  4. Protect My PDF                                                  */
/* ------------------------------------------------------------------ */

const protectMyPdf = {
  id: 'protect-my-pdf',
  title: 'Protect My PDF',
  icon: 'FileLock2',
  accent: 'blue',
  category: 'Sécurité des fichiers',
  description: 'Ajoutez une véritable protection par mot de passe à un PDF (chiffrement natif AES-256) avec restrictions d’impression, de copie et de modification.',
  keywords: [
    'protéger', 'pdf', 'mot de passe', 'chiffrer', 'verrouiller', 'aes-256', 'restreindre', 'impression',
    'copie', 'modification', 'protection pdf', 'protect pdf', 'password', 'sécurité', 'document',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'pmp-file',
            label: 'Déposez votre PDF ici ou cliquez pour parcourir',
            hint: 'PDF uniquement · 150 Mo maximum',
            accept: '.pdf,application/pdf',
          })}
          ${passwordFieldsHTML({ id: 'pmp', label: 'Mot de passe d’ouverture (obligatoire)' })}
          <div class="field sec-pass-field">
            <label for="pmp-owner">Mot de passe propriétaire <span class="sec-optional">facultatif</span></label>
            <div class="sec-pass">
              <input type="password" id="pmp-owner" data-pw="owner" autocomplete="new-password" spellcheck="false" placeholder="Par défaut : identique au mot de passe d’ouverture" />
              <button type="button" class="sec-pass__toggle" data-pw-toggle="owner" aria-label="Afficher le mot de passe propriétaire">${icon('Eye')}</button>
            </div>
            <small class="sec-help">Le mot de passe propriétaire permet de modifier les restrictions. Laissez vide pour réutiliser le mot de passe d’ouverture.</small>
          </div>
          <fieldset class="sec-fieldset">
            <legend>Restrictions pour les lecteurs PDF</legend>
            <div class="sec-perms">
              <label class="check"><input type="checkbox" data-perm="printing" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Autoriser l’impression</span></label>
              <label class="check"><input type="checkbox" data-perm="copying" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Autoriser la copie de texte</span></label>
              <label class="check"><input type="checkbox" data-perm="modifying" /><span class="check__box">${icon('Check')}</span><span class="check__label">Autoriser la modification</span></label>
            </div>
          </fieldset>
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Chiffrement natif AES-256 appliqué au PDF. Le mot de passe n’est jamais stocké.</span></p>
          ${submitButtonHTML('Protéger le PDF', 'FileLock2')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'PDF protégé',
          emptyTitle: 'Protection native du PDF',
          emptyText: 'Le PDF produit demande un mot de passe à l’ouverture dans Acrobat, Chrome, Edge, Firefox, Preview ou tout lecteur compatible.',
        })}
      </div>
      <p class="note sec-footnote">Le PDF est réellement chiffré (standard PDF AES-256) : son contenu est illisible sans le mot de passe d’ouverture. Les restrictions d’impression, de copie et de modification sont respectées par les lecteurs PDF compatibles ; le mot de passe d’ouverture reste la protection principale.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Protection native du PDF',
        'Le PDF produit demande un mot de passe à l’ouverture dans Acrobat, Chrome, Edge, Firefox, Preview ou tout lecteur compatible.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      accept: '.pdf,application/pdf',
      onChange(files, error) {
        resetResult();
        passwords.clear();
        if (error) {
          result.innerHTML = errorAlertHTML(error);
          setStatus(root, error, 'error');
        }
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord un fichier PDF.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, MAX_FILE_BYTES, 'Ce PDF dépasse la limite de 150 Mo pour ce traitement.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      const { pw, confirm } = passwords.values();
      const pwError = validatePasswordPair(pw, confirm);
      if (pwError) {
        result.innerHTML = errorAlertHTML(pwError, 'Mot de passe à corriger');
        setStatus(root, pwError, 'error');
        return;
      }
      const ownerInput = root.querySelector('[data-pw="owner"]');
      const ownerPassword = ownerInput?.value || '';
      if (ownerPassword && ownerPassword.length < MIN_PASSWORD_LENGTH) {
        const message = `Le mot de passe propriétaire doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères (ou rester vide).`;
        result.innerHTML = errorAlertHTML(message, 'Mot de passe propriétaire trop court');
        setStatus(root, message, 'error');
        return;
      }
      const permissions = {
        allowPrinting: Boolean(root.querySelector('[data-perm="printing"]')?.checked),
        allowCopying: Boolean(root.querySelector('[data-perm="copying"]')?.checked),
        allowModifying: Boolean(root.querySelector('[data-perm="modifying"]')?.checked),
      };
      busy = true;
      setBusy(root, true, 'Protection du PDF…');
      setStatus(root, 'Chiffrement du PDF en AES-256…');
      result.innerHTML = busyResultHTML('Protection du PDF en cours…');
      let bytes;
      try {
        bytes = await readBytes(file);
        if (!isPdfBytes(bytes)) {
          throw Object.assign(new Error('Ce fichier n’est pas un PDF valide. Choisissez un fichier .pdf.'), { code: 'format' });
        }
        const protectedPdf = await protectPdf(bytes, {
          userPassword: pw,
          ownerPassword: ownerPassword || pw,
          allowPrinting: permissions.allowPrinting,
          allowCopying: permissions.allowCopying,
          allowModifying: permissions.allowModifying,
        });
        output = {
          name: `${baseName(file.name) || 'document'}-protege.pdf`,
          bytes: protectedPdf.bytes,
          mime: 'application/pdf',
        };
        result.innerHTML =
          successAlertHTML('PDF protégé', 'Le PDF est chiffré en AES-256. Le mot de passe d’ouverture est demandé à chaque lecture.') +
          fileCardHTML(output.name, `PDF · ${formatFileSize(output.bytes.length)} · ${protectedPdf.pages} page${protectedPdf.pages > 1 ? 's' : ''}`) +
          detailsHTML([
            ['Chiffrement', 'PDF natif · AES-256'],
            ['Mot de passe d’ouverture', masked(pw)],
            ['Mot de passe propriétaire', ownerPassword ? 'Défini séparément' : 'Identique au mot de passe d’ouverture'],
            ['Impression', permissions.allowPrinting ? 'Autorisée' : 'Refusée'],
            ['Copie de texte', permissions.allowCopying ? 'Autorisée' : 'Refusée'],
            ['Modification', permissions.allowModifying ? 'Autorisée' : 'Refusée'],
          ]) +
          downloadActionsHTML('Télécharger le PDF protégé');
        setStatus(root, 'PDF protégé avec succès.', 'success');
        passwords.clear();
        if (ownerInput) ownerInput.value = '';
      } catch (error) {
        const message = friendlyError(error, 'La protection du PDF a échoué. Vérifiez que le fichier est un PDF valide et non déjà protégé.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        ['printing', 'copying', 'modifying'].forEach((key) => {
          const box = root.querySelector(`[data-perm="${key}"]`);
          if (box) box.checked = key !== 'modifying';
        });
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  5. Protect My Image                                                */
/* ------------------------------------------------------------------ */

const IMAGE_ACCEPT = 'image/*,.jpg,.jpeg,.png,.webp,.gif,.svg,.bmp,.avif';

const protectMyImage = {
  id: 'protect-my-image',
  title: 'Protect My Image',
  icon: 'FileImage',
  accent: 'yellow',
  category: 'Sécurité des fichiers',
  description: 'Chiffrez une image (JPG, PNG, WebP, GIF, SVG) avec AES-256-GCM et générez un fichier sécurisé .boussole.',
  keywords: [
    'protéger', 'image', 'photo', 'chiffrer', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'mot de passe',
    'sécuriser', 'coffre', 'boussole', 'confidentiel', 'protect image', 'aes-256', 'sécurité',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'pmi-file',
            label: 'Déposez votre image ici ou cliquez pour parcourir',
            hint: 'JPG, PNG, WebP, GIF, SVG · 50 Mo maximum',
            accept: IMAGE_ACCEPT,
          })}
          <div class="sec-imagepreview" data-preview hidden>
            <img data-preview-img alt="Aperçu local de l’image à protéger" />
            <div class="sec-imagepreview__meta" data-preview-meta></div>
          </div>
          ${passwordFieldsHTML({ id: 'pmi' })}
          <p class="sec-hintline">${icon('ShieldCheck')}<span>L’aperçu reste privé et disparaît après le chiffrement. Le mot de passe n’est jamais enregistré.</span></p>
          ${submitButtonHTML('Chiffrer l’image', 'FileImage')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Image protégée',
          emptyTitle: 'Votre image reste privée',
          emptyText: 'L’aperçu s’affiche uniquement sur votre appareil. L’image chiffrée (.boussole) sera prête à télécharger ici.',
        })}
      </div>
      <p class="note sec-footnote">L’image est chiffrée en AES-256-GCM dans un coffre <strong>.boussole</strong> (PBKDF2-SHA-256, 600 000 itérations). Pour retrouver l’image d’origine, utilisez <strong>Unlock My File</strong> avec le même mot de passe. Formats acceptés : JPG, PNG, WebP, GIF, SVG, BMP, AVIF.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const preview = root.querySelector('[data-preview]');
    const previewImg = root.querySelector('[data-preview-img]');
    const previewMeta = root.querySelector('[data-preview-meta]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;
    let previewUrl = null;

    function clearPreview() {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
      }
      preview.hidden = true;
      previewImg.removeAttribute('src');
      previewMeta.textContent = '';
    }

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Votre image reste privée',
        'L’aperçu s’affiche uniquement sur votre appareil. L’image chiffrée (.boussole) sera prête à télécharger ici.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      accept: IMAGE_ACCEPT,
      validate(files) {
        if (files.length && !(files[0].type || '').startsWith('image/') && !MIME_BY_EXT[extOf(files[0].name)]?.startsWith('image/')) {
          return 'Choisissez une image : JPG, PNG, WebP, GIF ou SVG.';
        }
        return '';
      },
      onChange(files, error) {
        resetResult();
        passwords.clear();
        clearPreview();
        if (error) {
          result.innerHTML = errorAlertHTML(error);
          setStatus(root, error, 'error');
          return;
        }
        if (!files.length) return;
        const file = files[0];
        const sizeError = checkSize(file, 50 * 1024 * 1024, 'Cette image dépasse la limite de 50 Mo.');
        if (sizeError) {
          drop.clear();
          result.innerHTML = errorAlertHTML(sizeError);
          setStatus(root, sizeError, 'error');
          return;
        }
        previewUrl = URL.createObjectURL(file);
        preview.hidden = false;
        previewImg.onload = () => {
          const dimensions = previewImg.naturalWidth && previewImg.naturalHeight ? `${previewImg.naturalWidth} × ${previewImg.naturalHeight} px` : '';
          previewMeta.textContent = [file.name, formatFileSize(file.size), dimensions].filter(Boolean).join(' · ');
        };
        previewImg.onerror = () => {
          previewMeta.textContent = `${file.name} · ${formatFileSize(file.size)} · aperçu indisponible (l’image peut tout de même être chiffrée)`;
        };
        previewImg.src = previewUrl;
        previewMeta.textContent = `${file.name} · ${formatFileSize(file.size)}`;
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord une image à protéger.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, 50 * 1024 * 1024, 'Cette image dépasse la limite de 50 Mo.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      const { pw, confirm } = passwords.values();
      const pwError = validatePasswordPair(pw, confirm);
      if (pwError) {
        result.innerHTML = errorAlertHTML(pwError, 'Mot de passe à corriger');
        setStatus(root, pwError, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Chiffrement de l’image…');
      setStatus(root, 'Chiffrement AES-256-GCM de l’image (PBKDF2, 600 000 itérations)…');
      result.innerHTML = busyResultHTML('Chiffrement de l’image…');
      let bytes;
      try {
        bytes = await readBytes(file);
        const encrypted = await encryptFile(bytes, { name: file.name, type: file.type || mimeOfName(file.name, 'image/*'), password: pw });
        output = {
          name: `${cleanFilename(file.name)}${CONTAINER_EXTENSION}`,
          bytes: encrypted,
          mime: 'application/octet-stream',
        };
        result.innerHTML =
          successAlertHTML('Image protégée', 'L’image est chiffrée dans un coffre .boussole. L’aperçu local a été effacé de l’écran et le mot de passe n’a pas été conservé.') +
          fileCardHTML(output.name, `Coffre Boussole · ${formatFileSize(output.bytes.length)}`) +
          detailsHTML([
            ['Image d’origine', file.name],
            ['Type', file.type || mimeOfName(file.name, 'Image')],
            ['Taille d’origine', formatFileSize(file.size)],
            ['Chiffrement', 'AES-256-GCM · PBKDF2-SHA-256 (600 000 itérations)'],
          ]) +
          downloadActionsHTML('Télécharger l’image protégée (.boussole)');
        setStatus(root, 'Image chiffrée avec succès.', 'success');
        passwords.clear();
        clearPreview();
      } catch (error) {
        const message = friendlyError(error, 'Le chiffrement de l’image a échoué. Réessayez avec une autre image.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        clearPreview();
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      clearPreview();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  6. Secure ZIP                                                      */
/* ------------------------------------------------------------------ */

const secureZip = {
  id: 'secure-zip',
  title: 'Secure ZIP',
  icon: 'FolderLock',
  accent: 'red',
  category: 'Sécurité des fichiers',
  description: 'Créez une archive ZIP protégée par mot de passe avec chiffrement AES-256 pour plusieurs fichiers.',
  keywords: [
    'zip', 'archive', 'protéger', 'mot de passe', 'chiffrer', 'aes-256', 'compresser', 'dossier',
    'fichiers', 'secure zip', 'zip protégé', 'sécurité', 'partager', 'winzip',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'sz-file',
            multiple: true,
            label: 'Déposez vos fichiers ici ou cliquez pour parcourir',
            hint: 'Plusieurs fichiers · 300 Mo au total maximum · 500 fichiers maximum',
          })}
          ${passwordFieldsHTML({ id: 'sz', label: 'Mot de passe de l’archive' })}
          <div class="sec-tech">
            <div class="sec-tech__item">${icon('FolderLock')}<div><strong>ZIP AES-256</strong><small>Chiffrement WinZip AES</small></div></div>
            <div class="sec-tech__item">${icon('ShieldCheck')}<div><strong>Contenus chiffrés</strong><small>Noms des fichiers visibles</small></div></div>
            <div class="sec-tech__item">${icon('Package')}<div><strong>Compatible</strong><small>7-Zip, WinRAR, Acrobat…</small></div></div>
          </div>
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Les fichiers sont compressés et chiffrés localement. Le mot de passe n’est jamais enregistré.</span></p>
          ${submitButtonHTML('Créer le ZIP protégé', 'FolderLock')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Archive protégée',
          emptyTitle: 'Archive ZIP chiffrée localement',
          emptyText: 'Ajoutez un ou plusieurs fichiers, choisissez un mot de passe et téléchargez votre archive ZIP protégée en AES-256.',
        })}
      </div>
      <p class="note sec-footnote">L’archive produite utilise le chiffrement <strong>WinZip AES-256</strong>. Elle s’ouvre avec 7-Zip, WinRAR, Keka, The Unarchiver ou tout outil prenant en charge les ZIP AES. Le mot de passe est indispensable pour lire les fichiers ; sans lui, l’archive ne peut pas être ouverte. Comme dans le standard ZIP, seuls les contenus sont chiffrés : les noms des fichiers restent visibles dans l’archive.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const passwords = bindPasswords(root);
    let busy = false;
    let output = null;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Archive ZIP chiffrée localement',
        'Ajoutez un ou plusieurs fichiers, choisissez un mot de passe et téléchargez votre archive ZIP protégée en AES-256.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      multiple: true,
      onChange(files, error) {
        resetResult();
        passwords.clear();
        if (error) {
          result.innerHTML = errorAlertHTML(error);
          setStatus(root, error, 'error');
        }
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const files = drop.files();
      if (!files.length) {
        const message = 'Ajoutez au moins un fichier à l’archive.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      if (files.length > 500) {
        const message = 'Une archive ne peut pas contenir plus de 500 fichiers.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (total > MAX_ARCHIVE_BYTES) {
        const message = `La taille totale (${formatFileSize(total)}) dépasse la limite de 300 Mo.`;
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      if (total === 0) {
        const message = 'Les fichiers sélectionnés sont vides.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const { pw, confirm } = passwords.values();
      const pwError = validatePasswordPair(pw, confirm);
      if (pwError) {
        result.innerHTML = errorAlertHTML(pwError, 'Mot de passe à corriger');
        setStatus(root, pwError, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Création du ZIP…');
      setStatus(root, `Lecture de ${files.length} fichier${files.length > 1 ? 's' : ''}…`);
      result.innerHTML = busyResultHTML('Création de l’archive protégée…');
      const loaded = [];
      try {
        const entries = [];
        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          if (file.size > MAX_ARCHIVE_BYTES) {
            throw Object.assign(new Error(`Le fichier « ${file.name} » dépasse la limite de 300 Mo.`), { code: 'too-large' });
          }
          setStatus(root, `Lecture des fichiers… ${index + 1}/${files.length}`);
          const data = await readBytes(file);
          loaded.push(data);
          entries.push({ name: file.name, bytes: data });
        }
        setStatus(root, 'Compression et chiffrement AES-256 de l’archive…');
        const zipped = await createEncryptedZip(entries, pw);
        const zipCount = entries.length;
        output = { name: 'archive-protegee.zip', bytes: zipped, mime: 'application/zip' };
        result.innerHTML =
          successAlertHTML('Archive ZIP protégée', 'L’archive est prête. Son contenu est chiffré en AES-256 et ne s’ouvre qu’avec le mot de passe choisi.') +
          fileCardHTML(output.name, `ZIP AES-256 · ${formatFileSize(output.bytes.length)} · ${zipCount} fichier${zipCount > 1 ? 's' : ''}`) +
          detailsHTML([
            ['Fichiers inclus', String(zipCount)],
            ['Taille des fichiers d’origine', formatFileSize(total)],
            ['Taille de l’archive', formatFileSize(output.bytes.length)],
            ['Chiffrement', 'AES-256 (WinZip AES)'],
          ]) +
          downloadActionsHTML('Télécharger l’archive protégée');
        setStatus(root, 'Archive ZIP protégée créée avec succès.', 'success');
        passwords.clear();
      } catch (error) {
        const message = friendlyError(error, 'La création de l’archive a échoué. Vérifiez la taille des fichiers et réessayez.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        loaded.forEach((data) => data.fill(0));
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        passwords.clear();
        resetResult();
      }
    });

    return () => {
      passwords.clear();
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  7. File Integrity Checker                                          */
/* ------------------------------------------------------------------ */

function normalizeFingerprint(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^sha-?256[:=]/, '');
}

const fileIntegrityChecker = {
  id: 'file-integrity-checker',
  title: 'File Integrity Checker',
  icon: 'Fingerprint',
  accent: 'blue',
  category: 'Sécurité des fichiers',
  description: 'Calculez et vérifiez les empreintes SHA-256 et SHA-512 de vos fichiers pour contrôler leur intégrité, avec export .sha256 et .sha512.',
  keywords: [
    'intégrité', 'empreinte', 'hash', 'sha-256', 'sha256', 'sha-512', 'sha512', 'vérifier', 'comparer', 'checksum',
    'fichier', 'corruption', 'téléchargement', 'file integrity', 'vérification', 'sécurité', 'file checksum generator',
  ],
  render() {
    return `<div class="sec-tool">
      <form class="tool-form sec-form" data-form novalidate>
        <div class="sec-widegrid">
          ${dropZoneHTML({
            id: 'fic-file',
            multiple: true,
            label: 'Déposez un ou plusieurs fichiers ici ou cliquez pour parcourir',
            hint: 'Tous formats · plusieurs fichiers acceptés · 500 Mo au total maximum',
          })}
          <div class="field sec-expected">
            <label for="fic-expected">Empreinte attendue (SHA-256 ou SHA-512) <span class="sec-optional">facultatif</span></label>
            <input type="text" id="fic-expected" data-expected autocomplete="off" spellcheck="false" placeholder="64 caractères (SHA-256) ou 128 (SHA-512)" />
            <small class="sec-help">Laissez vide pour calculer simplement les deux empreintes. Renseignez-en une (64 caractères hexadécimaux pour SHA-256, 128 pour SHA-512) pour vérifier qu’un fichier correspond exactement.</small>
          </div>
        </div>
        ${submitButtonHTML('Calculer les empreintes SHA-256 et SHA-512', 'Fingerprint')}
        ${statusHTML()}
      </form>
      <aside class="result-card file-result sec-result" aria-live="polite">
        <div class="result-head"><span class="result-label">Empreintes SHA-256 et SHA-512</span>${localBadge()}</div>
        <div data-result>${emptyResultHTML(
          'Intégrité vérifiable localement',
          'Les empreintes SHA-256 et SHA-512 sont calculées dans votre navigateur avec WebCrypto. Aucun fichier n’est envoyé.',
        )}</div>
      </aside>
      <p class="note sec-footnote">Le calcul utilise l’API WebCrypto (SHA-256 et SHA-512). Les exports <strong>.sha256</strong> et <strong>.sha512</strong> respectent le format de <code>sha256sum</code> / <code>sha512sum</code> : chaque ligne contient l’empreinte, deux espaces puis le nom du fichier. La vérification compare l’empreinte fournie (64 caractères = SHA-256, 128 = SHA-512) sans tenir compte des majuscules.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const expectedInput = root.querySelector('[data-expected]');
    let busy = false;
    let lastResults = null;

    function resetResult() {
      lastResults = null;
      result.innerHTML = emptyResultHTML(
        'Intégrité vérifiable localement',
        'Les empreintes SHA-256 et SHA-512 sont calculées dans votre navigateur avec WebCrypto. Aucun fichier n’est envoyé.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      multiple: true,
      onChange() {
        resetResult();
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const files = drop.files();
      if (!files.length) {
        const message = 'Ajoutez au moins un fichier pour calculer son empreinte SHA-256.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (total > 500 * 1024 * 1024) {
        const message = `La taille totale (${formatFileSize(total)}) dépasse la limite de 500 Mo pour ce calcul.`;
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const expectedRaw = expectedInput.value;
      const expected = normalizeFingerprint(expectedRaw);
      if (expected && !/^(?:[0-9a-f]{64}|[0-9a-f]{128})$/.test(expected)) {
        const message = 'L’empreinte attendue doit contenir exactement 64 caractères hexadécimaux (SHA-256) ou 128 caractères (SHA-512).';
        result.innerHTML = errorAlertHTML(message, 'Empreinte attendue invalide');
        setStatus(root, message, 'error');
        return;
      }
      if (!globalThis.crypto?.subtle) {
        const message = 'Le calcul des empreintes nécessite une connexion sécurisée (HTTPS) et un navigateur récent.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Calcul des empreintes…');
              result.innerHTML = busyResultHTML('Calcul des empreintes SHA-256 et SHA-512…');
      try {
        const results = [];
        let processed = 0;
        for (const file of files) {
          setStatus(root, `Calcul de l’empreinte… ${processed + 1}/${files.length}`);
          let bytes;
          try {
            bytes = await readBytes(file);
          } catch (error) {
            throw Object.assign(new Error(`Impossible de lire « ${file.name} ».`), { code: 'read' });
          }
          let hash256 = '';
          let hash512 = '';
          try {
            const [digest256, digest512] = await Promise.all([
              globalThis.crypto.subtle.digest('SHA-256', bytes),
              globalThis.crypto.subtle.digest('SHA-512', bytes),
            ]);
            hash256 = toHex(new Uint8Array(digest256));
            hash512 = toHex(new Uint8Array(digest512));
          } finally {
            bytes.fill(0);
          }
          const match = expected ? (expected.length === 128 ? hash512 === expected : hash256 === expected) : null;
          results.push({ name: file.name, size: file.size, hash256, hash512, match });
          processed += 1;
        }
        lastResults = { results, expected: expected || null, files: files.map((file) => ({ name: file.name, size: file.size })) };

        const hasExpected = Boolean(expected);
        const matches = results.filter((item) => item.match === true).length;
        let banner;
        let tone = 'success';
        let statusMessage = '';
        if (hasExpected) {
          if (matches > 0) {
            banner = successAlertHTML(
              'Empreinte vérifiée',
              `${matches} fichier${matches > 1 ? 's correspondent' : ' correspond'} à l’empreinte attendue. L’intégrité est confirmée pour ${matches > 1 ? 'ces fichiers' : 'ce fichier'}.`,
            );
            statusMessage = 'Empreinte vérifiée : le fichier correspond.';
          } else {
            banner = `<div class="sec-alert sec-alert--error" role="status">${icon('CircleAlert')}<div><strong>Empreinte différente</strong><p>Aucun fichier ne correspond à l’empreinte attendue. Le fichier a pu être modifié, corrompu, ou l’empreinte ne correspond pas.</p></div></div>`;
            tone = 'error';
            statusMessage = 'Empreinte différente : aucun fichier ne correspond.';
          }
        } else {
          banner = successAlertHTML(
            'Empreintes calculées',
            `${results.length} fichier${results.length > 1 ? 's' : ''} · empreintes SHA-256 et SHA-512 calculées pour chacun. Téléchargez le fichier .sha256 ou .sha512 pour conserver ou partager les empreintes.`,
          );
          statusMessage = `${results.length} empreinte${results.length > 1 ? 's' : ''} SHA-256 et SHA-512 calculée${results.length > 1 ? 's' : ''}.`;
        }
        const rows = results
          .map((item) => {
            const matchCell = hasExpected
              ? `<td>${
                  item.match
                    ? `<span class="sec-pill sec-pill--ok">${icon('CircleCheck')}<span>Correspond</span></span>`
                    : `<span class="sec-pill sec-pill--bad">${icon('CircleAlert')}<span>Ne correspond pas</span></span>`
                }</td>`
              : '';
            return `<tr>
              <td><span class="sec-hashname">${icon('FileText')}<span>${escapeHtml(item.name)}</span></span></td>
              <td class="sec-nowrap">${escapeHtml(formatFileSize(item.size))}</td>
              <td><code class="sec-hashcode" style="word-break:break-all">${escapeHtml(item.hash256)}</code></td>
              <td><code class="sec-hashcode" style="word-break:break-all">${escapeHtml(item.hash512)}</code></td>
              ${matchCell}
              <td class="sec-nowrap"><div class="inline-actions"><button type="button" class="btn btn--ghost btn--sm" data-copy-hash="${escapeHtml(item.hash256)}" title="Copier l’empreinte SHA-256">${icon('Copy')}<span>256</span></button><button type="button" class="btn btn--ghost btn--sm" data-copy-hash="${escapeHtml(item.hash512)}" title="Copier l’empreinte SHA-512">${icon('Copy')}<span>512</span></button></div></td>
            </tr>`;
          })
          .join('');
        result.innerHTML = `${banner}
          <div class="table-wrap sec-hashtable">
            <table class="data-table">
              <thead><tr><th>Fichier</th><th>Taille</th><th>SHA-256</th><th>SHA-512</th>${hasExpected ? '<th>Vérification</th>' : ''}<th><span class="sr-only">Copier</span></th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
          <div class="sec-actions">
            <button type="button" class="btn btn--ink btn--block" data-hash-download="256">${icon('Download')}<span>Télécharger les empreintes (.sha256)</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hash-download="512">${icon('Download')}<span>Télécharger les empreintes (.sha512)</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-sec-reset>${icon('RefreshCw')}<span>Recommencer</span></button>
          </div>`;
        setStatus(root, statusMessage, tone);
      } catch (error) {
        const message = friendlyError(error, 'Le calcul des empreintes a échoué. Vérifiez les fichiers et réessayez.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', async (event) => {
      const copyBtn = event.target.closest('[data-copy-hash]');
      if (copyBtn) {
        copyText(copyBtn.dataset.copyHash, copyBtn);
        return;
      }
      const downloadBtn = event.target.closest('[data-hash-download]');
      if (downloadBtn && lastResults) {
        const is512 = downloadBtn.dataset.hashDownload === '512';
        const key = is512 ? 'hash512' : 'hash256';
        const ext = is512 ? 'sha512' : 'sha256';
        const lines = lastResults.results
          .map((item) => `${item[key]}  ${item.name.replace(/[\r\n]+/g, ' ')}`)
          .join('\n');
        const fileName =
          lastResults.results.length === 1
            ? `${baseName(lastResults.results[0].name)}.${ext}`
            : `empreintes-${ext}.txt`;
        downloadText(fileName, `${lines}\n`, 'text/plain;charset=utf-8');
        showToast(is512 ? 'Empreintes SHA-512 téléchargées' : 'Empreintes SHA-256 téléchargées');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        expectedInput.value = '';
        resetResult();
      }
    });

    return () => {
      lastResults = null;
    };
  },
};

/* ------------------------------------------------------------------ */
/*  8. Metadata Remover                                                */
/* ------------------------------------------------------------------ */

const METADATA_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.gif,.svg,.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp,image/jpeg,image/png,image/webp,image/gif,image/svg+xml,application/pdf';

function cleanedName(name) {
  const clean = cleanFilename(name, 'fichier');
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return `${clean}-nettoye`;
  return `${clean.slice(0, dot)}-nettoye${clean.slice(dot)}`;
}

const metadataRemover = {
  id: 'metadata-remover',
  title: 'Metadata Remover',
  icon: 'Eraser',
  accent: 'yellow',
  category: 'Sécurité des fichiers',
  description: 'Supprimez les métadonnées personnelles (EXIF, XMP, propriétés, commentaires) de vos images JPG, PNG, WebP, GIF, SVG, PDF, Word, Excel, PowerPoint et OpenDocument.',
  keywords: [
    'métadonnées', 'exif', 'xmp', 'supprimer', 'nettoyer', 'vie privée', 'photo', 'gps', 'localisation',
    'auteur', 'commentaire', 'pdf', 'office', 'word', 'excel', 'png', 'jpeg', 'webp', 'svg', 'anonymiser',
    'metadata remover', 'sécurité',
  ],
  render() {
    return `<div class="sec-tool">
      <div class="tool-grid">
        <form class="tool-form sec-form" data-form novalidate>
          ${dropZoneHTML({
            id: 'mr-file',
            label: 'Déposez votre fichier ici ou cliquez pour parcourir',
            hint: 'JPG, PNG, WebP, GIF, SVG, PDF, Word, Excel, PowerPoint, OpenDocument · 100 Mo maximum',
          })}
          <div class="sec-detected" data-detected hidden></div>
          <p class="sec-hintline">${icon('ShieldCheck')}<span>Le fichier est nettoyé localement. Les images sont traitées sans perte de qualité.</span></p>
          ${submitButtonHTML('Supprimer les métadonnées', 'Eraser')}
          ${statusHTML()}
        </form>
        ${resultCardHTML({
          label: 'Fichier nettoyé',
          emptyTitle: 'Effacez vos traces personnelles',
          emptyText: 'EXIF, GPS, XMP, commentaires, auteur, propriétés du document… Le fichier nettoyé apparaîtra ici, prêt à télécharger.',
        })}
      </div>
      <p class="note sec-footnote">Suppression <strong>sans perte</strong> pour JPG, PNG, WebP et GIF (les pixels restent identiques) et par réécriture pour SVG, PDF, Word, Excel, PowerPoint et OpenDocument. Le profil colorimétrique ICC est conservé. L’orientation EXIF est supprimée avec les autres métadonnées : si une photo en dépend, un avertissement s’affiche et elle peut s’afficher tournée. Les SVG non UTF-8 sont réécrits proprement en UTF-8. Les PDF chiffrés doivent d’abord être déverrouillés avec Unlock My File.</p>
    </div>`;
  },
  init(root) {
    const form = root.querySelector('[data-form]');
    const result = root.querySelector('[data-result]');
    const detected = root.querySelector('[data-detected]');
    let busy = false;
    let output = null;

    function resetResult() {
      if (output?.bytes) output.bytes.fill(0);
      output = null;
      result.innerHTML = emptyResultHTML(
        'Effacez vos traces personnelles',
        'EXIF, GPS, XMP, commentaires, auteur, propriétés du document… Le fichier nettoyé apparaîtra ici, prêt à télécharger.',
      );
      setStatus(root, '');
    }

    const drop = bindDrop(root, {
      onChange(files, error) {
        resetResult();
        const file = files[0];
        if (error) {
          detected.hidden = false;
          detected.innerHTML = errorAlertHTML(error);
          return;
        }
        if (!file) {
          detected.hidden = true;
          detected.innerHTML = '';
          return;
        }
        const ext = extOf(file.name);
        const supported = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];
        const known = supported.includes(ext);
        detected.hidden = false;
        detected.innerHTML = `<span class="sec-detected__label">${icon(known ? 'Eraser' : 'Info')} ${known ? 'Format pris en charge' : 'Format à vérifier'}</span><span>${
          known ? `Nettoyage prévu : ${escapeHtml(ext === 'jpg' || ext === 'jpeg' ? 'JPEG' : ext.toUpperCase())} · ${escapeHtml(formatFileSize(file.size))}.` : 'Le format sera vérifié pendant le nettoyage (voir la liste des formats pris en charge).'
        }</span>`;
      },
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const file = drop.files()[0];
      if (!file) {
        const message = 'Choisissez d’abord un fichier à nettoyer.';
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
        return;
      }
      const sizeError = checkSize(file, 100 * 1024 * 1024, 'Ce fichier dépasse la limite de 100 Mo pour ce traitement.');
      if (sizeError) {
        result.innerHTML = errorAlertHTML(sizeError);
        setStatus(root, sizeError, 'error');
        return;
      }
      busy = true;
      setBusy(root, true, 'Nettoyage en cours…');
      setStatus(root, 'Analyse et suppression des métadonnées…');
      result.innerHTML = busyResultHTML('Nettoyage des métadonnées…');
      let bytes;
      try {
        bytes = await readBytes(file);
        const beforeSize = bytes.length;
        const cleaned = await removeMetadata(bytes, file.name);
        output = {
          name: cleanedName(file.name),
          bytes: cleaned.bytes,
          mime: mimeOfName(file.name, 'application/octet-stream'),
        };
        const removed = cleaned.removed?.length ? cleaned.removed : [];
        const warnings = cleaned.warnings?.length ? cleaned.warnings : [];
        const removedText = removed.length
          ? removed.join(', ')
          : 'Aucune métadonnée personnelle détectée';
        result.innerHTML =
          successAlertHTML(
            'Nettoyage terminé',
            removed.length
              ? `Métadonnées supprimées : ${removed.join(', ')}. Le fichier nettoyé est prêt à être téléchargé.`
              : 'Aucune métadonnée personnelle n’a été détectée dans ce fichier. Une copie nettoyée est tout de même proposée.',
          ) +
          fileCardHTML(output.name, `${cleaned.label || labelForKind(cleaned.kind)} · ${formatFileSize(output.bytes.length)}`) +
          detailsHTML([
            ['Format détecté', cleaned.label || labelForKind(cleaned.kind)],
            ['Métadonnées supprimées', removedText],
            ['Taille', `${formatFileSize(beforeSize)} → ${formatFileSize(output.bytes.length)}`],
          ]) +
          warnings.map((warning) => infoAlertHTML(warning, 'Point d’attention')).join('') +
          downloadActionsHTML('Télécharger le fichier nettoyé');
        setStatus(root, removed.length ? 'Métadonnées supprimées avec succès.' : 'Aucune métadonnée personnelle détectée.', 'success');
      } catch (error) {
        const message = friendlyError(error, 'Le nettoyage des métadonnées a échoué. Vérifiez le format du fichier.');
        result.innerHTML = errorAlertHTML(message);
        setStatus(root, message, 'error');
      } finally {
        if (bytes) bytes.fill(0);
        busy = false;
        setBusy(root, false);
      }
    });

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-sec-download]') && output) {
        downloadBlob(output.name, new Blob([output.bytes], { type: output.mime }));
        showToast('Téléchargement lancé');
        return;
      }
      if (event.target.closest('[data-sec-reset]')) {
        drop.clear();
        detected.hidden = true;
        detected.innerHTML = '';
        resetResult();
      }
    });

    return () => {
      if (output?.bytes) output.bytes.fill(0);
    };
  },
};

/* ------------------------------------------------------------------ */
/*  Export                                                             */
/* ------------------------------------------------------------------ */

export const securiteFichiersTools = [
  protectMyFile,
  unlockMyFile,
  encryptMyFile,
  protectMyPdf,
  protectMyImage,
  secureZip,
  fileIntegrityChecker,
  metadataRemover,
];
