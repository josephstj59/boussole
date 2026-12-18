/* Compétences IA — quotidien (cuisine, voyage, budget, révision, sport…). */

import { dataBlock } from './util.js';

export const DAILY_SKILLS = {
  recipe: {
    fields: {
      ingredients: { max: 1200, required: true, label: 'Ingrédients disponibles' },
      diet: { max: 120 },
      time: { max: 60 },
      servings: { max: 20 },
      notes: { max: 400 },
    },
    temperature: 0.7,
    maxTokens: 2000,
    prompt: (v) =>
      `Propose 3 recettes de cuisine réalisables avec les ingrédients et contraintes ci-dessous. Pour chaque recette : nom, temps de préparation et de cuisson, ingrédients avec quantités, étapes numérotées. Signale les ingrédients de base qui manquent.${dataBlock('INGRÉDIENTS', v.ingredients)}${v.diet ? dataBlock('RÉGIME OU CONTRAINTES', v.diet) : ''}${v.time ? dataBlock('TEMPS DISPONIBLE', v.time) : ''}${v.servings ? dataBlock('NOMBRE DE PERSONNES', v.servings) : ''}${v.notes ? dataBlock('NOTES', v.notes) : ''}`,
  },
  'weekly-menu': {
    fields: {
      preferences: { max: 1200, required: true, label: 'Préférences et habitudes' },
      restrictions: { max: 300 },
      budget: { max: 60 },
      people: { max: 20 },
    },
    temperature: 0.6,
    maxTokens: 2600,
    prompt: (v) =>
      `Compose un menu équilibré pour 7 jours (déjeuner et dîner) en français. Présente un tableau par jour, puis une liste de courses organisée par rayon. Adapte les portions au nombre de personnes indiqué.${dataBlock('PRÉFÉRENCES', v.preferences)}${v.restrictions ? dataBlock('RESTRICTIONS OU ALLERGIES', v.restrictions) : ''}${v.budget ? dataBlock('BUDGET', v.budget) : ''}${v.people ? dataBlock('PERSONNES', v.people) : ''}`,
  },
  'shopping-list': {
    fields: {
      context: { max: 2000, required: true, label: 'Repas, habitudes ou produits souhaités' },
      people: { max: 20 },
      budget: { max: 60 },
    },
    temperature: 0.5,
    maxTokens: 1800,
    prompt: (v) =>
      `Prépare une liste de courses organisée par rayon (fruits et légumes, épicerie, frais, boissons, entretien…), avec des quantités estimées et des alternatives économiques quand c’est utile.${dataBlock('BESOINS', v.context)}${v.people ? dataBlock('PERSONNES', v.people) : ''}${v.budget ? dataBlock('BUDGET', v.budget) : ''}`,
  },
  'travel-assistant': {
    fields: {
      destination: { max: 200, required: true, label: 'Destination' },
      dates: { max: 120 },
      budget: { max: 80 },
      travelers: { max: 80 },
      interests: { max: 400 },
      notes: { max: 800 },
    },
    temperature: 0.6,
    maxTokens: 2400,
    prompt: (v) =>
      `Prépare des conseils pratiques pour un voyage à ${v.destination}. Aborde : la meilleure période selon les dates, le budget estimatif, les transports, l’hébergement, les activités selon les centres d’intérêt, la sécurité et les documents à vérifier avant le départ. Signale clairement les informations à vérifier auprès de sources officielles (formalités, sécurité, météo). N’invente pas de prix exacts.${v.dates ? dataBlock('DATES', v.dates) : ''}${v.budget ? dataBlock('BUDGET', v.budget) : ''}${v.travelers ? dataBlock('VOYAGEURS', v.travelers) : ''}${v.interests ? dataBlock('CENTRES D’INTÉRÊT', v.interests) : ''}${v.notes ? dataBlock('NOTES', v.notes) : ''}`,
  },
  itinerary: {
    fields: {
      destination: { max: 200, required: true, label: 'Destination' },
      days: { max: 20 },
      style: { max: 120 },
      budget: { max: 80 },
      musts: { max: 600 },
    },
    temperature: 0.6,
    maxTokens: 2800,
    prompt: (v) =>
      `Crée un itinéraire jour par jour pour ${v.destination} sur ${Math.min(30, Math.max(1, Number(v.days) || 3))} jour(s). Pour chaque jour : matin, après-midi, soir, temps de trajet approximatif et un conseil pratique. Style de voyage : ${v.style || 'équilibré'}. Ne prétends pas connaître les horaires ou tarifs exacts : indique de vérifier sur place.${v.budget ? dataBlock('BUDGET', v.budget) : ''}${v.musts ? dataBlock('INCONTOURNABLES', v.musts) : ''}`,
  },
  budget: {
    fields: {
      income: { max: 60 },
      expenses: { max: 2500, required: true, label: 'Revenus et dépenses' },
      goal: { max: 300 },
    },
    temperature: 0.4,
    maxTokens: 2000,
    prompt: (v) =>
      `Analyse le budget personnel ci-dessous. Présente un tableau des dépenses par catégorie avec la part du revenu, le montant restant ou le déficit, puis 3 à 5 recommandations concrètes et réalistes. Rappelle en une phrase que ce n’est pas un conseil financier personnalisé.${v.income ? dataBlock('REVENUS', v.income) : ''}${dataBlock('DÉPENSES', v.expenses)}${v.goal ? dataBlock('OBJECTIF', v.goal) : ''}`,
  },
  'day-plan': {
    fields: {
      tasks: { max: 2000, required: true, label: 'Tâches et contraintes' },
      hours: { max: 60 },
      energy: { max: 120 },
      constraints: { max: 400 },
    },
    temperature: 0.5,
    maxTokens: 1800,
    prompt: (v) =>
      `Organise une journée réaliste en français. Propose des créneaux horaires (début et fin), des pauses, les tâches prioritaires et une marge de sécurité. Regroupe les tâches similaires et place les tâches exigeantes au moment où l’énergie est la plus haute.${dataBlock('TÂCHES', v.tasks)}${v.hours ? dataBlock('HEURES DISPONIBLES', v.hours) : ''}${v.energy ? dataBlock('ÉNERGIE', v.energy) : ''}${v.constraints ? dataBlock('CONTRAINTES', v.constraints) : ''}`,
  },
  revision: {
    fields: {
      subject: { max: 200, required: true, label: 'Matière ou sujet' },
      notes: { max: 6000, required: true, label: 'Cours ou notes' },
      duration: { max: 60 },
      level: { max: 60 },
    },
    temperature: 0.5,
    maxTokens: 2600,
    prompt: (v) =>
      `Prépare une séance de révision sur « ${v.subject} » à partir du cours ci-dessous. Structure : 1) Objectifs, 2) Plan de révision adapté à la durée (${v.duration || '1 heure'}), 3) Fiche de synthèse, 4) Quiz de 5 questions avec réponses, 5) 5 flashcards recto/verso. Niveau : ${v.level || 'collège ou lycée'}. Appuie-toi uniquement sur le cours fourni.${dataBlock('COURS', v.notes)}`,
  },
  'sport-program': {
    fields: {
      goal: { max: 200, required: true, label: 'Objectif sportif' },
      level: { max: 60 },
      days: { max: 20 },
      equipment: { max: 200 },
      constraints: { max: 300 },
    },
    temperature: 0.5,
    maxTokens: 2400,
    prompt: (v) =>
      `Élabore un programme sportif hebdomadaire sur ${Math.min(7, Math.max(1, Number(v.days) || 3))} jour(s) pour l’objectif suivant : ${v.goal}. Niveau : ${v.level || 'débutant'}. Pour chaque séance : échauffement, exercices avec séries, répétitions ou durée et repos, étirements, puis jours de repos. Ajoute une mention de prudence : consulter un médecin en cas de problème de santé ou de douleur.${v.equipment ? dataBlock('MATÉRIEL', v.equipment) : ''}${v.constraints ? dataBlock('CONTRAINTES', v.constraints) : ''}`,
  },
  gardening: {
    fields: {
      region: { max: 120 },
      month: { max: 40 },
      plants: { max: 300 },
      question: { max: 1200, required: true, label: 'Question de jardinage' },
    },
    temperature: 0.5,
    maxTokens: 1800,
    prompt: (v) =>
      `Conseille en jardinage en français. Tiens compte du mois (${v.month || 'actuel'}), de la région (${v.region || 'France'}) et des plantes concernées (${v.plants || 'non précisées'}). Donne des étapes concrètes, les risques (gel, sécheresse, maladies) et les gestes à éviter.${dataBlock('QUESTION', v.question)}`,
  },
  'pet-assistant': {
    fields: {
      animal: { max: 80, required: true, label: 'Animal' },
      age: { max: 40 },
      question: { max: 1200, required: true, label: 'Question' },
    },
    temperature: 0.4,
    maxTokens: 1600,
    prompt: (v) =>
      `Donne des conseils pratiques et bienveillants pour un animal : ${v.animal}${v.age ? ` (${v.age})` : ''}. Réponds à la question ci-dessous. Ne remplace pas un vétérinaire : indique clairement quand une consultation est nécessaire, et signale les signes d’urgence.${dataBlock('QUESTION', v.question)}`,
  },
  'task-list': {
    fields: {
      project: { max: 300, required: true, label: 'Projet ou objectif' },
      deadline: { max: 80 },
      context: { max: 1200 },
    },
    temperature: 0.5,
    maxTokens: 1800,
    prompt: (v) =>
      `Décompose le projet « ${v.project} » en une liste de tâches concrètes et ordonnées. Présente des cases à cocher, une estimation de durée et une priorité (haute, moyenne, basse) pour chaque tâche. Regroupe par étapes.${v.deadline ? dataBlock('ÉCHÉANCE', v.deadline) : ''}${v.context ? dataBlock('CONTEXTE', v.context) : ''}`,
  },
  diy: {
    fields: {
      project: { max: 300, required: true, label: 'Projet de bricolage' },
      materials: { max: 400 },
      level: { max: 60 },
      question: { max: 800 },
    },
    temperature: 0.4,
    maxTokens: 2000,
    prompt: (v) =>
      `Guide pas à pas pour le bricolage suivant : ${v.project}. Niveau : ${v.level || 'débutant'}. Liste le matériel et les outils, les étapes numérotées, les précautions de sécurité (électricité, gaz, outils, hauteur) et les erreurs fréquentes à éviter. Si une intervention exige un professionnel, dis-le clairement.${v.materials ? dataBlock('MATÉRIEL DISPONIBLE', v.materials) : ''}${v.question ? dataBlock('QUESTION', v.question) : ''}`,
  },
  'product-compare': {
    fields: {
      products: { max: 1500, required: true, label: 'Produits à comparer' },
      criteria: { max: 500 },
      usage: { max: 300 },
    },
    temperature: 0.4,
    maxTokens: 2000,
    prompt: (v) =>
      `Compare les produits décrits ci-dessous. Présente un tableau avec les critères utiles, les avantages et inconvénients de chaque produit, puis une recommandation selon l’usage prévu. Utilise uniquement les informations fournies : ne prétends pas connaître les prix ou disponibilités actuels.${dataBlock('PRODUITS', v.products)}${v.criteria ? dataBlock('CRITÈRES', v.criteria) : ''}${v.usage ? dataBlock('USAGE PRÉVU', v.usage) : ''}`,
  },
};
