import '@fontsource-variable/fraunces/index.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/dm-sans/index.css';
import './style.css';
import './styles/toolkit.css';
import './styles/plus.css';
import './styles/enhance.css';
import './styles/ia.css';
import './styles/explorer.css';
import {
  TOOLS, CATEGORIES, CATEGORY_COUNTS, getToolById, getCategoryBySlug,
} from './tools/index.js';
import { AI_TOOLS, AI_TOOL_IDS, AI_FAMILIES, AI_FAMILY_COUNTS, LEGACY_AI_TOOLS } from './tools/ia-index.js';
import { getAIHistory, getCachedStatus, capabilityMessage } from './lib/ai-ui.js';
import { icon, hydrateIcons, escapeHtml, showToast } from './lib/ui.js';
import { downloadText } from './lib/toolkit.js';
import { CONVERTER_CATEGORY } from './lib/converters/registry.js';
import {
  CONVERTER_FAMILIES, CONVERTER_GROUP_ORDER, CONVERTER_DEFAULT_PAIRS,
  getConverterFamily, getConverterSources, getConverterTargets, findConverterPair, getFamilyPairCount, getConverterPairs,
} from './lib/converters/catalog.js';
import { renderConverter, initConverter } from './tools/converters.js';
import { SPEECH_LANGUAGES } from './tools/speech-live.js';

const FAVORITES_KEY = 'boussole:favorites:v1';
const HISTORY_KEY = 'boussole:history:v1';
const USAGE_KEY = 'boussole:usage:v1';
const RATINGS_KEY = 'boussole:ratings:v1';
const THEME_KEY = 'boussole:theme:v1';

const normalize = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const escapeAttr = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const plural = (count, singular, pluralForm) => `${count} ${count > 1 ? pluralForm : singular}`;

/* ------------------------------- Stockage local -------------------------- */

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Le stockage peut être bloqué : les données restent en mémoire. */
  }
}

let favorites = new Set();
let history = [];
let usage = {};
let ratings = {};
let theme = 'light';
let deferredPrompt = null;

/* Les clés de stockage ne changent pas : favoris, historique, notes et
   réglages existants restent disponibles après la refonte. */
function loadStoredState() {
  const storedFavorites = readJSON(FAVORITES_KEY, []);
  favorites = new Set(
    Array.isArray(storedFavorites) ? storedFavorites.filter((id) => typeof id === 'string' && getToolById(id)) : [],
  );
  const storedHistory = readJSON(HISTORY_KEY, []);
  history = Array.isArray(storedHistory)
    ? storedHistory
        .filter((entry) => entry && typeof entry.id === 'string' && getToolById(entry.id))
        .map((entry) => ({ id: entry.id, at: Number(entry.at) || Date.now() }))
        .slice(0, 24)
    : [];
  const storedUsage = readJSON(USAGE_KEY, {});
  usage = storedUsage && typeof storedUsage === 'object' && !Array.isArray(storedUsage) ? storedUsage : {};
  const storedRatings = readJSON(RATINGS_KEY, {});
  ratings =
    storedRatings && typeof storedRatings === 'object' && !Array.isArray(storedRatings)
      ? Object.fromEntries(
          Object.entries(storedRatings).filter(([id, value]) => getToolById(id) && Number(value) >= 1 && Number(value) <= 5),
        )
      : {};
  let storedTheme = 'light';
  try {
    storedTheme = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    storedTheme = 'light';
  }
  theme = storedTheme;
}

/* --------------------------------- Éléments ------------------------------ */

const $ = (id) => document.getElementById(id);

const viewHome = $('view-home');
const viewCollection = $('view-collection');
const viewConverters = $('view-converters');
const viewStudio = $('view-studio');

const favBadge = $('fav-badge');
const navFavorites = $('nav-favorites');
const navHelp = $('nav-help');
const themeToggle = $('theme-toggle');

const homeSearchForm = $('recherche');
const homeSearch = $('home-search');
const homeSearchClear = $('home-search-clear');
const folderGrid = $('folder-grid');
const homeResults = $('home-results');
const homeResultsCount = $('home-results-count');
const homeResultsReset = $('home-results-reset');
const homeToolGrid = $('home-tool-grid');
const homeEmpty = $('home-empty');

const collectionBack = $('collection-back');
const collectionIcon = $('collection-icon');
const collectionTitle = $('collection-title');
const collectionSubtitle = $('collection-subtitle');
const collectionExtra = $('collection-extra');
const collectionSearch = $('collection-search');
const collectionSearchClear = $('collection-search-clear');
const collectionCount = $('collection-count');
const collectionGrid = $('collection-grid');
const collectionEmpty = $('collection-empty');
const collectionSearchBar = collectionSearch.closest('.xb-collection-tools');

const convertersBack = $('converters-back');
const convertersIcon = $('converters-icon');
const convertersTitle = $('converters-title');
const convertersSubtitle = $('converters-subtitle');
const convertersTabs = $('cvw-tabs');
const convertersWorkspace = $('cvw-workspace');

const studioBack = $('studio-back');
const studioIcon = $('studio-icon');
const studioTitle = $('studio-title');
const studioStatus = $('studio-status');
const studioSearch = $('ia-hub-search');
const studioSearchClear = $('studio-search-clear');
const studioFamilies = $('ia-hub-families');
const studioFavToggle = $('ia-fav-toggle');
const studioHistoryToggle = $('ia-history-toggle');
const studioCount = $('ia-hub-count');
const studioHistory = $('ia-hub-history');
const studioGrid = $('studio-grid');
const studioEmpty = $('studio-empty');
const studioLegacy = $('ia-hub-legacy');

const dialog = $('tool-dialog');
const modal = $('tool-modal');
const modalIcon = $('tool-modal-icon');
const modalCat = $('tool-modal-cat');
const modalTitle = $('tool-title');
const modalIntro = $('tool-intro');
const modalFav = $('tool-fav');
const modalBody = $('tool-body');
const modalClose = $('tool-close');
const modalTags = $('tool-tags');
const ratingStars = $('rating-stars');
const ratingNote = $('rating-note');
const relatedEl = $('tool-related');
const relatedList = $('tool-related-list');

const infoDialog = $('info-dialog');
const infoModal = $('info-modal');
const infoIcon = $('info-icon');
const infoTitle = $('info-title');
const infoTabs = $('info-tabs');
const infoContent = $('info-content');
const infoClose = $('info-close');

const metaDescription = document.querySelector('meta[name="description"]');
const TOOL_COUNT = TOOLS.length;
const AI_COUNT = AI_TOOLS.length;
const FOLDER_COUNT = CATEGORIES.filter((category) => (CATEGORY_COUNTS[category.id] || 0) > 0).length;
const BASE_TITLE = `Boussole — ${TOOL_COUNT} outils pratiques, dont ${AI_COUNT} outils IA`;
const BASE_DESCRIPTION = `Boussole réunit ${TOOL_COUNT} outils pratiques dans ${FOLDER_COUNT} dossiers thématiques, dont ${AI_COUNT} outils IA : calculs, argent, PDF, images, audio, vidéo, web, cuisine, voyage, jeux… Recherche instantanée, sans compte, directement dans votre navigateur.`;

const state = { infoSection: 'aide' };
let homeQuery = '';
let collectionQuery = '';
let workspaceCleanup = null;
let currentCollection = null;
let currentRouteKey = '';
let lastViewName = '';
let activeTool = null;
let cleanupTool = null;
let lastFocused = null;
let lastRandomId = null;
let toolPushed = false;
let clearArmed = false;

/* ------------------------------ Recherche -------------------------------- */

const STOP_WORDS = new Set([
  'au', 'aux', 'avec', 'ce', 'ces', 'dans', 'de', 'des', 'du', 'elle', 'elles', 'en', 'et', 'eux',
  'il', 'ils', 'je', 'la', 'le', 'les', 'leur', 'leurs', 'lui', 'ma', 'mais', 'me', 'mes', 'moi',
  'mon', 'ne', 'nos', 'notre', 'nous', 'on', 'ou', 'par', 'pas', 'pour', 'qu', 'que', 'quel',
  'quelle', 'quelles', 'quels', 'qui', 'sa', 'se', 'ses', 'son', 'sont', 'sur', 'ta', 'te', 'tes',
  'toi', 'ton', 'tu', 'un', 'une', 'vos', 'votre', 'vous', 'c', 'd', 'j', 'l', 'm', 'n', 's', 't',
  'y', 'a', 'ai', 'as', 'est', 'es', 'suis', 'etre', 'avoir', 'fait', 'faire', 'faut', 'peux',
  'peut', 'veux', 'voudrais', 'cherche', 'trouver', 'besoin', 'outil', 'outils', 'comment',
  'combien', 'quoi', 'quand', 'svp', 'stp', 'bonjour', 'salut', 'merci', 'puis', 'dois', 'doit',
  'plus', 'moins', 'tres', 'calculer', 'convertir', 'creer', 'generer', 'transformer', 'traduire',
  'corriger', 'resoudre', 'mesurer', 'verifier', 'simuler', 'gerer', 'organiser', 'choisir',
  'planifier', 'suivre', 'trier', 'comparer', 'jouer', 'apprendre', 'connaitre', 'savoir', 'obtenir',
  'utiliser',
]);

const splitWords = (value) => normalize(value).split(/[^a-z0-9]+/).filter(Boolean);
const wordVariants = (token) => (token.length > 3 && token.endsWith('s') ? [token, token.slice(0, -1)] : [token]);

function wordScore(words, token, exactPoints, prefixPoints) {
  let best = 0;
  for (const variant of wordVariants(token)) {
    for (const word of words) {
      if (word === variant) best = Math.max(best, exactPoints);
      else if (word.startsWith(variant)) best = Math.max(best, prefixPoints);
    }
  }
  return best;
}

const searchCache = new Map();
function searchData(tool) {
  if (!searchCache.has(tool.id)) {
    const keywords = (tool.keywords || []).map(normalize);
    const compact = (value) => normalize(value).replace(/\s+/g, ' ').trim();
    searchCache.set(tool.id, {
      titleW: splitWords(tool.title),
      titlePhrase: compact(tool.title),
      descW: splitWords(tool.description),
      catW: splitWords(tool.category),
      keyW: splitWords((tool.keywords || []).join(' ')),
      keys: keywords,
      keyPhrases: (tool.keywords || []).map(compact),
      idW: splitWords(tool.id),
      id: normalize(tool.id),
    });
  }
  return searchCache.get(tool.id);
}

function queryTokens(query) {
  return [...new Set(normalize(query).split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !STOP_WORDS.has(token)))];
}

/** Découpe une requête en mots utiles ; garde les mots courts si la requête
    n’est faite que de mots vides ou d’une seule lettre. */
function searchTokens(query) {
  const raw = String(query ?? '').trim();
  if (!raw) return [];
  const tokens = queryTokens(raw);
  if (tokens.length) return tokens;
  return [...new Set(normalize(raw).split(/[^a-z0-9]+/).filter(Boolean))];
}

function scoreTool(tool, tokens, phrase = '') {
  const data = searchData(tool);
  let score = 0;
  let matched = 0;
  for (const token of tokens) {
    let s = wordScore(data.titleW, token, 24, 16);
    s = Math.max(s, wordScore(data.keyW, token, 10, 7));
    s = Math.max(s, wordScore(data.catW, token, 5, 5));
    s = Math.max(s, wordScore(data.idW, token, 5, 4));
    s = Math.max(s, wordScore(data.descW, token, 4, 3));
    if (s === 0 && token.length >= 6) {
      if (data.keys.some((keyword) => keyword.includes(token))) s = 4;
      else if (data.id.includes(token)) s = 3;
    }
    if (s > 0) {
      matched += 1;
      score += s;
    }
  }
  // Bonus de direction : une requête « A vers B » / « A to B » privilégie
  // l’outil dont le titre ou un mot-clé correspond exactement à cette direction.
  if (phrase && matched === tokens.length) {
    if (data.titlePhrase === phrase || data.keyPhrases.includes(phrase)) score += 130;
    else if (data.titlePhrase.includes(phrase)) score += 90;
    else if (data.keyPhrases.some((keyword) => keyword.includes(phrase))) score += 60;
  }
  return { score, matched };
}

function rankSearch(tokens, pool = TOOLS) {
  const strict = [];
  const loose = [];
  const phrase = tokens.join(' ');
  for (const tool of pool) {
    const result = scoreTool(tool, tokens, phrase);
    if (!result.matched) continue;
    if (result.matched === tokens.length) strict.push({ tool, ...result });
    else loose.push({ tool, ...result });
  }
  const base = strict.length ? strict : loose;
  return base.sort(
    (a, b) =>
      b.score - a.score ||
      b.matched - a.matched ||
      a.tool.title.localeCompare(b.tool.title, 'fr', { sensitivity: 'base' }),
  );
}

/* --------------------------- Suggestions de recherche -------------------- */

function normalizeTerm(value) {
  return normalize(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = Array.from({ length: cols }, (_, index) => index);
  for (let i = 1; i < rows; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > 2) return 3;
    previous = current;
  }
  return previous[cols - 1];
}

function suggestionScore(query, candidate) {
  const q = normalizeTerm(query);
  const c = normalizeTerm(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1;
  if (q.length >= 4 && c.includes(q)) return 0.86;
  if (c.length >= 4 && q.includes(c)) return 0.8;
  const qTokens = q.split(' ').filter(Boolean);
  const cTokens = c.split(' ').filter(Boolean);
  if (!qTokens.length || !cTokens.length) return 0;
  let total = 0;
  for (const qt of qTokens) {
    let best = 0;
    for (const ct of cTokens) {
      if (qt === ct) best = Math.max(best, 1);
      else if (qt.length >= 3 && ct.startsWith(qt)) best = Math.max(best, 0.84);
      else if (ct.length >= 3 && qt.startsWith(ct)) best = Math.max(best, 0.78);
      else if (Math.min(qt.length, ct.length) >= 4 && Math.abs(qt.length - ct.length) <= 2) {
        const maxLen = Math.max(qt.length, ct.length);
        const distance = editDistance(qt, ct);
        if (distance <= 2) best = Math.max(best, 1 - distance / maxLen);
      }
    }
    total += best;
  }
  return total / qTokens.length;
}

const SUGGESTION_SEEDS = ['Pourcentage', 'TVA', 'PDF', 'Image', 'Météo', 'IA', 'Minuteur', 'Budget', 'Convertisseur'];

/** Propose jusqu’à 4 recherches proches quand aucune réponse n’est trouvée.
    Chaque suggestion est vérifiée : elle doit donner au moins un résultat
    dans la sélection courante (tous les outils ou un dossier précis). */
function suggestQueries(rawQuery, pool = TOOLS) {
  const query = String(rawQuery ?? '').trim();
  if (!query) return [];
  const candidates = new Map();
  const addCandidate = (raw) => {
    const display = String(raw ?? '').trim();
    if (!display || display.length > 36) return;
    const key = normalizeTerm(display);
    if (key.length < 2 || key.length > 28 || !candidates.has(key)) {
      if (key.length >= 2 && key.length <= 28) candidates.set(key, display);
    }
  };
  for (const category of CATEGORIES) addCandidate(category.label);
  for (const tool of pool) {
    for (const keyword of tool.keywords || []) addCandidate(keyword);
  }
  const queryKey = normalizeTerm(query);
  const ranked = [];
  for (const [key, display] of candidates) {
    if (key === queryKey) continue;
    const score = suggestionScore(query, display);
    if (score >= 0.62) {
      const label = /^[a-zà-ÿ]/.test(display) ? display[0].toLocaleUpperCase('fr-FR') + display.slice(1) : display;
      ranked.push({ label, score, key });
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  const result = [];
  const seen = new Set([queryKey]);
  const givesResults = (label) => rankSearch(searchTokens(label), pool).length > 0;
  for (const entry of ranked) {
    if (seen.has(entry.key) || !givesResults(entry.label)) continue;
    seen.add(entry.key);
    result.push(entry.label);
    if (result.length >= 4) break;
  }
  if (result.length === 0) {
    for (const seed of SUGGESTION_SEEDS) {
      const key = normalizeTerm(seed);
      if (seen.has(key) || !givesResults(seed)) continue;
      seen.add(key);
      result.push(seed);
      if (result.length >= 4) break;
    }
  }
  return result;
}

/* ------------------------------ Rendu des vues --------------------------- */

function toolTileMarkup(tool, { showCategory = false } = {}) {
  const isFav = favorites.has(tool.id);
  // Pastille « IA » pour distinguer les outils IA rangés dans un dossier
  // thématique (par exemple « Générateur de CV » et sa version IA).
  const isAI = AI_TOOL_IDS.has(tool.id) && tool.category !== 'Intelligence artificielle';
  return `
    <article class="xb-tool accent-${tool.accent || 'blue'}">
      <button type="button" class="xb-tool__main" data-open="${escapeAttr(tool.id)}">
        <span class="xb-tool__icon" aria-hidden="true">${icon(tool.icon)}</span>
        <span class="xb-tool__body">
          <span class="xb-tool__heading">
            <span class="xb-tool__title">${escapeHtml(tool.title)}</span>
            ${isAI ? '<span class="xb-tool__ai" title="Outil IA">IA</span>' : ''}
          </span>
          <span class="xb-tool__desc">${escapeHtml(tool.description)}</span>
          ${showCategory ? `<span class="xb-tool__cat">${icon('FolderOpen')}<span>${escapeHtml(tool.category)}</span></span>` : ''}
        </span>
      </button>
      <button type="button" class="xb-fav${isFav ? ' is-active' : ''}" data-favorite="${escapeAttr(tool.id)}" aria-pressed="${isFav}" aria-label="${isFav ? 'Retirer' : 'Ajouter'} « ${escapeAttr(tool.title)} » ${isFav ? 'des' : 'aux'} favoris" title="${isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${icon('Star')}</button>
    </article>`;
}

function folderCardMarkup(category) {
  const count = CATEGORY_COUNTS[category.id] || 0;
  return `
    <a class="xb-folder accent-${category.accent}" href="#dossier/${category.slug}" data-folder-link="${escapeAttr(category.slug)}" title="Ouvrir le dossier ${escapeAttr(category.label)}">
      <span class="xb-folder__tab" aria-hidden="true"></span>
      <span class="xb-folder__body">
        <span class="xb-folder__top">
          <span class="xb-folder__icon" aria-hidden="true">${icon(category.icon)}</span>
          <span class="xb-folder__count">${plural(count, 'outil', 'outils')}</span>
        </span>
        <span class="xb-folder__name">${escapeHtml(category.label)}</span>
      </span>
    </a>`;
}

function renderFolderGrid() {
  const nonEmpty = CATEGORIES.filter((category) => (CATEGORY_COUNTS[category.id] || 0) > 0);
  folderGrid.innerHTML = nonEmpty.map(folderCardMarkup).join('');
}

/* --------------------- Convertisseurs : 4 familles ----------------------- */

const CONVERTER_FAMILY_SHORT = {
  audio: 'MP3, WAV, M4A, FLAC, OGG, AAC, WMA, AIFF, OPUS',
  video: 'MP4, WebM, MOV, MKV, AVI… vers vidéo, GIF, MP3 ou WAV',
  document: 'PDF, Word, Excel, PowerPoint, ODT, EPUB, texte, images, archives',
  code: 'JSON, XML, YAML, CSV, HTML, Markdown, CSS, JS, SVG, Base64…',
};

function converterFamiliesMarkup() {
  return CONVERTER_FAMILIES.map((family) => `
    <a class="xb-folder cvw-family-card accent-${family.accent}" href="#convertisseurs/${escapeAttr(family.id)}" data-converter-family="${escapeAttr(family.id)}" title="Ouvrir les conversions ${escapeAttr(family.label)}">
      <span class="xb-folder__tab" aria-hidden="true"></span>
      <span class="xb-folder__body">
        <span class="xb-folder__top">
          <span class="xb-folder__icon" aria-hidden="true">${icon(family.icon)}</span>
          <span class="xb-folder__count">${plural(getFamilyPairCount(family.id), 'conversion', 'conversions')}</span>
        </span>
        <span class="xb-folder__name">${escapeHtml(family.label)}</span>
        <span class="cvw-folder__desc">${escapeHtml(CONVERTER_FAMILY_SHORT[family.id] || family.description)}</span>
      </span>
    </a>`).join('');
}

function converterTabsMarkup(activeId) {
  return CONVERTER_FAMILIES.map((family) => `
    <a class="cvw-tab accent-${family.accent}${family.id === activeId ? ' is-active' : ''}" href="#convertisseurs/${escapeAttr(family.id)}"${family.id === activeId ? ' aria-current="page"' : ''}>
      ${icon(family.icon)}<span>${escapeHtml(family.label)}</span><small>${getFamilyPairCount(family.id)}</small>
    </a>`).join('');
}

function groupedOptionsMarkup(items, selectedId, order = []) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  }
  const labels = [...groups.keys()].sort((a, b) => {
    const ai = order.indexOf(a);
    const bi = order.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const optionsFor = (list) => list.map((item) => `<option value="${escapeAttr(item.id)}"${item.id === selectedId ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('');
  if (labels.length === 1) return optionsFor(groups.get(labels[0]));
  return labels.map((label) => `<optgroup label="${escapeAttr(label)}">${optionsFor(groups.get(label))}</optgroup>`).join('');
}

function cleanupWorkspace() {
  if (typeof workspaceCleanup === 'function') {
    try {
      workspaceCleanup();
    } catch (error) {
      console.error('Erreur de nettoyage du convertisseur', error);
    }
  }
  workspaceCleanup = null;
}

function applyLegacyPreset(host, preset) {
  for (const step of preset?.before || []) {
    const field = host.querySelector(step.select);
    if (!field) continue;
    if (step.value !== undefined) field.value = step.value;
    if (step.hide) {
      const wrapper = field.closest('.field') || field.parentElement;
      if (wrapper) wrapper.hidden = true;
    }
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function converterNotesMarkup(familyId) {
  if (familyId === 'audio') {
    return `
      <div class="note cvw-note">${icon('Info')}<p><strong>Moteur audio :</strong> FFmpeg.wasm (environ 30 Mo) est téléchargé depuis jsDelivr au premier usage puis mis en cache par le navigateur. Aucun fichier n’est envoyé sur Internet. Les conversions sans perte (WAV, FLAC, AIFF) produisent des fichiers plus lourds ; pour un format avec perte, choisissez un débit de 256 ou 320 kbps.</p></div>
      <div class="note cvw-voice-note">${icon('Mic')}<div><p><strong>Besoin de dictée plutôt que de conversion ?</strong> « Speech to text en direct » transcrit votre voix en continu, sans limite de durée, avec ${SPEECH_LANGUAGES.length} langues et variantes, un texte éditable et un téléchargement .txt.</p><button type="button" class="btn btn--ink btn--sm" data-open="speech-to-text">${icon('Mic')}<span>Ouvrir Speech to text en direct</span></button></div></div>`;
  }
  if (familyId === 'video') {
    return `<div class="note cvw-note">${icon('Info')}<p><strong>Moteur vidéo :</strong> FFmpeg.wasm (environ 30 Mo) est téléchargé depuis jsDelivr au premier usage puis mis en cache par le navigateur ; aucun fichier n’est envoyé sur Internet. La conversion vidéo se fait localement et peut prendre du temps sur les gros fichiers : privilégiez une résolution raisonnable. Le GIF est limité à 256 couleurs et sans son.</p></div>`;
  }
  if (familyId === 'document') {
    return `<div class="note cvw-note">${icon('ShieldCheck')}<p><strong>Traitement local :</strong> les documents, images et archives sont convertis dans votre navigateur, sans envoi sur Internet. Les moteurs lourds (PDF, Word, PowerPoint, Excel, EPUB, 7Z, RAR) sont chargés à la demande uniquement au moment de convertir. Ne sont pas proposés : <strong>ZIP vers RAR</strong> (encodeur propriétaire RARLAB <code>rar</code> indisponible) et <strong>RAW vers JPG</strong> (décodeur LibRaw absent) ; les PDF scannés sans texte demandent une OCR, indisponible ici.</p></div>`;
  }
  return `<div class="note cvw-note">${icon('ShieldCheck')}<p><strong>Traitement local :</strong> les données et le code restent dans votre navigateur, sans envoi sur Internet. Les outils historiques (éditeur JSON, formateurs, minificateurs, Base64, URL, entités HTML, binaire, ASCII, SVG) et les conversions de sites Web (ZIP vers HTML unique, HTML unique vers ZIP, HTML ou ZIP vers site hors ligne) sont réutilisés tels quels pour éviter tout doublon ; les menus ci-dessus présélectionnent le bon mode.</p></div>`;
}

function suggestionsMarkup(suggestions) {
  if (!suggestions.length) return '';
  return `<div class="xb-suggestions" aria-label="Recherches suggérées">${suggestions
    .map((term) => `<button type="button" class="xb-suggest" data-suggest="${escapeAttr(term)}">${escapeHtml(term)}</button>`)
    .join('')}</div>`;
}

function renderHome() {
  const raw = homeQuery.trim();
  const tokens = searchTokens(raw);
  const searching = Boolean(raw) && tokens.length > 0;

  homeSearchClear.hidden = !homeQuery;
  folderGrid.hidden = searching;
  homeResults.hidden = !searching;

  if (!searching) {
    homeToolGrid.innerHTML = '';
    homeToolGrid.hidden = true;
    homeEmpty.hidden = true;
    homeEmpty.innerHTML = '';
    homeResultsCount.textContent = '';
    return;
  }

  const list = rankSearch(tokens).map((entry) => entry.tool);
  homeResultsCount.textContent = list.length
    ? `${plural(list.length, 'outil trouvé', 'outils trouvés')} pour « ${raw} »`
    : `Aucun outil trouvé pour « ${raw} »`;
  homeToolGrid.innerHTML = list.map((tool) => toolTileMarkup(tool, { showCategory: true })).join('');
  homeToolGrid.hidden = list.length === 0;
  homeEmpty.hidden = list.length !== 0;

  if (!list.length) {
    const suggestions = suggestQueries(raw);
    homeEmpty.innerHTML = `
      <span class="xb-empty__icon" aria-hidden="true">${icon('Search')}</span>
      <h2>Aucun outil trouvé pour « ${escapeHtml(raw)} »</h2>
      <p>${suggestions.length ? 'Vérifiez l’orthographe ou essayez une recherche proche :' : 'Vérifiez l’orthographe ou essayez un mot plus simple, comme le nom de l’outil.'}</p>
      ${suggestionsMarkup(suggestions)}
      <button type="button" class="xb-btn" data-clear-home-search>${icon('FolderOpen')}<span>Afficher tous les dossiers</span></button>`;
  } else {
    homeEmpty.innerHTML = '';
  }
}

/* ------------------------------ Dossier / collection --------------------- */

function buildCollectionDef() {
  if (!currentCollection) return null;
  if (currentCollection.type === 'folder') {
    const category = CATEGORIES.find((item) => item.id === currentCollection.categoryId);
    if (!category) return null;
    const all = TOOLS.filter((tool) => tool.category === category.id);
    const isConverters = category.id === CONVERTER_CATEGORY;
    return {
      title: category.label,
      subtitle: category.description,
      iconName: category.icon,
      accent: category.accent,
      searchPlaceholder: isConverters ? 'Rechercher un convertisseur (ex. PDF vers Word, MP3, ZIP)…' : 'Rechercher dans ce dossier…',
      all,
      unit: ['outil', 'outils'],
      kind: 'folder',
      category,
      isConverters,
      emptyContext: 'dans ce dossier',
    };
  }
  if (currentCollection.type === 'favorites') {
    const all = TOOLS.filter((tool) => favorites.has(tool.id));
    return {
      title: 'Mes favoris',
      subtitle: 'Les outils que vous avez gardés avec l’étoile. Ils restent dans ce navigateur.',
      iconName: 'Star',
      accent: 'yellow',
      searchPlaceholder: 'Rechercher dans mes favoris…',
      all,
      unit: ['favori', 'favoris'],
      kind: 'favorites',
      category: null,
      emptyContext: 'dans vos favoris',
    };
  }
  const all = history.map((entry) => getToolById(entry.id)).filter(Boolean);
  return {
    title: 'Historique',
    subtitle: 'Les outils que vous avez ouverts récemment, du plus récent au plus ancien. Tout reste sur cet appareil.',
    iconName: 'History',
    accent: 'blue',
    searchPlaceholder: 'Rechercher dans l’historique…',
    all,
    unit: ['outil', 'outils'],
    kind: 'history',
    category: null,
    emptyContext: 'dans votre historique',
  };
}

function renderCollectionExtra(def) {
  const isIA = Boolean(def.category && def.category.id === 'Intelligence artificielle');
  // Ne reconstruit pas le panneau à chaque frappe dans la recherche du dossier.
  if (collectionExtra.dataset.kind === (isIA ? 'ia' : 'none')) return;
  collectionExtra.dataset.kind = isIA ? 'ia' : 'none';
  if (isIA) {
    collectionExtra.hidden = false;
    collectionExtra.innerHTML = `
      <div class="xb-ia-panel">
        <div class="xb-studio-status ia-hub__statusbar" id="collection-ia-status" style="margin:0"></div>
        <a class="xb-studio-link" href="#ia" data-studio-link>${icon('Sparkles')}<span>Studio IA : explorer les ${AI_COUNT} outils IA par famille</span>${icon('ArrowRight')}</a>
      </div>`;
    fillIAStatus($('collection-ia-status'));
  } else {
    collectionExtra.hidden = true;
    collectionExtra.innerHTML = '';
  }
}

function renderCollection() {
  const def = buildCollectionDef();
  if (!def) return;

  collectionIcon.className = `xb-collection-icon accent-${def.accent}`;
  collectionIcon.innerHTML = icon(def.iconName);
  collectionTitle.textContent = def.title;
  collectionSubtitle.textContent = def.subtitle;
  if (def.isConverters) {
    collectionSubtitle.textContent = 'Choisissez une famille : Audio, Vidéo, Document ou Code. Vous choisirez ensuite le format de départ et le format d’arrivée dans deux menus déroulants.';
    collectionExtra.hidden = true;
    collectionExtra.innerHTML = '';
    collectionExtra.dataset.kind = 'converters-hub';
    if (collectionSearchBar) collectionSearchBar.hidden = true;
    collectionGrid.className = 'xb-folders cvw-hub';
    collectionGrid.hidden = false;
    collectionGrid.innerHTML = converterFamiliesMarkup();
    collectionEmpty.hidden = true;
    collectionEmpty.innerHTML = '';
    return;
  }
  if (collectionSearchBar) collectionSearchBar.hidden = false;
  collectionGrid.className = 'xb-tools';
  renderCollectionExtra(def);

  collectionSearch.placeholder = def.searchPlaceholder;
  if (collectionSearch.value !== collectionQuery) collectionSearch.value = collectionQuery;
  collectionSearchClear.hidden = !collectionQuery;

  const tokens = searchTokens(collectionQuery);
  const pool = def.all;
  let list = pool;
  if (tokens.length) {
    const ranked = rankSearch(tokens, pool);
    if (def.kind === 'history') {
      const matched = new Set(ranked.map((entry) => entry.tool.id));
      list = pool.filter((tool) => matched.has(tool.id));
    } else {
      list = ranked.map((entry) => entry.tool);
    }
  }

  collectionGrid.innerHTML = list.map((tool) => toolTileMarkup(tool)).join('');
  collectionGrid.hidden = list.length === 0;
  collectionEmpty.hidden = list.length !== 0;

  if (tokens.length) {
    collectionCount.textContent = `${plural(list.length, def.unit[0], def.unit[1])} sur ${pool.length}`;
  } else {
    collectionCount.textContent = plural(pool.length, def.unit[0], def.unit[1]);
  }

  if (!list.length) {
    if (!tokens.length) {
      if (def.kind === 'favorites') {
        collectionEmpty.innerHTML = `
          <span class="xb-empty__icon" aria-hidden="true">${icon('Star')}</span>
          <h2>Votre carnet de favoris est vide.</h2>
          <p>Touchez l’étoile d’un outil pour le retrouver ici. Vos favoris restent dans ce navigateur.</p>
          <a class="xb-btn" href="#accueil" data-home-link>${icon('FolderOpen')}<span>Parcourir les dossiers</span></a>`;
      } else if (def.kind === 'history') {
        collectionEmpty.innerHTML = `
          <span class="xb-empty__icon" aria-hidden="true">${icon('History')}</span>
          <h2>Votre historique est encore vide.</h2>
          <p>Les outils que vous ouvrez apparaissent ici, du plus récent au plus ancien. Tout reste sur cet appareil.</p>
          <a class="xb-btn" href="#accueil" data-home-link>${icon('FolderOpen')}<span>Parcourir les dossiers</span></a>`;
      } else {
        collectionEmpty.innerHTML = `
          <span class="xb-empty__icon" aria-hidden="true">${icon('FolderOpen')}</span>
          <h2>Ce dossier est vide.</h2>
          <p>Aucun outil n’est encore rangé ici.</p>
          <a class="xb-btn" href="#accueil" data-home-link>${icon('FolderOpen')}<span>Parcourir les dossiers</span></a>`;
      }
    } else {
      const suggestions = suggestQueries(collectionQuery, pool);
      collectionEmpty.innerHTML = `
        <span class="xb-empty__icon" aria-hidden="true">${icon('Search')}</span>
        <h2>Aucun outil ne correspond à « ${escapeHtml(collectionQuery.trim())} »</h2>
        <p>Essayez un autre mot-clé ${def.emptyContext} ou effacez la recherche pour revoir ${plural(pool.length, def.unit[0], def.unit[1])}.</p>
        ${suggestionsMarkup(suggestions)}
        <button type="button" class="xb-btn" data-clear-collection-search>${icon('X')}<span>Effacer la recherche</span></button>`;
    }
  } else {
    collectionEmpty.innerHTML = '';
  }
}

function showConverters(familyId) {
  const family = getConverterFamily(familyId);
  if (!family) {
    navigate('#convertisseurs');
    return;
  }
  cleanupWorkspace();
  const entering = currentRouteKey !== `converters:${family.id}` || lastViewName !== 'converters';
  setVisible('converters');
  convertersIcon.className = `xb-collection-icon accent-${family.accent}`;
  convertersIcon.innerHTML = icon(family.icon);
  convertersTitle.textContent = family.label;
  convertersSubtitle.textContent = family.description;
  convertersTabs.innerHTML = converterTabsMarkup(family.id);
  renderWorkspace(family);
  document.title = `${family.label} — Convertisseurs — Boussole`;
  if (metaDescription) metaDescription.setAttribute('content', family.description);
  currentRouteKey = `converters:${family.id}`;
  lastViewName = 'converters';
  if (entering) window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderWorkspace(family) {
  cleanupWorkspace();
  const defaults = CONVERTER_DEFAULT_PAIRS[family.id] || [];
  const initial = findConverterPair(family.id, defaults[0], defaults[1]) || getConverterPairs(family.id)[0];
  if (!initial) {
    convertersWorkspace.innerHTML = `<div class="xb-empty"><h2>Aucune conversion disponible.</h2></div>`;
    return;
  }
  const order = CONVERTER_GROUP_ORDER[family.id] || [];
  const sources = getConverterSources(family.id);
  const targets = getConverterTargets(family.id, initial.from);
  convertersWorkspace.innerHTML = `
    <div class="cvw-bar">
      <div class="cvw-selects">
        <div class="field cvw-field">
          <label for="cvw-from">Format de départ</label>
          <div class="select-wrap"><select class="select" id="cvw-from" aria-label="Format de départ">${groupedOptionsMarkup(sources, initial.from, order)}</select>${icon('ChevronDown')}</div>
        </div>
        <button type="button" class="cvw-swap" id="cvw-swap" title="Inverser les formats" aria-label="Inverser les formats">${icon('ArrowLeftRight')}<span>Inverser</span></button>
        <div class="field cvw-field">
          <label for="cvw-to">Format d’arrivée</label>
          <div class="select-wrap"><select class="select" id="cvw-to" aria-label="Format d’arrivée">${groupedOptionsMarkup(targets, initial.to, order)}</select>${icon('ChevronDown')}</div>
        </div>
      </div>
      <div class="cvw-pair-line">
        <p class="cvw-pair-title" id="cvw-pair-title" role="status" aria-live="polite"></p>
        <p class="cvw-pair-meta" id="cvw-pair-meta"></p>
      </div>
    </div>
    <div class="cvw-host" id="cvw-host"></div>
    <div class="cvw-notes">${converterNotesMarkup(family.id)}</div>`;

  const fromSel = convertersWorkspace.querySelector('#cvw-from');
  const toSel = convertersWorkspace.querySelector('#cvw-to');
  const swapBtn = convertersWorkspace.querySelector('#cvw-swap');
  const pairTitle = convertersWorkspace.querySelector('#cvw-pair-title');
  const pairMeta = convertersWorkspace.querySelector('#cvw-pair-meta');
  const host = convertersWorkspace.querySelector('#cvw-host');

  function mountPair(from, to) {
    cleanupWorkspace();
    const pair = findConverterPair(family.id, from, to);
    host.innerHTML = '';
    host.dataset.legacy = '';
    if (!pair) {
      pairTitle.textContent = 'Conversion indisponible';
      pairMeta.textContent = '';
      host.innerHTML = `<div class="xb-empty"><h2>Cette combinaison n’est pas proposée.</h2><p>Choisissez un autre format de départ ou d’arrivée.</p></div>`;
      swapBtn.disabled = true;
      return;
    }
    pairTitle.textContent = `${pair.fromLabel} → ${pair.toLabel}`;
    const inverse = findConverterPair(family.id, pair.to, pair.from);
    swapBtn.disabled = !inverse;
    swapBtn.title = inverse ? `Inverser : ${pair.toLabel} → ${pair.fromLabel}` : 'Paire inverse indisponible pour ces formats';

    if (pair.spec) {
      pairMeta.textContent = 'Convertisseur unifié Boussole · traitement 100 % local';
      host.innerHTML = renderConverter(pair.spec);
      const form = host.querySelector('[data-conv-form]');
      if (form) workspaceCleanup = initConverter(form, pair.spec) || null;
      return;
    }

    const tool = pair.toolId ? getToolById(pair.toolId) : null;
    if (!tool) {
      pairMeta.textContent = '';
      host.innerHTML = `<div class="note note--error"><p>Ce convertisseur n’est pas disponible pour le moment.</p></div>`;
      return;
    }
    pairMeta.textContent = `Outil Boussole réutilisé · ${tool.title} · traitement 100 % local`;
    try {
      host.innerHTML = tool.render();
      host.dataset.legacy = tool.id;
      applyLegacyPreset(host, pair.preset);
      const cleanup = tool.init(host);
      workspaceCleanup = typeof cleanup === 'function' ? cleanup : null;
      if (pair.preset?.clickAfter) host.querySelector(pair.preset.clickAfter)?.click();
    } catch (error) {
      console.error('Erreur d’affichage du convertisseur', tool.id, error);
      workspaceCleanup = null;
      host.innerHTML = `<div class="note note--error"><p>Ce convertisseur n’a pas pu s’afficher. Rechargez la page ou essayez un autre format.</p></div>`;
    }
  }

  fromSel.addEventListener('change', () => {
    const nextFrom = fromSel.value;
    const previousTo = toSel.value;
    const nextTargets = getConverterTargets(family.id, nextFrom);
    if (!nextTargets.length) return;
    const nextTo = nextTargets.some((item) => item.id === previousTo) ? previousTo : nextTargets[0].id;
    toSel.innerHTML = groupedOptionsMarkup(nextTargets, nextTo, order);
    mountPair(nextFrom, nextTo);
  });
  toSel.addEventListener('change', () => mountPair(fromSel.value, toSel.value));
  swapBtn.addEventListener('click', () => {
    const from = fromSel.value;
    const to = toSel.value;
    if (!findConverterPair(family.id, to, from)) return;
    fromSel.value = to;
    const nextTargets = getConverterTargets(family.id, to);
    toSel.innerHTML = groupedOptionsMarkup(nextTargets, from, order);
    mountPair(to, from);
    fromSel.focus({ preventScroll: true });
  });

  mountPair(initial.from, initial.to);
}

/* ------------------------------- IA : statut ------------------------------ */

let statusRequest = 0;
async function fillIAStatus(host) {
  if (!host) return;
  const requestId = (statusRequest += 1);
  host.innerHTML = '<span class="ia-pill ia-pill--muted"><span class="ai-spinner" aria-hidden="true"></span><span>Vérification du modèle IA…</span></span>';
  let status;
  try {
    status = await getCachedStatus();
  } catch {
    status = null;
  }
  if (requestId !== statusRequest || !host.isConnected) return;
  if (!status) {
    host.innerHTML = `<span class="ia-pill ia-pill--warn">${icon('CircleAlert')}<span>État du modèle IA indisponible pour le moment.</span></span>`;
    return;
  }
  const pills = [];
  const keyPill = `<span class="ia-pill ia-pill--muted">${icon('ShieldCheck')}<span>Clé API gardée sur le serveur</span></span>`;
  if (!status.configured) {
    const message = (capabilityMessage(status, ['text']) || 'Modèle IA indisponible.').replace(
      'cet outil est indisponible',
      'les outils IA sont indisponibles',
    );
    pills.push(`<span class="ia-pill ia-pill--warn">${icon('CircleAlert')}<span>${escapeHtml(message)}</span></span>`);
  } else {
    pills.push(`<span class="ia-pill">${icon('Sparkles')}<span>Modèle prêt : ${escapeHtml(status.model)}${status.providerLabel ? ` · ${escapeHtml(status.providerLabel)}` : ''}</span></span>`);
    if (!status.capabilities.image) {
      const reason = status.disabled?.image === 'quota' ? 'quota du fournisseur insuffisant avec la clé actuelle' : 'non disponible avec la clé actuelle';
      pills.push(`<span class="ia-pill ia-pill--warn">${icon('Image')}<span>Génération et modification d’images : ${escapeHtml(reason)}</span></span>`);
    }
    if (!status.capabilities.tts) pills.push(`<span class="ia-pill ia-pill--warn">${icon('Headphones')}<span>Synthèse vocale indisponible avec la clé actuelle</span></span>`);
    if (!status.capabilities.vision) pills.push(`<span class="ia-pill ia-pill--warn">${icon('Eye')}<span>Analyse d’images indisponible avec la clé actuelle</span></span>`);
    if (!status.capabilities.audio) pills.push(`<span class="ia-pill ia-pill--warn">${icon('Mic')}<span>Transcription audio indisponible avec la clé actuelle</span></span>`);
    pills.push(keyPill);
  }
  host.innerHTML = pills.join('');
}

/* ------------------------------- Studio IA -------------------------------- */

const iaState = { family: 'Tous', query: '', favoritesOnly: false, historyOnly: false };
/* AI_TOOLS brut garde l'ancien libellé « Intelligence artificielle » : on
   travaille sur les outils résolus (catégorie thématique de chaque outil). */
const AI_ITEMS = AI_TOOLS.map((tool) => getToolById(tool.id) || tool);

function iaFamiliesOf(tool) {
  return Array.isArray(tool.families) && tool.families.length ? tool.families : [tool.family];
}

function renderStudioFamilies() {
  const items = [
    { id: 'Tous', label: 'Tous', icon: 'Sparkles', count: AI_TOOLS.length },
    ...AI_FAMILIES.map((family) => ({ ...family, count: AI_FAMILY_COUNTS[family.id] || 0 })),
  ];
  studioFamilies.innerHTML = items
    .map(
      (item) =>
        `<button type="button" class="ia-chip${iaState.family === item.id ? ' is-active' : ''}" data-ia-family="${escapeAttr(item.id)}" aria-pressed="${iaState.family === item.id}">${icon(item.icon)}<span>${escapeHtml(item.label)}</span><small>${item.count}</small></button>`,
    )
    .join('');
}

function renderStudioHistory() {
  studioHistory.hidden = !iaState.historyOnly;
  if (!iaState.historyOnly) {
    studioHistory.innerHTML = '';
    return;
  }
  const entries = getAIHistory()
    .map((entry) => ({ ...entry, tool: getToolById(entry.id) }))
    .filter((entry) => entry.tool)
    .slice(0, 12);
  studioHistory.innerHTML = `<h3>Dernières utilisations IA</h3>${
    entries.length
      ? `<div class="ia-history-list">${entries
          .map((entry) => {
            const when = new Date(entry.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            return `<button type="button" class="ia-history-chip" data-open="${escapeAttr(entry.id)}">${icon(entry.tool.icon)}<span>${escapeHtml(entry.tool.title)}</span><small>${when}</small></button>`;
          })
          .join('')}</div>`
      : '<p class="hint">Aucune utilisation IA enregistrée pour l’instant. Lancez un outil IA : il apparaîtra ici. Cet historique reste dans ce navigateur.</p>'
  }`;
}

function renderStudioLegacy() {
  studioLegacy.innerHTML = `<span>Déjà sur Boussole, avec un mode IA optionnel :</span>${LEGACY_AI_TOOLS.map(
    (tool) => `<button type="button" data-open="${escapeAttr(tool.id)}">${escapeHtml(tool.label)}</button>`,
  ).join('')}`;
}

function renderStudio() {
  if (studioSearch.value !== iaState.query) studioSearch.value = iaState.query;
  studioSearchClear.hidden = !iaState.query;
  renderStudioFamilies();

  const tokens = searchTokens(iaState.query);
  const historyOrder = new Map(getAIHistory().map((entry, index) => [entry.id, index]));
  const passesFilters = (tool) => {
    if (iaState.family !== 'Tous' && !iaFamiliesOf(tool).includes(iaState.family)) return false;
    if (iaState.favoritesOnly && !favorites.has(tool.id)) return false;
    if (iaState.historyOnly && !historyOrder.has(tool.id)) return false;
    return true;
  };

  let list;
  if (tokens.length) {
    const ranked = rankSearch(tokens, AI_ITEMS).map((entry) => entry.tool).filter(passesFilters);
    if (iaState.historyOnly) ranked.sort((a, b) => (historyOrder.get(a.id) ?? 999) - (historyOrder.get(b.id) ?? 999));
    list = ranked;
  } else {
    list = AI_ITEMS.filter(passesFilters);
    if (iaState.historyOnly) list = [...list].sort((a, b) => (historyOrder.get(a.id) ?? 999) - (historyOrder.get(b.id) ?? 999));
  }

  studioGrid.innerHTML = list.map((tool) => toolTileMarkup(tool, { showCategory: true })).join('');
  studioGrid.hidden = list.length === 0;
  studioEmpty.hidden = list.length !== 0;

  const filtered = Boolean(tokens.length || iaState.family !== 'Tous' || iaState.favoritesOnly || iaState.historyOnly);
  studioCount.textContent = filtered
    ? `${plural(list.length, 'outil', 'outils')} IA sur ${AI_TOOLS.length}`
    : `${plural(AI_TOOLS.length, 'outil', 'outils')} IA`;

  if (!list.length) {
    let message = 'Aucun outil IA ne correspond à votre recherche.';
    if (iaState.favoritesOnly) message = 'Aucun favori IA pour l’instant. Touchez l’étoile d’un outil IA pour le retrouver ici.';
    else if (iaState.historyOnly) message = 'Votre historique IA est vide. Les outils IA utilisés apparaîtront ici.';
    else if (tokens.length && iaState.family === 'Tous') message = 'Aucun outil IA ne correspond à cette recherche.';
    else if (AI_ITEMS.some((tool) => iaFamiliesOf(tool).includes(iaState.family))) message = 'Aucun outil IA dans cette sélection.';
    studioEmpty.innerHTML = `
      <span class="xb-empty__icon" aria-hidden="true">${icon('Sparkles')}</span>
      <h2>${escapeHtml(message)}</h2>
      <button type="button" class="xb-btn" data-studio-reset>${icon('RefreshCw')}<span>Tout afficher</span></button>`;
  } else {
    studioEmpty.innerHTML = '';
  }

  studioFavToggle.classList.toggle('is-active', iaState.favoritesOnly);
  studioFavToggle.setAttribute('aria-pressed', String(iaState.favoritesOnly));
  studioHistoryToggle.classList.toggle('is-active', iaState.historyOnly);
  studioHistoryToggle.setAttribute('aria-pressed', String(iaState.historyOnly));
  renderStudioHistory();
}

function resetStudioFilters() {
  iaState.family = 'Tous';
  iaState.query = '';
  iaState.favoritesOnly = false;
  iaState.historyOnly = false;
  if (studioSearch.value) studioSearch.value = '';
  renderStudio();
}

/* ------------------------------ Vues & navigation ------------------------ */

function setVisible(name) {
  if (name !== 'converters') cleanupWorkspace();
  viewHome.hidden = name !== 'home';
  viewCollection.hidden = name !== 'collection';
  viewConverters.hidden = name !== 'converters';
  viewStudio.hidden = name !== 'studio';
}

function showHome() {
  setVisible('home');
  currentCollection = null;
  renderHome();
  document.title = BASE_TITLE;
  if (metaDescription) metaDescription.setAttribute('content', BASE_DESCRIPTION);
  currentRouteKey = 'home';
  lastViewName = 'home';
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function setCollection(next) {
  const key = next.type === 'folder' ? `collection:folder:${next.categoryId}` : `collection:${next.type}`;
  if (!currentCollection || currentCollection.key !== key) {
    collectionQuery = '';
    if (collectionSearch.value) collectionSearch.value = '';
  }
  currentCollection = { ...next, key };
  const def = buildCollectionDef();
  if (!def) {
    showHome();
    return;
  }
  const changed = currentRouteKey !== key;
  setVisible('collection');
  renderCollection();
  document.title = `${def.title} — Boussole`;
  if (metaDescription) metaDescription.setAttribute('content', BASE_DESCRIPTION);
  currentRouteKey = key;
  lastViewName = 'collection';
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
}

function showStudio() {
  const entering = lastViewName !== 'studio';
  if (entering) {
    iaState.family = 'Tous';
    iaState.query = '';
    iaState.favoritesOnly = false;
    iaState.historyOnly = false;
    if (studioSearch.value) studioSearch.value = '';
  }
  setVisible('studio');
  renderStudio();
  document.title = 'Studio IA — Boussole';
  if (metaDescription) metaDescription.setAttribute('content', BASE_DESCRIPTION);
  currentRouteKey = 'studio';
  lastViewName = 'studio';
  fillIAStatus(studioStatus);
  if (entering) window.scrollTo({ top: 0, behavior: 'instant' });
}

function parseRoute() {
  const hash = window.location.hash || '';
  if (hash.startsWith('#outil/')) {
    const id = hash.slice('#outil/'.length);
    return { name: 'tool', id };
  }
  const famille = /^#convertisseurs\/([a-z0-9-]+)$/i.exec(hash);
  if (famille) {
    const family = getConverterFamily(famille[1].toLowerCase());
    if (family) return { name: 'converters', family: family.id };
    return { name: 'home' };
  }
  if (hash === '#convertisseurs') return { name: 'folder', category: CONVERTER_CATEGORY };
  if (hash === '#ia') return { name: 'studio' };
  if (hash === '#favoris') return { name: 'favorites' };
  if (hash === '#historique') return { name: 'history' };
  const dossier = /^#dossier\/([a-z0-9-]+)$/i.exec(hash);
  if (dossier) {
    const category = getCategoryBySlug(dossier[1].toLowerCase());
    if (category) return { name: 'folder', category: category.id };
    return { name: 'home' };
  }
  if (hash === '#comment') return { name: 'help' };
  return { name: 'home' };
}

function routeKey(route) {
  if (route.name === 'studio') return 'studio';
  if (route.name === 'converters') return `converters:${route.family}`;
  if (route.name === 'favorites') return 'collection:favorites';
  if (route.name === 'history') return 'collection:history';
  if (route.name === 'folder') return `collection:folder:${route.category}`;
  if (route.name === 'home') return 'home';
  return '';
}

function renderRoute({ force = false } = {}) {
  const route = parseRoute();
  if (route.name === 'home' && /^#dossier\//i.test(window.location.hash)) {
    window.history.replaceState(null, '', '#accueil');
  }

  if (route.name === 'tool') {
    if (!getToolById(route.id)) {
      window.history.replaceState(null, '', '#accueil');
      if (dialog.open) teardownTool();
      if (currentRouteKey !== 'home') showHome();
      return;
    }
    if (dialog.open && activeTool && activeTool.id === route.id) return;
    openTool(route.id, { push: false });
    return;
  }

  const hadTool = dialog.open || Boolean(activeTool);
  const focusTarget = hadTool ? lastFocused : null;
  if (hadTool) {
    teardownTool();
    lastFocused = null;
  }
  toolPushed = false;

  if (route.name === 'help') {
    if (currentRouteKey !== 'home') showHome();
    window.history.replaceState(null, '', '#accueil');
    openInfo('aide');
    return;
  }

  const key = routeKey(route);
  if (!force && key === currentRouteKey && lastViewName) {
    if (focusTarget && focusTarget.isConnected) focusTarget.focus({ preventScroll: true });
    return;
  }

  if (route.name === 'studio') showStudio();
  else if (route.name === 'converters') showConverters(route.family);
  else if (route.name === 'favorites') setCollection({ type: 'favorites' });
  else if (route.name === 'history') setCollection({ type: 'history' });
  else if (route.name === 'folder') setCollection({ type: 'folder', categoryId: route.category });
  else showHome();
}

function navigate(hash) {
  const target = hash || '#accueil';
  const current = window.location.hash;
  if (current === target || (target === '#accueil' && !current)) {
    renderRoute({ force: true });
    return;
  }
  window.history.pushState(null, '', target);
  renderRoute({ force: true });
}

function goHome() {
  homeQuery = '';
  if (homeSearch.value) homeSearch.value = '';
  homeSearchClear.hidden = true;
  navigate('#accueil');
}

function clearHomeSearch() {
  homeQuery = '';
  homeSearch.value = '';
  homeSearchClear.hidden = true;
  renderHome();
  homeSearch.focus({ preventScroll: true });
}

function clearCollectionSearch() {
  collectionQuery = '';
  collectionSearch.value = '';
  collectionSearchClear.hidden = true;
  renderCollection();
  collectionSearch.focus({ preventScroll: true });
}

function applySuggest(term) {
  if (!viewStudio.hidden) {
    iaState.query = term;
    studioSearch.value = term;
    renderStudio();
    studioSearch.focus({ preventScroll: true });
    return;
  }
  if (!viewCollection.hidden) {
    collectionQuery = term;
    collectionSearch.value = term;
    renderCollection();
    collectionSearch.focus({ preventScroll: true });
    return;
  }
  homeQuery = term;
  homeSearch.value = term;
  renderHome();
  homeSearch.focus({ preventScroll: true });
}

/* --------------------------------- Modale -------------------------------- */

function cleanupActiveTool() {
  if (typeof cleanupTool === 'function') {
    try {
      cleanupTool();
    } catch (error) {
      console.error('Erreur de nettoyage de l’outil', error);
    }
  }
  cleanupTool = null;
  activeTool = null;
}

function teardownTool() {
  cleanupActiveTool();
  document.title = BASE_TITLE;
  if (metaDescription) metaDescription.setAttribute('content', BASE_DESCRIPTION);
  if (dialog.open) dialog.close();
  if (!infoDialog.open) document.documentElement.classList.remove('modal-open');
}

function updateModalFavorite() {
  if (!activeTool) return;
  const isFav = favorites.has(activeTool.id);
  modalFav.classList.toggle('is-active', isFav);
  modalFav.setAttribute('aria-pressed', String(isFav));
  modalFav.setAttribute('aria-label', `${isFav ? 'Retirer' : 'Ajouter'} « ${activeTool.title} » ${isFav ? 'des' : 'aux'} favoris`);
  modalFav.title = isFav ? 'Retirer des favoris' : 'Ajouter aux favoris';
}

function recordOpen(tool) {
  const now = Date.now();
  history = [{ id: tool.id, at: now }, ...history.filter((entry) => entry.id !== tool.id)].slice(0, 24);
  usage[tool.id] = (Number(usage[tool.id]) || 0) + 1;
  writeJSON(HISTORY_KEY, history);
  writeJSON(USAGE_KEY, usage);
}

function renderToolTags(tool) {
  const keywords = [...new Set((tool.keywords || []).filter((keyword) => typeof keyword === 'string' && keyword.trim().length > 1))].slice(0, 7);
  modalTags.innerHTML = keywords
    .map((keyword) => `<button type="button" class="tag-chip" data-tag="${escapeAttr(keyword)}">${escapeHtml(keyword)}</button>`)
    .join('');
}

function renderRating(tool) {
  const current = Number(ratings[tool.id]) || 0;
  ratingStars.innerHTML = [1, 2, 3, 4, 5]
    .map(
      (value) =>
        `<button type="button" class="rating-star${value <= current ? ' is-active' : ''}" data-rating="${value}" aria-label="Donner ${value} étoile${value > 1 ? 's' : ''}" aria-pressed="${current === value}" title="${value}/5">${icon('Star')}</button>`,
    )
    .join('');
  ratingNote.textContent = current ? `${current}/5 enregistrée` : 'Pas encore noté';
}

function renderRelated(tool) {
  const ownKeywords = new Set((tool.keywords || []).map(normalize));
  const candidates = TOOLS.filter((other) => other.id !== tool.id && other.category === tool.category)
    .map((other) => {
      let overlap = 0;
      for (const keyword of other.keywords || []) if (ownKeywords.has(normalize(keyword))) overlap += 1;
      return { other, score: overlap + (Number(usage[other.id]) || 0) * 0.05 + (favorites.has(other.id) ? 0.4 : 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.other);
  relatedEl.hidden = candidates.length === 0;
  relatedList.innerHTML = candidates
    .map(
      (other) =>
        `<button type="button" class="related-chip" data-related="${escapeAttr(other.id)}">${icon(other.icon)}<span>${escapeHtml(other.title)}</span></button>`,
    )
    .join('');
}

function openTool(id, { push = true } = {}) {
  const tool = getToolById(id);
  if (!tool) return;

  const alreadyOpen = Boolean(activeTool);
  if (infoDialog.open) infoDialog.close();
  cleanupActiveTool();
  activeTool = tool;
  document.title = `${tool.title} — Boussole`;
  if (metaDescription) metaDescription.setAttribute('content', tool.description || BASE_DESCRIPTION);
  modal.className = `tool-modal accent-${tool.accent}`;
  modalIcon.innerHTML = icon(tool.icon);
  modalCat.textContent = tool.category;
  modalTitle.textContent = tool.title;
  modalIntro.textContent = tool.description;
  modalBody.innerHTML = '';
  updateModalFavorite();
  renderToolTags(tool);
  renderRating(tool);
  renderRelated(tool);

  if (!dialog.open) {
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    document.documentElement.classList.add('modal-open');
  }

  let failed = false;
  try {
    modalBody.innerHTML = tool.render();
  } catch (error) {
    failed = true;
    console.error('Erreur d’affichage de l’outil', tool.id, error);
    modalBody.innerHTML = '<p class="hint">Cet outil n’a pas pu s’afficher. Fermez la fenêtre et réessayez.</p>';
  }

  if (!failed) {
    try {
      const result = tool.init(modalBody, { close: requestCloseTool });
      cleanupTool = typeof result === 'function' ? result : null;
    } catch (error) {
      failed = true;
      console.error('Erreur d’initialisation de l’outil', tool.id, error);
      cleanupTool = null;
      modalBody.insertAdjacentHTML(
        'afterbegin',
        '<div class="note note--error"><p>Cet outil a rencontré un problème au démarrage. Rechargez la page ou essayez un autre outil.</p></div>',
      );
    }
  }

  if (!failed) recordOpen(tool);

  dialog.scrollTop = 0;
  modal.scrollTop = 0;
  const bodyScroll = modal.querySelector('.tool-modal__body');
  if (bodyScroll) bodyScroll.scrollTop = 0;

  if (push) {
    const targetHash = `#outil/${tool.id}`;
    if (window.location.hash !== targetHash) {
      if (alreadyOpen) {
        window.history.replaceState({ boussole: 'tool' }, '', targetHash);
      } else {
        window.history.pushState({ boussole: 'tool' }, '', targetHash);
        toolPushed = true;
      }
    }
  }
}

function requestCloseTool() {
  if (!dialog.open && !activeTool) return;
  const focusTarget = lastFocused;
  const wasPushed = toolPushed;
  toolPushed = false;
  teardownTool();
  if (wasPushed) {
    window.history.back();
  } else if (window.location.hash.startsWith('#outil/')) {
    window.history.replaceState(null, '', '#accueil');
    if (currentRouteKey !== 'home') {
      currentRouteKey = '';
      renderRoute({ force: true });
    }
  }
  lastFocused = null;
  if (focusTarget && focusTarget.isConnected) focusTarget.focus({ preventScroll: true });
}

function searchFromTag(tag) {
  toolPushed = false;
  teardownTool();
  homeQuery = tag;
  homeSearch.value = tag;
  homeSearchClear.hidden = false;
  window.history.replaceState(null, '', '#accueil');
  currentRouteKey = '';
  renderRoute({ force: true });
  homeSearch.focus({ preventScroll: true });
}

function toggleFavorite(id, { fromModal = false } = {}) {
  const tool = getToolById(id);
  if (!tool) return;
  const wasFav = favorites.has(id);
  if (wasFav) favorites.delete(id);
  else favorites.add(id);
  writeJSON(FAVORITES_KEY, [...favorites]);
  showToast(wasFav ? 'Retiré de vos favoris' : 'Ajouté à vos favoris');
  updateFavBadge();
  document.querySelectorAll(`[data-favorite="${id}"]`).forEach((btn) => {
    const active = favorites.has(id);
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', `${active ? 'Retirer' : 'Ajouter'} « ${tool.title} » ${active ? 'des' : 'aux'} favoris`);
    btn.title = active ? 'Retirer des favoris' : 'Ajouter aux favoris';
  });
  if (fromModal) updateModalFavorite();
  if (currentCollection && currentCollection.type === 'favorites' && !viewCollection.hidden) renderCollection();
  if (!viewStudio.hidden && iaState.favoritesOnly) renderStudio();
}

function updateFavBadge() {
  if (!favBadge) return;
  const count = favorites.size;
  if (count > 0) {
    favBadge.hidden = false;
    favBadge.textContent = count > 99 ? '99+' : String(count);
  } else {
    favBadge.hidden = true;
    favBadge.textContent = '0';
  }
}

ratingStars.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-rating]');
  if (!btn || !activeTool) return;
  const value = Number(btn.dataset.rating);
  if (ratings[activeTool.id] === value) delete ratings[activeTool.id];
  else ratings[activeTool.id] = value;
  writeJSON(RATINGS_KEY, ratings);
  renderRating(activeTool);
  showToast(ratings[activeTool.id] ? 'Merci, votre note est enregistrée.' : 'Note retirée.');
});

relatedList.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-related]');
  if (!btn) return;
  openTool(btn.dataset.related);
});

modalTags.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-tag]');
  if (!btn) return;
  searchFromTag(btn.dataset.tag);
});

modalFav.addEventListener('click', () => {
  if (activeTool) toggleFavorite(activeTool.id, { fromModal: true });
});
modalClose.addEventListener('click', requestCloseTool);
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  requestCloseTool();
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) requestCloseTool();
});
dialog.addEventListener('close', () => {
  cleanupActiveTool();
  if (!infoDialog.open) document.documentElement.classList.remove('modal-open');
});

/* ------------------------- Aide, FAQ et mon espace ----------------------- */

const INFO_SECTIONS = [
  { id: 'dashboard', label: 'Mon espace', icon: 'LayoutDashboard', title: 'Mon espace' },
  { id: 'aide', label: 'Aide & FAQ', icon: 'CircleHelp', title: 'Aide et questions fréquentes' },
  { id: 'nouveautes', label: 'Nouveautés', icon: 'Sparkles', title: 'Les nouveautés Boussole' },
  { id: 'confidentialite', label: 'Confidentialité', icon: 'ShieldCheck', title: 'Confidentialité' },
  { id: 'mentions', label: 'Mentions légales', icon: 'FileText', title: 'Mentions légales' },
];

function infoSectionMarkup(section) {
  if (section === 'dashboard') {
    const totalOpens = Object.values(usage).reduce((sum, value) => sum + (Number(value) || 0), 0);
    const ratedCount = Object.keys(ratings).length;
    const recent = history.slice(0, 5);
    return `
      <div class="info-block">
        <p>Votre tableau de bord personnel, calculé à partir de ce qui est enregistré dans ce navigateur. Aucune information ne part ailleurs.</p>
        <div class="stat-grid info-stats">
          <div class="stat-tile"><strong>${favorites.size}</strong><span>Favoris</span></div>
          <div class="stat-tile"><strong>${Object.keys(usage).length}</strong><span>Outils différents utilisés</span></div>
          <div class="stat-tile"><strong>${totalOpens}</strong><span>Ouvertures d’outils</span></div>
          <div class="stat-tile"><strong>${ratedCount}</strong><span>Outils notés</span></div>
        </div>
        <div class="inline-actions info-actions">
          <button type="button" class="btn btn--ink btn--sm" id="dash-favorites">${icon('Star')}<span>Voir mes favoris</span></button>
          <button type="button" class="btn btn--ghost btn--sm" id="dash-history">${icon('History')}<span>Voir mon historique</span></button>
        </div>
      </div>
      <div class="info-block">
        <h3>Derniers outils ouverts</h3>
        ${
          recent.length
            ? `<ul class="info-history">${recent
                .map((entry) => {
                  const tool = getToolById(entry.id);
                  const when = new Date(entry.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
                  return `<li><button type="button" class="text-btn" data-open-recent="${escapeAttr(entry.id)}">${icon(tool.icon)}<span>${escapeHtml(tool.title)}</span><small>${when}</small></button></li>`;
                })
                .join('')}</ul>`
            : '<p class="hint">Aucun outil ouvert pour l’instant. Votre historique apparaîtra ici.</p>'
        }
      </div>
      <div class="info-block">
        <h3>Sauvegarde, import et suppression</h3>
        <p>Exportez vos favoris, votre historique, vos notes et réglages dans un fichier JSON, ou restaurez-les sur un autre navigateur. Les données des outils (listes, budgets, carnets…) sont aussi incluses.</p>
        <div class="inline-actions info-actions">
          <button type="button" class="btn btn--ink btn--sm" id="data-export">${icon('Download')}<span>Exporter mes données</span></button>
          <label class="btn btn--ghost btn--sm" for="data-import">${icon('Upload')}<span>Importer un fichier</span></label>
          <input type="file" id="data-import" class="sr-only" accept="application/json,.json" />
        </div>
        <div class="inline-actions info-actions">
          <button type="button" class="btn btn--ghost btn--sm" id="data-clear">${icon('Trash2')}<span>Effacer mes données locales</span></button>
        </div>
        <p class="hint" id="data-feedback" role="status"></p>
        <p class="hint">La synchronisation entre appareils n’est pas disponible : il n’y a ni compte ni serveur de stockage. L’export/import manuel la remplace.</p>
      </div>`;
  }

  if (section === 'aide') {
    return `
      <div class="info-block">
        <p>Boussole rassemble <strong>${TOOLS.length} outils</strong> rangés dans ${CATEGORIES.length} dossiers thématiques. Tout est utilisable sans compte. La plupart des outils fonctionnent hors ligne une fois le site chargé.</p>
        <div class="faq-list">
          <details open>
            <summary>Comment trouver un outil rapidement ?</summary>
            <p>Tapez un mot dans la barre de recherche de l’accueil : le nom d’un outil, une fonction, un mot-clé ou une catégorie. Les résultats s’affichent instantanément en grille et un clic ouvre l’outil directement, sans entrer dans un dossier. Vous pouvez aussi ouvrir un dossier, puis utiliser sa recherche interne et son compteur d’outils. La touche <kbd>/</kbd> (ou <kbd>Ctrl</kbd> + <kbd>K</kbd>) ramène à la recherche. Le bouton « Outil au hasard » (icône de dés en haut de la page) ouvre une découverte.</p>
          </details>
          <details>
            <summary>Comment sont rangés les outils ?</summary>
            <p>Chaque outil appartient à un seul dossier, choisi selon sa fonction principale : ${CATEGORIES.map((category) => escapeHtml(category.label)).join(', ')}. Les ${AI_COUNT} outils IA suivent la même règle : l’assistant, les images et les documents IA sont dans <strong>Intelligence artificielle</strong> ; la météo dans <strong>Météo et environnement</strong> ; la transcription et la voix dans <strong>Audio et musique</strong> ; les miniatures, sous-titres et vidéos dans <strong>Vidéo et YouTube</strong> ; les analyses de pages dans <strong>Sites Web et SEO</strong> ; les conseils du quotidien dans leur dossier thématique (Cuisine, Voyage, Argent, Santé, Maison, Organisation, Études) ; les insolites dans <strong>Jeux et divertissement</strong>. Le dossier Intelligence artificielle donne aussi accès au <strong>Studio IA</strong>, qui réunit les ${AI_COUNT} outils IA par famille.</p>
          </details>
          <details>
            <summary>Comment fonctionnent File Transfer et Link Shortener ?</summary>
            <p>Les deux outils du dossier <strong>Partage et liens</strong> utilisent un backend réel sur Boussole (Cloudflare Worker, base D1 et stockage objet R2), sans aucun appel à l’IA. <strong>File Transfer</strong> envoie les fichiers choisis vers le stockage R2 avec un lien aléatoire, une expiration de 1 heure à 30 jours, un mot de passe facultatif et une suppression manuelle possible ; l’accès est coupé dès l’expiration et les fichiers expirés sont purgés automatiquement du stockage lors du nettoyage suivant (déclenché par l’activité de partage, au plus toutes les 5 minutes). <strong>Link Shortener</strong> enregistre l’URL et l’alias dans D1, redirige via <code>/s/…</code> et compte les clics de façon agrégée, sans cookie de suivi ni stockage d’adresse IP. Les limites réelles (taille, nombre de fichiers, quota de stockage, nombre de liens par heure et par jour) sont affichées dans chaque outil et proviennent du serveur.</p>
          </details>
          <details>
            <summary>Mes données sont-elles envoyées sur Internet ?</summary>
            <p>Non pour la grande majorité des outils : calculs, listes, favoris, images, PDF, la plupart des traitements de texte, le coffre-fort et les sauvegardes restent dans votre navigateur. Deux outils du dossier <strong>Partage et liens</strong> utilisent volontairement le backend Boussole : <strong>File Transfer</strong> envoie les fichiers choisis vers le stockage objet Cloudflare R2 (lien de téléchargement) et <strong>Link Shortener</strong> enregistre l’URL à raccourcir et ses statistiques agrégées dans la base Cloudflare D1. Les <strong>${AI_COUNT} outils IA</strong> (dossier Intelligence artificielle, Studio IA et outils IA rangés dans les dossiers thématiques) envoient leur demande au relais Boussole uniquement quand vous cliquez sur le bouton : le texte, le document extrait, l’image ou l’audio nécessaire est alors analysé par le modèle (Google Gemini, ou le fournisseur compatible détecté côté serveur). La clé API reste sur le serveur et n’est jamais envoyée au navigateur. L’état du modèle affiché à l’ouverture n’appelle pas le modèle et ne consomme aucun crédit. Les trois outils historiques — Reformulateur, Résumeur et Générateur de texte — sont en mode local sans envoi par défaut : le modèle IA n’est utilisé que si vous choisissez « IA » puis cliquez sur le bouton. Un résultat IA identique est réutilisé 15 minutes dans l’onglet, sans nouvel appel. Quelques autres outils précis ont besoin d’Internet et lancent la requête uniquement après un clic : météo, indice UV et qualité de l’air (ville envoyée à Open-Meteo), convertisseur de devises (taux BCE via Frankfurter), dictionnaire (mot envoyé au Wiktionnaire), traducteur (texte envoyé à MyMemory) et vérificateur de fuites (5 caractères du hash SHA-1 envoyés à Have I Been Pwned). Les trois outils Web (extracteur de code source HTML, extracteur de fichiers et cloneur de page) envoient l’adresse de la page à un relais Boussole, qui la récupère pour vous ; la page et ses fichiers sont ensuite traités dans votre navigateur. Ces limites sont indiquées dans chaque outil.</p>
          </details>
          <details>
            <summary>Comment conserver mes favoris, listes et notes ?</summary>
            <p>Ils sont enregistrés dans le stockage local de ce navigateur. Ils restent disponibles après fermeture, sauf si vous effacez les données du site ou naviguez en fenêtre privée. Touchez l’étoile d’un outil pour l’ajouter à vos favoris, puis retrouvez-les avec l’étoile en haut de la page. Pour changer d’appareil, ouvrez <button type="button" class="text-btn" data-info-section="dashboard">Mon espace</button> et utilisez l’export puis l’import du fichier JSON.</p>
          </details>
          <details>
            <summary>Puis-je installer Boussole comme une application ?</summary>
            <p>Oui, Boussole est une application web installable (PWA). Après installation, elle s’ouvre dans sa propre fenêtre et le cache permet de retrouver l’interface hors ligne. Les outils en ligne ont bien sûr besoin d’une connexion.</p>
            <div class="inline-actions info-actions">
              <button type="button" class="btn btn--ink btn--sm" id="pwa-install"${deferredPrompt ? '' : ' hidden'}>${icon('Download')}<span>Installer Boussole</span></button>
              <span class="hint">Si le bouton n’apparaît pas : menu du navigateur → « Installer l’application » ou « Ajouter à l’écran d’accueil ».</span>
            </div>
          </details>
          <details>
            <summary>Les résultats sont-ils garantis ?</summary>
            <p>Boussole fournit des estimations et des aides pratiques. Les calculs de santé, d’argent, d’impôts, de droit ou de sécurité sont indicatifs : vérifiez les informations importantes auprès d’un professionnel qualifié. Les outils PDF, images et fichiers fonctionnent localement, avec les limites propres aux navigateurs (indiquées dans chaque outil).</p>
          </details>
          <details>
            <summary>Peut-on ouvrir un outil ou un dossier directement par un lien ?</summary>
            <p>Oui. Chaque outil possède sa propre adresse de la forme <code>#outil/nom-de-loutil</code>, par exemple <code>#outil/tva</code>. Chaque dossier a aussi son adresse, par exemple <code>#dossier/calculs-conversions</code> ou <code>#dossier/intelligence-artificielle</code>. Copiez l’adresse depuis la barre du navigateur pour partager ou mettre en favori un outil ou un dossier précis.</p>
          </details>
          <details>
            <summary>Comment sont choisis les outils « au hasard » et les tirages ?</summary>
            <p>Les tirages utilisent une source aléatoire cryptographique du navigateur quand elle est disponible. Le bouton « Outil au hasard » évite simplement de retomber deux fois de suite sur le même outil.</p>
          </details>
          <details>
            <summary>La synchronisation et les outils IA sont-ils disponibles ?</summary>
            <p>La synchronisation automatique entre appareils n’est pas disponible : il n’y a ni compte ni stockage serveur de vos données. La sauvegarde passe par l’export et l’import d’un fichier JSON dans <button type="button" class="text-btn" data-info-section="dashboard">Mon espace</button>. En revanche, le <strong>Studio IA</strong> (accessible depuis le dossier Intelligence artificielle ou par l’adresse <code>#ia</code>) réunit les <strong>${AI_COUNT} outils IA</strong> par famille : assistant conversationnel (conservé le temps de l’onglet), météo intelligente sur données réelles Open-Meteo, résumé de PDF, analyse de pages Web et SEO, génération d’images, transcription audio, voix synthétique, outils du quotidien et insolites. Chaque outil reste rangé dans son dossier thématique. Ils passent tous par le relais Boussole : la clé API reste sur le serveur et n’est jamais envoyée au navigateur. Quand une fonctionnalité n’est pas disponible avec la clé configurée (par exemple la génération d’images si le quota du fournisseur est insuffisant), l’outil l’indique clairement et reste désactivé. Les limites d’utilisation (quotas par minute, par jour et par connexion) sont appliquées côté serveur. Le dossier <strong>Sécurité et confidentialité</strong> permet aussi de protéger un PDF par mot de passe (chiffrement natif AES-256), de protéger des documents Word/Excel avec le chiffrement natif Microsoft Office et des archives ZIP en AES-256, de déverrouiller PDF, documents Office chiffrés et ZIP avec <strong>Lock My File – Universal Compatible</strong>, de chiffrer des fichiers avec AES-256-GCM, de créer des ZIP protégés et de nettoyer les métadonnées, directement dans le navigateur.</p>
          </details>
        </div>
      </div>`;
  }

  if (section === 'nouveautes') {
    const byCategory = CATEGORIES.map((category) => {
      const count = CATEGORY_COUNTS[category.id] || 0;
      return `<li><strong>${escapeHtml(category.label)}</strong> — ${plural(count, 'outil', 'outils')}</li>`;
    }).join('');
    return `
      <div class="info-block">
        <p><strong>Nouvel explorateur :</strong> Boussole réunit ${TOOLS.length} outils dans ${CATEGORIES.length} dossiers thématiques. La page d’accueil ne contient qu’une barre de recherche et les dossiers ; un clic sur un dossier affiche ses outils avec une recherche interne et un compteur.</p>
        <h3>Partage et liens : deux outils connectés au backend</h3>
        <ul class="info-list">
          <li><strong>File Transfer :</strong> envoi de 1 à 5 fichiers (25 Mo par fichier, 100 Mo par transfert) vers le stockage objet Cloudflare R2, progression réelle en octets, lien unique aléatoire, expiration de 1 heure à 30 jours, mot de passe facultatif (PBKDF2), téléchargement individuel ou groupé en ZIP côté serveur, suppression avant expiration et nettoyage automatique des fichiers expirés.</li>
          <li><strong>Link Shortener :</strong> raccourcissement d’URL avec alias facultatif, QR code, expiration facultative de 1 heure à 90 jours, désactivation, réactivation et suppression, redirection 302 réelle via <code>/s/…</code>, tableau de bord avec clics totaux, visiteurs uniques estimés sur 30 jours (empreinte HMAC pseudonymisée conservée 30 jours au maximum puis supprimée), dernier clic, répartition quotidienne sur 30 jours et pays approximatifs lorsqu’ils sont fournis par Cloudflare.</li>
        </ul>
        <h3>Une classification revue</h3>
        <ul class="info-list">
          <li><strong>Un seul dossier par outil :</strong> chaque outil est rangé selon sa fonction principale, sans doublon ni dossier fourre-tout.</li>
          <li><strong>Convertisseurs de fichiers :</strong> 129 convertisseurs locaux rangés en 4 familles — <strong>Audio, Vidéo, Document et Code</strong>. Le dossier n’affiche qu’une grille de 4 familles ; chaque famille s’ouvre sur deux menus déroulants <strong>Format de départ</strong> et <strong>Format d’arrivée</strong>, puis sur le convertisseur correspondant. Un bouton « Inverser » propose la conversion inverse quand elle existe. Les 102 nouveaux convertisseurs partagent la même interface (aperçu, options, progression réelle, tailles avant/après, série et ZIP) ; les 27 convertisseurs historiques réutilisés (dont 13 déplacés depuis d’autres dossiers pour éviter les doublons, y compris les conversions de sites Web : ZIP vers HTML unique, HTML unique vers ZIP, HTML ou ZIP vers site hors ligne) conservent leur interface d’origine et sont présélectionnés sur le bon mode. Le dossier « Création et conversion de sites Web » a été supprimé : son aperçu de site ZIP rejoint « Fichiers et archives », et les trois conversions rejoignent la famille Code. Les outils IA (comme la synthèse vocale) restent dans l’espace IA. Les conversions impossibles sans moteur propriétaire ne sont pas proposées : <strong>ZIP vers RAR</strong> (encodeur RARLAB <code>rar</code> indisponible) et <strong>RAW vers JPG</strong> (décodeur LibRaw absent) ; les PDF scannés sans texte nécessitent une OCR, indisponible ici.</li>
          <li><strong>Speech to text en direct :</strong> nouvel outil non-IA dans « Audio et musique » et accessible depuis la famille Audio des convertisseurs. L’interface, les compteurs et le texte restent locaux ; la reconnaissance vocale est fournie par le navigateur (service vocal intégré, souvent en ligne) en mode continu avec redémarrage automatique (durée illimitée côté application). L’outil propose 144 langues et variantes BCP-47 filtrables (la disponibilité exacte dépend du service vocal du navigateur, avec un message clair si une langue n’est pas prise en charge), un texte final éditable, la transcription intermédiaire en direct, un minuteur, des compteurs de mots et de caractères, la copie et le téléchargement .txt. Aucune limite de durée, de nombre de mots ou de taille de texte.</li>
          <li><strong>Dossiers spécialisés :</strong> PDF et documents, Fichiers et archives, Convertisseurs de fichiers, Images et photographie, Audio et musique, Vidéo et YouTube, Internet et URL, Sites Web et SEO, Réseaux sociaux, Développement et programmation, Sécurité et confidentialité, Organisation et productivité, Temps, dates et calendriers, Santé et bien-être, Maison et quotidien, Cuisine et alimentation, Voyage et mobilité, Études et apprentissage, Météo et environnement, Jeux et divertissement.</li>
          <li><strong>Texte et rédaction :</strong> dossier ajouté pour regrouper correction, traduction, CV, lettres, e-mails et générateurs de textes sans créer de catégorie fourre-tout.</li>
          <li><strong>${AI_COUNT} outils IA répartis par thème :</strong> assistant, images et documents IA dans Intelligence artificielle ; météo dans Météo et environnement ; transcription, voix et scripts audio dans Audio et musique ; miniatures, sous-titres et vidéos dans Vidéo et YouTube ; analyse de pages dans Sites Web et SEO ; conseils du quotidien dans Cuisine, Voyage, Argent, Santé, Maison, Organisation et Études ; insolites dans Jeux et divertissement.</li>
          <li><strong>Recherche instantanée :</strong> par nom, fonction, mot-clé ou catégorie, avec suggestion de recherche proche quand aucun outil ne correspond. Un résultat s’ouvre directement sans passer par son dossier.</li>
          <li><strong>Dossiers cliquables :</strong> grille responsive, compteur réel par dossier, recherche interne, bouton retour, favoris et historique conservés.</li>
        </ul>
        <h3>Studio IA : ${AI_COUNT} outils</h3>
        <p>Accessible depuis le dossier <strong>Intelligence artificielle</strong> ou par <code>#ia</code>, le Studio IA réunit les ${AI_COUNT} outils IA par famille (assistant, météo intelligente, images, documents, web et SEO, vidéo et audio, quotidien, insolites), avec recherche, favoris partagés, historique des utilisations IA, indicateurs de chargement, erreurs lisibles et quotas serveur affichés.</p>
        <p class="hint">Économie des crédits : conversions, calculs, générateurs simples et traitements de fichiers restent locaux et gratuits ; l’IA n’est appelée que sur un clic, jamais à l’ouverture. Un résultat texte identique est réutilisé 15 minutes dans l’onglet, les prévisions météo sont mises en cache 10 à 30 minutes et aucun test automatique d’image ou de voix n’est lancé : un échec de quota n’est mémorisé qu’après une vraie demande.</p>
        <ul class="info-list">
          <li><strong>Assistant IA universel :</strong> questions, explications, résumés, traductions, correction, reformulation, idées, e-mails, documents, code et analyse de fichiers, avec conversation conservée pendant la session et plusieurs styles de réponse.</li>
          <li><strong>Météo intelligente :</strong> météo actuelle, 24 heures, 7 à 14 jours, température ressentie, pluie, vent, rafales, humidité, pression, UV, qualité de l’air, lever et coucher du soleil, nuages, visibilité, risques estimés, carte interactive OpenStreetMap, comparaison de 5 modèles Open-Meteo et conseils IA appuyés sur ces données réelles.</li>
          <li><strong>Web et SEO :</strong> résumé de page, analyse d’URL, extraction d’informations, FAQ, explication de site, audit SEO avec contrôles automatiques et score, problèmes SEO, descriptions, titres et mots-clés, comparaison de deux sites, explication du HTML, génération de code HTML et de pages Web.</li>
          <li><strong>Documents :</strong> résumé de PDF, assistant de lecture, extraction de données, analyse, génération de PDF, CV, lettres de motivation, contrats modèles, traduction, comparaison, correction, présentations HTML, tableaux Excel (.xlsx) et analyse de CSV.</li>
          <li><strong>Images :</strong> génération, suppression d’arrière-plan, amélioration, agrandissement local, logos, fonds d’écran, photos de profil, miniatures YouTube, mèmes, affiches, description d’image, OCR et modification par instruction (selon les capacités réelles de la clé).</li>
          <li><strong>Vidéo et audio :</strong> résumé YouTube (sous-titres ou description), transcription, résumé d’enregistrement, langue, traduction, sous-titres SRT, scripts vidéo, idées, descriptions et titres YouTube, scripts de podcast et voix synthétique.</li>
          <li><strong>Quotidien et insolites :</strong> cuisine, menus, courses, voyage, itinéraires, budget, journée, révisions, sport, jardinage, plantes, animaux, tâches, bricolage, comparateur de produits, roast, faux historique, faux Google, brainrot, excuses, vie aléatoire, photo, complot parodique, fausse news parodique, pseudos, mèmes et prédictions.</li>
        </ul>
        <h3>La collection d’origine</h3>
        <ul class="info-list">
          <li><strong>Calculs et argent :</strong> calculatrices classique, scientifique et graphique, fractions, équations, géométrie, salaire brut/net, capacité d’emprunt, budget, abonnements, dettes, marge…</li>
          <li><strong>Organisation :</strong> tâches, calendriers mensuel et hebdomadaire, agenda, notes, rappels, habitudes, chronomètre, Pomodoro, compte à rebours, Kanban, progression.</li>
          <li><strong>Fichiers, PDF et images :</strong> fusion, séparation et lecture de PDF, images en PDF, PDF en images, filigrane, signature, ZIP, XLSX, JSON/CSV/XML ; compression, recadrage, retouche, mèmes, collages, favicon, code-barres, GIF, visuels pour les réseaux.</li>
          <li><strong>Sécurité et confidentialité :</strong> Protect My File, Lock My File – Universal Compatible (PDF AES-256, Word/Excel au chiffrement natif Microsoft Office, ZIP AES-256, images et autres fichiers en archive ZIP AES-256, avec déverrouillage), Unlock My File, Encrypt My File (AES-256-GCM), Protect My PDF (mot de passe natif AES-256), Protect My Image, Secure ZIP (AES-256), File Integrity Checker (SHA-256) et Metadata Remover (EXIF, XMP, propriétés Office et PDF).</li>
          <li><strong>Texte, langues et réseaux sociaux :</strong> correction, reformulation, résumé et générateur de texte (avec un mode IA pour ces trois outils), traduction, CV, lettres, e-mails, générateurs de contenu, calendrier éditorial, compteurs par réseau.</li>
          <li><strong>Maison, auto, voyages :</strong> ménage, repas, lessive, peinture, carrelage, consommation d’eau, carburant, contrôle technique, valise, itinéraires, partage de dépenses.</li>
          <li><strong>Études, santé et jeux :</strong> quiz, flashcards, conjugueur, dictionnaire, entraînements, programmes sportifs, hydratation, méditation, roue, pendu, morpion, sudoku, taquin, blind-test, tests de réflexes et de frappe.</li>
          <li><strong>Pratique et sécurité :</strong> météo, UV, qualité de l’air, lever du soleil, jours fériés, horloge mondiale, devises, coffre-fort chiffré, QR Wi-Fi, vérification de fuites, sous-réseaux IP, regex.</li>
          <li><strong>Le site :</strong> recherche instantanée et suggestions, dossiers, favoris, historique, tableau de bord, export/import, mode sombre, installation PWA et fonctionnement hors ligne.</li>
        </ul>
        <h3>Répartition par dossier</h3>
        <ul class="info-list info-list--two">${byCategory}</ul>
      </div>`;
  }

  if (section === 'confidentialite') {
    return `
      <div class="info-block">
        <p>Boussole est conçue pour limiter au strict nécessaire les données qui quittent votre appareil.</p>
        <h3>Ce qui reste sur votre appareil</h3>
        <ul class="info-list">
          <li>Les calculs, textes, images, PDF, archives et fichiers que vous ouvrez sont traités dans le navigateur (JavaScript, Canvas, WebCrypto). Aucun fichier n’est téléversé sur Boussole en dehors des outils IA que vous lancez et de l’outil <strong>File Transfer</strong>, qui envoie volontairement les fichiers choisis vers le stockage Cloudflare R2 de Boussole pour les partager par lien. Pour les outils IA, les PDF et DOCX sont lus dans votre navigateur et seul le texte extrait est envoyé ; les images et audios sont compressés localement avant l’envoi ; le texte de l’assistant reste dans le stockage de session de l’onglet.</li>
          <li><strong>Partage et liens :</strong> File Transfer conserve les fichiers dans Cloudflare R2 et leurs métadonnées dans Cloudflare D1 (nom, taille, type, dates, nombre de téléchargements, empreinte PBKDF2 du mot de passe éventuel) jusqu’à l’expiration ou la suppression ; un transfert non finalisé est purgé au plus tard après une heure. Link Shortener conserve l’URL de destination, le code court, les dates et des statistiques agrégées (clics par jour, pays approximatif sous forme de code, estimation des visiteurs uniques sur 30 jours par empreinte HMAC pseudonymisée de l’IP et du navigateur, conservée 30 jours au maximum puis supprimée ; ni l’IP ni le User-Agent ne sont conservés). Les jetons permettant de gérer vos transferts et liens restent dans le stockage local de ce navigateur (200 entrées au maximum par outil ; une fois cette limite atteinte, l’outil demande d’en supprimer avant d’en créer un nouveau).</li>
          <li>Les résultats IA réussis (texte, contrôles, analyses) et les données météo peuvent être conservés temporairement dans le stockage de session de l’onglet (15 minutes pour l’IA, 10 à 30 minutes pour la météo, 12 heures pour le géocodage) afin de réutiliser une réponse identique sans nouvel appel. Ils disparaissent à la fermeture de l’onglet ou avec l’effacement des données du site.</li>
          <li>Les outils du dossier <strong>Sécurité et confidentialité</strong> (protection, déverrouillage, chiffrement, archive ZIP, empreintes, métadonnées) travaillent uniquement en local : les fichiers personnels ne sont ni envoyés ni conservés après le traitement, et les mots de passe saisis ne sont jamais enregistrés ni stockés en clair.</li>
          <li>Favoris, historique, notes, listes, budgets, réglages et notes attribuées aux outils sont gardés dans le stockage local du navigateur.</li>
          <li>Aucun cookie publicitaire, aucun outil de mesure d’audience, aucun profil, aucune inscription. Un seul cookie technique peut être déposé : le cookie de déverrouillage d’un transfert protégé par mot de passe (HttpOnly, SameSite=Lax, signé et lié à ce transfert, durée de vie du transfert).</li>
        </ul>
        <h3>Les seuls outils en ligne (lancés par vous)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Outil</th><th>Ce qui est envoyé</th><th>Destinataire</th></tr></thead>
            <tbody>
              <tr><td>Météo, indice UV, qualité de l’air</td><td>Le nom de la ville recherchée (ou coordonnées choisies)</td><td>Relais Boussole (/api/weather) : API météo configurée (WeatherAPI.com ou OpenWeatherMap) ou Open-Meteo</td></tr>
              <tr><td>Convertisseur de devises</td><td>Aucune donnée personnelle : demande des taux du jour</td><td>Frankfurter (taux BCE)</td></tr>
              <tr><td>Dictionnaire</td><td>Le mot recherché</td><td>Wiktionnaire (Wikimedia)</td></tr>
              <tr><td>Traducteur</td><td>Le texte à traduire et les langues choisies</td><td>MyMemory</td></tr>
              <tr><td>Outils IA (Studio IA, dossier Intelligence artificielle, outils IA thématiques et mode IA du Reformulateur, du Résumeur et du Générateur de texte)</td><td>La demande, le texte ou le document extrait (12 000 à 36 000 caractères selon l’outil), l’image ou l’audio nécessaire ; l’adresse d’une page ou d’une vidéo pour les outils Web et YouTube</td><td>Relais Boussole (/api/ai), puis le fournisseur IA configuré (Google Gemini)</td></tr>
              <tr><td>Météo intelligente</td><td>Les coordonnées du lieu affiché, le nom du lieu et la question éventuelle</td><td>Relais Boussole : API météo configurée ou Open-Meteo (prévisions), Open-Meteo (air, modèles), OpenStreetMap (carte), relais Boussole puis fournisseur IA pour l’analyse</td></tr>
              <tr><td>Vérificateur de fuites</td><td>Les 5 premiers caractères du hash SHA-1 du mot de passe (le mot de passe n’est jamais envoyé)</td><td>Have I Been Pwned</td></tr>
              <tr><td>Extracteur HTML, extracteur de fichiers, cloneur de page</td><td>L’adresse de la page à lire, puis les adresses des fichiers demandés</td><td>Relais Boussole (/api/fetch), puis le site cible</td></tr>
              <tr><td>File Transfer</td><td>Les fichiers choisis, leur nom, leur type et le mot de passe éventuel (transmis une fois, jamais stocké en clair, conservé sous forme d’empreinte PBKDF2)</td><td>Relais Boussole (/api/transfers), stockage Cloudflare R2 et base Cloudflare D1</td></tr>
              <tr><td>Link Shortener</td><td>L’URL à raccourcir et l’alias éventuel ; lors d’un clic, l’URL courte demandée et une empreinte HMAC pseudonymisée conservée 30 jours au maximum pour estimer les visiteurs uniques, sans IP ni User-Agent stockés</td><td>Relais Boussole (/api/links, /s/…), base Cloudflare D1 ; vérification DNS via Cloudflare 1.1.1.2 et, si une clé serveur est configurée, Google Safe Browsing ; pays approximatif fourni par Cloudflare</td></tr>
            </tbody>
          </table>
        </div>
        <p>Ces services tiers reçoivent les requêtes selon leurs propres politiques de confidentialité. Le relais Boussole ne conserve pas les pages et le service worker ne les met pas en cache : chaque lecture est refaite au moment de votre clic. Pour les outils IA, le relais Boussole transmet la demande au modèle sans la conserver et la clé API reste côté serveur : elle n’est jamais exposée dans le navigateur. Il ne garde que des compteurs anonymes (adresse IP hachée, minute et jour) et, si une génération d’image ou de voix a échoué, la raison de cet échec pendant 24 h, pour limiter les abus, éviter de répéter un appel voué à l’échec et afficher clairement les fonctions indisponibles. Aucun test automatique de ces capacités n’est lancé à l’ouverture : un échec n’est mémorisé qu’après une vraie demande. N’utilisez pas les outils en ligne pour des informations que vous ne souhaitez pas partager avec eux.</p>
        <h3>Vos droits et votre contrôle</h3>
        <p>Vous pouvez exporter ou effacer toutes les données locales depuis <button type="button" class="text-btn" data-info-section="dashboard">Mon espace</button>. Le site est hébergé par Freebuff Sites (Cloudflare), qui peut enregistrer des journaux techniques de connexion (adresse IP, date, URL demandée) comme tout hébergeur.</p>
      </div>`;
  }

  return `
    <div class="info-block">
      <h3>Éditeur</h3>
      <p>Boussole est un site outil indépendant édité à titre personnel. Il ne propose ni compte utilisateur, ni service payant, ni messagerie de contact. Les outils File Transfer et Link Shortener stockent temporairement les fichiers et liens que vous créez sur l’infrastructure Cloudflare de Freebuff Sites (R2 et D1) ; supprimez un transfert ou un lien dès que vous n’en avez plus besoin.</p>
      <h3>Hébergement</h3>
      <p>Le site est hébergé par Freebuff Sites, sur l’infrastructure Cloudflare. L’adresse de production est <code>https://boussole.freebuff.site</code>.</p>
      <h3>Propriété et responsabilité</h3>
      <p>Les textes, l’interface et le code de Boussole sont fournis pour un usage personnel et professionnel raisonnable. Les résultats sont des estimations ou des aides : ils ne constituent ni un conseil médical, ni un conseil financier, fiscal ou juridique. Vérifiez les informations sensibles auprès d’un professionnel.</p>
      <p>Les services tiers mentionnés dans la rubrique Confidentialité (Open-Meteo, OpenStreetMap, Frankfurter, Wiktionnaire, MyMemory, Have I Been Pwned, Google Gemini et tout fournisseur IA compatible configuré) sont indépendants de Boussole ; leur disponibilité peut changer. Les pages lues par les outils Web et les demandes traitées par les outils IA le sont via les relais de Boussole, à la demande de l’utilisateur et sans contourner les protections d’accès. Les résultats IA sont indicatifs et peuvent contenir des erreurs : vérifiez les informations importantes.</p>
      <h3>Logiciels libres</h3>
      <p>Boussole s’appuie sur des bibliothèques open source, notamment Lucide (icônes), pdf-lib, @cantoo/pdf-lib, PDF.js, @zip.js/zip.js, fflate, qrcode-generator, gifenc, gifuct-js, Fontsource (Fraunces et DM Sans), ainsi que Vite. Leurs licences respectives s’appliquent.</p>
      <h3>Cookies</h3>
      <p>Boussole ne dépose aucun cookie publicitaire ni de mesure d’audience. Un cookie technique <code>HttpOnly</code>, signé, lié au transfert concerné et limité à sa durée de vie, peut être posé uniquement lorsqu’un destinataire déverrouille un transfert protégé par mot de passe. Le stockage local du navigateur mémorise vos préférences, vos contenus et les jetons de gestion de vos transferts et liens.</p>
      <p class="hint">Dernière mise à jour de cette page : décembre 2026.</p>
    </div>`;
}

function renderInfoTabs() {
  infoTabs.innerHTML = INFO_SECTIONS.map(
    (section) =>
      `<button type="button" class="info-tab${state.infoSection === section.id ? ' is-active' : ''}" data-info-tab="${section.id}" aria-pressed="${state.infoSection === section.id}">${icon(section.icon)}<span>${escapeHtml(section.label)}</span></button>`,
  ).join('');
}

function renderInfo() {
  const section = INFO_SECTIONS.find((item) => item.id === state.infoSection) || INFO_SECTIONS[1];
  infoIcon.innerHTML = icon(section.icon);
  infoTitle.textContent = section.title;
  infoModal.className = `tool-modal info-modal accent-${section.id === 'confidentialite' ? 'blue' : section.id === 'nouveautes' ? 'red' : section.id === 'dashboard' ? 'yellow' : 'ink'}`;
  renderInfoTabs();
  infoContent.innerHTML = infoSectionMarkup(section.id);
  clearArmed = false;
  bindInfoActions();
  infoModal.scrollTop = 0;
}

function openInfo(section = 'aide') {
  state.infoSection = INFO_SECTIONS.some((item) => item.id === section) ? section : 'aide';
  renderInfo();
  if (!infoDialog.open) {
    infoDialog.showModal();
    document.documentElement.classList.add('modal-open');
  }
  infoClose.focus({ preventScroll: true });
}

function closeInfo() {
  if (infoDialog.open) infoDialog.close();
  if (!dialog.open) document.documentElement.classList.remove('modal-open');
}

function allLocalData() {
  const data = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('boussole:')) data[key] = localStorage.getItem(key);
    }
  } catch {
    /* stockage inaccessible */
  }
  return data;
}

function refreshAfterDataChange() {
  updateFavBadge();
  renderInfo();
  renderRoute({ force: true });
}

function bindInfoActions() {
  const feedback = $('data-feedback');
  const setFeedback = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  };

  $('dash-favorites')?.addEventListener('click', () => {
    closeInfo();
    navigate('#favoris');
  });
  $('dash-history')?.addEventListener('click', () => {
    closeInfo();
    navigate('#historique');
  });
  infoContent.querySelectorAll('[data-open-recent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeInfo();
      openTool(btn.dataset.openRecent);
    });
  });
  infoContent.querySelectorAll('[data-info-section]').forEach((btn) => {
    btn.addEventListener('click', () => openInfo(btn.dataset.infoSection));
  });

  $('data-export')?.addEventListener('click', () => {
    const data = { app: 'Boussole', version: 2, exportedAt: new Date().toISOString(), entries: allLocalData() };
    downloadText(`boussole-donnees-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
    setFeedback('Export prêt : le fichier a été téléchargé.');
  });

  $('data-import')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const entries = parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : null;
      if (!entries) throw new Error('Format de sauvegarde non reconnu.');
      let count = 0;
      for (const [key, value] of Object.entries(entries)) {
        if (!key.startsWith('boussole:') || typeof value !== 'string') continue;
        try {
          localStorage.setItem(key, value);
          count += 1;
        } catch {
          /* ignorer une entrée impossible à écrire */
        }
      }
      if (!count) throw new Error('Aucune donnée Boussole trouvée dans ce fichier.');
      loadStoredState();
      applyTheme(theme);
      collectionQuery = '';
      refreshAfterDataChange();
      showToast(`${count} donnée${count > 1 ? 's' : ''} importée${count > 1 ? 's' : ''}.`);
    } catch (error) {
      setFeedback(error?.message || 'Import impossible : fichier illisible.', true);
    }
  });

  $('data-clear')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    if (!clearArmed) {
      clearArmed = true;
      btn.querySelector('span').textContent = 'Cliquez à nouveau pour tout effacer';
      setFeedback('Cette action supprimera favoris, historique, notes, listes, réglages, conversation IA et caches IA/météo de cet onglet. Cliquez à nouveau pour confirmer.');
      return;
    }
    clearArmed = false;
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith('boussole:')) keys.push(key);
      }
      keys.forEach((key) => localStorage.removeItem(key));
    } catch {
      /* stockage inaccessible */
    }
    // Caches de session (statut et résultats IA, prévisions météo, conversation)
    // et caches mémoire des modules déjà chargés dans l’onglet.
    try {
      const sessionKeys = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('boussole:')) sessionKeys.push(key);
      }
      sessionKeys.forEach((key) => sessionStorage.removeItem(key));
    } catch {
      /* stockage de session inaccessible */
    }
    try {
      const [{ resetAIClientCache }, { resetWeatherClientCache }] = await Promise.all([
        import('./lib/ai.js'),
        import('./lib/weather-client.js'),
      ]);
      resetAIClientCache();
      resetWeatherClientCache();
    } catch {
      /* modules non chargés : le stockage de session est déjà vidé */
    }
    loadStoredState();
    applyTheme('light');
    homeQuery = '';
    homeSearch.value = '';
    homeSearchClear.hidden = true;
    collectionQuery = '';
    collectionSearch.value = '';
    resetStudioFilters();
    refreshAfterDataChange();
    showToast('Toutes les données locales ont été effacées.');
  });

  const installBtn = $('pwa-install');
  if (installBtn) {
    installBtn.hidden = !deferredPrompt;
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try {
        await deferredPrompt.userChoice;
      } catch {
        /* promesse refusée */
      }
      deferredPrompt = null;
      const current = $('pwa-install');
      if (current) current.hidden = true;
    });
  }
}

infoTabs.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-info-tab]');
  if (!btn) return;
  state.infoSection = btn.dataset.infoTab;
  renderInfo();
});
infoClose.addEventListener('click', closeInfo);
infoDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeInfo();
});
infoDialog.addEventListener('click', (event) => {
  if (event.target === infoDialog) closeInfo();
});
infoDialog.addEventListener('close', () => {
  if (!dialog.open) document.documentElement.classList.remove('modal-open');
});

/* --------------------------------- Thème --------------------------------- */

function applyTheme(nextTheme, persist = false) {
  theme = nextTheme === 'dark' ? 'dark' : 'light';
  if (theme === 'dark') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#121212' : '#ffffff');
  if (themeToggle) {
    themeToggle.innerHTML = icon(theme === 'dark' ? 'Sun' : 'Moon');
    themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Activer le mode clair' : 'Activer le mode sombre');
    themeToggle.title = theme === 'dark' ? 'Mode clair' : 'Mode sombre';
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* stockage inaccessible */
    }
  }
}

themeToggle.addEventListener('click', () => {
  applyTheme(theme === 'dark' ? 'light' : 'dark', true);
  showToast(theme === 'dark' ? 'Mode sombre activé' : 'Mode clair activé');
});

/* ------------------------------ Événements ------------------------------- */

homeSearchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const ranked = rankSearch(searchTokens(homeQuery));
  if (ranked.length) openTool(ranked[0].tool.id);
});

homeSearch.addEventListener('input', () => {
  homeQuery = homeSearch.value;
  renderHome();
});

homeSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (homeSearch.value) {
      event.preventDefault();
      clearHomeSearch();
    } else {
      homeSearch.blur();
    }
  }
  if (event.key === 'ArrowDown') {
    const first = homeToolGrid.querySelector('[data-open]');
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }
});

homeSearchClear.addEventListener('click', clearHomeSearch);
homeResultsReset.addEventListener('click', clearHomeSearch);

collectionBack.addEventListener('click', goHome);
convertersBack.addEventListener('click', () => navigate('#convertisseurs'));
studioBack.addEventListener('click', goHome);
navFavorites.addEventListener('click', () => navigate('#favoris'));
navHelp.addEventListener('click', () => openInfo('aide'));

collectionSearch.addEventListener('input', () => {
  collectionQuery = collectionSearch.value;
  renderCollection();
});

collectionSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (collectionSearch.value) {
      event.preventDefault();
      clearCollectionSearch();
    } else {
      collectionSearch.blur();
    }
  }
  if (event.key === 'ArrowDown') {
    const first = collectionGrid.querySelector('[data-open]');
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }
});

collectionSearchClear.addEventListener('click', clearCollectionSearch);

studioSearch.addEventListener('input', () => {
  iaState.query = studioSearch.value;
  renderStudio();
});

studioSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (studioSearch.value) {
      event.preventDefault();
      iaState.query = '';
      studioSearch.value = '';
      renderStudio();
    } else {
      studioSearch.blur();
    }
  }
});

studioSearchClear.addEventListener('click', () => {
  iaState.query = '';
  studioSearch.value = '';
  renderStudio();
  studioSearch.focus({ preventScroll: true });
});

studioFamilies.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-ia-family]');
  if (!btn) return;
  iaState.family = btn.dataset.iaFamily;
  renderStudio();
});

studioFavToggle.addEventListener('click', () => {
  iaState.favoritesOnly = !iaState.favoritesOnly;
  if (iaState.favoritesOnly) iaState.historyOnly = false;
  renderStudio();
});

studioHistoryToggle.addEventListener('click', () => {
  iaState.historyOnly = !iaState.historyOnly;
  if (iaState.historyOnly) iaState.favoritesOnly = false;
  renderStudio();
});

window.addEventListener('boussole:ai-history', () => {
  if (!viewStudio.hidden && iaState.historyOnly) renderStudioHistory();
});

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  if (target.closest('.skip-link')) {
    event.preventDefault();
    if (viewHome.hidden) goHome();
    homeSearch.focus();
    homeSearch.scrollIntoView({ block: 'center' });
    return;
  }

  const fav = target.closest('[data-favorite]');
  if (fav) {
    event.preventDefault();
    toggleFavorite(fav.dataset.favorite);
    return;
  }

  const resetStudio = target.closest('[data-studio-reset]');
  if (resetStudio) {
    resetStudioFilters();
    return;
  }

  const openBtn = target.closest('[data-open]');
  if (openBtn) {
    event.preventDefault();
    openTool(openBtn.dataset.open);
    return;
  }

  const suggest = target.closest('[data-suggest]');
  if (suggest) {
    event.preventDefault();
    applySuggest(suggest.dataset.suggest);
    return;
  }

  if (target.closest('[data-clear-home-search]')) {
    event.preventDefault();
    clearHomeSearch();
    return;
  }
  if (target.closest('[data-clear-collection-search]')) {
    event.preventDefault();
    clearCollectionSearch();
    return;
  }

  const link = target.closest('a[href]');
  if (link && !link.closest('.tool-modal__body')) {
    const href = link.getAttribute('href') || '';
    if (link.hasAttribute('data-home-link') || href === '#accueil') {
      event.preventDefault();
      goHome();
      return;
    }
    if (href.startsWith('#') && !link.target) {
      event.preventDefault();
      navigate(href);
      return;
    }
  }

  const studioLink = target.closest('[data-studio-link]');
  if (studioLink) {
    event.preventDefault();
    navigate('#ia');
  }
});

function openRandomTool() {
  const pool = TOOLS.filter((tool) => tool.id !== lastRandomId);
  const list = pool.length ? pool : TOOLS;
  const pick = list[Math.floor(Math.random() * list.length)];
  lastRandomId = pick.id;
  openTool(pick.id);
}

document.querySelectorAll('[data-random-tool]').forEach((btn) => {
  btn.addEventListener('click', openRandomTool);
});

document.addEventListener('keydown', (event) => {
  if (dialog.open || infoDialog.open) return;
  const target = event.target;
  const typing = target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
  const focusSearch = () => {
    if (!viewHome.hidden) homeSearch.focus({ preventScroll: true });
    else if (!viewCollection.hidden) collectionSearch.focus({ preventScroll: true });
    else if (!viewStudio.hidden) studioSearch.focus({ preventScroll: true });
  };
  if ((event.key === '/' && !typing) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
    event.preventDefault();
    focusSearch();
    const field = document.activeElement;
    if (field instanceof HTMLInputElement) field.select();
  }
  if (event.key === '?' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    openInfo('aide');
  }
});

/* Routage par ancre : #accueil, #dossier/<slug>, #favoris, #historique, #ia, #outil/<id>. */
let routeTimer = 0;
function scheduleRoute() {
  clearTimeout(routeTimer);
  routeTimer = setTimeout(() => renderRoute(), 0);
}
window.addEventListener('popstate', scheduleRoute);
window.addEventListener('hashchange', scheduleRoute);

/* --------------------------------- PWA ----------------------------------- */

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  const btn = $('pwa-install');
  if (btn) btn.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  const btn = $('pwa-install');
  if (btn) btn.hidden = true;
  showToast('Boussole est installée.');
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker non enregistré', error);
    });
  });
}

/* --------------------------------- Démarrage ----------------------------- */

function init() {
  loadStoredState();
  hydrateIcons(document);
  updateFavBadge();
  applyTheme(theme);
  document.title = BASE_TITLE;
  if (metaDescription) metaDescription.setAttribute('content', BASE_DESCRIPTION);
  if (studioTitle) studioTitle.textContent = `Les ${AI_COUNT} outils IA`;
  renderFolderGrid();
  renderStudioLegacy();
  studioIcon.innerHTML = icon('Sparkles');

  const route = parseRoute();
  if (route.name === 'tool') {
    showHome();
    renderRoute();
  } else {
    currentRouteKey = '';
    lastViewName = '';
    renderRoute({ force: true });
  }
}

init();
