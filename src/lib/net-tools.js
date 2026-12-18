/* --------------------------------------------------------------------------
   Boussole — outils Internet sans IA : nettoyage d’URL, lecture d’un
   User-Agent et extraction de couleurs CSS. Fonctions pures.
-------------------------------------------------------------------------- */

export function normalizeHttpUrl(raw, { addScheme = true } = {}) {
  let text = String(raw ?? '').trim();
  if (!text) throw new Error('Collez une adresse Web.');
  if (addScheme && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('Cette adresse n’est pas valide. Exemple : https://exemple.fr/page?utm_source=lettre');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Seules les adresses http et https sont acceptées.');
  }
  if (url.username || url.password) {
    throw new Error('Les adresses avec identifiants ne sont pas acceptées.');
  }
  return url.toString();
}

/* ----------------------------- Nettoyage d’URL --------------------------- */

const EXACT_TRACKERS = new Set([
  'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid', 'li_fat_id',
  'igshid', 'yclid', '_ga', '_gl', '_hsenc', '_hsmi', 'hsctatracking', 'mc_cid', 'mc_eid',
  'mkt_tok', 'rb_clickid', 's_cid', 'vero_id', 'wickedid', 'yclid', 'irclickid', 'irgwc',
  'trk_contact', 'trk_msg', 'trk_module', 'trk_sid', 'oly_anon_id', 'oly_enc_id', 'vero_conv',
  'vero_id', 'sc_campaign', 'sc_channel', 'sc_content', 'sc_medium', 'sc_outcome', 'sc_geo',
]);

const TRACKER_PREFIXES = ['utm_', 'ga_', 'pk_', 'mc_', 'mtm_', 'hsa_', 'matomo_', 'piwik_', 'oly_', 'trk_'];

export function isTrackingParam(name) {
  const key = String(name || '').toLowerCase();
  return EXACT_TRACKERS.has(key) || TRACKER_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Nettoie une URL : retire les paramètres de suivi, les paramètres vides,
    l’ancre si demandé, et peut trier les paramètres restants. */
export function cleanUrl(raw, options = {}) {
  const {
    removeUtm = true,
    removeTrackers = true,
    removeEmpty = true,
    removeFragment = false,
    sortParams = false,
  } = options;
  const input = String(raw ?? '').trim();
  if (!input) return { valid: false, error: 'Adresse vide.', original: input, cleaned: '', removed: [], changed: false };
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol)) {
      return { valid: false, error: 'Seules les adresses http et https sont acceptées.', original: input, cleaned: input, removed: [], changed: false };
    }
    const removed = [];
    const kept = [];
    for (const [name, value] of url.searchParams.entries()) {
      const lower = name.toLowerCase();
      const isUtm = lower.startsWith('utm_') || lower === 'utm';
      const isTracker = EXACT_TRACKERS.has(lower) || TRACKER_PREFIXES.some((prefix) => lower.startsWith(prefix));
      let drop = false;
      if (removeUtm && isUtm) drop = true;
      if (removeTrackers && isTracker && !isUtm) drop = true;
      if (removeEmpty && value === '') drop = true;
      if (drop) removed.push({ name, value, reason: isUtm ? 'utm' : isTracker ? 'tracker' : 'vide' });
      else kept.push([name, value]);
    }
    if (sortParams) kept.sort((a, b) => a[0].localeCompare(b[0], 'fr') || a[1].localeCompare(b[1], 'fr'));
    url.search = '';
    for (const [name, value] of kept) url.searchParams.append(name, value);
    if (removeFragment) url.hash = '';
    const originalNormalized = String(raw).trim();
    const cleaned = url.toString();
    return {
      valid: true,
      original: originalNormalized,
      cleaned,
      removed,
      keptCount: kept.length,
      changed: cleaned !== originalNormalized,
      savedChars: Math.max(0, originalNormalized.length - cleaned.length),
    };
  } catch {
    return {
      valid: false,
      error: 'Adresse invalide. Exemple : https://exemple.fr/page?utm_source=lettre&id=42',
      original: input,
      cleaned: input,
      removed: [],
      changed: false,
    };
  }
}

export function cleanUrlText(input, options = {}) {
  const lines = String(input ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return { results: [], cleanedText: '', validCount: 0, invalidCount: 0, totalRemoved: 0, totalSaved: 0 };
  const results = lines.map((line) => cleanUrl(line, options));
  const valid = results.filter((item) => item.valid);
  return {
    results,
    cleanedText: results.map((item) => item.cleaned).join('\n'),
    validCount: valid.length,
    invalidCount: results.length - valid.length,
    totalRemoved: valid.reduce((sum, item) => sum + item.removed.length, 0),
    totalSaved: valid.reduce((sum, item) => sum + (item.savedChars || 0), 0),
    changedCount: valid.filter((item) => item.changed).length,
  };
}

/* ------------------------------ User-Agent ------------------------------- */

function versionOf(regex, ua) {
  const match = regex.exec(ua);
  return match ? match[1] : '';
}

/** Analyse locale d’un User-Agent : navigateur, moteur, système et appareil. */
export function parseUserAgent(input) {
  const ua = String(input ?? '').trim();
  const empty = {
    raw: ua, bot: '', browser: { name: 'Inconnu', version: '' }, engine: 'Inconnu',
    os: { name: 'Inconnu', version: '' }, deviceType: 'Inconnu', device: 'Inconnu', cpu: 'Inconnue',
    summary: 'Collez un User-Agent pour l’analyser.',
  };
  if (!ua) return empty;

  let bot = '';
  const botMatch = /(googlebot|bingbot|yandexbot|duckduckbot|baiduspider|applebot|twitterbot|facebookexternalhit|linkedinbot|slackbot|discordbot|telegrambot|whatsapp|semrushbot|ahrefsbot|mj12bot|petalbot|crawler|spider|bot\/|bot;|\bbot\b|curl\/|wget\/|python-requests|headlesschrome|phantomjs)/i.exec(ua);
  if (botMatch) bot = botMatch[1];

  let browser = { name: 'Inconnu', version: '' };
  const checks = [
    [/Edg(?:e|A|iOS)?\/([\d.]+)/i, 'Microsoft Edge'],
    [/OPR\/([\d.]+)/i, 'Opera'],
    [/SamsungBrowser\/([\d.]+)/i, 'Samsung Internet'],
    [/CriOS\/([\d.]+)/i, 'Google Chrome (iOS)'],
    [/FxiOS\/([\d.]+)/i, 'Mozilla Firefox (iOS)'],
    [/Firefox\/([\d.]+)/i, 'Mozilla Firefox'],
    [/Chrome\/([\d.]+)/i, 'Google Chrome'],
    [/Version\/([\d.]+).*Safari\//i, 'Safari'],
    [/MSIE ([\d.]+)/i, 'Internet Explorer'],
    [/Trident\/.*rv:([\d.]+)/i, 'Internet Explorer'],
  ];
  for (const [regex, name] of checks) {
    if (regex.test(ua) && !(name === 'Google Chrome' && /(?:Edg|OPR|SamsungBrowser|CriOS)\//i.test(ua))) {
      browser = { name, version: versionOf(regex, ua) };
      break;
    }
  }
  if (browser.name === 'Inconnu' && /AppleWebKit\//i.test(ua) && !/Chrome|Chromium|Android/i.test(ua)) {
    browser = { name: 'Safari (ou WebView Apple)', version: versionOf(/AppleWebKit\/([\d.]+)/i, ua) };
  }

  let engine = 'Inconnu';
  if (/Trident\//i.test(ua)) engine = 'Trident';
  else if (/Edge\//i.test(ua) && !/Edg\//i.test(ua)) engine = 'EdgeHTML';
  else if (/Gecko\/\d+/i.test(ua) && /Firefox\//i.test(ua)) engine = 'Gecko';
  else if (/AppleWebKit\//i.test(ua)) {
    engine = /Chrome\/|Chromium\/|Edg\/|OPR\/|CriOS\//i.test(ua) ? 'Blink (base WebKit)' : 'WebKit';
  }

  let os = { name: 'Inconnu', version: '' };
  const win = /Windows NT ([\d.]+)/i.exec(ua);
  if (win) {
    const names = { '10.0': 'Windows 10 ou 11', '6.3': 'Windows 8.1', '6.2': 'Windows 8', '6.1': 'Windows 7', '6.0': 'Windows Vista', '5.1': 'Windows XP' };
    os = { name: names[win[1]] || 'Windows', version: win[1] };
  } else if (/Windows Phone ([\d.]+)/i.test(ua)) {
    os = { name: 'Windows Phone', version: versionOf(/Windows Phone ([\d.]+)/i, ua) };
  } else if (/Android\s*([\d.]*)/i.test(ua)) {
    os = { name: 'Android', version: versionOf(/Android\s*([\d.]+)/i, ua) };
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    const v = /OS ([\d_]+)/i.exec(ua);
    os = { name: /iPad/i.test(ua) ? 'iPadOS' : 'iOS', version: v ? v[1].replace(/_/g, '.') : '' };
  } else if (/Mac OS X ([\d_.]+)/i.test(ua)) {
    os = { name: 'macOS', version: versionOf(/Mac OS X ([\d_.]+)/i, ua).replace(/_/g, '.') };
  } else if (/CrOS/i.test(ua)) {
    os = { name: 'ChromeOS', version: versionOf(/CrOS \w+ ([\d.]+)/i, ua) };
  } else if (/Ubuntu/i.test(ua)) {
    os = { name: 'Ubuntu', version: versionOf(/Ubuntu\s*([\d.]*)/i, ua) };
  } else if (/Linux/i.test(ua)) {
    os = { name: 'Linux', version: '' };
  } else if (/FreeBSD|OpenBSD|NetBSD/i.test(ua)) {
    const name = /FreeBSD/i.test(ua) ? 'FreeBSD' : /OpenBSD/i.test(ua) ? 'OpenBSD' : 'NetBSD';
    os = { name, version: versionOf(new RegExp(`${name}\\s*([\\d.]*)`, 'i'), ua) };
  }

  let deviceType = 'Ordinateur';
  let device = 'Ordinateur';
  if (bot) {
    deviceType = 'Robot / outil';
    device = botMatch[1];
  } else if (/iPad/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || /Tablet/i.test(ua) || /PlayBook/i.test(ua)) {
    deviceType = 'Tablette';
    device = /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Tablette Android' : 'Tablette';
  } else if (/Mobi|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini/i.test(ua)) {
    deviceType = 'Mobile';
    const phone = /iPhone/i.test(ua) ? 'iPhone' : /Windows Phone/i.test(ua) ? 'Windows Phone' : /Android/i.test(ua) ? 'Téléphone Android' : 'Téléphone mobile';
    device = phone;
  } else if (/SmartTV|Smart-TV|Tizen|Web0S|HbbTV/i.test(ua)) {
    deviceType = 'Téléviseur connecté';
    device = 'Smart TV';
  } else if (/PlayStation|Xbox|Nintendo/i.test(ua)) {
    deviceType = 'Console';
    device = /PlayStation/i.test(ua) ? 'PlayStation' : /Xbox/i.test(ua) ? 'Xbox' : 'Nintendo';
  }

  let cpu = 'Inconnue';
  if (/arm64|aarch64/i.test(ua)) cpu = 'ARM 64 bits';
  else if (/\barm\b|armv\d/i.test(ua)) cpu = 'ARM';
  else if (/x86_64|Win64|WOW64|x64|amd64/i.test(ua)) cpu = 'x86 64 bits';
  else if (/i[3-6]86|x86/i.test(ua)) cpu = 'x86 32 bits';
  else if (/Intel Mac/i.test(ua)) cpu = 'Intel (Mac)';
  else if (/PPC|PowerPC/i.test(ua)) cpu = 'PowerPC';

  const versionLabel = (version) => (version ? ` ${version}` : '');
  return {
    raw: ua,
    bot,
    browser,
    engine,
    os,
    deviceType,
    device,
    cpu,
    summary: `${browser.name}${versionLabel(browser.version)} · ${os.name}${versionLabel(os.version)} · ${deviceType}`,
  };
}

/* --------------------------- Couleurs CSS -------------------------------- */

export function rgbToHex(r, g, b) {
  const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
  return `#${[r, g, b].map((value) => clamp(value).toString(16).padStart(2, '0')).join('')}`;
}

function rgbToHsl(r, g, b) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb(h, s, l) {
  const hh = ((((Number(h) % 360) + 360) % 360) / 360);
  const ss = Math.max(0, Math.min(100, Number(s))) / 100;
  const ll = Math.max(0, Math.min(100, Number(l))) / 100;
  if (ss === 0) {
    const value = Math.round(ll * 255);
    return { r: value, g: value, b: value };
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  return {
    r: Math.round(hue2rgb(p, q, hh + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hh) * 255),
    b: Math.round(hue2rgb(p, q, hh - 1 / 3) * 255),
  };
}

export function normalizeHex(hex) {
  let value = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(value)) value = value.split('').map((c) => c + c).join('');
  else if (/^[0-9a-f]{4}$/i.test(value)) value = value.slice(0, 3).split('').map((c) => c + c).join('');
  else if (/^[0-9a-f]{8}$/i.test(value)) value = value.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(value)) return '';
  return `#${value.toLowerCase()}`;
}

const NAMED_COLORS = {
  black: '#000000', white: '#ffffff', red: '#ff0000', lime: '#00ff00', green: '#008000', blue: '#0000ff',
  yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080',
  grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', navy: '#000080', teal: '#008080',
  purple: '#800080', orange: '#ffa500', pink: '#ffc0cb', brown: '#a52a2a', gold: '#ffd700', coral: '#ff7f50',
  crimson: '#dc143c', indigo: '#4b0082', violet: '#ee82ee', turquoise: '#40e0d0', salmon: '#fa8072',
  beige: '#f5f5dc', ivory: '#fffff0', khaki: '#f0e68c', lavender: '#e6e6fa', tan: '#d2b48c', chocolate: '#d2691e',
  tomato: '#ff6347', skyblue: '#87ceeb', steelblue: '#4682b4', darkblue: '#00008b', darkgreen: '#006400',
  darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', lightblue: '#add8e6',
  lightgreen: '#90ee90', whitesmoke: '#f5f5f5', slategray: '#708090', slategrey: '#708090', rebeccapurple: '#663399',
};

/** Extrait les couleurs d’un texte CSS (feuille de style, attribut style…). */
export function extractColorsFromText(text) {
  const source = String(text ?? '');
  const counts = new Map();
  const add = (hex) => {
    const normalized = normalizeHex(hex);
    if (!normalized) return;
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
  };

  // Hexadécimal (#rgb, #rgba, #rrggbb, #rrggbbaa), sans capter les entités HTML.
  for (const match of source.matchAll(/(?<![&\w])#((?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3}))(?![0-9a-fA-F])/g)) {
    add(match[1]);
  }
  // rgb() / rgba()
  for (const match of source.matchAll(/rgba?\(\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi)) {
    const channel = (raw, percent) => (percent ? (Number(raw) / 100) * 255 : Number(raw));
    add(rgbToHex(channel(match[1], match[2]), channel(match[3], match[4]), channel(match[5], match[6])));
  }
  // hsl() / hsla()
  for (const match of source.matchAll(/hsla?\(\s*([\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi)) {
    const rgb = hslToRgb(Number(match[1]), Number(match[2]), Number(match[3]));
    add(rgbToHex(rgb.r, rgb.g, rgb.b));
  }
  // Noms de couleurs CSS usuels.
  for (const match of source.matchAll(/(?<![\w-])([a-zA-Z]+)(?![\w-])/g)) {
    const hex = NAMED_COLORS[match[1].toLowerCase()];
    if (hex) add(hex);
  }

  return colorListFromCounts(counts);
}

function colorListFromCounts(counts) {
  return [...counts.entries()]
    .map(([hex, count]) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const hsl = rgbToHsl(r, g, b);
      return { hex, count, rgb: { r, g, b }, hsl };
    })
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

/**
 * Extrait les couleurs réellement déclarées dans du CSS (feuilles de style,
 * blocs <style> ou contenu d’un attribut style). Les sélecteurs, commentaires,
 * chaînes et URL sont ignorés pour éviter les faux positifs (classe « .white »,
 * ancre « #abc », texte « red apple »…).
 */
export function extractColorsFromCss(cssText) {
  const source = String(cssText ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ')
    .replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\)/gi, ' ');
  const counts = new Map();
  const addValue = (value) => {
    for (const color of extractColorsFromText(value)) {
      counts.set(color.hex, (counts.get(color.hex) || 0) + color.count);
    }
  };
  // Déclarations « propriété: valeur » précédées du début du texte, d’un « ; » ou d’un « { ».
  for (const match of source.matchAll(/(?:^|[;{])\s*(?:--[a-zA-Z][\w-]*|-?[a-zA-Z][\w-]*)\s*:\s*([^;{}]+)/g)) {
    addValue(match[1]);
  }
  return colorListFromCounts(counts);
}

export const colorFormats = ({ rgb, hsl }) => ({
  hex: rgbToHex(rgb.r, rgb.g, rgb.b),
  rgb: `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`,
  hsl: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`,
});
