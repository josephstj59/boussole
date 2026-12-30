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

const videoFrameExtractor = {
  id: 'video-frame-extractor',
  title: 'Video Frame Extractor',
  category: 'Vidéo et YouTube',
  icon: 'Frame',
  accent: 'blue',
  description: 'Extrayez des images d’une vidéo à intervalle régulier ou à un instant précis, affichez-les et téléchargez-les en PNG, JPEG ou ZIP.',
  keywords: ['extraire', 'images', 'frame', 'capture', 'vignettes', 'vidéo', 'video frame extractor', 'miniatures', 'zip'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="vfe-file">
            <span class="file-drop__icon">${icon('Video')}</span>
            <strong>Choisir une vidéo</strong>
            <small>MP4 (H.264), WebM ou format lu par votre navigateur · 200 Mo maximum · aucun envoi</small>
            <input type="file" id="vfe-file" accept="video/*,.mp4,.webm,.mov,.m4v,.ogv" />
          </label>
          <div class="control-grid">
            <div class="field">
              <label for="vfe-mode">Mode d’extraction</label>
              <div class="select-wrap"><select class="select" id="vfe-mode" data-vfe="mode">
                <option value="interval">Intervalle régulier</option>
                <option value="single">Un instant précis</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field" data-vfe="interval-wrap">
              <label for="vfe-interval">Toutes les…</label>
              <div class="control"><input class="input" id="vfe-interval" type="number" min="0.2" max="600" step="0.1" value="2" data-vfe="interval" /><span class="control__suffix">s</span></div>
            </div>
            <div class="field" data-vfe="timestamp-wrap" hidden>
              <label for="vfe-timestamp">Instant</label>
              <div class="control"><input class="input" id="vfe-timestamp" type="number" min="0" max="86400" step="0.1" value="1" data-vfe="timestamp" /><span class="control__suffix">s</span></div>
            </div>
            <div class="field">
              <label for="vfe-max">Nombre maximal d’images</label>
              <div class="control"><input class="input" id="vfe-max" type="number" min="1" max="40" step="1" value="12" data-vfe="max" /><span class="control__suffix">img.</span></div>
            </div>
            <div class="field">
              <label for="vfe-width">Largeur des images</label>
              <div class="select-wrap"><select class="select" id="vfe-width" data-vfe="width">
                <option value="640">640 px</option>
                <option value="960" selected>960 px</option>
                <option value="1280">1280 px</option>
                <option value="0">Originale (max 1920)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="vfe-format">Format</label>
              <div class="select-wrap"><select class="select" id="vfe-format" data-vfe="format">
                <option value="png">PNG (sans perte)</option>
                <option value="jpeg">JPEG (plus léger)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-vfe="run" disabled>${icon('Frame')}<span>Extraire les images</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-vfe="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-vfe="status" role="status" aria-live="polite">Choisissez une vidéo pour extraire des images.</p>
          <video class="lab-video-player" data-vfe="video" controls muted playsinline preload="metadata" hidden></video>
          <div class="note">${icon('Info')}<p>La lecture et la capture se font dans votre navigateur (élément vidéo + canvas). Les formats protégés par DRM ou non pris en charge (certains codecs HEVC) ne peuvent pas être lus. L’instant capturé est précis à l’image près sur les navigateurs récents ; l’extraction est limitée à 40 images pour préserver la mémoire.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Images extraites</span><span class="result-badge" data-vfe="badge" hidden></span></div>
          <div class="img-placeholder" data-vfe="empty">
            <span class="img-placeholder__icon">${icon('Frame')}</span>
            <strong>Aucune image extraite</strong>
            <p>Choisissez une vidéo, réglez l’intervalle puis cliquez sur « Extraire les images ».</p>
          </div>
          <div data-vfe="panel" hidden>
            <div class="lab-frame-grid" data-vfe="gallery"></div>
            <div class="plus-actions" style="margin-top:10px">
              <button type="button" class="btn btn--ink btn--sm" data-vfe="zip">${icon('Download')}<span>Tout télécharger (ZIP)</span></button>
            </div>
            <p class="hint" style="margin-top:6px">Chaque vignette peut aussi être téléchargée séparément.</p>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-vfe="${name}"]`);
    const fileInput = root.querySelector('#vfe-file');
    const modeSel = q('mode');
    const intervalWrap = q('interval-wrap');
    const timestampWrap = q('timestamp-wrap');
    const runBtn = q('run');
    const resetBtn = q('reset');
    const status = q('status');
    const video = q('video');
    const empty = q('empty');
    const panel = q('panel');
    const badge = q('badge');
    const gallery = q('gallery');
    const zipBtn = q('zip');
    let inputUrl = '';
    let duration = 0;
    let frames = [];
    let busy = false;

    const revokeFrames = () => {
      frames.forEach((frame) => { try { URL.revokeObjectURL(frame.url); } catch { /* ignoré */ } });
      frames = [];
    };
    function clearFrames() {
      revokeFrames();
      gallery.innerHTML = '';
      panel.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
      zipBtn.disabled = true;
    }
    function toggleMode() {
      const single = modeSel.value === 'single';
      timestampWrap.hidden = !single;
      intervalWrap.hidden = single;
    }
    modeSel.addEventListener('change', toggleMode);

    fileInput.addEventListener('change', () => {
      clearFrames();
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      inputUrl = '';
      duration = 0;
      video.removeAttribute('src');
      video.load?.();
      video.hidden = true;
      runBtn.disabled = true;
      const file = fileInput.files?.[0];
      if (!file) { setStatus(status, 'Choisissez une vidéo pour extraire des images.'); return; }
      if (file.size > 200 * 1024 * 1024) { setStatus(status, `« ${file.name} » dépasse 200 Mo. Utilisez une vidéo plus légère.`, 'error'); return; }
      inputUrl = URL.createObjectURL(file);
      video.src = inputUrl;
      video.hidden = false;
      setStatus(status, `Lecture des informations de « ${file.name} »…`);
    });
    video.addEventListener('loadedmetadata', () => {
      duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (!duration) {
        setStatus(status, 'Durée de la vidéo inconnue : ce format n’est peut-être pas lisible par votre navigateur.', 'error');
        return;
      }
      runBtn.disabled = false;
      setStatus(status, `Vidéo prête : ${frameLabel(duration)} · ${video.videoWidth} × ${video.videoHeight} px.`, 'success');
      q('timestamp').max = String(Math.max(0, duration - 0.05));
    });
    video.addEventListener('error', () => {
      if (!inputUrl) return;
      runBtn.disabled = true;
      setStatus(status, 'Votre navigateur ne peut pas décoder cette vidéo. Essayez un MP4 H.264 ou un WebM.', 'error');
    });

    const seek = (time) => new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; cleanup(); reject(new Error('La vidéo met trop de temps à se positionner. Réessayez avec un fichier plus léger.')); } }, 8000);
      const onSeeked = () => { if (settled) return; settled = true; cleanup(); resolve(); };
      const onError = () => { if (settled) return; settled = true; cleanup(); reject(new Error('Positionnement impossible dans la vidéo.')); };
      function cleanup() { clearTimeout(timer); video.removeEventListener('seeked', onSeeked); video.removeEventListener('error', onError); }
      video.addEventListener('seeked', onSeeked, { once: true });
      video.addEventListener('error', onError, { once: true });
      video.currentTime = Math.min(Math.max(0, time), Math.max(0, duration - 0.04));
    });

    async function run() {
      if (!inputUrl || !duration || busy) return;
      busy = true;
      runBtn.disabled = true;
      resetBtn.disabled = true;
      clearFrames();
      try {
        const times = planFrameTimestamps(duration, {
          mode: modeSel.value,
          interval: Number(q('interval').value) || 2,
          timestamp: Number(q('timestamp').value) || 0,
          maxFrames: Number(q('max').value) || 12,
        });
        if (modeSel.value === 'interval') {
          const interval = Math.max(0.1, Number(q('interval').value) || 2);
          const wanted = Math.floor(Math.max(0, duration - 0.05) / interval) + 1;
          if (wanted > times.length) {
            setStatus(status, `La vidéo donnerait ${wanted} images : l’extraction est limitée à ${times.length} (augmentez l’intervalle pour couvrir toute la vidéo).`);
          }
        }
        const requestedWidth = Number(q('width').value) || 0;
        const maxWidth = requestedWidth > 0 ? requestedWidth : Math.min(1920, video.videoWidth);
        const width = Math.max(16, Math.min(maxWidth, video.videoWidth));
        const height = Math.max(16, Math.round(width * (video.videoHeight / video.videoWidth)));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const jpeg = q('format').value === 'jpeg';
        const mime = jpeg ? 'image/jpeg' : 'image/png';
        const ext = jpeg ? 'jpg' : 'png';
        for (let index = 0; index < times.length; index += 1) {
          setStatus(status, `Extraction de l’image ${index + 1} / ${times.length} (${frameLabel(times[index])})…`);
          await seek(times[index]);
          ctx.fillStyle = jpeg ? '#ffffff' : 'rgba(0,0,0,0)';
          if (jpeg) ctx.fillRect(0, 0, width, height);
          ctx.drawImage(video, 0, 0, width, height);
          const blob = await canvasToBlob(canvas, mime, 0.9);
          const url = URL.createObjectURL(blob);
          const label = frameLabel(times[index]).replace(':', 'm').replace('.', 's');
          const frame = { time: times[index], blob, url, name: `image-${String(index + 1).padStart(2, '0')}-${label}.${ext}`, label: frameLabel(times[index]) };
          frames.push(frame);
          const item = document.createElement('div');
          item.className = 'lab-frame-item';
          item.innerHTML = `<img src="${url}" alt="Image extraite à ${escapeHtml(frame.label)}" loading="lazy" /><div class="lab-frame-item__bar"><span>${escapeHtml(frame.label)}</span><button type="button" class="lab-link" data-frame-dl="${frames.length - 1}">Télécharger</button></div>`;
          gallery.appendChild(item);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        panel.hidden = false;
        empty.hidden = true;
        badge.hidden = false;
        badge.textContent = `${frames.length} image${frames.length > 1 ? 's' : ''}`;
        zipBtn.disabled = frames.length === 0;
        setStatus(status, `${frames.length} image${frames.length > 1 ? 's' : ''} extraite${frames.length > 1 ? 's' : ''} (${width} × ${height} px, ${jpeg ? 'JPEG' : 'PNG'}). Téléchargez-les une par une ou en ZIP.`, 'success');
      } catch (error) {
        clearFrames();
        setStatus(status, error?.message || 'Extraction des images impossible.', 'error');
      } finally {
        busy = false;
        runBtn.disabled = !inputUrl || !duration;
        resetBtn.disabled = false;
      }
    }

    gallery.addEventListener('click', (event) => {
      const button = event.target.closest('[data-frame-dl]');
      if (!button) return;
      const frame = frames[Number(button.dataset.frameDl)];
      if (!frame) return;
      downloadBlob(frame.name, frame.blob);
      showToast(`Image ${frame.label} téléchargée`);
    });
    zipBtn.addEventListener('click', async () => {
      if (!frames.length) return;
      zipBtn.disabled = true;
      setStatus(status, 'Création de l’archive ZIP…');
      try {
        const { zipSync } = await import('fflate');
        const files = {};
        for (const frame of frames) files[frame.name] = new Uint8Array(await frame.blob.arrayBuffer());
        const zipped = zipSync(files, { level: 0 });
        downloadBlob(`boussole-images-video-${frames.length}.zip`, new Blob([zipped], { type: 'application/zip' }));
        setStatus(status, `Archive ZIP téléchargée (${frames.length} images).`, 'success');
        showToast('Archive ZIP téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Création de l’archive ZIP impossible.', 'error');
      } finally {
        zipBtn.disabled = frames.length === 0;
      }
    });
    runBtn.addEventListener('click', run);
    resetBtn.addEventListener('click', () => {
      if (busy) return;
      clearFrames();
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      inputUrl = '';
      duration = 0;
      fileInput.value = '';
      video.removeAttribute('src');
      video.load?.();
      video.hidden = true;
      runBtn.disabled = true;
      modeSel.value = 'interval';
      toggleMode();
      q('interval').value = '2';
      q('timestamp').value = '1';
      q('max').value = '12';
      q('width').value = '960';
      q('format').value = 'png';
      setStatus(status, 'Choisissez une vidéo pour extraire des images.');
    });
    toggleMode();
    return () => {
      clearFrames();
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      video.removeAttribute('src');
      video.load?.();
    };
  },
};

/* ==========================================================================
   8. Video Loop Generator
   ========================================================================== */

export const mediaLabTools3 = [
  videoFrameExtractor,
];
