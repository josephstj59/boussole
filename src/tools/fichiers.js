import './fichiers.css';
import {
  icon, escapeHtml, showToast, copyText, formatFileSize, fmtFlex,
} from '../lib/ui.js';
import {
  downloadBlob, downloadText, fileToText, fileToArrayBuffer, fieldsHTML, readFields,
} from '../lib/toolkit.js';

/* ==========================================================================
   Fichiers & documents — tout reste dans le navigateur.
   Les grosses bibliothèques (PDF, ZIP) sont chargées à la demande.
   ========================================================================== */

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 180 * 1024 * 1024;

let pdfLibPromise = null;
let pdfJsPromise = null;
let zipPromise = null;

const loadPdfLib = () => {
  pdfLibPromise ||= import('pdf-lib');
  return pdfLibPromise;
};

const loadPdfJs = async () => {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      return pdfjs;
    })();
  }
  return pdfJsPromise;
};

const loadZip = () => {
  zipPromise ||= import('fflate');
  return zipPromise;
};

const bytesOf = async (file) => new Uint8Array(await fileToArrayBuffer(file));

const fileSize = (file) => (Number.isFinite(file?.size) ? formatFileSize(file.size) : '—');

const safeName = (name, fallback = 'document') =>
  String(name || fallback).replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 80) || fallback;

const downloadBytes = (name, bytes, mime = 'application/octet-stream') => {
  downloadBlob(name, new Blob([bytes], { type: mime }));
};

const PDF_MIME = 'application/pdf';

function validateFiles(files, { required = true, max = MAX_FILE_BYTES } = {}) {
  const list = (files || []).filter(Boolean);
  if (required && !list.length) throw new Error('Choisissez au moins un fichier.');
  if (list.some((file) => file.size > max)) {
    throw new Error(`Chaque fichier doit faire moins de ${formatFileSize(max)}.`);
  }
  const total = list.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_TOTAL_BYTES) throw new Error(`Le total dépasse ${formatFileSize(MAX_TOTAL_BYTES)}.`);
  return list;
}

/* ------------------------------ PDF : outils ----------------------------- */

async function loadPdf(bytes) {
  const { PDFDocument } = await loadPdfLib();
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    throw new Error('PDF illisible ou protégé. Essayez un fichier non verrouillé.');
  }
}

async function savePdf(pdf) {
  return new Uint8Array(await pdf.save({ useObjectStreams: true }));
}

async function copyPages(src, pageNumbers) {
  const { PDFDocument } = await loadPdfLib();
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pageNumbers.map((n) => n - 1));
  copied.forEach((page) => out.addPage(page));
  return out;
}

function parseRanges(input, max, { allowEmpty = false, requireAll = false } = {}) {
  const raw = String(input || '').trim();
  if (!raw) {
    if (allowEmpty) return Array.from({ length: max }, (_, i) => i + 1);
    throw new Error('Indiquez les pages, par exemple 1-3,5.');
  }
  const pages = [];
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) throw new Error(`Plage de pages invalide : « ${token} ».`);
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > max) {
      throw new Error(`Les pages doivent être comprises entre 1 et ${max}.`);
    }
    for (let page = start; page <= end; page += 1) pages.push(page);
  }
  if (!pages.length) throw new Error('Aucune page valide indiquée.');
  if (requireAll) {
    if (pages.length !== max || new Set(pages).size !== max) {
      throw new Error(`Indiquez toutes les pages, une seule fois (1 à ${max}).`);
    }
  }
  return pages;
}

function pdfSafeText(value) {
  return String(value ?? '')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/æ/g, 'ae')
    .replace(/Æ/g, 'AE')
    .replace(/€/g, 'EUR')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]/g, '?');
}

function wrapText(text, font, size, maxWidth) {
  const lines = [];
  for (const paragraph of String(text || '').split(/\r?\n/)) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let chunk = '';
          for (const char of word) {
            if (font.widthOfTextAtSize(chunk + char, size) > maxWidth) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

async function extractPdfText(bytes) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        text += item.str || '';
        if (item.hasEOL) text += '\n';
        else text += ' ';
      }
      pages.push(text.replace(/[ \t]+\n/g, '\n').trim());
    }
    return pages;
  } finally {
    await task.destroy().catch(() => {});
  }
}

async function renderPdfPages(bytes, { scale = 1.5, pages = null } = {}) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const wanted = pages || Array.from({ length: doc.numPages }, (_, i) => i + 1);
    const canvases = [];
    for (const pageNumber of wanted) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      canvases.push({ canvas, pageNumber });
    }
    return canvases;
  } finally {
    await task.destroy().catch(() => {});
  }
}

const canvasBytes = (canvas, type = 'image/png', quality = 0.92) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Impossible de créer l’image.'));
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      type,
      quality,
    );
  });

/* ------------------------------- CSV / XLSX ------------------------------ */

function parseCSV(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.replace(/\r$/, ''));
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

function csvCell(value, delimiter = ',') {
  const text = String(value ?? '');
  return /["\n\r]/.test(text) || text.includes(delimiter) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCSV(rows, delimiter = ',') {
  return rows.map((row) => row.map((cell) => csvCell(cell, delimiter)).join(delimiter)).join('\r\n');
}

const xmlEscape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const columnName = (index) => {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
};

function xlsxFromRows(rows, sheetName = 'Feuille1') {
  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, colIndex) => {
          const ref = `${columnName(colIndex)}${rowIndex + 1}`;
          const text = String(value ?? '');
          if (text === '') return '';
          const numeric = /^-?(?:\d+|\d*[.,]\d+)$/.test(text.trim()) && !/^0\d/.test(text.trim());
          if (numeric) {
            return `<c r="${ref}"><v>${text.replace(',', '.')}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  return files;
}

async function xlsxBytes(rows, sheetName) {
  const { zipSync, strToU8 } = await loadZip();
  const files = xlsxFromRows(rows, sheetName);
  const zipped = {};
  for (const [name, content] of Object.entries(files)) zipped[name] = strToU8(content);
  return zipSync(zipped, { level: 6 });
}

async function xlsxToRows(bytes) {
  const { unzipSync, strFromU8 } = await loadZip();
  let zip;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new Error('Classeur XLSX illisible.');
  }
  const sheetEntry = Object.keys(zip).find((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  if (!sheetEntry) throw new Error('Aucune feuille de calcul trouvée dans ce classeur.');
  const parser = new DOMParser();
  const sharedXml = zip['xl/sharedStrings.xml'] ? strFromU8(zip['xl/sharedStrings.xml']) : '';
  const shared = [];
  if (sharedXml) {
    const sharedDoc = parser.parseFromString(sharedXml, 'application/xml');
    Array.from(sharedDoc.getElementsByTagName('si')).forEach((si) => {
      shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent || '').join(''));
    });
  }
  const sheetDoc = parser.parseFromString(strFromU8(zip[sheetEntry]), 'application/xml');
  if (sheetDoc.querySelector('parsererror')) throw new Error('Feuille de calcul illisible.');
  const rows = [];
  Array.from(sheetDoc.getElementsByTagName('row')).forEach((rowEl) => {
    const row = [];
    Array.from(rowEl.getElementsByTagName('c')).forEach((cell) => {
      const ref = cell.getAttribute('r') || '';
      const letters = (ref.match(/^[A-Z]+/i) || ['A'])[0].toUpperCase();
      let col = 0;
      for (const char of letters) col = col * 26 + (char.charCodeAt(0) - 64);
      col -= 1;
      const type = cell.getAttribute('t');
      let value = '';
      if (type === 'inlineStr') {
        value = Array.from(cell.getElementsByTagName('t')).map((t) => t.textContent || '').join('');
      } else if (type === 's') {
        const index = Number(cell.getElementsByTagName('v')[0]?.textContent || -1);
        value = shared[index] ?? '';
      } else {
        value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
      }
      row[col] = value;
    });
    rows.push(Array.from(row, (value) => value ?? ''));
  });
  return rows;
}

/* ------------------------------- DOCX ------------------------------------ */

async function docxToText(bytes) {
  const { unzipSync, strFromU8 } = await loadZip();
  let zip;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new Error('DOCX illisible.');
  }
  const entry = zip['word/document.xml'];
  if (!entry) throw new Error('Ce fichier ne contient pas de document Word lisible.');
  const doc = new DOMParser().parseFromString(strFromU8(entry), 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Document Word illisible.');
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
  const list = paragraphs.length ? paragraphs : Array.from(doc.getElementsByTagName('p'));
  return list
    .map((paragraph) => {
      const texts = Array.from(paragraph.getElementsByTagName('w:t'));
      const nodes = texts.length ? texts : Array.from(paragraph.getElementsByTagName('t'));
      return nodes.map((node) => node.textContent || '').join('');
    })
    .filter((line, index, all) => line.trim() || (index > 0 && index < all.length - 1))
    .join('\n');
}

async function textToDocx(text) {
  const { zipSync, strToU8 } = await loadZip();
  const paragraphs = String(text || '').split(/\r?\n/).map((line) =>
    `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`,
  ).join('');
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
  };
  const zipped = {};
  for (const [name, content] of Object.entries(files)) zipped[name] = strToU8(content);
  return zipSync(zipped, { level: 6 });
}

/* --------------------------- Fabrique de fichiers ------------------------ */

function fileActionTool(config) {
  const {
    id, title, category, icon: iconName, accent = 'blue', description, keywords = [],
    files = [], fields = [], actionLabel = 'Traiter', note = '', resultLabel = 'Fichiers prêts',
    run, accept = '', multiple = false,
  } = config;

  return {
    id, title, category, icon: iconName, accent, description,
    keywords: [...new Set([...keywords, 'fichier', 'télécharger', 'convertir', 'local'])],
    render() {
      return `
        <div class="tool-grid">
          <div class="tool-form">
            ${files.map((file) => `
              <div class="field">
                <label class="file-drop">
                  <span class="file-drop__icon">${icon(file.icon || 'FileUp')}</span>
                  <strong>${escapeHtml(file.label || 'Choisir un fichier')}</strong>
                  <small>${escapeHtml(file.hint || 'Cliquez ou déposez un fichier ici')}</small>
                  <input type="file" data-file="${escapeHtml(file.id)}" accept="${escapeHtml(file.accept || accept)}"${file.multiple || multiple ? ' multiple' : ''} />
                </label>
                <div class="file-selection" data-selection="${escapeHtml(file.id)}" aria-live="polite">Aucun fichier sélectionné.</div>
              </div>`).join('')}
            ${fields.length ? `<div class="control-grid">${fieldsHTML(id, fields)}</div>` : ''}
            <button type="button" class="btn btn--ink btn--block" data-action="run">${icon('Play')}<span>${escapeHtml(actionLabel)}</span></button>
            <p class="file-status" data-status role="status" aria-live="polite"></p>
            ${note ? `<div class="note">${icon('Info')}<p>${note}</p></div>` : ''}
          </div>
          <aside class="result-card file-result" aria-live="polite">
            <div class="result-head"><span class="result-label">${escapeHtml(resultLabel)}</span></div>
            <div data-result><p class="file-placeholder">Vos fichiers traités apparaîtront ici. Aucun envoi sur Internet.</p></div>
          </aside>
        </div>`;
    },
    init(root) {
      const q = (selector) => root.querySelector(selector);
      const selected = {};
      const runBtn = q('[data-action="run"]');
      const status = q('[data-status]');
      const result = q('[data-result]');
      const originalLabel = runBtn.innerHTML;

      const setStatus = (message, tone = '') => {
        status.textContent = message;
        status.dataset.tone = tone;
      };

      files.forEach((file) => {
        const input = root.querySelector(`[data-file="${file.id}"]`);
        const selection = root.querySelector(`[data-selection="${file.id}"]`);
        input.addEventListener('change', () => {
          selected[file.id] = Array.from(input.files || []);
          if (!selected[file.id].length) {
            selection.textContent = 'Aucun fichier sélectionné.';
            return;
          }
          selection.innerHTML = selected[file.id]
            .map((item) => `<span class="file-chip">${icon('FileText')}<span>${escapeHtml(item.name)}</span><small>${fileSize(item)}</small></span>`)
            .join('');
          setStatus('');
        });
      });

      runBtn.addEventListener('click', async () => {
        runBtn.disabled = true;
        runBtn.innerHTML = `${icon('RefreshCw')}<span>Traitement…</span>`;
        setStatus('Traitement en cours dans votre navigateur…');
        result.innerHTML = '<p class="file-placeholder">Traitement en cours…</p>';
        try {
          const fileValues = {};
          for (const file of files) fileValues[file.id] = selected[file.id] || [];
          const values = readFields(fields, root);
          const output = await run(fileValues, values, { setStatus });
          if (!output) throw new Error('Aucun résultat produit.');
          const outputs = output.outputs || [];
          if (!output.text && !outputs.length) throw new Error('Aucun fichier produit.');
          result.innerHTML = `
            ${output.text ? `<pre class="text-output has-content">${escapeHtml(output.text)}</pre>` : ''}
            ${outputs.length ? `
              <div class="file-outputs">
                ${outputs.map((item, index) => `
                  <button type="button" class="file-output" data-output="${index}">
                    ${icon(item.icon || 'Download')}
                    <span><strong>${escapeHtml(item.name)}</strong><small>${item.bytes ? formatFileSize(item.bytes.length) : ''}</small></span>
                    ${icon('Download')}
                  </button>`).join('')}
                ${outputs.length > 1 ? `<button type="button" class="btn btn--ghost btn--sm" data-download-all>${icon('FileArchive')}<span>Tout télécharger en ZIP</span></button>` : ''}
              </div>` : ''}
            ${output.note ? `<p class="text-output__note">${escapeHtml(output.note)}</p>` : ''}`;
          result.querySelectorAll('[data-output]').forEach((button) => {
            button.addEventListener('click', () => {
              const item = outputs[Number(button.dataset.output)];
              downloadBytes(item.name, item.bytes, item.mime);
              showToast('Téléchargement lancé');
            });
          });
          result.querySelector('[data-download-all]')?.addEventListener('click', async () => {
            try {
              const { zipSync } = await loadZip();
              const entries = {};
              outputs.forEach((item) => { entries[item.name] = item.bytes; });
              const zipped = zipSync(entries, { level: 6 });
              downloadBytes(`${safeName(title)}.zip`, zipped, 'application/zip');
              showToast('Archive ZIP téléchargée');
            } catch (error) {
              showToast(error.message || 'Création du ZIP impossible.');
            }
          });
          setStatus(output.status || 'Terminé. Vos fichiers sont prêts.', 'success');
        } catch (error) {
          console.error(`Erreur fichier (${id})`, error);
          result.innerHTML = `<p class="file-placeholder file-placeholder--error">${escapeHtml(error.message || 'Le traitement a échoué.')}</p>`;
          setStatus(error.message || 'Le traitement a échoué.', 'error');
        } finally {
          runBtn.disabled = false;
          runBtn.innerHTML = originalLabel;
        }
      });
    },
  };
}

/* ------------------------------- Outils PDF ------------------------------ */

const mergePdf = fileActionTool({
  id: 'fusionneur-pdf',
  title: 'Fusionner des PDF',
  category: 'Fichiers & documents',
  icon: 'Files',
  accent: 'red',
  description: 'Rassemblez plusieurs PDF dans un seul document, dans l’ordre de votre choix.',
  keywords: ['pdf', 'fusionner', 'assembler', 'combiner', 'merge', 'documents'],
  files: [{ id: 'pdfs', label: 'Choisir des PDF', accept: '.pdf,application/pdf', multiple: true, hint: 'Plusieurs fichiers, dans l’ordre d’ajout', icon: 'Files' }],
  actionLabel: 'Fusionner les PDF',
  resultLabel: 'PDF fusionné',
  note: 'L’ordre de sélection est conservé. Les formulaires et signatures existants restent dans les pages copiées.',
  async run(fileValues) {
    const list = validateFiles(fileValues.pdfs);
    if (list.length < 2) throw new Error('Choisissez au moins deux PDF.');
    const { PDFDocument } = await loadPdfLib();
    const merged = await PDFDocument.create();
    for (const file of list) {
      const src = await loadPdf(await bytesOf(file));
      const pages = await merged.copyPages(src, src.getPageIndices());
      pages.forEach((page) => merged.addPage(page));
    }
    const bytes = await savePdf(merged);
    return { outputs: [{ name: 'boussole-fusion.pdf', bytes, mime: PDF_MIME, icon: 'FileCheck' }], status: `${list.length} PDF fusionnés.` };
  },
});

const splitPdf = fileActionTool({
  id: 'separateur-pdf',
  title: 'Séparer un PDF',
  category: 'Fichiers & documents',
  icon: 'Split',
  accent: 'blue',
  description: 'Découpez un PDF en plusieurs fichiers selon les pages ou plages choisies.',
  keywords: ['pdf', 'séparer', 'split', 'pages', 'extraire', 'découper'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [{ id: 'ranges', label: 'Pages à extraire', type: 'text', default: '1-2,3', placeholder: 'Ex. : 1-3,5', hint: 'Une plage par fichier, séparée par une virgule.' }],
  actionLabel: 'Séparer le PDF',
  resultLabel: 'Fichiers extraits',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const src = await loadPdf(await bytesOf(file));
    const ranges = String(values.ranges || '').split(',').map((part) => part.trim()).filter(Boolean);
    if (!ranges.length) throw new Error('Indiquez au moins une plage de pages.');
    const outputs = [];
    for (const range of ranges) {
      const pages = parseRanges(range, src.getPageCount());
      const out = await copyPages(src, pages);
      outputs.push({
        name: `${safeName(file.name)}-pages-${range.replace(/\s+/g, '')}.pdf`,
        bytes: await savePdf(out),
        mime: PDF_MIME,
        icon: 'FileCheck',
      });
    }
    return { outputs, status: `${outputs.length} fichier${outputs.length > 1 ? 's' : ''} créé${outputs.length > 1 ? 's' : ''}.` };
  },
});

const compressPdf = fileActionTool({
  id: 'compresseur-pdf',
  title: 'Alléger un PDF',
  category: 'Fichiers & documents',
  icon: 'FileDown',
  accent: 'yellow',
  description: 'Ré-enregistrez un PDF avec une structure plus compacte, sans envoyer le fichier.',
  keywords: ['pdf', 'compresser', 'alléger', 'optimiser', 'taille', 'poids'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  actionLabel: 'Optimiser le PDF',
  resultLabel: 'PDF optimisé',
  note: 'Cette optimisation réécrit la structure du PDF. Elle ne réduit pas les images déjà intégrées : le gain peut être nul sur un fichier déjà bien compressé.',
  async run(fileValues) {
    const [file] = validateFiles(fileValues.pdf);
    const bytes = await bytesOf(file);
    const pdf = await loadPdf(bytes);
    const out = await savePdf(pdf);
    const gain = bytes.length - out.length;
    const pct = bytes.length ? (gain / bytes.length) * 100 : 0;
    return {
      outputs: [{ name: `${safeName(file.name)}-optimise.pdf`, bytes: out, mime: PDF_MIME, icon: 'FileCheck' }],
      note: gain > 0
        ? `Taille réduite de ${formatFileSize(gain)} (${fmtFlex(pct, 1)} %).`
        : `Le fichier optimisé ne fait pas moins lourd (${formatFileSize(out.length)}). Le PDF était probablement déjà compact.`,
      status: gain > 0 ? 'PDF optimisé.' : 'PDF réenregistré, sans gain de taille.',
    };
  },
});

const wordToPdf = fileActionTool({
  id: 'word-vers-pdf',
  title: 'Word vers PDF',
  category: 'Fichiers & documents',
  icon: 'FileText',
  accent: 'red',
  description: 'Transformez un document .docx simple en PDF lisible.',
  keywords: ['word', 'docx', 'pdf', 'convertir', 'document'],
  files: [{ id: 'docx', label: 'Choisir un fichier .docx', accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', icon: 'FileText' }],
  actionLabel: 'Convertir en PDF',
  resultLabel: 'PDF créé',
  note: 'La conversion conserve le texte et les paragraphes, pas les images, tableaux ni styles avancés.',
  async run(fileValues) {
    const [file] = validateFiles(fileValues.docx);
    const text = await docxToText(await bytesOf(file));
    if (!text.trim()) throw new Error('Aucun texte détecté dans ce document.');
    const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const size = 11;
    const margin = 50;
    const width = 595.28;
    const height = 841.89;
    const maxWidth = width - margin * 2;
    const lines = wrapText(pdfSafeText(text), font, size, maxWidth);
    let page = pdf.addPage([width, height]);
    let y = height - margin;
    for (const line of lines) {
      if (y < margin + 16) {
        page = pdf.addPage([width, height]);
        y = height - margin;
      }
      page.drawText(line || ' ', { x: margin, y, size, font, color: rgb(0.07, 0.07, 0.07) });
      y -= 16;
    }
    const bytes = await savePdf(pdf);
    return { outputs: [{ name: `${safeName(file.name)}.pdf`, bytes, mime: PDF_MIME, icon: 'FileCheck' }], status: 'PDF créé.' };
  },
});

const pdfToImages = fileActionTool({
  id: 'pdf-en-images',
  title: 'PDF en images',
  category: 'Fichiers & documents',
  icon: 'FileImage',
  accent: 'yellow',
  description: 'Transformez chaque page d’un PDF en image PNG ou JPEG.',
  keywords: ['pdf', 'image', 'png', 'jpeg', 'page', 'convertir'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [
    { id: 'scale', label: 'Qualité', type: 'select', default: '1.5', options: [{ value: '1', label: 'Standard (1×)' }, { value: '1.5', label: 'Bonne (1,5×)' }, { value: '2', label: 'Haute (2×)' }] },
    { id: 'format', label: 'Format', type: 'select', default: 'png', options: [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }] },
  ],
  actionLabel: 'Convertir les pages',
  resultLabel: 'Images des pages',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const canvases = await renderPdfPages(await bytesOf(file), { scale: Number(values.scale) || 1.5 });
    const type = values.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const ext = values.format === 'jpeg' ? 'jpg' : 'png';
    const outputs = [];
    for (const { canvas, pageNumber } of canvases) {
      outputs.push({
        name: `${safeName(file.name)}-page-${pageNumber}.${ext}`,
        bytes: await canvasBytes(canvas, type, 0.92),
        mime: type,
        icon: 'FileImage',
      });
    }
    return { outputs, status: `${outputs.length} page${outputs.length > 1 ? 's' : ''} convertie${outputs.length > 1 ? 's' : ''}.` };
  },
});

const imagesToPdf = fileActionTool({
  id: 'images-en-pdf',
  title: 'Images en PDF',
  category: 'Fichiers & documents',
  icon: 'Images',
  accent: 'blue',
  description: 'Assemblez plusieurs photos ou images dans un PDF A4.',
  keywords: ['image', 'photo', 'pdf', 'assembler', 'album', 'convertir'],
  files: [{ id: 'images', label: 'Choisir des images', accept: 'image/jpeg,image/png,image/webp', multiple: true, hint: 'JPG, PNG ou WebP', icon: 'Images' }],
  actionLabel: 'Créer le PDF',
  resultLabel: 'PDF d’images',
  async run(fileValues) {
    const list = validateFiles(fileValues.images);
    const { PDFDocument } = await loadPdfLib();
    const pdf = await PDFDocument.create();
    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 36;
    for (const file of list) {
      const bytes = await bytesOf(file);
      let image;
      if (file.type === 'image/png') image = await pdf.embedPng(bytes);
      else if (file.type === 'image/jpeg') image = await pdf.embedJpg(bytes);
      else {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Image illisible.'));
          reader.readAsDataURL(file);
        });
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image illisible.'));
          el.src = dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d').drawImage(img, 0, 0);
        const png = await canvasBytes(canvas, 'image/png');
        image = await pdf.embedPng(png);
      }
      const page = pdf.addPage([pageWidth, pageHeight]);
      const maxW = pageWidth - margin * 2;
      const maxH = pageHeight - margin * 2;
      const scale = Math.min(maxW / image.width, maxH / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      page.drawImage(image, { x: (pageWidth - w) / 2, y: (pageHeight - h) / 2, width: w, height: h });
    }
    return { outputs: [{ name: 'boussole-images.pdf', bytes: await savePdf(pdf), mime: PDF_MIME, icon: 'FileCheck' }], status: `${list.length} image${list.length > 1 ? 's' : ''} ajoutée${list.length > 1 ? 's' : ''}.` };
  },
});

const rotatePdf = fileActionTool({
  id: 'rotation-pdf',
  title: 'Faire pivoter un PDF',
  category: 'Fichiers & documents',
  icon: 'RotateCw',
  accent: 'red',
  description: 'Redressez les pages d’un PDF de 90°, 180° ou 270°.',
  keywords: ['pdf', 'rotation', 'pivoter', 'redresser', 'pages'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [
    { id: 'angle', label: 'Rotation', type: 'select', default: '90', options: [{ value: '90', label: '90° horaire' }, { value: '180', label: '180°' }, { value: '270', label: '90° antihoraire' }] },
    { id: 'pages', label: 'Pages (vide = toutes)', type: 'text', default: '', placeholder: 'Ex. : 1-3,5' },
  ],
  actionLabel: 'Faire pivoter',
  resultLabel: 'PDF pivoté',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const pdf = await loadPdf(await bytesOf(file));
    const pages = parseRanges(values.pages, pdf.getPageCount(), { allowEmpty: true });
    const { degrees } = await loadPdfLib();
    pages.forEach((n) => {
      const page = pdf.getPage(n - 1);
      page.setRotation(degrees((page.getRotation().angle + Number(values.angle)) % 360));
    });
    return { outputs: [{ name: `${safeName(file.name)}-pivote.pdf`, bytes: await savePdf(pdf), mime: PDF_MIME, icon: 'FileCheck' }], status: `${pages.length} page${pages.length > 1 ? 's' : ''} pivotée${pages.length > 1 ? 's' : ''}.` };
  },
});

const reorderPdf = fileActionTool({
  id: 'reorganisation-pdf',
  title: 'Réorganiser les pages d’un PDF',
  category: 'Fichiers & documents',
  icon: 'ArrowDownUp',
  accent: 'blue',
  description: 'Changez l’ordre des pages en indiquant la nouvelle séquence.',
  keywords: ['pdf', 'pages', 'ordre', 'réorganiser', 'réordonner'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [{ id: 'order', label: 'Nouvel ordre', type: 'text', default: '2,1,3', placeholder: 'Ex. : 3,1,2', hint: 'Indiquez toutes les pages, une seule fois.' }],
  actionLabel: 'Réorganiser',
  resultLabel: 'PDF réorganisé',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const src = await loadPdf(await bytesOf(file));
    const pages = parseRanges(values.order, src.getPageCount(), { requireAll: true });
    const out = await copyPages(src, pages);
    return { outputs: [{ name: `${safeName(file.name)}-reorganise.pdf`, bytes: await savePdf(out), mime: PDF_MIME, icon: 'FileCheck' }], status: 'Pages réorganisées.' };
  },
});

const deletePdfPages = fileActionTool({
  id: 'suppression-pages',
  title: 'Supprimer des pages d’un PDF',
  category: 'Fichiers & documents',
  icon: 'FileMinus',
  accent: 'yellow',
  description: 'Retirez les pages inutiles d’un PDF en quelques secondes.',
  keywords: ['pdf', 'supprimer', 'pages', 'retirer', 'nettoyer'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [{ id: 'pages', label: 'Pages à supprimer', type: 'text', default: '1', placeholder: 'Ex. : 1-3,5' }],
  actionLabel: 'Supprimer les pages',
  resultLabel: 'PDF nettoyé',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const pdf = await loadPdf(await bytesOf(file));
    const pages = parseRanges(values.pages, pdf.getPageCount());
    if (pages.length >= pdf.getPageCount()) throw new Error('Impossible de supprimer toutes les pages du PDF.');
    [...new Set(pages)].sort((a, b) => b - a).forEach((n) => pdf.removePage(n - 1));
    return { outputs: [{ name: `${safeName(file.name)}-sans-pages.pdf`, bytes: await savePdf(pdf), mime: PDF_MIME, icon: 'FileCheck' }], status: `${pages.length} page${pages.length > 1 ? 's' : ''} supprimée${pages.length > 1 ? 's' : ''}.` };
  },
});

const extractPdfPages = fileActionTool({
  id: 'extraction-pages',
  title: 'Extraire des pages d’un PDF',
  category: 'Fichiers & documents',
  icon: 'FilePlus',
  accent: 'red',
  description: 'Créez un nouveau PDF avec seulement les pages choisies.',
  keywords: ['pdf', 'extraire', 'pages', 'sélection', 'copier'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [{ id: 'pages', label: 'Pages à garder', type: 'text', default: '1-2', placeholder: 'Ex. : 1-3,5' }],
  actionLabel: 'Extraire les pages',
  resultLabel: 'PDF extrait',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const src = await loadPdf(await bytesOf(file));
    const pages = parseRanges(values.pages, src.getPageCount());
    const out = await copyPages(src, pages);
    return { outputs: [{ name: `${safeName(file.name)}-extrait.pdf`, bytes: await savePdf(out), mime: PDF_MIME, icon: 'FileCheck' }], status: `${pages.length} page${pages.length > 1 ? 's' : ''} extraite${pages.length > 1 ? 's' : ''}.` };
  },
});

const watermarkPdf = fileActionTool({
  id: 'filigrane-pdf',
  title: 'Ajouter un filigrane à un PDF',
  category: 'Fichiers & documents',
  icon: 'Stamp',
  accent: 'blue',
  description: 'Apposez un texte discret sur toutes les pages d’un PDF.',
  keywords: ['pdf', 'filigrane', 'watermark', 'texte', 'marque'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [
    { id: 'text', label: 'Texte du filigrane', type: 'text', default: 'CONFIDENTIEL', wide: true },
    { id: 'opacity', label: 'Opacité', type: 'number', default: 0.18, min: 0.02, max: 0.8, step: 0.02 },
    { id: 'size', label: 'Taille', type: 'number', default: 48, min: 8, max: 140, step: 1, unit: 'pt' },
    { id: 'position', label: 'Position', type: 'select', default: 'diagonal', options: [{ value: 'diagonal', label: 'Diagonale' }, { value: 'center', label: 'Centre' }, { value: 'bottom', label: 'Bas de page' }] },
  ],
  actionLabel: 'Ajouter le filigrane',
  resultLabel: 'PDF filigrané',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const text = String(values.text || '').trim();
    if (!text) throw new Error('Écrivez le texte du filigrane.');
    const pdf = await loadPdf(await bytesOf(file));
    const { StandardFonts, rgb, degrees } = await loadPdfLib();
    const font = await pdf.embedFont(StandardFonts.HelveticaBold);
    const safe = pdfSafeText(text);
    const size = Math.max(8, Math.min(140, Number(values.size) || 48));
    const opacity = Math.max(0.02, Math.min(0.8, Number(values.opacity) || 0.18));
    pdf.getPages().forEach((page) => {
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(safe, size);
      if (values.position === 'diagonal') {
        page.drawText(safe, {
          x: Math.max(20, (width - textWidth * 0.72) / 2),
          y: height * 0.42,
          size,
          font,
          color: rgb(0.07, 0.07, 0.07),
          opacity,
          rotate: degrees(45),
        });
      } else if (values.position === 'bottom') {
        page.drawText(safe, { x: Math.max(20, (width - textWidth) / 2), y: 28, size: Math.min(size, 24), font, color: rgb(0.07, 0.07, 0.07), opacity });
      } else {
        page.drawText(safe, { x: Math.max(20, (width - textWidth) / 2), y: height / 2, size, font, color: rgb(0.07, 0.07, 0.07), opacity });
      }
    });
    return { outputs: [{ name: `${safeName(file.name)}-filigrane.pdf`, bytes: await savePdf(pdf), mime: PDF_MIME, icon: 'FileCheck' }], status: 'Filigrane ajouté.' };
  },
});

const numberPdfPages = fileActionTool({
  id: 'numerotation-pdf',
  title: 'Numéroter les pages d’un PDF',
  category: 'Fichiers & documents',
  icon: 'Hash',
  accent: 'yellow',
  description: 'Ajoutez une numérotation propre en bas ou en haut de chaque page.',
  keywords: ['pdf', 'numéroter', 'pages', 'numérotation', 'pagination'],
  files: [{ id: 'pdf', label: 'Choisir un PDF', accept: '.pdf,application/pdf', icon: 'FileText' }],
  fields: [
    { id: 'format', label: 'Format', type: 'select', default: 'n-total', options: [{ value: 'n-total', label: 'Page 1 / 10' }, { value: 'n', label: '1' }, { value: 'dash', label: '- 1 -' }] },
    { id: 'position', label: 'Position', type: 'select', default: 'bottom-center', options: [{ value: 'bottom-center', label: 'Bas centré' }, { value: 'bottom-right', label: 'Bas droite' }, { value: 'top-right', label: 'Haut droite' }] },
  ],
  actionLabel: 'Numéroter',
  resultLabel: 'PDF numéroté',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.pdf);
    const pdf = await loadPdf(await bytesOf(file));
    const { StandardFonts, rgb } = await loadPdfLib();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const total = pdf.getPageCount();
    pdf.getPages().forEach((page, index) => {
      const n = index + 1;
      const label = values.format === 'n' ? String(n) : values.format === 'dash' ? `- ${n} -` : `Page ${n} / ${total}`;
      const size = 9;
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(label, size);
      const x = values.position === 'bottom-right' || values.position === 'top-right' ? width - textWidth - 36 : (width - textWidth) / 2;
      const y = values.position.startsWith('top') ? height - 24 : 20;
      page.drawText(label, { x, y, size, font, color: rgb(0.25, 0.25, 0.25) });
    });
    return { outputs: [{ name: `${safeName(file.name)}-numerote.pdf`, bytes: await savePdf(pdf), mime: PDF_MIME, icon: 'FileCheck' }], status: `${total} page${total > 1 ? 's' : ''} numérotée${total > 1 ? 's' : ''}.` };
  },
});

const docxTxt = fileActionTool({
  id: 'docx-txt',
  title: 'Convertir DOCX et TXT',
  category: 'Fichiers & documents',
  icon: 'FileType',
  accent: 'blue',
  description: 'Passez d’un document Word simple à un fichier texte, ou l’inverse.',
  keywords: ['docx', 'txt', 'word', 'texte', 'convertir'],
  files: [{ id: 'file', label: 'Choisir un .docx ou .txt', accept: '.docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document', icon: 'FileText' }],
  fields: [{ id: 'mode', label: 'Conversion', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Automatique selon l’extension' }, { value: 'docx-txt', label: 'DOCX → TXT' }, { value: 'txt-docx', label: 'TXT → DOCX' }] }],
  actionLabel: 'Convertir',
  resultLabel: 'Fichier converti',
  note: 'La conversion DOCX → TXT récupère le texte des paragraphes. TXT → DOCX crée un document simple, sans styles.',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.file);
    const isDocx = /\.docx$/i.test(file.name);
    const mode = values.mode === 'auto' ? (isDocx ? 'docx-txt' : 'txt-docx') : values.mode;
    if (mode === 'docx-txt') {
      const text = await docxToText(await bytesOf(file));
      return { outputs: [{ name: `${safeName(file.name)}.txt`, bytes: new TextEncoder().encode(text), mime: 'text/plain;charset=utf-8', icon: 'FileText' }], status: 'DOCX converti en texte.' };
    }
    const text = await fileToText(file);
    const bytes = await textToDocx(text);
    return { outputs: [{ name: `${safeName(file.name)}.docx`, bytes, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', icon: 'FileCheck' }], status: 'Texte converti en DOCX.' };
  },
});

const csvExcel = fileActionTool({
  id: 'csv-excel',
  title: 'Convertir CSV et Excel',
  category: 'Fichiers & documents',
  icon: 'FileSpreadsheet',
  accent: 'yellow',
  description: 'Transformez un CSV en classeur XLSX ou un classeur simple en CSV.',
  keywords: ['csv', 'excel', 'xlsx', 'tableur', 'convertir', 'tableau'],
  files: [{ id: 'file', label: 'Choisir un .csv ou .xlsx', accept: '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', icon: 'FileSpreadsheet' }],
  fields: [
    { id: 'mode', label: 'Conversion', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Automatique selon l’extension' }, { value: 'csv-xlsx', label: 'CSV → XLSX' }, { value: 'xlsx-csv', label: 'XLSX → CSV' }] },
    { id: 'delimiter', label: 'Séparateur CSV', type: 'select', default: ',', options: [{ value: ',', label: 'Virgule' }, { value: ';', label: 'Point-virgule' }, { value: '\t', label: 'Tabulation' }] },
  ],
  actionLabel: 'Convertir',
  resultLabel: 'Fichier converti',
  note: 'La lecture XLSX prend en charge les classeurs simples (première feuille, chaînes partagées et chaînes en ligne). Les formules ne sont pas recalculées.',
  async run(fileValues, values) {
    const [file] = validateFiles(fileValues.file);
    const isXlsx = /\.xlsx$/i.test(file.name);
    const mode = values.mode === 'auto' ? (isXlsx ? 'xlsx-csv' : 'csv-xlsx') : values.mode;
    if (mode === 'csv-xlsx') {
      const text = await fileToText(file);
      const rows = parseCSV(text, values.delimiter || ',');
      if (!rows.length) throw new Error('Le CSV est vide.');
      const bytes = await xlsxBytes(rows, safeName(file.name, 'Feuille'));
      return { outputs: [{ name: `${safeName(file.name)}.xlsx`, bytes, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', icon: 'FileSpreadsheet' }], status: `${rows.length} ligne${rows.length > 1 ? 's' : ''} convertie${rows.length > 1 ? 's' : ''}.` };
    }
    const rows = await xlsxToRows(await bytesOf(file));
    if (!rows.length) throw new Error('Aucune donnée trouvée dans ce classeur.');
    const csv = toCSV(rows, values.delimiter || ',');
    return { outputs: [{ name: `${safeName(file.name)}.csv`, bytes: new TextEncoder().encode(csv), mime: 'text/csv;charset=utf-8', icon: 'FileText' }], status: `${rows.length} ligne${rows.length > 1 ? 's' : ''} exportée${rows.length > 1 ? 's' : ''}.` };
  },
});

const extractTextFile = fileActionTool({
  id: 'extraction-texte',
  title: 'Extraire le texte d’un fichier',
  category: 'Fichiers & documents',
  icon: 'FileSearch',
  accent: 'red',
  description: 'Récupérez le texte d’un PDF, DOCX, TXT, CSV, JSON ou HTML.',
  keywords: ['extraire', 'texte', 'pdf', 'docx', 'fichier', 'contenu'],
  files: [{ id: 'file', label: 'Choisir un fichier', accept: '.pdf,.docx,.txt,.csv,.json,.html,.htm', icon: 'FileSearch' }],
  actionLabel: 'Extraire le texte',
  resultLabel: 'Texte extrait',
  note: 'Le texte est affiché et peut être téléchargé en .txt. Les images et la mise en forme ne sont pas conservées.',
  async run(fileValues) {
    const [file] = validateFiles(fileValues.file);
    let text = '';
    if (/\.pdf$/i.test(file.name)) {
      const pages = await extractPdfText(await bytesOf(file));
      text = pages.map((page, index) => `--- Page ${index + 1} ---\n${page}`).join('\n\n');
    } else if (/\.docx$/i.test(file.name)) {
      text = await docxToText(await bytesOf(file));
    } else if (/\.html?$/i.test(file.name)) {
      const html = await fileToText(file);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('script,style,noscript').forEach((node) => node.remove());
      text = doc.body?.innerText || doc.body?.textContent || '';
    } else {
      text = await fileToText(file);
    }
    if (!text.trim()) throw new Error('Aucun texte détecté dans ce fichier.');
    return {
      text,
      outputs: [{ name: `${safeName(file.name)}.txt`, bytes: new TextEncoder().encode(text), mime: 'text/plain;charset=utf-8', icon: 'FileText' }],
      status: `${text.length.toLocaleString('fr-FR')} caractères extraits.`,
    };
  },
});

const zipFiles = fileActionTool({
  id: 'compression-zip',
  title: 'Créer une archive ZIP',
  category: 'Fichiers & documents',
  icon: 'FileArchive',
  accent: 'blue',
  description: 'Regroupez plusieurs fichiers dans une archive ZIP, sans les envoyer.',
  keywords: ['zip', 'archive', 'compresser', 'fichiers', 'regrouper'],
  files: [{ id: 'files', label: 'Choisir des fichiers', multiple: true, hint: 'Tous types de fichiers', icon: 'Files' }],
  actionLabel: 'Créer le ZIP',
  resultLabel: 'Archive prête',
  async run(fileValues) {
    const list = validateFiles(fileValues.files);
    const { zipSync } = await loadZip();
    const entries = {};
    for (const file of list) {
      let name = file.name;
      let i = 1;
      while (entries[name]) {
        name = `${safeName(file.name)}-${i}${file.name.match(/\.[^.]+$/)?.[0] || ''}`;
        i += 1;
      }
      entries[name] = await bytesOf(file);
    }
    const zipped = zipSync(entries, { level: 6 });
    return { outputs: [{ name: 'boussole-archive.zip', bytes: zipped, mime: 'application/zip', icon: 'FileArchive' }], status: `${list.length} fichier${list.length > 1 ? 's' : ''} ajouté${list.length > 1 ? 's' : ''}.` };
  },
});

/* --------------------------- Données : JSON / CSV ------------------------ */

const jsonCsv = {
  id: 'json-csv',
  title: 'Convertir JSON et CSV',
  category: 'Fichiers & documents',
  icon: 'FileJson',
  accent: 'blue',
  description: 'Passez d’un tableau JSON à un CSV propre, ou l’inverse.',
  keywords: ['json', 'csv', 'convertir', 'données', 'tableau', 'export'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field">
              <label for="jsoncsv-mode">Conversion</label>
              <div class="select-wrap"><select class="select" id="jsoncsv-mode"><option value="json-csv">JSON → CSV</option><option value="csv-json">CSV → JSON</option></select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="jsoncsv-delimiter">Séparateur CSV</label>
              <div class="select-wrap"><select class="select" id="jsoncsv-delimiter"><option value=",">Virgule</option><option value=";">Point-virgule</option><option value="\t">Tabulation</option></select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="field">
            <label for="jsoncsv-input">Données à convertir</label>
            <textarea class="textarea" id="jsoncsv-input" rows="12" spellcheck="false">[
  { "nom": "Camille", "ville": "Lyon", "âge": 32 },
  { "nom": "Noah", "ville": "Nantes", "âge": 27 }
]</textarea>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="jsoncsv-run">${icon('ArrowLeftRight')}<span>Convertir</span></button>
          <div class="note">${icon('Info')}<p>Les objets imbriqués sont sérialisés dans une cellule. Le CSV produit utilise des guillemets quand c’est nécessaire.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Résultat</span><button type="button" class="result-copy" id="jsoncsv-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <pre class="text-output" id="jsoncsv-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="jsoncsv-download" disabled>${icon('Download')}<span>Télécharger</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('jsoncsv-input');
    const output = $('jsoncsv-output');
    const copyBtn = $('jsoncsv-copy');
    const downloadBtn = $('jsoncsv-download');
    let current = '';
    let extension = 'csv';

    function convert() {
      const mode = $('jsoncsv-mode').value;
      const delimiter = $('jsoncsv-delimiter').value;
      try {
        if (mode === 'json-csv') {
          const data = JSON.parse(input.value);
          if (!Array.isArray(data) || !data.length) throw new Error('Le JSON doit être un tableau non vide d’objets.');
          const headers = [...new Set(data.flatMap((row) => Object.keys(row || {})))];
          const rows = [headers, ...data.map((row) => headers.map((key) => {
            const value = row?.[key];
            return value !== null && typeof value === 'object' ? JSON.stringify(value) : value ?? '';
          }))];
          current = toCSV(rows, delimiter);
          extension = 'csv';
        } else {
          const rows = parseCSV(input.value, delimiter);
          if (rows.length < 2) throw new Error('Le CSV doit contenir une ligne d’en-têtes et au moins une ligne de données.');
          const headers = rows[0];
          const objects = rows.slice(1).map((row) => Object.fromEntries(headers.map((header, index) => [header || `colonne_${index + 1}`, row[index] ?? ''])));
          current = JSON.stringify(objects, null, 2);
          extension = 'json';
        }
        output.textContent = current;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (error) {
        current = '';
        output.textContent = error.message || 'Conversion impossible.';
        output.classList.remove('has-content');
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
      }
    }

    $('jsoncsv-run').addEventListener('click', convert);
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText(`boussole-donnees.${extension}`, current, extension === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8');
      showToast('Fichier téléchargé');
    });
    convert();
  },
};

/* --------------------------- Données : XML / JSON ------------------------ */

const xmlJson = {
  id: 'xml-json',
  title: 'Convertir XML et JSON',
  category: 'Fichiers & documents',
  icon: 'CodeXml',
  accent: 'red',
  description: 'Convertissez un document XML en objet JSON, ou reconstruisez du XML.',
  keywords: ['xml', 'json', 'convertir', 'données', 'balises', 'api'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="xmljson-mode">Conversion</label>
            <div class="select-wrap"><select class="select" id="xmljson-mode"><option value="xml-json">XML → JSON</option><option value="json-xml">JSON → XML</option></select>${icon('ChevronDown')}</div>
          </div>
          <div class="field">
            <label for="xmljson-input">Données à convertir</label>
            <textarea class="textarea" id="xmljson-input" rows="12" spellcheck="false">&lt;personnes&gt;
  &lt;personne id="1"&gt;&lt;nom&gt;Camille&lt;/nom&gt;&lt;ville&gt;Lyon&lt;/ville&gt;&lt;/personne&gt;
  &lt;personne id="2"&gt;&lt;nom&gt;Noah&lt;/nom&gt;&lt;ville&gt;Nantes&lt;/ville&gt;&lt;/personne&gt;
&lt;/personnes&gt;</textarea>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="xmljson-run">${icon('ArrowLeftRight')}<span>Convertir</span></button>
          <div class="note">${icon('Info')}<p>Les attributs XML deviennent des propriétés préfixées par « @ ». Les éléments répétés deviennent des tableaux.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Résultat</span><button type="button" class="result-copy" id="xmljson-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <pre class="text-output" id="xmljson-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="xmljson-download" disabled>${icon('Download')}<span>Télécharger</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('xmljson-input');
    const output = $('xmljson-output');
    const copyBtn = $('xmljson-copy');
    const downloadBtn = $('xmljson-download');
    let current = '';
    let extension = 'json';

    function nodeToValue(node) {
      const obj = {};
      for (const attr of Array.from(node.attributes || [])) obj[`@${attr.name}`] = attr.value;
      const children = Array.from(node.children || []);
      if (!children.length) {
        const text = (node.textContent || '').trim();
        if (!Object.keys(obj).length) return text;
        if (text) obj['#text'] = text;
        return obj;
      }
      for (const child of children) {
        const value = nodeToValue(child);
        if (obj[child.tagName] === undefined) obj[child.tagName] = value;
        else if (Array.isArray(obj[child.tagName])) obj[child.tagName].push(value);
        else obj[child.tagName] = [obj[child.tagName], value];
      }
      return obj;
    }

    function valueToXml(name, value, indent = '') {
      if (Array.isArray(value)) return value.map((item) => valueToXml(name, item, indent)).join('\n');
      if (value === null || value === undefined) return `${indent}<${name}/>`;
      if (typeof value !== 'object') return `${indent}<${name}>${xmlEscape(value)}</${name}>`;
      const attrs = Object.entries(value).filter(([key]) => key.startsWith('@')).map(([key, val]) => ` ${key.slice(1)}="${xmlEscape(val)}"`).join('');
      const children = Object.entries(value).filter(([key]) => !key.startsWith('@') && key !== '#text');
      const text = value['#text'] !== undefined ? xmlEscape(value['#text']) : '';
      if (!children.length) return `${indent}<${name}${attrs}>${text}</${name}>`;
      return `${indent}<${name}${attrs}>\n${children.map(([key, val]) => valueToXml(key, val, `${indent}  `)).join('\n')}\n${indent}</${name}>`;
    }

    function convert() {
      const mode = $('xmljson-mode').value;
      try {
        if (mode === 'xml-json') {
          const doc = new DOMParser().parseFromString(input.value, 'application/xml');
          if (doc.querySelector('parsererror')) throw new Error('XML invalide. Vérifiez les balises et les guillemets.');
          const root = doc.documentElement;
          current = JSON.stringify({ [root.tagName]: nodeToValue(root) }, null, 2);
          extension = 'json';
        } else {
          const data = JSON.parse(input.value);
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Le JSON doit être un objet avec une clé racine.');
          const [rootName, rootValue] = Object.entries(data)[0];
          current = `<?xml version="1.0" encoding="UTF-8"?>\n${valueToXml(rootName, rootValue)}`;
          extension = 'xml';
        }
        output.textContent = current;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (error) {
        current = '';
        output.textContent = error.message || 'Conversion impossible.';
        output.classList.remove('has-content');
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
      }
    }

    $('xmljson-run').addEventListener('click', convert);
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText(`boussole-donnees.${extension}`, current, extension === 'json' ? 'application/json;charset=utf-8' : 'application/xml;charset=utf-8');
      showToast('Fichier téléchargé');
    });
    convert();
  },
};

/* ---------------------------- Comparateur de fichiers -------------------- */

function diffLines(a, b) {
  const left = String(a || '').split(/\r?\n/);
  const right = String(b || '').split(/\r?\n/);
  if (left.length > 900 || right.length > 900) {
    const max = Math.max(left.length, right.length);
    return Array.from({ length: max }, (_, index) => {
      if (left[index] === right[index]) return { type: 'same', text: left[index] ?? '', a: index + 1, b: index + 1 };
      if (left[index] === undefined) return { type: 'add', text: right[index] ?? '', a: '', b: index + 1 };
      if (right[index] === undefined) return { type: 'del', text: left[index] ?? '', a: index + 1, b: '' };
      return { type: 'change', text: right[index] ?? '', a: index + 1, b: index + 1 };
    });
  }
  const dp = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      dp[i][j] = left[i] === right[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      rows.push({ type: 'same', text: left[i], a: i + 1, b: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'del', text: left[i], a: i + 1, b: '' });
      i += 1;
    } else {
      rows.push({ type: 'add', text: right[j], a: '', b: j + 1 });
      j += 1;
    }
  }
  while (i < left.length) {
    rows.push({ type: 'del', text: left[i], a: i + 1, b: '' });
    i += 1;
  }
  while (j < right.length) {
    rows.push({ type: 'add', text: right[j], a: '', b: j + 1 });
    j += 1;
  }
  return rows;
}

const compareFiles = {
  id: 'comparateur-fichiers',
  title: 'Comparer deux fichiers',
  category: 'Fichiers & documents',
  icon: 'ArrowLeftRight',
  accent: 'yellow',
  description: 'Repérez les lignes ajoutées, supprimées ou modifiées entre deux textes.',
  keywords: ['comparer', 'diff', 'fichiers', 'texte', 'différences', 'lignes'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field">
              <label class="file-drop file-drop--compact"><span class="file-drop__icon">${icon('FileUp')}</span><strong>Fichier A</strong><small>Charger un texte</small><input type="file" id="diff-file-a" accept=".txt,.csv,.json,.html,.md,.xml" /></label>
            </div>
            <div class="field">
              <label class="file-drop file-drop--compact"><span class="file-drop__icon">${icon('FileUp')}</span><strong>Fichier B</strong><small>Charger un texte</small><input type="file" id="diff-file-b" accept=".txt,.csv,.json,.html,.md,.xml" /></label>
            </div>
          </div>
          <div class="field-row">
            <div class="field"><label for="diff-a">Texte A</label><textarea class="textarea" id="diff-a" rows="8" spellcheck="false">Le petit chat dort.
Il fait beau aujourd'hui.
Boussole reste simple.</textarea></div>
            <div class="field"><label for="diff-b">Texte B</label><textarea class="textarea" id="diff-b" rows="8" spellcheck="false">Le petit chat dort.
Il fait très beau aujourd'hui.
Boussole reste simple.
Une ligne en plus.</textarea></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="diff-run">${icon('ArrowLeftRight')}<span>Comparer</span></button>
          <div class="note">${icon('Info')}<p>Comparaison ligne à ligne, dans votre navigateur. Les fichiers ne sont pas envoyés.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Différences</span></div>
          <div id="diff-summary" class="diff-summary"></div>
          <div class="diff-wrap" id="diff-output"><p class="file-placeholder">Cliquez sur « Comparer ».</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const a = $('diff-a');
    const b = $('diff-b');
    const output = $('diff-output');
    const summary = $('diff-summary');

    async function loadFile(input, target) {
      const file = input.files?.[0];
      if (!file) return;
      try {
        target.value = await fileToText(file);
      } catch (error) {
        showToast(error.message || 'Lecture impossible.');
      }
    }
    $('diff-file-a').addEventListener('change', () => loadFile($('diff-file-a'), a));
    $('diff-file-b').addEventListener('change', () => loadFile($('diff-file-b'), b));

    function compare() {
      const rows = diffLines(a.value, b.value);
      const counts = rows.reduce((acc, row) => { acc[row.type] = (acc[row.type] || 0) + 1; return acc; }, {});
      summary.innerHTML = `<span class="diff-badge diff-badge--same">${counts.same || 0} identiques</span><span class="diff-badge diff-badge--add">${counts.add || 0} ajouts</span><span class="diff-badge diff-badge--del">${counts.del || 0} suppressions</span>`;
      output.innerHTML = `<div class="diff-table" role="table" aria-label="Différences ligne à ligne">${rows.map((row) => `
        <div class="diff-row diff-row--${row.type}" role="row">
          <span class="diff-num" aria-hidden="true">${row.a || ''}</span>
          <span class="diff-num" aria-hidden="true">${row.b || ''}</span>
          <span class="diff-sign" aria-hidden="true">${row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' '}</span>
          <code>${escapeHtml(row.text)}</code>
        </div>`).join('')}</div>`;
    }
    $('diff-run').addEventListener('click', compare);
    compare();
  },
};

/* ------------------------------ Visionneuse ------------------------------ */

const fileViewer = {
  id: 'visionneuse-fichiers',
  title: 'Visionneuse de fichiers',
  category: 'Fichiers & documents',
  icon: 'Eye',
  accent: 'blue',
  description: 'Prévisualisez une image, un PDF, un texte, un son ou une vidéo sans l’envoyer.',
  keywords: ['visionneuse', 'aperçu', 'fichier', 'image', 'pdf', 'audio', 'vidéo'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop"><span class="file-drop__icon">${icon('Eye')}</span><strong>Choisir un fichier</strong><small>Image, PDF, texte, audio ou vidéo</small><input type="file" id="viewer-file" /></label>
          <div class="file-selection" id="viewer-info">Aucun fichier sélectionné.</div>
          <div class="note">${icon('ShieldCheck')}<p>Le fichier reste sur votre appareil. Aucun envoi vers un serveur.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Aperçu</span></div>
          <div id="viewer-output" class="viewer-output"><p class="file-placeholder">L’aperçu apparaîtra ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('viewer-file');
    const output = $('viewer-output');
    const info = $('viewer-info');
    let objectUrl = '';

    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      info.innerHTML = `<span class="file-chip">${icon('FileText')}<span>${escapeHtml(file.name)}</span><small>${fileSize(file)}</small></span>`;
      const type = file.type || '';
      if (type.startsWith('image/')) {
        output.innerHTML = `<div class="preview-box"><img src="${objectUrl}" alt="Aperçu de ${escapeHtml(file.name)}" /></div>`;
      } else if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        output.innerHTML = `<iframe class="viewer-frame" src="${objectUrl}" title="Aperçu PDF de ${escapeHtml(file.name)}"></iframe>`;
      } else if (type.startsWith('audio/')) {
        output.innerHTML = `<audio class="viewer-media" controls src="${objectUrl}"></audio>`;
      } else if (type.startsWith('video/')) {
        output.innerHTML = `<video class="viewer-media" controls src="${objectUrl}"></video>`;
      } else if (type.startsWith('text/') || /\.(txt|csv|json|xml|html?|md|css|js)$/i.test(file.name)) {
        try {
          const text = await fileToText(file);
          output.innerHTML = `<pre class="text-output has-content">${escapeHtml(text.slice(0, 120000))}${text.length > 120000 ? '\n\n[aperçu limité à 120 000 caractères]' : ''}</pre>`;
        } catch (error) {
          output.innerHTML = `<p class="file-placeholder file-placeholder--error">${escapeHtml(error.message || 'Lecture impossible.')}</p>`;
        }
      } else {
        output.innerHTML = `<p class="file-placeholder">Ce type de fichier ne peut pas être prévisualisé ici. <a href="${objectUrl}" download="${escapeHtml(file.name)}">Télécharger le fichier</a>.</p>`;
      }
    });

    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  },
};

/* ------------------------------ Lecteur PDF ------------------------------ */

const pdfReader = {
  id: 'lecteur-pdf',
  title: 'Lire un PDF',
  category: 'Fichiers & documents',
  icon: 'BookOpen',
  accent: 'red',
  description: 'Feuilletez un PDF page par page, avec zoom, sans le quitter.',
  keywords: ['pdf', 'lecteur', 'lire', 'aperçu', 'pages', 'viewer'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop"><span class="file-drop__icon">${icon('BookOpen')}</span><strong>Choisir un PDF</strong><small>Le document reste dans votre navigateur</small><input type="file" id="reader-file" accept=".pdf,application/pdf" /></label>
          <div class="file-selection" id="reader-info">Aucun PDF sélectionné.</div>
          <div class="control-grid">
            <div class="field"><label for="reader-zoom">Zoom</label><div class="select-wrap"><select class="select" id="reader-zoom"><option value="1">100 %</option><option value="1.35" selected>135 %</option><option value="1.75">175 %</option><option value="2.2">220 %</option></select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="reader-page">Page</label><div class="control"><input class="input" id="reader-page" type="number" min="1" value="1" /><span class="control__suffix" id="reader-total">/ —</span></div></div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="reader-prev" disabled>${icon('ChevronLeft')}<span>Précédente</span></button>
            <button type="button" class="btn btn--ghost btn--sm" id="reader-next" disabled>${icon('ChevronRight')}<span>Suivante</span></button>
          </div>
          <p class="file-status" id="reader-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Le rendu utilise PDF.js. Les liens et formulaires ne sont pas interactifs dans cet aperçu.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Page du PDF</span></div>
          <div class="pdf-reader-stage" id="reader-stage"><p class="file-placeholder">Choisissez un PDF pour commencer.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('reader-file');
    const stage = $('reader-stage');
    const info = $('reader-info');
    const status = $('reader-status');
    const pageInput = $('reader-page');
    const total = $('reader-total');
    const prev = $('reader-prev');
    const next = $('reader-next');
    let doc = null;
    let task = null;
    let current = 1;
    let rendering = false;

    const setStatus = (message, error = false) => {
      status.textContent = message;
      status.dataset.tone = error ? 'error' : '';
    };

    async function renderPage() {
      if (!doc || rendering) return;
      rendering = true;
      setStatus('Rendu de la page…');
      try {
        const page = await doc.getPage(current);
        const viewport = page.getViewport({ scale: Number($('reader-zoom').value) || 1.35 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        canvas.className = 'pdf-page-canvas';
        const context = canvas.getContext('2d');
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        stage.innerHTML = '';
        stage.appendChild(canvas);
        pageInput.value = String(current);
        prev.disabled = current <= 1;
        next.disabled = current >= doc.numPages;
        setStatus(`Page ${current} sur ${doc.numPages}`);
      } catch (error) {
        setStatus(error.message || 'Rendu impossible.', true);
      } finally {
        rendering = false;
      }
    }

    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (task) {
        try { await task.destroy(); } catch { /* déjà détruit */ }
        doc = null;
        task = null;
      }
      stage.innerHTML = '<p class="file-placeholder">Chargement du PDF…</p>';
      info.innerHTML = `<span class="file-chip">${icon('FileText')}<span>${escapeHtml(file.name)}</span><small>${fileSize(file)}</small></span>`;
      try {
        const pdfjs = await loadPdfJs();
        task = pdfjs.getDocument({ data: new Uint8Array(await fileToArrayBuffer(file)) });
        doc = await task.promise;
        current = 1;
        total.textContent = `/ ${doc.numPages}`;
        pageInput.max = String(doc.numPages);
        await renderPage();
      } catch (error) {
        stage.innerHTML = `<p class="file-placeholder file-placeholder--error">${escapeHtml(error.message || 'PDF illisible.')}</p>`;
        setStatus('Impossible d’ouvrir ce PDF.', true);
      }
    });

    prev.addEventListener('click', () => { if (current > 1) { current -= 1; renderPage(); } });
    next.addEventListener('click', () => { if (doc && current < doc.numPages) { current += 1; renderPage(); } });
    pageInput.addEventListener('change', () => {
      if (!doc) return;
      const value = Math.max(1, Math.min(doc.numPages, Math.floor(Number(pageInput.value) || 1)));
      current = value;
      renderPage();
    });
    $('reader-zoom').addEventListener('change', renderPage);

    return () => {
      if (task) task.destroy().catch(() => {});
    };
  },
};

/* ---------------------------- Signature PDF ------------------------------ */

const signaturePdf = {
  id: 'signature-pdf',
  title: 'Signer un PDF',
  category: 'Fichiers & documents',
  icon: 'Signature',
  accent: 'yellow',
  description: 'Dessinez votre signature et incrustez-la dans un PDF.',
  keywords: ['pdf', 'signature', 'signer', 'dessin', 'document'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop"><span class="file-drop__icon">${icon('FileText')}</span><strong>Choisir un PDF</strong><small>Le document reste local</small><input type="file" id="sign-file" accept=".pdf,application/pdf" /></label>
          <div class="file-selection" id="sign-info">Aucun PDF sélectionné.</div>
          <div class="field">
            <div class="field-label-row"><span class="field-label">Votre signature</span><button type="button" class="text-btn" id="sign-clear">${icon('Eraser')}<span>Effacer</span></button></div>
            <canvas id="sign-pad" class="signature-pad" width="640" height="220" aria-label="Zone de dessin de la signature"></canvas>
            <p class="hint">Dessinez avec la souris ou le doigt.</p>
          </div>
          <div class="control-grid">
            <div class="field"><label for="sign-page">Page</label><div class="control"><input class="input" id="sign-page" type="number" min="1" value="1" /><span class="control__suffix">page</span></div></div>
            <div class="field"><label for="sign-width">Largeur de la signature</label><div class="control"><input class="input" id="sign-width" type="number" min="10" max="70" value="28" /><span class="control__suffix">%</span></div></div>
            <div class="field"><label for="sign-x">Position horizontale</label><div class="control"><input class="input" id="sign-x" type="number" min="0" max="100" value="62" /><span class="control__suffix">%</span></div></div>
            <div class="field"><label for="sign-y">Position depuis le bas</label><div class="control"><input class="input" id="sign-y" type="number" min="0" max="100" value="12" /><span class="control__suffix">%</span></div></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="sign-run">${icon('Signature')}<span>Incruster la signature</span></button>
          <p class="file-status" id="sign-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>La signature est une image ajoutée au PDF. Elle ne remplace pas une signature électronique certifiée.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">PDF signé</span></div>
          <div id="sign-result"><p class="file-placeholder">Le PDF signé apparaîtra ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const canvas = $('sign-pad');
    const context = canvas.getContext('2d');
    const status = $('sign-status');
    const result = $('sign-result');
    let drawing = false;
    let hasInk = false;

    context.fillStyle = 'rgba(255,255,255,0)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = 3.2;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#111111';

    const point = (event) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
    };
    canvas.addEventListener('pointerdown', (event) => {
      drawing = true;
      hasInk = true;
      canvas.setPointerCapture?.(event.pointerId);
      const p = point(event);
      context.beginPath();
      context.moveTo(p.x, p.y);
      event.preventDefault();
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!drawing) return;
      const p = point(event);
      context.lineTo(p.x, p.y);
      context.stroke();
      event.preventDefault();
    });
    const stop = () => { drawing = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointerleave', stop);
    canvas.addEventListener('pointercancel', stop);

    $('sign-clear').addEventListener('click', () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      hasInk = false;
    });

    $('sign-file').addEventListener('change', () => {
      const file = $('sign-file').files?.[0];
      $('sign-info').innerHTML = file ? `<span class="file-chip">${icon('FileText')}<span>${escapeHtml(file.name)}</span><small>${fileSize(file)}</small></span>` : 'Aucun PDF sélectionné.';
    });

    $('sign-run').addEventListener('click', async () => {
      const file = $('sign-file').files?.[0];
      if (!file) { showToast('Choisissez un PDF.'); return; }
      if (!hasInk) { showToast('Dessinez d’abord votre signature.'); return; }
      const button = $('sign-run');
      button.disabled = true;
      status.textContent = 'Ajout de la signature…';
      try {
        const pdf = await loadPdf(await bytesOf(file));
        const pageNumber = Math.max(1, Math.min(pdf.getPageCount(), Math.floor(Number($('sign-page').value) || 1)));
        const page = pdf.getPage(pageNumber - 1);
        const { width, height } = page.getSize();
        const png = await canvasBytes(canvas, 'image/png');
        const image = await pdf.embedPng(png);
        const w = Math.max(20, Math.min(width * 0.7, (Number($('sign-width').value) || 28) / 100 * width));
        const h = w * (image.height / image.width);
        const x = Math.max(0, Math.min(width - w, (Number($('sign-x').value) || 62) / 100 * width));
        const y = Math.max(0, Math.min(height - h, (Number($('sign-y').value) || 12) / 100 * height));
        page.drawImage(image, { x, y, width: w, height: h });
        const bytes = await savePdf(pdf);
        result.innerHTML = `<button type="button" class="file-output" id="sign-download">${icon('FileCheck')}<span><strong>PDF signé</strong><small>${formatFileSize(bytes.length)}</small></span>${icon('Download')}</button>`;
        $('sign-download').addEventListener('click', () => downloadBytes(`${safeName(file.name)}-signe.pdf`, bytes, PDF_MIME));
        status.textContent = 'Signature ajoutée. Téléchargez le PDF.';
      } catch (error) {
        status.textContent = error.message || 'Signature impossible.';
        status.dataset.tone = 'error';
      } finally {
        button.disabled = false;
      }
    });
  },
};

/* ------------------------------ Éditeur PDF ------------------------------ */

const pdfEditor = {
  id: 'editeur-pdf',
  title: 'Ajouter du texte à un PDF',
  category: 'Fichiers & documents',
  icon: 'FilePenLine',
  accent: 'blue',
  description: 'Posez un texte libre sur une page d’un PDF, puis téléchargez le résultat.',
  keywords: ['pdf', 'éditeur', 'texte', 'modifier', 'annoter', 'page'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop"><span class="file-drop__icon">${icon('FileText')}</span><strong>Choisir un PDF</strong><small>Le document reste local</small><input type="file" id="edit-file" accept=".pdf,application/pdf" /></label>
          <div class="file-selection" id="edit-info">Aucun PDF sélectionné.</div>
          <div class="field"><label for="edit-text">Texte à ajouter</label><textarea class="textarea" id="edit-text" rows="3">Bonjour !</textarea></div>
          <div class="control-grid">
            <div class="field"><label for="edit-page">Page</label><div class="control"><input class="input" id="edit-page" type="number" min="1" value="1" /></div></div>
            <div class="field"><label for="edit-size">Taille</label><div class="control"><input class="input" id="edit-size" type="number" min="6" max="72" value="18" /><span class="control__suffix">pt</span></div></div>
            <div class="field"><label for="edit-x">Position horizontale</label><div class="control"><input class="input" id="edit-x" type="number" min="0" max="100" value="10" /><span class="control__suffix">%</span></div></div>
            <div class="field"><label for="edit-y">Position depuis le bas</label><div class="control"><input class="input" id="edit-y" type="number" min="0" max="100" value="50" /><span class="control__suffix">%</span></div></div>
            <div class="field"><label for="edit-color">Couleur</label><input class="input" id="edit-color" type="color" value="#111111" /></div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="edit-run">${icon('FilePenLine')}<span>Ajouter le texte</span></button>
          <p class="file-status" id="edit-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Éditeur simple : il ajoute du texte par-dessus la page, sans modifier le contenu existant.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">PDF modifié</span></div>
          <div id="edit-result"><p class="file-placeholder">Le PDF modifié apparaîtra ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const status = $('edit-status');
    const result = $('edit-result');
    $('edit-file').addEventListener('change', () => {
      const file = $('edit-file').files?.[0];
      $('edit-info').innerHTML = file ? `<span class="file-chip">${icon('FileText')}<span>${escapeHtml(file.name)}</span><small>${fileSize(file)}</small></span>` : 'Aucun PDF sélectionné.';
    });
    $('edit-run').addEventListener('click', async () => {
      const file = $('edit-file').files?.[0];
      const text = $('edit-text').value.trim();
      if (!file) { showToast('Choisissez un PDF.'); return; }
      if (!text) { showToast('Écrivez le texte à ajouter.'); return; }
      const button = $('edit-run');
      button.disabled = true;
      status.textContent = 'Ajout du texte…';
      try {
        const pdf = await loadPdf(await bytesOf(file));
        const pageNumber = Math.max(1, Math.min(pdf.getPageCount(), Math.floor(Number($('edit-page').value) || 1)));
        const page = pdf.getPage(pageNumber - 1);
        const { StandardFonts, rgb } = await loadPdfLib();
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const size = Math.max(6, Math.min(72, Number($('edit-size').value) || 18));
        const hex = $('edit-color').value.replace('#', '');
        const color = rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
        const { width, height } = page.getSize();
        const lines = wrapText(pdfSafeText(text), font, size, width * 0.8);
        const x = Math.max(0, Math.min(width - 20, (Number($('edit-x').value) || 10) / 100 * width));
        const y = Math.max(0, Math.min(height - 20, (Number($('edit-y').value) || 50) / 100 * height));
        lines.forEach((line, index) => {
          page.drawText(line, { x, y: y - index * (size + 4), size, font, color });
        });
        const bytes = await savePdf(pdf);
        result.innerHTML = `<button type="button" class="file-output" id="edit-download">${icon('FileCheck')}<span><strong>PDF modifié</strong><small>${formatFileSize(bytes.length)}</small></span>${icon('Download')}</button>`;
        $('edit-download').addEventListener('click', () => downloadBytes(`${safeName(file.name)}-modifie.pdf`, bytes, PDF_MIME));
        status.textContent = 'Texte ajouté. Téléchargez le PDF.';
      } catch (error) {
        status.textContent = error.message || 'Modification impossible.';
        status.dataset.tone = 'error';
      } finally {
        button.disabled = false;
      }
    });
  },
};

/* ------------------------------ Décompression ZIP ------------------------ */

const unzipFiles = {
  id: 'decompression-zip',
  title: 'Ouvrir une archive ZIP',
  category: 'Fichiers & documents',
  icon: 'FolderOpen',
  accent: 'red',
  description: 'Lisez le contenu d’un ZIP et téléchargez les fichiers qu’il contient.',
  keywords: ['zip', 'décompresser', 'extraire', 'archive', 'fichiers'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <label class="file-drop"><span class="file-drop__icon">${icon('FileArchive')}</span><strong>Choisir une archive ZIP</strong><small>Le contenu reste dans votre navigateur</small><input type="file" id="unzip-file" accept=".zip,application/zip,application/x-zip-compressed" /></label>
          <div class="file-selection" id="unzip-info">Aucune archive sélectionnée.</div>
          <p class="file-status" id="unzip-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Les dossiers vides ne sont pas affichés. Les fichiers sont extraits en mémoire, puis téléchargés à la demande.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Contenu de l’archive</span></div>
          <div id="unzip-list"><p class="file-placeholder">Le contenu apparaîtra ici.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('unzip-file');
    const info = $('unzip-info');
    const status = $('unzip-status');
    const list = $('unzip-list');
    let entries = [];

    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      info.innerHTML = `<span class="file-chip">${icon('FileArchive')}<span>${escapeHtml(file.name)}</span><small>${fileSize(file)}</small></span>`;
      status.textContent = 'Lecture de l’archive…';
      list.innerHTML = '<p class="file-placeholder">Lecture en cours…</p>';
      try {
        const { unzipSync } = await loadZip();
        const zip = unzipSync(await bytesOf(file));
        entries = Object.entries(zip)
          .filter(([name]) => !name.endsWith('/'))
          .map(([name, bytes]) => ({ name, bytes }));
        if (!entries.length) throw new Error('Cette archive est vide.');
        const totalUncompressed = entries.reduce((sum, entry) => sum + entry.bytes.length, 0);
        const largest = entries.reduce((best, entry) => (entry.bytes.length > best.bytes.length ? entry : best), entries[0]);
        const ratio = file.size ? totalUncompressed / file.size : 0;
        const folderCount = new Set(entries.map((entry) => (entry.name.includes('/') ? entry.name.split('/').slice(0, -1).join('/') : '')).filter(Boolean)).size;
        const statsHTML = `<div class="img-stats" style="margin-bottom:10px">
          <div class="mini-stat"><span>Archive compressée</span><strong>${formatFileSize(file.size)}</strong></div>
          <div class="mini-stat"><span>Contenu décompressé</span><strong>${formatFileSize(totalUncompressed)}</strong></div>
          <div class="mini-stat"><span>Taux de compression</span><strong>${ratio ? `${Math.round(ratio * 100)} %` : '—'}</strong></div>
          <div class="mini-stat"><span>Fichiers</span><strong>${entries.length}${folderCount ? ` · ${folderCount} dossier${folderCount > 1 ? 's' : ''}` : ''}</strong></div>
        </div>
        <p class="hint" style="margin:0 0 8px">Plus gros fichier : ${escapeHtml(largest.name.split('/').pop() || largest.name)} (${formatFileSize(largest.bytes.length)}).</p>`;
        list.innerHTML = `${statsHTML}<div class="file-outputs">${entries.map((entry, index) => `
          <button type="button" class="file-output" data-unzip="${index}">${icon('FileText')}<span><strong>${escapeHtml(entry.name)}</strong><small>${formatFileSize(entry.bytes.length)}</small></span>${icon('Download')}</button>`).join('')}</div>`;
        list.querySelectorAll('[data-unzip]').forEach((button) => {
          button.addEventListener('click', () => {
            const entry = entries[Number(button.dataset.unzip)];
            downloadBytes(entry.name.split('/').pop() || 'fichier', entry.bytes);
            showToast('Fichier téléchargé');
          });
        });
        status.textContent = `${entries.length} fichier${entries.length > 1 ? 's' : ''} dans l’archive · ${formatFileSize(totalUncompressed)} une fois décompressé${ratio ? ` (${Math.round(ratio * 100)} % de la taille de l’archive)` : ''}.`;
        status.dataset.tone = 'success';
      } catch (error) {
        entries = [];
        list.innerHTML = `<p class="file-placeholder file-placeholder--error">${escapeHtml(error.message || 'Archive illisible.')}</p>`;
        status.textContent = 'Impossible de lire cette archive.';
        status.dataset.tone = 'error';
      }
    });
  },
};

/* __CUSTOM_TOOLS_3__ */

export const fichiersTools = [
  mergePdf, splitPdf, compressPdf, wordToPdf, pdfToImages, imagesToPdf,
  rotatePdf, reorderPdf, deletePdfPages, extractPdfPages, watermarkPdf, numberPdfPages,
  docxTxt, csvExcel, extractTextFile, zipFiles,
  jsonCsv, xmlJson, compareFiles, fileViewer, pdfReader, signaturePdf, pdfEditor, unzipFiles,
];
