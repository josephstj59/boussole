/* --------------------------------------------------------------------------
   Boussole — analyse audio locale : forme d’onde et détection des silences.
   Fonctions pures, sans Web Audio, faciles à tester.
-------------------------------------------------------------------------- */

/** Mélange plusieurs canaux en un seul signal mono. */
export function mixToMono(channels) {
  const list = (channels || []).filter(Boolean);
  if (!list.length) return new Float32Array(0);
  const length = list.reduce((min, channel) => Math.min(min, channel.length), list[0].length);
  if (list.length === 1) return Float32Array.from(list[0].subarray(0, length));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let c = 0; c < list.length; c += 1) sum += list[c][i] || 0;
    out[i] = sum / list.length;
  }
  return out;
}

/** Calcule les minima/maxima par tranche pour dessiner une forme d’onde. */
export function waveformPeaks(samples, buckets = 800) {
  const source = samples instanceof Float32Array ? samples : Float32Array.from(samples || []);
  const count = Math.max(1, Math.floor(buckets));
  if (!source.length) return Array.from({ length: count }, () => ({ min: 0, max: 0 }));
  const peaks = [];
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor((bucket * source.length) / count);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * source.length) / count));
    let min = 0;
    let max = 0;
    for (let i = start; i < end && i < source.length; i += 1) {
      const value = source[i];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    peaks.push({ min, max });
  }
  return peaks;
}

/** Niveau RMS en dBFS d’un segment. */
export function rmsDb(samples, start, end) {
  const from = Math.max(0, start);
  const to = Math.min(samples.length, end);
  if (to <= from) return -Infinity;
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / (to - from));
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

/**
 * Détecte les silences (en dBFS) d’un signal.
 * options: thresholdDb = -40, minDurationMs = 300, windowMs = 20.
 * Renvoie { segments: [{ start, end, duration }], totalSilence, ratio, peakDb }.
 */
export function detectSilences(samples, sampleRate, options = {}) {
  const source = samples instanceof Float32Array ? samples : Float32Array.from(samples || []);
  const rate = Number(sampleRate) || 0;
  if (!source.length || rate <= 0) return { segments: [], totalSilence: 0, ratio: 0, peakDb: -Infinity, duration: 0 };
  const thresholdDb = Number.isFinite(Number(options.thresholdDb)) ? Number(options.thresholdDb) : -40;
  const minDurationMs = Math.max(10, Number(options.minDurationMs) || 300);
  const windowMs = Math.max(5, Number(options.windowMs) || 20);
  const windowSamples = Math.max(1, Math.round((rate * windowMs) / 1000));
  const duration = source.length / rate;
  const segments = [];
  let currentStart = null;
  let totalSilence = 0;
  let peak = 0;

  for (let i = 0; i < source.length; i += 1) {
    const value = Math.abs(source[i]);
    if (value > peak) peak = value;
  }

  for (let start = 0; start < source.length; start += windowSamples) {
    const end = Math.min(source.length, start + windowSamples);
    const db = rmsDb(source, start, end);
    if (db <= thresholdDb) {
      if (currentStart === null) currentStart = start;
    } else if (currentStart !== null) {
      const segment = { start: currentStart / rate, end: start / rate };
      segment.duration = segment.end - segment.start;
      if (segment.duration * 1000 >= minDurationMs) {
        segments.push(segment);
        totalSilence += segment.duration;
      }
      currentStart = null;
    }
  }
  if (currentStart !== null) {
    const segment = { start: currentStart / rate, end: duration };
    segment.duration = segment.end - segment.start;
    if (segment.duration * 1000 >= minDurationMs) {
      segments.push(segment);
      totalSilence += segment.duration;
    }
  }
  return {
    segments,
    totalSilence,
    ratio: duration ? totalSilence / duration : 0,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    duration,
  };
}

export function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  const centis = Math.round((seconds - total) * 100);
  return `${minutes}:${String(secs).padStart(2, '0')}.${String(Math.min(99, centis)).padStart(2, '0')}`;
}
