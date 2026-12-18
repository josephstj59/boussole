/* --------------------------------------------------------------------------
   Boussole — lecture locale des métadonnées d’image (EXIF, GPS, PNG, WebP).
   Aucun envoi : tout est décodé dans le navigateur à partir des octets.
-------------------------------------------------------------------------- */

const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

const LABELS = {
  // IFD0
  0x0100: 'Largeur image', 0x0101: 'Hauteur image', 0x010e: 'Description', 0x010f: 'Marque',
  0x0110: 'Modèle', 0x0112: 'Orientation', 0x011a: 'Résolution horizontale', 0x011b: 'Résolution verticale',
  0x0128: 'Unité de résolution', 0x0131: 'Logiciel', 0x0132: 'Date de modification', 0x013b: 'Artiste',
  0x8298: 'Droits d’auteur',
  // Exif
  0x829a: 'Temps d’exposition', 0x829d: 'Ouverture', 0x8822: 'Programme d’exposition', 0x8827: 'Sensibilité ISO',
  0x9000: 'Version EXIF', 0x9003: 'Date de prise de vue', 0x9004: 'Date de numérisation',
  0x9201: 'Vitesse d’obturation (APEX)', 0x9202: 'Ouverture (APEX)', 0x9203: 'Luminosité (APEX)',
  0x9204: 'Correction d’exposition', 0x9207: 'Mode de mesure', 0x9209: 'Flash', 0x920a: 'Focale',
  0x9286: 'Commentaire utilisateur', 0xa002: 'Largeur d’image EXIF', 0xa003: 'Hauteur d’image EXIF',
  0xa405: 'Focale équivalente 35 mm', 0xa433: 'Marque de l’objectif', 0xa434: 'Modèle d’objectif',
  0x9291: 'Fraction de seconde (original)', 0x9290: 'Fraction de seconde (modification)',
  // GPS
  0x0000: 'Version GPS', 0x0001: 'Latitude (référence)', 0x0002: 'Latitude', 0x0003: 'Longitude (référence)',
  0x0004: 'Longitude', 0x0005: 'Altitude (référence)', 0x0006: 'Altitude', 0x0007: 'Heure GPS',
  0x0012: 'Datum de carte', 0x001d: 'Date GPS',
};

const ORIENTATION = {
  1: 'Normale', 2: 'Miroir horizontal', 3: 'Rotations 180°', 4: 'Miroir vertical', 5: 'Miroir + rotation 90°',
  6: 'Rotation 90° horaire', 7: 'Miroir + rotation 270°', 8: 'Rotation 270° horaire',
};
const EXPOSURE_PROGRAMS = {
  0: 'Non défini', 1: 'Manuel', 2: 'Programme normal', 3: 'Priorité ouverture', 4: 'Priorité vitesse',
  5: 'Créatif', 6: 'Action', 7: 'Portrait', 8: 'Paysage',
};
const METERING = { 0: 'Inconnu', 1: 'Moyenne', 2: 'Centre pondéré', 3: 'Spot', 4: 'Multi-spot', 5: 'Matriciel', 6: 'Partiel' };
const FLASH = {
  0x0: 'Aucun flash', 0x1: 'Déclenché', 0x5: 'Déclenché, sans retour', 0x7: 'Déclenché, retour détecté',
  0x8: 'Non déclenché, mode forcé', 0x9: 'Déclenché, mode forcé', 0xd: 'Déclenché, mode forcé sans retour',
  0xf: 'Déclenché, mode forcé avec retour', 0x10: 'Désactivé, mode forcé', 0x14: 'Désactivé, retour absent',
  0x18: 'Désactivé automatiquement', 0x19: 'Déclenché automatiquement', 0x1d: 'Déclenché auto sans retour',
  0x1f: 'Déclenché auto avec retour', 0x20: 'Aucune fonction flash', 0x40: 'Non déclenché, réduction yeux rouges',
  0x41: 'Déclenché, réduction yeux rouges', 0x45: 'Déclenché, réduction yeux rouges sans retour',
  0x47: 'Déclenché, réduction yeux rouges avec retour', 0x49: 'Déclenché, mode forcé yeux rouges',
  0x4d: 'Déclenché, forcé yeux rouges sans retour', 0x4f: 'Déclenché, forcé yeux rouges avec retour',
  0x50: 'Non déclenché, yeux rouges désactivés', 0x58: 'Désactivé automatiquement, yeux rouges',
  0x59: 'Déclenché automatiquement, yeux rouges', 0x5d: 'Déclenché auto yeux rouges sans retour',
  0x5f: 'Déclenché auto yeux rouges avec retour',
};

const cleanString = (value) => String(value ?? '').replace(/\0+$/g, '').trim();
const rational = (value) => {
  if (Array.isArray(value) && value.length === 2 && !Array.isArray(value[0])) return [value];
  return (Array.isArray(value) ? value : [value]).map((item) => (Array.isArray(item) ? item : [item, 1]));
};
const firstRational = (value) => {
  const list = rational(value);
  const [num, den] = list[0] || [0, 1];
  return den ? num / den : NaN;
};
const formatNumber = (value, digits = 2) => {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(value);
};

function formatExposure(value) {
  const seconds = firstRational(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds >= 1) return `${formatNumber(seconds, 2)} s`;
  return `1/${Math.round(1 / seconds)} s`;
}

function formatDms(value) {
  const list = rational(value);
  const [d = 0, m = 0, s = 0] = list.map(([num, den]) => (den ? num / den : 0));
  return `${d}° ${formatNumber(m, 1)}′ ${formatNumber(s, 2)}″`;
}

function formatValue(tag, value, group) {
  if (value === undefined || value === null) return '—';
  if (Array.isArray(value) && value.length && Array.isArray(value[0])) {
    // Valeur rationnelle (éventuellement multiple)
  } else if (Array.isArray(value) && value.length > 8) {
    return `${value.slice(0, 8).join(', ')}… (${value.length} valeurs)`;
  }
  const num = firstRational(value);
  switch (tag) {
    case 0x0112: return ORIENTATION[Number(num)] || `Valeur ${num}`;
    case 0x0128: return { 1: 'Aucune unité', 2: 'Pouces', 3: 'Centimètres' }[Number(num)] || String(num);
    case 0x829a: return formatExposure(value);
    case 0x829d: return Number.isFinite(num) ? `f/${formatNumber(num, 1)}` : '—';
    case 0x8822: return EXPOSURE_PROGRAMS[Number(num)] || String(num);
    case 0x9207: return METERING[Number(num)] || String(num);
    case 0x9209: return FLASH[Number(num)] || `Valeur ${num}`;
    case 0x920a: return Number.isFinite(num) ? `${formatNumber(num, 1)} mm` : '—';
    case 0xa405: return Number.isFinite(num) ? `${formatNumber(num, 0)} mm` : '—';
    case 0x9204: return Number.isFinite(num) ? `${num > 0 ? '+' : ''}${formatNumber(num, 2)} IL` : '—';
    case 0x011a: case 0x011b: return Number.isFinite(num) ? `${formatNumber(num, 2)} ppp` : '—';
    case 0x9000: return cleanString(value).replace(/^(\d)(\d)(\d)(\d)$/, '$1.$2.$3');
    case 0x0000: return Array.isArray(value) ? value.join('.') : String(value);
    case 0x0002: case 0x0004: return formatDms(value);
    case 0x0006: return Number.isFinite(num) ? `${formatNumber(num, 1)} m` : '—';
    case 0x0007: {
      const list = rational(value);
      if (list.length >= 3) {
        const parts = list.slice(0, 3).map(([n, d]) => String(Math.floor(n / (d || 1))).padStart(2, '0'));
        return parts.join(':');
      }
      return String(value);
    }
    case 0x8827: return Number.isFinite(num) ? `ISO ${formatNumber(num, 0)}` : '—';
    default:
      if (group === 'gps' && (tag === 0x0003)) return cleanString(value);
      if (Array.isArray(value)) {
        if (value.length && Array.isArray(value[0])) return value.map(([n, d]) => formatNumber(d ? n / d : 0, 2)).join(', ');
        return value.map((item) => formatNumber(item, 2)).join(', ');
      }
      if (typeof value === 'number') return formatNumber(value, 4);
      return cleanString(value);
  }
}

function readTiff(bytes) {
  if (!bytes || bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteOrder = view.getUint16(0, false);
  let little;
  if (byteOrder === 0x4949) little = true;
  else if (byteOrder === 0x4d4d) little = false;
  else return null;
  if (view.getUint16(2, little) !== 42) return null;

  const readValue = (entryOffset, type, count) => {
    const size = TYPE_SIZES[type];
    if (!size) return null;
    const total = size * count;
    const valueOffset = total <= 4 ? entryOffset + 8 : view.getUint32(entryOffset + 8, little);
    if (valueOffset < 0 || valueOffset + total > view.byteLength) return null;
    if (type === 2) {
      let text = '';
      for (let i = 0; i < count; i += 1) {
        const code = view.getUint8(valueOffset + i);
        if (code === 0) break;
        text += String.fromCharCode(code);
      }
      return text;
    }
    const readSingle = (offset) => {
      switch (type) {
        case 1: case 7: return view.getUint8(offset);
        case 6: return view.getInt8(offset);
        case 3: return view.getUint16(offset, little);
        case 8: return view.getInt16(offset, little);
        case 4: return view.getUint32(offset, little);
        case 9: return view.getInt32(offset, little);
        case 5: return [view.getUint32(offset, little), view.getUint32(offset + 4, little)];
        case 10: return [view.getInt32(offset, little), view.getInt32(offset + 4, little)];
        case 11: return view.getFloat32(offset, little);
        case 12: return view.getFloat64(offset, little);
        default: return 0;
      }
    };
    if (count === 1) return readSingle(valueOffset);
    if (count > 256) {
      const list = [];
      for (let i = 0; i < 16; i += 1) list.push(readSingle(valueOffset + i * size));
      return list;
    }
    const list = [];
    for (let i = 0; i < count; i += 1) list.push(readSingle(valueOffset + i * size));
    return list;
  };

  const readIfd = (offset) => {
    const map = new Map();
    if (!Number.isFinite(offset) || offset < 8 || offset + 2 > view.byteLength) return map;
    const count = view.getUint16(offset, little);
    const safeCount = Math.min(count, 256);
    for (let i = 0; i < safeCount; i += 1) {
      const entryOffset = offset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOffset, little);
      const type = view.getUint16(entryOffset + 2, little);
      const itemCount = view.getUint32(entryOffset + 4, little);
      if (itemCount > 4096) continue;
      const value = readValue(entryOffset, type, itemCount);
      if (value !== null) map.set(tag, value);
    }
    return map;
  };

  const ifd0 = readIfd(view.getUint32(4, little));
  if (!ifd0.size) return null;
  const exifOffset = ifd0.get(0x8769);
  const gpsOffset = ifd0.get(0x8825);
  const exif = typeof exifOffset === 'number' ? readIfd(exifOffset) : new Map();
  const gps = typeof gpsOffset === 'number' ? readIfd(gpsOffset) : new Map();

  const pick = (map, tags) => {
    const entries = [];
    for (const tag of tags) {
      if (map.has(tag)) entries.push({ tag, label: LABELS[tag] || `Balise 0x${tag.toString(16)}`, value: map.get(tag) });
    }
    return entries;
  };

  const groupDefs = [
    { name: 'Appareil et image', map: ifd0, tags: [0x010f, 0x0110, 0x0131, 0x013b, 0x8298, 0x010e, 0x0112, 0x0100, 0x0101, 0x011a, 0x011b, 0x0128, 0x0132] },
    { name: 'Prise de vue', map: exif, tags: [0x9003, 0x9004, 0x829a, 0x829d, 0x8827, 0x920a, 0xa405, 0x9209, 0x9207, 0x8822, 0x9204, 0x9201, 0x9202, 0x9203, 0x9000, 0xa433, 0xa434, 0x9286, 0xa002, 0xa003] },
    { name: 'Localisation GPS', map: gps, tags: [0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x001d, 0x0012, 0x0000] },
  ];

  const groups = [];
  let total = 0;
  let gpsPoint = null;
  for (const def of groupDefs) {
    const raw = pick(def.map, def.tags);
    if (!raw.length) continue;
    total += raw.length;
    const entries = raw.map(({ tag, label, value }) => ({ label, value: formatValue(tag, value, def.name === 'Localisation GPS' ? 'gps' : '') }));
    groups.push({ name: def.name, entries });
    if (def.name === 'Localisation GPS') {
      const lat = gps.get(0x0002);
      const lon = gps.get(0x0004);
      if (lat !== undefined && lon !== undefined) {
        const toDeg = (value) => {
          const list = rational(value);
          const [d = 0, m = 0, s = 0] = list.map(([n, den]) => (den ? n / den : 0));
          return Math.abs(d) + m / 60 + s / 3600;
        };
        let latValue = toDeg(lat);
        let lonValue = toDeg(lon);
        if (/^s/i.test(cleanString(gps.get(0x0001)))) latValue = -latValue;
        if (/^w/i.test(cleanString(gps.get(0x0003)))) lonValue = -lonValue;
        const altNum = firstRational(gps.get(0x0006));
        let altitude = Number.isFinite(altNum) ? altNum : null;
        if (altitude !== null && Number(gps.get(0x0005)) === 1) altitude = -altitude;
        gpsPoint = { lat: latValue, lon: lonValue, altitude };
      }
    }
  }
  const width = ifd0.get(0x0100) ?? exif.get(0xa002);
  const height = ifd0.get(0x0101) ?? exif.get(0xa003);
  return { groups, count: total, gps: gpsPoint, width, height };
}

function parsePng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33) return { format: 'Image PNG', mime: 'image/png', chunks: [], text: {}, exif: null };
  let offset = 8;
  const chunks = [];
  const text = {};
  let exif = null;
  let width;
  let height;
  let bitDepth;
  let colorType;
  let guard = 0;
  while (offset + 12 <= bytes.length && guard < 5000) {
    guard += 1;
    const length = view.getUint32(offset, false);
    if (length > bytes.length - offset - 12) break;
    const typeBytes = bytes.subarray(offset + 4, offset + 8);
    const type = String.fromCharCode(...typeBytes);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    chunks.push(type);
    if (type === 'IHDR' && data.length >= 13) {
      width = view.getUint32(offset + 8, false);
      height = view.getUint32(offset + 12, false);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'tEXt') {
      const zero = data.indexOf(0);
      if (zero > 0) text[new TextDecoder('latin1').decode(data.subarray(0, zero))] = new TextDecoder('latin1').decode(data.subarray(zero + 1));
    } else if (type === 'iTXt') {
      const zero = data.indexOf(0);
      if (zero > 0) {
        const keyword = new TextDecoder().decode(data.subarray(0, zero));
        const compressed = data[zero + 1] === 1;
        let cursor = zero + 3;
        let end = data.indexOf(0, cursor);
        if (end !== -1) cursor = end + 1;
        end = data.indexOf(0, cursor);
        if (end !== -1) cursor = end + 1;
        const value = compressed ? '(texte compressé, non affiché)' : new TextDecoder('utf-8').decode(data.subarray(cursor));
        text[keyword] = value;
      }
    } else if (type === 'eXIf') {
      const parsed = readTiff(data);
      if (parsed) exif = parsed;
    } else if (type === 'pHYs' && data.length >= 9) {
      const ppuX = view.getUint32(offset + 8, false);
      const ppuY = view.getUint32(offset + 12, false);
      const unit = data[8];
      if (unit === 1) text['Résolution physique'] = `${Math.round(ppuX * 0.0254)} × ${Math.round(ppuY * 0.0254)} ppp`;
    }
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return {
    format: 'Image PNG', mime: 'image/png', width, height, chunks,
    details: { bitDepth, colorType: { 0: 'Niveaux de gris', 2: 'Couleurs RGB', 3: 'Palette indexée', 4: 'Gris + alpha', 6: 'Couleurs RGBA' }[colorType] || colorType, chunkCount: chunks.length },
    text, exif,
  };
}

function parseWebp(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16) return { format: 'Image WebP', mime: 'image/webp', chunks: [], text: {}, exif: null };
  let offset = 12;
  const chunks = [];
  let width;
  let height;
  let exif = null;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + size > bytes.length) break;
    chunks.push(type);
    if (type === 'VP8X' && size >= 10) {
      width = 1 + (bytes[start + 4] | (bytes[start + 5] << 8) | (bytes[start + 6] << 16));
      height = 1 + (bytes[start + 7] | (bytes[start + 8] << 8) | (bytes[start + 9] << 16));
    } else if (type === 'EXIF') {
      let data = bytes.subarray(start, start + size);
      if (data.length > 6 && String.fromCharCode(...data.subarray(0, 4)) === 'Exif') data = data.subarray(6);
      const parsed = readTiff(data);
      if (parsed) exif = parsed;
    } else if (type === 'VP8 ' && size >= 10 && width === undefined) {
      // Frame VP8 perdant : dimensions dans le premier bloc.
      if (bytes[start + 3] === 0x9d && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
        width = view.getUint16(start + 6, true) & 0x3fff;
        height = view.getUint16(start + 8, true) & 0x3fff;
      }
    } else if (type === 'VP8L' && size >= 5 && width === undefined && bytes[start] === 0x2f) {
      const bits = view.getUint32(start + 1, true);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
    offset = start + size + (size % 2);
  }
  return { format: 'Image WebP', mime: 'image/webp', width, height, chunks, details: { chunkCount: chunks.length }, text: {}, exif };
}

function parseJpeg(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let width;
  let height;
  let exif = null;
  let xmp = '';
  let comment = '';
  let jfif = '';
  let iccChunks = 0;
  let guard = 0;
  while (offset + 4 <= bytes.length && guard < 2000) {
    guard += 1;
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    let marker = bytes[offset + 1];
    while (marker === 0xff) { offset += 1; marker = bytes[offset + 1]; }
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker >= 0xd0 && marker <= 0xd7) { offset += 2; continue; }
    if (marker === 0x01) { offset += 2; continue; }
    if (offset + 4 > bytes.length) break;
    const length = view.getUint16(offset + 2, false);
    if (length < 2) break;
    const start = offset + 4;
    const end = offset + 2 + length;
    if (end > bytes.length) break;
    const data = bytes.subarray(start, end);
    if (marker === 0xe0 && data.length >= 5 && String.fromCharCode(...data.subarray(0, 4)) === 'JFIF') {
      jfif = `${data[5] || 1}.${String(data[6] || 0).padStart(2, '0')}`;
    } else if (marker === 0xe1) {
      if (data.length > 6 && String.fromCharCode(...data.subarray(0, 4)) === 'Exif' && data[4] === 0 && data[5] === 0) {
        const parsed = readTiff(data.subarray(6));
        if (parsed) exif = parsed;
      } else if (String.fromCharCode(...data.subarray(0, 28)).startsWith('http://ns.adobe.com/xap/1.0/')) {
        xmp = new TextDecoder('utf-8').decode(data.subarray(29));
      }
    } else if (marker === 0xe2 && String.fromCharCode(...data.subarray(0, 11)) === 'ICC_PROFILE') {
      iccChunks += 1;
    } else if (marker === 0xfe) {
      comment = new TextDecoder('utf-8').decode(data);
    } else if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && data.length >= 6) {
      height = view.getUint16(start + 1, false);
      width = view.getUint16(start + 3, false);
    }
    offset = end;
  }
  return { format: 'Image JPEG', mime: 'image/jpeg', width, height, chunks: [], text: {}, exif, xmp, comment, details: { jfif, iccChunks } };
}

function parseGif(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 13) return { format: 'Image GIF', mime: 'image/gif', chunks: [], text: {}, exif: null };
  const version = String.fromCharCode(...bytes.subarray(0, 6));
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  let frames = 0;
  for (let i = 0; i < bytes.length - 1; i += 1) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9) frames += 1;
  }
  return { format: 'Image GIF', mime: 'image/gif', width, height, chunks: [], text: {}, exif: null, details: { version, frames: frames || 1 } };
}

function parseBmp(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 26) return { format: 'Image BMP', mime: 'image/bmp', chunks: [], text: {}, exif: null };
  const width = Math.abs(view.getInt32(18, true));
  const height = Math.abs(view.getInt32(22, true));
  const bits = bytes.length >= 30 ? view.getUint16(28, true) : undefined;
  return { format: 'Image BMP', mime: 'image/bmp', width, height, chunks: [], text: {}, exif: null, details: { bitsPerPixel: bits } };
}

function xmpFields(xmp) {
  if (!xmp) return {};
  const fields = {};
  for (const [key, label] of [['dc:creator', 'Créateur (XMP)'], ['dc:title', 'Titre (XMP)'], ['dc:description', 'Description (XMP)'], ['xmp:CreatorTool', 'Outil (XMP)'], ['xmp:CreateDate', 'Date de création (XMP)']]) {
    const match = new RegExp(`<${key}[^>]*>([\\s\\S]*?)<\\/${key}>`, 'i').exec(xmp) || new RegExp(`${key}="([^"]*)"`, 'i').exec(xmp);
    if (match) {
      const value = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (value) fields[label] = value;
    }
  }
  return fields;
}

/** Analyse complète : format, dimensions, métadonnées EXIF/GPS et textuelles. */
export function parseImageMetadata(bytes, info = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length) throw new Error('Ce fichier est vide.');
  let parsed;
  if (data[0] === 0xff && data[1] === 0xd8) parsed = parseJpeg(data);
  else if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) parsed = parsePng(data);
  else if (data.length >= 12 && String.fromCharCode(...data.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...data.subarray(8, 12)) === 'WEBP') parsed = parseWebp(data);
  else if (String.fromCharCode(...data.subarray(0, 3)) === 'GIF') parsed = parseGif(data);
  else if (data[0] === 0x42 && data[1] === 0x4d) parsed = parseBmp(data);
  else if ((data[0] === 0x49 && data[1] === 0x49 && data[2] === 0x2a) || (data[0] === 0x4d && data[1] === 0x4d && data[2] === 0x00)) {
    const tiff = readTiff(data);
    parsed = { format: 'Image TIFF', mime: 'image/tiff', width: tiff?.width, height: tiff?.height, chunks: [], text: {}, exif: tiff };
  } else {
    throw new Error('Format non pris en charge pour la lecture des métadonnées. Utilisez JPEG, PNG, WebP, GIF, BMP ou TIFF.');
  }

  const width = parsed.width || info.width || null;
  const height = parsed.height || info.height || null;
  const sections = [];
  const basic = [
    ['Nom du fichier', info.name || '—'],
    ['Poids', info.size !== undefined ? `${(info.size / 1024).toFixed(1)} Ko` : `${(data.length / 1024).toFixed(1)} Ko`],
    ['Format détecté', parsed.format],
    ['Type MIME', parsed.mime],
    ['Dimensions', width && height ? `${width} × ${height} px` : 'Non lues dans l’en-tête'],
  ];
  if (info.width && parsed.width && info.width !== parsed.width) basic.push(['Dimensions décodées', `${info.width} × ${info.height} px (orientation EXIF appliquée par le navigateur)`]);
  if (info.lastModified) basic.push(['Date du fichier', new Date(info.lastModified).toLocaleString('fr-FR')]);
  sections.push({ name: 'Informations générales', entries: basic.map(([label, value]) => ({ label, value: String(value) })) });

  if (parsed.details) {
    const details = Object.entries(parsed.details)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => ({
        label: { bitDepth: 'Profondeur de couleur', colorType: 'Type de couleur', chunkCount: 'Nombre de blocs PNG', jfif: 'Version JFIF', iccChunks: 'Profils ICC', version: 'Version GIF', frames: 'Images GIF', bitsPerPixel: 'Bits par pixel' }[key] || key,
        value: key === 'bitDepth' ? `${value} bits` : String(value),
      }));
    if (details.length) sections.push({ name: 'Détails du format', entries: details });
  }

  const textEntries = Object.entries(parsed.text || {}).map(([label, value]) => ({ label, value: String(value) }));
  if (parsed.comment) textEntries.push({ label: 'Commentaire JPEG', value: parsed.comment });
  textEntries.push(...Object.entries(xmpFields(parsed.xmp || '')).map(([label, value]) => ({ label, value })));
  if (textEntries.length) sections.push({ name: 'Textes et XMP', entries: textEntries });

  let exifCount = 0;
  let gps = null;
  if (parsed.exif) {
    exifCount = parsed.exif.count;
    gps = parsed.exif.gps;
    for (const group of parsed.exif.groups) sections.push(group);
    if (!parsed.exif.groups.length) sections.push({ name: 'EXIF', entries: [{ label: 'Données EXIF', value: 'Bloc présent mais aucune balise lisible.' }] });
  }
  return {
    format: parsed.format,
    mime: parsed.mime,
    width,
    height,
    sections,
    exifCount,
    hasExif: Boolean(parsed.exif && parsed.exif.groups.length),
    gps,
    chunks: parsed.chunks || [],
  };
}

export { readTiff };
