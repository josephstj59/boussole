/* Capacités multimédias du fournisseur (images, voix).
   Aucun test automatique n’est lancé à l’ouverture du site : il consommerait
   des crédits de génération sans demande réelle. Les capacités sont déduites
   des modèles disponibles, puis un échec constaté lors d’une vraie demande
   (quota, modèle refusé, réponse sans média…) est mémorisé 24 h dans D1 si
   disponible. */

const CAP_TTL_MS = 24 * 60 * 60 * 1000;
const capsMemory = new Map();
const capsSchemaReady = new WeakMap();

async function ensureCapsSchema(db) {
  if (!db || typeof db.prepare !== 'function') return false;
  let ready = capsSchemaReady.get(db);
  if (!ready) {
    ready = Promise.resolve()
      .then(() => db.prepare('CREATE TABLE IF NOT EXISTS ai_caps (key TEXT PRIMARY KEY, value TEXT NOT NULL, checked_at INTEGER NOT NULL)').run())
      .then(() => true)
      .catch(() => {
        capsSchemaReady.delete(db);
        return false;
      });
    capsSchemaReady.set(db, ready);
  }
  return ready;
}

async function readCached(env, key) {
  const now = Date.now();
  const memory = capsMemory.get(key);
  if (memory && now - memory.at < CAP_TTL_MS) return memory.value;
  const db = env?.DB;
  if (db && typeof db.prepare === 'function') {
    try {
      if (await ensureCapsSchema(db)) {
        const row = await db.prepare('SELECT value, checked_at FROM ai_caps WHERE key = ?1').bind(key).first();
        if (row && now - Number(row.checked_at) < CAP_TTL_MS) {
          try {
            const value = JSON.parse(row.value);
            capsMemory.set(key, { at: Number(row.checked_at), value });
            return value;
          } catch {
            /* valeur illisible : on ignore ce cache */
          }
        }
      }
    } catch {
      /* D1 indisponible : cache mémoire seulement */
    }
  }
  return null;
}

async function writeCached(env, key, value) {
  const now = Date.now();
  capsMemory.set(key, { at: now, value });
  const db = env?.DB;
  if (db && typeof db.prepare === 'function') {
    try {
      if (await ensureCapsSchema(db)) {
        await db
          .prepare('INSERT INTO ai_caps (key, value, checked_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, checked_at = ?3')
          .bind(key, JSON.stringify(value), now)
          .run();
      }
    } catch {
      /* D1 indisponible : le cache mémoire suffit pour cet isolat */
    }
  }
}

/** Vide le cache mémoire des capacités (tests, changement de configuration). */
export function resetCapabilitiesCache() {
  capsMemory.clear();
}

function capabilityKey(cfg) {
  return `caps:gemini:${cfg.textModel}:${cfg.imageModel}:${cfg.ttsModel}:${cfg.voice}`;
}

/** Capacités négatives mémorisées, lues sans aucun appel au modèle. */
export async function getCachedCapabilities(cfg, env) {
  if (!cfg || cfg.provider !== 'gemini') return null;
  if (!cfg.imageModel && !cfg.ttsModel) return null;
  return readCached(env, capabilityKey(cfg));
}

/** Mémorise qu’une capacité vient d’échouer lors d’une vraie demande. */
export async function noteCapabilityFailure(cfg, env, kind, reason) {
  if (!cfg || cfg.provider !== 'gemini' || !['image', 'tts'].includes(kind) || !reason) return;
  const key = capabilityKey(cfg);
  const current = (await readCached(env, key)) || {};
  const next = { ...current, [kind]: { ok: false, reason } };
  await writeCached(env, key, next);
}
