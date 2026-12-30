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
import { CATEGORY, bytesToBase64, base64ToBytes, md5Hex } from './securite.js';

const hashMd5 = textTool({
  id: 'hash-md5',
  title: 'Empreinte MD5',
  category: CATEGORY,
  icon: 'Hash',
  accent: 'ink',
  description: 'Calculez l’empreinte MD5 d’un texte, utile pour des vérifications non sensibles.',
  keywords: ['md5', 'hash', 'empreinte', 'checksum', 'intégrité', 'cryptographie'],
  inputLabel: 'Texte à hacher',
  placeholder: 'Saisissez le texte à transformer en MD5…',
  defaultValue: 'abc',
  actionLabel: 'Calculer le MD5',
  outputLabel: 'Empreinte MD5',
  downloadExt: '.txt',
  downloadName: 'empreinte-md5',
  note: 'MD5 est rapide mais obsolète pour la sécurité : ne l’utilisez pas pour protéger un mot de passe. Il reste pratique pour vérifier une somme de contrôle.',
  run(input) {
    const byteLength = new TextEncoder().encode(input).byteLength;
    return {
      output: md5Hex(input),
      note: `MD5 · ${byteLength} octet${byteLength > 1 ? 's' : ''} · hexadécimal`,
    };
  },
});

/* ================================= Base64 ================================ */

function decodeBase64Strict(input) {
  let raw = String(input ?? '').trim();
  // Accepte une data URL : on récupère sa partie Base64 et son type MIME éventuel.
  let mime = '';
  const dataUrl = /^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(raw);
  if (dataUrl) {
    mime = dataUrl[1] || '';
    raw = dataUrl[2];
  }
  const cleaned = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned) throw new Error('La chaîne Base64 est vide.');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) throw new Error('Cette chaîne ne ressemble pas à du Base64 valide (caractères autorisés : A-Z, a-z, 0-9, +, /, =).');
  const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
  let bytes;
  try {
    bytes = base64ToBytes(padded);
  } catch {
    throw new Error('Base64 invalide : vérifiez la chaîne et réessayez.');
  }
  return { bytes, mime };
}

const base64Tool = {
  id: 'base64',
  title: 'Encodeur Base64 (texte et fichiers)',
  category: CATEGORY,
  icon: 'Binary',
  accent: 'yellow',
  description: 'Encodez ou décodez du texte et des fichiers en Base64, avec un support complet des accents et des data URLs.',
  keywords: ['base64', 'encoder', 'décoder', 'decoder', 'texte', 'utf-8', 'conversion', 'fichier', 'file', 'data url', 'base64 file encoder'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="b64-mode">Sens de la conversion</label>
            <div class="select-wrap"><select class="select" id="b64-mode">
              <option value="encode">Encoder en Base64</option>
              <option value="decode">Décoder du Base64</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="field">
            <label for="b64-input">Texte ou Base64</label>
            <textarea class="textarea" id="b64-input" rows="6" spellcheck="false" placeholder="Collez votre texte ou votre chaîne Base64…">Bonjour Boussole !</textarea>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="b64-run">${icon('Binary')}<span>Convertir le texte</span></button>
          <hr class="plus-divider" />
          <div class="field">
            <label for="b64-file" data-b64="file-label">Ou encoder un fichier en Base64</label>
            <input class="input" id="b64-file" type="file" />
            <p class="hint" data-b64="file-hint">Le fichier est lu localement (10 Mo maximum). Le résultat Base64 peut être copié ou téléchargé en .txt.</p>
          </div>
          <p class="plus-status" id="b64-file-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Base64 n’est pas du chiffrement : n’importe qui peut décoder le contenu. Utilisez-le pour transporter des données, pas pour les protéger.</p></div>
        </div>
        <aside class="result-card text-result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat</span>${copyButton('base64-copy')}</div>
          <pre class="text-output" id="base64-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <p class="text-output__note" id="base64-note" hidden></p>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="base64-download" disabled>${icon('Download')}<span>Télécharger le résultat</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const modeSelect = $('b64-mode');
    const input = $('b64-input');
    const runBtn = $('b64-run');
    const fileInput = $('b64-file');
    const fileLabel = root.querySelector('[data-b64="file-label"]');
    const fileHint = root.querySelector('[data-b64="file-hint"]');
    const fileStatus = $('b64-file-status');
    const outputEl = $('base64-output');
    const noteEl = $('base64-note');
    const copyBtn = $('base64-copy');
    const downloadBtn = $('base64-download');
    let currentOutput = '';
    let downloadSpec = null;

    function showEmptyResult(message = 'Le résultat apparaîtra ici.') {
      currentOutput = '';
      downloadSpec = null;
      outputEl.textContent = message;
      outputEl.classList.remove('has-content');
      noteEl.hidden = true;
      noteEl.textContent = '';
      noteEl.classList.remove('is-error');
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
    }

    function showResult(text, note, { error = false, previewLimit = 0, download = null } = {}) {
      currentOutput = text;
      downloadSpec = download;
      outputEl.textContent = previewLimit && text.length > previewLimit ? `${text.slice(0, previewLimit)}\n\n… (aperçu tronqué : ${text.length.toLocaleString('fr-FR')} caractères au total, utilisez Copier ou Télécharger)` : text;
      outputEl.classList.add('has-content');
      noteEl.hidden = !note;
      noteEl.textContent = note || '';
      noteEl.classList.toggle('is-error', error);
      copyBtn.disabled = Boolean(error) || !text;
      downloadBtn.disabled = Boolean(error) || !download;
    }

    function updateFileLabel() {
      const decode = modeSelect.value === 'decode';
      fileLabel.textContent = decode ? 'Ou charger un fichier .txt contenant du Base64 à décoder' : 'Ou encoder un fichier en Base64';
      fileHint.textContent = decode
        ? 'Le fichier texte est lu localement (10 Mo maximum) ; le contenu décodé est proposé au téléchargement.'
        : 'Le fichier est lu localement (10 Mo maximum). Le résultat Base64 peut être copié ou téléchargé en .txt.';
      fileStatus.textContent = '';
    }

    function convertText() {
      const direction = modeSelect.value;
      const value = input.value;
      if (!value.trim()) {
        showEmptyResult();
        return;
      }
      try {
        if (direction === 'decode') {
          const { bytes } = decodeBase64Strict(value);
          let text;
          try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch {
            throw new Error('Le contenu décodé n’est pas du texte UTF-8 valide. Pour un fichier binaire, utilisez la section « charger un fichier » ci-dessous.');
          }
          showResult(text, `Décodage Base64 · ${bytes.byteLength} octet${bytes.byteLength > 1 ? 's' : ''} · texte UTF-8`, {
            download: { name: 'boussole-base64-decode.txt', mime: 'text/plain;charset=utf-8', text },
          });
        } else {
          const bytes = new TextEncoder().encode(value);
          const encoded = bytesToBase64(bytes);
          showResult(encoded, `Encodage Base64 · ${bytes.byteLength} octet${bytes.byteLength > 1 ? 's' : ''} UTF-8`, {
            download: { name: 'boussole-base64.txt', mime: 'text/plain;charset=utf-8', text: encoded },
          });
        }
      } catch (error) {
        showResult(error?.message || 'Conversion impossible.', error?.message || 'Conversion impossible.', { error: true });
      }
    }

    modeSelect.addEventListener('change', () => {
      updateFileLabel();
      fileInput.value = '';
      convertText();
    });
    input.addEventListener('input', () => {
      clearTimeout(convertText._timer);
      convertText._timer = setTimeout(convertText, 160);
    });
    runBtn.addEventListener('click', convertText);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const direction = modeSelect.value;
      if (file.size > 10 * 1024 * 1024) {
        fileStatus.textContent = 'Ce fichier dépasse 10 Mo.';
        fileStatus.dataset.tone = 'error';
        return;
      }
      fileStatus.dataset.tone = '';
      fileStatus.textContent = 'Lecture du fichier…';
      try {
        if (direction === 'encode') {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const encoded = bytesToBase64(bytes);
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'fichier';
          showResult(encoded, `Fichier « ${file.name} » encodé · ${bytes.byteLength.toLocaleString('fr-FR')} octet${bytes.byteLength > 1 ? 's' : ''} → ${encoded.length.toLocaleString('fr-FR')} caractères Base64`, {
            previewLimit: 6000,
            download: { name: `${baseName}.base64.txt`, mime: 'text/plain;charset=utf-8', text: encoded },
          });
          fileStatus.textContent = `« ${file.name} » encodé en Base64.`;
          fileStatus.dataset.tone = 'success';
        } else {
          const text = await file.text();
          const { bytes, mime } = decodeBase64Strict(text);
          let decodedText = null;
          try {
            decodedText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch {
            decodedText = null;
          }
          const baseName = file.name.replace(/\.(txt|b64|base64)$/i, '').replace(/\.[^.]+$/, '') || 'fichier';
          if (decodedText !== null && !bytes.includes(0)) {
            showResult(decodedText, `Fichier Base64 décodé · ${bytes.byteLength.toLocaleString('fr-FR')} octet${bytes.byteLength > 1 ? 's' : ''} · texte UTF-8`, {
              previewLimit: 20000,
              download: { name: `${baseName}-decode.txt`, mime: 'text/plain;charset=utf-8', text: decodedText },
            });
          } else {
            const ext = mime && mime.startsWith('image/') ? mime.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg') : 'bin';
            showResult(`Fichier binaire décodé : ${bytes.byteLength.toLocaleString('fr-FR')} octet${bytes.byteLength > 1 ? 's' : ''}. Utilisez le bouton « Télécharger le résultat » pour récupérer le fichier.`, `Décodage Base64 · fichier binaire${mime ? ` (${mime})` : ''}`, {
              download: { name: `${baseName}-decode.${ext}`, mime: mime || 'application/octet-stream', bytes },
            });
          }
          fileStatus.textContent = `Fichier « ${file.name} » décodé (${bytes.byteLength.toLocaleString('fr-FR')} octets).`;
          fileStatus.dataset.tone = 'success';
        }
      } catch (error) {
        fileStatus.textContent = error?.message || 'Traitement du fichier impossible.';
        fileStatus.dataset.tone = 'error';
      }
    });

    copyBtn.addEventListener('click', () => {
      if (currentOutput) copyText(currentOutput, copyBtn);
    });
    downloadBtn.addEventListener('click', () => {
      if (!downloadSpec) return;
      if (downloadSpec.bytes) {
        downloadBlob(downloadSpec.name, new Blob([downloadSpec.bytes], { type: downloadSpec.mime || 'application/octet-stream' }));
      } else {
        downloadBlob(downloadSpec.name, new Blob([downloadSpec.text], { type: downloadSpec.mime || 'text/plain;charset=utf-8' }));
      }
      showToast('Résultat téléchargé');
    });

    updateFileLabel();
    convertText();
    return () => clearTimeout(convertText._timer);
  },
};

/* ================================= URL =================================== */

const urlCodec = textTool({
  id: 'url-codec',
  title: 'Encodeur d’URL',
  category: CATEGORY,
  icon: 'Link2',
  accent: 'blue',
  description: 'Rendez un texte transportable dans une adresse web, ou décodez une URL.',
  keywords: ['url', 'uri', 'encoder', 'décoder', 'decoder', 'pourcentage', 'lien', 'adresse'],
  inputLabel: 'Texte ou URL',
  placeholder: 'Collez votre texte ou votre URL…',
  defaultValue: 'Bonjour le monde & plus ?',
  controls: [
    { id: 'mode', label: 'Sens', type: 'select', default: 'encode', options: [
      { value: 'encode', label: 'Encoder' },
      { value: 'decode', label: 'Décoder' },
    ] },
    { id: 'portee', label: 'Portée', type: 'select', default: 'component', options: [
      { value: 'component', label: 'Composant (recommandé)' },
      { value: 'full', label: 'URL complète' },
    ] },
  ],
  outputLabel: 'Résultat',
  note: 'L’encodage URL rend un texte lisible par un navigateur. Il ne le protège pas : il ne s’agit pas de chiffrement.',
  run(input, values) {
    try {
      if (values.mode === 'decode') {
        return {
          output: values.portee === 'full' ? decodeURI(input) : decodeURIComponent(input),
          note: 'Décodage URL',
        };
      }
      return {
        output: values.portee === 'full' ? encodeURI(input) : encodeURIComponent(input),
        note: 'Encodage URL',
      };
    } catch {
      throw new Error('Cette URL contient une séquence d’échappement invalide.');
    }
  },
});

/* ================================= HTML ================================== */

const HTML_NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '©', reg: '®', trade: '™', hellip: '…', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  mdash: '—', ndash: '–', euro: '€', pound: '£', yen: '¥', cent: '¢', curren: '¤', deg: '°',
  times: '×', divide: '÷', plusmn: '±', micro: 'µ', para: '¶', sect: '§', middot: '·', bull: '•',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ugrave: 'ù',
  ecirc: 'ê', ocirc: 'ô', icirc: 'î', acirc: 'â', ucirc: 'û', icirc: 'î', iuml: 'ï',
  euml: 'ë', uuml: 'ü', oelig: 'œ', OElig: 'Œ', aelig: 'æ', AElig: 'Æ', szlig: 'ß',
  Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', Ugrave: 'Ù', Ecirc: 'Ê', Ocirc: 'Ô',
  Euml: 'Ë', Icirc: 'Î', Iuml: 'Ï', Uuml: 'Ü', Yuml: 'Ÿ', yuml: 'ÿ',
  Egrave: 'È', Igrave: 'Ì', Ograve: 'Ò', Ucirc: 'Û',
  iacute: 'í', igrave: 'ì', oacute: 'ó', ograve: 'ò', uacute: 'ú', yacute: 'ý',
  atilde: 'ã', otilde: 'õ', ntilde: 'ñ', ccedil: 'ç',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d', shy: '\u00ad',
  iexcl: '¡', iquest: '¿', brvbar: '¦', uml: '¨', ordf: 'ª', ordm: 'º', not: '¬', macr: '¯', acute: '´', cedil: '¸',
  sup1: '¹', sup2: '²', sup3: '³', frac14: '¼', frac12: '½', frac34: '¾',
  larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', le: '≤', ge: '≥', ne: '≠', infin: '∞', asymp: '≈', radic: '√',
  sum: '∑', prod: '∏', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', pi: 'π', sigma: 'σ', omega: 'ω', Omega: 'Ω',
};

const htmlCodec = textTool({
  id: 'html-codec',
  title: 'Encodeur HTML',
  category: CATEGORY,
  icon: 'CodeXml',
  accent: 'red',
  description: 'Encodez les caractères spéciaux HTML (ou tout le texte en entités numériques) et décodez les entités nommées ou numériques.',
  keywords: ['html', 'entités', 'entites', 'encoder', 'décoder', 'decoder', 'caractères spéciaux', 'code', 'html entity encoder'],
  inputLabel: 'Texte ou code HTML',
  placeholder: 'Collez votre texte ou vos entités HTML…',
  defaultValue: '<p>Bonjour & "bienvenue"</p>',
  controls: [
    { id: 'mode', label: 'Sens', type: 'select', default: 'encode', options: [
      { value: 'encode', label: 'Encoder les caractères HTML essentiels' },
      { value: 'encode-all', label: 'Encoder tout en entités numériques (accents inclus)' },
      { value: 'decode', label: 'Décoder les entités HTML' },
    ] },
  ],
  outputLabel: 'Résultat',
  note: 'Le résultat est affiché comme du texte, jamais exécuté comme du HTML. L’encodage évite qu’un texte soit interprété comme du balisage ; le décodage reconnaît les entités nommées usuelles et toutes les entités numériques (décimales ou hexadécimales).',
  run(input, values) {
    if (values.mode === 'encode') {
      const output = input
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
      return { output, note: 'Encodage des cinq caractères HTML principaux' };
    }
    if (values.mode === 'encode-all') {
      let output = '';
      for (const char of input) {
        const code = char.codePointAt(0);
        if (char === '&') output += '&amp;';
        else if (char === '<') output += '&lt;';
        else if (char === '>') output += '&gt;';
        else if (char === '"') output += '&quot;';
        else if (char === "'") output += '&#39;';
        else if (code > 126 || code < 32) output += `&#${code};`;
        else output += char;
      }
      return { output, note: 'Encodage complet : caractères essentiels et entités numériques pour les accents et symboles (UTF-8)' };
    }
    const output = input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity) => {
      if (entity[0] === '#') {
        const hex = entity[1]?.toLowerCase() === 'x';
        const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      return HTML_NAMED[entity] ?? HTML_NAMED[entity.toLowerCase()] ?? match;
    });
    return { output, note: 'Décodage des entités HTML nommées et numériques reconnues' };
  },
});

/* =============================== Lien suspect ============================ */

export const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly',
  'cutt.ly', 'rebrand.ly', 'shorturl.at', 'lnkd.in', 'rb.gy', 'tiny.cc',
  's.id', 'v.gd', 'qr.ae', 't.ly', 'shorte.st',
]);
export const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'top', 'xyz', 'click', 'link', 'gq', 'tk', 'ml', 'cf', 'work', 'support', 'rest', 'cam', 'surf', 'monster']);
export const URGENCY_WORDS = ['urgent', 'urgence', 'immédiat', 'immediat', 'sous 24h', 'sous 48h', 'suspendu', 'suspendue', 'expiré', 'expire', 'expirée', 'clôturé', 'cloture', 'dernière chance', 'derniere chance', 'cliquez vite', 'colis en attente', 'remboursement', 'amende', 'compte bloqué', 'compte bloque', 'vérification immédiate', 'verification immediate'];
export const BRAND_WORDS = ['impots', 'ameli', 'cpam', 'assurance-maladie', 'banque', 'paypal', 'laposte', 'chronopost', 'colissimo', 'sfr', 'orange', 'edf', 'netflix', 'amazon', 'apple', 'microsoft', 'service-public', 'caf', 'urssaf', 'livraison', 'colis', 'mot-de-passe', 'connexion'];

export const securiteTools2 = [
  hashMd5,
  base64Tool,
  urlCodec,
  htmlCodec,
];
