/* ==========================================================================
   Boussole — classification centrale des outils.

   Chaque outil appartient à un seul dossier (sa catégorie principale).
   - Les outils actuels sont affectés explicitement dans TOOL_GROUPS, sans
     modifier leur code ni leur fonctionnement.
   - Pour un nouvel outil : indiquez directement l'une des catégories de
     CATEGORIES dans son champ `category`, ou laissez `resolveCategory`
     choisir automatiquement le dossier d'après son titre, sa description et
     ses mots-clés (règles ci-dessous).
   - Le nombre affiché sur chaque dossier est toujours recalculé à partir des
     outils réellement présents (voir src/tools/index.js).
   ========================================================================== */

import { CONVERTER_SPECS, EXISTING_CONVERTER_SUBCATEGORY } from '../lib/converters/registry.js';

export const CATEGORIES = [
  {
    id: 'Calculs et conversions',
    slug: 'calculs-conversions',
    label: 'Calculs et conversions',
    icon: 'Calculator',
    accent: 'blue',
    description: 'Calculatrices, pourcentages, unités, surfaces, volumes et conversions.',
  },
  {
    id: 'Argent et finances',
    slug: 'argent-finances',
    label: 'Argent et finances',
    icon: 'Wallet',
    accent: 'yellow',
    description: 'Budget, dépenses, épargne, salaires, impôts, TVA, crédits et intérêts.',
  },
  {
    id: 'PDF et documents',
    slug: 'pdf-documents',
    label: 'PDF et documents',
    icon: 'FileText',
    accent: 'red',
    description: 'Fusion, division, compression, conversion, lecture et modification de PDF et documents.',
  },
  {
    id: 'Fichiers et archives',
    slug: 'fichiers-archives',
    label: 'Fichiers et archives',
    icon: 'FolderArchive',
    accent: 'ink',
    description: 'ZIP, extraction, conversion de formats, comparaison et gestion de fichiers.',
  },
  {
    id: 'Convertisseurs de fichiers',
    slug: 'convertisseurs-de-fichiers',
    label: 'Convertisseurs de fichiers',
    icon: 'ArrowLeftRight',
    accent: 'yellow',
    description: 'Audio, vidéo, document, code : choisissez le format de départ et le format d’arrivée. Conversion locale, rapide et sans envoi sur Internet.',
  },
  {
    id: 'Images et photographie',
    slug: 'images-photographie',
    label: 'Images et photographie',
    icon: 'Image',
    accent: 'red',
    description: 'Redimensionnement, compression, recadrage, formats, couleurs et retouche.',
  },
  {
    id: 'Audio et musique',
    slug: 'audio-musique',
    label: 'Audio et musique',
    icon: 'Headphones',
    accent: 'blue',
    description: 'Transcription, synthèse vocale, scripts audio et outils sonores.',
  },
  {
    id: 'Vidéo et YouTube',
    slug: 'video-youtube',
    label: 'Vidéo et YouTube',
    icon: 'Clapperboard',
    accent: 'red',
    description: 'Miniatures, sous-titres, titres, descriptions, scripts et analyse de vidéos.',
  },
  {
    id: 'Internet et URL',
    slug: 'internet-url',
    label: 'Internet et URL',
    icon: 'Globe',
    accent: 'blue',
    description: 'Liens, QR codes, adresses IP, réseaux et outils Internet.',
  },
  {
    id: 'Sites Web et SEO',
    slug: 'sites-web-seo',
    label: 'Sites Web et SEO',
    icon: 'SearchCheck',
    accent: 'yellow',
    description: 'Extraction de pages, analyse de sites, référencement et contenu Web.',
  },
  {
    id: 'Réseaux sociaux',
    slug: 'reseaux-sociaux',
    label: 'Réseaux sociaux',
    icon: 'MessageCircle',
    accent: 'red',
    description: 'Outils Instagram, TikTok, YouTube, WhatsApp et autres réseaux sociaux.',
  },
  {
    id: 'Intelligence artificielle',
    slug: 'intelligence-artificielle',
    label: 'Intelligence artificielle',
    icon: 'Sparkles',
    accent: 'blue',
    description: 'Assistant IA, génération et analyse d’images, de documents et de contenus.',
  },
  {
    id: 'Développement et programmation',
    slug: 'developpement-programmation',
    label: 'Développement et programmation',
    icon: 'CodeXml',
    accent: 'ink',
    description: 'HTML, CSS, JavaScript, JSON, API, code, regex et outils développeurs.',
  },
  {
    id: 'Sécurité et confidentialité',
    slug: 'securite-confidentialite',
    label: 'Sécurité et confidentialité',
    icon: 'ShieldCheck',
    accent: 'yellow',
    description: 'Mots de passe, chiffrement, protection de fichiers, hash, confidentialité et métadonnées.',
  },
  {
    id: 'Organisation et productivité',
    slug: 'organisation-productivite',
    label: 'Organisation et productivité',
    icon: 'ListChecks',
    accent: 'red',
    description: 'Listes, tâches, notes, planification, gestion du temps et organisation personnelle.',
  },
  {
    id: 'Temps, dates et calendriers',
    slug: 'temps-dates-calendriers',
    label: 'Temps, dates et calendriers',
    icon: 'CalendarDays',
    accent: 'blue',
    description: 'Minuteurs, chronomètres, calculatrices de dates, fuseaux horaires et calendriers.',
  },
  {
    id: 'Santé et bien-être',
    slug: 'sante-bien-etre',
    label: 'Santé et bien-être',
    icon: 'HeartPulse',
    accent: 'red',
    description: 'IMC, calculs de santé, habitudes et outils de bien-être non médicaux.',
  },
  {
    id: 'Maison et quotidien',
    slug: 'maison-quotidien',
    label: 'Maison et quotidien',
    icon: 'House',
    accent: 'blue',
    description: 'Bricolage, entretien, déménagement, jardin, maison et petits problèmes pratiques.',
  },
  {
    id: 'Cuisine et alimentation',
    slug: 'cuisine-alimentation',
    label: 'Cuisine et alimentation',
    icon: 'ChefHat',
    accent: 'yellow',
    description: 'Recettes, quantités, conversions culinaires, portions, menus et courses.',
  },
  {
    id: 'Voyage et mobilité',
    slug: 'voyage-mobilite',
    label: 'Voyage et mobilité',
    icon: 'Plane',
    accent: 'blue',
    description: 'Distances, itinéraires, carburant, voiture, déplacements, voyage et transports.',
  },
  {
    id: 'Études et apprentissage',
    slug: 'etudes-apprentissage',
    label: 'Études et apprentissage',
    icon: 'GraduationCap',
    accent: 'yellow',
    description: 'Langues, révisions, calculs scolaires, apprentissage et outils éducatifs.',
  },
  {
    id: 'Texte et rédaction',
    slug: 'texte-redaction',
    label: 'Texte et rédaction',
    icon: 'PenLine',
    accent: 'ink',
    description: 'Correction, traduction, CV, lettres, e-mails, générateurs de textes et listes.',
  },
  {
    id: 'Météo et environnement',
    slug: 'meteo-environnement',
    label: 'Météo et environnement',
    icon: 'CloudSun',
    accent: 'blue',
    description: 'Prévisions météorologiques, températures, soleil, qualité de l’air et environnement.',
  },
  {
    id: 'Jeux et divertissement',
    slug: 'jeux-divertissement',
    label: 'Jeux et divertissement',
    icon: 'Gamepad2',
    accent: 'red',
    description: 'Quiz, jeux, générateurs amusants, outils insolites, blagues et expériences virales.',
  },
  {
    id: 'Partage et liens',
    slug: 'partage-liens',
    label: 'Partage et liens',
    icon: 'Send',
    accent: 'blue',
    description: 'Transfert de fichiers par lien (File Transfer) et raccourcissement d’URL avec statistiques (Link Shortener).',
  },
];

export const TOOL_GROUPS = {
  'Calculs et conversions': [
    'pourcentage', 'unites', 'calculatrice-classique', 'calculatrice-scientifique', 'calculatrice-graphique',
    'fractions', 'moyenne', 'moyenne-ponderee', 'regle-de-trois', 'proportionnalite', 'puissances', 'racines',
    'equations', 'pgcd-ppcm', 'surface', 'volume', 'perimetre', 'calcul-distance', 'calcul-vitesse',
    'calcul-temps', 'chiffres-romains', 'calculatrice-arrondis', 'convertisseur-kmh-mph',
    'convertisseur-devises', 'convertisseur-longueur', 'convertisseur-poids', 'convertisseur-volume',
    'convertisseur-temperature', 'convertisseur-vitesse', 'convertisseur-surface', 'convertisseur-pression',
    'convertisseur-puissance', 'convertisseur-energie', 'convertisseur-stockage', 'convertisseur-temps',
    'convertisseur-distances',
  ],
  'Argent et finances': [
    'remise', 'addition', 'tva', 'pret', 'epargne', 'budget-mensuel', 'suivi-depenses', 'suivi-revenus',
    'salaire-brut-net', 'salaire-horaire', 'heures-supplementaires', 'conges-payes', 'prime',
    'interets-composes', 'remboursement', 'capacite-emprunt', 'taux-endettement', 'comparateur-prix',
    'frais-livraison', 'objectif-epargne', 'marge-commerciale', 'benefices', 'gestionnaire-dettes',
    'suivi-abonnements', 'mensualites-auto', 'prix-final', 'budget-shopping', 'comparateur-formats',
    'calculateur-economies', 'gestionnaire-garanties', 'suivi-dates-retour', 'inventaire-achats',
    'comparateur-abonnements', 'assistant-budget', 'comparateur-produits',
  ],
  'PDF et documents': [
    'fusionneur-pdf', 'separateur-pdf', 'compresseur-pdf',
    'rotation-pdf', 'reorganisation-pdf', 'suppression-pages', 'extraction-pages',
    'filigrane-pdf', 'numerotation-pdf', 'lecteur-pdf', 'signature-pdf', 'editeur-pdf',
  ],
  'Fichiers et archives': [
    'compression-zip', 'extraction-texte', 'website-zip-previewer',
    'comparateur-fichiers', 'visionneuse-fichiers',
    'file-signature-checker', 'batch-file-renamer', 'duplicate-file-finder', 'text-file-merger', 'csv-viewer',
  ],
  'Images et photographie': [
    'image', 'compresseur-images', 'redimensionneur-images', 'recadrage-images', 'rotation-images',
    'retournement-images', 'suppression-arriere-plan', 'codes-barres', 'palettes-couleurs',
    'selecteur-couleurs', 'convertisseur-couleurs', 'pipette-couleur', 'createur-degrades',
    'createur-collages', 'ajout-texte-image', 'ajout-filigrane', 'createur-favicon', 'fonds-ecran',
    'createur-cartes-visite', 'signatures-visuelles', 'extraction-couleurs',
    'createur-gif', 'compresseur-gif', 'cartes-personnalisees',
    'image-metadata-viewer', 'image-comparison', 'image-pixel-art', 'image-blur', 'sprite-sheet-generator', 'gif-frame-extractor',
    'seamless-texture-generator', '3d-anaglyph-generator', 'contact-sheet-generator', 'halftone-generator', 'pattern-generator', 'photo-mosaic-generator',
  ],
  'Audio et musique': [
    'speech-to-text', 'transcrire-audio', 'resumer-enregistrement', 'identifier-langue-audio', 'traduire-transcription',
    'generer-scripts-podcast', 'creer-voix-synthetique',
    'audio-waveform', 'audio-silence-detector',
    'audio-speed-changer', 'audio-reverse', 'audio-bass-booster', 'audio-pitch-changer', 'audio-equalizer',
  ],
  'Vidéo et YouTube': [
    'generateur-titres-youtube', 'generateur-idees-videos', 'generateur-script-video',
    'generateur-noms-chaines', 'createur-miniatures', 'generateur-miniatures-youtube', 'resumer-video-youtube',
    'generer-sous-titres', 'generer-scripts-video', 'generer-idees-videos', 'generer-descriptions-youtube',
    'ytmp3', 'ytmp4',
    'video-reverse', 'video-frame-extractor', 'video-loop-generator', 'subtitle-srt-editor', 'subtitle-synchronizer',
  ],
  'Internet et URL': [
    'qrcode', 'qr-code-wifi', 'verificateur-ip', 'calculateur-sous-reseau',
    'url-cleaner', 'redirect-checker', 'qr-code-scanner', 'user-agent-parser',
  ],
  'Sites Web et SEO': [
    'extracteur-html', 'extracteur-fichiers-page', 'cloneur-page-html', 'resumer-page-web', 'analyser-url',
    'extraire-infos-page', 'faq-depuis-url', 'expliquer-site', 'analyser-seo', 'detecter-problemes-seo',
    'descriptions-sites', 'generer-titres-mots-cles', 'comparer-sites',
    'website-screenshot', 'favicon-finder', 'website-color-extractor',
    'website-down-checker', 'website-tech-detector', 'website-font-finder', 'sitemap-visualizer', 'http-header-inspector', 'responsive-website-tester',
  ],
  'Réseaux sociaux': [
    'generateur-hashtags', 'generateur-legende-instagram', 'generateur-bio', 'generateur-description-tiktok',
    'generateur-pseudos', 'calendrier-editorial', 'compteur-caracteres-reseaux', 'redimensionneur-reseaux',
    'citations-visuelles', 'createur-posts', 'createur-stories', 'generer-titres-accrocheurs',
    'username-generator',
  ],
  'Intelligence artificielle': [
    'assistant-ia', 'generateur-images', 'supprimer-arriere-plan', 'ameliorer-image', 'agrandir-image',
    'generateur-logos', 'generateur-fonds-ecran', 'generateur-photos-profil', 'generateur-affiches',
    'decrire-image', 'extraire-texte-image', 'modifier-image', 'resumeur-pdf', 'assistant-lecture-pdf',
    'extracteur-donnees', 'analyseur-documents', 'generateur-pdf', 'generateur-contrats',
    'comparateur-documents', 'generateur-presentations', 'createur-tableaux-excel', 'analyseur-csv',
  ],
  'Développement et programmation': [
    'generateur-uuid', 'testeur-regex',
    'timestamp-unix', 'verificateur-contraste', 'generateur-tableaux', 'expliquer-html', 'generer-html',
    'creer-page-web', 'json-diff', 'html-diff',
    'jwt-decoder', 'css-animation-generator', 'box-shadow-generator', 'svg-path-editor', 'cron-expression-generator', 'ascii-art-generator',
  ],
  'Convertisseurs de fichiers': [
    ...CONVERTER_SPECS.map((spec) => spec.id),
    ...Object.keys(EXISTING_CONVERTER_SUBCATEGORY),
  ],
  'Sécurité et confidentialité': [
    'motdepasse', 'verificateur-mot-de-passe', 'phrases-secretes', 'code-pin', 'cles-aleatoires',
    'codes-verification-fictifs', 'hash-sha256', 'hash-md5', 'liens-suspects', 'fuites-donnees',
    'coffre-fort-notes', 'metadonnees-images', 'protect-my-file', 'lock-my-file-universal', 'unlock-my-file',
    'encrypt-my-file', 'protect-my-pdf', 'protect-my-image', 'secure-zip', 'file-integrity-checker',
    'metadata-remover',
  ],
  'Organisation et productivité': [
    'liste-taches', 'agenda-quotidien', 'gestionnaire-rendez-vous', 'gestionnaire-evenements',
    'gestionnaire-projets', 'sous-taches', 'rappels', 'notes-rapides', 'bloc-notes', 'carnet-notes',
    'liste-souhaits', 'liste-a-plus-tard', 'suivi-objectifs', 'suivi-routines', 'objectifs-quotidiens',
    'planning-hebdomadaire', 'tableau-kanban', 'suivi-progression', 'melangeur-listes', 'trieur-listes',
    'suppresseur-doublons', 'tableaux-comparatifs', 'planificateur-journee', 'generer-listes-taches',
    'seating-plan-generator',
  ],
  'Temps, dates et calendriers': [
    'minuteur', 'dates', 'age', 'fuseaux', 'calculatrice-duree', 'calendrier-mensuel',
    'calendrier-hebdomadaire', 'chronometre', 'pomodoro', 'compte-a-rebours', 'temps-travail',
    'horloge-mondiale', 'calendrier-perpetuel', 'jours-ouvres', 'jours-feries', 'semaines-entre-dates',
    'decalage-horaire',
    'interval-timer',
  ],
  'Santé et bien-être': [
    'imc', 'respiration', 'sommeil', 'energie', 'gestionnaire-habitudes', 'besoins-caloriques',
    'metabolisme-base', 'depense-energetique', 'hydratation', 'compteur-eau', 'suivi-sommeil',
    'suivi-activite', 'compteur-pas', 'allure-course', 'vitesse-course', 'distance-sportive',
    'chronometre-sportif', 'minuteur-entrainement', 'generateur-programmes-sportifs', 'suivi-seances',
    'journal-bien-etre', 'minuteur-meditation', 'programmes-sportifs',
  ],
  'Maison et quotidien': [
    'electricite', 'planning-menage', 'taches-menageres', 'planning-lessive', 'produits-menagers',
    'checklist-demenagement', 'calcul-cartons', 'calcul-peinture', 'calcul-papier-peint', 'calcul-carrelage',
    'calcul-surface-sol', 'consommation-eau', 'calcul-chauffage', 'planning-entretien', 'assistant-jardinage',
    'reconnaitre-plantes', 'assistant-animaux', 'assistant-bricolage',
    'level-tool', 'morse-flashlight',
  ],
  'Cuisine et alimentation': [
    'cuisine', 'cafe', 'liste-courses', 'gestionnaire-repas', 'menus-semaine', 'portions-recettes',
    'grammes-millilitres', 'cuilleres-grammes', 'budget-alimentaire', 'inventaire-frigo', 'dates-peremption',
    'assistant-cuisine', 'ia-menus-semaine', 'assistant-courses',
  ],
  'Voyage et mobilité': [
    'budget-vacances', 'consommation-carburant', 'cout-trajet', 'frais-kilometriques', 'cout-peages',
    'budget-vacances-voiture', 'suivi-depenses-auto', 'suivi-entretiens', 'rappel-controle-technique',
    'rappel-vidange', 'comparateur-consommation', 'autonomie-electrique', 'distance-entre-villes',
    'liste-valise', 'checklist-voyage', 'planning-voyage', 'duree-sejour', 'budget-quotidien',
    'partage-depenses-voyage', 'generateur-itineraires', 'carnet-voyage', 'compte-a-rebours-depart',
    'assistant-voyage', 'ia-generateur-itineraires',
    'digital-compass',
  ],
  'Études et apprentissage': [
    'tables-multiplication', 'moyenne-scolaire', 'moyenne-coefficients', 'simulateur-notes', 'mention-bac',
    'fiches-revision', 'flashcards', 'createur-quiz', 'generateur-qcm', 'entrainement-orthographe',
    'entrainement-conjugaison', 'entrainement-vocabulaire', 'entrainement-tables', 'calcul-mental',
    'dictionnaire', 'conjugueur', 'planning-revision', 'minuteur-revision', 'objectifs-scolaires',
    'assistant-revision',
  ],
  'Texte et rédaction': [
    'compteur', 'texte', 'lettres', 'temps-parole', 'correcteur-orthographe', 'correcteur-grammaire',
    'reformulateur', 'resumeur', 'traducteur', 'detecteur-langue', 'generateur-texte', 'generateur-lettres',
    'generateur-emails', 'generateur-cv', 'generateur-lettres-motivation', 'generateur-descriptions',
    'generateur-citations', 'generateur-noms', 'generateur-slogans', 'generateur-listes', 'inverseur-texte',
    'melangeur-mots', 'comparateur-textes', 'recherche-remplacement', 'lorem-ipsum', 'descriptions-produits',
    'compteur-elements', 'ia-generateur-cv', 'ia-lettres-motivation', 'traducteur-documents',
    'correcteur-documents',
  ],
  'Météo et environnement': [
    'lever-coucher-soleil', 'meteo', 'indice-uv', 'qualite-air', 'meteo-ia',
  ],
  'Jeux et divertissement': [
    'tirage', 'createur-memes', 'nombres-aleatoires', 'quiz-culture-generale', 'roue-fortune',
    'pierre-feuille-ciseaux', 'pendu', 'morpion', 'sudoku', 'puzzle-taquin', 'blind-test', 'generateur-defis',
    'action-verite', 'plus-susceptible', 'generateur-questions', 'enigmes', 'jeu-memoire', 'test-reflexes',
    'test-frappe', 'de-virtuel', 'pile-ou-face', 'calcul-score', 'compteur-points', 'equipes-aleatoires',
    'decideur-repas', 'generateur-activites', 'dates-aleatoires', 'couleurs-aleatoires', 'mots-aleatoires',
    'lettres-aleatoires', 'selecteur-liste', 'generateur-memes', 'roast-profile', 'ruin-search-history',
    'fake-google-search', 'brainrot-generator', 'excuse-generator', 'random-life-generator',
    'photo-dit-de-moi', 'conspiracy-generator', 'fake-news-generator', 'fortune-teller',
    'fake-browser-history', 'fake-error-generator', 'fake-system-info', 'internet-drama-generator',
    'password-personality', 'fake-loading-screen', 'useless-button-generator', 'internet-chaos-generator',
    'tournament-bracket', 'my-life-rpg', 'useless-certificate-generator', 'conspiracy-board', 'fake-wanted-generator',
    'chaos-button', 'random-universe-generator', 'useless-machine',
  ],
  'Partage et liens': [
    'file-transfer', 'link-shortener',
  ],
};

const TOOL_CATEGORY = new Map();
for (const [label, ids] of Object.entries(TOOL_GROUPS)) {
  for (const id of ids) TOOL_CATEGORY.set(id, label);
}

export const CATEGORY_BY_LABEL = new Map(CATEGORIES.map((category) => [category.label, category]));
export const CATEGORY_BY_SLUG = new Map(CATEGORIES.map((category) => [category.slug, category]));

export const getCategoryByLabel = (label) => CATEGORY_BY_LABEL.get(label) || null;
export const getCategoryBySlug = (slug) => CATEGORY_BY_SLUG.get(slug) || null;

/** Anciens libellés de catégories : utilisés seulement pour les nouveaux outils
    qui n'auraient pas encore choisi l'un des libellés actuels. */
const LEGACY_LABELS = {
  'Intelligence artificielle': 'Intelligence artificielle',
  'Calculs & maths': 'Calculs et conversions',
  'Argent & finances': 'Argent et finances',
  Organisation: 'Organisation et productivité',
  'Texte & langues': 'Texte et rédaction',
  'Images & graphisme': 'Images et photographie',
  'Sécurité & confidentialité': 'Sécurité et confidentialité',
  'Sécurité des fichiers': 'Sécurité et confidentialité',
  'Maison & quotidien': 'Maison et quotidien',
  'Auto & déplacements': 'Voyage et mobilité',
  'Études & apprentissage': 'Études et apprentissage',
  'Jeux & divertissement': 'Jeux et divertissement',
  'Santé & bien-être': 'Santé et bien-être',
  'Informatique & web': 'Développement et programmation',
  'Outils pour les sites Web et les liens': 'Sites Web et SEO',
  'Réseaux sociaux & contenu': 'Réseaux sociaux',
  'Shopping & consommation': 'Argent et finances',
  'Voyages & vacances': 'Voyage et mobilité',
};

const normalize = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ')
    .toLowerCase();

/* Règles d'affectation automatique (première règle qui correspond). */
const CATEGORY_RULES = [
  ['Météo et environnement', /\b(meteo|weather|pluie|prevision|previsions|temperature|temperatures|indice uv|qualite de l air|lever du soleil|coucher du soleil|climat|environnement|pollution|pollen)\b/],
  ['Santé et bien-être', /\b(sante|imc|poids|calorie|calories|metabolisme|sommeil|hydratation|sport|sportif|course|running|fitness|musculation|meditation|respiration|bien etre|humeur|habitude|habitudes|stress|etirement|yoga)\b/],
  ['Cuisine et alimentation', /\b(recette|recettes|cuisine|cuisin|ingredient|ingredients|repas|menu|menus|aliment|alimentation|nutrition|plat|plats|pates|pain|four|cuisson|patisserie|frigo|peremption|portion|portions|cuillere|gramme)\b/],
  ['Voyage et mobilité', /\b(voyage|voyages|vol|vols|hotel|valise|itineraire|itineraires|trajet|deplacement|deplacements|carburant|essence|voiture|auto|peage|peages|autoroute|billet|sejour|transport|transports|mobilite|permis|controle technique|vidange|distance)\b/],
  ['Jeux et divertissement', /\b(jeu|jeux|quiz|devinette|enigme|sudoku|pendu|morpion|blind test|blague|blagues|meme|memes|parodie|insolite|divertissement|hasard|tirage|roue|de virtuel|pile ou face|defi|defis|action ou verite|brainrot|roast|fortune|excuse|conspiracy|fake news)\b/],
  ['Sécurité et confidentialité', /\b(mot de passe|motdepasse|chiffr|chiffrement|hash|empreinte|sha|md5|securite|securiser|proteger|protection|deverrouiller|metadonnee|metadonnees|confidentialite|fuite|phishing|suspect|coffre|pin|cle aleatoire|encrypt|verifier un lien)\b/],
  ['Audio et musique', /\b(audio|musique|son|sonore|mp3|wav|ogg|m4a|transcri|transcription|voix|podcast|synthese vocale|parole|paroles|podcast)\b/],
  ['Vidéo et YouTube', /\b(video|videos|youtube|film|films|miniature|miniatures|sous titre|sous titres|srt|montage|clip|shorts|analyse de video)\b/],
  ['Réseaux sociaux', /\b(instagram|tiktok|facebook|whatsapp|linkedin|twitter|snapchat|pinterest|threads|reseau social|reseaux sociaux|hashtag|hashtags|publication|publications|post|posts|story|stories|bio|pseudo|pseudos|legende|abonnes|influenceur)\b/],
  ['Sites Web et SEO', /\b(seo|referencement|sitemap|robots|backlink|mots cles|meta description|balise title|audit de site|audit web|page web|site web|extracteur de page|extraction de page|scraper|serp)\b/],
  ['Internet et URL', /\b(url|urls|qr code|qr code|code qr|adresse ip|ip|ipv4|ipv6|dns|sous reseau|wifi|wi fi|redirection|lien court|raccourcir|domaine|whois|ping|proxy|vpn|http|https)\b/],
  ['PDF et documents', /\b(pdf|word|docx|odt|powerpoint|diaporama|presentation|presentations|contrat|contrats|fusionner|fusion de pdf|separer un pdf|filigrane|signer un pdf|lecteur pdf)\b/],
  ['Images et photographie', /\b(image|images|photo|photos|photographie|png|jpg|jpeg|webp|gif|svg|favicon|bitmap|couleur|couleurs|palette|palettes|degrade|degrades|pipette|pixel|pixels|recadr|redimensionn|retouch|fond d ecran|fonds d ecran|collage|logo|logos|affiche|affiches|avatar|icone|icones)\b/],
  ['Développement et programmation', /\b(html|css|javascript|js|json|yaml|xml|api|regex|regexp|uuid|guid|timestamp|unix|base64|ascii|binaire|code|programmation|developpeur|developpement|minifier|formater|indenter|git|sql|docker|cron|markdown|template|composant|script)\b/],
  ['Texte et rédaction', /\b(texte|textes|mot|mots|lettre|lettres|email|e mails|e mail|mail|cv|curriculum|redaction|rediger|traduction|traduire|traducteur|correction|corriger|orthographe|grammaire|paragraphe|paragraphes|slogan|slogans|citation|citations|lorem ipsum|compteur de mots|caracteres|majuscule|minuscule)\b/],
  ['Organisation et productivité', /\b(tache|taches|liste|listes|note|notes|agenda|planning|projet|projets|objectif|objectifs|rappel|rappels|kanban|habitude|habitudes|routine|routines|rendez vous|evenement|evenements|reunion|organisation|productivite|planificateur|comparatif)\b/],
  ['Temps, dates et calendriers', /\b(minuteur|chronometre|compte a rebours|minuterie|date|dates|heure|heures|fuseau|fuseaux|calendrier|calendriers|duree|semaine|semaines|jour|jours|ouvre|ouvres|ferie|feries)\b/],
  ['Argent et finances', /\b(budget|budgets|depense|depenses|revenu|revenus|salaire|salaires|tva|impot|impots|credit|credits|pret|prets|epargne|interet|interets|facture|factures|prix|marge|benefice|benefices|abonnement|abonnements|argent|euro|euros|devise|devises|remise|soldes|garantie|garanties|remboursement|dette|dettes)\b/],
  ['Études et apprentissage', /\b(revision|revisions|flashcard|flashcards|conjugaison|conjugueur|vocabulaire|ecole|etudiant|etudiants|examen|examens|cours|apprendre|apprentissage|langue|langues|dictionnaire|qcm|bac|bulletin|professeur|enseignant)\b/],
  ['Maison et quotidien', /\b(maison|menage|lessive|peinture|papier peint|carrelage|demenagement|cartons|entretien|bricolage|jardin|jardinage|plante|plantes|animal|animaux|chien|chat|chauffage|electricite|consommation|nettoyage|rangement)\b/],
  ['Calculs et conversions', /\b(calcul|calculs|calculatrice|pourcentage|pourcentages|conversion|convertir|convertisseur|unite|unites|surface|surfaces|volume|volumes|moyenne|fraction|fractions|equation|equations|nombre|nombres|geometrie|aire|perimetre|arrondi|arrondir|proportion)\b/],
  ['Intelligence artificielle', /\b(ia|intelligence artificielle|assistant|chatbot|gemini|prompt|generer une image|resume automatique)\b/],
];

/* Un nouvel outil explicitement marqué IA qui produit ou analyse des images
   ou des documents rejoint « Intelligence artificielle », comme les outils
   existants du même type. Les assistants thématiques (cuisine, météo, sport,
   etc.) passent par les règles de leur domaine, plus bas. */
const AI_MARKER_PATTERN = /\b(ia|intelligence artificielle)\b/;
const AI_MEDIA_DOC_PATTERN = /\b(image|images|photo|photos|logo|logos|affiche|affiches|fond d ecran|fonds d ecran|avatar|avatars|pdf|document|documents|contrat|contrats|presentation|presentations|diaporama|tableur|tableaux|excel|csv|ocr|donnees)\b/;

/** Choisit automatiquement un dossier pour un outil qui n'a pas de catégorie
    reconnue : libellé actuel, ancien libellé, puis mots-clés. */
export function inferCategory(tool = {}) {
  if (CATEGORY_BY_LABEL.has(tool.category)) return tool.category;
  if (LEGACY_LABELS[tool.category]) return LEGACY_LABELS[tool.category];
  const haystack = normalize([tool.id, tool.title, tool.description, (tool.keywords || []).join(' ')].join(' '));
  if (AI_MARKER_PATTERN.test(haystack) && AI_MEDIA_DOC_PATTERN.test(haystack)) return 'Intelligence artificielle';
  for (const [label, pattern] of CATEGORY_RULES) {
    if (pattern.test(haystack)) return label;
  }
  return 'Organisation et productivité';
}

/** Catégorie définitive d'un outil : affectation explicite, puis affectation
    automatique. */
export function resolveCategory(tool = {}) {
  return TOOL_CATEGORY.get(tool.id) || inferCategory(tool);
}
