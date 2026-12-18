import './etudes.css';
import { calcTool, textTool, uid } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import {
  icon, num, fmtFlex, copyText, escapeHtml, showToast, copyButton, breakdownRows, optionsHTML,
} from '../lib/ui.js';
import { secureShuffle, secureRandomInt, daysBetween, todayISO, formatFrenchDate, addDateDuration } from '../lib/calc.js';

const STORAGE = {
  flashcards: 'boussole:tool:flashcards:v1',
  quiz: 'boussole:tool:createur-quiz:v1',
  mentalBest: 'boussole:tool:calcul-mental:best:v1',
};

const readStore = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const writeStore = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Le stockage local peut être bloqué : les données restent en mémoire. */
  }
};

const parseNotes = (input) => {
  const raw = String(input || '').trim();
  if (!raw) return [];
  let tokens;
  if (/\n/.test(raw)) tokens = raw.split(/\n+/);
  else if (raw.includes(';')) tokens = raw.split(/;+/);
  else if (/,\s/.test(raw)) tokens = raw.split(/,\s*/);
  else if ((raw.match(/,/g) || []).length > 1) tokens = raw.split(/,+/);
  else tokens = raw.split(/\s+/);
  return tokens.map((value) => num(value.trim())).filter((value) => Number.isFinite(value));
};

const appreciation = (average) => {
  if (average >= 16) return 'Très bien';
  if (average >= 14) return 'Bien';
  if (average >= 12) return 'Assez bien';
  if (average >= 10) return 'Passable';
  return 'Insuffisant';
};

/* ------------------------------- Moyennes -------------------------------- */

const moyenne = textTool({
  id: 'moyenne-scolaire',
  title: 'Moyenne scolaire',
  category: 'Études & apprentissage',
  icon: 'GraduationCap',
  accent: 'blue',
  description: 'Collez vos notes sur 20 et obtenez la moyenne, le minimum et le maximum.',
  keywords: ['moyenne', 'notes', 'scolaire', 'bulletin', 'élève', 'eleve', 'calcul', 'sur 20'],
  inputLabel: 'Vos notes (une par ligne ou séparées par des virgules)',
  placeholder: '12\n15,5\n9\n17',
  defaultValue: '12\n15,5\n9\n17',
  outputLabel: 'Votre moyenne',
  live: true,
  run(input) {
    const notes = parseNotes(input);
    if (!notes.length) return 'Ajoutez au moins une note numérique.';
    const sum = notes.reduce((total, note) => total + note, 0);
    const average = sum / notes.length;
    const min = Math.min(...notes);
    const max = Math.max(...notes);
    return [
      `Moyenne : ${fmtFlex(average, 2)} / 20`,
      `Appréciation : ${appreciation(average)}`,
      `Notes : ${notes.length} · minimum ${fmtFlex(min, 2)} · maximum ${fmtFlex(max, 2)}`,
      `Total : ${fmtFlex(sum, 2)} points`,
    ].join('\n');
  },
  note: 'Les notes doivent être sur 20. Les décimales avec une virgule sont acceptées.',
});

const moyenneCoef = textTool({
  id: 'moyenne-coefficients',
  title: 'Moyenne avec coefficients',
  category: 'Études & apprentissage',
  icon: 'ChartBar',
  accent: 'yellow',
  description: 'Une note, un coefficient : obtenez la moyenne pondérée de votre bulletin.',
  keywords: ['moyenne', 'coefficient', 'pondérée', 'ponderee', 'notes', 'bulletin', 'scolaire'],
  inputLabel: 'Une ligne par matière : note / coefficient',
  placeholder: 'Maths : 15 / 3\nFrançais : 12 / 2\nHistoire : 9 / 1',
  defaultValue: 'Maths : 15 / 3\nFrançais : 12 / 2\nHistoire : 9 / 1',
  outputLabel: 'Moyenne pondérée',
  live: true,
  run(input) {
    const lines = String(input || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const rows = [];
    for (const [index, line] of lines.entries()) {
      const numbers = [...line.matchAll(/-?\d+(?:[.,]\d+)?/g)];
      if (numbers.length < 2) continue;
      const note = num(numbers[0][0]);
      const coef = num(numbers[1][0]);
      if (!Number.isFinite(note) || !Number.isFinite(coef) || coef <= 0) continue;
      const label = line.slice(0, numbers[0].index).replace(/[:\-–—\s]+$/g, '').trim() || `Matière ${index + 1}`;
      rows.push({ label, note, coef });
    }
    if (!rows.length) return 'Format attendu : « Maths : 15 / 3 » (note puis coefficient).';
    const totalCoef = rows.reduce((sum, row) => sum + row.coef, 0);
    const weighted = rows.reduce((sum, row) => sum + row.note * row.coef, 0);
    const average = weighted / totalCoef;
    return [
      ...rows.map((row) => `${row.label} : ${fmtFlex(row.note, 2)} × ${fmtFlex(row.coef, 2)} = ${fmtFlex(row.note * row.coef, 2)}`),
      '',
      `Total des coefficients : ${fmtFlex(totalCoef, 2)}`,
      `Moyenne pondérée : ${fmtFlex(average, 2)} / 20`,
      `Appréciation : ${appreciation(average)}`,
    ].join('\n');
  },
  note: 'Chaque ligne doit contenir une note puis un coefficient. Exemple : « Maths : 15 / 3 ».',
});

const simulateur = calcTool({
  id: 'simulateur-notes',
  title: 'Note nécessaire pour atteindre un objectif',
  category: 'Études & apprentissage',
  icon: 'Target',
  accent: 'red',
  description: 'Quelle note devez-vous obtenir au prochain contrôle pour atteindre votre moyenne cible ?',
  keywords: ['simulateur', 'note', 'objectif', 'moyenne', 'contrôle', 'examen', 'coefficient', 'nécessaire'],
  fields: [
    { id: 'current', label: 'Moyenne actuelle', type: 'number', default: 11, min: 0, max: 20, step: 0.1, unit: '/20' },
    { id: 'acquired', label: 'Coefficient déjà acquis', type: 'number', default: 3, min: 0, step: 1, integer: true },
    { id: 'target', label: 'Moyenne visée', type: 'number', default: 13, min: 0, max: 20, step: 0.1, unit: '/20' },
    { id: 'remaining', label: 'Coefficient restant', type: 'number', default: 2, min: 0.1, step: 0.5 },
  ],
  compute(values) {
    const { current, acquired, target, remaining } = values;
    if (![current, acquired, target, remaining].every(Number.isFinite) || remaining <= 0 || acquired < 0) return null;
    const needed = (target * (acquired + remaining) - current * acquired) / remaining;
    const possible = needed <= 20;
    return {
      label: 'Note nécessaire',
      value: `${fmtFlex(needed, 2)} / 20`,
      sub: possible ? (needed <= 0 ? 'Votre objectif est déjà atteint.' : 'Objectif atteignable avec cette note.') : 'Objectif impossible avec ce coefficient restant.',
      rows: [
        ['Moyenne actuelle', `${fmtFlex(current, 2)} / 20`],
        ['Coefficient acquis', fmtFlex(acquired, 2)],
        ['Objectif visé', `${fmtFlex(target, 2)} / 20`],
        ['Note minimale nécessaire', `${fmtFlex(needed, 2)} / 20`, true],
      ],
      copy: `Pour viser ${fmtFlex(target, 2)}/20, il faut ${fmtFlex(needed, 2)}/20 au prochain contrôle (coefficient ${fmtFlex(remaining, 2)}).`,
    };
  },
  emptyText: 'Renseignez une moyenne actuelle, un objectif et un coefficient restant supérieur à 0.',
  note: 'Calcul arithmétique simple, sans arrondi officiel du bulletin.',
});

const mention = calcTool({
  id: 'mention-bac',
  title: 'Mention au bac',
  category: 'Études & apprentissage',
  icon: 'Award',
  accent: 'yellow',
  description: 'À quelle mention correspond une moyenne au baccalauréat ?',
  keywords: ['bac', 'baccalauréat', 'mention', 'moyenne', 'très bien', 'assez bien', 'résultat'],
  fields: [{ id: 'average', label: 'Moyenne générale', type: 'number', default: 14.2, min: 0, max: 20, step: 0.1, unit: '/20' }],
  compute(values) {
    const average = values.average;
    if (!Number.isFinite(average) || average < 0 || average > 20) return null;
    const label = average >= 16 ? 'Très bien' : average >= 14 ? 'Bien' : average >= 12 ? 'Assez bien' : average >= 10 ? 'Passable' : 'Insuffisant';
    return {
      label: 'Mention',
      value: label,
      sub: `Avec ${fmtFlex(average, 2)} / 20`,
      rows: [
        ['10 à 11,99', 'Passable'],
        ['12 à 13,99', 'Assez bien'],
        ['14 à 15,99', 'Bien'],
        ['16 et plus', 'Très bien'],
        ['Votre moyenne', `${fmtFlex(average, 2)} / 20`, true],
      ],
      copy: `Avec ${fmtFlex(average, 2)}/20, la mention est « ${label} ».`,
    };
  },
  note: 'Seuils indicatifs de la mention au baccalauréat général. Les règles officielles peuvent évoluer.',
});

const fiches = trackerTool({
  id: 'fiches-revision',
  title: 'Fiches de révision',
  category: 'Études & apprentissage',
  icon: 'NotebookPen',
  accent: 'blue',
  description: 'Un carnet local pour garder vos fiches par matière et les retrouver vite.',
  keywords: ['fiche', 'révision', 'revision', 'carnet', 'notes', 'matière', 'étude', 'apprendre'],
  mode: 'notes',
  titleLabel: 'Matière / titre',
  inputLabel: 'Contenu de la fiche',
  placeholder: 'Ex. : dates clés, formule, définition…',
  addLabel: 'Ajouter la fiche',
  note: 'Les fiches restent dans ce navigateur. Aucun compte, aucun envoi.',
});

/* ------------------------------- Flashcards ------------------------------ */

const flashcards = {
  id: 'flashcards',
  title: 'Flashcards',
  category: 'Études & apprentissage',
  icon: 'Layers',
  accent: 'red',
  description: 'Créez des cartes question-réponse et révisez en les retournant.',
  keywords: ['flashcards', 'cartes', 'révision', 'revision', 'question', 'réponse', 'mémorisation', 'étude'],
  render() {
    return '<div class="flashcards" data-flashcards></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-flashcards]');
    let cards = readStore(STORAGE.flashcards, []);
    if (!Array.isArray(cards)) cards = [];
    let deck = [];
    let index = 0;
    let revealed = false;

    const save = () => writeStore(STORAGE.flashcards, cards);

    function buildDeck() {
      deck = secureShuffle(cards);
      index = 0;
      revealed = false;
    }

    function render() {
      if (!deck.length && cards.length) buildDeck();
      const current = deck[index];
      mount.innerHTML = `
        <div class="flashcards__head">
          <div class="stat-grid">
            <div class="stat-tile"><strong>${cards.length}</strong><span>Cartes</span></div>
            <div class="stat-tile"><strong>${deck.length ? `${index + 1}/${deck.length}` : '0'}</strong><span>Progression</span></div>
          </div>
        </div>
        <form class="flashcards__add" data-flash-add autocomplete="off">
          <div class="field"><label for="flash-question">Question</label><input class="input" id="flash-question" data-flash-q type="text" placeholder="Ex. : Quelle est la capitale de l’Australie ?" maxlength="240" /></div>
          <div class="field"><label for="flash-answer">Réponse</label><input class="input" id="flash-answer" data-flash-a type="text" placeholder="Ex. : Canberra" maxlength="240" /></div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        ${current ? `
          <div class="flashcard" data-flash-card>
            <p class="flashcard__eyebrow">Question ${index + 1} sur ${deck.length}</p>
            <p class="flashcard__question">${escapeHtml(current.q)}</p>
            <div class="flashcard__answer${revealed ? ' is-visible' : ''}" aria-live="polite">${revealed ? escapeHtml(current.a) : 'La réponse est masquée.'}</div>
            <div class="flashcard__actions">
              <button type="button" class="btn btn--ghost btn--sm" data-flash-prev ${index === 0 ? 'disabled' : ''}>${icon('ChevronLeft')}<span>Précédent</span></button>
              <button type="button" class="btn btn--yellow btn--sm" data-flash-reveal>${icon('Eye')}<span>${revealed ? 'Masquer' : 'Afficher la réponse'}</span></button>
              <button type="button" class="btn btn--ghost btn--sm" data-flash-next ${index >= deck.length - 1 ? 'disabled' : ''}><span>Suivant</span>${icon('ChevronRight')}</button>
            </div>
            <button type="button" class="text-btn flashcards__shuffle" data-flash-shuffle>${icon('Shuffle')}<span>Mélanger les cartes</span></button>
          </div>` : `<p class="tracker-empty">Ajoutez votre première carte pour commencer à réviser.</p>`}
        <div class="flashcards__list">
          ${cards.length ? cards.map((card) => `<div class="flashcards__row"><span><strong>${escapeHtml(card.q)}</strong><small>${escapeHtml(card.a)}</small></span><button type="button" class="tracker-del" data-flash-delete="${escapeHtml(card.id)}" aria-label="Supprimer la carte">${icon('X')}</button></div>`).join('') : ''}
        </div>
        ${cards.length ? `<div class="tracker__foot"><button type="button" class="text-btn" data-flash-clear>${icon('Trash2')}<span>Tout effacer</span></button></div>` : ''}`;

      mount.querySelector('[data-flash-add]').addEventListener('submit', (event) => {
        event.preventDefault();
        const q = mount.querySelector('[data-flash-q]').value.trim();
        const a = mount.querySelector('[data-flash-a]').value.trim();
        if (!q || !a) {
          showToast('Remplissez la question et la réponse.');
          return;
        }
        cards.unshift({ id: uid('fc'), q, a });
        save();
        buildDeck();
        render();
      });
      mount.querySelector('[data-flash-reveal]')?.addEventListener('click', () => {
        revealed = !revealed;
        render();
      });
      mount.querySelector('[data-flash-prev]')?.addEventListener('click', () => {
        index = Math.max(0, index - 1);
        revealed = false;
        render();
      });
      mount.querySelector('[data-flash-next]')?.addEventListener('click', () => {
        index = Math.min(deck.length - 1, index + 1);
        revealed = false;
        render();
      });
      mount.querySelector('[data-flash-shuffle]')?.addEventListener('click', () => {
        buildDeck();
        render();
      });
      mount.querySelectorAll('[data-flash-delete]').forEach((button) => {
        button.addEventListener('click', () => {
          cards = cards.filter((card) => card.id !== button.dataset.flashDelete);
          save();
          buildDeck();
          render();
        });
      });
      mount.querySelector('[data-flash-clear]')?.addEventListener('click', () => {
        cards = [];
        deck = [];
        save();
        render();
        showToast('Cartes effacées.');
      });
    }

    buildDeck();
    render();
  },
};

/* ------------------------------- Quiz générique -------------------------- */

const shuffleOptions = (question) => {
  const options = question.options.map((label, index) => ({ label, correct: index === question.answer }));
  return { ...question, options: secureShuffle(options) };
};

function mountQuiz(container, questions, { bestKey = '' } = {}) {
  let deck = secureShuffle(questions).map(shuffleOptions);
  let index = 0;
  let score = 0;
  let answered = false;

  function finish() {
    const best = Number(readStore(bestKey, 0)) || 0;
    if (bestKey && score > best) writeStore(bestKey, score);
    container.innerHTML = `
      <div class="quiz-result">
        <span class="quiz-result__icon">${icon('Trophy')}</span>
        <h3>${score} / ${deck.length}</h3>
        <p>${score === deck.length ? 'Sans faute, bravo !' : score >= deck.length / 2 ? 'Bon score, continuez comme ça.' : 'Un petit entraînement de plus fera la différence.'}</p>
        <button type="button" class="btn btn--ink" data-quiz-restart>${icon('RefreshCw')}<span>Rejouer</span></button>
      </div>`;
    container.querySelector('[data-quiz-restart]').addEventListener('click', () => {
      deck = secureShuffle(questions).map(shuffleOptions);
      index = 0;
      score = 0;
      answered = false;
      renderQuestion();
    });
  }

  function renderQuestion() {
    if (index >= deck.length) {
      finish();
      return;
    }
    const question = deck[index];
    answered = false;
    container.innerHTML = `
      <div class="quiz">
        <div class="quiz__top"><span>Question ${index + 1} / ${deck.length}</span><strong>${score} point${score > 1 ? 's' : ''}</strong></div>
        <div class="quiz__progress" role="progressbar" aria-valuemin="0" aria-valuemax="${deck.length}" aria-valuenow="${index}"><span style="width:${(index / deck.length) * 100}%"></span></div>
        <h3 class="quiz__question">${escapeHtml(question.q)}</h3>
        <div class="quiz__options">
          ${question.options.map((option, optionIndex) => `<button type="button" class="quiz-option" data-quiz-option="${optionIndex}">${escapeHtml(option.label)}</button>`).join('')}
        </div>
        <div class="quiz__feedback" aria-live="polite"></div>
      </div>`;
    container.querySelectorAll('[data-quiz-option]').forEach((button) => {
      button.addEventListener('click', () => {
        if (answered) return;
        answered = true;
        const chosen = question.options[Number(button.dataset.quizOption)];
        if (chosen.correct) score += 1;
        container.querySelectorAll('[data-quiz-option]').forEach((optionButton, optionIndex) => {
          const option = question.options[optionIndex];
          optionButton.disabled = true;
          if (option.correct) optionButton.classList.add('is-correct');
          if (optionIndex === Number(button.dataset.quizOption) && !option.correct) optionButton.classList.add('is-wrong');
        });
        const feedback = container.querySelector('.quiz__feedback');
        feedback.innerHTML = `<p class="${chosen.correct ? 'is-correct' : 'is-wrong'}">${chosen.correct ? 'Bonne réponse !' : `La bonne réponse était : ${escapeHtml(question.options.find((option) => option.correct)?.label || '')}.`}</p>${question.explanation ? `<p>${escapeHtml(question.explanation)}</p>` : ''}<button type="button" class="btn btn--ink btn--sm" data-quiz-next>${index === deck.length - 1 ? 'Voir le score' : 'Question suivante'}${icon('ArrowRight')}</button>`;
        feedback.querySelector('[data-quiz-next]').addEventListener('click', () => {
          index += 1;
          renderQuestion();
        });
      });
    });
  }

  renderQuestion();
}

const createQuizTool = (config) => ({
  id: config.id,
  title: config.title,
  category: 'Études & apprentissage',
  icon: config.icon || 'CircleHelp',
  accent: config.accent || 'blue',
  description: config.description,
  keywords: config.keywords || [],
  render() {
    return `<div class="quiz-shell"><p class="quiz-intro">${escapeHtml(config.intro || 'Répondez aux questions et découvrez votre score.')}</p><div data-quiz-mount></div></div>`;
  },
  init(root) {
    const mount = root.querySelector('[data-quiz-mount]');
    mount.innerHTML = `<button type="button" class="btn btn--ink" data-quiz-start>${icon('Play')}<span>Commencer le quiz</span></button>`;
    mount.querySelector('[data-quiz-start]').addEventListener('click', () => mountQuiz(mount, config.questions, { bestKey: config.bestKey || '' }));
  },
});

/* ------------------------------ Banque culture --------------------------- */

const CULTURE_QUESTIONS = [
  { q: 'Quelle est la capitale de l’Australie ?', options: ['Sydney', 'Canberra', 'Melbourne', 'Perth'], answer: 1, explanation: 'Canberra est la capitale fédérale, même si Sydney est la ville la plus peuplée.' },
  { q: 'Qui a écrit « Les Misérables » ?', options: ['Émile Zola', 'Victor Hugo', 'Gustave Flaubert', 'Molière'], answer: 1, explanation: 'Victor Hugo publie Les Misérables en 1862.' },
  { q: 'Quelle planète est surnommée la planète rouge ?', options: ['Vénus', 'Jupiter', 'Mars', 'Mercure'], answer: 2, explanation: 'La surface de Mars contient de l’oxyde de fer, qui lui donne sa couleur.' },
  { q: 'Quel est le plus grand océan du monde ?', options: ['Atlantique', 'Indien', 'Arctique', 'Pacifique'], answer: 3, explanation: 'Le Pacifique couvre environ un tiers de la surface de la Terre.' },
  { q: 'En quelle année le mur de Berlin est-il tombé ?', options: ['1987', '1989', '1991', '1993'], answer: 1, explanation: 'La chute du mur a eu lieu le 9 novembre 1989.' },
  { q: 'Quelle langue est officielle au Brésil ?', options: ['Espagnol', 'Portugais', 'Anglais', 'Français'], answer: 1, explanation: 'Le portugais est la langue officielle du Brésil.' },
  { q: 'Qui a peint « La Nuit étoilée » ?', options: ['Claude Monet', 'Vincent van Gogh', 'Pablo Picasso', 'Paul Cézanne'], answer: 1, explanation: 'Van Gogh a peint cette œuvre en 1889.' },
  { q: 'Quel est le plus grand désert chaud du monde ?', options: ['Gobi', 'Sahara', 'Kalahari', 'Atacama'], answer: 1, explanation: 'Le Sahara est le plus grand désert chaud, devant le désert arabique.' },
  { q: 'Qui est associé à l’invention du téléphone ?', options: ['Thomas Edison', 'Alexander Graham Bell', 'Nikola Tesla', 'Guglielmo Marconi'], answer: 1, explanation: 'Bell a déposé le brevet du téléphone en 1876.' },
  { q: 'Dans quel pays se trouvent les pyramides de Gizeh ?', options: ['Soudan', 'Égypte', 'Libye', 'Jordanie'], answer: 1, explanation: 'Les pyramides de Gizeh se trouvent près du Caire, en Égypte.' },
  { q: 'Quelle est la monnaie du Japon ?', options: ['Won', 'Yuan', 'Yen', 'Ringgit'], answer: 2, explanation: 'Le yen est la monnaie officielle du Japon.' },
  { q: 'Qui a composé la Neuvième Symphonie ?', options: ['Mozart', 'Beethoven', 'Bach', 'Chopin'], answer: 1, explanation: 'Ludwig van Beethoven a composé sa Neuvième Symphonie entre 1822 et 1824.' },
  { q: 'Quelle est la capitale du Canada ?', options: ['Toronto', 'Vancouver', 'Montréal', 'Ottawa'], answer: 3, explanation: 'Ottawa est la capitale fédérale du Canada.' },
  { q: 'Quel organe pompe le sang dans le corps ?', options: ['Le foie', 'Le cœur', 'Les poumons', 'Les reins'], answer: 1, explanation: 'Le cœur propulse le sang dans la circulation sanguine.' },
  { q: 'Qui a écrit la saga Harry Potter ?', options: ['J. R. R. Tolkien', 'J. K. Rowling', 'Roald Dahl', 'Philip Pullman'], answer: 1, explanation: 'J. K. Rowling a publié le premier tome en 1997.' },
  { q: 'Quel est le symbole chimique de l’oxygène ?', options: ['O', 'Ox', 'O2', 'Og'], answer: 0, explanation: 'Le symbole de l’oxygène est O ; O₂ désigne la molécule de dioxygène.' },
  { q: 'Quelle guerre a duré de 1914 à 1918 ?', options: ['La Seconde Guerre mondiale', 'La Première Guerre mondiale', 'La guerre de Cent Ans', 'La guerre froide'], answer: 1, explanation: 'La Première Guerre mondiale s’achève le 11 novembre 1918.' },
  { q: 'Dans quelle ville se trouve la tour Eiffel ?', options: ['Lyon', 'Paris', 'Marseille', 'Bordeaux'], answer: 1, explanation: 'La tour Eiffel a été construite à Paris pour l’Exposition universelle de 1889.' },
  { q: 'Combien de touches compte un piano standard ?', options: ['66', '76', '88', '96'], answer: 2, explanation: 'Un piano moderne standard compte 88 touches.' },
  { q: 'Qui a écrit « Le Petit Prince » ?', options: ['Antoine de Saint-Exupéry', 'Albert Camus', 'Marcel Proust', 'Jules Verne'], answer: 0, explanation: 'Saint-Exupéry publie Le Petit Prince en 1943.' },
  { q: 'Dans quel pays se trouve le Machu Picchu ?', options: ['Chili', 'Pérou', 'Bolivie', 'Équateur'], answer: 1, explanation: 'Le Machu Picchu est un site inca situé au Pérou.' },
  { q: 'Qui a développé la théorie de la relativité ?', options: ['Isaac Newton', 'Albert Einstein', 'Galilée', 'Stephen Hawking'], answer: 1, explanation: 'Einstein publie la relativité restreinte en 1905 et la relativité générale en 1915.' },
  { q: 'Quelle est la capitale de l’Italie ?', options: ['Milan', 'Venise', 'Rome', 'Naples'], answer: 2, explanation: 'Rome est la capitale de l’Italie depuis 1871.' },
  { q: 'Quel fleuve traverse Paris ?', options: ['La Loire', 'Le Rhône', 'La Seine', 'La Garonne'], answer: 2, explanation: 'La Seine traverse Paris d’est en ouest.' },
];

const quizCulture = createQuizTool({
  id: 'quiz-culture-generale',
  title: 'Quiz de culture générale',
  category: 'Études & apprentissage',
  icon: 'Brain',
  accent: 'blue',
  description: 'Vingt-quatre questions pour tester votre culture générale, avec corrections.',
  keywords: ['quiz', 'culture générale', 'culture generale', 'questions', 'QCM', 'test', 'score'],
  intro: '24 questions, 4 choix, une correction après chaque réponse.',
  questions: CULTURE_QUESTIONS,
  bestKey: 'boussole:tool:quiz-culture:best:v1',
});

/* ------------------------------ Créateur de quiz ------------------------- */

const createurQuiz = {
  id: 'createur-quiz',
  title: 'Créateur de quiz',
  category: 'Études & apprentissage',
  icon: 'CircleHelp',
  accent: 'yellow',
  description: 'Écrivez vos propres questions à choix multiples, puis lancez le quiz.',
  keywords: ['créateur', 'quiz', 'QCM', 'questions', 'révision', 'examen', 'entraînement'],
  render() {
    return '<div class="quiz-builder" data-quiz-builder></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-quiz-builder]');
    let questions = readStore(STORAGE.quiz, []);
    if (!Array.isArray(questions)) questions = [];
    const save = () => writeStore(STORAGE.quiz, questions);

    function renderBuilder() {
      mount.innerHTML = `
        <form class="quiz-builder__form" data-quiz-form autocomplete="off">
          <div class="field"><label for="qb-question">Question</label><input class="input" id="qb-question" data-qb-question type="text" placeholder="Ex. : Quelle est la capitale du Portugal ?" maxlength="240" /></div>
          <div class="quiz-builder__options">
            ${['A', 'B', 'C', 'D'].map((letter, index) => `<div class="field"><label for="qb-option-${index}">Réponse ${letter}</label><input class="input" id="qb-option-${index}" data-qb-option="${index}" type="text" maxlength="160" /></div>`).join('')}
          </div>
          <div class="field"><label for="qb-correct">Bonne réponse</label><div class="select-wrap"><select class="select" id="qb-correct" data-qb-correct>${['A', 'B', 'C', 'D'].map((letter, index) => `<option value="${index}">${letter}</option>`).join('')}</select>${icon('ChevronDown')}</div></div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter la question</span></button>
        </form>
        <div class="quiz-builder__list">
          ${questions.length ? questions.map((question, index) => `<div class="quiz-builder__row"><span><strong>${index + 1}. ${escapeHtml(question.q)}</strong><small>Bonne réponse : ${escapeHtml(question.options[question.answer])}</small></span><button type="button" class="tracker-del" data-qb-delete="${index}" aria-label="Supprimer la question">${icon('X')}</button></div>`).join('') : '<p class="tracker-empty">Aucune question pour l’instant. Ajoutez-en une ci-dessus.</p>'}
        </div>
        <div class="inline-actions">
          <button type="button" class="btn btn--yellow" data-qb-start ${questions.length < 1 ? 'disabled' : ''}>${icon('Play')}<span>Lancer le quiz</span></button>
          ${questions.length ? `<button type="button" class="text-btn" data-qb-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
        </div>
        <div data-qb-player></div>`;

      mount.querySelector('[data-quiz-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const q = mount.querySelector('[data-qb-question]').value.trim();
        const options = [...mount.querySelectorAll('[data-qb-option]')].map((input) => input.value.trim());
        const answer = Number(mount.querySelector('[data-qb-correct]').value);
        if (!q || options.some((option) => !option)) {
          showToast('Remplissez la question et les quatre réponses.');
          return;
        }
        questions.push({ q, options, answer });
        save();
        renderBuilder();
      });
      mount.querySelectorAll('[data-qb-delete]').forEach((button) => {
        button.addEventListener('click', () => {
          questions.splice(Number(button.dataset.qbDelete), 1);
          save();
          renderBuilder();
        });
      });
      mount.querySelector('[data-qb-clear]')?.addEventListener('click', () => {
        questions = [];
        save();
        renderBuilder();
      });
      mount.querySelector('[data-qb-start]')?.addEventListener('click', () => {
        if (!questions.length) return;
        mountQuiz(mount.querySelector('[data-qb-player]'), questions);
      });
    }

    renderBuilder();
  },
};

/* -------------------------------- Générateur QCM ------------------------- */

const generateurQcm = textTool({
  id: 'generateur-qcm',
  title: 'Générateur de QCM',
  category: 'Études & apprentissage',
  icon: 'ListChecks',
  accent: 'red',
  description: 'Transformez des lignes « Question | A | B | C | bonne réponse » en QCM prêt à imprimer.',
  keywords: ['QCM', 'générateur', 'questions', 'réponses', 'examen', 'révision', 'corrigé'],
  inputLabel: 'Une question par ligne',
  placeholder: 'Capitale de l’Italie ? | Paris | Rome | Madrid | B',
  defaultValue: 'Capitale de l’Italie ? | Paris | Rome | Madrid | B\nAuteur des Misérables ? | Zola | Hugo | Camus | B',
  outputLabel: 'QCM et corrigé',
  downloadExt: '.txt',
  downloadName: 'qcm',
  live: true,
  run(input) {
    const lines = String(input || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const parsed = [];
    for (const [index, line] of lines.entries()) {
      const parts = line.split('|').map((part) => part.trim());
      if (parts.length < 5) return `Ligne ${index + 1} : utilisez 5 parties séparées par des barres verticales.`;
      const [q, a, b, c, answer] = parts;
      const answerIndex = ['A', 'B', 'C'].indexOf(answer.toUpperCase());
      if (answerIndex < 0) return `Ligne ${index + 1} : la bonne réponse doit être A, B ou C.`;
      parsed.push({ q, options: [a, b, c], answerIndex });
    }
    if (!parsed.length) return 'Ajoutez au moins une question.';
    const questions = parsed.map((item, index) => `${index + 1}. ${item.q}\n   A. ${item.options[0]}\n   B. ${item.options[1]}\n   C. ${item.options[2]}`).join('\n\n');
    const answers = parsed.map((item, index) => `${index + 1}. ${String.fromCharCode(65 + item.answerIndex)}`).join(' · ');
    return `${questions}\n\nCorrigé : ${answers}`;
  },
  note: 'Format : « Question | réponse A | réponse B | réponse C | A, B ou C ».',
});

/* ------------------------------ Banque orthographe ----------------------- */

const ORTHO_QUESTIONS = [
  { q: 'Quelle est la bonne orthographe ?', options: ['accueil', 'acceuil', 'aceuil', 'acueil'], answer: 0, explanation: 'On écrit « accueil », avec deux c et ueil.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['parmis', 'parmi', 'parmie', 'parmi'], answer: 1, explanation: '« Parmi » ne prend jamais de s final.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['dilemne', 'dilemme', 'dilême', 'dilem'], answer: 1, explanation: 'Le mot s’écrit « dilemme », avec deux m.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['conection', 'connexion', 'connexxion', 'connexon'], answer: 1, explanation: '« Connexion » prend deux n et un x.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['profesionnel', 'professionnel', 'professionel', 'proffessionnel'], answer: 1, explanation: '« Professionnel » prend deux s et deux n.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['apparament', 'apparemment', 'aparemment', 'apparement'], answer: 1, explanation: '« Apparemment » prend deux m.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['malgrès', 'malgré', 'malgrer', 'maugré'], answer: 1, explanation: 'On écrit « malgré », sans s.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['aujourdhui', "aujourd'hui", "aujourd'huit", 'aujourdui'], answer: 1, explanation: '« Aujourd’hui » prend une apostrophe et ne prend pas de t final.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['bien sur', 'bien sûr', 'biensûr', 'bien-sûr'], answer: 1, explanation: 'L’adverbe « bien sûr » prend un accent circonflexe sur le u.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['peut être', 'peut-être', 'peutètre', 'peut-etre'], answer: 1, explanation: 'L’adverbe « peut-être » prend un trait d’union et un accent circonflexe.' },
  { q: 'Quelle est la bonne orthographe ?', options: ["c'est à dire", "c'est-à-dire", "cest-à-dire", "c'est-à dire"], answer: 1, explanation: 'La locution s’écrit avec deux traits d’union et un à accentué.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['par ce que', 'parce que', 'parce-que', 'parceque'], answer: 1, explanation: '« Parce que » s’écrit en deux mots, sans trait d’union.' },
  { q: 'Complétez : « Il est gentil, ___ un peu timide. »', options: ['quoi que', 'quoique', 'quoisque', 'quoi-que'], answer: 1, explanation: '« Quoique » signifie « bien que » et s’écrit en un mot.' },
  { q: 'Complétez : « Ils ont rangé ___ affaires. »', options: ['leur', 'leurs', "leur's", 'leures'], answer: 1, explanation: '« Leurs » s’accorde avec « affaires », au pluriel.' },
  { q: 'Complétez : « ___ soit le temps, nous sortirons. »', options: ['Quelque', 'Quel que', 'Quelques', 'Quelque soit'], answer: 1, explanation: 'On écrit « quel que » en deux mots dans cette expression.' },
  { q: 'Quelle est la bonne orthographe ?', options: ["d'avantage", 'davantage', 'davantages', 'davantâge'], answer: 1, explanation: '« Davantage » signifie « plus » et s’écrit en un mot.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['éthymologie', 'étymologie', 'etimologie', 'étymologe'], answer: 1, explanation: 'On écrit « étymologie », avec y et un seul l.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['concurence', 'concurrence', 'concurrance', 'concurrense'], answer: 1, explanation: '« Concurrence » prend deux c et deux r.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['dévelopement', 'développement', 'dévellopement', 'déveleppement'], answer: 1, explanation: '« Développement » prend deux p et deux m.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['language', 'langage', 'langaje', 'langeage'], answer: 1, explanation: 'En français, on écrit « langage » pour la faculté ou un usage de la langue.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['addresse', 'adresse', 'adrèsse', 'adress'], answer: 1, explanation: '« Adresse » prend un seul d.' },
  { q: 'Quelle est la bonne orthographe ?', options: ['occurence', 'occurrence', 'ocurrence', 'occurrance'], answer: 1, explanation: '« Occurrence » prend deux c et deux r.' },
];

const quizOrthographe = createQuizTool({
  id: 'entrainement-orthographe',
  title: 'Entraînement d’orthographe',
  category: 'Études & apprentissage',
  icon: 'SpellCheck',
  accent: 'yellow',
  description: 'Vingt-deux mots pièges et accords courants pour aiguiser votre orthographe.',
  keywords: ['orthographe', 'entraînement', 'quiz', 'mots', 'pièges', 'accords', 'français'],
  intro: 'Choisissez la bonne orthographe. Une correction s’affiche après chaque réponse.',
  questions: ORTHO_QUESTIONS,
});

/* ------------------------------ Banque conjugaison ----------------------- */

const CONJ_QUESTIONS = [
  { q: 'Je ___ français. (parler, présent)', options: ['parle', 'parles', 'parlons', 'parlent'], answer: 0, explanation: 'À la première personne du singulier, « parler » donne « je parle ».' },
  { q: 'Nous ___ à Paris. (aller, présent)', options: ['allons', 'allez', 'vont', 'va'], answer: 0, explanation: '« Nous allons » est la forme correcte au présent.' },
  { q: 'Ils ___ leurs devoirs. (faire, présent)', options: ['font', 'fais', 'fait', 'faisons'], answer: 0, explanation: '« Faire » donne « ils font » au présent.' },
  { q: 'Elle ___ à l’école. (aller, présent)', options: ['va', 'vas', 'vont', 'allons'], answer: 0, explanation: '« Aller » donne « elle va » au présent.' },
  { q: 'Hier, j’___ mangé. (avoir, passé composé)', options: ['ai', 'as', 'a', 'avons'], answer: 0, explanation: 'Le passé composé de « manger » avec avoir : j’ai mangé.' },
  { q: 'Demain, nous ___. (partir, futur simple)', options: ['partirons', 'partons', 'partiront', 'partirai'], answer: 0, explanation: 'Le futur de « partir » à la première personne du pluriel est « nous partirons ».' },
  { q: 'Quand j’étais petit, je ___ souvent. (jouer, imparfait)', options: ['jouais', 'jouait', 'jouions', 'jouerai'], answer: 0, explanation: 'L’imparfait de « jouer » à la première personne est « je jouais ».' },
  { q: 'Vous ___ la réponse. (savoir, présent)', options: ['savez', 'savons', 'savent', 'savais'], answer: 0, explanation: '« Savoir » donne « vous savez » au présent.' },
  { q: 'Il ___ que tu viendras. (croire, présent)', options: ['croit', 'crois', 'croyons', 'croient'], answer: 0, explanation: '« Croire » donne « il croit » au présent.' },
  { q: 'Nous ___ le film hier. (voir, passé composé)', options: ['avons vu', 'avons voir', 'avons voyé', 'avons vus'], answer: 0, explanation: 'Le participe passé de « voir » est « vu » : nous avons vu.' },
  { q: 'Elles ___ à la fête. (venir, passé composé)', options: ['sont venues', 'ont venues', 'sont venu', 'sont venus'], answer: 0, explanation: '« Venir » se conjugue avec être ; le participe s’accorde au féminin pluriel : elles sont venues.' },
  { q: 'Je ___ mes clés. (perdre, présent)', options: ['perds', 'perd', 'perdent', 'perdons'], answer: 0, explanation: '« Perdre » donne « je perds » au présent.' },
  { q: 'Tu ___ trop vite. (conduire, présent)', options: ['conduis', 'conduit', 'conduisons', 'conduisent'], answer: 0, explanation: '« Conduire » donne « tu conduis » au présent.' },
  { q: 'Ils ___ la vérité. (dire, futur simple)', options: ['diront', 'disent', 'dirons', 'dirai'], answer: 0, explanation: 'Le futur de « dire » à la troisième personne du pluriel est « ils diront ».' },
  { q: 'Nous ___ contents. (être, imparfait)', options: ['étions', 'sommes', 'serons', 'étiez'], answer: 0, explanation: 'L’imparfait de « être » donne « nous étions ».' },
  { q: 'Elle ___ avant midi. (arriver, futur simple)', options: ['arrivera', 'arrive', 'arrivait', 'arriveront'], answer: 0, explanation: 'Le futur de « arriver » à la troisième personne du singulier est « elle arrivera ».' },
  { q: 'Vous ___ ce livre. (lire, présent)', options: ['lisez', 'lisons', 'lisent', 'lis'], answer: 0, explanation: '« Lire » donne « vous lisez » au présent.' },
  { q: 'Je ___ la porte. (ouvrir, passé composé)', options: ['ai ouvert', 'ai ouvri', 'suis ouvert', 'ai ouverte'], answer: 0, explanation: 'Le participe passé d’« ouvrir » est « ouvert » : j’ai ouvert.' },
  { q: 'Ils ___ leurs affaires. (prendre, présent)', options: ['prennent', 'prend', 'prenons', 'prends'], answer: 0, explanation: '« Prendre » donne « ils prennent » au présent.' },
  { q: 'Nous ___ demain. (devoir, futur simple)', options: ['devrons', 'devons', 'doivent', 'devrai'], answer: 0, explanation: 'Le futur de « devoir » à la première personne du pluriel est « nous devrons ».' },
];

const quizConjugaison = createQuizTool({
  id: 'entrainement-conjugaison',
  title: 'Entraînement de conjugaison',
  category: 'Études & apprentissage',
  icon: 'BookOpenCheck',
  accent: 'red',
  description: 'Présent, imparfait, futur et passé composé : vingt phrases à compléter.',
  keywords: ['conjugaison', 'verbes', 'présent', 'imparfait', 'futur', 'passé composé', 'quiz', 'français'],
  intro: 'Complétez chaque phrase avec la forme correcte du verbe.',
  questions: CONJ_QUESTIONS,
});

/* ------------------------------ Banque vocabulaire ----------------------- */

const VOCAB_QUESTIONS = [
  ['bonjour', 'hello'], ['merci', 'thank you'], ['maison', 'house'], ['chien', 'dog'], ['chat', 'cat'],
  ['livre', 'book'], ['eau', 'water'], ['pain', 'bread'], ['ami', 'friend'], ['école', 'school'],
  ['travail', 'work'], ['voiture', 'car'], ['ville', 'city'], ['pays', 'country'], ['famille', 'family'],
  ['temps', 'time'], ['argent', 'money'], ['manger', 'to eat'], ['boire', 'to drink'], ['dormir', 'to sleep'],
  ['courir', 'to run'], ['acheter', 'to buy'], ['vendre', 'to sell'], ['apprendre', 'to learn'], ['comprendre', 'to understand'],
].map(([fr, en]) => ({
  q: `Comment dit-on « ${fr} » en anglais ?`,
  options: [en, `${en}ly`, `un${en}`, `${en}ing`],
  answer: 0,
  explanation: `« ${fr} » se traduit par « ${en} ».`,
}));

const quizVocabulaire = createQuizTool({
  id: 'entrainement-vocabulaire',
  title: 'Entraînement de vocabulaire',
  category: 'Études & apprentissage',
  icon: 'Languages',
  accent: 'blue',
  description: 'Vingt-cinq mots français à retrouver en anglais, avec correction.',
  keywords: ['vocabulaire', 'anglais', 'mots', 'traduction', 'quiz', 'langue', 'apprendre'],
  intro: 'Choisissez la bonne traduction anglaise.',
  questions: VOCAB_QUESTIONS,
});

/* ------------------------------ Tables & mental -------------------------- */

const tables = {
  id: 'entrainement-tables',
  title: 'Entraînement aux tables',
  category: 'Études & apprentissage',
  icon: 'Grid3x3',
  accent: 'yellow',
  description: 'Révisez une table de multiplication avec des questions aléatoires et un score.',
  keywords: ['tables', 'multiplication', 'calcul', 'entraînement', 'école', 'primaire', 'réviser'],
  render() {
    return `
      <div class="tool-form">
        <div class="field"><label for="tables-choice">Table à réviser</label><div class="select-wrap"><select class="select" id="tables-choice">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === 7 ? ' selected' : ''}>Table de ${i + 1}</option>`).join('')}</select>${icon('ChevronDown')}</div></div>
        <div class="tables-game" data-tables-game>
          <p class="tables-game__score"><span>Score : <strong data-tables-score>0</strong></span><span>Série : <strong data-tables-streak>0</strong></span></p>
          <p class="tables-game__question" data-tables-question>7 × 3 = ?</p>
          <form class="tables-game__form" data-tables-form>
            <label class="sr-only" for="tables-answer">Votre réponse</label>
            <input class="input" id="tables-answer" data-tables-answer type="number" inputmode="numeric" step="1" />
            <button type="submit" class="btn btn--ink">${icon('Check')}<span>Vérifier</span></button>
          </form>
          <p class="tables-game__feedback" data-tables-feedback aria-live="polite"></p>
          <button type="button" class="btn btn--ghost btn--sm" data-tables-next hidden>Question suivante ${icon('ArrowRight')}</button>
        </div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const choice = $('tables-choice');
    const questionEl = root.querySelector('[data-tables-question]');
    const answerInput = root.querySelector('[data-tables-answer]');
    const feedback = root.querySelector('[data-tables-feedback]');
    const nextButton = root.querySelector('[data-tables-next]');
    const form = root.querySelector('[data-tables-form]');
    let score = 0;
    let streak = 0;
    let a = 7;
    let b = 3;
    let answered = false;

    function newQuestion() {
      a = Number(choice.value);
      b = secureRandomInt(12) + 1;
      answered = false;
      questionEl.textContent = `${a} × ${b} = ?`;
      answerInput.value = '';
      answerInput.disabled = false;
      feedback.textContent = '';
      feedback.className = 'tables-game__feedback';
      nextButton.hidden = true;
      answerInput.focus();
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (answered) return;
      const answer = num(answerInput.value);
      if (!Number.isFinite(answer)) {
        feedback.textContent = 'Entrez un nombre.';
        return;
      }
      answered = true;
      if (answer === a * b) {
        score += 1;
        streak += 1;
        feedback.textContent = 'Bonne réponse !';
        feedback.className = 'tables-game__feedback is-correct';
      } else {
        streak = 0;
        feedback.textContent = `La bonne réponse était ${a * b}.`;
        feedback.className = 'tables-game__feedback is-wrong';
      }
      root.querySelector('[data-tables-score]').textContent = String(score);
      root.querySelector('[data-tables-streak]').textContent = String(streak);
      answerInput.disabled = true;
      nextButton.hidden = false;
      nextButton.focus();
    });
    nextButton.addEventListener('click', newQuestion);
    choice.addEventListener('change', () => { score = 0; streak = 0; root.querySelector('[data-tables-score]').textContent = '0'; root.querySelector('[data-tables-streak]').textContent = '0'; newQuestion(); });
    newQuestion();
  },
};

const calculMental = {
  id: 'calcul-mental',
  title: 'Calcul mental chronométré',
  category: 'Études & apprentissage',
  icon: 'Brain',
  accent: 'red',
  description: 'Soixante secondes pour résoudre un maximum de calculs, avec score et record local.',
  keywords: ['calcul mental', 'chronomètre', 'entraînement', 'maths', 'score', 'record', 'rapidité'],
  render() {
    return `
      <div class="tool-form">
        <div class="field"><label for="mental-level">Niveau</label><div class="select-wrap"><select class="select" id="mental-level"><option value="facile">Facile · additions et soustractions</option><option value="moyen" selected>Moyen · tables et calculs simples</option><option value="difficile">Difficile · tout mélangé</option></select>${icon('ChevronDown')}</div></div>
        <div class="mental-game" data-mental-game>
          <div class="mental-game__top"><span>Temps : <strong data-mental-time>60 s</strong></span><span>Score : <strong data-mental-score>0</strong></span><span>Record : <strong data-mental-best>0</strong></span></div>
          <p class="mental-game__question" data-mental-question>Prêt ?</p>
          <form class="mental-game__form" data-mental-form>
            <label class="sr-only" for="mental-answer">Votre réponse</label>
            <input class="input" id="mental-answer" data-mental-answer type="number" inputmode="numeric" step="1" disabled />
            <button type="submit" class="btn btn--ink" data-mental-submit disabled>${icon('Check')}<span>Valider</span></button>
          </form>
          <p class="mental-game__feedback" data-mental-feedback aria-live="polite"></p>
          <button type="button" class="btn btn--yellow" data-mental-start>${icon('Play')}<span>Commencer</span></button>
        </div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const level = $('mental-level');
    const timeEl = root.querySelector('[data-mental-time]');
    const scoreEl = root.querySelector('[data-mental-score]');
    const bestEl = root.querySelector('[data-mental-best]');
    const questionEl = root.querySelector('[data-mental-question]');
    const answerInput = root.querySelector('[data-mental-answer]');
    const submit = root.querySelector('[data-mental-submit]');
    const feedback = root.querySelector('[data-mental-feedback]');
    const startButton = root.querySelector('[data-mental-start]');
    const form = root.querySelector('[data-mental-form]');
    let timer = null;
    let remaining = 60;
    let score = 0;
    let current = null;
    let playing = false;
    let best = Number(readStore(STORAGE.mentalBest, 0)) || 0;
    bestEl.textContent = String(best);

    function makeQuestion() {
      const mode = level.value;
      let a;
      let b;
      let op;
      if (mode === 'facile') {
        a = secureRandomInt(20) + 1;
        b = secureRandomInt(20) + 1;
        op = secureRandomInt(2) === 0 ? '+' : '−';
        if (op === '−' && b > a) [a, b] = [b, a];
      } else if (mode === 'moyen') {
        a = secureRandomInt(10) + 2;
        b = secureRandomInt(10) + 2;
        op = secureRandomInt(3) === 0 ? '+' : '×';
      } else {
        a = secureRandomInt(15) + 2;
        b = secureRandomInt(12) + 2;
        op = ['+', '−', '×'][secureRandomInt(3)];
        if (op === '−' && b > a) [a, b] = [b, a];
      }
      const answer = op === '+' ? a + b : op === '−' ? a - b : a * b;
      current = { text: `${a} ${op} ${b}`, answer };
      questionEl.textContent = `${current.text} = ?`;
      answerInput.value = '';
      feedback.textContent = '';
      feedback.className = 'mental-game__feedback';
      answerInput.focus();
    }

    function endGame() {
      playing = false;
      clearInterval(timer);
      timer = null;
      answerInput.disabled = true;
      submit.disabled = true;
      startButton.disabled = false;
      startButton.innerHTML = `${icon('RefreshCw')}<span>Rejouer</span>`;
      questionEl.textContent = 'Temps écoulé !';
      feedback.textContent = `Score final : ${score}. ${score > best ? 'Nouveau record !' : 'Continuez pour battre votre record.'}`;
      if (score > best) {
        best = score;
        writeStore(STORAGE.mentalBest, best);
        bestEl.textContent = String(best);
      }
    }

    function startGame() {
      clearInterval(timer);
      playing = true;
      remaining = 60;
      score = 0;
      timeEl.textContent = '60 s';
      scoreEl.textContent = '0';
      feedback.textContent = '';
      startButton.disabled = true;
      answerInput.disabled = false;
      submit.disabled = false;
      makeQuestion();
      timer = setInterval(() => {
        remaining -= 1;
        timeEl.textContent = `${remaining} s`;
        if (remaining <= 0) endGame();
      }, 1000);
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!playing || !current) return;
      const answer = num(answerInput.value);
      if (!Number.isFinite(answer)) return;
      if (answer === current.answer) {
        score += 1;
        scoreEl.textContent = String(score);
        feedback.textContent = 'Bien joué !';
        feedback.className = 'mental-game__feedback is-correct';
      } else {
        feedback.textContent = `Raté, c’était ${current.answer}.`;
        feedback.className = 'mental-game__feedback is-wrong';
      }
      makeQuestion();
    });
    startButton.addEventListener('click', startGame);
    level.addEventListener('change', () => {
      if (!playing) questionEl.textContent = 'Prêt ?';
    });
    return () => clearInterval(timer);
  },
};

/* ------------------------------- Dictionnaire ---------------------------- */

const dictionnaire = {
  id: 'dictionnaire',
  title: 'Dictionnaire de poche',
  category: 'Études & apprentissage',
  icon: 'BookOpen',
  accent: 'blue',
  description: 'Cherchez la définition d’un mot français dans le Wiktionnaire.',
  keywords: ['dictionnaire', 'définition', 'definition', 'mot', 'vocabulaire', 'français', 'wiktionnaire'],
  render() {
    return `
      <div class="tool-form">
        <div class="weather-search">
          <div class="field"><label for="dict-word">Mot à chercher</label><input class="input" id="dict-word" type="text" value="bonjour" placeholder="Ex. : chaleur, abracadabrant…" /></div>
          <button type="button" class="btn btn--ink" id="dict-go">${icon('Search')}<span>Chercher</span></button>
        </div>
        <p class="hint">La recherche est envoyée au Wiktionnaire francophone (Wikimedia).</p>
        <div class="dictionary-result" id="dict-result" aria-live="polite"><p class="tracker-empty">Entrez un mot puis lancez la recherche.</p></div>
        <div class="note">${icon('Info')}<p>Extrait de l’article Wiktionnaire, tronqué si nécessaire. Les définitions peuvent contenir plusieurs sens selon le contexte.</p></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('dict-word');
    const button = $('dict-go');
    const result = $('dict-result');

    async function search() {
      const word = input.value.trim();
      if (!word) {
        result.innerHTML = '<p class="tracker-empty">Écrivez un mot à rechercher.</p>';
        return;
      }
      button.disabled = true;
      result.innerHTML = '<p class="tracker-empty">Recherche dans le Wiktionnaire…</p>';
      try {
        const url = `https://fr.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&origin=*&redirects=1&titles=${encodeURIComponent(word)}`;
        const response = await fetch(url);
        if (!response.ok) throw new Error('Le dictionnaire est momentanément indisponible.');
        const data = await response.json();
        const page = Object.values(data?.query?.pages || {})[0];
        if (!page || page.missing !== undefined || !page.extract) {
          throw new Error(`Aucune définition trouvée pour « ${word} ». Vérifiez l’orthographe.`);
        }
        let extract = page.extract.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        if (extract.length > 6000) extract = `${extract.slice(0, 6000)}…`;
        result.innerHTML = `<p class="dictionary-result__word">${escapeHtml(page.title || word)}</p><pre class="dictionary-text">${escapeHtml(extract)}</pre>`;
      } catch (error) {
        result.innerHTML = `<p class="tracker-empty">${escapeHtml(error?.message || 'Recherche impossible. Vérifiez votre connexion.')}</p>`;
      } finally {
        button.disabled = false;
      }
    }

    button.addEventListener('click', search);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        search();
      }
    });
  },
};

/* -------------------------------- Conjugueur ----------------------------- */

const PRONOUNS = ['je', 'tu', 'il / elle / on', 'nous', 'vous', 'ils / elles'];
const AUX_PRESENT = {
  avoir: ['ai', 'as', 'a', 'avons', 'avez', 'ont'],
  être: ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'],
};

const IRREGULARS = {
  'être': {
    present: ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'],
    imparfait: ['étais', 'étais', 'était', 'étions', 'étiez', 'étaient'],
    futur: ['serai', 'seras', 'sera', 'serons', 'serez', 'seront'],
    participle: 'été', aux: 'avoir',
  },
  'avoir': {
    present: ['ai', 'as', 'a', 'avons', 'avez', 'ont'],
    imparfait: ['avais', 'avais', 'avait', 'avions', 'aviez', 'avaient'],
    futur: ['aurai', 'auras', 'aura', 'aurons', 'aurez', 'auront'],
    participle: 'eu', aux: 'avoir',
  },
  'aller': {
    present: ['vais', 'vas', 'va', 'allons', 'allez', 'vont'],
    imparfait: ['allais', 'allais', 'allait', 'allions', 'alliez', 'allaient'],
    futur: ['irai', 'iras', 'ira', 'irons', 'irez', 'iront'],
    participle: 'allé', aux: 'être',
  },
  'faire': {
    present: ['fais', 'fais', 'fait', 'faisons', 'faites', 'font'],
    imparfait: ['faisais', 'faisais', 'faisait', 'faisions', 'faisiez', 'faisaient'],
    futur: ['ferai', 'feras', 'fera', 'ferons', 'ferez', 'feront'],
    participle: 'fait', aux: 'avoir',
  },
  'venir': {
    present: ['viens', 'viens', 'vient', 'venons', 'venez', 'viennent'],
    imparfait: ['venais', 'venais', 'venait', 'venions', 'veniez', 'venaient'],
    futur: ['viendrai', 'viendras', 'viendra', 'viendrons', 'viendrez', 'viendront'],
    participle: 'venu', aux: 'être',
  },
  'prendre': {
    present: ['prends', 'prends', 'prend', 'prenons', 'prenez', 'prennent'],
    imparfait: ['prenais', 'prenais', 'prenait', 'prenions', 'preniez', 'prenaient'],
    futur: ['prendrai', 'prendras', 'prendra', 'prendrons', 'prendrez', 'prendront'],
    participle: 'pris', aux: 'avoir',
  },
};

function regularConjugation(infinitive) {
  if (infinitive.endsWith('er')) {
    const stem = infinitive.slice(0, -2);
    const nous = stem.endsWith('g') ? `${stem}eons` : stem.endsWith('c') ? `${stem.slice(0, -1)}çons` : `${stem}ons`;
    const ils = stem.endsWith('c') ? `${stem.slice(0, -1)}cent` : `${stem}ent`;
    const impStem = nous.slice(0, -3);
    const softStem = impStem.endsWith('ç') ? impStem.replace(/ç$/, 'c') : impStem;
    return {
      present: [`${stem}e`, `${stem}es`, `${stem}e`, nous, `${stem}ez`, ils],
      imparfait: [`${impStem}ais`, `${impStem}ais`, `${impStem}ait`, `${softStem}ions`, `${softStem}iez`, `${impStem}aient`],
      futurStem: infinitive,
      participle: `${stem}é`,
      aux: 'avoir',
    };
  }
  if (infinitive.endsWith('ir')) {
    const stem = infinitive.slice(0, -2);
    const impStem = `${stem}iss`;
    return {
      present: [`${stem}is`, `${stem}is`, `${stem}it`, `${impStem}ons`, `${impStem}ez`, `${impStem}ent`],
      imparfait: [`${impStem}ais`, `${impStem}ais`, `${impStem}ait`, `${impStem}ions`, `${impStem}iez`, `${impStem}aient`],
      futurStem: infinitive,
      participle: `${stem}i`,
      aux: 'avoir',
    };
  }
  if (infinitive.endsWith('re')) {
    const stem = infinitive.slice(0, -2);
    return {
      present: [`${stem}s`, `${stem}s`, stem, `${stem}ons`, `${stem}ez`, `${stem}ent`],
      imparfait: [`${stem}ais`, `${stem}ais`, `${stem}ait`, `${stem}ions`, `${stem}iez`, `${stem}aient`],
      futurStem: infinitive.slice(0, -1),
      participle: `${stem}u`,
      aux: 'avoir',
    };
  }
  return null;
}

function conjugateFrench(rawVerb) {
  const verb = String(rawVerb || '').trim().toLowerCase();
  if (!verb) return null;
  const irregular = IRREGULARS[verb];
  let data;
  if (irregular) {
    data = irregular;
  } else {
    data = regularConjugation(verb);
    if (!data) return { error: 'Seuls les verbes en -er, -ir, -re et quelques irréguliers courants sont pris en charge.' };
  }
  const futurEndings = ['ai', 'as', 'a', 'ons', 'ez', 'ont'];
  const condEndings = ['ais', 'ais', 'ait', 'ions', 'iez', 'aient'];
  const futurStem = data.futurStem || (data.futur ? data.futur[0].slice(0, -2) : verb);
  const futur = data.futur || futurEndings.map((ending) => `${futurStem}${ending}`);
  const conditionnel = condEndings.map((ending) => `${futurStem}${ending}`);
  const aux = data.aux || 'avoir';
  const auxForms = AUX_PRESENT[aux];
  const agreement = aux === 'être' ? ['(e)', '(e)', '(e)', '(e)s', '(e)(s)', '(e)s'] : ['', '', '', '', '', ''];
  const passe = auxForms.map((form, index) => `${form} ${data.participle}${agreement[index]}`);
  return { verb, present: data.present, imparfait: data.imparfait, futur, conditionnel, passe, aux };
}

const conjugueur = {
  id: 'conjugueur',
  title: 'Conjugueur de verbes',
  category: 'Études & apprentissage',
  icon: 'BookA',
  accent: 'red',
  description: 'Conjuguez un verbe français au présent, à l’imparfait, au futur, au passé composé et au conditionnel.',
  keywords: ['conjugueur', 'conjugaison', 'verbe', 'présent', 'imparfait', 'futur', 'passé composé', 'conditionnel', 'français'],
  render() {
    return `
      <div class="tool-form">
        <div class="weather-search">
          <div class="field"><label for="conj-verb">Verbe à l’infinitif</label><input class="input" id="conj-verb" type="text" value="parler" placeholder="Ex. : finir, vendre, aller…" /></div>
          <button type="button" class="btn btn--ink" id="conj-go">${icon('BookA')}<span>Conjuguer</span></button>
        </div>
        <div class="conj-result" id="conj-result" aria-live="polite"></div>
        <div class="note">${icon('Info')}<p>Verbes réguliers en -er, -ir et -re, ainsi que être, avoir, aller, faire, venir et prendre. Les verbes pronominaux et irréguliers plus rares ne sont pas couverts.</p></div>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#conj-verb');
    const button = root.querySelector('#conj-go');
    const result = root.querySelector('#conj-result');

    function paint() {
      const data = conjugateFrench(input.value);
      if (!data) {
        result.innerHTML = '<p class="tracker-empty">Écrivez un verbe à l’infinitif.</p>';
        return;
      }
      if (data.error) {
        result.innerHTML = `<p class="tracker-empty">${escapeHtml(data.error)}</p>`;
        return;
      }
      const cell = (value) => `<td>${escapeHtml(value)}</td>`;
      result.innerHTML = `
        <div class="table-wrap"><table class="data-table conj-table">
          <caption class="sr-only">Conjugaison de ${escapeHtml(data.verb)}</caption>
          <thead><tr><th scope="col">Pronom</th><th scope="col">Présent</th><th scope="col">Imparfait</th><th scope="col">Futur simple</th><th scope="col">Passé composé</th><th scope="col">Conditionnel</th></tr></thead>
          <tbody>
            ${PRONOUNS.map((pronoun, index) => `<tr><th scope="row">${escapeHtml(pronoun)}</th>${cell(data.present[index])}${cell(data.imparfait[index])}${cell(data.futur[index])}${cell(data.passe[index])}${cell(data.conditionnel[index])}</tr>`).join('')}
          </tbody>
        </table></div>
        <p class="hint">Auxiliaire au passé composé : ${data.aux === 'être' ? 'être (accord indiqué entre parenthèses)' : 'avoir'}.</p>`;
    }

    button.addEventListener('click', paint);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        paint();
      }
    });
    paint();
  },
};

/* ------------------------------ Planning révision ------------------------ */

const planningRevision = textTool({
  id: 'planning-revision',
  title: 'Planning de révision',
  category: 'Études & apprentissage',
  icon: 'CalendarClock',
  accent: 'yellow',
  description: 'Générez un planning de révision jour par jour selon vos matières et votre temps disponible.',
  keywords: ['planning', 'révision', 'revision', 'examen', 'contrôle', 'organiser', 'matières', 'emploi du temps'],
  input: false,
  controls: [
    { id: 'subjects', label: 'Matières et priorité (ex. « Maths : 3 »)', type: 'textarea', default: 'Maths : 3\nFrançais : 2\nHistoire : 1', rows: 4, wide: true, hint: 'Une matière par ligne. Le nombre indique l’importance relative (1 à 5).' },
    { id: 'start', label: 'Début des révisions', type: 'date', default: todayISO() },
    { id: 'exam', label: 'Date de l’examen', type: 'date', default: addDateDuration(todayISO(), 14, 'days') },
    { id: 'hours', label: 'Heures disponibles par jour', type: 'number', default: 2, min: 0.5, max: 12, step: 0.5, unit: 'h/j' },
  ],
  actionLabel: 'Générer le planning',
  live: false,
  outputLabel: 'Votre planning de révision',
  downloadExt: '.txt',
  downloadName: 'planning-revision',
  run(_input, values) {
    const lines = String(values.subjects || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return 'Ajoutez au moins une matière.';
    const subjects = lines.map((line, index) => {
      const match = line.match(/^(.*?)[\s:=\-–]+(\d+(?:[.,]\d+)?)\s*$/);
      const label = match ? match[1].trim() : line;
      const priority = match ? Number(match[2].replace(',', '.')) : 1;
      return { label: label || `Matière ${index + 1}`, priority: Math.min(10, Math.max(1, Math.round(Number.isFinite(priority) ? priority : 1))) };
    });
    const days = daysBetween(values.start, values.exam);
    if (days === null || days <= 0) return 'La date de l’examen doit être postérieure à la date de début.';
    const hours = Number(values.hours);
    if (!Number.isFinite(hours) || hours <= 0) return 'Indiquez un nombre d’heures positif.';
    const slotsPerDay = Math.max(1, Math.round(hours * 2));
    const cycle = [];
    for (const subject of subjects) for (let i = 0; i < subject.priority; i += 1) cycle.push(subject.label);
    const linesOut = [
      `Planning de révision du ${formatFrenchDate(values.start)} au ${formatFrenchDate(addDateDuration(values.exam, -1, 'days'))}`,
      `Examen : ${formatFrenchDate(values.exam, { weekday: true })} · ${days} jour${days > 1 ? 's' : ''} de révision · ${fmtFlex(hours, 2)} h par jour`,
      '',
    ];
    for (let day = 0; day < days; day += 1) {
      const iso = addDateDuration(values.start, day, 'days');
      const counts = new Map();
      for (let slot = 0; slot < slotsPerDay; slot += 1) {
        const label = cycle[(day * slotsPerDay + slot) % cycle.length];
        counts.set(label, (counts.get(label) || 0) + 30);
      }
      const parts = [...counts.entries()].map(([label, minutes]) => {
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        return `${label} ${h ? `${h} h` : ''}${h && m ? ' ' : ''}${m ? `${m} min` : ''}`.trim();
      });
      linesOut.push(`Jour ${day + 1} — ${formatFrenchDate(iso, { weekday: true, long: false })} : ${parts.join(' · ')}`);
    }
    linesOut.push('', `Total : ${fmtFlex(days * hours, 1)} heures de révision. Gardez des pauses et adaptez le rythme à votre concentration.`);
    return linesOut.join('\n');
  },
  note: 'Le planning répartit les créneaux selon la priorité de chaque matière. Il reste indicatif : ajustez-le selon vos besoins.',
});

/* ------------------------------ Minuteur révision ------------------------ */

const minuteurRevision = {
  id: 'minuteur-revision',
  title: 'Minuteur de révision',
  category: 'Études & apprentissage',
  icon: 'TimerReset',
  accent: 'blue',
  description: 'Travaillez par sessions de 25 ou 50 minutes, avec des pauses pour garder le cap.',
  keywords: ['minuteur', 'révision', 'revision', 'pomodoro', 'concentration', 'session', 'pause', 'study'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="rev-timer-preset">Rythme</label>
            <div class="select-wrap"><select class="select" id="rev-timer-preset"><option value="25-5">25 min de travail · 5 min de pause</option><option value="50-10">50 min de travail · 10 min de pause</option></select>${icon('ChevronDown')}</div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" id="rev-timer-toggle">${icon('Play')}<span>Démarrer</span></button>
            <button type="button" class="btn btn--ghost" id="rev-timer-reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <label class="check"><input type="checkbox" id="rev-timer-sound" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Jouer un signal sonore à la fin d’une phase</span></label>
          <p class="hint">Le minuteur fonctionne tant que la fenêtre de l’outil reste ouverte.</p>
        </div>
        <aside class="result-card rev-timer" aria-live="polite">
          <span class="status-pill status-pill--yellow" id="rev-timer-phase">Travail</span>
          <div class="result-value rev-timer__time" id="rev-timer-time">25:00</div>
          <p class="result-sub" id="rev-timer-sub">Session 1 · prêt à démarrer</p>
          <div class="tracker-progress"><span id="rev-timer-bar" style="width:0%"></span></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const preset = $('rev-timer-preset');
    const toggle = $('rev-timer-toggle');
    const reset = $('rev-timer-reset');
    const phaseEl = $('rev-timer-phase');
    const timeEl = $('rev-timer-time');
    const subEl = $('rev-timer-sub');
    const bar = $('rev-timer-bar');
    const sound = $('rev-timer-sound');
    let work = 25;
    let rest = 5;
    let phase = 'work';
    let remaining = 25 * 60;
    let total = 25 * 60;
    let running = false;
    let timer = null;
    let session = 1;
    let audioContext = null;

    const format = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

    function beep() {
      if (!sound.checked) return;
      try {
        audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = 660;
        gain.gain.setValueAtTime(0.08, audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.7);
        oscillator.connect(gain).connect(audioContext.destination);
        oscillator.start();
        oscillator.stop(audioContext.currentTime + 0.7);
      } catch {
        /* Audio indisponible : le minuteur continue sans son. */
      }
    }

    function paint() {
      phaseEl.textContent = phase === 'work' ? 'Travail' : 'Pause';
      phaseEl.className = `status-pill status-pill--${phase === 'work' ? 'yellow' : 'blue'}`;
      timeEl.textContent = format(remaining);
      subEl.textContent = `Session ${session} · ${running ? (phase === 'work' ? 'concentration' : 'pause bien méritée') : 'en pause'}`;
      bar.style.width = `${total ? ((total - remaining) / total) * 100 : 0}%`;
      toggle.innerHTML = `${icon(running ? 'Pause' : 'Play')}<span>${running ? 'Pause' : remaining < total ? 'Reprendre' : 'Démarrer'}</span>`;
      toggle.disabled = false;
    }

    function switchPhase() {
      beep();
      if (phase === 'work') {
        phase = 'rest';
        remaining = rest * 60;
        total = remaining;
      } else {
        phase = 'work';
        session += 1;
        remaining = work * 60;
        total = remaining;
      }
    }

    function tick() {
      remaining -= 1;
      if (remaining <= 0) switchPhase();
      paint();
    }

    toggle.addEventListener('click', () => {
      if (running) {
        running = false;
        clearInterval(timer);
        timer = null;
        paint();
        return;
      }
      running = true;
      timer = setInterval(tick, 1000);
      paint();
    });

    function resetTimer() {
      running = false;
      clearInterval(timer);
      timer = null;
      phase = 'work';
      session = 1;
      remaining = work * 60;
      total = remaining;
      paint();
    }

    reset.addEventListener('click', resetTimer);
    preset.addEventListener('change', () => {
      const [workMinutes, restMinutes] = preset.value.split('-').map(Number);
      work = workMinutes;
      rest = restMinutes;
      resetTimer();
    });
    paint();
    return () => clearInterval(timer);
  },
};

const objectifsScolaires = trackerTool({
  id: 'objectifs-scolaires',
  title: 'Objectifs scolaires',
  category: 'Études & apprentissage',
  icon: 'Target',
  accent: 'blue',
  description: 'Suivez vos objectifs d’apprentissage avec une barre de progression.',
  keywords: ['objectifs', 'scolaires', 'progression', 'école', 'études', 'révision', 'suivi'],
  mode: 'progress',
  unit: '%',
  startTarget: 100,
  step: 5,
  inputLabel: 'Nouvel objectif scolaire',
  placeholder: 'Ex. : réviser le chapitre 4',
  currentLabel: 'Progression actuelle',
  targetLabel: 'Objectif',
});

export const etudesTools = [
  moyenne, moyenneCoef, simulateur, mention, fiches, flashcards, createurQuiz, quizCulture,
  generateurQcm, quizOrthographe, quizConjugaison, quizVocabulaire, tables, calculMental,
  dictionnaire, conjugueur, planningRevision, minuteurRevision, objectifsScolaires,
];
