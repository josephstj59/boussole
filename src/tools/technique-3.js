import './technique.css';
import {
  icon, escapeHtml, showToast, copyText, fmtFlex,
} from '../lib/ui.js';
import {
  textTool, generatorTool, calcTool, downloadText, fieldsHTML, readFields,
} from '../lib/toolkit.js';
import {
  formatHTML as formatHTMLCode, formatCSS as formatCSSCode, minifyCSS as minifyCSSCode, minifyJS as minifyJSCode,
} from '../lib/code-format.js';
import { CATEGORY } from './technique.js';
import { hexToRgb, luminance } from './technique-2.js';

const contrastChecker = {
  id: 'verificateur-contraste',
  title: 'Vérifier le contraste des couleurs',
  category: CATEGORY,
  icon: 'Contrast',
  accent: 'ink',
  description: 'Mesurez le contraste texte/fond et vérifiez les seuils WCAG AA et AAA.',
  keywords: ['contraste', 'couleur', 'accessibilité', 'wcag', 'lisibilité', 'hex'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field"><label for="contrast-fg">Couleur du texte</label><input class="input input--color" id="contrast-fg" type="color" value="#111111" /></div>
            <div class="field"><label for="contrast-bg">Couleur du fond</label><input class="input input--color" id="contrast-bg" type="color" value="#ffffff" /></div>
          </div>
          <div class="contrast-preview" id="contrast-preview"><strong>Un texte lisible</strong><span>Le contraste compte pour tous.</span></div>
          <div class="inline-actions"><button type="button" class="btn btn--ghost btn--sm" id="contrast-swap">${icon('ArrowLeftRight')}<span>Inverser</span></button><button type="button" class="btn btn--ghost btn--sm" id="contrast-copy">${icon('Copy')}<span>Copier les codes</span></button></div>
          <div class="note">${icon('Info')}<p>WCAG AA demande 4,5:1 pour le texte normal et 3:1 pour le grand texte. AAA demande 7:1 et 4,5:1.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Ratio de contraste</span></div>
          <div class="result-value" id="contrast-result">21:1</div>
          <p class="result-sub" id="contrast-sub"></p>
          <div class="breakdown" id="contrast-rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const fg = $('contrast-fg');
    const bg = $('contrast-bg');
    const preview = $('contrast-preview');
    const result = $('contrast-result');
    const sub = $('contrast-sub');
    const rows = $('contrast-rows');
    let copyValue = '';

    function refresh() {
      const fgRgb = hexToRgb(fg.value);
      const bgRgb = hexToRgb(bg.value);
      if (!fgRgb || !bgRgb) return;
      const l1 = luminance(fgRgb);
      const l2 = luminance(bgRgb);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      preview.style.color = fg.value;
      preview.style.background = bg.value;
      result.textContent = `${fmtFlex(ratio, 2)}:1`;
      sub.textContent = ratio >= 7 ? 'Contraste excellent' : ratio >= 4.5 ? 'Contraste suffisant pour le texte normal' : ratio >= 3 ? 'Contraste suffisant pour le grand texte seulement' : 'Contraste insuffisant';
      rows.innerHTML = [
        ['AA texte normal (≥ 4,5:1)', ratio >= 4.5 ? 'Conforme' : 'Non conforme'],
        ['AA grand texte (≥ 3:1)', ratio >= 3 ? 'Conforme' : 'Non conforme'],
        ['AAA texte normal (≥ 7:1)', ratio >= 7 ? 'Conforme' : 'Non conforme'],
        ['AAA grand texte (≥ 4,5:1)', ratio >= 4.5 ? 'Conforme' : 'Non conforme'],
      ].map(([label, value], index) => `<div class="breakdown__row${index === 0 ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      copyValue = `Texte ${fg.value} sur fond ${bg.value} : contraste ${fmtFlex(ratio, 2)}:1.`;
    }

    [fg, bg].forEach((input) => input.addEventListener('input', refresh));
    $('contrast-swap').addEventListener('click', () => {
      const old = fg.value;
      fg.value = bg.value;
      bg.value = old;
      refresh();
    });
    $('contrast-copy').addEventListener('click', () => copyText(copyValue, $('contrast-copy')));
    refresh();
  },
};

/* __TECHNIQUE_EXPORT__ */

export const techniqueTools3 = [
  contrastChecker,
];
