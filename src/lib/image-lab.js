/* Boussole — algorithmes d’image purs (testables sans navigateur) :
   texture sans raccord, anaglyphe 3D, trame demi-teinte, motifs, grille. */

import { clamp } from './lab-utils.js';

export function smoothstep(value) {
  const x = clamp(value, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Rend une image répétable sans raccord visible par recouvrement progressif
 * avec sa version décalée d’une demi-largeur et d’une demi-hauteur.
 * Renvoie un nouveau tableau RGBA de mêmes dimensions.
 */
export function makeSeamlessRGBA(source, width, height, { blend = 0.2 } = {}) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const src = source;
  const band = clamp(Number(blend) || 0.2, 0.02, 0.5);
  const weightAt = (t) => {
    const start = 0.25 - band / 2;
    const end = 0.25 + band / 2;
    if (t <= start || t >= 0.75 + band / 2) return 0;
    if (t < end) return smoothstep((t - start) / band);
    if (t <= 0.75 - band / 2) return 1;
    return 1 - smoothstep((t - (0.75 - band / 2)) / band);
  };

  const horizontal = new Uint8ClampedArray(w * h * 4);
  const halfW = Math.floor(w / 2);
  for (let x = 0; x < w; x += 1) {
    const weight = weightAt(x / w);
    const shiftedX = (x + halfW) % w;
    for (let y = 0; y < h; y += 1) {
      const base = (y * w + x) * 4;
      const shifted = (y * w + shiftedX) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        horizontal[base + channel] = src[base + channel] * weight + src[shifted + channel] * (1 - weight);
      }
    }
  }

  const out = new Uint8ClampedArray(w * h * 4);
  const halfH = Math.floor(h / 2);
  for (let y = 0; y < h; y += 1) {
    const weight = weightAt(y / h);
    const shiftedY = (y + halfH) % h;
    for (let x = 0; x < w; x += 1) {
      const base = (y * w + x) * 4;
      const shifted = (shiftedY * w + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        out[base + channel] = horizontal[base + channel] * weight + horizontal[shifted + channel] * (1 - weight);
      }
    }
  }
  return out;
}

/** Ajuste luminosité (−100 à 100) et contraste (−100 à 100) d’un tableau RGBA. */
export function adjustBrightnessContrast(source, brightness = 0, contrast = 0) {
  const shift = clamp(Number(brightness) || 0, -100, 100) * 2.55;
  const amount = clamp(Number(contrast) || 0, -100, 100);
  const factor = (259 * (amount + 255)) / (255 * (259 - amount));
  const out = new Uint8ClampedArray(source.length);
  for (let index = 0; index < source.length; index += 4) {
    out[index] = factor * (source[index] + shift - 128) + 128;
    out[index + 1] = factor * (source[index + 1] + shift - 128) + 128;
    out[index + 2] = factor * (source[index + 2] + shift - 128) + 128;
    out[index + 3] = source[index + 3];
  }
  return out;
}

/**
 * Anaglyphe rouge/cyan à partir d’une seule image.
 * mode : 'red-cyan' (rouge à gauche), 'cyan-red' (rouge à droite), 'mono' (luminance décalée).
 * relief : l’écart varie avec la luminance pour suggérer du relief.
 */
export function anaglyphRGBA(source, width, height, { shift = 8, mode = 'red-cyan', relief = false } = {}) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const amount = clamp(Math.round(Number(shift) || 0), 0, 60);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const base = (y * w + x) * 4;
      let localShift = amount;
      if (relief) {
        const lum = 0.299 * source[base] + 0.587 * source[base + 1] + 0.114 * source[base + 2];
        localShift = Math.round(amount * (0.35 + 0.65 * (lum / 255)));
      }
      const leftX = Math.min(w - 1, Math.max(0, x - localShift));
      const rightX = Math.min(w - 1, Math.max(0, x + localShift));
      const left = (y * w + leftX) * 4;
      const right = (y * w + rightX) * 4;
      let r;
      let g;
      let b;
      if (mode === 'cyan-red') {
        r = source[right];
        g = source[left + 1];
        b = source[left + 2];
      } else if (mode === 'mono') {
        const lumLeft = 0.299 * source[left] + 0.587 * source[left + 1] + 0.114 * source[left + 2];
        const lumRight = 0.299 * source[right] + 0.587 * source[right + 1] + 0.114 * source[right + 2];
        r = lumLeft;
        g = lumRight;
        b = lumRight;
      } else {
        r = source[left];
        g = source[right + 1];
        b = source[right + 2];
      }
      out[base] = r;
      out[base + 1] = g;
      out[base + 2] = b;
      out[base + 3] = 255;
    }
  }
  return out;
}

/** Rayon relatif d’un point de trame : 1 pour un ton sombre, 0 pour un ton clair. */
export function halftoneDotRadius(luminance, contrast = 1) {
  const value = clamp((clamp(Number(luminance) || 0, 0, 1) - 0.5) * clamp(Number(contrast) || 1, 0.3, 3) + 0.5, 0, 1);
  return Math.sqrt(1 - value);
}

/** Calcule la disposition d’une planche contact (grille, marges, cellules). */
export function computeGridLayout({ count = 0, columns = 4, cellWidth = 300, cellHeight = 220, gap = 12, padding = 20 } = {}) {
  const total = Math.max(0, Math.round(Number(count) || 0));
  const cols = clamp(Math.round(Number(columns) || 1), 1, 10);
  const cw = clamp(Math.round(Number(cellWidth) || 200), 40, 1400);
  const ch = clamp(Math.round(Number(cellHeight) || 200), 40, 1400);
  const spacing = clamp(Math.round(Number(gap) || 0), 0, 80);
  const pad = clamp(Math.round(Number(padding) || 0), 0, 120);
  const rows = total ? Math.ceil(total / cols) : 0;
  const width = pad * 2 + cols * cw + Math.max(0, cols - 1) * spacing;
  const height = pad * 2 + rows * ch + Math.max(0, rows - 1) * spacing;
  const cells = Array.from({ length: total }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return { index, x: pad + col * (cw + spacing), y: pad + row * (ch + spacing), w: cw, h: ch };
  });
  return { cols, rows, width, height, cells, gap: spacing, padding: pad };
}

export const PATTERN_TYPES = [
  { id: 'damier', label: 'Damier' },
  { id: 'rayures', label: 'Rayures verticales' },
  { id: 'diagonales', label: 'Rayures diagonales' },
  { id: 'pois', label: 'Petits pois' },
  { id: 'chevrons', label: 'Chevrons' },
  { id: 'vagues', label: 'Vagues' },
  { id: 'triangles', label: 'Triangles' },
  { id: 'grille', label: 'Grille' },
  { id: 'ecossais', label: 'Écossais' },
  { id: 'cibles', label: 'Cibles' },
];

const fract = (value) => value - Math.floor(value);
const wrap01 = (value) => fract(fract(value) + 1);

/**
 * Couleur d’un motif géométrique en coordonnées périodiques u, v ∈ [0,1[.
 * La fonction est périodique : un carreau se répète sans raccord.
 */
export function patternColorAt(type, u, v, paletteSize = 2) {
  const U = wrap01(u);
  const V = wrap01(v);
  let index = 0;
  switch (type) {
    case 'damier':
      index = (Math.floor(U * 4) + Math.floor(V * 4)) % 2;
      break;
    case 'rayures':
      index = Math.floor(U * 6) % 2;
      break;
    case 'diagonales':
      index = Math.floor(wrap01(U + V) * 4) % 2;
      break;
    case 'pois': {
      const n = 4;
      const x = U * n;
      const y = V * n;
      const row = Math.floor(y);
      const dx = fract(x + (row % 2 ? 0.5 : 0)) - 0.5;
      const dy = fract(y) - 0.5;
      index = dx * dx + dy * dy < 0.06 ? 1 : 0;
      break;
    }
    case 'chevrons': {
      const wave = wrap01(V * 3 + Math.abs(2 * U - 1) * 1.2);
      index = wave < 0.5 ? 1 : 0;
      break;
    }
    case 'vagues': {
      const wave = wrap01(V * 3 - 0.16 * Math.sin(2 * Math.PI * U));
      index = wave < 0.5 ? 1 : 0;
      break;
    }
    case 'triangles': {
      const column = Math.floor(U * 4);
      const row = Math.floor(V * 4);
      const fx = fract(U * 4);
      const fy = fract(V * 4);
      index = (column + row + (fx < fy ? 1 : 0)) % 2;
      break;
    }
    case 'grille': {
      index = fract(U * 6) < 0.14 || fract(V * 6) < 0.14 ? 1 : 0;
      break;
    }
    case 'ecossais': {
      const a = fract(U * 4) < 0.5;
      const b = fract(V * 4) < 0.5;
      index = a && b ? 2 : a || b ? 1 : 0;
      break;
    }
    case 'cibles': {
      const d = Math.hypot(U - 0.5, V - 0.5);
      index = Math.floor(d * 8) % 2;
      break;
    }
    default:
      index = Math.floor(U * 4) % 2;
  }
  const size = Math.max(1, Math.round(Number(paletteSize) || 2));
  return ((index % size) + size) % size;
}
