import { moneyTools } from './money.js';
import { kitchenTools } from './kitchen.js';
import { textTools } from './text.js';
import { timeTools } from './time.js';
import { healthTools } from './health.js';
import { homeTools } from './home.js';
import { mathsTools } from './maths.js';
import { financeTools } from './finance.js';
import { organisationTools } from './organisation.js';
import { maisonTools } from './maison.js';
import { autoTools } from './auto.js';
import { languesTools } from './langues.js';
import { socialTools } from './social.js';
import { imagesTools } from './images.js';
import { securiteTools } from './securite.js';
import { securiteFichiersTools } from './securite-fichiers.js';
import { lockUniversalTools } from './lock-universal.js';
import { fichiersTools } from './fichiers.js';
import { techniqueTools } from './technique.js';
import { pratiqueTools } from './pratique.js';
import { etudesTools } from './etudes.js';
import { santeTools } from './sante.js';
import { jeuxTools } from './jeux.js';
import { shoppingTools } from './shopping.js';
import { voyagesTools } from './voyages.js';
import { outilsPratiques } from './outils.js';
import { sitesTools } from './sites.js';
import { webProjectTools } from './web-project.js';
import { internetPlusTools } from './internet-plus.js';
import { devPlusTools } from './dev-plus.js';
import { filesPlusTools } from './files-plus.js';
import { imagesPlusTools } from './images-plus.js';
import { audioPlusTools } from './audio-plus.js';
import { youtubeDownloadTools } from './youtube-download.js';
import { funLocalTools } from './fun-local.js';
import { shareTools } from './share.js';
import { converterTools } from './converters.js';
import { speechLiveTool } from './speech-live.js';
import { EXISTING_CONVERTER_SUBCATEGORY, CONVERTER_ALIASES } from '../lib/converters/registry.js';
import { AI_TOOLS } from './ia-index.js';
import {
  CATEGORIES,
  TOOL_GROUPS,
  getCategoryByLabel,
  getCategoryBySlug,
  resolveCategory,
  inferCategory,
} from './categories.js';

export {
  CATEGORIES,
  TOOL_GROUPS,
  getCategoryByLabel,
  getCategoryBySlug,
  resolveCategory,
  inferCategory,
};

const BASE_IDS = new Set([
  'pourcentage', 'remise', 'addition', 'tva', 'pret', 'epargne',
  'cuisine', 'minuteur', 'cafe', 'motdepasse', 'compteur', 'texte', 'lettres',
  'qrcode', 'image', 'dates', 'age', 'fuseaux', 'tirage', 'imc', 'respiration',
  'sommeil', 'energie', 'unites', 'electricite',
]);

/* Les outils gardent leur code et leur objet d'origine ; seule leur catégorie
   est remplacée par celle de la classification centrale (src/tools/categories.js).
   Un outil qui n'y figure pas reçoit automatiquement un dossier selon son
   titre, sa description et ses mots-clés. */
export const TOOLS = [
  ...moneyTools,
  ...kitchenTools,
  ...textTools,
  ...timeTools,
  ...healthTools,
  ...homeTools,
  ...mathsTools,
  ...financeTools,
  ...organisationTools,
  ...maisonTools,
  ...autoTools,
  ...languesTools,
  ...socialTools,
  ...imagesTools,
  ...securiteTools,
  ...securiteFichiersTools,
  ...lockUniversalTools,
  ...fichiersTools,
  ...techniqueTools,
  ...pratiqueTools,
  ...etudesTools,
  ...santeTools,
  ...jeuxTools,
  ...shoppingTools,
  ...voyagesTools,
  ...outilsPratiques,
  ...sitesTools,
  ...webProjectTools,
  ...internetPlusTools,
  ...devPlusTools,
  ...filesPlusTools,
  ...imagesPlusTools,
  ...audioPlusTools,
  ...youtubeDownloadTools,
  ...funLocalTools,
  ...shareTools,
  ...converterTools,
  speechLiveTool,
  ...AI_TOOLS,
].map((tool) => {
  const subcategory = tool.subcategory || EXISTING_CONVERTER_SUBCATEGORY[tool.id] || null;
  const aliases = CONVERTER_ALIASES[tool.id] || [];
  const keywords = aliases.length
    ? [...new Set([...(tool.keywords || []), ...aliases])]
    : tool.keywords;
  return {
    ...tool,
    ...(subcategory ? { subcategory } : {}),
    ...(keywords ? { keywords } : {}),
    category: resolveCategory(tool),
    isNew: !BASE_IDS.has(tool.id),
  };
});

const toolMap = new Map(TOOLS.map((tool) => [tool.id, tool]));

export const getToolById = (id) => toolMap.get(id) || null;

export const getCategoryById = (id) => CATEGORIES.find((category) => category.id === id) || null;

/** Outils réellement rangés dans un dossier (le compteur des dossiers s'appuie
    toujours sur cette liste). */
export const getToolsByCategory = (categoryId) => TOOLS.filter((tool) => tool.category === categoryId);

/** Nombre d'outils par dossier, recalculé à partir de TOOLS. */
export const CATEGORY_COUNTS = Object.fromEntries(
  CATEGORIES.map((category) => [category.id, getToolsByCategory(category.id).length]),
);
