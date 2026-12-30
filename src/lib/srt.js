/* Boussole — lecture, écriture et synchronisation de sous-titres SRT.
   Fonctions pures (utilisées par l’éditeur SRT et le synchroniseur). */

const pad = (value, size = 2) => String(value).padStart(size, '0');

/** Convertit « 00:01:02,500 » (ou variantes) en millisecondes. */
export function parseSrtTimestamp(text) {
  const value = String(text ?? '').trim().replace('.', ',');
  const match = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})$/.exec(value);
  if (!match) return null;
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = match[4];
  const ms = Number(fraction.padEnd(3, '0').slice(0, 3));
  if (minutes > 59 || seconds > 59) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
}

export function formatSrtTimestamp(ms, { separator = ',' } = {}) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

export function formatShortTime(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 100) / 10);
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return minutes ? `${minutes} min ${seconds.toFixed(1).replace('.', ',')} s` : `${seconds.toFixed(1).replace('.', ',')} s`;
}

function splitBlocks(text) {
  const normalized = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  return normalized.split(/\n{2,}/).map((block) => block.replace(/^\n+|\n+$/g, '')).filter((block) => block.trim());
}

/** Lit un fichier SRT. Les blocs illisibles sont signalés, pas fatals. */
export function parseSrt(text) {
  const blocks = splitBlocks(text);
  const cues = [];
  const warnings = [];
  let skipped = 0;
  blocks.forEach((block, blockIndex) => {
    const lines = block.split('\n');
    let cursor = 0;
    if (/^\s*\d+\s*$/.test(lines[0] || '') && lines.length > 1) cursor = 1;
    const timeLineIndex = lines.findIndex((line, index) => index >= cursor && line.includes('-->'));
    if (timeLineIndex < 0) {
      skipped += 1;
      warnings.push(`Bloc ${blockIndex + 1} ignoré : ligne de temps « --> » introuvable.`);
      return;
    }
    const [rawStart, rawRest] = lines[timeLineIndex].split('-->');
    const start = parseSrtTimestamp(rawStart);
    const end = parseSrtTimestamp(String(rawRest || '').trim().split(/\s+/)[0]);
    if (start === null || end === null) {
      skipped += 1;
      warnings.push(`Bloc ${blockIndex + 1} ignoré : horodatage invalide (« ${lines[timeLineIndex].trim().slice(0, 60)} »).`);
      return;
    }
    const body = lines.slice(timeLineIndex + 1).join('\n').trim();
    if (end < start) warnings.push(`Bloc ${blockIndex + 1} : la fin précède le début.`);
    cues.push({ index: cues.length + 1, start, end, text: body });
  });
  return { cues, warnings, skipped };
}

export function normalizeCueText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
}

export function sortCues(cues) {
  return cues
    .map((cue, position) => ({ cue, position }))
    .sort((a, b) => a.cue.start - b.cue.start || a.cue.end - b.cue.end || a.position - b.position)
    .map((entry) => entry.cue);
}

/** Produit un texte SRT propre et renuméroté. */
export function formatSrt(cues, { renumber = true } = {}) {
  const ordered = Array.isArray(cues) ? cues : [];
  const blocks = ordered.map((cue, position) => {
    const start = Math.max(0, Math.round(Number(cue.start) || 0));
    const end = Math.max(start, Math.round(Number(cue.end) || 0));
    return `${renumber ? position + 1 : cue.index || position + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${normalizeCueText(cue.text)}\n`;
  });
  return blocks.join('\n').trimEnd() + (blocks.length ? '\n' : '');
}

export function toVtt(cues) {
  const blocks = (Array.isArray(cues) ? cues : []).map((cue, position) => {
    const start = Math.max(0, Math.round(Number(cue.start) || 0));
    const end = Math.max(start, Math.round(Number(cue.end) || 0));
    return `${position + 1}\n${formatSrtTimestamp(start, { separator: '.' })} --> ${formatSrtTimestamp(end, { separator: '.' })}\n${normalizeCueText(cue.text)}\n`;
  });
  return `WEBVTT\n\n${blocks.join('\n')}`.trimEnd() + '\n';
}

/** Décale tous les sous-titres (valeur positive = plus tard). */
export function shiftCues(cues, offsetMs) {
  const offset = Math.round(Number(offsetMs) || 0);
  return (Array.isArray(cues) ? cues : []).map((cue) => ({
    ...cue,
    start: Math.max(0, Math.round(cue.start + offset)),
    end: Math.max(0, Math.round(cue.end + offset)),
  }));
}

/** Étire ou compresse la chronologie (facteur > 1 = sous-titres plus tardifs), puis décale. */
export function scaleCues(cues, factor, offsetMs = 0) {
  const safeFactor = Number.isFinite(Number(factor)) && Number(factor) > 0 ? Number(factor) : 1;
  const offset = Math.round(Number(offsetMs) || 0);
  return (Array.isArray(cues) ? cues : []).map((cue) => ({
    ...cue,
    start: Math.max(0, Math.round(cue.start * safeFactor) + offset),
    end: Math.max(0, Math.round(cue.end * safeFactor) + offset),
  }));
}

export function cuesDuration(cues) {
  return (Array.isArray(cues) ? cues : []).reduce((max, cue) => Math.max(max, Number(cue.end) || 0), 0);
}

/** Analyse tolérante d’un texte SRT pour le synchroniseur (retourne aussi les erreurs). */
export function analyzeSrt(text) {
  const result = parseSrt(text);
  const problems = [...result.warnings];
  if (!result.cues.length && String(text || '').trim()) {
    problems.unshift('Aucun sous-titre valide trouvé. Vérifiez le format : numéro, ligne « 00:00:01,000 --> 00:00:03,000 », texte.');
  }
  result.cues.forEach((cue, index) => {
    if (cue.end === cue.start) problems.push(`Sous-titre ${index + 1} : durée nulle.`);
    const previous = result.cues[index - 1];
    if (previous && cue.start < previous.end) {
      problems.push(`Sous-titre ${index + 1} : chevauchement avec le précédent (début ${formatSrtTimestamp(cue.start)} avant la fin ${formatSrtTimestamp(previous.end)}).`);
    }
  });
  return { ...result, problems };
}
