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

/* ==========================================================================
   Informatique & web — formats, réseau, couleurs et petits utilitaires.
   ========================================================================== */

const CATEGORY = 'Informatique & web';

/* ------------------------------- Formateurs ------------------------------ */

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function formatHTML(input) {
  const source = String(input || '').trim();
  if (!source) return '';
  const tokens = source.replace(/>\s+</g, '><').split(/(<[^>]+>)/g).filter((token) => token.trim() !== '');
  let depth = 0;
  const lines = [];
  for (const token of tokens) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    if (/^<\//.test(trimmed)) {
      depth = Math.max(0, depth - 1);
      lines.push(`${'  '.repeat(depth)}${trimmed}`);
    } else if (/^<!|^<\?/.test(trimmed)) {
      lines.push(`${'  '.repeat(depth)}${trimmed}`);
    } else if (/^</.test(trimmed)) {
      lines.push(`${'  '.repeat(depth)}${trimmed}`);
      const tag = /^<\s*([a-zA-Z0-9-]+)/.exec(trimmed)?.[1]?.toLowerCase();
      if (tag && !VOID_TAGS.has(tag) && !/\/>$/.test(trimmed) && !/^<[^>]+>.*<\/[^>]+>$/.test(trimmed)) depth += 1;
    } else {
      lines.push(`${'  '.repeat(depth)}${trimmed}`);
    }
  }
  return lines.join('\n');
}

function formatCSS(input) {
  const source = String(input || '').trim();
  if (!source) return '';
  let depth = 0;
  let current = '';
  const lines = [];
  for (const char of source) {
    if (char === '{') {
      lines.push(`${'  '.repeat(depth)}${current.trim()} {`);
      current = '';
      depth += 1;
    } else if (char === '}') {
      if (current.trim()) lines.push(`${'  '.repeat(depth)}${current.trim()}`);
      current = '';
      depth = Math.max(0, depth - 1);
      lines.push(`${'  '.repeat(depth)}}`);
    } else if (char === ';') {
      lines.push(`${'  '.repeat(depth)}${current.trim()};`);
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) lines.push(`${'  '.repeat(depth)}${current.trim()}`);
  return lines.filter((line) => line.trim()).join('\n');
}

function formatJS(input) {
  const source = String(input || '').replace(/\r\n/g, '\n');
  const lines = source.split('\n');
  let depth = 0;
  const out = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    const leadingClose = (line.match(/^[}\])]+/) || [''])[0].length;
    const displayDepth = Math.max(0, depth - leadingClose);
    out.push(`${'  '.repeat(displayDepth)}${line}`);
    const opens = (line.match(/[{([]/g) || []).length;
    const closes = (line.match(/[})\]]/g) || []).length;
    depth = Math.max(0, depth + opens - closes);
  }
  return out.join('\n').trim();
}

function minifyCSS(input) {
  const source = String(input || '');
  let out = '';
  let quote = '';
  let paren = 0;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      out += char;
      if (char === quote && source[i - 1] !== '\\') quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      out += char;
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    if (/\s/.test(char)) {
      if (paren > 0) {
        if (out && !/[\s(]$/.test(out) && source[i + 1] !== ')') out += ' ';
      } else if (out && !/[\s{}:;,>+~]$/.test(out)) out += ' ';
      continue;
    }
    if (/[{}:;,>+~)]/.test(char) && !(paren > 0 && /[>+~]/.test(char))) {
      out = out.replace(/\s+$/, '');
      out += char;
      if (char === ')') paren = Math.max(0, paren - 1);
      while (/\s/.test(source[i + 1] || '')) i += 1;
      continue;
    }
    if (char === '(') paren += 1;
    out += char;
  }
  return out.trim();
}

function minifyJS(input) {
  return String(input || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^\/\//.test(line) && !/^\/\*.*\*\/$/.test(line))
    .join('\n');
}

/* ------------------------------- JSON editor ----------------------------- */

const jsonEditor = {
  id: 'editeur-json',
  title: 'Éditeur JSON',
  category: CATEGORY,
  icon: 'FileJson',
  accent: 'blue',
  description: 'Formatez, minifiez ou validez un JSON avec un message d’erreur clair.',
  keywords: ['json', 'formater', 'minifier', 'valider', 'éditeur', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="json-input">Votre JSON</label>
            <textarea class="textarea" id="json-input" rows="12" spellcheck="false">{
  "nom": "Boussole",
  "outils": 300,
  "gratuit": true
}</textarea>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink btn--sm" data-json="format">${icon('AlignLeft')}<span>Formater</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-json="minify">${icon('Minus')}<span>Minifier</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-json="validate">${icon('Check')}<span>Valider</span></button>
          </div>
          <p class="tech-status" id="json-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Le JSON reste dans votre navigateur. Aucun envoi vers un serveur.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Résultat</span><button type="button" class="result-copy" id="json-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <pre class="text-output" id="json-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="json-download" disabled>${icon('Download')}<span>Télécharger</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('json-input');
    const output = $('json-output');
    const status = $('json-status');
    const copyBtn = $('json-copy');
    const downloadBtn = $('json-download');
    let current = '';

    function setOutput(text, ok = true) {
      current = ok ? text : '';
      output.textContent = text;
      output.classList.toggle('has-content', ok);
      copyBtn.disabled = !ok;
      downloadBtn.disabled = !ok;
    }

    function run(mode) {
      try {
        const data = JSON.parse(input.value);
        if (mode === 'minify') setOutput(JSON.stringify(data));
        else if (mode === 'validate') {
          setOutput('JSON valide.');
          status.textContent = 'Aucune erreur détectée.';
          status.dataset.tone = 'success';
          return;
        } else setOutput(JSON.stringify(data, null, 2));
        status.textContent = mode === 'minify' ? 'JSON minifié.' : 'JSON formaté.';
        status.dataset.tone = 'success';
      } catch (error) {
        const match = /position (\d+)/.exec(error.message || '');
        const position = match ? Number(match[1]) : null;
        let detail = error.message || 'JSON invalide.';
        if (position !== null) {
          const before = input.value.slice(0, position);
          const line = before.split('\n').length;
          const column = position - before.lastIndexOf('\n');
          detail = `JSON invalide ligne ${line}, colonne ${column}.`;
        }
        setOutput(detail, false);
        status.textContent = detail;
        status.dataset.tone = 'error';
      }
    }

    root.querySelectorAll('[data-json]').forEach((button) => {
      button.addEventListener('click', () => run(button.dataset.json));
    });
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText('boussole-donnees.json', current, 'application/json;charset=utf-8');
      showToast('Fichier téléchargé');
    });
    run('format');
  },
};

/* ------------------------------ Formateurs texte ------------------------- */

const htmlFormatter = textTool({
  id: 'formateur-html',
  title: 'Formater du HTML',
  category: CATEGORY,
  icon: 'CodeXml',
  accent: 'red',
  description: 'Indentez un HTML compact pour le lire plus facilement, balises bloc par bloc.',
  keywords: ['html', 'formater', 'indenter', 'code', 'balises'],
  inputLabel: 'Votre HTML',
  defaultValue: '<section><h1>Bonjour</h1><p>Un texte <strong>important</strong>.</p></section>',
  actionLabel: 'Formater le HTML',
  outputLabel: 'HTML indenté',
  downloadExt: '.html',
  run: (input) => formatHTMLCode(input),
  note: 'Indentation des balises bloc, avec préservation des commentaires, des scripts, des styles et des balises préformatées (pre, textarea).',
});

const cssFormatter = textTool({
  id: 'formateur-css',
  title: 'Formater du CSS',
  category: CATEGORY,
  icon: 'Braces',
  accent: 'blue',
  description: 'Aérez vos règles CSS pour mieux les relire, une déclaration par ligne.',
  keywords: ['css', 'formater', 'indenter', 'styles', 'code'],
  inputLabel: 'Votre CSS',
  defaultValue: 'body{margin:0;color:#111}.card{padding:16px;border:2px solid #111}',
  actionLabel: 'Formater le CSS',
  outputLabel: 'CSS indenté',
  downloadExt: '.css',
  run: (input) => formatCSSCode(input),
  note: 'Les règles imbriquées (@media, @supports…), les commentaires et les chaînes sont préservés.',
});

const jsFormatter = textTool({
  id: 'formateur-js',
  title: 'Formater du JavaScript',
  category: CATEGORY,
  icon: 'Code',
  accent: 'yellow',
  description: 'Indentez du JavaScript sans toucher aux chaînes de caractères.',
  keywords: ['javascript', 'js', 'formater', 'indenter', 'code'],
  inputLabel: 'Votre JavaScript',
  defaultValue: 'function bonjour(nom) {\nif (nom) {\nreturn `Bonjour ${nom}`;\n}\nreturn "Bonjour";\n}',
  actionLabel: 'Formater le JavaScript',
  outputLabel: 'JavaScript indenté',
  downloadExt: '.js',
  run: (input) => formatJS(input),
  note: 'Indentation ligne à ligne, prudente. Elle ne remplace pas un formateur complet comme Prettier.',
});

const cssMinifier = textTool({
  id: 'minificateur-css',
  title: 'Minifier du CSS',
  category: CATEGORY,
  icon: 'Minus',
  accent: 'red',
  description: 'Retirez commentaires et espaces inutiles d’une feuille de styles.',
  keywords: ['css', 'minifier', 'compresser', 'code', 'poids'],
  inputLabel: 'Votre CSS',
  defaultValue: '/* Styles du site */\nbody {\n  margin: 0;\n  color: #111;\n}\n\n.card {\n  padding: 16px;\n}',
  actionLabel: 'Minifier le CSS',
  outputLabel: 'CSS minifié',
  downloadExt: '.css',
  run: (input) => minifyCSSCode(input),
  note: 'Commentaires et espaces inutiles sont retirés ; les chaînes de caractères et les fonctions calc() sont préservées. Vérifiez toujours le rendu après minification.',
});

const jsMinifier = textTool({
  id: 'minificateur-js',
  title: 'Minifier du JavaScript',
  category: CATEGORY,
  icon: 'Minus',
  accent: 'ink',
  description: 'Retirez espaces et commentaires inutiles de votre JavaScript, sans casser les chaînes ni les expressions régulières.',
  keywords: ['javascript', 'js', 'minifier', 'compresser', 'code'],
  inputLabel: 'Votre JavaScript',
  defaultValue: '// Un petit exemple\nfunction addition(a, b) {\n  return a + b;\n}\n\nconsole.log(addition(2, 3));',
  actionLabel: 'Minifier le JavaScript',
  outputLabel: 'JavaScript minifié',
  downloadExt: '.js',
  run: (input) => minifyJSCode(input),
  note: 'Minification prudente : commentaires retirés, chaînes, expressions régulières et retours à la ligne utiles conservés. Ce n’est pas un obfuscateur.',
});

/* -------------------------------- UUID ----------------------------------- */

const uuidTool = generatorTool({
  id: 'generateur-uuid',
  title: 'Générateur d’UUID',
  category: CATEGORY,
  icon: 'Fingerprint',
  accent: 'blue',
  description: 'Créez des identifiants UUID v4 uniques pour vos projets.',
  keywords: ['uuid', 'identifiant', 'unique', 'générateur', 'développeur'],
  fields: [
    { id: 'count', label: 'Nombre d’UUID', type: 'number', default: 5, min: 1, max: 50, step: 1, integer: true },
    { id: 'upper', label: 'Majuscules', type: 'checkbox', default: false },
  ],
  buttonLabel: 'Générer des UUID',
  resultLabel: 'UUID v4',
  display: 'text',
  generate(values) {
    const count = Math.max(1, Math.min(50, Math.floor(Number(values.count) || 1)));
    const list = Array.from({ length: count }, () => {
      if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    });
    const text = list.map((id) => (values.upper ? id.toUpperCase() : id)).join('\n');
    return { value: text, sub: `${count} identifiant${count > 1 ? 's' : ''} généré${count > 1 ? 's' : ''}`, copy: text };
  },
});

/* ------------------------------- YAML / JSON ----------------------------- */

function parseYamlScalar(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^["'].*["']$/.test(text)) return text.slice(1, -1);
  if (/^(true|false)$/i.test(text)) return /^true$/i.test(text);
  if (/^(null|~)$/i.test(text)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  if (/^\[.*\]$/.test(text) || /^\{.*\}$/.test(text)) {
    try { return JSON.parse(text); } catch { return text; }
  }
  return text;
}

function parseYaml(text) {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((raw) => {
      const withoutComment = raw.replace(/\s+#.*$/, '');
      return { indent: withoutComment.match(/^ */)[0].length, text: withoutComment.trim() };
    })
    .filter((line) => line.text && !line.text.startsWith('#'));
  if (!lines.length) throw new Error('Le YAML est vide.');

  function parseBlock(start, indent) {
    const isList = lines[start].text.startsWith('- ');
    const result = isList ? [] : {};
    let i = start;
    while (i < lines.length && lines[i].indent === indent) {
      const line = lines[i];
      if (isList) {
        if (!line.text.startsWith('- ')) break;
        const rest = line.text.slice(2).trim();
        const colon = rest.indexOf(':');
        if (colon > 0) {
          const item = {};
          const key = rest.slice(0, colon).trim();
          const value = rest.slice(colon + 1).trim();
          item[key] = value ? parseYamlScalar(value) : null;
          i += 1;
          while (i < lines.length && lines[i].indent > indent) {
            const child = lines[i];
            const childColon = child.text.indexOf(':');
            if (childColon < 0) throw new Error(`Ligne YAML invalide : « ${child.text} »`);
            const childKey = child.text.slice(0, childColon).trim();
            const childValue = child.text.slice(childColon + 1).trim();
            i += 1;
            if (childValue) item[childKey] = parseYamlScalar(childValue);
            else if (i < lines.length && lines[i].indent > child.indent) {
              const nested = parseBlock(i, lines[i].indent);
              item[childKey] = nested.value;
              i = nested.next;
            } else item[childKey] = null;
          }
          result.push(item);
        } else {
          result.push(parseYamlScalar(rest));
          i += 1;
        }
      } else {
        if (line.text.startsWith('- ')) break;
        const colon = line.text.indexOf(':');
        if (colon < 0) throw new Error(`Ligne YAML invalide : « ${line.text} »`);
        const key = line.text.slice(0, colon).trim();
        const value = line.text.slice(colon + 1).trim();
        i += 1;
        if (value) result[key] = parseYamlScalar(value);
        else if (i < lines.length && lines[i].indent > indent) {
          const nested = parseBlock(i, lines[i].indent);
          result[key] = nested.value;
          i = nested.next;
        } else result[key] = null;
      }
    }
    return { value: result, next: i };
  }

  return parseBlock(0, lines[0].indent).value;
}

function toYaml(value, indent = 0) {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const entries = Object.entries(item);
        if (!entries.length) return `${pad}- {}`;
        const [firstKey, firstValue] = entries[0];
        const head = `${pad}- ${firstKey}: ${firstValue && typeof firstValue === 'object' ? '' : formatYamlScalar(firstValue)}`;
        const rest = entries.slice(1).map(([key, val]) => {
          if (val && typeof val === 'object') return `${pad}  ${key}:\n${toYaml(val, indent + 2)}`;
          return `${pad}  ${key}: ${formatYamlScalar(val)}`;
        });
        return [head, ...rest].join('\n');
      }
      return `${pad}- ${formatYamlScalar(item)}`;
    }).join('\n');
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([key, val]) => {
      if (val && typeof val === 'object') return `${pad}${key}:\n${toYaml(val, indent + 1)}`;
      return `${pad}${key}: ${formatYamlScalar(val)}`;
    }).join('\n');
  }
  return `${pad}${formatYamlScalar(value)}`;
}

function formatYamlScalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const text = String(value);
  return /[:#\-\[\]{},&*!|>'"%@`]/.test(text) || /^\s|\s$/.test(text) ? JSON.stringify(text) : text;
}

const yamlJson = {
  id: 'yaml-json',
  title: 'Convertir YAML et JSON',
  category: CATEGORY,
  icon: 'FileCode',
  accent: 'yellow',
  description: 'Passez d’un fichier YAML lisible à un objet JSON, ou l’inverse.',
  keywords: ['yaml', 'json', 'convertir', 'configuration', 'données'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="yaml-mode">Conversion</label><div class="select-wrap"><select class="select" id="yaml-mode"><option value="yaml-json">YAML → JSON</option><option value="json-yaml">JSON → YAML</option></select>${icon('ChevronDown')}</div></div>
          <div class="field"><label for="yaml-input">Données</label><textarea class="textarea" id="yaml-input" rows="12" spellcheck="false">nom: Boussole
version: 2
outils:
  - calculs
  - conversions
actif: true</textarea></div>
          <button type="button" class="btn btn--ink btn--block" id="yaml-run">${icon('ArrowLeftRight')}<span>Convertir</span></button>
          <p class="tech-status" id="yaml-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Prise en charge des objets, listes et scalaires YAML simples. Les ancres, alias et balises avancées ne sont pas interprétés.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Résultat</span><button type="button" class="result-copy" id="yaml-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <pre class="text-output" id="yaml-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="yaml-download" disabled>${icon('Download')}<span>Télécharger</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('yaml-input');
    const output = $('yaml-output');
    const status = $('yaml-status');
    const copyBtn = $('yaml-copy');
    const downloadBtn = $('yaml-download');
    let current = '';
    let ext = 'json';
    function convert() {
      try {
        if ($('yaml-mode').value === 'yaml-json') {
          current = JSON.stringify(parseYaml(input.value), null, 2);
          ext = 'json';
        } else {
          current = toYaml(JSON.parse(input.value));
          ext = 'yaml';
        }
        output.textContent = current;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        status.textContent = 'Conversion réussie.';
        status.dataset.tone = 'success';
      } catch (error) {
        current = '';
        output.textContent = error.message || 'Conversion impossible.';
        output.classList.remove('has-content');
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        status.textContent = error.message || 'Conversion impossible.';
        status.dataset.tone = 'error';
      }
    }
    $('yaml-run').addEventListener('click', convert);
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText(`boussole-donnees.${ext}`, current, ext === 'json' ? 'application/json;charset=utf-8' : 'text/yaml;charset=utf-8');
      showToast('Fichier téléchargé');
    });
    convert();
  },
};

/* ------------------------------ Testeur regex ---------------------------- */

const regexTester = {
  id: 'testeur-regex',
  title: 'Tester une expression régulière',
  category: CATEGORY,
  icon: 'Regex',
  accent: 'red',
  description: 'Testez un motif, visualisez les correspondances et leurs groupes.',
  keywords: ['regex', 'expression régulière', 'regexp', 'motif', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="regex-pattern">Motif</label><input class="input mono" id="regex-pattern" type="text" value="\\b\\w{5,}\\b" spellcheck="false" /></div>
          <div class="field"><span class="field-label">Options</span><div class="regex-flags">${['g', 'i', 'm', 's', 'u'].map((flag) => `<label class="check"><input type="checkbox" data-flag="${flag}"${flag === 'g' ? ' checked' : ''} /><span class="check__box">${icon('Check')}</span><span>${flag}</span></label>`).join('')}</div></div>
          <div class="field"><label for="regex-text">Texte à tester</label><textarea class="textarea" id="regex-text" rows="8" spellcheck="false">Boussole réunit des outils simples et pratiques pour le quotidien.</textarea></div>
          <button type="button" class="btn btn--ink btn--block" id="regex-run">${icon('Search')}<span>Tester le motif</span></button>
          <p class="tech-status" id="regex-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Le test est local. Un motif trop complexe peut ralentir le navigateur : restez raisonnable.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Correspondances</span></div>
          <div class="regex-highlight" id="regex-highlight"></div>
          <div class="breakdown" id="regex-list"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const highlight = $('regex-highlight');
    const list = $('regex-list');
    const status = $('regex-status');
    function run() {
      const pattern = $('regex-pattern').value;
      const flags = [...root.querySelectorAll('[data-flag]:checked')].map((input) => input.dataset.flag).join('');
      const text = $('regex-text').value;
      try {
        const regex = new RegExp(pattern, flags);
        const matches = [...text.matchAll(new RegExp(pattern, flags.includes('g') ? flags : `${flags}g`))];
        let html = '';
        let cursor = 0;
        for (const match of matches) {
          const index = match.index ?? 0;
          html += escapeHtml(text.slice(cursor, index));
          html += `<mark>${escapeHtml(match[0] || '(vide)')}</mark>`;
          cursor = index + match[0].length;
        }
        html += escapeHtml(text.slice(cursor));
        highlight.innerHTML = html || '<span class="file-placeholder">Aucune correspondance.</span>';
        list.innerHTML = matches.length
          ? matches.map((match, index) => `<div class="breakdown__row"><span>Correspondance ${index + 1} · position ${match.index}</span><strong>${escapeHtml(match[0] || '(vide)')}</strong></div>${match.length > 1 ? `<div class="breakdown__row"><span>Groupes</span><strong>${escapeHtml(match.slice(1).map((g) => g ?? '—').join(' | '))}</strong></div>` : ''}`).join('')
          : '<p class="file-placeholder">Aucune correspondance.</p>';
        status.textContent = `${matches.length} correspondance${matches.length > 1 ? 's' : ''}.`;
        status.dataset.tone = 'success';
        if (!regex.flags.includes('g')) status.textContent += ' (option g absente : une seule correspondance serait retournée par le motif).';
      } catch (error) {
        highlight.innerHTML = '<p class="file-placeholder file-placeholder--error">Motif invalide.</p>';
        list.innerHTML = '';
        status.textContent = error.message || 'Expression régulière invalide.';
        status.dataset.tone = 'error';
      }
    }
    $('regex-run').addEventListener('click', run);
    root.querySelectorAll('[data-flag]').forEach((input) => input.addEventListener('change', run));
    $('regex-pattern').addEventListener('keydown', (event) => { if (event.key === 'Enter') run(); });
    run();
  },
};

/* ------------------------------ Timestamp -------------------------------- */

const timestampTool = {
  id: 'timestamp-unix',
  title: 'Convertir un timestamp Unix',
  category: CATEGORY,
  icon: 'Clock',
  accent: 'blue',
  description: 'Passez d’un timestamp à une date lisible, et inversement.',
  keywords: ['timestamp', 'unix', 'epoch', 'date', 'heure', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="ts-value">Timestamp</label><div class="control"><input class="input" id="ts-value" type="number" step="1" value="0" /><span class="control__suffix" id="ts-unit-label">secondes</span></div></div>
          <div class="control-grid">
            <div class="field"><label for="ts-unit">Unité</label><div class="select-wrap"><select class="select" id="ts-unit"><option value="s">Secondes</option><option value="ms">Millisecondes</option></select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="ts-zone">Fuseau</label><div class="select-wrap"><select class="select" id="ts-zone"><option value="Europe/Paris">Paris</option><option value="UTC">UTC</option><option value="America/New_York">New York</option><option value="Asia/Tokyo">Tokyo</option><option value="local">Heure locale</option></select>${icon('ChevronDown')}</div></div>
          </div>
          <div class="inline-actions"><button type="button" class="btn btn--ink btn--sm" id="ts-now">${icon('Clock')}<span>Maintenant</span></button><button type="button" class="btn btn--ghost btn--sm" id="ts-from-date">${icon('CalendarClock')}<span>Depuis une date</span></button></div>
          <div class="field" id="ts-date-wrap" hidden><label for="ts-date">Date et heure locales</label><input class="input" id="ts-date" type="datetime-local" /></div>
          <p class="tech-status" id="ts-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Un timestamp Unix compte les secondes depuis le 1er janvier 1970 à 00:00 UTC. Les fuseaux sont affichés avec Intl.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Date correspondante</span><button type="button" class="result-copy" id="ts-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <div class="result-value" id="ts-result">—</div>
          <p class="result-sub" id="ts-sub"></p>
          <div class="breakdown" id="ts-rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const valueInput = $('ts-value');
    const result = $('ts-result');
    const sub = $('ts-sub');
    const rows = $('ts-rows');
    const status = $('ts-status');
    const copyBtn = $('ts-copy');
    let copyValue = '';

    function refresh() {
      const raw = Number(valueInput.value);
      const ms = $('ts-unit').value === 'ms' ? raw : raw * 1000;
      const date = new Date(ms);
      if (!Number.isFinite(raw) || Number.isNaN(date.getTime())) {
        result.textContent = '—';
        sub.textContent = 'Entrez un timestamp valide.';
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      const zone = $('ts-zone').value;
      const options = { dateStyle: 'full', timeStyle: 'medium', ...(zone === 'local' ? {} : { timeZone: zone }) };
      const formatted = new Intl.DateTimeFormat('fr-FR', options).format(date);
      result.textContent = formatted;
      sub.textContent = `${raw.toLocaleString('fr-FR')} ${$('ts-unit').value === 'ms' ? 'millisecondes' : 'secondes'}`;
      rows.innerHTML = [
        ['ISO 8601', date.toISOString()],
        ['Timestamp secondes', String(Math.floor(ms / 1000))],
        ['Timestamp millisecondes', String(ms)],
        ['Fuseau', zone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : zone],
      ].map(([label, value]) => `<div class="breakdown__row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      copyValue = `${formatted} (${date.toISOString()})`;
      copyBtn.disabled = false;
      status.textContent = '';
    }

    function setNow() {
      const now = Date.now();
      $('ts-unit').value = 's';
      valueInput.value = String(Math.floor(now / 1000));
      $('ts-unit-label').textContent = 'secondes';
      refresh();
    }

    $('ts-now').addEventListener('click', setNow);
    $('ts-unit').addEventListener('change', () => { $('ts-unit-label').textContent = $('ts-unit').value === 'ms' ? 'millisecondes' : 'secondes'; refresh(); });
    valueInput.addEventListener('input', refresh);
    $('ts-zone').addEventListener('change', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    $('ts-from-date').addEventListener('click', () => {
      const wrap = $('ts-date-wrap');
      wrap.hidden = !wrap.hidden;
      if (!wrap.hidden) $('ts-date').focus();
    });
    $('ts-date').addEventListener('change', () => {
      const date = new Date($('ts-date').value);
      if (Number.isNaN(date.getTime())) return;
      $('ts-unit').value = 's';
      $('ts-unit-label').textContent = 'secondes';
      valueInput.value = String(Math.floor(date.getTime() / 1000));
      refresh();
    });
    setNow();
  },
};

/* ------------------------------- Adresse IP ------------------------------ */

function parseIPv4(value) {
  const parts = String(value || '').trim().split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function ipv4Type(nums) {
  const [a, b] = nums;
  if (a === 10) return 'Privée (10.0.0.0/8)';
  if (a === 172 && b >= 16 && b <= 31) return 'Privée (172.16.0.0/12)';
  if (a === 192 && b === 168) return 'Privée (192.168.0.0/16)';
  if (a === 127) return 'Boucle locale (127.0.0.0/8)';
  if (a === 169 && b === 254) return 'Lien-local (169.254.0.0/16)';
  if (a === 0) return 'Réseau local (0.0.0.0/8)';
  if (a >= 224 && a <= 239) return 'Multicast';
  if (a >= 240) return 'Réservée';
  if (a === 192 && b === 0 && nums[2] === 2) return 'Documentation (TEST-NET-1)';
  return 'Publique';
}

function parseIPv6(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text.includes(':')) return null;
  if (!/^[0-9a-f:]+$/.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  if (left.some((g) => g.length > 4) || right.some((g) => g.length > 4)) return null;
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g || '0', 16));
}

const ipValidator = calcTool({
  id: 'verificateur-ip',
  title: 'Vérifier une adresse IP',
  category: CATEGORY,
  icon: 'Network',
  accent: 'yellow',
  description: 'Validez une IPv4 ou IPv6 et découvrez sa catégorie (privée, publique, locale…).',
  keywords: ['ip', 'adresse', 'ipv4', 'ipv6', 'réseau', 'vérifier'],
  fields: [{ id: 'ip', label: 'Adresse IP', type: 'text', default: '192.168.1.10', placeholder: 'Ex. : 192.168.1.10 ou 2001:db8::1', wide: true }],
  resultLabel: 'Type d’adresse',
  compute(values) {
    const value = String(values.ip || '').trim();
    if (!value) return null;
    const v4 = parseIPv4(value);
    if (v4) {
      const type = ipv4Type(v4);
      return {
        value: 'IPv4 valide',
        sub: type,
        rows: [['Version', 'IPv4'], ['Adresse normalisée', v4.join('.')], ['Catégorie', type], ['Adresse privée', /Privée|Boucle|Lien-local|Réseau local/.test(type) ? 'Oui' : 'Non', true]],
        copy: `${value} est une adresse IPv4 valide (${type}).`,
      };
    }
    const v6 = parseIPv6(value);
    if (v6) {
      const first = v6[0];
      let type = 'Publique';
      if (v6.every((g) => g === 0)) type = 'Non spécifiée (::)';
      else if (v6.slice(0, 7).every((g) => g === 0) && v6[7] === 1) type = 'Boucle locale (::1)';
      else if ((first & 0xfe00) === 0xfc00) type = 'Unique locale (fc00::/7)';
      else if ((first & 0xffc0) === 0xfe80) type = 'Lien-local (fe80::/10)';
      else if ((first & 0xff00) === 0xff00) type = 'Multicast (ff00::/8)';
      return {
        value: 'IPv6 valide',
        sub: type,
        rows: [['Version', 'IPv6'], ['Groupes', v6.map((g) => g.toString(16)).join(':')], ['Catégorie', type], ['Adresse privée', /locale|Lien-local|Boucle/.test(type) ? 'Oui' : 'Non', true]],
        copy: `${value} est une adresse IPv6 valide (${type}).`,
      };
    }
    return { value: 'Adresse invalide', sub: 'Vérifiez les quatre nombres de 0 à 255 (IPv4) ou les groupes hexadécimaux (IPv6).', rows: [['Version', '—'], ['Catégorie', '—', true]], copy: `${value} n’est pas une adresse IP valide.` };
  },
});

/* ----------------------------- Sous-réseau IPv4 -------------------------- */

function ipv4ToInt(nums) {
  return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
}

function intToIpv4(value) {
  const n = value >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

const subnetCalculator = calcTool({
  id: 'calculateur-sous-reseau',
  title: 'Calculer un sous-réseau IPv4',
  category: CATEGORY,
  icon: 'Router',
  accent: 'blue',
  description: 'Obtenez le réseau, le masque, la plage d’hôtes et le broadcast d’un CIDR.',
  keywords: ['sous-réseau', 'subnet', 'cidr', 'ipv4', 'masque', 'réseau'],
  fields: [
    { id: 'ip', label: 'Adresse IPv4', type: 'text', default: '192.168.1.10' },
    { id: 'prefix', label: 'Préfixe CIDR', type: 'number', default: 24, min: 0, max: 32, step: 1, integer: true, unit: '/', wide: false },
  ],
  resultLabel: 'Réseau',
  compute(values) {
    const nums = parseIPv4(values.ip);
    const prefix = Number(values.prefix);
    if (!nums || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const ip = ipv4ToInt(nums);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const network = (ip & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    const hosts = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, 2 ** (32 - prefix) - 2);
    const first = prefix >= 31 ? network : network + 1;
    const last = prefix >= 31 ? broadcast : broadcast - 1;
    return {
      value: `${intToIpv4(network)}/${prefix}`,
      sub: `Masque ${intToIpv4(mask)} · ${hosts.toLocaleString('fr-FR')} hôte${hosts > 1 ? 's' : ''} utilisable${hosts > 1 ? 's' : ''}`,
      rows: [
        ['Adresse réseau', intToIpv4(network)],
        ['Masque', intToIpv4(mask)],
        ['Wildcard', intToIpv4(~mask >>> 0)],
        ['Première adresse hôte', intToIpv4(first)],
        ['Dernière adresse hôte', intToIpv4(last)],
        ['Broadcast', intToIpv4(broadcast)],
        ['Hôtes utilisables', hosts.toLocaleString('fr-FR'), true],
      ],
      copy: `Réseau ${intToIpv4(network)}/${prefix}, masque ${intToIpv4(mask)}, plage ${intToIpv4(first)} – ${intToIpv4(last)}, broadcast ${intToIpv4(broadcast)}.`,
    };
  },
});

/* ------------------------------ Contraste -------------------------------- */

function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}

function luminance({ r, g, b }) {
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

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

export const techniqueTools = [
  jsonEditor, htmlFormatter, cssFormatter, jsFormatter, cssMinifier, jsMinifier, uuidTool,
  yamlJson, regexTester, timestampTool, ipValidator, subnetCalculator, contrastChecker,
];
