import {
  UNIT_CATEGORIES, convertUnit, electricityCost, clamp, formatSmart, parseISODate,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, money, optionsHTML, copyText, escapeHtml, showToast,
  copyButton, breakdownRows,
} from '../lib/ui.js';

/* ============================ Convertisseur d’unités ==================== */

const UNIT_SYMBOLS = {
  mm: 'mm', cm: 'cm', m: 'm', km: 'km', in: 'in', ft: 'ft', mi: 'mi',
  mg: 'mg', g: 'g', kg: 'kg', t: 't', oz: 'oz', lb: 'lb',
  c: '°C', f: '°F', k: 'K',
  ml: 'ml', cl: 'cl', l: 'l', m3: 'm³', tsp: 'c. à café', tbsp: 'c. à soupe', cup: 'tasses', gal: 'gal US',
  cm2: 'cm²', m2: 'm²', a: 'a', ha: 'ha', km2: 'km²', ft2: 'ft²',
  kmh: 'km/h', ms: 'm/s', mph: 'mph', kn: 'nœuds',
  s: 's', min: 'min', h: 'h', jour: 'jours', semaine: 'sem.',
  o: 'o', ko: 'Ko', mo: 'Mo', go: 'Go', to: 'To',
};

const UNIT_CATEGORY_ORDER = ['longueur', 'masse', 'temperature', 'volume', 'surface', 'vitesse', 'duree', 'donnees'];

const UNIT_NOTES = {
  longueur: 'Conversions basées sur les définitions internationales : 1 pouce = 2,54 cm, 1 mile = 1,609344 km.',
  masse: 'Conversions basées sur les définitions internationales : 1 livre = 0,45359237 kg, 1 once = 28,349523125 g.',
  temperature: 'Formules exactes entre degrés Celsius, degrés Fahrenheit et kelvins.',
  volume: 'Tasse = 250 ml, cuillère à soupe = 15 ml, cuillère à café = 5 ml, gallon américain = 3,785411784 l.',
  surface: '1 hectare = 10 000 m², 1 are = 100 m², 1 pied carré = 0,09290304 m².',
  vitesse: '1 m/s = 3,6 km/h, 1 mile par heure = 1,609344 km/h, 1 nœud = 1,852 km/h.',
  duree: 'Conversions classiques : 1 minute = 60 s, 1 heure = 3 600 s, 1 jour = 24 h.',
  donnees: 'Unités décimales : 1 Ko = 1 000 octets, 1 Mo = 1 000 Ko, 1 Go = 1 000 Mo.',
};

const unites = {
  id: 'unites',
  title: 'Convertisseur d’unités',
  category: 'Conversions & pratique',
  icon: 'Ruler',
  accent: 'blue',
  description: 'Longueurs, masses, températures, volumes, vitesses et plus, sans réfléchir.',
  keywords: ['convertisseur', 'unités', 'unites', 'conversion', 'longueur', 'masse', 'poids', 'température', 'volume', 'surface', 'vitesse', 'kilomètres', 'miles', 'litres', 'kilos', 'livres'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <span class="field-label" id="unit-cat-label">Catégorie</span>
            <div class="pill-group" role="group" aria-labelledby="unit-cat-label">
              ${UNIT_CATEGORY_ORDER.map(
                (id, index) =>
                  `<button type="button" class="pill${index === 0 ? ' is-active' : ''}" data-unit-cat="${id}" aria-pressed="${index === 0}">${escapeHtml(UNIT_CATEGORIES[id].label)}</button>`,
              ).join('')}
            </div>
          </div>
          <div class="field">
            <label for="unit-value">Valeur à convertir</label>
            <div class="control"><input class="input" id="unit-value" type="number" inputmode="decimal" value="10" step="any" /></div>
          </div>
          <div class="unit-row">
            <div class="field">
              <label for="unit-from">De</label>
              <div class="select-wrap">
                <select class="select" id="unit-from"></select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <button type="button" class="swap-btn" id="unit-swap" aria-label="Inverser les unités" title="Inverser les unités">${icon('ArrowLeftRight')}</button>
            <div class="field">
              <label for="unit-to">Vers</label>
              <div class="select-wrap">
                <select class="select" id="unit-to"></select>
                ${icon('ChevronDown')}
              </div>
            </div>
          </div>
          <p class="hint" id="unit-note"></p>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat</span>${copyButton('unit-copy')}</div>
          <div class="result-value" id="unit-result">—</div>
          <p class="result-sub" id="unit-sub"></p>
          <div class="breakdown" id="unit-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const valueInput = $('unit-value');
    const fromSelect = $('unit-from');
    const toSelect = $('unit-to');
    const copyBtn = $('unit-copy');
    const categoryButtons = [...root.querySelectorAll('[data-unit-cat]')];
    let category = 'longueur';
    let copyValue = '';

    function unitById(id) {
      return UNIT_CATEGORIES[category].units.find((u) => u.id === id);
    }

    function refresh() {
      const raw = num(valueInput.value);
      const valid = Number.isFinite(raw);
      const result = $('unit-result');
      const sub = $('unit-sub');
      const fromUnit = unitById(fromSelect.value);
      const toUnit = unitById(toSelect.value);
      if (!valid || !fromUnit || !toUnit) {
        result.textContent = '—';
        sub.textContent = 'Entrez une valeur numérique.';
        $('unit-breakdown').innerHTML = breakdownRows([[UNIT_CATEGORIES[category].label, '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const out = convertUnit(raw, category, fromUnit.id, toUnit.id);
      if (out === null || !Number.isFinite(out)) {
        result.textContent = '—';
        sub.textContent = 'Conversion impossible avec ces unités.';
        copyBtn.disabled = true;
        return;
      }
      const fromSym = UNIT_SYMBOLS[fromUnit.id] || fromUnit.id;
      const toSym = UNIT_SYMBOLS[toUnit.id] || toUnit.id;
      result.textContent = `${formatSmart(out, 7)} ${toSym}`;
      sub.textContent = `${formatSmart(raw, 7)} ${fromSym} = ${formatSmart(out, 7)} ${toSym}`;

      const rows = UNIT_CATEGORIES[category].units
        .filter((unit) => unit.id !== fromUnit.id)
        .map((unit) => {
          const converted = convertUnit(raw, category, fromUnit.id, unit.id);
          const sym = UNIT_SYMBOLS[unit.id] || unit.id;
          return [unit.label.replace(/\s*\(.*\)$/, ''), `${formatSmart(converted, 6)} ${sym}`, unit.id === toUnit.id];
        });
      $('unit-breakdown').innerHTML = breakdownRows(rows);
      copyValue = `${formatSmart(raw, 7)} ${fromSym} = ${formatSmart(out, 7)} ${toSym}`;
      copyBtn.disabled = false;
    }

    function loadCategory(catId) {
      category = catId;
      const cat = UNIT_CATEGORIES[catId];
      categoryButtons.forEach((btn) => {
        const active = btn.dataset.unitCat === catId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      fromSelect.innerHTML = optionsHTML(cat.units, cat.defaults.from);
      toSelect.innerHTML = optionsHTML(cat.units, cat.defaults.to);
      valueInput.value = String(cat.defaults.value);
      $('unit-note').textContent = UNIT_NOTES[catId] || '';
      refresh();
    }

    categoryButtons.forEach((btn) => {
      btn.addEventListener('click', () => loadCategory(btn.dataset.unitCat));
    });
    [fromSelect, toSelect].forEach((select) => select.addEventListener('change', refresh));
    valueInput.addEventListener('input', refresh);
    $('unit-swap').addEventListener('click', () => {
      const raw = num(valueInput.value);
      let out = null;
      if (Number.isFinite(raw)) out = convertUnit(raw, category, fromSelect.value, toSelect.value);
      const oldFrom = fromSelect.value;
      fromSelect.value = toSelect.value;
      toSelect.value = oldFrom;
      if (out !== null && Number.isFinite(out)) {
        valueInput.value = String(Number(out.toPrecision(8)));
      }
      refresh();
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));

    loadCategory('longueur');
  },
};

/* =============================== Électricité ============================ */

const APPLIANCES = [
  { id: 'tv', label: 'Téléviseur', watts: 100, hours: 4 },
  { id: 'laptop', label: 'Ordinateur portable', watts: 60, hours: 6 },
  { id: 'desktop', label: 'Ordinateur fixe', watts: 250, hours: 5 },
  { id: 'washing', label: 'Lave-linge', watts: 1000, hours: 0.75 },
  { id: 'dryer', label: 'Sèche-linge', watts: 2500, hours: 0.75 },
  { id: 'ac', label: 'Climatiseur', watts: 1500, hours: 6 },
  { id: 'heater', label: 'Radiateur électrique', watts: 1500, hours: 8 },
  { id: 'oven', label: 'Four électrique', watts: 2000, hours: 0.5 },
  { id: 'hair', label: 'Sèche-cheveux', watts: 1800, hours: 0.25 },
  { id: 'led', label: 'Ampoule LED', watts: 10, hours: 4 },
  { id: 'custom', label: 'Personnalisé', watts: null, hours: null },
];

const electricite = {
  id: 'electricite',
  title: 'Coût de l’électricité',
  category: 'Maison & quotidien',
  icon: 'PlugZap',
  accent: 'yellow',
  description: 'Estimez ce que consomme un appareil et ce qu’il coûte par mois ou par an.',
  keywords: ['électricité', 'electricite', 'consommation', 'kwh', 'watts', 'appareil', 'facture', 'énergie', 'prix', 'économies', 'maison'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="elec-appliance">Appareil</label>
            <div class="select-wrap">
              <select class="select" id="elec-appliance">${optionsHTML(APPLIANCES, 'tv')}</select>
              ${icon('ChevronDown')}
            </div>
            <p class="hint" id="elec-hint">Choisissez un appareil pour préremplir sa puissance et sa durée d’utilisation.</p>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="elec-watts">Puissance</label>
              <div class="control"><input class="input" id="elec-watts" type="number" inputmode="decimal" value="100" min="0" max="100000" step="10" /><span class="control__suffix">W</span></div>
            </div>
            <div class="field">
              <label for="elec-hours">Utilisation par jour</label>
              <div class="control"><input class="input" id="elec-hours" type="number" inputmode="decimal" value="4" min="0" max="24" step="0.25" /><span class="control__suffix">h/jour</span></div>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="elec-days">Jours par mois</label>
              <div class="control"><input class="input" id="elec-days" type="number" inputmode="numeric" value="30" min="1" max="31" step="1" /><span class="control__suffix">jours</span></div>
            </div>
            <div class="field">
              <label for="elec-price">Prix du kWh</label>
              <div class="control"><input class="input" id="elec-price" type="number" inputmode="decimal" value="0.25" min="0" step="0.001" /><span class="control__suffix">€</span></div>
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Le prix du kWh dépend de votre contrat et de votre fournisseur : vérifiez-le sur votre facture. Estimation hors abonnement et hors variation de puissance.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Coût par mois</span>${copyButton('elec-copy')}</div>
          <div class="result-value" id="elec-result">3,00 €</div>
          <p class="result-sub" id="elec-sub"></p>
          <div class="breakdown" id="elec-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const applianceSelect = $('elec-appliance');
    const wattsInput = $('elec-watts');
    const hoursInput = $('elec-hours');
    const daysInput = $('elec-days');
    const priceInput = $('elec-price');
    const copyBtn = $('elec-copy');
    let copyValue = '';

    const smartMoney = (value) => {
      if (!Number.isFinite(value)) return '—';
      if (value > 0 && value < 0.01) return `${fmt(value, 3)} €`;
      return money(value);
    };

    function applianceName() {
      const item = APPLIANCES.find((a) => a.id === applianceSelect.value);
      return item && item.id !== 'custom' ? item.label : 'Appareil personnalisé';
    }

    function markCustom() {
      if (applianceSelect.value !== 'custom') applianceSelect.value = 'custom';
    }

    function refresh() {
      const watts = num(wattsInput.value);
      const hours = num(hoursInput.value);
      const days = num(daysInput.value);
      const price = num(priceInput.value);
      const valid =
        Number.isFinite(watts) && watts >= 0 && watts <= 100000 &&
        Number.isFinite(hours) && hours >= 0 && hours <= 24 &&
        Number.isFinite(days) && days >= 1 && days <= 31 &&
        Number.isFinite(price) && price >= 0 && price <= 10;
      const result = $('elec-result');
      const sub = $('elec-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Vérifiez la puissance, les heures (0 à 24), les jours (1 à 31) et le prix du kWh.';
        $('elec-breakdown').innerHTML = breakdownRows([['Consommation mensuelle', '—'], ['Coût annuel', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = electricityCost({ watts, hoursPerDay: hours, daysPerMonth: days, pricePerKwh: price });
      result.textContent = money(r.costPerMonth);
      sub.textContent = `${fmtFlex(hours, 2)} h/jour · ${fmt(r.kwhPerMonth, 2)} kWh par mois`;
      $('elec-breakdown').innerHTML = breakdownRows([
        ['Consommation mensuelle', `${fmt(r.kwhPerMonth, 2)} kWh`],
        ['Coût par jour', money(r.costPerDay)],
        ['Coût par heure', smartMoney(r.costPerHour)],
        ['Coût par an', money(r.costPerYear)],
        ['Coût mensuel', money(r.costPerMonth), true],
      ]);
      copyValue = `${applianceName()} : ${money(r.costPerMonth)} par mois (${money(r.costPerYear)} par an) pour ${fmtFlex(watts, 0)} W utilisé ${fmtFlex(hours, 2)} h/jour à ${fmtFlex(price, 3)} €/kWh.`;
      copyBtn.disabled = false;
    }

    applianceSelect.addEventListener('change', () => {
      const preset = APPLIANCES.find((a) => a.id === applianceSelect.value);
      if (preset && preset.watts !== null) {
        wattsInput.value = String(preset.watts);
        hoursInput.value = String(preset.hours);
        $('elec-hint').textContent = `${preset.label} : ${fmtFlex(preset.watts, 0)} W pendant ${fmtFlex(preset.hours, 2)} h par jour. Ajustez si besoin.`;
      } else {
        $('elec-hint').textContent = 'Saisissez la puissance indiquée sur l’appareil et sa durée d’utilisation.';
      }
      refresh();
    });
    [wattsInput, hoursInput].forEach((input) => {
      input.addEventListener('input', () => {
        markCustom();
        $('elec-hint').textContent = 'Valeurs personnalisées : vérifiez la puissance sur l’étiquette de l’appareil.';
        refresh();
      });
    });
    [daysInput, priceInput].forEach((input) => input.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

export const homeTools = [unites, electricite];
