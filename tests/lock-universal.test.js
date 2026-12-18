import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '@cantoo/pdf-lib';
import { zipSync, strToU8, strFromU8, unzipSync } from 'fflate';
import CFB from 'cfb';
import {
  planUniversalProtection,
  protectUniversalFiles,
  unlockUniversalFile,
  validateNewPassword,
  readItemBytes,
  createEncryptedZipWithProgress,
  inspectPdfEncryption,
} from '../src/lib/universal-lock.js';
import { encryptOoxml, decryptOoxml, isOleCompound, ooxmlKindFromBytes } from '../src/lib/ooxml-crypto.js';
import { protectPdf, inspectZip } from '../src/lib/securefile.js';

/* ------------------------------ Jeux de données --------------------------- */

const DOCX = zipSync({
  '[Content_Types].xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  ),
  '_rels/.rels': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  ),
  'word/document.xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Bonjour Boussole — café</w:t></w:r></w:p></w:body></w:document>',
  ),
});

const XLSX = zipSync({
  '[Content_Types].xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
  ),
  '_rels/.rels': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  ),
  'xl/workbook.xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Budget" sheetId="1"/></sheets></workbook>',
  ),
  'xl/worksheets/sheet1.xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Montant</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
  ),
  'xl/sharedStrings.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1"><si><t>Montant</t></si></sst>'),
});

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);

async function makePdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300, 200]);
  doc.addPage([300, 200]);
  return new Uint8Array(await doc.save());
}

function item(name, bytes) {
  return { name, bytes, size: bytes.byteLength };
}

function plainZip(files) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
}

function makeTracker() {
  const events = [];
  return {
    events,
    onProgress(fraction, label) {
      events.push({ fraction, label });
    },
  };
}

function assertProgress(events) {
  assert.ok(events.length >= 2, 'la progression émet plusieurs étapes réelles');
  assert.ok(events.every((event) => event.fraction >= 0 && event.fraction <= 1), 'progression entre 0 et 1');
  assert.equal(events.at(-1).fraction, 1, 'progression terminée à 100 %');
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(events[i].fraction >= events[i - 1].fraction, 'progression monotone');
    assert.ok(events[i].label, 'chaque étape est décrite');
  }
}

/* ------------------------------- Planification ---------------------------- */

/* PDF anciens (révisions 2 et 4) générés avec pikepdf 10.18.4 pour vérifier le rôle et les permissions. */
const base64Bytes = (value) => new Uint8Array(Buffer.from(value, 'base64'));
const PDF_R2_DENY = base64Bytes('JVBERi0xLjcKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgNCAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL09ialN0bSAvTGVuZ3RoIDE1NiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvTiAxIC9GaXJzdCA0ID4+CnN0cmVhbQqzkN+u0fPvoNw6PTpOpa8yKirrdhLGwXyCpM5JmCdDC/FfA3AuliNyHGXCUBu+xLIutagfIdruwi+e95THWX/+VUDX74DhmqRDkGqVwprlt5oDj45vfYuk/t/+byK840hxy5GDle3BOglTqjKfHvUUdPsV40HQX6PILCYX2KHvSl/p5WVNrhJqrfOokBp1PyuggsFVWXsk5CcCjjgKZW5kc3RyZWFtCmVuZG9iago0IDAgb2JqCjw8IC9Db3VudCAxIC9LaWRzIFsgNSAwIFIgXSAvVHlwZSAvUGFnZXMgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL01lZGlhQm94IFsgMCAwIDMwMCA0MDAgXSAvUGFyZW50IDQgMCBSIC9SZXNvdXJjZXMgPDwgPj4gL1R5cGUgL1BhZ2UgPj4KZW5kb2JqCjYgMCBvYmoKPDwgL0ZpbHRlciAvU3RhbmRhcmQgL0xlbmd0aCA0MCAvTyA8OGUyNWU0NGJjYmEyODRlMjI4M2I5NTg5ZTMxNDgwNGMyN2QyOWIyNDExODEyMDljOTcxMTcyNDMwN2NjYzIzYj4gL1AgLTQ0IC9SIDIgL1UgPDM5MjFmOWQ2NGI0N2JiZDQyM2JiODQ4YTZkN2RlYzNjMzQ3NGFjN2VmMTUwMzFkMDEyMWNmOGFmOTJiZTZmYmE+IC9WIDEgPj4KZW5kb2JqCjcgMCBvYmoKPDwgL1R5cGUgL1hSZWYgL0xlbmd0aCAzNiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvRGVjb2RlUGFybXMgPDwgL0NvbHVtbnMgMyAvUHJlZGljdG9yIDEyID4+IC9XIFsgMSAyIDAgXSAvSW5mbyAzIDAgUiAvUm9vdCAxIDAgUiAvU2l6ZSA4IC9JRCBbPGRkMWQ3NjljMWJmNjM5ZjU4Yzg4ZjA1ZTVkODJkYjQ2PjxkZDFkNzY5YzFiZjYzOWY1OGM4OGYwNWU1ZDgyZGI0Nj5dIC9FbmNyeXB0IDYgMCBSID4+CnN0cmVhbQp4nGNiYGBgYmTgZ2JgMATSh5j+M9oB2dZAHMXEwHgeACqXA7gKZW5kc3RyZWFtCmVuZG9iagpzdGFydHhyZWYKNjc2CiUlRU9GCg==');
const PDF_R4_DENY = base64Bytes('JVBERi0xLjcKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgNCAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL09ialN0bSAvTGVuZ3RoIDE3NiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvTiAxIC9GaXJzdCA0ID4+CnN0cmVhbQqtRw5E7aOrFPc4YNBxC/imSA4Wm5lToQoY7A8lP2TXJNMgQeA/svkEBhCp5tk7a6k6Wa/dYbZWJMOrsQKawEW7eHPyJAnCzaNKsAhKTJvQZNqpF1sgkh80rMzdqqgQLeDvCnds9lSvPqKg+fjsFGgpDP6cpmRTtVtzJJU4pjjE/SBFLEf83yni6VJUaorCBTAepEoaBe6WpMpgHar9Bi1cerKgPLPYcusotX0+j5AtwwplbmRzdHJlYW0KZW5kb2JqCjQgMCBvYmoKPDwgL0NvdW50IDEgL0tpZHMgWyA1IDAgUiBdIC9UeXBlIC9QYWdlcyA+PgplbmRvYmoKNSAwIG9iago8PCAvTWVkaWFCb3ggWyAwIDAgMzAwIDQwMCBdIC9QYXJlbnQgNCAwIFIgL1Jlc291cmNlcyA8PCA+PiAvVHlwZSAvUGFnZSA+PgplbmRvYmoKNiAwIG9iago8PCAvQ0YgPDwgL1N0ZENGIDw8IC9BdXRoRXZlbnQgL0RvY09wZW4gL0NGTSAvQUVTVjIgL0xlbmd0aCAxNiA+PiA+PiAvRmlsdGVyIC9TdGFuZGFyZCAvTGVuZ3RoIDEyOCAvTyA8ZGZiYjMzZTVjMzBlNWYxNDg2Zjg2NTgyY2Y1MDY2MWM1MGIzMzAyYWU3MWExNTA2MjJmZDVkOGY0ZjVhODM4ND4gL09FIDw+IC9QIC0xMzI0IC9SIDQgL1N0bUYgL1N0ZENGIC9TdHJGIC9TdGRDRiAvVSA8NWY4OWFjMGZkMTJlN2ExNDlhZGZmNDEwNGZlY2Q2NDgwMDIxNDQ2OTkwYjllNDExNDA3MWE0ZDkxMDQ5ODRjMT4gL1VFIDw+IC9WIDQgPj4KZW5kb2JqCjcgMCBvYmoKPDwgL1R5cGUgL1hSZWYgL0xlbmd0aCAzNiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvRGVjb2RlUGFybXMgPDwgL0NvbHVtbnMgMyAvUHJlZGljdG9yIDEyID4+IC9XIFsgMSAyIDAgXSAvSW5mbyAzIDAgUiAvUm9vdCAxIDAgUiAvU2l6ZSA4IC9JRCBbPGRkMWQ3NjljMWJmNjM5ZjU4Yzg4ZjA1ZTVkODJkYjQ2PjxkZDFkNzY5YzFiZjYzOWY1OGM4OGYwNWU1ZDgyZGI0Nj5dIC9FbmNyeXB0IDYgMCBSID4+CnN0cmVhbQp4nGNiYGBgYmTgZ2JgMATSh5j+MwYB2dZAHMXEwGQDACsKAzoKZW5kc3RyZWFtCmVuZG9iagpzdGFydHhyZWYKODA1CiUlRU9GCg==');
const PDF_R4_ALLOW = base64Bytes('JVBERi0xLjcKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgNCAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL09ialN0bSAvTGVuZ3RoIDE3NiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvTiAxIC9GaXJzdCA0ID4+CnN0cmVhbQr8Q00T7TwiZFQx4f280I67SObdIw6NiuW7uT70JFKlW1IQGcctmqnjXNVJCdglvm3AHqTaLcroBlvahMbX79hCN6+jX8oJpn4wqfe7YTjXajDyIE6RG/dlOA8WGpjqu4/qhRFfFpQYvWbF6Rf9644IY6ST3AhRk4+3yJ8DXHGKdwc+bH5/Iz33jI0gmj++XD+KY/Zswoof9gkd9nSAqbXBlHsL2WHWjGFKiwtz2KHI/QplbmRzdHJlYW0KZW5kb2JqCjQgMCBvYmoKPDwgL0NvdW50IDEgL0tpZHMgWyA1IDAgUiBdIC9UeXBlIC9QYWdlcyA+PgplbmRvYmoKNSAwIG9iago8PCAvTWVkaWFCb3ggWyAwIDAgMzAwIDQwMCBdIC9QYXJlbnQgNCAwIFIgL1Jlc291cmNlcyA8PCA+PiAvVHlwZSAvUGFnZSA+PgplbmRvYmoKNiAwIG9iago8PCAvQ0YgPDwgL1N0ZENGIDw8IC9BdXRoRXZlbnQgL0RvY09wZW4gL0NGTSAvQUVTVjIgL0xlbmd0aCAxNiA+PiA+PiAvRmlsdGVyIC9TdGFuZGFyZCAvTGVuZ3RoIDEyOCAvTyA8ZGZiYjMzZTVjMzBlNWYxNDg2Zjg2NTgyY2Y1MDY2MWM1MGIzMzAyYWU3MWExNTA2MjJmZDVkOGY0ZjVhODM4ND4gL09FIDw+IC9QIC00IC9SIDQgL1N0bUYgL1N0ZENGIC9TdHJGIC9TdGRDRiAvVSA8ZTk5MjU1YjUyODdlYTFhYjI0N2IzY2JkODNmMjkzMTIwMDIxNDQ2OTkwYjllNDExNDA3MWE0ZDkxMDQ5ODRjMT4gL1VFIDw+IC9WIDQgPj4KZW5kb2JqCjcgMCBvYmoKPDwgL1R5cGUgL1hSZWYgL0xlbmd0aCAzNiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvRGVjb2RlUGFybXMgPDwgL0NvbHVtbnMgMyAvUHJlZGljdG9yIDEyID4+IC9XIFsgMSAyIDAgXSAvSW5mbyAzIDAgUiAvUm9vdCAxIDAgUiAvU2l6ZSA4IC9JRCBbPGRkMWQ3NjljMWJmNjM5ZjU4Yzg4ZjA1ZTVkODJkYjQ2PjxkZDFkNzY5YzFiZjYzOWY1OGM4OGYwNWU1ZDgyZGI0Nj5dIC9FbmNyeXB0IDYgMCBSID4+CnN0cmVhbQp4nGNiYGBgYmTgZ2JgMATSh5j+MwYB2dZAHMXEwGQJACsHAzcKZW5kc3RyZWFtCmVuZG9iagpzdGFydHhyZWYKODAyCiUlRU9GCg==');

const PDF_R3_DENY = base64Bytes('JVBERi0xLjcKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgNCAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL09ialN0bSAvTGVuZ3RoIDE1NiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvTiAxIC9GaXJzdCA0ID4+CnN0cmVhbQoo8iCDdkJTboEtb/Khnp7/scaEPPqZJnQR5UjLXKMgPjgqbRQ44UTjgi95RMiI0mlEJv18DEqWZnUkDFrhJbEh0uYNtgDfYxIOxq3lIcZax7v5bWH4pTYY7LGGptL8/WLdmqNlw91TYn84e1iw00B8kEVYa4e9WEeCPRCkE6CGEDtGnopYh9wZwU4xuB2Vqw+Usje7hjpboO+6uKsKZW5kc3RyZWFtCmVuZG9iago0IDAgb2JqCjw8IC9Db3VudCAxIC9LaWRzIFsgNSAwIFIgXSAvVHlwZSAvUGFnZXMgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL01lZGlhQm94IFsgMCAwIDMwMCA0MDAgXSAvUGFyZW50IDQgMCBSIC9SZXNvdXJjZXMgPDwgPj4gL1R5cGUgL1BhZ2UgPj4KZW5kb2JqCjYgMCBvYmoKPDwgL0ZpbHRlciAvU3RhbmRhcmQgL0xlbmd0aCAxMjggL08gPGRmYmIzM2U1YzMwZTVmMTQ4NmY4NjU4MmNmNTA2NjFjNTBiMzMwMmFlNzFhMTUwNjIyZmQ1ZDhmNGY1YTgzODQ+IC9QIC0xMzI0IC9SIDMgL1UgPDVmODlhYzBmZDEyZTdhMTQ5YWRmZjQxMDRmZWNkNjQ4MDAyMTQ0Njk5MGI5ZTQxMTQwNzFhNGQ5MTA0OTg0YzE+IC9WIDIgPj4KZW5kb2JqCjcgMCBvYmoKPDwgL1R5cGUgL1hSZWYgL0xlbmd0aCAzNiAvRmlsdGVyIC9GbGF0ZURlY29kZSAvRGVjb2RlUGFybXMgPDwgL0NvbHVtbnMgMyAvUHJlZGljdG9yIDEyID4+IC9XIFsgMSAyIDAgXSAvSW5mbyAzIDAgUiAvUm9vdCAxIDAgUiAvU2l6ZSA4IC9JRCBbPGRkMWQ3NjljMWJmNjM5ZjU4Yzg4ZjA1ZTVkODJkYjQ2PjxkZDFkNzY5YzFiZjYzOWY1OGM4OGYwNWU1ZDgyZGI0Nj5dIC9FbmNyeXB0IDYgMCBSID4+CnN0cmVhbQp4nGNiYGBgYmTgZ2JgMATSh5j+M9oB2dZAHMXEwHgJACqaA7sKZW5kc3RyZWFtCmVuZG9iagpzdGFydHhyZWYKNjc5CiUlRU9GCg==');

test('plan : choisit la méthode native selon le format et signale les repli ZIP', () => {
  const pdf = planUniversalProtection([{ name: 'contrat.pdf', size: 10 }]);
  assert.equal(pdf.method, 'pdf');
  assert.equal(pdf.outputName, 'contrat-protege.pdf');
  assert.match(pdf.formatLabel, /PDF chiffré AES-256/);

  const docx = planUniversalProtection([{ name: 'lettre.docx', size: 10 }]);
  assert.equal(docx.method, 'docx');
  assert.equal(docx.outputName, 'lettre-protege.docx');
  assert.match(docx.formatLabel, /DOCX chiffré Microsoft Office Agile/);

  const xlsx = planUniversalProtection([{ name: 'budget.xlsx', size: 10 }]);
  assert.equal(xlsx.method, 'xlsx');
  assert.equal(xlsx.outputName, 'budget-protege.xlsx');

  const zip = planUniversalProtection([{ name: 'archive.zip', size: 10 }]);
  assert.equal(zip.method, 'zip-existing');
  assert.equal(zip.outputName, 'archive-protege.zip');

  const image = planUniversalProtection([{ name: 'photo.jpg', size: 10 }]);
  assert.equal(image.method, 'zip-wrap');
  assert.equal(image.outputName, 'photo-protege.zip');
  assert.match(image.notice, /pas de chiffrement natif/i);
  assert.match(image.formatLabel, /ZIP chiffré AES-256/);

  const oldDoc = planUniversalProtection([{ name: 'ancien.doc', size: 10 }]);
  assert.equal(oldDoc.method, 'zip-wrap', 'un ancien .doc passe en archive ZIP, sans fausse protection Office');

  const multi = planUniversalProtection([
    { name: 'a.pdf', size: 10 },
    { name: 'b.docx', size: 10 },
  ]);
  assert.equal(multi.method, 'zip-wrap');
  assert.equal(multi.outputName, 'fichiers-proteges.zip');
  assert.match(multi.notice, /2 fichiers/);

  const pdfHead = new Uint8Array(16);
  pdfHead.set(new TextEncoder().encode('%PDF-1.7\n'));
  assert.equal(planUniversalProtection([{ name: 'sans-extension', size: 10, head: pdfHead }]).method, 'pdf');

  const oleHead = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  const already = planUniversalProtection([{ name: 'secret.docx', size: 10, head: oleHead }]);
  assert.equal(already.blocked, true);
  assert.match(already.blockedReason, /déjà protégé/);

  // Le contenu réel prime sur l’extension : un DOCX/XLSX renommé reste reconnu.
  const docxProbe = { size: DOCX.length, head: DOCX.subarray(0, 1024), tail: DOCX.subarray(Math.max(0, DOCX.length - 131072)) };
  const xlsxProbe = { size: XLSX.length, head: XLSX.subarray(0, 1024), tail: XLSX.subarray(Math.max(0, XLSX.length - 131072)) };
  assert.equal(planUniversalProtection([{ name: 'Lettre.docx.bin', ...docxProbe }]).method, 'docx');
  assert.equal(planUniversalProtection([{ name: 'budget.bin', ...xlsxProbe }]).method, 'xlsx');
  assert.equal(planUniversalProtection([{ name: 'archive.zip', ...docxProbe }]).method, 'docx');
});

test('Office : un DOCX/XLSX renommé est chiffré nativement puis restauré', async () => {
  const renamed = planUniversalProtection([{ name: 'Lettre.docx.bin', size: DOCX.length, head: DOCX.subarray(0, 1024), tail: DOCX.subarray(Math.max(0, DOCX.length - 131072)) }]);
  assert.equal(renamed.outputName, 'Lettre.docx-protege.docx');
  const result = await protectUniversalFiles([item('Lettre.docx.bin', DOCX)], { password: 'Renomme-Solide-2026!' });
  assert.equal(result.name, 'Lettre.docx-protege.docx');
  assert.equal(result.kind, 'docx');
  assert.equal(isOleCompound(result.bytes), true);
  const unlocked = await unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Renomme-Solide-2026!' });
  assert.equal(unlocked.name, 'Lettre.docx-deverrouille.docx');
  assert.equal(ooxmlKindFromBytes(unlocked.bytes), 'docx');
  assert.match(strFromU8(unzipSync(unlocked.bytes)['word/document.xml']), /Bonjour Boussole/);

  const xlsxResult = await protectUniversalFiles([item('budget.bin', XLSX)], { password: 'Renomme-Solide-2026!' });
  assert.equal(xlsxResult.name, 'budget-protege.xlsx');
  assert.equal(xlsxResult.kind, 'xlsx');
  const xlsxUnlocked = await unlockUniversalFile({ name: xlsxResult.name, bytes: xlsxResult.bytes }, { password: 'Renomme-Solide-2026!' });
  assert.equal(xlsxUnlocked.name, 'budget-deverrouille.xlsx');
  assert.equal(ooxmlKindFromBytes(xlsxUnlocked.bytes), 'xlsx');
});

/* --------------------------- Chiffrement Office --------------------------- */

test('Office : chiffre un DOCX au format Agile et le restaure à l’identique', async () => {
  const tracker = makeTracker();
  const result = await protectUniversalFiles([item('Lettre de mission.docx', DOCX)], {
    password: 'Très-Solide-2026!',
    confirmation: 'Très-Solide-2026!',
    onProgress: tracker.onProgress,
  });
  assert.equal(result.name, 'Lettre de mission-protege.docx');
  assert.equal(result.kind, 'docx');
  assert.equal(result.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(isOleCompound(result.bytes), true, 'conteneur OLE Compound File');
  assert.equal(ooxmlKindFromBytes(result.bytes), null, 'le contenu ZIP d’origine n’est plus visible');
  const text = new TextDecoder('latin1').decode(result.bytes);
  assert.equal(text.includes('Bonjour Boussole'), false);
  assert.equal(text.includes('word/document.xml'), false);
  assert.match(result.methodLabel, /Agile Encryption/);
  assert.deepEqual(result.sourceNames, ['Lettre de mission.docx']);
  assertProgress(tracker.events);

  const unlocked = await unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Très-Solide-2026!' });
  assert.equal(unlocked.name, 'Lettre de mission-deverrouille.docx');
  assert.equal(unlocked.kind, 'docx');
  assert.deepEqual([...unlocked.bytes], [...DOCX]);
  const entries = unzipSync(unlocked.bytes);
  assert.match(strFromU8(entries['word/document.xml']), /Bonjour Boussole/);
});

test('Office : chiffre un XLSX, refuse un mauvais mot de passe et détecte une altération', async () => {
  const result = await protectUniversalFiles([item('budget.xlsx', XLSX)], { password: 'Budget-Excel-2026!' });
  assert.equal(result.name, 'budget-protege.xlsx');
  assert.equal(result.kind, 'xlsx');
  assert.equal(isOleCompound(result.bytes), true);
  const unlocked = await unlockUniversalFile({ name: 'budget.xlsx', bytes: result.bytes }, { password: 'Budget-Excel-2026!' });
  assert.equal(unlocked.kind, 'xlsx');
  assert.deepEqual([...unlocked.bytes], [...XLSX]);

  await assert.rejects(
    () => unlockUniversalFile({ name: 'budget.xlsx', bytes: result.bytes }, { password: 'Mauvais-Mot-De-Passe' }),
    (error) => error.code === 'password' && /Mot de passe incorrect/.test(error.message),
  );

  // Altération du flux EncryptedPackage : le contrôle HMAC doit refuser le fichier.
  const compound = CFB.read(result.bytes, { type: 'array' });
  const entry = CFB.find(compound, '/EncryptedPackage');
  const tamperedContent = Uint8Array.from(entry.content);
  tamperedContent[64] ^= 0x01;
  entry.content = tamperedContent;
  const tampered = new Uint8Array(CFB.write(compound, { type: 'array' }));
  await assert.rejects(
    () => unlockUniversalFile({ name: 'budget.xlsx', bytes: tampered }, { password: 'Budget-Excel-2026!' }),
    (error) => error.code === 'integrity' && /intégrité/.test(error.message),
  );
});

test('Office : refuse un faux DOCX, un fichier déjà chiffré et les mots de passe faibles', async () => {
  await assert.rejects(
    () => protectUniversalFiles([item('faux.docx', plainZip({ 'a.txt': 'pas word' }))], { password: 'MotDePasse!2026' }),
    /pas un document Word \.docx valide/,
  );
  // Contenu Word avec extension Excel : le contenu réel prime, le fichier est chiffré en DOCX.
  const wrongExt = await protectUniversalFiles([item('faux.xlsx', DOCX)], { password: 'MotDePasse!2026' });
  assert.equal(wrongExt.kind, 'docx');
  assert.equal(wrongExt.name, 'faux-protege.docx');
  const wrongExtUnlocked = await unlockUniversalFile({ name: wrongExt.name, bytes: wrongExt.bytes }, { password: 'MotDePasse!2026' });
  assert.equal(ooxmlKindFromBytes(wrongExtUnlocked.bytes), 'docx');
  const encrypted = await encryptOoxml(DOCX, { password: 'MotDePasse!2026' });
  await assert.rejects(
    () => protectUniversalFiles([item('déjà.docx', encrypted.bytes)], { password: 'MotDePasse!2026' }),
    (error) => error.code === 'encrypted' && /déjà protégé/.test(error.message),
  );
  assert.throws(() => validateNewPassword('court'), /au moins 8 caractères/);
  assert.throws(() => validateNewPassword('MotDePasse!2026', 'Autre-MotDePasse!2026'), /ne correspondent pas/);
  assert.throws(() => validateNewPassword('x'.repeat(256)), /255 caractères/);
  await assert.rejects(
    () => protectUniversalFiles([item('a.pdf', new Uint8Array([1, 2, 3]))], { password: 'MotDePasse!2026' }),
    /pas un PDF valide/,
  );
  await assert.rejects(
    () => protectUniversalFiles([item('vide.txt', new Uint8Array(0))], { password: 'MotDePasse!2026' }),
    (error) => error.code === 'empty',
  );
});

test('Office : le déchiffrement refait avec encryptOoxml gère accents et emoji', async () => {
  const password = 'Pässwörd-🔐-2026!';
  const encrypted = await encryptOoxml(DOCX, { password });
  const decrypted = await decryptOoxml(encrypted.bytes, { password });
  assert.equal(decrypted.kind, 'docx');
  assert.deepEqual([...decrypted.bytes], [...DOCX]);
  await assert.rejects(() => decryptOoxml(DOCX, { password }), (error) => error.code === 'not-encrypted');
});

/* ---------------------------------- PDF ----------------------------------- */

test('PDF : protège en AES-256, exige le mot de passe puis restaure le PDF', async () => {
  const raw = await makePdf();
  const tracker = makeTracker();
  const result = await protectUniversalFiles([item('contrat.pdf', raw)], {
    password: 'Contrat-Solide-2026!',
    confirmation: 'Contrat-Solide-2026!',
    onProgress: tracker.onProgress,
  });
  assert.equal(result.name, 'contrat-protege.pdf');
  assert.equal(result.kind, 'pdf');
  assert.match(result.methodLabel, /AES-256/);
  assertProgress(tracker.events);
  await assert.rejects(() => PDFDocument.load(result.bytes), /encrypted/i, 'le PDF ne s’ouvre pas sans mot de passe');
  const opened = await PDFDocument.load(result.bytes, { password: 'Contrat-Solide-2026!' });
  assert.equal(opened.getPageCount(), 2);

  await assert.rejects(
    () => unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Mauvais-Mot-De-Passe' }),
    (error) => error.code === 'password',
  );
  const unlocked = await unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Contrat-Solide-2026!' });
  assert.equal(unlocked.name, 'contrat-deverrouille.pdf');
  assert.equal(unlocked.kind, 'pdf');
  assert.equal(unlocked.pages, 2);
  assert.match(unlocked.details[1], /propriétaire/);
  const plain = await PDFDocument.load(unlocked.bytes);
  assert.equal(plain.getPageCount(), 2);

  const plainUnlock = await unlockUniversalFile({ name: 'libre.pdf', bytes: raw }, { password: 'Peu-importe!2026' }).catch((e) => e);
  assert.equal(plainUnlock.code, 'not-encrypted');
});

test('PDF : respecte les permissions (utilisateur bloqué si modification interdite, propriétaire accepté)', async () => {
  const raw = await makePdf();
  const denied = await protectPdf(raw, { userPassword: 'Utilisateur-2026!', ownerPassword: 'Proprietaire-2026!', allowModifying: false });
  const allowed = await protectPdf(raw, { userPassword: 'Utilisateur-2026!', ownerPassword: 'Proprietaire-2026!', allowModifying: true });

  await assert.rejects(
    () => unlockUniversalFile({ name: 'restreint.pdf', bytes: denied.bytes }, { password: 'Utilisateur-2026!' }),
    (error) => error.code === 'permission' && /mot de passe propriétaire/.test(error.message),
  );
  const owner = await unlockUniversalFile({ name: 'restreint.pdf', bytes: denied.bytes }, { password: 'Proprietaire-2026!' });
  assert.match(owner.details[1], /propriétaire/);
  const plain = await PDFDocument.load(owner.bytes);
  assert.equal(plain.getPageCount(), 2);

  const user = await unlockUniversalFile({ name: 'modifiable.pdf', bytes: allowed.bytes }, { password: 'Utilisateur-2026!' });
  assert.match(user.details[1], /utilisateur/);
  assert.equal(user.pages, 2);
});

test('PDF : respecte aussi les permissions des révisions 2 à 4 (MD5, RC4, AES-128)', async () => {
  const r2info = await inspectPdfEncryption(PDF_R2_DENY);
  assert.equal(r2info.R, 2);
  assert.equal(r2info.permissions.modifying, false);
  const r4info = await inspectPdfEncryption(PDF_R4_DENY);
  assert.equal(r4info.R, 4);
  assert.equal(r4info.permissions.modifying, false);
  assert.equal(r4info.bits, 128);
  for (const [bytes, revision] of [[PDF_R2_DENY, 2], [PDF_R3_DENY, 3], [PDF_R4_DENY, 4]]) {
    await assert.rejects(
      () => unlockUniversalFile({ name: 'ancien.pdf', bytes }, { password: 'User-Lecture-2026!' }),
      (error) => error.code === 'permission' && /mot de passe propriétaire/.test(error.message),
    );
    const owner = await unlockUniversalFile({ name: 'ancien.pdf', bytes }, { password: 'Proprio-Lecture-2026!' });
    assert.match(owner.details[1], /propriétaire/);
    assert.match(owner.details[2], new RegExp(`révision ${revision}`));
    assert.equal(owner.pages, 1);
    const plain = await PDFDocument.load(owner.bytes);
    assert.equal(plain.getPageCount(), 1);
    await assert.rejects(
      () => unlockUniversalFile({ name: 'ancien.pdf', bytes }, { password: 'Mauvais-Mot-De-Passe' }),
      (error) => error.code === 'password',
    );
  }
  const user = await unlockUniversalFile({ name: 'modifiable.pdf', bytes: PDF_R4_ALLOW }, { password: 'User-Lecture-2026!' });
  assert.match(user.details[1], /utilisateur/);
  assert.match(user.details[2], /révision 4/);
  assert.equal(user.pages, 1);
});

/* ---------------------------------- ZIP ----------------------------------- */

test('ZIP : archive existante re-chiffrée en AES-256, multi-fichiers restauré en ZIP sans mot de passe', async () => {
  const source = plainZip({ 'notes.txt': 'bonjour', 'dossier/secret.txt': 'monde' });
  const tracker = makeTracker();
  const result = await protectUniversalFiles([item('docs.zip', source)], {
    password: 'Archive-Solide-2026!',
    confirmation: 'Archive-Solide-2026!',
    onProgress: tracker.onProgress,
  });
  assert.equal(result.name, 'docs-protege.zip');
  assert.equal(result.kind, 'zip');
  assert.match(result.methodLabel, /WinZip AES-256/);
  assertProgress(tracker.events);
  const info = await inspectZip(result.bytes);
  assert.equal(info.encrypted, true);
  assert.deepEqual(info.entries.filter((entry) => !entry.directory).map((entry) => entry.name).sort(), ['dossier/secret.txt', 'notes.txt']);
  assert.equal(new TextDecoder('latin1').decode(result.bytes).includes('monde'), false);

  await assert.rejects(
    () => unlockUniversalFile({ name: 'docs.zip', bytes: result.bytes }, { password: 'Mauvais-Mot-De-Passe' }),
    (error) => error.code === 'password',
  );
  const unlocked = await unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Archive-Solide-2026!' });
  assert.equal(unlocked.name, 'docs-deverrouille.zip');
  assert.equal(unlocked.kind, 'zip');
  assert.deepEqual(unlocked.sourceNames.sort(), ['dossier/secret.txt', 'notes.txt']);
  const inside = unzipSync(unlocked.bytes);
  assert.equal(strFromU8(inside['notes.txt']), 'bonjour');
  assert.equal(strFromU8(inside['dossier/secret.txt']), 'monde');
  await assert.rejects(
    () => protectUniversalFiles([item('déjà.zip', result.bytes)], { password: 'Archive-Solide-2026!' }),
    (error) => error.code === 'encrypted',
  );
});

test('ZIP : une archive chiffrée dont les entrées ressemblent à un DOCX reste déchiffrée comme ZIP', async () => {
  const entries = Object.entries(unzipSync(DOCX)).map(([name, bytes]) => ({ name, bytes }));
  const encrypted = await createEncryptedZipWithProgress(entries, 'Archive-Ooxml-2026!');
  // Les noms des entrées restent visibles : le contenu ressemble à un DOCX, mais l’archive est bien chiffrée.
  assert.equal(ooxmlKindFromBytes(encrypted), 'docx');
  const unlocked = await unlockUniversalFile({ name: 'paquet.zip', bytes: encrypted }, { password: 'Archive-Ooxml-2026!' });
  assert.equal(unlocked.kind, 'zip');
  assert.equal(unlocked.name, 'paquet-deverrouille.zip');
  const inside = unzipSync(unlocked.bytes);
  assert.ok(inside['word/document.xml']);
  await assert.rejects(
    () => unlockUniversalFile({ name: 'paquet.zip', bytes: encrypted }, { password: 'Mauvais-Mot-De-Passe' }),
    (error) => error.code === 'password',
  );

  const single = await createEncryptedZipWithProgress(
    [{ name: 'document.xml', bytes: new TextEncoder().encode('<document/>') }],
    'Archive-Ooxml-2026!',
  );
  const extracted = await unlockUniversalFile({ name: 'docx-simule.zip', bytes: single }, { password: 'Archive-Ooxml-2026!' });
  assert.equal(extracted.kind, 'file');
  assert.equal(extracted.name, 'document.xml');
  assert.equal(strFromU8(extracted.bytes), '<document/>');
});

test('ZIP : un seul fichier protégé est extrait directement au déverrouillage', async () => {
  const source = plainZip({ 'rapport.txt': 'Rapport très confidentiel' });
  const result = await protectUniversalFiles([item('rapport.zip', source)], { password: 'Rapport-Solide-2026!' });
  const unlocked = await unlockUniversalFile({ name: result.name, bytes: result.bytes }, { password: 'Rapport-Solide-2026!' });
  assert.equal(unlocked.name, 'rapport.txt');
  assert.equal(unlocked.kind, 'file');
  assert.equal(strFromU8(unlocked.bytes), 'Rapport très confidentiel');
  assert.match(unlocked.methodLabel, /extraction du fichier unique/);
});

test('ZIP : image et fichiers multiples emballés en ZIP AES-256 puis restaurés', async () => {
  const imageResult = await protectUniversalFiles([item('photo.jpg', PHOTO)], {
    password: 'Photo-Solide-2026!',
    confirmation: 'Photo-Solide-2026!',
  });
  assert.equal(imageResult.name, 'photo-protege.zip');
  assert.equal(imageResult.kind, 'zip');
  assert.match(imageResult.notice, /archive ZIP AES-256/);
  const imageInfo = await inspectZip(imageResult.bytes);
  assert.equal(imageInfo.encrypted, true);
  assert.deepEqual(imageInfo.entries.map((entry) => entry.name), ['photo.jpg']);
  const extracted = await unlockUniversalFile({ name: imageResult.name, bytes: imageResult.bytes }, { password: 'Photo-Solide-2026!' });
  assert.equal(extracted.name, 'photo.jpg');
  assert.deepEqual([...extracted.bytes], [...PHOTO]);

  const note = new TextEncoder().encode('salut');
  const multiResult = await protectUniversalFiles([item('photo.jpg', PHOTO), item('note.txt', note)], {
    password: 'Photo-Solide-2026!',
    confirmation: 'Photo-Solide-2026!',
  });
  assert.equal(multiResult.name, 'fichiers-proteges.zip');
  assert.deepEqual(multiResult.sourceNames, ['photo.jpg', 'note.txt']);
  const multiInfo = await inspectZip(multiResult.bytes);
  assert.deepEqual(multiInfo.entries.map((entry) => entry.name).sort(), ['note.txt', 'photo.jpg']);
  const multiUnlocked = await unlockUniversalFile({ name: multiResult.name, bytes: multiResult.bytes }, { password: 'Photo-Solide-2026!' });
  assert.equal(multiUnlocked.name, 'fichiers-proteges-deverrouille.zip');
  const inside = unzipSync(multiUnlocked.bytes);
  assert.deepEqual([...inside['photo.jpg']], [...PHOTO]);
  assert.equal(strFromU8(inside['note.txt']), 'salut');
});

test('ZIP : progression réelle par fichiers et noms en double renommés proprement', async () => {
  const events = [];
  const bytes = await createEncryptedZipWithProgress(
    [
      { name: 'a.txt', bytes: new TextEncoder().encode('aaa') },
      { name: 'a.txt', bytes: new TextEncoder().encode('bbb') },
      { name: '../secret.txt', bytes: new TextEncoder().encode('ccc') },
    ],
    'Doublons-Solides-2026!',
    (fraction, label) => events.push({ fraction, label }),
  );
  assert.ok(bytes.length > 100);
  assert.ok(events.length >= 2);
  assert.equal(events.at(-1).fraction, 1);
  const info = await inspectZip(bytes);
  assert.deepEqual(info.entries.map((entry) => entry.name).sort(), ['a-2.txt', 'a.txt', 'secret.txt']);
  await assert.rejects(
    () => createEncryptedZipWithProgress([{ name: 'a.txt', bytes: new TextEncoder().encode('aaa') }], ''),
    (error) => error.code === 'password',
    'un mot de passe vide ne doit jamais produire de ZIP non chiffré',
  );
});

/* ------------------------ Déverrouillage : cas limites -------------------- */

test('déverrouillage : messages clairs pour coffre Boussole, document non chiffré et format inconnu', async () => {
  const { encryptFile } = await import('../src/lib/securefile.js');
  const vault = await encryptFile(new TextEncoder().encode('secret'), { name: 'secret.txt', password: 'MotDePasse!2026', iterations: 10000 });
  await assert.rejects(
    () => unlockUniversalFile({ name: 'coffre.boussole', bytes: vault }, { password: 'MotDePasse!2026' }),
    (error) => error.code === 'boussole' && /Unlock My File/.test(error.message),
  );
  await assert.rejects(
    () => unlockUniversalFile({ name: 'lettre.docx', bytes: DOCX }, { password: 'MotDePasse!2026' }),
    (error) => error.code === 'not-encrypted' && /n’est pas chiffré/.test(error.message),
  );
  await assert.rejects(
    () => unlockUniversalFile({ name: 'inconnu.bin', bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }, { password: 'MotDePasse!2026' }),
    (error) => error.code === 'format' && /Format non reconnu/.test(error.message),
  );
  await assert.rejects(
    () => unlockUniversalFile({ name: 'x.pdf', bytes: new Uint8Array([1, 2, 3]) }, { password: 'MotDePasse!2026' }),
    /Format non reconnu/,
  );
  await assert.rejects(() => unlockUniversalFile({ name: 'vide.zip', bytes: new Uint8Array(0) }, { password: 'MotDePasse!2026' }), /vide/);
});

test('lecture : progression réelle en octets sur un flux de fichier', async () => {
  const payload = new TextEncoder().encode('abcdefghij'.repeat(2000));
  const file = new File([payload], 'flux.txt');
  const events = [];
  const read = await readItemBytes(file, (fraction) => events.push(fraction));
  assert.deepEqual([...read], [...payload]);
  assert.ok(events.length >= 2, 'plusieurs mesures de lecture');
  assert.equal(events.at(-1), 1);
  for (let i = 1; i < events.length; i += 1) assert.ok(events[i] >= events[i - 1]);
});

test('lecture : l’outil accepte directement des objets File du navigateur', async () => {
  const photo = new File([PHOTO], 'photo.jpg');
  const protectedFile = await protectUniversalFiles([photo], { password: 'Fichier-Navigateur-2026!' });
  assert.equal(protectedFile.kind, 'zip');
  assert.equal(protectedFile.name, 'photo-protege.zip');
  const unlocked = await unlockUniversalFile(new File([protectedFile.bytes], protectedFile.name), {
    password: 'Fichier-Navigateur-2026!',
  });
  assert.equal(unlocked.name, 'photo.jpg');
  assert.deepEqual([...unlocked.bytes], [...PHOTO]);
});
