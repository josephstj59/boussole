import {
  icon, escapeHtml, copyText, showToast, formatFileSize, copyButton,
} from '../lib/ui.js';
import { downloadText, fileToText } from '../lib/toolkit.js';
import { classifyFile } from '../lib/signatures.js';
import {
  buildRenamedNames, groupFilesBySize, mergeTextContents,
} from '../lib/file-utils.js';
import {
  detectDelimiter, parseDelimited, toCSVText, rowsToObjects,
} from '../lib/csv.js';

/* ==========================================================================
   Vague « Fichiers » — 5 nouveaux outils, 100 % locaux.
   ========================================================================== */

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

async function readBytes(file, maxBytes = Infinity) {
  const part = Number.isFinite(maxBytes) ? file.slice(0, maxBytes) : file;
  if (part && typeof part.arrayBuffer === 'function') return new Uint8Array(await part.arrayBuffer());
  return new Uint8Array(await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsArrayBuffer(part);
  }));
}

async function shaDigest(algorithm, bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Le calcul d’empreinte nécessite un navigateur récent et une connexion sécurisée (HTTPS).');
  const digest = await globalThis.crypto.subtle.digest(algorithm, bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/* ==========================================================================
   1. File Signature Checker
   ========================================================================== */

const fileSignatureChecker = {
  id: 'file-signature-checker',
  title: 'File Signature Checker',
  category: 'Fichiers et archives',
  icon: 'Fingerprint',
  accent: 'ink',
  description: 'Vérifiez le véritable format d’un fichier à partir de ses premiers octets et comparez-le à son extension.',
  keywords: ['signature', 'format', 'magic bytes', 'type de fichier', 'extension', 'vérifier', 'fichier', 'file signature'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="fs-file">
            <span class="file-drop__icon">${icon('FileSearch')}</span>
            <strong>Choisir un fichier à identifier</strong>
            <small>N’importe quel format · 100 Mo maximum · lecture des 64 premiers Ko</small>
            <input type="file" id="fs-file" />
          </label>
          <p class="plus-status" data-fs="status" role="status" aria-live="polite">Aucun fichier sélectionné.</p>
          <div class="note">${icon('ShieldCheck')}<p>Seuls les premiers octets sont lus, localement. Un exécutable renommé en .jpg sera repéré ; un fichier chiffré ou compressé sans en-tête connu restera « non reconnu ».</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Format réel</span>${copyButton('fs-copy')}</div>
          <div class="result-value" data-fs="headline" style="font-size:21px">—</div>
          <p class="result-sub" data-fs="sub">Choisissez un fichier pour commencer.</p>
          <div class="breakdown" data-fs="rows"></div>
          <div data-fs="extra"></div>
          <div class="plus-actions" style="margin-top:10px">
            <button type="button" class="btn btn--ghost btn--sm" data-fs="download" disabled>${icon('Download')}<span>Télécharger le rapport</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-fs="${name}"]`);
    const fileInput = root.querySelector('#fs-file');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const rows = q('rows');
    const extra = q('extra');
    const copyBtn = root.querySelector('#fs-copy');
    const downloadBtn = q('download');
    let report = '';

    copyBtn.addEventListener('click', () => { if (report) copyText(report, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!report) return;
      downloadText('boussole-signature-fichier.txt', `${report}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport téléchargé');
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      report = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      headline.textContent = '—';
      sub.textContent = 'Lecture du fichier…';
      rows.innerHTML = '';
      extra.innerHTML = '';
      setStatus(status, `Analyse de « ${file.name} »…`);
      try {
        if (file.size === 0) throw new Error('Ce fichier est vide : aucune signature à analyser.');
        if (file.size > 100 * 1024 * 1024) throw new Error('Ce fichier dépasse 100 Mo. Utilisez un extrait plus petit pour vérifier sa signature.');
        const bytes = await readBytes(file, 64 * 1024);
        const info = classifyFile(bytes, file.name);
        const verdicts = {
          match: { label: 'Extension cohérente', cls: 'plus-chip--ok', text: `L’extension « .${info.ext} » correspond au contenu réel.` },
          mismatch: { label: 'Incohérence détectée', cls: 'plus-chip--bad', text: info.reason },
          unknown: { label: 'Vérification incomplète', cls: '', text: info.reason },
        };
        const verdict = verdicts[info.verdict] || verdicts.unknown;
        headline.textContent = info.detected.empty ? 'Fichier vide' : info.detected.label;
        sub.innerHTML = `<span class="plus-chip ${verdict.cls}">${escapeHtml(verdict.label)}</span> ${escapeHtml(verdict.text)}`;
        rows.innerHTML = [
          ['Nom du fichier', file.name],
          ['Taille', formatFileSize(file.size)],
          ['Extension annoncée', info.ext ? `.${info.ext}` : 'Aucune'],
          ['Format réel détecté', info.detected.label],
          ['Type MIME correspondant', info.detected.mime],
          ['Extensions typiques', info.detected.extensions.length ? info.detected.extensions.map((ext) => `.${ext}`).join(', ') : '—'],
        ].map(([label, value], index) => `<div class="breakdown__row${index === 3 ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        extra.innerHTML = `<p class="hint" style="margin:10px 0 4px">Début du fichier (hexadécimal)</p><pre class="plus-code">${escapeHtml(info.signature)}</pre>`;
        report = [
          'File Signature Checker — Boussole',
          `Fichier : ${file.name}`,
          `Taille : ${formatFileSize(file.size)}`,
          `Format détecté : ${info.detected.label} (${info.detected.mime})`,
          `Extension annoncée : ${info.ext ? `.${extOf(info.ext)}` : 'aucune'}`,
          `Verdict : ${verdict.label} — ${verdict.text}`,
          `Signature (16 premiers octets) : ${info.signature}`,
        ].join('\n');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        setStatus(status, verdict.text, info.verdict === 'mismatch' ? 'error' : 'success');
      } catch (error) {
        headline.textContent = '—';
        sub.textContent = error?.message || 'Analyse impossible.';
        rows.innerHTML = '';
        extra.innerHTML = '';
        setStatus(status, error?.message || 'Analyse impossible.', 'error');
      }
    });

    function extOf(ext) { return ext.replace(/^\./, ''); }
  },
};

/* ==========================================================================
   2. Batch File Renamer
   ========================================================================== */

const batchFileRenamer = {
  id: 'batch-file-renamer',
  title: 'Batch File Renamer',
  category: 'Fichiers et archives',
  icon: 'FilePenLine',
  accent: 'blue',
  description: 'Préparez le renommage de plusieurs fichiers en lot (préfixe, suffixe, remplacement, numérotation) et téléchargez la liste.',
  keywords: ['renommer', 'lot', 'fichiers', 'batch', 'préfixe', 'suffixe', 'numérotation', 'renamer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="br-file">
            <span class="file-drop__icon">${icon('Files')}</span>
            <strong>Choisir les fichiers à renommer</strong>
            <small>Plusieurs fichiers acceptés · aucun fichier n’est modifié sur votre appareil</small>
            <input type="file" id="br-file" multiple />
          </label>
          <div class="plus-steps-controls">
            <div class="field"><label for="br-prefix">Préfixe</label><input class="input" id="br-prefix" type="text" placeholder="Ex. : vacances-" /></div>
            <div class="field"><label for="br-suffix">Suffixe</label><input class="input" id="br-suffix" type="text" placeholder="Ex. : -2026" /></div>
            <div class="field"><label for="br-find">Rechercher</label><input class="input" id="br-find" type="text" placeholder="Ex. : IMG_" /></div>
            <div class="field"><label for="br-replace">Remplacer par</label><input class="input" id="br-replace" type="text" placeholder="Ex. : photo_" /></div>
            <div class="field"><label for="br-case">Casse</label><div class="select-wrap"><select class="select" id="br-case">
              <option value="keep">Conserver</option><option value="lower">minuscules</option><option value="upper">MAJUSCULES</option><option value="title">Première Lettre</option>
            </select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="br-pad">Chiffres de numérotation</label><div class="control"><input class="input" id="br-pad" type="number" min="1" max="8" value="2" /><span class="control__suffix">chiffres</span></div></div>
            <div class="field"><label for="br-start">Numéro de départ</label><input class="input" id="br-start" type="number" value="1" /></div>
            <div class="field"><label for="br-step">Pas</label><input class="input" id="br-step" type="number" value="1" /></div>
          </div>
          <div class="plus-actions">
            <label class="check"><input type="checkbox" id="br-numbering" /><span class="check__box">${icon('Check')}</span><span class="check__label">Ajouter une numérotation</span></label>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-br="preview">${icon('RefreshCw')}<span>Aperçu du renommage</span></button>
          <p class="plus-status" data-br="status" role="status" aria-live="polite">Choisissez des fichiers puis préparez l’aperçu.</p>
          <div class="note">${icon('Info')}<p>Pour des raisons de sécurité, le navigateur ne peut pas renommer les fichiers d’un dossier directement. Cet outil prépare la liste exacte « avant → après », à appliquer avec votre gestionnaire de fichiers ou un script.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Nouveaux noms</span>${copyButton('br-copy')}</div>
          <div class="result-value" data-br="headline" style="font-size:20px">—</div>
          <p class="result-sub" data-br="sub">L’aperçu apparaîtra ici.</p>
          <div class="plus-file-list" data-br="list" style="margin-top:10px"></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-br="download-txt" disabled>${icon('Download')}<span>Liste .txt</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-br="download-csv" disabled>${icon('FileSpreadsheet')}<span>Liste .csv</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-br="${name}"]`);
    const fileInput = root.querySelector('#br-file');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const list = q('list');
    const copyBtn = root.querySelector('#br-copy');
    const txtBtn = q('download-txt');
    const csvBtn = q('download-csv');
    let files = [];
    let current = [];
    let currentText = '';

    function options() {
      return {
        prefix: root.querySelector('#br-prefix').value,
        suffix: root.querySelector('#br-suffix').value,
        find: root.querySelector('#br-find').value,
        replace: root.querySelector('#br-replace').value,
        caseMode: root.querySelector('#br-case').value,
        numbering: root.querySelector('#br-numbering').checked,
        start: Number(root.querySelector('#br-start').value) || 1,
        step: Number(root.querySelector('#br-step').value) || 1,
        pad: Number(root.querySelector('#br-pad').value) || 2,
      };
    }

    function renderPreview() {
      if (!files.length) {
        current = [];
        currentText = '';
        headline.textContent = '—';
        sub.textContent = 'Choisissez au moins un fichier.';
        list.innerHTML = '';
        copyBtn.disabled = true;
        txtBtn.disabled = true;
        csvBtn.disabled = true;
        setStatus(status, 'Aucun fichier sélectionné.', 'error');
        return;
      }
      current = buildRenamedNames(files, options());
      const changed = current.filter((item) => item.changed);
      const collisions = current.filter((item) => item.collisionAdjusted);
      headline.textContent = `${changed.length} fichier${changed.length > 1 ? 's' : ''} renommé${changed.length > 1 ? 's' : ''} sur ${files.length}`;
      sub.textContent = collisions.length ? `${collisions.length} doublon${collisions.length > 1 ? 's' : ''} de nom ajusté${collisions.length > 1 ? 's' : ''} automatiquement (-2, -3…).` : 'Aucun conflit de nom détecté.';
      list.innerHTML = current.slice(0, 200).map((item) => `<div class="plus-file-row"><div class="plus-file-row__main"><strong>${escapeHtml(item.renamed)}</strong><small>avant : ${escapeHtml(item.original)}${item.collisionAdjusted ? ' · nom ajusté' : ''}</small></div><span class="plus-chip${item.changed ? ' plus-chip--ok' : ''}">${item.changed ? 'Renommé' : 'Inchangé'}</span></div>`).join('') + (current.length > 200 ? `<p class="hint">Aperçu limité à 200 fichiers ; les listes téléchargées contiennent tout.</p>` : '');
      currentText = current.map((item) => item.renamed).join('\n');
      copyBtn.disabled = false;
      txtBtn.disabled = false;
      csvBtn.disabled = false;
      setStatus(status, `Aperçu prêt : ${changed.length} changement${changed.length > 1 ? 's' : ''}.`, 'success');
    }

    fileInput.addEventListener('change', () => {
      files = [...(fileInput.files || [])];
      if (!files.length) {
        setStatus(status, 'Aucun fichier sélectionné.', 'error');
        renderPreview();
        return;
      }
      if (files.length > 1000) {
        files = files.slice(0, 1000);
        setStatus(status, 'Seuls les 1000 premiers fichiers sont pris en compte.', 'error');
      } else {
        setStatus(status, `${files.length} fichier${files.length > 1 ? 's' : ''} sélectionné${files.length > 1 ? 's' : ''}.`);
      }
      renderPreview();
    });
    q('preview').addEventListener('click', renderPreview);
    root.querySelectorAll('#br-prefix, #br-suffix, #br-find, #br-replace, #br-case, #br-pad, #br-start, #br-step, #br-numbering').forEach((el) => {
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
        if (files.length) renderPreview();
      });
    });
    copyBtn.addEventListener('click', () => copyText(currentText, copyBtn));
    txtBtn.addEventListener('click', () => {
      if (!current.length) return;
      downloadText('boussole-renommage.txt', `${current.map((item) => `${item.original} → ${item.renamed}`).join('\n')}\n`, 'text/plain;charset=utf-8');
      showToast('Liste téléchargée');
    });
    csvBtn.addEventListener('click', () => {
      if (!current.length) return;
      const csv = ['nom_original;nouveau_nom;modifie', ...current.map((item) => `${item.original.replace(/;/g, ',')};${item.renamed.replace(/;/g, ',')};${item.changed ? 'oui' : 'non'}`)].join('\r\n');
      downloadText('boussole-renommage.csv', `${csv}\r\n`, 'text/csv;charset=utf-8');
      showToast('Liste CSV téléchargée');
    });
    copyBtn.disabled = true;
    txtBtn.disabled = true;
    csvBtn.disabled = true;
  },
};

/* ==========================================================================
   3. Duplicate File Finder — par empreinte SHA-256 du contenu
   ========================================================================== */

const duplicateFileFinder = {
  id: 'duplicate-file-finder',
  title: 'Duplicate File Finder',
  category: 'Fichiers et archives',
  icon: 'Files',
  accent: 'yellow',
  description: 'Détectez les fichiers strictement identiques parmi une sélection, grâce à leur empreinte SHA-256 calculée localement.',
  keywords: ['doublons', 'duplicate', 'fichiers identiques', 'empreinte', 'sha-256', 'comparer', 'nettoyage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="df-file">
            <span class="file-drop__icon">${icon('Files')}</span>
            <strong>Choisir plusieurs fichiers à comparer</strong>
            <small>Au moins 2 fichiers · 300 Mo au total maximum · les fichiers sont lus localement</small>
            <input type="file" id="df-file" multiple />
          </label>
          <button type="button" class="btn btn--ink btn--block" data-df="run">${icon('Fingerprint')}<span>Chercher les doublons</span></button>
          <p class="plus-status" data-df="status" role="status" aria-live="polite">Aucun fichier sélectionné.</p>
          <div class="note">${icon('ShieldCheck')}<p>Deux fichiers sont considérés comme identiques si leur empreinte SHA-256 du contenu est identique (même nom ou non). Aucun fichier n’est supprimé automatiquement.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Groupes de doublons</span>${copyButton('df-copy')}</div>
          <div class="result-value" data-df="headline" style="font-size:20px">—</div>
          <p class="result-sub" data-df="sub">Les doublons éventuels apparaîtront ici.</p>
          <div class="breakdown" data-df="stats"></div>
          <div data-df="list" style="margin-top:10px"></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-df="download" disabled>${icon('Download')}<span>Télécharger le rapport</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-df="${name}"]`);
    const fileInput = root.querySelector('#df-file');
    const runBtn = q('run');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const stats = q('stats');
    const list = q('list');
    const copyBtn = root.querySelector('#df-copy');
    const downloadBtn = q('download');
    let files = [];
    let report = '';

    fileInput.addEventListener('change', () => {
      files = [...(fileInput.files || [])];
      report = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      setStatus(status, files.length ? `${files.length} fichier${files.length > 1 ? 's' : ''} sélectionné${files.length > 1 ? 's' : ''}.` : 'Aucun fichier sélectionné.', files.length ? '' : 'error');
    });

    runBtn.addEventListener('click', async () => {
      if (files.length < 2) {
        setStatus(status, 'Choisissez au moins deux fichiers à comparer.', 'error');
        return;
      }
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (total > 300 * 1024 * 1024) {
        setStatus(status, `La sélection pèse ${formatFileSize(total)} : la limite est de 300 Mo.`, 'error');
        return;
      }
      runBtn.disabled = true;
      report = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      headline.textContent = '—';
      sub.textContent = 'Calcul des empreintes en cours…';
      stats.innerHTML = '';
      list.innerHTML = '';
      setStatus(status, 'Lecture et empreinte des fichiers…');
      try {
        const bySize = groupFilesBySize(files).filter((group) => group.items.length > 1);
        const sizeCandidates = bySize.reduce((sum, group) => sum + group.items.length, 0);
        const hashes = new Map();
        let processed = 0;
        let hashed = 0;
        for (const group of bySize) {
          for (const { file } of group.items) {
            setStatus(status, `Calcul des empreintes… ${processed}/${sizeCandidates} fichiers candidats`);
            const bytes = await readBytes(file);
            const hash = await shaDigest('SHA-256', bytes);
            if (!hashes.has(hash)) hashes.set(hash, []);
            hashes.get(hash).push(file);
            processed += 1;
            hashed += 1;
          }
        }
        const duplicateGroups = [...hashes.entries()].filter(([, items]) => items.length > 1).sort((a, b) => b[1].length - a[1].length || b[1][0].size - a[1][0].size);
        const duplicateFiles = duplicateGroups.reduce((sum, [, items]) => sum + items.length, 0);
        const wasted = duplicateGroups.reduce((sum, [, items]) => sum + items[0].size * (items.length - 1), 0);
        if (!duplicateGroups.length) {
          headline.textContent = 'Aucun doublon';
          sub.textContent = sizeCandidates ? 'Aucun contenu identique parmi les fichiers de même taille.' : 'Aucun fichier ne partage la même taille avec un autre : il ne peut donc pas y avoir de doublon exact.';
          stats.innerHTML = [
            ['Fichiers analysés', String(files.length)],
            ['Candidats (même taille)', String(sizeCandidates)],
            ['Empreintes comparées', String(hashed), true],
          ].map(([label, value, strong]) => `<div class="breakdown__row${strong ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
          list.innerHTML = `<div class="banner plus-banner">Aucun fichier identique détecté dans cette sélection.</div>`;
          report = `Duplicate File Finder — Boussole\nFichiers analysés : ${files.length}\nRésultat : aucun doublon exact détecté.`;
          setStatus(status, 'Aucun doublon détecté.', 'success');
        } else {
          headline.textContent = `${duplicateGroups.length} groupe${duplicateGroups.length > 1 ? 's' : ''} de doublons`;
          sub.textContent = `${duplicateFiles} fichiers concernés · ${formatFileSize(wasted)} récupérables en ne gardant qu’un exemplaire par groupe.`;
          stats.innerHTML = [
            ['Fichiers analysés', String(files.length)],
            ['Groupes de doublons', String(duplicateGroups.length)],
            ['Fichiers en double', String(duplicateFiles)],
            ['Espace récupérable', formatFileSize(wasted), true],
          ].map(([label, value, strong]) => `<div class="breakdown__row${strong ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
          list.innerHTML = duplicateGroups.map(([hash, items], index) => `
            <div class="plus-file-row" style="align-items:flex-start;flex-direction:column;gap:6px">
              <span class="plus-chip plus-chip--info">Groupe ${index + 1} · ${items.length} exemplaires · ${escapeHtml(formatFileSize(items[0].size))}</span>
              <div class="plus-file-list" style="width:100%">
                ${items.map((file, itemIndex) => `<div class="plus-file-row" style="justify-content:space-between"><div class="plus-file-row__main"><strong>${escapeHtml(file.name)}</strong><small>${itemIndex === 0 ? 'À conserver en priorité' : 'Doublon possible'} · ${escapeHtml(hash.slice(0, 16))}…</small></div><button type="button" class="btn btn--ghost btn--sm" data-df-hash="${hash}">${icon('Copy')}<span>Empreinte</span></button></div>`).join('')}
              </div>
            </div>`).join('');
          report = [
            'Duplicate File Finder — Boussole',
            `Fichiers analysés : ${files.length}`,
            `Groupes de doublons : ${duplicateGroups.length} (${duplicateFiles} fichiers, ${formatFileSize(wasted)} récupérables)`,
            '',
            ...duplicateGroups.map(([hash, items], index) => `Groupe ${index + 1} — SHA-256 ${hash}\n${items.map((file) => `  • ${file.name} (${formatFileSize(file.size)})`).join('\n')}`),
          ].join('\n');
          setStatus(status, `${duplicateGroups.length} groupe${duplicateGroups.length > 1 ? 's' : ''} de doublons détecté${duplicateGroups.length > 1 ? 's' : ''}.`, 'success');
        }
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (error) {
        headline.textContent = '—';
        sub.textContent = error?.message || 'Analyse impossible.';
        stats.innerHTML = '';
        list.innerHTML = '';
        setStatus(status, error?.message || 'Analyse impossible.', 'error');
      } finally {
        runBtn.disabled = false;
      }
    });

    list.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-df-hash]');
      if (btn) copyText(btn.dataset.dfHash, btn);
    });
    copyBtn.addEventListener('click', () => { if (report) copyText(report, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!report) return;
      downloadText('boussole-doublons.txt', `${report}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport téléchargé');
    });
  },
};

/* ==========================================================================
   4. Text File Merger
   ========================================================================== */

const textFileMerger = {
  id: 'text-file-merger',
  title: 'Text File Merger',
  category: 'Fichiers et archives',
  icon: 'Combine',
  accent: 'red',
  description: 'Fusionnez plusieurs fichiers texte ou Markdown en un seul document, avec séparateur et en-têtes de fichiers.',
  keywords: ['fusionner', 'merger', 'texte', 'fichiers', 'txt', 'markdown', 'assembler', 'combiner'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="tm-file">
            <span class="file-drop__icon">${icon('FileText')}</span>
            <strong>Choisir les fichiers texte à fusionner</strong>
            <small>Fichiers .txt, .md, .csv, .json, .log… · 20 Mo au total maximum</small>
            <input type="file" id="tm-file" multiple accept=".txt,.md,.markdown,.csv,.tsv,.json,.log,.xml,.html,.css,.js,text/*,application/json" />
          </label>
          <div class="field">
            <label for="tm-sep">Séparateur entre les fichiers</label>
            <div class="select-wrap"><select class="select" id="tm-sep">
              <option value="blank">Ligne vide (deux retours à la ligne)</option>
              <option value="newline">Simple retour à la ligne</option>
              <option value="rule">Ligne de séparation (---)</option>
              <option value="none">Aucun séparateur</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <label class="check"><input type="checkbox" id="tm-filenames" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Ajouter un en-tête avec le nom de chaque fichier</span></label>
          <button type="button" class="btn btn--ink btn--block" data-tm="run">${icon('Combine')}<span>Fusionner les fichiers</span></button>
          <p class="plus-status" data-tm="status" role="status" aria-live="polite">Aucun fichier sélectionné.</p>
          <div class="note">${icon('ShieldCheck')}<p>Tout est lu et assemblé dans votre navigateur. Les fichiers sont fusionnés dans l’ordre de la sélection.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Fichier fusionné</span>${copyButton('tm-copy')}</div>
          <div class="result-value" data-tm="headline" style="font-size:20px">—</div>
          <p class="result-sub" data-tm="sub">Le résultat apparaîtra ici.</p>
          <div class="breakdown" data-tm="stats"></div>
          <pre class="text-output" data-tm="preview" style="margin-top:10px" tabindex="0">—</pre>
          <div class="plus-actions">
            <button type="button" class="btn btn--ink btn--sm" data-tm="download" disabled>${icon('Download')}<span>Télécharger le fichier fusionné</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-tm="${name}"]`);
    const fileInput = root.querySelector('#tm-file');
    const runBtn = q('run');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const stats = q('stats');
    const preview = q('preview');
    const copyBtn = root.querySelector('#tm-copy');
    const downloadBtn = q('download');
    let files = [];
    let merged = '';

    fileInput.addEventListener('change', () => {
      files = [...(fileInput.files || [])];
      merged = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      preview.textContent = '—';
      preview.classList.remove('has-content');
      headline.textContent = '—';
      sub.textContent = 'Cliquez sur « Fusionner les fichiers ».';
      stats.innerHTML = '';
      setStatus(status, files.length ? `${files.length} fichier${files.length > 1 ? 's' : ''} sélectionné${files.length > 1 ? 's' : ''}.` : 'Aucun fichier sélectionné.', files.length ? '' : 'error');
    });

    runBtn.addEventListener('click', async () => {
      if (!files.length) {
        setStatus(status, 'Choisissez au moins un fichier texte.', 'error');
        return;
      }
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (total > 20 * 1024 * 1024) {
        setStatus(status, `La sélection pèse ${formatFileSize(total)} : la limite est de 20 Mo.`, 'error');
        return;
      }
      runBtn.disabled = true;
      setStatus(status, 'Lecture et fusion des fichiers…');
      try {
        const entries = [];
        for (const file of files) {
          const text = await fileToText(file);
          entries.push({ name: file.name, text, size: file.size });
        }
        const mode = root.querySelector('#tm-sep').value;
        const separator = mode === 'newline' ? '\n' : mode === 'rule' ? '\n\n---\n\n' : mode === 'none' ? '' : '\n\n';
        const addFilename = root.querySelector('#tm-filenames').checked;
        merged = mergeTextContents(entries, { separator, addFilename });
        if (!merged) throw new Error('Les fichiers sélectionnés sont vides : rien à fusionner.');
        const lines = merged.split('\n').length;
        headline.textContent = `${entries.length} fichier${entries.length > 1 ? 's' : ''} fusionné${entries.length > 1 ? 's' : ''}`;
        sub.textContent = `Résultat : ${merged.length.toLocaleString('fr-FR')} caractères · ${lines.toLocaleString('fr-FR')} lignes`;
        stats.innerHTML = [
          ['Fichiers', String(entries.length)],
          ['Taille des sources', formatFileSize(total)],
          ['Caractères fusionnés', merged.length.toLocaleString('fr-FR')],
          ['Lignes', lines.toLocaleString('fr-FR'), true],
        ].map(([label, value, strong]) => `<div class="breakdown__row${strong ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        const shown = merged.length > 5000 ? `${merged.slice(0, 5000)}\n\n… (aperçu limité à 5 000 caractères, le téléchargement contient tout)` : merged;
        preview.textContent = shown;
        preview.classList.add('has-content');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        setStatus(status, `Fusion terminée : ${entries.length} fichier${entries.length > 1 ? 's' : ''}.`, 'success');
      } catch (error) {
        merged = '';
        headline.textContent = '—';
        sub.textContent = error?.message || 'Fusion impossible.';
        stats.innerHTML = '';
        preview.textContent = '—';
        preview.classList.remove('has-content');
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        setStatus(status, error?.message || 'Fusion impossible.', 'error');
      } finally {
        runBtn.disabled = false;
      }
    });

    const update = () => {
      if (!merged) return;
      runBtn.click();
    };
    root.querySelector('#tm-sep').addEventListener('change', update);
    root.querySelector('#tm-filenames').addEventListener('change', update);
    copyBtn.addEventListener('click', () => { if (merged) copyText(merged, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!merged) return;
      const first = files[0]?.name || 'texte';
      const base = first.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'texte';
      const anyMd = files.some((file) => /\.(md|markdown)$/i.test(file.name));
      downloadText(`boussole-${base}-fusionne.${anyMd ? 'md' : 'txt'}`, merged, anyMd ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8');
      showToast('Fichier fusionné téléchargé');
    });
    copyBtn.disabled = true;
    downloadBtn.disabled = true;
  },
};

/* ==========================================================================
   5. CSV Viewer
   ========================================================================== */

const csvViewer = {
  id: 'csv-viewer',
  title: 'CSV Viewer',
  category: 'Fichiers et archives',
  icon: 'FileSpreadsheet',
  accent: 'blue',
  description: 'Ouvrez un fichier CSV ou TSV sous forme de tableau lisible, avec recherche, tri, statistiques et export.',
  keywords: ['csv', 'tableau', 'visualiseur', 'viewer', 'tsv', 'données', 'excel', 'colonnes', 'csv viewer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop" for="cv-file">
            <span class="file-drop__icon">${icon('FileSpreadsheet')}</span>
            <strong>Choisir un fichier CSV ou TSV</strong>
            <small>10 Mo maximum · séparateur détecté automatiquement · lecture locale</small>
            <input type="file" id="cv-file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" />
          </label>
          <div class="field">
            <label for="cv-delimiter">Séparateur</label>
            <div class="select-wrap"><select class="select" id="cv-delimiter">
              <option value="auto">Détection automatique</option>
              <option value=",">Virgule ( , )</option>
              <option value=";">Point-virgule ( ; )</option>
              <option value="tab">Tabulation</option>
              <option value="|">Barre verticale ( | )</option>
            </select>${icon('ChevronDown')}</div>
          </div>
          <label class="check"><input type="checkbox" id="cv-header" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">La première ligne contient les noms de colonnes</span></label>
          <div class="field">
            <label for="cv-search">Rechercher dans le tableau</label>
            <input class="input" id="cv-search" type="search" placeholder="Filtrer les lignes…" autocomplete="off" />
          </div>
          <div class="field">
            <label for="cv-sort">Trier par</label>
            <div class="select-wrap"><select class="select" id="cv-sort"><option value="">Aucun tri (ordre du fichier)</option></select>${icon('ChevronDown')}</div>
          </div>
          <p class="plus-status" data-cv="status" role="status" aria-live="polite">Aucun fichier sélectionné.</p>
          <div class="note">${icon('ShieldCheck')}<p>Le fichier reste dans votre navigateur. Les colonnes sont détectées à partir de la première ligne, les guillemets et retours à la ligne dans les cellules sont gérés.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Tableau</span>${copyButton('cv-copy')}</div>
          <div class="plus-cards" data-cv="cards"></div>
          <p class="hint" data-cv="count" style="margin:8px 0"></p>
          <div data-cv="table"><p class="hint">Le tableau apparaîtra ici après le chargement d’un fichier CSV.</p></div>
          <div class="plus-actions" style="margin-top:10px">
            <button type="button" class="btn btn--ghost btn--sm" data-cv="download" disabled>${icon('Download')}<span>Télécharger le CSV nettoyé</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cv="${name}"]`);
    const fileInput = root.querySelector('#cv-file');
    const delimiterSelect = root.querySelector('#cv-delimiter');
    const headerCheck = root.querySelector('#cv-header');
    const searchInput = root.querySelector('#cv-search');
    const sortSelect = root.querySelector('#cv-sort');
    const status = q('status');
    const cards = q('cards');
    const countEl = q('count');
    const tableHost = q('table');
    const copyBtn = root.querySelector('#cv-copy');
    const downloadBtn = q('download');
    let rawText = '';
    let fileName = '';
    let state = { headers: [], rows: [], view: [], delimiter: ',' };
    let copyValue = '';

    function selectedDelimiter() {
      const value = delimiterSelect.value;
      if (value === 'auto') return detectDelimiter(rawText);
      if (value === 'tab') return '\t';
      return value;
    }

    function renderTable() {
      if (!state.headers.length) {
        cards.innerHTML = '';
        countEl.textContent = '';
        tableHost.innerHTML = '<p class="hint">Aucune donnée à afficher.</p>';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        return;
      }
      const query = searchInput.value.trim().toLocaleLowerCase('fr');
      const sortIndex = sortSelect.value === '' ? -1 : Number(sortSelect.value);
      let rows = state.rows;
      if (query) {
        rows = rows.filter((row) => row.some((cell) => String(cell).toLocaleLowerCase('fr').includes(query)));
      }
      if (sortIndex >= 0) {
        const numeric = rows.length > 0 && rows.filter((row) => String(row[sortIndex] ?? '').trim() !== '').every((row) => Number.isFinite(Number(String(row[sortIndex]).replace(',', '.'))));
        rows = [...rows].sort((a, b) => {
          if (numeric) return (Number(String(a[sortIndex]).replace(',', '.')) || 0) - (Number(String(b[sortIndex]).replace(',', '.')) || 0);
          return String(a[sortIndex] ?? '').localeCompare(String(b[sortIndex] ?? ''), 'fr', { numeric: true });
        });
      }
      state.view = rows;
      const limit = 300;
      const shown = rows.slice(0, limit);
      const width = state.headers.length;
      const cardData = [
        ['Lignes de données', String(state.rows.length)],
        ['Colonnes', String(width)],
        ['Séparateur', state.delimiter === '\t' ? 'Tabulation' : state.delimiter === ';' ? 'Point-virgule' : state.delimiter === '|' ? 'Barre verticale' : 'Virgule'],
        ['Lignes affichées', String(shown.length)],
      ];
      cards.innerHTML = cardData.map(([label, value]) => `<div class="plus-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      countEl.textContent = `${rows.length} ligne${rows.length > 1 ? 's' : ''}${query ? ' correspondante' + (rows.length > 1 ? 's' : '') : ''}${rows.length > limit ? ` · ${limit} premières affichées` : ''}${state.rows.length > 5000 ? ' · le fichier dépasse 5 000 lignes, aperçu partiel' : ''}.`;
      tableHost.innerHTML = `<div class="plus-table-scroll"><table class="data-table"><thead><tr>${state.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${shown.map((row) => `<tr>${Array.from({ length: width }, (_, index) => `<td>${escapeHtml(row[index] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${!shown.length ? '<p class="hint" style="margin-top:8px">Aucune ligne ne correspond à la recherche.</p>' : ''}`;
      copyValue = toCSVText([state.headers, ...state.rows], state.delimiter);
      copyBtn.disabled = !copyValue;
      downloadBtn.disabled = !copyValue;
    }

    function parseAndRender() {
      if (!rawText.trim()) return;
      try {
        const delimiter = selectedDelimiter();
        const parsed = parseDelimited(rawText, delimiter);
        if (!parsed.length) throw new Error('Le fichier ne contient aucune ligne exploitable.');
        const hasHeader = headerCheck.checked;
        const width = Math.max(...parsed.map((row) => row.length));
        const normalized = parsed.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));
        const { headers } = rowsToObjects(normalized, hasHeader);
        state = {
          headers,
          rows: hasHeader ? normalized.slice(1) : normalized,
          view: [],
          delimiter,
        };
        sortSelect.innerHTML = `<option value="">Aucun tri (ordre du fichier)</option>${state.headers.map((header, index) => `<option value="${index}">${escapeHtml(header)}</option>`).join('')}`;
        renderTable();
        setStatus(status, `Fichier chargé : ${state.rows.length} ligne${state.rows.length > 1 ? 's' : ''} et ${state.headers.length} colonne${state.headers.length > 1 ? 's' : ''} (séparateur ${delimiter === '\t' ? 'tabulation' : `« ${delimiter} »`}).`, 'success');
      } catch (error) {
        state = { headers: [], rows: [], view: [], delimiter: ',' };
        cards.innerHTML = '';
        countEl.textContent = '';
        tableHost.innerHTML = '';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        setStatus(status, error?.message || 'Lecture du CSV impossible.', 'error');
      }
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) {
        setStatus(status, 'Ce fichier dépasse 10 Mo. Utilisez un extrait plus petit.', 'error');
        return;
      }
      fileName = file.name;
      setStatus(status, `Lecture de « ${file.name} »…`);
      try {
        rawText = await fileToText(file);
        delimiterSelect.value = 'auto';
        searchInput.value = '';
        parseAndRender();
      } catch (error) {
        setStatus(status, error?.message || 'Lecture du fichier impossible.', 'error');
      }
    });
    delimiterSelect.addEventListener('change', parseAndRender);
    headerCheck.addEventListener('change', parseAndRender);
    searchInput.addEventListener('input', renderTable);
    sortSelect.addEventListener('change', renderTable);
    copyBtn.addEventListener('click', () => { if (copyValue) copyText(copyValue, copyBtn); });
    downloadBtn.addEventListener('click', () => {
      if (!copyValue) return;
      const base = fileName.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'tableau';
      downloadText(`boussole-${base}-propre.csv`, `${copyValue}\r\n`, 'text/csv;charset=utf-8');
      showToast('CSV téléchargé');
    });
    copyBtn.disabled = true;
    downloadBtn.disabled = true;
  },
};

export const filesPlusTools = [
  fileSignatureChecker,
  batchFileRenamer,
  duplicateFileFinder,
  textFileMerger,
  csvViewer,
];
