/* Boussole — registre des convertisseurs de fichiers.
   Chaque outil décrit : ses formats d’entrée réels, son moteur, ses options
   et ses limites connues. Les outils existants équivalents sont réutilisés
   (voir EXISTING_CONVERTER_SUBCATEGORY) au lieu d’être dupliqués. */

import {
  MAX_TEXT_BYTES, MAX_IMAGE_BYTES, MAX_DOC_BYTES, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES, MAX_ARCHIVE_BYTES,
} from './core.js';

export const CONVERTER_CATEGORY = 'Convertisseurs de fichiers';
export const CONVERTER_SLUG = 'convertisseurs-de-fichiers';

export const CONVERTER_SUBCATEGORIES = [
  { id: 'pdf', label: 'Convertisseurs PDF', icon: 'FileText', accent: 'red', description: 'PDF vers Word, PowerPoint, Excel, images, texte, HTML, Markdown, EPUB ou CSV, et images vers PDF.' },
  { id: 'documents', label: 'Convertisseurs de documents', icon: 'FileType', accent: 'blue', description: 'Word, PowerPoint, Excel, ODT, RTF, TXT, Markdown, HTML, EPUB et CSV vers PDF ou entre formats bureautiques.' },
  { id: 'images', label: 'Convertisseurs d’images', icon: 'Image', accent: 'yellow', description: 'JPG, PNG, WebP, AVIF, HEIC, GIF, BMP, TIFF, SVG, ICO et Base64, avec qualité et dimensions au choix.' },
  { id: 'audio', label: 'Convertisseurs audio', icon: 'Headphones', accent: 'blue', description: 'MP3, WAV, M4A, FLAC, OGG, AAC, WMA, AIFF et OPUS, avec débit réglable de 128 à 320 kbps.' },
  { id: 'video', label: 'Convertisseurs vidéo', icon: 'Clapperboard', accent: 'red', description: 'MP4, WebM, MOV, MKV, AVI, FLV, WMV, MPEG, 3GP, M4V, GIF, MP3 et WAV, avec résolution au choix.' },
  { id: 'archives', label: 'Convertisseurs d’archives', icon: 'FolderArchive', accent: 'ink', description: 'ZIP, 7Z, TAR, GZ, TAR.GZ et RAR : conversion et extraction locales avec protections anti-bombe.' },
  { id: 'data', label: 'Données et formats techniques', icon: 'Braces', accent: 'yellow', description: 'JSON, XML, YAML, CSV, XLS/XLSX, HTML, Markdown, CSS/SCSS et minificateurs.' },
];

export const CONVERTER_SUBCATEGORY_BY_ID = Object.fromEntries(CONVERTER_SUBCATEGORIES.map((item) => [item.id, item]));

/* Outils déjà présents sur Boussole, déplacés dans le nouveau dossier sans
   modifier leur code ni leurs identifiants. */
export const EXISTING_CONVERTER_SUBCATEGORY = {
  'pdf-en-images': 'pdf',
  'images-en-pdf': 'pdf',
  'word-vers-pdf': 'documents',
  'docx-txt': 'documents',
  'svg-vers-png': 'images',
  'decompression-zip': 'archives',
  'json-csv': 'data',
  'xml-json': 'data',
  'yaml-json': 'data',
  'csv-excel': 'data',
  'markdown-html': 'data',
  'editeur-json': 'data',
  'html-minifier': 'data',
  'minificateur-css': 'data',
  'minificateur-js': 'data',
  'optimiseur-svg': 'data',
  'base64': 'data',
  'html-codec': 'data',
  'url-codec': 'data',
  'texte-binaire': 'data',
  'texte-ascii': 'data',
  'formateur-html': 'data',
  'formateur-css': 'data',
  'formateur-js': 'data',
  'zip-to-single-html': 'data',
  'single-html-to-zip': 'data',
  'html-to-offline-website': 'data',
};

/* Mots-clés de recherche ajoutés au catalogue pour les outils existants
   (sans toucher à leur fiche d’origine). */
export const CONVERTER_ALIASES = {
  'pdf-en-images': ['pdf to jpg', 'pdf to png', 'pdf vers jpg', 'pdf en png', 'extraire images pdf'],
  'images-en-pdf': ['jpg to pdf', 'png to pdf', 'webp to pdf', 'image to pdf', 'jpg en pdf', 'png en pdf'],
  'word-vers-pdf': ['word to pdf', 'docx to pdf', 'docx en pdf', 'convertir word pdf'],
  'svg-vers-png': ['svg to png', 'svg en png', 'convertir svg'],
  'decompression-zip': ['extract zip', 'extraire zip', 'unzip', 'décompresser archive'],
  'json-csv': ['json to csv', 'csv to json', 'json vers csv', 'csv vers json'],
  'xml-json': ['xml to json', 'json to xml', 'xml vers json', 'json vers xml'],
  'yaml-json': ['yaml to json', 'json to yaml', 'yaml vers json', 'json vers yaml'],
  'csv-excel': ['xlsx to csv', 'csv to xlsx', 'excel vers csv', 'csv vers excel'],
  'markdown-html': ['markdown to html', 'markdown vers html', 'md to html'],
  'editeur-json': ['json formatter', 'json minifier', 'formater json', 'minifier json', 'json beautifier'],
  'html-minifier': ['html minifier', 'minifier html', 'compresser html'],
  'minificateur-css': ['css minifier', 'minifier css', 'compresser css'],
  'minificateur-js': ['javascript minifier', 'js minifier', 'minifier javascript'],
  'optimiseur-svg': ['svg optimizer', 'optimiser svg', 'compresser svg'],
  'docx-txt': ['docx to txt', 'txt to docx', 'word to text', 'word vers txt', 'texte vers word'],
  'extraction-texte': ['extract text', 'extraire texte pdf', 'texte depuis fichier', 'fichier vers texte'],
  'base64': ['text to base64', 'base64 to text', 'base64 encoder', 'base64 decoder', 'texte en base64'],
  'html-codec': ['html encoder', 'html decode', 'entites html', 'encoder html', 'decoder html'],
  'url-codec': ['url encode', 'url decode', 'encoder url', 'decoder url', 'url encoder'],
  'texte-binaire': ['text to binary', 'binary to text', 'texte en binaire', 'binaire en texte'],
  'texte-ascii': ['text to ascii', 'ascii to text', 'texte en ascii', 'ascii en texte', 'codes unicode'],
  'formateur-html': ['html formatter', 'formater html', 'indenter html', 'html beautifier'],
  'formateur-css': ['css formatter', 'formater css', 'indenter css', 'css beautifier'],
  'formateur-js': ['javascript formatter', 'js formatter', 'formater javascript', 'formater js'],
  'zip-to-single-html': ['zip to html', 'zip vers html', 'html unique', 'single html', 'site autonome'],
  'single-html-to-zip': ['html to zip', 'html vers zip', 'html unique vers zip', 'projet web zip'],
  'html-to-offline-website': ['html hors ligne', 'site hors connexion', 'offline website', 'site hors ligne'],
};

const ACCEPT = {
  pdf: '.pdf,application/pdf',
  docx: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: '.xls,application/vnd.ms-excel',
  odt: '.odt,application/vnd.oasis.opendocument.text',
  epub: '.epub,application/epub+zip',
  rtf: '.rtf,application/rtf,text/rtf',
  txt: '.txt,text/plain',
  md: '.md,.markdown,text/markdown,text/x-markdown',
  html: '.html,.htm,text/html',
  css: '.css,text/css',
  scss: '.scss,text/x-scss',
  csv: '.csv,text/csv',
  json: '.json,application/json',
  xml: '.xml,application/xml,text/xml',
  yaml: '.yaml,.yml,application/yaml,text/yaml',
  base64: '.txt,.b64,.base64,text/plain',
  'image:jpg': '.jpg,.jpeg,.jpe,.jfif,image/jpeg',
  'image:png': '.png,image/png',
  'image:webp': '.webp,image/webp',
  'image:gif': '.gif,image/gif',
  'image:bmp': '.bmp,image/bmp',
  'image:tiff': '.tif,.tiff,image/tiff',
  'image:ico': '.ico,image/x-icon,image/vnd.microsoft.icon',
  'image:svg': '.svg,image/svg+xml',
  'image:avif': '.avif,image/avif',
  'image:heic': '.heic,.heif,.hif,image/heic,image/heif',
  image: '.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff,.ico,.svg,image/*',
  'audio:mp3': '.mp3,audio/mpeg',
  'audio:wav': '.wav,.wave,audio/wav,audio/x-wav',
  'audio:m4a': '.m4a,.m4b,audio/mp4,audio/x-m4a',
  'audio:flac': '.flac,audio/flac',
  'audio:ogg': '.ogg,.oga,audio/ogg',
  'audio:aac': '.aac,audio/aac',
  'audio:wma': '.wma,audio/x-ms-wma',
  'audio:aiff': '.aiff,.aif,.aifc,audio/aiff,audio/x-aiff',
  'audio:opus': '.opus,audio/opus',
  'audio:oggopus': '.ogg,.oga,.opus,audio/ogg,audio/opus',
  audio: '.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.wma,.aiff,.aif,audio/*',
  'video:mp4': '.mp4,application/mp4,video/mp4',
  'video:webm': '.webm,video/webm',
  'video:mov': '.mov,.qt,video/quicktime',
  'video:mkv': '.mkv,video/x-matroska',
  'video:avi': '.avi,video/x-msvideo',
  'video:flv': '.flv,video/x-flv',
  'video:wmv': '.wmv,video/x-ms-wmv',
  'video:mpeg': '.mpeg,.mpg,.mpe,video/mpeg',
  'video:3gp': '.3gp,.3g2,video/3gpp,video/3gpp2',
  'video:m4v': '.m4v,video/x-m4v',
  video: '.mp4,.webm,.mov,.mkv,.avi,.flv,.wmv,.mpeg,.mpg,.3gp,.3g2,.m4v,video/*',
  zip: '.zip,application/zip,application/x-zip-compressed',
  rar: '.rar,application/vnd.rar,application/x-rar-compressed',
  '7z': '.7z,application/x-7z-compressed',
  tar: '.tar,application/x-tar',
  gz: '.gz,.gzip,application/gzip',
  targz: '.tar.gz,.tgz,application/gzip,application/x-gzip',
};

const acceptFor = (from = []) => [...new Set(from.map((item) => ACCEPT[item] || '').join(',').split(',').filter(Boolean))].join(',');

const specs = [];
const add = (def) => {
  const sub = CONVERTER_SUBCATEGORY_BY_ID[def.subcategory];
  specs.push({
    accent: sub?.accent || 'blue',
    keywords: [],
    options: [],
    ...def,
    accept: def.accept || acceptFor(def.from),
  });
};

const md = (extra) => ['fichier', 'convertir', 'conversion', 'local', 'sans envoi', 'gratuit', ...(extra || [])];

/* ==========================================================================
   PDF et documents
   ========================================================================== */

add({
  id: 'pdf-vers-word', title: 'PDF vers Word (DOCX)', subcategory: 'pdf', icon: 'FileType', accent: 'blue',
  engine: 'documents', op: 'pdf->docx', from: ['pdf'], to: 'docx', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez le texte d’un PDF en vrai document Word .docx modifiable, avec titres et sauts de page.',
  keywords: md(['pdf to word', 'pdf vers word', 'pdf en docx', 'pdf to docx', 'word', 'docx', 'éditable', 'texte']),
  limitations: 'Le texte, les paragraphes et les titres détectés sont repris dans un vrai fichier .docx. Les images, colonnes, tableaux et polices d’origine ne sont pas reproduits à l’identique. Un PDF scanné sans texte sélectionnable n’est pas convertible.',
  metadataNote: 'Conserver ajoute le titre du document dans les propriétés Word ; Supprimer les omet.',
});

add({
  id: 'pdf-vers-pptx', title: 'PDF vers PowerPoint (PPTX)', subcategory: 'pdf', icon: 'Clapperboard', accent: 'red',
  engine: 'documents', op: 'pdf->pptx', from: ['pdf'], to: 'pptx', maxBytes: MAX_DOC_BYTES,
  description: 'Créez une présentation PowerPoint où chaque page du PDF devient une diapositive fidèle, avec le texte extractible en notes.',
  keywords: md(['pdf to powerpoint', 'pdf to pptx', 'pdf vers powerpoint', 'pdf en pptx', 'diaporama', 'slides']),
  options: ['pdfScale', 'quality'],
  limitations: 'Chaque page est une image de diapositive : le rendu visuel est fidèle, mais le texte n’est pas modifiable dans PowerPoint (il est ajouté aux notes quand il est extractible).',
});

add({
  id: 'pdf-vers-xlsx', title: 'PDF vers Excel (XLSX)', subcategory: 'pdf', icon: 'FileSpreadsheet', accent: 'yellow',
  engine: 'documents', op: 'pdf->xlsx', from: ['pdf'], to: 'xlsx', maxBytes: MAX_DOC_BYTES,
  description: 'Extrayez les tableaux d’un PDF vers un classeur Excel .xlsx, une feuille par page.',
  keywords: md(['pdf to excel', 'pdf to xlsx', 'pdf vers excel', 'pdf en xlsx', 'tableau', 'tableur']),
  limitations: 'Les colonnes et cellules sont déduites de la position du texte : un PDF bien aligné donne un bon résultat, un PDF scanné ou sans colonnes lisibles ne peut pas être converti. Vérifiez les valeurs.',
});

add({
  id: 'pdf-vers-webp', title: 'PDF vers WEBP', subcategory: 'pdf', icon: 'FileImage', accent: 'yellow',
  engine: 'documents', op: 'pdf->webp', from: ['pdf'], to: 'webp', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez chaque page d’un PDF en image WebP légère, avec qualité et résolution réglables.',
  keywords: md(['pdf to webp', 'pdf vers webp', 'pdf en webp', 'image']),
  options: ['pdfScale', 'quality'],
  limitations: 'Chaque page devient une image WebP : le texte n’est plus sélectionnable et les liens ne sont pas conservés.',
});

add({
  id: 'pdf-vers-svg', title: 'PDF vers SVG', subcategory: 'pdf', icon: 'Shapes', accent: 'blue',
  engine: 'documents', op: 'pdf->svg', from: ['pdf'], to: 'svg', maxBytes: MAX_DOC_BYTES,
  description: 'Encapsulez chaque page PDF dans un fichier SVG aux dimensions exactes de la page.',
  keywords: md(['pdf to svg', 'pdf vers svg', 'pdf en svg', 'vectoriel', 'image vectorielle']),
  options: ['pdfScale'],
  limitations: 'Le PDF est rendu en bitmap puis placé dans un SVG : le fichier est valide et net à la résolution choisie, mais les tracés ne sont pas vectorisés (pas de texte ni de formes éditables).',
});

add({
  id: 'pdf-vers-txt', title: 'PDF vers TXT', subcategory: 'pdf', icon: 'FileText', accent: 'ink',
  engine: 'documents', op: 'pdf->txt', from: ['pdf'], to: 'txt', maxBytes: MAX_DOC_BYTES,
  description: 'Extrayez tout le texte sélectionnable d’un PDF dans un fichier .txt, page par page.',
  keywords: md(['pdf to txt', 'pdf to text', 'pdf vers texte', 'extraire texte pdf', 'texte']),
  limitations: 'Seul le texte sélectionnable est extrait, sans mise en page. Un PDF scanné (image) nécessite une OCR, indisponible ici.',
});

add({
  id: 'pdf-vers-html', title: 'PDF vers HTML', subcategory: 'pdf', icon: 'FileCode', accent: 'blue',
  engine: 'documents', op: 'pdf->html', from: ['pdf'], to: 'html', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un PDF en page HTML autonome, avec le texte positionné comme dans le document.',
  keywords: md(['pdf to html', 'pdf vers html', 'pdf en html', 'page web']),
  limitations: 'Le texte est positionné pour reproduire la mise en page ; les images et polices intégrées ne sont pas extraites et les liens ne sont pas recréés. Un PDF scanné sans texte n’est pas convertible.',
});

add({
  id: 'pdf-vers-markdown', title: 'PDF vers Markdown', subcategory: 'pdf', icon: 'FileCode', accent: 'ink',
  engine: 'documents', op: 'pdf->markdown', from: ['pdf'], to: 'md', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez le texte d’un PDF en Markdown propre, avec titres et paragraphes déduits de la mise en forme.',
  keywords: md(['pdf to markdown', 'pdf vers markdown', 'pdf en md', 'pdf vers md']),
  limitations: 'Titres, listes et paragraphes sont déduits de la taille et de la position du texte. Les images, tableaux, colonnes et notes de bas de page ne sont pas reconstitués.',
});

add({
  id: 'pdf-vers-epub', title: 'PDF vers EPUB', subcategory: 'pdf', icon: 'BookOpen', accent: 'yellow',
  engine: 'documents', op: 'pdf->epub', from: ['pdf'], to: 'epub', maxBytes: MAX_DOC_BYTES,
  description: 'Créez un livre numérique EPUB lisible sur liseuse à partir du texte d’un PDF, un chapitre par page.',
  keywords: md(['pdf to epub', 'pdf vers epub', 'livre numérique', 'liseuse', 'ebook']),
  limitations: 'Le texte est remis en page de façon réorganisable, un chapitre par page ; les images, tableaux et la mise en page d’origine ne sont pas repris. Un PDF scanné sans texte n’est pas convertible.',
});

add({
  id: 'pdf-vers-csv', title: 'PDF vers CSV', subcategory: 'pdf', icon: 'FileSpreadsheet', accent: 'ink',
  engine: 'documents', op: 'pdf->csv', from: ['pdf'], to: 'csv', maxBytes: MAX_DOC_BYTES,
  description: 'Extrayez un tableau PDF vers un fichier CSV, lorsque le texte est structuré en lignes et colonnes.',
  keywords: md(['pdf to csv', 'pdf vers csv', 'pdf en csv', 'tableau', 'données']),
  options: ['delimiter'],
  limitations: 'Fonctionne lorsque le PDF contient un tableau en texte sélectionnable avec des colonnes reconnaissables. Les colonnes sont déduites des positions : vérifiez le résultat. Un PDF scanné ou sans tableau clair est refusé avec une explication.',
});

add({
  id: 'tiff-vers-pdf', title: 'TIFF vers PDF', subcategory: 'pdf', icon: 'FileImage', accent: 'red',
  engine: 'documents', op: 'tiff->pdf', from: ['image:tiff'], to: 'pdf', maxBytes: MAX_IMAGE_BYTES,
  description: 'Convertissez une image TIFF (mono-page ou multi-pages) en PDF lisible partout.',
  keywords: md(['tiff to pdf', 'tif to pdf', 'tiff vers pdf', 'tif en pdf', 'scan', 'fax']),
  options: ['quality'],
  limitations: 'Chaque page TIFF devient une page PDF à ses dimensions. Les images sont ré-encodées en JPEG (qualité réglable) : les zones transparentes deviennent blanches.',
});

add({
  id: 'pptx-vers-pdf', title: 'PowerPoint vers PDF', subcategory: 'documents', icon: 'Clapperboard', accent: 'red',
  engine: 'documents', op: 'pptx->pdf', from: ['pptx'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez une présentation PowerPoint .pptx en PDF paysage, une page par diapositive.',
  keywords: md(['powerpoint to pdf', 'pptx to pdf', 'ppt to pdf', 'powerpoint vers pdf', 'pptx en pdf', 'diaporama']),
  limitations: 'Le texte, les images et les positions simples sont repris. Les animations, transitions, graphiques dynamiques, effets avancés et polices intégrées ne sont pas reproduits fidèlement.',
});

add({
  id: 'xlsx-vers-pdf', title: 'Excel vers PDF', subcategory: 'documents', icon: 'FileSpreadsheet', accent: 'yellow',
  engine: 'documents', op: 'xlsx->pdf', from: ['xlsx'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Mettez en page chaque feuille d’un classeur Excel .xlsx en tableau PDF propre, avec répétition des en-têtes.',
  keywords: md(['excel to pdf', 'xlsx to pdf', 'xls to pdf', 'excel vers pdf', 'xlsx en pdf', 'tableur']),
  options: ['fontSize'],
  limitations: 'Chaque feuille est mise en page en tableau sur A4 paysage. Les graphiques, images, macros, couleurs et mises en forme conditionnelles ne sont pas reproduits ; les formules sont exportées avec leur dernière valeur calculée par Excel.',
});

add({
  id: 'txt-vers-pdf', title: 'TXT vers PDF', subcategory: 'documents', icon: 'FileText', accent: 'ink',
  engine: 'documents', op: 'txt->pdf', from: ['txt'], to: 'pdf', maxBytes: MAX_TEXT_BYTES,
  description: 'Transformez un fichier texte brut en PDF A4 paginé, avec taille de police réglable.',
  keywords: md(['txt to pdf', 'text to pdf', 'texte vers pdf', 'txt en pdf', 'bloc-notes']),
  options: ['fontSize'],
  limitations: 'Le texte est mis en page sur A4 avec une police standard (caractères latins). Les caractères non latins (cyrillique, arabe, CJK, emoji) sont remplacés par « ? ».',
});

add({
  id: 'html-vers-pdf', title: 'HTML vers PDF', subcategory: 'documents', icon: 'FileCode', accent: 'blue',
  engine: 'documents', op: 'html->pdf', from: ['html'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Imprimez une page HTML locale en PDF mis en page, avec blocage des scripts et des ressources externes.',
  keywords: md(['html to pdf', 'html vers pdf', 'html en pdf', 'page web en pdf', 'imprimer html']),
  options: ['pageSetup'],
  limitations: 'Le rendu est calculé dans votre navigateur puis enregistré en pages PDF image : le texte n’est pas sélectionnable. Les scripts, iframes et ressources externes sont bloqués ; seules les images intégrées (data:) sont chargées.',
});

add({
  id: 'markdown-vers-pdf', title: 'Markdown vers PDF', subcategory: 'documents', icon: 'FileCode', accent: 'ink',
  engine: 'documents', op: 'markdown->pdf', from: ['md', 'txt'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez un document Markdown en PDF propre, avec titres, listes, tableaux, code et citations.',
  keywords: md(['markdown to pdf', 'md to pdf', 'markdown vers pdf', 'md en pdf']),
  options: ['pageSetup'],
  limitations: 'Le Markdown est rendu en HTML puis en pages PDF image (texte non sélectionnable). Le HTML brut et les scripts sont neutralisés ; les images externes ne sont pas chargées.',
});

add({
  id: 'rtf-vers-pdf', title: 'RTF vers PDF', subcategory: 'documents', icon: 'FileType', accent: 'blue',
  engine: 'documents', op: 'rtf->pdf', from: ['rtf'], to: 'pdf', maxBytes: MAX_TEXT_BYTES,
  description: 'Convertissez un document RTF en PDF A4 en conservant le texte et les paragraphes.',
  keywords: md(['rtf to pdf', 'rtf vers pdf', 'rtf en pdf', 'wordpad']),
  options: ['fontSize'],
  limitations: 'Le texte, les paragraphes et les listes simples sont repris. Les images, tableaux, couleurs, polices intégrées et styles avancés sont ignorés.',
});

add({
  id: 'odt-vers-pdf', title: 'ODT vers PDF', subcategory: 'documents', icon: 'FileType', accent: 'blue',
  engine: 'documents', op: 'odt->pdf', from: ['odt'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un document LibreOffice Writer .odt en PDF, avec titres, listes, tableaux et images intégrées.',
  keywords: md(['odt to pdf', 'odt vers pdf', 'odt en pdf', 'libreoffice', 'writer', 'openoffice']),
  options: ['pageSetup'],
  limitations: 'Le contenu est rendu dans le navigateur puis enregistré en PDF image : en-têtes, pieds de page, champs, notes et styles avancés peuvent différer de LibreOffice.',
});

add({
  id: 'odt-vers-docx', title: 'ODT vers DOCX', subcategory: 'documents', icon: 'FileType', accent: 'yellow',
  engine: 'documents', op: 'odt->docx', from: ['odt'], to: 'docx', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un document LibreOffice .odt en document Word .docx modifiable.',
  keywords: md(['odt to docx', 'odt vers docx', 'odt en docx', 'odt en word', 'libreoffice vers word']),
  limitations: 'Titres, paragraphes, listes et tableaux simples sont convertis dans un vrai fichier .docx. Images, styles avancés, en-têtes et notes peuvent être perdus.',
});

add({
  id: 'docx-vers-odt', title: 'DOCX vers ODT', subcategory: 'documents', icon: 'FileType', accent: 'blue',
  engine: 'documents', op: 'docx->odt', from: ['docx'], to: 'odt', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un document Word .docx en document LibreOffice .odt, avec titres, listes, tableaux et images.',
  keywords: md(['docx to odt', 'docx vers odt', 'docx en odt', 'word vers libreoffice', 'word vers odt']),
  limitations: 'La structure (titres, paragraphes, listes, tableaux, images) est reprise dans un fichier .odt valide. Les styles avancés, en-têtes, pieds de page, champs et objets incorporés peuvent être perdus.',
});

add({
  id: 'epub-vers-pdf', title: 'EPUB vers PDF', subcategory: 'documents', icon: 'BookOpen', accent: 'yellow',
  engine: 'documents', op: 'epub->pdf', from: ['epub'], to: 'pdf', maxBytes: MAX_DOC_BYTES,
  description: 'Transformez un livre numérique EPUB en PDF paginé, dans l’ordre des chapitres.',
  keywords: md(['epub to pdf', 'epub vers pdf', 'epub en pdf', 'ebook', 'livre numérique']),
  options: ['pageSetup'],
  limitations: 'Les chapitres sont rendus dans l’ordre de lecture puis enregistrés en PDF image. Les polices intégrées, la pagination d’origine, les scripts et les styles complexes ne sont pas repris fidèlement.',
});

add({
  id: 'csv-vers-pdf', title: 'CSV vers PDF', subcategory: 'documents', icon: 'FileSpreadsheet', accent: 'ink',
  engine: 'documents', op: 'csv->pdf', from: ['csv', 'txt'], to: 'pdf', maxBytes: MAX_TEXT_BYTES,
  description: 'Transformez un tableau CSV en PDF paysage lisible, avec en-tête répété et colonnes ajustées.',
  keywords: md(['csv to pdf', 'csv vers pdf', 'csv en pdf', 'tableau', 'tableur']),
  options: ['delimiter', 'fontSize'],
  limitations: 'Le tableau est mis en page sur A4 paysage. Les textes trop longs sont tronqués à la largeur de leur colonne ; les formules et styles ne s’appliquent pas à un CSV.',
});

/* ==========================================================================
   Images
   ========================================================================== */

const imageSpec = (id, title, from, to, options, desc, limitations, extra = {}) => add({
  id, title, subcategory: 'images', icon: extra.icon || 'Image', engine: 'image', from: [from], to,
  description: desc, keywords: md([extra.en, `${from.split(':').pop()} en ${to}`, `${from.split(':').pop()} to ${to}`, `${from.split(':').pop()} vers ${to}`, 'image', 'photo']),
  options, limitations, maxBytes: MAX_IMAGE_BYTES, ...extra,
});

imageSpec('jpg-vers-png', 'JPG vers PNG', 'image:jpg', 'png', ['dimensions'],
  'Convertissez vos photos JPG en PNG sans perte, avec transparence possible et dimensions au choix.',
  'Le PNG est sans perte et plus lourd qu’un JPG. Conversion locale par Canvas ; les métadonnées EXIF peuvent être conservées dans le PNG ou supprimées selon le réglage.', { icon: 'Image' });
imageSpec('png-vers-jpg', 'PNG vers JPG', 'image:png', 'jpg', ['quality', 'dimensions'],
  'Transformez vos images PNG en JPG léger, avec qualité et dimensions réglables.',
  'Les zones transparentes deviennent blanches. Le JPG ne gère pas la transparence.', { icon: 'Image' });
imageSpec('jpg-vers-webp', 'JPG vers WEBP', 'image:jpg', 'webp', ['quality', 'dimensions'],
  'Convertissez vos JPG en WebP moderne, plus léger à qualité visuelle équivalente.',
  'Le WebP est pris en charge par tous les navigateurs récents. La qualité et les dimensions sont réglables.', { icon: 'Image' });
imageSpec('webp-vers-jpg', 'WEBP vers JPG', 'image:webp', 'jpg', ['quality', 'dimensions'],
  'Convertissez une image WebP en JPG compatible avec tous les logiciels.',
  'Les zones transparentes deviennent blanches.', { icon: 'Image' });
imageSpec('png-vers-webp', 'PNG vers WEBP', 'image:png', 'webp', ['quality', 'dimensions'],
  'Convertissez vos PNG en WebP en conservant la transparence.',
  'La transparence est conservée (WebP avec canal alpha).', { icon: 'Image' });
imageSpec('webp-vers-png', 'WEBP vers PNG', 'image:webp', 'png', ['dimensions'],
  'Convertissez une image WebP en PNG sans perte, transparence conservée.',
  'Le PNG est sans perte et peut être plus lourd que le WebP d’origine.', { icon: 'Image' });

imageSpec('jpg-vers-avif', 'JPG vers AVIF', 'image:jpg', 'avif', ['quality', 'dimensions'],
  'Encodez vos photos JPG en AVIF, format d’image moderne très compact.',
  'Encodage AVIF local par WebAssembly (téléchargé au premier usage). L’encodage peut prendre quelques secondes ; la qualité et les dimensions sont réglables.', { icon: 'Image' });
imageSpec('png-vers-avif', 'PNG vers AVIF', 'image:png', 'avif', ['quality', 'dimensions'],
  'Convertissez vos PNG en AVIF compact, avec transparence et dimensions au choix.',
  'Encodage AVIF local par WebAssembly. La transparence est conservée si le format source en contient.', { icon: 'Image' });
imageSpec('avif-vers-jpg', 'AVIF vers JPG', 'image:avif', 'jpg', ['quality', 'dimensions'],
  'Convertissez une image AVIF en JPG universel, avec qualité réglable.',
  'Décodage AVIF local par WebAssembly ou par le navigateur. Les zones transparentes deviennent blanches.', { icon: 'Image' });
imageSpec('avif-vers-png', 'AVIF vers PNG', 'image:avif', 'png', ['dimensions'],
  'Convertissez une image AVIF en PNG sans perte, transparence conservée.',
  'Décodage AVIF local par WebAssembly ou par le navigateur.', { icon: 'Image' });

imageSpec('heic-vers-jpg', 'HEIC vers JPG', 'image:heic', 'jpg', ['quality', 'dimensions'],
  'Convertissez les photos HEIC/HEIF d’iPhone en JPG lisible partout.',
  'Décodage HEIC local (libheif WebAssembly) : les photos HEIC standard sont prises en charge ; les variantes rares ou les fichiers à profils multiples peuvent échouer. Les métadonnées EXIF peuvent être conservées dans le JPG.', { icon: 'Image' });
imageSpec('heic-vers-png', 'HEIC vers PNG', 'image:heic', 'png', ['dimensions'],
  'Convertissez une photo HEIC/HEIF en PNG sans perte.',
  'Décodage HEIC local (libheif WebAssembly). Le PNG est sans perte, donc plus lourd que le HEIC d’origine.', { icon: 'Image' });

imageSpec('bmp-vers-jpg', 'BMP vers JPG', 'image:bmp', 'jpg', ['quality', 'dimensions'],
  'Convertissez une image BMP volumineuse en JPG compact.',
  'Le BMP est décodé localement ; le JPG obtenu est beaucoup plus léger.', { icon: 'Image' });
imageSpec('bmp-vers-png', 'BMP vers PNG', 'image:bmp', 'png', ['dimensions'],
  'Convertissez une image BMP en PNG sans perte et plus compact.',
  'Le PNG est sans perte ; la conversion reste locale dans le navigateur.', { icon: 'Image' });

imageSpec('tiff-vers-jpg', 'TIFF vers JPG', 'image:tiff', 'jpg', ['quality', 'dimensions'],
  'Convertissez un TIFF en JPG léger et universel.',
  'Seule la première page d’un TIFF multi-pages est convertie. Pour un TIFF multi-pages en PDF, utilisez « TIFF vers PDF ».', { icon: 'Image' });
imageSpec('tiff-vers-png', 'TIFF vers PNG', 'image:tiff', 'png', ['dimensions'],
  'Convertissez un TIFF en PNG sans perte.',
  'Seule la première page d’un TIFF multi-pages est convertie.', { icon: 'Image' });

imageSpec('gif-vers-png', 'GIF vers PNG', 'image:gif', 'png', ['dimensions'],
  'Convertissez une image GIF en PNG sans perte.',
  'Un GIF animé est converti en PNG statique : seule la première image est conservée.', { icon: 'Image' });
imageSpec('gif-vers-jpg', 'GIF vers JPG', 'image:gif', 'jpg', ['quality', 'dimensions'],
  'Convertissez une image GIF en JPG léger.',
  'Un GIF animé est converti en JPG statique : seule la première image est conservée. Les zones transparentes deviennent blanches.', { icon: 'Image' });

imageSpec('svg-vers-jpg', 'SVG vers JPG', 'image:svg', 'jpg', ['quality', 'dimensions'],
  'Rastérisez un SVG en JPG avec la largeur, la hauteur et la qualité de votre choix.',
  'Le SVG est rendu aux dimensions demandées (sans agrandissement par défaut) puis aplati sur fond blanc. Les scripts et ressources externes du SVG ne sont pas exécutés.', { icon: 'Shapes' });

imageSpec('png-vers-ico', 'PNG vers ICO', 'image:png', 'ico', ['icoSize'],
  'Créez une icône Windows .ico à partir d’un PNG, en conservant les proportions.',
  'L’image est centrée dans une icône carrée (la transparence autour est conservée, sans déformation). Fichier ICO à image PNG, compatible Windows Vista et versions ultérieures.', { icon: 'Globe' });
imageSpec('jpg-vers-ico', 'JPG vers ICO', 'image:jpg', 'ico', ['icoSize'],
  'Créez une icône Windows .ico à partir d’un JPG, sans déformation.',
  'L’image est centrée dans une icône carrée avec des marges transparentes si nécessaire. Fichier ICO à image PNG, compatible Windows Vista et versions ultérieures.', { icon: 'Globe' });
imageSpec('ico-vers-png', 'ICO vers PNG', 'image:ico', 'png', ['dimensions'],
  'Convertissez une icône Windows ICO en PNG, avec la plus grande image disponible.',
  'Si l’ICO contient plusieurs tailles, la plus grande est utilisée.', { icon: 'Globe' });

add({
  id: 'image-vers-base64', title: 'Image vers Base64', subcategory: 'images', icon: 'Binary', accent: 'ink',
  engine: 'image', op: 'to-base64', from: ['image'], to: 'txt', maxBytes: MAX_IMAGE_BYTES,
  description: 'Encodez une image (JPG, PNG, WebP, GIF, SVG, AVIF…) en texte Base64 ou en data URL prête pour le CSS/HTML.',
  keywords: md(['image to base64', 'base64 image', 'image en base64', 'encoder base64', 'data url']),
  options: ['base64Output'],
  limitations: 'Le texte Base64 est environ 33 % plus volumineux que l’image d’origine. Les métadonnées font partie des octets encodés si l’option Conserver est active.',
});

add({
  id: 'base64-vers-image', title: 'Base64 vers Image', subcategory: 'images', icon: 'Image', accent: 'yellow',
  engine: 'image', op: 'from-base64', from: ['base64'], to: 'png', maxBytes: MAX_TEXT_BYTES,
  description: 'Décodez du Base64 (brut ou data URL) en image PNG, JPG ou WebP, avec aperçu et dimensions au choix.',
  keywords: md(['base64 to image', 'base64 vers image', 'décoder image base64', 'data url image']),
  options: ['imageFormat', 'quality', 'dimensions'],
  limitations: 'Le contenu décodé doit être une image reconnue (JPG, PNG, WebP, GIF, BMP, TIFF, ICO, AVIF, HEIC ou SVG). Les scripts SVG ne sont pas exécutés.',
});

/* ==========================================================================
   Audio (FFmpeg.wasm, chargé uniquement à la demande)
   ========================================================================== */

const audioFormats = {
  mp3: { label: 'MP3', lossy: true }, wav: { label: 'WAV', lossy: false }, m4a: { label: 'M4A', lossy: true },
  flac: { label: 'FLAC', lossy: false }, ogg: { label: 'OGG', lossy: true }, aac: { label: 'AAC', lossy: true },
  wma: { label: 'WMA', lossy: true }, aiff: { label: 'AIFF', lossy: false }, opus: { label: 'OPUS', lossy: true },
};
const MEDIA_NOTE = 'Traitement 100 % local dans votre navigateur avec FFmpeg.wasm : le moteur d’environ 30 Mo est téléchargé depuis jsDelivr au premier usage, puis mis en cache par le navigateur ; aucun fichier n’est envoyé sur Internet.';

const audioSpec = (id, title, from, to, opts, description, limitations, extra = {}) => add({
  id, title, subcategory: 'audio', icon: 'Music', accent: 'blue', engine: 'media', kind: 'audio',
  from, to, options: opts, description, limitations: `${limitations} ${MEDIA_NOTE}`, maxBytes: MAX_AUDIO_BYTES,
  keywords: md([...title.toLowerCase().split(' vers ').flatMap((part) => [`${part.trim()} to ${to}`, `${part.trim()} en ${to}`, `${part.trim()} vers ${to}`]), 'audio', 'musique', 'son']),
  ...extra,
});

audioSpec('mp3-vers-wav', 'MP3 vers WAV', ['audio:mp3'], 'wav', [],
  'Décompressez un fichier MP3 en WAV non compressé, lisible par tous les logiciels audio.',
  'Le WAV est sans perte mais beaucoup plus lourd que le MP3 source. Les pertes déjà présentes dans le MP3 ne sont pas récupérées.');
audioSpec('wav-vers-mp3', 'WAV vers MP3', ['audio:wav'], 'mp3', ['bitrate'],
  'Compressez un fichier WAV en MP3 avec un débit au choix de 128 à 320 kbps.',
  'La compression MP3 est avec perte. Choisissez 256 ou 320 kbps pour préserver la qualité.');
audioSpec('mp3-vers-m4a', 'MP3 vers M4A', ['audio:mp3'], 'm4a', ['bitrate'],
  'Convertissez un MP3 en M4A (AAC) plus compact, avec débit réglable.',
  'Le M4A utilise l’encodeur AAC natif de FFmpeg dans le navigateur. Ré-encodage avec perte.');
audioSpec('m4a-vers-mp3', 'M4A vers MP3', ['audio:m4a'], 'mp3', ['bitrate'],
  'Convertissez un fichier M4A (AAC) en MP3 compatible avec tous les lecteurs.',
  'Ré-encodage avec perte ; le débit MP3 est réglable de 128 à 320 kbps.');
audioSpec('wav-vers-flac', 'WAV vers FLAC', ['audio:wav'], 'flac', [],
  'Compressez un WAV en FLAC sans aucune perte de qualité.',
  'Le FLAC est sans perte : le fichier est plus léger que le WAV tout en conservant exactement les échantillons audio.');
audioSpec('flac-vers-mp3', 'FLAC vers MP3', ['audio:flac'], 'mp3', ['bitrate'],
  'Convertissez un FLAC sans perte en MP3 plus léger, avec débit au choix.',
  'Le MP3 est avec perte ; le débit de 128 à 320 kbps règle le compromis taille/qualité.');
audioSpec('mp3-vers-ogg', 'MP3 vers OGG', ['audio:mp3'], 'ogg', ['bitrate'],
  'Convertissez un MP3 en OGG Vorbis, format libre et compact.',
  'Ré-encodage avec perte en Ogg Vorbis ; débit réglable de 128 à 320 kbps.');
audioSpec('ogg-vers-mp3', 'OGG vers MP3', ['audio:ogg', 'audio:oggopus'], 'mp3', ['bitrate'],
  'Convertissez un fichier OGG Vorbis ou OPUS en MP3 lisible partout.',
  'Ré-encodage avec perte ; débit MP3 réglable.');
audioSpec('aac-vers-mp3', 'AAC vers MP3', ['audio:aac'], 'mp3', ['bitrate'],
  'Convertissez un flux audio AAC (.aac) en fichier MP3.',
  'Ré-encodage avec perte ; le débit MP3 est réglable.');
audioSpec('mp3-vers-aac', 'MP3 vers AAC', ['audio:mp3'], 'aac', ['bitrate'],
  'Convertissez un MP3 en flux AAC (.aac) compact, avec débit réglable.',
  'Le fichier de sortie est un flux AAC ADTS (.aac), lu par la plupart des lecteurs et téléphones.');
audioSpec('wma-vers-mp3', 'WMA vers MP3', ['audio:wma'], 'mp3', ['bitrate'],
  'Convertissez un fichier Windows Media Audio (WMA) en MP3 universel.',
  'Le WMA est décodé localement par FFmpeg puis ré-encodé en MP3 avec perte.');
audioSpec('aiff-vers-mp3', 'AIFF vers MP3', ['audio:aiff'], 'mp3', ['bitrate'],
  'Convertissez un fichier AIFF (Apple) en MP3 plus léger.',
  'Ré-encodage avec perte ; débit MP3 réglable de 128 à 320 kbps.');
audioSpec('opus-vers-mp3', 'OPUS vers MP3', ['audio:opus', 'audio:oggopus'], 'mp3', ['bitrate'],
  'Convertissez un fichier OPUS en MP3 compatible avec tous les lecteurs.',
  'Ré-encodage avec perte ; le débit MP3 est réglable.');
audioSpec('mp3-vers-opus', 'MP3 vers OPUS', ['audio:mp3'], 'opus', ['bitrate'],
  'Convertissez un MP3 en OPUS, format libre très efficace à bas débit.',
  'Le fichier de sortie est un flux OPUS dans un conteneur Ogg (.opus). Ré-encodage avec perte.');
audioSpec('audio-vers-wav', 'Audio vers WAV', ['audio'], 'wav', [],
  'Convertissez n’importe quel format audio pris en charge (MP3, M4A, FLAC, OGG, AAC, WMA, AIFF, OPUS…) en WAV.',
  'Le WAV est non compressé et plus lourd. Les formats exotiques non pris en charge par FFmpeg sont refusés avec un message clair.');
audioSpec('audio-vers-m4a', 'Audio vers M4A', ['audio'], 'm4a', ['bitrate'],
  'Convertissez n’importe quel fichier audio en M4A (AAC) compact, avec débit réglable.',
  'Ré-encodage avec perte en AAC dans un conteneur MP4 audio (.m4a).');
audioSpec('audio-vers-flac', 'Audio vers FLAC', ['audio'], 'flac', [],
  'Convertissez un fichier audio en FLAC sans perte de qualité.',
  'Le FLAC est sans perte. Un format source avec perte (MP3, AAC…) ne regagne pas la qualité perdue : le FLAC conserve simplement le signal décodé.');

const videoSpec = (id, title, from, to, opts, description, limitations, extra = {}) => add({
  id, title, subcategory: 'video', icon: 'Film', accent: 'red', engine: 'media', kind: 'video',
  from, to, options: opts, description, limitations: `${limitations} ${MEDIA_NOTE}`, maxBytes: MAX_VIDEO_BYTES,
  keywords: md([...title.toLowerCase().split(' vers ').flatMap((part) => [`${part.trim()} to ${to}`, `${part.trim()} en ${to}`, `${part.trim()} vers ${to}`]), 'vidéo', 'video', 'film']),
  ...extra,
});

const VIDEO_RES = ['resolution'];
const VIDEO_OUT_NOTE = 'Ré-encodage vidéo H.264/AAC (MP4, MOV, MKV, AVI…) ou VP8/Vorbis (WebM) avec perte maîtrisée ; la résolution choisie est un plafond, le fichier n’est jamais agrandi. Les sous-titres et pistes multiples ne sont pas repris.';

videoSpec('mp4-vers-mp3', 'MP4 vers MP3', ['video:mp4'], 'mp3', ['bitrate'],
  'Extrayez la bande son d’une vidéo MP4 en fichier MP3, avec débit réglable.',
  'Seule la piste audio principale est extraite et ré-encodée en MP3. La vidéo est ignorée.');
videoSpec('mp4-vers-wav', 'MP4 vers WAV', ['video:mp4'], 'wav', [],
  'Extrayez la bande son d’une vidéo MP4 en WAV non compressé.',
  'Seule la piste audio principale est extraite. Le WAV est nettement plus lourd que la piste d’origine.');
videoSpec('mp4-vers-gif', 'MP4 vers GIF', ['video:mp4'], 'gif', ['resolution', 'fps'],
  'Transformez une vidéo MP4 en GIF animé, avec résolution et cadence réglables.',
  'Un GIF est limité à 256 couleurs et n’a pas de son : la qualité est réduite par rapport à la vidéo. Pour un GIF plus léger, réduisez la résolution ou la cadence.', { icon: 'Image' });
videoSpec('mp4-vers-webm', 'MP4 vers WEBM', ['video:mp4'], 'webm', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MP4 en WebM (VP8/Vorbis) lisible dans les navigateurs.',
  VIDEO_OUT_NOTE);
videoSpec('webm-vers-mp4', 'WEBM vers MP4', ['video:webm'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo WebM en MP4 (H.264/AAC) compatible avec tous les appareils.',
  VIDEO_OUT_NOTE);
videoSpec('mov-vers-mp4', 'MOV vers MP4', ['video:mov'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo QuickTime MOV en MP4 universel.',
  `Les vidéos MOV iPhone HEVC peuvent être lentes à convertir. ${VIDEO_OUT_NOTE}`);
videoSpec('mkv-vers-mp4', 'MKV vers MP4', ['video:mkv'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MKV en MP4 lisible partout.',
  `Les sous-titres et plusieurs pistes audio d’un MKV ne sont pas repris. ${VIDEO_OUT_NOTE}`);
videoSpec('avi-vers-mp4', 'AVI vers MP4', ['video:avi'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une ancienne vidéo AVI en MP4 moderne et compact.',
  VIDEO_OUT_NOTE);
videoSpec('mp4-vers-mov', 'MP4 vers MOV', ['video:mp4'], 'mov', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MP4 en QuickTime MOV pour la vidéo Apple.',
  VIDEO_OUT_NOTE);
videoSpec('mp4-vers-avi', 'MP4 vers AVI', ['video:mp4'], 'avi', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MP4 en AVI pour les logiciels anciens.',
  `Le conteneur AVI est ancien et moins efficace ; le fichier peut être plus lourd. ${VIDEO_OUT_NOTE}`);
videoSpec('mp4-vers-mkv', 'MP4 vers MKV', ['video:mp4'], 'mkv', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MP4 en conteneur Matroska MKV.',
  VIDEO_OUT_NOTE);
videoSpec('flv-vers-mp4', 'FLV vers MP4', ['video:flv'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo Flash FLV en MP4 moderne.',
  VIDEO_OUT_NOTE);
videoSpec('wmv-vers-mp4', 'WMV vers MP4', ['video:wmv'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo Windows Media WMV en MP4 universel.',
  VIDEO_OUT_NOTE);
videoSpec('mpeg-vers-mp4', 'MPEG vers MP4', ['video:mpeg'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo MPEG-1/MPEG-2 en MP4 H.264/AAC.',
  VIDEO_OUT_NOTE);
videoSpec('3gp-vers-mp4', '3GP vers MP4', ['video:3gp'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo de téléphone 3GP en MP4 de meilleure qualité.',
  VIDEO_OUT_NOTE);
videoSpec('m4v-vers-mp4', 'M4V vers MP4', ['video:m4v'], 'mp4', [...VIDEO_RES, 'bitrate'],
  'Convertissez une vidéo M4V en MP4 standard.',
  'Un éventuel chiffrement DRM iTunes n’est pas pris en charge. ' + VIDEO_OUT_NOTE);
videoSpec('video-vers-gif', 'Vidéo vers GIF', ['video'], 'gif', ['resolution', 'fps'],
  'Créez un GIF animé à partir de n’importe quelle vidéo prise en charge (MP4, MOV, MKV, WebM, AVI…).',
  'Un GIF est limité à 256 couleurs et n’a pas de son. Pour un GIF plus léger, réduisez la résolution ou la cadence.', { icon: 'Image' });
videoSpec('video-vers-mp3', 'Vidéo vers MP3', ['video'], 'mp3', ['bitrate'],
  'Extrayez la bande son de n’importe quelle vidéo prise en charge en MP3.',
  'Seule la piste audio principale est extraite et ré-encodée en MP3 avec perte.');
videoSpec('video-vers-wav', 'Vidéo vers WAV', ['video'], 'wav', [],
  'Extrayez la bande son de n’importe quelle vidéo prise en charge en WAV non compressé.',
  'Seule la piste audio principale est extraite ; le WAV est plus lourd que la vidéo d’origine.');

/* ==========================================================================
   Archives et données tabulaires
   ========================================================================== */

const archiveNote = 'Les archives sont traitées localement, avec une limite de 300 Mo décompressés et 2 000 fichiers pour éviter les bombes de décompression. Les chemins dangereux (../, chemins absolus) sont neutralisés.';
const archiveSpec = (id, title, from, to, opts, description, limitations, extra = {}) => add({
  id, title, subcategory: 'archives', icon: 'FolderArchive', accent: 'ink', engine: 'archives',
  from, to, options: opts, description, limitations, maxBytes: MAX_ARCHIVE_BYTES,
  keywords: md([...title.toLowerCase().split(' vers ').flatMap((part) => [`${part.trim()} to ${to}`, `${part.trim()} en ${to}`, `${part.trim()} vers ${to}`]), 'archive', 'compression', 'décompresser']),
  ...extra,
});

archiveSpec('rar-vers-zip', 'RAR vers ZIP', ['rar'], 'zip', ['compression'],
  'Convertissez une archive RAR en ZIP standard, lisible partout sans logiciel RAR.',
  'Les archives RAR4 et RAR5 non chiffrées sont prises en charge par le décodeur unrar local. Les archives avec mot de passe ou multi-volumes sont refusées avec un message clair. ' + archiveNote);
archiveSpec('zip-vers-7z', 'ZIP vers 7Z', ['zip'], '7z', ['compression'],
  'Recompressez une archive ZIP au format 7Z, généralement plus compact.',
  'Conversion réalisée localement avec 7-Zip WebAssembly. Les archives ZIP chiffrées ne sont pas prises en charge. ' + archiveNote);
archiveSpec('7z-vers-zip', '7Z vers ZIP', ['7z'], 'zip', ['compression'],
  'Convertissez une archive 7Z en ZIP universel.',
  'Les archives 7Z chiffrées ne sont pas prises en charge ; les fichiers extraits sont renvoyés avec leurs noms et dates. ' + archiveNote);
archiveSpec('tar-vers-zip', 'TAR vers ZIP', ['tar'], 'zip', ['compression'],
  'Convertissez une archive TAR non compressée en ZIP.',
  'Les liens symboliques sont ignorés pour éviter toute écriture hors du dossier prévu. ' + archiveNote);
archiveSpec('zip-vers-tar', 'ZIP vers TAR', ['zip'], 'tar', [],
  'Convertissez une archive ZIP en archive TAR non compressée.',
  'Le TAR n’est pas compressé : le fichier obtenu est souvent plus volumineux que le ZIP. ' + archiveNote);
archiveSpec('gz-vers-zip', 'GZ vers ZIP', ['gz'], 'zip', ['compression'],
  'Décompressez un fichier .gz et récupérez son contenu dans une archive ZIP (ou les fichiers du .tar.gz s’il contient un TAR).',
  'Un fichier GZIP ne contient qu’un flux. S’il s’agit d’un TAR compressé, chaque fichier est placé dans le ZIP ; sinon le fichier décompressé est ajouté. ' + archiveNote);
archiveSpec('zip-vers-gz', 'ZIP vers GZ', ['zip'], 'gz', ['compression'],
  'Compressez une archive ZIP en GZIP (fichier unique) ou en TAR.GZ si elle contient plusieurs fichiers.',
  'GZIP ne gère qu’un seul flux : avec un seul fichier, la sortie est un .gz ; avec plusieurs fichiers, la sortie devient automatiquement un .tar.gz. ' + archiveNote);
archiveSpec('targz-vers-zip', 'TAR.GZ vers ZIP', ['targz'], 'zip', ['compression'],
  'Décompressez une archive .tar.gz / .tgz et convertissez-la en ZIP.',
  archiveNote);
archiveSpec('extract-7z', 'Extraire une archive 7Z', ['7z'], 'zip', [],
  'Ouvrez une archive 7Z et récupérez tous ses fichiers, ou un ZIP les contenant tous.',
  'Extraction locale via 7-Zip WebAssembly. Les archives 7Z chiffrées ne sont pas prises en charge. ' + archiveNote, { icon: 'PackageOpen', extract: true });
archiveSpec('extract-tar', 'Extraire une archive TAR', ['tar'], 'zip', [],
  'Ouvrez une archive TAR et récupérez tous ses fichiers, ou un ZIP les contenant tous.',
  'Les liens symboliques et périphériques sont ignorés. ' + archiveNote, { icon: 'PackageOpen', extract: true });
archiveSpec('extract-gz', 'Extraire un fichier GZ', ['gz'], 'zip', [],
  'Décompressez un fichier .gz (y compris un .tar.gz) et récupérez le fichier ou les fichiers d’origine.',
  'Si le flux est un TAR, tous ses fichiers sont extraits ; sinon le fichier décompressé est proposé au téléchargement. ' + archiveNote, { icon: 'PackageOpen', extract: true });
archiveSpec('extract-rar', 'Extraire une archive RAR', ['rar'], 'zip', [],
  'Ouvrez une archive RAR (RAR4 ou RAR5 non chiffrée) et récupérez tous ses fichiers.',
  'Extraction locale avec la bibliothèque unrar officielle compilée en WebAssembly. Les archives avec mot de passe ou multi-volumes ne sont pas prises en charge. ' + archiveNote, { icon: 'PackageOpen', extract: true });

/* XLS / XLSX : conversions de tableurs */
add({
  id: 'xls-vers-xlsx', title: 'XLS vers XLSX', subcategory: 'data', icon: 'FileSpreadsheet', accent: 'yellow',
  engine: 'archives', op: 'xls->xlsx', from: ['xls'], to: 'xlsx', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un ancien classeur Excel .xls (97-2003) en .xlsx moderne.',
  keywords: md(['xls to xlsx', 'xls vers xlsx', 'xls en xlsx', 'excel', 'tableur', 'classeur']),
  limitations: 'Les formules, dates et plusieurs feuilles sont conservées. Les graphiques, macros VBA, images et objets incorporés peuvent être perdus.',
});
add({
  id: 'xlsx-vers-xls', title: 'XLSX vers XLS', subcategory: 'data', icon: 'FileSpreadsheet', accent: 'ink',
  engine: 'archives', op: 'xlsx->xls', from: ['xlsx'], to: 'xls', maxBytes: MAX_DOC_BYTES,
  description: 'Convertissez un classeur Excel .xlsx en ancien format .xls (BIFF8) pour les logiciels qui ne lisent pas le XLSX.',
  keywords: md(['xlsx to xls', 'xlsx vers xls', 'xlsx en xls', 'excel 97', 'tableur']),
  limitations: 'Conversion vers Excel 97-2003 (.xls). La limite de 65 536 lignes et 256 colonnes par feuille s’applique ; les fonctionnalités récentes (graphiques, macros, objets) peuvent être perdues.',
});

/* ==========================================================================
   Formats techniques et texte
   ========================================================================== */

add({
  id: 'html-vers-txt', title: 'HTML vers TXT', subcategory: 'data', icon: 'FileText', accent: 'ink',
  engine: 'format', op: 'html->txt', from: ['html'], to: 'txt', maxBytes: MAX_TEXT_BYTES,
  description: 'Extrayez le texte lisible d’une page HTML, sans balises, scripts ni styles.',
  keywords: md(['html to txt', 'html to text', 'html vers texte', 'extraire texte html']),
  limitations: 'Les scripts, styles, menus cachés et attributs sont retirés. La mise en page n’est pas conservée ; les blocs sont séparés par des lignes vides.',
});
add({
  id: 'txt-vers-html', title: 'TXT vers HTML', subcategory: 'data', icon: 'FileCode', accent: 'blue',
  engine: 'format', op: 'txt->html', from: ['txt'], to: 'html', maxBytes: MAX_TEXT_BYTES,
  description: 'Transformez un texte brut en page HTML propre et sûre, avec paragraphes échappés.',
  keywords: md(['txt to html', 'text to html', 'texte vers html', 'txt en html']),
  limitations: 'Le texte est échappé (aucune balise interprétée) et regroupé en paragraphes. Les scripts et le HTML présent dans le fichier source restent du texte affiché. Pour Markdown vers HTML, utilisez le convertisseur Markdown / HTML.',
});
add({
  id: 'html-vers-markdown', title: 'HTML vers Markdown', subcategory: 'data', icon: 'FileCode', accent: 'ink',
  engine: 'format', op: 'html->md', from: ['html'], to: 'md', maxBytes: MAX_TEXT_BYTES,
  description: 'Convertissez une page HTML en Markdown propre : titres, paragraphes, listes, liens et images.',
  keywords: md(['html to markdown', 'html vers markdown', 'html en md', 'html to md']),
  limitations: 'Les titres, paragraphes, listes, citations, liens, images et blocs de code sont convertis. Les styles CSS, scripts, tableaux complexes et mises en page en colonnes sont simplifiés.',
});
add({
  id: 'css-vers-scss', title: 'CSS vers SCSS', subcategory: 'data', icon: 'FileCode', accent: 'yellow',
  engine: 'format', op: 'css->scss', from: ['css'], to: 'scss', maxBytes: MAX_TEXT_BYTES,
  description: 'Convertissez une feuille CSS en SCSS valide, prête à accueillir variables et imbrication.',
  keywords: md(['css to scss', 'css vers scss', 'css en scss', 'sass', 'préprocesseur']),
  limitations: 'Le CSS est un sous-ensemble valide du SCSS : la feuille est vérifiée puis réécrite en SCSS plat (sans imbrication ni variables inventées). Les commentaires // SCSS existants sont conservés.',
});
add({
  id: 'xml-formatter', title: 'XML Formatter', subcategory: 'data', icon: 'CodeXml', accent: 'blue',
  engine: 'format', op: 'xml->format', from: ['xml'], to: 'xml', maxBytes: MAX_TEXT_BYTES,
  description: 'Indentez et organisez un document XML pour le rendre lisible.',
  keywords: md(['xml formatter', 'formater xml', 'indenter xml', 'xml beautifier', 'xml lisible']),
  options: ['indent'],
  limitations: 'Le XML doit être bien formé : une erreur de balise ou de guillemet est signalée avec sa position. Les commentaires, CDATA et déclarations sont conservés.',
});
add({
  id: 'xml-minifier', title: 'XML Minifier', subcategory: 'data', icon: 'CodeXml', accent: 'ink',
  engine: 'format', op: 'xml->minify', from: ['xml'], to: 'xml', maxBytes: MAX_TEXT_BYTES,
  description: 'Supprimez les espaces et commentaires inutiles d’un document XML.',
  keywords: md(['xml minifier', 'minifier xml', 'compresser xml', 'xml minify']),
  limitations: 'Les espaces entre balises sont supprimés et les commentaires retirés. Les espaces significatifs dans les textes mixtes et dans CDATA sont conservés ; vérifiez le résultat si votre document dépend d’espaces entre balises.',
});

/* ==========================================================================
   Définitions d’options et métadonnées pour l’interface
   ========================================================================== */

export const CONVERTER_OPTION_INFO = {
  quality: { label: 'Qualité', kind: 'range', min: 10, max: 100, step: 1, default: 90, suffix: ' %', hint: 'Plus la valeur est haute, plus le fichier est fidèle (et lourd).' },
  dimensions: { label: 'Dimensions', kind: 'dimensions' },
  pdfScale: { label: 'Résolution de rendu', kind: 'select', default: '1.5', options: [
    { value: '1', label: '1× — 72 dpi (léger)' }, { value: '1.5', label: '1,5× — 108 dpi (recommandé)' },
    { value: '2', label: '2× — 144 dpi (net)' }, { value: '3', label: '3× — 216 dpi (haute définition)' },
  ] },
  bitrate: { label: 'Débit audio', kind: 'select', default: '192', options: [
    { value: '128', label: '128 kbps — compact' }, { value: '192', label: '192 kbps — équilibré' },
    { value: '256', label: '256 kbps — haute qualité' }, { value: '320', label: '320 kbps — qualité maximale' },
  ] },
  resolution: { label: 'Résolution maximale', kind: 'select', default: '720', options: [
    { value: 'original', label: 'Originale (jusqu’à 4K, sans agrandir)' }, { value: '2160', label: '2160p — 4K' },
    { value: '1440', label: '1440p — 2K' }, { value: '1080', label: '1080p — Full HD' },
    { value: '720', label: '720p — HD' }, { value: '480', label: '480p — SD' }, { value: '360', label: '360p — très compact' },
  ] },
  fps: { label: 'Cadence GIF', kind: 'select', default: '12', options: [
    { value: '10', label: '10 images/s — léger' }, { value: '12', label: '12 images/s — fluide' },
    { value: '15', label: '15 images/s — très fluide' }, { value: '24', label: '24 images/s — cinéma' },
  ] },
  compression: { label: 'Niveau de compression', kind: 'select', default: '6', options: [
    { value: '0', label: '0 — aucune compression (rapide)' }, { value: '3', label: '3 — légère' },
    { value: '6', label: '6 — équilibrée (recommandé)' }, { value: '9', label: '9 — maximale (lente)' },
  ] },
  delimiter: { label: 'Séparateur CSV', kind: 'select', default: 'auto', options: [
    { value: 'auto', label: 'Détection automatique' }, { value: ';', label: 'Point-virgule (;)' },
    { value: ',', label: 'Virgule (,)' }, { value: '\t', label: 'Tabulation' },
  ] },
  fontSize: { label: 'Taille du texte', kind: 'select', default: '11', options: [
    { value: '9', label: '9 pt — compact' }, { value: '10', label: '10 pt' }, { value: '11', label: '11 pt — standard' },
    { value: '12', label: '12 pt' }, { value: '14', label: '14 pt — grand' },
  ] },
  icoSize: { label: 'Taille de l’icône', kind: 'select', default: '32', options: [
    { value: '16', label: '16 × 16 px' }, { value: '32', label: '32 × 32 px (standard)' }, { value: '48', label: '48 × 48 px' },
    { value: '64', label: '64 × 64 px' }, { value: '128', label: '128 × 128 px' }, { value: '256', label: '256 × 256 px' },
  ] },
  base64Output: { label: 'Format Base64', kind: 'select', default: 'dataurl', options: [
    { value: 'dataurl', label: 'Data URL (data:image/…;base64,…)' }, { value: 'raw', label: 'Base64 brut (sans préfixe)' },
  ] },
  imageFormat: { label: 'Format de sortie', kind: 'select', default: 'auto', options: [
    { value: 'auto', label: 'Automatique (format détecté dans le Base64)' }, { value: 'png', label: 'PNG' },
    { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' },
  ] },
  pageSetup: { label: 'Mise en page', kind: 'select', default: 'a4-portrait', options: [
    { value: 'a4-portrait', label: 'A4 portrait' }, { value: 'a4-landscape', label: 'A4 paysage' }, { value: 'letter-portrait', label: 'Letter portrait' },
  ] },
  indent: { label: 'Indentation', kind: 'select', default: '2', options: [
    { value: '2', label: '2 espaces' }, { value: '4', label: '4 espaces' }, { value: 'tab', label: 'Tabulation' },
  ] },
};

/** Valeurs par défaut des options d’un outil. */
export function defaultOptions(spec) {
  const out = { keepMetadata: true };
  for (const key of spec.options || []) {
    const info = CONVERTER_OPTION_INFO[key];
    if (!info) continue;
    if (info.kind === 'dimensions') Object.assign(out, { maxWidth: '', maxHeight: '', upscale: false });
    else out[key] = info.default;
  }
  return out;
}

export const acceptForTokens = acceptFor;
export const CONVERTER_SPECS = specs;
export const CONVERTER_SPEC_BY_ID = Object.fromEntries(specs.map((spec) => [spec.id, spec]));
