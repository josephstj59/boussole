/* Boussole — briques documentaires pures (sans DOM) :
   texte PDF paginé, tableaux PDF, parseur RTF/CSV, générateurs DOCX, ODT et EPUB.
   Utilisées par documents.js et testables directement dans Node. */

import {
  baseName, encodeText, ConversionError, toBase64, fromBase64, decodeText,
} from './core.js';

export const PAGE_A4 = [595.28, 841.89];
export const PAGE_LETTER = [612, 792];

export const xmlEscape = (value) => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export const htmlEscape = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/* --------------------------------------------------------------------------
   Texte compatible avec les polices standard PDF (WinAnsi / Latin-1)
   -------------------------------------------------------------------------- */

const WINANSI_EXTRA = new Set([...'ŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™']);
const TRANSLIT = {
  'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'Ħ': 'H', 'ħ': 'h', 'ı': 'i', 'İ': 'I',
  'Ŧ': 'T', 'ŧ': 't', 'Ŋ': 'N', 'ŋ': 'n', 'Œ': 'OE', 'œ': 'oe', 'Æ': 'AE', 'æ': 'ae',
  'ẞ': 'SS', 'ß': 'ss', '€': 'EUR', '–': '-', '—': '-', '‘': "'", '’': "'", '‚': "'",
  '“': '"', '”': '"', '„': '"', '…': '...', '•': '-', '™': 'TM', '\u00A0': ' ', '\u202F': ' ', '\u2009': ' ',
};

/** Crée un nettoyeur de texte pour pdf-lib (polices standard, encodage WinAnsi). */
export function makePdfSanitizer() {
  let replaced = 0;
  const safe = (value) => {
    const text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
    let out = '';
    for (const ch of text) {
      if (ch === '\n') { out += '\n'; continue; }
      if (TRANSLIT[ch] !== undefined) {
        if (ch === '€') replaced += 0; // conservé sous forme EUR, information non perdue
        out += TRANSLIT[ch];
        continue;
      }
      const code = ch.codePointAt(0);
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA.has(ch)) {
        out += ch;
        continue;
      }
      const decomposed = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (decomposed && [...decomposed].every((c) => c.codePointAt(0) >= 0x20 && c.codePointAt(0) <= 0x7e)) {
        out += decomposed;
        replaced += 1;
        continue;
      }
      out += '?';
      replaced += 1;
    }
    return out;
  };
  return { safe, count: () => replaced };
}

export function wrapLines(text, font, size, maxWidth) {
  const lines = [];
  for (const paragraph of String(text ?? '').split('\n')) {
    if (!paragraph.trim()) { lines.push(''); continue; }
    const words = paragraph.split(/\s+/).filter(Boolean);
    let current = '';
    const widthOf = (value) => {
      try { return font.widthOfTextAtSize(value, size); } catch { return value.length * size * 0.55; }
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (widthOf(candidate) <= maxWidth || !current) {
        if (widthOf(candidate) <= maxWidth) { current = candidate; continue; }
        // Mot plus long que la ligne : découper caractère par caractère.
        let chunk = '';
        for (const ch of word) {
          if (chunk && widthOf(chunk + ch) > maxWidth) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        }
        current = chunk;
      } else {
        lines.push(current);
        if (widthOf(word) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (chunk && widthOf(chunk + ch) > maxWidth) { lines.push(chunk); chunk = ch; }
            else chunk += ch;
          }
          current = chunk;
        } else current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function setPdfMetadata(pdf, meta, keepMetadata) {
  try {
    pdf.setCreator('Boussole — convertisseur local');
    pdf.setProducer('Boussole (pdf-lib)');
    if (keepMetadata) {
      if (meta?.title) pdf.setTitle(String(meta.title).slice(0, 200));
      if (meta?.author) pdf.setAuthor(String(meta.author).slice(0, 200));
      if (meta?.subject) pdf.setSubject(String(meta.subject).slice(0, 300));
      if (meta?.keywords) pdf.setKeywords(String(meta.keywords).split(/[,;]/).map((k) => k.trim()).filter(Boolean));
    }
    const now = new Date();
    pdf.setCreationDate(now);
    pdf.setModificationDate(now);
  } catch {
    /* métadonnées facultatives */
  }
}

export function resolvePageSetup(value) {
  switch (value) {
    case 'a4-landscape': return { pageW: PAGE_A4[1], pageH: PAGE_A4[0], widthPx: 1123, label: 'A4 paysage' };
    case 'letter-portrait': return { pageW: PAGE_LETTER[0], pageH: PAGE_LETTER[1], widthPx: 816, label: 'Letter portrait' };
    case 'a4-portrait':
    default: return { pageW: PAGE_A4[0], pageH: PAGE_A4[1], widthPx: 794, label: 'A4 portrait' };
  }
}

/* --------------------------------------------------------------------------
   Texte -> PDF paginé
   -------------------------------------------------------------------------- */

/**
 * blocks : [{ type: 'p'|'h1'|'h2'|'h3'|'li'|'pagebreak', text }]
 * Renvoie { bytes, pages, replaced }.
 */
export async function blocksToPdf(blocks, {
  fontSize = 11, meta = {}, keepMetadata = true, pageSize = PAGE_A4, margin = 54,
} = {}) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const sanitizer = makePdfSanitizer();
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = pageSize;
  const maxWidth = width - margin * 2;
  const baseSize = clamp(Number(fontSize) || 11, 8, 18);
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const color = rgb(0.07, 0.07, 0.07);

  const newPage = () => { page = pdf.addPage([width, height]); y = height - margin; };
  const ensure = (needed) => { if (y - needed < margin) newPage(); };

  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === 'pagebreak') {
      if (y < height - margin - 1) newPage();
      continue;
    }
    const heading = block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
    const size = block.type === 'h1' ? Math.max(baseSize + 8, 19)
      : block.type === 'h2' ? Math.max(baseSize + 4, 15)
        : block.type === 'h3' ? Math.max(baseSize + 2, 13) : baseSize;
    const font = heading ? bold : regular;
    const lineHeight = size * 1.42;
    let text = sanitizer.safe(block.text || '');
    if (block.type === 'li') text = `• ${text}`;
    if (!text.trim()) {
      ensure(baseSize * 0.75);
      y -= baseSize * 0.7;
      continue;
    }
    const lines = wrapLines(text, font, size, maxWidth - (block.type === 'li' ? 12 : 0));
    const gapBefore = heading ? size * 0.55 : (block.type === 'li' ? 1.5 : 3);
    const gapAfter = heading ? size * 0.35 : (block.type === 'li' ? 0 : 4);
    ensure(gapBefore + lineHeight);
    y -= gapBefore;
    for (const line of lines) {
      ensure(lineHeight);
      if (line) {
        page.drawText(line, {
          x: margin + (block.type === 'li' ? 12 : 0), y: y - size, size, font, color,
        });
      }
      y -= lineHeight;
    }
    y -= gapAfter;
  }
  setPdfMetadata(pdf, meta, keepMetadata);
  const bytes = await pdf.save({ useObjectStreams: true });
  return { bytes: new Uint8Array(bytes), pages: pdf.getPageCount(), replaced: sanitizer.count() };
}

/* --------------------------------------------------------------------------
   Tableaux -> PDF (CSV, XLSX)
   -------------------------------------------------------------------------- */

function rowToCells(row, maxCols) {
  const cells = [];
  const length = Math.min(maxCols ?? row.length, Math.max(row.length, 0));
  for (let i = 0; i < (maxCols ?? row.length); i += 1) {
    const value = row[i];
    cells.push(value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim());
  }
  return cells.length ? cells : [''];
}

/**
 * sheets : [{ name, rows: string[][] }]
 * Renvoie { bytes, pages, truncated, truncatedColumns }.
 */
export async function tableSheetsToPdf(sheets, {
  fontSize = 9, meta = {}, keepMetadata = true, landscape = true, margin = 28,
} = {}) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const sanitizer = makePdfSanitizer();
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = landscape ? [PAGE_A4[1], PAGE_A4[0]] : PAGE_A4;
  const baseSize = clamp(Number(fontSize) || 9, 6, 13);
  const lineHeight = baseSize * 1.3;
  const padding = 3;
  const maxLinesPerCell = 4;
  const maxCols = 24;
  let truncated = false;
  let truncatedColumns = 0;
  const pagesMeta = [];
  const textColor = rgb(0.08, 0.08, 0.08);
  const gridColor = rgb(0.72, 0.72, 0.68);
  const headerFill = rgb(0.93, 0.92, 0.88);

  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex += 1) {
    const sheet = sheets[sheetIndex];
    const rawRows = (sheet.rows || []).filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''));
    const title = sanitizer.safe(sheet.name || `Feuille ${sheetIndex + 1}`);
    if (!rawRows.length) {
      const page = pdf.addPage([width, height]);
      page.drawText(title, { x: margin, y: height - margin - 14, size: 12, font: bold, color: textColor });
      page.drawText('Feuille vide', { x: margin, y: height - margin - 38, size: baseSize + 1, font: regular, color: rgb(0.45, 0.45, 0.45) });
      continue;
    }
    let colCount = 0;
    for (const row of rawRows) colCount = Math.max(colCount, row.length);
    if (colCount > maxCols) { truncatedColumns += colCount - maxCols; truncated = true; colCount = maxCols; }
    const rows = rawRows.map((row) => {
      const cells = [];
      for (let c = 0; c < colCount; c += 1) cells.push(sanitizer.safe(row[c] ?? '').replace(/\n/g, ' ').trim());
      return cells;
    });
    const widthsWeight = [];
    for (let c = 0; c < colCount; c += 1) {
      let longest = 4;
      const sampleCount = Math.min(rows.length, 400);
      for (let r = 0; r < sampleCount; r += 1) longest = Math.max(longest, (rows[r][c] || '').length);
      widthsWeight.push(clamp(longest, 4, 36));
    }
    const usable = width - margin * 2;
    const totalWeight = widthsWeight.reduce((sum, value) => sum + value, 0) || 1;
    let colWidths = widthsWeight.map((weight) => (usable * weight) / totalWeight);
    const minWidth = Math.min(28, usable / colCount);
    if (colWidths.some((w) => w < minWidth)) {
      colWidths = colWidths.map((w) => Math.max(w, minWidth));
      const sum = colWidths.reduce((a, b) => a + b, 0);
      colWidths = colWidths.map((w) => (w / sum) * usable);
    }

    const header = rows[0];
    const dataRows = rows.slice(1);
    const allRows = dataRows.length ? [header, ...dataRows] : [header];

    const layoutRow = (cells, isHeader) => {
      const wrapped = [];
      let maxLines = 1;
      let cut = false;
      for (let c = 0; c < colCount; c += 1) {
        const lines = wrapLines(cells[c] || '', isHeader ? bold : regular, baseSize, Math.max(8, colWidths[c] - padding * 2));
        const clean = lines.length ? lines : [''];
        if (clean.length > maxLinesPerCell) { cut = true; }
        const visible = clean.slice(0, isHeader ? 2 : maxLinesPerCell);
        if (cut && visible.length) {
          const last = visible[visible.length - 1];
          visible[visible.length - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : '…';
        }
        wrapped.push(visible);
        maxLines = Math.max(maxLines, visible.length);
      }
      if (cut) truncated = true;
      return { wrapped, height: Math.max(16, maxLines * lineHeight + padding * 2) };
    };

    const drawRow = (page, cells, yTop, isHeader, rowHeight, wrapped) => {
      const x0 = margin;
      if (isHeader) page.drawRectangle({ x: x0, y: yTop - rowHeight, width: usable, height: rowHeight, color: headerFill });
      let x = x0;
      for (let c = 0; c < colCount; c += 1) {
        const w = colWidths[c];
        const lines = wrapped[c];
        let ty = yTop - padding - baseSize;
        for (const line of lines) {
          if (line) {
            page.drawText(line, {
              x: x + padding, y: ty, size: baseSize, font: isHeader ? bold : regular, color: textColor,
              maxWidth: Math.max(8, w - padding * 2),
            });
          }
          ty -= lineHeight;
        }
        page.drawRectangle({
          x, y: yTop - rowHeight, width: w, height: rowHeight,
          borderColor: gridColor, borderWidth: 0.5,
        });
        x += w;
      }
    };

    let page = pdf.addPage([width, height]);
    let y = height - margin;
    const drawTitle = (continued) => {
      page.drawText(`${title}${continued ? ' (suite)' : ''}`, { x: margin, y: y - 12, size: 12, font: bold, color: textColor });
      y -= 26;
    };
    drawTitle(false);
    const headerLayout = layoutRow(allRows[0], true);
    drawRow(page, allRows[0], y, true, headerLayout.height, headerLayout.wrapped);
    y -= headerLayout.height;

    for (let r = 1; r < allRows.length; r += 1) {
      const layout = layoutRow(allRows[r], false);
      if (y - layout.height < margin + 14) {
        page = pdf.addPage([width, height]);
        y = height - margin;
        drawTitle(true);
        drawRow(page, allRows[0], y, true, headerLayout.height, headerLayout.wrapped);
        y -= headerLayout.height;
      }
      drawRow(page, allRows[r], y, false, layout.height, layout.wrapped);
      y -= layout.height;
    }
    pagesMeta.push(sheetIndex);
  }

  setPdfMetadata(pdf, meta, keepMetadata);
  const allPages = pdf.getPages();
  const total = allPages.length;
  allPages.forEach((page, index) => {
    const label = sanitizer.safe(`Page ${index + 1} / ${total}`);
    const { width: pw } = page.getSize();
    try {
      page.drawText(label, { x: pw - margin - regular.widthOfTextAtSize(label, 8), y: 12, size: 8, font: regular, color: rgb(0.45, 0.45, 0.45) });
    } catch { /* ignore */ }
  });
  const bytes = await pdf.save({ useObjectStreams: true });
  return { bytes: new Uint8Array(bytes), pages: total, truncated, truncatedColumns, replaced: sanitizer.count() };
}

/* --------------------------------------------------------------------------
   CSV
   -------------------------------------------------------------------------- */

export function guessDelimiter(text) {
  const sampleLines = String(text || '').split(/\r?\n/).filter((line) => line.trim()).slice(0, 15);
  const counts = { ';': 0, ',': 0, '\t': 0 };
  for (const line of sampleLines) {
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch in counts) counts[ch] += 1;
    }
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ',';
}

export function chooseDelimiter(option, sourceText = '') {
  if (option && option !== 'auto') return option === 'tab' || option === '\\t' ? '\t' : option;
  return guessDelimiter(sourceText);
}

export function parseCsvText(input, delimiter = ',') {
  const source = String(input ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  }
  return rows;
}

export function csvCell(value, delimiter = ',') {
  const text = String(value ?? '');
  return /["\r\n]/.test(text) || text.includes(delimiter) ? `"${text.replace(/"/g, '""')}"` : text;
}
export function csvStringify(rows, delimiter = ',') {
  return rows.map((row) => row.map((cell) => csvCell(cell, delimiter)).join(delimiter)).join('\r\n');
}

/* --------------------------------------------------------------------------
   RTF (texte, paragraphes, listes simples)
   -------------------------------------------------------------------------- */

const RTF_SKIP_DESTS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'objdata', 'header', 'headerl', 'headerr', 'headerf',
  'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'annotation', 'atnauthor', 'atnid', 'listtable', 'listoverridetable',
  'revtbl', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'fldinst',
  'filetbl', 'pgdsctbl', 'pntext', 'pnseclvl', 'shppict', 'nonshppict', 'mmathPr', 'fchars', 'lchars', 'datafield', 'bkmkstart', 'bkmkend',
]);

const CP1252_SPECIAL = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰',
  0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•',
  0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};
const cp1252Char = (code) => CP1252_SPECIAL[code] || String.fromCharCode(code);

export function parseRtfText(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const raw = new TextDecoder('windows-1252').decode(bytes);
  let out = '';
  let state = { skip: false, uc: 1, groupSkip: false };
  const stack = [];
  let skipChars = 0;
  let i = 0;
  const push = (value) => { if (!state.skip) out += value; };
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '{') {
      stack.push({ skip: state.skip, uc: state.uc });
      state = { ...state };
      i += 1;
      continue;
    }
    if (ch === '}') {
      const prev = stack.pop();
      state = prev ? { skip: prev.skip, uc: prev.uc } : { skip: false, uc: 1 };
      skipChars = 0;
      i += 1;
      continue;
    }
    if (ch === '\\') {
      const next = raw[i + 1];
      if (next === '*') { state.skip = true; i += 2; continue; }
      if (/[a-zA-Z]/.test(next || '')) {
        let j = i + 1;
        while (j < raw.length && /[a-zA-Z]/.test(raw[j])) j += 1;
        const word = raw.slice(i + 1, j);
        let k = j;
        let sign = 1;
        if (raw[k] === '-') { sign = -1; k += 1; }
        let digits = '';
        while (k < raw.length && /\d/.test(raw[k])) { digits += raw[k]; k += 1; }
        const param = digits ? sign * Number(digits) : null;
        if (raw[k] === ' ') k += 1;
        i = k;
        if (RTF_SKIP_DESTS.has(word)) { state.skip = true; continue; }
        if (state.skip) continue;
        switch (word) {
          case 'par': case 'sect': case 'page': out += '\n'; break;
          case 'line': out += '\n'; break;
          case 'tab': out += '\t'; break;
          case 'emdash': out += '—'; break;
          case 'endash': out += '–'; break;
          case 'bullet': out += '•'; break;
          case 'lquote': out += '‘'; break;
          case 'rquote': out += '’'; break;
          case 'ldblquote': out += '“'; break;
          case 'rdblquote': out += '”'; break;
          case 'uc': state.uc = param !== null && param >= 0 ? param : 1; break;
          case 'u': {
            if (param !== null) {
              const code = param < 0 ? param + 65536 : param;
              out += String.fromCodePoint(Math.max(0, Math.min(0x10ffff, code)));
              skipChars = state.uc;
            }
            break;
          }
          case 'bin': {
            const count = Math.max(0, param || 0);
            i += count;
            break;
          }
          default: break;
        }
        continue;
      }
      if (next === "'") {
        const hex = raw.slice(i + 2, i + 4);
        i += 4;
        if (state.skip) continue;
        const code = parseInt(hex, 16);
        if (Number.isFinite(code)) {
          if (skipChars > 0) skipChars -= 1;
          else out += cp1252Char(code);
        }
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (!state.skip) {
          if (skipChars > 0) skipChars -= 1;
          else out += next;
        }
        i += 2;
        continue;
      }
      if (next === '~') { if (!state.skip) out += '\u00a0'; i += 2; continue; }
      if (next === '_') { if (!state.skip) out += '-'; i += 2; continue; }
      if (next === '-' || next === ':' || next === '|') { i += 2; continue; }
      if (next === '\n' || next === '\r') { if (!state.skip) out += '\n'; i += 2; continue; }
      i += 2;
      continue;
    }
    if (ch === '\r' || ch === '\n') { i += 1; continue; }
    if (skipChars > 0) { skipChars -= 1; i += 1; continue; }
    if (!state.skip) out += ch;
    i += 1;
  }
  const text = out
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  const paragraphs = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  return { text, paragraphs };
}

/* --------------------------------------------------------------------------
   DOCX (OOXML) minimal mais valide
   -------------------------------------------------------------------------- */

const docxRun = (text) => {
  const lines = String(text ?? '').split('\n');
  return lines.map((line, index) => {
    const br = index > 0 ? '<w:br/>' : '';
    return `${br}<w:t xml:space="preserve">${xmlEscape(line)}</w:t>`;
  }).join('');
};

function docxParagraph(text, { style, indent, bold, align } = {}) {
  const props = [];
  if (style) props.push(`<w:pStyle w:val="${style}"/>`);
  if (align === 'center') props.push('<w:jc w:val="center"/>');
  if (indent) props.push(`<w:ind w:left="${indent}" w:hanging="${Math.min(indent, 220)}"/>`);
  const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p>${props.length ? `<w:pPr>${props.join('')}</w:pPr>` : ''}<w:r>${rPr}${docxRun(text)}</w:r></w:p>`;
}

function docxTable(rows) {
  const maxCols = Math.max(1, ...rows.map((row) => row.length));
  const colWidth = Math.floor(9000 / maxCols);
  const body = rows.map((row, rowIndex) => {
    const cells = [];
    for (let c = 0; c < maxCols; c += 1) {
      const text = String(row[c] ?? '');
      const header = rowIndex === 0;
      const shading = header ? '<w:shd w:val="clear" w:color="auto" w:fill="EFE9DA"/>' : '';
      cells.push(`<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/>${shading}</w:tcPr>${docxParagraph(text, { bold: header })}</w:tc>`);
    }
    return `<w:tr>${cells.join('')}</w:tr>`;
  }).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B8B2A6"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: maxCols }, () => `<w:gridCol w:w="${colWidth}"/>`).join('')}</w:tblGrid>${body}</w:tbl>`;
}

/**
 * blocks : h1..h3, p, li, pagebreak, table.
 * Renvoie un Uint8Array .docx valide.
 */
export async function buildDocxBytes(blocks, meta = {}, keepMetadata = true) {
  const { zipSync, strToU8 } = await import('fflate');
  const body = [];
  let listOrdinal = 0;
  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === 'pagebreak') {
      body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      listOrdinal = 0;
      continue;
    }
    if (block.type === 'table') {
      if (Array.isArray(block.rows) && block.rows.length) body.push(docxTable(block.rows));
      continue;
    }
    if (block.type === 'img') {
      // Les images ne sont pas incorporées dans le DOCX simplifié (limite annoncée).
      continue;
    }
    const type = block.type || 'p';
    if (type === 'h1' || type === 'h2' || type === 'h3') {
      body.push(docxParagraph(block.text || '', { style: type === 'h1' ? 'Heading1' : type === 'h2' ? 'Heading2' : 'Heading3' }));
      continue;
    }
    if (type === 'li') {
      listOrdinal += 1;
      const prefix = block.ordered ? `${listOrdinal}. ` : '• ';
      body.push(docxParagraph(prefix + (block.text || ''), { style: 'ListParagraph', indent: 420 }));
      continue;
    }
    listOrdinal = 0;
    body.push(docxParagraph(block.text || '', { style: 'Normal' }));
  }
  if (!body.length) body.push(docxParagraph('', { style: 'Normal' }));
  const title = keepMetadata ? String(meta.title || '') : '';
  const author = keepMetadata ? String(meta.author || '') : '';
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="90"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style></w:styles>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${title ? `<dc:title>${xmlEscape(title)}</dc:title>` : '<dc:title/>'}${author ? `<dc:creator>${xmlEscape(author)}</dc:creator><cp:lastModifiedBy>${xmlEscape(author)}</cp:lastModifiedBy>` : '<dc:creator/>'}<cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    'docProps/app.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Boussole</Application><AppVersion>1.0</AppVersion></Properties>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  const zipped = {};
  for (const [name, content] of Object.entries(files)) zipped[name] = strToU8(content);
  return zipSync(zipped, { level: 6 });
}

/* --------------------------------------------------------------------------
   ODT (OpenDocument Text)
   -------------------------------------------------------------------------- */

function imageSizeFromBytes(bytes, mime) {
  try {
    if (mime === 'image/png' && bytes.length > 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (mime === 'image/gif' && bytes.length > 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if ((mime === 'image/jpeg' || mime === 'image/jpg') && bytes.length > 4) {
      let i = 2;
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i += 1; continue; }
        const marker = bytes[i + 1];
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const length = (bytes[i + 2] << 8) | bytes[i + 3];
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          const height = (bytes[i + 5] << 8) | bytes[i + 6];
          const width = (bytes[i + 7] << 8) | bytes[i + 8];
          return { width, height };
        }
        i += 2 + Math.max(2, length);
      }
    }
    if (mime === 'image/webp' && bytes.length > 30 && String.fromCharCode(...bytes.slice(12, 16)) === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
  } catch { /* dimensions inconnues */ }
  return null;
}

function extractDataUrl(value) {
  const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(String(value || '').trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  try {
    const bytes = fromBase64(match[2]);
    return { mime, bytes };
  } catch {
    return null;
  }
}

const ODT_IMAGE_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
};

const ODT_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0" office:version="1.3"';

/**
 * blocks : h1..h6, p, li (ordered), table, img { dataUrl }, pagebreak.
 * Renvoie un Uint8Array .odt valide (mimetype en premier, non compressé).
 */
export async function buildOdtBytes(blocks, meta = {}, keepMetadata = true) {
  const { zipSync, strToU8 } = await import('fflate');
  const images = [];
  const listCounters = new Map();
  let tableCount = 0;
  const content = [];
  let listBuffer = [];
  let listOrdered = false;
  const flushList = () => {
    if (!listBuffer.length) return;
    content.push(`<text:list text:style-name="${listOrdered ? 'L1' : 'L2'}">${listBuffer.map((item) => `<text:list-item><text:p text:style-name="Standard">${xmlEscape(item)}</text:p></text:list-item>`).join('')}</text:list>`);
    listBuffer = [];
  };
  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === 'li') {
      const ordered = Boolean(block.ordered);
      if (listBuffer.length && ordered !== listOrdered) flushList();
      listOrdered = ordered;
      listBuffer.push(block.text || '');
      continue;
    }
    flushList();
    if (block.type === 'pagebreak') {
      content.push('<text:p text:style-name="Standard"><text:soft-page-break/></text:p>');
      continue;
    }
    if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3' || block.type === 'h4' || block.type === 'h5' || block.type === 'h6') {
      const level = Number(block.type.slice(1)) || 1;
      content.push(`<text:h text:outline-level="${level}" text:style-name="Heading_20_${level}">${xmlEscape(block.text || '')}</text:h>`);
      continue;
    }
    if (block.type === 'table') {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      if (!rows.length) continue;
      tableCount += 1;
      const cols = Math.max(1, ...rows.map((row) => row.length));
      const rowsXml = rows.map((row) => `<table:table-row>${Array.from({ length: cols }, (_, c) => `<table:table-cell office:value-type="string"><text:p text:style-name="Table_20_Contents">${xmlEscape(row[c] ?? '')}</text:p></table:table-cell>`).join('')}</table:table-row>`).join('');
      content.push(`<table:table table:name="Tableau${tableCount}"><table:table-column table:number-columns-repeated="${cols}"/>${rowsXml}</table:table><text:p text:style-name="Standard"/>`);
      continue;
    }
    if (block.type === 'img') {
      const decoded = extractDataUrl(block.dataUrl);
      if (!decoded) continue;
      const ext = ODT_IMAGE_EXT[decoded.mime];
      if (!ext) continue;
      const dims = imageSizeFromBytes(decoded.bytes, decoded.mime) || { width: 640, height: 480 };
      let wCm = (dims.width / 96) * 2.54;
      let hCm = (dims.height / 96) * 2.54;
      const maxW = 16; const maxH = 22;
      const scale = Math.min(1, maxW / wCm, maxH / hCm);
      wCm *= scale; hCm *= scale;
      images.push({ name: `image${images.length + 1}.${ext}`, bytes: decoded.bytes, mime: decoded.mime });
      const pic = images[images.length - 1];
      content.push(`<text:p text:style-name="Standard"><draw:frame draw:name="${xmlEscape(pic.name)}" text:anchor-type="as-char" svg:width="${wCm.toFixed(2)}cm" svg:height="${hCm.toFixed(2)}cm" draw:z-index="${images.length}"><draw:image xlink:href="Pictures/${pic.name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></text:p>`);
      continue;
    }
    content.push(`<text:p text:style-name="Standard">${xmlEscape(block.text || '')}</text:p>`);
  }
  flushList();
  if (!content.length) content.push('<text:p text:style-name="Standard"/>');

  const title = keepMetadata ? String(meta.title || '') : '';
  const author = keepMetadata ? String(meta.author || '') : '';
  const automaticStyles = `<office:automatic-styles><text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style><text:list-style style:name="L2"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style></office:automatic-styles>`;
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODT_NS}>${automaticStyles}<office:body><office:text>${content.join('')}</office:text></office:body></office:document-content>`;
  const headingStyles = [1, 2, 3, 4, 5, 6].map((level) => {
    const size = [18, 15, 13, 12, 11, 11][level - 1];
    return `<style:style style:name="Heading_20_${level}" style:family="paragraph" style:next-style-name="Standard"><style:paragraph-properties fo:margin-top="0.35cm" fo:margin-bottom="0.15cm"/><style:text-properties fo:font-size="${size}pt" fo:font-weight="bold"/></style:style>`;
  }).join('');
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ODT_NS}><office:styles><style:style style:name="Standard" style:family="paragraph" style:class="text"><style:paragraph-properties fo:margin-bottom="0.18cm" fo:line-height="135%"/><style:text-properties fo:font-size="11pt" fo:font-family="Arial" style:font-family-generic="swiss"/></style:style>${headingStyles}<style:style style:name="Strong_20_Emphasis" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="Emphasis" style:family="text"><style:text-properties fo:font-style="italic"/></style:style><style:style style:name="Source_20_Text" style:family="text"><style:text-properties style:font-name="Liberation Mono" fo:font-family="monospace"/></style:style><style:style style:name="Quotations" style:family="paragraph"><style:paragraph-properties fo:margin-left="0.6cm" fo:margin-right="0.6cm" fo:font-style="italic"/></style:style><style:style style:name="Table_20_Contents" style:family="paragraph"><style:paragraph-properties fo:margin-top="0.05cm" fo:margin-bottom="0.05cm"/><style:text-properties fo:font-size="10pt"/></style:style></office:styles><office:automatic-styles/><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`;
  // Corrige le style de mise en page référencé par master-page.
  const stylesFull = stylesXml.replace('<office:automatic-styles/>', '<office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" style:print-orientation="portrait" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout></office:automatic-styles>');
  const metaXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta ${ODT_NS}><office:meta><meta:generator>Boussole</meta:generator>${title ? `<dc:title>${xmlEscape(title)}</dc:title>` : ''}${author ? `<dc:creator>${xmlEscape(author)}</dc:creator>` : ''}</office:meta></office:document-meta>`;
  const manifestEntries = [
    '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>',
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>',
    '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>',
    '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>',
    ...images.map((img) => `<manifest:file-entry manifest:full-path="Pictures/${xmlEscape(img.name)}" manifest:media-type="${img.mime}"/>`),
  ].join('');
  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">${manifestEntries}</manifest:manifest>`;
  const entries = {
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8(contentXml),
    'styles.xml': strToU8(stylesFull),
    'meta.xml': strToU8(metaXml),
    'META-INF/manifest.xml': strToU8(manifestXml),
  };
  for (const img of images) entries[`Pictures/${img.name}`] = img.bytes;
  return zipSync(entries, { level: 6 });
}

/* --------------------------------------------------------------------------
   EPUB 3
   -------------------------------------------------------------------------- */

function deterministicUuid(seed) {
  let h1 = 0x811c9dc5; let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 ^ seed.charCodeAt(i), 2246822519) >>> 0;
  }
  const hex = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + h1.toString(16).padStart(8, '0')).slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** chapters : [{ title, nodes: [{ type:'h'|'p'|'li', text }] }] ou { title, html } */
export async function buildEpubBytes({ title, author, language = 'fr', chapters, keepMetadata = true }) {
  const { zipSync, strToU8 } = await import('fflate');
  const bookTitle = keepMetadata ? (title || 'Document') : 'Document';
  const bookAuthor = keepMetadata ? (author || '') : '';
  const safeChapters = (chapters || []).map((chapter, index) => {
    let body = chapter.html;
    if (!body) {
      body = (chapter.nodes || []).map((node) => {
        if (node.type === 'h') return `<h2>${htmlEscape(node.text || '')}</h2>`;
        if (node.type === 'li') return `<p class="list-item">• ${htmlEscape(node.text || '')}</p>`;
        return `<p>${htmlEscape(node.text || '')}</p>`;
      }).join('\n');
    }
    const heading = htmlEscape(chapter.title || `Chapitre ${index + 1}`);
    const xhtml = `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${htmlEscape(language)}" lang="${htmlEscape(language)}"><head><meta charset="utf-8"/><title>${heading}</title><link rel="stylesheet" type="text/css" href="../styles/style.css"/></head><body><section epub:type="chapter"><h1>${heading}</h1>${body}</section></body></html>`;
    return { id: `chap${String(index + 1).padStart(3, '0')}`, title: chapter.title || `Chapitre ${index + 1}`, xhtml };
  });
  if (!safeChapters.length) throw new ConversionError('Aucun chapitre lisible à placer dans l’EPUB.');
  const uuid = deterministicUuid(`${title || ''}|${safeChapters.map((c) => c.title).join('|')}`);
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const manifest = safeChapters.map((ch) => `<item id="${ch.id}" href="text/${ch.id}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  // Le document de navigation est un XHTML séparé avec la propriété nav.
  const navItems = safeChapters.map((ch, i) => `<li><a href="text/${ch.id}.xhtml">${htmlEscape(ch.title)}</a></li>`).join('');
  const navXhtml = `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${htmlEscape(language)}" lang="${htmlEscape(language)}"><head><meta charset="utf-8"/><title>Sommaire</title><link rel="stylesheet" type="text/css" href="styles/style.css"/></head><body><nav epub:type="toc" id="toc"><h1>Sommaire</h1><ol>${navItems}</ol></nav></body></html>`;
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${htmlEscape(language)}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">urn:uuid:${uuid}</dc:identifier><dc:title>${htmlEscape(bookTitle)}</dc:title><dc:language>${htmlEscape(language)}</dc:language>${bookAuthor ? `<dc:creator>${htmlEscape(bookAuthor)}</dc:creator>` : ''}<meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="styles/style.css" media-type="text/css"/>${manifest}</manifest><spine>${safeChapters.map((ch) => `<itemref idref="${ch.id}"/>`).join('')}</spine></package>`;
  const nav = navXhtml;
  const css = `body{font-family:Georgia,"Times New Roman",serif;line-height:1.6;margin:0 5%;color:#1a1a1a}h1{font-size:1.5em;line-height:1.25;margin:1.2em 0 .8em}p{margin:0 0 .9em;text-align:justify}.list-item{margin-left:1em;text-align:left}`;
  const entries = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OEBPS/content.opf': strToU8(opf),
    'OEBPS/nav.xhtml': strToU8(nav),
    'OEBPS/styles/style.css': strToU8(css),
  };
  for (const chapter of safeChapters) entries[`OEBPS/text/${chapter.id}.xhtml`] = strToU8(chapter.xhtml);
  return zipSync(entries, { level: 6 });
}
