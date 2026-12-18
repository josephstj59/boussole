import {
  RECIPE_INGREDIENTS, RECIPE_UNITS, convertRecipe, COFFEE_METHODS, coffeeDose, clamp,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, optionsHTML, copyText, escapeHtml, showToast,
  copyButton, breakdownRows,
} from '../lib/ui.js';

/* ============================ Convertisseur recettes ==================== */

const cuisine = {
  id: 'cuisine',
  title: 'Convertisseur de recettes',
  category: 'Maison & quotidien',
  icon: 'Soup',
  accent: 'red',
  description: 'Tasses, cuillères, grammes, millilitres : adaptez n’importe quelle recette.',
  keywords: ['cuisine', 'recette', 'convertisseur', 'grammes', 'millilitres', 'tasse', 'cuillère', 'farine', 'sucre', 'ingrédient', 'poids', 'volume'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="recipe-ingredient">Ingrédient</label>
            <div class="select-wrap">
              <select class="select" id="recipe-ingredient">${optionsHTML(RECIPE_INGREDIENTS, 'farine')}</select>
              ${icon('ChevronDown')}
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="recipe-amount">Quantité</label>
              <div class="control"><input class="input" id="recipe-amount" type="number" inputmode="decimal" value="1" min="0" step="any" /></div>
            </div>
            <div class="field">
              <label for="recipe-unit">Unité</label>
              <div class="select-wrap">
                <select class="select" id="recipe-unit">${optionsHTML(RECIPE_UNITS, 'cup')}</select>
                ${icon('ChevronDown')}
              </div>
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Densités moyennes : 1 tasse = 250 ml, 1 cuillère à soupe = 15 ml, 1 cuillère à café = 5 ml. Pour les pâtisseries, la balance reste la reine.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Équivalent</span>${copyButton('recipe-copy')}</div>
          <div class="result-value" id="recipe-result">132,5 g</div>
          <p class="result-sub" id="recipe-sub"></p>
          <div class="breakdown" id="recipe-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const ingredientSelect = $('recipe-ingredient');
    const unitSelect = $('recipe-unit');
    const amountInput = $('recipe-amount');
    const copyBtn = $('recipe-copy');
    let copyValue = '';

    function refresh() {
      const amount = num(amountInput.value);
      const unitId = unitSelect.value;
      const ingredientId = ingredientSelect.value;
      const valid = Number.isFinite(amount) && amount >= 0;
      const result = $('recipe-result');
      const sub = $('recipe-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Entrez une quantité valide.';
        $('recipe-breakdown').innerHTML = breakdownRows([['Poids', '—'], ['Volume', '—'], ['Tasses', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = convertRecipe(ingredientId, amount, unitId);
      const ingredient = r.ingredient;
      const unit = RECIPE_UNITS.find((u) => u.id === unitId);
      const amountLabel = fmtFlex(amount, 2);
      result.textContent = `${fmtFlex(r.grams, r.grams < 10 ? 2 : 1)} g`;
      sub.textContent = `${amountLabel} ${unit.label.toLowerCase().replace(/\s*\(.*\)/, '')} de ${ingredient.label.toLowerCase()} = ${fmtFlex(r.ml, r.ml < 10 ? 2 : 1)} ml`;
      $('recipe-breakdown').innerHTML = breakdownRows([
        ['Poids', `${fmtFlex(r.grams, 1)} g`],
        ['Volume', `${fmtFlex(r.ml, 1)} ml`],
        ['Cuillères à soupe (15 ml)', fmtFlex(r.tbsp, 1)],
        ['Cuillères à café (5 ml)', fmtFlex(r.tsp, 1)],
        ['Tasses (250 ml)', fmtFlex(r.cups, 2), true],
      ]);
      copyValue = `${amountLabel} ${unit.label.replace(/\s*\(.*\)/, '')} de ${ingredient.label.toLowerCase()} = ${fmtFlex(r.grams, 1)} g (${fmtFlex(r.ml, 1)} ml, ${fmtFlex(r.tbsp, 1)} c. à soupe)`;
      copyBtn.disabled = false;
    }

    [ingredientSelect, unitSelect, amountInput].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ============================== Minuteur cuisine ======================== */

const MINUTEUR_PRESETS = [
  { id: 'oeuf', label: 'Œuf mollet', time: 360, name: 'Œuf mollet · 6 min', chip: 'Œuf mollet' },
  { id: 'pates', label: 'Pâtes', time: 540, name: 'Pâtes · al dente', chip: 'Pâtes' },
  { id: 'the', label: 'Thé', time: 180, name: 'Thé · 3 min', chip: 'Thé' },
  { id: 'pizza', label: 'Pizza', time: 720, name: 'Pizza · 12 min', chip: 'Pizza' },
  { id: 'legumes', label: 'Légumes vapeur', time: 900, name: 'Légumes vapeur · 15 min', chip: 'Légumes vapeur' },
  { id: 'pain', label: 'Pain', time: 1500, name: 'Pain · 25 min', chip: 'Pain' },
];

const RING_RADIUS = 104;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const minuteur = {
  id: 'minuteur',
  title: 'Minuteur de cuisine',
  category: 'Organisation',
  icon: 'Timer',
  accent: 'yellow',
  description: 'Œufs, pâtes, thé ou pizza : lancez un compte à rebours et oubliez la casserole.',
  keywords: ['minuteur', 'cuisson', 'pâtes', 'oeuf', 'oeufs', 'thé', 'pizza', 'temps', 'timer', 'chronomètre', 'cuisine', 'alarme'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label id="timer-presets-label">Raccourcis</label>
            <div class="pill-group" role="group" aria-labelledby="timer-presets-label">
              ${MINUTEUR_PRESETS.map(
                (p) =>
                  `<button type="button" class="pill${p.id === 'pates' ? ' is-active' : ''}" data-preset="${p.id}" aria-pressed="${p.id === 'pates'}">${escapeHtml(p.chip)} <span>${Math.floor(p.time / 60)} min</span></button>`,
              ).join('')}
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="timer-min">Minutes</label>
              <div class="control"><input class="input" id="timer-min" type="number" inputmode="numeric" value="9" min="0" max="180" step="1" /><span class="control__suffix">min</span></div>
            </div>
            <div class="field">
              <label for="timer-sec">Secondes</label>
              <div class="control"><input class="input" id="timer-sec" type="number" inputmode="numeric" value="0" min="0" max="59" step="1" /><span class="control__suffix">s</span></div>
            </div>
          </div>
          <div class="timer-actions">
            <button type="button" class="btn btn--ink timer-start" id="timer-start">${icon('Play')}<span>Lancer</span></button>
            <button type="button" class="btn btn--ghost" id="timer-reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <label class="check">
            <input type="checkbox" id="timer-sound" checked />
            <span class="check__box">${icon('Check')}</span>
            <span>Jouer un son à la fin</span>
          </label>
          <p class="hint">Le minuteur tourne tant que cette fenêtre reste ouverte.</p>
        </div>
        <aside class="result-card timer-card" id="timer-card">
          <div class="timer-dial">
            <svg viewBox="0 0 240 240" class="timer-ring" aria-hidden="true">
              <circle cx="120" cy="120" r="${RING_RADIUS}" class="timer-ring__track"></circle>
              <circle cx="120" cy="120" r="${RING_RADIUS}" class="timer-ring__progress" id="timer-ring" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="0"></circle>
            </svg>
            <div class="timer-face">
              <span class="timer-status" id="timer-status" aria-live="polite">Prêt</span>
              <span class="timer-time" id="timer-time" role="timer" aria-live="off">09:00</span>
              <span class="timer-caption" id="timer-caption">Pâtes · al dente</span>
            </div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const minInput = $('timer-min');
    const secInput = $('timer-sec');
    const startBtn = $('timer-start');
    const resetBtn = $('timer-reset');
    const soundCheck = $('timer-sound');
    const ring = $('timer-ring');
    const timeEl = $('timer-time');
    const statusEl = $('timer-status');
    const captionEl = $('timer-caption');
    const card = $('timer-card');
    const presetBtns = [...root.querySelectorAll('[data-preset]')];

    let totalMs = 9 * 60 * 1000;
    let remainingMs = totalMs;
    let running = false;
    let finished = false;
    let endAt = 0;
    let ticker = null;
    let audioCtx = null;
    let currentPreset = 'pates';
    let caption = 'Pâtes · al dente';

    const formatClock = (ms) => {
      const secs = Math.max(0, Math.ceil(ms / 1000));
      return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    };

    function paint() {
      timeEl.textContent = formatClock(remainingMs);
      const ratio = totalMs > 0 ? clamp(remainingMs / totalMs, 0, 1) : 0;
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
      captionEl.textContent = caption;
      card.classList.toggle('is-done', finished);
      card.classList.toggle('is-running', running);
      presetBtns.forEach((btn) => {
        const active = btn.dataset.preset === currentPreset;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      const lock = running;
      minInput.disabled = lock;
      secInput.disabled = lock;
      presetBtns.forEach((btn) => {
        btn.disabled = lock;
      });
    }

    function setButton(iconName, text) {
      startBtn.innerHTML = `${icon(iconName)}<span>${text}</span>`;
    }

    function stopTicker() {
      if (ticker) {
        clearInterval(ticker);
        ticker = null;
      }
    }

    function playChime() {
      if (!soundCheck.checked) return;
      try {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        if (!audioCtx) audioCtx = new AudioCtor();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        [880, 1108.73, 1318.51].forEach((freq, index) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const at = now + index * 0.2;
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
          osc.connect(gain).connect(audioCtx.destination);
          osc.start(at);
          osc.stop(at + 0.42);
        });
        if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
      } catch {
        /* Le son est un bonus : on ignore les blocages audio. */
      }
    }

    function finish() {
      stopTicker();
      running = false;
      finished = true;
      remainingMs = 0;
      statusEl.textContent = 'C’est prêt !';
      caption = 'Temps écoulé';
      setButton('RotateCcw', 'Relancer');
      paint();
      playChime();
    }

    function tick() {
      if (!running) return;
      remainingMs = Math.max(0, endAt - Date.now());
      if (remainingMs <= 0) {
        finish();
        return;
      }
      paint();
    }

    function start() {
      if (finished) {
        finished = false;
        remainingMs = totalMs;
      }
      if (remainingMs <= 0) return;
      running = true;
      endAt = Date.now() + remainingMs;
      statusEl.textContent = 'En cours';
      setButton('Pause', 'Pause');
      paint();
      stopTicker();
      ticker = setInterval(tick, 100);
    }

    function pause() {
      remainingMs = Math.max(0, endAt - Date.now());
      running = false;
      stopTicker();
      statusEl.textContent = 'En pause';
      setButton('Play', 'Reprendre');
      paint();
    }

    function readInputs() {
      const mins = clamp(Math.floor(num(minInput.value) || 0), 0, 180);
      const secs = clamp(Math.floor(num(secInput.value) || 0), 0, 59);
      return (mins * 60 + secs) * 1000;
    }

    function loadFromInputs({ custom = true } = {}) {
      stopTicker();
      running = false;
      finished = false;
      totalMs = readInputs();
      remainingMs = totalMs;
      if (custom) {
        currentPreset = null;
        caption = 'Durée personnalisée';
      }
      statusEl.textContent = totalMs > 0 ? 'Prêt' : 'Durée à régler';
      setButton('Play', 'Lancer');
      paint();
    }

    function loadPreset(preset) {
      stopTicker();
      running = false;
      finished = false;
      minInput.value = String(Math.floor(preset.time / 60));
      secInput.value = String(preset.time % 60);
      currentPreset = preset.id;
      caption = preset.name;
      totalMs = preset.time * 1000;
      remainingMs = totalMs;
      statusEl.textContent = 'Prêt';
      setButton('Play', 'Lancer');
      paint();
    }

    startBtn.addEventListener('click', () => {
      if (running) {
        pause();
        return;
      }
      if (!finished && remainingMs <= 0) {
        totalMs = readInputs();
        remainingMs = totalMs;
      }
      if (totalMs <= 0) {
        showToast('Choisissez une durée supérieure à zéro.');
        minInput.focus();
        return;
      }
      start();
    });

    resetBtn.addEventListener('click', () => {
      stopTicker();
      running = false;
      finished = false;
      totalMs = readInputs();
      remainingMs = totalMs;
      statusEl.textContent = totalMs > 0 ? 'Prêt' : 'Durée à régler';
      caption = currentPreset ? MINUTEUR_PRESETS.find((p) => p.id === currentPreset)?.name || 'Durée personnalisée' : 'Durée personnalisée';
      setButton('Play', 'Lancer');
      paint();
    });

    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = MINUTEUR_PRESETS.find((p) => p.id === btn.dataset.preset);
        if (preset) loadPreset(preset);
      });
    });

    [minInput, secInput].forEach((input) => {
      input.addEventListener('input', () => loadFromInputs({ custom: true }));
      input.addEventListener('blur', () => {
        const value = clamp(Math.floor(num(input.value) || 0), 0, input === minInput ? 180 : 59);
        input.value = String(value);
        loadFromInputs({ custom: true });
      });
    });

    paint();

    return () => {
      stopTicker();
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    };
  },
};

/* ================================ Doseur café =========================== */

const RATIO_COPY = {
  doux: 'Un café tout en douceur, avec 50 g de café par litre d’eau.',
  filtre: 'Le classique du filtre : 60 g par litre, pour une tasse aromatique.',
  piston: 'Une extraction plus corsée : 75 g par litre dans la cafetière à piston.',
  moka: 'Un café serré et intense : 100 g par litre pour la cafetière italienne.',
};

const cafe = {
  id: 'cafe',
  title: 'Doseur de café',
  category: 'Maison & quotidien',
  icon: 'Coffee',
  accent: 'ink',
  description: 'Trouvez le bon dosage de café moulu et d’eau pour votre cafetière.',
  keywords: ['café', 'cafe', 'dosage', 'dose', 'filtre', 'v60', 'piston', 'moka', 'cafetière', 'tasse', 'eau', 'moulu', 'ratio'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="coffee-method">Méthode de préparation</label>
            <div class="select-wrap">
              <select class="select" id="coffee-method">${optionsHTML(COFFEE_METHODS, 'filtre')}</select>
              ${icon('ChevronDown')}
            </div>
            <p class="hint" id="coffee-note"></p>
          </div>
          <div class="field">
            <label for="coffee-cups">Nombre de tasses</label>
            <div class="stepper">
              <button type="button" class="stepper__btn" data-cups-step="-1" aria-label="Retirer une tasse">${icon('Minus')}</button>
              <input class="input stepper__input" id="coffee-cups" type="number" inputmode="numeric" value="2" min="1" max="20" step="1" />
              <button type="button" class="stepper__btn" data-cups-step="1" aria-label="Ajouter une tasse">${icon('Plus')}</button>
            </div>
            <p class="hint">Une tasse correspond à 250 ml.</p>
          </div>
          <div class="note">${icon('Info')}<p>1 cuillère à soupe rase ≈ 6 g de café moulu. Ajustez ensuite selon votre goût.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Café moulu</span>${copyButton('coffee-copy')}</div>
          <div class="result-value" id="coffee-result">30 g</div>
          <p class="result-sub" id="coffee-sub"></p>
          <div class="breakdown" id="coffee-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const methodSelect = $('coffee-method');
    const cupsInput = $('coffee-cups');
    const copyBtn = $('coffee-copy');
    let copyValue = '';

    function normalizeCups() {
      const raw = num(cupsInput.value);
      const cups = Number.isFinite(raw) ? clamp(Math.floor(raw), 1, 20) : 1;
      cupsInput.value = String(cups);
      return cups;
    }

    function refresh({ normalize = false } = {}) {
      const method = COFFEE_METHODS.find((m) => m.id === methodSelect.value) || COFFEE_METHODS[0];
      let cups = Number.isFinite(num(cupsInput.value)) ? Math.floor(num(cupsInput.value)) : 0;
      if (normalize) cups = normalizeCups();
      $('coffee-note').textContent = RATIO_COPY[method.id] || method.note;
      const valid = cups >= 1 && cups <= 20;
      const result = $('coffee-result');
      const sub = $('coffee-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Choisissez entre 1 et 20 tasses.';
        $('coffee-breakdown').innerHTML = breakdownRows([['Eau', '—'], ['Ratio', '—'], ['Par tasse', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = coffeeDose(cups, method.ratio);
      result.textContent = `${fmtFlex(r.coffeeG, 1)} g`;
      sub.textContent = `pour ${fmtFlex(r.waterMl, 0)} ml d’eau · ${cups} tasse${cups > 1 ? 's' : ''} de 250 ml`;
      $('coffee-breakdown').innerHTML = breakdownRows([
        ['Eau', `${fmtFlex(r.waterMl, 0)} ml`],
        ['Ratio café / eau', `1 : ${fmtFlex(r.ratio, 1)}`],
        ['Par tasse', `${fmtFlex(r.coffeeG / cups, 1)} g pour 250 ml`],
        ['Cuillères à soupe rases', `≈ ${fmtFlex(r.tbsp, 1)}`, true],
      ]);
      copyValue = `${method.label} : ${fmtFlex(r.coffeeG, 1)} g de café moulu pour ${fmtFlex(r.waterMl, 0)} ml d’eau (${cups} tasse${cups > 1 ? 's' : ''}).`;
      copyBtn.disabled = false;
    }

    methodSelect.addEventListener('change', () => refresh());
    cupsInput.addEventListener('input', () => refresh());
    cupsInput.addEventListener('blur', () => refresh({ normalize: true }));
    root.querySelectorAll('[data-cups-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = normalizeCups();
        const next = clamp(current + Number(btn.dataset.cupsStep), 1, 20);
        cupsInput.value = String(next);
        refresh();
      });
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

export const kitchenTools = [cuisine, minuteur, cafe];
