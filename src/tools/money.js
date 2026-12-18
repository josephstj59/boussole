import {
  percentOf, percentShare, percentChange, discountBreakdown, tipBreakdown, vatConvert,
  loanPayment, savingsProjection, clamp,
} from '../lib/calc.js';
import {
  icon, num, fmt, fmtFlex, money, signed, segHTML, bindTabs, optionsHTML, copyText, escapeHtml,
  copyButton, breakdownRows,
} from '../lib/ui.js';

/* ============================== Pourcentages ============================= */

const pourcentage = {
  id: 'pourcentage',
  title: 'Pourcentages sans mal de tête',
  category: 'Calculs & maths',
  icon: 'Percent',
  accent: 'blue',
  description: 'Calculez un pourcentage, une part ou une variation en un éclair.',
  keywords: ['pourcentage', 'pour cent', 'remise', 'variation', 'augmentation', 'baisse', 'part', 'proportion', 'calcul'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Type de calcul', [
            { value: 'of', label: 'Un pourcentage' },
            { value: 'share', label: 'Une part' },
            { value: 'change', label: 'Une variation' },
          ], 'of')}
          <div data-panel="of">
            <div class="field-row">
              <div class="field">
                <label for="pct-rate">Pourcentage</label>
                <div class="control"><input class="input" id="pct-rate" type="number" inputmode="decimal" value="15" min="0" step="any" /><span class="control__suffix">%</span></div>
              </div>
              <div class="field">
                <label for="pct-val">du nombre</label>
                <div class="control"><input class="input" id="pct-val" type="number" inputmode="decimal" value="80" step="any" /></div>
              </div>
            </div>
            <p class="hint">Astuce : pour 10 %, déplacez simplement la virgule d’un cran.</p>
          </div>
          <div data-panel="share" hidden>
            <div class="field-row">
              <div class="field">
                <label for="pct-part">La part</label>
                <div class="control"><input class="input" id="pct-part" type="number" inputmode="decimal" value="30" step="any" /></div>
              </div>
              <div class="field">
                <label for="pct-total">sur le total</label>
                <div class="control"><input class="input" id="pct-total" type="number" inputmode="decimal" value="200" step="any" /></div>
              </div>
            </div>
            <p class="hint">Ex. : 30 sur 200, c’est 15 % du total.</p>
          </div>
          <div data-panel="change" hidden>
            <div class="field-row">
              <div class="field">
                <label for="pct-from">Valeur de départ</label>
                <div class="control"><input class="input" id="pct-from" type="number" inputmode="decimal" value="120" step="any" /></div>
              </div>
              <div class="field">
                <label for="pct-to">Valeur d’arrivée</label>
                <div class="control"><input class="input" id="pct-to" type="number" inputmode="decimal" value="150" step="any" /></div>
              </div>
            </div>
            <p class="hint">Une variation peut être une hausse (+) ou une baisse (−).</p>
          </div>
          <div class="note">
            ${icon('Info')}
            <p id="pct-formula">Pour calculer un pourcentage d’un nombre : (pourcentage × nombre) ÷ 100.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head">
            <span class="result-label" id="pct-rlabel">15 % de 80</span>
            ${copyButton('pct-copy')}
          </div>
          <div class="result-value" id="pct-result">12</div>
          <p class="result-sub" id="pct-sub">15 × 80 ÷ 100</p>
          <div class="breakdown" id="pct-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    let mode = 'of';
    let copyValue = '';
    const result = $('pct-result');
    const sub = $('pct-sub');
    const label = $('pct-rlabel');
    const formula = $('pct-formula');
    const copyBtn = $('pct-copy');

    function refresh() {
      const rows = [];
      if (mode === 'of') {
        const rate = num($('pct-rate').value);
        const value = num($('pct-val').value);
        label.textContent = Number.isFinite(rate) && Number.isFinite(value) ? `${fmtFlex(rate, 2)} % de ${fmtFlex(value, 2)}` : 'Pourcentage d’un nombre';
        formula.textContent = 'Pour calculer un pourcentage d’un nombre : (pourcentage × nombre) ÷ 100.';
        if (Number.isFinite(rate) && Number.isFinite(value)) {
          const out = percentOf(rate, value);
          result.textContent = fmtFlex(out, 4);
          sub.textContent = `${fmtFlex(rate, 2)} × ${fmtFlex(value, 2)} ÷ 100`;
          rows.push(['Pourcentage', `${fmtFlex(rate, 2)} %`], ['Nombre de départ', fmtFlex(value, 2)], ['Résultat', fmtFlex(out, 4), true]);
          copyValue = `${fmtFlex(rate, 2)} % de ${fmtFlex(value, 2)} = ${fmtFlex(out, 4)}`;
          copyBtn.disabled = false;
        } else {
          result.textContent = '—';
          sub.textContent = 'Complétez les deux champs.';
          rows.push(['Pourcentage', '—'], ['Nombre de départ', '—'], ['Résultat', '—', true]);
          copyBtn.disabled = true;
        }
      } else if (mode === 'share') {
        const part = num($('pct-part').value);
        const total = num($('pct-total').value);
        label.textContent = Number.isFinite(part) && Number.isFinite(total) ? `${fmtFlex(part, 2)} sur ${fmtFlex(total, 2)}` : 'Part d’un total';
        formula.textContent = 'Pour trouver la part en pourcentage : (part ÷ total) × 100.';
        if (Number.isFinite(part) && Number.isFinite(total) && total !== 0) {
          const out = percentShare(part, total);
          result.textContent = `${fmtFlex(out, 2)} %`;
          sub.textContent = `${fmtFlex(part, 2)} ÷ ${fmtFlex(total, 2)} × 100`;
          rows.push(['Part', fmtFlex(part, 2)], ['Total', fmtFlex(total, 2)], ['Part en pourcentage', `${fmtFlex(out, 2)} %`, true]);
          copyValue = `${fmtFlex(part, 2)} représente ${fmtFlex(out, 2)} % de ${fmtFlex(total, 2)}`;
          copyBtn.disabled = false;
        } else {
          result.textContent = '—';
          sub.textContent = total === 0 ? 'Le total doit être différent de 0.' : 'Complétez les deux champs.';
          rows.push(['Part', '—'], ['Total', '—'], ['Part en pourcentage', '—', true]);
          copyBtn.disabled = true;
        }
      } else {
        const from = num($('pct-from').value);
        const to = num($('pct-to').value);
        label.textContent = Number.isFinite(from) && Number.isFinite(to) ? `De ${fmtFlex(from, 2)} à ${fmtFlex(to, 2)}` : 'Variation en pourcentage';
        formula.textContent = 'Pour trouver la variation : ((valeur d’arrivée − valeur de départ) ÷ valeur de départ) × 100.';
        if (Number.isFinite(from) && Number.isFinite(to) && from !== 0) {
          const out = percentChange(from, to);
          const diff = to - from;
          result.textContent = `${signed(out, 2)} %`;
          sub.textContent = Math.abs(out) < 0.005 ? 'Aucune variation' : out > 0 ? `Soit une hausse de ${fmtFlex(Math.abs(out), 2)} %` : `Soit une baisse de ${fmtFlex(Math.abs(out), 2)} %`;
          rows.push(
            ['Valeur de départ', fmtFlex(from, 2)],
            ['Valeur d’arrivée', fmtFlex(to, 2)],
            ['Différence', signed(diff, 2)],
            ['Variation', `${signed(out, 2)} %`, true],
          );
          copyValue = `Variation de ${fmtFlex(from, 2)} à ${fmtFlex(to, 2)} : ${signed(out, 2)} %`;
          copyBtn.disabled = false;
        } else {
          result.textContent = '—';
          sub.textContent = from === 0 ? 'La valeur de départ ne peut pas être 0.' : 'Complétez les deux champs.';
          rows.push(['Valeur de départ', '—'], ['Valeur d’arrivée', '—'], ['Différence', '—'], ['Variation', '—', true]);
          copyBtn.disabled = true;
        }
      }
      $('pct-breakdown').innerHTML = breakdownRows(rows);
    }

    bindTabs(root, (value) => {
      mode = value;
      root.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== value;
      });
      refresh();
    });
    root.querySelectorAll('input').forEach((el) => el.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ================================= Remise ================================ */

const remise = {
  id: 'remise',
  title: 'Remises et prix soldés',
  category: 'Argent & finances',
  icon: 'Tag',
  accent: 'red',
  description: 'Deux remises qui se cumulent ? Voyez le vrai prix et ce que vous économisez.',
  keywords: ['remise', 'solde', 'soldes', 'réduction', 'promotion', 'prix', 'économie', 'pourcentage', 'vente'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field">
              <label for="disc-price">Prix initial</label>
              <div class="control"><input class="input" id="disc-price" type="number" inputmode="decimal" value="89.9" min="0" step="any" /><span class="control__suffix">€</span></div>
            </div>
            <div class="field">
              <label for="disc-1">Première remise</label>
              <div class="control"><input class="input" id="disc-1" type="number" inputmode="decimal" value="30" min="0" max="100" step="any" /><span class="control__suffix">%</span></div>
            </div>
          </div>
          <div class="field">
            <label for="disc-2">Remise supplémentaire <span class="label-optional">facultative</span></label>
            <div class="control"><input class="input" id="disc-2" type="number" inputmode="decimal" value="10" min="0" max="100" step="any" /><span class="control__suffix">%</span></div>
            <p class="hint">Une remise en caisse, par exemple. Laissez 0 s’il n’y en a pas.</p>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Les remises s’appliquent l’une après l’autre : 30 % puis 10 % ne font pas 40 % de remise.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Prix final</span>${copyButton('disc-copy')}</div>
          <div class="result-value" id="disc-result">56,64 €</div>
          <p class="result-sub" id="disc-sub"></p>
          <div class="breakdown" id="disc-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const copyBtn = $('disc-copy');
    let copyValue = '';

    function refresh() {
      const price = num($('disc-price').value);
      const d1raw = $('disc-1').value.trim() === '' ? 0 : num($('disc-1').value);
      const d2raw = $('disc-2').value.trim() === '' ? 0 : num($('disc-2').value);
      const valid = Number.isFinite(price) && price >= 0 && Number.isFinite(d1raw) && Number.isFinite(d2raw);
      const result = $('disc-result');
      const sub = $('disc-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Entrez un prix et des remises valides.';
        $('disc-breakdown').innerHTML = breakdownRows([['Prix initial', '—'], ['Économie', '—'], ['Remise effective', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const d1 = clamp(d1raw, 0, 100);
      const d2 = clamp(d2raw, 0, 100);
      const r = discountBreakdown(price, d1, d2);
      result.textContent = money(r.final);
      sub.textContent = `Au lieu de ${money(price)} · vous économisez ${money(r.saved)}`;
      $('disc-breakdown').innerHTML = breakdownRows([
        ['Prix initial', money(price)],
        [`Première remise (${fmtFlex(d1, 2)} %)`, `− ${money(price * (d1 / 100))}`],
        [`Remise supplémentaire (${fmtFlex(d2, 2)} %)`, `− ${money(price * (1 - d1 / 100) * (d2 / 100))}`],
        ['Économie totale', money(r.saved)],
        ['Remise effective', `${fmtFlex(r.effectivePercent, 2)} %`, true],
      ]);
      copyValue = `Prix final : ${money(r.final)} (économie : ${money(r.saved)}, soit ${fmtFlex(r.effectivePercent, 2)} % de remise)`;
      copyBtn.disabled = false;
    }

    root.querySelectorAll('input').forEach((el) => el.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ============================ Addition & partage ========================= */

const addition = {
  id: 'addition',
  title: 'Addition, pourboire et partage',
  category: 'Argent & finances',
  icon: 'ReceiptText',
  accent: 'yellow',
  description: 'Partagez l’addition, ajoutez le pourboire et sachez qui doit combien.',
  keywords: ['addition', 'restaurant', 'pourboire', 'partager', 'part', 'ticket', 'note', 'service', 'tip'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="bill-amount">Montant de l’addition</label>
            <div class="control"><input class="input" id="bill-amount" type="number" inputmode="decimal" value="64.5" min="0" step="any" /><span class="control__suffix">€</span></div>
          </div>
          <div class="field">
            <label id="bill-tip-label">Pourboire</label>
            <div class="pill-group" role="group" aria-labelledby="bill-tip-label">
              ${[0, 5, 10, 15, 20]
                .map(
                  (v) =>
                    `<button type="button" class="pill${v === 15 ? ' is-active' : ''}" data-tip="${v}" aria-pressed="${v === 15}">${v} %</button>`,
                )
                .join('')}
            </div>
            <div class="control control--slim">
              <input class="input" id="bill-tip" type="number" inputmode="decimal" value="15" min="0" step="any" aria-label="Pourboire personnalisé en pourcentage" />
              <span class="control__suffix">% personnalisé</span>
            </div>
          </div>
          <div class="field">
            <label for="bill-people">Nombre de personnes</label>
            <div class="stepper">
              <button type="button" class="stepper__btn" data-people-step="-1" aria-label="Retirer une personne">${icon('Minus')}</button>
              <input class="input stepper__input" id="bill-people" type="number" inputmode="numeric" value="2" min="1" max="50" step="1" />
              <button type="button" class="stepper__btn" data-people-step="1" aria-label="Ajouter une personne">${icon('Plus')}</button>
            </div>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Chacun paie</span>${copyButton('bill-copy')}</div>
          <div class="result-value" id="bill-result">37,09 €</div>
          <p class="result-sub" id="bill-sub"></p>
          <div class="breakdown" id="bill-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const tipChips = [...root.querySelectorAll('[data-tip]')];
    const peopleInput = $('bill-people');
    const tipInput = $('bill-tip');
    const copyBtn = $('bill-copy');
    let copyValue = '';

    function syncTipChips(value) {
      tipChips.forEach((chip) => {
        const active = Number(chip.dataset.tip) === value;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
    }

    function normalizePeople() {
      const raw = num(peopleInput.value);
      const people = Number.isFinite(raw) ? clamp(Math.floor(raw), 1, 50) : 1;
      peopleInput.value = String(people);
      return people;
    }

    function refresh({ normalize = false } = {}) {
      const amount = num($('bill-amount').value);
      const tipRaw = tipInput.value.trim() === '' ? 0 : num(tipInput.value);
      let people = Number.isFinite(num(peopleInput.value)) ? Math.floor(num(peopleInput.value)) : 1;
      if (normalize) people = normalizePeople();
      syncTipChips(Number.isFinite(tipRaw) ? tipRaw : -1);

      const validPeople = people >= 1 && people <= 50;
      const valid = Number.isFinite(amount) && amount >= 0 && Number.isFinite(tipRaw) && tipRaw >= 0 && validPeople;
      const result = $('bill-result');
      const sub = $('bill-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = validPeople ? 'Complétez le montant et le pourboire.' : 'Indiquez entre 1 et 50 personnes.';
        $('bill-breakdown').innerHTML = breakdownRows([['Addition', '—'], ['Pourboire', '—'], ['Total', '—'], ['Par personne', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = tipBreakdown(amount, tipRaw, people);
      result.textContent = money(r.perPerson);
      sub.textContent = `${r.people} personne${r.people > 1 ? 's' : ''} · ${money(r.total)} au total`;
      $('bill-breakdown').innerHTML = breakdownRows([
        ['Addition', money(amount)],
        [`Pourboire (${fmtFlex(tipRaw, 2)} %)`, money(r.tip)],
        ['Total à payer', money(r.total)],
        ['Par personne', money(r.perPerson), true],
      ]);
      copyValue = `Chacun paie ${money(r.perPerson)} (total ${money(r.total)} pour ${r.people} personne${r.people > 1 ? 's' : ''}, pourboire ${fmtFlex(tipRaw, 2)} %)`;
      copyBtn.disabled = false;
    }

    tipChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        tipInput.value = chip.dataset.tip;
        refresh();
      });
    });
    tipInput.addEventListener('input', () => refresh());
    $('bill-amount').addEventListener('input', () => refresh());
    peopleInput.addEventListener('input', () => refresh());
    peopleInput.addEventListener('blur', () => refresh({ normalize: true }));
    root.querySelectorAll('[data-people-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = normalizePeople();
        const next = clamp(current + Number(btn.dataset.peopleStep), 1, 50);
        peopleInput.value = String(next);
        refresh();
      });
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ================================== TVA ================================== */

const tva = {
  id: 'tva',
  title: 'TVA : HT ↔ TTC',
  category: 'Argent & finances',
  icon: 'Calculator',
  accent: 'ink',
  description: 'Passez du hors-taxe au toutes-taxes (et inversement) sans vous tromper.',
  keywords: ['tva', 'ht', 'ttc', 'taxe', 'hors taxe', 'facture', 'entreprise', 'prix', '20', '10', '5.5'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Sens de conversion', [
            { value: 'htToTtc', label: 'HT → TTC' },
            { value: 'ttcToHt', label: 'TTC → HT' },
          ], 'htToTtc')}
          <div class="field">
            <label for="tva-amount" id="tva-amount-label">Montant hors taxes</label>
            <div class="control"><input class="input" id="tva-amount" type="number" inputmode="decimal" value="100" min="0" step="any" /><span class="control__suffix">€</span></div>
          </div>
          <div class="field">
            <label id="tva-rate-label">Taux de TVA</label>
            <div class="pill-group" role="group" aria-labelledby="tva-rate-label">
              ${[5.5, 10, 20]
                .map(
                  (v) =>
                    `<button type="button" class="pill${v === 20 ? ' is-active' : ''}" data-rate="${v}" aria-pressed="${v === 20}">${String(v).replace('.', ',')} %</button>`,
                )
                .join('')}
            </div>
            <div class="control control--slim">
              <input class="input" id="tva-rate" type="number" inputmode="decimal" value="20" min="0" step="any" aria-label="Taux de TVA personnalisé en pourcentage" />
              <span class="control__suffix">%</span>
            </div>
          </div>
          <div class="note">${icon('Info')}<p>Choisissez un taux rapide ou saisissez le taux qui figure sur votre facture.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" id="tva-rlabel">Prix TTC</span>${copyButton('tva-copy')}</div>
          <div class="result-value" id="tva-result">120,00 €</div>
          <p class="result-sub" id="tva-sub"></p>
          <div class="breakdown" id="tva-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const rateInput = $('tva-rate');
    const amountInput = $('tva-amount');
    const chips = [...root.querySelectorAll('[data-rate]')];
    const copyBtn = $('tva-copy');
    let direction = 'htToTtc';
    let copyValue = '';

    function syncChips(rate) {
      chips.forEach((chip) => {
        const active = Number(chip.dataset.rate) === rate;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
    }

    function refresh() {
      const amount = num(amountInput.value);
      const rate = num(rateInput.value);
      syncChips(rate);
      $('tva-amount-label').textContent = direction === 'htToTtc' ? 'Montant hors taxes' : 'Montant toutes taxes comprises';
      const valid = Number.isFinite(amount) && amount >= 0 && Number.isFinite(rate) && rate >= 0;
      const result = $('tva-result');
      const sub = $('tva-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Entrez un montant et un taux valides.';
        $('tva-rlabel').textContent = direction === 'htToTtc' ? 'Prix TTC' : 'Prix HT';
        $('tva-breakdown').innerHTML = breakdownRows([['Montant HT', '—'], ['TVA', '—'], ['Montant TTC', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = vatConvert(amount, rate, direction);
      if (direction === 'htToTtc') {
        $('tva-rlabel').textContent = 'Prix TTC';
        result.textContent = money(r.ttc);
        sub.textContent = `Soit ${money(r.vat)} de TVA à ${fmtFlex(rate, 2)} %`;
        copyValue = `Montant TTC : ${money(r.ttc)} (HT : ${money(r.ht)}, TVA à ${fmtFlex(rate, 2)} % : ${money(r.vat)})`;
      } else {
        $('tva-rlabel').textContent = 'Prix HT';
        result.textContent = money(r.ht);
        sub.textContent = `Soit ${money(r.vat)} de TVA à ${fmtFlex(rate, 2)} %`;
        copyValue = `Montant HT : ${money(r.ht)} (TTC : ${money(r.ttc)}, TVA à ${fmtFlex(rate, 2)} % : ${money(r.vat)})`;
      }
      $('tva-breakdown').innerHTML = breakdownRows([
        ['Montant HT', money(r.ht)],
        [`TVA (${fmtFlex(rate, 2)} %)`, money(r.vat)],
        ['Montant TTC', money(r.ttc), true],
      ]);
      copyBtn.disabled = false;
    }

    bindTabs(root, (value) => {
      direction = value;
      refresh();
    });
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        rateInput.value = chip.dataset.rate;
        refresh();
      });
    });
    rateInput.addEventListener('input', refresh);
    amountInput.addEventListener('input', refresh);
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ================================== Prêt ================================= */

const pret = {
  id: 'pret',
  title: 'Mensualités d’un prêt',
  category: 'Argent & finances',
  icon: 'Landmark',
  accent: 'blue',
  description: 'Estimez la mensualité, le coût total et les intérêts d’un crédit.',
  keywords: ['prêt', 'crédit', 'emprunt', 'mensualité', 'banque', 'immobilier', 'auto', 'intérêts', 'remboursement', 'taux'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="loan-amount">Montant emprunté</label>
            <div class="control"><input class="input" id="loan-amount" type="number" inputmode="decimal" value="20000" min="0" step="100" /><span class="control__suffix">€</span></div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="loan-rate">Taux annuel</label>
              <div class="control"><input class="input" id="loan-rate" type="number" inputmode="decimal" value="4.5" min="0" step="0.05" /><span class="control__suffix">%</span></div>
            </div>
            <div class="field">
              <label for="loan-years">Durée</label>
              <div class="control"><input class="input" id="loan-years" type="number" inputmode="decimal" value="5" min="0.5" max="50" step="0.5" /><span class="control__suffix">ans</span></div>
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Estimation à mensualités constantes, hors frais de dossier et assurance. Le taux et la durée exacts figurent dans votre offre de prêt.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Mensualité estimée</span>${copyButton('loan-copy')}</div>
          <div class="result-value" id="loan-result">372,86 €</div>
          <p class="result-sub" id="loan-sub"></p>
          <div class="breakdown" id="loan-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const copyBtn = $('loan-copy');
    let copyValue = '';

    function refresh() {
      const principal = num($('loan-amount').value);
      const rate = num($('loan-rate').value);
      const years = num($('loan-years').value);
      const valid = Number.isFinite(principal) && principal > 0 && Number.isFinite(rate) && rate >= 0 && Number.isFinite(years) && years > 0 && years <= 50;
      const result = $('loan-result');
      const sub = $('loan-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Entrez un montant, un taux et une durée valides (50 ans maximum).';
        $('loan-breakdown').innerHTML = breakdownRows([['Coût des intérêts', '—'], ['Total remboursé', '—', true]]);
        copyBtn.disabled = true;
        return;
      }
      const r = loanPayment(principal, rate, years);
      result.textContent = money(r.monthly);
      sub.textContent = `Pendant ${r.months} mois · ${rate === 0 ? 'sans intérêts' : `taux de ${fmtFlex(rate, 2)} %`}`;
      $('loan-breakdown').innerHTML = breakdownRows([
        ['Montant emprunté', money(principal)],
        ['Coût des intérêts', money(r.interest)],
        ['Total remboursé', money(r.total), true],
      ]);
      copyValue = `Mensualité : ${money(r.monthly)} par mois pendant ${r.months} mois. Coût des intérêts : ${money(r.interest)}, total remboursé : ${money(r.total)}.`;
      copyBtn.disabled = false;
    }

    root.querySelectorAll('input').forEach((el) => el.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

/* ================================= Épargne =============================== */

const epargne = {
  id: 'epargne',
  title: 'Capital d’épargne',
  category: 'Argent & finances',
  icon: 'PiggyBank',
  accent: 'yellow',
  description: 'Projetez vos versements et visualisez ce que le temps fait fructifier.',
  keywords: ['épargne', 'epargne', 'économie', 'placement', 'livret', 'intérêts', 'capital', 'investir', 'projet', 'argent'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field">
              <label for="sav-initial">Versement initial</label>
              <div class="control"><input class="input" id="sav-initial" type="number" inputmode="decimal" value="1000" min="0" step="100" /><span class="control__suffix">€</span></div>
            </div>
            <div class="field">
              <label for="sav-monthly">Chaque mois</label>
              <div class="control"><input class="input" id="sav-monthly" type="number" inputmode="decimal" value="150" min="0" step="10" /><span class="control__suffix">€</span></div>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="sav-years">Pendant</label>
              <div class="control"><input class="input" id="sav-years" type="number" inputmode="decimal" value="10" min="1" max="60" step="1" /><span class="control__suffix">ans</span></div>
            </div>
            <div class="field">
              <label for="sav-rate">Rendement annuel estimé</label>
              <div class="control"><input class="input" id="sav-rate" type="number" inputmode="decimal" value="3" min="0" max="20" step="0.1" /><span class="control__suffix">%</span></div>
            </div>
          </div>
          <div class="note">
            ${icon('Info')}
            <p>Projection indicative à rendement constant, hors fiscalité et inflation. Les performances passées ne garantissent pas les rendements futurs.</p>
          </div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Capital estimé</span>${copyButton('sav-copy')}</div>
          <div class="result-value" id="sav-result">22 310,57 €</div>
          <p class="result-sub" id="sav-sub"></p>
          <div class="split-bar" id="sav-bar" aria-hidden="true"><span class="split-bar__part split-bar__part--paid"></span><span class="split-bar__part split-bar__part--gain"></span></div>
          <div class="split-legend" id="sav-legend"></div>
          <div class="breakdown" id="sav-breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    const copyBtn = $('sav-copy');
    let copyValue = '';

    function refresh() {
      const initial = num($('sav-initial').value);
      const monthly = num($('sav-monthly').value);
      const years = num($('sav-years').value);
      const rate = num($('sav-rate').value);
      const valid =
        Number.isFinite(initial) && initial >= 0 &&
        Number.isFinite(monthly) && monthly >= 0 &&
        Number.isFinite(years) && years >= 1 && years <= 60 &&
        Number.isFinite(rate) && rate >= 0 && rate <= 20;
      const result = $('sav-result');
      const sub = $('sav-sub');
      if (!valid) {
        result.textContent = '—';
        sub.textContent = 'Vérifiez les montants, la durée (1 à 60 ans) et le rendement (0 à 20 %).';
        $('sav-breakdown').innerHTML = breakdownRows([['Total versé', '—'], ['Intérêts estimés', '—'], ['Capital final', '—', true]]);
        $('sav-bar').style.visibility = 'hidden';
        $('sav-legend').innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      const r = savingsProjection(initial, monthly, years, rate);
      result.textContent = money(r.final);
      sub.textContent = `Dans ${fmtFlex(years, 0)} an${years > 1 ? 's' : ''}, avec un rendement de ${fmtFlex(rate, 2)} % par an`;
      const paidPct = r.final > 0 ? clamp((r.contributed / r.final) * 100, 0, 100) : 100;
      const gainPct = 100 - paidPct;
      $('sav-bar').style.visibility = 'visible';
      $('sav-bar').querySelector('.split-bar__part--paid').style.width = `${paidPct}%`;
      $('sav-bar').querySelector('.split-bar__part--gain').style.width = `${Math.max(gainPct, 0)}%`;
      $('sav-legend').innerHTML = `
        <span><i class="legend-dot legend-dot--blue"></i>Versements ${fmtFlex(paidPct, 0)} %</span>
        <span><i class="legend-dot legend-dot--yellow"></i>Intérêts ${fmtFlex(gainPct, 0)} %</span>`;
      $('sav-breakdown').innerHTML = breakdownRows([
        ['Total versé', money(r.contributed)],
        ['Intérêts estimés', money(r.interest)],
        ['Capital final', money(r.final), true],
      ]);
      copyValue = `Capital estimé dans ${fmtFlex(years, 0)} an${years > 1 ? 's' : ''} : ${money(r.final)} (versements : ${money(r.contributed)}, intérêts : ${money(r.interest)}).`;
      copyBtn.disabled = false;
    }

    root.querySelectorAll('input').forEach((el) => el.addEventListener('input', refresh));
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    refresh();
  },
};

export const moneyTools = [pourcentage, remise, addition, tva, pret, epargne];
