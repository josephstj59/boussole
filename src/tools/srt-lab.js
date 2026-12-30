import {
  icon, escapeHtml, copyText, showToast, copyButton, debounce,
} from '../lib/ui.js';
import { downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs,
} from '../lib/lab-utils.js';
import {
  formatSrt, parseSrtTimestamp, formatSrtTimestamp, scaleCues, sortCues,
  cuesDuration, analyzeSrt, formatShortTime,
} from '../lib/srt.js';

/* ==========================================================================
   Vague « Sous-titres » — éditeur SRT et synchroniseur, 100 % locaux.
   Aucun fichier n’est envoyé ; le brouillon de l’éditeur reste dans le
   navigateur (stockage local) et peut être effacé par « Réinitialiser ».
   ========================================================================== */

const SRT_RESET = `<button type="button" class="btn btn--ghost btn--sm" data-srt-reset>${icon('RotateCcw')}<span>Réinitialiser</span></button>`;

const SAMPLE_CUES = [
  { start: 500, end: 3000, text: 'Bienvenue dans l’éditeur de sous-titres Boussole.' },
  { start: 3500, end: 6500, text: 'Modifiez les temps et le texte : l’aperçu SRT se met à jour.' },
  { start: 7000, end: 9000, text: 'Exportez ensuite votre fichier .srt.' },
];

const freshCues = () => SAMPLE_CUES.map((cue, index) => ({ index: index + 1, ...cue }));

function countOverlaps(cues) {
  const ordered = sortCues(cues);
  let overlaps = 0;
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index].start < ordered[index - 1].end) overlaps += 1;
  }
  return overlaps;
}

/* ==========================================================================
   1. Subtitle SRT Editor
   ========================================================================== */

const subtitleSrtEditor = {
  id: 'subtitle-srt-editor',
  title: 'Subtitle SRT Editor',
  category: 'Vidéo et YouTube',
  icon: 'FileText',
  accent: 'blue',
  description: 'Créez et modifiez des sous-titres SRT : ajoutez, dupliquez, réordonnez et supprimez des blocs, avec aperçu en direct et export .srt.',
  keywords: ['sous-titres', 'srt', 'éditeur', 'subtitle editor', 'vtt', 'texte', 'vidéo', 'traduire', 'blocs', 'horodatage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="lab-toolbar">
            <label class="btn btn--ghost btn--sm lab-file-btn" for="sre-file">${icon('Upload')}<span>Importer un .srt</span><input type="file" id="sre-file" accept=".srt,.txt,text/plain" hidden /></label>
            <button type="button" class="btn btn--ghost btn--sm" data-sre="add">${icon('Plus')}<span>Ajouter un bloc</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-sre="sort">${icon('ArrowUpDown')}<span>Trier par début</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-sre="copy">${icon('Copy')}<span>Copier le SRT</span></button>
            <button type="button" class="btn btn--ink btn--sm" data-sre="download">${icon('Download')}<span>Télécharger .srt</span></button>
            ${SRT_RESET}
          </div>
          <p class="plus-status" data-sre="status" role="status" aria-live="polite">Modifiez les blocs ci-dessous : l’aperçu se met à jour automatiquement.</p>
          <div class="lab-cue-list" data-sre="list"></div>
          <div class="note">${icon('Info')}<p>Les temps s’écrivent au format <code>00:01:23,456</code> (heures:minutes:secondes,millisecondes). Un bloc dont la fin précède le début est signalé. Le brouillon est conservé dans ce navigateur ; « Réinitialiser » l’efface.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu SRT</span><span class="result-badge" data-sre="badge">3 blocs</span></div>
          <div class="img-stats" data-sre="stats"></div>
          <pre class="text-output lab-srt-preview" data-sre="preview" tabindex="0"></pre>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-sre="${name}"]`);
    const fileInput = root.querySelector('#sre-file');
    const list = q('list');
    const preview = q('preview');
    const status = q('status');
    const badge = q('badge');
    const stats = q('stats');
    let cues = freshCues();
    let issues = [];

    const persist = debounce(() => savePrefs('srt-editor', { cues }), 400);

    function updatePreview() {
      const text = cues.length ? formatSrt(cues) : '';
      preview.textContent = text || 'Aucun bloc : ajoutez un sous-titre ou importez un fichier .srt.';
      preview.classList.toggle('has-content', Boolean(text));
      badge.textContent = `${cues.length} bloc${cues.length > 1 ? 's' : ''}`;
      const overlaps = countOverlaps(cues);
      stats.innerHTML = [
        ['Blocs', String(cues.length)],
        ['Durée totale', formatShortTime(cuesDuration(cues))],
        ['Chevauchements', String(overlaps)],
      ].map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      return { text, overlaps };
    }

    function refreshStatus() {
      const { overlaps } = updatePreview();
      issues = [];
      cues.forEach((cue, index) => {
        if (cue.end <= cue.start) issues.push(`Bloc ${index + 1} : la fin doit être après le début.`);
      });
      if (overlaps > 0) issues.push(`${overlaps} chevauchement${overlaps > 1 ? 's' : ''} entre sous-titres.`);
      if (issues.length) setStatus(status, issues.join(' '), 'error');
      else setStatus(status, `${cues.length} bloc${cues.length > 1 ? 's' : ''} · durée totale ${formatShortTime(cuesDuration(cues))}. Prêt à exporter.`, 'success');
    }

    function renderList() {
      if (!cues.length) {
        list.innerHTML = '<p class="hint">Aucun bloc. Cliquez sur « Ajouter un bloc » ou importez un fichier .srt.</p>';
      } else {
        list.innerHTML = cues.map((cue, index) => `
          <article class="lab-cue" data-cue="${index}">
            <div class="lab-cue__head">
              <strong class="lab-cue__num">Bloc ${index + 1}</strong>
              <div class="lab-cue__actions">
                <button type="button" class="lab-icon-btn" data-cue-action="up" aria-label="Monter le bloc ${index + 1}" title="Monter" ${index === 0 ? 'disabled' : ''}>${icon('ArrowUp')}</button>
                <button type="button" class="lab-icon-btn" data-cue-action="down" aria-label="Descendre le bloc ${index + 1}" title="Descendre" ${index === cues.length - 1 ? 'disabled' : ''}>${icon('ArrowDown')}</button>
                <button type="button" class="lab-icon-btn" data-cue-action="duplicate" aria-label="Dupliquer le bloc ${index + 1}" title="Dupliquer">${icon('Copy')}</button>
                <button type="button" class="lab-icon-btn lab-icon-btn--danger" data-cue-action="delete" aria-label="Supprimer le bloc ${index + 1}" title="Supprimer">${icon('Trash2')}</button>
              </div>
            </div>
            <div class="control-grid lab-cue__times">
              <div class="field"><label for="sre-start-${index}">Début</label><input class="input mono" id="sre-start-${index}" type="text" inputmode="numeric" spellcheck="false" value="${formatSrtTimestamp(cue.start)}" data-cue-start /></div>
              <div class="field"><label for="sre-end-${index}">Fin</label><input class="input mono" id="sre-end-${index}" type="text" inputmode="numeric" spellcheck="false" value="${formatSrtTimestamp(cue.end)}" data-cue-end /></div>
            </div>
            <div class="field"><label class="lab-sr-only" for="sre-text-${index}">Texte du bloc ${index + 1}</label><textarea class="textarea" id="sre-text-${index}" rows="2" data-cue-text>${escapeHtml(cue.text)}</textarea></div>
          </article>`).join('');
      }
      refreshStatus();
    }

    function readCueField(input, cue, key) {
      const raw = input.value.trim();
      const value = parseSrtTimestamp(raw);
      if (value === null) {
        input.classList.add('is-invalid');
        input.setAttribute('aria-invalid', 'true');
        setStatus(status, `Horodatage invalide pour « ${raw || 'vide'} ». Utilisez le format 00:01:23,456.`, 'error');
        return false;
      }
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
      if (value !== cue[key]) {
        cue[key] = value;
        persist();
        refreshStatus();
      }
      return true;
    }

    list.addEventListener('input', (event) => {
      const card = event.target.closest('[data-cue]');
      if (!card) return;
      const index = Number(card.dataset.cue);
      const cue = cues[index];
      if (!cue) return;
      if (event.target.matches('[data-cue-text]')) {
        cue.text = event.target.value;
        persist();
        updatePreview();
      } else if (event.target.matches('[data-cue-start]')) readCueField(event.target, cue, 'start');
      else if (event.target.matches('[data-cue-end]')) readCueField(event.target, cue, 'end');
    });
    list.addEventListener('change', (event) => {
      const card = event.target.closest('[data-cue]');
      if (!card) return;
      const cue = cues[Number(card.dataset.cue)];
      if (!cue) return;
      if (event.target.matches('[data-cue-start]')) {
        if (parseSrtTimestamp(event.target.value) !== null) event.target.value = formatSrtTimestamp(cue.start);
        refreshStatus();
      } else if (event.target.matches('[data-cue-end]')) {
        if (parseSrtTimestamp(event.target.value) !== null) event.target.value = formatSrtTimestamp(cue.end);
        refreshStatus();
      }
    });
    list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-cue-action]');
      if (!button) return;
      const card = button.closest('[data-cue]');
      const index = Number(card.dataset.cue);
      const action = button.dataset.cueAction;
      if (action === 'up' && index > 0) {
        [cues[index - 1], cues[index]] = [cues[index], cues[index - 1]];
      } else if (action === 'down' && index < cues.length - 1) {
        [cues[index + 1], cues[index]] = [cues[index], cues[index + 1]];
      } else if (action === 'duplicate') {
        const duration = Math.max(400, cues[index].end - cues[index].start);
        const copy = {
          start: cues[index].end + 100,
          end: cues[index].end + 100 + duration,
          text: cues[index].text,
        };
        cues.splice(index + 1, 0, copy);
      } else if (action === 'delete') {
        cues.splice(index, 1);
      }
      persist();
      renderList();
    });

    q('add').addEventListener('click', () => {
      const last = cues[cues.length - 1];
      const start = last ? last.end + 300 : 0;
      cues.push({ start, end: start + 2000, text: 'Nouveau sous-titre' });
      persist();
      renderList();
      const added = list.querySelector(`[data-cue="${cues.length - 1}"]`);
      if (added) {
        added.scrollIntoView({ block: 'nearest' });
        added.querySelector('[data-cue-text]')?.focus();
      }
    });
    q('sort').addEventListener('click', () => {
      if (cues.length < 2) return;
      cues = sortCues(cues);
      persist();
      renderList();
      setStatus(status, 'Blocs triés par heure de début.', 'success');
    });
    q('copy').addEventListener('click', () => {
      const { text } = updatePreview();
      if (!text) { setStatus(status, 'Aucun sous-titre à copier.', 'error'); return; }
      copyText(text, q('copy'));
    });
    q('download').addEventListener('click', () => {
      const { text } = updatePreview();
      if (!text) { setStatus(status, 'Aucun sous-titre à télécharger.', 'error'); return; }
      const invalid = cues.some((cue) => cue.end <= cue.start);
      downloadText('sous-titres.srt', text, 'application/x-subrip;charset=utf-8');
      showToast('Fichier .srt téléchargé');
      if (invalid) setStatus(status, 'Fichier téléchargé, mais certains blocs ont une fin antérieure ou égale au début : corrigez-les.', 'error');
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        setStatus(status, 'Fichier trop volumineux (2 Mo maximum pour un fichier de sous-titres).', 'error');
        fileInput.value = '';
        return;
      }
      try {
        const text = await file.text();
        const parsed = analyzeSrt(text);
        if (!parsed.cues.length) {
          setStatus(status, parsed.problems[0] || 'Aucun sous-titre lisible dans ce fichier. Vérifiez qu’il s’agit bien d’un fichier .srt.', 'error');
          return;
        }
        cues = parsed.cues.map((cue, index) => ({ index: index + 1, start: cue.start, end: cue.end, text: cue.text }));
        persist();
        renderList();
        setStatus(status, `${cues.length} bloc${cues.length > 1 ? 's' : ''} importé${cues.length > 1 ? 's' : ''} depuis « ${file.name} »${parsed.problems.length ? ` · ${parsed.problems.length} avertissement${parsed.problems.length > 1 ? 's' : ''}` : ''}.`, parsed.problems.length ? '' : 'success');
      } catch {
        setStatus(status, 'Lecture du fichier impossible.', 'error');
      } finally {
        fileInput.value = '';
      }
    });
    root.querySelector('[data-srt-reset]').addEventListener('click', () => {
      cues = freshCues();
      clearPrefs('srt-editor');
      fileInput.value = '';
      renderList();
      setStatus(status, 'Éditeur réinitialisé avec trois blocs d’exemple.', 'success');
    });

    const saved = loadPrefs('srt-editor', null);
    if (saved && Array.isArray(saved.cues) && saved.cues.length) {
      const restored = saved.cues
        .filter((cue) => cue && Number.isFinite(Number(cue.start)) && Number.isFinite(Number(cue.end)))
        .map((cue, index) => ({ index: index + 1, start: Math.max(0, Math.round(Number(cue.start))), end: Math.max(0, Math.round(Number(cue.end))), text: String(cue.text ?? '') }));
      if (restored.length) cues = restored;
    }
    renderList();
  },
};

/* ==========================================================================
   2. Subtitle Synchronizer
   ========================================================================== */

const sampleSrt = () => formatSrt(SAMPLE_CUES);

const subtitleSynchronizer = {
  id: 'subtitle-synchronizer',
  title: 'Subtitle Synchronizer',
  category: 'Vidéo et YouTube',
  icon: 'TimerReset',
  accent: 'yellow',
  description: 'Décalez ou étirez tous les sous-titres d’un fichier SRT pour les caler sur la vidéo, avec aperçu avant/après et export.',
  keywords: ['sous-titres', 'synchroniser', 'décalage', 'srt', 'subtitle synchronizer', 'désynchronisé', 'retard', 'avance', 'vitesse', 'ajuster'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="ssy-file">
            <span class="file-drop__icon">${icon('Upload')}</span>
            <strong>Importer un fichier .srt</strong>
            <small>2 Mo maximum · ou collez le texte ci-dessous</small>
            <input type="file" id="ssy-file" accept=".srt,.txt,text/plain" />
          </label>
          <div class="field">
            <label for="ssy-text">Sous-titres au format SRT</label>
            <textarea class="textarea mono" id="ssy-text" rows="7" spellcheck="false" data-ssy="text"></textarea>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-ssy="parse">${icon('RefreshCw')}<span>Analyser le texte</span></button>
          <div class="control-grid">
            <div class="field">
              <label for="ssy-offset">Décalage (ms)</label>
              <div class="control"><input class="input" id="ssy-offset" type="number" step="50" min="-600000" max="600000" value="0" data-ssy="offset" /><span class="control__suffix">ms</span></div>
              <p class="hint">Positif = sous-titres plus tard. 1000 ms = 1 seconde.</p>
            </div>
            <div class="field">
              <label for="ssy-factor">Facteur d’étirement</label>
              <div class="control"><input class="input" id="ssy-factor" type="number" step="0.001" min="0.5" max="2" value="1.000" data-ssy="factor" /><span class="control__suffix">×</span></div>
              <p class="hint">1,000 = durée inchangée. 1,010 étire de 1 % (corrige une dérive progressive).</p>
            </div>
          </div>
          <div class="field">
            <span class="field-label">Décalage rapide</span>
            <div class="pill-group" role="group" aria-label="Décalage rapide">
              ${[-5000, -1000, -500, -100, 100, 500, 1000, 5000].map((value) => `<button type="button" class="pill" data-ssy-quick="${value}">${value > 0 ? '+' : ''}${value >= 1000 || value <= -1000 ? `${value / 1000} s` : `${value} ms`}</button>`).join('')}
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-ssy="apply" disabled>${icon('Check')}<span>Valider et repartir de zéro</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-ssy="copy" disabled>${icon('Copy')}<span>Copier le SRT</span></button>
            <button type="button" class="btn btn--ink btn--sm" data-ssy="download" disabled>${icon('Download')}<span>Télécharger .srt</span></button>
            ${SRT_RESET}
          </div>
          <p class="plus-status" data-ssy="status" role="status" aria-live="polite">Importez un fichier ou utilisez l’exemple pour ajuster la synchronisation.</p>
          <div class="note">${icon('Info')}<p>Le décalage ajoute (ou retire) une durée fixe à tous les blocs. Le facteur multiplie la chronologie depuis le début (00:00:00) : il corrige des sous-titres de plus en plus en retard. « Valider et repartir de zéro » enregistre le résultat comme nouveau texte et remet les réglages à zéro.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu synchronisé</span>${copyButton('ssy-copy-head')}</div>
          <div class="plus-cards" data-ssy="cards"></div>
          <div class="lab-table-wrap" data-ssy="table"><p class="hint">Les temps avant / après s’afficheront ici.</p></div>
          <pre class="text-output lab-srt-preview" data-ssy="preview" tabindex="0"></pre>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-ssy="${name}"]`);
    const fileInput = root.querySelector('#ssy-file');
    const textArea = q('text');
    const offsetInput = q('offset');
    const factorInput = q('factor');
    const preview = q('preview');
    const tableEl = q('table');
    const cards = q('cards');
    const status = q('status');
    const copyHead = root.querySelector('#ssy-copy-head');
    const applyBtn = q('apply');
    let sourceCues = [];
    let resultCues = [];
    let resultText = '';
    let problems = [];
    const savedTiming = loadPrefs('srt-synchronizer', null);
    if (savedTiming && typeof savedTiming === 'object') {
      if (Number.isFinite(Number(savedTiming.offset))) offsetInput.value = String(clamp(Math.round(Number(savedTiming.offset)), -600000, 600000));
      if (Number.isFinite(Number(savedTiming.factor))) factorInput.value = String(clamp(Number(savedTiming.factor), 0.5, 2));
    }
    const persistTiming = () => savePrefs('srt-synchronizer', {
      offset: clamp(Math.round(Number(offsetInput.value) || 0), -600000, 600000),
      factor: clamp(Number(factorInput.value) || 1, 0.5, 2),
    });

    function formatOffset(ms) {
      const value = Math.round(Number(ms) || 0);
      return `${value > 0 ? '+' : ''}${value.toLocaleString('fr-FR')} ms`;
    }

    function recompute() {
      if (!sourceCues.length) {
        resultCues = [];
        resultText = '';
        preview.textContent = 'Aucun sous-titre chargé.';
        preview.classList.remove('has-content');
        tableEl.innerHTML = '<p class="hint">Les temps avant / après s’afficheront ici.</p>';
        cards.innerHTML = '';
        copyHead.disabled = true;
        applyBtn.disabled = true;
        ['copy', 'download'].forEach((name) => { q(name).disabled = true; });
        return;
      }
      const offset = clamp(Math.round(Number(offsetInput.value) || 0), -600000, 600000);
      const factor = clamp(Number(factorInput.value) || 1, 0.5, 2);
      resultCues = scaleCues(sourceCues, factor, offset);
      resultText = formatSrt(resultCues);
      preview.textContent = resultText;
      preview.classList.add('has-content');
      const beforeDuration = cuesDuration(sourceCues);
      const afterDuration = cuesDuration(resultCues);
      cards.innerHTML = [
        ['Sous-titres', String(resultCues.length)],
        ['Décalage', formatOffset(offset)],
        ['Facteur', factor.toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })],
        ['Fin du dernier', formatShortTime(afterDuration)],
      ].map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      const rows = resultCues.slice(0, 16).map((cue, index) => `<tr><td>${index + 1}</td><td class="mono">${formatSrtTimestamp(sourceCues[index].start)} → ${formatSrtTimestamp(sourceCues[index].end)}</td><td class="mono">${formatSrtTimestamp(cue.start)} → ${formatSrtTimestamp(cue.end)}</td></tr>`).join('');
      tableEl.innerHTML = `<div class="table-wrap plus-table-scroll"><table class="data-table"><thead><tr><th>#</th><th>Avant</th><th>Après</th></tr></thead><tbody>${rows}</tbody></table></div>${resultCues.length > 16 ? `<p class="hint">Aperçu limité aux 16 premiers blocs sur ${resultCues.length}.</p>` : ''}`;
      copyHead.disabled = false;
      applyBtn.disabled = false;
      q('copy').disabled = false;
      q('download').disabled = false;
      const warn = problems.length ? ` · ${problems.length} avertissement${problems.length > 1 ? 's' : ''}` : '';
      const drift = (afterDuration - beforeDuration) / 1000;
      setStatus(status, `${resultCues.length} sous-titre${resultCues.length > 1 ? 's' : ''} · décalage ${formatOffset(offset)} · fin ${formatShortTime(afterDuration)} (${drift >= 0 ? '+' : ''}${drift.toFixed(1).replace('.', ',')} s)${warn}.`, problems.length ? '' : 'success');
    }
    const schedule = debounce(recompute, 120);

    function loadText(text, origin = '') {
      const parsed = analyzeSrt(text);
      problems = parsed.problems;
      sourceCues = parsed.cues;
      if (!parsed.cues.length) {
        recompute();
        setStatus(status, parsed.problems[0] || 'Aucun sous-titre valide trouvé. Vérifiez le format SRT.', 'error');
        return;
      }
      recompute();
      if (origin) setStatus(status, `${parsed.cues.length} bloc${parsed.cues.length > 1 ? 's' : ''} analysé${parsed.cues.length > 1 ? 's' : ''} depuis « ${origin} »${problems.length ? ` · ${problems.length} avertissement${problems.length > 1 ? 's' : ''}` : ''}.`, problems.length ? '' : 'success');
    }

    q('parse').addEventListener('click', () => loadText(textArea.value));
    textArea.addEventListener('change', () => loadText(textArea.value));
    offsetInput.addEventListener('input', () => { persistTiming(); schedule(); });
    factorInput.addEventListener('input', () => { persistTiming(); schedule(); });
    root.querySelectorAll('[data-ssy-quick]').forEach((button) => {
      button.addEventListener('click', () => {
        offsetInput.value = String(clamp((Number(offsetInput.value) || 0) + Number(button.dataset.ssyQuick), -600000, 600000));
        persistTiming();
        recompute();
      });
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        setStatus(status, 'Fichier trop volumineux (2 Mo maximum).', 'error');
        fileInput.value = '';
        return;
      }
      try {
        const text = await file.text();
        textArea.value = text;
        offsetInput.value = '0';
        factorInput.value = '1.000';
        persistTiming();
        loadText(text, file.name);
      } catch {
        setStatus(status, 'Lecture du fichier impossible.', 'error');
      } finally {
        fileInput.value = '';
      }
    });
    q('apply').addEventListener('click', () => {
      if (!resultCues.length) return;
      textArea.value = resultText;
      offsetInput.value = '0';
      factorInput.value = '1.000';
      persistTiming();
      loadText(resultText);
      setStatus(status, `${resultCues.length} sous-titre${resultCues.length > 1 ? 's' : ''} validé${resultCues.length > 1 ? 's' : ''} : le résultat devient le nouveau texte de départ.`, 'success');
    });
    const copyAction = (button) => {
      if (!resultText) return;
      copyText(resultText, button === copyHead ? copyHead : q('copy'));
    };
    copyHead.addEventListener('click', () => copyAction(copyHead));
    q('copy').addEventListener('click', () => copyAction(q('copy')));
    q('download').addEventListener('click', () => {
      if (!resultText) return;
      downloadText('sous-titres-synchronises.srt', resultText, 'application/x-subrip;charset=utf-8');
      showToast('Sous-titres synchronisés téléchargés');
    });
    root.querySelector('[data-srt-reset]').addEventListener('click', () => {
      textArea.value = sampleSrt();
      offsetInput.value = '0';
      factorInput.value = '1.000';
      persistTiming();
      problems = [];
      sourceCues = [];
      fileInput.value = '';
      loadText(textArea.value);
      setStatus(status, 'Synchroniseur réinitialisé avec l’exemple.', 'success');
    });

    textArea.value = sampleSrt();
    loadText(textArea.value);
  },
};

export const srtLabTools = [subtitleSrtEditor, subtitleSynchronizer];
