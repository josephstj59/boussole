/* Boussole — registre des outils IA : 78 outils répartis en 8 familles. */

import { assistantTools } from './ia-assistant.js';
import { weatherTools } from './ia-weather.js';
import { imageTools } from './ia-images.js';
import { documentTools } from './ia-documents.js';
import { webTools } from './ia-web.js';
import { mediaTools } from './ia-media.js';
import { dailyTools } from './ia-daily.js';
import { funTools } from './ia-fun.js';

export const AI_FAMILIES = [
  { id: 'assistant', label: 'Assistant', icon: 'Sparkles', accent: 'blue', description: 'Poser une question, rédiger, traduire, corriger, coder, analyser un document.' },
  { id: 'meteo', label: 'Météo intelligente', icon: 'CloudSun', accent: 'blue', description: 'Météo réelle complète, carte, 5 modèles et conseils IA.' },
  { id: 'images', label: 'Images', icon: 'ImagePlus', accent: 'red', description: 'Créer, agrandir, améliorer, décrire ou transformer des images.' },
  { id: 'documents', label: 'Documents', icon: 'FileText', accent: 'yellow', description: 'PDF, CV, lettres, contrats, présentations, Excel et CSV.' },
  { id: 'web', label: 'Web & SEO', icon: 'Globe', accent: 'blue', description: 'Résumer, analyser, auditer une page ou créer un site.' },
  { id: 'media', label: 'Vidéo & audio', icon: 'Clapperboard', accent: 'red', description: 'Transcrire, résumer, sous-titrer, écrire des scripts, créer une voix.' },
  { id: 'quotidien', label: 'Quotidien', icon: 'ChefHat', accent: 'yellow', description: 'Cuisine, voyage, budget, révisions, sport, jardin, animaux…' },
  { id: 'insolite', label: 'Insolites & fun', icon: 'Laugh', accent: 'blue', description: 'Humour, parodies, mèmes, pseudos et prédictions.' },
];

const ALL = [
  ...assistantTools,
  ...weatherTools,
  ...imageTools,
  ...documentTools,
  ...webTools,
  ...mediaTools,
  ...dailyTools,
  ...funTools,
];

const seen = new Set();
export const AI_TOOLS = ALL.filter((tool) => {
  if (seen.has(tool.id)) return false;
  seen.add(tool.id);
  return true;
});

export const AI_TOOL_IDS = new Set(AI_TOOLS.map((tool) => tool.id));

export const toolsForFamily = (familyId) =>
  AI_TOOLS.filter((tool) => {
    const families = Array.isArray(tool.families) && tool.families.length ? tool.families : [tool.family];
    return families.includes(familyId);
  });

export const AI_FAMILY_COUNTS = Object.fromEntries(
  AI_FAMILIES.map((family) => [family.id, toolsForFamily(family.id).length]),
);

export const LEGACY_AI_TOOLS = [
  { id: 'reformulateur', label: 'Reformulateur de texte' },
  { id: 'resumeur', label: 'Résumeur de texte' },
  { id: 'generateur-texte', label: 'Générateur de texte' },
];
