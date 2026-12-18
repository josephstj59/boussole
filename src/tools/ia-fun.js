import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { callAI } from '../lib/ai.js';
import { compressImage } from '../lib/doc-tools.js';
import { runSkill, AI_NOTE } from './ia-shared.js';
import { generateurMemes } from './ia-images.js';

const funSkillTool = ({ skill, ...config }) =>
  aiTool({
    ...config,
    category: AI_CATEGORY,
    family: 'insolite',
    requires: ['text'],
    note: config.note || AI_NOTE,
    async run(values, ctx) {
      ctx.setProgress('L’IA s’amuse…');
      const res = await runSkill(skill, values);
      return { text: res.text, note: config.note || AI_NOTE };
    },
  });

const parseOpts = (items) => items.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

const roastProfile = funSkillTool({
  id: 'roast-profile',
  title: 'Roast My Profile',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Flame',
  accent: 'red',
  description: 'Décrivez votre profil (bio, goûts, habitudes) : l’IA vous taquine gentiment, sans méchanceté.',
  keywords: ['roast', 'taquiner', 'humour', 'profil', 'bio', 'vanne', 'rire'],
  fields: [
    { id: 'text', label: 'Profil ou description', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Ex. : je bois trois cafés avant 9 h, je dis toujours « je vais me coucher tôt », j’ai 47 onglets ouverts…' },
    { id: 'tone', label: 'Ton', type: 'select', default: 'taquin et bienveillant', options: parseOpts(['taquin et bienveillant', 'léger', 'sarcastique mais gentil', 'professionnel']), wide: true },
  ],
  actionLabel: 'Me taquiner gentiment',
  progressText: 'Préparation des taquineries…',
  resultLabel: 'Roast de votre profil',
  skill: 'roast',
  note: 'Taquineries générées par IA, sans visée sur l’apparence physique ni sur un attribut protégé. À prendre au second degré !',
});

const fakeGoogleSearch = funSkillTool({
  id: 'fake-google-search',
  title: 'Fake Google Search',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Globe2',
  accent: 'blue',
  description: 'Invente une page de résultats de recherche parodique pour n’importe quelle requête.',
  keywords: ['faux google', 'fake search', 'parodie', 'résultats drôles', 'humour', 'recherche'],
  fields: [
    { id: 'query', label: 'Requête', type: 'text', required: true, wide: true, placeholder: 'Ex. : comment plier un drap housse sans pleurer' },
  ],
  actionLabel: 'Inventer les résultats',
  progressText: 'Invention de résultats parodiques…',
  resultLabel: 'Résultats fictifs',
  skill: 'fake-google',
  note: 'Résultats parodiques et clairement fictifs, écrits par IA.',
});

const brainrotGenerator = funSkillTool({
  id: 'brainrot-generator',
  title: 'Brainrot Generator',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Brain',
  accent: 'yellow',
  description: 'Génère un contenu absurde et punchy, dans l’esprit des blagues internet.',
  keywords: ['brainrot', 'absurde', 'humour internet', 'mème', 'drôle', 'contenu court'],
  fields: [
    { id: 'theme', label: 'Thème', type: 'text', required: true, wide: true, placeholder: 'Ex. : réveil du lundi, télétravail, chats, cuisson des pâtes' },
    { id: 'format', label: 'Format', type: 'select', default: 'post réseaux sociaux', options: parseOpts(['post réseaux sociaux', 'caption courte', 'dialogue', 'liste absurde']), wide: true },
  ],
  actionLabel: 'Générer du brainrot',
  progressText: 'Génération d’absurde…',
  resultLabel: 'Contenu absurde',
  skill: 'brainrot',
  note: 'Contenu 100 % absurde et humoristique, sans désinformation présentée comme vraie.',
});

const randomLifeGenerator = funSkillTool({
  id: 'random-life-generator',
  title: 'Random Life Generator',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Dices',
  accent: 'blue',
  description: 'Invente une vie complètement fictive : nom, métier improbable, passion secrète et devise.',
  keywords: ['vie aléatoire', 'random life', 'fiction', 'imaginaire', 'personnage', 'histoire drôle'],
  fields: [
    { id: 'theme', label: 'Thème (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : pirate en 2026, artiste à Lyon, exploratrice spatiale, professeur de fromage' },
  ],
  actionLabel: 'Inventer une vie',
  progressText: 'Invention d’une vie fictive…',
  resultLabel: 'Vie fictive',
  skill: 'random-life',
  note: 'Vie 100 % fictive et humoristique, inventée par IA.',
});

const photoDitDeMoi = aiTool({
  id: 'photo-dit-de-moi',
  title: 'What Does My Photo Say About Me',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Camera',
  accent: 'yellow',
  description: 'L’IA lit votre photo avec humour et bienveillance : ambiance, style, énergie du moment.',
  keywords: ['photo', 'que dit ma photo', 'humour', 'selfie', 'style', 'lecture humoristique'],
  fields: [
    { id: 'image', label: 'Votre photo', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum. Évitez les photos contenant des informations sensibles (documents, visages d’enfants, adresse).' },
  ],
  actionLabel: 'Lire ma photo',
  progressText: 'Observation de la photo…',
  resultLabel: 'Lecture humoristique',
  requires: ['vision'],
  note: 'Lecture humoristique générée par IA : ce n’est pas une analyse psychologique et elle ne devine aucun attribut sensible.',
  async run(values, ctx) {
    ctx.setProgress('Analyse de la photo…');
    const { dataUrl } = await compressImage(values.image, { maxDim: 1400, quality: 0.88 });
    const res = await callAI('vision', { mode: 'photo', image: dataUrl }, { timeoutMs: 90000 });
    return { text: res.text, note: 'Lecture humoristique générée par IA, à prendre au second degré.' };
  },
});

const conspiracyGenerator = funSkillTool({
  id: 'conspiracy-generator',
  title: 'Conspiracy Generator',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Ghost',
  accent: 'blue',
  description: 'Invente une théorie du complot totalement absurde, clairement étiquetée comme parodie.',
  keywords: ['théorie du complot', 'parodie', 'absurde', 'fiction', 'humour', 'conspiration'],
  fields: [
    { id: 'topic', label: 'Sujet', type: 'text', required: true, wide: true, placeholder: 'Ex. : les pigeons, les chaussettes dépareillées, les madeleines, les feux tricolores' },
  ],
  actionLabel: 'Inventer une théorie absurde',
  progressText: 'Invention d’une parodie…',
  resultLabel: 'Théorie parodique',
  skill: 'conspiracy',
  note: 'PARODIE — FICTION. Aucune de ces affirmations n’est vraie : c’est un texte humoristique généré par IA.',
});

const fakeNewsGenerator = funSkillTool({
  id: 'fake-news-generator',
  title: 'Fake News Generator',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Newspaper',
  accent: 'red',
  description: 'Écrit un article de presse parodique et clairement fictif sur le sujet de votre choix.',
  keywords: ['fake news', 'parodie', 'article drôle', 'journal', 'fiction', 'humour'],
  fields: [
    { id: 'topic', label: 'Sujet', type: 'text', required: true, wide: true, placeholder: 'Ex. : les croissants deviennent carrés, les lundis sont supprimés, un chat élu maire' },
  ],
  actionLabel: 'Écrire l’article parodique',
  progressText: 'Rédaction de la parodie…',
  resultLabel: 'Article parodique',
  skill: 'fake-news',
  note: 'PARODIE — FICTION. Article 100 % parodique : aucun fait rapporté n’est réel.',
});

const usernameGenerator = funSkillTool({
  id: 'username-generator',
  title: 'Username Generator',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'AtSign',
  accent: 'yellow',
  description: 'Crée des pseudos originaux et faciles à retenir à partir de vos mots-clés.',
  keywords: ['pseudo', 'username', 'nom d’utilisateur', 'gamer tag', 'réseaux sociaux', 'identifiant'],
  fields: [
    { id: 'keywords', label: 'Mots-clés ou prénom', type: 'text', required: true, wide: true, placeholder: 'Ex. : Léo, café, voyage, guitare' },
    { id: 'style', label: 'Style', type: 'select', default: 'varié', options: parseOpts(['varié', 'drôle', 'poétique', 'geek', 'élégant', 'court']) },
    { id: 'count', label: 'Nombre de pseudos', type: 'select', default: '10', options: ['5', '8', '10'].map((value) => ({ value, label: value })) },
  ],
  actionLabel: 'Créer des pseudos',
  progressText: 'Création des pseudos…',
  resultLabel: 'Pseudos proposés',
  skill: 'username',
  note: 'Pseudos générés par IA : vérifiez qu’ils sont disponibles sur la plateforme souhaitée.',
});

const fortuneTeller = funSkillTool({
  id: 'fortune-teller',
  title: 'AI Fortune Teller',
  category: AI_CATEGORY,
  family: 'insolite',
  icon: 'Gem',
  accent: 'blue',
  description: 'Une prédiction humoristique et bienveillante pour votre journée, avec un conseil cosmique.',
  keywords: ['voyance', 'fortune', 'horoscope', 'prédiction', 'humour', 'divination', 'mystique'],
  fields: [
    { id: 'question', label: 'Question ou thème', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : vais-je réussir à ne pas snooze mon réveil demain ?' },
    { id: 'theme', label: 'Style', type: 'select', default: 'mystérieux', options: parseOpts(['mystérieux', 'bienveillant', 'absurde', 'horoscope', 'médiéval']), wide: true },
  ],
  actionLabel: 'Lire mon avenir',
  progressText: 'Consultation des astres…',
  resultLabel: 'Prédiction',
  skill: 'fortune',
  note: 'Prédiction 100 % humoristique générée par IA : rien de tout cela n’est réel.',
});

export const funTools = [
  roastProfile,
  fakeGoogleSearch,
  brainrotGenerator,
  randomLifeGenerator,
  photoDitDeMoi,
  conspiracyGenerator,
  fakeNewsGenerator,
  usernameGenerator,
  generateurMemes,
  fortuneTeller,
];
