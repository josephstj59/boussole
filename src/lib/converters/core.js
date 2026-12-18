/* Boussole — socle commun des convertisseurs.
   Fonctions pures (testables dans Node) : lecture des octets, contrôle du
   format réel, encodage Base64, CRC32 et messages d’erreur en français. */

import { detectFileSignature, extOfName } from '../signatures.js';

export class ConversionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConversionError';
  }
}

export const MAX_TEXT_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
export const MAX_DOC_BYTES = 45 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 150 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
export const MAX_ARCHIVE_BYTES = 150 * 1024 * 1024;

const starts = (bytes, signature, offset = 0) => {
  if (!bytes || bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
};

const ascii = (bytes, offset, length) => {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) out += String.fromCharCode(bytes[offset + i]);
  return out;
};

export function baseName(name, fallback = 'fichier') {
  const clean = String(name || '').replace(/^.*[\\/]/, '');
  const base = clean.replace(/\.[^.]+$/, '').trim();
  return (base || fallback).replace(/[^\p{L}\p{N}._ -]+/gu, '-').replace(/\s+/g, ' ').slice(0, 80) || fallback;
}

export function extOf(name) {
  return extOfName(name);
}

export function withExtension(name, ext) {
  return `${baseName(name)}.${String(ext).replace(/^\./, '')}`;
}

/** Décode un texte : UTF-8 strict, puis Windows-1252 (documents français anciens). */
export function decodeText(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      text = new TextDecoder('windows-1252').decode(bytes);
    } catch {
      text = new TextDecoder('utf-8').decode(bytes);
    }
  }
  return text.replace(/^\uFEFF/, '');
}

export function encodeText(text) {
  return new TextEncoder().encode(String(text ?? ''));
}

export function isProbablyBinary(bytes) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  let control = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) return true;
    if (b < 9 || (b > 13 && b < 32)) control += 1;
  }
  return sample.length > 0 && control / sample.length > 0.03;
}

export function toBase64(bytes, { chunk = 0x8000 } = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode.apply(null, data.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(text) {
  const clean = String(text || '').replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) {
    throw new ConversionError('Le contenu Base64 est vide ou contient des caractères invalides.');
  }
  const normalized = clean.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new ConversionError('Le contenu Base64 est invalide ou tronqué.');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

let crcTable = null;
export function crc32(bytes, start = 0) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = start; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const textLooksLikeHtml = (text) => /^\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<(?:div|p|h[1-6]|table|ul|ol|article|section|main|header|footer|span|a|img|br|style|script)[\s>])/i.test(text.slice(0, 4000));
const textLooksLikeSvg = (text) => /<svg[\s>]/i.test(text.slice(0, 4000));
const textLooksLikeXml = (text) => /^\s*(?:<\?xml[\s>]|<[a-zA-Z_][\w:.-]*(?:\s[^>]*)?\/?>)/.test(text.slice(0, 4000)) && /<\/[a-zA-Z_][\w:.-]*>|<\/>/.test(text.slice(0, 4000));

/** Reconnaît le format réel d’un fichier, au-delà de son extension. */
export function detectFormat(bytes, name = '') {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const ext = extOf(name);
  if (!data.length) return { family: 'empty', mime: 'application/octet-stream', label: 'fichier vide', ext };
  const b = data;
  const sig = detectFileSignature(b);
  const extOk = (...list) => list.includes(ext);

  if (starts(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { family: 'pdf', mime: 'application/pdf', label: 'PDF', ext };
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { family: 'image:png', mime: 'image/png', label: 'image PNG', ext };
  if (starts(b, [0xff, 0xd8, 0xff])) return { family: 'image:jpg', mime: 'image/jpeg', label: 'image JPEG', ext };
  if (starts(b, [0x47, 0x49, 0x46, 0x38])) return { family: 'image:gif', mime: 'image/gif', label: 'image GIF', ext };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { family: 'image:webp', mime: 'image/webp', label: 'image WebP', ext };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return { family: 'audio:wav', mime: 'audio/wav', label: 'audio WAV', ext };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'AVI ') return { family: 'video:avi', mime: 'video/x-msvideo', label: 'vidéo AVI', ext };
  if (starts(b, [0x42, 0x4d]) && b.length >= 14) return { family: 'image:bmp', mime: 'image/bmp', label: 'image BMP', ext };
  if (starts(b, [0x49, 0x49, 0x2a, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2a])) return { family: 'image:tiff', mime: 'image/tiff', label: 'image TIFF', ext };
  if (starts(b, [0x00, 0x00, 0x01, 0x00])) return { family: 'image:ico', mime: 'image/x-icon', label: 'icône ICO', ext };

  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4).toLowerCase();
    if (['avif', 'avis'].includes(brand)) return { family: 'image:avif', mime: 'image/avif', label: 'image AVIF', ext };
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { family: 'image:heic', mime: 'image/heic', label: 'image HEIC/HEIF', ext };
    if (['m4a ', 'm4b ', 'm4p '].includes(brand)) return { family: 'audio:m4a', mime: 'audio/mp4', label: 'audio M4A', ext };
    if (brand === 'qt  ') return { family: 'video:mov', mime: 'video/quicktime', label: 'vidéo MOV', ext };
    if (/^3g2/.test(brand)) return { family: 'video:3gp', mime: 'video/3gpp2', label: 'vidéo 3G2', ext };
    if (/^3gp/.test(brand)) return { family: 'video:3gp', mime: 'video/3gpp', label: 'vidéo 3GP', ext };
    if (['m4v ', 'm4v'].includes(brand)) return { family: 'video:m4v', mime: 'video/x-m4v', label: 'vidéo M4V', ext };
    if (ext === 'm4a' || ext === 'm4r') return { family: 'audio:m4a', mime: 'audio/mp4', label: 'audio M4A', ext };
    if (ext === 'm4v') return { family: 'video:m4v', mime: 'video/x-m4v', label: 'vidéo M4V', ext };
    if (ext === 'mov') return { family: 'video:mov', mime: 'video/quicktime', label: 'vidéo MOV', ext };
    if (ext === '3gp' || ext === '3g2') return { family: 'video:3gp', mime: 'video/3gpp', label: 'vidéo 3GP', ext };
    return { family: 'video:mp4', mime: 'video/mp4', label: 'vidéo MP4', ext };
  }

  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) {
    const head = ascii(b, 0, Math.min(b.length, 4096)).toLowerCase();
    if (head.includes('webm')) return { family: 'video:webm', mime: 'video/webm', label: 'vidéo WebM', ext };
    return { family: 'video:mkv', mime: 'video/x-matroska', label: 'vidéo MKV', ext };
  }
  if (starts(b, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) {
    return ext === 'wma'
      ? { family: 'audio:wma', mime: 'audio/x-ms-wma', label: 'audio WMA', ext }
      : { family: 'video:wmv', mime: 'video/x-ms-wmv', label: 'vidéo WMV', ext };
  }
  if (ascii(b, 0, 4) === 'FLV' || starts(b, [0x46, 0x4c, 0x56, 0x01])) return { family: 'video:flv', mime: 'video/x-flv', label: 'vidéo FLV', ext };
  if (starts(b, [0x00, 0x00, 0x01, 0xba]) || (b[0] === 0x47 && b.length > 188 && b[188] === 0x47)) return { family: 'video:mpeg', mime: 'video/mpeg', label: 'vidéo MPEG', ext };
  if (ascii(b, 0, 4) === 'OggS') {
    const head = ascii(b, 0, Math.min(b.length, 512));
    if (/OpusHead/.test(head) || ext === 'opus') return { family: 'audio:opus', mime: 'audio/opus', label: 'audio OPUS', ext };
    return ext === 'ogv' ? { family: 'video:webm', mime: 'video/ogg', label: 'vidéo Ogg', ext } : { family: 'audio:ogg', mime: 'audio/ogg', label: 'audio OGG', ext };
  }
  if (ascii(b, 0, 4) === 'fLaC') return { family: 'audio:flac', mime: 'audio/flac', label: 'audio FLAC', ext };
  if (ascii(b, 0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(b, 8, 4))) return { family: 'audio:aiff', mime: 'audio/aiff', label: 'audio AIFF', ext };
  if (starts(b, [0x49, 0x44, 0x33]) || (b.length >= 2 && b[0] === 0xff && [0xfb, 0xfa, 0xf3, 0xf2, 0xf9, 0xfd].includes(b[1]))) {
    return { family: 'audio:mp3', mime: 'audio/mpeg', label: 'audio MP3', ext };
  }
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { family: 'audio:aac', mime: 'audio/aac', label: 'audio AAC', ext };

  if (starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06])) {
    return { family: 'zip', mime: 'application/zip', label: 'archive ZIP ou document Office/OpenDocument', ext };
  }
  if (starts(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return { family: 'rar', mime: 'application/vnd.rar', label: 'archive RAR', ext };
  if (starts(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { family: '7z', mime: 'application/x-7z-compressed', label: 'archive 7Z', ext };
  if (starts(b, [0x1f, 0x8b])) return { family: 'gz', mime: 'application/gzip', label: 'archive GZIP', ext };
  if (b.length >= 262 && ascii(b, 257, 5) === 'ustar') return { family: 'tar', mime: 'application/x-tar', label: 'archive TAR', ext };
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (ext === 'xls') return { family: 'xls', mime: 'application/vnd.ms-excel', label: 'classeur Excel XLS', ext };
    return { family: 'ole', mime: 'application/x-ole-storage', label: 'document Office hérité', ext };
  }

  // Formats textuels : l’extension aide seulement à distinguer les variantes.
  if (!isProbablyBinary(b)) {
    const text = decodeText(b);
    if (textLooksLikeSvg(text)) return { family: 'image:svg', mime: 'image/svg+xml', label: 'image SVG', ext };
    if (text.trimStart().startsWith('{\\rtf')) return { family: 'rtf', mime: 'application/rtf', label: 'document RTF', ext };
    if (ext === 'css') return { family: 'css', mime: 'text/css', label: 'feuille de style CSS', ext };
    if (ext === 'scss') return { family: 'scss', mime: 'text/x-scss', label: 'feuille de style SCSS', ext };
    if (ext === 'md' || ext === 'markdown') return { family: 'md', mime: 'text/markdown', label: 'Markdown', ext };
    if (ext === 'json' || ext === 'geojson' || ext === 'webmanifest') {
      try {
        JSON.parse(text);
        return { family: 'json', mime: 'application/json', label: 'JSON', ext };
      } catch {
        return { family: 'invalid:json', mime: 'application/json', label: 'JSON invalide', ext };
      }
    }
    if (ext === 'csv' || ext === 'tsv') return { family: 'csv', mime: 'text/csv', label: 'CSV', ext };
    if (ext === 'xml' || ext === 'rss' || ext === 'atom' || ext === 'xhtml') return { family: 'xml', mime: 'application/xml', label: 'XML', ext };
    if (ext === 'yaml' || ext === 'yml') return { family: 'yaml', mime: 'application/yaml', label: 'YAML', ext };
    if (ext === 'html' || ext === 'htm' || textLooksLikeHtml(text)) return { family: 'html', mime: 'text/html', label: 'page HTML', ext };
    if (textLooksLikeXml(text) && !textLooksLikeHtml(text)) return { family: 'xml', mime: 'application/xml', label: 'XML', ext };
    if (/\{\s*"|\[\s*\{|^\s*\{[\s\S]*\}\s*$/.test(text.slice(0, 2000))) {
      try {
        JSON.parse(text);
        return { family: 'json', mime: 'application/json', label: 'JSON', ext };
      } catch {
        /* texte quelconque */
      }
    }
    if (ext === 'txt' || ext === 'log' || !ext) return { family: 'txt', mime: 'text/plain', label: 'texte brut', ext };
    return { family: 'txt', mime: 'text/plain', label: 'texte brut', ext };
  }

  return { family: `other:${sig.mime || 'binary'}`, mime: sig.mime || 'application/octet-stream', label: sig.label || 'format binaire', ext };
}

const FAMILY_LABELS = {
  'image:jpg': 'image JPEG', 'image:png': 'image PNG', 'image:webp': 'image WebP', 'image:gif': 'image GIF',
  'image:bmp': 'image BMP', 'image:tiff': 'image TIFF', 'image:ico': 'icône ICO', 'image:svg': 'image SVG',
  'image:avif': 'image AVIF', 'image:heic': 'image HEIC', 'audio:mp3': 'audio MP3', 'audio:wav': 'audio WAV',
  'audio:m4a': 'audio M4A', 'audio:aac': 'audio AAC', 'audio:ogg': 'audio OGG', 'audio:opus': 'audio OPUS',
  'audio:flac': 'audio FLAC', 'audio:wma': 'audio WMA', 'audio:aiff': 'audio AIFF', 'video:mp4': 'vidéo MP4',
  'video:webm': 'vidéo WebM', 'video:mov': 'vidéo MOV', 'video:mkv': 'vidéo MKV', 'video:avi': 'vidéo AVI',
  'video:flv': 'vidéo FLV', 'video:wmv': 'vidéo WMV', 'video:mpeg': 'vidéo MPEG', 'video:3gp': 'vidéo 3GP',
  'video:m4v': 'vidéo M4V', pdf: 'PDF', docx: 'document Word DOCX', xlsx: 'classeur Excel XLSX',
  xls: 'classeur Excel XLS', pptx: 'présentation PowerPoint PPTX', odt: 'document ODT', epub: 'livre EPUB',
  rtf: 'document RTF', txt: 'texte brut', md: 'Markdown', html: 'page HTML', css: 'CSS', scss: 'SCSS',
  csv: 'CSV', json: 'JSON', xml: 'XML', yaml: 'YAML', svg: 'image SVG', zip: 'archive ZIP', rar: 'archive RAR',
  '7z': 'archive 7Z', tar: 'archive TAR', gz: 'archive GZIP', base64: 'contenu Base64',
};

export function familyLabel(family) {
  if (FAMILY_LABELS[family]) return FAMILY_LABELS[family];
  if (family === 'audio') return 'fichier audio';
  if (family === 'video') return 'fichier vidéo';
  if (family === 'image') return 'image';
  if (family === 'text') return 'texte brut';
  return String(family || 'fichier').replace(/^image:/, 'image ').replace(/^audio:/, 'audio ').replace(/^video:/, 'vidéo ').toUpperCase();
}

export function familyMatches(actual, expected) {
  if (expected === 'text') return ['txt', 'md', 'html', 'css', 'scss', 'csv', 'json', 'xml', 'yaml', 'rtf'].includes(actual) || actual.startsWith('invalid:');
  if (expected === 'image') return actual.startsWith('image:');
  if (expected === 'audio') return actual.startsWith('audio:');
  if (expected === 'video') return actual.startsWith('video:');
  if (expected === 'zip') return actual === 'zip' || ['docx', 'xlsx', 'pptx', 'odt', 'epub'].includes(actual);
  if (expected === 'tar') return actual === 'tar';
  if (expected === 'targz') return actual === 'gz' || actual === 'targz';
  if (expected === 'txt') return ['txt', 'md', 'html', 'css', 'scss', 'csv', 'json', 'xml', 'yaml', 'rtf', 'invalid:json'].includes(actual);
  if (expected === 'md' || expected === 'html' || expected === 'xml' || expected === 'csv' || expected === 'css' || expected === 'scss' || expected === 'yaml') {
    if (expected === 'html') return actual === 'html' || actual === 'txt';
    return actual === expected || actual === 'txt';
  }
  return actual === expected;
}

/** Détermine la famille réelle, y compris pour les conteneurs ZIP (Office, ODT, EPUB). */
export async function detectRealFamily(bytes, name = '') {
  const base = detectFormat(bytes, name);
  if (base.family !== 'zip') return base;
  try {
    const { unzipSync, strFromU8 } = await import('fflate');
    const wanted = new Set(['mimetype', 'META-INF/container.xml', 'word/document.xml', 'xl/workbook.xml', 'ppt/presentation.xml']);
    // Plafond de sécurité : on ne décompresse jamais une entrée de métadonnées
    // volumineuse (bombe ZIP) pour reconnaître un conteneur Office/ODT/EPUB.
    const entries = unzipSync(bytes, {
      filter: (entry) => {
        if (!wanted.has(entry.name)) return false;
        const limit = entry.name === 'mimetype' ? 1024 : 2 * 1024 * 1024;
        return Number(entry.originalSize || 0) <= limit && Number(entry.size || 0) <= limit;
      },
    });
    const mime = entries.mimetype ? strFromU8(entries.mimetype).trim() : '';
    if (entries['word/document.xml']) return { ...base, family: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'document Word DOCX' };
    if (entries['xl/workbook.xml']) return { ...base, family: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'classeur Excel XLSX' };
    if (entries['ppt/presentation.xml']) return { ...base, family: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'présentation PowerPoint PPTX' };
    if (mime === 'application/vnd.oasis.opendocument.text') return { ...base, family: 'odt', mime: 'application/vnd.oasis.opendocument.text', label: 'document ODT' };
    if (mime === 'application/epub+zip' || entries['META-INF/container.xml']) return { ...base, family: 'epub', mime: 'application/epub+zip', label: 'livre EPUB' };
  } catch {
    /* archive illisible : le moteur le signalera */
  }
  return base;
}

export function formatMismatch(file, actual, expected) {
  const label = familyLabel(actual.family);
  const target = familyLabel(expected[0]);
  return new ConversionError(
    `Le fichier « ${file?.name || 'sans nom'} » ne correspond pas à cet outil. Format réel détecté : ${label} ; format attendu : ${target}. Vérifiez le fichier ou choisissez l’outil adapté.`,
  );
}

/** Contrôle taille, vide et format réel avant de lancer une conversion. */
export async function prepareInput(spec, file) {
  if (!file) throw new ConversionError('Choisissez au moins un fichier.');
  const maxBytes = spec.maxBytes || 100 * 1024 * 1024;
  if (file.size === 0) throw new ConversionError(`Le fichier « ${file.name} » est vide.`);
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new ConversionError(`Le fichier « ${file.name} » dépasse la limite de ${mb} Mo pour cet outil.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const expected = spec.from || [];
  if (expected.includes('base64')) {
    const text = decodeText(bytes).trim();
    if (!text) throw new ConversionError('Le fichier Base64 est vide.');
    let ok = false;
    try { fromBase64(text); ok = true; } catch { ok = false; }
    if (!ok) throw new ConversionError(`Le fichier « ${file.name} » ne contient pas du Base64 valide.`);
    return { bytes, text, family: { family: 'base64', mime: 'text/plain', label: 'contenu Base64' } };
  }
  if (spec.engine === 'format') {
    const text = decodeText(bytes);
    if (isProbablyBinary(bytes)) throw new ConversionError(`Le fichier « ${file.name} » contient des données binaires et ne peut pas être lu comme du texte.`);
    const detected = detectFormat(bytes, file.name);
    if (expected.length && !expected.some((item) => familyMatches(detected.family, item))) {
      if (detected.family === 'invalid:json') throw new ConversionError(`Le fichier « ${file.name} » n’est pas un JSON valide. Vérifiez les virgules, guillemets et accolades.`);
      throw formatMismatch(file, detected, expected);
    }
    return { bytes, text, family: detected };
  }
  const detected = await detectRealFamily(bytes, file.name);
  if (expected.length && !expected.some((item) => familyMatches(detected.family, item))) {
    if (detected.family === 'empty') throw new ConversionError(`Le fichier « ${file.name} » est vide.`);
    throw formatMismatch(file, detected, expected);
  }
  return { bytes, family: detected };
}

export const MIME_BY_EXT = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
  epub: 'application/epub+zip', rtf: 'application/rtf', txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8', htm: 'text/html;charset=utf-8', css: 'text/css;charset=utf-8', scss: 'text/x-scss;charset=utf-8',
  csv: 'text/csv;charset=utf-8', json: 'application/json;charset=utf-8', xml: 'application/xml;charset=utf-8',
  yaml: 'application/yaml;charset=utf-8', yml: 'application/yaml;charset=utf-8', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  bmp: 'image/bmp', tiff: 'image/tiff', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm',
  mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', gifv: 'image/gif', zip: 'application/zip',
  rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip',
  tgz: 'application/gzip', xhtml: 'application/xhtml+xml',
};

export const mimeFor = (ext) => MIME_BY_EXT[String(ext || '').toLowerCase()] || 'application/octet-stream';

/** Extrait les données utiles d’un objet résultat de moteur. */
export function output(name, bytes, ext) {
  return { name, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), mime: mimeFor(ext), ext };
}
