/* --------------------------------------------------------------------------
   Boussole — Sécurité des fichiers.
   Tout est traité dans le navigateur :
   • coffre chiffré AES-256-GCM avec clé dérivée par PBKDF2-SHA-256 ;
   • protection / déverrouillage de PDF (AES-256) ;
   • archives ZIP chiffrées (AES-256 / ZipCrypto en lecture) ;
   • nettoyage des métadonnées (images, PDF, Office, OpenDocument, SVG).
   Aucun fichier ni mot de passe n’est envoyé ou conservé.
-------------------------------------------------------------------------- */

import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const latin1 = new TextDecoder('latin1');

export const CONTAINER_EXTENSION = '.boussole';
export const CONTAINER_MAGIC = 'BSL1';
export const PBKDF2_ITERATIONS = 600000;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_FILE_BYTES = 150 * 1024 * 1024;
export const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 500;

const MAGIC_BYTES = new Uint8Array([0x42, 0x53, 0x4c, 0x31]); // BSL1
const HEADER_LENGTH = 4 + 1 + 1 + 4 + 16 + 12; // 38 octets
const MAX_META_LENGTH = 64 * 1024;
const MIN_ITERATIONS = 10000;
const MAX_ITERATIONS = 5000000;

/* --------------------------------- Erreurs -------------------------------- */

export function secureError(message, code = 'error') {
  const error = new Error(message);
  error.code = code;
  return error;
}

/* ----------------------------- Outils binaires ---------------------------- */

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('Données binaires attendues.');
}

function startsWithBytes(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function readU16(bytes, offset) {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function writeU32(bytes, offset, value) {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function readU32LE(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function writeU32LE(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function ascii(bytes, offset, length) {
  if (offset < 0 || offset >= bytes.length) return '';
  return latin1.decode(bytes.subarray(offset, Math.min(bytes.length, offset + length)));
}

export function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function toHex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function zeroBytes(bytes) {
  if (bytes instanceof Uint8Array) bytes.fill(0);
}

/** Nettoie un nom de fichier pour un téléchargement sûr. */
export function cleanFilename(name, fallback = 'fichier') {
  let value = String(name ?? '').split(/[\\/]/).pop() || '';
  value = value
    .replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120);
  return value || fallback;
}

function cleanArchivePath(name, fallback = 'fichier') {
  const parts = String(name ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part && part !== '.' && part !== '..')
    .map((part) => part.replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, '-'));
  const last = parts.pop();
  return [...parts, cleanFilename(last || '', fallback)].filter(Boolean).join('/');
}

/* ---------------------------- Force du mot de passe ----------------------- */

export function passwordStrength(password) {
  const value = String(password ?? '');
  if (!value) return { score: 0, label: 'Aucun mot de passe', hints: [] };
  const length = [...value].length;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(value)).length;
  const hints = [];
  let score = 0;
  if (length >= MIN_PASSWORD_LENGTH) score += 1;
  else hints.push(`Utilisez au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  if (length >= 12) score += 1;
  if (classes >= 2) score += 1;
  if (classes >= 3) score += 1;
  if (classes >= 4 && length >= 12) score += 1;
  if (/^(.)\1+$/.test(value) || /(?:motdepasse|password|azerty|qwerty|012345|123456|admin|bonjour|soleil)/i.test(value)) {
    score = Math.min(score, 1);
    hints.push('Évitez les mots ou suites trop courants.');
  } else if (/(.)\1{2,}/.test(value)) {
    score = Math.max(0, score - 1);
    hints.push('Évitez de répéter le même caractère.');
  }
  const finalScore = Math.max(0, Math.min(4, score));
  const labels = ['Très faible', 'Faible', 'Moyen', 'Bon', 'Excellent'];
  return { score: finalScore, label: labels[finalScore], hints: hints.slice(0, 2) };
}

/* ----------------------- Détection du type de fichier --------------------- */

export function isPdfBytes(input) {
  const bytes = toBytes(input);
  const head = ascii(bytes, 0, Math.min(bytes.length, 1024));
  return head.includes('%PDF-');
}

export function isZipBytes(input) {
  const bytes = toBytes(input);
  return (
    startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08])
  );
}

export function isOleBytes(input) {
  const bytes = toBytes(input);
  return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

/**
 * Détecte le type réel d’un fichier à partir de sa signature binaire.
 * Retourne : pdf, jpeg, png, webp, gif, svg, zip, office, odf, ole ou other.
 */
export function detectFileKind(input, name = '') {
  const bytes = toBytes(input);
  if (isPdfBytes(bytes)) return 'pdf';
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return 'gif';
  if (isZipBytes(bytes)) {
    const head = latin1.decode(bytes.subarray(0, Math.min(bytes.length, 131072)));
    const isOoxml = head.includes('[Content_Types].xml') && (head.includes('word/document.xml') || head.includes('xl/workbook.xml') || head.includes('ppt/presentation.xml'));
    if (isOoxml) return 'office';
    if (head.includes('application/vnd.oasis.opendocument')) return 'odf';
    return 'zip';
  }
  if (isOleBytes(bytes)) return 'ole';
  const extension = String(name || '').toLowerCase().split('.').pop();
  const start = ascii(bytes, 0, Math.min(bytes.length, 1024)).trimStart();
  if (extension === 'svg' || /^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(start)) return 'svg';
  return 'other';
}

export function isImageKind(kind) {
  return ['jpeg', 'png', 'webp', 'gif', 'svg'].includes(kind);
}

/* ============================ Coffre Boussole ============================ */

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw secureError('Le chiffrement a besoin d’une connexion sécurisée (HTTPS) et d’un navigateur récent.', 'crypto');
  }
  return subtle;
}

function normalizePassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw secureError('Saisissez un mot de passe.', 'password');
  }
  if (password.length > 1024) {
    throw secureError('Le mot de passe est trop long (1024 caractères maximum).', 'password');
  }
  return password;
}

async function deriveKey(password, salt, iterations) {
  const subtle = getSubtle();
  const material = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function isSecureContainer(input) {
  const bytes = toBytes(input);
  return startsWithBytes(bytes, MAGIC_BYTES);
}

export function inspectContainer(input) {
  const bytes = toBytes(input);
  if (!isSecureContainer(bytes) || bytes.length < HEADER_LENGTH) return null;
  return {
    version: bytes[4],
    flags: bytes[5],
    iterations: readU32(bytes, 6),
  };
}

/**
 * Chiffre un fichier avec AES-256-GCM et le mot de passe fourni.
 * Le nom, le type et la date d’origine sont chiffrés avec le contenu.
 */
export async function encryptFile(input, { name = 'fichier', type = 'application/octet-stream', password, iterations = PBKDF2_ITERATIONS } = {}) {
  const bytes = toBytes(input);
  const secret = normalizePassword(password);
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw secureError('Paramètres de chiffrement invalides.', 'options');
  }
  const meta = {
    v: 1,
    name: cleanFilename(name),
    type: String(type || 'application/octet-stream').slice(0, 160),
    size: bytes.byteLength,
    createdAt: new Date().toISOString(),
  };
  const metaBytes = encoder.encode(JSON.stringify(meta));
  if (metaBytes.length > MAX_META_LENGTH) throw secureError('Le nom du fichier est trop long.', 'format');
  const plaintext = new Uint8Array(4 + metaBytes.length + bytes.length);
  writeU32(plaintext, 0, metaBytes.length);
  plaintext.set(metaBytes, 4);
  plaintext.set(bytes, 4 + metaBytes.length);

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC_BYTES, 0);
  header[4] = 1;
  header[5] = 0;
  writeU32(header, 6, iterations);
  header.set(salt, 10);
  header.set(iv, 26);

  const subtle = getSubtle();
  const key = await deriveKey(secret, salt, iterations);
  let cipher;
  try {
    cipher = new Uint8Array(
      await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header, tagLength: 128 }, key, plaintext),
    );
  } finally {
    zeroBytes(plaintext);
  }
  return concatBytes(header, cipher);
}

/** Déchiffre un coffre Boussole. Lève une erreur claire si le mot de passe est faux. */
export async function decryptFile(input, { password } = {}) {
  const bytes = toBytes(input);
  if (!isSecureContainer(bytes)) {
    throw secureError('Ce fichier n’est pas un coffre Boussole (.boussole).', 'format');
  }
  if (bytes.length < HEADER_LENGTH + 16) {
    throw secureError('Ce coffre Boussole est incomplet ou endommagé.', 'format');
  }
  const secret = normalizePassword(password);
  const version = bytes[4];
  if (version !== 1) throw secureError('Version de coffre Boussole non prise en charge.', 'format');
  const iterations = readU32(bytes, 6);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw secureError('Ce coffre Boussole est endommagé (paramètres invalides).', 'format');
  }
  const salt = bytes.slice(10, 26);
  const iv = bytes.slice(26, 38);
  const header = bytes.subarray(0, HEADER_LENGTH);
  const ciphertext = bytes.subarray(HEADER_LENGTH);
  const subtle = getSubtle();
  const key = await deriveKey(secret, salt, iterations);
  let plaintext;
  try {
    plaintext = new Uint8Array(
      await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header, tagLength: 128 }, key, ciphertext),
    );
  } catch {
    throw secureError('Mot de passe incorrect ou fichier altéré. Vérifiez le mot de passe et réessayez.', 'password');
  }
  try {
    if (plaintext.length < 4) throw new Error('too short');
    const metaLength = readU32(plaintext, 0);
    if (metaLength === 0 || metaLength > MAX_META_LENGTH || 4 + metaLength > plaintext.length) {
      throw new Error('bad metadata');
    }
    let meta;
    try {
      meta = JSON.parse(decoder.decode(plaintext.subarray(4, 4 + metaLength)));
    } catch {
      throw new Error('bad metadata');
    }
    if (!meta || typeof meta !== 'object') throw new Error('bad metadata');
    const data = plaintext.slice(4 + metaLength);
    if (Number.isFinite(meta.size) && meta.size !== data.byteLength) throw new Error('bad size');
    if (!meta.name || typeof meta.name !== 'string') meta.name = 'fichier-restaure';
    return {
      bytes: data,
      name: cleanFilename(meta.name),
      type: typeof meta.type === 'string' && meta.type ? meta.type.slice(0, 160) : 'application/octet-stream',
      size: data.byteLength,
      iterations,
      createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : null,
    };
  } catch (error) {
    if (error?.code) throw error;
    throw secureError('Ce coffre Boussole est endommagé ou ne contient pas les données attendues.', 'format');
  } finally {
    zeroBytes(plaintext);
  }
}

/* ============================== PDF protégé ============================== */

const loadPdfLib = () => import('@cantoo/pdf-lib');

function mapPdfError(error, fallback = 'Le traitement du PDF a échoué.') {
  if (error?.code) return error;
  const message = String(error?.message || '');
  if (/encrypted/i.test(message)) {
    return secureError('Ce PDF est déjà protégé par mot de passe. Utilisez Unlock My File pour le déverrouiller d’abord.', 'encrypted');
  }
  if (/password/i.test(message)) {
    return secureError('Mot de passe incorrect. Vérifiez la casse et les accents.', 'password');
  }
  if (/invalid|parse|trailer|header|unable|unexpected/i.test(message)) {
    return secureError('Ce PDF est illisible ou endommagé.', 'format');
  }
  if (error?.code) return error;
  return secureError(fallback, 'pdf');
}

/**
 * Ajoute une vraie protection par mot de passe à un PDF (AES-256, révision 6).
 * Le mot de passe utilisateur est demandé à l’ouverture du document.
 */
export async function protectPdf(input, {
  userPassword,
  ownerPassword = '',
  allowPrinting = true,
  allowCopying = true,
  allowModifying = false,
} = {}) {
  const bytes = toBytes(input);
  if (!isPdfBytes(bytes)) throw secureError('Ce fichier n’est pas un PDF valide.', 'format');
  const secret = normalizePassword(userPassword);
  if (ownerPassword && typeof ownerPassword !== 'string') throw secureError('Mot de passe propriétaire invalide.', 'password');
  const { PDFDocument } = await loadPdfLib();
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    throw mapPdfError(error, 'Ce PDF n’a pas pu être ouvert.');
  }
  doc.encrypt({
    userPassword: secret,
    ownerPassword: ownerPassword || secret,
    algorithm: 'AES-256',
    permissions: {
      printing: allowPrinting ? 'highResolution' : false,
      copying: Boolean(allowCopying),
      modifying: Boolean(allowModifying),
      annotating: Boolean(allowModifying),
      fillingForms: Boolean(allowModifying),
      documentAssembly: Boolean(allowModifying),
      contentAccessibility: Boolean(allowCopying),
    },
  });
  const pages = doc.getPageCount();
  const out = await doc.save({ updateFieldAppearances: false });
  return { bytes: new Uint8Array(out), pages };
}

/** Après déchiffrement, retire les restes de l’ancien chiffrement (flux XRef, objet /Encrypt). */
function stripDecryptionLeftovers(doc, PDFName, PDFInvalidObject) {
  const context = doc.context;
  const encryptRef = context.trailerInfo?.Encrypt;
  if (encryptRef) delete context.trailerInfo.Encrypt;
  for (const [ref, object] of [...context.indirectObjects]) {
    if (PDFInvalidObject && object instanceof PDFInvalidObject) {
      context.delete(ref);
      continue;
    }
    try {
      if (object?.dict && typeof object.dict.lookup === 'function' && object.dict.lookup(PDFName.of('Type')) === PDFName.of('XRef')) {
        context.delete(ref);
      }
    } catch {
      /* objet sans dictionnaire : ignoré */
    }
  }
  if (encryptRef && context.indirectObjects.has(encryptRef)) context.delete(encryptRef);
}

/** Retire la protection par mot de passe d’un PDF lorsque le mot de passe est correct. */
export async function unlockPdf(input, { password } = {}) {
  const bytes = toBytes(input);
  if (!isPdfBytes(bytes)) throw secureError('Ce fichier n’est pas un PDF valide.', 'format');
  const secret = normalizePassword(password);
  const { PDFDocument, PDFName, PDFInvalidObject } = await loadPdfLib();
  let protectedPdf = false;
  try {
    await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (/encrypted/i.test(String(error?.message || ''))) protectedPdf = true;
    else throw mapPdfError(error, 'Ce PDF est illisible ou endommagé.');
  }
  if (!protectedPdf) throw secureError('Ce PDF n’est pas protégé par mot de passe : il n’y a rien à déverrouiller.', 'not-encrypted');
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { password: secret, updateMetadata: false });
  } catch (error) {
    throw mapPdfError(error, 'Le déverrouillage du PDF a échoué.');
  }
  const pages = doc.getPageCount();
  stripDecryptionLeftovers(doc, PDFName, PDFInvalidObject);
  const out = await doc.save({ updateFieldAppearances: false });
  return { bytes: new Uint8Array(out), pages };
}

/** Supprime les propriétés et le flux XMP d’un PDF non protégé. */
export async function stripPdfMetadata(input) {
  const bytes = toBytes(input);
  if (!isPdfBytes(bytes)) throw secureError('Ce fichier n’est pas un PDF valide.', 'format');
  const { PDFDocument, PDFName } = await loadPdfLib();
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (/encrypted/i.test(String(error?.message || ''))) {
      throw secureError('Ce PDF est protégé par mot de passe. Déverrouillez-le d’abord avec Unlock My File.', 'encrypted');
    }
    throw mapPdfError(error, 'Ce PDF est illisible ou endommagé.');
  }
  const removed = [];
  const labels = {
    Title: 'Titre',
    Author: 'Auteur',
    Subject: 'Sujet',
    Keywords: 'Mots-clés',
    Creator: 'Créateur',
    Producer: 'Producteur',
    CreationDate: 'Date de création',
    ModDate: 'Date de modification',
    Trapped: 'Champ Trapped',
  };
  const infoReference = doc.context.trailerInfo?.Info;
  const info = infoReference ? doc.context.lookup(infoReference) : null;
  if (info && typeof info.keys === 'function') {
    for (const key of [...info.keys()]) {
      const name = key.toString().replace(/^\//, '');
      removed.push(labels[name] || name);
      info.delete(key);
    }
  }
  if (doc.catalog?.has?.(PDFName.of('Metadata'))) {
    doc.catalog.delete(PDFName.of('Metadata'));
    removed.push('Métadonnées XMP');
  }
  const out = await doc.save({ updateFieldAppearances: false });
  return { bytes: new Uint8Array(out), removed: [...new Set(removed)] };
}

/* ============================ Archives ZIP ================================ */

const loadZipJs = () => import('@zip.js/zip.js');

function mapZipError(error, fallback = 'Le traitement de l’archive ZIP a échoué.') {
  if (error?.code) return error;
  const message = String(error?.message || '');
  if (/invalid password|password|encrypted entry/i.test(message)) {
    return secureError('Mot de passe incorrect. Vérifiez le mot de passe de l’archive.', 'password');
  }
  if (/zip|corrupt|invalid|unexpected|signature|central directory/i.test(message)) {
    return secureError('Cette archive ZIP est illisible ou endommagée.', 'format');
  }
  if (error?.code) return error;
  return secureError(fallback, 'zip');
}

/** Crée une archive ZIP chiffrée AES-256 (format WinZip AES). */
export async function createEncryptedZip(entries, password) {
  const list = (entries || []).filter((entry) => entry && entry.bytes instanceof Uint8Array);
  if (!list.length) throw secureError('Ajoutez au moins un fichier à l’archive.', 'empty');
  const secret = normalizePassword(password);
  const total = list.reduce((sum, entry) => sum + entry.bytes.byteLength, 0);
  if (total > MAX_ARCHIVE_BYTES) throw secureError('Le total des fichiers dépasse la limite de 300 Mo.', 'too-large');
  const { ZipWriter, BlobWriter, Uint8ArrayReader } = await loadZipJs();
  let writer;
  try {
    writer = new ZipWriter(new BlobWriter('application/zip'), {
      password: secret,
      encryptionStrength: 3, // AES-256
      useWebWorkers: false,
      level: 6,
    });
    const used = new Map();
    for (const entry of list) {
      const base = cleanArchivePath(entry.name);
      let name = base;
      let index = 2;
      while (used.has(name.toLowerCase())) {
        const dot = base.lastIndexOf('.');
        name = dot > 0 ? `${base.slice(0, dot)}-${index}${base.slice(dot)}` : `${base}-${index}`;
        index += 1;
      }
      used.set(name.toLowerCase(), true);
      await writer.add(name, new Uint8ArrayReader(entry.bytes), { level: 6 });
    }
    const blob = await writer.close();
    return new Uint8Array(await blob.arrayBuffer());
  } catch (error) {
    if (writer) await writer.close().catch(() => {});
    throw mapZipError(error, 'La création de l’archive protégée a échoué.');
  }
}

/** Liste le contenu d’une archive ZIP sans la déchiffrer. */
export async function inspectZip(input) {
  const bytes = toBytes(input);
  if (!isZipBytes(bytes)) throw secureError('Ce fichier n’est pas une archive ZIP.', 'format');
  const { ZipReader, BlobReader } = await loadZipJs();
  let reader;
  try {
    reader = new ZipReader(new BlobReader(new Blob([bytes])));
    const entries = await reader.getEntries();
    return {
      encrypted: entries.some((entry) => entry.encrypted),
      entries: entries.map((entry) => ({
        name: entry.filename,
        directory: Boolean(entry.directory),
        encrypted: Boolean(entry.encrypted),
        size: Number(entry.uncompressedSize) || 0,
        compressed: Number(entry.compressedSize) || 0,
      })),
    };
  } catch (error) {
    throw mapZipError(error, 'Cette archive ZIP est illisible ou endommagée.');
  } finally {
    if (reader) await reader.close().catch(() => {});
  }
}

/** Lit toutes les entrées d’une archive ZIP non protégée (pour la re-chiffrer). */
export async function readZipEntries(input) {
  const bytes = toBytes(input);
  if (!isZipBytes(bytes)) throw secureError('Ce fichier n’est pas une archive ZIP.', 'format');
  const { ZipReader, BlobReader, Uint8ArrayWriter } = await loadZipJs();
  let reader;
  try {
    reader = new ZipReader(new BlobReader(new Blob([bytes])));
    const entries = await reader.getEntries();
    if (entries.some((entry) => entry.encrypted)) {
      throw secureError('Cette archive ZIP est déjà protégée par mot de passe. Utilisez Unlock My File pour la déverrouiller.', 'encrypted');
    }
    const files = entries.filter((entry) => !entry.directory);
    if (!files.length) throw secureError('Cette archive ZIP est vide.', 'empty');
    if (files.length > MAX_ARCHIVE_ENTRIES) throw secureError('Cette archive contient trop de fichiers (500 maximum).', 'too-large');
    const declared = files.reduce((sum, entry) => sum + (Number(entry.uncompressedSize) || 0), 0);
    if (declared > MAX_ARCHIVE_BYTES) throw secureError('Le contenu décompressé dépasse la limite de 300 Mo.', 'too-large');
    const output = [];
    let total = 0;
    for (const entry of files) {
      let data;
      try {
        data = await entry.getData(new Uint8ArrayWriter());
      } catch (error) {
        throw mapZipError(error, 'Lecture de l’archive impossible.');
      }
      total += data.byteLength;
      if (total > MAX_ARCHIVE_BYTES) throw secureError('Le contenu décompressé dépasse la limite de 300 Mo.', 'too-large');
      output.push({ name: cleanArchivePath(entry.filename), bytes: data });
    }
    return output;
  } catch (error) {
    throw mapZipError(error, 'Lecture de l’archive ZIP impossible.');
  } finally {
    if (reader) await reader.close().catch(() => {});
  }
}

/** Ouvre une archive ZIP protégée et produit une nouvelle archive ZIP sans mot de passe. */
export async function decryptZip(input, password, { onProgress = null } = {}) {
  const bytes = toBytes(input);
  if (!isZipBytes(bytes)) throw secureError('Ce fichier n’est pas une archive ZIP.', 'format');
  const secret = normalizePassword(password);
  const { ZipReader, ZipWriter, BlobReader, BlobWriter, Uint8ArrayReader, Uint8ArrayWriter } = await loadZipJs();
  let reader;
  try {
    reader = new ZipReader(new BlobReader(new Blob([bytes])), { password: secret });
    const entries = await reader.getEntries();
    if (!entries.some((entry) => entry.encrypted)) {
      throw secureError('Cette archive ZIP n’est pas protégée par mot de passe : il n’y a rien à déverrouiller.', 'not-encrypted');
    }
    const files = entries.filter((entry) => !entry.directory);
    if (!files.length) throw secureError('Cette archive ZIP ne contient aucun fichier.', 'empty');
    if (files.length > MAX_ARCHIVE_ENTRIES) throw secureError('Cette archive contient trop de fichiers (500 maximum).', 'too-large');
    const declared = files.reduce((sum, entry) => sum + (Number(entry.uncompressedSize) || 0), 0);
    if (declared > MAX_ARCHIVE_BYTES) throw secureError('Le contenu décompressé dépasse la limite de 300 Mo.', 'too-large');

    const output = [];
    let total = 0;
    let done = 0;
    for (const entry of files) {
      let data;
      try {
        data = await entry.getData(new Uint8ArrayWriter());
      } catch (error) {
        throw mapZipError(error, 'Lecture de l’archive impossible.');
      }
      total += data.byteLength;
      if (total > MAX_ARCHIVE_BYTES) throw secureError('Le contenu décompressé dépasse la limite de 300 Mo.', 'too-large');
      const name = cleanArchivePath(entry.filename);
      output.push({ name, data });
      done += 1;
      if (onProgress) onProgress({ done, total: files.length });
    }

    const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false, level: 6 });
    for (const file of output) {
      await writer.add(file.name, new Uint8ArrayReader(file.data), { level: 6 });
    }
    const blob = await writer.close();
    for (const file of output) zeroBytes(file.data);
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      files: output.map((file) => ({ name: file.name })),
    };
  } catch (error) {
    throw mapZipError(error);
  } finally {
    if (reader) await reader.close().catch(() => {});
  }
}

/* ====================== Nettoyage des métadonnées ======================== */

function addRemoved(list, label) {
  if (label && !list.includes(label)) list.push(label);
}

/** Lit l’orientation EXIF d’un JPEG (1 à 8) sans modifier l’image. */
export function jpegOrientation(input) {
  const bytes = toBytes(input);
  try {
    let pos = 2;
    while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
      const marker = bytes[pos + 1];
      const length = readU16(bytes, pos + 2);
      if (length < 2 || pos + 2 + length > bytes.length) break;
      if (marker === 0xe1) {
        const payload = pos + 4;
        if (ascii(bytes, payload, 6) !== 'Exif\u0000\u0000') {
          pos += 2 + length;
          continue;
        }
        const tiff = payload + 6;
        const order = ascii(bytes, tiff, 2);
        const little = order === 'II';
        if (!little && order !== 'MM') return 1;
        const u16 = (offset) => (little ? bytes[offset] | (bytes[offset + 1] << 8) : (bytes[offset] << 8) | bytes[offset + 1]);
        const u32 = (offset) =>
          little
            ? (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
            : ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
        if (u16(tiff + 2) !== 42) return 1;
        const ifd = tiff + u32(tiff + 4);
        if (ifd + 2 > bytes.length) return 1;
        const count = u16(ifd);
        for (let i = 0; i < count; i += 1) {
          const entry = ifd + 2 + i * 12;
          if (entry + 12 > bytes.length) break;
          if (u16(entry) === 0x0112) {
            const value = u16(entry + 8);
            return value >= 1 && value <= 8 ? value : 1;
          }
        }
        return 1;
      }
      if (marker === 0xda) break;
      pos += 2 + length;
    }
  } catch {
    /* image illisible : pas d’orientation détectée */
  }
  return 1;
}

/** Retire les segments EXIF, XMP, IPTC et commentaires d’un JPEG, sans perte. */
export function stripJpegMetadata(input) {
  const bytes = toBytes(input);
  if (!startsWithBytes(bytes, [0xff, 0xd8])) throw secureError('Image JPEG invalide.', 'format');
  const removed = [];
  const parts = [bytes.subarray(0, 2)];
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      parts.push(bytes.subarray(pos));
      break;
    }
    const markerStart = pos;
    while (pos < bytes.length && bytes[pos] === 0xff) pos += 1;
    if (pos >= bytes.length) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    const marker = bytes[pos];
    pos += 1;
    if (marker === 0xd9) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(bytes.subarray(markerStart, pos));
      continue;
    }
    if (pos + 2 > bytes.length) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    const length = readU16(bytes, pos);
    if (length < 2 || pos + length > bytes.length) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    const segmentEnd = pos + length;
    if (marker === 0xda) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    const payloadStart = pos + 2;
    let keep = true;
    let label = '';
    if (marker === 0xfe) {
      keep = false;
      label = 'Commentaire JPEG';
    } else if (marker === 0xe1) {
      const signature = ascii(bytes, payloadStart, Math.min(40, segmentEnd - payloadStart));
      if (signature.startsWith('Exif')) label = 'EXIF';
      else if (signature.includes('xap/1.0')) label = 'XMP';
      else label = 'Métadonnées APP1';
      keep = false;
    } else if (marker === 0xe2) {
      const signature = ascii(bytes, payloadStart, Math.min(16, segmentEnd - payloadStart));
      if (signature.startsWith('ICC_PROFILE')) {
        keep = true;
      } else {
        keep = false;
        label = signature.startsWith('MPF') ? 'Image multiple (MPF)' : 'Métadonnées APP2';
      }
    } else if (marker >= 0xe3 && marker <= 0xef) {
      if (marker === 0xee) {
        keep = true; // APP14 Adobe : transformation de couleur utile à l’affichage
      } else {
        keep = false;
        label = marker === 0xed ? 'Métadonnées IPTC (APP13)' : `Métadonnées APP${marker - 0xe0}`;
      }
    }
    if (keep) parts.push(bytes.subarray(markerStart, segmentEnd));
    else addRemoved(removed, label);
    pos = segmentEnd;
  }
  return { bytes: concatBytes(...parts), removed };
}

/** Retire les blocs texte, EXIF, date et C2PA d’un PNG, sans toucher aux pixels. */
export function stripPngMetadata(input) {
  const bytes = toBytes(input);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!startsWithBytes(bytes, signature)) throw secureError('Image PNG invalide.', 'format');
  const strip = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'caBX']);
  const labels = {
    tEXt: 'Texte (tEXt)',
    zTXt: 'Texte compressé (zTXt)',
    iTXt: 'Texte international (iTXt)',
    eXIf: 'EXIF (eXIf)',
    tIME: 'Date de modification (tIME)',
    caBX: 'Manifeste C2PA (caBX)',
  };
  const removed = [];
  const parts = [bytes.subarray(0, 8)];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = readU32(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    const end = pos + 12 + length;
    if (end > bytes.length) throw secureError('Image PNG endommagée.', 'format');
    if (strip.has(type)) addRemoved(removed, labels[type] || type);
    else parts.push(bytes.subarray(pos, end));
    pos = end;
    if (type === 'IEND') break;
  }
  return { bytes: concatBytes(...parts), removed };
}

/** Retire les blocs EXIF et XMP d’un WebP, sans toucher aux pixels. */
export function stripWebpMetadata(input) {
  const bytes = toBytes(input);
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') throw secureError('Image WebP invalide.', 'format');
  const strip = new Set(['EXIF', 'XMP ']);
  const removed = [];
  const parts = [];
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const fourcc = ascii(bytes, pos, 4);
    const size = readU32LE(bytes, pos + 4);
    const end = pos + 8 + size + (size % 2);
    if (pos + 8 + size > bytes.length) throw secureError('Image WebP endommagée.', 'format');
    let chunk = bytes.subarray(pos, Math.min(end, bytes.length));
    if (strip.has(fourcc)) {
      addRemoved(removed, fourcc === 'EXIF' ? 'EXIF' : 'XMP');
    } else {
      if (fourcc === 'VP8X' && size >= 10 && chunk.length >= 18) {
        const copy = chunk.slice();
        copy[8] &= ~(0x08 | 0x04); // retire les drapeaux EXIF et XMP
        chunk = copy;
      }
      parts.push(chunk);
    }
    pos = end;
  }
  const body = concatBytes(...parts);
  const out = new Uint8Array(12 + body.length);
  out.set(encoder.encode('RIFF'), 0);
  writeU32LE(out, 4, 4 + body.length);
  out.set(encoder.encode('WEBP'), 8);
  out.set(body, 12);
  return { bytes: out, removed };
}

/** Retire les commentaires et le bloc XMP d’un GIF, sans toucher aux images. */
export function stripGifMetadata(input) {
  const bytes = toBytes(input);
  const signature = ascii(bytes, 0, 6);
  if (!/^GIF8[79]a$/.test(signature)) throw secureError('Image GIF invalide.', 'format');
  if (bytes.length < 13) throw secureError('Image GIF endommagée.', 'format');
  const removed = [];
  const parts = [bytes.subarray(0, 13)];
  let pos = 13;
  const packed = bytes[10];
  if (packed & 0x80) {
    const tableSize = 3 * (1 << ((packed & 0x07) + 1));
    parts.push(bytes.subarray(pos, Math.min(pos + tableSize, bytes.length)));
    pos += tableSize;
  }
  const skipSubBlocks = (start) => {
    let p = start;
    while (p < bytes.length) {
      const size = bytes[p];
      p += 1;
      if (size === 0) return p;
      p += size;
    }
    return p;
  };
  while (pos < bytes.length) {
    const block = bytes[pos];
    if (block === 0x3b) {
      parts.push(bytes.subarray(pos));
      break;
    }
    if (block === 0x21) {
      if (pos + 2 > bytes.length) {
        parts.push(bytes.subarray(pos));
        break;
      }
      const label = bytes[pos + 1];
      const start = pos;
      if (label === 0xff) {
        const firstSize = bytes[pos + 2] ?? 0;
        const identifier = firstSize >= 11 ? ascii(bytes, pos + 3, 11) : '';
        const end = Math.min(skipSubBlocks(pos + 2), bytes.length);
        if (identifier.startsWith('XMP DataXMP')) addRemoved(removed, 'XMP');
        else parts.push(bytes.subarray(start, end));
        pos = end;
        continue;
      }
      const end = Math.min(skipSubBlocks(pos + 2), bytes.length);
      if (label === 0xfe) addRemoved(removed, 'Commentaire GIF');
      else parts.push(bytes.subarray(start, end));
      pos = end;
      continue;
    }
    if (block === 0x2c) {
      const start = pos;
      if (pos + 10 > bytes.length) {
        parts.push(bytes.subarray(pos));
        break;
      }
      const imagePacked = bytes[pos + 9];
      let p = pos + 10;
      if (imagePacked & 0x80) p += 3 * (1 << ((imagePacked & 0x07) + 1));
      p += 1; // taille minimale du code LZW
      const end = Math.min(skipSubBlocks(p), bytes.length);
      parts.push(bytes.subarray(start, end));
      pos = end;
      continue;
    }
    parts.push(bytes.subarray(pos));
    break;
  }
  return { bytes: concatBytes(...parts), removed };
}

function decodeXmlBytes(bytes) {
  let encoding = 'utf-8';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  else {
    const head = latin1.decode(bytes.subarray(0, Math.min(bytes.length, 200)));
    const declared = /<\?xml[^>]*\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/i.exec(head);
    if (declared) {
      try {
        encoding = new TextDecoder(declared[1]).encoding;
      } catch {
        encoding = 'utf-8';
      }
    }
  }
  let textDecoder;
  try {
    textDecoder = new TextDecoder(encoding);
  } catch {
    encoding = 'utf-8';
    textDecoder = new TextDecoder('utf-8');
  }
  return { text: textDecoder.decode(bytes), encoding };
}

/** Retire l’élément <metadata> et les commentaires XML d’un SVG, en respectant l’encodage déclaré. */
export function stripSvgMetadata(input) {
  const bytes = toBytes(input);
  const decoded = decodeXmlBytes(bytes);
  let text = decoded.text;
  const removed = [];
  text = text.replace(/<metadata\b[^>]*>[\s\S]*?<\/metadata>\s*/gi, () => {
    addRemoved(removed, 'Élément <metadata>');
    return '';
  });
  text = text.replace(/<metadata\b[^>]*\/>\s*/gi, () => {
    addRemoved(removed, 'Élément <metadata>');
    return '';
  });
  text = text.replace(/<!--[\s\S]*?-->\s*/g, () => {
    addRemoved(removed, 'Commentaires XML');
    return '';
  });
  if (decoded.encoding !== 'utf-8') {
    // Le contenu est réécrit en UTF-8 : la déclaration doit l’indiquer explicitement.
    text = text.replace(/^(\s*<\?xml\b[^>]*?)\sencoding\s*=\s*(["'])[^"']*\2/i, '$1 encoding="UTF-8"');
  }
  return { bytes: encoder.encode(text), removed };
}

/* --------------------------- Documents Office --------------------------- */

const CORE_FIELDS = [
  ['dc:creator', 'Auteur (dc:creator)'],
  ['cp:lastModifiedBy', 'Dernier modifié par'],
  ['cp:revision', 'Révision'],
  ['dcterms:created', 'Date de création'],
  ['dcterms:modified', 'Date de modification'],
  ['cp:lastPrinted', 'Dernière impression'],
  ['dc:title', 'Titre'],
  ['dc:subject', 'Sujet'],
  ['dc:description', 'Description'],
  ['cp:keywords', 'Mots-clés'],
  ['cp:category', 'Catégorie'],
  ['cp:contentStatus', 'Statut'],
  ['cp:version', 'Version'],
  ['dc:language', 'Langue'],
  ['dc:identifier', 'Identifiant'],
];

function removeXmlElements(xml, tags, labels) {
  let out = String(xml ?? '');
  const removed = [];
  for (const [tag, fallbackLabel] of tags) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`<${escaped}\\b[^>]*>[\\s\\S]*?<\\/${escaped}>|<${escaped}\\b[^>]*\\/>`, 'gi');
    if (pattern.test(out)) {
      out = out.replace(pattern, '');
      addRemoved(removed, labels?.[tag] || fallbackLabel || tag);
    }
  }
  return { xml: out, removed };
}

/** Nettoie docProps/core.xml (auteur, dates, titre, mots-clés…). */
export function sanitizeCoreXml(xml) {
  return removeXmlElements(xml, CORE_FIELDS.map(([tag, label]) => [tag, label]));
}

/** Nettoie docProps/app.xml (société, responsable, base d’hyperliens). */
export function sanitizeAppXml(xml) {
  return removeXmlElements(xml, [
    ['Company', 'Société (Company)'],
    ['Manager', 'Responsable (Manager)'],
    ['HyperlinkBase', 'Base d’hyperliens'],
  ]);
}

const ODF_FIELDS = [
  ['meta:generator', 'Générateur'],
  ['meta:initial-creator', 'Auteur initial'],
  ['dc:creator', 'Auteur'],
  ['meta:creation-date', 'Date de création'],
  ['dc:date', 'Date de modification'],
  ['meta:editing-cycles', 'Cycles d’édition'],
  ['meta:editing-duration', 'Durée d’édition'],
  ['meta:print-date', 'Date d’impression'],
  ['meta:printed-by', 'Imprimé par'],
  ['meta:template', 'Modèle'],
  ['meta:user-defined', 'Propriété personnalisée'],
  ['meta:document-statistic', 'Statistiques du document'],
  ['dc:title', 'Titre'],
  ['dc:subject', 'Sujet'],
  ['dc:description', 'Description'],
  ['meta:keyword', 'Mots-clés'],
];

/** Nettoie meta.xml d’un document OpenDocument. */
export function sanitizeOdfMetaXml(xml) {
  return removeXmlElements(xml, ODF_FIELDS);
}

function pruneRelationship(xml, targetPattern) {
  const pattern = new RegExp(`<Relationship\\b[^>]*Target="\\/?${targetPattern}"[^>]*\\/>\\s*`, 'gi');
  return xml.replace(pattern, '');
}

function stripOdfThumbnails(entries) {
  let changed = false;
  for (const key of Object.keys(entries)) {
    if (/^Thumbnails\//i.test(key)) {
      delete entries[key];
      changed = true;
    }
  }
  if (changed && entries['META-INF/manifest.xml']) {
    const manifest = strFromU8(entries['META-INF/manifest.xml']).replace(
      /<manifest:file-entry\b[^>]*manifest:full-path="Thumbnails\/[^"]*"[^>]*\/>\s*/gi,
      '',
    );
    entries['META-INF/manifest.xml'] = strToU8(manifest);
  }
  return changed;
}

/**
 * Nettoie les métadonnées d’un document Office (.docx, .xlsx, .pptx) ou
 * OpenDocument (.odt, .ods, .odp). Les archives ZIP génériques sont refusées.
 */
export async function stripDocumentMetadata(input, forcedKind = '') {
  const bytes = toBytes(input);
  let entries;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw secureError('Ce document est illisible, protégé par mot de passe ou endommagé.', 'format');
  }
  const keys = Object.keys(entries);
  const isOffice = keys.includes('[Content_Types].xml') && (keys.includes('word/document.xml') || keys.includes('xl/workbook.xml') || keys.includes('ppt/presentation.xml') || keys.includes('docProps/core.xml'));
  const isOdf = keys.includes('mimetype') && keys.includes('meta.xml');
  const kind = forcedKind || (isOffice ? 'office' : isOdf ? 'odf' : '');
  if (kind === 'office' && !isOffice) throw secureError('Ce document Office est incomplet ou endommagé.', 'format');
  if (kind === 'odf' && !isOdf) throw secureError('Ce document OpenDocument est incomplet ou endommagé.', 'format');
  if (!isOffice && !isOdf) {
    throw secureError(
      'Cette archive ZIP n’est pas un document Word, Excel, PowerPoint ou OpenDocument. Le nettoyage des métadonnées ne s’applique pas aux archives ZIP générales.',
      'unsupported',
    );
  }

  const removed = [];
  const warnings = [];
  if (isOffice) {
    const coreKey = keys.find((key) => /^docProps\/core\.xml$/i.test(key));
    if (coreKey) {
      const cleaned = sanitizeCoreXml(strFromU8(entries[coreKey]));
      if (cleaned.removed.length) {
        entries[coreKey] = strToU8(cleaned.xml);
        cleaned.removed.forEach((label) => addRemoved(removed, label));
      }
    }
    const appKey = keys.find((key) => /^docProps\/app\.xml$/i.test(key));
    if (appKey) {
      const cleaned = sanitizeAppXml(strFromU8(entries[appKey]));
      if (cleaned.removed.length) {
        entries[appKey] = strToU8(cleaned.xml);
        cleaned.removed.forEach((label) => addRemoved(removed, label));
      }
    }
    const relsPresent = Boolean(entries['_rels/.rels']);
    let rels = relsPresent ? strFromU8(entries['_rels/.rels']) : '';
    const relsBefore = rels;
    if (entries['docProps/custom.xml']) {
      delete entries['docProps/custom.xml'];
      addRemoved(removed, 'Propriétés personnalisées (custom.xml)');
      if (relsPresent) rels = pruneRelationship(rels, 'docProps\\/custom\\.xml');
    }
    for (const key of Object.keys(entries)) {
      if (/^docProps\/thumbnail\./i.test(key)) {
        delete entries[key];
        addRemoved(removed, 'Miniature intégrée (thumbnail)');
        if (relsPresent) rels = pruneRelationship(rels, 'docProps\\/thumbnail\\.[^"]+');
      }
    }
    if (relsPresent && rels !== relsBefore) entries['_rels/.rels'] = strToU8(rels);
  }
  if (isOdf) {
    if (entries['meta.xml']) {
      const cleaned = sanitizeOdfMetaXml(strFromU8(entries['meta.xml']));
      if (cleaned.removed.length) {
        entries['meta.xml'] = strToU8(cleaned.xml);
        cleaned.removed.forEach((label) => addRemoved(removed, label));
      }
    }
    if (stripOdfThumbnails(entries)) addRemoved(removed, 'Miniatures intégrées (Thumbnails)');
  }
  if (removed.length === 0) {
    warnings.push('Aucune métadonnée personnelle courante n’a été trouvée, mais le document a été ré-enregistré.');
  }

  let ordered = entries;
  if (isOdf) {
    // Le type MIME doit rester la première entrée, non compressée.
    ordered = {};
    ordered.mimetype = [entries.mimetype, { level: 0 }];
    for (const key of Object.keys(entries)) {
      if (key !== 'mimetype') ordered[key] = entries[key];
    }
  }
  let out;
  try {
    out = zipSync(ordered, { level: isOdf ? undefined : 6 });
  } catch {
    throw secureError('Le document nettoyé n’a pas pu être reconstruit.', 'format');
  }
  return {
    bytes: out,
    removed,
    warnings,
    kind: isOffice ? 'office' : 'odf',
    label: isOffice ? 'Document Office' : 'Document OpenDocument',
  };
}

/**
 * Supprime les métadonnées personnelles d’une image, d’un PDF ou d’un document.
 * Retourne { bytes, removed, warnings, kind, label }.
 */
export async function removeMetadata(input, name = '') {
  const bytes = toBytes(input);
  const kind = detectFileKind(bytes, name);
  if (kind === 'jpeg') {
    const orientation = jpegOrientation(bytes);
    const result = stripJpegMetadata(bytes);
    const warnings = [];
    if (result.removed.length === 0) warnings.push('Aucune métadonnée visible n’a été trouvée ; une copie propre a été créée.');
    if (orientation > 1) {
      warnings.push(`Cette photo utilise l’orientation EXIF ${orientation}. Après suppression, elle peut s’afficher tournée dans certains lecteurs.`);
    }
    return { ...result, warnings, kind, label: 'Image JPEG' };
  }
  if (kind === 'png') {
    const result = stripPngMetadata(bytes);
    return { ...result, warnings: result.removed.length ? [] : ['Aucune métadonnée visible n’a été trouvée ; une copie propre a été créée.'], kind, label: 'Image PNG' };
  }
  if (kind === 'webp') {
    const result = stripWebpMetadata(bytes);
    return { ...result, warnings: result.removed.length ? [] : ['Aucune métadonnée visible n’a été trouvée ; une copie propre a été créée.'], kind, label: 'Image WebP' };
  }
  if (kind === 'gif') {
    const result = stripGifMetadata(bytes);
    return { ...result, warnings: result.removed.length ? [] : ['Aucune métadonnée visible n’a été trouvée ; une copie propre a été créée.'], kind, label: 'Image GIF' };
  }
  if (kind === 'svg') {
    const result = stripSvgMetadata(bytes);
    return { ...result, warnings: result.removed.length ? [] : ['Aucune métadonnée visible n’a été trouvée ; une copie propre a été créée.'], kind, label: 'Image SVG' };
  }
  if (kind === 'pdf') {
    const result = await stripPdfMetadata(bytes);
    return { ...result, warnings: result.removed.length ? [] : ['Aucune propriété visible n’a été trouvée ; le PDF a été ré-enregistré.'], kind, label: 'Document PDF' };
  }
  if (kind === 'zip' || kind === 'office' || kind === 'odf') {
    return stripDocumentMetadata(bytes, kind === 'zip' ? '' : kind);
  }
  if (kind === 'ole') {
    throw secureError(
      'Ce document Office utilise l’ancien format OLE (.doc, .xls, .ppt) ou un chiffrement propriétaire. Le nettoyage n’est pas pris en charge pour ce format.',
      'unsupported',
    );
  }
  throw secureError(
    'Format non pris en charge. Formats acceptés : JPG, PNG, WebP, GIF, SVG, PDF, DOCX, XLSX, PPTX, ODT, ODS et ODP.',
    'unsupported',
  );
}
