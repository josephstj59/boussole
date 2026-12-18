/* Boussole — utilitaires partagés par les outils IA. */

import { callAI } from '../lib/ai.js';

export const AI_NOTE = 'Texte généré par IA. Relisez-le avant utilisation.';
export const AI_SOURCES_NOTE = 'Données réelles récupérées par le relais Boussole, puis analysées par le modèle.';

export const LANGUAGES = [
  'français', 'anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'néerlandais',
  'arabe', 'chinois (mandarin)', 'japonais', 'coréen', 'russe', 'polonais', 'turc', 'suédois', 'grec', 'hindi',
];

export const languageOptions = () => LANGUAGES.map((lang) => ({ value: lang, label: lang[0].toUpperCase() + lang.slice(1) }));

/** Appelle une compétence IA côté serveur. */
export async function runSkill(skill, values) {
  const payload = { skill };
  for (const [key, value] of Object.entries(values || {})) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'number' || typeof value === 'boolean') payload[key] = String(value);
    else payload[key] = String(value);
  }
  return callAI('skill', payload);
}

/** Extrait un objet JSON de la réponse (data déjà analysée par le serveur, sinon texte). */
export function jsonFromResult(res) {
  if (res?.data && typeof res.data === 'object') return res.data;
  const raw = String(res?.text || '').trim();
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Retire un éventuel bloc Markdown autour du code HTML. */
export function stripCodeFences(text) {
  let value = String(text || '').trim();
  const fence = /^```(?:html|htm)?\s*([\s\S]*?)\s*```$/i.exec(value);
  if (fence) value = fence[1].trim();
  if (!/^<!doctype|^<html/i.test(value)) {
    const start = value.search(/<!doctype html|<html[\s>]/i);
    if (start > 0) value = value.slice(start).trim();
  }
  const end = value.toLowerCase().lastIndexOf('</html>');
  if (end >= 0) value = value.slice(0, end + 7).trim();
  return value;
}

/** Découpe un texte en blocs pour le générateur de PDF. */
export function textToPdfBlocks(text, { title = '', small = false } = {}) {
  const blocks = [];
  if (title) {
    blocks.push({ text: title, size: 20, bold: true, gap: 4 });
    blocks.push({ text: '', size: 8, gap: 2 });
  }
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      blocks.push({ text: '', size: 11, gap: 6 });
      continue;
    }
    const isHeading = /^(#{1,3}\s+)/.test(line) || (line.length <= 70 && !/[.!?:;]$/.test(line) && (/^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9\s'’&(),.-]{2,}$/.test(line) || /^(objet|madame|monsieur|article|profil|compétences|expériences|formation|langues|conclusion|introduction)/i.test(line)));
    if (isHeading) {
      const clean = line.replace(/^#{1,3}\s+/, '').replace(/^\*\*(.*)\*\*$/, '$1');
      blocks.push({ text: clean, size: 13, bold: true, gap: 8 });
    } else {
      blocks.push({ text: line.replace(/^[-*•]\s+/, '• ').replace(/\*\*/g, ''), size: small ? 10 : 11 });
    }
  }
  return blocks;
}

/** Transforme la réponse JSON « CV » en texte lisible et en blocs PDF. */
export function cvToDocument(cv, identity = {}) {
  const name = identity.fullName || 'Curriculum vitæ';
  const role = identity.title || cv?.title || '';
  const lines = [];
  lines.push(name);
  if (role) lines.push(role);
  if (identity.contact) lines.push(identity.contact);
  lines.push('');
  if (cv?.summary) {
    lines.push('PROFIL');
    lines.push(cv.summary);
    lines.push('');
  }
  if (Array.isArray(cv?.skills) && cv.skills.length) {
    lines.push('COMPÉTENCES');
    lines.push(cv.skills.join(' · '));
    lines.push('');
  }
  if (Array.isArray(cv?.experiences) && cv.experiences.length) {
    lines.push('EXPÉRIENCES');
    for (const exp of cv.experiences) {
      const head = [exp?.role, exp?.company].filter(Boolean).join(' — ');
      const period = exp?.period ? ` (${exp.period})` : '';
      lines.push(`${head}${period}`);
      for (const bullet of Array.isArray(exp?.bullets) ? exp.bullets : []) lines.push(`• ${bullet}`);
      lines.push('');
    }
  }
  if (Array.isArray(cv?.education) && cv.education.length) {
    lines.push('FORMATION');
    for (const item of cv.education) {
      const head = [item?.degree, item?.school].filter(Boolean).join(' — ');
      lines.push(`${head}${item?.period ? ` (${item.period})` : ''}`);
    }
    lines.push('');
  }
  if (Array.isArray(cv?.languages) && cv.languages.length) {
    lines.push('LANGUES');
    lines.push(cv.languages.join(' · '));
    lines.push('');
  }
  if (Array.isArray(cv?.extras) && cv.extras.length) {
    lines.push('DIVERS');
    for (const extra of cv.extras) lines.push(`• ${extra}`);
    lines.push('');
  }
  if (identity.rawExperience && !Array.isArray(cv?.experiences)) {
    lines.push('EXPÉRIENCES');
    lines.push(identity.rawExperience);
  }
  const text = lines.join('\n').trim();
  const blocks = [];
  let first = true;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      blocks.push({ text: '', size: 10, gap: 5 });
      continue;
    }
    if (first) {
      blocks.push({ text: line, size: 20, bold: true });
      first = false;
      continue;
    }
    const isHeading = ['PROFIL', 'COMPÉTENCES', 'EXPÉRIENCES', 'FORMATION', 'LANGUES', 'DIVERS'].includes(line);
    if (isHeading) blocks.push({ text: line, size: 12, bold: true, gap: 8 });
    else if (line === name || line === role || line === identity.contact) blocks.push({ text: line, size: 11 });
    else blocks.push({ text: line, size: 10.5 });
  }
  return { text, blocks };
}

/** Normalise un objet { columns, rows } renvoyé par l'IA. */
export function normalizeTable(data) {
  if (!data || !Array.isArray(data.columns)) return null;
  const columns = data.columns.map((col) => String(col ?? ''));
  const rows = Array.isArray(data.rows)
    ? data.rows.map((row) => {
        if (Array.isArray(row)) return row.map((cell) => (cell === null || cell === undefined ? '' : cell));
        if (row && typeof row === 'object') return columns.map((col) => row[col] ?? '');
        return [String(row ?? '')];
      })
    : [];
  return { columns, rows };
}

/** Nettoie un tableau de chaînes venant de l'IA. */
export function stringList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/\n|;/).map((item) => item.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
  return [];
}
