/* Boussole — utilitaires d’archives : limites anti-bombe, chemins sûrs,
   lecture/écriture ZIP, GZIP borné et fabrication d’entrées. */

import { Gunzip, gzipSync, zipSync } from 'fflate';
import { ConversionError } from './core.js';

export const ARCHIVE_LIMITS = {
  maxEntries: 2000,
  maxTotalBytes: 300 * 1024 * 1024,
  maxFileBytes: 200 * 1024 * 1024,
};

const MB = 1024 * 1024;
const sizeLabel = (bytes) => (bytes >= MB ? `${Math.round(bytes / MB)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`);

export const ENCRYPTED_MESSAGE = 'Cette archive est chiffrée par mot de passe : la conversion n’est pas prise en charge dans le navigateur.';

export const limitError = (limits, kind = 'total') => {
  if (kind === 'entries') {
    return new ConversionError(`Cette archive contient plus de ${limits.maxEntries} fichiers : extraction refusée pour protéger la mémoire du navigateur.`);
  }
  if (kind === 'file') {
    return new ConversionError(`Un fichier de l’archive dépasse la limite de ${sizeLabel(limits.maxFileBytes)} une fois décompressé : extraction refusée.`);
  }
  return new ConversionError(`Le contenu décompressé dépasse la limite de ${sizeLabel(limits.maxTotalBytes)} : extraction refusée (protection contre les bombes de décompression).`);
};

/** Neutralise chemins absolus, lecteurs Windows, segments « .. » et caractères de contrôle. */
export function sanitizeArchivePath(input, fallback = 'fichier') {
  let raw = String(input ?? '').replace(/\\/g, '/').replace(/\u0000/g, '');
  raw = raw.replace(/^[a-zA-Z]:/, '').replace(/^\/+/, '');
  const parts = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length) parts.pop();
      continue;
    }
    const clean = part.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!clean) continue;
    parts.push(clean.slice(0, 180));
  }
  return parts.join('/') || fallback;
}

const pathWasUnsafe = (original, sanitized) => {
  const raw = String(original ?? '').replace(/\\/g, '/');
  return raw !== sanitized || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.split('/').includes('..');
};

/** Garantit un nom unique dans une archive (insensible à la casse). */
export function makeUniqueNamer() {
  const used = new Set();
  return (name) => {
    let candidate = name;
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      const slash = candidate.lastIndexOf('/');
      const dir = slash >= 0 ? candidate.slice(0, slash + 1) : '';
      const file = candidate.slice(dir.length);
      const dot = file.lastIndexOf('.');
      const stem = dot > 0 ? file.slice(0, dot) : file;
      const ext = dot > 0 ? file.slice(dot) : '';
      candidate = `${dir}${stem} (${counter})${ext}`;
      counter += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

export function concatChunks(chunks, total) {
  const size = total ?? chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function checkEntriesLimits(entries, limits = ARCHIVE_LIMITS) {
  if (!entries.length) throw new ConversionError('Cette archive ne contient aucun fichier à convertir.');
  if (entries.length > limits.maxEntries) throw limitError(limits, 'entries');
  let total = 0;
  for (const entry of entries) {
    const size = entry.bytes?.length || 0;
    if (size > limits.maxFileBytes) throw limitError(limits, 'file');
    total += size;
    if (total > limits.maxTotalBytes) throw limitError(limits, 'total');
  }
}

/**
 * Lit une archive ZIP avec vérification des tailles déclarées puis plafond
 * pendant le flux de décompression (protection réelle contre les bombes ZIP).
 */
export async function readZip(bytes, { limits = ARCHIVE_LIMITS, onProgress } = {}) {
  const { ZipReader, Uint8ArrayReader } = await import('@zip.js/zip.js');
  let reader;
  try {
    reader = new ZipReader(new Uint8ArrayReader(bytes));
  } catch {
    throw new ConversionError('Archive ZIP illisible ou endommagée.');
  }
  try {
    let rawEntries;
    try {
      // Les noms sont validés puis neutralisés par sanitizeArchivePath : aucun
      // accès au système de fichiers réel n’est effectué avec ces chemins.
      rawEntries = await reader.getEntries({ filenameValidation: 'tolerant' });
    } catch {
      throw new ConversionError('Archive ZIP illisible ou endommagée.');
    }
    const files = rawEntries.filter((entry) => !entry.directory);
    if (!files.length) throw new ConversionError('Cette archive ZIP est vide.');
    if (files.length > limits.maxEntries) throw limitError(limits, 'entries');

    const warnings = [];
    let skippedLinks = 0;
    let neutralizedPaths = 0;
    let declaredTotal = 0;
    const candidates = [];
    for (const entry of files) {
      if (entry.symlink) {
        skippedLinks += 1;
        continue;
      }
      if (entry.encrypted) throw new ConversionError(ENCRYPTED_MESSAGE);
      const safe = sanitizeArchivePath(entry.filename);
      if (!safe) continue;
      if (pathWasUnsafe(entry.filename, safe)) neutralizedPaths += 1;
      const declared = Number.isFinite(entry.uncompressedSize) ? entry.uncompressedSize : 0;
      if (declared > limits.maxFileBytes) throw limitError(limits, 'file');
      declaredTotal += declared;
      if (declaredTotal > limits.maxTotalBytes) throw limitError(limits, 'total');
      candidates.push({ entry, safe, truncated: entry.encrypted });
    }
    if (!candidates.length) throw new ConversionError('Cette archive ne contient aucun fichier exploitable.');

    const unique = makeUniqueNamer();
    const entries = [];
    let total = 0;
    for (let index = 0; index < candidates.length; index += 1) {
      const { entry, safe } = candidates[index];
      const chunks = [];
      let count = 0;
      try {
        await entry.getData(new WritableStream({
          write(chunk) {
            const part = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
            count += part.length;
            total += part.length;
            if (count > limits.maxFileBytes) throw limitError(limits, 'file');
            if (total > limits.maxTotalBytes) throw limitError(limits, 'total');
            chunks.push(part.slice());
          },
        }), { checkSignature: true });
      } catch (error) {
        if (error instanceof ConversionError) throw error;
        const message = String(error?.message || '');
        if (/password|encrypt/i.test(message)) throw new ConversionError(ENCRYPTED_MESSAGE);
        throw new ConversionError(`Impossible de lire « ${safe} » dans l’archive ZIP : fichier endommagé, chiffré ou méthode de compression non prise en charge.`);
      }
      entries.push({
        name: unique(safe),
        bytes: concatChunks(chunks, count),
        mtime: entry.lastModDate instanceof Date && !Number.isNaN(entry.lastModDate.getTime()) ? entry.lastModDate : new Date(),
        mode: 0o644,
      });
      onProgress?.((index + 1) / candidates.length);
    }
    if (skippedLinks) warnings.push(`${skippedLinks} lien${skippedLinks > 1 ? 's' : ''} symbolique${skippedLinks > 1 ? 's' : ''} ignoré${skippedLinks > 1 ? 's' : ''} par sécurité.`);
    if (neutralizedPaths) warnings.push(`${neutralizedPaths} chemin${neutralizedPaths > 1 ? 's' : ''} dangereux (../ ou absolu) neutralisé${neutralizedPaths > 1 ? 's' : ''}.`);
    return { entries, warnings };
  } finally {
    try { await reader.close(); } catch { /* ignore */ }
  }
}

/** Écrit une archive ZIP avec fflate ; les dates d’origine ne sont gardées que si demandé. */
export async function writeZip(entries, { level = 6, keepMetadata = true } = {}) {
  const safeLevel = Math.max(0, Math.min(9, Number.isFinite(Number(level)) ? Math.round(Number(level)) : 6));
  const unique = makeUniqueNamer();
  const zippable = {};
  for (const entry of entries || []) {
    const name = unique(sanitizeArchivePath(entry.name));
    const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []);
    const attrs = { level: safeLevel };
    if (keepMetadata && entry.mtime) {
      const mtime = entry.mtime instanceof Date ? entry.mtime : new Date(entry.mtime);
      if (!Number.isNaN(mtime.getTime())) attrs.mtime = mtime;
    }
    zippable[name] = [data, attrs];
  }
  const keys = Object.keys(zippable);
  if (!keys.length) throw new ConversionError('Aucun fichier à placer dans l’archive ZIP.');
  try {
    return zipSync(zippable, { level: safeLevel });
  } catch (error) {
    throw new ConversionError(`Création de l’archive ZIP impossible : ${error?.message || 'mémoire insuffisante ou fichier invalide'}.`);
  }
}

/** Décompresse un flux GZIP en mémoire avec plafond de sortie. */
export function gunzipLimited(bytes, limits = ARCHIVE_LIMITS) {
  const chunks = [];
  let total = 0;
  let failure = null;
  const stream = new Gunzip((chunk) => {
    const part = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    total += part.length;
    if (total > limits.maxTotalBytes) {
      failure = limitError(limits, 'total');
      throw failure;
    }
    chunks.push(part.slice());
  });
  try {
    const step = 64 * 1024;
    for (let offset = 0; offset < bytes.length; offset += step) {
      const end = Math.min(bytes.length, offset + step);
      stream.push(bytes.subarray(offset, end), end >= bytes.length);
      if (failure) throw failure;
    }
    if (!bytes.length) stream.push(new Uint8Array(0), true);
  } catch (error) {
    if (failure) throw failure;
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Fichier GZIP illisible ou endommagé.');
  }
  if (failure) throw failure;
  return concatChunks(chunks, total);
}

export async function gzipBytes(bytes, level = 6) {
  const safeLevel = Math.max(0, Math.min(9, Number.isFinite(Number(level)) ? Math.round(Number(level)) : 6));
  try {
    return gzipSync(bytes, { level: safeLevel });
  } catch (error) {
    throw new ConversionError(`Compression GZIP impossible : ${error?.message || 'mémoire insuffisante'}.`);
  }
}
