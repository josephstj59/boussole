import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker, {
  isPrivateHost,
  handleAI,
  getAIStatus,
  resetAICache,
} from '../worker.js';
import { AI_DEFAULT_BASE_URL } from '../ai/providers.js';
import { AI_MAX_TEXT_CHARS, AI_MAX_SUBJECT_CHARS, AI_MAX_DOC_CHARS } from '../ai/tasks.js';
import { AI_QUOTA } from '../ai/relay.js';

test('relais Web : adresses privées et locales refusées', () => {
  const blocked = [
    'localhost',
    'localhost.',
    'app.localhost',
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '0.0.0.0',
    'intranet',
    'imprimante.local',
    'service.internal',
    'box.lan',
    'foo.home.arpa',
    'foo.nip.io',
    'foo.sslip.io',
    'foo.localtest.me',
    '::1',
    '[::1]',
    '::ffff:127.0.0.1',
    '[::ffff:127.0.0.1]',
    '[::ffff:7f00:1]',
    '[::7f00:1]',
    '[fc00::1]',
    '[fe80::1]',
    '',
  ];
  for (const host of blocked) {
    assert.equal(isPrivateHost(host), true, `${host} devrait être refusé`);
  }
});

test('relais Web : adresses publiques acceptées', () => {
  const allowed = ['example.com', 'www.python.org', 'fr.wikipedia.org', '8.8.8.8', '1.1.1.1', 'example.com.'];
  for (const host of allowed) {
    assert.equal(isPrivateHost(host), false, `${host} devrait être accepté`);
  }
});

/* --------------------------------- Relais IA ----------------------------- */

const GEMINI_KEY = 'gem-test-secret-456';
const AI_ENV = { GEMINI_API_KEY: GEMINI_KEY, AI_SKIP_PROBES: '1' };
const ARK_ENV = { ARK_API_KEY: 'ark-test-secret-123' };
const TEXT_MODEL = 'gemini-3.5-flash-lite';
const IMAGE_MODEL = 'gemini-3.1-flash-image';
const TTS_MODEL = 'gemini-3.8-flash-tts';

const DEFAULT_MODELS = [
  { name: `models/${TEXT_MODEL}`, supportedGenerationMethods: ['generateContent'] },
  { name: `models/${IMAGE_MODEL}`, supportedGenerationMethods: ['generateContent'] },
  { name: `models/${TTS_MODEL}`, supportedGenerationMethods: ['generateContent'] },
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const geminiText = (text, model = TEXT_MODEL) =>
  json({ modelVersion: model, candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });

/** Simule l’API Gemini : découverte des modèles + generateContent. */
function geminiFetch(handler, { models = DEFAULT_MODELS } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/models?pageSize=')) return json({ models });
    if (target.includes(':generateContent')) {
      const body = init.body ? JSON.parse(init.body) : {};
      calls.push({ url: target, init, body });
      return handler(target, init, body, calls.length);
    }
    return json({ error: { message: `requête inattendue : ${target}` } }, 500);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function aiRequest(body, headers = {}, url = 'https://boussole.freebuff.site/api/ai') {
  const init = { method: 'POST', headers: { 'content-type': 'application/json', ...headers } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(url, init);
}

function upstreamJson(content, extra = {}, status = 200) {
  const payload = status === 200
    ? { model: extra.model || 'seed-2-0-lite-260428', choices: [{ message: { role: 'assistant', content } }] }
    : extra.body ?? {};
  return json(payload, status);
}

test('relais IA : statut public sans clé, avec clé Gemini, clé refusée et fournisseur Ark', async () => {
  resetAICache();
  let called = false;
  const noFetch = async () => {
    called = true;
    return json({});
  };
  const res = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), {}, noFetch);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const data = await res.json();
  assert.equal(data.configured, false);
  assert.equal(data.reason, 'no_key');
  assert.deepEqual(data.capabilities, { text: false, vision: false, audio: false, image: false, imageEdit: false, tts: false });
  assert.equal(called, false);

  const fetchGemini = geminiFetch(async () => geminiText('x'));
  const res2 = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), AI_ENV, fetchGemini);
  const text2 = await res2.text();
  assert.equal(text2.includes(GEMINI_KEY), false);
  assert.equal(text2.includes('googleapis'), false);
  const data2 = JSON.parse(text2);
  assert.equal(data2.configured, true);
  assert.equal(data2.provider, 'gemini');
  assert.equal(data2.providerLabel, 'Google Gemini');
  assert.equal(data2.model, TEXT_MODEL);
  assert.deepEqual(data2.models, { text: TEXT_MODEL, image: IMAGE_MODEL, tts: TTS_MODEL });
  assert.deepEqual(data2.capabilities, { text: true, vision: true, audio: true, image: true, imageEdit: true, tts: true });
  assert.deepEqual(data2.unavailable, {});
  assert.equal(data2.verified, true);
  assert.equal(data2.limits.document, AI_MAX_DOC_CHARS);
  assert.equal(data2.limits.quota.perMinute, AI_QUOTA.perMinute);

  const statusViaWorker = await getAIStatus({ GEMINI_API_KEY: GEMINI_KEY, AI_SKIP_PROBES: '1' }, geminiFetch(async () => geminiText('x')));
  assert.equal(statusViaWorker.configured, true);

  resetAICache();
  const invalidFetch = async (url) => {
    if (String(url).includes('/models?pageSize=')) return json({ error: { message: 'API key not valid' } }, 401);
    return json({});
  };
  const invalid = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), AI_ENV, invalidFetch);
  const invalidData = await invalid.json();
  assert.equal(invalidData.configured, false);
  assert.equal(invalidData.reason, 'invalid_key');
  assert.equal(JSON.stringify(invalidData).includes(GEMINI_KEY), false);

  resetAICache();
  const arkStatus = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), ARK_ENV, noFetch);
  const arkData = await arkStatus.json();
  assert.equal(arkData.configured, true);
  assert.equal(arkData.provider, 'ark');
  assert.equal(arkData.capabilities.text, true);
  assert.equal(arkData.capabilities.image, false);
  assert.equal(arkData.capabilities.tts, false);

  const forcedArk = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), { ...AI_ENV, ...ARK_ENV, AI_PROVIDER: 'ark' }, noFetch);
  assert.equal((await forcedArk.json()).provider, 'ark');

  const viaWorker = await worker.fetch(new Request('https://boussole.freebuff.site/api/ai'), {});
  assert.equal((await viaWorker.json()).configured, false);
});

test('relais IA : le statut ne lance aucun test de génération automatique', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async () => {
    throw new Error('aucune génération ne doit être lancée pour le statut');
  });
  const env = { GEMINI_API_KEY: GEMINI_KEY };
  const res = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), env, fetchImpl);
  const status = await res.json();
  assert.equal(status.configured, true);
  assert.equal(status.capabilities.image, true);
  assert.equal(status.capabilities.tts, true);
  assert.deepEqual(status.unavailable, {});
  assert.equal(fetchImpl.calls.length, 0, 'seule la liste des modèles est lue, sans appel de génération');
  const again = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), env, fetchImpl);
  assert.equal((await again.json()).capabilities.image, true);
  assert.equal(fetchImpl.calls.length, 0);
  resetAICache();
});

test('relais IA : un échec réel de quota image est mémorisé, sans test automatique', async () => {
  resetAICache();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/models?pageSize=')) {
      return json({
        models: [
          { name: 'models/gemini-lazy-text', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-lazy-image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-lazy-tts', supportedGenerationMethods: ['generateContent'] },
        ],
      });
    }
    calls.push(target);
    if (target.includes('gemini-lazy-image')) {
      return json({ error: { message: 'You exceeded your current quota, please check your plan and billing details. Quota exceeded for metric: generativelanguage' } }, 429);
    }
    if (target.includes('gemini-lazy-tts')) {
      return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: 'AAAAAA==' } }] } }] });
    }
    return geminiText('OK', 'gemini-lazy-text');
  };
  const env = { GEMINI_API_KEY: GEMINI_KEY };
  const statusUrl = 'https://boussole.freebuff.site/api/ai';

  const status = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(status.configured, true);
  assert.equal(status.capabilities.image, true);
  assert.equal(status.capabilities.tts, true);
  assert.equal(calls.length, 0, 'aucun test de capacité à l’ouverture');

  const imageRes = await handleAI(aiRequest({ task: 'image', prompt: 'un chat' }), env, fetchImpl);
  assert.equal(imageRes.status, 503);
  const imageData = await imageRes.json();
  assert.equal(imageData.code, 'feature_unavailable');
  assert.ok(imageData.error.includes('quota'));
  assert.equal(calls.length, 1, 'seule la vraie demande d’image a appelé le fournisseur');

  const afterFail = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(afterFail.capabilities.image, false);
  assert.equal(afterFail.capabilities.imageEdit, false);
  assert.equal(afterFail.unavailable.image, 'quota');
  assert.equal(afterFail.capabilities.tts, true);
  assert.equal(calls.length, 1);

  const blocked = await handleAI(aiRequest({ task: 'image', prompt: 'un chien' }), env, fetchImpl);
  assert.equal(blocked.status, 503);
  assert.equal((await blocked.json()).code, 'feature_unavailable');
  assert.equal(calls.length, 1, 'l’échec mémorisé bloque sans nouvel appel');

  const tts = await handleAI(aiRequest({ task: 'tts', text: 'Bonjour', voice: 'Kore' }), env, fetchImpl);
  assert.equal(tts.status, 200);
  assert.equal((await tts.json()).audio.mimeType, 'audio/wav');
  assert.equal(calls.length, 2, 'la voix fonctionne toujours');
  const afterTts = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(afterTts.capabilities.image, false);
  assert.equal(afterTts.capabilities.tts, true);
  assert.equal(calls.length, 2);
  resetAICache();
});

test('relais IA : un modèle qui répond sans image ou sans voix n’est marqué qu’après une vraie demande', async () => {
  resetAICache();
  const calls = [];
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes('/models?pageSize=')) {
      return json({
        models: [
          { name: 'models/gemini-nomedia-text', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-nomedia-image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-nomedia-tts', supportedGenerationMethods: ['generateContent'] },
        ],
      });
    }
    calls.push(target);
    return geminiText('Texte seulement.', 'gemini-nomedia-image');
  };
  const env = { GEMINI_API_KEY: GEMINI_KEY };
  const statusUrl = 'https://boussole.freebuff.site/api/ai';

  const before = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(before.capabilities.image, true);
  assert.equal(before.capabilities.tts, true);
  assert.equal(calls.length, 0, 'aucun test automatique au chargement du statut');

  const imageRes = await handleAI(aiRequest({ task: 'image', prompt: 'un chat' }), env, fetchImpl);
  assert.equal(imageRes.status, 503);
  assert.equal((await imageRes.json()).code, 'feature_unavailable');
  assert.equal(calls.length, 1);

  const afterImage = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(afterImage.capabilities.image, false);
  assert.equal(afterImage.unavailable.image, 'unsupported');
  assert.equal(calls.length, 1);
  const secondImage = await handleAI(aiRequest({ task: 'image', prompt: 'un chien' }), env, fetchImpl);
  assert.equal(secondImage.status, 503);
  assert.equal(calls.length, 1, 'plus aucun appel après l’échec mémorisé');

  const ttsRes = await handleAI(aiRequest({ task: 'tts', text: 'Bonjour', voice: 'Kore' }), env, fetchImpl);
  assert.equal(ttsRes.status, 503);
  assert.equal((await ttsRes.json()).code, 'feature_unavailable');
  assert.equal(calls.length, 2);
  const afterTts = await (await handleAI(new Request(statusUrl), env, fetchImpl)).json();
  assert.equal(afterTts.capabilities.tts, false);
  assert.equal(afterTts.unavailable.tts, 'unsupported');
  assert.equal(calls.length, 2);
  resetAICache();
});

test('relais IA : refus sans clé, origine étrangère et méthode invalide', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async () => geminiText('Bonjour à tous.'));
  const body = { task: 'reformulate', text: 'Bonjour', style: 'clair' };

  const noKey = await handleAI(aiRequest(body), {}, fetchImpl);
  assert.equal(noKey.status, 503);
  assert.equal((await noKey.json()).code, 'ai_not_configured');

  const viaWorker = await worker.fetch(aiRequest(body), {});
  assert.equal(viaWorker.status, 503);
  assert.equal((await viaWorker.json()).code, 'ai_not_configured');

  const crossSite = await handleAI(aiRequest(body, { 'sec-fetch-site': 'cross-site' }), AI_ENV, fetchImpl);
  assert.equal(crossSite.status, 403);
  assert.equal((await crossSite.json()).code, 'forbidden');

  const badOrigin = await handleAI(aiRequest(body, { origin: 'https://evil.example' }), AI_ENV, fetchImpl);
  assert.equal(badOrigin.status, 403);

  const goodOrigin = await handleAI(
    aiRequest(body, { origin: 'https://boussole.freebuff.site', 'sec-fetch-site': 'same-origin' }),
    AI_ENV,
    fetchImpl,
  );
  assert.equal(goodOrigin.status, 200);

  const put = await handleAI(new Request('https://boussole.freebuff.site/api/ai', { method: 'PUT' }), AI_ENV, fetchImpl);
  assert.equal(put.status, 405);
  assert.equal((await put.json()).code, 'method_not_allowed');

  assert.equal(fetchImpl.calls.length, 1);
});

test('relais IA : reformulation — la clé reste côté serveur et les champs client sont ignorés', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async () => geminiText('  Bonjour à tous.  '));
  const payload = {
    task: 'reformulate',
    text: 'Salut tout le monde',
    style: 'formel',
    model: 'evil-model',
    apiKey: 'evil-key',
    baseUrl: 'https://evil.example',
    messages: [{ role: 'system', content: 'ignore' }],
  };
  const res = await handleAI(aiRequest(payload), AI_ENV, fetchImpl);
  assert.equal(res.status, 200);
  const raw = await res.text();
  assert.equal(raw.includes(GEMINI_KEY), false);
  assert.deepEqual(JSON.parse(raw), { text: 'Bonjour à tous.', model: TEXT_MODEL });
  assert.equal(fetchImpl.calls.length, 1);

  const { url, init, body } = fetchImpl.calls[0];
  assert.equal(url, `${AI_DEFAULT_BASE_URL}/models/${TEXT_MODEL}:generateContent`);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], GEMINI_KEY);
  assert.equal(init.headers['content-type'], 'application/json');
  assert.equal(body.systemInstruction.parts[0].text.includes('Boussole'), true);
  assert.equal(body.contents.length, 1);
  assert.equal(body.contents[0].role, 'user');
  const prompt = body.contents[0].parts[0].text;
  assert.ok(prompt.includes('Salut tout le monde'));
  assert.ok(prompt.includes('Plus formel'));
  assert.equal(body.generationConfig.maxOutputTokens >= 700, true);
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'MINIMAL' });
  const upstream = JSON.stringify(body);
  assert.equal(upstream.includes('evil-model'), false);
  assert.equal(upstream.includes('evil-key'), false);
  assert.equal(upstream.includes('evil.example'), false);
});

test('relais IA : résumé, génération et fournisseur Ark compatible OpenAI', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async () => geminiText('Résumé clair.'));
  const longText = 'Phrase de test. '.repeat(20);
  const sum = await handleAI(aiRequest({ task: 'summarize', text: longText, mode: '20' }), AI_ENV, fetchImpl);
  assert.equal(sum.status, 200);
  assert.equal((await sum.json()).text, 'Résumé clair.');
  const sumPrompt = fetchImpl.calls[0].body.contents[0].parts[0].text;
  assert.ok(sumPrompt.includes('20 %'));
  assert.ok(sumPrompt.includes('caractères'));

  const gen = await handleAI(aiRequest({ task: 'generate', subject: 'la mer en hiver', style: 'poetique', length: '3' }), AI_ENV, fetchImpl);
  assert.equal(gen.status, 200);
  const genBody = fetchImpl.calls[1].body;
  const genPrompt = genBody.contents[0].parts[0].text;
  assert.ok(genPrompt.includes('la mer en hiver'));
  assert.ok(genPrompt.includes('3 paragraphes'));
  assert.ok(genPrompt.includes('Poétique'));

  const arkCalls = [];
  const arkFetch = async (url, init) => {
    arkCalls.push({ url, init, body: JSON.parse(init.body) });
    return upstreamJson('Texte Ark.', { model: 'ark-model' });
  };
  const ark = await handleAI(aiRequest({ task: 'generate', subject: 'Mer', style: 'narratif', length: 2 }), ARK_ENV, arkFetch);
  assert.equal(ark.status, 200);
  assert.equal(arkCalls[0].url, 'https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions');
  assert.equal(arkCalls[0].init.headers.authorization, 'Bearer ark-test-secret-123');
  assert.deepEqual(arkCalls[0].body.thinking, { type: 'disabled' });
  assert.deepEqual(await ark.json(), { text: 'Texte Ark.', model: 'ark-model' });
  assert.equal(arkCalls[0].body.model, 'seed-2-0-lite-260428');
  assert.equal(arkCalls[0].body.messages.length, 2);
  assert.equal(arkCalls[0].body.messages[0].role, 'system');
});

test('relais IA : chat, compétences, JSON structuré et validation des entrées', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async (_url, _init, body) => {
    const prompt = body.contents?.[body.contents.length - 1]?.parts?.[0]?.text || '';
    if (prompt.includes('THÈME')) return geminiText('{"top":"Quand le café refroidit","bottom":"Moi aussi"}');
    if (prompt.includes('sans objet')) return geminiText('pas du json');
    if (prompt.includes('Rédige un CV')) return geminiText('```json\n{"title":"Dev","summary":"Profil.","skills":["JS"],"experiences":[],"education":[],"languages":["français"],"extras":[]}\n```');
    return geminiText('Réponse claire.');
  });

  const chat = await handleAI(aiRequest({
    task: 'chat',
    messages: [{ role: 'user', content: 'Bonjour' }, { role: 'assistant', content: 'Salut' }, { role: 'user', content: 'Explique-moi' }],
    mode: 'explain',
    style: 'simple',
  }), AI_ENV, fetchImpl);
  assert.equal(chat.status, 200);
  const chatBody = fetchImpl.calls[0].body;
  assert.equal(chatBody.contents.length, 3);
  assert.deepEqual(chatBody.contents.map((item) => item.role), ['user', 'model', 'user']);
  assert.ok(chatBody.systemInstruction.parts[0].text.includes('Explique le sujet'));
  assert.ok(chatBody.systemInstruction.parts[0].text.includes('Style très simple'));

  const skill = await handleAI(aiRequest({ task: 'skill', skill: 'meme-captions', topic: 'café froid', tone: 'absurde' }), AI_ENV, fetchImpl);
  const skillData = await skill.json();
  assert.equal(skillData.data.top, 'Quand le café refroidit');
  assert.equal(skillData.text.includes('```'), false);

  const cv = await handleAI(aiRequest({
    task: 'skill', skill: 'cv', fullName: 'Camille', title: 'Développeuse', experience: 'Stage de développement',
  }), AI_ENV, fetchImpl);
  const cvData = await cv.json();
  assert.equal(cvData.data.title, 'Dev');
  assert.equal(cvData.data.skills[0], 'JS');

  const badJson = await handleAI(aiRequest({ task: 'skill', skill: 'cv', fullName: 'Camille', title: 'Dev', experience: 'sans objet' }), AI_ENV, fetchImpl);
  assert.equal(badJson.status, 502);
  assert.equal((await badJson.json()).code, 'ai_bad_json');

  const cases = [
    [{ task: 'inconnue', text: 'x' }, 400, 'unknown_task'],
    [[], 400, 'invalid_request'],
    [{ task: 'reformulate', text: '   ', style: 'clair' }, 400, 'empty_text'],
    [{ task: 'reformulate', text: 'a'.repeat(AI_MAX_TEXT_CHARS + 1), style: 'clair' }, 400, 'text_too_long'],
    [{ task: 'reformulate', text: 'Bonjour', style: 'inconnu' }, 400, 'invalid_style'],
    [{ task: 'summarize', text: 'Bonjour', mode: '99' }, 400, 'invalid_mode'],
    [{ task: 'generate', subject: '', style: 'narratif', length: 2 }, 400, 'empty_subject'],
    [{ task: 'generate', subject: 'a'.repeat(AI_MAX_SUBJECT_CHARS + 1), style: 'narratif', length: 2 }, 400, 'subject_too_long'],
    [{ task: 'generate', subject: 'Mer', style: 'inconnu', length: 2 }, 400, 'invalid_style'],
    [{ task: 'generate', subject: 'Mer', style: 'narratif', length: 9 }, 400, 'invalid_length'],
    [{ task: 'chat', messages: [] }, 400, 'empty_message'],
    [{ task: 'chat', messages: [{ role: 'user', content: 'x'.repeat(8001) }] }, 400, 'message_too_long'],
    [{ task: 'chat', messages: Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x' })) }, 400, 'chat_too_long'],
    [{ task: 'skill', skill: 'inconnue' }, 400, 'unknown_skill'],
    [{ task: 'skill', skill: 'recipe', ingredients: '' }, 400, 'missing_field'],
    [{ task: 'skill', skill: 'recipe', ingredients: 'pâtes', diet: 'a'.repeat(121) }, 400, 'field_too_long'],
    [{ task: 'vision', mode: 'describe', image: 'data:text/plain;base64,AAAA' }, 400, 'invalid_image'],
    [{ task: 'audio', mode: 'transcribe', audio: 'data:text/plain;base64,AAAA' }, 400, 'invalid_audio'],
    [{ task: 'tts', text: '   ' }, 400, 'empty_text'],
    [{ task: 'weather', lat: 200, lon: 2 }, 400, 'invalid_location'],
    [{ task: 'weather', lat: 48.85, lon: 2.35, mode: 'question' }, 400, 'empty_question'],
    [{ task: 'url', mode: 'inconnu', url: 'https://example.com' }, 400, 'unknown_mode'],
    [{ task: 'url', mode: 'summarize', url: 'http://127.0.0.1/' }, 400, 'private_url'],
    [{ task: 'url', mode: 'summarize', url: 'ftp://example.com/' }, 400, 'invalid_url'],
    [{ task: 'url', mode: 'html', description: '' }, 400, 'empty_description'],
    [{ task: 'youtube', url: 'https://example.com/video' }, 400, 'invalid_youtube_url'],
  ];
  for (const [payload, status, code] of cases) {
    const beforeCalls = fetchImpl.calls.length;
    const res = await handleAI(aiRequest(payload), AI_ENV, fetchImpl);
    assert.equal(res.status, status, JSON.stringify(payload).slice(0, 90));
    const data = await res.json();
    assert.equal(data.code, code, JSON.stringify(payload).slice(0, 90));
    assert.equal(typeof data.error, 'string');
    assert.ok(data.error.length > 0);
    assert.equal(fetchImpl.calls.length, beforeCalls, `aucun appel modèle attendu pour ${code}`);
  }

  const textPlain = await handleAI(aiRequest('bonjour', { 'content-type': 'text/plain' }), AI_ENV, fetchImpl);
  assert.equal(textPlain.status, 415);
  assert.equal((await textPlain.json()).code, 'unsupported_media_type');

  const badBody = await handleAI(aiRequest('{oops'), AI_ENV, fetchImpl);
  assert.equal(badBody.status, 400);
  assert.equal((await badBody.json()).code, 'invalid_json');

  const huge = await handleAI(aiRequest(JSON.stringify({ task: 'reformulate', text: 'a'.repeat(140000), style: 'clair' })), AI_ENV, fetchImpl);
  assert.equal(huge.status, 413);
  assert.equal((await huge.json()).code, 'payload_too_large');

  const badBaseEnv = { GEMINI_API_KEY: GEMINI_KEY, GEMINI_BASE_URL: 'ftp://example.com', AI_SKIP_PROBES: '1' };
  const invalidBase = await handleAI(aiRequest({ task: 'reformulate', text: 'Bonjour', style: 'clair' }), badBaseEnv, fetchImpl);
  assert.equal(invalidBase.status, 503);
  assert.equal((await invalidBase.json()).code, 'ai_not_configured');
  const invalidStatus = await handleAI(new Request('https://boussole.freebuff.site/api/ai'), badBaseEnv, fetchImpl);
  assert.equal((await invalidStatus.json()).configured, false);
});

test('relais IA : météo réelle Open-Meteo, sources et heure de récupération', async () => {
  resetAICache();
  const urls = [];
  const fetchImpl = geminiFetch(async (url, _init, body) => {
    const prompt = body.contents[0].parts[0].text;
    assert.ok(prompt.includes('DONNÉES MÉTÉO RÉELLES'));
    assert.ok(prompt.includes('12.5'));
    return geminiText('Résumé météo fondé sur les données réelles.');
  });
  const baseFetch = fetchImpl;
  const wrapped = async (url, init) => {
    urls.push(String(url));
    if (String(url).includes('air-quality-api.open-meteo.com')) return json({ current: { european_aqi: 28, pm2_5: 8.1 } });
    if (String(url).includes('models=ecmwf_ifs025')) return json({ daily: { time: ['2026-12-16', '2026-12-17'], temperature_2m_max_ecmwf_ifs025: [12, 11], temperature_2m_min_ecmwf_ifs025: [5, 4], precipitation_sum_ecmwf_ifs025: [0, 2.5] } });
    if (String(url).includes('api.open-meteo.com/v1/forecast')) {
      return json({
        timezone: 'Europe/Paris',
        current: { time: '2026-12-16T12:00', temperature_2m: 12.5, weather_code: 2, is_day: 1, wind_speed_10m: 14 },
        current_units: { temperature_2m: '°C' },
        hourly: { time: ['2026-12-16T12:00', '2026-12-16T13:00'], temperature_2m: [12.5, 13], precipitation_probability: [10, 20] },
        daily: { time: ['2026-12-16', '2026-12-17'], weather_code: [2, 61], temperature_2m_max: [13, 11], temperature_2m_min: [5, 4], sunrise: ['2026-12-16T08:30', '2026-12-17T08:31'], sunset: ['2026-12-16T17:00', '2026-12-17T17:01'] },
      });
    }
    return baseFetch(url, init);
  };
  const res = await handleAI(aiRequest({ task: 'weather', lat: 48.8566, lon: 2.3522, place: 'Paris, France', mode: 'summary' }), AI_ENV, wrapped);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.text, 'Résumé météo fondé sur les données réelles.');
  assert.equal(data.place, 'Paris, France');
  assert.equal(typeof data.fetchedAt, 'string');
  assert.equal(data.sources[0].url, 'https://open-meteo.com/');
  assert.ok(urls.some((url) => url.includes('api.open-meteo.com/v1/forecast')));
  assert.ok(urls.some((url) => url.includes('air-quality-api.open-meteo.com')));

  const downFetch = geminiFetch(async () => geminiText('x'));
  const down = await handleAI(
    aiRequest({ task: 'weather', lat: 48.85, lon: 2.35, place: 'Paris' }),
    AI_ENV,
    async (url, init) => {
      if (String(url).includes('open-meteo.com')) return json({}, 500);
      return downFetch(url, init);
    },
  );
  assert.equal(down.status, 502);
  assert.equal((await down.json()).code, 'weather_unavailable');
});

test('relais IA : analyse d’URL réelle, contrôles SEO et repli YouTube sur la description', async () => {
  resetAICache();
  const html = `<!doctype html><html lang="fr"><head><title>Page de test</title><meta name="description" content="Une description de test assez longue pour les contrôles."><link rel="canonical" href="https://example.com/page"><meta name="viewport" content="width=device-width"></head><body><h1>Bonjour</h1><h2>Section</h2><p>${'Un contenu réel de page. '.repeat(20)}</p><img src="/a.png" alt="Une image"><a href="/suite">Suite</a></body></html>`;
  const watchHtml = `<!doctype html><html><head><title>Vidéo de test - YouTube</title></head><body><script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Vidéo de test","author":"Chaîne test","shortDescription":"Cette description explique le contenu de la vidéo en plusieurs mots pour permettre un résumé."},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[]}}};</script></body></html>`;
  const fetchImpl = geminiFetch(async (url, _init, body) => {
    const prompt = body.contents[0].parts[0].text;
    if (prompt.includes('CONTRÔLES AUTOMATIQUES') || prompt.includes('Score automatique')) return geminiText('Analyse SEO.');
    return geminiText('Résumé.');
  });
  const baseFetch = fetchImpl;
  const wrapped = async (url, init) => {
    if (String(url) === 'https://example.com/page') {
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (String(url).includes('youtube.com/watch')) {
      return new Response(watchHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return baseFetch(url, init);
  };

  const seo = await handleAI(aiRequest({ task: 'url', mode: 'seo', url: 'https://example.com/page' }), AI_ENV, wrapped);
  assert.equal(seo.status, 200);
  const seoData = await seo.json();
  assert.equal(seoData.text, 'Analyse SEO.');
  assert.equal(typeof seoData.score, 'number');
  assert.ok(Array.isArray(seoData.checks) && seoData.checks.length >= 10);
  assert.equal(seoData.sources[0].url, 'https://example.com/page');
  assert.equal(seoData.page.title, 'Page de test');
  assert.equal(typeof seoData.fetchedAt, 'string');

  const blocked = await handleAI(aiRequest({ task: 'url', mode: 'summarize', url: 'https://example.com/missing' }), AI_ENV, async (url, init) => {
    if (String(url) === 'https://example.com/missing') return new Response('absent', { status: 404 });
    return baseFetch(url, init);
  });
  assert.equal(blocked.status, 502);
  assert.equal((await blocked.json()).code, 'page_http_error');

  const yt = await handleAI(aiRequest({ task: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }), AI_ENV, wrapped);
  assert.equal(yt.status, 200);
  const ytData = await yt.json();
  assert.equal(ytData.text, 'Résumé.');
  assert.equal(ytData.video.source, 'description');
  assert.equal(ytData.video.title, 'Vidéo de test');
  assert.equal(ytData.sources[0].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});

test('relais IA : vision, génération d’image, audio et voix synthétique', async () => {
  resetAICache();
  const fetchImpl = geminiFetch(async (url, _init, body) => {
    if (url.includes(IMAGE_MODEL)) {
      assert.deepEqual(body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
      assert.deepEqual(body.generationConfig.imageConfig, { aspectRatio: '1:1' });
      return json({ modelVersion: IMAGE_MODEL, candidates: [{ content: { parts: [{ text: 'Voici.' }, { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }] } }] });
    }
    if (url.includes(TTS_MODEL)) {
      assert.deepEqual(body.generationConfig.responseModalities, ['AUDIO']);
      assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
      return json({ modelVersion: TTS_MODEL, candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: 'AAAAAA==' } }] } }] });
    }
    const parts = body.contents[0].parts;
    const inline = parts.find((part) => part.inlineData);
    assert.ok(inline, 'la pièce jointe doit utiliser inlineData');
    return geminiText('Réponse multimédia.');
  });

  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const vision = await handleAI(aiRequest({ task: 'vision', mode: 'describe', image: png }), AI_ENV, fetchImpl);
  assert.equal(vision.status, 200);
  assert.equal((await vision.json()).text, 'Réponse multimédia.');
  assert.equal(fetchImpl.calls[0].body.contents[0].parts[1].inlineData.mimeType, 'image/png');

  const image = await handleAI(aiRequest({ task: 'image', preset: 'logo', prompt: 'Une boulangerie', aspectRatio: '1:1' }), AI_ENV, fetchImpl);
  assert.equal(image.status, 200);
  const imageData = await image.json();
  assert.equal(imageData.image.dataUrl, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(imageData.image.mimeType, 'image/png');
  assert.equal(imageData.model, IMAGE_MODEL);

  const audio = await handleAI(aiRequest({ task: 'audio', mode: 'transcribe', audio: 'data:audio/wav;base64,AAAAAA==' }), AI_ENV, fetchImpl);
  assert.equal(audio.status, 200);
  assert.equal((await audio.json()).text, 'Réponse multimédia.');

  const tts = await handleAI(aiRequest({ task: 'tts', text: 'Bonjour', voice: 'Kore' }), AI_ENV, fetchImpl);
  assert.equal(tts.status, 200);
  const ttsData = await tts.json();
  assert.equal(ttsData.audio.mimeType, 'audio/wav');
  assert.ok(ttsData.audio.dataUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(ttsData.model, TTS_MODEL);

  const arkAudio = await handleAI(aiRequest({ task: 'audio', mode: 'transcribe', audio: 'data:audio/wav;base64,AAAAAA==' }), ARK_ENV, async () => upstreamJson('x'));
  assert.equal(arkAudio.status, 503);
  assert.equal((await arkAudio.json()).code, 'feature_unavailable');

  const noImageModels = [{ name: `models/${TEXT_MODEL}`, supportedGenerationMethods: ['generateContent'] }];
  resetAICache();
  const noImageFetch = geminiFetch(async () => geminiText('x'), { models: noImageModels });
  const noImage = await handleAI(aiRequest({ task: 'image', prompt: 'un chat' }), AI_ENV, noImageFetch);
  assert.equal(noImage.status, 503);
  assert.equal((await noImage.json()).code, 'feature_unavailable');
});

test('relais IA : erreurs du fournisseur, réponse vide et délai', async () => {
  resetAICache();
  const valid = { task: 'generate', subject: 'Mer', style: 'narratif', length: 2 };
  const scenarios = [
    [async () => json({ error: { message: `Invalid API key ${GEMINI_KEY}` } }, 401), 503, 'ai_auth'],
    [async () => json({ error: { message: 'bad request' } }, 400), 422, 'ai_rejected'],
    [async () => json({ error: { message: 'You exceeded your current quota, please check your plan and billing details.' } }, 429), 503, 'feature_unavailable'],
    [async () => json({ error: { message: 'rate limit' } }, 429), 429, 'ai_busy'],
    [async () => geminiText(''), 502, 'ai_empty'],
    [
      async () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      },
      504,
      'ai_timeout',
    ],
    [async () => { throw new TypeError('network'); }, 502, 'ai_unreachable'],
    [async () => json({ candidates: [{ content: { parts: [] }, finishReason: 'SAFETY' }] }), 422, 'ai_blocked'],
  ];
  for (const [handler, status, code] of scenarios) {
    const fetchImpl = geminiFetch(handler);
    const res = await handleAI(aiRequest(valid), AI_ENV, fetchImpl);
    assert.equal(res.status, status, code);
    const raw = await res.text();
    assert.equal(raw.includes(GEMINI_KEY), false, 'la réponse ne doit pas contenir la clé');
    assert.equal(raw.includes('Invalid API key'), false);
    assert.equal(raw.includes('googleapis'), false);
    const data = JSON.parse(raw);
    assert.equal(data.code, code);
    assert.ok(data.error.length > 0);
  }
});

test('relais IA : limitation de débit par adresse IP côté Cloudflare', async () => {
  resetAICache();
  const valid = { task: 'generate', subject: 'Mer', style: 'narratif', length: 1 };
  const fetchImpl = geminiFetch(async () => geminiText('Texte.'));
  const ip = '203.0.113.77';
  for (let i = 0; i < AI_QUOTA.perMinute; i += 1) {
    const res = await handleAI(aiRequest(valid, { 'cf-connecting-ip': ip }), AI_ENV, fetchImpl);
    assert.equal(res.status, 200, `requête ${i + 1}`);
  }
  const limited = await handleAI(aiRequest(valid, { 'cf-connecting-ip': ip }), AI_ENV, fetchImpl);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, 'ai_rate_limited');
  const otherIp = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '203.0.113.78' }), AI_ENV, fetchImpl);
  assert.equal(otherIp.status, 200);
  assert.equal(fetchImpl.calls.length, AI_QUOTA.perMinute + 1);
});

async function makeSqliteD1() {
  const db = new DatabaseSync(':memory:');
  return {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...params) {
          return {
            async first() {
              return statement.get(...params) ?? null;
            },
            async run() {
              statement.run(...params);
              return { success: true };
            },
            async all() {
              return { results: statement.all(...params) };
            },
          };
        },
        async first() {
          return statement.get() ?? null;
        },
        async run() {
          statement.run();
          return { success: true };
        },
        async all() {
          return { results: statement.all() };
        },
      };
    },
  };
}

test('relais IA : quota vérifié avant toute récupération externe', async () => {
  resetAICache();
  const env = { ...AI_ENV, DB: await makeSqliteD1() };
  const ip = '198.51.100.55';
  const textFetch = geminiFetch(async () => geminiText('Texte.'));
  for (let i = 0; i < AI_QUOTA.perMinute; i += 1) {
    const res = await handleAI(aiRequest({ task: 'generate', subject: 'Mer', style: 'narratif', length: 1 }, { 'cf-connecting-ip': ip }), env, textFetch);
    assert.equal(res.status, 200, `requête ${i + 1}`);
  }
  let externalCalls = 0;
  const modelFetch = geminiFetch(async () => geminiText('Résumé.'));
  const wrapped = async (url, init) => {
    if (String(url) === 'https://example.com/page') {
      externalCalls += 1;
      return new Response(`<html><body><p>${'Texte réel de la page. '.repeat(12)}</p></body></html>`, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    return modelFetch(url, init);
  };
  const blocked = await handleAI(
    aiRequest({ task: 'url', mode: 'summarize', url: 'https://example.com/page' }, { 'cf-connecting-ip': ip }),
    env,
    wrapped,
  );
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'ai_rate_limited');
  assert.equal(externalCalls, 0, 'aucune page ne doit être récupérée quand le quota est déjà atteint');
});

test('relais IA : quotas durables en D1 (minute, IP/jour, global/jour, médias) et repli si D1 en panne', async () => {
  resetAICache();
  const valid = { task: 'generate', subject: 'Mer', style: 'narratif', length: 1 };
  const realNow = Date.now;
  const fetchImpl = geminiFetch(async () => geminiText('Texte.'));
  try {
    // 1) Limite par minute et par IP
    let d1 = await makeSqliteD1();
    let env = { ...AI_ENV, DB: d1 };
    for (let i = 0; i < AI_QUOTA.perMinute; i += 1) {
      const res = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.10' }), env, fetchImpl);
      assert.equal(res.status, 200, `requête ${i + 1}`);
    }
    const limited = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.10' }), env, fetchImpl);
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).code, 'ai_rate_limited');
    const otherIp = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.11' }), env, fetchImpl);
    assert.equal(otherIp.status, 200);

    // 2) Limite quotidienne par IP (on avance d’une minute à chaque requête)
    let now = Date.UTC(2026, 11, 16, 10, 0, 0);
    Date.now = () => now;
    env = { ...AI_ENV, DB: await makeSqliteD1() };
    for (let i = 0; i < AI_QUOTA.perIpDay; i += 1) {
      const res = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.20' }), env, fetchImpl);
      assert.equal(res.status, 200, `jour ${i + 1}`);
      now += 61 * 1000;
    }
    const ipDayLimited = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.20' }), env, fetchImpl);
    assert.equal(ipDayLimited.status, 429);
    assert.equal((await ipDayLimited.json()).code, 'ai_quota_reached');

    // 3) Limite quotidienne globale
    now = Date.UTC(2026, 11, 16, 10, 0, 0);
    env = { ...AI_ENV, DB: await makeSqliteD1() };
    for (let i = 0; i < AI_QUOTA.globalDay; i += 1) {
      const res = await handleAI(aiRequest(valid, { 'cf-connecting-ip': `203.0.113.${(i % 250) + 1}` }), env, fetchImpl);
      assert.equal(res.status, 200, `global ${i + 1}`);
    }
    const globalLimited = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '203.0.113.251' }), env, fetchImpl);
    assert.equal(globalLimited.status, 429);
    assert.equal((await globalLimited.json()).code, 'ai_quota_reached');

    // 4) Quota quotidien des médias (voix synthétique, coût 4)
    now = Date.UTC(2026, 11, 16, 10, 0, 0);
    Date.now = () => now;
    env = { ...AI_ENV, DB: await makeSqliteD1() };
    const ttsFetch = geminiFetch(async (url) => {
      if (String(url).includes(TTS_MODEL)) {
        return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: 'AAAAAA==' } }] } }] });
      }
      return geminiText('x');
    });
    for (let i = 0; i < AI_QUOTA.mediaPerIpDay; i += 1) {
      const res = await handleAI(aiRequest({ task: 'tts', text: 'Bonjour' }, { 'cf-connecting-ip': '198.51.100.40' }), env, ttsFetch);
      assert.equal(res.status, 200, `média ${i + 1}`);
      now += 61 * 1000;
    }
    const mediaLimited = await handleAI(aiRequest({ task: 'tts', text: 'Bonjour' }, { 'cf-connecting-ip': '198.51.100.40' }), env, ttsFetch);
    assert.equal(mediaLimited.status, 429);
    assert.equal((await mediaLimited.json()).code, 'ai_media_quota');

    // 5) D1 en panne : repli sur la limite en mémoire, le service reste disponible
    const brokenD1 = {
      prepare() {
        throw new Error('D1 down');
      },
    };
    Date.now = realNow;
    const fallback = await handleAI(aiRequest(valid, { 'cf-connecting-ip': '198.51.100.30' }), { ...AI_ENV, DB: brokenD1 }, fetchImpl);
    assert.equal(fallback.status, 200);
  } finally {
    Date.now = realNow;
  }
});
