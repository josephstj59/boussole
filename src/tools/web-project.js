import '../styles/web-project.css';
import { icon, escapeHtml, showToast, copyText, formatFileSize } from '../lib/ui.js';
import { downloadText, fileToText, fileToArrayBuffer } from '../lib/toolkit.js';
import {
  LIMITS, readArchive, detectMainCandidates, formatLimitMo,
} from '../lib/web-project.js';
import { convertArchive } from '../lib/zip-html.js';
import { analyzeSingleHtml, autoSelection, buildProjectFromHtml } from '../lib/html-to-project.js';
import { buildFileTree, buildPreviewPage } from '../lib/zip-preview.js';
import { buildOfflineSite, DOWNLOAD_LIMITS } from '../lib/offline-site.js';
import {
  kindIcon, downloadBytes, errorText, verdictHTML, chipsHTML, statsHTML, listSection,
  fileListHTML, fileChipHTML, progressHTML, setProgress, hideProgress, alertHTML, bindDrop,
  conversionReportHTML, typeLabel,
} from '../lib/web-project-ui.js';

/* ==========================================================================
   Création et conversion de sites Web — quatre outils complémentaires :
   - ZIP to Single HTML : archive ZIP → un seul fichier HTML autonome ;
   - Single HTML to ZIP : HTML autonome → projet Web organisé en ZIP ;
   - Website ZIP Previewer : aperçu isolé d’un site contenu dans un ZIP ;
   - HTML to Offline Website : HTML ou ZIP → site utilisable hors connexion.
   Tous les traitements restent dans le navigateur ; les scripts importés ne
   sont jamais exécutés pendant l’analyse.
   ========================================================================== */

const isZipName = (name) => /\.zip$/i.test(String(name || ''));
const isHtmlName = (name) => /\.(html?|xhtml)$/i.test(String(name || ''));

const readBytes = async (file) => new Uint8Array(await fileToArrayBuffer(file));

function showBox(el, html) {
  if (!el) return;
  el.innerHTML = html;
  el.hidden = false;
}

function hideBox(el) {
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}

function showError(el, error) {
  showBox(el, alertHTML(errorText(error), 'err'));
}

/* ==========================================================================
   1. ZIP to Single HTML
   ========================================================================== */

const zipToSingleHtml = {
  id: 'zip-to-single-html',
  title: 'ZIP to Single HTML',
  category: 'Création et conversion de sites Web',
  icon: 'Combine',
  accent: 'blue',
  description: 'Transformez un site ZIP en un seul fichier HTML autonome, avec CSS, images, polices et scripts intégrés.',
  keywords: ['zip', 'html', 'unique', 'single', 'site web', 'convertir', 'autonome', 'inline', 'base64', 'archive'],
  render() {
    return `
      <div class="wp-suite" id="z2h-root">
        <section class="wp-panel">
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('FolderArchive')}<span>Importer un site ZIP</span></h3>
            <p class="wp-panel__hint">Traitement local · ZIP jusqu’à ${formatLimitMo(LIMITS.maxZipBytes)}</p>
          </div>
          <label class="file-drop wp-drop" id="z2h-drop" for="z2h-file">
            <span class="file-drop__icon">${icon('Upload')}</span>
            <strong>Choisir une archive ZIP ou la déposer ici</strong>
            <small>Le contenu est analysé dans votre navigateur, sans envoi.</small>
            <input type="file" id="z2h-file" accept=".zip,application/zip,application/x-zip-compressed">
          </label>
          <div class="wp-alert wp-alert--err" id="z2h-error" role="alert" hidden></div>
          <div class="wp-stack" id="z2h-content" hidden>
            <div id="z2h-file-chip"></div>
            <div id="z2h-summary"></div>
            <div>
              <h4 class="wp-section-title">Contenu de l’archive</h4>
              <div id="z2h-files"></div>
            </div>
          </div>
        </section>

        <section class="wp-panel" id="z2h-options" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('Settings2')}<span>Options de conversion</span></h3>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="z2h-main">Page principale</label>
              <div class="select-wrap"><select class="select" id="z2h-main"></select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="z2h-mode">Mode d’intégration</label>
              <div class="select-wrap"><select class="select" id="z2h-mode">
                <option value="full">Complète : HTML, CSS, images, polices et scripts</option>
                <option value="html-css">HTML + CSS uniquement</option>
              </select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="check-grid" id="z2h-checks" style="margin-top:14px">
            <label class="check"><input type="checkbox" id="z2h-images" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Images <small>(Base64)</small></span></label>
            <label class="check"><input type="checkbox" id="z2h-fonts" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Polices locales <small>(Base64)</small></span></label>
            <label class="check"><input type="checkbox" id="z2h-scripts" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Scripts locaux <small>(inline)</small></span></label>
            <label class="check"><input type="checkbox" id="z2h-compress"><span class="check__box">${icon('Check')}</span><span class="check__label">Compression CSS</span></label>
            <label class="check"><input type="checkbox" id="z2h-minify"><span class="check__box">${icon('Check')}</span><span class="check__label">Minification HTML</span></label>
            <label class="check"><input type="checkbox" id="z2h-preview" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Prévisualisation <small>(scripts désactivés)</small></span></label>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="z2h-run" style="margin-top:14px" disabled>${icon('Combine')}<span>Convertir en HTML unique</span></button>
          ${progressHTML('z2h-progress')}
          <div class="note" style="margin-top:12px">${icon('ShieldCheck')}<p>Conversion locale : les scripts sont intégrés comme texte et ne sont jamais exécutés pendant l’analyse. Le rapport signale toute ressource externe, manquante ou fonction serveur.</p></div>
        </section>

        <div class="wp-alert wp-alert--err" id="z2h-run-error" role="alert" hidden></div>

        <section class="wp-panel" id="z2h-result-panel" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('FileCode')}<span>Résultat</span></h3>
          </div>
          <div class="wp-stack" id="z2h-result"></div>
        </section>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const drop = $('z2h-drop');
    const input = $('z2h-file');
    const errorBox = $('z2h-error');
    const runError = $('z2h-run-error');
    const content = $('z2h-content');
    const options = $('z2h-options');
    const runBtn = $('z2h-run');
    const resultPanel = $('z2h-result-panel');
    const resultBox = $('z2h-result');
    const mainSelect = $('z2h-main');
    const modeSelect = $('z2h-mode');
    const optImages = $('z2h-images');
    const optFonts = $('z2h-fonts');
    const optScripts = $('z2h-scripts');
    const optCompress = $('z2h-compress');
    const optMinify = $('z2h-minify');
    const optPreview = $('z2h-preview');

    let archive = null;
    let result = null;
    let busy = false;

    const syncMode = () => {
      const htmlCssOnly = modeSelect.value === 'html-css';
      [optImages, optFonts, optScripts].forEach((box) => {
        box.disabled = htmlCssOnly;
      });
    };

    const renderArchive = () => {
      const htmlFiles = archive.files.filter((file) => file.kind === 'html');
      $('z2h-file-chip').innerHTML = fileChipHTML(archive.sourceName || 'archive.zip', archive.zipSize);
      $('z2h-summary').innerHTML = chipsHTML([
        { label: 'Fichiers', value: archive.files.length, icon: 'Files' },
        { label: 'Taille ZIP', value: formatFileSize(archive.zipSize), icon: 'FileArchive' },
        { label: 'Décompressé', value: formatFileSize(archive.totalUncompressed), icon: 'PackageOpen' },
        { label: 'Pages HTML', value: htmlFiles.length, icon: 'FileCode', tone: htmlFiles.length ? 'ok' : 'err' },
        archive.ignoredCount ? { label: 'Fichiers ignorés', value: archive.ignoredCount, tone: 'warn', icon: 'CircleMinus' } : null,
        archive.duplicates ? { label: 'Doublons écartés', value: archive.duplicates, tone: 'warn', icon: 'Copy' } : null,
      ]);
      $('z2h-files').innerHTML = fileListHTML(archive.files, { limit: LIMITS.maxDisplayFiles });

      const candidates = detectMainCandidates(archive.files);
      mainSelect.innerHTML = candidates
        .map((path) => `<option value="${escapeHtml(path)}">${escapeHtml(path)}</option>`)
        .join('');
      if (!candidates.length) {
        runBtn.disabled = true;
        showBox(errorBox, alertHTML('Aucun fichier HTML trouvé dans cette archive : ajoutez une page .html pour pouvoir convertir le site.', 'err'));
      } else {
        runBtn.disabled = busy;
        hideBox(errorBox);
      }
    };

    const renderResult = () => {
      if (!result) return;
      const cmp = result.comparison;
      const integratedCount = result.stats.css + result.stats.images + result.stats.svg + result.stats.fonts + result.stats.scripts;
      const stats = [
        { label: 'Taille finale', value: formatFileSize(result.bytes), hint: 'index.html autonome' },
        { label: 'Archive ZIP source', value: formatFileSize(archive.zipSize), hint: cmp.vsZip.text },
        { label: 'Fichiers sources', value: formatFileSize(cmp.sourceBytes), hint: cmp.vsSource.text },
        { label: 'Ressources intégrées', value: String(integratedCount), hint: `${result.stats.css} CSS · ${result.stats.images + result.stats.svg} images · ${result.stats.fonts} polices · ${result.stats.scripts} scripts` },
      ];
      const chips = [
        { label: 'CSS', value: result.stats.css, icon: 'Palette' },
        { label: 'Images', value: result.stats.images, icon: 'Image' },
        { label: 'SVG inline', value: result.stats.svg, icon: 'Shapes' },
        { label: 'Polices', value: result.stats.fonts, icon: 'Type' },
        { label: 'Scripts', value: result.stats.scripts, icon: 'Braces' },
        { label: 'Externes', value: result.report.external.length, icon: 'ExternalLink', tone: result.report.external.length ? 'warn' : 'ok' },
        { label: 'Manquants', value: result.report.missing.length, icon: 'FileWarning', tone: result.report.missing.length ? 'err' : 'ok' },
        { label: 'Serveur / API', value: result.report.server.length, icon: 'Server', tone: result.report.server.length ? 'warn' : 'ok' },
      ];
      const preview = result.options.preview
        ? `<div>
            <h4 class="wp-section-title">Prévisualisation (scripts désactivés)</h4>
            <iframe class="wp-preview-frame" id="z2h-preview-frame" sandbox="" referrerpolicy="no-referrer" title="Prévisualisation du fichier HTML unique"></iframe>
          </div>`
        : '';
      resultBox.innerHTML = `
        ${verdictHTML(result.verdict)}
        ${statsHTML(stats)}
        ${chipsHTML(chips)}
        <div class="wp-actions">
          <button type="button" class="btn btn--ink btn--sm" id="z2h-download">${icon('Download')}<span>Télécharger index.html</span></button>
          <button type="button" class="btn btn--ghost btn--sm" id="z2h-copy">${icon('Copy')}<span>Copier le code</span></button>
        </div>
        ${preview}
        <div>
          <h4 class="wp-section-title">Rapport de conversion</h4>
          <div class="wp-report">${conversionReportHTML(result.report)}</div>
        </div>`;
      const frame = $('z2h-preview-frame');
      if (frame) frame.srcdoc = result.html;
      $('z2h-download').addEventListener('click', () => {
        downloadText('index.html', result.html, 'text/html;charset=utf-8');
        showToast('index.html téléchargé');
      });
      const copyBtn = $('z2h-copy');
      copyBtn.addEventListener('click', () => copyText(result.html, copyBtn));
      resultPanel.hidden = false;
    };

    const handleFile = async (file) => {
      if (busy) return;
      hideBox(errorBox);
      hideBox(runError);
      resultPanel.hidden = true;
      result = null;
      archive = null;
      content.hidden = true;
      options.hidden = true;
      runBtn.disabled = true;
      if (!isZipName(file.name)) {
        showBox(errorBox, alertHTML('Ce fichier n’est pas une archive ZIP. Choisissez un fichier .zip.', 'err'));
        return;
      }
      if (file.size > LIMITS.maxZipBytes) {
        showBox(errorBox, alertHTML(`L’archive dépasse la limite de ${formatLimitMo(LIMITS.maxZipBytes)}.`, 'err'));
        return;
      }
      try {
        const bytes = await readBytes(file);
        archive = await readArchive(bytes);
        archive.sourceName = file.name;
        renderArchive();
        content.hidden = false;
        options.hidden = false;
        syncMode();
      } catch (error) {
        archive = null;
        showBox(errorBox, alertHTML(errorText(error), 'err'));
      }
    };

    const run = async () => {
      if (!archive || busy) return;
      const mainPath = mainSelect.value;
      if (!mainPath) {
        showBox(runError, alertHTML('Choisissez la page HTML principale à convertir.', 'err'));
        return;
      }
      busy = true;
      runBtn.disabled = true;
      hideBox(runError);
      resultPanel.hidden = true;
      setProgress(root, 'z2h-progress', 2, 'Préparation…');
      try {
        result = await convertArchive({
          archive,
          mainPath,
          options: {
            mode: modeSelect.value,
            images: optImages.checked,
            fonts: optFonts.checked,
            scripts: optScripts.checked,
            compress: optCompress.checked,
            minifyHtml: optMinify.checked,
            preview: optPreview.checked,
          },
          onProgress: (percent, label) => setProgress(root, 'z2h-progress', percent, label),
        });
        renderResult();
        showToast('HTML unique généré');
      } catch (error) {
        result = null;
        showBox(runError, alertHTML(errorText(error), 'err'));
      } finally {
        busy = false;
        runBtn.disabled = !archive || !mainSelect.value;
        hideProgress(root, 'z2h-progress');
      }
    };

    bindDrop(drop, input, handleFile);
    modeSelect.addEventListener('change', syncMode);
    runBtn.addEventListener('click', run);
    syncMode();
  },
};

/* ==========================================================================
   2. Single HTML to ZIP
   ========================================================================== */

const singleHtmlToZip = {
  id: 'single-html-to-zip',
  title: 'Single HTML to ZIP',
  category: 'Création et conversion de sites Web',
  icon: 'Package',
  accent: 'yellow',
  description: 'Séparez un fichier HTML autonome en projet Web organisé (index.html, css/, js/, images/, fonts/) dans une archive ZIP.',
  keywords: ['html', 'zip', 'projet', 'séparer', 'extraire', 'css', 'javascript', 'images', 'base64', 'polices', 'archive'],
  render() {
    return `
      <div class="wp-suite" id="h2z-root">
        <section class="wp-panel">
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('FileCode')}<span>Importer un fichier HTML autonome</span></h3>
            <p class="wp-panel__hint">Traitement local · HTML jusqu’à ${formatLimitMo(LIMITS.maxSingleFile)}</p>
          </div>
          <label class="file-drop wp-drop" id="h2z-drop" for="h2z-file">
            <span class="file-drop__icon">${icon('Upload')}</span>
            <strong>Choisir un fichier HTML ou le déposer ici</strong>
            <small>CSS, scripts, images Base64 et polices intégrées sont détectés sans exécuter le document.</small>
            <input type="file" id="h2z-file" accept=".html,.htm,.xhtml,text/html">
          </label>
          <div class="wp-alert wp-alert--err" id="h2z-error" role="alert" hidden></div>
          <div class="wp-stack" id="h2z-analysis" hidden>
            <div id="h2z-file-chip"></div>
            <div id="h2z-summary"></div>
            <div class="wp-note">${icon('Info')}<p><strong>Structure reconstituée, pas les fichiers d’origine.</strong> Les blocs fusionnés, minifiés ou encodés sont séparés dans des fichiers propres ; aucune ressource manquante n’est inventée. Les liens externes sont conservés tels quels.</p></div>
          </div>
        </section>

        <section class="wp-panel" id="h2z-options" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('Settings2')}<span>Extraction</span></h3>
          </div>
          <div class="field">
            <label for="h2z-mode">Mode d’extraction</label>
            <div class="select-wrap"><select class="select" id="h2z-mode">
              <option value="auto">Extraction automatique</option>
              <option value="custom">Extraction personnalisée</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="wp-stack" id="h2z-pick-wrap" hidden style="margin-top:14px">
            <div>
              <h4 class="wp-section-title">Feuilles de style CSS</h4>
              <div class="wp-pick" id="h2z-css-list"></div>
            </div>
            <div>
              <h4 class="wp-section-title">Scripts JavaScript</h4>
              <div class="wp-pick" id="h2z-js-list"></div>
            </div>
            <div class="check-grid">
              <label class="check"><input type="checkbox" id="h2z-images" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Séparer les images Base64 <small>(dossier images/)</small></span></label>
              <label class="check"><input type="checkbox" id="h2z-fonts" checked><span class="check__box">${icon('Check')}</span><span class="check__label">Séparer les polices intégrées <small>(dossier fonts/)</small></span></label>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="h2z-run" style="margin-top:14px" disabled>${icon('Package')}<span>Générer le projet ZIP</span></button>
          ${progressHTML('h2z-progress')}
        </section>

        <div class="wp-alert wp-alert--err" id="h2z-run-error" role="alert" hidden></div>

        <section class="wp-panel" id="h2z-result-panel" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('FolderTree')}<span>Projet généré</span></h3>
          </div>
          <div class="wp-stack" id="h2z-result"></div>
        </section>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const drop = $('h2z-drop');
    const input = $('h2z-file');
    const errorBox = $('h2z-error');
    const runError = $('h2z-run-error');
    const analysisBox = $('h2z-analysis');
    const options = $('h2z-options');
    const modeSelect = $('h2z-mode');
    const pickWrap = $('h2z-pick-wrap');
    const cssList = $('h2z-css-list');
    const jsList = $('h2z-js-list');
    const optImages = $('h2z-images');
    const optFonts = $('h2z-fonts');
    const runBtn = $('h2z-run');
    const resultPanel = $('h2z-result-panel');
    const resultBox = $('h2z-result');

    let state = null;
    let result = null;
    let busy = false;

    const pickItemHTML = (kind, item) => {
      const checked = item.extractable ? ' checked' : '';
      const disabled = item.extractable ? '' : ' disabled';
      const reason = item.reason ? `<span class="wp-pick__reason">${escapeHtml(item.reason)}</span>` : '';
      return `<div class="wp-pick__item${item.extractable ? '' : ' is-disabled'}">
        <label class="check">
          <input type="checkbox" data-pick="${kind}" data-id="${escapeHtml(item.id)}"${checked}${disabled} aria-label="${escapeHtml(item.label)}">
          <span class="check__box">${icon('Check')}</span>
        </label>
        <div class="wp-pick__body">
          <strong>${escapeHtml(item.label)}</strong>
          <span class="wp-pick__preview">${escapeHtml(item.preview || '')}</span>
          ${reason}
        </div>
        <span class="wp-pick__size">${formatFileSize(item.size)}</span>
      </div>`;
    };

    const renderAnalysis = () => {
      const { filename, text, analysis } = state;
      const s = analysis.summary;
      $('h2z-file-chip').innerHTML = fileChipHTML(filename, new Blob([text]).size, 'FileCode');
      $('h2z-summary').innerHTML = chipsHTML([
        { label: 'CSS extractibles', value: s.css, icon: 'Palette', tone: s.css ? 'ok' : 'muted' },
        { label: 'Scripts extractibles', value: s.scripts, icon: 'Braces', tone: s.scripts ? 'ok' : 'muted' },
        { label: 'Images Base64', value: s.images, icon: 'Image', tone: s.images ? 'ok' : 'muted' },
        { label: 'Polices intégrées', value: s.fonts, icon: 'Type', tone: s.fonts ? 'ok' : 'muted' },
        { label: 'Liens externes conservés', value: s.externalCss + s.externalScripts + s.externalImages + s.externalFonts, icon: 'ExternalLink', tone: s.externalCss + s.externalScripts + s.externalImages + s.externalFonts ? 'warn' : 'muted' },
        s.otherDataUris ? { label: 'Autres data URI', value: s.otherDataUris, icon: 'Database', tone: 'muted' } : null,
      ]);
      cssList.innerHTML = analysis.items.css.length
        ? analysis.items.css.map((item) => pickItemHTML('css', item)).join('')
        : '<p class="wp-report__empty">Aucun bloc de style intégré détecté.</p>';
      jsList.innerHTML = analysis.items.scripts.length
        ? analysis.items.scripts.map((item) => pickItemHTML('scripts', item)).join('')
        : '<p class="wp-report__empty">Aucun script intégré détecté.</p>';
      if (!analysis.items.css.length && !analysis.items.scripts.length && !analysis.items.assets.length) {
        $('h2z-summary').insertAdjacentHTML(
          'beforeend',
          '<p class="wp-panel__hint">Aucun élément séparable détecté : le projet contiendra simplement index.html et README.md.</p>',
        );
      }
    };

    const syncMode = () => {
      const custom = modeSelect.value === 'custom';
      pickWrap.hidden = !custom;
      if (!custom && state) {
        const sel = autoSelection(state.analysis);
        cssList.querySelectorAll('input[data-pick="css"]').forEach((box) => {
          box.checked = sel.css.includes(box.dataset.id);
        });
        jsList.querySelectorAll('input[data-pick="scripts"]').forEach((box) => {
          box.checked = sel.scripts.includes(box.dataset.id);
        });
        optImages.checked = true;
        optFonts.checked = true;
      }
    };

    const renderResult = () => {
      if (!result) return;
      const s = result.stats;
      const externalTotal = (result.external.css || 0) + (result.external.scripts || 0) + (result.external.images || 0) + (result.external.fonts || 0);
      const stats = [
        { label: 'Archive ZIP', value: formatFileSize(s.zipBytes), hint: result.outputName },
        { label: 'Fichiers du projet', value: String(s.files), hint: 'index.html et README.md inclus' },
        { label: 'CSS séparés', value: String(s.css), hint: 'dossier css/' },
        { label: 'Scripts séparés', value: String(s.scripts), hint: 'dossier js/' },
        { label: 'Images extraites', value: String(s.images), hint: 'dossier images/' },
        { label: 'Polices extraites', value: String(s.fonts), hint: 'dossier fonts/' },
      ];
      const chips = [
        { label: 'HTML', value: formatFileSize(s.htmlBytes), icon: 'FileCode' },
        { label: 'CSS', value: s.css, icon: 'Palette' },
        { label: 'Scripts', value: s.scripts, icon: 'Braces' },
        { label: 'Images', value: s.images, icon: 'Image' },
        { label: 'Polices', value: s.fonts, icon: 'Type' },
        { label: 'Liens externes conservés', value: externalTotal, icon: 'ExternalLink', tone: externalTotal ? 'warn' : 'muted' },
      ];
      const notes = result.notes.length
        ? `<div><h4 class="wp-section-title">Remarques</h4><div class="wp-report">${listSection({
            title: 'Remarques sur la séparation',
            iconName: 'Info',
            items: result.notes,
            render: (item) => escapeHtml(item),
          })}</div></div>`
        : '';
      resultBox.innerHTML = `
        ${statsHTML(stats)}
        ${chipsHTML(chips)}
        <div class="wp-actions">
          <button type="button" class="btn btn--ink btn--sm" id="h2z-download">${icon('Download')}<span>Télécharger ${escapeHtml(result.outputName)}</span></button>
          <button type="button" class="btn btn--ghost btn--sm" id="h2z-copy-readme">${icon('Copy')}<span>Copier le README</span></button>
        </div>
        <div>
          <h4 class="wp-section-title">Arborescence du projet</h4>
          ${fileListHTML(result.files)}
        </div>
        ${notes}
        <div>
          <h4 class="wp-section-title">README.md</h4>
          <pre class="wp-readme" tabindex="0">${escapeHtml(result.readme)}</pre>
        </div>`;
      $('h2z-download').addEventListener('click', () => {
        downloadBytes(result.outputName, result.zipBytes, 'application/zip');
        showToast('Projet ZIP téléchargé');
      });
      const copyBtn = $('h2z-copy-readme');
      copyBtn.addEventListener('click', () => copyText(result.readme, copyBtn));
      resultPanel.hidden = false;
    };

    const handleFile = async (file) => {
      if (busy) return;
      hideBox(errorBox);
      hideBox(runError);
      resultPanel.hidden = true;
      result = null;
      state = null;
      analysisBox.hidden = true;
      options.hidden = true;
      runBtn.disabled = true;
      if (!isHtmlName(file.name)) {
        showBox(errorBox, alertHTML('Ce fichier n’est pas un fichier HTML. Choisissez un fichier .html ou .htm.', 'err'));
        return;
      }
      if (file.size > LIMITS.maxSingleFile) {
        showBox(errorBox, alertHTML(`Le fichier dépasse la limite de ${formatLimitMo(LIMITS.maxSingleFile)}.`, 'err'));
        return;
      }
      try {
        const text = await fileToText(file);
        if (!text.trim()) throw new Error('Le fichier HTML est vide.');
        const analysis = analyzeSingleHtml(text);
        state = { filename: file.name, text, analysis };
        renderAnalysis();
        analysisBox.hidden = false;
        options.hidden = false;
        runBtn.disabled = false;
        syncMode();
      } catch (error) {
        state = null;
        showBox(errorBox, alertHTML(errorText(error), 'err'));
      }
    };

    const run = async () => {
      if (!state || busy) return;
      busy = true;
      runBtn.disabled = true;
      hideBox(runError);
      resultPanel.hidden = true;
      setProgress(root, 'h2z-progress', 2, 'Préparation…');
      let selection;
      if (modeSelect.value === 'auto') {
        selection = autoSelection(state.analysis);
      } else {
        selection = {
          css: Array.from(cssList.querySelectorAll('input[data-pick="css"]:checked')).map((box) => box.dataset.id),
          scripts: Array.from(jsList.querySelectorAll('input[data-pick="scripts"]:checked')).map((box) => box.dataset.id),
          images: optImages.checked,
          fonts: optFonts.checked,
        };
      }
      try {
        result = await buildProjectFromHtml({
          htmlText: state.text,
          filename: state.filename,
          selection,
          onProgress: (percent, label) => setProgress(root, 'h2z-progress', percent, label),
        });
        renderResult();
        showToast('Projet ZIP généré');
      } catch (error) {
        result = null;
        showBox(runError, alertHTML(errorText(error), 'err'));
      } finally {
        busy = false;
        runBtn.disabled = !state;
        hideProgress(root, 'h2z-progress');
      }
    };

    bindDrop(drop, input, handleFile);
    modeSelect.addEventListener('change', syncMode);
    runBtn.addEventListener('click', run);
  },
};

/* ==========================================================================
   3. Website ZIP Previewer
   ========================================================================== */

const websiteZipPreviewer = {
  id: 'website-zip-previewer',
  title: 'Website ZIP Previewer',
  category: 'Création et conversion de sites Web',
  icon: 'Monitor',
  accent: 'ink',
  description: 'Prévisualisez un site Web directement depuis son archive ZIP, dans un aperçu isolé, sans extraction ni hébergement.',
  keywords: ['zip', 'aperçu', 'preview', 'site web', 'html', 'iframe', 'sandbox', 'pages', 'structure', 'archive'],
  render() {
    return `
      <div class="wp-suite" id="wzp-root">
        <section class="wp-panel" id="wzp-import">
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('Monitor')}<span>Importer un site ZIP</span></h3>
            <p class="wp-panel__hint">Traitement local · ZIP jusqu’à ${formatLimitMo(LIMITS.maxZipBytes)}</p>
          </div>
          <label class="file-drop wp-drop" id="wzp-drop" for="wzp-file">
            <span class="file-drop__icon">${icon('Upload')}</span>
            <strong>Choisir une archive ZIP ou la déposer ici</strong>
            <small>Le site est prévisualisé dans une iframe isolée (sandbox), sans accès aux données de Boussole.</small>
            <input type="file" id="wzp-file" accept=".zip,application/zip,application/x-zip-compressed">
          </label>
          <div class="wp-alert wp-alert--err" id="wzp-error" role="alert" hidden></div>
          <div class="wp-stack" id="wzp-info" hidden>
            <div id="wzp-file-chip"></div>
            <div id="wzp-summary"></div>
          </div>
        </section>

        <div class="wp-alert wp-alert--err" id="wzp-run-error" role="alert" hidden></div>

        <section class="wp-panel" id="wzp-preview-panel" hidden>
          <div class="wp-previewer" id="wzp-previewer">
            <div class="wp-toolbar">
              <div class="select-wrap"><select class="select" id="wzp-page" aria-label="Page à prévisualiser"></select>${icon('ChevronDown')}</div>
              <div class="wp-toolbar__group" role="group" aria-label="Taille de l’aperçu">
                <button type="button" class="wp-tool is-active" data-device="desktop" title="Aperçu ordinateur" aria-pressed="true">${icon('Monitor')}<span>Ordinateur</span></button>
                <button type="button" class="wp-tool" data-device="tablet" title="Aperçu tablette" aria-pressed="false">${icon('Tablet')}<span>Tablette</span></button>
                <button type="button" class="wp-tool" data-device="mobile" title="Aperçu mobile" aria-pressed="false">${icon('Smartphone')}<span>Mobile</span></button>
              </div>
              <button type="button" class="wp-tool wp-tool--primary" id="wzp-refresh" title="Actualiser la prévisualisation">${icon('RefreshCw')}<span>Actualiser</span></button>
              <span class="wp-toolbar__spacer"></span>
              <button type="button" class="wp-tool" id="wzp-fullscreen" title="Plein écran" aria-pressed="false">${icon('Maximize2')}<span>Plein écran</span></button>
              <button type="button" class="wp-tool" id="wzp-side-toggle" title="Afficher ou masquer la structure du projet" aria-pressed="true">${icon('PanelLeft')}<span>Structure</span></button>
            </div>
            <div class="wp-previewer__body" id="wzp-body">
              <div class="wp-stage" id="wzp-stage">
                <div class="wp-viewport" id="wzp-viewport" data-device="desktop">
                  <iframe class="wp-frame" id="wzp-frame" title="Aperçu du site importé" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads" referrerpolicy="no-referrer"></iframe>
                </div>
              </div>
              <aside class="wp-side" id="wzp-side">
                <div class="wp-side__tabs" role="tablist" aria-label="Panneau du projet">
                  <button type="button" class="wp-tool is-active" data-tab="tree" role="tab" aria-selected="true">${icon('FolderTree')}<span>Structure</span></button>
                  <button type="button" class="wp-tool" data-tab="files" role="tab" aria-selected="false">${icon('Files')}<span>Fichiers</span></button>
                  <button type="button" class="wp-tool" data-tab="issues" role="tab" aria-selected="false">${icon('TriangleAlert')}<span>Erreurs</span><span class="wp-count" id="wzp-issue-count">0</span></button>
                </div>
                <div class="wp-side__panel" id="wzp-tab-tree" role="tabpanel">
                  <div class="wp-tree" id="wzp-tree"></div>
                  <p class="wp-panel__hint">Cliquez sur une page HTML pour l’afficher. Les autres fichiers se téléchargent depuis l’onglet Fichiers.</p>
                </div>
                <div class="wp-side__panel" id="wzp-tab-files" role="tabpanel" hidden>
                  <div id="wzp-files"></div>
                  <p class="wp-panel__hint">Fichiers d’origine de l’archive, tels quels.</p>
                </div>
                <div class="wp-side__panel" id="wzp-tab-issues" role="tabpanel" hidden>
                  <div id="wzp-issues"></div>
                </div>
              </aside>
            </div>
          </div>
        </section>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const drop = $('wzp-drop');
    const input = $('wzp-file');
    const errorBox = $('wzp-error');
    const runError = $('wzp-run-error');
    const info = $('wzp-info');
    const previewPanel = $('wzp-preview-panel');
    const previewer = $('wzp-previewer');
    const frame = $('wzp-frame');
    const viewport = $('wzp-viewport');
    const pageSelect = $('wzp-page');
    const treeBox = $('wzp-tree');
    const filesBox = $('wzp-files');
    const issuesBox = $('wzp-issues');
    const issueCount = $('wzp-issue-count');
    const body = $('wzp-body');
    const side = $('wzp-side');
    const fsBtn = $('wzp-fullscreen');
    const sideBtn = $('wzp-side-toggle');

    let archive = null;
    let currentPage = '';
    let baseIssues = [];
    let runtimeIssues = [];
    let loadToken = 0;
    let loading = false;

    const MIME_BY_KIND = {
      html: 'text/html;charset=utf-8', css: 'text/css;charset=utf-8', js: 'text/javascript;charset=utf-8',
      image: 'application/octet-stream', font: 'application/octet-stream', media: 'application/octet-stream',
      data: 'application/json;charset=utf-8', other: 'application/octet-stream',
    };

    const renderTree = () => {
      const tree = buildFileTree(archive.files);
      const renderNode = (node) => {
        if (node.type === 'file') {
          const file = node.file;
          if (file.kind === 'html') {
            const active = file.path === currentPage ? ' is-active' : '';
            return `<li><button type="button" class="wp-tree__file${active}" data-page="${escapeHtml(file.path)}" title="${escapeHtml(file.path)}">${icon('FileCode')}<span>${escapeHtml(node.name)}</span></button></li>`;
          }
          return `<li><span class="wp-tree__static" title="${escapeHtml(file.path)}">${icon(kindIcon(file.kind))}<span>${escapeHtml(node.name)}</span></span></li>`;
        }
        const children = node.children.map(renderNode).join('');
        return `<li><div class="wp-tree__folder">${icon('FolderOpen')}<span>${escapeHtml(node.name || 'Racine')}</span></div><ul>${children}</ul></li>`;
      };
      treeBox.innerHTML = `<ul>${tree.children.map(renderNode).join('')}</ul>`;
    };

    const renderIssues = () => {
      const all = [
        ...baseIssues.map((item) => ({ ...item, tone: item.kind === 'missing' || item.kind === 'skipped' ? 'err' : 'warn' })),
        ...runtimeIssues,
      ];
      issueCount.textContent = String(all.length);
      if (!all.length) {
        issuesBox.innerHTML = '<p class="wp-issues__empty">Aucune erreur de chargement détectée. Les ressources externes et fonctions serveur apparaissent ici si elles sont signalées.</p>';
        return;
      }
      issuesBox.innerHTML = `<ul class="wp-issues">${all
        .map((item) => {
          const tone = item.tone === 'err' ? 'err' : item.tone === 'info' ? 'info' : 'warn';
          return `<li class="wp-issue--${tone}"><strong>${escapeHtml(item.label || '')}</strong>${item.detail ? `<span class="wp-meta">${escapeHtml(item.detail)}</span>` : ''}</li>`;
        })
        .join('')}</ul>`;
    };

    const addRuntimeIssue = (tone, label, detail = '') => {
      if (runtimeIssues.length >= 80) return;
      if (runtimeIssues.some((item) => item.label === label && item.detail === detail)) return;
      runtimeIssues.push({ tone, label, detail });
      renderIssues();
    };

    const setLoadingDoc = () => {
      frame.srcdoc = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>body{margin:0;display:grid;place-items:center;min-height:90vh;font-family:system-ui,sans-serif;color:#555;background:#fafafa}</style></head><body>Chargement de l’aperçu…</body></html>';
    };

    const loadPage = async (pagePath) => {
      if (!archive) return;
      const target = pagePath && archive.entries.has(pagePath) ? pagePath : detectMainCandidates(archive.files)[0];
      if (!target) {
        showBox(runError, alertHTML('Aucun fichier HTML trouvé dans cette archive : impossible de lancer l’aperçu.', 'err'));
        return;
      }
      const token = ++loadToken;
      currentPage = target;
      loading = true;
      runtimeIssues = [];
      baseIssues = [];
      hideBox(runError);
      pageSelect.value = target;
      renderTree();
      renderIssues();
      setLoadingDoc();
      try {
        const result = await buildPreviewPage({ archive, pagePath: target });
        if (token !== loadToken) return;
        baseIssues = [...result.errors, ...result.warnings];
        loading = false;
        frame.srcdoc = result.html;
        renderIssues();
      } catch (error) {
        if (token !== loadToken) return;
        loading = false;
        showBox(runError, alertHTML(errorText(error), 'err'));
        frame.srcdoc = '<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body></body></html>';
      }
    };

    const onMessage = (event) => {
      if (!archive || !frame.contentWindow || event.source !== frame.contentWindow) return;
      const msg = event.data;
      if (!msg || msg.__boussolePreview !== true) return;
      if (msg.page && msg.page !== currentPage) return;
      const data = msg.data || {};
      if (msg.type === 'navigate' && data.path) {
        if (archive.entries.has(data.path)) {
          pageSelect.value = data.path;
          loadPage(data.path);
        }
        return;
      }
      if (msg.type === 'missing') {
        addRuntimeIssue('err', `Lien local introuvable : ${data.href || ''}`, `depuis ${currentPage}`);
        return;
      }
      if (msg.type === 'form') {
        addRuntimeIssue('warn', 'Formulaire bloqué dans l’aperçu', `action « ${data.action || 'sans action'} » : un formulaire nécessite un serveur.`);
        return;
      }
      if (msg.type === 'error') {
        if (data.kind === 'resource') {
          addRuntimeIssue('err', `Ressource non chargée : ${data.url || ''}`, `balise <${data.tag || '?'}>`);
        } else {
          addRuntimeIssue('warn', `Erreur JavaScript : ${data.message || ''}`, data.line ? `ligne ${data.line}` : '');
        }
      }
    };

    const updateFullscreenButton = () => {
      const active = document.fullscreenElement === previewer || previewer.classList.contains('is-fullscreen');
      fsBtn.classList.toggle('is-active', active);
      fsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      fsBtn.innerHTML = `${icon(active ? 'Minimize2' : 'Maximize2')}<span>${active ? 'Quitter le plein écran' : 'Plein écran'}</span>`;
    };

    const toggleFullscreen = async () => {
      if (document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch { /* ignoré */ }
        return;
      }
      if (previewer.classList.contains('is-fullscreen')) {
        previewer.classList.remove('is-fullscreen');
        updateFullscreenButton();
        return;
      }
      try {
        await previewer.requestFullscreen();
      } catch {
        previewer.classList.add('is-fullscreen');
      }
      updateFullscreenButton();
    };

    const renderArchive = () => {
      const htmlFiles = archive.files.filter((file) => file.kind === 'html');
      $('wzp-file-chip').innerHTML = fileChipHTML(archive.sourceName || 'archive.zip', archive.zipSize);
      $('wzp-summary').innerHTML = chipsHTML([
        { label: 'Fichiers', value: archive.files.length, icon: 'Files' },
        { label: 'Taille ZIP', value: formatFileSize(archive.zipSize), icon: 'FileArchive' },
        { label: 'Pages HTML', value: htmlFiles.length, icon: 'FileCode', tone: htmlFiles.length ? 'ok' : 'err' },
        { label: 'Décompressé', value: formatFileSize(archive.totalUncompressed), icon: 'PackageOpen' },
        archive.ignoredCount ? { label: 'Fichiers ignorés', value: archive.ignoredCount, tone: 'warn', icon: 'CircleMinus' } : null,
      ]);
      const candidates = detectMainCandidates(archive.files);
      pageSelect.innerHTML = candidates
        .map((path) => `<option value="${escapeHtml(path)}">${escapeHtml(path)}</option>`)
        .join('');
      filesBox.innerHTML = fileListHTML(archive.files, { downloadable: true, limit: LIMITS.maxDisplayFiles });
    };

    const handleFile = async (file) => {
      hideBox(errorBox);
      hideBox(runError);
      previewPanel.hidden = true;
      info.hidden = true;
      archive = null;
      currentPage = '';
      baseIssues = [];
      runtimeIssues = [];
      loadToken += 1;
      if (!isZipName(file.name)) {
        showBox(errorBox, alertHTML('Ce fichier n’est pas une archive ZIP. Choisissez un fichier .zip.', 'err'));
        return;
      }
      if (file.size > LIMITS.maxZipBytes) {
        showBox(errorBox, alertHTML(`L’archive dépasse la limite de ${formatLimitMo(LIMITS.maxZipBytes)}.`, 'err'));
        return;
      }
      try {
        const bytes = await readBytes(file);
        archive = await readArchive(bytes);
        archive.sourceName = file.name;
        renderArchive();
        info.hidden = false;
        if (!detectMainCandidates(archive.files).length) {
          showBox(errorBox, alertHTML('Aucun fichier HTML trouvé dans cette archive : ajoutez une page .html pour pouvoir l’afficher.', 'err'));
          return;
        }
        previewPanel.hidden = false;
        await loadPage(detectMainCandidates(archive.files)[0]);
      } catch (error) {
        archive = null;
        showBox(errorBox, alertHTML(errorText(error), 'err'));
      }
    };

    const onTreeClick = (event) => {
      const button = event.target.closest('[data-page]');
      if (!button) return;
      const page = button.dataset.page;
      if (page && page !== currentPage) {
        pageSelect.value = page;
        loadPage(page);
      }
    };

    const onFilesClick = (event) => {
      const button = event.target.closest('[data-download]');
      if (!button || !archive) return;
      const path = button.dataset.download;
      const entry = archive.entries.get(path);
      if (!entry) return;
      downloadBytes(path.split('/').pop() || 'fichier', entry.bytes, MIME_BY_KIND[entry.kind] || 'application/octet-stream');
      showToast(`${path.split('/').pop()} téléchargé`);
    };

    const onDeviceClick = (event) => {
      const button = event.target.closest('[data-device]');
      if (!button) return;
      const device = button.dataset.device;
      viewport.dataset.device = device;
      root.querySelectorAll('[data-device]').forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    };

    const onTabClick = (event) => {
      const button = event.target.closest('[data-tab]');
      if (!button) return;
      const tab = button.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      ['tree', 'files', 'issues'].forEach((name) => {
        const panel = $(`wzp-tab-${name}`);
        if (panel) panel.hidden = name !== tab;
      });
    };

    const onPageChange = () => {
      if (pageSelect.value && pageSelect.value !== currentPage) loadPage(pageSelect.value);
    };

    const onRefresh = () => {
      if (archive && currentPage) loadPage(currentPage);
    };

    const onSideToggle = () => {
      const hidden = !side.hidden;
      side.hidden = hidden;
      body.classList.toggle('is-no-side', hidden);
      sideBtn.classList.toggle('is-active', !hidden);
      sideBtn.setAttribute('aria-pressed', hidden ? 'false' : 'true');
    };

    const onFullscreenChange = () => updateFullscreenButton();

    bindDrop(drop, input, handleFile);
    window.addEventListener('message', onMessage);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    treeBox.addEventListener('click', onTreeClick);
    filesBox.addEventListener('click', onFilesClick);
    root.querySelector('.wp-toolbar__group').addEventListener('click', onDeviceClick);
    root.querySelector('.wp-side__tabs').addEventListener('click', onTabClick);
    pageSelect.addEventListener('change', onPageChange);
    $('wzp-refresh').addEventListener('click', onRefresh);
    fsBtn.addEventListener('click', toggleFullscreen);
    sideBtn.addEventListener('click', onSideToggle);

    return () => {
      loadToken += 1;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement === previewer) {
        document.exitFullscreen().catch(() => {});
      }
      previewer.classList.remove('is-fullscreen');
    };
  },
};

/* ==========================================================================
   4. HTML to Offline Website
   ========================================================================== */

const htmlToOfflineWebsite = {
  id: 'html-to-offline-website',
  title: 'HTML to Offline Website',
  category: 'Création et conversion de sites Web',
  icon: 'CloudDownload',
  accent: 'red',
  description: 'Transformez un fichier HTML ou un projet ZIP en site utilisable hors connexion, avec ressources locales et rapport de compatibilité.',
  keywords: ['html', 'hors connexion', 'offline', 'site web', 'zip', 'ressources', 'télécharger', 'css', 'images', 'polices', 'rapport'],
  render() {
    return `
      <div class="wp-suite" id="off-root">
        <section class="wp-panel">
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('CloudDownload')}<span>Importer un fichier HTML ou un projet ZIP</span></h3>
            <p class="wp-panel__hint">HTML jusqu’à ${formatLimitMo(LIMITS.maxSingleFile)} · ZIP jusqu’à ${formatLimitMo(LIMITS.maxZipBytes)}</p>
          </div>
          <label class="file-drop wp-drop" id="off-drop" for="off-file">
            <span class="file-drop__icon">${icon('Upload')}</span>
            <strong>Choisir un fichier HTML ou une archive ZIP</strong>
            <small>Les ressources externes accessibles sont téléchargées via le relais Boussole (ou directement si le site l’autorise), puis réécrites en chemins locaux.</small>
            <input type="file" id="off-file" accept=".html,.htm,.xhtml,.zip,text/html,application/zip">
          </label>
          <div class="wp-alert wp-alert--err" id="off-error" role="alert" hidden></div>
          <div class="wp-stack" id="off-info" hidden>
            <div id="off-file-chip"></div>
            <div id="off-summary"></div>
          </div>
        </section>

        <section class="wp-panel" id="off-options" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('Settings2')}<span>Options hors connexion</span></h3>
          </div>
          <div class="wp-modes" role="radiogroup" aria-label="Mode de génération">
            <label class="wp-mode"><input type="radio" name="off-mode" value="project" checked><strong>${icon('FolderTree')}Projet complet</strong><small>Toutes les pages et ressources locales, plus les ressources externes téléchargées.</small></label>
            <label class="wp-mode"><input type="radio" name="off-mode" value="single"><strong>${icon('FileCode')}HTML unique</strong><small>Une seule page autonome avec les ressources intégrées.</small></label>
            <label class="wp-mode"><input type="radio" name="off-mode" value="local"><strong>${icon('CloudOff')}Ressources locales</strong><small>Réorganise le projet sans télécharger de ressources externes.</small></label>
          </div>
          <label class="check" style="margin-top:12px"><input type="checkbox" id="off-compress"><span class="check__box">${icon('Check')}</span><span class="check__label">Compression maximale de l’archive ZIP</span></label>
          <button type="button" class="btn btn--ink btn--block" id="off-run" style="margin-top:14px" disabled>${icon('CloudDownload')}<span>Créer le site hors connexion</span></button>
          ${progressHTML('off-progress')}
          <div class="note" style="margin-top:12px">${icon('Info')}<p>Les ressources externes sont téléchargées par le relais de Boussole (limite ${DOWNLOAD_LIMITS.maxFiles} fichiers, ${formatLimitMo(DOWNLOAD_LIMITS.maxTotalBytes)}, ${formatLimitMo(DOWNLOAD_LIMITS.maxPerResource)} par ressource). Les API, formulaires et backends ne peuvent pas fonctionner hors connexion : le rapport l’indique clairement.</p></div>
        </section>

        <div class="wp-alert wp-alert--err" id="off-run-error" role="alert" hidden></div>

        <section class="wp-panel" id="off-result-panel" hidden>
          <div class="wp-panel__head">
            <h3 class="wp-panel__title">${icon('CloudDownload')}<span>Site hors connexion</span></h3>
          </div>
          <div class="wp-stack" id="off-result"></div>
        </section>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const drop = $('off-drop');
    const input = $('off-file');
    const errorBox = $('off-error');
    const runError = $('off-run-error');
    const info = $('off-info');
    const options = $('off-options');
    const runBtn = $('off-run');
    const resultPanel = $('off-result-panel');
    const resultBox = $('off-result');
    const compressBox = $('off-compress');

    let source = null;
    let result = null;
    let busy = false;

    const renderSource = () => {
      if (source.type === 'zip') {
        const archive = source.archive;
        const htmlFiles = archive.files.filter((file) => file.kind === 'html');
        $('off-file-chip').innerHTML = fileChipHTML(source.name, archive.zipSize);
        $('off-summary').innerHTML = chipsHTML([
          { label: 'Fichiers', value: archive.files.length, icon: 'Files' },
          { label: 'Taille ZIP', value: formatFileSize(archive.zipSize), icon: 'FileArchive' },
          { label: 'Pages HTML', value: htmlFiles.length, icon: 'FileCode', tone: htmlFiles.length ? 'ok' : 'err' },
          { label: 'Décompressé', value: formatFileSize(archive.totalUncompressed), icon: 'PackageOpen' },
          archive.ignoredCount ? { label: 'Fichiers ignorés', value: archive.ignoredCount, tone: 'warn', icon: 'CircleMinus' } : null,
        ]);
      } else {
        $('off-file-chip').innerHTML = fileChipHTML(source.filename, new Blob([source.htmlText]).size, 'FileCode');
        $('off-summary').innerHTML = chipsHTML([
          { label: 'Fichier HTML', value: formatFileSize(new Blob([source.htmlText]).size), icon: 'FileCode', tone: 'ok' },
        ]);
      }
    };

    const renderReport = (report) => {
      const local = report.integrated.local;
      const downloaded = report.integrated.downloaded;
      const downloadedFiles = report.integrated.downloadedFiles || [];
      const integratedChips = chipsHTML([
        { label: 'HTML locaux', value: local.html, icon: 'FileCode' },
        { label: 'CSS locaux', value: local.css, icon: 'Palette' },
        { label: 'Scripts locaux', value: local.js, icon: 'Braces' },
        { label: 'Images locales', value: local.image, icon: 'Image' },
        { label: 'Polices locales', value: local.font, icon: 'Type' },
        local.other ? { label: 'Autres locaux', value: local.other, icon: 'Files' } : null,
        { label: 'CSS téléchargés', value: downloaded.css || 0, icon: 'Download', tone: downloaded.css ? 'ok' : 'muted' },
        { label: 'Scripts téléchargés', value: downloaded.js || 0, icon: 'Download', tone: downloaded.js ? 'ok' : 'muted' },
        { label: 'Images téléchargées', value: downloaded.image || 0, icon: 'Download', tone: downloaded.image ? 'ok' : 'muted' },
        { label: 'Polices téléchargées', value: downloaded.font || 0, icon: 'Download', tone: downloaded.font ? 'ok' : 'muted' },
        downloaded.other ? { label: 'Autres téléchargés', value: downloaded.other, icon: 'Download', tone: 'ok' } : null,
      ]);
      const downloadedSection = listSection({
        title: 'Ressources externes intégrées',
        iconName: 'Download',
        tone: 'ok',
        items: downloadedFiles,
        emptyText: 'Aucune ressource externe n’a été téléchargée.',
        render: (item) =>
          `<strong>${escapeHtml(item.path)}</strong><span class="wp-meta">${escapeHtml(typeLabel(item.category))} · ${formatFileSize(item.size)} · depuis ${escapeHtml(item.url)}</span>`,
      });
      return `
        <div>
          <h4 class="wp-section-title">Ressources intégrées</h4>
          <div class="wp-stack">
            ${integratedChips}
            <div class="wp-report">${downloadedSection}</div>
          </div>
        </div>
        <div>
          <h4 class="wp-section-title">Rapport de compatibilité hors connexion</h4>
          <div class="wp-report">
            ${listSection({
              title: 'Ressources externes encore nécessaires',
              iconName: 'ExternalLink',
              tone: 'warn',
              items: report.remainingExternal,
              emptyText: 'Aucune ressource externe restante.',
              render: (item) =>
                `<strong>${escapeHtml(item.url)}</strong><span class="wp-meta">${escapeHtml(typeLabel(item.type))} · ${escapeHtml(item.reason || 'non téléchargé')}${item.where ? ` · ${escapeHtml(item.where)}` : ''}</span>`,
            })}
            ${listSection({
              title: 'API distantes utilisées',
              iconName: 'Cloud',
              tone: 'warn',
              items: report.apis,
              emptyText: 'Aucune API distante détectée.',
              render: (item) =>
                `<strong>${escapeHtml(item.url)}</strong>${item.source ? `<span class="wp-meta">appelée dans ${escapeHtml(item.source)}</span>` : ''}`,
            })}
            ${listSection({
              title: 'Fonctions nécessitant un serveur (et solutions)',
              iconName: 'Server',
              tone: 'err',
              items: report.serverNeeds,
              emptyText: 'Aucune fonction serveur détectée.',
              render: (item) =>
                `<strong>${escapeHtml(item.label)}</strong>${item.detail ? `<span class="wp-meta">${escapeHtml(item.detail)}</span>` : ''}${item.solution ? `<span class="wp-meta">Solution : ${escapeHtml(item.solution)}</span>` : ''}`,
            })}
            ${listSection({
              title: 'Fonctionnalités impossibles hors ligne',
              iconName: 'CloudOff',
              tone: 'err',
              items: report.offlineImpossible,
              emptyText: 'Aucune fonctionnalité incompatible détectée.',
              render: (item) => escapeHtml(item),
            })}
            ${listSection({
              title: 'Fichiers manquants',
              iconName: 'FileWarning',
              tone: 'err',
              items: report.missing,
              emptyText: 'Aucun fichier référencé ne manque.',
              render: (item) =>
                `<strong>${escapeHtml(item.ref)}</strong>${item.where ? `<span class="wp-meta">référencé dans ${escapeHtml(item.where)}</span>` : ''}`,
            })}
            ${report.notIntegrated.length ? listSection({
              title: 'Ressources non intégrées (mode HTML unique)',
              iconName: 'CircleMinus',
              tone: 'warn',
              items: report.notIntegrated,
              render: (item) =>
                `<strong>${escapeHtml(item.ref)}</strong><span class="wp-meta">${escapeHtml(item.reason || '')}${item.where ? ` · ${escapeHtml(item.where)}` : ''}</span>`,
            }) : ''}
            ${listSection({
              title: 'Remarques',
              iconName: 'Info',
              tone: 'neutral',
              items: report.notes,
              emptyText: 'Aucune remarque.',
              render: (item) => escapeHtml(item),
            })}
          </div>
        </div>`;
    };

    const renderResult = () => {
      if (!result) return;
      const report = result.report;
      const stats = [
        { label: 'Archive ZIP', value: formatFileSize(result.stats.zipBytes), hint: result.outputName },
        { label: 'Fichiers', value: String(result.stats.files), hint: 'README.md inclus' },
        { label: 'Ressources téléchargées', value: String(result.stats.downloaded), hint: formatFileSize(result.stats.downloadedBytes) },
        { label: 'Externes restantes', value: String(report.counts.remaining), hint: report.counts.remaining ? 'à vérifier' : 'aucune' },
        { label: 'API distantes', value: String(report.counts.apis), hint: report.counts.apis ? 'incompatibles hors ligne' : 'aucune' },
        { label: 'Serveur nécessaire', value: String(report.counts.server), hint: report.counts.server ? 'voir les solutions' : 'aucun' },
      ];
      const highlight = new Set((result.files || []).filter((file) => file.downloaded).map((file) => file.path));
      resultBox.innerHTML = `
        ${verdictHTML(result.verdict)}
        ${statsHTML(stats)}
        <div class="wp-actions">
          <button type="button" class="btn btn--ink btn--sm" id="off-download">${icon('Download')}<span>Télécharger ${escapeHtml(result.outputName)}</span></button>
          <button type="button" class="btn btn--ghost btn--sm" id="off-copy-readme">${icon('Copy')}<span>Copier le README</span></button>
          <button type="button" class="btn btn--ghost btn--sm" id="off-download-readme">${icon('FileDown')}<span>Télécharger le README</span></button>
        </div>
        ${renderReport(report)}
        <div>
          <h4 class="wp-section-title">Arborescence du projet</h4>
          ${fileListHTML(result.files, { highlight })}
        </div>
        <div>
          <h4 class="wp-section-title">README.md</h4>
          <pre class="wp-readme" tabindex="0">${escapeHtml(result.readme || '')}</pre>
        </div>`;
      $('off-download').addEventListener('click', () => {
        downloadBytes(result.outputName, result.zipBytes, 'application/zip');
        showToast('Site hors connexion téléchargé');
      });
      const copyBtn = $('off-copy-readme');
      copyBtn.addEventListener('click', () => copyText(result.readme || '', copyBtn));
      $('off-download-readme').addEventListener('click', () => {
        downloadText('README.md', result.readme || '', 'text/markdown;charset=utf-8');
        showToast('README.md téléchargé');
      });
      resultPanel.hidden = false;
    };

    const handleFile = async (file) => {
      if (busy) return;
      hideBox(errorBox);
      hideBox(runError);
      resultPanel.hidden = true;
      result = null;
      source = null;
      info.hidden = true;
      options.hidden = true;
      runBtn.disabled = true;
      try {
        if (isZipName(file.name)) {
          if (file.size > LIMITS.maxZipBytes) throw new Error(`L’archive dépasse la limite de ${formatLimitMo(LIMITS.maxZipBytes)}.`);
          const bytes = await readBytes(file);
          const archive = await readArchive(bytes);
          archive.sourceName = file.name;
          if (!detectMainCandidates(archive.files).length) {
            throw new Error('Aucun fichier HTML trouvé dans cette archive : ajoutez une page .html pour créer le site hors connexion.');
          }
          source = { type: 'zip', archive, name: file.name };
        } else if (isHtmlName(file.name)) {
          if (file.size > LIMITS.maxSingleFile) throw new Error(`Le fichier dépasse la limite de ${formatLimitMo(LIMITS.maxSingleFile)}.`);
          const htmlText = await fileToText(file);
          if (!htmlText.trim()) throw new Error('Le fichier HTML est vide.');
          source = { type: 'html', htmlText, filename: file.name };
        } else {
          throw new Error('Format non pris en charge. Choisissez un fichier .html, .htm ou une archive .zip.');
        }
        renderSource();
        info.hidden = false;
        options.hidden = false;
        runBtn.disabled = false;
      } catch (error) {
        source = null;
        showBox(errorBox, alertHTML(errorText(error), 'err'));
      }
    };

    const run = async () => {
      if (!source || busy) return;
      busy = true;
      runBtn.disabled = true;
      hideBox(runError);
      resultPanel.hidden = true;
      setProgress(root, 'off-progress', 2, 'Préparation…');
      const modeInput = root.querySelector('input[name="off-mode"]:checked');
      const mode = modeInput ? modeInput.value : 'project';
      try {
        result = await buildOfflineSite({
          source,
          options: { mode, compress: compressBox.checked },
          onProgress: (percent, label) => setProgress(root, 'off-progress', percent, label),
        });
        renderResult();
        showToast('Site hors connexion généré');
      } catch (error) {
        result = null;
        showBox(runError, alertHTML(errorText(error), 'err'));
      } finally {
        busy = false;
        runBtn.disabled = !source;
        hideProgress(root, 'off-progress');
      }
    };

    bindDrop(drop, input, handleFile);
    runBtn.addEventListener('click', run);
  },
};

export const webProjectTools = [
  zipToSingleHtml,
  singleHtmlToZip,
  websiteZipPreviewer,
  htmlToOfflineWebsite,
];
