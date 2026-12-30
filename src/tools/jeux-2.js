import { secureRandomInt, secureShuffle, clamp } from '../lib/calc.js';
import {
  icon, num, fmtFlex, escapeHtml, showToast, copyText, optionsHTML,
} from '../lib/ui.js';
import { generatorTool, textTool, uid } from '../lib/toolkit.js';
import './jeux.css';
import { pick, readJSON, writeJSON, beep, MORPION_LINES } from './jeux.js';

const morpion = {
  id: 'morpion',
  title: 'Morpion',
  category: 'Jeux & divertissement',
  icon: 'Grid3x3',
  accent: 'yellow',
  description: 'Alignez trois symboles contre un ami ou contre l’ordinateur.',
  keywords: ['morpion', 'tic tac toe', 'grille', 'x', 'o', 'jeu', 'stratégie', 'ordinateur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="morpion-mode">Adversaire</label>
            <div class="select-wrap"><select class="select" id="morpion-mode"><option value="cpu">Ordinateur</option><option value="2p">Deux joueurs</option></select>${icon('ChevronDown')}</div>
          </div>
          <div class="note">${icon('Info')}<p>L’ordinateur joue simplement : il gagne s’il peut, bloque sinon, puis choisit une case libre.</p></div>
          <button type="button" class="btn btn--ghost btn--block" data-morpion="reset">${icon('RotateCcw')}<span>Nouvelle partie</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Morpion</span><span class="game-badge" id="morpion-status">À vous</span></div>
          <div class="morpion-board" id="morpion-board" role="grid" aria-label="Grille de morpion"></div>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="morpion-x">0</strong><span>Victoires X</span></div>
            <div class="stat-tile"><strong id="morpion-o">0</strong><span>Victoires O</span></div>
            <div class="stat-tile"><strong id="morpion-draw">0</strong><span>Nuls</span></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:morpion:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let board = Array(9).fill('');
    let turn = 'X';
    let over = false;
    let mode = 'cpu';
    let statusText = '';
    let scores = readJSON(key, { X: 0, O: 0, draw: 0 });
    if (!scores || typeof scores !== 'object') scores = { X: 0, O: 0, draw: 0 };
    let cpuTimer = null;

    function winner() {
      for (const [a, b, c] of MORPION_LINES) {
        if (board[a] && board[a] === board[b] && board[a] === board[c]) return { player: board[a], line: [a, b, c] };
      }
      return board.every(Boolean) ? { player: 'draw', line: [] } : null;
    }

    function paint() {
      $('morpion-board').innerHTML = board.map((value, index) => `<button type="button" class="morpion-cell${value ? ' is-filled' : ''}" data-cell="${index}" role="gridcell" aria-label="Case ${index + 1}${value ? `, ${value}` : ', vide'}"${value || over ? ' disabled' : ''}>${value}</button>`).join('');
      $('morpion-board').querySelectorAll('[data-cell]').forEach((btn) => {
        btn.addEventListener('click', () => play(Number(btn.dataset.cell)));
      });
      $('morpion-status').textContent = statusText || (mode === 'cpu' && turn === 'O' ? 'L’ordinateur réfléchit…' : `Au tour de ${turn}`);
      $('morpion-x').textContent = String(scores.X || 0);
      $('morpion-o').textContent = String(scores.O || 0);
      $('morpion-draw').textContent = String(scores.draw || 0);
    }

    function finish(result) {
      over = true;
      if (result.player === 'draw') {
        scores.draw = (scores.draw || 0) + 1;
        statusText = 'Match nul.';
      } else {
        scores[result.player] = (scores[result.player] || 0) + 1;
        statusText = `${result.player} gagne !`;
        beep(880, 0.16);
      }
      writeJSON(key, scores);
      paint();
    }

    function cpuMove() {
      if (over || turn !== 'O' || mode !== 'cpu') return;
      const empty = board.map((value, index) => (value ? null : index)).filter((index) => index !== null);
      if (!empty.length) return;
      let move = null;
      for (const player of ['O', 'X']) {
        for (const index of empty) {
          const copy = [...board];
          copy[index] = player;
          if (MORPION_LINES.some(([a, b, c]) => copy[a] && copy[a] === copy[b] && copy[a] === copy[c])) {
            move = index;
            break;
          }
        }
        if (move !== null) break;
      }
      if (move === null && board[4] === '') move = 4;
      if (move === null) {
        const corners = [0, 2, 6, 8].filter((index) => !board[index]);
        if (corners.length) move = pick(corners);
      }
      if (move === null) move = pick(empty);
      board[move] = 'O';
      turn = 'X';
      const result = winner();
      if (result) finish(result);
      else paint();
    }

    function play(index) {
      if (over || board[index]) return;
      if (mode === 'cpu' && turn !== 'X') return;
      board[index] = turn;
      const result = winner();
      if (result) {
        finish(result);
        return;
      }
      turn = turn === 'X' ? 'O' : 'X';
      paint();
      if (mode === 'cpu' && turn === 'O') {
        clearTimeout(cpuTimer);
        cpuTimer = setTimeout(cpuMove, 260);
      }
    }

    function reset() {
      clearTimeout(cpuTimer);
      board = Array(9).fill('');
      turn = 'X';
      over = false;
      statusText = '';
      paint();
    }

    $('morpion-mode').addEventListener('change', () => {
      mode = $('morpion-mode').value;
      reset();
    });
    root.querySelector('[data-morpion="reset"]').addEventListener('click', reset);
    paint();
    return () => clearTimeout(cpuTimer);
  },
};

/* ================================== Sudoku =============================== */

function sudokuSolution() {
  const base = 3;
  const side = 9;
  const pattern = (row, col) => (base * (row % base) + Math.floor(row / base) + col) % side;
  const rows = secureShuffle([...Array(side).keys()]);
  const cols = secureShuffle([...Array(side).keys()]);
  const nums = secureShuffle([...Array(side).keys()].map((n) => n + 1));
  return rows.map((row) => cols.map((col) => nums[pattern(row, col)]));
}

const sudoku = {
  id: 'sudoku',
  title: 'Sudoku',
  category: 'Jeux & divertissement',
  icon: 'Grid3x3',
  accent: 'blue',
  description: 'Une grille de sudoku générée sur place, avec vérification et solution.',
  keywords: ['sudoku', 'grille', 'chiffres', 'logique', 'puzzle', 'jeu', 'cerveau'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="sudoku-level">Difficulté</label>
            <div class="select-wrap"><select class="select" id="sudoku-level"><option value="easy">Facile</option><option value="medium" selected>Moyen</option><option value="hard">Difficile</option></select>${icon('ChevronDown')}</div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-sudoku="new">${icon('RefreshCw')}<span>Nouvelle grille</span></button>
            <button type="button" class="btn btn--ghost" data-sudoku="check">${icon('Check')}<span>Vérifier</span></button>
            <button type="button" class="btn btn--ghost" data-sudoku="solve">${icon('Eye')}<span>Solution</span></button>
          </div>
          <p class="hint" id="sudoku-status">Remplissez les cases vides avec les chiffres de 1 à 9.</p>
        </div>
        <aside class="result-card game-card">
          <div class="result-head"><span class="result-label">Grille</span><span class="game-badge" id="sudoku-progress">0 / 81</span></div>
          <div class="sudoku-grid" id="sudoku-grid" role="grid" aria-label="Grille de sudoku"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let solution = [];
    let puzzle = [];
    let given = [];

    function holesFor(level) {
      return level === 'easy' ? 38 : level === 'hard' ? 56 : 47;
    }

    function newGame() {
      solution = sudokuSolution();
      const holes = holesFor($('sudoku-level').value);
      const positions = secureShuffle([...Array(81).keys()]).slice(0, holes);
      puzzle = solution.map((row) => [...row]);
      given = Array.from({ length: 9 }, () => Array(9).fill(true));
      positions.forEach((index) => {
        const row = Math.floor(index / 9);
        const col = index % 9;
        puzzle[row][col] = 0;
        given[row][col] = false;
      });
      $('sudoku-status').textContent = 'Remplissez les cases vides avec les chiffres de 1 à 9.';
      paint();
    }

    function paint() {
      const cells = [];
      for (let row = 0; row < 9; row += 1) {
        for (let col = 0; col < 9; col += 1) {
          const value = puzzle[row][col];
          const fixed = given[row][col];
          cells.push(`<input class="sudoku-cell${fixed ? ' is-given' : ''}" data-row="${row}" data-col="${col}" type="text" inputmode="numeric" maxlength="1" value="${value || ''}" aria-label="Ligne ${row + 1}, colonne ${col + 1}"${fixed ? ' readonly' : ''} />`);
        }
      }
      $('sudoku-grid').innerHTML = cells.join('');
      $('sudoku-grid').querySelectorAll('.sudoku-cell').forEach((input) => {
        input.addEventListener('input', () => {
          const value = input.value.replace(/[^1-9]/g, '').slice(0, 1);
          input.value = value;
          input.classList.remove('is-wrong');
          puzzle[Number(input.dataset.row)][Number(input.dataset.col)] = Number(value) || 0;
          updateProgress();
        });
      });
      updateProgress();
    }

    function updateProgress() {
      const filled = puzzle.flat().filter(Boolean).length;
      $('sudoku-progress').textContent = `${filled} / 81`;
    }

    function check() {
      let wrong = 0;
      $('sudoku-grid').querySelectorAll('.sudoku-cell').forEach((input) => {
        const row = Number(input.dataset.row);
        const col = Number(input.dataset.col);
        input.classList.remove('is-wrong');
        if (puzzle[row][col] && puzzle[row][col] !== solution[row][col]) {
          input.classList.add('is-wrong');
          wrong += 1;
        }
      });
      if (wrong) {
        $('sudoku-status').textContent = `${wrong} case${wrong > 1 ? 's' : ''} à revoir.`;
      } else if (puzzle.flat().every(Boolean)) {
        $('sudoku-status').textContent = 'Bravo, la grille est complète et correcte !';
        beep(880, 0.2);
      } else {
        $('sudoku-status').textContent = 'Aucune erreur pour l’instant. Continuez !';
      }
    }

    function solve() {
      puzzle = solution.map((row) => [...row]);
      paint();
      $('sudoku-status').textContent = 'Solution affichée. Lancez une nouvelle grille pour rejouer.';
    }

    root.querySelector('[data-sudoku="new"]').addEventListener('click', newGame);
    root.querySelector('[data-sudoku="check"]').addEventListener('click', check);
    root.querySelector('[data-sudoku="solve"]').addEventListener('click', solve);
    $('sudoku-level').addEventListener('change', newGame);
    newGame();
  },
};

/* ================================ Puzzle taquin ========================== */

const puzzleTaquin = {
  id: 'puzzle-taquin',
  title: 'Puzzle taquin',
  category: 'Jeux & divertissement',
  icon: 'Puzzle',
  accent: 'red',
  description: 'Remettez les tuiles dans l’ordre en les faisant glisser dans la case vide.',
  keywords: ['puzzle', 'taquin', 'tuiles', 'glisser', 'jeu', 'logique', 'casse-tête'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="taquin-size">Taille de la grille</label>
            <div class="select-wrap"><select class="select" id="taquin-size"><option value="3">3 × 3</option><option value="4" selected>4 × 4</option></select>${icon('ChevronDown')}</div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-taquin="new">${icon('Shuffle')}<span>Mélanger</span></button>
          <div class="note">${icon('Info')}<p>Cliquez sur une tuile voisine de la case vide pour la déplacer. Le compteur de coups vous aide à battre votre record.</p></div>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Puzzle</span><span class="game-badge" id="taquin-moves">0 coup</span></div>
          <div class="taquin-grid" id="taquin-grid" style="--n:4"></div>
          <p class="result-sub" id="taquin-status">Mélangez pour commencer.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let size = 4;
    let tiles = [];
    let moves = 0;
    let won = false;

    function solved() {
      return [...Array(size * size - 1).keys()].map((n) => n + 1).concat(0);
    }

    function shuffle() {
      size = Number($('taquin-size').value) || 4;
      tiles = solved();
      let blank = tiles.indexOf(0);
      for (let i = 0; i < 300; i += 1) {
        const row = Math.floor(blank / size);
        const col = blank % size;
        const neighbors = [];
        if (row > 0) neighbors.push(blank - size);
        if (row < size - 1) neighbors.push(blank + size);
        if (col > 0) neighbors.push(blank - 1);
        if (col < size - 1) neighbors.push(blank + 1);
        const next = pick(neighbors);
        [tiles[blank], tiles[next]] = [tiles[next], tiles[blank]];
        blank = next;
      }
      moves = 0;
      won = false;
      $('taquin-status').textContent = 'Cliquez sur une tuile voisine de la case vide.';
      paint();
    }

    function paint() {
      $('taquin-grid').style.setProperty('--n', String(size));
      $('taquin-grid').innerHTML = tiles.map((value, index) => `<button type="button" class="taquin-tile${value === 0 ? ' is-empty' : ''}" data-tile="${index}" aria-label="${value === 0 ? 'Case vide' : `Tuile ${value}`}"${value === 0 ? ' disabled' : ''}>${value || ''}</button>`).join('');
      $('taquin-grid').querySelectorAll('[data-tile]').forEach((btn) => {
        btn.addEventListener('click', () => move(Number(btn.dataset.tile)));
      });
      $('taquin-moves').textContent = `${moves} coup${moves > 1 ? 's' : ''}`;
    }

    function move(index) {
      if (won) return;
      const blank = tiles.indexOf(0);
      const row = Math.floor(index / size);
      const col = index % size;
      const blankRow = Math.floor(blank / size);
      const blankCol = blank % size;
      if (Math.abs(row - blankRow) + Math.abs(col - blankCol) !== 1) return;
      [tiles[index], tiles[blank]] = [tiles[blank], tiles[index]];
      moves += 1;
      if (tiles.every((value, i) => value === solved()[i])) {
        won = true;
        $('taquin-status').textContent = `Gagné en ${moves} coups !`;
        beep(880, 0.2);
      }
      paint();
    }

    root.querySelector('[data-taquin="new"]').addEventListener('click', shuffle);
    $('taquin-size').addEventListener('change', shuffle);
    shuffle();
  },
};

/* ================================ Blind test ============================= */

const NOTE_FREQ = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25 };

const MELODIES = [
  { id: 'lune', title: 'Au clair de la lune', notes: ['C4', 'C4', 'C4', 'D4', 'E4', 'D4', 'C4', 'E4', 'D4', 'D4', 'C4'] },
  { id: 'jacques', title: 'Frère Jacques', notes: ['C4', 'D4', 'E4', 'C4', 'C4', 'D4', 'E4', 'C4', 'E4', 'F4', 'G4', 'E4', 'F4', 'G4'] },
  { id: 'maman', title: 'Ah ! vous dirai-je, maman', notes: ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4'] },
  { id: 'joie', title: 'Ode à la joie', notes: ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4'] },
];

const blindTest = {
  id: 'blind-test',
  title: 'Blind test de mélodies',
  category: 'Jeux & divertissement',
  icon: 'Music',
  accent: 'yellow',
  description: 'Écoutez une mélodie du domaine public et retrouvez son titre.',
  keywords: ['blind test', 'musique', 'mélodie', 'écoute', 'jeu', 'oreille', 'quiz'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="note">${icon('Info')}<p>Les mélodies sont synthétisées dans votre navigateur avec l’API audio. Aucun fichier n’est téléchargé.</p></div>
          <button type="button" class="btn btn--ink btn--block" data-blind="play">${icon('Play')}<span>Écouter la mélodie</span></button>
          <button type="button" class="btn btn--ghost btn--block" data-blind="new">${icon('RefreshCw')}<span>Nouvelle mélodie</span></button>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Quelle mélodie ?</span><span class="game-badge" id="blind-score">0 / 0</span></div>
          <div class="blind-options" id="blind-options"></div>
          <p class="result-sub" id="blind-status">Cliquez sur « Écouter » pour commencer.</p>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let current = null;
    let score = 0;
    let total = 0;
    let answered = false;
    let audioCtx = null;
    let timeout = null;

    function newQuestion() {
      current = pick(MELODIES);
      answered = false;
      const others = secureShuffle(MELODIES.filter((m) => m.id !== current.id)).slice(0, 3);
      const choices = secureShuffle([current, ...others]);
      $('blind-options').innerHTML = choices.map((melody) => `<button type="button" class="blind-option" data-melody="${melody.id}">${escapeHtml(melody.title)}</button>`).join('');
      $('blind-options').querySelectorAll('[data-melody]').forEach((btn) => {
        btn.addEventListener('click', () => answer(btn.dataset.melody, btn));
      });
      $('blind-status').textContent = 'Cliquez sur « Écouter » pour commencer.';
      $('blind-score').textContent = `${score} / ${total}`;
    }

    function play() {
      if (!current) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) {
          $('blind-status').textContent = 'L’audio n’est pas disponible dans ce navigateur.';
          return;
        }
        if (!audioCtx) audioCtx = new Ctx();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const start = audioCtx.currentTime + 0.05;
        const beat = 0.34;
        current.notes.forEach((note, index) => {
          const oscillator = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          oscillator.type = 'triangle';
          oscillator.frequency.value = NOTE_FREQ[note] || 440;
          const at = start + index * beat;
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + beat * 0.82);
          oscillator.connect(gain);
          gain.connect(audioCtx.destination);
          oscillator.start(at);
          oscillator.stop(at + beat * 0.9);
        });
        $('blind-status').textContent = 'Écoutez…';
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          if (!answered) $('blind-status').textContent = 'À vous de choisir !';
        }, current.notes.length * beat * 1000 + 100);
      } catch {
        $('blind-status').textContent = 'Impossible de lire le son. Vérifiez les réglages audio.';
      }
    }

    function answer(id, button) {
      if (answered || !current) return;
      answered = true;
      total += 1;
      const good = id === current.id;
      if (good) score += 1;
      $('blind-options').querySelectorAll('.blind-option').forEach((btn) => {
        btn.disabled = true;
        if (btn.dataset.melody === current.id) btn.classList.add('is-correct');
        else if (btn === button) btn.classList.add('is-wrong');
      });
      $('blind-status').textContent = good ? `Bien joué ! C’était ${current.title}.` : `Raté : c’était ${current.title}.`;
      $('blind-score').textContent = `${score} / ${total}`;
      if (good) beep(880, 0.14);
    }

    root.querySelector('[data-blind="play"]').addEventListener('click', play);
    root.querySelector('[data-blind="new"]').addEventListener('click', newQuestion);
    newQuestion();
    return () => {
      clearTimeout(timeout);
      if (audioCtx) audioCtx.close().catch(() => {});
    };
  },
};

/* ============================== Générateur de défis ====================== */

const DEFIS = {
  maison: ['Cuisiner un plat avec trois ingrédients seulement.', 'Trier un tiroir et donner ou recycler trois objets.', 'Appeler une personne à qui vous n’avez pas parlé depuis longtemps.', 'Préparer le petit-déjeuner de demain ce soir.', 'Faire 10 minutes de rangement chronométrées.'],
  créatif: ['Écrire une histoire de six mots.', 'Dessiner votre journée en trois cases de bande dessinée.', 'Inventer un nom pour une plante imaginaire.', 'Prendre cinq photos d’un même objet sous des angles différents.', 'Écrire une lettre à votre futur vous.'],
  sport: ['Faire 20 squats et 10 pompes adaptées.', 'Marcher 15 minutes sans téléphone.', 'Tenir la planche 30 secondes.', 'Monter et descendre un escalier cinq fois.', 'Faire une séance d’étirements de 8 minutes.'],
  social: ['Envoyer un compliment sincère à quelqu’un.', 'Proposer un café ou une marche à un proche.', 'Partager une chanson qui vous rend heureux.', 'Écrire à un ami un souvenir commun.', 'Demander à quelqu’un comment il va vraiment.'],
};

const generateurDefis = generatorTool({
  id: 'generateur-defis',
  title: 'Générateur de défis',
  category: 'Jeux & divertissement',
  icon: 'Target',
  accent: 'red',
  description: 'Un petit défi pour changer du quotidien, seul ou à plusieurs.',
  keywords: ['défi', 'challenge', 'idée', 'quotidien', 'jeu', 'activité', 'motivation'],
  fields: [
    { id: 'categorie', label: 'Catégorie', type: 'select', options: [{ value: 'maison', label: 'Maison' }, { value: 'créatif', label: 'Créatif' }, { value: 'sport', label: 'Sport' }, { value: 'social', label: 'Social' }], default: 'maison', wide: true },
  ],
  buttonLabel: 'Tirer un défi',
  resultLabel: 'Votre défi',
  generate(v) {
    const list = DEFIS[v.categorie] || DEFIS.maison;
    const defi = pick(list);
    return { value: defi, sub: `Catégorie : ${v.categorie}`, copy: defi };
  },
});

/* ============================== Action ou vérité ========================= */

export const ACTION_VERITE = {
  action: [
    'Imite un animal pendant 10 secondes.',
    'Chante le refrain de ta chanson préférée.',
    'Fais 10 sauts sur place.',
    'Raconte une blague, même mauvaise.',
    'Prends la pose d’une statue pendant 20 secondes.',
    'Envoie un emoji au hasard à la dernière personne avec qui tu as discuté.',
    'Décris ta journée en trois mots.',
    'Fais un compliment à la personne à ta droite.',
  ],
  verite: [
    'Quel est ton plus beau souvenir de l’année ?',
    'Quelle chanson te met toujours de bonne humeur ?',
    'Quel est le dernier film ou livre qui t’a marqué ?',
    'Quelle est ta plus grande fierté récente ?',
    'Quel talent aimerais-tu apprendre ?',
    'Quel est ton petit plaisir coupable ?',
    'Quelle personne t’inspire le plus ?',
    'Quel voyage rêves-tu de faire ?',
  ],
};

export const jeuxTools2 = [
  morpion,
  sudoku,
  puzzleTaquin,
  blindTest,
  generateurDefis,
];
