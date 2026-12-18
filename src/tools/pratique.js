import './pratique.css';
import { converterTool, calcTool } from '../lib/toolkit.js';
import {
  icon, num, fmtFlex, optionsHTML, copyText, escapeHtml, showToast, copyButton, breakdownRows,
} from '../lib/ui.js';
import {
  daysBetween, weekdaysBetween, parseISODate, formatFrenchDate, todayISO,
  getTimeZoneOffsetMinutes,
} from '../lib/calc.js';
import { geocodePlace, fetchForecast, fetchAirQuality, fetchUvIndex, weatherSourceLabel } from '../lib/weather-client.js';

const pad2 = (n) => String(n).padStart(2, '0');
const CURRENCIES = [
  { id: 'EUR', label: 'Euro (EUR)', symbol: '€' },
  { id: 'USD', label: 'Dollar américain (USD)', symbol: '$' },
  { id: 'GBP', label: 'Livre sterling (GBP)', symbol: '£' },
  { id: 'CHF', label: 'Franc suisse (CHF)', symbol: 'CHF' },
  { id: 'CAD', label: 'Dollar canadien (CAD)', symbol: 'CA$' },
  { id: 'AUD', label: 'Dollar australien (AUD)', symbol: 'A$' },
  { id: 'JPY', label: 'Yen japonais (JPY)', symbol: '¥' },
  { id: 'CNY', label: 'Yuan chinois (CNY)', symbol: '¥' },
  { id: 'SEK', label: 'Couronne suédoise (SEK)', symbol: 'kr' },
  { id: 'NOK', label: 'Couronne norvégienne (NOK)', symbol: 'kr' },
  { id: 'DKK', label: 'Couronne danoise (DKK)', symbol: 'kr' },
  { id: 'PLN', label: 'Zloty polonais (PLN)', symbol: 'zł' },
];

const FALLBACK_RATES = {
  EUR: 1, USD: 1.08, GBP: 0.84, CHF: 0.94, CAD: 1.48, AUD: 1.65, JPY: 170,
  CNY: 7.8, SEK: 11.2, NOK: 11.6, DKK: 7.46, PLN: 4.3,
};

const moneyIn = (value, code) => {
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency', currency: code, maximumFractionDigits: code === 'JPY' ? 0 : 2,
    }).format(value);
  } catch {
    return `${fmtFlex(value, 2)} ${code}`;
  }
};

/* ------------------------------ Convertisseurs --------------------------- */

const length = converterTool({
  id: 'convertisseur-longueur',
  title: 'Convertisseur de longueur',
  category: 'Conversions & pratique',
  icon: 'Ruler',
  accent: 'blue',
  description: 'Millimètres, centimètres, mètres, kilomètres, pouces, pieds, yards et miles.',
  keywords: ['longueur', 'distance', 'mètre', 'metre', 'centimètre', 'kilomètre', 'pouce', 'pied', 'yard', 'mile', 'conversion'],
  units: [
    { id: 'mm', label: 'Millimètre (mm)', symbol: 'mm' },
    { id: 'cm', label: 'Centimètre (cm)', symbol: 'cm' },
    { id: 'm', label: 'Mètre (m)', symbol: 'm' },
    { id: 'km', label: 'Kilomètre (km)', symbol: 'km' },
    { id: 'in', label: 'Pouce (in)', symbol: 'in' },
    { id: 'ft', label: 'Pied (ft)', symbol: 'ft' },
    { id: 'yd', label: 'Yard (yd)', symbol: 'yd' },
    { id: 'mi', label: 'Mile (mi)', symbol: 'mi' },
  ],
  defaultValue: 10,
  defaultFrom: 'km',
  defaultTo: 'mi',
  convert: (value, from, to) => {
    const factors = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 pouce = 2,54 cm, 1 pied = 30,48 cm, 1 mile = 1,609344 km.',
});

const mass = converterTool({
  id: 'convertisseur-poids',
  title: 'Convertisseur de poids',
  category: 'Conversions & pratique',
  icon: 'Scale',
  accent: 'yellow',
  description: 'Grammes, kilos, tonnes, onces, livres et stones, sans calcul mental.',
  keywords: ['poids', 'masse', 'gramme', 'kilo', 'kilogramme', 'tonne', 'once', 'livre', 'stone', 'conversion'],
  units: [
    { id: 'mg', label: 'Milligramme (mg)', symbol: 'mg' },
    { id: 'g', label: 'Gramme (g)', symbol: 'g' },
    { id: 'kg', label: 'Kilogramme (kg)', symbol: 'kg' },
    { id: 't', label: 'Tonne (t)', symbol: 't' },
    { id: 'oz', label: 'Once (oz)', symbol: 'oz' },
    { id: 'lb', label: 'Livre (lb)', symbol: 'lb' },
    { id: 'st', label: 'Stone (st)', symbol: 'st' },
  ],
  defaultValue: 1,
  defaultFrom: 'kg',
  defaultTo: 'lb',
  convert: (value, from, to) => {
    const factors = { mg: 0.000001, g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237, st: 6.35029318 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 livre = 0,45359237 kg, 1 once = 28,349523125 g, 1 stone = 6,35029318 kg.',
});

const volume = converterTool({
  id: 'convertisseur-volume',
  title: 'Convertisseur de volume',
  category: 'Conversions & pratique',
  icon: 'GlassWater',
  accent: 'red',
  description: 'Litres, millilitres, cuillères, tasses et gallons américains ou britanniques.',
  keywords: ['volume', 'litre', 'millilitre', 'cuillère', 'tasse', 'gallon', 'pinte', 'conversion', 'cuisine'],
  units: [
    { id: 'ml', label: 'Millilitre (ml)', symbol: 'ml' },
    { id: 'cl', label: 'Centilitre (cl)', symbol: 'cl' },
    { id: 'l', label: 'Litre (l)', symbol: 'l' },
    { id: 'm3', label: 'Mètre cube (m³)', symbol: 'm³' },
    { id: 'tsp', label: 'Cuillère à café (5 ml)', symbol: 'c. à café' },
    { id: 'tbsp', label: 'Cuillère à soupe (15 ml)', symbol: 'c. à soupe' },
    { id: 'cup', label: 'Tasse (250 ml)', symbol: 'tasse' },
    { id: 'galus', label: 'Gallon US (3,785 l)', symbol: 'gal US' },
    { id: 'galuk', label: 'Gallon UK (4,546 l)', symbol: 'gal UK' },
  ],
  defaultValue: 1,
  defaultFrom: 'l',
  defaultTo: 'cup',
  convert: (value, from, to) => {
    const factors = { ml: 0.001, cl: 0.01, l: 1, m3: 1000, tsp: 0.005, tbsp: 0.015, cup: 0.25, galus: 3.785411784, galuk: 4.54609 };
    return (value * factors[from]) / factors[to];
  },
  note: 'Tasse = 250 ml, cuillère à soupe = 15 ml, cuillère à café = 5 ml.',
});

const temperature = converterTool({
  id: 'convertisseur-temperature',
  title: 'Convertisseur de température',
  category: 'Conversions & pratique',
  icon: 'Thermometer',
  accent: 'blue',
  description: 'Celsius, Fahrenheit, kelvins et degrés Rankine, avec les formules exactes.',
  keywords: ['température', 'temperature', 'celsius', 'fahrenheit', 'kelvin', 'rankine', 'conversion', 'météo'],
  units: [
    { id: 'c', label: 'Degré Celsius (°C)', symbol: '°C' },
    { id: 'f', label: 'Degré Fahrenheit (°F)', symbol: '°F' },
    { id: 'k', label: 'Kelvin (K)', symbol: 'K' },
    { id: 'r', label: 'Degré Rankine (°R)', symbol: '°R' },
  ],
  defaultValue: 20,
  defaultFrom: 'c',
  defaultTo: 'f',
  convert: (value, from, to) => {
    let celsius;
    if (from === 'c') celsius = value;
    else if (from === 'f') celsius = ((value - 32) * 5) / 9;
    else if (from === 'k') celsius = value - 273.15;
    else if (from === 'r') celsius = ((value - 491.67) * 5) / 9;
    else return null;
    if (to === 'c') return celsius;
    if (to === 'f') return (celsius * 9) / 5 + 32;
    if (to === 'k') return celsius + 273.15;
    if (to === 'r') return (celsius + 273.15) * 9 / 5;
    return null;
  },
  note: 'Formules exactes : °F = °C × 9/5 + 32 ; K = °C + 273,15.',
});

const speed = converterTool({
  id: 'convertisseur-vitesse',
  title: 'Convertisseur de vitesse',
  category: 'Conversions & pratique',
  icon: 'Gauge',
  accent: 'yellow',
  description: 'km/h, m/s, mph, nœuds et pieds par seconde.',
  keywords: ['vitesse', 'kmh', 'mph', 'm/s', 'nœud', 'noeud', 'conversion', 'voiture', 'bateau'],
  units: [
    { id: 'kmh', label: 'Kilomètre par heure (km/h)', symbol: 'km/h' },
    { id: 'ms', label: 'Mètre par seconde (m/s)', symbol: 'm/s' },
    { id: 'mph', label: 'Mile par heure (mph)', symbol: 'mph' },
    { id: 'kn', label: 'Nœud (kn)', symbol: 'nœuds' },
    { id: 'fts', label: 'Pied par seconde (ft/s)', symbol: 'ft/s' },
  ],
  defaultValue: 100,
  defaultFrom: 'kmh',
  defaultTo: 'mph',
  convert: (value, from, to) => {
    const factors = { kmh: 1 / 3.6, ms: 1, mph: 0.44704, kn: 0.514444444, fts: 0.3048 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 m/s = 3,6 km/h ; 1 mph = 1,609344 km/h ; 1 nœud = 1,852 km/h.',
});

const surface = converterTool({
  id: 'convertisseur-surface',
  title: 'Convertisseur de surface',
  category: 'Conversions & pratique',
  icon: 'Square',
  accent: 'red',
  description: 'Mètres carrés, hectares, ares, pieds carrés, yards carrés et acres.',
  keywords: ['surface', 'aire', 'mètre carré', 'hectare', 'are', 'acre', 'pied carré', 'yard carré', 'conversion', 'terrain'],
  units: [
    { id: 'cm2', label: 'Centimètre carré (cm²)', symbol: 'cm²' },
    { id: 'm2', label: 'Mètre carré (m²)', symbol: 'm²' },
    { id: 'a', label: 'Are (a)', symbol: 'a' },
    { id: 'ha', label: 'Hectare (ha)', symbol: 'ha' },
    { id: 'km2', label: 'Kilomètre carré (km²)', symbol: 'km²' },
    { id: 'ft2', label: 'Pied carré (ft²)', symbol: 'ft²' },
    { id: 'yd2', label: 'Yard carré (yd²)', symbol: 'yd²' },
    { id: 'acre', label: 'Acre', symbol: 'acre' },
  ],
  defaultValue: 50,
  defaultFrom: 'm2',
  defaultTo: 'ft2',
  convert: (value, from, to) => {
    const factors = { cm2: 0.0001, m2: 1, a: 100, ha: 10000, km2: 1000000, ft2: 0.09290304, yd2: 0.83612736, acre: 4046.8564224 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 hectare = 10 000 m², 1 are = 100 m², 1 acre = 4 046,8564224 m².',
});

const pressure = converterTool({
  id: 'convertisseur-pression',
  title: 'Convertisseur de pression',
  category: 'Conversions & pratique',
  icon: 'Gauge',
  accent: 'blue',
  description: 'Pascals, bars, psi, atmosphères, millimètres de mercure et torrs.',
  keywords: ['pression', 'pascal', 'bar', 'psi', 'atmosphère', 'mmhg', 'torr', 'conversion', 'pneu'],
  units: [
    { id: 'pa', label: 'Pascal (Pa)', symbol: 'Pa' },
    { id: 'kpa', label: 'Kilopascal (kPa)', symbol: 'kPa' },
    { id: 'bar', label: 'Bar', symbol: 'bar' },
    { id: 'psi', label: 'PSI', symbol: 'psi' },
    { id: 'atm', label: 'Atmosphère (atm)', symbol: 'atm' },
    { id: 'mmhg', label: 'Millimètre de mercure (mmHg)', symbol: 'mmHg' },
    { id: 'torr', label: 'Torr', symbol: 'Torr' },
  ],
  defaultValue: 2.5,
  defaultFrom: 'bar',
  defaultTo: 'psi',
  convert: (value, from, to) => {
    const factors = { pa: 1, kpa: 1000, bar: 100000, psi: 6894.757293168, atm: 101325, mmhg: 133.322387415, torr: 133.322368421 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 bar = 100 000 Pa ; 1 atm = 101 325 Pa ; 1 psi ≈ 6 894,76 Pa.',
});

const power = converterTool({
  id: 'convertisseur-puissance',
  title: 'Convertisseur de puissance',
  category: 'Conversions & pratique',
  icon: 'Zap',
  accent: 'yellow',
  description: 'Watts, kilowatts, chevaux, horsepower et BTU par heure.',
  keywords: ['puissance', 'watt', 'kilowatt', 'cheval', 'chevaux', 'horsepower', 'btu', 'conversion', 'moteur'],
  units: [
    { id: 'w', label: 'Watt (W)', symbol: 'W' },
    { id: 'kw', label: 'Kilowatt (kW)', symbol: 'kW' },
    { id: 'mw', label: 'Mégawatt (MW)', symbol: 'MW' },
    { id: 'ch', label: 'Cheval vapeur (ch)', symbol: 'ch' },
    { id: 'hp', label: 'Horsepower (hp)', symbol: 'hp' },
    { id: 'btuh', label: 'BTU par heure', symbol: 'BTU/h' },
  ],
  defaultValue: 1,
  defaultFrom: 'kw',
  defaultTo: 'ch',
  convert: (value, from, to) => {
    const factors = { w: 1, kw: 1000, mw: 1000000, ch: 735.49875, hp: 745.699871582, btuh: 0.29307107017 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 cheval vapeur = 735,49875 W ; 1 hp = 745,699871582 W.',
});

const energy = converterTool({
  id: 'convertisseur-energie',
  title: 'Convertisseur d’énergie',
  category: 'Conversions & pratique',
  icon: 'BatteryCharging',
  accent: 'red',
  description: 'Joules, calories, wattheures, kilowattheures, BTU et tonnes équivalent pétrole.',
  keywords: ['énergie', 'energie', 'joule', 'calorie', 'wattheure', 'kwh', 'btu', 'tep', 'conversion', 'facture'],
  units: [
    { id: 'j', label: 'Joule (J)', symbol: 'J' },
    { id: 'kj', label: 'Kilojoule (kJ)', symbol: 'kJ' },
    { id: 'cal', label: 'Calorie (cal)', symbol: 'cal' },
    { id: 'kcal', label: 'Kilocalorie (kcal)', symbol: 'kcal' },
    { id: 'wh', label: 'Wattheure (Wh)', symbol: 'Wh' },
    { id: 'kwh', label: 'Kilowattheure (kWh)', symbol: 'kWh' },
    { id: 'btu', label: 'BTU', symbol: 'BTU' },
    { id: 'tep', label: 'Tonne équivalent pétrole (tep)', symbol: 'tep' },
  ],
  defaultValue: 1,
  defaultFrom: 'kwh',
  defaultTo: 'kcal',
  convert: (value, from, to) => {
    const factors = { j: 1, kj: 1000, cal: 4.184, kcal: 4184, wh: 3600, kwh: 3600000, btu: 1055.05585262, tep: 41868000000 };
    return (value * factors[from]) / factors[to];
  },
  note: '1 kWh = 3 600 000 J = 860,42 kcal. La tep est une unité d’énergie conventionnelle.',
});

const storage = converterTool({
  id: 'convertisseur-stockage',
  title: 'Convertisseur de stockage',
  category: 'Conversions & pratique',
  icon: 'HardDrive',
  accent: 'blue',
  description: 'Bits, octets, Ko, Mo, Go, To et unités binaires Kio, Mio, Gio, Tio.',
  keywords: ['stockage', 'octet', 'bit', 'ko', 'mo', 'go', 'to', 'kio', 'mio', 'gio', 'conversion', 'informatique'],
  units: [
    { id: 'bit', label: 'Bit', symbol: 'bit' },
    { id: 'o', label: 'Octet (o)', symbol: 'o' },
    { id: 'ko', label: 'Kilooctet décimal (Ko)', symbol: 'Ko' },
    { id: 'mo', label: 'Mégaoctet décimal (Mo)', symbol: 'Mo' },
    { id: 'go', label: 'Gigaoctet décimal (Go)', symbol: 'Go' },
    { id: 'to', label: 'Téraoctet décimal (To)', symbol: 'To' },
    { id: 'kio', label: 'Kibioctet binaire (Kio)', symbol: 'Kio' },
    { id: 'mio', label: 'Mébioctet binaire (Mio)', symbol: 'Mio' },
    { id: 'gio', label: 'Gibioctet binaire (Gio)', symbol: 'Gio' },
    { id: 'tio', label: 'Tébioctet binaire (Tio)', symbol: 'Tio' },
  ],
  defaultValue: 5,
  defaultFrom: 'go',
  defaultTo: 'mo',
  convert: (value, from, to) => {
    const factors = {
      bit: 0.125, o: 1, ko: 1000, mo: 1e6, go: 1e9, to: 1e12,
      kio: 1024, mio: 1024 ** 2, gio: 1024 ** 3, tio: 1024 ** 4,
    };
    return (value * factors[from]) / factors[to];
  },
  note: 'Unités décimales : 1 Ko = 1 000 octets. Unités binaires : 1 Kio = 1 024 octets.',
});

const time = converterTool({
  id: 'convertisseur-temps',
  title: 'Convertisseur de temps',
  category: 'Conversions & pratique',
  icon: 'Clock',
  accent: 'yellow',
  description: 'Secondes, minutes, heures, jours, semaines, mois moyens et années.',
  keywords: ['temps', 'durée', 'seconde', 'minute', 'heure', 'jour', 'semaine', 'mois', 'année', 'conversion'],
  units: [
    { id: 's', label: 'Seconde (s)', symbol: 's' },
    { id: 'min', label: 'Minute (min)', symbol: 'min' },
    { id: 'h', label: 'Heure (h)', symbol: 'h' },
    { id: 'j', label: 'Jour (24 h)', symbol: 'jour' },
    { id: 'sem', label: 'Semaine (7 j)', symbol: 'semaine' },
    { id: 'mois', label: 'Mois moyen (30,44 j)', symbol: 'mois' },
    { id: 'an', label: 'Année (365,25 j)', symbol: 'an' },
  ],
  defaultValue: 2,
  defaultFrom: 'h',
  defaultTo: 'min',
  convert: (value, from, to) => {
    const factors = { s: 1, min: 60, h: 3600, j: 86400, sem: 604800, mois: 2629800, an: 31557600 };
    return (value * factors[from]) / factors[to];
  },
  note: 'Le mois moyen vaut 30,4375 jours et l’année moyenne 365,25 jours.',
});

/* -------------------------------- Devises -------------------------------- */

const devises = {
  id: 'convertisseur-devises',
  title: 'Convertisseur de devises',
  category: 'Conversions & pratique',
  icon: 'Coins',
  accent: 'yellow',
  description: 'Convertissez 12 devises avec les taux de référence de la BCE, ou des taux de secours hors ligne.',
  keywords: ['devise', 'monnaie', 'euro', 'dollar', 'livre', 'yen', 'change', 'taux', 'conversion', 'voyage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="fx-amount">Montant</label>
            <div class="control"><input class="input" id="fx-amount" type="number" inputmode="decimal" value="100" min="0" step="any" /><span class="control__suffix">devise</span></div>
          </div>
          <div class="unit-row">
            <div class="field">
              <label for="fx-from">De</label>
              <div class="select-wrap"><select class="select" id="fx-from">${optionsHTML(CURRENCIES, 'EUR')}</select>${icon('ChevronDown')}</div>
            </div>
            <button type="button" class="swap-btn" id="fx-swap" aria-label="Inverser les devises" title="Inverser">${icon('ArrowLeftRight')}</button>
            <div class="field">
              <label for="fx-to">Vers</label>
              <div class="select-wrap"><select class="select" id="fx-to">${optionsHTML(CURRENCIES, 'USD')}</select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="fx-refresh">${icon('RefreshCw')}<span>Actualiser les taux</span></button>
          <p class="hint" id="fx-status">Taux de secours indicatifs. Cliquez sur « Actualiser les taux » pour interroger la BCE.</p>
          <div class="note">${icon('Info')}<p>Taux indicatifs fournis par Frankfurter / BCE. Votre banque applique ses propres frais et marge de change. Aucune donnée personnelle n’est envoyée.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" id="fx-label">100 EUR en USD</span>${copyButton('fx-copy')}</div>
          <div class="result-value" id="fx-result">108,00 $</div>
          <p class="result-sub" id="fx-sub">Taux de secours · 1 EUR = 1,08 USD</p>
          <div class="breakdown" id="fx-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const amountInput = $('fx-amount');
    const fromSelect = $('fx-from');
    const toSelect = $('fx-to');
    const copyBtn = $('fx-copy');
    let rates = { ...FALLBACK_RATES };
    let rateDate = '';
    let source = 'Taux de secours';
    let copyValue = '';

    function refresh() {
      const amount = num(amountInput.value);
      const from = fromSelect.value;
      const to = toSelect.value;
      const fromRate = rates[from];
      const toRate = rates[to];
      const valid = Number.isFinite(amount) && amount >= 0 && fromRate > 0 && toRate > 0;
      if (!valid) {
        $('fx-result').textContent = '—';
        $('fx-sub').textContent = 'Entrez un montant valide.';
        $('fx-breakdown').innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      const converted = amount * (toRate / fromRate);
      const unitRate = toRate / fromRate;
      $('fx-label').textContent = `${fmtFlex(amount, 2)} ${from} en ${to}`;
      $('fx-result').textContent = moneyIn(converted, to);
      $('fx-sub').textContent = `${source}${rateDate ? ` · ${rateDate}` : ''} · 1 ${from} = ${fmtFlex(unitRate, 4)} ${to}`;
      $('fx-breakdown').innerHTML = breakdownRows([
        ['Montant de départ', moneyIn(amount, from)],
        ['Taux appliqué', `1 ${from} = ${fmtFlex(unitRate, 4)} ${to}`],
        ['Frais bancaires', 'non inclus'],
        ['Montant converti', moneyIn(converted, to), true],
      ]);
      copyValue = `${fmtFlex(amount, 2)} ${from} = ${moneyIn(converted, to)} (1 ${from} = ${fmtFlex(unitRate, 4)} ${to}, ${source.toLowerCase()}${rateDate ? `, ${rateDate}` : ''})`;
      copyBtn.disabled = false;
    }

    async function loadRates() {
      const button = $('fx-refresh');
      button.disabled = true;
      $('fx-status').textContent = 'Récupération des taux de la BCE…';
      try {
        const response = await fetch('https://api.frankfurter.dev/v1/latest?base=EUR');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!data?.rates) throw new Error('Réponse inattendue');
        rates = { EUR: 1, ...data.rates };
        rateDate = data.date ? `taux du ${formatFrenchDate(data.date)}` : '';
        source = 'Taux BCE';
        $('fx-status').textContent = `Taux BCE chargés${rateDate ? ` (${rateDate})` : ''}.`;
        showToast('Taux de change actualisés');
      } catch (error) {
        rates = { ...FALLBACK_RATES };
        rateDate = '';
        source = 'Taux de secours';
        $('fx-status').textContent = 'Connexion impossible : taux de secours indicatifs utilisés.';
        showToast('Taux BCE indisponibles, taux de secours utilisés');
      } finally {
        button.disabled = false;
        refresh();
      }
    }

    [amountInput, fromSelect, toSelect].forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    $('fx-swap').addEventListener('click', () => {
      const oldFrom = fromSelect.value;
      fromSelect.value = toSelect.value;
      toSelect.value = oldFrom;
      refresh();
    });
    $('fx-refresh').addEventListener('click', loadRates);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ------------------------------- Horloges -------------------------------- */

const WORLD_CITIES = [
  { city: 'Paris', zone: 'Europe/Paris' },
  { city: 'Londres', zone: 'Europe/London' },
  { city: 'New York', zone: 'America/New_York' },
  { city: 'Los Angeles', zone: 'America/Los_Angeles' },
  { city: 'São Paulo', zone: 'America/Sao_Paulo' },
  { city: 'Tokyo', zone: 'Asia/Tokyo' },
  { city: 'Shanghai', zone: 'Asia/Shanghai' },
  { city: 'Dubaï', zone: 'Asia/Dubai' },
  { city: 'Sydney', zone: 'Australia/Sydney' },
  { city: 'Le Cap', zone: 'Africa/Johannesburg' },
  { city: 'Moscou', zone: 'Europe/Moscow' },
  { city: 'Mexico', zone: 'America/Mexico_City' },
];

const horloge = {
  id: 'horloge-mondiale',
  title: 'Horloge mondiale',
  category: 'Conversions & pratique',
  icon: 'Globe2',
  accent: 'blue',
  description: 'L’heure qu’il est à Paris, Tokyo, New York et ailleurs, mise à jour chaque seconde.',
  keywords: ['horloge', 'heure', 'monde', 'fuseau', 'timezone', 'international', 'voyage', 'décalage'],
  render() {
    return `
      <div class="tool-form">
        <div class="world-clocks" id="world-clocks" aria-live="off"></div>
        <div class="note">${icon('Info')}<p>Les heures suivent les fuseaux horaires de chaque ville, y compris l’heure d’été. Votre appareil fournit l’heure de référence.</p></div>
      </div>`;
  },
  init(root) {
    const mount = root.querySelector('#world-clocks');
    const formatters = new Map();
    const getFormatter = (zone) => {
      if (!formatters.has(zone)) {
        formatters.set(zone, new Intl.DateTimeFormat('fr-FR', {
          timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        }));
      }
      return formatters.get(zone);
    };
    const dateFormatters = new Map();
    const getDateFormatter = (zone) => {
      if (!dateFormatters.has(zone)) {
        dateFormatters.set(zone, new Intl.DateTimeFormat('fr-FR', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }));
      }
      return dateFormatters.get(zone);
    };

    function paint() {
      const now = new Date();
      mount.innerHTML = WORLD_CITIES.map(({ city, zone }) => {
        const time = getFormatter(zone).format(now);
        const date = getDateFormatter(zone).format(now);
        return `<article class="world-clock"><span class="world-clock__city">${escapeHtml(city)}</span><strong class="world-clock__time">${time}</strong><small>${escapeHtml(date)}</small></article>`;
      }).join('');
    }

    paint();
    const interval = setInterval(paint, 1000);
    return () => clearInterval(interval);
  },
};

/* ------------------------------- Calendrier ------------------------------ */

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];

function monthGrid(year, monthIndex) {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < offset; i += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) cells.push(day);
  return cells;
}

const calendrier = {
  id: 'calendrier-perpetuel',
  title: 'Calendrier perpétuel',
  category: 'Conversions & pratique',
  icon: 'CalendarRange',
  accent: 'red',
  description: 'Affichez le calendrier de n’importe quelle année, de 1900 à 2100.',
  keywords: ['calendrier', 'année', 'mois', 'date', 'perpetuel', 'perpetuel', 'planning'],
  render() {
    return `
      <div class="tool-form">
        <div class="calendar-toolbar">
          <button type="button" class="btn btn--ghost btn--sm" id="cal-prev" aria-label="Année précédente">${icon('ChevronLeft')}</button>
          <div class="field calendar-year-field"><label for="cal-year">Année</label><input class="input" id="cal-year" type="number" inputmode="numeric" min="1900" max="2100" step="1" value="${new Date().getFullYear()}" /></div>
          <button type="button" class="btn btn--ghost btn--sm" id="cal-next" aria-label="Année suivante">${icon('ChevronRight')}</button>
          <button type="button" class="btn btn--yellow btn--sm" id="cal-today">Aujourd’hui</button>
        </div>
        <div class="calendar-year" id="calendar-year"></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const yearInput = $('cal-year');
    const mount = $('calendar-year');
    const today = new Date();

    function paint() {
      let year = Math.trunc(num(yearInput.value));
      if (!Number.isFinite(year)) year = today.getFullYear();
      year = Math.min(2100, Math.max(1900, year));
      yearInput.value = String(year);
      mount.innerHTML = MONTHS.map((name, monthIndex) => {
        const cells = monthGrid(year, monthIndex);
        return `<section class="mini-calendar" aria-label="${name} ${year}">
          <h3>${name} <span>${year}</span></h3>
          <div class="mini-calendar__weekdays" aria-hidden="true">${WEEKDAYS.map((d) => `<span>${d}</span>`).join('')}</div>
          <div class="mini-calendar__grid">
            ${cells.map((day) => {
              if (!day) return '<span class="mini-calendar__day is-empty"></span>';
              const isToday = year === today.getFullYear() && monthIndex === today.getMonth() && day === today.getDate();
              return `<span class="mini-calendar__day${isToday ? ' is-today' : ''}"${isToday ? ' aria-current="date"' : ''}>${day}</span>`;
            }).join('')}
          </div>
        </section>`;
      }).join('');
    }

    $('cal-prev').addEventListener('click', () => { yearInput.value = String(Number(yearInput.value) - 1); paint(); });
    $('cal-next').addEventListener('click', () => { yearInput.value = String(Number(yearInput.value) + 1); paint(); });
    $('cal-today').addEventListener('click', () => { yearInput.value = String(today.getFullYear()); paint(); });
    yearInput.addEventListener('input', paint);
    paint();
  },
};

/* ------------------------------- Dates utiles ---------------------------- */

function countSaturdays(startISO, endISO) {
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (!start || !end || end < start) return 0;
  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    if (cursor.getUTCDay() === 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

const joursOuvres = calcTool({
  id: 'jours-ouvres',
  title: 'Jours ouvrés entre deux dates',
  category: 'Conversions & pratique',
  icon: 'Briefcase',
  accent: 'blue',
  description: 'Comptez les jours travaillés entre deux dates, avec ou sans les samedis.',
  keywords: ['jours ouvrés', 'jours ouvres', 'travail', 'semaine', 'week-end', 'date', 'délai', 'calcul'],
  fields: [
    { id: 'start', label: 'Date de début', type: 'date', default: todayISO() },
    { id: 'end', label: 'Date de fin', type: 'date', default: todayISO() },
    { id: 'saturday', label: 'Compter les samedis comme travaillés', type: 'checkbox', default: false, wide: true },
  ],
  compute(values) {
    const days = daysBetween(values.start, values.end);
    if (days === null || days < 0) return null;
    const weekdays = weekdaysBetween(values.start, values.end);
    const saturdays = values.saturday ? countSaturdays(values.start, values.end) : 0;
    const total = weekdays + saturdays;
    return {
      label: 'Jours ouvrés',
      value: `${fmtFlex(total, 0)} jour${total > 1 ? 's' : ''}`,
      sub: `Du ${formatFrenchDate(values.start)} au ${formatFrenchDate(values.end)}`,
      rows: [
        ['Jours calendaires', `${fmtFlex(days, 0)} jours`],
        ['Lundi à vendredi', `${fmtFlex(weekdays, 0)} jours`],
        ['Samedis comptés', `${fmtFlex(saturdays, 0)} jours`],
        ['Total travaillé', `${fmtFlex(total, 0)} jours`, true],
      ],
      copy: `${fmtFlex(total, 0)} jours ouvrés du ${formatFrenchDate(values.start)} au ${formatFrenchDate(values.end)}${values.saturday ? ' (samedis inclus)' : ''}.`,
    };
  },
  emptyText: 'Choisissez une date de fin postérieure à la date de début.',
  note: 'Les jours fériés ne sont pas déduits automatiquement. Utilisez l’outil « Jours fériés » pour les vérifier.',
});

function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(date, days) {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

const joursFeries = calcTool({
  id: 'jours-feries',
  title: 'Jours fériés en France',
  category: 'Conversions & pratique',
  icon: 'CalendarCheck',
  accent: 'red',
  description: 'Les onze jours fériés de l’année en France métropolitaine, Pâques comprise.',
  keywords: ['jours fériés', 'jours feries', 'férié', 'fete', 'pâques', 'ascension', 'pentecôte', 'calendrier', 'travail'],
  fields: [{ id: 'year', label: 'Année', type: 'number', default: new Date().getFullYear(), min: 1900, max: 2100, step: 1, integer: true }],
  compute(values) {
    const year = Math.trunc(values.year);
    if (!Number.isFinite(year) || year < 1900 || year > 2100) return null;
    const easter = easterSunday(year);
    const list = [
      ['Jour de l’an', new Date(Date.UTC(year, 0, 1))],
      ['Lundi de Pâques', addDays(easter, 1)],
      ['Fête du Travail', new Date(Date.UTC(year, 4, 1))],
      ['Victoire 1945', new Date(Date.UTC(year, 4, 8))],
      ['Ascension', addDays(easter, 39)],
      ['Lundi de Pentecôte', addDays(easter, 50)],
      ['Fête nationale', new Date(Date.UTC(year, 6, 14))],
      ['Assomption', new Date(Date.UTC(year, 7, 15))],
      ['Toussaint', new Date(Date.UTC(year, 10, 1))],
      ['Armistice 1918', new Date(Date.UTC(year, 10, 11))],
      ['Noël', new Date(Date.UTC(year, 11, 25))],
    ];
    return {
      label: `Jours fériés ${year}`,
      value: `${list.length} jours`,
      sub: 'France métropolitaine',
      rows: list.map(([name, date]) => [name, formatFrenchDate(`${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`, { weekday: true })]),
      copy: list.map(([name, date]) => `${name} : ${formatFrenchDate(`${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`)}`).join('\n'),
    };
  },
  note: 'Liste légale française métropole. Les collectivités d’outre-mer et l’Alsace-Moselle ont des jours supplémentaires.',
});

const semaines = calcTool({
  id: 'semaines-entre-dates',
  title: 'Semaines entre deux dates',
  category: 'Conversions & pratique',
  icon: 'CalendarRange',
  accent: 'yellow',
  description: 'Combien de semaines complètes et de jours restants entre deux dates ?',
  keywords: ['semaines', 'dates', 'entre', 'durée', 'jours', 'calcul', 'grossesse', 'projet'],
  fields: [
    { id: 'start', label: 'Date de début', type: 'date', default: todayISO() },
    { id: 'end', label: 'Date de fin', type: 'date', default: todayISO() },
  ],
  compute(values) {
    const days = daysBetween(values.start, values.end);
    if (days === null || days < 0) return null;
    const weeks = Math.floor(days / 7);
    const rest = days % 7;
    return {
      label: 'Durée',
      value: `${fmtFlex(weeks, 0)} semaine${weeks > 1 ? 's' : ''}${rest ? ` et ${rest} jour${rest > 1 ? 's' : ''}` : ''}`,
      sub: `Du ${formatFrenchDate(values.start)} au ${formatFrenchDate(values.end)}`,
      rows: [
        ['Jours calendaires', `${fmtFlex(days, 0)} jours`],
        ['Semaines complètes', `${fmtFlex(weeks, 0)}`],
        ['Jours restants', `${fmtFlex(rest, 0)}`],
        ['Total en semaines', `${fmtFlex(days / 7, 2)}`, true],
      ],
      copy: `${fmtFlex(days, 0)} jours, soit ${fmtFlex(weeks, 0)} semaines et ${fmtFlex(rest, 0)} jour${rest > 1 ? 's' : ''}.`,
    };
  },
  emptyText: 'Choisissez une date de fin postérieure à la date de début.',
});

/* ------------------------------ Soleil & villes -------------------------- */

const SUN_CITIES = [
  { id: 'paris', label: 'Paris', lat: 48.8566, lon: 2.3522, zone: 'Europe/Paris' },
  { id: 'marseille', label: 'Marseille', lat: 43.2965, lon: 5.3698, zone: 'Europe/Paris' },
  { id: 'lyon', label: 'Lyon', lat: 45.764, lon: 4.8357, zone: 'Europe/Paris' },
  { id: 'bordeaux', label: 'Bordeaux', lat: 44.8378, lon: -0.5792, zone: 'Europe/Paris' },
  { id: 'lille', label: 'Lille', lat: 50.6292, lon: 3.0573, zone: 'Europe/Paris' },
  { id: 'londres', label: 'Londres', lat: 51.5074, lon: -0.1278, zone: 'Europe/London' },
  { id: 'new-york', label: 'New York', lat: 40.7128, lon: -74.006, zone: 'America/New_York' },
  { id: 'tokyo', label: 'Tokyo', lat: 35.6762, lon: 139.6503, zone: 'Asia/Tokyo' },
  { id: 'sydney', label: 'Sydney', lat: -33.8688, lon: 151.2093, zone: 'Australia/Sydney' },
  { id: 'reykjavik', label: 'Reykjavik', lat: 64.1466, lon: -21.9426, zone: 'Atlantic/Reykjavik' },
];

function solarTimes(dateISO, lat, lon, zone) {
  const date = parseISODate(dateISO);
  if (!date) return null;
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - start) / 86400000);
  const rad = Math.PI / 180;
  const decl = 23.44 * rad * Math.sin(2 * Math.PI * (284 + dayOfYear) / 365);
  const latRad = lat * rad;
  const cosH = Math.cos(90.833 * rad) / (Math.cos(latRad) * Math.cos(decl)) - Math.tan(latRad) * Math.tan(decl);
  if (cosH > 1) return { polar: 'night' };
  if (cosH < -1) return { polar: 'day' };
  const hourAngle = Math.acos(cosH) / rad;
  const b = (2 * Math.PI * (dayOfYear - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const solarNoonUTC = 720 - 4 * lon - eot;
  const sunriseUTC = solarNoonUTC - 4 * hourAngle;
  const sunsetUTC = solarNoonUTC + 4 * hourAngle;
  const base = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const offset = getTimeZoneOffsetMinutes(new Date(base + 12 * 3600000), zone);
  const toLocal = (minutes) => {
    const total = Math.round(minutes + offset);
    const normalized = ((total % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(normalized / 60))}:${pad2(normalized % 60)}`;
  };
  return {
    sunrise: toLocal(sunriseUTC),
    sunset: toLocal(sunsetUTC),
    noon: toLocal(solarNoonUTC),
    dayMinutes: Math.round(2 * hourAngle * 4),
  };
}

const soleil = {
  id: 'lever-coucher-soleil',
  title: 'Lever et coucher du soleil',
  category: 'Conversions & pratique',
  icon: 'Sunrise',
  accent: 'yellow',
  description: 'Les heures de lever, de coucher et la durée du jour pour une ville et une date.',
  keywords: ['soleil', 'lever', 'coucher', 'aube', 'crépuscule', 'jour', 'nuit', 'heure', 'astronomie'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="sun-city">Ville</label>
            <div class="select-wrap"><select class="select" id="sun-city">${optionsHTML(SUN_CITIES, 'paris')}</select>${icon('ChevronDown')}</div>
          </div>
          <div class="field">
            <label for="sun-date">Date</label>
            <input class="input" id="sun-date" type="date" value="${todayISO()}" />
          </div>
          <div class="note">${icon('Info')}<p>Calcul astronomique local (algorithme NOAA simplifié). Les heures sont arrondies à la minute et peuvent varier de quelques minutes selon l’altitude et l’horizon.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Durée du jour</span>${copyButton('sun-copy')}</div>
          <div class="result-value" id="sun-result">—</div>
          <p class="result-sub" id="sun-sub"></p>
          <div class="breakdown" id="sun-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const citySelect = $('sun-city');
    const dateInput = $('sun-date');
    const copyBtn = $('sun-copy');
    let copyValue = '';

    function refresh() {
      const city = SUN_CITIES.find((c) => c.id === citySelect.value);
      const result = solarTimes(dateInput.value, city.lat, city.lon, city.zone);
      if (!result) {
        $('sun-result').textContent = '—';
        $('sun-sub').textContent = 'Choisissez une date valide.';
        $('sun-breakdown').innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      if (result.polar) {
        $('sun-result').textContent = result.polar === 'day' ? 'Soleil de minuit' : 'Nuit polaire';
        $('sun-sub').textContent = `${city.label} · ${formatFrenchDate(dateInput.value)}`;
        $('sun-breakdown').innerHTML = breakdownRows([['Lever', '—'], ['Coucher', '—'], ['Durée du jour', result.polar === 'day' ? '24 h' : '0 h', true]]);
        copyValue = `${city.label}, ${formatFrenchDate(dateInput.value)} : ${result.polar === 'day' ? 'soleil de minuit' : 'nuit polaire'}.`;
        copyBtn.disabled = false;
        return;
      }
      const hours = Math.floor(result.dayMinutes / 60);
      const minutes = result.dayMinutes % 60;
      $('sun-result').textContent = `${hours} h ${pad2(minutes)}`;
      $('sun-sub').textContent = `${city.label} · ${formatFrenchDate(dateInput.value, { weekday: true })}`;
      $('sun-breakdown').innerHTML = breakdownRows([
        ['Lever du soleil', result.sunrise],
        ['Midi solaire', result.noon],
        ['Coucher du soleil', result.sunset],
        ['Durée du jour', `${hours} h ${pad2(minutes)}`, true],
      ]);
      copyValue = `${city.label}, ${formatFrenchDate(dateInput.value)} : lever ${result.sunrise}, coucher ${result.sunset}, durée ${hours} h ${pad2(minutes)}.`;
      copyBtn.disabled = false;
    }

    citySelect.addEventListener('change', refresh);
    dateInput.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

const CITY_DISTANCES = [
  { id: 'paris', label: 'Paris', lat: 48.8566, lon: 2.3522 },
  { id: 'marseille', label: 'Marseille', lat: 43.2965, lon: 5.3698 },
  { id: 'lyon', label: 'Lyon', lat: 45.764, lon: 4.8357 },
  { id: 'toulouse', label: 'Toulouse', lat: 43.6047, lon: 1.4442 },
  { id: 'nice', label: 'Nice', lat: 43.7102, lon: 7.262 },
  { id: 'nantes', label: 'Nantes', lat: 47.2184, lon: -1.5536 },
  { id: 'strasbourg', label: 'Strasbourg', lat: 48.5734, lon: 7.7521 },
  { id: 'bordeaux', label: 'Bordeaux', lat: 44.8378, lon: -0.5792 },
  { id: 'lille', label: 'Lille', lat: 50.6292, lon: 3.0573 },
  { id: 'rennes', label: 'Rennes', lat: 48.1173, lon: -1.6778 },
  { id: 'montpellier', label: 'Montpellier', lat: 43.6108, lon: 3.8767 },
  { id: 'grenoble', label: 'Grenoble', lat: 45.1885, lon: 5.7245 },
  { id: 'bruxelles', label: 'Bruxelles', lat: 50.8503, lon: 4.3517 },
  { id: 'geneve', label: 'Genève', lat: 46.2044, lon: 6.1432 },
  { id: 'londres', label: 'Londres', lat: 51.5074, lon: -0.1278 },
  { id: 'madrid', label: 'Madrid', lat: 40.4168, lon: -3.7038 },
  { id: 'barcelone', label: 'Barcelone', lat: 41.3874, lon: 2.1686 },
  { id: 'rome', label: 'Rome', lat: 41.9028, lon: 12.4964 },
  { id: 'berlin', label: 'Berlin', lat: 52.52, lon: 13.405 },
  { id: 'amsterdam', label: 'Amsterdam', lat: 52.3676, lon: 4.9041 },
  { id: 'lisbonne', label: 'Lisbonne', lat: 38.7223, lon: -9.1393 },
  { id: 'vienne', label: 'Vienne', lat: 48.2082, lon: 16.3738 },
  { id: 'new-york', label: 'New York', lat: 40.7128, lon: -74.006 },
  { id: 'los-angeles', label: 'Los Angeles', lat: 34.0522, lon: -118.2437 },
  { id: 'montreal', label: 'Montréal', lat: 45.5017, lon: -73.5673 },
  { id: 'tokyo', label: 'Tokyo', lat: 35.6762, lon: 139.6503 },
  { id: 'dubai', label: 'Dubaï', lat: 25.2048, lon: 55.2708 },
  { id: 'sydney', label: 'Sydney', lat: -33.8688, lon: 151.2093 },
  { id: 'rio', label: 'Rio de Janeiro', lat: -22.9068, lon: -43.1729 },
  { id: 'le-cap', label: 'Le Cap', lat: -33.9249, lon: 18.4241 },
  { id: 'istanbul', label: 'Istanbul', lat: 41.0082, lon: 28.9784 },
  { id: 'athènes', label: 'Athènes', lat: 37.9838, lon: 23.7275 },
];

function haversine(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const villes = calcTool({
  id: 'distance-entre-villes',
  title: 'Distance entre deux villes',
  category: 'Conversions & pratique',
  icon: 'MapPin',
  accent: 'red',
  description: 'La distance à vol d’oiseau entre 32 villes, avec une estimation de trajet.',
  keywords: ['distance', 'villes', 'trajet', 'vol d’oiseau', 'kilomètres', 'miles', 'voyage', 'route', 'paris'],
  fields: [
    { id: 'from', label: 'Ville de départ', type: 'select', options: CITY_DISTANCES.map((c) => ({ value: c.id, label: c.label })), default: 'paris' },
    { id: 'to', label: 'Ville d’arrivée', type: 'select', options: CITY_DISTANCES.map((c) => ({ value: c.id, label: c.label })), default: 'marseille' },
  ],
  compute(values) {
    const a = CITY_DISTANCES.find((c) => c.id === values.from);
    const b = CITY_DISTANCES.find((c) => c.id === values.to);
    if (!a || !b) return null;
    if (a.id === b.id) {
      return { label: 'Distance', value: '0 km', sub: 'Vous avez choisi la même ville.', rows: [['Distance à vol d’oiseau', '0 km', true]], copy: 'Distance : 0 km.' };
    }
    const km = haversine(a, b);
    const carHours = km / 80;
    const planeHours = km / 800 + 0.5;
    const duration = (hours) => `${Math.floor(hours)} h ${pad2(Math.round((hours % 1) * 60))}`;
    return {
      label: `${a.label} → ${b.label}`,
      value: `${fmtFlex(km, 0)} km`,
      sub: `À vol d’oiseau · ${fmtFlex(km * 0.621371, 0)} miles`,
      rows: [
        ['Distance à vol d’oiseau', `${fmtFlex(km, 0)} km`],
        ['En voiture (estimation 80 km/h)', duration(carHours)],
        ['En avion (vol + 30 min)', duration(planeHours)],
        ['Distance en miles', `${fmtFlex(km * 0.621371, 0)} mi`, true],
      ],
      copy: `${a.label} → ${b.label} : ${fmtFlex(km, 0)} km à vol d’oiseau (environ ${duration(carHours)} en voiture).`,
    };
  },
  note: 'Distance à vol d’oiseau calculée avec la formule de haversine. Les trajets routiers réels sont plus longs.',
});

/* ------------------------------- Météo ----------------------------------- */

const WEATHER_CODES = {
  0: 'Ciel dégagé', 1: 'Plutôt dégagé', 2: 'Partiellement nuageux', 3: 'Couvert',
  45: 'Brouillard', 48: 'Brouillard givrant', 51: 'Bruine légère', 53: 'Bruine', 55: 'Bruine forte',
  56: 'Bruine verglaçante', 57: 'Bruine verglaçante forte', 61: 'Pluie légère', 63: 'Pluie', 65: 'Pluie forte',
  66: 'Pluie verglaçante', 67: 'Pluie verglaçante forte', 71: 'Neige légère', 73: 'Neige', 75: 'Neige forte',
  77: 'Grains de neige', 80: 'Averses légères', 81: 'Averses', 82: 'Averses fortes', 85: 'Averses de neige',
  86: 'Averses de neige fortes', 95: 'Orage', 96: 'Orage avec grêle', 99: 'Orage avec grêle forte',
};

const weatherIcon = (code) => {
  if (code === 0 || code === 1) return '☀️';
  if (code === 2) return '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 51 && code <= 67) return '🌧️';
  if (code >= 71 && code <= 86) return '🌨️';
  if (code >= 95) return '⛈️';
  return '🌤️';
};

async function geocodeCity(name) {
  const query = String(name || '').trim();
  if (!query) throw new Error('Indiquez une ville.');
  const place = await geocodePlace(query);
  if (!place) throw new Error(`Ville « ${query} » introuvable.`);
  return place;
}

const meteo = {
  id: 'meteo',
  title: 'Météo et prévisions',
  category: 'Conversions & pratique',
  icon: 'CloudSun',
  accent: 'blue',
  description: 'La météo actuelle et les prochains jours pour une ville, via le service météo de Boussole.',
  keywords: ['météo', 'meteo', 'prévisions', 'previsions', 'temps', 'pluie', 'température', 'vent', 'ville', 'soleil'],
  render() {
    return `
      <div class="tool-form">
        <div class="weather-search">
          <div class="field"><label for="weather-city">Ville</label><input class="input" id="weather-city" type="text" value="Paris" placeholder="Ex. : Lyon, Montréal…" /></div>
          <button type="button" class="btn btn--ink" id="weather-go">${icon('Search')}<span>Voir la météo</span></button>
        </div>
        <p class="hint">La ville est envoyée au service météo de Boussole (relais serveur), qui interroge le fournisseur configuré : WeatherAPI.com ou OpenWeatherMap si une clé API météo est enregistrée, sinon Open-Meteo. Aucune autre donnée n’est transmise.</p>
        <div id="weather-result" class="weather-result" aria-live="polite">
          <p class="tracker-empty">Entrez une ville puis lancez la recherche.</p>
        </div>
        <div class="note">${icon('Info')}<p>Prévisions indicatives. Les données proviennent du service météo de Boussole et peuvent différer des alertes officielles.</p></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const cityInput = $('weather-city');
    const button = $('weather-go');
    const result = $('weather-result');

    async function load() {
      button.disabled = true;
      result.innerHTML = '<p class="tracker-empty">Chargement de la météo…</p>';
      try {
        const place = await geocodeCity(cityInput.value);
        const data = await fetchForecast({ latitude: place.latitude, longitude: place.longitude, days: 6 });
        const current = data.current;
        const daily = data.daily;
        const dayCount = (daily?.time || []).slice(0, 6).length;
        const sourceLabel = data.source || weatherSourceLabel(data.provider);
        const days = (daily?.time || []).slice(0, 6).map((iso, index) => {
          const date = new Date(`${iso}T12:00:00`);
          return `<article class="weather-day">
            <strong>${date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</strong>
            <span class="weather-day__icon" aria-hidden="true">${weatherIcon(daily.weather_code[index])}</span>
            <span>${Math.round(daily.temperature_2m_max[index])}° / ${Math.round(daily.temperature_2m_min[index])}°</span>
            <small>${escapeHtml(WEATHER_CODES[daily.weather_code[index]] || 'Variable')} · ${daily.precipitation_probability_max[index] ?? 0} % pluie</small>
          </article>`;
        }).join('');
        result.innerHTML = `
          <div class="weather-current">
            <div>
              <p class="kicker">${escapeHtml(place.name)}${place.country ? ` · ${escapeHtml(place.country)}` : ''}</p>
              <p class="weather-current__temp">${Math.round(current.temperature_2m)}°C</p>
              <p class="weather-current__label">${weatherIcon(current.weather_code)} ${escapeHtml(WEATHER_CODES[current.weather_code] || 'Conditions variables')}</p>
            </div>
            <div class="weather-current__meta">
              <span>Ressenti <strong>${Math.round(current.apparent_temperature)}°C</strong></span>
              <span>Vent <strong>${Math.round(current.wind_speed_10m)} km/h</strong></span>
              <span>Pluie <strong>${fmtFlex(current.precipitation, 1)} mm</strong></span>
            </div>
          </div>
          <div class="weather-days">${days}</div>
          <p class="hint">Source : ${escapeHtml(sourceLabel)}${dayCount && dayCount < 6 ? ` · ${dayCount} jours de prévisions disponibles avec ce fournisseur` : ''}.</p>`;
      } catch (error) {
        result.innerHTML = `<p class="tracker-empty">${escapeHtml(error?.message || 'Météo indisponible. Vérifiez votre connexion.')}</p>`;
      } finally {
        button.disabled = false;
      }
    }

    button.addEventListener('click', load);
    cityInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        load();
      }
    });
  },
};

const uv = {
  id: 'indice-uv',
  title: 'Indice UV du jour',
  category: 'Conversions & pratique',
  icon: 'Sun',
  accent: 'yellow',
  description: 'L’indice UV maximal prévu aujourd’hui et les bons réflexes pour se protéger.',
  keywords: ['uv', 'indice', 'soleil', 'protection', 'crème', 'creme', 'peau', 'météo', 'santé'],
  render() {
    return `
      <div class="tool-form">
        <div class="weather-search">
          <div class="field"><label for="uv-city">Ville</label><input class="input" id="uv-city" type="text" value="Paris" placeholder="Ex. : Nice…" /></div>
          <button type="button" class="btn btn--ink" id="uv-go">${icon('Search')}<span>Calculer l’indice UV</span></button>
        </div>
        <p class="hint">La ville est envoyée au service météo de Boussole pour récupérer l’indice UV prévu (Open-Meteo).</p>
        <div id="uv-result" class="uv-result" aria-live="polite"><p class="tracker-empty">Entrez une ville puis lancez la recherche.</p></div>
        <div class="note">${icon('Info')}<p>L’indice UV dépend de l’altitude, de la couverture nuageuse et de l’heure. Protégez-vous même par temps voilé.</p></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const button = $('uv-go');
    const input = $('uv-city');
    const result = $('uv-result');

    async function load() {
      button.disabled = true;
      result.innerHTML = '<p class="tracker-empty">Calcul de l’indice UV…</p>';
      try {
        const place = await geocodeCity(input.value);
        const value = await fetchUvIndex({ latitude: place.latitude, longitude: place.longitude });
        if (value === null) throw new Error('Indice UV indisponible pour cette ville.');
        const level = value < 3 ? ['Faible', 'blue'] : value < 6 ? ['Modéré', 'yellow'] : value < 8 ? ['Élevé', 'red'] : value < 11 ? ['Très élevé', 'red'] : ['Extrême', 'red'];
        const advice = value < 3
          ? 'Aucune protection particulière n’est nécessaire pour la plupart des personnes.'
          : value < 6
            ? 'Privilégiez l’ombre vers midi et appliquez une protection solaire.'
            : value < 8
              ? 'Évitez le soleil entre 12 h et 16 h. Chapeau, lunettes et crème SPF 30+ recommandés.'
              : 'Protection maximale : évitez l’exposition au soleil aux heures centrales.';
        result.innerHTML = `
          <div class="uv-card">
            <span class="uv-card__value">${fmtFlex(value, 1)}</span>
            <div><span class="status-pill status-pill--${level[1]}">${level[0]}</span><p>${escapeHtml(place.name)} · maximum prévu aujourd’hui</p></div>
          </div>
          <p class="uv-advice">${escapeHtml(advice)}</p>`;
      } catch (error) {
        result.innerHTML = `<p class="tracker-empty">${escapeHtml(error?.message || 'Indice UV indisponible.')}</p>`;
      } finally {
        button.disabled = false;
      }
    }

    button.addEventListener('click', load);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        load();
      }
    });
  },
};

const air = {
  id: 'qualite-air',
  title: 'Qualité de l’air',
  category: 'Conversions & pratique',
  icon: 'Wind',
  accent: 'red',
  description: 'L’indice européen de qualité de l’air et les polluants principaux de votre ville.',
  keywords: ['qualité air', 'qualite air', 'pollution', 'aqi', 'pm2.5', 'pm10', 'ozone', 'santé', 'ville'],
  render() {
    return `
      <div class="tool-form">
        <div class="weather-search">
          <div class="field"><label for="air-city">Ville</label><input class="input" id="air-city" type="text" value="Paris" placeholder="Ex. : Lille…" /></div>
          <button type="button" class="btn btn--ink" id="air-go">${icon('Search')}<span>Voir la qualité de l’air</span></button>
        </div>
        <p class="hint">La ville est envoyée au service météo de Boussole pour récupérer les mesures de qualité de l’air (Open-Meteo).</p>
        <div id="air-result" class="air-result" aria-live="polite"><p class="tracker-empty">Entrez une ville puis lancez la recherche.</p></div>
        <div class="note">${icon('Info')}<p>Indice européen indicatif. En cas de pic de pollution, suivez les recommandations des autorités locales.</p></div>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const button = $('air-go');
    const input = $('air-city');
    const result = $('air-result');

    async function load() {
      button.disabled = true;
      result.innerHTML = '<p class="tracker-empty">Chargement des mesures…</p>';
      try {
        const place = await geocodeCity(input.value);
        const data = await fetchAirQuality({ latitude: place.latitude, longitude: place.longitude });
        const current = data.current;
        const aqi = Number(current.european_aqi);
        const level = aqi <= 20 ? ['Bon', 'blue'] : aqi <= 40 ? ['Moyen', 'yellow'] : aqi <= 60 ? ['Mauvais', 'red'] : aqi <= 80 ? ['Très mauvais', 'red'] : ['Extrêmement mauvais', 'red'];
        result.innerHTML = `
          <div class="air-card">
            <span class="air-card__value">${fmtFlex(aqi, 0)}</span>
            <div><span class="status-pill status-pill--${level[1]}">${level[0]}</span><p>Indice européen · ${escapeHtml(place.name)}</p></div>
          </div>
          <div class="breakdown">
            ${breakdownRows([
              ['PM2,5', `${fmtFlex(current.pm2_5, 1)} µg/m³`],
              ['PM10', `${fmtFlex(current.pm10, 1)} µg/m³`],
              ['Ozone', `${fmtFlex(current.ozone, 1)} µg/m³`],
              ['Indice européen', `${fmtFlex(aqi, 0)} / 100`, true],
            ])}
          </div>`;
      } catch (error) {
        result.innerHTML = `<p class="tracker-empty">${escapeHtml(error?.message || 'Qualité de l’air indisponible.')}</p>`;
      } finally {
        button.disabled = false;
      }
    }

    button.addEventListener('click', load);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        load();
      }
    });
  },
};

export const pratiqueTools = [
  devises, length, mass, volume, temperature, speed, surface, pressure, power, energy, storage, time,
  horloge, calendrier, joursOuvres, joursFeries, semaines, soleil, villes, meteo, uv, air,
];
