/* --------------------------------------------------------------------------
   Boussole — client du relais IA (/api/ai).
   Aucune clé API n’est présente ici : le navigateur envoie seulement la tâche,
   le texte et les options. Le Worker garde la clé dans son environnement.

   Règle d’économie (outils existants et futurs) :
   - l’IA n’est appelée que sur une action explicite de l’utilisateur ;
   - les traitements classiques (calculs, conversions, fichiers, chiffrement,
     extraction, générateurs simples) restent locaux et n’importent pas ce module ;
   - un résultat texte identique est réutilisé 15 min dans l’onglet et une
     requête identique déjà en cours n’est pas relancée ;
   - images, audio, vision et générateurs créatifs ne sont pas mis en cache.
-------------------------------------------------------------------------- */

const endpoint = () => new URL('/api/ai', globalThis.location?.origin || 'http://localhost').toString();

const makeError = (message, code) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const EMPTY_CAPABILITIES = Object.freeze({
  text: false, vision: false, audio: false, image: false, imageEdit: false, tts: false,
});

const offlineStatus = () => ({
  configured: false,
  model: '',
  provider: '',
  providerLabel: '',
  capabilities: { ...EMPTY_CAPABILITIES },
  disabled: {},
  verified: false,
  reason: '',
  limits: null,
  unreachable: true,
});

const STATUS_CACHE_KEY = 'boussole:ai-status:v1';
const STATUS_CACHE_TTL_MS = 5 * 60 * 1000;
const RESULT_CACHE_PREFIX = 'boussole:ai-result:v1:';
const RESULT_CACHE_TTL_MS = 15 * 60 * 1000;
const RESULT_CACHE_MAX_CHARS = 100000;
const RESULT_CACHE_MAX_ENTRIES = 12;
const NO_CACHE_TASKS = new Set(['image', 'tts', 'audio', 'vision']);
// Générateurs créatifs : un nouveau clic doit pouvoir produire une variante.
const NO_CACHE_SKILLS = new Set([
  'meme-captions', 'fortune', 'excuse', 'random-life', 'brainrot', 'conspiracy', 'fake-news',
  'search-history', 'fake-google', 'username', 'ideas', 'video-ideas', 'catchy-titles',
  'roast', 'script-video', 'podcast-script',
]);
const memoryResults = new Map();
const inflight = new Map();

function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

function readStoredJSON(key) {
  const store = sessionStore();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredJSON(key, value) {
  const store = sessionStore();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* quota plein ou stockage bloqué : le cache mémoire suffit */
  }
}

function removeStored(key) {
  const store = sessionStore();
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    /* rien à nettoyer */
  }
}

function parseLimits(raw) {
  const quota = raw && typeof raw === 'object' ? raw.quota : null;
  if (!quota || typeof quota !== 'object') return null;
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  return {
    quota: {
      perMinute: num(quota.perMinute),
      perIpDay: num(quota.perIpDay),
      globalDay: num(quota.globalDay),
      mediaPerIpDay: num(quota.mediaPerIpDay),
      mediaGlobalDay: num(quota.mediaGlobalDay),
    },
  };
}

/** Vide les caches locaux IA (tests, effacement des données). */
export function resetAIClientCache() {
  memoryResults.clear();
  inflight.clear();
  removeStored(STATUS_CACHE_KEY);
  const store = sessionStore();
  if (!store) return;
  try {
    const keys = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name && name.startsWith(RESULT_CACHE_PREFIX)) keys.push(name);
    }
    keys.forEach((name) => store.removeItem(name));
  } catch {
    /* stockage indisponible */
  }
}

/** État public du relais (jamais de clé ni d’adresse fournisseur). */
export async function getAIStatus({ timeoutMs = 12000, force = false } = {}) {
  if (!force) {
    const cached = readStoredJSON(STATUS_CACHE_KEY);
    if (cached && cached.at && Date.now() - cached.at < STATUS_CACHE_TTL_MS && cached.status) {
      return cached.status;
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint(), {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return offlineStatus();
    const data = await response.json();
    const caps = data?.capabilities || {};
    const status = {
      configured: data?.configured === true,
      model: typeof data?.model === 'string' ? data.model : '',
      provider: typeof data?.provider === 'string' ? data.provider : '',
      providerLabel: typeof data?.providerLabel === 'string' ? data.providerLabel : '',
      capabilities: {
        text: caps.text === true,
        vision: caps.vision === true,
        audio: caps.audio === true,
        image: caps.image === true,
        imageEdit: caps.imageEdit === true,
        tts: caps.tts === true,
      },
      disabled: data?.unavailable && typeof data.unavailable === 'object' ? data.unavailable : {},
      verified: data?.verified === true,
      reason: typeof data?.reason === 'string' ? data.reason : '',
      limits: parseLimits(data?.limits),
      unreachable: false,
    };
    // Seules les réponses valides du serveur sont mises en cache 5 min dans
    // l’onglet : ouvrir plusieurs outils ne relance pas la vérification.
    writeStoredJSON(STATUS_CACHE_KEY, { at: Date.now(), status });
    return status;
  } catch {
    return offlineStatus();
  } finally {
    clearTimeout(timer);
  }
}

function stableString(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableString).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableString(value[key])}`).join(',')}}`;
}

function hashString(text) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

function requestCacheKey(task, payload) {
  const text = stableString({ task, ...payload });
  return `${task}:${text.length}:${hashString(text)}`;
}

function isCacheable(task, payload) {
  if (NO_CACHE_TASKS.has(task)) return false;
  if (task === 'skill' && NO_CACHE_SKILLS.has(payload?.skill)) return false;
  return true;
}

function readResultCache(key) {
  const now = Date.now();
  const memory = memoryResults.get(key);
  if (memory) {
    if (now - memory.at <= RESULT_CACHE_TTL_MS) return memory.result;
    memoryResults.delete(key);
  }
  const stored = readStoredJSON(RESULT_CACHE_PREFIX + key);
  if (!stored || !stored.at || now - stored.at > RESULT_CACHE_TTL_MS || !stored.result) {
    if (stored) removeStored(RESULT_CACHE_PREFIX + key);
    return null;
  }
  memoryResults.set(key, { at: stored.at, result: stored.result });
  return stored.result;
}

function writeResultCache(key, result) {
  let serialized;
  try {
    serialized = JSON.stringify({ at: Date.now(), result });
  } catch {
    return;
  }
  if (serialized.length > RESULT_CACHE_MAX_CHARS) return;
  const at = Date.now();
  memoryResults.set(key, { at, result });
  if (memoryResults.size > RESULT_CACHE_MAX_ENTRIES) {
    const oldest = memoryResults.keys().next().value;
    if (oldest !== undefined) memoryResults.delete(oldest);
  }
  const store = sessionStore();
  if (!store) return;
  try {
    const stale = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (!name || !name.startsWith(RESULT_CACHE_PREFIX)) continue;
      const entry = readStoredJSON(name);
      if (!entry || !entry.at || at - entry.at > RESULT_CACHE_TTL_MS) stale.push(name);
    }
    stale.forEach((name) => store.removeItem(name));
    let count = 0;
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name && name.startsWith(RESULT_CACHE_PREFIX)) count += 1;
    }
    if (count >= RESULT_CACHE_MAX_ENTRIES) {
      let oldestName = '';
      let oldestAt = Infinity;
      for (let i = 0; i < store.length; i += 1) {
        const name = store.key(i);
        if (!name || !name.startsWith(RESULT_CACHE_PREFIX)) continue;
        const entry = readStoredJSON(name);
        if (entry && entry.at < oldestAt) {
          oldestAt = entry.at;
          oldestName = name;
        }
      }
      if (oldestName) store.removeItem(oldestName);
    }
    store.setItem(RESULT_CACHE_PREFIX + key, serialized);
  } catch {
    /* quota de stockage atteint : le cache mémoire suffit pour l’onglet */
  }
}

/**
 * Envoie une tâche au relais.
 * Renvoie { text, model, data, image, audio, checks, score, page, pages, sources, fetchedAt, video, place }.
 * `cached: true` indique qu’aucun nouvel appel IA n’a été fait (cache ou requête en cours).
 */
export async function callAI(task, payload, { timeoutMs = 70000, cache = true } = {}) {
  const cacheable = cache && isCacheable(task, payload);
  const key = cacheable ? requestCacheKey(task, payload) : '';
  if (cacheable) {
    const hit = readResultCache(key);
    if (hit) return { ...hit, cached: true };
    const pending = inflight.get(key);
    if (pending) {
      const shared = await pending;
      return { ...shared, cached: true };
    }
  }

  const run = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const timeoutMessage = 'Le modèle IA met trop de temps à répondre. Réessayez dans un instant.';
    try {
      let response;
      try {
        response = await fetch(endpoint(), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ task, ...payload }),
          signal: controller.signal,
          cache: 'no-store',
        });
      } catch (error) {
        if (error?.name === 'AbortError' || controller.signal.aborted) throw makeError(timeoutMessage, 'timeout');
        throw makeError('Impossible de joindre le relais IA. Vérifiez votre connexion puis réessayez.', 'network');
      }

      let data = null;
      try {
        data = await response.json();
      } catch (error) {
        if (error?.name === 'AbortError' || controller.signal.aborted) throw makeError(timeoutMessage, 'timeout');
        /* réponse non JSON : traitée comme une erreur générique ci-dessous */
      }

      if (!response.ok) {
        const message = typeof data?.error === 'string' && data.error
          ? data.error
          : 'Le modèle IA n’a pas pu répondre. Réessayez dans un instant.';
        const failure = makeError(message, typeof data?.code === 'string' ? data.code : `http_${response.status}`);
        failure.status = response.status;
        throw failure;
      }

      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      const result = {
        text,
        model: typeof data?.model === 'string' ? data.model : '',
        data: data?.data ?? null,
        image: data?.image ?? null,
        audio: data?.audio ?? null,
        checks: Array.isArray(data?.checks) ? data.checks : null,
        score: typeof data?.score === 'number' ? data.score : null,
        page: data?.page ?? null,
        pages: data?.pages ?? null,
        sources: Array.isArray(data?.sources) ? data.sources : [],
        fetchedAt: typeof data?.fetchedAt === 'string' ? data.fetchedAt : '',
        video: data?.video ?? null,
        place: data?.place ?? null,
        weather: data?.weather ?? null,
      };
      const hasContent = text || result.data !== null || result.image || result.audio || result.checks || result.page || result.pages;
      if (!hasContent) throw makeError('Le modèle IA a renvoyé une réponse vide. Réessayez dans un instant.', 'empty');
      if (cacheable) writeResultCache(key, result);
      return result;
    } finally {
      clearTimeout(timer);
    }
  })();

  if (cacheable) {
    inflight.set(key, run);
    run
      .finally(() => {
        if (inflight.get(key) === run) inflight.delete(key);
      })
      .catch(() => {});
  }
  const result = await run;
  return { ...result, cached: false };
}

/** Champ « Moteur » commun aux trois outils IA historiques. */
export function aiEngineField() {
  return {
    id: 'engine',
    label: 'Moteur',
    type: 'select',
    default: 'local',
    options: [
      { value: 'ai', label: 'IA — modèle en ligne (sur demande)' },
      { value: 'local', label: 'Local — sans IA (par défaut)' },
    ],
    hint: 'Vérification du modèle IA…',
  };
}

/**
 * Interroge l’état public de /api/ai (sans appel au modèle) et laisse le mode
 * local par défaut. L’utilisateur choisit explicitement le mode IA s’il le
 * souhaite : aucun crédit n’est consommé à l’ouverture.
 */
export async function bindAIEngine(root) {
  const select = root.querySelector('[data-field="engine"]');
  if (!select) return null;
  const hint = select.closest('.field')?.querySelector('.hint');
  const aiOption = [...select.options].find((option) => option.value === 'ai');
  if (aiOption) aiOption.disabled = true;
  if (hint) hint.textContent = 'Vérification du modèle IA…';

  let status = offlineStatus();
  const paint = () => {
    if (!hint) return;
    if (!status.configured) {
      hint.textContent = status.unreachable
        ? 'Relais IA injoignable : le mode local reste disponible, sans envoi.'
        : 'Modèle IA non configuré sur le serveur : le mode local est utilisé, sans envoi.';
      return;
    }
    if (select.value === 'ai') {
      const quota = status.limits?.quota;
      const quotaText = quota && quota.perIpDay ? ` Quota : ${quota.perIpDay} demandes par jour et par connexion.` : '';
      hint.textContent = `Mode IA : le texte est envoyé au relais Boussole puis à ${status.providerLabel || 'l’IA'}.${quotaText}`;
    } else {
      hint.textContent = 'Mode local par défaut : le texte reste dans votre navigateur, sans IA ni crédit utilisé. Choisissez « IA » pour envoyer le texte au modèle (1 demande décomptée du quota).';
    }
  };

  let touched = false;
  select.addEventListener('change', () => {
    touched = true;
    paint();
  });
  status = await getAIStatus();
  if (aiOption) aiOption.disabled = !status.configured;
  if (!status.configured && select.value === 'ai') select.value = 'local';
  paint();
  return { ...status, touched, engine: select.value };
}
