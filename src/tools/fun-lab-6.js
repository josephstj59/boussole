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

const USELESS_QUIPS = [
  'La machine a remis l’interrupteur à l’arrêt. Comme prévu. Encore une victoire du néant.',
  'Interrupteur éteint. La machine est très fière de son inutilité totale.',
  'Vous avez allumé, elle a éteint. Le contrat est parfaitement respecté.',
  'Mission accomplie : absolument rien n’a avancé, mais avec beaucoup d’élégance.',
  'L’interrupteur est revenu à sa place. Le monde est sauvé (non).',
];

const uselessMachine = {
  id: 'useless-machine',
  title: 'Useless Machine',
  category: 'Jeux et divertissement',
  icon: 'Power',
  accent: 'ink',
  description: 'Allumez l’interrupteur : un petit bras sort de la boîte pour l’éteindre aussitôt. La machine la plus inutile du web, avec compteur d’interruptions et sons rigolos.',
  keywords: ['machine', 'inutile', 'interrupteur', 'useless machine', 'fun', 'bouton', 'interactive', 'absurde', 'humour', 'détente', 'robot'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-machine" data-machine="box" data-phase="off" data-switch="off">
            <div class="lab-machine__shadow" aria-hidden="true"></div>
            <div class="lab-machine__lid" aria-hidden="true"></div>
            <div class="lab-machine__slot" aria-hidden="true"></div>
            <div class="lab-machine__arm" aria-hidden="true"><span class="lab-machine__rod"></span><span class="lab-machine__hand">${icon('MousePointer2')}</span></div>
            <div class="lab-machine__body">
              <div class="lab-machine__plate"><span>USELESS</span><small>modèle 2000</small></div>
              <div class="lab-machine__led" aria-hidden="true"></div>
              <button type="button" class="lab-machine__switch" data-machine="switch" role="switch" aria-checked="false" aria-label="Interrupteur de la machine inutile">
                <span class="lab-machine__lever"></span>
              </button>
            </div>
            <div class="lab-machine__wood" aria-hidden="true"></div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-machine="toggle">${icon('Power')}<span>Allumer l’interrupteur</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-machine="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <label class="check lab-check"><input type="checkbox" id="umg-sound" checked data-machine="sound" /><span class="check__box">${icon('Check')}</span><span class="check__label">Petits sons rigolos (synthétisés localement)</span></label>
          <p class="plus-status" data-machine="status" role="status" aria-live="polite">Cliquez sur l’interrupteur ou sur le bouton : la machine s’occupera de tout éteindre.</p>
          <div class="note">${icon('Info')}<p><strong>Machine 100 % virtuelle et inutile :</strong> aucune valeur, aucun envoi, aucune conséquence. Vous pouvez aussi cliquer directement sur l’interrupteur de la boîte. Le compteur et le réglage du son sont conservés dans ce navigateur.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Rapport d’inutilité</span><span class="result-badge" data-machine="badge">0 interruption</span></div>
          <div class="lab-machine-stats">
            <div class="lab-machine-stat"><span>Interruptions réussies</span><strong data-machine="count">0</strong></div>
            <div class="lab-machine-stat"><span>Temps “perdu” (environ)</span><strong data-machine="time">0 s</strong></div>
            <div class="lab-machine-stat"><span>Utilité de la machine</span><strong>0 %</strong></div>
          </div>
          <div class="lab-machine-state" data-machine="state">État : interrupteur éteint, machine au repos.</div>
          <blockquote class="lab-quote" data-machine="quip">« Je suis prête à ne servir à rien. »</blockquote>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-machine="${name}"]`);
    const box = q('box');
    const switchBtn = q('switch');
    const toggleBtn = q('toggle');
    const resetBtn = q('reset');
    const soundCheck = q('sound');
    const status = q('status');
    const badge = q('badge');
    const countEl = q('count');
    const timeEl = q('time');
    const stateEl = q('state');
    const quipEl = q('quip');
    const timers = [];
    let busy = false;
    let count = 0;
    let audioCtx = null;
    let lastTimer = 0;

    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); lastTimer = ms; return id; };
    function clearTimers() { timers.forEach((id) => clearTimeout(id)); timers.length = 0; }
    function ensureAudio() {
      if (!soundCheck.checked) return null;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        if (!audioCtx) audioCtx = new Ctx();
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        return audioCtx;
      } catch { return null; }
    }
    function beep(kind) {
      const ctx = ensureAudio();
      if (!ctx) return;
      try {
        const now = ctx.currentTime;
        const notes = kind === 'on' ? [[420, 0.09, 0]] : kind === 'off' ? [[240, 0.12, 0]] : [[660, 0.14, 0], [880, 0.2, 0.12]];
        notes.forEach(([freq, duration, delay]) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = kind === 'done' ? 'triangle' : 'square';
          osc.frequency.setValueAtTime(freq, now + delay);
          if (kind === 'off') osc.frequency.exponentialRampToValueAtTime(140, now + delay + duration);
          gain.gain.setValueAtTime(0.0001, now + delay);
          gain.gain.exponentialRampToValueAtTime(kind === 'done' ? 0.07 : 0.045, now + delay + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
          osc.connect(gain).connect(ctx.destination);
          osc.start(now + delay);
          osc.stop(now + delay + duration + 0.03);
        });
      } catch { /* audio indisponible */ }
    }
    function setPhase(phase, switchOn) {
      box.dataset.phase = phase;
      box.dataset.switch = switchOn ? 'on' : 'off';
      switchBtn.setAttribute('aria-checked', switchOn ? 'true' : 'false');
    }
    function updateStats() {
      badge.textContent = `${count} interruption${count > 1 ? 's' : ''}`;
      countEl.textContent = String(count);
      timeEl.textContent = `${(count * 2).toLocaleString('fr-FR')} s`;
    }
    function persist() {
      savePrefs('useless-machine', { count, sound: soundCheck.checked });
    }
    function flipOn() {
      if (busy) {
        setStatus(status, 'La machine est déjà en train de travailler… laissez-la finir son œuvre inutile.');
        return;
      }
      busy = true;
      clearTimers();
      toggleBtn.disabled = true;
      setPhase('extend', true);
      beep('on');
      stateEl.textContent = 'État : interrupteur allumé… la machine réagit !';
      quipEl.textContent = '« Ah, on m’appelle ? J’arrive… pour tout éteindre. »';
      setStatus(status, 'Le couvercle s’ouvre et le bras sort…');
      later(() => {
        setPhase('press', false);
        beep('off');
        stateEl.textContent = 'État : le bras remet l’interrupteur à l’arrêt.';
      }, 560);
      later(() => {
        setPhase('retract', false);
        stateEl.textContent = 'État : le bras rentre dans la boîte.';
      }, 980);
      later(() => {
        setPhase('off', false);
        busy = false;
        count += 1;
        toggleBtn.disabled = false;
        updateStats();
        persist();
        beep('done');
        const quip = USELESS_QUIPS[(count - 1) % USELESS_QUIPS.length];
        quipEl.textContent = `« ${quip} »`;
        stateEl.textContent = 'État : interrupteur éteint, machine au repos (et fière de l’être).';
        setStatus(status, `Interruption n° ${count} : l’interrupteur a été remis à l’arrêt en un peu moins de 2 secondes. Utilité : toujours 0 %.`, 'success');
      }, 1560);
    }
    switchBtn.addEventListener('click', flipOn);
    toggleBtn.addEventListener('click', flipOn);
    soundCheck.addEventListener('change', persist);
    resetBtn.addEventListener('click', () => {
      clearTimers();
      busy = false;
      count = 0;
      toggleBtn.disabled = false;
      setPhase('off', false);
      soundCheck.checked = true;
      clearPrefs('useless-machine');
      updateStats();
      stateEl.textContent = 'État : interrupteur éteint, machine au repos.';
      quipEl.textContent = '« Je suis prête à ne servir à rien. »';
      setStatus(status, 'Machine réinitialisée : interrupteur éteint, compteur à zéro.');
    });
    const saved = loadPrefs('useless-machine', null);
    if (saved && typeof saved === 'object') {
      count = clamp(Math.round(Number(saved.count) || 0), 0, 99999);
      if (typeof saved.sound === 'boolean') soundCheck.checked = saved.sound;
    }
    setPhase('off', false);
    updateStats();
    return () => {
      clearTimers();
      if (audioCtx) { try { audioCtx.close(); } catch { /* ignoré */ } audioCtx = null; }
      void lastTimer;
    };
  },
};

export const funLabTools6 = [
  uselessMachine,
];
