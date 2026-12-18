/* --------------------------------------------------------------------------
   Boussole — petites fonctions locales pour les fichiers :
   renommage en lot, regroupement par taille, fusion de textes.
-------------------------------------------------------------------------- */

const splitName = (name) => {
  const clean = String(name ?? 'fichier').replace(/[\\/]+/g, '-');
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return { base: clean, ext: '' };
  return { base: clean.slice(0, dot), ext: clean.slice(dot) };
};

const applyCase = (value, mode) => {
  if (mode === 'lower') return value.toLocaleLowerCase('fr');
  if (mode === 'upper') return value.toLocaleUpperCase('fr');
  if (mode === 'title') {
    return value.toLocaleLowerCase('fr').replace(/(^|[\s._-])(\p{L})/gu, (_, sep, letter) => `${sep}${letter.toLocaleUpperCase('fr')}`);
  }
  return value;
};

const sanitizePart = (value) =>
  String(value ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Construit les nouveaux noms de fichiers.
 * files: [{ name }] ou ['a.txt']. options: prefix, suffix, find, replace, caseMode,
 * numbering, start, step, pad, separator.
 * Renvoie [{ original, renamed, changed, collisionAdjusted }].
 */
export function buildRenamedNames(files, options = {}) {
  const {
    prefix = '',
    suffix = '',
    find = '',
    replace = '',
    caseMode = 'keep',
    numbering = false,
    start = 1,
    step = 1,
    pad = 2,
    separator = '-',
  } = options;
  const list = (files || []).map((file) => (typeof file === 'string' ? file : file?.name || 'fichier'));
  const safePrefix = sanitizePart(prefix);
  const safeSuffix = sanitizePart(suffix);
  const safeFind = String(find ?? '');
  const safeReplace = sanitizePart(replace);
  const used = new Set();
  const startNumber = Number.isFinite(Number(start)) ? Math.trunc(Number(start)) : 1;
  const stepNumber = Number.isFinite(Number(step)) && Number(step) !== 0 ? Math.trunc(Number(step)) : 1;
  const width = Math.min(8, Math.max(1, Math.trunc(Number(pad)) || 1));

  return list.map((original, index) => {
    const { base, ext } = splitName(original);
    let nextBase = base;
    if (safeFind) nextBase = nextBase.split(safeFind).join(safeReplace);
    nextBase = applyCase(nextBase, caseMode);
    nextBase = sanitizePart(nextBase).replace(/^\.+|\.+$/g, '');
    if (!nextBase) nextBase = 'fichier';
    let body = `${safePrefix}${nextBase}${safeSuffix}`;
    if (numbering) {
      const number = String(startNumber + index * stepNumber).padStart(width, '0');
      body = `${body}${body ? separator : ''}${number}`;
    }
    body = sanitizePart(body).replace(/^\.+|\.+$/g, '') || 'fichier';
    const nextExt = sanitizePart(ext);
    let renamed = `${body}${nextExt}`;
    let collisionAdjusted = false;
    let counter = 2;
    while (used.has(renamed.toLocaleLowerCase('fr'))) {
      collisionAdjusted = true;
      renamed = `${body}-${counter}${nextExt}`;
      counter += 1;
    }
    used.add(renamed.toLocaleLowerCase('fr'));
    return { original, renamed, changed: renamed !== original, collisionAdjusted };
  });
}

/** Regroupe des fichiers par taille (les doublons ne peuvent avoir que même taille). */
export function groupFilesBySize(files) {
  const map = new Map();
  (files || []).forEach((file, index) => {
    const size = Number(file?.size ?? 0);
    if (!map.has(size)) map.set(size, []);
    map.get(size).push({ index, file });
  });
  return [...map.entries()]
    .map(([size, items]) => ({ size, items }))
    .sort((a, b) => b.items.length - a.items.length || b.size - a.size);
}

/** Fusionne des textes selon un séparateur et un éventuel en-tête de fichier. */
export function mergeTextContents(entries, { separator = '\n\n', addFilename = false } = {}) {
  const parts = (entries || []).map(({ name, text }, index) => {
    const content = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (!addFilename) return content;
    const header = `===== ${name || `Fichier ${index + 1}`} =====`;
    return `${header}\n${content}`;
  });
  return parts.filter((part) => part !== '').join(separator);
}

export { splitName };
