/* ==========================================================================
   Boussole — Single HTML to ZIP.
   Analyse un fichier HTML autonome (sans l’exécuter) et reconstitue un projet
   Web organisé : index.html, css/, js/, images/, fonts/ et README.md.
   Les fichiers d’origine ne sont pas « retrouvés » : la structure est
   reconstituée à partir de ce que contient le HTML.
   ========================================================================== */

import {
  utf8,
  baseOf,
  extOf,
  stripQueryHash,
  classifyRef,
  isHttpExternal,
  parseDataUri,
  dataMimeInfo,
  parseSrcset,
  formatSrcset,
  scriptKind,
  decodeText,
  createZip,
  FONT_EXTENSIONS,
} from './web-project.js';

const CSS_DATA_URI_RE = /url\(\s*(?:"(data:[^"]+)"|'(data:[^']+)'|(data:[^)'"\s]+))\s*\)/gi;
const CSS_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi;
const CSS_IMPORT_STRING_RE = /(@import\s+)(["'])([^"']+)\2/gi;

function previewText(text) {
  const line = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  return line.length > 90 ? `${line.slice(0, 89)}…` : line;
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

/**
 * Réécrit les url() et @import d’une feuille de style pour un projet :
 * - les data URI image/police extraits deviennent un chemin local (préfixé
 *   par `prefix`, par exemple « ../ » depuis css/) ;
 * - les chemins relatifs locaux sont préfixés par `prefix` (la feuille est
 *   déplacée dans css/ ou reste inline dans le HTML) ;
 * - les URL externes, ancres et data URI non extraits restent inchangés.
 */
export function rewriteCssForProject(css, { dataResolver = null, prefix = '' } = {}) {
  let out = String(css ?? '');
  out = out.replace(CSS_URL_RE, (match, a, b, c) => {
    const ref = String(a ?? b ?? c ?? '').trim();
    if (!ref) return match;
    if (/^data:/i.test(ref)) {
      const replacement = typeof dataResolver === 'function' ? dataResolver(ref) : '';
      return replacement ? `url("${prefix}${replacement}")` : match;
    }
    if (classifyRef(ref) === 'local' && !ref.startsWith('/')) return `url("${prefix}${ref}")`;
    return match;
  });
  out = out.replace(CSS_IMPORT_STRING_RE, (match, lead, quote, ref) => {
    if (/^data:/i.test(ref)) return match;
    if (classifyRef(ref) === 'local' && !ref.startsWith('/')) return `${lead}${quote}${prefix}${ref}${quote}`;
    return match;
  });
  return out;
}

/* ------------------------------ Collecte DOM ----------------------------- */

function collectHtmlItems(doc) {
  const css = [];
  const scripts = [];
  const assets = [];
  const assetByUri = new Map();
  const external = { css: 0, scripts: 0, images: 0, fonts: 0 };
  let otherDataUris = 0;

  const addAsset = (uri) => {
    const info = parseDataUri(uri);
    if (!info) {
      otherDataUris += 1;
      return null;
    }
    const meta = dataMimeInfo(info.mime);
    if (!meta) {
      otherDataUris += 1;
      return null;
    }
    let asset = assetByUri.get(uri);
    if (!asset) {
      asset = {
        id: `asset-${assets.length + 1}`,
        kind: meta.kind,
        mime: info.mime,
        ext: meta.ext,
        bytes: info.bytes,
        size: info.bytes.length,
        uri,
        path: '',
      };
      assetByUri.set(uri, asset);
      assets.push(asset);
    }
    return asset;
  };

  const scanCssExternal = (content) => {
    for (const m of content.matchAll(CSS_URL_RE)) {
      const ref = String(m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (!ref || !isHttpExternal(ref)) continue;
      const ext = extOf(stripQueryHash(ref));
      if (FONT_EXTENSIONS.has(ext)) external.fonts += 1;
      else external.images += 1;
    }
    for (const m of content.matchAll(/@import\s+(?:url\(\s*)?["']?(https?:\/\/[^"')\s;]+)/gi)) {
      if (m[1]) external.css += 1;
    }
  };

  // 1. Blocs <style> et feuilles de style en data URI
  let cssIndex = 0;
  doc.querySelectorAll('style').forEach((el) => {
    if (el.closest('svg')) return;
    const content = el.textContent || '';
    cssIndex += 1;
    const id = `css-${cssIndex}`;
    for (const m of content.matchAll(CSS_DATA_URI_RE)) addAsset(m[1] || m[2] || m[3]);
    scanCssExternal(content);
    const media = el.getAttribute('media') || '';
    css.push({
      id,
      source: 'style',
      el,
      content,
      size: utf8(content).length,
      media,
      extractable: content.trim().length > 0,
      reason: content.trim().length ? '' : 'bloc vide',
      label: `Style intégré #${cssIndex}${media ? ` (${media})` : ''}`,
      preview: previewText(content),
    });
  });

  doc.querySelectorAll('link[rel]').forEach((link) => {
    const rel = (link.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    if (!rel.includes('stylesheet')) return;
    const href = link.getAttribute('href') || '';
    if (/^data:text\/css/i.test(href)) {
      const info = parseDataUri(href);
      if (!info) return;
      const content = decodeText(info.bytes);
      cssIndex += 1;
      const id = `css-${cssIndex}`;
      for (const m of content.matchAll(CSS_DATA_URI_RE)) addAsset(m[1] || m[2] || m[3]);
      scanCssExternal(content);
      css.push({
        id,
        source: 'link-data',
        el: link,
        content,
        size: info.bytes.length,
        media: link.getAttribute('media') || '',
        extractable: content.trim().length > 0,
        reason: content.trim().length ? '' : 'feuille vide',
        label: `Feuille de style intégrée #${cssIndex} (data URI)`,
        preview: previewText(content),
      });
    } else if (isHttpExternal(href)) {
      external.css += 1;
    }
  });

  // 2. Scripts inline ou en data URI
  let jsIndex = 0;
  doc.querySelectorAll('script').forEach((el) => {
    const src = el.getAttribute('src');
    const typeAttr = el.getAttribute('type') || '';
    const kind = scriptKind(typeAttr, src || '');
    let code = '';
    let source = 'inline';
    if (src) {
      if (!/^data:/i.test(src)) {
        if (isHttpExternal(src)) external.scripts += 1;
        return;
      }
      const info = parseDataUri(src);
      if (!info || !/javascript|ecmascript/i.test(info.mime)) return;
      code = decodeText(info.bytes);
      source = 'data';
    } else {
      code = el.textContent || '';
    }
    if (!code.trim()) return;
    jsIndex += 1;
    const id = `js-${jsIndex}`;
    let extractable = true;
    let reason = '';
    if (kind === 'data') {
      extractable = false;
      reason = 'données structurées : laissées dans le HTML';
    } else if (kind === 'module' && (/\bimport\s*(?:\(|[\s{*'"])/.test(code) || /\bimport\.meta\b/.test(code))) {
      extractable = false;
      reason = 'module avec import : laissé inline';
    }
    scripts.push({
      id,
      source,
      el,
      code,
      kind,
      size: utf8(code).length,
      extractable,
      reason,
      label: `${kind === 'module' ? 'Script module' : 'Script'} intégré #${jsIndex}`,
      preview: previewText(code),
    });
  });

  // 3. Images en data URI dans les attributs HTML
  const attrTargets = [];
  doc.querySelectorAll('img[src]').forEach((el) => attrTargets.push([el, 'src']));
  doc.querySelectorAll('input[type="image" i][src]').forEach((el) => attrTargets.push([el, 'src']));
  doc.querySelectorAll('video[poster]').forEach((el) => attrTargets.push([el, 'poster']));
  doc.querySelectorAll('link[rel][href]').forEach((el) => {
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
      attrTargets.push([el, 'href']);
    }
  });
  doc.querySelectorAll('source[src]').forEach((el) => {
    if (el.parentElement?.localName === 'picture') attrTargets.push([el, 'src']);
  });
  for (const [el, attr] of attrTargets) {
    const value = el.getAttribute(attr) || '';
    if (/^data:/i.test(value)) addAsset(value);
    else if (isHttpExternal(value)) external.images += 1;
  }

  // 4. srcset en data URI
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    for (const part of parseSrcset(el.getAttribute('srcset') || '')) {
      if (/^data:/i.test(part.url)) addAsset(part.url);
      else if (isHttpExternal(part.url)) external.images += 1;
    }
  });

  // 5. Attributs style=""
  doc.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style') || '';
    for (const m of style.matchAll(CSS_DATA_URI_RE)) addAsset(m[1] || m[2] || m[3]);
    scanCssExternal(style);
  });

  return { items: { css, scripts, assets }, assetByUri, external, otherDataUris };
}

/* -------------------------------- Analyse -------------------------------- */

/** Analyse un HTML autonome sans l’exécuter. Renvoie les éléments détectés
    (CSS, scripts, images Base64, polices) et des compteurs. */
export function analyzeSingleHtml(htmlText) {
  const text = String(htmlText ?? '');
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const { items, external, otherDataUris } = collectHtmlItems(doc);
  const publicCss = items.css.map(({ el, content, ...rest }) => rest);
  const publicScripts = items.scripts.map(({ el, code, ...rest }) => rest);
  const publicAssets = items.assets.map(({ bytes, uri, ...rest }) => rest);
  const summary = {
    css: publicCss.filter((item) => item.extractable).length,
    scripts: publicScripts.filter((item) => item.extractable).length,
    images: publicAssets.filter((item) => item.kind === 'image').length,
    fonts: publicAssets.filter((item) => item.kind === 'font').length,
    externalCss: external.css,
    externalScripts: external.scripts,
    externalImages: external.images,
    externalFonts: external.fonts,
    otherDataUris,
    totalBytes: utf8(text).length,
  };
  return { items: { css: publicCss, scripts: publicScripts, assets: publicAssets }, summary, external };
}

/** Sélection « extraction automatique » : tout ce qui peut être séparé. */
export function autoSelection(analysis) {
  return {
    css: analysis.items.css.filter((item) => item.extractable).map((item) => item.id),
    scripts: analysis.items.scripts.filter((item) => item.extractable).map((item) => item.id),
    images: true,
    fonts: true,
  };
}

/* --------------------------------- README -------------------------------- */

export function sanitizeProjectName(filename, fallback = 'site') {
  const base = String(filename || '').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return base || fallback;
}

export function buildSingleHtmlReadme({ sourceName = 'index.html', files = [], notes = [], external = {}, counts = {} } = {}) {
  const lines = [];
  lines.push('# Projet Web reconstitué depuis un fichier HTML unique', '');
  lines.push(`Source : \`${sourceName}\``, '');
  lines.push('## Contenu du projet', '');
  lines.push('- `index.html` : la page HTML avec ses liens vers les fichiers séparés.');
  if (counts.css) lines.push(`- \`css/\` : ${counts.css} feuille(s) de style extraite(s) des blocs \`<style>\` ou des liens \`data:\`.`);
  if (counts.scripts) lines.push(`- \`js/\` : ${counts.scripts} script(s) extrait(s) du HTML.`);
  if (counts.images) lines.push(`- \`images/\` : ${counts.images} image(s) Base64 décodée(s).`);
  if (counts.fonts) lines.push(`- \`fonts/\` : ${counts.fonts} police(s) intégrée(s) extraite(s).`);
  lines.push('- `README.md` : ce fichier.', '');
  lines.push('## Structure', '', '```');
  for (const file of files) lines.push(file.path);
  lines.push('```', '');
  lines.push('## Utilisation', '');
  lines.push('1. Décompressez l’archive ZIP.');
  lines.push('2. Ouvrez `index.html` dans un navigateur.');
  lines.push('3. Pour publier le projet, envoyez tout le dossier sur un hébergement statique.', '');
  lines.push('## Reconstitution, pas récupération des originaux', '');
  lines.push(
    'Les fichiers d’origine ont été fusionnés, minifiés ou encodés dans un seul HTML : leurs noms et leur découpe d’origine ne peuvent pas être retrouvés. Cette arborescence est une reconstitution propre. Aucune ressource manquante n’a été inventée.',
    '',
  );
  const externalCount = (external.css || 0) + (external.scripts || 0) + (external.images || 0) + (external.fonts || 0);
  if (externalCount) {
    lines.push('## Ressources externes', '');
    lines.push(`${externalCount} ressource(s) externe(s) (http/https) sont conservées sous forme de liens et nécessitent une connexion Internet.`, '');
  }
  if (notes.length) {
    lines.push('## Remarques', '');
    for (const note of notes) lines.push(`- ${note}`);
    lines.push('');
  }
  return lines.join('\n');
}

/* ------------------------------- Conversion ------------------------------ */

/**
 * Reconstruit un projet Web (index.html, css/, js/, images/, fonts/, README.md)
 * à partir d’un HTML autonome et d’une sélection d’éléments à séparer.
 * @param {object} params
 * @param {string} params.htmlText contenu du fichier HTML
 * @param {string} [params.filename] nom d’origine (pour le README et le ZIP)
 * @param {{css:string[]|Set<string>, scripts:string[]|Set<string>, images:boolean, fonts:boolean}} params.selection
 * @param {(percent:number, label:string)=>void} [params.onProgress]
 */
export async function buildProjectFromHtml({ htmlText, filename = 'index.html', selection, onProgress = null } = {}) {
  const text = String(htmlText ?? '');
  if (!text.trim()) throw new Error('Le fichier HTML est vide.');
  const progress = (percent, label) => {
    if (typeof onProgress === 'function') onProgress(percent, label);
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  progress(6, 'Analyse du fichier HTML…');
  await tick();
  const doc = new DOMParser().parseFromString(text, 'text/html');
  if (!doc || !doc.documentElement) throw new Error('Le fichier HTML n’a pas pu être analysé.');
  const { items, assetByUri, external, otherDataUris } = collectHtmlItems(doc);

  const sel = {
    css: new Set(selection?.css || []),
    scripts: new Set(selection?.scripts || []),
    images: selection?.images !== false,
    fonts: selection?.fonts !== false,
  };

  const outFiles = new Map();
  const notes = [];

  // 1. Images et polices extraites
  let imageCount = 0;
  let fontCount = 0;
  for (const asset of items.assets) {
    if (asset.kind === 'image' && sel.images) {
      imageCount += 1;
      asset.path = `images/image-${String(imageCount).padStart(2, '0')}.${asset.ext}`;
      outFiles.set(asset.path, { bytes: asset.bytes });
    } else if (asset.kind === 'font' && sel.fonts) {
      fontCount += 1;
      asset.path = `fonts/font-${String(fontCount).padStart(2, '0')}.${asset.ext}`;
      outFiles.set(asset.path, { bytes: asset.bytes });
    }
  }
  const dataResolver = (uri) => assetByUri.get(uri)?.path || '';

  progress(25, 'Séparation des styles CSS…');
  await tick();

  // 2. CSS
  let cssCount = 0;
  for (const item of items.css) {
    const selected = sel.css.has(item.id) && item.extractable;
    if (selected) {
      cssCount += 1;
      const cssPath = `css/style-${cssCount}.css`;
      const cssText = rewriteCssForProject(item.content, { dataResolver, prefix: '../' });
      outFiles.set(cssPath, { bytes: utf8(cssText) });
      if (item.source === 'link-data') {
        item.el.setAttribute('href', cssPath);
        item.el.removeAttribute('integrity');
        item.el.removeAttribute('crossorigin');
      } else {
        const link = doc.createElement('link');
        link.setAttribute('rel', 'stylesheet');
        link.setAttribute('href', cssPath);
        if (item.media) link.setAttribute('media', item.media);
        item.el.replaceWith(link);
      }
    } else if (item.source === 'style') {
      const rewritten = rewriteCssForProject(item.content, { dataResolver, prefix: '' });
      if (rewritten !== item.content) item.el.textContent = rewritten;
    }
  }

  progress(45, 'Séparation des scripts JavaScript…');
  await tick();

  // 3. Scripts
  let jsCount = 0;
  for (const item of items.scripts) {
    if (!(sel.scripts.has(item.id) && item.extractable)) continue;
    jsCount += 1;
    const jsPath = `js/script-${jsCount}.js`;
    outFiles.set(jsPath, { bytes: utf8(item.code) });
    const replacement = doc.createElement('script');
    copyScriptAttributes(item.el, replacement, ['src', 'integrity', 'crossorigin', 'defer', 'async']);
    if (item.kind === 'module') replacement.setAttribute('type', 'module');
    replacement.setAttribute('src', jsPath);
    replacement.textContent = '';
    item.el.replaceWith(replacement);
  }

  progress(62, 'Extraction des images et polices…');
  await tick();

  // 4. Attributs HTML et styles inline
  const rewriteAttr = (el, attr) => {
    const value = el.getAttribute(attr) || '';
    if (!/^data:/i.test(value)) return;
    const asset = assetByUri.get(value);
    if (asset?.path) el.setAttribute(attr, asset.path);
  };
  doc.querySelectorAll('img[src]').forEach((el) => rewriteAttr(el, 'src'));
  doc.querySelectorAll('input[type="image" i][src]').forEach((el) => rewriteAttr(el, 'src'));
  doc.querySelectorAll('video[poster]').forEach((el) => rewriteAttr(el, 'poster'));
  doc.querySelectorAll('link[rel][href]').forEach((el) => {
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') || rel.includes('mask-icon')) {
      rewriteAttr(el, 'href');
    }
  });
  doc.querySelectorAll('source[src]').forEach((el) => {
    if (el.parentElement?.localName === 'picture') rewriteAttr(el, 'src');
  });
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    const parts = parseSrcset(el.getAttribute('srcset') || '');
    let changed = false;
    const next = parts.map((part) => {
      if (!/^data:/i.test(part.url)) return part;
      const asset = assetByUri.get(part.url);
      if (asset?.path) {
        changed = true;
        return { ...part, url: asset.path };
      }
      return part;
    });
    if (changed) el.setAttribute('srcset', formatSrcset(next));
  });
  doc.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style') || '';
    if (!/data:/i.test(style)) return;
    const rewritten = rewriteCssForProject(style, { dataResolver, prefix: '' });
    if (rewritten !== style) el.setAttribute('style', rewritten);
  });

  ensureUtf8Meta(doc);
  const html = `<!doctype html>\n${doc.documentElement.outerHTML}`;
  outFiles.set('index.html', { bytes: utf8(html) });

  // 5. Remarques et README
  const remainingInline =
    items.css.filter((item) => item.extractable && !sel.css.has(item.id)).length +
    items.scripts.filter((item) => item.extractable && !sel.scripts.has(item.id)).length;
  if (remainingInline) notes.push(`${remainingInline} bloc(s) laissé(s) inline selon vos choix.`);
  if (items.assets.some((asset) => asset.kind === 'image') && !sel.images) notes.push('Images Base64 laissées dans le HTML (extraction désactivée).');
  if (items.assets.some((asset) => asset.kind === 'font') && !sel.fonts) notes.push('Polices intégrées laissées dans le CSS (extraction désactivée).');
  if (otherDataUris) notes.push(`${otherDataUris} data URI d’un autre type (ni image ni police) laissé(s) tel(s) quel(s).`);
  const nonExtractable = items.scripts.filter((item) => !item.extractable);
  if (nonExtractable.length) {
    notes.push(`${nonExtractable.length} script(s) non séparé(s) : ${[...new Set(nonExtractable.map((item) => item.reason))].join(', ')}.`);
  }
  const externalCount = (external.css || 0) + (external.scripts || 0) + (external.images || 0) + (external.fonts || 0);
  if (externalCount) notes.push(`${externalCount} ressource(s) externe(s) (http/https) conservée(s) sous forme de liens.`);
  notes.push('Reconstitution : les noms et la découpe d’origine des fichiers fusionnés, minifiés ou encodés sont inconnus. Aucune ressource manquante n’a été inventée.');

  const files = Array.from(outFiles.entries())
    .map(([path, value]) => ({ path, size: value.bytes.length }))
    .sort((a, b) => a.path.localeCompare(b.path, 'fr'));
  const readme = buildSingleHtmlReadme({
    sourceName: filename,
    files,
    notes,
    external,
    counts: { css: cssCount, scripts: jsCount, images: imageCount, fonts: fontCount },
  });
  outFiles.set('README.md', { bytes: utf8(readme) });
  const allFiles = [...files, { path: 'README.md', size: utf8(readme).length }].sort((a, b) => a.path.localeCompare(b.path, 'fr'));

  progress(78, 'Création de l’archive ZIP…');
  await tick();
  const zipBytes = await createZip(
    Array.from(outFiles.entries()).map(([path, value]) => ({ path, bytes: value.bytes })),
    { level: 6 },
  );
  progress(100, 'Projet prêt.');

  return {
    zipBytes,
    outputName: `${sanitizeProjectName(filename)}-projet.zip`,
    files: allFiles,
    html,
    readme,
    notes,
    external,
    stats: {
      css: cssCount,
      scripts: jsCount,
      images: imageCount,
      fonts: fontCount,
      files: allFiles.length,
      htmlBytes: utf8(html).length,
      zipBytes: zipBytes.length,
    },
    selection: { css: [...sel.css], scripts: [...sel.scripts], images: sel.images, fonts: sel.fonts },
  };
}

export { baseOf };
