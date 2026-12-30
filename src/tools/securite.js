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

export const CATEGORY = 'Sécurité & confidentialité';

/* ------------------------------ Petits outils ---------------------------- */

export const bytesToHex = (bytes) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export const bytesToBase64 = (bytes) => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

export const base64ToBytes = (value) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export const randomBytes = (length) => {
  if (!globalThis.crypto?.getRandomValues) throw new Error('La source aléatoire sécurisée n’est pas disponible dans ce navigateur.');
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
};

const randomInt53 = (maxExclusive) => {
  const max = Math.floor(maxExclusive);
  if (!(max > 0)) return 0;
  if (max <= 0x100000000) return secureRandomInt(max);
  if (!globalThis.crypto?.getRandomValues) return Math.floor(Math.random() * max);
  const limit = Math.floor(2 ** 53 / max) * max;
  const buffer = new Uint32Array(2);
  let value;
  do {
    globalThis.crypto.getRandomValues(buffer);
    value = (buffer[0] & 0x1fffff) * 0x100000000 + buffer[1];
  } while (value >= limit);
  return value % max;
};

/* ============================== Mot de passe ============================= */

const COMMON_PASSWORDS = [
  'password', 'motdepasse', 'azerty', 'qwerty', '123456', '123456789', 'admin',
  'bonjour', 'soleil', 'iloveyou', 'welcome', 'letmein', 'dragon', 'monkey',
  'football', 'baseball', 'superman', 'batman', 'princesse', 'chocolat',
  'coucou', 'secret', 'amour', 'famille', 'voiture', 'maison', 'travail',
  'internet', 'ordinateur', 'telephone', 'linkedin', 'facebook', 'instagram',
];

function analyzePassword(password) {
  const chars = Array.from(password);
  const length = chars.length;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
  const hasSpace = /\s/.test(password);
  const classes = [hasLower, hasUpper, hasDigit, hasSymbol, hasSpace].filter(Boolean).length;
  let pool = 0;
  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigit) pool += 10;
  if (hasSymbol) pool += 33;
  if (hasSpace) pool += 1;
  if (!pool) pool = 1;

  const flags = [];
  let entropy = length ? length * Math.log2(pool) : 0;

  if (length < 8) flags.push('Moins de 8 caractères');
  if (!hasUpper) flags.push('Aucune majuscule');
  if (!hasLower) flags.push('Aucune minuscule');
  if (!hasDigit) flags.push('Aucun chiffre');
  if (!hasSymbol) flags.push('Aucun symbole');
  if (/(.)\1{2,}/u.test(password)) {
    entropy -= 12;
    flags.push('Répétition de caractères');
  }
  if (/(?:0123|1234|2345|3456|4567|5678|6789|9876|8765|7654|6543|5432|4321|3210|abcd|bcde|cdef|qwerty|azerty|asdf)/i.test(password)) {
    entropy -= 12;
    flags.push('Suite ou clavier reconnaissable');
  }
  if (/(?:19|20)\d{2}/.test(password)) {
    entropy -= 8;
    flags.push('Année ou date facile à deviner');
  }
  const lower = password.toLocaleLowerCase('fr-FR');
  if (COMMON_PASSWORDS.some((word) => lower.includes(word))) {
    entropy -= 20;
    flags.push('Mot courant ou mot de passe fréquent');
  }
  if (password && (/^[a-z]+$/i.test(password) || /^\d+$/.test(password))) {
    entropy -= 8;
    flags.push('Un seul type de caractères');
  }
  entropy = Math.max(0, Math.round(entropy));

  let score = entropy < 40 ? 1 : entropy < 60 ? 2 : entropy < 80 ? 3 : 4;
  if (length < 8) score = Math.min(score, 1);
  if (COMMON_PASSWORDS.some((word) => lower.includes(word))) score = Math.min(score, 2);
  const labels = ['Faible', 'Correct', 'Solide', 'Blindé'];
  const tones = ['red', 'yellow', 'blue', 'ink'];

  return {
    length,
    classes,
    pool,
    entropy,
    flags,
    score: length ? score : 0,
    label: length ? labels[score - 1] : '—',
    tone: length ? tones[score - 1] : 'ink',
  };
}

const verificateurMotDePasse = {
  id: 'verificateur-mot-de-passe',
  title: 'Vérifier un mot de passe',
  category: CATEGORY,
  icon: 'ShieldCheck',
  accent: 'blue',
  description: 'Mesurez la solidité d’un mot de passe et repérez ses points faibles, sans l’envoyer.',
  keywords: ['mot de passe', 'password', 'vérifier', 'verifier', 'robustesse', 'force', 'sécurité', 'securite', 'entropie', 'fuite'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="pwcheck-input">Mot de passe à analyser</label>
            <input class="input" id="pwcheck-input" type="password" autocomplete="off" spellcheck="false" placeholder="Saisissez un mot de passe…" />
            <label class="check">
              <input type="checkbox" id="pwcheck-show" />
              <span class="check__box">${icon('Check')}</span>
              <span class="check__label">Afficher le mot de passe</span>
            </label>
            <p class="hint">L’analyse se fait dans votre navigateur. Le mot de passe n’est ni enregistré ni envoyé.</p>
          </div>
          <div class="note">${icon('Info')}<p>Un mot de passe long et unique vaut mieux qu’un mot de passe court avec beaucoup de symboles. Utilisez un gestionnaire de mots de passe pour les comptes importants.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Solidité estimée</span>${copyButton('pwcheck-copy')}</div>
          <div class="result-value" id="pwcheck-result">—</div>
          <p class="result-sub" id="pwcheck-sub">Saisissez un mot de passe pour l’analyser.</p>
          <div class="strength" id="pwcheck-strength" data-tone="ink">
            <div class="strength__bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
            <div class="strength__meta"><strong id="pwcheck-strength-label">Force : —</strong><span id="pwcheck-entropy"></span></div>
          </div>
          <div class="breakdown" id="pwcheck-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('pwcheck-input');
    const show = $('pwcheck-show');
    const result = $('pwcheck-result');
    const sub = $('pwcheck-sub');
    const strength = $('pwcheck-strength');
    const copyBtn = $('pwcheck-copy');
    let copyValue = '';

    function refresh() {
      const password = input.value;
      const info = analyzePassword(password);
      if (!password) {
        result.textContent = '—';
        sub.textContent = 'Saisissez un mot de passe pour l’analyser.';
        strength.dataset.tone = 'ink';
        strength.querySelectorAll('.strength__bars span').forEach((bar) => bar.classList.remove('is-active'));
        $('pwcheck-strength-label').textContent = 'Force : —';
        $('pwcheck-entropy').textContent = '';
        $('pwcheck-breakdown').innerHTML = breakdownRows([
          ['Longueur', '—'],
          ['Types de caractères', '—'],
          ['Entropie estimée', '—'],
          ['Points de vigilance', '—', true],
        ]);
        copyValue = '';
        copyBtn.disabled = true;
        return;
      }
      result.textContent = info.label;
      sub.textContent = `${info.length} caractère${info.length > 1 ? 's' : ''} · ${info.classes} type${info.classes > 1 ? 's' : ''} de caractères`;
      strength.dataset.tone = info.tone;
      strength.querySelectorAll('.strength__bars span').forEach((bar, index) => {
        bar.classList.toggle('is-active', index < info.score);
      });
      $('pwcheck-strength-label').textContent = `Force : ${info.label}`;
      $('pwcheck-entropy').textContent = `${fmtFlex(info.entropy, 0)} bits estimés`;
      $('pwcheck-breakdown').innerHTML = breakdownRows([
        ['Longueur', `${info.length} caractères`],
        ['Types de caractères', `${info.classes} (jeu estimé : ${info.pool})`],
        ['Entropie estimée', `${fmtFlex(info.entropy, 0)} bits`],
        ['Points de vigilance', info.flags.length ? info.flags.join(' · ') : 'Aucun repère évident', true],
      ]);
      copyValue = `Mot de passe : ${info.label} (${info.length} caractères, ${fmtFlex(info.entropy, 0)} bits estimés).${info.flags.length ? ` Points de vigilance : ${info.flags.join(', ')}.` : ''}`;
      copyBtn.disabled = false;
    }

    show.addEventListener('change', () => {
      input.type = show.checked ? 'text' : 'password';
    });
    input.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ============================= Phrase secrète ============================ */

const PASSPHRASE_WORDS = [...new Set(`
abricot accord adresse aiguille aile aimant allumette amande ami ananas ancre ange animal anneau appareil arbre arc argent armoire assiette astre atelier aurore avion avocat bagage balcon ballon banane banc bande barque bassin bateau baton beignet berceau bicyclette bijou billet biscuit blanc bleu boite bonbon bord bougie boussole bouton branche brique brosse bruit bureau bus cabane cadeau cafe caisse calme camion canal canard carnet carotte carte cascade casque ceinture cerise chaise chaleur chambre champ chanson chapeau chat chateau chemin cheval chiffre chocolat ciel ciseaux citron clair cle cloche clou coccinelle coeur coin colibri colline couleur couteau crayon creme croissant cuisine cygne dauphin dent desert dessin diamant doigt domino dragon echelle eclair ecole ecran eglise eau elephant encre enfant enveloppe epice escargot etoile etang eventail farine fenetre ferme feuille ficelle figure fil fleur flute foret fourmi fraise fromage fruit fusee galet gateau gazon glace globe gomme goutte graine grange grue guitare herbe hibou histoire horloge ile image jardin jaune jouet journal jungle lampe lapin lavande legume lettre liane livre loup lumiere lune lutin machine maison manteau marche marin matin medaille melon menthe mer merle miroir mobile monde montagne moteur moulin mouton mur musique navire neige nid noisette nuage nuit ocean oiseau olive ombre ongle orange oreille orage ours page paille pain palmier pantalon papier papillon parapluie parc pate pays peche peinture pelouse pendule perle perroquet pierre pilote pinceau pingouin piste plage plante pluie plume poche poisson pomme pont porte potager poule poussiere prairie prune puzzle quai quartier radis raisin renard requin rire riviere robot roche rose roue route ruban ruche sable sac salade sapin savon scene sel semelle serpent sirop soleil souris sport stylo sucre table tabouret tache tambour tapis tasse theiere tigre timbre tiroir toit tomate tortue toupie tour train tresor triangle tronc tunnel usine vague valise vapeur vache vent verre vert veste viande village violet voile voiture volcan voyage wagon yaourt zebre zone
`.trim().split(/\s+/))];

const phrasesSecretes = generatorTool({
  id: 'phrases-secretes',
  title: 'Phrase secrète',
  category: CATEGORY,
  icon: 'KeyRound',
  accent: 'yellow',
  description: 'Créez une phrase de passe facile à retenir et difficile à deviner.',
  keywords: ['phrase secrète', 'phrase secrete', 'passphrase', 'diceware', 'mot de passe', 'mots', 'générateur', 'sécurité'],
  fields: [
    { id: 'mots', label: 'Nombre de mots', type: 'number', default: 5, min: 4, max: 8, step: 1, integer: true, unit: 'mots' },
    { id: 'separateur', label: 'Séparateur', type: 'select', default: '-', options: [
      { value: '-', label: 'Tiret ( - )' },
      { value: ' ', label: 'Espace' },
      { value: '.', label: 'Point ( . )' },
      { value: '_', label: 'Tiret bas ( _ )' },
      { value: ',', label: 'Virgule' },
    ] },
    { id: 'majuscule', label: 'Majuscule au début', type: 'checkbox', default: false },
  ],
  buttonLabel: 'Créer une phrase secrète',
  resultLabel: 'Votre phrase secrète',
  generate(values) {
    const count = clamp(Math.round(Number(values.mots) || 5), 4, 8);
    const separator = String(values.separateur ?? '-');
    const words = [];
    let previous = '';
    for (let i = 0; i < count; i += 1) {
      let word = PASSPHRASE_WORDS[secureRandomInt(PASSPHRASE_WORDS.length)];
      let attempts = 0;
      while (word === previous && attempts < 20) {
        word = PASSPHRASE_WORDS[secureRandomInt(PASSPHRASE_WORDS.length)];
        attempts += 1;
      }
      words.push(word);
      previous = word;
    }
    let phrase = words.join(separator);
    if (values.majuscule) phrase = phrase.charAt(0).toLocaleUpperCase('fr-FR') + phrase.slice(1);
    const entropy = count * Math.log2(PASSPHRASE_WORDS.length);
    return {
      value: phrase,
      sub: `${count} mots · environ ${fmtFlex(entropy, 0)} bits d’entropie`,
      rows: [
        ['Nombre de mots', String(count)],
        ['Banque de mots', `${PASSPHRASE_WORDS.length} mots`],
        ['Entropie estimée', `${fmtFlex(entropy, 0)} bits`],
        ['Conseil', 'Une phrase par compte important', true],
      ],
      copy: phrase,
    };
  },
  note: 'Une phrase secrète est plus facile à retenir qu’un mot de passe aléatoire. Ne la réutilisez pas sur plusieurs sites.',
});

/* ================================= Code PIN ============================== */

const codePin = generatorTool({
  id: 'code-pin',
  title: 'Générateur de code PIN',
  category: CATEGORY,
  icon: 'Hash',
  accent: 'red',
  description: 'Générez un code PIN aléatoire, sans suite ni répétition facile à deviner.',
  keywords: ['pin', 'code pin', 'code', 'chiffres', 'générateur', 'aléatoire', 'téléphone', 'carte'],
  fields: [
    { id: 'longueur', label: 'Longueur', type: 'number', default: 6, min: 4, max: 12, step: 1, integer: true, unit: 'chiffres' },
    { id: 'nombre', label: 'Nombre de codes', type: 'number', default: 1, min: 1, max: 10, step: 1, integer: true },
    { id: 'eviter', label: 'Éviter les suites et répétitions', type: 'checkbox', default: true },
  ],
  buttonLabel: 'Générer un nouveau code',
  resultLabel: 'Code PIN',
  generate(values) {
    const length = clamp(Math.round(Number(values.longueur) || 6), 4, 12);
    const count = clamp(Math.round(Number(values.nombre) || 1), 1, 10);
    const avoid = Boolean(values.eviter);
    const pins = [];
    for (let n = 0; n < count; n += 1) {
      let pin = '';
      for (let i = 0; i < length; i += 1) {
        let digit = secureRandomInt(10);
        if (avoid && i > 0) {
          const previous = Number(pin[i - 1]);
          let attempts = 0;
          while ((digit === previous || Math.abs(digit - previous) === 1) && attempts < 30) {
            digit = secureRandomInt(10);
            attempts += 1;
          }
        }
        pin += String(digit);
      }
      pins.push(pin);
    }
    const pretty = (pin) => (pin.length % 3 === 0 ? pin.replace(/(\d{3})(?=\d)/g, '$1 ') : pin);
    return {
      value: pretty(pins[0]),
      sub: `${length} chiffres · ${count} code${count > 1 ? 's' : ''} généré${count > 1 ? 's' : ''}`,
      rows: pins.map((pin, index) => [`Code ${index + 1}`, pretty(pin), index === 0]),
      copy: pins.join('\n'),
    };
  },
  note: 'Ce code est fabriqué localement avec une source aléatoire cryptographique. Un code PIN de carte bancaire ne doit jamais être partagé.',
});

/* ============================ Nombres aléatoires ========================= */

const nombresAleatoires = generatorTool({
  id: 'nombres-aleatoires',
  title: 'Nombres aléatoires',
  category: CATEGORY,
  icon: 'Dices',
  accent: 'blue',
  description: 'Tirez un ou plusieurs nombres entiers au hasard dans l’intervalle de votre choix.',
  keywords: ['nombre aléatoire', 'nombre aleatoire', 'tirage', 'hasard', 'random', 'loto', 'dé', 'generateur'],
  fields: [
    { id: 'min', label: 'Minimum', type: 'number', default: 1, step: 1, integer: true },
    { id: 'max', label: 'Maximum', type: 'number', default: 100, step: 1, integer: true },
    { id: 'nombre', label: 'Combien de nombres ?', type: 'number', default: 5, min: 1, max: 20, step: 1, integer: true },
    { id: 'unique', label: 'Sans doublon', type: 'checkbox', default: true },
    { id: 'trier', label: 'Trier du plus petit au plus grand', type: 'checkbox', default: true },
  ],
  buttonLabel: 'Tirer les nombres',
  resultLabel: 'Tirage',
  generate(values) {
    const min = Math.trunc(Number(values.min));
    const max = Math.trunc(Number(values.max));
    const count = clamp(Math.round(Number(values.nombre) || 1), 1, 20);
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      return { value: '—', sub: 'Utilisez des nombres entiers compris dans une plage raisonnable.' };
    }
    if (min > max) return { value: '—', sub: 'Le minimum doit être inférieur ou égal au maximum.' };
    const span = max - min + 1;
    if (!Number.isSafeInteger(span) || span <= 0) return { value: '—', sub: 'Cette plage est trop grande pour un tirage fiable.' };
    if (values.unique && span < count) {
      return { value: '—', sub: `Impossible de tirer ${count} nombres différents dans une plage de ${span}.` };
    }
    const picked = [];
    let guard = 0;
    while (picked.length < count && guard < 10000) {
      const value = min + randomInt53(span);
      if (!values.unique || !picked.includes(value)) picked.push(value);
      guard += 1;
    }
    if (values.trier) picked.sort((a, b) => a - b);
    return {
      value: picked.join(' · '),
      sub: `${count} nombre${count > 1 ? 's' : ''} entre ${min} et ${max}${values.unique ? ' · sans doublon' : ''}`,
      rows: [
        ['Plage', `${min} à ${max}`],
        ['Tirage', values.unique ? 'Sans remise' : 'Avec remise'],
        ['Résultat', picked.join(', '), true],
      ],
      copy: picked.join(', '),
    };
  },
  note: 'Tirage local utilisant la source aléatoire du navigateur. Pour un jeu d’argent, vérifiez les règles et jouez avec modération.',
});

/* ============================== Clés aléatoires ========================== */

const clesAleatoires = generatorTool({
  id: 'cles-aleatoires',
  title: 'Clé aléatoire',
  category: CATEGORY,
  icon: 'Fingerprint',
  accent: 'ink',
  description: 'Fabriquez une clé aléatoire en hexadécimal ou en Base64 pour un usage technique.',
  keywords: ['clé', 'cle', 'aléatoire', 'aleatoire', 'hex', 'base64', 'token', 'secret', 'cryptographie'],
  fields: [
    { id: 'octets', label: 'Taille', type: 'select', default: '32', options: [
      { value: '16', label: '16 octets (128 bits)' },
      { value: '24', label: '24 octets (192 bits)' },
      { value: '32', label: '32 octets (256 bits)' },
      { value: '64', label: '64 octets (512 bits)' },
    ] },
    { id: 'format', label: 'Encodage', type: 'select', default: 'hex', options: [
      { value: 'hex', label: 'Hexadécimal' },
      { value: 'base64', label: 'Base64' },
    ] },
  ],
  buttonLabel: 'Générer une clé',
  resultLabel: 'Clé générée',
  generate(values) {
    const size = Number(values.octets) || 32;
    const bytes = randomBytes(size);
    const value = values.format === 'base64' ? bytesToBase64(bytes) : bytesToHex(bytes);
    return {
      value,
      sub: `${size} octets · ${size * 8} bits · ${values.format === 'base64' ? 'Base64' : 'hexadécimal'}`,
      rows: [
        ['Taille', `${size} octets`],
        ['Entropie', `${size * 8} bits`],
        ['Encodage', values.format === 'base64' ? 'Base64' : 'Hexadécimal', true],
      ],
      copy: value,
    };
  },
  note: 'Clé générée localement avec crypto.getRandomValues. Conservez-la dans un gestionnaire de secrets, pas dans un fichier partagé.',
});

/* ========================= Codes de vérification ========================= */

const codesVerification = generatorTool({
  id: 'codes-verification-fictifs',
  title: 'Code de vérification fictif',
  category: CATEGORY,
  icon: 'ShieldCheck',
  accent: 'yellow',
  description: 'Produisez un code à six chiffres pour une démonstration ou une maquette.',
  keywords: ['code de vérification', 'code verification', 'otp', 'fictif', 'démo', 'demo', 'six chiffres', 'maquette'],
  fields: [],
  buttonLabel: 'Nouveau code fictif',
  resultLabel: 'Code de démonstration',
  generate() {
    let code = '';
    for (let i = 0; i < 6; i += 1) code += String(secureRandomInt(10));
    const pretty = code.replace(/(\d{3})(?=\d)/, '$1 ');
    return {
      value: pretty,
      sub: 'Code fictif à 6 chiffres · pour démonstration uniquement',
      rows: [
        ['Code brut', code],
        ['Usage', 'Démonstration / maquette'],
        ['Validité', 'Aucune — ce code n’ouvre aucun compte', true],
      ],
      copy: code,
    };
  },
  note: 'Ce code n’est relié à aucun service. Ne l’utilisez pas pour protéger un vrai compte.',
});

/* ================================= Hash SHA ============================== */

const hashSha = textTool({
  id: 'hash-sha256',
  title: 'Empreinte SHA',
  category: CATEGORY,
  icon: 'Hash',
  accent: 'blue',
  description: 'Calculez l’empreinte SHA-256, SHA-512, SHA-1 ou MD5 d’un texte.',
  keywords: ['sha', 'sha256', 'sha-256', 'sha512', 'sha1', 'md5', 'hash', 'empreinte', 'cryptographie', 'intégrité'],
  inputLabel: 'Texte à hacher',
  placeholder: 'Saisissez le texte à transformer en empreinte…',
  defaultValue: 'Boussole',
  controls: [
    { id: 'algo', label: 'Algorithme', type: 'select', default: 'SHA-256', options: [
      { value: 'SHA-256', label: 'SHA-256 (recommandé)' },
      { value: 'SHA-512', label: 'SHA-512' },
      { value: 'SHA-1', label: 'SHA-1 (obsolète)' },
      { value: 'MD5', label: 'MD5 (obsolète, compatibilité)' },
    ] },
  ],
  actionLabel: 'Calculer l’empreinte',
  outputLabel: 'Empreinte hexadécimale',
  downloadExt: '.txt',
  downloadName: 'empreinte-sha',
  note: 'SHA-256, SHA-512 et SHA-1 sont calculés avec l’API Web Crypto du navigateur ; MD5 est calculé localement en JavaScript. SHA-1 et MD5 ne sont proposés que pour compatibilité : ils sont obsolètes et ne doivent pas servir à protéger des mots de passe.',
  async run(input, values) {
    const algo = values.algo || 'SHA-256';
    const data = new TextEncoder().encode(input);
    if (algo === 'MD5') {
      const hex = md5Hex(input);
      return {
        output: hex,
        note: `MD5 · ${data.byteLength} octet${data.byteLength > 1 ? 's' : ''} · hexadécimal · MD5 est obsolète pour la sécurité`,
      };
    }
    if (!globalThis.crypto?.subtle) throw new Error('Le calcul SHA nécessite un contexte sécurisé (HTTPS).');
    const digest = await globalThis.crypto.subtle.digest(algo, data);
    const hex = bytesToHex(new Uint8Array(digest));
    return {
      output: hex,
      note: `${algo} · ${data.byteLength} octet${data.byteLength > 1 ? 's' : ''} · hexadécimal${algo === 'SHA-1' ? ' · SHA-1 est obsolète pour la sécurité' : ''}`,
    };
  },
});

/* ================================= Hash MD5 ============================== */

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

export function md5Hex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ''));
  const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;
  const view = new DataView(buffer.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLength; offset += 64) {
    const M = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) M[i] = view.getUint32(offset + i * 4, true);
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i += 1) {
      let F;
      let g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + (((F << MD5_S[i]) | (F >>> (32 - MD5_S[i]))) >>> 0)) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return bytesToHex(out);
}

export const securiteTools = [
  verificateurMotDePasse,
  phrasesSecretes,
  codePin,
  nombresAleatoires,
  clesAleatoires,
  codesVerification,
  hashSha,
];
