/* Boussole — logique pure de synchronisation des données locales.
   Le navigateur garde une copie de référence (base) de ce qui a été synchronisé
   avec Supabase. Chaque clé est comparée localement et côté serveur pour
   propager les créations, modifications et suppressions sans écraser une
   modification plus récente de l’autre appareil. */

export const SYNC_META_KEY = 'boussole:sync:meta:v1';
export const SYNC_TIMES_KEY = 'boussole:sync:times:v1';
export const SYNC_TABLE = 'boussole_sync_documents';

const SYNC_PREFIX = 'boussole:';
const EXCLUDED_PREFIXES = [
  'boussole:sync:',
  'boussole:calendar:',
  'boussole:account:',
  // Jetons de gestion du partage : liés à ce navigateur (voir outils Partager).
  'boussole:links:v1',
  'boussole:transfers:v1',
];

/** Une clé locale est synchronisable si elle appartient à Boussole et ne fait
    pas partie des données techniques ou des jetons propres au navigateur. */
export function isSyncableKey(key) {
  if (typeof key !== 'string' || !key.startsWith(SYNC_PREFIX)) return false;
  if (key.length > 200) return false;
  return !EXCLUDED_PREFIXES.some((prefix) => key === prefix || key.startsWith(prefix.endsWith(':') ? prefix : `${prefix}`));
}

export function sanitizeBase(value) {
  const base = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  for (const [key, entry] of Object.entries(value)) {
    if (!isSyncableKey(key) || !entry || typeof entry !== 'object') continue;
    const deleted = Boolean(entry.deleted) || entry.value === null || entry.value === undefined;
    base[key] = {
      value: deleted ? null : String(entry.value),
      deleted,
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null,
    };
  }
  return base;
}

export function sanitizeLocalTimes(value) {
  const times = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return times;
  for (const [key, time] of Object.entries(value)) {
    if (!isSyncableKey(key)) continue;
    const numeric = Number(time);
    if (Number.isFinite(numeric) && numeric > 0) times[key] = numeric;
  }
  return times;
}

/** Fusionne plusieurs cartes d’horodatages en gardant le plus récent par clé. */
export function mergeLocalTimes(...sources) {
  const merged = {};
  for (const source of sources) {
    const clean = sanitizeLocalTimes(source);
    for (const [key, time] of Object.entries(clean)) {
      if (!merged[key] || time > merged[key]) merged[key] = time;
    }
  }
  return merged;
}

function baseSignature(entry) {
  if (!entry) return null;
  if (entry.updatedAt) return entry.updatedAt;
  return entry.deleted || entry.value === null ? null : `local:${entry.value}`;
}

/**
 * Compare le stockage local, la base de référence et les lignes Supabase.
 *
 * @param {object} input
 * @param {Record<string, string>} input.local clés locales (valeurs brutes)
 * @param {object} input.base dernière copie synchronisée (issue de sanitizeBase)
 * @param {Array<{doc_key:string,value:string|null,deleted:boolean,updated_at:string}>} input.server lignes Supabase
 * @param {Record<string, number>} input.localTimes horodatage local des modifications
 * @returns {{
 *   writesLocal: Array<{key:string, value:string|null}>,
 *   pushes: Array<{doc_key:string, value:string|null, deleted:boolean}>,
 *   base: object,
 *   unchanged: string[]
 * }}
 */
export function buildSyncPlan({ local = {}, base = {}, server = [], localTimes = {} } = {}) {
  const localMap = new Map();
  for (const [key, value] of Object.entries(local || {})) {
    if (isSyncableKey(key) && typeof value === 'string') localMap.set(key, value);
  }
  const serverMap = new Map();
  for (const row of Array.isArray(server) ? server : []) {
    if (!row || !isSyncableKey(row.doc_key)) continue;
    const updatedAt = typeof row.updated_at === 'string' ? row.updated_at : null;
    if (!updatedAt) continue;
    const deleted = Boolean(row.deleted) || row.value === null || row.value === undefined;
    serverMap.set(row.doc_key, {
      value: deleted ? null : String(row.value),
      deleted,
      updatedAt,
    });
  }
  const cleanBase = sanitizeBase(base);
  const times = sanitizeLocalTimes(localTimes);
  const keys = new Set([...localMap.keys(), ...serverMap.keys(), ...Object.keys(cleanBase)]);
  const writesLocal = [];
  const pushes = [];
  const nextBase = {};
  const unchanged = [];

  const applyServer = (key, remote) => {
    if (!remote || remote.deleted || remote.value === null) {
      writesLocal.push({ key, value: null });
    } else {
      writesLocal.push({ key, value: remote.value });
    }
    nextBase[key] = remote
      ? { value: remote.deleted ? null : remote.value, deleted: remote.deleted, updatedAt: remote.updatedAt }
      : { value: null, deleted: true, updatedAt: null };
  };

  for (const key of keys) {
    const hasLocal = localMap.has(key);
    const localVal = hasLocal ? localMap.get(key) : null;
    const baseEntry = cleanBase[key] || null;
    const serverEntry = serverMap.get(key) || null;
    const baseVal = baseEntry ? (baseEntry.deleted ? null : baseEntry.value) : null;
    const baseIsTombstone = Boolean(baseEntry && (baseEntry.deleted || baseEntry.value === null));

    // Une entrée absente et une entrée supprimée (valeur nulle) sont équivalentes.
    const localChanged = baseEntry
      ? localVal !== baseVal
      : hasLocal && localVal !== null;

    const remoteChanged = baseEntry
      ? baseSignature(baseEntry) !== baseSignature(serverEntry)
      : Boolean(serverEntry);

    const serverVal = serverEntry ? (serverEntry.deleted ? null : serverEntry.value) : null;

    if (!localChanged && !remoteChanged) {
      if (baseEntry) nextBase[key] = { ...baseEntry };
      else if (serverEntry) nextBase[key] = { ...serverEntry };
      unchanged.push(key);
      continue;
    }

    if (localChanged && !remoteChanged) {
      const deleted = localVal === null;
      pushes.push({ doc_key: key, value: deleted ? null : localVal, deleted });
      continue;
    }

    if (!localChanged && remoteChanged) {
      if (localVal === serverVal && (serverVal !== null || !baseIsTombstone)) {
        // Même contenu des deux côtés : on aligne simplement la base.
        nextBase[key] = serverEntry
          ? { ...serverEntry }
          : { value: null, deleted: true, updatedAt: null };
        if (!serverEntry) {
          // Le serveur n’a plus la ligne et le local n’a rien : rien à réécrire.
          unchanged.push(key);
        } else {
          unchanged.push(key);
        }
        continue;
      }
      applyServer(key, serverEntry);
      continue;
    }

    // Les deux côtés ont changé : le plus récent gagne (le serveur gagne en cas d’égalité).
    if (localVal === serverVal) {
      nextBase[key] = serverEntry
        ? { ...serverEntry }
        : { value: null, deleted: true, updatedAt: null };
      unchanged.push(key);
      continue;
    }
    const localTime = Number(times[key]) || 0;
    const serverTime = serverEntry?.updatedAt ? Date.parse(serverEntry.updatedAt) || 0 : 0;
    if (localTime > serverTime) {
      const deleted = localVal === null;
      pushes.push({ doc_key: key, value: deleted ? null : localVal, deleted });
    } else {
      applyServer(key, serverEntry);
    }
  }

  return { writesLocal, pushes, base: nextBase, unchanged };
}

/** Intègre les lignes renvoyées par Supabase après un upsert dans la base locale. */
export function finalizeSyncBase(plan, pushedRows = []) {
  const base = { ...(plan?.base || {}) };
  const pushedKeys = new Set((plan?.pushes || []).map((row) => row.doc_key));
  for (const row of Array.isArray(pushedRows) ? pushedRows : []) {
    if (!row || !isSyncableKey(row.doc_key) || !pushedKeys.has(row.doc_key)) continue;
    const deleted = Boolean(row.deleted) || row.value === null || row.value === undefined;
    base[row.doc_key] = {
      value: deleted ? null : String(row.value),
      deleted,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  }
  return base;
}

/**
 * Retire les horodatages des clés synchronisées, mais conserve ceux des
 * modifications survenues pendant la synchronisation (plus récents que
 * l’instantané `previous`).
 */
export function nextLocalTimesAfterSync(previous = {}, plan, { latestTimes = null } = {}) {
  const before = sanitizeLocalTimes(previous);
  const times = { ...before };
  for (const write of plan?.writesLocal || []) delete times[write.key];
  for (const push of plan?.pushes || []) delete times[push.doc_key];
  const latest = sanitizeLocalTimes(latestTimes);
  for (const [key, time] of Object.entries(latest)) {
    if (!before[key] || time > before[key]) times[key] = time;
  }
  return times;
}
