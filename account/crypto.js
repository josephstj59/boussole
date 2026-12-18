/* Boussole — chiffrement des jetons Google Agenda avant stockage Supabase.
   Le jeton de rafraîchissement n’est jamais écrit en clair dans la base :
   il est chiffré en AES-256-GCM avec TOKEN_ENCRYPTION_KEY (32 octets, base64),
   secret conservé uniquement dans les variables du Worker Cloudflare. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(String(value || ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function parseEncryptionKey(keyBase64) {
  if (typeof keyBase64 !== 'string' || !keyBase64.trim()) {
    throw new Error('TOKEN_ENCRYPTION_KEY manquant.');
  }
  let bytes;
  try {
    bytes = fromBase64(keyBase64.trim());
  } catch {
    throw new Error('TOKEN_ENCRYPTION_KEY invalide : base64 attendu.');
  }
  if (bytes.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY invalide : 32 octets attendus (ouvrez la commande de génération du guide).');
  }
  return bytes;
}

export function isValidEncryptionKey(keyBase64) {
  try {
    parseEncryptionKey(keyBase64);
    return true;
  } catch {
    return false;
  }
}

async function importKey(keyBase64) {
  const bytes = parseEncryptionKey(keyBase64);
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Chiffre un texte secret. Format de sortie : v1.<iv base64>.<chiffré base64>. */
export async function encryptSecret(plaintext, keyBase64) {
  const key = await importKey(keyBase64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(String(plaintext)),
  );
  return `v1.${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(payload, keyBase64) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Jeton chiffré illisible : reconnectez Google Agenda.');
  }
  const key = await importKey(keyBase64);
  const iv = fromBase64(parts[1]);
  const cipher = fromBase64(parts[2]);
  if (iv.length !== 12 || cipher.length < 16) {
    throw new Error('Jeton chiffré illisible : reconnectez Google Agenda.');
  }
  try {
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return decoder.decode(decrypted);
  } catch {
    throw new Error('Jeton Google Agenda indéchiffrable (clé serveur modifiée ?) : reconnectez Google Agenda.');
  }
}
