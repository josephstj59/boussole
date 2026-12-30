import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Les fichiers d’outils importent des feuilles de style : on les neutralise pour les charger dans Node.
const loader = `export async function load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default {}', shortCircuit: true };
  return nextLoad(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`);

const {
  TOOLS, CATEGORIES, CATEGORY_COUNTS, getToolById, getCategoryBySlug, getCategoryByLabel,
  inferCategory, resolveCategory,
} = await import('../src/tools/index.js');
const { AI_TOOLS, AI_TOOL_IDS, AI_FAMILIES, AI_FAMILY_COUNTS, LEGACY_AI_TOOLS } = await import('../src/tools/ia-index.js');
const { analyzeCsv, slidesDocument, tableToCsv } = await import('../src/lib/doc-tools.js');

test('outils : 633 outils, 78 outils IA et 555 outils locaux/historiques', () => {
  assert.equal(TOOLS.length, 633);
  assert.equal(AI_TOOLS.length, 78);
  assert.equal(TOOLS.filter((tool) => AI_TOOL_IDS.has(tool.id)).length, 78);
  assert.equal(TOOLS.filter((tool) => !AI_TOOL_IDS.has(tool.id)).length, 555);
  assert.equal(CATEGORIES.length, 25);
  assert.equal(CATEGORIES[0].id, 'Calculs et conversions');
  const ids = TOOLS.map((tool) => tool.id);
  assert.equal(new Set(ids).size, ids.length, 'aucun identifiant en double');
  for (const legacy of LEGACY_AI_TOOLS) {
    const tool = getToolById(legacy.id);
    assert.ok(tool, `outil historique présent : ${legacy.id}`);
    assert.notEqual(tool.category, 'Intelligence artificielle', `l’outil historique ${legacy.id} n’est pas remplacé`);
    assert.equal(typeof tool.render, 'function');
    assert.equal(typeof tool.init, 'function');
  }
  for (const tool of TOOLS.filter((item) => AI_TOOL_IDS.has(item.id))) {
    assert.equal(typeof tool.render, 'function');
    assert.equal(typeof tool.init, 'function');
    assert.ok(tool.description && tool.keywords.length);
    assert.ok(tool.family || (tool.families || []).length);
    assert.ok(typeof tool.render() === 'string' && tool.render().length > 80);
  }
  const familyTotal = Object.values(AI_FAMILY_COUNTS).reduce((sum, count) => sum + count, 0);
  assert.ok(familyTotal >= 78, 'chaque outil appartient à au moins une famille');
  assert.equal(AI_FAMILIES.length, 8);
  for (const id of ['ruin-search-history', 'excuse-generator']) {
    const tool = getToolById(id);
    assert.ok(tool, `outil local présent : ${id}`);
    assert.equal(AI_TOOL_IDS.has(id), false, `${id} n’est plus un outil IA`);
    assert.equal(tool.category, 'Jeux et divertissement');
  }
});

test('nouvelle vague : 31 nouveaux outils présents dans les bons dossiers', () => {
  const expected = {
    'Sites Web et SEO': ['website-screenshot', 'favicon-finder', 'website-color-extractor'],
    'Internet et URL': ['url-cleaner', 'redirect-checker', 'qr-code-scanner', 'user-agent-parser'],
    'Développement et programmation': ['json-diff', 'html-diff'],
    'Convertisseurs de fichiers': ['html-minifier'],
    'Fichiers et archives': ['file-signature-checker', 'batch-file-renamer', 'duplicate-file-finder', 'text-file-merger', 'csv-viewer'],
    'Images et photographie': ['image-metadata-viewer', 'image-comparison', 'image-pixel-art', 'image-blur', 'sprite-sheet-generator', 'gif-frame-extractor'],
    'Audio et musique': ['audio-waveform', 'audio-silence-detector'],
    'Jeux et divertissement': ['fake-browser-history', 'fake-error-generator', 'fake-system-info', 'internet-drama-generator', 'password-personality', 'fake-loading-screen', 'useless-button-generator', 'internet-chaos-generator'],
  };
  let count = 0;
  for (const [category, ids] of Object.entries(expected)) {
    for (const id of ids) {
      const tool = getToolById(id);
      assert.ok(tool, `nouvel outil présent : ${id}`);
      assert.equal(tool.category, category, `dossier de ${id}`);
      assert.equal(AI_TOOL_IDS.has(id), false, `${id} n’utilise pas l’IA`);
      assert.equal(typeof tool.render, 'function');
      assert.equal(typeof tool.init, 'function');
      assert.ok(tool.title && tool.description && tool.icon && tool.keywords.length >= 3, `métadonnées complètes : ${id}`);
      assert.ok(typeof tool.render() === 'string' && tool.render().length > 100, `rendu non vide : ${id}`);
      count += 1;
    }
  }
  assert.equal(count, 31);
});

test('YouTube : YTMP3 et YTMP4 présents dans « Vidéo et YouTube »', () => {
  for (const [id, prefix] of [['ytmp3', 'YTMP3'], ['ytmp4', 'YTMP4']]) {
    const tool = getToolById(id);
    assert.ok(tool, `outil présent : ${id}`);
    assert.equal(tool.category, 'Vidéo et YouTube');
    assert.equal(AI_TOOL_IDS.has(id), false, `${id} n’utilise pas l’IA`);
    assert.ok(tool.title.startsWith(prefix), `titre de ${id}`);
    assert.equal(typeof tool.render, 'function');
    assert.equal(typeof tool.init, 'function');
    assert.ok(tool.description && tool.keywords.length >= 3 && tool.icon, `métadonnées complètes : ${id}`);
    assert.ok(typeof tool.render() === 'string' && tool.render().length > 200, `rendu non vide : ${id}`);
  }
  assert.equal(CATEGORY_COUNTS['Vidéo et YouTube'], 18);
});

test('classement : chaque outil dans un seul dossier valide, sans dossier vide ni catégorie à 1 outil', () => {
  const labels = new Set(CATEGORIES.map((category) => category.label));
  const slugs = new Set(CATEGORIES.map((category) => category.slug));
  assert.equal(labels.size, CATEGORIES.length, 'libellés uniques');
  assert.equal(slugs.size, CATEGORIES.length, 'slugs uniques');
  let total = 0;
  for (const category of CATEGORIES) {
    assert.equal(category.id, category.label);
    assert.ok(category.slug && category.icon && category.accent && category.description, `métadonnées complètes : ${category.label}`);
    assert.equal(getCategoryBySlug(category.slug)?.id, category.id);
    assert.equal(getCategoryByLabel(category.label)?.id, category.id);
    const expected = TOOLS.filter((tool) => tool.category === category.id);
    assert.equal(CATEGORY_COUNTS[category.id], expected.length, `compteur exact : ${category.label}`);
    assert.ok(expected.length >= 2, `dossier utile (au moins 2 outils) : ${category.label} (${expected.length})`);
    total += expected.length;
  }
  assert.equal(total, 633, 'chaque outil est rangé dans exactement un dossier');
  for (const tool of TOOLS) {
    assert.ok(labels.has(tool.category), `catégorie valide pour ${tool.id} : ${tool.category}`);
  }
  // Les 78 outils IA sont répartis par thème : 22 dans « Intelligence artificielle »,
  // les 56 autres dans leur dossier fonctionnel.
  assert.equal(CATEGORY_COUNTS['Intelligence artificielle'], 22);
  const aiInIA = TOOLS.filter((tool) => AI_TOOL_IDS.has(tool.id) && tool.category === 'Intelligence artificielle');
  assert.equal(aiInIA.length, 22);
  assert.equal(CATEGORY_COUNTS['Audio et musique'], 14);
  assert.equal(CATEGORY_COUNTS['Jeux et divertissement'], 58);
  assert.equal(CATEGORY_COUNTS['Sites Web et SEO'], 22);
  assert.equal(CATEGORY_COUNTS['Internet et URL'], 8);
  assert.equal(CATEGORY_COUNTS['Convertisseurs de fichiers'], 129);
  assert.equal(CATEGORY_COUNTS['Développement et programmation'], 16);
  assert.equal(CATEGORY_COUNTS['Fichiers et archives'], 10);
  assert.equal(CATEGORY_COUNTS['Images et photographie'], 36);
  assert.equal(CATEGORY_COUNTS['Organisation et productivité'], 25);
  assert.equal(CATEGORY_COUNTS['Temps, dates et calendriers'], 18);
  assert.equal(CATEGORY_COUNTS['Maison et quotidien'], 20);
  assert.equal(CATEGORY_COUNTS['Voyage et mobilité'], 25);
  assert.equal(CATEGORY_COUNTS['PDF et documents'], 12);
  assert.equal(CATEGORY_COUNTS['Partage et liens'], 2);
  assert.equal(CATEGORY_COUNTS['Sécurité et confidentialité'], 21);
  const universal = getToolById('lock-my-file-universal');
  assert.ok(universal, 'outil Lock My File – Universal Compatible présent');
  assert.equal(universal.title, 'Lock My File – Universal Compatible');
  assert.equal(universal.category, 'Sécurité et confidentialité');
  assert.equal(AI_TOOL_IDS.has('lock-my-file-universal'), false);
  assert.equal(typeof universal.render, 'function');
  assert.equal(typeof universal.init, 'function');
  assert.ok(typeof universal.render() === 'string' && universal.render().length > 200);
  assert.ok(getToolById('protect-my-file'), 'l’outil Protect My File existant est conservé');
  for (const [id, title] of [['file-transfer', 'File Transfer'], ['link-shortener', 'Link Shortener']]) {
    const tool = getToolById(id);
    assert.ok(tool, `outil de partage présent : ${id}`);
    assert.equal(tool.title, title);
    assert.equal(tool.category, 'Partage et liens');
    assert.equal(AI_TOOL_IDS.has(id), false, `${id} n’utilise pas l’IA`);
    assert.equal(typeof tool.render, 'function');
    assert.equal(typeof tool.init, 'function');
    assert.ok(tool.description && tool.keywords.length >= 3 && tool.icon);
    assert.ok(typeof tool.render() === 'string' && tool.render().length > 80);
  }
  for (const id of ['zip-to-single-html', 'single-html-to-zip', 'html-to-offline-website']) {
    const tool = getToolById(id);
    assert.ok(tool, `convertisseur de sites Web présent : ${id}`);
    assert.equal(tool.category, 'Convertisseurs de fichiers');
    assert.equal(tool.subcategory, 'data');
    assert.equal(AI_TOOL_IDS.has(id), false);
    assert.equal(typeof tool.render, 'function');
    assert.equal(typeof tool.init, 'function');
    assert.ok(tool.description && tool.keywords.length && tool.icon);
    assert.ok(typeof tool.render() === 'string' && tool.render().length > 80);
  }
  const zipPreviewer = getToolById('website-zip-previewer');
  assert.ok(zipPreviewer, 'aperçu de site ZIP présent');
  assert.equal(zipPreviewer.category, 'Fichiers et archives');
  assert.equal(typeof zipPreviewer.render, 'function');
  assert.equal(typeof zipPreviewer.init, 'function');
  for (const legacy of LEGACY_AI_TOOLS) {
    assert.equal(getToolById(legacy.id).category, 'Texte et rédaction');
  }
});

test('classement automatique : un nouvel outil rejoint le bon dossier', () => {
  assert.equal(
    inferCategory({ title: 'Calculateur de surface', description: 'Calcule une surface en mètres carrés', keywords: ['surface'] }),
    'Calculs et conversions',
  );
  assert.equal(
    inferCategory({ title: 'Fusionner des PDF', description: 'Assembler plusieurs fichiers PDF', keywords: ['pdf'] }),
    'PDF et documents',
  );
  assert.equal(
    inferCategory({ title: 'Prévisions de pluie', description: 'Météo des prochains jours', keywords: ['pluie'] }),
    'Météo et environnement',
  );
  assert.equal(
    inferCategory({ title: 'Outil maison', description: 'Suivre le ménage', keywords: [], category: 'Maison & quotidien' }),
    'Maison et quotidien',
  );
  assert.equal(
    inferCategory({ title: 'Outil maison', description: 'Suivre le ménage', keywords: [], category: 'Organisation' }),
    'Organisation et productivité',
  );
  assert.equal(
    resolveCategory({ id: 'nouvel-outil-tva', title: 'Calculateur de TVA', description: 'Calcule la TVA', keywords: ['tva'] }),
    'Argent et finances',
  );
  assert.equal(
    resolveCategory({ id: 'nouvel-outil-jeu', title: 'Dé', description: 'Lance un dé', keywords: ['dé'], category: 'Jeux et divertissement' }),
    'Jeux et divertissement',
  );
  // Un nouvel outil IA d’images ou de documents rejoint le dossier de ses aînés.
  assert.equal(
    inferCategory({ title: 'Générateur d’images IA', description: 'Crée une image', keywords: ['ia', 'image'] }),
    'Intelligence artificielle',
  );
  assert.equal(
    inferCategory({ title: 'Résumeur de PDF IA', description: 'Résume un PDF', keywords: ['ia', 'pdf'] }),
    'Intelligence artificielle',
  );
  // Un assistant thématique reste dans son domaine.
  assert.equal(
    inferCategory({ title: 'Assistant de recettes IA', description: 'Propose des recettes', keywords: ['ia', 'recette'] }),
    'Cuisine et alimentation',
  );
});

test('outils IA : le mot-clé « assistant » n’est pas ajouté automatiquement à tous les outils', () => {
  const generic = AI_TOOLS.filter((tool) => tool.keywords.includes('ia') && tool.keywords.includes('intelligence artificielle'));
  assert.ok(generic.length >= 70);
  const wronglyTagged = generic.filter((tool) => tool.id !== 'assistant-ia' && tool.keywords.includes('assistant'));
  assert.deepEqual(wronglyTagged.map((tool) => tool.id), []);
  assert.ok(getToolById('assistant-ia').keywords.includes('assistant'));
});

test('outils documents : statistiques CSV et présentation HTML', () => {
  const csv = 'nom;ville;age\nAlice;Paris;30\nBob;Lyon;\nAlice;Paris;32\n';
  const parsed = analyzeCsv(csv);
  assert.deepEqual(parsed.columns, ['nom', 'ville', 'age']);
  assert.equal(parsed.totalRows, 3);
  assert.equal(parsed.delimiter, ';');
  const age = parsed.stats.find((stat) => stat.name === 'age');
  assert.equal(age.type, 'numérique');
  assert.equal(age.missing, 1);
  assert.equal(age.min, 30);
  assert.equal(age.max, 32);
  const city = parsed.stats.find((stat) => stat.name === 'ville');
  assert.equal(city.unique, 2);
  assert.equal(city.top[0][0], 'Paris');
  assert.ok(parsed.statsText.includes('manquantes'));

  const html = slidesDocument({ title: 'Projet', subtitle: 'Sous-titre', slides: [{ title: 'Un', bullets: ['a', 'b'], notes: 'n' }] });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('Projet'));
  assert.ok(html.includes('data-slide="1"'));
  assert.ok(html.includes('<li>b</li>'));
  assert.ok(tableToCsv(['A', 'B'], [['1 ; 2', '3']]).includes('"1 ; 2"'));
});

test('vague 50 outils : 41 nouveaux outils locaux rangés dans les bons dossiers', () => {
  const expected = {
    'Sites Web et SEO': ['website-down-checker', 'website-tech-detector', 'website-font-finder', 'sitemap-visualizer', 'http-header-inspector', 'responsive-website-tester'],
    'Images et photographie': ['seamless-texture-generator', '3d-anaglyph-generator', 'contact-sheet-generator', 'halftone-generator', 'pattern-generator', 'photo-mosaic-generator'],
    'Audio et musique': ['audio-speed-changer', 'audio-reverse', 'audio-bass-booster', 'audio-pitch-changer', 'audio-equalizer'],
    'Vidéo et YouTube': ['video-reverse', 'video-frame-extractor', 'video-loop-generator', 'subtitle-srt-editor', 'subtitle-synchronizer'],
    'Maison et quotidien': ['level-tool', 'morse-flashlight'],
    'Voyage et mobilité': ['digital-compass'],
    'Temps, dates et calendriers': ['interval-timer'],
    'Organisation et productivité': ['seating-plan-generator'],
    'Jeux et divertissement': ['tournament-bracket', 'my-life-rpg', 'useless-certificate-generator', 'conspiracy-board', 'fake-wanted-generator', 'chaos-button', 'random-universe-generator', 'useless-machine'],
    'Développement et programmation': ['jwt-decoder', 'css-animation-generator', 'box-shadow-generator', 'svg-path-editor', 'cron-expression-generator', 'ascii-art-generator'],
  };
  let count = 0;
  for (const [category, ids] of Object.entries(expected)) {
    for (const id of ids) {
      const tool = getToolById(id);
      assert.ok(tool, `nouvel outil présent : ${id}`);
      assert.equal(tool.category, category, `dossier attendu pour ${id}`);
      assert.equal(AI_TOOL_IDS.has(id), false, `${id} est un outil local sans IA`);
      assert.equal(typeof tool.render, 'function');
      assert.equal(typeof tool.init, 'function');
      assert.ok(tool.title && tool.description && tool.icon && tool.keywords.length > 0, `métadonnées complètes : ${id}`);
      const html = tool.render();
      assert.ok(typeof html === 'string' && html.length > 300, `rendu non vide : ${id}`);
      count += 1;
    }
  }
  assert.equal(count, 41);
  const responsiveHtml = getToolById('responsive-website-tester').render();
  assert.ok(responsiveHtml.includes('id="rwt-consent"'), 'capture de secours soumise à autorisation explicite');
});

test('vague 50 outils : les 9 doublons existants sont complétés', async () => {
  const { generateUuidV4, generateUuidV7 } = await import('../src/tools/technique.js');
  const uuidHtml = getToolById('generateur-uuid').render();
  assert.ok(uuidHtml.includes('value="v7"') && uuidHtml.includes('value="v4"'), 'choix v4 / v7 proposé');
  assert.ok(uuidHtml.includes('nodashes') && uuidHtml.includes('upper'));
  const before = Date.now();
  const v7a = generateUuidV7().replace(/-/g, '');
  const v7b = generateUuidV7().replace(/-/g, '');
  assert.match(v7a, /^[0-9a-f]{32}$/);
  assert.equal(v7a[12], '7', 'chiffre de version v7');
  assert.ok(Number.parseInt(v7a.slice(0, 12), 16) >= before - 5 && Number.parseInt(v7a.slice(0, 12), 16) <= Date.now(), 'horodatage 48 bits en tête');
  assert.notEqual(v7a, v7b);
  const v4 = generateUuidV4();
  assert.match(v4, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  const chronoHtml = getToolById('chronometre').render();
  assert.ok(chronoHtml.includes('data-chrono-copy') && chronoHtml.includes('data-chrono-export'));
  const wheelHtml = getToolById('roue-fortune').render();
  assert.ok(wheelHtml.includes('data-wheel="reset"'));
  const regexHtml = getToolById('testeur-regex').render();
  assert.ok(regexHtml.includes('regex-copy') && regexHtml.includes('regex-reset'));
  const { md5Hex } = await import('../src/tools/securite.js');
  assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5Hex('Boussole'), md5Hex('Boussole').toLowerCase());
  const hashHtml = getToolById('hash-sha256').render();
  assert.ok(hashHtml.includes('value="MD5"') && hashHtml.includes('value="SHA-512"') && hashHtml.includes('value="SHA-1"'), 'algorithmes MD5, SHA-512 et SHA-1 proposés');
  assert.match(hashHtml, /Calculer l’empreinte/);
});
