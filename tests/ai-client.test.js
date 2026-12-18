import test from 'node:test';
import assert from 'node:assert/strict';
import { getAIStatus, callAI, resetAIClientCache } from '../src/lib/ai.js';

/* Stockage de session simulé (Node n’en fournit pas). */
function makeSessionStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
  };
}
globalThis.sessionStorage = makeSessionStorage();

function withFetch(impl, run) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original;
    });
}

const EMPTY_CAPS = { text: false, vision: false, audio: false, image: false, imageEdit: false, tts: false };

test('client IA : callAI envoie la tâche sans clé et nettoie la réponse', async () => {
  resetAIClientCache();
  const calls = [];
  await withFetch(
    async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ text: '  Bonjour.  ', model: 'seed-test' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    async () => {
      const res = await callAI('reformulate', { text: 'Salut', style: 'clair' });
      assert.equal(res.text, 'Bonjour.');
      assert.equal(res.model, 'seed-test');
      assert.equal(res.data, null);
      assert.equal(res.image, null);
      assert.equal(res.audio, null);
      assert.equal(res.checks, null);
      assert.deepEqual(res.sources, []);
      assert.equal(res.fetchedAt, '');
      assert.equal(res.page, null);
      assert.equal(res.cached, false);
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://localhost/api/ai');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  assert.equal(calls[0].init.cache, 'no-store');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body, { task: 'reformulate', text: 'Salut', style: 'clair' });
  assert.equal('apiKey' in body, false);
});

test('client IA : callAI transmet les résultats riches (image, données, sources, contrôles)', async () => {
  resetAIClientCache();
  let called = 0;
  await withFetch(
    async () => {
      called += 1;
      if (called === 1) {
        return new Response(JSON.stringify({
          text: 'Voici le logo.',
          model: 'gemini-image',
          image: { dataUrl: 'data:image/png;base64,AAAA', mimeType: 'image/png' },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (called === 2) {
        return new Response(JSON.stringify({ text: '', data: { title: 'CV' }, model: 'm' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({
        text: 'Analyse.',
        model: 'm',
        score: 82,
        checks: [{ id: 'title', label: 'Titre', ok: true, weight: 10, detail: 'Présent' }],
        page: { url: 'https://example.com', title: 'Exemple' },
        sources: [{ label: 'Page', url: 'https://example.com' }],
        fetchedAt: '2026-12-16T10:00:00.000Z',
        video: { title: 'Vidéo', source: 'description' },
        place: { name: 'Paris' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    async () => {
      const image = await callAI('image', { prompt: 'logo' });
      assert.equal(image.image.mimeType, 'image/png');
      const structured = await callAI('cv', {});
      assert.deepEqual(structured.data, { title: 'CV' });
      const url = await callAI('url', { mode: 'seo', url: 'https://example.com' });
      assert.equal(url.score, 82);
      assert.equal(url.checks.length, 1);
      assert.equal(url.page.title, 'Exemple');
      assert.equal(url.sources[0].url, 'https://example.com');
      assert.equal(url.fetchedAt, '2026-12-16T10:00:00.000Z');
      assert.equal(url.video.title, 'Vidéo');
      assert.deepEqual(url.place, { name: 'Paris' });
    },
  );
});

test('client IA : erreurs du relais, réponse vide et réseau', async () => {
  resetAIClientCache();
  await withFetch(
    async () =>
      new Response(JSON.stringify({ error: 'Le modèle IA est très sollicité.', code: 'ai_busy' }), { status: 429 }),
    async () => {
      await assert.rejects(
        () => callAI('summarize', { text: 'x', mode: '3' }),
        (error) => error.code === 'ai_busy' && error.status === 429 && error.message.includes('très sollicité'),
      );
    },
  );
  await withFetch(
    async () =>
      new Response(JSON.stringify({ error: 'Cette fonctionnalité IA n’est pas disponible (quota insuffisant).', code: 'feature_unavailable' }), { status: 503 }),
    async () => {
      await assert.rejects(
        () => callAI('image', { prompt: 'x' }),
        (error) => error.code === 'feature_unavailable' && error.status === 503 && error.message.includes('quota'),
      );
    },
  );
  await withFetch(
    async () => new Response(JSON.stringify({ text: '   ' }), { status: 200 }),
    async () => {
      await assert.rejects(
        () => callAI('generate', { subject: 'x', style: 'narratif', length: 1 }),
        (error) => error.code === 'empty',
      );
    },
  );
  await withFetch(
    async () => {
      throw new TypeError('offline');
    },
    async () => {
      await assert.rejects(
        () => callAI('reformulate', { text: 'x', style: 'clair' }),
        (error) => error.code === 'network' && error.message.includes('relais IA'),
      );
    },
  );
});

test('client IA : délai dépassé et statut public', async () => {
  resetAIClientCache();
  await withFetch(
    (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
    async () => {
      await assert.rejects(
        () => callAI('reformulate', { text: 'x', style: 'clair' }, { timeoutMs: 15 }),
        (error) => error.code === 'timeout',
      );
      const status = await getAIStatus({ timeoutMs: 15 });
      assert.deepEqual(status, {
        configured: false,
        model: '',
        provider: '',
        providerLabel: '',
        capabilities: EMPTY_CAPS,
        disabled: {},
        verified: false,
        reason: '',
        limits: null,
        unreachable: true,
      });
    },
  );

  await withFetch(
    async () =>
      new Response(JSON.stringify({
        configured: true,
        provider: 'gemini',
        providerLabel: 'Google Gemini',
        model: 'gemini-3.5-flash-lite',
        capabilities: { text: true, vision: true, audio: true, image: false, imageEdit: false, tts: true },
        unavailable: { image: 'quota' },
        verified: true,
        reason: '',
        models: { text: 'gemini-3.5-flash-lite', image: 'gemini-3.1-flash-image', tts: 'gemini-3.8-flash-tts' },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    async () => {
      assert.deepEqual(await getAIStatus(), {
        configured: true,
        model: 'gemini-3.5-flash-lite',
        provider: 'gemini',
        providerLabel: 'Google Gemini',
        capabilities: { text: true, vision: true, audio: true, image: false, imageEdit: false, tts: true },
        disabled: { image: 'quota' },
        verified: true,
        reason: '',
        limits: null,
        unreachable: false,
      });
    },
  );
  await withFetch(
    async () => new Response('indisponible', { status: 503 }),
    async () => {
      // force ignore le statut mis en cache dans l’onglet par l’appel précédent.
      const status = await getAIStatus({ force: true });
      assert.equal(status.configured, false);
      assert.equal(status.unreachable, true);
      assert.deepEqual(status.capabilities, EMPTY_CAPS);
    },
  );
});

test('client IA : cache des résultats texte, déduplication, limites et rafraîchissement forcé', async () => {
  resetAIClientCache();
  let calls = 0;
  let statusCalls = 0;
  let delay = 0;
  let failNext = false;
  const statusBody = {
    configured: true,
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    model: 'modele-test',
    capabilities: { text: true, vision: true, audio: true, image: true, imageEdit: true, tts: true },
    unavailable: {},
    verified: true,
    reason: '',
    limits: { quota: { perMinute: 10, perIpDay: 30, globalDay: 300, mediaPerIpDay: 12, mediaGlobalDay: 60 } },
  };
  const fetchImpl = async (url, init) => {
    if (!init || init.method !== 'POST') {
      statusCalls += 1;
      return new Response(JSON.stringify(statusBody), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    calls += 1;
    const body = JSON.parse(init.body);
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (failNext) {
      failNext = false;
      return new Response(JSON.stringify({ error: 'Panne temporaire.', code: 'ai_busy' }), { status: 429 });
    }
    return new Response(JSON.stringify({ text: `Réponse ${body.skill || body.task} ${calls}`, model: 'modele-test' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  await withFetch(fetchImpl, async () => {
    // Statut : mis en cache 5 min dans l’onglet et limites exposées.
    const first = await getAIStatus();
    assert.deepEqual(first.limits, { quota: { perMinute: 10, perIpDay: 30, globalDay: 300, mediaPerIpDay: 12, mediaGlobalDay: 60 } });
    const second = await getAIStatus();
    assert.equal(second.configured, true);
    assert.equal(statusCalls, 1, 'le second statut vient du cache de session');
    await getAIStatus({ force: true });
    assert.equal(statusCalls, 2, 'force ignore le cache de session');

    // Résultat texte identique : un seul appel, puis cache.
    const one = await callAI('reformulate', { text: 'Bonjour', style: 'simple' });
    assert.equal(one.cached, false);
    const two = await callAI('reformulate', { text: 'Bonjour', style: 'simple' });
    assert.equal(two.cached, true);
    assert.equal(two.text, one.text);
    assert.equal(calls, 1, 'un résultat texte identique est réutilisé');

    // Deux demandes simultanées identiques : un seul appel réseau.
    delay = 15;
    const [a, b] = await Promise.all([
      callAI('summarize', { text: 'Texte long', mode: '3' }),
      callAI('summarize', { text: 'Texte long', mode: '3' }),
    ]);
    delay = 0;
    assert.equal(calls, 2, 'les demandes simultanées identiques sont dédupliquées');
    assert.equal([a, b].filter((item) => item.cached === true).length, 1);
    assert.equal(a.text, b.text);

    // Images et générateurs créatifs : jamais mis en cache.
    await callAI('image', { preset: 'logo', prompt: 'boulangerie' });
    await callAI('image', { preset: 'logo', prompt: 'boulangerie' });
    assert.equal(calls, 4, 'les images ne sont pas mises en cache');
    await callAI('skill', { skill: 'meme-captions', topic: 'chat', tone: 'drôle' });
    await callAI('skill', { skill: 'meme-captions', topic: 'chat', tone: 'drôle' });
    assert.equal(calls, 6, 'les générateurs créatifs ne sont pas mis en cache');

    // Erreur : jamais mise en cache.
    failNext = true;
    await assert.rejects(
      () => callAI('generate', { subject: 'Mer', style: 'narratif', length: 1 }),
      (error) => error.code === 'ai_busy',
    );
    const retry = await callAI('generate', { subject: 'Mer', style: 'narratif', length: 1 });
    assert.equal(retry.cached, false);
    assert.equal(calls, 8, 'une erreur n’est pas mise en cache');
  });
  resetAIClientCache();
});
