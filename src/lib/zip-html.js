/* ==========================================================================
   Boussole — conversion d’une archive ZIP de site Web en un seul fichier HTML.
   - CSS intégrés dans des balises <style> (avec @import locaux et url()).
   - Images et polices locales en data URI Base64 (limites de taille).
   - SVG locaux intégrés directement dans le HTML quand c’est possible.
   - Scripts classiques locaux intégrés ; modules ES signalés.
   - Rapport précis : ressources externes, fichiers manquants, ressources non
     intégrées, fonctions nécessitant un serveur.
   Le document est analysé avec DOMParser (inerte) : aucun script de l’archive
   n’est exécuté pendant la conversion.
   ========================================================================== */

import {
  LIMITS,
  ArchiveError,
  baseOf,
  dirOf,
  extOf,
  classifyRef,
  stripQueryHash,
  joinPath,
  lookupPath,
  resolveEntry,
  computeSiteRoot,
  detectMainCandidates,
  decodeText,
  detectHtmlCharset,
  detectCssCharset,
  bytesToBase64,
  escapeClosingTag,
  parseSrcset,
  formatSrcset,
  scriptKind,
  looksLikeModule,
  compareSizes,
  truncateText,
  FONT_MIME,
  FONT_EXTENSIONS,
  IMAGE_MIME,
} from './web-project.js';

export { compareSizes };

const MAX_INLINE_ASSET = LIMITS.maxInlineAsset;
const MAX_INLINED_TOTAL = LIMITS.maxInlinedTotal;

const CSS_IMPORT_RE = /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|"([^"]*)"|'([^']*)')\s*([^;]*);/gi;
const CSS_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi;

/* ------------------------------- Utilitaires ----------------------------- */

function commentRanges(css) {
  const ranges = [];
  const re = /\/\*[\s\S]*?\*\//g;
  let match;
  while ((match = re.exec(css))) ranges.push([match.index, match.index + match[0].length]);
  return ranges;
}

function isInRanges(ranges, index) {
  for (const [start, end] of ranges) {
    if (index >= start && index < end) return true;
    if (start > index) break;
  }
  return false;
}

function decodeCssEntry(entry) {
  return decodeText(entry.bytes, detectCssCharset(entry.bytes));
}

/** Minifie du CSS sans toucher aux chaînes ni aux espaces significatifs
    (calc(), media queries, sélecteurs avec espace). */
export function minifyCss(css) {
  const src = String(css ?? '');
  let out = '';
  let i = 0;
  let pendingSpace = false;
  let quote = '';
  const punct = new Set(['{', '}', ';', ',']);
  const flushSpace = (nextChar) => {
    if (!pendingSpace) return;
    pendingSpace = false;
    const prev = out.slice(-1);
    if (!out || punct.has(nextChar) || punct.has(prev)) return;
    out += ' ';
  };
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      flushSpace(ch);
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (/\s/.test(ch)) {
      pendingSpace = true;
      i += 1;
      continue;
    }
    flushSpace(ch);
    if (ch === '}' && out.endsWith(';')) out = out.slice(0, -1);
    out += ch;
    i += 1;
  }
  return out.trim();
}

/* --------------------------- Analyse des scripts ------------------------- */

const SERVER_PATTERNS = [
  [/\bfetch\s*\(/, 'api', 'Appel réseau fetch() détecté'],
  [/\bXMLHttpRequest\b/, 'xhr', 'Requête AJAX (XMLHttpRequest) détectée'],
  [/\baxios\s*[.(]/, 'api', 'Requête AJAX (axios) détectée'],
  [/\$\.ajax\s*\(|\bjQuery\.ajax\s*\(/, 'xhr', 'Requête AJAX (jQuery) détectée'],
  [/\bnew\s+WebSocket\s*\(/, 'ws', 'Connexion WebSocket détectée'],
  [/\bnew\s+EventSource\s*\(/, 'sse', 'Flux temps réel (EventSource) détecté'],
  [/\bnavigator\.serviceWorker\b/, 'sw', 'Service worker (PWA) détecté'],
  [/\bimport\s*\(/, 'dynamic-import', 'Import dynamique de module détecté'],
];

const MODULE_SPECIFIER_RE =
  /\bimport\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bexport\s+[^'";]*?\s+from\s+['"]([^'"]+)['"]/g;

/** Motifs nécessitant un serveur ou une API (analyse statique, sans exécution). */
export function detectServerPatterns(code) {
  const src = String(code ?? '');
  const found = [];
  for (const [re, kind, label] of SERVER_PATTERNS) {
    if (re.test(src)) found.push({ kind, label });
  }
  return found;
}

/** Spécificateurs importés par un script (imports statiques, dynamiques, exports). */
export function extractModuleSpecifiers(code) {
  const src = String(code ?? '');
  const specs = [];
  MODULE_SPECIFIER_RE.lastIndex = 0;
  let match;
  while ((match = MODULE_SPECIFIER_RE.exec(src))) {
    const spec = match[1] || match[2] || match[3];
    if (spec) specs.push(spec);
  }
  return [...new Set(specs)];
}

function scanScriptForServerNeeds(code, source, ctx, { isModule = false } = {}) {
  for (const item of detectServerPatterns(code)) {
    ctx.addServer(item.kind, `${item.label} dans ${source} : nécessite un serveur, une API ou une connexion.`, source);
  }
  const specs = extractModuleSpecifiers(code);
  for (const spec of specs) {
    if (/^(?:data|blob):/i.test(spec)) continue;
    if (/^(?:https?:)?\/\//i.test(spec)) {
      ctx.addExternal('script', spec, source);
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(spec)) {
      ctx.addSkipped(spec, 'script', 'import de module non pris en charge', source);
    } else if (!spec.startsWith('.') && !spec.startsWith('/')) {
      ctx.addSkipped(spec, 'script', 'dépendance de module (paquet) non intégrée', source);
    } else {
      ctx.addSkipped(spec, 'script', 'import de module non résolu dans un fichier unique', source);
    }
  }
  if (isModule && specs.length) {
    ctx.addServer('module', `Module ES avec import dans ${source} : nécessite un bundler ou un serveur.`, source);
  }
}

/* ------------------------------- Contexte -------------------------------- */

function createContext(archive, options, mainPath) {
  const siteRoot = computeSiteRoot(archive, mainPath);
  const externalMap = options.externalMap instanceof Map ? options.externalMap : new Map(Object.entries(options.externalMap || {}));
  const ctx = {
    archive,
    options,
    mainPath,
    siteRoot,
    externalMap,
    cache: new Map(),
    budgetUsed: 0,
    importStack: new Set(),
    stats: { css: 0, images: 0, svg: 0, fonts: 0, scripts: 0, sourceBytes: 0, removedPreloads: 0 },
    report: { external: [], missing: [], skipped: [], server: [], notes: [] },
    _seen: new Set(),
  };
  const pushUnique = (list, key, item) => {
    if (ctx._seen.has(key)) return;
    ctx._seen.add(key);
    list.push(item);
  };
  ctx.addExternal = (type, ref, where = '') => pushUnique(ctx.report.external, `ext|${type}|${ref}`, { type, ref: String(ref), where });
  ctx.addMissing = (ref, where = '') => pushUnique(ctx.report.missing, `miss|${ref}`, { ref: String(ref), where });
  ctx.addSkipped = (ref, type, reason, where = '') =>
    pushUnique(ctx.report.skipped, `skip|${type}|${ref}|${reason}`, { ref: String(ref), type, reason, where });
  ctx.addServer = (kind, detail, source = '') => pushUnique(ctx.report.server, `srv|${kind}|${detail}`, { kind, detail, source });
  ctx.addNote = (text) => pushUnique(ctx.report.notes, `note|${text}`, String(text));
  return ctx;
}

function integrateAsset(ctx, entry, category, where) {
  const cacheKey = `${category}:${entry.path}`;
  if (ctx.cache.has(cacheKey)) return ctx.cache.get(cacheKey);
  const ext = entry.ext;
  const mime = category === 'font' ? FONT_MIME[ext] : IMAGE_MIME[ext];
  if (!mime) {
    ctx.addSkipped(entry.path, category, 'format non pris en charge', where);
    ctx.cache.set(cacheKey, null);
    return null;
  }
  if (entry.bytes.length > MAX_INLINE_ASSET) {
    ctx.addSkipped(entry.path, category, `trop volumineux pour être intégré (limite ${Math.round(MAX_INLINE_ASSET / (1024 * 1024))} Mo)`, where);
    ctx.cache.set(cacheKey, null);
    return null;
  }
  if (ctx.budgetUsed + entry.bytes.length > MAX_INLINED_TOTAL) {
    ctx.addSkipped(entry.path, category, 'limite totale de ressources intégrées atteinte', where);
    ctx.cache.set(cacheKey, null);
    return null;
  }
  const uri = `data:${mime};base64,${bytesToBase64(entry.bytes)}`;
  ctx.budgetUsed += entry.bytes.length;
  ctx.stats.sourceBytes += entry.bytes.length;
  if (category === 'font') ctx.stats.fonts += 1;
  else ctx.stats.images += 1;
  ctx.cache.set(cacheKey, uri);
  return uri;
}

/* ---------------------------------- CSS ---------------------------------- */

/**
 * Intègre les @import locaux et les url() locaux d’une feuille de style.
 * Les ressources externes sont signalées et laissées telles quelles.
 */
export function processCss(cssText, baseDir, ctx, { where = 'CSS' } = {}) {
  let css = String(cssText ?? '');

  // 1. @import locaux (récursif, avec garde contre les cycles)
  let comments = commentRanges(css);
  css = css.replace(CSS_IMPORT_RE, (match, a, b, c, d, e, media, offset) => {
    if (isInRanges(comments, offset)) return match;
    const ref = String(a ?? b ?? c ?? d ?? e ?? '').trim();
    if (!ref) return match;
    const cls = classifyRef(ref);
    if (cls === 'ignore') return match;
    const res = resolveEntry(ref, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.ignored) return match;
    if (res.external) {
      ctx.addExternal('css', ref, where);
      return match;
    }
    if (!res.entry) {
      if (res.missing) ctx.addMissing(res.path, where);
      return match;
    }
    const entry = res.entry;
    if (ctx.importStack.has(entry.path)) {
      ctx.addSkipped(entry.path, 'css', 'import circulaire ignoré', where);
      return match;
    }
    if (entry.bytes.length > MAX_INLINE_ASSET) {
      ctx.addSkipped(entry.path, 'css', 'feuille de style trop volumineuse pour être intégrée', where);
      return match;
    }
    if (ctx.budgetUsed + entry.bytes.length > MAX_INLINED_TOTAL) {
      ctx.addSkipped(entry.path, 'css', 'limite totale de ressources intégrées atteinte', where);
      return match;
    }
    ctx.importStack.add(entry.path);
    const inner = processCss(decodeCssEntry(entry), dirOf(entry.path), ctx, { where: entry.path });
    ctx.importStack.delete(entry.path);
    ctx.budgetUsed += entry.bytes.length;
    ctx.stats.sourceBytes += entry.bytes.length;
    ctx.stats.css += 1;
    const condition = String(media || '').trim();
    if (condition && !/\b(?:layer|supports)\b|\(/i.test(condition)) return `@media ${condition} { ${inner} }`;
    if (condition) ctx.addNote(`@import avec condition avancée (${condition}) intégré sans sa condition depuis ${entry.path}.`);
    return inner;
  });

  // 2. url() : images, polices, SVG
  comments = commentRanges(css);
  css = css.replace(CSS_URL_RE, (match, a, b, c, offset) => {
    if (isInRanges(comments, offset)) return match;
    const ref = String(a ?? b ?? c ?? '').trim();
    if (!ref) return match;
    const cls = classifyRef(ref);
    if (cls === 'ignore') return match;
    const refExt = extOf(stripQueryHash(ref.replace(/\\/g, '/')));
    const refCategory = FONT_EXTENSIONS.has(refExt) || refExt === 'eot' ? 'font' : 'image';
    const res = resolveEntry(ref, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.ignored) return match;
    if (res.external) {
      ctx.addExternal(refCategory, ref, where);
      return match;
    }
    if (!res.entry) {
      if (res.missing) ctx.addMissing(res.path, where);
      return match;
    }
    const entry = res.entry;
    const isFont = FONT_EXTENSIONS.has(entry.ext) || entry.ext === 'eot' || Boolean(FONT_MIME[entry.ext]);
    if (isFont) {
      if (!ctx.options.fonts) {
        ctx.addSkipped(entry.path, 'font', 'intégration des polices désactivée', where);
        return match;
      }
      if (entry.ext === 'eot') {
        ctx.addSkipped(entry.path, 'font', 'format EOT non pris en charge', where);
        return match;
      }
      const uri = integrateAsset(ctx, entry, 'font', where);
      return uri ? `url("${uri}")` : match;
    }
    if (!ctx.options.images) {
      ctx.addSkipped(entry.path, 'image', 'intégration des images désactivée', where);
      return match;
    }
    const uri = integrateAsset(ctx, entry, 'image', where);
    return uri ? `url("${uri}")` : match;
  });

  if (ctx.options.compress) css = minifyCss(css);
  return css;
}

/* ---------------------------------- SVG ---------------------------------- */

function sanitizeSvgDocument(svgDoc) {
  let removed = 0;
  svgDoc.querySelectorAll('script, iframe, object, embed').forEach((node) => {
    node.remove();
    removed += 1;
  });
  svgDoc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        removed += 1;
      } else if ((name === 'href' || name === 'xlink:href') && /^\s*(?:javascript:|data:text\/html)/i.test(attr.value)) {
        el.removeAttribute(attr.name);
        removed += 1;
      }
    }
  });
  return removed;
}

function inlineSvgIntoImg(ctx, img, entry, where) {
  if (entry.bytes.length > MAX_INLINE_ASSET || ctx.budgetUsed + entry.bytes.length > MAX_INLINED_TOTAL) return false;
  let svgDoc;
  try {
    svgDoc = new DOMParser().parseFromString(decodeText(entry.bytes), 'image/svg+xml');
  } catch {
    return false;
  }
  if (!svgDoc || svgDoc.querySelector('parsererror')) return false;
  const root = svgDoc.documentElement;
  if (!root || root.localName !== 'svg') return false;
  const removed = sanitizeSvgDocument(svgDoc);
  if (removed > 0) ctx.addNote(`Contenu actif retiré de ${entry.path} avant l’intégration du SVG.`);
  const doc = img.ownerDocument;
  let svg;
  try {
    svg = doc.importNode(root, true);
  } catch {
    return false;
  }
  const merge = (name) => {
    const value = img.getAttribute(name);
    if (value && !svg.hasAttribute(name)) svg.setAttribute(name, value);
  };
  merge('id');
  merge('width');
  merge('height');
  const imgClass = img.getAttribute('class');
  if (imgClass) svg.setAttribute('class', [imgClass, svg.getAttribute('class')].filter(Boolean).join(' '));
  const imgStyle = img.getAttribute('style');
  if (imgStyle) svg.setAttribute('style', [svg.getAttribute('style'), imgStyle].filter(Boolean).join('; '));
  const label = img.getAttribute('alt') || img.getAttribute('title') || img.getAttribute('aria-label');
  if (label) {
    svg.setAttribute('role', 'img');
    if (!svg.hasAttribute('aria-label')) svg.setAttribute('aria-label', label);
  }
  const hidden = img.getAttribute('aria-hidden');
  if (hidden) svg.setAttribute('aria-hidden', hidden);
  img.replaceWith(svg);
  ctx.budgetUsed += entry.bytes.length;
  ctx.stats.sourceBytes += entry.bytes.length;
  ctx.stats.svg += 1;
  return true;
}

/* ------------------------------ Gestionnaires ---------------------------- */

function handleImageAttr(el, attr, ctx, baseDir, where, { allowInlineSvg = true } = {}) {
  const value = el.getAttribute(attr);
  if (!value) return;
  const cls = classifyRef(value);
  if (cls === 'ignore') return;
  const res = resolveEntry(value, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
  if (res.ignored) return;
  if (res.external) {
    ctx.addExternal('image', value, where);
    return;
  }
  if (!res.entry) {
    if (res.missing) ctx.addMissing(res.path, where);
    return;
  }
  const entry = res.entry;
  if (!ctx.options.images) {
    ctx.addSkipped(entry.path, 'image', 'intégration des images désactivée', where);
    return;
  }
  if (allowInlineSvg && entry.ext === 'svg' && el.localName === 'img' && inlineSvgIntoImg(ctx, el, entry, where)) return;
  const uri = integrateAsset(ctx, entry, 'image', where);
  if (!uri) return;
  el.setAttribute(attr, uri);
}

function handleSrcset(el, attr, ctx, baseDir, where) {
  const value = el.getAttribute(attr);
  if (!value) return;
  const parts = parseSrcset(value);
  if (!parts.length) return;
  let changed = false;
  const next = parts.map((part) => {
    const cls = classifyRef(part.url);
    if (cls === 'ignore') return part;
    const res = resolveEntry(part.url, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.ignored) return part;
    if (res.external) {
      ctx.addExternal('image', part.url, where);
      return part;
    }
    if (!res.entry) {
      if (res.missing) ctx.addMissing(res.path, where);
      return part;
    }
    const entry = res.entry;
    if (!ctx.options.images) {
      ctx.addSkipped(entry.path, 'image', 'intégration des images désactivée', where);
      return part;
    }
    const uri = integrateAsset(ctx, entry, 'image', where);
    if (!uri) return part;
    changed = true;
    return { ...part, url: uri };
  });
  if (changed) el.setAttribute(attr, formatSrcset(next));
}

function handleImg(el, ctx, baseDir) {
  const where = ctx.mainPath;
  if (el.hasAttribute('srcset')) handleSrcset(el, 'srcset', ctx, baseDir, where);
  if (el.hasAttribute('src')) handleImageAttr(el, 'src', ctx, baseDir, where);
}

function handleMediaAttr(el, attr, category, ctx, baseDir) {
  const where = ctx.mainPath;
  const value = el.getAttribute(attr);
  if (!value) return;
  if (category === 'image') {
    handleImageAttr(el, attr, ctx, baseDir, where, { allowInlineSvg: false });
    return;
  }
  const cls = classifyRef(value);
  if (cls === 'ignore') return;
  const res = resolveEntry(value, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
  if (res.ignored) return;
  if (res.external) {
    ctx.addExternal('media', value, where);
    return;
  }
  if (!res.entry) {
    if (res.missing) ctx.addMissing(res.path, where);
    return;
  }
  ctx.addSkipped(res.entry.path, 'media', 'média non intégré (fichier séparé nécessaire)', where);
}

function handleSource(el, ctx, baseDir) {
  const parent = el.parentElement?.localName;
  if (parent === 'picture') {
    if (el.hasAttribute('srcset')) handleSrcset(el, 'srcset', ctx, baseDir, ctx.mainPath);
    if (el.hasAttribute('src')) handleImageAttr(el, 'src', ctx, baseDir, ctx.mainPath);
  } else {
    handleMediaAttr(el, 'src', 'media', ctx, baseDir);
  }
}

function handleEmbedded(el, attr, ctx, baseDir) {
  const where = ctx.mainPath;
  const value = el.getAttribute(attr);
  if (!value) return;
  const cls = classifyRef(value);
  if (cls === 'ignore') return;
  const res = resolveEntry(value, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
  if (res.ignored) return;
  if (res.external) {
    ctx.addExternal('page', value, where);
    return;
  }
  if (!res.entry) {
    if (res.missing) ctx.addMissing(res.path, where);
    return;
  }
  const reason = el.localName === 'iframe' ? 'page locale en iframe non intégrée' : 'objet intégré non pris en charge';
  ctx.addSkipped(res.entry.path, 'page', reason, where);
}

function handleForm(el, ctx) {
  const action = (el.getAttribute('action') || '').trim();
  if (!action || action.startsWith('#') || /^javascript:/i.test(action)) return;
  ctx.addServer('form', `Formulaire (action « ${truncateText(action, 70)} ») : nécessite un serveur ou un service externe.`, ctx.mainPath);
}

/** Résout un lien local, y compris un lien de dossier (« sub/ », « / ») vers
    sa page d’index ou sa page sans extension (« sub » → « sub/index.html » ou
    « sub.html »). */
export function resolvePageReference(href, baseDir, archive, { siteRoot = '', externalMap = null } = {}) {
  const res = resolveEntry(href, baseDir, archive, { siteRoot, externalMap });
  if (res.entry || !res.missing) return res;
  const clean = stripQueryHash(href).replace(/\\/g, '/');
  if (/\.(?:html?|xhtml)$/i.test(clean)) return res;
  const prefix = baseDir ? `${baseDir}/` : '';
  const names = [];
  if (clean.startsWith('/')) {
    const rel = clean.replace(/^\/+/, '').replace(/\/+$/, '');
    if (siteRoot) {
      names.push(`${siteRoot}/${rel ? `${rel}/` : ''}index.html`);
      if (rel) names.push(`${siteRoot}/${rel}.html`);
    }
    names.push(`${rel ? `${rel}/` : ''}index.html`);
    if (rel) names.push(`${rel}.html`);
  } else {
    const rel = clean.replace(/^\/+/, '').replace(/\/+$/, '');
    names.push(joinPath('', `${prefix}${rel ? `${rel}/` : ''}index.html`));
    if (rel) names.push(joinPath('', `${prefix}${rel}.html`));
  }
  for (const name of names) {
    if (!name) continue;
    const hit = lookupPath(name, archive);
    if (hit) return { entry: hit, path: hit.path };
  }
  return res;
}

function handleAnchor(el, ctx, baseDir) {
  if (ctx.options.forPreview) return;
  const href = el.getAttribute('href');
  if (!href) return;
  if (classifyRef(href) !== 'local') return;
  const res = resolvePageReference(href, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
  if (res.entry) {
    const entry = res.entry;
    if (entry.path === ctx.mainPath) return;
    if (entry.kind === 'html') {
      ctx.addSkipped(entry.path, 'page', 'autre page locale : non intégrée dans le fichier unique', ctx.mainPath);
    } else if (!['css', 'js', 'image', 'font'].includes(entry.kind)) {
      ctx.addSkipped(entry.path, 'file', 'fichier lié non intégré (le lien reste relatif)', ctx.mainPath);
    }
    return;
  }
  if (res.missing) {
    const clean = stripQueryHash(href);
    if (/\.(?:html?|xhtml|php|aspx?|jsp)$/i.test(clean) || /\.[a-z0-9]{1,5}$/i.test(clean)) {
      ctx.addMissing(res.path, ctx.mainPath);
    } else {
      ctx.addServer('route', `Lien « ${truncateText(href, 60)} » : route sans fichier local (nécessite un serveur ou une page manquante).`, ctx.mainPath);
    }
  }
}

function copyScriptAttributes(source, target, drop = []) {
  const dropped = new Set(drop.map((name) => name.toLowerCase()));
  for (const attr of Array.from(source.attributes)) {
    if (dropped.has(attr.name.toLowerCase())) continue;
    try {
      target.setAttribute(attr.name, attr.value);
    } catch {
      /* attribut invalide : ignoré */
    }
  }
}

function handleScript(el, ctx, baseDir, deferred) {
  const where = ctx.mainPath;
  const src = el.getAttribute('src');
  const typeAttr = el.getAttribute('type') || '';
  const kind = scriptKind(typeAttr, src || '');

  if (src) {
    const cls = classifyRef(src);
    if (cls === 'ignore') return;
    const res = resolveEntry(src, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.ignored) return;
    if (res.external) {
      ctx.addExternal('script', src, where);
      return;
    }
    if (!res.entry) {
      if (res.missing) ctx.addMissing(res.path, where);
      return;
    }
    const entry = res.entry;
    if (kind === 'module' || entry.ext === 'mjs' || entry.ext === 'cjs') {
      ctx.addSkipped(entry.path, 'script', 'module ES : nécessite un bundler ou un serveur', where);
      return;
    }
    if (kind === 'data') {
      ctx.addSkipped(entry.path, 'script', 'script de données non pris en charge', where);
      return;
    }
    if (!ctx.options.scripts) {
      ctx.addSkipped(entry.path, 'script', 'intégration des scripts désactivée', where);
      return;
    }
    if (entry.bytes.length > MAX_INLINE_ASSET) {
      ctx.addSkipped(entry.path, 'script', 'script trop volumineux pour être intégré', where);
      return;
    }
    if (ctx.budgetUsed + entry.bytes.length > MAX_INLINED_TOTAL) {
      ctx.addSkipped(entry.path, 'script', 'limite totale de ressources intégrées atteinte', where);
      return;
    }
    const code = decodeText(entry.bytes);
    if (looksLikeModule(code)) {
      ctx.addSkipped(entry.path, 'script', 'module ES (import/export) : nécessite un bundler ou un serveur', where);
      return;
    }
    scanScriptForServerNeeds(code, entry.path, ctx);
    const replacement = el.ownerDocument.createElement('script');
    copyScriptAttributes(el, replacement, ['src', 'integrity', 'crossorigin', 'referrerpolicy', 'defer', 'async', 'charset']);
    replacement.textContent = escapeClosingTag(code, 'script');
    ctx.budgetUsed += entry.bytes.length;
    ctx.stats.sourceBytes += entry.bytes.length;
    ctx.stats.scripts += 1;
    if (el.hasAttribute('defer')) {
      el.remove();
      deferred.push(replacement);
    } else {
      el.replaceWith(replacement);
    }
    return;
  }

  const code = el.textContent || '';
  if (!code.trim() || kind === 'data') return;
  if (kind === 'module') {
    scanScriptForServerNeeds(code, 'script module inline', ctx, { isModule: true });
  } else {
    scanScriptForServerNeeds(code, 'script inline', ctx);
  }
}

function handleLink(el, doc, ctx, baseDir) {
  const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
  const href = el.getAttribute('href');
  if (!href) return;
  const where = ctx.mainPath;

  if (rel.includes('stylesheet')) {
    const res = resolveEntry(href, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.ignored) return;
    if (res.external) {
      ctx.addExternal('css', href, where);
      return;
    }
    if (!res.entry) {
      if (res.missing) ctx.addMissing(res.path, where);
      return;
    }
    const entry = res.entry;
    if (entry.bytes.length > MAX_INLINE_ASSET) {
      ctx.addSkipped(entry.path, 'css', 'feuille de style trop volumineuse pour être intégrée', where);
      return;
    }
    if (ctx.budgetUsed + entry.bytes.length > MAX_INLINED_TOTAL) {
      ctx.addSkipped(entry.path, 'css', 'limite totale de ressources intégrées atteinte', where);
      return;
    }
    ctx.budgetUsed += entry.bytes.length;
    ctx.stats.sourceBytes += entry.bytes.length;
    ctx.stats.css += 1;
    const css = processCss(decodeCssEntry(entry), dirOf(entry.path), ctx, { where: entry.path });
    const style = doc.createElement('style');
    const media = el.getAttribute('media');
    if (media) style.setAttribute('media', media);
    style.textContent = escapeClosingTag(css, 'style');
    el.replaceWith(style);
    return;
  }

  if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
    handleImageAttr(el, 'href', ctx, baseDir, where, { allowInlineSvg: false });
    return;
  }

  if (rel.includes('manifest')) {
    const res = resolveEntry(href, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.external) ctx.addExternal('manifest', href, where);
    else ctx.addSkipped(res.entry?.path || res.path || href, 'manifest', 'manifeste d’application (PWA) non intégré', where);
    return;
  }

  if (rel.includes('modulepreload')) {
    const res = resolveEntry(href, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.external) ctx.addExternal('script', href, where);
    else ctx.addSkipped(res.entry?.path || res.path || href, 'script', 'module ES non intégré', where);
    el.remove();
    return;
  }

  if (rel.includes('preload') || rel.includes('prefetch')) {
    const res = resolveEntry(href, baseDir, ctx.archive, { siteRoot: ctx.siteRoot, externalMap: ctx.externalMap });
    if (res.external) {
      const as = (el.getAttribute('as') || '').toLowerCase();
      const type = as === 'style' ? 'css' : as === 'script' ? 'script' : as === 'font' ? 'font' : as === 'image' ? 'image' : 'other';
      ctx.addExternal(type, href, where);
      return;
    }
    if (res.entry) {
      el.remove();
      ctx.stats.removedPreloads += 1;
    } else if (res.missing) {
      ctx.addMissing(res.path, where);
      el.remove();
    }
  }
}

function handleStyle(el, ctx, baseDir) {
  const content = el.textContent || '';
  if (!content.trim()) return;
  const css = processCss(content, baseDir, ctx, { where: ctx.mainPath });
  el.textContent = escapeClosingTag(css, 'style');
}

function processStyleAttr(el, ctx, baseDir) {
  const style = el.getAttribute('style');
  if (!style || !/url\(/i.test(style)) return;
  el.setAttribute('style', processCss(style, baseDir, ctx, { where: ctx.mainPath }));
}

/* --------------------------- Document et sortie -------------------------- */

function resolveDocumentBase(doc, ctx, mainPath) {
  let baseDir = dirOf(mainPath);
  const baseEl = doc.querySelector('base[href]');
  if (!baseEl) return baseDir;
  const href = (baseEl.getAttribute('href') || '').trim();
  if (href) {
    const cls = classifyRef(href);
    if (cls === 'external') {
      ctx.addExternal('page', href, 'balise <base>');
    } else if (cls === 'local') {
      const clean = stripQueryHash(href);
      const joined = joinPath(dirOf(mainPath), clean);
      if (joined !== null) baseDir = clean.endsWith('/') ? joined : dirOf(joined);
    }
  }
  baseEl.remove();
  ctx.addNote('Balise <base href> retirée : les chemins locaux ont été adaptés.');
  return baseDir;
}

function ensureUtf8Meta(doc) {
  const head = doc.head || doc.documentElement;
  if (!head) return;
  doc.querySelectorAll('meta[charset]').forEach((meta) => meta.remove());
  doc.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    if ((meta.getAttribute('http-equiv') || '').toLowerCase() === 'content-type') {
      meta.setAttribute('content', 'text/html; charset=utf-8');
    }
  });
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  head.insertBefore(meta, head.firstChild);
}

function minifyDocument(doc) {
  const skipTags = new Set(['pre', 'textarea', 'script', 'style', 'svg', 'math', 'code']);
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_TEXT);
  const toRemove = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === 8) {
      toRemove.push(node);
      continue;
    }
    if (node.nodeType === 3) {
      let parent = node.parentElement;
      let skip = false;
      while (parent) {
        if (skipTags.has(parent.localName)) {
          skip = true;
          break;
        }
        if (parent === doc.documentElement) break;
        parent = parent.parentElement;
      }
      if (skip) continue;
      const collapsed = node.nodeValue.replace(/\s+/g, ' ');
      if (collapsed !== node.nodeValue) node.nodeValue = collapsed;
    }
  }
  for (const item of toRemove) item.remove();
}

/* ------------------------------- Conversion ------------------------------ */

/**
 * Convertit une archive en fichier HTML unique.
 * @param {object} params
 * @param {object} params.archive archive lue par readArchive()
 * @param {string} [params.mainPath] fichier HTML principal (détecté sinon)
 * @param {object} [params.options] images, fonts, scripts, compress, minifyHtml, preview, forPreview, externalMap
 * @param {(percent:number, label:string)=>void} [params.onProgress]
 */
export async function convertArchive({ archive, mainPath = '', options = {}, onProgress = null } = {}) {
  if (!archive || !archive.entries) throw new ArchiveError('Archive manquante.');
  const candidates = detectMainCandidates(archive.files);
  const target = mainPath && archive.entries.has(mainPath) ? mainPath : candidates[0];
  if (!target) throw new ArchiveError('Aucun fichier HTML trouvé dans cette archive.');

  const opts = {
    images: true,
    fonts: true,
    scripts: true,
    compress: false,
    minifyHtml: false,
    preview: false,
    forPreview: false,
    externalMap: null,
    ...options,
  };
  if (opts.mode === 'html-css') {
    opts.images = false;
    opts.fonts = false;
    opts.scripts = false;
  }

  const progress = (percent, label) => {
    if (typeof onProgress === 'function') onProgress(percent, label);
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  progress(4, 'Lecture du document principal…');
  await tick();

  const ctx = createContext(archive, opts, target);
  const mainEntry = archive.entries.get(target);
  ctx.stats.sourceBytes += mainEntry.bytes.length;
  const htmlText = decodeText(mainEntry.bytes, detectHtmlCharset(mainEntry.bytes));
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  if (!doc || !doc.documentElement) throw new ArchiveError('Le fichier HTML principal n’a pas pu être analysé.');

  const baseDir = resolveDocumentBase(doc, ctx, target);
  const elements = Array.from(doc.querySelectorAll('*'));
  const deferredScripts = [];
  const total = elements.length || 1;
  let index = 0;

  for (const el of elements) {
    index += 1;
    if (index % 30 === 0) {
      progress(6 + Math.round((index / total) * 74), 'Intégration des ressources…');
      await tick();
    }
    if (!el.isConnected) continue;
    const tag = el.localName;
    try {
      switch (tag) {
        case 'link':
          handleLink(el, doc, ctx, baseDir);
          break;
        case 'style':
          handleStyle(el, ctx, baseDir);
          break;
        case 'script':
          handleScript(el, ctx, baseDir, deferredScripts);
          break;
        case 'img':
          handleImg(el, ctx, baseDir);
          break;
        case 'source':
          handleSource(el, ctx, baseDir);
          break;
        case 'video':
          handleMediaAttr(el, 'poster', 'image', ctx, baseDir);
          handleMediaAttr(el, 'src', 'media', ctx, baseDir);
          break;
        case 'audio':
        case 'track':
          handleMediaAttr(el, 'src', 'media', ctx, baseDir);
          break;
        case 'input':
          if ((el.getAttribute('type') || '').toLowerCase() === 'image') handleImageAttr(el, 'src', ctx, baseDir, ctx.mainPath);
          break;
        case 'iframe':
        case 'embed':
          handleEmbedded(el, 'src', ctx, baseDir);
          break;
        case 'object':
          handleEmbedded(el, 'data', ctx, baseDir);
          break;
        case 'form':
          handleForm(el, ctx);
          break;
        case 'a':
          handleAnchor(el, ctx, baseDir);
          break;
        default:
          break;
      }
      if (el.isConnected) processStyleAttr(el, ctx, baseDir);
    } catch (error) {
      console.warn('Ressource ignorée pendant la conversion', tag, error);
      ctx.addNote(`Une ressource <${tag}> n’a pas pu être traitée et a été laissée telle quelle.`);
    }
  }

  progress(84, 'Assemblage du fichier HTML…');
  await tick();

  if (deferredScripts.length) {
    const body = doc.body || doc.documentElement;
    for (const script of deferredScripts) body.appendChild(script);
  }
  if (ctx.stats.removedPreloads > 0) {
    ctx.addNote(`${ctx.stats.removedPreloads} lien(s) de préchargement local retiré(s) (ressource déjà intégrée ou inutile).`);
  }
  ensureUtf8Meta(doc);
  if (opts.minifyHtml) minifyDocument(doc);

  const html = `<!doctype html>\n${doc.documentElement.outerHTML}`;
  const finalBytes = new TextEncoder().encode(html).length;

  progress(94, 'Vérifications de compatibilité…');
  await tick();

  const report = ctx.report;
  const issueCount = report.external.length + report.missing.length + report.skipped.length + report.server.length;
  const autonomous = issueCount === 0;
  const verdict = autonomous
    ? {
        status: 'autonomous',
        label: 'Autonome',
        text: 'Aucune dépendance externe, aucun fichier manquant ni fonctionnalité serveur détectée.',
      }
    : {
        status: 'partial',
        label: 'Pas entièrement autonome',
        text: `${issueCount} point${issueCount > 1 ? 's' : ''} à vérifier : le fichier fonctionne seul pour le contenu intégré, mais certaines ressources ou fonctions restent externes ou nécessitent un serveur.`,
      };

  const comparison = compareSizes(finalBytes, archive.zipSize || 0, ctx.stats.sourceBytes);
  progress(100, 'Conversion terminée.');

  return {
    html,
    bytes: finalBytes,
    mainPath: target,
    options: opts,
    stats: { ...ctx.stats },
    report,
    comparison,
    verdict,
    autonomous,
    issueCount,
  };
}

export { baseOf };
