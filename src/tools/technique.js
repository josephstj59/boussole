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

export const CATEGORY = 'Informatique & web';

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
      while (/\s/.test(source[i + 1] || '')) i += 2 - 1;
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

export function uuidFromBytes(bytes) {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateUuidV4() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return uuidFromBytes(bytes);
}

/** UUID v7 : horodatage 48 bits (millisecondes) + aléa, triable chronologiquement. */
export function generateUuidV7() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const ms = Date.now();
  bytes[0] = Math.floor(ms / 1099511627776) & 0xff;
  bytes[1] = Math.floor(ms / 4294967296) & 0xff;
  bytes[2] = Math.floor(ms / 16777216) & 0xff;
  bytes[3] = Math.floor(ms / 65536) & 0xff;
  bytes[4] = Math.floor(ms / 256) & 0xff;
  bytes[5] = ms & 0xff;
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return uuidFromBytes(bytes);
}

const uuidTool = generatorTool({
  id: 'generateur-uuid',
  title: 'Générateur d’UUID',
  category: CATEGORY,
  icon: 'Fingerprint',
  accent: 'blue',
  description: 'Créez des identifiants UUID uniques : version 4 aléatoire ou version 7 triable par date, avec ou sans tirets.',
  keywords: ['uuid', 'uuid v4', 'uuid v7', 'identifiant', 'unique', 'générateur', 'développeur', 'sans tirets'],
  fields: [
    { id: 'count', label: 'Nombre d’UUID', type: 'number', default: 5, min: 1, max: 50, step: 1, integer: true },
    { id: 'version', label: 'Version', type: 'select', default: 'v4', options: [
      { value: 'v4', label: 'UUID v4 (aléatoire)' },
      { value: 'v7', label: 'UUID v7 (triable par date)' },
    ] },
    { id: 'upper', label: 'Majuscules', type: 'checkbox', default: false },
    { id: 'nodashes', label: 'Sans tirets (format 32 caractères)', type: 'checkbox', default: false },
  ],
  buttonLabel: 'Générer des UUID',
  resultLabel: 'UUID générés',
  display: 'text',
  generate(values) {
    const count = Math.max(1, Math.min(50, Math.floor(Number(values.count) || 1)));
    const version = values.version === 'v7' ? 'v7' : 'v4';
    if (!globalThis.crypto?.getRandomValues && !globalThis.crypto?.randomUUID) {
      throw new Error('La génération d’UUID nécessite un contexte sécurisé (HTTPS).');
    }
    const list = Array.from({ length: count }, () => (version === 'v7' ? generateUuidV7() : generateUuidV4()));
    const text = list.map((id) => {
      const formatted = values.nodashes ? id.replace(/-/g, '') : id;
      return values.upper ? formatted.toUpperCase() : formatted;
    }).join('\n');
    return {
      value: text,
      sub: `${count} identifiant${count > 1 ? 's' : ''} UUID ${version}${values.nodashes ? ' sans tirets' : ''} généré${count > 1 ? 's' : ''}`,
      copy: text,
    };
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

export function parseYaml(text) {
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

export function toYaml(value, indent = 0) {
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

export const techniqueTools = [
  jsonEditor,
  htmlFormatter,
  cssFormatter,
  jsFormatter,
  cssMinifier,
  jsMinifier,
  uuidTool,
];
