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

export const clock = (totalSeconds) => {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
};
export const clockMs = (totalMs) => {
  const safe = Math.max(0, Math.ceil((Number(totalMs) || 0) / 1000));
  return clock(safe);
};
const oneDecimal = (value) => (Number(value) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/* ==========================================================================
   1. Level Tool — niveau à bulle (capteurs du téléphone + mode manuel)
   ========================================================================== */

const levelTool = {
  id: 'level-tool',
  title: 'Level Tool',
  category: 'Maison et quotidien',
  icon: 'Gauge',
  accent: 'blue',
  description: 'Niveau à bulle numérique : mesurez l’inclinaison avec les capteurs de votre téléphone, ou avec les curseurs manuels si aucun capteur n’est disponible.',
  keywords: ['niveau', 'bulle', 'inclinaison', 'level', 'capteur', 'orientation', 'bricolage', 'penché', 'plan', 'mètre'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-level-card">
            <div class="lab-level" data-lvl="level" role="img" aria-label="Niveau à bulle : bulle au centre lorsque la surface est horizontale">
              <span class="lab-level__ring"></span>
              <span class="lab-level__axis lab-level__axis--h"></span>
              <span class="lab-level__axis lab-level__axis--v"></span>
              <span class="lab-level__center"></span>
              <span class="lab-level__bubble" data-lvl="bubble"></span>
            </div>
            <div class="lab-level__readout">
              <strong data-lvl="big-angle">0,0°</strong>
              <span data-lvl="dir-text">Bulle centrée — surface horizontale</span>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-lvl="start">${icon('Compass')}<span>Activer les capteurs</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-lvl="calibrate" disabled>${icon('Target')}<span>Régler le zéro</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-lvl="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-lvl="status" role="status" aria-live="polite">Cliquez sur « Activer les capteurs ». Sur ordinateur ou si l’accès est refusé, utilisez les curseurs manuels ci-dessous.</p>
          <div class="lab-manual">
            <h3 class="lab-subtitle">Réglage manuel</h3>
            <div class="field">
              <div class="field-label-row"><label for="lvl-x">Inclinaison gauche / droite</label><output class="length-value" data-lvl="x-out">0,0°</output></div>
              <input class="range" id="lvl-x" type="range" min="-45" max="45" step="0.5" value="0" data-lvl="x" />
            </div>
            <div class="field">
              <div class="field-label-row"><label for="lvl-y">Inclinaison avant / arrière</label><output class="length-value" data-lvl="y-out">0,0°</output></div>
              <input class="range" id="lvl-y" type="range" min="-45" max="45" step="0.5" value="0" data-lvl="y" />
            </div>
            <p class="hint">Déplacez un curseur pour passer en mode manuel : la bulle suit vos réglages.</p>
          </div>
          <div class="note">${icon('Info')}<p><strong>Téléphone :</strong> posez-le à plat sur la surface à contrôler, écran vers le haut, puis activez les capteurs. Sur iPhone, le navigateur demande l’autorisation d’accéder aux capteurs de mouvement. <strong>Ordinateur :</strong> la plupart des PC n’ont pas de capteur d’orientation, le mode manuel prend le relais. Aucune donnée ne quitte votre appareil.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Mesures</span><span class="result-badge" data-lvl="badge">Manuel</span></div>
          <div class="breakdown" data-lvl="breakdown"></div>
          <button type="button" class="btn btn--ghost btn--sm" data-lvl="copy">${icon('Copy')}<span>Copier les mesures</span></button>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-lvl="${name}"]`);
    const bubble = q('bubble');
    const bigAngle = q('big-angle');
    const dirText = q('dir-text');
    const status = q('status');
    const badge = q('badge');
    const startBtn = q('start');
    const calibrateBtn = q('calibrate');
    const resetBtn = q('reset');
    const copyBtn = q('copy');
    const breakdown = q('breakdown');
    const sliderX = q('x');
    const sliderY = q('y');
    const outX = q('x-out');
    const outY = q('y-out');
    let rawX = 0;
    let rawY = 0;
    let zero = { x: 0, y: 0 };
    let mode = 'idle'; // idle | sensor | manual
    let listening = false;
    let sensorTimer = 0;
    let hasReading = false;

    const onOrientation = (event) => {
      if (mode === 'manual') return;
      const beta = Number(event.beta);
      const gamma = Number(event.gamma);
      if (!Number.isFinite(beta) && !Number.isFinite(gamma)) return;
      hasReading = true;
      mode = 'sensor';
      rawY = clamp(Number.isFinite(beta) ? beta : 0, -45, 45);
      rawX = clamp(Number.isFinite(gamma) ? gamma : 0, -45, 45);
      render();
    };
    function stopListening() {
      window.removeEventListener('deviceorientation', onOrientation);
      listening = false;
      clearTimeout(sensorTimer);
    }
    function render() {
      const x = clamp(rawX - zero.x, -45, 45);
      const y = clamp(rawY - zero.y, -45, 45);
      const magnitude = Math.hypot(x, y);
      const leveled = magnitude <= 1.5;
      bubble.style.left = `${50 + (x / 45) * 43}%`;
      bubble.style.top = `${50 + (y / 45) * 43}%`;
      bubble.classList.toggle('is-level', leveled);
      q('level').classList.toggle('is-level', leveled);
      if (mode === 'manual') {
        sliderX.value = String(clamp(x, -45, 45));
        sliderY.value = String(clamp(y, -45, 45));
        outX.textContent = `${oneDecimal(x)}°`;
        outY.textContent = `${oneDecimal(y)}°`;
      }
      badge.textContent = mode === 'sensor' ? 'Capteur' : mode === 'manual' ? 'Manuel' : 'En attente';
      if (mode === 'idle') {
        bigAngle.textContent = '—';
        dirText.textContent = 'Activez les capteurs ou utilisez les curseurs manuels';
        breakdown.innerHTML = '<p class="hint">Aucune mesure pour l’instant.</p>';
        return;
      }
      const tilt = Math.max(Math.abs(x), Math.abs(y));
      bigAngle.textContent = `${oneDecimal(tilt)}°`;
      if (leveled) dirText.textContent = 'Bulle centrée — surface horizontale';
      else {
        const parts = [];
        if (Math.abs(y) > 1.5) parts.push(y > 0 ? 'penche vers l’avant' : 'penche vers l’arrière');
        if (Math.abs(x) > 1.5) parts.push(x > 0 ? 'penche à droite' : 'penche à gauche');
        dirText.textContent = `La surface ${parts.join(' et ')}`;
      }
      const xDir = Math.abs(x) <= 0.5 ? 'à plat' : x > 0 ? 'plus haut à droite (+)' : 'plus haut à gauche (−)';
      const yDir = Math.abs(y) <= 0.5 ? 'à plat' : y > 0 ? 'plus haut vers vous / basculé vers l’avant (+)' : 'plus haut vers l’arrière (−)';
      breakdown.innerHTML = [
        ['Axe gauche / droite', `${x > 0 ? '+' : ''}${oneDecimal(x)}°`, xDir],
        ['Axe avant / arrière', `${y > 0 ? '+' : ''}${oneDecimal(y)}°`, yDir],
        ['Inclinaison maximale', `${oneDecimal(tilt)}°`, leveled ? 'Dans la tolérance de 1,5°' : 'Au-delà de la tolérance de 1,5°'],
        ['Zéro de référence', zero.x === 0 && zero.y === 0 ? 'Origine du capteur' : `Décalé (${oneDecimal(zero.x)}° / ${oneDecimal(zero.y)}°)`, mode === 'sensor' ? 'Capteur d’orientation' : 'Curseurs manuels'],
      ].map(([label, value, sub]) => `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</div><strong>${escapeHtml(value)}</strong></div>`).join('');
    }
    function enableManual(message, tone = '') {
      stopListening();
      mode = 'manual';
      rawX = clamp(rawX, -45, 45);
      rawY = clamp(rawY, -45, 45);
      calibrateBtn.disabled = false;
      startBtn.disabled = false;
      render();
      if (message) setStatus(status, message, tone);
    }
    async function startSensors() {
      stopListening();
      startBtn.disabled = true;
      if (typeof window.DeviceOrientationEvent === 'undefined') {
        enableManual('Cet appareil ou ce navigateur ne propose pas de capteur d’orientation : utilisez les curseurs manuels.', '');
        return;
      }
      setStatus(status, 'Autorisation et démarrage des capteurs…');
      try {
        if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
          const answer = await window.DeviceOrientationEvent.requestPermission();
          if (answer !== 'granted') {
            enableManual('Accès aux capteurs refusé. Autorisez « Mouvement et orientation » dans les réglages du navigateur, ou utilisez les curseurs manuels.', 'error');
            return;
          }
        }
      } catch {
        enableManual('La demande d’accès aux capteurs a échoué (elle nécessite HTTPS et un geste de l’utilisateur). Utilisez les curseurs manuels.', 'error');
        return;
      }
      mode = 'sensor';
      hasReading = false;
      window.addEventListener('deviceorientation', onOrientation);
      listening = true;
      calibrateBtn.disabled = false;
      startBtn.disabled = false;
      setStatus(status, 'Capteurs activés : posez le téléphone à plat et attendez la première mesure…');
      sensorTimer = setTimeout(() => {
        if (!hasReading && mode === 'sensor') {
          enableManual('Aucune donnée reçue : cet appareil n’a probablement pas de capteur d’orientation (fréquent sur ordinateur). Le mode manuel est activé.', '');
        }
      }, 1600);
    }
    startBtn.addEventListener('click', startSensors);
    calibrateBtn.addEventListener('click', () => {
      if (mode === 'idle') return;
      zero = { x: rawX, y: rawY };
      render();
      setStatus(status, 'Zéro réglé : la position actuelle devient la référence (0°).', 'success');
    });
    sliderX.addEventListener('input', () => {
      if (mode === 'sensor' || listening) {
        stopListening();
        badge.textContent = 'Manuel';
      }
      mode = 'manual';
      rawX = (Number(sliderX.value) || 0) + zero.x;
      render();
      if (calibrateBtn.disabled) calibrateBtn.disabled = false;
    });
    sliderY.addEventListener('input', () => {
      if (mode === 'sensor' || listening) {
        stopListening();
        badge.textContent = 'Manuel';
      }
      mode = 'manual';
      rawY = (Number(sliderY.value) || 0) + zero.y;
      render();
      if (calibrateBtn.disabled) calibrateBtn.disabled = false;
    });
    copyBtn.addEventListener('click', () => {
      if (mode === 'idle') { setStatus(status, 'Aucune mesure à copier pour l’instant.', 'error'); return; }
      const x = rawX - zero.x;
      const y = rawY - zero.y;
      const text = `Niveau à bulle — Boussole\nInclinaison gauche/droite : ${oneDecimal(x)}°\nInclinaison avant/arrière : ${oneDecimal(y)}°\nInclinaison maximale : ${oneDecimal(Math.max(Math.abs(x), Math.abs(y)))}°\nSource : ${mode === 'sensor' ? 'capteur d’orientation' : 'curseurs manuels'}`;
      copyText(text, copyBtn);
    });
    resetBtn.addEventListener('click', () => {
      stopListening();
      rawX = 0; rawY = 0; zero = { x: 0, y: 0 };
      mode = 'idle';
      hasReading = false;
      sliderX.value = '0'; sliderY.value = '0';
      outX.textContent = '0,0°'; outY.textContent = '0,0°';
      calibrateBtn.disabled = true;
      startBtn.disabled = false;
      bubble.style.left = '50%'; bubble.style.top = '50%';
      bubble.classList.remove('is-level');
      q('level').classList.remove('is-level');
      render();
      setStatus(status, 'Niveau réinitialisé. Activez les capteurs ou utilisez les curseurs manuels.');
    });
    render();
    return () => { stopListening(); };
  },
};

/* ==========================================================================
   2. Digital Compass — boussole numérique (sans géolocalisation)
   ========================================================================== */

const CARDINALS_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const CARDINALS_LABELS = {
  N: 'Nord', NNE: 'Nord-nord-est', NE: 'Nord-est', ENE: 'Est-nord-est', E: 'Est', ESE: 'Est-sud-est',
  SE: 'Sud-est', SSE: 'Sud-sud-est', S: 'Sud', SSO: 'Sud-sud-ouest', SO: 'Sud-ouest', OSO: 'Ouest-sud-ouest',
  O: 'Ouest', ONO: 'Ouest-nord-ouest', NO: 'Nord-ouest', NNO: 'Nord-nord-ouest',
};

const digitalCompass = {
  id: 'digital-compass',
  title: 'Digital Compass',
  category: 'Voyage et mobilité',
  icon: 'Compass',
  accent: 'red',
  description: 'Boussole numérique : le cadran indique le nord magnétique à partir des capteurs du téléphone, avec un cap manuel de secours. Aucune géolocalisation n’est utilisée.',
  keywords: ['boussole', 'compass', 'cap', 'nord', 'orientation', 'magnétique', 'rose des vents', 'randonnée', 'digital compass', 'azimut'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-compass-card">
            <div class="lab-compass" role="img" aria-label="Cadran de boussole">
              <div class="lab-compass__marker"></div>
              <div class="lab-compass__dial" data-cmp="dial"></div>
              <div class="lab-compass__hub"></div>
            </div>
            <div class="lab-compass__readout">
              <strong data-cmp="degrees">0°</strong>
              <span data-cmp="cardinal">Nord (N)</span>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-cmp="start">${icon('Compass')}<span>Activer la boussole</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-cmp="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-cmp="copy">${icon('Copy')}<span>Copier le cap</span></button>
          </div>
          <p class="plus-status" data-cmp="status" role="status" aria-live="polite">Cliquez sur « Activer la boussole ». Sans magnétomètre, réglez le cap manuellement ci-dessous.</p>
          <div class="lab-manual">
            <h3 class="lab-subtitle">Cap manuel</h3>
            <div class="field">
              <div class="field-label-row"><label for="cmp-manual">Orientation (0° = nord, 90° = est)</label><output class="length-value" data-cmp="manual-out">0°</output></div>
              <input class="range" id="cmp-manual" type="range" min="0" max="359" step="1" value="0" data-cmp="manual" />
            </div>
            <p class="hint">Déplacez le curseur pour tourner le cadran à la main (lecture seule du cap, aucun capteur requis).</p>
          </div>
          <div class="note">${icon('Info')}<p>La boussole utilise le magnétomètre de l’appareil (événement d’orientation absolu). <strong>Aucune position GPS n’est demandée ni utilisée.</strong> Éloignez le téléphone des objets métalliques et des aimants ; si le cap semble faux, éloignez-vous des perturbations ou faites un mouvement en « 8 » avec l’appareil. Sur ordinateur, le cap manuel prend le relais. Les navigateurs ne donnent parfois qu’un cap relatif : il est alors signalé comme tel.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Lecture du cap</span><span class="result-badge" data-cmp="badge">Manuel</span></div>
          <div class="breakdown" data-cmp="breakdown"></div>
          <div class="note">${icon('ShieldCheck')}<p>Les valeurs restent sur votre appareil. La boussole est un outil d’orientation indicatif : n’utilisez pas seule une boussole de téléphone pour la navigation critique.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cmp="${name}"]`);
    const dial = q('dial');
    const degreesEl = q('degrees');
    const cardinalEl = q('cardinal');
    const status = q('status');
    const badge = q('badge');
    const startBtn = q('start');
    const resetBtn = q('reset');
    const copyBtn = q('copy');
    const manual = q('manual');
    const manualOut = q('manual-out');
    const breakdown = q('breakdown');
    let heading = 0;
    let mode = 'idle'; // idle | sensor | manual | relative
    let listening = false;
    let sensorTimer = 0;
    let hasReading = false;

    dial.innerHTML = [
      ...Array.from({ length: 36 }, (_, index) => {
        const angle = index * 10;
        const major = angle % 90 === 0;
        const mid = angle % 30 === 0;
        return `<span class="lab-compass__tick${major ? ' is-major' : mid ? ' is-mid' : ''}" style="transform: rotate(${angle}deg)"></span>`;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        const angle = index * 22.5;
        const label = CARDINALS_16[index];
        const major = index % 4 === 0;
        return `<span class="lab-compass__label${major ? ' is-major' : ''}" style="transform: rotate(${angle}deg); --a: ${angle}deg"><span>${label}</span></span>`;
      }),
    ].join('');

    const normalize = (value) => ((value % 360) + 360) % 360;
    const cardinalFor = (value) => CARDINALS_16[Math.round(normalize(value) / 22.5) % 16];

    function render() {
      const value = normalize(heading);
      const rounded = Math.round(value) % 360;
      dial.style.transform = `rotate(${-value}deg)`;
      degreesEl.textContent = `${rounded}°`;
      const key = cardinalFor(value);
      cardinalEl.textContent = `${CARDINALS_LABELS[key]} (${key})`;
      if (mode === 'manual') {
        manual.value = String(rounded);
        manualOut.textContent = `${rounded}°`;
      }
      badge.textContent = mode === 'sensor' ? 'Capteur' : mode === 'relative' ? 'Cap relatif' : mode === 'manual' ? 'Manuel' : 'En attente';
      if (mode === 'idle') {
        breakdown.innerHTML = '<p class="hint">Aucune lecture pour l’instant.</p>';
        return;
      }
      const opposite = cardinalFor(value + 180);
      breakdown.innerHTML = [
        ['Cap magnétique', `${rounded}°`, `${CARDINALS_LABELS[key]} (${key})`],
        ['Direction opposée', `${Math.round(normalize(value + 180)) % 360}°`, `${CARDINALS_LABELS[opposite]} (${opposite})`],
        ['Source', mode === 'sensor' ? 'Magnétomètre (orientation absolue)' : mode === 'relative' ? 'Capteur relatif (non calibré)' : 'Curseur manuel', mode === 'relative' ? 'Le nord affiché peut dériver' : 'Aucune géolocalisation'],
      ].map(([label, val, sub]) => `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span><small>${escapeHtml(sub)}</small></div><strong>${escapeHtml(val)}</strong></div>`).join('');
    }
    const onOrientation = (event) => {
      if (mode === 'manual') return;
      let next = null;
      let absolute = false;
      if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
        next = event.webkitCompassHeading;
        absolute = true;
      } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
        if (event.type === 'deviceorientationabsolute' || event.absolute === true) {
          next = 360 - event.alpha;
          absolute = true;
        } else if (mode !== 'sensor') {
          next = 360 - event.alpha;
        }
      }
      if (next === null) return;
      hasReading = true;
      heading = normalize(next);
      if (absolute) mode = 'sensor';
      else if (mode !== 'sensor') mode = 'relative';
      render();
    };
    function stopListening() {
      window.removeEventListener('deviceorientationabsolute', onOrientation);
      window.removeEventListener('deviceorientation', onOrientation);
      clearTimeout(sensorTimer);
      listening = false;
    }
    function enableManual(message, tone = '') {
      stopListening();
      mode = 'manual';
      render();
      startBtn.disabled = false;
      if (message) setStatus(status, message, tone);
    }
    async function startSensors() {
      stopListening();
      startBtn.disabled = true;
      if (typeof window.DeviceOrientationEvent === 'undefined') {
        enableManual('Cet appareil ne fournit pas de cap magnétique (pas de magnétomètre accessible). Utilisez le cap manuel.', '');
        return;
      }
      setStatus(status, 'Autorisation et démarrage des capteurs…');
      try {
        if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
          let answer = 'denied';
          try { answer = await window.DeviceOrientationEvent.requestPermission(); } catch { answer = 'denied'; }
          if (answer !== 'granted') {
            enableManual('Accès aux capteurs refusé. Autorisez « Mouvement et orientation » dans les réglages, ou utilisez le cap manuel.', 'error');
            return;
          }
        }
      } catch {
        enableManual('Demande d’accès impossible (HTTPS et geste requis). Utilisez le cap manuel.', 'error');
        return;
      }
      mode = 'idle';
      hasReading = false;
      window.addEventListener('deviceorientationabsolute', onOrientation);
      window.addEventListener('deviceorientation', onOrientation);
      listening = true;
      startBtn.disabled = false;
      setStatus(status, 'Capteurs activés : recherche du nord magnétique…');
      sensorTimer = setTimeout(() => {
        if (!hasReading && listening) {
          enableManual('Aucune donnée de boussole reçue (pas de magnétomètre ou accès bloqué). Le cap manuel est activé.', '');
        }
      }, 1800);
    }
    startBtn.addEventListener('click', startSensors);
    manual.addEventListener('input', () => {
      if (listening) stopListening();
      mode = 'manual';
      heading = normalize(Number(manual.value) || 0);
      render();
    });
    copyBtn.addEventListener('click', () => {
      if (mode === 'idle') { setStatus(status, 'Aucun cap à copier pour l’instant.', 'error'); return; }
      const rounded = Math.round(normalize(heading)) % 360;
      const key = cardinalFor(heading);
      copyText(`Cap — Boussole\n${rounded}° · ${CARDINALS_LABELS[key]} (${key})\nSource : ${mode === 'sensor' ? 'magnétomètre' : mode === 'relative' ? 'capteur relatif' : 'cap manuel'}`, copyBtn);
    });
    resetBtn.addEventListener('click', () => {
      stopListening();
      heading = 0; mode = 'idle'; hasReading = false;
      manual.value = '0'; manualOut.textContent = '0°';
      startBtn.disabled = false;
      render();
      setStatus(status, 'Boussole réinitialisée. Activez les capteurs ou réglez le cap manuel.');
    });
    render();
    return () => { stopListening(); };
  },
};

/* ==========================================================================
   3. Morse Flashlight — messages lumineux en morse
   ========================================================================== */

export const dailyLabTools = [
  levelTool,
  digitalCompass,
];
