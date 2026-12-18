import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';

import {
  parseRtfText, parseCsvText, csvStringify, buildDocxBytes, buildOdtBytes, buildEpubBytes,
} from '../src/lib/converters/doc-core.js';
import { convertDocuments } from '../src/lib/converters/documents.js';
import { CONVERTER_SPEC_BY_ID } from '../src/lib/converters/registry.js';

const fakeFile = (name, type = 'application/octet-stream') => ({ name, type, size: 10 });

const readZipText = (bytes, path) => strFromU8(unzipSync(bytes)[path]);

test('CSV : analyse des guillemets, séparateurs et sérialisation', () => {
  const rows = parseCsvText('nom;ville;note\n"Dupont; Jean";Paris;12,5\n"Dit ""bonjour""";Lyon;8\n', ';');
  assert.deepEqual(rows, [['nom', 'ville', 'note'], ['Dupont; Jean', 'Paris', '12,5'], ['Dit "bonjour"', 'Lyon', '8']]);
  const csv = csvStringify(rows, ',');
  assert.match(csv, /Dupont; Jean,Paris,"12,5"/);
  assert.match(csv, /"Dit ""bonjour"""/);
  assert.deepEqual(parseCsvText(csv, ','), rows);
  const csvSemi = csvStringify(rows, ';');
  assert.match(csvSemi, /"Dupont; Jean"/);
  assert.deepEqual(parseCsvText(csvSemi, ';'), rows);
});

test('RTF : texte, accents hexadécimaux, Unicode et destinations ignorées', () => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}{\*\generator Test;}\f0\fs24 Bonjour l\'e9t\'e9 \u8212? monde.\par Deuxi\'e8me paragraphe.\par}`;
  const parsed = parseRtfText(new TextEncoder().encode(rtf));
  assert.equal(parsed.paragraphs.length, 2);
  assert.match(parsed.paragraphs[0], /Bonjour lété — monde\./);
  assert.match(parsed.paragraphs[0], /— monde\./);
  assert.match(parsed.paragraphs[1], /Deuxième paragraphe\./);
  assert.doesNotMatch(parsed.text, /Arial|generator|Test/);
});

test('DOCX : archive OOXML valide, styles, tableaux et sauts de page', async () => {
  const blocks = [
    { type: 'h1', text: 'Rapport & bilan' },
    { type: 'p', text: 'Ligne une\nLigne deux' },
    { type: 'li', text: 'Premier point' },
    { type: 'table', rows: [['Colonne A', 'Colonne B'], ['1', '2']] },
    { type: 'pagebreak' },
    { type: 'h2', text: 'Suite' },
  ];
  const bytes = await buildDocxBytes(blocks, { title: 'Mon titre', author: 'Boussole' }, true);
  const entries = unzipSync(bytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'docProps/core.xml']) {
    assert.ok(entries[name], `entrée présente : ${name}`);
  }
  const documentXml = strFromU8(entries['word/document.xml']);
  assert.match(documentXml, /Rapport &amp; bilan/);
  assert.match(documentXml, /w:type="page"/);
  assert.match(documentXml, /<w:tbl>/);
  assert.match(documentXml, /Heading1/);
  const core = strFromU8(entries['docProps/core.xml']);
  assert.match(core, /<dc:title>Mon titre<\/dc:title>/);
  // Métadonnées supprimées
  const stripped = await buildDocxBytes([{ type: 'p', text: 'x' }], { title: 'Secret', author: 'Moi' }, false);
  const strippedCore = strFromU8(unzipSync(stripped)['docProps/core.xml']);
  assert.doesNotMatch(strippedCore, /Secret|Moi/);
});

test('ODT : mimetype non compressé en premier, contenu et images intégrées', async () => {
  // PNG 1x1 valide
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n2cAAAAASUVORK5CYII=';
  const bytes = await buildOdtBytes([
    { type: 'h1', text: 'Titre' },
    { type: 'p', text: 'Texte & <balises>' },
    { type: 'li', text: 'Élément', ordered: false },
    { type: 'table', rows: [['A', 'B'], ['1', '2']] },
    { type: 'img', dataUrl: `data:image/png;base64,${pngBase64}` },
  ], { title: 'Doc ODT' }, true);
  // Premier fichier local = mimetype, méthode 0 (stored)
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b); assert.equal(bytes[2], 0x03); assert.equal(bytes[3], 0x04);
  const method = bytes[8] | (bytes[9] << 8);
  assert.equal(method, 0, 'mimetype stocké sans compression');
  const nameLen = bytes[26] | (bytes[27] << 8);
  assert.equal(new TextDecoder().decode(bytes.slice(30, 30 + nameLen)), 'mimetype');
  const entries = unzipSync(bytes);
  assert.equal(strFromU8(entries.mimetype), 'application/vnd.oasis.opendocument.text');
  assert.ok(entries['META-INF/manifest.xml']);
  assert.ok(entries['Pictures/image1.png']);
  const content = strFromU8(entries['content.xml']);
  assert.match(content, /Titre/);
  assert.match(content, /Texte &amp; &lt;balises&gt;/);
  assert.match(content, /table:table/);
  assert.match(content, /draw:image/);
  const manifest = strFromU8(entries['META-INF/manifest.xml']);
  assert.match(manifest, /Pictures\/image1\.png/);
});

test('EPUB : structure EPUB 3, mimetype en premier, navigation séparée', async () => {
  const bytes = await buildEpubBytes({
    title: 'Mon livre', author: 'Auteure', chapters: [
      { title: 'Chapitre 1', html: '<p>Bonjour</p>' },
      { title: 'Chapitre 2', html: '<p>Suite</p>' },
    ],
  });
  const method = bytes[8] | (bytes[9] << 8);
  assert.equal(method, 0);
  const nameLen = bytes[26] | (bytes[27] << 8);
  assert.equal(new TextDecoder().decode(bytes.slice(30, 30 + nameLen)), 'mimetype');
  const entries = unzipSync(bytes);
  assert.equal(strFromU8(entries.mimetype), 'application/epub+zip');
  assert.ok(entries['META-INF/container.xml']);
  const opf = strFromU8(entries['OEBPS/content.opf']);
  assert.match(opf, /<dc:title>Mon livre<\/dc:title>/);
  assert.match(opf, /<dc:creator>Auteure<\/dc:creator>/);
  assert.match(opf, /properties="nav"/);
  const navItems = [...opf.matchAll(/<item [^>]*>/g)].map((m) => m[0]);
  assert.equal(navItems.filter((line) => line.includes('properties="nav"')).length, 1, 'un seul document de navigation');
  assert.ok(entries['OEBPS/nav.xhtml']);
  assert.ok(entries['OEBPS/text/chap001.xhtml']);
  assert.ok(entries['OEBPS/text/chap002.xhtml']);
  assert.match(strFromU8(entries['OEBPS/text/chap001.xhtml']), /Bonjour/);
});

test('TXT -> PDF : PDF valide, accents et pagination', async () => {
  const spec = CONVERTER_SPEC_BY_ID['txt-vers-pdf'];
  const text = Array.from({ length: 120 }, (_, i) => `Ligne ${i + 1} : été, œuvre, çà et là — vérification.`).join('\n');
  const bytes = new TextEncoder().encode(text);
  const result = await convertDocuments({
    spec, file: fakeFile('notes.txt', 'text/plain'), bytes, options: { fontSize: '11', keepMetadata: true }, progress: () => {},
  });
  assert.equal(result.outputs.length, 1);
  assert.equal(result.outputs[0].name, 'notes.pdf');
  assert.equal(result.outputs[0].ext, 'pdf');
  assert.equal(new TextDecoder().decode(result.outputs[0].bytes.slice(0, 5)), '%PDF-');
  const pdf = await PDFDocument.load(result.outputs[0].bytes);
  assert.ok(pdf.getPageCount() >= 2, 'plusieurs pages');
  const textBytes = await PDFDocument.load(result.outputs[0].bytes);
  assert.equal(textBytes.getTitle(), 'notes');
});

test('RTF -> PDF : conversion bout en bout', async () => {
  const spec = CONVERTER_SPEC_BY_ID['rtf-vers-pdf'];
  const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}Bonjour \b gras\b0  et l\'e9t\'e9.\par Second paragraphe.}`;
  const result = await convertDocuments({
    spec, file: fakeFile('lettre.rtf', 'application/rtf'), bytes: new TextEncoder().encode(rtf),
    options: { fontSize: '11', keepMetadata: true }, progress: () => {},
  });
  assert.equal(result.outputs[0].ext, 'pdf');
  assert.equal(new TextDecoder().decode(result.outputs[0].bytes.slice(0, 5)), '%PDF-');
  assert.ok(result.warnings.some((w) => /RTF simplifiée/.test(w)));
});

test('CSV -> PDF : tableau multi-pages, en-tête répété, limite de colonnes', async () => {
  const spec = CONVERTER_SPEC_BY_ID['csv-vers-pdf'];
  const lines = ['Nom;Ville;Montant'];
  for (let i = 0; i < 95; i += 1) lines.push(`Client ${i};Ville ${i};${i * 10},50`);
  const result = await convertDocuments({
    spec, file: fakeFile('ventes.csv', 'text/csv'), bytes: new TextEncoder().encode(lines.join('\n')),
    options: { fontSize: '9', delimiter: 'auto', keepMetadata: true }, progress: () => {},
  });
  assert.equal(result.outputs[0].ext, 'pdf');
  const pdf = await PDFDocument.load(result.outputs[0].bytes);
  assert.ok(pdf.getPageCount() >= 2);
});

test('XLSX -> PDF : plusieurs feuilles et valeurs formatées', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Produit', 'Prix'], ['A', 12.5], ['B', 7]]), 'Produits');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Mois', 'Total'], ['Janvier', 100]]), 'Synthèse');
  const bytes = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
  const spec = CONVERTER_SPEC_BY_ID['xlsx-vers-pdf'];
  const result = await convertDocuments({
    spec, file: fakeFile('classeur.xlsx'), bytes, options: { fontSize: '9', keepMetadata: true }, progress: () => {},
  });
  assert.equal(result.outputs[0].ext, 'pdf');
  const pdf = await PDFDocument.load(result.outputs[0].bytes);
  assert.equal(pdf.getPageCount(), 2, 'une page par feuille');
  assert.ok(result.warnings.some((w) => /graphiques/i.test(w)));
});

test('erreurs compréhensibles : texte vide, opération inconnue', async () => {
  const spec = CONVERTER_SPEC_BY_ID['txt-vers-pdf'];
  await assert.rejects(
    () => convertDocuments({ spec, file: fakeFile('vide.txt'), bytes: new Uint8Array(), options: {}, progress: () => {} }),
    /texte est vide/i,
  );
  await assert.rejects(
    () => convertDocuments({ spec: { op: 'inconnu->pdf' }, file: fakeFile('x.txt'), bytes: new Uint8Array([65]), options: {}, progress: () => {} }),
    /non prise en charge/i,
  );
});
