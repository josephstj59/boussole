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
import { CATEGORY, bytesToHex } from './securite.js';
import { SHORTENERS, SUSPICIOUS_TLDS, URGENCY_WORDS, BRAND_WORDS } from './securite-2.js';

function analyzeLink(rawLink, message) {
  const link = String(rawLink || '').trim();
  if (!link) return null;
  const factors = [];
  let score = 0;
  const add = (points, label) => {
    score += points;
    factors.push({ points, label });
  };

  let url;
  try {
    url = new URL(link);
  } catch {
    try {
      url = new URL(`https://${link}`);
      add(6, 'Adresse sans protocole http(s) : vérifiez qu’il s’agit bien d’un lien.');
    } catch {
      return { invalid: true, score: 0, factors: [], verdict: 'Lien illisible', tone: 'ink', advice: 'Vérifiez l’adresse : elle ne ressemble pas à une URL valide.' };
    }
  }

  if (url.protocol === 'http:') add(20, 'Connexion non chiffrée (http) : les données peuvent être interceptées.');
  else if (url.protocol === 'javascript:') add(60, 'Lien de script (javascript:) : ne l’ouvrez pas.');
  else if (!['https:', 'http:'].includes(url.protocol)) add(25, `Protocole inhabituel (${url.protocol}) : vérifiez la destination.`);

  const host = url.hostname.toLowerCase();
  const hostNoWww = host.replace(/^www\./, '');
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) add(15, 'Le lien pointe directement vers une adresse IP, pas vers un nom de site.');
  if (url.username || url.password || link.includes('@')) add(25, 'Le lien contient un « @ » ou des identifiants : la destination affichée peut être trompeuse.');
  if (host.includes('xn--')) add(20, 'Le domaine utilise un nom punycode : il peut imiter un nom connu avec des caractères proches.');
  if (SHORTENERS.has(hostNoWww)) add(15, 'Lien raccourci : la destination réelle est cachée avant l’ouverture.');
  const tld = hostNoWww.split('.').pop();
  if (SUSPICIOUS_TLDS.has(tld)) add(8, `Extension de domaine peu courante (.${tld}) : redoublez de prudence.`);
  if ((hostNoWww.match(/-/g) || []).length >= 3) add(8, 'Le nom de domaine contient beaucoup de tirets.');
  if (hostNoWww.split('.').length > 3) add(8, 'Le domaine a de nombreux sous-domaines : vérifiez le vrai nom du site.');
  if (hostNoWww.length > 35) add(6, 'Le nom de domaine est très long.');
  if (url.port && !['', '80', '443'].includes(url.port)) add(8, `Port réseau inhabituel (${url.port}).`);
  const brand = BRAND_WORDS.find((word) => hostNoWww.includes(word));
  if (brand) add(6, `Le domaine contient « ${brand} », un terme souvent imité : vérifiez l’adresse officielle.`);

  const context = String(message || '').toLowerCase();
  const urgency = URGENCY_WORDS.filter((word) => context.includes(word));
  if (urgency.length) add(Math.min(15, urgency.length * 6), `Le message insiste sur l’urgence (${urgency.slice(0, 3).join(', ')}) : c’est un signal fréquent d’hameçonnage.`);

  score = clamp(score, 0, 100);
  const verdict = score <= 15 ? 'Peu d’alertes automatiques' : score <= 40 ? 'Prudence' : 'Vigilance élevée';
  const tone = score <= 15 ? 'blue' : score <= 40 ? 'yellow' : 'red';
  return {
    invalid: false,
    score,
    factors,
    verdict,
    tone,
    host: hostNoWww,
    advice: 'Ne cliquez pas si vous ne reconnaissez pas l’expéditeur. Ouvrez vous-même le site officiel dans une nouvelle fenêtre, ne communiquez jamais un mot de passe ou un code par message, et contactez l’organisme via un numéro officiel si vous avez un doute.',
  };
}

const liensSuspects = {
  id: 'liens-suspects',
  title: 'Vérifier un lien suspect',
  category: CATEGORY,
  icon: 'ShieldAlert',
  accent: 'red',
  description: 'Repérez les signaux d’alerte d’un lien ou d’un message avant de cliquer.',
  keywords: ['lien', 'suspect', 'phishing', 'hameçonnage', 'arnaque', 'sécurité', 'securite', 'url', 'sms', 'email'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="link-url">Lien à vérifier</label>
            <input class="input" id="link-url" type="text" inputmode="url" autocomplete="off" spellcheck="false" value="https://exemple-securise.com/compte" placeholder="https://…" />
            <p class="hint">Ne visitez pas le lien pour le tester : collez-le simplement ici.</p>
          </div>
          <div class="field">
            <label for="link-message">Texte du message reçu <span class="label-optional">facultatif</span></label>
            <textarea class="textarea" id="link-message" rows="3" placeholder="Ex. : Votre colis est en attente, cliquez vite avant expiration…"></textarea>
          </div>
          <div class="note">${icon('Info')}<p>Cette analyse est locale et indicative. Elle ne consulte aucune base de liens malveillants en temps réel et ne garantit pas qu’un lien est sûr.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Niveau de vigilance</span>${copyButton('link-copy')}</div>
          <div class="result-value" id="link-score">—</div>
          <div class="imc-status-row"><span class="status-pill status-pill--blue" id="link-verdict">—</span></div>
          <p class="result-sub" id="link-summary">Collez un lien pour l’analyser.</p>
          <div class="breakdown" id="link-breakdown"></div>
          <ul class="linkscan-advice" id="link-advice"></ul>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const urlInput = $('link-url');
    const messageInput = $('link-message');
    const scoreEl = $('link-score');
    const verdictEl = $('link-verdict');
    const summaryEl = $('link-summary');
    const breakdownEl = $('link-breakdown');
    const adviceEl = $('link-advice');
    const copyBtn = $('link-copy');
    let copyValue = '';

    function refresh() {
      const info = analyzeLink(urlInput.value, messageInput.value);
      if (!info) {
        scoreEl.textContent = '—';
        verdictEl.textContent = '—';
        verdictEl.className = 'status-pill status-pill--ink';
        summaryEl.textContent = 'Collez un lien pour l’analyser.';
        breakdownEl.innerHTML = '';
        adviceEl.innerHTML = '';
        copyValue = '';
        copyBtn.disabled = true;
        return;
      }
      if (info.invalid) {
        scoreEl.textContent = '—';
        verdictEl.textContent = info.verdict;
        verdictEl.className = 'status-pill status-pill--ink';
        summaryEl.textContent = info.advice;
        breakdownEl.innerHTML = breakdownRows([['Adresse', 'Illisible ou incomplète', true]]);
        adviceEl.innerHTML = '';
        copyValue = '';
        copyBtn.disabled = true;
        return;
      }
      scoreEl.textContent = `${info.score} / 100`;
      verdictEl.textContent = info.verdict;
      verdictEl.className = `status-pill status-pill--${info.tone}`;
      summaryEl.textContent = info.factors.length
        ? `${info.factors.length} signal${info.factors.length > 1 ? 'aux' : ''} repéré${info.factors.length > 1 ? 's' : ''} pour ${info.host}.`
        : `Aucun signal automatique repéré pour ${info.host}. Restez prudent : l’analyse ne prouve pas que le lien est sûr.`;
      breakdownEl.innerHTML = breakdownRows(
        info.factors.length
          ? info.factors.map((factor) => [factor.label, `+ ${factor.points}`, false])
          : [['Signaux automatiques', 'Aucun', true]],
      );
      adviceEl.innerHTML = `<li>${icon('ShieldCheck')}<span>${escapeHtml(info.advice)}</span></li>`;
      copyValue = `Analyse du lien ${info.host} : ${info.verdict} (${info.score}/100). ${info.factors.map((f) => f.label).join(' ')}`;
      copyBtn.disabled = false;
    }

    const debounced = debounce(refresh, 120);
    urlInput.addEventListener('input', debounced);
    messageInput.addEventListener('input', debounced);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
    return () => debounced.cancel();
  },
};

/* ============================ Fuites de données ========================== */

async function sha1Hex(text) {
  if (!globalThis.crypto?.subtle) throw new Error('Le calcul SHA-1 nécessite un contexte sécurisé (HTTPS).');
  const digest = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest)).toUpperCase();
}

const fuitesDonnees = {
  id: 'fuites-donnees',
  title: 'Mot de passe compromis ?',
  category: CATEGORY,
  icon: 'ShieldX',
  accent: 'red',
  description: 'Vérifiez anonymement si un mot de passe apparaît dans des fuites de données connues.',
  keywords: ['fuite', 'fuites', 'données', 'donnees', 'pwned', 'have i been pwned', 'mot de passe', 'compromis', 'sécurité'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="pwn-password">Mot de passe à vérifier</label>
            <input class="input" id="pwn-password" type="password" autocomplete="off" spellcheck="false" placeholder="Saisissez le mot de passe…" />
            <label class="check">
              <input type="checkbox" id="pwn-show" />
              <span class="check__box">${icon('Check')}</span>
              <span class="check__label">Afficher le mot de passe</span>
            </label>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="pwn-check">${icon('ShieldCheck')}<span>Vérifier anonymement</span></button>
          <div class="note">${icon('Info')}<p>La vérification utilise le service Pwned Passwords de Have I Been Pwned. Seuls les 5 premiers caractères de l’empreinte SHA-1 sont envoyés ; le mot de passe complet ne quitte jamais votre navigateur.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat de la vérification</span></div>
          <div class="result-value" id="pwn-result">—</div>
          <p class="result-sub" id="pwn-sub">La vérification n’est lancée qu’après votre clic.</p>
          <div class="breakdown" id="pwn-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const passwordInput = $('pwn-password');
    const show = $('pwn-show');
    const button = $('pwn-check');
    const result = $('pwn-result');
    const sub = $('pwn-sub');
    const breakdown = $('pwn-breakdown');
    let busy = false;

    show.addEventListener('change', () => {
      passwordInput.type = show.checked ? 'text' : 'password';
    });

    button.addEventListener('click', async () => {
      if (busy) return;
      const password = passwordInput.value;
      if (!password) {
        showToast('Saisissez d’abord un mot de passe.');
        passwordInput.focus();
        return;
      }
      busy = true;
      button.disabled = true;
      const idleHtml = button.innerHTML;
      button.innerHTML = `${icon('RefreshCw')}<span>Vérification…</span>`;
      result.textContent = '…';
      sub.textContent = 'Calcul de l’empreinte et consultation du service…';
      breakdown.innerHTML = '';
      try {
        const hash = await sha1Hex(password);
        const prefix = hash.slice(0, 5);
        const suffix = hash.slice(5);
        passwordInput.value = '';
        const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
          method: 'GET',
          headers: { Accept: 'text/plain' },
        });
        if (!response.ok) throw new Error(`Le service a répondu ${response.status}.`);
        const body = await response.text();
        const line = body.split(/\r?\n/).find((entry) => entry.toUpperCase().startsWith(`${suffix}:`));
        const count = line ? Number(line.split(':')[1]) || 0 : 0;
        if (count > 0) {
          result.textContent = `${fmtFlex(count, 0)} fuite${count > 1 ? 's' : ''}`;
          sub.textContent = 'Ce mot de passe apparaît dans des fuites de données publiques. Changez-le partout où vous l’utilisez.';
        } else {
          result.textContent = 'Aucune fuite connue';
          sub.textContent = 'Ce mot de passe n’apparaît pas dans la base consultée. Cela ne garantit pas qu’il soit solide : utilisez un mot de passe unique et long.';
        }
        breakdown.innerHTML = breakdownRows([
          ['Empreinte envoyée', `${prefix}… (5 caractères)`],
          ['Mot de passe transmis', 'Non'],
          ['Source', 'Pwned Passwords — Have I Been Pwned'],
          ['Occurrences connues', count > 0 ? fmtFlex(count, 0) : '0', true],
        ]);
      } catch (error) {
        result.textContent = '—';
        sub.textContent = 'Vérification impossible : le service est peut-être indisponible ou la connexion a échoué. Votre mot de passe n’a pas été envoyé.';
        breakdown.innerHTML = breakdownRows([
          ['Mot de passe transmis', 'Non'],
          ['Cause possible', 'Réseau, service indisponible ou navigateur sans Web Crypto', true],
        ]);
      } finally {
        busy = false;
        button.disabled = false;
        button.innerHTML = idleHtml;
      }
    });
  },
};

/* ================================ QR Wi-Fi =============================== */

const utf8Encoder = new TextEncoder();
qrcode.stringToBytes = (text) => Array.from(utf8Encoder.encode(text));

function drawWifiQR(canvas, payload, size = 512) {
  const qr = qrcode(0, 'M');
  qr.addData(payload);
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
  return { count, scale };
}

const escapeWifiValue = (value) => String(value).replace(/([\\;,:"])/g, '\\$1');

const qrCodeWifi = {
  id: 'qr-code-wifi',
  title: 'QR code Wi-Fi',
  category: CATEGORY,
  icon: 'Wifi',
  accent: 'blue',
  description: 'Créez un QR code pour connecter un téléphone au Wi-Fi sans taper le mot de passe.',
  keywords: ['qr', 'wifi', 'wi-fi', 'réseau', 'reseau', 'mot de passe', 'connexion', 'partage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="wifi-ssid">Nom du réseau (SSID)</label>
            <input class="input" id="wifi-ssid" type="text" autocomplete="off" value="Mon réseau" maxlength="64" />
          </div>
          <div class="field">
            <label for="wifi-password">Mot de passe du réseau</label>
            <input class="input" id="wifi-password" type="password" autocomplete="off" spellcheck="false" placeholder="Mot de passe Wi-Fi…" />
            <label class="check">
              <input type="checkbox" id="wifi-show" />
              <span class="check__box">${icon('Check')}</span>
              <span class="check__label">Afficher le mot de passe</span>
            </label>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="wifi-security">Sécurité</label>
              <div class="select-wrap">
                <select class="select" id="wifi-security">
                  <option value="WPA">WPA / WPA2 / WPA3</option>
                  <option value="WEP">WEP</option>
                  <option value="nopass">Réseau ouvert</option>
                </select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <div class="field">
              <span class="field-label">Options</span>
              <label class="check">
                <input type="checkbox" id="wifi-hidden" />
                <span class="check__box">${icon('Check')}</span>
                <span class="check__label">Réseau masqué</span>
              </label>
            </div>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Le QR code contient le mot de passe Wi-Fi. Ne partagez l’image qu’avec des personnes de confiance. Tout est fabriqué dans votre navigateur.</p></div>
        </div>
        <aside class="result-card qr-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu</span></div>
          <div class="qr-preview" id="wifi-preview">
            <canvas id="wifi-canvas" width="512" height="512" role="img" aria-label="QR code Wi-Fi"></canvas>
            <div class="qr-empty" id="wifi-empty">
              ${icon('Wifi')}
              <p id="wifi-empty-text">Renseignez le nom et le mot de passe du réseau.</p>
            </div>
          </div>
          <p class="qr-meta" id="wifi-meta">512 × 512 px · PNG</p>
          <button type="button" class="btn btn--ink btn--block" id="wifi-download" disabled>${icon('Download')}<span>Télécharger en PNG</span></button>
          <button type="button" class="btn btn--ghost btn--block" id="wifi-copy" disabled>${icon('Copy')}<span>Copier le contenu Wi-Fi</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const ssidInput = $('wifi-ssid');
    const passwordInput = $('wifi-password');
    const show = $('wifi-show');
    const securitySelect = $('wifi-security');
    const hiddenInput = $('wifi-hidden');
    const canvas = $('wifi-canvas');
    const preview = $('wifi-preview');
    const empty = $('wifi-empty');
    const emptyText = $('wifi-empty-text');
    const meta = $('wifi-meta');
    const downloadBtn = $('wifi-download');
    const copyBtn = $('wifi-copy');
    let payload = '';
    let valid = false;

    function buildPayload() {
      const ssid = ssidInput.value.trim();
      const password = passwordInput.value;
      const security = securitySelect.value;
      if (!ssid) return { error: 'Saisissez le nom du réseau.' };
      if (security !== 'nopass' && !password) return { error: 'Saisissez le mot de passe du réseau.' };
      const parts = [`WIFI:T:${security};`, `S:${escapeWifiValue(ssid)};`];
      if (security !== 'nopass') parts.push(`P:${escapeWifiValue(password)};`);
      if (hiddenInput.checked) parts.push('H:true;');
      parts.push(';');
      return { payload: parts.join('') };
    }

    function refresh() {
      const built = buildPayload();
      if (built.error) {
        valid = false;
        payload = '';
        canvas.hidden = true;
        empty.hidden = false;
        preview.classList.remove('has-code');
        emptyText.textContent = built.error;
        meta.textContent = 'En attente des informations du réseau';
        downloadBtn.disabled = true;
        copyBtn.disabled = true;
        return;
      }
      try {
        const { count } = drawWifiQR(canvas, built.payload, 512);
        payload = built.payload;
        valid = true;
        canvas.hidden = false;
        empty.hidden = true;
        preview.classList.add('has-code');
        canvas.setAttribute('aria-label', `QR code Wi-Fi pour le réseau ${ssidInput.value.trim()}`);
        meta.textContent = `512 × 512 px · ${count} × ${count} modules · ${securitySelect.options[securitySelect.selectedIndex].textContent}`;
        downloadBtn.disabled = false;
        copyBtn.disabled = false;
      } catch {
        valid = false;
        payload = '';
        canvas.hidden = true;
        empty.hidden = false;
        preview.classList.remove('has-code');
        emptyText.textContent = 'Le contenu est trop long pour un QR code. Raccourcissez le nom ou le mot de passe.';
        meta.textContent = 'Contenu trop long';
        downloadBtn.disabled = true;
        copyBtn.disabled = true;
      }
    }

    const debounced = debounce(refresh, 100);
    show.addEventListener('change', () => { passwordInput.type = show.checked ? 'text' : 'password'; });
    [ssidInput, passwordInput].forEach((input) => input.addEventListener('input', debounced));
    [securitySelect, hiddenInput].forEach((input) => input.addEventListener('change', refresh));
    downloadBtn.addEventListener('click', () => {
      if (!valid) return;
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('Téléchargement impossible.');
          return;
        }
        downloadBlob('qr-code-wifi-boussole.png', blob);
        showToast('QR code Wi-Fi téléchargé');
      }, 'image/png');
    });
    copyBtn.addEventListener('click', () => copyText(payload, copyBtn));
    refresh();
    return () => debounced.cancel();
  },
};

/* ============================= Coffre-fort =============================== */

const VAULT_KEY = 'boussole:tool:coffre-fort:v1';
export const VAULT_ITERATIONS = 210000;

export async function deriveVaultKey(password, salt) {
  if (!globalThis.crypto?.subtle) throw new Error('Le chiffrement nécessite un contexte sécurisé (HTTPS).');
  const material = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: VAULT_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function loadVault() {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((note) => note && note.id && note.title && note.cipher && note.salt && note.iv) : [];
  } catch {
    return [];
  }
}

export function saveVault(notes) {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(notes));
    return true;
  } catch {
    showToast('Stockage local indisponible : la note reste seulement en mémoire.');
    return false;
  }
}

export const securiteTools3 = [
  liensSuspects,
  fuitesDonnees,
  qrCodeWifi,
];
