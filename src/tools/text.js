import qrcode from 'qrcode-generator';
import {
  buildPassword, passwordStrength, analyzeText, topWords, TEXT_TRANSFORMS,
  integerToFrenchWords, amountToFrenchEuros, clamp,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, segHTML, bindTabs, copyText, showToast, escapeHtml,
  formatFileSize, debounce, copyButton, breakdownRows,
} from '../lib/ui.js';

const checkMarkup = (id, label, sub, checked = true) => `
  <label class="check">
    <input type="checkbox" id="${id}"${checked ? ' checked' : ''} />
    <span class="check__box">${icon('Check')}</span>
    <span class="check__label">${escapeHtml(label)}${sub ? ` <small>${escapeHtml(sub)}</small>` : ''}</span>
  </label>`;

/* ================================ Mot de passe ========================== */

const motdepasse = {
  id: 'motdepasse',
  title: 'Générateur de mot de passe',
  category: 'Sécurité & confidentialité',
  icon: 'KeyRound',
  accent: 'blue',
  description: 'Créez un mot de passe solide, sur mesure, sans qu’il quitte votre écran.',
  keywords: ['mot de passe', 'password', 'sécurité', 'sécurisé', 'générateur', 'compte', 'connexion', 'aléatoire'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <div class="field-label-row">
              <label for="pwd-length">Longueur</label>
              <output class="length-value" id="pwd-length-value" for="pwd-length">18 caractères</output>
            </div>
            <input class="range" id="pwd-length" type="range" min="8" max="64" step="1" value="18" />
            <div class="range-scale" aria-hidden="true"><span>8</span><span>32</span><span>64</span></div>
          </div>
          <div class="field">
            <span class="field-label" id="pwd-types-label">Types de caractères</span>
            <div class="check-grid" role="group" aria-labelledby="pwd-types-label">
              ${checkMarkup('pwd-upper', 'Majuscules', 'A–Z')}
              ${checkMarkup('pwd-lower', 'Minuscules', 'a–z')}
              ${checkMarkup('pwd-digits', 'Chiffres', '0–9')}
              ${checkMarkup('pwd-symbols', 'Symboles', '!@#…')}
            </div>
          </div>
          ${checkMarkup('pwd-avoid', 'Éviter les caractères ambigus', '0, O, o, 1, l, I, i…', false)}
          <button type="button" class="btn btn--ink btn--block" id="pwd-generate">${icon('RefreshCw')}<span>Générer un nouveau mot de passe</span></button>
          <div class="note">${icon('ShieldCheck')}<p>Généré dans votre navigateur avec une source aléatoire cryptographique. Rien n’est envoyé sur Internet.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Mot de passe suggéré</span>${copyButton('pwd-copy')}</div>
          <output class="password-value" id="pwd-output"></output>
          <div class="strength" id="pwd-strength" data-tone="ink">
            <div class="strength__bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
            <div class="strength__meta"><strong id="pwd-strength-label">—</strong><span id="pwd-entropy"></span></div>
          </div>
          <div class="breakdown" id="pwd-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const lengthRange = $('pwd-length');
    const output = $('pwd-output');
    const strengthEl = $('pwd-strength');
    const copyBtn = $('pwd-copy');
    const typeIds = ['pwd-upper', 'pwd-lower', 'pwd-digits', 'pwd-symbols'];
    let current = '';

    function getOptions() {
      return {
        upper: $('pwd-upper').checked,
        lower: $('pwd-lower').checked,
        digits: $('pwd-digits').checked,
        symbols: $('pwd-symbols').checked,
        avoidAmbiguous: $('pwd-avoid').checked,
      };
    }

    function paintRange() {
      const value = Number(lengthRange.value);
      const pct = ((value - 8) / (64 - 8)) * 100;
      lengthRange.style.setProperty('--fill', `${pct}%`);
      $('pwd-length-value').textContent = `${value} caractère${value > 1 ? 's' : ''}`;
    }

    function refresh() {
      const len = Number(lengthRange.value);
      const options = getOptions();
      paintRange();
      const result = buildPassword(len, options);
      current = result.password;
      output.textContent = current || 'Choisissez au moins une option';
      const strength = passwordStrength(result.entropy);
      strengthEl.dataset.tone = result.password ? strength.tone : 'ink';
      strengthEl.querySelectorAll('.strength__bars span').forEach((bar, index) => {
        bar.classList.toggle('is-active', result.password ? index < strength.score : false);
      });
      $('pwd-strength-label').textContent = result.password ? `Force : ${strength.label}` : 'Force : —';
      $('pwd-entropy').textContent = result.password ? `${fmtFlex(result.entropy, 0)} bits d’entropie` : '';
      $('pwd-breakdown').innerHTML = breakdownRows([
        ['Longueur', `${len} caractères`],
        ['Jeu de caractères', result.poolSize ? `${result.poolSize} caractères possibles` : '—'],
        ['Entropie estimée', result.password ? `${fmtFlex(result.entropy, 0)} bits` : '—', true],
      ]);
      copyBtn.disabled = !result.password;
    }

    typeIds.forEach((id) => {
      $(id).addEventListener('change', () => {
        if (!typeIds.some((other) => $(other).checked)) {
          $(id).checked = true;
          showToast('Gardez au moins un type de caractères.');
        }
        refresh();
      });
    });
    $('pwd-avoid').addEventListener('change', refresh);
    lengthRange.addEventListener('input', refresh);
    $('pwd-generate').addEventListener('click', () => {
      refresh();
      output.classList.remove('is-flash');
      void output.offsetWidth;
      output.classList.add('is-flash');
    });
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    refresh();
  },
};

/* =============================== Compteur de texte ====================== */

const compteur = {
  id: 'compteur',
  title: 'Compteur de mots et caractères',
  category: 'Texte & langues',
  icon: 'Type',
  accent: 'red',
  description: 'Suivez la longueur d’un texte, son temps de lecture et les mots qui reviennent.',
  keywords: ['compteur', 'mots', 'caractères', 'texte', 'lettres', 'phrases', 'paragraphes', 'lecture', 'rédaction', 'twitter', 'sms'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <div class="field-label-row">
              <label class="field-label" for="counter-text">Votre texte</label>
              <button type="button" class="text-btn" id="counter-clear" disabled>${icon('Trash2')}<span>Effacer</span></button>
            </div>
            <textarea class="textarea textarea--tall" id="counter-text" placeholder="Collez ou tapez votre texte ici…" spellcheck="false"></textarea>
            <p class="hint">Le comptage se met à jour à chaque frappe. Rien n’est enregistré.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Votre texte en chiffres</span></div>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="count-words">0</strong><span>Mots</span></div>
            <div class="stat-tile"><strong id="count-chars">0</strong><span>Caractères</span></div>
            <div class="stat-tile"><strong id="count-nospaces">0</strong><span>Sans espaces</span></div>
            <div class="stat-tile"><strong id="count-sentences">0</strong><span>Phrases</span></div>
            <div class="stat-tile"><strong id="count-paragraphs">0</strong><span>Paragraphes</span></div>
            <div class="stat-tile"><strong id="count-reading">0 min</strong><span>Lecture</span></div>
          </div>
          <div class="top-words" id="counter-top-words" hidden>
            <span class="top-words__title">Mots qui reviennent</span>
            <div class="top-words__list" id="counter-top-list"></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textarea = $('counter-text');
    const clearBtn = $('counter-clear');

    function readingLabel(minutes) {
      if (minutes === 0) return '0 min';
      if (minutes < 1) return '< 1 min';
      return `${Math.round(minutes)} min`;
    }

    function refresh() {
      const text = textarea.value;
      const stats = analyzeText(text);
      $('count-words').textContent = fmtFlex(stats.words, 0);
      $('count-chars').textContent = fmtFlex(stats.chars, 0);
      $('count-nospaces').textContent = fmtFlex(stats.charsNoSpaces, 0);
      $('count-sentences').textContent = fmtFlex(stats.sentences, 0);
      $('count-paragraphs').textContent = fmtFlex(stats.paragraphs, 0);
      $('count-reading').textContent = readingLabel(stats.readingMinutes);
      clearBtn.disabled = text.length === 0;

      const top = topWords(text, 6);
      const container = $('counter-top-words');
      if (top.length) {
        container.hidden = false;
        $('counter-top-list').innerHTML = top
          .map((entry) => `<span class="word-chip">${escapeHtml(entry.word)} <b>×${entry.count}</b></span>`)
          .join('');
      } else {
        container.hidden = true;
        $('counter-top-list').innerHTML = '';
      }
    }

    textarea.addEventListener('input', refresh);
    clearBtn.addEventListener('click', () => {
      textarea.value = '';
      refresh();
      textarea.focus();
    });
    refresh();
  },
};

/* ============================ Transformer le texte ====================== */

const TRANSFORM_ACTIONS = [
  { id: 'upper', label: 'TOUT EN MAJUSCULES', short: 'Majuscules', icon: 'CaseUpper' },
  { id: 'lower', label: 'tout en minuscules', short: 'Minuscules', icon: 'CaseLower' },
  { id: 'sentence', label: 'Première lettre en majuscule', short: 'Phrases', icon: 'Pilcrow' },
  { id: 'title', label: 'Chaque Mot En Majuscule', short: 'Titres', icon: 'Type' },
  { id: 'stripAccents', label: 'Retirer les accents', short: 'Sans accents', icon: 'SpellCheck' },
  { id: 'trimSpaces', label: 'Nettoyer les espaces en trop', short: 'Espaces', icon: 'SlidersHorizontal' },
  { id: 'removeEmptyLines', label: 'Supprimer les lignes vides', short: 'Lignes vides', icon: 'Eraser' },
  { id: 'sortLines', label: 'Trier les lignes de A à Z', short: 'Trier A → Z', icon: 'ArrowDownUp' },
];

const texte = {
  id: 'texte',
  title: 'Nettoyer et transformer du texte',
  category: 'Texte & langues',
  icon: 'WandSparkles',
  accent: 'yellow',
  description: 'Majuscules, accents, espaces, tri : huit retouches express en un clic.',
  keywords: ['texte', 'majuscules', 'minuscules', 'accents', 'espaces', 'nettoyer', 'transformer', 'trier', 'lignes', 'copier', 'majuscule', 'minuscule'],
  render() {
    return `
      <div class="transform-layout">
        <div class="transform-editor">
          <div class="field-label-row">
            <label class="field-label" for="clean-text">Votre texte</label>
            <span class="length-value" id="clean-count">0 caractère</span>
          </div>
          <textarea class="textarea textarea--tall" id="clean-text" spellcheck="false">  Des outils   simples,

  utiles   tous les jours.  </textarea>
        </div>
        <div class="transform-panel">
          <div class="field-label-row">
            <span class="field-label" id="clean-actions-label">Appliquer une transformation</span>
            <span class="hint hint--inline">Au clic, sur tout le texte</span>
          </div>
          <div class="transform-grid" role="group" aria-labelledby="clean-actions-label">
            ${TRANSFORM_ACTIONS.map(
              (action) =>
                `<button type="button" class="transform-btn" data-transform="${action.id}">${icon(action.icon)}<span><strong>${escapeHtml(action.short)}</strong><small>${escapeHtml(action.label)}</small></span></button>`,
            ).join('')}
          </div>
        </div>
        <div class="tool-actions">
          <button type="button" class="btn btn--ink" id="clean-copy">${icon('Copy')}<span>Copier le texte</span></button>
          <button type="button" class="btn btn--ghost" id="clean-clear">${icon('Trash2')}<span>Effacer</span></button>
        </div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textarea = $('clean-text');
    const copyBtn = $('clean-copy');

    function refreshCount() {
      const len = Array.from(textarea.value).length;
      $('clean-count').textContent = `${fmtFlex(len, 0)} caractère${len > 1 ? 's' : ''}`;
      copyBtn.disabled = textarea.value.length === 0;
    }

    root.querySelectorAll('[data-transform]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.transform;
        if (!textarea.value) {
          showToast('Saisissez d’abord du texte.');
          textarea.focus();
          return;
        }
        textarea.value = TEXT_TRANSFORMS[action](textarea.value);
        refreshCount();
        btn.classList.add('is-done');
        setTimeout(() => btn.classList.remove('is-done'), 450);
      });
    });

    copyBtn.addEventListener('click', () => copyText(textarea.value, copyBtn));
    $('clean-clear').addEventListener('click', () => {
      textarea.value = '';
      refreshCount();
      textarea.focus();
    });
    textarea.addEventListener('input', refreshCount);
    refreshCount();
  },
};

/* ============================ Nombres en lettres ======================== */

const WORDS_EXAMPLES = {
  euros: [12.5, 250, 1000, 1234.56],
  nombre: [21, 80, 200, 1001],
};

const lettres = {
  id: 'lettres',
  title: 'Nombres en lettres',
  category: 'Texte & langues',
  icon: 'SpellCheck',
  accent: 'blue',
  description: 'Convertissez un montant en toutes lettres pour un chèque ou un courrier.',
  keywords: ['nombre', 'nombres', 'lettres', 'euros', 'chèque', 'cheque', 'montant', 'écrire', 'conversion', 'mots', 'lettres'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Type de conversion', [
            { value: 'euros', label: 'Montant en euros' },
            { value: 'nombre', label: 'Nombre entier' },
          ], 'euros')}
          <div class="field">
            <label for="words-amount" id="words-amount-label">Montant</label>
            <div class="control">
              <input class="input" id="words-amount" type="number" inputmode="decimal" value="1234.56" min="0" step="any" />
              <span class="control__suffix" id="words-suffix">€</span>
            </div>
            <p class="hint" id="words-hint">Maximum : 999 999 999 999,99 €. La virgule sépare les centimes.</p>
          </div>
          <div class="field">
            <span class="field-label" id="words-examples-label">Essayer un exemple</span>
            <div class="pill-group" id="words-examples" role="group" aria-labelledby="words-examples-label"></div>
          </div>
          <div class="note">${icon('Info')}<p>Orthographe traditionnelle : « vingt et un », « quatre-vingts », « deux cents »… Le « s » disparaît quand un autre nombre suit.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">En toutes lettres</span>${copyButton('words-copy')}</div>
          <p class="words-result" id="words-result">—</p>
          <p class="result-sub" id="words-sub"></p>
          <div class="words-footer">${icon('CheckCheck')}<span>Prêt pour un chèque ou un courrier</span></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const amountInput = $('words-amount');
    const copyBtn = $('words-copy');
    let mode = 'euros';
    let copyValue = '';

    function exampleLabel(value) {
      return mode === 'euros' ? `${fmt(value, value % 1 ? 2 : 0)} €` : fmt(value, 0);
    }

    function paintExamples() {
      $('words-examples').innerHTML = WORDS_EXAMPLES[mode]
        .map(
          (value) =>
            `<button type="button" class="pill" data-example="${value}">${escapeHtml(exampleLabel(value))}</button>`,
        )
        .join('');
      $('words-examples').querySelectorAll('[data-example]').forEach((btn) => {
        btn.addEventListener('click', () => {
          amountInput.value = btn.dataset.example;
          refresh();
        });
      });
    }

    function refresh() {
      const raw = num(amountInput.value);
      const result = $('words-result');
      const sub = $('words-sub');
      let message = '';
      let valid = false;

      if (!Number.isFinite(raw)) {
        message = 'Entrez un nombre pour voir sa version en lettres.';
      } else if (mode === 'euros') {
        if (raw < 0) {
          message = 'Le montant doit être positif.';
        } else if (raw > 999999999999.99) {
          message = 'Montant trop grand (999 999 999 999,99 € maximum).';
        } else {
          try {
            copyValue = amountToFrenchEuros(raw);
            result.textContent = copyValue;
            sub.textContent = `${fmt(raw, 2)} €`;
            valid = true;
          } catch {
            message = 'Montant trop grand pour être converti.';
          }
        }
      } else if (!Number.isInteger(raw)) {
        message = 'Saisissez un nombre entier, sans virgule.';
      } else if (raw < 0) {
        message = 'Le nombre doit être positif.';
      } else if (raw > 999999999999) {
        message = 'Nombre trop grand (999 999 999 999 maximum).';
      } else {
        try {
          copyValue = integerToFrenchWords(BigInt(raw));
          result.textContent = copyValue;
          sub.textContent = fmt(raw, 0);
          valid = true;
        } catch {
          message = 'Nombre trop grand pour être converti.';
        }
      }

      if (!valid) {
        result.textContent = '—';
        sub.textContent = message;
        copyValue = '';
      }
      copyBtn.disabled = !valid;
    }

    bindTabs(root, (value) => {
      mode = value;
      if (mode === 'euros') {
        $('words-amount-label').textContent = 'Montant';
        $('words-suffix').hidden = false;
        amountInput.value = '1234.56';
        amountInput.step = 'any';
        $('words-hint').textContent = 'Maximum : 999 999 999 999,99 €. La virgule sépare les centimes.';
      } else {
        $('words-amount-label').textContent = 'Nombre entier';
        $('words-suffix').hidden = true;
        amountInput.value = '1234';
        amountInput.step = '1';
        $('words-hint').textContent = 'Maximum : 999 999 999 999. Utilisez uniquement des chiffres.';
      }
      paintExamples();
      refresh();
    });

    amountInput.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    paintExamples();
    refresh();
  },
};

/* ================================== QR Code ============================= */

// Le module ESM de qrcode-generator ne fournit pas l’encodeur UTF-8 : on l’ajoute.
const utf8Encoder = new TextEncoder();
qrcode.stringToBytes = (text) => Array.from(utf8Encoder.encode(text));

const QR_EC_LABELS = { L: 'Faible (L)', M: 'Standard (M)', Q: 'Renforcé (Q)', H: 'Maximal (H)' };

function drawQR(canvas, text, ec, size) {
  const qr = qrcode(0, ec);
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
      if (qr.isDark(row, col)) {
        ctx.fillRect(origin + col * scale, origin + row * scale, scale, scale);
      }
    }
  }
  return { count, scale };
}

const qrcodeTool = {
  id: 'qrcode',
  title: 'Générateur de QR code',
  category: 'Images & graphisme',
  icon: 'QrCode',
  accent: 'ink',
  description: 'Transformez un lien ou un message en QR code prêt à télécharger.',
  keywords: ['qr', 'qr code', 'qrcode', 'lien', 'url', 'partager', 'télécharger', 'image', 'code', 'scan'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <div class="field-label-row">
              <label for="qr-text">Lien, texte ou message</label>
              <span class="length-value" id="qr-count">0 / 600</span>
            </div>
            <textarea class="textarea" id="qr-text" maxlength="600" rows="3" placeholder="https://exemple.fr">https://exemple.fr</textarea>
            <p class="hint">Un lien, une adresse, un petit message… tout ce qui tient dans un QR code.</p>
          </div>
          <div class="field">
            <span class="field-label" id="qr-size-label">Taille de l’image</span>
            <div class="pill-group" role="group" aria-labelledby="qr-size-label">
              ${[256, 512, 1024]
                .map(
                  (size) =>
                    `<button type="button" class="pill${size === 512 ? ' is-active' : ''}" data-size="${size}" aria-pressed="${size === 512}">${size} px</button>`,
                )
                .join('')}
            </div>
          </div>
          <div class="field">
            <span class="field-label" id="qr-ec-label">Correction d’erreurs</span>
            <div class="pill-group" role="group" aria-labelledby="qr-ec-label">
              <button type="button" class="pill is-active" data-ec="M" aria-pressed="true">Standard</button>
              <button type="button" class="pill" data-ec="Q" aria-pressed="false">Renforcé</button>
              <button type="button" class="pill" data-ec="H" aria-pressed="false">Maximal</button>
            </div>
            <p class="hint">Plus le niveau est élevé, plus le code reste lisible s’il est un peu abîmé.</p>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Le QR code est fabriqué dans votre navigateur. Son contenu n’est envoyé à aucun serveur.</p></div>
        </div>
        <aside class="result-card qr-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu</span></div>
          <div class="qr-preview" id="qr-preview">
            <canvas id="qr-canvas" width="512" height="512" role="img" aria-label="QR code généré"></canvas>
            <div class="qr-empty" id="qr-empty" hidden>
              ${icon('QrCode')}
              <p id="qr-empty-text">Saisissez un texte pour créer le QR code.</p>
            </div>
          </div>
          <p class="qr-meta" id="qr-meta">512 × 512 px · PNG</p>
          <button type="button" class="btn btn--ink btn--block" id="qr-download">${icon('Download')}<span>Télécharger en PNG</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const textarea = $('qr-text');
    const canvas = $('qr-canvas');
    const preview = $('qr-preview');
    const empty = $('qr-empty');
    const emptyText = $('qr-empty-text');
    const meta = $('qr-meta');
    const downloadBtn = $('qr-download');
    const sizeButtons = [...root.querySelectorAll('[data-size]')];
    const ecButtons = [...root.querySelectorAll('[data-ec]')];
    let size = 512;
    let ec = 'M';
    let valid = false;

    function refresh() {
      const text = textarea.value.trim();
      $('qr-count').textContent = `${textarea.value.length} / 600`;
      if (!text) {
        valid = false;
        canvas.hidden = true;
        empty.hidden = false;
        preview.classList.remove('has-code');
        emptyText.textContent = 'Saisissez un texte pour créer le QR code.';
        meta.textContent = 'En attente d’un texte';
        downloadBtn.disabled = true;
        return;
      }
      try {
        const { count } = drawQR(canvas, text, ec, size);
        valid = true;
        canvas.hidden = false;
        empty.hidden = true;
        preview.classList.add('has-code');
        canvas.setAttribute('aria-label', `QR code pour : ${text.slice(0, 80)}`);
        meta.textContent = `${size} × ${size} px · ${count} × ${count} modules · Correction ${QR_EC_LABELS[ec].toLowerCase()}`;
        downloadBtn.disabled = false;
      } catch {
        valid = false;
        canvas.hidden = true;
        empty.hidden = false;
        preview.classList.remove('has-code');
        emptyText.textContent = 'Ce texte est trop long pour un QR code. Raccourcissez-le.';
        meta.textContent = 'Texte trop long';
        downloadBtn.disabled = true;
      }
    }

    const debouncedRefresh = debounce(refresh, 90);

    sizeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        sizeButtons.forEach((other) => {
          const active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        size = Number(btn.dataset.size);
        refresh();
      });
    });
    ecButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        ecButtons.forEach((other) => {
          const active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        ec = btn.dataset.ec;
        refresh();
      });
    });
    textarea.addEventListener('input', debouncedRefresh);

    downloadBtn.addEventListener('click', () => {
      if (!valid) return;
      const exportCanvas = document.createElement('canvas');
      const { count } = drawQR(exportCanvas, textarea.value.trim(), ec, size);
      exportCanvas.toBlob((blob) => {
        if (!blob) {
          showToast('Téléchargement impossible.');
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `qr-code-boussole-${count}px.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast('QR code téléchargé en PNG');
      }, 'image/png');
    });

    refresh();
    return () => debouncedRefresh.cancel();
  },
};

/* ================================ Image ================================= */

const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'];
const IMG_FORMATS = {
  'image/jpeg': { label: 'JPEG', ext: 'jpg' },
  'image/webp': { label: 'WebP', ext: 'webp' },
  'image/png': { label: 'PNG', ext: 'png' },
};
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

const imageTool = {
  id: 'image',
  title: 'Redimensionner une image',
  category: 'Images & graphisme',
  icon: 'Image',
  accent: 'red',
  description: 'Réduisez le poids ou la taille d’une photo, directement dans votre navigateur.',
  keywords: ['image', 'photo', 'redimensionner', 'compresser', 'optimiser', 'jpg', 'png', 'webp', 'poids', 'taille', 'pixels'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <input type="file" id="img-file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp" hidden />
          <button type="button" class="dropzone" id="img-drop">
            <span class="dropzone__icon">${icon('ImageUp')}</span>
            <span class="dropzone__title">Glissez une image ici</span>
            <span class="dropzone__sub">ou cliquez pour parcourir · 30 Mo maximum</span>
          </button>
          <div id="img-controls" hidden>
            <div class="field">
              <span class="field-label" id="img-presets-label">Largeurs rapides</span>
              <div class="pill-group" id="img-presets" role="group" aria-labelledby="img-presets-label"></div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="img-width">Largeur cible</label>
                <div class="control"><input class="input" id="img-width" type="number" inputmode="numeric" min="16" max="8000" step="1" /><span class="control__suffix">px</span></div>
              </div>
              <div class="field">
                <label for="img-height-out">Hauteur calculée</label>
                <div class="control"><input class="input input--readonly" id="img-height-out" type="text" readonly tabindex="-1" /><span class="control__suffix">px</span></div>
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="img-format">Format de sortie</label>
                <div class="select-wrap">
                  <select class="select" id="img-format">
                    <option value="image/jpeg">JPEG · léger</option>
                    <option value="image/webp">WebP · polyvalent</option>
                    <option value="image/png">PNG · sans perte</option>
                  </select>
                  ${icon('ChevronDown')}
                </div>
              </div>
              <div class="field" id="img-quality-field">
                <div class="field-label-row">
                  <label for="img-quality">Qualité</label>
                  <output class="length-value" id="img-quality-value" for="img-quality">85 %</output>
                </div>
                <input class="range" id="img-quality" type="range" min="10" max="100" step="5" value="85" />
              </div>
            </div>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Aucun fichier n’est envoyé sur Internet : tout le traitement se fait dans votre navigateur. Formats acceptés : JPG, PNG, WebP, GIF, AVIF, BMP.</p></div>
        </div>
        <aside class="result-card img-result" aria-live="polite">
          <div class="result-head">
            <span class="result-label">Image optimisée</span>
            <span class="result-badge" id="img-badge" hidden></span>
          </div>
          <div class="img-placeholder" id="img-placeholder">
            <span class="img-placeholder__icon">${icon('FileImage')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez une image à gauche pour voir ici sa version allégée.</p>
          </div>
          <div id="img-panel" hidden>
            <div class="img-preview"><img id="img-preview" alt="Aperçu de l’image optimisée" /></div>
            <div class="img-stats">
              <div class="mini-stat"><span>Dimensions</span><strong id="img-dims">—</strong></div>
              <div class="mini-stat"><span>Poids</span><strong id="img-weight">—</strong></div>
              <div class="mini-stat"><span>Écart</span><strong id="img-saving">—</strong></div>
            </div>
            <p class="hint img-status" id="img-status"></p>
            <button type="button" class="btn btn--ink btn--block" id="img-download">${icon('Download')}<span>Télécharger l’image</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fileInput = $('img-file');
    const drop = $('img-drop');
    const controls = $('img-controls');
    const widthInput = $('img-width');
    const heightOut = $('img-height-out');
    const formatSelect = $('img-format');
    const qualityInput = $('img-quality');
    const qualityField = $('img-quality-field');
    const placeholder = $('img-placeholder');
    const panel = $('img-panel');
    const previewImg = $('img-preview');
    const badge = $('img-badge');
    const downloadBtn = $('img-download');
    const status = $('img-status');

    const state = {
      file: null,
      img: null,
      originalURL: null,
      originalWidth: 0,
      originalHeight: 0,
      outputURL: null,
      outputBlob: null,
      outputName: '',
      targetWidth: 0,
      targetHeight: 0,
      job: 0,
      hasOutput: false,
    };

    function dropzoneIdle() {
      drop.classList.remove('has-file', 'is-dragover');
      drop.innerHTML = `
        <span class="dropzone__icon">${icon('ImageUp')}</span>
        <span class="dropzone__title">Glissez une image ici</span>
        <span class="dropzone__sub">ou cliquez pour parcourir · 30 Mo maximum</span>`;
    }

    function dropzoneFile() {
      const f = state.file;
      drop.classList.remove('is-dragover');
      drop.classList.add('has-file');
      drop.innerHTML = `
        <span class="dropzone__icon">${icon('FileImage')}</span>
        <span class="dropzone__text">
          <strong class="dropzone__filename">${escapeHtml(f.name)}</strong>
          <span class="dropzone__meta">${escapeHtml((f.type || 'image').replace('image/', '').toUpperCase())} · ${formatFileSize(f.size)} · ${state.originalWidth} × ${state.originalHeight} px</span>
          <span class="dropzone__action">${icon('RefreshCw')} Changer d’image</span>
        </span>`;
    }

    function placeholderIdle(html) {
      placeholder.innerHTML = html;
      placeholder.hidden = false;
      panel.hidden = true;
      badge.hidden = true;
      downloadBtn.disabled = true;
    }

    function revokeOutput() {
      if (state.outputURL) {
        URL.revokeObjectURL(state.outputURL);
        state.outputURL = null;
      }
      state.outputBlob = null;
      state.hasOutput = false;
    }

    function resetAll() {
      state.job += 1;
      if (state.originalURL) {
        URL.revokeObjectURL(state.originalURL);
        state.originalURL = null;
      }
      revokeOutput();
      state.file = null;
      state.img = null;
      controls.hidden = true;
      dropzoneIdle();
      placeholderIdle(`
        <span class="img-placeholder__icon">${icon('FileImage')}</span>
        <strong>Rien à afficher pour l’instant</strong>
        <p>Choisissez une image à gauche pour voir ici sa version allégée.</p>`);
    }

    function getQuality() {
      return clamp(Number(qualityInput.value) || 85, 10, 100);
    }

    function currentFormat() {
      return formatSelect.value;
    }

    function paintQuality() {
      const format = currentFormat();
      const isPng = format === 'image/png';
      qualityInput.disabled = isPng;
      qualityField.classList.toggle('is-disabled', isPng);
      $('img-quality-value').textContent = isPng ? 'sans perte' : `${getQuality()} %`;
      const pct = ((getQuality() - 10) / 90) * 100;
      qualityInput.style.setProperty('--fill', `${pct}%`);
    }

    function paintPresets() {
      const source = state.originalWidth;
      const originalTarget = Math.min(source, 8000);
      const presets = [400, 800, 1280, 1920].filter((w) => w < originalTarget).slice(-3);
      const items = presets.map((w) => ({ value: w, label: `${fmtFlex(w, 0)} px` }));
      if (!presets.includes(originalTarget)) {
        items.push({ value: originalTarget, label: source > 8000 ? '8000 px (max)' : 'Originale' });
      }
      $('img-presets').innerHTML = items
        .map(
          (item) =>
            `<button type="button" class="pill${item.value === state.targetWidth ? ' is-active' : ''}" data-img-width="${item.value}" aria-pressed="${item.value === state.targetWidth}">${escapeHtml(item.label)}</button>`,
        )
        .join('');
      $('img-presets').querySelectorAll('[data-img-width]').forEach((btn) => {
        btn.addEventListener('click', () => {
          applyWidth(Number(btn.dataset.imgWidth));
        });
      });
    }

    function paintPresetActive() {
      $('img-presets').querySelectorAll('[data-img-width]').forEach((btn) => {
        const active = Number(btn.dataset.imgWidth) === state.targetWidth;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    function setStatus(message, isError = false) {
      status.textContent = message;
      status.classList.toggle('is-error', isError);
    }

    const generate = () => {
      if (!state.img) return;
      const format = currentFormat();
      const quality = getQuality() / 100;
      const width = state.targetWidth;
      const height = state.targetHeight;
      const job = ++state.job;
      downloadBtn.disabled = true;
      if (state.hasOutput) previewImg.classList.add('is-loading');
      setStatus('Optimisation en cours…');

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setStatus('Impossible de préparer le canvas sur cet appareil.', true);
        return;
      }
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      try {
        ctx.drawImage(state.img, 0, 0, width, height);
      } catch {
        setStatus('Impossible de redimensionner cette image.', true);
        return;
      }

      const finishWithBlob = (blob) => {
        if (job !== state.job) return;
        previewImg.classList.remove('is-loading');
        if (!blob) {
          setStatus('La conversion a échoué. Essayez un autre format.', true);
          return;
        }
        revokeOutput();
        state.outputBlob = blob;
        state.outputURL = URL.createObjectURL(blob);
        state.hasOutput = true;
        const fmtInfo = IMG_FORMATS[format] || IMG_FORMATS['image/jpeg'];
        const baseName = state.file.name.replace(/\.[^.]+$/, '') || 'image';
        state.outputName = `${baseName}-boussole.${fmtInfo.ext}`;
        previewImg.src = state.outputURL;
        previewImg.alt = `Aperçu de ${state.outputName}`;
        $('img-dims').textContent = `${fmtFlex(width, 0)} × ${fmtFlex(height, 0)} px`;
        $('img-weight').textContent = formatFileSize(blob.size);
        const diff = ((blob.size - state.file.size) / state.file.size) * 100;
        $('img-saving').textContent = diff > 0.5 ? `+ ${fmtFlex(diff, 0)} %` : diff < -0.5 ? `− ${fmtFlex(Math.abs(diff), 0)} %` : 'inchangé';
        $('img-saving').dataset.direction = diff > 0.5 ? 'up' : 'down';
        badge.hidden = false;
        badge.textContent = fmtInfo.label;
        placeholder.hidden = true;
        panel.hidden = false;
        downloadBtn.disabled = false;
        setStatus(`Image prête · ${fmtInfo.label} · qualité ${format === 'image/png' ? 'sans perte' : `${getQuality()} %`}`);
      };

      try {
        canvas.toBlob(finishWithBlob, format, format === 'image/png' ? undefined : quality);
      } catch {
        setStatus('La conversion a échoué. Essayez un autre format.', true);
      }
    };

    const debouncedGenerate = debounce(generate, 180);

    function validateWidth(rawValue) {
      const width = num(rawValue);
      if (!Number.isFinite(width) || !Number.isInteger(width) || width < 16 || width > 8000) {
        setStatus('Choisissez une largeur entre 16 et 8 000 px.', true);
        downloadBtn.disabled = true;
        state.job += 1;
        return null;
      }
      const height = Math.round((state.originalHeight * width) / state.originalWidth);
      if (height > 12000) {
        setStatus('Cette largeur donnerait une image trop haute (12 000 px maximum).', true);
        downloadBtn.disabled = true;
        state.job += 1;
        return null;
      }
      return { width, height };
    }

    function applyWidth(width) {
      widthInput.value = String(width);
      const dims = validateWidth(width);
      if (!dims) return;
      state.targetWidth = dims.width;
      state.targetHeight = dims.height;
      heightOut.value = fmtFlex(dims.height, 0);
      paintPresetActive();
      generate();
    }

    function prepareFile(file) {
      if (!file) return;
      const typeOk = IMG_TYPES.includes(file.type) || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(file.name);
      if (!typeOk) {
        showToast('Format non pris en charge. Essayez JPG, PNG, WebP, GIF, AVIF ou BMP.');
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        showToast('Image trop lourde : 30 Mo maximum.');
        return;
      }

      // Libère l’image précédente.
      state.job += 1;
      if (state.originalURL) URL.revokeObjectURL(state.originalURL);
      revokeOutput();
      state.file = null;
      state.img = null;

      const url = URL.createObjectURL(file);
      state.originalURL = url;
      const img = new Image();
      drop.classList.remove('has-file', 'is-dragover');
      drop.innerHTML = `
        <span class="dropzone__icon">${icon('ImageUp')}</span>
        <span class="dropzone__title">Lecture de l’image…</span>
        <span class="dropzone__sub">Un instant, on prépare tout.</span>`;
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) {
          resetAll();
          showToast('Impossible de lire cette image.');
          return;
        }
        state.file = file;
        state.img = img;
        state.originalWidth = img.naturalWidth;
        state.originalHeight = img.naturalHeight;
        state.targetWidth = Math.min(img.naturalWidth, 1600);
        state.targetHeight = Math.max(1, Math.round((img.naturalHeight * state.targetWidth) / img.naturalWidth));
        state.hasOutput = false;

        const defaultFormat = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/jpeg';
        formatSelect.value = defaultFormat;
        qualityInput.value = '85';
        widthInput.value = String(state.targetWidth);
        heightOut.value = fmtFlex(state.targetHeight, 0);
        controls.hidden = false;
        dropzoneFile();
        paintQuality();
        paintPresets();
        placeholderIdle(`
          <span class="img-placeholder__icon">${icon('ImageUp')}</span>
          <strong>Optimisation en cours…</strong>
          <p>Votre image est en train d’être préparée.</p>`);
        generate();
      };
      img.onerror = () => {
        resetAll();
        showToast('Impossible de lire cette image.');
      };
      img.src = url;
    }

    drop.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      prepareFile(file);
    });
    ['dragenter', 'dragover'].forEach((eventName) => {
      drop.addEventListener(eventName, (event) => {
        event.preventDefault();
        drop.classList.add('is-dragover');
      });
    });
    ['dragleave', 'dragend'].forEach((eventName) => {
      drop.addEventListener(eventName, (event) => {
        event.preventDefault();
        drop.classList.remove('is-dragover');
      });
    });
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('is-dragover');
      const file = event.dataTransfer?.files?.[0];
      prepareFile(file);
    });

    widthInput.addEventListener('input', () => {
      const dims = validateWidth(widthInput.value);
      if (!dims) {
        paintPresetActive();
        return;
      }
      state.targetWidth = dims.width;
      state.targetHeight = dims.height;
      heightOut.value = fmtFlex(dims.height, 0);
      paintPresetActive();
      debouncedGenerate();
    });
    widthInput.addEventListener('blur', () => {
      if (!state.img) return;
      const dims = validateWidth(widthInput.value);
      if (!dims) {
        widthInput.value = String(state.targetWidth);
        heightOut.value = fmtFlex(state.targetHeight, 0);
        paintPresetActive();
        generate();
      }
    });
    formatSelect.addEventListener('change', () => {
      paintQuality();
      generate();
    });
    qualityInput.addEventListener('input', () => {
      paintQuality();
      debouncedGenerate();
    });
    downloadBtn.addEventListener('click', () => {
      if (!state.outputURL || !state.hasOutput) return;
      const link = document.createElement('a');
      link.href = state.outputURL;
      link.download = state.outputName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast('Téléchargement lancé');
    });

    return () => {
      debouncedGenerate.cancel();
      state.job += 1;
      if (state.originalURL) URL.revokeObjectURL(state.originalURL);
      revokeOutput();
    };
  },
};

export const textTools = [motdepasse, compteur, texte, lettres, qrcodeTool, imageTool];
