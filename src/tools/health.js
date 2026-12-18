import {
  bmiResult, computeSleepTimes, dailyEnergy, ACTIVITY_LEVELS, clamp,
} from '../lib/calc.js';
import {
  icon, num, fmtFlex, segHTML, bindTabs, copyText, escapeHtml, optionsHTML,
  copyButton, breakdownRows,
} from '../lib/ui.js';

/* =================================== IMC ================================ */

const imc = {
  id: 'imc',
  title: 'Calculer son IMC',
  category: 'Santé & bien-être',
  icon: 'Gauge',
  accent: 'blue',
  description: 'Obtenez votre indice de masse corporelle et situez-le sur l’échelle.',
  keywords: ['imc', 'masse corporelle', 'poids', 'taille', 'santé', 'corpulence', 'maigreur', 'surpoids', 'obésité', 'calcul'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field">
              <label for="bmi-height">Taille</label>
              <div class="control"><input class="input" id="bmi-height" type="number" inputmode="decimal" value="170" min="100" max="250" step="0.5" /><span class="control__suffix">cm</span></div>
            </div>
            <div class="field">
              <label for="bmi-weight">Poids</label>
              <div class="control"><input class="input" id="bmi-weight" type="number" inputmode="decimal" value="68" min="20" max="400" step="0.1" /><span class="control__suffix">kg</span></div>
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>L’IMC est un repère pour les adultes de 18 à 65 ans. Il ne distingue pas muscles et masse grasse et ne pose pas de diagnostic : parlez-en à un professionnel de santé.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Votre IMC</span>${copyButton('bmi-copy')}</div>
          <div class="result-value" id="bmi-result">23,5</div>
          <div class="imc-status-row"><span class="status-pill status-pill--blue" id="bmi-category">Corpulence normale</span></div>
          <div class="imc-gauge" id="bmi-gauge">
            <div class="imc-gauge__bar" aria-hidden="true">
              <span class="imc-gauge__seg imc-gauge__seg--yellow" style="width:17.5%"></span>
              <span class="imc-gauge__seg imc-gauge__seg--blue" style="width:25%"></span>
              <span class="imc-gauge__seg imc-gauge__seg--yellow" style="width:19.2%"></span>
              <span class="imc-gauge__seg imc-gauge__seg--red" style="width:38.3%"></span>
            </div>
            <div class="imc-gauge__marker" id="bmi-marker" style="left:36.5%"><span id="bmi-marker-label">23,5</span></div>
            <div class="imc-gauge__ticks" aria-hidden="true"><span style="left:17.5%">18,5</span><span style="left:42.5%">25</span><span style="left:61.7%">30</span></div>
          </div>
          <div class="breakdown" id="bmi-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const heightInput = $('bmi-height');
    const weightInput = $('bmi-weight');
    const copyBtn = $('bmi-copy');
    const result = $('bmi-result');
    const category = $('bmi-category');
    const marker = $('bmi-marker');
    let copyValue = '';

    function refresh() {
      const height = num(heightInput.value);
      const weight = num(weightInput.value);
      const valid = Number.isFinite(height) && height >= 100 && height <= 250 && Number.isFinite(weight) && weight >= 20 && weight <= 400;
      if (!valid) {
        result.textContent = '—';
        category.textContent = '—';
        category.className = 'status-pill status-pill--ink';
        marker.hidden = true;
        $('bmi-breakdown').innerHTML = breakdownRows([['Poids de référence pour cette taille', '—'], ['Plage d’IMC normale', '18,5 à 24,9']]);
        copyBtn.disabled = true;
        return;
      }
      const info = bmiResult(weight, height);
      result.textContent = fmtFlex(info.bmi, 1);
      category.textContent = info.category;
      category.className = `status-pill status-pill--${info.tone}`;
      const pct = clamp(((info.bmi - 14) / (40 - 14)) * 100, 0, 100);
      marker.hidden = false;
      marker.style.left = `${pct}%`;
      $('bmi-marker-label').textContent = fmtFlex(info.bmi, 1);
      $('bmi-breakdown').innerHTML = breakdownRows([
        ['Poids de référence pour cette taille', `${fmtFlex(info.healthyMin, 1)} kg à ${fmtFlex(info.healthyMax, 1)} kg`],
        ['Plage d’IMC normale', '18,5 à 24,9'],
        ['Votre IMC', fmtFlex(info.bmi, 1), true],
      ]);
      copyValue = `IMC : ${fmtFlex(info.bmi, 1)} — ${info.category} (pour ${fmtFlex(weight, 1)} kg et ${fmtFlex(height, 1)} cm).`;
      copyBtn.disabled = false;
    }

    [heightInput, weightInput].forEach((el) => el.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ================================ Respiration =========================== */

const BREATH_DURATIONS = [
  { seconds: 60, label: '1 min' },
  { seconds: 180, label: '3 min' },
  { seconds: 300, label: '5 min' },
];
const BREATH_HALF_MS = 5000;

const respiration = {
  id: 'respiration',
  title: 'Cohérence cardiaque',
  category: 'Santé & bien-être',
  icon: 'Wind',
  accent: 'yellow',
  description: 'Respirez au rythme 5 secondes d’inspiration, 5 secondes d’expiration.',
  keywords: ['respiration', 'cohérence cardiaque', 'souffle', 'détente', 'stress', 'calme', 'relaxation', 'méditation', 'pause', 'bien-être'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <span class="field-label" id="breath-duration-label">Durée de la séance</span>
            <div class="pill-group" role="group" aria-labelledby="breath-duration-label">
              ${BREATH_DURATIONS.map(
                (d) =>
                  `<button type="button" class="pill${d.seconds === 180 ? ' is-active' : ''}" data-breath-duration="${d.seconds}" aria-pressed="${d.seconds === 180}">${d.label}</button>`,
              ).join('')}
            </div>
          </div>
          <div class="breath-steps">
            <div class="breath-step"><span>1</span><p><strong>Inspirez</strong> par le nez, tranquillement, pendant 5 secondes.</p></div>
            <div class="breath-step"><span>2</span><p><strong>Expirez</strong> par la bouche, sans forcer, pendant 5 secondes.</p></div>
            <div class="breath-step"><span>3</span><p><strong>Répétez</strong> au rythme de 6 respirations par minute.</p></div>
          </div>
          <div class="tool-actions">
            <button type="button" class="btn btn--ink" id="breath-toggle">${icon('Play')}<span>Commencer la séance</span></button>
            <button type="button" class="btn btn--ghost" id="breath-reset" disabled>${icon('RotateCcw')}<span>Arrêter</span></button>
          </div>
          <p class="hint">Installez-vous confortablement, le dos droit et les épaules détendues. Arrêtez si vous ressentez une gêne.</p>
        </div>
        <aside class="result-card breath-card">
          <div class="result-head"><span class="result-label">Votre guide de respiration</span><span class="result-badge">5 s / 5 s</span></div>
          <div class="breath-stage">
            <div class="breath-orb-wrap">
              <span class="breath-halo breath-halo--one" aria-hidden="true"></span>
              <span class="breath-halo breath-halo--two" aria-hidden="true"></span>
              <div class="breath-orb" id="breath-orb">
                <span class="breath-phase" id="breath-phase">Prêt ?</span>
                <small class="breath-count" id="breath-count">5</small>
              </div>
            </div>
            <div class="breath-meta">
              <span id="breath-cycle">0 / 18 cycles</span>
              <span id="breath-remaining">3:00 restantes</span>
            </div>
            <div class="breath-progress" aria-hidden="true"><span id="breath-progress" style="width:0%"></span></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const orb = $('breath-orb');
    const phaseEl = $('breath-phase');
    const countEl = $('breath-count');
    const cycleEl = $('breath-cycle');
    const remainingEl = $('breath-remaining');
    const progressEl = $('breath-progress');
    const toggleBtn = $('breath-toggle');
    const resetBtn = $('breath-reset');
    const durationBtns = [...root.querySelectorAll('[data-breath-duration]')];
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let durationSec = 180;
    let state = 'idle';
    let accumulatedMs = 0;
    let startedAt = 0;
    let rafId = null;
    let lastPhaseKey = '';
    let lastTickSecond = -1;
    let lastDisplaySecond = -1;

    const totalMs = () => durationSec * 1000;
    const totalCycles = () => Math.round(totalMs() / (BREATH_HALF_MS * 2));

    function formatClock(ms) {
      const secs = Math.max(0, Math.ceil(ms / 1000));
      return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    }

    function setButton(iconName, label) {
      toggleBtn.innerHTML = `${icon(iconName)}<span>${label}</span>`;
    }

    function paintDurationButtons() {
      durationBtns.forEach((btn) => {
        const active = Number(btn.dataset.breathDuration) === durationSec;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    function paintProgress(elapsedMs) {
      const total = totalMs();
      const clamped = clamp(elapsedMs, 0, total);
      progressEl.style.width = `${(clamped / total) * 100}%`;
      const remaining = Math.max(0, total - clamped);
      remainingEl.textContent = remaining <= 0 ? 'Séance terminée' : `${formatClock(remaining)} restante${Math.ceil(remaining / 1000) > 1 ? 's' : ''}`;
      if (state === 'done') {
        cycleEl.textContent = `${totalCycles()} / ${totalCycles()} cycles`;
      } else {
        const cycle = Math.min(totalCycles(), Math.floor(clamped / (BREATH_HALF_MS * 2)) + (state === 'idle' ? 0 : 1));
        cycleEl.textContent = `${cycle} / ${totalCycles()} cycles`;
      }
    }

    function paintOrbScale(scale) {
      orb.style.transform = `scale(${scale.toFixed(4)})`;
    }

    function paintIdle() {
      cancelAnimationFrame(rafId);
      rafId = null;
      state = 'idle';
      accumulatedMs = 0;
      startedAt = 0;
      lastPhaseKey = '';
      orb.classList.remove('is-done', 'is-paused');
      orb.style.transition = 'transform 600ms cubic-bezier(0.22, 1, 0.36, 1)';
      paintOrbScale(reduceMotion ? 0.96 : 0.78);
      window.setTimeout(() => {
        if (state === 'idle') orb.style.transition = '';
      }, 650);
      phaseEl.textContent = 'Prêt ?';
      countEl.textContent = '5';
      countEl.hidden = false;
      cycleEl.textContent = `0 / ${totalCycles()} cycles`;
      remainingEl.textContent = `${formatClock(totalMs())} restantes`;
      progressEl.style.width = '0%';
      setButton('Play', 'Commencer la séance');
      resetBtn.disabled = true;
      paintDurationButtons();
    }

    function finishSession() {
      cancelAnimationFrame(rafId);
      rafId = null;
      state = 'done';
      accumulatedMs = totalMs();
      lastPhaseKey = '';
      orb.style.transition = 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)';
      orb.classList.add('is-done');
      orb.classList.remove('is-paused');
      paintOrbScale(reduceMotion ? 1 : 0.94);
      phaseEl.textContent = 'Bravo !';
      countEl.hidden = true;
      paintProgress(totalMs());
      setButton('RotateCcw', 'Refaire une séance');
      resetBtn.disabled = false;
    }

    function frame(now) {
      if (state !== 'running') return;
      const elapsed = accumulatedMs + (now - startedAt);
      if (elapsed >= totalMs()) {
        finishSession();
        return;
      }
      const cyclePos = elapsed % (BREATH_HALF_MS * 2);
      const inhaling = cyclePos < BREATH_HALF_MS;
      const phaseElapsed = inhaling ? cyclePos : cyclePos - BREATH_HALF_MS;
      const phaseFraction = phaseElapsed / BREATH_HALF_MS;
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * phaseFraction);
      const minScale = reduceMotion ? 0.92 : 0.72;
      const maxScale = reduceMotion ? 1.03 : 1.1;
      const scale = inhaling ? minScale + (maxScale - minScale) * eased : maxScale - (maxScale - minScale) * eased;
      paintOrbScale(scale);

      const secondsLeft = clamp(Math.ceil((BREATH_HALF_MS - phaseElapsed) / 1000), 1, 5);
      const phaseKey = inhaling ? 'in' : 'out';
      if (phaseKey !== lastPhaseKey) {
        lastPhaseKey = phaseKey;
        phaseEl.textContent = inhaling ? 'Inspirez' : 'Expirez';
      }
      if (secondsLeft !== lastTickSecond) {
        lastTickSecond = secondsLeft;
        countEl.textContent = String(secondsLeft);
      }
      const displaySecond = Math.floor(elapsed / 1000);
      if (displaySecond !== lastDisplaySecond) {
        lastDisplaySecond = displaySecond;
        paintProgress(elapsed);
      }
      rafId = requestAnimationFrame(frame);
    }

    function startLoop() {
      state = 'running';
      accumulatedMs = 0;
      startedAt = performance.now();
      lastPhaseKey = '';
      lastTickSecond = -1;
      lastDisplaySecond = -1;
      orb.style.transition = '';
      orb.classList.remove('is-done', 'is-paused');
      setButton('Pause', 'Mettre en pause');
      resetBtn.disabled = false;
      paintProgress(0);
      rafId = requestAnimationFrame(frame);
    }

    function pauseSession() {
      const now = performance.now();
      accumulatedMs = Math.min(totalMs(), accumulatedMs + (now - startedAt));
      state = 'paused';
      cancelAnimationFrame(rafId);
      rafId = null;
      orb.classList.add('is-paused');
      phaseEl.textContent = 'En pause';
      countEl.hidden = true;
      setButton('Play', 'Reprendre');
    }

    function resumeSession() {
      state = 'running';
      startedAt = performance.now();
      lastPhaseKey = '';
      lastTickSecond = -1;
      orb.style.transition = '';
      orb.classList.remove('is-paused');
      countEl.hidden = false;
      setButton('Pause', 'Mettre en pause');
      rafId = requestAnimationFrame(frame);
    }

    toggleBtn.addEventListener('click', () => {
      if (state === 'idle') startLoop();
      else if (state === 'running') pauseSession();
      else if (state === 'paused') resumeSession();
      else if (state === 'done') {
        paintIdle();
        startLoop();
      }
    });

    resetBtn.addEventListener('click', () => {
      paintIdle();
    });

    durationBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state !== 'idle') paintIdle();
        durationSec = Number(btn.dataset.breathDuration);
        paintIdle();
      });
    });

    paintIdle();

    return () => {
      cancelAnimationFrame(rafId);
    };
  },
};

/* ================================= Sommeil ============================== */

function sleepClock(time) {
  const [h, m] = time.split(':').map(Number);
  return m ? `${String(h).padStart(2, '0')} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

function sleepDurationText(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

const sommeil = {
  id: 'sommeil',
  title: 'Cycles de sommeil',
  category: 'Santé & bien-être',
  icon: 'MoonStar',
  accent: 'ink',
  description: 'Trouvez l’heure de coucher ou de réveil qui respecte vos cycles de 90 minutes.',
  keywords: ['sommeil', 'dormir', 'coucher', 'réveil', 'reveil', 'cycles', 'nuit', 'repos', 'fatigue', 'heure'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Sens du calcul', [
            { value: 'bedtime', label: 'Je me couche à…' },
            { value: 'wake', label: 'Je me lève à…' },
          ], 'bedtime')}
          <div class="field">
            <label for="sleep-time" id="sleep-time-label">Heure du coucher</label>
            <input class="input" id="sleep-time" type="time" value="23:00" />
            <p class="hint" id="sleep-hint">Voici les heures de réveil conseillées, selon le nombre de cycles complets.</p>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Un cycle dure environ 90 minutes et il faut 15 minutes pour s’endormir. Ces horaires sont des repères : les besoins varient d’une personne à l’autre.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" id="sleep-rlabel">Heures de réveil conseillées</span>${copyButton('sleep-copy')}</div>
          <p class="result-sub" id="sleep-sub"></p>
          <div class="sleep-list" id="sleep-list"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const timeInput = $('sleep-time');
    const copyBtn = $('sleep-copy');
    let mode = 'bedtime';
    let copyValue = '';

    function refresh() {
      const time = timeInput.value;
      const slots = computeSleepTimes(time, mode);
      const rlabel = $('sleep-rlabel');
      const sub = $('sleep-sub');
      rlabel.textContent = mode === 'bedtime' ? 'Heures de réveil conseillées' : 'Heures de coucher conseillées';
      if (!slots) {
        sub.textContent = 'Choisissez une heure valide.';
        $('sleep-list').innerHTML = '<p class="sleep-empty">Entrez une heure pour voir les créneaux conseillés.</p>';
        copyBtn.disabled = true;
        return;
      }
      if (mode === 'bedtime') {
        sub.textContent = `Pour un coucher à ${sleepClock(time)}`;
      } else {
        sub.textContent = `Pour un réveil à ${sleepClock(time)}`;
      }
      $('sleep-list').innerHTML = slots
        .map((slot) => {
          const offset = slot.dayOffset === 1 ? 'le lendemain' : slot.dayOffset === -1 ? 'la veille' : '';
          return `
            <div class="sleep-row${slot.recommended ? ' is-recommended' : ''}">
              <div class="sleep-row__left">
                <strong>${slot.cycles} cycles</strong>
                <small>${sleepDurationText(slot.sleepMinutes)} de sommeil</small>
                ${slot.recommended ? '<span class="sleep-row__badge">Équilibré</span>' : ''}
              </div>
              <div class="sleep-row__right">
                <span class="sleep-row__time">${sleepClock(slot.time)}</span>
                <small>${offset || '&nbsp;'}</small>
              </div>
            </div>`;
        })
        .join('');
      const summary = slots
        .map((slot) => `${sleepClock(slot.time)} (${slot.cycles} cycles${slot.recommended ? ', recommandé' : ''}${slot.dayOffset === 1 ? ', le lendemain' : slot.dayOffset === -1 ? ', la veille' : ''})`)
        .join(' · ');
      copyValue = mode === 'bedtime'
        ? `Pour un coucher à ${sleepClock(time)} : ${summary}.`
        : `Pour un réveil à ${sleepClock(time)} : ${summary}.`;
      copyBtn.disabled = false;
    }

    bindTabs(root, (value) => {
      mode = value;
      if (mode === 'bedtime') {
        $('sleep-time-label').textContent = 'Heure du coucher';
        $('sleep-hint').textContent = 'Voici les heures de réveil conseillées, selon le nombre de cycles complets.';
      } else {
        $('sleep-time-label').textContent = 'Heure de réveil';
        $('sleep-hint').textContent = 'Voici les heures de coucher conseillées, selon le nombre de cycles complets.';
      }
      refresh();
    });
    timeInput.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ============================= Énergie quotidienne ====================== */

const energie = {
  id: 'energie',
  title: 'Besoin énergétique quotidien',
  category: 'Santé & bien-être',
  icon: 'Flame',
  accent: 'red',
  description: 'Estimez le métabolisme de base et les calories d’entretien selon votre activité.',
  keywords: ['calories', 'énergie', 'metabolisme', 'métabolisme', 'besoin', 'alimentation', 'poids', 'activité', 'kcal', 'mifflin'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <span class="field-label" id="energy-sex-label">Sexe biologique</span>
            <div class="pill-group" role="group" aria-labelledby="energy-sex-label">
              <button type="button" class="pill is-active" data-energy-sex="femme" aria-pressed="true">Femme</button>
              <button type="button" class="pill" data-energy-sex="homme" aria-pressed="false">Homme</button>
            </div>
          </div>
          <div class="field-row field-row--3">
            <div class="field">
              <label for="energy-age">Âge</label>
              <div class="control"><input class="input" id="energy-age" type="number" inputmode="numeric" value="30" min="15" max="100" step="1" /><span class="control__suffix">ans</span></div>
            </div>
            <div class="field">
              <label for="energy-height">Taille</label>
              <div class="control"><input class="input" id="energy-height" type="number" inputmode="decimal" value="170" min="100" max="250" step="0.5" /><span class="control__suffix">cm</span></div>
            </div>
            <div class="field">
              <label for="energy-weight">Poids</label>
              <div class="control"><input class="input" id="energy-weight" type="number" inputmode="decimal" value="65" min="30" max="400" step="0.1" /><span class="control__suffix">kg</span></div>
            </div>
          </div>
          <div class="field">
            <label for="energy-activity">Activité quotidienne</label>
            <div class="select-wrap">
              <select class="select" id="energy-activity">
                ${optionsHTML(
                  ACTIVITY_LEVELS.map((level) => ({ id: level.id, label: `${level.label} — ${level.hint}` })),
                  'moderee',
                )}
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Estimation basée sur la formule de Mifflin-St Jeor, à titre indicatif. Les besoins réels dépendent de nombreux facteurs ; demandez conseil à un professionnel de santé pour un objectif personnalisé.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Besoin énergétique estimé</span>${copyButton('energy-copy')}</div>
          <div class="result-value" id="energy-result">2 172 kcal</div>
          <p class="result-sub" id="energy-sub"></p>
          <div class="split-bar" id="energy-bar" aria-hidden="true">
            <span class="split-bar__part split-bar__part--blue" id="energy-bar-base"></span>
            <span class="split-bar__part split-bar__part--yellow" id="energy-bar-extra"></span>
          </div>
          <div class="split-legend" id="energy-legend"></div>
          <div class="breakdown" id="energy-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const sexButtons = [...root.querySelectorAll('[data-energy-sex]')];
    const copyBtn = $('energy-copy');
    let sex = 'femme';
    let copyValue = '';

    function refresh() {
      const age = num($('energy-age').value);
      const height = num($('energy-height').value);
      const weight = num($('energy-weight').value);
      const activity = $('energy-activity').value;
      const valid =
        Number.isFinite(age) && age >= 15 && age <= 100 &&
        Number.isFinite(height) && height >= 100 && height <= 250 &&
        Number.isFinite(weight) && weight >= 30 && weight <= 400;
      const result = $('energy-result');
      const sub = $('energy-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Vérifiez l’âge (15 à 100 ans), la taille (100 à 250 cm) et le poids (30 à 400 kg).';
        $('energy-breakdown').innerHTML = breakdownRows([['Métabolisme de base', '—'], ['Total estimé', '—', true]]);
        $('energy-legend').innerHTML = '';
        $('energy-bar-base').style.width = '0%';
        $('energy-bar-extra').style.width = '0%';
        copyBtn.disabled = true;
        return;
      }
      const info = dailyEnergy({ sex, age, height, weight, activity });
      const bmr = Math.round(info.bmr);
      const total = Math.round(info.maintenance);
      const extra = Math.max(0, total - bmr);
      result.textContent = `${fmtFlex(total, 0)} kcal`;
      sub.textContent = 'par jour pour couvrir vos besoins';
      const basePct = clamp((info.bmr / info.maintenance) * 100, 0, 100);
      const extraPct = 100 - basePct;
      $('energy-bar-base').style.width = `${basePct}%`;
      $('energy-bar-extra').style.width = `${extraPct}%`;
      $('energy-legend').innerHTML = `
        <span><i class="legend-dot legend-dot--blue"></i>Repos ${fmtFlex(basePct, 0)} %</span>
        <span><i class="legend-dot legend-dot--yellow"></i>Activité ${fmtFlex(extraPct, 0)} %</span>`;
      $('energy-breakdown').innerHTML = breakdownRows([
        ['Métabolisme de base (au repos)', `${fmtFlex(bmr, 0)} kcal/j`],
        ['Dépense liée à l’activité', `${fmtFlex(extra, 0)} kcal/j`],
        ['Niveau d’activité', `${escapeHtml(info.activityLabel)} (× ${fmtFlex(info.factor, 3)})`],
        ['Total estimé', `${fmtFlex(total, 0)} kcal/j`, true],
      ]);
      copyValue = `Besoin énergétique estimé : ${fmtFlex(total, 0)} kcal/j (métabolisme de base : ${fmtFlex(bmr, 0)} kcal, activité : ${fmtFlex(extra, 0)} kcal).`;
      copyBtn.disabled = false;
    }

    sexButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        sex = btn.dataset.energySex;
        sexButtons.forEach((other) => {
          other.classList.toggle('is-active', other === btn);
          other.setAttribute('aria-pressed', String(other === btn));
        });
        refresh();
      });
    });
    root.querySelectorAll('input, select').forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

export const healthTools = [imc, respiration, sommeil, energie];
