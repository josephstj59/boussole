/* Boussole — conversions de texte et de formats techniques.
   HTML → TXT, TXT → HTML, HTML → Markdown, CSS → SCSS, XML → formaté/minifié.
   Les analyseurs sont écrits en JavaScript pur : aucune exécution de script,
   aucun DOM requis, comportement identique dans le navigateur et dans les tests. */

import {
  ConversionError, baseName, decodeText, encodeText, output,
} from './core.js';

/* ==========================================================================
   Entités HTML et petits utilitaires texte
   ========================================================================== */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0',
  iexcl: '¡', cent: '¢', pound: '£', curren: '¤', yen: '¥', brvbar: '¦', sect: '§', uml: '¨',
  copy: '©', ordf: 'ª', laquo: '«', not: '¬', shy: '\u00AD', reg: '®', macr: '¯', deg: '°',
  plusmn: '±', sup2: '²', sup3: '³', acute: '´', micro: 'µ', para: '¶', middot: '·', cedil: '¸',
  sup1: '¹', ordm: 'º', raquo: '»', frac14: '¼', frac12: '½', frac34: '¾', iquest: '¿',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å', AElig: 'Æ',
  Ccedil: 'Ç', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë', Igrave: 'Ì', Iacute: 'Í',
  Icirc: 'Î', Iuml: 'Ï', ETH: 'Ð', Ntilde: 'Ñ', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô',
  Otilde: 'Õ', Ouml: 'Ö', times: '×', Oslash: 'Ø', Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û',
  Uuml: 'Ü', Yacute: 'Ý', THORN: 'Þ', szlig: 'ß', agrave: 'à', aacute: 'á', acirc: 'â',
  atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ', ccedil: 'ç', egrave: 'è', eacute: 'é',
  ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï', eth: 'ð', ntilde: 'ñ',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', divide: '÷', oslash: 'ø',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', thorn: 'þ', yuml: 'ÿ',
  OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', circ: 'ˆ', tilde: '˜',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200C', zwj: '\u200D', lrm: '\u200E', rlm: '\u200F',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  dagger: '†', Dagger: '‡', bull: '•', hellip: '…', permil: '‰', prime: '′', Prime: '″',
  lsaquo: '‹', rsaquo: '›', oline: '‾', frasl: '⁄', euro: '€', trade: '™', larr: '←', uarr: '↑',
  rarr: '→', darr: '↓', harr: '↔', lArr: '⇐', rArr: '⇒', hArr: '⇔', le: '≤', ge: '≥', ne: '≠',
  asymp: '≈', infin: '∞', radic: '√', sum: '∑', prod: '∏', minus: '−', lowast: '∗', sdot: '⋅',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', lambda: 'λ', mu: 'μ', pi: 'π',
  sigma: 'σ', omega: 'ω', Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Omega: 'Ω',
  spades: '♠', clubs: '♣', hearts: '♥', diams: '♦', check: '✓', cross: '✗',
};

export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try { return String.fromCodePoint(code); } catch { return match; }
    }
    if (body === 'apos') return "'";
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)) return NAMED_ENTITIES[body];
    const lower = body.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)) return NAMED_ENTITIES[lower];
    return match;
  });
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const collapseSpaces = (text) => String(text ?? '').replace(/[\t\r\n\f ]+/g, ' ');

/* ==========================================================================
   Analyseur HTML tolérant (arbre DOM minimal, sans exécution)
   ========================================================================== */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'title', 'xmp']);
const P_CLOSERS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol',
  'p', 'pre', 'section', 'table', 'ul',
]);
const HTML_SKIP = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'meta', 'link', 'base', 'param', 'source', 'track', 'input', 'button', 'select', 'option', 'optgroup',
  'map', 'area', 'audio', 'video',
]);
const HTML_BLOCK_CONTAINERS = new Set([
  'address', 'article', 'aside', 'body', 'center', 'details', 'dialog', 'div', 'dl', 'dt', 'dd', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'header', 'hgroup', 'html', 'main', 'nav', 'section', 'summary',
]);
const HTML_BLOCK_FOR_TEXT = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr',
  'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'ul',
]);

const isTagNameStart = (char) => Boolean(char) && /[A-Za-z]/.test(char);
const isTagNameChar = (char) => Boolean(char) && /[A-Za-z0-9:_-]/.test(char);

function elementNode(tag, attrs = {}) {
  return { type: 'element', tag, attrs, children: [] };
}

function textNode(text) {
  return { type: 'text', text };
}

function parseAttributes(source, start) {
  const attrs = {};
  let i = start;
  const length = source.length;
  while (i < length) {
    while (i < length && /\s/.test(source[i])) i += 1;
    if (i >= length) break;
    if (source[i] === '>') return { attrs, end: i + 1, selfClosing: false };
    if (source[i] === '/' && source[i + 1] === '>') return { attrs, end: i + 2, selfClosing: true };
    if (source[i] === '/') { i += 1; continue; }
    let nameStart = i;
    while (i < length && !/[\s=/>]/.test(source[i])) i += 1;
    const name = source.slice(nameStart, i).toLowerCase();
    if (!name) { i += 1; continue; }
    while (i < length && /\s/.test(source[i])) i += 1;
    let value = '';
    if (source[i] === '=') {
      i += 1;
      while (i < length && /\s/.test(source[i])) i += 1;
      if (source[i] === '"' || source[i] === "'") {
        const quote = source[i];
        i += 1;
        const valueStart = i;
        while (i < length && source[i] !== quote) i += 1;
        value = source.slice(valueStart, i);
        if (source[i] === quote) i += 1;
      } else {
        const valueStart = i;
        while (i < length && !/[\s>]/.test(source[i])) i += 1;
        value = source.slice(valueStart, i);
      }
    }
    if (name && !(name in attrs)) attrs[name] = decodeEntities(value);
  }
  return { attrs, end: length, selfClosing: false };
}

/** Construit un arbre HTML simple. Le HTML est traité comme des données :
    aucun script n’est exécuté, les balises inconnues restent des conteneurs. */
export function parseHtml(source) {
  const html = String(source ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const root = elementNode('#root');
  const stack = [root];
  const length = html.length;
  let i = 0;

  const current = () => stack[stack.length - 1];
  const append = (node) => { current().children.push(node); };

  const popTo = (index) => { if (index >= 1) stack.length = index; };

  const autoClose = (tag) => {
    if (P_CLOSERS.has(tag) && current().tag === 'p') popTo(stack.length - 1);
    if (tag === 'li' || tag === 'dt' || tag === 'dd') {
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        const open = stack[k].tag;
        if (open === 'ul' || open === 'ol' || open === 'dl') break;
        if (open === tag) { popTo(k); break; }
      }
    }
    if (tag === 'tr') {
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        const open = stack[k].tag;
        if (open === 'table') break;
        if (open === 'tr') { popTo(k); break; }
      }
    }
    if (tag === 'td' || tag === 'th') {
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        const open = stack[k].tag;
        if (open === 'tr' || open === 'table') break;
        if (open === 'td' || open === 'th') { popTo(k); break; }
      }
    }
    if (tag === 'option' && current().tag === 'option') popTo(stack.length - 1);
  };

  while (i < length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      append(textNode(decodeEntities(html.slice(i))));
      break;
    }
    if (lt > i) append(textNode(decodeEntities(html.slice(i, lt))));
    i = lt;
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? length : end + 3;
      continue;
    }
    if (html.startsWith('<![CDATA[', i)) {
      const end = html.indexOf(']]>', i + 9);
      const contentEnd = end === -1 ? length : end;
      append(textNode(html.slice(i + 9, contentEnd)));
      i = end === -1 ? length : end + 3;
      continue;
    }
    if (html[i + 1] === '!' || html[i + 1] === '?') {
      const end = html.indexOf('>', i + 2);
      i = end === -1 ? length : end + 1;
      continue;
    }
    if (html[i + 1] === '/') {
      let j = i + 2;
      while (j < length && /\s/.test(html[j])) j += 1;
      const nameStart = j;
      while (j < length && isTagNameChar(html[j])) j += 1;
      const tag = html.slice(nameStart, j).toLowerCase();
      const end = html.indexOf('>', j);
      i = end === -1 ? length : end + 1;
      if (!tag || VOID_TAGS.has(tag)) continue;
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        if (stack[k].tag === tag) { popTo(k); break; }
      }
      continue;
    }
    if (!isTagNameStart(html[i + 1])) {
      append(textNode('<'));
      i += 1;
      continue;
    }
    let j = i + 1;
    const nameStart = j;
    while (j < length && isTagNameChar(html[j])) j += 1;
    const tag = html.slice(nameStart, j).toLowerCase();
    const { attrs, end, selfClosing } = parseAttributes(html, j);
    i = end;
    autoClose(tag);
    const node = elementNode(tag, attrs);
    append(node);
    if (VOID_TAGS.has(tag) || selfClosing) continue;
    if (RAW_TEXT_TAGS.has(tag)) {
      const closeRe = new RegExp(`</\\s*${tag}\\s*>`, 'ig');
      closeRe.lastIndex = i;
      const match = closeRe.exec(html);
      const contentEnd = match ? match.index : length;
      const raw = html.slice(i, contentEnd);
      if (raw) node.children.push(textNode(tag === 'textarea' || tag === 'title' ? decodeEntities(raw) : raw));
      i = match ? match.index + match[0].length : length;
      continue;
    }
    stack.push(node);
    if (stack.length > 800) {
      /* Profondeur anormale : on rattache la suite au dernier parent sûr. */
      stack.length = 400;
    }
  }
  return root;
}

/* ==========================================================================
   HTML → texte
   ========================================================================== */

const isHiddenElement = (node) => {
  if (!node || node.type !== 'element') return false;
  const attrs = node.attrs || {};
  if ('hidden' in attrs) return true;
  if (String(attrs['aria-hidden'] || '').toLowerCase() === 'true') return true;
  const style = String(attrs.style || '');
  return /\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style);
};

function rawTextContent(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  if (node.type !== 'element') return '';
  if (HTML_SKIP.has(node.tag) && node.tag !== 'textarea') return '';
  if (isHiddenElement(node)) return '';
  if (node.tag === 'br') return '\n';
  return node.children.map(rawTextContent).join('');
}

function htmlToTextFromTree(root) {
  const preBlocks = [];
  let out = '';
  const listStack = [];

  const emit = (text) => { out += text; };

  const normalizeText = (text) => collapseSpaces(text);

  function walk(node, pre = false) {
    if (node.type === 'text') {
      emit(pre ? node.text : normalizeText(node.text));
      return;
    }
    if (node.type !== 'element') return;
    const { tag } = node;
    if (HTML_SKIP.has(tag) || isHiddenElement(node)) {
      if (tag === 'textarea') emit(normalizeText(rawTextContent(node)));
      return;
    }
    if (tag === 'br') { emit('\n'); return; }
    if (tag === 'img') {
      const src = node.attrs.src ? safeUrl(node.attrs.src, { image: true }) : '';
      const alt = node.attrs.alt ? normalizeText(node.attrs.alt) : '';
      if (alt && (!node.attrs.src || src)) emit(alt);
      return;
    }
    if (tag === 'hr') { emit('\n\n'); return; }
    if (tag === 'pre') {
      const content = rawTextContent(node).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      const token = `\u0000PRE${preBlocks.length}\u0000`;
      preBlocks.push(content);
      emit(`\n\n${token}\n\n`);
      return;
    }
    if (tag === 'table') {
      emit('\n\n');
      walkTable(node);
      emit('\n\n');
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      listStack.push({ ordered: tag === 'ol', index: Number(node.attrs.start) || 1, depth: listStack.length });
      emit('\n');
      for (const child of node.children) walk(child, pre);
      listStack.pop();
      emit('\n');
      return;
    }
    if (tag === 'li') {
      const context = listStack[listStack.length - 1];
      const indent = '  '.repeat(Math.max(0, (context?.depth ?? 0) - 0));
      if (out && !out.endsWith('\n')) emit('\n');
      if (context) {
        const marker = context.ordered ? `${context.index}. ` : '- ';
        context.index += 1;
        emit(indent + marker);
      } else {
        emit('- ');
      }
      for (const child of node.children) walk(child, pre);
      if (!out.endsWith('\n')) emit('\n');
      return;
    }
    if (HTML_BLOCK_FOR_TEXT.has(tag)) {
      const double = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'table'].includes(tag);
      if (out && !out.endsWith('\n')) emit(double ? '\n\n' : '\n');
      else if (double && out.endsWith('\n') && !out.endsWith('\n\n')) emit('\n');
      for (const child of node.children) walk(child, pre);
      if (!out.endsWith('\n')) emit(double ? '\n\n' : '\n');
      else if (double && !out.endsWith('\n\n')) emit('\n');
      return;
    }
    for (const child of node.children) walk(child, pre);
  }

  function walkTable(table) {
    const rows = [];
    const collectRows = (node) => {
      for (const child of node.children || []) {
        if (child.type !== 'element') continue;
        if (child.tag === 'tr') rows.push(child);
        else if (child.tag !== 'table') collectRows(child);
      }
    };
    collectRows(table);
    const renderedRows = [];
    for (const row of rows) {
      const cells = [];
      for (const cell of row.children) {
        if (cell.type !== 'element' || !['td', 'th'].includes(cell.tag)) continue;
        let text = '';
        const previous = out;
        out = '';
        for (const child of cell.children) walk(child, false);
        text = out;
        out = previous;
        cells.push(text.replace(/\s+/g, ' ').trim());
      }
      if (cells.some(Boolean)) renderedRows.push(cells.join(' | '));
    }
    emit(renderedRows.join('\n'));
  }

  walk(root);

  let text = out
    .replace(/\u00A0/g, ' ')
    .split('\n')
    .map((line) => {
      const match = /^([ \t]*)([\s\S]*)$/.exec(line);
      const indent = match[1].replace(/\t/g, '  ');
      const body = match[2].replace(/[ \t]+/g, ' ').trim();
      return body ? indent + body : '';
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // Les blocs <pre> gardent leur mise en forme d’origine.
  text = text.replace(/\u0000PRE(\d+)\u0000/g, (_, index) => preBlocks[Number(index)] ?? '');
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
}

export function htmlToText(html) {
  return htmlToTextFromTree(parseHtml(html));
}

/* ==========================================================================
   HTML → Markdown
   ========================================================================== */

const MD_SKIP = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'meta', 'link', 'base', 'param', 'source', 'track', 'input', 'select', 'option', 'optgroup', 'map', 'area',
  'audio', 'video',
]);
const MD_BLOCK = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr',
  ...HTML_BLOCK_CONTAINERS,
]);

const escapeMd = (text) => String(text ?? '')
  .replace(/([\\`*_[\]<>#])/g, '\\$1')
  .replace(/^(\s*)([-+])(\s)/, '$1\\$2$3')
  .replace(/^(\s*)(\d+)([.)])(\s)/, '$1$2\\$3$4');

function safeUrl(raw, { image = false } = {}) {
  let url = String(raw ?? '').trim();
  if (!url) return '';
  // Retire les caractères de contrôle et les espaces injectés dans le schéma.
  url = url.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ');
  const compact = url.replace(/\s+/g, '').toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (scheme) {
    const name = scheme[1];
    if (name === 'http' || name === 'https' || name === 'mailto' || name === 'tel') {
      /* autorisé */
    } else if (image && name === 'data') {
      if (!/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml);/i.test(compact)) return '';
    } else {
      return '';
    }
  } else if (compact.startsWith('//')) {
    return '';
  }
  url = url.replace(/[\s()<>]/g, (char) => {
    if (char === ' ') return '%20';
    if (char === '(') return '%28';
    if (char === ')') return '%29';
    if (char === '<') return '%3C';
    if (char === '>') return '%3E';
    return '';
  });
  return url;
}

function wrapDelimiter(content, open, close = open) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(String(content ?? ''));
  const [, lead, body, trail] = match;
  if (!body.trim()) return `${lead}${body}${trail}`;
  return `${lead}${open}${body}${close}${trail}`;
}

function codeSpan(raw) {
  let text = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (!text) return '';
  let longest = 0;
  for (const run of text.match(/`+/g) || []) longest = Math.max(longest, run.length);
  const ticks = '`'.repeat(longest + 1);
  const pad = /^`|`$|^\s|\s$/.test(text) ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

function mdInlineChildren(node, ctx) {
  return (node.children || []).map((child) => mdInline(child, ctx)).join('');
}

function mdInline(node, ctx = {}) {
  if (!node) return '';
  if (node.type === 'text') return escapeMd(collapseSpaces(node.text));
  if (node.type !== 'element') return '';
  const { tag } = node;
  if (MD_SKIP.has(tag) || isHiddenElement(node)) return '';
  if (tag === 'br') return '\\\n';
  if (tag === 'strong' || tag === 'b') return wrapDelimiter(mdInlineChildren(node, ctx), '**');
  if (tag === 'em' || tag === 'i') return wrapDelimiter(mdInlineChildren(node, ctx), '*');
  if (tag === 'del' || tag === 's' || tag === 'strike') return wrapDelimiter(mdInlineChildren(node, ctx), '~~');
  if (tag === 'code') return codeSpan(rawTextContent(node));
  if (tag === 'pre') return codeSpan(rawTextContent(node));
  if (tag === 'img') {
    const src = safeUrl(node.attrs.src, { image: true });
    if (!src) return '';
    const alt = String(node.attrs.alt || '').replace(/[\r\n]+/g, ' ').replace(/[\]]/g, '\\]');
    return `![${alt}](${src})`;
  }
  if (tag === 'a') {
    const content = mdInlineChildren(node, { ...ctx, inLink: true });
    if (ctx.inLink) return content;
    const href = safeUrl(node.attrs.href);
    if (!href) return content;
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
    const body = match[2].trim() ? match[2] : escapeMd(href);
    const title = node.attrs.title ? ` "${String(node.attrs.title).replace(/[\r\n"]+/g, ' ').trim()}"` : '';
    return `${match[1]}[${body}](${href}${title})${match[3]}`;
  }
  if (tag === 'ul' || tag === 'ol' || tag === 'table' || tag === 'hr') return '';
  if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'blockquote'
    || tag === 'li' || tag === 'dd' || tag === 'dt' || tag === 'figure' || tag === 'figcaption') {
    // Dans un contexte en ligne (contenu de lien, cellule, élément de liste), on garde le texte.
    const inner = mdInlineChildren(node, ctx);
    return inner;
  }
  return mdInlineChildren(node, ctx);
}

function renderListMd(node, depth = 0, ctx = {}) {
  const ordered = node.tag === 'ol';
  let counter = Number(node.attrs.start) || 1;
  const lines = [];
  const items = (node.children || []).filter((child) => child.type === 'element' && child.tag === 'li');
  for (const li of items) {
    const nestedLists = [];
    const otherChildren = [];
    for (const child of li.children || []) {
      if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) nestedLists.push(child);
      else otherChildren.push(child);
    }
    let content = otherChildren.map((child, index) => {
      const rendered = mdInline(child, ctx);
      const isBlock = child.type === 'element' && MD_BLOCK.has(child.tag);
      return isBlock && index > 0 ? ` ${rendered}` : rendered;
    }).join('');
    content = content.replace(/\\\n/g, ' ').replace(/\s+/g, ' ').trim();
    const marker = ordered ? `${counter}. ` : '- ';
    counter += 1;
    lines.push(`${'  '.repeat(depth)}${marker}${content}`);
    for (const nested of nestedLists) lines.push(...renderListMd(nested, depth + 1, ctx));
  }
  return lines;
}

function renderTableMd(table, ctx) {
  const rows = [];
  const collectRows = (node) => {
    for (const child of node.children || []) {
      if (child.type !== 'element') continue;
      if (child.tag === 'tr') rows.push(child);
      else if (child.tag !== 'table') collectRows(child);
    }
  };
  collectRows(table);
  if (!rows.length) return '';
  let rendered = rows.map((row) => {
    const cells = [];
    for (const cell of row.children || []) {
      if (cell.type !== 'element' || !['td', 'th'].includes(cell.tag)) continue;
      let text = mdInlineChildren(cell, { ...ctx, inTable: true });
      text = text.replace(/\\\n/g, ' ').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
      cells.push(text);
    }
    return cells;
  }).filter((cells) => cells.length > 0);
  if (!rendered.length) return '';
  const width = Math.max(1, ...rendered.map((cells) => cells.length));
  rendered = rendered.map((cells) => {
    const copy = cells.slice();
    while (copy.length < width) copy.push('');
    return copy;
  });
  const header = rendered[0];
  const separator = header.map(() => '---');
  const body = rendered.slice(1);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map((cells) => `| ${cells.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function codeBlockMd(node) {
  const codeEl = (node.children || []).find((child) => child.type === 'element' && child.tag === 'code');
  const raw = rawTextContent(node).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  let language = '';
  const classSource = String((codeEl || node).attrs?.class || '');
  const languageMatch = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+-]+)/.exec(classSource);
  if (languageMatch) language = languageMatch[1];
  let longest = 0;
  for (const run of raw.match(/`+/g) || []) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `\n\n${fence}${language}\n${raw}\n${fence}\n\n`;
}

function mdBlocks(nodes, ctx = {}) {
  return (nodes || []).map((node) => mdBlock(node, ctx)).join('');
}

function blockquoteMd(node, ctx) {
  const inner = mdBlocks(node.children, ctx).trim();
  if (!inner) return '';
  const quoted = inner.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');
  return `\n\n${quoted}\n\n`;
}

function mdBlock(node, ctx = {}) {
  if (!node) return '';
  if (node.type === 'text') return escapeMd(collapseSpaces(node.text));
  if (node.type !== 'element') return '';
  const { tag } = node;
  if (MD_SKIP.has(tag) || isHiddenElement(node)) return '';
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const heading = mdInlineChildren(node, ctx).replace(/\s+/g, ' ').trim();
    return heading ? `\n\n${'#'.repeat(level)} ${heading}\n\n` : '';
  }
  if (tag === 'p') {
    const inner = mdInlineChildren(node, ctx).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  if (tag === 'ul' || tag === 'ol') return `\n\n${renderListMd(node, 0, ctx).join('\n')}\n\n`;
  if (tag === 'li') {
    const wrapper = elementNode('ul');
    wrapper.children = [node];
    return `\n\n${renderListMd(wrapper, 0, ctx).join('\n')}\n\n`;
  }
  if (tag === 'blockquote') return blockquoteMd(node, ctx);
  if (tag === 'pre') return codeBlockMd(node);
  if (tag === 'table') {
    const table = renderTableMd(node, ctx);
    return table ? `\n\n${table}\n\n` : '';
  }
  if (tag === 'hr') return '\n\n---\n\n';
  if (tag === 'br') return '\\\n';
  if (tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i' || tag === 'del' || tag === 's'
    || tag === 'strike' || tag === 'code' || tag === 'a' || tag === 'img' || tag === 'span') {
    return mdInline(node, ctx);
  }
  if (HTML_BLOCK_CONTAINERS.has(tag) || tag === 'html') {
    if (tag === 'dt') return `\n\n${wrapDelimiter(mdInlineChildren(node, ctx), '**')}\n\n`;
    const inner = mdBlocks(node.children, ctx);
    return inner ? `\n${inner}\n` : '';
  }
  // Balises inconnues ou en ligne : on conserve leur contenu.
  return mdInline(node, ctx);
}

function cleanupMarkdown(input) {
  const lines = String(input ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;
  let afterFence = false;

  for (const rawLine of lines) {
    if (inFence) {
      out.push(rawLine);
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(rawLine);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLength) {
        inFence = false;
        afterFence = true;
      }
      continue;
    }
    const fence = /^\s*(`{3,}|~{3,})/.exec(rawLine);
    if (fence) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      inFence = true;
      fenceChar = fence[1][0];
      fenceLength = fence[1].length;
      afterFence = false;
      out.push(rawLine.replace(/[ \t]+$/, ''));
      continue;
    }
    const withoutTrail = rawLine.replace(/[ \t]+$/, '');
    if (!withoutTrail.trim()) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      afterFence = false;
      continue;
    }
    if (afterFence) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      afterFence = false;
    }
    out.push(withoutTrail);
  }
  while (out.length && out[0] === '') out.shift();
  while (out.length && out[out.length - 1] === '') out.pop();
  return `${out.join('\n')}\n`;
}

export function htmlToMarkdown(html) {
  const tree = parseHtml(html);
  return cleanupMarkdown(mdBlocks(tree.children));
}

/* ==========================================================================
   TXT → HTML
   ========================================================================== */

export function textToHtml(text, title = 'Document') {
  const source = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!source.trim()) throw new ConversionError('Le fichier texte est vide : aucun contenu à convertir.');
  const paragraphs = [];
  let current = [];
  const flush = () => {
    if (!current.length) return;
    paragraphs.push(`<p>${current.map((line) => escapeHtml(line)).join('<br>')}</p>`);
    current = [];
  };
  for (const line of source.split('\n')) {
    if (!line.trim()) flush();
    else current.push(line);
  }
  flush();
  const safeTitle = escapeHtml(title || 'Document');
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="generator" content="Boussole">
  <title>${safeTitle}</title>
  <style>
    :root { color-scheme: light; }
    body { margin: 0 auto; padding: 40px 22px; max-width: 820px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; line-height: 1.65; color: #1a1a1a; background: #fff; }
    h1 { font-size: 26px; line-height: 1.2; margin: 0 0 28px; padding-bottom: 12px; border-bottom: 2px solid #1a1a1a; }
    p { margin: 0 0 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
  </style>
</head>
<body>
  <h1>${safeTitle}</h1>
  ${paragraphs.join('\n  ')}
</body>
</html>
`;
}

/* ==========================================================================
   CSS → SCSS (validation de structure + mise en forme légère)
   ========================================================================== */

function lineColumnAt(source, index) {
  let line = 1;
  let column = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === '\n') { line += 1; column = 1; } else column += 1;
  }
  return { line, column };
}

function cssError(source, index, message) {
  const { line, column } = lineColumnAt(source, index);
  throw new ConversionError(`CSS invalide (ligne ${line}, colonne ${column}) : ${message}`);
}

export function cssToScss(input) {
  const source = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!source.trim()) throw new ConversionError('La feuille CSS est vide.');
  const stack = [];
  const pairs = { '}': '{', ')': '(', ']': '[' };
  const labels = { '{': 'accolade {', '}': 'accolade }', '(': 'parenthèse (', ')': 'parenthèse )', '[': 'crochet [', ']': 'crochet ]' };
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (char === '"' || char === "'") {
      const quote = char;
      const start = i;
      i += 1;
      let closed = false;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) { closed = true; i += 1; break; }
        if (source[i] === '\n' && quote !== '`') cssError(source, i, 'chaîne de caractères non fermée.');
        i += 1;
      }
      if (!closed) cssError(source, start, `chaîne de caractères non fermée (${quote}).`);
      continue;
    }
    if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end === -1) cssError(source, i, 'commentaire /* … */ non fermé.');
      i = end + 2;
      continue;
    }
    if (char === '/' && source[i + 1] === '/' && !(stack.length && stack[stack.length - 1].char === '(')) {
      const end = source.indexOf('\n', i + 2);
      i = end === -1 ? source.length : end;
      continue;
    }
    if (char === '\\') { i += 2; continue; }
    if (char === '{' || char === '(' || char === '[') {
      stack.push({ char, index: i });
      i += 1;
      continue;
    }
    if (char === '}' || char === ')' || char === ']') {
      const top = stack.pop();
      if (!top || top.char !== pairs[char]) {
        cssError(source, i, `fermeture inattendue « ${char} » (${labels[char]}).`);
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  if (stack.length) {
    const top = stack[stack.length - 1];
    cssError(source, top.index, `${labels[top.char]} non fermée.`);
  }

  // CSS est un sous-ensemble valide de SCSS : on garde le code et les
  // commentaires (y compris //), en retirant seulement les lignes vides en trop.
  const lines = source.split('\n').map((line) => line.replace(/[ \t]+$/, ''));
  const cleaned = [];
  let blank = 0;
  for (const line of lines) {
    if (!line.trim()) {
      blank += 1;
      if (blank <= 1 && cleaned.length) cleaned.push('');
    } else {
      blank = 0;
      cleaned.push(line);
    }
  }
  while (cleaned.length && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return `${cleaned.join('\n')}\n`;
}

/* ==========================================================================
   XML : analyse stricte, formatage et minification
   ========================================================================== */

const XML_NAME_START = /[A-Za-z_:\u00C0-\uFFFF]/;
const XML_NAME_CHAR = /[A-Za-z0-9_.:\-\u00B7\u00C0-\uFFFF]/;

function xmlError(source, index, message) {
  const { line, column } = lineColumnAt(source, index);
  throw new ConversionError(`XML invalide (ligne ${line}, colonne ${column}) : ${message}`);
}

function validateXmlEntities(source, raw, baseIndex, where) {
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] !== '&') continue;
    const match = /^&(?:#[0-9]+|#x[0-9a-fA-F]+|[A-Za-z_][A-Za-z0-9_.:-]*);/.exec(raw.slice(i));
    if (!match) {
      const label = where === 'attr' ? 'valeur d’attribut' : 'texte';
      xmlError(source, baseIndex + i, `référence d’entité invalide dans le ${label} (écrivez &amp; pour un « & »).`);
    }
    if (match[0].startsWith('&#')) {
      const body = match[0].slice(2, -1);
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code === 0 || code > 0x10ffff) {
        xmlError(source, baseIndex + i, `référence de caractère invalide « ${match[0]} ».`);
      }
    }
    i += match[0].length - 1;
  }
}

function readXmlName(source, start, what = 'nom') {
  let i = start;
  if (!XML_NAME_START.test(source[i] || '')) return null;
  i += 1;
  while (i < source.length && XML_NAME_CHAR.test(source[i])) i += 1;
  return { name: source.slice(start, i), end: i };
}

function scanDoctype(source, start) {
  let i = start + 9; // après <!DOCTYPE
  let quote = '';
  let brackets = 0;
  while (i < source.length) {
    const char = source[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '[') {
      brackets += 1;
    } else if (char === ']') {
      brackets = Math.max(0, brackets - 1);
    } else if (char === '>' && brackets === 0) {
      return i + 1;
    }
    i += 1;
  }
  xmlError(source, start, 'déclaration DOCTYPE non fermée.');
  return source.length;
}

/**
 * Analyse un document XML et renvoie un arbre en conservant les nœuds
 * (déclaration, commentaires, CDATA, instructions, texte brut).
 */
export function parseXml(input) {
  let source = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!source.trim()) throw new ConversionError('Le document XML est vide.');
  if (source.includes('\u0000')) xmlError(source, source.indexOf('\u0000'), 'caractère nul interdit dans un document XML.');

  const tokens = [];
  const stack = [];
  let rootState = 'before';
  let doctypeSeen = false;
  let seenAnyToken = false;
  let i = 0;

  while (i < source.length) {
    if (source[i] === '<') {
      if (source.startsWith('<!--', i)) {
        const end = source.indexOf('-->', i + 4);
        if (end === -1) xmlError(source, i, 'commentaire <!-- … --> non fermé.');
        const raw = source.slice(i, end + 3);
        if (raw.slice(4, -3).includes('--')) xmlError(source, i, 'un commentaire XML ne peut pas contenir « -- ».');
        tokens.push({ type: 'comment', raw });
        i = end + 3;
        seenAnyToken = true;
        continue;
      }
      if (source.startsWith('<![CDATA[', i)) {
        if (!stack.length) xmlError(source, i, 'section CDATA en dehors de l’élément racine.');
        const end = source.indexOf(']]>', i + 9);
        if (end === -1) xmlError(source, i, 'section CDATA non fermée.');
        const raw = source.slice(i, end + 3);
        tokens.push({ type: 'cdata', raw, text: source.slice(i + 9, end) });
        i = end + 3;
        continue;
      }
      if (/^<!DOCTYPE\b/i.test(source.slice(i, i + 10))) {
        if (stack.length) xmlError(source, i, 'la déclaration DOCTYPE doit être placée avant l’élément racine.');
        if (rootState !== 'before') xmlError(source, i, 'la déclaration DOCTYPE doit précéder l’élément racine.');
        if (doctypeSeen) xmlError(source, i, 'un seul DOCTYPE est autorisé.');
        const end = scanDoctype(source, i);
        const raw = source.slice(i, end);
        doctypeSeen = true;
        tokens.push({ type: 'doctype', raw });
        i = end;
        seenAnyToken = true;
        continue;
      }
      if (source.startsWith('<?', i)) {
        const end = source.indexOf('?>', i + 2);
        if (end === -1) xmlError(source, i, 'instruction de traitement <? … ?> non fermée.');
        const raw = source.slice(i, end + 2);
        const target = (raw.slice(2).trim().match(/^([^\s?]+)/) || [])[1] || '';
        if (!target) xmlError(source, i, 'instruction de traitement sans nom de cible.');
        if (target.toLowerCase() === 'xml') {
          if (seenAnyToken || i !== 0) xmlError(source, i, 'la déclaration XML doit être tout au début du fichier.');
          tokens.push({ type: 'decl', raw, target });
        } else {
          tokens.push({ type: 'pi', raw, target });
        }
        i = end + 2;
        seenAnyToken = true;
        continue;
      }
      if (source.startsWith('</', i)) {
        const start = i;
        const parsed = readXmlName(source, i + 2);
        if (!parsed) xmlError(source, i, 'balise fermante mal formée.');
        let j = parsed.end;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        if (source[j] !== '>') xmlError(source, i, 'balise fermante mal formée (caractère inattendu avant « > »).');
        const name = parsed.name;
        if (!stack.length) xmlError(source, start, `balise fermante </${name}> sans balise ouvrante correspondante.`);
        const open = stack[stack.length - 1];
        if (open.name !== name) {
          xmlError(source, start, `balise fermante </${name}> inattendue : la balise ouvrante <${open.name}> (ligne ${open.line}) n’est pas fermée.`);
        }
        stack.pop();
        tokens.push({ type: 'end', name });
        if (!stack.length) rootState = 'after';
        i = j + 1;
        continue;
      }
      // Balise ouvrante
      const start = i;
      const parsed = readXmlName(source, i + 1);
      if (!parsed) xmlError(source, i, 'caractère « < » inattendu (une balise doit commencer par une lettre, « _ » ou « : »).');
      const name = parsed.name;
      let j = parsed.end;
      const attrs = [];
      const seenAttrs = new Set();
      let selfClosing = false;
      while (j < source.length) {
        let hadSpace = false;
        while (j < source.length && /\s/.test(source[j])) { j += 1; hadSpace = true; }
        if (source[j] === '>') { j += 1; break; }
        if (source[j] === '/' && source[j + 1] === '>') { selfClosing = true; j += 2; break; }
        if (j >= source.length) xmlError(source, start, `balise <${name}> non fermée.`);
        if (!hadSpace && attrs.length) xmlError(source, j, 'un espace est requis entre deux attributs.');
        const attr = readXmlName(source, j);
        if (!attr) xmlError(source, j, `attribut mal formé dans la balise <${name}>.`);
        if (seenAttrs.has(attr.name)) xmlError(source, j, `attribut « ${attr.name} » en double dans <${name}>.`);
        seenAttrs.add(attr.name);
        j = attr.end;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        if (source[j] !== '=') xmlError(source, j, `l’attribut « ${attr.name} » doit avoir une valeur (« = » manquant).`);
        j += 1;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        const quote = source[j];
        if (quote !== '"' && quote !== "'") xmlError(source, j, `la valeur de l’attribut « ${attr.name} » doit être entre guillemets.`);
        const valueStart = j + 1;
        const valueEnd = source.indexOf(quote, valueStart);
        if (valueEnd === -1) xmlError(source, j, `guillemet non fermé pour l’attribut « ${attr.name} ».`);
        const value = source.slice(valueStart, valueEnd);
        if (value.includes('<')) xmlError(source, valueStart + value.indexOf('<'), 'le caractère « < » est interdit dans une valeur d’attribut.');
        validateXmlEntities(source, value, valueStart, 'attr');
        attrs.push({ name: attr.name, quote, value });
        j = valueEnd + 1;
      }
      if (j > source.length) j = source.length;
      if (!stack.length) {
        if (rootState === 'after') xmlError(source, start, 'plusieurs éléments racine : un document XML n’en autorise qu’un seul.');
        rootState = selfClosing ? 'after' : 'inside';
      }
      const { line, column } = lineColumnAt(source, start);
      const node = { type: 'element', name, attrs, selfClosing, children: [], pos: start, line, column };
      tokens.push(node);
      if (!selfClosing) stack.push(node);
      i = j;
      seenAnyToken = true;
      continue;
    }

    // Texte entre deux balises
    const nextLt = source.indexOf('<', i);
    const end = nextLt === -1 ? source.length : nextLt;
    const raw = source.slice(i, end);
    if (raw.includes(']]>')) xmlError(source, i + raw.indexOf(']]>'), 'la séquence « ]]> » est interdite dans un texte XML (utilisez &gt;).');
    validateXmlEntities(source, raw, i, 'text');
    if (!stack.length) {
      if (raw.trim()) xmlError(source, i + raw.search(/\S/), 'texte en dehors de l’élément racine.');
    } else {
      tokens.push({ type: 'text', raw });
    }
    i = end;
  }

  if (stack.length) {
    const open = stack[stack.length - 1];
    xmlError(source, open.pos, `balise <${open.name}> non fermée (ouverte ligne ${open.line}, colonne ${open.column}).`);
  }
  if (rootState === 'before') xmlError(source, source.length, 'aucun élément racine trouvé.');
  return { root: rootNodesRoot(tokens), source, rootElement: tokens.find((token) => token.type === 'element') };
}

/* Construit un arbre racine à partir des nœuds déjà rattachés par parseXml.
   (Les nœuds de premier niveau sont retrouvés dans les enfants ajoutés au
   parent courant : on reconstitue ici la liste ordonnée des enfants racine.) */
function rootNodesRoot(tokens) {
  // parseXml conserve les enfants de chaque élément, mais pas encore un
  // conteneur racine unique : on le reconstruit à partir des tokens.
  const root = { type: 'root', children: [] };
  const stack = [root];
  for (const token of tokens) {
    if (token.type === 'element') {
      stack[stack.length - 1].children.push(token);
      if (!token.selfClosing) stack.push(token);
    } else if (token.type === 'end') {
      stack.pop();
    } else {
      stack[stack.length - 1].children.push(token);
    }
  }
  return root;
}

function updateXmlDeclarationEncoding(raw) {
  return raw.replace(/(\bencoding\s*=\s*)(["'])([^"']*)\2/i, '$1$2UTF-8$2');
}

function serializeStartTag(node, selfClosing = false) {
  let out = `<${node.name}`;
  for (const attr of node.attrs || []) {
    const quote = attr.quote === "'" ? "'" : '"';
    let value = attr.value;
    if (quote === '"' && value.includes('"')) value = value.replace(/"/g, '&quot;');
    if (quote === "'" && value.includes("'")) value = value.replace(/'/g, '&apos;');
    out += ` ${attr.name}=${quote}${value}${quote}`;
  }
  out += selfClosing ? '/>' : '>';
  return out;
}

function isWhitespaceOnlyText(node) {
  return node && node.type === 'text' && !/\S/.test(node.raw);
}

function hasElementChildren(node) {
  return (node.children || []).some((child) => child.type !== 'text');
}

/** Sérialise un élément en ligne sans ajouter d’espaces (contenu mixte). */
function serializeInline(node) {
  if (node.type === 'text') return node.raw;
  if (node.type === 'cdata') return node.raw;
  if (node.type === 'comment') return node.raw;
  if (node.type === 'pi') return node.raw;
  if (node.type !== 'element') return '';
  if (node.selfClosing) return serializeStartTag(node, true);
  return `${serializeStartTag(node, false)}${(node.children || []).map(serializeInline).join('')}</${node.name}>`;
}

function formatElement(node, depth, unit) {
  const indent = unit.repeat(depth);
  if (node.selfClosing) return `${indent}${serializeStartTag(node, true)}`;
  const open = serializeStartTag(node, false);
  const children = node.children || [];
  if (!children.length) return `${indent}${open}</${node.name}>`;

  const structural = children.filter((child) => !isWhitespaceOnlyText(child));
  const elementOnly = structural.length > 0 && children.every((child) => (
    child.type === 'element' || child.type === 'comment' || child.type === 'pi' || isWhitespaceOnlyText(child)
  ));

  if (elementOnly) {
    const lines = [`${indent}${open}`];
    for (const child of children) {
      if (isWhitespaceOnlyText(child)) continue;
      if (child.type === 'element') lines.push(formatElement(child, depth + 1, unit));
      else if (child.type === 'comment' || child.type === 'pi') {
        lines.push(`${unit.repeat(depth + 1)}${child.raw.trim()}`);
      }
    }
    lines.push(`${indent}</${node.name}>`);
    return lines.join('\n');
  }

  // Contenu texte, CDATA ou mixte : les espaces sont significatifs et conservés.
  return `${indent}${open}${children.map(serializeInline).join('')}</${node.name}>`;
}

/** Formate un document XML bien formé (indentation, sans changer le sens). */
export function formatXml(input, { indent = '2' } = {}) {
  const { root } = parseXml(input);
  const unit = indent === 'tab' ? '\t' : indent === '4' ? '    ' : '  ';
  const lines = [];
  for (const node of root.children) {
    if (node.type === 'text') {
      if (isWhitespaceOnlyText(node)) continue;
      lines.push(node.raw.trim());
    } else if (node.type === 'element') {
      lines.push(formatElement(node, 0, unit));
    } else if (node.type === 'decl') {
      lines.push(updateXmlDeclarationEncoding(node.raw.trim()));
    } else if (node.type === 'comment' || node.type === 'doctype' || node.type === 'pi') {
      lines.push(node.raw.trim());
    } else if (node.type === 'cdata') {
      lines.push(node.raw);
    }
  }
  if (!lines.length) throw new ConversionError('Le document XML est vide.');
  return `${lines.join('\n')}\n`;
}

function minifyElement(node) {
  if (node.selfClosing) return serializeStartTag(node, true);
  const children = node.children || [];
  if (!children.length) return serializeStartTag(node, true);
  const hasElement = children.some((child) => child.type === 'element');
  const hasCdata = children.some((child) => child.type === 'cdata');
  const hasNonWhitespaceText = children.some((child) => child.type === 'text' && /\S/.test(child.raw));
  const hasAnyText = children.some((child) => child.type === 'text' && child.raw.length > 0);

  // Texte réel, CDATA, contenu mixte, ou élément contenant uniquement des
  // espaces : ces espaces sont significatifs et doivent être conservés.
  if (hasCdata || hasNonWhitespaceText || (!hasElement && hasAnyText)) {
    const inner = children.map((child) => {
      if (child.type === 'comment' || child.type === 'pi') return '';
      if (child.type === 'element') return minifyElement(child);
      return serializeInline(child);
    }).join('');
    return `${serializeStartTag(node, false)}${inner}</${node.name}>`;
  }

  // Contenu composé d’éléments (et éventuellement d’espaces de mise en
  // forme, commentaires ou instructions) : on retire tout le superflu.
  const inner = children
    .filter((child) => child.type === 'element')
    .map(minifyElement)
    .join('');
  if (!inner) return serializeStartTag(node, true);
  return `${serializeStartTag(node, false)}${inner}</${node.name}>`;
}

/** Minifie un document XML : retire commentaires, instructions et espaces entre balises. */
export function minifyXml(input) {
  const { root } = parseXml(input);
  const parts = [];
  for (const node of root.children) {
    if (node.type === 'text') continue;
    if (node.type === 'comment') continue;
    if (node.type === 'pi') continue;
    if (node.type === 'decl') parts.push(updateXmlDeclarationEncoding(node.raw.trim()));
    else if (node.type === 'doctype') parts.push(node.raw.trim());
    else if (node.type === 'element') parts.push(minifyElement(node));
    else if (node.type === 'cdata') parts.push(node.raw);
  }
  const result = parts.join('');
  if (!result) throw new ConversionError('Le document XML est vide.');
  return result;
}

/* ==========================================================================
   Point d’entrée du moteur
   ========================================================================== */

export async function convertFormats(job = {}) {
  const { spec, file, bytes, options = {}, progress } = job;
  const report = (value) => { if (typeof progress === 'function') { try { progress(value); } catch { /* ignoré */ } } };
  report(0.1);
  if (!spec || !spec.op) throw new ConversionError('Convertisseur de texte inconnu.');
  const text = typeof job.text === 'string' ? job.text : decodeText(bytes);
  if (!text || !text.trim()) throw new ConversionError(`Le fichier « ${file?.name || 'sans nom'} » est vide : aucun contenu à convertir.`);

  const name = baseName(file?.name, 'document');
  let result = '';
  let ext = spec.to || 'txt';
  const warnings = [];

  switch (spec.op) {
    case 'html->txt': {
      result = htmlToText(text);
      if (!result) throw new ConversionError('Aucun texte lisible n’a été trouvé dans cette page HTML (scripts et styles retirés).');
      result = `${result}\n`;
      ext = 'txt';
      break;
    }
    case 'txt->html': {
      result = textToHtml(text, name);
      ext = 'html';
      break;
    }
    case 'html->md': {
      result = htmlToMarkdown(text);
      if (!result.trim()) throw new ConversionError('Aucun contenu convertible n’a été trouvé dans cette page HTML.');
      ext = 'md';
      break;
    }
    case 'css->scss': {
      result = cssToScss(text);
      ext = 'scss';
      break;
    }
    case 'xml->format': {
      result = formatXml(text, { indent: options.indent || '2' });
      ext = 'xml';
      break;
    }
    case 'xml->minify': {
      result = minifyXml(text);
      ext = 'xml';
      break;
    }
    default:
      throw new ConversionError(`Conversion de texte non prise en charge : ${spec.op}.`);
  }

  report(0.8);
  const resultBytes = encodeText(result);
  const out = output(`${name}.${ext}`, resultBytes, ext);
  report(1);
  return { outputs: [out], ...(warnings.length ? { warnings } : {}) };
}
