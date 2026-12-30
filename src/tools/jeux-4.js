import { secureRandomInt, secureShuffle, clamp } from '../lib/calc.js';
import {
  icon, num, fmtFlex, escapeHtml, showToast, copyText, optionsHTML,
} from '../lib/ui.js';
import { generatorTool, textTool, uid } from '../lib/toolkit.js';
import './jeux.css';
import { pick, readJSON, writeJSON } from './jeux.js';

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

export const jeuxTools4 = [
  calculScore,
  compteurPoints,
  equipesAleatoires,
  decideurRepas,
  generateurActivites,
];
