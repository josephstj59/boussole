import {
  generatorTool, textTool, downloadBlob,
} from '../lib/toolkit.js';
import {
  icon, fmtFlex, escapeHtml, showToast, copyText,
} from '../lib/ui.js';
import {
  secureRandomInt, secureShuffle, parseISODate, toISODate, todayISO, addDateDuration, formatFrenchDate,
} from '../lib/calc.js';
import './outils.css';

/* ------------------------------ Dates aléatoires ------------------------- */

const datesAleatoires = generatorTool({
  id: 'dates-aleatoires',
  title: 'Dates aléatoires',
  category: 'Petits outils pratiques',
  icon: 'CalendarDays',
  accent: 'blue',
  description: 'Tirez une ou plusieurs dates au hasard entre deux bornes.',
  keywords: ['date', 'dates', 'aléatoire', 'hasard', 'tirage', 'générateur', 'calendrier'],
  resultLabel: 'Dates tirées',
  display: 'text',
  buttonLabel: 'Tirer des dates',
  fields: [
    { id: 'start', label: 'Date de début', type: 'date', default: todayISO() },
    { id: 'end', label: 'Date de fin', type: 'date', default: addDateDuration(todayISO(), 365, 'days') },
    { id: 'count', label: 'Nombre de dates', type: 'number', default: 5, min: 1, max: 30, integer: true, unit: 'dates' },
  ],
  note: 'Les dates sont tirées avec une source aléatoire cryptographique, sans doublon quand c’est possible.',
  generate(v) {
    const start = parseISODate(v.start);
    const end = parseISODate(v.end);
    const count = Math.max(1, Math.min(30, Math.round(Number(v.count) || 1)));
    if (!start || !end) return { value: '—', sub: 'Choisissez deux dates valides.' };
    const from = Math.min(start.getTime(), end.getTime());
    const to = Math.max(start.getTime(), end.getTime());
    const span = Math.floor((to - from) / 86400000) + 1;
    const picked = new Set();
    const max = Math.min(count, span);
    let guard = 0;
    while (picked.size < max && guard < max * 20) {
      picked.add(from + secureRandomInt(span) * 86400000);
      guard += 1;
    }
    const dates = [...picked].sort((a, b) => a - b).map((ms) => toISODate(new Date(ms)));
    return {
      value: dates.map((date, index) => `${index + 1}. ${formatFrenchDate(date, { weekday: true })}`).join('\n'),
      sub: `${dates.length} date${dates.length > 1 ? 's' : ''} entre le ${formatFrenchDate(v.start)} et le ${formatFrenchDate(v.end)}`,
      copy: dates.map((date) => formatFrenchDate(date, { weekday: true })).join('\n'),
    };
  },
});

/* ------------------------------ Couleurs aléatoires ---------------------- */

const couleursAleatoires = {
  id: 'couleurs-aleatoires',
  title: 'Couleurs aléatoires',
  category: 'Petits outils pratiques',
  icon: 'Palette',
  accent: 'red',
  description: 'Une palette fraîche à chaque clic, avec les codes prêts à copier.',
  keywords: ['couleur', 'couleurs', 'palette', 'aléatoire', 'hex', 'rgb', 'design', 'inspiration'],
  render() {
    return `
      <div class="palette-tool">
        <div class="palette-tool__bar">
          <div class="field">
            <label for="palette-count">Nombre de couleurs</label>
            <div class="control"><input class="input" id="palette-count" type="number" inputmode="numeric" min="2" max="12" step="1" value="5" /><span class="control__suffix">couleurs</span></div>
          </div>
          <button type="button" class="btn btn--ink" data-palette-generate>${icon('RefreshCw')}<span>Nouvelle palette</span></button>
          <button type="button" class="btn btn--ghost" data-palette-copy>${icon('Copy')}<span>Tout copier</span></button>
        </div>
        <div class="palette-grid" data-palette-grid aria-live="polite"></div>
        <div class="note">${icon('Info')}<p>Cliquez sur une couleur pour copier son code hexadécimal.</p></div>
      </div>`;
  },
  init(root) {
    const grid = root.querySelector('[data-palette-grid]');
    const countInput = root.querySelector('#palette-count');
    let colors = [];

    const hex = (value) => `#${value.toString(16).padStart(6, '0').toUpperCase()}`;
    const rgb = (value) => `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;

    function generate() {
      const count = Math.max(2, Math.min(12, Math.round(Number(countInput.value) || 5)));
      countInput.value = String(count);
      colors = Array.from({ length: count }, () => secureRandomInt(0xffffff));
      grid.innerHTML = colors.map((value) => `
        <button type="button" class="palette-swatch" data-hex="${hex(value)}" style="--swatch:${hex(value)}" aria-label="Copier la couleur ${hex(value)}">
          <span class="palette-swatch__color"></span>
          <span class="palette-swatch__code">${hex(value)}</span>
          <small>rgb(${rgb(value)})</small>
        </button>`).join('');
      grid.querySelectorAll('[data-hex]').forEach((button) => {
        button.addEventListener('click', () => copyText(button.dataset.hex));
      });
    }

    root.querySelector('[data-palette-generate]').addEventListener('click', generate);
    root.querySelector('[data-palette-copy]').addEventListener('click', () => copyText(colors.map(hex).join('\n')));
    countInput.addEventListener('change', generate);
    generate();
  },
};

/* -------------------------------- Mots aléatoires ------------------------ */

const MOTS = {
  quotidien: ['maison', 'café', 'matin', 'lumière', 'fenêtre', 'chemin', 'panier', 'horloge', 'jardin', 'cuisine', 'table', 'chaise', 'livre', 'stylo', 'cahier', 'musique', 'promenade', 'voisin', 'marché', 'dimanche'],
  nature: ['forêt', 'rivière', 'montagne', 'nuage', 'oiseau', 'feuille', 'océan', 'prairie', 'soleil', 'pluie', 'fleur', 'rocher', 'sentier', 'lac', 'vague', 'étoile', 'brume', 'arbre', 'sable', 'vent'],
  voyage: ['valise', 'billet', 'gare', 'avion', 'carte', 'hôtel', 'plage', 'musée', 'train', 'route', 'boussole', 'port', 'ville', 'voyage', 'bagage', 'escale', 'auberge', 'passage', 'découverte', 'retour'],
  cuisine: ['basilic', 'citron', 'tomate', 'farine', 'beurre', 'pomme', 'poivre', 'miel', 'soupe', 'four', 'recette', 'assiette', 'couteau', 'marché', 'vanille', 'chocolat', 'pain', 'fromage', 'herbe', 'épice'],
  positif: ['joie', 'calme', 'élan', 'sourire', 'lumière', 'douceur', 'courage', 'espoir', 'paix', 'fierté', 'amitié', 'soleil', 'pétillant', 'serein', 'libre', 'créatif', 'présent', 'confiance', 'éclat', 'envol'],
};

const motsAleatoires = generatorTool({
  id: 'mots-aleatoires',
  title: 'Mots aléatoires',
  category: 'Petits outils pratiques',
  icon: 'Type',
  accent: 'yellow',
  description: 'Des mots au hasard pour un jeu, un mot de passe mémorable ou une idée.',
  keywords: ['mot', 'mots', 'aléatoire', 'hasard', 'inspiration', 'jeu', 'générateur', 'vocabulaire'],
  resultLabel: 'Mots tirés',
  display: 'text',
  buttonLabel: 'Tirer des mots',
  fields: [
    { id: 'theme', label: 'Thème', type: 'select', default: 'quotidien', options: [{ value: 'quotidien', label: 'Quotidien' }, { value: 'nature', label: 'Nature' }, { value: 'voyage', label: 'Voyage' }, { value: 'cuisine', label: 'Cuisine' }, { value: 'positif', label: 'Positif' }], wide: true },
    { id: 'count', label: 'Nombre de mots', type: 'number', default: 8, min: 1, max: 30, integer: true, unit: 'mots' },
  ],
  generate(v) {
    const bank = MOTS[v.theme] || MOTS.quotidien;
    const count = Math.max(1, Math.min(30, Math.round(Number(v.count) || 1)));
    const words = secureShuffle(bank).slice(0, Math.min(count, bank.length));
    return {
      value: words.join(' · '),
      sub: `${words.length} mot${words.length > 1 ? 's' : ''} · thème ${v.theme}`,
      copy: words.join(' '),
    };
  },
});

/* ------------------------------- Lettres aléatoires ---------------------- */

const lettresAleatoires = generatorTool({
  id: 'lettres-aleatoires',
  title: 'Lettres aléatoires',
  category: 'Petits outils pratiques',
  icon: 'CaseUpper',
  accent: 'ink',
  description: 'Des lettres ou des syllabes au hasard pour vos jeux de mots.',
  keywords: ['lettre', 'lettres', 'syllabes', 'aléatoire', 'hasard', 'jeu', 'générateur'],
  resultLabel: 'Tirage',
  display: 'text',
  buttonLabel: 'Tirer',
  fields: [
    { id: 'type', label: 'Type de tirage', type: 'select', default: 'letters', options: [{ value: 'letters', label: 'Lettres' }, { value: 'syllables', label: 'Syllabes' }] },
    { id: 'count', label: 'Nombre', type: 'number', default: 8, min: 1, max: 40, integer: true },
    { id: 'upper', label: 'Tout en majuscules', type: 'checkbox', default: true },
  ],
  generate(v) {
    const count = Math.max(1, Math.min(40, Math.round(Number(v.count) || 1)));
    const consonants = 'BCDFGHJKLMNPRSTVWXZ';
    const vowels = 'AEIOUY';
    const syllables = ['BA', 'BE', 'BI', 'BO', 'BU', 'CA', 'CE', 'CI', 'CO', 'CU', 'DA', 'DE', 'DI', 'DO', 'DU', 'FA', 'FE', 'FI', 'FO', 'FU', 'GA', 'GE', 'GI', 'GO', 'GU', 'LA', 'LE', 'LI', 'LO', 'LU', 'MA', 'ME', 'MI', 'MO', 'MU', 'NA', 'NE', 'NI', 'NO', 'NU', 'PA', 'PE', 'PI', 'PO', 'PU', 'RA', 'RE', 'RI', 'RO', 'RU', 'SA', 'SE', 'SI', 'SO', 'SU', 'TA', 'TE', 'TI', 'TO', 'TU', 'VA', 'VE', 'VI', 'VO', 'VU'];
    let result;
    if (v.type === 'syllables') {
      result = Array.from({ length: count }, () => syllables[secureRandomInt(syllables.length)]).join(' · ');
    } else {
      result = Array.from({ length: count }, (_, index) => {
        const pool = index % 2 === 0 ? consonants : vowels;
        return pool[secureRandomInt(pool.length)];
      }).join(' ');
    }
    if (v.upper) result = result.toLocaleUpperCase('fr-FR');
    else result = result.toLocaleLowerCase('fr-FR');
    return {
      value: result,
      sub: `${count} ${v.type === 'syllables' ? 'syllabes' : 'lettres'} tirées au hasard`,
      copy: result,
    };
  },
});

/* ------------------------------- Sélecteur de liste ---------------------- */

const selecteurListe = {
  id: 'selecteur-liste',
  title: 'Sélecteur dans une liste',
  category: 'Petits outils pratiques',
  icon: 'Dices',
  accent: 'red',
  description: 'Une liste, un clic, un choix. Parfait quand personne n’arrive à décider.',
  keywords: ['sélecteur', 'liste', 'tirage', 'hasard', 'choix', 'décision', 'random'],
  render() {
    return `
      <div class="picker-tool">
        <div class="field">
          <label for="picker-list">Vos choix, un par ligne</label>
          <textarea class="textarea" id="picker-list" rows="7">Pizza
Sushi
Pâtes
Burger
Salade</textarea>
        </div>
        <div class="inline-actions">
          <button type="button" class="btn btn--ink" data-picker-run>${icon('Dices')}<span>Tirer au sort</span></button>
          <button type="button" class="btn btn--ghost" data-picker-copy>${icon('Copy')}<span>Copier le résultat</span></button>
        </div>
        <div class="picker-result" data-picker-result aria-live="polite">Le résultat apparaîtra ici.</div>
        <div class="picker-history" data-picker-history hidden></div>
      </div>`;
  },
  init(root) {
    const textarea = root.querySelector('#picker-list');
    const result = root.querySelector('[data-picker-result]');
    const historyEl = root.querySelector('[data-picker-history]');
    let current = '';
    let history = [];

    function run() {
      const choices = textarea.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (!choices.length) {
        showToast('Ajoutez au moins un choix.');
        return;
      }
      current = choices[secureRandomInt(choices.length)];
      result.textContent = current;
      result.classList.add('has-result');
      history.unshift(current);
      history = history.slice(0, 6);
      historyEl.hidden = false;
      historyEl.innerHTML = `<span>Derniers tirages :</span>${history.map((item) => `<span class="picker-history__item">${escapeHtml(item)}</span>`).join('')}`;
    }

    root.querySelector('[data-picker-run]').addEventListener('click', run);
    root.querySelector('[data-picker-copy]').addEventListener('click', () => {
      if (!current) {
        showToast('Tirez d’abord un résultat.');
        return;
      }
      copyText(current);
    });
    run();
  },
};

/* -------------------------------- Mélangeur ------------------------------ */

const melangeurListes = textTool({
  id: 'melangeur-listes',
  title: 'Mélangeur de listes',
  category: 'Petits outils pratiques',
  icon: 'Shuffle',
  accent: 'blue',
  description: 'Mélangez les lignes d’une liste sans perdre aucun élément.',
  keywords: ['mélanger', 'melanger', 'liste', 'lignes', 'hasard', 'shuffle', 'ordre'],
  inputLabel: 'Votre liste',
  defaultValue: 'Camille\nLouis\nInès\nNoah\nJade',
  actionLabel: 'Mélanger les lignes',
  outputLabel: 'Liste mélangée',
  downloadExt: '.txt',
  note: 'Chaque clic produit un nouvel ordre. Les lignes vides sont ignorées.',
  run(input) {
    const lines = String(input).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    return secureShuffle(lines).join('\n');
  },
});

/* --------------------------------- Trieur -------------------------------- */

const trieurListes = textTool({
  id: 'trieur-listes',
  title: 'Trieur de listes',
  category: 'Petits outils pratiques',
  icon: 'ArrowDownUp',
  accent: 'yellow',
  description: 'Triez des lignes par ordre alphabétique, numérique ou par longueur.',
  keywords: ['trier', 'trieur', 'liste', 'alphabétique', 'numérique', 'longueur', 'ordre'],
  inputLabel: 'Votre liste',
  defaultValue: 'zèbre\nÂne\nbanane\n10\n2',
  controls: [
    { id: 'mode', label: 'Ordre', type: 'select', default: 'az', options: [{ value: 'az', label: 'A → Z' }, { value: 'za', label: 'Z → A' }, { value: 'number', label: 'Numérique croissant' }, { value: 'length', label: 'Longueur croissante' }] },
  ],
  outputLabel: 'Liste triée',
  downloadExt: '.txt',
  run(input, values) {
    const lines = String(input).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
    if (values.mode === 'za') lines.sort((a, b) => collator.compare(b, a));
    else if (values.mode === 'number') lines.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
    else if (values.mode === 'length') lines.sort((a, b) => a.length - b.length || collator.compare(a, b));
    else lines.sort((a, b) => collator.compare(a, b));
    return lines.join('\n');
  },
});

/* ----------------------------- Suppression doublons ---------------------- */

const suppresseurDoublons = textTool({
  id: 'suppresseur-doublons',
  title: 'Suppresseur de doublons',
  category: 'Petits outils pratiques',
  icon: 'Eraser',
  accent: 'red',
  description: 'Nettoyez une liste en gardant une seule fois chaque ligne.',
  keywords: ['doublons', 'supprimer', 'liste', 'unique', 'nettoyer', 'lignes'],
  inputLabel: 'Votre liste',
  defaultValue: 'Pomme\nPoire\npomme\nBanane\nPoire',
  controls: [
    { id: 'ignoreCase', label: 'Ignorer les majuscules', type: 'checkbox', default: true },
    { id: 'trim', label: 'Ignorer les espaces autour', type: 'checkbox', default: true },
  ],
  outputLabel: 'Liste sans doublons',
  downloadExt: '.txt',
  run(input, values) {
    const rawLines = String(input).split(/\r?\n/);
    const seen = new Set();
    const kept = [];
    let removed = 0;
    for (const raw of rawLines) {
      const line = values.trim ? raw.trim() : raw;
      if (!line) continue;
      const key = values.ignoreCase ? line.toLocaleLowerCase('fr') : line;
      if (seen.has(key)) {
        removed += 1;
        continue;
      }
      seen.add(key);
      kept.push(line);
    }
    return {
      output: kept.join('\n'),
      note: `${removed} doublon${removed > 1 ? 's' : ''} retiré${removed > 1 ? 's' : ''} · ${kept.length} ligne${kept.length > 1 ? 's' : ''} conservée${kept.length > 1 ? 's' : ''}.`,
    };
  },
});

/* ------------------------------- Compteur d’éléments --------------------- */

const compteurElements = textTool({
  id: 'compteur-elements',
  title: 'Compteur d’éléments',
  category: 'Petits outils pratiques',
  icon: 'ListChecks',
  accent: 'ink',
  description: 'Comptez lignes, mots, caractères et éléments uniques d’un texte.',
  keywords: ['compter', 'compteur', 'lignes', 'mots', 'caractères', 'éléments', 'uniques', 'liste'],
  inputLabel: 'Votre texte ou liste',
  defaultValue: 'Pomme\nPoire\nPomme\nBanane',
  outputLabel: 'Résumé du comptage',
  run(input) {
    const text = String(input);
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const words = text.trim() ? text.trim().split(/\s+/).filter(Boolean) : [];
    const chars = Array.from(text).length;
    const uniqueLines = new Set(lines.map((line) => line.toLocaleLowerCase('fr'))).size;
    return {
      output: `Lignes : ${fmtFlex(lines.length, 0)}\nMots : ${fmtFlex(words.length, 0)}\nCaractères : ${fmtFlex(chars, 0)}\nLignes uniques : ${fmtFlex(uniqueLines, 0)}`,
      note: 'Les lignes vides ne sont pas comptées dans les lignes et les éléments uniques.',
    };
  },
});

/* ------------------------------ Générateur de tableaux ------------------- */

function parseDelimited(text, separator) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

const generateurTableaux = {
  id: 'generateur-tableaux',
  title: 'Générateur de tableaux',
  category: 'Petits outils pratiques',
  icon: 'FileSpreadsheet',
  accent: 'blue',
  description: 'Collez du CSV ou du TSV et obtenez un tableau HTML propre.',
  keywords: ['tableau', 'csv', 'tsv', 'html', 'générateur', 'données', 'colonnes'],
  render() {
    return `
      <div class="table-generator">
        <div class="field">
          <label for="table-source">Données CSV ou TSV</label>
          <textarea class="textarea" id="table-source" rows="7">Produit,Prix,Quantité
Café,4.50,2
Thé,3.20,1
Chocolat,2.80,3</textarea>
        </div>
        <div class="inline-actions">
          <div class="field">
            <label for="table-sep">Séparateur</label>
            <div class="select-wrap"><select class="select" id="table-sep"><option value="auto">Automatique</option><option value=",">Virgule</option><option value=";">Point-virgule</option><option value="tab">Tabulation</option></select>${icon('ChevronDown')}</div>
          </div>
          <button type="button" class="btn btn--ink" data-table-build>${icon('RefreshCw')}<span>Générer</span></button>
          <button type="button" class="btn btn--ghost" data-table-copy>${icon('Copy')}<span>Copier le HTML</span></button>
        </div>
        <div class="table-preview" data-table-preview aria-live="polite"></div>
      </div>`;
  },
  init(root) {
    const source = root.querySelector('#table-source');
    const sep = root.querySelector('#table-sep');
    const preview = root.querySelector('[data-table-preview]');
    let html = '';

    function build() {
      const text = source.value;
      let separator = sep.value;
      if (separator === 'auto') {
        const firstLine = text.split(/\r?\n/)[0] || '';
        separator = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
      } else if (separator === 'tab') {
        separator = '\t';
      }
      const rows = parseDelimited(text, separator);
      if (!rows.length) {
        preview.innerHTML = '<p class="tracker-empty">Collez des données pour générer un tableau.</p>';
        html = '';
        return;
      }
      const header = rows[0];
      const body = rows.slice(1);
      html = `<table class="data-table"><thead><tr>${header.map((cell) => `<th>${escapeHtml(cell.trim())}</th>`).join('')}</tr></thead><tbody>${body.map((row) => `<tr>${header.map((_, index) => `<td>${escapeHtml((row[index] || '').trim())}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      preview.innerHTML = `<div class="table-wrap">${html}</div>`;
    }

    root.querySelector('[data-table-build]').addEventListener('click', build);
    root.querySelector('[data-table-copy]').addEventListener('click', () => {
      if (!html) {
        showToast('Générez d’abord un tableau.');
        return;
      }
      copyText(html);
    });
    source.addEventListener('input', build);
    sep.addEventListener('change', build);
    build();
  },
};

/* ----------------------------- Tableaux comparatifs ---------------------- */

const tableauxComparatifs = {
  id: 'tableaux-comparatifs',
  title: 'Tableaux comparatifs',
  category: 'Petits outils pratiques',
  icon: 'LayoutGrid',
  accent: 'yellow',
  description: 'Comparez plusieurs options critère par critère, dans un tableau clair.',
  keywords: ['tableau', 'comparatif', 'comparer', 'options', 'critères', 'html', 'décision'],
  render() {
    return `
      <div class="comparison-tool">
        <div class="field">
          <label for="compare-options">Options, séparées par des virgules</label>
          <input class="input" id="compare-options" type="text" value="Option A, Option B, Option C" />
        </div>
        <div class="field">
          <label for="compare-criteria">Critères, un par ligne (Critère | valeur A | valeur B | …)</label>
          <textarea class="textarea" id="compare-criteria" rows="6">Prix | 10 € | 12 € | 9 €
Qualité | Bonne | Très bonne | Moyenne
Délai | 2 jours | 5 jours | 1 jour</textarea>
        </div>
        <div class="inline-actions">
          <button type="button" class="btn btn--ink" data-compare-build>${icon('RefreshCw')}<span>Générer</span></button>
          <button type="button" class="btn btn--ghost" data-compare-copy>${icon('Copy')}<span>Copier le HTML</span></button>
        </div>
        <div class="table-preview" data-compare-preview aria-live="polite"></div>
      </div>`;
  },
  init(root) {
    const optionsInput = root.querySelector('#compare-options');
    const criteriaInput = root.querySelector('#compare-criteria');
    const preview = root.querySelector('[data-compare-preview]');
    let html = '';

    function build() {
      const options = optionsInput.value.split(',').map((value) => value.trim()).filter(Boolean);
      const lines = criteriaInput.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (!options.length || !lines.length) {
        preview.innerHTML = '<p class="tracker-empty">Ajoutez des options et des critères.</p>';
        html = '';
        return;
      }
      const rows = lines.map((line) => line.split('|').map((cell) => cell.trim()));
      html = `<table class="data-table"><thead><tr><th>Critère</th>${options.map((option) => `<th>${escapeHtml(option)}</th>`).join('')}</tr></thead><tbody>${rows.map((cells) => `<tr><th>${escapeHtml(cells[0] || '')}</th>${options.map((_, index) => `<td>${escapeHtml(cells[index + 1] || '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      preview.innerHTML = `<div class="table-wrap">${html}</div>`;
    }

    root.querySelector('[data-compare-build]').addEventListener('click', build);
    root.querySelector('[data-compare-copy]').addEventListener('click', () => {
      if (!html) {
        showToast('Générez d’abord le tableau.');
        return;
      }
      copyText(html);
    });
    optionsInput.addEventListener('input', build);
    criteriaInput.addEventListener('input', build);
    build();
  },
};

/* ------------------------------- Cartes personnalisées ------------------- */

const cartesPersonnalisees = {
  id: 'cartes-personnalisees',
  title: 'Cartes personnalisées',
  category: 'Petits outils pratiques',
  icon: 'Sticker',
  accent: 'red',
  description: 'Créez une petite carte illustrée pour un anniversaire, un merci ou un clin d’œil.',
  keywords: ['carte', 'personnalisée', 'anniversaire', 'message', 'visuel', 'créer', 'télécharger'],
  render() {
    return `
      <div class="card-maker">
        <div class="tool-grid">
          <div class="tool-form">
            <div class="field">
              <label for="card-title">Titre</label>
              <input class="input" id="card-title" type="text" value="Joyeux anniversaire !" maxlength="60" />
            </div>
            <div class="field">
              <label for="card-message">Message</label>
              <textarea class="textarea" id="card-message" rows="3" maxlength="180">Que cette nouvelle année t’apporte de belles surprises.</textarea>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="card-color">Couleur de fond</label>
                <input class="input" id="card-color" type="color" value="#ffd02e" />
              </div>
              <div class="field">
                <label for="card-pattern">Motif</label>
                <div class="select-wrap"><select class="select" id="card-pattern"><option value="none">Aucun</option><option value="dots">Points</option><option value="stripes">Rayures</option><option value="waves">Vagues</option></select>${icon('ChevronDown')}</div>
              </div>
            </div>
            <button type="button" class="btn btn--ink btn--block" data-card-download>${icon('Download')}<span>Télécharger la carte PNG</span></button>
          </div>
          <aside class="result-card card-preview-card">
            <div class="result-head"><span class="result-label">Aperçu</span></div>
            <canvas class="card-preview" data-card-canvas width="600" height="400" aria-label="Aperçu de la carte personnalisée"></canvas>
          </aside>
        </div>
      </div>`;
  },
  init(root) {
    const canvas = root.querySelector('[data-card-canvas]');
    const ctx = canvas.getContext('2d');
    const titleInput = root.querySelector('#card-title');
    const messageInput = root.querySelector('#card-message');
    const colorInput = root.querySelector('#card-color');
    const patternInput = root.querySelector('#card-pattern');

    function wrapText(text, maxWidth) {
      const words = text.split(/\s+/);
      const lines = [];
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      return lines;
    }

    function draw() {
      const color = colorInput.value;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const pattern = patternInput.value;
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#111111';
      ctx.fillStyle = '#111111';
      if (pattern === 'dots') {
        for (let x = 20; x < canvas.width; x += 32) {
          for (let y = 20; y < canvas.height; y += 32) {
            ctx.beginPath();
            ctx.arc(x, y, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (pattern === 'stripes') {
        ctx.lineWidth = 8;
        for (let x = -canvas.height; x < canvas.width; x += 36) {
          ctx.beginPath();
          ctx.moveTo(x, canvas.height);
          ctx.lineTo(x + canvas.height, 0);
          ctx.stroke();
        }
      } else if (pattern === 'waves') {
        ctx.lineWidth = 4;
        for (let y = 30; y < canvas.height; y += 42) {
          ctx.beginPath();
          for (let x = 0; x <= canvas.width; x += 8) {
            const wave = Math.sin((x + y) / 38) * 10;
            if (x === 0) ctx.moveTo(x, y + wave);
            else ctx.lineTo(x, y + wave);
          }
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 42px "Fraunces Variable", Georgia, serif';
      const titleLines = wrapText(titleInput.value || 'Votre titre', 500);
      const titleStart = 160 - (titleLines.length - 1) * 26;
      titleLines.forEach((line, index) => ctx.fillText(line, canvas.width / 2, titleStart + index * 52));
      ctx.font = '500 22px "DM Sans Variable", system-ui, sans-serif';
      const messageLines = wrapText(messageInput.value || '', 470).slice(0, 4);
      messageLines.forEach((line, index) => ctx.fillText(line, canvas.width / 2, 265 + index * 32));
      ctx.font = '700 14px "DM Sans Variable", system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('Boussole', canvas.width - 24, canvas.height - 22);
    }

    [titleInput, messageInput, colorInput, patternInput].forEach((input) => {
      input.addEventListener('input', draw);
      input.addEventListener('change', draw);
    });
    root.querySelector('[data-card-download]').addEventListener('click', () => {
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('Impossible de créer l’image.');
          return;
        }
        downloadBlob('carte-personnalisee.png', blob);
        showToast('Carte téléchargée.');
      }, 'image/png');
    });
    draw();
  },
};

export const outilsPratiques = [
  datesAleatoires,
  couleursAleatoires,
  motsAleatoires,
  lettresAleatoires,
  selecteurListe,
  melangeurListes,
  trieurListes,
  suppresseurDoublons,
  compteurElements,
  generateurTableaux,
  tableauxComparatifs,
  cartesPersonnalisees,
];
