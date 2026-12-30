import { secureRandomInt, secureShuffle, clamp } from '../lib/calc.js';
import {
  icon, num, fmtFlex, escapeHtml, showToast, copyText, optionsHTML,
} from '../lib/ui.js';
import { generatorTool, textTool, uid } from '../lib/toolkit.js';
import './jeux.css';

export const pick = (list) => list[secureRandomInt(list.length)];
const pad2 = (n) => String(n).padStart(2, '0');

export function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value) {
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

export function beep(frequency = 660, duration = 0.14) {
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
            <p class="hint">Deux options minimum. Chaque ligne devient un segment de la roue. Les options sont enregistrées automatiquement dans ce navigateur.</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-wheel="spin">${icon('Dices')}<span>Tourner la roue</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-wheel="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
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
    const resetBtn = root.querySelector('[data-wheel="reset"]');
    const WHEEL_DEFAULT = 'Pizza\nSushi\nPâtes\nSalade\nBurger\nRamen';
    const WHEEL_KEY = 'boussole:wheel-options:v1';
    const saveOptions = () => {
      try { localStorage.setItem(WHEEL_KEY, entriesEl.value); } catch { /* stockage indisponible */ }
    };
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
      saveOptions();
      if (!spinning) {
        resultEl.textContent = '—';
        subEl.textContent = 'Ajoutez au moins deux options.';
        draw();
      }
    });
    spinBtn.addEventListener('click', spin);
    resetBtn?.addEventListener('click', () => {
      if (spinning) return;
      entriesEl.value = WHEEL_DEFAULT;
      try { localStorage.removeItem(WHEEL_KEY); } catch { /* stockage indisponible */ }
      history = [];
      resultEl.textContent = '—';
      subEl.textContent = 'Ajoutez au moins deux options.';
      paintHistory();
      draw();
      showToast('Roue réinitialisée');
    });
    try {
      const savedOptions = localStorage.getItem(WHEEL_KEY);
      if (savedOptions !== null && savedOptions.trim()) entriesEl.value = savedOptions;
    } catch { /* stockage indisponible */ }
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

export const MORPION_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const jeuxTools = [
  roueFortune,
  pierreFeuilleCiseaux,
  pendu,
];
