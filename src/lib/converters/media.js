/* Boussole — conversions audio et vidéo locales avec FFmpeg.wasm.
   Le moteur (environ 32 Mo) n’est jamais chargé sur les autres pages : il est
   téléchargé depuis jsDelivr au premier usage d’un outil audio/vidéo, puis
   réutilisé pour la session. Aucun fichier ne quitte le navigateur. */

import { ConversionError, baseName, extOf, output } from './core.js';

const CORE_VERSION = '0.12.10';
const CORE_JS_URL = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.js`;
const CORE_WASM_URL = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.wasm`;
const AUDIO_TARGETS = new Set(['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'opus']);
const VIDEO_TARGETS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'gif']);
const BITRATES = [128, 192, 256, 320];
const RESOLUTIONS = new Set(['original', '2160', '1440', '1080', '720', '480', '360']);
const FPS_VALUES = [10, 12, 15, 24];

/* -------------------------------------------------------------------------- */
/*  Options et construction des arguments FFmpeg (fonctions pures testables)  */
/* -------------------------------------------------------------------------- */

export function normalizeMediaOptions(spec, options = {}) {
  const rawBitrate = Number(options.bitrate);
  const bitrate = BITRATES.includes(rawBitrate) ? rawBitrate : 192;
  const rawResolution = options.resolution == null ? '' : String(options.resolution);
  const fallbackResolution = spec?.kind === 'audio' ? 'original' : '720';
  const resolution = RESOLUTIONS.has(rawResolution) ? rawResolution : fallbackResolution;
  const rawFps = Number(options.fps);
  const fps = FPS_VALUES.includes(rawFps) ? rawFps : 12;
  const keepMetadata = options.keepMetadata !== false && options.keepMetadata !== 'false' && options.keepMetadata !== '0';
  return { bitrate, resolution, fps, keepMetadata };
}

export function mediaOutputName(fileName, ext) {
  return `${baseName(fileName, 'media')}.${String(ext || 'bin').replace(/^\./, '')}`;
}

function audioCodecArgs(target, bitrate) {
  switch (target) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, '-ac', '2', '-id3v2_version', '3'];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', `${bitrate}k`, '-movflags', '+faststart'];
    case 'flac':
      return ['-c:a', 'flac', '-compression_level', '5'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-b:a', `${bitrate}k`];
    case 'aac':
      return ['-c:a', 'aac', '-b:a', `${bitrate}k`, '-f', 'adts'];
    case 'opus':
      // L’encodeur libopus de cette build WebAssembly s’interrompt sur les
      // sources stéréo (« frames left in the queue »). L’encodeur Opus natif
      // de FFmpeg, présent dans le cœur, produit un flux Ogg Opus valide.
      return ['-c:a', 'opus', '-strict', '-2', '-b:a', `${bitrate}k`, '-ar', '48000', '-f', 'opus'];
    default:
      return ['-c:a', 'aac', '-b:a', `${bitrate}k`];
  }
}

function heightScaleFilter(resolution) {
  // La hauteur est un plafond : on ne redimensionne jamais vers le haut et on
  // arrondit à une valeur paire pour les encodeurs 4:2:0.
  return `scale=-2:'trunc(min(ih,${resolution})/2)*2':flags=lanczos`;
}

function evenDimensionsFilter() {
  // Certains encodeurs 4:2:0 refusent une largeur ou une hauteur impaire.
  return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
}

function gifFilter(resolution, fps, withPalette = true) {
  const prefix = resolution === 'original' ? '' : `${heightScaleFilter(resolution)},`;
  const base = `${prefix}fps=${fps}`;
  if (!withPalette) return base;
  return `${base},split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;
}

/** Construit la liste d’arguments passée à ffmpeg.exec (sans -nostdin -y). */
export function buildConversionArgs(spec, { inputName, outputName, options = {}, simpleGif = false } = {}) {
  const target = String(spec?.to || '').toLowerCase();
  const kind = spec?.kind === 'audio' ? 'audio' : 'video';
  const { bitrate, resolution, fps, keepMetadata } = normalizeMediaOptions(spec, options);
  const metadataArgs = keepMetadata ? ['-map_metadata', '0'] : ['-map_metadata', '-1'];
  const args = ['-hide_banner', '-i', inputName];

  if (kind === 'audio' || AUDIO_TARGETS.has(target)) {
    args.push('-vn', '-sn', '-dn');
    args.push(...audioCodecArgs(target, bitrate));
    args.push(...metadataArgs, outputName);
    return args;
  }

  if (!VIDEO_TARGETS.has(target)) {
    throw new ConversionError(`Le format de sortie « ${target || 'inconnu'} » n’est pas pris en charge.`);
  }

  if (target === 'gif') {
    args.push('-an', '-sn', '-dn');
    if (simpleGif) {
      const filter = gifFilter(resolution, fps, false);
      if (filter) args.push('-vf', filter);
      args.push('-loop', '0', '-map_metadata', '-1', outputName);
      return args;
    }
    args.push(
      '-filter_complex', gifFilter(resolution, fps, true),
      '-loop', '0',
      '-map_metadata', '-1',
      outputName,
    );
    return args;
  }

  args.push('-sn', '-dn', '-map', '0:v:0', '-map', '0:a:0?');
  args.push('-vf', resolution !== 'original' ? heightScaleFilter(resolution) : evenDimensionsFilter());

  if (target === 'webm') {
    // VP8 (libvpx) plutôt que VP9 : dans la build WebAssembly single-thread de
    // FFmpeg 0.12.10, l’encodeur VP9 s’interrompt sur « memory access out of
    // bounds » dès les premières images. VP8 + Vorbis donne un WebM valide et
    // lisible dans tous les navigateurs récents, sans le défaut de libopus.
    args.push(
      '-c:v', 'libvpx', '-b:v', '0', '-crf', '30', '-deadline', 'good',
      '-cpu-used', '4', '-pix_fmt', 'yuv420p',
      '-c:a', 'libvorbis', '-b:a', `${bitrate}k`,
    );
  } else if (target === 'avi') {
    args.push('-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, '-ac', '2');
  } else {
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', `${bitrate}k`,
    );
    if (target === 'mp4' || target === 'mov') args.push('-movflags', '+faststart');
  }
  args.push(...metadataArgs, outputName);
  return args;
}

/* -------------------------------------------------------------------------- */
/*  Messages d’erreur                                                         */
/* -------------------------------------------------------------------------- */

const lastUsefulLine = (log) => {
  const lines = String(log || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^frame=|^size=|^video:|^Press \[q\]/i.test(line));
  return lines.length ? lines[lines.length - 1].slice(0, 180) : '';
};

export function friendlyMediaError(log, spec = {}) {
  const raw = String(log || '');
  const lower = raw.toLowerCase();
  const target = String(spec.to || '').toLowerCase();
  if (/out of memory|cannot enlarge memory|memory access out of bounds|runtimeerror: memory|oom/i.test(lower)) {
    return 'La mémoire du navigateur est insuffisante pour cette conversion. Réduisez la résolution, choisissez un débit plus bas ou utilisez un fichier plus court.';
  }
  if (/does not contain any stream|matches no streams|stream map .* matches no streams|output file .* does not contain/i.test(lower)) {
    return spec.kind === 'audio' || AUDIO_TARGETS.has(target)
      ? 'Ce fichier ne contient pas de piste audio exploitable. Vérifiez qu’il possède bien du son.'
      : 'Ce fichier ne contient pas de piste vidéo lisible. Vérifiez le fichier source.';
  }
  if (/invalid data found|could not find codec parameters|moov atom not found|unknown decoder|no decoder found|error opening input|invalid nal unit|truncated/i.test(lower)) {
    return 'Le fichier est illisible, incomplet ou endommagé. Le moteur n’a pas pu trouver de flux audio ou vidéo valide.';
  }
  if (/unknown encoder|encoder .* not found|not currently supported in container|could not write header|invalid argument|incorrect codec parameters/i.test(lower)) {
    return 'Le format ou les paramètres demandés ne sont pas pris en charge par le moteur de conversion. Essayez une autre résolution ou un autre format.';
  }
  if (/no such filter|filter .* not found|palettegen|paletteuse|error reinitializing filters|error initializing filter/i.test(lower)) {
    return 'Le filtre nécessaire à cette conversion (par exemple la palette GIF) n’est pas disponible dans ce navigateur.';
  }
  if (/permission denied|read-only file system|no space left/i.test(lower)) {
    return 'Le moteur n’a pas pu écrire le fichier converti dans sa mémoire temporaire. Rechargez la page puis réessayez.';
  }
  if (/aborted\(\)|runtimeerror/i.test(lower)) {
    return 'Le moteur de conversion s’est arrêté sur une erreur interne d’encodeur. Essayez un autre format de sortie ou des paramètres plus légers.';
  }
  if (/encoder\s*:\s*lavc/i.test(lower)) {
    return 'L’encodeur nécessaire au format demandé n’est pas disponible dans ce navigateur. Essayez un autre format de sortie.';
  }
  const detail = lastUsefulLine(raw);
  return detail
    ? `La conversion a échoué : ${detail}. Vérifiez le format du fichier et les paramètres choisis.`
    : 'La conversion a échoué. Vérifiez le format du fichier et les paramètres choisis.';
}

/* -------------------------------------------------------------------------- */
/*  Chargement paresseux et unique du moteur FFmpeg.wasm                      */
/* -------------------------------------------------------------------------- */

let enginePromise = null;
let engineReady = false;
let assetsPromise = null;
let currentLoadFraction = 0;
let loadListener = () => {};

const clamp01 = (value) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

function reportLoad(fraction) {
  currentLoadFraction = clamp01(fraction);
  try { loadListener(currentLoadFraction); } catch { /* le rendu ne doit pas bloquer */ }
}

async function fetchBlobWithProgress(url, mime, spanStart, spanEnd) {
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${url}`);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = new Uint8Array(await response.arrayBuffer());
    reportLoad(spanEnd);
    return URL.createObjectURL(new Blob([buffer], { type: mime }));
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      if (total > 0) reportLoad(spanStart + (spanEnd - spanStart) * Math.min(1, received / total));
    }
  }
  if (received === 0) throw new Error('Réponse vide du serveur de moteur.');
  reportLoad(spanEnd);
  return URL.createObjectURL(new Blob(chunks, { type: mime }));
}

async function getEngineAssets() {
  if (assetsPromise) return assetsPromise;
  assetsPromise = (async () => {
    const coreURL = await fetchBlobWithProgress(CORE_JS_URL, 'text/javascript', 0.02, 0.08);
    const wasmURL = await fetchBlobWithProgress(CORE_WASM_URL, 'application/wasm', 0.08, 0.95);
    return { coreURL, wasmURL };
  })().catch((error) => {
    assetsPromise = null;
    throw error;
  });
  return assetsPromise;
}

async function ensureEngine(onLoadFraction) {
  loadListener = typeof onLoadFraction === 'function' ? onLoadFraction : () => {};
  if (engineReady && enginePromise) {
    reportLoad(1);
    return enginePromise;
  }
  if (enginePromise) {
    reportLoad(currentLoadFraction || 0.5);
    return enginePromise;
  }
  currentLoadFraction = 0;
  enginePromise = (async () => {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined' || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') {
      throw new ConversionError('Ce navigateur ne prend pas en charge WebAssembly et les Web Workers, nécessaires à la conversion audio/vidéo. Utilisez une version récente de Chrome, Firefox, Edge ou Safari.');
    }
    let ffmpeg = null;
    try {
      const [{ FFmpeg }, assets] = await Promise.all([import('@ffmpeg/ffmpeg'), getEngineAssets()]);
      ffmpeg = new FFmpeg();
      ffmpeg.on('progress', ({ progress: value }) => {
        if (!activeJob) return;
        const p = Number(value);
        if (!Number.isFinite(p)) return;
        const mapped = 0.28 + clamp01(p) * 0.67;
        if (mapped <= activeJob.lastProgress) return;
        activeJob.lastProgress = mapped;
        activeJob.reportProgress(mapped);
      });
      ffmpeg.on('log', ({ message }) => {
        if (!activeJob) return;
        activeJob.logs.push(String(message ?? ''));
        if (activeJob.logs.length > 90) activeJob.logs.shift();
      });
      const classWorkerURL = new URL('./vendor/ffmpeg/worker.js', document.baseURI).href;
      await ffmpeg.load({ coreURL: assets.coreURL, wasmURL: assets.wasmURL, classWorkerURL });
      reportLoad(1);
      engineReady = true;
      return ffmpeg;
    } catch (error) {
      if (ffmpeg) {
        try { await Promise.resolve(ffmpeg.terminate()); } catch { /* ignoré */ }
      }
      if (error instanceof ConversionError) throw error;
      console.warn('Chargement FFmpeg.wasm impossible', error);
      throw new ConversionError('Le moteur audio/vidéo (FFmpeg.wasm, environ 30 Mo) n’a pas pu être chargé. Vérifiez votre connexion Internet puis réessayez : il est téléchargé uniquement au premier usage.');
    }
  })();
  try {
    return await enginePromise;
  } catch (error) {
    enginePromise = null;
    engineReady = false;
    throw error;
  }
}

async function resetEngine(ffmpeg) {
  enginePromise = null;
  engineReady = false;
  currentLoadFraction = 0;
  if (!ffmpeg) return;
  try { await Promise.resolve(ffmpeg.terminate()); } catch { /* ignoré */ }
}

/* -------------------------------------------------------------------------- */
/*  File d’attente : un seul traitement à la fois dans le moteur partagé      */
/* -------------------------------------------------------------------------- */

let queue = Promise.resolve();
let activeJob = null;

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

/* -------------------------------------------------------------------------- */
/*  Conversion                                                                */
/* -------------------------------------------------------------------------- */

async function runConversion(job) {
  const { spec, file, bytes, options = {} } = job || {};
  if (!spec || !file || !bytes) throw new ConversionError('Fichier ou conversion manquant.');
  const target = String(spec.to || '').toLowerCase();
  if (!AUDIO_TARGETS.has(target) && !VIDEO_TARGETS.has(target)) {
    throw new ConversionError(`Le format de sortie « ${target || 'inconnu'} » n’est pas pris en charge.`);
  }
  const progress = typeof job.progress === 'function' ? job.progress : () => {};
  let lastReported = -1;
  const report = (value) => {
    const next = clamp01(value);
    if (next < lastReported) return;
    lastReported = next;
    try { progress(next); } catch { /* ignoré */ }
  };

  report(0.01);
  const ffmpeg = await ensureEngine((fraction) => report(0.02 + clamp01(fraction) * 0.23));
  report(0.27);

  const inputExt = (extOf(file.name) || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  const inputName = `/input.${inputExt}`;
  const outputName = `/output.${target}`;
  const outputFileName = mediaOutputName(file.name, target);
  const jobState = { logs: [], reportProgress: report, lastProgress: 0 };
  const warnings = [];
  let wroteInput = false;
  let wroteOutput = false;
  let fatal = false;

  activeJob = jobState;
  try {
    // writeFile transfère le buffer au Worker (il devient détaché) : on envoie
    // une copie pour laisser les octets d’origine intacts (aperçu, erreurs…).
    await ffmpeg.writeFile(inputName, bytes.slice());
    wroteInput = true;
    report(0.29);

    jobState.logs = [];
    const args = buildConversionArgs(spec, { inputName, outputName, options });
    let code = await ffmpeg.exec(args);
    let usedFallbackGif = false;
    const currentLog = () => jobState.logs.join('\n');

    if (code !== 0 && target === 'gif' && spec.kind !== 'audio' && /palettegen|paletteuse|no such filter|filter|filtergraph/i.test(currentLog())) {
      // Palette impossible dans cette build : on réessaie sans palettegen.
      try { await ffmpeg.deleteFile(outputName); } catch { /* le fichier n’existe peut-être pas */ }
      jobState.logs = [];
      const simpleArgs = buildConversionArgs(spec, { inputName, outputName, options, simpleGif: true });
      code = await ffmpeg.exec(simpleArgs);
      usedFallbackGif = code === 0;
      if (usedFallbackGif) warnings.push('La palette GIF optimisée n’est pas disponible dans ce navigateur : le GIF a été créé avec une qualité de couleurs réduite.');
    }
    if (code !== 0) {
      const log = currentLog();
      fatal = true;
      throw new ConversionError(friendlyMediaError(log, spec));
    }
    report(0.95);

    let data;
    try {
      data = await ffmpeg.readFile(outputName);
    } catch {
      fatal = true;
      throw new ConversionError('Le moteur n’a produit aucun fichier lisible. Le format source ou les paramètres ne sont pas pris en charge.');
    }
    wroteOutput = true;
    const outBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (!outBytes.length) {
      throw new ConversionError('Le fichier converti est vide. Vérifiez que le fichier source contient bien une piste audio ou vidéo.');
    }

    const keepMetadata = normalizeMediaOptions(spec, options).keepMetadata;
    if (target === 'gif' && keepMetadata) warnings.push('Le format GIF ne conserve pas les métadonnées : elles ont été retirées.');
    if (keepMetadata && (target === 'wav' || target === 'aac')) {
      // Les conteneurs WAV/ADTS bruts ne transportent pas les métadonnées EXIF/ID3.
      warnings.push(`Le format ${target.toUpperCase()} ne conserve pas toutes les métadonnées d’origine.`);
    }
    report(1);
    return { outputs: [output(outputFileName, outBytes, target)], warnings };
  } catch (error) {
    if (error instanceof ConversionError) {
      if (fatal) await resetEngine(ffmpeg);
      throw error;
    }
    const log = jobState.logs.join('\n');
    console.warn('Erreur de conversion audio/vidéo', error);
    await resetEngine(ffmpeg);
    const lower = String(error?.message || '').toLowerCase();
    if (/worker|terminated|memory|abort|runtime|not loaded|failed to fetch/i.test(lower)) {
      throw new ConversionError(friendlyMediaError(`${log}\n${error.message || ''}`, spec));
    }
    throw new ConversionError(friendlyMediaError(log, spec));
  } finally {
    activeJob = null;
    try { if (wroteInput) await ffmpeg.deleteFile(inputName); } catch { /* ignoré */ }
    try { if (wroteOutput) await ffmpeg.deleteFile(outputName); } catch { /* ignoré */ }
  }
}

/**
 * Convertit un fichier audio ou vidéo avec FFmpeg.wasm.
 * @param {{ spec: object, file: File, bytes: Uint8Array, options?: object, progress?: (fraction: number) => void }} job
 * @returns {Promise<{ outputs: Array<{ name: string, bytes: Uint8Array, mime: string, ext: string }>, warnings: string[] }>}
 */
export function convertMedia(job) {
  // Les appels sont sérialisés : le moteur WASM possède un système de fichiers
  // unique, deux conversions simultanées écraseraient leurs fichiers temporaires.
  return enqueue(() => runConversion(job));
}

/* -------------------------------------------------------------------------- */
/*  Travaux personnalisés (outils audio/vidéo : vitesse, boucle, inversion…)  */
/* -------------------------------------------------------------------------- */

function friendlyCustomError(log, kind, target) {
  const lower = String(log || '').toLowerCase();
  if (/no such filter|filter .* not found|option .* not found|error initializing filter|failed to set value|undefined constant|invalid option/i.test(lower)) {
    return 'Ce réglage n’est pas pris en charge par le moteur audio/vidéo intégré. Essayez une autre valeur ou un autre format.';
  }
  return friendlyMediaError(log, { kind, to: target });
}

async function runCustomJob(job) {
  const { file, bytes, outputExt = 'bin', mime = 'application/octet-stream', buildArgs, progress: onProgress, kind = 'audio' } = job || {};
  if (!file || !bytes || typeof buildArgs !== 'function') throw new ConversionError('Fichier ou traitement manquant.');
  const progress = typeof onProgress === 'function' ? onProgress : () => {};
  let lastReported = -1;
  const report = (value) => {
    const next = clamp01(value);
    if (next < lastReported) return;
    lastReported = next;
    try { progress(next); } catch { /* ignoré */ }
  };

  report(0.01);
  const ffmpeg = await ensureEngine((fraction) => report(0.02 + clamp01(fraction) * 0.23));
  report(0.27);

  const inputExt = (extOf(file.name) || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  const cleanExt = String(outputExt).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 8) || 'bin';
  const inputName = `/input.${inputExt}`;
  const outputName = `/output.${cleanExt}`;
  const jobState = { logs: [], reportProgress: report, lastProgress: 0 };
  let wroteInput = false;
  let fatal = false;

  activeJob = jobState;
  try {
    await ffmpeg.writeFile(inputName, bytes.slice());
    wroteInput = true;
    report(0.29);
    jobState.logs = [];
    const args = buildArgs(inputName, outputName);
    const code = await ffmpeg.exec(args);
    const log = jobState.logs.join('\n');
    if (code !== 0) {
      fatal = true;
      const error = new ConversionError(friendlyCustomError(log, kind, cleanExt));
      error.engineLog = log;
      throw error;
    }
    report(0.95);
    let data;
    try {
      data = await ffmpeg.readFile(outputName);
    } catch {
      fatal = true;
      throw new ConversionError('Le moteur n’a produit aucun fichier lisible. Vérifiez le format du fichier et les réglages.');
    }
    const outBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (!outBytes.length) throw new ConversionError('Le fichier produit est vide. Vérifiez le fichier source et les réglages.');
    report(1);
    return { bytes: outBytes, mime, ext: cleanExt, name: `${baseName(file.name, 'media')}-boussole.${cleanExt}`, engineLog: log };
  } catch (error) {
    if (error instanceof ConversionError) {
      if (fatal) await resetEngine(ffmpeg);
      throw error;
    }
    const log = jobState.logs.join('\n');
    console.warn('Erreur de traitement audio/vidéo', error);
    await resetEngine(ffmpeg);
    const wrapped = new ConversionError(friendlyCustomError(`${log}\n${error?.message || ''}`, kind, cleanExt));
    wrapped.engineLog = log;
    throw wrapped;
  } finally {
    activeJob = null;
    try { if (wroteInput) await ffmpeg.deleteFile(inputName); } catch { /* ignoré */ }
    try { await ffmpeg.deleteFile(outputName); } catch { /* ignoré */ }
  }
}

/**
 * Exécute une commande FFmpeg.wasm personnalisée, sérialisée avec les conversions.
 * buildArgs(inputName, outputName) renvoie la liste complète des arguments.
 * @returns {Promise<{ bytes: Uint8Array, mime: string, ext: string, name: string, engineLog: string }>}
 */
export function runFfmpegJob(job) {
  return enqueue(() => runCustomJob(job));
}
