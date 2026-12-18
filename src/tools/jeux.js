import { secureRandomInt, secureShuffle, clamp } from '../lib/calc.js';
import {
  icon, num, fmtFlex, escapeHtml, showToast, copyText, optionsHTML,
} from '../lib/ui.js';
import { generatorTool, textTool, uid } from '../lib/toolkit.js';
import './jeux.css';

/* ------------------------------- Utilitaires ----------------------------- */

const pick = (list) => list[secureRandomInt(list.length)];
const pad2 = (n) => String(n).padStart(2, '0');

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Stockage local indisponible : on continue en mémoire. */
  }
}

function formatMs(ms) {
  const total = Math.max(0, Math.floor(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const cs = Math.floor((total % 1000) / 10);
  return `${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

function beep(frequency = 660, duration = 0.14) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
    oscillator.addEventListener('ended', () => ctx.close().catch(() => {}));
  } catch {
    /* Le son reste optionnel. */
  }
}

/* =============================== Roue de la fortune ====================== */

const WHEEL_COLORS = ['#2857f5', '#ef442f', '#ffd02e', '#111111', '#ffffff', '#1d43cf', '#cf3220', '#f2b705'];

const roueFortune = {
  id: 'roue-fortune',
  title: 'Roue de la fortune',
  category: 'Jeux & divertissement',
  icon: 'Dices',
  accent: 'red',
  description: 'Ajoutez des options, tournez la roue et laissez le hasard choisir.',
  keywords: ['roue', 'fortune', 'hasard', 'tirage', 'sélecteur', 'choix', 'random', 'animation'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="wheel-entries">Options, une par ligne</label>
            <textarea class="textarea" id="wheel-entries" rows="7" spellcheck="false">Pizza
Sushi
Pâtes
Salade
Burger
Ramen</textarea>
            <p class="hint">Deux options minimum. Chaque ligne devient un segment de la roue.</p>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-wheel="spin">${icon('Dices')}<span>Tourner la roue</span></button>
          <div class="note">${icon('Info')}<p>Le résultat est tiré avec une source aléatoire cryptographique. La roue est juste là pour le plaisir.</p></div>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Roue de la fortune</span><span class="game-badge">${icon('Sparkles')}</span></div>
          <div class="wheel-wrap">
            <canvas id="wheel-canvas" width="420" height="420" aria-label="Roue des options"></canvas>
            <div class="wheel-pointer" aria-hidden="true"></div>
          </div>
          <div class="result-value" id="wheel-result">—</div>
          <p class="result-sub" id="wheel-sub">Ajoutez au moins deux options.</p>
          <div class="wheel-history" id="wheel-history"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const canvas = $('wheel-canvas');
    const ctx = canvas.getContext('2d');
    const entriesEl = $('wheel-entries');
    const resultEl = $('wheel-result');
    const subEl = $('wheel-sub');
    const historyEl = $('wheel-history');
    const spinBtn = root.querySelector('[data-wheel="spin"]');
    let rotation = 0;
    let spinning = false;
    let raf = null;
    let history = [];

    const entries = () => entriesEl.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

    function draw() {
      const list = entries();
      const size = canvas.width;
      const center = size / 2;
      const radius = center - 14;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(rotation);
      if (!list.length) {
        ctx.fillStyle = '#f4f1e9';
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.restore();
        return;
      }
      const seg = (Math.PI * 2) / list.length;
      list.forEach((label, index) => {
        const start = index * seg;
        const end = start + seg;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, start, end);
        ctx.closePath();
        ctx.fillStyle = WHEEL_COLORS[index % WHEEL_COLORS.length];
        ctx.fill();
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.save();
        ctx.rotate(start + seg / 2);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const colorIndex = index % WHEEL_COLORS.length;
        ctx.fillStyle = colorIndex === 3 || colorIndex === 0 || colorIndex === 5 ? '#ffffff' : '#111111';
        ctx.font = '700 15px "DM Sans", sans-serif';
        const text = label.length > 20 ? `${label.slice(0, 19)}…` : label;
        ctx.fillText(text, radius - 18, 0);
        ctx.restore();
      });
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#111111';
      ctx.font = '800 13px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TOURNE', 0, 0);
      ctx.restore();
    }

    function paintHistory() {
      historyEl.innerHTML = history.length
        ? `<span class="wheel-history__label">Derniers résultats :</span>${history.map((item) => `<span class="wheel-history__chip">${escapeHtml(item)}</span>`).join('')}`
        : '';
    }

    function spin() {
      if (spinning) return;
      const list = entries();
      if (list.length < 2) {
        showToast('Ajoutez au moins deux options.');
        entriesEl.focus();
        return;
      }
      spinning = true;
      spinBtn.disabled = true;
      resultEl.textContent = '…';
      subEl.textContent = 'La roue tourne…';
      const index = secureRandomInt(list.length);
      const seg = (Math.PI * 2) / list.length;
      const targetBase = -Math.PI / 2 - (index * seg + seg / 2);
      const current = rotation;
      const turns = Math.PI * 2 * (4 + secureRandomInt(3));
      let delta = ((targetBase - current) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const target = current + turns + delta;
      const started = performance.now();
      const duration = 3000;
      function frame(now) {
        const t = Math.min(1, (now - started) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        rotation = current + (target - current) * eased;
        draw();
        if (t < 1) {
          raf = requestAnimationFrame(frame);
        } else {
          rotation = target;
          draw();
          spinning = false;
          spinBtn.disabled = false;
          const winner = list[index];
          resultEl.textContent = winner;
          subEl.textContent = `Option ${index + 1} sur ${list.length}`;
          history = [winner, ...history].slice(0, 5);
          paintHistory();
          beep(880, 0.2);
        }
      }
      raf = requestAnimationFrame(frame);
    }

    entriesEl.addEventListener('input', () => {
      if (!spinning) {
        resultEl.textContent = '—';
        subEl.textContent = 'Ajoutez au moins deux options.';
        draw();
      }
    });
    spinBtn.addEventListener('click', spin);
    draw();
    paintHistory();
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  },
};

/* ============================ Pierre-feuille-ciseaux ===================== */

const RPS_CHOICES = [
  { id: 'pierre', label: 'Pierre', emoji: '✊', beats: 'ciseaux' },
  { id: 'feuille', label: 'Feuille', emoji: '✋', beats: 'pierre' },
  { id: 'ciseaux', label: 'Ciseaux', emoji: '✌️', beats: 'feuille' },
];

const pierreFeuilleCiseaux = {
  id: 'pierre-feuille-ciseaux',
  title: 'Pierre-feuille-ciseaux',
  category: 'Jeux & divertissement',
  icon: 'Swords',
  accent: 'blue',
  description: 'Affrontez l’ordinateur et gardez le score de la revanche.',
  keywords: ['pierre', 'feuille', 'ciseaux', 'jeu', 'hasard', 'ordinateur', 'score'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="rps-choices" role="group" aria-label="Choisissez votre coup">
            ${RPS_CHOICES.map((choice) => `<button type="button" class="rps-choice" data-rps="${choice.id}"><span class="rps-choice__emoji">${choice.emoji}</span><strong>${choice.label}</strong></button>`).join('')}
          </div>
          <div class="note">${icon('Info')}<p>Le premier à cinq victoires gagne la manche ? Non, ici on joue surtout pour le plaisir : le score reste sur cet appareil.</p></div>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Duel</span><span class="game-badge">${icon('Trophy')}</span></div>
          <div class="rps-arena">
            <div class="rps-side"><span class="rps-side__label">Vous</span><span class="rps-side__emoji" id="rps-you">❔</span></div>
            <span class="rps-vs">VS</span>
            <div class="rps-side"><span class="rps-side__label">Ordinateur</span><span class="rps-side__emoji" id="rps-cpu">❔</span></div>
          </div>
          <div class="result-value" id="rps-result">Choisissez un coup</div>
          <p class="result-sub" id="rps-sub">Pierre bat ciseaux, ciseaux bat feuille, feuille bat pierre.</p>
          <div class="stat-grid">
            <div class="stat-tile"><strong id="rps-wins">0</strong><span>Victoires</span></div>
            <div class="stat-tile"><strong id="rps-losses">0</strong><span>Défaites</span></div>
            <div class="stat-tile"><strong id="rps-draws">0</strong><span>Égalités</span></div>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-rps-reset>${icon('RotateCcw')}<span>Remettre à zéro</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:pierre-feuille-ciseaux:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let score = readJSON(key, { wins: 0, losses: 0, draws: 0 });
    if (!score || typeof score !== 'object') score = { wins: 0, losses: 0, draws: 0 };

    function paintScore() {
      $('rps-wins').textContent = String(score.wins || 0);
      $('rps-losses').textContent = String(score.losses || 0);
      $('rps-draws').textContent = String(score.draws || 0);
      writeJSON(key, score);
    }

    root.querySelectorAll('[data-rps]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const player = RPS_CHOICES.find((choice) => choice.id === btn.dataset.rps);
        const cpu = pick(RPS_CHOICES);
        $('rps-you').textContent = player.emoji;
        $('rps-cpu').textContent = cpu.emoji;
        if (player.id === cpu.id) {
          score.draws = (score.draws || 0) + 1;
          $('rps-result').textContent = 'Égalité !';
          $('rps-sub').textContent = `Vous avez tous les deux choisi ${player.label.toLowerCase()}.`;
        } else if (player.beats === cpu.id) {
          score.wins = (score.wins || 0) + 1;
          $('rps-result').textContent = 'Vous gagnez !';
          $('rps-sub').textContent = `${player.label} bat ${cpu.label.toLowerCase()}.`;
          beep(880, 0.12);
        } else {
          score.losses = (score.losses || 0) + 1;
          $('rps-result').textContent = 'L’ordinateur gagne.';
          $('rps-sub').textContent = `${cpu.label} bat ${player.label.toLowerCase()}.`;
        }
        paintScore();
      });
    });
    root.querySelector('[data-rps-reset]').addEventListener('click', () => {
      score = { wins: 0, losses: 0, draws: 0 };
      paintScore();
      $('rps-you').textContent = '❔';
      $('rps-cpu').textContent = '❔';
      $('rps-result').textContent = 'Choisissez un coup';
      $('rps-sub').textContent = 'Pierre bat ciseaux, ciseaux bat feuille, feuille bat pierre.';
    });
    paintScore();
  },
};

/* ================================== Pendu ================================ */

const HANGMAN_WORDS = [
  'MAISON', 'JARDIN', 'ORDINATEUR', 'BALCON', 'CUISINE', 'VOYAGE', 'MUSIQUE', 'PLAGE',
  'MONTAGNE', 'LUMIERE', 'FENETRE', 'CHAISE', 'BUREAU', 'LIVRE', 'SOLEIL', 'NUAGE',
  'RIVIERE', 'FORET', 'CHEMIN', 'VOITURE', 'BATEAU', 'TRAIN', 'GATEAU', 'POMME',
  'FRAISE', 'CAROTTE', 'FROMAGE', 'PAIN', 'CAFE', 'THE', 'HIVER', 'PRINTEMPS',
];

const pendu = {
  id: 'pendu',
  title: 'Jeu du pendu',
  category: 'Jeux & divertissement',
  icon: 'Ghost',
  accent: 'ink',
  description: 'Devinez le mot caché avant que le dessin soit complet.',
  keywords: ['pendu', 'mot', 'lettres', 'devinette', 'jeu', 'vocabulaire', 'alphabet'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="hangman-drawing" id="hangman-drawing" aria-hidden="true"></div>
          <div class="hangman-word" id="hangman-word" aria-live="polite">—</div>
          <p class="hint" id="hangman-status">Choisissez une lettre.</p>
          <button type="button" class="btn btn--ink btn--block" data-hangman="new">${icon('RefreshCw')}<span>Nouveau mot</span></button>
        </div>
        <aside class="result-card game-card">
          <div class="result-head"><span class="result-label">Lettres</span><span class="game-badge" id="hangman-errors">0 / 7</span></div>
          <div class="hangman-keys" id="hangman-keys" role="group" aria-label="Lettres de l’alphabet"></div>
          <div class="breakdown" id="hangman-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    let word = '';
    let guessed = new Set();
    let errors = 0;
    let over = false;

    function drawing() {
      const parts = [
        '<line x1="30" y1="190" x2="170" y2="190" />',
        '<line x1="70" y1="190" x2="70" y2="30" />',
        '<line x1="70" y1="30" x2="145" y2="30" />',
        '<line x1="145" y1="30" x2="145" y2="55" />',
        '<circle cx="145" cy="75" r="20" />',
        '<line x1="145" y1="95" x2="145" y2="140" />',
        '<line x1="145" y1="105" x2="120" y2="125" />',
        '<line x1="145" y1="105" x2="170" y2="125" />',
        '<line x1="145" y1="140" x2="120" y2="170" />',
        '<line x1="145" y1="140" x2="170" y2="170" />',
      ];
      const visible = Math.min(parts.length, 3 + errors);
      $('hangman-drawing').innerHTML = `<svg viewBox="0 0 200 210" role="img" aria-label="Pendu, ${errors} erreur${errors > 1 ? 's' : ''}">${parts.slice(0, visible).join('')}</svg>`;
    }

    function paint() {
      $('hangman-word').textContent = word.split('').map((letter) => (guessed.has(letter) ? letter : '_')).join(' ');
      $('hangman-errors').textContent = `${errors} / 7`;
      $('hangman-keys').innerHTML = alphabet.map((letter) => {
        const used = guessed.has(letter);
        const good = used && word.includes(letter);
        return `<button type="button" class="hangman-key${used ? (good ? ' is-good' : ' is-bad') : ''}" data-letter="${letter}"${used || over ? ' disabled' : ''} aria-label="Lettre ${letter}">${letter}</button>`;
      }).join('');
      $('hangman-keys').querySelectorAll('[data-letter]').forEach((btn) => {
        btn.addEventListener('click', () => guess(btn.dataset.letter));
      });
      drawing();
      $('hangman-breakdown').innerHTML = `<div class="breakdown__row"><span>Erreurs</span><strong>${errors} / 7</strong></div><div class="breakdown__row"><span>Lettres trouvées</span><strong>${[...guessed].filter((l) => word.includes(l)).length} / ${new Set(word).size}</strong></div>`;
    }

    function guess(letter) {
      if (over || guessed.has(letter)) return;
      guessed.add(letter);
      if (!word.includes(letter)) errors += 1;
      const won = word.split('').every((char) => guessed.has(char));
      if (won) {
        over = true;
        $('hangman-status').textContent = `Gagné ! Le mot était ${word}.`;
        beep(880, 0.2);
      } else if (errors >= 7) {
        over = true;
        $('hangman-status').textContent = `Perdu… Le mot était ${word}.`;
      } else {
        $('hangman-status').textContent = word.includes(letter) ? 'Bien joué, cette lettre est dans le mot.' : 'Raté, cette lettre n’est pas dans le mot.';
      }
      paint();
    }

    function newGame() {
      word = pick(HANGMAN_WORDS);
      guessed = new Set();
      errors = 0;
      over = false;
      $('hangman-status').textContent = 'Choisissez une lettre.';
      paint();
    }

    root.querySelector('[data-hangman="new"]').addEventListener('click', newGame);
    newGame();
  },
};

/* ================================= Morpion =============================== */

const MORPION_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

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

const ACTION_VERITE = {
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

const calculScore = {
  id: 'calcul-score',
  title: 'Calcul de score',
  category: 'Jeux & divertissement',
  icon: 'Trophy',
  accent: 'blue',
  description: 'Suivez les points de plusieurs joueurs pendant une partie.',
  keywords: ['score', 'points', 'joueurs', 'partie', 'calcul', 'jeu', 'équipe'],
  render() {
    return `
      <div class="game-stack">
        <form class="game-add" id="score-form" autocomplete="off">
          <div class="field"><label for="score-name">Ajouter un joueur</label><input class="input" id="score-name" type="text" placeholder="Ex. : Camille" maxlength="40" /></div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter</span></button>
        </form>
        <div class="score-list" id="score-list"></div>
        <div class="game-footer"><button type="button" class="text-btn" id="score-reset">${icon('RotateCcw')}<span>Remettre les scores à zéro</span></button></div>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:calcul-score:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let players = readJSON(key, []);
    if (!Array.isArray(players)) players = [];

    function paint() {
      $('score-list').innerHTML = players.length
        ? players.map((player) => `<div class="score-row" data-id="${escapeHtml(player.id)}"><strong>${escapeHtml(player.name)}</strong><div class="score-row__actions"><button type="button" class="tracker-mini" data-score="-1" aria-label="Retirer un point à ${escapeHtml(player.name)}">${icon('Minus')}</button><span class="score-value">${player.score}</span><button type="button" class="tracker-mini" data-score="1" aria-label="Ajouter un point à ${escapeHtml(player.name)}">${icon('Plus')}</button><button type="button" class="tracker-del" data-score="delete" aria-label="Supprimer ${escapeHtml(player.name)}">${icon('X')}</button></div></div>`).join('')
        : '<p class="tracker-empty">Ajoutez des joueurs pour commencer.</p>';
      $('score-list').querySelectorAll('.score-row').forEach((row) => {
        const player = players.find((item) => item.id === row.dataset.id);
        if (!player) return;
        row.querySelectorAll('[data-score]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (btn.dataset.score === 'delete') players = players.filter((item) => item.id !== player.id);
            else player.score += Number(btn.dataset.score);
            writeJSON(key, players);
            paint();
          });
        });
      });
    }

    $('score-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const name = $('score-name').value.trim();
      if (!name) {
        showToast('Écrivez un nom.');
        return;
      }
      players.push({ id: uid('player'), name, score: 0 });
      $('score-name').value = '';
      writeJSON(key, players);
      paint();
    });
    $('score-reset').addEventListener('click', () => {
      players = players.map((player) => ({ ...player, score: 0 }));
      writeJSON(key, players);
      paint();
    });
    paint();
  },
};

/* =============================== Compteur de points ====================== */

const compteurPoints = {
  id: 'compteur-points',
  title: 'Compteur de points',
  category: 'Jeux & divertissement',
  icon: 'Target',
  accent: 'red',
  description: 'Un grand compteur pour compter les points, les tours ou les réussites.',
  keywords: ['compteur', 'points', 'score', 'objectif', 'jeu', 'compter'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="points-goal">Objectif</label><div class="control"><input class="input" id="points-goal" type="number" inputmode="numeric" value="10" min="1" max="9999" step="1" /><span class="control__suffix">points</span></div></div>
          <div class="note">${icon('Info')}<p>Le compteur est sauvegardé dans ce navigateur. Utilisez-le pour un jeu, un défi ou une série de réussites.</p></div>
        </div>
        <aside class="result-card game-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Points</span><span class="game-badge">${icon('Trophy')}</span></div>
          <div class="health-big" id="points-value">0</div>
          <p class="result-sub" id="points-sub">sur 10 points</p>
          <div class="health-progress"><span id="points-bar"></span></div>
          <div class="health-actions">
            <button type="button" class="btn btn--ink" data-points="1">${icon('Plus')}<span>+1</span></button>
            <button type="button" class="btn btn--ghost" data-points="-1">${icon('Minus')}<span>−1</span></button>
            <button type="button" class="btn btn--ghost" data-points="reset">${icon('RotateCcw')}<span>Reset</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const key = 'boussole:tool:compteur-points:v1';
    const $ = (id) => root.querySelector(`#${id}`);
    let state = readJSON(key, { value: 0, goal: 10 });
    if (!state || typeof state !== 'object') state = { value: 0, goal: 10 };
    state.value = Math.max(0, Number(state.value) || 0);
    state.goal = clamp(Number(state.goal) || 10, 1, 9999);
    $('points-goal').value = String(state.goal);

    function paint() {
      const pct = Math.min(100, Math.round((state.value / state.goal) * 100));
      $('points-value').textContent = String(state.value);
      $('points-sub').textContent = `sur ${state.goal} points`;
      $('points-bar').style.width = `${pct}%`;
      writeJSON(key, state);
    }

    $('points-goal').addEventListener('input', () => {
      const value = Math.floor(num($('points-goal').value));
      if (!Number.isFinite(value) || value < 1) return;
      state.goal = clamp(value, 1, 9999);
      paint();
    });
    root.querySelectorAll('[data-points]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.points;
        if (action === 'reset') state.value = 0;
        else state.value = Math.max(0, state.value + Number(action));
        paint();
        if (state.value === state.goal) showToast('Objectif atteint !');
      });
    });
    paint();
  },
};

/* ============================== Équipes aléatoires ======================= */

const equipesAleatoires = textTool({
  id: 'equipes-aleatoires',
  title: 'Équipes aléatoires',
  category: 'Jeux & divertissement',
  icon: 'Users',
  accent: 'yellow',
  description: 'Répartissez une liste de joueurs en équipes équilibrées, au hasard.',
  keywords: ['équipes', 'equipes', 'hasard', 'joueurs', 'répartition', 'tirage', 'groupe'],
  inputLabel: 'Joueurs, un par ligne',
  placeholder: 'Camille\nLouis\nInès\nNoah',
  defaultValue: 'Camille\nLouis\nInès\nNoah\nJade\nAdam',
  controls: [
    { id: 'teams', label: 'Nombre d’équipes', type: 'number', default: 2, min: 2, max: 8, step: 1, integer: true },
  ],
  actionLabel: 'Former les équipes',
  live: false,
  outputLabel: 'Équipes',
  note: 'La répartition est aléatoire. Pour des équipes vraiment équilibrées, ajoutez les niveaux des joueurs et ajustez à la main.',
  run(input, values) {
    const players = String(input || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (players.length < 2) throw new Error('Ajoutez au moins deux joueurs.');
    const teams = clamp(Math.floor(Number(values.teams)) || 2, 2, Math.min(8, players.length));
    const shuffled = secureShuffle(players);
    const groups = Array.from({ length: teams }, () => []);
    shuffled.forEach((player, index) => groups[index % teams].push(player));
    return groups.map((group, index) => `Équipe ${index + 1} (${group.length})\n${group.map((player) => `• ${player}`).join('\n')}`).join('\n\n');
  },
});

/* ================================ Décideur de repas ====================== */

const decideurRepas = generatorTool({
  id: 'decideur-repas',
  title: 'Décideur de repas',
  category: 'Jeux & divertissement',
  icon: 'Utensils',
  accent: 'red',
  description: 'Vous hésitez ? Laissez le hasard choisir parmi vos plats préférés.',
  keywords: ['repas', 'manger', 'décideur', 'menu', 'hasard', 'cuisine', 'choix'],
  fields: [
    { id: 'plats', label: 'Vos idées de plats, une par ligne', type: 'textarea', default: 'Pizza\nPâtes\nSushi\nSalade\nBurger\nRamen', rows: 6, wide: true },
  ],
  buttonLabel: 'Choisir pour moi',
  resultLabel: 'Ce soir, on mange…',
  generate(v) {
    const plats = String(v.plats || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!plats.length) return { value: 'Ajoutez au moins un plat.', sub: '' };
    const choix = pick(plats);
    return { value: choix, sub: `Parmi ${plats.length} idées`, copy: `Ce soir : ${choix}` };
  },
});

/* ============================= Générateur d’activités ==================== */

const ACTIVITES = {
  court: {
    interieur: ['Lire dix pages d’un livre.', 'Préparer une playlist pour la semaine.', 'Faire une partie de cartes.', 'Ranger une petite zone de la maison.', 'Appeler un proche.'] ,
    exterieur: ['Faire le tour du pâté de maisons.', 'Prendre dix photos de détails.', 'S’asseoir dans un parc et observer.', 'Acheter un fruit que vous ne connaissez pas.', 'Faire une mini-chasse au trésor.'] ,
  },
  long: {
    interieur: ['Cuisiner une recette jamais testée.', 'Créer un album photo.', 'Faire un puzzle.', 'Écrire une lettre à un ami.', 'Trier et donner des vêtements.'] ,
    exterieur: ['Partir en randonnée.', 'Visiter un quartier à pied.', 'Pique-niquer au parc.', 'Faire une sortie vélo.', 'Explorer un marché local.'] ,
  },
};

const generateurActivites = generatorTool({
  id: 'generateur-activites',
  title: 'Générateur d’activités',
  category: 'Jeux & divertissement',
  icon: 'PartyPopper',
  accent: 'yellow',
  description: 'Une idée d’activité selon le temps disponible et l’endroit où vous êtes.',
  keywords: ['activité', 'idée', 'sortir', 'intérieur', 'extérieur', 'week-end', 'ennui', 'jeu'],
  fields: [
    { id: 'temps', label: 'Temps disponible', type: 'select', options: [{ value: 'court', label: 'Moins d’une heure' }, { value: 'long', label: 'Une heure ou plus' }], default: 'court' },
    { id: 'lieu', label: 'Où ?', type: 'select', options: [{ value: 'interieur', label: 'À l’intérieur' }, { value: 'exterieur', label: 'À l’extérieur' }], default: 'interieur' },
  ],
  buttonLabel: 'Trouver une activité',
  resultLabel: 'Idée d’activité',
  generate(v) {
    const list = ACTIVITES[v.temps]?.[v.lieu] || ACTIVITES.court.interieur;
    const activity = pick(list);
    return { value: activity, sub: `${v.temps === 'court' ? 'Moins d’une heure' : 'Une heure ou plus'} · ${v.lieu === 'interieur' ? 'À l’intérieur' : 'À l’extérieur'}`, copy: activity };
  },
});

export const jeuxTools = [
  roueFortune,
  pierreFeuilleCiseaux,
  pendu,
  morpion,
  sudoku,
  puzzleTaquin,
  blindTest,
  generateurDefis,
  actionVerite,
  plusSusceptible,
  generateurQuestions,
  enigmes,
  jeuMemoire,
  testReflexes,
  testFrappe,
  deVirtuel,
  pileOuFace,
  calculScore,
  compteurPoints,
  equipesAleatoires,
  decideurRepas,
  generateurActivites,
];
