import { secureRandomInt, secureShuffle, clamp } from '../lib/calc.js';
import {
  icon, num, fmtFlex, escapeHtml, showToast, copyText, optionsHTML,
} from '../lib/ui.js';
import { generatorTool, textTool, uid } from '../lib/toolkit.js';
import './jeux.css';
import { pick, readJSON, writeJSON, beep } from './jeux.js';
import { ACTION_VERITE } from './jeux-2.js';

const actionVerite = generatorTool({
  id: 'action-verite',
  title: 'Action ou vérité',
  category: 'Jeux & divertissement',
  icon: 'Drama',
  accent: 'yellow',
  description: 'Un classique pour animer une soirée, avec des défis et des questions variés.',
  keywords: ['action', 'vérité', 'verite', 'soirée', 'jeu', 'questions', 'défis', 'amis'],
  fields: [
    { id: 'type', label: 'Choisir', type: 'select', options: [{ value: 'action', label: 'Action' }, { value: 'verite', label: 'Vérité' }, { value: 'hasard', label: 'Au hasard' }], default: 'hasard', wide: true },
  ],
  buttonLabel: 'Tirer une carte',
  resultLabel: 'Votre carte',
  generate(v) {
    const type = v.type === 'hasard' ? pick(['action', 'verite']) : v.type;
    const prompt = pick(ACTION_VERITE[type] || ACTION_VERITE.action);
    return { value: prompt, sub: type === 'action' ? 'Action' : 'Vérité', copy: prompt };
  },
});

/* ============================== Qui est le plus susceptible ? ============ */

const SUSCEPTIBLE_PROMPTS = [
  'Qui est le plus susceptible de s’endormir devant un film ?',
  'Qui est le plus susceptible de commander un dessert en premier ?',
  'Qui est le plus susceptible de partir en voyage sans planifier ?',
  'Qui est le plus susceptible de connaître la chanson avant tout le monde ?',
  'Qui est le plus susceptible de pleurer devant une publicité ?',
  'Qui est le plus susceptible de devenir célèbre ?',
  'Qui est le plus susceptible de parler à un inconnu dans le train ?',
  'Qui est le plus susceptible de perdre ses clés ?',
];

const plusSusceptible = generatorTool({
  id: 'plus-susceptible',
  title: 'Qui est le plus susceptible ?',
  category: 'Jeux & divertissement',
  icon: 'Users',
  accent: 'blue',
  description: 'Une question, un groupe, et le hasard désigne une personne.',
  keywords: ['susceptible', 'soirée', 'amis', 'questions', 'hasard', 'jeu', 'groupe'],
  fields: [
    { id: 'joueurs', label: 'Joueurs, un par ligne', type: 'textarea', default: 'Camille\nLouis\nInès\nNoah', rows: 5, wide: true },
  ],
  buttonLabel: 'Tirer une question',
  resultLabel: 'Question',
  generate(v) {
    const players = String(v.joueurs || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!players.length) return { value: 'Ajoutez au moins un joueur.', sub: '' };
    const prompt = pick(SUSCEPTIBLE_PROMPTS);
    const player = pick(players);
    return { value: prompt, sub: `Le hasard désigne : ${player}`, copy: `${prompt} — ${player}` };
  },
});

/* ============================ Générateur de questions ==================== */

const QUESTIONS = {
  glace: ['Quel est le meilleur conseil qu’on t’ait donné ?', 'Qu’est-ce qui te fait rire à coup sûr ?', 'Quel est ton souvenir d’enfance préféré ?', 'Si tu pouvais dîner avec une personne, qui choisirais-tu ?', 'Quelle petite habitude te rend heureux ?', 'Quel est le dernier risque que tu as pris ?'],
  voyage: ['Quel pays veux-tu absolument visiter ?', 'Quel est ton meilleur souvenir de voyage ?', 'Plutôt montagne ou mer ?', 'Quel objet emportes-tu toujours en voyage ?', 'Quel voyage t’a le plus surpris ?', 'Quelle ville te ressemble le plus ?'],
  créatif: ['Quel serait le titre de ton autobiographie ?', 'Si tu ouvrais un restaurant, quel serait son menu ?', 'Quelle chanson décrit ta semaine ?', 'Quel superpouvoir choisirais-tu pour une journée ?', 'Quel film aimerais-tu revoir pour la première fois ?', 'Quelle idée te réveille la nuit ?'],
};

const generateurQuestions = generatorTool({
  id: 'generateur-questions',
  title: 'Générateur de questions',
  category: 'Jeux & divertissement',
  icon: 'MessageCircle',
  accent: 'ink',
  description: 'Des questions pour lancer une conversation ou animer un repas.',
  keywords: ['questions', 'conversation', 'briser la glace', 'soirée', 'jeu', 'discussion'],
  fields: [
    { id: 'categorie', label: 'Ambiance', type: 'select', options: [{ value: 'glace', label: 'Briser la glace' }, { value: 'voyage', label: 'Voyage' }, { value: 'créatif', label: 'Créatif' }], default: 'glace', wide: true },
  ],
  buttonLabel: 'Tirer une question',
  resultLabel: 'Question',
  generate(v) {
    const list = QUESTIONS[v.categorie] || QUESTIONS.glace;
    const question = pick(list);
    return { value: question, sub: 'À tour de rôle, répondez sans réfléchir trop longtemps.', copy: question };
  },
});

/* ================================== Énigmes ============================== */

const ENIGMES = [
  { q: 'Plus j’en prends, plus j’en laisse derrière moi. Qui suis-je ?', a: 'Les pas.', h: 'Pense à une promenade.' },
  { q: 'J’ai des dents mais je ne mords pas. Qui suis-je ?', a: 'Un peigne.', h: 'Il sert le matin.' },
  { q: 'Je parle toutes les langues mais je n’ai pas de bouche. Qui suis-je ?', a: 'Un écho.', h: 'On l’entend dans une grotte.' },
  { q: 'Plus je sèche, plus je deviens mouillée. Qui suis-je ?', a: 'Une serviette.', h: 'Elle sert après la douche.' },
  { q: 'Je suis toujours devant toi mais tu ne peux pas me toucher. Qui suis-je ?', a: 'L’avenir.', h: 'Il n’est pas encore arrivé.' },
  { q: 'Je peux être plein sans jamais boire. Qui suis-je ?', a: 'Un calendrier.', h: 'Il a des dates.' },
  { q: 'Je vole sans ailes et je pleure sans yeux. Qui suis-je ?', a: 'Un nuage.', h: 'Il annonce parfois la pluie.' },
  { q: 'Je monte et je descends sans bouger. Qui suis-je ?', a: 'Un escalier.', h: 'On le prend pour changer d’étage.' },
];

const enigmes = {
  id: 'enigmes',
  title: 'Énigmes express',
  category: 'Jeux & divertissement',
  icon: 'Lightbulb',
  accent: 'yellow',
  description: 'Une devinette, un indice, et la réponse cachée quand vous êtes prêts.',
  keywords: ['énigme', 'devinette', 'réponse', 'indice', 'jeu', 'réflexion', 'logique'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Prenez le temps de chercher. L’indice et la réponse restent cachés jusqu’à votre clic.</p></div>
          <button type="button" class="btn btn--ink btn--block" data-riddle="next">${icon('RefreshCw')}<span>Nouvelle énigme</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Énigme</span><span class="game-badge">${icon('Lightbulb')}</span></div>
          <p class="riddle-question" id="riddle-question">—</p>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-riddle="hint">${icon('Eye')}<span>Indice</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-riddle="answer">${icon('EyeOff')}<span>Réponse</span></button>
          </div>
          <p class="riddle-hint" id="riddle-hint" hidden></p>
          <p class="riddle-answer" id="riddle-answer" hidden></p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let current = null;
    function next() {
      current = pick(ENIGMES);
      $('riddle-question').textContent = current.q;
      $('riddle-hint').hidden = true;
      $('riddle-answer').hidden = true;
      $('riddle-hint').textContent = `Indice : ${current.h}`;
      $('riddle-answer').textContent = `Réponse : ${current.a}`;
    }
    root.querySelector('[data-riddle="next"]').addEventListener('click', next);
    root.querySelector('[data-riddle="hint"]').addEventListener('click', () => { $('riddle-hint').hidden = false; });
    root.querySelector('[data-riddle="answer"]').addEventListener('click', () => { $('riddle-answer').hidden = false; });
    next();
  },
};

/* ================================ Jeu de mémoire ========================= */

const MEMORY_EMOJIS = ['🍎', '🍋', '🍇', '🍓', '🍒', '🥝', '🍑', '🍍'];

const jeuMemoire = {
  id: 'jeu-memoire',
  title: 'Jeu de mémoire',
  category: 'Jeux & divertissement',
  icon: 'Brain',
  accent: 'blue',
  description: 'Retrouvez les paires d’emojis avec le moins de coups possible.',
  keywords: ['mémoire', 'memory', 'paires', 'emojis', 'jeu', 'concentration', 'cartes'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Retournez deux cartes. Si elles forment une paire, elles restent visibles. Sinon, elles se cachent de nouveau.</p></div>
          <button type="button" class="btn btn--ink btn--block" data-memory="new">${icon('RefreshCw')}<span>Nouvelle partie</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Paires</span><span class="game-badge" id="memory-moves">0 coup</span></div>
          <div class="memory-grid" id="memory-grid"></div>
          <p class="result-sub" id="memory-status">Trouvez les 8 paires.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let cards = [];
    let first = null;
    let second = null;
    let lock = false;
    let moves = 0;
    let timeout = null;

    function newGame() {
      clearTimeout(timeout);
      cards = secureShuffle([...MEMORY_EMOJIS, ...MEMORY_EMOJIS]).map((emoji, index) => ({ id: index, emoji, flipped: false, matched: false }));
      first = null;
      second = null;
      lock = false;
      moves = 0;
      $('memory-status').textContent = 'Trouvez les 8 paires.';
      paint();
    }

    function paint() {
      $('memory-grid').innerHTML = cards.map((card) => `<button type="button" class="memory-card${card.flipped || card.matched ? ' is-flipped' : ''}${card.matched ? ' is-matched' : ''}" data-card="${card.id}" aria-label="${card.flipped || card.matched ? card.emoji : 'Carte cachée'}"${card.matched ? ' disabled' : ''}>${card.flipped || card.matched ? card.emoji : '?'}</button>`).join('');
      $('memory-grid').querySelectorAll('[data-card]').forEach((btn) => {
        btn.addEventListener('click', () => flip(Number(btn.dataset.card)));
      });
      $('memory-moves').textContent = `${moves} coup${moves > 1 ? 's' : ''}`;
    }

    function flip(id) {
      if (lock) return;
      const card = cards.find((item) => item.id === id);
      if (!card || card.flipped || card.matched) return;
      card.flipped = true;
      if (!first) {
        first = card;
        paint();
        return;
      }
      second = card;
      moves += 1;
      paint();
      if (first.emoji === second.emoji) {
        first.matched = true;
        second.matched = true;
        first = null;
        second = null;
        paint();
        if (cards.every((item) => item.matched)) {
          $('memory-status').textContent = `Bravo, toutes les paires en ${moves} coups !`;
          beep(880, 0.2);
        }
      } else {
        lock = true;
        timeout = setTimeout(() => {
          first.flipped = false;
          second.flipped = false;
          first = null;
          second = null;
          lock = false;
          paint();
        }, 700);
      }
    }

    root.querySelector('[data-memory="new"]').addEventListener('click', newGame);
    newGame();
    return () => clearTimeout(timeout);
  },
};

/* =============================== Test de réflexes ======================== */

const testReflexes = {
  id: 'test-reflexes',
  title: 'Test de réflexes',
  category: 'Jeux & divertissement',
  icon: 'Zap',
  accent: 'yellow',
  description: 'Attendez le vert, cliquez le plus vite possible et mesurez votre temps.',
  keywords: ['réflexes', 'reflexes', 'vitesse', 'clic', 'temps', 'réaction', 'test', 'jeu'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Cliquez sur « Démarrer », attendez que la zone devienne verte, puis cliquez dessus. Cliquer trop tôt annule la manche.</p></div>
          <button type="button" class="btn btn--ink btn--block" data-reflex="start">${icon('Play')}<span>Démarrer</span></button>
          <div class="breakdown" id="reflex-best"></div>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Réflexes</span><span class="game-badge">${icon('Zap')}</span></div>
          <button type="button" class="reflex-zone" id="reflex-zone" data-reflex="zone">Cliquez sur Démarrer</button>
          <p class="result-sub" id="reflex-status">Prêt pour le test ?</p>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:test-reflexes:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    const zone = $('reflex-zone');
    let phase = 'idle';
    let readyAt = 0;
    let timeout = null;
    let best = readJSON(key, null);

    function paintBest() {
      $('reflex-best').innerHTML = best ? `<div class="breakdown__row"><span>Meilleur temps</span><strong>${best} ms</strong></div>` : '';
    }

    function start() {
      clearTimeout(timeout);
      phase = 'waiting';
      zone.className = 'reflex-zone is-waiting';
      zone.textContent = 'Attendez le vert…';
      $('reflex-status').textContent = 'Ne cliquez pas encore.';
      timeout = setTimeout(() => {
        phase = 'ready';
        readyAt = performance.now();
        zone.className = 'reflex-zone is-ready';
        zone.textContent = 'CLIQUEZ !';
        $('reflex-status').textContent = 'Maintenant !';
      }, 1200 + secureRandomInt(2300));
    }

    zone.addEventListener('click', () => {
      if (phase === 'waiting') {
        clearTimeout(timeout);
        phase = 'idle';
        zone.className = 'reflex-zone is-early';
        zone.textContent = 'Trop tôt !';
        $('reflex-status').textContent = 'Cliquez sur Démarrer pour réessayer.';
        return;
      }
      if (phase !== 'ready') return;
      const ms = Math.round(performance.now() - readyAt);
      phase = 'done';
      zone.className = 'reflex-zone is-done';
      zone.textContent = `${ms} ms`;
      $('reflex-status').textContent = ms < 250 ? 'Excellent réflexe !' : ms < 400 ? 'Très bon temps.' : 'Pas mal, réessayez !';
      if (!best || ms < best) {
        best = ms;
        writeJSON(key, best);
        paintBest();
      }
    });
    root.querySelector('[data-reflex="start"]').addEventListener('click', start);
    paintBest();
    return () => clearTimeout(timeout);
  },
};

/* ================================ Test de frappe ========================= */

const TYPING_SAMPLE = 'Les petits outils du quotidien rendent les journées plus simples et plus légères.';

const testFrappe = {
  id: 'test-frappe',
  title: 'Test de vitesse de frappe',
  category: 'Jeux & divertissement',
  icon: 'Keyboard',
  accent: 'ink',
  description: 'Recopiez une phrase et découvrez votre vitesse en mots par minute.',
  keywords: ['frappe', 'clavier', 'vitesse', 'wpm', 'dactylographie', 'test', 'précision'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="typing-sample" id="typing-sample">${escapeHtml(TYPING_SAMPLE)}</div>
          <div class="field"><label for="typing-input">Recopiez la phrase</label><textarea class="textarea" id="typing-input" rows="3" spellcheck="false" placeholder="Commencez à taper…"></textarea></div>
          <button type="button" class="btn btn--ghost btn--block" data-typing="reset">${icon('RotateCcw')}<span>Recommencer</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Votre score</span><span class="game-badge" id="typing-time">0,0 s</span></div>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="typing-wpm">0</strong><span>Mots/min</span></div>
            <div class="stat-tile"><strong id="typing-accuracy">100 %</strong><span>Précision</span></div>
          </div>
          <p class="result-sub" id="typing-status">Le chrono démarre à la première frappe.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('typing-input');
    let startedAt = null;
    let timer = null;
    let finished = false;

    function reset() {
      clearInterval(timer);
      timer = null;
      startedAt = null;
      finished = false;
      input.value = '';
      input.disabled = false;
      $('typing-time').textContent = '0,0 s';
      $('typing-wpm').textContent = '0';
      $('typing-accuracy').textContent = '100 %';
      $('typing-status').textContent = 'Le chrono démarre à la première frappe.';
      $('typing-sample').textContent = TYPING_SAMPLE;
      input.focus();
    }

    function update() {
      if (!startedAt || finished) return;
      const elapsed = (performance.now() - startedAt) / 1000;
      const typed = input.value;
      let correct = 0;
      for (let i = 0; i < typed.length; i += 1) if (typed[i] === TYPING_SAMPLE[i]) correct += 1;
      const wpm = elapsed > 0 ? (correct / 5) / (elapsed / 60) : 0;
      const accuracy = typed.length ? (correct / typed.length) * 100 : 100;
      $('typing-time').textContent = `${fmtFlex(elapsed, 1)} s`;
      $('typing-wpm').textContent = fmtFlex(wpm, 0);
      $('typing-accuracy').textContent = `${fmtFlex(accuracy, 0)} %`;
      if (typed.length >= TYPING_SAMPLE.length) {
        finished = true;
        clearInterval(timer);
        timer = null;
        input.disabled = true;
        $('typing-status').textContent = typed === TYPING_SAMPLE ? 'Parfait, texte recopié sans erreur !' : 'Terminé. Comparez avec le modèle pour voir les écarts.';
      }
    }

    input.addEventListener('input', () => {
      if (finished) return;
      if (!startedAt) {
        startedAt = performance.now();
        timer = setInterval(update, 100);
      }
      update();
    });
    root.querySelector('[data-typing="reset"]').addEventListener('click', reset);
    reset();
    return () => clearInterval(timer);
  },
};

/* ================================== Dé virtuel =========================== */

const deVirtuel = generatorTool({
  id: 'de-virtuel',
  title: 'Dé virtuel',
  category: 'Jeux & divertissement',
  icon: 'Dices',
  accent: 'red',
  description: 'Lancez un ou plusieurs dés à plusieurs faces, sans sortir de la page.',
  keywords: ['dé', 'de', 'dés', 'dice', 'd6', 'd20', 'hasard', 'jeu de rôle', 'lancer'],
  fields: [
    { id: 'faces', label: 'Type de dé', type: 'select', options: [{ value: '4', label: 'd4' }, { value: '6', label: 'd6' }, { value: '8', label: 'd8' }, { value: '10', label: 'd10' }, { value: '12', label: 'd12' }, { value: '20', label: 'd20' }, { value: '100', label: 'd100' }], default: '6' },
    { id: 'nombre', label: 'Nombre de dés', type: 'number', default: 2, min: 1, max: 10, step: 1, integer: true },
  ],
  buttonLabel: 'Lancer les dés',
  resultLabel: 'Total',
  generate(v) {
    const faces = clamp(Number(v.faces) || 6, 2, 100);
    const count = clamp(Math.floor(Number(v.nombre)) || 1, 1, 10);
    const rolls = Array.from({ length: count }, () => secureRandomInt(faces) + 1);
    const total = rolls.reduce((sum, value) => sum + value, 0);
    return {
      value: String(total),
      sub: `${count} dé${count > 1 ? 's' : ''} à ${faces} faces · ${rolls.join(' + ')}`,
      rows: rolls.map((value, index) => [`Dé ${index + 1}`, String(value)]),
      copy: `Lancer de ${count}d${faces} : ${rolls.join(' + ')} = ${total}`,
    };
  },
});

/* ================================ Pile ou face =========================== */

const pileOuFace = {
  id: 'pile-ou-face',
  title: 'Pile ou face',
  category: 'Jeux & divertissement',
  icon: 'Coins',
  accent: 'yellow',
  description: 'Un tirage à deux issues, avec une pièce qui tourne pour le plaisir.',
  keywords: ['pile', 'face', 'pièce', 'piece', 'hasard', 'tirage', 'jeu'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Le résultat est tiré au hasard. La pièce n’a pas de mémoire : chaque lancer est indépendant.</p></div>
          <button type="button" class="btn btn--ink btn--block" data-coin="flip">${icon('Coins')}<span>Lancer la pièce</span></button>
          <button type="button" class="btn btn--ghost btn--block" data-coin="reset">${icon('RotateCcw')}<span>Remettre à zéro</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Pile ou face</span><span class="game-badge">${icon('Sparkles')}</span></div>
          <div class="coin" id="coin"><span id="coin-face">?</span></div>
          <div class="result-value" id="coin-result">Prêt ?</div>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="coin-pile">0</strong><span>Pile</span></div>
            <div class="stat-tile"><strong id="coin-face-count">0</strong><span>Face</span></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let flipping = false;
    let timeout = null;
    let score = { pile: 0, face: 0 };

    function paintScore() {
      $('coin-pile').textContent = String(score.pile);
      $('coin-face-count').textContent = String(score.face);
    }

    function flip() {
      if (flipping) return;
      flipping = true;
      $('coin').classList.add('is-flipping');
      $('coin-face').textContent = '…';
      $('coin-result').textContent = 'La pièce tourne…';
      timeout = setTimeout(() => {
        const result = secureRandomInt(2) === 0 ? 'pile' : 'face';
        score[result] += 1;
        $('coin').classList.remove('is-flipping');
        $('coin-face').textContent = result === 'pile' ? 'P' : 'F';
        $('coin-result').textContent = result === 'pile' ? 'Pile !' : 'Face !';
        paintScore();
        flipping = false;
        beep(result === 'pile' ? 660 : 880, 0.12);
      }, 700);
    }

    root.querySelector('[data-coin="flip"]').addEventListener('click', flip);
    root.querySelector('[data-coin="reset"]').addEventListener('click', () => {
      score = { pile: 0, face: 0 };
      paintScore();
      $('coin-face').textContent = '?';
      $('coin-result').textContent = 'Prêt ?';
    });
    paintScore();
    return () => clearTimeout(timeout);
  },
};

/* ================================ Calcul de score ======================== */

export const jeuxTools3 = [
  actionVerite,
  plusSusceptible,
  generateurQuestions,
  enigmes,
  jeuMemoire,
  testReflexes,
  testFrappe,
  deVirtuel,
  pileOuFace,
];
