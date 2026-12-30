import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSiteInspect } from '../site/inspect.js';
import * as web from '../src/lib/web-inspect.js';
import * as srt from '../src/lib/srt.js';
import * as dev from '../src/lib/dev-lab.js';
import * as daily from '../src/lib/daily-lab.js';
import * as imageLab from '../src/lib/image-lab.js';
import * as media from '../src/lib/media-lab.js';
import { clamp, round, hashString, mulberry32, secureRandomInt, safeBaseName } from '../src/lib/lab-utils.js';

const inspectRequest = (url, init = {}) =>
  new Request(`https://boussole.freebuff.site/api/site/inspect?url=${encodeURIComponent(url)}`, init);

/* ------------------------- Relais /api/site/inspect ---------------------- */

test('relais site/inspect : méthode, adresses privées, en-têtes et redirections', async () => {
  const noFetch = async () => { throw new Error('fetch ne doit pas être appelé'); };
  let res = await handleSiteInspect(inspectRequest('https://exemple.fr/', { method: 'POST' }), { fetchImpl: noFetch });
  assert.equal(res.status, 405);
  res = await handleSiteInspect(inspectRequest('http://127.0.0.1/admin'), { fetchImpl: noFetch });
  assert.equal(res.status, 400);
  res = await handleSiteInspect(inspectRequest('https://exemple.fr/', { headers: { 'sec-fetch-site': 'cross-site' } }), { fetchImpl: noFetch });
  assert.equal(res.status, 403);

  const seen = [];
  res = await handleSiteInspect(inspectRequest('https://exemple.fr/page'), {
    now: () => 5000,
    fetchImpl: async (url) => {
      seen.push(url);
      return new Response('<html><head><title>Exemple</title></head><body>Bonjour</body></html>', {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'set-cookie': 'session=secret; HttpOnly',
          'x-frame-options': 'SAMEORIGIN',
          server: 'Demo',
        },
      });
    },
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(seen, ['https://exemple.fr/page']);
  assert.equal(data.status, 200);
  assert.ok(data.body.includes('Bonjour'));
  assert.equal(data.headers.some((header) => header.name.toLowerCase() === 'set-cookie'), false, 'les cookies du site cible sont masqués');
  assert.equal(data.headers.some((header) => header.name.toLowerCase() === 'x-frame-options'), true);
  assert.equal(data.finalUrl, 'https://exemple.fr/page');
  assert.equal(data.error || '', '');

  // Redirection vers une adresse privée : bloquée avant toute requête.
  const hopsPrivate = [];
  res = await handleSiteInspect(inspectRequest('https://exemple.fr/'), {
    fetchImpl: async (url) => {
      hopsPrivate.push(url);
      return new Response(null, { status: 302, headers: { location: 'http://192.168.1.10/admin' } });
    },
  });
  assert.equal(res.status, 400);
  assert.equal(hopsPrivate.length, 1);
  const blocked = await res.json();
  assert.match(JSON.stringify(blocked), /redirection/i);

  // Redirection publique suivie et journalisée.
  const hops = [];
  res = await handleSiteInspect(inspectRequest('https://exemple.fr/'), {
    fetchImpl: async (url) => {
      hops.push(url);
      if (hops.length === 1) return new Response(null, { status: 301, headers: { location: 'https://www.exemple.fr/accueil' } });
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    },
  });
  assert.equal(res.status, 200);
  const redirected = await res.json();
  assert.deepEqual(hops, ['https://exemple.fr/', 'https://www.exemple.fr/accueil']);
  assert.equal(redirected.finalUrl, 'https://www.exemple.fr/accueil');
  assert.equal(redirected.redirects.length, 1);
  assert.equal(redirected.body, 'ok');

  // Erreur réseau : message compréhensible.
  res = await handleSiteInspect(inspectRequest('https://exemple.fr/'), { fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(res.status, 502);
  const failure = await res.json();
  assert.match(JSON.stringify(failure), /Impossible de joindre/i);

  // Limitation par visiteur : 40 inspections par minute, puis HTTP 429.
  const visitor = { 'cf-connecting-ip': '203.0.113.9' };
  const okFetch = async () => new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
  for (let i = 0; i < 40; i += 1) {
    const allowed = await handleSiteInspect(inspectRequest('https://exemple.fr/', { headers: visitor }), { fetchImpl: okFetch });
    assert.equal(allowed.status, 200, `inspection ${i + 1} autorisée`);
  }
  const limited = await handleSiteInspect(inspectRequest('https://exemple.fr/', { headers: visitor }), { fetchImpl: noFetch });
  assert.equal(limited.status, 429);
  assert.match(JSON.stringify(await limited.json()), /Trop de demandes/i);
  // Un autre visiteur n’est pas bloqué.
  const otherVisitor = await handleSiteInspect(inspectRequest('https://exemple.fr/', { headers: { 'cf-connecting-ip': '203.0.113.10' } }), { fetchImpl: okFetch });
  assert.equal(otherVisitor.status, 200);
});

/* ----------------------------- web-inspect ------------------------------- */

test('web-inspect : cadre, audit, technologies, polices, sitemap et verdict', () => {
  const headers = [
    { name: 'content-type', value: 'text/html; charset=utf-8' },
    { name: 'x-frame-options', value: 'SAMEORIGIN' },
    { name: 'strict-transport-security', value: 'max-age=63072000' },
    { name: 'server', value: 'nginx' },
    { name: 'content-security-policy', value: "default-src 'self'; frame-ancestors 'none'" },
  ];
  const policy = web.framePolicy(headers, 'https://boussole.freebuff.site');
  assert.equal(policy.allowed, false);
  assert.match(policy.reason, /X-Frame-Options|origine/i);
  assert.equal(web.framePolicy([], 'https://boussole.freebuff.site').allowed, true);
  assert.equal(web.framePolicy([{ name: 'content-security-policy', value: "frame-ancestors 'self' https://boussole.freebuff.site" }], 'https://boussole.freebuff.site').allowed, true);
  assert.equal(web.headerValue(headers, 'Server'), 'nginx');

  const audit = web.auditHeaders(headers);
  const hsts = audit.find((item) => item.name === 'strict-transport-security');
  assert.equal(hsts.status, 'present');
  assert.ok(audit.some((item) => item.name === 'x-content-type-options' && item.status === 'missing'));

  const raw = web.headersToRaw(headers, { statusLine: 'HTTP/1.1 200 OK' });
  assert.ok(raw.startsWith('HTTP/1.1 200 OK'));
  assert.ok(raw.includes('server: nginx'));

  const tech = web.detectTechnologies({
    html: '<html><head><meta name="generator" content="WordPress 6.4"><script src="/wp-content/app.js"></script></head></html>',
    headers,
    url: 'https://exemple.fr',
  });
  assert.ok(tech.some((item) => item.name === 'WordPress'));
  assert.ok(tech.some((item) => item.name === 'Nginx'));
  const wpMetaOnly = web.detectTechnologies({ html: '<html><head><meta name="generator" content="WordPress 6.4"></head></html>', headers: [], url: 'https://exemple.fr' });
  assert.ok(wpMetaOnly.some((item) => item.name === 'WordPress'), 'WordPress détecté par la balise generator seule');
  const wpOther = web.detectTechnologies({ html: '<meta name="generator" content="WordPress.com">', headers: [], url: 'https://exemple.fr' });
  assert.ok(wpOther.some((item) => item.name === 'WordPress'), 'WordPress.com reconnu');

  const fonts = web.extractFonts(
    "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap' rel='stylesheet'><style>body{font-family:'Inter', Arial, sans-serif} h1{font-family:\"Playfair Display\", serif}</style>",
  );
  const names = fonts.families.map((item) => item.name);
  assert.ok(names.includes('Inter'));
  assert.ok(names.includes('Playfair Display'));
  assert.equal(fonts.googleLinks.length, 1);

  const parsed = web.parseSitemapXml('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://exemple.fr/a</loc></url><url><loc>https://exemple.fr/b</loc></url></urlset>');
  assert.equal(parsed.type, 'urlset');
  assert.equal(parsed.urls.length, 2);
  assert.equal(web.parseSitemapXml('<urlset><url><loc>pas une url</loc></url></urlset>').urls.length, 0);
  const discovered = web.discoverSitemapUrls({ origin: 'https://exemple.fr', robotsTxt: 'Sitemap: https://exemple.fr/sitemap.xml', html: '', baseUrl: 'https://exemple.fr/' });
  assert.equal(discovered[0], 'https://exemple.fr/sitemap.xml');
  const tree = web.buildSitemapTree(['https://exemple.fr/a', 'https://exemple.fr/b/c', 'https://exemple.fr/b/d'], 'https://exemple.fr/');
  assert.equal(tree.count, 3);
  assert.equal(tree.children.length, 2);
  assert.ok(web.sitemapTreeToText(tree).join('\n').includes('https://exemple.fr/b/c'));

  assert.equal(web.siteVerdict({ status: 200 }).level, 'up');
  assert.equal(web.siteVerdict({ status: 0, error: 'injoignable' }).level, 'down');
  assert.equal(web.siteVerdict({ status: 503 }).level, 'warn');
});

/* --------------------------------- SRT ----------------------------------- */

test('srt : lecture, écriture, décalage, étirement, analyse et VTT', () => {
  assert.equal(srt.parseSrtTimestamp('00:01:23,456'), 83456);
  assert.equal(srt.formatSrtTimestamp(83456), '00:01:23,456');
  assert.equal(srt.parseSrtTimestamp('n’importe quoi'), null);

  const text = '1\n00:00:01,000 --> 00:00:03,500\nBonjour\n\n2\n00:00:04,000 --> 00:00:05,000\nSuite\nligne 2\n';
  const parsed = srt.analyzeSrt(text);
  assert.equal(parsed.cues.length, 2);
  assert.equal(parsed.problems.length, 0);
  assert.equal(parsed.cues[0].start, 1000);
  assert.equal(parsed.cues[1].text, 'Suite\nligne 2');
  const out = srt.formatSrt(parsed.cues);
  assert.ok(out.includes('00:00:01,000 --> 00:00:03,500'));
  assert.ok(out.includes('Suite\nligne 2'));

  const shifted = srt.scaleCues(parsed.cues, 1, -1500);
  assert.deepEqual(shifted.map((cue) => [cue.start, cue.end]), [[0, 2000], [2500, 3500]], 'les temps négatifs sont ramenés à zéro');
  const scaled = srt.scaleCues(parsed.cues, 1.1, 0);
  assert.deepEqual(scaled.map((cue) => [cue.start, cue.end]), [[1100, 3850], [4400, 5500]]);
  assert.equal(srt.cuesDuration(parsed.cues), 5000);
  assert.equal(srt.formatShortTime(83456), '1 min 23,5 s');
  assert.ok(srt.toVtt(parsed.cues).startsWith('WEBVTT'));
  assert.ok(srt.toVtt(parsed.cues).includes('00:00:01.000 --> 00:00:03.500'));

  const unsorted = srt.sortCues([{ start: 3000, end: 4000, text: 'B' }, { start: 1000, end: 2000, text: 'A' }]);
  assert.equal(unsorted[0].text, 'A');

  const broken = srt.analyzeSrt('1\n00:00:02,000 --> 00:00:01,000\nMauvais\n');
  assert.ok(broken.problems.length >= 1);
  assert.match(broken.problems[0], /fin.*début/i);
  const overlap = srt.analyzeSrt('1\n00:00:00,000 --> 00:00:05,000\nA\n\n2\n00:00:04,000 --> 00:00:06,000\nB\n');
  assert.equal(overlap.problems.length, 1);
  assert.match(overlap.problems[0], /Sous-titre 2 : chevauchement/);
  assert.equal(srt.analyzeSrt('texte sans sous-titres').cues.length, 0);
});

/* ------------------------------- dev-lab --------------------------------- */

test('dev-lab : JWT décodé localement, dates et erreurs claires', () => {
  const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: '42', name: 'Test', iat: nowSec - 60, exp: nowSec + 3600 })}.c2ln`;
  const decoded = dev.decodeJwt(`Bearer ${token}`);
  assert.equal(decoded.header.alg, 'HS256');
  assert.equal(decoded.payload.sub, '42');
  assert.equal(decoded.hasSignature, true);
  const times = dev.jwtTimeInfo(decoded.payload, Date.now());
  const exp = times.find((item) => item.claim === 'exp');
  assert.equal(exp.state, 'valid');
  const expired = dev.jwtTimeInfo({ exp: nowSec - 120 }, Date.now()).find((item) => item.claim === 'exp');
  assert.equal(expired.state, 'expired');
  assert.match(expired.detail, /Expiré depuis/);
  assert.throws(() => dev.decodeJwt('deux.parties'), /3 parties/);
  assert.throws(() => dev.decodeJwt('aaa.bbb.ccc'), /JSON valide|Base64URL/);
  assert.throws(() => dev.decodeJwt(''), /Collez un jeton/);
});

test('dev-lab : cron, tracé SVG, ombres, animations et ASCII', () => {
  assert.equal(dev.validateCron('0 9 * * 1-5').ok, true);
  const invalid = dev.validateCron('99 9 * * *');
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /minute/i);
  assert.equal(dev.validateCron('* * * *').ok, false);
  assert.match(dev.describeCron('0 9 * * 1-5'), /lundi.*vendredi.*09:00/i);
  assert.equal(dev.describeCron('* * * * *'), 'Chaque minute');
  const runs = dev.nextCronRuns('0 9 * * 1-5', 3, new Date(2026, 0, 2, 10, 0, 0));
  assert.equal(runs.length, 3);
  for (const run of runs) {
    assert.equal(run.getHours(), 9);
    assert.equal(run.getMinutes(), 0);
    assert.ok(run.getDay() >= 1 && run.getDay() <= 5);
  }

  const commands = dev.parseSvgPath('m 10 10 h 20 v 20 z');
  assert.deepEqual(commands.map((command) => command.type), ['M', 'L', 'L', 'Z']);
  const d = dev.serializeSvgPath(commands);
  assert.ok(d.includes('L 30 10'));
  assert.ok(d.includes('L 30 30'));
  assert.ok(d.trim().endsWith('Z'));
  assert.throws(() => dev.parseSvgPath('M 0 0 A 5 5 0 0 1 10 10'), /arcs/i);
  assert.throws(() => dev.parseSvgPath(''), /vide/i);
  const svg = dev.svgDocumentFromPath(d, { stroke: '#ff0000', strokeWidth: 4 });
  assert.ok(svg.startsWith('<svg') && svg.includes('stroke="#ff0000"') && svg.includes(d));

  assert.equal(
    dev.buildBoxShadow([{ x: 2, y: 4, blur: 8, spread: 1, color: '#ff0000', opacity: 0.5, inset: true }]),
    'inset 2px 4px 8px 1px rgba(255, 0, 0, 0.5)',
  );
  assert.equal(dev.buildBoxShadow([]), 'none');
  assert.equal(dev.buildBoxShadow([{ x: 999, y: -999, blur: 999, spread: 999, color: 'oui', opacity: 5 }]).includes('200px -200px 200px 100px'), true);

  const animation = dev.buildAnimationCss({ type: 'slide', duration: 2, delay: 0.5, iteration: 'infinite', direction: 'alternate', distance: 60 });
  assert.ok(animation.css.includes('@keyframes boussole-slide'));
  assert.ok(animation.shorthand.includes('boussole-slide 2s'));
  assert.ok(animation.css.includes('translateX(-60px)'));
  assert.equal(dev.ANIMATION_TYPES.bounce.label.length > 3, true);

  const banner = dev.textToAsciiBanner('A', { char: '#' });
  assert.equal(banner.split('\n').length, 5);
  assert.ok(dev.textToAsciiBanner('Été 2026').split('\n')[0].includes('#'));
  assert.equal(dev.textToAsciiBanner('   '), '');
  const pixels = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) };
  const ascii = dev.imageToAscii(pixels, { cols: 24, charset: '@%#*+=-:. ' });
  assert.ok(ascii.split('\n').length >= 1 && ascii.length > 10);
  const inverted = dev.imageToAscii(pixels, { cols: 24, charset: '@%#*+=-:. ', invert: true });
  assert.notEqual(ascii, inverted);
});

/* ------------------------------ daily-lab -------------------------------- */

test('daily-lab : morse, intervalle, tournoi, plan de table, RPG et univers', () => {
  assert.equal(daily.morseEncode('SOS').code, '... --- ...');
  assert.equal(daily.morseEncode('Été !').ignored.length, 0);
  assert.deepEqual(daily.morseEncode('a~b').ignored, ['~']);
  assert.equal(daily.morseDotMs(12), 100);
  const schedule = daily.morseSchedule('SOS', 12, 1);
  assert.ok(schedule.totalMs > 0);
  assert.equal(schedule.slots[0].on, true);
  assert.equal(schedule.slots.filter((slot) => slot.on).length, 9);
  assert.equal(daily.morseSchedule('SOS', 12, 2).rounds, 2);

  const parsed = daily.parseIntervalSchedule('Effort | 30\nRepos : 15\n20', 2);
  assert.equal(parsed.steps.length, 3);
  assert.equal(parsed.sequence.length, 6);
  assert.equal(parsed.totalSeconds, 130);
  assert.throws(() => daily.parseIntervalSchedule(''), /au moins un intervalle/);
  assert.throws(() => daily.parseIntervalSchedule('Effort | 0'), /entre 1 et/);
  assert.throws(() => daily.parseIntervalSchedule('n’importe quoi'), /incomprise/);

  const bracket = daily.buildBracket(['A', 'B', 'C'], { shuffle: false });
  assert.equal(bracket.rounds.length, 2);
  assert.equal(bracket.rounds[0][1].winner, 'C', 'exempt avancé automatiquement');
  let next = daily.setBracketWinner(bracket, 0, 0, 'B');
  assert.equal(next.rounds[1][0].a, 'B');
  assert.equal(next.rounds[1][0].b, 'C');
  next = daily.setBracketWinner(next, 1, 0, 'B');
  assert.equal(daily.bracketChampion(next), 'B');
  assert.ok(daily.bracketToText(next).includes('Vainqueur : B'));
  assert.throws(() => daily.buildBracket(['Seul']), /au moins 2/);
  assert.throws(() => daily.buildBracket(Array.from({ length: 33 }, (_, i) => `J${i}`)), /32/);

  const plan = daily.buildSeatingPlan({
    guests: ['A', 'B', 'C', 'D', 'E', 'F'], tables: 2, seats: 3, avoidPairs: [['A', 'B']], rng: mulberry32(7),
  });
  assert.equal(plan.satisfied, true);
  assert.equal(plan.tables.length, 2);
  assert.equal(plan.guestsCount, 6);
  const tableOf = (name) => plan.tables.findIndex((table) => table.guests.includes(name));
  assert.notEqual(tableOf('A'), tableOf('B'), 'la paire à séparer est placée à des tables différentes');
  assert.ok(daily.seatingToCsv(plan).startsWith('Table;Place;Convive'));
  assert.throws(() => daily.buildSeatingPlan({ guests: ['A', 'B', 'C'], tables: 1, seats: 2 }), /places/);

  const character = daily.createLifeCharacter({ name: 'Alex', age: 32, job: 'Testeur', trait: 'Curieux' }, 'graine');
  assert.equal(character.name, 'Alex');
  assert.equal(Object.keys(character.stats).length, daily.LIFE_RPG_STAT_KEYS.length);
  assert.equal(character.level, 1 + Math.floor(32 / 12));
  const sameCharacter = daily.createLifeCharacter({ name: 'Alex', age: 32, job: 'Testeur', trait: 'Curieux' }, 'graine');
  assert.deepEqual(character.stats, sameCharacter.stats, 'même graine = même fiche');
  const leveled = daily.applyLifeXp(character, character.xpNext + 5);
  assert.equal(leveled.level, character.level + 1);
  assert.equal(leveled.levelsGained, 1);
  assert.ok(leveled.xp >= 0 && leveled.xp < leveled.xpNext);
  assert.ok(daily.lifeCharacterToText(character).includes('fictive'));

  const universe = daily.generateUniverse({ seed: 'croissant', theme: 'cosy', variant: 0 });
  assert.equal(universe.seed, 'croissant');
  assert.equal(universe.theme, 'cosy');
  assert.ok(universe.planets.length >= 3);
  assert.deepEqual(universe, daily.generateUniverse({ seed: 'croissant', theme: 'cosy', variant: 0 }));
  assert.notEqual(daily.generateUniverse({ seed: 'croissant', theme: 'cosy', variant: 1 }).name, universe.name);
  const universeText = daily.universeToText(universe);
  assert.ok(universeText.includes('FICTIF'));
  assert.ok(universeText.includes(universe.name));
});

/* ------------------------------ image-lab -------------------------------- */

test('image-lab : logique pure des traitements d’image', () => {
  const source = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < source.length; i += 4) {
    source[i] = (i / 4) % 255;
    source[i + 1] = 120;
    source[i + 2] = 200;
    source[i + 3] = 255;
  }
  const seamless = imageLab.makeSeamlessRGBA(source, 8, 8, { blend: 0.25 });
  assert.equal(seamless.length, source.length);
  assert.ok(seamless.every((value) => Number.isFinite(value)));
  const adjusted = imageLab.adjustBrightnessContrast(source, 30, 20);
  assert.equal(adjusted.length, source.length);
  assert.notEqual(adjusted[1], source[1]);
  const anaglyph = imageLab.anaglyphRGBA(source, 8, 8, { shift: 2 });
  assert.equal(anaglyph.length, source.length);
  assert.ok(imageLab.halftoneDotRadius(0.1, 1) > imageLab.halftoneDotRadius(0.6, 1), 'un ton sombre donne un point plus gros');
  assert.ok(imageLab.halftoneDotRadius(0.2, 2) > imageLab.halftoneDotRadius(0.2, 1), 'le contraste accentue la trame');
  const layout = imageLab.computeGridLayout({ count: 3, columns: 2, cellWidth: 100, cellHeight: 80, gap: 10, padding: 20 });
  assert.equal(layout.cols, 2);
  assert.equal(layout.rows, 2);
  assert.equal(layout.width, 250);
  assert.equal(layout.height, 210);
  assert.equal(layout.cells.length, 3);
  assert.equal(layout.cells[1].x, 130);
  for (const type of imageLab.PATTERN_TYPES.map((item) => (typeof item === 'string' ? item : item.id))) {
    const color = imageLab.patternColorAt(type, 0.13, 0.47, 3);
    assert.ok(Number.isInteger(color) && color >= 0 && color < 3, `couleur de motif valide pour ${type}`);
  }
});

/* ------------------------------ media-lab -------------------------------- */

test('media-lab : filtres audio, arguments FFmpeg et extraction d’images', () => {
  assert.equal(media.speedAudioFilter({ speed: 1 }), '');
  assert.equal(media.atempoChain(1), '');
  assert.equal(media.atempoChain(3), 'atempo=2,atempo=1.5');
  assert.equal(media.atempoChain(0.25), 'atempo=0.5,atempo=0.5');
  assert.match(media.speedAudioFilter({ speed: 2, keepPitch: true }), /atempo=2/);
  assert.match(media.speedAudioFilter({ speed: 2, keepPitch: false }), /asetrate=96000/);
  assert.equal(media.pitchAudioFilter(0), '');
  assert.match(media.pitchAudioFilter(12), /asetrate=96000,atempo=0\.5/);
  assert.equal(media.bassBoostFilter({ gain: 0 }), '');
  assert.equal(media.bassBoostFilter({ gain: 8, freq: 100 }), 'bass=g=8:f=100:w=0.7');
  assert.equal(media.equalizerFilter([0, 0, 0, 0, 0]), '');
  assert.ok(media.equalizerFilter([6, 3, 0, -2, 4]).includes('equalizer=f=60:t=q:w=1:g=6'));
  assert.equal(media.EQ_PRESETS.flat.gains.length, media.EQ_BANDS.length);

  const audioArgs = media.audioProcessArgs('in.wav', 'out.mp3', 'areverse', { bitrate: 192 });
  assert.deepEqual(audioArgs.slice(audioArgs.indexOf('-af'), audioArgs.indexOf('-af') + 2), ['-af', 'areverse']);
  assert.ok(audioArgs.includes('libmp3lame'));
  assert.equal(audioArgs[audioArgs.length - 1], 'out.mp3');
  const videoArgs = media.videoReverseArgs('in.mp4', 'out.mp4', { withAudio: false });
  assert.ok(videoArgs.includes('reverse'));
  assert.ok(videoArgs.includes('-an'));
  assert.ok(media.videoReverseArgs('in.mp4', 'out.mp4').includes('areverse'));
  assert.ok(media.videoLoopArgs('in.mp4', 'out.mp4', { mode: 'repeat', loops: 3 }).includes('2'));
  assert.ok(media.videoLoopArgs('in.mp4', 'out.mp4', { mode: 'palindrome' }).join(' ').includes('concat=n=2:v=1:a=0'));
  assert.ok(media.videoLoopReencodeArgs('in.webm', 'out.mp4', { loops: 2 }).includes('libx264'));

  assert.throws(() => media.planFrameTimestamps(0), /Durée/);
  const times = media.planFrameTimestamps(10, { mode: 'interval', interval: 3, maxFrames: 12 });
  assert.deepEqual(times, [0, 3, 6, 9]);
  assert.equal(media.planFrameTimestamps(10, { mode: 'interval', interval: 0.5, maxFrames: 4 }).length, 4);
  assert.deepEqual(media.planFrameTimestamps(10, { mode: 'single', timestamp: 99 }), [9.95]);
  assert.equal(media.frameLabel(65.4), '01:05.4');
  assert.equal(media.estimateSpeedDuration(10, 2), 5);
  assert.equal(media.estimateSpeedDuration(10, 0.1), 40, 'vitesse bornée à 0,25×');
});

/* ------------------------------ lab-utils -------------------------------- */

test('lab-utils : utilitaires bornés et aléatoires reproductibles', () => {
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(round(1.2345, 2), 1.23);
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  const rngA = mulberry32(123);
  const rngB = mulberry32(123);
  assert.deepEqual([rngA(), rngA(), rngA()], [rngB(), rngB(), rngB()]);
  for (let i = 0; i < 20; i += 1) {
    const value = secureRandomInt(6);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 6);
  }
  assert.equal(safeBaseName('Mon fichier (été).png', 'secours'), 'Mon-fichier-ete');
  assert.equal(safeBaseName('', 'secours'), 'secours');
  assert.equal(safeBaseName(['..', '..', 'etc', 'passwd'].join('/'), 'secours').includes('..'), false);
});
