/* Boussole — moteur des convertisseurs d’archives et tableurs.
   ZIP, TAR, GZIP : JavaScript local. 7Z et RAR : WebAssembly local chargé à la
   demande. Toutes les archives sont contrôlées avant et pendant l’extraction. */

import {
  baseName, extOf, output, ConversionError,
} from './core.js';
import {
  ARCHIVE_LIMITS, ENCRYPTED_MESSAGE, checkEntriesLimits, gzipBytes, gunzipLimited,
  limitError, makeUniqueNamer, readZip, sanitizeArchivePath, writeZip,
} from './archive-utils.js';
import { createTar, looksLikeTar, parseTar } from './archive-tar.js';

const limitLevel = (value, fallback = 6) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(9, Math.round(number))) : fallback;
};

const stripArchiveSuffix = (name) => String(name || '').replace(/\.(tar\.gz|tgz|zip|rar|7z|tar|gz)$/i, '');
const archiveStem = (file, fallback = 'archive') => baseName(stripArchiveSuffix(file?.name || ''), fallback);

const lastSegment = (name) => String(name || '').replace(/\\/g, '/').split('/').pop() || 'fichier';

const gzInnerName = (inputName) => {
  const leaf = lastSegment(inputName);
  if (/\.tar\.gz$/i.test(leaf)) return leaf.replace(/\.gz$/i, '');
  if (/\.tgz$/i.test(leaf)) return leaf.replace(/\.tgz$/i, '.tar');
  if (/\.gz$/i.test(leaf)) return leaf.replace(/\.gz$/i, '');
  return `${leaf || 'fichier'}.out`;
};

async function getWasmBuffer(filename) {
  const isNode = typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node;
  if (isNode) {
    const fsSpecifier = 'node:fs/promises';
    const pathSpecifier = 'node:path';
    const fs = await import(/* @vite-ignore */ fsSpecifier);
    const path = await import(/* @vite-ignore */ pathSpecifier);
    const buffer = await fs.readFile(path.resolve(process.cwd(), 'public', 'vendor', filename));
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  }
  const base = (typeof document !== 'undefined' && document.baseURI) || (typeof location !== 'undefined' ? location.href : '');
  const url = new URL(`./vendor/${filename}`, base).href;
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new ConversionError('Le moteur local d’archives n’a pas pu être chargé. Vérifiez votre connexion puis réessayez.');
  }
  if (!response.ok) {
    throw new ConversionError(`Le moteur local d’archives est introuvable (erreur ${response.status}). Rechargez la page puis réessayez.`);
  }
  return response.arrayBuffer();
}

/* ------------------------------- ZIP / TAR / GZ -------------------------- */

function normalizeEntries(rawEntries, warnings, limits = ARCHIVE_LIMITS) {
  checkEntriesLimits(rawEntries, limits);
  const unique = makeUniqueNamer();
  let neutralized = 0;
  const entries = rawEntries.map((entry) => {
    const original = String(entry.name ?? '');
    const safe = sanitizeArchivePath(original, 'fichier');
    if (safe !== original.replace(/\\/g, '/').replace(/^\/+/, '')) neutralized += 1;
    const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []);
    return {
      name: unique(safe),
      bytes: data,
      mtime: entry.mtime instanceof Date && !Number.isNaN(entry.mtime.getTime()) ? entry.mtime : new Date(),
      mode: entry.mode ?? 0o644,
    };
  });
  if (neutralized) warnings.push(`${neutralized} chemin${neutralized > 1 ? 's' : ''} dangereux (../ ou absolu) neutralisé${neutralized > 1 ? 's' : ''}.`);
  checkEntriesLimits(entries, limits);
  return entries;
}

const uniqueWarnings = (...lists) => [...new Set(lists.flat().filter(Boolean))];

const entriesToOutputs = (entries) => entries.map((entry) => output(entry.name, entry.bytes, extOf(entry.name)));

/* ---------------------------------- 7Z ----------------------------------- */

let sevenZipFactoryPromise = null;
async function getSevenZipFactory() {
  if (!sevenZipFactoryPromise) {
    sevenZipFactoryPromise = (async () => {
      try {
        const module = await import('7z-wasm');
        const factory = module.default || module;
        if (typeof factory !== 'function') throw new Error('factory');
        return factory;
      } catch {
        throw new ConversionError('Le moteur 7-Zip local n’a pas pu être chargé. Rechargez la page puis réessayez.');
      }
    })();
  }
  return sevenZipFactoryPromise;
}

async function createSevenZipSession() {
  const [factory, wasmBinary] = await Promise.all([getSevenZipFactory(), getWasmBuffer('7zz.wasm')]);
  const logs = [];
  const pushLog = (line) => {
    logs.push(String(line));
    if (logs.length > 5000) logs.splice(0, 1500);
  };
  let mod;
  try {
    mod = await factory({ wasmBinary, print: pushLog, printErr: pushLog });
  } catch {
    throw new ConversionError('Impossible de démarrer le moteur 7-Zip local dans ce navigateur.');
  }
  return { mod, logs };
}

function runSevenZip(session, args) {
  session.logs.length = 0;
  // In Node, l’émulateur Emscripten écrit le code de sortie de 7-Zip dans
  // process.exitCode : on le restaure pour ne pas polluer le processus hôte.
  const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  const previousExitCode = isNode ? process.exitCode : undefined;
  try {
    const result = session.mod.callMain(args);
    return { ok: true, result, logs: session.logs.join('\n') };
  } catch (error) {
    const status = error?.status ?? error?.statusCode;
    if (status === 0) return { ok: true, logs: session.logs.join('\n') };
    return { ok: false, error, logs: session.logs.join('\n') };
  } finally {
    if (isNode) process.exitCode = previousExitCode;
  }
}

function sevenZipFailureMessage(logs) {
  const text = String(logs || '').toLowerCase();
  if (/wrong password|can not open encrypted|encrypted archive|enter password|password/i.test(text)) return ENCRYPTED_MESSAGE;
  if (/missing volume|multi-volume|next volume|volumes/i.test(text)) {
    return 'Cette archive 7Z fait partie d’un volume multiple : seules les archives en un seul fichier sont prises en charge.';
  }
  if (/is not archive|can not open the file as archive|unexpected end|headers error|data error|crc failed/i.test(text)) {
    return 'Archive 7Z illisible ou endommagée.';
  }
  return 'Impossible d’ouvrir cette archive 7Z : elle est peut-être chiffrée par mot de passe, endommagée ou utilise une méthode non prise en charge.';
}

function parseSevenZipListing(logs) {
  const lines = String(logs || '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^-{5,}\s*$/.test(line.trim()));
  if (start < 0) return [];
  const items = [];
  let current = {};
  const flush = () => {
    if (current.Path !== undefined) items.push(current);
    current = {};
  };
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) {
      flush();
      continue;
    }
    const eq = line.indexOf(' = ');
    if (eq > 0) {
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 3);
      current[key] = value;
    }
  }
  flush();
  return items.map((block) => {
    const path = block.Path ?? '';
    const attributes = block.Attributes ?? '';
    return {
      path,
      size: Number(block.Size) || 0,
      directory: /^D/.test(attributes) || path.endsWith('/') || path.endsWith('\\'),
      symlink: block['Symbolic Link'] !== undefined || /^l/.test(attributes),
      encrypted: block.Encrypted === '+',
    };
  });
}

function validateSevenZipItems(items, limits = ARCHIVE_LIMITS) {
  let count = 0;
  let total = 0;
  const names = [];
  for (const item of items) {
    if (item.directory || item.symlink) continue;
    if (item.encrypted) throw new ConversionError(ENCRYPTED_MESSAGE);
    if (item.size > limits.maxFileBytes) throw limitError(limits, 'file');
    total += item.size;
    if (total > limits.maxTotalBytes) throw limitError(limits, 'total');
    count += 1;
    if (count > limits.maxEntries) throw limitError(limits, 'entries');
    names.push(sanitizeArchivePath(item.path, 'fichier'));
  }
  return names;
}

function ensureFsDir(FS, dirPath) {
  if (!dirPath || dirPath === '/') return;
  const parts = dirPath.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current += `/${part}`;
    try { FS.mkdir(current); } catch { /* existe déjà */ }
  }
}

function walkFs(FS, root, limits = ARCHIVE_LIMITS) {
  const found = [];
  let total = 0;
  let visited = 0;
  const visit = (dir, prefix, depth) => {
    if (depth > 32) return;
    let names;
    try { names = FS.readdir(dir); } catch { return; }
    for (const name of names) {
      if (name === '.' || name === '..') continue;
      const full = dir === '/' ? `/${name}` : `${dir}/${name}`;
      let stat;
      try { stat = typeof FS.lstat === 'function' ? FS.lstat(full) : FS.stat(full); } catch { continue; }
      if (typeof FS.isLink === 'function' && FS.isLink(stat.mode)) continue;
      if (FS.isDir(stat.mode)) {
        visit(full, `${prefix}${name}/`, depth + 1);
        continue;
      }
      if (!FS.isFile(stat.mode)) continue;
      visited += 1;
      if (visited > limits.maxEntries) throw limitError(limits, 'entries');
      const size = Number(stat.size) || 0;
      if (size > limits.maxFileBytes) throw limitError(limits, 'file');
      total += size;
      if (total > limits.maxTotalBytes) throw limitError(limits, 'total');
      let mtime = new Date();
      if (stat.mtime instanceof Date && !Number.isNaN(stat.mtime.getTime())) mtime = stat.mtime;
      else if (Number.isFinite(stat.mtime)) mtime = new Date(stat.mtime * (stat.mtime < 1e11 ? 1000 : 1));
      found.push({ full, name: `${prefix}${name}`, size, mtime });
    }
  };
  visit(root, '', 0);
  return found;
}

function extractWithSevenZip(session, inputPath, outDir, limits, progress) {
  const listRun = runSevenZip(session, ['l', '-slt', '-p-', inputPath]);
  if (!listRun.ok) throw new ConversionError(sevenZipFailureMessage(listRun.logs));
  const volumeMatch = /^Volumes = (\d+)/m.exec(listRun.logs);
  if (volumeMatch && Number(volumeMatch[1]) > 1) {
    throw new ConversionError('Cette archive 7Z fait partie d’un volume multiple : seules les archives en un seul fichier sont prises en charge.');
  }
  const items = parseSevenZipListing(listRun.logs);
  const names = validateSevenZipItems(items, limits);
  if (!names.length) throw new ConversionError('Cette archive 7Z ne contient aucun fichier exploitable.');
  progress?.(0.45);

  let mkdirError = false;
  try { session.mod.FS.mkdir(outDir); } catch { mkdirError = true; }
  // Le dossier peut déjà exister (session neuve) : on continue.
  if (mkdirError) ensureFsDir(session.mod.FS, outDir);
  const extractRun = runSevenZip(session, ['x', '-y', '-bd', '-p-', inputPath, `-o${outDir}`]);
  if (!extractRun.ok) throw new ConversionError(sevenZipFailureMessage(extractRun.logs));
  progress?.(0.72);

  const files = walkFs(session.mod.FS, outDir, limits);
  if (!files.length) {
    if (/wrong password|encrypted|password/i.test(extractRun.logs)) throw new ConversionError(ENCRYPTED_MESSAGE);
    throw new ConversionError('Aucun fichier n’a pu être extrait de cette archive 7Z.');
  }
  const unique = makeUniqueNamer();
  let actualTotal = 0;
  let neutralized = 0;
  const entries = [];
  for (const file of files) {
    const safe = sanitizeArchivePath(file.name, 'fichier');
    const normalizedOriginal = file.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (safe !== normalizedOriginal) neutralized += 1;
    let data;
    try { data = session.mod.FS.readFile(file.full); } catch { throw new ConversionError(`Impossible de lire « ${safe} » après extraction 7Z.`); }
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length > limits.maxFileBytes) throw limitError(limits, 'file');
    actualTotal += bytes.length;
    if (actualTotal > limits.maxTotalBytes) throw limitError(limits, 'total');
    entries.push({ name: unique(safe), bytes, mtime: file.mtime, mode: 0o644 });
  }
  if (entries.length > limits.maxEntries) throw limitError(limits, 'entries');
  const warnings = [];
  if (neutralized) warnings.push(`${neutralized} chemin${neutralized > 1 ? 's' : ''} dangereux (../ ou absolu) neutralisé${neutralized > 1 ? 's' : ''}.`);
  const skippedLinks = items.filter((item) => item.symlink).length;
  if (skippedLinks) warnings.push(`${skippedLinks} lien${skippedLinks > 1 ? 's' : ''} symbolique${skippedLinks > 1 ? 's' : ''} ignoré${skippedLinks > 1 ? 's' : ''} par sécurité.`);
  return { entries, warnings };
}

async function extractSevenZip(bytes, limits, progress) {
  const session = await createSevenZipSession();
  progress?.(0.25);
  try {
    session.mod.FS.writeFile('/input.7z', bytes);
  } catch {
    throw new ConversionError('Impossible de charger l’archive 7Z dans le moteur local.');
  }
  return extractWithSevenZip(session, '/input.7z', '/out', limits, progress);
}

async function createSevenZip(entries, level, progress, keepMetadata = true) {
  const session = await createSevenZipSession();
  progress?.(0.3);
  const FS = session.mod.FS;
  ensureFsDir(FS, '/work');
  ensureFsDir(FS, '/work/stage');
  for (const entry of entries) {
    const safe = sanitizeArchivePath(entry.name, 'fichier');
    const dirIndex = safe.lastIndexOf('/');
    if (dirIndex > 0) ensureFsDir(FS, `/work/stage/${safe.slice(0, dirIndex)}`);
    const target = `/work/stage/${safe}`;
    try { FS.writeFile(target, entry.bytes); } catch { throw new ConversionError(`Impossible d’écrire « ${safe} » dans le moteur 7Z.`); }
    if (keepMetadata && entry.mtime) {
      const ms = entry.mtime instanceof Date ? entry.mtime.getTime() : Number(entry.mtime);
      if (Number.isFinite(ms)) { try { FS.utime(target, ms, ms); } catch { /* date ignorée */ } }
    }
  }
  try { FS.chdir('/work/stage'); } catch { /* cwd déjà utilisable */ }
  // « . » depuis le dossier de travail conserve l’arborescence complète.
  const run = runSevenZip(session, ['a', '-t7z', `-mx=${limitLevel(level)}`, '/work/out.7z', '.']);
  try { FS.chdir('/'); } catch { /* ignore */ }
  if (!run.ok) {
    const reason = sevenZipFailureMessage(run.logs);
    throw new ConversionError(`Création de l’archive 7Z impossible : ${reason}`);
  }
  let result;
  try { result = FS.readFile('/work/out.7z'); } catch { result = null; }
  if (!result || !result.length) throw new ConversionError('Création de l’archive 7Z impossible : le moteur n’a produit aucun fichier.');
  progress?.(0.85);
  return result instanceof Uint8Array ? result : new Uint8Array(result);
}

/* ---------------------------------- RAR ---------------------------------- */

function mapRarError(error) {
  if (error instanceof ConversionError) return error;
  const reason = error?.reason;
  const message = String(error?.message || '');
  if (reason === 'ERAR_MISSING_PASSWORD' || reason === 'ERAR_BAD_PASSWORD' || /password/i.test(message)) {
    return new ConversionError(ENCRYPTED_MESSAGE);
  }
  if (reason === 'ERAR_NO_MEMORY') return new ConversionError('Mémoire insuffisante pour décompresser cette archive RAR.');
  if (reason === 'ERAR_UNKNOWN_FORMAT' || reason === 'ERAR_BAD_ARCHIVE') {
    return new ConversionError('Archive RAR illisible ou endommagée.');
  }
  if (/volume|ERAR_EREAD|ERAR_BAD_DATA/i.test(`${reason || ''} ${message}`)) {
    return new ConversionError('Archive RAR incomplète, endommagée ou multi-volumes : seules les archives RAR en un seul fichier sont prises en charge.');
  }
  return new ConversionError(`Impossible de lire cette archive RAR : ${message || 'format non pris en charge ou archive endommagée'}.`);
}

async function extractRar(bytes, limits, progress) {
  let unrarModule;
  try {
    unrarModule = await import('node-unrar-js');
  } catch {
    throw new ConversionError('Le moteur RAR local n’a pas pu être chargé. Rechargez la page puis réessayez.');
  }
  const createExtractor = unrarModule.createExtractorFromData || unrarModule.default?.createExtractorFromData;
  if (typeof createExtractor !== 'function') throw new ConversionError('Le moteur RAR local est indisponible.');
  const wasmBinary = await getWasmBuffer('unrar.wasm');
  progress?.(0.22);
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

  try {
    const lister = await createExtractor({ data: data.slice(0), wasmBinary: wasmBinary.slice(0) });
    const list = lister.getFileList();
    const arcHeader = list.arcHeader;
    if (arcHeader?.flags?.headerEncrypted) throw new ConversionError(ENCRYPTED_MESSAGE);
    if (arcHeader?.flags?.volume) {
      throw new ConversionError('Cette archive RAR fait partie d’un volume multiple : seules les archives RAR en un seul fichier sont prises en charge.');
    }
    const headers = [...list.fileHeaders];
    const fileHeaders = [];
    let declaredTotal = 0;
    for (const header of headers) {
      if (header.flags?.directory) continue;
      if (header.flags?.encrypted) throw new ConversionError(ENCRYPTED_MESSAGE);
      const size = Number(header.unpSize) || 0;
      if (size > limits.maxFileBytes) throw limitError(limits, 'file');
      declaredTotal += size;
      if (declaredTotal > limits.maxTotalBytes) throw limitError(limits, 'total');
      fileHeaders.push(header);
      if (fileHeaders.length > limits.maxEntries) throw limitError(limits, 'entries');
    }
    if (!fileHeaders.length) throw new ConversionError('Cette archive RAR ne contient aucun fichier exploitable.');
    progress?.(0.42);

    const extractor = await createExtractor({ data: data.slice(0), wasmBinary: wasmBinary.slice(0) });
    const extraction = extractor.extract();
    const unique = makeUniqueNamer();
    const entries = [];
    let actualTotal = 0;
    for (const item of extraction.files) {
      const header = item.fileHeader;
      if (header.flags?.directory) continue;
      if (header.flags?.encrypted) throw new ConversionError(ENCRYPTED_MESSAGE);
      if (!item.extraction) throw new ConversionError(`Le fichier « ${header.name} » n’a pas pu être extrait de l’archive RAR.`);
      const content = item.extraction instanceof Uint8Array ? item.extraction : new Uint8Array(item.extraction);
      if (content.length > limits.maxFileBytes) throw limitError(limits, 'file');
      actualTotal += content.length;
      if (actualTotal > limits.maxTotalBytes) throw limitError(limits, 'total');
      const safe = sanitizeArchivePath(header.name, 'fichier');
      const date = header.time ? new Date(header.time) : new Date();
      entries.push({
        name: unique(safe),
        bytes: content,
        mtime: Number.isNaN(date.getTime()) ? new Date() : date,
        mode: 0o644,
      });
      if (entries.length > limits.maxEntries) throw limitError(limits, 'entries');
      progress?.(0.45 + 0.35 * Math.min(1, entries.length / fileHeaders.length));
    }
    if (!entries.length) throw new ConversionError('Aucun fichier n’a pu être extrait de cette archive RAR.');
    return { entries, warnings: [] };
  } catch (error) {
    throw mapRarError(error);
  }
}

/* ------------------------------ Tableurs XLS/XLSX ------------------------ */

const toUint8 = (value) => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(value || []);
};

async function convertSpreadsheet(spec, file, bytes, options, progress) {
  progress?.(0.1);
  let XLSX;
  try {
    XLSX = await import('xlsx');
  } catch {
    throw new ConversionError('La bibliothèque de lecture des classeurs Excel n’a pas pu être chargée.');
  }
  const toXls = spec.op === 'xlsx->xls';
  let workbook;
  try {
    workbook = XLSX.read(bytes, { type: 'array', cellDates: true, cellNF: true, cellText: true });
  } catch {
    throw new ConversionError(`Le classeur « ${file.name} » est illisible ou endommagé.`);
  }
  if (!workbook || !Array.isArray(workbook.SheetNames) || !workbook.SheetNames.length) {
    throw new ConversionError('Ce classeur ne contient aucune feuille de calcul.');
  }
  progress?.(0.45);
  const warnings = [];
  if (toXls) {
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      if (!sheet || !sheet['!ref']) continue;
      let range;
      try { range = XLSX.utils.decode_range(sheet['!ref']); } catch { continue; }
      if (range.e.r >= 65536 || range.e.c >= 256) {
        throw new ConversionError(`La feuille « ${name} » dépasse la limite Excel 97-2003 (65 536 lignes ou 256 colonnes) : conversion en .xls impossible sans perte.`);
      }
    }
  }
  if (options?.keepMetadata === false) {
    workbook.Props = {};
    workbook.Custprops = {};
  }
  let written;
  try {
    written = XLSX.write(workbook, {
      bookType: toXls ? 'biff8' : 'xlsx',
      type: 'array',
      cellDates: true,
      compression: true,
    });
  } catch (error) {
    throw new ConversionError(`Conversion du classeur impossible : ${error?.message || 'format non pris en charge'}.`);
  }
  const outBytes = toUint8(written);
  if (!outBytes.length) throw new ConversionError('La conversion du classeur n’a produit aucun fichier.');
  const isZip = outBytes[0] === 0x50 && outBytes[1] === 0x4b;
  const isOle = outBytes[0] === 0xd0 && outBytes[1] === 0xcf && outBytes[2] === 0x11 && outBytes[3] === 0xe0;
  if (toXls ? !isOle : !isZip) throw new ConversionError('Le fichier Excel produit est invalide : conversion interrompue.');
  if (toXls) warnings.push('Format Excel 97-2003 : limite de 65 536 lignes et 256 colonnes par feuille ; les fonctionnalités récentes peuvent être perdues.');
  progress?.(0.95);
  const ext = toXls ? 'xls' : 'xlsx';
  return { outputs: [output(`${baseName(file.name, 'classeur')}.${ext}`, outBytes, ext)], warnings };
}

/* --------------------------------- Dispatcher ---------------------------- */

const OP_BY_ID = {
  'rar-vers-zip': 'rar->zip',
  'zip-vers-7z': 'zip->7z',
  '7z-vers-zip': '7z->zip',
  'tar-vers-zip': 'tar->zip',
  'zip-vers-tar': 'zip->tar',
  'gz-vers-zip': 'gz->zip',
  'zip-vers-gz': 'zip->gz',
  'targz-vers-zip': 'targz->zip',
  'extract-7z': 'extract-7z',
  'extract-tar': 'extract-tar',
  'extract-gz': 'extract-gz',
  'extract-rar': 'extract-rar',
  'xls-vers-xlsx': 'xls->xlsx',
  'xlsx-vers-xls': 'xlsx->xls',
};

/**
 * Convertit une archive ou un classeur.
 * @param {{ spec: object, file: File, bytes: Uint8Array, options?: object, progress?: (value:number)=>void }} job
 */
export async function convertArchives(job) {
  const { spec, file, bytes, options = {} } = job;
  const progress = typeof job.progress === 'function' ? (value) => { try { job.progress(Math.max(0, Math.min(1, value))); } catch { /* ignore */ } } : null;
  const limits = ARCHIVE_LIMITS;
  const level = limitLevel(options.compression, 6);
  const keepMetadata = options.keepMetadata !== false;
  const op = spec?.op || OP_BY_ID[spec?.id];

  if (op === 'xls->xlsx' || op === 'xlsx->xls') {
    return convertSpreadsheet(spec, file, bytes, options, progress);
  }

  try {
    switch (op) {
      case 'rar->zip': {
        progress?.(0.08);
        const { entries: raw, warnings } = await extractRar(bytes, limits, (value) => progress?.(0.08 + value * 0.62));
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.78);
        const zip = await writeZip(entries, { level, keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.zip`, zip, 'zip')], warnings: uniqueWarnings(warnings) };
      }
      case 'extract-rar': {
        progress?.(0.08);
        const { entries: raw, warnings } = await extractRar(bytes, limits, (value) => progress?.(0.08 + value * 0.82));
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.98);
        return { outputs: entriesToOutputs(entries), warnings: uniqueWarnings(warnings) };
      }
      case '7z->zip': {
        progress?.(0.08);
        const { entries: raw, warnings } = await extractSevenZip(bytes, limits, (value) => progress?.(0.08 + value * 0.62));
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.78);
        const zip = await writeZip(entries, { level, keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.zip`, zip, 'zip')], warnings: uniqueWarnings(warnings) };
      }
      case 'extract-7z': {
        progress?.(0.08);
        const { entries: raw, warnings } = await extractSevenZip(bytes, limits, (value) => progress?.(0.08 + value * 0.82));
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.98);
        return { outputs: entriesToOutputs(entries), warnings: uniqueWarnings(warnings) };
      }
      case 'zip->7z': {
        progress?.(0.06);
        const { entries: raw, warnings } = await readZip(bytes, { limits, onProgress: (value) => progress?.(0.06 + value * 0.34) });
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.42);
        const archive = await createSevenZip(entries, level, (value) => progress?.(0.42 + value * 0.5), keepMetadata);
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.7z`, archive, '7z')], warnings: uniqueWarnings(warnings) };
      }
      case 'tar->zip': {
        progress?.(0.12);
        const parsed = parseTar(bytes, limits);
        const warnings = [...parsed.warnings];
        const entries = normalizeEntries(parsed.entries, warnings, limits);
        progress?.(0.55);
        const zip = await writeZip(entries, { level, keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.zip`, zip, 'zip')], warnings: uniqueWarnings(warnings) };
      }
      case 'extract-tar': {
        progress?.(0.12);
        const parsed = parseTar(bytes, limits);
        const warnings = [...parsed.warnings];
        const entries = normalizeEntries(parsed.entries, warnings, limits);
        progress?.(0.96);
        return { outputs: entriesToOutputs(entries), warnings: uniqueWarnings(warnings) };
      }
      case 'zip->tar': {
        progress?.(0.06);
        const { entries: raw, warnings } = await readZip(bytes, { limits, onProgress: (value) => progress?.(0.06 + value * 0.55) });
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.68);
        const tar = createTar(entries, { keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.tar`, tar, 'tar')], warnings: uniqueWarnings(warnings) };
      }
      case 'gz->zip': {
        progress?.(0.1);
        const inner = gunzipLimited(bytes, limits);
        progress?.(0.42);
        let rawEntries;
        let warnings = [];
        if (looksLikeTar(inner)) {
          const parsed = parseTar(inner, limits);
          rawEntries = parsed.entries;
          warnings = parsed.warnings;
        } else {
          rawEntries = [{ name: gzInnerName(file.name), bytes: inner, mtime: new Date(), mode: 0o644 }];
        }
        const entries = normalizeEntries(rawEntries, warnings, limits);
        progress?.(0.62);
        const zip = await writeZip(entries, { level, keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.zip`, zip, 'zip')], warnings: uniqueWarnings(warnings) };
      }
      case 'targz->zip': {
        progress?.(0.1);
        const inner = gunzipLimited(bytes, limits);
        progress?.(0.4);
        if (!looksLikeTar(inner)) throw new ConversionError('Ce fichier .tar.gz ne contient pas d’archive TAR lisible après décompression.');
        const parsed = parseTar(inner, limits);
        const warnings = [...parsed.warnings];
        const entries = normalizeEntries(parsed.entries, warnings, limits);
        progress?.(0.62);
        const zip = await writeZip(entries, { level, keepMetadata });
        progress?.(0.98);
        return { outputs: [output(`${archiveStem(file, 'archive')}.zip`, zip, 'zip')], warnings: uniqueWarnings(warnings) };
      }
      case 'zip->gz': {
        progress?.(0.06);
        const { entries: raw, warnings } = await readZip(bytes, { limits, onProgress: (value) => progress?.(0.06 + value * 0.48) });
        const entries = normalizeEntries(raw, warnings, limits);
        progress?.(0.6);
        if (entries.length === 1) {
          const gz = await gzipBytes(entries[0].bytes, level);
          const leaf = lastSegment(entries[0].name);
          const outName = /\.gz$/i.test(leaf) ? leaf : `${leaf}.gz`;
          progress?.(0.98);
          return { outputs: [output(sanitizeArchivePath(outName, 'fichier.gz'), gz, 'gz')], warnings: uniqueWarnings(warnings) };
        }
        const tar = createTar(entries, { keepMetadata });
        progress?.(0.72);
        const gz = await gzipBytes(tar, level);
        const outName = `${archiveStem(file, 'archive')}.tar.gz`;
        progress?.(0.98);
        return {
          outputs: [output(outName, gz, 'gz')],
          warnings: uniqueWarnings(warnings, ['L’archive ZIP contient plusieurs fichiers : GZIP ne gérant qu’un seul flux, la sortie est une archive TAR.GZ contenant tous les fichiers.']),
        };
      }
      case 'extract-gz': {
        progress?.(0.1);
        const inner = gunzipLimited(bytes, limits);
        progress?.(0.45);
        if (looksLikeTar(inner)) {
          const parsed = parseTar(inner, limits);
          const warnings = [...parsed.warnings];
          const entries = normalizeEntries(parsed.entries, warnings, limits);
          progress?.(0.96);
          return { outputs: entriesToOutputs(entries), warnings: uniqueWarnings(warnings) };
        }
        const name = sanitizeArchivePath(gzInnerName(file.name), 'fichier');
        progress?.(0.96);
        return { outputs: [output(name, inner, extOf(name))], warnings: [] };
      }
      default:
        throw new ConversionError('Convertisseur d’archive inconnu.');
    }
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError(error?.message || 'Le traitement de l’archive a échoué.');
  } finally {
    progress?.(1);
  }
}

export const archiveInternals = {
  extractSevenZip, createSevenZip, extractRar, parseSevenZipListing, validateSevenZipItems,
  parseTar, createTar, looksLikeTar, gunzipLimited, sanitizeArchivePath, readZip, writeZip,
};
