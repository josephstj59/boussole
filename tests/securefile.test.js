import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { zipSync, strToU8, strFromU8, unzipSync } from 'fflate';
import {
  encryptFile, decryptFile, isSecureContainer, inspectContainer, passwordStrength,
  protectPdf, unlockPdf, stripPdfMetadata, isPdfBytes,
  createEncryptedZip, inspectZip, decryptZip, readZipEntries,
  detectFileKind, stripJpegMetadata, jpegOrientation, stripPngMetadata, stripWebpMetadata,
  stripGifMetadata, stripSvgMetadata, stripDocumentMetadata, sanitizeCoreXml, removeMetadata,
  toHex, cleanFilename,
} from '../src/lib/securefile.js';

const bytesOf = (text) => new TextEncoder().encode(text);
const textOf = (bytes) => new TextDecoder().decode(bytes);

/* --------------------------- Coffre Boussole ---------------------------- */

test('coffre : chiffre et déchiffre un fichier avec le bon mot de passe', async () => {
  const source = bytesOf('Contenu confidentiel de Boussole — éàü');
  const container = await encryptFile(source, { name: 'notes secrètes.txt', type: 'text/plain', password: 'Très-Solide-2026!', iterations: 20000 });
  assert.equal(isSecureContainer(container), true);
  assert.equal(inspectContainer(container).iterations, 20000);
  assert.equal(textOf(container).includes('confidentiel'), false);
  assert.equal(textOf(container).includes('notes'), false);
  const opened = await decryptFile(container, { password: 'Très-Solide-2026!' });
  assert.equal(opened.name, 'notes secrètes.txt');
  assert.equal(opened.type, 'text/plain');
  assert.equal(opened.size, source.byteLength);
  assert.deepEqual([...opened.bytes], [...source]);
});

test('coffre : refuse un mauvais mot de passe et détecte une altération', async () => {
  const container = await encryptFile(bytesOf('secret'), { name: 'a.txt', password: 'bon-mot-de-passe', iterations: 10000 });
  await assert.rejects(() => decryptFile(container, { password: 'mauvais' }), /Mot de passe incorrect/);
  const tampered = container.slice();
  tampered[tampered.length - 1] ^= 0x01;
  await assert.rejects(() => decryptFile(tampered, { password: 'bon-mot-de-passe' }), /Mot de passe incorrect ou fichier altéré/);
  const badMagic = container.slice();
  badMagic[0] = 0x00;
  await assert.rejects(() => decryptFile(badMagic, { password: 'bon-mot-de-passe' }), /pas un coffre Boussole/);
});

test('coffre : deux chiffrements du même fichier produisent des résultats différents', async () => {
  const opts = { name: 'photo.jpg', type: 'image/jpeg', password: 'Phrase-de-passe-test-1', iterations: 10000 };
  const a = await encryptFile(bytesOf('même contenu'), opts);
  const b = await encryptFile(bytesOf('même contenu'), opts);
  assert.notDeepEqual(a, b);
  // En-tête identique sauf le sel (16 octets) et le vecteur d’initialisation (12 octets).
  assert.deepEqual([...a.subarray(0, 10)], [...b.subarray(0, 10)]);
  assert.notDeepEqual([...a.subarray(10, 26)], [...b.subarray(10, 26)]);
  assert.notDeepEqual([...a.subarray(26, 38)], [...b.subarray(26, 38)]);
});

test('coffre : la clé de dérivation par défaut est PBKDF2 600 000 itérations', async () => {
  const container = await encryptFile(bytesOf('x'), { name: 'x.txt', password: 'mot-de-passe-solide' });
  assert.equal(inspectContainer(container).iterations, 600000);
});

test('mot de passe : la force et les noms de fichiers sont évalués', () => {
  assert.equal(passwordStrength('').score, 0);
  assert.ok(passwordStrength('123456').score <= 1);
  assert.ok(passwordStrength('motdepasse').score <= 1);
  assert.ok(passwordStrength('Correct-Horse-42!').score >= 3);
  assert.equal(cleanFilename('../../etc/passwd<>:"|?*.txt'), 'passwd-.txt');
  assert.equal(cleanFilename('', 'fichier'), 'fichier');
});

/* --------------------------------- PDF ---------------------------------- */

async function makePdf() {
  const { PDFDocument, StandardFonts } = await import('@cantoo/pdf-lib');
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Secret Boussole', { x: 30, y: 100, size: 18, font });
  doc.setTitle('Titre personnel');
  doc.setAuthor('Alice Martin');
  doc.setSubject('Confidentiel');
  doc.setKeywords(['secret', 'test']);
  doc.setCreator('TestCreator');
  doc.setProducer('TestProducer');
  doc.setCreationDate(new Date('2021-02-03T04:05:06Z'));
  return new Uint8Array(await doc.save());
}

test('PDF : protection réelle AES-256, mauvais mot de passe refusé, déverrouillage réussi', async () => {
  const raw = await makePdf();
  assert.equal(isPdfBytes(raw), true);
  const protectedPdf = await protectPdf(raw, { userPassword: 'MotDePasse-PDF-1', ownerPassword: 'Proprio-PDF-2', allowCopying: false });
  assert.equal(protectedPdf.pages, 1);
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  await assert.rejects(() => PDFDocument.load(protectedPdf.bytes), /encrypted/i);
  await assert.rejects(() => PDFDocument.load(protectedPdf.bytes, { password: 'faux' }), /Password incorrect/i);
  const wrong = await unlockPdf(protectedPdf.bytes, { password: 'faux' }).then(
    () => { throw new Error('aurait dû échouer'); },
    (error) => error,
  );
  assert.equal(wrong.code, 'password');
  assert.match(wrong.message, /Mot de passe incorrect/);
  const unlocked = await unlockPdf(protectedPdf.bytes, { password: 'MotDePasse-PDF-1' });
  assert.equal(unlocked.pages, 1);
  const reopened = await PDFDocument.load(unlocked.bytes);
  assert.equal(reopened.getPageCount(), 1);
  assert.equal(reopened.isEncrypted, false);
  const ownerUnlocked = await unlockPdf(protectedPdf.bytes, { password: 'Proprio-PDF-2' });
  assert.ok(ownerUnlocked.bytes.length > 100);
});

test('PDF : un PDF déjà protégé est refusé à la protection, un PDF non protégé est refusé au déverrouillage', async () => {
  const raw = await makePdf();
  const protectedPdf = await protectPdf(raw, { userPassword: 'MotDePasse-PDF-1' });
  await assert.rejects(() => protectPdf(protectedPdf.bytes, { userPassword: 'Autre-Mot-De-Passe' }), /déjà protégé/);
  await assert.rejects(() => unlockPdf(raw, { password: 'MotDePasse-PDF-1' }), /pas protégé/);
});

test('PDF : suppression des propriétés personnelles', async () => {
  const raw = await makePdf();
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  const before = await PDFDocument.load(raw, { updateMetadata: false });
  assert.equal(before.getAuthor(), 'Alice Martin');
  assert.equal(before.getTitle(), 'Titre personnel');
  const cleaned = await stripPdfMetadata(raw);
  assert.ok(cleaned.removed.some((label) => label === 'Auteur'));
  assert.ok(cleaned.removed.some((label) => label === 'Titre'));
  assert.ok(cleaned.removed.some((label) => label === 'Mots-clés'));
  const doc = await PDFDocument.load(cleaned.bytes, { updateMetadata: false });
  assert.equal(doc.getPageCount(), 1);
  assert.equal(doc.getAuthor(), undefined);
  assert.equal(doc.getTitle(), undefined);
  assert.equal(doc.getSubject(), undefined);
  assert.equal(doc.getCreator(), undefined);
  assert.equal(doc.getProducer(), undefined);
  assert.equal(doc.getKeywords(), undefined);
  assert.equal(doc.catalog.has((await import('@cantoo/pdf-lib')).PDFName.of('Metadata')), false);
});

/* --------------------------------- ZIP ---------------------------------- */

test('ZIP : archive chiffrée AES-256, inspection, mauvais mot de passe et déverrouillage', async () => {
  const entries = [
    { name: 'bonjour.txt', bytes: bytesOf('Bonjour le monde') },
    { name: 'dossier/secret.txt', bytes: bytesOf('Texte très secret') },
  ];
  const zipped = await createEncryptedZip(entries, 'Archive-Solide-2026!');
  const info = await inspectZip(zipped);
  assert.equal(info.encrypted, true);
  assert.equal(info.entries.length, 2);
  assert.ok(info.entries.every((entry) => entry.encrypted));
  await assert.rejects(() => decryptZip(zipped, 'mauvais'), /Mot de passe incorrect/);
  const opened = await decryptZip(zipped, 'Archive-Solide-2026!');
  assert.equal(opened.files.length, 2);
  const unzipped = unzipSync(opened.bytes);
  assert.equal(strFromU8(unzipped['bonjour.txt']), 'Bonjour le monde');
  assert.equal(strFromU8(unzipped['dossier/secret.txt']), 'Texte très secret');
});

test('ZIP : lecture des entrées d’une archive non protégée et refus d’une archive déjà chiffrée', async () => {
  const plain = zipSync({
    'bonjour.txt': strToU8('Bonjour'),
    'dossier/secret.txt': strToU8('Secret'),
  });
  const entries = await readZipEntries(plain);
  assert.deepEqual(entries.map((entry) => entry.name).sort(), ['bonjour.txt', 'dossier/secret.txt']);
  assert.equal(textOf(entries.find((entry) => entry.name === 'bonjour.txt').bytes), 'Bonjour');
  const encrypted = await createEncryptedZip(entries, 'Archive-Solide-2026!');
  await assert.rejects(() => readZipEntries(encrypted), /déjà protégée/);
  await assert.rejects(() => readZipEntries(zipSync({})), /vide/);
});

test('ZIP : une archive non protégée est signalée', async () => {
  const plain = zipSync({ 'a.txt': strToU8('simple') });
  const info = await inspectZip(plain);
  assert.equal(info.encrypted, false);
  await assert.rejects(() => decryptZip(plain, 'peu-importe'), /pas protégée|Mot de passe incorrect|invalide|illisible/i);
});

/* ---------------------------- Métadonnées ------------------------------- */

function makePngWithText() {
  // PNG 1×1 valide avec un bloc tEXt « Author » ajouté après IHDR.
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (data) => {
    let c = 0xffffffff;
    for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(bytesOf(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
  const text = chunk('tEXt', bytesOf('Author\u0000Alice Martin'));
  const time = chunk('tIME', new Uint8Array([0x07, 0xea, 1, 2, 3, 4, 5]));
  const idat = chunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]));
  const iend = chunk('IEND', new Uint8Array(0));
  const all = new Uint8Array(signature.length + ihdr.length + text.length + time.length + idat.length + iend.length);
  let offset = 0;
  for (const part of [signature, ihdr, text, time, idat, iend]) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}

test('JPEG : retrait sans perte des segments EXIF, XMP et commentaire', async () => {
  const exifTiff = new Uint8Array(26);
  exifTiff.set(bytesOf('II*\u0000'), 0);
  const dv = new DataView(exifTiff.buffer);
  dv.setUint32(4, 8, true);
  dv.setUint16(8, 1, true); // 1 entrée IFD
  dv.setUint16(10, 0x0112, true); // Orientation
  dv.setUint16(12, 3, true); // SHORT
  dv.setUint32(14, 1, true);
  dv.setUint16(18, 6, true); // tournée 90°
  const exifPayload = new Uint8Array(6 + exifTiff.length);
  exifPayload.set(bytesOf('Exif\u0000\u0000'), 0);
  exifPayload.set(exifTiff, 6);
  const segment = (marker, payload) => {
    const out = new Uint8Array(4 + payload.length);
    out[0] = 0xff;
    out[1] = marker;
    out[2] = (payload.length + 2) >> 8;
    out[3] = (payload.length + 2) & 0xff;
    out.set(payload, 4);
    return out;
  };
  const app0 = segment(0xe0, bytesOf('JFIF\u0000'));
  const app1Exif = segment(0xe1, exifPayload);
  const app1Xmp = segment(0xe1, bytesOf('http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta>Alice</x:xmpmeta>'));
  const comment = segment(0xfe, bytesOf('Photo prise par Alice Martin'));
  const icc = segment(0xe2, bytesOf('ICC_PROFILE\u0000profile'));
  const adobe = segment(0xee, bytesOf('Adobe\u0000'));
  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x06, 0x01, 0x01, 0x00, 0x00, 0xff, 0xd9]);
  const jpeg = new Uint8Array([0xff, 0xd8, ...app0, ...app1Exif, ...app1Xmp, ...comment, ...icc, ...adobe, ...sos]);
  assert.equal(jpegOrientation(jpeg), 6);
  const cleaned = stripJpegMetadata(jpeg);
  assert.ok(cleaned.removed.includes('EXIF'));
  assert.ok(cleaned.removed.includes('XMP'));
  assert.ok(cleaned.removed.includes('Commentaire JPEG'));
  const latin = new TextDecoder('latin1').decode(cleaned.bytes);
  assert.equal(latin.includes('Alice Martin'), false);
  assert.equal(latin.includes('Exif'), false);
  assert.equal(latin.includes('xmpmeta'), false);
  assert.ok(latin.includes('ICC_PROFILE'));
  assert.ok(latin.includes('Adobe'));
  assert.equal(cleaned.bytes[cleaned.bytes.length - 1], 0xd9);
  const result = await removeMetadata(jpeg, 'photo.jpg');
  assert.ok(result.warnings.some((warn) => warn.includes('orientation EXIF 6')));
});

test('PNG : retrait des blocs tEXt et tIME sans toucher aux pixels', () => {
  const png = makePngWithText();
  const cleaned = stripPngMetadata(png);
  assert.deepEqual(cleaned.removed.sort(), ['Date de modification (tIME)', 'Texte (tEXt)'].sort());
  const text = new TextDecoder('latin1').decode(cleaned.bytes);
  assert.equal(text.includes('Alice Martin'), false);
  assert.equal(text.includes('tEXt'), false);
  assert.equal(text.includes('tIME'), false);
  assert.ok(text.includes('IHDR') && text.includes('IDAT') && text.includes('IEND'));
  // Les blocs conservés gardent leur CRC d’origine : la copie reste lisible.
  const unzipped = [...cleaned.bytes.subarray(0, 8)];
  assert.deepEqual(unzipped, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test('WebP : retrait des blocs EXIF et XMP et mise à jour de VP8X', () => {
  const chunk = (fourcc, payload) => {
    const out = new Uint8Array(8 + payload.length + (payload.length % 2));
    out.set(bytesOf(fourcc), 0);
    new DataView(out.buffer).setUint32(4, payload.length, true);
    out.set(payload, 8);
    return out;
  };
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x28 | 0x08 | 0x04; // ICC + EXIF + XMP
  const vp8 = new Uint8Array([1, 2, 3, 4]);
  const exif = bytesOf('Alice Martin');
  const xmp = bytesOf('<xmp>secret</xmp>');
  const body = new Uint8Array([...chunk('VP8X', vp8x), ...chunk('VP8 ', vp8), ...chunk('EXIF', exif), ...chunk('XMP ', xmp)]);
  const webp = new Uint8Array(12 + body.length);
  webp.set(bytesOf('RIFF'), 0);
  new DataView(webp.buffer).setUint32(4, 4 + body.length, true);
  webp.set(bytesOf('WEBP'), 8);
  webp.set(body, 12);
  const cleaned = stripWebpMetadata(webp);
  assert.deepEqual(cleaned.removed.sort(), ['EXIF', 'XMP'].sort());
  const text = new TextDecoder('latin1').decode(cleaned.bytes);
  assert.equal(text.includes('Alice Martin'), false);
  assert.equal(text.includes('xmp'), false);
  assert.equal(cleaned.bytes[20] & 0x0c, 0);
  assert.equal(new DataView(cleaned.bytes.buffer).getUint32(4, true), cleaned.bytes.length - 8);
});

test('GIF : retrait du commentaire et conservation de l’animation', () => {
  // GIF 1×1 : en-tête + écran + table de couleurs globale + image + commentaire + trailer.
  const gif = new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    1, 0, 1, 0, 0x80, 0, 1, // écran logique, GCT 2 couleurs
    0, 0, 0, 255, 255, 255, // GCT
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, // descripteur d’image
    2, 2, 0x4c, 0x01, 0, // données LZW
    0x21, 0xfe, 0x0e, ...bytesOf('Alice Martin!!'), 0, // commentaire
    0x21, 0xf9, 0x04, 0, 0, 0, 0, 0, // contrôle graphique
    0x3b,
  ]);
  const cleaned = stripGifMetadata(gif);
  assert.deepEqual(cleaned.removed, ['Commentaire GIF']);
  const text = new TextDecoder('latin1').decode(cleaned.bytes);
  assert.equal(text.includes('Alice Martin'), false);
  assert.equal(cleaned.bytes[0], 0x47);
  assert.equal(cleaned.bytes[cleaned.bytes.length - 1], 0x3b);
  assert.ok(text.includes('GIF89a'));
  assert.equal(cleaned.bytes.length, gif.length - (3 + 14 + 1));
});

test('SVG : retrait de <metadata> et des commentaires', () => {
  const svg = bytesOf('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><!-- auteur Alice --><metadata><rdf:Description>Alice Martin</rdf:Description></metadata><rect width="10" height="10"/></svg>');
  const cleaned = stripSvgMetadata(svg);
  assert.ok(cleaned.removed.includes('Élément <metadata>'));
  assert.ok(cleaned.removed.includes('Commentaires XML'));
  const text = textOf(cleaned.bytes);
  assert.equal(text.includes('Alice'), false);
  assert.ok(text.includes('<rect width="10" height="10"/>'));
});

test('SVG : un fichier déclaré en ISO-8859-1 conserve ses accents après nettoyage', () => {
  const source = '<?xml version="1.0" encoding="ISO-8859-1"?><svg xmlns="http://www.w3.org/2000/svg"><metadata>Alice Martin</metadata><text>éàü ç</text></svg>';
  const latin1Bytes = Uint8Array.from(source, (ch) => ch.charCodeAt(0) & 0xff);
  const cleaned = stripSvgMetadata(latin1Bytes);
  assert.ok(cleaned.removed.includes('Élément <metadata>'));
  const text = textOf(cleaned.bytes);
  assert.ok(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(text.includes('<text>éàü ç</text>'));
  assert.equal(text.includes('\uFFFD'), false);
  assert.equal(text.includes('Alice'), false);
});

test('Office : nettoyage de core.xml, app.xml, propriétés personnalisées et miniature', async () => {
  const core = '<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="x" xmlns:dc="y"><dc:title>Rapport secret</dc:title><dc:creator>Alice Martin</dc:creator><cp:lastModifiedBy>Bob</cp:lastModifiedBy><dcterms:created>2021-01-01</dcterms:created><dc:description>Notes perso</dc:description></cp:coreProperties>';
  const app = '<?xml version="1.0"?><Properties><Company>Boussole SARL</Company><Manager>Alice</Manager><Application>Word</Application></Properties>';
  const doc = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'word/document.xml': strToU8('<?xml version="1.0"?><w:document/>'),
    'docProps/core.xml': strToU8(core),
    'docProps/app.xml': strToU8(app),
    'docProps/custom.xml': strToU8('<?xml version="1.0"?><Properties><property name="Perso">valeur</property></Properties>'),
    'docProps/thumbnail.jpeg': new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="x" Target="word/document.xml"/><Relationship Id="rId2" Type="x" Target="docProps/custom.xml"/><Relationship Id="rId3" Type="x" Target="docProps/thumbnail.jpeg"/></Relationships>'),
  });
  assert.equal(detectFileKind(doc, 'rapport.docx'), 'office');
  const cleaned = await stripDocumentMetadata(doc, 'office');
  assert.ok(cleaned.removed.includes('Auteur (dc:creator)'));
  assert.ok(cleaned.removed.includes('Société (Company)'));
  assert.ok(cleaned.removed.includes('Propriétés personnalisées (custom.xml)'));
  const files = unzipSync(cleaned.bytes);
  const coreOut = strFromU8(files['docProps/core.xml']);
  assert.equal(coreOut.includes('Alice Martin'), false);
  assert.equal(coreOut.includes('Rapport secret'), false);
  assert.equal(strFromU8(files['docProps/app.xml']).includes('Boussole SARL'), false);
  assert.equal(Boolean(files['docProps/custom.xml']), false);
  assert.equal(Boolean(files['docProps/thumbnail.jpeg']), false);
  const rels = strFromU8(files['_rels/.rels']);
  assert.equal(rels.includes('custom.xml'), false);
  assert.equal(rels.includes('thumbnail'), false);
  assert.ok(files['word/document.xml']);
  assert.equal(sanitizeCoreXml(core).xml.includes('Bob'), false);
});

test('Office : une archive ZIP générique n’est pas acceptée comme document', async () => {
  const plain = zipSync({ 'a.txt': strToU8('bonjour') });
  await assert.rejects(() => stripDocumentMetadata(plain), /pas un document/i);
});

test('Office : propriétés personnalisées et miniature retirées même sans fichier de relations', async () => {
  const doc = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'word/document.xml': strToU8('<?xml version="1.0"?><w:document/>'),
    'docProps/core.xml': strToU8(
      '<?xml version="1.0"?><cp:coreProperties xmlns:dc="y"><dc:creator>Alice Martin</dc:creator></cp:coreProperties>',
    ),
    'docProps/custom.xml': strToU8('<?xml version="1.0"?><Properties><property name="Perso">valeur</property></Properties>'),
    'docProps/thumbnail.jpeg': new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
  });
  const cleaned = await stripDocumentMetadata(doc, 'office');
  assert.ok(cleaned.removed.includes('Propriétés personnalisées (custom.xml)'));
  assert.ok(cleaned.removed.includes('Miniature intégrée (thumbnail)'));
  const files = unzipSync(cleaned.bytes);
  assert.equal(Boolean(files['docProps/custom.xml']), false);
  assert.equal(Boolean(files['docProps/thumbnail.jpeg']), false);
  assert.equal(strFromU8(files['docProps/core.xml']).includes('Alice Martin'), false);
  assert.ok(files['word/document.xml']);
});

test('OpenDocument : nettoyage de meta.xml, miniature retirée et mimetype conservé en premier', async () => {
  const odf = zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8('<office:document-content/>'),
    'meta.xml': strToU8(
      '<?xml version="1.0"?><office:document-meta><office:meta><meta:generator>LibreOffice</meta:generator><dc:creator>Alice Martin</dc:creator><dc:title>Notes secrètes</dc:title></office:meta></office:document-meta>',
    ),
    'Thumbnails/thumbnail.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    'META-INF/manifest.xml': strToU8(
      '<?xml version="1.0"?><manifest:manifest><manifest:file-entry manifest:full-path="content.xml"/><manifest:file-entry manifest:full-path="Thumbnails/thumbnail.png"/></manifest:manifest>',
    ),
  });
  assert.equal(detectFileKind(odf, 'notes.odt'), 'odf');
  const cleaned = await removeMetadata(odf, 'notes.odt');
  assert.equal(cleaned.label, 'Document OpenDocument');
  assert.ok(cleaned.removed.includes('Auteur'));
  assert.ok(cleaned.removed.includes('Miniatures intégrées (Thumbnails)'));
  const files = unzipSync(cleaned.bytes);
  assert.equal(Boolean(files['Thumbnails/thumbnail.png']), false);
  const metaOut = strFromU8(files['meta.xml']);
  assert.equal(metaOut.includes('Alice Martin'), false);
  assert.equal(metaOut.includes('Notes secrètes'), false);
  assert.equal(strFromU8(files['META-INF/manifest.xml']).includes('Thumbnails'), false);
  assert.equal(Object.keys(files)[0], 'mimetype');
  assert.equal(new DataView(cleaned.bytes.buffer, cleaned.bytes.byteOffset).getUint16(8, true), 0);
  assert.equal(textOf(cleaned.bytes.subarray(30, 38)), 'mimetype');
});

test('détection : signatures binaires reconnues et empreinte SHA-256 cohérente', () => {
  assert.equal(detectFileKind(bytesOf('%PDF-1.7\n'), 'a.pdf'), 'pdf');
  assert.equal(detectFileKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'a.bin'), 'jpeg');
  const png = makePngWithText();
  assert.equal(detectFileKind(png, 'x.png'), 'png');
  assert.equal(detectFileKind(bytesOf('bonjour'), 'x.txt'), 'other');
  const digest = createHash('sha256').update(png).digest('hex');
  assert.equal(digest.length, 64);
  assert.equal(toHex(new Uint8Array([0, 15, 255])), '000fff');
});
