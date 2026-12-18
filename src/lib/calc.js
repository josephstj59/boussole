/* --------------------------------------------------------------------------
   Boussole — moteur de calcul pur (sans DOM).
   Toutes les fonctions sont déterministes et testables avec Node.
-------------------------------------------------------------------------- */

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/* ----------------------------- Pourcentages ----------------------------- */

export const percentOf = (percent, value) => (Number(percent) / 100) * Number(value);

export const percentShare = (part, total) =>
  Number(total) === 0 ? null : (Number(part) / Number(total)) * 100;

export const percentChange = (from, to) =>
  Number(from) === 0 ? null : ((Number(to) - Number(from)) / Number(from)) * 100;

/* -------------------------- Remise & pourboire -------------------------- */

export function discountBreakdown(price, discount1, discount2 = 0) {
  const p = Number(price);
  const d1 = clamp(Number(discount1) || 0, 0, 100);
  const d2 = clamp(Number(discount2) || 0, 0, 100);
  const final = p * (1 - d1 / 100) * (1 - d2 / 100);
  const saved = p - final;
  return {
    final,
    saved,
    effectivePercent: p > 0 ? (saved / p) * 100 : 0,
  };
}

export function tipBreakdown(amount, tipPercent, people) {
  const a = Number(amount);
  const tipRate = Math.max(0, Number(tipPercent) || 0);
  const n = Math.max(1, Math.floor(Number(people) || 1));
  const tip = (a * tipRate) / 100;
  const total = a + tip;
  return {
    tip,
    total,
    perPerson: total / n,
    tipPerPerson: tip / n,
    people: n,
  };
}

/* ---------------------------------- TVA --------------------------------- */

export function vatConvert(amount, rate, direction = 'htToTtc') {
  const a = Number(amount);
  const r = Number(rate) || 0;
  if (direction === 'ttcToHt') {
    const ht = a / (1 + r / 100);
    return { ht, vat: a - ht, ttc: a };
  }
  const ht = a;
  const vat = (ht * r) / 100;
  return { ht, vat, ttc: ht + vat };
}

/* -------------------------- Prêt & épargne ------------------------------ */

export function loanPayment(principal, annualRate, years) {
  const P = Number(principal);
  const monthlyRate = Number(annualRate) / 100 / 12;
  const months = Math.round(Number(years) * 12);
  if (!(P > 0) || !(months > 0)) {
    return { monthly: 0, total: 0, interest: 0, months: Math.max(0, months || 0) };
  }
  const monthly =
    monthlyRate === 0
      ? P / months
      : (P * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
  const total = monthly * months;
  return { monthly, total, interest: total - P, months };
}

export function savingsProjection(initial, monthly, years, annualRate) {
  const P = Math.max(0, Number(initial) || 0);
  const M = Math.max(0, Number(monthly) || 0);
  const n = Math.max(0, Math.round(Number(years) * 12));
  const r = Number(annualRate) / 100 / 12;
  const growth = r === 0 ? 1 : Math.pow(1 + r, n);
  const fvInitial = P * growth;
  const fvMonthly = r === 0 ? M * n : M * ((growth - 1) / r);
  const final = fvInitial + fvMonthly;
  const contributed = P + M * n;
  return { final, contributed, interest: final - contributed, months: n };
}

/* ------------------------------- Unités --------------------------------- */

export const UNIT_CATEGORIES = {
  longueur: {
    label: 'Longueur',
    defaults: { value: 10, from: 'km', to: 'mi' },
    units: [
      { id: 'mm', label: 'Millimètre (mm)', factor: 0.001 },
      { id: 'cm', label: 'Centimètre (cm)', factor: 0.01 },
      { id: 'm', label: 'Mètre (m)', factor: 1 },
      { id: 'km', label: 'Kilomètre (km)', factor: 1000 },
      { id: 'in', label: 'Pouce (in)', factor: 0.0254 },
      { id: 'ft', label: 'Pied (ft)', factor: 0.3048 },
      { id: 'mi', label: 'Mile (mi)', factor: 1609.344 },
    ],
  },
  masse: {
    label: 'Masse',
    defaults: { value: 1, from: 'kg', to: 'lb' },
    units: [
      { id: 'mg', label: 'Milligramme (mg)', factor: 0.000001 },
      { id: 'g', label: 'Gramme (g)', factor: 0.001 },
      { id: 'kg', label: 'Kilogramme (kg)', factor: 1 },
      { id: 't', label: 'Tonne (t)', factor: 1000 },
      { id: 'oz', label: 'Once (oz)', factor: 0.028349523125 },
      { id: 'lb', label: 'Livre (lb)', factor: 0.45359237 },
    ],
  },
  temperature: {
    label: 'Température',
    defaults: { value: 20, from: 'c', to: 'f' },
    units: [
      { id: 'c', label: 'Degré Celsius (°C)' },
      { id: 'f', label: 'Degré Fahrenheit (°F)' },
      { id: 'k', label: 'Kelvin (K)' },
    ],
  },
  volume: {
    label: 'Volume',
    defaults: { value: 1, from: 'l', to: 'cup' },
    units: [
      { id: 'ml', label: 'Millilitre (ml)', factor: 0.001 },
      { id: 'cl', label: 'Centilitre (cl)', factor: 0.01 },
      { id: 'l', label: 'Litre (l)', factor: 1 },
      { id: 'm3', label: 'Mètre cube (m³)', factor: 1000 },
      { id: 'tsp', label: 'Cuillère à café (5 ml)', factor: 0.005 },
      { id: 'tbsp', label: 'Cuillère à soupe (15 ml)', factor: 0.015 },
      { id: 'cup', label: 'Tasse (250 ml)', factor: 0.25 },
      { id: 'gal', label: 'Gallon US (3,785 l)', factor: 3.785411784 },
    ],
  },
  surface: {
    label: 'Surface',
    defaults: { value: 50, from: 'm2', to: 'ft2' },
    units: [
      { id: 'cm2', label: 'Centimètre carré (cm²)', factor: 0.0001 },
      { id: 'm2', label: 'Mètre carré (m²)', factor: 1 },
      { id: 'a', label: 'Are (a)', factor: 100 },
      { id: 'ha', label: 'Hectare (ha)', factor: 10000 },
      { id: 'km2', label: 'Kilomètre carré (km²)', factor: 1000000 },
      { id: 'ft2', label: 'Pied carré (ft²)', factor: 0.09290304 },
    ],
  },
  vitesse: {
    label: 'Vitesse',
    defaults: { value: 100, from: 'kmh', to: 'mph' },
    units: [
      { id: 'kmh', label: 'Kilomètre par heure (km/h)', factor: 1 },
      { id: 'ms', label: 'Mètre par seconde (m/s)', factor: 3.6 },
      { id: 'mph', label: 'Mile par heure (mph)', factor: 1.609344 },
      { id: 'kn', label: 'Nœud (kn)', factor: 1.852 },
    ],
  },
  duree: {
    label: 'Durée',
    defaults: { value: 2, from: 'h', to: 'min' },
    units: [
      { id: 's', label: 'Seconde (s)', factor: 1 },
      { id: 'min', label: 'Minute (min)', factor: 60 },
      { id: 'h', label: 'Heure (h)', factor: 3600 },
      { id: 'jour', label: 'Jour (24 h)', factor: 86400 },
      { id: 'semaine', label: 'Semaine (7 j)', factor: 604800 },
    ],
  },
  donnees: {
    label: 'Données',
    defaults: { value: 5, from: 'go', to: 'mo' },
    units: [
      { id: 'o', label: 'Octet (o)', factor: 1 },
      { id: 'ko', label: 'Kilooctet (Ko)', factor: 1000 },
      { id: 'mo', label: 'Mégaoctet (Mo)', factor: 1000000 },
      { id: 'go', label: 'Gigaoctet (Go)', factor: 1000000000 },
      { id: 'to', label: 'Téraoctet (To)', factor: 1000000000000 },
    ],
  },
};

export function convertUnit(value, category, fromId, toId) {
  const cat = UNIT_CATEGORIES[category];
  const v = Number(value);
  if (!cat || !Number.isFinite(v)) return null;

  if (category === 'temperature') {
    let celsius;
    if (fromId === 'c') celsius = v;
    else if (fromId === 'f') celsius = ((v - 32) * 5) / 9;
    else if (fromId === 'k') celsius = v - 273.15;
    else return null;

    if (toId === 'c') return celsius;
    if (toId === 'f') return (celsius * 9) / 5 + 32;
    if (toId === 'k') return celsius + 273.15;
    return null;
  }

  const from = cat.units.find((u) => u.id === fromId);
  const to = cat.units.find((u) => u.id === toId);
  if (!from || !to) return null;
  return (v * from.factor) / to.factor;
}

/* -------------------------- Convertisseur cuisine ----------------------- */

export const RECIPE_INGREDIENTS = [
  { id: 'eau', label: 'Eau', density: 1 },
  { id: 'farine', label: 'Farine', density: 0.53 },
  { id: 'sucre', label: 'Sucre en poudre', density: 0.85 },
  { id: 'riz', label: 'Riz cru', density: 0.85 },
  { id: 'lait', label: 'Lait', density: 1.03 },
  { id: 'huile', label: 'Huile', density: 0.92 },
  { id: 'beurre', label: 'Beurre fondu', density: 0.91 },
  { id: 'miel', label: 'Miel', density: 1.42 },
  { id: 'cacao', label: 'Cacao en poudre', density: 0.42 },
];

export const RECIPE_UNITS = [
  { id: 'g', label: 'Grammes (g)', kind: 'mass', factor: 1 },
  { id: 'kg', label: 'Kilogrammes (kg)', kind: 'mass', factor: 1000 },
  { id: 'ml', label: 'Millilitres (ml)', kind: 'volume', factor: 1 },
  { id: 'cl', label: 'Centilitres (cl)', kind: 'volume', factor: 10 },
  { id: 'l', label: 'Litres (l)', kind: 'volume', factor: 1000 },
  { id: 'tbsp', label: 'Cuillères à soupe', kind: 'volume', factor: 15 },
  { id: 'tsp', label: 'Cuillères à café', kind: 'volume', factor: 5 },
  { id: 'cup', label: 'Tasses (250 ml)', kind: 'volume', factor: 250 },
];

export function convertRecipe(ingredientId, amount, unitId) {
  const ingredient = RECIPE_INGREDIENTS.find((i) => i.id === ingredientId);
  const unit = RECIPE_UNITS.find((u) => u.id === unitId);
  const value = Number(amount);
  if (!ingredient || !unit || !Number.isFinite(value) || value < 0) return null;

  let grams;
  let ml;
  if (unit.kind === 'mass') {
    grams = value * unit.factor;
    ml = grams / ingredient.density;
  } else {
    ml = value * unit.factor;
    grams = ml * ingredient.density;
  }
  return {
    ingredient,
    grams,
    ml,
    cl: ml / 10,
    liters: ml / 1000,
    tbsp: ml / 15,
    tsp: ml / 5,
    cups: ml / 250,
  };
}

/* --------------------------------- Café --------------------------------- */

export const COFFEE_METHODS = [
  { id: 'doux', label: 'Café léger', ratio: 50, note: 'Peu corsé, idéal le matin' },
  { id: 'filtre', label: 'Filtre / V60', ratio: 60, note: 'Doux et aromatique' },
  { id: 'piston', label: 'Cafetière à piston', ratio: 75, note: 'Corsé et rond' },
  { id: 'moka', label: 'Cafetière italienne', ratio: 100, note: 'Intense, style moka' },
];

export function coffeeDose(cups, gramsPerLiter) {
  const n = Math.max(0, Number(cups) || 0);
  const ratio = Number(gramsPerLiter) || 60;
  const waterMl = n * 250;
  const coffeeG = (waterMl / 1000) * ratio;
  return {
    cups: n,
    waterMl,
    waterL: waterMl / 1000,
    coffeeG,
    ratio: 1000 / ratio,
    tbsp: coffeeG / 6,
    tsp: coffeeG / 2,
  };
}

/* ----------------------------- Mots de passe ---------------------------- */

const PASSWORD_SETS = {
  upper: { full: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', safe: 'ABCDEFGHJKLMNPQRSTUVWXYZ' },
  lower: { full: 'abcdefghijklmnopqrstuvwxyz', safe: 'abcdefghjkmnpqrstuvwxyz' },
  digits: { full: '0123456789', safe: '23456789' },
  symbols: { full: '!@#$%^&*()-_=+[]{};:,.?', safe: '!@#$%^&*()-_=+[]{};:,.?' },
};

export function secureRandomInt(max) {
  if (!(max > 0)) return 0;
  if (globalThis.crypto?.getRandomValues) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    let value;
    do {
      globalThis.crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }
  return Math.floor(Math.random() * max);
}

export function buildPassword(length, options, randInt = secureRandomInt) {
  const len = clamp(Math.floor(Number(length) || 0), 4, 64);
  const avoid = Boolean(options.avoidAmbiguous);
  const pools = Object.entries(PASSWORD_SETS)
    .filter(([key]) => Boolean(options[key]))
    .map(([, set]) => (avoid ? set.safe : set.full));

  if (!pools.length) {
    return { password: '', poolSize: 0, entropy: 0 };
  }

  const pool = pools.join('');
  const chars = [];
  if (len >= pools.length) {
    for (const set of pools) chars.push(set[randInt(set.length)]);
  }
  while (chars.length < len) chars.push(pool[randInt(pool.length)]);

  // Mélange de Fisher-Yates avec la même source aléatoire.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return {
    password: chars.join(''),
    poolSize: pool.length,
    entropy: len * Math.log2(pool.length),
  };
}

export function passwordStrength(entropy) {
  if (entropy < 40) return { score: 1, label: 'Faible', tone: 'red' };
  if (entropy < 60) return { score: 2, label: 'Correct', tone: 'yellow' };
  if (entropy < 80) return { score: 3, label: 'Solide', tone: 'blue' };
  return { score: 4, label: 'Blindé', tone: 'ink' };
}

/* -------------------------------- Texte --------------------------------- */

const STOPWORDS = new Set([
  'au', 'aux', 'avec', 'ce', 'ces', 'dans', 'de', 'des', 'du', 'elle', 'elles', 'en', 'et',
  'eux', 'il', 'ils', 'je', 'la', 'le', 'les', 'leur', 'leurs', 'lui', 'ma', 'mais', 'me',
  'meme', 'memes', 'mes', 'moi', 'mon', 'ne', 'nos', 'notre', 'nous', 'on', 'ou', 'par',
  'pas', 'pour', 'qu', 'que', 'quel', 'quelle', 'quelles', 'quels', 'qui', 'sa', 'se', 'ses',
  'son', 'sont', 'sur', 'ta', 'te', 'tes', 'toi', 'ton', 'tu', 'un', 'une', 'vos', 'votre',
  'vous', 'c', 'd', 'j', 'l', 'm', 'n', 's', 't', 'y', 'a', 'ai', 'as', 'avons', 'avez',
  'ont', 'est', 'es', 'sommes', 'etes', 'suis', 'sera', 'seront', 'serait', 'seraient',
  'etait', 'etaient', 'fut', 'furent', 'soit', 'soient', 'avoir', 'etre', 'fait', 'faire',
  'plus', 'moins', 'tres', 'tout', 'tous', 'toute', 'toutes', 'aussi', 'encore', 'deja',
  'sans', 'sous', 'entre', 'vers', 'chez', 'donc', 'car', 'ni', 'or', 'comme', 'lors',
  'cette', 'cet', 'celui', 'celle', 'ceux', 'celles', 'dont', 'quand', 'alors', 'si',
]);

export function analyzeText(input) {
  const text = String(input ?? '');
  const chars = Array.from(text).length;
  const charsNoSpaces = Array.from(text.replace(/\s/g, '')).length;
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)) : [];
  const sentences = trimmed
    ? trimmed
        .split(/[.!?…]+(?:\s+|$)/)
        .map((s) => s.trim())
        .filter((s) => /[\p{L}\p{N}]/u.test(s)).length
    : 0;
  const paragraphs = trimmed
    ? trimmed
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean).length
    : 0;
  const readingMinutes = words.length / 200;
  return {
    chars,
    charsNoSpaces,
    words: words.length,
    sentences,
    paragraphs,
    readingMinutes,
  };
}

export function topWords(input, limit = 6) {
  const tokens = String(input ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const counts = new Map();
  for (const token of tokens) {
    if (token.length < 2 || STOPWORDS.has(token) || /^\d+$/.test(token)) continue;
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

export const TEXT_TRANSFORMS = {
  upper: (text) => text.toLocaleUpperCase('fr-FR'),
  lower: (text) => text.toLocaleLowerCase('fr-FR'),
  sentence: (text) =>
    text
      .toLocaleLowerCase('fr-FR')
      .replace(/(^\s*[\p{L}]|[.!?…]\s+[\p{L}]|\n\s*[\p{L}])/gu, (match) =>
        match.toLocaleUpperCase('fr-FR'),
      ),
  title: (text) =>
    text
      .toLocaleLowerCase('fr-FR')
      .replace(/(^|[\s\-'’(])(\p{L})/gu, (_, sep, letter) => sep + letter.toLocaleUpperCase('fr-FR')),
  stripAccents: (text) =>
    text
      .replace(/œ/g, 'oe')
      .replace(/Œ/g, 'OE')
      .replace(/æ/g, 'ae')
      .replace(/Æ/g, 'AE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''),
  trimSpaces: (text) =>
    text
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim(),
  removeEmptyLines: (text) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n'),
  sortLines: (text) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))
      .join('\n'),
};

/* --------------------------- Nombres en lettres ------------------------- */

const FR_UNITS = [
  'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf',
];
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function frenchUnder100(n) {
  if (n < 20) return FR_UNITS[n];
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return FR_TENS[t];
    if (u === 1) return `${FR_TENS[t]} et un`;
    return `${FR_TENS[t]}-${FR_UNITS[u]}`;
  }
  if (n < 80) {
    if (n === 71) return 'soixante et onze';
    return `soixante-${FR_UNITS[n - 60]}`;
  }
  const rest = n - 80;
  if (rest === 0) return 'quatre-vingts';
  return `quatre-vingt-${FR_UNITS[rest]}`;
}

function frenchUnder1000(n) {
  if (n < 100) return frenchUnder100(n);
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const head = h === 1 ? 'cent' : `${FR_UNITS[h]} cent`;
  if (rest === 0) return h === 1 ? 'cent' : `${head}s`;
  return `${head} ${frenchUnder100(rest)}`;
}

export const MAX_FRENCH_NUMBER = 999_999_999_999n;

export function integerToFrenchWords(value) {
  let n;
  try {
    n = BigInt(value);
  } catch {
    throw new TypeError('Valeur entière attendue');
  }
  if (n < 0n) throw new RangeError('Nombre négatif non pris en charge');
  if (n > MAX_FRENCH_NUMBER) throw new RangeError('Nombre trop grand');
  if (n === 0n) return 'zéro';

  const parts = [];
  let rest = n;
  const scales = [
    { div: 1_000_000_000n, one: 'milliard', many: 'milliards', thousand: false },
    { div: 1_000_000n, one: 'million', many: 'millions', thousand: false },
    { div: 1000n, one: 'mille', many: 'mille', thousand: true },
  ];

  for (const scale of scales) {
    const count = rest / scale.div;
    if (count > 0n) {
      rest %= scale.div;
      const c = Number(count);
      if (scale.thousand) {
        if (c === 1) {
          parts.push('mille');
        } else {
          // Devant « mille », « cent » et « vingt » ne prennent pas de « s ».
          const word = frenchUnder1000(c).replace(/(cents|vingts)$/, (m) => m.slice(0, -1));
          parts.push(`${word} mille`);
        }
      } else {
        const word = c === 1 ? 'un' : frenchUnder1000(c);
        parts.push(`${word} ${c === 1 ? scale.one : scale.many}`);
      }
    }
  }
  if (rest > 0n) parts.push(frenchUnder1000(Number(rest)));
  return parts.join(' ');
}

export function amountToFrenchEuros(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) throw new TypeError('Montant invalide');
  const cents = Math.round((Math.abs(value) + Number.EPSILON) * 100);
  if (cents > 99_999_999_999_999) throw new RangeError('Montant trop grand');

  const euros = Math.floor(cents / 100);
  const centimes = cents % 100;
  const negative = value < 0 && cents > 0;

  const eurosWords = integerToFrenchWords(BigInt(euros));
  const needsDe = /(million|milliard)s?$/.test(eurosWords);
  let text = `${eurosWords}${needsDe ? " d'" : ' '}${euros > 1 ? 'euros' : 'euro'}`;

  if (centimes > 0) {
    text += ` et ${integerToFrenchWords(BigInt(centimes))} ${centimes > 1 ? 'centimes' : 'centime'}`;
  }
  return negative ? `moins ${text}` : text;
}

/* -------------------------------- Dates --------------------------------- */

const MS_DAY = 86_400_000;
const pad2 = (n) => String(n).padStart(2, '0');

export function parseISODate(iso) {
  if (typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function toISODate(date) {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function daysInMonth(year, monthIndex) {
  const date = new Date(Date.UTC(year, monthIndex + 1, 0));
  date.setUTCFullYear(year);
  return date.getUTCDate();
}

function addMonthsClampedUTC(date, monthsToAdd) {
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + monthsToAdd;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const day = Math.min(date.getUTCDate(), daysInMonth(year, month));
  const result = new Date(Date.UTC(year, month, day));
  result.setUTCFullYear(year);
  return result;
}

export function daysBetween(startISO, endISO) {
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / MS_DAY);
}

export function weekdaysBetween(startISO, endISO) {
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (!start || !end) return null;
  const from = Math.min(start.getTime(), end.getTime());
  const to = Math.max(start.getTime(), end.getTime());
  const totalDays = Math.round((to - from) / MS_DAY);
  const fullWeeks = Math.floor(totalDays / 7);
  let count = fullWeeks * 5;
  const startDay = new Date(from).getUTCDay();
  for (let i = 0; i < totalDays % 7; i += 1) {
    const day = (startDay + i) % 7;
    if (day !== 0 && day !== 6) count += 1;
  }
  return count;
}

export function calendarDiff(startISO, endISO) {
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (!start || !end) return null;
  const negative = end.getTime() < start.getTime();
  const first = negative ? end : start;
  const last = negative ? start : end;

  let years = last.getUTCFullYear() - first.getUTCFullYear();
  let months = last.getUTCMonth() - first.getUTCMonth();
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  let anchor = addMonthsClampedUTC(first, years * 12 + months);
  if (anchor.getTime() > last.getTime()) {
    if (months === 0) {
      years -= 1;
      months = 11;
    } else {
      months -= 1;
    }
    anchor = addMonthsClampedUTC(first, years * 12 + months);
  }
  const days = Math.round((last.getTime() - anchor.getTime()) / MS_DAY);
  return { years, months, days, negative };
}

export function addDateDuration(iso, amount, unit = 'days', direction = 'add') {
  const date = parseISODate(iso);
  const n = Math.trunc(Number(amount));
  if (!date || !Number.isFinite(n)) return null;
  const signed = direction === 'subtract' ? -n : n;

  if (unit === 'days' || unit === 'weeks') {
    const result = new Date(date.getTime());
    result.setUTCDate(result.getUTCDate() + signed * (unit === 'weeks' ? 7 : 1));
    return toISODate(result);
  }
  if (unit === 'months') return toISODate(addMonthsClampedUTC(date, signed));
  if (unit === 'years') return toISODate(addMonthsClampedUTC(date, signed * 12));
  return null;
}

export function formatFrenchDate(iso, { weekday = false, long = true } = {}) {
  const date = parseISODate(iso);
  if (!date) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC',
    weekday: weekday ? 'long' : undefined,
    day: 'numeric',
    month: long ? 'long' : 'short',
    year: 'numeric',
  }).format(date);
}

export function computeAge(birthISO, atISO) {
  const birth = parseISODate(birthISO);
  const at = parseISODate(atISO);
  if (!birth || !at) return { valid: false, reason: 'invalid' };
  if (birth.getTime() > at.getTime()) return { valid: false, reason: 'future' };

  const diff = calendarDiff(birthISO, atISO);
  const totalDays = Math.round((at.getTime() - birth.getTime()) / MS_DAY);
  const totalMonths = diff.years * 12 + diff.months;
  const totalWeeks = Math.floor(totalDays / 7);

  const birthdayForYear = (year) => {
    const day = Math.min(birth.getUTCDate(), daysInMonth(year, birth.getUTCMonth()));
    const date = new Date(Date.UTC(year, birth.getUTCMonth(), day));
    date.setUTCFullYear(year);
    return date;
  };

  let next = birthdayForYear(at.getUTCFullYear());
  if (next.getTime() < at.getTime()) next = birthdayForYear(at.getUTCFullYear() + 1);
  const daysToNextBirthday = Math.round((next.getTime() - at.getTime()) / MS_DAY);

  return {
    valid: true,
    years: diff.years,
    months: diff.months,
    days: diff.days,
    totalDays,
    totalMonths,
    totalWeeks,
    nextBirthdayISO: toISODate(next),
    daysToNextBirthday,
  };
}

/* ------------------------------- Sommeil -------------------------------- */

export const SLEEP_CYCLE_MINUTES = 90;
export const SLEEP_FALL_ASLEEP_MINUTES = 15;

export function computeSleepTimes(time, mode = 'bedtime') {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || '');
  if (!match) return null;
  const base = Number(match[1]) * 60 + Number(match[2]);

  return [6, 5, 4, 3].map((cycles) => {
    let total;
    let dayOffset = 0;
    if (mode === 'bedtime') {
      total = base + SLEEP_FALL_ASLEEP_MINUTES + cycles * SLEEP_CYCLE_MINUTES;
      while (total >= 1440) {
        total -= 1440;
        dayOffset += 1;
      }
    } else {
      total = base - SLEEP_FALL_ASLEEP_MINUTES - cycles * SLEEP_CYCLE_MINUTES;
      while (total < 0) {
        total += 1440;
        dayOffset -= 1;
      }
    }
    return {
      cycles,
      time: `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`,
      dayOffset,
      sleepMinutes: cycles * SLEEP_CYCLE_MINUTES,
      recommended: cycles === 5,
    };
  });
}

/* -------------------------------- Santé --------------------------------- */

export function bmiResult(weightKg, heightCm) {
  const w = Number(weightKg);
  const h = Number(heightCm) / 100;
  const bmi = w / (h * h);
  let category;
  let tone;
  if (bmi < 18.5) {
    category = 'Insuffisance pondérale';
    tone = 'yellow';
  } else if (bmi < 25) {
    category = 'Corpulence normale';
    tone = 'blue';
  } else if (bmi < 30) {
    category = 'Surpoids';
    tone = 'yellow';
  } else if (bmi < 35) {
    category = 'Obésité modérée';
    tone = 'red';
  } else if (bmi < 40) {
    category = 'Obésité sévère';
    tone = 'red';
  } else {
    category = 'Obésité morbide';
    tone = 'red';
  }
  return {
    bmi,
    category,
    tone,
    healthyMin: 18.5 * h * h,
    healthyMax: 24.9 * h * h,
  };
}

export const ACTIVITY_LEVELS = [
  { id: 'sedentaire', label: 'Sédentaire', factor: 1.2, hint: 'Peu ou pas d’exercice' },
  { id: 'legere', label: 'Légère', factor: 1.375, hint: 'Sport 1 à 3 jours par semaine' },
  { id: 'moderee', label: 'Modérée', factor: 1.55, hint: 'Sport 3 à 5 jours par semaine' },
  { id: 'intense', label: 'Intense', factor: 1.725, hint: 'Sport 6 à 7 jours par semaine' },
  { id: 'tres-intense', label: 'Très intense', factor: 1.9, hint: 'Métier physique ou sport intensif' },
];

export function dailyEnergy({ sex, age, height, weight, activity }) {
  const level = ACTIVITY_LEVELS.find((a) => a.id === activity) || ACTIVITY_LEVELS[0];
  const bmr =
    10 * Number(weight) + 6.25 * Number(height) - 5 * Number(age) + (sex === 'homme' ? 5 : -161);
  const maintenance = bmr * level.factor;
  return {
    bmr,
    maintenance,
    activityExtra: maintenance - bmr,
    factor: level.factor,
    activityLabel: level.label,
  };
}

/* ----------------------------- Électricité ------------------------------ */

export function electricityCost({ watts, hoursPerDay, daysPerMonth, pricePerKwh }) {
  const w = Number(watts);
  const h = Number(hoursPerDay);
  const d = Number(daysPerMonth);
  const p = Number(pricePerKwh);
  const kwhPerDay = (w / 1000) * h;
  const kwhPerMonth = kwhPerDay * d;
  return {
    kwhPerDay,
    kwhPerMonth,
    kwhPerYear: kwhPerMonth * 12,
    costPerHour: (w / 1000) * p,
    costPerDay: kwhPerDay * p,
    costPerMonth: kwhPerMonth * p,
    costPerYear: kwhPerMonth * p * 12,
  };
}

/* ------------------------------ Fuseaux --------------------------------- */

export function getTimeZoneOffsetMinutes(instant, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUTC - instant.getTime()) / 60000);
}

export function zonedDateTimeToInstant(dateISO, timeStr, timeZone) {
  const date = parseISODate(dateISO);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr || '');
  if (!date || !match) return null;
  const guess = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
  );
  const offset1 = getTimeZoneOffsetMinutes(new Date(guess), timeZone);
  let instant = guess - offset1 * 60000;
  const offset2 = getTimeZoneOffsetMinutes(new Date(instant), timeZone);
  if (offset2 !== offset1) instant = guess - offset2 * 60000;
  return new Date(instant);
}

export function formatZonedDateTime(instant, timeZone) {
  const formatter = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = pad2(Number(parts.hour) % 24);
  return {
    time: `${hour}:${parts.minute}`,
    date: `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`,
  };
}

export function getZonedWallClock(instant, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = pad2(Number(parts.hour) % 24);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${parts.minute}`,
  };
}

export function convertTimeZone(dateISO, timeStr, fromZone, toZone) {
  const instant = zonedDateTimeToInstant(dateISO, timeStr, fromZone);
  if (!instant) return null;
  const sourceOffset = getTimeZoneOffsetMinutes(instant, fromZone);
  const targetOffset = getTimeZoneOffsetMinutes(instant, toZone);
  return {
    instantMs: instant.getTime(),
    source: formatZonedDateTime(instant, fromZone),
    target: formatZonedDateTime(instant, toZone),
    sourceOffsetMinutes: sourceOffset,
    targetOffsetMinutes: targetOffset,
    diffMinutes: targetOffset - sourceOffset,
  };
}

/* ------------------------------ Tirage au sort -------------------------- */

export function secureShuffle(items, randInt = secureRandomInt) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pickWinners(entries, count, randInt = secureRandomInt) {
  const pool = [...entries];
  const wanted = Math.min(Math.max(1, Math.floor(Number(count) || 1)), pool.length);
  return secureShuffle(pool, randInt).slice(0, wanted);
}

/* ------------------------- Mise en forme des nombres -------------------- */

export function formatNumber(value, { decimals = 2, minDecimals = 0 } = {}) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatSmart(value, sig = 6) {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  let decimals;
  if (abs >= 1e9) decimals = 0;
  else if (abs >= 1000) decimals = Math.min(4, Math.max(0, sig - Math.floor(Math.log10(abs)) - 1));
  else if (abs >= 1) decimals = Math.min(6, Math.max(0, sig - Math.floor(Math.log10(abs)) - 1));
  else decimals = Math.min(8, sig - Math.floor(Math.log10(abs)) - 1);
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: Math.max(0, decimals) }).format(value);
}

export function formatEuro(value, { decimals = 2 } = {}) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}
