/* --------------------------------------------------------------------------
   Boussole — Lock My File – Universal Compatible (moteur).

   Protège et déverrouille de vrais fichiers dans des formats standards :
   • PDF   : chiffrement PDF natif AES-256 (révision 6) ;
   • DOCX  : chiffrement natif Microsoft Office Agile Encryption (ECMA-376) ;
   • XLSX  : chiffrement natif Microsoft Office Agile Encryption (ECMA-376) ;
   • ZIP   : archive WinZip AES-256 (re-chiffrement ou conteneur de fichiers) ;
   • images et autres formats : archive ZIP AES-256 contenant le fichier intact.

   Tout est traité localement dans le navigateur. Aucun mot de passe n’est
   enregistré, journalisé ou envoyé.
-------------------------------------------------------------------------- */

import { unzipSync } from 'fflate';
import { md5 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import {
  MAX_FILE_BYTES,
  MAX_ARCHIVE_BYTES,
  MAX_ARCHIVE_ENTRIES,
  MIN_PASSWORD_LENGTH,
  cleanFilename,
  decryptZip,
  inspectZip,
  isOleBytes,
  isPdfBytes,
  isSecureContainer,
  isZipBytes,
  protectPdf,
  readZipEntries,
  unlockPdf,
} from './securefile.js';
import { decryptOoxml, encryptOoxml, isOleCompound, ooxmlKindFromBytes } from './ooxml-crypto.js';

const MAX_PASSWORD_LENGTH = 255;
export const MAX_UNIVERSAL_FILES = MAX_ARCHIVE_ENTRIES;
export const MAX_UNIVERSAL_TOTAL_BYTES = MAX_ARCHIVE_BYTES;

const encoder = new TextEncoder();
const latin1 = new TextDecoder('latin1');

const loadZipJs = () => import('@zip.js/zip.js');
const loadPdfLib = () => import('@cantoo/pdf-lib');

/* --------------------------------- Erreurs -------------------------------- */

function err(message, code = 'error') {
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

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/* ---------------------------- Noms et classification ---------------------- */

function baseName(name) {
  const clean = cleanFilename(name, 'fichier');
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(0, dot) : clean;
}

function fileExtension(name) {
  const clean = cleanFilename(name, '');
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

function mimeFor(kind) {
  switch (kind) {
    case 'pdf': return 'application/pdf';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'zip': return 'application/zip';
    default: return 'application/octet-stream';
  }
}

function nameForProtect(method, items) {
  if (method === 'pdf') return `${baseName(items[0].name)}-protege.pdf`;
  if (method === 'docx') return `${baseName(items[0].name)}-protege.docx`;
  if (method === 'xlsx') return `${baseName(items[0].name)}-protege.xlsx`;
  if (items.length === 1) return `${baseName(items[0].name)}-protege.zip`;
  return 'fichiers-proteges.zip';
}

function nameForUnlock(name, kind) {
  const base = baseName(name);
  const stem = base.toLowerCase().endsWith('-protege') ? base.slice(0, -'-protege'.length) : base;
  return `${stem}-deverrouille.${kind}`;
}

/**
 * Choisit la meilleure méthode compatible pour chaque sélection.
 * @param {Array<{name: string, size?: number, type?: string, head?: Uint8Array, tail?: Uint8Array}>} items
 */
export function planUniversalProtection(items) {
  const list = Array.from(items || []);
  if (!list.length) return null;
  const multi = list.length > 1;
  const first = list[0];
  const firstHead = first.head instanceof Uint8Array ? first.head : null;
  const firstTail = first.tail instanceof Uint8Array ? first.tail : null;
  const headText = firstHead ? latin1.decode(firstHead.subarray(0, 1024)) : '';
  const headIsPdf = firstHead ? isPdfBytes(firstHead) : false;
  const headIsOle = firstHead ? isOleCompound(firstHead) : false;
  const headIsZip = firstHead ? isZipBytes(firstHead) : false;
  const ext = fileExtension(first.name);
  const probeText = `${headText}${firstTail ? latin1.decode(firstTail) : ''}`;
  const hasContentTypes = probeText.includes('[Content_Types].xml');
  const ooxmlHint = hasContentTypes && probeText.includes('word/document.xml')
    ? 'docx'
    : hasContentTypes && probeText.includes('xl/workbook.xml')
      ? 'xlsx'
      : '';
  const ooxmlKind = !multi ? (ooxmlHint || (ext === 'docx' || ext === 'xlsx' ? ext : '')) : '';

  if (!multi) {
    if (headIsPdf || (ext === 'pdf' && !ooxmlKind)) {
      return {
        method: 'pdf',
        label: 'Protection PDF native',
        formatLabel: 'PDF chiffré AES-256 (révision 6)',
        outputName: nameForProtect('pdf', list),
        explanation: 'Le PDF reçoit une vraie protection par mot de passe d’ouverture, sans changer de format.',
        software: 'Adobe Acrobat Reader et lecteurs PDF prenant en charge AES-256',
        instructions: [
          'Ouvrez le fichier .pdf dans Adobe Acrobat Reader ou un autre lecteur PDF.',
          'Saisissez le mot de passe choisi pour afficher le document.',
          'Conservez le mot de passe : il n’est pas enregistré et ne peut pas être récupéré.',
        ],
        notice: '',
        blocked: false,
        blockedReason: '',
      };
    }
    if (ooxmlKind) {
      const isWord = ooxmlKind === 'docx';
      if (headIsOle) {
        return {
          method: ooxmlKind,
          label: isWord ? 'Document Word déjà chiffré' : 'Classeur Excel déjà chiffré',
          formatLabel: `${ooxmlKind.toUpperCase()} — chiffrement Office Agile`,
          outputName: nameForProtect(ooxmlKind, list),
          explanation: 'Ce fichier semble déjà chiffré par Microsoft Office.',
          software: isWord ? 'Microsoft Word' : 'Microsoft Excel',
          instructions: [],
          notice: '',
          blocked: true,
          blockedReason: 'Ce document est déjà protégé par mot de passe. Utilisez l’onglet Déverrouiller pour le restaurer.',
        };
      }
      return {
        method: ooxmlKind,
        label: isWord ? 'Chiffrement natif Word' : 'Chiffrement natif Excel',
        formatLabel: `${ooxmlKind.toUpperCase()} chiffré Microsoft Office Agile (AES-256, SHA-512)`,
        outputName: nameForProtect(ooxmlKind, list),
        explanation: isWord
          ? 'Le document reste au format .docx standard et reçoit le chiffrement natif Microsoft Office : le mot de passe est demandé à l’ouverture.'
          : 'Le classeur reste au format .xlsx standard et reçoit le chiffrement natif Microsoft Office : le mot de passe est demandé à l’ouverture.',
        software: isWord ? 'Microsoft Word (DOCX)' : 'Microsoft Excel (XLSX)',
        instructions: [
          isWord
            ? 'Ouvrez le fichier .docx dans Microsoft Word.'
            : 'Ouvrez le fichier .xlsx dans Microsoft Excel.',
          'Saisissez le mot de passe dans la fenêtre d’ouverture du document.',
          'Le fichier conserve son format d’origine (Office Open XML) et son contenu d’origine.',
        ],
        notice: '',
        blocked: false,
        blockedReason: '',
      };
    }
    if (ext === 'zip' || headIsZip) {
      return {
        method: 'zip-existing',
        label: 'Archive ZIP AES-256',
        formatLabel: 'ZIP chiffré AES-256 (WinZip AES)',
        outputName: nameForProtect('zip-existing', list),
        explanation: 'Le contenu de l’archive ZIP est re-chiffré en AES-256 dans une nouvelle archive standard.',
        software: '7-Zip, WinRAR et outils prenant en charge WinZip AES',
        instructions: [
          'Ouvrez l’archive .zip avec 7-Zip ou WinRAR.',
          'Saisissez le mot de passe pour extraire les fichiers.',
          'Les noms des fichiers restent visibles ; leur contenu est chiffré en AES-256.',
        ],
        notice: '',
        blocked: false,
        blockedReason: '',
      };
    }
    return {
      method: 'zip-wrap',
      label: 'Archive ZIP AES-256',
      formatLabel: 'ZIP chiffré AES-256 (WinZip AES)',
      outputName: nameForProtect('zip-wrap', list),
      explanation: 'Ce format n’a pas de protection par mot de passe native ici : le fichier intact est placé dans une archive ZIP chiffrée AES-256.',
      software: '7-Zip, WinRAR et outils prenant en charge WinZip AES',
      instructions: [
        'Ouvrez l’archive .zip avec 7-Zip ou WinRAR.',
        'Saisissez le mot de passe pour extraire le fichier d’origine, intact.',
        'Le fichier d’origine n’est pas modifié : seul son emballage ZIP est chiffré en AES-256.',
      ],
      notice: `Le format ${ext ? `.${ext}` : 'de ce fichier'} ne possède pas de chiffrement natif par mot de passe ici : il sera protégé dans une archive ZIP AES-256.`,
      blocked: false,
      blockedReason: '',
    };
  }

  return {
    method: 'zip-wrap',
    label: `Archive ZIP AES-256 (${list.length} fichiers)`,
    formatLabel: 'ZIP chiffré AES-256 (WinZip AES)',
    outputName: nameForProtect('zip-wrap', list),
    explanation: 'Plusieurs fichiers sont réunis dans une seule archive ZIP chiffrée AES-256 ; les originaux restent intacts.',
    software: '7-Zip, WinRAR et outils prenant en charge WinZip AES',
    instructions: [
      'Ouvrez l’archive .zip avec 7-Zip ou WinRAR.',
      'Saisissez le mot de passe pour extraire tous les fichiers d’origine, intacts.',
      'Chaque fichier est chiffré en AES-256 dans l’archive standard.',
    ],
    notice: `${list.length} fichiers seront regroupés dans une seule archive ZIP AES-256.`,
    blocked: false,
    blockedReason: '',
  };
}

/** Valide le mot de passe choisi pour la protection. */
export function validateNewPassword(password, confirmation = null) {
  if (typeof password !== 'string' || password.length === 0) {
    throw err('Choisissez un mot de passe.', 'password');
  }
  const length = [...password].length;
  if (length < MIN_PASSWORD_LENGTH) {
    throw err(`Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`, 'password');
  }
  if (length > MAX_PASSWORD_LENGTH) {
    throw err(`Le mot de passe ne doit pas dépasser ${MAX_PASSWORD_LENGTH} caractères (limite de Word et Excel).`, 'password');
  }
  if (confirmation !== null && password !== confirmation) {
    throw err('Les deux mots de passe ne correspondent pas.', 'password');
  }
  return password;
}

/* --------------------------- Lecture avec progression -------------------- */

/**
 * Lit un fichier (objet File/Blob ou {name, bytes}) avec une progression réelle
 * en octets. Retourne un Uint8Array.
 */
export async function readItemBytes(item, onProgress = null) {
  if (item?.bytes instanceof Uint8Array) {
    if (onProgress) onProgress(1);
    return item.bytes;
  }
  const size = Number(item?.size) || 0;
  let loaded = 0;
  if (typeof item?.stream === 'function') {
    const reader = item.stream().getReader();
    const chunks = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        chunks.push(chunk);
        loaded += chunk.byteLength;
        if (onProgress) onProgress(size > 0 ? Math.min(1, loaded / size) : 0);
      }
    } finally {
      reader.releaseLock?.();
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (onProgress) onProgress(1);
    return out;
  }
  if (typeof item?.arrayBuffer === 'function') {
    const out = new Uint8Array(await item.arrayBuffer());
    if (onProgress) onProgress(1);
    return out;
  }
  throw err('Impossible de lire ce fichier.', 'read');
}

/* ------------------------- Archive ZIP avec progression ------------------- */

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

function uniqueEntries(entries) {
  const used = new Map();
  return entries.map((entry) => {
    const base = cleanArchivePath(entry.name);
    let name = base;
    let index = 2;
    while (used.has(name.toLowerCase())) {
      const dot = base.lastIndexOf('.');
      name = dot > 0 ? `${base.slice(0, dot)}-${index}${base.slice(dot)}` : `${base}-${index}`;
      index += 1;
    }
    used.set(name.toLowerCase(), true);
    return { name, bytes: entry.bytes };
  });
}

function mapZipError(error, fallback = 'Le traitement de l’archive ZIP a échoué.') {
  if (error?.code) return error;
  const message = String(error?.message || '');
  if (/invalid password|password|encrypted entry/i.test(message)) {
    return err('Mot de passe incorrect. Vérifiez le mot de passe de l’archive.', 'password');
  }
  if (/zip|corrupt|invalid|unexpected|signature|central directory/i.test(message)) {
    return err('Cette archive ZIP est illisible ou endommagée.', 'format');
  }
  return err(fallback, 'zip');
}

/** Crée une archive ZIP chiffrée AES-256 (WinZip AES) avec progression réelle. */
export async function createEncryptedZipWithProgress(entries, password, onProgress = null) {
  if (typeof password !== 'string' || password.length === 0) {
    throw err('Choisissez un mot de passe.', 'password');
  }
  const list = uniqueEntries((entries || []).filter((entry) => entry && entry.bytes instanceof Uint8Array));
  if (!list.length) throw err('Ajoutez au moins un fichier à protéger.', 'empty');
  const total = list.reduce((sum, entry) => sum + entry.bytes.byteLength, 0);
  if (total <= 0) throw err('Les fichiers sélectionnés sont vides : rien à protéger.', 'empty');
  if (total > MAX_ARCHIVE_BYTES) throw err('Le total des fichiers dépasse la limite de 300 Mo.', 'too-large');
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label);
  };
  const { ZipWriter, BlobWriter, Uint8ArrayReader } = await loadZipJs();
  let writer;
  try {
    writer = new ZipWriter(new BlobWriter('application/zip'), {
      password,
      encryptionStrength: 3, // AES-256 (WinZip AES)
      useWebWorkers: false,
      level: 6,
    });
    let processed = 0;
    for (let index = 0; index < list.length; index += 1) {
      const entry = list[index];
      await writer.add(entry.name, new Uint8ArrayReader(entry.bytes), {
        level: 6,
        onprogress: (done) => {
          const safeDone = Math.min(Number(done) || 0, entry.bytes.byteLength);
          report(0.02 + 0.93 * ((processed + safeDone) / total), 'Chiffrement de l’archive ZIP (AES-256)…');
        },
      });
      processed += entry.bytes.byteLength;
    }
    report(0.96, 'Finalisation de l’archive ZIP…');
    const blob = await writer.close();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    report(1, 'Archive protégée.');
    return bytes;
  } catch (error) {
    if (writer) await writer.close().catch(() => {});
    throw mapZipError(error, 'La création de l’archive protégée a échoué.');
  }
}

/* ------------------------------ Protection -------------------------------- */

function validateProtectionInputs(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw err('Ajoutez au moins un fichier à protéger.', 'empty');
  }
  if (items.length > MAX_UNIVERSAL_FILES) {
    throw err(`Maximum ${MAX_UNIVERSAL_FILES} fichiers à la fois.`, 'too-large');
  }
  let total = 0;
  for (const item of items) {
    const size = Number(item?.size) || item?.bytes?.byteLength || 0;
    if (size <= 0) throw err('Un des fichiers sélectionnés est vide : retirez-le ou vérifiez-le.', 'empty');
    if (size > MAX_FILE_BYTES) {
      throw err(`« ${cleanFilename(item?.name || 'fichier')} » dépasse la limite de 150 Mo par fichier.`, 'too-large');
    }
    total += size;
  }
  if (total > MAX_ARCHIVE_BYTES) {
    throw err('Le total des fichiers dépasse la limite de 300 Mo.', 'too-large');
  }
}

const PDF_METHOD = 'Protection PDF native · AES-256 (révision 6)';
const OOXML_ALGORITHM = 'Microsoft Office Agile Encryption · AES-256-CBC · SHA-512 · 100 000 itérations · HMAC-SHA-512';
const ZIP_ALGORITHM = 'ZIP WinZip AES-256 · compression DEFLATE niveau 6';

function protectedResult(plan, { bytes, kind, method, methodLabel, sourceNames, sourceSize, details }) {
  return {
    bytes,
    name: plan.outputName,
    mime: mimeFor(kind),
    kind,
    sourceNames,
    method,
    methodLabel,
    formatLabel: plan.formatLabel,
    software: plan.software,
    instructions: plan.instructions,
    notice: plan.notice,
    sourceSize,
    details,
  };
}

/**
 * Protège la sélection de fichiers selon le plan automatique.
 * Retourne le fichier protégé prêt à être téléchargé.
 * @param {Array<{name: string, size?: number, bytes?: Uint8Array, stream?: Function, arrayBuffer?: Function, head?: Uint8Array, tail?: Uint8Array}>} items
 * @param {{password: string, confirmation?: string, onProgress?: (fraction: number, label: string) => void}} options
 */
export async function protectUniversalFiles(items, { password, confirmation = null, onProgress = null } = {}) {
  const list = Array.from(items || []);
  validateProtectionInputs(list);
  validateNewPassword(password, confirmation);
  let plan = planUniversalProtection(list);
  if (plan.blocked) throw err(plan.blockedReason, 'encrypted');
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label || '');
  };

  // Un fichier unique est lu avant de choisir la méthode : le contenu réel prime sur l’extension.
  let preloaded = null;
  if (list.length === 1) {
    const item = list[0];
    const bytes = await readItemBytes(item, (fraction) => report(0.12 * fraction, 'Lecture du fichier…'));
    preloaded = bytes;
    plan = planUniversalProtection([
      {
        name: item.name,
        size: bytes.byteLength,
        head: bytes.subarray(0, 1024),
        tail: bytes.subarray(Math.max(0, bytes.byteLength - 131072)),
      },
    ]);
    if (plan.blocked) throw err(plan.blockedReason, 'encrypted');
  }

  const readAll = async (from, to, label) => {
    const totalSize = list.reduce((sum, item) => sum + (Number(item.size) || item.bytes?.byteLength || 0), 0) || 1;
    let before = 0;
    const output = [];
    for (const item of list) {
      const itemSize = Number(item.size) || item.bytes?.byteLength || 0;
      report(from + (to - from) * (before / totalSize), label);
      const bytes = await readItemBytes(item, (fraction) => {
        report(from + (to - from) * ((before + Math.min(1, Math.max(0, fraction)) * itemSize) / totalSize), label);
      });
      output.push({ name: cleanFilename(item.name, 'fichier'), bytes, size: itemSize || bytes.byteLength });
      before += itemSize;
    }
    return output;
  };

  if (plan.method === 'pdf') {
    const item = list[0];
    const bytes = preloaded;
    if (!isPdfBytes(bytes)) throw err('Ce fichier n’est pas un PDF valide.', 'format');
    report(0.2, 'Chiffrement natif du PDF (AES-256)…');
    let protectedPdf;
    try {
      protectedPdf = await protectPdf(bytes, { userPassword: password, ownerPassword: password });
    } catch (error) {
      if (error?.code === 'encrypted') {
        throw err('Ce PDF est déjà protégé par mot de passe. Utilisez l’onglet Déverrouiller pour le restaurer.', 'encrypted');
      }
      throw error;
    }
    report(1, 'PDF protégé.');
    return protectedResult(plan, {
      bytes: protectedPdf.bytes,
      kind: 'pdf',
      method: 'pdf',
      methodLabel: PDF_METHOD,
      sourceNames: [item.name],
      sourceSize: bytes.byteLength,
      details: [
        `Pages : ${protectedPdf.pages}`,
        'Mot de passe d’ouverture (utilisateur) et mot de passe propriétaire identiques',
        'Impression et copie autorisées, modification du contenu interdite',
      ],
    });
  }

  if (plan.method === 'docx' || plan.method === 'xlsx') {
    const item = list[0];
    const bytes = preloaded;
    report(0.12, 'Vérification du format Office Open XML…');
    if (isOleBytes(bytes)) {
      throw err('Ce document est déjà protégé par mot de passe. Utilisez l’onglet Déverrouiller pour le restaurer.', 'encrypted');
    }
    const detectedKind = ooxmlKindFromBytes(bytes);
    if (!detectedKind || detectedKind !== plan.method) {
      throw err(
        plan.method === 'docx'
          ? 'Ce fichier n’est pas un document Word .docx valide. Vérifiez qu’il s’ouvre bien dans Word avant de le protéger.'
          : 'Ce fichier n’est pas un classeur Excel .xlsx valide. Vérifiez qu’il s’ouvre bien dans Excel avant de le protéger.',
        'format',
      );
    }
    const result = await encryptOoxml(bytes, {
      password,
      onProgress: (fraction, label) => report(0.12 + 0.86 * fraction, label),
    });
    report(1, 'Document protégé.');
    return protectedResult(plan, {
      bytes: result.bytes,
      kind: plan.method,
      method: 'ooxml',
      methodLabel: OOXML_ALGORITHM,
      sourceNames: [item.name],
      sourceSize: bytes.byteLength,
      details: [
        `Le document reste au format ${plan.method.toUpperCase()} (archive Open XML d’origine)`,
        'Chiffrement conteneur OLE Compound File + flux EncryptionInfo et EncryptedPackage',
        'Contrôle d’intégrité HMAC-SHA-512 inclus',
      ],
    });
  }

  if (plan.method === 'zip-existing') {
    const item = list[0];
    const bytes = preloaded;
    if (!isZipBytes(bytes)) throw err('Ce fichier n’est pas une archive ZIP valide.', 'format');
    report(0.12, 'Analyse de l’archive ZIP…');
    let info;
    try {
      info = await inspectZip(bytes);
    } catch (error) {
      if (error?.code) throw error;
      throw err('Cette archive ZIP est illisible ou endommagée.', 'format');
    }
    if (info.encrypted) {
      throw err('Cette archive ZIP est déjà protégée par mot de passe. Utilisez l’onglet Déverrouiller pour la restaurer.', 'encrypted');
    }
    if (!info.entries.some((entry) => !entry.directory)) throw err('Cette archive ZIP est vide.', 'empty');
    report(0.14, 'Extraction des fichiers de l’archive…');
    let entries;
    try {
      entries = await readZipEntries(bytes);
    } catch (error) {
      if (error?.code) throw error;
      throw err('Lecture de l’archive ZIP impossible.', 'format');
    }
    const zipBytes = await createEncryptedZipWithProgress(entries, password, (fraction, label) => {
      report(0.16 + 0.83 * fraction, label);
    });
    report(1, 'Archive protégée.');
    return protectedResult(plan, {
      bytes: zipBytes,
      kind: 'zip',
      method: 'zip-aes',
      methodLabel: ZIP_ALGORITHM,
      sourceNames: [item.name],
      sourceSize: bytes.byteLength,
      details: [
        `Fichiers dans l’archive : ${entries.length}`,
        'Chaque entrée est chiffrée indépendamment en AES-256 (WinZip AES)',
        'Les noms des entrées restent visibles dans le répertoire central de l’archive',
      ],
    });
  }

  // plan.method === 'zip-wrap' : un fichier non natif (image, autre) ou plusieurs fichiers.
  let files;
  if (preloaded) {
    report(0.12, 'Préparation de l’archive ZIP…');
    files = [{ name: cleanFilename(list[0].name, 'fichier'), bytes: preloaded, size: preloaded.byteLength }];
  } else {
    report(0, 'Lecture des fichiers…');
    files = await readAll(0, 0.12, 'Lecture des fichiers…');
  }
  const totalSize = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (totalSize <= 0) throw err('Les fichiers sélectionnés sont vides : rien à protéger.', 'empty');
  if (files.length > MAX_UNIVERSAL_FILES) throw err(`Maximum ${MAX_UNIVERSAL_FILES} fichiers à la fois.`, 'too-large');
  const zipBytes = await createEncryptedZipWithProgress(
    files.map((file) => ({ name: file.name, bytes: file.bytes })),
    password,
    (fraction, label) => report(0.12 + 0.87 * fraction, label),
  );
  report(1, 'Archive protégée.');
  const single = files.length === 1;
  return protectedResult(plan, {
    bytes: zipBytes,
    kind: 'zip',
    method: 'zip-aes',
    methodLabel: ZIP_ALGORITHM,
    sourceNames: files.map((file) => file.name),
    sourceSize: totalSize,
    details: [
      single
        ? 'Le fichier d’origine est conservé intact dans l’archive chiffrée'
        : `${files.length} fichiers d’origine conservés intacts dans une seule archive chiffrée`,
      'Chaque entrée est chiffrée en AES-256 (WinZip AES)',
      'Archive ouvrable avec 7-Zip, WinRAR et les outils prenant en charge WinZip AES',
    ],
  });
}

/* --------------------------- PDF : rôles et permissions ------------------- */

async function aes128CbcEncryptNoPadding(rawKey, iv, data) {
  const subtle = globalThis.crypto.subtle;
  const key = await subtle.importKey('raw', rawKey, { name: 'AES-CBC' }, false, ['encrypt']);
  const out = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, key, data));
  return out.subarray(0, out.length - 16);
}

function repeatBytes(unit, count) {
  const out = new Uint8Array(unit.length * count);
  for (let i = 0; i < count; i += 1) out.set(unit, i * unit.length);
  return out;
}

function pdfPasswordBytes(password) {
  return encoder.encode(String(password)).slice(0, 127);
}

/** ISO 32000-2, algorithme 2.B (révision 6) : hachage durci du mot de passe PDF. */
async function hashPdfRevision6(passwordBytes, salt, udata) {
  let k = sha256(concatBytes(passwordBytes, salt, udata));
  let count = 0;
  for (;;) {
    count += 1;
    const k1 = repeatBytes(concatBytes(passwordBytes, k, udata), 64);
    const e = await aes128CbcEncryptNoPadding(k.subarray(0, 16), k.subarray(16, 32), k1);
    let sum = 0;
    for (let i = 0; i < 16; i += 1) sum += e[i];
    const choice = sum % 3;
    k = choice === 0 ? sha256(e) : choice === 1 ? sha384(e) : sha512(e);
    // La spécification impose au moins 64 tours, puis s’arrête quand l’octet
    // final de E est inférieur ou égal à (nombre de tours - 32).
    if (count >= 64 && e[e.length - 1] <= count - 32) break;
  }
  return k.subarray(0, 32);
}

async function hashPdfRevision5(passwordBytes, salt, udata) {
  return sha256(concatBytes(passwordBytes, salt, udata)).subarray(0, 32);
}

async function findPdfPasswordRole(password, info) {
  if (!info || info.R < 5 || !info.O || !info.U || info.O.length < 48 || info.U.length < 48) return null;
  const passwordBytes = pdfPasswordBytes(password);
  const hashFn = info.R === 5 ? hashPdfRevision5 : hashPdfRevision6;
  const u = info.U.subarray(0, 48);
  const o = info.O.subarray(0, 48);
  // Propriétaire d’abord : si les deux mots de passe sont identiques, tous les droits sont accordés.
  const ownerHash = await hashFn(passwordBytes, o.subarray(32, 40), u);
  if (equalBytes(ownerHash, o.subarray(0, 32))) return 'owner';
  const userHash = await hashFn(passwordBytes, u.subarray(32, 40), new Uint8Array(0));
  if (equalBytes(userHash, u.subarray(0, 32))) return 'user';
  return null;
}

/* --- Révisions 2 à 4 : Standard Security Handler (MD5 + RC4, AES-128) --- */

const PDF_PASSWORD_PADDING = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function int32LE(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value | 0, true);
  return out;
}

function padPdfPasswordLegacy(passwordBytes) {
  const out = new Uint8Array(32);
  const used = Math.min(passwordBytes.length, 32);
  out.set(passwordBytes.subarray(0, used), 0);
  out.set(PDF_PASSWORD_PADDING.subarray(0, 32 - used), used);
  return out;
}

function rc4(key, data) {
  const state = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) state[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i += 1) {
    j = (j + state[i] + key[i % key.length]) & 0xff;
    const swap = state[i];
    state[i] = state[j];
    state[j] = swap;
  }
  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k += 1) {
    i = (i + 1) & 0xff;
    j = (j + state[i]) & 0xff;
    const swap = state[i];
    state[i] = state[j];
    state[j] = swap;
    out[k] = data[k] ^ state[(state[i] + state[j]) & 0xff];
  }
  return out;
}

function xorKey(key, value) {
  const out = new Uint8Array(key.length);
  for (let i = 0; i < key.length; i += 1) out[i] = key[i] ^ value;
  return out;
}

function legacyKeyLength(info) {
  if (info.R <= 2) return 5;
  const bits = Number(info.bits) || 40;
  return Math.max(5, Math.min(16, Math.floor(bits / 8)));
}

/** Algorithme 2 (ISO 32000-1) : clé de chiffrement à partir du mot de passe utilisateur. */
function legacyEncryptionKey(paddedPassword, info, keyLength) {
  const parts = [paddedPassword, info.O.subarray(0, 32), int32LE(info.P), info.ID0];
  if (info.R >= 4 && info.encryptMetadata === false) parts.push(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
  let digest = md5(concatBytes(...parts));
  if (info.R >= 3) {
    for (let i = 0; i < 50; i += 1) digest = md5(digest.subarray(0, keyLength));
  }
  return digest.subarray(0, keyLength);
}

/** Algorithmes 4 et 5 : validation de U à partir d’un mot de passe utilisateur complété. */
function legacyUserMatches(paddedPassword, info, keyLength) {
  const key = legacyEncryptionKey(paddedPassword, info, keyLength);
  const u = info.U.subarray(0, 32);
  if (info.R <= 2) {
    return equalBytes(rc4(key, PDF_PASSWORD_PADDING), u);
  }
  let value = md5(concatBytes(PDF_PASSWORD_PADDING, info.ID0));
  value = rc4(key, value);
  for (let i = 1; i <= 19; i += 1) value = rc4(xorKey(key, i), value);
  return equalBytes(value.subarray(0, 16), u.subarray(0, 16));
}

/** Algorithme 3 : clé RC4 dérivée du mot de passe propriétaire. */
function legacyOwnerKey(passwordBytes, info, keyLength) {
  let digest = md5(padPdfPasswordLegacy(passwordBytes));
  if (info.R >= 3) {
    for (let i = 0; i < 50; i += 1) digest = md5(digest);
  }
  return digest.subarray(0, keyLength);
}

/** Algorithmes 3 et 7 : vérifie si le mot de passe est propriétaire, puis utilisateur. */
function findPdfPasswordRoleLegacy(password, info) {
  if (!info || info.R < 2 || info.R > 4) return null;
  if (!info.O || !info.U || info.O.length < 32 || info.U.length < 32 || !info.ID0) return null;
  const keyLength = legacyKeyLength(info);
  const passwordBytes = encoder.encode(String(password)).slice(0, 32);

  // Propriétaire : on reconstruit le mot de passe utilisateur complété depuis O.
  const ownerKey = legacyOwnerKey(passwordBytes, info, keyLength);
  let paddedUser;
  if (info.R <= 2) {
    paddedUser = rc4(ownerKey, info.O.subarray(0, 32));
  } else {
    paddedUser = info.O.subarray(0, 32);
    for (let i = 19; i >= 0; i -= 1) paddedUser = rc4(xorKey(ownerKey, i), paddedUser);
  }
  if (legacyUserMatches(paddedUser, info, keyLength)) return 'owner';

  // Utilisateur : on complète le mot de passe saisi et on valide U.
  if (legacyUserMatches(padPdfPasswordLegacy(passwordBytes), info, keyLength)) return 'user';
  return null;
}

function readPermissionFlags(P) {
  const value = typeof P === 'number' ? P : 0;
  return {
    raw: value,
    printing: Boolean(value & 4),
    modifying: Boolean(value & 8),
    copying: Boolean(value & 16),
    annotating: Boolean(value & 32),
    fillingForms: Boolean(value & 256),
    accessibility: Boolean(value & 512),
    assembling: Boolean(value & 1024),
    highQualityPrinting: Boolean(value & 2048),
  };
}

/** Lit les informations de chiffrement d’un PDF sans le déchiffrer. */
export async function inspectPdfEncryption(input) {
  const bytes = toBytes(input);
  if (!isPdfBytes(bytes)) throw err('Ce fichier n’est pas un PDF valide.', 'format');
  const { PDFDocument, PDFName } = await loadPdfLib();
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw err('Ce PDF est illisible ou endommagé.', 'format');
  }
  const encryptRef = doc.context?.trailerInfo?.Encrypt;
  if (!encryptRef) return null;
  let encrypt;
  try {
    encrypt = doc.context.lookup(encryptRef);
  } catch {
    return null;
  }
  if (!encrypt || typeof encrypt.get !== 'function') return null;
  const get = (name) => {
    try {
      return doc.context.lookup(encrypt.get(PDFName.of(name)));
    } catch {
      return undefined;
    }
  };
  const num = (value) => {
    if (!value) return 0;
    if (typeof value.asNumber === 'function') return value.asNumber();
    if (typeof value.numberValue === 'number') return value.numberValue;
    return Number(value) || 0;
  };
  const rawBytes = (value) => {
    if (!value) return null;
    try {
      if (typeof value.asBytes === 'function') return toBytes(value.asBytes());
      if (typeof value.asString === 'function') return encoder.encode(value.asString());
    } catch {
      return null;
    }
    return null;
  };
  const filter = String(get('Filter')?.toString?.() || '').replace(/^\//, '');
  const V = num(get('V'));
  const R = num(get('R'));
  const P = num(get('P'));
  const encryptMetadataValue = get('EncryptMetadata');
  let encryptMetadata = true;
  if (encryptMetadataValue !== undefined) {
    if (typeof encryptMetadataValue.asBoolean === 'function') encryptMetadata = encryptMetadataValue.asBoolean();
    else encryptMetadata = String(encryptMetadataValue) !== 'false';
  }
  let ID0 = null;
  try {
    const idArray = doc.context.lookup(doc.context?.trailerInfo?.ID);
    if (idArray && typeof idArray.get === 'function' && idArray.size?.() > 0) {
      ID0 = rawBytes(doc.context.lookup(idArray.get(0)));
    }
  } catch {
    ID0 = null;
  }
  if (ID0 && ID0.length === 0) ID0 = null;
  return {
    filter,
    V,
    R,
    P,
    bits: num(get('Length')) || null,
    O: rawBytes(get('O')),
    U: rawBytes(get('U')),
    encryptMetadata,
    ID0,
    permissions: readPermissionFlags(P),
  };
}

async function checkPdfLoadsWithoutPassword(bytes) {
  const { PDFDocument } = await loadPdfLib();
  try {
    await PDFDocument.load(bytes, { updateMetadata: false });
    return true;
  } catch (error) {
    const message = String(error?.message || '');
    if (/encrypted|password/i.test(message)) return false;
    throw err('Ce PDF est illisible ou endommagé.', 'format');
  }
}

/** Déverrouille un PDF en respectant les permissions (rôle utilisateur / propriétaire). */
async function unlockPdfUniversal(input, { password, onProgress = null } = {}) {
  const bytes = toBytes(input);
  if (!isPdfBytes(bytes)) throw err('Ce fichier n’est pas un PDF valide.', 'format');
  if (typeof password !== 'string' || password.length === 0) {
    throw err('Saisissez le mot de passe du PDF.', 'password');
  }
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label);
  };
  report(0.05, 'Analyse du chiffrement PDF…');
  if (await checkPdfLoadsWithoutPassword(bytes)) {
    throw err('Ce PDF n’est pas protégé par un mot de passe d’ouverture : il n’y a rien à déverrouiller.', 'not-encrypted');
  }
  report(0.15, 'Lecture des permissions du PDF…');
  let info = null;
  try {
    info = await inspectPdfEncryption(bytes);
  } catch (error) {
    if (error?.code === 'format') throw error;
    info = null;
  }
  if (!info) throw err('Ce PDF est protégé mais ses paramètres de chiffrement sont illisibles.', 'format');
  if (info.filter && info.filter !== 'Standard') {
    throw err('Ce PDF utilise un chiffrement par certificat non pris en charge. Seul le chiffrement par mot de passe standard peut être déverrouillé ici.', 'unsupported');
  }

  let role = 'unknown';
  const permissions = info.permissions || readPermissionFlags(0);
  if (info.R >= 2 && info.R <= 4) {
    report(0.25, 'Vérification du rôle du mot de passe (utilisateur ou propriétaire)…');
    role = findPdfPasswordRoleLegacy(password, info) || '';
    if (!role) {
      throw err('Mot de passe incorrect. Vérifiez la casse et les accents, puis réessayez.', 'password');
    }
  } else if (info.R >= 5) {
    report(0.25, 'Vérification du rôle du mot de passe (utilisateur ou propriétaire)…');
    role = await findPdfPasswordRole(password, info);
    if (!role) {
      throw err('Mot de passe incorrect. Vérifiez la casse et les accents, puis réessayez.', 'password');
    }
  }
  if (role === 'user' && !permissions.modifying) {
    throw err(
      'Ce PDF autorise l’ouverture avec ce mot de passe mais interdit la modification de son contenu. Saisissez le mot de passe propriétaire pour retirer la protection.',
      'permission',
    );
  }

  report(0.35, 'Déchiffrement du PDF…');
  let unlocked;
  try {
    unlocked = await unlockPdf(bytes, { password });
  } catch (error) {
    if (error?.code === 'encrypted') {
      throw err('Ce PDF est déjà protégé par mot de passe. Utilisez l’onglet Déverrouiller pour le restaurer.', 'encrypted');
    }
    throw error;
  }
  report(1, 'PDF déverrouillé.');
  return {
    bytes: unlocked.bytes,
    pages: unlocked.pages,
    role,
    permissions,
    revision: info.R,
  };
}

/* ------------------------------ Déverrouillage ---------------------------- */

function detectUnlockTarget(bytes) {
  if (isSecureContainer(bytes)) return 'boussole';
  if (isPdfBytes(bytes)) return 'pdf';
  if (isOleCompound(bytes)) return 'ooxml-ole';
  if (isZipBytes(bytes)) return 'zip';
  return 'unknown';
}

/**
 * Déverrouille un PDF, un document Office chiffré, ou extrait une archive ZIP
 * protégée. Le mot de passe correct est exigé ; les permissions PDF sont respectées.
 * @param {{name: string, size?: number, bytes?: Uint8Array, stream?: Function, arrayBuffer?: Function}} item
 * @param {{password: string, onProgress?: (fraction: number, label: string) => void}} options
 */
export async function unlockUniversalFile(item, { password, onProgress = null } = {}) {
  if (!item) throw err('Ajoutez un fichier à déverrouiller.', 'empty');
  const name = cleanFilename(item.name, 'fichier');
  if (typeof password !== 'string' || password.length === 0) {
    throw err('Saisissez le mot de passe du fichier.', 'password');
  }
  const report = (fraction, label) => {
    if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, fraction)), label || '');
  };
  const size = Number(item.size) || item.bytes?.byteLength || 0;
  if (size > MAX_ARCHIVE_BYTES) throw err('Ce fichier dépasse la limite de 300 Mo.', 'too-large');
  report(0, 'Lecture du fichier…');
  const bytes = await readItemBytes(item, (f) => report(0.1 * f, 'Lecture du fichier…'));
  if (bytes.byteLength === 0) throw err('Ce fichier est vide.', 'empty');
  const target = detectUnlockTarget(bytes);

  if (target === 'boussole') {
    throw err(
      'Ce fichier est un coffre Boussole (.boussole), pas un fichier protégé au format standard. Utilisez l’outil « Unlock My File » de Boussole pour le restaurer.',
      'boussole',
    );
  }
  if (target === 'unknown') {
    throw err(
      'Format non reconnu. Cet outil déverrouille les PDF protégés, les documents Word/Excel chiffrés par Office et les archives ZIP protégées.',
      'format',
    );
  }

  if (target === 'pdf') {
    const result = await unlockPdfUniversal(bytes, {
      password,
      onProgress: (fraction, label) => report(0.1 + 0.9 * fraction, label),
    });
    report(1, 'PDF déverrouillé.');
    const roleLabel = result.role === 'owner'
      ? 'Mot de passe propriétaire reconnu : toutes les permissions sont accordées'
      : result.role === 'user'
        ? 'Mot de passe utilisateur reconnu : la modification est autorisée par les permissions du PDF'
        : 'Mot de passe accepté par le chiffrement PDF';
    return {
      bytes: result.bytes,
      name: nameForUnlock(name, 'pdf'),
      mime: mimeFor('pdf'),
      kind: 'pdf',
      pages: result.pages,
      sourceNames: [name],
      method: 'pdf',
      methodLabel: 'Déchiffrement PDF natif',
      formatLabel: 'PDF standard sans mot de passe',
      instructions: [
        'Le PDF obtenu s’ouvre directement dans Adobe Acrobat Reader et les lecteurs PDF habituels, sans mot de passe.',
        'Le contenu et les pages du document sont conservés.',
      ],
      notice: '',
      sourceSize: bytes.byteLength,
      details: [
        `Pages : ${result.pages}`,
        roleLabel,
        result.revision ? `Chiffrement d’origine : PDF révision ${result.revision}` : 'Chiffrement d’origine : PDF standard',
      ],
    };
  }

  if (target === 'ooxml-ole') {
    const result = await decryptOoxml(bytes, {
      password,
      onProgress: (fraction, label) => report(0.1 + 0.9 * fraction, label),
    });
    report(1, 'Document déverrouillé.');
    const kind = result.kind;
    return {
      bytes: result.bytes,
      name: nameForUnlock(name, kind),
      mime: mimeFor(kind),
      kind,
      sourceNames: [name],
      method: 'ooxml',
      methodLabel: 'Déchiffrement Microsoft Office Agile Encryption',
      formatLabel: `${kind.toUpperCase()} standard sans mot de passe`,
      instructions: [
        kind === 'docx'
          ? 'Le document obtenu s’ouvre directement dans Microsoft Word, sans mot de passe.'
          : 'Le classeur obtenu s’ouvre directement dans Microsoft Excel, sans mot de passe.',
        'Le contenu d’origine est restauré à l’identique (intégrité HMAC vérifiée).',
      ],
      notice: '',
      sourceSize: bytes.byteLength,
      details: [
        'Contrôle d’intégrité HMAC-SHA-512 vérifié',
        'Document Open XML (DOCX/XLSX) restauré',
      ],
    };
  }

  // target === 'zip'
  report(0.1, 'Analyse de l’archive ZIP…');
  let zipInfo = null;
  try {
    zipInfo = await inspectZip(bytes);
  } catch {
    zipInfo = null;
  }
  if (zipInfo && !zipInfo.encrypted) {
    if (ooxmlKindFromBytes(bytes)) {
      throw err(
        'Ce document Word/Excel Open XML n’est pas chiffré par mot de passe : il n’y a rien à déverrouiller.',
        'not-encrypted',
      );
    }
    throw err(
      'Cette archive ZIP n’est pas chiffrée par mot de passe : il n’y a rien à déverrouiller.',
      'not-encrypted',
    );
  }
  let zipResult;
  try {
    zipResult = await decryptZip(bytes, password, {
      onProgress: ({ done, total }) => {
        const fraction = total > 0 ? done / total : 0;
        report(0.12 + 0.68 * fraction, `Déchiffrement de l’archive ZIP (${done}/${total})…`);
      },
    });
  } catch (error) {
    if (error?.code) throw error;
    throw mapZipError(error);
  }
  const files = zipResult.files || [];
  if (!files.length) throw err('Cette archive ZIP ne contient aucun fichier.', 'empty');
  report(0.82, 'Extraction des fichiers déchiffrés…');
  if (files.length === 1) {
    let extracted;
    try {
      extracted = unzipSync(zipResult.bytes);
    } catch {
      throw err('L’archive ZIP déchiffrée est illisible.', 'format');
    }
    const names = Object.keys(extracted).filter((entry) => !entry.endsWith('/'));
    if (!names.length) throw err('Cette archive ZIP ne contient aucun fichier.', 'empty');
    const innerName = names[0];
    const data = extracted[innerName];
    const base = cleanFilename(innerName, 'fichier-deverrouille');
    report(1, 'Fichier extrait.');
    return {
      bytes: data,
      name: base,
      mime: 'application/octet-stream',
      kind: 'file',
      sourceNames: [name],
      method: 'zip-extract',
      methodLabel: 'Déchiffrement ZIP AES-256 + extraction du fichier unique',
      formatLabel: 'Fichier d’origine extrait de l’archive chiffrée',
      instructions: [
        `Le fichier « ${base} » a été extrait de l’archive chiffrée et restauré sans mot de passe.`,
        'Il s’ouvre directement dans son logiciel habituel, sans passer par Boussole.',
      ],
      notice: '',
      sourceSize: bytes.byteLength,
      details: [
        'Archive ZIP déchiffrée (AES-256 ou ZipCrypto)',
        'Un seul fichier contenu : il est extrait et livré tel quel',
        'Le nom du fichier est conservé',
      ],
    };
  }
  report(1, 'Archive déverrouillée.');
  return {
    bytes: zipResult.bytes,
    name: nameForUnlock(name, 'zip'),
    mime: mimeFor('zip'),
    kind: 'zip',
    sourceNames: files.map((file) => String(file.name || 'fichier')),
    method: 'zip',
    methodLabel: 'Déchiffrement ZIP AES-256',
    formatLabel: 'Archive ZIP standard sans mot de passe',
    instructions: [
      'L’archive obtenue est une archive ZIP standard, sans mot de passe.',
      'Ouvrez-la avec 7-Zip, WinRAR ou l’explorateur de fichiers pour retrouver tous les fichiers.',
    ],
    notice: '',
    sourceSize: bytes.byteLength,
    details: [
      `Fichiers extraits dans l’archive : ${files.length}`,
      'Archive ZIP non chiffrée, ouvrable partout',
    ],
  };
}
