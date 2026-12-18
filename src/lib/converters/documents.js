/* Boussole — conversions de documents et PDF.
   PDF.js pour lire/rendre les PDF, pdf-lib pour écrire les PDF, SheetJS pour
   XLSX, PptxGenJS pour PPTX, fflate pour les conteneurs Office/ODT/EPUB,
   mammoth pour DOCX -> HTML, marked pour Markdown, html2canvas + jsPDF pour
   le rendu HTML vers PDF. Tout reste dans le navigateur. */

import {
  baseName, withExtension, decodeText, encodeText, ConversionError, toBase64, fromBase64, output,
} from './core.js';
import {
  xmlEscape, htmlEscape, clamp, makePdfSanitizer, wrapLines, setPdfMetadata, resolvePageSetup,
  blocksToPdf, tableSheetsToPdf, chooseDelimiter, parseCsvText, csvStringify, parseRtfText,
  buildDocxBytes, buildOdtBytes, buildEpubBytes, PAGE_A4,
} from './doc-core.js';

const MAX_PDF_PAGES = 200;
const MAX_ARCHIVE_ENTRIES = 2000;
const MAX_ARCHIVE_TOTAL = 250 * 1024 * 1024;
const MAX_HTML_RENDER_BYTES = 15 * 1024 * 1024;
const MAX_HTML_PDF_PAGES = 20;
const MAX_CANVAS_PIXELS = 32_000_000;

const tick = (progress, value) => { try { progress?.(clamp(value, 0, 1)); } catch { /* ignore */ } };

/* ==========================================================================
   Accès aux documents PDF (PDF.js)
   ========================================================================== */

let pdfjsPromise = null;
async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

async function openPdf(bytes) {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: false,
  });
  try {
    const doc = await task.promise;
    return { doc, task, pdfjs };
  } catch (error) {
    await task.destroy().catch(() => {});
    const name = error?.name || '';
    if (name === 'PasswordException') throw new ConversionError('Ce PDF est protégé par un mot de passe. Retirez-le d’abord (par exemple avec « Unlock My File »), puis réessayez.');
    throw new ConversionError('PDF illisible ou endommagé. Vérifiez le fichier ou essayez de le réenregistrer.');
  }
}

function cleanPdfMeta(info) {
  const pick = (value) => (typeof value === 'string' ? value.trim() : '');
  return {
    title: pick(info?.Title),
    author: pick(info?.Author),
    subject: pick(info?.Subject),
    keywords: pick(info?.Keywords),
  };
}

/** Extrait les pages, le texte et les positions des éléments de texte. */
async function extractPdf(bytes, { onProgress, maxPages = MAX_PDF_PAGES } = {}) {
  const { doc, task, pdfjs } = await openPdf(bytes);
  try {
    const totalPages = doc.numPages;
    const limit = Math.min(totalPages, maxPages);
    let metadata = {};
    try {
      const meta = await doc.getMetadata();
      metadata = cleanPdfMeta(meta?.info);
    } catch { /* métadonnées facultatives */ }
    const pages = [];
    for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      let content = { items: [] };
      try { content = await page.getTextContent(); } catch { /* page sans texte */ }
      const items = [];
      for (const item of content.items || []) {
        if (typeof item.str !== 'string' || !item.str.trim()) continue;
        const base = item.transform || [1, 0, 0, 1, 0, 0];
        let tx;
        try { tx = pdfjs.Util.transform(viewport.transform, base); } catch { tx = base; }
        const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(base[3]) || Math.abs(base[0]) || 10;
        const x = tx[4] ?? 0;
        const y = (tx[5] ?? 0) - fontHeight * 0.82;
        const w = Math.max(0, Number(item.width) || 0);
        items.push({ text: item.str, x, y, w, h: Math.max(1, fontHeight), fontName: item.fontName || '', hasEOL: Boolean(item.hasEOL) });
      }
      pages.push({ number: pageNumber, width: viewport.width, height: viewport.height, rotation: page.rotate || 0, items, raw: content.items || [] });
      page.cleanup?.();
      onProgress?.((pageNumber / limit) * 0.55);
    }
    return { pages, numPages: totalPages, totalPages, truncated: totalPages > limit, metadata };
  } finally {
    await task.destroy().catch(() => {});
  }
}

/* ----------------------- Mise en lignes et colonnes ----------------------- */

const joinItems = (items, thresholdFactor) => {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let text = '';
  let prevEnd = null;
  let prevH = 10;
  for (const item of sorted) {
    if (prevEnd !== null) {
      const gap = item.x - prevEnd;
      const threshold = Math.max(1.1, Math.min(item.h, prevH) * thresholdFactor);
      if (gap > threshold && !/\s$/.test(text) && !/^\s/.test(item.text)) text += ' ';
    }
    text += item.text;
    prevEnd = Math.max(prevEnd ?? -Infinity, item.x + item.w);
    prevH = item.h;
  }
  return text.replace(/[ \t]+/g, ' ').replace(/\u00a0/g, ' ').trim();
};

function buildLines(items) {
  const sorted = items
    .filter((item) => item.text && item.text.trim())
    .map((item) => ({ ...item, center: item.y + item.h / 2 }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    let best = null;
    let bestDist = Infinity;
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i -= 1) {
      const line = lines[i];
      const dist = Math.abs(item.center - line.center);
      const tol = Math.max(2.4, Math.max(item.h, line.h) * 0.46);
      if (dist <= tol && dist < bestDist) { best = line; bestDist = dist; }
    }
    if (best) {
      const count = best.items.length;
      best.items.push(item);
      best.center = (best.center * count + item.center) / (count + 1);
      best.y = Math.min(best.y, item.y);
      best.h = Math.max(best.h, item.h);
      best.maxFont = Math.max(best.maxFont, item.h);
    } else {
      lines.push({ center: item.center, y: item.y, h: item.h, maxFont: item.h, items: [item] });
    }
  }
  lines.sort((a, b) => a.y - b.y || a.items[0].x - b.items[0].x);
  return lines.map((line) => {
    const ordered = [...line.items].sort((a, b) => a.x - b.x);
    const text = joinItems(ordered, 0.14);
    // Cellules : grands écarts horizontaux.
    const cells = [];
    let current = [];
    let prevEnd = null;
    let prevH = line.h;
    for (const item of ordered) {
      if (prevEnd !== null) {
        const gap = item.x - prevEnd;
        if (gap > Math.max(6, line.h * 0.9)) {
          if (current.length) cells.push({ x0: current[0].x, x1: prevEnd, text: joinItems(current, 0.14) });
          current = [];
        }
      }
      current.push(item);
      prevEnd = Math.max(prevEnd ?? -Infinity, item.x + item.w);
      prevH = item.h;
    }
    if (current.length) cells.push({ x0: current[0].x, x1: prevEnd, text: joinItems(current, 0.14) });
    const nonEmptyCells = cells.filter((cell) => cell.text);
    return {
      y: line.y, h: line.h, maxFont: line.maxFont, center: line.center,
      x: ordered[0]?.x ?? 0, xEnd: prevEnd ?? 0, text, items: ordered, cells: nonEmptyCells, prevH,
    };
  }).filter((line) => line.text);
}

function bodyFontOf(items) {
  const entries = items
    .filter((item) => item.text.trim().length)
    .map((item) => ({ h: item.h, weight: item.text.trim().length }))
    .sort((a, b) => a.h - b.h);
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!total) return 11;
  let acc = 0;
  for (const entry of entries) {
    acc += entry.weight;
    if (acc >= total / 2) return entry.h;
  }
  return entries[entries.length - 1].h;
}

function analyzePage(page) {
  const lines = buildLines(page.items);
  const bodyFont = bodyFontOf(page.items) || 11;
  return { ...page, lines, bodyFont, rawItems: page.items };
}

function analyzePdf(data) {
  return { ...data, pages: data.pages.map(analyzePage) };
}

function pagePlainText(page) {
  return page.lines.map((line) => line.text).join('\n').trim();
}

/** Transforme les lignes d’une page en blocs (titres, paragraphes, listes). */
function pageToBlocks(page) {
  const blocks = [];
  const body = page.bodyFont || 11;
  let paragraph = null;
  const flush = () => {
    if (paragraph) {
      blocks.push({ type: 'p', text: paragraph.text.trim() });
      paragraph = null;
    }
  };
  for (const line of page.lines) {
    const text = line.text.trim();
    if (!text) continue;
    const isHeading = line.maxFont >= body * 1.26 && text.length <= 150;
    const bullet = /^([•●▪◦‣∙·*–-]|\d{1,2}[.)])\s+(.+)$/.exec(text);
    if (isHeading) {
      flush();
      blocks.push({ type: line.maxFont >= body * 1.65 ? 'h1' : line.maxFont >= body * 1.36 ? 'h2' : 'h3', text });
      continue;
    }
    if (bullet) {
      flush();
      blocks.push({ type: 'li', text: bullet[2].trim(), ordered: /\d/.test(bullet[1]) });
      continue;
    }
    if (!paragraph) {
      paragraph = { type: 'p', text, lastY: line.y, lastH: line.h, lastX: line.x, lastFont: line.h };
      continue;
    }
    const gap = line.y - (paragraph.lastY + paragraph.lastH);
    const sameIndent = Math.abs(line.x - paragraph.lastX) <= Math.max(14, body * 1.8);
    const continues = gap <= Math.max(line.h, paragraph.lastFont) * 0.8 && sameIndent;
    if (continues) {
      if (/[-\u00ad]$/.test(paragraph.text)) paragraph.text = paragraph.text.replace(/[-\u00ad]$/, '') + text;
      else paragraph.text += ` ${text}`;
      paragraph.lastY = line.y;
      paragraph.lastH = line.h;
      paragraph.lastFont = line.h;
    } else {
      flush();
      paragraph = { type: 'p', text, lastY: line.y, lastH: line.h, lastX: line.x, lastFont: line.h };
    }
  }
  flush();
  return blocks.filter((block) => block.text);
}

/* ---------------------- Extraction heuristique de tableaux --------------- */

function pageTable(page) {
  const candidates = page.lines.filter((line) => line.cells.length >= 2);
  const body = page.bodyFont || 11;
  if (!candidates.length) return { rows: [], cols: 0, candidateLines: 0, totalLines: page.lines.length };
  const tol = Math.max(10, body * 1.25);
  const anchors = [];
  for (const line of candidates) {
    for (const cell of line.cells) {
      if (!cell.text) continue;
      let best = null;
      let bestDist = Infinity;
      for (const anchor of anchors) {
        const dist = Math.abs(cell.x0 - anchor.mean);
        if (dist <= tol && dist < bestDist) { best = anchor; bestDist = dist; }
      }
      if (best) {
        best.count += 1;
        best.mean += (cell.x0 - best.mean) / best.count;
        best.min = Math.min(best.min, cell.x0);
        best.max = Math.max(best.max, cell.x1);
      } else {
        anchors.push({ mean: cell.x0, count: 1, min: cell.x0, max: cell.x1 });
      }
    }
  }
  anchors.sort((a, b) => a.mean - b.mean);
  const cols = anchors.length;
  if (cols < 2) return { rows: [], cols, candidateLines: candidates.length, totalLines: page.lines.length };
  const rows = [];
  for (const line of candidates) {
    const row = new Array(cols).fill('');
    for (const cell of line.cells) {
      if (!cell.text) continue;
      let idx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < anchors.length; c += 1) {
        const dist = Math.abs(cell.x0 - anchors[c].mean);
        if (dist < bestDist) { bestDist = dist; idx = c; }
      }
      row[idx] = row[idx] ? `${row[idx]} ${cell.text}` : cell.text;
    }
    while (row.length && !row[row.length - 1]) row.pop();
    if (row.some((value) => value.trim())) rows.push(row);
  }
  return { rows, cols, candidateLines: candidates.length, totalLines: page.lines.length };
}

function tablesFromPdf(data) {
  const pageTables = data.pages.map((page) => ({ number: page.number, ...pageTable(page) }));
  const nonEmpty = pageTables.filter((table) => table.rows.length);
  const maxCols = Math.max(0, ...nonEmpty.map((table) => table.cols));
  const totalRows = nonEmpty.reduce((sum, table) => sum + table.rows.length, 0);
  const credible = maxCols >= 2 && totalRows >= 2 && nonEmpty.some((table) => table.rows.filter((row) => row.filter(Boolean).length >= 2).length >= 2);
  return { pageTables, nonEmpty, maxCols, totalRows, credible };
}

/* ==========================================================================
   Rendu PDF (Canvas)
   ========================================================================== */

const canvasToBytes = (canvas, mime = 'image/png', quality = 0.92) => new Promise((resolve, reject) => {
  canvas.toBlob(async (blob) => {
    if (!blob) { reject(new ConversionError('Le navigateur n’a pas pu créer l’image.')); return; }
    if (mime === 'image/webp' && blob.type !== 'image/webp') {
      reject(new ConversionError('Votre navigateur ne prend pas en charge l’encodage WebP. Utilisez Chrome, Edge, Firefox ou Safari récent.'));
      return;
    }
    resolve(new Uint8Array(await blob.arrayBuffer()));
  }, mime, quality);
});

async function renderPdfPage(doc, pageNumber, requestedScale) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  let scale = Math.max(0.25, Math.min(4, Number(requestedScale) || 1.5));
  const pixels = base.width * base.height * scale * scale;
  let reduced = false;
  if (pixels > MAX_CANVAS_PIXELS) {
    scale = Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height));
    reduced = true;
  }
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  page.cleanup?.();
  return { canvas, reduced, scale };
}

async function withPdfDocument(bytes, fn) {
  const { doc, task } = await openPdf(bytes);
  try {
    return await fn(doc);
  } finally {
    await task.destroy().catch(() => {});
  }
}

/* ==========================================================================
   Rendu HTML -> PDF (iframe isolé + html2canvas + jsPDF)
   ========================================================================== */

const BASE_DOC_CSS = `
html,body{margin:0;padding:0;background:#fff;color:#111}
body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;padding:34px 38px;overflow-wrap:break-word}
*,*::before,*::after{box-sizing:border-box}
img{max-width:100%;height:auto}
table{border-collapse:collapse;width:100%;margin:0 0 12px}
th,td{border:1px solid #9a9a9a;padding:5px 7px;text-align:left;vertical-align:top;font-size:0.92em}
h1,h2,h3,h4{line-height:1.25;margin:0.9em 0 0.45em}
h1{font-size:1.8em}h2{font-size:1.45em}h3{font-size:1.2em}
p{margin:0 0 0.65em}
pre{white-space:pre-wrap;word-break:break-word;background:#f4f4f2;padding:8px;border-radius:4px;font-size:12px}
code{font-family:Consolas,"Liberation Mono",monospace;font-size:0.92em}
blockquote{margin:0 0 0.8em;padding:2px 0 2px 12px;border-left:3px solid #c9c3b5;color:#444}
a{color:#1d4ed8}
hr{border:0;border-top:1px solid #ccc;margin:14px 0}
ul,ol{margin:0 0 0.7em;padding-left:1.5em}
li{margin-bottom:0.2em}
`.trim();

function sanitizeCssText(css) {
  return String(css || '')
    .replace(/@import[^;]+;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/behavior\s*:[^;]+;?/gi, '')
    .replace(/-moz-binding\s*:[^;]+;?/gi, '')
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, url) => (/^data:image\//i.test(url.trim()) ? match : 'none'))
    .replace(/<\/style/gi, '<\\/style');
}

function sanitizeHtmlDocument(html, { title = 'Document', extraCss = '' } = {}) {
  const source = String(html ?? '');
  if (source.length > MAX_HTML_RENDER_BYTES) throw new ConversionError('La page HTML est trop volumineuse pour un rendu PDF dans le navigateur (15 Mo maximum).');
  const doc = new DOMParser().parseFromString(source, 'text/html');
  doc.querySelectorAll('script, noscript, iframe, frame, frameset, object, embed, applet, form, input, button, select, textarea, link, base, audio, video, source, track, canvas, dialog, meta, template').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    if (el.localName === 'foreignobject') { el.remove(); return; }
    for (const attribute of [...el.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value;
      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset' || name === 'formaction' || name === 'action' || name === 'ping' || name === 'background' || name === 'poster') {
        el.removeAttribute(attribute.name);
        continue;
      }
      if (name === 'href' || name === 'xlink:href') {
        if (/^\s*(javascript|vbscript|data:text\/html)/i.test(value)) el.removeAttribute(attribute.name);
        else if (el.localName === 'image' && !/^data:image\//i.test(value.trim()) && !value.trim().startsWith('#')) el.removeAttribute(attribute.name);
        continue;
      }
      if (name === 'src') {
        if (!/^data:image\//i.test(value.trim())) {
          if (el.localName === 'img') el.remove();
          else el.removeAttribute(attribute.name);
        }
        continue;
      }
      if (name === 'style') el.setAttribute('style', sanitizeCssText(value));
    }
  });
  doc.querySelectorAll('style').forEach((styleEl) => { styleEl.textContent = sanitizeCssText(styleEl.textContent || ''); });
  const head = doc.head || doc.documentElement.insertBefore(doc.createElement('head'), doc.body);
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:");
  const base = doc.createElement('style');
  base.textContent = `${BASE_DOC_CSS}\n${extraCss || ''}`;
  head.insertBefore(charset, head.firstChild);
  head.insertBefore(csp, charset.nextSibling);
  head.insertBefore(base, csp.nextSibling);
  const titleEl = doc.querySelector('title') || doc.createElement('title');
  titleEl.textContent = title || 'Document';
  if (!titleEl.parentNode) head.appendChild(titleEl);
  doc.querySelectorAll('title').forEach((el) => { if (el !== titleEl) el.remove(); });
  const bodyText = (doc.body?.textContent || '').trim();
  if (!bodyText && !doc.body?.querySelector('img, svg, table, hr')) {
    throw new ConversionError('Le document HTML est vide : il n’y a rien à convertir en PDF.');
  }
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

async function waitForIframeResources(iframe, timeoutMs = 9000) {
  await new Promise((resolve) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    iframe.addEventListener('load', done, { once: true });
    setTimeout(done, timeoutMs);
  });
  const idoc = iframe.contentDocument;
  if (!idoc) return null;
  try { await Promise.race([idoc.fonts?.ready, new Promise((resolve) => setTimeout(resolve, 4000))]); } catch { /* ignore */ }
  const images = Array.from(idoc.images || []);
  await Promise.all(images.map((img) => {
    if (img.complete) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, 5000);
    });
  }));
  return idoc;
}

async function renderHtmlToPdf(html, {
  title = 'Document', meta = {}, keepMetadata = true, pageSetup = 'a4-portrait', progress,
} = {}) {
  if (typeof document === 'undefined') throw new ConversionError('Le rendu HTML vers PDF nécessite un navigateur.');
  const setup = resolvePageSetup(pageSetup);
  const pageHeightPx = Math.round((setup.widthPx * setup.pageH) / setup.pageW);
  const safeHtml = sanitizeHtmlDocument(html, { title });
  tick(progress, 0.1);

  const [{ default: html2canvas }, jsPdfModule] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const JsPDF = jsPdfModule.jsPDF || jsPdfModule.default;
  if (!html2canvas || !JsPDF) throw new ConversionError('Les bibliothèques de rendu PDF n’ont pas pu être chargées.');

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-same-origin');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  Object.assign(iframe.style, {
    position: 'fixed', left: '-12000px', top: '0', width: `${setup.widthPx}px`, height: `${pageHeightPx}px`,
    border: '0', background: '#ffffff', opacity: '0', pointerEvents: 'none', zIndex: '-1',
  });
  iframe.srcdoc = safeHtml;
  document.body.appendChild(iframe);

  let canvas = null;
  try {
    const idoc = await waitForIframeResources(iframe);
    if (!idoc || !idoc.body) throw new ConversionError('Le rendu HTML n’a pas pu démarrer dans le navigateur.');
    // Force le corps à la largeur de page et mesure la hauteur réelle.
    iframe.style.height = '100px';
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const measure = () => Math.max(idoc.documentElement.scrollHeight || 0, idoc.body.scrollHeight || 0, idoc.body.offsetHeight || 0);
    let contentHeight = Math.max(measure(), pageHeightPx);
    const maxHeight = pageHeightPx * MAX_HTML_PDF_PAGES;
    if (contentHeight > maxHeight) {
      throw new ConversionError(`Le document HTML dépasse ${MAX_HTML_PDF_PAGES} pages A4. Réduisez son contenu ou sa largeur pour le convertir dans le navigateur.`);
    }
    iframe.style.height = `${contentHeight}px`;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    contentHeight = Math.min(maxHeight, Math.max(measure(), pageHeightPx));
    tick(progress, 0.35);

    const pixelBudget = 28_000_000;
    const scale = Math.max(0.8, Math.min(2, Math.sqrt(pixelBudget / Math.max(1, setup.widthPx * contentHeight))));
    canvas = await html2canvas(idoc.body, {
      scale, backgroundColor: '#ffffff', useCORS: false, allowTaint: false, logging: false,
      windowWidth: setup.widthPx, windowHeight: contentHeight, width: setup.widthPx, height: contentHeight,
      scrollX: 0, scrollY: 0, imageTimeout: 5000, removeContainer: true,
    });
    tick(progress, 0.72);

    const sliceHeight = Math.max(1, Math.round((canvas.width * setup.pageH) / setup.pageW));
    const pageCount = Math.max(1, Math.min(MAX_HTML_PDF_PAGES, Math.ceil(canvas.height / sliceHeight - 0.01)));
    const pdf = new JsPDF({
      orientation: setup.pageW > setup.pageH ? 'landscape' : 'portrait',
      unit: 'pt', format: [setup.pageW, setup.pageH], compress: true,
    });
    try {
      pdf.setProperties({
        title: keepMetadata ? String(meta.title || title || '') : '',
        author: keepMetadata ? String(meta.author || '') : '',
        subject: keepMetadata ? String(meta.subject || '') : '',
        creator: 'Boussole',
      });
    } catch { /* facultatif */ }

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeight;
    const sctx = sliceCanvas.getContext('2d');
    for (let index = 0; index < pageCount; index += 1) {
      sctx.fillStyle = '#ffffff';
      sctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sctx.drawImage(canvas, 0, index * sliceHeight, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
      const dataUrl = sliceCanvas.toDataURL('image/jpeg', 0.93);
      if (index === 0) pdf.addImage(dataUrl, 'JPEG', 0, 0, setup.pageW, setup.pageH, undefined, 'FAST');
      else { pdf.addPage([setup.pageW, setup.pageH], setup.pageW > setup.pageH ? 'landscape' : 'portrait'); pdf.addImage(dataUrl, 'JPEG', 0, 0, setup.pageW, setup.pageH, undefined, 'FAST'); }
      tick(progress, 0.72 + ((index + 1) / pageCount) * 0.26);
    }
    const bytes = new Uint8Array(pdf.output('arraybuffer'));
    return { bytes, pages: pageCount };
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Le rendu HTML vers PDF a échoué. Simplifiez les styles (polices spéciales, filtres, contenus très longs) ou essayez avec une page plus simple.');
  } finally {
    canvas = null;
    iframe.remove();
  }
}

/* ==========================================================================
   Conteneurs ZIP (Office / ODT / EPUB)
   ========================================================================== */

async function safeUnzip(bytes, { maxEntries = MAX_ARCHIVE_ENTRIES, maxTotal = MAX_ARCHIVE_TOTAL } = {}) {
  const { unzipSync } = await import('fflate');
  let count = 0;
  let total = 0;
  let entries;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        count += 1;
        total += Number(file.originalSize) || 0;
        if (count > maxEntries) throw new ConversionError(`Document refusé : il contient plus de ${maxEntries} fichiers internes.`);
        if (total > maxTotal) throw new ConversionError('Document refusé : son contenu décompressé dépasse la limite de sécurité de 250 Mo.');
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Document illisible ou archive interne endommagée.');
  }
  return entries;
}

/** Résout un chemin relatif sans jamais sortir de la racine de l’archive. */
function resolveZipPath(basePath, relative) {
  let clean = String(relative || '').split('#')[0].split('?')[0].replace(/\\/g, '/');
  try { clean = decodeURIComponent(clean); } catch { /* garde tel quel */ }
  const parts = String(basePath || '').split('/').slice(0, -1).filter(Boolean);
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

const allEls = (root) => Array.from(root?.getElementsByTagName?.('*') || []);
const byLocal = (root, local) => allEls(root).filter((el) => el.localName === local);
const firstLocal = (root, local) => byLocal(root, local)[0] || null;
const childEls = (el, local) => Array.from(el?.children || []).filter((child) => child.localName === local);
const attrLocal = (el, local) => {
  for (const attribute of Array.from(el?.attributes || [])) {
    if (attribute.localName === local) return attribute.value;
  }
  return null;
};
const relIdOf = (el) => {
  for (const attribute of Array.from(el?.attributes || [])) {
    if (attribute.localName === 'id' && attribute.name !== 'id') return attribute.value;
  }
  return el?.getAttribute?.('r:id') || null;
};

function parseXmlDocument(text, label = 'Document XML') {
  const doc = new DOMParser().parseFromString(String(text || ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ConversionError(`${label} illisible : le XML interne est invalide.`);
  return doc;
}

function dataUrlFor(bytes, mime) {
  return `data:${mime};base64,${toBase64(bytes)}`;
}

const IMAGE_MIME_BY_EXT = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', tif: 'image/tiff', tiff: 'image/tiff',
};

function imageMimeForPath(path) {
  const ext = String(path || '').split('.').pop().toLowerCase();
  return IMAGE_MIME_BY_EXT[ext] || '';
}

/* ==========================================================================
   HTML par blocs (ODT / DOCX / EPUB)
   ========================================================================== */

function safeFontCssFromHtml(el) {
  // Retire les styles inline non sûrs (gérés par le sanitizer global du rendu).
  return '';
}

function htmlToBlocks(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const blocks = [];
  const pushText = (type, text, extra = {}) => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean) blocks.push({ type, text: clean, ...extra });
  };
  const imageBlocksFrom = (element) => {
    for (const img of Array.from(element.querySelectorAll('img'))) {
      const src = img.getAttribute('src') || '';
      if (/^data:image\//i.test(src)) blocks.push({ type: 'img', dataUrl: src, alt: img.getAttribute('alt') || '' });
    }
  };
  const walkList = (listEl) => {
    const ordered = listEl.localName === 'ol';
    for (const child of Array.from(listEl.children)) {
      if (child.localName !== 'li') continue;
      const clone = child.cloneNode(true);
      for (const nested of Array.from(clone.querySelectorAll('ul,ol'))) nested.remove();
      for (const img of Array.from(clone.querySelectorAll('img'))) img.remove();
      pushText('li', clone.textContent, { ordered });
      for (const nested of Array.from(child.children)) {
        if (nested.localName === 'ul' || nested.localName === 'ol') walkList(nested);
      }
    }
  };
  const walkTable = (tableEl) => {
    const rows = [];
    for (const tr of Array.from(tableEl.querySelectorAll('tr'))) {
      if (tr.closest('table') !== tableEl) continue;
      const cells = Array.from(tr.children).filter((cell) => cell.localName === 'td' || cell.localName === 'th');
      if (!cells.length) continue;
      rows.push(cells.map((cell) => String(cell.textContent || '').replace(/\s+/g, ' ').trim()));
    }
    if (rows.length) blocks.push({ type: 'table', rows });
  };
  const walk = (node) => {
    for (const el of Array.from(node.children || [])) {
      if (blocks.length > 6000) break;
      const tag = el.localName;
      if (/^h[1-6]$/.test(tag)) {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('img').forEach((img) => img.remove());
        pushText('h', clone.textContent, { level: Number(tag[1]) });
        imageBlocksFrom(el);
      } else if (tag === 'p') {
        const clone = el.cloneNode(true);
        const imgs = Array.from(clone.querySelectorAll('img'));
        clone.querySelectorAll('img').forEach((img) => img.remove());
        pushText('p', clone.textContent);
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          if (/^data:image\//i.test(src)) blocks.push({ type: 'img', dataUrl: src, alt: img.getAttribute('alt') || '' });
        }
        if (!clone.textContent.trim()) imageBlocksFrom(el);
      } else if (tag === 'ul' || tag === 'ol') {
        walkList(el);
      } else if (tag === 'table') {
        walkTable(el);
      } else if (tag === 'img') {
        const src = el.getAttribute('src') || '';
        if (/^data:image\//i.test(src)) blocks.push({ type: 'img', dataUrl: src, alt: el.getAttribute('alt') || '' });
      } else if (['div', 'section', 'article', 'main', 'header', 'footer', 'body', 'blockquote', 'pre', 'figure', 'figcaption', 'dl'].includes(tag)) {
        if (tag === 'blockquote' || tag === 'pre') {
          pushText('p', el.textContent);
        } else {
          walk(el);
        }
      } else {
        const text = String(el.textContent || '').trim();
        if (text) pushText('p', text);
        imageBlocksFrom(el);
      }
    }
  };
  walk(doc.body);
  return blocks;
}

/* ==========================================================================
   ODT -> HTML (pour PDF et DOCX)
   ========================================================================== */

const ODT_LENGTH_TO_PX = (value) => {
  const match = /^\s*(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)?\s*$/i.exec(String(value || ''));
  if (!match) return null;
  const n = Number(match[1]);
  const unit = (match[2] || 'cm').toLowerCase();
  const factor = { cm: 37.795, mm: 3.7795, in: 96, pt: 1.3333, pc: 16, px: 1 }[unit] || 1;
  return Math.max(1, Math.round(n * factor));
};

async function odtToHtml(bytes) {
  const entries = await safeUnzip(bytes);
  const contentBytes = entries['content.xml'];
  if (!contentBytes) throw new ConversionError('Document ODT illisible : le fichier content.xml est manquant.');
  const contentDoc = parseXmlDocument(decodeText(contentBytes), 'Document ODT');
  const styles = new Map();
  for (const styleEl of allEls(contentDoc).filter((el) => el.localName === 'style' && attrLocal(el, 'name'))) {
    const name = attrLocal(styleEl, 'name');
    const def = {};
    const textProps = byLocal(styleEl, 'text-properties')[0];
    if (textProps) {
      def.bold = /bold|^[6-9]00$/.test(attrLocal(textProps, 'font-weight') || '');
      def.italic = attrLocal(textProps, 'font-style') === 'italic';
      def.underline = /underline|line-through/.test(attrLocal(textProps, 'text-decoration') || '') || attrLocal(textProps, 'text-underline-style') === 'solid';
      const size = attrLocal(textProps, 'font-size');
      if (size && /pt|px|em|%/.test(size)) def.fontSize = size;
      const color = attrLocal(textProps, 'color');
      if (color && /^#[0-9a-f]{3,8}$/i.test(color)) def.color = color;
    }
    const paraProps = byLocal(styleEl, 'paragraph-properties')[0];
    if (paraProps) {
      const align = attrLocal(paraProps, 'text-align');
      if (align && ['left', 'center', 'right', 'justify'].includes(align)) def.align = align;
    }
    styles.set(name, def);
  }
  const listStyles = new Map();
  for (const listEl of allEls(contentDoc).filter((el) => el.localName === 'list-style' && attrLocal(el, 'name'))) {
    const ordered = Boolean(firstLocal(listEl, 'list-level-style-number'));
    listStyles.set(attrLocal(listEl, 'name'), ordered);
  }
  const imageCache = new Map();
  const readImage = (href) => {
    if (!href) return '';
    const clean = String(href).replace(/^\.\//, '').replace(/^\//, '');
    if (imageCache.has(clean)) return imageCache.get(clean);
    const entry = entries[clean];
    if (!entry) { imageCache.set(clean, ''); return ''; }
    const mime = imageMimeForPath(clean);
    if (!mime || mime === 'image/svg+xml') { imageCache.set(clean, ''); return ''; }
    if (entry.length > 20 * 1024 * 1024) { imageCache.set(clean, ''); return ''; }
    const url = dataUrlFor(entry, mime);
    imageCache.set(clean, url);
    return url;
  };
  const styleAttrFor = (name) => {
    const def = styles.get(name);
    if (!def) return '';
    const css = [];
    if (def.bold) css.push('font-weight:bold');
    if (def.italic) css.push('font-style:italic');
    if (def.underline) css.push('text-decoration:underline');
    if (def.fontSize) css.push(`font-size:${def.fontSize}`);
    if (def.color) css.push(`color:${def.color}`);
    return css.length ? ` style="${css.join(';')}"` : '';
  };
  const inline = (el) => {
    let out = '';
    for (const node of Array.from(el.childNodes || [])) {
      if (node.nodeType === 3) { out += htmlEscape(node.nodeValue || ''); continue; }
      if (node.nodeType !== 1) continue;
      const tag = node.localName;
      if (tag === 's' || tag === 'tab' || tag === 'line-break') {
        if (tag === 's') out += ' '.repeat(clamp(Number(attrLocal(node, 'c')) || 1, 1, 40));
        else if (tag === 'tab') out += '    ';
        else out += '<br/>';
      } else if (tag === 'a') {
        const href = attrLocal(node, 'href') || '';
        const inner = inline(node);
        out += /^(https?:|mailto:|#)/i.test(href) ? `<a href="${htmlEscape(href)}">${inner}</a>` : inner;
      } else if (tag === 'span') {
        out += `<span${styleAttrFor(attrLocal(node, 'style-name'))}>${inline(node)}</span>`;
      } else if (tag === 'frame' || tag === 'image') {
        const imageEl = tag === 'image' ? node : firstLocal(node, 'image');
        if (imageEl) {
          const src = readImage(attrLocal(imageEl, 'href'));
          if (src) {
            const frame = tag === 'frame' ? node : imageEl.parentNode;
            const width = ODT_LENGTH_TO_PX(attrLocal(frame, 'width'));
            const height = ODT_LENGTH_TO_PX(attrLocal(frame, 'height'));
            const dims = width && height ? ` width="${width}" height="${height}"` : '';
            out += `<img src="${src}"${dims} alt=""/>`;
          }
        }
      } else if (tag === 'note' || tag === 'annotation') {
        // Notes de bas de page non reprises.
      } else if (tag === 'list' || tag === 'table') {
        // Bloc imbriqué : traité par le parent, rien ici.
      } else {
        out += inline(node);
      }
    }
    return out;
  };
  const block = (el, depth = 0) => {
    if (depth > 6) return '';
    const tag = el.localName;
    if (tag === 'h') {
      const level = clamp(Number(attrLocal(el, 'outline-level')) || 1, 1, 6);
      return `<h${level}${styleAttrFor(attrLocal(el, 'style-name'))}>${inline(el)}</h${level}>`;
    }
    if (tag === 'p') {
      const def = styles.get(attrLocal(el, 'style-name')) || {};
      const align = def.align ? ` style="text-align:${def.align}"` : '';
      return `<p${align}>${inline(el) || '&nbsp;'}</p>`;
    }
    if (tag === 'list') {
      const ordered = listStyles.get(attrLocal(el, 'style-name')) || false;
      const items = [];
      for (const child of Array.from(el.children)) {
        if (child.localName === 'list-item' || child.localName === 'list-header') {
          let inner = '';
          for (const itemChild of Array.from(child.children)) {
            if (itemChild.localName === 'p' || itemChild.localName === 'h') inner += block(itemChild, depth + 1);
            else if (itemChild.localName === 'list') inner += block(itemChild, depth + 1);
            else if (itemChild.localName === 'table') inner += block(itemChild, depth + 1);
          }
          if (!inner) inner = `<p>${inline(child)}</p>`;
          items.push(`<li>${inner}</li>`);
        }
      }
      return `<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`;
    }
    if (tag === 'table') {
      const rows = [];
      let rowIndex = 0;
      for (const rowEl of byLocal(el, 'table-row')) {
        let tableParent = rowEl.parentNode;
        while (tableParent && tableParent.localName !== 'table') tableParent = tableParent.parentNode;
        if (tableParent && tableParent !== el) continue;
        const cells = [];
        for (const cell of Array.from(rowEl.children)) {
          if (cell.localName !== 'table-cell' && cell.localName !== 'covered-table-cell') continue;
          const repeat = clamp(Number(attrLocal(cell, 'number-columns-repeated')) || 1, 1, 24);
          const content = cell.localName === 'covered-table-cell' ? '' : Array.from(cell.children).map((child) => {
            if (['p', 'h', 'list'].includes(child.localName)) return block(child, depth + 1);
            if (['soft-page-break', 'annotation'].includes(child.localName)) return '';
            return `<p>${inline(child)}</p>`;
          }).join('');
          for (let r = 0; r < repeat; r += 1) cells.push(`<${rowIndex === 0 ? 'th' : 'td'}>${content || '&nbsp;'}</${rowIndex === 0 ? 'th' : 'td'}>`);
        }
        if (cells.length) { rows.push(`<tr>${cells.join('')}</tr>`); rowIndex += 1; }
      }
      return `<table>${rows.join('')}</table>`;
    }
    if (tag === 'section' || tag === 'soft-page-break' || tag === 'index-body' || tag === 'table-of-content') {
      return Array.from(el.children).map((child) => block(child, depth + 1)).join('');
    }
    if (tag === 'frame') return inline(el);
    return '';
  };
  const body = allEls(contentDoc).find((el) => el.localName === 'text' && el.parentNode?.localName === 'body')
    || firstLocal(contentDoc, 'body') || contentDoc.documentElement;
  const htmlParts = [];
  for (const child of Array.from(body.children || [])) {
    const rendered = block(child, 0);
    if (rendered) htmlParts.push(rendered);
  }
  // Les paragraphes ou images peuvent être encapsulés dans des sections.
  const innerHtml = htmlParts.join('\n').trim();
  if (!innerHtml || !(innerHtml.replace(/<[^>]+>/g, '').trim() || /<img\b/i.test(innerHtml))) {
    throw new ConversionError('Aucun contenu lisible n’a été trouvé dans ce document ODT.');
  }
  let meta = {};
  if (entries['meta.xml']) {
    try {
      const metaDoc = parseXmlDocument(decodeText(entries['meta.xml']), 'Métadonnées ODT');
      meta = {
        title: firstLocal(metaDoc, 'title')?.textContent?.trim() || '',
        author: firstLocal(metaDoc, 'creator')?.textContent?.trim() || '',
      };
    } catch { meta = {}; }
  }
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${htmlEscape(meta.title || 'Document ODT')}</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#111}
.doc{padding:4px 2px}
h1,h2,h3,h4{line-height:1.25;margin:.9em 0 .4em}
p{margin:0 0 .65em;line-height:1.45}
ul,ol{margin:0 0 .7em;padding-left:1.5em}
li{margin-bottom:.2em}
table{border-collapse:collapse;width:100%;margin:.7em 0 1em}
th,td{border:1px solid #8f8f8f;padding:4px 6px;vertical-align:top;font-size:.92em}
th{background:#f1eee6;font-weight:bold}
img{max-width:100%;height:auto}
</style></head><body><article class="doc">${innerHtml}</article></body></html>`;
  return { html, ...meta };
}

/* ==========================================================================
   EPUB -> HTML
   ========================================================================== */

function rewriteCssUrls(css, cssPath, entries) {
  let out = String(css || '').replace(/@import[^;]+;?/gi, '');
  out = out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, url) => {
    const value = String(url || '').trim();
    if (/^data:/i.test(value) || value.startsWith('#')) return match;
    if (/^(https?:)?\/\//i.test(value)) return 'none';
    const resolved = resolveZipPath(cssPath, value);
    const entry = entries[resolved];
    if (entry && imageMimeForPath(resolved)) return `url("${dataUrlFor(entry, imageMimeForPath(resolved))}")`;
    return 'none';
  });
  return sanitizeCssText(out);
}

async function epubToHtml(bytes) {
  const entries = await safeUnzip(bytes);
  let opfPath = '';
  if (entries['META-INF/container.xml']) {
    try {
      const container = parseXmlDocument(decodeText(entries['META-INF/container.xml']), 'Livre EPUB');
      const rootfile = firstLocal(container, 'rootfile');
      opfPath = attrLocal(rootfile, 'full-path') || '';
    } catch { opfPath = ''; }
  }
  if (!opfPath || !entries[opfPath]) {
    opfPath = Object.keys(entries).find((name) => name.toLowerCase().endsWith('.opf')) || '';
  }
  if (!opfPath || !entries[opfPath]) throw new ConversionError('Livre EPUB illisible : le fichier .opf est introuvable.');
  const opf = parseXmlDocument(decodeText(entries[opfPath]), 'Livre EPUB');
  const manifest = new Map();
  for (const item of byLocal(opf, 'item')) {
    const id = attrLocal(item, 'id');
    const href = attrLocal(item, 'href');
    if (id && href) manifest.set(id, { href, mediaType: attrLocal(item, 'media-type') || '', properties: attrLocal(item, 'properties') || '' });
  }
  const spine = byLocal(opf, 'itemref').map((item) => attrLocal(item, 'idref')).filter(Boolean);
  const chapters = [];
  const warnings = [];
  let rawToc = '';
  let cssAll = '';
  let truncated = false;
  for (let index = 0; index < spine.length; index += 1) {
    if (index >= 80) { truncated = true; break; }
    const item = manifest.get(spine[index]);
    if (!item) continue;
    const chapterPath = resolveZipPath(opfPath, item.href);
    const entry = entries[chapterPath];
    if (!entry) continue;
    if (/\.(xhtml|html?|xml)$/i.test(chapterPath) || /html/i.test(item.mediaType)) {
      const doc = new DOMParser().parseFromString(decodeText(entry), 'text/html');
      doc.querySelectorAll('script, style, iframe, object, embed, form, link, meta, base').forEach((el) => el.remove());
      // Images intégrées -> data URL, externes supprimées.
      for (const img of Array.from(doc.querySelectorAll('img, image'))) {
        const src = img.getAttribute('src') || img.getAttribute('xlink:href') || img.getAttribute('href') || '';
        if (/^data:image\//i.test(src)) continue;
        if (/^(https?:)?\/\//i.test(src) || !src) { img.remove(); continue; }
        const assetPath = resolveZipPath(chapterPath, src);
        const asset = entries[assetPath];
        const mime = imageMimeForPath(assetPath);
        if (asset && mime && asset.length < 15 * 1024 * 1024) {
          const url = dataUrlFor(asset, mime);
          if (img.localName === 'image') {
            img.setAttribute('href', url);
            img.removeAttribute('xlink:href');
          } else img.setAttribute('src', url);
        } else img.remove();
      }
      const bodyHtml = doc.body ? doc.body.innerHTML : '';
      if (bodyHtml.trim()) chapters.push({ title: doc.title || `Chapitre ${chapters.length + 1}`, html: bodyHtml });
    } else if (/css/i.test(item.mediaType) || /\.css$/i.test(chapterPath)) {
      cssAll += `\n${rewriteCssUrls(decodeText(entry), chapterPath, entries)}`;
    }
  }
  // Feuilles de style déclarées dans le manifeste et présentes dans l'archive.
  for (const item of manifest.values()) {
    if (!/css/i.test(item.mediaType) && !/\.css$/i.test(item.href)) continue;
    const cssPath = resolveZipPath(opfPath, item.href);
    if (entries[cssPath]) cssAll += `\n${rewriteCssUrls(decodeText(entries[cssPath]), cssPath, entries)}`;
  }
  if (!chapters.length) throw new ConversionError('Livre EPUB illisible : aucun chapitre lisible n’a été trouvé.');
  if (truncated) warnings.push('Le livre contient plus de 80 chapitres : seuls les 80 premiers ont été convertis.');
  let title = firstLocal(opf, 'title')?.textContent?.trim() || '';
  let author = firstLocal(opf, 'creator')?.textContent?.trim() || '';
  const readable = chapters.map((chapter, index) => `<section class="epub-chapter"${index ? ' style="break-before:page"' : ''}>${index ? '<hr class="chapter-sep"/>' : ''}${chapter.html}</section>`).join('\n');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${htmlEscape(title || 'Livre EPUB')}</title><style>
body{font-family:Georgia,"Times New Roman",serif;color:#161616;line-height:1.55}
.doc{padding:4px 2px}
img{max-width:100%;height:auto}
.chapter-sep{border:0;border-top:1px solid #ccc;margin:22px 0}
${cssAll.replace(/body\s*\{/gi, '.doc {').replace(/html\s*\{/gi, '.doc {')}
</style></head><body><article class="doc">${readable}</article></body></html>`;
  return { html, title, author, warnings };
}

/* ==========================================================================
   Opérations PDF
   ========================================================================== */

function ensureTextContent(data) {
  if (!data.pages.some((page) => page.lines.length)) {
    throw new ConversionError('Ce PDF ne contient pas de texte sélectionnable (document scanné ou uniquement composé d’images). Une reconnaissance optique de caractères (OCR) serait nécessaire ; elle n’est pas disponible dans cet outil.');
  }
}

function pdfBlocks(data) {
  const blocks = [];
  data.pages.forEach((page, index) => {
    if (index > 0) blocks.push({ type: 'pagebreak' });
    blocks.push(...pageToBlocks(page));
  });
  return blocks;
}

function escapeMarkdownText(text) {
  return String(text || '')
    .replace(/([\\`*_{}[\]()#+!|>~])/g, '\\$1')
    .replace(/^(\s*)(\d+)\./gm, '$1$2\\.');
}

function blocksToMarkdown(blocks) {
  const parts = [];
  for (const block of blocks) {
    if (block.type === 'pagebreak') { parts.push('---'); continue; }
    if (block.type === 'h1') parts.push(`# ${escapeMarkdownText(block.text)}`);
    else if (block.type === 'h2') parts.push(`## ${escapeMarkdownText(block.text)}`);
    else if (block.type === 'h3') parts.push(`### ${escapeMarkdownText(block.text)}`);
    else if (block.type === 'li') parts.push(`- ${escapeMarkdownText(block.text)}`);
    else if (block.text) parts.push(escapeMarkdownText(block.text));
  }
  return parts.join('\n\n').trim();
}

async function opPdfToDocx(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.72) }));
  ensureTextContent(data);
  tick(progress, 0.78);
  const blocks = pdfBlocks(data);
  const bytesOut = await buildDocxBytes(blocks, {
    title: (keep && data.metadata.title) || baseName(file.name),
    author: keep ? data.metadata.author : '',
  }, keep);
  tick(progress, 1);
  const warnings = [];
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'docx'), bytesOut, 'docx')], warnings };
}

async function opPdfToPptx(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const { doc, task } = await openPdf(bytes);
  try {
    const totalPages = doc.numPages;
    const limit = Math.min(totalPages, MAX_PDF_PAGES);
    const PptxModule = await import('pptxgenjs');
    const PptxGenJS = PptxModule.default || PptxModule;
    const pptx = new PptxGenJS();
    // Format de diapositive calé sur la première page.
    const firstPage = await doc.getPage(1);
    const firstViewport = firstPage.getViewport({ scale: 1 });
    let widthIn = firstViewport.width / 72;
    let heightIn = firstViewport.height / 72;
    const maxSide = 13.333;
    if (Math.max(widthIn, heightIn) > maxSide) {
      const factor = maxSide / Math.max(widthIn, heightIn);
      widthIn *= factor; heightIn *= factor;
    }
    widthIn = Math.max(2, widthIn); heightIn = Math.max(2, heightIn);
    pptx.defineLayout({ name: 'BoussolePDF', width: widthIn, height: heightIn });
    pptx.layout = 'BoussolePDF';
    try {
      const pdfInfo = (await doc.getMetadata().catch(() => null))?.info || {};
      pptx.title = keep ? (pdfInfo.Title || baseName(file.name)) : '';
      pptx.author = keep ? (pdfInfo.Author || '') : '';
      pptx.company = 'Boussole';
    } catch { /* facultatif */ }
    const scale = Math.max(1, Math.min(3, Number(options.pdfScale) || 1.5));
    const quality = clamp((Number(options.quality) || 90) / 100, 0.3, 1);
    let reducedOnce = false;
    let notesAdded = 0;
    for (let n = 1; n <= limit; n += 1) {
      const { canvas, reduced } = await renderPdfPage(doc, n, scale);
      if (reduced) reducedOnce = true;
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const slide = pptx.addSlide();
      slide.addImage({ data: dataUrl, x: 0, y: 0, w: widthIn, h: heightIn });
      // Texte extractible ajouté aux notes.
      try {
        const page = await doc.getPage(n);
        const content = await page.getTextContent();
        const lines = [];
        let current = '';
        for (const item of content.items || []) {
          if (typeof item.str !== 'string') continue;
          current += item.str;
          if (item.hasEOL) { if (current.trim()) lines.push(current.trim()); current = ''; }
          else current += ' ';
        }
        if (current.trim()) lines.push(current.trim());
        if (lines.length) { slide.addNotes(lines.join('\n')); notesAdded += 1; }
        page.cleanup?.();
      } catch { /* notes facultatives */ }
      canvas.width = 0; canvas.height = 0;
      tick(progress, 0.05 + (n / limit) * 0.85);
    }
    const out = await pptx.write({ outputType: 'uint8array' });
    tick(progress, 1);
    const warnings = [];
    if (totalPages > limit) warnings.push(`PDF tronqué : seules les ${limit} premières pages ont été converties en diapositives.`);
    if (reducedOnce) warnings.push('La résolution de certaines pages a été réduite pour rester dans les limites mémoire du navigateur.');
    if (!notesAdded) warnings.push('Aucun texte sélectionnable n’a été trouvé : les diapositives sont uniquement visuelles.');
    return { outputs: [output(withExtension(file.name, 'pptx'), out instanceof Uint8Array ? out : new Uint8Array(out), 'pptx')], warnings };
  } finally {
    await task.destroy().catch(() => {});
  }
}

async function opPdfToXlsx(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.7) }));
  ensureTextContent(data);
  tick(progress, 0.75);
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const warnings = ['Les colonnes et cellules sont déduites de la position du texte ; vérifiez le résultat.'];
  let sheetCount = 0;
  for (const page of data.pages) {
    if (!page.lines.length) continue;
    const table = pageTable(page);
    const rows = table.rows.length ? table.rows : page.lines.map((line) => [line.text]);
    const cols = Math.max(1, ...rows.map((row) => row.length));
    const aoa = rows.map((row) => Array.from({ length: cols }, (_, index) => row[index] ?? ''));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Largeurs de colonnes lisibles.
    ws['!cols'] = Array.from({ length: cols }, (_, col) => {
      let width = 8;
      for (const row of aoa.slice(0, 300)) width = Math.max(width, Math.min(52, String(row[col] ?? '').length + 2));
      return { wch: width };
    });
    const name = `Page ${sheetCount + 1}`.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, name);
    sheetCount += 1;
  }
  if (!sheetCount) throw new ConversionError('Aucune donnée exploitable n’a été trouvée dans ce PDF.');
  if (keep) {
    wb.Props = { Title: data.metadata.title || baseName(file.name), Author: data.metadata.author || '', CreatedDate: new Date() };
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  tick(progress, 1);
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'xlsx'), new Uint8Array(out), 'xlsx')], warnings };
}

async function opPdfToWebpOrSvg(file, bytes, options, progress, kind) {
  const scale = Math.max(1, Math.min(3, Number(options.pdfScale) || 1.5));
  const quality = clamp((Number(options.quality) || 90) / 100, 0.3, 1);
  const base = baseName(file.name);
  const outputs = [];
  let reduced = false;
  await withPdfDocument(bytes, async (doc) => {
    const total = doc.numPages;
    const limit = Math.min(total, MAX_PDF_PAGES);
    for (let n = 1; n <= limit; n += 1) {
      const rendered = await renderPdfPage(doc, n, scale);
      if (rendered.reduced) reduced = true;
      const { canvas } = rendered;
      if (kind === 'webp') {
        const outBytes = await canvasToBytes(canvas, 'image/webp', quality);
        outputs.push(output(`${base}-page-${n}.webp`, outBytes, 'webp'));
      } else {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><title>${xmlEscape(`${file.name} — page ${n}`)}</title><image width="${canvas.width}" height="${canvas.height}" href="${dataUrl}"/></svg>`;
        outputs.push(output(`${base}-page-${n}.svg`, encodeText(svg), 'svg'));
      }
      canvas.width = 0; canvas.height = 0;
      tick(progress, n / limit);
    }
  });
  const warnings = [];
  if (kind === 'svg') warnings.push('Chaque SVG contient une image bitmap encapsulée : le rendu est fidèle mais les tracés ne sont pas vectorisés.');
  if (reduced) warnings.push('La résolution de certaines pages a été réduite pour rester dans les limites mémoire du navigateur.');
  return { outputs, warnings };
}

async function opPdfToText(file, bytes, progress) {
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.85) }));
  ensureTextContent(data);
  const pages = data.pages.map((page) => pagePlainText(page));
  let text;
  if (pages.length > 1) {
    text = pages.map((pageText, index) => `----- Page ${index + 1} -----\n${pageText}`).join('\n\n');
  } else text = pages[0] || '';
  tick(progress, 1);
  const warnings = [];
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été extraites.`);
  return { outputs: [output(withExtension(file.name, 'txt'), encodeText(`${text}\n`), 'txt')], warnings };
}

async function opPdfToHtml(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.8) }));
  ensureTextContent(data);
  const k = 4 / 3;
  let renderedItems = 0;
  let skipped = 0;
  const sections = data.pages.map((page) => {
    const width = Math.max(1, page.width * k);
    const height = Math.max(1, page.height * k);
    const spans = [];
    for (const item of page.items) {
      if (renderedItems >= 60_000) { skipped += 1; continue; }
      renderedItems += 1;
      const fontPx = Math.max(1, item.h * k);
      spans.push(`<span style="left:${(item.x * k).toFixed(1)}px;top:${(item.y * k).toFixed(1)}px;font-size:${fontPx.toFixed(1)}px">${htmlEscape(item.text)}</span>`);
    }
    return `<section class="pdf-page" aria-label="Page ${page.number}" style="width:${width.toFixed(1)}px;height:${height.toFixed(1)}px">${spans.join('')}</section>`;
  });
  const title = (keep && data.metadata.title) || baseName(file.name);
  const authorMeta = keep && data.metadata.author ? `<meta name="author" content="${htmlEscape(data.metadata.author)}">` : '';
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${htmlEscape(title)}</title>${authorMeta}<style>
html,body{margin:0;padding:0;background:#e9e6de;color:#111}
body{font-family:Arial,Helvetica,sans-serif;padding:18px}
.pdf-page{position:relative;background:#fff;margin:0 auto 18px;box-shadow:0 2px 10px rgba(0,0,0,.18);overflow:hidden}
.pdf-page span{position:absolute;white-space:pre;line-height:1.08;color:#111;transform-origin:0 0}
@media print{body{background:#fff;padding:0}.pdf-page{margin:0;box-shadow:none;break-after:page}}
</style></head><body>${sections.join('\n')}</body></html>`;
  tick(progress, 1);
  const warnings = [];
  if (skipped) warnings.push('Une partie du texte a été omise (plus de 60 000 fragments de texte).');
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'html'), encodeText(html), 'html')], warnings };
}

async function opPdfToMarkdown(file, bytes, progress) {
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.8) }));
  ensureTextContent(data);
  const markdown = blocksToMarkdown(pdfBlocks(data));
  if (!markdown.trim()) throw new ConversionError('Aucun texte exploitable n’a été trouvé pour créer le Markdown.');
  tick(progress, 1);
  const warnings = [];
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'md'), encodeText(`${markdown}\n`), 'md')], warnings };
}

async function opPdfToEpub(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.65) }));
  ensureTextContent(data);
  const chapters = [];
  let chapterNumber = 0;
  for (const page of data.pages) {
    const blocks = pageToBlocks(page);
    if (!blocks.length) continue;
    chapterNumber += 1;
    const html = blocks.map((block) => {
      if (block.type === 'h1' || block.type === 'h2') return `<h2>${htmlEscape(block.text)}</h2>`;
      if (block.type === 'h3') return `<h3>${htmlEscape(block.text)}</h3>`;
      if (block.type === 'li') return `<p class="list-item">• ${htmlEscape(block.text)}</p>`;
      return `<p>${htmlEscape(block.text)}</p>`;
    }).join('\n');
    chapters.push({ title: `Page ${page.number}`, html });
  }
  if (!chapters.length) throw new ConversionError('Aucun texte n’a pu être organisé en chapitres EPUB.');
  tick(progress, 0.75);
  const title = (keep && data.metadata.title) || baseName(file.name);
  const epub = await buildEpubBytes({
    title, author: keep ? data.metadata.author : '', language: 'fr', chapters, keepMetadata: keep,
  });
  tick(progress, 1);
  const warnings = ['Chaque page du PDF devient un chapitre remis en page ; images et tableaux ne sont pas repris.'];
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'epub'), epub, 'epub')], warnings };
}

async function opPdfToCsv(file, bytes, options, progress) {
  const data = analyzePdf(await extractPdf(bytes, { onProgress: (p) => tick(progress, p * 0.7) }));
  ensureTextContent(data);
  const tables = tablesFromPdf(data);
  if (!tables.credible) {
    throw new ConversionError('Aucun tableau exploitable n’a été détecté dans ce PDF. Cette conversion fonctionne seulement si le texte est organisé en lignes et colonnes (texte sélectionnable). Pour un document rédigé en paragraphes, utilisez plutôt « PDF vers TXT » ou « PDF vers Word ».');
  }
  tick(progress, 0.8);
  const delimiter = chooseDelimiter(options.delimiter, '');
  const maxCols = tables.maxCols;
  const rows = [];
  for (const table of tables.nonEmpty) {
    for (const row of table.rows) {
      rows.push(Array.from({ length: maxCols }, (_, index) => row[index] ?? ''));
    }
  }
  const csv = `\uFEFF${csvStringify(rows, delimiter)}`;
  tick(progress, 1);
  const warnings = ['Les colonnes sont déduites des positions du texte : vérifiez le CSV obtenu avant de l’utiliser.'];
  if (tables.nonEmpty.length > 1) warnings.push(`Les tableaux de ${tables.nonEmpty.length} pages ont été concaténés dans le même fichier CSV.`);
  if (data.truncated) warnings.push(`PDF tronqué : seules les ${MAX_PDF_PAGES} premières pages ont été analysées.`);
  return { outputs: [output(withExtension(file.name, 'csv'), encodeText(csv), 'csv')], warnings };
}

/* ==========================================================================
   TIFF, PPTX, XLSX, texte, HTML, Markdown, RTF, ODT, DOCX, EPUB, CSV
   ========================================================================== */

async function opTiffToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const quality = clamp((Number(options.quality) || 90) / 100, 0.3, 1);
  if (typeof document === 'undefined') throw new ConversionError('La conversion TIFF vers PDF nécessite un navigateur.');
  let UTIF;
  try {
    const mod = await import('utif');
    UTIF = mod.default || mod;
  } catch {
    throw new ConversionError('Le décodeur TIFF n’a pas pu être chargé.');
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  let ifds;
  try { ifds = UTIF.decode(buffer); } catch { throw new ConversionError('Image TIFF illisible ou endommagée.'); }
  if (!ifds?.length) throw new ConversionError('Aucune image n’a été trouvée dans ce fichier TIFF.');
  const limit = Math.min(ifds.length, 100);
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  let converted = 0;
  for (let index = 0; index < limit; index += 1) {
    const ifd = ifds[index];
    try {
      UTIF.decodeImage(buffer, ifd);
      const rgba = UTIF.toRGBA8(ifd);
      if (!ifd.width || !ifd.height || !rgba?.length) continue;
      const width = ifd.width; const height = ifd.height;
      if (width * height > 45_000_000) throw new ConversionError(`La page TIFF ${index + 1} dépasse 45 mégapixels et ne peut pas être convertie dans le navigateur.`);
      const tmp = document.createElement('canvas');
      tmp.width = width; tmp.height = height;
      tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = width; pageCanvas.height = height;
      const ctx = pageCanvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(tmp, 0, 0);
      const jpg = await canvasToBytes(pageCanvas, 'image/jpeg', quality);
      const image = await pdf.embedJpg(jpg);
      // Page calée sur les proportions de l'image, plus grand côté = 841,89 pt.
      const factor = 841.89 / Math.max(width, height);
      const pw = Math.max(1, width * factor); const ph = Math.max(1, height * factor);
      const page = pdf.addPage([pw, ph]);
      page.drawImage(image, { x: 0, y: 0, width: pw, height: ph });
      converted += 1;
      tmp.width = 0; pageCanvas.width = 0;
    } catch (error) {
      if (error instanceof ConversionError) throw error;
      throw new ConversionError(`La page TIFF ${index + 1} n’a pas pu être décodée (compression TIFF exotique ou données corrompues).`);
    }
    tick(progress, (index + 1) / limit);
  }
  if (!converted) throw new ConversionError('Aucune page TIFF n’a pu être décodée.');
  setPdfMetadata(pdf, { title: keep ? baseName(file.name) : '' }, keep);
  const out = new Uint8Array(await pdf.save({ useObjectStreams: true }));
  const warnings = [];
  if (ifds.length > limit) warnings.push(`TIFF tronqué : seules les ${limit} premières pages ont été converties.`);
  return { outputs: [output(withExtension(file.name, 'pdf'), out, 'pdf')], warnings };
}

/* ----------------------------- PPTX -> PDF ------------------------------- */

const PPTX_SCHEME = {
  tx1: '000000', tx2: '44546A', bg1: 'FFFFFF', bg2: 'E7E6E6', dk1: '000000', lt1: 'FFFFFF',
  accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47',
  hlink: '0563C1', folHlink: '954F72',
};

const colorFromNode = (fillNode) => {
  if (!fillNode) return null;
  const srgb = firstLocal(fillNode, 'srgbClr');
  if (srgb) {
    const val = (attrLocal(srgb, 'val') || '').trim();
    if (/^[0-9a-f]{6}$/i.test(val)) return val;
  }
  const scheme = firstLocal(fillNode, 'schemeClr');
  if (scheme) {
    const val = attrLocal(scheme, 'val');
    if (PPTX_SCHEME[val]) return PPTX_SCHEME[val];
  }
  const sys = firstLocal(fillNode, 'sysClr');
  if (sys) {
    const val = attrLocal(sys, 'lastClr');
    if (/^[0-9a-f]{6}$/i.test(val || '')) return val;
  }
  return null;
};

function fillColorOf(container) {
  if (!container) return null;
  const fills = byLocal(container, 'solidFill');
  for (const fill of fills) {
    let ancestor = fill.parentNode;
    let isLine = false;
    while (ancestor && ancestor !== container) {
      if (ancestor.localName === 'ln') { isLine = true; break; }
      ancestor = ancestor.parentNode;
    }
    if (isLine) continue;
    const color = colorFromNode(fill);
    if (color) return color;
  }
  return null;
}

async function opPptxToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  if (typeof DOMParser === 'undefined') throw new ConversionError('La conversion PowerPoint vers PDF nécessite un navigateur.');
  const entries = await safeUnzip(bytes);
  const presEntry = entries['ppt/presentation.xml'];
  if (!presEntry) throw new ConversionError('Présentation PowerPoint illisible : ppt/presentation.xml est manquant.');
  const presDoc = parseXmlDocument(decodeText(presEntry), 'Présentation PowerPoint');
  const sldSz = firstLocal(presDoc, 'sldSz');
  let slideCx = Number(attrLocal(sldSz, 'cx')) || 12192000;
  let slideCy = Number(attrLocal(sldSz, 'cy')) || 6858000;
  if (slideCx <= 0 || slideCy <= 0) { slideCx = 12192000; slideCy = 6858000; }
  const relsMap = new Map();
  const presRelsPath = 'ppt/_rels/presentation.xml.rels';
  if (entries[presRelsPath]) {
    const relsDoc = parseXmlDocument(decodeText(entries[presRelsPath]), 'Relations PowerPoint');
    for (const rel of byLocal(relsDoc, 'Relationship')) {
      if (attrLocal(rel, 'Id')) relsMap.set(attrLocal(rel, 'Id'), attrLocal(rel, 'Target') || '');
    }
  }
  const slidePaths = [];
  for (const sldId of byLocal(presDoc, 'sldId')) {
    const rid = relIdOf(sldId);
    const target = rid ? relsMap.get(rid) : '';
    if (target) {
      const resolved = resolveZipPath('ppt/presentation.xml', target);
      if (entries[resolved]) slidePaths.push(resolved);
    }
  }
  if (!slidePaths.length) {
    // Repli : fichiers slideN.xml triés.
    for (const name of Object.keys(entries).filter((key) => /^ppt\/slides\/slide\d+\.xml$/.test(key)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))) slidePaths.push(name);
  }
  if (!slidePaths.length) throw new ConversionError('Aucune diapositive n’a été trouvée dans cette présentation PowerPoint.');
  const limit = Math.min(slidePaths.length, 120);
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const sanitizer = makePdfSanitizer();
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  // Échelle de page : 12700 EMU = 1 pt ; on plafonne à 1200 pt pour rester raisonnable.
  let baseWpt = slideCx / 12700; let baseHpt = slideCy / 12700;
  const pageScale = Math.min(1, 1200 / Math.max(baseWpt, baseHpt));
  const pageW = baseWpt * pageScale; const pageH = baseHpt * pageScale;
  const ptPerEmu = pageScale / 12700;
  let skippedImages = 0;
  let simplifiedTables = false;
  let emptySlides = 0;
  const colorCache = new Map();
  const pdfColor = (hex) => {
    if (!hex) return rgb(0, 0, 0);
    if (!colorCache.has(hex)) {
      const clean = hex.replace('#', '');
      colorCache.set(hex, rgb(parseInt(clean.slice(0, 2), 16) / 255, parseInt(clean.slice(2, 4), 16) / 255, parseInt(clean.slice(4, 6), 16) / 255));
    }
    return colorCache.get(hex);
  };
  const imageCache = new Map();
  const getImage = async (path) => {
    if (imageCache.has(path)) return imageCache.get(path);
    const entry = entries[path];
    if (!entry) { imageCache.set(path, null); return null; }
    try {
      const lower = path.toLowerCase();
      let img = null;
      if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) img = await pdf.embedJpg(entry);
      else if (lower.endsWith('.png')) img = await pdf.embedPng(entry);
      imageCache.set(path, img);
      return img;
    } catch {
      imageCache.set(path, null);
      return null;
    }
  };

  const drawTextBody = (page, txBody, rect, slideTransform) => {
    const paragraphs = childEls(txBody, 'p');
    if (!paragraphs.length) return false;
    const bodyPr = firstLocal(txBody, 'bodyPr');
    const anchor = attrLocal(bodyPr, 'anchor') || 't';
    const inset = (name, fallback) => {
      const raw = attrLocal(bodyPr, name);
      const value = raw !== null && raw !== '' ? Number(raw) : fallback;
      return (Number.isFinite(value) ? value : fallback) * slideTransform.a * ptPerEmu;
    };
    const inL = inset('lIns', 91440); const inR = inset('rIns', 91440);
    const inT = inset('tIns', 45720); const inB = inset('bIns', 45720);
    const boxX = rect.x + inL; const boxYTop = rect.y + inT;
    const boxW = Math.max(4, rect.w - inL - inR); const boxH = Math.max(4, rect.h - inT - inB);
    const prepared = [];
    let totalHeight = 0;
    for (const p of paragraphs) {
      const pPr = childEls(p, 'pPr')[0];
      const algn = attrLocal(pPr, 'algn') || 'l';
      const lvl = Number(attrLocal(pPr, 'lvl')) || 0;
      const bulletEl = pPr ? [...pPr.children].find((child) => child.localName === 'buChar' || child.localName === 'buAutoNum' || child.localName === 'buBlip') : null;
      let text = '';
      let maxSize = 18;
      let runBold = false; let runItalic = false; let runColor = null;
      const rPrs = [];
      for (const child of Array.from(p.children || [])) {
        if (child.localName === 'r' || child.localName === 'fld') {
          const t = firstLocal(child, 't');
          if (t) text += t.textContent || '';
          const rPr = childEls(child, 'rPr')[0];
          if (rPr) rPrs.push(rPr);
        } else if (child.localName === 'br') {
          text += '\n';
        }
      }
      const firstRPr = rPrs[0] || childEls(p, 'endParaRPr')[0];
      if (firstRPr) {
        const sz = Number(attrLocal(firstRPr, 'sz'));
        if (Number.isFinite(sz) && sz > 0) maxSize = sz / 100;
        const b = attrLocal(firstRPr, 'b');
        const i = attrLocal(firstRPr, 'i');
        runBold = b === '1' || b === 'true';
        runItalic = i === '1' || i === 'true';
        runColor = fillColorOf(firstRPr);
      }
      text = sanitizer.safe(text).replace(/\r/g, '');
      if (!text.trim()) { prepared.push({ empty: true, size: maxSize * pageScale }); totalHeight += maxSize * pageScale * 0.7; continue; }
      if (bulletEl) text = `${'  '.repeat(lvl)}• ${text}`;
      else if (lvl > 0) text = `${'  '.repeat(lvl)}${text}`;
      const font = runBold && runItalic ? fonts.boldItalic : runBold ? fonts.bold : runItalic ? fonts.italic : fonts.regular;
      const size = Math.max(5, Math.min(96, maxSize * pageScale));
      const lineHeight = size * 1.2;
      const indent = bulletEl ? Math.min(24, lvl * 12) : 0;
      const lines = wrapLines(text, font, size, Math.max(8, boxW - indent));
      const height = lines.length * lineHeight + 2 * pageScale;
      prepared.push({ lines, font, size, color: pdfColor(runColor || '000000'), algn, lineHeight, indent, height });
      totalHeight += height;
    }
    let y = anchor === 'ctr' ? boxYTop + Math.max(0, (boxH - totalHeight) / 2)
      : anchor === 'b' ? boxYTop + Math.max(0, boxH - totalHeight) : boxYTop;
    const yBottom = boxYTop + boxH;
    let drew = false;
    for (const para of prepared) {
      if (para.empty) { if (y < yBottom) y += para.size * 0.7; continue; }
      if (y > yBottom + 2) break;
      for (const line of para.lines) {
        if (y + para.size > yBottom + para.lineHeight * 0.5) break;
        if (!line) { y += para.lineHeight; continue; }
        let x = boxX + para.indent;
        let width = 0;
        try { width = para.font.widthOfTextAtSize(line, para.size); } catch { width = line.length * para.size * 0.5; }
        if (para.algn === 'ctr') x = boxX + Math.max(0, (boxW - width) / 2);
        else if (para.algn === 'r') x = boxX + Math.max(0, boxW - width);
        page.drawText(line, { x: Math.min(x, boxX + Math.max(0, boxW - 2)), y: pageH - y - para.size, size: para.size, font: para.font, color: para.color, maxWidth: Math.max(8, boxW - para.indent) });
        y += para.lineHeight;
        drew = true;
      }
      y += 2 * pageScale;
    }
    return drew;
  };

  const drawTable = (page, tbl, rect, slideTransform) => {
    const rows = byLocal(tbl, 'tr');
    if (!rows.length) return;
    const gridCols = byLocal(tbl, 'gridCol').map((col) => Number(attrLocal(col, 'w')) || 0);
    const totalGrid = gridCols.reduce((sum, value) => sum + value, 0) || 1;
    let yTop = rect.y;
    for (const row of rows) {
      const rowH = (Number(attrLocal(row, 'h')) || 0) * slideTransform.a * ptPerEmu || 18;
      if (yTop - rowH < rect.y - rect.h - 1) break;
      const cells = Array.from(row.children).filter((cell) => cell.localName === 'tc');
      let x = rect.x;
      for (let c = 0; c < cells.length; c += 1) {
        const cell = cells[c];
        const span = Math.max(1, Number(attrLocal(cell, 'gridSpan')) || 1);
        let colW = 0;
        for (let k = 0; k < span; k += 1) colW += ((gridCols[c + k] || totalGrid / cells.length) * slideTransform.a * ptPerEmu);
        if (!colW) colW = rect.w / cells.length;
        const fillColor = fillColorOf(cell);
        if (fillColor) page.drawRectangle({ x, y: pageH - yTop - rowH, width: colW, height: rowH, color: pdfColor(fillColor) });
        page.drawRectangle({ x, y: pageH - yTop - rowH, width: colW, height: rowH, borderColor: pdfColor('B0B0B0'), borderWidth: 0.5 });
        const txBody = firstLocal(cell, 'txBody');
        if (txBody) {
          const text = byLocal(txBody, 't').map((t) => t.textContent || '').join(' ').trim();
          if (text) {
            const safe = sanitizer.safe(text);
            const fontSize = 10 * pageScale;
            const lines = wrapLines(safe, fonts.regular, fontSize, Math.max(8, colW - 6));
            let lineTop = yTop + 4;
            for (const line of lines.slice(0, 3)) {
              if (line && lineTop + fontSize < yTop + rowH - 2) {
                page.drawText(line, { x: x + 3, y: pageH - lineTop - fontSize, size: fontSize, font: fonts.regular, color: pdfColor('111111') });
              }
              lineTop += fontSize * 1.2;
            }
          }
        }
        x += colW;
        c += span - 1;
      }
      yTop -= rowH;
    }
    simplifiedTables = true;
  };

  for (let index = 0; index < limit; index += 1) {
    const slidePath = slidePaths[index];
    const slideDoc = parseXmlDocument(decodeText(entries[slidePath]), 'Diapositive PowerPoint');
    const page = pdf.addPage([pageW, pageH]);
    let drewSomething = false;
    // Arrière-plan.
    const bg = firstLocal(slideDoc, 'bg');
    const bgColor = bg ? fillColorOf(bg) : null;
    if (bgColor) { page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: pdfColor(bgColor) }); drewSomething = true; }
    // Relations de la diapositive.
    const slideDir = slidePath.split('/').slice(0, -1).join('/');
    const slideName = slidePath.split('/').pop();
    const relsPath = `${slideDir}/_rels/${slideName}.rels`;
    const slideRels = new Map();
    if (entries[relsPath]) {
      try {
        const relsDoc = parseXmlDocument(decodeText(entries[relsPath]), 'Relations de diapositive');
        for (const rel of byLocal(relsDoc, 'Relationship')) {
          if (attrLocal(rel, 'Id')) slideRels.set(attrLocal(rel, 'Id'), resolveZipPath(slidePath, attrLocal(rel, 'Target') || ''));
        }
      } catch { /* relations facultatives */ }
    }
    const placeholderRect = (type) => {
      const t = String(type || '').toLowerCase();
      if (t === 'title' || t === 'ctrTitle') return { x: 0.06 * pageW, y: 0.07 * pageH, w: 0.88 * pageW, h: 0.18 * pageH };
      if (t === 'subTitle') return { x: 0.12 * pageW, y: 0.35 * pageH, w: 0.76 * pageW, h: 0.2 * pageH };
      if (['body', 'obj', 'chart', 'tbl', 'pic', 'dgm', 'media', 'clipArt', 'smartArt'].includes(t)) return { x: 0.08 * pageW, y: 0.28 * pageH, w: 0.84 * pageW, h: 0.62 * pageH };
      return { x: 0.12 * pageW, y: 0.2 * pageH, w: 0.76 * pageW, h: 0.6 * pageH };
    };
    const spTree = firstLocal(slideDoc, 'spTree');
    const visit = async (container, transform) => {
      for (const el of Array.from(container.children || [])) {
        const tag = el.localName;
        if (tag === 'grpSp') {
          const grpPr = childEls(el, 'grpSpPr')[0];
          const xfrm = grpPr ? childEls(grpPr, 'xfrm')[0] : null;
          let childTransform = transform;
          if (xfrm) {
            const off = childEls(xfrm, 'off')[0]; const ext = childEls(xfrm, 'ext')[0];
            const chOff = childEls(xfrm, 'chOff')[0]; const chExt = childEls(xfrm, 'chExt')[0];
            const offX = Number(attrLocal(off, 'x')) || 0; const offY = Number(attrLocal(off, 'y')) || 0;
            const extX = Number(attrLocal(ext, 'cx')) || 0; const extY = Number(attrLocal(ext, 'cy')) || 0;
            const chOffX = Number(attrLocal(chOff, 'x')) || 0; const chOffY = Number(attrLocal(chOff, 'y')) || 0;
            const chExtX = Number(attrLocal(chExt, 'cx')) || extX || 1; const chExtY = Number(attrLocal(chExt, 'cy')) || extY || 1;
            const rx = extX / chExtX; const ry = extY / chExtY;
            childTransform = {
              a: transform.a * rx, tx: transform.tx + transform.a * (offX - chOffX * rx),
              b: transform.b * ry, ty: transform.ty + transform.b * (offY - chOffY * ry),
            };
          }
          await visit(el, childTransform);
          continue;
        }
        if (!['sp', 'pic', 'graphicFrame', 'cxnSp'].includes(tag)) continue;
        // Transformation de la forme.
        const spPr = childEls(el, 'spPr')[0] || (tag === 'grpSp' ? null : null);
        let xfrm = spPr ? childEls(spPr, 'xfrm')[0] : null;
        if (!xfrm) xfrm = childEls(el, 'xfrm')[0] || firstLocal(el, 'xfrm');
        let rect;
        if (xfrm && childEls(xfrm, 'off')[0] && childEls(xfrm, 'ext')[0]) {
          const off = childEls(xfrm, 'off')[0]; const ext = childEls(xfrm, 'ext')[0];
          const x = Number(attrLocal(off, 'x')) || 0; const y = Number(attrLocal(off, 'y')) || 0;
          const cx = Number(attrLocal(ext, 'cx')) || 0; const cy = Number(attrLocal(ext, 'cy')) || 0;
          const xPt = (transform.a * x + transform.tx) * ptPerEmu;
          const yPt = (transform.b * y + transform.ty) * ptPerEmu;
          const wPt = Math.abs(cx * transform.a) * ptPerEmu;
          const hPt = Math.abs(cy * transform.b) * ptPerEmu;
          rect = { x: xPt, y: yPt, w: wPt, h: hPt };
        } else {
          const ph = firstLocal(el, 'ph');
          rect = placeholderRect(ph ? attrLocal(ph, 'type') : '');
          // Le repli s'exprime déjà en points de page : neutralise l'échelle de transformation.
          rect = { ...rect };
        }
        if (rect.w <= 0 || rect.h <= 0) continue;
        if (tag === 'sp') {
          const fill = fillColorOf(spPr);
          if (fill && spPr && byLocal(spPr, 'solidFill').length && !firstLocal(el, 'txBody')) {
            page.drawRectangle({ x: rect.x, y: pageH - rect.y - rect.h, width: rect.w, height: rect.h, color: pdfColor(fill) });
            drewSomething = true;
          } else if (fill && spPr && byLocal(spPr, 'solidFill').length) {
            page.drawRectangle({ x: rect.x, y: pageH - rect.y - rect.h, width: rect.w, height: rect.h, color: pdfColor(fill) });
            drewSomething = true;
          }
          const txBody = childEls(el, 'txBody')[0];
          if (txBody) {
            const drew = drawTextBody(page, txBody, rect, { ...transform, a: xfrm ? transform.a : 1, b: xfrm ? transform.b : 1 });
            if (drew) drewSomething = true;
          }
        } else if (tag === 'pic') {
          const blip = firstLocal(el, 'blip');
          const embedId = blip ? [...Array.from(blip.attributes)].find((a) => a.localName === 'embed')?.value : '';
          const target = embedId ? slideRels.get(embedId) : '';
          if (target) {
            const img = await getImage(target);
            if (img) {
              page.drawImage(img, { x: rect.x, y: pageH - rect.y - rect.h, width: rect.w, height: rect.h });
              drewSomething = true;
            } else skippedImages += 1;
          }
        } else if (tag === 'graphicFrame') {
          const tbl = firstLocal(el, 'tbl');
          if (tbl) {
            // Les coordonnées de tableau sont exprimées dans le repère EMU comme les formes.
            drawTable(page, tbl, rect, { ...transform, a: xfrm ? transform.a : 1 });
            drewSomething = true;
          }
        }
      }
    };
    if (spTree) await visit(spTree, { a: 1, tx: 0, b: 1, ty: 0 });
    if (!drewSomething) {
      emptySlides += 1;
      page.drawText(sanitizer.safe(`Diapositive ${index + 1} : aucun contenu texte ou image exploitable`), {
        x: 28, y: pageH / 2, size: Math.min(12, pageH / 30), font: fonts.italic, color: rgb(0.55, 0.55, 0.55), maxWidth: Math.max(40, pageW - 56),
      });
    }
    tick(progress, (index + 1) / limit);
  }
  const slideCount = slidePaths.length;
  if (keep) {
    setPdfMetadata(pdf, { title: baseName(file.name), author: '' }, true);
  } else setPdfMetadata(pdf, {}, false);
  const out = new Uint8Array(await pdf.save({ useObjectStreams: true }));
  const warnings = [];
  if (slideCount > limit) warnings.push(`Présentation tronquée : seules les ${limit} premières diapositives ont été converties.`);
  if (skippedImages) warnings.push(`${skippedImages} image(s) dans un format non pris en charge (EMF, WMF, GIF, WebP…) ont été ignorées.`);
  if (simplifiedTables) warnings.push('Les tableaux sont reproduits en grille simple ; les fusions et styles avancés peuvent différer.');
  if (sanitizer.count()) warnings.push(`${sanitizer.count()} caractère(s) non compatible(s) avec les polices PDF standard ont été remplacés.`);
  if (emptySlides) warnings.push(`${emptySlides} diapositive(s) ne contenaient aucun texte ni image exploitable.`);
  warnings.push('Les animations, transitions et effets avancés ne sont pas reproduits dans le PDF.');
  return { outputs: [output(withExtension(file.name, 'pdf'), out, 'pdf')], warnings };
}

/* ----------------------------- XLSX -> PDF ------------------------------- */

async function opXlsxToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const XLSX = await import('xlsx');
  let wb;
  try {
    wb = XLSX.read(bytes, { type: 'array', cellDates: true });
  } catch {
    throw new ConversionError('Classeur Excel XLSX illisible ou endommagé.');
  }
  if (!wb.SheetNames?.length) throw new ConversionError('Ce classeur ne contient aucune feuille de calcul.');
  tick(progress, 0.2);
  const warnings = [];
  const sheets = [];
  let totalRows = 0;
  let truncatedRows = 0;
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    let rows = [];
    try {
      rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
    } catch { rows = []; }
    rows = rows.map((row) => (Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : [String(row ?? '')]));
    if (rows.length > 3000) {
      truncatedRows += rows.length - 3000;
      rows = rows.slice(0, 3000);
    }
    totalRows += rows.length;
    sheets.push({ name: sheetName, rows });
  }
  if (!totalRows) throw new ConversionError('Ce classeur est vide : aucune donnée à mettre en page.');
  tick(progress, 0.5);
  const result = await tableSheetsToPdf(sheets, {
    fontSize: clamp(Number(options.fontSize) || 9, 6, 12),
    keepMetadata: keep,
    landscape: true,
    meta: {
      title: keep ? (wb.Props?.Title || baseName(file.name)) : '',
      author: keep ? (wb.Props?.Author || '') : '',
    },
  });
  tick(progress, 1);
  if (truncatedRows) warnings.push(`${truncatedRows} ligne(s) au-delà de 3 000 par feuille ont été omises.`);
  if (result.truncated) warnings.push('Certaines cellules ou colonnes trop larges ont été tronquées pour tenir sur la page.');
  if (result.truncatedColumns) warnings.push(`${result.truncatedColumns} colonne(s) au-delà de 24 n’ont pas été reprises.`);
  warnings.push('Les graphiques, images, couleurs et mises en forme conditionnelles ne sont pas reproduits ; les formules utilisent leur dernière valeur calculée.');
  if (result.replaced) warnings.push(`${result.replaced} caractère(s) non compatible(s) avec les polices PDF standard ont été remplacés.`);
  return { outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')], warnings };
}

/* ------------------------------ Texte -> PDF ----------------------------- */

async function opTxtToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const text = decodeText(bytes);
  if (!text.trim()) throw new ConversionError('Le fichier texte est vide.');
  tick(progress, 0.15);
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  for (const line of lines) {
    blocks.push({ type: 'p', text: line.replace(/\t/g, '    ') });
  }
  const result = await blocksToPdf(blocks, {
    fontSize: Number(options.fontSize) || 11,
    keepMetadata: keep,
    meta: { title: keep ? baseName(file.name) : '' },
  });
  tick(progress, 1);
  const warnings = [];
  if (result.replaced) warnings.push(`${result.replaced} caractère(s) non compatible(s) avec la police PDF standard (accents exotiques, cyrillique, arabe, emoji…) ont été remplacés par « ? ».`);
  return { outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')], warnings };
}

const MARKDOWN_CSS = `
.markdown-body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#181818}
.markdown-body h1{font-size:1.8em;border-bottom:1px solid #d8d4ca;padding-bottom:.2em}
.markdown-body h2{font-size:1.45em;border-bottom:1px solid #e4e0d6;padding-bottom:.15em}
.markdown-body h3{font-size:1.2em}
.markdown-body code{background:#f2f0ea;padding:1px 4px;border-radius:3px}
.markdown-body pre{background:#f4f2ec;padding:10px;border-radius:5px;overflow:hidden}
.markdown-body pre code{background:transparent;padding:0}
.markdown-body blockquote{border-left:4px solid #c9c2b2;margin:0 0 .8em;padding:4px 12px;color:#555}
.markdown-body table{margin:.8em 0}
.markdown-body th{background:#f1eee6}
.markdown-body img{max-width:100%}
`.trim();

async function opMarkdownToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const text = decodeText(bytes);
  if (!text.trim()) throw new ConversionError('Le fichier Markdown est vide.');
  const markedModule = await import('marked');
  const marked = markedModule.marked || markedModule.default || markedModule;
  let htmlBody;
  try {
    htmlBody = await marked.parse(text, { gfm: true, breaks: false });
  } catch {
    throw new ConversionError('Le Markdown n’a pas pu être analysé.');
  }
  const title = baseName(file.name);
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${htmlEscape(title)}</title><style>${MARKDOWN_CSS}</style></head><body><article class="markdown-body">${htmlBody}</article></body></html>`;
  tick(progress, 0.25);
  const result = await renderHtmlToPdf(html, {
    title, keepMetadata: keep, pageSetup: options.pageSetup, progress: (p) => tick(progress, 0.25 + p * 0.75),
  });
  return {
    outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')],
    warnings: ['Le rendu Markdown → PDF est enregistré en pages image (texte non sélectionnable) ; les images externes ne sont pas chargées et le HTML brut est neutralisé.'],
  };
}

async function opHtmlToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const html = decodeText(bytes);
  if (!html.trim()) throw new ConversionError('La page HTML est vide.');
  tick(progress, 0.1);
  const result = await renderHtmlToPdf(html, {
    title: baseName(file.name), keepMetadata: keep, pageSetup: options.pageSetup, progress: (p) => tick(progress, 0.1 + p * 0.9),
  });
  return {
    outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')],
    warnings: ['Le rendu HTML est enregistré en pages PDF image : le texte n’est pas sélectionnable. Scripts, iframes et ressources externes sont bloqués ; seules les images intégrées sont chargées.'],
  };
}

async function opRtfToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const parsed = parseRtfText(bytes);
  if (!parsed.paragraphs.length) throw new ConversionError('Aucun texte lisible n’a été trouvé dans ce document RTF.');
  tick(progress, 0.25);
  const blocks = parsed.paragraphs.map((paragraph) => ({ type: 'p', text: paragraph }));
  const result = await blocksToPdf(blocks, {
    fontSize: Number(options.fontSize) || 11,
    keepMetadata: keep,
    meta: { title: keep ? baseName(file.name) : '' },
  });
  tick(progress, 1);
  const warnings = ['Mise en forme RTF simplifiée : le texte et les paragraphes sont conservés, les images, tableaux, couleurs et polices ne sont pas repris.'];
  if (result.replaced) warnings.push(`${result.replaced} caractère(s) non compatible(s) avec la police PDF standard ont été remplacés.`);
  return { outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')], warnings };
}

async function opCsvToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const text = decodeText(bytes);
  if (!text.trim()) throw new ConversionError('Le fichier CSV est vide.');
  const delimiter = chooseDelimiter(options.delimiter, text);
  let rows = parseCsvText(text, delimiter);
  if (!rows.length) throw new ConversionError('Aucune ligne exploitable n’a été trouvée dans ce fichier CSV.');
  const warnings = [];
  if (rows.length > 3000) {
    warnings.push(`${rows.length - 3000} ligne(s) au-delà de 3 000 ont été omises.`);
    rows = rows.slice(0, 3000);
  }
  tick(progress, 0.35);
  const result = await tableSheetsToPdf([{ name: baseName(file.name), rows }], {
    fontSize: clamp(Number(options.fontSize) || 9, 6, 12),
    keepMetadata: keep,
    landscape: true,
    meta: { title: keep ? baseName(file.name) : '' },
  });
  tick(progress, 1);
  if (result.truncated) warnings.push('Certaines cellules ou colonnes trop larges ont été tronquées pour tenir sur la page.');
  if (result.truncatedColumns) warnings.push(`${result.truncatedColumns} colonne(s) au-delà de 24 n’ont pas été reprises.`);
  if (result.replaced) warnings.push(`${result.replaced} caractère(s) non compatible(s) avec les polices PDF standard ont été remplacés.`);
  return { outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')], warnings };
}

/* ---------------------- ODT / DOCX / EPUB -> PDF / Office ---------------- */

async function opOdtToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const parsed = await odtToHtml(bytes);
  tick(progress, 0.3);
  const result = await renderHtmlToPdf(parsed.html, {
    title: parsed.title || baseName(file.name), meta: { title: parsed.title || baseName(file.name), author: parsed.author || '' },
    keepMetadata: keep, pageSetup: options.pageSetup, progress: (p) => tick(progress, 0.3 + p * 0.7),
  });
  return {
    outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')],
    warnings: ['Le contenu ODT est rendu dans le navigateur puis enregistré en PDF image. En-têtes, pieds de page, champs, notes et styles avancés peuvent différer de LibreOffice.'],
  };
}

async function opOdtToDocx(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const parsed = await odtToHtml(bytes);
  tick(progress, 0.45);
  const blocks = htmlToBlocks(parsed.html);
  if (!blocks.length) throw new ConversionError('Aucun contenu convertible n’a été trouvé dans ce document ODT.');
  const out = await buildDocxBytes(blocks, {
    title: parsed.title || baseName(file.name), author: parsed.author || '',
  }, keep);
  tick(progress, 1);
  const warnings = ['Les images, styles avancés, en-têtes, pieds de page et notes de l’ODT ne sont pas repris dans le DOCX.'];
  return { outputs: [output(withExtension(file.name, 'docx'), out, 'docx')], warnings };
}

async function opDocxToOdt(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  let mammoth;
  try {
    const mod = await import('mammoth/mammoth.browser.js');
    mammoth = mod.default || mod;
  } catch {
    throw new ConversionError('Le convertisseur DOCX n’a pas pu être chargé.');
  }
  let result;
  try {
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    result = await mammoth.convertToHtml({ arrayBuffer }, {
      convertImage: mammoth.images.imgElement(async (image) => {
        const base64 = await image.read('base64');
        return { src: `data:${image.contentType};base64,${base64}` };
      }),
    });
  } catch {
    throw new ConversionError('Document Word DOCX illisible ou endommagé.');
  }
  tick(progress, 0.45);
  const html = String(result?.value || '');
  const blocks = htmlToBlocks(html);
  if (!blocks.length) throw new ConversionError('Aucun contenu convertible n’a été trouvé dans ce document Word.');
  const title = baseName(file.name);
  const out = await buildOdtBytes(blocks, { title, author: '' }, keep);
  tick(progress, 1);
  const warnings = ['La structure (titres, paragraphes, listes, tableaux, images) est convertie en ODT. Les styles avancés, en-têtes, pieds de page, champs et objets incorporés peuvent être perdus.'];
  if (result?.messages?.length) warnings.push('Certains éléments Word exotiques ont été simplifiés pendant la lecture.');
  return { outputs: [output(withExtension(file.name, 'odt'), out, 'odt')], warnings };
}

async function opEpubToPdf(file, bytes, options, progress) {
  const keep = options.keepMetadata !== false;
  const parsed = await epubToHtml(bytes);
  tick(progress, 0.35);
  const result = await renderHtmlToPdf(parsed.html, {
    title: parsed.title || baseName(file.name), meta: { title: parsed.title || baseName(file.name), author: parsed.author || '' },
    keepMetadata: keep, pageSetup: options.pageSetup, progress: (p) => tick(progress, 0.35 + p * 0.65),
  });
  return {
    outputs: [output(withExtension(file.name, 'pdf'), result.bytes, 'pdf')],
    warnings: [
      ...parsed.warnings,
      'Les chapitres EPUB sont rendus dans le navigateur puis enregistrés en PDF image : polices intégrées, pagination d’origine et scripts ne sont pas repris.',
    ],
  };
}

/* ==========================================================================
   Point d’entrée
   ========================================================================== */

export async function convertDocuments({ spec, file, bytes, options = {}, progress } = {}) {
  if (!spec || !file || !bytes) throw new ConversionError('Fichier ou conversion manquant.');
  const op = spec.op;
  const safeProgress = (fn) => (value) => tick(progress, value);
  switch (op) {
    case 'pdf->docx': return opPdfToDocx(file, bytes, options, safeProgress());
    case 'pdf->pptx': return opPdfToPptx(file, bytes, options, safeProgress());
    case 'pdf->xlsx': return opPdfToXlsx(file, bytes, options, safeProgress());
    case 'pdf->webp': return opPdfToWebpOrSvg(file, bytes, options, safeProgress(), 'webp');
    case 'pdf->svg': return opPdfToWebpOrSvg(file, bytes, options, safeProgress(), 'svg');
    case 'pdf->txt': return opPdfToText(file, bytes, safeProgress());
    case 'pdf->html': return opPdfToHtml(file, bytes, options, safeProgress());
    case 'pdf->markdown': return opPdfToMarkdown(file, bytes, safeProgress());
    case 'pdf->epub': return opPdfToEpub(file, bytes, options, safeProgress());
    case 'pdf->csv': return opPdfToCsv(file, bytes, options, safeProgress());
    case 'tiff->pdf': return opTiffToPdf(file, bytes, options, safeProgress());
    case 'pptx->pdf': return opPptxToPdf(file, bytes, options, safeProgress());
    case 'xlsx->pdf': return opXlsxToPdf(file, bytes, options, safeProgress());
    case 'txt->pdf': return opTxtToPdf(file, bytes, options, safeProgress());
    case 'html->pdf': return opHtmlToPdf(file, bytes, options, safeProgress());
    case 'markdown->pdf': return opMarkdownToPdf(file, bytes, options, safeProgress());
    case 'rtf->pdf': return opRtfToPdf(file, bytes, options, safeProgress());
    case 'csv->pdf': return opCsvToPdf(file, bytes, options, safeProgress());
    case 'odt->pdf': return opOdtToPdf(file, bytes, options, safeProgress());
    case 'odt->docx': return opOdtToDocx(file, bytes, options, safeProgress());
    case 'docx->odt': return opDocxToOdt(file, bytes, options, safeProgress());
    case 'epub->pdf': return opEpubToPdf(file, bytes, options, safeProgress());
    default: throw new ConversionError(`Conversion de documents non prise en charge : ${op || 'inconnue'}.`);
  }
}

/* Exports internes pour les tests ciblés (non utilisés par l’interface). */
export const _internals = {
  buildLines, pageToBlocks, pageTable, tablesFromPdf, analyzePage, resolveZipPath, htmlToBlocks,
};
