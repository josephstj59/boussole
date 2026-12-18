import { aiTool, AI_CATEGORY } from '../lib/ai-ui.js';
import { readDocumentFile, analyzeCsv } from '../lib/doc-tools.js';
import {
  runSkill, jsonFromResult, normalizeTable, textToPdfBlocks, cvToDocument,
  languageOptions, AI_NOTE,
} from './ia-shared.js';

const readDoc = async (file, maxChars, ctx, label = 'Lecture du document…') => {
  ctx?.setProgress?.(label);
  return readDocumentFile(file, { maxChars });
};

const truncNote = (doc) =>
  doc.truncated ? `Document long : seule la partie lisible (${doc.chars.toLocaleString('fr-FR')} caractères) a été analysée.` : '';

const TEXT_FILE = { label: 'Télécharger en .txt', filename: 'resultat.txt', mime: 'text/plain;charset=utf-8' };

/* ============================== Résumeur de PDF ========================== */

const resumeurPdf = aiTool({
  id: 'resumeur-pdf',
  title: 'Résumeur de PDF',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileText',
  accent: 'red',
  description: 'Envoyez un PDF, un DOCX ou un texte : le modèle IA en fait un résumé clair et fidèle.',
  keywords: ['résumer pdf', 'resume pdf', 'résumé document', 'pdf ia', 'lire pdf', 'synthèse'],
  fields: [
    { id: 'file', label: 'Document à résumer', type: 'file', required: true, hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum. Le texte est extrait dans votre navigateur ; seul le texte est envoyé.' },
    {
      id: 'length', label: 'Longueur du résumé', type: 'select', default: 'moyen (environ 20 % du texte)',
      options: [
        { value: 'très court (5 phrases)', label: 'Très court (5 phrases)' },
        { value: 'court (environ 10 % du texte)', label: 'Court' },
        { value: 'moyen (environ 20 % du texte)', label: 'Moyen' },
        { value: 'détaillé (environ 40 % du texte)', label: 'Détaillé' },
      ],
    },
    { id: 'focus', label: 'Point à privilégier (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : chiffres clés, décisions, dates importantes' },
  ],
  actionLabel: 'Résumer le document',
  progressText: 'Analyse du document par l’IA…',
  resultLabel: 'Résumé',
  requires: ['text'],
  note: 'Le résumé s’appuie uniquement sur le texte du document. Un PDF scanné sans texte lisible ne peut pas être résumé.',
  async run(values, ctx) {
    const doc = await readDoc(values.file, 36000, ctx);
    ctx.setProgress('Rédaction du résumé par l’IA…');
    const res = await runSkill('doc-summary', { text: doc.text, length: values.length, focus: values.focus || '' });
    const extra = truncNote(doc);
    return { text: res.text, note: `${AI_NOTE}${extra ? ` ${extra}` : ''}`, files: [{ ...TEXT_FILE, filename: 'resume.txt', content: res.text }] };
  },
});

/* ======================== Assistant de lecture de PDF ==================== */

const assistantLecturePdf = aiTool({
  id: 'assistant-lecture-pdf',
  title: 'Assistant de lecture de PDF',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'BookOpenCheck',
  accent: 'blue',
  description: 'Posez une question précise sur un PDF ou un document : l’IA répond à partir de son contenu.',
  keywords: ['question pdf', 'interroger pdf', 'assistant lecture', 'chercher dans pdf', 'comprendre document'],
  fields: [
    { id: 'file', label: 'Document', type: 'file', required: true, hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum.' },
    { id: 'question', label: 'Votre question', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : quelles sont les conditions de résiliation ? quel est le montant total ?' },
  ],
  actionLabel: 'Poser la question',
  progressText: 'Recherche de la réponse dans le document…',
  resultLabel: 'Réponse',
  requires: ['text'],
  note: 'La réponse s’appuie uniquement sur le texte du document. Si l’information n’y est pas, le modèle doit le dire.',
  async run(values, ctx) {
    const doc = await readDoc(values.file, 36000, ctx);
    ctx.setProgress('Lecture et réponse par l’IA…');
    const res = await runSkill('doc-question', { text: doc.text, question: values.question });
    const extra = truncNote(doc);
    return { text: res.text, note: `${AI_NOTE}${extra ? ` ${extra}` : ''}` };
  },
});

/* ======================= Extracteur intelligent de données ============== */

const extracteurDonnees = aiTool({
  id: 'extracteur-donnees',
  title: 'Extracteur intelligent de données',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileSpreadsheet',
  accent: 'yellow',
  description: 'Indiquez les colonnes à récupérer : l’IA extrait les données d’un document dans un tableau.',
  keywords: ['extraire données', 'extraction', 'tableau', 'facture', 'données structurées', 'json', 'excel'],
  fields: [
    { id: 'file', label: 'Document source', type: 'file', required: true, hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum.' },
    { id: 'fields', label: 'Données à extraire', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : date, fournisseur, montant HT, TVA, total TTC', hint: 'Séparez les colonnes par des virgules. L’IA laisse une cellule vide si l’information est absente.' },
  ],
  actionLabel: 'Extraire les données',
  progressText: 'Extraction des données par l’IA…',
  resultLabel: 'Données extraites',
  requires: ['text'],
  note: 'L’IA n’invente aucune valeur, mais relisez toujours les montants, dates et noms avant de réutiliser le tableau.',
  async run(values, ctx) {
    const doc = await readDoc(values.file, 36000, ctx);
    ctx.setProgress('Extraction des données par l’IA…');
    const res = await runSkill('data-extract', { text: doc.text, fields: values.fields });
    const data = jsonFromResult(res);
    const table = normalizeTable(data);
    if (!table || !table.columns.length) return { text: res.text, note: AI_NOTE };
    const notes = data?.notes ? `Remarques : ${data.notes}` : '';
    const empty = table.rows.length === 0 ? 'Aucune donnée correspondante n’a été trouvée dans le document.' : '';
    return {
      table,
      text: [empty, notes].filter(Boolean).join(' '),
      note: AI_NOTE,
      filename: 'donnees-extraites',
      sheetName: 'Données extraites',
    };
  },
});

/* =========================== Analyseur de documents ====================== */

const analyseurDocuments = aiTool({
  id: 'analyseur-documents',
  title: 'Analyseur de documents',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileSearch',
  accent: 'blue',
  description: 'Analyse un document : résumé, points clés, chiffres importants et zones floues.',
  keywords: ['analyser document', 'analyse', 'points clés', 'rapport', 'contrat', 'étude', 'synthèse'],
  fields: [
    { id: 'file', label: 'Document à analyser', type: 'file', required: true, hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum.' },
    { id: 'question', label: 'Angle d’analyse (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : risques juridiques, cohérence des chiffres, ton du document' },
  ],
  actionLabel: 'Analyser le document',
  progressText: 'Analyse du document par l’IA…',
  resultLabel: 'Analyse',
  requires: ['text'],
  note: 'Analyse assistée par IA : elle ne remplace pas un avis professionnel (juridique, médical ou financier).',
  async run(values, ctx) {
    const doc = await readDoc(values.file, 36000, ctx);
    ctx.setProgress('Analyse du document par l’IA…');
    const res = await runSkill('doc-analyze', { text: doc.text, question: values.question || '' });
    const extra = truncNote(doc);
    return { text: res.text, note: `${AI_NOTE}${extra ? ` ${extra}` : ''}` };
  },
});

/* ============================ Générateur de PDF ========================== */

const generateurPdf = aiTool({
  id: 'generateur-pdf',
  title: 'Générateur de PDF',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileDown',
  accent: 'red',
  description: 'Rédige un document structuré à partir d’un sujet, puis le télécharge en PDF mis en page.',
  keywords: ['générer pdf', 'créer pdf', 'document pdf', 'rapport', 'rédiger document', 'mise en page'],
  fields: [
    { id: 'subject', label: 'Sujet du document', type: 'text', required: true, wide: true, placeholder: 'Ex. : compte rendu de réunion du 12 mars' },
    { id: 'details', label: 'Contenu et consignes', type: 'textarea', required: true, wide: true, rows: 5, placeholder: 'Décrivez ce que le document doit contenir : faits, chiffres, plan souhaité, destinataire…' },
    {
      id: 'tone', label: 'Ton', type: 'select', default: 'neutre et professionnel',
      options: ['neutre et professionnel', 'chaleureux', 'académique', 'direct', 'commercial'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
    { id: 'length', label: 'Longueur', type: 'select', default: '1 à 2 pages', options: [{ value: '1 page', label: '1 page' }, { value: '1 à 2 pages', label: '1 à 2 pages' }, { value: '2 à 3 pages', label: '2 à 3 pages' }] },
  ],
  actionLabel: 'Rédiger le document',
  progressText: 'Rédaction du document…',
  resultLabel: 'Document rédigé',
  requires: ['text'],
  note: 'Le PDF est mis en page dans votre navigateur à partir du texte rédigé par l’IA. Relisez le contenu avant diffusion.',
  async run(values, ctx) {
    const res = await runSkill('pdf-generate', { subject: values.subject, details: values.details, tone: values.tone, length: values.length });
    ctx.setProgress('Mise en page…');
    const blocks = textToPdfBlocks(res.text, { title: values.subject });
    return {
      text: res.text,
      pdf: { filename: `${values.subject.slice(0, 48).replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'document'}.pdf`, blocks },
      note: AI_NOTE,
    };
  },
});

/* ============================== Générateur de CV ========================= */

const generateurCv = aiTool({
  id: 'ia-generateur-cv',
  title: 'Générateur de CV',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'IdCard',
  accent: 'yellow',
  description: 'Rédige un CV valorisé à partir de vos informations, à relire puis à télécharger en PDF.',
  keywords: ['cv', 'curriculum vitae', 'générer cv', 'créer cv', 'embauche', 'candidature'],
  fields: [
    { id: 'fullName', label: 'Nom complet', type: 'text', required: true, placeholder: 'Ex. : Camille Martin' },
    { id: 'title', label: 'Poste visé', type: 'text', required: true, placeholder: 'Ex. : Développeuse web junior' },
    { id: 'contact', label: 'Contact (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : Lyon · 06 00 00 00 00 · camille@exemple.fr' },
    { id: 'experience', label: 'Expériences (dates, postes, entreprises, missions)', type: 'textarea', required: true, wide: true, rows: 5, placeholder: 'Ex. :\n2023-2025 — Vendeuse, Boulangerie Dupont, Lyon : accueil, caisse, mise en rayon.\n2022 — Stage communication, association Rosa.' },
    { id: 'education', label: 'Formation (facultatif)', type: 'textarea', wide: true, rows: 3, placeholder: 'Ex. : 2024 — BUT Informatique, IUT Lyon 1.' },
    { id: 'skills', label: 'Compétences (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : HTML/CSS, JavaScript, travail en équipe, anglais B2' },
    { id: 'languages', label: 'Langues (facultatif)', type: 'text', placeholder: 'Ex. : français, anglais, espagnol' },
    { id: 'extra', label: 'Divers (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Ex. : bénévolat, centres d’intérêt, permis B' },
    {
      id: 'style', label: 'Style', type: 'select', default: 'moderne et concis',
      options: ['moderne et concis', 'classique', 'minimaliste', 'créatif'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
  ],
  actionLabel: 'Générer le CV',
  progressText: 'Rédaction du CV par l’IA…',
  resultLabel: 'CV rédigé',
  requires: ['text'],
  note: 'Le CV est construit uniquement à partir de vos informations : aucune expérience ni diplôme n’est inventé. Relisez avant envoi.',
  async run(values, ctx) {
    const res = await runSkill('cv', {
      fullName: values.fullName, title: values.title, contact: values.contact || '',
      experience: values.experience, education: values.education || '', skills: values.skills || '',
      languages: values.languages || '', extra: values.extra || '', style: values.style,
    });
    const data = jsonFromResult(res);
    if (!data || typeof data !== 'object') throw new Error('L’IA n’a pas renvoyé de CV exploitable. Réessayez.');
    ctx.setProgress('Mise en page du CV…');
    const doc = cvToDocument(data, { fullName: values.fullName, title: values.title, contact: values.contact || '', rawExperience: values.experience });
    return {
      text: doc.text,
      pdf: { filename: `cv-${(values.fullName || 'boussole').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.pdf`, blocks: doc.blocks },
      note: 'CV rédigé par IA à partir de vos informations uniquement. Relisez-le avant de l’envoyer.',
    };
  },
});

/* ========================= Lettre de motivation ========================== */

const generateurLettres = aiTool({
  id: 'ia-lettres-motivation',
  title: 'Générateur de lettres de motivation',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'PenLine',
  accent: 'blue',
  description: 'Rédige une lettre de motivation prête à envoyer pour un poste et une entreprise précise.',
  keywords: ['lettre de motivation', 'motivation', 'candidature', 'emploi', 'poste', 'lettre'],
  fields: [
    { id: 'job', label: 'Poste visé', type: 'text', required: true, placeholder: 'Ex. : Assistant administratif' },
    { id: 'company', label: 'Entreprise', type: 'text', required: true, placeholder: 'Ex. : Cabinet Durand & Associés' },
    { id: 'fullName', label: 'Votre nom (facultatif)', type: 'text', placeholder: 'Ex. : Camille Martin' },
    { id: 'profile', label: 'Votre profil et vos expériences', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Décrivez votre parcours, vos compétences et vos expériences en lien avec le poste.' },
    { id: 'motivation', label: 'Vos motivations (facultatif)', type: 'textarea', wide: true, rows: 2, placeholder: 'Pourquoi cette entreprise, ce poste ?' },
    {
      id: 'tone', label: 'Ton', type: 'select', default: 'professionnel et sincère',
      options: ['professionnel et sincère', 'enthousiaste', 'sobre', 'chaleureux', 'direct'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    },
  ],
  actionLabel: 'Rédiger la lettre',
  progressText: 'Rédaction de la lettre…',
  resultLabel: 'Lettre de motivation',
  requires: ['text'],
  note: 'L’IA n’invente aucune expérience ni diplôme. Relisez et personnalisez la lettre avant de l’envoyer.',
  async run(values) {
    const res = await runSkill('cover-letter', {
      fullName: values.fullName || '', job: values.job, company: values.company,
      profile: values.profile, motivation: values.motivation || '', tone: values.tone,
    });
    const blocks = textToPdfBlocks(res.text, { title: values.fullName ? `Lettre de motivation — ${values.fullName}` : 'Lettre de motivation' });
    return {
      text: res.text,
      pdf: { filename: 'lettre-motivation.pdf', blocks },
      note: AI_NOTE,
      files: [{ ...TEXT_FILE, filename: 'lettre-motivation.txt', content: res.text }],
    };
  },
});

/* ========================== Modèles de contrats ========================== */

const generateurContrats = aiTool({
  id: 'generateur-contrats',
  title: 'Générateur de contrats modèles',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FilePenLine',
  accent: 'red',
  description: 'Rédige un modèle de contrat structuré (prestation, vente, bail, NDA…) à partir de vos conditions.',
  keywords: ['contrat', 'modèle contrat', 'nda', 'prestation', 'bail', 'freelance', 'juridique'],
  fields: [
    { id: 'type', label: 'Type de contrat', type: 'text', required: true, wide: true, placeholder: 'Ex. : contrat de prestation de services, NDA, bail de location, vente de matériel' },
    { id: 'parties', label: 'Parties', type: 'textarea', required: true, wide: true, rows: 2, placeholder: 'Ex. : Entreprise A (prestataire) et Client B (particulier), à Lyon' },
    { id: 'terms', label: 'Conditions principales', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Ex. : mission de refonte du site, prix 2 500 € HT, délai 6 semaines, 30 % à la commande, préavis 14 jours.' },
    { id: 'jurisdiction', label: 'Droit applicable (facultatif)', type: 'text', placeholder: 'droit français' },
  ],
  actionLabel: 'Rédiger le contrat',
  progressText: 'Rédaction du contrat…',
  resultLabel: 'Modèle de contrat',
  requires: ['text'],
  note: 'Modèle indicatif généré par IA : faites-le vérifier par un professionnel du droit avant toute signature.',
  async run(values) {
    const res = await runSkill('contract', { type: values.type, parties: values.parties, terms: values.terms, jurisdiction: values.jurisdiction || 'droit français' });
    const blocks = textToPdfBlocks(res.text, { title: `Modèle de contrat — ${values.type}` });
    return {
      text: res.text,
      pdf: { filename: 'modele-contrat.pdf', blocks },
      note: 'Modèle indicatif à faire vérifier par un professionnel du droit avant signature. L’IA ne fournit pas de conseil juridique.',
    };
  },
});

/* =========================== Traducteur de documents ===================== */

const traducteurDocuments = aiTool({
  id: 'traducteur-documents',
  title: 'Traducteur de documents',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'Languages',
  accent: 'blue',
  description: 'Traduit le texte d’un document (PDF, DOCX, TXT…) ou d’un texte collé vers la langue choisie.',
  keywords: ['traduire document', 'traduction pdf', 'traduire fichier', 'traduction', 'langue'],
  fields: [
    { id: 'file', label: 'Document à traduire (facultatif)', type: 'file', hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum. 24 000 caractères maximum.' },
    { id: 'text', label: 'Ou collez le texte à traduire', type: 'textarea', wide: true, rows: 4, placeholder: 'Collez ici le texte si vous n’utilisez pas de fichier.' },
    { id: 'to', label: 'Langue cible', type: 'select', required: true, default: 'anglais', options: languageOptions() },
    { id: 'from', label: 'Langue d’origine (facultatif)', type: 'text', placeholder: 'Détection automatique' },
  ],
  actionLabel: 'Traduire',
  progressText: 'Traduction en cours…',
  resultLabel: 'Traduction',
  requires: ['text'],
  note: 'Traduction automatique par IA : relisez les termes techniques, juridiques ou médicaux.',
  async run(values, ctx) {
    let source = (values.text || '').trim();
    let extra = '';
    if (values.file) {
      const doc = await readDoc(values.file, 24000, ctx, 'Lecture du document…');
      source = doc.text;
      if (doc.truncated) extra = 'Document long : seule la première partie (24 000 caractères) a été traduite.';
    }
    if (!source) throw new Error('Choisissez un document ou collez un texte à traduire.');
    ctx.setProgress('Traduction par l’IA…');
    const res = await runSkill('doc-translate', { text: source, to: values.to, from: values.from || '' });
    return {
      text: res.text,
      note: `${AI_NOTE}${extra ? ` ${extra}` : ''}`,
      files: [{ ...TEXT_FILE, filename: 'traduction.txt', content: res.text }],
    };
  },
});

/* ========================= Comparateur de documents ====================== */

const comparateurDocuments = aiTool({
  id: 'comparateur-documents',
  title: 'Comparateur de documents',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'Files',
  accent: 'yellow',
  description: 'Compare deux documents (versions d’un contrat, offres, rapports…) et repère les différences.',
  keywords: ['comparer documents', 'diff', 'différences', 'versions', 'contrat', 'offres'],
  fields: [
    { id: 'fileA', label: 'Premier document', type: 'file', required: true, hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum.' },
    { id: 'fileB', label: 'Second document', type: 'file', required: true, hint: 'Chaque document est limité à 16 000 caractères analysés.' },
    { id: 'focus', label: 'Point à comparer en priorité (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : prix, délais, clauses de résiliation' },
  ],
  actionLabel: 'Comparer les documents',
  progressText: 'Comparaison par l’IA…',
  resultLabel: 'Comparaison',
  requires: ['text'],
  note: 'L’IA compare uniquement les textes extraits. Vérifiez les passages importants dans les documents d’origine.',
  async run(values, ctx) {
    const [docA, docB] = await Promise.all([
      readDoc(values.fileA, 16000, ctx, 'Lecture des documents…'),
      readDoc(values.fileB, 16000, ctx, 'Lecture des documents…'),
    ]);
    ctx.setProgress('Comparaison par l’IA…');
    const res = await runSkill('doc-compare', { textA: docA.text, textB: docB.text, focus: values.focus || '' });
    const extra = docA.truncated || docB.truncated ? 'Au moins un document a été tronqué à 16 000 caractères.' : '';
    return { text: res.text, note: `${AI_NOTE}${extra ? ` ${extra}` : ''}` };
  },
});

/* ========================== Correcteur de documents ====================== */

const correcteurDocuments = aiTool({
  id: 'correcteur-documents',
  title: 'Correcteur de documents',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileCheck',
  accent: 'blue',
  description: 'Corrige orthographe, grammaire, ponctuation et style d’un document ou d’un texte.',
  keywords: ['corriger document', 'orthographe', 'grammaire', 'relecture', 'correction', 'style'],
  fields: [
    { id: 'file', label: 'Document à corriger (facultatif)', type: 'file', hint: 'PDF, DOCX, TXT, MD, CSV, JSON ou HTML · 12 Mo maximum. 30 000 caractères maximum.' },
    { id: 'text', label: 'Ou collez le texte à corriger', type: 'textarea', wide: true, rows: 4, placeholder: 'Collez ici le texte si vous n’utilisez pas de fichier.' },
    {
      id: 'level', label: 'Niveau de correction', type: 'select', default: 'standard',
      options: [
        { value: 'léger (orthographe et ponctuation uniquement)', label: 'Léger — orthographe et ponctuation' },
        { value: 'standard (orthographe, grammaire et clarté)', label: 'Standard — orthographe, grammaire, clarté' },
        { value: 'soutenu (style plus formel et fluide)', label: 'Soutenu — style plus formel' },
      ],
    },
  ],
  actionLabel: 'Corriger le texte',
  progressText: 'Correction par l’IA…',
  resultLabel: 'Texte corrigé',
  requires: ['text'],
  note: 'Relisez la correction : le modèle peut reformuler certaines phrases.',
  async run(values, ctx) {
    let source = (values.text || '').trim();
    let extra = '';
    if (values.file) {
      const doc = await readDoc(values.file, 30000, ctx, 'Lecture du document…');
      source = doc.text;
      if (doc.truncated) extra = 'Document long : seule la première partie (30 000 caractères) a été corrigée.';
    }
    if (!source) throw new Error('Choisissez un document ou collez un texte à corriger.');
    ctx.setProgress('Correction par l’IA…');
    const res = await runSkill('doc-correct', { text: source, level: values.level });
    return {
      text: res.text,
      note: `${AI_NOTE}${extra ? ` ${extra}` : ''}`,
      files: [{ ...TEXT_FILE, filename: 'texte-corrige.txt', content: res.text }],
    };
  },
});

/* ========================= Générateur de présentations =================== */

const generateurPresentations = aiTool({
  id: 'generateur-presentations',
  title: 'Générateur de présentations',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'LayoutDashboard',
  accent: 'red',
  description: 'Prépare le plan d’une présentation (titre, puces, notes orales) et télécharge un diaporama HTML.',
  keywords: ['présentation', 'diaporama', 'slides', 'powerpoint', 'exposé', 'plan de présentation'],
  fields: [
    { id: 'subject', label: 'Sujet de la présentation', type: 'text', required: true, wide: true, placeholder: 'Ex. : la transition énergétique dans les villes' },
    { id: 'notes', label: 'Notes, idées ou contenu à intégrer (facultatif)', type: 'textarea', wide: true, rows: 4, placeholder: 'Collez vos notes, chiffres ou plan partiel.' },
    { id: 'slides', label: 'Nombre de diapositives', type: 'select', default: '6', options: ['5', '6', '7', '8', '10'].map((value) => ({ value, label: value })) },
    { id: 'style', label: 'Style', type: 'select', default: 'clair et professionnel', options: ['clair et professionnel', 'académique', 'commercial', 'inspirant', 'minimaliste'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
  ],
  actionLabel: 'Créer la présentation',
  progressText: 'Préparation des diapositives…',
  resultLabel: 'Présentation',
  requires: ['text'],
  note: 'Plan généré par IA : vérifiez les chiffres et ajoutez vos visuels avant de présenter.',
  async run(values) {
    const res = await runSkill('presentation', { subject: values.subject, notes: values.notes || '', slides: values.slides, style: values.style });
    const data = jsonFromResult(res);
    const slides = Array.isArray(data?.slides) ? data.slides : [];
    if (!slides.length) return { text: res.text, note: AI_NOTE };
    return {
      slides: { title: data.title || values.subject, subtitle: data.subtitle || '', slides },
      note: `${AI_NOTE} Utilisez les flèches pour parcourir les diapositives, ou téléchargez le fichier HTML.`,
      filename: 'presentation',
    };
  },
});

/* ========================= Créateur de tableaux Excel ==================== */

const createurTableaux = aiTool({
  id: 'createur-tableaux-excel',
  title: 'Créateur de tableaux Excel',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'FileSpreadsheet',
  accent: 'yellow',
  description: 'Décrivez le tableau souhaité : l’IA crée les colonnes et les lignes, prêtes pour Excel (.xlsx) ou CSV.',
  keywords: ['excel', 'tableau', 'xlsx', 'csv', 'feuille de calcul', 'budget', 'liste', 'suivi'],
  fields: [
    { id: 'request', label: 'Contenu du tableau', type: 'textarea', required: true, wide: true, rows: 4, placeholder: 'Ex. : budget mensuel pour un étudiant avec 8 postes de dépenses et 3 mois, colonnes Catégorie, Janvier, Février, Mars, Total' },
    { id: 'sheetName', label: 'Nom de la feuille (facultatif)', type: 'text', placeholder: 'Ex. : Budget 2026' },
  ],
  actionLabel: 'Créer le tableau',
  progressText: 'Création du tableau par l’IA…',
  resultLabel: 'Tableau créé',
  requires: ['text'],
  note: 'L’IA remplit le tableau ; vérifiez les calculs et les chiffres avant de l’utiliser. 40 lignes maximum.',
  async run(values) {
    const res = await runSkill('excel-table', { request: values.request, sheetName: values.sheetName || '' });
    const data = jsonFromResult(res);
    const table = normalizeTable(data);
    if (!table || !table.columns.length) throw new Error('L’IA n’a pas renvoyé de tableau exploitable. Reformulez la demande.');
    const note = data?.notes ? `${data.notes} ${AI_NOTE}` : AI_NOTE;
    return { table, note, filename: values.sheetName || 'tableau', sheetName: values.sheetName || 'Données' };
  },
});

/* ============================ Analyseur de CSV =========================== */

const analyseurCsv = aiTool({
  id: 'analyseur-csv',
  title: 'Analyseur de fichiers CSV',
  category: AI_CATEGORY,
  family: 'documents',
  icon: 'ChartBar',
  accent: 'blue',
  description: 'Calcule les statistiques d’un fichier CSV dans votre navigateur, puis l’IA les commente.',
  keywords: ['csv', 'analyser csv', 'excel', 'statistiques', 'colonnes', 'tableau', 'données'],
  fields: [
    { id: 'file', label: 'Fichier CSV', type: 'file', required: true, accept: '.csv,.tsv,.txt,text/csv,text/plain', hint: 'CSV ou TSV · 12 Mo maximum, 20 000 lignes analysées. Le fichier reste dans votre navigateur : seules les statistiques et un échantillon sont envoyés.' },
    { id: 'question', label: 'Question sur les données (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : quelles sont les tendances ? quels postes coûtent le plus ?' },
  ],
  actionLabel: 'Analyser le CSV',
  progressText: 'Lecture du fichier…',
  resultLabel: 'Analyse du fichier',
  requires: ['text'],
  note: 'Les statistiques sont calculées localement (valeurs manquantes, min, max, moyenne, valeurs fréquentes). L’IA commente uniquement ces chiffres.',
  async run(values, ctx) {
    const file = values.file;
    const raw = await file.text();
    const parsed = analyzeCsv(raw, { maxRows: 20000 });
    ctx.setProgress('Calcul des statistiques…');
    const res = await runSkill('csv-analysis', { stats: parsed.statsText, sample: parsed.sample, question: values.question || '' });
    const summary = `Fichier « ${file.name} » : ${parsed.totalRows.toLocaleString('fr-FR')} ligne${parsed.totalRows > 1 ? 's' : ''}, ${parsed.columns.length} colonne${parsed.columns.length > 1 ? 's' : ''} (séparateur « ${parsed.delimiter === '\t' ? 'tabulation' : parsed.delimiter} »).${parsed.truncated ? ' Seules les 20 000 premières lignes ont été analysées.' : ''}`;
    return {
      text: res.text,
      note: `${summary} ${AI_NOTE}`,
      files: [{ ...TEXT_FILE, filename: 'analyse-csv.txt', content: `${summary}\n\n${res.text}` }],
    };
  },
});

export const documentTools = [
  resumeurPdf,
  assistantLecturePdf,
  extracteurDonnees,
  analyseurDocuments,
  generateurPdf,
  generateurCv,
  generateurLettres,
  generateurContrats,
  traducteurDocuments,
  comparateurDocuments,
  correcteurDocuments,
  generateurPresentations,
  createurTableaux,
  analyseurCsv,
];
