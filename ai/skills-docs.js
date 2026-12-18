/* Compétences IA — documents et fichiers. Le serveur possède les consignes ;
   le client n’envoie que des champs validés. */

import { dataBlock } from './util.js';

export const DOC_SKILLS = {
  'doc-summary': {
    fields: {
      text: { max: 36000, required: true, label: 'Texte du document' },
      length: { max: 40 },
      focus: { max: 200 },
    },
    temperature: 0.3,
    maxTokens: 1800,
    prompt: (v) =>
      `Résume le document ci-dessous en français. Longueur demandée : ${v.length || 'environ 250 mots'}. Commence par l’idée principale en deux ou trois phrases, puis donne les points clés sous forme de puces, puis une conclusion courte. N’ajoute aucune information absente du document.${v.focus ? dataBlock('ANGLE DEMANDÉ', v.focus) : ''}${dataBlock('DOCUMENT', v.text)}`,
  },
  'doc-question': {
    fields: {
      text: { max: 36000, required: true, label: 'Texte du document' },
      question: { max: 800, required: true, label: 'Question' },
    },
    temperature: 0.3,
    maxTokens: 1500,
    prompt: (v) =>
      `Réponds à la question en t’appuyant uniquement sur le document ci-dessous. Si la réponse ne figure pas dans le document, dis-le clairement sans inventer. Cite entre guillemets les passages utiles.${dataBlock('QUESTION', v.question)}${dataBlock('DOCUMENT', v.text)}`,
  },
  'doc-analyze': {
    fields: {
      text: { max: 36000, required: true, label: 'Texte du document' },
      question: { max: 300 },
    },
    temperature: 0.4,
    maxTokens: 2200,
    prompt: (v) =>
      `Analyse le document ci-dessous en français. Structure ta réponse avec ces rubriques : 1) Résumé, 2) Thèmes clés, 3) Chiffres et faits importants, 4) Ton et public visé, 5) Points de vigilance ou zones floues. Reste factuel et n’invente rien.${v.question ? dataBlock('QUESTION SPÉCIFIQUE', v.question) : ''}${dataBlock('DOCUMENT', v.text)}`,
  },
  'data-extract': {
    json: true,
    fields: {
      text: { max: 36000, required: true, label: 'Texte du document' },
      fields: { max: 800, required: true, label: 'Données à extraire' },
    },
    temperature: 0.2,
    maxTokens: 2400,
    prompt: (v) =>
      `Extrais les données demandées à partir du texte ci-dessous. N’invente aucune valeur : laisse une cellule vide si l’information est absente. Réponds avec un objet JSON de la forme {"columns":["Colonne 1","Colonne 2"],"rows":[["valeur 1","valeur 2"]],"notes":"remarques utiles"}.${dataBlock('DONNÉES À EXTRAIRE', v.fields)}${dataBlock('TEXTE SOURCE', v.text)}`,
  },
  'pdf-generate': {
    fields: {
      subject: { max: 300, required: true, label: 'Sujet du document' },
      details: { max: 4000, required: true, label: 'Contenu et consignes' },
      tone: { max: 60 },
      length: { max: 40 },
    },
    temperature: 0.6,
    maxTokens: 3200,
    prompt: (v) =>
      `Rédige le contenu complet d’un document prêt à être mis en page en PDF, en français. Sujet : ${v.subject}. Ton : ${v.tone || 'neutre et professionnel'}. Longueur : ${v.length || 'environ 1 à 2 pages'}. Structure : titre, introduction, sections avec sous-titres, conclusion. Utilise du texte simple (pas de tableaux Markdown, pas de blocs de code).${dataBlock('CONTENU ET CONSIGNES', v.details)}`,
  },
  cv: {
    json: true,
    fields: {
      fullName: { max: 120, required: true, label: 'Nom complet' },
      title: { max: 120, required: true, label: 'Poste visé' },
      contact: { max: 300 },
      experience: { max: 5000, required: true, label: 'Expériences' },
      education: { max: 1500 },
      skills: { max: 800 },
      languages: { max: 300 },
      extra: { max: 800 },
      style: { max: 60 },
    },
    temperature: 0.4,
    maxTokens: 2600,
    prompt: (v) =>
      `Rédige un CV professionnel en français à partir des informations ci-dessous. N’invente aucune expérience, aucun diplôme, aucune date ni aucune compétence. Reformule et valorise seulement ce qui est fourni. Style : ${v.style || 'moderne et concis'}. Réponds avec un objet JSON de la forme {"title":"poste visé","summary":"profil en 2 à 3 phrases","skills":["..."],"experiences":[{"role":"...","company":"...","period":"...","bullets":["..."]}],"education":[{"degree":"...","school":"...","period":"..."}],"languages":["..."],"extras":["..."]}.${dataBlock('NOM', v.fullName)}${v.contact ? dataBlock('CONTACT', v.contact) : ''}${dataBlock('EXPÉRIENCES', v.experience)}${v.education ? dataBlock('FORMATION', v.education) : ''}${v.skills ? dataBlock('COMPÉTENCES', v.skills) : ''}${v.languages ? dataBlock('LANGUES', v.languages) : ''}${v.extra ? dataBlock('AUTRES INFORMATIONS', v.extra) : ''}`,
  },
  'cover-letter': {
    fields: {
      fullName: { max: 120 },
      job: { max: 200, required: true, label: 'Poste visé' },
      company: { max: 160, required: true, label: 'Entreprise' },
      profile: { max: 2500, required: true, label: 'Profil et expérience' },
      motivation: { max: 1200 },
      tone: { max: 60 },
    },
    temperature: 0.6,
    maxTokens: 1800,
    prompt: (v) =>
      `Rédige une lettre de motivation en français, prête à envoyer, pour le poste de ${v.job} dans l’entreprise ${v.company}. Ton : ${v.tone || 'professionnel et sincère'}. Commence par « Objet : ... », puis « Madame, Monsieur, », 3 à 4 paragraphes et une formule de politesse. N’invente aucune expérience ni diplôme.${v.fullName ? dataBlock('CANDIDAT', v.fullName) : ''}${dataBlock('PROFIL', v.profile)}${v.motivation ? dataBlock('MOTIVATIONS', v.motivation) : ''}`,
  },
  contract: {
    fields: {
      type: { max: 120, required: true, label: 'Type de contrat' },
      parties: { max: 600, required: true, label: 'Parties' },
      terms: { max: 2500, required: true, label: 'Conditions principales' },
      jurisdiction: { max: 120 },
    },
    temperature: 0.3,
    maxTokens: 3000,
    prompt: (v) =>
      `Rédige un modèle de contrat de type « ${v.type} » en français, avec des articles numérotés : objet, parties, obligations de chaque partie, durée, prix ou contrepartie, résiliation, responsabilité, litiges. Droit applicable : ${v.jurisdiction || 'droit français'}. Termine par la mention : « Modèle indicatif à faire vérifier par un professionnel du droit avant signature. » N’invente pas de clauses contraires aux conditions fournies.${dataBlock('PARTIES', v.parties)}${dataBlock('CONDITIONS', v.terms)}`,
  },
  'doc-translate': {
    fields: {
      text: { max: 24000, required: true, label: 'Texte à traduire' },
      to: { max: 60, required: true, label: 'Langue cible' },
      from: { max: 40 },
    },
    temperature: 0.2,
    maxTokens: 4000,
    prompt: (v) =>
      `Traduis le document ci-dessous de ${v.from || 'la langue détectée'} vers ${v.to}. Conserve la structure (titres, paragraphes, listes, numérotation). Rends uniquement la traduction, sans commentaire ni note.${dataBlock('DOCUMENT', v.text)}`,
  },
  'doc-compare': {
    fields: {
      textA: { max: 16000, required: true, label: 'Premier document' },
      textB: { max: 16000, required: true, label: 'Second document' },
      focus: { max: 200 },
    },
    temperature: 0.3,
    maxTokens: 2600,
    prompt: (v) =>
      `Compare les deux documents ci-dessous en français. Structure : 1) Points communs, 2) Différences principales (avec un tableau si utile), 3) Éléments présents dans un document et absents dans l’autre, 4) Conclusion sur ce qui change concrètement. Reste factuel et cite les documents.${v.focus ? dataBlock('ANGLE DEMANDÉ', v.focus) : ''}${dataBlock('DOCUMENT A', v.textA)}${dataBlock('DOCUMENT B', v.textB)}`,
  },
  'doc-correct': {
    fields: {
      text: { max: 30000, required: true, label: 'Texte à corriger' },
      level: { max: 40 },
    },
    temperature: 0.2,
    maxTokens: 4000,
    prompt: (v) =>
      `Corrige l’orthographe, la grammaire, la conjugaison, la ponctuation et les tournures maladroites du document ci-dessous. Niveau de correction : ${v.level || 'standard'}. Rends d’abord le texte corrigé complet, puis une section « Corrections principales » qui liste les changements importants. Ne change pas le sens.${dataBlock('DOCUMENT', v.text)}`,
  },
  presentation: {
    json: true,
    fields: {
      subject: { max: 300, required: true, label: 'Sujet de la présentation' },
      notes: { max: 3000 },
      slides: { max: 20 },
      style: { max: 60 },
    },
    temperature: 0.5,
    maxTokens: 3000,
    prompt: (v) =>
      `Crée le plan d’une présentation en français sur : ${v.subject}. Style : ${v.style || 'clair et professionnel'}. Réponds avec un objet JSON de la forme {"title":"...","subtitle":"...","slides":[{"title":"...","bullets":["..."],"notes":"..."}]}. Entre 5 et ${Math.min(20, Math.max(5, Number(v.slides) || 8))} diapositives, avec 3 à 5 puces courtes par diapositive et une phrase de notes orales. La première diapositive est un titre, la dernière une conclusion.${v.notes ? dataBlock('NOTES ET CONTENU', v.notes) : ''}`,
  },
  'excel-table': {
    json: true,
    fields: {
      request: { max: 2000, required: true, label: 'Contenu du tableau' },
      sheetName: { max: 40 },
    },
    temperature: 0.3,
    maxTokens: 2600,
    prompt: (v) =>
      `Crée les données d’un tableau destiné à Excel à partir de la demande ci-dessous. Utilise des nombres (pas de texte) pour les valeurs numériques et des dates ISO (AAAA-MM-JJ) pour les dates. Réponds avec un objet JSON de la forme {"columns":["Colonne 1","Colonne 2"],"rows":[["valeur",12]],"notes":"..."}. Limite-toi à 40 lignes maximum.${dataBlock('DEMANDE', v.request)}${v.sheetName ? dataBlock('NOM DE FEUILLE', v.sheetName) : ''}`,
  },
  'csv-analysis': {
    fields: {
      stats: { max: 5000, required: true, label: 'Statistiques du fichier' },
      sample: { max: 4000 },
      question: { max: 300 },
    },
    temperature: 0.3,
    maxTokens: 1800,
    prompt: (v) =>
      `Analyse le fichier CSV à partir des statistiques calculées et d’un échantillon de lignes ci-dessous. Résume : structure du tableau, colonnes importantes, tendances, valeurs manquantes, anomalies ou valeurs extrêmes, et réponds à la question si elle est fournie. N’invente aucune donnée absente.${v.question ? dataBlock('QUESTION', v.question) : ''}${dataBlock('STATISTIQUES', v.stats)}${v.sample ? dataBlock('ÉCHANTILLON', v.sample) : ''}`,
  },
};
