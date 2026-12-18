import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { callAI } from '../lib/ai.js';
import { compressImage, upscaleImage } from '../lib/doc-tools.js';
import { fileToDataURL } from '../lib/toolkit.js';
import { jsonFromResult, AI_NOTE } from './ia-shared.js';

const imageNote = (res, extra = '') => {
  const model = res.model ? ` (${res.model})` : '';
  return `Image générée par IA${model}. Vérifiez les détails et les éventuelles erreurs de texte avant usage.${extra ? ` ${extra}` : ''}`;
};

async function imageDataUrl(file, options = {}) {
  const { dataUrl } = await compressImage(file, { maxDim: 1400, quality: 0.88, ...options });
  return dataUrl;
}

/* ============================ Générateur d’images ======================== */

const generateurImages = aiTool({
  id: 'generateur-images',
  title: 'Générateur d’images IA',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'ImagePlus',
  accent: 'red',
  description: 'Décrivez une image en quelques mots : le modèle IA la crée dans le format choisi.',
  keywords: ['générer image', 'image ia', 'créer image', 'dessin', 'illustration', 'nano banana', 'photo ia', 'texte vers image'],
  fields: [
    { id: 'prompt', label: 'Description de l’image', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : un renard roux dans une forêt enneigée au lever du soleil, illustration douce', hint: 'Décrivez le sujet, le décor, l’ambiance et les couleurs souhaitées.' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'libre',
      options: [
        { value: 'libre', label: 'Libre' }, { value: 'photoréaliste', label: 'Photoréaliste' },
        { value: 'illustration', label: 'Illustration' }, { value: 'aquarelle', label: 'Aquarelle' },
        { value: '3D', label: 'Rendu 3D' }, { value: 'minimaliste', label: 'Minimaliste' },
        { value: 'rétro', label: 'Rétro' }, { value: 'anime', label: 'Anime' },
        { value: 'cinématographique', label: 'Cinématographique' },
      ],
    },
    {
      id: 'aspectRatio', label: 'Format', type: 'select', default: '1:1',
      options: [
        { value: '1:1', label: 'Carré (1:1)' }, { value: '4:3', label: 'Paysage (4:3)' }, { value: '3:2', label: 'Photo (3:2)' },
        { value: '16:9', label: 'Large (16:9)' }, { value: '9:16', label: 'Portrait mobile (9:16)' },
        { value: '2:3', label: 'Portrait (2:3)' }, { value: '3:4', label: 'Portrait (3:4)' },
      ],
    },
  ],
  actionLabel: 'Générer l’image',
  progressText: 'Création de l’image en cours…',
  resultLabel: 'Image générée',
  requires: ['image'],
  note: imageNote({}),
  async run(values) {
    const res = await callAI('image', { preset: 'free', prompt: values.prompt, style: values.style, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: values.prompt, text: res.text || '', note: imageNote(res), filename: 'image-generee' };
  },
});

/* ========================= Suppression d’arrière-plan ==================== */

const supprimerArrierePlan = aiTool({
  id: 'supprimer-arriere-plan',
  title: 'Suppression intelligente d’arrière-plan',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Scissors',
  accent: 'blue',
  description: 'Demandez au modèle IA de retirer l’arrière-plan d’une photo et de le remplacer par un fond uni.',
  keywords: ['supprimer fond', 'enlever arrière-plan', 'détourer', 'detourage', 'fond blanc', 'photo produit'],
  fields: [
    { id: 'image', label: 'Image à détacher', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum. L’image est compressée dans votre navigateur avant l’envoi.' },
  ],
  actionLabel: 'Retirer l’arrière-plan',
  progressText: 'Traitement de l’image par l’IA…',
  resultLabel: 'Image sans arrière-plan',
  requires: ['image'],
  note: 'Le modèle IA remplace l’arrière-plan par un fond uni (souvent blanc) ; il ne produit pas toujours une transparence réelle. Vérifiez le résultat avant de l’utiliser.',
  async run(values) {
    const dataUrl = await imageDataUrl(values.image, { maxDim: 1280 });
    const res = await callAI('image', { preset: 'remove-bg', image: dataUrl }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Image avec arrière-plan retiré', text: res.text || '', note: imageNote(res, 'Le fond peut être blanc uni plutôt que transparent.'), filename: 'image-sans-fond' };
  },
});

/* ============================ Amélioration d’image ======================= */

const ameliorerImage = aiTool({
  id: 'ameliorer-image',
  title: 'Amélioration de la qualité d’image',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Sparkles',
  accent: 'yellow',
  description: 'Retouche une photo avec l’IA : netteté, éclairage, contraste et réduction du bruit.',
  keywords: ['améliorer image', 'améliorer photo', 'retouche', 'netteté', 'qualité photo', 'restaurer photo'],
  fields: [
    { id: 'image', label: 'Image à améliorer', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum.' },
    { id: 'prompt', label: 'Consigne supplémentaire (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : rendre le ciel plus lumineux, réduire le bruit dans l’ombre' },
  ],
  actionLabel: 'Améliorer l’image',
  progressText: 'Amélioration de l’image par l’IA…',
  resultLabel: 'Image améliorée',
  requires: ['image'],
  note: 'Le modèle IA retouche l’image sans changer le sujet ni le cadrage. Le rendu peut différer légèrement de l’original.',
  async run(values) {
    const dataUrl = await imageDataUrl(values.image);
    const res = await callAI('image', { preset: 'enhance', prompt: values.prompt || '', image: dataUrl }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Image améliorée', text: res.text || '', note: imageNote(res), filename: 'image-amelioree' };
  },
});

/* ============================== Agrandissement =========================== */

const agrandirImage = aiTool({
  id: 'agrandir-image',
  title: 'Agrandissement d’image',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'ImageUp',
  accent: 'blue',
  description: 'Agrandit une image (2×, 3× ou 4×) directement dans votre navigateur, sans envoi.',
  keywords: ['agrandir image', 'upscale', 'augmenter résolution', 'plus grand', 'haute définition', 'redimensionner'],
  fields: [
    { id: 'image', label: 'Image à agrandir', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum. Traitement 100 % local, aucun envoi.' },
    {
      id: 'factor', label: 'Facteur d’agrandissement', type: 'select', default: '2',
      options: [{ value: '2', label: '2×' }, { value: '3', label: '3×' }, { value: '4', label: '4×' }],
    },
  ],
  actionLabel: 'Agrandir l’image',
  progressText: 'Agrandissement local en cours…',
  resultLabel: 'Image agrandie',
  requires: [],
  local: true,
  note: 'Agrandissement local par interpolation haute qualité (canvas), sans IA : pratique pour une impression ou un affichage plus grand, mais aucune donnée n’est inventée.',
  async run(values) {
    const source = await fileToDataURL(values.image);
    const out = await upscaleImage(source, Number(values.factor) || 2, 4096);
    return {
      image: { dataUrl: out.dataUrl, mimeType: 'image/png' },
      imageAlt: 'Image agrandie',
      text: `Image agrandie : ${out.width} × ${out.height} pixels (×${values.factor}).`,
      note: 'Agrandissement local par interpolation (canvas), sans IA. Le fichier est téléchargeable en PNG.',
      filename: `image-agrandie-x${values.factor}`,
    };
  },
});

/* ================================= Logos ================================= */

const generateurLogos = aiTool({
  id: 'generateur-logos',
  title: 'Générateur de logos',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'PenLine',
  accent: 'red',
  description: 'Crée un logo à partir du nom de la marque, de l’activité et du style souhaité.',
  keywords: ['logo', 'générer logo', 'créer logo', 'marque', 'identité visuelle', 'emblème'],
  fields: [
    { id: 'prompt', label: 'Nom et activité', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : boulangerie artisanale « Pain & Blé », style rustique et chaleureux' },
    { id: 'aspectRatio', label: 'Format', type: 'select', default: '1:1', options: [{ value: '1:1', label: 'Carré (1:1)' }, { value: '4:3', label: 'Paysage (4:3)' }, { value: '16:9', label: 'Bannière (16:9)' }] },
  ],
  actionLabel: 'Créer le logo',
  progressText: 'Création du logo…',
  resultLabel: 'Logo généré',
  requires: ['image'],
  note: 'Le modèle IA crée une proposition visuelle ; vérifiez qu’elle n’évoque pas une marque existante avant de l’utiliser.',
  async run(values) {
    const res = await callAI('image', { preset: 'logo', prompt: values.prompt, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Logo généré', text: res.text || '', note: imageNote(res), filename: 'logo-genere' };
  },
});

/* ============================== Fonds d’écran =========================== */

const generateurFondsEcran = aiTool({
  id: 'generateur-fonds-ecran',
  title: 'Générateur de fonds d’écran',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Wallpaper',
  accent: 'blue',
  description: 'Crée un fond d’écran pour ordinateur ou téléphone dans le format et le style choisis.',
  keywords: ['fond d’écran', 'wallpaper', 'arrière-plan', 'fond téléphone', 'fond bureau', 'image paysage'],
  fields: [
    { id: 'prompt', label: 'Ambiance souhaitée', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : montagnes brumeuses au lever du soleil, tons pastel' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'épuré',
      options: ['épuré', 'abstrait', 'nature', 'minimaliste', 'néon', 'rétro', '3D', 'photographique'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    {
      id: 'aspectRatio', label: 'Format', type: 'select', default: '16:9',
      options: [
        { value: '16:9', label: 'Ordinateur (16:9)' }, { value: '9:16', label: 'Téléphone (9:16)' },
        { value: '4:3', label: 'Écran 4:3' }, { value: '3:2', label: 'Photo 3:2' }, { value: '21:9', label: 'Ultra-large (21:9)' },
      ],
    },
  ],
  actionLabel: 'Générer le fond d’écran',
  progressText: 'Création du fond d’écran…',
  resultLabel: 'Fond d’écran généré',
  requires: ['image'],
  note: 'Fond d’écran généré par IA : vérifiez la résolution et les détails avant de l’utiliser.',
  async run(values) {
    const res = await callAI('image', { preset: 'wallpaper', prompt: values.prompt, style: values.style, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Fond d’écran généré', text: res.text || '', note: imageNote(res), filename: 'fond-ecran' };
  },
});

/* ============================ Photos de profil =========================== */

const generateurPhotosProfil = aiTool({
  id: 'generateur-photos-profil',
  title: 'Générateur de photos de profil',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'UserRound',
  accent: 'yellow',
  description: 'Imagine une photo de profil pour un réseau social, un avatar ou une chaîne.',
  keywords: ['photo de profil', 'avatar', 'pp', 'profil', 'réseaux sociaux', 'portrait ia'],
  fields: [
    { id: 'prompt', label: 'Description du profil', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : développeuse souriante, lunettes rondes, fond bleu doux, lumière naturelle' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'naturel',
      options: ['naturel', 'professionnel', 'artistique', 'cartoon', 'rétro', 'cinématographique'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    { id: 'aspectRatio', label: 'Format', type: 'select', default: '1:1', options: [{ value: '1:1', label: 'Carré (1:1)' }, { value: '4:5', label: 'Portrait réseau (4:5)' }] },
  ],
  actionLabel: 'Générer la photo de profil',
  progressText: 'Création de la photo de profil…',
  resultLabel: 'Photo de profil générée',
  requires: ['image'],
  note: 'Image générée par IA : elle ne représente pas une personne réelle. Évitez de l’utiliser pour tromper quelqu’un.',
  async run(values) {
    const res = await callAI('image', { preset: 'profile', prompt: values.prompt, style: values.style, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Photo de profil générée', text: res.text || '', note: imageNote(res), filename: 'photo-profil' };
  },
});

/* ========================= Miniatures YouTube ============================ */

const generateurMiniatures = aiTool({
  id: 'generateur-miniatures-youtube',
  title: 'Générateur de miniatures YouTube',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Clapperboard',
  accent: 'red',
  description: 'Crée une miniature accrocheuse pour une vidéo YouTube au format 16:9.',
  keywords: ['miniature youtube', 'thumbnail', 'vignette', 'youtube', 'miniature vidéo', 'couverture vidéo'],
  fields: [
    { id: 'prompt', label: 'Sujet de la vidéo', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : tester 3 setups gaming à moins de 800 €, ambiance énergique' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'énergique',
      options: ['énergique', 'épuré', 'dramatique', 'drôle', 'rétro gaming', 'minimaliste'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    { id: 'aspectRatio', label: 'Format', type: 'select', default: '16:9', options: [{ value: '16:9', label: 'YouTube (16:9)' }, { value: '4:3', label: 'Ancien format (4:3)' }] },
  ],
  actionLabel: 'Créer la miniature',
  progressText: 'Création de la miniature…',
  resultLabel: 'Miniature générée',
  requires: ['image'],
  note: 'Le modèle IA laisse généralement de l’espace pour un titre court. Ajoutez votre titre dans votre logiciel de montage pour un rendu net.',
  async run(values) {
    const res = await callAI('image', { preset: 'thumbnail', prompt: values.prompt, style: values.style, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Miniature YouTube générée', text: res.text || '', note: imageNote(res), filename: 'miniature-youtube' };
  },
});

/* ============================ Générateur d’affiches ====================== */

const generateurAffiches = aiTool({
  id: 'generateur-affiches',
  title: 'Générateur d’affiches',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Sticker',
  accent: 'blue',
  description: 'Imagine une affiche pour un événement, une vente, un concert ou une association.',
  keywords: ['affiche', 'poster', 'flyer', 'événement', 'concert', 'vente', 'communication'],
  fields: [
    { id: 'prompt', label: 'Sujet et informations de l’affiche', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : fête de quartier le 12 juillet, musique, stands de nourriture, ambiance joyeuse et colorée' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'moderne',
      options: ['moderne', 'rétro', 'minimaliste', 'illustré', 'typographique', 'cinématographique'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    {
      id: 'aspectRatio', label: 'Format', type: 'select', default: '2:3',
      options: [{ value: '2:3', label: 'Affiche (2:3)' }, { value: '3:4', label: 'Portrait (3:4)' }, { value: '4:5', label: 'Réseaux sociaux (4:5)' }, { value: '1:1', label: 'Carré (1:1)' }],
    },
  ],
  actionLabel: 'Créer l’affiche',
  progressText: 'Création de l’affiche…',
  resultLabel: 'Affiche générée',
  requires: ['image'],
  note: 'Les images IA reproduisent parfois mal le texte. Vérifiez les dates, lieux et noms, ou ajoutez le texte dans un logiciel de mise en page.',
  async run(values) {
    const res = await callAI('image', { preset: 'poster', prompt: values.prompt, style: values.style, aspectRatio: values.aspectRatio }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Affiche générée', text: res.text || '', note: imageNote(res), filename: 'affiche' };
  },
});

/* ====================== Description et OCR d’images ====================== */

const decrireImage = aiTool({
  id: 'decrire-image',
  title: 'Reconnaissance et description d’images',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Scan',
  accent: 'blue',
  description: 'Le modèle IA décrit ce qu’il voit sur une image, ou répond à votre question sur son contenu.',
  keywords: ['reconnaître image', 'décrire image', 'vision', 'analyser photo', 'reconnaissance visuelle', 'ia vision'],
  fields: [
    { id: 'image', label: 'Image à analyser', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum.' },
    {
      id: 'mode', label: 'Type d’analyse', type: 'select', default: 'describe', wide: true,
      options: [
        { value: 'describe', label: 'Description détaillée' },
        { value: 'custom', label: 'Question personnalisée sur l’image' },
      ],
    },
    { id: 'prompt', label: 'Votre question (si analyse personnalisée)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : quel objet tient la personne ? combien de personnes sont visibles ?' },
  ],
  actionLabel: 'Analyser l’image',
  progressText: 'Analyse de l’image par l’IA…',
  resultLabel: 'Description de l’image',
  requires: ['vision'],
  note: 'L’IA peut se tromper sur les détails fins ou le texte. Vérifiez les informations importantes.',
  async run(values, ctx) {
    const dataUrl = await imageDataUrl(values.image);
    ctx.setProgress('Lecture de l’image par le modèle…');
    const payload = values.mode === 'custom'
      ? { mode: 'custom', prompt: (values.prompt || '').trim(), image: dataUrl }
      : { mode: 'describe', image: dataUrl };
    if (values.mode === 'custom' && !payload.prompt) throw new Error('Décrivez ce que vous voulez savoir sur l’image.');
    const res = await callAI('vision', payload, { timeoutMs: 90000 });
    return { text: res.text, note: AI_NOTE };
  },
});

const extraireTexteImage = aiTool({
  id: 'extraire-texte-image',
  title: 'Extraction de texte depuis une image (OCR)',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'ScanText',
  accent: 'yellow',
  description: 'Récupère le texte visible sur une photo, une capture ou un document scanné.',
  keywords: ['ocr', 'extraire texte', 'texte image', 'lire image', 'reconnaissance texte', 'scan'],
  fields: [
    { id: 'image', label: 'Image contenant du texte', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum. Pour un PDF, utilisez le résumeur de PDF.' },
  ],
  actionLabel: 'Extraire le texte',
  progressText: 'Lecture du texte de l’image…',
  resultLabel: 'Texte extrait',
  requires: ['vision'],
  note: 'Texte extrait automatiquement : relisez les chiffres, noms propres et accents avant de le réutiliser.',
  async run(values) {
    const dataUrl = await imageDataUrl(values.image, { maxDim: 1600 });
    const res = await callAI('vision', { mode: 'ocr', image: dataUrl }, { timeoutMs: 90000 });
    return { text: res.text, note: AI_NOTE, files: [{ label: 'Télécharger en .txt', filename: 'texte-extrait.txt', content: res.text, mime: 'text/plain;charset=utf-8' }] };
  },
});

/* ========================= Modification d’image ========================== */

const modifierImage = aiTool({
  id: 'modifier-image',
  title: 'Modification d’images par instruction',
  category: AI_CATEGORY,
  family: 'images',
  icon: 'Paintbrush',
  accent: 'red',
  description: 'Envoyez une image et une consigne en français pour la modifier (couleurs, décor, style…).',
  keywords: ['modifier image', 'éditer image', 'retoucher ia', 'changer fond', 'ajouter élément', 'instruction texte'],
  fields: [
    { id: 'image', label: 'Image de départ', type: 'image', required: true, hint: 'JPG, PNG ou WebP · 15 Mo maximum.' },
    { id: 'prompt', label: 'Instruction de modification', type: 'textarea', required: true, wide: true, rows: 3, placeholder: 'Ex. : ajoute un fond bleu nuit étoilé derrière le sujet et garde-le intact' },
  ],
  actionLabel: 'Modifier l’image',
  progressText: 'Modification de l’image par l’IA…',
  resultLabel: 'Image modifiée',
  requires: ['imageEdit'],
  note: 'Le modèle IA conserve le sujet autant que possible, mais certains détails peuvent changer. Vérifiez le résultat.',
  async run(values) {
    const dataUrl = await imageDataUrl(values.image);
    const res = await callAI('image', { mode: 'edit', preset: 'edit', prompt: values.prompt, image: dataUrl }, { timeoutMs: 110000 });
    return { image: res.image, imageAlt: 'Image modifiée', text: res.text || '', note: imageNote(res), filename: 'image-modifiee' };
  },
});

/* ============================== Générateur de mèmes ====================== */

async function drawMeme(baseDataUrl, top, bottom) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let width = 1080;
  let height = 1080;
  let img = null;
  if (baseDataUrl) {
    img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image de base illisible.'));
      el.src = baseDataUrl;
    });
    const ratio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    if (ratio >= 1) {
      width = 1080;
      height = Math.max(420, Math.round(1080 / ratio));
    } else {
      height = 1080;
      width = Math.max(420, Math.round(1080 * ratio));
    }
  }
  canvas.width = width;
  canvas.height = height;
  if (img) {
    const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#2b59ff');
    grad.addColorStop(0.55, '#7a4bff');
    grad.addColorStop(1, '#f0442d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  const drawText = (text, atTop) => {
    const value = String(text || '').trim();
    if (!value) return;
    const fontSize = Math.round(Math.max(34, Math.min(92, width / 11)));
    const lineHeight = Math.round(fontSize * 1.12);
    ctx.font = `900 ${fontSize}px Impact, "Arial Black", "Helvetica Neue", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(6, Math.round(fontSize / 9));
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#ffffff';
    const words = value.toUpperCase().split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > width * 0.9 && current) {
        lines.push(current);
        current = word;
      } else current = test;
    }
    if (current) lines.push(current);
    const shown = lines.slice(0, 4);
    const total = shown.length * lineHeight;
    const startY = atTop ? 18 + lineHeight / 2 : height - 18 - total + lineHeight / 2;
    shown.forEach((line, index) => {
      const y = startY + index * lineHeight;
      ctx.strokeText(line, width / 2, y, width * 0.92);
      ctx.fillText(line, width / 2, y, width * 0.92);
    });
  };
  drawText(top, true);
  drawText(bottom, false);
  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

const generateurMemes = aiTool({
  id: 'generateur-memes',
  title: 'Générateur de mèmes',
  category: AI_CATEGORY,
  family: 'images',
  families: ['images', 'insolite'],
  icon: 'Laugh',
  accent: 'yellow',
  description: 'L’IA écrit une légende drôle (haut et bas) et l’incruste sur votre image, ou sur un fond coloré.',
  keywords: ['mème', 'meme', 'humour', 'légende', 'image drôle', 'générateur de mèmes'],
  fields: [
    { id: 'topic', label: 'Sujet ou description de l’image', type: 'text', required: true, wide: true, placeholder: 'Ex. : réunion du lundi matin, café froid, connexion qui coupe' },
    {
      id: 'tone', label: 'Ton', type: 'select', default: 'léger',
      options: ['léger', 'absurde', 'ironique', 'geek', 'bureau', 'second degré'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    { id: 'image', label: 'Image de base (facultatif)', type: 'image', hint: 'Votre photo reste dans le navigateur : seul le thème est envoyé à l’IA. Sans image, un fond coloré est utilisé.' },
  ],
  actionLabel: 'Créer le mème',
  progressText: 'L’IA cherche une légende drôle…',
  resultLabel: 'Mème généré',
  requires: ['text'],
  note: 'Légendes écrites par IA, texte incrusté localement dans votre navigateur. Relancez pour obtenir d’autres propositions.',
  async run(values) {
    const res = await callAI('skill', { task: 'skill', skill: 'meme-captions', topic: values.topic, tone: values.tone }, { timeoutMs: 45000 });
    const data = jsonFromResult(res) || {};
    const top = String(data.top || '').trim();
    const bottom = String(data.bottom || '').trim();
    if (!top && !bottom) throw new Error('L’IA n’a pas renvoyé de légende exploitable. Réessayez.');
    let base = '';
    if (values.image) {
      const { dataUrl } = await compressImage(values.image, { maxDim: 1080, quality: 0.88 });
      base = dataUrl;
    }
    const meme = await drawMeme(base, top, bottom);
    return {
      image: { dataUrl: meme.dataUrl, mimeType: 'image/png' },
      imageAlt: `Mème : ${top} / ${bottom}`,
      text: `Ligne du haut : ${top || '—'}\nLigne du bas : ${bottom || '—'}`,
      note: 'Légendes générées par IA, texte incrusté localement dans votre navigateur. Relancez pour d’autres légendes.',
      filename: 'meme-boussole',
    };
  },
});

export const imageTools = [
  generateurImages,
  supprimerArrierePlan,
  ameliorerImage,
  agrandirImage,
  generateurLogos,
  generateurFondsEcran,
  generateurPhotosProfil,
  generateurMiniatures,
  generateurMemes,
  generateurAffiches,
  decrireImage,
  extraireTexteImage,
  modifierImage,
];

export { generateurMemes, drawMeme };
