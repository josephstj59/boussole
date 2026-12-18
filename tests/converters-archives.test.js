import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import * as XLSX from 'xlsx';

import { convertArchives } from '../src/lib/converters/archives.js';
import { CONVERTER_SPEC_BY_ID } from '../src/lib/converters/registry.js';
import {
  ARCHIVE_LIMITS, readZip, gunzipLimited, gzipBytes, sanitizeArchivePath, writeZip,
} from '../src/lib/converters/archive-utils.js';
import { createTar, parseTar, looksLikeTar } from '../src/lib/converters/archive-tar.js';

const convert = async (id, name, bytes, options = {}) => {
  const spec = CONVERTER_SPEC_BY_ID[id];
  assert.ok(spec, `spécification présente : ${id}`);
  return convertArchives({
    spec,
    file: new File([bytes], name),
    bytes,
    options: { keepMetadata: true, compression: '6', ...options },
  });
};

const unzipTexts = (bytes) => {
  const files = {};
  for (const [name, data] of Object.entries(unzipSync(bytes))) files[name] = strFromU8(data);
  return files;
};

const b64ToBytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

const RAR_WITH_COMMENT = 'UmFyIRoHAM+QcwAADQAAAAAAAABE/XoAgCMAgAAAAHoAAAACz49u6RBWg0odMwMAAQAAAENNVAmRgUj+DP8lkhMHmASQ/weSuB6qBLpR5hAVgRbmhpQWpwFwlqcBRG9wBoQb3AUVFEaPLh/UcHHZN9gfx3H2G+QkNBsch2H4MKM+zftKitd/U8v3gxvoX2/UcRvxeGKIAjgjoh5Na88O461qTz+RPsmM0mwzF0ymRT9FY9y5doe1zHl0IJAuAAAAAAAAAAAAAgAAAAA1VYNKHTAJACAAAAAxRmlsZS50eHQAsCZjiozxdCCSNAAAAAAAAAAAAAIAAAAAOlWDSh0wDwAgAAAAMj8/LnR4dABOGzIth2UCALAgORXEPXsAQAcA';
const RAR_HEADER_ENCRYPTED = 'UmFyIRoHAM6Zc4AADQAAAAAAAAAAAAAAAAAAAJPPq+tC7kb+20uYk0gq0MEW0RnMY87mJjVfk2pZ2l1hswZtLi3a3Tttx7+sAOo3yWhEDDlEV4/ZPa5HRtzk4ixxzAUX3NLdvGFtZzwNvrKER1U11CO58cEJYwMAb00mSQAAAAAAAAAAZe5YSqjdugsoKY2ljG5uBLezMVJhXr3/OEQAsi/rqqu2TzNN2+YlsYs7VgvvGm43ULoFeXNCHpwVtn+Ce+97gvXUeBs7k5xe4jIY084mD1tZyoG78cgcVKKhGnVpbN0DAAAAAAAAAACmAnZVHOHZezeKX5/8e6oS0CvlpebpmGzHcMoWvlyhcaDIZ38lgTkb5o2AbvKIpRYV1gIDXx+H2bbpACoTobXN7ge5vwHtUrbs64LyxHHoyjr/KtejMtZ69osAIX1DDpUAAAAAAAAAACQnI+yOgBdTJlP42jhLQRE=';

test('chemins d’archive : chemins absolus, « .. » et lecteurs neutralisés', () => {
  assert.equal(sanitizeArchivePath('../../evil.txt'), 'evil.txt');
  assert.equal(sanitizeArchivePath('..\\..\\evil.txt'), 'evil.txt');
  assert.equal(sanitizeArchivePath('/etc/passwd'), 'etc/passwd');
  assert.equal(sanitizeArchivePath('C:\\Windows\\win.ini'), 'Windows/win.ini');
  assert.equal(sanitizeArchivePath('dossier/../ok.txt'), 'ok.txt');
  assert.equal(sanitizeArchivePath('a//b/./c.txt'), 'a/b/c.txt');
  assert.equal(sanitizeArchivePath('..'), 'fichier');
  assert.equal(sanitizeArchivePath('nom\u0000avec\u0007contrôle.txt'), 'nomaveccontrôle.txt');
});

test('TAR : aller-retour, nom long GNU, liens ignorés et limites', () => {
  const longName = `dossier-très-long/${'a'.repeat(130)}.txt`;
  const date = new Date('2024-05-06T07:08:09Z');
  const tar = createTar([
    { name: longName, bytes: strToU8('contenu long'), mtime: date, mode: 0o644 },
    { name: 'vide.txt', bytes: new Uint8Array(0), mtime: date },
    { name: 'dossier/note.txt', bytes: strToU8('bonjour'), mtime: date },
  ]);
  assert.equal(looksLikeTar(tar), true);
  const parsed = parseTar(tar);
  assert.deepEqual(parsed.entries.map((entry) => entry.name), [longName, 'vide.txt', 'dossier/note.txt']);
  assert.equal(strFromU8(parsed.entries[0].bytes), 'contenu long');
  assert.equal(parsed.entries[0].bytes.length, 12);
  assert.equal(parsed.entries[0].mtime.toISOString(), date.toISOString());
  assert.equal(parsed.entries[1].bytes.length, 0);
  assert.deepEqual(parsed.warnings, []);

  // Construit un TAR minimal avec un lien symbolique (type '2') puis un fichier.
  const header = (name, size, type) => {
    const block = new Uint8Array(512);
    const enc = new TextEncoder();
    block.set(enc.encode(name).subarray(0, 100), 0);
    for (const [offset, value] of [[100, 0o644], [108, 0], [116, 0], [124, size], [136, 0]]) {
      block.set(enc.encode(value.toString(8).padStart(7, '0') + '\0'), offset);
    }
    for (let i = 148; i < 156; i += 1) block[i] = 0x20;
    block[156] = type.charCodeAt(0);
    block.set(enc.encode('ustar\0' + '00'), 257);
    let sum = 0;
    for (const byte of block) sum += byte;
    block.set(enc.encode(sum.toString(8).padStart(6, '0') + '\0 '), 148);
    return block;
  };
  const content = strToU8('ok');
  const linkData = strToU8('/etc/passwd');
  const withLink = new Uint8Array(512 * 2 + 512 + 512 + 512 + 1024);
  let at = 0;
  withLink.set(header('lien', linkData.length, '2'), at); at += 512;
  withLink.set(linkData, at); at += 512;
  withLink.set(header('ok.txt', content.length, '0'), at); at += 512;
  withLink.set(content, at); at += 512;
  const linkParsed = parseTar(withLink);
  assert.deepEqual(linkParsed.entries.map((entry) => entry.name), ['ok.txt']);
  assert.match(linkParsed.warnings.join(' '), /lien symbolique/i);

  assert.throws(() => parseTar(tar, { maxEntries: 2 }), /plus de 2 fichiers/);
  assert.throws(() => parseTar(tar, { maxTotalBytes: 5 }), /limite de/i);
  assert.throws(() => parseTar(strToU8('pas un tar du tout')), /TAR/);
});

test('ZIP : chemins neutralisés, liens ignorés, bombes et limites bloquées', async () => {
  const crafted = zipSync({
    '../../evil.txt': strToU8('evil'),
    '/abs/root.txt': strToU8('root'),
    'dir/../ok.txt': strToU8('ok'),
    'lien': [strToU8('../../etc/passwd'), { os: 3, attrs: ((0o120777 << 16) >>> 0) }],
  });
  const read = await readZip(crafted);
  assert.deepEqual(read.entries.map((entry) => entry.name), ['evil.txt', 'abs/root.txt', 'ok.txt']);
  assert.equal(read.entries.some((entry) => entry.name.includes('..') || entry.name.startsWith('/')), false);
  assert.match(read.warnings.join(' '), /lien symbolique/i);
  assert.match(read.warnings.join(' '), /dangereux/i);

  const bomb = zipSync({ 'zero.bin': new Uint8Array(1024 * 1024) });
  await assert.rejects(
    readZip(bomb, { limits: { ...ARCHIVE_LIMITS, maxTotalBytes: 2048 } }),
    /décompression|dépasse la limite/i,
  );
  await assert.rejects(
    readZip(zipSync({ a: strToU8('1'), b: strToU8('2'), c: strToU8('3') }), { limits: { ...ARCHIVE_LIMITS, maxEntries: 2 } }),
    /plus de 2 fichiers/,
  );
  const gz = await gzipBytes(new Uint8Array(5000));
  assert.throws(() => gunzipLimited(gz, { ...ARCHIVE_LIMITS, maxTotalBytes: 1024 }), /dépasse la limite/i);
  assert.throws(() => gunzipLimited(strToU8('pas gzip'), ARCHIVE_LIMITS), /GZIP illisible/i);

  const output = await writeZip([{ name: 'a.txt', bytes: strToU8('A') }, { name: 'a.txt', bytes: strToU8('B') }]);
  assert.deepEqual(Object.keys(unzipSync(output)).sort(), ['a (2).txt', 'a.txt']);
});

test('conversions ZIP ↔ TAR et GZ/TAR.GZ', async () => {
  const zipInput = zipSync({
    'dir/a.txt': strToU8('bonjour'),
    'b.txt': strToU8('monde'),
  });
  const tarRes = await convert('zip-vers-tar', 'test.zip', zipInput);
  assert.equal(tarRes.outputs[0].name, 'test.tar');
  assert.equal(looksLikeTar(tarRes.outputs[0].bytes), true);
  const zipBack = await convert('tar-vers-zip', 'test.tar', tarRes.outputs[0].bytes);
  assert.deepEqual(unzipTexts(zipBack.outputs[0].bytes), { 'dir/a.txt': 'bonjour', 'b.txt': 'monde' });

  const extractTar = await convert('extract-tar', 'test.tar', tarRes.outputs[0].bytes);
  assert.deepEqual(extractTar.outputs.map((item) => item.name), ['dir/a.txt', 'b.txt']);

  // ZIP → GZ avec un seul fichier, puis retour GZ → ZIP.
  const singleZip = zipSync({ 'note.txt': strToU8('contenu simple') });
  const gzSingle = await convert('zip-vers-gz', 'un.zip', singleZip);
  assert.equal(gzSingle.outputs[0].name, 'note.txt.gz');
  assert.deepEqual(gzSingle.warnings, []);
  const unzippedSingle = await convert('gz-vers-zip', 'note.txt.gz', gzSingle.outputs[0].bytes);
  assert.deepEqual(unzipTexts(unzippedSingle.outputs[0].bytes), { 'note.txt': 'contenu simple' });
  const extractedGz = await convert('extract-gz', 'note.txt.gz', gzSingle.outputs[0].bytes);
  assert.equal(extractedGz.outputs[0].name, 'note.txt');
  assert.equal(strFromU8(extractedGz.outputs[0].bytes), 'contenu simple');

  // ZIP multi-fichiers → TAR.GZ, puis TAR.GZ → ZIP et extraction.
  const gzMulti = await convert('zip-vers-gz', 'deux.zip', zipInput);
  assert.equal(gzMulti.outputs[0].name, 'deux.tar.gz');
  assert.match(gzMulti.warnings.join(' '), /TAR\.GZ/);
  const zipFromTgz = await convert('targz-vers-zip', 'deux.tar.gz', gzMulti.outputs[0].bytes);
  assert.deepEqual(unzipTexts(zipFromTgz.outputs[0].bytes), { 'dir/a.txt': 'bonjour', 'b.txt': 'monde' });
  const extractTgz = await convert('extract-gz', 'deux.tar.gz', gzMulti.outputs[0].bytes);
  assert.deepEqual(extractTgz.outputs.map((item) => item.name), ['dir/a.txt', 'b.txt']);
  await assert.rejects(convert('targz-vers-zip', 'faux.tar.gz', gzSingle.outputs[0].bytes), /TAR/);
});

test('7Z : ZIP → 7Z → ZIP et extraction, arborescence conservée', { timeout: 60000 }, async () => {
  const zipInput = zipSync({
    'dir/a.txt': strToU8('bonjour'),
    'b.txt': strToU8('monde'),
  });
  const seven = await convert('zip-vers-7z', 'test.zip', zipInput, { compression: '6' });
  const archive = seven.outputs[0];
  assert.equal(archive.name, 'test.7z');
  assert.deepEqual([...archive.bytes.slice(0, 6)], [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);

  const extracted = await convert('extract-7z', 'test.7z', archive.bytes);
  assert.deepEqual(extracted.outputs.map((item) => item.name).sort(), ['b.txt', 'dir/a.txt']);
  assert.equal(strFromU8(extracted.outputs.find((item) => item.name === 'dir/a.txt').bytes), 'bonjour');

  const zipped = await convert('7z-vers-zip', 'test.7z', archive.bytes);
  assert.deepEqual(unzipTexts(zipped.outputs[0].bytes), { 'dir/a.txt': 'bonjour', 'b.txt': 'monde' });

  await assert.rejects(convert('7z-vers-zip', 'casse.7z', archive.bytes.slice(0, 40)), /7Z/);
});

test('RAR : extraction, conversion en ZIP et refus des archives chiffrées', { timeout: 60000 }, async () => {
  const rar = b64ToBytes(RAR_WITH_COMMENT);
  const extracted = await convert('extract-rar', 'comment.rar', rar);
  assert.deepEqual(extracted.outputs.map((item) => item.name), ['1File.txt', '2中文.txt']);
  assert.ok(extracted.outputs.every((item) => item.bytes.length === 0));

  const zipped = await convert('rar-vers-zip', 'comment.rar', rar);
  assert.equal(zipped.outputs[0].name, 'comment.zip');
  assert.deepEqual(Object.keys(unzipTexts(zipped.outputs[0].bytes)), ['1File.txt', '2中文.txt']);

  const encrypted = b64ToBytes(RAR_HEADER_ENCRYPTED);
  await assert.rejects(convert('extract-rar', 'secret.rar', encrypted), /chiffrée par mot de passe/);
  await assert.rejects(convert('rar-vers-zip', 'secret.rar', encrypted), /chiffrée par mot de passe/);
});

test('Excel : XLSX → XLS → XLSX, données conservées et limite Excel 97 contrôlée', async () => {
  const worksheet = XLSX.utils.aoa_to_sheet([['Nom', 'Valeur'], ['Alpha', 12], ['Bêta', 3.5]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Données');
  const xlsxBytes = new Uint8Array(XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }));

  const xlsResult = await convert('xlsx-vers-xls', 'classeur.xlsx', xlsxBytes, { keepMetadata: false });
  assert.equal(xlsResult.outputs[0].name, 'classeur.xls');
  assert.deepEqual([...xlsResult.outputs[0].bytes.slice(0, 4)], [0xd0, 0xcf, 0x11, 0xe0]);
  assert.match(xlsResult.warnings.join(' '), /Excel 97-2003/);

  const back = await convert('xls-vers-xlsx', 'classeur.xls', xlsResult.outputs[0].bytes, { keepMetadata: true });
  assert.equal(back.outputs[0].name, 'classeur.xlsx');
  assert.deepEqual([...back.outputs[0].bytes.slice(0, 2)], [0x50, 0x4b]);
  const reread = XLSX.read(back.outputs[0].bytes, { type: 'array' });
  assert.deepEqual(reread.SheetNames, ['Données']);
  assert.deepEqual(XLSX.utils.sheet_to_json(reread.Sheets['Données'], { header: 1 }), [['Nom', 'Valeur'], ['Alpha', 12], ['Bêta', 3.5]]);

  const tooBig = XLSX.utils.book_new();
  const bigSheet = XLSX.utils.aoa_to_sheet([['x']]);
  bigSheet['!ref'] = 'A1:A65537';
  XLSX.utils.book_append_sheet(tooBig, bigSheet, 'Trop grande');
  const bigBytes = new Uint8Array(XLSX.write(tooBig, { bookType: 'xlsx', type: 'array' }));
  await assert.rejects(convert('xlsx-vers-xls', 'grand.xlsx', bigBytes), /65 536 lignes/);
});
