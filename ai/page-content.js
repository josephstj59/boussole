/* Lecture et analyse de pages Web côté Worker (données réelles, sans invention). */

import { fail } from './util.js';
import { proxyFetch, readCapped, isPrivateHost } from './fetch-proxy.js';

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', hellip: '…', mdash: '—', ndash: '–', euro: '€', copy: '©',
  reg: '®', trade: '™', laquo: '«', raquo: '»', middot: '·', bull: '•', deg: '°',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ugrave: 'ù', ecirc: 'ê',
  ocirc: 'ô', icirc: 'î', acirc: 'â', ucirc: 'û', euml: 'ë', iuml: 'ï', uuml: 'ü',
  oelig: 'œ', aelig: 'æ', Eacute: 'É', Agrave: 'À', Ccedil: 'Ç', Egrave: 'È',
};

export function decodeHtmlEntities(input) {
  return String(input || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const num = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(num) && num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : match;
    }
    return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function stripTags(html) {
  const text = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|main|header|footer|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(text)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function attr(tag, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '') : '';
}

function decodeHtmlBytes(bytes, contentType) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const charset =
    (/charset=["']?([\w-]+)/i.exec(contentType || '') || /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export function extractPageContent(html, url) {
  const source = String(html || '');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source);
  const title = stripTags(titleMatch?.[1] || '').slice(0, 300);
  const metas = {};
  for (const tag of source.match(/<meta\b[^>]*>/gi) || []) {
    const key = (attr(tag, 'name') || attr(tag, 'property') || attr(tag, 'http-equiv') || '').toLowerCase();
    const content = attr(tag, 'content');
    if (key && content && !(key in metas)) metas[key] = content;
  }
  const langMatch = /<html\b[^>]*\blang\s*=\s*["']?([\w-]+)/i.exec(source);
  const canonicalMatch = /<link\b[^>]*\brel\s*=\s*["'][^"']*canonical[^"']*["'][^>]*>/i.exec(source);
  let canonical = canonicalMatch ? attr(canonicalMatch[0], 'href') : '';
  try {
    canonical = canonical ? new URL(canonical, url).toString() : '';
  } catch {
    canonical = '';
  }

  const headings = (tag) =>
    (source.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi')) || [])
      .map((block) => stripTags(block.replace(/^<[^>]+>|<\/[^>]+>$/gi, '')))
      .filter(Boolean)
      .slice(0, 20);

  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  let internalLinks = 0;
  let externalLinks = 0;
  const linkSamples = [];
  for (const tag of source.match(/<a\b[^>]*>/gi) || []) {
    const href = attr(tag, 'href');
    if (!href || /^(#|javascript:|mailto:|tel:|data:)/i.test(href.trim())) continue;
    try {
      const resolved = new URL(href, url);
      if (!['http:', 'https:'].includes(resolved.protocol)) continue;
      if (resolved.hostname.replace(/^www\./, '') === host) internalLinks += 1;
      else externalLinks += 1;
      if (linkSamples.length < 12) linkSamples.push(resolved.toString());
    } catch {
      /* lien ignoré */
    }
  }

  const imageTags = source.match(/<img\b[^>]*>/gi) || [];
  const imagesMissingAlt = imageTags.filter((tag) => !/\balt\s*=/i.test(tag)).length;
  const jsonLdCount = (source.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>/gi) || []).length;

  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(source) || /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(source);
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(source);
  let text = stripTags(mainMatch?.[1] && stripTags(mainMatch[1]).length > 400 ? mainMatch[1] : bodyMatch?.[1] || source);
  const fullTextLength = text.length;
  if (text.length > 16000) text = `${text.slice(0, 16000)}…`;

  return {
    url,
    title,
    description: metas.description || metas['og:description'] || metas['twitter:description'] || '',
    lang: langMatch?.[1] || '',
    canonical,
    robots: metas.robots || '',
    viewport: metas.viewport || '',
    ogTitle: metas['og:title'] || '',
    ogDescription: metas['og:description'] || '',
    ogImage: metas['og:image'] || '',
    twitterCard: metas['twitter:card'] || '',
    h1: headings('h1'),
    h2: headings('h2'),
    internalLinks,
    externalLinks,
    linkSamples,
    imageCount: imageTags.length,
    imagesMissingAlt,
    jsonLdCount,
    wordCount: fullTextLength ? (fullTextLength / 6.2) | 0 : 0,
    text,
    rawHtml: source.slice(0, 20000),
    rawLength: source.length,
  };
}

export function seoChecks(page, url) {
  const checks = [];
  const add = (id, label, status, detail, advice, weight) => checks.push({ id, label, status, detail, advice, weight });
  const titleLen = page.title.length;
  add(
    'title',
    'Balise titre',
    !titleLen ? 'fail' : titleLen >= 30 && titleLen <= 65 ? 'ok' : titleLen >= 15 && titleLen <= 80 ? 'warn' : 'fail',
    titleLen ? `« ${page.title} » (${titleLen} caractères)` : 'Aucune balise titre détectée.',
    'Visez un titre unique de 30 à 65 caractères avec le mot-clé principal.',
    15,
  );
  const descLen = page.description.length;
  add(
    'description',
    'Méta description',
    !descLen ? 'fail' : descLen >= 70 && descLen <= 160 ? 'ok' : descLen >= 40 && descLen <= 200 ? 'warn' : 'fail',
    descLen ? `${descLen} caractères` : 'Aucune méta description détectée.',
    'Rédigez une description incitative de 70 à 160 caractères.',
    15,
  );
  add(
    'h1',
    'Titre principal H1',
    page.h1.length === 1 ? 'ok' : page.h1.length === 0 ? 'fail' : 'warn',
    page.h1.length ? `${page.h1.length} H1 : ${page.h1.slice(0, 2).join(' / ').slice(0, 140)}` : 'Aucun H1 détecté.',
    'Utilisez un seul H1 par page, décrivant le sujet principal.',
    10,
  );
  add('canonical', 'URL canonique', page.canonical ? 'ok' : 'warn', page.canonical || 'Aucune URL canonique déclarée.', 'Ajoutez une balise canonical pour éviter le contenu dupliqué.', 5);
  add(
    'robots',
    'Indexation (meta robots)',
    /noindex/i.test(page.robots) ? 'fail' : 'ok',
    page.robots || 'Aucune directive bloquante.',
    'Retirez « noindex » si la page doit être trouvée dans les moteurs de recherche.',
    5,
  );
  add('lang', 'Langue de la page', page.lang ? 'ok' : 'warn', page.lang ? `Langue déclarée : ${page.lang}` : 'Attribut lang absent.', 'Déclarez la langue dans la balise html.', 5);
  add('viewport', 'Affichage mobile', page.viewport ? 'ok' : 'fail', page.viewport ? 'Balise viewport présente.' : 'Balise viewport absente.', 'Ajoutez une balise viewport pour le responsive.', 10);
  add('https', 'Connexion sécurisée', url.startsWith('https://') ? 'ok' : 'fail', url.startsWith('https://') ? 'Page servie en HTTPS.' : 'Page servie en HTTP.', 'Passez le site en HTTPS.', 5);
  const ogCount = [page.ogTitle, page.ogDescription, page.ogImage].filter(Boolean).length;
  add('og', 'Partage social (Open Graph)', ogCount === 3 ? 'ok' : ogCount > 0 ? 'warn' : 'warn', `${ogCount}/3 balises og:title, og:description, og:image.`, 'Complétez les balises Open Graph pour un bel aperçu sur les réseaux.', 5);
  add(
    'images',
    'Textes alternatifs des images',
    page.imageCount === 0 || page.imagesMissingAlt === 0 ? 'ok' : page.imagesMissingAlt / page.imageCount > 0.3 ? 'fail' : 'warn',
    page.imageCount ? `${page.imagesMissingAlt} image(s) sans alt sur ${page.imageCount}.` : 'Aucune image détectée.',
    'Ajoutez un attribut alt descriptif à chaque image importante.',
    5,
  );
  add(
    'content',
    'Volume de contenu',
    page.wordCount >= 300 ? 'ok' : page.wordCount >= 100 ? 'warn' : 'fail',
    `Environ ${page.wordCount} mots.`,
    'Développez le contenu utile (au moins 300 mots) pour répondre aux intentions de recherche.',
    10,
  );
  add('structured', 'Données structurées', page.jsonLdCount > 0 ? 'ok' : 'warn', page.jsonLdCount ? `${page.jsonLdCount} bloc(s) JSON-LD.` : 'Aucun JSON-LD détecté.', 'Ajoutez des données structurées adaptées (Article, FAQ, Produit…).', 5);
  add(
    'links',
    'Maillage interne',
    page.internalLinks >= 3 ? 'ok' : page.internalLinks >= 1 ? 'warn' : 'warn',
    `${page.internalLinks} lien(s) interne(s), ${page.externalLinks} externe(s).`,
    'Ajoutez des liens internes vers vos pages importantes.',
    5,
  );
  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  const earned = checks.reduce((sum, check) => sum + check.weight * (check.status === 'ok' ? 1 : check.status === 'warn' ? 0.5 : 0), 0);
  return { checks, score: Math.round((earned / total) * 100) };
}

export function validatePublicUrl(input) {
  let parsed;
  try {
    parsed = new URL(String(input || '').trim());
  } catch {
    return { error: fail(400, 'Adresse invalide. Collez un lien complet commençant par https://', 'invalid_url') };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { error: fail(400, 'Seules les adresses http et https sont acceptées.', 'invalid_url') };
  }
  if (parsed.username || parsed.password) {
    return { error: fail(400, 'Les adresses avec identifiants ne sont pas acceptées.', 'invalid_url') };
  }
  if (isPrivateHost(parsed.hostname)) {
    return { error: fail(400, 'Les adresses locales ou privées ne sont pas accessibles.', 'private_url') };
  }
  return { url: parsed.toString() };
}

export async function fetchPageForAI(url, fetchImpl) {
  const result = await proxyFetch(url, 'GET', fetchImpl);
  if (result.error) return { error: fail(502, result.error, 'page_unreachable') };
  const { response, finalUrl, cleanup } = result;
  try {
    if (!response.ok) {
      return { error: fail(502, `La page a répondu avec le code ${response.status}. Vérifiez qu’elle est accessible sans connexion.`, 'page_http_error') };
    }
    const type = (response.headers.get('content-type') || '').toLowerCase();
    if (type && !/(text\/html|application\/xhtml|text\/plain|application\/xml|text\/xml)/.test(type)) {
      return { error: fail(422, 'Cette adresse ne renvoie pas une page HTML lisible (PDF, image ou fichier binaire).', 'unsupported_page') };
    }
    const { bytes, truncated } = await readCapped(response, 2.5 * 1024 * 1024);
    const html = decodeHtmlBytes(bytes, type);
    return { html, finalUrl, truncated };
  } catch (error) {
    return {
      error: fail(
        502,
        error?.name === 'AbortError' ? 'Le site met trop de temps à répondre.' : 'La réponse du site n’a pas pu être lue.',
        'page_unreachable',
      ),
    };
  } finally {
    cleanup();
  }
}
