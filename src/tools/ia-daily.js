import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { callAI } from '../lib/ai.js';
import { compressImage } from '../lib/doc-tools.js';
import { runSkill, AI_NOTE } from './ia-shared.js';

const selectOpts = (items) => items.map((item) => (typeof item === 'string' ? { value: item, label: item[0].toUpperCase() + item.slice(1) } : item));

const skillTool = ({ skill, mapValues, ...config }) =>
  aiTool({
    ...config,
    category: AI_CATEGORY,
    family: 'quotidien',
    requires: ['text'],
    note: config.note || AI_NOTE,
    async run(values, ctx) {
      ctx.setProgress('Rédaction par l’IA…');
      const res = await runSkill(skill, mapValues ? mapValues(values) : values);
      return { text: res.text, note: config.note || AI_NOTE };
    },
  });

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const currentMonth = MONTHS[new Date().getMonth()];

/* ================================ Cuisine ================================ */

const assistantCuisine = skillTool({
  id: 'assistant-cuisine',
  title: 'Assistant de cuisine',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'ChefHat',
  accent: 'yellow',
  description: 'Indiquez les ingrédients que vous avez : l’IA propose des recettes réalisables.',
  keywords: ['recette', 'cuisine', 'ingrédients', 'que cuisiner', 'repas', 'idées repas'],
  fields: [
    { id: 'ingredients', label: 'Ingrédients disponibles', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : pâtes, courgettes, feta, citron, ail, huile d’olive' },
    { id: 'diet', label: 'Régime ou allergies (facultatif)', type: 'text', placeholder: 'Ex. : végétarien, sans gluten, sans lactose' },
    { id: 'time', label: 'Temps disponible', type: 'select', default: 'peu importe', options: ['peu importe', '15 min', '30 min', '45 min', '1 h'].map((v) => ({ value: v, label: v })) },
    { id: 'servings', label: 'Nombre de personnes', type: 'text', placeholder: 'Ex. : 2' },
    { id: 'notes', label: 'Précisions (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : plat facile, pour emporter au travail, four disponible' },
  ],
  actionLabel: 'Proposer des recettes',
  progressText: 'Recherche de recettes par l’IA…',
  resultLabel: 'Recettes proposées',
  skill: 'recipe',
  note: 'Recettes générées par IA : vérifiez la cuisson et les allergènes avant de consommer.',
});

const menusSemaine = skillTool({
  id: 'ia-menus-semaine',
  title: 'Générateur de menus de la semaine',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'CalendarDays',
  accent: 'yellow',
  description: 'Compose un menu équilibré pour la semaine selon vos goûts, votre budget et vos contraintes.',
  keywords: ['menu semaine', 'menus', 'planning repas', 'manger équilibré', 'courses', 'repas semaine'],
  fields: [
    { id: 'preferences', label: 'Préférences et habitudes', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : 2 adultes, 1 enfant, repas simples le soir, aime les légumes et les plats en sauce, pas de poisson le lundi' },
    { id: 'restrictions', label: 'Restrictions ou allergies (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : sans porc, végétarien le midi, sans arachides' },
    { id: 'budget', label: 'Budget', type: 'select', default: 'modéré', options: ['économique', 'modéré', 'confortable'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { id: 'people', label: 'Nombre de personnes', type: 'text', placeholder: 'Ex. : 3' },
  ],
  actionLabel: 'Créer le menu de la semaine',
  progressText: 'Composition du menu par l’IA…',
  resultLabel: 'Menu de la semaine',
  skill: 'weekly-menu',
  note: 'Menu généré par IA : vérifiez les allergies et la cuisson avant de cuisiner.',
});

const assistantCourses = skillTool({
  id: 'assistant-courses',
  title: 'Assistant de courses',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'ShoppingCart',
  accent: 'blue',
  description: 'Prépare une liste de courses organisée selon vos repas, votre budget et le nombre de personnes.',
  keywords: ['liste de courses', 'courses', 'provisions', 'budget courses', 'repas', 'supermarché'],
  fields: [
    { id: 'context', label: 'Repas, habitudes ou produits souhaités', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : repas de la semaine pour 2 personnes, petit-déjeuner et déjeuner à emporter, budget 60 €' },
    { id: 'people', label: 'Nombre de personnes', type: 'text', placeholder: 'Ex. : 2' },
    { id: 'budget', label: 'Budget', type: 'select', default: 'modéré', options: ['économique', 'modéré', 'confortable'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
  ],
  actionLabel: 'Préparer la liste de courses',
  progressText: 'Préparation de la liste par l’IA…',
  resultLabel: 'Liste de courses',
  skill: 'shopping-list',
  note: 'Liste générée par IA : vérifiez votre placard et comparez les prix avant d’acheter.',
});

/* ================================ Voyage ================================= */

const assistantVoyage = skillTool({
  id: 'assistant-voyage',
  title: 'Assistant de voyage',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Plane',
  accent: 'blue',
  description: 'Prépare un voyage : budget, quartiers, transports, bonnes périodes et conseils pratiques.',
  keywords: ['voyage', 'préparer voyage', 'vacances', 'séjour', 'budget voyage', 'conseils voyage'],
  fields: [
    { id: 'destination', label: 'Destination', type: 'text', required: true, wide: true, placeholder: 'Ex. : Lisbonne, Portugal' },
    { id: 'dates', label: 'Dates ou durée (facultatif)', type: 'text', placeholder: 'Ex. : 5 jours en avril' },
    { id: 'budget', label: 'Budget', type: 'select', default: 'moyen', options: [{ value: 'petit budget', label: 'Petit budget' }, { value: 'moyen', label: 'Moyen' }, { value: 'confortable', label: 'Confortable' }, { value: 'illimité', label: 'Sans contrainte' }] },
    { id: 'travelers', label: 'Voyageurs', type: 'text', placeholder: 'Ex. : 2 adultes, 1 enfant de 8 ans' },
    { id: 'interests', label: 'Centres d’intérêt', type: 'text', wide: true, placeholder: 'Ex. : gastronomie, musées, randonnée, vie locale' },
    { id: 'notes', label: 'Précisions (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : sans voiture, accessible en poussette, premier voyage' },
  ],
  actionLabel: 'Préparer le voyage',
  progressText: 'Préparation des conseils par l’IA…',
  resultLabel: 'Conseils de voyage',
  skill: 'travel-assistant',
  note: 'Conseils générés par IA : vérifiez les horaires, tarifs, formalités (passeport, visa) et conditions de sécurité auprès de sources officielles avant de partir.',
});

const generateurItineraires = skillTool({
  id: 'ia-generateur-itineraires',
  title: 'Générateur d’itinéraires',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Route',
  accent: 'yellow',
  description: 'Construit un itinéraire jour par jour pour votre séjour, avec des étapes réalistes.',
  keywords: ['itinéraire', 'programme voyage', 'road trip', 'que visiter', 'jour par jour', 'city trip'],
  fields: [
    { id: 'destination', label: 'Destination', type: 'text', required: true, wide: true, placeholder: 'Ex. : Rome, Italie' },
    { id: 'days', label: 'Nombre de jours', type: 'number', default: 3, min: 1, max: 14, integer: true },
    { id: 'style', label: 'Style de voyage', type: 'select', default: 'équilibré', options: ['équilibré', 'culturel', 'gastronomique', 'nature et randonnée', 'farniente', 'famille', 'économique'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { id: 'budget', label: 'Budget', type: 'select', default: 'moyen', options: [{ value: 'petit budget', label: 'Petit budget' }, { value: 'moyen', label: 'Moyen' }, { value: 'confortable', label: 'Confortable' }] },
    { id: 'musts', label: 'Incontournables ou envies (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : Colisée, quartier du Trastevere, une journée hors de la ville' },
  ],
  actionLabel: 'Créer l’itinéraire',
  progressText: 'Construction de l’itinéraire par l’IA…',
  resultLabel: 'Itinéraire proposé',
  skill: 'itinerary',
  note: 'Itinéraire généré par IA : vérifiez les horaires d’ouverture, les réservations et les temps de trajet réels avant de partir.',
});

/* ================================ Budget ================================= */

const assistantBudget = skillTool({
  id: 'assistant-budget',
  title: 'Assistant de budget',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Wallet',
  accent: 'yellow',
  description: 'Analyse vos revenus et dépenses, propose un plan d’épargne et des pistes d’économies.',
  keywords: ['budget', 'gérer argent', 'économiser', 'dépenses', 'épargne', 'plan budget'],
  fields: [
    { id: 'income', label: 'Revenus mensuels (facultatif)', type: 'text', placeholder: 'Ex. : 2 100 € net par mois' },
    { id: 'expenses', label: 'Revenus et dépenses', type: 'textarea', required: true, wide: true, rows: 5, placeholder: 'Ex. :\nLoyer : 750 €\nCourses : 320 €\nTransport : 60 €\nAbonnements : 45 €\nLoisirs : 120 €\nÉpargne actuelle : 0 €' },
    { id: 'goal', label: 'Objectif (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : mettre 3 000 € de côté en 12 mois pour un voyage' },
  ],
  actionLabel: 'Analyser le budget',
  progressText: 'Analyse du budget par l’IA…',
  resultLabel: 'Plan de budget',
  skill: 'budget',
  note: 'Conseils budgétaires générés par IA : ils n’ont pas valeur de conseil financier personnalisé. Vérifiez vos chiffres.',
});

/* ============================== Organisation ============================= */

const planificateurJournee = skillTool({
  id: 'planificateur-journee',
  title: 'Planificateur de journée',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'CalendarClock',
  accent: 'blue',
  description: 'Organise votre journée à partir de vos tâches, de votre énergie et de vos contraintes.',
  keywords: ['planifier journée', 'emploi du temps', 'to do', 'organisation', 'routine', 'productivité'],
  fields: [
    { id: 'tasks', label: 'Tâches et contraintes', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Ex. :\n- Finir le rapport (2 h)\n- Appeler le dentiste\n- Faire les courses\n- Réunion à 14 h (1 h)\n- Sport si possible' },
    { id: 'hours', label: 'Amplitude disponible', type: 'text', placeholder: 'Ex. : 8 h 30 – 18 h' },
    { id: 'energy', label: 'Énergie', type: 'select', default: 'haute le matin', options: ['haute le matin', 'haute l’après-midi', 'variable'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { id: 'constraints', label: 'Contraintes particulières (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : pause déjeuner à 12 h, trajet enfants, pas d’écran le soir' },
  ],
  actionLabel: 'Planifier la journée',
  progressText: 'Création du planning par l’IA…',
  resultLabel: 'Journée planifiée',
  skill: 'day-plan',
  note: 'Planning proposé par IA : adaptez-le si une tâche prend plus de temps que prévu.',
});

const assistantRevision = skillTool({
  id: 'assistant-revision',
  title: 'Assistant de révision',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'GraduationCap',
  accent: 'yellow',
  description: 'Transforme vos cours ou notes en fiche de révision, quiz et planning d’apprentissage.',
  keywords: ['révision', 'réviser', 'fiche de révision', 'quiz', 'examen', 'contrôle', 'étudier'],
  fields: [
    { id: 'subject', label: 'Matière ou sujet', type: 'text', required: true, wide: true, placeholder: 'Ex. : la Révolution française, chapitre 3' },
    { id: 'notes', label: 'Cours ou notes', type: 'textarea', required: true, wide: true, rows: 6, placeholder: 'Collez ici votre cours, vos notes ou le chapitre à réviser.' },
    { id: 'duration', label: 'Temps disponible (facultatif)', type: 'text', placeholder: 'Ex. : 2 heures avant le contrôle' },
    { id: 'level', label: 'Niveau', type: 'select', default: 'lycée', options: ['collège', 'lycée', 'études supérieures', 'concours', 'adulte'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
  ],
  actionLabel: 'Créer la fiche de révision',
  progressText: 'Création de la fiche de révision…',
  resultLabel: 'Fiche de révision',
  skill: 'revision',
  note: 'Fiche générée à partir de vos notes : vérifiez qu’aucune information importante n’a été déformée.',
});

const programmesSportifs = skillTool({
  id: 'programmes-sportifs',
  title: 'Générateur de programmes sportifs',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Dumbbell',
  accent: 'red',
  description: 'Crée un programme d’entraînement adapté à votre objectif, votre niveau et votre matériel.',
  keywords: ['programme sportif', 'entraînement', 'sport', 'musculation', 'course', 'forme', 'séances'],
  fields: [
    { id: 'goal', label: 'Objectif sportif', type: 'text', required: true, wide: true, placeholder: 'Ex. : reprendre la course à pied, me remettre en forme, renforcer les jambes' },
    { id: 'level', label: 'Niveau', type: 'select', default: 'débutant', options: ['débutant', 'reprise', 'intermédiaire', 'avancé'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { id: 'days', label: 'Séances par semaine', type: 'number', default: 3, min: 1, max: 7, integer: true },
    { id: 'equipment', label: 'Matériel disponible (facultatif)', type: 'text', placeholder: 'Ex. : aucun, tapis de yoga, haltères 5 kg, salle de sport' },
    { id: 'constraints', label: 'Contraintes ou santé (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : genou fragile, 30 minutes par séance, pas de course' },
  ],
  actionLabel: 'Créer le programme sportif',
  progressText: 'Création du programme par l’IA…',
  resultLabel: 'Programme sportif',
  skill: 'sport-program',
  note: 'Programme généré par IA à titre indicatif : ce n’est pas un avis médical. En cas de douleur, de maladie ou de reprise après blessure, demandez conseil à un professionnel de santé.',
});

/* ============================== Maison et jardin ========================= */

const assistantJardinage = skillTool({
  id: 'assistant-jardinage',
  title: 'Assistant de jardinage',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Sprout',
  accent: 'blue',
  description: 'Posez vos questions de jardinage : semis, arrosage, taille, plantes adaptées à votre région.',
  keywords: ['jardinage', 'jardin', 'potager', 'plantes', 'arrosage', 'semis', 'taille'],
  fields: [
    { id: 'region', label: 'Région ou climat (facultatif)', type: 'text', placeholder: 'Ex. : Bretagne, balcon exposé sud, climat montagnard' },
    { id: 'month', label: 'Mois', type: 'select', default: currentMonth, options: MONTHS.map((m) => ({ value: m, label: m[0].toUpperCase() + m.slice(1) })) },
    { id: 'plants', label: 'Plantes concernées (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : tomates cerises, basilic, rosier, gazon' },
    { id: 'question', label: 'Question de jardinage', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : quand semer mes tomates et comment éviter le mildiou ?' },
  ],
  actionLabel: 'Demander conseil',
  progressText: 'Préparation des conseils de jardinage…',
  resultLabel: 'Conseils de jardinage',
  skill: 'gardening',
  note: 'Conseils générés par IA : adaptez-les à votre sol, votre climat réel et aux recommandations locales.',
});

const reconnaitrePlantes = aiTool({
  id: 'reconnaitre-plantes',
  title: 'Reconnaître une plante',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Leaf',
  accent: 'blue',
  description: 'Envoyez la photo d’une plante : l’IA propose une identification et des conseils d’entretien.',
  keywords: ['reconnaître plante', 'identifier plante', 'photo plante', 'plante verte', 'fleur', 'entretien plante'],
  fields: [
    { id: 'image', label: 'Photo de la plante', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum. Photographiez la plante entière, puis une feuille de près.' },
  ],
  actionLabel: 'Identifier la plante',
  progressText: 'Analyse de la photo par l’IA…',
  resultLabel: 'Identification',
  requires: ['vision'],
  note: 'Identification assistée par IA, jamais certaine. Ne consommez jamais une plante sur cette seule base : vérifiez auprès d’un spécialiste ou d’un guide botanique, surtout avec des enfants ou des animaux.',
  async run(values, ctx) {
    ctx.setProgress('Lecture de l’image…');
    const { dataUrl } = await compressImage(values.image, { maxDim: 1400, quality: 0.88 });
    const res = await callAI('vision', { mode: 'plant', image: dataUrl }, { timeoutMs: 90000 });
    return { text: res.text, note: 'Identification assistée par IA, à vérifier avant toute consommation ou soin particulier. Ne consommez jamais une plante sur cette seule base.' };
  },
});

const assistantAnimaux = skillTool({
  id: 'assistant-animaux',
  title: 'Assistant pour animaux',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'PawPrint',
  accent: 'yellow',
  description: 'Posez vos questions pratiques sur un animal de compagnie : alimentation, comportement, soins.',
  keywords: ['animal', 'chien', 'chat', 'lapin', 'conseils animaux', 'animal de compagnie', 'comportement'],
  fields: [
    { id: 'animal', label: 'Animal', type: 'text', required: true, placeholder: 'Ex. : chat, chien, lapin nain, oiseau' },
    { id: 'age', label: 'Âge (facultatif)', type: 'text', placeholder: 'Ex. : 2 ans' },
    { id: 'question', label: 'Votre question', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : mon chat ne boit pas assez, que faire ? comment habituer un chiot à rester seul ?' },
  ],
  actionLabel: 'Demander conseil',
  progressText: 'Préparation de la réponse par l’IA…',
  resultLabel: 'Conseils',
  skill: 'pet-assistant',
  note: 'Conseils généraux générés par IA : ils ne remplacent pas l’avis d’un vétérinaire. En cas d’urgence (difficulté à respirer, convulsions, ingestion toxique, saignement), contactez immédiatement un vétérinaire.',
});

const genererListesTaches = skillTool({
  id: 'generer-listes-taches',
  title: 'Générateur de listes de tâches',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'ListChecks',
  accent: 'blue',
  description: 'Décompose un projet ou un objectif en une liste de tâches claires et ordonnées.',
  keywords: ['liste de tâches', 'to-do', 'checklist', 'projet', 'organisation', 'sous-tâches', 'plan'],
  fields: [
    { id: 'project', label: 'Projet ou objectif', type: 'text', required: true, wide: true, placeholder: 'Ex. : déménager dans 3 semaines, organiser un anniversaire surprise, changer de banque' },
    { id: 'deadline', label: 'Échéance (facultatif)', type: 'text', placeholder: 'Ex. : 15 mars, avant vendredi' },
    { id: 'context', label: 'Contexte ou contraintes (facultatif)', type: 'textarea', wide: true, rows: 3, placeholder: 'Ex. : seul, budget 500 €, disponible le soir et le week-end' },
  ],
  actionLabel: 'Créer la liste de tâches',
  progressText: 'Décomposition du projet par l’IA…',
  resultLabel: 'Liste de tâches',
  skill: 'task-list',
  note: AI_NOTE,
});

const assistantBricolage = skillTool({
  id: 'assistant-bricolage',
  title: 'Assistant de bricolage',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Paintbrush',
  accent: 'red',
  description: 'Conseils pas à pas pour vos petits travaux : outils, matériaux, étapes et sécurité.',
  keywords: ['bricolage', 'travaux', 'réparer', 'percer', 'peindre', 'meuble', 'plomberie', 'électricité'],
  fields: [
    { id: 'project', label: 'Projet de bricolage', type: 'text', required: true, wide: true, placeholder: 'Ex. : installer une étagère murale, repeindre une chambre, poser un lavabo' },
    { id: 'materials', label: 'Matériaux ou outils disponibles (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : perceuse, chevilles, niveau, peinture blanche, rouleau' },
    { id: 'level', label: 'Niveau', type: 'select', default: 'débutant', options: ['débutant', 'confirmé', 'expert'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { id: 'question', label: 'Question ou précision (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : mur en plâtre, quel type de cheville ? comment couper droit ?' },
  ],
  actionLabel: 'Demander conseil',
  progressText: 'Préparation des conseils de bricolage…',
  resultLabel: 'Conseils de bricolage',
  skill: 'diy',
  note: 'Conseils généraux générés par IA. Pour l’électricité, le gaz, le chauffage ou toute intervention en hauteur, faites appel à un professionnel. Respectez le mode d’emploi des outils.',
});

const comparateurProduits = skillTool({
  id: 'comparateur-produits',
  title: 'Comparateur de produits',
  category: AI_CATEGORY,
  family: 'quotidien',
  icon: 'Scale',
  accent: 'yellow',
  description: 'Comparez plusieurs produits selon vos critères et votre usage pour choisir plus sereinement.',
  keywords: ['comparer produits', 'comparatif', 'acheter', 'choisir', 'avis', 'qualité prix', 'shopping'],
  fields: [
    { id: 'products', label: 'Produits à comparer', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : trois aspirateurs balais : Dyson V12, Rowenta X-Force Flex, Bosch Unlimited 7' },
    { id: 'criteria', label: 'Critères prioritaires (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : prix, autonomie, bruit, poids, entretien' },
    { id: 'usage', label: 'Usage prévu (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : appartement 45 m² avec un chat, usage quotidien' },
  ],
  actionLabel: 'Comparer les produits',
  progressText: 'Comparaison par l’IA…',
  resultLabel: 'Comparatif',
  skill: 'product-compare',
  note: 'Comparatif généré par IA à partir des informations que vous fournissez : il ne remplace pas la lecture des fiches techniques et des avis récents. Vérifiez les prix et disponibilités.',
});

export const dailyTools = [
  assistantCuisine,
  menusSemaine,
  assistantCourses,
  assistantVoyage,
  generateurItineraires,
  assistantBudget,
  planificateurJournee,
  assistantRevision,
  programmesSportifs,
  assistantJardinage,
  reconnaitrePlantes,
  assistantAnimaux,
  genererListesTaches,
  assistantBricolage,
  comparateurProduits,
];
