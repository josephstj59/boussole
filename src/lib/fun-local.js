/* --------------------------------------------------------------------------
   Boussole — générateurs humoristiques 100 % locaux, sans IA ni stockage.
   Tous les contenus produits sont fictifs et le disent explicitement.
-------------------------------------------------------------------------- */

export function makeRng(seed) {
  let state = (Number(seed) || Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

const pick = (list, rng) => list[Math.floor(rng() * list.length) % list.length];
const shuffle = (list, rng) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const cleanText = (value, fallback = '', max = 80) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return text || fallback;
};
const slug = (value) => cleanText(value, 'page', 40).toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
const escapeHtml = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/* ----------------------- Historique de recherches ------------------------ */

const SEARCH_TEMPLATES = [
  'pourquoi mon {t} me juge-t-il en silence',
  '{t} mais en costume de requin : tutoriel débutant',
  'comment expliquer à un {t} que le lundi existe',
  'recette secrète de {t} sans {t}',
  'est-ce que les {t} rêvent de meubles en plastique',
  '{t} qui parle : que veut-il me dire ?',
  'classement des {t} les plus dignes de confiance',
  'comment plier un {t} en origami administratif',
  'mon {t} a mangé mon mot de passe, que faire ?',
  'pourquoi les {t} évitent-ils le regard dans l’ascenseur',
  'tuto : apprendre à un {t} à dire bonjour en espagnol',
  '{t} contre une imprimante : qui gagne au bras de fer',
  '10 signes qui montrent que votre {t} prépare un coup d’État',
  'où acheter un {t} d’occasion certifié sans moustache',
  'le {t} est-il compatible avec mon grille-pain',
  'comment négocier un salaire avec un {t} syndiqué',
  'pourquoi mon {t} chuchote en italien la nuit',
  '{t} : le documentaire que personne n’a demandé',
  'recette de {t} au micro-ondes sans micro-ondes',
  'mon {t} veut ouvrir une micro-entreprise de sieste',
];

export function generateSearchHistoryList({ theme = '', count = 6, seed } = {}) {
  const rng = makeRng(seed);
  const subject = cleanText(theme, 'canard', 32);
  const total = Math.max(3, Math.min(12, Math.trunc(Number(count)) || 6));
  const templates = shuffle(SEARCH_TEMPLATES, rng).slice(0, total);
  return templates.map((template) => template.replace(/\{t\}/g, subject));
}

/* -------------------------- Faux historique navigateur ------------------- */

const BROWSER_PAGES = [
  { title: 'Comment réconcilier mon grille-pain avec mon routeur', path: '/tutoriels/grille-pain-routeur' },
  { title: 'Le lac de {t} : 47 photos et zéro explication', path: '/galeries/lac-de-{s}' },
  { title: 'Top 12 des escargots qui courent plus vite que moi', path: '/classements/escargots-rapides' },
  { title: 'Pourquoi le frigo clignote quand je mens', path: '/science/frigo-clignote' },
  { title: 'Recette : eau chaude à l’ancienne, cuite au four', path: '/cuisine/eau-chaude-tradition' },
  { title: 'Forum des {t} anonymes — épisode 3', path: '/forums/{s}-anonymes' },
  { title: 'Tutoriel : plier une carte routière en 14 dimensions', path: '/loisirs/carte-14-dimensions' },
  { title: 'Acheter une chaise pour mon ombre (avis vérifiés)', path: '/boutique/chaise-pour-ombre' },
  { title: 'Le vocabulaire secret des plantes de bureau', path: '/dossiers/plantes-de-bureau' },
  { title: 'Comparatif : chaussettes droites contre chaussettes gauches', path: '/comparatifs/chaussettes' },
  { title: 'Comment expliquer Internet à une pomme de terre', path: '/guides/pomme-de-terre-internet' },
  { title: 'Météo des nuages personnels : bulletin spécial', path: '/meteo/nuages-personnels' },
];

const BROWSER_DOMAINS = ['www.atelier-du-nuage.fictif', 'journaldescurieux.fictif', 'maison-des-objets-perdus.fictif', 'www.bibliotheque-imaginaire.fictif', 'forum-des-curiosites.fictif', 'archives-sans-raison.fictif'];

export function generateBrowserHistory({ theme = '', count = 8, seed, now = Date.now() } = {}) {
  const rng = makeRng(seed);
  const subject = cleanText(theme, 'objets perdus', 30);
  const total = Math.max(3, Math.min(15, Math.trunc(Number(count)) || 8));
  const pages = shuffle(BROWSER_PAGES, rng).slice(0, Math.min(total, BROWSER_PAGES.length));
  while (pages.length < total) pages.push(pick(BROWSER_PAGES, rng));
  let minutes = 3 + Math.floor(rng() * 25);
  return pages.map((page, index) => {
    minutes += 4 + Math.floor(rng() * 55);
    const timestamp = new Date(now - minutes * 60000);
    const title = page.title.replace(/\{t\}/g, subject);
    const path = page.path.replace(/\{s\}/g, slug(subject));
    return {
      id: index + 1,
      title,
      url: `https://${pick(BROWSER_DOMAINS, rng)}${path}`,
      timestamp: timestamp.toISOString(),
      time: timestamp.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      date: timestamp.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
    };
  });
}

/* --------------------------- Fausses erreurs ----------------------------- */

const ERROR_STYLES = {
  retro: { label: 'Bureau rétro', titles: ['Erreur de bureau', 'Alerte système', 'Opération interrompue'], buttons: ['OK', 'Annuler', 'Appeler quelqu’un'] },
  navigator: { label: 'Navigateur', titles: ['Cette page a rencontré un souci très fictif', 'Oups, un onglet a disparu', 'Connexion au cloud de confiture impossible'], buttons: ['Recharger', 'Revenir', 'Ignorer'] },
  terminal: { label: 'Terminal', titles: ['ERREUR 0xCAFÉ', 'ÉCHEC DE LA MISSION', 'SEGFAULT DU GOÛTER'], buttons: ['Entrée', 'Ctrl+C', 'Croiser les doigts'] },
  absurd: { label: 'Système imaginaire', titles: ['Le clavier réclame une pause', 'Erreur de dimension', 'Le mulot a débranché le réel'], buttons: ['Réessayer', 'Danser', 'Fermer'] },
};

const ERROR_MESSAGES = {
  retro: [
    'Le fichier « vacances_2019 » a été déplacé par un pigeon. Veuillez recopier le disque à la main.',
    'Impossible d’enregistrer : la barre d’espace est en réunion jusqu’à 14 h.',
    'Le lecteur C: a décidé de devenir lecteur de poésie. Aucune donnée n’a été perdue, sauf votre dignité.',
    'Une fenêtre a ouvert une autre fenêtre, qui a ouvert une troisième fenêtre. Elles demandent l’asile.',
  ],
  navigator: [
    'Le site a répondu « peut-être », ce qui n’est pas une réponse valide en informatique.',
    'Votre curseur a quitté la page pour rejoindre une secte de pointeurs.',
    'Le bouton « Continuer » a été remplacé par un bouton « Réfléchir ».',
    'Le nuage est momentanément parti chercher des chaussettes.',
  ],
  terminal: [
    'fatal: le programme a rencontré un bug si mignon qu’il a décidé de le garder.',
    'Segmentation fault (core dumped dans la corbeille, juste à côté du clavier).',
    'Erreur : trop de tâches en arrière-plan regardent des vidéos de chats.',
    'Impossible de compiler : il manque une accolade et trois explications.',
  ],
  absurd: [
    'Le clavier demande une pause de 15 minutes et menace de taper en majuscules.',
    'Le réel a planté. Veuillez redémarrer votre journée ou attendre demain.',
    'Le tampon de vérification est introuvable : il est parti chercher du café.',
    'Opération impossible : votre souris regarde ailleurs.',
  ],
};

export function generateFakeError({ system = 'retro', tone = 'absurde', seed } = {}) {
  const rng = makeRng(seed);
  const style = ERROR_STYLES[system] || ERROR_STYLES.retro;
  const messages = ERROR_MESSAGES[system] || ERROR_MESSAGES.retro;
  const title = pick(style.titles, rng);
  const message = pick(messages, rng);
  const codes = ['0xCAFÉ-BUG', 'ERR_PAUSE_GOÛTER', 'FICTIF-42', '0xPIGEON', 'CODE-1307', 'ERREUR-BUREAU-404'];
  const code = pick(codes, rng);
  return {
    system,
    systemLabel: style.label,
    title,
    message,
    code,
    buttons: style.buttons,
    tone: tone || 'absurde',
    disclaimer: 'FICTIF — Fausse erreur générée localement pour rire. Aucun problème réel n’a été détecté.',
  };
}

/* ------------------------- Fausse fiche système -------------------------- */

const PROCESSORS = ['Boussole B-9 à 12 trombones par seconde', 'Tasse-Engine 4 cœurs, 8 pauses café', 'Marmotte XT 32 bits (mode sieste)', 'Crayon Graphite Pro, 6 mines turbo'];
const MEMORY = ['64 Go de souvenirs, dont 3 Go disponibles le dimanche', '32 Go de RAM et 128 Go de nostalgie', '16 Go, extensibles avec des post-it', '128 Go, mais 41 % occupés par des onglets ouverts'];
const STORAGE = ['Disque quantique de 2 To, 42 % de captures d’écran', '1 To de stockage, 780 Go de recettes jamais testées', 'SSD « Très Rapide » de 512 Go, 12 Go libres', 'Disquette infinie de 1,44 Mo (promotion en cours)'];
const GPU = ['Carte graphique à 16 crayons de couleur', 'GPU Arc-en-ciel 60 images par minute (en mode pixel)', 'Processeur d’étincelles 4000, 2 Go dédiés aux paillettes', 'Affichage holographique optionnel, fourni avec lunettes'];
const OS_LIST = ['BoussoleOS 3.14 — édition Fictive', 'Fenêtres 95.7 Service Pack Sieste', 'Croissant Linux 24.04 LTS (variante beurre)', 'Maison OS 1.0, démarrage en 4 claquements de doigts'];
const NETWORK = ['Wi-Fi 7E, 2 barres sur 5, débit : « ça dépend »', 'Fibre optique en coton, latence de 3 soupirs', 'Ethernet 1000 Gb/s (câble non inclus, prise non incluse)', 'Haut débit par pigeon voyageur, forfait illimité en été'];
const POWER = ['1 café toutes les 3 heures', 'Prise USB-C et bonne humeur (option payante)', 'Batterie 48 h, 36 h si on éteint l’écran', 'Pile bouton fournie, à remplacer avant 2007'];
const EXTRAS = ['Refroidissement : ventilateur à main inclus', 'Écran 4K : 4 kaléidoscopes', 'Clavier mécanique : bruit de pluie sur tôle', 'Webcam 12 mégapixels, filtre « mystère » intégré'];

export function generateFakeSystemInfo({ owner = '', device = 'ordinateur', seed } = {}) {
  const rng = makeRng(seed);
  const name = cleanText(owner, 'Utilisateur·rice mystère', 40);
  const type = cleanText(device, 'ordinateur', 30).toLocaleLowerCase('fr');
  const models = [`Boussole ${type} Pro Max`, `Atelier ${type} 3000`, `Modèle ${pick(['Étoile', 'Mirabelle', 'Cactus', 'Bolide'], rng)} ${10 + Math.floor(rng() * 89)}`];
  const serial = `FICTIF-${Math.floor(rng() * 0xffffff).toString(16).toUpperCase().padStart(6, '0')}`;
  const rows = [
    ['Processeur', pick(PROCESSORS, rng)],
    ['Mémoire vive', pick(MEMORY, rng)],
    ['Stockage', pick(STORAGE, rng)],
    ['Carte graphique', pick(GPU, rng)],
    ['Système d’exploitation', pick(OS_LIST, rng)],
    ['Réseau', pick(NETWORK, rng)],
    ['Alimentation', pick(POWER, rng)],
    ['Options', pick(EXTRAS, rng)],
  ];
  return {
    fictitious: true,
    owner: name,
    title: `Fiche technique fictive · ${name}`,
    model: pick(models, rng),
    serial,
    badge: '100 % FICTIF — spécifications inventées',
    sections: [
      { name: 'Machine', rows: [['Modèle', pick(models, rng)], ['Numéro de série', serial], ['Type', type.charAt(0).toUpperCase() + type.slice(1)], ['Propriétaire (fictif)', name]] },
      { name: 'Composants imaginaires', rows },
    ],
  };
}

/* --------------------------- Drame Internet ------------------------------ */

const PLATFORMS = {
  reseau: { label: 'Réseau social de quartier', names: ['@bureau_des_plantes', '@tonton_grillepain', '@sandwich_officiel', '@lavabo_off', '@chat_du_couloir'] },
  forum: { label: 'Forum des passionnés', names: ['MembreCurieux_42', 'ExpertEnTout_2007', 'ModératriceBienveillante', 'AnonymeDuGrenier', 'Papi_Cactus'] },
  pro: { label: 'Réseau professionnel', names: ['Consultante En Synergie', 'Coach En Post-It', 'Directeur Des Idées Simples', 'Fondatrice De Rien', 'Expert En Réunions'] },
  groupe: { label: 'Groupe de messagerie familial', names: ['Tata Michèle', 'Cousin Kévin', 'Mamie (pas contente)', 'Oncle Jojo', 'Petite sœur'] },
  toile: { label: 'Toile des passionnés', names: ['u/Croissant_Nocturne', 'u/Modo_De_Garde', 'u/Pixel_Plaisir', 'u/Archive_Man', 'u/Sceptique_Pro'] },
};

const DRAMA_THEMES = [
  { trigger: 'a osé dire que le pain au chocolat n’a pas de bord', campA: 'Ceux Qui Mangent Le Bord En Premier', campB: 'Le Club Du Cœur Fondant' },
  { trigger: 'a publié une photo de {t} avec un filtre « vintage »', campA: 'Les Puristes Du Réel', campB: 'Les Artistes Du Pixel' },
  { trigger: 'a annoncé qu’il fallait désormais dire « bonjour » à son routeur', campA: 'Les Polis Du Wi-Fi', campB: 'Les Rebelles Du Silence' },
  { trigger: 'a classé les {t} par ordre de « vibe »', campA: 'Les Scientifiques Du Ressenti', campB: 'Les Amateurs De Preuves' },
  { trigger: 'a partagé une recette de {t} sans mettre la quantité de sel', campA: 'La Gastronomie Libre', campB: 'L’Ordre Des Grammes' },
  { trigger: 'a affirmé que les réunions du lundi étaient « optionnelles »', campA: 'Les Optimistes Du Calendrier', campB: 'Les Gardiens Du Lundi' },
];

const DRAMA_REPLIES = [
  'Je ne voulais pas créer de polémique, mais je maintiens chaque mot. Surtout le dernier.',
  'Quelqu’un peut-il lui expliquer que c’est exactement le genre de propos qui divise un immeuble entier ?',
  'Je propose un vote. Puis un deuxième vote pour savoir si on refait le premier.',
  'J’ai créé un tableau comparatif. Il manque une colonne, mais je l’ai imprimé, donc c’est officiel.',
  'Après 47 messages, je crois qu’on peut tous se mettre d’accord : c’est la faute du groupe de messagerie.',
  'Je quitte ce fil. Je reviens dans deux minutes pour voir si quelqu’un m’a répondu.',
  'Ma grand-mère est d’accord avec moi, et elle a connu Internet avant Internet.',
  'MODÉRATION : merci de rester courtois. Le prochain qui parle de {t} sera invité à boire un verre d’eau.',
  'On m’a dit que l’autre camp préparait un PDF. Un PDF ! Vous vous rendez compte ?',
  'Mise à jour : le chat a marché sur mon clavier et a tapé « je suis d’accord ». Le débat est donc clos.',
];

export function generateInternetDrama({ platform = 'reseau', theme = '', seed } = {}) {
  const rng = makeRng(seed);
  const info = PLATFORMS[platform] || PLATFORMS.reseau;
  const subject = cleanText(theme, 'ananas sur pizza', 34);
  const script = pick(DRAMA_THEMES, rng);
  const names = shuffle(info.names, rng);
  const trigger = script.trigger.replace(/\{t\}/g, subject);
  const title = `[FICTIF] Le grand drame du jour : quelqu’un ${trigger}`;
  const replies = shuffle(DRAMA_REPLIES, rng).slice(0, 5);
  const posts = [
    { author: names[0], time: 'Il y a 2 min', text: `${names[0]} ${trigger}. Le quartier entier est en émoi.`, likes: 12 + Math.floor(rng() * 400) },
    ...replies.map((text, index) => ({
      author: names[(index + 1) % names.length],
      time: `Il y a ${4 + index * 3} min`,
      text: text.replace(/\{t\}/g, subject),
      likes: 3 + Math.floor(rng() * 260),
    })),
  ];
  return {
    fictitious: true,
    platformLabel: info.label,
    title,
    trigger,
    camps: [script.campA, script.campB],
    posts,
    disclaimer: 'FICTION — personnages, messages et conflits inventés localement. Toute ressemblance avec un vrai drame serait un pur hasard.',
  };
}

/* --------------------------- Excuses aléatoires -------------------------- */

const EXCUSE_BANK = {
  absurde: [
    ['Le pigeon a confisqué mes clés', 'Un pigeon syndiqué a réquisitionné mes clés à la sortie de l’immeuble. Il exige un croissant en échange. Je négocie encore, mais il a l’air très ferme.'],
    ['Mon réveil a pris sa journée', 'Mon réveil a posé un congé sans solde et a laissé son remplaçant, une cuillère en bois, gérer le réveil. La cuillère n’a pas de formation reconnue.'],
    ['Le chemin s’est rallongé pendant la nuit', 'Des travaux d’entretien ont ajouté 400 mètres à ma rue ce matin. Personne ne m’a prévenu, et le trottoir n’avait pas encore son mode d’emploi.'],
    ['Un chat a signé pour moi', 'Un chat a marché sur mon téléphone et a validé une réponse automatique qui disait « je viens dans 2 h ». Je ne peux pas contredire un chat.'],
    ['La porte s’est mise en mode « réfléchis encore »', 'Ma porte a bloqué pendant 11 minutes pour m’inciter à mieux planifier ma journée. Le message affiché disait : « veuillez patienter, je médite ».'],
    ['Mon pain de mie a pris la direction des opérations', 'Le sac de pain de mie est tombé sur mon sac et a appuyé sur le bouton « snooze ». J’étais en train de sauver la situation, mais le pain avait son propre agenda.'],
  ],
  dramatique: [
    ['Une tragédie domestique sans gravité', 'Tout allait bien jusqu’à ce que l’ampoule du couloir décide de rendre l’âme au moment précis où j’enfilais ma deuxième chaussette. J’ai dû reconstruire ma journée à la lueur d’un téléphone.'],
    ['Le grand naufrage du petit matin', 'Mon réveil, mon café et mon chargeur de téléphone ont décidé de disparaître simultanément. La police locale parle déjà d’une « coïncidence très théâtrale ».'],
    ['L’incident du bouton manquant', 'J’ai passé un temps considérable à chercher le bouton de ma chemise préférée. Il était finalement dans la machine à laver, en train de fonder sa propre famille.'],
    ['Tempête dans un verre d’eau', 'Un courant d’air a refermé la porte, éteint la lumière et fait tomber la liste de courses derrière le radiateur. J’ai dû affronter les éléments pour récupérer mon rendez-vous.'],
  ],
  bureau: [
    ['Une réunion a débordé sur mon temps libre', 'Une réunion prévue pour « faire le point » a duré 52 minutes et s’est terminée par la création d’une autre réunion. Je suis officiellement retenu par la boucle.'],
    ['Le logiciel a dit « veuillez patienter »', 'L’ordinateur du bureau a affiché une roue qui tourne pendant 9 minutes. J’ai attendu, comme demandé, puis j’ai attendu encore. La roue était très persuasive.'],
    ['Mon badge a pris sa pause déjeuner', 'Mon badge d’accès a estimé qu’il était l’heure de manger. Il est resté devant la porte de l’ascenseur pendant que je négociais avec le gardien.'],
    ['On m’a confié une urgence en trois exemplaires', 'Trois personnes différentes m’ont demandé la même chose « pour hier ». J’ai dû choisir laquelle traiter en premier : j’ai choisi la plus polie.'],
  ],
  scolaire: [
    ['Le cahier a choisi la liberté', 'Mon cahier de maths a disparu entre le sac et la cuisine. Il a été aperçu pour la dernière fois en train de prendre le bus sans son cartable.'],
    ['La bibliothèque a fermé plus tôt (dans mon imagination)', 'J’étais persuadé que la bibliothèque fermait à 17 h, alors qu’elle ferme à 18 h. Mon cerveau avait déjà préparé une excuse complète avant que je vérifie.'],
    ['Un contrôle surprise a eu lieu dans ma tête', 'J’ai révisé sérieusement, puis j’ai rêvé que je révisais. Au réveil, mon cerveau a affirmé que la page 12 avait été traitée pendant la nuit.'],
    ['Le bus scolaire avait d’autres projets', 'Le bus m’a dépassé avec une assurance tranquille. J’ai couru, il a accéléré. Nous avons tous les deux nos raisons.'],
  ],
  familial: [
    ['Le repas de famille a commencé plus tôt', 'Personne ne m’avait dit que le déjeuner était avancé à 11 h 30. À 11 h 45, tout le monde parlait déjà de mon absence, ce qui est très efficace.'],
    ['Ma grand-mère a changé l’horaire du rendez-vous', 'Ma grand-mère a déplacé le goûter de 16 h à 15 h « pour que les gâteaux soient encore chauds ». Information transmise par télépathie, visiblement.'],
    ['Le chien a mangé le plan de la journée', 'Le chien n’a pas mangé mes devoirs : il a mangé le papier sur lequel j’avais noté qu’il fallait que je les fasse. Nuance importante.'],
    ['L’ascenseur a fait un détour philosophique', 'L’ascenseur s’est arrêté à tous les étages, sauf au mien. Un voisin m’a dit qu’il cherchait le sens de la vie.'],
  ],
};

export const EXCUSE_STYLES = {
  absurde: 'Absurde mais presque crédible',
  dramatique: 'Très dramatique',
  bureau: 'Bureau',
  scolaire: 'Scolaire',
  familial: 'Familial',
};

export function generateExcuses({ situation = '', style = 'absurde', count = 5, seed } = {}) {
  const rng = makeRng(seed);
  const bank = EXCUSE_BANK[style] || EXCUSE_BANK.absurde;
  const total = Math.max(2, Math.min(8, Math.trunc(Number(count)) || 5));
  const context = cleanText(situation, 'ce contretemps', 100).replace(/[.!?]+$/, '');
  const picked = shuffle(bank, rng).slice(0, Math.min(total, bank.length));
  while (picked.length < total) picked.push(pick(bank, rng));
  return picked.map(([title, detail]) => ({
    title,
    text: `Pour « ${context} » : ${detail}`,
  }));
}

/* ------------------------ Personnalité de mot de passe ------------------- */

const KEYBOARD_ROWS = ['azerty', 'qwerty', '1234567890', '12345', 'password', 'motdepasse', 'admin', 'soleil', 'amour', 'doudou', 'bonjour', 'welcome', 'letmein', 'iloveyou', 'abc123'];
const SYMBOLS = /[^A-Za-z0-9\sÀ-ÿ]/g;

export function analyzePasswordPersonality(password) {
  const value = String(password ?? '');
  if (!value) return null;
  const length = [...value].length;
  const lower = value.toLocaleLowerCase('fr');
  const hasLower = /\p{Ll}/u.test(value);
  const hasUpper = /\p{Lu}/u.test(value);
  const digits = (value.match(/\d/g) || []).length;
  const symbols = (value.match(SYMBOLS) || []).length;
  const spaces = (value.match(/\s/g) || []).length;
  const accents = (value.match(/[À-ÿœŒ]/g) || []).length;
  const classes = [hasLower, hasUpper, digits > 0, symbols > 0, spaces > 0].filter(Boolean).length;
  const uniqueRatio = new Set([...value]).size / Math.max(1, length);
  const repeated = /(.)\1{2,}/u.test(value);
  const sequence = /(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|azert|wxcv)/i.test(value);
  const keyboard = /(azerty|qwerty|zxcv|asdf)/i.test(value);
  const common = KEYBOARD_ROWS.find((item) => lower.includes(item));
  const wordCount = value.trim().split(/\s+/).filter(Boolean).length;

  let archetype = 'L’Équilibré·e discret·ète';
  let emoji = '🧭';
  let description = 'Un mot de passe sans excès : assez de tout, pas trop de quoi que ce soit. Il avance masqué, mais avec méthode.';

  if (length <= 5) {
    archetype = 'Le Minimaliste pressé';
    emoji = '⚡';
    description = 'Pourquoi faire long quand on peut faire court ? Ce mot de passe vit dangereusement et en un seul souffle.';
  } else if (common) {
    archetype = 'L’Optimiste intrépide';
    emoji = '🎈';
    description = 'Il croit que personne ne pensera jamais à « azerty » ou à « 1234 ». Son optimisme est touchant, sa prudence beaucoup moins.';
  } else if (spaces > 0 || (accents > 0 && length >= 10) || wordCount >= 3) {
    archetype = 'Le Poète des phrases secrètes';
    emoji = '✒️';
    description = 'Il écrit des phrases là où les autres écrivent des mots de passe. On dirait une miniature de roman dont on a perdu la couverture.';
  } else if (symbols >= 3) {
    archetype = 'L’Artiste des symboles';
    emoji = '🎨';
    description = 'Ponctuation, crochets, étoiles : ce mot de passe ressemble à une partition d’orchestre. Il faut juste espérer que le clavier suive.';
  } else if (length >= 16 && classes >= 3) {
    archetype = 'Le Gardien de forteresse';
    emoji = '🏰';
    description = 'Long, varié, patient : il ne court pas, il verrouille. Même sa deuxième lettre a un plan de secours.';
  } else if ((keyboard || sequence) && !common) {
    archetype = 'Le Fan de raccourcis';
    emoji = '⌨️';
    description = 'On devine la main qui glisse sur le clavier. Ce mot de passe aime les lignes droites et les chemins déjà tracés.';
  } else if (repeated) {
    archetype = 'Le Champion du copier-coller';
    emoji = '🔁';
    description = 'Répéter, encore répéter : sa devise est « pourquoi changer de lettre quand la précédente fait très bien le travail ? ».';
  } else if (length >= 8 && length <= 12 && digits > 0 && classes >= 2) {
    archetype = 'Le Pragmatique du quotidien';
    emoji = '🧰';
    description = 'Un peu de lettres, un peu de chiffres, pas de chichis : ce mot de passe fait le travail et rentre à l’heure.';
  } else if (digits === 0 && symbols === 0 && length <= 10) {
    archetype = 'L’Ancien Monde tranquille';
    emoji = '📻';
    description = 'Pas de chiffres, pas de symboles : ce mot de passe a grandi avant les règles compliquées et garde une élégance désuète.';
  } else if (classes >= 4 && length >= 12) {
    archetype = 'Le Caméléon méthodique';
    emoji = '🦎';
    description = 'Majuscules, minuscules, chiffres, symboles : il change de peau à chaque caractère et garde toujours un temps d’avance.';
  }

  const traits = [];
  traits.push(`Longueur : ${length} caractère${length > 1 ? 's' : ''}`);
  if (hasUpper && hasLower) traits.push('Majuscules et minuscules se répondent');
  else if (hasUpper) traits.push('Tout en majuscules, pour être bien entendu');
  else if (hasLower) traits.push('Tout en douceur, sans majuscule');
  if (digits === 0) traits.push('Zéro chiffre : il préfère les lettres');
  else if (digits >= 4) traits.push(`${digits} chiffres alignés au garde-à-vous`);
  else traits.push(`${digits} chiffre${digits > 1 ? 's' : ''} pour faire sérieux`);
  if (symbols > 0) traits.push(`${symbols} symbole${symbols > 1 ? 's' : ''} en renfort`);
  if (spaces > 0) traits.push('Contient des espaces : grand luxe');
  if (accents > 0) traits.push('N’a pas peur des accents');
  if (uniqueRatio < 0.5) traits.push('Aime bien répéter ses classiques');
  if (sequence) traits.push('Glisse volontiers sur les suites du clavier');

  return {
    archetype,
    emoji,
    description,
    traits,
    scores: { length, classes, upper: hasUpper, lower: hasLower, digits, symbols, spaces, uniqueRatio, repeated, sequence },
    disclaimer: 'Test de personnalité 100 % humoristique, sans valeur de sécurité. Le mot de passe n’a été ni envoyé, ni enregistré, ni affiché.',
  };
}

/* ------------------------- Faux écran de chargement ---------------------- */

const LOADING_STEPS = {
  retro: ['Initialisation du tube à rayons', 'Chargement des disquettes 1 à 27', 'Calibrage des voyants clignotants', 'Négociation avec le modem', 'Vérification de la barre de progression', 'Préchauffage de l’écran cathodique'],
  futuriste: ['Synchronisation des particules de données', 'Déploiement du noyau quantique', 'Cartographie des couloirs numériques', 'Étalonnage du moteur à photons', 'Compression des dimensions parallèles', 'Ouverture du portail (pour de faux)'],
  cosy: ['Mise à chauffer la bouilloire virtuelle', 'Installation des plaids et des coussins', 'Préparation du chocolat chaud imaginaire', 'Réglage de la luminosité des bougies', 'Sélection d’une musique douce', 'Installation confortable terminée'],
  absurde: ['Réveil des hamsters responsables', 'Distribution des badges aux licornes', 'Traduction du mot « chargement » en 14 langues', 'Vérification que le bouton sert à quelque chose', 'Explication du plan à un pigeon', 'Dernière retouche cosmétique du chaos'],
};

const LOADING_THEMES = {
  retro: { label: 'Rétro', accent: '#ffd02e', background: '#15130f', text: '#fff7d4' },
  futuriste: { label: 'Futuriste', accent: '#58f5ff', background: '#07152b', text: '#e6fbff' },
  cosy: { label: 'Cosy', accent: '#ffb86b', background: '#2b1c16', text: '#fff1e2' },
  absurde: { label: 'Absurde', accent: '#b6ff5c', background: '#1c1030', text: '#f7edff' },
};

export function generateLoadingConfig({ title = 'Chargement en cours', theme = 'absurde', stepMs = 520, seed } = {}) {
  const rng = makeRng(seed);
  const palette = LOADING_THEMES[theme] || LOADING_THEMES.absurde;
  const steps = shuffle(LOADING_STEPS[theme] || LOADING_STEPS.absurde, rng);
  const label = cleanText(title, 'Chargement en cours', 48);
  return {
    title: label,
    theme,
    themeLabel: palette.label,
    accent: palette.accent,
    background: palette.background,
    text: palette.text,
    stepMs: Math.max(120, Math.min(1500, Math.trunc(Number(stepMs)) || 520)),
    steps,
  };
}

/** Construit un fichier HTML autonome avec un faux écran de chargement. */
export function buildFakeLoadingHTML(config) {
  const safe = {
    title: cleanText(config?.title, 'Chargement en cours', 48),
    accent: /^#[0-9a-f]{6}$/i.test(config?.accent || '') ? config.accent : '#b6ff5c',
    background: /^#[0-9a-f]{6}$/i.test(config?.background || '') ? config.background : '#1c1030',
    text: /^#[0-9a-f]{6}$/i.test(config?.text || '') ? config.text : '#f7edff',
    stepMs: Math.max(120, Math.min(1500, Math.trunc(Number(config?.stepMs)) || 520)),
    steps: Array.isArray(config?.steps) && config.steps.length ? config.steps.map((step) => cleanText(step, 'Étape', 80)) : ['Chargement…'],
  };
  const stepsJson = JSON.stringify(safe.steps).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(safe.title)} — écran de chargement fictif</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: ${safe.background}; color: ${safe.text}; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
  .card { width: min(560px, 100%); padding: 30px 26px; border: 2px solid ${safe.text}; border-radius: 20px; background: rgba(0,0,0,.22); box-shadow: 8px 8px 0 ${safe.accent}; }
  .stamp { display: inline-block; margin-bottom: 16px; padding: 4px 10px; border-radius: 999px; background: ${safe.accent}; color: #111; font-size: 11px; font-weight: 900; letter-spacing: .09em; text-transform: uppercase; }
  h1 { margin: 0 0 18px; font-size: clamp(1.45rem, 4vw, 2rem); line-height: 1.15; }
  .bar { height: 16px; border: 2px solid ${safe.text}; border-radius: 999px; overflow: hidden; background: rgba(255,255,255,.08); }
  .fill { height: 100%; width: 0%; border-radius: 999px; background: ${safe.accent}; transition: width .18s linear; }
  .row { display: flex; justify-content: space-between; gap: 12px; margin-top: 10px; font-size: 13px; font-weight: 700; }
  .status { margin: 16px 0 22px; min-height: 2.8em; font-size: 14px; line-height: 1.5; opacity: .95; }
  button { padding: 10px 16px; border: 2px solid ${safe.text}; border-radius: 999px; background: ${safe.accent}; color: #111; font: inherit; font-weight: 800; cursor: pointer; box-shadow: 3px 3px 0 ${safe.text}; }
  button:hover { transform: translate(-1px, -1px); box-shadow: 4px 4px 0 ${safe.text}; }
  .note { margin-top: 18px; font-size: 12px; opacity: .72; line-height: 1.5; }
</style>
</head>
<body>
  <main class="card">
    <span class="stamp">Écran fictif · aucune opération réelle</span>
    <h1>${escapeHtml(safe.title)}</h1>
    <div class="bar" aria-hidden="true"><div class="fill" id="fill"></div></div>
    <div class="row"><span id="status" role="status" aria-live="polite">Initialisation…</span><strong id="percent">0 %</strong></div>
    <p class="note">Cette animation est une blague. Rien n’est réellement chargé ou installé.</p>
    <button type="button" id="close">Fermer l’écran fictif</button>
  </main>
<script>
  (function () {
    var steps = ${stepsJson};
    var stepMs = ${safe.stepMs};
    var fill = document.getElementById('fill');
    var status = document.getElementById('status');
    var percent = document.getElementById('percent');
    var close = document.getElementById('close');
    var progress = 0;
    var index = 0;
    var timer = setInterval(function () {
      progress = Math.min(100, progress + 2 + Math.random() * 5);
      fill.style.width = progress.toFixed(0) + '%';
      percent.textContent = Math.round(progress) + ' %';
      if (progress >= 100) {
        clearInterval(timer);
        status.textContent = 'Terminé pour de faux. Vous pouvez reprendre une activité réelle.';
        return;
      }
      var next = Math.floor((progress / 100) * steps.length);
      if (next !== index && steps[next]) {
        index = next;
        status.textContent = steps[index];
      } else if (progress < 8) {
        status.textContent = steps[0];
      }
    }, stepMs);
    close.addEventListener('click', function () {
      clearInterval(timer);
      document.body.innerHTML = '<p style="font-family:system-ui,sans-serif;color:${safe.text};text-align:center;padding:24px">Écran fictif fermé. Rien ne s’est passé, et c’est très bien ainsi.</p>';
    });
  })();
</script>
</body>
</html>`;
}

/* ---------------------------- Boutons inutiles --------------------------- */

const USELESS_BUTTON_BANK = {
  bureau: [
    ['Bouton pour agrandir la goutte d’eau', '💧', 'La goutte d’eau est maintenant 4 % plus impressionnante. Aucun rapport n’a été rédigé.'],
    ['Bouton qui compte les pauses café', '☕', 'Compteur : 1. Le compteur précédent comptait déjà celle de 10 h, mais il a été réinitialisé par un mauvais clic.'],
    ['Bouton « Réunifier les trombones »', '📎', 'Les trombones sont désormais d’accord sur le principe, sans accord formel signé.'],
    ['Bouton pour déplacer la virgule', '🔤', 'La virgule a été déplacée de trois millimètres vers la droite. Personne ne l’a remarqué.'],
    ['Bouton qui valide sans valider', '✅', 'Validation effectuée. Objet validé : le bouton lui-même. Circulez, il n’y a rien à valider.'],
    ['Bouton d’urgence pour urgence inexistante', '🚨', 'Aucune urgence détectée. Le bouton a appuyé sur le bouton pour se rassurer.'],
  ],
  cuisine: [
    ['Bouton pour mélanger le vide', '🥄', 'Le vide est parfaitement mélangé : texture lisse, aucune grume.'],
    ['Bouton qui refroidit la soupe trop chaude', '🍲', 'La soupe a perdu 0,3 degré. Il faudra souffler, comme avant.'],
    ['Bouton « Ajouter du sel » (sans sel)', '🧂', 'Une pincée de rien a été ajoutée. Le goût est identique, le geste est satisfaisant.'],
    ['Bouton pour retourner la crêpe à distance', '🥞', 'La crêpe a atterri quelque part entre le plafond et l’idée.'],
    ['Bouton qui vérifie si l’eau est mouillée', '🚰', 'Résultat : oui, très. Deuxième vérification en cours pour confirmer.'],
  ],
  internet: [
    ['Bouton pour recharger la page des années 2000', '💾', 'Veuillez patienter 3 minutes 30 pendant que le modem chante sa chanson.'],
    ['Bouton pour liker le néant', '👍', 'Le néant a reçu 1 mention J’aime. Il ne vous répondra pas, il est très occupé.'],
    ['Bouton « Envoyer le brouillon imaginaire »', '✉️', 'Message envoyé à personne. Objet : « Re : rien ». Aucune pièce jointe oubliée.'],
    ['Bouton qui coupe le Wi-Fi du voisin imaginaire', '📡', 'Le voisin imaginaire est mécontent. Il a imaginé une plainte imaginaire.'],
    ['Bouton pour mettre un cookie dans le cloud', '🍪', 'Le cookie a été synchronisé avec un nuage. Le nuage l’a mangé.'],
  ],
  spatial: [
    ['Bouton pour décoller la chaise de bureau', '🚀', 'Décollage réussi. Altitude atteinte : 2 centimètres.'],
    ['Bouton « Ouvrir le sas vers la cuisine »', '🛸', 'Le sas donne sur le frigo. La gravité est toujours active, hélas.'],
    ['Bouton pour déclencher une pluie d’étoiles en plastique', '✨', 'Les étoiles en plastique sont tombées. Il faudra les ramasser.'],
    ['Bouton de gravité zéro pour la tasse', '🪐', 'La tasse a refusé de coopérer et est restée sur le bureau.'],
  ],
  absurde: [
    ['Bouton qui appelle un canard imaginaire', '🦆', 'Le canard est en ligne. Il ne parle pas, mais il écoute très fort.'],
    ['Bouton pour remettre les pendules à l’heure des Paques', '🐣', 'Toutes les horloges affichent maintenant « bientôt ».'],
    ['Bouton qui transforme le silence en silence', '🤫', 'Transformation réussie : le silence est 12 % plus silencieux.'],
    ['Bouton pour plier une idée en deux', '💡', 'L’idée est pliée. Elle tient maintenant dans une poche de chemise.'],
    ['Bouton de secours pour bouton en panne', '🛠️', 'Le bouton de secours fonctionne, mais il ne sert à rien non plus.'],
  ],
};

export const USELESS_THEMES = { bureau: 'Bureau', cuisine: 'Cuisine', internet: 'Internet', spatial: 'Espace', absurde: 'Absurde' };

export function generateUselessButtons({ theme = 'bureau', count = 6, seed } = {}) {
  const rng = makeRng(seed);
  const bank = USELESS_BUTTON_BANK[theme] || USELESS_BUTTON_BANK.bureau;
  const total = Math.max(2, Math.min(8, Math.trunc(Number(count)) || 6));
  const picked = shuffle(bank, rng).slice(0, Math.min(total, bank.length));
  let guard = 0;
  while (picked.length < total && guard < 30) {
    const candidate = pick(bank, rng);
    if (!picked.some((item) => item[0] === candidate[0])) picked.push(candidate);
    guard += 1;
  }
  return picked.map(([label, emoji, message], index) => ({ id: index + 1, label: `Bouton n°${index + 1}`, text: label, emoji, message }));
}

export function buildUselessButtonsHTML(buttons, title = 'Boutons inutiles — 100 % fictifs') {
  const safeTitle = cleanText(title, 'Boutons inutiles', 70);
  const items = (buttons || []).map((button) => ({
    emoji: cleanText(button.emoji, '🔘', 4),
    label: cleanText(button.text, 'Bouton inutile', 70),
    message: cleanText(button.message, 'Rien ne s’est passé.', 180),
  }));
  const data = JSON.stringify(items).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(safeTitle)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; padding: 28px 18px; background: #f4f1e9; color: #111; font-family: system-ui, -apple-system, sans-serif; }
  main { width: min(900px, 100%); margin: 0 auto; padding: 24px; border: 2px solid #111; border-radius: 20px; background: #fff; box-shadow: 7px 7px 0 #111; }
  h1 { margin: 0 0 8px; font-size: clamp(1.4rem, 4vw, 2rem); }
  .stamp { display: inline-block; margin-bottom: 16px; padding: 4px 10px; border-radius: 999px; background: #ffd02e; font-size: 11px; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
  button { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 14px; border: 2px solid #111; border-radius: 14px; background: #fff; color: #111; font: inherit; font-weight: 800; text-align: left; cursor: pointer; box-shadow: 3px 3px 0 #111; }
  button:hover { background: #ffd02e; transform: translate(-1px, -1px); }
  button:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111; }
  button span:first-child { font-size: 26px; line-height: 1; }
  .message { margin-top: 16px; padding: 14px 16px; min-height: 3.5em; border: 2px dashed #111; border-radius: 14px; background: #f4f1e9; font-weight: 650; line-height: 1.5; }
</style>
</head>
<body>
  <main>
    <span class="stamp">Fictif · aucun bouton ne fait quoi que ce soit d’utile</span>
    <h1>${escapeHtml(safeTitle)}</h1>
    <div class="grid" id="grid"></div>
    <div class="message" id="message" role="status" aria-live="polite">Cliquez sur un bouton pour ne rien faire, mais avec style.</div>
  </main>
<script>
  (function () {
    var buttons = ${data};
    var grid = document.getElementById('grid');
    var message = document.getElementById('message');
    buttons.forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      var emoji = document.createElement('span');
      emoji.textContent = item.emoji;
      var label = document.createElement('span');
      label.textContent = item.label;
      button.appendChild(emoji);
      button.appendChild(label);
      button.addEventListener('click', function () {
        message.textContent = item.emoji + ' ' + item.message + ' (Pour de faux, évidemment.)';
      });
      grid.appendChild(button);
    });
  })();
</script>
</body>
</html>`;
}

/* ---------------------------- Chaos Internet ----------------------------- */

const CHAOS_HEADLINES = [
  'Le Wi-Fi mondial passe en mode « économiseur de batterie »',
  'Un influenceur déclare la guerre à une plante verte',
  'Les notifications se mettent en grève et réclament des vacances',
  'Un fichier ZIP refuse de s’ouvrir avant d’avoir été complimenté',
  'Le bouton « Annuler » annonce qu’il a changé d’avis',
  'Une mise à jour obligatoire demande 47 minutes et une histoire du soir',
  'Le cloud prévient qu’il pleuvra des pièces jointes demain matin',
  'Les mots de passe oubliés créent une association de soutien',
];
const CHAOS_EVENTS = [
  ['📡', 'Le routeur du quartier diffuse désormais une odeur de pain chaud', 'Les experts recommandent de ne pas ouvrir le four tant que la barre de progression n’est pas verte.'],
  ['🦆', 'Un canard est nommé ministre de la Modération', 'Son premier décret : « restez courtois, ou je mords ».'],
  ['🔔', 'Toutes les notifications de la planète sont reportées à demain 9 h 12', 'Sauf une, qui tient absolument à vous rappeler quelque chose d’inutile.'],
  ['📎', 'Les trombones réclament un jour férié', 'La négociation est bloquée sur la couleur du ruban adhésif.'],
  ['📎', 'Le bouton « Télécharger » se prend pour une P.J. de 12 Mo', 'Il affirme être « presque arrivé » depuis 45 minutes.'],
  ['☁️', 'Le nuage annonce une pluie de mises à jour', 'Prévisions : 80 % de chances de redémarrage, 20 % de chances que ça attende minuit.'],
  ['🐌', 'Le haut débit passe au forfait escargot illimité', 'Débit annoncé : « un fichier par saison ». Les escargots démentent toute précipitation.'],
  ['🔒', 'Un mot de passe oublié refait surface et demande des excuses', 'Il souhaite qu’on lui ajoute enfin une majuscule.'],
  ['📱', 'Le mode avion est activé par erreur dans tout l’hémisphère', 'Les voyageurs sont priés de ne pas atterrir avant la fin de la publicité.'],
  ['🧦', 'Une chaussette gagne un procès contre la machine à laver', 'La machine a été condamnée à rendre les 14 autres chaussettes orphelines.'],
  ['🍕', 'La pizza du vendredi soir est déclarée patrimoine mondial', 'Les anchois demandent un second tour.'],
  ['📧', '« Cordialement » est en rupture de stock', 'Les e-mails doivent désormais se terminer par « à peu près » ou « bonne chance ».'],
];
const CHAOS_THEMES = {
  internet: 'Internet',
  bureau: 'Bureau',
  cuisine: 'Cuisine',
  maison: 'Maison',
  absurde: 'Absurde',
};

export function generateChaosWave({ theme = 'absurde', town = '', count = 4, seed } = {}) {
  const rng = makeRng(seed);
  const place = cleanText(town, 'Boussole-sur-Data', 30);
  const themeLabel = CHAOS_THEMES[theme] || CHAOS_THEMES.absurde;
  const total = Math.max(2, Math.min(6, Math.trunc(Number(count)) || 4));
  const headlines = shuffle(CHAOS_HEADLINES, rng);
  const events = shuffle(CHAOS_EVENTS, rng).slice(0, total).map(([icon, title, detail]) => ({
    icon,
    title: title.replace('la planète', place),
    detail: detail.replace('la planète', place),
  }));
  const suffix = theme === 'bureau' ? ' (l’imprimante a demandé à être citée)' : theme === 'cuisine' ? ' (recette non certifiée)' : theme === 'maison' ? ' (le canapé confirme)' : theme === 'internet' ? ' (source : un onglet ouvert par erreur)' : '';
  return {
    headline: `${headlines[0]}${suffix}`,
    place,
    themeLabel,
    events,
    verdict: 'Fiabilité : 0 %. Divertissement : 100 %. Tout est inventé localement.',
  };
}

/* ------------------------ Petites aides de mise en forme ---------------- */

export function formatSearchHistoryText(theme, queries) {
  return [`Historique de recherche FICTIF — thème : ${cleanText(theme, 'canard', 32)}`, '', ...queries.map((query, index) => `${index + 1}. ${query}`), '', 'À coller nulle part : tout est inventé pour rire.'].join('\n');
}

export function formatDramaText(drama) {
  return [
    `FICTION — ${drama.platformLabel}`,
    drama.title,
    '',
    ...drama.posts.map((post) => `${post.author} (${post.time}, ${post.likes} mentions J’aime)\n${post.text}`),
    '',
    drama.disclaimer,
  ].join('\n\n');
}

export function formatBrowserHistoryText(entries) {
  return [
    'Historique de navigation 100 % FICTIF',
    '',
    ...entries.map((entry) => `${entry.date} ${entry.time} — ${entry.title}\n${entry.url}`),
    '',
    'Ces pages n’existent pas et n’ont jamais été visitées.',
  ].join('\n');
}
