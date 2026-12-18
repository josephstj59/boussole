import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { callAI } from '../lib/ai.js';
import { stripCodeFences, AI_NOTE } from './ia-shared.js';

const fixUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
};

const urlField = (id = 'url', label = 'Adresse de la page (URL)') => ({
  id, label, type: 'text', required: true, wide: true,
  placeholder: 'https://exemple.fr/article',
  hint: 'Collez l’adresse complète d’une page publique. Le relais Boussole la récupère au moment du clic, sans la conserver.',
});

const URL_NOTE =
  'Analyse réalisée à partir du contenu réel de la page, récupéré par le relais Boussole au moment du clic. Les pages vides, protégées par un mot de passe ou entièrement construites en JavaScript peuvent fournir peu de texte.';

async function runPage(mode, payload, { withChecks = false, withSources = true } = {}) {
  const res = await callAI('url', { mode, ...payload }, { timeoutMs: 100000 });
  const out = {
    text: res.text,
    note: URL_NOTE,
    sources: withSources ? res.sources : [],
    fetchedAt: res.fetchedAt,
    files: [{ label: 'Télécharger en .txt', filename: `analyse-${mode}.txt`, content: res.text, mime: 'text/plain;charset=utf-8' }],
  };
  if (withChecks) {
    out.checks = res.checks || [];
    out.score = res.score;
  }
  return out;
}

/* ============================== Résumer une page ========================= */

const resumerPage = aiTool({
  id: 'resumer-page-web',
  title: 'Résumer n’importe quelle page Web',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'Globe',
  accent: 'blue',
  description: 'Collez l’adresse d’une page : le relais Boussole la lit, l’IA la résume et affiche la source.',
  keywords: ['résumer page', 'résumer site', 'résumé web', 'article', 'url', 'lire page web'],
  fields: [urlField()],
  actionLabel: 'Résumer la page',
  progressText: 'Lecture de la page puis résumé par l’IA…',
  resultLabel: 'Résumé de la page',
  requires: ['text'],
  note: 'Le résumé s’appuie sur le texte réel de la page. Les sources et l’heure de récupération sont affichées.',
  async run(values) {
    return runPage('summarize', { url: fixUrl(values.url) });
  },
});

/* ============================ Analyser une URL =========================== */

const analyserUrl = aiTool({
  id: 'analyser-url',
  title: 'Analyser le contenu d’une URL',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'FileSearch',
  accent: 'red',
  description: 'Analyse le sujet, le public, le ton, la structure et les limites d’une page Web.',
  keywords: ['analyser url', 'analyser page', 'analyse web', 'contenu page', 'audit page'],
  fields: [urlField()],
  actionLabel: 'Analyser la page',
  progressText: 'Récupération et analyse de la page…',
  resultLabel: 'Analyse de la page',
  requires: ['text'],
  note: URL_NOTE,
  async run(values) {
    return runPage('analyze', { url: fixUrl(values.url) });
  },
});

/* ========================= Extraire les informations ===================== */

const extraireInfos = aiTool({
  id: 'extraire-infos-page',
  title: 'Extraire les informations d’une page',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'ClipboardList',
  accent: 'yellow',
  description: 'Récupère les faits, chiffres, dates, noms, contacts et liens utiles d’une page Web.',
  keywords: ['extraire informations', 'extraire données page', 'contacts', 'chiffres', 'url', 'veille'],
  fields: [urlField()],
  actionLabel: 'Extraire les informations',
  progressText: 'Extraction des informations de la page…',
  resultLabel: 'Informations extraites',
  requires: ['text'],
  note: URL_NOTE,
  async run(values) {
    return runPage('extract', { url: fixUrl(values.url) });
  },
});

/* ============================== FAQ depuis une URL ======================= */

const faqUrl = aiTool({
  id: 'faq-depuis-url',
  title: 'Générer une FAQ depuis une URL',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'MessageCircle',
  accent: 'blue',
  description: 'Transforme le contenu d’une page en foire aux questions claire et prête à publier.',
  keywords: ['faq', 'questions fréquentes', 'générer faq', 'url', 'page web', 'contenu'],
  fields: [urlField()],
  actionLabel: 'Générer la FAQ',
  progressText: 'Lecture de la page puis rédaction de la FAQ…',
  resultLabel: 'FAQ générée',
  requires: ['text'],
  note: `${URL_NOTE} Relisez les réponses avant publication.`,
  async run(values) {
    return runPage('faq', { url: fixUrl(values.url) });
  },
});

/* ============================ Expliquer un site ========================== */

const expliquerSite = aiTool({
  id: 'expliquer-site',
  title: 'Expliquer le fonctionnement d’un site',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'Compass',
  accent: 'blue',
  description: 'Comprendre à quoi sert un site, son parcours principal et ses fonctionnalités visibles.',
  keywords: ['expliquer site', 'comment fonctionne', 'comprendre site', 'url', 'navigation', 'web'],
  fields: [urlField()],
  actionLabel: 'Expliquer le site',
  progressText: 'Lecture du site puis explication par l’IA…',
  resultLabel: 'Explication du site',
  requires: ['text'],
  note: `${URL_NOTE} L’analyse porte sur la page fournie ; les autres pages du site ne sont pas explorées.`,
  async run(values) {
    return runPage('how', { url: fixUrl(values.url) });
  },
});

/* ============================== Analyse SEO ============================== */

const analyserSeo = aiTool({
  id: 'analyser-seo',
  title: 'Analyser le SEO d’une page',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'SearchCheck',
  accent: 'yellow',
  description: 'Contrôles automatiques (titre, description, balises, images, structure…) puis analyse détaillée par l’IA.',
  keywords: ['seo', 'référencement', 'audit seo', 'google', 'balises', 'meta', 'optimiser page'],
  fields: [urlField()],
  actionLabel: 'Analyser le SEO',
  progressText: 'Contrôles automatiques puis analyse par l’IA…',
  resultLabel: 'Audit SEO',
  requires: ['text'],
  note: 'Le score est calculé par des contrôles automatiques sur le code réel de la page (13 critères), puis commenté par l’IA. Il ne remplace pas un audit professionnel.',
  async run(values) {
    return runPage('seo', { url: fixUrl(values.url) }, { withChecks: true });
  },
});

const detecterProblemesSeo = aiTool({
  id: 'detecter-problemes-seo',
  title: 'Détecter les problèmes de référencement',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'TriangleAlert',
  accent: 'red',
  description: 'Liste les problèmes SEO d’une page par priorité, avec une correction concrète pour chacun.',
  keywords: ['problèmes seo', 'erreurs seo', 'référencement', 'corriger seo', 'audit', 'google'],
  fields: [urlField()],
  actionLabel: 'Détecter les problèmes',
  progressText: 'Contrôles automatiques puis analyse par l’IA…',
  resultLabel: 'Problèmes détectés',
  requires: ['text'],
  note: 'Contrôles automatiques et conseils IA à partir du code réel de la page. Vérifiez chaque correction avant de l’appliquer.',
  async run(values) {
    return runPage('seo-issues', { url: fixUrl(values.url) }, { withChecks: true });
  },
});

/* ============================ Descriptions de sites ====================== */

const descriptionsSites = aiTool({
  id: 'descriptions-sites',
  title: 'Générer des descriptions de sites',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'NotebookPen',
  accent: 'blue',
  description: 'Propose des descriptions courtes (moins de 160 caractères) et une description longue pour un site.',
  keywords: ['description site', 'meta description', 'référencement', 'seo', 'slogan', 'présentation site'],
  fields: [urlField()],
  actionLabel: 'Rédiger les descriptions',
  progressText: 'Lecture de la page puis rédaction…',
  resultLabel: 'Descriptions proposées',
  requires: ['text'],
  note: `${URL_NOTE} Vérifiez les longueurs avant de copier dans votre site.`,
  async run(values) {
    return runPage('description', { url: fixUrl(values.url) });
  },
});

/* =========================== Titres et mots-clés ========================= */

const titresMotsCles = aiTool({
  id: 'generer-titres-mots-cles',
  title: 'Générer des titres et des mots-clés',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'Tags',
  accent: 'yellow',
  description: 'Propose 5 titres optimisés pour les moteurs de recherche et 10 mots-clés pour une page.',
  keywords: ['titre seo', 'mots-clés', 'keywords', 'title', 'référencement', 'seo', 'url'],
  fields: [urlField()],
  actionLabel: 'Proposer titres et mots-clés',
  progressText: 'Lecture de la page puis rédaction…',
  resultLabel: 'Titres et mots-clés',
  requires: ['text'],
  note: URL_NOTE,
  async run(values) {
    return runPage('titles', { url: fixUrl(values.url) });
  },
});

/* ============================ Comparer deux sites ======================== */

const comparerSites = aiTool({
  id: 'comparer-sites',
  title: 'Comparer deux sites Web',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'ArrowLeftRight',
  accent: 'blue',
  description: 'Compare deux pages Web : points communs, différences, positionnement, clarté, forces et faiblesses.',
  keywords: ['comparer sites', 'comparer pages', 'concurrents', 'benchmark', 'url', 'deux sites'],
  fields: [urlField('url', 'Première page (URL)'), urlField('url2', 'Seconde page (URL)')],
  actionLabel: 'Comparer les deux pages',
  progressText: 'Lecture des deux pages puis comparaison…',
  resultLabel: 'Comparaison',
  requires: ['text'],
  note: `${URL_NOTE} Chaque page est analysée à partir de son contenu réel au moment du clic.`,
  async run(values) {
    return runPage('compare', { url: fixUrl(values.url), url2: fixUrl(values.url2) });
  },
});

/* =========================== Expliquer le code HTML ====================== */

const expliquerHtml = aiTool({
  id: 'expliquer-html',
  title: 'Expliquer le code HTML d’une page',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'FileCode',
  accent: 'red',
  description: 'Récupère le code source réel d’une page et l’explique en français simple.',
  keywords: ['expliquer html', 'code source', 'html', 'comprendre html', 'balises', 'url'],
  fields: [urlField()],
  actionLabel: 'Expliquer le HTML',
  progressText: 'Lecture du code source puis explication…',
  resultLabel: 'Explication du HTML',
  requires: ['text'],
  note: URL_NOTE,
  async run(values) {
    return runPage('explain-html', { url: fixUrl(values.url) });
  },
});

/* ========================== Générer du code HTML ========================= */

const htmlFields = [
  { id: 'description', label: 'Description de la page ou du composant', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Ex. : une carte de présentation pour un café avec horaires, adresse et bouton de réservation' },
  {
    id: 'kind', label: 'Type de résultat', type: 'select', default: 'page web',
    options: ['page web', 'section', 'carte', 'formulaire', 'menu de navigation', 'galerie', 'tableau de bord'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
  },
  {
    id: 'style', label: 'Style', type: 'select', default: 'moderne, lisible et responsive',
    options: ['moderne, lisible et responsive', 'minimaliste', 'coloré et ludique', 'élégant et sombre', 'professionnel et sobre', 'rétro'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
  },
];

async function generateHtml(mode, values) {
  const res = await callAI('url', { mode, description: values.description, kind: values.kind, style: values.style }, { timeoutMs: 110000 });
  const html = stripCodeFences(res.text);
  if (!/<[a-z!/][\s\S]*>/i.test(html)) throw new Error('L’IA n’a pas renvoyé de code HTML exploitable. Reformulez la description.');
  return {
    html,
    note: 'Code généré par IA dans un seul fichier (HTML, CSS et JavaScript intégrés). Prévisualisez-le, testez-le puis téléchargez-le ; vérifiez le contenu avant publication.',
    filename: mode === 'page' ? 'page-web' : 'code-html',
  };
}

const genererHtml = aiTool({
  id: 'generer-html',
  title: 'Générer du code HTML',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'CodeXml',
  accent: 'blue',
  description: 'Décrivez un composant ou une section : l’IA écrit un code HTML complet, avec aperçu et téléchargement.',
  keywords: ['générer html', 'code html', 'composant', 'css', 'javascript', 'intégration web', 'ia code'],
  fields: htmlFields,
  actionLabel: 'Générer le code HTML',
  progressText: 'Écriture du code HTML par l’IA…',
  resultLabel: 'Code HTML généré',
  requires: ['text'],
  note: 'Le code est fourni dans un seul fichier, sans ressource externe. Testez-le avant de le publier.',
  async run(values) {
    return generateHtml('html', values);
  },
});

const creerPageWeb = aiTool({
  id: 'creer-page-web',
  title: 'Créer une page Web',
  category: AI_CATEGORY,
  family: 'web',
  icon: 'Monitor',
  accent: 'yellow',
  description: 'Décrivez votre projet : l’IA crée une page Web complète, prête à prévisualiser et à télécharger.',
  keywords: ['créer page web', 'page web', 'site vitrine', 'landing page', 'html', 'générateur site', 'ia web'],
  fields: htmlFields,
  actionLabel: 'Créer la page Web',
  progressText: 'Création de la page Web par l’IA…',
  resultLabel: 'Page Web générée',
  requires: ['text'],
  note: 'Page autonome en HTML/CSS/JS générée par IA. Vérifiez les textes, les liens et les coordonnées avant publication.',
  async run(values) {
    return generateHtml('page', values);
  },
});

export const webTools = [
  resumerPage,
  analyserUrl,
  extraireInfos,
  faqUrl,
  expliquerSite,
  analyserSeo,
  detecterProblemesSeo,
  descriptionsSites,
  titresMotsCles,
  comparerSites,
  expliquerHtml,
  genererHtml,
  creerPageWeb,
];
