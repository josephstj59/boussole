import test from 'node:test';
import assert from 'node:assert/strict';

import {
  convertImages, parseSvgSize, fitSize, buildIco, readIcoEntries, gifFrameCount,
  extractRawExif, normalizeExifOrientation, injectExifJpeg, injectExifPng,
} from '../src/lib/converters/images.js';
import { crc32, encodeText } from '../src/lib/converters/core.js';

const concat = (...parts) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};

function makeTiff(orientation = 6) {
  const tiff = new Uint8Array(46);
  const dv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49, 0x2a, 0x00], 0);
  dv.setUint32(4, 8, true);
  dv.setUint16(8, 2, true);
  // Entrée 1 : Orientation (0x0112), SHORT, 1 valeur = 6
  dv.setUint16(10, 0x0112, true);
  dv.setUint16(12, 3, true);
  dv.setUint32(14, 1, true);
  dv.setUint16(18, orientation, true);
  // Entrée 2 : Make (0x010F), ASCII, 5 octets, offset 38
  dv.setUint16(22, 0x010f, true);
  dv.setUint16(24, 2, true);
  dv.setUint32(26, 5, true);
  dv.setUint32(30, 38, true);
  dv.setUint32(34, 0, true); // IFD suivante
  tiff.set([0x54, 0x65, 0x73, 0x74, 0x00], 38); // "Test\0"
  return tiff;
}

function makeJpegWithExif(tiff) {
  const segment = new Uint8Array(10 + tiff.length);
  segment[0] = 0xff; segment[1] = 0xe1;
  const len = 8 + tiff.length;
  segment[2] = (len >> 8) & 0xff; segment[3] = len & 0xff;
  segment.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4);
  segment.set(tiff, 10);
  return concat(new Uint8Array([0xff, 0xd8]), segment, new Uint8Array([0xff, 0xd9]));
}

function makeMinimalPng() {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, 10); dv.setUint32(4, 10);
  ihdrData.set([8, 2, 0, 0, 0], 8);
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(data, 8);
    const body = out.subarray(4, 8 + data.length);
    view.setUint32(8 + data.length, crc32(body));
    return out;
  };
  return concat(sig, chunk('IHDR', ihdrData), chunk('IEND', new Uint8Array(0)));
}

test('parseSvgSize : dimensions explicites, viewBox et repli 1024', () => {
  assert.deepEqual(parseSvgSize('<svg width="120" height="80"></svg>'), { width: 120, height: 80 });
  assert.deepEqual(parseSvgSize('<svg width="2in" height="1in"></svg>'), { width: 192, height: 96 });
  assert.deepEqual(parseSvgSize('<svg viewBox="0 0 200 100"></svg>'), { width: 200, height: 100 });
  assert.deepEqual(parseSvgSize('<svg viewBox="0 0 24 12"></svg>'), { width: 24, height: 12 });
  assert.deepEqual(parseSvgSize('<svg width="300" viewBox="0 0 100 50"></svg>'), { width: 300, height: 150 });
  assert.deepEqual(parseSvgSize('<svg></svg>'), { width: 1024, height: 1024 });
});

test('fitSize : proportions, plafonds et agrandissement optionnel', () => {
  assert.deepEqual(fitSize(4000, 3000, {}), { width: 4000, height: 3000 });
  assert.deepEqual(fitSize(4000, 3000, { maxWidth: 1920 }), { width: 1920, height: 1440 });
  assert.deepEqual(fitSize(4000, 3000, { maxWidth: 2000, maxHeight: 1000 }), { width: 1333, height: 1000 });
  // Sans agrandissement, une petite image reste à sa taille.
  assert.deepEqual(fitSize(400, 300, { maxWidth: 1200, maxHeight: 900 }), { width: 400, height: 300 });
  assert.deepEqual(fitSize(400, 300, { maxWidth: 800, upscale: true }), { width: 800, height: 600 });
  assert.deepEqual(fitSize(400, 300, { maxWidth: 800, maxHeight: 300, upscale: true }), { width: 400, height: 300 });
  assert.throws(() => fitSize(100, 100, { maxWidth: 13000, maxHeight: 13000, upscale: true }), /dépassent la limite/);
});

test('buildIco / readIcoEntries : en-tête ICO et image PNG embarquée', () => {
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
  const ico = buildIco(fakePng, 32);
  assert.equal(ico.length, 22 + fakePng.length);
  assert.equal(ico[0] | (ico[1] << 8), 0);
  assert.equal(ico[2] | (ico[3] << 8), 1);
  assert.equal(ico[4] | (ico[5] << 8), 1);
  assert.equal(ico[6], 32);
  assert.equal(ico[7], 32);
  const entries = readIcoEntries(ico);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].width, 32);
  assert.equal(entries[0].offset, 22);
  assert.equal(entries[0].size, fakePng.length);
  assert.deepEqual([...ico.subarray(22)], [...fakePng]);
  // 256 px est encodé par 0 dans l’en-tête ICO.
  assert.equal(buildIco(fakePng, 256)[6], 0);
  // Un ICO tronqué est refusé.
  assert.throws(() => readIcoEntries(ico.subarray(0, 20)), /illisible/);
  const truncatedPayload = ico.slice();
  truncatedPayload[14] = 200;
  assert.throws(() => readIcoEntries(truncatedPayload), /hors du fichier/);
});

test('gifFrameCount : détecte les images d’un GIF animé', () => {
  const header = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 10, 0, 0, 0, 0]);
  const frame = new Uint8Array([0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 2, 0x44, 0x01, 0]);
  const gif = concat(header, frame, frame, new Uint8Array([0x3b]));
  assert.equal(gifFrameCount(gif), 2);
  assert.equal(gifFrameCount(concat(header, frame, new Uint8Array([0x3b]))), 1);
  assert.equal(gifFrameCount(new Uint8Array([1, 2, 3])), 0);
});

test('EXIF : extraction JPEG, normalisation de l’orientation, injection JPEG et PNG', () => {
  const tiff = makeTiff(6);
  const jpeg = makeJpegWithExif(tiff);
  const extracted = extractRawExif(jpeg, 'image:jpg');
  assert.deepEqual([...extracted], [...tiff]);

  const normalized = normalizeExifOrientation(tiff);
  assert.deepEqual([...normalized.subarray(38)], [...tiff.subarray(38)], 'les autres données ne bougent pas');
  // Orientation (SHORT à l’offset 18) remise à 1.
  assert.equal(normalized[18], 1);
  assert.equal(normalized[19], 0);
  assert.equal(normalizeExifOrientation(makeTiff(1))[18], 1);

  const cleanJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 1, 2, 3, 4, 0xff, 0xd9]);
  const injected = injectExifJpeg(cleanJpeg, normalized);
  assert.ok(injected.length > cleanJpeg.length);
  const roundTrip = extractRawExif(injected, 'image:jpg');
  assert.deepEqual([...roundTrip], [...normalized]);

  const png = makeMinimalPng();
  const injectedPng = injectExifPng(png, normalized);
  assert.deepEqual([...injectedPng.subarray(0, 8)], [...png.subarray(0, 8)]);
  // eXIf est inséré avant IEND.
  const text = Buffer.from(injectedPng).toString('latin1');
  assert.ok(text.includes('eXIf'));
  assert.ok(injectedPng.length > png.length);
  assert.deepEqual([...injectedPng.subarray(injectedPng.length - 12)], [...png.subarray(png.length - 12)]);
  // Le CRC du chunk eXIf est valide.
  const eXIfPos = text.indexOf('eXIf');
  const view = new DataView(injectedPng.buffer);
  const chunkLen = view.getUint32(eXIfPos - 4);
  const body = injectedPng.subarray(eXIfPos, eXIfPos + 4 + chunkLen);
  const crc = view.getUint32(eXIfPos + 4 + chunkLen);
  assert.equal(crc, crc32(body));
  assert.equal(chunkLen, normalized.length);
  // Extraction depuis PNG.
  assert.deepEqual([...extractRawExif(injectedPng, 'image:png')], [...normalized]);
});

test('Image vers Base64 : data URL SVG exacte et Base64 brut', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>';
  const bytes = encodeText(svg);
  const spec = { op: 'to-base64', from: ['image'], to: 'txt' };
  const file = { name: 'carre.svg' };
  const dataUrl = await convertImages({ spec, file, bytes, options: { keepMetadata: true, base64Output: 'dataurl' } });
  assert.equal(dataUrl.outputs[0].name, 'carre.txt');
  const text = new TextDecoder().decode(dataUrl.outputs[0].bytes);
  assert.ok(text.startsWith('data:image/svg+xml;base64,'));
  assert.equal(Buffer.from(text.split(',')[1], 'base64').toString('utf8'), svg);
  const raw = await convertImages({ spec, file, bytes, options: { base64Output: 'raw' } });
  const rawText = new TextDecoder().decode(raw.outputs[0].bytes);
  assert.ok(!rawText.startsWith('data:'));
  assert.equal(Buffer.from(rawText, 'base64').toString('utf8'), svg);
});

test('Base64 vers Image : refuse un contenu qui n’est pas une image', async () => {
  const spec = { op: 'from-base64', from: ['base64'], to: 'png' };
  await assert.rejects(
    convertImages({ spec, file: { name: 'texte.txt' }, bytes: encodeText('aGVsbG8='), options: {} }),
    /n’est pas une image reconnue/,
  );
  await assert.rejects(
    convertImages({ spec, file: { name: 'vide.txt' }, bytes: encodeText(''), options: {} }),
    /Base64/,
  );
});
