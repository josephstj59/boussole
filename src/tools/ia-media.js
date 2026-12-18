import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { callAI } from '../lib/ai.js';
import { runSkill, AI_NOTE, LANGUAGES } from './ia-shared.js';

async function audioDataUrl(file) {
  const buffer = new Uint8Array(await file.arrayBuffer());
  let mime = file.type || '';
  if (!/^audio\//.test(mime)) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    mime = {
      mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg',
      webm: 'audio/webm', flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/ogg',
    }[ext] || 'audio/mpeg';
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode(...buffer.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

const AUDIO_FIELD = (label = 'Fichier audio') => ({
  id: 'audio', label, type: 'audio', required: true,
  hint: 'MP3, WAV, M4A, OGG, WebM, FLAC ou AAC · 6 Mo maximum (environ 5 minutes en MP3). Votre fichier est envoyé uniquement au relais Boussole pour l’analyse.',
});

const audioNote = 'Transcription et analyse réalisées à partir de l’audio réel envoyé. Relisez les noms propres, chiffres et termes techniques.';

/* ============================ Résumé YouTube ============================= */

const resumeYoutube = aiTool({
  id: 'resumer-video-youtube',
  title: 'Résumer une vidéo YouTube',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Clapperboard',
  accent: 'red',
  description: 'Collez l’adresse d’une vidéo YouTube : le relais Boussole lit les sous-titres accessibles ou, à défaut, la description.',
  keywords: ['résumer youtube', 'résumé vidéo', 'youtube', 'sous-titres', 'transcription vidéo', 'gain de temps'],
  fields: [
    { id: 'url', label: 'Adresse de la vidéo YouTube', type: 'text', required: true, wide: true, placeholder: 'https://www.youtube.com/watch?v=… ou https://youtu.be/…' },
    {
      id: 'mode', label: 'Type de résultat', type: 'select', wide: true, default: 'summary',
      options: [
        { value: 'summary', label: 'Résumé structuré' },
        { value: 'keypoints', label: 'Points clés à puces' },
        { value: 'chapters', label: 'Proposition de chapitres' },
      ],
    },
  ],
  actionLabel: 'Résumer la vidéo',
  progressText: 'Lecture de la vidéo puis résumé par l’IA…',
  resultLabel: 'Résumé de la vidéo',
  requires: ['text'],
  note: 'Le résumé s’appuie sur les sous-titres lorsqu’ils sont accessibles. Si YouTube ne les fournit pas, le résumé repose sur le titre et la description, et l’outil l’indique clairement.',
  async run(values) {
    const res = await callAI('youtube', { url: values.url.trim(), mode: values.mode }, { timeoutMs: 100000 });
    const source = res.video?.source === 'description'
      ? 'Sous-titres non accessibles : le résumé repose uniquement sur le titre et la description de la vidéo (pas sur son contenu parlé).'
      : 'Résumé réalisé à partir des sous-titres accessibles de la vidéo.';
    const meta = [res.video?.title ? `Vidéo : ${res.video.title}${res.video.channel ? ` — ${res.video.channel}` : ''}` : '', source].filter(Boolean).join(' ');
    return {
      text: res.text,
      sources: res.sources,
      fetchedAt: res.fetchedAt,
      note: `${meta} ${AI_NOTE}`,
      files: [{ label: 'Télécharger en .txt', filename: 'resume-youtube.txt', content: res.text, mime: 'text/plain;charset=utf-8' }],
    };
  },
});

/* ============================ Transcription audio ======================== */

const transcrireAudio = aiTool({
  id: 'transcrire-audio',
  title: 'Transcrire un fichier audio',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Mic',
  accent: 'blue',
  description: 'Transforme un enregistrement ou un fichier audio en texte, dans sa langue d’origine.',
  keywords: ['transcrire audio', 'transcription', 'audio en texte', 'mp3', 'enregistrement', 'dictée', 'réunion'],
  fields: [AUDIO_FIELD()],
  actionLabel: 'Transcrire l’audio',
  progressText: 'Transcription de l’audio par l’IA…',
  resultLabel: 'Transcription',
  requires: ['audio'],
  note: audioNote,
  async run(values, ctx) {
    ctx.setProgress('Envoi de l’audio puis transcription…');
    const audio = await audioDataUrl(values.audio);
    const res = await callAI('audio', { mode: 'transcribe', audio }, { timeoutMs: 110000 });
    return {
      text: res.text,
      note: audioNote,
      files: [{ label: 'Télécharger en .txt', filename: 'transcription.txt', content: res.text, mime: 'text/plain;charset=utf-8' }],
    };
  },
});

const resumerEnregistrement = aiTool({
  id: 'resumer-enregistrement',
  title: 'Résumer un enregistrement',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'NotebookText',
  accent: 'yellow',
  description: 'Résume une réunion, un cours ou une note vocale : idée principale, points clés et actions.',
  keywords: ['résumer audio', 'résumé réunion', 'note vocale', 'compte rendu', 'enregistrement', 'podcast'],
  fields: [AUDIO_FIELD('Enregistrement à résumer')],
  actionLabel: 'Résumer l’enregistrement',
  progressText: 'Écoute puis résumé par l’IA…',
  resultLabel: 'Résumé de l’enregistrement',
  requires: ['audio'],
  note: audioNote,
  async run(values, ctx) {
    ctx.setProgress('Envoi de l’audio puis résumé…');
    const audio = await audioDataUrl(values.audio);
    const res = await callAI('audio', { mode: 'summarize', audio }, { timeoutMs: 110000 });
    return { text: res.text, note: audioNote };
  },
});

const identifierLangueAudio = aiTool({
  id: 'identifier-langue-audio',
  title: 'Identifier la langue d’un audio',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Languages',
  accent: 'blue',
  description: 'Détecte la langue principale parlée dans un enregistrement, avec un exemple entendu.',
  keywords: ['langue audio', 'détecter langue', 'quelle langue', 'identification', 'audio', 'parlé'],
  fields: [AUDIO_FIELD()],
  actionLabel: 'Identifier la langue',
  progressText: 'Analyse de la langue parlée…',
  resultLabel: 'Langue détectée',
  requires: ['audio'],
  note: audioNote,
  async run(values) {
    const audio = await audioDataUrl(values.audio);
    const res = await callAI('audio', { mode: 'language', audio }, { timeoutMs: 110000 });
    return { text: res.text, note: audioNote };
  },
});

const traduireTranscription = aiTool({
  id: 'traduire-transcription',
  title: 'Traduire une transcription audio',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Languages',
  accent: 'yellow',
  description: 'Transcrit puis traduit un audio vers la langue de votre choix.',
  keywords: ['traduire audio', 'traduction transcription', 'audio', 'langue', 'sous-titres', 'traduire vidéo'],
  fields: [
    AUDIO_FIELD(),
    { id: 'language', label: 'Langue cible', type: 'select', required: true, default: 'anglais', options: LANGUAGES.map((lang) => ({ value: lang, label: lang[0].toUpperCase() + lang.slice(1) })) },
  ],
  actionLabel: 'Traduire l’audio',
  progressText: 'Transcription puis traduction par l’IA…',
  resultLabel: 'Traduction',
  requires: ['audio'],
  note: 'Traduction automatique d’après la transcription : relisez les termes importants.',
  async run(values) {
    const audio = await audioDataUrl(values.audio);
    const res = await callAI('audio', { mode: 'translate', audio, language: values.language }, { timeoutMs: 110000 });
    return {
      text: res.text,
      note: AI_NOTE,
      files: [{ label: 'Télécharger en .txt', filename: 'traduction-audio.txt', content: res.text, mime: 'text/plain;charset=utf-8' }],
    };
  },
});

const genererSousTitres = aiTool({
  id: 'generer-sous-titres',
  title: 'Générer des sous-titres',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Type',
  accent: 'red',
  description: 'Crée un fichier de sous-titres SRT à partir d’un fichier audio (en français).',
  keywords: ['sous-titres', 'srt', 'subtitles', 'audio', 'vidéo', 'accessibilité', 'transcription'],
  fields: [AUDIO_FIELD()],
  actionLabel: 'Générer les sous-titres',
  progressText: 'Transcription et création des sous-titres…',
  resultLabel: 'Sous-titres SRT',
  requires: ['audio'],
  note: 'Les horodatages sont estimés par le modèle IA : vérifiez la synchronisation dans votre lecteur vidéo avant de publier.',
  async run(values) {
    const audio = await audioDataUrl(values.audio);
    const res = await callAI('audio', { mode: 'subtitles', audio }, { timeoutMs: 110000 });
    return {
      text: res.text,
      note: 'Sous-titres générés par IA : vérifiez la synchronisation et l’orthographe avant publication.',
      files: [{ label: 'Télécharger le fichier .srt', filename: 'sous-titres.srt', content: res.text, mime: 'application/x-subrip;charset=utf-8' }],
    };
  },
});

/* ============================ Scripts et idées vidéo ===================== */

const scriptsVideo = aiTool({
  id: 'generer-scripts-video',
  title: 'Générer des scripts vidéo',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Film',
  accent: 'blue',
  description: 'Écrit un script vidéo structuré (accroche, développement, conclusion) pour YouTube, TikTok ou Shorts.',
  keywords: ['script vidéo', 'script youtube', 'tiktok', 'shorts', 'scénario', 'vidéo', 'créateur'],
  fields: [
    { id: 'topic', label: 'Sujet de la vidéo', type: 'text', required: true, wide: true, placeholder: 'Ex. : 5 habitudes qui améliorent le sommeil' },
    { id: 'duration', label: 'Durée visée', type: 'select', default: '60 s', options: ['30 s', '60 s', '2 min', '3 min', '5 min', '8 min'].map((value) => ({ value, label: value })) },
    {
      id: 'style', label: 'Style', type: 'select', default: 'éducatif',
      options: ['éducatif', 'divertissant', 'storytelling', 'vlog', 'tutoriel', 'publicitaire'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    { id: 'audience', label: 'Public visé (facultatif)', type: 'text', placeholder: 'Ex. : étudiants, débutants en cuisine, parents' },
  ],
  actionLabel: 'Écrire le script',
  progressText: 'Écriture du script par l’IA…',
  resultLabel: 'Script vidéo',
  requires: ['text'],
  note: AI_NOTE,
  async run(values) {
    const res = await runSkill('script-video', { topic: values.topic, duration: values.duration, style: values.style, audience: values.audience || '' });
    return { text: res.text, note: AI_NOTE, files: [{ label: 'Télécharger en .txt', filename: 'script-video.txt', content: res.text, mime: 'text/plain;charset=utf-8' }] };
  },
});

const ideesVideos = aiTool({
  id: 'generer-idees-videos',
  title: 'Générer des idées de vidéos',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Lightbulb',
  accent: 'yellow',
  description: 'Propose des idées de vidéos variées et concrètes pour votre chaîne ou vos réseaux.',
  keywords: ['idées vidéos', 'idées youtube', 'inspiration', 'contenu', 'chaîne', 'tiktok', 'planning'],
  fields: [
    { id: 'theme', label: 'Thème de la chaîne ou du compte', type: 'text', required: true, wide: true, placeholder: 'Ex. : cuisine rapide et économique' },
    { id: 'audience', label: 'Public visé (facultatif)', type: 'text', placeholder: 'Ex. : étudiants, familles, débutants' },
    { id: 'count', label: 'Nombre d’idées', type: 'select', default: '10', options: ['5', '10', '15'].map((value) => ({ value, label: value })) },
  ],
  actionLabel: 'Proposer des idées',
  progressText: 'Recherche d’idées par l’IA…',
  resultLabel: 'Idées de vidéos',
  requires: ['text'],
  note: AI_NOTE,
  async run(values) {
    const res = await runSkill('video-ideas', { theme: values.theme, audience: values.audience || '', count: values.count });
    return { text: res.text, note: AI_NOTE };
  },
});

const descriptionsYoutube = aiTool({
  id: 'generer-descriptions-youtube',
  title: 'Générer des descriptions YouTube',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'NotebookPen',
  accent: 'blue',
  description: 'Rédige une description YouTube optimisée : accroche, résumé, chapitres et mots-clés.',
  keywords: ['description youtube', 'description vidéo', 'seo youtube', 'youtube', 'référencement vidéo'],
  fields: [
    { id: 'title', label: 'Titre de la vidéo', type: 'text', required: true, wide: true, placeholder: 'Ex. : 5 habitudes qui améliorent le sommeil' },
    { id: 'topic', label: 'Contenu de la vidéo', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Résumez ce que montre la vidéo, les points abordés, les liens ou mentions à ajouter.' },
    { id: 'keywords', label: 'Mots-clés (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : sommeil, routine, bien-être' },
  ],
  actionLabel: 'Rédiger la description',
  progressText: 'Rédaction de la description…',
  resultLabel: 'Description YouTube',
  requires: ['text'],
  note: AI_NOTE,
  async run(values) {
    const res = await runSkill('youtube-desc', { title: values.title, topic: values.topic, keywords: values.keywords || '' });
    return { text: res.text, note: AI_NOTE, files: [{ label: 'Télécharger en .txt', filename: 'description-youtube.txt', content: res.text, mime: 'text/plain;charset=utf-8' }] };
  },
});

const titresAccrocheurs = aiTool({
  id: 'generer-titres-accrocheurs',
  title: 'Générer des titres accrocheurs',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Megaphone',
  accent: 'red',
  description: 'Propose des titres courts et accrocheurs adaptés à YouTube, TikTok, Instagram ou LinkedIn.',
  keywords: ['titre accrocheur', 'titre vidéo', 'youtube', 'tiktok', 'instagram', 'linkedin', 'copywriting'],
  fields: [
    { id: 'topic', label: 'Sujet', type: 'text', required: true, wide: true, placeholder: 'Ex. : 5 habitudes qui améliorent le sommeil' },
    { id: 'platform', label: 'Plateforme', type: 'select', default: 'YouTube', options: ['YouTube', 'TikTok', 'Instagram', 'LinkedIn', 'blog'].map((value) => ({ value, label: value })) },
    { id: 'count', label: 'Nombre de titres', type: 'select', default: '10', options: ['5', '10', '15'].map((value) => ({ value, label: value })) },
  ],
  actionLabel: 'Proposer des titres',
  progressText: 'Recherche de titres par l’IA…',
  resultLabel: 'Titres proposés',
  requires: ['text'],
  note: AI_NOTE,
  async run(values) {
    const res = await runSkill('catchy-titles', { topic: values.topic, platform: values.platform, count: values.count });
    return { text: res.text, note: AI_NOTE };
  },
});

const scriptsPodcast = aiTool({
  id: 'generer-scripts-podcast',
  title: 'Générer des scripts de podcast',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Podcast',
  accent: 'yellow',
  description: 'Écrit un script de podcast avec introduction, relances, segments et conclusion.',
  keywords: ['podcast', 'script podcast', 'émission', 'audio', 'interview', 'épisode'],
  fields: [
    { id: 'topic', label: 'Sujet du podcast', type: 'text', required: true, wide: true, placeholder: 'Ex. : le travail hybride en 2026' },
    { id: 'duration', label: 'Durée visée', type: 'select', default: '15 min', options: ['5 min', '10 min', '15 min', '20 min', '30 min'].map((value) => ({ value, label: value })) },
    { id: 'hosts', label: 'Nombre d’intervenants', type: 'select', default: '2', options: [{ value: '1', label: '1 (seul)' }, { value: '2', label: '2' }, { value: '3', label: '3' }] },
    {
      id: 'style', label: 'Style', type: 'select', default: 'conversation décontractée',
      options: ['conversation décontractée', 'interview', 'éducatif', 'humoristique', 'documentaire'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
  ],
  actionLabel: 'Écrire le script du podcast',
  progressText: 'Écriture du script par l’IA…',
  resultLabel: 'Script du podcast',
  requires: ['text'],
  note: AI_NOTE,
  async run(values) {
    const res = await runSkill('podcast-script', { topic: values.topic, duration: values.duration, hosts: values.hosts, style: values.style });
    return { text: res.text, note: AI_NOTE, files: [{ label: 'Télécharger en .txt', filename: 'script-podcast.txt', content: res.text, mime: 'text/plain;charset=utf-8' }] };
  },
});

/* ============================= Voix synthétique ========================== */

const voixSynthetique = aiTool({
  id: 'creer-voix-synthetique',
  title: 'Créer une voix synthétique',
  category: AI_CATEGORY,
  family: 'media',
  icon: 'Headphones',
  accent: 'blue',
  description: 'Transforme un texte (2 000 caractères maximum) en voix audio téléchargeable.',
  keywords: ['voix', 'text to speech', 'tts', 'synthèse vocale', 'audio', 'lire un texte', 'voix ia'],
  fields: [
    { id: 'text', label: 'Texte à lire', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Écrivez ou collez le texte à dire (2 000 caractères maximum).', hint: 'Utilisez la ponctuation pour guider le rythme. 2 000 caractères maximum.' },
    {
      id: 'voice', label: 'Voix', type: 'select', wide: true, default: 'Kore',
      options: [
        { value: 'Kore', label: 'Kore — douce et posée' },
        { value: 'Puck', label: 'Puck — enjouée' },
        { value: 'Charon', label: 'Charon — grave' },
        { value: 'Fenrir', label: 'Fenrir — affirmée' },
        { value: 'Aoede', label: 'Aoede — claire' },
        { value: 'Leda', label: 'Leda — jeune' },
        { value: 'Zephyr', label: 'Zephyr — lumineuse' },
        { value: 'Orus', label: 'Orus — assurée' },
      ],
    },
  ],
  actionLabel: 'Générer la voix',
  progressText: 'Synthèse vocale en cours…',
  resultLabel: 'Voix générée',
  requires: ['tts'],
  note: 'Voix générée par IA à partir du texte fourni. Écoutez le résultat avant de l’utiliser.',
  async run(values, ctx) {
    if (values.text.length > 2000) throw new Error('Texte trop long : 2 000 caractères maximum pour la synthèse vocale.');
    ctx.setProgress('Synthèse vocale en cours…');
    const res = await callAI('tts', { text: values.text, voice: values.voice }, { timeoutMs: 100000 });
    if (!res.audio) throw new Error('Le modèle n’a pas renvoyé d’audio exploitable. Réessayez.');
    return {
      audio: res.audio,
      text: values.text,
      note: `Voix générée par IA${res.model ? ` (${res.model})` : ''}. Écoutez le résultat avant de l’utiliser.`,
      filename: 'voix-boussole',
    };
  },
});

export const mediaTools = [
  resumeYoutube,
  transcrireAudio,
  resumerEnregistrement,
  identifierLangueAudio,
  traduireTranscription,
  genererSousTitres,
  scriptsVideo,
  ideesVideos,
  descriptionsYoutube,
  titresAccrocheurs,
  scriptsPodcast,
  voixSynthetique,
];
