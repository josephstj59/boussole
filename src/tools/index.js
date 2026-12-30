import { moneyTools } from './money.js';
import { kitchenTools } from './kitchen.js';
import { textTools } from './text.js';
import { timeTools } from './time.js';
import { healthTools } from './health.js';
import { homeTools } from './home.js';
import { mathsTools } from './maths.js';
import { financeTools } from './finance.js';
import { organisationTools } from './organisation.js';
import { organisationTools2 } from './organisation-2.js';
import { organisationTools3 } from './organisation-3.js';
import { organisationTools4 } from './organisation-4.js';
import { organisationTools5 } from './organisation-5.js';
import { maisonTools } from './maison.js';
import { autoTools } from './auto.js';
import { languesTools } from './langues.js';
import { socialTools } from './social.js';
import { imagesTools } from './images.js';
import { securiteTools } from './securite.js';
import { securiteTools2 } from './securite-2.js';
import { securiteTools3 } from './securite-3.js';
import { securiteTools4 } from './securite-4.js';
import { securiteFichiersTools } from './securite-fichiers.js';
import { lockUniversalTools } from './lock-universal.js';
import { fichiersTools } from './fichiers.js';
import { techniqueTools } from './technique.js';
import { techniqueTools2 } from './technique-2.js';
import { techniqueTools3 } from './technique-3.js';
import { pratiqueTools } from './pratique.js';
import { etudesTools } from './etudes.js';
import { santeTools } from './sante.js';
import { jeuxTools } from './jeux.js';
import { jeuxTools2 } from './jeux-2.js';
import { jeuxTools3 } from './jeux-3.js';
import { jeuxTools4 } from './jeux-4.js';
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
import { siteLabTools } from './site-lab.js';
import { siteLabTools2 } from './site-lab-2.js';
import { siteLabTools3 } from './site-lab-3.js';
import { siteLabTools4 } from './site-lab-4.js';
import { imageLabTools } from './image-lab.js';
import { imageLabTools2 } from './image-lab-2.js';
import { imageLabTools3 } from './image-lab-3.js';
import { imageLabTools4 } from './image-lab-4.js';
import { mediaLabTools } from './media-lab.js';
import { mediaLabTools2 } from './media-lab-2.js';
import { mediaLabTools3 } from './media-lab-3.js';
import { mediaLabTools4 } from './media-lab-4.js';
import { srtLabTools } from './srt-lab.js';
import { dailyLabTools } from './daily-lab.js';
import { dailyLabTools2 } from './daily-lab-2.js';
import { dailyLabTools3 } from './daily-lab-3.js';
import { dailyLabTools4 } from './daily-lab-4.js';
import { devLabTools } from './dev-lab.js';
import { devLabTools2 } from './dev-lab-2.js';
import { devLabTools3 } from './dev-lab-3.js';
import { devLabTools4 } from './dev-lab-4.js';
import { funLabTools } from './fun-lab.js';
import { funLabTools2 } from './fun-lab-2.js';
import { funLabTools3 } from './fun-lab-3.js';
import { funLabTools4 } from './fun-lab-4.js';
import { funLabTools5 } from './fun-lab-5.js';
import { funLabTools6 } from './fun-lab-6.js';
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
  ...organisationTools2,
  ...organisationTools3,
  ...organisationTools4,
  ...organisationTools5,
  ...maisonTools,
  ...autoTools,
  ...languesTools,
  ...socialTools,
  ...imagesTools,
  ...securiteTools,
  ...securiteTools2,
  ...securiteTools3,
  ...securiteTools4,
  ...securiteFichiersTools,
  ...lockUniversalTools,
  ...fichiersTools,
  ...techniqueTools,
  ...techniqueTools2,
  ...techniqueTools3,
  ...pratiqueTools,
  ...etudesTools,
  ...santeTools,
  ...jeuxTools,
  ...jeuxTools2,
  ...jeuxTools3,
  ...jeuxTools4,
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
  ...siteLabTools,
  ...siteLabTools2,
  ...siteLabTools3,
  ...siteLabTools4,
  ...imageLabTools,
  ...imageLabTools2,
  ...imageLabTools3,
  ...imageLabTools4,
  ...mediaLabTools,
  ...mediaLabTools2,
  ...mediaLabTools3,
  ...mediaLabTools4,
  ...srtLabTools,
  ...dailyLabTools,
  ...dailyLabTools2,
  ...dailyLabTools3,
  ...dailyLabTools4,
  ...devLabTools,
  ...devLabTools2,
  ...devLabTools3,
  ...devLabTools4,
  ...funLabTools,
  ...funLabTools2,
  ...funLabTools3,
  ...funLabTools4,
  ...funLabTools5,
  ...funLabTools6,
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
