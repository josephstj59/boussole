/* --------------------------------------------------------------------------
   Boussole — identification locale du format réel d’un fichier.
   Les premiers octets (signature magique) sont comparés à une table connue,
   puis à l’extension annoncée par le nom du fichier.
-------------------------------------------------------------------------- */

const starts = (bytes, signature, offset = 0) => {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
};

const ascii = (bytes, offset, length) => {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) out += String.fromCharCode(bytes[offset + i]);
  return out;
};

export const signatureHex = (bytes, length = 12) =>
  [...bytes.slice(0, length)].map((value) => value.toString(16).padStart(2, '0')).join(' ');

const entry = (label, mime, extensions) => ({ label, mime, extensions });
const TEXT_EXTS = ['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json', 'xml', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'yaml', 'yml', 'ini', 'conf', 'svg', 'rtf', 'srt', 'vtt'];

/** Tente de reconnaître un format texte courant à partir du contenu décodé. */
function detectTextFormat(bytes) {
  if (bytes.length > 4 * 1024 * 1024) return null;
  // Un fichier binaire contient souvent des octets NUL.
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  if (sample.includes(0)) return null;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.length > 65536 ? sample : bytes);
  } catch {
    return null;
  }
  // Beaucoup de caractères de contrôle => probablement binaire non identifié.
  let control = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b < 9 || (b > 13 && b < 32)) control += 1;
  }
  if (sample.length && control / sample.length > 0.02) return null;

  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  const lower = trimmed.toLowerCase();
  const htmlStart = /^<(?:!doctype\s+html|html|head|body|title|meta|link|base|div|p|span|a|img|br|hr|h[1-6]|section|article|header|footer|main|nav|aside|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|form|input|button|label|select|option|textarea|script|style|pre|code|blockquote|figure|figcaption|video|audio|canvas|iframe|template|details|summary)[\s>]/i;
  if (htmlStart.test(trimmed)) {
    return entry('Page HTML', 'text/html', ['html', 'htm']);
  }
  if (lower.startsWith('<?xml') || (/^<[a-z][\w:-]*[\s>]/i.test(trimmed) && lower.includes('</'))) {
    if (/<svg[\s>]/i.test(trimmed.slice(0, 1200))) return entry('Image vectorielle SVG', 'image/svg+xml', ['svg']);
    return entry('Document XML', 'application/xml', ['xml', 'rss', 'atom', 'xhtml', 'svg', 'kml', 'gpx', 'plist']);
  }
  if (trimmed.startsWith('<svg') || /^<\?xml[^>]*>\s*<svg/i.test(trimmed)) {
    return entry('Image vectorielle SVG', 'image/svg+xml', ['svg']);
  }
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(bytes.length > 65536 ? text : trimmed);
      return entry('Données JSON', 'application/json', ['json', 'geojson', 'webmanifest', 'map']);
    } catch {
      if (/^\s*[\[{]\s*["'}\]]/.test(trimmed)) {
        return entry('Texte ou JSON (fichier peut-être tronqué)', 'application/json', ['json', 'txt']);
      }
    }
  }
  if (lower.startsWith('{\\rtf')) return entry('Document RTF', 'application/rtf', ['rtf']);
  if (lower.startsWith('webvtt')) return entry('Sous-titres WebVTT', 'text/vtt', ['vtt']);
  if (/^\d+\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/m.test(trimmed)) return entry('Sous-titres SubRip', 'text/plain', ['srt']);
  // CSV simple : plusieurs lignes avec le même nombre de séparateurs.
  const lines = trimmed.split(/\r?\n/).filter(Boolean).slice(0, 5);
  if (lines.length >= 2) {
    for (const delimiter of [';', ',', '\t', '|']) {
      const counts = lines.map((line) => line.split(delimiter).length);
      if (counts[0] >= 2 && counts.every((count) => count === counts[0])) {
        return entry('Texte tabulaire (CSV/TSV probable)', 'text/csv', ['csv', 'tsv', 'txt']);
      }
    }
  }
  return entry('Texte brut (UTF-8)', 'text/plain', TEXT_EXTS);
}

function ftypEntry(bytes) {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== 'ftyp') return null;
  const brand = ascii(bytes, 8, 4).toLowerCase();
  if (['avif', 'avis'].includes(brand)) return entry('Image AVIF', 'image/avif', ['avif']);
  if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return entry('Image HEIC/HEIF', 'image/heic', ['heic', 'heif', 'hif']);
  if (['m4a ', 'm4b ', 'm4p '].includes(brand)) return entry('Audio MPEG-4 (M4A)', 'audio/mp4', ['m4a', 'm4b', 'm4p']);
  if (brand === 'qt  ') return entry('Vidéo QuickTime (MOV)', 'video/quicktime', ['mov', 'qt']);
  if (['3gp1', '3gp2', '3gp3', '3gp4', '3gp5', '3gp6', '3g2a', '3g2b', '3g2c'].includes(brand)) {
    return entry('Vidéo 3GPP', /^3g2/.test(brand) ? 'video/3gpp2' : 'video/3gpp', ['3gp', '3g2']);
  }
  if (brand === 'mqt ') return entry('Vidéo QuickTime (MOV)', 'video/quicktime', ['mov']);
  return entry('Vidéo ou audio MP4', 'video/mp4', ['mp4', 'm4v', 'mov', '3gp', 'f4v']);
}

/** Détecte le format réel à partir des premiers octets. */
export function detectFileSignature(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length) return { ...entry('Fichier vide', 'application/x-empty', []), empty: true };
  const b = data;

  if (starts(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return entry('Document PDF', 'application/pdf', ['pdf']);
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return entry('Image PNG', 'image/png', ['png']);
  if (starts(b, [0xff, 0xd8, 0xff])) return entry('Image JPEG', 'image/jpeg', ['jpg', 'jpeg', 'jpe', 'jfif']);
  if (starts(b, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts(b, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return entry('Image GIF', 'image/gif', ['gif']);
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF') {
    const kind = ascii(b, 8, 4);
    if (kind === 'WEBP') return entry('Image WebP', 'image/webp', ['webp']);
    if (kind === 'WAVE') return entry('Audio WAV', 'audio/wav', ['wav', 'wave']);
    if (kind === 'AVI ') return entry('Vidéo AVI', 'video/x-msvideo', ['avi']);
  }
  if (starts(b, [0x42, 0x4d]) && b.length >= 14) return entry('Image BMP', 'image/bmp', ['bmp', 'dib']);
  if (starts(b, [0x49, 0x49, 0x2a, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2a])) return entry('Image TIFF', 'image/tiff', ['tif', 'tiff']);
  if (starts(b, [0x00, 0x00, 0x01, 0x00])) return entry('Icône ICO', 'image/x-icon', ['ico']);
  if (starts(b, [0x00, 0x00, 0x02, 0x00])) return entry('Curseur CUR', 'image/x-icon', ['cur']);
  const ftyp = ftypEntry(b);
  if (ftyp) return ftyp;
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) {
    return ascii(b, 0, 64).toLowerCase().includes('webm')
      ? entry('Vidéo ou audio WebM', 'video/webm', ['webm'])
      : entry('Vidéo ou audio Matroska (MKV)', 'video/x-matroska', ['mkv', 'mka', 'webm']);
  }
  if (starts(b, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) return entry('Vidéo ou audio Windows Media (ASF)', 'video/x-ms-asf', ['wmv', 'wma', 'asf']);
  if (ascii(b, 0, 4) === 'OggS') return entry('Média Ogg (audio ou vidéo)', 'application/ogg', ['ogg', 'oga', 'ogv', 'opus']);
  if (ascii(b, 0, 4) === 'fLaC') return entry('Audio FLAC', 'audio/flac', ['flac']);
  if (ascii(b, 0, 4) === 'MThd') return entry('Musique MIDI', 'audio/midi', ['mid', 'midi']);
  if (starts(b, [0x49, 0x44, 0x33]) || (b.length >= 2 && b[0] === 0xff && [0xfb, 0xfa, 0xf3, 0xf2].includes(b[1]))) {
    return entry('Audio MP3', 'audio/mpeg', ['mp3']);
  }
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return entry('Audio AAC (ADTS)', 'audio/aac', ['aac']);
  if (starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06]) || starts(b, [0x50, 0x4b, 0x07, 0x08])) {
    return entry('Archive ZIP ou document Office/OpenDocument', 'application/zip', ['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'jar', 'apk', 'xpi', 'odg', 'docm', 'xlsm']);
  }
  if (starts(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return entry('Archive RAR', 'application/vnd.rar', ['rar']);
  if (starts(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return entry('Archive 7-Zip', 'application/x-7z-compressed', ['7z']);
  if (starts(b, [0x1f, 0x8b])) return entry('Archive GZIP', 'application/gzip', ['gz', 'gzip', 'tgz']);
  if (starts(b, [0x42, 0x5a, 0x68])) return entry('Archive BZIP2', 'application/x-bzip2', ['bz2', 'tbz2']);
  if (starts(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return entry('Archive XZ', 'application/x-xz', ['xz', 'txz']);
  if (starts(b, [0x28, 0xb5, 0x2f, 0xfd])) return entry('Archive Zstandard', 'application/zstd', ['zst']);
  if (b.length >= 262 && ascii(b, 257, 5) === 'ustar') return entry('Archive TAR', 'application/x-tar', ['tar']);
  if (ascii(b, 0, 16) === 'SQLite format 3\u0000') return entry('Base de données SQLite', 'application/vnd.sqlite3', ['sqlite', 'sqlite3', 'db']);
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return entry('Document Office hérité ou MSI (OLE)', 'application/x-ole-storage', ['doc', 'xls', 'ppt', 'msg', 'msi', 'pub', 'vsd']);
  if (starts(b, [0x7f, 0x45, 0x4c, 0x46])) return entry('Programme exécutable Linux (ELF)', 'application/x-elf', ['elf', 'so', 'o', 'bin']);
  if (ascii(b, 0, 2) === 'MZ' && b.length >= 64) return entry('Programme exécutable Windows (PE/EXE)', 'application/vnd.microsoft.portable-executable', ['exe', 'dll', 'sys', 'com', 'scr', 'cpl', 'ocx', 'drv']);
  if (starts(b, [0xca, 0xfe, 0xba, 0xbe])) return entry('Bytecode Java (.class)', 'application/java-vm', ['class']);
  if (starts(b, [0xfe, 0xed, 0xfa, 0xce]) || starts(b, [0xce, 0xfa, 0xed, 0xfe]) || starts(b, [0xcf, 0xfa, 0xed, 0xfe]) || starts(b, [0xfe, 0xed, 0xfa, 0xcf])) return entry('Programme exécutable macOS (Mach-O)', 'application/x-mach-binary', ['bin', 'dylib', 'o', 'app']);
  if (starts(b, [0x00, 0x61, 0x73, 0x6d])) return entry('Module WebAssembly', 'application/wasm', ['wasm']);
  if (ascii(b, 0, 4) === 'wOFF') return entry('Police Web Open Font Format', 'font/woff', ['woff']);
  if (ascii(b, 0, 4) === 'wOF2') return entry('Police Web Open Font Format 2', 'font/woff2', ['woff2']);
  if (ascii(b, 0, 4) === 'OTTO') return entry('Police OpenType', 'font/otf', ['otf']);
  if (starts(b, [0x00, 0x01, 0x00, 0x00, 0x00]) && b.length >= 12) return entry('Police TrueType', 'font/ttf', ['ttf', 'ttc']);
  if (ascii(b, 0, 4) === 'ttcf') return entry('Collection de polices TrueType', 'font/collection', ['ttc']);
  if (ascii(b, 0, 4) === '8BPS') return entry('Document Photoshop (PSD)', 'image/vnd.adobe.photoshop', ['psd']);
  if (starts(b, [0x1f, 0x9d])) return entry('Archive compressée UNIX (.Z)', 'application/x-compress', ['z']);
  if (b.length >= 4 && starts(b, [0x45, 0x57, 0x46])) return entry('Image disque EWF', 'application/x-ewf', ['e01', 'ewf']);

  const textFormat = detectTextFormat(b);
  if (textFormat) return textFormat;
  return entry('Format binaire non reconnu', 'application/octet-stream', []);
}

export const extOfName = (name) => {
  const match = /\.([^./\\]+)$/.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
};

export function classifyFile(bytes, name = '') {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const detected = detectFileSignature(data);
  const ext = extOfName(name);
  let verdict = 'unknown';
  let reason = '';
  if (detected.extensions.length && ext) {
    if (detected.extensions.includes(ext)) {
      verdict = 'match';
      reason = 'L’extension annoncée correspond au contenu réel.';
    } else {
      verdict = 'mismatch';
      reason = `L’extension « .${ext} » ne fait pas partie des extensions typiques de ce format.`;
    }
  } else if (!ext && detected.extensions.length) {
    verdict = 'unknown';
    reason = 'Aucune extension : le format détecté est indiqué à titre d’information.';
  } else if (detected.empty) {
    verdict = ext ? 'mismatch' : 'unknown';
    reason = 'Le fichier est vide : aucune signature à vérifier.';
  } else if (!detected.extensions.length) {
    verdict = 'unknown';
    reason = ext ? 'Signature inconnue : impossible de confirmer l’extension.' : 'Signature inconnue et aucune extension.';
  } else {
    verdict = 'unknown';
    reason = 'Extension absente : le format détecté est indiqué sans confirmation.';
  }
  return {
    name,
    ext,
    detected,
    verdict,
    reason,
    signature: signatureHex(data, 16),
    size: data.length,
  };
}
