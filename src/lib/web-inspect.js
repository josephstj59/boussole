/* Boussole — analyse locale des sites Web (sans IA) :
  détection de technologies, extraction des polices, lecture de sitemap,
  audit d’en-têtes HTTP et politique d’intégration en iframe.
  Fonctions pures, utilisables dans le navigateur et dans les tests Node. */

/* ------------------------------ En-têtes --------------------------------- */

export function headerValue(headers, name) {
  const wanted = String(name || '').toLowerCase();
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(wanted) || '';
  if (Array.isArray(headers)) {
    const found = headers.find((item) => String(item.name || '').toLowerCase() === wanted);
    return found ? String(found.value ?? '') : '';
  }
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return String(headers[key] ?? '');
  }
  return '';
}

const HEADER_GROUPS = {
  'Sécurité': /^(?:strict-transport-security|content-security-policy|content-security-policy-report-only|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|cross-origin-(?:opener|embedder|resource)-policy|x-xss-protection|x-permitted-cross-domain-policies)$/i,
  'Cache et performance': /^(?:cache-control|expires|pragma|etag|last-modified|age|server-timing|alt-svc|vary|cdn-cache-control|cf-cache-status|x-cache)$/i,
  'Cookies': /^set-cookie2?$/i,
  'CORS': /^access-control-/i,
  'Contenu': /^(?:content-type|content-length|content-encoding|content-language|content-disposition|content-range|accept-ranges|link)$/i,
  'Serveur et réseau': /^(?:server|via|x-powered-by|x-aspnet-version|x-aspnetmvc-version|x-generator|x-drupal-cache|x-drupal-dynamic-cache|x-shopify-stage|x-shop-id|x-github-request-id|x-vercel-id|x-nf-request-id|x-amz-cf-id|x-amz-cf-pop|x-fastly-request-id|x-served-by|x-timer|connection|transfer-encoding|date|location|refresh)$/i,
};

export function classifyHeader(name) {
  for (const [group, pattern] of Object.entries(HEADER_GROUPS)) {
    if (pattern.test(name)) return group;
  }
  return 'Autres';
}

const SECURITY_HEADERS = [
  { name: 'strict-transport-security', label: 'HSTS', advice: 'Force le navigateur à utiliser HTTPS pour ce site.' },
  { name: 'content-security-policy', label: 'Content-Security-Policy', advice: 'Limite les sources de scripts et de contenus pour réduire les injections.' },
  { name: 'x-content-type-options', label: 'X-Content-Type-Options', advice: 'Empêche le navigateur de deviner le type des fichiers (nosniff).' },
  { name: 'x-frame-options', label: 'X-Frame-Options', advice: 'Contrôle l’intégration de la page dans une iframe.' },
  { name: 'referrer-policy', label: 'Referrer-Policy', advice: 'Limite les informations d’origine envoyées aux sites suivants.' },
  { name: 'permissions-policy', label: 'Permissions-Policy', advice: 'Restreint l’accès à la caméra, au micro, à la géolocalisation…' },
];

export function auditHeaders(headers) {
  return SECURITY_HEADERS.map((item) => {
    const value = headerValue(headers, item.name);
    let status = 'missing';
    let note = 'En-tête absent';
    if (value) {
      status = 'present';
      note = 'Présent';
      const lower = value.toLowerCase();
      if (item.name === 'x-content-type-options' && !lower.includes('nosniff')) {
        status = 'warn';
        note = 'Présent, mais la valeur attendue est « nosniff ».';
      } else if (item.name === 'x-frame-options' && !/deny|sameorigin/i.test(lower)) {
        status = 'warn';
        note = 'Valeur inhabituelle (DENY ou SAMEORIGIN attendus).';
      } else if (item.name === 'strict-transport-security' && /max-age=0(?:\D|$)/.test(lower)) {
        status = 'warn';
        note = 'max-age est à 0 : HSTS est désactivé.';
      } else if (item.name === 'referrer-policy' && /unsafe-url/.test(lower)) {
        status = 'warn';
        note = '« unsafe-url » transmet l’adresse complète : préférez une valeur plus stricte.';
      }
      const age = /max-age=(\d+)/i.exec(lower);
      if (item.name === 'strict-transport-security' && age && Number(age[1]) >= 15552000) note = `Actif (${Math.round(Number(age[1]) / 2592000)} mois).`;
    }
    return { name: item.name, label: item.label, value, status, note, advice: item.advice };
  });
}

export function headersToRaw(headers, { statusLine = '' } = {}) {
  const lines = headers.map((item) => `${item.name}: ${item.value}`);
  return `${statusLine ? `${statusLine}\n` : ''}${lines.join('\n')}`.trim();
}

/** Un site autorise-t-il l’intégration dans une iframe de Boussole ? */
export function framePolicy(headers, appOrigin = '') {
  const xfo = headerValue(headers, 'x-frame-options').trim().toLowerCase();
  if (xfo.includes('deny')) return { allowed: false, reason: 'Le site interdit toute intégration en iframe (X-Frame-Options: DENY).' };
  if (xfo.includes('sameorigin')) return { allowed: false, reason: 'Le site réserve l’intégration à sa propre origine (X-Frame-Options: SAMEORIGIN).' };
  const csp = headerValue(headers, 'content-security-policy');
  const match = /frame-ancestors([^;]+)/i.exec(csp);
  if (match) {
    const sources = match[1].trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!sources.length || sources.includes("'none'")) {
      return { allowed: false, reason: 'La politique CSP du site interdit l’intégration (frame-ancestors ’none’).' };
    }
    const origin = String(appOrigin || '').toLowerCase();
    const wildcard = sources.includes('*');
    const self = sources.includes("'self'");
    const listed = origin && sources.some((source) => {
      if (source === origin) return true;
      try {
        const sourceUrl = new URL(source);
        return sourceUrl.origin === new URL(origin).origin;
      } catch {
        return false;
      }
    });
    if (!wildcard && !listed && !(self && origin && csp.includes('__jamais__'))) {
      return {
        allowed: false,
        reason: 'La politique CSP du site (frame-ancestors) n’autorise pas Boussole à l’afficher dans un cadre.',
      };
    }
  }
  return { allowed: true, reason: '' };
}

/* --------------------------- Détection de technologies ------------------- */

const TECH_RULES = [
  // CMS et e-commerce
  { name: 'WordPress', category: 'CMS', test: ({ html }) => /wp-content\/|wp-includes\/|\/wp-json|class=["'][^"']*\bwp-|content=["']WordPress(?:[\s\d."']|$)/i.test(html), evidence: 'fichiers /wp-content/, /wp-includes/ ou balise generator WordPress' },
  { name: 'WooCommerce', category: 'E-commerce', test: ({ html }) => /woocommerce/i.test(html), evidence: 'ressources WooCommerce' },
  { name: 'Shopify', category: 'E-commerce', test: ({ html, h }) => /cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html) || /shopify/i.test(h('x-shopify-stage') + h('x-shop-id')), evidence: 'cdn.shopify.com ou en-têtes Shopify' },
  { name: 'PrestaShop', category: 'E-commerce', test: ({ html, h }) => /prestashop/i.test(html) || /prestashop/i.test(h('x-powered-by')), evidence: 'ressources ou en-tête PrestaShop' },
  { name: 'Magento', category: 'E-commerce', test: ({ html }) => /mage\/cookies|static\/version\d+\/frontend|Magento_/i.test(html), evidence: 'ressources Magento' },
  { name: 'Wix', category: 'CMS', test: ({ html }) => /wixstatic\.com|wix\.com\/|data-wix/i.test(html), evidence: 'wixstatic.com' },
  { name: 'Squarespace', category: 'CMS', test: ({ html }) => /squarespace\.com|static1\.squarespace\.com/i.test(html), evidence: 'squarespace.com' },
  { name: 'Webflow', category: 'CMS', test: ({ html }) => /webflow\.com|data-wf-page|data-wf-site/i.test(html), evidence: 'data-wf-page ou webflow.com' },
  { name: 'Ghost', category: 'CMS', test: ({ html, h }) => /content=["']Ghost\b|ghost\.org\/|ghost-url/i.test(html) || /ghost/i.test(h('x-powered-by')), evidence: 'meta Ghost ou en-tête' },
  { name: 'Drupal', category: 'CMS', test: ({ html, h }) => /Drupal\.settings|sites\/default\/files|data-drupal/i.test(html) || /drupal/i.test(h('x-generator') + h('x-drupal-cache')), evidence: 'Drupal.settings ou en-tête Drupal' },
  { name: 'Joomla', category: 'CMS', test: ({ html, h }) => /content=["']Joomla|joomla\.org|com_content/i.test(html) || /joomla/i.test(h('x-generator')), evidence: 'meta Joomla' },
  { name: 'Blogger', category: 'CMS', test: ({ html }) => /blogger\.com|blogspot\.com|blogger-template/i.test(html), evidence: 'blogger.com ou blogspot.com' },
  { name: 'Elementor', category: 'CMS', test: ({ html }) => /elementor/i.test(html), evidence: 'ressources Elementor' },
  // Frameworks et bibliothèques JavaScript
  { name: 'Next.js', category: 'Framework JavaScript', test: ({ html }) => /__NEXT_DATA__|\/_next\/static/i.test(html), evidence: '__NEXT_DATA__ ou /_next/' },
  { name: 'Nuxt', category: 'Framework JavaScript', test: ({ html }) => /__NUXT__|\/_nuxt\//i.test(html), evidence: '__NUXT__ ou /_nuxt/' },
  { name: 'SvelteKit', category: 'Framework JavaScript', test: ({ html }) => /__sveltekit|data-sveltekit/i.test(html), evidence: 'données SvelteKit' },
  { name: 'Astro', category: 'Framework JavaScript', test: ({ html }) => /astro-island|data-astro-|astro\.build/i.test(html), evidence: 'astro-island' },
  { name: 'React', category: 'Framework JavaScript', test: ({ html }) => /data-reactroot|react-dom|__REACT_DEVTOOLS|react\.production\.min\.js|react\.js/i.test(html), evidence: 'react-dom ou data-reactroot' },
  { name: 'Vue.js', category: 'Framework JavaScript', test: ({ html }) => /data-v-[0-9a-f]{6,}|__VUE__|vue(?:\.global)?(?:\.prod)?\.js/i.test(html), evidence: 'attributs data-v- ou vue.js' },
  { name: 'Angular', category: 'Framework JavaScript', test: ({ html }) => /ng-version=|ng-app\b|angular(?:\.min)?\.js/i.test(html), evidence: 'ng-version ou angular.js' },
  { name: 'Alpine.js', category: 'Framework JavaScript', test: ({ html }) => /x-data=|alpinejs/i.test(html), evidence: 'x-data ou alpinejs' },
  { name: 'jQuery', category: 'Framework JavaScript', test: ({ html }) => /jquery(?:[-.]\d[\d.]*)?(?:\.min)?\.js/i.test(html), evidence: 'script jQuery' },
  { name: 'Bootstrap', category: 'Framework JavaScript', test: ({ html }) => /bootstrap(?:\.bundle)?(?:\.min)?\.(?:css|js)/i.test(html), evidence: 'fichiers Bootstrap' },
  { name: 'Tailwind CSS', category: 'Framework JavaScript', test: ({ html }) => /tailwindcss|cdn\.tailwindcss\.com/i.test(html), evidence: 'référence Tailwind CSS' },
  { name: 'Font Awesome', category: 'Framework JavaScript', test: ({ html }) => /font-?awesome/i.test(html), evidence: 'ressources Font Awesome' },
  { name: 'HTMX', category: 'Framework JavaScript', test: ({ html }) => /htmx(?:\.min)?\.js|hx-(?:get|post|swap)=/i.test(html), evidence: 'htmx.js ou attributs hx-' },
  // Mesure et publicité
  { name: 'Google Analytics', category: 'Mesure et publicité', test: ({ html }) => /gtag\/js\?id=G-|google-analytics\.com|ga\(['"]create/i.test(html), evidence: 'gtag ou google-analytics.com' },
  { name: 'Google Tag Manager', category: 'Mesure et publicité', test: ({ html }) => /googletagmanager\.com\/gtm(?:\.js)?/i.test(html), evidence: 'googletagmanager.com/gtm' },
  { name: 'Matomo', category: 'Mesure et publicité', test: ({ html }) => /matomo\.js|piwik\.js/i.test(html), evidence: 'matomo.js ou piwik.js' },
  { name: 'Plausible', category: 'Mesure et publicité', test: ({ html }) => /plausible\.io\/js/i.test(html), evidence: 'plausible.io/js' },
  { name: 'Hotjar', category: 'Mesure et publicité', test: ({ html }) => /static\.hotjar\.com|hj\('/i.test(html), evidence: 'hotjar.com' },
  { name: 'Meta Pixel', category: 'Mesure et publicité', test: ({ html }) => /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(['"]init/i.test(html), evidence: 'fbevents.js ou fbq' },
  // Infrastructure et serveurs
  { name: 'Cloudflare', category: 'Infrastructure', test: ({ h }) => Boolean(h('cf-ray') || /cloudflare/i.test(h('server'))), evidence: 'en-tête CF-Ray ou Server: cloudflare' },
  { name: 'Vercel', category: 'Infrastructure', test: ({ h }) => Boolean(h('x-vercel-id') || /vercel/i.test(h('server'))), evidence: 'en-tête X-Vercel-Id ou Server: vercel' },
  { name: 'Netlify', category: 'Infrastructure', test: ({ h }) => Boolean(h('x-nf-request-id') || /netlify/i.test(h('server'))), evidence: 'en-tête X-Nf-Request-Id' },
  { name: 'GitHub Pages', category: 'Infrastructure', test: ({ h }) => /github\.com|github\.io/i.test(h('server') + h('x-github-request-id')), evidence: 'en-tête Server GitHub' },
  { name: 'Amazon CloudFront', category: 'Infrastructure', test: ({ h }) => Boolean(h('x-amz-cf-id') || /cloudfront/i.test(h('via') + h('server'))), evidence: 'en-tête X-Amz-Cf-Id' },
  { name: 'Fastly', category: 'Infrastructure', test: ({ h }) => Boolean(h('x-fastly-request-id') || /fastly/i.test(h('via') + h('x-served-by'))), evidence: 'en-tête Fastly' },
  { name: 'Nginx', category: 'Serveur Web', test: ({ h }) => /nginx/i.test(h('server')), evidence: 'en-tête Server: nginx' },
  { name: 'Apache', category: 'Serveur Web', test: ({ h }) => /apache/i.test(h('server')), evidence: 'en-tête Server: Apache' },
  { name: 'LiteSpeed', category: 'Serveur Web', test: ({ h }) => /litespeed/i.test(h('server')), evidence: 'en-tête Server: LiteSpeed' },
  { name: 'Microsoft IIS', category: 'Serveur Web', test: ({ h }) => /microsoft-iis/i.test(h('server')), evidence: 'en-tête Server: Microsoft-IIS' },
  { name: 'PHP', category: 'Langage serveur', test: ({ h }) => /php/i.test(h('x-powered-by')) || /\bPHPSESSID\b/.test(h('set-cookie')), evidence: 'X-Powered-By: PHP ou cookie PHPSESSID' },
  { name: 'ASP.NET', category: 'Langage serveur', test: ({ h }) => /asp\.net/i.test(h('x-powered-by') + h('x-aspnet-version') + h('x-aspnetmvc-version')), evidence: 'en-têtes ASP.NET' },
  { name: 'Express', category: 'Langage serveur', test: ({ h }) => /express/i.test(h('x-powered-by')), evidence: 'X-Powered-By: Express' },
  { name: 'Laravel', category: 'Langage serveur', test: ({ h }) => /laravel_session/i.test(h('set-cookie')) || /laravel/i.test(h('x-powered-by')), evidence: 'cookie laravel_session' },
  { name: 'Django', category: 'Langage serveur', test: ({ h }) => /csrftoken/i.test(h('set-cookie')) && /python|django/i.test(h('server') + h('x-powered-by')), evidence: 'cookie csrftoken' },
  { name: 'Ruby on Rails', category: 'Langage serveur', test: ({ h }) => /_session_id/i.test(h('set-cookie')) && /rails|ruby|passenger|puma/i.test(h('server') + h('x-powered-by') + h('x-rack-cache')), evidence: 'cookie de session Rails' },
];

/** Détecte les technologies d’un site à partir du HTML et des en-têtes. */
export function detectTechnologies({ html = '', headers = [], url = '' } = {}) {
  const h = (name) => headerValue(headers, name);
  const ctx = { html: String(html || ''), h, url: String(url || '') };
  const out = [];
  for (const rule of TECH_RULES) {
    let matched = false;
    try {
      matched = Boolean(rule.test(ctx));
    } catch {
      matched = false;
    }
    if (matched) out.push({ name: rule.name, category: rule.category, evidence: rule.evidence });
  }
  const order = ['CMS', 'E-commerce', 'Framework JavaScript', 'Serveur Web', 'Langage serveur', 'Infrastructure', 'Mesure et publicité'];
  out.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name));
  return out;
}

/* ------------------------------ Polices ---------------------------------- */

const GENERIC_FAMILIES = new Set([
  'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif',
  'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', 'inherit', 'initial', 'unset', 'revert',
  'revert-layer', 'default', 'none', 'auto', 'body', 'button', 'input', 'textarea', 'select',
]);

export function cleanFontFamily(raw) {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/!important/gi, '')
    .trim();
}

export function parseFontFamilyList(value) {
  const out = [];
  let current = '';
  let quote = '';
  for (const char of cleanFontFamily(value)) {
    if (quote) {
      if (char === quote) quote = '';
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ',') {
      if (current.trim()) out.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out
    .map((name) => name.replace(/\s+/g, ' ').trim())
    .filter((name) => {
      const lower = name.toLowerCase();
      if (!name || name.length > 60) return false;
      if (GENERIC_FAMILIES.has(lower)) return false;
      if (/^(?:var|calc|attr)\(/i.test(name)) return false;
      if (/^[-+]?\d/.test(name)) return false;
      return true;
    });
}

const FAMILY_PROP = /font-family\s*:\s*([^;{}"']*(?:(?:"[^"]*"|'[^']*')[^;{}"']*)*)/gi;

function collectFamilies(cssText, add) {
  if (!cssText) return;
  for (const match of String(cssText).matchAll(FAMILY_PROP)) {
    for (const name of parseFontFamilyList(match[1])) add(name, 'CSS');
  }
  for (const match of String(cssText).matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const family = /font-family\s*:\s*([^;]+)/i.exec(match[1]);
    if (family) for (const name of parseFontFamilyList(family[1])) add(name, '@font-face');
  }
}

/** Identifie les polices citées dans le HTML, les feuilles CSS et les liens Google Fonts. */
export function extractFonts(html = '', cssTexts = []) {
  const map = new Map();
  const add = (name, source) => {
    const key = name.toLowerCase();
    if (!map.has(key)) map.set(key, { name, count: 0, sources: new Set() });
    const entry = map.get(key);
    entry.count += 1;
    entry.sources.add(source);
  };

  const text = String(html || '');
  const inlineStyles = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]);
  const baseCss = [...inlineStyles, ...(Array.isArray(cssTexts) ? cssTexts : [cssTexts])].join('\n');
  collectFamilies(baseCss, add);
  for (const match of text.matchAll(/style\s*=\s*"([^"]*)"/gi)) collectFamilies(match[1], add);
  for (const match of text.matchAll(/style\s*=\s*'([^']*)'/gi)) collectFamilies(match[1], add);

  const googleLinks = [];
  for (const match of text.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/fonts\.googleapis\.com/i.test(tag)) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] || '';
    if (!href) continue;
    const decoded = href.replace(/&amp;/g, '&');
    if (!googleLinks.includes(decoded)) googleLinks.push(decoded);
    const query = /[?&]family=([^&]+)/i.exec(decoded)?.[1] || '';
    for (const raw of decodeURIComponent(query.replace(/\+/g, ' ')).split('|')) {
      const name = raw.split(':')[0].trim().replace(/@.*$/, '');
      if (name && !/^[A-Z]+@/.test(raw) && !GENERIC_FAMILIES.has(name.toLowerCase())) add(name, 'Google Fonts');
    }
  }
  const fontFaces = [];
  for (const match of baseCss.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const family = /font-family\s*:\s*([^;]+)/i.exec(match[1]);
    const src = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(match[1])?.[1] || '';
    const weight = /font-weight\s*:\s*([^;]+)/i.exec(match[1])?.[1]?.trim() || '';
    if (family) fontFaces.push({ family: parseFontFamilyList(family[1])[0] || cleanFontFamily(family[1]), src, weight });
  }
  for (const match of text.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] || '';
    if (href && /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i.test(href)) {
      fontFaces.push({ family: /rel\s*=\s*["'][^"']*preload/i.test(tag) ? 'Police préchargée' : 'Police liée', src: href.replace(/&amp;/g, '&'), weight: '' });
    }
  }

  const families = [...map.values()]
    .map((entry) => ({ name: entry.name, count: entry.count, sources: [...entry.sources] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 40);
  return { families, googleLinks: googleLinks.slice(0, 8), fontFaces: fontFaces.slice(0, 25) };
}

/* ------------------------------ Sitemap ---------------------------------- */

const decodeXml = (value) => String(value || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .trim();

function tagText(block, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
  return match ? decodeXml(match[1]) : '';
}

export function parseSitemapXml(xml) {
  const text = String(xml || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return { type: 'unknown', urls: [], sitemaps: [], error: 'Réponse vide.' };
  const isIndex = /<sitemapindex\b/i.test(text);
  const isUrlset = /<urlset\b/i.test(text);
  if (!isIndex && !isUrlset) {
    return { type: 'unknown', urls: [], sitemaps: [], error: 'Ce fichier ne ressemble pas à un sitemap XML (balises <urlset> ou <sitemapindex> absentes).' };
  }
  const urls = [];
  if (isUrlset) {
    for (const block of text.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
      const loc = tagText(block[1], 'loc');
      if (!loc || !/^https?:\/\//i.test(loc)) continue;
      urls.push({
        loc,
        lastmod: tagText(block[1], 'lastmod'),
        changefreq: tagText(block[1], 'changefreq'),
        priority: tagText(block[1], 'priority'),
      });
    }
  }
  const sitemaps = [];
  if (isIndex) {
    for (const block of text.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)) {
      const loc = tagText(block[1], 'loc');
      if (loc && /^https?:\/\//i.test(loc)) sitemaps.push({ loc, lastmod: tagText(block[1], 'lastmod') });
    }
  }
  return { type: isIndex ? 'sitemapindex' : 'urlset', urls, sitemaps, error: '' };
}

export function discoverSitemapUrls({ origin, robotsTxt = '', html = '', baseUrl = origin } = {}) {
  const out = [];
  const add = (value) => {
    let text = String(value || '').trim();
    if (!text) return;
    try {
      const absolute = new URL(text, baseUrl || origin).toString();
      if (!/^https?:\/\//i.test(absolute)) return;
      if (!out.includes(absolute)) out.push(absolute);
    } catch {
      /* ignoré */
    }
  };
  for (const match of String(robotsTxt || '').matchAll(/^\s*sitemap\s*:\s*(\S+)\s*$/gim)) add(match[1]);
  for (const match of String(html || '').matchAll(/<link\b[^>]*>/gi)) {
    if (/rel\s*=\s*["'][^"']*sitemap/i.test(match[0])) {
      const href = /href\s*=\s*["']([^"']+)["']/i.exec(match[0])?.[1];
      if (href) add(href.replace(/&amp;/g, '&'));
    }
  }
  for (const path of ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml', '/wp-sitemap.xml']) {
    try { add(new URL(path, origin).toString()); } catch { /* ignoré */ }
  }
  return out.slice(0, 6);
}

/** Construit une arborescence de chemins à partir d’une liste d’URL. */
export function buildSitemapTree(urls = [], rootUrl = '') {
  let host = '';
  try { host = new URL(rootUrl).host; } catch { host = 'site'; }
  const root = { name: host || 'site', path: '/', children: new Map(), url: '', isPage: false, count: 0 };
  const seen = new Set();
  for (const raw of urls) {
    let url;
    try { url = new URL(raw); } catch { continue; }
    const normal = url.toString();
    if (seen.has(normal)) continue;
    seen.add(normal);
    if (!host) host = url.host;
    const segments = url.pathname.split('/').filter(Boolean).map((segment) => {
      try { return decodeURIComponent(segment); } catch { return segment; }
    });
    const isLeaf = segments.length === 0 || !url.pathname.endsWith('/') ? true : segments.length > 0;
    let node = root;
    node.count += 1;
    if (!segments.length) {
      if (!node.url) node.url = normal;
      continue;
    }
    segments.forEach((segment, index) => {
      const last = index === segments.length - 1;
      const path = `/${segments.slice(0, index + 1).join('/')}${last && url.pathname.endsWith('/') ? '/' : ''}`;
      if (!node.children.has(segment)) {
        node.children.set(segment, { name: segment, path, children: new Map(), url: '', isPage: false, count: 0 });
      }
      node = node.children.get(segment);
      node.count += 1;
      if (last) {
        node.isPage = true;
        node.url = normal;
      } else if (url.pathname.endsWith('/') && last) {
        node.url = normal;
      }
    });
    if (url.pathname.endsWith('/') && isLeaf) {
      // URL de dossier : marque le dernier nœud comme page indexable.
      node.url = node.url || normal;
      node.isPage = true;
    }
  }
  const finalize = (node) => ({
    name: node.name,
    path: node.path,
    url: node.url,
    isPage: node.isPage,
    count: node.count,
    children: [...node.children.values()]
      .map(finalize)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  });
  return finalize(root);
}

export function sitemapTreeToText(node, depth = 0, lines = [], maxLines = 400) {
  if (!node || lines.length >= maxLines) return lines;
  const indent = '  '.repeat(depth);
  lines.push(`${indent}${depth === 0 ? node.name : `${node.name}${node.isPage ? '' : '/'}`}${node.isPage && node.url ? ` — ${node.url}` : ''}`);
  for (const child of node.children || []) sitemapTreeToText(child, depth + 1, lines, maxLines);
  return lines;
}

/* --------------------------- Verdict disponibilité ----------------------- */

export function siteVerdict({ status = 0, error = '' } = {}) {
  if (error) return { level: 'down', label: 'Injoignable', detail: error };
  if (!status) return { level: 'down', label: 'Injoignable', detail: 'Aucune réponse HTTP.' };
  if (status >= 200 && status < 400) {
    return { level: 'up', label: 'En ligne', detail: status < 300 ? 'Le site répond normalement.' : 'Le site redirige vers une autre adresse.' };
  }
  if (status === 401 || status === 403) {
    return { level: 'warn', label: 'En ligne, accès protégé', detail: 'Le site répond mais refuse l’accès automatisé (authentification ou protection anti-robot).' };
  }
  if (status === 404 || status === 410) {
    return { level: 'warn', label: 'En ligne, page introuvable', detail: 'Le serveur répond, mais cette adresse précise n’existe pas ou plus.' };
  }
  if (status === 429) {
    return { level: 'warn', label: 'En ligne, requêtes limitées', detail: 'Le site limite les requêtes (429). Réessayez plus tard.' };
  }
  if (status >= 400) return { level: 'warn', label: `En ligne, erreur ${status}`, detail: 'Le serveur répond mais refuse ou ne trouve pas la ressource.' };
  return { level: 'down', label: 'En erreur', detail: `Le serveur renvoie une erreur ${status}.` };
}
