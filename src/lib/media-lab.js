/* Boussole — logique pure des outils audio/vidéo locaux (FFmpeg.wasm + canvas).
   Construit les filtres et arguments ; aucun accès réseau. */

import { clamp, round } from './lab-utils.js';

/* ================================ Audio ================================== */

/** Chaîne de filtres atempo pour un facteur de 0,25× à 4× (sans changer la hauteur). */
export function atempoChain(factor) {
  let remaining = clamp(Number(factor) || 1, 0.25, 4);
  if (Math.abs(remaining - 1) < 0.001) return '';
  const parts = [];
  while (remaining > 2) {
    parts.push('atempo=2');
    remaining /= 2;
  }
  while (remaining < 0.5) {
    parts.push('atempo=0.5');
    remaining /= 0.5;
  }
  parts.push(`atempo=${round(remaining, 4)}`);
  return parts.join(',');
}

/** Filtre de changement de vitesse. keepPitch=false reproduit l’effet « bande » (hauteur modifiée). */
export function speedAudioFilter({ speed = 1, keepPitch = true } = {}) {
  const factor = clamp(Number(speed) || 1, 0.25, 4);
  if (Math.abs(factor - 1) < 0.001) return '';
  if (keepPitch) return atempoChain(factor);
  return `aresample=48000,asetrate=${Math.round(48000 * factor)},aresample=48000`;
}

/** Filtre de changement de hauteur (demi-tons de −12 à +12), durée conservée. */
export function pitchAudioFilter(semitones = 0) {
  const amount = clamp(Number(semitones) || 0, -12, 12);
  if (Math.abs(amount) < 0.01) return '';
  const factor = 2 ** (amount / 12);
  return `aresample=48000,asetrate=${Math.round(48000 * factor)},atempo=${round(1 / factor, 5)}`;
}

export const EQ_BANDS = [
  { freq: 60, label: '60 Hz', hint: 'Sub-basses' },
  { freq: 230, label: '230 Hz', hint: 'Basses' },
  { freq: 910, label: '910 Hz', hint: 'Médiums' },
  { freq: 3600, label: '3,6 kHz', hint: 'Présence' },
  { freq: 14000, label: '14 kHz', hint: 'Aigus' },
];

export const EQ_PRESETS = {
  flat: { label: 'Plat (0 dB partout)', gains: [0, 0, 0, 0, 0] },
  bass: { label: 'Basses renforcées', gains: [9, 6, 0, 0, 1] },
  voice: { label: 'Voix / podcast', gains: [-2, 1, 4, 5, 2] },
  treble: { label: 'Aigus', gains: [0, 0, 1, 4, 7] },
  loudness: { label: 'Loudness (V) léger', gains: [4, 2, -1, 2, 4] },
  rock: { label: 'Rock', gains: [6, 3, -2, 3, 5] },
  warm: { label: 'Chaleureux', gains: [5, 4, 1, -1, -2] },
};

export function equalizerFilter(bands = []) {
  const parts = [];
  EQ_BANDS.forEach((band, index) => {
    const gain = clamp(Number(bands[index]) || 0, -12, 12);
    if (Math.abs(gain) < 0.01) return;
    parts.push(`equalizer=f=${band.freq}:t=q:w=1:g=${round(gain, 1)}`);
  });
  return parts.join(',');
}

export function bassBoostFilter({ gain = 8, freq = 100 } = {}) {
  const decibels = clamp(Number(gain) || 0, 0, 24);
  const frequency = clamp(Number(freq) || 100, 40, 300);
  if (decibels <= 0) return '';
  return `bass=g=${round(decibels, 1)}:f=${Math.round(frequency)}:w=0.7`;
}

/** Arguments complets pour un traitement audio vers MP3 (FFmpeg.wasm). */
export function audioProcessArgs(inputName, outputName, filter, { bitrate = 192 } = {}) {
  const args = ['-hide_banner', '-i', inputName];
  if (filter) args.push('-af', filter);
  args.push('-vn', '-sn', '-dn', '-c:a', 'libmp3lame', '-b:a', `${clamp(Math.round(Number(bitrate) || 192), 64, 320)}k`, '-ac', '2', '-id3v2_version', '3', outputName);
  return args;
}

/* ================================ Vidéo ================================== */

/** Inversion d’une vidéo (et de son audio si demandé). */
export function videoReverseArgs(inputName, outputName, { withAudio = true } = {}) {
  const args = ['-hide_banner', '-i', inputName, '-vf', 'reverse'];
  if (withAudio) args.push('-af', 'areverse');
  else args.push('-an');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
  if (withAudio) args.push('-c:a', 'aac', '-b:a', '128k');
  args.push('-movflags', '+faststart', outputName);
  return args;
}

/** Boucle par répétition rapide (copie des flux) ou aller-retour (palindrome). */
export function videoLoopArgs(inputName, outputName, { mode = 'repeat', loops = 2, withAudio = true } = {}) {
  const count = clamp(Math.round(Number(loops) || 2), 2, 8);
  if (mode === 'palindrome') {
    const args = ['-hide_banner', '-i', inputName];
    const filter = withAudio
      ? '[0:v]split[v1][v2];[v2]reverse[v2r];[v1][v2r]concat=n=2:v=1:a=0[v];[0:a]asplit[a1][a2];[a2]areverse[a2r];[a1][a2r]concat=n=2:v=0:a=1[a]'
      : '[0:v]split[v1][v2];[v2]reverse[v2r];[v1][v2r]concat=n=2:v=1:a=0[v]';
    args.push('-filter_complex', filter, '-map', '[v]');
    if (withAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '128k');
    else args.push('-an');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputName);
    return args;
  }
  return ['-hide_banner', '-stream_loop', String(count - 1), '-i', inputName, '-c', 'copy', outputName];
}

/** Variante réencodée de la répétition (si la copie directe échoue selon le conteneur). */
export function videoLoopReencodeArgs(inputName, outputName, { loops = 2 } = {}) {
  const count = clamp(Math.round(Number(loops) || 2), 2, 8);
  return [
    '-hide_banner', '-stream_loop', String(count - 1), '-i', inputName,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputName,
  ];
}

/** Calcule les instants à extraire d’une vidéo (sans dépasser maxFrames). */
export function planFrameTimestamps(duration, { mode = 'interval', interval = 2, timestamp = 0, start = 0, end = 0, maxFrames = 12 } = {}) {
  const total = Number(duration);
  if (!Number.isFinite(total) || total <= 0) throw new Error('Durée de vidéo inconnue : chargez une vidéo lisible.');
  const limit = clamp(Math.round(Number(maxFrames) || 12), 1, 40);
  const safeMax = Math.max(0, total - 0.05);
  if (mode === 'single') {
    return [round(clamp(Number(timestamp) || 0, 0, safeMax), 3)];
  }
  const step = Math.max(0.1, Number(interval) || 2);
  const from = clamp(Number(start) || 0, 0, safeMax);
  const to = Number(end) > 0 ? clamp(Number(end), from, total) : total;
  const times = [];
  for (let time = from; time < to - 0.01 && times.length < limit; time += step) {
    times.push(round(Math.min(time, safeMax), 3));
  }
  if (!times.length) times.push(from);
  return times;
}

export function frameLabel(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60);
  const secs = Math.floor(value % 60);
  const tenths = Math.floor((value - Math.floor(value)) * 10);
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/** Estimation de la nouvelle durée d’un audio après changement de vitesse. */
export function estimateSpeedDuration(durationSeconds, speed) {
  const factor = clamp(Number(speed) || 1, 0.25, 4);
  if (!Number.isFinite(Number(durationSeconds)) || durationSeconds <= 0) return 0;
  return durationSeconds / factor;
}
