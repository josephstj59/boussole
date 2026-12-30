import {
  icon, escapeHtml, copyText, showToast,
} from '../lib/ui.js';
import { downloadBlob, downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs, canvasToBlob,
} from '../lib/lab-utils.js';
import {
  morseSchedule, parseIntervalSchedule, buildBracket, setBracketWinner,
  bracketChampion, bracketToText, buildSeatingPlan, seatingToCsv,
} from '../lib/daily-lab.js';
import { DEFAULT_PLAYERS, roundTitle } from './daily-lab-3.js';

const tournamentBracket = {
  id: 'tournament-bracket',
  title: 'Tournament Bracket Generator',
  category: 'Jeux et divertissement',
  icon: 'Trophy',
  accent: 'yellow',
  description: 'Créez un tableau de tournoi à élimination directe (2 à 32 participants, exempts gérés), cliquez les vainqueurs et suivez la progression jusqu’à la finale.',
  keywords: ['tournoi', 'tableau', 'bracket', 'élimination', 'vainqueur', 'champion', 'compétition', 'match', 'tournament bracket', 'challonge', 'coupe'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="tbr-players">Participants (un par ligne)</label>
            <textarea class="textarea" id="tbr-players" rows="7" spellcheck="false">${DEFAULT_PLAYERS}</textarea>
            <p class="hint">2 à 32 participants, doublons ignorés. Si le nombre n’est pas une puissance de 2, certains joueurs sont exemptés du premier tour.</p>
          </div>
          <label class="check lab-check"><input type="checkbox" id="tbr-shuffle" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Mélanger l’ordre des participants</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-tbr="generate">${icon('Trophy')}<span>Générer le tableau</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-tbr="copy" disabled>${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-tbr="download" disabled>${icon('Download')}<span>.txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-tbr="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-tbr="status" role="status" aria-live="polite">Saisissez les participants puis cliquez sur « Générer le tableau ».</p>
          <div class="note">${icon('Info')}<p>Cliquez sur le nom d’un participant pour le faire avancer au tour suivant. Un clic sur l’autre nom corrige le choix. Le tableau est conservé dans ce navigateur (stockage local) jusqu’à « Réinitialiser ».</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Tableau du tournoi</span><span class="result-badge" data-tbr="badge" hidden></span></div>
          <div class="lab-champion" data-tbr="champion" hidden></div>
          <div class="lab-bracket-wrap" data-tbr="wrap">
            <p class="hint" data-tbr="empty">Le tableau apparaîtra ici après la génération.</p>
            <div class="lab-bracket" data-tbr="bracket"></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-tbr="${name}"]`);
    const playersInput = root.querySelector('#tbr-players');
    const shuffleCheck = root.querySelector('#tbr-shuffle');
    const generateBtn = q('generate');
    const copyBtn = q('copy');
    const downloadBtn = q('download');
    const resetBtn = q('reset');
    const status = q('status');
    const bracketEl = q('bracket');
    const emptyEl = q('empty');
    const badge = q('badge');
    const championEl = q('champion');
    let state = null;

    function persist() {
      if (!state) return;
      savePrefs('tournament-bracket', {
        playersText: playersInput.value, shuffle: shuffleCheck.checked, state,
      });
    }
    function renderBracket() {
      if (!state) {
        bracketEl.innerHTML = '';
        emptyEl.hidden = false;
        badge.hidden = true;
        championEl.hidden = true;
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        return;
      }
      emptyEl.hidden = true;
      const champion = bracketChampion(state);
      badge.hidden = false;
      badge.textContent = champion ? 'Terminé' : `${state.players.length} participants`;
      championEl.hidden = !champion;
      championEl.innerHTML = champion
        ? `<span class="lab-champion__label">${icon('Trophy')} Vainqueur du tournoi</span><strong>${escapeHtml(champion)}</strong>`
        : '';
      bracketEl.innerHTML = state.rounds.map((round, r) => {
        const remaining = 2 ** (state.rounds.length - r);
        const matches = round.map((match, m) => {
          const side = (name, key) => {
            if (!name) return `<span class="lab-match__slot lab-match__slot--empty">En attente</span>`;
            const isWinner = match.winner === name;
            const clickable = Boolean(match.a && match.b);
            return `<button type="button" class="lab-match__slot${isWinner ? ' is-winner' : ''}${match.winner && !isWinner ? ' is-loser' : ''}" data-tbr-match="${r}" data-tbr-index="${m}" data-tbr-name="${escapeHtml(name)}" ${clickable ? '' : 'disabled'} title="${clickable ? 'Désigner le vainqueur' : 'En attente de l’adversaire'}">${escapeHtml(name)}${isWinner ? ` ${icon('Check')}` : ''}</button>`;
          };
          return `<div class="lab-match"><div class="lab-match__side">${side(match.a, 'a')}</div><div class="lab-match__side">${side(match.b, 'b')}</div></div>`;
        }).join('');
        return `<div class="lab-bracket__round"><h4 class="lab-bracket__title">${roundTitle(remaining)}</h4><div class="lab-bracket__matches">${matches}</div></div>`;
      }).join('');
      copyBtn.disabled = false;
      downloadBtn.disabled = false;
    }
    function generate(message, tone = 'success') {
      try {
        state = buildBracket(playersInput.value.split(/\r?\n/), { shuffle: shuffleCheck.checked });
        savePrefs('tournament-bracket', { playersText: playersInput.value, shuffle: shuffleCheck.checked, state });
        renderBracket();
        setStatus(status, message || `Tableau généré : ${state.players.length} participants, ${state.rounds.length} tour${state.rounds.length > 1 ? 's' : ''}. Cliquez sur les vainqueurs pour avancer.`, tone);
      } catch (error) {
        state = null;
        renderBracket();
        setStatus(status, error?.message || 'Impossible de créer le tableau.', 'error');
      }
    }
    generateBtn.addEventListener('click', () => generate());
    bracketEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-tbr-match]');
      if (!button || !state || button.disabled) return;
      const r = Number(button.dataset.tbrMatch);
      const m = Number(button.dataset.tbrIndex);
      const name = button.dataset.tbrName;
      const next = setBracketWinner(state, r, m, name);
      const previousChampion = bracketChampion(state);
      state = next;
      persist();
      renderBracket();
      const champion = bracketChampion(state);
      if (champion && champion !== previousChampion) {
        setStatus(status, `Finale terminée : ${champion} remporte le tournoi !`, 'success');
      } else if (champion) {
        setStatus(status, `${name} avance au tour suivant.`, 'success');
      } else {
        setStatus(status, `${name} est qualifié pour le tour suivant.`, 'success');
      }
    });
    copyBtn.addEventListener('click', () => {
      if (!state) return;
      copyText(bracketToText(state), copyBtn);
    });
    downloadBtn.addEventListener('click', () => {
      if (!state) return;
      downloadText('tableau-tournoi.txt', bracketToText(state));
      showToast('Tableau téléchargé');
    });
    resetBtn.addEventListener('click', () => {
      state = null;
      playersInput.value = DEFAULT_PLAYERS;
      shuffleCheck.checked = true;
      clearPrefs('tournament-bracket');
      renderBracket();
      setStatus(status, 'Tableau réinitialisé. Cliquez sur « Générer le tableau » pour recommencer.');
    });
    renderBracket();
    const saved = loadPrefs('tournament-bracket', null);
    if (saved && typeof saved === 'object' && saved.state && Array.isArray(saved.state.rounds) && Array.isArray(saved.state.players)) {
      const valid = saved.state.players.length >= 2 && saved.state.rounds.length >= 1 && saved.state.rounds.every((round) => Array.isArray(round));
      if (valid) {
        state = saved.state;
        if (typeof saved.playersText === 'string') playersInput.value = saved.playersText;
        if (typeof saved.shuffle === 'boolean') shuffleCheck.checked = saved.shuffle;
        renderBracket();
        setStatus(status, `Dernier tableau restauré (${state.players.length} participants).`);
      }
    }
  },
};

/* ==========================================================================
   6. Seating Plan Generator — plan de table
   ========================================================================== */

const DEFAULT_GUESTS = 'Alice\nBruno\nChloé\nDavid\nEmma\nFarid\nGaëlle\nHugo';
const DEFAULT_AVOID = 'Alice | Bruno';

function seatingText(plan) {
  const lines = ['Plan de table — Boussole', ''];
  plan.tables.forEach((table) => {
    lines.push(`${table.name} (${table.guests.length}/${plan.seats} places)`);
    if (table.guests.length) table.guests.forEach((guest, index) => lines.push(`  ${index + 1}. ${guest}`));
    else lines.push('  (table vide)');
    lines.push('');
  });
  if (plan.warnings.length) {
    lines.push('Remarques :');
    plan.warnings.forEach((warning) => lines.push(`  • ${warning}`));
  }
  return lines.join('\n').trim();
}

const seatingPlanGenerator = {
  id: 'seating-plan-generator',
  title: 'Seating Plan Generator',
  category: 'Organisation et productivité',
  icon: 'Users',
  accent: 'blue',
  description: 'Organisez un plan de table pour un mariage, un repas de famille ou un événement : convives, tables rondes, places et paires à séparer, avec export PNG et CSV.',
  keywords: ['plan de table', 'placement', 'mariage', 'repas', 'invités', 'tables', 'seating plan', 'organisation', 'événement', 'dîner', 'convives'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="stp-guests">Convives (un par ligne)</label>
            <textarea class="textarea" id="stp-guests" rows="6" spellcheck="false">${DEFAULT_GUESTS}</textarea>
            <p class="hint">Jusqu’à 16 tables × 16 places. Les noms en double sont fusionnés.</p>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="stp-tables">Nombre de tables</label>
              <div class="control"><input class="input" id="stp-tables" type="number" min="1" max="16" step="1" value="2" /><span class="control__suffix">tables</span></div>
            </div>
            <div class="field">
              <label for="stp-seats">Places par table</label>
              <div class="control"><input class="input" id="stp-seats" type="number" min="2" max="16" step="1" value="4" /><span class="control__suffix">places</span></div>
            </div>
          </div>
          <div class="field">
            <label for="stp-avoid">Paires à séparer (une par ligne : « Nom A | Nom B »)</label>
            <textarea class="textarea mono" id="stp-avoid" rows="2" spellcheck="false">${DEFAULT_AVOID}</textarea>
            <p class="hint">Les deux noms doivent figurer dans la liste des convives. Facultatif.</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-stp="generate">${icon('Users')}<span>Créer le plan</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-stp="copy" disabled>${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-stp="csv" disabled>${icon('Download')}<span>CSV</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-stp="png" disabled>${icon('Image')}<span>PNG</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-stp="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-stp="status" role="status" aria-live="polite">Renseignez les convives puis cliquez sur « Créer le plan ».</p>
          <div class="note">${icon('Info')}<p>Le placement est aléatoire à chaque génération : les tables sont équilibrées et les paires à séparer sont placées à des tables différentes quand c’est possible. Aucune donnée ne quitte votre appareil ; les réglages sont mémorisés localement.</p></div>
        </div>
        <aside class="result-card result-card--wide" aria-live="polite">
          <div class="result-head"><span class="result-label">Plan de table</span><span class="result-badge" data-stp="badge" hidden></span></div>
          <div class="img-placeholder" data-stp="empty">
            <span class="img-placeholder__icon">${icon('Users')}</span>
            <strong>Aucun plan pour l’instant</strong>
            <p>Indiquez les convives, le nombre de tables et les places, puis créez le plan.</p>
          </div>
          <div class="lab-seating" data-stp="plan" hidden></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-stp="${name}"]`);
    const guestsInput = root.querySelector('#stp-guests');
    const tablesInput = root.querySelector('#stp-tables');
    const seatsInput = root.querySelector('#stp-seats');
    const avoidInput = root.querySelector('#stp-avoid');
    const generateBtn = q('generate');
    const copyBtn = q('copy');
    const csvBtn = q('csv');
    const pngBtn = q('png');
    const resetBtn = q('reset');
    const status = q('status');
    const planEl = q('plan');
    const emptyEl = q('empty');
    const badge = q('badge');
    let plan = null;

    function renderPlan() {
      if (!plan) {
        planEl.hidden = true;
        planEl.innerHTML = '';
        emptyEl.hidden = false;
        badge.hidden = true;
        [copyBtn, csvBtn, pngBtn].forEach((button) => { button.disabled = true; });
        return;
      }
      emptyEl.hidden = true;
      planEl.hidden = false;
      badge.hidden = false;
      badge.textContent = `${plan.guestsCount} convives · ${plan.tableCount} table${plan.tableCount > 1 ? 's' : ''}`;
      planEl.innerHTML = plan.tables.map((table) => {
        const total = Math.max(plan.seats, table.guests.length);
        const seats = table.guests.map((guest, index) => {
          const angle = (-90 + (360 / total) * index) * (Math.PI / 180);
          const x = 50 + 43 * Math.cos(angle);
          const y = 50 + 43 * Math.sin(angle);
          return `<span class="lab-seat" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%" title="${escapeHtml(guest)}">${escapeHtml(guest)}</span>`;
        }).join('');
        return `<div class="lab-table"><div class="lab-table__round"><strong>${escapeHtml(table.name)}</strong><span>${table.guests.length}/${plan.seats} places</span></div>${seats}</div>`;
      }).join('');
      [copyBtn, csvBtn, pngBtn].forEach((button) => { button.disabled = false; });
    }
    function generate() {
      try {
        const avoidPairs = avoidInput.value.split(/\r?\n/).map((line) => line.split(/\s*[|;]\s*/).map((part) => part.trim()).filter(Boolean)).filter((pair) => pair.length >= 2);
        plan = buildSeatingPlan({
          guests: guestsInput.value.split(/\r?\n/),
          tables: Number(tablesInput.value) || 1,
          seats: Number(seatsInput.value) || 1,
          avoidPairs,
        });
        savePrefs('seating-plan', {
          guests: guestsInput.value, tables: tablesInput.value, seats: seatsInput.value, avoid: avoidInput.value,
        });
        renderPlan();
        const warning = plan.warnings.length ? ` ${plan.warnings.join(' ')}` : '';
        const avoided = plan.avoidPairs.length ? ` · ${plan.avoidPairs.length} paire${plan.avoidPairs.length > 1 ? 's' : ''} à séparer prise${plan.avoidPairs.length > 1 ? 's' : ''} en compte` : '';
        setStatus(status, `Plan créé : ${plan.guestsCount} convives répartis sur ${plan.tableCount} table${plan.tableCount > 1 ? 's' : ''} de ${plan.seats} places${avoided}.${warning}`, plan.warnings.length || !plan.satisfied ? 'error' : 'success');
      } catch (error) {
        plan = null;
        renderPlan();
        setStatus(status, error?.message || 'Impossible de créer le plan de table.', 'error');
      }
    }
    generateBtn.addEventListener('click', generate);
    copyBtn.addEventListener('click', () => {
      if (!plan) return;
      copyText(seatingText(plan), copyBtn);
    });
    csvBtn.addEventListener('click', () => {
      if (!plan) return;
      downloadText('plan-de-table.csv', seatingToCsv(plan), 'text/csv;charset=utf-8');
      showToast('Plan de table exporté en CSV');
    });
    pngBtn.addEventListener('click', async () => {
      if (!plan) return;
      pngBtn.disabled = true;
      try {
        const cols = Math.min(plan.tables.length, 3);
        const rows = Math.ceil(plan.tables.length / cols);
        const cell = 360;
        const margin = 40;
        const header = 86;
        const width = cols * cell + margin * 2;
        const height = rows * cell + margin * 2 + header;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f6f1e7';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#1c1b18';
        ctx.font = '700 30px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('Plan de table', margin, margin + 18);
        ctx.font = '400 16px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillStyle = '#6b6457';
        ctx.fillText(`${plan.guestsCount} convives · ${plan.tableCount} table${plan.tableCount > 1 ? 's' : ''} de ${plan.seats} places · Boussole`, margin, margin + 48);
        const tableSize = 250;
        plan.tables.forEach((table, index) => {
          const cx = margin + (index % cols) * cell + cell / 2;
          const cy = margin + header + Math.floor(index / cols) * cell + cell / 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 62, 0, Math.PI * 2);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#1c1b18';
          ctx.stroke();
          ctx.fillStyle = '#1c1b18';
          ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(table.name, cx, cy - 8);
          ctx.font = '400 13px system-ui, -apple-system, Segoe UI, sans-serif';
          ctx.fillStyle = '#6b6457';
          ctx.fillText(`${table.guests.length}/${plan.seats} places`, cx, cy + 14);
          const total = Math.max(plan.seats, table.guests.length);
          table.guests.forEach((guest, seat) => {
            const angle = (-90 + (360 / total) * seat) * (Math.PI / 180);
            const gx = cx + (tableSize / 2 - 22) * Math.cos(angle);
            const gy = cy + (tableSize / 2 - 22) * Math.sin(angle);
            const short = guest.length > 18 ? `${guest.slice(0, 17)}…` : guest;
            ctx.font = '600 14px system-ui, -apple-system, Segoe UI, sans-serif';
            const textWidth = ctx.measureText(short).width;
            const pillW = textWidth + 20;
            const pillH = 28;
            const px = Math.min(width - margin - 4 - pillW, Math.max(margin + 4, gx - pillW / 2));
            const py = Math.min(height - margin - 4 - pillH, Math.max(margin + header - 24, gy - pillH / 2));
            ctx.beginPath();
            const radius = 14;
            if (typeof ctx.roundRect === 'function') ctx.roundRect(px, py, pillW, pillH, radius);
            else ctx.rect(px, py, pillW, pillH);
            ctx.fillStyle = '#fffdf8';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#b9ae9a';
            ctx.stroke();
            ctx.fillStyle = '#1c1b18';
            ctx.fillText(short, px + pillW / 2, py + pillH / 2 + 1);
          });
        });
        const blob = await canvasToBlob(canvas, 'image/png');
        downloadBlob('plan-de-table.png', blob);
        showToast('Plan de table exporté en PNG');
        setStatus(status, `Image PNG téléchargée (${width} × ${height} px).${plan.warnings.length ? ` ${plan.warnings.join(' ')}` : ''}`, plan.warnings.length ? '' : 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Export PNG impossible dans ce navigateur.', 'error');
      } finally {
        pngBtn.disabled = !plan;
      }
    });
    resetBtn.addEventListener('click', () => {
      plan = null;
      guestsInput.value = DEFAULT_GUESTS;
      tablesInput.value = '2';
      seatsInput.value = '4';
      avoidInput.value = DEFAULT_AVOID;
      clearPrefs('seating-plan');
      renderPlan();
      setStatus(status, 'Plan de table réinitialisé.');
    });
    renderPlan();
    const saved = loadPrefs('seating-plan', null);
    if (saved && typeof saved === 'object') {
      if (typeof saved.guests === 'string') guestsInput.value = saved.guests;
      if (saved.tables !== undefined) tablesInput.value = String(saved.tables);
      if (saved.seats !== undefined) seatsInput.value = String(saved.seats);
      if (typeof saved.avoid === 'string') avoidInput.value = saved.avoid;
    }
  },
};

export const dailyLabTools4 = [
  tournamentBracket,
  seatingPlanGenerator,
];
