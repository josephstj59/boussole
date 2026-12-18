/* Boussole — catalogue des conversions par famille.
   Quatre familles seulement : Audio, Vidéo, Document, Code. Chaque famille
   expose des formats de départ et, pour chaque départ, les formats d’arrivée
   réellement réalisables. Une paire pointe soit vers un convertisseur unifié
   du registre, soit vers un outil historique conservé, soit vers une fiche
   virtuelle qui réutilise un moteur générique (FFmpeg.wasm, Canvas/WASM, etc.).
   Aucune fiche virtuelle n’est ajoutée au catalogue des outils : elle sert
   uniquement à piloter l’interface à deux menus déroulants. */

import { CONVERTER_SPECS, CONVERTER_SPEC_BY_ID, acceptForTokens } from './registry.js';
import {
  MAX_TEXT_BYTES, MAX_IMAGE_BYTES, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES,
} from './core.js';

export const CONVERTER_FAMILIES = [
  {
    id: 'audio', label: 'Audio', icon: 'Headphones', accent: 'blue',
    description: 'MP3, WAV, M4A, FLAC, OGG, AAC, WMA, AIFF et OPUS : changez de format audio, réglez le débit ou extrayez le son d’une vidéo.',
  },
  {
    id: 'video', label: 'Vidéo', icon: 'Clapperboard', accent: 'red',
    description: 'MP4, WebM, MOV, MKV, AVI, FLV, WMV, MPEG, 3GP et M4V vers vidéo, GIF, MP3 ou WAV, avec résolution au choix.',
  },
  {
    id: 'document', label: 'Document', icon: 'FileText', accent: 'yellow',
    description: 'PDF, Word, PowerPoint, Excel, ODT, EPUB, RTF, texte, images et archives : choisissez le format de départ et le format d’arrivée.',
  },
  {
    id: 'code', label: 'Code', icon: 'CodeXml', accent: 'ink',
    description: 'JSON, XML, YAML, CSV, HTML, Markdown, CSS, JavaScript, SVG, Base64, binaire, ASCII et encodage URL.',
  },
];

export const CONVERTER_FAMILY_BY_ID = Object.fromEntries(CONVERTER_FAMILIES.map((family) => [family.id, family]));

export const CONVERTER_GROUP_ORDER = {
  audio: ['Audio'],
  video: ['Vidéo', 'Image animée', 'Audio'],
  document: ['PDF', 'Bureautique', 'Texte', 'Images', 'Archives'],
  code: ['Données', 'Texte', 'Web', 'Styles et scripts', 'Encodage', 'Mise en forme', 'Site Web'],
};

export const CONVERTER_DEFAULT_PAIRS = {
  audio: ['mp3', 'wav'],
  video: ['mp4', 'mp3'],
  document: ['pdf', 'docx'],
  code: ['json', 'csv'],
};

const specOf = (id) => {
  const found = CONVERTER_SPEC_BY_ID[id];
  if (!found) throw new Error(`Convertisseur introuvable dans le registre : ${id}`);
  return found;
};

const MEDIA_NOTE = 'Traitement 100 % local dans votre navigateur avec FFmpeg.wasm : le moteur d’environ 30 Mo est téléchargé depuis jsDelivr au premier usage, puis mis en cache par le navigateur ; aucun fichier n’est envoyé sur Internet.';

/* ==========================================================================
   Audio — toutes les paires entre formats audio (moteur FFmpeg générique)
   ========================================================================== */

const AUDIO_FORMATS = [
  ['mp3', 'MP3'], ['wav', 'WAV'], ['m4a', 'M4A'], ['flac', 'FLAC'], ['ogg', 'OGG'],
  ['aac', 'AAC'], ['wma', 'WMA'], ['aiff', 'AIFF'], ['opus', 'OPUS'],
];
const AUDIO_TARGETS = [
  ['mp3', 'MP3'], ['wav', 'WAV'], ['m4a', 'M4A'], ['flac', 'FLAC'], ['ogg', 'OGG'], ['aac', 'AAC'], ['opus', 'OPUS'],
];
const AUDIO_LOSSY = new Set(['mp3', 'm4a', 'ogg', 'aac', 'opus']);
const AUDIO_LABEL = Object.fromEntries(AUDIO_FORMATS);

function audioFromTokens(src) {
  if (src === 'ogg') return ['audio:ogg', 'audio:oggopus'];
  if (src === 'opus') return ['audio:opus', 'audio:oggopus'];
  return [`audio:${src}`];
}

function virtualAudioSpec(src, tgt) {
  const own = `audio:${src}`;
  const existing = CONVERTER_SPECS.find((item) => item.engine === 'media' && item.kind === 'audio'
    && item.to === tgt && item.from.includes(own) && item.from.every((token) => token === own || token === 'audio:oggopus'));
  if (existing) return existing;
  const tokens = audioFromTokens(src);
  return {
    id: `pair-audio-${src}-${tgt}`,
    title: `${AUDIO_LABEL[src]} vers ${AUDIO_LABEL[tgt]}`,
    subcategory: 'audio', icon: 'Music', accent: 'blue', engine: 'media', kind: 'audio',
    from: tokens, to: tgt, accept: acceptForTokens(tokens), maxBytes: MAX_AUDIO_BYTES,
    options: AUDIO_LOSSY.has(tgt) ? ['bitrate'] : [],
    description: `Convertissez un fichier ${AUDIO_LABEL[src]} en ${AUDIO_LABEL[tgt]} directement dans votre navigateur.`,
    limitations: `Ré-encodage local avec FFmpeg.wasm${AUDIO_LOSSY.has(tgt) ? ' ; la compression est avec perte, choisissez un débit élevé (256 ou 320 kbps) pour préserver la qualité' : ' ; format sans perte, plus lourd que les formats compressés'}. ${MEDIA_NOTE}`,
    metadataNote: 'Conserver transmet les métadonnées prises en charge par le format de sortie ; Supprimer les retire.',
    keywords: [],
  };
}

function buildAudioPairs() {
  const out = [];
  for (const [src, srcLabel] of AUDIO_FORMATS) {
    for (const [tgt, tgtLabel] of AUDIO_TARGETS) {
      if (src === tgt) continue;
      out.push({
        family: 'audio', from: src, fromLabel: srcLabel, fromGroup: 'Audio',
        to: tgt, toLabel: tgtLabel, toGroup: 'Audio',
        spec: virtualAudioSpec(src, tgt),
      });
    }
  }
  return out;
}

/* ==========================================================================
   Vidéo — vidéo vers vidéo, GIF, MP3 et WAV (moteur FFmpeg générique)
   ========================================================================== */

const VIDEO_FORMATS = [
  ['mp4', 'MP4'], ['webm', 'WebM'], ['mov', 'MOV'], ['mkv', 'MKV'], ['avi', 'AVI'],
  ['flv', 'FLV'], ['wmv', 'WMV'], ['mpeg', 'MPEG'], ['3gp', '3GP'], ['m4v', 'M4V'],
];
const VIDEO_TARGETS = [
  ['mp4', 'MP4', 'Vidéo'], ['webm', 'WebM', 'Vidéo'], ['mov', 'MOV', 'Vidéo'], ['mkv', 'MKV', 'Vidéo'],
  ['avi', 'AVI', 'Vidéo'], ['gif', 'GIF', 'Image animée'], ['mp3', 'MP3', 'Audio'], ['wav', 'WAV', 'Audio'],
];
const VIDEO_LABEL = Object.fromEntries(VIDEO_FORMATS.map(([id, label]) => [id, label]));
const VIDEO_OUT_NOTE = 'Ré-encodage vidéo H.264/AAC, VP8/Vorbis ou MPEG-4 avec perte maîtrisée ; la résolution choisie est un plafond, le fichier n’est jamais agrandi. Les sous-titres et pistes multiples ne sont pas repris.';

function virtualVideoSpec(src, tgt, tgtLabel) {
  const own = `video:${src}`;
  const exact = CONVERTER_SPECS.find((item) => item.engine === 'media' && item.to === tgt
    && item.from.length === 1 && item.from[0] === own);
  if (exact) return exact;
  const audioTarget = tgt === 'mp3' || tgt === 'wav';
  let limitations;
  if (tgt === 'gif') {
    limitations = `Un GIF est limité à 256 couleurs et n’a pas de son ; la résolution et la cadence choisies restent des plafonds. ${MEDIA_NOTE}`;
  } else if (audioTarget) {
    limitations = `Seule la piste audio principale est extraite et ré-encodée${tgt === 'mp3' ? ' en MP3 avec perte' : ' en WAV non compressé'}. La vidéo est ignorée. ${MEDIA_NOTE}`;
  } else {
    limitations = `${VIDEO_OUT_NOTE} ${MEDIA_NOTE}`;
  }
  let options = ['resolution', 'bitrate'];
  if (tgt === 'gif') options = ['resolution', 'fps'];
  else if (tgt === 'mp3') options = ['bitrate'];
  else if (tgt === 'wav') options = [];
  return {
    id: `pair-video-${src}-${tgt}`,
    title: `${VIDEO_LABEL[src]} vers ${tgtLabel}`,
    subcategory: 'video', icon: tgt === 'gif' ? 'Image' : 'Film', accent: 'red', engine: 'media',
    kind: audioTarget ? 'audio' : 'video',
    from: [own], to: tgt, accept: acceptForTokens([own]), maxBytes: MAX_VIDEO_BYTES,
    options,
    description: `Convertissez une vidéo ${VIDEO_LABEL[src]} en ${tgtLabel} directement dans votre navigateur.`,
    limitations,
    metadataNote: 'Conserver transmet les métadonnées prises en charge par le format de sortie ; Supprimer les retire.',
    keywords: [],
  };
}

function buildVideoPairs() {
  const out = [];
  for (const [src, srcLabel] of VIDEO_FORMATS) {
    for (const [tgt, tgtLabel, tgtGroup] of VIDEO_TARGETS) {
      if (src === tgt) continue;
      out.push({
        family: 'video', from: src, fromLabel: srcLabel, fromGroup: 'Vidéo',
        to: tgt, toLabel: tgtLabel, toGroup: tgtGroup,
        spec: virtualVideoSpec(src, tgt, tgtLabel),
      });
    }
  }
  return out;
}

/* ==========================================================================
   Document — PDF, bureautique, texte, images et archives
   ========================================================================== */

const DOC_FORMATS = {
  pdf: ['PDF', 'PDF'],
  docx: ['Word (DOCX)', 'Bureautique'], pptx: ['PowerPoint (PPTX)', 'Bureautique'],
  xlsx: ['Excel (XLSX)', 'Bureautique'], xls: ['Excel (XLS)', 'Bureautique'],
  odt: ['ODT', 'Bureautique'], epub: ['EPUB', 'Bureautique'], rtf: ['RTF', 'Bureautique'],
  txt: ['TXT', 'Texte'], md: ['Markdown', 'Texte'], html: ['HTML', 'Texte'], csv: ['CSV', 'Texte'],
  jpg: ['JPG', 'Images'], png: ['PNG', 'Images'], webp: ['WebP', 'Images'], avif: ['AVIF', 'Images'],
  heic: ['HEIC', 'Images'], bmp: ['BMP', 'Images'], tiff: ['TIFF', 'Images'], gif: ['GIF', 'Images'],
  svg: ['SVG', 'Images'], ico: ['ICO', 'Images'], base64: ['Base64', 'Images'],
  zip: ['ZIP', 'Archives'], rar: ['RAR', 'Archives'], '7z': ['7Z', 'Archives'],
  tar: ['TAR', 'Archives'], gz: ['GZ', 'Archives'], targz: ['TAR.GZ', 'Archives'],
};

const IMG_FORMATS = {
  jpg: 'JPG', png: 'PNG', webp: 'WebP', avif: 'AVIF', heic: 'HEIC',
  bmp: 'BMP', tiff: 'TIFF', gif: 'GIF', svg: 'SVG', ico: 'ICO',
};
const IMG_TARGETS = ['png', 'jpg', 'webp', 'avif', 'ico'];

function virtualImageSpec(src, tgt) {
  const srcLabel = IMG_FORMATS[src];
  const tgtLabel = IMG_FORMATS[tgt];
  let limitations;
  if (tgt === 'ico') limitations = 'L’image est centrée dans une icône carrée, sans déformation ; la transparence autour est conservée. Le format ICO ne stocke pas de métadonnées EXIF.';
  else if (tgt === 'png') limitations = 'Le PNG est sans perte et peut être plus lourd que le format d’origine ; la transparence est conservée.';
  else if (tgt === 'jpg') limitations = 'Les zones transparentes deviennent blanches. Le JPG ne gère pas la transparence ; la qualité et les dimensions sont réglables.';
  else if (tgt === 'avif') limitations = 'Encodage AVIF local par WebAssembly (téléchargé au premier usage). L’encodage peut prendre quelques secondes ; la qualité et les dimensions sont réglables.';
  else limitations = 'Le WebP est pris en charge par tous les navigateurs récents ; la qualité et les dimensions sont réglables.';
  const options = tgt === 'ico' ? ['icoSize'] : (tgt === 'png' ? ['dimensions'] : ['quality', 'dimensions']);
  return {
    id: `pair-image-${src}-${tgt}`,
    title: `${srcLabel} vers ${tgtLabel}`,
    subcategory: 'images', icon: 'Image', accent: 'yellow', engine: 'image',
    from: [`image:${src}`], to: tgt, accept: acceptForTokens([`image:${src}`]), maxBytes: MAX_IMAGE_BYTES,
    options,
    description: `Convertissez une image ${srcLabel} en ${tgtLabel} dans votre navigateur, avec aperçu et dimensions au choix.`,
    limitations: `${limitations} Conversion locale (Canvas/WebAssembly) ; les métadonnées EXIF peuvent être conservées dans les sorties JPG et PNG lorsqu’elles existent, ou supprimées.`,
    keywords: [],
  };
}

function virtualToBase64Spec(src) {
  const base = specOf('image-vers-base64');
  const label = IMG_FORMATS[src];
  return {
    ...base,
    id: `pair-image-${src}-base64`,
    title: `${label} vers Base64`,
    from: [`image:${src}`],
    to: 'base64',
    accept: acceptForTokens([`image:${src}`]),
    description: `Encodez une image ${label} en texte Base64 ou en data URL prête pour le CSS ou le HTML.`,
    keywords: [],
  };
}

function virtualFromBase64Spec(tgt) {
  const base = specOf('base64-vers-image');
  const label = IMG_FORMATS[tgt];
  return {
    ...base,
    id: `pair-base64-${tgt}`,
    title: `Base64 vers ${label}`,
    to: tgt,
    fixedTarget: tgt,
    options: ['quality', 'dimensions'],
    description: `Décodez du Base64 (brut ou data URL) en image ${label}, avec aperçu et dimensions au choix.`,
    keywords: [],
  };
}

function buildDocumentPairs() {
  const out = [];
  const add = (from, to, toLabel, toGroup, target) => {
    const meta = DOC_FORMATS[from];
    out.push({
      family: 'document', from, fromLabel: meta ? meta[0] : from.toUpperCase(), fromGroup: meta ? meta[1] : 'Autres',
      to, toLabel, toGroup, ...target,
    });
  };

  /* --- PDF --- */
  add('pdf', 'docx', 'Word (DOCX)', 'Bureautique', { spec: specOf('pdf-vers-word') });
  add('pdf', 'pptx', 'PowerPoint (PPTX)', 'Bureautique', { spec: specOf('pdf-vers-pptx') });
  add('pdf', 'xlsx', 'Excel (XLSX)', 'Bureautique', { spec: specOf('pdf-vers-xlsx') });
  add('pdf', 'jpg', 'JPG', 'Images', { toolId: 'pdf-en-images', preset: { before: [{ select: '[data-field="format"]', value: 'jpeg', hide: true }] } });
  add('pdf', 'png', 'PNG', 'Images', { toolId: 'pdf-en-images', preset: { before: [{ select: '[data-field="format"]', value: 'png', hide: true }] } });
  add('pdf', 'webp', 'WebP', 'Images', { spec: specOf('pdf-vers-webp') });
  add('pdf', 'svg', 'SVG', 'Images', { spec: specOf('pdf-vers-svg') });
  add('pdf', 'txt', 'TXT', 'Texte', { spec: specOf('pdf-vers-txt') });
  add('pdf', 'html', 'HTML', 'Texte', { spec: specOf('pdf-vers-html') });
  add('pdf', 'md', 'Markdown', 'Texte', { spec: specOf('pdf-vers-markdown') });
  add('pdf', 'epub', 'EPUB', 'Bureautique', { spec: specOf('pdf-vers-epub') });
  add('pdf', 'csv', 'CSV', 'Texte', { spec: specOf('pdf-vers-csv') });

  /* --- Bureautique --- */
  add('docx', 'pdf', 'PDF', 'PDF', { toolId: 'word-vers-pdf' });
  add('docx', 'odt', 'ODT', 'Bureautique', { spec: specOf('docx-vers-odt') });
  add('docx', 'txt', 'TXT', 'Texte', { toolId: 'docx-txt', preset: { before: [{ select: '[data-field="mode"]', value: 'docx-txt', hide: true }] } });
  add('pptx', 'pdf', 'PDF', 'PDF', { spec: specOf('pptx-vers-pdf') });
  add('xlsx', 'pdf', 'PDF', 'PDF', { spec: specOf('xlsx-vers-pdf') });
  add('xlsx', 'xls', 'Excel (XLS)', 'Bureautique', { spec: specOf('xlsx-vers-xls') });
  add('xlsx', 'csv', 'CSV', 'Texte', { toolId: 'csv-excel', preset: { before: [{ select: '[data-field="mode"]', value: 'xlsx-csv', hide: true }] } });
  add('xls', 'xlsx', 'Excel (XLSX)', 'Bureautique', { spec: specOf('xls-vers-xlsx') });
  add('odt', 'pdf', 'PDF', 'PDF', { spec: specOf('odt-vers-pdf') });
  add('odt', 'docx', 'Word (DOCX)', 'Bureautique', { spec: specOf('odt-vers-docx') });
  add('epub', 'pdf', 'PDF', 'PDF', { spec: specOf('epub-vers-pdf') });
  add('rtf', 'pdf', 'PDF', 'PDF', { spec: specOf('rtf-vers-pdf') });

  /* --- Texte et données --- */
  add('txt', 'pdf', 'PDF', 'PDF', { spec: specOf('txt-vers-pdf') });
  add('txt', 'docx', 'Word (DOCX)', 'Bureautique', { toolId: 'docx-txt', preset: { before: [{ select: '[data-field="mode"]', value: 'txt-docx', hide: true }] } });
  add('txt', 'html', 'HTML', 'Texte', { spec: specOf('txt-vers-html') });
  add('md', 'pdf', 'PDF', 'PDF', { spec: specOf('markdown-vers-pdf') });
  add('md', 'html', 'HTML', 'Texte', { toolId: 'markdown-html' });
  add('html', 'pdf', 'PDF', 'PDF', { spec: specOf('html-vers-pdf') });
  add('html', 'txt', 'TXT', 'Texte', { spec: specOf('html-vers-txt') });
  add('html', 'md', 'Markdown', 'Texte', { spec: specOf('html-vers-markdown') });
  add('csv', 'pdf', 'PDF', 'PDF', { spec: specOf('csv-vers-pdf') });
  add('csv', 'xlsx', 'Excel (XLSX)', 'Bureautique', { toolId: 'csv-excel', preset: { before: [{ select: '[data-field="mode"]', value: 'csv-xlsx', hide: true }] } });

  /* --- Images : toutes les conversions Canvas/WASM prises en charge --- */
  for (const src of Object.keys(IMG_FORMATS)) {
    for (const tgt of IMG_TARGETS) {
      if (src === tgt) continue;
      if (src === 'svg' && tgt === 'png') {
        add(src, tgt, IMG_FORMATS[tgt], 'Images', { toolId: 'svg-vers-png' });
        continue;
      }
      const existing = CONVERTER_SPECS.find((item) => item.engine === 'image'
        && item.op !== 'to-base64' && item.op !== 'from-base64'
        && item.to === tgt && item.from.length === 1 && item.from[0] === `image:${src}`);
      add(src, tgt, IMG_FORMATS[tgt], 'Images', { spec: existing || virtualImageSpec(src, tgt) });
    }
  }
  for (const src of Object.keys(IMG_FORMATS)) {
    add(src, 'base64', 'Base64', 'Images', { spec: virtualToBase64Spec(src) });
  }
  add('base64', 'png', 'PNG', 'Images', { spec: virtualFromBase64Spec('png') });
  add('base64', 'jpg', 'JPG', 'Images', { spec: virtualFromBase64Spec('jpg') });
  add('base64', 'webp', 'WebP', 'Images', { spec: virtualFromBase64Spec('webp') });

  /* --- Images vers PDF --- */
  add('jpg', 'pdf', 'PDF', 'PDF', { toolId: 'images-en-pdf' });
  add('png', 'pdf', 'PDF', 'PDF', { toolId: 'images-en-pdf' });
  add('webp', 'pdf', 'PDF', 'PDF', { toolId: 'images-en-pdf' });
  add('tiff', 'pdf', 'PDF', 'PDF', { spec: specOf('tiff-vers-pdf') });

  /* --- Archives --- */
  add('rar', 'zip', 'ZIP', 'Archives', { spec: specOf('rar-vers-zip') });
  add('zip', '7z', '7Z', 'Archives', { spec: specOf('zip-vers-7z') });
  add('7z', 'zip', 'ZIP', 'Archives', { spec: specOf('7z-vers-zip') });
  add('tar', 'zip', 'ZIP', 'Archives', { spec: specOf('tar-vers-zip') });
  add('zip', 'tar', 'TAR', 'Archives', { spec: specOf('zip-vers-tar') });
  add('gz', 'zip', 'ZIP', 'Archives', { spec: specOf('gz-vers-zip') });
  add('zip', 'gz', 'GZ', 'Archives', { spec: specOf('zip-vers-gz') });
  add('targz', 'zip', 'ZIP', 'Archives', { spec: specOf('targz-vers-zip') });
  add('zip', 'extract', 'Fichiers extraits (ZIP)', 'Archives', { toolId: 'decompression-zip' });
  add('7z', 'extract', 'Fichiers extraits', 'Archives', { spec: specOf('extract-7z') });
  add('tar', 'extract', 'Fichiers extraits', 'Archives', { spec: specOf('extract-tar') });
  add('gz', 'extract', 'Fichiers extraits', 'Archives', { spec: specOf('extract-gz') });
  add('rar', 'extract', 'Fichiers extraits', 'Archives', { spec: specOf('extract-rar') });

  return out;
}

/* ==========================================================================
   Code — données, texte, web, styles/scripts et encodages
   ========================================================================== */

const CODE_FORMATS = {
  json: ['JSON', 'Données'], xml: ['XML', 'Données'], yaml: ['YAML', 'Données'], csv: ['CSV', 'Données'],
  html: ['HTML', 'Web'], md: ['Markdown', 'Texte'], txt: ['Texte brut', 'Texte'],
  css: ['CSS', 'Styles et scripts'], js: ['JavaScript', 'Styles et scripts'], svg: ['SVG', 'Styles et scripts'],
  base64: ['Base64', 'Encodage'], bin: ['Binaire (0/1)', 'Encodage'], ascii: ['Codes ASCII / Unicode', 'Encodage'],
  url: ['URL encodée', 'Encodage'], entities: ['HTML encodé (entités)', 'Encodage'],
  zip: ['Archive ZIP', 'Site Web'], 'html-single': ['HTML unique', 'Site Web'],
};

function buildCodePairs() {
  const out = [];
  const add = (from, to, toLabel, toGroup, target) => {
    const meta = CODE_FORMATS[from];
    out.push({
      family: 'code', from, fromLabel: meta ? meta[0] : from, fromGroup: meta ? meta[1] : 'Autres',
      to, toLabel, toGroup, ...target,
    });
  };

  add('json', 'csv', 'CSV', 'Données', { toolId: 'json-csv', preset: { before: [{ select: '#jsoncsv-mode', value: 'json-csv', hide: true }] } });
  add('json', 'xml', 'XML', 'Données', { toolId: 'xml-json', preset: { before: [{ select: '#xmljson-mode', value: 'json-xml', hide: true }, { select: '#xmljson-input', value: '{\n  "boussole": {\n    "nom": "Boussole",\n    "gratuit": true,\n    "outils": ["calculs", "conversions"]\n  }\n}' }] } });
  add('json', 'yaml', 'YAML', 'Données', { toolId: 'yaml-json', preset: { before: [{ select: '#yaml-mode', value: 'json-yaml', hide: true }, { select: '#yaml-input', value: '{\n  "nom": "Boussole",\n  "version": 2,\n  "outils": ["calculs", "conversions"],\n  "actif": true\n}' }] } });
  add('json', 'json-format', 'JSON formaté (indenté)', 'Mise en forme', { toolId: 'editeur-json', preset: { clickAfter: '[data-json="format"]' } });
  add('json', 'json-minify', 'JSON minifié', 'Mise en forme', { toolId: 'editeur-json', preset: { clickAfter: '[data-json="minify"]' } });

  add('csv', 'json', 'JSON', 'Données', { toolId: 'json-csv', preset: { before: [{ select: '#jsoncsv-mode', value: 'csv-json', hide: true }, { select: '#jsoncsv-input', value: 'nom,ville,âge\nCamille,Lyon,32\nNoah,Nantes,27' }] } });

  add('xml', 'json', 'JSON', 'Données', { toolId: 'xml-json', preset: { before: [{ select: '#xmljson-mode', value: 'xml-json', hide: true }] } });
  add('xml', 'xml-format', 'XML formaté (indenté)', 'Mise en forme', { spec: specOf('xml-formatter') });
  add('xml', 'xml-minify', 'XML minifié', 'Mise en forme', { spec: specOf('xml-minifier') });

  add('yaml', 'json', 'JSON', 'Données', { toolId: 'yaml-json', preset: { before: [{ select: '#yaml-mode', value: 'yaml-json', hide: true }] } });

  add('html', 'txt', 'TXT', 'Texte', { spec: specOf('html-vers-txt') });
  add('html', 'md', 'Markdown', 'Texte', { spec: specOf('html-vers-markdown') });
  add('html', 'html-format', 'HTML formaté (indenté)', 'Mise en forme', { toolId: 'formateur-html' });
  add('html', 'html-minify', 'HTML minifié', 'Mise en forme', { toolId: 'html-minifier' });
  add('md', 'html', 'HTML', 'Web', { toolId: 'markdown-html' });

  add('txt', 'html', 'HTML', 'Web', { spec: specOf('txt-vers-html') });
  add('txt', 'base64', 'Base64', 'Encodage', { toolId: 'base64', preset: { before: [{ select: '#b64-mode', value: 'encode', hide: true }], clickAfter: '#b64-run' } });
  add('txt', 'bin', 'Binaire (0/1)', 'Encodage', { toolId: 'texte-binaire', preset: { before: [{ select: '[data-field="mode"]', value: 'encode', hide: true }] } });
  add('txt', 'ascii', 'Codes ASCII / Unicode (décimal)', 'Encodage', { toolId: 'texte-ascii', preset: { before: [{ select: '[data-field="mode"]', value: 'decimal', hide: true }] } });
  add('txt', 'url', 'URL encodée', 'Encodage', { toolId: 'url-codec', preset: { before: [{ select: '[data-field="mode"]', value: 'encode', hide: true }] } });
  add('txt', 'entities', 'HTML encodé (entités)', 'Encodage', { toolId: 'html-codec', preset: { before: [{ select: '[data-field="mode"]', value: 'encode', hide: true }] } });

  add('base64', 'txt', 'Texte décodé', 'Texte', { toolId: 'base64', preset: { before: [{ select: '#b64-mode', value: 'decode', hide: true }, { select: '#b64-input', value: 'Qm9uam91ciBCb3Vzc29sZSAh' }], clickAfter: '#b64-run' } });
  add('bin', 'txt', 'Texte', 'Texte', { toolId: 'texte-binaire', preset: { before: [{ select: '[data-field="mode"]', value: 'decode', hide: true }, { select: '[data-tt="input"]', value: '01000010 01101111 01101110 01101010 01101111 01110101 01110010' }] } });
  add('ascii', 'txt', 'Texte', 'Texte', { toolId: 'texte-ascii', preset: { before: [{ select: '[data-field="mode"]', value: 'decode', hide: true }, { select: '[data-tt="input"]', value: '66 111 110 106 111 117 114' }] } });
  add('url', 'txt', 'Texte décodé', 'Texte', { toolId: 'url-codec', preset: { before: [{ select: '[data-field="mode"]', value: 'decode', hide: true }, { select: '[data-tt="input"]', value: 'Bonjour%20le%20monde%20%26%20plus%20%3F' }] } });
  add('entities', 'txt', 'Texte décodé', 'Texte', { toolId: 'html-codec', preset: { before: [{ select: '[data-field="mode"]', value: 'decode', hide: true }, { select: '[data-tt="input"]', value: '&lt;p&gt;Bonjour &amp; &quot;bienvenue&quot;&lt;/p&gt;' }] } });

  add('css', 'scss', 'SCSS', 'Styles et scripts', { spec: specOf('css-vers-scss') });
  add('css', 'css-format', 'CSS formaté (indenté)', 'Mise en forme', { toolId: 'formateur-css' });
  add('css', 'css-minify', 'CSS minifié', 'Mise en forme', { toolId: 'minificateur-css' });
  add('js', 'js-format', 'JavaScript formaté (indenté)', 'Mise en forme', { toolId: 'formateur-js' });
  add('js', 'js-minify', 'JavaScript minifié', 'Mise en forme', { toolId: 'minificateur-js' });
  add('svg', 'svg-optimize', 'SVG optimisé', 'Mise en forme', { toolId: 'optimiseur-svg' });

  /* --- Sites Web : paquets ZIP, HTML autonome et site hors ligne --- */
  add('zip', 'html-single', 'HTML unique (fichier autonome)', 'Site Web', { toolId: 'zip-to-single-html' });
  add('html-single', 'zip', 'Projet Web (ZIP)', 'Site Web', { toolId: 'single-html-to-zip' });
  add('html', 'offline', 'Site hors ligne (ZIP)', 'Site Web', { toolId: 'html-to-offline-website' });
  add('zip', 'offline', 'Site hors ligne (ZIP)', 'Site Web', { toolId: 'html-to-offline-website' });

  return out;
}

/* ==========================================================================
   Assemblage et API publique
   ========================================================================== */

export const CONVERTER_PAIRS = [
  ...buildAudioPairs(),
  ...buildVideoPairs(),
  ...buildDocumentPairs(),
  ...buildCodePairs(),
];

const PAIR_BY_KEY = new Map();
for (const pair of CONVERTER_PAIRS) {
  const key = `${pair.family}|${pair.from}|${pair.to}`;
  if (PAIR_BY_KEY.has(key)) throw new Error(`Paire de conversion en double : ${key}`);
  PAIR_BY_KEY.set(key, pair);
}

export function getConverterFamily(id) {
  return CONVERTER_FAMILY_BY_ID[id] || null;
}

export function getConverterPairs(familyId, fromId = null) {
  return CONVERTER_PAIRS.filter((pair) => pair.family === familyId && (fromId === null || pair.from === fromId));
}

export function findConverterPair(familyId, fromId, toId) {
  return PAIR_BY_KEY.get(`${familyId}|${fromId}|${toId}`) || null;
}

/** Sources uniques d’une famille, dans l’ordre de déclaration des paires. */
export function getConverterSources(familyId) {
  const seen = new Set();
  const list = [];
  for (const pair of getConverterPairs(familyId)) {
    if (seen.has(pair.from)) continue;
    seen.add(pair.from);
    list.push({ id: pair.from, label: pair.fromLabel, group: pair.fromGroup });
  }
  return list;
}

/** Cibles uniques pour un format de départ donné. */
export function getConverterTargets(familyId, fromId) {
  const seen = new Set();
  const list = [];
  for (const pair of getConverterPairs(familyId, fromId)) {
    if (seen.has(pair.to)) continue;
    seen.add(pair.to);
    list.push({ id: pair.to, label: pair.toLabel, group: pair.toGroup });
  }
  return list;
}

export function getFamilyPairCount(familyId, fromId = null) {
  return getConverterPairs(familyId, fromId).length;
}
