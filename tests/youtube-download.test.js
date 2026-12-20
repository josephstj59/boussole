import test from 'node:test';
import assert from 'node:assert/strict';
import { handleYoutube, YTDL_LIMITS, YOUTUBE_API_HOST } from '../media/youtube.js';
import worker from '../worker.js';

const KEY = 'rapid-test-key-123';
const ENV = { RAPIDAPI_KEY: KEY };
const JOB_ID = 'v2_stream_abc12345';
const PROGRESS_URL = `https://p.savenow.to/api/progress?id=${JOB_ID}`;
const VIDEO_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const call = async (path, { method = 'GET', body, rawBody, env = ENV, headers = {}, fetchImpl, extra = {} } = {}) => {
  const hasBody = body !== undefined || rawBody !== undefined;
  const request = new Request(`https://boussole.example${path}`, {
    method,
    headers: { ...(hasBody ? { 'content-type': 'application/json' } : {}), ...headers },
    body: rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined),
  });
  return handleYoutube(request, env, {}, new URL(request.url), {
    fetchImpl,
    sleep: async () => {},
    now: () => 1_000_000,
    pollBudgetMs: 0,
    pollIntervalMs: 0,
    ...extra,
  });
};

const startResponse = (overrides = {}) => json({
  success: true,
  id: JOB_ID,
  title: 'Vidéo de test',
  info: { image: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' },
  progress_url: PROGRESS_URL,
  ...overrides,
});

const readyProgress = () => json({
  success: 1, progress: 1000, text: 'Finished', download_url: 'https://cdn.example.test/fichier.mp3',
});

test('YouTube : configuration publique sans exposer la clé', async () => {
  const configured = await call('/api/youtube/config');
  assert.equal(configured.status, 200);
  const body = await configured.json();
  assert.equal(body.configured, true);
  assert.deepEqual(body.mp3Bitrates, [128, 192, 256, 320]);
  assert.deepEqual(body.mp4Qualities, ['360', '480', '720', '1080']);
  assert.equal(body.defaultBitrate, 320);
  assert.equal(body.defaultQuality, '720');
  assert.equal(JSON.stringify(body).includes(KEY), false, 'la clé n’est jamais publiée');

  const missing = await call('/api/youtube/config', { env: {} });
  assert.deepEqual(await missing.json(), { configured: false });

  const head = await call('/api/youtube/config', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const wrongMethod = await call('/api/youtube/config', { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'GET, HEAD');
});

test('YouTube : service non configuré, méthode et même origine', async () => {
  const notConfigured = await call('/api/youtube/download', {
    method: 'POST', body: { url: VIDEO_URL, format: 'mp3' }, env: {},
  });
  assert.equal(notConfigured.status, 503);
  assert.equal((await notConfigured.json()).code, 'youtube_not_configured');

  const wrongMethod = await call('/api/youtube/download');
  assert.equal(wrongMethod.status, 405);

  const crossSite = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    headers: { 'sec-fetch-site': 'cross-site' },
    fetchImpl: async () => { throw new Error('ne doit pas être appelé'); },
  });
  assert.equal(crossSite.status, 403);
  assert.equal((await crossSite.json()).code, 'forbidden');

  const foreignOrigin = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    headers: { origin: 'https://autre-site.example' },
    fetchImpl: async () => { throw new Error('ne doit pas être appelé'); },
  });
  assert.equal(foreignOrigin.status, 403);
});

test('YouTube : validation du lien et des formats', async () => {
  const noFetch = async () => { throw new Error('ne doit pas être appelé'); };
  for (const url of ['', 'pas une url', 'https://vimeo.com/123456', 'https://www.youtube.com/watch?v=court', 'https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ']) {
    const response = await call('/api/youtube/download', { method: 'POST', body: { url, format: 'mp3' }, fetchImpl: noFetch });
    assert.equal(response.status, 400, `lien refusé : ${url}`);
    assert.equal((await response.json()).code, 'invalid_request');
  }
  const cases = [
    { url: VIDEO_URL, format: 'avi' },
    { url: VIDEO_URL, format: 'mp3', bitrate: 999 },
    { url: VIDEO_URL, format: 'mp4', quality: '4k' },
  ];
  for (const body of cases) {
    const response = await call('/api/youtube/download', { method: 'POST', body, fetchImpl: noFetch });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  const badJson = await call('/api/youtube/download', { method: 'POST', rawBody: '{pas du json', fetchImpl: noFetch });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).code, 'invalid_json');

  const tooBig = await call('/api/youtube/download', {
    method: 'POST', rawBody: 'x'.repeat(YTDL_LIMITS.maxBodyBytes + 10), fetchImpl: noFetch,
  });
  assert.equal(tooBig.status, 413);
  assert.equal((await tooBig.json()).code, 'payload_too_large');

  const declaredTooBig = await call('/api/youtube/download', {
    method: 'POST', rawBody: '{}', headers: { 'content-length': '99999' }, fetchImpl: noFetch,
  });
  assert.equal(declaredTooBig.status, 413, 'en-tête Content-Length refusé avant lecture');

  const slash = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: 'https://www.youtube.com/watch/?v=dQw4w9WgXcQ', format: 'mp3' },
    fetchImpl: async (url) => (String(url).includes('/ajax/download.php') ? startResponse() : readyProgress()),
  });
  assert.equal(slash.status, 200, 'lien /watch/?v= accepté');
});

test('YouTube : MP3 320 kbps — démarrage, suivi et lien direct', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });
    if (String(url).startsWith(`https://${YOUTUBE_API_HOST}/ajax/download.php`)) return startResponse();
    if (String(url) === PROGRESS_URL) return readyProgress();
    throw new Error(`URL inattendue : ${url}`);
  };
  const response = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: 'https://youtu.be/dQw4w9WgXcQ?t=42', format: 'mp3' },
    fetchImpl,
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.status, 'ready');
  assert.equal(data.id, JOB_ID);
  assert.equal(data.title, 'Vidéo de test');
  assert.equal(data.thumbnail, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(data.format, 'mp3');
  assert.equal(data.quality, '320');
  assert.equal(data.downloadUrl, 'https://cdn.example.test/fichier.mp3');

  assert.equal(calls.length, 2);
  const started = new URL(calls[0].url);
  assert.equal(started.origin + started.pathname, `https://${YOUTUBE_API_HOST}/ajax/download.php`);
  assert.equal(started.searchParams.get('url'), VIDEO_URL, 'lien YouTube normalisé');
  assert.equal(started.searchParams.get('format'), 'mp3');
  assert.equal(started.searchParams.get('audio_quality'), '320');
  assert.equal(calls[0].headers['x-rapidapi-key'], KEY);
  assert.equal(calls[0].headers['x-rapidapi-host'], YOUTUBE_API_HOST);
  assert.equal(calls[1].url, PROGRESS_URL);
});

test('YouTube : MP4 — qualité transmise à l’API, 720p par défaut', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    if (String(url).includes('/ajax/download.php')) {
      seen.push(new URL(String(url)).searchParams.get('format'));
      return startResponse();
    }
    return readyProgress();
  };
  const hd = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ', format: 'mp4', quality: '1080p' },
    fetchImpl,
  });
  assert.equal(hd.status, 200);
  const hdData = await hd.json();
  assert.equal(hdData.format, 'mp4');
  assert.equal(hdData.quality, '1080');
  assert.equal(seen[0], '1080');

  const normal = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', format: 'mp4' },
    fetchImpl,
  });
  assert.equal(normal.status, 200);
  const normalData = await normal.json();
  assert.equal(normalData.quality, '720');
  assert.equal(seen[1], '720');
});

test('YouTube : conversion encore en cours → 202 puis suivi', async () => {
  let polls = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('/ajax/download.php')) return startResponse();
    polls += 1;
    return json({ success: 0, progress: 420, text: 'Downloading' });
  };
  const response = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    fetchImpl,
  });
  assert.equal(response.status, 202);
  const data = await response.json();
  assert.equal(data.status, 'pending');
  assert.equal(data.progress, 420);
  assert.equal(data.id, JOB_ID);
  assert.equal(data.title, 'Vidéo de test');
  assert.equal(data.format, 'mp3');
  assert.equal(data.progressUrl, PROGRESS_URL);
  assert.equal(polls, 1);
});

test('YouTube : un 404 passager au démarrage n’interrompt pas la conversion', async () => {
  let polls = 0;
  const flaky = async (url) => {
    if (String(url).includes('/ajax/download.php')) return startResponse();
    polls += 1;
    if (polls === 1) return json({ message: 'Progress not found', success: false }, 404);
    return readyProgress();
  };
  let clock = 0;
  const recovered = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    fetchImpl: flaky,
    extra: { now: () => (clock += 10), pollBudgetMs: 60000, pollIntervalMs: 0 },
  });
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).status, 'ready');
  assert.equal(polls, 2);

  let misses = 0;
  const missing = async (url) => {
    if (String(url).includes('/ajax/download.php')) return startResponse();
    misses += 1;
    return json({ message: 'Progress not found', success: false }, 404);
  };
  clock = 0;
  const failed = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    fetchImpl: missing,
    extra: { now: () => (clock += 10), pollBudgetMs: 60000, pollIntervalMs: 0 },
  });
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).code, 'youtube_job_failed');
  assert.equal(misses, 2);
});

test('YouTube : suivi /api/youtube/progress (prêt, en cours, expiré, échec, indisponible)', async () => {
  const requested = [];
  const withProgress = (body, status = 200) => async (url) => {
    requested.push(String(url));
    return json(body, status);
  };

  const ready = await call(`/api/youtube/progress?id=${JOB_ID}`, { fetchImpl: withProgress({ success: 1, progress: 1000, download_url: 'https://cdn.example.test/a.mp4' }) });
  assert.equal(ready.status, 200);
  const readyBody = await ready.json();
  assert.equal(readyBody.status, 'ready');
  assert.equal(readyBody.downloadUrl, 'https://cdn.example.test/a.mp4');
  assert.equal(requested[0], PROGRESS_URL);

  const pending = await call(`/api/youtube/progress?id=${JOB_ID}`, { fetchImpl: withProgress({ success: 0, progress: 250 }) });
  assert.equal(pending.status, 200);
  assert.deepEqual(await pending.json(), { status: 'pending', id: JOB_ID, progress: 250 });

  const invalid = await call('/api/youtube/progress?id=../x', { fetchImpl: async () => { throw new Error('ne doit pas être appelé'); } });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'youtube_invalid_job');

  const gone = await call(`/api/youtube/progress?id=${JOB_ID}`, { fetchImpl: withProgress({ message: 'Progress not found', success: false }, 404) });
  assert.equal(gone.status, 404);
  assert.equal((await gone.json()).code, 'youtube_job_not_found');

  const failed = await call(`/api/youtube/progress?id=${JOB_ID}`, { fetchImpl: withProgress({ success: 0, progress: 1000, text: 'Failed' }) });
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).code, 'youtube_job_failed');

  const unavailable = await call(`/api/youtube/progress?id=${JOB_ID}`, { fetchImpl: withProgress({}, 503) });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, 'youtube_progress_unavailable');

  const wrongMethod = await call(`/api/youtube/progress?id=${JOB_ID}`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
});

test('YouTube : erreurs du fournisseur traduites lisiblement', async () => {
  const cases = [
    { status: 401, body: { message: 'Invalid API key' }, expectedStatus: 502, code: 'youtube_provider_auth' },
    { status: 403, body: { message: 'Forbidden' }, expectedStatus: 502, code: 'youtube_provider_auth' },
    { status: 429, body: { message: 'Too many requests' }, expectedStatus: 429, code: 'youtube_provider_busy' },
    { status: 400, body: { success: false, message: 'Invalid YouTube video ID' }, expectedStatus: 400, code: 'youtube_provider_error' },
    { status: 422, body: { success: false, message: 'The given data was invalid' }, expectedStatus: 400, code: 'youtube_provider_error' },
    { status: 500, body: { success: false, message: 'Error code S-1' }, expectedStatus: 502, code: 'youtube_provider_error' },
    { status: 200, body: { success: false, message: 'This format is currently not available' }, expectedStatus: 502, code: 'youtube_provider_error' },
    { status: 200, body: { success: true, id: JOB_ID }, expectedStatus: 502, code: 'youtube_provider_error' },
  ];
  for (const item of cases) {
    const response = await call('/api/youtube/download', {
      method: 'POST',
      body: { url: VIDEO_URL, format: 'mp3' },
      fetchImpl: async () => json(item.body, item.status),
    });
    assert.equal(response.status, item.expectedStatus, `${item.status} ${JSON.stringify(item.body)}`);
    assert.equal((await response.json()).code, item.code);
  }

  const network = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  assert.equal(network.status, 502);
  assert.deepEqual(await network.json(), {
    error: 'Le service de téléchargement YouTube ne répond pas pour le moment. Réessayez dans un instant.',
    code: 'youtube_unreachable',
  });

  const failedJob = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    fetchImpl: async (url) => (String(url).includes('/ajax/download.php')
      ? startResponse()
      : json({ success: 0, progress: 1000, text: 'Failed' })),
  });
  assert.equal(failedJob.status, 502);
  assert.equal((await failedJob.json()).code, 'youtube_job_failed');
});

test('YouTube : limite de conversions par connexion', async () => {
  const ip = '203.0.113.77';
  const fetchImpl = async (url) => (String(url).includes('/ajax/download.php') ? startResponse() : readyProgress());
  for (let index = 0; index < YTDL_LIMITS.perIpMax; index += 1) {
    const response = await call('/api/youtube/download', {
      method: 'POST',
      body: { url: VIDEO_URL, format: 'mp3' },
      headers: { 'cf-connecting-ip': ip },
      fetchImpl,
    });
    assert.equal(response.status, 200, `demande ${index + 1} acceptée`);
  }
  const limited = await call('/api/youtube/download', {
    method: 'POST',
    body: { url: VIDEO_URL, format: 'mp3' },
    headers: { 'cf-connecting-ip': ip },
    fetchImpl,
  });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, 'youtube_rate_limited');
});

test('YouTube : routes branchées dans le Worker', async () => {
  const response = await worker.fetch(new Request('https://boussole.example/api/youtube/config'), ENV, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).configured, true);

  const refused = await worker.fetch(new Request('https://boussole.example/api/youtube/download', { method: 'POST', body: '{}' }), {}, {});
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).code, 'youtube_not_configured');
});
