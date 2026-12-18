import './speech-live.css';
import { icon, hydrateIcons, copyText, showToast } from '../lib/ui.js';
import { downloadText } from '../lib/toolkit.js';

/* ==========================================================================
   Boussole — Speech to text en direct
   Dictée continue dans le navigateur avec la Web Speech API :
   - continuous = true et interimResults = true ;
   - redémarrage automatique à chaque fin de session (silence, limite interne
     du navigateur) pour une durée réellement illimitée côté application ;
   - 144 langues et variantes BCP-47, filtrables ;
   - texte final éditable, transcription intermédiaire en direct, minuteur,
     compteurs de mots et de caractères, copie, téléchargement .txt, effacement.
   Aucune limite applicative de durée, de taille ou de nombre de mots.
   ========================================================================== */

const GROUPS = [
  {
    label: 'Langues fréquentes',
    languages: [
      ['fr-FR', 'Français (France)'], ['fr-CA', 'Français (Canada)'], ['en-US', 'Anglais (États-Unis)'],
      ['en-GB', 'Anglais (Royaume-Uni)'], ['es-ES', 'Espagnol (Espagne)'], ['de-DE', 'Allemand (Allemagne)'],
      ['it-IT', 'Italien (Italie)'], ['pt-BR', 'Portugais (Brésil)'], ['pt-PT', 'Portugais (Portugal)'],
      ['ar-SA', 'Arabe (Arabie saoudite)'], ['zh-CN', 'Chinois mandarin (Chine)'], ['ja-JP', 'Japonais (Japon)'],
      ['ko-KR', 'Coréen (Corée du Sud)'], ['ru-RU', 'Russe (Russie)'], ['nl-NL', 'Néerlandais (Pays-Bas)'],
      ['pl-PL', 'Polonais (Pologne)'], ['tr-TR', 'Turc (Turquie)'], ['hi-IN', 'Hindi (Inde)'],
    ],
  },
  {
    label: 'Europe',
    languages: [
      ['sq-AL', 'Albanais'], ['de-AT', 'Allemand (Autriche)'], ['de-CH', 'Allemand (Suisse)'],
      ['hy-AM', 'Arménien'], ['az-AZ', 'Azéri'], ['eu-ES', 'Basque'], ['be-BY', 'Biélorusse'],
      ['bs-BA', 'Bosniaque'], ['bg-BG', 'Bulgare'], ['ca-ES', 'Catalan'], ['hr-HR', 'Croate'],
      ['cs-CZ', 'Tchèque'], ['da-DK', 'Danois'], ['et-EE', 'Estonien'], ['fi-FI', 'Finnois'],
      ['fr-CH', 'Français (Suisse)'], ['gl-ES', 'Galicien'], ['ka-GE', 'Géorgien'], ['el-GR', 'Grec'],
      ['hu-HU', 'Hongrois'], ['is-IS', 'Islandais'], ['ga-IE', 'Irlandais'], ['lv-LV', 'Letton'],
      ['lt-LT', 'Lituanien'], ['lb-LU', 'Luxembourgeois'], ['mk-MK', 'Macédonien'], ['mt-MT', 'Maltais'],
      ['nb-NO', 'Norvégien (Bokmål)'], ['ro-RO', 'Roumain'], ['sr-RS', 'Serbe'], ['sk-SK', 'Slovaque'],
      ['sl-SI', 'Slovène'], ['sv-SE', 'Suédois'], ['uk-UA', 'Ukrainien'], ['cy-GB', 'Gallois'],
      ['en-IE', 'Anglais (Irlande)'],
    ],
  },
  {
    label: 'Asie et Moyen-Orient',
    languages: [
      ['ar-AE', 'Arabe (Émirats arabes unis)'], ['ar-BH', 'Arabe (Bahreïn)'], ['ar-IQ', 'Arabe (Irak)'],
      ['ar-JO', 'Arabe (Jordanie)'], ['ar-KW', 'Arabe (Koweït)'], ['ar-LB', 'Arabe (Liban)'],
      ['ar-OM', 'Arabe (Oman)'], ['ar-QA', 'Arabe (Qatar)'], ['ar-SA', 'Arabe (Arabie saoudite)'],
      ['ar-SY', 'Arabe (Syrie)'], ['ar-YE', 'Arabe (Yémen)'], ['he-IL', 'Hébreu'], ['fa-IR', 'Persan'],
      ['ur-PK', 'Ourdou (Pakistan)'], ['ur-IN', 'Ourdou (Inde)'], ['ps-AF', 'Pachtou'], ['as-IN', 'Assamais'],
      ['bn-BD', 'Bengali (Bangladesh)'], ['bn-IN', 'Bengali (Inde)'], ['my-MM', 'Birman'],
      ['zh-TW', 'Chinois mandarin (Taïwan)'], ['zh-HK', 'Chinois (Hong Kong)'], ['yue-Hant-HK', 'Cantonais (Hong Kong)'],
      ['fil-PH', 'Filipino'], ['gu-IN', 'Goudjarati'], ['id-ID', 'Indonésien'], ['jv-ID', 'Javanais'],
      ['kn-IN', 'Kannada'], ['kk-KZ', 'Kazakh'], ['km-KH', 'Khmer'], ['ky-KG', 'Kirghiz'], ['lo-LA', 'Lao'],
      ['ms-MY', 'Malais'], ['ml-IN', 'Malayalam'], ['mr-IN', 'Marathi'], ['mn-MN', 'Mongol'],
      ['ne-NP', 'Népalais'], ['or-IN', 'Odia'], ['pa-IN', 'Pendjabi'], ['si-LK', 'Cinghalais'],
      ['ta-IN', 'Tamoul (Inde)'], ['ta-MY', 'Tamoul (Malaisie)'], ['ta-SG', 'Tamoul (Singapour)'],
      ['te-IN', 'Télougou'], ['th-TH', 'Thaï'], ['uz-UZ', 'Ouzbek'], ['vi-VN', 'Vietnamien'],
      ['en-IN', 'Anglais (Inde)'], ['en-SG', 'Anglais (Singapour)'], ['en-PH', 'Anglais (Philippines)'],
      ['en-PK', 'Anglais (Pakistan)'],
    ],
  },
  {
    label: 'Afrique',
    languages: [
      ['af-ZA', 'Afrikaans'], ['am-ET', 'Amharique'], ['ar-DZ', 'Arabe (Algérie)'], ['ar-EG', 'Arabe (Égypte)'],
      ['ar-MA', 'Arabe (Maroc)'], ['ar-TN', 'Arabe (Tunisie)'], ['ha-NG', 'Haoussa (Nigéria)'],
      ['mg-MG', 'Malgache'], ['rw-RW', 'Kinyarwanda'], ['sw-KE', 'Swahili (Kenya)'], ['sw-TZ', 'Swahili (Tanzanie)'],
      ['yo-NG', 'Yoruba'], ['zu-ZA', 'Zoulou'], ['en-NG', 'Anglais (Nigéria)'], ['en-KE', 'Anglais (Kenya)'],
      ['en-ZA', 'Anglais (Afrique du Sud)'], ['fr-SN', 'Français (Sénégal)'], ['fr-CI', 'Français (Côte d’Ivoire)'],
    ],
  },
  {
    label: 'Amériques et Océanie',
    languages: [
      ['en-AU', 'Anglais (Australie)'], ['en-CA', 'Anglais (Canada)'], ['en-NZ', 'Anglais (Nouvelle-Zélande)'],
      ['es-AR', 'Espagnol (Argentine)'], ['es-BO', 'Espagnol (Bolivie)'], ['es-CL', 'Espagnol (Chili)'],
      ['es-CO', 'Espagnol (Colombie)'], ['es-CR', 'Espagnol (Costa Rica)'], ['es-DO', 'Espagnol (République dominicaine)'],
      ['es-EC', 'Espagnol (Équateur)'], ['es-GT', 'Espagnol (Guatemala)'], ['es-HN', 'Espagnol (Honduras)'],
      ['es-MX', 'Espagnol (Mexique)'], ['es-NI', 'Espagnol (Nicaragua)'], ['es-PA', 'Espagnol (Panama)'],
      ['es-PE', 'Espagnol (Pérou)'], ['es-PR', 'Espagnol (Porto Rico)'], ['es-PY', 'Espagnol (Paraguay)'],
      ['es-SV', 'Espagnol (Salvador)'], ['es-US', 'Espagnol (États-Unis)'], ['es-UY', 'Espagnol (Uruguay)'],
      ['es-VE', 'Espagnol (Venezuela)'],
    ],
  },
];

const SEEN = new Set();
export const SPEECH_LANGUAGE_GROUPS = GROUPS.map((group) => ({
  label: group.label,
  languages: group.languages
    .filter(([code]) => {
      if (SEEN.has(code)) return false;
      SEEN.add(code);
      return true;
    })
    .map(([code, label]) => ({ code, label })),
}));

export const SPEECH_LANGUAGES = SPEECH_LANGUAGE_GROUPS.flatMap((group) => group.languages);

function getSpeechCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function flagFor(code) {
  const region = String(code).split('-').pop();
  if (!/^[A-Z]{2}$/.test(region)) return '🌐';
  return String.fromCodePoint(...[...region].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function languageOptionsHTML() {
  return SPEECH_LANGUAGE_GROUPS.map((group) => `<optgroup label="${group.label}">${group.languages.map((lang) => (
    `<option value="${lang.code}" data-search="${`${lang.code} ${lang.label} ${group.label}`.toLowerCase()}">${flagFor(lang.code)} ${lang.label} — ${lang.code}</option>`
  )).join('')}</optgroup>`).join('');
}

export const speechLiveTool = {
  id: 'speech-to-text',
  title: 'Speech to text en direct',
  category: 'Audio et musique',
  icon: 'Mic',
  accent: 'blue',
  isNew: true,
  description: 'Dictez sans limite de durée : transcription en direct dans 144 langues et variantes, texte final éditable, copie ou téléchargement .txt.',
  keywords: [
    'speech to text', 'speech to text en direct', 'dictée vocale', 'dictée en direct', 'transcription vocale',
    'reconnaissance vocale', 'voice to text', 'micro', 'microphone', 'parler pour écrire', 'transcrire voix',
    'multilingue', 'sans limite', 'illimité',
  ],
  render() {
    return `
      <div class="tool-grid stt-tool">
        <div class="tool-form stt-form">
          <div class="stt-langs">
            <div class="field">
              <label for="stt-lang">Langue de la dictée</label>
              <div class="select-wrap"><select class="select" id="stt-lang" aria-label="Langue de la dictée">${languageOptionsHTML()}</select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="stt-filter">Filtrer les langues</label>
              <input class="input" id="stt-filter" type="search" autocomplete="off" placeholder="Ex. : français, arabe, espagnol, swahili…" />
            </div>
          </div>
          <div class="stt-pick" id="stt-pick" aria-live="polite">
            <span class="stt-pick__label">Langue choisie</span>
            <button type="button" class="stt-chip" id="stt-pick-chip" title="Changer rapidement de langue">${icon('Languages')}<span id="stt-pick-name">Français (France)</span></button>
          </div>
          <div class="stt-options">
            <label class="stt-check"><input type="checkbox" id="stt-continuous" checked /><span><strong>Dictée continue</strong> — ne s’arrête pas après une phrase</span></label>
            <label class="stt-check"><input type="checkbox" id="stt-restart" checked /><span><strong>Reconnexion automatique</strong> — relance le micro après chaque silence ou limite du navigateur</span></label>
          </div>
          <div class="stt-control">
            <button type="button" class="btn btn--ink stt-toggle" id="stt-toggle" aria-pressed="false">${icon('Mic')}<span data-stt-label>Démarrer la dictée</span></button>
            <div class="stt-live" id="stt-live" data-tone="idle" aria-live="polite"><span class="stt-dot" aria-hidden="true"></span><span id="stt-status">Prêt à écouter.</span></div>
          </div>
          <div class="stt-metrics">
            <div class="stt-metric"><strong id="stt-time">00:00</strong><span>Temps</span></div>
            <div class="stt-metric"><strong id="stt-words">0</strong><span>Mots</span></div>
            <div class="stt-metric"><strong id="stt-metrics-chars">0</strong><span>Caractères</span></div>
            <div class="stt-metric"><strong id="stt-lang-count">${SPEECH_LANGUAGES.length}</strong><span>Langues</span></div>
          </div>
          <div class="note stt-problem" id="stt-problem" role="alert" hidden></div>
          <div class="note">${icon('Info')}<p><strong>Illimité :</strong> aucune limite de durée, de nombre de mots ou de taille de texte dans Boussole. La dictée reste en français (France) par défaut, mais vous pouvez changer de langue à tout moment, même micro ouvert : le texte déjà obtenu est conservé. La disponibilité exacte de chaque langue ou variante dépend du service vocal de votre navigateur ; si l’une d’elles n’est pas prise en charge, un message clair vous invite à en choisir une autre. Autorisez le microphone, parlez à voix normale et relisez le texte avant de l’envoyer.</p></div>
          <div class="note">${icon('ShieldCheck')}<p><strong>Confidentialité :</strong> la reconnaissance vocale est fournie par votre navigateur (souvent son service en ligne) ; Boussole n’enregistre ni ne téléverse aucun fichier audio. Pour transcrire un fichier audio déjà enregistré, utilisez l’outil <button type="button" class="stt-link" data-open="transcrire-audio">Transcrire un fichier audio</button>.</p></div>
        </div>
        <aside class="result-card stt-result" aria-label="Transcription en direct">
          <div class="result-head"><span class="result-label">Texte en direct</span><span class="stt-badge">${icon('Radio')}<span>En direct</span></span></div>
          <div class="stt-interim" id="stt-interim" aria-live="polite" aria-atomic="true"></div>
          <textarea class="textarea stt-text" id="stt-text" rows="14" placeholder="Le texte reconnu apparaîtra ici au fil de votre dictée… Vous pouvez aussi corriger ou taper librement." spellcheck="false"></textarea>
          <div class="stt-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="stt-copy" disabled>${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ink btn--sm" id="stt-download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" id="stt-clear" disabled>${icon('Trash2')}<span>Effacer</span></button>
          </div>
          <div class="note">${icon('Sparkles')}<p>Le texte intermédiaire (en cours de reconnaissance) s’affiche en pointillés au-dessus et n’est jamais perdu : à chaque silence, le navigateur le valide et la session redémarre automatiquement. Le compteur de mots inclut le texte final éditable.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const toggleBtn = $('stt-toggle');
    const labelEl = root.querySelector('[data-stt-label]');
    const liveEl = $('stt-live');
    const statusEl = $('stt-status');
    const langSelect = $('stt-lang');
    const langFilter = $('stt-filter');
    const pickBtn = $('stt-pick-chip');
    const pickName = $('stt-pick-name');
    const continuousEl = $('stt-continuous');
    const restartEl = $('stt-restart');
    const timeEl = $('stt-time');
    const wordsEl = $('stt-words');
    const charsEl = $('stt-metrics-chars');
    const problemEl = $('stt-problem');
    const interimEl = $('stt-interim');
    const textEl = $('stt-text');
    const copyBtn = $('stt-copy');
    const downloadBtn = $('stt-download');
    const clearBtn = $('stt-clear');
    if (!toggleBtn || !textEl) return undefined;

    const Ctor = getSpeechCtor();
    let listening = false;
    let recognition = null;
    let restartTimer = null;
    let timerId = null;
    let sessionStart = 0;
    let elapsedMs = 0;
    let interim = '';
    let startRetries = 0;

    const selectedLabel = () => {
      const option = langSelect?.selectedOptions?.[0];
      return option ? option.textContent.replace(/\s+—\s+[A-Za-z-]+$/, '').trim() : 'Français (France)';
    };

    function setStatus(message, tone = 'idle') {
      if (statusEl) statusEl.textContent = message;
      if (liveEl) liveEl.dataset.tone = tone;
    }

    function showProblem(message) {
      if (!problemEl) return;
      problemEl.hidden = false;
      problemEl.textContent = message;
    }

    function hideProblem() {
      if (!problemEl) return;
      problemEl.hidden = true;
      problemEl.textContent = '';
    }

    function updateInterim() {
      if (interimEl) interimEl.textContent = interim;
    }

    function countWords(value) {
      const matches = String(value).trim().match(/[\p{L}\p{N}][\p{L}\p{N}’'’-]*/gu);
      return matches ? matches.length : 0;
    }

    function updateStats() {
      const value = textEl.value || '';
      const words = countWords(value);
      const chars = value.length;
      if (wordsEl) wordsEl.textContent = words.toLocaleString('fr-FR');
      if (charsEl) charsEl.textContent = chars.toLocaleString('fr-FR');
      const empty = !value.trim();
      if (copyBtn) copyBtn.disabled = empty;
      if (downloadBtn) downloadBtn.disabled = empty;
      if (clearBtn) clearBtn.disabled = empty && !interim;
    }

    function appendTranscript(raw) {
      const clean = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const current = textEl.value;
      const needsSpace = current && !/[\s\n(]$/.test(current) && !/^[,.;:!?)\]]/.test(clean);
      textEl.value = `${current}${needsSpace ? ' ' : ''}${clean}`;
      textEl.scrollTop = textEl.scrollHeight;
      updateStats();
    }

    function renderClock() {
      if (!timeEl) return;
      const total = sessionStart ? elapsedMs + (performance.now() - sessionStart) : elapsedMs;
      timeEl.textContent = formatClock(total);
    }

    function startClock() {
      elapsedMs = 0;
      sessionStart = performance.now();
      if (timerId) clearInterval(timerId);
      timerId = setInterval(renderClock, 250);
      renderClock();
    }

    function stopClock() {
      if (sessionStart) {
        elapsedMs += performance.now() - sessionStart;
        sessionStart = 0;
      }
      if (timerId) clearInterval(timerId);
      timerId = null;
      renderClock();
    }

    function updateLanguageUI() {
      if (pickName) pickName.textContent = selectedLabel();
    }

    function updateButton() {
      toggleBtn.classList.toggle('is-listening', listening);
      toggleBtn.setAttribute('aria-pressed', listening ? 'true' : 'false');
      if (labelEl) labelEl.textContent = listening ? 'Arrêter la dictée' : 'Démarrer la dictée';
      updateStats();
    }

    function releaseRecognition(rec) {
      if (!rec) return;
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch { try { rec.stop(); } catch { /* déjà arrêtée */ } }
    }

    function startSession() {
      if (!listening || !Ctor) return;
      let rec;
      try {
        rec = new Ctor();
      } catch (error) {
        const detail = error?.message || String(error);
        showProblem('Le moteur de reconnaissance vocale du navigateur n’a pas pu démarrer. Rechargez la page ou essayez Google Chrome, Microsoft Edge ou Safari récent.');
        stopListening(`Impossible de démarrer la reconnaissance vocale : ${detail}`, 'error');
        return;
      }
      recognition = rec;
      rec.lang = langSelect ? langSelect.value : 'fr-FR';
      rec.continuous = continuousEl ? continuousEl.checked : true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      rec.onstart = () => {
        if (recognition !== rec || !listening) return;
        startRetries = 0;
        setStatus(`À l’écoute (${selectedLabel()}) — parlez maintenant.`, 'live');
      };

      rec.onresult = (event) => {
        if (recognition !== rec || !listening) return;
        let nextInterim = '';
        let finalAdded = false;
        for (let i = event.resultIndex || 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          let best = result[0];
          for (let j = 1; j < result.length; j += 1) {
            if ((result[j]?.confidence || 0) > (best?.confidence || 0)) best = result[j];
          }
          const piece = best?.transcript || '';
          if (result.isFinal) {
            appendTranscript(piece);
            if (piece.trim()) finalAdded = true;
          } else {
            nextInterim += piece;
          }
        }
        interim = nextInterim.replace(/\s+/g, ' ').trimStart();
        updateInterim();
        updateStats();
        if (finalAdded && continuousEl && !continuousEl.checked) {
          stopListening('Phrase transcrite. Démarrez de nouveau pour dicter une autre phrase.', 'idle');
        }
      };

      rec.onerror = (event) => {
        if (recognition !== rec) return;
        handleError(event?.error || 'unknown');
      };

      rec.onend = () => {
        if (recognition !== rec) return;
        recognition = null;
        if (interim.trim()) {
          appendTranscript(interim.trim());
          interim = '';
          updateInterim();
        }
        if (!listening) return;
        const shouldLoop = (continuousEl ? continuousEl.checked : true) && (restartEl ? restartEl.checked : true);
        if (shouldLoop) {
          setStatus('Silence ou fin de session détectée — reconnexion automatique…', 'live');
          if (restartTimer) clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            restartTimer = null;
            if (listening) startSession();
          }, 180);
        } else {
          const continuousOff = continuousEl && !continuousEl.checked;
          stopListening(continuousOff ? 'Phrase transcrite. Démarrez de nouveau pour dicter une autre phrase.' : 'Session terminée par le navigateur. La reconnexion automatique est désactivée : relancez la dictée.', 'idle');
        }
      };

      try {
        rec.start();
      } catch (error) {
        if (recognition === rec) recognition = null;
        const name = error?.name || '';
        releaseRecognition(rec);
        if (name === 'InvalidStateError' && listening && startRetries < 2) {
          startRetries += 1;
          setStatus('Redémarrage du microphone…', 'live');
          if (restartTimer) clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            restartTimer = null;
            if (listening) startSession();
          }, 180);
          return;
        }
        const detail = error?.message || String(error);
        showProblem('Le microphone n’a pas pu être démarré. Vérifiez qu’un micro est branché, que l’onglet est au premier plan et que l’accès au microphone est autorisé pour ce site.');
        stopListening(`Impossible de démarrer le microphone : ${detail}`, 'error');
      }
    }

    function handleError(code) {
      if (code === 'aborted') return;
      if (code === 'no-speech') {
        setStatus('Aucune parole détectée pour l’instant — la dictée continue.', 'live');
        return;
      }
      const messages = {
        'not-allowed': 'Accès au microphone refusé. Autorisez le microphone dans les réglages du navigateur (icône cadenas à gauche de l’adresse), puis relancez la dictée.',
        'service-not-allowed': 'La reconnaissance vocale est bloquée par le navigateur ou par une politique du système. Essayez Google Chrome, Microsoft Edge ou Safari récent, ou vérifiez les autorisations du micro.',
        'audio-capture': 'Aucun microphone utilisable n’a été trouvé. Branchez ou activez un micro, vérifiez qu’il n’est pas utilisé exclusivement par une autre application, puis réessayez.',
        'language-not-supported': `La langue « ${selectedLabel()} » (${langSelect ? langSelect.value : '—'}) n’est pas prise en charge par le service vocal de ce navigateur. Choisissez une langue voisine ou une variante majeure (par exemple français France, anglais États-Unis, espagnol Espagne).`,
        'network': 'Le service de reconnaissance vocale du navigateur est injoignable (connexion coupée ou service indisponible). Vérifiez votre connexion puis relancez, ou utilisez « Transcrire un fichier audio » pour un fichier déjà enregistré.',
        'bad-grammar': 'Le navigateur a refusé la configuration linguistique demandée. Choisissez une autre langue puis relancez la dictée.',
      };
      const message = messages[code] || `Erreur de reconnaissance vocale (${code}). Relancez la dictée ; si le problème persiste, essayez un autre navigateur basé sur Chromium.`;
      showProblem(message);
      stopListening(message, 'error');
    }

    function startListening() {
      if (!Ctor) return;
      if (listening) return;
      hideProblem();
      listening = true;
      startRetries = 0;
      interim = '';
      updateInterim();
      updateButton();
      startClock();
      setStatus('Initialisation du microphone…', 'live');
      startSession();
    }

    function stopListening(message = 'Dictée arrêtée.', tone = 'idle') {
      const wasActive = listening || recognition || timerId;
      listening = false;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (sessionStart) stopClock();
      if (timerId) stopClock();
      if (interim.trim()) {
        appendTranscript(interim.trim());
        interim = '';
        updateInterim();
      }
      const rec = recognition;
      recognition = null;
      releaseRecognition(rec);
      updateButton();
      if (wasActive || tone === 'error') setStatus(message, tone);
    }

    function switchLanguage() {
      updateLanguageUI();
      if (!listening) {
        setStatus(`Langue : ${selectedLabel()}. Prêt à écouter.`, 'idle');
        return;
      }
      if (interim.trim()) {
        appendTranscript(interim.trim());
        interim = '';
        updateInterim();
      }
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      const rec = recognition;
      recognition = null;
      releaseRecognition(rec);
      setStatus(`Langue changée : ${selectedLabel()}. Reprise de l’écoute…`, 'live');
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (listening) startSession();
      }, 80);
    }

    function clearAll() {
      if (listening) stopListening('Dictée arrêtée. Texte effacé.', 'idle');
      else hideProblem();
      textEl.value = '';
      interim = '';
      updateInterim();
      elapsedMs = 0;
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      sessionStart = 0;
      renderClock();
      updateStats();
      textEl.focus();
    }

    function downloadTranscript() {
      const value = textEl.value;
      if (!value.trim()) return;
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
      downloadText(`transcription-boussole-${stamp}.txt`, `${value.trimEnd()}\n`, 'text/plain;charset=utf-8');
      showToast('Transcription téléchargée');
    }

    function filterLanguages() {
      const query = (langFilter?.value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (!langSelect) return;
      for (const group of langSelect.querySelectorAll('optgroup')) {
        let visible = 0;
        for (const option of group.querySelectorAll('option')) {
          const haystack = `${option.dataset.search || ''} ${option.textContent}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const match = !query || query.split(/\s+/).every((term) => haystack.includes(term));
          option.hidden = !match;
          if (match) visible += 1;
        }
        group.hidden = visible === 0;
      }
    }

    /* --- Événements --- */
    toggleBtn.addEventListener('click', () => {
      if (listening) stopListening('Dictée arrêtée. Vous pouvez corriger le texte ou télécharger le fichier .txt.', 'idle');
      else startListening();
    });
    langSelect?.addEventListener('change', switchLanguage);
    langFilter?.addEventListener('input', filterLanguages);
    pickBtn?.addEventListener('click', () => {
      langSelect?.focus();
      if (langSelect && typeof langSelect.showPicker === 'function') {
        try { langSelect.showPicker(); } catch { /* lot de compatibilité */ }
      }
    });
    textEl.addEventListener('input', updateStats);
    copyBtn?.addEventListener('click', () => {
      if (textEl.value) copyText(textEl.value, copyBtn);
    });
    downloadBtn?.addEventListener('click', downloadTranscript);
    clearBtn?.addEventListener('click', clearAll);

    if (!Ctor) {
      toggleBtn.disabled = true;
      if (continuousEl) continuousEl.disabled = true;
      if (restartEl) restartEl.disabled = true;
      if (labelEl) labelEl.textContent = 'Reconnaissance vocale indisponible';
      setStatus('Ce navigateur ne propose pas la reconnaissance vocale en direct.', 'error');
      if (problemEl) {
        problemEl.hidden = false;
        problemEl.innerHTML = `<strong>La dictée en direct n’est pas disponible dans ce navigateur.</strong> Utilisez Google Chrome, Microsoft Edge ou Safari récent (la Web Speech API y est intégrée). Vous pouvez quand même corriger le texte à la main, ou transcrire un fichier audio avec l’outil dédié. <button type="button" class="btn btn--ghost btn--sm" data-open="transcrire-audio">${icon('Mic')}<span>Transcrire un fichier audio</span></button>`;
        hydrateIcons(problemEl);
      }
    } else {
      setStatus('Prêt à écouter. Choisissez la langue puis démarrez la dictée.', 'idle');
    }

    updateLanguageUI();
    updateStats();
    renderClock();

    return () => {
      listening = false;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = null;
      if (timerId) clearInterval(timerId);
      timerId = null;
      sessionStart = 0;
      const rec = recognition;
      recognition = null;
      releaseRecognition(rec);
    };
  },
};
