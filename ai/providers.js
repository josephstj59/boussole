/* Fournisseurs IA interchangeables.
   - Google Gemini (GEMINI_API_KEY) : texte, vision, audio, images, voix.
   - BytePlus ModelArk (ARK_API_KEY) : texte et vision (API compatible OpenAI).
   Le fournisseur est détecté automatiquement selon la clé présente dans
   l’environnement du Worker. AI_PROVIDER peut forcer « gemini » ou « ark ». */

import { AIError, bytesToBase64, base64ToBytes, pcmToWav, stripOuterFence } from './util.js';
import { getCachedCapabilities, resetCapabilitiesCache } from './caps.js';

export const AI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const AI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const AI_ARK_DEFAULT_MODEL = 'seed-2-0-lite-260428';
export const AI_ARK_DEFAULT_BASE_URL = 'https://ark.ap-southeast.bytepluses.com/api/v3';

const GEMINI_TEXT_PREF = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];
const GEMINI_IMAGE_PREF = [
  'gemini-3.1-flash-image',
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-2.1',
  'gemini-3-pro-image',
  'gemini-3-pro-image-preview',
  'gemini-3.1-flash-image-preview',
  'gemini-2.5-flash-image-preview',
  'gemini-2.0-flash-preview-image-generation',
];
const GEMINI_TTS_PREF = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-pro-preview-tts',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.0-flash-preview-tts',
];
const NON_TEXT_RE = /(image|tts|audio|embedding|embed|live|native|computer-use|robotics|veo|imagen|learnlm|gemma)/i;
const NON_IMAGE_RE = /(tts|embedding|embed|veo|imagen|audio|live)/i;

let geminiDiscoveryCache = null;

export function resetAICache() {
  geminiDiscoveryCache = null;
  resetCapabilitiesCache();
}

function cleanBaseUrl(raw, fallback) {
  const value = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function providerConfig(env = {}) {
  const forced = typeof env.AI_PROVIDER === 'string' ? env.AI_PROVIDER.trim().toLowerCase() : '';
  const geminiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  const arkKey = typeof env.ARK_API_KEY === 'string' ? env.ARK_API_KEY.trim() : '';
  let provider = '';
  if (forced === 'gemini' && geminiKey) provider = 'gemini';
  else if (forced === 'ark' && arkKey) provider = 'ark';
  else if (geminiKey) provider = 'gemini';
  else if (arkKey) provider = 'ark';
  if (!provider) return null;

  if (provider === 'gemini') {
    const base = cleanBaseUrl(env.GEMINI_BASE_URL, AI_DEFAULT_BASE_URL);
    if (!base) return null;
    return {
      provider: 'gemini',
      label: 'Google Gemini',
      key: geminiKey,
      base,
      textModel: typeof env.GEMINI_MODEL === 'string' ? env.GEMINI_MODEL.trim() : '',
      imageModel: typeof env.GEMINI_IMAGE_MODEL === 'string' ? env.GEMINI_IMAGE_MODEL.trim() : '',
      ttsModel: typeof env.GEMINI_TTS_MODEL === 'string' ? env.GEMINI_TTS_MODEL.trim() : '',
      voice: (typeof env.GEMINI_TTS_VOICE === 'string' && env.GEMINI_TTS_VOICE.trim()) || 'Kore',
    };
  }

  const base = cleanBaseUrl(env.ARK_BASE_URL, AI_ARK_DEFAULT_BASE_URL);
  if (!base) return null;
  return {
    provider: 'ark',
    label: 'BytePlus ModelArk',
    key: arkKey,
    base,
    textModel: (typeof env.ARK_MODEL === 'string' && env.ARK_MODEL.trim()) || AI_ARK_DEFAULT_MODEL,
    imageModel: '',
    ttsModel: '',
    voice: '',
  };
}

export function emptyCapabilities() {
  return { text: false, vision: false, audio: false, image: false, imageEdit: false, tts: false };
}

function pickModel(ids, preferred, fallbackRe) {
  for (const name of preferred) {
    const exact = ids.find((id) => id === name);
    if (exact) return exact;
  }
  for (const name of preferred) {
    const prefix = ids.find((id) => id.startsWith(name));
    if (prefix) return prefix;
  }
  return fallbackRe ? ids.find((id) => fallbackRe.test(id)) || '' : '';
}

function resolveGeminiModels(cfg, ids) {
  const list = Array.isArray(ids) ? ids : [];
  const textPool = list.filter((id) => !NON_TEXT_RE.test(id) && /^gemini/i.test(id));
  const text = cfg.textModel || pickModel(textPool, GEMINI_TEXT_PREF) || pickModel(list.filter((id) => !NON_TEXT_RE.test(id)), []) || AI_DEFAULT_MODEL;
  const imagePool = list.filter((id) => !NON_IMAGE_RE.test(id));
  const image = cfg.imageModel || pickModel(imagePool, GEMINI_IMAGE_PREF, /(image|nano-banana)/i);
  const tts = cfg.ttsModel || pickModel(list, GEMINI_TTS_PREF, /tts/i);
  return { text, image, tts };
}

async function discoverGemini(cfg, fetchImpl) {
  const now = Date.now();
  if (geminiDiscoveryCache && geminiDiscoveryCache.key === cfg.key && geminiDiscoveryCache.base === cfg.base) {
    const ttl = geminiDiscoveryCache.result.ok ? 10 * 60 * 1000 : 30 * 1000;
    if (now - geminiDiscoveryCache.at < ttl) return geminiDiscoveryCache.result;
  }
  let result = { ok: false, invalid: false, ids: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetchImpl(`${cfg.base}/models?pageSize=1000`, {
      method: 'GET',
      headers: { 'x-goog-api-key': cfg.key, accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      result = { ok: false, invalid: true, ids: [] };
    } else if (response.ok) {
      const data = await response.json().catch(() => null);
      const ids = Array.isArray(data?.models)
        ? data.models
            .filter((model) => Array.isArray(model?.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
            .map((model) => String(model.name || '').replace(/^models\//, ''))
            .filter(Boolean)
        : [];
      result = { ok: true, invalid: false, ids };
    }
  } catch {
    /* réseau indisponible : on garde les modèles par défaut */
  } finally {
    clearTimeout(timer);
  }
  geminiDiscoveryCache = { key: cfg.key, base: cfg.base, at: now, result };
  return result;
}

/** Prépare les modèles disponibles pour ce fournisseur (découverte mise en cache). */
export async function prepareProvider(cfg, fetchImpl) {
  if (cfg.provider !== 'gemini') return { invalid: false, verified: true };
  const discovery = await discoverGemini(cfg, fetchImpl);
  if (discovery.invalid) return { invalid: true, verified: false };
  const models = resolveGeminiModels(cfg, discovery.ids);
  cfg.textModel = models.text;
  cfg.imageModel = models.image;
  cfg.ttsModel = models.tts;
  return { invalid: false, verified: discovery.ok };
}

export function publicLimits(quota, sizes) {
  return {
    text: sizes.text,
    subject: sizes.subject,
    document: sizes.document,
    chatMessages: sizes.chatMessages,
    imageBytes: sizes.imageBytes,
    audioBytes: sizes.audioBytes,
    quota: {
      perMinute: quota.perMinute,
      perIpDay: quota.perIpDay,
      globalDay: quota.globalDay,
      mediaPerIpDay: quota.mediaPerIpDay,
      mediaGlobalDay: quota.mediaGlobalDay,
      weights: quota.weights,
    },
  };
}

/** État public du relais : jamais de clé, jamais d’adresse fournisseur. */
export async function getAIStatus(env, fetchImpl, limits) {
  const cfg = providerConfig(env);
  if (!cfg) {
    return {
      configured: false,
      provider: null,
      providerLabel: '',
      model: null,
      models: { text: '', image: '', tts: '' },
      capabilities: emptyCapabilities(),
      verified: false,
      reason: 'no_key',
      limits,
    };
  }
  if (cfg.provider === 'ark') {
    const model = cfg.textModel || AI_ARK_DEFAULT_MODEL;
    return {
      configured: true,
      provider: 'ark',
      providerLabel: cfg.label,
      model,
      models: { text: model, image: '', tts: '' },
      capabilities: { text: true, vision: true, audio: false, image: false, imageEdit: false, tts: false },
      verified: true,
      reason: '',
      limits,
    };
  }
  const discovery = await discoverGemini(cfg, fetchImpl);
  if (discovery.invalid) {
    return {
      configured: false,
      provider: 'gemini',
      providerLabel: cfg.label,
      model: null,
      models: { text: '', image: '', tts: '' },
      capabilities: emptyCapabilities(),
      verified: false,
      reason: 'invalid_key',
      limits,
    };
  }
  const models = resolveGeminiModels(cfg, discovery.ids);
  cfg.textModel = models.text;
  cfg.imageModel = models.image;
  cfg.ttsModel = models.tts;
  const capabilities = {
    text: true,
    vision: true,
    audio: true,
    image: Boolean(models.image),
    imageEdit: Boolean(models.image),
    tts: Boolean(models.tts),
  };
  const unavailable = {};
  // Aucun appel de génération n’est fait ici : seuls les échecs constatés lors
  // d’une vraie demande sont relus depuis le cache (D1 ou mémoire).
  const cached = await getCachedCapabilities(cfg, env);
  if (cached?.image?.ok === false) {
    capabilities.image = false;
    capabilities.imageEdit = false;
    unavailable.image = cached.image.reason || 'unavailable';
  }
  if (cached?.tts?.ok === false) {
    capabilities.tts = false;
    unavailable.tts = cached.tts.reason || 'unavailable';
  }
  return {
    configured: true,
    provider: 'gemini',
    providerLabel: cfg.label,
    model: models.text,
    models,
    capabilities,
    unavailable,
    verified: discovery.ok,
    reason: discovery.ok ? '' : 'discovery_failed',
    limits,
  };
}

function mapUpstreamError(status, detail = '') {
  const make = (code, message) => new AIError(code[0], message, code[1]);
  if (status === 429) {
    if (/exceeded your current quota|quota exceeded|billing details|rate-limits/i.test(String(detail || ''))) {
      return make([503, 'feature_unavailable'], 'Cette fonctionnalité IA n’est pas disponible avec la clé actuelle (quota du fournisseur insuffisant).');
    }
    return make([429, 'ai_busy'], 'Le modèle IA est très sollicité. Réessayez dans quelques instants.');
  }
  if (status === 401 || status === 403) {
    return make([503, 'ai_auth'], 'Le modèle IA n’est pas disponible pour le moment (clé refusée ou droits insuffisants).');
  }
  if (status === 404) return make([503, 'ai_model_unavailable'], 'Le modèle IA configuré n’est pas disponible avec cette clé.');
  if (status === 400 || status === 422) {
    return make([422, 'ai_rejected'], 'Le modèle IA n’a pas pu traiter cette demande. Reformulez la demande ou réessayez.');
  }
  return make([502, 'ai_upstream'], 'Le modèle IA a renvoyé une erreur. Réessayez.');
}

function normalizeAudio(base64, mime) {
  const lower = String(mime || '').toLowerCase();
  if (/wav|mpeg|mp3|ogg|opus|aac|flac|webm/.test(lower)) {
    const clean = lower.startsWith('audio/') ? lower.split(';')[0] : 'audio/wav';
    return { dataUrl: `data:${clean};base64,${base64}`, mimeType: clean };
  }
  const rateMatch = /rate=(\d+)/i.exec(lower);
  const rate = rateMatch ? Number(rateMatch[1]) : 24000;
  const wav = pcmToWav(base64ToBytes(base64), rate, 1, 16);
  return { dataUrl: `data:audio/wav;base64,${bytesToBase64(wav)}`, mimeType: 'audio/wav' };
}

async function fetchJson(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) throw error;
      data = null;
    }
    return { response, data };
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      throw new AIError(504, 'Le modèle IA met trop de temps à répondre. Réessayez.', 'ai_timeout');
    }
    throw new AIError(502, 'Le modèle IA est momentanément injoignable. Réessayez.', 'ai_unreachable');
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(cfg, req, fetchImpl) {
  const model = req.model || cfg.textModel || AI_DEFAULT_MODEL;
  const base = { contents: req.contents };
  if (req.system) base.systemInstruction = { parts: [{ text: req.system }] };
  const variants = [];

  if (req.kind === 'image') {
    const primary = { responseModalities: ['TEXT', 'IMAGE'] };
    if (req.aspectRatio) primary.imageConfig = { aspectRatio: req.aspectRatio };
    variants.push({ ...base, generationConfig: primary });
    if (req.aspectRatio) variants.push({ ...base, generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } });
  } else if (req.kind === 'tts') {
    const voice = req.voice || cfg.voice || 'Kore';
    variants.push({
      ...base,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    });
    variants.push({
      ...base,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice } } },
    });
  } else {
    const primary = {};
    if (req.maxTokens) primary.maxOutputTokens = req.maxTokens;
    if (req.temperature !== undefined && !/^gemini-(3|4)/i.test(model)) primary.temperature = req.temperature;
    if (req.json) primary.responseMimeType = 'application/json';
    if (/^gemini-3/i.test(model)) primary.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    else if (/^gemini-2\.5/i.test(model) && /flash/i.test(model)) primary.thinkingConfig = { thinkingBudget: 0 };
    variants.push({ ...base, generationConfig: primary });
    const fallback = {};
    if (req.maxTokens) fallback.maxOutputTokens = req.maxTokens;
    if (req.json) fallback.responseMimeType = 'application/json';
    if (Object.keys(fallback).length) variants.push({ ...base, generationConfig: fallback });
  }

  const timeoutMs = req.kind === 'text' && !req.meta?.kind ? 45000 : 90000;
  let response = null;
  let data = null;
  for (let index = 0; index < variants.length; index += 1) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await fetchJson(
        fetchImpl,
        `${cfg.base}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'x-goog-api-key': cfg.key, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(variants[index]),
        },
        timeoutMs,
      );
      response = result.response;
      data = result.data;
      if (attempt < 2 && [500, 502, 503, 504].includes(response.status)) {
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      break;
    }
    if (response.status === 400 && index < variants.length - 1) continue;
    break;
  }

  if (!response.ok) throw mapUpstreamError(Number(response.status) || 502, data?.error?.message || data?.error?.status || '');

  const candidate = data?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts
    .filter((part) => part && part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
  const inlineOf = (part) => part?.inlineData || part?.inline_data || null;
  const imagePart = parts.map(inlineOf).find((inline) => inline && typeof inline.data === 'string' && /^image\//i.test(inline.mimeType || inline.mime_type || ''));
  const audioPart = parts.map(inlineOf).find((inline) => inline && typeof inline.data === 'string' && /^audio\//i.test(inline.mimeType || inline.mime_type || ''));
  const finish = candidate?.finishReason || '';
  const block = data?.promptFeedback?.blockReason || '';
  const actualModel = data?.modelVersion || model;

  if (req.kind === 'image') {
    if (!imagePart) {
      if (block || /SAFETY|PROHIBITED|BLOCK/i.test(finish)) {
        throw new AIError(422, 'Le modèle IA a refusé de générer cette image. Modifiez la description.', 'ai_blocked');
      }
      throw new AIError(502, 'Le modèle IA n’a pas renvoyé d’image. Reformulez la description.', 'ai_empty_image');
    }
    const mime = imagePart.mimeType || imagePart.mime_type || 'image/png';
    return {
      text,
      model: actualModel,
      image: { dataUrl: `data:${mime};base64,${imagePart.data}`, mimeType: mime },
    };
  }

  if (req.kind === 'tts') {
    if (!audioPart) throw new AIError(502, 'Le modèle IA n’a pas renvoyé de voix. Réessayez.', 'ai_empty_audio');
    const rawMime = audioPart.mimeType || audioPart.mime_type || 'audio/wav';
    return { text: '', model: actualModel, audio: normalizeAudio(audioPart.data, rawMime) };
  }

  if (!text) {
    if (block || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/i.test(finish)) {
      throw new AIError(422, 'Le modèle IA a refusé de traiter cette demande. Reformulez-la.', 'ai_blocked');
    }
    throw new AIError(502, 'Le modèle IA a renvoyé une réponse vide. Réessayez.', 'ai_empty');
  }
  return { text, model: actualModel };
}

function extractArkText(data) {
  const content = data?.choices?.[0]?.message?.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    text = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && typeof part.content === 'string') return part.content;
        return '';
      })
      .join('');
  }
  return stripOuterFence(text.trim());
}

async function callArk(cfg, req, fetchImpl) {
  if (req.kind !== 'text') {
    throw new AIError(503, 'Cette fonctionnalité n’est pas disponible avec le fournisseur IA configuré.', 'feature_unavailable');
  }
  const messages = [];
  if (req.system) messages.push({ role: 'system', content: req.system });
  for (const content of req.contents) {
    const role = content.role === 'assistant' || content.role === 'model' ? 'assistant' : 'user';
    const texts = [];
    const images = [];
    for (const part of content.parts || []) {
      if (typeof part.text === 'string') texts.push(part.text);
      else if (part.inlineData || part.inline_data || part.inline) {
        const inline = part.inlineData || part.inline_data || part.inline;
        const mime = inline.mimeType || inline.mime_type || '';
        if (/^image\//i.test(mime)) {
          images.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${inline.data}` } });
        } else {
          throw new AIError(503, 'Les fichiers audio ne sont pas pris en charge par le fournisseur IA configuré.', 'feature_unavailable');
        }
      }
    }
    const messageContent = images.length
      ? [...texts.map((text) => ({ type: 'text', text })), ...images]
      : texts.join('\n');
    messages.push({ role, content: messageContent });
  }
  const model = req.model || cfg.textModel || AI_ARK_DEFAULT_MODEL;
  const body = {
    model,
    messages,
    max_tokens: req.maxTokens || 2000,
    temperature: req.temperature ?? 0.6,
    stream: false,
  };
  if (req.json) body.response_format = { type: 'json_object' };
  if (/^(seed|dola|doubao)/i.test(model)) body.thinking = { type: 'disabled' };

  const { response, data } = await fetchJson(
    fetchImpl,
    `${cfg.base}/chat/completions`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    },
    req.meta?.kind ? 60000 : 30000,
  );
  if (!response.ok) throw mapUpstreamError(Number(response.status) || 502, data?.error?.message || '');
  const text = extractArkText(data);
  if (!text) throw new AIError(502, 'Le modèle IA a renvoyé une réponse vide. Réessayez.', 'ai_empty');
  return { text, model: typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : model };
}

export async function executeProviderTask(cfg, req, fetchImpl) {
  if (cfg.provider === 'gemini') return callGemini(cfg, req, fetchImpl);
  return callArk(cfg, req, fetchImpl);
}
