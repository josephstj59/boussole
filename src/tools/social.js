import './social.css';
import { secureRandomInt, secureShuffle } from '../lib/calc.js';
import {
  icon, fmtFlex, copyText, copyButton, escapeHtml, showToast,
} from '../lib/ui.js';
import {
  textTool, generatorTool, downloadBlob, loadImage,
} from '../lib/toolkit.js';

/* ------------------------------- Utilitaires ----------------------------- */

const pick = (items) => items[secureRandomInt(items.length)];
const shuffle = (items) => secureShuffle(items, secureRandomInt);
const cap = (text) => (text ? text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1) : '');
const quote = (text) => `« ${text} »`;
const cleanSubject = (value) => String(value || '').trim() || 'votre sujet';

const SOCIAL_STOPWORDS = new Set('le la les de des du un une et est dans pour que qui avec pas plus sur au aux ce cette sont vous nous je il elle se ne en tres mais ou comme etre avoir fait aussi leur leurs votre notre mon ma mes ton ta tes ses son sa the and for with this that from your you are was have not'.split(/\s+/));

function normalizeWords(text) {
  return (String(text || '').toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || [])
    .filter((word) => word.length >= 3 && !SOCIAL_STOPWORDS.has(word) && !/^\d+$/.test(word));
}

const HASHTAG_FAMILIES = [
  { words: ['voyage', 'van', 'roadtrip', 'bretagne', 'montagne', 'mer', 'plage', 'camping', 'randonnee', 'randonnée', 'evasion', 'évasion'], tags: ['#voyage', '#evasion', '#roadtrip', '#pleinair'] },
  { words: ['cuisine', 'recette', 'repas', 'food', 'gateau', 'gâteau', 'pain', 'cafe', 'café', 'restaurant'], tags: ['#cuisine', '#recette', '#food', '#faitmaison'] },
  { words: ['photo', 'photographie', 'image', 'couleur', 'design', 'art', 'creation', 'création'], tags: ['#photographie', '#creation', '#inspiration', '#design'] },
  { words: ['sport', 'course', 'yoga', 'fitness', 'velo', 'vélo', 'rando', 'muscu', 'natation'], tags: ['#sport', '#mouvement', '#bienetre', '#motivation'] },
  { words: ['lecture', 'livre', 'roman', 'lectures', 'histoire', 'poesie', 'poésie'], tags: ['#lecture', '#livre', '#culture', '#passionlecture'] },
  { words: ['musique', 'concert', 'guitare', 'piano', 'chanson', 'playlist'], tags: ['#musique', '#playlist', '#concert', '#inspiration'] },
  { words: ['nature', 'jardin', 'plante', 'fleur', 'foret', 'forêt', 'ecologie', 'écologie'], tags: ['#nature', '#jardin', '#ecologie', '#pleinair'] },
  { words: ['travail', 'bureau', 'projet', 'entrepreneur', 'business', 'productivite', 'productivité'], tags: ['#travail', '#projet', '#organisation', '#productivite'] },
  { words: ['mode', 'style', 'vetement', 'vêtement', 'beaute', 'beauté', 'maquillage'], tags: ['#style', '#mode', '#inspiration', '#beaute'] },
  { words: ['enfant', 'famille', 'parent', 'bebe', 'bébé', 'activite', 'activité'], tags: ['#famille', '#enfants', '#activites', '#momlife'] },
];

function buildHashtags(text, limit = 12) {
  const tokens = normalizeWords(text);
  const counts = new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([word]) => word);
  const tags = [];
  for (const word of ranked.slice(0, 6)) tags.push(`#${word}`);
  if (ranked.length >= 2) tags.push(`#${ranked[0]}${cap(ranked[1])}`);
  for (const family of HASHTAG_FAMILIES) {
    if (family.words.some((word) => tokens.includes(word))) tags.push(...family.tags);
  }
  if (!tags.length) return [];
  return [...new Set(tags)].slice(0, limit);
}

function hashtagLine(text, limit = 5) {
  return buildHashtags(text, limit).join(' ');
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCanvas(canvas, filename) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('Impossible de créer l’image.');
        resolve(false);
        return;
      }
      downloadBlob(filename, blob);
      showToast('Image téléchargée');
      resolve(true);
    }, 'image/png');
  });
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/* ============================ Générateur de hashtags ===================== */

const generateurHashtags = textTool({
  id: 'generateur-hashtags',
  title: 'Générateur de hashtags',
  category: 'Réseaux sociaux & contenu',
  icon: 'Hash',
  accent: 'blue',
  description: 'Trouvez des hashtags pertinents à partir d’un sujet ou d’un texte court.',
  keywords: ['hashtags', 'hashtag', 'instagram', 'tiktok', 'réseaux sociaux', 'visibilité', 'publication', 'mots-clés'],
  inputLabel: 'Sujet ou texte de votre publication',
  defaultValue: 'Voyage en Bretagne en van avec des amis, entre océan et petites routes.',
  outputLabel: 'Hashtags proposés',
  downloadExt: '.txt',
  run(input) {
    if (!input.trim()) return '';
    const tags = buildHashtags(input, 14);
    if (!tags.length) {
      return { output: '', note: 'Ajoutez quelques mots précis (lieu, activité, thème) pour obtenir des hashtags.' };
    }
    return {
      output: tags.join(' '),
      note: `${tags.length} hashtags construits à partir de votre texte. Vérifiez qu’ils correspondent au contenu et aux règles de la plateforme.`,
    };
  },
});

/* =========================== Légendes Instagram ========================== */

const generateurLegende = generatorTool({
  id: 'generateur-legende-instagram',
  title: 'Générateur de légende Instagram',
  category: 'Réseaux sociaux & contenu',
  icon: 'Camera',
  accent: 'red',
  description: 'Obtenez plusieurs légendes prêtes à adapter pour une publication Instagram.',
  keywords: ['instagram', 'légende', 'legende', 'caption', 'publication', 'post', 'réseaux sociaux', 'storytelling'],
  fields: [
    { id: 'subject', label: 'Sujet de la publication', type: 'text', default: 'une balade au bord de la mer', wide: true },
    { id: 'tone', label: 'Ton', type: 'select', default: 'authentique', options: [{ value: 'authentique', label: 'Authentique' }, { value: 'inspirant', label: 'Inspirant' }, { value: 'drolement', label: 'Drôle' }, { value: 'minimaliste', label: 'Minimaliste' }] },
  ],
  buttonLabel: 'Proposer des légendes',
  resultLabel: 'Légendes proposées',
  display: 'text',
  note: 'Textes générés localement à partir de modèles. Ajoutez vos détails, votre voix et vérifiez les hashtags avant publication.',
  generate(values) {
    const subject = cleanSubject(values.subject);
    const tags = hashtagLine(subject, 5);
    const variants = {
      authentique: [
        `Retour sur ${quote(subject)}. Ce que j’ai aimé, ce que j’ai appris, ce que je referais. Et vous, quelle est votre dernière parenthèse ? 💬`,
        `Il n’y a pas de grande aventure sans un petit détour. Aujourd’hui : ${quote(subject)}.`,
        `Je garde cette journée en mémoire : ${quote(subject)}. Parfois, le meilleur est juste là, sans prévenir. ✨`,
        `On a fait ${quote(subject)}. Pas de filtre, juste un bon moment et l’envie de le partager.`,
      ],
      inspirant: [
        `Et si on s’accordait un instant pour ${quote(subject)} ? Respirer, regarder, avancer. 🌿`,
        `Les plus beaux souvenirs commencent souvent par une décision simple : ${quote(subject)}.`,
        `Aujourd’hui, je choisis ${quote(subject)}. Demain, une nouvelle page. ✨`,
        `Rappel doux : ${quote(subject)} n’a pas besoin d’être parfait pour être précieux.`,
      ],
      drolement: [
        `POV : tu voulais juste ${quote(subject)}… et maintenant tu as 47 photos et zéro place dans ton téléphone. 😅`,
        `Moi, expliquer ${quote(subject)} : « c’est une longue histoire ». La réalité : 12 minutes et beaucoup de café. ☕`,
        `${quote(subject)} : officiellement une bonne idée. Officieusement, mes jambes ne sont pas d’accord.`,
        `Je suis venu(e) pour ${quote(subject)}. Je repars avec des souvenirs, du sable dans les chaussures et une playlist.`,
      ],
      minimaliste: [
        `${quote(subject)}.`,
        `Un moment. Une image. ${quote(subject)}.`,
        `Rien de plus à ajouter. ${quote(subject)}.`,
        `Aujourd’hui : ${quote(subject)}.`,
      ],
    };
    const lines = variants[values.tone] || variants.authentique;
    return {
      value: lines.map((line, index) => `${index + 1}. ${line}${tags ? `\n${tags}` : ''}`).join('\n\n'),
      sub: `${lines.length} propositions · ${values.tone}`,
      copy: lines.map((line) => `${line}${tags ? `\n${tags}` : ''}`).join('\n\n'),
    };
  },
});

/* ================================ Générateur de bio ====================== */

const generateurBio = generatorTool({
  id: 'generateur-bio',
  title: 'Générateur de bio',
  category: 'Réseaux sociaux & contenu',
  icon: 'UserRound',
  accent: 'yellow',
  description: 'Écrivez une bio courte et claire pour vos profils sociaux.',
  keywords: ['bio', 'biographie', 'profil', 'instagram', 'tiktok', 'linkedin', 'présentation', 'réseaux sociaux'],
  fields: [
    { id: 'name', label: 'Prénom ou pseudo', type: 'text', default: 'Camille' },
    { id: 'job', label: 'Métier ou activité', type: 'text', default: 'créatrice de contenu' },
    { id: 'passions', label: 'Passions', type: 'text', default: 'voyages, photo et cuisine', wide: true },
    { id: 'tone', label: 'Style', type: 'select', default: 'pro', options: [{ value: 'pro', label: 'Professionnel' }, { value: 'decontracte', label: 'Décontracté' }, { value: 'creatif', label: 'Créatif' }] },
  ],
  buttonLabel: 'Proposer des bios',
  resultLabel: 'Bios proposées',
  display: 'text',
  note: 'Vérifiez la longueur autorisée par la plateforme et évitez de partager des informations trop personnelles.',
  generate(values) {
    const name = String(values.name || '').trim() || 'Votre prénom';
    const job = String(values.job || '').trim() || 'votre activité';
    const passions = String(values.passions || '').trim() || 'vos passions';
    const bios = values.tone === 'decontracte'
      ? [
          `${name} · ${job}\n${passions} · café et bonnes idées`,
          `${name} ✨\n${job} le jour, ${passions} dès que possible.`,
          `${name} | ${job}\nToujours partant(e) pour ${passions}.`,
          `${name}\n${job}. ${cap(passions)}. Et beaucoup de curiosité.`,
        ]
      : values.tone === 'creatif'
        ? [
            `${name} — ${job}\nJe raconte ${passions} avec des mots, des images et un peu d’imagination.`,
            `${name} · ${job}\nCuriosité : ${passions}.`,
            `${name} ✦\n${job}. ${cap(passions)}. Le reste se découvre ici.`,
            `${name}\nDes idées, des images, ${passions}.`,
          ]
        : [
            `${name} — ${job}\n${cap(passions)}.`,
            `${name} · ${job}\nJe partage des ressources et des idées autour de ${passions}.`,
            `${name}\n${job} | ${cap(passions)}\nOuvert(e) aux collaborations.`,
            `${name} — ${job}\n${cap(passions)}. Toujours curieux(se) d’apprendre.`,
          ];
    return {
      value: bios.map((bio, index) => `${index + 1}. ${bio}\n(${bio.length} caractères)`).join('\n\n'),
      sub: `${bios.length} propositions · style ${values.tone}`,
      copy: bios.join('\n\n'),
    };
  },
});

/* ========================== Descriptions TikTok ========================== */

const generateurTiktok = generatorTool({
  id: 'generateur-description-tiktok',
  title: 'Générateur de description TikTok',
  category: 'Réseaux sociaux & contenu',
  icon: 'Music2',
  accent: 'ink',
  description: 'Trouvez une accroche courte et des hashtags pour une vidéo TikTok.',
  keywords: ['tiktok', 'description', 'légende', 'video', 'vidéo', 'accroche', 'hashtags', 'réseaux sociaux'],
  fields: [
    { id: 'subject', label: 'Sujet de la vidéo', type: 'text', default: 'trois astuces pour mieux s’organiser le matin', wide: true },
    { id: 'tone', label: 'Ton', type: 'select', default: 'curieux', options: [{ value: 'curieux', label: 'Curieux' }, { value: 'direct', label: 'Direct' }, { value: 'drolement', label: 'Drôle' }] },
  ],
  buttonLabel: 'Proposer des descriptions',
  resultLabel: 'Descriptions proposées',
  display: 'text',
  note: 'Adaptez les promesses au contenu réel de la vidéo et vérifiez les tendances au moment de publier.',
  generate(values) {
    const subject = cleanSubject(values.subject);
    const tags = hashtagLine(subject, 5);
    const variants = values.tone === 'direct'
      ? [
          `${cap(subject)}. En 30 secondes, voici l’essentiel. 👇`,
          `Tu veux ${subject} ? Commence par ces trois points.`,
          `La méthode simple pour ${subject}. Enregistre pour plus tard. ✅`,
          `Arrête de chercher : ${subject}, expliqué sans détour.`,
        ]
      : values.tone === 'drolement'
        ? [
            `POV : tu essaies ${subject} et tu comprends enfin pourquoi tout le monde en parle. 😅`,
            `Moi, ${subject} : « je gère ». La réalité : je regarde ce tuto une deuxième fois.`,
            `Personne ne m’avait prévenu(e) pour ${subject}. Maintenant, je préviens tout le monde.`,
            `Si ${subject} était un sport, je serais déjà en train de m’échauffer.`,
          ]
        : [
            `Tu ne verras plus ${subject} de la même façon 👀 Regarde jusqu’à la fin.`,
            `3 choses à savoir sur ${subject} (la dernière est surprenante).`,
            `POV : tu découvres ${subject} pour la première fois. 😍`,
            `Enregistre ce post : ${subject}, expliqué simplement. ✅`,
          ];
    return {
      value: variants.map((line, index) => `${index + 1}. ${line}${tags ? `\n${tags}` : ''}`).join('\n\n'),
      sub: `${variants.length} propositions · ${values.tone}`,
      copy: variants.map((line) => `${line}${tags ? `\n${tags}` : ''}`).join('\n\n'),
    };
  },
});

/* =========================== Titres YouTube ============================== */

const generateurTitres = generatorTool({
  id: 'generateur-titres-youtube',
  title: 'Générateur de titres YouTube',
  category: 'Réseaux sociaux & contenu',
  icon: 'Video',
  accent: 'red',
  description: 'Trouvez des titres clairs et accrocheurs pour vos vidéos YouTube.',
  keywords: ['youtube', 'titre', 'titres', 'video', 'vidéo', 'accroche', 'miniature', 'chaîne'],
  fields: [
    { id: 'subject', label: 'Sujet de la vidéo', type: 'text', default: 'apprendre à faire du pain maison', wide: true },
    { id: 'angle', label: 'Angle', type: 'select', default: 'guide', options: [{ value: 'guide', label: 'Guide pratique' }, { value: 'curiosite', label: 'Curiosité' }, { value: 'test', label: 'Test / expérience' }] },
  ],
  buttonLabel: 'Proposer des titres',
  resultLabel: 'Titres proposés',
  display: 'text',
  note: 'Un bon titre tient souvent en moins de 60 caractères. Vérifiez qu’il correspond exactement au contenu de la vidéo.',
  generate(values) {
    const subject = cleanSubject(values.subject);
    const titles = values.angle === 'test'
      ? [
          `J’ai testé ${subject} pendant 30 jours : le résultat`,
          `${cap(subject)} : mon test honnête (avec les ratés)`,
          `Est-ce que ${subject} marche vraiment ? J’ai essayé`,
          `Le vrai coût de ${subject} : ce que personne ne dit`,
          `J’ai suivi ${subject} à la lettre : voici ce qui s’est passé`,
          `${cap(subject)} : avant / après`,
          `On m’a dit que ${subject} était facile. J’ai vérifié.`,
          `3 erreurs que j’ai faites avec ${subject}`,
          `${cap(subject)} : ce que j’aurais aimé savoir avant`,
          `Le test complet de ${subject} en 5 minutes`,
        ]
      : values.angle === 'curiosite'
        ? [
            `Pourquoi ${subject} change tout (et personne n’en parle)`,
            `5 choses surprenantes sur ${subject}`,
            `${cap(subject)} : la vérité derrière la tendance`,
            `Ce que ${subject} révèle de nous`,
            `La question que tout le monde se pose sur ${subject}`,
            `${cap(subject)} : mythe ou réalité ?`,
            `J’ai cherché la réponse à cette question sur ${subject}`,
            `Le détail qui change tout dans ${subject}`,
            `${cap(subject)} : ce que les débutants ignorent`,
            `Pourquoi on adore ${subject} (même quand ça rate)`,
          ]
        : [
            `${cap(subject)} : le guide complet pour débuter`,
            `${cap(subject)} en 5 étapes simples`,
            `Par où commencer avec ${subject} ?`,
            `${cap(subject)} : les bases à connaître`,
            `Le guide ${subject} que j’aurais aimé trouver`,
            `${cap(subject)} sans matériel compliqué`,
            `Comment réussir ${subject} à tous les coups`,
            `${cap(subject)} : 7 conseils pratiques`,
            `Débutant : ${subject} expliqué simplement`,
            `${cap(subject)} : la méthode pas à pas`,
          ];
    return {
      value: titles.map((title, index) => `${index + 1}. ${title}`).join('\n'),
      sub: `${titles.length} titres · angle ${values.angle}`,
      copy: titles.join('\n'),
    };
  },
});

/* =========================== Idées de vidéos ============================= */

const VIDEO_IDEAS = {
  tuto: ['Un tuto de 3 minutes pour une compétence utile', 'Les erreurs de débutant à éviter', 'Un pas à pas filmé en gros plan', 'Le matériel indispensable (et celui qui ne sert à rien)', 'Une version courte pour les réseaux', 'Un avant/après commenté', 'Les questions les plus posées, avec réponses', 'Un défi simple à reproduire chez soi', 'Une routine à tester pendant 7 jours', 'Les astuces que vous auriez aimé connaître plus tôt'],
  vlog: ['Une journée sans téléphone', 'Le trajet du matin, filmé autrement', 'Ce que je mange en une semaine', 'Une sortie à petit budget', 'Les coulisses d’un projet', 'Un week-end improvisé', 'Ma routine du soir', 'Un lieu que personne ne connaît', 'Une journée avec un proche', 'Le bilan d’un mois'],
  liste: ['5 outils qui simplifient le quotidien', '7 idées reçues à oublier', 'Les 10 films à voir cet automne', '3 habitudes qui changent la journée', 'Les meilleures adresses près de chez moi', '5 recettes avec trois ingrédients', 'Les podcasts à écouter en marchant', 'Les applications vraiment utiles', 'Les livres qui m’ont marqué', 'Les petites joies du quotidien'],
  defi: ['30 jours sans sucre ajouté', 'Une semaine à pied', '10 000 pas par jour', 'Un mois sans acheter de vêtements', 'Apprendre une nouvelle compétence en 7 jours', 'Cuisiner tous les repas pendant une semaine', 'Se lever une heure plus tôt', 'Un jour sans écran', 'Écrire 500 mots par jour', 'Tester une routine de sport de 15 minutes'],
  court: ['Une astuce en 15 secondes', 'Un avant/après en 20 secondes', 'Une question à poser à ses amis', 'Un micro-tuto sans parole', 'Un moment satisfaisant à filmer', 'Une erreur courante en 10 secondes', 'Un objet du quotidien détourné', 'Une recette express', 'Un conseil en une phrase', 'Un défi à reproduire'],
};

const generateurIdeesVideos = generatorTool({
  id: 'generateur-idees-videos',
  title: 'Générateur d’idées de vidéos',
  category: 'Réseaux sociaux & contenu',
  icon: 'Clapperboard',
  accent: 'blue',
  description: 'Trouvez dix idées de vidéos adaptées à votre thème et à votre format.',
  keywords: ['idées', 'idees', 'vidéos', 'videos', 'youtube', 'tiktok', 'contenu', 'création', 'format'],
  fields: [
    { id: 'theme', label: 'Votre thème', type: 'text', default: 'cuisine simple du quotidien', wide: true },
    { id: 'format', label: 'Format', type: 'select', default: 'tuto', options: [{ value: 'tuto', label: 'Tutoriel' }, { value: 'vlog', label: 'Vlog' }, { value: 'liste', label: 'Liste / top' }, { value: 'defi', label: 'Défi' }, { value: 'court', label: 'Format court' }] },
  ],
  buttonLabel: 'Proposer des idées',
  resultLabel: 'Idées de vidéos',
  display: 'text',
  note: 'Les idées sont des points de départ : ajoutez votre angle, votre expérience et des exemples concrets.',
  generate(values) {
    const theme = cleanSubject(values.theme);
    const ideas = shuffle(VIDEO_IDEAS[values.format] || VIDEO_IDEAS.tuto).slice(0, 10);
    return {
      value: ideas.map((idea, index) => `${index + 1}. ${idea} — autour de ${quote(theme)}`).join('\n'),
      sub: `${ideas.length} idées · format ${values.format}`,
      copy: ideas.map((idea) => `${idea} — autour de ${quote(theme)}`).join('\n'),
    };
  },
});

/* ============================ Script vidéo =============================== */

function timecode(seconds) {
  const safe = Math.max(0, Math.round(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

const generateurScript = generatorTool({
  id: 'generateur-script-video',
  title: 'Générateur de script vidéo',
  category: 'Réseaux sociaux & contenu',
  icon: 'Film',
  accent: 'yellow',
  description: 'Structurez une vidéo courte avec un hook, un développement et un appel à l’action.',
  keywords: ['script', 'vidéo', 'video', 'storyboard', 'hook', 'youtube', 'tiktok', 'scénario', 'plan'],
  fields: [
    { id: 'subject', label: 'Sujet de la vidéo', type: 'text', default: 'trois habitudes pour mieux dormir', wide: true },
    { id: 'duration', label: 'Durée', type: 'select', default: '60', options: [{ value: '30', label: '30 secondes' }, { value: '60', label: '1 minute' }, { value: '180', label: '3 minutes' }, { value: '300', label: '5 minutes' }] },
    { id: 'tone', label: 'Ton', type: 'select', default: 'simple', options: [{ value: 'simple', label: 'Simple et direct' }, { value: 'energique', label: 'Énergique' }, { value: 'calme', label: 'Calme et posé' }] },
  ],
  buttonLabel: 'Générer le script',
  resultLabel: 'Script proposé',
  display: 'text',
  note: 'Trame de départ : adaptez les exemples, les plans et le rythme à votre style et à votre matériel.',
  generate(values) {
    const subject = cleanSubject(values.subject);
    const total = Number(values.duration) || 60;
    const tone = values.tone;
    const hook = tone === 'energique'
      ? `On arrête tout : ${quote(subject)}, c’est plus simple qu’on ne le croit.`
      : tone === 'calme'
        ? `Prenez une grande respiration. Aujourd’hui, on parle de ${quote(subject)}.`
        : `Trois choses à savoir sur ${quote(subject)}. La dernière change vraiment la donne.`;
    const sections = [
      { label: 'HOOK', start: 0, end: total * 0.08, text: `${hook} Montrez immédiatement le résultat ou l’enjeu.` },
      { label: 'INTRO', start: total * 0.08, end: total * 0.2, text: `Présentez le sujet, pour qui il est utile et ce que le spectateur va repartir avec.` },
      { label: 'DÉVELOPPEMENT 1', start: total * 0.2, end: total * 0.42, text: `Premier point : donnez un exemple concret autour de ${quote(subject)}. Montrez plutôt que d’expliquer.` },
      { label: 'DÉVELOPPEMENT 2', start: total * 0.42, end: total * 0.64, text: `Deuxième point : ajoutez une nuance, un chiffre ou une erreur fréquente à éviter.` },
      { label: 'DÉVELOPPEMENT 3', start: total * 0.64, end: total * 0.82, text: `Troisième point : résumez l’action la plus utile à retenir.` },
      { label: 'APPEL À L’ACTION', start: total * 0.82, end: total * 0.92, text: `Invitez à commenter, enregistrer ou tester. Posez une question simple.` },
      { label: 'OUTRO', start: total * 0.92, end: total, text: `Conclusion courte, remerciement et prochaine étape.` },
    ];
    const lines = [
      `SCRIPT — ${quote(subject)} · ${total} secondes`,
      `Ton : ${tone}`,
      '',
      ...sections.flatMap((section) => [
        `[${timecode(section.start)}–${timecode(section.end)}] ${section.label}`,
        section.text,
        '',
      ]),
      'À filmer : un plan large pour poser le décor, des gros plans sur les gestes et un plan final avec le texte à l’écran.',
    ];
    return {
      value: lines.join('\n'),
      sub: `${sections.length} séquences · ${timecode(total)}`,
      copy: lines.join('\n'),
    };
  },
});

/* ============================ Noms de chaînes ============================ */

const CHANNEL_PREFIXES = ['La Fabrique', 'L’Atelier', 'Le Labo', 'Café', 'Radio', 'Studio', 'Carnet', 'Univers', 'Point', 'Zone'];
const CHANNEL_SUFFIXES = ['Central', 'Plus', 'Direct', 'Lab', 'Studio', 'Club', 'Média', 'Créatif', 'Pratique', 'Ouvert'];

const generateurNomsChaines = generatorTool({
  id: 'generateur-noms-chaines',
  title: 'Générateur de noms de chaînes',
  category: 'Réseaux sociaux & contenu',
  icon: 'Tv',
  accent: 'ink',
  description: 'Trouvez un nom mémorable pour votre chaîne YouTube, Twitch ou podcast.',
  keywords: ['nom', 'chaîne', 'chaine', 'youtube', 'twitch', 'podcast', 'branding', 'titre', 'réseaux sociaux'],
  fields: [
    { id: 'theme', label: 'Thème de la chaîne', type: 'text', default: 'cuisine et recettes du quotidien', wide: true },
    { id: 'style', label: 'Style', type: 'select', default: 'moderne', options: [{ value: 'moderne', label: 'Moderne' }, { value: 'chaleureux', label: 'Chaleureux' }, { value: 'minimaliste', label: 'Minimaliste' }] },
  ],
  buttonLabel: 'Proposer des noms',
  resultLabel: 'Noms de chaînes',
  display: 'text',
  note: 'Vérifiez la disponibilité du nom et des identifiants sur les plateformes avant de le choisir.',
  generate(values) {
    const words = normalizeWords(values.theme);
    const base = words[0] ? cap(words[0]) : 'Boussole';
    const second = words[1] ? cap(words[1]) : 'Quotidien';
    const prefixes = shuffle(CHANNEL_PREFIXES);
    const suffixes = shuffle(CHANNEL_SUFFIXES);
    const names = values.style === 'minimaliste'
      ? [`${base}`, `${base} ${second}`, `${base} Studio`, `${base} TV`, `${base} Club`, `${base} Direct`, `${base} Lab`, `${base} & Co`, `${base} Média`, `${base} Ouvert`]
      : values.style === 'chaleureux'
        ? [`${prefixes[0]} ${base}`, `${base} & ${second}`, `Chez ${base}`, `${base} du dimanche`, `${prefixes[1]} ${second}`, `${base} ensemble`, `Le coin ${base}`, `${base} à la maison`, `${prefixes[2]} ${base}`, `${base} ${suffixes[0]}`]
        : [`${base} ${suffixes[0]}`, `${prefixes[0]} ${base}`, `${base} ${suffixes[1]}`, `${prefixes[1]} ${second}`, `${base} ${suffixes[2]}`, `${prefixes[2]} ${base}`, `${base} ${suffixes[3]}`, `${prefixes[3]} ${second}`, `${base} ${suffixes[4]}`, `${prefixes[4]} ${base}`];
    const unique = [...new Set(names)].slice(0, 10);
    return {
      value: unique.map((name, index) => `${index + 1}. ${name}`).join('\n'),
      sub: `${unique.length} propositions · ${values.style}`,
      copy: unique.join('\n'),
    };
  },
});

/* ================================ Pseudos ================================ */

const PSEUDO_STYLES = {
  cool: ['Off', 'Live', 'X', 'Fr', '2000', 'Gaming', 'Sama', 'Wave', 'Club', 'Vibes'],
  poetique: ['deLune', 'desBois', 'Céleste', 'Nocturne', 'Sauvage', 'd’Été', 'desNuages', 'EnChanté', 'duVent', 'Aurore'],
  geek: ['_Dev', 'Byte', 'Pixel', '404', '_Tech', 'Code', 'Nova', 'Loop', 'Data', 'Ctrl'],
  mignon: ['Chou', 'Minou', 'Bulle', 'Cerise', 'Câlin', 'Loulou', 'Miel', 'Nuage', 'Praline', 'Plume'],
};

const generateurPseudos = generatorTool({
  id: 'generateur-pseudos',
  title: 'Générateur de pseudos',
  category: 'Réseaux sociaux & contenu',
  icon: 'AtSign',
  accent: 'yellow',
  description: 'Trouvez un pseudo disponible à adapter pour vos comptes en ligne.',
  keywords: ['pseudo', 'pseudonyme', 'username', 'réseaux sociaux', 'gaming', 'instagram', 'tiktok', 'identifiant'],
  fields: [
    { id: 'name', label: 'Prénom ou mot de départ', type: 'text', default: 'Camille' },
    { id: 'style', label: 'Style', type: 'select', default: 'cool', options: [{ value: 'cool', label: 'Cool' }, { value: 'poetique', label: 'Poétique' }, { value: 'geek', label: 'Geek' }, { value: 'mignon', label: 'Mignon' }] },
  ],
  buttonLabel: 'Proposer des pseudos',
  resultLabel: 'Pseudos proposés',
  display: 'text',
  note: 'Un pseudo peut déjà être pris : vérifiez la disponibilité sur chaque plateforme.',
  generate(values) {
    const name = String(values.name || '').trim().replace(/\s+/g, '') || 'Camille';
    const suffixes = shuffle(PSEUDO_STYLES[values.style] || PSEUDO_STYLES.cool);
    const pseudos = [
      `${name}${suffixes[0]}`,
      `${name}_${suffixes[1]}`,
      `${suffixes[2]}${name}`,
      `${name}.${suffixes[3].toLowerCase()}`,
      `${name}${suffixes[4]}`,
      `${name}_${suffixes[5]}`,
      `${suffixes[6]}${name}`,
      `${name}-${suffixes[7].toLowerCase()}`,
      `${name}${suffixes[8]}`,
      `${name}_${suffixes[9]}`,
      `${suffixes[0]}${name}`,
      `${name}${suffixes[2]}`,
    ];
    const unique = [...new Set(pseudos)].slice(0, 12);
    return {
      value: unique.map((pseudo, index) => `${index + 1}. ${pseudo}`).join('\n'),
      sub: `${unique.length} pseudos · style ${values.style}`,
      copy: unique.join('\n'),
    };
  },
});

/* ============================ Calendrier éditorial ======================= */

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const NETWORK_FORMATS = {
  instagram: ['Post', 'Carrousel', 'Reel', 'Story'],
  tiktok: ['Vidéo courte', 'Vidéo courte', 'Story', 'Live'],
  youtube: ['Vidéo longue', 'Short', 'Post communauté', 'Vidéo longue'],
  linkedin: ['Post texte', 'Carrousel', 'Article', 'Sondage'],
  blog: ['Article', 'Article', 'Newsletter', 'Article'],
};

const EDITORIAL_IDEAS = [
  (theme) => `3 erreurs à éviter sur ${theme}`,
  (theme) => `Coulisses : comment nous préparons ${theme}`,
  (theme) => `La question la plus posée sur ${theme}`,
  (theme) => `Mythe ou réalité : ${theme}`,
  (theme) => `Le mini-guide de ${theme}`,
  (theme) => `Avant / après : ${theme}`,
  (theme) => `5 outils utiles pour ${theme}`,
  (theme) => `Une journée dans les coulisses de ${theme}`,
  (theme) => `Ce que personne ne dit sur ${theme}`,
  (theme) => `Le récap de la semaine : ${theme}`,
];

const EDITORIAL_HOOKS = [
  (theme) => `Et si on parlait vraiment de ${theme} ?`,
  (theme) => `Vous nous l’avez demandé : voici notre approche de ${theme}.`,
  (theme) => `On a testé pour vous : ${theme}.`,
  (theme) => `Le détail qui change tout dans ${theme}.`,
  (theme) => `On vous explique ${theme} simplement.`,
  (theme) => `Une question, une réponse : ${theme}.`,
];

const calendrierEditorial = textTool({
  id: 'calendrier-editorial',
  title: 'Calendrier éditorial',
  category: 'Réseaux sociaux & contenu',
  icon: 'CalendarRange',
  accent: 'red',
  description: 'Préparez un mois de publications avec dates, formats, idées et accroches.',
  keywords: ['calendrier', 'éditorial', 'editorial', 'publications', 'réseaux sociaux', 'planning', 'contenu', 'instagram', 'tiktok', 'youtube'],
  input: false,
  actionLabel: 'Générer le calendrier',
  controls: [
    { id: 'month', label: 'Mois', type: 'select', default: String(new Date().getMonth()), options: MONTHS.map((month, index) => ({ value: String(index), label: cap(month) })) },
    { id: 'year', label: 'Année', type: 'number', default: String(new Date().getFullYear()), min: 2024, max: 2035, integer: true },
    { id: 'frequency', label: 'Fréquence', type: 'select', default: '3', options: [{ value: '2', label: '2 fois par semaine' }, { value: '3', label: '3 fois par semaine' }, { value: '5', label: '5 fois par semaine' }, { value: '7', label: 'Tous les jours' }] },
    { id: 'network', label: 'Réseau principal', type: 'select', default: 'instagram', options: [{ value: 'instagram', label: 'Instagram' }, { value: 'tiktok', label: 'TikTok' }, { value: 'youtube', label: 'YouTube' }, { value: 'linkedin', label: 'LinkedIn' }, { value: 'blog', label: 'Blog / newsletter' }] },
    { id: 'theme', label: 'Thème du mois', type: 'text', default: 'les coulisses de mon activité', wide: true },
  ],
  outputLabel: 'Calendrier éditorial (CSV)',
  downloadExt: '.csv',
  downloadName: 'calendrier-editorial',
  note: 'Le fichier CSV utilise le point-virgule et s’ouvre dans la plupart des tableurs. Adaptez les idées à votre voix et à votre calendrier réel.',
  run(input, values) {
    const month = Math.max(0, Math.min(11, Number(values.month) || 0));
    const year = Math.max(2024, Math.min(2035, Number(values.year) || new Date().getFullYear()));
    const theme = String(values.theme || '').trim() || 'votre activité';
    const frequency = Number(values.frequency) || 3;
    const network = values.network || 'instagram';
    const formats = NETWORK_FORMATS[network] || NETWORK_FORMATS.instagram;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const selectedWeekdays = frequency === 2 ? [2, 5] : frequency === 3 ? [1, 3, 5] : frequency === 5 ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
    const rows = [['Date', 'Jour', 'Format', 'Thème', 'Idée', 'Accroche', 'Hashtags']];
    let index = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(year, month, day);
      if (!selectedWeekdays.includes(date.getDay())) continue;
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const format = formats[index % formats.length];
      const idea = EDITORIAL_IDEAS[index % EDITORIAL_IDEAS.length](theme);
      const hook = EDITORIAL_HOOKS[index % EDITORIAL_HOOKS.length](theme);
      const tags = hashtagLine(`${theme} ${idea}`, 4);
      rows.push([iso, WEEKDAYS[date.getDay()], format, theme, idea, hook, tags]);
      index += 1;
    }
    const csv = rows.map((row) => row.map(csvCell).join(';')).join('\n');
    return {
      output: csv,
      note: `${index} publication${index > 1 ? 's' : ''} prévue${index > 1 ? 's' : ''} en ${MONTHS[month]} ${year}. CSV avec point-virgule, prêt pour un tableur.`,
    };
  },
});

/* ======================= Compteur de caractères réseaux ================== */

const SOCIAL_LIMITS = [
  { id: 'x', label: 'X (Twitter)', max: 280 },
  { id: 'instagram', label: 'Instagram', max: 2200 },
  { id: 'tiktok', label: 'TikTok', max: 2200 },
  { id: 'linkedin', label: 'LinkedIn', max: 3000 },
  { id: 'youtube', label: 'Titre YouTube', max: 100 },
  { id: 'sms', label: 'SMS', max: 160 },
  { id: 'meta', label: 'Meta description', max: 155 },
];

const compteurReseaux = {
  id: 'compteur-caracteres-reseaux',
  title: 'Compteur de caractères réseaux',
  category: 'Réseaux sociaux & contenu',
  icon: 'Type',
  accent: 'blue',
  description: 'Vérifiez la longueur d’un texte pour les principales plateformes sociales.',
  keywords: ['compteur', 'caractères', 'réseaux sociaux', 'x', 'twitter', 'instagram', 'tiktok', 'linkedin', 'youtube', 'sms', 'meta description'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="social-count-input">Votre texte</label>
            <textarea class="textarea textarea--tall" id="social-count-input" rows="10" spellcheck="false">Boussole réunit des outils simples pour le quotidien. Dites-nous quel outil vous serait le plus utile.</textarea>
            <p class="hint">Le comptage inclut les espaces, les emojis et les liens. Les limites peuvent évoluer selon les plateformes.</p>
          </div>
          <div class="note">${icon('Info')}<p>Les limites indiquées sont des repères généraux. Vérifiez toujours dans l’application au moment de publier.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Longueur du texte</span>${copyButton('social-count-copy')}</div>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="social-count-chars">0</strong><span>Caractères</span></div>
            <div class="stat-tile"><strong id="social-count-words">0</strong><span>Mots</span></div>
            <div class="stat-tile"><strong id="social-count-tags">0</strong><span>Hashtags</span></div>
          </div>
          <div class="social-limits" id="social-limits"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#social-count-input');
    const charsEl = root.querySelector('#social-count-chars');
    const wordsEl = root.querySelector('#social-count-words');
    const tagsEl = root.querySelector('#social-count-tags');
    const limitsEl = root.querySelector('#social-limits');
    const copyBtn = root.querySelector('#social-count-copy');
    let summary = '';

    limitsEl.innerHTML = SOCIAL_LIMITS.map((limit) => `
      <div class="social-limit" data-limit="${limit.id}">
        <div class="social-limit__top"><span>${escapeHtml(limit.label)}</span><span class="social-limit__count">0 / ${limit.max}</span></div>
        <div class="social-limit__bar" role="progressbar" aria-label="${escapeHtml(limit.label)}" aria-valuemin="0" aria-valuemax="${limit.max}" aria-valuenow="0"><span></span></div>
      </div>`).join('');

    function refresh() {
      const text = input.value;
      const chars = Array.from(text).length;
      const words = (text.trim().match(/[\p{L}\p{N}]+/gu) || []).length;
      const tags = (text.match(/#[\p{L}\p{N}_]+/gu) || []).length;
      charsEl.textContent = fmtFlex(chars, 0);
      wordsEl.textContent = fmtFlex(words, 0);
      tagsEl.textContent = fmtFlex(tags, 0);
      summary = `${chars} caractères · ${words} mots · ${tags} hashtags`;
      copyBtn.disabled = !text.trim();
      for (const limit of SOCIAL_LIMITS) {
        const row = limitsEl.querySelector(`[data-limit="${limit.id}"]`);
        if (!row) continue;
        const count = row.querySelector('.social-limit__count');
        const bar = row.querySelector('.social-limit__bar');
        const fill = bar.querySelector('span');
        const ratio = chars / limit.max;
        count.textContent = `${chars} / ${limit.max}`;
        fill.style.width = `${Math.min(100, ratio * 100)}%`;
        row.classList.toggle('is-over', chars > limit.max);
        row.classList.toggle('is-warn', chars <= limit.max && ratio >= 0.9);
        bar.setAttribute('aria-valuenow', String(Math.min(chars, limit.max)));
      }
    }

    input.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(summary, copyBtn));
    refresh();
  },
};

/* ========================= Redimensionneur réseaux ======================= */

const SOCIAL_FORMATS = {
  post: { label: 'Post carré — 1080 × 1080', width: 1080, height: 1080 },
  story: { label: 'Story — 1080 × 1920', width: 1080, height: 1920 },
  youtube: { label: 'Miniature YouTube — 1280 × 720', width: 1280, height: 720 },
  link: { label: 'Image de partage — 1200 × 630', width: 1200, height: 630 },
};

const redimensionneurReseaux = {
  id: 'redimensionneur-reseaux',
  title: 'Redimensionneur pour réseaux',
  category: 'Réseaux sociaux & contenu',
  icon: 'ImagePlus',
  accent: 'yellow',
  description: 'Recadrez une image aux formats des réseaux sociaux, sans l’envoyer sur un serveur.',
  keywords: ['redimensionner', 'image', 'réseaux sociaux', 'instagram', 'tiktok', 'youtube', 'format', 'recadrage', 'story'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="social-resize-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image</strong>
            <small>PNG, JPG ou WebP · reste dans votre navigateur</small>
            <input type="file" id="social-resize-file" accept="image/*" />
          </label>
          <div class="field">
            <label for="social-resize-format">Format de sortie</label>
            <div class="select-wrap"><select class="select" id="social-resize-format">${Object.entries(SOCIAL_FORMATS).map(([value, item]) => `<option value="${value}">${escapeHtml(item.label)}</option>`).join('')}</select>${icon('ChevronDown')}</div>
          </div>
          <div class="field">
            <label for="social-resize-bg">Couleur de fond (zones vides)</label>
            <input class="input" id="social-resize-bg" type="color" value="#ffffff" />
          </div>
          <button type="button" class="btn btn--ink btn--block" id="social-resize-download" disabled>${icon('Download')}<span>Télécharger le PNG</span></button>
          <div class="note">${icon('Info')}<p>L’image est recadrée au centre pour remplir le format choisi. Aucun fichier n’est envoyé : tout se passe dans votre navigateur.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Aperçu</span></div>
          <div class="preview-box social-canvas-box"><canvas id="social-resize-canvas" class="social-canvas" width="1080" height="1080" aria-label="Aperçu de l’image redimensionnée"></canvas></div>
          <p class="result-sub" id="social-resize-status">Choisissez une image pour commencer.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const fileInput = root.querySelector('#social-resize-file');
    const formatSelect = root.querySelector('#social-resize-format');
    const bgInput = root.querySelector('#social-resize-bg');
    const canvas = root.querySelector('#social-resize-canvas');
    const status = root.querySelector('#social-resize-status');
    const downloadBtn = root.querySelector('#social-resize-download');
    const ctx = canvas.getContext('2d');
    let image = null;

    function draw() {
      const format = SOCIAL_FORMATS[formatSelect.value] || SOCIAL_FORMATS.post;
      canvas.width = format.width;
      canvas.height = format.height;
      ctx.fillStyle = bgInput.value || '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!image) {
        ctx.fillStyle = '#8a857b';
        ctx.font = '600 42px "DM Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Choisissez une image', canvas.width / 2, canvas.height / 2);
        return;
      }
      const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }

    async function loadFile(file) {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        showToast('Choisissez un fichier image.');
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        showToast('Image trop lourde (20 Mo maximum).');
        return;
      }
      const url = URL.createObjectURL(file);
      try {
        image = await loadImage(url);
        const format = SOCIAL_FORMATS[formatSelect.value] || SOCIAL_FORMATS.post;
        status.textContent = `${image.width} × ${image.height} px en entrée → ${format.width} × ${format.height} px en sortie.`;
        downloadBtn.disabled = false;
        draw();
      } catch (error) {
        showToast(error.message || 'Image illisible.');
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    fileInput.addEventListener('change', () => loadFile(fileInput.files?.[0]));
    formatSelect.addEventListener('change', () => {
      if (image) {
        const format = SOCIAL_FORMATS[formatSelect.value] || SOCIAL_FORMATS.post;
        status.textContent = `${image.width} × ${image.height} px en entrée → ${format.width} × ${format.height} px en sortie.`;
      }
      draw();
    });
    bgInput.addEventListener('input', draw);
    downloadBtn.addEventListener('click', () => {
      if (!image) return;
      const format = SOCIAL_FORMATS[formatSelect.value] || SOCIAL_FORMATS.post;
      downloadCanvas(canvas, `visuel-${format.width}x${format.height}.png`);
    });
    draw();
  },
};

/* ============================ Citations visuelles ======================== */

const QUOTE_THEMES = {
  soleil: { label: 'Soleil', from: '#ffd02e', to: '#ef442f', ink: '#111111', accent: '#ffffff' },
  nuit: { label: 'Nuit', from: '#111111', to: '#2857f5', ink: '#ffffff', accent: '#ffd02e' },
  rouge: { label: 'Rouge', from: '#ef442f', to: '#cf3220', ink: '#ffffff', accent: '#ffd02e' },
  bleu: { label: 'Bleu', from: '#2857f5', to: '#1d43cf', ink: '#ffffff', accent: '#ffd02e' },
  papier: { label: 'Papier', from: '#fff7d4', to: '#f4f1e9', ink: '#111111', accent: '#ef442f' },
};

const citationsVisuelles = {
  id: 'citations-visuelles',
  title: 'Citations visuelles',
  category: 'Réseaux sociaux & contenu',
  icon: 'Quote',
  accent: 'ink',
  description: 'Créez un visuel carré avec une citation et son auteur, prêt pour les réseaux.',
  keywords: ['citation', 'visuel', 'image', 'instagram', 'réseaux sociaux', 'quote', 'auteur', 'création'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="social-quote-text">Citation</label>
            <textarea class="textarea" id="social-quote-text" rows="4">Rien ne sert de courir ; il faut partir à point.</textarea>
          </div>
          <div class="field">
            <label for="social-quote-author">Auteur</label>
            <input class="input" id="social-quote-author" type="text" value="Jean de La Fontaine" maxlength="80" />
          </div>
          <div class="field">
            <label for="social-quote-theme">Ambiance</label>
            <div class="select-wrap"><select class="select" id="social-quote-theme">${Object.entries(QUOTE_THEMES).map(([value, item]) => `<option value="${value}">${escapeHtml(item.label)}</option>`).join('')}</select>${icon('ChevronDown')}</div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="social-quote-download">${icon('Download')}<span>Télécharger le visuel PNG</span></button>
          <div class="note">${icon('Info')}<p>Visuel carré 1080 × 1080 px généré localement. Vérifiez l’attribution de la citation avant publication.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Aperçu</span></div>
          <div class="preview-box social-canvas-box"><canvas id="social-quote-canvas" class="social-canvas social-canvas--square" width="1080" height="1080" aria-label="Aperçu du visuel de citation"></canvas></div>
        </aside>
      </div>`;
  },
  init(root) {
    const textInput = root.querySelector('#social-quote-text');
    const authorInput = root.querySelector('#social-quote-author');
    const themeSelect = root.querySelector('#social-quote-theme');
    const canvas = root.querySelector('#social-quote-canvas');
    const downloadBtn = root.querySelector('#social-quote-download');
    const ctx = canvas.getContext('2d');

    function draw() {
      const theme = QUOTE_THEMES[themeSelect.value] || QUOTE_THEMES.soleil;
      const text = textInput.value.trim() || 'Votre citation ici.';
      const author = authorInput.value.trim();
      const gradient = ctx.createLinearGradient(0, 0, 1080, 1080);
      gradient.addColorStop(0, theme.from);
      gradient.addColorStop(1, theme.to);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1080, 1080);
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(900, 170, 230, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(150, 940, 180, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = theme.ink;
      ctx.font = '700 150px "Fraunces Variable", Georgia, serif';
      ctx.fillText('“', 80, 260);
      const fontSize = text.length > 220 ? 42 : text.length > 150 ? 50 : text.length > 90 ? 60 : 72;
      ctx.font = `600 ${fontSize}px "Fraunces Variable", Georgia, serif`;
      ctx.textBaseline = 'top';
      const lines = wrapCanvasText(ctx, text, 860);
      const lineHeight = fontSize * 1.25;
      const blockHeight = lines.length * lineHeight;
      let y = Math.max(300, 540 - blockHeight / 2);
      for (const line of lines) {
        ctx.fillText(line, 110, y);
        y += lineHeight;
      }
      if (author) {
        ctx.font = '700 30px "DM Sans", sans-serif';
        ctx.fillStyle = theme.ink;
        ctx.globalAlpha = 0.85;
        ctx.fillText(`— ${author}`, 110, Math.min(930, y + 36));
        ctx.globalAlpha = 1;
      }
      ctx.font = '700 24px "DM Sans", sans-serif';
      ctx.fillStyle = theme.ink;
      ctx.globalAlpha = 0.65;
      ctx.fillText('BOUSSOLE · OUTILS DU QUOTIDIEN', 110, 1000);
      ctx.globalAlpha = 1;
    }

    [textInput, authorInput].forEach((el) => el.addEventListener('input', draw));
    themeSelect.addEventListener('change', draw);
    downloadBtn.addEventListener('click', () => downloadCanvas(canvas, 'citation-boussole.png'));
    draw();
    document.fonts?.ready?.then(draw).catch(() => {});
  },
};

/* ========================== Descriptions produits ======================== */

function buildProductDescriptions(values) {
  const name = String(values.name || '').trim() || 'Votre produit';
  const audience = String(values.audience || '').trim() || 'votre quotidien';
  const tone = values.tone;
  const features = String(values.features || '')
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  const featureText = features.length ? features.join(', ') : 'des détails pensés pour simplifier le quotidien';
  const short = `${name} réunit ${featureText}. Une solution simple pour ${audience}, sans complication inutile.`;
  const detailed = [
    `${name} — l’essentiel, bien pensé`,
    '',
    `${name} a été imaginé pour ${audience}. Il réunit ${featureText}.`,
    '',
    'Points forts :',
    ...(features.length ? features.map((feature) => `• ${cap(feature)}`) : ['• Une utilisation simple', '• Un format pratique', '• Une approche sans superflu']),
    '',
    tone === 'premium' ? 'Une expérience soignée, pensée pour durer.' : tone === 'chaleureux' ? 'Un compagnon du quotidien, tout simplement.' : 'Simple à comprendre, facile à adopter.',
  ].join('\n');
  const social = `✨ ${name} : ${featureText}.\n\nPour ${audience}, parce que les bonnes idées n’ont pas besoin d’être compliquées.\n\nDites-nous ce que vous en pensez en commentaire 👇`;
  return `${short}\n\n---\n\n${detailed}\n\n---\n\n${social}`;
}

const descriptionsProduits = textTool({
  id: 'descriptions-produits',
  title: 'Descriptions de produits',
  category: 'Réseaux sociaux & contenu',
  icon: 'ShoppingBag',
  accent: 'blue',
  description: 'Rédigez une fiche courte, une page produit et une version réseaux sociaux.',
  keywords: ['description', 'produit', 'fiche produit', 'e-commerce', 'boutique', 'vente', 'rédaction', 'réseaux sociaux'],
  input: false,
  actionLabel: 'Rédiger les descriptions',
  controls: [
    { id: 'name', label: 'Nom du produit', type: 'text', default: 'Carnet Boussole' },
    { id: 'features', label: 'Caractéristiques — une par ligne', type: 'textarea', default: 'papier épais et agréable\nformat poche\nfermeture élastique\npages numérotées', wide: true, rows: 4 },
    { id: 'audience', label: 'Public', type: 'text', default: 'les personnes qui aiment noter leurs idées en déplacement' },
    { id: 'tone', label: 'Ton', type: 'select', default: 'simple', options: [{ value: 'simple', label: 'Simple et direct' }, { value: 'premium', label: 'Premium' }, { value: 'chaleureux', label: 'Chaleureux' }] },
  ],
  outputLabel: 'Trois propositions',
  downloadExt: '.txt',
  downloadName: 'descriptions-produit-boussole',
  note: 'Les textes sont assemblés localement à partir de vos informations. Vérifiez les promesses et les caractéristiques avant publication.',
  run(input, values) {
    return { output: buildProductDescriptions(values), note: 'Adaptez les formulations à votre charte éditoriale et à votre public.' };
  },
});

export const socialTools = [
  generateurHashtags,
  generateurLegende,
  generateurBio,
  generateurTiktok,
  generateurTitres,
  generateurIdeesVideos,
  generateurScript,
  generateurNomsChaines,
  generateurPseudos,
  calendrierEditorial,
  compteurReseaux,
  redimensionneurReseaux,
  citationsVisuelles,
  descriptionsProduits,
];
