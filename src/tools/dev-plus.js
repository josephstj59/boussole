import {
  icon, escapeHtml, copyText, showToast, copyButton,
} from '../lib/ui.js';
import { textTool, downloadText } from '../lib/toolkit.js';
import {
  minifyHTML, diffJsonValues, jsonValuePreview, diffHtmlLines,
} from '../lib/code-format.js';

/* ==========================================================================
   Vague « HTML et développement » — 3 nouveaux outils, 100 % locaux.
   ========================================================================== */

const setStatus = (el, message, tone = '') => {
  if (!el) return;
  el.textContent = message || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
};

/* 1. HTML Minifier -------------------------------------------------------- */

const htmlMinifier = textTool({
  id: 'html-minifier',
  title: 'HTML Minifier',
  category: 'Développement et programmation',
  icon: 'FileMinus',
  accent: 'red',
  description: 'Réduisez le poids d’un code HTML en retirant commentaires et espaces inutiles, sans exécuter le code.',
  keywords: ['html', 'minifier', 'compresser', 'alléger', 'code', 'optimiser', 'poids', 'html minifier'],
  inputLabel: 'Votre HTML',
  defaultValue: `<!-- Page d’exemple -->\n<section class="carte">\n  <h1>Bonjour</h1>\n  <p>Un texte <strong>important</strong> et un <a href="https://exemple.fr">lien</a>.</p>\n  <ul>\n    <li>Premier point</li>\n    <li>Deuxième point</li>\n  </ul>\n</section>`,
  actionLabel: 'Minifier le HTML',
  outputLabel: 'HTML minifié',
  downloadExt: '.html',
  downloadName: 'boussole-page-minifiee',
  run(input) {
    const source = String(input || '');
    if (!source.trim()) return { output: '', note: '' };
    const output = minifyHTML(source);
    if (!output && source.trim()) throw new Error('Le HTML n’a pas pu être minifié : vérifiez qu’il contient bien du balisage.');
    const saved = source.length - output.length;
    const pct = source.length ? Math.round((saved / source.length) * 100) : 0;
    return {
      output,
      note: `${source.length.toLocaleString('fr-FR')} → ${output.length.toLocaleString('fr-FR')} caractères (${pct} % en moins). Les commentaires sont retirés, les blocs script, style et pre sont préservés avec prudence.`,
    };
  },
  note: 'Minification prudente : les balises préformatées (pre, textarea) et les scripts sont conservés tels quels. Vérifiez toujours l’affichage après minification.',
});

/* 2. JSON Diff ------------------------------------------------------------ */

const JSON_SAMPLE_A = `{\n  "nom": "Boussole",\n  "version": 2,\n  "outils": 454,\n  "gratuit": true,\n  "couleurs": ["jaune", "rouge", "bleu"],\n  "contact": { "email": "bonjour@exemple.fr", "ville": "Lyon" }\n}`;
const JSON_SAMPLE_B = `{\n  "nom": "Boussole",\n  "version": 3,\n  "outils": 485,\n  "gratuit": true,\n  "couleurs": ["jaune", "bleu", "vert"],\n  "contact": { "email": "coucou@exemple.fr", "pays": "France" },\n  "nouveau": "Oui"\n}`;

function parseJsonWithPosition(text, label) {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    const message = error?.message || 'JSON invalide.';
    const match = /position (\d+)/.exec(message);
    if (match) {
      const position = Number(match[1]);
      const before = text.slice(0, position);
      const line = before.split('\n').length;
      const column = position - before.lastIndexOf('\n');
      return { error: `${label} : JSON invalide ligne ${line}, colonne ${column}.` };
    }
    return { error: `${label} : ${message}` };
  }
}

const jsonDiff = {
  id: 'json-diff',
  title: 'JSON Diff',
  category: 'Développement et programmation',
  icon: 'FileJson',
  accent: 'blue',
  description: 'Comparez deux fichiers JSON et voyez précisément les clés ajoutées, supprimées ou modifiées.',
  keywords: ['json', 'diff', 'comparer', 'différence', 'comparaison', 'développeur', 'json diff', 'clés'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="jd-a">JSON A <span class="hint">(version de départ)</span></label>
            <textarea class="textarea" id="jd-a" rows="8" spellcheck="false" placeholder="{ }">${escapeHtml(JSON_SAMPLE_A)}</textarea>
          </div>
          <div class="field">
            <label for="jd-b">JSON B <span class="hint">(version à comparer)</span></label>
            <textarea class="textarea" id="jd-b" rows="8" spellcheck="false" placeholder="{ }">${escapeHtml(JSON_SAMPLE_B)}</textarea>
          </div>
          <div class="plus-actions">
            <button type="button" class="btn btn--ink" data-jd="run">${icon('ArrowLeftRight')}<span>Comparer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-jd="swap">${icon('RefreshCw')}<span>Inverser A et B</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-jd="format">${icon('AlignLeft')}<span>Formater les deux</span></button>
          </div>
          <p class="plus-status" data-jd="status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>La comparaison est sémantique : l’ordre des clés et les espaces n’ont pas d’importance, l’ordre des tableaux en a. Tout reste dans votre navigateur.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Différences</span>${copyButton('jd-copy')}</div>
          <div class="result-value" data-jd="headline" style="font-size:22px">—</div>
          <p class="result-sub" data-jd="sub">Collez deux JSON puis lancez la comparaison.</p>
          <div class="breakdown" data-jd="stats"></div>
          <div data-jd="list" style="margin-top:12px"></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-jd="download" disabled>${icon('Download')}<span>Télécharger le rapport</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-jd="${name}"]`);
    const inputA = root.querySelector('#jd-a');
    const inputB = root.querySelector('#jd-b');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const stats = q('stats');
    const list = q('list');
    const copyBtn = root.querySelector('#jd-copy');
    const downloadBtn = q('download');
    let currentChanges = [];
    let currentReport = '';

    const TYPE_LABEL = { added: 'Ajouté', removed: 'Supprimé', changed: 'Modifié', type: 'Type différent' };
    const TYPE_CLASS = { added: 'plus-chip--ok', removed: 'plus-chip--bad', changed: 'plus-chip--info', type: 'plus-chip--bad' };

    function reset(message = 'Collez deux JSON puis lancez la comparaison.') {
      currentChanges = [];
      currentReport = '';
      headline.textContent = '—';
      sub.textContent = message;
      stats.innerHTML = '';
      list.innerHTML = '';
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
    }

    function run() {
      const rawA = inputA.value.trim();
      const rawB = inputB.value.trim();
      if (!rawA || !rawB) {
        setStatus(status, 'Renseignez les deux JSON (A et B) pour lancer la comparaison.', 'error');
        reset('Les deux champs sont nécessaires.');
        return;
      }
      const a = parseJsonWithPosition(rawA, 'JSON A');
      if (a.error) {
        setStatus(status, a.error, 'error');
        reset(a.error);
        return;
      }
      const b = parseJsonWithPosition(rawB, 'JSON B');
      if (b.error) {
        setStatus(status, b.error, 'error');
        reset(b.error);
        return;
      }
      const changes = diffJsonValues(a.value, b.value);
      currentChanges = changes;
      const counts = { added: 0, removed: 0, changed: 0, type: 0 };
      changes.forEach((change) => { counts[change.type] += 1; });
      if (!changes.length) {
        headline.textContent = 'Aucune différence';
        sub.textContent = 'Les deux JSON sont sémantiquement identiques (mêmes clés, mêmes valeurs, même ordre dans les tableaux).';
        stats.innerHTML = '';
        list.innerHTML = '';
        currentReport = 'JSON Diff — Boussole\nRésultat : aucune différence sémantique.';
        setStatus(status, 'Les deux JSON sont identiques.', 'success');
      } else {
        headline.textContent = `${changes.length} différence${changes.length > 1 ? 's' : ''}`;
        sub.textContent = [counts.added ? `${counts.added} ajout${counts.added > 1 ? 's' : ''}` : '', counts.removed ? `${counts.removed} suppression${counts.removed > 1 ? 's' : ''}` : '', counts.changed ? `${counts.changed} valeur${counts.changed > 1 ? 's' : ''} modifiée${counts.changed > 1 ? 's' : ''}` : '', counts.type ? `${counts.type} changement${counts.type > 1 ? 's' : ''} de type` : ''].filter(Boolean).join(' · ');
        stats.innerHTML = [
          ['Ajouts', String(counts.added)],
          ['Suppressions', String(counts.removed)],
          ['Valeurs modifiées', String(counts.changed)],
          ['Changements de type', String(counts.type)],
        ].map(([label, value]) => `<div class="breakdown__row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
        list.innerHTML = `<div class="table-wrap plus-table-scroll" style="max-height:320px"><table class="data-table plus-diff-table">
          <thead><tr><th>Type</th><th>Chemin</th><th>Avant (A)</th><th>Après (B)</th></tr></thead>
          <tbody>${changes.slice(0, 400).map((change) => `<tr>
            <td><span class="plus-chip ${TYPE_CLASS[change.type] || ''}">${TYPE_LABEL[change.type] || change.type}</span></td>
            <td class="plus-path">${escapeHtml(change.path)}</td>
            <td class="plus-path">${escapeHtml(jsonValuePreview(change.before))}</td>
            <td class="plus-path">${escapeHtml(jsonValuePreview(change.after))}</td>
          </tr>`).join('')}</tbody>
        </table></div>${changes.length > 400 ? `<p class="hint">Affichage limité aux 400 premières différences sur ${changes.length}. Le rapport téléchargé les contient toutes.</p>` : ''}`;
        currentReport = [
          'Rapport JSON Diff — Boussole',
          `Différences : ${changes.length} (${counts.added} ajout(s), ${counts.removed} suppression(s), ${counts.changed} valeur(s) modifiée(s), ${counts.type} changement(s) de type)`,
          '',
          ...changes.map((change) => `[${TYPE_LABEL[change.type] || change.type}] ${change.path}\n  Avant : ${jsonValuePreview(change.before)}\n  Après : ${jsonValuePreview(change.after)}`),
        ].join('\n');
        setStatus(status, `${changes.length} différence${changes.length > 1 ? 's' : ''} trouvée${changes.length > 1 ? 's' : ''}.`, 'success');
      }
      copyBtn.disabled = false;
      downloadBtn.disabled = false;
    }

    q('run').addEventListener('click', run);
    q('swap').addEventListener('click', () => {
      const temp = inputA.value;
      inputA.value = inputB.value;
      inputB.value = temp;
      run();
    });
    q('format').addEventListener('click', () => {
      let ok = false;
      for (const input of [inputA, inputB]) {
        const parsed = parseJsonWithPosition(input.value, 'JSON');
        if (parsed.error) {
          setStatus(status, `${parsed.error} Impossible de formater ce champ.`, 'error');
          return;
        }
        input.value = JSON.stringify(parsed.value, null, 2);
        ok = true;
      }
      if (ok) setStatus(status, 'Les deux JSON ont été formatés.', 'success');
    });
    copyBtn.addEventListener('click', () => {
      if (currentReport) copyText(currentReport, copyBtn);
    });
    downloadBtn.addEventListener('click', () => {
      if (!currentReport) return;
      downloadText('boussole-json-diff.txt', `${currentReport}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport téléchargé');
    });
    reset();
    run();
  },
};

/* 3. HTML Diff ------------------------------------------------------------ */

const HTML_SAMPLE_A = `<!doctype html>\n<html lang="fr">\n<head>\n  <title>Mon site</title>\n</head>\n<body>\n  <h1>Bonjour</h1>\n  <p>Bienvenue sur mon site.</p>\n  <a href="/contact">Contact</a>\n</body>\n</html>`;
const HTML_SAMPLE_B = `<!doctype html>\n<html lang="fr">\n<head>\n  <title>Mon site</title>\n  <meta name="description" content="Site de démonstration" />\n</head>\n<body>\n  <h1>Bonjour !</h1>\n  <p>Bienvenue sur mon nouveau site.</p>\n  <a href="/contact">Nous écrire</a>\n  <footer>© 2026</footer>\n</body>\n</html>`;

const htmlDiff = {
  id: 'html-diff',
  title: 'HTML Diff',
  category: 'Développement et programmation',
  icon: 'FileCode',
  accent: 'yellow',
  description: 'Comparez deux codes HTML balise par balise et repérez les lignes ajoutées, supprimées ou modifiées.',
  keywords: ['html', 'diff', 'comparer', 'différence', 'comparaison', 'balises', 'développeur', 'html diff'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="hd-a">HTML A <span class="hint">(version de départ)</span></label>
            <textarea class="textarea" id="hd-a" rows="8" spellcheck="false" placeholder="&lt;!doctype html&gt;…">${escapeHtml(HTML_SAMPLE_A)}</textarea>
          </div>
          <div class="field">
            <label for="hd-b">HTML B <span class="hint">(version à comparer)</span></label>
            <textarea class="textarea" id="hd-b" rows="8" spellcheck="false" placeholder="&lt;!doctype html&gt;…">${escapeHtml(HTML_SAMPLE_B)}</textarea>
          </div>
          <div class="plus-actions">
            <button type="button" class="btn btn--ink" data-hd="run">${icon('ArrowLeftRight')}<span>Comparer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-hd="swap">${icon('RefreshCw')}<span>Inverser A et B</span></button>
          </div>
          <label class="check"><input type="checkbox" data-hd="only" checked /><span class="check__box">${icon('Check')}</span><span class="check__label">Afficher seulement les différences</span></label>
          <p class="plus-status" data-hd="status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Chaque HTML est d’abord indenté (une balise ou un texte par ligne), puis les deux listes sont comparées. Des lignes déplacées peuvent apparaître comme supprimées puis ajoutées.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Comparaison HTML</span>${copyButton('hd-copy')}</div>
          <div class="result-value" data-hd="headline" style="font-size:22px">—</div>
          <p class="result-sub" data-hd="sub">Lancez la comparaison pour voir les différences.</p>
          <div class="plus-chips" data-hd="chips" style="margin-bottom:10px"></div>
          <div class="plus-diff" data-hd="diff"></div>
          <div class="plus-actions" style="margin-top:12px">
            <button type="button" class="btn btn--ghost btn--sm" data-hd="download" disabled>${icon('Download')}<span>Télécharger le rapport</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-hd="${name}"]`);
    const inputA = root.querySelector('#hd-a');
    const inputB = root.querySelector('#hd-b');
    const onlyCheck = q('only');
    const status = q('status');
    const headline = q('headline');
    const sub = q('sub');
    const chips = q('chips');
    const diffEl = q('diff');
    const copyBtn = root.querySelector('#hd-copy');
    const downloadBtn = q('download');
    let lastResult = null;
    let currentReport = '';

    function renderDiff(result) {
      const rows = [];
      const only = onlyCheck.checked;
      let sameRun = 0;
      const flushSame = () => {
        if (sameRun > 0 && !only) {
          rows.push(`<div class="plus-diff__row is-skip"><span></span><span></span><span>… ${sameRun} ligne${sameRun > 1 ? 's' : ''} identique${sameRun > 1 ? 's' : ''}</span></div>`);
        }
        sameRun = 0;
      };
      const limit = 1500;
      for (let index = 0; index < result.rows.length && rows.length < limit; index += 1) {
        const row = result.rows[index];
        if (row.type === 'same') {
          if (only) continue;
          sameRun += 1;
          continue;
        }
        flushSame();
        const sign = row.type === 'add' ? '+' : '−';
        const num = row.type === 'add' ? `B${row.b}` : `A${row.a}`;
        rows.push(`<div class="plus-diff__row is-${row.type}"><span class="plus-diff__sign">${sign}</span><span class="plus-diff__num">${num}</span><span class="plus-diff__text">${escapeHtml(row.text)}</span></div>`);
      }
      flushSame();
      const truncated = result.rows.length > 0 && rows.length >= limit;
      diffEl.innerHTML = rows.length
        ? `${rows.join('')}${truncated ? '<div class="plus-diff__row is-skip"><span></span><span></span><span>Affichage limité. Téléchargez le rapport pour voir toutes les lignes.</span></div>' : ''}`
        : (only ? '<p class="hint" style="padding:12px">Aucune ligne ajoutée ou supprimée.</p>' : '<p class="hint" style="padding:12px">Aucune ligne à afficher.</p>');
    }

    function run() {
      const rawA = inputA.value;
      const rawB = inputB.value;
      if (!rawA.trim() || !rawB.trim()) {
        lastResult = null;
        headline.textContent = '—';
        sub.textContent = 'Renseignez les deux codes HTML (A et B).';
        chips.innerHTML = '';
        diffEl.innerHTML = '';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        setStatus(status, 'Les deux champs sont nécessaires.', 'error');
        return;
      }
      try {
        const result = diffHtmlLines(rawA, rawB);
        lastResult = result;
        if (result.identical) {
          headline.textContent = 'Aucune différence';
          sub.textContent = 'Les deux HTML donnent exactement les mêmes lignes après indentation.';
          chips.innerHTML = '';
          diffEl.innerHTML = '<p class="hint" style="padding:12px">Les deux codes HTML sont identiques.</p>';
          currentReport = 'HTML Diff — Boussole\nRésultat : aucune différence après indentation.';
          setStatus(status, 'Les deux HTML sont identiques.', 'success');
        } else {
          headline.textContent = `${result.counts.add + result.counts.del} ligne${result.counts.add + result.counts.del > 1 ? 's' : ''} de différence`;
          sub.textContent = `${result.left.length} lignes dans A · ${result.right.length} lignes dans B${result.limited ? ' · comparaison simplifiée (textes très longs)' : ''}`;
          chips.innerHTML = `<span class="plus-chip plus-chip--ok">+ ${result.counts.add} ajout${result.counts.add > 1 ? 's' : ''}</span><span class="plus-chip plus-chip--bad">− ${result.counts.del} suppression${result.counts.del > 1 ? 's' : ''}</span><span class="plus-chip">${result.counts.same} identique${result.counts.same > 1 ? 's' : ''}</span>`;
          renderDiff(result);
          currentReport = [
            'Rapport HTML Diff — Boussole',
            `Ajouts : ${result.counts.add} · Suppressions : ${result.counts.del} · Lignes identiques : ${result.counts.same}`,
            '',
            ...result.rows.map((row) => `${row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' '} ${row.text}`).filter((_, index) => !onlyCheck.checked || result.rows[index].type !== 'same'),
          ].join('\n');
          setStatus(status, `${result.counts.add} ajout${result.counts.add > 1 ? 's' : ''}, ${result.counts.del} suppression${result.counts.del > 1 ? 's' : ''}.`, 'success');
        }
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (error) {
        lastResult = null;
        headline.textContent = '—';
        sub.textContent = error?.message || 'Comparaison impossible.';
        chips.innerHTML = '';
        diffEl.innerHTML = '';
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        setStatus(status, error?.message || 'Comparaison impossible.', 'error');
      }
    }

    q('run').addEventListener('click', run);
    q('swap').addEventListener('click', () => {
      const temp = inputA.value;
      inputA.value = inputB.value;
      inputB.value = temp;
      run();
    });
    onlyCheck.addEventListener('change', () => {
      if (lastResult) renderDiff(lastResult);
    });
    copyBtn.addEventListener('click', () => {
      if (currentReport) copyText(currentReport, copyBtn);
    });
    downloadBtn.addEventListener('click', () => {
      if (!currentReport) return;
      downloadText('boussole-html-diff.txt', `${currentReport}\n`, 'text/plain;charset=utf-8');
      showToast('Rapport téléchargé');
    });
    run();
  },
};

export const devPlusTools = [htmlMinifier, jsonDiff, htmlDiff];
