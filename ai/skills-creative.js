/* Compétences IA — rédaction, contenus vidéo/audio, création de pages et divertissement. */

import { dataBlock } from './util.js';

export const CREATIVE_SKILLS = {
  email: {
    fields: {
      goal: { max: 600, required: true, label: 'Objectif de l’e-mail' },
      recipient: { max: 200 },
      tone: { max: 40 },
      details: { max: 3000 },
    },
    temperature: 0.6,
    maxTokens: 1600,
    prompt: (v) =>
      `Rédige un e-mail en français, prêt à envoyer. Commence par « Objet : ... », puis le corps avec une formule d’appel et une formule de politesse. Ton : ${v.tone || 'professionnel et courtois'}.${v.recipient ? dataBlock('DESTINATAIRE', v.recipient) : ''}${dataBlock('OBJECTIF', v.goal)}${v.details ? dataBlock('DÉTAILS', v.details) : ''}`,
  },
  ideas: {
    fields: {
      subject: { max: 500, required: true, label: 'Sujet' },
      count: { max: 10 },
      context: { max: 1500 },
    },
    temperature: 0.9,
    maxTokens: 1800,
    prompt: (v) =>
      `Propose ${Math.min(20, Math.max(3, Number(v.count) || 8))} idées originales et concrètes sur le sujet ci-dessous. Présente une liste numérotée : un titre court suivi d’une phrase d’explication.${dataBlock('SUJET', v.subject)}${v.context ? dataBlock('CONTEXTE', v.context) : ''}`,
  },
  translate: {
    fields: {
      text: { max: 12000, required: true, label: 'Texte à traduire' },
      from: { max: 40 },
      to: { max: 60, required: true, label: 'Langue cible' },
    },
    temperature: 0.2,
    maxTokens: 3000,
    prompt: (v) =>
      `Traduis le texte ci-dessous de ${v.from || 'la langue détectée'} vers ${v.to}. Rends uniquement la traduction, sans commentaire ni guillemets d’encadrement.${dataBlock('TEXTE', v.text)}`,
  },
  correct: {
    fields: {
      text: { max: 12000, required: true, label: 'Texte à corriger' },
      level: { max: 40 },
    },
    temperature: 0.2,
    maxTokens: 3000,
    prompt: (v) =>
      `Corrige l’orthographe, la grammaire, la conjugaison et la ponctuation du texte ci-dessous. Niveau : ${v.level || 'standard'}. Rends d’abord le texte corrigé, puis une section « Corrections principales » avec les changements importants.${dataBlock('TEXTE', v.text)}`,
  },
  explain: {
    fields: {
      topic: { max: 4000, required: true, label: 'Sujet à expliquer' },
      level: { max: 60 },
    },
    temperature: 0.5,
    maxTokens: 2200,
    prompt: (v) =>
      `Explique le sujet ci-dessous en français, pour un niveau ${v.level || 'grand public'}. Utilise des phrases courtes, des exemples concrets et une structure claire (idée principale, explication, exemple, à retenir).${dataBlock('SUJET', v.topic)}`,
  },
  rephrase: {
    fields: {
      text: { max: 12000, required: true, label: 'Texte à reformuler' },
      style: { max: 40 },
    },
    temperature: 0.5,
    maxTokens: 3000,
    prompt: (v) =>
      `Reformule le texte ci-dessous en français. Style demandé : ${v.style || 'clair et naturel'}. Conserve le sens et les faits. Rends uniquement le texte reformulé.${dataBlock('TEXTE', v.text)}`,
  },
  document: {
    fields: {
      subject: { max: 500, required: true, label: 'Sujet du document' },
      details: { max: 4000 },
      type: { max: 60 },
      length: { max: 40 },
    },
    temperature: 0.6,
    maxTokens: 3000,
    prompt: (v) =>
      `Rédige un document de type « ${v.type || 'document'} » en français sur le sujet : ${v.subject}. Longueur : ${v.length || 'environ 1 page'}. Structure avec un titre, une introduction, des sections et une conclusion.${v.details ? dataBlock('DÉTAILS ET CONSIGNES', v.details) : ''}`,
  },
  code: {
    fields: {
      request: { max: 4000, required: true, label: 'Ce que le code doit faire' },
      language: { max: 40 },
      level: { max: 40 },
    },
    temperature: 0.3,
    maxTokens: 3000,
    prompt: (v) =>
      `Écris le code demandé en ${v.language || 'JavaScript'} (ou dans le langage le plus adapté si aucun n’est précisé). Donne le code complet dans un bloc Markdown, puis une courte explication du fonctionnement et des limites. Niveau de commentaires : ${v.level || 'utile et concis'}.${dataBlock('DEMANDE', v.request)}`,
  },
  'code-help': {
    fields: {
      question: { max: 4000, required: true, label: 'Question ou problème' },
      code: { max: 6000 },
      language: { max: 40 },
    },
    temperature: 0.3,
    maxTokens: 3000,
    prompt: (v) =>
      `Aide à comprendre, corriger ou améliorer le code ci-dessous. Langage : ${v.language || 'détecté automatiquement'}. Explique le problème, propose une version corrigée si nécessaire, puis les points à vérifier.${dataBlock('QUESTION', v.question)}${v.code ? dataBlock('CODE', v.code) : ''}`,
  },
  'script-video': {
    fields: {
      topic: { max: 300, required: true, label: 'Sujet de la vidéo' },
      duration: { max: 40 },
      style: { max: 60 },
      audience: { max: 120 },
    },
    temperature: 0.7,
    maxTokens: 2600,
    prompt: (v) =>
      `Écris un script vidéo en français sur : ${v.topic}. Durée visée : ${v.duration || '2 à 3 minutes'}. Style : ${v.style || 'dynamique'}. Public : ${v.audience || 'grand public'}. Structure : accroche, découpage par scènes (visuel / voix off / durée approximative), conclusion et appel à l’action.`,
  },
  'video-ideas': {
    fields: {
      theme: { max: 300, required: true, label: 'Thème de la chaîne' },
      audience: { max: 120 },
      count: { max: 10 },
    },
    temperature: 0.9,
    maxTokens: 2000,
    prompt: (v) =>
      `Propose ${Math.min(20, Math.max(3, Number(v.count) || 10))} idées de vidéos sur le thème : ${v.theme}. Public : ${v.audience || 'grand public'}. Pour chaque idée : titre accrocheur, accroche en une phrase et angle original. Liste numérotée.`,
  },
  'youtube-desc': {
    fields: {
      title: { max: 200, required: true, label: 'Titre de la vidéo' },
      topic: { max: 1200, required: true, label: 'Contenu de la vidéo' },
      keywords: { max: 200 },
    },
    temperature: 0.6,
    maxTokens: 1800,
    prompt: (v) =>
      `Rédige une description YouTube optimisée en français pour la vidéo « ${v.title} ». Commence par 2 à 3 phrases accrocheuses, puis les points clés, des chapitres suggérés (avec horodatages à compléter), les liens ou mentions utiles à personnaliser, et 5 à 8 hashtags pertinents.${dataBlock('CONTENU', v.topic)}${v.keywords ? dataBlock('MOTS-CLÉS', v.keywords) : ''}`,
  },
  'catchy-titles': {
    fields: {
      topic: { max: 300, required: true, label: 'Sujet' },
      platform: { max: 60 },
      count: { max: 10 },
    },
    temperature: 0.9,
    maxTokens: 1400,
    prompt: (v) =>
      `Propose ${Math.min(20, Math.max(3, Number(v.count) || 10))} titres accrocheurs en français pour ${v.platform || 'une vidéo ou un article'} sur : ${v.topic}. Liste numérotée, titres courts et variés (curiosité, chiffre, question, bénéfice).`,
  },
  'podcast-script': {
    fields: {
      topic: { max: 300, required: true, label: 'Sujet du podcast' },
      duration: { max: 40 },
      hosts: { max: 80 },
      style: { max: 60 },
    },
    temperature: 0.7,
    maxTokens: 2800,
    prompt: (v) =>
      `Écris un script de podcast en français sur : ${v.topic}. Durée visée : ${v.duration || '10 minutes'}. Nombre d’animateurs : ${v.hosts || '1 ou 2'}. Style : ${v.style || 'conversationnel'}. Structure : générique d’introduction, 3 à 4 séquences avec transitions, conclusion et appel à s’abonner. Indique les prises de parole.`,
  },
  'meme-captions': {
    json: true,
    fields: {
      topic: { max: 300, required: true, label: 'Sujet ou description de l’image' },
      tone: { max: 60 },
    },
    temperature: 0.9,
    maxTokens: 400,
    prompt: (v) =>
      `Génère un texte de mème drôle et court en français pour l’image ou le thème ci-dessous. Ton : ${v.tone || 'léger et absurde'}. Réponds avec un objet JSON de la forme {"top":"...","bottom":"..."} : 2 à 7 mots par ligne, sans guillemets internes.${dataBlock('THÈME', v.topic)}`,
  },
  'html-page': {
    fields: {
      description: { max: 3000, required: true, label: 'Description de la page' },
      style: { max: 120 },
      kind: { max: 60 },
    },
    temperature: 0.5,
    maxTokens: 6000,
    system:
      'Tu es un développeur web front-end. Tu crées des pages HTML autonomes, accessibles et responsives. Tu réponds uniquement avec le code HTML complet (HTML, CSS et JavaScript intégrés), sans explication, sans balise Markdown et sans texte avant ou après.',
    prompt: (v) =>
      `Crée une page Web complète dans un seul fichier HTML (styles et scripts intégrés) pour la demande ci-dessous. Type : ${v.kind || 'page web'}. Style : ${v.style || 'moderne, lisible et responsive'}. Utilise uniquement des ressources intégrées (pas de CDN obligatoire), un langage clair et un design soigné.${dataBlock('DEMANDE', v.description)}`,
  },
  roast: {
    fields: {
      text: { max: 2000, required: true, label: 'Profil ou description' },
      tone: { max: 60 },
    },
    temperature: 0.9,
    maxTokens: 900,
    prompt: (v) =>
      `Écris un « roast » gentil et drôle du profil ci-dessous. Ton : ${v.tone || 'taquin mais bienveillant'}. Fais 4 à 6 taquineries légères et spécifiques, sans jamais viser l’apparence physique, l’origine, la religion, la santé, le handicap, l’orientation sexuelle ni aucun attribut protégé. Termine par un compliment sincère.${dataBlock('PROFIL', v.text)}`,
  },
  'search-history': {
    fields: {
      theme: { max: 200, required: true, label: 'Thème' },
      count: { max: 10 },
    },
    temperature: 1,
    maxTokens: 1000,
    prompt: (v) =>
      `Invente un historique de recherches fictif et absurde sur le thème : ${v.theme}. Donne ${Math.min(15, Math.max(5, Number(v.count) || 10))} requêtes numérotées, drôles et de plus en plus étranges, avec parfois un titre de page imaginaire. Commence par « Historique 100 % fictif » et termine par une chute amusante.`,
  },
  'fake-google': {
    fields: {
      query: { max: 200, required: true, label: 'Requête' },
    },
    temperature: 1,
    maxTokens: 1400,
    prompt: (v) =>
      `Invente une page de résultats de recherche humoristique et clairement fictive pour la requête « ${v.query} ». Commence par « Résultats fictifs — parodie ». Présente 4 à 6 résultats numérotés (titre, URL fictive, extrait drôle), puis un encadré « Autres questions » avec 3 questions absurdes et leurs réponses courtes.`,
  },
  brainrot: {
    fields: {
      theme: { max: 200, required: true, label: 'Thème' },
      format: { max: 60 },
    },
    temperature: 1,
    maxTokens: 1000,
    prompt: (v) =>
      `Génère un contenu « brainrot » absurde et drôle en français sur : ${v.theme}. Format : ${v.format || 'texte court et punchy'}. Mélange humour internet, exagérations et non-sens, sans contenu haineux, dangereux ni désinformation présentée comme vraie. Ajoute une ligne « 100 % absurde, évidemment ».`,
  },
  excuse: {
    fields: {
      situation: { max: 300, required: true, label: 'Situation' },
      style: { max: 60 },
    },
    temperature: 1,
    maxTokens: 900,
    prompt: (v) =>
      `Propose 5 excuses improbables et drôles pour la situation suivante : ${v.situation}. Style : ${v.style || 'absurde mais crédible à moitié'}. Liste numérotée, une ou deux phrases par excuse.`,
  },
  'random-life': {
    fields: {
      theme: { max: 200 },
    },
    temperature: 1,
    maxTokens: 1100,
    prompt: (v) =>
      `Invente une vie complètement fictive et savoureuse en français${v.theme ? ` (thème : ${v.theme})` : ''}. Présente : nom, âge, ville, métier improbable, passion secrète, anecdote marquante, devise de vie et petit secret. Commence par « Vie 100 % fictive ».`,
  },
  conspiracy: {
    fields: {
      topic: { max: 200, required: true, label: 'Sujet' },
    },
    temperature: 1,
    maxTokens: 1100,
    prompt: (v) =>
      `Invente une théorie du complot totalement absurde et manifestement parodique sur : ${v.topic}. Commence par « PARODIE — FICTION ». Structure : la révélation choc, 3 « preuves » ridicules, les supposés responsables, la conclusion. Termine par « Aucune de ces affirmations n’est vraie : c’est une fiction humoristique. »`,
  },
  'fake-news': {
    fields: {
      topic: { max: 200, required: true, label: 'Sujet' },
    },
    temperature: 1,
    maxTokens: 1200,
    prompt: (v) =>
      `Invente un article de presse parodique et clairement fictif sur : ${v.topic}. Commence par « PARODIE — FICTION ». Donne un titre accrocheur, un chapô, puis 3 paragraphes drôles avec une citation imaginaire. Termine par « Article 100 % parodique : aucun fait rapporté ici n’est réel. »`,
  },
  username: {
    fields: {
      keywords: { max: 300, required: true, label: 'Mots-clés ou prénom' },
      style: { max: 60 },
      count: { max: 10 },
    },
    temperature: 0.9,
    maxTokens: 900,
    prompt: (v) =>
      `Propose ${Math.min(20, Math.max(3, Number(v.count) || 10))} pseudos originaux en français à partir des mots-clés ci-dessous. Style : ${v.style || 'varié'}. Liste à puces, sans explication, chaque pseudo sans espace et facile à retenir.${dataBlock('MOTS-CLÉS', v.keywords)}`,
  },
  fortune: {
    fields: {
      question: { max: 300, required: true, label: 'Question ou thème' },
      theme: { max: 60 },
    },
    temperature: 0.9,
    maxTokens: 700,
    prompt: (v) =>
      `Donne une prédiction humoristique et bienveillante en français pour la question ou le thème ci-dessous. Style : ${v.theme || 'mystique et loufoque'}. 2 à 3 phrases de prédiction, puis un « conseil cosmique du jour » en une phrase. Termine par « Prédiction 100 % humoristique ».${dataBlock('QUESTION', v.question)}`,
  },
};
