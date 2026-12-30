/* Boussole — logique pure des outils pratiques du quotidien :
   morse, minuteur d’intervalles, tableau de tournoi, plan de table,
   fiche de vie RPG et générateur d’univers fictif. */

import { hashString, mulberry32, pickWithRng, shuffleWithRng, clamp } from './lab-utils.js';

/* ================================ Morse ================================== */

export const MORSE_TABLE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-',
  '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.',
  '$': '...-..-', '@': '.--.-.',
};

/** Encode un texte en morse. Retourne le code et les symboles ignorés. */
export function morseEncode(text) {
  const normalized = String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const words = [];
  const ignored = new Set();
  for (const word of normalized.split(/\s+/).filter(Boolean)) {
    const letters = [];
    for (const char of word) {
      if (MORSE_TABLE[char]) letters.push(MORSE_TABLE[char]);
      else ignored.add(char);
    }
    if (letters.length) words.push(letters.join(' '));
  }
  return { code: words.join(' / '), ignored: [...ignored], words: words.length };
}

export function morseDotMs(wpm = 12) {
  const speed = clamp(Number(wpm) || 12, 5, 20);
  return Math.round(1200 / speed);
}

/** Construit la liste des créneaux lumineux (allumé/éteint) pour un texte. */
export function morseSchedule(text, wpm = 12, repeat = 1) {
  const dot = morseDotMs(wpm);
  const { code, ignored } = morseEncode(text);
  const slots = [];
  const rounds = clamp(Math.round(Number(repeat) || 1), 1, 5);
  for (let round = 0; round < rounds; round += 1) {
    if (round > 0) slots.push({ on: false, ms: dot * 7 });
    for (let index = 0; index < code.length; index += 1) {
      const symbol = code[index];
      if (symbol === '.') slots.push({ on: true, ms: dot, symbol: '·' });
      else if (symbol === '-') slots.push({ on: true, ms: dot * 3, symbol: '—' });
      else if (symbol === ' ') slots.push({ on: false, ms: dot * 3 });
      else if (symbol === '/') slots.push({ on: false, ms: dot * 7 });
      if (index + 1 < code.length) {
        const next = code[index + 1];
        if (next !== ' ' && next !== '/') slots.push({ on: false, ms: dot });
      }
    }
  }
  const totalMs = slots.reduce((sum, slot) => sum + slot.ms, 0);
  return { slots, code, ignored, totalMs, rounds, dot };
}

/* ============================ Minuteur d’intervalles ===================== */

/** Lit « Étiquette | secondes » (ou « Étiquette : secondes », ou juste un nombre). */
export function parseIntervalSchedule(text, repeats = 1) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Ajoutez au moins un intervalle (exemple : « Effort | 30 »).');
  if (lines.length > 40) throw new Error('Limitez le minuteur à 40 intervalles différents.');
  const steps = lines.map((line, index) => {
    const match = /^(.*?)\s*(?:\||:)\s*(\d+(?:[.,]\d+)?)\s*(?:s|sec(?:ondes?)?)?\s*$/i.exec(line);
    let label = '';
    let seconds = NaN;
    if (match) {
      label = match[1].trim() || `Étape ${index + 1}`;
      seconds = Number(match[2].replace(',', '.'));
    } else if (/^\d+(?:[.,]\d+)?\s*(?:s|sec(?:ondes?)?)?$/i.test(line)) {
      label = `Étape ${index + 1}`;
      seconds = Number(line.replace(/[^\d.,]/g, '').replace(',', '.'));
    } else {
      throw new Error(`Ligne ${index + 1} incomprise : « ${line} ». Utilisez « Étiquette | secondes » (ex. : Effort | 30).`);
    }
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 36000) {
      throw new Error(`Ligne ${index + 1} : la durée doit être comprise entre 1 et 36 000 secondes.`);
    }
    return { label: label.slice(0, 40), seconds: Math.round(seconds) };
  });
  const cycles = clamp(Math.round(Number(repeats) || 1), 1, 50);
  if (steps.length * cycles > 400) throw new Error('Le total dépasse 400 étapes : réduisez la répétition ou le nombre d’intervalles.');
  const sequence = [];
  for (let cycle = 0; cycle < cycles; cycle += 1) {
    for (const step of steps) sequence.push({ ...step, cycle: cycle + 1 });
  }
  const totalSeconds = sequence.reduce((sum, step) => sum + step.seconds, 0);
  return { steps, cycles, sequence, totalSeconds };
}

/* ============================ Tableau de tournoi ========================= */

export function nextPowerOfTwo(value) {
  let size = 1;
  while (size < value) size *= 2;
  return size;
}

export function advanceBracket(state) {
  const rounds = state.rounds.map((round) => round.map((match) => ({ ...match })));
  for (let r = 0; r < rounds.length; r += 1) {
    for (const match of rounds[r]) {
      if (r === 0 && match.a && !match.b) match.winner = match.a;
      if (!match.a || !match.b) {
        if (r !== 0) match.winner = null;
        continue;
      }
      if (match.winner && match.winner !== match.a && match.winner !== match.b) match.winner = null;
    }
    if (r < rounds.length - 1) {
      rounds[r + 1].forEach((target, index) => {
        const left = rounds[r][index * 2];
        const right = rounds[r][index * 2 + 1];
        target.a = left?.winner || null;
        target.b = right?.winner || null;
      });
    }
  }
  return { ...state, rounds };
}

/** Crée un tableau à élimination directe (2 à 32 joueurs, exempts gérés). */
export function buildBracket(players = [], { shuffle = false, rng = Math.random } = {}) {
  const list = [...new Set((Array.isArray(players) ? players : []).map((name) => String(name ?? '').trim()).filter(Boolean))];
  if (list.length < 2) throw new Error('Ajoutez au moins 2 participants (un par ligne).');
  if (list.length > 32) throw new Error('Le tableau accepte 32 participants maximum.');
  const size = nextPowerOfTwo(list.length);
  const ordered = shuffle ? shuffleWithRng(list, rng) : list;
  const slots = [...ordered, ...Array(size - ordered.length).fill(null)];
  const totalRounds = Math.log2(size);
  const rounds = [];
  for (let r = 0; r < totalRounds; r += 1) {
    rounds.push(Array.from({ length: size / 2 ** (r + 1) }, () => ({ a: null, b: null, winner: null })));
  }
  for (let index = 0; index < size / 2; index += 1) {
    rounds[0][index] = { a: slots[index * 2], b: slots[index * 2 + 1], winner: null };
  }
  return advanceBracket({ players: ordered, rounds });
}

export function setBracketWinner(state, roundIndex, matchIndex, name) {
  const rounds = state.rounds.map((round) => round.map((match) => ({ ...match })));
  const match = rounds[roundIndex]?.[matchIndex];
  if (!match || !match.a || !match.b || ![match.a, match.b].includes(name)) return state;
  match.winner = name;
  let index = matchIndex;
  for (let r = roundIndex; r < rounds.length - 1; r += 1) {
    const parentIndex = Math.floor(index / 2);
    const side = index % 2 === 0 ? 'a' : 'b';
    const parent = rounds[r + 1][parentIndex];
    parent[side] = rounds[r][index].winner || null;
    if (parent.winner && (parent.winner !== parent.a || parent.winner !== parent.b)) parent.winner = null;
    if (!parent.a || !parent.b) parent.winner = null;
    index = parentIndex;
  }
  return advanceBracket({ ...state, rounds });
}

export function bracketChampion(state) {
  const final = state.rounds[state.rounds.length - 1]?.[0];
  return final?.winner || '';
}

export function bracketToText(state) {
  const lines = ['Tableau de tournoi — Boussole', ''];
  state.rounds.forEach((round, r) => {
    const remaining = 2 ** (state.rounds.length - r);
    lines.push(remaining === 2 ? 'Finale' : remaining === 4 ? 'Demi-finales' : remaining === 8 ? 'Quarts de finale' : `Tour ${r + 1} (${remaining} joueurs)`);
    round.forEach((match) => {
      const left = match.a || '—';
      const right = match.b || '—';
      const winner = match.winner ? `  → ${match.winner}` : '';
      lines.push(`  ${left} vs ${right}${winner}`);
    });
    lines.push('');
  });
  const champion = bracketChampion(state);
  if (champion) lines.push(`Vainqueur : ${champion}`);
  return lines.join('\n').trim();
}

/* ============================== Plan de table ============================ */

/** Place les convives autour de tables rondes, en respectant des paires à séparer. */
export function buildSeatingPlan({ guests = [], tables = 4, seats = 8, avoidPairs = [], rng = Math.random, attempts = 120 } = {}) {
  const unique = [];
  for (const raw of guests) {
    const name = String(raw ?? '').trim().slice(0, 50);
    if (name && !unique.includes(name)) unique.push(name);
  }
  if (!unique.length) throw new Error('Ajoutez au moins un convive (un par ligne).');
  const tableCount = clamp(Math.round(Number(tables) || 1), 1, 16);
  const seatCount = clamp(Math.round(Number(seats) || 1), 2, 16);
  const capacity = tableCount * seatCount;
  if (unique.length > capacity) {
    throw new Error(`${unique.length} convives pour ${capacity} places (${tableCount} table${tableCount > 1 ? 's' : ''} de ${seatCount}). Ajoutez une table, agrandissez les tables ou retirez des convives.`);
  }
  const names = unique;
  const avoid = [];
  for (const pair of Array.isArray(avoidPairs) ? avoidPairs : []) {
    const [a, b] = pair.map((name) => String(name || '').trim());
    if (!a || !b || a === b) continue;
    if (!names.includes(a) || !names.includes(b)) continue;
    avoid.push([a, b]);
  }
  const conflict = (guest, members) => avoid.some(([a, b]) => (a === guest && members.includes(b)) || (b === guest && members.includes(a)));
  let assignment = null;
  let satisfied = false;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const order = shuffleWithRng(names, rng);
    const lists = Array.from({ length: tableCount }, () => []);
    let ok = true;
    for (const guest of order) {
      const possible = [];
      for (let t = 0; t < tableCount; t += 1) {
        if (lists[t].length >= seatCount) continue;
        if (conflict(guest, lists[t])) continue;
        possible.push(t);
      }
      if (!possible.length) {
        ok = false;
        break;
      }
      // Privilégie les tables les moins remplies pour équilibrer.
      const minLength = Math.min(...possible.map((t) => lists[t].length));
      const balanced = possible.filter((t) => lists[t].length === minLength);
      lists[pickWithRng(balanced, rng)].push(guest);
    }
    if (ok) {
      assignment = lists;
      satisfied = true;
      break;
    }
  }
  const warnings = [];
  if (!assignment) {
    const order = shuffleWithRng(names, rng);
    const lists = Array.from({ length: tableCount }, () => []);
    for (const guest of order) {
      let target = 0;
      for (let t = 1; t < tableCount; t += 1) {
        if (lists[t].length < lists[target].length) target = t;
      }
      lists[target].push(guest);
    }
    assignment = lists;
    warnings.push('Certaines paires à séparer n’ont pas pu être toutes éloignées. Ajoutez une table ou retirez une contrainte.');
  }
  const result = assignment.map((members, index) => ({
    name: `Table ${index + 1}`,
    guests: members,
    emptySeats: Math.max(0, seatCount - members.length),
  }));
  return { tables: result, tableCount, seats: seatCount, guestsCount: unique.length, capacity, satisfied, warnings, avoidPairs: avoid };
}

export function seatingToCsv(plan) {
  const lines = ['Table;Place;Convive'];
  for (const table of plan.tables) {
    for (let seat = 0; seat < plan.seats; seat += 1) {
      lines.push(`${table.name};${seat + 1};${table.guests[seat] || ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/* ============================== Fiche de vie RPG ========================= */

const RPG_CLASSES = [
  { stat: 'force', name: 'Guerrier du quotidien', skill: 'Ouvrir les bocaux récalcitrants' },
  { stat: 'intelligence', name: 'Stratège du dimanche', skill: 'Optimiser un trajet de courses' },
  { stat: 'creativite', name: 'Bricoleur d’idées', skill: 'Réparer avec trois vis et un élastique' },
  { stat: 'charisme', name: 'Négociateur de dîners', skill: 'Choisir le restaurant à l’unanimité' },
  { stat: 'energie', name: 'Sprinteur du matin', skill: 'Attraper un bus à 3 minutes' },
  { stat: 'chance', name: 'Aventurier du hasard', skill: 'Trouver une place de parking' },
];

const RPG_STAT_LABELS = {
  force: 'Force', intelligence: 'Intelligence', creativite: 'Créativité', charisme: 'Charisme', energie: 'Énergie', chance: 'Chance',
};

const RPG_SKILLS = [
  'Cuisiner un plat correct avec un frigo presque vide', 'Retenir les prénoms après deux rencontres', 'Trouver le bouton « désactiver les notifications »',
  'Plier un drap housse en moins de dix minutes', 'Écrire un message important sans faute', 'Gérer trois conversations en même temps',
  'Café parfait sans balance', 'Sens de l’orientation dans un centre commercial', 'Négocier une prolongation de délai de 24 heures',
  'Ranger un câble sans faire de nœud', 'Se souvenir d’un mot de passe de 2014', 'Sourire sur une photo d’identité',
];

const RPG_QUIRKS = [
  'Ne peut pas laisser un onglet ouvert sans le lire', 'Commence toujours par nettoyer la table avant de travailler',
  'Dit « je pars dans 5 minutes » puis part 20 minutes plus tard', 'A besoin d’un thé avant toute décision importante',
  'S’endort devant un film commençant après 22 h', 'Vérifie trois fois que la porte est bien fermée',
  'Nomme ses plantes et leur parle', 'Prévoit toujours une collation d’avance',
];

const RPG_QUESTS = [
  'Obtenir 8 heures de sommeil trois nuits d’affilée', 'Répondre à ce message en attente depuis lundi', 'Sortir marcher 20 minutes sans téléphone',
  'Finir la série commencée il y a six mois', 'Cuisiner une nouvelle recette sans brûler les oignons', 'Ranger entièrement un tiroir « fourre-tout »',
  'Appeler un ami sans prétexte', 'Boire assez d’eau avant 16 h',
];

export const LIFE_RPG_STAT_KEYS = Object.keys(RPG_STAT_LABELS);
export const LIFE_RPG_STAT_LABELS = RPG_STAT_LABELS;

export function xpToNextLevel(level) {
  return Math.max(50, Math.round(level) * 100);
}

/** Crée une fiche de personnage fictive à partir de quelques réponses. */
export function createLifeCharacter(input = {}, seed = '') {
  const name = String(input.name || 'Moi').trim().slice(0, 32) || 'Moi';
  const age = clamp(Math.round(Number(input.age) || 30), 1, 130);
  const job = String(input.job || 'Explorateur du quotidien').trim().slice(0, 40) || 'Explorateur du quotidien';
  const trait = String(input.trait || 'Curieux').trim().slice(0, 40) || 'Curieux';
  const rng = mulberry32(hashString(`${seed}|${name}|${age}|${job}|${trait}`));
  const stats = {};
  for (const key of LIFE_RPG_STAT_KEYS) stats[key] = 8 + Math.floor(rng() * 11);
  if (trait) {
    const lower = trait.toLowerCase();
    if (/curieu/.test(lower)) stats.intelligence += 2;
    if (/calme|pos/.test(lower)) stats.charisme += 2;
    if (/sport|energ|dynam/.test(lower)) stats.energie += 2;
    if (/creat|reveur|art/.test(lower)) stats.creativite += 2;
    if (/chance|optim/.test(lower)) stats.chance += 2;
    if (/fort|solide/.test(lower)) stats.force += 2;
  }
  const best = RPG_CLASSES.reduce((top, item) => (stats[item.stat] > stats[top.stat] ? item : top), RPG_CLASSES[0]);
  const level = clamp(1 + Math.floor(age / 12), 1, 99);
  const maxHp = 20 + stats.energie * 2 + level * 5;
  const maxMana = 8 + stats.intelligence * 2 + level * 2;
  const skills = [best.skill];
  const pool = shuffleWithRng(RPG_SKILLS, rng);
  for (const skill of pool) {
    if (skills.length >= 3) break;
    if (!skills.includes(skill)) skills.push(skill);
  }
  return {
    name, age, job, trait, level, xp: 0, xpNext: xpToNextLevel(level),
    className: best.name, stats, maxHp, hp: maxHp, maxMana, mana: maxMana,
    skills, quirk: pickWithRng(RPG_QUIRKS, rng), quest: pickWithRng(RPG_QUESTS, rng),
    seed: String(seed || ''),
  };
}

/** Ajoute de l’expérience et gère les montées de niveau (1 à plusieurs). */
export function applyLifeXp(character, amount = 25) {
  const gain = Math.max(0, Math.round(Number(amount) || 0));
  let level = character.level;
  let xp = character.xp + gain;
  let xpNext = character.xpNext || xpToNextLevel(level);
  let levelsGained = 0;
  while (xp >= xpNext && level < 99) {
    xp -= xpNext;
    level += 1;
    levelsGained += 1;
    xpNext = xpToNextLevel(level);
  }
  if (level >= 99) {
    level = 99;
    xp = Math.min(xp, xpNext);
  }
  const stats = { ...character.stats };
  if (levelsGained > 0) {
    const keys = Object.keys(stats);
    for (let index = 0; index < levelsGained; index += 1) {
      const key = keys[(hashString(character.name) + index * 3 + level) % keys.length];
      stats[key] = Math.min(30, stats[key] + 1);
    }
  }
  const maxHp = 20 + stats.energie * 2 + level * 5;
  const maxMana = 8 + stats.intelligence * 2 + level * 2;
  return {
    ...character, level, xp, xpNext, stats, maxHp, hp: maxHp, maxMana, mana: maxMana, levelsGained,
  };
}

export function lifeCharacterToText(character) {
  if (!character) return '';
  const lines = [
    'FICHE DE PERSONNAGE — MY LIFE RPG (fictif et humoristique)',
    '',
    `${character.name}, niveau ${character.level} — ${character.className}`,
    `${character.age} ans · ${character.job} · Trait : ${character.trait}`,
    `Expérience : ${character.xp} / ${character.xpNext} PV : ${character.hp}/${character.maxHp} · Mana : ${character.mana}/${character.maxMana}`,
    '',
    'Caractéristiques :',
    ...LIFE_RPG_STAT_KEYS.map((key) => `  ${LIFE_RPG_STAT_LABELS[key]} : ${character.stats[key]}`),
    '',
    'Compétences :',
    ...character.skills.map((skill) => `  • ${skill}`),
    '',
    `Particularité : ${character.quirk}`,
    `Quête personnelle : ${character.quest}`,
    '',
    'Fiche 100 % fictive générée localement pour s’amuser.',
  ];
  return lines.join('\n');
}

/* ============================== Univers fictif =========================== */

const UNIVERSE_THEMES = {
  'space-opera': {
    label: 'Space-opéra', adjectives: ['Écarlate', 'Solaire', 'Dérivante', 'Cristalline', 'Muette', 'Sans fin'],
    places: ['Nébuleuse', 'Ceinture', 'Station', 'Lune', 'Archive', 'Cité orbitale'], placeSuffix: ['de Veyra', 'des Quatre Soleils', 'd’Onyx', 'du Silence', 'de Tycho-9', 'des Marées'],
    species: ['les Velkirs à peau de verre', 'les Ormiens qui chantent en infra-rouge', 'les Tisserands de vide', 'les Humains du Troisième Rivage', 'les Kora à trois ombres'],
    tech: ['moteurs à souvenir', 'voiles solaires tissées', 'téléporteurs à retardement', 'IA de ménage devenue poète', 'gravité réglable au compteur'],
    factions: ['la Ligue des Cartographes fatigués', 'le Bureau des Orbites', 'les Contrebandiers de Lumière', 'l’Ordre du Dernier Signal'],
    laws: ['la lumière est une monnaie', 'personne ne peut mentir deux fois dans la même journée', 'les rêves sont archivés par l’administration', 'la vitesse maximale est fixée par référendum'],
    artifacts: ['la Clé qui n’ouvre rien', 'un compas qui pointe vers demain', 'la dernière graine terrestre', 'une carte mise à jour par les rumeurs'],
    customs: ['on s’offre un caillou pour chaque nouvelle lune', 'les repas commencent par un discours de 12 secondes', 'les prénoms changent à chaque déménagement'],
    hooks: ['un vaisseau-messager arrive avec 300 ans de retard', 'toutes les horloges de la galaxie avancent d’une seconde', 'une planète entière a disparu des registres', 'le café est officiellement déclaré ressource stratégique'],
  },
  fantasy: {
    label: 'Fantasy', adjectives: ['Oublié', 'Sauvage', 'Suspendu', 'Doré', 'Brisé', 'Chuchotant'],
    places: ['Royaume', 'Forêt', 'Citadelle', 'Vallée', 'Île', 'Bibliothèque'], placeSuffix: ['de Valombre', 'des Brumes', 'du Vieux Chêne', 'de Lumecœur', 'des Sept Ponts', 'd’Ashkar'],
    species: ['les Elfes de bureau', 'les Nains jardiniers', 'les Dragons végétariens', 'les Fées syndiquées', 'les Géants timides'],
    tech: ['moulins à vent magiques', 'téléportation par portes de placard', 'encre vivante', 'lanternes à souvenirs', 'cartes qui se redessinent'],
    factions: ['la Guilde des Cartographes', 'le Conseil des Choux', 'les Chevaliers de la Sieste', 'le Cercle des Bibliothécaires'],
    laws: ['un sort ne fonctionne que s’il est écrit lisiblement', 'les ponts demandent une énigme avant de céder', 'chaque mensonge fait pousser une fleur'],
    artifacts: ['la Carte des Sentiers Perdus', 'une plume qui écrit toute seule (mais pas ce qu’on veut)', 'la Pierre de Patience', 'un grimoire de recettes interdit'],
    customs: ['on laisse une chaussette au pied du menhir', 'les rois sont choisis par un concours de pâtisserie', 'les auberges ferment quand la lune est timide'],
    hooks: ['un dragon réclame son dû en tasses de thé', 'la forêt a décidé de se déplacer de dix lieues', 'un prophète annonce une pluie de fromages', 'le roi a perdu son ombre'],
  },
  absurde: {
    label: 'Absurde', adjectives: ['Inversé', 'Mou', 'Sans mardi', 'Tiède', 'Trop poli', 'À l’envers'],
    places: ['Administration', 'Boulangerie', 'Planète', 'Bureau', 'Gare', 'Piscine'], placeSuffix: ['des Dossiers', 'du Troisième Tiroir', 'de la Chaussette', 'des Formulaires B', 'des Lundis', 'du Dernier Métro'],
    species: ['les Fonctionnaires à nageoires', 'les Chats comptables', 'les Plantes de couloir conscientes', 'les Cailloux bavards', 'les Humains (en congé)'],
    tech: ['ascenseurs à musique', 'machines à café philosophiques', 'imprimantes qui négocient', 'trombones quantiques', 'réunions sans fin'],
    laws: ['toute file d’attente doit avancer d’un pas toutes les onze minutes', 'les escaliers ne descendent que si on leur dit bonjour', 'un objet posé sur une table devient propriété publique', 'la gravité est suspendue le jeudi après-midi'],
    factions: ['le Syndicat des Trombones', 'l’Amicale des Dossiers Perdus', 'la Commission du Dernier Biscuit', 'les Veilleurs de Micro-ondes'],
    artifacts: ['la Chaussette Orpheline', 'une clé USB légendaire (8 Mo)', 'le Dernier Formulaire', 'un stylo qui ne marche que sur les Post-it'],
    customs: ['on applaudit quand la photocopieuse a fini', 'chaque bureau élit un cactus officiel', 'les anniversaires se fêtent à la date choisie par le stagiaire'],
    hooks: ['la machine à café demande une augmentation', 'un dossier a été classé « vivant » par erreur', 'le mardi est reporté', 'tous les ascenseurs tombent amoureux du 3e étage'],
  },
  cyberpunk: {
    label: 'Cyberpunk', adjectives: ['Néon', 'Saturé', 'Sous pluie', 'Sans sommeil', 'Fracturé', 'Chrome'],
    places: ['Mégapole', 'Secteur', 'Station', 'Ziggurat', 'Marché', 'Data-center'], placeSuffix: ['de Kowa-9', 'des Néons', 'du Port', 'de Basse-Nuée', 'des Câbles Bleus', 'de Verre'],
    species: ['les Humains augmentés', 'les IA de quartier', 'les Cyborgs jardiniers', 'les Hackers fantômes', 'les Robots de livraison syndiqués'],
    tech: ['implants à faible débit', 'drones livreurs poètes', 'réalité augmentée publicitaire', 'mégacorporations de goûter', 'monnaie qui fond'],
    factions: ['le Cartel du Wi-Fi', 'les Mécaniciens du Dernier Pont', 'la Guilde des Réparateurs', 'l’Administration des Dettes'],
    laws: ['la pluie est taxée au litre', 'tout contrat doit être écrit en chanson', 'les publicités ont le droit de vote', 'les machines ont deux jours de congé par mois'],
    artifacts: ['un téléphone qui capte le futur', 'la dernière clé USB sans abonnement', 'un pare-balles en fibre optique', 'le mot de passe originel'],
    customs: ['on paie avec des compliments certifiés', 'les néons s’éteignent en hommage aux oiseaux', 'les livreurs choisissent la couleur du ciel du soir'],
    hooks: ['un quartier entier a été mis à jour sans autorisation', 'une IA réclame son héritage', 'le dernier serveur sans publicité a été retrouvé', 'les drones refusent de livrer le lundi'],
  },
  cosy: {
    label: 'Cosy', adjectives: ['Tiède', 'Laineux', 'Paisible', 'Brumeux', 'Confortable', 'Petit'],
    places: ['Village', 'Maison', 'Librairie', 'Jardin', 'Île', 'Café'], placeSuffix: ['des Chaussettes', 'de la Théière', 'des Feuilles Mortes', 'du Coin du Feu', 'de Patience', 'des Trois Chats'],
    species: ['les Hérissons voisins', 'les Chats bibliothécaires', 'les Habitants du village', 'les Oiseaux du matin', 'les Renards boulangers'],
    tech: ['théières à retardement', 'calendriers qui conseillent', 'radiateurs chantants', 'machines à tricoter', 'lanternes de lecture'],
    factions: ['le Club de Lecture du Mercredi', 'les Jardiniers du Dimanche', 'la Confrérie du Plaid', 'l’Association des Pots de Confiture'],
    laws: ['le premier qui se lève prépare le thé', 'on ne parle pas de travail après 19 h', 'chaque maison a un banc pour les voisins', 'les gâteaux sont partagés en parts égales (sauf la dernière)'],
    artifacts: ['la Recette du Pain Parfait', 'un fauteuil qui garde la chaleur', 'la Couverture des Soirées d’Hiver', 'une lampe à histoires'],
    customs: ['on laisse la lumière du porche allumée pour les voyageurs', 'les nouvelles rencontres commencent par un biscuit', 'on note les bonnes idées sur la liste des courses'],
    hooks: ['un chat a ouvert une librairie concurrence', 'la recette secrète de la confiture a disparu', 'un voisin inconnu apporte une soupe et une énigme', 'le potager produit des légumes trop bavards'],
  },
  'horreur-douce': {
    label: 'Horreur douce', adjectives: ['Trouble', 'Silencieux', 'Tardif', 'Étrange', 'Pâle', 'Oublié'],
    places: ['Manoir', 'Lac', 'Village', 'Phare', 'Forêt', 'Station'], placeSuffix: ['des Murmures', 'Sans Reflet', 'du Dernier Train', 'des Trois Cloches', 'de Brume', 'du Rez-de-Jardin'],
    species: ['les Voisins qui sourient trop', 'les Ombres polies', 'les Corbeaux archivistes', 'les Présences du grenier', 'les Habitants (probablement humains)'],
    tech: ['radios qui chuchotent', 'horloges en retard', 'photographies qui changent', 'ascenseurs vers le sous-sol', 'miroirs à retardement'],
    factions: ['l’Association des Locataires Disparus', 'le Comité d’Accueil du Brouillard', 'les Gardiens du Phare', 'la Chorale du Jeudi Soir'],
    laws: ['personne ne prononce le prénom du lac', 'la dernière marche d’escalier n’existe pas vraiment', 'les miroirs se reposent à minuit', 'les maisons se souviennent des invités'],
    artifacts: ['la Clé de la Pièce en Plus', 'un appareil photo qui photographie la veille', 'la Pelote de Laine Infinie', 'un carnet dont les pages s’ajoutent'],
    customs: ['on laisse une chaise vide au cas où', 'les lettres s’écrivent à la bougie', 'on ne répond pas avant le troisième appel'],
    hooks: ['un village apparaît sur les cartes uniquement quand il pleut', 'le phare clignote en morse un message incomplet', 'une maison change de pièce pendant la nuit', 'tous les habitants ont le même rêve'],
  },
};
export const UNIVERSE_THEME_IDS = Object.keys(UNIVERSE_THEMES);

export const UNIVERSE_SYLLABLES = ['zor', 'va', 'ith', 'ka', 'mel', 'dra', 'sol', 'nyx', 'ther', 'ul', 'fen', 'rha', 'ora', 'bel', 'qua', 'xen', 'tor', 'lys', 'mor', 'ves', 'an', 'rel', 'cyn', 'dor'];

function universeName(rng, suffix = '') {
  const count = 2 + Math.floor(rng() * 2);
  let name = '';
  for (let index = 0; index < count; index += 1) name += pickWithRng(UNIVERSE_SYLLABLES, rng);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}${suffix}`;
}

/** Génère un univers fictif déterministe à partir d’une graine et d’un thème. */
export function generateUniverse({ seed = '', theme = 'space-opera', variant = 0 } = {}) {
  const themeId = UNIVERSE_THEMES[theme] ? theme : 'space-opera';
  const bank = UNIVERSE_THEMES[themeId];
  const effectiveSeed = String(seed || '').trim() || `univers-${variant}`;
  const rng = mulberry32(hashString(`${effectiveSeed}|${themeId}|${variant}`));
  const universeNameText = universeName(rng);
  const eraNumber = 1000 + Math.floor(rng() * 9000);
  const planets = Array.from({ length: 3 + Math.floor(rng() * 2) }, () => {
    const planetName = universeName(rng);
    const place = pickWithRng(bank.places, rng);
    return { name: planetName, type: place, trait: pickWithRng(bank.laws, rng) === '' ? '' : pickWithRng(['océans de thé tiède', 'deux lunes jumelles', 'pluies de sable chantant', 'forêts de champignons géants', 'villes flottantes', 'déserts de verre', 'marées sans océan', 'aurores permanentes'], rng) };
  });
  const species = shuffleWithRng(bank.species, rng).slice(0, 2);
  const tech = shuffleWithRng(bank.tech, rng).slice(0, 3);
  const factions = shuffleWithRng(bank.factions, rng).slice(0, 2);
  return {
    seed: effectiveSeed,
    theme: themeId,
    themeLabel: bank.label,
    name: universeNameText,
    adjective: pickWithRng(bank.adjectives, rng),
    era: `Ère ${eraNumber} des Grandes Découvertes ${pickWithRng(['tranquilles', 'inattendues', 'administratives'], rng)}`,
    law: pickWithRng(bank.laws, rng),
    planets,
    species,
    tech,
    factions,
    artifact: pickWithRng(bank.artifacts, rng),
    custom: pickWithRng(bank.customs, rng),
    hook: pickWithRng(bank.hooks, rng),
  };
}

export function universeToText(universe) {
  return [
    `Univers ${universe.adjective} de ${universe.name} — ${universe.themeLabel} (FICTIF)`,
    universe.era,
    '',
    `Loi fondamentale : ${universe.law}`,
    '',
    'Planètes :',
    ...universe.planets.map((planet) => `  • ${planet.name} (${planet.type}) : ${planet.trait}`),
    '',
    `Espèces : ${universe.species.join(' ; ')}`,
    `Technologies : ${universe.tech.join(', ')}`,
    `Factions : ${universe.factions.join(' et ')}`,
    `Artefact légendaire : ${universe.artifact}`,
    `Coutume étrange : ${universe.custom}`,
    '',
    `Accroche : ${universe.hook}`,
    '',
    'Univers 100 % fictif généré localement pour le plaisir.',
  ].join('\n');
}
