/* Petits utilitaires partagés par le relais IA (Worker uniquement). */

export const str = (value, max = 0) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return max > 0 ? text.slice(0, max) : text;
};

export const fail = (status, message, code) => ({ error: { status, message, code } });

export const dataBlock = (label, text) => `\n\n<<<${label}>>>\n${text}\n<<<FIN>>>`;

export class AIError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'AIError';
    this.status = status;
    this.code = code;
  }
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

/** Décode une data URL base64 (image, audio) avec contrôle du type et de la taille. */
export function parseDataUrl(value, { maxBytes = 0, allow = [] } = {}) {
  if (typeof value !== 'string') return null;
  const match = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(value.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  if (allow.length && !allow.includes(mime)) return null;
  const base64 = match[2].replace(/\s+/g, '');
  if (!base64 || base64.length % 4 === 1) return null;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const bytes = Math.floor((base64.length * 3) / 4) - padding;
  if (maxBytes && bytes > maxBytes) return { tooLarge: true, mime, base64, bytes };
  return { mime, base64, bytes };
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Ajoute un en-tête WAV à un flux PCM 16 bits (mono) renvoyé par certains modèles TTS. */
export function pcmToWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const writeStr = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  const byteRate = (sampleRate * channels * bits) / 8;
  const blockAlign = (channels * bits) / 8;
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bits, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(header, 0);
  out.set(pcm, 44);
  return out;
}

/** Extrait un objet JSON même si le modèle l’a entouré de texte ou de balises Markdown. */
export function parseJsonLoose(text) {
  let value = String(text || '').trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(value);
  if (fenced) value = fenced[1].trim();
  try {
    return JSON.parse(value);
  } catch {
    /* on tente d’isoler l’objet */
  }
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(value.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/** Nettoie une réponse texte : retire les blocs Markdown d’encadrement complets. */
export function stripOuterFence(text) {
  let value = String(text || '').trim();
  const fenced = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/.exec(value);
  if (fenced) value = fenced[1].trim();
  return value;
}
