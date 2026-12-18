import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatHTML, minifyHTML, formatCSS, minifyCSS, minifyJS,
  diffJsonValues, diffHtmlLines, splitHtmlForDiff, diffLinesLCS,
} from '../src/lib/code-format.js';
import {
  normalizeHttpUrl, cleanUrl, cleanUrlText, isTrackingParam, parseUserAgent, extractColorsFromText, extractColorsFromCss, normalizeHex,
} from '../src/lib/net-tools.js';
import { detectFileSignature, classifyFile, signatureHex } from '../src/lib/signatures.js';
import { detectDelimiter, parseDelimited, toCSVText, rowsToObjects } from '../src/lib/csv.js';
import { buildRenamedNames, groupFilesBySize, mergeTextContents } from '../src/lib/file-utils.js';
import { parseImageMetadata } from '../src/lib/exif.js';
import { mixToMono, waveformPeaks, detectSilences, rmsDb, formatAudioTime } from '../src/lib/audio-tools.js';
import {
  generateSearchHistoryList, generateBrowserHistory, generateFakeError, generateFakeSystemInfo,
  generateInternetDrama, generateExcuses, analyzePasswordPersonality, generateLoadingConfig,
  buildFakeLoadingHTML, generateUselessButtons, buildUselessButtonsHTML, generateChaosWave,
  formatDramaText, formatSearchHistoryText, formatBrowserHistoryText,
} from '../src/lib/fun-local.js';
import { traceRedirects, isAllowedPublicUrl } from '../ai/fetch-proxy.js';

/* ------------------------------ Code & format ---------------------------- */

test('code-format : HTML formaté, minifié et diff', () => {
  const formatted = formatHTML('<section><h1>Bonjour</h1><p>Texte <strong>important</strong></p></section>');
  assert.ok(formatted.includes('\n  <h1>'));
  assert.ok(formatted.includes('Bonjour'));
  assert.ok(formatted.includes('  </h1>'));
  const mini = minifyHTML('<div>\n  <!-- commentaire -->\n  <p>Bonjour   les   amis</p>\n  <pre>  garde  </pre>\n</div>');
  assert.equal(mini.includes('commentaire'), false);
  assert.ok(mini.includes('<pre>  garde  </pre>'));
  assert.ok(mini.includes('<p>Bonjour les amis</p>'));
  const inline = minifyHTML('<section class="c">\n  <p>Un texte <strong>important</strong> et un <a href="https://exemple.fr">lien</a>.</p>\n  <p>Salut <em>toi</em> !</p>\n</section>');
  assert.equal(inline, '<section class="c"><p>Un texte <strong>important</strong> et un <a href="https://exemple.fr">lien</a>.</p><p>Salut <em>toi</em> !</p></section>');
  assert.ok(mini.length < '<div>\n  <!-- commentaire -->\n  <p>Bonjour   les   amis</p>\n  <pre>  garde  </pre>\n</div>'.length);
  assert.ok(formatHTML('<input type="text"><br>').includes('<input type="text">'));
  const inlineHtml = formatHTML('<p>Un <strong>test</strong>.</p><a href="#">lien</a>, suite');
  assert.ok(inlineHtml.includes('<p>\n  Un <strong>test</strong>.\n</p>'), 'ponctuation inline sans espace ajouté');
  assert.ok(inlineHtml.includes('<a href="#">lien</a>, suite'), 'texte inline conservé');
  assert.equal(/\s\./.test(inlineHtml), false);
  const spaced = formatHTML('<p>Un <strong>test</strong> et <em>encore</em> !</p>');
  assert.ok(spaced.includes('Un <strong>test</strong> et <em>encore</em> !'));
});

test('code-format : CSS et JavaScript', () => {
  const css = formatCSS('/* x */ body{margin:0;color:#111}@media (max-width: 600px){.a{display:none}}');
  assert.ok(css.includes('body {'));
  assert.ok(css.includes('  margin: 0;'));
  assert.ok(css.includes('@media (max-width: 600px) {'));
  const miniCss = minifyCSS('/* comment */ .a { color : red ; margin : 0 10px ; }');
  assert.equal(miniCss, '.a{color:red;margin:0 10px;}');
  assert.ok(minifyCSS('a { width: calc(100% - 20px); }').includes('calc(100% - 20px)'));
  const media = minifyCSS('@media screen and (max-width: 600px) { .a { color: red; } }');
  assert.equal(media, '@media screen and (max-width: 600px){.a{color:red;}}');
  assert.equal(media.includes('and('), false);
  const supports = minifyCSS('@supports (display: grid) and (gap: 1rem) { .a { display: grid; } }');
  assert.equal(supports, '@supports (display: grid) and (gap: 1rem){.a{display:grid;}}');
  assert.ok(minifyCSS('.a:not(.b) { color: red; }').startsWith('.a:not(.b){'));
  assert.ok(minifyCSS('@media not (color) { .a { color: red; } }').startsWith('@media not (color){'));
  assert.ok(minifyCSS('@media (min-width: 600px) { .a { color: red; } }').startsWith('@media (min-width: 600px){'));
  const miniJs = minifyJS('// commentaire\nfunction addition(a, b) {\n  /* bloc */\n  const texte = "a // b";\n  return a + b + texte.length;\n}\nconsole.log(addition(2, 3));');
  assert.equal(miniJs.includes('commentaire'), false);
  assert.equal(miniJs.includes('/* bloc */'), false);
  assert.ok(miniJs.includes('"a // b"'));
  assert.ok(miniJs.includes('return a+b+texte.length;'));
  assert.ok(minifyJS('const regex = /ab+c/g;\nconst ok = regex.test("abbc");').includes('/ab+c/g'));
  const asi = minifyJS('function f(){ return/*\n*/42; }');
  assert.ok(asi.includes('return\n42'), 'commentaire multi-ligne = saut de ligne ASI');
  assert.equal(new Function(`${asi}; return f();`)(), undefined);
  assert.ok(minifyJS('function g(){ return/* inline */42; }').includes('return 42'));
});

test('code-format : diff JSON sémantique et diff HTML', () => {
  const changes = diffJsonValues({ a: 1, b: [1, 2], c: { d: 'x' } }, { a: 1, b: [1, 3, 4], c: { d: 'x' }, e: true });
  const byPath = Object.fromEntries(changes.map((change) => [change.path, change.type]));
  assert.equal(byPath['b[1]'], 'changed');
  assert.equal(byPath['b[2]'], 'added');
  assert.equal(byPath.e, 'added');
  assert.equal(changes.length, 3);
  assert.equal(diffJsonValues({ a: 1, b: 2 }, { b: 2, a: 1 }).length, 0, 'ordre des clés ignoré');
  const htmlDiff = diffHtmlLines('<div><p>Un</p></div>', '<div><p>Deux</p><p>Trois</p></div>');
  assert.equal(htmlDiff.identical, false);
  assert.ok(htmlDiff.counts.add >= 1);
  assert.ok(htmlDiff.counts.del >= 1);
  assert.equal(diffHtmlLines('<p>ok</p>', '<p>ok</p>').identical, true);
  const lcs = diffLinesLCS(['a', 'b', 'c'], ['a', 'x', 'c']);
  assert.deepEqual(lcs.rows.map((row) => row.type), ['same', 'del', 'add', 'same']);
  assert.ok(splitHtmlForDiff('<div><p>x</p></div>').length >= 3);
  assert.deepEqual(splitHtmlForDiff('<a><b>x</b></a>'), ['<a><b>x</b></a>'], 'HTML 100 % inline gardé sur une ligne');
});

/* --------------------------------- Net ----------------------------------- */

test('net-tools : nettoyage d’URL et paramètres de suivi', () => {
  assert.equal(isTrackingParam('UTM_SOURCE'), true);
  assert.equal(isTrackingParam('fbclid'), true);
  assert.equal(isTrackingParam('id'), false);
  const result = cleanUrl('https://exemple.fr/article?utm_source=lettre&id=42&vide=&fbclid=abc#section', { removeFragment: false });
  assert.equal(result.valid, true);
  assert.equal(result.cleaned, 'https://exemple.fr/article?id=42#section');
  assert.deepEqual(result.removed.map((item) => item.name), ['utm_source', 'vide', 'fbclid']);
  assert.equal(result.changed, true);
  const sorted = cleanUrl('https://exemple.fr/?b=2&a=1&utm_campaign=x', { sortParams: true, removeFragment: true });
  assert.equal(sorted.cleaned, 'https://exemple.fr/?a=1&b=2');
  const multi = cleanUrlText('https://a.fr/?utm_source=x\npas une url valide\nhttps://b.fr/?gclid=1&page=2');
  assert.equal(multi.validCount, 2);
  assert.equal(multi.invalidCount, 1);
  assert.equal(multi.cleanedText, 'https://a.fr/\npas une url valide\nhttps://b.fr/?page=2');
  assert.equal(cleanUrl('ftp://exemple.fr/x').valid, false);
  assert.equal(normalizeHttpUrl('exemple.fr/page').startsWith('https://exemple.fr/page'), true);
  assert.throws(() => normalizeHttpUrl('javascript:alert(1)'));
});

test('net-tools : analyse de User-Agent et couleurs CSS', () => {
  const chrome = parseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36');
  assert.equal(chrome.browser.name, 'Google Chrome');
  assert.equal(chrome.browser.version, '126.0.0.0');
  assert.equal(chrome.engine, 'Blink (base WebKit)');
  assert.equal(chrome.os.name, 'Windows 10 ou 11');
  assert.equal(chrome.deviceType, 'Ordinateur');
  assert.equal(chrome.cpu, 'x86 64 bits');
  const iphone = parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1');
  assert.equal(iphone.browser.name, 'Safari');
  assert.equal(iphone.os.name, 'iOS');
  assert.equal(iphone.deviceType, 'Mobile');
  assert.equal(iphone.device, 'iPhone');
  const bot = parseUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)');
  assert.equal(bot.deviceType, 'Robot / outil');
  assert.ok(bot.bot);
  assert.equal(parseUserAgent('').summary.includes('Collez'), true);

  assert.equal(normalizeHex('#ABC'), '#aabbcc');
  const colors = extractColorsFromText('.a{color:#fff;background:rgb(255, 0, 0);border:1px solid hsl(120, 100%, 50%);outline:black}');
  const hexes = colors.map((color) => color.hex);
  assert.ok(hexes.includes('#ffffff'));
  assert.ok(hexes.includes('#ff0000'));
  assert.ok(hexes.includes('#00ff00'));
  assert.ok(hexes.includes('#000000'));
  const white = colors.find((color) => color.hex === '#ffffff');
  assert.ok(white.count >= 1);
  assert.deepEqual(white.rgb, { r: 255, g: 255, b: 255 });

  // Extraction depuis du CSS réel : sélecteurs, commentaires, chaînes et URL ignorés.
  const css = `
    /* commentaire blue */
    .white, .red { color: #111; }
    p { background: rgb(255, 0, 0); border: 1px solid red; content: "white"; }
    a { background: url("image#abc.png"); color: var(--brand, #abc); }
    @media screen and (min-width: 600px) { .x { color: hsl(120, 100%, 50%); } }
  `;
  const cssColors = extractColorsFromCss(css);
  const cssHex = cssColors.map((color) => color.hex);
  assert.deepEqual(cssHex.sort(), ['#111111', '#00ff00', '#aabbcc', '#ff0000'].sort());
  assert.equal(cssColors.find((color) => color.hex === '#ff0000').count, 2, 'rgb() et nom red cumulés');
  assert.equal(cssHex.includes('#ffffff'), false, 'classe .white ignorée');
  assert.equal(cssHex.includes('#0000ff'), false, 'commentaire ignoré');
  const inlineColors = extractColorsFromCss('color: white; background: #abc; border-color: rgba(0, 0, 0, .5)');
  assert.deepEqual(inlineColors.map((color) => color.hex).sort(), ['#000000', '#aabbcc', '#ffffff']);
});

/* ------------------------------ Signatures ------------------------------- */

test('signatures : détection des formats et verdict d’extension', () => {
  const pdf = new TextEncoder().encode('%PDF-1.7\n% contenu');
  assert.equal(detectFileSignature(pdf).label, 'Document PDF');
  assert.equal(classifyFile(pdf, 'document.pdf').verdict, 'match');
  assert.equal(classifyFile(pdf, 'image.jpg').verdict, 'mismatch');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(detectFileSignature(png).mime, 'image/png');
  assert.equal(classifyFile(png, 'photo.png').verdict, 'match');
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
  assert.ok(detectFileSignature(zip).extensions.includes('docx'));
  assert.equal(classifyFile(zip, 'archive.zip').verdict, 'match');
  const exe = new Uint8Array(80);
  exe[0] = 0x4d; exe[1] = 0x5a;
  assert.equal(classifyFile(exe, 'facture.pdf').verdict, 'mismatch');
  const svg = new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.equal(detectFileSignature(svg).mime, 'image/svg+xml');
  const json = new TextEncoder().encode('{"a": 1}');
  assert.equal(detectFileSignature(json).mime, 'application/json');
  const html = new TextEncoder().encode('<!doctype html><html><body>Salut</body></html>');
  assert.equal(detectFileSignature(html).mime, 'text/html');
  const fragment = new TextEncoder().encode('<section><h1>Titre</h1><p>Bonjour</p></section>');
  assert.equal(detectFileSignature(fragment).mime, 'text/html');
  assert.equal(classifyFile(fragment, 'page.html').verdict, 'match');
  const xml = new TextEncoder().encode('<?xml version="1.0"?><root><item>1</item></root>');
  assert.equal(detectFileSignature(xml).mime, 'application/xml');
  const csv = new TextEncoder().encode('nom;age\nAlice;30\nBob;25\n');
  assert.equal(detectFileSignature(csv).mime, 'text/csv');
  assert.equal(detectFileSignature(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])).label, 'Format binaire non reconnu');
  assert.equal(detectFileSignature(new Uint8Array()).empty, true);
  assert.equal(signatureHex(pdf, 4), '25 50 44 46');
  const avif = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
  assert.equal(detectFileSignature(avif).label, 'Image AVIF');
  const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
  assert.equal(detectFileSignature(wav).label, 'Audio WAV');
});

/* ---------------------------------- CSV ---------------------------------- */

test('csv : séparateur, guillemets, retours à la ligne et export', () => {
  const sample = 'nom;ville;note\nAlice;Paris;"Très bien"\nBob;Lyon;"Dit ""oui""\nencore"\n';
  assert.equal(detectDelimiter(sample), ';');
  const rows = parseDelimited(sample, ';');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][2], 'Très bien');
  assert.equal(rows[2][2], 'Dit "oui"\nencore');
  const { headers, objects } = rowsToObjects(rows, true);
  assert.deepEqual(headers, ['nom', 'ville', 'note']);
  assert.equal(objects[1].note, 'Dit "oui"\nencore');
  const noHeader = rowsToObjects(parseDelimited('a,b\n1,2'), false);
  assert.deepEqual(noHeader.headers, ['Colonne 1', 'Colonne 2']);
  const csv = toCSVText([['nom', 'note'], ['Alice', 'a;b "c"'], ['Bob', 'ligne\nsuivante']], ';');
  assert.ok(csv.includes('"a;b ""c"""'));
  assert.ok(csv.includes('"ligne\nsuivante"'));
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t');
  assert.throws(() => parseDelimited('"non fermé', ','));
  assert.deepEqual(parseDelimited('   ', ','), []);
});

/* ------------------------------- Fichiers -------------------------------- */

test('file-utils : renommage en lot, groupes de taille, fusion', () => {
  const result = buildRenamedNames(['IMG_001.JPG', 'IMG_002.JPG', 'notes.txt'], {
    prefix: 'vacances-', find: 'IMG_', replace: 'photo_', caseMode: 'lower', numbering: true, start: 1, pad: 3, suffix: '-2026',
  });
  assert.equal(result[0].renamed, 'vacances-photo_001-2026-001.JPG');
  assert.equal(result[1].renamed, 'vacances-photo_002-2026-002.JPG');
  assert.equal(result[2].renamed, 'vacances-notes-2026-003.txt');
  assert.equal(result.every((item) => item.changed), true);
  const collisions = buildRenamedNames(['a.txt', 'A.txt'], {});
  assert.equal(collisions[1].collisionAdjusted, true);
  assert.notEqual(collisions[0].renamed.toLowerCase(), collisions[1].renamed.toLowerCase());
  const groups = groupFilesBySize([{ name: 'a', size: 10 }, { name: 'b', size: 10 }, { name: 'c', size: 5 }]);
  assert.equal(groups[0].size, 10);
  assert.equal(groups[0].items.length, 2);
  const merged = mergeTextContents([{ name: 'a.txt', text: 'Un\n' }, { name: 'b.txt', text: 'Deux' }], { addFilename: true });
  assert.equal(merged, '===== a.txt =====\nUn\n\n===== b.txt =====\nDeux');
});

/* --------------------------------- EXIF ---------------------------------- */

function buildMinimalTiff() {
  // TIFF little-endian : IFD0 (Make, Model, Orientation, ExifIFD, GPS) + ExifIFD (ISO, FNumber) + GPS (lat, lon, altitude)
  const maker = 'BoussoleCam\0';
  const model = 'Modele Fictif 42\0';
  const ifd0Offset = 8;
  const ifd0Size = 2 + 5 * 12 + 4;
  const exifOffset = ifd0Offset + ifd0Size;
  const exifSize = 2 + 2 * 12 + 4;
  const gpsOffset = exifOffset + exifSize;
  const gpsSize = 2 + 5 * 12 + 4;
  const dataOffset = gpsOffset + gpsSize;
  const makerOffset = dataOffset;
  const modelOffset = makerOffset + maker.length;
  const latOffset = modelOffset + model.length;
  const lonOffset = latOffset + 24;
  const altOffset = lonOffset + 24;
  const fnumOffset = altOffset + 8;
  const total = fnumOffset + 8;
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const writeAscii = (offset, text) => { for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i); };
  bytes[0] = 0x49; bytes[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifd0Offset, true);
  let p = ifd0Offset;
  const entry = (tag, type, count, value) => {
    view.setUint16(p, tag, true); view.setUint16(p + 2, type, true); view.setUint32(p + 4, count, true);
    if (type === 3 && count === 1) view.setUint16(p + 8, value, true);
    else view.setUint32(p + 8, value, true);
    p += 12;
  };
  view.setUint16(p, 5, true); p += 2;
  entry(0x010f, 2, maker.length, makerOffset);
  entry(0x0110, 2, model.length, modelOffset);
  entry(0x0112, 3, 1, 6);
  entry(0x8769, 4, 1, exifOffset);
  entry(0x8825, 4, 1, gpsOffset);
  view.setUint32(p, 0, true);
  writeAscii(makerOffset, maker);
  writeAscii(modelOffset, model);
  // ExifIFD : ISO 200 (inline) + FNumber 28/10
  p = exifOffset;
  view.setUint16(p, 2, true); p += 2;
  entry(0x8827, 3, 1, 200);
  entry(0x829d, 5, 1, fnumOffset);
  view.setUint32(p, 0, true);
  // GPS IFD : 'N', latitude, 'E', longitude, altitude
  p = gpsOffset;
  view.setUint16(p, 5, true); p += 2;
  entry(0x0001, 2, 2, 0x0000004e);
  entry(0x0002, 5, 3, latOffset);
  entry(0x0003, 2, 2, 0x00000045);
  entry(0x0004, 5, 3, lonOffset);
  entry(0x0006, 5, 1, altOffset);
  view.setUint32(p, 0, true);
  const writeRationals = (offset, values) => {
    values.forEach(([num, den], index) => {
      view.setUint32(offset + index * 8, num, true);
      view.setUint32(offset + index * 8 + 4, den, true);
    });
  };
  writeRationals(latOffset, [[45, 1], [46, 1], [12, 1]]);
  writeRationals(lonOffset, [[4, 1], [50, 1], [0, 1]]);
  writeRationals(altOffset, [[350, 1]]);
  writeRationals(fnumOffset, [[28, 10]]);
  return bytes;
}

test('exif : JPEG avec EXIF, GPS et formats simples', () => {
  const tiff = buildMinimalTiff();
  const app1Length = 2 + 6 + tiff.length;
  const sofLength = 2 + 1 + 2 + 2 + 1 + 9;
  const jpeg = new Uint8Array(2 + 2 + 2 + 6 + tiff.length + 2 + 2 + (sofLength - 2) + 2);
  let offset = 0;
  jpeg[offset++] = 0xff; jpeg[offset++] = 0xd8;
  jpeg[offset++] = 0xff; jpeg[offset++] = 0xe1;
  jpeg[offset++] = (app1Length >> 8) & 0xff; jpeg[offset++] = app1Length & 0xff;
  'Exif'.split('').forEach((ch) => { jpeg[offset++] = ch.charCodeAt(0); });
  jpeg[offset++] = 0; jpeg[offset++] = 0;
  jpeg.set(tiff, offset); offset += tiff.length;
  jpeg[offset++] = 0xff; jpeg[offset++] = 0xc0;
  jpeg[offset++] = (sofLength >> 8) & 0xff; jpeg[offset++] = sofLength & 0xff;
  jpeg[offset++] = 8;
  jpeg[offset++] = 0; jpeg[offset++] = 48;
  jpeg[offset++] = 0; jpeg[offset++] = 64;
  jpeg[offset++] = 3;
  jpeg[offset++] = 1; jpeg[offset++] = 0x22; jpeg[offset++] = 0;
  jpeg[offset++] = 2; jpeg[offset++] = 0x11; jpeg[offset++] = 1;
  jpeg[offset++] = 3; jpeg[offset++] = 0x11; jpeg[offset++] = 1;
  jpeg[offset++] = 0xff; jpeg[offset++] = 0xd9;
  const meta = parseImageMetadata(jpeg, { name: 'photo.jpg', size: jpeg.length });
  assert.equal(meta.format, 'Image JPEG');
  assert.equal(meta.width, 64);
  assert.equal(meta.height, 48);
  assert.equal(meta.hasExif, true);
  const device = meta.sections.find((section) => section.name === 'Appareil et image');
  assert.ok(device.entries.some((entry) => entry.label === 'Marque' && entry.value === 'BoussoleCam'));
  assert.ok(device.entries.some((entry) => entry.label === 'Modèle' && entry.value === 'Modele Fictif 42'));
  assert.ok(device.entries.some((entry) => entry.label === 'Orientation' && entry.value === 'Rotation 90° horaire'));
  const shooting = meta.sections.find((section) => section.name === 'Prise de vue');
  assert.ok(shooting.entries.some((entry) => entry.label === 'Sensibilité ISO' && entry.value === 'ISO 200'));
  assert.ok(shooting.entries.some((entry) => entry.label === 'Ouverture' && entry.value === 'f/2,8'));
  const gpsSection = meta.sections.find((section) => section.name === 'Localisation GPS');
  assert.ok(gpsSection.entries.some((entry) => entry.label === 'Altitude' && entry.value === '350 m'));
  assert.ok(meta.gps);
  assert.ok(Math.abs(meta.gps.lat - 45.77) < 0.001);
  assert.ok(Math.abs(meta.gps.lon - 4.833333) < 0.001);
  assert.equal(meta.gps.altitude, 350);

  const png = new Uint8Array(8 + 25 + 12);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const pv = new DataView(png.buffer);
  pv.setUint32(8, 13, false);
  png.set([0x49, 0x48, 0x44, 0x52], 12);
  pv.setUint32(16, 120, false);
  pv.setUint32(20, 80, false);
  png[24] = 8; png[25] = 6;
  const pngMeta = parseImageMetadata(png, { name: 'image.png' });
  assert.equal(pngMeta.format, 'Image PNG');
  assert.equal(pngMeta.width, 120);
  assert.equal(pngMeta.height, 80);
  const pngDetails = pngMeta.sections.find((section) => section.name === 'Détails du format');
  assert.ok(pngDetails.entries.some((entry) => entry.label === 'Profondeur de couleur' && entry.value === '8 bits'));
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 20, 0, 0, 0, 0]);
  assert.equal(parseImageMetadata(gif).format, 'Image GIF');
  assert.throws(() => parseImageMetadata(new TextEncoder().encode('pas une image')), /Format non pris en charge/);
  assert.throws(() => parseImageMetadata(new Uint8Array()), /vide/);
});

/* --------------------------------- Audio --------------------------------- */

test('audio-tools : mix mono, pics, RMS, silences', () => {
  const left = new Float32Array([1, 0, -1, 0]);
  const right = new Float32Array([0, 1, 0, -1]);
  assert.deepEqual([...mixToMono([left, right])], [0.5, 0.5, -0.5, -0.5]);
  const peaks = waveformPeaks(Float32Array.from([0, 0.5, -0.5, 1, -1, 0]), 3);
  assert.equal(peaks.length, 3);
  assert.equal(peaks[0].max, 0.5);
  assert.equal(peaks[1].max, 1);
  assert.equal(peaks[1].min, -0.5);
  assert.equal(peaks[2].min, -1);
  const silent = new Float32Array(1000);
  assert.equal(rmsDb(silent, 0, 1000), -Infinity);
  assert.ok(Math.abs(rmsDb(Float32Array.from([1, -1, 1, -1]), 0, 4)) < 0.001);

  const rate = 1000;
  const samples = new Float32Array(1400);
  // 0–500 ms : silence, 500–1000 ms : signal, 1000–1400 ms : silence
  for (let i = 500; i < 1000; i += 1) samples[i] = 0.5 * Math.sin((2 * Math.PI * 10 * i) / rate);
  const analysis = detectSilences(samples, rate, { thresholdDb: -40, minDurationMs: 300 });
  assert.equal(analysis.segments.length, 2);
  assert.ok(Math.abs(analysis.segments[0].start - 0) < 0.03);
  assert.ok(analysis.segments[0].duration >= 0.45);
  assert.ok(analysis.segments[1].start >= 0.9);
  assert.ok(analysis.ratio > 0.5);
  const loud = new Float32Array(400).fill(0.5);
  assert.equal(detectSilences(loud, rate, { thresholdDb: -20, minDurationMs: 100 }).segments.length, 0);
  assert.equal(formatAudioTime(65.5), '1:05.50');
  assert.equal(formatAudioTime(NaN), '0:00');
});

/* ------------------------------- Fun local ------------------------------- */

test('fun-local : générateurs déterministes et clairement fictifs', () => {
  const searches = generateSearchHistoryList({ theme: 'canard', count: 6, seed: 42 });
  assert.equal(searches.length, 6);
  assert.deepEqual(searches, generateSearchHistoryList({ theme: 'canard', count: 6, seed: 42 }));
  assert.ok(searches.every((query) => query.includes('canard')));
  assert.ok(formatSearchHistoryText('canard', searches).includes('FICTIF'));

  const history = generateBrowserHistory({ theme: 'chats', count: 5, seed: 7, now: Date.parse('2026-01-01T10:00:00Z') });
  assert.equal(history.length, 5);
  assert.ok(history.every((entry) => entry.url.includes('.fictif')));
  assert.ok(formatBrowserHistoryText(history).includes('FICTIF'));
  assert.deepEqual(history.map((entry) => entry.title), generateBrowserHistory({ theme: 'chats', count: 5, seed: 7, now: Date.parse('2026-01-01T10:00:00Z') }).map((entry) => entry.title));

  const error = generateFakeError({ system: 'retro', seed: 3 });
  assert.ok(error.title && error.message && error.code);
  assert.ok(error.disclaimer.includes('FICTIF'));
  assert.equal(error.buttons.length, 3);

  const system = generateFakeSystemInfo({ owner: 'Camille', device: 'grille-pain', seed: 9 });
  assert.equal(system.fictitious, true);
  assert.equal(system.owner, 'Camille');
  assert.ok(system.sections.length >= 2);
  assert.ok(system.serial.startsWith('FICTIF-'));
  assert.deepEqual(system, generateFakeSystemInfo({ owner: 'Camille', device: 'grille-pain', seed: 9 }));

  const drama = generateInternetDrama({ platform: 'forum', theme: 'chats', seed: 11 });
  assert.equal(drama.fictitious, true);
  assert.ok(drama.posts.length >= 3);
  assert.ok(drama.title.includes('FICTIF'));
  assert.ok(formatDramaText(drama).includes('FICTION'));

  const excuses = generateExcuses({ situation: 'je suis en retard', style: 'bureau', count: 4, seed: 5 });
  assert.equal(excuses.length, 4);
  assert.ok(excuses[0].text.includes('je suis en retard'));
  assert.ok(excuses.every((item) => item.title && item.text));
  assert.ok(generateExcuses({ style: 'inconnu', count: 2, seed: 1 }).length === 2);

  const profile = analyzePasswordPersonality('Azerty123!');
  assert.ok(profile.archetype && profile.emoji && profile.traits.length >= 4);
  assert.ok(profile.disclaimer.includes('n’a été ni envoyé'));
  assert.equal(JSON.stringify(profile).includes('Azerty123!'), false, 'le mot de passe n’apparaît jamais dans le résultat');
  assert.notEqual(analyzePasswordPersonality('a').archetype, analyzePasswordPersonality('Une phrase secrète très longue avec espaces !').archetype);
  assert.equal(analyzePasswordPersonality(''), null);
  assert.equal(analyzePasswordPersonality('motdepasse123').archetype, 'L’Optimiste intrépide');

  const loading = generateLoadingConfig({ title: 'Ouverture du portail', theme: 'futuriste', stepMs: 300, seed: 2 });
  assert.equal(loading.title, 'Ouverture du portail');
  assert.ok(loading.steps.length >= 4);
  const html = buildFakeLoadingHTML(loading);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('Ouverture du portail'));
  assert.ok(html.includes('Écran fictif'));
  assert.ok(html.includes('setInterval'));
  assert.equal(buildFakeLoadingHTML({ title: '<script>alert(1)</script>', accent: 'red', background: 'javascript:' }).includes('<script>alert(1)</script>'), false);

  const buttons = generateUselessButtons({ theme: 'cuisine', count: 5, seed: 8 });
  assert.equal(buttons.length, 5);
  const buttonsHtml = buildUselessButtonsHTML(buttons, 'Mes boutons');
  assert.ok(buttonsHtml.includes('Mes boutons'));
  assert.ok(buttonsHtml.includes('Fictif'));
  assert.ok(buttonsHtml.includes('addEventListener'));

  const wave = generateChaosWave({ theme: 'internet', town: 'Lyon', count: 3, seed: 4 });
  assert.equal(wave.events.length, 3);
  assert.equal(wave.place, 'Lyon');
  assert.ok(wave.verdict.includes('inventé'));
  assert.deepEqual(wave, generateChaosWave({ theme: 'internet', town: 'Lyon', count: 3, seed: 4 }));
});

/* ------------------------------ fetch-proxy ------------------------------ */

test('relais Web : traceRedirects suit, détecte boucles, limites et adresses privées', async () => {
  assert.equal(isAllowedPublicUrl('https://exemple.fr/page'), true);
  assert.equal(isAllowedPublicUrl('http://127.0.0.1/'), false);
  assert.equal(isAllowedPublicUrl('http://localhost/'), false);
  assert.equal(isAllowedPublicUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedPublicUrl('https://user:pass@exemple.fr/'), false);

  const makeResponse = (status, location, type = 'text/html') => new Response(null, {
    status,
    headers: { ...(location ? { location } : {}), 'content-type': type },
  });
  const seen = [];
  const fakeFetch = async (url) => {
    seen.push(url);
    if (url === 'https://a.fr/start') return makeResponse(301, '/next');
    if (url === 'https://a.fr/next') return makeResponse(302, 'https://b.fr/final');
    return makeResponse(200, '', 'text/html; charset=utf-8');
  };
  const trace = await traceRedirects('https://a.fr/start', { fetchImpl: fakeFetch });
  assert.equal(trace.error, undefined);
  assert.equal(trace.startUrl, 'https://a.fr/start');
  assert.equal(trace.finalUrl, 'https://b.fr/final');
  assert.equal(trace.redirects, 2);
  assert.equal(trace.hops.length, 3);
  assert.equal(trace.hops[0].status, 301);
  assert.equal(trace.hops[0].location, 'https://a.fr/next');
  assert.equal(trace.hops[2].status, 200);
  assert.ok(trace.contentType.includes('text/html'));
  assert.equal(trace.loop, false);
  assert.equal(trace.limited, false);

  // Boucle A → B → A
  const loopFetch = async (url) => (url === 'https://a.fr/x' ? makeResponse(302, 'https://b.fr/y') : makeResponse(302, 'https://a.fr/x'));
  const loop = await traceRedirects('https://a.fr/x', { fetchImpl: loopFetch });
  assert.equal(loop.loop, true);
  assert.equal(loop.finalUrl, 'https://a.fr/x');
  assert.ok(loop.hops.some((hop) => hop.note.includes('Boucle')));

  // Redirection vers une adresse privée bloquée
  const privateFetch = async () => makeResponse(302, 'http://192.168.1.10/admin');
  const blocked = await traceRedirects('https://public.fr/go', { fetchImpl: privateFetch });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.finalUrl, 'https://public.fr/go');
  assert.ok(blocked.hops[0].note.includes('bloquée'));

  // Limite de sauts
  let counter = 0;
  const longFetch = async (url) => {
    counter += 1;
    return makeResponse(302, `/hop-${counter}`);
  };
  const limited = await traceRedirects('https://public.fr/start', { fetchImpl: longFetch, maxHops: 3 });
  assert.equal(limited.limited, true);
  assert.equal(limited.redirects, 4);
  assert.equal(seen.length, 3);

  // Erreur réseau au premier saut
  const failing = async () => { throw new Error('réseau'); };
  const failed = await traceRedirects('https://public.fr/start', { fetchImpl: failing });
  assert.ok(failed.error);

  // Destination refusée d’entrée
  const refused = await traceRedirects('http://127.0.0.1/', { fetchImpl: fakeFetch });
  assert.ok(refused.error);
});
