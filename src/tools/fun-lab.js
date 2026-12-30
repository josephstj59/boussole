import {
  icon, escapeHtml, copyText, showToast,
} from '../lib/ui.js';
import { downloadBlob, downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs, canvasToBlob, safeBaseName,
} from '../lib/lab-utils.js';
import {
  LIFE_RPG_STAT_KEYS, LIFE_RPG_STAT_LABELS, createLifeCharacter, applyLifeXp, lifeCharacterToText,
  generateUniverse, universeToText,
} from '../lib/daily-lab.js';

const randomSeed = () => {
  try {
    if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
    if (globalThis.crypto?.getRandomValues) {
      const values = new Uint32Array(2);
      crypto.getRandomValues(values);
      return `${values[0].toString(36)}${values[1].toString(36)}`;
    }
  } catch { /* ignoré */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

export const loadImg = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Image illisible ou format non pris en charge par le navigateur.'));
  image.src = src;
});

export function wrapCanvasLines(ctx, text, maxWidth, maxLines = 6) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  return lines;
}

export function fitFontSize(ctx, text, { weight = '700', family = 'Georgia, serif', style = '', maxWidth, maxSize, minSize }) {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${style ? `${style} ` : ''}${weight} ${size}px ${family}`;
    if (ctx.measureText(String(text)).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

export function drawWrappedCenter(ctx, lines, cx, startY, lineHeight, maxLines = lines.length) {
  let y = startY;
  lines.slice(0, maxLines).forEach((line) => {
    ctx.fillText(line, cx, y);
    y += lineHeight;
  });
  return y;
}

export async function saveCanvasPng(canvas, filename) {
  const blob = await canvasToBlob(canvas, 'image/png');
  downloadBlob(filename, blob);
}

/* ==========================================================================
   1. My Life RPG — fiche de personnage (fictive et humoristique)
   ========================================================================== */

const RPG_DEFAULT = { name: 'Alex', age: 32, job: 'Explorateur du quotidien', trait: 'Curieux' };

const myLifeRpg = {
  id: 'my-life-rpg',
  title: 'My Life RPG',
  category: 'Jeux et divertissement',
  icon: 'Swords',
  accent: 'yellow',
  description: 'Transformez votre quotidien en fiche de personnage de jeu de rôle : classe, caractéristiques, compétences, quête personnelle et montée de niveau en gagnant de l’expérience.',
  keywords: ['rpg', 'jeu de rôle', 'fiche', 'personnage', 'niveau', 'xp', 'expérience', 'stats', 'quête', 'my life rpg', 'humour', 'fictif'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field">
              <label for="rpg-name">Prénom ou pseudo</label>
              <input class="input" id="rpg-name" type="text" maxlength="32" value="${RPG_DEFAULT.name}" autocomplete="off" data-rpg="name" />
            </div>
            <div class="field">
              <label for="rpg-age">Âge</label>
              <div class="control"><input class="input" id="rpg-age" type="number" min="1" max="130" step="1" value="${RPG_DEFAULT.age}" data-rpg="age" /><span class="control__suffix">ans</span></div>
            </div>
            <div class="field field--wide">
              <label for="rpg-job">Occupation (métier, études, passion…)</label>
              <input class="input" id="rpg-job" type="text" maxlength="40" value="${RPG_DEFAULT.job}" autocomplete="off" data-rpg="job" />
            </div>
            <div class="field field--wide">
              <label for="rpg-trait">Trait dominant</label>
              <input class="input" id="rpg-trait" type="text" maxlength="40" value="${RPG_DEFAULT.trait}" autocomplete="off" data-rpg="trait" />
              <p class="hint">Exemples : Curieux, Calme, Sportif, Créatif, Chanceux, Solide… Certains traits donnent un bonus de caractéristique.</p>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-rpg="forge">${icon('Swords')}<span>Forger ma fiche</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rpg="reroll">${icon('Shuffle')}<span>Nouvelle version</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rpg="copy" disabled>${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rpg="download" disabled>${icon('Download')}<span>.txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rpg="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-rpg="status" role="status" aria-live="polite">Renseignez vos informations puis forgez votre fiche.</p>
          <div class="note">${icon('Info')}<p><strong>Fiche 100 % fictive et humoristique :</strong> les statistiques sont tirées au hasard à partir de vos réponses, rien n’est évalué ni envoyé. La fiche est conservée dans ce navigateur pour que vous puissiez gagner de l’expérience plus tard.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Fiche de personnage</span><span class="result-badge" data-rpg="badge" hidden></span></div>
          <div class="img-placeholder" data-rpg="empty">
            <span class="img-placeholder__icon">${icon('Swords')}</span>
            <strong>Aucun personnage pour l’instant</strong>
            <p>Renseignez vos informations puis cliquez sur « Forger ma fiche ».</p>
          </div>
          <div data-rpg="sheet" hidden>
            <div class="lab-rpg-head">
              <div class="lab-rpg-avatar" data-rpg="avatar">${icon('Swords')}</div>
              <div>
                <h3 class="lab-rpg-name" data-rpg="char-name"></h3>
                <p class="lab-rpg-class" data-rpg="char-class"></p>
                <p class="hint" data-rpg="char-meta"></p>
              </div>
            </div>
            <div class="lab-rpg-vitals">
              <div class="lab-rpg-vital"><span>Points de vie</span><strong data-rpg="hp"></strong></div>
              <div class="lab-rpg-vital"><span>Mana</span><strong data-rpg="mana"></strong></div>
              <div class="lab-rpg-vital lab-rpg-vital--xp">
                <div class="field-label-row"><span>Expérience</span><span data-rpg="xp-text"></span></div>
                <div class="lab-progress"><span data-rpg="xp-bar" style="width:0%"></span></div>
              </div>
            </div>
            <h3 class="lab-subtitle">Caractéristiques</h3>
            <div class="lab-rpg-stats" data-rpg="stats"></div>
            <h3 class="lab-subtitle">Compétences</h3>
            <ul class="lab-rpg-list" data-rpg="skills"></ul>
            <div class="breakdown" data-rpg="details"></div>
            <div class="lab-rpg-xp">
              <label for="rpg-xp">Gagner de l’expérience (action du quotidien accomplie !)</label>
              <div class="inline-actions">
                <button type="button" class="btn btn--ghost btn--sm" data-rpg-xp="10">+10 XP</button>
                <button type="button" class="btn btn--ghost btn--sm" data-rpg-xp="25">+25 XP</button>
                <button type="button" class="btn btn--ghost btn--sm" data-rpg-xp="50">+50 XP</button>
                <div class="control" style="max-width:150px"><input class="input" id="rpg-xp" type="number" min="1" max="5000" step="5" value="25" /><span class="control__suffix">XP</span></div>
                <button type="button" class="btn btn--ink btn--sm" data-rpg="gain">Gagner</button>
              </div>
            </div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-rpg="${name}"]`);
    const get = (name) => root.querySelector(`[data-rpg="${name}"]`);
    const status = q('status');
    const empty = q('empty');
    const sheet = q('sheet');
    const badge = q('badge');
    let character = null;
    let seed = '';

    function readInputs() {
      const age = clamp(Math.round(Number(get('age').value) || 30), 1, 130);
      const name = get('name').value.trim().slice(0, 32) || 'Moi';
      const job = get('job').value.trim().slice(0, 40) || 'Explorateur du quotidien';
      const trait = get('trait').value.trim().slice(0, 40) || 'Curieux';
      return { name, age, job, trait };
    }
    function persist() {
      savePrefs('my-life-rpg', { character, seed, inputs: readInputs() });
    }
    function renderSheet() {
      if (!character) {
        sheet.hidden = true;
        empty.hidden = false;
        badge.hidden = true;
        q('copy').disabled = true;
        q('download').disabled = true;
        return;
      }
      empty.hidden = true;
      sheet.hidden = false;
      badge.hidden = false;
      badge.textContent = `Niveau ${character.level}`;
      q('copy').disabled = false;
      q('download').disabled = false;
      q('char-name').textContent = character.name;
      q('char-class').textContent = `${character.className} · Niveau ${character.level}`;
      q('char-meta').textContent = `${character.age} ans · ${character.job} · Trait : ${character.trait}`;
      q('hp').textContent = `${character.hp} / ${character.maxHp}`;
      q('mana').textContent = `${character.mana} / ${character.maxMana}`;
      q('xp-text').textContent = `${character.xp} / ${character.xpNext} XP`;
      q('xp-bar').style.width = `${clamp((character.xp / Math.max(1, character.xpNext)) * 100, 0, 100)}%`;
      q('stats').innerHTML = LIFE_RPG_STAT_KEYS.map((key) => {
        const value = character.stats[key];
        return `<div class="lab-rpg-stat"><div class="field-label-row"><span>${escapeHtml(LIFE_RPG_STAT_LABELS[key])}</span><strong>${value}<small>/30</small></strong></div><div class="lab-progress lab-progress--stat"><span style="width:${clamp((value / 30) * 100, 0, 100)}%"></span></div></div>`;
      }).join('');
      q('skills').innerHTML = character.skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('');
      q('details').innerHTML = [
        ['Particularité', character.quirk],
        ['Quête personnelle', character.quest],
        ['Prochaine montée de niveau', `${Math.max(0, character.xpNext - character.xp)} XP restants`],
      ].map(([label, value]) => `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span><small>${escapeHtml(value)}</small></div></div>`).join('');
    }
    function forge(customSeed) {
      const inputs = readInputs();
      seed = customSeed || randomSeed();
      character = createLifeCharacter(inputs, seed);
      renderSheet();
      persist();
      setStatus(status, `Fiche forgée : ${character.name}, ${character.className} de niveau ${character.level}. Gagnez de l’expérience pour progresser !`, 'success');
    }
    function gainXp(amount) {
      if (!character) { setStatus(status, 'Forgez d’abord une fiche de personnage.', 'error'); return; }
      const value = clamp(Math.round(Number(amount) || 0), 1, 5000);
      if (character.level >= 99) {
        setStatus(status, 'Niveau maximum atteint (99) : votre légende est déjà écrite.', '');
        return;
      }
      const before = character.level;
      const next = applyLifeXp(character, value);
      const level = character.level;
      character = { ...character, level: next.level, xp: next.xp, xpNext: next.xpNext, stats: next.stats, maxHp: next.maxHp, hp: next.hp, maxMana: next.maxMana, mana: next.mana };
      renderSheet();
      persist();
      const gained = character.level - before;
      if (gained > 0) setStatus(status, `Montée de niveau ! Vous passez au niveau ${character.level} (${gained} niveau${gained > 1 ? 'x' : ''} gagné${gained > 1 ? 's' : ''}). Une caractéristique a augmenté.`, 'success');
      else setStatus(status, `+${value} XP : ${character.xp} / ${character.xpNext} XP. Plus que ${character.xpNext - character.xp} XP avant le niveau ${character.level + 1}.`, 'success');
    }
    q('forge').addEventListener('click', () => forge());
    q('reroll').addEventListener('click', () => forge());
    q('gain').addEventListener('click', () => gainXp(Number(root.querySelector('#rpg-xp')?.value || 25)));
    root.querySelectorAll('[data-rpg-xp]').forEach((button) => button.addEventListener('click', () => gainXp(Number(button.dataset.rpgXp))));
    root.querySelector('#rpg-xp')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') gainXp(Number(event.target.value)); });
    q('copy').addEventListener('click', () => { if (character) copyText(lifeCharacterToText(character), q('copy')); });
    q('download').addEventListener('click', () => {
      if (!character) return;
      downloadText('fiche-my-life-rpg.txt', `${lifeCharacterToText(character)}\n`);
      showToast('Fiche de personnage téléchargée');
    });
    q('reset').addEventListener('click', () => {
      clearPrefs('my-life-rpg');
      get('name').value = RPG_DEFAULT.name;
      get('age').value = String(RPG_DEFAULT.age);
      get('job').value = RPG_DEFAULT.job;
      get('trait').value = RPG_DEFAULT.trait;
      character = null;
      seed = '';
      renderSheet();
      setStatus(status, 'Fiche réinitialisée. Renseignez vos informations puis forgez un nouveau personnage.');
    });

    const saved = loadPrefs('my-life-rpg', null);
    if (saved && typeof saved === 'object' && saved.character && saved.character.stats && Number.isFinite(Number(saved.character.level))) {
      character = saved.character;
      seed = String(saved.seed || '');
      if (saved.inputs && typeof saved.inputs === 'object') {
        if (typeof saved.inputs.name === 'string') get('name').value = saved.inputs.name;
        if (saved.inputs.age !== undefined) get('age').value = String(saved.inputs.age);
        if (typeof saved.inputs.job === 'string') get('job').value = saved.inputs.job;
        if (typeof saved.inputs.trait === 'string') get('trait').value = saved.inputs.trait;
      }
      renderSheet();
      setStatus(status, `Fiche restaurée : ${character.name}, niveau ${character.level}.`);
    } else {
      renderSheet();
    }
  },
};

/* ==========================================================================
   2. Useless Certificate Generator
   ========================================================================== */

export const CERT_THEMES = {
  parchemin: { label: 'Parchemin doré', bg: '#f7f0dc', ink: '#2c2416', accent: '#a9772a', soft: '#e6d7b8', muted: '#6f6045' },
  pastel: { label: 'Pastel rose', bg: '#fdf2f8', ink: '#3b1d33', accent: '#c0266d', soft: '#f7cfe2', muted: '#7c5069' },
  nuit: { label: 'Nuit étoilée', bg: '#141b2d', ink: '#f7f1de', accent: '#f2b84b', soft: '#26314a', muted: '#b9b3a1' },
};
export const CERT_PRESETS = [
  { title: 'Certificat officiel de patience légendaire', reason: 'Pour avoir attendu avec un calme olympien que l’imprimante veuille bien coopérer, et ce, sans un seul soupir audible.' },
  { title: 'Diplôme d’excellence en rangement de câbles', reason: 'Pour avoir dompté le tiroir « fourre-tout » et retrouvé le bon chargeur du premier coup, exploit salué par toute la maisonnée.' },
  { title: 'Attestation de maîtrise du bouton « snooze »', reason: 'Pour avoir reporté son réveil cinq fois de suite avec une régularité remarquable et un sens aigu de la négociation matinale.' },
  { title: 'Certificat de survie à une réunion inutile', reason: 'Pour avoir transformé une heure de « point d’étape » en e-mail de trois lignes, avec un professionnalisme exemplaire.' },
  { title: 'Prix Nobel du dernier biscuit partagé', reason: 'Pour avoir coupé le dernier biscuit en parts parfaitement égales, malgré une pression considérable et un chocolat fondant.' },
  { title: 'Médaille de la plante verte (presque) increvable', reason: 'Pour avoir arrosé, déplacé et encouragé une plante qui n’en demandait pas tant, avec un taux de survie honorable.' },
];
export const CERT_DEFAULT = {
  recipient: 'Camille Martin', title: CERT_PRESETS[0].title, reason: CERT_PRESETS[0].reason,
  signer: 'Le Comité très sérieux des Petites Victoires', theme: 'parchemin', showDate: true,
};

export const funLabTools = [
  myLifeRpg,
];
