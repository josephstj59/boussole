/* Boussole — logique pure des outils développeur (sans IA) :
   décodage JWT, expressions cron, édition de tracé SVG, ombres CSS,
   animations CSS et art ASCII. */

import { clamp, round } from './lab-utils.js';

/* ================================ JWT ==================================== */

function decodeJwtPart(segment, label) {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new Error(`La partie « ${label} » n’est pas en Base64URL valide.`);
  }
  let base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  let binary;
  try {
    binary = atob(base64);
  } catch {
    throw new Error(`La partie « ${label} » n’a pas pu être décodée (Base64URL invalide).`);
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

/** Décode un JWT localement. La signature n’est jamais vérifiée ici. */
export function decodeJwt(input) {
  const raw = String(input ?? '').trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  if (!raw) throw new Error('Collez un jeton JWT pour le décoder.');
  const parts = raw.split('.');
  if (parts.length !== 3) {
    throw new Error(`Un jeton JWT comporte 3 parties séparées par des points (${parts.length} partie${parts.length > 1 ? 's' : ''} trouvée${parts.length > 1 ? 's' : ''}).`);
  }
  const parse = (segment, label) => {
    const text = decodeJwtPart(segment, label);
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error(`La partie « ${label} » n’est pas du JSON valide.`);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`La partie « ${label} » doit être un objet JSON.`);
    }
    return value;
  };
  const header = parse(parts[0], 'en-tête');
  const payload = parse(parts[1], 'contenu');
  return {
    header,
    payload,
    headerText: JSON.stringify(header, null, 2),
    payloadText: JSON.stringify(payload, null, 2),
    signature: parts[2] || '',
    hasSignature: Boolean(parts[2]),
  };
}

export const JWT_CLAIMS = {
  iss: 'Émetteur',
  sub: 'Sujet',
  aud: 'Destinataire',
  exp: 'Expiration',
  nbf: 'Valide à partir de',
  iat: 'Émis à',
  jti: 'Identifiant unique',
  scope: 'Portée',
  role: 'Rôle',
  email: 'E-mail',
  name: 'Nom',
};

/** Résume les dates d’un contenu JWT par rapport à maintenant. */
export function jwtTimeInfo(payload = {}, nowMs = Date.now()) {
  const items = [];
  const toDate = (value) => (typeof value === 'number' && Number.isFinite(value) ? new Date(value * 1000) : null);
  for (const claim of ['exp', 'nbf', 'iat']) {
    const date = toDate(payload[claim]);
    if (!date || Number.isNaN(date.getTime())) continue;
    let state = 'info';
    let detail = '';
    if (claim === 'exp') {
      const diff = date.getTime() - nowMs;
      if (diff <= 0) {
        state = 'expired';
        detail = `Expiré depuis ${formatRelativeDuration(-diff)}`;
      } else {
        state = 'valid';
        detail = `Expire dans ${formatRelativeDuration(diff)}`;
      }
    } else if (claim === 'nbf') {
      const diff = date.getTime() - nowMs;
      state = diff > 0 ? 'warn' : 'valid';
      detail = diff > 0 ? `Pas encore valide (dans ${formatRelativeDuration(diff)})` : 'Valide';
    } else {
      detail = 'Date d’émission';
    }
    items.push({ claim, date, state, detail });
  }
  return items;
}

export function formatRelativeDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (days) parts.push(`${days} j`);
  if (hours) parts.push(`${hours} h`);
  if (minutes) parts.push(`${minutes} min`);
  if (!days && !hours) parts.push(`${seconds} s`);
  return parts.join(' ');
}

/* ================================ Cron =================================== */

const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function parseCronField(expr, min, max, label = 'champ') {
  const text = String(expr ?? '').trim();
  if (!text) throw new Error(`Le champ ${label} est vide.`);
  const values = new Set();
  for (const part of text.split(',')) {
    if (!part) throw new Error(`Le champ ${label} contient une virgule en trop (« ${text} »).`);
    const pieces = part.split('/');
    if (pieces.length > 2) throw new Error(`Expression invalide dans le champ ${label} : « ${part} ».`);
    const rangePart = pieces[0];
    let step = 1;
    if (pieces.length === 2) {
      step = Number(pieces[1]);
      if (!Number.isInteger(step) || step < 1) throw new Error(`Le pas « ${pieces[1]} » du champ ${label} doit être un entier positif.`);
    }
    let start;
    let end;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [rawStart, rawEnd] = rangePart.split('-');
      start = Number(rawStart);
      end = Number(rawEnd);
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw new Error(`Plage invalide dans le champ ${label} : « ${part} ».`);
    } else {
      start = Number(rangePart);
      if (!Number.isInteger(start)) throw new Error(`Valeur invalide dans le champ ${label} : « ${part} ».`);
      end = pieces.length === 2 ? max : start;
    }
    if (start < min || end > max || start > end) {
      throw new Error(`Valeur hors limites dans le champ ${label} (de ${min} à ${max}) : « ${part} ».`);
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

export function parseCron(expression) {
  const raw = String(expression ?? '').trim().replace(/\s+/g, ' ');
  if (!raw) throw new Error('Saisissez une expression cron de 5 champs.');
  const fields = raw.split(' ');
  if (fields.length !== 5) {
    throw new Error(`Une expression cron comporte 5 champs (minute, heure, jour, mois, jour de semaine) : ${fields.length} trouvé${fields.length > 1 ? 's' : ''}.`);
  }
  const [minuteRaw, hourRaw, domRaw, monthRaw, dowRaw] = fields;
  const minute = parseCronField(minuteRaw, 0, 59, 'minute');
  const hour = parseCronField(hourRaw, 0, 23, 'heure');
  const dom = parseCronField(domRaw, 1, 31, 'jour du mois');
  const month = parseCronField(monthRaw, 1, 12, 'mois');
  let dow = parseCronField(dowRaw, 0, 7, 'jour de la semaine');
  if (dow.includes(7)) dow = [...new Set(dow.map((day) => (day === 7 ? 0 : day)))].sort((a, b) => a - b);
  return {
    raw,
    minute: new Set(minute),
    hour: new Set(hour),
    dom: new Set(dom),
    month: new Set(month),
    dow: new Set(dow),
    domStar: domRaw === '*',
    dowStar: dowRaw === '*',
    monthStar: monthRaw === '*',
    minuteRaw,
    hourRaw,
    domRaw,
    monthRaw,
    dowRaw,
  };
}

export function validateCron(expression) {
  try {
    parseCron(expression);
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: error?.message || 'Expression cron invalide.' };
  }
}

function listRanges(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const ranges = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const start = sorted[index];
    let end = start;
    while (index + 1 < sorted.length && sorted[index + 1] === end + 1) {
      end = sorted[index + 1];
      index += 1;
    }
    ranges.push([start, end]);
  }
  return ranges;
}

const pad2 = (value) => String(value).padStart(2, '0');
const joinFr = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`);

/** Description en français d’une expression cron (indicative). */
export function describeCron(expression) {
  let cron;
  try {
    cron = parseCron(expression);
  } catch (error) {
    return error?.message || 'Expression cron invalide.';
  }
  const { minute, hour, dom, month, dow, domStar, dowStar, monthStar, minuteRaw, hourRaw } = cron;
  const allMinutes = minute.size === 60;
  const allHours = hour.size === 24;

  // Jours
  let dayText;
  if (domStar && dowStar) dayText = 'Chaque jour';
  else if (!domStar && dowStar) dayText = `Le ${joinFr(listRanges(dom).map(([a, b]) => (a === b ? String(a) : `${a} à ${b}`)))} du mois`;
  else if (domStar && !dowStar) {
    const ranges = listRanges(dow);
    const parts = ranges.map(([a, b]) => {
      if (a === b) return DAY_NAMES[a];
      if ((b - a === 1) || (a === 1 && b === 5)) return `${DAY_NAMES[a]} au ${DAY_NAMES[b]}`;
      return `du ${DAY_NAMES[a]} au ${DAY_NAMES[b]}`;
    });
    dayText = ranges.length === 1 && [1, 5].includes(ranges[0][1] - ranges[0][0])
      ? `Du ${parts[0]}`
      : `Chaque ${joinFr(parts)}`;
    if (ranges.length === 1 && ranges[0][0] === 0 && ranges[0][1] === 6) dayText = 'Tous les jours';
  } else {
    dayText = `Le ${joinFr(listRanges(dom).map(([a, b]) => (a === b ? String(a) : `${a} à ${b}`)))} du mois ou le ${joinFr([...dow].sort((a, b) => a - b).map((day) => DAY_NAMES[day]))}`;
  }

  // Heures
  let timeText;
  if (allHours && allMinutes) {
    timeText = '';
  } else if (allHours) {
    const every = /^\*\/(\d+)$/.exec(minuteRaw);
    if (every) timeText = `toutes les ${every[1]} minutes`;
    else if (minute.size === 1) timeText = `à la minute ${pad2([...minute][0])} de chaque heure`;
    else timeText = `aux minutes ${joinFr([...minute].map(pad2))} de chaque heure`;
  } else if (allMinutes) {
    const hours = listRanges(hour).map(([a, b]) => (a === b ? `${pad2(a)} h` : `de ${pad2(a)} h à ${pad2(b)} h`));
    timeText = `chaque minute ${hours.length === 1 && hour.size === 1 ? `pendant ${hours[0]}` : joinFr(hours)}`;
  } else if (hour.size === 1 && minute.size === 1) {
    timeText = `à ${pad2([...hour][0])}:${pad2([...minute][0])}`;
  } else if (minute.size === 1) {
    const onlyMinute = [...minute][0];
    const ranges = listRanges(hour);
    if (ranges.length === 1 && ranges[0][0] === ranges[0][1]) timeText = `à ${pad2(ranges[0][0])}:${pad2(onlyMinute)}`;
    else if (ranges.length === 1) timeText = `de ${pad2(ranges[0][0])} h à ${pad2(ranges[0][1])} h, à la minute ${pad2(onlyMinute)}`;
    else timeText = `à ${joinFr([...hour].sort((a, b) => a - b).map((h) => `${pad2(h)}:${pad2(onlyMinute)}`))}`;
  } else {
    const times = [];
    for (const h of [...hour].sort((a, b) => a - b)) {
      for (const m of [...minute].sort((a, b) => a - b)) times.push(`${pad2(h)}:${pad2(m)}`);
      if (times.length > 8) break;
    }
    const every = /^\*\/(\d+)$/.exec(minuteRaw);
    if (every) timeText = `toutes les ${every[1]} minutes ${hour.size === 1 ? `pendant ${pad2([...hour][0])} h` : `aux heures ${joinFr([...hour].sort((a, b) => a - b).map(pad2))}`}`;
    else timeText = `à ${joinFr(times.slice(0, 8))}${times.length > 8 ? '…' : ''}`;
  }

  // Mois
  let monthText = '';
  if (!monthStar) {
    const months = [...month].sort((a, b) => a - b).map((value) => MONTH_NAMES[value - 1]);
    monthText = ` en ${joinFr(months)}`;
  }

  if (allHours && allMinutes && domStar && dowStar && monthStar) return 'Chaque minute';
  if (dayText === 'Chaque jour') {
    if (!timeText) return `Chaque minute${monthText}`;
    return `Chaque jour ${timeText}${monthText}`.replace('  ', ' ');
  }
  if (!timeText) return `${dayText}${monthText}, chaque minute`;
  if (timeText.startsWith('chaque minute')) return `${dayText}${monthText}, ${timeText}`;
  return `${dayText}${monthText} ${timeText}`;
}

/** Calcule les prochaines exécutions d’une expression cron (heure locale). */
export function nextCronRuns(expression, count = 5, from = new Date(), { maxYears = 8 } = {}) {
  const cron = parseCron(expression);
  const runs = [];
  const start = new Date(from.getTime());
  start.setSeconds(0, 0);
  let time = new Date(start.getTime() + 60000);
  const limit = new Date(start.getTime());
  limit.setFullYear(limit.getFullYear() + maxYears);
  const dayMatches = (date) => {
    const domOk = cron.dom.has(date.getDate());
    const dowOk = cron.dow.has(date.getDay());
    if (!cron.domStar && !cron.dowStar) return domOk || dowOk;
    return domOk && dowOk;
  };
  let guard = 0;
  while (runs.length < count && time.getTime() <= limit.getTime() && guard < 200000) {
    guard += 1;
    if (!cron.month.has(time.getMonth() + 1)) {
      time = new Date(time.getFullYear(), time.getMonth() + 1, 1, 0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(time)) {
      time = new Date(time.getFullYear(), time.getMonth(), time.getDate() + 1, 0, 0, 0, 0);
      continue;
    }
    if (!cron.hour.has(time.getHours())) {
      time = new Date(time.getFullYear(), time.getMonth(), time.getDate(), time.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!cron.minute.has(time.getMinutes())) {
      time = new Date(time.getTime() + 60000);
      continue;
    }
    runs.push(new Date(time.getTime()));
    time = new Date(time.getTime() + 60000);
  }
  return runs;
}

/* ============================== Tracé SVG ================================ */

const PATH_ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

/** Lit un attribut « d » SVG et le convertit en commandes absolues M/L/C/Q/Z éditables. */
export function parseSvgPath(d) {
  const text = String(d ?? '').trim();
  if (!text) throw new Error('Le tracé SVG est vide.');
  const tokens = text.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  if (/[^a-zA-Z0-9eE+\-.,\s]/.test(text)) throw new Error('Le tracé contient des caractères non reconnus.');
  const commands = [];
  let index = 0;
  let command = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let prevUpper = '';
  let lastControl = null;
  const readNumber = (label) => {
    const token = tokens[index];
    const value = Number(token);
    if (token === undefined || !Number.isFinite(value)) throw new Error(`Coordonnée manquante ou invalide après « ${label} ».`);
    index += 1;
    return value;
  };
  while (index < tokens.length) {
    const token = tokens[index];
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      index += 1;
    } else if (!command) {
      throw new Error('Le tracé doit commencer par une commande (M, L, C, Q…).');
    } else if (command === 'Z' || command === 'z') {
      throw new Error('Coordonnées inattendues après la fermeture Z. Ajoutez une commande M ou L.');
    } else if (command === 'M') {
      command = 'L';
    } else if (command === 'm') {
      command = 'l';
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    if (upper === 'A') throw new Error('Les arcs (commande A) ne sont pas éditables dans cet outil. Utilisez des segments L ou des courbes C/Q.');
    if (!(upper in PATH_ARGS)) throw new Error(`Commande SVG non prise en charge : « ${command} ». Commandes acceptées : M, L, H, V, C, S, Q, T, Z.`);
    const dx = relative ? cx : 0;
    const dy = relative ? cy : 0;
    if (upper === 'Z') {
      commands.push({ type: 'Z', pts: [] });
      cx = sx;
      cy = sy;
      prevUpper = 'Z';
      lastControl = null;
      command = '';
      continue;
    }
    if (upper === 'M') {
      const x = readNumber('M') + dx;
      const y = readNumber('M') + dy;
      commands.push({ type: 'M', pts: [{ x, y }] });
      cx = x; cy = y; sx = x; sy = y;
      prevUpper = 'M';
      lastControl = null;
      continue;
    }
    if (upper === 'L') {
      const x = readNumber('L') + dx;
      const y = readNumber('L') + dy;
      commands.push({ type: 'L', pts: [{ x, y }] });
      cx = x; cy = y;
      prevUpper = 'L';
      lastControl = null;
      continue;
    }
    if (upper === 'H') {
      const x = readNumber('H') + dx;
      commands.push({ type: 'L', pts: [{ x, y: cy }] });
      cx = x;
      prevUpper = 'L';
      lastControl = null;
      continue;
    }
    if (upper === 'V') {
      const y = readNumber('V') + dy;
      commands.push({ type: 'L', pts: [{ x: cx, y }] });
      cy = y;
      prevUpper = 'L';
      lastControl = null;
      continue;
    }
    if (upper === 'C') {
      const x1 = readNumber('C') + dx;
      const y1 = readNumber('C') + dy;
      const x2 = readNumber('C') + dx;
      const y2 = readNumber('C') + dy;
      const x = readNumber('C') + dx;
      const y = readNumber('C') + dy;
      commands.push({ type: 'C', pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }] });
      lastControl = { x: x2, y: y2 };
      cx = x; cy = y;
      prevUpper = 'C';
      continue;
    }
    if (upper === 'S') {
      const x2 = readNumber('S') + dx;
      const y2 = readNumber('S') + dy;
      const x = readNumber('S') + dx;
      const y = readNumber('S') + dy;
      const first = (prevUpper === 'C' || prevUpper === 'S') && lastControl
        ? { x: 2 * cx - lastControl.x, y: 2 * cy - lastControl.y }
        : { x: cx, y: cy };
      commands.push({ type: 'C', pts: [first, { x: x2, y: y2 }, { x, y }] });
      lastControl = { x: x2, y: y2 };
      cx = x; cy = y;
      prevUpper = 'S';
      continue;
    }
    if (upper === 'Q') {
      const x1 = readNumber('Q') + dx;
      const y1 = readNumber('Q') + dy;
      const x = readNumber('Q') + dx;
      const y = readNumber('Q') + dy;
      commands.push({ type: 'Q', pts: [{ x: x1, y: y1 }, { x, y }] });
      lastControl = { x: x1, y: y1 };
      cx = x; cy = y;
      prevUpper = 'Q';
      continue;
    }
    if (upper === 'T') {
      const x = readNumber('T') + dx;
      const y = readNumber('T') + dy;
      const control = (prevUpper === 'Q' || prevUpper === 'T') && lastControl
        ? { x: 2 * cx - lastControl.x, y: 2 * cy - lastControl.y }
        : { x: cx, y: cy };
      commands.push({ type: 'Q', pts: [control, { x, y }] });
      lastControl = control;
      cx = x; cy = y;
      prevUpper = 'T';
    }
  }
  if (!commands.length) throw new Error('Aucune commande exploitable dans le tracé.');
  return commands;
}

export function serializeSvgPath(commands) {
  const num = (value) => {
    const rounded = round(Number(value) || 0, 2);
    return Object.is(rounded, -0) ? '0' : String(rounded);
  };
  const list = Array.isArray(commands) ? commands : [];
  return list
    .map((command) => {
      if (command.type === 'Z') return 'Z';
      return `${command.type} ${command.pts.map((point) => `${num(point.x)} ${num(point.y)}`).join(' ')}`;
    })
    .join(' ');
}

export function svgDocumentFromPath(d, { width = 400, height = 300, stroke = '#111111', fill = 'none', strokeWidth = 3 } = {}) {
  const w = Math.max(1, Math.round(Number(width) || 400));
  const h = Math.max(1, Math.round(Number(height) || 300));
  const sw = Math.max(0, Number(strokeWidth) || 0);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n  <path d="${String(d).replace(/"/g, '&quot;')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" />\n</svg>\n`;
}

/* ============================== Ombres CSS =============================== */

export function hexToRgb(hex) {
  const value = String(hex || '').trim().replace(/^#/, '');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value.padEnd(6, '0').slice(0, 6);
  const int = Number.parseInt(/^[0-9a-f]{6}$/i.test(full) ? full : '000000', 16);
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
}

export function normalizeShadowLayer(layer = {}) {
  return {
    x: clamp(Math.round(Number(layer.x) || 0), -200, 200),
    y: clamp(Math.round(Number(layer.y) || 0), -200, 200),
    blur: clamp(Math.round(Number(layer.blur) || 0), 0, 200),
    spread: clamp(Math.round(Number(layer.spread) || 0), -100, 100),
    color: /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(String(layer.color || '')) ? String(layer.color) : '#111111',
    opacity: clamp(layer.opacity === undefined ? 1 : Number(layer.opacity), 0, 1),
    inset: Boolean(layer.inset),
  };
}

export function buildBoxShadow(layers = []) {
  const list = (Array.isArray(layers) ? layers : []).map(normalizeShadowLayer);
  if (!list.length) return 'none';
  return list
    .map((layer) => {
      const { r, g, b } = hexToRgb(layer.color);
      const alpha = round(layer.opacity, 2);
      return `${layer.inset ? 'inset ' : ''}${layer.x}px ${layer.y}px ${layer.blur}px ${layer.spread}px rgba(${r}, ${g}, ${b}, ${alpha})`;
    })
    .join(', ');
}

/* ============================ Animations CSS ============================= */

export const ANIMATION_TYPES = {
  fade: { label: 'Fondu d’apparition', keyframes: (v) => `from { opacity: 0; }\nto { opacity: 1; }` },
  slide: { label: 'Glissement latéral', keyframes: (v) => `from { opacity: 0; transform: translateX(-${v.distance}px); }\nto { opacity: 1; transform: translateX(0); }` },
  zoom: { label: 'Zoom avant', keyframes: (v) => `from { opacity: 0; transform: scale(0.5); }\nto { opacity: 1; transform: scale(1); }` },
  bounce: { label: 'Rebond', keyframes: () => `0%, 100% { transform: translateY(0); animation-timing-function: ease-out; }\n35% { transform: translateY(-28px); }\n60% { transform: translateY(0); animation-timing-function: ease-in; }\n80% { transform: translateY(-10px); }` },
  pulse: { label: 'Pulsation', keyframes: () => `0%, 100% { transform: scale(1); }\n50% { transform: scale(1.12); }` },
  spin: { label: 'Rotation', keyframes: () => `from { transform: rotate(0deg); }\nto { transform: rotate(360deg); }` },
  shake: { label: 'Secousse', keyframes: () => `0%, 100% { transform: translateX(0); }\n20% { transform: translateX(-8px); }\n40% { transform: translateX(8px); }\n60% { transform: translateX(-5px); }\n80% { transform: translateX(5px); }` },
  flip: { label: 'Retournement', keyframes: () => `from { transform: perspective(500px) rotateY(0deg); }\nto { transform: perspective(500px) rotateY(360deg); }` },
  swing: { label: 'Balancement', keyframes: () => `0%, 100% { transform: rotate(0deg); }\n25% { transform: rotate(12deg); }\n75% { transform: rotate(-12deg); }` },
  heartbeat: { label: 'Battement', keyframes: () => `0%, 100% { transform: scale(1); }\n14% { transform: scale(1.15); }\n28% { transform: scale(1); }\n42% { transform: scale(1.15); }\n70% { transform: scale(1); }` },
};

export function buildAnimationCss(values = {}) {
  const type = ANIMATION_TYPES[values.type] ? values.type : 'fade';
  const duration = round(clamp(values.duration === undefined ? 1 : Number(values.duration), 0.1, 30), 2);
  const delay = round(clamp(values.delay === undefined ? 0 : Number(values.delay), 0, 20), 2);
  const timing = ['ease', 'linear', 'ease-in', 'ease-out', 'ease-in-out', 'cubic-bezier(0.68, -0.55, 0.27, 1.55)'].includes(values.timing) ? values.timing : 'ease';
  const iteration = values.iteration === 'infinite' ? 'infinite' : String(clamp(Math.round(Number(values.iteration) || 1), 1, 20));
  const direction = values.direction === 'alternate' ? 'alternate' : 'normal';
  const fill = values.fill === 'none' ? 'none' : 'both';
  const distance = clamp(Math.round(Number(values.distance) || 30), 4, 200);
  const name = `boussole-${type}`;
  const keyframes = ANIMATION_TYPES[type].keyframes({ distance });
  const shorthand = `${name} ${duration}s ${timing} ${delay}s ${iteration} ${direction} ${fill}`;
  const css = `@keyframes ${name} {\n  ${keyframes.split('\n').join('\n  ')}\n}\n\n.animation-cible {\n  animation: ${shorthand};\n}`;
  return { name, shorthand, css, type, duration, delay, timing, iteration, direction, fill, distance, label: ANIMATION_TYPES[type].label };
}

/* ============================== Art ASCII ================================ */

const FONT_5X5 = {
  A: ['01110', '10001', '11111', '10001', '10001'],
  B: ['11110', '10001', '11110', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '11110', '10000', '11111'],
  F: ['11111', '10000', '11110', '10000', '10000'],
  G: ['01111', '10000', '10011', '10001', '01111'],
  H: ['10001', '10001', '11111', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '11100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001'],
  O: ['01110', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '11110', '10000', '10000'],
  Q: ['01110', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '11110', '10010', '10001'],
  S: ['01111', '10000', '01110', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10101', '11011', '10001'],
  X: ['10001', '01010', '00100', '01010', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100'],
  Z: ['11111', '00010', '00100', '01000', '11111'],
  0: ['01110', '10011', '10101', '11001', '01110'],
  1: ['00100', '01100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00110', '01000', '11111'],
  3: ['11110', '00001', '01110', '00001', '11110'],
  4: ['00010', '00110', '01010', '11111', '00010'],
  5: ['11111', '10000', '11110', '00001', '11110'],
  6: ['01110', '10000', '11110', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000'],
  8: ['01110', '10001', '01110', '10001', '01110'],
  9: ['01110', '10001', '01111', '00001', '01110'],
  '?': ['01110', '10001', '00110', '00000', '00100'],
  '!': ['00100', '00100', '00100', '00000', '00100'],
  '.': ['00000', '00000', '00000', '00000', '00100'],
  ',': ['00000', '00000', '00000', '00100', '01000'],
  '-': ['00000', '00000', '11111', '00000', '00000'],
  "'": ['00100', '00100', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00000', '00100', '00000'],
  '/': ['00001', '00010', '00100', '01000', '10000'],
  '&': ['01100', '10010', '01100', '10101', '01010'],
  '+': ['00000', '00100', '11111', '00100', '00000'],
  '(': ['00010', '00100', '00100', '00100', '00010'],
  ')': ['01000', '00100', '00100', '00100', '01000'],
  '*': ['00000', '10101', '01110', '10101', '00000'],
};

/** Banner de lettres en blocs (police 5×5 intégrée, sans dépendance). */
export function textToAsciiBanner(text, { char = '#', maxChars = 14 } = {}) {
  const glyphChar = (String(char || '#').trim() || '#').slice(0, 1);
  const normalized = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .slice(0, maxChars);
  if (!normalized.trim()) return '';
  const glyphs = [...normalized].map((symbol) => (symbol === ' ' ? ['00000', '00000', '00000', '00000', '00000'] : (FONT_5X5[symbol] || FONT_5X5['?'])));
  const rows = [];
  for (let row = 0; row < 5; row += 1) {
    rows.push(glyphs.map((glyph) => [...glyph[row]].map((bit) => (bit === '1' ? glyphChar + glyphChar : '  ')).join('')).join('  ').replace(/\s+$/, ''));
  }
  return rows.join('\n');
}

/** Convertit des pixels RGBA en art ASCII (échantillonnage par blocs). */
export function imageToAscii(imageData, { cols = 80, charset = '@%#*+=-:. ', invert = false, contrast = 1 } = {}) {
  const data = imageData?.data;
  const width = Math.max(1, Math.round(Number(imageData?.width) || 0));
  const height = Math.max(1, Math.round(Number(imageData?.height) || 0));
  if (!data || !width || !height) return '';
  const chars = String(charset || '@%#*+=-:. ') || '@';
  const columns = clamp(Math.round(Number(cols) || 80), 20, 220);
  const rows = Math.max(1, Math.round((columns * height) / width * 0.5));
  const gain = clamp(Number(contrast) || 1, 0.3, 3);
  const lines = [];
  for (let row = 0; row < rows; row += 1) {
    let line = '';
    const y0 = Math.floor((row * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * height) / rows));
    for (let col = 0; col < columns; col += 1) {
      const x0 = Math.floor((col * width) / columns);
      const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * width) / columns));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          const offset = (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * 4;
          const luminance = 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
          sum += luminance;
          count += 1;
        }
      }
      let value = count ? sum / count / 255 : 0;
      value = clamp((value - 0.5) * gain + 0.5, 0, 1);
      if (invert) value = 1 - value;
      const index = Math.min(chars.length - 1, Math.floor(value * chars.length));
      line += chars[index] || ' ';
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}
