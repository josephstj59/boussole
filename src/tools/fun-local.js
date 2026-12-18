import {
  icon, escapeHtml, copyText, showToast,
} from '../lib/ui.js';
import {
  fieldsHTML, readFields, downloadText,
} from '../lib/toolkit.js';
import {
  generateSearchHistoryList, formatSearchHistoryText,
  generateBrowserHistory, formatBrowserHistoryText,
  generateFakeError, generateFakeSystemInfo,
  generateInternetDrama, formatDramaText,
  generateExcuses,
  analyzePasswordPersonality,
  generateLoadingConfig, buildFakeLoadingHTML,
  generateUselessButtons, buildUselessButtonsHTML,
  generateChaosWave,
} from '../lib/fun-local.js';

/* ==========================================================================
   Vague « Insolites et divertissants » — 100 % local, sans IA ni API.
   8 nouveaux outils + 2 outils historiques repris en local :
   ruin-search-history et excuse-generator gardent leur identifiant.
   Tous les contenus sont explicitement fictifs.
   ========================================================================== */

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

const FICTION_NOTE = 'Contenu 100 % fictif, généré localement pour rire. Aucun rapport avec des personnes, sites ou événements réels.';

/* --------------------------------------------------------------------------
   Fabrique commune : formulaire + résultat illustré + copier/télécharger.
-------------------------------------------------------------------------- */
function funTextTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'red', description, keywords = [],
    fields = [], buttonLabel = 'Générer', resultLabel = 'Résultat fictif',
    disclaimer = FICTION_NOTE, generate, note = '', downloadName = '',
  } = config;
  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'fictif', 'humour', 'générateur', 'local', 'sans ia'])],
    render() {
      return `
        <div class="tool-grid">
          <div class="tool-form">
            <div class="control-grid">${fieldsHTML(id, fields)}</div>
            <button type="button" class="btn btn--ink btn--block" data-fun="run">${icon('RefreshCw')}<span>${escapeHtml(buttonLabel)}</span></button>
            <p class="plus-status" data-fun="status" role="status" aria-live="polite"></p>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label" data-fun="label">${escapeHtml(resultLabel)}</span>${copyButtonFor(id)}</div>
            <div class="plus-banner plus-banner--fiction" data-fun="disclaimer">${escapeHtml(disclaimer)}</div>
            <div data-fun="content" style="margin-top:10px"><p class="hint">Cliquez sur « ${escapeHtml(buttonLabel)} » pour découvrir le résultat.</p></div>
            <div class="plus-actions" style="margin-top:12px">
              <button type="button" class="btn btn--ghost btn--sm" data-fun="download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
            </div>
          </aside>
        </div>`;
    },
    init(root) {
      const q = (name) => root.querySelector(`[data-fun="${name}"]`);
      const runBtn = q('run');
      const status = q('status');
      const content = q('content');
      const copyBtn = root.querySelector(`#${id}-copy`);
      const downloadBtn = q('download');
      let currentText = '';
      let currentRender = '';

      function execute() {
        try {
          const values = readFields(fields, root);
          const result = generate(values);
          currentText = result.text;
          currentRender = result.html;
          content.innerHTML = result.html;
          copyBtn.disabled = !currentText;
          downloadBtn.disabled = !currentText;
          setStatus(status, result.status || `Généré localement : ${result.sub || 'prêt !'}`, 'success');
        } catch (error) {
          currentText = '';
          currentRender = '';
          content.innerHTML = `<p class="hint">${escapeHtml(error?.message || 'Génération impossible.')}</p>`;
          copyBtn.disabled = true;
          downloadBtn.disabled = true;
          setStatus(status, error?.message || 'Génération impossible.', 'error');
        }
      }

      runBtn.addEventListener('click', execute);
      root.querySelectorAll('[data-field]').forEach((el) => {
        if (el.tagName !== 'TEXTAREA') {
          el.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              execute();
            }
          });
        }
      });
      copyBtn.addEventListener('click', () => { if (currentText) copyText(currentText, copyBtn); });
      downloadBtn.addEventListener('click', () => {
        if (!currentText) return;
        downloadText(`${downloadName || `boussole-${id}`}.txt`, `${currentText}\n`, 'text/plain;charset=utf-8');
        showToast('Fichier fictif téléchargé');
      });
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      execute();
    },
  };
}

const copyButtonFor = (id) =>
  `<button type="button" class="result-copy" id="${id}-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button>`;

const countOptions = (values) => values.map((value) => ({ value: String(value), label: `${value}` }));

/* ==========================================================================
   1. Ruin Your Search History (historique local, sans IA)
   ========================================================================== */

const ruinSearchHistory = funTextTool({
  id: 'ruin-search-history',
  title: 'Ruin My Search History',
  category: 'Jeux et divertissement',
  icon: 'Search',
  accent: 'yellow',
  description: 'Fabrique un historique de recherches fictif et absurde sur le thème de votre choix, directement dans le navigateur.',
  keywords: ['historique de recherche', 'recherches absurdes', 'humour', 'fictif', 'drôle', 'google', 'ruin search history'],
  fields: [
    { id: 'theme', label: 'Thème', type: 'text', default: 'canard', wide: true, placeholder: 'Ex. : cuisine, voiture, vacances, intelligence artificielle' },
    { id: 'count', label: 'Nombre de recherches', type: 'select', default: '6', options: countOptions([5, 6, 8, 10]) },
  ],
  buttonLabel: 'Inventer un historique',
  resultLabel: 'Historique de recherches fictif',
  disclaimer: 'FICTIF — Ces recherches n’ont jamais été tapées nulle part. Texte humoristique généré localement, sans IA.',
  downloadName: 'boussole-historique-recherches-fictif',
  generate(values) {
    const theme = values.theme || 'canard';
    const count = Number(values.count) || 6;
    const queries = generateSearchHistoryList({ theme, count });
    return {
      html: `<ol class="plus-file-list" style="padding-left:0;list-style:none">${queries.map((query, index) => `<li class="plus-file-row"><span class="plus-step__num">${index + 1}</span><div class="plus-file-row__main"><strong>${escapeHtml(query)}</strong><small>Recherche fictive n°${index + 1}</small></div></li>`).join('')}</ol>`,
      text: formatSearchHistoryText(theme, queries),
      sub: `${queries.length} recherches absurdes`,
    };
  },
  note: 'Aucune recherche réelle n’est effectuée et rien n’est envoyé : l’historique est inventé localement à partir d’un thème.',
});

/* ==========================================================================
   2. Excuse Generator (local, sans IA)
   ========================================================================== */

const excuseGenerator = funTextTool({
  id: 'excuse-generator',
  title: 'Excuse Generator',
  category: 'Jeux et divertissement',
  icon: 'VenetianMask',
  accent: 'red',
  description: 'Trouve des excuses improbables et drôles pour expliquer un retard, un oubli ou un contretemps, sans IA.',
  keywords: ['excuse', 'excuses', 'retard', 'oubli', 'drôle', 'improbable', 'prétexte', 'excuse generator'],
  fields: [
    { id: 'situation', label: 'Situation', type: 'text', default: 'je suis en retard à un dîner', wide: true, placeholder: 'Ex. : je suis en retard à un dîner, j’ai oublié un anniversaire…' },
    { id: 'style', label: 'Style', type: 'select', default: 'absurde', options: [
      { value: 'absurde', label: 'Absurde mais presque crédible' },
      { value: 'dramatique', label: 'Très dramatique' },
      { value: 'bureau', label: 'Bureau' },
      { value: 'scolaire', label: 'Scolaire' },
      { value: 'familial', label: 'Familial' },
    ] },
    { id: 'count', label: 'Nombre d’excuses', type: 'select', default: '5', options: countOptions([3, 5, 6, 8]) },
  ],
  buttonLabel: 'Trouver des excuses',
  resultLabel: 'Excuses fictives proposées',
  disclaimer: 'FICTIF — Excuses inventées pour rire, générées localement sans IA. À utiliser avec parcimonie… et beaucoup d’honnêteté !',
  downloadName: 'boussole-excuses-fictives',
  generate(values) {
    const situation = values.situation || 'ce contretemps';
    const style = values.style || 'absurde';
    const count = Number(values.count) || 5;
    const excuses = generateExcuses({ situation, style, count });
    return {
      html: `<div class="plus-fun-output">${excuses.map((excuse, index) => `<article class="plus-post"><div class="plus-post__head"><strong>${index + 1}. ${escapeHtml(excuse.title)}</strong></div><p>${escapeHtml(excuse.text)}</p></article>`).join('')}</div>`,
      text: [`Excuse Generator — Boussole (FICTIF)`, `Situation : ${situation}`, '', ...excuses.map((excuse, index) => `${index + 1}. ${excuse.title}\n${excuse.text}`), '', 'Excuses fictives générées localement, sans IA.'].join('\n'),
      sub: `${excuses.length} excuses`,
    };
  },
  note: 'Les excuses sont humoristiques et fictives. Elles ne remplacent ni une vraie explication ni des excuses sincères.',
});

/* ==========================================================================
   3. Fake Browser History
   ========================================================================== */

const fakeBrowserHistory = funTextTool({
  id: 'fake-browser-history',
  title: 'Fake Browser History',
  category: 'Jeux et divertissement',
  icon: 'History',
  accent: 'yellow',
  description: 'Fabriquez un faux historique de navigation, avec des titres et des adresses en .fictif, pour une blague ou une capture parodique.',
  keywords: ['faux historique', 'historique de navigation', 'fake history', 'fictif', 'humour', 'navigateur', 'parodie'],
  fields: [
    { id: 'theme', label: 'Thème (facultatif)', type: 'text', default: 'objets perdus', wide: true, placeholder: 'Ex. : chats, cuisine, espace, bureaux' },
    { id: 'count', label: 'Nombre de pages', type: 'select', default: '8', options: countOptions([5, 6, 8, 10, 12]) },
  ],
  buttonLabel: 'Fabriquer un historique',
  resultLabel: 'Faux historique de navigation',
  disclaimer: 'FICTIF — Pages, titres et adresses en .fictif entièrement inventés localement. Aucune page réelle n’a été visitée.',
  downloadName: 'boussole-faux-historique-navigation',
  generate(values) {
    const theme = values.theme || 'objets perdus';
    const count = Number(values.count) || 8;
    const entries = generateBrowserHistory({ theme, count });
    return {
      html: `<div class="plus-fun-output">${entries.map((entry) => `<article class="plus-post"><div class="plus-post__head"><span class="plus-chip">${escapeHtml(entry.date)} · ${escapeHtml(entry.time)}</span></div><p><strong>${escapeHtml(entry.title)}</strong></p><p class="plus-icon-card__url" style="margin-top:4px">${escapeHtml(entry.url)}</p></article>`).join('')}</div>`,
      text: formatBrowserHistoryText(entries),
      sub: `${entries.length} pages fictives`,
    };
  },
  note: 'Toutes les adresses se terminent par .fictif : elles ne mènent nulle part. Idéal pour un décor ou une blague entre amis.',
});

/* ==========================================================================
   4. Fake Error Generator
   ========================================================================== */

const fakeErrorGenerator = funTextTool({
  id: 'fake-error-generator',
  title: 'Fake Error Generator',
  category: 'Jeux et divertissement',
  icon: 'TriangleAlert',
  accent: 'red',
  description: 'Créez de fausses erreurs informatiques humoristiques, façon bureau rétro, navigateur ou terminal, clairement identifiées comme fictives.',
  keywords: ['fausse erreur', 'fake error', 'erreur drôle', 'humour informatique', 'parodie', 'fictif', 'bogue'],
  fields: [
    { id: 'system', label: 'Style de fausse erreur', type: 'select', default: 'retro', width: 'wide', options: [
      { value: 'retro', label: 'Bureau rétro' },
      { value: 'navigator', label: 'Navigateur Web' },
      { value: 'terminal', label: 'Terminal' },
      { value: 'absurd', label: 'Système imaginaire' },
    ] },
  ],
  buttonLabel: 'Créer une fausse erreur',
  resultLabel: 'Fausse erreur (fictive)',
  disclaimer: 'FICTIF — Fausse erreur pour rire. Aucun problème réel n’a été détecté sur votre appareil.',
  downloadName: 'boussole-fausse-erreur-fictive',
  generate(values) {
    const system = values.system || 'retro';
    const err = generateFakeError({ system });
    const buttons = err.buttons.map((label) => `<span class="plus-fake-btn">${escapeHtml(label)}</span>`).join('');
    return {
      html: `<div class="plus-fake-window plus-fake-window--${escapeHtml(system)}">
        <div class="plus-fake-window__bar"><span class="plus-chip">${escapeHtml(err.systemLabel)}</span><span class="plus-fake-window__x" aria-hidden="true">×</span></div>
        <div class="plus-fake-window__body">
          <div class="plus-fake-window__icon">${system === 'terminal' ? '$_' : system === 'navigator' ? '🌐' : system === 'absurd' ? '🌀' : '⚠️'}</div>
          <h4>${escapeHtml(err.title)}</h4>
          <p>${escapeHtml(err.message)}</p>
          <code>Code fictif : ${escapeHtml(err.code)}</code>
          <div class="plus-fake-window__buttons">${buttons}</div>
        </div>
      </div>
      <p class="hint" style="margin-top:8px">Les boutons de cette fenêtre sont décoratifs : cette erreur est une image de fiction.</p>`,
      text: [`Fausse erreur — FICTIF`, `Système : ${err.systemLabel}`, `${err.title}`, '', err.message, `Code fictif : ${err.code}`, '', err.disclaimer].join('\n'),
      sub: `style ${err.systemLabel.toLowerCase()}`,
    };
  },
  note: 'Cette fenêtre est une parodie : ne l’utilisez pas pour faire croire à un vrai problème technique.',
});

/* ==========================================================================
   5. Fake System Information
   ========================================================================== */

const fakeSystemInfo = funTextTool({
  id: 'fake-system-info',
  title: 'Fake System Information',
  category: 'Jeux et divertissement',
  icon: 'Monitor',
  accent: 'blue',
  description: 'Générez une fiche technique imaginaire et absurde d’ordinateur ou d’appareil, à partager pour rire.',
  keywords: ['fausse fiche technique', 'fake system', 'système', 'ordinateur', 'spécifications', 'parodie', 'humour', 'fictif'],
  fields: [
    { id: 'owner', label: 'Propriétaire (facultatif)', type: 'text', wide: true, placeholder: 'Ex. : Camille' },
    { id: 'device', label: 'Type d’appareil', type: 'select', default: 'ordinateur', options: [
      { value: 'ordinateur', label: 'Ordinateur' },
      { value: 'ordinateur portable', label: 'Ordinateur portable' },
      { value: 'téléphone', label: 'Téléphone' },
      { value: 'console', label: 'Console de jeu' },
      { value: 'grille-pain', label: 'Grille-pain connecté' },
    ] },
  ],
  buttonLabel: 'Inventer une fiche technique',
  resultLabel: 'Fiche technique fictive',
  disclaimer: 'FICTIF — Spécifications, modèle et numéro de série entièrement inventés. Aucune information réelle sur votre appareil n’est lue.',
  downloadName: 'boussole-fiche-technique-fictive',
  generate(values) {
    const info = generateFakeSystemInfo({ owner: values.owner, device: values.device });
    return {
      html: `<article class="plus-post">
        <div class="plus-post__head"><strong>${escapeHtml(info.title)}</strong><span class="plus-chip plus-chip--info">${escapeHtml(info.badge)}</span></div>
        ${info.sections.map((section) => `<h4 style="margin:12px 0 6px;font-size:14px">${escapeHtml(section.name)}</h4><div class="breakdown">${section.rows.map(([label, value]) => `<div class="breakdown__row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>`).join('')}
      </article>`,
      text: [info.title, `Modèle : ${info.model}`, `Numéro de série : ${info.serial}`, '', ...info.sections.flatMap((section) => [`== ${section.name} ==`, ...section.rows.map(([label, value]) => `${label} : ${value}`), '']), 'Spécifications 100 % fictives — Boussole'].join('\n'),
      sub: `${info.model}`,
    };
  },
  note: 'Pour rire : aucune donnée technique réelle n’est collectée. La fiche est écrite à partir de listes d’éléments comiques.',
});

/* ==========================================================================
   6. Internet Drama Generator
   ========================================================================== */

const internetDramaGenerator = funTextTool({
  id: 'internet-drama-generator',
  title: 'Internet Drama Generator',
  category: 'Jeux et divertissement',
  icon: 'Drama',
  accent: 'red',
  description: 'Inventez un drame Internet absurde et entièrement fictif : publication déclencheuse, camps opposés et messages outrés.',
  keywords: ['drame', 'drama', 'internet', 'polémique fictive', 'réseaux sociaux', 'parodie', 'humour', 'fiction'],
  fields: [
    { id: 'theme', label: 'Sujet du drame', type: 'text', default: 'ananas sur pizza', wide: true, placeholder: 'Ex. : ananas sur pizza, chats, lundi matin…' },
    { id: 'platform', label: 'Plateforme fictive', type: 'select', default: 'reseau', options: [
      { value: 'reseau', label: 'Réseau social de quartier' },
      { value: 'forum', label: 'Forum des passionnés' },
      { value: 'pro', label: 'Réseau professionnel' },
      { value: 'groupe', label: 'Groupe de messagerie familial' },
      { value: 'toile', label: 'Toile des passionnés' },
    ] },
  ],
  buttonLabel: 'Déclencher un drame fictif',
  resultLabel: 'Drame Internet fictif',
  disclaimer: 'FICTION — Personnages, messages et conflits inventés localement. Toute ressemblance avec un vrai drame serait un pur hasard.',
  downloadName: 'boussole-drame-internet-fictif',
  generate(values) {
    const drama = generateInternetDrama({ platform: values.platform, theme: values.theme });
    return {
      html: `<article class="plus-post" style="box-shadow:none">
          <div class="plus-post__head"><span class="plus-chip plus-chip--info">${escapeHtml(drama.platformLabel)}</span><span class="plus-chip">FICTIF</span></div>
          <p style="font-weight:750">${escapeHtml(drama.title)}</p>
        </article>
        <div class="plus-chips" style="margin:8px 0 10px">
          <span class="plus-chip">Camp A · ${escapeHtml(drama.camps[0])}</span>
          <span class="plus-chip">Camp B · ${escapeHtml(drama.camps[1])}</span>
        </div>
        <div class="plus-fun-output">${drama.posts.map((post) => `<article class="plus-post"><div class="plus-post__head"><strong>${escapeHtml(post.author)}</strong><span>${escapeHtml(post.time)}</span><span>· ${post.likes} mentions J’aime</span></div><p>${escapeHtml(post.text)}</p></article>`).join('')}</div>`,
      text: formatDramaText(drama),
      sub: `${drama.posts.length} messages outrés`,
    };
  },
  note: 'Tout est inventé : les comptes, les réactions et les camps sont générés à partir de banques de textes locales.',
});

/* ==========================================================================
   7. Password Personality Test — analyse locale, jamais de transmission
   ========================================================================== */

const passwordPersonality = {
  id: 'password-personality',
  title: 'Password Personality Test',
  category: 'Jeux et divertissement',
  icon: 'Smile',
  accent: 'yellow',
  description: 'Attribuez une personnalité humoristique à un mot de passe, analysé localement sans jamais être envoyé ni affiché.',
  keywords: ['mot de passe', 'personnalité', 'test', 'humour', 'password personality', 'sécurité', 'fictif', 'sans ia'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="pp-input">Mot de passe à tester</label>
            <input class="input" id="pp-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Saisissez un mot de passe (il n’est pas affiché)…" />
            <label class="check"><input type="checkbox" id="pp-show" /><span class="check__box">${icon('Check')}</span><span class="check__label">Afficher ce que je tape</span></label>
            <p class="hint">L’analyse se fait dans votre navigateur. Le mot de passe n’est ni affiché dans le résultat, ni envoyé, ni enregistré.</p>
          </div>
          <p class="plus-status" data-pp="status" role="status" aria-live="polite">Saisissez un mot de passe pour découvrir son personnage (humoristique).</p>
          <div class="note">${icon('Info')}<p>Ce test est une plaisanterie et n’évalue pas la solidité réelle du mot de passe. Pour vérifier sa robustesse, utilisez l’outil « Vérifier un mot de passe » de Boussole.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Personnalité du mot de passe</span>${copyButtonFor('pp')}</div>
          <div data-pp="result"><p class="hint">Le portrait humoristique apparaîtra ici au fur et à mesure de la saisie.</p></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-pp="download" disabled>${icon('Download')}<span>Télécharger le portrait</span></button>
          </div>
          <p class="hint" data-pp="disclaimer" style="margin-top:10px">Test 100 % humoristique, sans valeur de sécurité. Aucune donnée n’est conservée après la fermeture de l’outil.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-pp="${name}"]`);
    const input = root.querySelector('#pp-input');
    const show = root.querySelector('#pp-show');
    const status = q('status');
    const result = q('result');
    const copyBtn = root.querySelector('#pp-copy');
    const downloadBtn = q('download');
    let currentText = '';

    function refresh() {
      const value = input.value;
      if (!value) {
        currentText = '';
        result.innerHTML = '<p class="hint">Le portrait humoristique apparaîtra ici au fur et à mesure de la saisie.</p>';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        setStatus(status, 'Saisissez un mot de passe pour découvrir son personnage (humoristique).');
        return;
      }
      const profile = analyzePasswordPersonality(value);
      if (!profile) return;
      const { scores } = profile;
      const detail = [
        scores.length > 0 ? `${scores.length} caractère${scores.length > 1 ? 's' : ''}` : '',
        scores.spaces > 0 ? 'avec espaces' : '',
        scores.accents > 0 ? 'avec accents' : '',
        scores.repeated ? 'avec répétitions' : '',
      ].filter(Boolean).join(' · ');
      result.innerHTML = `
        <div class="plus-pseudo-preview">
          <div class="plus-pseudo-preview__emoji" aria-hidden="true">${profile.emoji}</div>
          <div><strong>${escapeHtml(profile.archetype)}</strong><span>Portrait fictif · ${escapeHtml(detail || 'mystère intact')}</span></div>
        </div>
        <p style="margin:12px 0 8px;line-height:1.55;font-size:14.5px">${escapeHtml(profile.description)}</p>
        <div class="plus-chips" style="margin-bottom:10px">${profile.traits.map((trait) => `<span class="plus-chip">${escapeHtml(trait)}</span>`).join('')}</div>
        <div class="plus-banner plus-banner--fiction">${escapeHtml(profile.disclaimer)}</div>`;
      currentText = [
        'Password Personality Test — Boussole (portrait 100 % fictif)',
        `${profile.emoji} ${profile.archetype}`,
        profile.description,
        '',
        'Traits observés :',
        ...profile.traits.map((trait) => `- ${trait}`),
        '',
        profile.disclaimer,
      ].join('\n');
      copyBtn.disabled = false;
      downloadBtn.disabled = false;
      setStatus(status, `Portrait prêt : ${profile.archetype}.`, 'success');
    }

    show.addEventListener('change', () => {
      input.type = show.checked ? 'text' : 'password';
      input.focus();
    });
    input.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => { if (currentText) copyText(currentText, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!currentText) return;
      downloadText('boussole-portrait-mot-de-passe-fictif.txt', `${currentText}\n`, 'text/plain;charset=utf-8');
      showToast('Portrait téléchargé');
    });
    copyBtn.disabled = true;
    downloadBtn.disabled = true;
    refresh();
  },
};

/* ==========================================================================
   8. Fake Loading Screen
   ========================================================================== */

const fakeLoadingScreen = {
  id: 'fake-loading-screen',
  title: 'Fake Loading Screen',
  category: 'Jeux et divertissement',
  icon: 'LoaderCircle',
  accent: 'blue',
  description: 'Créez un faux écran de chargement personnalisable (titre, ambiance, vitesse) et téléchargez-le en page HTML autonome.',
  keywords: ['écran de chargement', 'fake loading', 'chargement', 'faux écran', 'blague', 'html', 'personnalisable', 'fictif'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field field--wide"><label for="fl-title">Titre affiché</label><input class="input" id="fl-title" type="text" maxlength="48" value="Chargement de votre patience…" /></div>
            <div class="field"><label for="fl-theme">Ambiance</label><div class="select-wrap"><select class="select" id="fl-theme">
              <option value="absurde">Absurde</option>
              <option value="retro">Rétro</option>
              <option value="futuriste">Futuriste</option>
              <option value="cosy">Cosy</option>
            </select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="fl-speed">Vitesse des étapes</label><div class="select-wrap"><select class="select" id="fl-speed">
              <option value="900">Lente (0,9 s)</option>
              <option value="520" selected>Normale (0,5 s)</option>
              <option value="240">Rapide (0,24 s)</option>
            </select>${icon('ChevronDown')}</div></div>
          </div>
          <div class="plus-actions">
            <button type="button" class="btn btn--ink" data-fl="refresh">${icon('RefreshCw')}<span>Mettre à jour l’aperçu</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-fl="download">${icon('Download')}<span>Télécharger le HTML</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-fl="copy">${icon('Copy')}<span>Copier le HTML</span></button>
          </div>
          <p class="plus-status" data-fl="status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>L’écran généré est une page HTML autonome (un seul fichier, sans dépendance) que vous pouvez ouvrir hors ligne, projeter ou partager. Elle affiche clairement qu’il s’agit d’un écran fictif.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu de l’écran fictif</span></div>
          <div class="plus-banner plus-banner--fiction">Écran fictif — aucune opération réelle n’est effectuée.</div>
          <div class="plus-iframe-wrap" style="margin-top:10px"><iframe data-fl="frame" title="Aperçu animé de l’écran de chargement fictif" sandbox="allow-scripts"></iframe></div>
          <p class="hint" data-fl="meta" style="margin-top:8px"></p>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-fl="${name}"]`);
    const titleInput = root.querySelector('#fl-title');
    const themeSelect = root.querySelector('#fl-theme');
    const speedSelect = root.querySelector('#fl-speed');
    const frame = q('frame');
    const meta = q('meta');
    const status = q('status');
    let currentHtml = '';
    let currentConfig = null;

    function build() {
      try {
        const config = generateLoadingConfig({
          title: titleInput.value,
          theme: themeSelect.value,
          stepMs: Number(speedSelect.value) || 520,
        });
        currentConfig = config;
        currentHtml = buildFakeLoadingHTML(config);
        frame.srcdoc = currentHtml;
        meta.textContent = `Étapes : ${config.steps.length} · ambiance ${config.themeLabel} · vitesse ${config.stepMs} ms · ${currentHtml.length.toLocaleString('fr-FR')} caractères HTML.`;
        setStatus(status, 'Aperçu mis à jour. Vous pouvez télécharger ou copier le fichier HTML.', 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Création de l’écran impossible.', 'error');
      }
    }

    q('refresh').addEventListener('click', build);
    [titleInput, themeSelect, speedSelect].forEach((el) => {
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'color' ? 'change' : 'input', () => {
        clearTimeout(build._timer);
        build._timer = setTimeout(build, 250);
      });
    });
    q('download').addEventListener('click', () => {
      if (!currentHtml) build();
      if (!currentHtml) return;
      const safeName = (currentConfig?.title || 'chargement').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'chargement';
      downloadText(`boussole-ecran-chargement-fictif-${safeName}.html`, currentHtml, 'text/html;charset=utf-8');
      showToast('Écran de chargement téléchargé');
    });
    q('copy').addEventListener('click', () => {
      if (!currentHtml) build();
      if (currentHtml) copyText(currentHtml, q('copy'));
    });
    build();
    return () => clearTimeout(build._timer);
  },
};

/* ==========================================================================
   9. Useless Button Generator
   ========================================================================== */

const uselessButtonGenerator = {
  id: 'useless-button-generator',
  title: 'Useless Button Generator',
  category: 'Jeux et divertissement',
  icon: 'MousePointer2',
  accent: 'yellow',
  description: 'Créez des boutons qui déclenchent des actions parfaitement inutiles (et drôles) : cliquez-les ici ou emportez la page HTML.',
  keywords: ['boutons inutiles', 'useless button', 'bouton', 'absurde', 'humour', 'générateur', 'fictif', 'blague'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field"><label for="ub-theme">Thème des boutons</label><div class="select-wrap"><select class="select" id="ub-theme">
              <option value="bureau">Bureau</option>
              <option value="cuisine">Cuisine</option>
              <option value="internet">Internet</option>
              <option value="spatial">Espace</option>
              <option value="absurde">Absurde</option>
            </select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="ub-count">Nombre de boutons</label><div class="select-wrap"><select class="select" id="ub-count">
              <option value="4">4</option><option value="6" selected>6</option><option value="8">8</option>
            </select>${icon('ChevronDown')}</div></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-ub="generate">${icon('RefreshCw')}<span>Générer des boutons inutiles</span></button>
          <p class="plus-status" data-ub="status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Chaque bouton déclenche une action absurde et l’affiche dans la zone de message. Rien n’est envoyé, rien n’est modifié sur votre appareil.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Boutons inutiles</span></div>
          <div class="plus-banner plus-banner--fiction">FICTIF — Ces boutons ne font rien d’utile, et c’est leur seul but.</div>
          <div class="plus-chips" data-ub="buttons" style="margin-top:10px"></div>
          <div class="plus-banner" data-ub="message" style="margin-top:10px;background:var(--ink-soft)" role="status" aria-live="polite">Générez vos boutons puis cliquez sur l’un d’eux pour ne rien faire avec panache.</div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-ub="copy">${icon('Copy')}<span>Copier les blagues</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-ub="download">${icon('Download')}<span>Télécharger la page HTML</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ub="${name}"]`);
    const themeSelect = root.querySelector('#ub-theme');
    const countSelect = root.querySelector('#ub-count');
    const buttonsEl = q('buttons');
    const messageEl = q('message');
    const status = q('status');
    let currentButtons = [];

    function render() {
      currentButtons = generateUselessButtons({ theme: themeSelect.value, count: Number(countSelect.value) || 6 });
      buttonsEl.innerHTML = currentButtons.map((button, index) => `<button type="button" class="pill" data-ub-click="${index}" title="Cliquer ne servira à rien">${button.emoji} ${escapeHtml(button.text)}</button>`).join('');
      messageEl.textContent = 'Cliquez sur un bouton pour déclencher une action parfaitement inutile.';
      setStatus(status, `${currentButtons.length} boutons inutiles générés (thème ${themeSelect.options[themeSelect.selectedIndex]?.text || ''}).`, 'success');
    }

    buttonsEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ub-click]');
      if (!button) return;
      const item = currentButtons[Number(button.dataset.ubClick)];
      if (!item) return;
      messageEl.textContent = `${item.emoji} ${item.message} (Action 100 % fictive et inutile.)`;
      messageEl.classList.remove('is-flash');
      void messageEl.offsetWidth;
      messageEl.classList.add('is-flash');
    });
    q('generate').addEventListener('click', render);
    themeSelect.addEventListener('change', render);
    countSelect.addEventListener('change', render);
    q('copy').addEventListener('click', () => {
      if (!currentButtons.length) render();
      const text = ['Boutons inutiles — FICTIF (Boussole)', ...currentButtons.map((button) => `${button.emoji} ${button.text} → ${button.message}`), '', 'Boutons décoratifs inventés localement pour rire.'].join('\n');
      copyText(text, q('copy'));
    });
    q('download').addEventListener('click', () => {
      if (!currentButtons.length) render();
      const html = buildUselessButtonsHTML(currentButtons, 'Boutons inutiles — 100 % fictifs');
      downloadText('boussole-boutons-inutiles-fictifs.html', html, 'text/html;charset=utf-8');
      showToast('Page de boutons inutiles téléchargée');
    });
    render();
  },
};

/* ==========================================================================
   10. Internet Chaos Generator
   ========================================================================== */

const internetChaosGenerator = funTextTool({
  id: 'internet-chaos-generator',
  title: 'Internet Chaos Generator',
  category: 'Jeux et divertissement',
  icon: 'Shuffle',
  accent: 'red',
  description: 'Générez une vague d’actualités absurdes et d’événements fictifs qui chamboulent Internet ou votre quotidien, pour rire.',
  keywords: ['chaos', 'internet', 'actualités absurdes', 'fake news parodie', 'humour', 'fictif', 'générateur', 'chaos generator'],
  fields: [
    { id: 'town', label: 'Lieu (facultatif)', type: 'text', default: 'Boussole-sur-Data', wide: true, placeholder: 'Ex. : Lyon, mon bureau, la cuisine' },
    { id: 'theme', label: 'Ambiance du chaos', type: 'select', default: 'absurde', options: [
      { value: 'absurde', label: 'Absurde' },
      { value: 'internet', label: 'Internet' },
      { value: 'bureau', label: 'Bureau' },
      { value: 'cuisine', label: 'Cuisine' },
      { value: 'maison', label: 'Maison' },
    ] },
    { id: 'count', label: 'Nombre d’événements', type: 'select', default: '4', options: countOptions([3, 4, 5, 6]) },
  ],
  buttonLabel: 'Déchaîner le chaos fictif',
  resultLabel: 'Vague de chaos fictive',
  disclaimer: 'FICTION — Toutes ces « actualités » sont inventées localement pour rire. Aucun de ces événements n’est réel.',
  downloadName: 'boussole-chaos-internet-fictif',
  generate(values) {
    const wave = generateChaosWave({
      theme: values.theme || 'absurde',
      town: values.town || 'Boussole-sur-Data',
      count: Number(values.count) || 4,
    });
    return {
      html: `<article class="plus-post">
          <div class="plus-post__head"><span class="plus-chip plus-chip--info">Dernière minute · ${escapeHtml(wave.themeLabel)}</span><span class="plus-chip">FICTIF</span></div>
          <p style="font-size:16px;font-weight:800;line-height:1.35">${escapeHtml(wave.headline)}</p>
          <p class="plus-icon-card__url" style="margin-top:6px">${escapeHtml(wave.place)} · édition spéciale imaginaire</p>
        </article>
        <div class="plus-fun-output" style="margin-top:10px">${wave.events.map((event) => `<article class="plus-post"><div class="plus-post__head"><span class="plus-pseudo-preview__emoji" style="width:34px;height:34px;font-size:18px;border-width:1.5px;border-radius:10px" aria-hidden="true">${escapeHtml(event.icon)}</span><strong>${escapeHtml(event.title)}</strong></div><p>${escapeHtml(event.detail)}</p></article>`).join('')}</div>
        <p class="hint" style="margin-top:8px">${escapeHtml(wave.verdict)}</p>`,
      text: [`Internet Chaos Generator — FICTIF`, `Lieu : ${wave.place} · ambiance : ${wave.themeLabel}`, '', `À la une : ${wave.headline}`, '', ...wave.events.map((event, index) => `${index + 1}. ${event.icon} ${event.title}\n   ${event.detail}`), '', wave.verdict].join('\n'),
      sub: `${wave.events.length} événements absurdes`,
    };
  },
  note: 'Ce générateur parodie les fils d’actualité : tout est fictif et clairement étiqueté comme tel.',
});

export const funLocalTools = [
  ruinSearchHistory,
  excuseGenerator,
  fakeBrowserHistory,
  fakeErrorGenerator,
  fakeSystemInfo,
  internetDramaGenerator,
  passwordPersonality,
  fakeLoadingScreen,
  uselessButtonGenerator,
  internetChaosGenerator,
];
