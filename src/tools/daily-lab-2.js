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
import { clockMs } from './daily-lab.js';

const morseFlashlight = {
  id: 'morse-flashlight',
  title: 'Morse Flashlight',
  category: 'Maison et quotidien',
  icon: 'Zap',
  accent: 'yellow',
  description: 'Encodez un texte en morse et envoyez-le par flashs lumineux à l’écran, ou avec la torche du téléphone si elle est disponible. Vitesse et répétitions réglables.',
  keywords: ['morse', 'flash', 'torche', 'lumière', 'signaux', 'clignoter', 'lampe', 'sos', 'morse flashlight', 'encodage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="mrs-text">Message à envoyer</label>
            <input class="input" id="mrs-text" type="text" maxlength="120" value="SOS" placeholder="SOS, HELP…" autocomplete="off" spellcheck="false" />
            <p class="hint">Lettres A–Z, chiffres 0–9 et ponctuation courante. Les accents sont retirés automatiquement.</p>
          </div>
          <div class="control-grid">
            <div class="field">
              <div class="field-label-row"><label for="mrs-wpm">Vitesse</label><output class="length-value" data-mrs="wpm-out">12 mots/min</output></div>
              <input class="range" id="mrs-wpm" type="range" min="5" max="20" step="1" value="12" />
            </div>
            <div class="field">
              <label for="mrs-repeat">Répétitions</label>
              <div class="control"><input class="input" id="mrs-repeat" type="number" min="1" max="5" step="1" value="1" /><span class="control__suffix">×</span></div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="mrs-torch" /><span class="check__box">${icon('Check')}</span><span class="check__label">Utiliser la torche de l’appareil photo si disponible (téléphone compatible, HTTPS)</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-mrs="start">${icon('Play')}<span>Envoyer en morse</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-mrs="stop" disabled>${icon('Square')}<span>Arrêter</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-mrs="fullscreen">${icon('Maximize2')}<span>Plein écran</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-mrs="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <div class="lab-flash" data-mrs="flash" data-on="false" aria-hidden="true">
            <span class="lab-flash__symbol" data-mrs="symbol">PRÊT</span>
            <small class="lab-flash__hint">Le panneau s’illumine en rythme ; utilisez « Plein écran » pour un signal plus visible.</small>
          </div>
          <p class="plus-status" data-mrs="status" role="status" aria-live="polite">Saisissez un message puis cliquez sur « Envoyer en morse ».</p>
          <div class="note note--warn">${icon('TriangleAlert')}<p><strong>Avertissement photosensibilité :</strong> le mode plein écran produit des flashs lumineux rapides. Évitez-le si vous ou une personne présente êtes sensible aux flashs ou épileptique. Ne dirigez jamais la torche vers les yeux.</p></div>
          <div class="note">${icon('Info')}<p>Le clignotement est calculé localement : un point = 1 unité, un trait = 3 unités, un espace entre signaux = 1 unité, entre lettres = 3, entre mots = 7. La torche dépend du navigateur et de l’appareil ; si elle n’est pas disponible, le signal reste affiché à l’écran.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Code morse</span>${icon('Radio')}</div>
          <div class="result-value mono lab-morse-code" data-mrs="code">...</div>
          <div class="img-stats" data-mrs="stats"></div>
          <div class="plus-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-mrs="copy">${icon('Copy')}<span>Copier le code</span></button>
          </div>
          <p class="hint" data-mrs="ignored"></p>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-mrs="${name}"]`);
    const textInput = root.querySelector('#mrs-text');
    const wpmInput = root.querySelector('#mrs-wpm');
    const wpmOut = q('wpm-out');
    const repeatInput = root.querySelector('#mrs-repeat');
    const torchCheck = root.querySelector('#mrs-torch');
    const startBtn = q('start');
    const stopBtn = q('stop');
    const fullBtn = q('fullscreen');
    const resetBtn = q('reset');
    const flash = q('flash');
    const symbolEl = q('symbol');
    const status = q('status');
    const codeEl = q('code');
    const statsEl = q('stats');
    const copyBtn = q('copy');
    const ignoredEl = q('ignored');
    let timers = [];
    let playing = false;
    let torchStream = null;
    let torchTrack = null;
    let torchOn = false;
    const morsePrefs = loadPrefs('morse-flashlight', null);
    if (morsePrefs && typeof morsePrefs === 'object') {
      if (Number.isFinite(Number(morsePrefs.wpm))) wpmInput.value = String(clamp(Math.round(Number(morsePrefs.wpm)), 5, 20));
      if (Number.isFinite(Number(morsePrefs.repeat))) repeatInput.value = String(clamp(Math.round(Number(morsePrefs.repeat)), 1, 5));
    }

    function plan() {
      const text = textInput.value;
      const repeat = clamp(Math.round(Number(repeatInput.value) || 1), 1, 5);
      return { text, ...morseSchedule(text, Number(wpmInput.value) || 12, repeat) };
    }
    function refresh() {
      const info = plan();
      codeEl.textContent = info.code || '—';
      wpmOut.textContent = `${wpmInput.value} mots/min`;
      codeEl.classList.toggle('is-empty', !info.code);
      statsEl.innerHTML = [
        ['Point', `${info.dot} ms`],
        ['Durée totale', info.totalMs ? clockMs(info.totalMs) : '—'],
        ['Répétitions', String(clamp(Math.round(Number(repeatInput.value) || 1), 1, 5))],
      ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      ignoredEl.textContent = info.ignored.length ? `Caractères ignorés (non codables en morse) : ${info.ignored.join(' ')}` : '';
      startBtn.disabled = playing || !info.code;
      savePrefs('morse-flashlight', { wpm: clamp(Math.round(Number(wpmInput.value) || 12), 5, 20), repeat: clamp(Math.round(Number(repeatInput.value) || 1), 1, 5) });
    }
    function clearTimers() {
      timers.forEach((id) => clearTimeout(id));
      timers = [];
    }
    async function setTorch(on) {
      if (!torchTrack) return;
      try {
        torchOn = on;
        await torchTrack.applyConstraints({ advanced: [{ torch: on }] });
      } catch {
        // Certains navigateurs refusent d’éteindre/allumer : on ignore silencieusement.
      }
    }
    async function setupTorch() {
      if (!torchCheck.checked) return { ok: false, message: '' };
      if (!navigator.mediaDevices?.getUserMedia) return { ok: false, message: 'Caméra non accessible dans ce navigateur : le signal est envoyé à l’écran uniquement.' };
      try {
        torchStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
        torchTrack = torchStream.getVideoTracks()[0] || null;
        const caps = torchTrack?.getCapabilities?.() || {};
        if (!torchTrack || !caps.torch) {
          releaseTorch();
          return { ok: false, message: 'Torche non disponible sur cet appareil ou ce navigateur : le signal est envoyé à l’écran uniquement.' };
        }
        return { ok: true, message: 'Torche activée.' };
      } catch {
        releaseTorch();
        return { ok: false, message: 'Accès à la caméra refusé ou impossible : le signal est envoyé à l’écran uniquement.' };
      }
    }
    function releaseTorch() {
      if (torchTrack) {
        if (torchOn) { try { torchTrack.applyConstraints({ advanced: [{ torch: false }] }); } catch { /* ignoré */ } }
        try { torchTrack.stop(); } catch { /* ignoré */ }
      }
      if (torchStream) { torchStream.getTracks().forEach((track) => { try { track.stop(); } catch { /* ignoré */ } }); }
      torchTrack = null;
      torchStream = null;
      torchOn = false;
    }
    function setLight(on, symbol) {
      flash.dataset.on = on ? 'true' : 'false';
      flash.classList.toggle('is-on', on);
      if (symbol) symbolEl.textContent = symbol === '·' ? '•' : symbol === '—' ? '▬' : symbol;
      if (torchTrack) setTorch(on);
    }
    function finish(message, tone = 'success') {
      clearTimers();
      playing = false;
      setLight(false, 'FIN');
      releaseTorch();
      stopBtn.disabled = true;
      refresh();
      setStatus(status, message, tone);
    }
    async function start() {
      if (playing) return;
      const info = plan();
      if (!info.code) {
        setStatus(status, info.text.trim() ? 'Aucun caractère du message n’est codable en morse (utilisez lettres, chiffres ou ponctuation courante).' : 'Saisissez d’abord un message à envoyer.', 'error');
        return;
      }
      playing = true;
      startBtn.disabled = true;
      stopBtn.disabled = false;
      clearTimers();
      setStatus(status, 'Préparation du signal…');
      const torch = await setupTorch();
      if (!playing) { releaseTorch(); return; }
      if (info.ignored.length || !torch.ok) {
        const parts = [];
        if (!torch.ok && torchCheck.checked) parts.push(torch.message);
        if (info.ignored.length) parts.push(`Caractères ignorés : ${info.ignored.join(' ')}.`);
        if (parts.length) setStatus(status, parts.join(' '));
      } else {
        setStatus(status, `Signal en cours (${clockMs(info.totalMs)})…`);
      }
      // Recalcule au cas où le texte aurait changé pendant l’attente d’autorisation.
      const current = plan();
      const fresh = morseSchedule(textInput.value, Number(wpmInput.value) || 12, clamp(Math.round(Number(repeatInput.value) || 1), 1, 5));
      if (!fresh.code) { finish('Message vide : envoi annulé.', 'error'); return; }
      let elapsed = 0;
      let count = 0;
      for (const slot of fresh.slots) {
        timers.push(setTimeout(() => {
          if (!playing) return;
          count += 1;
          setLight(slot.on, slot.on ? (slot.symbol || '•') : '·');
          if (count === 1 && torch.ok) setStatus(status, `Signal en cours (${clockMs(fresh.totalMs)})…`);
        }, elapsed));
        elapsed += slot.ms;
      }
      timers.push(setTimeout(() => {
        if (!playing) return;
        finish(`Message envoyé (${fresh.code.split(' ').length} signaux, ${clockMs(elapsed)}).`, 'success');
      }, elapsed));
    }
    function stop(message = 'Envoi arrêté.', tone = '') {
      if (!playing) return;
      finish(message, tone || '');
    }
    textInput.addEventListener('input', () => { if (!playing) refresh(); else refresh(); });
    wpmInput.addEventListener('input', () => { if (!playing) refresh(); else refresh(); });
    repeatInput.addEventListener('input', () => { if (!playing) refresh(); else refresh(); });
    startBtn.addEventListener('click', start);
    stopBtn.addEventListener('click', () => stop());
    fullBtn.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (flash.requestFullscreen) await flash.requestFullscreen();
        else setStatus(status, 'Le plein écran n’est pas disponible dans ce navigateur.', 'error');
      } catch {
        setStatus(status, 'Le plein écran a été refusé par le navigateur.', 'error');
      }
    });
    copyBtn.addEventListener('click', () => {
      const info = plan();
      if (!info.code) { setStatus(status, 'Aucun code morse à copier.', 'error'); return; }
      copyText(info.code, copyBtn);
    });
    resetBtn.addEventListener('click', () => {
      clearTimers();
      playing = false;
      releaseTorch();
      setLight(false, 'PRÊT');
      textInput.value = 'SOS';
      wpmInput.value = '12';
      repeatInput.value = '1';
      torchCheck.checked = false;
      stopBtn.disabled = true;
      refresh();
      setStatus(status, 'Réinitialisé : message « SOS », 12 mots/min, 1 répétition.');
    });
    const onFullscreen = () => {
      if (!document.fullscreenElement) flash.classList.remove('is-fullscreen');
      else flash.classList.add('is-fullscreen');
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    refresh();
    return () => {
      clearTimers();
      playing = false;
      releaseTorch();
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (document.fullscreenElement === flash) document.exitFullscreen?.().catch?.(() => {});
    };
  },
};

/* ==========================================================================
   4. Interval Timer — minuteur d’intervalles personnalisable
   ========================================================================== */

export const DEFAULT_INTERVALS = 'Échauffement | 60\nEffort | 30\nRécupération | 60';

export const dailyLabTools2 = [
  morseFlashlight,
];
