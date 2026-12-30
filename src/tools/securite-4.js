import './securite.css';
import qrcode from 'qrcode-generator';
import {
  icon, fmtFlex, copyText, escapeHtml, showToast, copyButton, breakdownRows,
  formatFileSize, debounce,
} from '../lib/ui.js';
import { secureRandomInt, clamp } from '../lib/calc.js';
import {
  textTool, generatorTool, downloadBlob, fileToDataURL, loadImage, uid,
} from '../lib/toolkit.js';
import { CATEGORY, bytesToBase64, base64ToBytes, randomBytes } from './securite.js';
import { VAULT_ITERATIONS, deriveVaultKey, loadVault, saveVault } from './securite-3.js';

const coffreFortNotes = {
  id: 'coffre-fort-notes',
  title: 'Coffre-fort de notes',
  category: CATEGORY,
  icon: 'NotebookPen',
  accent: 'ink',
  description: 'Gardez des notes sensibles chiffrées dans votre navigateur, avec un mot de passe.',
  keywords: ['coffre', 'notes', 'chiffrement', 'chiffrer', 'mot de passe', 'secret', 'local', 'aes', 'confidentiel'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="vault-title">Titre de la note</label>
            <input class="input" id="vault-title" type="text" autocomplete="off" maxlength="80" placeholder="Ex. : code de la cave" />
          </div>
          <div class="field">
            <label for="vault-secret">Contenu secret</label>
            <textarea class="textarea" id="vault-secret" rows="5" autocomplete="off" spellcheck="false" placeholder="Écrivez ici ce que vous voulez garder confidentiel…"></textarea>
          </div>
          <div class="field">
            <label for="vault-password">Mot de passe du coffre</label>
            <input class="input" id="vault-password" type="password" autocomplete="new-password" placeholder="Au moins 8 caractères…" />
            <label class="check">
              <input type="checkbox" id="vault-show" />
              <span class="check__box">${icon('Check')}</span>
              <span class="check__label">Afficher le mot de passe</span>
            </label>
            <p class="hint">Ce mot de passe n’est pas stocké. S’il est oublié, le contenu chiffré ne peut pas être récupéré.</p>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="vault-save">${icon('Lock')}<span>Chiffrer et enregistrer</span></button>
          <div class="note">${icon('ShieldCheck')}<p>Chiffrement AES-GCM 256 bits avec une clé dérivée par PBKDF2-SHA256 (${fmtFlex(VAULT_ITERATIONS, 0)} itérations). Les titres restent lisibles ; le contenu est chiffré.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Notes chiffrées</span><span class="vault-count" id="vault-count">0</span></div>
          <div class="vault-list" id="vault-list"></div>
          <div class="vault-reader" id="vault-reader" hidden>
            <div class="vault-reader__head">
              <strong id="vault-reader-title"></strong>
              <button type="button" class="text-btn" id="vault-hide">${icon('EyeOff')}<span>Masquer</span></button>
            </div>
            <pre class="vault-content" id="vault-content"></pre>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const titleInput = $('vault-title');
    const secretInput = $('vault-secret');
    const passwordInput = $('vault-password');
    const show = $('vault-show');
    const saveBtn = $('vault-save');
    const list = $('vault-list');
    const count = $('vault-count');
    const reader = $('vault-reader');
    const readerTitle = $('vault-reader-title');
    const readerContent = $('vault-content');
    let notes = loadVault();
    let readingId = null;

    show.addEventListener('change', () => {
      passwordInput.type = show.checked ? 'text' : 'password';
    });

    function hideReader() {
      readingId = null;
      reader.hidden = true;
      readerTitle.textContent = '';
      readerContent.textContent = '';
    }

    function renderList() {
      count.textContent = String(notes.length);
      if (!notes.length) {
        list.innerHTML = '<p class="vault-empty">Aucune note chiffrée pour l’instant. Ajoutez-en une à gauche.</p>';
        return;
      }
      list.innerHTML = notes.map((note) => `
        <article class="vault-note" data-id="${escapeHtml(note.id)}">
          <div class="vault-note__head">
            <div>
              <h3>${escapeHtml(note.title)}</h3>
              <small>${new Date(note.createdAt || Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })} · <span class="vault-badge">${icon('Lock')} Chiffré</span></small>
            </div>
            <button type="button" class="tracker-del" data-vault-delete="${escapeHtml(note.id)}" aria-label="Supprimer la note : ${escapeHtml(note.title)}" title="Supprimer">${icon('X')}</button>
          </div>
          <div class="vault-note__actions">
            <button type="button" class="btn btn--ghost btn--sm" data-vault-read="${escapeHtml(note.id)}">${icon('Eye')}<span>Lire</span></button>
          </div>
        </article>`).join('');
      list.querySelectorAll('[data-vault-read]').forEach((button) => {
        button.addEventListener('click', () => readNote(button.dataset.vaultRead));
      });
      list.querySelectorAll('[data-vault-delete]').forEach((button) => {
        button.addEventListener('click', () => {
          notes = notes.filter((note) => note.id !== button.dataset.vaultDelete);
          saveVault(notes);
          if (readingId === button.dataset.vaultDelete) hideReader();
          renderList();
          showToast('Note supprimée.');
        });
      });
    }

    async function readNote(noteId) {
      const note = notes.find((item) => item.id === noteId);
      if (!note) return;
      const password = passwordInput.value;
      if (!password) {
        showToast('Saisissez le mot de passe du coffre pour lire la note.');
        passwordInput.focus();
        return;
      }
      try {
        const salt = base64ToBytes(note.salt);
        const iv = base64ToBytes(note.iv);
        const key = await deriveVaultKey(password, salt);
        const plain = await globalThis.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv },
          key,
          base64ToBytes(note.cipher),
        );
        readingId = note.id;
        readerTitle.textContent = note.title;
        readerContent.textContent = new TextDecoder().decode(plain);
        reader.hidden = false;
        reader.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {
        hideReader();
        showToast('Mot de passe incorrect ou note altérée.');
      }
    }

    saveBtn.addEventListener('click', async () => {
      const title = titleInput.value.trim();
      const secret = secretInput.value;
      const password = passwordInput.value;
      if (!title) {
        showToast('Donnez un titre à la note.');
        titleInput.focus();
        return;
      }
      if (!secret.trim()) {
        showToast('Écrivez le contenu à chiffrer.');
        secretInput.focus();
        return;
      }
      if (password.length < 8) {
        showToast('Choisissez un mot de passe d’au moins 8 caractères.');
        passwordInput.focus();
        return;
      }
      saveBtn.disabled = true;
      const idleHtml = saveBtn.innerHTML;
      saveBtn.innerHTML = `${icon('RefreshCw')}<span>Chiffrement…</span>`;
      try {
        const salt = randomBytes(16);
        const iv = randomBytes(12);
        const key = await deriveVaultKey(password, salt);
        const cipher = await globalThis.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          key,
          new TextEncoder().encode(secret),
        );
        notes.unshift({
          id: uid('vault'),
          title,
          cipher: bytesToBase64(new Uint8Array(cipher)),
          salt: bytesToBase64(salt),
          iv: bytesToBase64(iv),
          createdAt: Date.now(),
        });
        saveVault(notes);
        renderList();
        titleInput.value = '';
        secretInput.value = '';
        passwordInput.value = '';
        show.checked = false;
        passwordInput.type = 'password';
        showToast('Note chiffrée et enregistrée.');
      } catch (error) {
        showToast(error?.message || 'Chiffrement impossible dans ce navigateur.');
      } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = idleHtml;
      }
    });

    $('vault-hide').addEventListener('click', hideReader);
    renderList();
  },
};

/* ============================ Métadonnées image ========================== */

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'];
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const metadonneesImages = {
  id: 'metadonnees-images',
  title: 'Retirer les métadonnées d’une image',
  category: CATEGORY,
  icon: 'FileImage',
  accent: 'yellow',
  description: 'Ré-encodez une image pour retirer les données EXIF, dont la localisation GPS.',
  keywords: ['métadonnées', 'metadonnees', 'exif', 'gps', 'image', 'photo', 'confidentialité', 'nettoyer', 'supprimer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="meta-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image</strong>
            <small>JPEG, PNG, WebP, GIF, AVIF ou BMP · 25 Mo maximum</small>
            <input id="meta-file" type="file" accept="image/*" />
          </label>
          <div class="field">
            <label for="meta-format">Format de sortie</label>
            <div class="select-wrap">
              <select class="select" id="meta-format">
                <option value="image/png">PNG (sans perte)</option>
                <option value="image/jpeg">JPEG (plus léger)</option>
                <option value="image/webp">WebP (moderne)</option>
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Le ré-encodage retire les métadonnées EXIF/GPS. Il peut aussi modifier légèrement la qualité et ne conserve pas les données de retouche. Aucun fichier n’est envoyé.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Image nettoyée</span></div>
          <div class="preview-box" id="meta-preview-box">
            <p class="tracker-empty" id="meta-empty">Choisissez une image pour voir l’aperçu.</p>
            <img id="meta-preview" alt="Aperçu de l’image nettoyée" hidden />
          </div>
          <p class="result-sub" id="meta-sub">Aucun fichier sélectionné.</p>
          <div class="breakdown" id="meta-breakdown"></div>
          <button type="button" class="btn btn--ink btn--block" id="meta-download" disabled>${icon('Download')}<span>Télécharger l’image nettoyée</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('meta-file');
    const formatSelect = $('meta-format');
    const preview = $('meta-preview');
    const empty = $('meta-empty');
    const sub = $('meta-sub');
    const breakdown = $('meta-breakdown');
    const downloadBtn = $('meta-download');
    let originalFile = null;
    let image = null;
    let cleanedBlob = null;
    let previewUrl = '';

    function setEmpty(message) {
      cleanedBlob = null;
      downloadBtn.disabled = true;
      preview.hidden = true;
      empty.hidden = false;
      empty.textContent = message;
      sub.textContent = 'Aucun fichier prêt à télécharger.';
      breakdown.innerHTML = '';
    }

    function processImage() {
      if (!image) return;
      const mime = formatSelect.value;
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(image, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) {
          setEmpty('Ce navigateur ne peut pas encoder ce format. Essayez PNG ou JPEG.');
          return;
        }
        cleanedBlob = blob;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(blob);
        preview.src = previewUrl;
        preview.hidden = false;
        empty.hidden = true;
        downloadBtn.disabled = false;
        sub.textContent = `${canvas.width} × ${canvas.height} px · ${formatFileSize(originalFile.size)} avant · ${formatFileSize(blob.size)} après`;
        breakdown.innerHTML = breakdownRows([
          ['Dimensions', `${canvas.width} × ${canvas.height} px`],
          ['Poids d’origine', formatFileSize(originalFile.size)],
          ['Poids nettoyé', formatFileSize(blob.size)],
          ['Format de sortie', ext.toUpperCase()],
          ['Métadonnées', 'EXIF/GPS retirés par ré-encodage', true],
        ]);
      }, mime, 0.92);
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!IMAGE_TYPES.includes(file.type) && !file.type.startsWith('image/')) {
        showToast('Choisissez un fichier image.');
        fileInput.value = '';
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        showToast('Image trop lourde : 25 Mo maximum.');
        fileInput.value = '';
        return;
      }
      originalFile = file;
      try {
        const dataUrl = await fileToDataURL(file);
        image = await loadImage(dataUrl);
        processImage();
      } catch (error) {
        setEmpty(error?.message || 'Impossible de lire cette image.');
        showToast('Image illisible ou format non pris en charge.');
      }
    });

    formatSelect.addEventListener('change', processImage);
    downloadBtn.addEventListener('click', () => {
      if (!cleanedBlob) return;
      const mime = formatSelect.value;
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
      downloadBlob(`image-sans-metadonnees.${ext}`, cleanedBlob);
      showToast('Image nettoyée téléchargée');
    });
    setEmpty('Choisissez une image pour voir l’aperçu.');
  },
};

/* ================================ Export ================================= */

export const securiteTools4 = [
  coffreFortNotes,
  metadonneesImages,
];
