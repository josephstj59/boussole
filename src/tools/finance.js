import {
  loanPayment, savingsProjection, clamp, addDateDuration, todayISO, formatFrenchDate,
} from '../lib/calc.js';
import {
  icon, num, fmtFlex, money, optionsHTML, escapeHtml, showToast, breakdownRows,
} from '../lib/ui.js';
import { calcTool, uid } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import './finance.css';

const CATEGORY = 'Argent & finances';
const pct = (value) => `${fmtFlex(value, 2)} %`;

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Le stockage peut être bloqué : la liste reste utilisable en mémoire. */
  }
}

function amountField(id, label = 'Montant', value = '') {
  return { id, label, type: 'number', unit: '€', default: value, min: 0, step: 'any' };
}

/* ============================== Budget mensuel =========================== */

const EXPENSE_CATEGORIES = [
  'Logement', 'Alimentation', 'Transport', 'Santé', 'Loisirs', 'Abonnements', 'Autres',
];

const budgetMensuel = {
  id: 'budget-mensuel',
  title: 'Budget mensuel',
  category: CATEGORY,
  icon: 'ReceiptText',
  accent: 'blue',
  description: 'Rassemblez vos revenus et vos dépenses par catégorie pour voir ce qui reste vraiment.',
  keywords: ['budget', 'mensuel', 'revenus', 'dépenses', 'depenses', 'reste à vivre', 'reste a vivre', 'catégories', 'argent', 'gestion'],
  render() {
    return `
      <div class="fin-budget">
        <div class="stat-grid" data-budget="stats" aria-live="polite"></div>
        <div class="fin-budget__forms">
          <form class="fin-entry" data-budget="income-form" autocomplete="off">
            <h3>${icon('Banknote')} Ajouter un revenu</h3>
            <div class="field">
              <label for="budget-income-label">Libellé</label>
              <input class="input" id="budget-income-label" data-budget="income-label" type="text" placeholder="Salaire, aide, freelance…" maxlength="80" />
            </div>
            <div class="field">
              <label for="budget-income-amount">Montant mensuel</label>
              <div class="control"><input class="input" id="budget-income-amount" data-budget="income-amount" type="number" inputmode="decimal" min="0" step="any" placeholder="2 000" /><span class="control__suffix">€</span></div>
            </div>
            <button type="submit" class="btn btn--ink btn--block">${icon('Plus')}<span>Ajouter le revenu</span></button>
          </form>
          <form class="fin-entry" data-budget="expense-form" autocomplete="off">
            <h3>${icon('Wallet')} Ajouter une dépense</h3>
            <div class="field">
              <label for="budget-expense-label">Libellé</label>
              <input class="input" id="budget-expense-label" data-budget="expense-label" type="text" placeholder="Loyer, courses, essence…" maxlength="80" />
            </div>
            <div class="field-row">
              <div class="field">
                <label for="budget-expense-amount">Montant mensuel</label>
                <div class="control"><input class="input" id="budget-expense-amount" data-budget="expense-amount" type="number" inputmode="decimal" min="0" step="any" placeholder="500" /><span class="control__suffix">€</span></div>
              </div>
              <div class="field">
                <label for="budget-expense-category">Catégorie</label>
                <div class="select-wrap">
                  <select class="select" id="budget-expense-category" data-budget="expense-category">${optionsHTML(EXPENSE_CATEGORIES, 'Logement')}</select>
                  ${icon('ChevronDown')}
                </div>
              </div>
            </div>
            <button type="submit" class="btn btn--ink btn--block">${icon('Plus')}<span>Ajouter la dépense</span></button>
          </form>
        </div>
        <div class="fin-budget__lists" data-budget="lists"></div>
        <div class="breakdown" data-budget="breakdown"></div>
        <p class="hint">Tout reste dans ce navigateur. Le « reste à vivre » est la somme des revenus moins les dépenses saisies.</p>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-budget="${name}"]`);
    const key = 'boussole:tool:budget-mensuel:v1';
    let state = readStore(key, { incomes: [], expenses: [] });
    if (!Array.isArray(state.incomes)) state.incomes = [];
    if (!Array.isArray(state.expenses)) state.expenses = [];

    const save = () => writeStore(key, state);

    function render() {
      const income = state.incomes.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const expenses = state.expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const left = income - expenses;
      const rate = income > 0 ? (left / income) * 100 : 0;
      q('stats').innerHTML = [
        [money(income), 'Revenus'],
        [money(expenses), 'Dépenses'],
        [money(left), 'Reste à vivre'],
      ].map(([value, label], index) => `<div class="stat-tile${index === 2 && left < 0 ? ' is-negative' : ''}"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join('');

      const list = (items, type, empty) => `
        <section class="fin-list">
          <h3>${type === 'income' ? 'Revenus' : 'Dépenses'} <span>${items.length}</span></h3>
          ${items.length ? items.map((item) => `
            <div class="fin-list__item">
              <div><strong>${escapeHtml(item.label)}</strong>${type === 'expense' ? `<small>${escapeHtml(item.category || 'Autres')}</small>` : ''}</div>
              <span>${money(Number(item.amount) || 0)}</span>
              <button type="button" class="tracker-del" data-remove="${type}" data-id="${escapeHtml(item.id)}" aria-label="Supprimer ${escapeHtml(item.label)}" title="Supprimer">${icon('X')}</button>
            </div>`).join('') : `<p class="tracker-empty">${empty}</p>`}
        </section>`;
      q('lists').innerHTML = list(state.incomes, 'income', 'Aucun revenu saisi.') + list(state.expenses, 'expense', 'Aucune dépense saisie.');

      const byCategory = new Map();
      for (const item of state.expenses) {
        const category = item.category || 'Autres';
        byCategory.set(category, (byCategory.get(category) || 0) + (Number(item.amount) || 0));
      }
      const rows = [...byCategory.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([category, value]) => [category, `${money(value)} · ${expenses > 0 ? pct((value / expenses) * 100) : '0 %'}`]);
      q('breakdown').innerHTML = rows.length
        ? `<p class="section-label">Répartition des dépenses</p>${breakdownRows([...rows, ['Taux d’épargne', income > 0 ? pct(rate) : '—', true]])}`
        : '';

      root.querySelectorAll('[data-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const type = btn.dataset.remove;
          const listName = type === 'income' ? 'incomes' : 'expenses';
          state[listName] = state[listName].filter((item) => item.id !== btn.dataset.id);
          save();
          render();
        });
      });
    }

    q('income-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const label = q('income-label').value.trim();
      const amount = num(q('income-amount').value);
      if (!label || !Number.isFinite(amount) || amount < 0) {
        showToast('Indiquez un libellé et un montant valide.');
        return;
      }
      state.incomes.push({ id: uid('in'), label, amount });
      save();
      event.currentTarget.reset();
      render();
    });

    q('expense-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const label = q('expense-label').value.trim();
      const amount = num(q('expense-amount').value);
      if (!label || !Number.isFinite(amount) || amount < 0) {
        showToast('Indiquez un libellé et un montant valide.');
        return;
      }
      state.expenses.push({ id: uid('ex'), label, amount, category: q('expense-category').value });
      save();
      event.currentTarget.reset();
      render();
    });

    render();
  },
};

/* ============================ Dépenses & revenus ========================= */

const suiviDepenses = trackerTool({
  id: 'suivi-depenses',
  title: 'Suivi des dépenses',
  category: CATEGORY,
  icon: 'Wallet',
  accent: 'red',
  description: 'Notez vos dépenses au fil du mois et gardez le total sous les yeux.',
  keywords: ['dépenses', 'depenses', 'suivi', 'budget', 'argent', 'courses', 'factures', 'total', 'liste'],
  mode: 'ledger',
  inputLabel: 'Dépense',
  placeholder: 'Ex. : courses de la semaine…',
  totalLabel: 'Total dépensé',
  addLabel: 'Ajouter la dépense',
  fields: [
    { id: 'amount', label: 'Montant', type: 'number', unit: '€', default: '', required: true, step: 'any' },
    { id: 'category', label: 'Catégorie', type: 'select', default: 'Courses', options: ['Courses', 'Logement', 'Transport', 'Santé', 'Loisirs', 'Abonnements', 'Autres'] },
  ],
  note: 'Le total est la somme des montants saisis. Les données restent sur cet appareil.',
});

const suiviRevenus = trackerTool({
  id: 'suivi-revenus',
  title: 'Suivi des revenus',
  category: CATEGORY,
  icon: 'Banknote',
  accent: 'blue',
  description: 'Rassemblez salaires, aides et autres entrées d’argent dans une liste claire.',
  keywords: ['revenus', 'salaire', 'entrées', 'entrees', 'argent', 'suivi', 'budget', 'freelance', 'aide'],
  mode: 'ledger',
  inputLabel: 'Revenu',
  placeholder: 'Ex. : salaire de décembre…',
  totalLabel: 'Total encaissé',
  addLabel: 'Ajouter le revenu',
  fields: [
    { id: 'amount', label: 'Montant', type: 'number', unit: '€', default: '', required: true, step: 'any' },
    { id: 'source', label: 'Source', type: 'select', default: 'Salaire', options: ['Salaire', 'Freelance', 'Aides', 'Remboursement', 'Autres'] },
  ],
  note: 'Le total est la somme des montants saisis. Les données restent sur cet appareil.',
});

/* ============================ Calculs de salaire ========================= */

const salaireBrutNet = calcTool({
  id: 'salaire-brut-net',
  title: 'Salaire brut / net',
  category: CATEGORY,
  icon: 'BadgeEuro',
  accent: 'yellow',
  description: 'Passez du brut au net avec vos propres taux de cotisations et d’impôt.',
  keywords: ['salaire', 'brut', 'net', 'fiche de paie', 'cotisations', 'impôt', 'impot', 'revenu', 'mensuel', 'annuel'],
  fields: [
    { id: 'period', label: 'Période du montant', type: 'select', default: 'monthly', options: [{ value: 'monthly', label: 'Par mois' }, { value: 'annual', label: 'Par an' }] },
    { id: 'gross', label: 'Salaire brut', type: 'number', unit: '€', default: 3000, min: 0, step: 10 },
    { id: 'rate', label: 'Cotisations salariales', type: 'number', unit: '%', default: 22, min: 0, max: 100, step: 0.1 },
    { id: 'tax', label: 'Impôt à la source (facultatif)', type: 'number', unit: '%', default: 0, min: 0, max: 100, step: 0.1 },
  ],
  compute(v) {
    if (!Number.isFinite(v.gross) || v.gross < 0 || !Number.isFinite(v.rate) || !Number.isFinite(v.tax)) return null;
    const grossMonthly = v.period === 'annual' ? v.gross / 12 : v.gross;
    const contributions = grossMonthly * (v.rate / 100);
    const beforeTax = grossMonthly - contributions;
    const tax = beforeTax * (v.tax / 100);
    const net = beforeTax - tax;
    return {
      label: 'Net mensuel estimé',
      value: money(net),
      sub: `soit ${money(net * 12)} par an`,
      rows: [
        ['Brut mensuel', money(grossMonthly)],
        ['Cotisations salariales', `− ${money(contributions)}`],
        ['Net avant impôt', money(beforeTax)],
        ['Impôt mensuel estimé', `− ${money(tax)}`],
        ['Net après impôt', money(net), true],
        ['Net annuel estimé', money(net * 12)],
      ],
      copy: `Salaire net estimé : ${money(net)} par mois (${money(net * 12)} par an), à partir de ${money(grossMonthly)} brut mensuel.`,
    };
  },
  note: 'Estimation indicative avec un taux moyen de cotisations. Votre fiche de paie dépend de votre statut, de votre convention et de votre situation fiscale.',
});

const salaireHoraire = calcTool({
  id: 'salaire-horaire',
  title: 'Salaire horaire, mensuel, annuel',
  category: CATEGORY,
  icon: 'Clock',
  accent: 'blue',
  description: 'Convertissez un taux horaire en salaire mensuel ou annuel, et inversement.',
  keywords: ['salaire', 'horaire', 'taux horaire', 'mensuel', 'annuel', 'temps de travail', 'heures', 'brut'],
  fields: [
    { id: 'mode', label: 'Je saisis…', type: 'select', default: 'hourly', options: [{ value: 'hourly', label: 'Un taux horaire' }, { value: 'monthly', label: 'Un salaire mensuel' }, { value: 'annual', label: 'Un salaire annuel' }] },
    { id: 'amount', label: 'Montant brut', type: 'number', unit: '€', default: 15, min: 0, step: 0.5 },
    { id: 'hours', label: 'Heures par semaine', type: 'number', unit: 'h', default: 35, min: 1, max: 80, step: 0.5 },
    { id: 'weeks', label: 'Semaines travaillées par an', type: 'number', default: 52, min: 1, max: 52, step: 1 },
  ],
  compute(v) {
    if (![v.amount, v.hours, v.weeks].every(Number.isFinite) || v.amount < 0 || v.hours <= 0 || v.weeks <= 0) return null;
    const annualHours = v.hours * v.weeks;
    let hourly;
    if (v.mode === 'hourly') hourly = v.amount;
    else if (v.mode === 'monthly') hourly = (v.amount * 12) / annualHours;
    else hourly = v.amount / annualHours;
    const monthly = (hourly * annualHours) / 12;
    const annual = hourly * annualHours;
    return {
      label: 'Taux horaire équivalent',
      value: `${money(hourly)} / h`,
      sub: `${fmtFlex(v.hours, 1)} h par semaine · ${fmtFlex(v.weeks, 0)} semaines par an`,
      rows: [
        ['Par heure', money(hourly)],
        ['Par semaine', money(hourly * v.hours)],
        ['Par mois', money(monthly)],
        ['Par an', money(annual), true],
        ['Base annuelle', `${fmtFlex(annualHours, 0)} heures`],
      ],
      copy: `Équivalence : ${money(hourly)} par heure, ${money(monthly)} par mois, ${money(annual)} par an (${fmtFlex(v.hours, 1)} h/semaine).`,
    };
  },
  note: 'Montants bruts, hors primes et heures supplémentaires. La base légale française est souvent 35 h par semaine, mais vérifiez votre contrat.',
});

const heuresSupplementaires = calcTool({
  id: 'heures-supplementaires',
  title: 'Heures supplémentaires',
  category: CATEGORY,
  icon: 'Timer',
  accent: 'red',
  description: 'Calculez le brut et le net indicatif de vos heures majorées.',
  keywords: ['heures supplémentaires', 'heures supplementaires', 'heures sup', 'majoration', '25', '50', 'salaire', 'brut', 'net', 'travail'],
  fields: [
    { id: 'hourly', label: 'Taux horaire brut', type: 'number', unit: '€', default: 15, min: 0, step: 0.5 },
    { id: 'hours', label: 'Heures supplémentaires', type: 'number', unit: 'h', default: 5, min: 0, step: 0.25 },
    { id: 'rateType', label: 'Majoration', type: 'select', default: '25', options: [{ value: '25', label: '25 %' }, { value: '50', label: '50 %' }, { value: '100', label: '100 %' }, { value: 'custom', label: 'Personnalisée' }] },
    { id: 'customRate', label: 'Taux personnalisé', type: 'number', unit: '%', default: 25, min: 0, max: 200, step: 1 },
    { id: 'contrib', label: 'Cotisations pour le net', type: 'number', unit: '%', default: 22, min: 0, max: 100, step: 0.1 },
  ],
  compute(v) {
    if (![v.hourly, v.hours, v.customRate, v.contrib].every(Number.isFinite) || v.hourly < 0 || v.hours < 0) return null;
    const rate = v.rateType === 'custom' ? v.customRate : Number(v.rateType);
    const base = v.hourly * v.hours;
    const uplift = base * (rate / 100);
    const gross = base + uplift;
    const net = gross * (1 - v.contrib / 100);
    return {
      label: 'Total brut des heures',
      value: money(gross),
      sub: `${fmtFlex(v.hours, 2)} h à ${money(v.hourly)}/h, majorées de ${pct(rate)}`,
      rows: [
        ['Salaire de base', money(base)],
        ['Majoration', money(uplift)],
        ['Total brut', money(gross), true],
        ['Net estimé', money(net)],
        ['Taux de cotisations retenu', pct(v.contrib)],
      ],
      copy: `Heures supplémentaires : ${money(gross)} brut (${money(net)} net estimé) pour ${fmtFlex(v.hours, 2)} h à ${money(v.hourly)}/h avec ${pct(rate)} de majoration.`,
    };
  },
  note: 'Le net est une estimation avec le taux de cotisations que vous avez saisi. Les règles de majoration dépendent de votre convention collective.',
});

const congesPayes = calcTool({
  id: 'conges-payes',
  title: 'Congés payés',
  category: CATEGORY,
  icon: 'CalendarDays',
  accent: 'yellow',
  description: 'Estimez les jours ouvrables acquis et leur valeur en euros.',
  keywords: ['congés payés', 'conges payes', 'vacances', 'jours', 'acquisition', 'solde', 'salaire', 'indemnité', 'travail'],
  fields: [
    { id: 'salary', label: 'Salaire brut mensuel', type: 'number', unit: '€', default: 2500, min: 0, step: 10 },
    { id: 'months', label: 'Mois de travail effectif', type: 'number', unit: 'mois', default: 12, min: 0, max: 12, step: 1 },
    { id: 'taken', label: 'Jours déjà pris', type: 'number', unit: 'j', default: 0, min: 0, max: 60, step: 0.5 },
  ],
  compute(v) {
    if (![v.salary, v.months, v.taken].every(Number.isFinite) || v.salary < 0 || v.months < 0 || v.taken < 0) return null;
    const acquired = clamp(v.months, 0, 12) * 2.5;
    const balance = Math.max(0, acquired - v.taken);
    const dayValue = v.salary / 26;
    return {
      label: 'Solde de congés estimé',
      value: `${fmtFlex(balance, 1)} j`,
      sub: `${fmtFlex(acquired, 1)} jours acquis − ${fmtFlex(v.taken, 1)} jours pris`,
      rows: [
        ['Jours acquis', `${fmtFlex(acquired, 1)} jours`],
        ['Jours pris', `${fmtFlex(v.taken, 1)} jours`],
        ['Solde', `${fmtFlex(balance, 1)} jours`, true],
        ['Valeur indicative d’un jour', money(dayValue)],
        ['Valeur du solde', money(balance * dayValue)],
      ],
      copy: `Congés payés : ${fmtFlex(balance, 1)} jours de solde, soit environ ${money(balance * dayValue)}.`,
    };
  },
  note: 'Base indicative de 2,5 jours ouvrables par mois de travail effectif (30 jours par an). Les règles d’acquisition et l’indemnité peuvent varier selon votre situation.',
});

const prime = calcTool({
  id: 'prime',
  title: 'Calcul d’une prime',
  category: CATEGORY,
  icon: 'BadgePercent',
  accent: 'blue',
  description: 'Calculez une prime en pourcentage du salaire ou en montant fixe, avec le net estimé.',
  keywords: ['prime', 'bonus', 'pourcentage', 'salaire', 'brut', 'net', 'récompense', 'treizième mois'],
  fields: [
    { id: 'salary', label: 'Salaire brut mensuel', type: 'number', unit: '€', default: 2500, min: 0, step: 10 },
    { id: 'mode', label: 'Type de prime', type: 'select', default: 'percent', options: [{ value: 'percent', label: 'Pourcentage du salaire' }, { value: 'fixed', label: 'Montant fixe' }] },
    { id: 'value', label: 'Valeur', type: 'number', default: 10, min: 0, step: 0.5 },
    { id: 'contrib', label: 'Cotisations pour le net', type: 'number', unit: '%', default: 22, min: 0, max: 100, step: 0.1 },
  ],
  compute(v) {
    if (![v.salary, v.value, v.contrib].every(Number.isFinite) || v.salary < 0 || v.value < 0) return null;
    const gross = v.mode === 'percent' ? v.salary * (v.value / 100) : v.value;
    const net = gross * (1 - v.contrib / 100);
    return {
      label: 'Prime brute',
      value: money(gross),
      sub: v.mode === 'percent' ? `${pct(v.value)} de ${money(v.salary)}` : 'Montant fixe saisi',
      rows: [
        ['Salaire de référence', money(v.salary)],
        ['Prime brute', money(gross)],
        ['Cotisations estimées', money(gross - net)],
        ['Prime nette estimée', money(net), true],
      ],
      copy: `Prime brute : ${money(gross)} (${money(net)} net estimé).`,
    };
  },
  note: 'Le net est une estimation avec le taux de cotisations saisi. Le régime fiscal et social d’une prime dépend de sa nature.',
});

/* ============================== Épargne & crédit ========================= */

const interetsComposes = calcTool({
  id: 'interets-composes',
  title: 'Intérêts composés',
  category: CATEGORY,
  icon: 'TrendingUp',
  accent: 'yellow',
  description: 'Voyez ce que deviennent vos versements quand les intérêts s’ajoutent au capital.',
  keywords: ['intérêts composés', 'interets composes', 'épargne', 'epargne', 'placement', 'capital', 'rendement', 'versement', 'projection'],
  fields: [
    { id: 'initial', label: 'Capital initial', type: 'number', unit: '€', default: 1000, min: 0, step: 100 },
    { id: 'monthly', label: 'Versement mensuel', type: 'number', unit: '€', default: 100, min: 0, step: 10 },
    { id: 'years', label: 'Durée', type: 'number', unit: 'ans', default: 10, min: 0, max: 60, step: 1 },
    { id: 'rate', label: 'Rendement annuel', type: 'number', unit: '%', default: 4, min: 0, max: 30, step: 0.1 },
  ],
  compute(v) {
    if (![v.initial, v.monthly, v.years, v.rate].every(Number.isFinite) || v.initial < 0 || v.monthly < 0 || v.years < 0) return null;
    const result = savingsProjection(v.initial, v.monthly, v.years, v.rate);
    return {
      label: 'Capital final estimé',
      value: money(result.final),
      sub: `dans ${fmtFlex(v.years, 0)} an${v.years > 1 ? 's' : ''}, avec ${pct(v.rate)} par an`,
      rows: [
        ['Total versé', money(result.contributed)],
        ['Intérêts estimés', money(result.interest)],
        ['Capital final', money(result.final), true],
        ['Versements totaux', `${fmtFlex(result.months, 0)} mois`],
      ],
      copy: `Capital estimé : ${money(result.final)} dans ${fmtFlex(v.years, 0)} ans (versements : ${money(result.contributed)}, intérêts : ${money(result.interest)}).`,
    };
  },
  note: 'Projection à rendement constant, hors fiscalité et inflation. Les performances passées ne garantissent pas les rendements futurs.',
});

const remboursement = calcTool({
  id: 'remboursement',
  title: 'Remboursement d’un crédit',
  category: CATEGORY,
  icon: 'Landmark',
  accent: 'blue',
  description: 'Retrouvez la mensualité, le coût total et la date de fin d’un crédit.',
  keywords: ['remboursement', 'crédit', 'credit', 'prêt', 'pret', 'mensualité', 'mensualite', 'intérêts', 'date de fin', 'banque'],
  fields: [
    { id: 'amount', label: 'Montant emprunté', type: 'number', unit: '€', default: 15000, min: 0, step: 100 },
    { id: 'rate', label: 'Taux annuel', type: 'number', unit: '%', default: 4.5, min: 0, max: 30, step: 0.05 },
    { id: 'years', label: 'Durée', type: 'number', unit: 'ans', default: 5, min: 0.5, max: 50, step: 0.5 },
    { id: 'start', label: 'Début du prêt', type: 'date', default: todayISO() },
  ],
  compute(v) {
    if (![v.amount, v.rate, v.years].every(Number.isFinite) || v.amount <= 0 || v.years <= 0) return null;
    const result = loanPayment(v.amount, v.rate, v.years);
    const end = v.start ? addDateDuration(v.start, result.months, 'months') : null;
    return {
      label: 'Mensualité estimée',
      value: money(result.monthly),
      sub: `${result.months} mois · ${v.rate === 0 ? 'sans intérêts' : `taux de ${pct(v.rate)}`}`,
      rows: [
        ['Montant emprunté', money(v.amount)],
        ['Coût des intérêts', money(result.interest)],
        ['Total remboursé', money(result.total)],
        ['Fin estimée', end ? formatFrenchDate(end) : '—', true],
      ],
      copy: `Mensualité : ${money(result.monthly)} pendant ${result.months} mois. Coût total : ${money(result.total)}, dont ${money(result.interest)} d’intérêts.`,
    };
  },
  note: 'Mensualités constantes, hors frais de dossier et assurance. Vérifiez les conditions exactes dans votre offre de prêt.',
});

const capaciteEmprunt = calcTool({
  id: 'capacite-emprunt',
  title: 'Capacité d’emprunt',
  category: CATEGORY,
  icon: 'Scale',
  accent: 'yellow',
  description: 'Estimez le capital que vous pouvez emprunter selon vos revenus et vos charges.',
  keywords: ['capacité d’emprunt', 'capacite emprunt', 'emprunt', 'crédit', 'credit', 'revenus', 'charges', 'taux d’endettement', 'banque', 'immobilier'],
  fields: [
    { id: 'income', label: 'Revenus nets mensuels', type: 'number', unit: '€', default: 3500, min: 0, step: 50 },
    { id: 'charges', label: 'Charges mensuelles', type: 'number', unit: '€', default: 500, min: 0, step: 50 },
    { id: 'ratio', label: 'Taux d’endettement maximal', type: 'number', unit: '%', default: 35, min: 1, max: 60, step: 1 },
    { id: 'rate', label: 'Taux annuel', type: 'number', unit: '%', default: 3.5, min: 0, max: 30, step: 0.05 },
    { id: 'years', label: 'Durée', type: 'number', unit: 'ans', default: 20, min: 1, max: 50, step: 1 },
  ],
  compute(v) {
    if (![v.income, v.charges, v.ratio, v.rate, v.years].every(Number.isFinite) || v.income <= 0 || v.charges < 0 || v.years <= 0) return null;
    const maxMonthly = v.income * (v.ratio / 100) - v.charges;
    if (maxMonthly <= 0) {
      return {
        label: 'Capacité d’emprunt',
        value: '—',
        sub: 'Vos charges atteignent déjà le seuil choisi. Réduisez-les ou augmentez vos revenus pour dégager une capacité.',
        rows: [['Mensualité maximale', money(maxMonthly)], ['Seuil retenu', pct(v.ratio)]],
      };
    }
    const monthlyRate = v.rate / 100 / 12;
    const months = Math.round(v.years * 12);
    const principal = monthlyRate === 0 ? maxMonthly * months : (maxMonthly * (1 - Math.pow(1 + monthlyRate, -months))) / monthlyRate;
    const total = maxMonthly * months;
    return {
      label: 'Capacité d’emprunt estimée',
      value: money(principal),
      sub: `avec une mensualité maximale de ${money(maxMonthly)}`,
      rows: [
        ['Mensualité maximale', money(maxMonthly)],
        ['Charges existantes', money(v.charges)],
        ['Capital estimé', money(principal), true],
        ['Coût total du crédit', money(total)],
        ['Taux d’endettement retenu', pct(v.ratio)],
      ],
      copy: `Capacité d’emprunt estimée : ${money(principal)} sur ${fmtFlex(v.years, 0)} ans, avec une mensualité maximale de ${money(maxMonthly)}.`,
    };
  },
  note: 'Estimation hors assurance, frais et apport. Le taux d’endettement de 35 % est un repère fréquent, pas une règle universelle.',
});

const tauxEndettement = calcTool({
  id: 'taux-endettement',
  title: 'Taux d’endettement',
  category: CATEGORY,
  icon: 'Gauge',
  accent: 'red',
  description: 'Comparez vos charges mensuelles à vos revenus et voyez la marge restante.',
  keywords: ['taux d’endettement', 'taux endettement', 'endettement', 'charges', 'revenus', 'crédit', 'credit', '35', 'banque'],
  fields: [
    { id: 'income', label: 'Revenus nets mensuels', type: 'number', unit: '€', default: 3000, min: 0, step: 50 },
    { id: 'charges', label: 'Charges mensuelles', type: 'number', unit: '€', default: 900, min: 0, step: 50 },
  ],
  compute(v) {
    if (![v.income, v.charges].every(Number.isFinite) || v.income <= 0 || v.charges < 0) return null;
    const ratio = (v.charges / v.income) * 100;
    const threshold = 35;
    const margin = v.income * (threshold / 100) - v.charges;
    return {
      label: 'Taux d’endettement',
      value: pct(ratio),
      sub: ratio <= threshold ? 'Dans le repère des 35 %' : 'Au-dessus du repère des 35 %',
      rows: [
        ['Charges mensuelles', money(v.charges)],
        ['Revenus nets', money(v.income)],
        ['Seuil de repère', pct(threshold)],
        ['Marge sous le seuil', money(margin), true],
      ],
      copy: `Taux d’endettement : ${pct(ratio)} (charges ${money(v.charges)} pour ${money(v.income)} de revenus).`,
    };
  },
  note: 'Le seuil de 35 % est un repère utilisé par les banques. Les assurances et certains crédits peuvent être comptés différemment.',
});

/* ============================ Prix & livraison =========================== */

const PRICE_UNITS = [
  { id: 'kg', label: 'Kilogrammes (kg)', dim: 'masse', base: 1, baseLabel: 'kg' },
  { id: 'g', label: 'Grammes (g)', dim: 'masse', base: 0.001, baseLabel: 'kg' },
  { id: 'l', label: 'Litres (L)', dim: 'volume', base: 1, baseLabel: 'L' },
  { id: 'ml', label: 'Millilitres (ml)', dim: 'volume', base: 0.001, baseLabel: 'L' },
  { id: 'unite', label: 'Unités / pièces', dim: 'unite', base: 1, baseLabel: 'unité' },
];

const comparateurPrix = calcTool({
  id: 'comparateur-prix',
  title: 'Comparateur de prix au kilo ou au litre',
  category: CATEGORY,
  icon: 'Scale',
  accent: 'blue',
  description: 'Comparez deux produits de formats différents grâce à leur prix au kilo, au litre ou à l’unité.',
  keywords: ['comparateur', 'prix', 'kilo', 'litre', 'prix au kilo', 'prix au litre', 'format', 'quantité', 'économies', 'courses', 'shopping'],
  fields: [
    { id: 'priceA', label: 'Prix du produit A', type: 'number', unit: '€', default: 3.5, min: 0, step: 0.01 },
    { id: 'qtyA', label: 'Quantité du produit A', type: 'number', default: 1, min: 0, step: 0.01 },
    { id: 'unitA', label: 'Unité du produit A', type: 'select', default: 'kg', options: PRICE_UNITS },
    { id: 'priceB', label: 'Prix du produit B', type: 'number', unit: '€', default: 5.2, min: 0, step: 0.01 },
    { id: 'qtyB', label: 'Quantité du produit B', type: 'number', default: 1.5, min: 0, step: 0.01 },
    { id: 'unitB', label: 'Unité du produit B', type: 'select', default: 'kg', options: PRICE_UNITS },
  ],
  compute(v) {
    if (![v.priceA, v.qtyA, v.priceB, v.qtyB].every(Number.isFinite) || v.priceA < 0 || v.priceB < 0 || v.qtyA <= 0 || v.qtyB <= 0) return null;
    const a = PRICE_UNITS.find((u) => u.id === v.unitA);
    const b = PRICE_UNITS.find((u) => u.id === v.unitB);
    if (!a || !b) return null;
    if (a.dim !== b.dim) {
      return {
        label: 'Comparaison impossible',
        value: '—',
        sub: 'Choisissez deux unités de même nature (poids avec poids, volume avec volume, ou unités avec unités).',
        rows: [],
      };
    }
    const perA = v.priceA / (v.qtyA * a.base);
    const perB = v.priceB / (v.qtyB * b.base);
    const diff = Math.abs(perA - perB);
    const cheaper = perA < perB ? 'A' : perB < perA ? 'B' : null;
    const percent = Math.max(perA, perB) > 0 ? (diff / Math.max(perA, perB)) * 100 : 0;
    return {
      label: 'Meilleur prix',
      value: cheaper ? `Produit ${cheaper}` : 'Prix équivalents',
      sub: cheaper ? `Le produit ${cheaper} revient à ${money(Math.min(perA, perB))} / ${a.baseLabel}` : `Les deux reviennent à ${money(perA)} / ${a.baseLabel}`,
      rows: [
        [`Produit A (${money(perA)} / ${a.baseLabel})`, money(v.priceA)],
        [`Produit B (${money(perB)} / ${b.baseLabel})`, money(v.priceB)],
        ['Écart au kilo/litre/unité', money(diff)],
        ['Écart relatif', pct(percent)],
        ['Meilleur choix', cheaper ? `Produit ${cheaper}` : 'Égalité', true],
      ],
      copy: cheaper
        ? `Le produit ${cheaper} est le moins cher : ${money(Math.min(perA, perB))} / ${a.baseLabel} contre ${money(Math.max(perA, perB))} / ${a.baseLabel} (${pct(percent)} moins cher).`
        : `Les deux produits reviennent au même prix : ${money(perA)} / ${a.baseLabel}.`,
    };
  },
  note: 'Le prix au kilo/litre permet de comparer des formats différents. Vérifiez aussi la qualité, les promotions et les frais de livraison.',
});

const fraisLivraison = calcTool({
  id: 'frais-livraison',
  title: 'Frais de livraison',
  category: CATEGORY,
  icon: 'Truck',
  accent: 'yellow',
  description: 'Ajoutez les frais de port et voyez s’il vous manque quelque chose pour la livraison gratuite.',
  keywords: ['livraison', 'frais de port', 'frais de livraison', 'seuil', 'gratuite', 'panier', 'commande', 'shopping', 'total'],
  fields: [
    { id: 'cart', label: 'Montant du panier', type: 'number', unit: '€', default: 42, min: 0, step: 0.01 },
    { id: 'shipping', label: 'Frais de livraison', type: 'number', unit: '€', default: 4.9, min: 0, step: 0.01 },
    { id: 'threshold', label: 'Livraison gratuite à partir de', type: 'number', unit: '€', default: 50, min: 0, step: 1 },
  ],
  compute(v) {
    if (![v.cart, v.shipping, v.threshold].every(Number.isFinite) || v.cart < 0 || v.shipping < 0 || v.threshold < 0) return null;
    const free = v.threshold > 0 && v.cart >= v.threshold;
    const applied = free ? 0 : v.shipping;
    const total = v.cart + applied;
    const missing = free ? 0 : Math.max(0, v.threshold - v.cart);
    return {
      label: 'Total à payer',
      value: money(total),
      sub: free ? 'Livraison gratuite appliquée' : `dont ${money(applied)} de livraison`,
      rows: [
        ['Panier', money(v.cart)],
        ['Frais appliqués', money(applied)],
        ['Seuil de gratuité', money(v.threshold)],
        ['Manque pour la gratuité', free ? 'Atteint' : money(missing), true],
      ],
      copy: `Total avec livraison : ${money(total)}. ${free ? 'La livraison est gratuite.' : `Il manque ${money(missing)} pour atteindre la livraison gratuite.`}`,
    };
  },
  note: 'Certains sites calculent les frais après remises ou hors articles lourds. Vérifiez le total avant de valider la commande.',
});

/* =============================== Vacances ================================ */

const budgetVacances = calcTool({
  id: 'budget-vacances',
  title: 'Budget vacances',
  category: CATEGORY,
  icon: 'Plane',
  accent: 'red',
  description: 'Estimez le coût complet d’un séjour et le budget à prévoir par personne.',
  keywords: ['vacances', 'budget', 'voyage', 'séjour', 'sejour', 'hôtel', 'hotel', 'repas', 'transport', 'personnes', 'partir'],
  fields: [
    { id: 'transport', label: 'Transport aller-retour (total)', type: 'number', unit: '€', default: 300, min: 0, step: 10 },
    { id: 'lodging', label: 'Hébergement par nuit', type: 'number', unit: '€', default: 80, min: 0, step: 5 },
    { id: 'nights', label: 'Nombre de nuits', type: 'number', default: 7, min: 0, max: 365, step: 1 },
    { id: 'food', label: 'Repas par jour et par personne', type: 'number', unit: '€', default: 30, min: 0, step: 5 },
    { id: 'activities', label: 'Activités par jour et par personne', type: 'number', unit: '€', default: 15, min: 0, step: 5 },
    { id: 'days', label: 'Nombre de jours', type: 'number', default: 8, min: 0, max: 365, step: 1 },
    { id: 'people', label: 'Nombre de personnes', type: 'number', default: 2, min: 1, max: 30, step: 1 },
    { id: 'extras', label: 'Autres frais', type: 'number', unit: '€', default: 100, min: 0, step: 10 },
  ],
  compute(v) {
    if (![v.transport, v.lodging, v.nights, v.food, v.activities, v.days, v.people, v.extras].every(Number.isFinite)) return null;
    if (v.people < 1 || v.nights < 0 || v.days < 0) return null;
    const lodging = v.lodging * v.nights;
    const food = v.food * v.days * v.people;
    const activities = v.activities * v.days * v.people;
    const total = v.transport + lodging + food + activities + v.extras;
    return {
      label: 'Budget total du séjour',
      value: money(total),
      sub: `${money(total / v.people)} par personne`,
      rows: [
        ['Transport', money(v.transport)],
        ['Hébergement', money(lodging)],
        ['Repas', money(food)],
        ['Activités', money(activities)],
        ['Autres frais', money(v.extras)],
        ['Total', money(total), true],
      ],
      copy: `Budget vacances : ${money(total)} pour ${fmtFlex(v.people, 0)} personne${v.people > 1 ? 's' : ''}, soit ${money(total / v.people)} par personne.`,
    };
  },
  note: 'Estimation indicative. Prévoyez une marge pour les imprévus, les pourboires et les variations de prix.',
});

const objectifEpargne = calcTool({
  id: 'objectif-epargne',
  title: 'Objectif d’épargne',
  category: CATEGORY,
  icon: 'Target',
  accent: 'blue',
  description: 'Fixez un objectif, votre versement mensuel et découvrez quand vous pourriez l’atteindre.',
  keywords: ['objectif', 'épargne', 'epargne', 'but', 'projet', 'versement', 'mensuel', 'date', 'progression', 'économiser'],
  fields: [
    { id: 'target', label: 'Objectif à atteindre', type: 'number', unit: '€', default: 5000, min: 1, step: 100 },
    { id: 'saved', label: 'Déjà épargné', type: 'number', unit: '€', default: 500, min: 0, step: 50 },
    { id: 'monthly', label: 'Versement mensuel', type: 'number', unit: '€', default: 150, min: 0, step: 10 },
    { id: 'rate', label: 'Rendement annuel estimé', type: 'number', unit: '%', default: 2, min: 0, max: 30, step: 0.1 },
  ],
  compute(v) {
    if (![v.target, v.saved, v.monthly, v.rate].every(Number.isFinite) || v.target <= 0 || v.saved < 0 || v.monthly < 0) return null;
    const progress = Math.min(100, (v.saved / v.target) * 100);
    if (v.saved >= v.target) {
      return {
        label: 'Objectif déjà atteint',
        value: '100 %',
        sub: `${money(v.saved)} épargnés pour un objectif de ${money(v.target)}`,
        rows: [['Objectif', money(v.target)], ['Déjà épargné', money(v.saved)], ['Progression', '100 %', true]],
        copy: `Objectif atteint : ${money(v.saved)} épargnés pour ${money(v.target)}.`,
      };
    }
    if (v.monthly <= 0 && v.rate <= 0) {
      return {
        label: 'Objectif d’épargne',
        value: '—',
        sub: 'Avec un versement nul et aucun rendement, l’objectif ne peut pas être atteint.',
        rows: [['Objectif', money(v.target)], ['Déjà épargné', money(v.saved)], ['Progression', pct(progress), true]],
      };
    }
    let balance = v.saved;
    let months = 0;
    const monthlyRate = v.rate / 100 / 12;
    while (balance < v.target && months < 1200) {
      balance = balance * (1 + monthlyRate) + v.monthly;
      months += 1;
    }
    const reached = balance >= v.target;
    const date = reached ? addDateDuration(todayISO(), months, 'months') : null;
    const contributed = v.saved + v.monthly * months;
    const interest = balance - contributed;
    return {
      label: reached ? 'Objectif atteint dans' : 'Objectif d’épargne',
      value: reached ? `${months} mois` : 'Plus de 100 ans',
      sub: reached ? `soit ${formatFrenchDate(date)}` : `Progression actuelle : ${pct(progress)}`,
      rows: [
        ['Objectif', money(v.target)],
        ['Déjà épargné', money(v.saved)],
        ['Progression actuelle', pct(progress)],
        ['Versements prévus', money(contributed)],
        ['Intérêts estimés', money(interest)],
        ['Date estimée', date ? formatFrenchDate(date) : '—', true],
      ],
      copy: reached
        ? `Objectif de ${money(v.target)} atteint en ${months} mois, vers ${formatFrenchDate(date)} (${money(contributed)} versés, ${money(interest)} d’intérêts estimés).`
        : `Objectif de ${money(v.target)} non atteint dans les 100 prochaines années avec ces versements.`,
    };
  },
  note: 'Projection à rendement constant. Les versements sont supposés effectués en fin de mois. Les intérêts réels varient.',
});

/* ============================ Entreprise & marge ========================= */

const margeCommerciale = calcTool({
  id: 'marge-commerciale',
  title: 'Marge commerciale',
  category: CATEGORY,
  icon: 'Store',
  accent: 'yellow',
  description: 'Calculez la marge, le taux de marge et le taux de marque d’un produit.',
  keywords: ['marge', 'commerciale', 'taux de marge', 'taux de marque', 'prix d’achat', 'prix de vente', 'bénéfice', 'entreprise', 'commerce'],
  fields: [
    { id: 'cost', label: 'Prix d’achat ou coût', type: 'number', unit: '€', default: 20, min: 0, step: 0.01 },
    { id: 'sale', label: 'Prix de vente', type: 'number', unit: '€', default: 50, min: 0, step: 0.01 },
  ],
  compute(v) {
    if (![v.cost, v.sale].every(Number.isFinite) || v.cost <= 0 || v.sale < 0) return null;
    const margin = v.sale - v.cost;
    const marginRate = (margin / v.cost) * 100;
    const markupRate = v.sale > 0 ? (margin / v.sale) * 100 : 0;
    return {
      label: 'Marge unitaire',
      value: money(margin),
      sub: `Taux de marge : ${pct(marginRate)} · Taux de marque : ${pct(markupRate)}`,
      rows: [
        ['Prix d’achat', money(v.cost)],
        ['Prix de vente', money(v.sale)],
        ['Marge', money(margin), true],
        ['Taux de marge (marge / achat)', pct(marginRate)],
        ['Taux de marque (marge / vente)', pct(markupRate)],
      ],
      copy: `Marge : ${money(margin)} pour un achat à ${money(v.cost)} et une vente à ${money(v.sale)} (taux de marge ${pct(marginRate)}, taux de marque ${pct(markupRate)}).`,
    };
  },
  note: 'La marge ne tient pas compte des frais de livraison, de stockage, de marketing ou des taxes. Le taux de marge se calcule sur le coût ; le taux de marque sur le prix de vente.',
});

const benefices = calcTool({
  id: 'benefices',
  title: 'Bénéfice et marge nette',
  category: CATEGORY,
  icon: 'TrendingUp',
  accent: 'blue',
  description: 'Comparez chiffre d’affaires et coûts pour voir le bénéfice et la marge nette.',
  keywords: ['bénéfice', 'benefice', 'bénéfices', 'marge nette', 'chiffre d’affaires', 'coûts', 'couts', 'entreprise', 'rentabilité', 'résultat'],
  fields: [
    { id: 'revenue', label: 'Chiffre d’affaires', type: 'number', unit: '€', default: 10000, min: 0, step: 100 },
    { id: 'costs', label: 'Coûts totaux', type: 'number', unit: '€', default: 7500, min: 0, step: 100 },
  ],
  compute(v) {
    if (![v.revenue, v.costs].every(Number.isFinite) || v.revenue < 0 || v.costs < 0) return null;
    const profit = v.revenue - v.costs;
    const margin = v.revenue > 0 ? (profit / v.revenue) * 100 : null;
    return {
      label: 'Bénéfice',
      value: money(profit),
      sub: profit >= 0 ? 'Résultat bénéficiaire' : 'Résultat déficitaire',
      rows: [
        ['Chiffre d’affaires', money(v.revenue)],
        ['Coûts totaux', money(v.costs)],
        ['Bénéfice', money(profit), true],
        ['Marge nette', margin === null ? '—' : pct(margin)],
      ],
      copy: `Bénéfice : ${money(profit)} pour ${money(v.revenue)} de chiffre d’affaires et ${money(v.costs)} de coûts${margin === null ? '' : ` (marge nette ${pct(margin)})`}.`,
    };
  },
  note: 'Calcul simplifié hors impôts, amortissements et charges exceptionnelles. Pour une comptabilité officielle, consultez un professionnel.',
});

/* ============================== Dettes =================================== */

const gestionnaireDettes = {
  id: 'gestionnaire-dettes',
  title: 'Gestionnaire de dettes',
  category: CATEGORY,
  icon: 'ListChecks',
  accent: 'red',
  description: 'Listez vos dettes, leurs taux et leurs mensualités pour y voir plus clair.',
  keywords: ['dettes', 'gestionnaire', 'crédits', 'credits', 'remboursement', 'mensualité', 'taux', 'endettement', 'liste', 'argent'],
  render() {
    return `
      <div class="fin-debts">
        <div class="stat-grid" data-debts="stats" aria-live="polite"></div>
        <form class="fin-entry fin-entry--wide" data-debts="form" autocomplete="off">
          <h3>${icon('Plus')} Ajouter une dette</h3>
          <div class="field-row field-row--3">
            <div class="field">
              <label for="debt-name">Nom du crédit</label>
              <input class="input" id="debt-name" data-debts="name" type="text" placeholder="Ex. : crédit auto" maxlength="80" />
            </div>
            <div class="field">
              <label for="debt-balance">Capital restant dû</label>
              <div class="control"><input class="input" id="debt-balance" data-debts="balance" type="number" inputmode="decimal" min="0" step="any" placeholder="5 000" /><span class="control__suffix">€</span></div>
            </div>
            <div class="field">
              <label for="debt-rate">Taux annuel</label>
              <div class="control"><input class="input" id="debt-rate" data-debts="rate" type="number" inputmode="decimal" min="0" step="0.01" placeholder="4,5" /><span class="control__suffix">%</span></div>
            </div>
            <div class="field">
              <label for="debt-min">Mensualité minimale</label>
              <div class="control"><input class="input" id="debt-min" data-debts="minimum" type="number" inputmode="decimal" min="0" step="any" placeholder="150" /><span class="control__suffix">€</span></div>
            </div>
          </div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter la dette</span></button>
        </form>
        <div data-debts="table"></div>
        <p class="hint">Les données restent dans ce navigateur. Cette liste ne remplace pas un conseil financier personnalisé.</p>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-debts="${name}"]`);
    const key = 'boussole:tool:gestionnaire-dettes:v1';
    let debts = readStore(key, []);
    if (!Array.isArray(debts)) debts = [];
    const save = () => writeStore(key, debts);

    function render() {
      const total = debts.reduce((sum, item) => sum + (Number(item.balance) || 0), 0);
      const minimum = debts.reduce((sum, item) => sum + (Number(item.minimum) || 0), 0);
      const weighted = total > 0 ? debts.reduce((sum, item) => sum + (Number(item.balance) || 0) * (Number(item.rate) || 0), 0) / total : 0;
      q('stats').innerHTML = [
        [money(total), 'Capital restant dû'],
        [money(minimum), 'Mensualités minimales'],
        [pct(weighted), 'Taux moyen pondéré'],
      ].map(([value, label]) => `<div class="stat-tile"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join('');
      q('table').innerHTML = debts.length
        ? `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>Dette</th><th>Capital</th><th>Taux</th><th>Minimum</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>${debts.map((item) => `<tr>
              <td>${escapeHtml(item.name)}</td>
              <td>${money(Number(item.balance) || 0)}</td>
              <td>${pct(Number(item.rate) || 0)}</td>
              <td>${money(Number(item.minimum) || 0)}</td>
              <td><button type="button" class="tracker-del" data-debt-remove="${escapeHtml(item.id)}" aria-label="Supprimer ${escapeHtml(item.name)}" title="Supprimer">${icon('X')}</button></td>
            </tr>`).join('')}</tbody>
          </table></div>`
        : '<p class="tracker-empty">Aucune dette saisie. Ajoutez votre première ligne ci-dessus.</p>';
      root.querySelectorAll('[data-debt-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          debts = debts.filter((item) => item.id !== btn.dataset.debtRemove);
          save();
          render();
        });
      });
    }

    q('form').addEventListener('submit', (event) => {
      event.preventDefault();
      const name = q('name').value.trim();
      const balance = num(q('balance').value);
      const rate = num(q('rate').value);
      const minimum = num(q('minimum').value);
      if (!name || !Number.isFinite(balance) || balance < 0 || !Number.isFinite(rate) || rate < 0 || !Number.isFinite(minimum) || minimum < 0) {
        showToast('Complétez le nom, le capital, le taux et la mensualité.');
        return;
      }
      debts.push({ id: uid('debt'), name, balance, rate, minimum });
      save();
      event.currentTarget.reset();
      render();
    });
    render();
  },
};

/* ============================ Abonnements ================================ */

const suiviAbonnements = {
  id: 'suivi-abonnements',
  title: 'Suivi des abonnements',
  category: CATEGORY,
  icon: 'CalendarClock',
  accent: 'yellow',
  description: 'Recensez vos abonnements et visualisez leur coût mensuel et annuel.',
  keywords: ['abonnements', 'suivi', 'mensuel', 'annuel', 'streaming', 'téléphone', 'internet', 'budget', 'dépenses', 'contrats'],
  render() {
    return `
      <div class="fin-subs">
        <div class="stat-grid" data-subs="stats" aria-live="polite"></div>
        <form class="fin-entry fin-entry--wide" data-subs="form" autocomplete="off">
          <h3>${icon('Plus')} Ajouter un abonnement</h3>
          <div class="field-row field-row--3">
            <div class="field">
              <label for="sub-name">Nom</label>
              <input class="input" id="sub-name" data-subs="name" type="text" placeholder="Ex. : streaming" maxlength="80" />
            </div>
            <div class="field">
              <label for="sub-price">Prix</label>
              <div class="control"><input class="input" id="sub-price" data-subs="price" type="number" inputmode="decimal" min="0" step="any" placeholder="12,99" /><span class="control__suffix">€</span></div>
            </div>
            <div class="field">
              <label for="sub-cycle">Facturation</label>
              <div class="select-wrap">
                <select class="select" id="sub-cycle" data-subs="cycle">
                  <option value="monthly">Chaque mois</option>
                  <option value="yearly">Chaque année</option>
                </select>
                ${icon('ChevronDown')}
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn--ink">${icon('Plus')}<span>Ajouter l’abonnement</span></button>
        </form>
        <div data-subs="table"></div>
        <p class="hint">Le coût annuel est calculé à partir du prix et du cycle choisis. Les données restent sur cet appareil.</p>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-subs="${name}"]`);
    const key = 'boussole:tool:suivi-abonnements:v1';
    let items = readStore(key, []);
    if (!Array.isArray(items)) items = [];
    const save = () => writeStore(key, items);

    function monthlyOf(item) {
      return item.cycle === 'yearly' ? (Number(item.price) || 0) / 12 : (Number(item.price) || 0);
    }

    function render() {
      const monthly = items.reduce((sum, item) => sum + monthlyOf(item), 0);
      const yearly = monthly * 12;
      q('stats').innerHTML = [
        [money(monthly), 'Par mois'],
        [money(yearly), 'Par an'],
        [String(items.length), items.length > 1 ? 'Abonnements' : 'Abonnement'],
      ].map(([value, label]) => `<div class="stat-tile"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join('');
      q('table').innerHTML = items.length
        ? `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>Abonnement</th><th>Prix</th><th>Cycle</th><th>Par mois</th><th>Par an</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>${items.map((item) => `<tr>
              <td>${escapeHtml(item.name)}</td>
              <td>${money(Number(item.price) || 0)}</td>
              <td>${item.cycle === 'yearly' ? 'Annuel' : 'Mensuel'}</td>
              <td>${money(monthlyOf(item))}</td>
              <td>${money(monthlyOf(item) * 12)}</td>
              <td><button type="button" class="tracker-del" data-sub-remove="${escapeHtml(item.id)}" aria-label="Supprimer ${escapeHtml(item.name)}" title="Supprimer">${icon('X')}</button></td>
            </tr>`).join('')}</tbody>
          </table></div>`
        : '<p class="tracker-empty">Aucun abonnement saisi. Ajoutez le premier ci-dessus.</p>';
      root.querySelectorAll('[data-sub-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          items = items.filter((item) => item.id !== btn.dataset.subRemove);
          save();
          render();
        });
      });
    }

    q('form').addEventListener('submit', (event) => {
      event.preventDefault();
      const name = q('name').value.trim();
      const price = num(q('price').value);
      if (!name || !Number.isFinite(price) || price < 0) {
        showToast('Indiquez un nom et un prix valides.');
        return;
      }
      items.push({ id: uid('sub'), name, price, cycle: q('cycle').value });
      save();
      event.currentTarget.reset();
      render();
    });
    render();
  },
};

export const financeTools = [
  budgetMensuel,
  suiviDepenses,
  suiviRevenus,
  salaireBrutNet,
  salaireHoraire,
  heuresSupplementaires,
  congesPayes,
  prime,
  interetsComposes,
  remboursement,
  capaciteEmprunt,
  tauxEndettement,
  comparateurPrix,
  fraisLivraison,
  budgetVacances,
  objectifEpargne,
  margeCommerciale,
  benefices,
  gestionnaireDettes,
  suiviAbonnements,
];
