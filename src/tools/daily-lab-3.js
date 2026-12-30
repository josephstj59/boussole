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
import { clock, clockMs } from './daily-lab.js';
import { DEFAULT_INTERVALS } from './daily-lab-2.js';

const intervalTimer = {
  id: 'interval-timer',
  title: 'Interval Timer',
  category: 'Temps, dates et calendriers',
  icon: 'Timer',
  accent: 'red',
  description: 'Minuteur d’intervalles personnalisable : décrivez vos étapes (effort, repos…), leur durée et le nombre de cycles, puis suivez le décompte avec signaux sonores.',
  keywords: ['minuteur', 'intervalle', 'interval timer', 'tabata', 'hiit', 'sport', 'training', 'répétitions', 'cycles', 'chronomètre', 'circuit'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="itv-schedule">Étapes (une par ligne : « Étiquette | secondes »)</label>
            <textarea class="textarea mono" id="itv-schedule" rows="5" spellcheck="false">${DEFAULT_INTERVALS}</textarea>
            <p class="hint">Exemple : « Effort | 30 », « Repos | 15 ». Une ligne sans étiquette comme « 20 » est aussi acceptée. 40 étapes maximum, 400 au total avec les cycles.</p>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="itv-cycles">Nombre de cycles</label>
              <div class="control"><input class="input" id="itv-cycles" type="number" min="1" max="50" step="1" value="3" /><span class="control__suffix">×</span></div>
            </div>
            <div class="field">
              <label for="itv-prep">Compte à rebours de départ</label>
              <div class="control"><input class="input" id="itv-prep" type="number" min="0" max="60" step="1" value="5" /><span class="control__suffix">s</span></div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="itv-sound" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Signaux sonores à chaque changement d’étape</span></label>
          <label class="check lab-check"><input type="checkbox" id="itv-vibrate" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Vibration si l’appareil la prend en charge</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-itv="start">${icon('Play')}<span>Démarrer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-itv="pause" disabled>${icon('Pause')}<span>Pause</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-itv="stop" disabled>${icon('Square')}<span>Arrêter</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-itv="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-itv="status" role="status" aria-live="polite">Réglez vos intervalles puis cliquez sur « Démarrer ». Les réglages sont mémorisés dans ce navigateur.</p>
          <div class="note">${icon('Info')}<p>Le minuteur fonctionne uniquement quand cet onglet est visible ; s’il est mis en arrière-plan, le décompte reprend à l’heure réelle au retour. Les signaux sonores sont générés localement (Web Audio), sans fichier ni envoi.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Minuteur</span><span class="result-badge" data-itv="badge" hidden></span></div>
          <div class="lab-timer">
            <span class="lab-timer__label" data-itv="phase">Prêt</span>
            <strong class="lab-timer__time" data-itv="time" aria-live="off">00:00</strong>
            <span class="lab-timer__next" data-itv="next"></span>
            <div class="lab-progress lab-progress--lg" data-itv="progress-wrap"><span data-itv="progress-bar" style="width:0%"></span></div>
          </div>
          <div class="img-stats" data-itv="stats"></div>
          <div class="lab-step-list" data-itv="steps"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-itv="${name}"]`);
    const scheduleInput = root.querySelector('#itv-schedule');
    const cyclesInput = root.querySelector('#itv-cycles');
    const prepInput = root.querySelector('#itv-prep');
    const soundCheck = root.querySelector('#itv-sound');
    const vibrateCheck = root.querySelector('#itv-vibrate');
    const startBtn = q('start');
    const pauseBtn = q('pause');
    const stopBtn = q('stop');
    const resetBtn = q('reset');
    const status = q('status');
    const phaseEl = q('phase');
    const timeEl = q('time');
    const nextEl = q('next');
    const badge = q('badge');
    const progressBar = q('progress-bar');
    const statsEl = q('stats');
    const stepsEl = q('steps');
    const tickMs = 100;
    let config = null; // { sequence, cycles, prep, totalSeconds, prepSeconds }
    let phases = [];
    let phaseIndex = 0;
    let phaseEndsAt = 0;
    let remainingMs = 0;
    let running = false;
    let paused = false;
    let ticker = 0;
    let audioCtx = null;

    function readConfig() {
      const parsed = parseIntervalSchedule(scheduleInput.value, Number(cyclesInput.value) || 1);
      const prep = clamp(Math.round(Number(prepInput.value) || 0), 0, 60);
      return { ...parsed, prep };
    }
    function preview(summaryMessage, tone = '') {
      if (running) return;
      try {
        config = readConfig();
        phases = [];
        if (config.prep > 0) phases.push({ label: 'Préparation', seconds: config.prep, cycle: 0, kind: 'prep' });
        for (const step of config.sequence) phases.push({ label: step.label, seconds: step.seconds, cycle: step.cycle, kind: 'step' });
        const total = phases.reduce((sum, phase) => sum + phase.seconds, 0);
        config.totalSeconds = total;
        phaseEl.textContent = 'Prêt';
        timeEl.textContent = clock(config.prep > 0 ? config.prep : config.sequence[0].seconds);
        badge.hidden = true;
        nextEl.textContent = config.prep > 0 ? 'Puis : ' + config.sequence[0].label : 'Première étape';
        progressBar.style.width = '0%';
        statsEl.innerHTML = [
          ['Durée totale', clock(total)],
          ['Étapes', `${config.sequence.length} (${config.steps.length} × ${config.cycles})`],
          ['Départ', config.prep > 0 ? `${config.prep} s de préparation` : 'Immédiat'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        stepsEl.innerHTML = config.steps.map((step, index) => `<span class="lab-chip"><strong>${index + 1}.</strong> ${escapeHtml(step.label)} · ${clock(step.seconds)}</span>`).join('');
        if (tone !== undefined) setStatus(status, summaryMessage ?? `Prêt : ${clock(total)} au total (${config.sequence.length} étapes).`, tone);
      } catch (error) {
        config = null;
        phases = [];
        phaseEl.textContent = 'Réglage à corriger';
        timeEl.textContent = '--:--';
        badge.hidden = true;
        nextEl.textContent = '';
        statsEl.innerHTML = '';
        stepsEl.innerHTML = '';
        setStatus(status, error?.message || 'Impossible de lire les intervalles.', 'error');
      }
    }
    const previewDebounced = (() => {
      let timer = 0;
      return () => { clearTimeout(timer); timer = setTimeout(() => { if (!running) preview(undefined, ''); }, 250); };
    })();
    function persistPrefs() {
      savePrefs('interval-timer', {
        schedule: scheduleInput.value, cycles: cyclesInput.value, prep: prepInput.value,
        sound: soundCheck.checked, vibrate: vibrateCheck.checked,
      });
    }
    function updateButtons() {
      startBtn.disabled = running;
      pauseBtn.disabled = !running;
      pauseBtn.innerHTML = `${icon(paused ? 'Play' : 'Pause')}<span>${paused ? 'Reprendre' : 'Pause'}</span>`;
      stopBtn.disabled = !running;
    }
    function ensureAudio() {
      if (!soundCheck.checked) return null;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        if (!audioCtx) audioCtx = new Ctx();
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        return audioCtx;
      } catch {
        return null;
      }
    }
    function beep(pattern = 'step') {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = pattern === 'finish' ? [[660, 0], [660, 0.18], [990, 0.36]] : pattern === 'start' ? [[520, 0]] : [[880, 0]];
      notes.forEach(([freq, offset]) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.16);
          osc.connect(gain).connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.18);
        } catch { /* audio indisponible */ }
      });
    }
    function vibrate(pattern) {
      if (!vibrateCheck.checked) return;
      try { navigator.vibrate?.(pattern); } catch { /* ignoré */ }
    }
    function closeAudio() {
      if (audioCtx) { try { audioCtx.close(); } catch { /* ignoré */ } audioCtx = null; }
    }
    function totalMs() {
      return phases.reduce((sum, phase) => sum + phase.seconds * 1000, 0);
    }
    function elapsedBefore(index) {
      let sum = 0;
      for (let i = 0; i < index; i += 1) sum += phases[i].seconds * 1000;
      return sum;
    }
    function refreshDisplay() {
      if (!phases.length) return;
      const phase = phases[phaseIndex];
      const left = paused ? remainingMs : Math.max(0, phaseEndsAt - performance.now());
      const cycle = phase.kind === 'prep' ? 'Départ' : `Cycle ${phase.cycle}/${config.cycles}`;
      phaseEl.textContent = phase.kind === 'prep' ? 'Préparation' : phase.label;
      timeEl.textContent = clockMs(left);
      badge.hidden = false;
      badge.textContent = cycle;
      const nextPhase = phases[phaseIndex + 1];
      nextEl.textContent = nextPhase ? `Ensuite : ${nextPhase.kind === 'prep' ? 'Préparation' : nextPhase.label} (${clock(nextPhase.seconds)})` : 'Dernière étape';
      const done = elapsedBefore(phaseIndex) + Math.min(phase.seconds * 1000, Math.max(0, phase.seconds * 1000 - left));
      progressBar.style.width = `${clamp((done / totalMs()) * 100, 0, 100)}%`;
    }
    function stopTicker() {
      clearInterval(ticker);
      ticker = 0;
    }
    function tick() {
      if (!running || paused) return;
      if (performance.now() >= phaseEndsAt) {
        if (phaseIndex >= phases.length - 1) {
          // Dernière étape terminée.
          progressBar.style.width = '100%';
          timeEl.textContent = '00:00';
          phaseEl.textContent = 'Terminé !';
          nextEl.textContent = `Total : ${clock(totalMs() / 1000)}`;
          running = false;
          paused = false;
          stopTicker();
          beep('finish');
          vibrate([200, 80, 200, 80, 320]);
          updateButtons();
          setStatus(status, `Minuteur terminé : ${phases.length} étape${phases.length > 1 ? 's' : ''} en ${clock(totalMs() / 1000)}.`, 'success');
          return;
        }
        phaseIndex += 1;
        remainingMs = phases[phaseIndex].seconds * 1000;
        phaseEndsAt = performance.now() + remainingMs;
        beep('step');
        vibrate([140, 60, 140]);
        setStatus(status, `${phases[phaseIndex].kind === 'prep' ? 'Préparation' : phases[phaseIndex].label} — ${clock(phases[phaseIndex].seconds)} (${phaseIndex + 1}/${phases.length}).`);
      }
      refreshDisplay();
    }
    function start() {
      if (running) return;
      try {
        config = readConfig();
      } catch (error) {
        setStatus(status, error?.message || 'Impossible de lire les intervalles.', 'error');
        return;
      }
      phases = [];
      if (config.prep > 0) phases.push({ label: 'Préparation', seconds: config.prep, cycle: 0, kind: 'prep' });
      for (const step of config.sequence) phases.push({ label: step.label, seconds: step.seconds, cycle: step.cycle, kind: 'step' });
      config.totalSeconds = phases.reduce((sum, phase) => sum + phase.seconds, 0);
      persistPrefs();
      ensureAudio();
      phaseIndex = 0;
      remainingMs = phases[0].seconds * 1000;
      phaseEndsAt = performance.now() + remainingMs;
      running = true;
      paused = false;
      updateButtons();
      beep('start');
      vibrate(100);
      const first = phases[0];
      setStatus(status, `C'est parti : ${first.kind === 'prep' ? 'préparation' : first.label} — ${clock(first.seconds)}.`);
      stopTicker();
      ticker = setInterval(tick, tickMs);
      refreshDisplay();
    }
    function pauseResume() {
      if (!running) return;
      if (!paused) {
        remainingMs = Math.max(0, phaseEndsAt - performance.now());
        paused = true;
        setStatus(status, 'Minuteur en pause. Cliquez sur « Reprendre » pour continuer.');
      } else {
        phaseEndsAt = performance.now() + remainingMs;
        paused = false;
        setStatus(status, 'Minuteur relancé.');
      }
      updateButtons();
      refreshDisplay();
    }
    function stop(message = 'Minuteur arrêté.', tone = '') {
      const wasRunning = running;
      running = false;
      paused = false;
      stopTicker();
      if (typeof navigator.vibrate === 'function' && vibrateCheck.checked) { try { navigator.vibrate(0); } catch { /* ignoré */ } }
      updateButtons();
      if (wasRunning || message) {
        phaseEl.textContent = 'Prêt';
        progressBar.style.width = '0%';
        if (phases.length) {
          badge.hidden = true;
          timeEl.textContent = clock(phases[0].seconds);
          nextEl.textContent = phases.length > 1 ? `Ensuite : ${phases[1].kind === 'prep' ? 'Préparation' : phases[1].label}` : '';
        }
        if (message) setStatus(status, message, tone);
      }
    }
    startBtn.addEventListener('click', start);
    pauseBtn.addEventListener('click', pauseResume);
    stopBtn.addEventListener('click', () => stop());
    [scheduleInput, cyclesInput, prepInput].forEach((el) => el.addEventListener('input', () => { if (!running) previewDebounced(); }));
    resetBtn.addEventListener('click', () => {
      running = false;
      paused = false;
      stopTicker();
      closeAudio();
      scheduleInput.value = DEFAULT_INTERVALS;
      cyclesInput.value = '3';
      prepInput.value = '5';
      soundCheck.checked = true;
      vibrateCheck.checked = true;
      clearPrefs('interval-timer');
      updateButtons();
      preview('Minuteur réinitialisé : 3 cycles de 2 min 30 s (plus 5 s de préparation).', 'success');
    });
    updateButtons();
    const saved = loadPrefs('interval-timer', null);
    if (saved && typeof saved === 'object') {
      if (typeof saved.schedule === 'string' && saved.schedule.trim()) scheduleInput.value = saved.schedule;
      if (saved.cycles !== undefined) cyclesInput.value = String(clamp(Math.round(Number(saved.cycles) || 1), 1, 50));
      if (saved.prep !== undefined) prepInput.value = String(clamp(Math.round(Number(saved.prep) || 0), 0, 60));
      if (typeof saved.sound === 'boolean') soundCheck.checked = saved.sound;
      if (typeof saved.vibrate === 'boolean') vibrateCheck.checked = saved.vibrate;
    }
    preview(undefined, '');
    return () => {
      running = false;
      paused = false;
      stopTicker();
      closeAudio();
      if (typeof navigator.vibrate === 'function') { try { navigator.vibrate(0); } catch { /* ignoré */ } }
    };
  },
};

/* ==========================================================================
   5. Tournament Bracket Generator — tableau de tournoi à élimination directe
   ========================================================================== */

export const DEFAULT_PLAYERS = 'Alice\nBruno\nChloé\nDavid\nEmma\nFarid';

export const roundTitle = (remaining) => {
  if (remaining === 2) return 'Finale';
  if (remaining === 4) return 'Demi-finales';
  if (remaining === 8) return 'Quarts de finale';
  if (remaining === 16) return 'Huitièmes de finale';
  return 'Premier tour';
};

export const dailyLabTools3 = [
  intervalTimer,
];
