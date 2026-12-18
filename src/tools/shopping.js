import {
  calcTool, uid,
} from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import {
  icon, fmtFlex, money, escapeHtml, showToast, copyText,
} from '../lib/ui.js';
import {
  parseISODate, addDateDuration, daysBetween, formatFrenchDate, todayISO,
} from '../lib/calc.js';
import './shopping.css';

/* ------------------------------- Prix final ------------------------------ */

const prixFinal = calcTool({
  id: 'prix-final',
  title: 'Prix final d’un achat',
  category: 'Shopping & consommation',
  icon: 'ShoppingBag',
  accent: 'red',
  description: 'Ajoutez remise, livraison et TVA pour connaître le vrai prix à payer.',
  keywords: ['prix final', 'prix', 'remise', 'livraison', 'tva', 'total', 'achat', 'panier', 'shopping'],
  resultLabel: 'Prix final',
  fields: [
    { id: 'price', label: 'Prix affiché', type: 'number', default: 89.9, min: 0, unit: '€' },
    { id: 'discount', label: 'Remise', type: 'number', default: 20, min: 0, max: 100, unit: '%' },
    { id: 'shipping', label: 'Frais de livraison', type: 'number', default: 4.9, min: 0, unit: '€' },
    { id: 'withVat', label: 'Ajouter la TVA au total', type: 'checkbox', default: false },
    { id: 'vat', label: 'Taux de TVA', type: 'number', default: 20, min: 0, max: 100, unit: '%' },
  ],
  note: 'La remise s’applique au prix affiché. La TVA, si vous l’activez, s’applique au prix remisé et aux frais de livraison.',
  compute(v) {
    const price = Number(v.price);
    const discount = Number(v.discount);
    const shipping = Number(v.shipping);
    const vatRate = Number(v.vat);
    if (![price, discount, shipping, vatRate].every(Number.isFinite) || price < 0 || discount < 0 || discount > 100 || shipping < 0 || vatRate < 0) return null;
    const discounted = price * (1 - discount / 100);
    const subtotal = discounted + shipping;
    const vat = v.withVat ? (subtotal * vatRate) / 100 : 0;
    const final = subtotal + vat;
    const saved = price - discounted;
    return {
      value: money(final),
      sub: `${money(discounted)} après remise + ${money(shipping)} de livraison${v.withVat ? ` + ${money(vat)} de TVA` : ''}`,
      rows: [
        ['Prix affiché', money(price)],
        [`Remise (${fmtFlex(discount, 2)} %)`, `− ${money(saved)}`],
        ['Prix remisé', money(discounted)],
        ['Livraison', money(shipping)],
        ...(v.withVat ? [[`TVA (${fmtFlex(vatRate, 2)} %)`, money(vat)]] : []),
        ['Prix final', money(final), true],
      ],
      copy: `Prix final : ${money(final)} (remise ${fmtFlex(discount, 2)} %, livraison ${money(shipping)}${v.withVat ? `, TVA ${fmtFlex(vatRate, 2)} %` : ''}).`,
    };
  },
});

/* --------------------------- Budget shopping ----------------------------- */

const budgetShopping = trackerTool({
  id: 'budget-shopping',
  title: 'Budget shopping',
  category: 'Shopping & consommation',
  icon: 'Wallet',
  accent: 'yellow',
  description: 'Notez vos achats et gardez le total de votre budget sous les yeux.',
  keywords: ['budget', 'shopping', 'achats', 'dépenses', 'depenses', 'total', 'courses', 'vêtements', 'cadeaux'],
  mode: 'ledger',
  inputLabel: 'Achat',
  placeholder: 'Ex. : chaussures, cadeau…',
  addLabel: 'Ajouter l’achat',
  totalLabel: 'Total dépensé',
  fields: [
    { id: 'amount', label: 'Montant', type: 'number', unit: '€', required: true, step: 'any' },
    { id: 'category', label: 'Catégorie', type: 'select', default: 'Maison', options: ['Maison', 'Vêtements', 'Loisirs', 'Cadeaux', 'High-tech', 'Autre'] },
    { id: 'date', label: 'Date', type: 'date', default: todayISO() },
  ],
  note: 'Le total est conservé uniquement dans ce navigateur. Utilisez « Tout effacer » pour repartir de zéro.',
});

/* --------------------------- Comparateur de formats ---------------------- */

const comparateurFormats = calcTool({
  id: 'comparateur-formats',
  title: 'Comparateur de formats',
  category: 'Shopping & consommation',
  icon: 'Scale',
  accent: 'blue',
  description: 'Deux paquets, deux prix : comparez le prix au kilo, au litre ou à l’unité.',
  keywords: ['comparateur', 'format', 'prix au kilo', 'prix au litre', 'quantité', 'economie', 'shopping', 'offre'],
  resultLabel: 'Meilleure offre',
  fields: [
    { id: 'priceA', label: 'Prix de l’offre A', type: 'number', default: 3.5, min: 0, unit: '€' },
    { id: 'qtyA', label: 'Quantité A', type: 'number', default: 1, min: 0, step: 'any' },
    { id: 'priceB', label: 'Prix de l’offre B', type: 'number', default: 6.2, min: 0, unit: '€' },
    { id: 'qtyB', label: 'Quantité B', type: 'number', default: 2, min: 0, step: 'any' },
    { id: 'unit', label: 'Unité commune', type: 'select', default: 'kg', options: [{ value: 'kg', label: 'Kilogramme (kg)' }, { value: 'L', label: 'Litre (L)' }, { value: 'unite', label: 'Unité' }], wide: true },
  ],
  note: 'Pour comparer deux formats, utilisez la même unité (par exemple, convertissez 500 g en 0,5 kg).',
  compute(v) {
    const a = Number(v.priceA);
    const qa = Number(v.qtyA);
    const b = Number(v.priceB);
    const qb = Number(v.qtyB);
    if (![a, qa, b, qb].every(Number.isFinite) || a < 0 || b < 0 || qa <= 0 || qb <= 0) return null;
    const unitPriceA = a / qa;
    const unitPriceB = b / qb;
    const unitLabel = v.unit === 'unite' ? 'unité' : v.unit;
    const diff = Math.abs(unitPriceA - unitPriceB);
    const cheaper = unitPriceA === unitPriceB ? null : unitPriceA < unitPriceB ? 'A' : 'B';
    const savingPct = cheaper ? (diff / Math.max(unitPriceA, unitPriceB)) * 100 : 0;
    return {
      value: cheaper ? `Offre ${cheaper}` : 'Égalité',
      sub: cheaper
        ? `L’offre ${cheaper} coûte ${fmtFlex(diff, 2)} € de moins par ${unitLabel}, soit ${fmtFlex(savingPct, 1)} % moins cher.`
        : 'Les deux offres ont le même prix au ' + unitLabel + '.',
      rows: [
        ['Offre A', `${money(a)} pour ${fmtFlex(qa, 2)} ${unitLabel}`],
        ['Prix A au ' + unitLabel, `${money(unitPriceA)} / ${unitLabel}`],
        ['Offre B', `${money(b)} pour ${fmtFlex(qb, 2)} ${unitLabel}`],
        ['Prix B au ' + unitLabel, `${money(unitPriceB)} / ${unitLabel}`],
        ['Écart au ' + unitLabel, money(diff), true],
      ],
      copy: cheaper
        ? `Meilleure offre : ${cheaper}. Prix au ${unitLabel} : A ${money(unitPriceA)}, B ${money(unitPriceB)}.`
        : `Les deux offres sont au même prix au ${unitLabel} (${money(unitPriceA)}).`,
    };
  },
});

/* --------------------------- Calculateur d’économies --------------------- */

const calculateurEconomies = calcTool({
  id: 'calculateur-economies',
  title: 'Calculateur d’économies',
  category: 'Shopping & consommation',
  icon: 'PiggyBank',
  accent: 'yellow',
  description: 'Un achat moins cher répété souvent : voyez l’économie sur le mois et l’année.',
  keywords: ['économie', 'economie', 'prix', 'habituel', 'remise', 'budget', 'mois', 'année', 'shopping'],
  resultLabel: 'Économie par achat',
  fields: [
    { id: 'usual', label: 'Prix habituel', type: 'number', default: 4.5, min: 0, unit: '€' },
    { id: 'paid', label: 'Prix payé', type: 'number', default: 3.2, min: 0, unit: '€' },
    { id: 'frequency', label: 'Fréquence d’achat', type: 'select', default: 'month', options: [{ value: 'week', label: 'Chaque semaine' }, { value: 'month', label: 'Chaque mois' }, { value: 'year', label: 'Chaque année' }], wide: true },
  ],
  compute(v) {
    const usual = Number(v.usual);
    const paid = Number(v.paid);
    if (![usual, paid].every(Number.isFinite) || usual < 0 || paid < 0) return null;
    const saving = usual - paid;
    const perYear = v.frequency === 'week' ? saving * 52 : v.frequency === 'year' ? saving : saving * 12;
    const perMonth = perYear / 12;
    return {
      value: money(saving),
      sub: saving >= 0 ? `Soit ${money(perMonth)} par mois et ${money(perYear)} par an.` : 'Vous payez plus cher que le prix habituel.',
      rows: [
        ['Prix habituel', money(usual)],
        ['Prix payé', money(paid)],
        ['Économie par achat', money(saving)],
        ['Économie mensuelle', money(perMonth)],
        ['Économie annuelle', money(perYear), true],
      ],
      copy: `Économie : ${money(saving)} par achat, ${money(perMonth)} par mois, ${money(perYear)} par an.`,
    };
  },
});

/* -------------------- Suivi des garanties et des retours ----------------- */

function deadlineTool({ id, title, icon: iconName, accent, description, keywords, kind }) {
  const isWarranty = kind === 'warranty';
  const storageKey = `boussole:tool:${id}:v1`;
  const durationLabel = isWarranty ? 'Durée de garantie' : 'Délai de retour';
  const durationUnit = isWarranty ? 'mois' : 'jours';
  const defaultDuration = isWarranty ? 24 : 14;
  const emptyText = isWarranty
    ? 'Aucune garantie enregistrée. Ajoutez un produit pour suivre sa fin de garantie.'
    : 'Aucun retour à suivre. Ajoutez un achat pour connaître sa date limite.';

  return {
    id, title, category: 'Shopping & consommation', icon: iconName, accent, description, keywords,
    render() {
      return '<div class="deadline-tool" data-deadline-root></div>';
    },
    init(root) {
      const mount = root.querySelector('[data-deadline-root]');
      let items = [];
      try {
        const raw = localStorage.getItem(storageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        items = Array.isArray(parsed) ? parsed : [];
      } catch {
        items = [];
      }

      const save = () => {
        try { localStorage.setItem(storageKey, JSON.stringify(items)); } catch { /* mémoire seulement */ }
      };

      const deadlineOf = (item) => {
        const duration = Number(item.duration);
        if (!Number.isFinite(duration) || duration <= 0) return null;
        return addDateDuration(item.purchaseDate, duration, isWarranty ? 'months' : 'days');
      };

      const daysLeftOf = (item) => {
        const deadline = deadlineOf(item);
        return deadline ? daysBetween(todayISO(), deadline) : null;
      };

      function render() {
        const today = todayISO();
        const enriched = items
          .map((item) => ({ ...item, deadline: deadlineOf(item), daysLeft: daysLeftOf(item) }))
          .sort((a, b) => String(a.deadline || '').localeCompare(String(b.deadline || '')));
        const active = enriched.filter((item) => item.daysLeft !== null && item.daysLeft >= 0).length;
        const expired = enriched.filter((item) => item.daysLeft !== null && item.daysLeft < 0).length;
        const next = enriched.find((item) => item.daysLeft !== null && item.daysLeft >= 0);
        mount.innerHTML = `
          <div class="tracker">
            <div class="tracker__head">
              <div class="stat-grid tracker-stats">
                <div class="stat-tile"><strong>${active}</strong><span>${isWarranty ? 'Garanties actives' : 'Retours possibles'}</span></div>
                <div class="stat-tile"><strong>${expired}</strong><span>${isWarranty ? 'Garanties expirées' : 'Délais dépassés'}</span></div>
                <div class="stat-tile"><strong>${next ? `${next.daysLeft} j` : '—'}</strong><span>Prochaine échéance</span></div>
              </div>
            </div>
            <form class="tracker-add deadline-add" data-deadline-form autocomplete="off">
              <div class="field tracker-add__main">
                <label for="${id}-product">Produit</label>
                <input class="input" id="${id}-product" data-dl="product" type="text" placeholder="Ex. : casque audio" maxlength="120" />
              </div>
              <div class="field">
                <label for="${id}-purchase">Date d’achat</label>
                <input class="input" id="${id}-purchase" data-dl="purchase" type="date" value="${today}" />
              </div>
              <div class="field">
                <label for="${id}-duration">${durationLabel}</label>
                <div class="control"><input class="input" id="${id}-duration" data-dl="duration" type="number" inputmode="numeric" min="1" max="600" step="1" value="${defaultDuration}" /><span class="control__suffix">${durationUnit}</span></div>
              </div>
              <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter</span></button>
            </form>
            <div class="tracker-list">
              ${enriched.length ? enriched.map((item) => {
                const expiredItem = item.daysLeft !== null && item.daysLeft < 0;
                const soon = item.daysLeft !== null && item.daysLeft >= 0 && item.daysLeft <= 30;
                const status = item.daysLeft === null ? 'Date invalide' : expiredItem ? (isWarranty ? 'Expirée' : 'Dépassé') : soon ? 'Bientôt' : 'En cours';
                return `
                  <div class="tracker-item deadline-item${expiredItem ? ' is-expired' : ''}" data-id="${escapeHtml(item.id)}">
                    <div class="tracker-item__body">
                      <strong class="deadline-item__title">${escapeHtml(item.product)}</strong>
                      <div class="tracker-item__meta">
                        <span class="tracker-chip">Acheté le ${escapeHtml(formatFrenchDate(item.purchaseDate))}</span>
                        <span class="tracker-chip">${durationLabel} : ${escapeHtml(String(item.duration))} ${durationUnit}</span>
                        <span class="tracker-chip">Fin : ${item.deadline ? escapeHtml(formatFrenchDate(item.deadline)) : '—'}</span>
                      </div>
                    </div>
                    <div class="deadline-item__status">
                      <span class="status-pill status-pill--${expiredItem ? 'red' : soon ? 'yellow' : 'blue'}">${status}</span>
                      <small>${item.daysLeft === null ? '' : expiredItem ? `depuis ${Math.abs(item.daysLeft)} j` : `dans ${item.daysLeft} j`}</small>
                    </div>
                    <button type="button" class="tracker-del" data-deadline-delete aria-label="Supprimer ${escapeHtml(item.product)}" title="Supprimer">${icon('X')}</button>
                  </div>`;
              }).join('') : `<p class="tracker-empty">${emptyText}</p>`}
            </div>
            <div class="tracker__foot">
              ${enriched.length ? `<button type="button" class="text-btn" data-deadline-copy>${icon('Copy')}<span>Copier la liste</span></button><button type="button" class="text-btn" data-deadline-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
            </div>
            <div class="note">${icon('Info')}<p>${isWarranty ? 'La garantie légale de conformité est de 2 ans en France. Les garanties commerciales peuvent être plus longues : vérifiez votre contrat.' : 'Le délai de rétractation légal est de 14 jours pour la plupart des achats à distance. Certains produits sont exclus.'}</p></div>
          </div>`;

        const form = mount.querySelector('[data-deadline-form]');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const product = form.querySelector('[data-dl="product"]').value.trim();
          const purchaseDate = form.querySelector('[data-dl="purchase"]').value;
          const duration = Number(form.querySelector('[data-dl="duration"]').value);
          if (!product) {
            showToast('Indiquez le nom du produit.');
            return;
          }
          if (!parseISODate(purchaseDate)) {
            showToast('Choisissez une date d’achat valide.');
            return;
          }
          if (!Number.isFinite(duration) || duration <= 0) {
            showToast(`Indiquez une durée en ${durationUnit}.`);
            return;
          }
          items.push({ id: uid('dl'), product, purchaseDate, duration, createdAt: Date.now() });
          save();
          render();
          showToast(isWarranty ? 'Garantie ajoutée.' : 'Retour ajouté.');
        });

        mount.querySelectorAll('[data-id]').forEach((row) => {
          row.querySelector('[data-deadline-delete]')?.addEventListener('click', () => {
            items = items.filter((item) => item.id !== row.dataset.id);
            save();
            render();
          });
        });
        mount.querySelector('[data-deadline-clear]')?.addEventListener('click', () => {
          items = [];
          save();
          render();
          showToast('Liste effacée.');
        });
        mount.querySelector('[data-deadline-copy]')?.addEventListener('click', () => {
          const text = enriched.map((item) => `${item.product} — achat ${formatFrenchDate(item.purchaseDate)} — fin ${item.deadline ? formatFrenchDate(item.deadline) : '—'} (${item.daysLeft === null ? 'date invalide' : item.daysLeft >= 0 ? `${item.daysLeft} jours restants` : `expiré depuis ${Math.abs(item.daysLeft)} jours`})`).join('\n');
          copyText(text);
        });
      }

      render();
    },
  };
}

const garanties = deadlineTool({
  id: 'gestionnaire-garanties',
  title: 'Gestionnaire de garanties',
  category: 'Shopping & consommation',
  icon: 'ShieldCheck',
  accent: 'blue',
  description: 'Suivez la fin de garantie de vos achats et sachez quand agir.',
  keywords: ['garantie', 'garanties', 'achat', 'produit', 'expiration', 'échéance', 'suivi', 'shopping'],
  kind: 'warranty',
});

const retours = deadlineTool({
  id: 'suivi-dates-retour',
  title: 'Suivi des dates de retour',
  category: 'Shopping & consommation',
  icon: 'CalendarClock',
  accent: 'yellow',
  description: 'Ne ratez plus la date limite pour retourner un achat.',
  keywords: ['retour', 'retours', 'date limite', 'rétractation', 'achat', 'colis', 'shopping'],
  kind: 'return',
});

/* --------------------------- Inventaire des achats ----------------------- */

const inventaireAchats = trackerTool({
  id: 'inventaire-achats',
  title: 'Inventaire des achats',
  category: 'Shopping & consommation',
  icon: 'Package',
  accent: 'ink',
  description: 'Gardez la trace de vos achats et de leur valeur totale.',
  keywords: ['inventaire', 'achats', 'produits', 'valeur', 'budget', 'suivi', 'shopping'],
  mode: 'ledger',
  inputLabel: 'Produit acheté',
  placeholder: 'Ex. : imprimante…',
  addLabel: 'Ajouter au stock',
  totalLabel: 'Valeur totale',
  fields: [
    { id: 'amount', label: 'Prix payé', type: 'number', unit: '€', required: true, step: 'any' },
    { id: 'category', label: 'Catégorie', type: 'select', default: 'Maison', options: ['Maison', 'High-tech', 'Vêtements', 'Loisirs', 'Cadeaux', 'Autre'] },
    { id: 'date', label: 'Date d’achat', type: 'date', default: todayISO() },
  ],
  note: 'La valeur totale est la somme des prix saisis. Les données restent dans ce navigateur.',
});

/* --------------------------- Comparateur d’abonnements ------------------- */

const comparateurAbonnements = calcTool({
  id: 'comparateur-abonnements',
  title: 'Comparateur d’abonnements',
  category: 'Shopping & consommation',
  icon: 'Repeat',
  accent: 'red',
  description: 'Comparez deux offres et leur coût réel sur une année.',
  keywords: ['abonnement', 'abonnements', 'comparateur', 'offre', 'mensuel', 'annuel', 'coût', 'shopping'],
  resultLabel: 'Meilleure offre',
  fields: [
    { id: 'nameA', label: 'Nom de l’offre A', type: 'text', default: 'Offre A' },
    { id: 'priceA', label: 'Prix A', type: 'number', default: 9.99, min: 0, unit: '€' },
    { id: 'periodA', label: 'Périodicité A', type: 'select', default: 'month', options: [{ value: 'month', label: 'Par mois' }, { value: 'year', label: 'Par an' }] },
    { id: 'feesA', label: 'Frais annuels A', type: 'number', default: 0, min: 0, unit: '€' },
    { id: 'nameB', label: 'Nom de l’offre B', type: 'text', default: 'Offre B' },
    { id: 'priceB', label: 'Prix B', type: 'number', default: 99, min: 0, unit: '€' },
    { id: 'periodB', label: 'Périodicité B', type: 'select', default: 'year', options: [{ value: 'month', label: 'Par mois' }, { value: 'year', label: 'Par an' }] },
    { id: 'feesB', label: 'Frais annuels B', type: 'number', default: 0, min: 0, unit: '€' },
  ],
  note: 'Hors promotions, frais de résiliation et options. Vérifiez les conditions du contrat avant de choisir.',
  compute(v) {
    const a = Number(v.priceA);
    const b = Number(v.priceB);
    const fa = Number(v.feesA);
    const fb = Number(v.feesB);
    if (![a, b, fa, fb].every(Number.isFinite) || a < 0 || b < 0 || fa < 0 || fb < 0) return null;
    const annualA = (v.periodA === 'month' ? a * 12 : a) + fa;
    const annualB = (v.periodB === 'month' ? b * 12 : b) + fb;
    const nameA = String(v.nameA || 'Offre A').trim() || 'Offre A';
    const nameB = String(v.nameB || 'Offre B').trim() || 'Offre B';
    const cheaper = annualA === annualB ? null : annualA < annualB ? nameA : nameB;
    const diff = Math.abs(annualA - annualB);
    return {
      value: cheaper || 'Égalité',
      sub: cheaper ? `Économie de ${money(diff)} par an par rapport à l’autre offre.` : 'Les deux offres coûtent le même prix sur un an.',
      rows: [
        [nameA, `${money(annualA)} / an`],
        [nameB, `${money(annualB)} / an`],
        ['Écart annuel', money(diff), true],
      ],
      copy: cheaper
        ? `Meilleure offre : ${cheaper}. Coût annuel : ${nameA} ${money(annualA)}, ${nameB} ${money(annualB)}.`
        : `Les deux offres coûtent ${money(annualA)} par an.`,
    };
  },
});

export const shoppingTools = [
  prixFinal,
  budgetShopping,
  comparateurFormats,
  calculateurEconomies,
  garanties,
  retours,
  inventaireAchats,
  comparateurAbonnements,
];
