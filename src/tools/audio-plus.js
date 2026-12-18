import {
  icon, escapeHtml, copyText, copyButton, showToast, formatFileSize, debounce,
} from '../lib/ui.js';
import { downloadBlob, downloadText } from '../lib/toolkit.js';
import {
  mixToMono, waveformPeaks, detectSilences, formatAudioTime,
} from '../lib/audio-tools.js';

/* ==========================================================================
   Vague « Audio » — 2 nouveaux outils, décodage Web Audio 100 % local.
   ========================================================================== */

const MAX_AUDIO_BYTES = 60 * 1024 * 1024;

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

const decodeAudioFile = async (file) => {
  if (!file) throw new Error('Choisissez un fichier audio.');
  if (file.size > MAX_AUDIO_BYTES) throw new Error(`« ${file.name} » dépasse 60 Mo. Utilisez un extrait plus court.`);
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) throw new Error('Ce navigateur ne prend pas en charge le décodage audio (Web Audio).');
  const context = new AudioCtor();
  try {
    const buffer = await file.arrayBuffer();
    const audio = await context.decodeAudioData(buffer.slice(0));
    const channels = [];
    for (let index = 0; index < audio.numberOfChannels; index += 1) channels.push(audio.getChannelData(index));
    const mono = mixToMono(channels);
    return { audio, mono, channels: audio.numberOfChannels, sampleRate: audio.sampleRate, duration: audio.duration };
  } catch (error) {
    const message = error?.name === 'EncodingError' || /decode/i.test(error?.message || '')
      ? 'Ce fichier audio n’a pas pu être décodé. Formats usuels acceptés : MP3, WAV, OGG, M4A, FLAC selon le navigateur.'
      : (error?.message || 'Décodage audio impossible.');
    throw new Error(message);
  } finally {
    if (typeof context.close === 'function') context.close().catch(() => {});
  }
};

const WAVE_STYLES = {
  neon: { label: 'Bleu néon sur nuit', background: '#10131a', wave: '#58f5ff', center: 'rgba(255,255,255,.18)', text: '#e6fbff' },
  amber: { label: 'Ambre sur brun', background: '#1f1712', wave: '#ffc857', center: 'rgba(255,255,255,.16)', text: '#fff3dc' },
  paper: { label: 'Encre sur papier', background: '#f4f1e9', wave: '#111111', center: 'rgba(17,17,17,.20)', text: '#111111' },
  rose: { label: 'Rose sur prune', background: '#241326', wave: '#ff7ac8', center: 'rgba(255,255,255,.16)', text: '#ffe6f6' },
};

function drawWaveform(canvas, peaks, { style = 'neon', silenceSegments = [], duration = 0 } = {}) {
  const palette = WAVE_STYLES[style] || WAVE_STYLES.neon;
  const width = 1200;
  const height = 360;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);
  const mid = height / 2;
  const amp = height * 0.42;

  // Zones de silence (pour le détecteur).
  if (silenceSegments.length && duration > 0) {
    ctx.fillStyle = 'rgba(240, 68, 45, 0.22)';
    silenceSegments.forEach((segment) => {
      const x = (segment.start / duration) * width;
      const w = Math.max(1, ((segment.end - segment.start) / duration) * width);
      ctx.fillRect(x, 0, w, height);
    });
  }

  ctx.strokeStyle = palette.center;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, mid + 0.5);
  ctx.lineTo(width, mid + 0.5);
  ctx.stroke();

  // Lignes verticales fines (une par colonne de pixels, agrégées depuis les peaks).
  ctx.fillStyle = palette.wave;
  const count = peaks.length;
  const barWidth = width / count;
  peaks.forEach((peak, index) => {
    const top = mid - Math.max(0, peak.max) * amp;
    const bottom = mid - Math.min(0, peak.min) * amp;
    const h = Math.max(1.5, bottom - top);
    ctx.fillRect(index * barWidth, top, Math.max(1, barWidth * 0.72), h);
  });

  // Quelques repères de temps.
  if (duration > 0) {
    ctx.fillStyle = palette.text;
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    const steps = 5;
    for (let index = 0; index <= steps; index += 1) {
      const x = (index / steps) * (width - 12) + 6;
      const label = formatAudioTime((duration / steps) * index).replace(/\.\d+$/, '');
      ctx.textAlign = index === 0 ? 'left' : index === steps ? 'right' : 'center';
      ctx.fillText(label, x, height - 10);
    }
  }
}

/* ==========================================================================
   1. Audio Waveform Generator
   ========================================================================== */

const audioWaveform = {
  id: 'audio-waveform',
  title: 'Audio Waveform Generator',
  category: 'Audio et musique',
  icon: 'Activity',
  accent: 'blue',
  description: 'Affichez la forme d’onde d’un fichier audio et téléchargez-la en image PNG, sans envoyer le son sur un serveur.',
  keywords: ['audio', 'waveform', 'forme d’onde', 'onde', 'son', 'mp3', 'wav', 'graphique', 'audio waveform'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="aw-file">
            <span class="file-drop__icon">${icon('Music')}</span>
            <strong>Choisir un fichier audio</strong>
            <small>MP3, WAV, OGG, M4A, FLAC ou WebM · 60 Mo maximum · décodage local</small>
            <input type="file" id="aw-file" accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.flac,.webm" />
          </label>
          <div class="field">
            <label for="aw-style">Style de la forme d’onde</label>
            <div class="select-wrap"><select class="select" id="aw-style">
              ${Object.entries(WAVE_STYLES).map(([id, palette]) => `<option value="${id}">${escapeHtml(palette.label)}</option>`).join('')}
            </select>${icon('ChevronDown')}</div>
          </div>
          <p class="plus-status" data-aw="status" role="status" aria-live="polite">Aucun fichier audio sélectionné.</p>
          <audio class="plus-audio-player" data-aw="player" controls hidden></audio>
          <div class="note">${icon('ShieldCheck')}<p>Le son est décodé dans votre navigateur. Certains formats (FLAC, M4A) dépendent des capacités de votre navigateur ; un message clair s’affiche si le décodage échoue.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Forme d’onde</span><span class="result-badge" data-aw="badge" hidden></span></div>
          <div class="img-placeholder" data-aw="empty">
            <span class="img-placeholder__icon">${icon('Activity')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez un fichier audio pour afficher sa forme d’onde.</p>
          </div>
          <div data-aw="panel" hidden>
            <div class="plus-wave-wrap"><canvas data-aw="canvas"></canvas></div>
            <div class="img-stats" data-aw="stats"></div>
            <button type="button" class="btn btn--ink btn--block" data-aw="download">${icon('Download')}<span>Télécharger la forme d’onde (PNG)</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-aw="${name}"]`);
    const fileInput = root.querySelector('#aw-file');
    const styleSelect = root.querySelector('#aw-style');
    const status = q('status');
    const player = q('player');
    const empty = q('empty');
    const panel = q('panel');
    const canvas = q('canvas');
    const stats = q('stats');
    const badge = q('badge');
    const downloadBtn = q('download');
    let current = null;
    let peaks = [];
    let playerUrl = '';

    function redraw() {
      if (!current) return;
      drawWaveform(canvas, peaks, { style: styleSelect.value, duration: current.duration });
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (playerUrl) URL.revokeObjectURL(playerUrl);
      playerUrl = '';
      current = null;
      peaks = [];
      panel.hidden = true;
      badge.hidden = true;
      player.hidden = true;
      empty.hidden = false;
      setStatus(status, `Décodage de « ${file.name} »…`);
      try {
        const decoded = await decodeAudioFile(file);
        current = { ...decoded, file };
        peaks = waveformPeaks(decoded.mono, 1200);
        let peak = 0;
        const step = Math.max(1, Math.floor(decoded.mono.length / 400000));
        for (let index = 0; index < decoded.mono.length; index += step) {
          const value = Math.abs(decoded.mono[index]);
          if (value > peak) peak = value;
        }
        const peakDb = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
        playerUrl = URL.createObjectURL(file);
        player.src = playerUrl;
        player.hidden = false;
        redraw();
        stats.innerHTML = [
          ['Durée', formatAudioTime(decoded.duration)],
          ['Fréquence de décodage', `${(decoded.sampleRate / 1000).toFixed(1)} kHz`],
          ['Canaux', decoded.channels === 1 ? 'Mono' : decoded.channels === 2 ? 'Stéréo' : `${decoded.channels} canaux`],
          ['Crête', Number.isFinite(peakDb) ? `${peakDb.toFixed(1)} dBFS` : 'Silence total'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        empty.hidden = true;
        panel.hidden = false;
        badge.hidden = false;
        badge.textContent = `${decoded.channels} canal${decoded.channels > 1 ? 'aux' : ''}`;
        setStatus(status, `Forme d’onde prête : ${formatAudioTime(decoded.duration)} · ${formatFileSize(file.size)}.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Décodage audio impossible.', 'error');
      }
    });
    styleSelect.addEventListener('change', redraw);
    downloadBtn.addEventListener('click', async () => {
      if (!current) return;
      try {
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Création de l’image impossible.'))), 'image/png');
        });
        const base = (current.file.name || 'audio').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'audio';
        downloadBlob(`boussole-onde-${base}.png`, blob);
        showToast('Forme d’onde téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    return () => { if (playerUrl) URL.revokeObjectURL(playerUrl); };
  },
};

/* ==========================================================================
   2. Audio Silence Detector
   ========================================================================== */

const audioSilenceDetector = {
  id: 'audio-silence-detector',
  title: 'Audio Silence Detector',
  category: 'Audio et musique',
  icon: 'Headphones',
  accent: 'ink',
  description: 'Repérez automatiquement les passages silencieux d’un fichier audio, avec leur position et leur durée, et exportez la liste.',
  keywords: ['audio', 'silence', 'silences', 'détecter', 'découper', 'montage', 'podcast', 'seuil', 'audio silence'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="as-file">
            <span class="file-drop__icon">${icon('Music')}</span>
            <strong>Choisir un fichier audio</strong>
            <small>MP3, WAV, OGG, M4A, FLAC ou WebM · 60 Mo maximum · décodage local</small>
            <input type="file" id="as-file" accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.flac,.webm" />
          </label>
          <div class="plus-steps-controls">
            <div class="field">
              <div class="field-label-row"><label for="as-threshold">Seuil de silence</label><output class="length-value" data-as="threshold-out" for="as-threshold">−40 dB</output></div>
              <input class="range" id="as-threshold" type="range" min="-70" max="-15" step="1" value="-40" />
            </div>
            <div class="field">
              <label for="as-min">Durée minimale d’un silence</label>
              <div class="control"><input class="input" id="as-min" type="number" min="50" max="10000" step="50" value="300" /><span class="control__suffix">ms</span></div>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-as="analyze" disabled>${icon('Search')}<span>Détecter les silences</span></button>
          <p class="plus-status" data-as="status" role="status" aria-live="polite">Aucun fichier audio sélectionné.</p>
          <audio class="plus-audio-player" data-as="player" controls hidden></audio>
          <div class="note">${icon('Info')}<p>Un passage est considéré comme silencieux lorsque son niveau RMS reste sous le seuil choisi pendant au moins la durée minimale. Les silences très courts ou contenant un souffle peuvent être ignorés : ajustez le seuil et la durée.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Silences détectés</span>${copyButton('as-copy')}</div>
          <div class="result-value" data-as="headline" style="font-size:20px">—</div>
          <p class="result-sub" data-as="sub">Choisissez un fichier audio puis lancez la détection.</p>
          <div class="plus-cards" data-as="cards" style="margin-top:10px"></div>
          <div class="plus-wave-wrap" data-as="wave" hidden style="margin-top:10px"><canvas data-as="canvas"></canvas></div>
          <div data-as="list" style="margin-top:10px"></div>
          <div class="plus-actions" style="margin-top:10px">
            <button type="button" class="btn btn--ghost btn--sm" data-as="download" disabled>${icon('Download')}<span>Télécharger la liste</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-as="download-wave" disabled>${icon('Image')}<span>Timeline PNG</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-as="${name}"]`);
    const fileInput = root.querySelector('#as-file');
    const threshold = root.querySelector('#as-threshold');
    const thresholdOut = q('threshold-out');
    const minInput = root.querySelector('#as-min');
    const analyzeBtn = q('analyze');
    const status = q('status');
    const player = q('player');
    const headline = q('headline');
    const sub = q('sub');
    const cards = q('cards');
    const waveWrap = q('wave');
    const canvas = q('canvas');
    const list = q('list');
    const copyBtn = root.querySelector('#as-copy');
    const downloadBtn = q('download');
    const downloadWave = q('download-wave');
    let current = null;
    let peaks = [];
    let playerUrl = '';
    let result = null;
    let report = '';

    const updateThresholdLabel = () => { thresholdOut.textContent = `−${Math.abs(Number(threshold.value))} dB`; };
    updateThresholdLabel();

    function analyze() {
      if (!current) return;
      const thresholdDb = Number(threshold.value) || -40;
      const minDurationMs = Math.max(50, Math.min(10000, Number(minInput.value) || 300));
      try {
        result = detectSilences(current.mono, current.sampleRate, { thresholdDb, minDurationMs });
        const { segments, totalSilence, ratio, peakDb, duration } = result;
        headline.textContent = segments.length
          ? `${segments.length} silence${segments.length > 1 ? 's' : ''} détecté${segments.length > 1 ? 's' : ''}`
          : 'Aucun silence détecté';
        sub.textContent = `Seuil ${thresholdDb} dB · durée minimale ${minDurationMs} ms · pic audio ${Number.isFinite(peakDb) ? `${peakDb.toFixed(1)} dBFS` : 'silence total'}.`;
        const silencePercent = Math.round(ratio * 1000) / 10;
        cards.innerHTML = [
          ['Durée totale', formatAudioTime(duration)],
          ['Temps silencieux', formatAudioTime(totalSilence)],
          ['Part silencieuse', `${silencePercent.toLocaleString('fr-FR')} %`],
          ['Silences', String(segments.length)],
        ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        drawWaveform(canvas, peaks, { style: 'neon', silenceSegments: segments, duration });
        waveWrap.hidden = false;
        list.innerHTML = segments.length
          ? `<div class="table-wrap plus-table-scroll" style="max-height:240px"><table class="data-table"><thead><tr><th>#</th><th>Début</th><th>Fin</th><th>Durée</th></tr></thead><tbody>${segments.map((segment, index) => `<tr><td>${index + 1}</td><td>${formatAudioTime(segment.start)}</td><td>${formatAudioTime(segment.end)}</td><td>${(segment.duration * 1000).toFixed(0)} ms</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="hint">Essayez d’augmenter le seuil (par exemple −30 dB) ou de réduire la durée minimale.</p>';
        report = [
          'Audio Silence Detector — Boussole',
          `Fichier : ${current.file.name}`,
          `Durée : ${formatAudioTime(duration)} · seuil ${thresholdDb} dB · durée minimale ${minDurationMs} ms`,
          `Silences : ${segments.length} · temps silencieux ${formatAudioTime(totalSilence)} (${silencePercent} %)`,
          '',
          ...segments.map((segment, index) => `${index + 1}. ${formatAudioTime(segment.start)} → ${formatAudioTime(segment.end)} (${(segment.duration * 1000).toFixed(0)} ms)`),
        ].join('\n');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        downloadWave.disabled = false;
        setStatus(status, `${segments.length} silence${segments.length > 1 ? 's' : ''} détecté${segments.length > 1 ? 's' : ''} · ${formatAudioTime(totalSilence)} de silence.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Détection impossible.', 'error');
      }
    }

    const debouncedAnalyze = debounce(analyze, 180);
    threshold.addEventListener('input', () => {
      updateThresholdLabel();
      if (current) debouncedAnalyze();
    });
    minInput.addEventListener('input', () => { if (current) debouncedAnalyze(); });
    analyzeBtn.addEventListener('click', analyze);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (playerUrl) URL.revokeObjectURL(playerUrl);
      playerUrl = '';
      current = null;
      result = null;
      report = '';
      peaks = [];
      analyzeBtn.disabled = true;
      player.hidden = true;
      waveWrap.hidden = true;
      cards.innerHTML = '';
      list.innerHTML = '';
      headline.textContent = '—';
      sub.textContent = 'Décodage du fichier…';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      downloadWave.disabled = true;
      setStatus(status, `Décodage de « ${file.name} »…`);
      try {
        const decoded = await decodeAudioFile(file);
        current = { ...decoded, file };
        peaks = waveformPeaks(decoded.mono, 1200);
        playerUrl = URL.createObjectURL(file);
        player.src = playerUrl;
        player.hidden = false;
        analyzeBtn.disabled = false;
        sub.textContent = 'Fichier prêt : lancez la détection ou ajustez les réglages.';
        setStatus(status, `Fichier chargé (${formatAudioTime(decoded.duration)}). Lancez la détection des silences.`, 'success');
        analyze();
      } catch (error) {
        analyzeBtn.disabled = true;
        sub.textContent = error?.message || 'Décodage audio impossible.';
        setStatus(status, error?.message || 'Décodage audio impossible.', 'error');
      }
    });

    copyBtn.addEventListener('click', () => { if (report) copyText(report, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!report) return;
      downloadText('boussole-silences.txt', `${report}\n`, 'text/plain;charset=utf-8');
      showToast('Liste téléchargée');
    });
    downloadWave.addEventListener('click', async () => {
      if (!result) return;
      try {
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('Création de l’image impossible.'))), 'image/png');
        });
        downloadBlob('boussole-silences-timeline.png', blob);
        showToast('Timeline téléchargée');
      } catch (error) {
        setStatus(status, error?.message || 'Téléchargement impossible.', 'error');
      }
    });

    return () => {
      if (playerUrl) URL.revokeObjectURL(playerUrl);
    };
  },
};

export const audioPlusTools = [audioWaveform, audioSilenceDetector];
