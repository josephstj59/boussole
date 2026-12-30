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
import { CHAOS_COLORS, CHAOS_EMOJIS, CHAOS_QUIPS, CHAOS_VISUAL, CHAOS_SOUND } from './fun-lab-4.js';

const chaosButton = {
  id: 'chaos-button',
  title: 'Chaos Button',
  category: 'Jeux et divertissement',
  icon: 'Zap',
  accent: 'red',
  description: 'Appuyez sur le bouton du chaos : effets visuels, particules, sons synthétisés et phrases absurdes sont tirés au hasard à chaque clic. Sans envoi, sans conséquence.',
  keywords: ['chaos', 'bouton', 'fun', 'effets', 'confettis', 'son', 'aléatoire', 'humour', 'chaos button', 'détente', 'pause'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-chaos-stage" data-chaos="stage">
            <div class="lab-chaos-particles" data-chaos="particles" aria-hidden="true"></div>
            <button type="button" class="lab-chaos-btn" data-chaos="press" aria-label="Déclencher un effet chaotique aléatoire">
              <span class="lab-chaos-btn__ring"></span>
              <span class="lab-chaos-btn__label">${icon('Zap')}<strong>CHAOS</strong><small>Appuyez !</small></span>
            </button>
            <p class="lab-chaos-caption" data-chaos="caption">Chaque clic déclenche un effet visuel et sonore aléatoire.</p>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="chb-intensity">Intensité</label>
              <div class="select-wrap"><select class="select" id="chb-intensity" data-chaos="intensity">
                <option value="douce">Douce (quelques particules)</option>
                <option value="moderee" selected>Modérée</option>
                <option value="dechainee">Déchaînée (beaucoup de particules)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field field--check">
              <label class="check"><input type="checkbox" id="chb-sound" checked data-chaos="sound" /><span class="check__box">${icon('Check')}</span><span class="check__label">Sons activés (synthétisés localement)</span></label>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-chaos="stop">${icon('Square')}<span>Arrêter les effets</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-chaos="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-chaos="status" role="status" aria-live="polite">Prêt à semer un chaos parfaitement inutile (et local).</p>
          <div class="note">${icon('Info')}<p>Les sons sont générés à la volée avec Web Audio (aucun fichier audio). Les effets ne durent qu’un instant et restent confinés à la scène. Si votre appareil demande de réduire les animations, les mouvements brusques sont remplacés par un fondu doux ; les sons et les phrases restent.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Dernier effet</span><span class="result-badge" data-chaos="badge">0 clic</span></div>
          <div class="lab-chaos-result">
            <strong data-chaos="effect">En attente du chaos…</strong>
            <p data-chaos="quip">Appuyez sur le gros bouton rouge.</p>
          </div>
          <h3 class="lab-subtitle">Historique des 5 derniers effets</h3>
          <div class="breakdown" data-chaos="history"><p class="hint">Aucun effet déclenché pour l’instant.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-chaos="${name}"]`);
    const stage = q('stage');
    const particles = q('particles');
    const press = q('press');
    const caption = q('caption');
    const intensitySel = q('intensity');
    const soundCheck = q('sound');
    const badge = q('badge');
    const effectEl = q('effect');
    const quipEl = q('quip');
    const historyEl = q('history');
    const status = q('status');
    let count = 0;
    let history = [];
    let timers = [];
    let audioCtx = null;
    const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
    function clearTimers() {
      timers.forEach((id) => clearTimeout(id));
      timers = [];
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
    function tone(ctx, { type = 'sine', from = 440, to = 440, duration = 0.2, delay = 0, volume = 0.09 }) {
      try {
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, now);
        if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + duration);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.03);
      } catch { /* audio indisponible */ }
    }
    function playSound(id, ctx) {
      if (!ctx) return;
      if (id === 'boing') { tone(ctx, { type: 'sine', from: 320, to: 90, duration: 0.5 }); tone(ctx, { type: 'triangle', from: 160, to: 420, duration: 0.18, delay: 0.12, volume: 0.05 }); }
      else if (id === 'fanfare') { [523, 659, 784, 1046].forEach((freq, i) => tone(ctx, { type: 'square', from: freq, to: freq, duration: 0.16, delay: i * 0.11, volume: 0.045 })); }
      else if (id === 'pop') { tone(ctx, { type: 'sine', from: 760, to: 190, duration: 0.14, volume: 0.12 }); }
      else if (id === 'whoosh') { tone(ctx, { type: 'sawtooth', from: 90, to: 620, duration: 0.55, volume: 0.035 }); tone(ctx, { type: 'sine', from: 200, to: 880, duration: 0.5, delay: 0.05, volume: 0.04 }); }
      else if (id === 'arpeggio') { [523, 659, 784, 1046, 1318].forEach((freq, i) => tone(ctx, { type: 'triangle', from: freq, to: freq, duration: 0.22, delay: i * 0.075, volume: 0.07 })); }
      else if (id === 'kazoo') { tone(ctx, { type: 'sawtooth', from: 220, to: 310, duration: 0.22, volume: 0.04 }); tone(ctx, { type: 'sawtooth', from: 330, to: 250, duration: 0.28, delay: 0.22, volume: 0.04 }); }
    }
    const particleCount = () => (intensitySel.value === 'douce' ? 14 : intensitySel.value === 'dechainee' ? 56 : 30);
    function spawnParticle(className, style, text = '') {
      const el = document.createElement('span');
      el.className = `lab-chaos-particle ${className}`;
      el.textContent = text;
      Object.entries(style).forEach(([key, value]) => el.style.setProperty(key, value));
      particles.appendChild(el);
      later(() => el.remove(), 1900);
    }
    function particleEffect(kind) {
      const total = particleCount();
      const rect = stage.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      for (let i = 0; i < total; i += 1) {
        const angle = (Math.PI * 2 * i) / total + Math.random() * 0.5;
        const distance = 70 + Math.random() * 190;
        const dx = Math.cos(angle) * distance;
        const dy = Math.sin(angle) * distance - 30;
        const duration = 900 + Math.round(Math.random() * 700);
        const delay = Math.round(Math.random() * 160);
        const color = CHAOS_COLORS[i % CHAOS_COLORS.length];
        if (kind === 'confetti') {
          spawnParticle('is-confetti', { left: `${50 + (Math.random() - 0.5) * 60}%`, top: '-6%', background: color, '--dx': `${(Math.random() - 0.5) * 120}px`, '--dy': `${rect.height + 60}px`, '--rot': `${Math.round(Math.random() * 720 - 360)}deg`, '--dur': `${duration + 400}ms`, '--delay': `${delay}ms`, width: `${6 + Math.round(Math.random() * 7)}px`, height: `${9 + Math.round(Math.random() * 9)}px` });
        } else if (kind === 'emojis') {
          spawnParticle('is-fly', { left: `${cx}px`, top: `${cy}px`, '--dx': `${dx}px`, '--dy': `${dy}px`, '--rot': `${Math.round(Math.random() * 360 - 180)}deg`, '--dur': `${duration}ms`, '--delay': `${delay}ms`, fontSize: `${18 + Math.round(Math.random() * 18)}px` }, CHAOS_EMOJIS[i % CHAOS_EMOJIS.length]);
        } else if (kind === 'bubbles') {
          const size = 14 + Math.round(Math.random() * 46);
          spawnParticle('is-bubble', { left: `${10 + Math.random() * 80}%`, top: `${70 + Math.random() * 25}%`, '--dx': `${(Math.random() - 0.5) * 60}px`, '--dy': `${-(rect.height * (0.55 + Math.random() * 0.45))}px`, '--dur': `${1100 + Math.round(Math.random() * 700)}ms`, '--delay': `${Math.round(Math.random() * 260)}ms`, width: `${size}px`, height: `${size}px`, borderColor: color });
        } else if (kind === 'letters') {
          const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!?&%#@';
          spawnParticle('is-letter', { left: `${cx}px`, top: `${cy}px`, color, '--dx': `${dx * 1.15}px`, '--dy': `${dy * 1.15}px`, '--rot': `${Math.round(Math.random() * 540 - 270)}deg`, '--dur': `${duration}ms`, '--delay': `${delay}ms`, fontSize: `${18 + Math.round(Math.random() * 22)}px` }, chars[i % chars.length]);
        }
      }
    }
    function chaosVisual(visual) {
      if (['confetti', 'emojis', 'bubbles', 'letters'].includes(visual.id)) {
        if (!reducedMotion()) particleEffect(visual.id);
        else { stage.classList.add('is-soft-glow'); later(() => stage.classList.remove('is-soft-glow'), 900); }
        return;
      }
      if (visual.id === 'shake') {
        if (!reducedMotion()) {
          stage.classList.remove('is-shaking'); void stage.offsetWidth; stage.classList.add('is-shaking');
          later(() => stage.classList.remove('is-shaking'), 700);
        } else { stage.classList.add('is-soft-glow'); later(() => stage.classList.remove('is-soft-glow'), 900); }
      } else if (visual.id === 'zoom') {
        stage.classList.remove('is-zooming'); void stage.offsetWidth; stage.classList.add('is-zooming');
        later(() => stage.classList.remove('is-zooming'), 800);
      } else if (visual.id === 'hue') {
        stage.classList.remove('is-hue'); void stage.offsetWidth; stage.classList.add('is-hue');
        later(() => stage.classList.remove('is-hue'), 1500);
      }
    }
    function updateHistory() {
      badge.textContent = `${count} clic${count > 1 ? 's' : ''}`;
      historyEl.innerHTML = history.length
        ? history.map((entry) => `<div class="breakdown__row"><div><span>${escapeHtml(entry.visual)}</span><small>${escapeHtml(entry.quip)}</small></div><strong>${escapeHtml(entry.sound)}</strong></div>`).join('')
        : '<p class="hint">Aucun effet déclenché pour l’instant.</p>';
    }
    function trigger() {
      clearTimers();
      particles.innerHTML = '';
      const visual = CHAOS_VISUAL[Math.floor(Math.random() * CHAOS_VISUAL.length)];
      const sound = CHAOS_SOUND[Math.floor(Math.random() * CHAOS_SOUND.length)];
      const quip = CHAOS_QUIPS[Math.floor(Math.random() * CHAOS_QUIPS.length)];
      const ctx = ensureAudio();
      const soundLabel = ctx ? sound.label : soundCheck.checked ? 'Son indisponible' : 'Muet';
      if (ctx) {
        const resume = ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();
        Promise.resolve(resume).then(() => playSound(sound.id, ctx)).catch(() => {});
      }
      chaosVisual(visual);
      press.classList.remove('is-pressed'); void press.offsetWidth; press.classList.add('is-pressed');
      later(() => press.classList.remove('is-pressed'), 350);
      count += 1;
      effectEl.textContent = visual.label;
      quipEl.textContent = quip;
      caption.textContent = `${visual.label} · ${soundLabel}`;
      history = [{ visual: visual.label, sound: soundLabel, quip }, ...history].slice(0, 5);
      updateHistory();
      setStatus(status, `Effet n° ${count} : ${visual.label} + ${soundLabel.toLowerCase()}. ${reducedMotion() ? 'Mouvements réduits selon les préférences de l’appareil.' : ''}`, 'success');
      savePrefs('chaos-button', { intensity: intensitySel.value, sound: soundCheck.checked });
    }
    function stopEffects(message = 'Effets arrêtés et scène nettoyée.', tone = '') {
      clearTimers();
      particles.innerHTML = '';
      stage.classList.remove('is-shaking', 'is-zooming', 'is-hue', 'is-soft-glow');
      press.classList.remove('is-pressed');
      caption.textContent = 'Chaque clic déclenche un effet visuel et sonore aléatoire.';
      if (message) setStatus(status, message, tone);
    }
    press.addEventListener('click', trigger);
    q('stop').addEventListener('click', () => stopEffects());
    intensitySel.addEventListener('change', () => savePrefs('chaos-button', { intensity: intensitySel.value, sound: soundCheck.checked }));
    soundCheck.addEventListener('change', () => savePrefs('chaos-button', { intensity: intensitySel.value, sound: soundCheck.checked }));
    q('reset').addEventListener('click', () => {
      count = 0;
      history = [];
      stopEffects('', '');
      intensitySel.value = 'moderee';
      soundCheck.checked = true;
      effectEl.textContent = 'En attente du chaos…';
      quipEl.textContent = 'Appuyez sur le gros bouton rouge.';
      updateHistory();
      clearPrefs('chaos-button');
      setStatus(status, 'Bouton du chaos réinitialisé : compteur à zéro, réglages par défaut.');
    });
    const saved = loadPrefs('chaos-button', null);
    if (saved && typeof saved === 'object') {
      if (['douce', 'moderee', 'dechainee'].includes(saved.intensity)) intensitySel.value = saved.intensity;
      if (typeof saved.sound === 'boolean') soundCheck.checked = saved.sound;
    }
    updateHistory();
    return () => {
      clearTimers();
      if (audioCtx) { try { audioCtx.close(); } catch { /* ignoré */ } audioCtx = null; }
    };
  },
};

/* ==========================================================================
   6. Random Universe Generator
   ========================================================================== */

const UNIVERSE_LABELS = { 'space-opera': 'Space-opéra', fantasy: 'Fantasy', absurde: 'Absurde', cyberpunk: 'Cyberpunk', cosy: 'Cosy', 'horreur-douce': 'Horreur douce' };

const randomUniverseGenerator = {
  id: 'random-universe-generator',
  title: 'Random Universe Generator',
  category: 'Jeux et divertissement',
  icon: 'Orbit',
  accent: 'blue',
  description: 'Générez un univers fictif complet et cohérent : nom, époque, lois étranges, planètes, espèces, technologies, factions, artefact et accroche de scénario.',
  keywords: ['univers', 'fiction', 'planètes', 'monde', 'générateur', 'science-fiction', 'fantasy', 'créativité', 'histoire', 'random universe', 'worldbuilding'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field">
              <label for="rug-theme">Thème</label>
              <div class="select-wrap"><select class="select" id="rug-theme" data-universe="theme">
                ${Object.entries(UNIVERSE_LABELS).map(([id, label]) => `<option value="${id}">${escapeHtml(label)}</option>`).join('')}
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="rug-seed">Graine (facultatif)</label>
              <input class="input" id="rug-seed" type="text" maxlength="40" placeholder="Ex. : croissant stellaire" autocomplete="off" data-universe="seed" />
              <p class="hint">Une même graine et un même thème donnent toujours le même univers.</p>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-universe="generate">${icon('Orbit')}<span>Générer un univers</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-universe="variant">${icon('Shuffle')}<span>Autre variante</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-universe="copy">${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-universe="download">${icon('Download')}<span>.txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-universe="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-universe="status" role="status" aria-live="polite">Choisissez un thème puis générez un univers.</p>
          <div class="note">${icon('Info')}<p><strong>Univers 100 % fictif :</strong> tout est assemblé localement à partir de banques de mots et d’idées, sans IA et sans envoi. Utilisez-le comme décor pour un roman, un jeu de rôle, un scénario… ou pour ne rien faire du tout.</p></div>
        </div>
        <aside class="result-card result-card--wide" aria-live="polite">
          <div class="result-head"><span class="result-label">Fiche de l’univers</span><span class="result-badge" data-universe="badge" hidden></span></div>
          <div class="img-placeholder" data-universe="empty">
            <span class="img-placeholder__icon">${icon('Orbit')}</span>
            <strong>Aucun univers exploré</strong>
            <p>Choisissez un thème puis cliquez sur « Générer un univers ».</p>
          </div>
          <div data-universe="sheet" hidden>
            <header class="lab-universe-head">
              <p class="lab-universe-era" data-universe="era"></p>
              <h3 class="lab-universe-name" data-universe="name"></h3>
              <p class="lab-universe-law" data-universe="law"></p>
            </header>
            <h4 class="lab-subtitle">Planètes</h4>
            <div class="lab-universe-planets" data-universe="planets"></div>
            <div class="control-grid">
              <div><h4 class="lab-subtitle">Espèces</h4><ul class="lab-rpg-list" data-universe="species"></ul></div>
              <div><h4 class="lab-subtitle">Factions</h4><ul class="lab-rpg-list" data-universe="factions"></ul></div>
            </div>
            <h4 class="lab-subtitle">Technologies</h4>
            <div class="plus-actions lab-chips" data-universe="tech"></div>
            <div class="breakdown" data-universe="details"></div>
            <p class="hint">Univers fictif généré localement — graine : <span data-universe="seed-out"></span></p>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-universe="${name}"]`);
    const themeSel = q('theme');
    const seedInput = q('seed');
    const status = q('status');
    const empty = q('empty');
    const sheet = q('sheet');
    const badge = q('badge');
    let universe = null;
    let variant = 0;

    function render() {
      if (!universe) {
        sheet.hidden = true;
        empty.hidden = false;
        badge.hidden = true;
        return;
      }
      empty.hidden = true;
      sheet.hidden = false;
      badge.hidden = false;
      badge.textContent = universe.themeLabel;
      q('era').textContent = universe.era;
      q('name').textContent = `Univers ${universe.adjective} de ${universe.name}`;
      q('law').textContent = `Loi fondamentale : ${universe.law}`;
      q('planets').innerHTML = universe.planets.map((planet, index) => `<article class="lab-universe-planet"><span class="lab-universe-planet__num">${index + 1}</span><div><strong>${escapeHtml(planet.name)}</strong><small>${escapeHtml(planet.type)}</small><p>${escapeHtml(planet.trait)}</p></div></article>`).join('');
      q('species').innerHTML = universe.species.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
      q('factions').innerHTML = universe.factions.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
      q('tech').innerHTML = universe.tech.map((item) => `<span class="plus-chip">${escapeHtml(item)}</span>`).join('');
      q('details').innerHTML = [
        ['Artefact légendaire', universe.artifact],
        ['Coutume étrange', universe.custom],
        ['Accroche de scénario', universe.hook],
      ].map(([label, value]) => `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span><small>${escapeHtml(value)}</small></div></div>`).join('');
      q('seed-out').textContent = universe.seed;
    }
    function persist() {
      savePrefs('random-universe-generator', {
        theme: themeSel.value, seed: seedInput.value, variant, universe,
      });
    }
    function build(seedValue, nextVariant) {
      const seed = seedValue === undefined ? seedInput.value.trim() : seedValue;
      variant = nextVariant;
      try {
        universe = generateUniverse({ seed, theme: themeSel.value, variant });
        render();
        persist();
        setStatus(status, `Univers généré : « Univers ${universe.adjective} de ${universe.name} » (${universe.themeLabel}, ${universe.planets.length} planètes). Graine : ${universe.seed}.`, 'success');
      } catch (error) {
        universe = null;
        render();
        setStatus(status, error?.message || 'Génération de l’univers impossible.', 'error');
      }
    }
    q('generate').addEventListener('click', () => {
      if (seedInput.value.trim()) build(seedInput.value.trim(), variant);
      else build('', Math.floor(Math.random() * 1e6));
    });
    q('variant').addEventListener('click', () => build(seedInput.value.trim(), variant + 1));
    seedInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') build(seedInput.value.trim(), seedInput.value.trim() ? variant : Math.floor(Math.random() * 1e6)); });
    themeSel.addEventListener('change', () => { build(seedInput.value.trim(), seedInput.value.trim() ? variant : Math.floor(Math.random() * 1e6)); });
    q('copy').addEventListener('click', () => { if (universe) copyText(universeToText(universe), q('copy')); else setStatus(status, 'Générez d’abord un univers à copier.', 'error'); });
    q('download').addEventListener('click', () => {
      if (!universe) { setStatus(status, 'Générez d’abord un univers à télécharger.', 'error'); return; }
      downloadText(`univers-${safeBaseName(universe.name, 'fictif')}.txt`, `${universeToText(universe)}\n`);
      showToast('Univers téléchargé');
    });
    q('reset').addEventListener('click', () => {
      clearPrefs('random-universe-generator');
      themeSel.value = 'space-opera';
      seedInput.value = '';
      variant = 0;
      universe = null;
      render();
      setStatus(status, 'Générateur réinitialisé. Choisissez un thème puis générez un univers.');
    });
    const saved = loadPrefs('random-universe-generator', null);
    if (saved && typeof saved === 'object') {
      if (UNIVERSE_LABELS[saved.theme]) themeSel.value = saved.theme;
      if (typeof saved.seed === 'string') seedInput.value = saved.seed.slice(0, 40);
      if (Number.isFinite(Number(saved.variant))) variant = Number(saved.variant);
      if (saved.universe && typeof saved.universe === 'object' && Array.isArray(saved.universe.planets) && typeof saved.universe.name === 'string') {
        universe = saved.universe;
        render();
        setStatus(status, `Dernier univers restauré : « Univers ${universe.adjective} de ${universe.name} ».`);
      } else {
        render();
      }
    } else {
      render();
    }
  },
};

/* ==========================================================================
   7. Useless Machine — machine volontairement inutile
   ========================================================================== */

export const funLabTools5 = [
  chaosButton,
  randomUniverseGenerator,
];
