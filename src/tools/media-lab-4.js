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
import { VIDEO_MAX_BYTES, FFMPEG_NOTE } from './media-lab.js';

const videoLoopGenerator = {
  id: 'video-loop-generator',
  title: 'Video Loop Generator',
  category: 'Vidéo et YouTube',
  icon: 'Repeat',
  accent: 'yellow',
  description: 'Créez une vidéo en boucle parfaite : répétition rapide ou aller-retour (lecture inversée) pour un raccord sans coupure, avec export MP4 ou WebM.',
  keywords: ['boucle', 'loop', 'répéter', 'repeat', 'aller-retour', 'palindrome', 'vidéo', 'video loop', 'fond animé'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="vlg-file">
            <span class="file-drop__icon">${icon('Video')}</span>
            <strong>Choisir une vidéo</strong>
            <small>MP4, WebM, MOV ou MKV · 50 Mo maximum · clip court recommandé</small>
            <input type="file" id="vlg-file" accept="video/*,.mp4,.webm,.mov,.mkv" />
          </label>
          <div class="control-grid">
            <div class="field">
              <label for="vlg-mode">Type de boucle</label>
              <div class="select-wrap"><select class="select" id="vlg-mode" data-vlg="mode">
                <option value="repeat">Répétition (lecture → lecture → …)</option>
                <option value="palindrome">Aller-retour (lecture → lecture inversée)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field" data-vlg="loops-wrap">
              <label for="vlg-loops">Nombre de répétitions</label>
              <div class="control"><input class="input" id="vlg-loops" type="number" min="2" max="8" step="1" value="3" data-vlg="loops" /><span class="control__suffix">×</span></div>
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="vlg-audio" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Conserver et inverser aussi le son (aller-retour)</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-vlg="run" disabled>${icon('Repeat')}<span>Créer la boucle</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-vlg="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <div class="lab-progress" data-vlg="progress-wrap" hidden><span data-vlg="progress-bar" style="width:0%"></span></div>
          <p class="plus-status" data-vlg="status" role="status" aria-live="polite">Choisissez une vidéo pour créer une boucle.</p>
          <video class="lab-video-player" data-vlg="input-player" controls muted playsinline hidden></video>
          <div class="note">${icon('Info')}<p><strong>Répétition :</strong> la vidéo est enchaînée plusieurs fois sans réencodage quand le format le permet (rapide). <strong>Aller-retour :</strong> la lecture normale est suivie de la lecture inversée, ce qui donne une boucle parfaitement continue ; la vidéo est réencodée et chargée en mémoire. Formats de sortie : format d’origine pour la répétition, MP4 pour l’aller-retour.</p></div>
          <div class="note">${icon('ShieldCheck')}<p>${FFMPEG_NOTE}</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Vidéo en boucle</span><span class="result-badge" data-vlg="badge" hidden></span></div>
          <div class="img-placeholder" data-vlg="empty">
            <span class="img-placeholder__icon">${icon('Repeat')}</span>
            <strong>Rien à lire pour l’instant</strong>
            <p>Choisissez une vidéo puis créez la boucle.</p>
          </div>
          <div data-vlg="panel" hidden>
            <video class="lab-video-player" data-vlg="output-player" controls playsinline loop></video>
            <div class="img-stats" data-vlg="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-vlg="download">${icon('Download')}<span>Télécharger la boucle</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-vlg="${name}"]`);
    const fileInput = root.querySelector('#vlg-file');
    const modeSel = q('mode');
    const loopsWrap = q('loops-wrap');
    const loopsInput = q('loops');
    const audioCheck = root.querySelector('#vlg-audio');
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
    let outputMime = 'video/mp4';
    let busy = false;

    function toggleMode() {
      loopsWrap.hidden = modeSel.value === 'palindrome';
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
      if (!next) { setStatus(status, 'Choisissez une vidéo pour créer une boucle.'); return; }
      if (next.size > VIDEO_MAX_BYTES) { setStatus(status, `« ${next.name} » dépasse 50 Mo. Utilisez un clip plus court ou plus léger.`, 'error'); return; }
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
      setProgress(0.01);
      setStatus(status, 'Création de la boucle… le moteur se charge au premier usage.');
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        let result;
        let actualMode = modeSel.value;
        let actualLoops = clamp(Math.round(Number(loopsInput.value) || 2), 2, 8);
        let note = '';
        if (modeSel.value === 'repeat') {
          const copyExt = ['mp4', 'webm', 'mov', 'mkv'].includes(ext) ? ext : 'mp4';
          try {
            if (copyExt === 'mp4' && !['mp4', 'mov', 'mkv'].includes(ext)) throw new Error('copy-unsupported');
            const copyResult = await runFfmpegJob({
              file, bytes, outputExt: copyExt, mime: `video/${copyExt === 'mov' ? 'quicktime' : copyExt}`, kind: 'video',
              buildArgs: (inputName, outputName) => videoLoopArgs(inputName, outputName, { mode: 'repeat', loops: actualLoops }),
              progress: setProgress,
            });
            result = copyResult;
            outputMime = copyExt === 'webm' ? 'video/webm' : 'video/mp4';
          } catch (copyError) {
            setProgress(0.05);
            setStatus(status, 'La copie directe n’est pas possible pour ce fichier : réencodage en MP4…');
            result = await runFfmpegJob({
              file, bytes, outputExt: 'mp4', mime: 'video/mp4', kind: 'video',
              buildArgs: (inputName, outputName) => videoLoopReencodeArgs(inputName, outputName, { loops: actualLoops }),
              progress: setProgress,
            });
            outputMime = 'video/mp4';
            note = 'Le format source ne permettait pas une copie directe : la boucle a été réencodée en MP4. ';
          }
        } else {
          const withAudio = audioCheck.checked;
          try {
            result = await runFfmpegJob({
              file, bytes, outputExt: 'mp4', mime: 'video/mp4', kind: 'video',
              buildArgs: (inputName, outputName) => videoLoopArgs(inputName, outputName, { mode: 'palindrome', withAudio }),
              progress: setProgress,
            });
          } catch (audioError) {
            const log = audioError?.engineLog || '';
            if (withAudio && /matches no streams|does not contain any stream|audio/i.test(log)) {
              setStatus(status, 'Aucune piste audio exploitable : nouvelle tentative sans le son…');
              result = await runFfmpegJob({
                file, bytes, outputExt: 'mp4', mime: 'video/mp4', kind: 'video',
                buildArgs: (inputName, outputName) => videoLoopArgs(inputName, outputName, { mode: 'palindrome', withAudio: false }),
                progress: setProgress,
              });
              note = 'La vidéo ne contient pas de piste audio lisible : l’aller-retour est muet. ';
            } else {
              throw audioError;
            }
          }
          outputMime = 'video/mp4';
          actualLoops = 2;
        }
        outputBlob = new Blob([result.bytes], { type: outputMime });
        outputUrl = URL.createObjectURL(outputBlob);
        outputPlayer.src = outputUrl;
        const outExt = result.ext;
        outputName = `${safeBaseName(file.name, 'video')}-boucle.${outExt}`;
        panel.hidden = false;
        empty.hidden = true;
        badge.hidden = false;
        badge.textContent = actualMode === 'repeat' ? `${actualLoops} ×` : 'Aller-retour';
        stats.innerHTML = [
          ['Source', file.name],
          ['Mode', actualMode === 'repeat' ? `Répétition ×${actualLoops}` : 'Aller-retour (normal + inversé)'],
          ['Résultat', formatFileSize(outputBlob.size)],
          ['Format', outExt.toUpperCase()],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadBtn.disabled = false;
        setProgress(1);
        setStatus(status, `${note}Boucle prête (${formatFileSize(outputBlob.size)}, ${outExt.toUpperCase()}). La lecture boucle automatiquement pour vérifier le raccord.`, 'success');
      } catch (error) {
        clearOutput();
        setStatus(status, error?.message || 'Création de la boucle impossible. Essayez un clip plus court ou l’autre type de boucle.', 'error');
      } finally {
        busy = false;
        runBtn.disabled = !file;
        resetBtn.disabled = false;
        setTimeout(() => { progressWrap.hidden = true; }, 900);
      }
    }
    runBtn.addEventListener('click', run);
    modeSel.addEventListener('change', toggleMode);
    downloadBtn.addEventListener('click', () => {
      if (!outputBlob) return;
      downloadBlob(outputName || 'boussole-boucle.mp4', outputBlob);
      showToast('Vidéo en boucle téléchargée');
    });
    resetBtn.addEventListener('click', () => {
      if (busy) return;
      clearInput();
      clearOutput();
      fileInput.value = '';
      modeSel.value = 'repeat';
      loopsInput.value = '3';
      audioCheck.checked = true;
      toggleMode();
      setStatus(status, 'Choisissez une vidéo pour créer une boucle.');
    });
    toggleMode();
    return () => {
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      if (outputUrl) URL.revokeObjectURL(outputUrl);
      inputPlayer.removeAttribute('src');
      outputPlayer.removeAttribute('src');
    };
  },
};

export const mediaLabTools4 = [
  videoLoopGenerator,
];
