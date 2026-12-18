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

const CATEGORY = 'Sécurité & confidentialité';

/* ------------------------------ Petits outils ---------------------------- */

const bytesToHex = (bytes) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const bytesToBase64 = (bytes) => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

const base64ToBytes = (value) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const randomBytes = (length) => {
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
  description: 'Calculez l’empreinte SHA-256, SHA-512 ou SHA-1 d’un texte.',
  keywords: ['sha', 'sha256', 'sha-256', 'sha512', 'sha1', 'hash', 'empreinte', 'cryptographie', 'intégrité'],
  inputLabel: 'Texte à hacher',
  placeholder: 'Saisissez le texte à transformer en empreinte…',
  defaultValue: 'Boussole',
  controls: [
    { id: 'algo', label: 'Algorithme', type: 'select', default: 'SHA-256', options: [
      { value: 'SHA-256', label: 'SHA-256 (recommandé)' },
      { value: 'SHA-512', label: 'SHA-512' },
      { value: 'SHA-1', label: 'SHA-1 (obsolète)' },
    ] },
  ],
  actionLabel: 'Calculer l’empreinte',
  outputLabel: 'Empreinte hexadécimale',
  downloadExt: '.txt',
  downloadName: 'empreinte-sha',
  note: 'Le calcul se fait avec l’API Web Crypto du navigateur. SHA-1 est proposé pour compatibilité, mais n’est plus considéré comme sûr pour la sécurité.',
  async run(input, values) {
    if (!globalThis.crypto?.subtle) throw new Error('Le calcul SHA nécessite un contexte sécurisé (HTTPS).');
    const algo = values.algo || 'SHA-256';
    const data = new TextEncoder().encode(input);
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

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly',
  'cutt.ly', 'rebrand.ly', 'shorturl.at', 'lnkd.in', 'rb.gy', 'tiny.cc',
  's.id', 'v.gd', 'qr.ae', 't.ly', 'shorte.st',
]);
const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'top', 'xyz', 'click', 'link', 'gq', 'tk', 'ml', 'cf', 'work', 'support', 'rest', 'cam', 'surf', 'monster']);
const URGENCY_WORDS = ['urgent', 'urgence', 'immédiat', 'immediat', 'sous 24h', 'sous 48h', 'suspendu', 'suspendue', 'expiré', 'expire', 'expirée', 'clôturé', 'cloture', 'dernière chance', 'derniere chance', 'cliquez vite', 'colis en attente', 'remboursement', 'amende', 'compte bloqué', 'compte bloque', 'vérification immédiate', 'verification immediate'];
const BRAND_WORDS = ['impots', 'ameli', 'cpam', 'assurance-maladie', 'banque', 'paypal', 'laposte', 'chronopost', 'colissimo', 'sfr', 'orange', 'edf', 'netflix', 'amazon', 'apple', 'microsoft', 'service-public', 'caf', 'urssaf', 'livraison', 'colis', 'mot-de-passe', 'connexion'];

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
const VAULT_ITERATIONS = 210000;

async function deriveVaultKey(password, salt) {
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

function loadVault() {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((note) => note && note.id && note.title && note.cipher && note.salt && note.iv) : [];
  } catch {
    return [];
  }
}

function saveVault(notes) {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(notes));
    return true;
  } catch {
    showToast('Stockage local indisponible : la note reste seulement en mémoire.');
    return false;
  }
}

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

export const securiteTools = [
  verificateurMotDePasse,
  phrasesSecretes,
  codePin,
  nombresAleatoires,
  clesAleatoires,
  codesVerification,
  hashSha,
  hashMd5,
  base64Tool,
  urlCodec,
  htmlCodec,
  liensSuspects,
  fuitesDonnees,
  qrCodeWifi,
  coffreFortNotes,
  metadonneesImages,
];
