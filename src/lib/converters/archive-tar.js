/* Boussole — lecture et écriture TAR (ustar, PAX, noms longs GNU).
   Fonctions pures, sans dépendance, utilisées par les convertisseurs d’archives. */

import { ConversionError } from './core.js';

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();
const ZERO_BLOCK = new Uint8Array(512);

const isZeroBlock = (bytes, offset) => {
  if (offset + 512 > bytes.length) return false;
  for (let i = 0; i < 512; i += 1) if (bytes[offset + i] !== 0) return false;
  return true;
};

const readString = (bytes, offset, length) => {
  let end = offset;
  while (end < offset + length && bytes[end] !== 0) end += 1;
  return decoder.decode(bytes.subarray(offset, end)).replace(/\u0000+$/g, '');
};

const parseOctal = (bytes, offset, length) => {
  let text = '';
  for (let i = 0; i < length; i += 1) {
    const b = bytes[offset + i];
    if (b === 0 || b === 0x20) {
      if (text) break;
      continue;
    }
    text += String.fromCharCode(b);
  }
  const clean = text.trim();
  if (!clean) return 0;
  if (!/^[0-7]+$/.test(clean)) return NaN;
  return parseInt(clean, 8);
};

const parseSize = (bytes, offset, length) => {
  if (bytes[offset] & 0x80) {
    // Taille encodée en base 256 (GNU, archives > 8 Go).
    let value = 0;
    const negative = (bytes[offset] & 0x40) !== 0;
    for (let i = 1; i < length; i += 1) value = value * 256 + bytes[offset + i];
    if (negative) return NaN;
    return value;
  }
  return parseOctal(bytes, offset, length);
};

const checksumMatches = (bytes, offset) => {
  const stored = parseOctal(bytes, offset + 148, 8);
  if (!Number.isFinite(stored)) return false;
  let unsigned = 0;
  let signed = 0;
  for (let i = 0; i < 512; i += 1) {
    const raw = bytes[offset + i];
    const value = i >= 148 && i < 156 ? 0x20 : raw;
    unsigned += value;
    signed += value > 127 ? value - 256 : value;
  }
  return stored === unsigned || stored === signed;
};

const looksLikeTarHeader = (bytes, offset = 0) => {
  if (offset + 512 > bytes.length) return false;
  if (isZeroBlock(bytes, offset)) return true;
  if (!checksumMatches(bytes, offset)) return false;
  const type = String.fromCharCode(bytes[offset + 156] || 0x30);
  return ['0', '\u0000', '1', '2', '3', '4', '5', '6', '7', 'x', 'g', 'L', 'K'].includes(type);
};

export function looksLikeTar(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (data.length < 512) return false;
  if (readString(data, 257, 5) === 'ustar') return true;
  return looksLikeTarHeader(data, 0);
}

/** Analyse les enregistrements PAX : « longueur clé=valeur\n ». */
function parsePax(data) {
  const out = {};
  let i = 0;
  while (i < data.length) {
    let j = i;
    while (j < data.length && data[j] !== 0x20) j += 1;
    if (j >= data.length) break;
    const length = parseInt(decoder.decode(data.subarray(i, j)), 10);
    if (!Number.isInteger(length) || length <= 0 || i + length > data.length) break;
    const record = data.subarray(j + 1, i + length);
    const raw = decoder.decode(record).replace(/\n$/, '');
    const eq = raw.indexOf('=');
    if (eq > 0) out[raw.slice(0, eq)] = raw.slice(eq + 1);
    i += length;
  }
  return out;
}

const toDate = (value, fallback = new Date()) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value < 1e11 ? value * 1000 : value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return fallback;
};

/**
 * Lit une archive TAR non compressée.
 * @param {Uint8Array} input
 * @param {{ maxEntries:number, maxTotalBytes:number, maxFileBytes:number }} limits
 * @returns {{ entries: Array<{name:string, bytes:Uint8Array, mtime:Date, mode:number}>, warnings: string[] }}
 */
export function parseTar(input, limits = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const maxEntries = limits.maxEntries ?? 2000;
  const maxTotalBytes = limits.maxTotalBytes ?? 300 * 1024 * 1024;
  const maxFileBytes = limits.maxFileBytes ?? 200 * 1024 * 1024;
  if (!bytes.length) throw new ConversionError('L’archive TAR est vide.');
  if (!looksLikeTar(bytes)) throw new ConversionError('Ce fichier n’est pas une archive TAR lisible.');

  const entries = [];
  const warnings = [];
  let total = 0;
  let offset = 0;
  let pending = {};
  let globalPax = {};
  let skippedLinks = 0;
  let skippedSpecial = 0;
  let sawEnd = false;

  while (offset + 512 <= bytes.length) {
    if (isZeroBlock(bytes, offset)) {
      sawEnd = true;
      break;
    }
    if (!checksumMatches(bytes, offset)) {
      throw new ConversionError('Archive TAR endommagée : en-tête invalide ou checksum incorrect.');
    }
    const rawName = readString(bytes, offset, 100);
    const prefix = readString(bytes, offset + 345, 155);
    const mode = parseOctal(bytes, offset + 100, 8) || 0o644;
    const size = parseSize(bytes, offset + 124, 12);
    const mtimeSec = parseOctal(bytes, offset + 136, 12);
    const type = String.fromCharCode(bytes[offset + 156] || 0x30);
    if (!Number.isFinite(size) || size < 0) throw new ConversionError('Archive TAR endommagée : taille de fichier invalide.');
    if (size > maxFileBytes) {
      throw new ConversionError(`Un fichier de l’archive dépasse la limite de ${Math.round(maxFileBytes / (1024 * 1024))} Mo une fois décompressé.`);
    }
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;

    if (type === 'x' || type === 'g') {
      if (dataEnd > bytes.length) throw new ConversionError('Archive TAR tronquée : en-tête PAX incomplet.');
      if (size > 1024 * 1024) throw new ConversionError('En-tête PAX anormalement volumineux : archive refusée.');
      const pax = parsePax(bytes.subarray(dataStart, dataEnd));
      if (type === 'g') globalPax = { ...globalPax, ...pax };
      else pending = { ...pending, pax: { ...(pending.pax || {}), ...pax } };
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }
    if (type === 'L' || type === 'K') {
      if (dataEnd > bytes.length) throw new ConversionError('Archive TAR tronquée : nom long incomplet.');
      if (size > 1024 * 1024) throw new ConversionError('Nom de fichier TAR anormalement long : archive refusée.');
      const value = decoder.decode(bytes.subarray(dataStart, dataEnd)).replace(/\u0000+$/g, '');
      if (type === 'L') pending.longName = value;
      else pending.longLink = value;
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }

    const pax = { ...globalPax, ...(pending.pax || {}) };
    const headerName = prefix && !rawName.startsWith('/') ? `${prefix}/${rawName}` : rawName;
    const name = pax.path || pending.longName || headerName;
    const effectiveSize = pax.size !== undefined && /^\d+$/.test(pax.size) ? Number(pax.size) : size;
    const effectiveMtime = pax.mtime !== undefined && Number.isFinite(Number(pax.mtime)) ? Number(pax.mtime) : mtimeSec;
    pending = {};

    if (type === '5' || name.endsWith('/')) {
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }
    if (type === '1' || type === '2') {
      skippedLinks += 1;
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }
    if (!['0', '\u0000', '7'].includes(type)) {
      skippedSpecial += 1;
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }
    if (dataStart + effectiveSize > bytes.length) {
      throw new ConversionError('Archive TAR tronquée : les données d’un fichier sont incomplètes.');
    }
    if (effectiveSize > maxFileBytes) {
      throw new ConversionError(`Le fichier « ${name.slice(0, 80)} » dépasse la limite de ${Math.round(maxFileBytes / (1024 * 1024))} Mo une fois décompressé.`);
    }
    if (entries.length + 1 > maxEntries) {
      throw new ConversionError(`Cette archive contient plus de ${maxEntries} fichiers : extraction refusée pour protéger la mémoire du navigateur.`);
    }
    total += effectiveSize;
    if (total > maxTotalBytes) {
      throw new ConversionError(`Le contenu décompressé dépasse la limite de ${Math.round(maxTotalBytes / (1024 * 1024))} Mo : extraction refusée (protection contre les bombes de décompression).`);
    }
    const data = bytes.slice(dataStart, dataStart + effectiveSize);
    entries.push({
      name,
      bytes: data,
      mtime: new Date((Number.isFinite(effectiveMtime) ? effectiveMtime : Math.floor(Date.now() / 1000)) * 1000),
      mode: mode & 0o777,
    });
    offset = dataStart + Math.ceil(effectiveSize / 512) * 512;
  }

  if (!sawEnd && offset < bytes.length && !isZeroBlock(bytes, offset)) {
    throw new ConversionError('Archive TAR tronquée ou illisible.');
  }
  if (skippedLinks) warnings.push(`${skippedLinks} lien${skippedLinks > 1 ? 's' : ''} symbolique${skippedLinks > 1 ? 's' : ''} ou physique${skippedLinks > 1 ? 's' : ''} ignoré${skippedLinks > 1 ? 's' : ''} par sécurité.`);
  if (skippedSpecial) warnings.push(`${skippedSpecial} entrée${skippedSpecial > 1 ? 's' : ''} spéciale${skippedSpecial > 1 ? 's' : ''} (périphérique, FIFO…) ignorée${skippedSpecial > 1 ? 's' : ''}.`);
  return { entries, warnings };
}

const writeOctal = (target, offset, length, value) => {
  const text = Math.max(0, Math.floor(Number(value) || 0)).toString(8).padStart(length - 1, '0').slice(-(length - 1));
  for (let i = 0; i < length - 1; i += 1) target[offset + i] = text.charCodeAt(i);
  target[offset + length - 1] = 0;
};

const writeString = (target, offset, length, text) => {
  const encoded = encoder.encode(String(text || ''));
  const count = Math.min(encoded.length, length);
  target.set(encoded.subarray(0, count), offset);
};

const truncateUtf8 = (text, maxBytes) => {
  if (encoder.encode(text).length <= maxBytes) return text;
  let out = '';
  for (const char of text) {
    if (encoder.encode(out + char).length > maxBytes) break;
    out += char;
  }
  return out || 'fichier';
};

const splitTarName = (name) => {
  const normalized = String(name || 'fichier').replace(/\\/g, '/').replace(/^\/+/, '') || 'fichier';
  if (encoder.encode(normalized).length <= 100) return { name: normalized, prefix: '', longName: '' };
  // Coupure ustar sur « / » : préfixe ≤ 155 octets, nom ≤ 100 octets.
  const parts = normalized.split('/');
  for (let cut = parts.length - 1; cut >= 1; cut -= 1) {
    const prefix = parts.slice(0, cut).join('/');
    const rest = parts.slice(cut).join('/');
    if (encoder.encode(prefix).length <= 155 && encoder.encode(rest).length <= 100) {
      return { name: rest, prefix, longName: '' };
    }
  }
  // Nom trop long pour ustar : en-tête GNU LongLink (type 'L') avant le fichier.
  return { name: truncateUtf8(normalized, 100), prefix: '', longName: normalized };
};

function encodeHeader({ name, prefix = '', size = 0, mtimeSec = 0, mode = 0o644, type = '0' }) {
  const header = new Uint8Array(512);
  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, mode & 0o777);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtimeSec);
  for (let i = 148; i < 156; i += 1) header[i] = 0x20;
  header[156] = type.charCodeAt(0);
  writeString(header, 257, 6, 'ustar');
  header[263] = 0x30;
  header[264] = 0x30;
  writeString(header, 345, 155, prefix);
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i];
  const chk = sum.toString(8).padStart(6, '0');
  for (let i = 0; i < 6; i += 1) header[148 + i] = chk.charCodeAt(i);
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function buildHeader(entry) {
  const split = splitTarName(entry.name);
  const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []);
  const mtime = toDate(entry.mtime);
  const mtimeSec = Math.max(0, Math.floor(mtime.getTime() / 1000));
  const header = encodeHeader({
    name: split.name,
    prefix: split.prefix,
    size: data.length,
    mtimeSec,
    mode: entry.mode ?? 0o644,
    type: '0',
  });
  return { header, data, longName: split.longName, mtimeSec, mode: entry.mode ?? 0o644 };
}

/**
 * Crée une archive TAR non compressée.
 * @param {Array<{name:string, bytes:Uint8Array, mtime?:Date|number, mode?:number}>} entries
 * @param {{ keepMetadata?: boolean }} options
 */
export function createTar(entries, options = {}) {
  const keepMetadata = options.keepMetadata !== false;
  const now = new Date();
  const parts = [];
  let total = 0;
  for (const entry of entries || []) {
    const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []);
    if (!data.length) {
      // Un fichier vide reste valide dans un TAR (en-tête + zéro octet de données).
    }
    const { header, data: payload, longName, mtimeSec, mode } = buildHeader({
      ...entry,
      bytes: data,
      mtime: keepMetadata ? entry.mtime : now,
      mode: keepMetadata ? entry.mode : 0o644,
    });
    if (longName) {
      const longBytes = encoder.encode(`${longName}\u0000`);
      parts.push(encodeHeader({ name: '././@LongLink', size: longBytes.length, mtimeSec, mode, type: 'L' }));
      parts.push(longBytes);
      const longPad = (512 - (longBytes.length % 512)) % 512;
      if (longPad) parts.push(new Uint8Array(longPad));
      total += 512 + Math.ceil(longBytes.length / 512) * 512;
    }
    parts.push(header);
    if (payload.length) {
      parts.push(payload);
      const pad = (512 - (payload.length % 512)) % 512;
      if (pad) parts.push(new Uint8Array(pad));
    }
    total += 512 + Math.ceil(payload.length / 512) * 512;
  }
  parts.push(ZERO_BLOCK, ZERO_BLOCK);
  total += 1024;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export { toDate };
