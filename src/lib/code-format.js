/* --------------------------------------------------------------------------
   Boussole — formatage, minification et comparaison de code.
   Fonctions pures, sans dépendance : utilisables dans le navigateur et en test.
-------------------------------------------------------------------------- */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_HTML_TAGS = new Set(['script', 'style', 'pre', 'textarea']);
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'br', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
  'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hr', 'html', 'li', 'link',
  'main', 'meta', 'nav', 'ol', 'p', 'pre', 'script', 'section', 'style', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'title', 'tr', 'ul',
]);

function readTag(source, start) {
  let i = start + 1;
  let quote = '';
  while (i < source.length) {
    const char = source[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

/** Découpe un HTML en jetons : balises, texte, commentaires et blocs bruts. */
export function tokenizeHtml(input) {
  const source = String(input ?? '');
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      const stop = end === -1 ? source.length : end + 3;
      tokens.push({ type: 'comment', raw: source.slice(i, stop) });
      i = stop;
      continue;
    }
    if (source[i] === '<') {
      const end = readTag(source, i);
      if (end === -1) {
        tokens.push({ type: 'text', raw: source.slice(i) });
        break;
      }
      const raw = source.slice(i, end);
      if (/^<![^>]*>$/s.test(raw) || /^<\?/.test(raw)) {
        tokens.push({ type: 'decl', raw });
        i = end;
        continue;
      }
      if (/^<\//.test(raw)) {
        const tag = /^<\/\s*([a-zA-Z][\w:-]*)/.exec(raw)?.[1]?.toLowerCase() || '';
        tokens.push({ type: 'close', raw, tag });
        i = end;
        continue;
      }
      const tag = /^<\s*([a-zA-Z][\w:-]*)/.exec(raw)?.[1]?.toLowerCase() || '';
      const selfClose = /\/\s*>$/.test(raw) || VOID_TAGS.has(tag);
      if (RAW_HTML_TAGS.has(tag) && !selfClose) {
        const closeRe = new RegExp(`<\\/${tag}\\s*>`, 'ig');
        closeRe.lastIndex = end;
        const match = closeRe.exec(source);
        const stop = match ? match.index + match[0].length : source.length;
        tokens.push({ type: 'raw', raw: source.slice(i, stop), tag });
        i = stop;
        continue;
      }
      tokens.push({ type: 'open', raw, tag, selfClose });
      i = end;
      continue;
    }
    const next = source.indexOf('<', i);
    const stop = next === -1 ? source.length : next;
    tokens.push({ type: 'text', raw: source.slice(i, stop) });
    i = stop;
  }
  return tokens;
}

/**
 * Indente un HTML sans modifier le texte affiché : les balises de bloc
 * passent à la ligne, le contenu en ligne (texte, strong, a, em…) reste groupé
 * et les espaces significatifs autour de la ponctuation sont conservés.
 * Le contenu de script, style, pre et textarea reste intact.
 */
export function formatHTML(input, indent = '  ') {
  const source = String(input ?? '').trim();
  if (!source) return '';
  const tokens = tokenizeHtml(source);
  const lines = [];
  let depth = 0;
  let current = '';
  const pad = () => indent.repeat(Math.max(0, depth));
  const flush = () => {
    const text = current.replace(/\s+$/, '');
    if (text.trim()) lines.push(`${pad()}${text}`);
    current = '';
  };
  const isInlineFlow = (token) => Boolean(token) && (
    token.type === 'text'
    || token.type === 'comment'
    || (['open', 'close'].includes(token.type) && !BLOCK_TAGS.has(token.tag))
  );
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const next = tokens[index + 1];
    if (token.type === 'text') {
      const collapsed = token.raw.replace(/\s+/g, ' ');
      if (!collapsed.trim()) {
        if (current && isInlineFlow(next) && !/\s$/.test(current)) current += ' ';
        continue;
      }
      const leading = /^\s/.test(collapsed);
      const trailing = /\s$/.test(collapsed);
      if (current && leading && !/\s$/.test(current)) current += ' ';
      current += collapsed.trim();
      if (trailing && isInlineFlow(next) && !/\s$/.test(current)) current += ' ';
      continue;
    }
    if (token.type === 'open' && BLOCK_TAGS.has(token.tag)) {
      flush();
      lines.push(`${pad()}${token.raw}`);
      if (!token.selfClose) depth += 1;
      continue;
    }
    if (token.type === 'close' && BLOCK_TAGS.has(token.tag)) {
      flush();
      depth = Math.max(0, depth - 1);
      lines.push(`${pad()}${token.raw}`);
      continue;
    }
    if (token.type === 'raw') {
      flush();
      lines.push(`${pad()}${token.raw}`);
      continue;
    }
    if (token.type === 'decl') {
      flush();
      lines.push(`${pad()}${token.raw}`);
      continue;
    }
    if (token.type === 'comment' && !current) {
      lines.push(`${pad()}${token.raw}`);
      continue;
    }
    // Balises en ligne, commentaires en ligne et fermetures en ligne.
    current += token.raw;
  }
  flush();
  return lines.join('\n');
}

/** Minifie un HTML sans toucher aux blocs script, style, pre et textarea. */
export function minifyHTML(input) {
  const source = String(input ?? '');
  if (!source.trim()) return '';
  const tokens = tokenizeHtml(source);
  const isBlockToken = (token) => Boolean(token) && ['open', 'close'].includes(token.type) && BLOCK_TAGS.has(token.tag);
  let out = '';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type === 'comment') {
      if (/^<!--\[if/i.test(token.raw)) out += token.raw;
      continue;
    }
    if (token.type === 'raw' || token.type === 'decl' || token.type === 'open' || token.type === 'close') {
      out += token.raw;
      continue;
    }
    const prev = tokens[index - 1];
    const next = tokens[index + 1];
    const collapsed = token.raw.replace(/\s+/g, ' ');
    if (!collapsed.trim()) {
      if (!out || !next) continue;
      // Un espace entre deux balises ne compte que s’il touche du contenu en ligne.
      if (isBlockToken(prev) || isBlockToken(next)) continue;
      if (!/\s$/.test(out)) out += ' ';
      continue;
    }
    const trimmed = collapsed.trim();
    // Conserver un seul espace significatif autour du texte en ligne
    // (ex. « Un texte <strong>important</strong> et un lien »).
    if (out && /^\s/.test(collapsed) && !/\s$/.test(out) && !isBlockToken(prev)) out += ' ';
    out += trimmed;
    if (/\s$/.test(collapsed) && next && !isBlockToken(next) && !/\s$/.test(out)) out += ' ';
  }
  return out.replace(/\s+$/, '');
}

/* ---------------------------------- CSS ---------------------------------- */

/** Met en forme du CSS en respectant chaînes, commentaires et parenthèses. */
export function formatCSS(input, indent = '  ') {
  const source = String(input ?? '').replace(/\r\n?/g, '\n').trim();
  if (!source) return '';
  const lines = [];
  let buffer = '';
  let depth = 0;
  let paren = 0;
  let i = 0;
  const pad = () => indent.repeat(Math.max(0, depth));
  const pushLine = (text) => {
    const clean = text.replace(/[ \t]+/g, ' ').trim();
    if (clean) lines.push(`${pad()}${clean}`);
  };
  const declaration = (text) => text.replace(/^([a-zA-Z-]+)\s*:\s*/, '$1: ');
  const append = (char) => {
    if (/\s/.test(char)) {
      if (buffer && !/\s$/.test(buffer)) buffer += ' ';
    } else {
      buffer += char;
    }
  };

  while (i < source.length) {
    const char = source[i];
    if (char === '"' || char === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '\\') j += 2;
        else if (source[j] === char) { j += 1; break; }
        else j += 1;
      }
      buffer += source.slice(i, j);
      i = j;
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      const comment = source.slice(i, stop).replace(/\s*\n\s*/g, ' ');
      if (buffer.trim()) {
        // Commentaire au milieu d’une déclaration : on le garde sur sa propre ligne.
        const owner = buffer;
        buffer = '';
        pushLine(owner);
        pushLine(comment);
      } else {
        pushLine(comment);
      }
      i = stop;
      continue;
    }
    if (char === '{') {
      const head = buffer.replace(/[ \t]+/g, ' ').trim();
      lines.push(`${pad()}${head ? `${head} {` : '{'}`);
      buffer = '';
      depth += 1;
      paren = 0;
      i += 1;
      continue;
    }
    if (char === '}') {
      const rest = buffer.replace(/[ \t]+/g, ' ').trim();
      if (rest) pushLine(declaration(/[;{}]$/.test(rest) ? rest : `${rest};`));
      buffer = '';
      paren = 0;
      depth = Math.max(0, depth - 1);
      lines.push(`${pad()}}`);
      i += 1;
      while (/\s/.test(source[i] || '')) i += 1;
      continue;
    }
    if (char === ';' && paren === 0) {
      const decl = buffer.replace(/[ \t]+/g, ' ').trim();
      if (decl) pushLine(declaration(`${decl};`));
      buffer = '';
      i += 1;
      while (/\s/.test(source[i] || '')) i += 1;
      continue;
    }
    if (char === '(') paren += 1;
    if (char === ')' && paren > 0) paren -= 1;
    if (char === '\n' || char === '\t') {
      append(' ');
    } else {
      append(char);
    }
    i += 1;
  }
  const tail = buffer.replace(/[ \t]+/g, ' ').trim();
  if (tail) lines.push(`${pad()}${tail}`);
  return lines.join('\n');
}

/** Minifie du CSS : retire commentaires et espaces inutiles, garde chaînes et calc(). */
export function minifyCSS(input) {
  const source = String(input ?? '');
  let out = '';
  let pendingSpace = false;
  let paren = 0;
  let i = 0;

  const keepSpace = (nextChar) => {
    if (!pendingSpace || !out) return false;
    const prev = out[out.length - 1];
    if (paren > 0) {
      if (prev === '(' || prev === ',' || nextChar === ')' || nextChar === ',') return false;
      return true;
    }
    const separators = '{};:,>+~(';
    if (separators.includes(nextChar) || separators.includes(prev) || prev === ')') {
      // Après « ) », un espace reste nécessaire devant un identifiant (and, not…).
      if (prev === ')' && /[\w-]/.test(nextChar) && nextChar !== '(') return true;
      if (nextChar === '(' && /[\w-]/.test(prev)) {
        // « @media (…) », « @supports (…) », « @media screen and (…) » et
        // « @supports … or (…) » gardent leur espace ; « calc(…) », « rgb(…) »
        // et « :not(…) » n’en prennent pas.
        if (/@(media|supports|document|container|layer|scope|starting-style)$/i.test(out)) return true;
        const keyword = /(^|[^\w:-])(and|or|not|only)$/i.exec(out);
        return Boolean(keyword);
      }
      return false;
    }
    return true;
  };

  while (i < source.length) {
    const char = source[i];
    if (char === '"' || char === "'") {
      if (keepSpace(char)) out += ' ';
      pendingSpace = false;
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '\\') j += 2;
        else if (source[j] === char) { j += 1; break; }
        else j += 1;
      }
      out += source.slice(i, j);
      i = j;
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      pendingSpace = true;
      continue;
    }
    if (/\s/.test(char)) {
      pendingSpace = true;
      i += 1;
      continue;
    }
    if (keepSpace(char)) out += ' ';
    pendingSpace = false;
    if (char === '(') paren += 1;
    if (char === ')') paren = Math.max(0, paren - 1);
    out += char;
    i += 1;
  }
  return out.trim();
}

/* ------------------------------- JavaScript ------------------------------ */

const REGEX_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of', 'new', 'do', 'else',
  'yield', 'await', 'export', 'default',
]);
const CONTROL_KEYWORDS = new Set(['if', 'while', 'for', 'switch', 'catch', 'with']);
const WORD_RE = /[A-Za-z0-9_$\u00A0-\uFFFF]/;

function scanQuoted(source, start, quote) {
  let i = start + 1;
  while (i < source.length) {
    const char = source[i];
    if (char === '\\') { i += 2; continue; }
    if (char === quote) return i + 1;
    if (char === '\n' && quote !== '`') return i;
    i += 1;
  }
  return source.length;
}

function scanBalancedExpression(source, start) {
  // start pointe juste après « ${ ». Renvoie l’index après l’accolade fermante.
  let depth = 1;
  let i = start;
  while (i < source.length) {
    const char = source[i];
    if (char === '"' || char === "'") { i = scanQuoted(source, i, char); continue; }
    if (char === '`') { i = scanTemplateLiteral(source, i); continue; }
    if (char === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') { depth -= 1; if (depth === 0) return i + 1; }
    i += 1;
  }
  return source.length;
}

function scanTemplateLiteral(source, start) {
  let i = start + 1;
  while (i < source.length) {
    const char = source[i];
    if (char === '\\') { i += 2; continue; }
    if (char === '`') return i + 1;
    if (char === '$' && source[i + 1] === '{') { i = scanBalancedExpression(source, i + 2); continue; }
    i += 1;
  }
  return source.length;
}

function scanRegex(source, start) {
  let i = start + 1;
  let inClass = false;
  while (i < source.length) {
    const char = source[i];
    if (char === '\n' || char === '\r') return -1;
    if (char === '\\') { i += 2; continue; }
    if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) {
      i += 1;
      while (i < source.length && /[a-z]/i.test(source[i])) i += 1;
      return i;
    }
    i += 1;
  }
  return -1;
}

function needsJsSpace(prevChar, nextChar) {
  if (!prevChar || !nextChar) return false;
  if (WORD_RE.test(prevChar) && WORD_RE.test(nextChar)) return true;
  if ((prevChar === '+' && nextChar === '+') || (prevChar === '-' && nextChar === '-')) return true;
  if (prevChar === '/' && (nextChar === '/' || nextChar === '*')) return true;
  if (prevChar === '.' && /[0-9]/.test(nextChar)) return true;
  if (/[0-9]/.test(prevChar) && nextChar === '.') return true;
  return false;
}

/** Minifie du JavaScript de façon prudente : commentaires et espaces retirés,
    chaînes, expressions régulières et retours à la ligne importants conservés. */
export function minifyJS(input) {
  const source = String(input ?? '').replace(/\r\n?/g, '\n');
  let out = '';
  let spacePending = false;
  let lastToken = '';
  let i = 0;

  const emit = (text, tokenType) => {
    if (!text) return;
    if (spacePending) {
      const prev = out[out.length - 1] || '';
      if (needsJsSpace(prev, text[0])) out += ' ';
    }
    spacePending = false;
    out += text;
    lastToken = tokenType;
  };

  while (i < source.length) {
    const char = source[i];
    if (char === '\n') {
      spacePending = false;
      if (out && !out.endsWith('\n')) out += '\n';
      i += 1;
      continue;
    }
    if (char === ' ' || char === '\t' || char === '\f' || char === '\v' || char === '\u00a0') {
      spacePending = true;
      i += 1;
      continue;
    }
    if (char === '/' && source[i + 1] === '/') {
      let j = i + 2;
      while (j < source.length && source[j] !== '\n') j += 1;
      i = j;
      spacePending = true;
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      const comment = source.slice(i, stop);
      if (/[\n\r\u2028\u2029]/.test(comment)) {
        // Un commentaire multi-ligne compte comme un saut de ligne (règle ASI).
        if (out && !out.endsWith('\n')) out += '\n';
        spacePending = false;
      } else {
        spacePending = true;
      }
      i = stop;
      continue;
    }
    if (char === '"' || char === "'") {
      const end = scanQuoted(source, i, char);
      emit(source.slice(i, end), 'value');
      i = end;
      continue;
    }
    if (char === '`') {
      const end = scanTemplateLiteral(source, i);
      emit(source.slice(i, end), 'value');
      i = end;
      continue;
    }
    if (char === '/' && (lastToken === '' || ['op', 'keyword'].includes(lastToken))) {
      const end = scanRegex(source, i);
      if (end !== -1) {
        emit(source.slice(i, end), 'value');
        i = end;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(char) || char.charCodeAt(0) > 127) {
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_$]/.test(source[j])) j += 1;
      const word = source.slice(i, j);
      const type = REGEX_KEYWORDS.has(word) || CONTROL_KEYWORDS.has(word) ? 'keyword' : 'value';
      emit(word, type);
      i = j;
      continue;
    }
    if (/[0-9]/.test(char)) {
      let j = i + 1;
      while (j < source.length && /[0-9a-fA-FxXoObBeEn._]/.test(source[j])) j += 1;
      emit(source.slice(i, j), 'value');
      i = j;
      continue;
    }
    // Ponctuation et opérateurs
    const two = source.slice(i, i + 2);
    if (two === '++' || two === '--') {
      emit(two, 'value');
      i += 2;
      continue;
    }
    if (['==', '!=', '<=', '>=', '=>', '&&', '||', '??', '?.', '**', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(two)) {
      emit(two, 'op');
      i += 2;
      continue;
    }
    if (char === ')' || char === ']') {
      emit(char, 'value');
    } else {
      emit(char, 'op');
    }
    i += 1;
  }
  return out.replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '');
}

/* -------------------------------- Diff JSON ------------------------------ */

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Compare deux valeurs JSON et renvoie les différences sémantiques.
 * Chaque entrée : { path, type: 'added' | 'removed' | 'changed' | 'type', before, after }.
 */
export function diffJsonValues(before, after) {
  const changes = [];
  const walk = (a, b, path) => {
    if (Object.is(a, b)) return;
    const aObj = isPlainObject(a);
    const bObj = isPlainObject(b);
    const aArr = Array.isArray(a);
    const bArr = Array.isArray(b);
    if (aObj && bObj) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys) {
        const childPath = path ? `${path}.${key}` : key;
        if (!(key in a)) changes.push({ path: childPath, type: 'added', before: undefined, after: b[key] });
        else if (!(key in b)) changes.push({ path: childPath, type: 'removed', before: a[key], after: undefined });
        else walk(a[key], b[key], childPath);
      }
      return;
    }
    if (aArr && bArr) {
      const max = Math.max(a.length, b.length);
      for (let index = 0; index < max; index += 1) {
        const childPath = `${path}[${index}]`;
        if (index >= a.length) changes.push({ path: childPath, type: 'added', before: undefined, after: b[index] });
        else if (index >= b.length) changes.push({ path: childPath, type: 'removed', before: a[index], after: undefined });
        else walk(a[index], b[index], childPath);
      }
      return;
    }
    if (aObj || bObj || aArr || bArr) {
      changes.push({ path: path || '(racine)', type: 'type', before: a, after: b });
      return;
    }
    changes.push({ path: path || '(racine)', type: 'changed', before: a, after: b });
  };
  walk(before, after, '');
  return changes;
}

export const jsonValuePreview = (value) => {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  if (typeof value === 'string') return `"${value}"`;
  const json = JSON.stringify(value);
  return json.length > 160 ? `${json.slice(0, 157)}…` : json;
};

/* --------------------------------- Diff HTML ----------------------------- */

/** Découpe un HTML en lignes lisibles (une balise ou un texte par ligne). */
export function splitHtmlForDiff(input) {
  const formatted = formatHTML(input);
  return formatted.split('\n').map((line) => line.trim()).filter(Boolean);
}

/** Diff ligne à ligne (LCS) sur deux listes de lignes. */
export function diffLinesLCS(left, right) {
  const a = Array.isArray(left) ? left : [];
  const b = Array.isArray(right) ? right : [];
  const n = a.length;
  const m = b.length;
  const rows = [];
  if (n * m > 1_500_000) {
    // Textes très longs : comparaison simplifiée par position.
    const max = Math.max(n, m);
    for (let index = 0; index < max; index += 1) {
      if (index >= n) rows.push({ type: 'add', text: b[index], a: '', b: index + 1 });
      else if (index >= m) rows.push({ type: 'del', text: a[index], a: index + 1, b: '' });
      else if (a[index] === b[index]) rows.push({ type: 'same', text: a[index], a: index + 1, b: index + 1 });
      else {
        rows.push({ type: 'del', text: a[index], a: index + 1, b: '' });
        rows.push({ type: 'add', text: b[index], a: '', b: index + 1 });
      }
    }
    return { rows, limited: true };
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'same', text: a[i], a: i + 1, b: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'del', text: a[i], a: i + 1, b: '' });
      i += 1;
    } else {
      rows.push({ type: 'add', text: b[j], a: '', b: j + 1 });
      j += 1;
    }
  }
  while (i < n) { rows.push({ type: 'del', text: a[i], a: i + 1, b: '' }); i += 1; }
  while (j < m) { rows.push({ type: 'add', text: b[j], a: '', b: j + 1 }); j += 1; }
  return { rows, limited: false };
}

export function diffHtmlLines(leftHtml, rightHtml) {
  const left = splitHtmlForDiff(leftHtml);
  const right = splitHtmlForDiff(rightHtml);
  const result = diffLinesLCS(left, right);
  const counts = result.rows.reduce(
    (acc, row) => { acc[row.type] = (acc[row.type] || 0) + 1; return acc; },
    { same: 0, add: 0, del: 0 },
  );
  return { ...result, left, right, counts, identical: counts.add === 0 && counts.del === 0 };
}
