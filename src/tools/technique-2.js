import './technique.css';
import {
  icon, escapeHtml, showToast, copyText, fmtFlex,
} from '../lib/ui.js';
import {
  textTool, generatorTool, calcTool, downloadText, fieldsHTML, readFields,
} from '../lib/toolkit.js';
import {
  formatHTML as formatHTMLCode, formatCSS as formatCSSCode, minifyCSS as minifyCSSCode, minifyJS as minifyJSCode,
} from '../lib/code-format.js';
import { CATEGORY, parseYaml, toYaml } from './technique.js';

const yamlJson = {
  id: 'yaml-json',
  title: 'Convertir YAML et JSON',
  category: CATEGORY,
  icon: 'FileCode',
  accent: 'yellow',
  description: 'Passez d’un fichier YAML lisible à un objet JSON, ou l’inverse.',
  keywords: ['yaml', 'json', 'convertir', 'configuration', 'données'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="yaml-mode">Conversion</label><div class="select-wrap"><select class="select" id="yaml-mode"><option value="yaml-json">YAML → JSON</option><option value="json-yaml">JSON → YAML</option></select>${icon('ChevronDown')}</div></div>
          <div class="field"><label for="yaml-input">Données</label><textarea class="textarea" id="yaml-input" rows="12" spellcheck="false">nom: Boussole
version: 2
outils:
  - calculs
  - conversions
actif: true</textarea></div>
          <button type="button" class="btn btn--ink btn--block" id="yaml-run">${icon('ArrowLeftRight')}<span>Convertir</span></button>
          <p class="tech-status" id="yaml-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Prise en charge des objets, listes et scalaires YAML simples. Les ancres, alias et balises avancées ne sont pas interprétés.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Résultat</span><button type="button" class="result-copy" id="yaml-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <pre class="text-output" id="yaml-output" tabindex="0">Le résultat apparaîtra ici.</pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="yaml-download" disabled>${icon('Download')}<span>Télécharger</span></button></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const input = $('yaml-input');
    const output = $('yaml-output');
    const status = $('yaml-status');
    const copyBtn = $('yaml-copy');
    const downloadBtn = $('yaml-download');
    let current = '';
    let ext = 'json';
    function convert() {
      try {
        if ($('yaml-mode').value === 'yaml-json') {
          current = JSON.stringify(parseYaml(input.value), null, 2);
          ext = 'json';
        } else {
          current = toYaml(JSON.parse(input.value));
          ext = 'yaml';
        }
        output.textContent = current;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        status.textContent = 'Conversion réussie.';
        status.dataset.tone = 'success';
      } catch (error) {
        current = '';
        output.textContent = error.message || 'Conversion impossible.';
        output.classList.remove('has-content');
        copyBtn.disabled = true;
        downloadBtn.disabled = true;
        status.textContent = error.message || 'Conversion impossible.';
        status.dataset.tone = 'error';
      }
    }
    $('yaml-run').addEventListener('click', convert);
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    downloadBtn.addEventListener('click', () => {
      if (!current) return;
      downloadText(`boussole-donnees.${ext}`, current, ext === 'json' ? 'application/json;charset=utf-8' : 'text/yaml;charset=utf-8');
      showToast('Fichier téléchargé');
    });
    convert();
  },
};

/* ------------------------------ Testeur regex ---------------------------- */

const regexTester = {
  id: 'testeur-regex',
  title: 'Tester une expression régulière',
  category: CATEGORY,
  icon: 'Regex',
  accent: 'red',
  description: 'Testez un motif, visualisez les correspondances et leurs groupes.',
  keywords: ['regex', 'expression régulière', 'regexp', 'motif', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="regex-pattern">Motif</label><input class="input mono" id="regex-pattern" type="text" value="\\b\\w{5,}\\b" spellcheck="false" /></div>
          <div class="field"><span class="field-label">Options</span><div class="regex-flags">${['g', 'i', 'm', 's', 'u'].map((flag) => `<label class="check"><input type="checkbox" data-flag="${flag}"${flag === 'g' ? ' checked' : ''} /><span class="check__box">${icon('Check')}</span><span>${flag}</span></label>`).join('')}</div></div>
          <div class="field"><label for="regex-text">Texte à tester</label><textarea class="textarea" id="regex-text" rows="8" spellcheck="false">Boussole réunit des outils simples et pratiques pour le quotidien.</textarea></div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" id="regex-run">${icon('Search')}<span>Tester le motif</span></button>
            <button type="button" class="btn btn--ghost btn--sm" id="regex-copy" disabled>${icon('Copy')}<span>Copier les correspondances</span></button>
            <button type="button" class="btn btn--ghost btn--sm" id="regex-reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="tech-status" id="regex-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Le test est local. Un motif trop complexe peut ralentir le navigateur : restez raisonnable.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Correspondances</span></div>
          <div class="regex-highlight" id="regex-highlight"></div>
          <div class="breakdown" id="regex-list"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const highlight = $('regex-highlight');
    const list = $('regex-list');
    const status = $('regex-status');
    const copyBtn = $('regex-copy');
    let copyValue = '';
    function run() {
      const pattern = $('regex-pattern').value;
      const flags = [...root.querySelectorAll('[data-flag]:checked')].map((input) => input.dataset.flag).join('');
      const text = $('regex-text').value;
      try {
        const regex = new RegExp(pattern, flags);
        const matches = [...text.matchAll(new RegExp(pattern, flags.includes('g') ? flags : `${flags}g`))];
        let html = '';
        let cursor = 0;
        for (const match of matches) {
          const index = match.index ?? 0;
          html += escapeHtml(text.slice(cursor, index));
          html += `<mark>${escapeHtml(match[0] || '(vide)')}</mark>`;
          cursor = index + match[0].length;
        }
        html += escapeHtml(text.slice(cursor));
        highlight.innerHTML = html || '<span class="file-placeholder">Aucune correspondance.</span>';
        list.innerHTML = matches.length
          ? matches.map((match, index) => `<div class="breakdown__row"><span>Correspondance ${index + 1} · position ${match.index}</span><strong>${escapeHtml(match[0] || '(vide)')}</strong></div>${match.length > 1 ? `<div class="breakdown__row"><span>Groupes</span><strong>${escapeHtml(match.slice(1).map((g) => g ?? '—').join(' | '))}</strong></div>` : ''}`).join('')
          : '<p class="file-placeholder">Aucune correspondance.</p>';
        status.textContent = `${matches.length} correspondance${matches.length > 1 ? 's' : ''}.`;
        status.dataset.tone = 'success';
        if (!regex.flags.includes('g')) status.textContent += ' (option g absente : une seule correspondance serait retournée par le motif).';
        copyValue = matches.length
          ? matches.map((match, index) => `${index + 1}. ${match[0]}${match.length > 1 ? ` — groupes : ${match.slice(1).map((group) => group ?? '').join(' | ')}` : ''} (position ${match.index})`).join('\n')
          : '';
        copyBtn.disabled = !copyValue;
      } catch (error) {
        highlight.innerHTML = '<p class="file-placeholder file-placeholder--error">Motif invalide.</p>';
        list.innerHTML = '';
        status.textContent = error.message || 'Expression régulière invalide.';
        status.dataset.tone = 'error';
        copyValue = '';
        copyBtn.disabled = true;
      }
    }
    $('regex-run').addEventListener('click', run);
    copyBtn.addEventListener('click', () => { if (copyValue) copyText(copyValue, copyBtn); });
    $('regex-reset').addEventListener('click', () => {
      $('regex-pattern').value = '\\b\\w{5,}\\b';
      root.querySelectorAll('[data-flag]').forEach((input) => { input.checked = input.dataset.flag === 'g'; });
      $('regex-text').value = 'Boussole réunit des outils simples et pratiques pour le quotidien.';
      run();
    });
    root.querySelectorAll('[data-flag]').forEach((input) => input.addEventListener('change', run));
    $('regex-pattern').addEventListener('keydown', (event) => { if (event.key === 'Enter') run(); });
    run();
  },
};

/* ------------------------------ Timestamp -------------------------------- */

const timestampTool = {
  id: 'timestamp-unix',
  title: 'Convertir un timestamp Unix',
  category: CATEGORY,
  icon: 'Clock',
  accent: 'blue',
  description: 'Passez d’un timestamp à une date lisible, et inversement.',
  keywords: ['timestamp', 'unix', 'epoch', 'date', 'heure', 'développeur'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field"><label for="ts-value">Timestamp</label><div class="control"><input class="input" id="ts-value" type="number" step="1" value="0" /><span class="control__suffix" id="ts-unit-label">secondes</span></div></div>
          <div class="control-grid">
            <div class="field"><label for="ts-unit">Unité</label><div class="select-wrap"><select class="select" id="ts-unit"><option value="s">Secondes</option><option value="ms">Millisecondes</option></select>${icon('ChevronDown')}</div></div>
            <div class="field"><label for="ts-zone">Fuseau</label><div class="select-wrap"><select class="select" id="ts-zone"><option value="Europe/Paris">Paris</option><option value="UTC">UTC</option><option value="America/New_York">New York</option><option value="Asia/Tokyo">Tokyo</option><option value="local">Heure locale</option></select>${icon('ChevronDown')}</div></div>
          </div>
          <div class="inline-actions"><button type="button" class="btn btn--ink btn--sm" id="ts-now">${icon('Clock')}<span>Maintenant</span></button><button type="button" class="btn btn--ghost btn--sm" id="ts-from-date">${icon('CalendarClock')}<span>Depuis une date</span></button></div>
          <div class="field" id="ts-date-wrap" hidden><label for="ts-date">Date et heure locales</label><input class="input" id="ts-date" type="datetime-local" /></div>
          <p class="tech-status" id="ts-status" role="status" aria-live="polite"></p>
          <div class="note">${icon('Info')}<p>Un timestamp Unix compte les secondes depuis le 1er janvier 1970 à 00:00 UTC. Les fuseaux sont affichés avec Intl.</p></div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">Date correspondante</span><button type="button" class="result-copy" id="ts-copy" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button></div>
          <div class="result-value" id="ts-result">—</div>
          <p class="result-sub" id="ts-sub"></p>
          <div class="breakdown" id="ts-rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const valueInput = $('ts-value');
    const result = $('ts-result');
    const sub = $('ts-sub');
    const rows = $('ts-rows');
    const status = $('ts-status');
    const copyBtn = $('ts-copy');
    let copyValue = '';

    function refresh() {
      const raw = Number(valueInput.value);
      const ms = $('ts-unit').value === 'ms' ? raw : raw * 1000;
      const date = new Date(ms);
      if (!Number.isFinite(raw) || Number.isNaN(date.getTime())) {
        result.textContent = '—';
        sub.textContent = 'Entrez un timestamp valide.';
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      const zone = $('ts-zone').value;
      const options = { dateStyle: 'full', timeStyle: 'medium', ...(zone === 'local' ? {} : { timeZone: zone }) };
      const formatted = new Intl.DateTimeFormat('fr-FR', options).format(date);
      result.textContent = formatted;
      sub.textContent = `${raw.toLocaleString('fr-FR')} ${$('ts-unit').value === 'ms' ? 'millisecondes' : 'secondes'}`;
      rows.innerHTML = [
        ['ISO 8601', date.toISOString()],
        ['Timestamp secondes', String(Math.floor(ms / 1000))],
        ['Timestamp millisecondes', String(ms)],
        ['Fuseau', zone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : zone],
      ].map(([label, value]) => `<div class="breakdown__row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      copyValue = `${formatted} (${date.toISOString()})`;
      copyBtn.disabled = false;
      status.textContent = '';
    }

    function setNow() {
      const now = Date.now();
      $('ts-unit').value = 's';
      valueInput.value = String(Math.floor(now / 1000));
      $('ts-unit-label').textContent = 'secondes';
      refresh();
    }

    $('ts-now').addEventListener('click', setNow);
    $('ts-unit').addEventListener('change', () => { $('ts-unit-label').textContent = $('ts-unit').value === 'ms' ? 'millisecondes' : 'secondes'; refresh(); });
    valueInput.addEventListener('input', refresh);
    $('ts-zone').addEventListener('change', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    $('ts-from-date').addEventListener('click', () => {
      const wrap = $('ts-date-wrap');
      wrap.hidden = !wrap.hidden;
      if (!wrap.hidden) $('ts-date').focus();
    });
    $('ts-date').addEventListener('change', () => {
      const date = new Date($('ts-date').value);
      if (Number.isNaN(date.getTime())) return;
      $('ts-unit').value = 's';
      $('ts-unit-label').textContent = 'secondes';
      valueInput.value = String(Math.floor(date.getTime() / 1000));
      refresh();
    });
    setNow();
  },
};

/* ------------------------------- Adresse IP ------------------------------ */

function parseIPv4(value) {
  const parts = String(value || '').trim().split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function ipv4Type(nums) {
  const [a, b] = nums;
  if (a === 10) return 'Privée (10.0.0.0/8)';
  if (a === 172 && b >= 16 && b <= 31) return 'Privée (172.16.0.0/12)';
  if (a === 192 && b === 168) return 'Privée (192.168.0.0/16)';
  if (a === 127) return 'Boucle locale (127.0.0.0/8)';
  if (a === 169 && b === 254) return 'Lien-local (169.254.0.0/16)';
  if (a === 0) return 'Réseau local (0.0.0.0/8)';
  if (a >= 224 && a <= 239) return 'Multicast';
  if (a >= 240) return 'Réservée';
  if (a === 192 && b === 0 && nums[2] === 2) return 'Documentation (TEST-NET-1)';
  return 'Publique';
}

function parseIPv6(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text.includes(':')) return null;
  if (!/^[0-9a-f:]+$/.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  if (left.some((g) => g.length > 4) || right.some((g) => g.length > 4)) return null;
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g || '0', 16));
}

const ipValidator = calcTool({
  id: 'verificateur-ip',
  title: 'Vérifier une adresse IP',
  category: CATEGORY,
  icon: 'Network',
  accent: 'yellow',
  description: 'Validez une IPv4 ou IPv6 et découvrez sa catégorie (privée, publique, locale…).',
  keywords: ['ip', 'adresse', 'ipv4', 'ipv6', 'réseau', 'vérifier'],
  fields: [{ id: 'ip', label: 'Adresse IP', type: 'text', default: '192.168.1.10', placeholder: 'Ex. : 192.168.1.10 ou 2001:db8::1', wide: true }],
  resultLabel: 'Type d’adresse',
  compute(values) {
    const value = String(values.ip || '').trim();
    if (!value) return null;
    const v4 = parseIPv4(value);
    if (v4) {
      const type = ipv4Type(v4);
      return {
        value: 'IPv4 valide',
        sub: type,
        rows: [['Version', 'IPv4'], ['Adresse normalisée', v4.join('.')], ['Catégorie', type], ['Adresse privée', /Privée|Boucle|Lien-local|Réseau local/.test(type) ? 'Oui' : 'Non', true]],
        copy: `${value} est une adresse IPv4 valide (${type}).`,
      };
    }
    const v6 = parseIPv6(value);
    if (v6) {
      const first = v6[0];
      let type = 'Publique';
      if (v6.every((g) => g === 0)) type = 'Non spécifiée (::)';
      else if (v6.slice(0, 7).every((g) => g === 0) && v6[7] === 1) type = 'Boucle locale (::1)';
      else if ((first & 0xfe00) === 0xfc00) type = 'Unique locale (fc00::/7)';
      else if ((first & 0xffc0) === 0xfe80) type = 'Lien-local (fe80::/10)';
      else if ((first & 0xff00) === 0xff00) type = 'Multicast (ff00::/8)';
      return {
        value: 'IPv6 valide',
        sub: type,
        rows: [['Version', 'IPv6'], ['Groupes', v6.map((g) => g.toString(16)).join(':')], ['Catégorie', type], ['Adresse privée', /locale|Lien-local|Boucle/.test(type) ? 'Oui' : 'Non', true]],
        copy: `${value} est une adresse IPv6 valide (${type}).`,
      };
    }
    return { value: 'Adresse invalide', sub: 'Vérifiez les quatre nombres de 0 à 255 (IPv4) ou les groupes hexadécimaux (IPv6).', rows: [['Version', '—'], ['Catégorie', '—', true]], copy: `${value} n’est pas une adresse IP valide.` };
  },
});

/* ----------------------------- Sous-réseau IPv4 -------------------------- */

function ipv4ToInt(nums) {
  return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
}

function intToIpv4(value) {
  const n = value >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

const subnetCalculator = calcTool({
  id: 'calculateur-sous-reseau',
  title: 'Calculer un sous-réseau IPv4',
  category: CATEGORY,
  icon: 'Router',
  accent: 'blue',
  description: 'Obtenez le réseau, le masque, la plage d’hôtes et le broadcast d’un CIDR.',
  keywords: ['sous-réseau', 'subnet', 'cidr', 'ipv4', 'masque', 'réseau'],
  fields: [
    { id: 'ip', label: 'Adresse IPv4', type: 'text', default: '192.168.1.10' },
    { id: 'prefix', label: 'Préfixe CIDR', type: 'number', default: 24, min: 0, max: 32, step: 1, integer: true, unit: '/', wide: false },
  ],
  resultLabel: 'Réseau',
  compute(values) {
    const nums = parseIPv4(values.ip);
    const prefix = Number(values.prefix);
    if (!nums || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const ip = ipv4ToInt(nums);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const network = (ip & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    const hosts = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, 2 ** (32 - prefix) - 2);
    const first = prefix >= 31 ? network : network + 1;
    const last = prefix >= 31 ? broadcast : broadcast - 1;
    return {
      value: `${intToIpv4(network)}/${prefix}`,
      sub: `Masque ${intToIpv4(mask)} · ${hosts.toLocaleString('fr-FR')} hôte${hosts > 1 ? 's' : ''} utilisable${hosts > 1 ? 's' : ''}`,
      rows: [
        ['Adresse réseau', intToIpv4(network)],
        ['Masque', intToIpv4(mask)],
        ['Wildcard', intToIpv4(~mask >>> 0)],
        ['Première adresse hôte', intToIpv4(first)],
        ['Dernière adresse hôte', intToIpv4(last)],
        ['Broadcast', intToIpv4(broadcast)],
        ['Hôtes utilisables', hosts.toLocaleString('fr-FR'), true],
      ],
      copy: `Réseau ${intToIpv4(network)}/${prefix}, masque ${intToIpv4(mask)}, plage ${intToIpv4(first)} – ${intToIpv4(last)}, broadcast ${intToIpv4(broadcast)}.`,
    };
  },
});

/* ------------------------------ Contraste -------------------------------- */

export function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}

export function luminance({ r, g, b }) {
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export const techniqueTools2 = [
  yamlJson,
  regexTester,
  timestampTool,
  ipValidator,
  subnetCalculator,
];
