import { icon, escapeHtml, showToast } from '../lib/ui.js';

/* ==========================================================================
   Vidéo et YouTube — YTMP3 et YTMP4.
   Deux outils branchés sur le relais /api/youtube/* du Worker. Le visiteur
   colle un lien YouTube, le Worker prépare le fichier avec l’API tierce
   (clé RAPIDAPI_KEY gardée côté serveur) et le téléchargement démarre dès
   que le fichier est prêt. Aucun fichier ne transite par Boussole.
   ========================================================================== */

const POLL_DELAY_MS = 2500;
const POLL_MAX_ATTEMPTS = 120;
const POLL_MAX_ERRORS = 3;

const YOUTUBE_LINK = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\/?\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)[A-Za-z0-9_-]{11}/i;

const DEFAULT_CONFIG = {
  mp3Bitrates: [128, 192, 256, 320],
  mp4Qualities: ['360', '480', '720', '1080'],
  defaultBitrate: 320,
  defaultQuality: '720',
};
const QUALITY_LABELS = { 1080: '1080p (Full HD)', 720: '720p (HD)' };
const qualityLabel = (value) => QUALITY_LABELS[value] || `${value}p`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readApi(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Le serveur a répondu ${response.status}.`);
    error.status = response.status;
    error.code = data?.code || '';
    throw error;
  }
  return data;
}

function safeHttpUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

/* Réponse de progression normalisée : celle du Worker (/api/youtube/progress)
   ou réponse brute du service lorsque son progressUrl est sondée directement. */
function normalizeProgress(data) {
  if (!data || typeof data !== 'object') return { status: 'unknown' };
  if (data.status === 'ready' || data.status === 'pending' || data.status === 'failed') {
    return {
      status: data.status,
      progress: Number(data.progress) || 0,
      downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : '',
    };
  }
  const progress = Number(data.progress) || 0;
  const ok = data.success === 1 || data.success === true;
  if (progress >= 1000) {
    return ok && typeof data.download_url === 'string' && data.download_url
      ? { status: 'ready', progress: 1000, downloadUrl: data.download_url }
      : { status: 'failed', progress: 1000 };
  }
  return { status: 'pending', progress };
}

/* Le lien du service est temporaire et arrive avec un en-tête de téléchargement :
   un clic programmatique suffit pour lancer l’enregistrement sans quitter la page. */
function triggerDownload(url) {
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  }
}

function buildYoutubeTool({
  id, format, title, iconName, accent, description, keywords, actionLabel, resultLabel, extraField = '',
}) {
  return {
    id,
    title,
    category: 'Vidéo et YouTube',
    icon: iconName,
    accent,
    description,
    keywords,
    render() {
      const inputId = `${id}-url`;
      const extra = typeof extraField === 'function' ? extraField(id) : extraField;
      return `
        <div class="plus-tool ytdl-tool">
          <div class="tool-grid">
            <div class="tool-form">
              <form class="share-form" data-yt="form" novalidate>
                <div class="field">
                  <label for="${inputId}">Lien de la vidéo YouTube</label>
                  <input class="input" id="${inputId}" data-yt="url" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=… ou https://youtu.be/…" autocomplete="off" spellcheck="false" disabled />
                  <p class="hint">Vidéos classiques, Shorts et liens youtu.be acceptés.</p>
                </div>
                ${extra}
                <button type="submit" class="btn btn--ink btn--block" data-yt="submit" disabled>${icon('Download')}<span data-yt="submit-label">${escapeHtml(actionLabel)}</span></button>
                <div data-yt="progress" hidden>
                  <div class="plus-progress" data-yt="bar" role="progressbar" aria-label="Progression de la conversion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-yt="bar-fill"></span></div>
                  <p class="hint" data-yt="progress-label" style="margin-top:6px"></p>
                </div>
                <p class="plus-status" data-yt="status" role="status" aria-live="polite">Vérification du service…</p>
                <div class="note">${icon('ShieldCheck')}<p>Le lien est envoyé au relais Boussole, qui interroge un service de téléchargement tiers (API YouTube Info &amp; Download). Le fichier ne passe pas par Boussole : il est téléchargé directement depuis ce service. Téléchargez uniquement des contenus que vous avez le droit d’utiliser.</p></div>
              </form>
            </div>
            <aside class="result-card" aria-live="polite">
              <div class="result-head"><span class="result-label">${escapeHtml(resultLabel)}</span><span class="result-badge" data-yt="badge" hidden></span></div>
              <div class="img-placeholder" data-yt="empty">
                <span class="img-placeholder__icon">${icon(iconName)}</span>
                <strong>Rien à télécharger pour l’instant</strong>
                <p>Collez un lien YouTube puis cliquez sur « ${escapeHtml(actionLabel)} ».</p>
              </div>
              <div data-yt="result" hidden>
                <div class="ytdl-thumb" data-yt="thumb-wrap" hidden><img data-yt="thumb" alt="" referrerpolicy="no-referrer" /></div>
                <h3 class="ytdl-title" data-yt="title"></h3>
                <div class="img-stats" data-yt="stats"></div>
                <a class="btn btn--ink btn--block" data-yt="download" href="#" target="_blank" rel="noopener noreferrer" download>${icon('Download')}<span>Télécharger à nouveau</span></a>
                <p class="hint" style="margin-top:10px">Le téléchargement démarre automatiquement. S’il est bloqué par le navigateur, utilisez le bouton. Le lien fourni par le service est temporaire : relancez la conversion s’il a expiré.</p>
              </div>
            </aside>
          </div>
        </div>`;
    },
    init(root) {
      const q = (name) => root.querySelector(`[data-yt="${name}"]`);
      const controller = new AbortController();
      const form = q('form');
      const urlInput = q('url');
      const qualitySelect = q('quality');
      const submitBtn = q('submit');
      const submitLabel = q('submit-label');
      const progressWrap = q('progress');
      const progressBar = q('bar');
      const progressFill = q('bar-fill');
      const progressLabel = q('progress-label');
      const status = q('status');
      const badge = q('badge');
      const empty = q('empty');
      const resultEl = q('result');
      const thumbWrap = q('thumb-wrap');
      const thumb = q('thumb');
      const titleEl = q('title');
      const statsEl = q('stats');
      const downloadLink = q('download');

      let disposed = false;
      let configured = false;
      let busy = false;
      let config = { ...DEFAULT_CONFIG };
      let mp3Bitrate = DEFAULT_CONFIG.defaultBitrate;

      const setStatus = (message, tone = '') => {
        if (!status) return;
        status.textContent = message || '';
        if (tone) status.dataset.tone = tone;
        else delete status.dataset.tone;
      };

      const setProgress = (percent, label = '') => {
        const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
        progressFill.style.width = `${value}%`;
        progressBar.setAttribute('aria-valuenow', String(value));
        if (label) progressLabel.textContent = label;
      };

      const updateControls = () => {
        urlInput.disabled = busy || !configured;
        if (qualitySelect) qualitySelect.disabled = busy || !configured;
        submitBtn.disabled = busy || !configured;
        if (submitLabel) submitLabel.textContent = busy ? 'Conversion en cours…' : actionLabel;
      };

      const clearResult = () => {
        resultEl.hidden = true;
        empty.hidden = false;
        badge.hidden = true;
        thumbWrap.hidden = true;
        thumb.removeAttribute('src');
        titleEl.textContent = '';
        statsEl.innerHTML = '';
        downloadLink.setAttribute('href', '#');
      };

      const fail = (message) => {
        busy = false;
        updateControls();
        progressWrap.hidden = true;
        setStatus(message || 'Le téléchargement a échoué. Réessayez.', 'error');
      };

      const showResult = (data) => {
        const fileFormat = (data.format || format) === 'mp4' ? 'mp4' : 'mp3';
        const fallbackQuality = fileFormat === 'mp3' ? String(mp3Bitrate) : (qualitySelect?.value || config.defaultQuality);
        const quality = String(data.quality || fallbackQuality);
        const downloadUrl = safeHttpUrl(data.downloadUrl);
        if (!downloadUrl) {
          fail('Le service n’a pas renvoyé de lien de téléchargement valide.');
          return;
        }
        busy = false;
        updateControls();
        progressWrap.hidden = true;
        empty.hidden = true;
        resultEl.hidden = false;
        badge.hidden = false;
        badge.textContent = fileFormat === 'mp3' ? `MP3 · ${quality} kbps` : `MP4 · ${quality}p`;
        const thumbnail = safeHttpUrl(data.thumbnail);
        if (thumbnail) {
          thumb.src = thumbnail;
          thumbWrap.hidden = false;
        } else {
          thumbWrap.hidden = true;
        }
        titleEl.textContent = data.title || 'Vidéo YouTube';
        statsEl.innerHTML = [
          ['Format', fileFormat.toUpperCase()],
          [fileFormat === 'mp3' ? 'Débit' : 'Qualité', fileFormat === 'mp3' ? `${quality} kbps` : `${quality}p`],
          ['Source', 'YouTube'],
        ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        downloadLink.href = downloadUrl;
        triggerDownload(downloadUrl);
        setStatus('Fichier prêt : le téléchargement démarre dans votre navigateur.', 'success');
        showToast('Téléchargement lancé');
      };

      /* Le suivi interroge d’abord l’adresse de progression fournie par le service
         (sans passer par le Worker) ; en cas d’échec réseau ou CORS, il bascule
         sur /api/youtube/progress. */
      const pollJob = async (jobId, jobMeta, progressUrl) => {
        let useWorker = !progressUrl;
        let notFound = 0;
        let consecutiveErrors = 0;
        for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt += 1) {
          if (disposed) return;
          if (attempt > 0) await sleep(POLL_DELAY_MS);
          if (disposed) return;
          const target = useWorker ? `/api/youtube/progress?id=${encodeURIComponent(jobId)}` : progressUrl;
          let response = null;
          let data = null;
          try {
            response = await fetch(target, {
              headers: { accept: 'application/json' },
              credentials: 'same-origin',
              cache: 'no-store',
              signal: controller.signal,
            });
            try {
              data = await response.json();
            } catch {
              data = null;
            }
          } catch (error) {
            if (disposed || error?.name === 'AbortError') return;
            if (!useWorker) {
              useWorker = true;
              consecutiveErrors = 0;
              continue;
            }
            response = null;
          }
          if (response?.ok && data) {
            const progressInfo = normalizeProgress(data);
            consecutiveErrors = 0;
            notFound = 0;
            if (progressInfo.status === 'ready') {
              showResult({ ...jobMeta, downloadUrl: progressInfo.downloadUrl });
              return;
            }
            if (progressInfo.status === 'pending') {
              const percent = Math.min(99, Math.round((Number(progressInfo.progress) || 0) / 10));
              setProgress(percent, percent > 0 ? `Conversion en cours… ${percent} %` : 'Conversion en cours…');
              setStatus('Le service prépare le fichier. La conversion peut prendre une minute ou deux.');
              continue;
            }
            if (progressInfo.status === 'failed') {
              fail('La conversion a échoué. Relancez le téléchargement dans un instant.');
              return;
            }
          }
          const code = data?.code || '';
          if (response?.status === 404) {
            if (!useWorker) {
              useWorker = true;
              notFound = 0;
              continue;
            }
            notFound += 1;
            if (notFound <= 2) continue;
            fail(data?.error || 'Ce téléchargement n’existe plus. Relancez-le.');
            return;
          }
          const transient = !response || response.status === 503 || response.status === 429 || code === 'youtube_progress_unavailable';
          if (transient) {
            consecutiveErrors += 1;
            if (consecutiveErrors > POLL_MAX_ERRORS) {
              fail('Le service de téléchargement ne répond pas pour le moment. Réessayez dans un instant.');
              return;
            }
            continue;
          }
          fail(data?.error || 'Le téléchargement a échoué. Relancez la conversion.');
          return;
        }
        fail('La conversion prend trop de temps. Relancez le téléchargement dans un instant.');
      };

      const startDownload = async (rawUrl) => {
        busy = true;
        updateControls();
        clearResult();
        progressWrap.hidden = false;
        setProgress(0, 'Envoi de la demande…');
        setStatus('Préparation du téléchargement…');
        const body = { url: rawUrl, format };
        if (format === 'mp3') body.bitrate = mp3Bitrate;
        else if (qualitySelect) body.quality = qualitySelect.value || config.defaultQuality;
        try {
          const response = await fetch('/api/youtube/download', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(body),
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          const data = await readApi(response);
          if (disposed) return;
          if (data?.status === 'ready') {
            showResult(data);
            return;
          }
          if (data?.status === 'pending' && data.id) {
            const percent = Math.min(99, Math.round((Number(data.progress) || 0) / 10));
            setProgress(percent, percent > 0 ? `Conversion en cours… ${percent} %` : 'Conversion en cours…');
            setStatus('Le service prépare le fichier. La conversion peut prendre une minute ou deux.');
            const progressUrl = typeof data.progressUrl === 'string' && /^https:\/\//i.test(data.progressUrl)
              ? data.progressUrl
              : '';
            await pollJob(data.id, {
              title: data.title || '',
              thumbnail: data.thumbnail || '',
              format: data.format || format,
              quality: data.quality || (format === 'mp3' ? String(mp3Bitrate) : qualitySelect?.value || config.defaultQuality),
            }, progressUrl);
            return;
          }
          fail('Réponse inattendue du service de téléchargement.');
        } catch (error) {
          if (disposed || error?.name === 'AbortError') return;
          if (error?.code === 'youtube_not_configured') configured = false;
          fail(error?.message || 'Le téléchargement n’a pas pu démarrer. Réessayez.');
        }
      };

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (busy) return;
        if (!configured) {
          setStatus('Le service de téléchargement n’est pas disponible pour le moment.', 'error');
          return;
        }
        const value = urlInput.value.trim();
        if (!YOUTUBE_LINK.test(value)) {
          setStatus('Collez une adresse YouTube valide (youtube.com/watch?v=…, youtu.be/… ou Shorts).', 'error');
          urlInput.focus();
          return;
        }
        startDownload(value);
      });

      (async () => {
        try {
          const response = await fetch('/api/youtube/config', {
            headers: { accept: 'application/json' },
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          const data = await readApi(response);
          if (disposed) return;
          configured = data?.configured === true;
          if (configured) {
            const bitrates = Array.isArray(data.mp3Bitrates)
              ? data.mp3Bitrates.map(Number).filter(Number.isFinite)
              : [];
            const qualities = Array.isArray(data.mp4Qualities)
              ? data.mp4Qualities.map(String).filter(Boolean)
              : [];
            config = {
              mp3Bitrates: bitrates.length ? bitrates : DEFAULT_CONFIG.mp3Bitrates,
              mp4Qualities: qualities.length ? qualities : DEFAULT_CONFIG.mp4Qualities,
              defaultBitrate: Number(data.defaultBitrate) || DEFAULT_CONFIG.defaultBitrate,
              defaultQuality: String(data.defaultQuality || DEFAULT_CONFIG.defaultQuality),
            };
            mp3Bitrate = config.mp3Bitrates.includes(config.defaultBitrate)
              ? config.defaultBitrate
              : config.mp3Bitrates[config.mp3Bitrates.length - 1];
            if (qualitySelect) {
              qualitySelect.innerHTML = [...config.mp4Qualities]
                .reverse()
                .map((quality) => `<option value="${escapeHtml(quality)}">${escapeHtml(qualityLabel(quality))}</option>`)
                .join('');
              qualitySelect.value = config.mp4Qualities.includes(config.defaultQuality)
                ? config.defaultQuality
                : config.mp4Qualities[config.mp4Qualities.length - 1];
            }
          }
        } catch (error) {
          if (disposed || error?.name === 'AbortError') return;
          configured = false;
        }
        updateControls();
        if (!configured) {
          setStatus('Service indisponible : la clé RAPIDAPI_KEY n’est pas configurée sur cet hébergement.', 'error');
          return;
        }
        setStatus('Collez un lien YouTube, puis lancez le téléchargement.');
      })();

      return () => {
        disposed = true;
        controller.abort();
      };
    },
  };
}

const QUALITY_FIELD = (id) => `
  <div class="field">
    <label for="${id}-quality">Qualité de la vidéo</label>
    <div class="select-wrap">
      <select class="select" id="${id}-quality" data-yt="quality" disabled></select>${icon('ChevronDown')}
    </div>
    <p class="hint">La qualité disponible dépend de la vidéo d’origine.</p>
  </div>`;

const ytmp3 = buildYoutubeTool({
  id: 'ytmp3',
  format: 'mp3',
  title: 'YTMP3 — Télécharger l’audio d’une vidéo YouTube',
  iconName: 'Music',
  accent: 'blue',
  description: 'Collez le lien d’une vidéo YouTube et téléchargez automatiquement son audio en MP3 320 kbps, sans logiciel.',
  keywords: ['ytmp3', 'mp3', 'youtube', 'télécharger', 'telecharger', 'audio', 'musique', 'vidéo', 'video', 'youtube mp3', 'mp3 youtube', 'téléchargement'],
  actionLabel: 'Télécharger en MP3',
  resultLabel: 'Audio prêt',
});

const ytmp4 = buildYoutubeTool({
  id: 'ytmp4',
  format: 'mp4',
  title: 'YTMP4 — Télécharger une vidéo YouTube en MP4',
  iconName: 'Video',
  accent: 'red',
  description: 'Collez le lien d’une vidéo YouTube et téléchargez automatiquement la vidéo en MP4 (360p à 1080p), sans logiciel.',
  keywords: ['ytmp4', 'mp4', 'youtube', 'télécharger', 'telecharger', 'vidéo', 'video', 'film', '1080p', '720p', 'youtube mp4', 'mp4 youtube', 'téléchargement'],
  actionLabel: 'Télécharger en MP4',
  resultLabel: 'Vidéo prête',
  extraField: QUALITY_FIELD,
});

export const youtubeDownloadTools = [ytmp3, ytmp4];
