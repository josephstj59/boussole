import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';

import {
  LIMITS, ArchiveError, normalizeArchivePath, isIgnoredArchivePath, joinPath, classifyRef, isHttpExternal,
  normalizeAbsoluteUrl, parseSrcset, formatSrcset, escapeClosingTag, readArchive, archiveFromEntries,
  makeFileEntry, lookupPath, urlLookupKeys, resolveEntry, computeSiteRoot, detectMainCandidates, createZip,
  compareSizes, parseDataUri, dataMimeInfo, shortHash, bytesToBase64, base64ToBytes, utf8, formatLimitMo,
  percentLabel, extOf, kindOfPath,
} from '../src/lib/web-project.js';
import { minifyCss, detectServerPatterns, extractModuleSpecifiers, resolvePageReference } from '../src/lib/zip-html.js';
import {
  rewriteCssForProject, sanitizeProjectName, buildSingleHtmlReadme,
} from '../src/lib/html-to-project.js';
import { buildFileTree, resolvePreviewPage } from '../src/lib/zip-preview.js';
import {
  DOWNLOAD_LIMITS, sanitizeHtmlFilename, relativePath, slugFromUrl, categoryFromHint, extensionFor,
  rewriteCssRefs, buildOfflineReadme,
} from '../src/lib/offline-site.js';

const zipOf = (files) => {
  const input = {};
  for (const [name, content] of Object.entries(files)) {
    input[name] = typeof content === 'string' ? strToU8(content) : content;
  }
  return zipSync(input);
};

test('chemins d’archive : normalisation et refus des chemins dangereux', () => {
  assert.deepEqual(normalizeArchivePath('site/css/style.css'), { ok: true, path: 'site/css/style.css' });
  assert.deepEqual(normalizeArchivePath('./site\\css\\style.css'), { ok: true, path: 'site/css/style.css' });
  assert.equal(normalizeArchivePath('../evil.txt').ok, false);
  assert.equal(normalizeArchivePath('site/../../evil.txt').ok, false);
  assert.equal(normalizeArchivePath('/etc/passwd').ok, false);
  assert.equal(normalizeArchivePath('C:\\Windows\\win.ini').ok, false);
  assert.equal(normalizeArchivePath('a\0b').ok, false);
  assert.equal(normalizeArchivePath('').ok, false);
  assert.equal(isIgnoredArchivePath('__MACOSX/site/._index.html'), true);
  assert.equal(isIgnoredArchivePath('site/.DS_Store'), true);
  assert.equal(isIgnoredArchivePath('site/index.html'), false);
  assert.equal(joinPath('site/css', '../images/logo.png'), 'site/images/logo.png');
  assert.equal(joinPath('site', '../../evil'), null);
});

test('références Web : classification, URL absolues et srcset', () => {
  assert.equal(classifyRef('#ancre'), 'ignore');
  assert.equal(classifyRef('data:image/png;base64,AAAA'), 'ignore');
  assert.equal(classifyRef('mailto:test@example.com'), 'ignore');
  assert.equal(classifyRef('https://example.com/a.css'), 'external');
  assert.equal(classifyRef('//cdn.example.com/a.js'), 'external');
  assert.equal(classifyRef('css/style.css'), 'local');
  assert.equal(isHttpExternal('https://example.com/a.png'), true);
  assert.equal(isHttpExternal('//cdn.example.com/a.png'), true);
  assert.equal(isHttpExternal('images/a.png'), false);
  assert.equal(normalizeAbsoluteUrl('//cdn.example.com/a.js'), 'https://cdn.example.com/a.js');
  assert.equal(normalizeAbsoluteUrl('/img/a.png', 'https://example.com/blog/page.html'), 'https://example.com/img/a.png');
  const parts = parseSrcset('a.png 1x, b.png 2x, data:image/png;base64,AAAA 3x');
  assert.equal(parts.length, 3);
  assert.equal(parts[1].url, 'b.png');
  assert.equal(parts[1].descriptor, '2x');
  assert.equal(formatSrcset(parts), 'a.png 1x, b.png 2x, data:image/png;base64,AAAA 3x');
  assert.equal(escapeClosingTag('const x = "</script>";', 'script'), 'const x = "<\\/script>";');
});

test('data URI, Base64 et types de fichiers', () => {
  const bytes = utf8('Bonjour Boussole');
  const uri = `data:text/plain;base64,${bytesToBase64(bytes)}`;
  const parsed = parseDataUri(uri);
  assert.equal(parsed.mime, 'text/plain');
  assert.equal(parsed.base64, true);
  assert.deepEqual(Array.from(parsed.bytes), Array.from(bytes));
  assert.deepEqual(Array.from(base64ToBytes(bytesToBase64(bytes))), Array.from(bytes));
  assert.deepEqual(dataMimeInfo('image/png'), { kind: 'image', ext: 'png' });
  assert.deepEqual(dataMimeInfo('font/woff2'), { kind: 'font', ext: 'woff2' });
  assert.equal(dataMimeInfo('application/pdf'), null);
  assert.equal(parseDataUri('data:image/svg+xml,%3Csvg%3E%3C/svg%3E').mime, 'image/svg+xml');
  assert.equal(extOf('site/css/style.CSS'), 'css');
  assert.equal(kindOfPath('site/index.html'), 'html');
  assert.equal(kindOfPath('site/js/app.js'), 'js');
  assert.equal(kindOfPath('site/fonts/inter.woff2'), 'font');
  assert.equal(kindOfPath('site/logo.svg'), 'image');
  assert.equal(shortHash('abc'), shortHash('abc'));
  assert.notEqual(shortHash('abc'), shortHash('abd'));
  assert.equal(formatLimitMo(50 * 1024 * 1024), '50 Mo');
  assert.equal(percentLabel(12.34), '12,3 %');
});

test('lecture ZIP : aller-retour, fichiers ignorés et doublons', async () => {
  const zip = await createZip([
    { path: 'site/index.html', text: '<!doctype html><html><body>Bonjour</body></html>' },
    { path: 'site/css/style.css', text: 'body { color: red; }' },
    { path: 'site/images/logo.png', bytes: new Uint8Array([137, 80, 78, 71]) },
  ]);
  const archive = await readArchive(zip);
  assert.equal(archive.files.length, 3);
  assert.equal(archive.zipSize, zip.byteLength);
  assert.equal(archive.entries.get('site/index.html').kind, 'html');
  assert.equal(archive.entries.get('site/css/style.css').kind, 'css');
  assert.equal(archive.entries.get('site/images/logo.png').kind, 'image');
  assert.equal(archive.totalUncompressed, archive.files.reduce((sum, file) => sum + file.size, 0));

  const withJunk = await readArchive(zipOf({
    'index.html': '<html></html>',
    '__MACOSX/._index.html': 'junk',
    '.DS_Store': 'junk',
  }));
  assert.equal(withJunk.files.length, 1);
  assert.equal(withJunk.ignoredCount, 2);

  const withDup = await readArchive(zipOf({ 'a.txt': 'un', './a.txt': 'deux' }));
  assert.equal(withDup.files.length, 1);
  assert.equal(withDup.duplicates, 1);
});

test('lecture ZIP : archive invalide, ZIP Slip, bombes et limites', async () => {
  await assert.rejects(() => readArchive(new Uint8Array(0)), ArchiveError);
  await assert.rejects(() => readArchive(strToU8('ceci n’est pas un zip')), /pas une archive ZIP valide/);
  await assert.rejects(() => readArchive(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5])), /illisible|corrompue|valide/);

  const slip = zipOf({ '../evil.txt': 'x', 'index.html': '<html></html>' });
  await assert.rejects(() => readArchive(slip), /chemin de fichier dangereux/);
  const absolute = zipOf({ '/etc/passwd': 'x' });
  await assert.rejects(() => readArchive(absolute), /chemin de fichier dangereux/);

  const big = zipOf({ 'gros.txt': new Uint8Array(2 * 1024 * 1024) });
  await assert.rejects(
    () => readArchive(big, { limits: { ...LIMITS, maxTotalUncompressed: 1024 * 1024 } }),
    /limite|refusée/,
  );
  await assert.rejects(
    () => readArchive(big, { limits: { ...LIMITS, maxSingleFile: 1024 * 1024 } }),
    /dépasse la limite/,
  );
  const many = zipOf({ 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c' });
  await assert.rejects(
    () => readArchive(many, { limits: { ...LIMITS, maxFiles: 2 } }),
    /plus de 2 fichiers/,
  );
  await assert.rejects(
    () => readArchive(many, { limits: { ...LIMITS, maxZipBytes: 10 } }),
    /dépasse la limite/,
  );
});

test('résolution des chemins et détection de la page principale', () => {
  const entries = new Map([
    ['site/index.html', makeFileEntry('site/index.html', '<html></html>')],
    ['site/about.html', makeFileEntry('site/about.html', '<html></html>')],
    ['site/css/style.css', makeFileEntry('site/css/style.css', 'body{}')],
    ['site/images/logo.png', makeFileEntry('site/images/logo.png', new Uint8Array([1, 2, 3]))],
  ]);
  const archive = archiveFromEntries(entries, { zipSize: 100, sourceName: 'site.zip' });
  assert.equal(computeSiteRoot(archive, 'site/index.html'), 'site');
  assert.equal(lookupPath('SITE/INDEX.HTML', archive)?.path, 'site/index.html');
  assert.equal(resolveEntry('../images/logo.png', 'site/css', archive).path, 'site/images/logo.png');
  assert.equal(resolveEntry('/css/style.css', 'site', archive, { siteRoot: 'site' }).path, 'site/css/style.css');
  assert.equal(resolveEntry('images/logo.png?v=2#top', 'site', archive).path, 'site/images/logo.png');
  assert.equal(resolveEntry('https://example.com/a.png', 'site', archive).external, true);
  assert.equal(resolveEntry('#ancre', 'site', archive).ignored, true);
  assert.equal(resolveEntry('absent.png', 'site', archive).missing, true);
  assert.equal(resolveEntry('../../evil', 'site', archive).invalid, true);

  const externalMap = new Map([['https://cdn.example.com/lib.js', 'site/js/lib.js']]);
  entries.set('site/js/lib.js', makeFileEntry('site/js/lib.js', 'console.log(1)'));
  const archive2 = archiveFromEntries(entries);
  assert.equal(resolveEntry('https://cdn.example.com/lib.js', 'site', archive2, { externalMap }).path, 'site/js/lib.js');
  assert.ok(urlLookupKeys('https://cdn.example.com/lib.js#x').includes('https://cdn.example.com/lib.js'));

  const candidates = detectMainCandidates([
    makeFileEntry('site/404.html', '<html></html>'),
    makeFileEntry('site/about.html', '<html></html>'),
    makeFileEntry('site/index.html', '<!doctype html><html><body>Accueil</body></html>'),
  ]);
  assert.equal(candidates[0], 'site/index.html');
  assert.equal(candidates.length, 3);
  assert.equal(detectMainCandidates([makeFileEntry('a/b.html', '<html></html>')])[0], 'a/b.html');
});

test('CSS : minification, réécriture pour projet et pour site hors connexion', () => {
  const css = '/* commentaire */\nbody {\n  color: red;\n  width: calc(100% - 20px);\n  content: "a  b";\n}\n';
  const min = minifyCss(css);
  assert.equal(min.includes('/*'), false);
  assert.ok(min.includes('calc(100% - 20px)'));
  assert.ok(min.includes('"a  b"'));
  assert.ok(min.length < css.length);

  const dataUri = 'data:image/png;base64,AAAA';
  const rewritten = rewriteCssForProject(
    `@import "base.css"; .a { background: url(${dataUri}); } .b { background: url("../img/x.png"); } .c { background: url(https://example.com/y.png); }`,
    { dataResolver: (uri) => (uri === dataUri ? 'images/image-01.png' : ''), prefix: '../' },
  );
  assert.ok(rewritten.includes('@import "../base.css"'));
  assert.ok(rewritten.includes('url("../images/image-01.png")'));
  assert.ok(rewritten.includes('url("../../img/x.png")'));
  assert.ok(rewritten.includes('url(https://example.com/y.png)'));

  const offlineCss = rewriteCssRefs(
    '@import "https://fonts.example.com/a.css"; .a { background: url("https://example.com/bg.png"); } .b { background: url(local.png); }',
    (ref) => (ref.startsWith('https://') ? `../assets/${ref.split('/').pop()}` : null),
  );
  assert.ok(offlineCss.includes('@import url("../assets/a.css");'));
  assert.ok(offlineCss.includes('url("../assets/bg.png")'));
  assert.ok(offlineCss.includes('url(local.png)'));
});

test('scripts : détection des besoins serveur et des modules', () => {
  const patterns = detectServerPatterns('fetch("/api/data"); const ws = new WebSocket("wss://x");');
  assert.ok(patterns.some((item) => item.kind === 'api'));
  assert.ok(patterns.some((item) => item.kind === 'ws'));
  assert.deepEqual(detectServerPatterns('const x = 1 + 2;'), []);
  const specs = extractModuleSpecifiers('import x from "./x.js"; import("https://cdn.example.com/y.js"); export { a } from "../a.js";');
  assert.deepEqual(specs, ['./x.js', 'https://cdn.example.com/y.js', '../a.js']);
});

test('hors connexion : chemins relatifs, noms de fichiers et catégories', () => {
  assert.equal(relativePath('css', 'images/a.png'), '../images/a.png');
  assert.equal(relativePath('', 'index.html'), 'index.html');
  assert.equal(relativePath('a/b', 'a/c/d.css'), '../c/d.css');
  assert.equal(relativePath('a', 'a/b.css'), 'b.css');
  assert.equal(slugFromUrl('https://example.com/assets/photo%20principale.png?x=1'), 'photo-principale');
  assert.equal(slugFromUrl('https://example.com/'), 'example.com');
  assert.equal(slugFromUrl('pas une url'), 'fichier');
  assert.equal(categoryFromHint('https://x/a.css', 'other', ''), 'css');
  assert.equal(categoryFromHint('https://x/a', 'other', 'text/css; charset=utf-8'), 'css');
  assert.equal(categoryFromHint('https://x/a', 'script', ''), 'js');
  assert.equal(categoryFromHint('https://x/a', 'other', 'font/woff2'), 'font');
  assert.equal(categoryFromHint('https://x/a', 'image', ''), 'image');
  assert.equal(categoryFromHint('https://x/a.bin', 'other', 'application/octet-stream'), 'other');
  assert.equal(extensionFor('css', 'https://x/style', 'text/css'), 'css');
  assert.equal(extensionFor('image', 'https://x/photo.jpg?w=200', ''), 'jpg');
  assert.equal(extensionFor('other', 'https://x/data', ''), 'bin');
  assert.equal(sanitizeHtmlFilename('Mon site.html'), 'Mon-site.html');
  assert.equal(sanitizeHtmlFilename('page', 'index.html'), 'page.html');
  assert.equal(sanitizeHtmlFilename('', 'index.html'), 'index.html');
  assert.equal(sanitizeProjectName('Mon Super Site.html'), 'Mon-Super-Site');
  assert.equal(sanitizeProjectName(''), 'site');
  assert.ok(DOWNLOAD_LIMITS.maxFiles > 0 && DOWNLOAD_LIMITS.maxTotalBytes > 0);
});

test('README et arborescence : contenus explicites et honnêtes', () => {
  const readme = buildSingleHtmlReadme({
    sourceName: 'site.html',
    files: [{ path: 'index.html' }, { path: 'css/style-1.css' }, { path: 'README.md' }],
    notes: ['Un script module a été laissé inline.'],
    external: { css: 1, scripts: 0, images: 2, fonts: 0 },
    counts: { css: 1, scripts: 0, images: 2, fonts: 0 },
  });
  assert.ok(readme.includes('site.html'));
  assert.ok(readme.includes('css/style-1.css'));
  assert.ok(readme.includes('ne peuvent pas être retrouvés'));
  assert.ok(readme.includes('3 ressource(s) externe(s)'));
  assert.ok(readme.includes('Un script module a été laissé inline.'));

  const offlineReadme = buildOfflineReadme({
    mode: 'project',
    sourceName: 'site.zip',
    mainPath: 'site/index.html',
    report: {
      remainingExternal: [{ url: 'https://api.example.com/x', reason: 'accès refusé' }],
      apis: [{ url: 'https://api.example.com/data', source: 'site/js/app.js' }],
      serverNeeds: [{ label: 'Formulaire', detail: 'dans index.html', solution: 'Utilisez Netlify Forms.' }],
      offlineImpossible: ['Les appels aux API distantes ne fonctionneront pas hors connexion.'],
      missing: [{ ref: 'images/absent.png', where: 'site/index.html' }],
      notIntegrated: [],
      notes: ['Mode ressources locales.'],
    },
    files: [{ path: 'site/index.html' }, { path: 'site/css/style.css', downloaded: true }],
    downloaded: [{ path: 'site/css/style.css', url: 'https://cdn.example.com/style.css' }],
  });
  assert.ok(offlineReadme.includes('Site Web hors connexion'));
  assert.ok(offlineReadme.includes('https://api.example.com/x'));
  assert.ok(offlineReadme.includes('Utilisez Netlify Forms.'));
  assert.ok(offlineReadme.includes('ne fonctionnent pas dans un dossier statique'));
  assert.ok(offlineReadme.includes('site/css/style.css') && offlineReadme.includes('(téléchargé)'));

  const tree = buildFileTree([
    makeFileEntry('site/index.html', '<html></html>'),
    makeFileEntry('site/css/style.css', 'body{}'),
    makeFileEntry('site/images/logo.png', new Uint8Array([1])),
  ]);
  assert.equal(tree.children.length, 1);
  assert.equal(tree.children[0].name, 'site');
  const names = tree.children[0].children.map((node) => node.name);
  assert.deepEqual(names, ['css', 'images', 'index.html']);
  assert.equal(tree.children[0].children[0].children[0].file.path, 'site/css/style.css');
});

test('liens locaux : dossiers, racine et pages sans extension', () => {
  const pages = ['index.html', 'about.html', 'sub/index.html', 'sub/page.html', 'mon-site/index.html', 'mon-site/about.html'];
  assert.equal(resolvePreviewPage('sub/', 'index.html', pages, ''), 'sub/index.html');
  assert.equal(resolvePreviewPage('sub', 'index.html', pages, ''), 'sub/index.html');
  assert.equal(resolvePreviewPage('/', 'sub/page.html', pages, ''), 'index.html');
  assert.equal(resolvePreviewPage('../', 'sub/page.html', pages, ''), 'index.html');
  assert.equal(resolvePreviewPage('about', 'index.html', pages, ''), 'about.html');
  assert.equal(resolvePreviewPage('about.html', 'mon-site/index.html', pages, 'mon-site'), 'mon-site/about.html');
  assert.equal(resolvePreviewPage('/about.html', 'mon-site/index.html', pages, 'mon-site'), 'mon-site/about.html');
  assert.equal(resolvePreviewPage('/', 'mon-site/about.html', pages, 'mon-site'), 'mon-site/index.html');
  assert.equal(resolvePreviewPage('https://example.com/', 'index.html', pages, ''), null);
  assert.equal(resolvePreviewPage('absente.html', 'index.html', pages, ''), null);
  assert.equal(resolvePreviewPage('#ancre', 'index.html', pages, ''), null);

  const entries = new Map([
    ['site/index.html', makeFileEntry('site/index.html', '<html></html>')],
    ['site/about.html', makeFileEntry('site/about.html', '<html></html>')],
    ['site/sub/index.html', makeFileEntry('site/sub/index.html', '<html></html>')],
  ]);
  const archive = archiveFromEntries(entries);
  const opts = { siteRoot: 'site' };
  assert.equal(resolvePageReference('sub/', 'site', archive, opts).path, 'site/sub/index.html');
  assert.equal(resolvePageReference('/', 'site/sub', archive, opts).path, 'site/index.html');
  assert.equal(resolvePageReference('about', 'site', archive, opts).path, 'site/about.html');
  assert.equal(resolvePageReference('about.html', 'site', archive, opts).path, 'site/about.html');
  assert.equal(resolvePageReference('absente.html', 'site', archive, opts).missing, true);
  assert.equal(resolvePageReference('https://example.com', 'site', archive, opts).external, true);
});

test('comparaison des tailles : compression et augmentation', () => {
  const smaller = compareSizes(500, 1000, 2000);
  assert.equal(smaller.vsZip.direction, 'decrease');
  assert.equal(smaller.vsSource.direction, 'decrease');
  assert.ok(smaller.vsZip.text.includes('compression'));
  const bigger = compareSizes(3000, 1000, 0);
  assert.equal(bigger.vsZip.direction, 'increase');
  assert.ok(bigger.vsZip.text.includes('augmentation'));
  assert.equal(bigger.vsSource.direction, 'equal');
  assert.equal(compareSizes(1000, 1000, 1000).vsZip.text, 'taille identique');
});
