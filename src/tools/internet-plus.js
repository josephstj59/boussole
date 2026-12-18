import {
  icon, escapeHtml, copyText, showToast, formatFileSize, copyButton,
} from '../lib/ui.js';
import { downloadBlob, downloadText, loadImage } from '../lib/toolkit.js';
import { fetchPage, statusMessage } from '../lib/webpage.js';
import {
  normalizeHttpUrl, cleanUrlText, parseUserAgent, extractColorsFromCss,
} from '../lib/net-tools.js';

/* ==========================================================================
   Vague « Internet et navigateur » — 7 outils locaux ou via le relais /api/fetch.
   Aucune IA, aucune clé API.
   ========================================================================== */

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

const slugPart = (value, fallback = 'page') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || fallback;

async function fetchThroughProxy(url, { signal } = {}) {
  const response = await fetch(`/api/fetch?url=${encodeURIComponent(url)}`, {
    signal,
    headers: { accept: 'application/octet-stream' },
  });
  const contentType = response.headers.get('x-boussole-type') || 'application/octet-stream';
  const status = Number(response.headers.get('x-boussole-status') || 0);
  if (!response.ok) {
    let message = 'La ressource n’a pas pu être récupérée.';
    try {
      const data = await response.json();
      if (data?.error) message = data.error;
    } catch { /* réponse non JSON */ }
    throw new Error(message);
  }
  return { status, contentType, bytes: new Uint8Array(await response.arrayBuffer()) };
}

/* ==========================================================================
   1. Website Screenshot — capture via le service public thum.io (sans clé)
   ========================================================================== */

const SCREENSHOT_PRESETS = [
  { value: '1280x800', label: 'Bureau · 1280 × 800' },
  { value: '1440x900', label: 'Grand écran · 1440 × 900' },
  { value: '1024x768', label: 'Classique · 1024 × 768' },
  { value: '768x1024', label: 'Tablette · 768 × 1024' },
  { value: '390x844', label: 'Mobile · 390 × 844' },
];

const websiteScreenshot = {
  id: 'website-screenshot',
  title: 'Website Screenshot',
  category: 'Sites Web et SEO',
  icon: 'Camera',
  accent: 'red',
  description: 'Capturer l’apparence d’une page Web à partir de son adresse, en format bureau, tablette ou mobile.',
  keywords: ['capture', 'capture d’écran', 'screenshot', 'site web', 'page web', 'url', 'aperçu', 'image', 'website screenshot'],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-shot="form">
          <div class="field">
            <label for="shot-url">Adresse de la page à capturer</label>
            <div class="site-fetch__row">
              <input class="input" id="shot-url" data-shot="url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" required />
              <button class="btn btn--ink" type="submit" data-shot="go">${icon('Camera')}<span>Capturer la page</span></button>
            </div>
            <p class="hint">La capture est réalisée par le service public gratuit thum.io, sans clé API. L’adresse de la page lui est transmise ; n’utilisez pas de lien contenant des informations confidentielles.</p>
          </div>
          <div class="field">
            <label for="shot-preset">Format de la capture</label>
            <div class="select-wrap">
              <select class="select" id="shot-preset" data-shot="preset">
                ${SCREENSHOT_PRESETS.map((preset) => `<option value="${preset.value}">${escapeHtml(preset.label)}</option>`).join('')}
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
        </form>
        <p class="site-status" data-shot="status" role="status" aria-live="polite"></p>
        <div data-shot="result" hidden>
          <div class="plus-preview"><img data-shot="image" alt="Capture de la page Web demandée" /></div>
          <div class="plus-actions" style="margin-top:10px">
            <button type="button" class="btn btn--ink btn--sm" data-shot="download">${icon('Download')}<span>Télécharger l’image</span></button>
            <a class="btn btn--ghost btn--sm" data-shot="open" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Ouvrir la page</span></a>
          </div>
        </div>
        <div class="note">${icon('Info')}<p>Le service externe peut mettre quelques secondes à produire l’image. Certaines pages (connexion obligatoire, anti-robot, contenu dynamique lourd) peuvent apparaître incomplètes.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-shot="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    const image = q('image');
    const downloadBtn = q('download');
    const openLink = q('open');
    let blob = null;
    let objectUrl = '';
    let filename = 'boussole-capture.png';

    function clearPreview() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      blob = null;
      result.hidden = true;
      downloadBtn.disabled = true;
      image.removeAttribute('src');
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearPreview();
      let target;
      try {
        target = normalizeHttpUrl(urlInput.value);
      } catch (error) {
        setStatus(status, error.message, 'error');
        urlInput.focus();
        return;
      }
      const [width, height] = (q('preset').value || '1280x800').split('x');
      const servicesUrl = `https://image.thum.io/get/width/${width}/crop/${height}/noanimate/${target}`;
      go.disabled = true;
      setStatus(status, 'Capture en cours… le service peut prendre quelques secondes.');
      try {
        const asset = await fetchThroughProxy(servicesUrl, { signal: controller.signal });
        if (asset.status >= 400) {
          throw new Error(`Le service de capture a répondu ${asset.status}. Réessayez ou essayez une autre adresse.`);
        }
        if (!asset.bytes.length || /^(?:text\/|application\/(?:json|xml|javascript))/i.test(asset.contentType || '')) {
          throw new Error('Le service n’a pas renvoyé d’image exploitable. Réessayez ou essayez une autre adresse.');
        }
        blob = new Blob([asset.bytes], { type: /^image\//i.test(asset.contentType || '') ? asset.contentType : 'image/png' });
        objectUrl = URL.createObjectURL(blob);
        try {
          await loadImage(objectUrl);
        } catch {
          URL.revokeObjectURL(objectUrl);
          objectUrl = '';
          blob = null;
          throw new Error('Le service n’a pas renvoyé d’image lisible. Réessayez dans un instant.');
        }
        image.src = objectUrl;
        const host = slugPart(new URL(target).hostname.replace(/^www\./, ''), 'page');
        filename = `boussole-capture-${host}-${width}x${height}.${asset.contentType.includes('jpeg') ? 'jpg' : 'png'}`;
        openLink.href = target;
        result.hidden = false;
        downloadBtn.disabled = false;
        setStatus(status, `Capture prête (${width} × ${height} px, ${formatFileSize(blob.size)}).`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'La capture a échoué. Réessayez dans un instant.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    downloadBtn.addEventListener('click', () => {
      if (!blob) return;
      downloadBlob(filename, blob);
      showToast('Capture téléchargée');
    });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  },
};

/* ==========================================================================
   2. URL Cleaner — suppression des paramètres de suivi
   ========================================================================== */

const urlCleaner = {
  id: 'url-cleaner',
  title: 'URL Cleaner',
  category: 'Internet et URL',
  icon: 'Eraser',
  accent: 'blue',
  description: 'Supprimez les paramètres inutiles et de suivi (utm, fbclid, etc.) d’une ou plusieurs URL, sans les ouvrir.',
  keywords: ['url', 'nettoyer', 'cleaner', 'utm', 'tracking', 'suivi', 'paramètres', 'liens', 'pistage', 'nettoyage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="uc-input">URL à nettoyer <span class="hint">(une par ligne)</span></label>
            <textarea class="textarea" id="uc-input" rows="7" spellcheck="false" placeholder="https://exemple.fr/article?utm_source=lettre&amp;id=42">https://exemple.fr/article?utm_source=lettre&utm_medium=email&id=42&fbclid=abc123#section</textarea>
          </div>
          <div class="field">
            <span class="field-label">Paramètres à retirer</span>
            <div class="control-grid">
              <label class="check"><input type="checkbox" data-uc-opt="removeUtm" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Paramètres utm_*</span></label>
              <label class="check"><input type="checkbox" data-uc-opt="removeTrackers" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Traceurs (fbclid, gclid…)</span></label>
              <label class="check"><input type="checkbox" data-uc-opt="removeEmpty" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Paramètres vides</span></label>
              <label class="check"><input type="checkbox" data-uc-opt="sortParams" /><span class="check__box">${icon('Check')}</span><span class="check__label">Trier les paramètres restants</span></label>
              <label class="check"><input type="checkbox" data-uc-opt="removeFragment" /><span class="check__box">${icon('Check')}</span><span class="check__label">Retirer l’ancre (#…)</span></label>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-uc="run">${icon('Eraser')}<span>Nettoyer les URL</span></button>
          <p class="hint">Le nettoyage est purement textuel : aucune URL n’est ouverte ni envoyée à un serveur.</p>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">URL nettoyées</span>${copyButton('uc-copy')}</div>
          <pre class="text-output" data-uc="output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <p class="text-output__note" data-uc="note" hidden></p>
          <div class="breakdown" data-uc="stats"></div>
          <div data-uc="removed"></div>
          <div class="tool-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-uc="download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-uc="${name}"]`);
    const input = root.querySelector('#uc-input');
    const output = q('output');
    const note = q('note');
    const stats = q('stats');
    const removedEl = q('removed');
    const copyBtn = root.querySelector('#uc-copy');
    const downloadBtn = q('download');
    let currentText = '';

    function getOptions() {
      const opts = {};
      root.querySelectorAll('[data-uc-opt]').forEach((el) => { opts[el.dataset.ucOpt] = el.checked; });
      return opts;
    }

    function run() {
      const raw = input.value;
      if (!raw.trim()) {
        currentText = '';
        output.textContent = 'Collez au moins une URL à nettoyer.';
        output.classList.remove('has-content');
        note.hidden = true;
        stats.innerHTML = '';
        removedEl.innerHTML = '';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        return;
      }
      const res = cleanUrlText(raw, getOptions());
      currentText = res.cleanedText;
      output.textContent = res.cleanedText;
      output.classList.add('has-content');
      copyBtn.disabled = !currentText;
      downloadBtn.disabled = !currentText;
      const validLines = res.results.filter((item) => item.valid);
      const changedLines = validLines.filter((item) => item.changed).length;
      stats.innerHTML = [
        ['URL valides', String(res.validCount)],
        ['URL modifiées', String(changedLines)],
        ['Paramètres retirés', String(res.totalRemoved)],
        ['Caractères économisés', String(res.totalSaved), true],
      ].map(([label, value, strong]) => `<div class="breakdown__row${strong ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');

      const details = validLines
        .filter((item) => item.removed.length)
        .slice(0, 12)
        .map((item) => `<div class="plus-file-row"><div class="plus-file-row__main"><strong>${escapeHtml(item.cleaned.length > 70 ? `${item.cleaned.slice(0, 67)}…` : item.cleaned)}</strong><small>Retirés : ${item.removed.map((entry) => escapeHtml(entry.name || '(sans nom)')).join(', ')}</small></div></div>`)
        .join('');
      removedEl.innerHTML = details ? `<p class="hint" style="margin:10px 0 6px">Détail des paramètres retirés</p><div class="plus-file-list">${details}</div>` : '';

      if (res.invalidCount) {
        const invalid = res.results.filter((item) => !item.valid).slice(0, 3).map((item) => `« ${item.original.slice(0, 50)} » : ${item.error}`).join(' · ');
        note.hidden = false;
        note.textContent = `${res.invalidCount} ligne${res.invalidCount > 1 ? 's' : ''} ignorée${res.invalidCount > 1 ? 's' : ''} (adresse invalide). ${invalid}`;
        note.classList.add('is-error');
      } else {
        note.hidden = true;
        note.classList.remove('is-error');
        note.textContent = '';
      }
    }

    let timer;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, 180);
    });
    root.querySelectorAll('[data-uc-opt]').forEach((el) => el.addEventListener('change', run));
    q('run').addEventListener('click', run);
    copyBtn.addEventListener('click', () => copyText(currentText, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!currentText) return;
      downloadText('boussole-url-nettoyees.txt', `${currentText}\n`, 'text/plain;charset=utf-8');
      showToast('URL téléchargées');
    });
    run();
    return () => clearTimeout(timer);
  },
};

/* ==========================================================================
   3. Redirect Checker — suit la chaîne via /api/fetch?mode=redirects
   ========================================================================== */

const redirectChecker = {
  id: 'redirect-checker',
  title: 'Redirect Checker',
  category: 'Internet et URL',
  icon: 'Route',
  accent: 'yellow',
  description: 'Suivez chaque redirection HTTP d’un lien jusqu’à sa destination finale et repérez les boucles ou blocages.',
  keywords: ['redirection', 'redirect', '301', '302', 'suivre', 'url', 'lien', 'chaîne', 'http', 'diagnostic'],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-rd="form">
          <div class="field">
            <label for="rd-url">Adresse à analyser</label>
            <div class="site-fetch__row">
              <input class="input" id="rd-url" data-rd="url" type="url" inputmode="url" placeholder="https://exemple.fr/ancien-lien" autocomplete="url" spellcheck="false" required />
              <button class="btn btn--ink" type="submit" data-rd="go">${icon('Route')}<span>Suivre les redirections</span></button>
            </div>
            <p class="hint">Jusqu’à 10 redirections sont suivies, sans télécharger le contenu des pages. Les adresses locales ou privées sont refusées.</p>
          </div>
        </form>
        <p class="site-status" data-rd="status" role="status" aria-live="polite"></p>
        <div data-rd="result" hidden></div>
        <div class="note">${icon('Info')}<p>Certains sites répondent différemment selon l’appareil ou le pays. Le résultat reflète la réponse du serveur au moment de la vérification.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-rd="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let current = null;
    let currentText = '';

    function renderResult() {
      const { trace } = current;
      const hopCount = trace.hops.length;
      const isRedirect = (hop) => hop.status >= 300 && hop.status < 400;
      const notices = [];
      if (trace.loop) notices.push('<span class="plus-chip plus-chip--bad">Boucle de redirection détectée</span>');
      if (trace.limited) notices.push('<span class="plus-chip plus-chip--bad">Limite de 10 redirections atteinte</span>');
      if (trace.blocked) notices.push('<span class="plus-chip plus-chip--bad">Redirection vers une adresse privée bloquée</span>');
      if (trace.partial) notices.push('<span class="plus-chip">Chaîne partielle</span>');
      const finalHop = trace.hops[trace.hops.length - 1];
      const steps = trace.hops.map((hop, index) => {
        const redirect = isRedirect(hop);
        const final = index === trace.hops.length - 1;
        const cls = hop.note && hop.status === 0 ? ' is-warn' : redirect ? ' is-redirect' : final ? ' is-final' : '';
        const statusChip = hop.status ? `<span class="plus-chip${redirect ? '' : ' plus-chip--ok'}">${hop.status}${hop.status === 200 ? ' OK' : ''}</span>` : '<span class="plus-chip plus-chip--bad">Aucune réponse</span>';
        return `<li class="plus-step${cls}">
          <div class="plus-step__head"><span class="plus-step__num">${index + 1}</span>${statusChip}${redirect ? `<span class="hint">→ redirection</span>` : ''}</div>
          <code>${escapeHtml(hop.url)}</code>
          ${redirect && hop.location ? `<small>Location : ${escapeHtml(hop.location)}</small>` : ''}
          ${hop.note ? `<small>${escapeHtml(hop.note)}</small>` : ''}
        </li>`;
      }).join('');

      result.innerHTML = `
        <div class="plus-cards">
          <div class="plus-card"><span>Adresse de départ</span><strong>${escapeHtml(trace.startUrl)}</strong></div>
          <div class="plus-card"><span>Destination finale</span><strong>${escapeHtml(trace.finalUrl)}</strong></div>
          <div class="plus-card"><span>Redirections</span><strong>${trace.redirects}</strong></div>
          <div class="plus-card"><span>Réponse finale</span><strong>${finalHop?.status ? `${finalHop.status}${finalHop.status === 200 ? ' OK' : ''}` : '—'}</strong></div>
        </div>
        ${notices.length ? `<div class="plus-chips" style="margin:10px 0">${notices.join('')}</div>` : ''}
        <h3 class="site-subtitle" style="margin-top:12px">Chaîne suivie (${hopCount} étape${hopCount > 1 ? 's' : ''})</h3>
        <ol class="plus-steps">${steps}</ol>
        ${trace.contentType ? `<p class="hint" style="margin-top:8px">Type de contenu final : ${escapeHtml(trace.contentType)}</p>` : ''}
        <div class="plus-actions" style="margin-top:10px">
          <button type="button" class="btn btn--ink btn--sm" data-rd-copy>${icon('Copy')}<span>Copier le rapport</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-rd-download>${icon('Download')}<span>Télécharger .txt</span></button>
        </div>`;
      currentText = [
        'Rapport de redirections — Boussole',
        `Adresse de départ : ${trace.startUrl}`,
        `Destination finale : ${trace.finalUrl}`,
        `Redirections : ${trace.redirects}`,
        ...(trace.loop ? ['Boucle détectée'] : []),
        ...(trace.limited ? ['Limite de 10 redirections atteinte'] : []),
        ...(trace.blocked ? ['Redirection vers une adresse privée bloquée'] : []),
        '',
        ...trace.hops.map((hop, index) => `${index + 1}. ${hop.status || '—'} ${hop.url}${hop.location ? ` → ${hop.location}` : ''}${hop.note ? ` (${hop.note})` : ''}`),
      ].join('\n');
      result.hidden = false;
    }

    result.addEventListener('click', (event) => {
      if (event.target.closest('[data-rd-copy]')) {
        const btn = event.target.closest('[data-rd-copy]');
        copyText(currentText, btn);
        return;
      }
      const download = event.target.closest('[data-rd-download]');
      if (download && currentText) {
        downloadText('boussole-redirections.txt', `${currentText}\n`, 'text/plain;charset=utf-8');
        showToast('Rapport téléchargé');
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      let target;
      try {
        target = normalizeHttpUrl(urlInput.value);
      } catch (error) {
        setStatus(status, error.message, 'error');
        urlInput.focus();
        return;
      }
      result.hidden = true;
      result.innerHTML = '';
      go.disabled = true;
      setStatus(status, 'Suivi des redirections…');
      try {
        const response = await fetch(`/api/fetch?mode=redirects&url=${encodeURIComponent(target)}`, {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        let data;
        try {
          data = await response.json();
        } catch {
          throw new Error('Le relais Boussole a renvoyé une réponse illisible.');
        }
        if (!response.ok || data?.error) throw new Error(data?.error || `Le relais a répondu ${response.status}.`);
        if (!Array.isArray(data.hops) || !data.hops.length) throw new Error('Aucune étape de redirection n’a été renvoyée.');
        current = { trace: data };
        renderResult();
        const finalStatus = data.hops[data.hops.length - 1]?.status;
        setStatus(status, data.redirects ? `${data.redirects} redirection${data.redirects > 1 ? 's' : ''} suivie${data.redirects > 1 ? 's' : ''} · réponse finale ${finalStatus || '—'}.` : `Aucune redirection : réponse directe ${finalStatus || '—'}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Impossible d’analyser cette adresse.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    return () => controller.abort();
  },
};

/* ==========================================================================
   4. Favicon Finder — icônes déclarées d’un site
   ========================================================================== */

const faviconFinder = {
  id: 'favicon-finder',
  title: 'Favicon Finder',
  category: 'Sites Web et SEO',
  icon: 'Gem',
  accent: 'blue',
  description: 'Retrouvez les favicons et icônes d’un site (HTML, manifeste d’application, favicon.ico) et téléchargez-les.',
  keywords: ['favicon', 'icône', 'icone', 'site web', 'logo', 'apple-touch-icon', 'manifest', 'favicon finder'],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-fv="form">
          <div class="field">
            <label for="fv-url">Adresse du site</label>
            <div class="site-fetch__row">
              <input class="input" id="fv-url" data-fv="url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" required />
              <button class="btn btn--ink" type="submit" data-fv="go">${icon('Gem')}<span>Chercher les icônes</span></button>
            </div>
            <p class="hint">Boussole lit le HTML de la page, son manifeste éventuel et complète avec l’adresse classique /favicon.ico.</p>
          </div>
        </form>
        <p class="site-status" data-fv="status" role="status" aria-live="polite"></p>
        <div data-fv="result" hidden></div>
        <div class="note">${icon('Info')}<p>Les icônes appartiennent à leurs auteurs. Leur téléchargement ne vaut pas autorisation de réutilisation.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-fv="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let objectUrls = [];

    function cleanupUrls() {
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls = [];
    }

    result.addEventListener('click', (event) => {
      const copyBtn = event.target.closest('[data-fv-copy]');
      if (copyBtn) {
        copyText(copyBtn.dataset.fvCopy || '', copyBtn);
        return;
      }
      const downloadBtn = event.target.closest('[data-fv-download]');
      if (downloadBtn) {
        const item = currentItems[Number(downloadBtn.dataset.fvDownload)];
        if (!item?.blob) return;
        downloadBlob(item.filename, item.blob);
        showToast('Icône téléchargée');
      }
    });

    let currentItems = [];

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      cleanupUrls();
      currentItems = [];
      result.hidden = true;
      result.innerHTML = '';
      let pageUrl;
      try {
        const normalized = normalizeHttpUrl(urlInput.value);
        pageUrl = normalized;
      } catch (error) {
        setStatus(status, error.message, 'error');
        urlInput.focus();
        return;
      }
      go.disabled = true;
      setStatus(status, 'Lecture de la page…');
      try {
        const page = await fetchPage(pageUrl, { signal: controller.signal });
        if (page.status >= 400) throw new Error(statusMessage(page.status) || `Le site a répondu ${page.status}.`);
        const base = page.finalUrl || pageUrl;
        const doc = new DOMParser().parseFromString(page.html, 'text/html');
        const candidates = [];
        const seen = new Set();
        const addCandidate = (rawHref, meta = {}) => {
          if (!rawHref) return;
          let absolute;
          try {
            absolute = new URL(rawHref, base).toString();
          } catch { return; }
          if (!/^https?:/i.test(absolute) || seen.has(absolute)) return;
          seen.add(absolute);
          candidates.push({ url: absolute, ...meta });
        };

        doc.querySelectorAll('link[href]').forEach((link) => {
          const rel = (link.getAttribute('rel') || '').toLowerCase();
          if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('mask-icon')) {
            addCandidate(link.getAttribute('href'), {
              rel: rel.trim() || 'icon',
              sizes: link.getAttribute('sizes') || '',
              type: link.getAttribute('type') || '',
              source: 'HTML',
            });
          }
        });

        // Manifeste d’application Web : les icônes qui y figurent sont ajoutées.
        const manifestLink = doc.querySelector('link[rel="manifest"][href]');
        let manifestNote = '';
        if (manifestLink) {
          try {
            const manifestUrl = new URL(manifestLink.getAttribute('href'), base).toString();
            const manifestPage = await fetchPage(manifestUrl, { signal: controller.signal });
            if (manifestPage.status < 400) {
              const manifest = JSON.parse(manifestPage.html.replace(/^\uFEFF/, ''));
              const manifestBase = manifestPage.finalUrl || manifestUrl;
              (manifest.icons || []).forEach((entry) => {
                if (entry && entry.src) addCandidate(new URL(entry.src, manifestBase).toString(), {
                  rel: 'manifest icon',
                  sizes: entry.sizes || '',
                  type: entry.type || '',
                  source: 'Manifeste',
                });
              });
            }
          } catch {
            manifestNote = 'Le manifeste n’a pas pu être lu.';
          }
        }

        addCandidate(new URL('/favicon.ico', base).toString(), { rel: 'favicon.ico (par défaut)', sizes: '', type: 'image/x-icon', source: 'Adresse classique' });
        const checked = candidates.slice(0, 10);

        currentItems = [];
        for (let index = 0; index < checked.length; index += 1) {
          const item = checked[index];
          setStatus(status, `Vérification des icônes… ${index + 1}/${checked.length}`);
          try {
            const asset = await fetchThroughProxy(item.url, { signal: controller.signal });
            if (asset.status >= 400 || !asset.bytes.length) {
              currentItems.push({ ...item, ok: false, error: `Réponse ${asset.status || 'vide'}` });
              continue;
            }
            const type = asset.contentType && asset.contentType.startsWith('image/') ? asset.contentType : /\.svg(\?|$)/i.test(item.url) ? 'image/svg+xml' : 'image/x-icon';
            const blob = new Blob([asset.bytes], { type });
            const objectUrl = URL.createObjectURL(blob);
            objectUrls.push(objectUrl);
            const ext = type.includes('svg') ? 'svg' : type.includes('png') ? 'png' : type.includes('jpeg') ? 'jpg' : type.includes('webp') ? 'webp' : type.includes('gif') ? 'gif' : /\.svg(\?|$)/i.test(item.url) ? 'svg' : 'ico';
            currentItems.push({
              ...item, ok: true, blob, objectUrl, bytes: asset.bytes.length,
              filename: `${slugPart(new URL(base).hostname.replace(/^www\./, ''), 'site')}-icone-${index + 1}.${ext}`,
            });
          } catch (error) {
            if (error?.name === 'AbortError') throw error;
            currentItems.push({ ...item, ok: false, error: error?.message || 'Inaccessible' });
          }
        }

        const found = currentItems.filter((item) => item.ok);
        if (!found.length) {
          throw new Error('Aucune icône accessible n’a été trouvée pour ce site.');
        }
        result.innerHTML = `
          <p class="hint" style="margin:0 0 8px">${found.length} icône${found.length > 1 ? 's' : ''} accessible${found.length > 1 ? 's' : ''} sur ${currentItems.length} piste${currentItems.length > 1 ? 's' : ''} vérifiée${currentItems.length > 1 ? 's' : ''}${manifestNote ? ` · ${escapeHtml(manifestNote)}` : ''}.</p>
          <div class="plus-icon-grid">
            ${currentItems.map((item, index) => `
              <div class="plus-icon-card">
                <div class="plus-icon-card__img">${item.ok ? `<img src="${item.objectUrl}" alt="Icône ${escapeHtml(item.rel)}" loading="lazy" />` : `<span class="hint">${icon('CircleAlert')}</span>`}</div>
                <div class="plus-icon-card__meta">
                  <span class="plus-chip${item.ok ? ' plus-chip--ok' : ' plus-chip--bad'}">${item.ok ? 'Accessible' : 'Inaccessible'}</span>
                  ${item.sizes ? `<span class="plus-chip">${escapeHtml(item.sizes)}</span>` : ''}
                  <span class="plus-chip">${escapeHtml(item.source)}</span>
                </div>
                <span class="plus-icon-card__url">${escapeHtml(item.url)}</span>
                ${item.ok ? `<div class="plus-actions">
                  <button type="button" class="btn btn--ghost btn--sm" data-fv-copy="${escapeHtml(item.url)}">${icon('Copy')}<span>Copier</span></button>
                  <button type="button" class="btn btn--ink btn--sm" data-fv-download="${index}">${icon('Download')}<span>Télécharger</span></button>
                </div>` : `<small class="hint">${escapeHtml(item.error || 'Réponse invalide')}</small>`}
              </div>`).join('')}
          </div>`;
        result.hidden = false;
        setStatus(status, `${found.length} icône${found.length > 1 ? 's' : ''} trouvée${found.length > 1 ? 's' : ''} pour ${new URL(base).hostname}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Impossible de chercher les icônes de ce site.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    return () => {
      controller.abort();
      cleanupUrls();
    };
  },
};

/* ==========================================================================
   5. QR Code Scanner — lecture locale d’une image (jsQR / BarcodeDetector)
   ========================================================================== */

const qrCodeScanner = {
  id: 'qr-code-scanner',
  title: 'QR Code Scanner',
  category: 'Internet et URL',
  icon: 'ScanLine',
  accent: 'ink',
  description: 'Lisez un QR code à partir d’une image (PNG, JPG, WebP…) directement dans votre navigateur.',
  keywords: ['qr code', 'scanner', 'lire', 'décoder', 'image', 'photo', 'qrcode', 'qr code scanner'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="qrs-file">
            <span class="file-drop__icon">${icon('ImageUp')}</span>
            <strong>Choisir une image contenant un QR code</strong>
            <small>PNG, JPG, WebP, GIF ou BMP · 15 Mo maximum · traitement local</small>
            <input type="file" id="qrs-file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" />
          </label>
          <p class="plus-status" data-qrs="status" role="status" aria-live="polite">Aucune image sélectionnée.</p>
          <div class="plus-preview" data-qrs="preview" hidden><img data-qrs="image" alt="Image contenant le QR code à lire" /></div>
          <div class="note">${icon('ShieldCheck')}<p>L’image reste dans votre navigateur : elle n’est ni envoyée ni enregistrée. Pour un QR code très petit ou flou, essayez une image plus nette.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Contenu du QR code</span>${copyButton('qrs-copy')}</div>
          <pre class="text-output" data-qrs="output" tabindex="0">Le contenu du QR code apparaîtra ici.</pre>
          <p class="text-output__note" data-qrs="note" hidden></p>
          <div class="plus-actions">
            <a class="btn btn--ghost btn--sm" data-qrs="open" target="_blank" rel="noopener noreferrer" hidden>${icon('ExternalLink')}<span>Ouvrir le lien</span></a>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-qrs="${name}"]`);
    const fileInput = root.querySelector('#qrs-file');
    const status = q('status');
    const preview = q('preview');
    const image = q('image');
    const output = q('output');
    const note = q('note');
    const copyBtn = root.querySelector('#qrs-copy');
    const openLink = q('open');
    const canvas = document.createElement('canvas');
    let objectUrl = '';
    let currentText = '';

    copyBtn.addEventListener('click', () => copyText(currentText, copyBtn));

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      preview.hidden = false;
      image.src = objectUrl;
      output.textContent = 'Lecture en cours…';
      output.classList.remove('has-content');
      note.hidden = true;
      openLink.hidden = true;
      copyBtn.disabled = true;
      currentText = '';
      setStatus(status, `Analyse de « ${file.name} »…`);
      try {
        if (file.size > 15 * 1024 * 1024) throw new Error('Cette image dépasse 15 Mo. Utilisez une image plus légère.');
        const img = await loadImage(objectUrl);
        const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, width, height);
        let text = '';

        if ('BarcodeDetector' in window) {
          try {
            const formats = await window.BarcodeDetector.getSupportedFormats();
            if (Array.isArray(formats) && formats.includes('qr_code')) {
              const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
              const codes = await detector.detect(canvas);
              if (codes.length) text = String(codes[0].rawValue || '');
            }
          } catch { /* on tentera jsQR */ }
        }
        if (!text) {
          const module = await import('jsqr');
          const jsQR = module.default || module;
          if (typeof jsQR !== 'function') throw new Error('Le lecteur de QR code n’a pas pu être chargé.');
          const data = ctx.getImageData(0, 0, width, height);
          const code = jsQR(data.data, width, height, { inversionAttempts: 'attemptBoth' });
          if (code?.data) text = String(code.data);
        }
        if (!text) throw new Error('Aucun QR code détecté dans cette image. Vérifiez qu’il est net, complet et assez grand.');
        currentText = text;
        output.textContent = text;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        if (/^https?:\/\//i.test(text)) {
          openLink.href = text;
          openLink.hidden = false;
          note.hidden = false;
          note.textContent = 'Ce QR code contient un lien Web. Vérifiez l’adresse avant de l’ouvrir.';
        } else {
          note.hidden = false;
          note.textContent = 'Ce QR code ne contient pas un lien HTTP(S) : le texte brut est affiché ci-dessus.';
        }
        setStatus(status, `QR code lu (${width} × ${height} px analysés).`, 'success');
      } catch (error) {
        currentText = '';
        output.textContent = error?.message || 'Lecture impossible.';
        output.classList.remove('has-content');
        note.hidden = true;
        setStatus(status, error?.message || 'Lecture impossible.', 'error');
      }
    });

    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  },
};

/* ==========================================================================
   6. User Agent Parser
   ========================================================================== */

const userAgentParser = {
  id: 'user-agent-parser',
  title: 'User Agent Parser',
  category: 'Internet et URL',
  icon: 'Laptop',
  accent: 'blue',
  description: 'Analysez un User-Agent pour identifier le navigateur, le moteur, le système et le type d’appareil.',
  keywords: ['user agent', 'user-agent', 'navigateur', 'navigateur web', 'système', 'appareil', 'ua', 'analyse', 'http'],
  render() {
    const agent = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="ua-input">User-Agent à analyser</label>
            <textarea class="textarea" id="ua-input" rows="5" spellcheck="false" placeholder="Collez un User-Agent…">${escapeHtml(agent)}</textarea>
          </div>
          <div class="plus-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-ua="mine">${icon('Monitor')}<span>Utiliser mon navigateur</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-ua="clear">${icon('Eraser')}<span>Effacer</span></button>
          </div>
          <p class="hint">L’analyse est locale et instantanée. Un User-Agent est une déclaration du client : il peut être modifié ou imité.</p>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat de l’analyse</span>${copyButton('ua-copy')}</div>
          <div class="result-value" data-ua="summary" style="font-size:18px">—</div>
          <p class="result-sub" data-ua="sub">Collez un User-Agent pour l’analyser.</p>
          <div class="breakdown" data-ua="rows"></div>
          <div class="tool-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-ua="download" disabled>${icon('Download')}<span>Télécharger .txt</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ua="${name}"]`);
    const input = root.querySelector('#ua-input');
    const summary = q('summary');
    const sub = q('sub');
    const rows = q('rows');
    const copyBtn = root.querySelector('#ua-copy');
    const downloadBtn = q('download');
    let copyValue = '';

    function refresh() {
      const raw = input.value.trim();
      const info = parseUserAgent(raw);
      if (!raw) {
        summary.textContent = '—';
        sub.textContent = 'Collez un User-Agent pour l’analyser.';
        rows.innerHTML = '';
        copyValue = '';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        return;
      }
      summary.textContent = info.summary;
      sub.textContent = info.bot ? `Robot ou outil détecté : ${info.bot}` : 'Analyse locale par correspondance de motifs.';
      const data = [
        ['Navigateur', `${info.browser.name}${info.browser.version ? ` ${info.browser.version}` : ''}`],
        ['Moteur de rendu', info.engine],
        ['Système', `${info.os.name}${info.os.version ? ` ${info.os.version}` : ''}`],
        ['Type d’appareil', info.deviceType],
        ['Appareil', info.device],
        ['Processeur', info.cpu],
        ['Robot / outil', info.bot || 'Non'],
      ];
      rows.innerHTML = data.map(([label, value], index) => `<div class="breakdown__row${index === 0 ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      copyValue = ['Analyse de User-Agent — Boussole', ...data.map(([label, value]) => `${label} : ${value}`), `User-Agent : ${raw}`].join('\n');
      copyBtn.disabled = false;
      downloadBtn.disabled = false;
    }

    input.addEventListener('input', refresh);
    q('mine').addEventListener('click', () => {
      input.value = navigator.userAgent || '';
      refresh();
    });
    q('clear').addEventListener('click', () => {
      input.value = '';
      input.focus();
      refresh();
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!copyValue) return;
      downloadText('boussole-user-agent.txt', `${copyValue}\n`, 'text/plain;charset=utf-8');
      showToast('Analyse téléchargée');
    });
    refresh();
  },
};

/* ==========================================================================
   7. Website Color Extractor — couleurs déclarées dans le HTML et les CSS
   ========================================================================== */

const websiteColorExtractor = {
  id: 'website-color-extractor',
  title: 'Website Color Extractor',
  category: 'Sites Web et SEO',
  icon: 'Pipette',
  accent: 'red',
  description: 'Identifiez les couleurs utilisées dans le code d’un site : styles en ligne, feuilles CSS et attributs de présentation.',
  keywords: ['couleurs', 'palette', 'site web', 'extraction', 'css', 'color extractor', 'couleur du site', 'charte'],
  render() {
    return `
      <div class="site-tool">
        <form class="site-fetch" data-wc="form">
          <div class="field">
            <label for="wc-url">Adresse du site à analyser</label>
            <div class="site-fetch__row">
              <input class="input" id="wc-url" data-wc="url" type="url" inputmode="url" placeholder="https://exemple.fr" autocomplete="url" spellcheck="false" required />
              <button class="btn btn--ink" type="submit" data-wc="go">${icon('Pipette')}<span>Extraire les couleurs</span></button>
            </div>
            <p class="hint">Boussole lit les styles intégrés (balises style et attributs style) et jusqu’à 5 feuilles de style liées, puis relève les couleurs qu’ils déclarent (hexadécimal, rgb, hsl, noms usuels). Le texte visible et les liens ne sont pas comptés.</p>
          </div>
        </form>
        <p class="site-status" data-wc="status" role="status" aria-live="polite"></p>
        <div data-wc="result" hidden></div>
        <div class="note">${icon('Info')}<p>Cette analyse porte sur les couleurs écrites dans le code accessible, pas sur les pixels des images ni sur les styles calculés par JavaScript. Elle peut donc être partielle sur un site complexe.</p></div>
      </div>`;
  },
  init(root) {
    const controller = new AbortController();
    const q = (name) => root.querySelector(`[data-wc="${name}"]`);
    const form = q('form');
    const urlInput = q('url');
    const go = q('go');
    const status = q('status');
    const result = q('result');
    let lastColors = [];

    result.addEventListener('click', (event) => {
      const swatch = event.target.closest('[data-wc-hex]');
      if (swatch) {
        copyText(swatch.dataset.wcHex, null);
        showToast(`${swatch.dataset.wcHex} copié`);
        return;
      }
      if (event.target.closest('[data-wc-copy]')) {
        copyText(lastColors.map((color) => color.hex).join('\n'), event.target.closest('[data-wc-copy]'));
        return;
      }
      if (event.target.closest('[data-wc-download]')) {
        if (!lastColors.length) return;
        const text = lastColors.map((color) => `${color.hex}\trgb(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b})\t${color.count} occurrence${color.count > 1 ? 's' : ''}`).join('\n');
        downloadText('boussole-couleurs-site.txt', `Couleurs relevées — ${currentHost}\n\n${text}\n`, 'text/plain;charset=utf-8');
        showToast('Palette téléchargée');
      }
    });

    let currentHost = '';

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      result.hidden = true;
      result.innerHTML = '';
      lastColors = [];
      let target;
      try {
        target = normalizeHttpUrl(urlInput.value);
      } catch (error) {
        setStatus(status, error.message, 'error');
        urlInput.focus();
        return;
      }
      go.disabled = true;
      setStatus(status, 'Lecture de la page…');
      try {
        const page = await fetchPage(target, { signal: controller.signal });
        if (page.status >= 400) throw new Error(statusMessage(page.status) || `Le site a répondu ${page.status}.`);
        const base = page.finalUrl || target;
        currentHost = new URL(base).hostname;
        const doc = new DOMParser().parseFromString(page.html, 'text/html');
        const sources = [];
        const addSource = (label, text) => {
          if (!text || !String(text).trim()) return;
          sources.push({ label, text: String(text).slice(0, 400000) });
        };
        const styleBlocks = [...doc.querySelectorAll('style')].map((el) => el.textContent || '').join('\n');
        addSource('Styles intégrés', styleBlocks);
        const styleAttributes = [...doc.querySelectorAll('[style]')]
          .map((el) => el.getAttribute('style') || '')
          .filter((value) => value.trim())
          .join(';\n');
        addSource('Attributs style', styleAttributes);
        const cssLinks = [...doc.querySelectorAll('link[href]')]
          .filter((link) => (link.getAttribute('rel') || '').toLowerCase().split(/\s+/).includes('stylesheet'))
          .map((link) => {
            try { return new URL(link.getAttribute('href'), base).toString(); } catch { return ''; }
          })
          .filter((href) => /^https?:\/\//i.test(href))
          .filter((href, index, list) => list.indexOf(href) === index)
          .slice(0, 5);

        let cssLoaded = 0;
        for (let index = 0; index < cssLinks.length; index += 1) {
          setStatus(status, `Lecture des feuilles de style… ${index + 1}/${cssLinks.length}`);
          try {
            const cssPage = await fetchPage(cssLinks[index], { signal: controller.signal });
            if (cssPage.status < 400) {
              addSource(`CSS ${new URL(cssLinks[index]).hostname}`, cssPage.html);
              cssLoaded += 1;
            }
          } catch (error) {
            if (error?.name === 'AbortError') throw error;
          }
        }

        const combined = sources.map((source) => source.text).join(';\n');
        const colors = extractColorsFromCss(combined);
        if (!colors.length) throw new Error('Aucune couleur exploitable n’a été repérée dans le code accessible de cette page.');
        lastColors = colors.slice(0, 48);
        const shown = lastColors;
        result.innerHTML = `
          <div class="plus-cards">
            <div class="plus-card"><span>Couleurs distinctes</span><strong>${colors.length}</strong></div>
            <div class="plus-card"><span>Feuilles CSS lues</span><strong>${cssLoaded} / ${cssLinks.length}</strong></div>
            <div class="plus-card"><span>Occurrences totales</span><strong>${colors.reduce((sum, color) => sum + color.count, 0)}</strong></div>
            <div class="plus-card"><span>Site analysé</span><strong>${escapeHtml(currentHost)}</strong></div>
          </div>
          <p class="hint" style="margin:10px 0 8px">${shown.length === colors.length ? `${colors.length} couleur${colors.length > 1 ? 's' : ''} trouvée${colors.length > 1 ? 's' : ''} · cliquez sur une pastille pour copier son code hexadécimal.` : `Les ${shown.length} couleurs les plus fréquentes sur ${colors.length} trouvées.`}</p>
          <div class="plus-swatches">
            ${shown.map((color) => `<button type="button" class="plus-swatch" data-wc-hex="${color.hex}" title="Copier ${color.hex}">
              <span class="plus-swatch__color" style="background:${color.hex}"></span>
              <span class="plus-swatch__meta"><strong>${color.hex.toUpperCase()}</strong><small>rgb(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}) · ${color.count}×</small></span>
            </button>`).join('')}
          </div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ink btn--sm" data-wc-copy>${icon('Copy')}<span>Copier les codes hex</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-wc-download>${icon('Download')}<span>Télécharger .txt</span></button>
          </div>`;
        result.hidden = false;
        setStatus(status, `Analyse terminée : ${colors.length} couleur${colors.length > 1 ? 's' : ''} distincte${colors.length > 1 ? 's' : ''}.`, 'success');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setStatus(status, error?.message || 'Impossible d’analyser les couleurs de ce site.', 'error');
      } finally {
        go.disabled = false;
      }
    });

    return () => controller.abort();
  },
};

export const internetPlusTools = [
  websiteScreenshot,
  urlCleaner,
  redirectChecker,
  faviconFinder,
  qrCodeScanner,
  userAgentParser,
  websiteColorExtractor,
];
