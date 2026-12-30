import {
  icon, escapeHtml, copyText, showToast, formatFileSize,
} from '../lib/ui.js';
import { downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs,
} from '../lib/lab-utils.js';
import {
  decodeJwt, JWT_CLAIMS, jwtTimeInfo, validateCron, describeCron, nextCronRuns,
  parseSvgPath, serializeSvgPath, svgDocumentFromPath, ANIMATION_TYPES, buildAnimationCss,
  normalizeShadowLayer, buildBoxShadow, textToAsciiBanner, imageToAscii,
} from '../lib/dev-lab.js';
import { CRON_PRESETS, CRON_DEFAULT, CRON_FIELDS } from './dev-lab-3.js';

const cronExpressionGenerator = {
  id: 'cron-expression-generator',
  title: 'Cron Expression Generator',
  category: 'Développement et programmation',
  icon: 'CalendarClock',
  accent: 'blue',
  description: 'Créez et comprenez une expression cron à 5 champs : construction guidée, traduction en français, validation instantanée et dates des 5 prochaines exécutions.',
  keywords: ['cron', 'crontab', 'planification', 'tâche', 'scheduler', 'expression', 'cron expression', 'serveur', 'automatisation', 'horaire'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="crg-expr">Expression cron (5 champs)</label>
            <input class="input mono" id="crg-expr" type="text" spellcheck="false" autocomplete="off" value="${CRON_DEFAULT}" data-cron="expr" />
            <p class="hint">Ordre : minute · heure · jour du mois · mois · jour de la semaine. Exemple : <code>0 9 * * 1-5</code> = 9 h du lundi au vendredi.</p>
          </div>
          <div class="field">
            <label for="crg-presets">Modèles courants</label>
            <div class="select-wrap"><select class="select" id="crg-presets" data-cron="preset">
              <option value="">— Choisir un modèle —</option>
              ${CRON_PRESETS.map((preset) => `<option value="${escapeHtml(preset.value)}">${escapeHtml(preset.label)} (${escapeHtml(preset.value)})</option>`).join('')}
            </select>${icon('ChevronDown')}</div>
          </div>
          <h3 class="lab-subtitle">Construction champ par champ</h3>
          <div class="control-grid">
            ${CRON_FIELDS.map((field) => `
              <div class="field">
                <label for="crg-${field.key}">${field.label}</label>
                <input class="input mono" id="crg-${field.key}" type="text" spellcheck="false" autocomplete="off" data-cron-field="${field.key}" />
                <p class="hint">${escapeHtml(field.hint)}</p>
              </div>`).join('')}
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink btn--sm" data-cron="copy">${icon('Copy')}<span>Copier l’expression</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-cron="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-cron="status" role="status" aria-live="polite">Expression valide : 9 h du lundi au vendredi.</p>
          <div class="note">${icon('Info')}<p>Les expressions suivent la syntaxe cron classique à 5 champs (sans secondes ni année) : <code>*</code> (tous), <code>*/n</code> (tous les n), <code>a-b</code> (plage), <code>a,b</code> (liste). Les noms de mois ou de jours (JAN, MON…) ne sont pas pris en charge. Les prochaines exécutions sont calculées dans le fuseau horaire local de votre navigateur.</p></div>
          <div class="note">${icon('Info')}<p>Rappel : si le jour du mois et le jour de la semaine sont tous deux restreints (ni l’un ni l’autre n’est « * »), la plupart des moteurs cron déclenchent la tâche quand l’une des deux conditions est remplie (logique « OU »).</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Lecture de l’expression</span><span class="result-badge" data-cron="badge">Valide</span></div>
          <p class="result-value lab-cron-desc" data-cron="desc">—</p>
          <pre class="text-output" data-cron="code" tabindex="0"></pre>
          <h3 class="lab-subtitle">Prochaines exécutions</h3>
          <div class="breakdown" data-cron="runs"></div>
          <p class="hint" data-cron="runs-note"></p>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cron="${name}"]`);
    const exprInput = q('expr');
    const presetSel = q('preset');
    const status = q('status');
    const badge = q('badge');
    const descEl = q('desc');
    const codeEl = q('code');
    const runsEl = q('runs');
    const runsNote = q('runs-note');
    const fieldInputs = {};
    root.querySelectorAll('[data-cron-field]').forEach((input) => { fieldInputs[input.dataset.cronField] = input; });
    let lastGood = '';

    const formatRun = (date) => {
      const text = date.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      return text.charAt(0).toUpperCase() + text.slice(1);
    };
    function syncBuilderFromExpr(expr) {
      const fields = expr.trim().split(/\s+/);
      if (fields.length !== 5) return;
      CRON_FIELDS.forEach((field, index) => { fieldInputs[field.key].value = fields[index]; });
    }
    function process() {
      const expr = exprInput.value.trim().replace(/\s+/g, ' ');
      const check = validateCron(expr);
      if (!check.ok) {
        badge.textContent = 'Invalide';
        badge.classList.add('is-error');
        descEl.textContent = 'Expression invalide';
        codeEl.textContent = expr ? `# Expression invalide\n${expr}` : '# Saisissez une expression cron';
        runsEl.innerHTML = '<p class="hint">Corrigez l’expression pour afficher les prochaines exécutions.</p>';
        runsNote.textContent = '';
        setStatus(status, check.error || 'Expression cron invalide.', 'error');
        return;
      }
      badge.textContent = 'Valide';
      badge.classList.remove('is-error');
      lastGood = expr;
      savePrefs('cron-expression-generator', { expr });
      descEl.textContent = describeCron(expr);
      codeEl.textContent = `${expr}\n\n# ${describeCron(expr)}`;
      let runs = [];
      try {
        runs = nextCronRuns(expr, 5, new Date());
      } catch (error) {
        setStatus(status, error?.message || 'Calcul des prochaines exécutions impossible.', 'error');
        return;
      }
      if (runs.length) {
        runsEl.innerHTML = runs.map((date, index) => `<div class="breakdown__row"><div><span>Exécution ${index + 1}</span></div><strong>${escapeHtml(formatRun(date))}</strong></div>`).join('');
        runsNote.textContent = `Heure locale du navigateur (${Intl.DateTimeFormat().resolvedOptions().timeZone || 'fuseau local'}).`;
        setStatus(status, `Expression valide : ${runs.length} prochaine${runs.length > 1 ? 's' : ''} exécution${runs.length > 1 ? 's' : ''} calculée${runs.length > 1 ? 's' : ''}.`, 'success');
      } else {
        runsEl.innerHTML = '';
        runsNote.textContent = '';
        badge.textContent = 'Valide mais…';
        descEl.textContent = describeCron(expr);
        setStatus(status, 'Expression valide, mais aucune exécution n’a été trouvée dans les 8 prochaines années : une date est probablement impossible (par exemple le 31 février ou un 30 février).', 'error');
      }
    }
    let timer = 0;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(process, 120); };
    exprInput.addEventListener('input', () => { presetSel.value = ''; syncBuilderFromExpr(exprInput.value); schedule(); });
    Object.entries(fieldInputs).forEach(([key, input]) => {
      input.addEventListener('input', () => {
        exprInput.value = CRON_FIELDS.map((field) => (field.key === key ? input.value.trim() : fieldInputs[field.key].value.trim())).join(' ');
        presetSel.value = '';
        schedule();
      });
    });
    presetSel.addEventListener('change', () => {
      if (!presetSel.value) return;
      exprInput.value = presetSel.value;
      syncBuilderFromExpr(presetSel.value);
      clearTimeout(timer);
      process();
    });
    q('copy').addEventListener('click', () => {
      if (validateCron(exprInput.value.trim().replace(/\s+/g, ' ')).ok) copyText(exprInput.value.trim().replace(/\s+/g, ' '), q('copy'));
      else setStatus(status, 'Corrigez l’expression avant de la copier.', 'error');
    });
    q('reset').addEventListener('click', () => {
      clearTimeout(timer);
      exprInput.value = CRON_DEFAULT;
      syncBuilderFromExpr(CRON_DEFAULT);
      presetSel.value = '';
      clearPrefs('cron-expression-generator');
      process();
      setStatus(status, 'Générateur réinitialisé : 9 h du lundi au vendredi (0 9 * * 1-5).', 'success');
    });
    const saved = loadPrefs('cron-expression-generator', null);
    if (saved && typeof saved.expr === 'string' && validateCron(saved.expr).ok) exprInput.value = saved.expr.trim().replace(/\s+/g, ' ');
    syncBuilderFromExpr(exprInput.value);
    process();
    return () => { clearTimeout(timer); };
  },
};

/* ==========================================================================
   6. ASCII Art Generator
   ========================================================================== */

const ASCII_CHARSETS = [
  { id: 'standard', label: 'Standard (@%#*+=-:. )', value: '@%#*+=-:. ' },
  { id: 'blocs', label: 'Blocs pleins (█▓▒░ )', value: '█▓▒░ ' },
  { id: 'clair', label: 'Clair ( .:-=+*#%@)', value: ' .:-=+*#%@' },
  { id: 'minimal', label: 'Minimal (@. )', value: '@. ' },
];
const ASCII_DEFAULTS = { mode: 'text', bannerText: 'BOUSSOLE', bannerChar: '#', cols: 80, charset: 'standard', invert: false, contrast: 1 };

const asciiArtGenerator = {
  id: 'ascii-art-generator',
  title: 'ASCII Art Generator',
  category: 'Développement et programmation',
  icon: 'Type',
  accent: 'ink',
  description: 'Transformez un texte en bannière de caractères ou une image en art ASCII (largeur, jeu de caractères, contraste, inversion) et copiez ou téléchargez le résultat.',
  keywords: ['ascii', 'art', 'texte', 'bannière', 'banner', 'image', 'caractères', 'ascii art', 'retro', 'terminal', 'convertir'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="pill-group lab-tabs" role="tablist" aria-label="Mode de génération">
            <button type="button" class="pill is-active" role="tab" aria-selected="true" data-ascii-tab="text">Texte → bannière</button>
            <button type="button" class="pill" role="tab" aria-selected="false" data-ascii-tab="image">Image → art ASCII</button>
          </div>
          <div data-ascii-panel="text">
            <div class="field">
              <label for="asg-text">Texte (14 caractères maximum)</label>
              <input class="input" id="asg-text" type="text" maxlength="14" value="BOUSSOLE" autocomplete="off" spellcheck="false" data-ascii="bannerText" />
              <p class="hint">Lettres A–Z, chiffres 0–9 et ponctuation courante ; les accents sont retirés et les minuscules converties en majuscules.</p>
            </div>
            <div class="field">
              <label for="asg-char">Caractère de dessin</label>
              <div class="select-wrap"><select class="select" id="asg-char" data-ascii="bannerChar">
                <option value="#"># (dièse)</option><option value="@">@ (arobase)</option><option value="*">* (étoile)</option><option value="█">█ (bloc plein)</option><option value="▓">▓ (bloc gris)</option><option value="+">+ (plus)</option><option value="O">O (lettre O)</option><option value="X">X (croix)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div data-ascii-panel="image" hidden>
            <label class="file-drop" for="asg-file">
              <span class="file-drop__icon">${icon('ImagePlus')}</span>
              <strong>Choisir une image</strong>
              <small>PNG, JPEG, WebP, GIF ou BMP · 15 Mo maximum · traitement local</small>
              <input type="file" id="asg-file" accept="image/*" />
            </label>
            <div class="control-grid">
              <div class="field">
                <div class="field-label-row"><label for="asg-cols">Largeur (caractères)</label><output class="length-value" data-ascii="cols-out">80</output></div>
                <input class="range" id="asg-cols" type="range" min="40" max="140" step="4" value="80" data-ascii="cols" />
              </div>
              <div class="field">
                <div class="field-label-row"><label for="asg-contrast">Contraste</label><output class="length-value" data-ascii="contrast-out">1,0</output></div>
                <input class="range" id="asg-contrast" type="range" min="0.5" max="2.5" step="0.1" value="1" data-ascii="contrast" />
              </div>
              <div class="field">
                <label for="asg-charset">Jeu de caractères</label>
                <div class="select-wrap"><select class="select" id="asg-charset" data-ascii="charset">
                  ${ASCII_CHARSETS.map((item) => `<option value="${item.id}">${escapeHtml(item.label)}</option>`).join('')}
                </select>${icon('ChevronDown')}</div>
              </div>
            </div>
            <label class="check lab-check"><input type="checkbox" data-ascii="invert" /><span class="check__box">${icon('Check')}</span><span class="check__label">Inverser (fond clair → caractères denses)</span></label>
            <p class="hint">Conseil : pour un portrait ou un logo, essayez 60–90 caractères de large et augmentez le contraste.</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink btn--sm" data-ascii="copy">${icon('Copy')}<span>Copier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-ascii="download">${icon('Download')}<span>.txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-ascii="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-ascii="status" role="status" aria-live="polite">Saisissez un texte ou chargez une image.</p>
          <div class="note">${icon('Info')}<p>La bannière utilise une police 5 × 5 intégrée (aucune police externe téléchargée). La conversion d’image échantillonne les pixels dans un canevas local : l’image n’est jamais envoyée. Copiez le résultat dans un éditeur en police à chasse fixe (bloc-notes, terminal, README…) pour un rendu aligné.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Art ASCII</span><span class="result-badge" data-ascii="badge">Bannière</span></div>
          <pre class="text-output lab-ascii-out" data-ascii="out" tabindex="0"></pre>
          <p class="hint" data-ascii="info"></p>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ascii="${name}"]`);
    const outEl = q('out');
    const badge = q('badge');
    const status = q('status');
    const info = q('info');
    const colsInput = q('cols');
    const contrastInput = q('contrast');
    const charsetSel = q('charset');
    const invertCheck = q('invert');
    const fileInput = root.querySelector('#asg-file');
    const bannerText = q('bannerText');
    const bannerChar = q('bannerChar');
    let mode = 'text';
    let banner = '';
    let imageResult = '';
    let imageData = null; // { data, width, height }
    let imageUrl = '';
    let timer = 0;

    function currentText() {
      return mode === 'text' ? banner : imageResult;
    }
    function savePrefsState() {
      savePrefs('ascii-art-generator', {
        mode, bannerText: bannerText.value, bannerChar: bannerChar.value,
        cols: Number(colsInput.value), charset: charsetSel.value, invert: invertCheck.checked, contrast: Number(contrastInput.value),
      });
    }
    function refreshOutput() {
      const text = currentText();
      if (text) {
        outEl.textContent = text;
        outEl.classList.remove('is-empty');
      } else {
        outEl.textContent = mode === 'image' ? 'Chargez une image pour voir l’art ASCII.' : 'Saisissez un texte pour générer la bannière.';
        outEl.classList.add('is-empty');
      }
      const lines = text ? text.split('\n').length : 0;
      badge.textContent = mode === 'text' ? 'Bannière' : 'Image';
      info.textContent = text
        ? `${text.split('\n')[0].length} caractères de large environ · ${lines} ligne${lines > 1 ? 's' : ''} · ${text.length.toLocaleString('fr-FR')} caractères au total`
        : '';
    }
    function refreshLabels() {
      q('cols-out').textContent = String(colsInput.value);
      q('contrast-out').textContent = Number(contrastInput.value).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    function buildBanner() {
      banner = textToAsciiBanner(bannerText.value, { char: bannerChar.value || '#', maxChars: 14 });
      refreshOutput();
    }
    function convertImage() {
      if (!imageData) { imageResult = ''; refreshOutput(); return; }
      const charset = ASCII_CHARSETS.find((item) => item.id === charsetSel.value) || ASCII_CHARSETS[0];
      imageResult = imageToAscii(imageData, {
        cols: Number(colsInput.value) || 80,
        charset: charset.value,
        invert: invertCheck.checked,
        contrast: Number(contrastInput.value) || 1,
      });
      refreshOutput();
    }
    function setMode(next, announce = false) {
      mode = next === 'image' ? 'image' : 'text';
      root.querySelectorAll('[data-ascii-tab]').forEach((tab) => {
        const active = tab.dataset.asciiTab === mode;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      root.querySelectorAll('[data-ascii-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.asciiPanel !== mode;
      });
      refreshOutput();
      savePrefsState();
      if (announce) setStatus(status, mode === 'image' ? 'Mode image : chargez une image à convertir.' : 'Mode texte : la bannière se met à jour à la saisie.', 'success');
    }
    root.querySelectorAll('[data-ascii-tab]').forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.asciiTab, true)));
    bannerText.addEventListener('input', () => { buildBanner(); savePrefsState(); });
    bannerChar.addEventListener('change', () => { buildBanner(); savePrefsState(); });
    colsInput.addEventListener('input', () => { refreshLabels(); clearTimeout(timer); timer = setTimeout(() => { convertImage(); savePrefsState(); }, 150); });
    contrastInput.addEventListener('input', () => { refreshLabels(); clearTimeout(timer); timer = setTimeout(() => { convertImage(); savePrefsState(); }, 150); });
    charsetSel.addEventListener('change', () => { convertImage(); savePrefsState(); });
    invertCheck.addEventListener('change', () => { convertImage(); savePrefsState(); });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (imageUrl) { URL.revokeObjectURL(imageUrl); imageUrl = ''; }
      imageData = null;
      imageResult = '';
      if (file.size > 15 * 1024 * 1024) {
        refreshOutput();
        setStatus(status, `« ${file.name} » dépasse 15 Mo. Utilisez une image plus légère.`, 'error');
        fileInput.value = '';
        return;
      }
      try {
        setStatus(status, `Lecture de « ${file.name} » (${formatFileSize(file.size)})…`);
        imageUrl = URL.createObjectURL(file);
        const image = await new Promise((resolve, reject) => {
          const element = new Image();
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('Image illisible : ce fichier n’est pas une image prise en charge par votre navigateur.'));
          element.src = imageUrl;
        });
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('Image vide ou dimensions invalides.');
        const sampleWidth = Math.max(1, Math.min(480, image.naturalWidth));
        const sampleHeight = Math.max(1, Math.round((sampleWidth * image.naturalHeight) / image.naturalWidth));
        const canvas = document.createElement('canvas');
        canvas.width = sampleWidth;
        canvas.height = sampleHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sampleWidth, sampleHeight);
        ctx.drawImage(image, 0, 0, sampleWidth, sampleHeight);
        imageData = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
        convertImage();
        setStatus(status, `Image convertie : ${image.naturalWidth} × ${image.naturalHeight} px → ${imageResult.split('\n').length} lignes de caractères.`, 'success');
        savePrefsState();
      } catch (error) {
        imageData = null;
        imageResult = '';
        refreshOutput();
        setStatus(status, error?.message || 'Conversion de l’image impossible.', 'error');
      } finally {
        fileInput.value = '';
      }
    });
    q('copy').addEventListener('click', () => {
      const text = currentText();
      if (!text) { setStatus(status, 'Rien à copier pour l’instant.', 'error'); return; }
      copyText(text, q('copy'));
    });
    q('download').addEventListener('click', () => {
      const text = currentText();
      if (!text) { setStatus(status, 'Rien à télécharger pour l’instant.', 'error'); return; }
      downloadText(mode === 'text' ? 'banniere-ascii.txt' : 'image-ascii.txt', `${text}\n`);
      showToast('Art ASCII téléchargé');
    });
    function applyPrefs(values) {
      const merged = { ...ASCII_DEFAULTS, ...(values && typeof values === 'object' ? values : {}) };
      bannerText.value = String(merged.bannerText ?? ASCII_DEFAULTS.bannerText).slice(0, 14);
      if ([...bannerChar.options].some((option) => option.value === String(merged.bannerChar))) bannerChar.value = String(merged.bannerChar);
      colsInput.value = String(clamp(Math.round(Number(merged.cols) || 80), 40, 140));
      contrastInput.value = String(clamp(Number(merged.contrast) || 1, 0.5, 2.5));
      if (ASCII_CHARSETS.some((item) => item.id === merged.charset)) charsetSel.value = merged.charset;
      invertCheck.checked = Boolean(merged.invert);
      refreshLabels();
      setMode(merged.mode === 'image' ? 'image' : 'text', false);
    }
    q('reset').addEventListener('click', () => {
      clearTimeout(timer);
      if (imageUrl) { URL.revokeObjectURL(imageUrl); imageUrl = ''; }
      imageData = null;
      imageResult = '';
      fileInput.value = '';
      clearPrefs('ascii-art-generator');
      applyPrefs(ASCII_DEFAULTS);
      buildBanner();
      setStatus(status, 'Générateur d’art ASCII réinitialisé.', 'success');
    });
    applyPrefs(loadPrefs('ascii-art-generator', null));
    buildBanner();
    if (mode === 'image') convertImage();
    return () => {
      clearTimeout(timer);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  },
};

export const devLabTools4 = [
  cronExpressionGenerator,
  asciiArtGenerator,
];
