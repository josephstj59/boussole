import {
  icon, escapeHtml, copyText, showToast, copyButton, formatFileSize,
} from '../lib/ui.js';
import { downloadText, loadImage } from '../lib/toolkit.js';
import { normalizeHttpUrl } from '../lib/net-tools.js';
import { fetchPage } from '../lib/webpage.js';
import {
  loadPrefs, savePrefs, clearPrefs, setStatus, safeBaseName,
} from '../lib/lab-utils.js';
import {
  detectTechnologies, extractFonts, parseSitemapXml, discoverSitemapUrls, buildSitemapTree,
  sitemapTreeToText, auditHeaders, headersToRaw, classifyHeader, framePolicy, siteVerdict,
} from '../lib/web-inspect.js';
import '../styles/lab.css';
import '../styles/lab-2.css';
import { SITE_RESET, inspectUrl, hostOf, formatMs } from './site-lab.js';
import { RESPONSIVE_PRESETS } from './site-lab-3.js';

const responsiveWebsiteTester = {
  id: 'responsive-website-tester',
  title: 'Responsive Website Tester',
  category: 'Sites Web et SEO',
  icon: 'Monitor',
  accent: 'red',
  description: 'Affichez un site dans des tailles mobile, tablette et ordinateur, avec rotation et capture de secours si le site refuse le cadre.',
  keywords: ['responsive', 'mobile', 'tablette', 'ordinateur', 'tester un site', 'adaptatif', 'iframe', 'taille d’écran', 'responsive website'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="rwt-url">Adresse du site à tester</label>
            <div class="lab-url-row">
              <input class="input" id="rwt-url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" />
              <button type="button" class="btn btn--ink" data-rwt="go">${icon('Monitor')}<span>Afficher</span></button>
            </div>
          </div>
          <div class="field">
            <span class="field-label">Format d’écran</span>
            <div class="pill-group" role="group" aria-label="Format d’écran">
              ${RESPONSIVE_PRESETS.map((preset, index) => `<button type="button" class="pill${index === 0 ? ' is-active' : ''}" data-rwt-preset="${preset.id}" aria-pressed="${index === 0}">${icon(preset.icon)} ${escapeHtml(preset.label)}</button>`).join('')}
            </div>
          </div>
          <div class="control-grid">
            <div class="field"><label for="rwt-width">Largeur</label><div class="control"><input class="input" id="rwt-width" type="number" min="240" max="2560" step="1" value="390" /><span class="control__suffix">px</span></div></div>
            <div class="field"><label for="rwt-height">Hauteur</label><div class="control"><input class="input" id="rwt-height" type="number" min="240" max="2560" step="1" value="844" /><span class="control__suffix">px</span></div></div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="rwt-consent" /><span class="check__box">${icon('Check')}</span><span class="check__label">J’autorise l’envoi de l’adresse du site à thum.io (service externe gratuit) pour la capture de secours</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-rwt="rotate">${icon('RotateCw')}<span>Pivoter</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rwt="shot" disabled>${icon('Camera')}<span>Capture de secours</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-rwt="open" disabled>${icon('ExternalLink')}<span>Nouvel onglet</span></button>
            ${SITE_RESET}
          </div>
          <p class="plus-status" data-rwt="status" role="status" aria-live="polite">Indiquez un site public à afficher.</p>
          <div class="note">${icon('Info')}<p>L’aperçu utilise une iframe : de nombreux sites interdisent l’intégration (X-Frame-Options, CSP frame-ancestors) ou s’affichent mal sans leurs scripts. Boussole respecte ces restrictions et signale le motif. La capture de secours est désactivée par défaut : cochez la case d’autorisation pour envoyer l’adresse du site à thum.io (service externe gratuit). N’utilisez pas cette option pour un lien confidentiel.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu responsive</span><span class="result-badge" data-rwt="badge">390 × 844</span></div>
          <div class="lab-frame-notice" data-rwt="notice" hidden></div>
          <div class="lab-frame-scroll" data-rwt="frame-wrap" hidden>
            <div class="lab-device" data-rwt="device">
              <iframe data-rwt="frame" title="Aperçu du site dans un format d’écran choisi" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe>
            </div>
          </div>
          <div class="lab-frame-empty" data-rwt="empty">
            <span>${icon('Monitor')}</span>
            <strong>Rien à afficher pour l’instant</strong>
            <p>Choisissez un format, saisissez une adresse puis cliquez sur « Afficher ».</p>
          </div>
          <div data-rwt="capture-wrap" hidden style="margin-top:10px">
            <div class="plus-preview"><img data-rwt="capture" alt="Capture de secours du site à la taille choisie" /></div>
            <div class="plus-actions" style="margin-top:8px"><button type="button" class="btn btn--ink btn--sm" data-rwt="download-capture">${icon('Download')}<span>Télécharger la capture</span></button></div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-rwt="${name}"]`);
    const urlInput = root.querySelector('#rwt-url');
    const consentCheck = root.querySelector('#rwt-consent');
    const widthInput = root.querySelector('#rwt-width');
    const heightInput = root.querySelector('#rwt-height');
    const goBtn = q('go');
    const status = q('status');
    const badge = q('badge');
    const notice = q('notice');
    const frameWrap = q('frame-wrap');
    const device = q('device');
    const frame = q('frame');
    const empty = q('empty');
    const openBtn = q('open');
    const shotBtn = q('shot');
    const rotateBtn = q('rotate');
    const captureWrap = q('capture-wrap');
    const captureImg = q('capture');
    const downloadCaptureBtn = q('download-capture');
    let controller = null;
    let currentUrl = '';
    let captureBlob = null;
    let captureUrl = '';
    let prefs = loadPrefs('responsive-tester', {});
    if (prefs && typeof prefs === 'object') {
      if (Number(prefs.width) >= 240) widthInput.value = String(prefs.width);
      if (Number(prefs.height) >= 240) heightInput.value = String(prefs.height);
      if (typeof prefs.url === 'string') urlInput.value = prefs.url;
    }

    const dims = () => ({
      width: Math.max(240, Math.min(2560, Math.round(Number(widthInput.value) || 390))),
      height: Math.max(240, Math.min(2560, Math.round(Number(heightInput.value) || 844))),
    });

    function clearCapture() {
      if (captureUrl) URL.revokeObjectURL(captureUrl);
      captureUrl = '';
      captureBlob = null;
      captureWrap.hidden = true;
      captureImg.removeAttribute('src');
      downloadCaptureBtn.disabled = true;
    }

    function fit() {
      const { width, height } = dims();
      badge.textContent = `${width} × ${height}`;
      device.style.width = `${width}px`;
      device.style.height = `${height}px`;
      frame.style.width = `${width}px`;
      frame.style.height = `${height}px`;
      const available = Math.max(280, frameWrap.clientWidth || 640);
      const scale = Math.min(1, available / width);
      device.style.transform = `scale(${scale})`;
      device.style.marginBottom = `${Math.round(height * (scale - 1))}px`;
      device.style.marginRight = `${Math.round(width * (scale - 1))}px`;
      savePrefs('responsive-tester', { ...dims(), url: urlInput.value.trim() });
    }

    function markPreset(id) {
      root.querySelectorAll('[data-rwt-preset]').forEach((button) => {
        const active = button.dataset.rwtPreset === id;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }

    function setSize(width, height, presetId = '') {
      widthInput.value = String(Math.max(240, Math.min(2560, Math.round(width))));
      heightInput.value = String(Math.max(240, Math.min(2560, Math.round(height))));
      clearCapture();
      if (presetId) markPreset(presetId);
      else markPreset('');
      fit();
    }

    async function load() {
      let url;
      try { url = normalizeHttpUrl(urlInput.value).toString(); } catch (error) { setStatus(status, error.message, 'error'); urlInput.focus(); return; }
      urlInput.value = url;
      if (controller) controller.abort();
      controller = new AbortController();
      clearCapture();
      frameWrapperReset();
      goBtn.disabled = true;
      notice.hidden = true;
      notice.innerHTML = '';
      empty.hidden = true;
      frameWrap.hidden = true;
      setStatus(status, `Vérification de ${hostOf(url)}…`);
      try {
        const data = await inspectUrl(url, { signal: controller.signal });
        const policy = framePolicy(data.headers, window.location.origin);
        currentUrl = data.finalUrl || url;
        openBtn.disabled = false;
        openBtn.dataset.url = currentUrl;
        shotBtn.disabled = false;
        if (!policy.allowed) {
          notice.hidden = false;
          notice.innerHTML = `<strong>${icon('ShieldAlert')} Intégration refusée par le site</strong><p>${escapeHtml(policy.reason)} Vous pouvez l’ouvrir dans un nouvel onglet ou utiliser la capture de secours.</p>`;
          empty.hidden = false;
          empty.querySelector('strong').textContent = 'Aperçu direct indisponible';
          empty.querySelector('p').textContent = 'Le site interdit l’affichage dans une iframe. Utilisez « Nouvel onglet » ou « Capture de secours ».';
          setStatus(status, `Le site interdit l’intégration en iframe (${policy.reason})`, '');
          fit();
          return;
        }
        if (data.status >= 400) {
          setStatus(status, `Le site répond HTTP ${data.status}${data.status === 403 ? ' : il bloque peut-être les robots, l’aperçu peut rester vide' : ''}.`, '');
        } else {
          setStatus(status, `Aperçu chargé en ${formatMs(data.headersMs)}. Si le cadre reste vide, le site bloque l’intégration ou exige JavaScript.`, 'success');
        }
        frame.src = currentUrl;
        frameWrap.hidden = false;
        fit();
      } catch (error) {
        if (error?.name === 'AbortError') return;
        notice.hidden = false;
        notice.innerHTML = `<strong>${icon('CircleAlert')} Site injoignable</strong><p>${escapeHtml(error?.message || 'Impossible de joindre ce site.')}</p>`;
        empty.hidden = false;
        empty.querySelector('strong').textContent = 'Aucun aperçu';
        empty.querySelector('p').textContent = 'Vérifiez l’adresse et réessayez.';
        setStatus(status, error?.message || 'Site injoignable.', 'error');
      } finally {
        goBtn.disabled = false;
      }
    }

    function frameWrapperReset() {
      frame.src = 'about:blank';
      openBtn.disabled = true;
      shotBtn.disabled = true;
      frameWrap.hidden = true;
      notice.hidden = true;
    }

    async function capture() {
      if (!currentUrl) return;
      if (!consentCheck.checked) {
        setStatus(status, 'Capture de secours non autorisée : cochez la case « J’autorise l’envoi de l’adresse du site à thum.io » pour utiliser ce service externe.', 'error');
        return;
      }
      const { width, height } = dims();
      const serviceUrl = `https://image.thum.io/get/width/${width}/crop/${height}/noanimate/${currentUrl}`;
      shotBtn.disabled = true;
      setStatus(status, `Capture de secours demandée à thum.io (${width} × ${height})…`);
      try {
        const response = await fetch(`/api/fetch?url=${encodeURIComponent(serviceUrl)}`, { signal: controller?.signal, headers: { accept: 'application/octet-stream' } });
        if (!response.ok) {
          let message = `Le service de capture a répondu ${response.status}.`;
          try { const body = await response.json(); if (body?.error) message = body.error; } catch { /* ignoré */ }
          throw new Error(message);
        }
        const type = response.headers.get('x-boussole-type') || 'image/png';
        if (!/^image\//i.test(type)) throw new Error('Le service de capture n’a pas renvoyé d’image (le site est peut-être inaccessible).');
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!bytes.length) throw new Error('Capture vide.');
        clearCapture();
        captureBlob = new Blob([bytes], { type });
        captureUrl = URL.createObjectURL(captureBlob);
        await loadImage(captureUrl);
        captureImg.src = captureUrl;
        captureWrap.hidden = false;
        downloadCaptureBtn.disabled = false;
        setStatus(status, `Capture de secours prête (${width} × ${height} px). Le service peut renvoyer une version légèrement différente ou incomplète.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'La capture de secours a échoué.', 'error');
      } finally {
        shotBtn.disabled = !currentUrl;
      }
    }

    goBtn.addEventListener('click', load);
    urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); load(); } });
    root.querySelectorAll('[data-rwt-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        const preset = RESPONSIVE_PRESETS.find((item) => item.id === button.dataset.rwtPreset);
        if (preset) setSize(preset.width, preset.height, preset.id);
      });
    });
    [widthInput, heightInput].forEach((input) => input.addEventListener('change', () => {
      markPreset('');
      clearCapture();
      fit();
    }));
    rotateBtn.addEventListener('click', () => {
      const { width, height } = dims();
      setSize(height, width);
      setStatus(status, `Format pivoté : ${height} × ${width} px.`);
    });
    openBtn.addEventListener('click', () => {
      if (openBtn.dataset.url) window.open(openBtn.dataset.url, '_blank', 'noopener,noreferrer');
    });
    shotBtn.addEventListener('click', capture);
    downloadCaptureBtn.addEventListener('click', () => {
      if (!captureBlob || !currentUrl) return;
      const { width, height } = dims();
      const link = document.createElement('a');
      const url = URL.createObjectURL(captureBlob);
      link.href = url;
      link.download = `boussole-responsive-${safeBaseName(hostOf(currentUrl), 'site')}-${width}x${height}.${captureBlob.type.includes('jpeg') ? 'jpg' : 'png'}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast('Capture téléchargée');
    });
    frame.addEventListener('load', () => {
      if (currentUrl && frame.src && frame.src !== 'about:blank') {
        // Le navigateur ne révèle pas si le site a refusé le cadre : on rappelle la limite.
        const hint = frameWrap.querySelector('.lab-frame-hint');
        if (!hint) frameWrap.insertAdjacentHTML('beforebegin', '<p class="hint lab-frame-hint">Si le cadre reste vide, le site interdit probablement l’intégration. Utilisez la capture de secours.</p>');
      }
    });
    const onResize = () => { if (!frameWrap.hidden) fit(); };
    window.addEventListener('resize', onResize);
    root.querySelector('[data-lab-reset]').addEventListener('click', () => {
      if (controller) controller.abort();
      urlInput.value = '';
      consentCheck.checked = false;
      currentUrl = '';
      prefs = {};
      clearPrefs('responsive-tester');
      clearCapture();
      frameWrapperReset();
      const first = RESPONSIVE_PRESETS[0];
      widthInput.value = String(first.width);
      heightInput.value = String(first.height);
      markPreset(first.id);
      empty.hidden = false;
      empty.querySelector('strong').textContent = 'Rien à afficher pour l’instant';
      empty.querySelector('p').textContent = 'Choisissez un format, saisissez une adresse puis cliquez sur « Afficher ».';
      const hint = frameWrap.parentElement.querySelector('.lab-frame-hint');
      if (hint) hint.remove();
      fit();
      setStatus(status, 'Indiquez un site public à afficher.');
    });
    fit();
    return () => {
      if (controller) controller.abort();
      window.removeEventListener('resize', onResize);
      if (captureUrl) URL.revokeObjectURL(captureUrl);
      frame.src = 'about:blank';
    };
  },
};

export const siteLabTools4 = [
  responsiveWebsiteTester,
];
