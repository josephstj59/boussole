import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import worker, { cleanupShareStorage } from '../worker.js';
import { createLocalShareEnv } from '../share/local-adapter.js';
import { handleShortLinkCreate, validateShortTarget } from '../share/links.js';
import { TRANSFER_LIMITS, LINK_LIMITS } from '../share/util.js';

const ORIGIN = 'https://boussole.freebuff.site';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

function testEnv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-share-test-'));
  const env = createLocalShareEnv({ dataDir: dir });
  t.after(() => {
    try { env.DB.close(); } catch { /* ignoré */ }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return env;
}

function makeRequest(pathname, { method = 'GET', body, headers = {}, cf, ip = '198.51.100.7' } = {}) {
  const finalHeaders = new Headers(headers);
  if (ip) finalHeaders.set('cf-connecting-ip', ip);
  const request = new Request(`${ORIGIN}${pathname}`, { method, body, headers: finalHeaders });
  if (cf) Object.defineProperty(request, 'cf', { value: cf });
  return request;
}

async function call(env, pathname, options = {}) {
  const tasks = [];
  const response = await worker.fetch(makeRequest(pathname, options), env, {
    waitUntil(promise) { tasks.push(promise); },
  });
  await Promise.allSettled(tasks);
  return response;
}

function jsonRequest(pathname, data, options = {}) {
  return makeRequest(pathname, {
    method: options.method || 'POST',
    body: JSON.stringify(data),
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    ip: options.ip,
  });
}

async function createLinkDirect(env, data, options = {}) {
  return handleShortLinkCreate(jsonRequest('/api/links', data, options), env, null, { lookupDns: false });
}

function uploadRequest(id, ownerToken, bytes, name, mime, options = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(bytes);
  const headers = {
    authorization: `Bearer ${ownerToken}`,
    'x-file-name': encodeURIComponent(name),
    'x-file-type': mime,
    'content-length': String(options.declaredLength ?? data.byteLength),
    ...(options.headers || {}),
  };
  return makeRequest(`/api/transfers/${id}/files`, { method: 'POST', body: data, headers, ip: options.ip });
}

async function createTransferDirect(env, data, options = {}) {
  const response = await call(env, '/api/transfers', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'content-type': 'application/json' },
    ip: options.ip || '198.51.100.20',
  });
  return { response, data: response.status === 201 ? await response.json() : await response.json() };
}

/* ------------------------------ Configuration ---------------------------- */

test('partage : configuration réelle, limites et indisponibilité sans stockage', async (t) => {
  const env = testEnv(t);
  const res = await call(env, '/api/share/config');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const config = await res.json();
  assert.equal(config.available, true);
  assert.equal(config.transfer.enabled, true);
  assert.equal(config.links.enabled, true);
  assert.equal(config.transfer.maxFiles, TRANSFER_LIMITS.maxFiles);
  assert.equal(config.transfer.maxFileBytes, 25 * 1024 * 1024);
  assert.equal(config.transfer.maxTotalBytes, 100 * 1024 * 1024);
  assert.deepEqual(config.transfer.expiryOptions, [3600, 86400, 604800, 2592000]);
  assert.equal(config.links.maxUrlLength, LINK_LIMITS.maxUrlLength);
  assert.equal(config.links.aliasMaxLength, LINK_LIMITS.aliasMaxLength);

  const noFiles = await call({ DB: env.DB, BOUSSOLE_DEV: '1' }, '/api/share/config');
  const noFilesConfig = await noFiles.json();
  assert.equal(noFilesConfig.transfer.enabled, false);
  assert.equal(noFilesConfig.links.enabled, true);

  const noDb = await call({}, '/api/share/config');
  assert.equal(noDb.status, 503);
  const noDbData = await noDb.json();
  assert.equal(noDbData.code, 'share_unavailable');
});

/* ----------------------------- Raccourcisseur ---------------------------- */

test('liens courts : création, alias, redirections, statistiques, désactivation et suppression', async (t) => {
  const env = testEnv(t);

  const createdRes = await createLinkDirect(env, { url: 'example.com/page?x=1', alias: 'Mon-Lien', expiresIn: 86400 });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  assert.equal(created.slug, 'mon-lien');
  assert.equal(created.targetUrl, 'https://example.com/page?x=1');
  assert.equal(created.shortUrl, `${ORIGIN}/s/mon-lien`);
  assert.ok(created.manageToken && created.manageToken.length >= 40);
  assert.equal('owner_hash' in created, false);

  const row = await env.DB.prepare('SELECT * FROM short_links WHERE id = ?').bind('mon-lien').first();
  assert.notEqual(row.owner_hash, created.manageToken);
  assert.equal(row.owner_hash.length, 64);

  // Redirection + statistiques : 3 clics, 2 visiteurs uniques, 2 pays.
  const click = (ip, country, ua = UA) => {
    const request = makeRequest('/s/mon-lien', { headers: { 'user-agent': ua }, ip, cf: { country } });
    return worker.fetch(request, env, { waitUntil() {} });
  };
  const first = await click('203.0.113.1', 'FR');
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('location'), 'https://example.com/page?x=1');
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await click('203.0.113.1', 'FR')).status, 302);
  assert.equal((await click('203.0.113.2', 'DE')).status, 302);
  // Un robot ne doit pas gonfler les statistiques.
  await click('203.0.113.3', 'FR', 'Mozilla/5.0 (compatible; Googlebot/2.1)');
  // HEAD ne compte pas non plus.
  const head = await worker.fetch(makeRequest('/s/mon-lien', { method: 'HEAD', ip: '203.0.113.4' }), env);
  assert.equal(head.status, 302);
  assert.equal(head.headers.get('location'), 'https://example.com/page?x=1');

  const unauth = await call(env, '/api/links/mon-lien');
  assert.equal(unauth.status, 401);
  const wrong = await call(env, '/api/links/mon-lien', { headers: { authorization: 'Bearer mauvais-jeton' } });
  assert.equal(wrong.status, 403);

  const dashboardRes = await call(env, '/api/links/mon-lien', { headers: { authorization: `Bearer ${created.manageToken}` } });
  assert.equal(dashboardRes.status, 200);
  const dashboard = await dashboardRes.json();
  assert.equal(dashboard.clicks, 3);
  assert.equal(dashboard.uniqueClicks, 2);
  assert.equal(dashboard.status, 'active');
  assert.equal(dashboard.daily.length, 30);
  assert.equal(dashboard.daily[29].clicks, 3);
  assert.ok(dashboard.lastClickAt > 0);
  assert.equal(dashboard.countries.reduce((sum, entry) => sum + entry.clicks, 0), 3);
  assert.deepEqual(dashboard.countries.map((entry) => entry.code).sort(), ['DE', 'FR']);
  assert.equal(dashboard.targetUrl, 'https://example.com/page?x=1');

  // Désactivation : page claire 410, puis réactivation.
  const disabledRes = await call(env, '/api/links/mon-lien', {
    method: 'PATCH',
    body: JSON.stringify({ action: 'disable' }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${created.manageToken}` },
  });
  assert.equal(disabledRes.status, 200);
  assert.equal((await disabledRes.json()).status, 'disabled');
  const disabledPage = await call(env, '/s/mon-lien');
  assert.equal(disabledPage.status, 410);
  const disabledHtml = await disabledPage.text();
  assert.ok(disabledHtml.includes('désactivé'));
  assert.ok(disabledHtml.includes('Partage et liens'));

  const enabledRes = await call(env, '/api/links/mon-lien', {
    method: 'PATCH',
    body: JSON.stringify({ action: 'enable' }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${created.manageToken}` },
  });
  assert.equal((await enabledRes.json()).status, 'active');
  assert.equal((await click('203.0.113.5', 'BE')).status, 302);

  // Suppression définitive : accès bloqué, statistiques purgées, alias réutilisable.
  const deletedRes = await call(env, '/api/links/mon-lien', {
    method: 'DELETE',
    headers: { authorization: `Bearer ${created.manageToken}` },
  });
  assert.equal(deletedRes.status, 200);
  assert.deepEqual(await deletedRes.json(), { deleted: true });
  assert.equal((await call(env, '/api/links/mon-lien', { headers: { authorization: `Bearer ${created.manageToken}` } })).status, 404);
  const missingPage = await call(env, '/s/mon-lien');
  assert.equal(missingPage.status, 404);
  assert.ok((await missingPage.text()).includes('introuvable ou supprimé'));
  for (const table of ['short_link_days', 'short_link_countries', 'short_link_visitors']) {
    const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE link_id = ?`).bind('mon-lien').first();
    assert.equal(Number(count.n), 0, `${table} doit être purgée`);
  }
  const again = await createLinkDirect(env, { url: 'https://example.org/', alias: 'mon-lien' });
  assert.equal(again.status, 201, 'un alias supprimé redevient disponible');
});

test('liens courts : empreintes visiteurs conservées 30 jours au maximum', async (t) => {
  const env = testEnv(t);
  const createdRes = await createLinkDirect(env, { url: 'https://example.com/long' });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  const hit = (ip) => worker.fetch(makeRequest(`/s/${created.slug}`, { headers: { 'user-agent': UA }, ip }), env, { waitUntil() {} });
  const dashboard = async () => (await call(env, `/api/links/${created.slug}`, {
    headers: { authorization: `Bearer ${created.manageToken}` },
  })).json();

  assert.equal((await hit('203.0.113.50')).status, 302);
  const oldTimestamp = Date.now() - 31 * 24 * 60 * 60 * 1000;
  await env.DB.prepare('INSERT INTO short_link_visitors (link_id, visitor_hash, first_seen_at) VALUES (?, ?, ?)')
    .bind(created.slug, 'empreinte-ancienne', oldTimestamp).run();
  assert.equal((await dashboard()).uniqueClicks, 1, 'une empreinte de plus de 30 jours n’est plus comptée');

  // Un nouveau clic purge les empreintes expirées de ce lien.
  assert.equal((await hit('203.0.113.51')).status, 302);
  const oldRow = await env.DB.prepare('SELECT visitor_hash FROM short_link_visitors WHERE link_id = ? AND visitor_hash = ?')
    .bind(created.slug, 'empreinte-ancienne').first();
  assert.equal(oldRow, null, 'empreinte de plus de 30 jours supprimée');
  assert.equal((await dashboard()).uniqueClicks, 2);

  // Le nettoyage périodique purge aussi les empreintes anciennes des liens sans trafic.
  await env.DB.prepare('INSERT INTO short_link_visitors (link_id, visitor_hash, first_seen_at) VALUES (?, ?, ?)')
    .bind(created.slug, 'empreinte-ancienne-2', oldTimestamp).run();
  await cleanupShareStorage(env, { now: Date.now() });
  const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM short_link_visitors WHERE visitor_hash LIKE 'empreinte-ancienne%'").first();
  assert.equal(Number(left.n), 0);

  const config = await (await call(env, '/api/share/config')).json();
  assert.equal(config.links.visitorRetentionDays, 30);
});

test('liens courts : expiration, page 410, réactivation refusée et nettoyage après 7 jours', async (t) => {
  const env = testEnv(t);
  const createdRes = await createLinkDirect(env, { url: 'https://example.com/expire', expiresIn: 3600 });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  const past = Date.now() - 60 * 1000;
  await env.DB.prepare('UPDATE short_links SET expires_at = ? WHERE id = ?').bind(past, created.slug).run();

  const page = await call(env, `/s/${created.slug}`);
  assert.equal(page.status, 410);
  const html = await page.text();
  assert.ok(html.includes('expiré'));
  assert.ok(html.includes('Ce lien court a expiré'));

  const dashboard = await (await call(env, `/api/links/${created.slug}`, {
    headers: { authorization: `Bearer ${created.manageToken}` },
  })).json();
  assert.equal(dashboard.status, 'expired');
  const enable = await call(env, `/api/links/${created.slug}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'enable' }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${created.manageToken}` },
  });
  assert.equal(enable.status, 409);
  assert.equal((await enable.json()).code, 'link_expired');

  await cleanupShareStorage(env, { now: Date.now() + 8 * 24 * 60 * 60 * 1000 });
  const after = await call(env, `/s/${created.slug}`);
  assert.equal(after.status, 404);
  const gone = await env.DB.prepare('SELECT id FROM short_links WHERE id = ?').bind(created.slug).first();
  assert.equal(gone, null);
});

test('liens courts : validations d’URL, alias, doublons et filtrage DNS / Safe Browsing', async (t) => {
  const env = testEnv(t);
  const badUrls = [
    ['', 'empty_url'],
    ['javascript:alert(1)', 'invalid_scheme'],
    ['ftp://example.com/fichier', 'invalid_scheme'],
    ['https://user:pass@example.com/', 'credentials_url'],
    ['http://127.0.0.1/', 'private_url'],
    ['http://8.8.8.8/', 'ip_url_blocked'],
    ['http://192.168.1.10/', 'private_url'],
    ['http://localhost/', 'private_url'],
    ['https://intranet/', 'private_url'],
    ['https://bit.ly/abc123', 'shortener_url'],
    ['https://example.com/setup.exe', 'unsafe_file_url'],
    ['https://example.com:8080/page', 'invalid_port'],
    ['https://boussole.freebuff.site/page', 'self_url'],
    ['https://exa mple.com/', 'invalid_url'],
    [`https://example.com/${'a'.repeat(2100)}`, 'url_too_long'],
  ];
  for (const [url, code] of badUrls) {
    const response = await createLinkDirect(env, { url }, { ip: `198.51.100.${Math.floor(Math.random() * 200) + 1}` });
    assert.equal(response.status, 400, `${url || '(vide)'} doit être refusé`);
    assert.equal((await response.json()).code, code, `${url || '(vide)'} → ${code}`);
  }

  const badAliases = [
    ['ab', 'invalid_alias'],
    ['-abc', 'invalid_alias'],
    ['abc-', 'invalid_alias'],
    ['a--b', 'invalid_alias'],
    ['a_b', 'invalid_alias'],
    ['api', 'invalid_alias'],
    ['a'.repeat(33), 'invalid_alias'],
  ];
  for (const [alias, code] of badAliases) {
    const response = await createLinkDirect(env, { url: 'https://example.com/', alias }, { ip: '198.51.100.11' });
    assert.equal(response.status, 400, `alias ${alias}`);
    assert.equal((await response.json()).code, code);
  }

  const first = await createLinkDirect(env, { url: 'https://example.com/1', alias: 'unique-alias' }, { ip: '198.51.100.12' });
  assert.equal(first.status, 201);
  const duplicate = await createLinkDirect(env, { url: 'https://example.com/2', alias: 'unique-alias' }, { ip: '198.51.100.12' });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).code, 'alias_taken');

  const badExpiry = await createLinkDirect(env, { url: 'https://example.com/3', expiresIn: 12345 }, { ip: '198.51.100.12' });
  assert.equal(badExpiry.status, 400);
  assert.equal((await badExpiry.json()).code, 'invalid_expiry');

  // DNS malveillant simulé (Cloudflare 1.1.1.2 renvoie 0.0.0.0).
  const blocked = await validateShortTarget('https://site-malveilleux.com/page', {
    lookupDns: true,
    fetchImpl: async () => new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: '0.0.0.0' }] }), { status: 200 }),
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'unsafe_url');

  // Domaine inexistant.
  const nxdomain = await validateShortTarget('https://inexistant.example', {
    lookupDns: true,
    fetchImpl: async () => new Response(JSON.stringify({ Status: 3 }), { status: 200 }),
  });
  assert.equal(nxdomain.ok, false);
  assert.equal(nxdomain.code, 'domain_not_found');

  // Panne DNS : on continue avec les filtres locaux.
  const offline = await validateShortTarget('https://example.com/ok', {
    lookupDns: true,
    fetchImpl: async () => { throw new Error('réseau indisponible'); },
  });
  assert.equal(offline.ok, true);
  assert.equal(offline.url, 'https://example.com/ok');

  // Safe Browsing facultatif : bloqué seulement si un secret est fourni et qu’une correspondance existe.
  const calls = [];
  const sbFetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('security.cloudflare-dns.com')) {
      return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ matches: [{ threatType: 'SOCIAL_ENGINEERING' }] }), { status: 200 });
  };
  const safe = await validateShortTarget('https://example.com/hameconnage', {
    lookupDns: true, fetchImpl: sbFetch, safeBrowsingKey: '',
  });
  assert.equal(safe.ok, true);
  assert.equal(calls.some((url) => url.includes('safebrowsing')), false);
  const unsafe = await validateShortTarget('https://example.com/hameconnage', {
    lookupDns: true, fetchImpl: sbFetch, safeBrowsingKey: 'cle-test',
  });
  assert.equal(unsafe.ok, false);
  assert.equal(unsafe.code, 'unsafe_url');
  assert.equal(calls.some((url) => url.includes('key=cle-test')), true);
});

test('liens courts : limite de débit et refus des requêtes d’une autre origine', async (t) => {
  const env = testEnv(t);
  const ip = '198.51.100.99';
  for (let i = 0; i < LINK_LIMITS.maxPerHour; i += 1) {
    const response = await createLinkDirect(env, { url: `https://example.com/${i}` }, { ip });
    assert.equal(response.status, 201, `création ${i + 1}`);
  }
  const limited = await createLinkDirect(env, { url: 'https://example.com/trop' }, { ip });
  assert.equal(limited.status, 429);
  const data = await limited.json();
  assert.equal(data.code, 'rate_limited');
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const other = await createLinkDirect(env, { url: 'https://example.com/autre' }, { ip: '198.51.100.100' });
  assert.equal(other.status, 201, 'une autre IP n’est pas bloquée');

  const cross = await call(env, '/api/links', {
    method: 'POST',
    body: JSON.stringify({ url: 'https://example.com/' }),
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    ip: '198.51.100.101',
  });
  assert.equal(cross.status, 403);
  assert.equal((await cross.json()).code, 'forbidden');

  const honeypot = await createLinkDirect(env, { url: 'https://example.com/', hp: 'je-suis-un-robot' }, { ip: '198.51.100.102' });
  assert.equal(honeypot.status, 400);
  assert.equal((await honeypot.json()).code, 'spam_detected');
});

/* ----------------------------- File Transfer ----------------------------- */

async function uploadFile(env, id, token, bytes, name, mime, options = {}) {
  return worker.fetch(uploadRequest(id, token, bytes, name, mime, options), env);
}

test('transferts : envoi réel, progression des limites, ZIP, mot de passe, téléchargements et suppression', async (t) => {
  const env = testEnv(t);
  const created = await createTransferDirect(env, { expiresIn: 86400, password: 'secret123' });
  assert.equal(created.response.status, 201);
  const { id, ownerToken, expiresAt, passwordProtected, limits } = created.data;
  assert.equal(passwordProtected, true);
  assert.ok(expiresAt > Date.now() + 86000 * 1000);
  assert.equal(limits.maxFiles, 5);
  assert.deepEqual(Object.keys(created.data).sort(), ['createdAt', 'expiresAt', 'id', 'limits', 'ownerToken', 'passwordProtected']);

  const dbRow = await env.DB.prepare('SELECT * FROM transfers WHERE id = ?').bind(id).first();
  assert.ok(dbRow.password_hash.startsWith('100000$'));
  assert.equal(JSON.stringify(dbRow).includes('secret123'), false, 'mot de passe jamais stocké en clair');
  assert.notEqual(dbRow.owner_hash, ownerToken);

  // Envoi de 3 fichiers, dont un nom en double et un nom Unicode.
  const pdfBytes = new TextEncoder().encode('%PDF-1.4\nContenu de test Boussole\n%%EOF\n');
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
  const r1 = await uploadFile(env, id, ownerToken, pdfBytes, 'Rapport final.pdf', 'application/pdf');
  assert.equal(r1.status, 201);
  const f1 = (await r1.json()).file;
  assert.equal(f1.name, 'Rapport final.pdf');
  assert.equal(f1.size, pdfBytes.byteLength);
  assert.equal(f1.mime, 'application/pdf');

  const r2 = await uploadFile(env, id, ownerToken, pngBytes, 'photo été.png', 'image/png');
  assert.equal(r2.status, 201);
  const f2 = (await r2.json()).file;
  assert.equal(f2.name, 'photo été.png');

  const r3 = await uploadFile(env, id, ownerToken, pdfBytes, 'Rapport final.pdf', 'application/pdf');
  assert.equal(r3.status, 201);
  const f3 = (await r3.json()).file;

  // Fichier vide accepté.
  const empty = await uploadFile(env, id, ownerToken, new Uint8Array(0), 'vide.txt', 'text/plain');
  assert.equal(empty.status, 201);
  assert.equal((await empty.json()).file.size, 0);

  // Sixième fichier refusé par la limite réelle.
  await uploadFile(env, id, ownerToken, 'a', 'quatre.txt', 'text/plain');
  const sixth = await uploadFile(env, id, ownerToken, 'b', 'six.txt', 'text/plain');
  assert.equal(sixth.status, 400);
  assert.equal((await sixth.json()).code, 'too_many_files');

  // Le transfert n'est pas accessible tant qu'il n'est pas finalisé.
  const earlyPage = await call(env, `/t/${id}`);
  assert.equal(earlyPage.status, 404);
  const earlyComplete = await call(env, `/api/transfers/${id}/complete`, { method: 'POST' });
  assert.equal(earlyComplete.status, 401);

  const wrongComplete = await call(env, `/api/transfers/${id}/complete`, {
    method: 'POST', headers: { authorization: 'Bearer mauvais-jeton' },
  });
  assert.equal(wrongComplete.status, 403);

  const complete = await call(env, `/api/transfers/${id}/complete`, {
    method: 'POST', headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(complete.status, 200);
  const summary = await complete.json();
  assert.equal(summary.shareUrl, `${ORIGIN}/t/${id}`);
  assert.equal(summary.fileCount, 5);
  assert.equal(summary.totalSize, pdfBytes.byteLength * 2 + pngBytes.byteLength + 1);
  assert.equal(summary.passwordProtected, true);
  const completeAgain = await call(env, `/api/transfers/${id}/complete`, {
    method: 'POST', headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(completeAgain.status, 200);

  // Page protégée par mot de passe, API 401, téléchargement redirigé vers la page.
  const lockedPage = await call(env, `/t/${id}`);
  assert.equal(lockedPage.status, 200);
  const lockedHtml = await lockedPage.text();
  assert.ok(lockedHtml.includes('protégé par mot de passe'));
  assert.ok(lockedHtml.includes('unlock-form'));
  assert.ok(lockedHtml.includes('Rapport final') === false, 'les noms de fichiers restent cachés avant déverrouillage');

  const lockedMeta = await call(env, `/api/transfers/${id}`);
  assert.equal(lockedMeta.status, 401);
  const lockedMetaData = await lockedMeta.json();
  assert.equal(lockedMetaData.code, 'password_required');
  assert.equal('files' in lockedMetaData, false);

  const lockedFile = await call(env, `/api/transfers/${id}/files/${f1.id}`);
  assert.equal(lockedFile.status, 302);
  assert.equal(lockedFile.headers.get('location'), `/t/${id}`);
  const lockedZip = await call(env, `/api/transfers/${id}/zip`);
  assert.equal(lockedZip.status, 302);

  const wrongUnlock = await call(env, `/api/transfers/${id}/unlock`, {
    method: 'POST', body: JSON.stringify({ password: 'mauvais' }), headers: { 'content-type': 'application/json' },
  });
  assert.equal(wrongUnlock.status, 401);
  assert.equal((await wrongUnlock.json()).code, 'invalid_password');

  const unlock = await call(env, `/api/transfers/${id}/unlock`, {
    method: 'POST', body: JSON.stringify({ password: 'secret123' }), headers: { 'content-type': 'application/json' },
  });
  assert.equal(unlock.status, 200);
  const setCookie = unlock.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.startsWith(`boussole_transfer_${id}=`));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('SameSite=Lax'));
  assert.ok(setCookie.includes('Path=/'));
  assert.ok(setCookie.includes('Secure'));
  const cookie = setCookie.split(';')[0];
  const badCookie = `${cookie}x`;
  assert.equal((await call(env, `/api/transfers/${id}`, { headers: { cookie: badCookie } })).status, 401, 'cookie altéré refusé');

  // Métadonnées après déverrouillage.
  const metaRes = await call(env, `/api/transfers/${id}`, { headers: { cookie } });
  assert.equal(metaRes.status, 200);
  const meta = await metaRes.json();
  assert.equal(meta.fileCount, 5);
  assert.deepEqual(meta.files.map((file) => file.name), ['Rapport final.pdf', 'photo été.png', 'Rapport final.pdf', 'vide.txt', 'quatre.txt']);
  assert.equal(JSON.stringify(meta).includes('r2_key'), false);

  // Page destinataire avec la liste des fichiers.
  const openPage = await call(env, `/t/${id}`, { headers: { cookie } });
  assert.equal(openPage.status, 200);
  const openHtml = await openPage.text();
  assert.ok(openHtml.includes('Votre transfert est prêt'));
  assert.ok(openHtml.includes('Tout télécharger en ZIP'));
  assert.ok(openHtml.includes('Rapport final.pdf'));
  assert.ok(openHtml.includes(`/api/transfers/${id}/files/${f1.id}`));

  // Téléchargement individuel réel.
  const dl = await call(env, `/api/transfers/${id}/files/${f1.id}`, { headers: { cookie } });
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/pdf');
  assert.equal(dl.headers.get('content-length'), String(pdfBytes.byteLength));
  assert.ok(dl.headers.get('content-disposition').startsWith('attachment;'));
  assert.ok(dl.headers.get('content-disposition').includes("filename*=UTF-8''Rapport%20final.pdf"));
  assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(dl.headers.get('content-security-policy').includes('sandbox'));
  assert.deepEqual(new Uint8Array(await dl.arrayBuffer()), pdfBytes);

  const dlUnicode = await call(env, `/api/transfers/${id}/files/${f2.id}`, { headers: { cookie } });
  assert.equal(dlUnicode.status, 200);
  assert.ok(dlUnicode.headers.get('content-disposition').includes("filename*=UTF-8''photo%20%C3%A9t%C3%A9.png"));
  assert.deepEqual(new Uint8Array(await dlUnicode.arrayBuffer()), pngBytes);

  // Téléchargement groupé ZIP : vérification avec fflate.
  const zipRes = await call(env, `/api/transfers/${id}/zip`, { headers: { cookie } });
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get('content-type'), 'application/zip');
  const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
  assert.equal(Number(zipRes.headers.get('content-length')), zipBytes.byteLength);
  const unzipped = unzipSync(zipBytes);
  assert.deepEqual(Object.keys(unzipped).sort(), ['Rapport final (2).pdf', 'Rapport final.pdf', 'photo été.png', 'quatre.txt', 'vide.txt'].sort());
  assert.equal(strFromU8(unzipped['Rapport final.pdf']), strFromU8(pdfBytes));
  assert.equal(strFromU8(unzipped['Rapport final (2).pdf']), strFromU8(pdfBytes));
  assert.deepEqual(unzipped['photo été.png'], pngBytes);
  assert.equal(unzipped['vide.txt'].byteLength, 0);
  assert.equal(unzipped['quatre.txt'].byteLength, 1);

  // Statut propriétaire et compteur de téléchargements (2 fichiers + 1 ZIP = 3).
  const statusRes = await call(env, `/api/transfers/${id}/status`, { headers: { authorization: `Bearer ${ownerToken}` } });
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json();
  assert.equal(status.status, 'ready');
  assert.equal(status.downloads, 3);
  assert.ok(status.lastDownloadAt > 0);
  assert.equal(status.shareUrl, `${ORIGIN}/t/${id}`);
  assert.equal(status.files.length, 5);

  // Suppression : jeton requis, fichiers R2 effacés, page claire 410.
  assert.equal((await call(env, `/api/transfers/${id}`, { method: 'DELETE' })).status, 401);
  assert.equal((await call(env, `/api/transfers/${id}`, { method: 'DELETE', headers: { authorization: 'Bearer mauvais' } })).status, 403);
  const deleteRes = await call(env, `/api/transfers/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ownerToken}` } });
  assert.equal(deleteRes.status, 200);
  assert.deepEqual(await deleteRes.json(), { deleted: true });
  assert.equal((await call(env, `/api/transfers/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ownerToken}` } })).status, 200);
  const filesLeft = await env.DB.prepare('SELECT COUNT(*) AS n FROM transfer_files WHERE transfer_id = ?').bind(id).first();
  assert.equal(Number(filesLeft.n), 0);
  const deletedPage = await call(env, `/t/${id}`);
  assert.equal(deletedPage.status, 410);
  const deletedHtml = await deletedPage.text();
  assert.ok(deletedHtml.includes('Ce transfert a été supprimé'));
  const deletedMeta = await call(env, `/api/transfers/${id}`);
  assert.equal(deletedMeta.status, 410);
  assert.equal((await deletedMeta.json()).code, 'transfer_deleted');
  const deletedDl = await call(env, `/api/transfers/${id}/files/${f1.id}`, { headers: { cookie } });
  assert.equal(deletedDl.status, 410);
  assert.equal((await call(env, `/api/transfers/${id}/zip`, { headers: { cookie } })).status, 410);
  const orphanObjects = [];
  for (let i = 0; i < 5; i += 1) {
    // Les clés R2 étaient stockées sous transfers/<id>/<uuid> : le dossier ne doit plus exister.
    orphanObjects.push(await env.FILES.head(`transfers/${id}/${f1.id}`));
  }
  assert.ok(orphanObjects.every((entry) => entry === null));
});

test('transferts : un cookie de déverrouillage indépendant par transfert protégé', async (t) => {
  const env = testEnv(t);
  const setup = async (ip, name, password) => {
    const created = await createTransferDirect(env, { expiresIn: 3600, password }, { ip });
    assert.equal(created.response.status, 201);
    const { id, ownerToken } = created.data;
    assert.equal((await uploadFile(env, id, ownerToken, `contenu ${name}`, name, 'text/plain', { ip })).status, 201);
    const complete = await call(env, `/api/transfers/${id}/complete`, {
      method: 'POST', headers: { authorization: `Bearer ${ownerToken}` }, ip,
    });
    assert.equal(complete.status, 200);
    const unlock = await call(env, `/api/transfers/${id}/unlock`, {
      method: 'POST', body: JSON.stringify({ password }), headers: { 'content-type': 'application/json' }, ip,
    });
    assert.equal(unlock.status, 200);
    const setCookie = unlock.headers.get('set-cookie');
    assert.ok(setCookie.startsWith(`boussole_transfer_${id}=`));
    return { id, cookie: setCookie.split(';')[0], ip };
  };
  const a = await setup('198.51.100.70', 'a.txt', 'motdepasseA');
  const b = await setup('198.51.100.71', 'b.txt', 'motdepasseB');
  assert.notEqual(a.cookie.split('=')[0], b.cookie.split('=')[0]);
  const both = `${a.cookie}; ${b.cookie}`;
  for (const [own, other] of [[a, b], [b, a]]) {
    const page = await call(env, `/t/${own.id}`, { headers: { cookie: both }, ip: own.ip });
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('Votre transfert est prêt'), 'chaque transfert reste accessible avec les deux cookies');
    const meta = await call(env, `/api/transfers/${own.id}`, { headers: { cookie: both }, ip: own.ip });
    assert.equal(meta.status, 200);
    const denied = await call(env, `/t/${own.id}`, { headers: { cookie: other.cookie }, ip: own.ip });
    assert.equal(denied.status, 200);
    assert.ok((await denied.text()).includes('protégé par mot de passe'), 'le cookie d’un autre transfert n’ouvre pas celui-ci');
  }
});

test('transferts : validations, limites de taille, origine, sans mot de passe et nom XSS neutralisé', async (t) => {
  const env = testEnv(t);

  const emptyComplete = await createTransferDirect(env, { expiresIn: 3600 });
  const emptyCompleteRes = await call(env, `/api/transfers/${emptyComplete.data.id}/complete`, {
    method: 'POST', headers: { authorization: `Bearer ${emptyComplete.data.ownerToken}` },
  });
  assert.equal(emptyCompleteRes.status, 400);
  assert.equal((await emptyCompleteRes.json()).code, 'no_files');

  const tooLongPassword = await createTransferDirect(env, { expiresIn: 3600, password: 'a'.repeat(65) });
  assert.equal(tooLongPassword.response.status, 400);
  assert.equal((await tooLongPassword.data).code, 'invalid_password');
  const shortPassword = await createTransferDirect(env, { expiresIn: 3600, password: '123' });
  assert.equal(shortPassword.response.status, 400);
  const badExpiry = await createTransferDirect(env, { expiresIn: 42 });
  assert.equal(badExpiry.response.status, 400);
  assert.equal((await badExpiry.data).code, 'invalid_expiry');

  const cross = await call(env, '/api/transfers', {
    method: 'POST', body: JSON.stringify({ expiresIn: 3600 }),
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(cross.status, 403);

  const created = await createTransferDirect(env, { expiresIn: 3600 });
  assert.equal(created.response.status, 201);
  const { id, ownerToken } = created.data;

  // Content-Length manquant puis dépassement de taille.
  const noLength = await worker.fetch(makeRequest(`/api/transfers/${id}/files`, {
    method: 'POST', body: new Uint8Array([1, 2, 3]),
    headers: { authorization: `Bearer ${ownerToken}`, 'x-file-name': encodeURIComponent('a.txt') },
  }), env);
  assert.equal(noLength.status, 411);

  const tooBig = await worker.fetch(uploadRequest(id, ownerToken, new Uint8Array([1]), 'geant.bin', 'application/octet-stream', {
    declaredLength: TRANSFER_LIMITS.maxFileBytes + 1,
  }), env);
  assert.equal(tooBig.status, 413);
  assert.equal((await tooBig.json()).code, 'file_too_large');
  const countAfter = await env.DB.prepare('SELECT file_count, total_size FROM transfers WHERE id = ?').bind(id).first();
  assert.equal(Number(countAfter.file_count), 0, 'aucune réservation ne reste après un refus');

  const exe = await uploadFile(env, id, ownerToken, 'MZ...', 'virus.exe', 'application/octet-stream');
  assert.equal(exe.status, 415);
  assert.equal((await exe.json()).code, 'unsupported_file_type');

  const wrongToken = await worker.fetch(uploadRequest(id, 'mauvais-jeton', 'abc', 'a.txt', 'text/plain'), env);
  assert.equal(wrongToken.status, 403);

  // Taille totale : on simule un transfert déjà presque plein.
  await env.DB.prepare('UPDATE transfers SET total_size = ? WHERE id = ?')
    .bind(TRANSFER_LIMITS.maxTotalBytes - 4, id).run();
  const tooTotal = await uploadFile(env, id, ownerToken, '12345', 'cinq.txt', 'text/plain');
  assert.equal(tooTotal.status, 413);
  assert.equal((await tooTotal.json()).code, 'total_too_large');
  await env.DB.prepare('UPDATE transfers SET total_size = 0 WHERE id = ?').bind(id).run();

  // Nom de fichier dangereux pour le HTML : nettoyé puis échappé côté page.
  const htmlName = '<img src=x onerror=alert(1)>.txt';
  const uploaded = await uploadFile(env, id, ownerToken, 'bonjour', htmlName, 'text/plain');
  assert.equal(uploaded.status, 201);
  const file = (await uploaded.json()).file;
  assert.equal(file.name.includes('<'), false);
  assert.equal(file.name.includes('>'), false);

  const complete = await call(env, `/api/transfers/${id}/complete`, {
    method: 'POST', headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(complete.status, 200);
  assert.equal((await complete.json()).passwordProtected, false);

  const page = await call(env, `/t/${id}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.equal(html.includes('<img src=x'), false, 'le nom de fichier ne doit jamais être interprété comme HTML');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;.txt') || html.includes('_img src=x onerror=alert(1)_.txt'));
  assert.equal(html.includes('unlock-form'), false);

  // Sans mot de passe, l'API et le téléchargement direct fonctionnent sans cookie.
  const meta = await call(env, `/api/transfers/${id}`);
  assert.equal(meta.status, 200);
  const metaData = await meta.json();
  assert.equal(metaData.passwordProtected, false);
  assert.equal(metaData.files[0].id, file.id);
  const dl = await call(env, `/api/transfers/${id}/files/${file.id}`);
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'bonjour');
  const head = await call(env, `/api/transfers/${id}/files/${file.id}`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '7');
  assert.equal((await head.text()).length, 0);

  // Fichier inexistant ou identifiant inconnu.
  const missingFile = await call(env, `/api/transfers/${id}/files/00000000-0000-0000-0000-000000000000`);
  assert.equal(missingFile.status, 404);
  assert.ok((await missingFile.text()).includes('Ce fichier n’est plus disponible'));
  const missingTransfer = await call(env, `/t/AAAAAAAAAAAAAAAAAAAAAA`);
  assert.equal(missingTransfer.status, 404);
  assert.ok((await missingTransfer.text()).includes('Transfert introuvable'));

  // La limite globale de stockage est appliquée avant l'envoi (sur un transfert encore ouvert).
  const open = await createTransferDirect(env, { expiresIn: 3600 }, { ip: '198.51.100.45' });
  assert.equal(open.response.status, 201);
  await env.DB.prepare('UPDATE transfers SET total_size = ? WHERE id = ?')
    .bind(TRANSFER_LIMITS.storageSoftLimitBytes, open.data.id).run();
  const full = await uploadFile(env, open.data.id, open.data.ownerToken, 'x', 'plein.txt', 'text/plain');
  assert.equal(full.status, 507);
  assert.equal((await full.json()).code, 'storage_full');
});

test('transferts : expiration, page 410, nettoyage R2 automatique et tombstone après 30 jours', async (t) => {
  const env = testEnv(t);
  const created = await createTransferDirect(env, { expiresIn: 3600 });
  const { id, ownerToken } = created.data;
  const uploaded = await uploadFile(env, id, ownerToken, 'contenu expiré', 'note.txt', 'text/plain');
  const file = (await uploaded.json()).file;
  assert.equal((await call(env, `/api/transfers/${id}/complete`, { method: 'POST', headers: { authorization: `Bearer ${ownerToken}` } })).status, 200);

  const key = `transfers/${id}/${file.id}`;
  assert.ok(await env.FILES.head(key), 'objet présent dans R2 avant expiration');
  const past = Date.now() - 1000;
  await env.DB.prepare('UPDATE transfers SET expires_at = ?, created_at = ? WHERE id = ?').bind(past, past - 3600000, id).run();

  const page = await call(env, `/t/${id}`);
  assert.equal(page.status, 410);
  const html = await page.text();
  assert.ok(html.includes('Ce lien de transfert a expiré'));
  const meta = await call(env, `/api/transfers/${id}`);
  assert.equal(meta.status, 410);
  const metaData = await meta.json();
  assert.equal(metaData.code, 'transfer_expired');
  assert.ok(metaData.expiresAt > 0);
  assert.equal((await call(env, `/api/transfers/${id}/files/${file.id}`)).status, 410);
  assert.equal((await call(env, `/api/transfers/${id}/zip`)).status, 410);
  const unlock = await call(env, `/api/transfers/${id}/unlock`, {
    method: 'POST', body: JSON.stringify({ password: 'x' }), headers: { 'content-type': 'application/json' },
  });
  assert.equal(unlock.status, 410);

  const now = Date.now();
  const stats = await cleanupShareStorage(env, { now });
  assert.ok(stats.purged >= 1);
  assert.ok(stats.files >= 1);
  assert.equal(await env.FILES.head(key), null, 'objet R2 supprimé par le nettoyage');
  const filesLeft = await env.DB.prepare('SELECT COUNT(*) AS n FROM transfer_files WHERE transfer_id = ?').bind(id).first();
  assert.equal(Number(filesLeft.n), 0);
  const tombstone = await env.DB.prepare('SELECT status FROM transfers WHERE id = ?').bind(id).first();
  assert.equal(tombstone.status, 'expired');

  // Le tombstone reste 30 jours pour afficher un message clair, puis disparaît.
  const stillPage = await call(env, `/t/${id}`);
  assert.equal(stillPage.status, 410);
  await cleanupShareStorage(env, { now: now + TRANSFER_LIMITS.tombstoneMs + 1000 });
  const removed = await env.DB.prepare('SELECT id FROM transfers WHERE id = ?').bind(id).first();
  assert.equal(removed, null);
  const gonePage = await call(env, `/t/${id}`);
  assert.equal(gonePage.status, 404);
  assert.ok((await gonePage.text()).includes('Transfert introuvable'));

  // Un transfert jamais finalisé est nettoyé après 1 heure.
  const stale = await createTransferDirect(env, { expiresIn: 86400 }, { ip: '198.51.100.44' });
  const staleId = stale.data.id;
  await cleanupShareStorage(env, { now: Date.now() + TRANSFER_LIMITS.uploadingTtlMs + 5 * 60 * 1000 });
  const stalePage = await call(env, `/t/${staleId}`);
  assert.equal(stalePage.status, 410, 'un transfert non finalisé depuis plus d’une heure est expiré');
});

test('transferts : limitation des essais de mot de passe', async (t) => {
  const env = testEnv(t);
  const created = await createTransferDirect(env, { expiresIn: 3600, password: 'bonmotdepasse' }, { ip: '198.51.100.60' });
  const { id, ownerToken } = created.data;
  const up = await uploadFile(env, id, ownerToken, 'ok', 'a.txt', 'text/plain', { ip: '198.51.100.60' });
  assert.equal(up.status, 201);
  await call(env, `/api/transfers/${id}/complete`, { method: 'POST', headers: { authorization: `Bearer ${ownerToken}` }, ip: '198.51.100.60' });

  for (let i = 0; i < 8; i += 1) {
    const attempt = await call(env, `/api/transfers/${id}/unlock`, {
      method: 'POST', body: JSON.stringify({ password: `faux-${i}` }), headers: { 'content-type': 'application/json' }, ip: '198.51.100.61',
    });
    assert.equal(attempt.status, 401, `essai ${i + 1}`);
  }
  const blocked = await call(env, `/api/transfers/${id}/unlock`, {
    method: 'POST', body: JSON.stringify({ password: 'bonmotdepasse' }), headers: { 'content-type': 'application/json' }, ip: '198.51.100.61',
  });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'rate_limited');
  const otherIp = await call(env, `/api/transfers/${id}/unlock`, {
    method: 'POST', body: JSON.stringify({ password: 'bonmotdepasse' }), headers: { 'content-type': 'application/json' }, ip: '198.51.100.62',
  });
  assert.equal(otherIp.status, 200);
});

test('transferts : limite de création de transferts par connexion', async (t) => {
  const env = testEnv(t);
  const ip = '198.51.100.70';
  for (let i = 0; i < 6; i += 1) {
    const result = await createTransferDirect(env, { expiresIn: 3600 }, { ip });
    assert.equal(result.response.status, 201, `transfert ${i + 1}`);
  }
  const limited = await createTransferDirect(env, { expiresIn: 3600 }, { ip });
  assert.equal(limited.response.status, 429);
  assert.equal((await limited.data).code, 'rate_limited');
});
