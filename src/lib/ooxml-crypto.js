/* --------------------------------------------------------------------------
   Boussole — chiffrement natif des documents Office Open XML (.docx, .xlsx).

   Implémente le chiffrement Agile ECMA-376 / MS-OFFCRYPTO :
   - conteneur OLE Compound File avec les flux EncryptionInfo et EncryptedPackage ;
   - AES-256-CBC par segments de 4 096 octets ;
   - dérivation de clé SHA-512 avec 100 000 itérations (côté chiffrement) ;
   - contrôle d’intégrité HMAC-SHA-512 ;
   - lecture des variantes Agile AES-128/192/256 et SHA-1/256/384/512.

   Tout reste dans le navigateur. Les mots de passe ne sont ni stockés ni envoyés.
   Les formats Office anciens (Standard/Extensible, .doc/.xls) ne sont pas pris
   en charge : un message explicite est renvoyé.
-------------------------------------------------------------------------- */

import CFB from 'cfb';
import { unzipSync } from 'fflate';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const BLOCK_SIZE = 16;
const SEGMENT_SIZE = 4096;
const SALT_SIZE = 16;
const KEY_BITS = 256;
const HASH_SIZE = 64;
const SPIN_COUNT = 100000;
const MIN_SPIN_COUNT = 0;
const MAX_SPIN_COUNT = 10000000;
const MAX_META_BYTES = 1024 * 1024;
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
const MAX_PASSWORD_CODE_POINTS = 255;

const ENCRYPTION_INFO_HEADER = new Uint8Array([0x04, 0x00, 0x04, 0x00, 0x40, 0x00, 0x00, 0x00]);

/* Clés de blocs définies par MS-OFFCRYPTO 2.3.4.11 à 2.3.4.14. */
const BLOCK_KEYS = {
  verifierInput: new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]),
  verifierValue: new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]),
  packageKey: new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]),
  hmacKey: new Uint8Array([0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6]),
  hmacValue: new Uint8Array([0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33]),
};

const HASHES = {
  SHA1: { fn: sha1, size: 20, webCrypto: 'SHA-1' },
  SHA256: { fn: sha256, size: 32, webCrypto: 'SHA-256' },
  SHA384: { fn: sha384, size: 48, webCrypto: 'SHA-384' },
  SHA512: { fn: sha512, size: 64, webCrypto: 'SHA-512' },
};

const ZERO_IV = new Uint8Array(BLOCK_SIZE);

/* --------------------------------- Erreurs -------------------------------- */

function ooxmlError(message, code = 'error') {
  const error = new Error(message);
  error.code = code;
  return error;
}

/* ----------------------------- Outils binaires ---------------------------- */

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (Array.isArray(input)) return Uint8Array.from(input);
  throw new TypeError('Données binaires attendues.');
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function writeU32LE(bytes, offset, value) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(offset, value >>> 0, true);
}

function writeU64LE(bytes, offset, value) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setBigUint64(offset, BigInt(value), true);
}

function readU64LE(bytes, offset) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const value = view.getBigUint64(offset, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw ooxmlError('La taille du document chiffré est invalide.', 'format');
  }
  return Number(value);
}

function uint32LE(value) {
  const out = new Uint8Array(4);
  writeU32LE(out, 0, value);
  return out;
}

function utf16le(value) {
  const text = String(value);
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = code >>> 8;
  }
  return out;
}

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function zeroBytes(bytes) {
  if (bytes instanceof Uint8Array) bytes.fill(0);
}

function equalBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function startsWithBytes(bytes, signature, offset = 0) {
  if (!bytes || bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text, label = 'valeur') {
  const clean = String(text ?? '').trim();
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw ooxmlError(`Le fichier Office chiffré est endommagé (${label} invalide).`, 'format');
  }
  let binary;
  try {
    binary = atob(clean);
  } catch {
    throw ooxmlError(`Le fichier Office chiffré est endommagé (${label} invalide).`, 'format');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function hashInfoFor(name) {
  const key = String(name ?? '').toUpperCase().replace(/[-_\s]/g, '');
  const info = HASHES[key];
  if (!info) {
    throw ooxmlError(
      `Algorithme de hachage Office non pris en charge (${name || 'inconnu'}). Formats acceptés : SHA-1, SHA-256, SHA-384, SHA-512.`,
      'unsupported',
    );
  }
  return info;
}

function normalizeBlock(bytes, size) {
  if (bytes.length >= size) return bytes.slice(0, size);
  const out = new Uint8Array(size);
  out.fill(0x36);
  out.set(bytes, 0);
  return out;
}

/* --------------------------------- WebCrypto ------------------------------ */

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw ooxmlError('Le chiffrement Office a besoin d’une connexion sécurisée (HTTPS) et d’un navigateur récent.', 'crypto');
  }
  return subtle;
}

async function importAesKey(rawKey, usages) {
  return getSubtle().importKey('raw', rawKey, { name: 'AES-CBC' }, false, usages);
}

/**
 * AES-CBC sans remplissage (les données doivent être un multiple de 16 octets).
 * WebCrypto ajoute toujours PKCS#7 : on retire le bloc supplémentaire à la fin.
 */
async function encryptCbcBlockAligned(key, iv, plaintext) {
  if (plaintext.length % BLOCK_SIZE !== 0) {
    throw ooxmlError('Taille de bloc AES invalide.', 'format');
  }
  const out = new Uint8Array(await getSubtle().encrypt({ name: 'AES-CBC', iv }, key, plaintext));
  return out.subarray(0, out.length - BLOCK_SIZE);
}

/**
 * AES-CBC sans remplissage. WebCrypto exige un remplissage PKCS#7 valide en
 * déchiffrement : on ajoute un bloc chiffré qui produit 16 octets de 0x10, que
 * WebCrypto retire. Le texte clair d’origine est ainsi restitué tel quel.
 */
async function decryptCbcBlockAligned(key, iv, ciphertext) {
  if (ciphertext.length === 0) return new Uint8Array(0);
  if (ciphertext.length % BLOCK_SIZE !== 0) {
    throw ooxmlError('Le fichier Office chiffré est endommagé (bloc AES incomplet).', 'format');
  }
  const subtle = getSubtle();
  const lastBlock = ciphertext.subarray(ciphertext.length - BLOCK_SIZE);
  const paddingTarget = new Uint8Array(BLOCK_SIZE);
  for (let i = 0; i < BLOCK_SIZE; i += 1) paddingTarget[i] = lastBlock[i] ^ 0x10;
  // CBC avec IV nul sur un seul bloc = chiffrement ECB du bloc.
  const extraCipher = new Uint8Array(
    await subtle.encrypt({ name: 'AES-CBC', iv: ZERO_IV }, key, paddingTarget),
  ).subarray(0, BLOCK_SIZE);
  const withPadding = concatBytes(ciphertext, extraCipher);
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, withPadding));
}

async function hmacSha(info, keyBytes, data) {
  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: { name: info.webCrypto } },
    false,
    ['sign'],
  );
  return new Uint8Array(await subtle.sign('HMAC', key, data));
}

/* ----------------------- Dérivation de clé (Agile) ------------------------ */

function checkPasswordForEncryption(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw ooxmlError('Choisissez un mot de passe.', 'password');
  }
  const count = [...password].length;
  if (count > MAX_PASSWORD_CODE_POINTS) {
    throw ooxmlError('Word et Excel limitent le mot de passe à 255 caractères.', 'password');
  }
}

/** H0 = H(sel + mot de passe UTF-16LE), puis Hn = H(numéro LE + Hn-1). */
function deriveIteratedHash(password, salt, info, spinCount) {
  const pw = utf16le(password);
  let digest = info.fn(concatBytes(salt, pw));
  zeroBytes(pw);
  const buffer = new Uint8Array(4 + digest.length);
  for (let i = 0; i < spinCount; i += 1) {
    writeU32LE(buffer, 0, i);
    buffer.set(digest, 4);
    digest = info.fn(buffer);
  }
  return digest;
}

/** Hfinal = H(Hn + blockKey), tronqué (ou complété par 0x36) à la taille de clé. */
function deriveKeyFromHash(baseHash, blockKey, info, keyBits) {
  const full = info.fn(concatBytes(baseHash, blockKey));
  const keyLength = keyBits / 8;
  if (full.length >= keyLength) return full.slice(0, keyLength);
  const out = new Uint8Array(keyLength);
  out.fill(0x36);
  out.set(full, 0);
  return out;
}

function makeIv(info, salt, blockKey, blockSize = BLOCK_SIZE) {
  return normalizeBlock(info.fn(concatBytes(salt, blockKey)), blockSize);
}

/* ----------------------- Détection des fichiers OOXML --------------------- */

/** Signature d’un conteneur OLE Compound File (DOCX/XLSX chiffrés par Office). */
export function isOleCompound(input) {
  const bytes = toBytes(input);
  return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

/**
 * Reconnaît un document Word ou Excel Open XML à partir de son archive ZIP,
 * sans décompresser le contenu. Retourne 'docx', 'xlsx' ou null.
 */
export function ooxmlKindFromBytes(input) {
  let bytes;
  try {
    bytes = toBytes(input);
  } catch {
    return null;
  }
  if (!startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04])) return null;
  const names = new Set();
  try {
    unzipSync(bytes, {
      filter(file) {
        names.add(String(file.name).replace(/\\/g, '/').replace(/^\//, ''));
        return false;
      },
    });
  } catch {
    return null;
  }
  if (!names.has('[Content_Types].xml')) return null;
  if (names.has('word/document.xml')) return 'docx';
  if (names.has('xl/workbook.xml')) return 'xlsx';
  return null;
}

/* -------------------------- Construction du XML --------------------------- */

function buildEncryptionInfoXml(data) {
  const b64 = toBase64;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate">
  <keyData saltSize="${SALT_SIZE}" blockSize="${BLOCK_SIZE}" keyBits="${KEY_BITS}" hashSize="${HASH_SIZE}" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${b64(data.packageSalt)}"/>
  <dataIntegrity encryptedHmacKey="${b64(data.encryptedHmacKey)}" encryptedHmacValue="${b64(data.encryptedHmacValue)}"/>
  <keyEncryptors>
    <keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">
      <p:encryptedKey spinCount="${SPIN_COUNT}" saltSize="${SALT_SIZE}" blockSize="${BLOCK_SIZE}" keyBits="${KEY_BITS}" hashSize="${HASH_SIZE}" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${b64(data.keySalt)}" encryptedVerifierHashInput="${b64(data.encryptedVerifierHashInput)}" encryptedVerifierHashValue="${b64(data.encryptedVerifierHashValue)}" encryptedKeyValue="${b64(data.encryptedKeyValue)}"/>
    </keyEncryptor>
  </keyEncryptors>
</encryption>`;
}

function parseAttributes(text) {
  const attrs = {};
  const pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = pattern.exec(text))) {
    attrs[match[1]] = match[2] !== undefined ? match[2] : match[3];
  }
  return attrs;
}

function extractTag(xml, localName) {
  const pattern = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b([^>]*?)\\/?>`, 'i');
  const match = pattern.exec(xml);
  return match ? parseAttributes(match[1]) : null;
}

function parseAgileInfo(bytes) {
  if (bytes.length < ENCRYPTION_INFO_HEADER.length + 16) {
    throw ooxmlError('Le fichier Office chiffré est incomplet ou endommagé.', 'format');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const major = view.getUint16(0, true);
  const minor = view.getUint16(2, true);
  if (!(major === 4 && minor === 4)) {
    if (minor === 2 || minor === 3) {
      throw ooxmlError(
        'Ce document Office utilise un ancien chiffrement (Standard ou Extensible) non pris en charge. Seul le chiffrement Agile moderne (Word/Excel 2010 et plus) peut être déverrouillé ici.',
        'unsupported',
      );
    }
    throw ooxmlError('Version de chiffrement Office non reconnue.', 'unsupported');
  }
  const xmlBytes = bytes.subarray(8);
  if (xmlBytes.length > MAX_META_BYTES) throw ooxmlError('Les informations de chiffrement Office sont trop volumineuses.', 'format');
  let xml;
  try {
    xml = decoder.decode(xmlBytes).replace(/^\uFEFF/, '').trim();
  } catch {
    throw ooxmlError('Le fichier Office chiffré est endommagé (description illisible).', 'format');
  }
  if (!/^<\?xml\b/i.test(xml) && !/^<encryption\b/i.test(xml)) {
    throw ooxmlError('Le fichier Office chiffré est endommagé (description XML absente).', 'format');
  }
  const keyData = extractTag(xml, 'keyData');
  const encryptedKey = extractTag(xml, 'encryptedKey');
  const dataIntegrity = extractTag(xml, 'dataIntegrity');
  if (!keyData || !encryptedKey) {
    throw ooxmlError('Le fichier Office chiffré est endommagé (paramètres de chiffrement manquants).', 'format');
  }

  const packageHash = hashInfoFor(keyData.hashAlgorithm);
  const keyHash = hashInfoFor(encryptedKey.hashAlgorithm);
  if (String(keyData.cipherAlgorithm || '').toUpperCase() !== 'AES' || String(encryptedKey.cipherAlgorithm || '').toUpperCase() !== 'AES') {
    throw ooxmlError('Seul le chiffrement Office AES est pris en charge.', 'unsupported');
  }
  if (keyData.cipherChaining !== 'ChainingModeCBC' || encryptedKey.cipherChaining !== 'ChainingModeCBC') {
    // ChainingModeCFB n’est pas utilisé par Word/Excel pour l’Agile AES ; on refuse clairement.
    throw ooxmlError('Ce mode de chaînage Office n’est pas pris en charge.', 'unsupported');
  }

  const packageBlockSize = Number(keyData.blockSize);
  const keyBlockSize = Number(encryptedKey.blockSize);
  const packageKeyBits = Number(keyData.keyBits);
  const keyBits = Number(encryptedKey.keyBits);
  const spinCount = Number(encryptedKey.spinCount);
  const keySaltSize = Number(encryptedKey.saltSize);
  const packageSaltSize = Number(keyData.saltSize);

  if (![128, 192, 256].includes(packageKeyBits) || ![128, 192, 256].includes(keyBits)) {
    throw ooxmlError('Taille de clé Office non prise en charge.', 'unsupported');
  }
  if (packageBlockSize !== BLOCK_SIZE || keyBlockSize !== BLOCK_SIZE) {
    throw ooxmlError('Taille de bloc Office non prise en charge.', 'unsupported');
  }
  if (!Number.isInteger(spinCount) || spinCount < MIN_SPIN_COUNT || spinCount > MAX_SPIN_COUNT) {
    throw ooxmlError('Paramètre d’itération Office invalide.', 'format');
  }
  if (Number(keyData.hashSize) !== packageHash.size || Number(encryptedKey.hashSize) !== keyHash.size) {
    throw ooxmlError('Le fichier Office chiffré est incohérent (taille de hachage).', 'format');
  }
  if (!Number.isInteger(packageSaltSize) || packageSaltSize < 1 || packageSaltSize > 65536
    || !Number.isInteger(keySaltSize) || keySaltSize < 1 || keySaltSize > 65536) {
    throw ooxmlError('Le fichier Office chiffré est incohérent (sel invalide).', 'format');
  }
  const packageSalt = fromBase64(keyData.saltValue, 'sel du document');
  const passwordSalt = fromBase64(encryptedKey.saltValue, 'sel du mot de passe');
  if (packageSalt.length !== packageSaltSize || passwordSalt.length !== keySaltSize) {
    throw ooxmlError('Le fichier Office chiffré est incohérent (taille du sel).', 'format');
  }
  const encryptedVerifierHashInput = fromBase64(encryptedKey.encryptedVerifierHashInput, 'vérificateur');
  const encryptedVerifierHashValue = fromBase64(encryptedKey.encryptedVerifierHashValue, 'empreinte du vérificateur');
  const encryptedKeyValue = fromBase64(encryptedKey.encryptedKeyValue, 'clé chiffrée');
  if (!encryptedVerifierHashInput.length || !encryptedVerifierHashValue.length || !encryptedKeyValue.length) {
    throw ooxmlError('Le fichier Office chiffré est incomplet.', 'format');
  }
  const integrity = dataIntegrity
    ? {
        encryptedHmacKey: dataIntegrity.encryptedHmacKey ? fromBase64(dataIntegrity.encryptedHmacKey, 'clé HMAC') : null,
        encryptedHmacValue: dataIntegrity.encryptedHmacValue ? fromBase64(dataIntegrity.encryptedHmacValue, 'HMAC') : null,
      }
    : null;

  return {
    packageHash,
    keyHash,
    packageBlockSize,
    keyBlockSize,
    packageKeyBits,
    keyBits,
    spinCount,
    packageSalt,
    passwordSalt,
    encryptedVerifierHashInput,
    encryptedVerifierHashValue,
    encryptedKeyValue,
    integrity,
  };
}

/* ------------------------------ Chiffrement ------------------------------- */

/**
 * Chiffre un document DOCX ou XLSX avec le chiffrement Agile natif de Microsoft
 * Office (AES-256-CBC, SHA-512, 100 000 itérations, HMAC-SHA-512).
 * @param {Uint8Array|ArrayBuffer} input archive OOXML en clair
 * @param {{password: string, onProgress?: (fraction: number, label?: string) => void}} options
 * @returns {Promise<{bytes: Uint8Array, kind: 'docx'|'xlsx', algorithm: string}>}
 */
export async function encryptOoxml(input, { password, onProgress = null } = {}) {
  const bytes = toBytes(input);
  checkPasswordForEncryption(password);
  const kind = ooxmlKindFromBytes(bytes);
  if (!kind) {
    throw ooxmlError('Ce fichier n’est pas un document Word (.docx) ou Excel (.xlsx) Open XML valide.', 'format');
  }
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle) {
    throw ooxmlError('Le chiffrement Office a besoin d’une connexion sécurisée (HTTPS) et d’un navigateur récent.', 'crypto');
  }
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label);
  };
  const info = HASHES.SHA512;
  const temp = [];
  let packageKey = null;
  let hmacKey = null;

  try {
    report(0.02, 'Dérivation de la clé Office (SHA-512, 100 000 itérations)…');
    const packageSalt = randomBytes(SALT_SIZE);
    const keySalt = randomBytes(SALT_SIZE);
    packageKey = randomBytes(KEY_BITS / 8);
    const packageKeyObject = await importAesKey(packageKey, ['encrypt']);

    const iterated = deriveIteratedHash(password, keySalt, info, SPIN_COUNT);
    temp.push(iterated);
    const passwordIv = normalizeBlock(keySalt, BLOCK_SIZE);

    // Vérificateur de mot de passe.
    const verifierInput = randomBytes(SALT_SIZE);
    const verifierKey = await importAesKey(deriveKeyFromHash(iterated, BLOCK_KEYS.verifierInput, info, KEY_BITS), ['encrypt']);
    const encryptedVerifierHashInput = await encryptCbcBlockAligned(verifierKey, passwordIv, verifierInput);
    const verifierHash = info.fn(verifierInput);
    temp.push(verifierInput);
    const verifierValueKey = await importAesKey(deriveKeyFromHash(iterated, BLOCK_KEYS.verifierValue, info, KEY_BITS), ['encrypt']);
    const encryptedVerifierHashValue = await encryptCbcBlockAligned(
      verifierValueKey,
      passwordIv,
      normalizeBlock(verifierHash, Math.ceil(verifierHash.length / BLOCK_SIZE) * BLOCK_SIZE),
    );

    // Clé intermédiaire (clé d’emballage du document) chiffrée avec le mot de passe.
    const packageKeyWrapKey = await importAesKey(deriveKeyFromHash(iterated, BLOCK_KEYS.packageKey, info, KEY_BITS), ['encrypt']);
    const encryptedKeyValue = await encryptCbcBlockAligned(packageKeyWrapKey, passwordIv, packageKey);
    report(0.14, 'Clé dérivée. Chiffrement du document…');

    // Chiffrement du document par segments de 4 096 octets.
    const payloadCipher = new Uint8Array(Math.ceil(bytes.length / SEGMENT_SIZE) * SEGMENT_SIZE);
    let written = 0;
    for (let index = 0, offset = 0; offset < bytes.length; index += 1, offset += SEGMENT_SIZE) {
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + SEGMENT_SIZE));
      const padded = new Uint8Array(Math.ceil(chunk.length / BLOCK_SIZE) * BLOCK_SIZE);
      padded.set(chunk, 0);
      const iv = normalizeBlock(info.fn(concatBytes(packageSalt, uint32LE(index))), BLOCK_SIZE);
      const encrypted = await encryptCbcBlockAligned(packageKeyObject, iv, padded);
      payloadCipher.set(encrypted, written);
      written += encrypted.length;
      report(0.14 + 0.66 * ((offset + chunk.length) / bytes.length), 'Chiffrement du document…');
    }
    const encryptedPackage = new Uint8Array(8 + written);
    writeU64LE(encryptedPackage, 0, bytes.length);
    encryptedPackage.set(payloadCipher.subarray(0, written), 8);

    // Contrôle d’intégrité HMAC-SHA-512 sur tout le flux EncryptedPackage.
    report(0.84, 'Calcul du contrôle d’intégrité…');
    hmacKey = randomBytes(HASH_SIZE);
    const hmacKeyIv = makeIv(info, packageSalt, BLOCK_KEYS.hmacKey);
    const encryptedHmacKey = await encryptCbcBlockAligned(packageKeyObject, hmacKeyIv, hmacKey);
    const hmacValue = await hmacSha(info, hmacKey, encryptedPackage);
    const hmacValueIv = makeIv(info, packageSalt, BLOCK_KEYS.hmacValue);
    const encryptedHmacValue = await encryptCbcBlockAligned(packageKeyObject, hmacValueIv, hmacValue);

    const xml = buildEncryptionInfoXml({
      packageSalt,
      keySalt,
      encryptedVerifierHashInput,
      encryptedVerifierHashValue,
      encryptedKeyValue,
      encryptedHmacKey,
      encryptedHmacValue,
    });
    const encryptionInfo = concatBytes(ENCRYPTION_INFO_HEADER, encoder.encode(xml));

    // Conteneur OLE Compound File avec les deux flux attendus par Word/Excel.
    report(0.94, 'Assemblage du conteneur Office…');
    const compound = CFB.utils.cfb_new();
    CFB.utils.cfb_add(compound, 'EncryptionInfo', encryptionInfo);
    CFB.utils.cfb_add(compound, 'EncryptedPackage', encryptedPackage);
    const out = toBytes(CFB.write(compound, { type: 'array' }));
    report(1, 'Document protégé.');
    return {
      bytes: out.slice(),
      kind,
      algorithm: 'Microsoft Office Agile Encryption · AES-256-CBC · SHA-512 · HMAC-SHA-512',
    };
  } catch (error) {
    if (error?.code) throw error;
    throw ooxmlError('Le chiffrement Office du document a échoué. Réessayez avec un fichier valide.', 'crypto');
  } finally {
    temp.forEach(zeroBytes);
    zeroBytes(packageKey || new Uint8Array(0));
    zeroBytes(hmacKey || new Uint8Array(0));
  }
}

/* ----------------------------- Déchiffrement ------------------------------ */

function findCfbStream(compound, name) {
  const entry = CFB.find(compound, `/${name}`);
  if (entry && entry.content) return { content: toBytes(entry.content) };
  const paths = compound.FullPaths || [];
  const files = compound.FileIndex || [];
  for (let i = 0; i < paths.length; i += 1) {
    const clean = String(paths[i] || '').replace(/^\/+/, '');
    if (clean === name && files[i]?.content) return { content: toBytes(files[i].content) };
  }
  return null;
}

/**
 * Déchiffre un document Office Open XML chiffré (Agile Encryption).
 * Le mot de passe correct est obligatoire ; le contrôle d’intégrité HMAC est vérifié.
 * @param {Uint8Array|ArrayBuffer} input conteneur OLE chiffré par Word, Excel ou LibreOffice
 * @param {{password: string, onProgress?: (fraction: number, label?: string) => void}} options
 * @returns {Promise<{bytes: Uint8Array, kind: 'docx'|'xlsx', algorithm: string}>}
 */
export async function decryptOoxml(input, { password, onProgress = null } = {}) {
  const bytes = toBytes(input);
  if (typeof password !== 'string' || password.length === 0) {
    throw ooxmlError('Saisissez le mot de passe du document Office.', 'password');
  }
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label);
  };
  if (!isOleCompound(bytes)) {
    if (ooxmlKindFromBytes(bytes)) {
      throw ooxmlError('Ce document Word/Excel n’est pas protégé par mot de passe : il n’y a rien à déverrouiller.', 'not-encrypted');
    }
    throw ooxmlError('Ce fichier n’est pas un document Office chiffré reconnu.', 'format');
  }

  let compound;
  try {
    compound = CFB.read(bytes, { type: 'array' });
  } catch {
    throw ooxmlError('Ce fichier Office chiffré est illisible ou endommagé.', 'format');
  }
  const encryptionInfoEntry = findCfbStream(compound, 'EncryptionInfo');
  const encryptedPackageEntry = findCfbStream(compound, 'EncryptedPackage');
  if (!encryptionInfoEntry) {
    if (findCfbStream(compound, 'WordDocument') || findCfbStream(compound, 'Workbook') || findCfbStream(compound, 'Book')) {
      throw ooxmlError(
        'Ce document est un ancien format Office (.doc, .xls) ou un OLE chiffré non pris en charge. Utilisez un fichier .docx ou .xlsx chiffré par Microsoft Office (chiffrement Agile).',
        'unsupported',
      );
    }
    throw ooxmlError('Ce fichier OLE n’est pas un document Word ou Excel chiffré.', 'format');
  }
  if (!encryptedPackageEntry) {
    throw ooxmlError('Le fichier Office chiffré est incomplet (flux EncryptedPackage absent).', 'format');
  }
  const encryptionInfo = encryptionInfoEntry.content;
  const encryptedPackage = encryptedPackageEntry.content;
  if (encryptedPackage.length < 8) {
    throw ooxmlError('Le fichier Office chiffré est incomplet ou endommagé.', 'format');
  }
  const parsed = parseAgileInfo(encryptionInfo);
  const temp = [];
  let packageKey = null;

  try {
    report(0.03, 'Dérivation de la clé Office (SHA-512, itérations)…');
    const iterated = deriveIteratedHash(password, parsed.passwordSalt, parsed.keyHash, parsed.spinCount);
    temp.push(iterated);
    const passwordIv = normalizeBlock(parsed.passwordSalt, BLOCK_SIZE);

    // Vérification du mot de passe via le vérificateur chiffré.
    const verifierKey = await importAesKey(
      deriveKeyFromHash(iterated, BLOCK_KEYS.verifierInput, parsed.keyHash, parsed.keyBits),
      ['decrypt', 'encrypt'],
    );
    const verifierInput = await decryptCbcBlockAligned(verifierKey, passwordIv, parsed.encryptedVerifierHashInput);
    const expectedVerifierHash = parsed.keyHash.fn(verifierInput);
    temp.push(verifierInput);
    const verifierValueKey = await importAesKey(
      deriveKeyFromHash(iterated, BLOCK_KEYS.verifierValue, parsed.keyHash, parsed.keyBits),
      ['decrypt', 'encrypt'],
    );
    const storedVerifierHash = await decryptCbcBlockAligned(verifierValueKey, passwordIv, parsed.encryptedVerifierHashValue);
    const storedHash = storedVerifierHash.subarray(0, expectedVerifierHash.length);
    if (storedHash.length !== expectedVerifierHash.length || !equalBytes(storedHash, expectedVerifierHash)) {
      throw ooxmlError('Mot de passe incorrect. Vérifiez la casse et les accents, puis réessayez.', 'password');
    }

    // Récupération de la clé de chiffrement du document.
    const packageWrapKey = await importAesKey(
      deriveKeyFromHash(iterated, BLOCK_KEYS.packageKey, parsed.keyHash, parsed.keyBits),
      ['decrypt', 'encrypt'],
    );
    const unwrapped = await decryptCbcBlockAligned(packageWrapKey, passwordIv, parsed.encryptedKeyValue);
    const packageKeyLength = parsed.packageKeyBits / 8;
    if (unwrapped.length < packageKeyLength) {
      throw ooxmlError('Le fichier Office chiffré est incohérent (clé de document invalide).', 'format');
    }
    packageKey = unwrapped.slice(0, packageKeyLength);
    const packageKeyObject = await importAesKey(packageKey, ['decrypt', 'encrypt']);
    report(0.14, 'Mot de passe vérifié. Contrôle d’intégrité…');

    // Contrôle d’intégrité HMAC (facultatif mais recommandé par la spécification).
    if (parsed.integrity?.encryptedHmacKey && parsed.integrity?.encryptedHmacValue) {
      const hmacKeyIv = makeIv(parsed.packageHash, parsed.packageSalt, BLOCK_KEYS.hmacKey, parsed.packageBlockSize);
      const hmacValueIv = makeIv(parsed.packageHash, parsed.packageSalt, BLOCK_KEYS.hmacValue, parsed.packageBlockSize);
      const hmacKeyPlain = await decryptCbcBlockAligned(packageKeyObject, hmacKeyIv, parsed.integrity.encryptedHmacKey);
      const hmacValuePlain = await decryptCbcBlockAligned(packageKeyObject, hmacValueIv, parsed.integrity.encryptedHmacValue);
      const hmacKey = hmacKeyPlain.subarray(0, parsed.packageHash.size);
      const expectedHmac = hmacValuePlain.subarray(0, parsed.packageHash.size);
      const actualHmac = await hmacSha(parsed.packageHash, hmacKey, encryptedPackage);
      temp.push(hmacKeyPlain, hmacValuePlain);
      if (expectedHmac.length !== actualHmac.length || !equalBytes(expectedHmac, actualHmac)) {
        throw ooxmlError(
          'Le fichier Office chiffré est endommagé ou a été modifié (contrôle d’intégrité échoué).',
          'integrity',
        );
      }
    }

    // Déchiffrement des segments.
    const declaredSize = readU64LE(encryptedPackage, 0);
    if (declaredSize <= 0 || declaredSize > MAX_PACKAGE_BYTES) {
      throw ooxmlError('La taille du document Office chiffré est invalide ou dépasse la limite de 512 Mo.', 'format');
    }
    const cipherPayload = encryptedPackage.subarray(8);
    const plain = new Uint8Array(declaredSize);
    let cipherOffset = 0;
    let plainOffset = 0;
    for (let index = 0; plainOffset < declaredSize; index += 1) {
      const plainLength = Math.min(SEGMENT_SIZE, declaredSize - plainOffset);
      const cipherLength = Math.ceil(plainLength / parsed.packageBlockSize) * parsed.packageBlockSize;
      if (cipherOffset + cipherLength > cipherPayload.length) {
        throw ooxmlError('Le fichier Office chiffré est tronqué ou endommagé.', 'format');
      }
      const chunk = cipherPayload.subarray(cipherOffset, cipherOffset + cipherLength);
      const iv = normalizeBlock(
        parsed.packageHash.fn(concatBytes(parsed.packageSalt, uint32LE(index))),
        parsed.packageBlockSize,
      );
      const decrypted = await decryptCbcBlockAligned(packageKeyObject, iv, chunk);
      plain.set(decrypted.subarray(0, plainLength), plainOffset);
      cipherOffset += cipherLength;
      plainOffset += plainLength;
      report(0.18 + 0.74 * (plainOffset / declaredSize), 'Déchiffrement du document…');
    }

    report(0.94, 'Vérification du document restauré…');
    const kind = ooxmlKindFromBytes(plain);
    if (!kind) {
      throw ooxmlError('Le contenu déchiffré n’est pas un document Word ou Excel valide.', 'format');
    }
    report(1, 'Document déverrouillé.');
    return { bytes: plain, kind, algorithm: 'Microsoft Office Agile Encryption' };
  } catch (error) {
    if (error?.code) throw error;
    throw ooxmlError('Le déverrouillage du document Office a échoué. Vérifiez le mot de passe et le fichier.', 'crypto');
  } finally {
    temp.forEach(zeroBytes);
    zeroBytes(packageKey || new Uint8Array(0));
  }
}
