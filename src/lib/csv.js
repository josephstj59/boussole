/* --------------------------------------------------------------------------
   Boussole — lecture et écriture de CSV (guillemets, séparateurs, retours
   à la ligne dans les cellules). Fonctions pures.
-------------------------------------------------------------------------- */

/** Détecte le séparateur le plus probable (virgule, point-virgule, tabulation, barre). */
export function detectDelimiter(text, candidates = [',', ';', '\t', '|']) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const lines = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < source.length && lines.length < 8; i += 1) {
    const char = source[i];
    if (char === '"') {
      if (inQuotes && source[i + 1] === '"') { current += '""'; i += 1; }
      else inQuotes = !inQuotes;
      current += char;
    } else if (char === '\n' && !inQuotes) {
      if (current.trim()) lines.push(current);
      current = '';
    } else if (char !== '\r') {
      current += char;
    }
  }
  if (current.trim() && lines.length < 8) lines.push(current);
  const sample = lines.slice(0, 5);
  if (!sample.length) return ',';

  let best = ',';
  let bestScore = -1;
  for (const delimiter of candidates) {
    const counts = sample.map((line) => {
      let count = 0;
      let quote = false;
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === '"') quote = !quote;
        else if (line[i] === delimiter && !quote) count += 1;
      }
      return count;
    });
    const first = counts[0] || 0;
    if (first === 0) continue;
    const consistent = counts.slice(1).filter((count) => count === first).length;
    const score = first * 10 + consistent * 4 - Math.max(...counts.map((count) => Math.abs(count - first)));
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

/** Analyse un CSV en tableau de lignes/colonnes. Gère les guillemets doublés. */
export function parseDelimited(text, delimiter = ',') {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  if (!source.trim()) return [];
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;
  const pushField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && !fieldStarted && field === '') {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (char === delimiter) {
      pushField();
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      pushRow();
      continue;
    }
    field += char;
    fieldStarted = true;
  }
  if (inQuotes) throw new Error('Guillemet non fermé : vérifiez la fin du fichier CSV.');
  if (field !== '' || row.length > 0 || fieldStarted) pushRow();
  // Retire les lignes entièrement vides situées à la fin.
  while (rows.length && rows[rows.length - 1].every((cell) => cell === '')) rows.pop();
  return rows;
}

/** Convertit des lignes en texte CSV avec échappement des guillemets. */
export function toCSVText(rows, delimiter = ',') {
  return (rows || [])
    .map((row) => (row || []).map((cell) => {
      const value = cell === null || cell === undefined ? '' : String(cell);
      return new RegExp(`["\\n\\r${delimiter === '\t' ? '\\t' : delimiter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]`).test(value)
        ? `"${value.replace(/"/g, '""')}"`
        : value;
    }).join(delimiter))
    .join('\r\n');
}

/** Transforme un tableau en objets à partir de la première ligne. */
export function rowsToObjects(rows, hasHeader = true) {
  if (!rows.length) return { headers: [], objects: [], rows: [] };
  if (!hasHeader) {
    const headers = (rows[0] || []).map((_, index) => `Colonne ${index + 1}`);
    return { headers, objects: rows.map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']))), rows };
  }
  const width = Math.max(...rows.map((row) => row.length));
  const rawHeaders = rows[0];
  const seen = new Map();
  const headers = Array.from({ length: width }, (_, index) => {
    let name = String(rawHeaders[index] ?? '').trim() || `Colonne ${index + 1}`;
    const seenCount = seen.get(name) || 0;
    seen.set(name, seenCount + 1);
    if (seenCount > 0) name = `${name} (${seenCount + 1})`;
    return name;
  });
  const objects = rows.slice(1).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
  return { headers, objects, rows: rows.slice(1) };
}

/** Découpe un texte en lignes (pour les outils de fusion). */
export function countTextStats(text) {
  const source = String(text ?? '');
  return {
    characters: source.length,
    lines: source ? source.split(/\r?\n/).length : 0,
    words: source.trim() ? source.trim().split(/\s+/).length : 0,
    bytes: new TextEncoder().encode(source).length,
  };
}
