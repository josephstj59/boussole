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
import { FFMPEG_NOTE, audioTool } from './media-lab.js';

const audioEqualizer = audioTool({
  id: 'audio-equalizer',
  title: 'Audio Equalizer',
  category: 'Audio et musique',
  icon: 'SlidersHorizontal',
  accent: 'yellow',
  description: 'Réglez cinq bandes de fréquences (−12 à +12 dB), appliquez un préréglage (basses, voix, rock…) et téléchargez un MP3 égalisé.',
  keywords: ['égaliseur', 'equalizer', 'eq', 'fréquences', 'bandes', 'basses', 'aigus', 'voix', 'audio equalizer', 'mixage'],
  extraHtml: `
    <div class="field">
      <label for="aeq-preset">Préréglage</label>
      <div class="select-wrap"><select class="select" id="aeq-preset" data-med="preset">
        ${Object.entries(EQ_PRESETS).map(([key, preset]) => `<option value="${key}">${escapeHtml(preset.label)}</option>`).join('')}
      </select>${icon('ChevronDown')}</div>
    </div>
    <div class="lab-eq" role="group" aria-label="Bandes de l’égaliseur">
      ${EQ_BANDS.map((band, index) => `
        <div class="lab-eq__band">
          <output class="lab-eq__value" data-med="eq-out-${index}" for="aeq-band-${index}">0 dB</output>
          <input class="range lab-eq__range" id="aeq-band-${index}" type="range" min="-12" max="12" step="1" value="0" data-eq-band="${index}" aria-label="${escapeHtml(band.label)} — ${escapeHtml(band.hint)}" />
          <span class="lab-eq__label">${escapeHtml(band.label)}</span>
          <small class="lab-eq__hint">${escapeHtml(band.hint)}</small>
        </div>`).join('')}
    </div>`,
  buttonLabel: 'Appliquer l’égaliseur',
  resultLabel: 'Audio égalisé',
  suffix: 'egaliseur',
  defaultStatus: 'Choisissez un fichier audio puis réglez les bandes.',
  note: 'Chaque bande utilise un filtre égaliseur en cloche (facteur Q = 1). Augmentez modérément pour éviter la saturation ; le préréglage « Plat » correspond à 0 dB partout (aucun traitement).',
  readExtra(root) {
    return {
      preset: root.querySelector('[data-med="preset"]').value,
      gains: EQ_BANDS.map((_, index) => Number(root.querySelectorAll('[data-eq-band]')[index].value) || 0),
    };
  },
  writeExtra(root, data) {
    const gains = Array.isArray(data.gains) ? data.gains : [];
    root.querySelectorAll('[data-eq-band]').forEach((input, index) => {
      input.value = String(clamp(Number(gains[index]) || 0, -12, 12));
    });
    if (data.preset && root.querySelector(`[data-med="preset"] option[value="${data.preset}"]`)) root.querySelector('[data-med="preset"]').value = data.preset;
  },
  resetExtra(root) {
    root.querySelector('[data-med="preset"]').value = 'flat';
    root.querySelectorAll('[data-eq-band]').forEach((input) => { input.value = '0'; });
  },
  refreshExtra(root) {
    root.querySelectorAll('[data-eq-band]').forEach((input, index) => {
      const out = root.querySelector(`[data-med="eq-out-${index}"]`);
      const value = Number(input.value) || 0;
      if (out) out.textContent = `${value > 0 ? '+' : ''}${value} dB`;
    });
  },
  onInit(root, { refresh, savePrefs }) {
    const presetSelect = root.querySelector('[data-med="preset"]');
    presetSelect.addEventListener('change', () => {
      const preset = EQ_PRESETS[presetSelect.value];
      if (preset) root.querySelectorAll('[data-eq-band]').forEach((input, index) => { input.value = String(preset.gains[index] ?? 0); });
      refresh();
      savePrefs();
    });
    root.querySelectorAll('[data-eq-band]').forEach((input) => input.addEventListener('input', () => {
      presetSelect.value = 'flat';
      refresh();
      savePrefs();
    }));
  },
  getFilter: (values) => equalizerFilter(values.gains || []),
  validate: (values) => {
    const gains = Array.isArray(values.gains) ? values.gains : [];
    if (!gains.some((gain) => Math.abs(Number(gain)) >= 1)) return 'Tous les curseurs sont à 0 dB : réglez au moins une bande ou choisissez un préréglage.';
    return '';
  },
  describe: (values) => [
    ['Bandes réglées', `${(values.gains || []).filter((gain) => Math.abs(Number(gain)) >= 1).length} / ${EQ_BANDS.length}`],
    ['Réglage', EQ_BANDS.map((band, index) => `${band.label} ${Number(values.gains[index]) > 0 ? '+' : ''}${Number(values.gains[index])}`).join(' · ')],
  ],
});

/* ==========================================================================
   6. Video Reverse
   ========================================================================== */

const videoReverse = {
  id: 'video-reverse',
  title: 'Video Reverse',
  category: 'Vidéo et YouTube',
  icon: 'FlipHorizontal2',
  accent: 'red',
  description: 'Lisez une vidéo à l’envers (image et son) avec FFmpeg local, puis téléchargez le résultat en MP4.',
  keywords: ['vidéo', 'inverser', 'video reverse', 'à l’envers', 'reverse', 'effet', 'montage', 'ffmpeg', 'clip'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="vrev-file">
            <span class="file-drop__icon">${icon('Video')}</span>
            <strong>Choisir une vidéo</strong>
            <small>MP4, WebM, MOV ou MKV · 40 Mo maximum · clip court recommandé</small>
            <input type="file" id="vrev-file" accept="video/*,.mp4,.webm,.mov,.mkv" />
          </label>
          <label class="check lab-check"><input type="checkbox" id="vrev-audio" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Inverser aussi le son</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-vrev="run" disabled>${icon('RotateCcw')}<span>Inverser la vidéo</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-vrev="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <div class="lab-progress" data-vrev="progress-wrap" hidden><span data-vrev="progress-bar" style="width:0%"></span></div>
          <p class="plus-status" data-vrev="status" role="status" aria-live="polite">Choisissez une vidéo à lire à l’envers.</p>
          <video class="lab-video-player" data-vrev="input-player" controls muted playsinline hidden></video>
          <div class="note">${icon('Info')}<p>L’inversion charge toute la vidéo en mémoire : privilégiez un clip de moins de 30 secondes ou de faible résolution. Le résultat est réencodé en MP4 (H.264 + AAC). Si la vidéo n’a pas de piste audio, décochez l’option ou laissez Boussole réessayer automatiquement.</p></div>
          <div class="note">${icon('ShieldCheck')}<p>${FFMPEG_NOTE}</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Vidéo inversée</span><span class="result-badge" data-vrev="badge" hidden></span></div>
          <div class="img-placeholder" data-vrev="empty">
            <span class="img-placeholder__icon">${icon('Video')}</span>
            <strong>Rien à lire pour l’instant</strong>
            <p>Choisissez une vidéo puis lancez l’inversion.</p>
          </div>
          <div data-vrev="panel" hidden>
            <video class="lab-video-player" data-vrev="output-player" controls playsinline></video>
            <div class="img-stats" data-vrev="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-vrev="download">${icon('Download')}<span>Télécharger la vidéo (MP4)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-vrev="${name}"]`);
    const fileInput = root.querySelector('#vrev-file');
    const audioCheck = root.querySelector('#vrev-audio');
    const runBtn = q('run');
    const resetBtn = q('reset');
    const status = q('status');
    const progressWrap = q('progress-wrap');
    const progressBar = q('progress-bar');
    const inputPlayer = q('input-player');
    const outputPlayer = q('output-player');
    const empty = q('empty');
    const panel = q('panel');
    const badge = q('badge');
    const stats = q('stats');
    const downloadBtn = q('download');
    let file = null;
    let inputUrl = '';
    let outputUrl = '';
    let outputBlob = null;
    let outputName = '';
    let busy = false;

    function clearInput() {
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      inputUrl = '';
      file = null;
      inputPlayer.removeAttribute('src');
      inputPlayer.load?.();
      inputPlayer.hidden = true;
      runBtn.disabled = true;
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
      stats.innerHTML = '';
      downloadBtn.disabled = true;
    }
    const setProgress = (value) => {
      progressBar.style.width = `${clamp(Math.round(value * 100), 0, 100)}%`;
      progressWrap.hidden = false;
    };

    fileInput.addEventListener('change', () => {
      clearOutput();
      clearInput();
      const next = fileInput.files?.[0];
      if (!next) { setStatus(status, 'Choisissez une vidéo à lire à l’envers.'); return; }
      if (next.size > 40 * 1024 * 1024) { setStatus(status, `« ${next.name} » dépasse 40 Mo. Utilisez un clip plus court ou plus léger.`, 'error'); return; }
      file = next;
      inputUrl = URL.createObjectURL(next);
      inputPlayer.src = inputUrl;
      inputPlayer.hidden = false;
      runBtn.disabled = false;
      setStatus(status, `Vidéo chargée : ${next.name} (${formatFileSize(next.size)}).`, 'success');
    });

    async function run() {
      if (!file || busy) return;
      busy = true;
      runBtn.disabled = true;
      resetBtn.disabled = true;
      clearOutput();
      setStatus(status, 'Inversion en cours… le moteur se charge au premier usage.');
      setProgress(0.01);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let withAudio = audioCheck.checked;
        let result;
        let audioNote = '';
        try {
          result = await runFfmpegJob({
            file, bytes, outputExt: 'mp4', mime: 'video/mp4', kind: 'video',
            buildArgs: (inputName, outputName) => videoReverseArgs(inputName, outputName, { withAudio }),
            progress: setProgress,
          });
        } catch (firstError) {
          const log = firstError?.engineLog || '';
          if (withAudio && /matches no streams|does not contain any stream|areverse|audio/i.test(log)) {
            withAudio = false;
            audioNote = 'La vidéo ne contient pas de piste audio lisible : seul l’image a été inversée. ';
            setStatus(status, 'Aucune piste audio exploitable : nouvelle tentative sans le son…');
            result = await runFfmpegJob({
              file, bytes, outputExt: 'mp4', mime: 'video/mp4', kind: 'video',
              buildArgs: (inputName, outputName) => videoReverseArgs(inputName, outputName, { withAudio: false }),
              progress: setProgress,
            });
          } else {
            throw firstError;
          }
        }
        outputBlob = new Blob([result.bytes], { type: 'video/mp4' });
        outputUrl = URL.createObjectURL(outputBlob);
        outputPlayer.src = outputUrl;
        outputName = `${safeBaseName(file.name, 'video')}-inverse.mp4`;
        panel.hidden = false;
        empty.hidden = true;
        badge.hidden = false;
        badge.textContent = 'MP4';
        stats.innerHTML = [
          ['Source', file.name],
          ['Résultat', formatFileSize(outputBlob.size)],
          ['Audio', withAudio ? 'Inversé avec l’image' : 'Sans audio'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setProgress(1);
        setStatus(status, `${audioNote}Vidéo inversée prête (${formatFileSize(outputBlob.size)}). Écoutez et vérifiez puis téléchargez le MP4.`, 'success');
      } catch (error) {
        clearOutput();
        setStatus(status, error?.message || 'L’inversion de la vidéo a échoué. Essayez un clip plus court ou plus léger.', 'error');
      } finally {
        busy = false;
        runBtn.disabled = !file;
        resetBtn.disabled = false;
        setTimeout(() => { progressWrap.hidden = true; }, 900);
      }
    }
    runBtn.addEventListener('click', run);
    downloadBtn.addEventListener('click', () => {
      if (!outputBlob) return;
      downloadBlob(outputName || 'boussole-video-inversee.mp4', outputBlob);
      showToast('Vidéo téléchargée');
    });
    resetBtn.addEventListener('click', () => {
      if (busy) return;
      clearInput();
      clearOutput();
      fileInput.value = '';
      audioCheck.checked = true;
      setStatus(status, 'Choisissez une vidéo à lire à l’envers.');
    });
    return () => {
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      if (outputUrl) URL.revokeObjectURL(outputUrl);
      inputPlayer.removeAttribute('src');
      outputPlayer.removeAttribute('src');
    };
  },
};

/* ==========================================================================
   7. Video Frame Extractor
   ========================================================================== */

export const mediaLabTools2 = [
  audioEqualizer,
  videoReverse,
];
