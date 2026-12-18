/* Boussole — utilitaires documents, images et tableurs pour les outils IA.
   Les fichiers sont lus dans le navigateur quand c’est possible (PDF, DOCX,
   CSV) ; seuls le texte extrait ou les données nécessaires sont envoyés au
   relais IA. */

import { downloadBlob, downloadText } from './toolkit.js';

export const MAX_DOC_BYTES = 12 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 6 * 1024 * 1024;
export const DOC_ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm,.xml,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv,application/json,text/html,text/xml';

const formatSize = (bytes) => {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
};

export { formatSize };

const decodeXml = (value) =>
  String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script, style, noscript, svg, template, iframe').forEach((el) => el.remove());
  return (doc.body?.textContent || '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

let pdfJsPromise = null;
async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      return pdfjs;
    })();
  }
  return pdfJsPromise;
}

async function extractPdfText(bytes, maxChars) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const pages = [];
  let total = 0;
  let truncated = false;
  const limit = Math.min(doc.numPages, 120);
  for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    let text = '';
    let lastY = null;
    for (const item of content.items || []) {
      if (typeof item.str !== 'string') continue;
      const y = item.transform?.[5];
      if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) text += '\n';
      text += item.str;
      if (item.hasEOL) text += '\n';
      lastY = y ?? lastY;
    }
    const cleaned = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (cleaned) {
      const block = `\n\n— Page ${pageNumber} —\n${cleaned}`;
      if (total + block.length > maxChars) {
        pages.push(block.slice(0, Math.max(0, maxChars - total)));
        truncated = true;
        total = maxChars;
        break;
      }
      pages.push(block);
      total += block.length;
    }
    page.cleanup?.();
  }
  await doc.destroy?.();
  return { text: pages.join('').trim(), pages: doc.numPages, truncated };
}

let zipPromise = null;
async function loadZip() {
  zipPromise ||= import('fflate');
  return zipPromise;
}

async function extractDocxText(bytes, maxChars) {
  const { unzipSync, strFromU8 } = await loadZip();
  let zip;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new Error('Document Word illisible ou endommagé.');
  }
  const xml = zip['word/document.xml'];
  if (!xml) throw new Error('Ce fichier .docx ne contient pas de texte lisible.');
  let text = strFromU8(xml)
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<[^>]+>/g, '');
  text = decodeXml(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const truncated = text.length > maxChars;
  return { text: truncated ? text.slice(0, maxChars) : text, pages: null, truncated };
}

/** Lit un document (PDF, DOCX, TXT, MD, CSV, JSON, HTML, XML) et renvoie son texte. */
export async function readDocumentFile(file, { maxChars = 36000 } = {}) {
  if (!file) throw new Error('Choisissez un fichier.');
  if (file.size > MAX_DOC_BYTES) throw new Error(`Fichier trop lourd : ${formatSize(MAX_DOC_BYTES)} maximum.`);
  const name = file.name || 'document';
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const buffer = new Uint8Array(await file.arrayBuffer());
  let result;
  if (ext === 'pdf' || file.type === 'application/pdf') {
    try {
      result = await extractPdfText(buffer, maxChars);
    } catch (error) {
      throw new Error(error?.message || 'PDF illisible. Vérifiez qu’il n’est pas protégé par mot de passe.');
    }
    result.kind = 'pdf';
  } else if (ext === 'docx') {
    result = await extractDocxText(buffer, maxChars);
    result.kind = 'docx';
  } else if (['txt', 'md', 'markdown', 'csv', 'json', 'xml', 'tsv'].includes(ext) || /^text\/|json|xml|csv/.test(file.type || '')) {
    let text = new TextDecoder('utf-8').decode(buffer);
    if (ext === 'html' || ext === 'htm' || file.type === 'text/html') text = htmlToText(text);
    text = text.replace(/\r\n/g, '\n').trim();
    result = { text: text.length > maxChars ? text.slice(0, maxChars) : text, pages: null, truncated: text.length > maxChars, kind: ext || 'text' };
  } else if (ext === 'html' || ext === 'htm') {
    const text = htmlToText(new TextDecoder('utf-8').decode(buffer));
    result = { text: text.length > maxChars ? text.slice(0, maxChars) : text, pages: null, truncated: text.length > maxChars, kind: 'html' };
  } else {
    throw new Error('Format non pris en charge. Utilisez un PDF, un DOCX, un TXT, un MD, un CSV, un JSON ou un HTML.');
  }
  if (!result.text || result.text.replace(/\s+/g, '').length < 5) {
    throw new Error('Aucun texte lisible trouvé dans ce fichier. S’il s’agit d’un PDF scanné, l’extraction de texte n’est pas possible.');
  }
  return { ...result, name, chars: result.text.length };
}

/** Convertit une image en data URL compressée (JPEG) pour l’envoyer au modèle. */
export async function compressImage(file, { maxDim = 1536, quality = 0.86, transparent = false } = {}) {
  if (!file) throw new Error('Choisissez une image.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error(`Image trop lourde : ${formatSize(MAX_IMAGE_BYTES)} maximum.`);
  if (!/^image\//.test(file.type || '')) throw new Error('Le fichier choisi n’est pas une image.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image illisible ou format non pris en charge.'));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const format = transparent && /png|webp/.test(file.type || '') ? 'image/png' : 'image/jpeg';
    if (format === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL(format, quality);
    return { dataUrl, name: file.name || 'image', width, height, mime: format };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Agrandit une image locale (data URL) par interpolation canvas. */
export async function upscaleImage(dataUrl, factor = 2, maxDim = 4096) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Image illisible.'));
    el.src = dataUrl;
  });
  let width = img.naturalWidth || 1;
  let height = img.naturalHeight || 1;
  let scale = Math.max(1, Math.min(8, Number(factor) || 2));
  if (Math.max(width, height) * scale > maxDim) scale = maxDim / Math.max(width, height);
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

export function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl || '').split(',');
  const mime = (/data:([^;]+)/.exec(head || '') || [])[1] || 'application/octet-stream';
  const binary = atob(body || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function downloadDataUrl(filename, dataUrl) {
  if (!dataUrl) return;
  downloadBlob(filename, dataUrlToBlob(dataUrl));
}

/* --------------------------------- PDF ----------------------------------- */

const WINANSI_EXTRA = 'ŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™';
const WINANSI_RE = new RegExp(`[^\\x09\\x0A\\x0D\\x20-\\x7E\\xA0-\\xFF${WINANSI_EXTRA}]`, 'g');

function pdfSafeText(value) {
  return String(value ?? '')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0|\u202F|\u2009/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(WINANSI_RE, '');
}

function wrapPdfLine(text, font, size, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    let width = 0;
    try {
      width = font.widthOfTextAtSize(candidate, size);
    } catch {
      width = candidate.length * size * 0.5;
    }
    if (width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Crée un PDF A4 propre à partir de blocs { text, size, bold, gap, color }. */
export async function makeTextPdf(blocks) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = 595.28;
  const height = 841.89;
  const margin = 54;
  const maxWidth = width - margin * 2;
  let page = pdf.addPage([width, height]);
  let y = height - margin;

  const newPage = () => {
    page = pdf.addPage([width, height]);
    y = height - margin;
  };

  for (const block of blocks || []) {
    const size = Math.max(8, Math.min(28, Number(block.size) || 11));
    const font = block.bold ? bold : regular;
    const lineHeight = size * 1.38;
    const color = block.muted ? rgb(0.36, 0.35, 0.32) : rgb(0.07, 0.07, 0.07);
    const paragraphs = String(block.text || '').split(/\n/);
    if (block.gap) {
      y -= Number(block.gap) || 0;
      if (y < margin + 20) newPage();
    }
    for (const paragraph of paragraphs) {
      const lines = wrapPdfLine(pdfSafeText(paragraph), font, size, maxWidth);
      for (const line of lines) {
        if (y < margin + lineHeight) newPage();
        if (line) page.drawText(line, { x: margin, y, size, font, color });
        y -= lineHeight;
      }
    }
  }
  return pdf.save();
}

export async function downloadPdf(filename, blocks) {
  const bytes = await makeTextPdf(blocks);
  downloadBlob(filename, new Blob([bytes], { type: 'application/pdf' }));
}

/* --------------------------------- XLSX ---------------------------------- */

const xmlEscape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function columnName(index) {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

async function makeXlsx(columns, rows, sheetName = 'Feuille1') {
  const { zipSync, strToU8 } = await loadZip();
  const allRows = [columns, ...rows];
  const sheetRows = allRows
    .map((row, rowIndex) => {
      const cells = (row || [])
        .map((value, colIndex) => {
          const ref = `${columnName(colIndex)}${rowIndex + 1}`;
          if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
          const text = xmlEscape(value ?? '');
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');
  const safeSheet = xmlEscape(String(sheetName || 'Feuille1').slice(0, 31).replace(/[\\/?*[\]:]/g, '') || 'Feuille1');
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  const zipped = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strToU8(content)])),
    { level: 6 },
  );
  return zipped;
}

export async function downloadXlsx(filename, columns, rows, sheetName = 'Feuille1') {
  try {
    const bytes = await makeXlsx(columns, rows, sheetName);
    downloadBlob(filename, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  } catch {
    downloadText(filename.replace(/\.xlsx$/i, '.csv'), tableToCsv(columns, rows), 'text/csv;charset=utf-8');
  }
}

export function tableToCsv(columns, rows) {
  const esc = (value) => {
    const text = String(value ?? '');
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `\uFEFF${[columns, ...rows].map((row) => (row || []).map(esc).join(';')).join('\r\n')}`;
}

export function downloadCsv(filename, columns, rows) {
  downloadText(filename, tableToCsv(columns, rows), 'text/csv;charset=utf-8');
}

/* --------------------------------- CSV ----------------------------------- */

function parseCsvRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

export function analyzeCsv(text, { maxRows = 20000 } = {}) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/)[0] || '';
  const counts = { ';': 0, ',': 0, '\t': 0 };
  let inQ = false;
  for (const ch of firstLine) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch in counts) counts[ch] += 1;
  }
  const delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ';';
  const raw = parseCsvRows(source, delimiter);
  if (!raw.length) throw new Error('Le fichier CSV est vide.');
  const columns = raw[0].map((cell, index) => cell.trim() || `Colonne ${index + 1}`);
  const dataRows = raw.slice(1, maxRows + 1).map((row) => columns.map((_, index) => (row[index] ?? '').trim()));
  const totalRows = Math.max(0, raw.length - 1);
  const stats = columns.map((name, index) => {
    const values = dataRows.map((row) => row[index]);
    const nonEmpty = values.filter((value) => value !== '');
    const numbers = nonEmpty.map((value) => Number(value.replace(/\s/g, '').replace(',', '.'))).filter((value) => Number.isFinite(value));
    const countsMap = new Map();
    for (const value of nonEmpty) countsMap.set(value, (countsMap.get(value) || 0) + 1);
    const top = [...countsMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const isNumeric = nonEmpty.length > 0 && numbers.length >= nonEmpty.length * 0.7;
    return {
      name,
      type: isNumeric ? 'numérique' : 'texte',
      nonEmpty: nonEmpty.length,
      missing: values.length - nonEmpty.length,
      unique: countsMap.size,
      min: isNumeric && numbers.length ? Math.min(...numbers) : null,
      max: isNumeric && numbers.length ? Math.max(...numbers) : null,
      mean: isNumeric && numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null,
      top,
    };
  });
  const statsText = stats
    .map((col) => {
      let base = `- ${col.name} (${col.type}) : ${col.nonEmpty} valeurs, ${col.missing} manquantes, ${col.unique} distinctes`;
      if (col.min !== null) base += `, min ${Number(col.min.toFixed(2))}, max ${Number(col.max.toFixed(2))}, moyenne ${Number(col.mean.toFixed(2))}`;
      if (col.top.length) base += ` ; fréquents : ${col.top.map(([value, count]) => `« ${value.slice(0, 40)} » (${count})`).join(', ')}`;
      return base;
    })
    .join('\n');
  const sample = [columns, ...dataRows.slice(0, 15)].map((row) => row.join(' | ')).join('\n');
  return { columns, rows: dataRows, totalRows, delimiter, stats, statsText, sample, truncated: totalRows > dataRows.length };
}

/* ------------------------- Présentations (HTML) -------------------------- */

const escHtml = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function slidesDocument(data) {
  const slides = Array.isArray(data?.slides) ? data.slides : [];
  const title = String(data?.title || 'Présentation');
  const subtitle = String(data?.subtitle || '');
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)}</title>
<style>
:root{--ink:#111;--paper:#fff;--red:#ef442f;--yellow:#ffd02e;--blue:#2857f5;--soft:#f4f1e9}
*{box-sizing:border-box}body{margin:0;font-family:'DM Sans',system-ui,sans-serif;background:var(--soft);color:var(--ink);min-height:100vh;display:flex;flex-direction:column}
.deck{flex:1;display:flex;align-items:center;justify-content:center;padding:28px}
.slide{display:none;width:min(960px,100%);aspect-ratio:16/9;background:var(--paper);border:2px solid var(--ink);border-radius:24px;padding:52px 56px;box-shadow:8px 8px 0 var(--ink);overflow:auto;position:relative}
.slide.is-active{display:flex;flex-direction:column;gap:18px}
.slide-num{position:absolute;top:20px;right:24px;font-size:12px;font-weight:700;color:#666}
.slide h2{font-family:Georgia,serif;font-size:clamp(26px,4vw,44px);margin:10px 0 0;line-height:1.15}
.slide ul{margin:0;padding-left:26px;font-size:clamp(16px,2vw,22px);line-height:1.6}
.slide li::marker{color:var(--red);font-weight:700}
.slide-notes{margin-top:auto;font-size:13px;color:#555;border-top:1px dashed #bbb;padding-top:12px}
.cover h2{font-size:clamp(34px,5vw,58px)}.cover .sub{font-size:20px;color:#555}
.nav{display:flex;align-items:center;justify-content:center;gap:14px;padding:14px 20px 24px}
.nav button{font:inherit;font-weight:700;border:2px solid var(--ink);background:var(--paper);border-radius:999px;padding:10px 20px;cursor:pointer}
.nav button:hover{background:var(--yellow)}
.nav .count{font-weight:700;min-width:86px;text-align:center}
@media print{.nav{display:none}.slide{display:flex!important;flex-direction:column;page-break-after:always;box-shadow:none;aspect-ratio:auto;min-height:90vh}}
</style></head><body>
<main class="deck" id="deck">
  <section class="slide cover is-active" data-slide="0"><h2>${escHtml(title)}</h2>${subtitle ? `<p class="sub">${escHtml(subtitle)}</p>` : ''}</section>
  ${slides.map((slide, index) => `
  <section class="slide${index === 0 ? ' is-active' : ''}${index === 0 ? ' slide-after-cover' : ''}" data-slide="${index + 1}">
    <span class="slide-num">${index + 1} / ${slides.length}</span>
    <h2>${escHtml(slide?.title || `Diapositive ${index + 1}`)}</h2>
    <ul>${(Array.isArray(slide?.bullets) ? slide.bullets : []).map((bullet) => `<li>${escHtml(bullet)}</li>`).join('')}</ul>
    ${slide?.notes ? `<p class="slide-notes"><strong>Notes :</strong> ${escHtml(slide.notes)}</p>` : ''}
  </section>`).join('')}
</main>
<div class="nav"><button type="button" id="prev">← Précédent</button><span class="count" id="count">1 / ${slides.length + 1}</span><button type="button" id="next">Suivant →</button></div>
<script>
const slides=[...document.querySelectorAll('[data-slide]')];let idx=0;
const show=(n)=>{idx=Math.max(0,Math.min(slides.length-1,n));slides.forEach((s,i)=>s.classList.toggle('is-active',i===idx));document.getElementById('count').textContent=(idx+1)+' / '+slides.length;};
document.getElementById('prev').onclick=()=>show(idx-1);document.getElementById('next').onclick=()=>show(idx+1);
document.addEventListener('keydown',(e)=>{if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();show(idx+1);}if(e.key==='ArrowLeft'){e.preventDefault();show(idx-1);}});
</script>
</body></html>`;
}
