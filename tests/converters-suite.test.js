import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const loader = `export async function load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default {}', shortCircuit: true };
  return nextLoad(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`);

const { TOOLS, CATEGORY_COUNTS, getToolById } = await import('../src/tools/index.js');
const {
  CONVERTER_CATEGORY, CONVERTER_SLUG, CONVERTER_SUBCATEGORIES, CONVERTER_SPECS,
  EXISTING_CONVERTER_SUBCATEGORY,
} = await import('../src/lib/converters/registry.js');
const { getCategoryBySlug } = await import('../src/tools/categories.js');
const { AI_TOOL_IDS } = await import('../src/tools/ia-index.js');
const {
  CONVERTER_FAMILIES, CONVERTER_PAIRS, CONVERTER_DEFAULT_PAIRS,
  getConverterFamily, getConverterSources, getConverterTargets, findConverterPair, getConverterPairs, getFamilyPairCount,
} = await import('../src/lib/converters/catalog.js');
const { speechLiveTool, SPEECH_LANGUAGES } = await import('../src/tools/speech-live.js');
const { prepareInput, detectRealFamily } = await import('../src/lib/converters/core.js');
const { CONVERTER_SPEC_BY_ID } = await import('../src/lib/converters/registry.js');

const EXPECTED_SUBCOUNTS = { pdf: 13, documents: 13, images: 25, audio: 17, video: 19, archives: 13, data: 29 };

test('catégorie « Convertisseurs de fichiers » : 129 outils, 4 familles, aucun doublon', () => {
  assert.equal(CONVERTER_CATEGORY, 'Convertisseurs de fichiers');
  assert.equal(getCategoryBySlug(CONVERTER_SLUG)?.id, CONVERTER_CATEGORY);
  assert.equal(CONVERTER_SUBCATEGORIES.length, 7);
  const tools = TOOLS.filter((tool) => tool.category === CONVERTER_CATEGORY);
  assert.equal(tools.length, 129);
  assert.equal(CATEGORY_COUNTS[CONVERTER_CATEGORY], 129);
  assert.equal(CONVERTER_SPECS.length, 102);
  assert.equal(Object.keys(EXISTING_CONVERTER_SUBCATEGORY).length, 27);
  const counts = {};
  for (const tool of tools) {
    assert.ok(tool.subcategory, `sous-catégorie présente : ${tool.id}`);
    assert.ok(CONVERTER_SUBCATEGORIES.some((sub) => sub.id === tool.subcategory), `sous-catégorie valide : ${tool.id}`);
    counts[tool.subcategory] = (counts[tool.subcategory] || 0) + 1;
    assert.equal(AI_TOOL_IDS.has(tool.id), false, `${tool.id} n’utilise pas l’IA`);
    assert.ok(tool.title && tool.description && tool.keywords?.length >= 3, `métadonnées : ${tool.id}`);
    assert.equal(typeof tool.init, 'function');
  }
  assert.deepEqual(counts, EXPECTED_SUBCOUNTS);
  const ids = TOOLS.map((tool) => tool.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('outils existants réutilisés : conservés, déplacés et enrichis de mots-clés sans doublon', () => {
  for (const [id, sub] of Object.entries(EXISTING_CONVERTER_SUBCATEGORY)) {
    const tool = getToolById(id);
    assert.ok(tool, `outil existant conservé : ${id}`);
    assert.equal(tool.category, CONVERTER_CATEGORY);
    assert.equal(tool.subcategory, sub);
    assert.ok(tool.keywords.length >= 3);
  }
  const pdfImages = getToolById('pdf-en-images');
  assert.ok(pdfImages.keywords.some((keyword) => keyword.includes('pdf to jpg')));
  const wordPdf = getToolById('word-vers-pdf');
  assert.ok(wordPdf.keywords.some((keyword) => keyword.includes('word to pdf')));
  // Les nouveaux convertisseurs couvrent les formats demandés.
  const titles = new Set(TOOLS.filter((tool) => tool.category === CONVERTER_CATEGORY).map((tool) => tool.title.toLowerCase()));
  for (const expected of [
    'PDF vers Word (DOCX)', 'PDF vers PowerPoint (PPTX)', 'PDF vers EPUB', 'PDF vers Markdown', 'CSV vers PDF',
    'HEIC vers JPG', 'AVIF vers PNG', 'Image vers Base64', 'PNG vers ICO', 'TIFF vers PDF',
    'MP3 vers WAV', 'Audio vers FLAC', 'MP4 vers GIF', 'WebM vers MP4', 'MKV vers MP4',
    'RAR vers ZIP', 'ZIP vers 7Z', '7Z vers ZIP', 'TAR.GZ vers ZIP', 'Extraire une archive RAR',
    'XLSX vers XLS', 'HTML vers Markdown', 'CSS vers SCSS', 'XML Minifier',
  ]) {
    assert.ok(titles.has(expected.toLowerCase()), `convertisseur présent : ${expected}`);
  }
  assert.match(getToolById('yaml-json').title, /YAML et JSON/);
  assert.ok(getToolById('yaml-json').keywords.some((keyword) => keyword.includes('json to yaml')));
});

test('interface commune : dépôt, formats, aperçu, options, progression, téléchargement, recommandation', async () => {
  const { converterTools } = await import('../src/tools/converters.js');
  assert.equal(converterTools.length, 102);
  for (const tool of converterTools) {
    const html = tool.render();
    assert.ok(html.includes('data-drop'), `zone de dépôt : ${tool.id}`);
    assert.ok(html.includes('data-file-input') && html.includes('accept='), `sélecteur de fichiers : ${tool.id}`);
    assert.ok(html.includes('Formats acceptés'), `formats acceptés : ${tool.id}`);
    assert.ok(html.includes('data-preview'), `aperçu : ${tool.id}`);
    assert.ok(html.includes('data-opt="keepMetadata"'), `métadonnées : ${tool.id}`);
    assert.ok(html.includes('data-convert'), `bouton convertir : ${tool.id}`);
    assert.ok(html.includes('data-reset'), `bouton recommencer : ${tool.id}`);
    assert.ok(html.includes('data-progress'), `progression : ${tool.id}`);
    assert.ok(html.includes('À savoir'), `limites signalées : ${tool.id}`);
    assert.ok(html.includes('100 % local'), `traitement local affiché : ${tool.id}`);
    assert.ok(!/undefined|NaN/.test(html), `rendu propre : ${tool.id}`);
  }
});

test('Base64 vers Image : un fichier texte Base64 valide passe la validation réelle', async () => {
  const png1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xy0nAAAAAElFTkSuQmCC';
  const file = new File([`data:image/png;base64,${png1x1}`], 'image-base64.txt', { type: 'text/plain' });
  const prepared = await prepareInput(CONVERTER_SPEC_BY_ID['base64-vers-image'], file);
  assert.equal(prepared.family.family, 'base64');
  assert.ok(prepared.text.startsWith('data:image/png;base64,'));
  const bad = new File(['Ceci n’est pas du Base64 !!!'], 'mauvais.txt', { type: 'text/plain' });
  await assert.rejects(prepareInput(CONVERTER_SPEC_BY_ID['base64-vers-image'], bad), /Base64 valide/);
});

test('sécurité des entrées : un PDF déposé dans un outil image est refusé avec un message clair', async () => {
  const file = new File(['%PDF-1.4\n% faux pdf'], 'faux.pdf', { type: 'application/pdf' });
  await assert.rejects(
    prepareInput(CONVERTER_SPEC_BY_ID['png-vers-jpg'], file),
    /ne correspond pas à cet outil.*Format réel détecté.*format attendu/i,
  );
});

test('détection de format : une entrée Office géante dans un ZIP n’est pas décompressée (anti-bombe)', async () => {
  const { zipSync } = await import('fflate');
  const big = new Uint8Array(3 * 1024 * 1024);
  const zip = zipSync({ 'word/document.xml': big, 'lire-moi.txt': new TextEncoder().encode('ok') }, { level: 9 });
  const detected = await detectRealFamily(zip, 'piege.zip');
  assert.equal(detected.family, 'zip', 'un faux DOCX surdimensionné reste une simple archive ZIP');
  const real = await import('fflate');
  const validDocx = zipSync({ '[Content_Types].xml': real.strToU8('<Types/>'), 'word/document.xml': real.strToU8('<w:document/>') });
  assert.equal((await detectRealFamily(validDocx, 'vrai.docx')).family, 'docx');
});

test('catalogue par famille : 4 familles, paires uniques et convertisseurs historiques couverts', () => {
  assert.deepEqual(CONVERTER_FAMILIES.map((family) => family.id), ['audio', 'video', 'document', 'code']);
  assert.deepEqual(CONVERTER_FAMILIES.map((family) => family.label), ['Audio', 'Vidéo', 'Document', 'Code']);
  assert.ok(CONVERTER_PAIRS.length >= 250, `paires proposées : ${CONVERTER_PAIRS.length}`);
  const keys = new Set();
  const usedLegacy = new Set();
  for (const family of CONVERTER_FAMILIES) {
    assert.ok(getConverterFamily(family.id));
    assert.ok(getConverterSources(family.id).length >= 4, `formats de départ : ${family.id}`);
    assert.ok(getFamilyPairCount(family.id) >= 20, `paires : ${family.id}`);
    for (const pair of getConverterPairs(family.id)) {
      const key = `${pair.family}|${pair.from}|${pair.to}`;
      assert.equal(keys.has(key), false, `paire unique : ${key}`);
      keys.add(key);
      assert.equal(findConverterPair(pair.family, pair.from, pair.to), pair);
      assert.ok(pair.fromLabel && pair.toLabel && pair.fromGroup && pair.toGroup, `libellés : ${key}`);
      if (pair.spec) {
        const modeTarget = pair.to === 'extract' || pair.to.endsWith('-format') || pair.to.endsWith('-minify');
        assert.ok(pair.spec.engine && (modeTarget || pair.spec.to === pair.to), `spec cohérente : ${key}`);
        assert.ok(Array.isArray(pair.spec.from) && pair.spec.from.length);
        assert.ok(typeof pair.spec.description === 'string' && pair.spec.limitations);
      } else {
        assert.ok(pair.toolId, `outil ou spec pour ${key}`);
        const tool = getToolById(pair.toolId);
        assert.ok(tool, `outil historique présent : ${pair.toolId}`);
        assert.equal(tool.category, CONVERTER_CATEGORY, `outil historique rangé dans Convertisseurs : ${pair.toolId}`);
        assert.equal(AI_TOOL_IDS.has(pair.toolId), false, `pas d’outil IA dans les paires : ${pair.toolId}`);
        usedLegacy.add(pair.toolId);
      }
    }
  }
  for (const id of Object.keys(EXISTING_CONVERTER_SUBCATEGORY)) {
    assert.ok(usedLegacy.has(id), `convertisseur historique accessible par les menus : ${id}`);
  }
  // Paires clés attendues par les deux menus déroulants.
  for (const [family, from, to] of [
    ['audio', 'mp3', 'wav'], ['audio', 'flac', 'mp3'], ['audio', 'wav', 'opus'],
    ['video', 'mp4', 'mp3'], ['video', 'webm', 'mp4'], ['video', 'mkv', 'gif'], ['video', 'mov', 'wav'],
    ['document', 'pdf', 'docx'], ['document', 'pdf', 'jpg'], ['document', 'pdf', 'png'], ['document', 'pdf', 'epub'],
    ['document', 'docx', 'pdf'], ['document', 'docx', 'txt'], ['document', 'pptx', 'pdf'], ['document', 'xlsx', 'csv'],
    ['document', 'xlsx', 'pdf'], ['document', 'md', 'html'], ['document', 'rtf', 'pdf'], ['document', 'epub', 'pdf'],
    ['document', 'jpg', 'pdf'], ['document', 'heic', 'jpg'], ['document', 'avif', 'png'], ['document', 'webp', 'avif'],
    ['document', 'base64', 'png'], ['document', 'jpg', 'base64'], ['document', 'rar', 'zip'], ['document', 'zip', '7z'],
    ['document', 'rar', 'extract'], ['code', 'json', 'csv'], ['code', 'csv', 'json'], ['code', 'json', 'yaml'],
    ['code', 'yaml', 'json'], ['code', 'json', 'xml'], ['code', 'xml', 'json'], ['code', 'json', 'json-minify'],
    ['code', 'html', 'md'], ['code', 'md', 'html'], ['code', 'txt', 'base64'], ['code', 'base64', 'txt'],
    ['code', 'css', 'scss'], ['code', 'css', 'css-format'], ['code', 'js', 'js-minify'], ['code', 'xml', 'xml-format'],
    ['code', 'zip', 'html-single'], ['code', 'html-single', 'zip'], ['code', 'html', 'offline'], ['code', 'zip', 'offline'],
  ]) {
    assert.ok(findConverterPair(family, from, to), `paire disponible : ${family} ${from} → ${to}`);
  }
  assert.equal(findConverterPair('document', 'zip', 'rar'), null, 'ZIP vers RAR reste impossible');
  for (const family of CONVERTER_FAMILIES) {
    for (const source of getConverterSources(family.id)) {
      const ids = getConverterTargets(family.id, source.id).map((item) => item.id);
      assert.equal(new Set(ids).size, ids.length, `cibles sans doublon : ${family.id} ${source.id}`);
      assert.ok(!ids.includes(source.id), `pas de conversion vers le même format : ${family.id} ${source.id}`);
    }
  }
  for (const family of CONVERTER_FAMILIES) {
    const [from, to] = CONVERTER_DEFAULT_PAIRS[family.id];
    assert.ok(findConverterPair(family.id, from, to), `paire par défaut : ${family.id}`);
    assert.equal(new Set(getConverterSources(family.id).map((item) => item.id)).size, getConverterSources(family.id).length);
  }
});

test('Speech to text en direct : outil local multilingue, illimité et sans IA', async () => {
  const tool = getToolById('speech-to-text');
  assert.ok(tool);
  assert.equal(tool.id, speechLiveTool.id);
  assert.equal(tool.title, 'Speech to text en direct');
  assert.equal(tool.category, 'Audio et musique');
  assert.equal(AI_TOOL_IDS.has('speech-to-text'), false);
  assert.equal(CONVERTER_CATEGORY, 'Convertisseurs de fichiers');
  assert.ok(SPEECH_LANGUAGES.length >= 130, `langues proposées : ${SPEECH_LANGUAGES.length}`);
  const codes = SPEECH_LANGUAGES.map((lang) => lang.code);
  assert.equal(new Set(codes).size, codes.length, 'codes de langue uniques');
  for (const code of ['fr-FR', 'en-US', 'es-ES', 'ar-SA', 'zh-CN', 'hi-IN', 'sw-KE', 'yue-Hant-HK']) {
    assert.ok(codes.includes(code), `langue présente : ${code}`);
  }
  assert.ok(codes.every((code) => /^[a-z]{2,3}(-[A-Za-z0-9]+)+$/.test(code)), 'codes BCP-47 valides');
  const html = tool.render();
  for (const marker of ['id="stt-lang"', 'id="stt-continuous"', 'id="stt-restart"', 'id="stt-text"', 'id="stt-toggle"', 'data-open="transcrire-audio"', 'aria-live="polite"']) {
    assert.ok(html.includes(marker), `interface de dictée : ${marker}`);
  }
  assert.ok(!/undefined|NaN/.test(html), 'rendu propre');
  assert.ok(tool.keywords.some((keyword) => keyword.includes('speech to text')));
});
