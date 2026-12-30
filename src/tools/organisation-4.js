import './organisation.css';
import {
  icon, num, fmtFlex, money, copyText, showToast, escapeHtml,
} from '../lib/ui.js';
import { calcTool, downloadText } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import { pad2, capitalize, readJSON, writeJSON, parseTime, formatMinutes } from './organisation.js';

const carnetNotes = trackerTool({
  id: 'carnet-notes',
  title: 'Carnet de notes',
  category: 'Organisation',
  icon: 'Library',
  accent: 'ink',
  description: 'Un carnet organisé par titres pour les listes, les comptes rendus et les projets.',
  keywords: ['carnet', 'notes', 'cahier', 'titre', 'compte rendu', 'idées', 'organisation'],
  mode: 'notes',
  titleLabel: 'Titre',
  inputLabel: 'Note',
  placeholder: 'Détails, idées, compte rendu…',
  addLabel: 'Ajouter au carnet',
  note: 'Les notes sont enregistrées dans ce navigateur. Aucun compte n’est nécessaire.',
});

/* ============================== Liste de courses ========================= */

const listeCourses = trackerTool({
  id: 'liste-courses',
  title: 'Liste de courses',
  category: 'Organisation',
  icon: 'ShoppingCart',
  accent: 'red',
  description: 'Une liste prête à l’emploi, à cocher dans le magasin et à réutiliser.',
  keywords: ['courses', 'supermarché', 'supermarche', 'liste', 'alimentation', 'acheter', 'magasin', 'checklist'],
  mode: 'tasks',
  inputLabel: 'Ajouter un article',
  placeholder: 'Ex. : bananes…',
  preset: ['Pain', 'Lait', 'Œufs', 'Pâtes', 'Tomates', 'Café', 'Beurre', 'Salade'],
  note: 'Cochez les articles au fur et à mesure, puis retirez les articles cochés en un clic.',
});

/* ================================ Export ================================= */

/* ================================ Chronomètre ============================ */

const formatChrono = (milliseconds) => {
  const totalCentis = Math.max(0, Math.floor(milliseconds / 10));
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return hours
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)},${pad2(centis)}`
    : `${pad2(minutes)}:${pad2(seconds)},${pad2(centis)}`;
};

const chronometre = {
  id: 'chronometre',
  title: 'Chronomètre',
  category: 'Organisation',
  icon: 'Timer',
  accent: 'blue',
  description: 'Chronométrez une activité, gardez des tours et repartez de zéro quand vous voulez.',
  keywords: ['chronomètre', 'chronometre', 'temps', 'durée', 'duree', 'tours', 'mesurer', 'minuteur'],
  render() {
    return `
      <div class="org-timer">
        <div class="org-timer__display" data-chrono-display aria-live="off">00:00,00</div>
        <p class="org-timer__hint">Précision au centième de seconde. Les tours sont gardés tant que la fenêtre reste ouverte, et peuvent être copiés ou exportés en texte.</p>
        <div class="org-timer__actions">
          <button type="button" class="btn btn--ink" data-chrono-toggle>${icon('Play')}<span>Démarrer</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-lap disabled>${icon('Plus')}<span>Tour</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-copy disabled>${icon('Copy')}<span>Copier les tours</span></button>
          <button type="button" class="btn btn--ghost" data-chrono-export disabled>${icon('Download')}<span>Exporter</span></button>
        </div>
        <div class="org-laps" data-chrono-laps aria-live="polite">
          <p class="org-laps__empty">Aucun tour pour l’instant.</p>
        </div>
      </div>`;
  },
  init(root) {
    const display = root.querySelector('[data-chrono-display]');
    const toggle = root.querySelector('[data-chrono-toggle]');
    const lapBtn = root.querySelector('[data-chrono-lap]');
    const resetBtn = root.querySelector('[data-chrono-reset]');
    const copyBtn = root.querySelector('[data-chrono-copy]');
    const exportBtn = root.querySelector('[data-chrono-export]');
    const lapsEl = root.querySelector('[data-chrono-laps]');
    let elapsed = 0;
    let startedAt = 0;
    let running = false;
    let raf = null;
    let laps = [];

    function paint() {
      display.textContent = formatChrono(elapsed + (running ? performance.now() - startedAt : 0));
    }

    function updateButtons() {
      toggle.innerHTML = running
        ? `${icon('Pause')}<span>Pause</span>`
        : `${icon('Play')}<span>${elapsed > 0 ? 'Reprendre' : 'Démarrer'}</span>`;
      lapBtn.disabled = !running && elapsed === 0;
      resetBtn.disabled = !running && elapsed === 0 && laps.length === 0;
      const noLaps = laps.length === 0;
      if (copyBtn) copyBtn.disabled = noLaps;
      if (exportBtn) exportBtn.disabled = noLaps;
    }

    function lapsText() {
      if (!laps.length) return '';
      const lines = [
        'Chronomètre — Boussole',
        `Temps total : ${formatChrono(laps[0].total)}`,
        '',
        `Tours (${laps.length}, du plus récent au plus ancien) :`,
        ...laps.map((lap, index) => `Tour ${laps.length - index} : ${formatChrono(lap.total)} (+ ${formatChrono(lap.split)})`),
      ];
      return lines.join('\n');
    }

    function renderLaps() {
      if (!laps.length) {
        lapsEl.innerHTML = '<p class="org-laps__empty">Aucun tour pour l’instant.</p>';
        return;
      }
      lapsEl.innerHTML = `<ol class="org-laps__list">${laps.map((lap, index) => `
        <li>
          <span>Tour ${laps.length - index}</span>
          <strong>${formatChrono(lap.total)}</strong>
          <small>+ ${formatChrono(lap.split)}</small>
        </li>`).join('')}</ol>`;
    }

    function loop() {
      paint();
      if (running) raf = requestAnimationFrame(loop);
    }

    function start() {
      if (running) return;
      startedAt = performance.now();
      running = true;
      updateButtons();
      raf = requestAnimationFrame(loop);
    }

    function pause() {
      if (!running) return;
      elapsed += performance.now() - startedAt;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      paint();
      updateButtons();
    }

    function reset() {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      running = false;
      elapsed = 0;
      laps = [];
      paint();
      renderLaps();
      updateButtons();
    }

    toggle.addEventListener('click', () => {
      if (running) pause();
      else start();
    });
    lapBtn.addEventListener('click', () => {
      const total = elapsed + (running ? performance.now() - startedAt : 0);
      const previous = laps[0]?.total || 0;
      laps.unshift({ total, split: total - previous });
      renderLaps();
      updateButtons();
    });
    resetBtn.addEventListener('click', reset);
    copyBtn?.addEventListener('click', () => {
      const text = lapsText();
      if (text) copyText(text, copyBtn);
    });
    exportBtn?.addEventListener('click', () => {
      const text = lapsText();
      if (!text) return;
      downloadText('chronometre-tours.txt', `${text}\n`);
      showToast('Tours du chronomètre exportés');
    });

    paint();
    updateButtons();
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  },
};

/* ================================= Pomodoro ============================== */

const pomodoro = {
  id: 'pomodoro',
  title: 'Pomodoro',
  category: 'Organisation',
  icon: 'Hourglass',
  accent: 'red',
  description: 'Travaillez par blocs de 25 minutes, puis offrez-vous une vraie pause de 5 minutes.',
  keywords: ['pomodoro', 'concentration', 'focus', 'minuteur', 'pause', 'productivité', 'productivite', 'travail'],
  render() {
    return `
      <div class="org-pomodoro">
        <div class="org-pomodoro__top">
          <span class="status-pill status-pill--red" data-pomo-phase>Concentration</span>
          <span class="hint" data-pomo-cycle>Session 1</span>
        </div>
        <div class="org-pomodoro__display" data-pomo-display aria-live="off">25:00</div>
        <div class="tracker-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Progression du pomodoro"><span data-pomo-bar style="width:0%"></span></div>
        <div class="org-timer__actions">
          <button type="button" class="btn btn--ink" data-pomo-toggle>${icon('Play')}<span>Démarrer</span></button>
          <button type="button" class="btn btn--ghost" data-pomo-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>
        </div>
        <p class="org-pomodoro__status" data-pomo-status aria-live="polite">Prêt pour 25 minutes de concentration.</p>
        <div class="org-pomodoro__settings">
          <div class="field">
            <label for="pomo-focus">Concentration</label>
            <div class="control"><input class="input" id="pomo-focus" data-pomo-focus type="number" inputmode="numeric" min="1" max="180" step="1" value="25" /><span class="control__suffix">min</span></div>
          </div>
          <div class="field">
            <label for="pomo-break">Pause</label>
            <div class="control"><input class="input" id="pomo-break" data-pomo-break type="number" inputmode="numeric" min="1" max="60" step="1" value="5" /><span class="control__suffix">min</span></div>
          </div>
          <label class="check org-pomodoro__sound">
            <input type="checkbox" data-pomo-sound checked />
            <span class="check__box">${icon('Check')}</span>
            <span>Jouer un son à la fin d’une phase</span>
          </label>
        </div>
        <div class="note">${icon('Info')}<p>Le changement de phase est automatique, mais la phase suivante attend que vous cliquiez sur « Démarrer ». Le minuteur tourne tant que cette fenêtre reste ouverte.</p></div>
      </div>`;
  },
  init(root) {
    const display = root.querySelector('[data-pomo-display]');
    const phaseEl = root.querySelector('[data-pomo-phase]');
    const cycleEl = root.querySelector('[data-pomo-cycle]');
    const bar = root.querySelector('[data-pomo-bar]');
    const progress = bar?.parentElement;
    const toggle = root.querySelector('[data-pomo-toggle]');
    const resetBtn = root.querySelector('[data-pomo-reset]');
    const statusEl = root.querySelector('[data-pomo-status]');
    const focusInput = root.querySelector('[data-pomo-focus]');
    const breakInput = root.querySelector('[data-pomo-break]');
    const soundInput = root.querySelector('[data-pomo-sound]');
    let focusMin = 25;
    let breakMin = 5;
    let phase = 'focus';
    let remainingMs = focusMin * 60000;
    let running = false;
    let endAt = 0;
    let interval = null;
    let audioCtx = null;
    let session = 1;

    const durationFor = (value) => (value === 'focus' ? focusMin : breakMin) * 60000;

    function paint() {
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      display.textContent = `${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`;
      phaseEl.textContent = phase === 'focus' ? 'Concentration' : 'Pause';
      phaseEl.className = `status-pill status-pill--${phase === 'focus' ? 'red' : 'blue'}`;
      cycleEl.textContent = `Session ${session}`;
      const total = durationFor(phase) || 1;
      const pct = Math.max(0, Math.min(100, ((total - remainingMs) / total) * 100));
      bar.style.width = `${pct}%`;
      progress?.setAttribute('aria-valuenow', String(Math.round(pct)));
      toggle.innerHTML = running
        ? `${icon('Pause')}<span>Pause</span>`
        : `${icon('Play')}<span>${remainingMs < durationFor(phase) && remainingMs > 0 ? 'Reprendre' : 'Démarrer'}</span>`;
    }

    function ensureAudio() {
      if (!soundInput.checked) return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
      } catch {
        audioCtx = null;
      }
    }

    function playBeep() {
      if (!soundInput.checked || !audioCtx) return;
      try {
        const now = audioCtx.currentTime;
        [0, 0.22, 0.44].forEach((offset) => {
          const oscillator = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.16);
          oscillator.connect(gain);
          gain.connect(audioCtx.destination);
          oscillator.start(now + offset);
          oscillator.stop(now + offset + 0.18);
        });
      } catch {
        /* Le son est un bonus : on ne bloque jamais le minuteur. */
      }
    }

    function stopTicker() {
      if (interval) clearInterval(interval);
      interval = null;
    }

    function start() {
      if (running) return;
      if (remainingMs <= 0) remainingMs = durationFor(phase);
      ensureAudio();
      running = true;
      endAt = performance.now() + remainingMs;
      stopTicker();
      interval = setInterval(tick, 200);
      paint();
    }

    function pause() {
      if (!running) return;
      remainingMs = Math.max(0, endAt - performance.now());
      running = false;
      stopTicker();
      paint();
    }

    function completePhase() {
      stopTicker();
      running = false;
      playBeep();
      const finished = phase;
      if (finished === 'focus') {
        session += 1;
        phase = 'break';
        remainingMs = durationFor('break');
        statusEl.textContent = 'Concentration terminée. La pause est prête : cliquez sur Démarrer.';
        showToast('Concentration terminée. Place à la pause !');
      } else {
        phase = 'focus';
        remainingMs = durationFor('focus');
        statusEl.textContent = 'Pause terminée. La prochaine concentration est prête.';
        showToast('Pause terminée. On reprend ?');
      }
      paint();
    }

    function tick() {
      remainingMs = Math.max(0, endAt - performance.now());
      if (remainingMs <= 0) completePhase();
      else paint();
    }

    function reset() {
      stopTicker();
      running = false;
      phase = 'focus';
      session = 1;
      remainingMs = durationFor('focus');
      statusEl.textContent = `Prêt pour ${focusMin} minutes de concentration.`;
      paint();
    }

    function readSettings() {
      const previousFocus = focusMin;
      const previousBreak = breakMin;
      const focus = Math.round(num(focusInput.value));
      const pauseValue = Math.round(num(breakInput.value));
      focusMin = Number.isFinite(focus) ? Math.max(1, Math.min(180, focus)) : 25;
      breakMin = Number.isFinite(pauseValue) ? Math.max(1, Math.min(60, pauseValue)) : 5;
      focusInput.value = String(focusMin);
      breakInput.value = String(breakMin);
      const changed = focusMin !== previousFocus || breakMin !== previousBreak;
      if (!running && changed) {
        remainingMs = durationFor(phase);
        statusEl.textContent = phase === 'focus'
          ? `Prêt pour ${focusMin} minutes de concentration.`
          : `Pause de ${breakMin} minutes prête.`;
      }
      paint();
    }

    toggle.addEventListener('click', () => {
      if (running) pause();
      else start();
    });
    resetBtn.addEventListener('click', reset);
    [focusInput, breakInput].forEach((input) => {
      input.addEventListener('change', readSettings);
      input.addEventListener('blur', readSettings);
    });
    soundInput.addEventListener('change', () => {
      if (soundInput.checked) ensureAudio();
    });

    paint();
    return () => {
      stopTicker();
      if (audioCtx) {
        try { audioCtx.close(); } catch { /* déjà fermé */ }
      }
    };
  },
};

/* ============================== Compte à rebours ========================= */

const toLocalInput = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const compteARebours = {
  id: 'compte-a-rebours',
  title: 'Compte à rebours',
  category: 'Organisation',
  icon: 'AlarmClock',
  accent: 'yellow',
  description: 'Comptez les jours, les heures et les secondes avant un événement important.',
  keywords: ['compte à rebours', 'compte a rebours', 'countdown', 'date', 'événement', 'evenement', 'départ', 'depart', 'attente'],
  render() {
    return `
      <div class="org-countdown">
        <div class="field">
          <label for="countdown-target">Date et heure cibles</label>
          <input class="input" id="countdown-target" data-countdown-target type="datetime-local" />
          <p class="hint">Choisissez une date future. Le compte à rebours se met à jour chaque seconde.</p>
        </div>
        <div class="org-countdown__grid" aria-live="off">
          <div><strong data-countdown-days>00</strong><span>Jours</span></div>
          <div><strong data-countdown-hours>00</strong><span>Heures</span></div>
          <div><strong data-countdown-minutes>00</strong><span>Minutes</span></div>
          <div><strong data-countdown-seconds>00</strong><span>Secondes</span></div>
        </div>
        <p class="org-countdown__status" data-countdown-status aria-live="polite"></p>
        <div class="note">${icon('Info')}<p>Le compte à rebours reste enregistré dans ce navigateur. Il reprend automatiquement à la réouverture.</p></div>
      </div>`;
  },
  init(root) {
    const KEY = 'boussole:org:compte-a-rebours:v1';
    const input = root.querySelector('[data-countdown-target]');
    const daysEl = root.querySelector('[data-countdown-days]');
    const hoursEl = root.querySelector('[data-countdown-hours]');
    const minutesEl = root.querySelector('[data-countdown-minutes]');
    const secondsEl = root.querySelector('[data-countdown-seconds]');
    const status = root.querySelector('[data-countdown-status]');
    const defaultTarget = new Date();
    defaultTarget.setDate(defaultTarget.getDate() + 7);
    defaultTarget.setHours(0, 0, 0, 0);
    let target = readJSON(KEY, toLocalInput(defaultTarget));
    if (typeof target !== 'string' || Number.isNaN(new Date(target).getTime())) target = toLocalInput(defaultTarget);
    input.value = target;
    let interval = null;

    function tick() {
      const targetMs = new Date(target).getTime();
      const diff = targetMs - Date.now();
      const safe = Math.max(0, diff);
      const totalSeconds = Math.floor(safe / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      daysEl.textContent = String(days).padStart(2, '0');
      hoursEl.textContent = pad2(hours);
      minutesEl.textContent = pad2(minutes);
      secondsEl.textContent = pad2(seconds);
      if (diff <= 0) {
        status.textContent = 'C’est le moment ! La date choisie est atteinte.';
      } else {
        const date = new Date(targetMs);
        status.textContent = `Rendez-vous le ${capitalize(new Intl.DateTimeFormat('fr-FR', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(date))}.`;
      }
    }

    function restart() {
      if (interval) clearInterval(interval);
      tick();
      interval = setInterval(tick, 1000);
    }

    input.addEventListener('change', () => {
      if (!input.value || Number.isNaN(new Date(input.value).getTime())) {
        status.textContent = 'Choisissez une date et une heure valides.';
        return;
      }
      target = input.value;
      writeJSON(KEY, target);
      restart();
    });

    restart();
    return () => clearInterval(interval);
  },
};

/* ============================== Temps de travail ========================= */

const tempsTravail = calcTool({
  id: 'temps-travail',
  title: 'Temps de travail',
  category: 'Organisation',
  icon: 'Clock',
  accent: 'blue',
  description: 'Calculez une durée de travail à partir des horaires et de la pause.',
  keywords: ['temps de travail', 'heures', 'durée', 'duree', 'pause', 'journée', 'journee', 'pointage', 'salaire'],
  fields: [
    { id: 'start', label: 'Heure de début', type: 'time', default: '09:00' },
    { id: 'end', label: 'Heure de fin', type: 'time', default: '17:00' },
    { id: 'pause', label: 'Pause', type: 'number', default: 60, min: 0, max: 720, step: 5, unit: 'min' },
  ],
  resultLabel: 'Temps travaillé',
  compute(values) {
    const start = parseTime(values.start);
    const end = parseTime(values.end);
    const pause = Number(values.pause);
    if (start === null || end === null || !Number.isFinite(pause) || pause < 0 || pause > 720) return null;
    let amplitude = end - start;
    const overnight = amplitude < 0;
    if (overnight) amplitude += 1440;
    const worked = Math.max(0, amplitude - pause);
    const decimal = worked / 60;
    return {
      label: 'Temps travaillé',
      value: formatMinutes(worked),
      sub: `${fmtFlex(decimal, 2)} heures décimales${overnight ? ' · horaires de nuit' : ''}`,
      rows: [
        ['Début', values.start],
        ['Fin', `${values.end}${overnight ? ' (le lendemain)' : ''}`],
        ['Amplitude horaire', formatMinutes(amplitude)],
        ['Pause', formatMinutes(pause)],
        ['Temps travaillé', formatMinutes(worked), true],
      ],
      copy: `Temps travaillé : ${formatMinutes(worked)} (${fmtFlex(decimal, 2)} heures décimales), de ${values.start} à ${values.end} avec ${formatMinutes(pause)} de pause.`,
    };
  },
  note: 'Si l’heure de fin est antérieure à l’heure de début, le calcul passe par minuit. La pause est déduite de l’amplitude horaire.',
});

/* =========================== Planning hebdomadaire ======================= */

export const organisationTools4 = [
  carnetNotes,
  listeCourses,
  chronometre,
  pomodoro,
  compteARebours,
  tempsTravail,
];
