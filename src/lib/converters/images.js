/* Boussole — moteur de conversion d’images.
   Décodage local (Canvas, TIFF via UTIF, HEIC via libheif, AVIF via WebAssembly,
   ICO via analyseur intégré) et encodage PNG/JPG/WebP/AVIF/ICO.
   Aucun fichier n’est envoyé sur le réseau : seuls les modules WASM statiques
   du site sont chargés à la demande. */

import {
  ConversionError, baseName, fromBase64, toBase64, decodeText, encodeText, detectFormat,
  crc32, mimeFor, output,
} from './core.js';

const MAX_SIDE = 12000;
const MAX_PIXELS = 40_000_000;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const report = (fn, value) => {
  if (typeof fn !== 'function') return;
  try { fn(clamp(value, 0, 1)); } catch { /* l’interface ne doit jamais casser la conversion */ }
};

const keepMetadataWanted = (options = {}) => {
  const value = options.keepMetadata;
  return !(value === false || value === 0 || value === 'false' || value === 'strip' || value === '0');
};
const positiveInt = (value) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const qualityFraction = (options = {}) => clamp((Number(options.quality) || 90) / 100, 0.1, 1);
const exactArrayBuffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const ascii = (bytes, offset, length) => {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) out += String.fromCharCode(bytes[offset + i]);
  return out;
};
const startsWith = (bytes, signature, offset = 0) => {
  if (!bytes || bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) if (bytes[offset + i] !== signature[i]) return false;
  return true;
};

/* ==========================================================================
   Contrôles de dimensions (avant décodage quand c’est possible)
   ========================================================================== */

export function parseSvgSize(text) {
  const tagMatch = /<svg\b[^>]*>/i.exec(String(text || ''));
  const tag = tagMatch ? tagMatch[0] : '';
  const attr = (name) => {
    const match = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag);
    return match ? match[1].trim() : '';
  };
  const toPx = (raw) => {
    const match = /^([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in)?$/i.exec(raw || '');
    if (!match) return 0;
    const value = Number(match[1]);
    const unit = (match[2] || 'px').toLowerCase();
    const factor = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[unit] || 1;
    return value * factor;
  };
  let width = toPx(attr('width'));
  let height = toPx(attr('height'));
  let vbW = 0;
  let vbH = 0;
  const vb = attr('viewBox');
  if (vb) {
    const parts = vb.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      vbW = parts[2];
      vbH = parts[3];
    }
  }
  if (!width && !height && vbW && vbH) {
    width = vbW;
    height = vbH;
  } else if (width && !height) {
    height = vbW && vbH ? (width * vbH) / vbW : width;
  } else if (!width && height) {
    width = vbW && vbH ? (height * vbW) / vbH : height;
  } else if (!width && !height) {
    width = 1024;
    height = 1024;
  }
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

/** Lit les dimensions d’un en-tête binaire sans décoder les pixels. */
export function inspectDimensions(bytes, family) {
  try {
    const b = bytes;
    if (family === 'image:png') {
      if (b.length < 24 || !startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return null;
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return { width: dv.getUint32(16), height: dv.getUint32(20) };
    }
    if (family === 'image:gif') {
      if (b.length < 10) return null;
      return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
    }
    if (family === 'image:bmp') {
      if (b.length < 26) return null;
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return { width: Math.abs(dv.getInt32(18, true)), height: Math.abs(dv.getInt32(22, true)) };
    }
    if (family === 'image:jpg') {
      if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
      let i = 2;
      while (i + 4 <= b.length) {
        if (b[i] !== 0xff) { i += 1; continue; }
        while (i < b.length && b[i] === 0xff) i += 1;
        if (i >= b.length) break;
        const marker = b[i];
        i += 1;
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (marker === 0xd9 || marker === 0xda) break;
        if (i + 2 > b.length) break;
        const size = (b[i] << 8) | b[i + 1];
        if (size < 2) break;
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof && i + 7 <= b.length) {
          return { height: (b[i + 3] << 8) | b[i + 4], width: (b[i + 5] << 8) | b[i + 6] };
        }
        i += size;
      }
      return null;
    }
    if (family === 'image:webp') {
      if (b.length < 30 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
      const kind = ascii(b, 12, 4);
      if (kind === 'VP8X') {
        const w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
        const h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
        return { width: w, height: h };
      }
      if (kind === 'VP8 ') {
        if (b.length < 30) return null;
        return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
      }
      if (kind === 'VP8L') {
        if (b.length < 25 || b[20] !== 0x2f) return null;
        const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      return null;
    }
    if (family === 'image:ico') {
      if (b.length < 6) return null;
      const count = b[4] | (b[5] << 8);
      let width = 0;
      let height = 0;
      for (let i = 0; i < count; i += 1) {
        const off = 6 + i * 16;
        if (off + 16 > b.length) break;
        const w = b[off] || 256;
        const h = b[off + 1] || 256;
        if (w * h > width * height) { width = w; height = h; }
      }
      return width ? { width, height } : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function assertDimensions(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new ConversionError('L’image a des dimensions invalides ou nulles.');
  }
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new ConversionError(
      `Image trop grande (${Math.round(width)} × ${Math.round(height)} px). La limite est de ${MAX_SIDE} px par côté et ${MAX_PIXELS / 1_000_000} mégapixels pour rester dans la mémoire du navigateur.`,
    );
  }
}

export function fitSize(width, height, options = {}) {
  let w = Math.max(1, Math.round(width));
  let h = Math.max(1, Math.round(height));
  const maxW = positiveInt(options.maxWidth);
  const maxH = positiveInt(options.maxHeight);
  const upscale = options.upscale === true || options.upscale === 'true';
  let scale = 1;
  if (maxW || maxH) {
    if (upscale) {
      if (maxW && maxH) scale = Math.min(maxW / w, maxH / h);
      else if (maxW) scale = maxW / w;
      else scale = maxH / h;
    } else {
      if (maxW) scale = Math.min(scale, maxW / w);
      if (maxH) scale = Math.min(scale, maxH / h);
    }
  }
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
    throw new ConversionError(
      `Les dimensions demandées (${w} × ${h} px) dépassent la limite de ${MAX_SIDE} px par côté et ${MAX_PIXELS / 1_000_000} mégapixels.`,
    );
  }
  return { width: w, height: h };
}

/* ==========================================================================
   WASM locaux (AVIF) et formats binaires
   ========================================================================== */

const wasmCache = new Map();
async function loadWasmModule(file) {
  if (!wasmCache.has(file)) {
    const promise = (async () => {
      const url = new URL(`./vendor/${file}`, document.baseURI).href;
      let response;
      try {
        response = await fetch(url);
      } catch {
        throw new ConversionError('Le module WebAssembly AVIF n’a pas pu être téléchargé. Vérifiez votre connexion puis réessayez.');
      }
      if (!response.ok) throw new ConversionError(`Le module WebAssembly AVIF est introuvable (${response.status}).`);
      try {
        return await WebAssembly.compile(await response.arrayBuffer());
      } catch {
        throw new ConversionError('Le module WebAssembly AVIF est illisible ou corrompu.');
      }
    })();
    wasmCache.set(file, promise);
    promise.catch(() => wasmCache.delete(file));
  }
  return wasmCache.get(file);
}

async function decodeAvifWithWasm(bytes) {
  const { init, default: decode } = await import('@jsquash/avif/decode.js');
  await init(await loadWasmModule('avif_dec.wasm'));
  const imageData = await decode(exactArrayBuffer(bytes));
  if (!imageData || !imageData.width || !imageData.height) throw new Error('empty');
  return imageData;
}

async function encodeAvif(canvas, quality) {
  const { init, default: encode } = await import('@jsquash/avif/encode.js');
  await init(await loadWasmModule('avif_enc.wasm'));
  const ctx = canvas.getContext('2d');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let buffer;
  try {
    buffer = await encode(imageData, { quality: Math.round(quality * 100), speed: 6 });
  } catch {
    throw new ConversionError('L’encodage AVIF a échoué dans ce navigateur. Réessayez avec une image plus petite ou choisissez JPG ou WebP.');
  }
  if (!buffer || buffer.byteLength < 16) throw new ConversionError('L’encodage AVIF n’a produit aucun fichier.');
  return new Uint8Array(buffer);
}

/* ------------------------------- ICO ------------------------------------- */

/** Construit un fichier ICO contenant une image PNG (une seule taille). */
export function buildIco(pngBytes, size) {
  const png = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
  const dim = clamp(Math.round(Number(size) || 32), 1, 256);
  const header = new Uint8Array(22);
  const view = new DataView(header.buffer);
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 1, true);
  header[6] = dim >= 256 ? 0 : dim;
  header[7] = dim >= 256 ? 0 : dim;
  header[8] = 0;
  header[9] = 0;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, png.length, true);
  view.setUint32(18, 22, true);
  const out = new Uint8Array(22 + png.length);
  out.set(header, 0);
  out.set(png, 22);
  return out;
}

export function readIcoEntries(bytes) {
  const b = bytes;
  if (b.length < 6) throw new ConversionError('Icône ICO illisible : en-tête incomplet.');
  const reserved = b[0] | (b[1] << 8);
  const type = b[2] | (b[3] << 8);
  const count = b[4] | (b[5] << 8);
  if (reserved !== 0 || type !== 1) throw new ConversionError('Ce fichier n’est pas une icône ICO valide.');
  if (count < 1 || count > 256 || b.length < 6 + count * 16) throw new ConversionError('Icône ICO illisible : répertoire d’images invalide.');
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const width = b[off] || 256;
    const height = b[off + 1] || 256;
    const bpp = b[off + 6] | (b[off + 7] << 8);
    const size = (b[off + 8] | (b[off + 9] << 8) | (b[off + 10] << 16) | (b[off + 11] << 24)) >>> 0;
    const offset = (b[off + 12] | (b[off + 13] << 8) | (b[off + 14] << 16) | (b[off + 15] << 24)) >>> 0;
    if (!size || offset < 6 + count * 16 || offset + size > b.length) {
      throw new ConversionError('Icône ICO illisible : une image pointe hors du fichier.');
    }
    entries.push({ width, height, bpp, size, offset, index: i });
  }
  return entries;
}

function parseIcoDibToCanvas(payload) {
  if (payload.length < 40) throw new ConversionError('Image ICO BMP illisible.');
  const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const headerSize = dv.getInt32(0, true);
  if (headerSize < 40 || headerSize > payload.length) throw new ConversionError('Image ICO BMP illisible (en-tête invalide).');
  const width = Math.abs(dv.getInt32(4, true));
  const rawHeight = Math.abs(dv.getInt32(8, true));
  const height = Math.max(1, Math.round(rawHeight / 2));
  const bpp = dv.getUint16(14, true);
  const compression = dv.getUint32(16, true);
  const colorsUsed = dv.getUint32(32, true);
  if (!width || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new ConversionError('Image ICO trop grande ou dimensions invalides.');
  }
  if (![1, 4, 8, 24, 32].includes(bpp)) throw new ConversionError(`Icône ICO non prise en charge (${bpp} bits par pixel).`);
  if (![0, 3].includes(compression)) throw new ConversionError('Icône ICO compressée non prise en charge.');
  const masksSize = compression === 3 ? 12 : 0;
  const paletteCount = bpp <= 8 ? (colorsUsed || 1 << bpp) : 0;
  if (paletteCount > 256) throw new ConversionError('Palette ICO invalide.');
  const paletteOffset = headerSize + masksSize;
  const pixelOffset = paletteOffset + paletteCount * 4;
  const rowBytes = Math.floor((width * bpp + 31) / 32) * 4;
  if (pixelOffset + rowBytes * height > payload.length) throw new ConversionError('Image ICO BMP tronquée.');
  const palette = [];
  for (let i = 0; i < paletteCount; i += 1) {
    const off = paletteOffset + i * 4;
    palette.push({ b: payload[off], g: payload[off + 1], r: payload[off + 2], a: payload[off + 3] || 255 });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  const out = imageData.data;
  let sawAlpha = false;
  for (let y = 0; y < height; y += 1) {
    const srcRow = pixelOffset + (height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      if (bpp === 32) {
        const off = srcRow + x * 4;
        b = payload[off]; g = payload[off + 1]; r = payload[off + 2]; a = payload[off + 3];
        if (a !== 0) sawAlpha = true;
      } else if (bpp === 24) {
        const off = srcRow + x * 3;
        b = payload[off]; g = payload[off + 1]; r = payload[off + 2];
      } else if (bpp === 8) {
        const entry = palette[payload[srcRow + x]] || { r: 0, g: 0, b: 0, a: 255 };
        ({ r, g, b, a } = entry);
      } else if (bpp === 4) {
        const byte = payload[srcRow + (x >> 1)];
        const idx = (x & 1) === 0 ? byte >> 4 : byte & 0x0f;
        const entry = palette[idx] || { r: 0, g: 0, b: 0, a: 255 };
        ({ r, g, b, a } = entry);
      } else {
        const byte = payload[srcRow + (x >> 3)];
        const idx = (byte >> (7 - (x & 7))) & 1;
        const entry = palette[idx] || { r: 0, g: 0, b: 0, a: 255 };
        ({ r, g, b, a } = entry);
      }
      out[dst] = r; out[dst + 1] = g; out[dst + 2] = b; out[dst + 3] = a;
    }
  }
  if (bpp === 32 && !sawAlpha) {
    // Certaines icônes 32 bits anciennes n’ont pas de canal alpha : on les rend opaques.
    for (let i = 3; i < out.length; i += 4) out[i] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

export function gifFrameCount(bytes) {
  const b = bytes;
  if (!b || b.length < 13 || ascii(b, 0, 3) !== 'GIF') return 0;
  let pos = 13;
  const packed = b[10];
  if (packed & 0x80) pos += 3 * (1 << ((packed & 7) + 1));
  let frames = 0;
  const skipBlocks = () => {
    while (pos < b.length) {
      const size = b[pos];
      pos += 1;
      if (!size) break;
      pos += size;
    }
  };
  while (pos < b.length) {
    const block = b[pos];
    pos += 1;
    if (block === 0x3b) break;
    if (block === 0x21) {
      if (pos >= b.length) break;
      pos += 1;
      skipBlocks();
    } else if (block === 0x2c) {
      if (pos + 9 > b.length) break;
      frames += 1;
      const lp = b[pos + 8];
      pos += 9;
      if (lp & 0x80) pos += 3 * (1 << ((lp & 7) + 1));
      if (pos >= b.length) break;
      pos += 1;
      skipBlocks();
    } else {
      break;
    }
  }
  return frames;
}

/* ==========================================================================
   Métadonnées EXIF (lecture brute + injection JPEG/PNG)
   ========================================================================== */

/** Extrait le bloc TIFF EXIF brut d’un JPEG, PNG (eXIf) ou WebP (EXIF). */
export function extractRawExif(bytes, family) {
  const b = bytes;
  try {
    if (family === 'image:jpg') {
      if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
      let i = 2;
      while (i + 4 <= b.length) {
        if (b[i] !== 0xff) { i += 1; continue; }
        while (i < b.length && b[i] === 0xff) i += 1;
        if (i >= b.length) break;
        const marker = b[i];
        i += 1;
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (marker === 0xd9 || marker === 0xda) break;
        if (i + 2 > b.length) break;
        const size = (b[i] << 8) | b[i + 1];
        if (size < 2) break;
        if (marker === 0xe1 && size >= 8 && bytesAsciiStartsWith(b, i + 2, 'Exif\u0000\u0000')) {
          const start = i + 2 + 6;
          const end = i + size;
          if (end <= b.length && end > start) return b.slice(start, end);
        }
        i += size;
      }
      return null;
    }
    if (family === 'image:png') {
      if (b.length < 8 || !startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return null;
      let pos = 8;
      while (pos + 12 <= b.length) {
        const length = ((b[pos] << 24) | (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3]) >>> 0;
        const type = ascii(b, pos + 4, 4);
        if (pos + 12 + length > b.length) break;
        if (type === 'eXIf' && length > 8) return b.slice(pos + 8, pos + 8 + length);
        pos += 12 + length;
      }
      return null;
    }
    if (family === 'image:webp') {
      if (b.length < 16 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
      let pos = 12;
      while (pos + 8 <= b.length) {
        const type = ascii(b, pos, 4);
        const size = (b[pos + 4] | (b[pos + 5] << 8) | (b[pos + 6] << 16) | (b[pos + 7] << 24)) >>> 0;
        const start = pos + 8;
        if (start + size > b.length) break;
        if (type === 'EXIF') {
          let payload = b.slice(start, start + size);
          if (bytesAsciiStartsWith(payload, 0, 'Exif\u0000\u0000')) payload = payload.slice(6);
          return payload.length > 8 ? payload : null;
        }
        pos = start + size + (size & 1);
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

const bytesAsciiStartsWith = (bytes, offset, text) => {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
};

/** Remet l’orientation EXIF à 1 : les pixels ont déjà été redressés par le navigateur. */
export function normalizeExifOrientation(tiffBytes) {
  const data = new Uint8Array(tiffBytes);
  if (data.length < 8) return data;
  const little = data[0] === 0x49 && data[1] === 0x49;
  const big = data[0] === 0x4d && data[1] === 0x4d;
  if (!little && !big) return data;
  const u16 = (off) => (little ? data[off] | (data[off + 1] << 8) : (data[off] << 8) | data[off + 1]);
  const u32 = (off) => (little
    ? (data[off] | (data[off + 1] << 8) | (data[off + 2] << 16) | (data[off + 3] << 24)) >>> 0
    : ((data[off] << 24) | (data[off + 1] << 16) | (data[off + 2] << 8) | data[off + 3]) >>> 0);
  if (u16(2) !== 0x002a) return data;
  const ifd0 = u32(4);
  if (ifd0 + 2 > data.length) return data;
  const count = u16(ifd0);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > data.length) break;
    if (u16(entry) === 0x0112) {
      data[entry + 8] = little ? 1 : 0;
      data[entry + 9] = little ? 0 : 1;
      break;
    }
  }
  return data;
}

/** Insère un segment APP1 EXIF juste après SOI. */
export function injectExifJpeg(jpegBytes, tiffBytes) {
  const jpeg = jpegBytes instanceof Uint8Array ? jpegBytes : new Uint8Array(jpegBytes);
  const tiff = tiffBytes instanceof Uint8Array ? tiffBytes : new Uint8Array(tiffBytes);
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  if (!tiff.length || tiff.length > 65535 - 8) return jpeg;
  if (!startsWith(tiff, [0x49, 0x49, 0x2a, 0x00]) && !startsWith(tiff, [0x4d, 0x4d, 0x00, 0x2a])) return jpeg;
  const segmentLength = 2 + 6 + tiff.length;
  const segment = new Uint8Array(2 + segmentLength);
  segment[0] = 0xff; segment[1] = 0xe1;
  segment[2] = (segmentLength >> 8) & 0xff; segment[3] = segmentLength & 0xff;
  segment.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4);
  segment.set(tiff, 10);
  const out = new Uint8Array(2 + segment.length + jpeg.length - 2);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}

/** Insère un chunk eXIf (avec CRC) avant IEND dans un PNG. */
export function injectExifPng(pngBytes, tiffBytes) {
  const png = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
  const tiff = tiffBytes instanceof Uint8Array ? tiffBytes : new Uint8Array(tiffBytes);
  if (png.length < 8 || !startsWith(png, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return png;
  if (!tiff.length) return png;
  if (!startsWith(tiff, [0x49, 0x49, 0x2a, 0x00]) && !startsWith(tiff, [0x4d, 0x4d, 0x00, 0x2a])) return png;
  let insertAt = -1;
  let pos = 8;
  while (pos + 12 <= png.length) {
    const length = ((png[pos] << 24) | (png[pos + 1] << 16) | (png[pos + 2] << 8) | png[pos + 3]) >>> 0;
    const type = ascii(png, pos + 4, 4);
    if (type === 'IEND') { insertAt = pos; break; }
    pos += 12 + length;
  }
  if (insertAt < 0) return png;
  const chunkData = new Uint8Array(4 + tiff.length);
  chunkData.set([0x65, 0x58, 0x49, 0x66], 0); // eXIf
  chunkData.set(tiff, 4);
  const crc = crc32(chunkData);
  const chunk = new Uint8Array(8 + tiff.length + 4);
  const length = tiff.length;
  chunk[0] = (length >>> 24) & 0xff; chunk[1] = (length >>> 16) & 0xff; chunk[2] = (length >>> 8) & 0xff; chunk[3] = length & 0xff;
  chunk.set(chunkData, 4);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(8 + tiff.length, crc, false);
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, insertAt), 0);
  out.set(chunk, insertAt);
  out.set(png.subarray(insertAt), insertAt + chunk.length);
  return out;
}

/** Repli pour HEIC/TIFF/AVIF : conserve quelques balises EXIF textuelles sûres. */
async function fallbackExifTiff(bytes) {
  try {
    const exifrMod = await import('exifr');
    const exifr = exifrMod.default || exifrMod;
    const parsed = await exifr.parse(exactArrayBuffer(bytes), {
      tiff: true, exif: true, gps: true, ifd0: true, mergeOutput: false,
      translateKeys: false, translateValues: false, reviveValues: false,
      xmp: false, icc: false, iptc: false, jfif: false, interop: false, makerNote: false,
    });
    if (!parsed) return null;
    const ifd0 = {};
    const exif = {};
    const safe0 = new Set([270, 271, 272, 305, 306, 315, 33432]);
    for (const [key, value] of Object.entries(parsed.ifd0 || {})) {
      const tag = Number(key);
      if (safe0.has(tag) && typeof value === 'string' && value.trim()) ifd0[tag] = value;
    }
    for (const [key, value] of Object.entries(parsed.exif || {})) {
      const tag = Number(key);
      if ([36867, 36868, 37510].includes(tag) && typeof value === 'string' && value.trim()) exif[tag] = value;
    }
    if (!Object.keys(ifd0).length && !Object.keys(exif).length) return null;
    const piexifMod = await import('piexifjs');
    const piexif = piexifMod.default || piexifMod;
    const dumped = piexif.dump({ '0th': ifd0, Exif: exif, GPS: {}, Interop: {} });
    if (!dumped || typeof dumped !== 'string') return null;
    const payload = dumped.startsWith('Exif\u0000\u0000') ? dumped.slice(6) : dumped;
    const out = new Uint8Array(payload.length);
    for (let i = 0; i < payload.length; i += 1) out[i] = payload.charCodeAt(i) & 0xff;
    return out.length > 8 ? out : null;
  } catch {
    return null;
  }
}

async function injectMetadata(outBytes, outFormat, sourceFamily, sourceBytes, options, warnings) {
  if (!keepMetadataWanted(options)) return outBytes;
  if (outFormat === 'jpg' || outFormat === 'png') {
    let raw = extractRawExif(sourceBytes, sourceFamily);
    if (!raw && !['image:svg', 'image:gif', 'image:bmp'].includes(sourceFamily)) raw = await fallbackExifTiff(sourceBytes);
    if (!raw) return outBytes;
    const normalized = normalizeExifOrientation(raw);
    const patched = outFormat === 'jpg' ? injectExifJpeg(outBytes, normalized) : injectExifPng(outBytes, normalized);
    if (!patched || patched === outBytes) {
      warnings.push('Les métadonnées EXIF n’ont pas pu être intégrées dans le fichier converti ; elles ont été omises.');
      return outBytes;
    }
    return patched;
  }
  if (outFormat === 'webp' || outFormat === 'avif' || outFormat === 'ico') {
    let hasMetadata = extractRawExif(sourceBytes, sourceFamily);
    if (!hasMetadata && !['image:svg', 'image:gif', 'image:bmp'].includes(sourceFamily)) {
      hasMetadata = await fallbackExifTiff(sourceBytes);
    }
    if (hasMetadata) {
      const label = outFormat === 'webp' ? 'WebP' : outFormat === 'avif' ? 'AVIF' : 'ICO';
      warnings.push(`Le format ${label} ne permet pas d’intégrer les métadonnées EXIF dans ce convertisseur : elles ont été omises.`);
    }
  }
  return outBytes;
}

/* ==========================================================================
   Décodage des images sources
   ========================================================================== */

function loadHtmlImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ConversionError('Image illisible ou format non pris en charge par ce navigateur.'));
    img.src = url;
  });
}

async function rasterFromBlob(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { drawable: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() };
    } catch {
      /* repli avec une balise img */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(url);
    return {
      drawable: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function canvasSourceFromImageData(imageData) {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ConversionError('Le navigateur n’a pas pu créer de zone de dessin (Canvas).');
  ctx.putImageData(imageData, 0, 0);
  return { drawable: canvas, width: imageData.width, height: imageData.height, close: () => {} };
}

async function decodeSvgSource(bytes) {
  const text = decodeText(bytes);
  const { width, height } = parseSvgSize(text);
  const rootMatch = /<svg\b[^>]*>/i.exec(text);
  if (!rootMatch) throw new ConversionError('Ce fichier ne contient pas de balise <svg> valide.');
  let tag = rootMatch[0].replace(/\s(?:width|height)\s*=\s*["'][^"']*["']/gi, '');
  tag = tag.replace(/^<svg\b/i, `<svg width="${width}" height="${height}"`);
  const patched = text.replace(rootMatch[0], tag);
  const blob = new Blob([patched], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(url);
    return {
      drawable: img,
      width,
      height,
      svg: true,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function decodeAvifSource(bytes) {
  // 1) Décodage natif du navigateur quand il sait lire l’AVIF.
  try {
    const blob = new Blob([bytes], { type: 'image/avif' });
    return await rasterFromBlob(blob);
  } catch {
    /* 2) Décodeur libavif WebAssembly local */
  }
  let imageData;
  try {
    imageData = await decodeAvifWithWasm(bytes);
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Image AVIF illisible ou variante non prise en charge.');
  }
  return canvasSourceFromImageData(imageData);
}

async function decodeHeicSource(bytes) {
  let blob;
  try {
    const mod = await import('heic2any');
    const heic2any = mod.default || mod;
    const converted = await heic2any({
      blob: new Blob([bytes], { type: 'image/heic' }),
      toType: 'image/png',
    });
    blob = Array.isArray(converted) ? converted[0] : converted;
  } catch {
    throw new ConversionError('Photo HEIC/HEIF illisible ou variante non prise en charge par le décodeur local (libheif).');
  }
  if (!blob) throw new ConversionError('La conversion HEIC n’a produit aucune image.');
  return rasterFromBlob(blob);
}

async function decodeTiffSource(bytes, warnings) {
  let UTIF;
  let ifds;
  const ab = exactArrayBuffer(bytes);
  try {
    const mod = await import('utif');
    UTIF = mod.default || mod;
    ifds = UTIF.decode(ab);
  } catch {
    throw new ConversionError('Image TIFF illisible ou compressée avec un procédé non pris en charge.');
  }
  if (!Array.isArray(ifds) || !ifds.length) throw new ConversionError('Aucune image trouvée dans ce fichier TIFF.');
  const imageIfds = ifds.filter((ifd) => ifd && (ifd.t256 || ifd.width));
  if (imageIfds.length > 1) warnings.push(`Ce TIFF contient ${imageIfds.length} pages : seule la première est convertie.`);
  const ifd = imageIfds[0] || ifds[0];
  try {
    UTIF.decodeImage(ab, ifd);
    const rgba = UTIF.toRGBA8(ifd);
    const width = ifd.width || (ifd.t256 && ifd.t256[0]) || 0;
    const height = ifd.height || (ifd.t257 && ifd.t257[0]) || 0;
    if (!width || !height || !rgba || !rgba.length) throw new Error('empty');
    assertDimensions(width, height);
    if (rgba.length < width * height * 4) throw new Error('truncated');
    const imageData = new ImageData(new Uint8ClampedArray(rgba.buffer ? rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + width * height * 4) : rgba), width, height);
    return canvasSourceFromImageData(imageData);
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Image TIFF illisible ou compression non prise en charge.');
  }
}

async function decodeIcoSource(bytes) {
  const entries = readIcoEntries(bytes);
  const candidates = [...entries].sort((a, b) => (b.width * b.height) - (a.width * a.height) || (b.bpp || 0) - (a.bpp || 0) || b.size - a.size);
  let lastError = null;
  for (const entry of candidates) {
    const payload = bytes.subarray(entry.offset, entry.offset + entry.size);
    try {
      if (startsWith(payload, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        const source = await rasterFromBlob(new Blob([payload], { type: 'image/png' }));
        return source;
      }
      const canvas = parseIcoDibToCanvas(payload);
      return { drawable: canvas, width: canvas.width, height: canvas.height, close: () => {} };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof ConversionError ? lastError : new ConversionError('Icône ICO illisible ou format d’image interne non pris en charge.');
}

async function decodeSource(bytes, family, warnings) {
  const known = inspectDimensions(bytes, family);
  if (known) assertDimensions(known.width, known.height);
  let source;
  switch (family) {
    case 'image:svg':
      source = await decodeSvgSource(bytes);
      break;
    case 'image:tiff':
      source = await decodeTiffSource(bytes, warnings);
      break;
    case 'image:ico':
      source = await decodeIcoSource(bytes);
      break;
    case 'image:heic':
      source = await decodeHeicSource(bytes);
      break;
    case 'image:avif':
      source = await decodeAvifSource(bytes);
      break;
    case 'image:gif': {
      const frames = gifFrameCount(bytes);
      if (frames > 1) warnings.push(`Ce GIF contient ${frames} images : seule la première est convertie (le résultat est statique).`);
      source = await rasterFromBlob(new Blob([bytes], { type: 'image/gif' }));
      break;
    }
    case 'image:jpg':
      source = await rasterFromBlob(new Blob([bytes], { type: 'image/jpeg' }));
      break;
    case 'image:png':
      source = await rasterFromBlob(new Blob([bytes], { type: 'image/png' }));
      break;
    case 'image:webp':
      source = await rasterFromBlob(new Blob([bytes], { type: 'image/webp' }));
      break;
    case 'image:bmp':
      source = await rasterFromBlob(new Blob([bytes], { type: 'image/bmp' }));
      break;
    default:
      throw new ConversionError(`Format d’image non pris en charge : ${family || 'inconnu'}.`);
  }
  assertDimensions(source.width, source.height);
  return source;
}

/* ==========================================================================
   Encodage
   ========================================================================== */

function drawSourceToCanvas(source, width, height, { background = null } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ConversionError('Le navigateur n’a pas pu créer de zone de dessin (Canvas).');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  try {
    ctx.drawImage(source.drawable, 0, 0, width, height);
  } catch {
    throw new ConversionError('Le dessin de l’image a échoué dans ce navigateur.');
  }
  return canvas;
}

function canvasToBytes(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(async (blob) => {
        if (!blob) {
          reject(new ConversionError('Le navigateur n’a pas pu créer l’image de sortie.'));
          return;
        }
        if (mime === 'image/webp' && blob.type !== 'image/webp') {
          reject(new ConversionError('Ce navigateur ne sait pas encoder le WebP. Utilisez Chrome, Firefox, Edge ou Safari 16 ou plus récent.'));
          return;
        }
        try {
          resolve(new Uint8Array(await blob.arrayBuffer()));
        } catch {
          reject(new ConversionError('Lecture de l’image générée impossible.'));
        }
      }, mime, quality);
    } catch {
      reject(new ConversionError('Le navigateur n’a pas pu encoder l’image.'));
    }
  });
}

async function encodeCanvas(canvas, format, options = {}) {
  const quality = qualityFraction(options);
  if (format === 'png') return canvasToBytes(canvas, 'image/png');
  if (format === 'jpg') return canvasToBytes(canvas, 'image/jpeg', quality);
  if (format === 'webp') return canvasToBytes(canvas, 'image/webp', quality);
  if (format === 'avif') return encodeAvif(canvas, quality);
  throw new ConversionError(`Format de sortie non pris en charge : ${format}.`);
}

async function encodeIcoFromSource(source, options) {
  const allowed = [16, 32, 48, 64, 128, 256];
  const requested = positiveInt(options.icoSize) || 32;
  const size = allowed.includes(requested) ? requested : 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ConversionError('Le navigateur n’a pas pu créer de zone de dessin (Canvas).');
  const scale = Math.min(size / source.width, size / source.height);
  const drawW = Math.max(1, Math.round(source.width * scale));
  const drawH = Math.max(1, Math.round(source.height * scale));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source.drawable, Math.round((size - drawW) / 2), Math.round((size - drawH) / 2), drawW, drawH);
  const png = await canvasToBytes(canvas, 'image/png');
  return buildIco(png, size);
}

/* ==========================================================================
   Conversions Base64
   ========================================================================== */

async function convertToBase64({ file, bytes, options = {}, progress }) {
  report(progress, 0.05);
  const detected = detectFormat(bytes, file.name);
  if (!detected.family.startsWith('image:')) {
    throw new ConversionError(`Le fichier « ${file.name} » ne contient pas une image reconnue (format détecté : ${detected.label}).`);
  }
  const warnings = [];
  const keep = keepMetadataWanted(options);
  let finalBytes = bytes;
  let finalMime = detected.mime || 'application/octet-stream';
  if (!keep) {
    const stripTarget = ['image:jpg', 'image:png', 'image:webp'].includes(detected.family)
      ? detected.family.split(':')[1]
      : 'png';
    const decoded = await decodeSource(bytes, detected.family, warnings);
    try {
      report(progress, 0.25);
      const canvas = drawSourceToCanvas(decoded, decoded.width, decoded.height, { background: stripTarget === 'jpg' ? '#ffffff' : null });
      report(progress, 0.5);
      finalBytes = await encodeCanvas(canvas, stripTarget, { quality: 92 });
      finalMime = mimeFor(stripTarget);
      warnings.push(`Métadonnées retirées : l’image a été ré-encodée en ${stripTarget.toUpperCase()} avant l’encodage Base64.`);
    } finally {
      decoded.close?.();
    }
  }
  report(progress, 0.72);
  const base64 = toBase64(finalBytes);
  const text = options.base64Output === 'raw' ? base64 : `data:${finalMime};base64,${base64}`;
  const out = output(`${baseName(file.name)}.txt`, encodeText(text), 'txt');
  report(progress, 1);
  return { outputs: [out], warnings };
}

async function convertFromBase64({ spec, file, bytes, text, options = {}, progress }) {
  report(progress, 0.05);
  const sourceText = typeof text === 'string' && text.length ? text : decodeText(bytes);
  const decodedBytes = fromBase64(sourceText);
  const detected = detectFormat(decodedBytes, 'image.bin');
  if (!detected.family.startsWith('image:')) {
    throw new ConversionError(`Le contenu Base64 décodé n’est pas une image reconnue (format détecté : ${detected.label}).`);
  }
  const warnings = [];
  const known = inspectDimensions(decodedBytes, detected.family);
  if (known) assertDimensions(known.width, known.height);
  report(progress, 0.15);
  const decoded = await decodeSource(decodedBytes, detected.family, warnings);
  try {
    let target = spec?.fixedTarget ? String(spec.fixedTarget) : String(options.imageFormat || 'auto');
    if (target === 'auto') {
      target = ['image:jpg', 'image:png', 'image:webp'].includes(detected.family) ? detected.family.split(':')[1] : 'png';
    }
    if (!['png', 'jpg', 'webp'].includes(target)) target = 'png';
    const targetSize = fitSize(decoded.width, decoded.height, options);
    const canvas = drawSourceToCanvas(decoded, targetSize.width, targetSize.height, { background: target === 'jpg' ? '#ffffff' : null });
    report(progress, 0.45);
    let outBytes = await encodeCanvas(canvas, target, options);
    report(progress, 0.78);
    outBytes = await injectMetadata(outBytes, target, detected.family, decodedBytes, options, warnings);
    const out = output(`${baseName(file.name, 'image')}.${target}`, outBytes, target);
    report(progress, 1);
    return { outputs: [out], warnings };
  } finally {
    decoded.close?.();
  }
}

/* ==========================================================================
   Conversion générique (source réelle -> format cible)
   ========================================================================== */

async function convertGeneric({ spec, file, bytes: rawBytes, options = {}, progress }) {
  report(progress, 0.03);
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || []);
  const detected = detectFormat(bytes, file.name);
  let family = detected.family.startsWith('image:') ? detected.family : spec.from?.[0];
  if (family === 'image' || !String(family || '').startsWith('image:')) family = detected.family;
  if (!String(family || '').startsWith('image:')) {
    throw new ConversionError(`Le fichier « ${file.name} » ne contient pas une image reconnue (format détecté : ${detected.label}).`);
  }
  const targetFormat = spec.op === 'svg->jpg' ? 'jpg' : String(spec.to || '').toLowerCase();
  if (!['png', 'jpg', 'webp', 'avif', 'ico'].includes(targetFormat)) {
    throw new ConversionError('Format de sortie non pris en charge.');
  }
  const known = inspectDimensions(bytes, family);
  if (known) assertDimensions(known.width, known.height);
  const warnings = [];
  report(progress, 0.1);
  const decoded = await decodeSource(bytes, family, warnings);
  try {
    report(progress, 0.35);
    if (targetFormat === 'ico') {
      const ico = await encodeIcoFromSource(decoded, options);
      const out = output(`${baseName(file.name)}.ico`, ico, 'ico');
      report(progress, 1);
      // Un ICO ne stocke pas de bloc EXIF : on prévient seulement si la source en avait.
      if (keepMetadataWanted(options)) {
        const hasMetadata = extractRawExif(bytes, family)
          || (!['image:svg', 'image:gif', 'image:bmp'].includes(family) && await fallbackExifTiff(bytes));
        if (hasMetadata) warnings.push('Le format ICO ne permet pas d’intégrer les métadonnées EXIF dans ce convertisseur : elles ont été omises.');
      }
      return { outputs: [out], warnings };
    }
    const size = fitSize(decoded.width, decoded.height, options);
    const canvas = drawSourceToCanvas(decoded, size.width, size.height, { background: targetFormat === 'jpg' ? '#ffffff' : null });
    report(progress, 0.55);
    let outBytes = await encodeCanvas(canvas, targetFormat, options);
    report(progress, 0.82);
    outBytes = await injectMetadata(outBytes, targetFormat, family, bytes, options, warnings);
    const ext = targetFormat === 'jpg' ? 'jpg' : targetFormat;
    const out = output(`${baseName(file.name)}.${ext}`, outBytes, ext);
    report(progress, 1);
    return { outputs: [out], warnings };
  } finally {
    decoded.close?.();
  }
}

/* ==========================================================================
   Point d’entrée
   ========================================================================== */

/**
 * Convertit une image.
 * @param {{ spec: object, file: File, bytes?: Uint8Array, text?: string, options?: object, progress?: (value:number)=>void }} job
 */
export async function convertImages(job) {
  const { spec, options = {} } = job;
  if (!spec) throw new ConversionError('Convertisseur d’image inconnu.');
  if (spec.op === 'to-base64') return convertToBase64(job);
  if (spec.op === 'from-base64') return convertFromBase64(job);
  return convertGeneric(job);
}

export default convertImages;
