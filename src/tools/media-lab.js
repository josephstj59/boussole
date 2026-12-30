import {
  icon, escapeHtml, showToast, formatFileSize,
} from '../lib/ui.js';
import {
  downloadBlob, fieldsHTML, readFields,
} from '../lib/toolkit.js';
import {
  setStatus, clamp, safeBaseName, loadPrefs, savePrefs, clearPrefs, formatDurationText, canvasToBlob,
} from '../lib/lab-utils.js';
import { runFfmpegJob } from '../lib/converters/media.js';
import {
  speedAudioFilter, pitchAudioFilter, equalizerFilter, bassBoostFilter, audioProcessArgs,
  videoReverseArgs, videoLoopArgs, videoLoopReencodeArgs, planFrameTimestamps, frameLabel,
  estimateSpeedDuration, EQ_BANDS, EQ_PRESETS,
} from '../lib/media-lab.js';

const AUDIO_MAX_BYTES = 60 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const FFMPEG_NOTE = 'Le moteur FFmpeg.wasm (environ 30 Mo) est téléchargé une seule fois, au premier traitement, puis réutilisé. Le fichier et le résultat restent dans votre navigateur.';

const AUDIO_MIME = 'audio/mpeg';

/* -------------------------- Fabrique « outil audio » ---------------------- */

export function audioTool(config) {
  const {
    id, title, icon: iconName, accent = 'blue', description, keywords = [], fields = [],
    extraHtml = '', buttonLabel = 'Traiter l’audio', resultLabel = 'Audio traité', defaultStatus,
    note = '', suffix = 'traite', getFilter, validate, describe, onInit, readExtra, writeExtra,
    resetExtra, refreshExtra, onMetadata, requireFilter = true,
  } = config;
  return {
    id, title, category: 'Audio et musique', icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'audio', 'local', 'ffmpeg', 'sans envoi', 'gratuit'])],
    render() {
      return `
        <div class="tool-grid">
          <div class="tool-form">
            <label class="file-drop" for="${id}-file">
              <span class="file-drop__icon">${icon('Music')}</span>
              <strong>Choisir un fichier audio</strong>
              <small>MP3, WAV, OGG, M4A, FLAC, AAC, OPUS ou WebM · 60 Mo maximum · traitement local</small>
              <input type="file" id="${id}-file" accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.flac,.aac,.opus,.webm" />
            </label>
            ${fields.length ? `<div class="control-grid">${fieldsHTML(id, fields)}</div>` : ''}
            ${extraHtml}
            <div class="inline-actions">
              <button type="button" class="btn btn--ink" data-med="run" disabled>${icon('Play')}<span>${escapeHtml(buttonLabel)}</span></button>
              <button type="button" class="btn btn--ghost btn--sm" data-med="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
            </div>
            <div class="lab-progress" data-med="progress-wrap" hidden><span data-med="progress-bar" style="width:0%"></span></div>
            <p class="plus-status" data-med="status" role="status" aria-live="polite">${escapeHtml(defaultStatus || 'Choisissez un fichier audio.')}</p>
            <audio class="plus-audio-player" data-med="input-player" controls hidden></audio>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
            <div class="note">${icon('ShieldCheck')}<p>${FFMPEG_NOTE}</p></div>
          </div>
          <aside class="result-card" aria-live="polite">
            <div class="result-head"><span class="result-label">${escapeHtml(resultLabel)}</span><span class="result-badge" data-med="badge" hidden></span></div>
            <div class="img-placeholder" data-med="empty">
              <span class="img-placeholder__icon">${icon('Headphones')}</span>
              <strong>Rien à écouter pour l’instant</strong>
              <p>Choisissez un fichier, réglez les paramètres puis lancez le traitement.</p>
            </div>
            <div data-med="panel" hidden>
              <audio class="plus-audio-player" data-med="output-player" controls></audio>
              <div class="img-stats" data-med="stats"></div>
              <button type="button" class="btn btn--ink btn--block" data-med="download">${icon('Download')}<span>Télécharger le MP3</span></button>
            </div>
          </aside>
        </div>`;
    },
    init(root) {
      const q = (name) => root.querySelector(`[data-med="${name}"]`);
      const fileInput = root.querySelector(`#${id}-file`);
      const runBtn = q('run');
      const resetBtn = q('reset');
      const status = q('status');
      const inputPlayer = q('input-player');
      const outputPlayer = q('output-player');
      const empty = q('empty');
      const panel = q('panel');
      const badge = q('badge');
      const stats = q('stats');
      const downloadBtn = q('download');
      const progressWrap = q('progress-wrap');
      const progressBar = q('progress-bar');
      let file = null;
      let inputUrl = '';
      let outputUrl = '';
      let outputBlob = null;
      let outputName = '';
      let busy = false;

      const extraValues = () => (readExtra ? readExtra(root) : {});
      const refresh = () => { if (refreshExtra) refreshExtra(root); };

      function persistPrefs() {
        savePrefs(`audio:${id}`, { fields: readFields(fields, root), extra: extraValues() });
      }
      function applyPrefs(prefs) {
        if (!prefs || typeof prefs !== 'object') return;
        for (const field of fields) {
          const el = root.querySelector(`[data-field="${field.id}"]`);
          if (!el || !prefs.fields || prefs.fields[field.id] === undefined) continue;
          if (field.type === 'checkbox') el.checked = Boolean(prefs.fields[field.id]);
          else el.value = prefs.fields[field.id];
        }
        if (writeExtra && prefs.extra) writeExtra(root, prefs.extra);
        refresh();
      }
      function resetFields() {
        for (const field of fields) {
          const el = root.querySelector(`[data-field="${field.id}"]`);
          if (!el) continue;
          if (field.type === 'checkbox') el.checked = Boolean(field.default);
          else el.value = field.default ?? '';
        }
        if (resetExtra) resetExtra(root);
        refresh();
      }
      function clearOutput() {
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        outputUrl = '';
        outputBlob = null;
        outputName = '';
        outputPlayer.removeAttribute('src');
        outputPlayer.load?.();
        panel.hidden = true;
        empty.hidden = false;
        badge.hidden = true;
        downloadBtn.disabled = true;
        stats.innerHTML = '';
      }
      function clearInput() {
        if (inputUrl) URL.revokeObjectURL(inputUrl);
        inputUrl = '';
        file = null;
        inputPlayer.removeAttribute('src');
        inputPlayer.load?.();
        inputPlayer.hidden = true;
        runBtn.disabled = true;
      }
      function setProgress(value) {
        const percent = clamp(Math.round(value * 100), 0, 100);
        progressWrap.hidden = false;
        progressBar.style.width = `${percent}%`;
      }

      fileInput.addEventListener('change', async () => {
        clearOutput();
        clearInput();
        const next = fileInput.files?.[0];
        if (!next) { setStatus(status, defaultStatus || 'Choisissez un fichier audio.'); return; }
        try {
          if (next.size > AUDIO_MAX_BYTES) throw new Error(`« ${next.name} » dépasse 60 Mo. Utilisez un extrait plus court ou un fichier plus léger.`);
          inputUrl = URL.createObjectURL(next);
          file = next;
          inputPlayer.src = inputUrl;
          inputPlayer.hidden = false;
          runBtn.disabled = false;
          setStatus(status, `Fichier chargé : ${next.name} (${formatFileSize(next.size)}).`, 'success');
        } catch (error) {
          clearInput();
          setStatus(status, error?.message || 'Lecture du fichier impossible.', 'error');
        }
      });
      inputPlayer.addEventListener('loadedmetadata', () => {
        if (onMetadata) onMetadata(root, inputPlayer.duration, extraValues());
      });

      async function run() {
        if (!file || busy) return;
        busy = true;
        runBtn.disabled = true;
        resetBtn.disabled = true;
        clearOutput();
        let filter = '';
        try {
          const values = { ...readFields(fields, root), ...extraValues() };
          if (validate) {
            const message = validate(values, root);
            if (message) throw new Error(message);
          }
          filter = getFilter(values, root);
          if (requireFilter && !filter) throw new Error('Ces réglages ne modifient pas l’audio : ajustez-les avant de lancer le traitement.');
          persistPrefs();
          setProgress(0.01);
          setStatus(status, 'Traitement en cours… le moteur se charge au premier usage.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          const result = await runFfmpegJob({
            file,
            bytes,
            outputExt: 'mp3',
            mime: AUDIO_MIME,
            kind: 'audio',
            buildArgs: (inputName, outputName) => audioProcessArgs(inputName, outputName, filter, { bitrate: 192 }),
            progress: (value) => setProgress(value),
          });
          outputBlob = new Blob([result.bytes], { type: AUDIO_MIME });
          outputUrl = URL.createObjectURL(outputBlob);
          outputPlayer.src = outputUrl;
          outputName = `${safeBaseName(file.name, 'audio')}-${suffix}.mp3`;
          panel.hidden = false;
          empty.hidden = true;
          badge.hidden = false;
          badge.textContent = 'MP3 · 192 kbps';
          const details = describe ? describe(values, root) : [];
          stats.innerHTML = [
            ['Fichier source', file.name],
            ['Taille du résultat', formatFileSize(outputBlob.size)],
            ...details,
          ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
          downloadBtn.disabled = false;
          setProgress(1);
          setStatus(status, `Traitement terminé : ${outputName} (${formatFileSize(outputBlob.size)}). Écoutez le résultat puis téléchargez-le.`, 'success');
        } catch (error) {
          clearOutput();
          setStatus(status, error?.message || 'Le traitement audio a échoué. Vérifiez le format du fichier et les réglages.', 'error');
        } finally {
          busy = false;
          runBtn.disabled = !file;
          resetBtn.disabled = false;
          setTimeout(() => { progressWrap.hidden = true; }, 900);
        }
      }

      runBtn.addEventListener('click', run);
      root.querySelectorAll('[data-field]').forEach((el) => {
        const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => { refresh(); persistPrefs(); });
      });
      if (onInit) onInit(root, { refresh, savePrefs: persistPrefs });
      downloadBtn.addEventListener('click', () => {
        if (!outputBlob) return;
        downloadBlob(outputName || 'boussole-audio.mp3', outputBlob);
        showToast('Fichier audio téléchargé');
      });
      resetBtn.addEventListener('click', () => {
        if (busy) return;
        clearInput();
        clearOutput();
        fileInput.value = '';
        resetFields();
        clearPrefs(`audio:${id}`);
        setStatus(status, defaultStatus || 'Choisissez un fichier audio.');
      });
      const prefs = loadPrefs(`audio:${id}`, null);
      applyPrefs(prefs);
      const params = new URLSearchParams(window.location.search);
      if (params.get('reset') === '1') { /* rien : remise à zéro via bouton */ }
      return () => {
        if (inputUrl) URL.revokeObjectURL(inputUrl);
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        inputPlayer.removeAttribute('src');
        outputPlayer.removeAttribute('src');
      };
    },
  };
}

/* ==========================================================================
   1. Audio Speed Changer
   ========================================================================== */

const audioSpeedChanger = audioTool({
  id: 'audio-speed-changer',
  title: 'Audio Speed Changer',
  category: 'Audio et musique',
  icon: 'Gauge',
  accent: 'blue',
  description: 'Accélérez ou ralentissez un fichier audio de 0,25× à 4×, avec ou sans conservation de la hauteur, puis téléchargez un MP3.',
  keywords: ['vitesse', 'speed', 'ralentir', 'accélérer', 'accelérer', 'audio speed', 'atempo', 'podcast', 'timelapse'],
  fields: [
    { id: 'speed', label: 'Vitesse (1 = normale)', type: 'number', default: 1.5, min: 0.25, max: 4, step: 0.05, unit: '×' },
    { id: 'keepPitch', label: 'Conserver la hauteur de la voix (recommandé)', type: 'checkbox', default: true, wide: true },
  ],
  extraHtml: `
    <div class="field">
      <span class="field-label">Vitesses rapides</span>
      <div class="pill-group" role="group" aria-label="Vitesses rapides">
        ${[0.5, 0.75, 1.25, 1.5, 2, 3].map((value) => `<button type="button" class="pill" data-speed-preset="${value}">${String(value).replace('.', ',')}×</button>`).join('')}
      </div>
      <p class="hint" data-med="estimate"></p>
    </div>`,
  buttonLabel: 'Changer la vitesse',
  resultLabel: 'Audio à la nouvelle vitesse',
  suffix: 'vitesse',
  defaultStatus: 'Choisissez un fichier audio puis une vitesse.',
  note: 'La durée du résultat est la durée d’origine divisée par la vitesse. Sans conservation de la hauteur, l’effet « bande magnétique » modifie aussi la voix (plus aiguë en accélérant).',
  getFilter: (values) => speedAudioFilter({ speed: values.speed, keepPitch: values.keepPitch }),
  validate: (values) => (Math.abs(Number(values.speed) - 1) < 0.01 ? 'Choisissez une vitesse différente de 1×.' : ''),
  describe: (values) => [
    ['Vitesse', `${Number(values.speed).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}×`],
    ['Hauteur', values.keepPitch ? 'Conservée (atempo)' : 'Modifiée (effet bande)'],
  ],
  onInit(root, { refresh }) {
    root.querySelectorAll('[data-speed-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        const input = root.querySelector('[data-field="speed"]');
        input.value = button.dataset.speedPreset;
        refresh();
      });
    });
  },
  onMetadata(root, duration) {
    const out = root.querySelector('[data-med="estimate"]');
    const speed = Number(root.querySelector('[data-field="speed"]')?.value) || 1;
    if (out) out.textContent = Number.isFinite(duration) && duration > 0
      ? `Durée d’origine : ${formatDurationText(duration)} → durée estimée : ${formatDurationText(estimateSpeedDuration(duration, speed))} à ${String(speed).replace('.', ',')}×.`
      : '';
  },
  refreshExtra(root) {
    const speed = Number(root.querySelector('[data-field="speed"]')?.value) || 1;
    const estimate = root.querySelector('[data-med="estimate"]');
    const player = root.querySelector('[data-med="input-player"]');
    if (estimate && player && player.duration && Number.isFinite(player.duration)) {
      estimate.textContent = `Durée d’origine : ${formatDurationText(player.duration)} → durée estimée : ${formatDurationText(estimateSpeedDuration(player.duration, speed))} à ${String(speed).replace('.', ',')}×.`;
    }
  },
});

/* ==========================================================================
   2. Audio Reverse
   ========================================================================== */

const audioReverse = audioTool({
  id: 'audio-reverse',
  title: 'Audio Reverse',
  category: 'Audio et musique',
  icon: 'RotateCcw',
  accent: 'ink',
  description: 'Inverse un fichier audio pour l’écouter à l’envers (effet rétro, message caché, création sonore) et téléchargez le résultat en MP3.',
  keywords: ['inverser', 'audio reverse', 'à l’envers', 'reverse', 'effet', 'rétro', 'message caché', 'backmasking'],
  buttonLabel: 'Inverser l’audio',
  resultLabel: 'Audio inversé',
  suffix: 'inverse',
  defaultStatus: 'Choisissez un fichier audio à inverser.',
  note: 'Le son est inversé de la dernière à la première seconde (filtre areverse). Le résultat est réencodé en MP3 à 192 kbps.',
  getFilter: () => 'areverse',
  describe: () => [['Sens', 'Inversé (fin → début)']],
});

/* ==========================================================================
   3. Audio Bass Booster
   ========================================================================== */

const audioBassBooster = audioTool({
  id: 'audio-bass-booster',
  title: 'Audio Bass Booster',
  category: 'Audio et musique',
  icon: 'Headphones',
  accent: 'red',
  description: 'Renforcez les basses d’un fichier audio avec un gain et une fréquence réglables, puis téléchargez le résultat en MP3.',
  keywords: ['basses', 'bass', 'boost', 'renforcer', 'graves', 'subwoofer', 'equalizer', 'audio bass booster', 'gain'],
  extraHtml: `
    <div class="field">
      <div class="field-label-row"><label for="abb-gain">Renfort des basses</label><output class="length-value" data-med="gain-out">8 dB</output></div>
      <input class="range" id="abb-gain" type="range" min="0" max="20" step="1" value="8" data-med="gain" />
    </div>
    <div class="field">
      <div class="field-label-row"><label for="abb-freq">Fréquence de coupure</label><output class="length-value" data-med="freq-out">100 Hz</output></div>
      <input class="range" id="abb-freq" type="range" min="40" max="300" step="10" value="100" data-med="freq" />
      <p class="hint">Les fréquences sous ce seuil sont renforcées. 80–120 Hz convient à la plupart des musiques ; au-delà de 12 dB, le son peut saturer.</p>
    </div>`,
  buttonLabel: 'Renforcer les basses',
  resultLabel: 'Audio avec basses renforcées',
  suffix: 'basses',
  defaultStatus: 'Choisissez un fichier audio à booster.',
  note: 'Filtre « bass » de FFmpeg : un renfort trop fort ou une fréquence trop haute peut faire saturer ou baver le son. Écoutez avant de télécharger.',
  readExtra(root) {
    return { gain: Number(root.querySelector('[data-med="gain"]').value) || 0, freq: Number(root.querySelector('[data-med="freq"]').value) || 100 };
  },
  writeExtra(root, data) {
    root.querySelector('[data-med="gain"]').value = String(clamp(Number(data.gain) || 0, 0, 20));
    root.querySelector('[data-med="freq"]').value = String(clamp(Number(data.freq) || 100, 40, 300));
  },
  resetExtra(root) {
    root.querySelector('[data-med="gain"]').value = '8';
    root.querySelector('[data-med="freq"]').value = '100';
  },
  refreshExtra(root) {
    const gainOut = root.querySelector('[data-med="gain-out"]');
    const freqOut = root.querySelector('[data-med="freq-out"]');
    gainOut.textContent = `${root.querySelector('[data-med="gain"]').value} dB`;
    freqOut.textContent = `${root.querySelector('[data-med="freq"]').value} Hz`;
  },
  onInit(root, { refresh, savePrefs }) {
    ['gain', 'freq'].forEach((name) => root.querySelector(`[data-med="${name}"]`).addEventListener('input', () => { refresh(); savePrefs(); }));
  },
  getFilter: (values) => bassBoostFilter({ gain: values.gain, freq: values.freq }),
  validate: (values) => (Number(values.gain) <= 0 ? 'Choisissez un renfort supérieur à 0 dB, sinon le son ne change pas.' : ''),
  describe: (values) => [['Renfort', `+${Number(values.gain).toLocaleString('fr-FR')} dB`], ['Fréquence', `${Math.round(Number(values.freq))} Hz`]],
});

/* ==========================================================================
   4. Audio Pitch Changer
   ========================================================================== */

const audioPitchChanger = audioTool({
  id: 'audio-pitch-changer',
  title: 'Audio Pitch Changer',
  category: 'Audio et musique',
  icon: 'SlidersHorizontal',
  accent: 'blue',
  description: 'Modifiez la hauteur d’un son de −12 à +12 demi-tons sans changer sa durée, puis téléchargez le résultat en MP3.',
  keywords: ['hauteur', 'pitch', 'ton', 'demi-ton', 'aigu', 'grave', 'voix', 'audio pitch', 'transposer', 'semitones'],
  fields: [
    { id: 'semitones', label: 'Décalage en demi-tons (−12 à +12)', type: 'number', default: 4, min: -12, max: 12, step: 0.5, unit: 'dt' },
  ],
  extraHtml: `
    <div class="field">
      <span class="field-label">Décalages rapides</span>
      <div class="pill-group" role="group" aria-label="Décalages rapides">
        ${[-12, -7, -5, -2, 2, 4, 7, 12].map((value) => `<button type="button" class="pill" data-pitch-preset="${value}">${value > 0 ? '+' : ''}${String(value).replace('.', ',')}</button>`).join('')}
      </div>
      <p class="hint" data-med="pitch-hint"></p>
    </div>`,
  buttonLabel: 'Changer la hauteur',
  resultLabel: 'Audio transposé',
  suffix: 'hauteur',
  defaultStatus: 'Choisissez un fichier audio puis un décalage en demi-tons.',
  note: 'La durée est conservée : le son est rééchantillonné puis recompensé en tempo (asetrate + atempo). Une variation importante peut ajouter de légers artefacts, surtout sur la voix parlée.',
  readExtra(root) { return {}; },
  writeExtra(root) {},
  resetExtra(root) {},
  refreshExtra(root) {
    const semis = Number(root.querySelector('[data-field="semitones"]')?.value) || 0;
    const hint = root.querySelector('[data-med="pitch-hint"]');
    if (hint) {
      const factor = 2 ** (semis / 12);
      hint.textContent = Math.abs(semis) < 0.01
        ? '0 demi-ton : aucun changement de hauteur.'
        : `${semis > 0 ? '+' : ''}${String(semis).replace('.', ',')} demi-ton${Math.abs(semis) > 1 ? 's' : ''} · hauteur ×${factor.toFixed(2).replace('.', ',')} (une octave = 12 demi-tons).`;
    }
  },
  onInit(root, { refresh }) {
    root.querySelectorAll('[data-pitch-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        root.querySelector('[data-field="semitones"]').value = button.dataset.pitchPreset;
        refresh();
      });
    });
  },
  getFilter: (values) => pitchAudioFilter(values.semitones),
  validate: (values) => (Math.abs(Number(values.semitones)) < 0.01 ? 'Choisissez un décalage différent de 0 demi-ton.' : ''),
  describe: (values) => {
    const semis = Number(values.semitones);
    const factor = 2 ** (semis / 12);
    return [['Décalage', `${semis > 0 ? '+' : ''}${String(semis).replace('.', ',')} demi-tons`], ['Hauteur', `×${factor.toFixed(2).replace('.', ',')}`], ['Durée', 'Conservée']];
  },
});

/* ==========================================================================
   5. Audio Equalizer
   ========================================================================== */

export const mediaLabTools = [
  audioSpeedChanger,
  audioReverse,
  audioBassBooster,
  audioPitchChanger,
];
