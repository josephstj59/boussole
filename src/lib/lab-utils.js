/* Boussole — utilitaires partagés par les nouveaux outils locaux
   (images, médias, quotidien, développement, divertissement).
   Les fonctions marquées « navigateur » ne sont appelées que dans init(). */

import { downloadBlob } from './toolkit.js';

export const clamp = (value, min, max) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
};

export const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
};

/** Affiche un message d’état (succès, erreur ou neutre). */
export function setStatus(el, message, tone = '') {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

/* ------------------------------ Préférences ------------------------------ */

export const PREFS_PREFIX = 'boussole:lab:';

export function loadPrefs(key, fallback = null) {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function savePrefs(key, value) {
  try {
    globalThis.localStorage?.setItem(PREFS_PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearPrefs(key) {
  try {
    globalThis.localStorage?.removeItem(PREFS_PREFIX + key);
  } catch {
    /* stockage indisponible */
  }
}

/* ------------------------------ Hasard ----------------------------------- */

export function hashString(text) {
  let hash = 2166136261;
  const value = String(text ?? '');
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function mulberry32(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickWithRng(list, rng) {
  if (!list?.length) return undefined;
  return list[Math.floor(rng() * list.length) % list.length];
}

export function shuffleWithRng(list, rng) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export function secureRandomInt(max) {
  const limit = Math.max(1, Math.floor(Number(max) || 1));
  if (globalThis.crypto?.getRandomValues) {
    const buffer = new Uint32Array(1);
    const ceiling = Math.floor(0x100000000 / limit) * limit;
    let value = 0;
    do {
      globalThis.crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= ceiling);
    return value % limit;
  }
  return Math.floor(Math.random() * limit);
}

/* ------------------------------ Fichiers --------------------------------- */

export function safeBaseName(name, fallback = 'fichier') {
  const base = String(name || '')
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || fallback;
}

export function formatDurationText(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours) return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  if (minutes) return `${minutes} min ${String(secs).padStart(2, '0')} s`;
  return `${secs} s`;
}

/* ------------------------------ Images (navigateur) ---------------------- */

export function canvasToBlob(canvas, type = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Création du fichier image impossible.'))),
        type,
        quality,
      );
    } catch {
      reject(new Error('Ce navigateur ne peut pas exporter ce canevas (image trop grande ou origine non autorisée).'));
    }
  });
}

export async function downloadCanvas(canvas, filename, type = 'image/png', quality = 0.92) {
  const blob = await canvasToBlob(canvas, type, quality);
  downloadBlob(filename, blob);
  return blob;
}

/** Charge un fichier image dans un objet Image (URL temporaire libérée). */
export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Choisissez une image.'));
      return;
    }
    if (!/^image\//i.test(file.type || '') && !/\.(?:png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name || '')) {
      reject(new Error(`« ${file.name || 'fichier'} » n’est pas une image reconnue (PNG, JPG, WebP, GIF, AVIF).`));
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (!image.naturalWidth || !image.naturalHeight) {
        reject(new Error('Cette image est vide ou illisible.'));
        return;
      }
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`« ${file.name || 'image'} » n’a pas pu être décodée. Essayez un PNG, un JPEG ou un WebP.`));
    };
    image.src = url;
  });
}

/** Dessine une image dans un canevas, redimensionnée pour tenir dans maxDim. */
export function imageToCanvas(image, maxDim = 1600) {
  const sourceW = image.naturalWidth || image.width;
  const sourceH = image.naturalHeight || image.height;
  const scale = Math.min(1, maxDim / Math.max(sourceW, sourceH));
  const width = Math.max(1, Math.round(sourceW * scale));
  const height = Math.max(1, Math.round(sourceH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  return { canvas, ctx, width, height, scaled: scale < 1 };
}

/** Découpe un texte en lignes qui tiennent dans maxWidth. */
export function wrapTextLines(ctx, text, maxWidth) {
  const paragraphs = String(text ?? '').split(/\r?\n/);
  const lines = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** Découpe un mot trop long pour tenir dans maxWidth. */
export function wrapTextHard(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text ?? '').split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      let current = word;
      while (ctx.measureText(current).width > maxWidth && current.length > 1) {
        let cut = current.length - 1;
        while (cut > 1 && ctx.measureText(current.slice(0, cut)).width > maxWidth) cut -= 1;
        if (line) {
          lines.push(line);
          line = '';
        }
        lines.push(current.slice(0, cut));
        current = current.slice(cut);
      }
      const candidate = line ? `${line} ${current}` : current;
      if (ctx.measureText(candidate).width <= maxWidth || !line) line = candidate;
      else {
        lines.push(line);
        line = current;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}
