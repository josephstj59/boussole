import {
  calcTool, converterTool, generatorTool, uid,
} from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';
import {
  icon, fmtFlex, money, escapeHtml, showToast, copyText,
} from '../lib/ui.js';
import {
  convertTimeZone, parseISODate, daysBetween, formatFrenchDate, todayISO, addDateDuration,
} from '../lib/calc.js';
import './voyages.css';

const TIME_ZONES = [
  ['Europe/Paris', 'Paris'],
  ['Europe/London', 'Londres'],
  ['Europe/Lisbon', 'Lisbonne'],
  ['Europe/Madrid', 'Madrid'],
  ['Europe/Rome', 'Rome'],
  ['Europe/Berlin', 'Berlin'],
  ['Europe/Athens', 'Athènes'],
  ['Europe/Istanbul', 'Istanbul'],
  ['Africa/Casablanca', 'Casablanca'],
  ['Africa/Dakar', 'Dakar'],
  ['Africa/Abidjan', 'Abidjan'],
  ['America/New_York', 'New York'],
  ['America/Chicago', 'Chicago'],
  ['America/Denver', 'Denver'],
  ['America/Los_Angeles', 'Los Angeles'],
  ['America/Sao_Paulo', 'São Paulo'],
  ['America/Mexico_City', 'Mexico'],
  ['Asia/Dubai', 'Dubaï'],
  ['Asia/Kolkata', 'New Delhi'],
  ['Asia/Bangkok', 'Bangkok'],
  ['Asia/Shanghai', 'Shanghai'],
  ['Asia/Tokyo', 'Tokyo'],
  ['Asia/Seoul', 'Séoul'],
  ['Australia/Sydney', 'Sydney'],
  ['Pacific/Auckland', 'Auckland'],
  ['Pacific/Honolulu', 'Honolulu'],
  ['UTC', 'UTC'],
];

const zoneOptions = TIME_ZONES.map(([value, label]) => ({ value, label }));

function offsetText(minutes) {
  const sign = minutes >= 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
}

/* ------------------------------ Décalage horaire ------------------------- */

const decalageHoraire = calcTool({
  id: 'decalage-horaire',
  title: 'Décalage horaire',
  category: 'Voyages & vacances',
  icon: 'Globe2',
  accent: 'blue',
  description: 'Savoir quelle heure il sera à l’arrivée, avant même de boucler la valise.',
  keywords: ['décalage', 'horaire', 'fuseau', 'heure', 'voyage', 'arrivée', 'départ', 'vol', 'timezone'],
  resultLabel: 'Heure à l’arrivée',
  fields: [
    { id: 'date', label: 'Date du départ', type: 'date', default: todayISO() },
    { id: 'time', label: 'Heure de départ', type: 'time', default: '10:00' },
    { id: 'from', label: 'Fuseau de départ', type: 'select', default: 'Europe/Paris', options: zoneOptions },
    { id: 'to', label: 'Fuseau d’arrivée', type: 'select', default: 'Asia/Tokyo', options: zoneOptions },
  ],
  note: 'Le calcul tient compte des changements d’heure saisonniers. Vérifiez l’heure exacte de votre vol auprès de la compagnie.',
  compute(v) {
    const result = convertTimeZone(v.date, v.time, v.from, v.to);
    if (!result) return null;
    const fromLabel = TIME_ZONES.find(([zone]) => zone === v.from)?.[1] || v.from;
    const toLabel = TIME_ZONES.find(([zone]) => zone === v.to)?.[1] || v.to;
    return {
      value: result.target.time,
      sub: `${result.target.date} à ${toLabel} · décalage ${offsetText(result.diffMinutes)}`,
      rows: [
        ['Départ', `${result.source.time} — ${fromLabel}`],
        ['Arrivée', `${result.target.time} — ${toLabel}`],
        ['Décalage', offsetText(result.diffMinutes)],
        ['Date à l’arrivée', result.target.date, true],
      ],
      copy: `Départ ${result.source.time} (${fromLabel}) → arrivée ${result.target.time} (${toLabel}) le ${result.target.date}. Décalage : ${offsetText(result.diffMinutes)}.`,
    };
  },
});

/* -------------------------------- Liste valise --------------------------- */

const listeValise = trackerTool({
  id: 'liste-valise',
  title: 'Liste de valise',
  category: 'Voyages & vacances',
  icon: 'Luggage',
  accent: 'yellow',
  description: 'Une valise préparée sans oubli, avec les essentiels déjà listés.',
  keywords: ['valise', 'bagages', 'liste', 'voyage', 'checklist', 'vacances', 'affaires'],
  mode: 'tasks',
  inputLabel: 'Ajouter un élément à la valise',
  placeholder: 'Ex. : chargeur de téléphone…',
  addLabel: 'Ajouter',
  fields: [
    { id: 'category', label: 'Catégorie', type: 'select', default: 'Essentiels', options: ['Essentiels', 'Vêtements', 'Toilette', 'Papiers', 'Électronique', 'Enfants', 'Autre'] },
  ],
  preset: [
    { text: 'Passeport ou carte d’identité', category: 'Papiers' },
    { text: 'Billets et réservations', category: 'Papiers' },
    { text: 'Assurance voyage', category: 'Papiers' },
    { text: 'Sous-vêtements', category: 'Vêtements' },
    { text: 'T-shirts', category: 'Vêtements' },
    { text: 'Pull ou veste', category: 'Vêtements' },
    { text: 'Chaussures confortables', category: 'Vêtements' },
    { text: 'Brosse à dents et dentifrice', category: 'Toilette' },
    { text: 'Gel douche et shampoing', category: 'Toilette' },
    { text: 'Médicaments personnels', category: 'Toilette' },
    { text: 'Chargeur et câble', category: 'Électronique' },
    { text: 'Batterie externe', category: 'Électronique' },
    { text: 'Adaptateur de prise', category: 'Électronique' },
    { text: 'Écouteurs', category: 'Électronique' },
    { text: 'Lunettes de soleil', category: 'Essentiels' },
    { text: 'Gourde', category: 'Essentiels' },
  ],
  note: 'Cochez au fur et à mesure. La liste reste dans ce navigateur et se souvient de vos ajouts.',
});

/* ------------------------------- Checklist voyage ------------------------ */

const checklistVoyage = trackerTool({
  id: 'checklist-voyage',
  title: 'Checklist avant le départ',
  category: 'Voyages & vacances',
  icon: 'ListChecks',
  accent: 'red',
  description: 'Les démarches et les réflexes à ne pas oublier avant de fermer la porte.',
  keywords: ['checklist', 'voyage', 'départ', 'avant', 'réservation', 'maison', 'papiers', 'vacances'],
  mode: 'tasks',
  inputLabel: 'Ajouter une étape',
  placeholder: 'Ex. : prévenir le voisin…',
  addLabel: 'Ajouter',
  preset: [
    'Vérifier la validité du passeport ou de la carte d’identité',
    'Imprimer ou télécharger les billets et réservations',
    'Souscrire ou vérifier l’assurance voyage',
    'Prévenir la banque d’un déplacement à l’étranger',
    'Télécharger une carte hors ligne',
    'Prévoir les médicaments et ordonnances',
    'Arroser les plantes ou prévenir un proche',
    'Vider le réfrigérateur des aliments périssables',
    'Débrancher les appareils inutiles',
    'Sortir les poubelles',
    'Fermer le gaz et vérifier les robinets',
    'Régler le chauffage ou la climatisation',
    'Mettre un mot pour le facteur ou le voisin',
    'Charger téléphone et batterie externe',
    'Préparer les affaires de la veille',
  ],
  note: 'Adaptez cette liste à votre logement et à votre destination.',
});

/* ------------------------------- Planning voyage ------------------------- */

const planningVoyage = {
  id: 'planning-voyage',
  title: 'Planning de voyage',
  category: 'Voyages & vacances',
  icon: 'CalendarRange',
  accent: 'blue',
  description: 'Un programme jour par jour, modifiable et gardé sur cet appareil.',
  keywords: ['planning', 'voyage', 'itinéraire', 'programme', 'jours', 'vacances', 'organisation'],
  render() {
    return '<div class="voyage-plan" data-plan-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-plan-root]');
    const key = 'boussole:tool:planning-voyage:v1';
    let plan = null;
    try {
      const raw = localStorage.getItem(key);
      plan = raw ? JSON.parse(raw) : null;
    } catch {
      plan = null;
    }
    if (!plan || typeof plan !== 'object') {
      plan = { destination: 'Lisbonne', start: todayISO(), days: 4, notes: {} };
    }
    plan.notes = plan.notes && typeof plan.notes === 'object' ? plan.notes : {};

    const save = () => {
      try { localStorage.setItem(key, JSON.stringify(plan)); } catch { /* mémoire seulement */ }
    };

    function render() {
      const days = Math.max(1, Math.min(30, Math.round(Number(plan.days) || 1)));
      const dayCards = Array.from({ length: days }, (_, index) => {
        const date = addDateDuration(plan.start, index, 'days');
        const note = plan.notes[index] || '';
        return `
          <article class="voyage-day">
            <div class="voyage-day__head">
              <span class="voyage-day__num">Jour ${index + 1}</span>
              <span class="voyage-day__date">${escapeHtml(formatFrenchDate(date, { weekday: true }))}</span>
            </div>
            <label class="sr-only" for="voyage-day-${index}">Programme du jour ${index + 1}</label>
            <textarea class="textarea" id="voyage-day-${index}" data-plan-day="${index}" rows="3" placeholder="Matin : …&#10;Après-midi : …&#10;Soir : …">${escapeHtml(note)}</textarea>
          </article>`;
      }).join('');

      mount.innerHTML = `
        <form class="voyage-plan__form" data-plan-form autocomplete="off">
          <div class="field">
            <label for="voyage-destination">Destination</label>
            <input class="input" id="voyage-destination" data-plan="destination" type="text" value="${escapeHtml(plan.destination)}" maxlength="80" />
          </div>
          <div class="field">
            <label for="voyage-start">Date de départ</label>
            <input class="input" id="voyage-start" data-plan="start" type="date" value="${escapeHtml(plan.start)}" />
          </div>
          <div class="field">
            <label for="voyage-days">Nombre de jours</label>
            <div class="control"><input class="input" id="voyage-days" data-plan="days" type="number" inputmode="numeric" min="1" max="30" step="1" value="${days}" /><span class="control__suffix">jours</span></div>
          </div>
          <button type="submit" class="btn btn--ink">${icon('RefreshCw')}<span>Mettre à jour</span></button>
        </form>
        <div class="voyage-plan__title">
          <div>
            <p class="kicker">VOTRE ITINÉRAIRE</p>
            <h3>${escapeHtml(plan.destination || 'Voyage')}</h3>
          </div>
          <span class="status-pill status-pill--blue">${days} jour${days > 1 ? 's' : ''}</span>
        </div>
        <div class="voyage-days">${dayCards}</div>
        <div class="tracker__foot">
          <button type="button" class="text-btn" data-plan-clear>${icon('Trash2')}<span>Effacer le planning</span></button>
        </div>
        <div class="note">${icon('Info')}<p>Vos notes sont enregistrées dans ce navigateur. Pensez à les recopier si vous changez d’appareil.</p></div>`;

      mount.querySelector('[data-plan-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const destination = mount.querySelector('[data-plan="destination"]').value.trim();
        const start = mount.querySelector('[data-plan="start"]').value;
        const daysValue = Number(mount.querySelector('[data-plan="days"]').value);
        if (!destination) {
          showToast('Indiquez une destination.');
          return;
        }
        if (!parseISODate(start)) {
          showToast('Choisissez une date de départ valide.');
          return;
        }
        if (!Number.isFinite(daysValue) || daysValue < 1 || daysValue > 30) {
          showToast('Choisissez entre 1 et 30 jours.');
          return;
        }
        plan.destination = destination;
        plan.start = start;
        plan.days = Math.round(daysValue);
        save();
        render();
        showToast('Planning mis à jour.');
      });
      mount.querySelectorAll('[data-plan-day]').forEach((textarea) => {
        textarea.addEventListener('input', () => {
          plan.notes[textarea.dataset.planDay] = textarea.value;
          save();
        });
      });
      mount.querySelector('[data-plan-clear]').addEventListener('click', () => {
        plan = { destination: 'Lisbonne', start: todayISO(), days: 4, notes: {} };
        save();
        render();
        showToast('Planning réinitialisé.');
      });
    }

    render();
  },
};

/* --------------------------------- Durée séjour -------------------------- */

const dureeSejour = calcTool({
  id: 'duree-sejour',
  title: 'Durée d’un séjour',
  category: 'Voyages & vacances',
  icon: 'BedDouble',
  accent: 'yellow',
  description: 'Comptez les nuits et les jours entre l’arrivée et le départ.',
  keywords: ['séjour', 'sejour', 'durée', 'nuits', 'jours', 'arrivée', 'départ', 'voyage', 'dates'],
  resultLabel: 'Nuits sur place',
  fields: [
    { id: 'arrival', label: 'Date d’arrivée', type: 'date', default: todayISO() },
    { id: 'departure', label: 'Date de départ', type: 'date', default: addDateDuration(todayISO(), 7, 'days') },
  ],
  compute(v) {
    const nights = daysBetween(v.arrival, v.departure);
    if (nights === null || nights < 0) return null;
    return {
      value: `${fmtFlex(nights, 0)} nuit${nights > 1 ? 's' : ''}`,
      sub: `${fmtFlex(nights + 1, 0)} jour${nights + 1 > 1 ? 's' : ''} sur place, du ${formatFrenchDate(v.arrival)} au ${formatFrenchDate(v.departure)}.`,
      rows: [
        ['Arrivée', formatFrenchDate(v.arrival)],
        ['Départ', formatFrenchDate(v.departure)],
        ['Nuits', fmtFlex(nights, 0)],
        ['Jours sur place', fmtFlex(nights + 1, 0), true],
      ],
      copy: `Séjour de ${nights} nuit${nights > 1 ? 's' : ''} (${nights + 1} jour${nights + 1 > 1 ? 's' : ''}), du ${formatFrenchDate(v.arrival)} au ${formatFrenchDate(v.departure)}.`,
    };
  },
});

/* -------------------------------- Budget quotidien ----------------------- */

const budgetQuotidien = calcTool({
  id: 'budget-quotidien',
  title: 'Budget quotidien de voyage',
  category: 'Voyages & vacances',
  icon: 'Wallet',
  accent: 'red',
  description: 'Répartissez un budget de voyage par jour et par personne.',
  keywords: ['budget', 'quotidien', 'voyage', 'par jour', 'par personne', 'dépenses', 'vacances'],
  resultLabel: 'Budget par jour',
  fields: [
    { id: 'total', label: 'Budget total', type: 'number', default: 1200, min: 0, unit: '€' },
    { id: 'days', label: 'Nombre de jours', type: 'number', default: 7, min: 1, integer: true, unit: 'jours' },
    { id: 'people', label: 'Nombre de personnes', type: 'number', default: 2, min: 1, integer: true, unit: 'pers.' },
  ],
  compute(v) {
    const total = Number(v.total);
    const days = Math.floor(Number(v.days));
    const people = Math.floor(Number(v.people));
    if (![total, days, people].every(Number.isFinite) || total < 0 || days < 1 || people < 1) return null;
    const perDay = total / days;
    const perPerson = total / people;
    const perPersonDay = total / (days * people);
    return {
      value: money(perDay),
      sub: `Par jour pour le groupe · ${money(perPersonDay)} par personne et par jour.`,
      rows: [
        ['Budget total', money(total)],
        ['Par jour', money(perDay)],
        ['Par personne', money(perPerson)],
        ['Par personne et par jour', money(perPersonDay), true],
      ],
      copy: `Budget de ${money(total)} pour ${days} jours et ${people} personnes : ${money(perDay)} par jour, ${money(perPersonDay)} par personne et par jour.`,
    };
  },
});

/* --------------------------- Partage des dépenses ------------------------ */

const partageDepenses = {
  id: 'partage-depenses-voyage',
  title: 'Partage des dépenses de voyage',
  category: 'Voyages & vacances',
  icon: 'HandCoins',
  accent: 'blue',
  description: 'Qui a payé quoi ? Calculez les remboursements sans prise de tête.',
  keywords: ['partage', 'dépenses', 'voyage', 'remboursement', 'qui doit quoi', 'budget', 'groupe', 'amis'],
  render() {
    return '<div class="travel-split" data-split-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-split-root]');
    const key = 'boussole:tool:partage-depenses-voyage:v1';
    let state = { participants: ['Camille', 'Louis'], expenses: [] };
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && Array.isArray(parsed.participants) && Array.isArray(parsed.expenses)) state = parsed;
    } catch { /* état par défaut */ }

    const save = () => {
      try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* mémoire seulement */ }
    };

    function balances() {
      const n = state.participants.length;
      if (!n) return [];
      const share = state.expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0) / n;
      return state.participants.map((name) => {
        const paid = state.expenses.filter((expense) => expense.payer === name).reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
        return { name, paid, share, balance: paid - share };
      });
    }

    function settlements() {
      const people = balances().map((p) => ({ ...p }));
      const debtors = people.filter((p) => p.balance < -0.005).sort((a, b) => a.balance - b.balance);
      const creditors = people.filter((p) => p.balance > 0.005).sort((a, b) => b.balance - a.balance);
      const transfers = [];
      let d = 0;
      let c = 0;
      while (d < debtors.length && c < creditors.length) {
        const amount = Math.min(-debtors[d].balance, creditors[c].balance);
        if (amount > 0.005) {
          transfers.push({ from: debtors[d].name, to: creditors[c].name, amount });
          debtors[d].balance += amount;
          creditors[c].balance -= amount;
        }
        if (debtors[d].balance > -0.005) d += 1;
        if (creditors[c].balance < 0.005) c += 1;
      }
      return transfers;
    }

    function render() {
      const total = state.expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
      const people = balances();
      const transfers = settlements();
      mount.innerHTML = `
        <div class="tracker">
          <div class="tracker__head">
            <div class="stat-grid tracker-stats">
              <div class="stat-tile"><strong>${money(total)}</strong><span>Total dépensé</span></div>
              <div class="stat-tile"><strong>${state.participants.length}</strong><span>Participants</span></div>
              <div class="stat-tile"><strong>${state.expenses.length}</strong><span>Dépenses</span></div>
            </div>
          </div>
          <form class="tracker-add" data-split-person autocomplete="off">
            <div class="field tracker-add__main">
              <label for="split-person">Ajouter un participant</label>
              <input class="input" id="split-person" data-split="person" type="text" placeholder="Prénom" maxlength="40" />
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('UserPlus')}<span>Ajouter</span></button>
          </form>
          <div class="split-people">
            ${state.participants.length ? state.participants.map((name) => `<span class="split-person">${escapeHtml(name)}<button type="button" class="split-person__del" data-remove-person="${escapeHtml(name)}" aria-label="Retirer ${escapeHtml(name)}">${icon('X')}</button></span>`).join('') : '<p class="tracker-empty">Ajoutez au moins deux participants.</p>'}
          </div>
          <form class="tracker-add tracker-add--ledger" data-split-expense autocomplete="off">
            <div class="field tracker-add__main">
              <label for="split-label">Dépense</label>
              <input class="input" id="split-label" data-split="label" type="text" placeholder="Ex. : restaurant…" maxlength="100" />
            </div>
            <div class="field">
              <label for="split-amount">Montant</label>
              <div class="control"><input class="input" id="split-amount" data-split="amount" type="number" inputmode="decimal" min="0" step="any" value="50" /><span class="control__suffix">€</span></div>
            </div>
            <div class="field">
              <label for="split-payer">Payé par</label>
              <div class="select-wrap"><select class="select" id="split-payer" data-split="payer">${state.participants.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}</select>${icon('ChevronDown')}</div>
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn" ${state.participants.length < 2 ? 'disabled' : ''}>${icon('Plus')}<span>Ajouter</span></button>
          </form>
          <div class="tracker-list">
            ${state.expenses.length ? state.expenses.map((expense) => `
              <div class="tracker-item tracker-item--ledger" data-expense-id="${escapeHtml(expense.id)}">
                <div class="tracker-item__body">
                  <strong class="tracker-item__text tracker-item__text--static">${escapeHtml(expense.label)}</strong>
                  <div class="tracker-item__meta"><span class="tracker-chip">Payé par ${escapeHtml(expense.payer)}</span></div>
                </div>
                <strong class="tracker-amount">${money(Number(expense.amount))}</strong>
                <button type="button" class="tracker-del" data-remove-expense="${escapeHtml(expense.id)}" aria-label="Supprimer la dépense" title="Supprimer">${icon('X')}</button>
              </div>`).join('') : '<p class="tracker-empty">Aucune dépense. Ajoutez le premier restaurant, taxi ou musée.</p>'}
          </div>
          ${people.length ? `
            <div class="split-summary">
              <h3>Les comptes</h3>
              <div class="table-wrap"><table class="data-table"><thead><tr><th>Participant</th><th>A payé</th><th>Part</th><th>Solde</th></tr></thead><tbody>
                ${people.map((person) => `<tr><td>${escapeHtml(person.name)}</td><td>${money(person.paid)}</td><td>${money(person.share)}</td><td><strong class="${person.balance >= 0 ? 'split-positive' : 'split-negative'}">${person.balance >= 0 ? '+' : ''}${money(person.balance)}</strong></td></tr>`).join('')}
              </tbody></table></div>
            </div>
            <div class="split-settlements">
              <h3>Remboursements</h3>
              ${transfers.length ? `<ul>${transfers.map((t) => `<li><strong>${escapeHtml(t.from)}</strong> rembourse <strong>${money(t.amount)}</strong> à <strong>${escapeHtml(t.to)}</strong>.</li>`).join('')}</ul>` : '<p class="hint">Tout le monde est à jour.</p>'}
            </div>` : ''}
          <div class="tracker__foot">
            ${state.expenses.length ? `<button type="button" class="text-btn" data-split-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          <div class="note">${icon('Info')}<p>Chaque dépense est partagée à parts égales entre tous les participants. Les données restent dans ce navigateur.</p></div>
        </div>`;

      mount.querySelector('[data-split-person]').addEventListener('submit', (event) => {
        event.preventDefault();
        const input = mount.querySelector('[data-split="person"]');
        const name = input.value.trim();
        if (!name) return;
        if (state.participants.some((p) => p.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) {
          showToast('Ce participant est déjà dans la liste.');
          return;
        }
        state.participants.push(name);
        save();
        render();
      });
      mount.querySelectorAll('[data-remove-person]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.expenses.length) {
            showToast('Supprimez d’abord les dépenses pour retirer un participant.');
            return;
          }
          state.participants = state.participants.filter((name) => name !== btn.dataset.removePerson);
          save();
          render();
        });
      });
      mount.querySelector('[data-split-expense]').addEventListener('submit', (event) => {
        event.preventDefault();
        const label = mount.querySelector('[data-split="label"]').value.trim();
        const amount = Number(mount.querySelector('[data-split="amount"]').value);
        const payer = mount.querySelector('[data-split="payer"]').value;
        if (!label) {
          showToast('Indiquez la dépense.');
          return;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast('Le montant doit être supérieur à 0.');
          return;
        }
        state.expenses.push({ id: uid('exp'), label, amount, payer });
        save();
        render();
      });
      mount.querySelectorAll('[data-remove-expense]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.expenses = state.expenses.filter((expense) => expense.id !== btn.dataset.removeExpense);
          save();
          render();
        });
      });
      mount.querySelector('[data-split-clear]')?.addEventListener('click', () => {
        state.expenses = [];
        save();
        render();
        showToast('Dépenses effacées.');
      });
    }

    render();
  },
};

/* ------------------------------ Convertisseur distances ------------------ */

const convertisseurDistances = converterTool({
  id: 'convertisseur-distances',
  title: 'Convertisseur de distances',
  category: 'Voyages & vacances',
  icon: 'Route',
  accent: 'ink',
  description: 'Kilomètres, miles, mètres, pieds et milles marins pour préparer la route.',
  keywords: ['distance', 'kilomètres', 'miles', 'mètres', 'pieds', 'yards', 'milles marins', 'voyage', 'conversion'],
  units: [
    { id: 'km', label: 'Kilomètre (km)', symbol: 'km' },
    { id: 'mi', label: 'Mile (mi)', symbol: 'mi' },
    { id: 'm', label: 'Mètre (m)', symbol: 'm' },
    { id: 'ft', label: 'Pied (ft)', symbol: 'ft' },
    { id: 'yd', label: 'Yard (yd)', symbol: 'yd' },
    { id: 'nmi', label: 'Mille marin (nmi)', symbol: 'nmi' },
  ],
  defaultValue: 10,
  defaultFrom: 'km',
  defaultTo: 'mi',
  convert(value, from, to) {
    const toKm = { km: 1, mi: 1.609344, m: 0.001, ft: 0.0003048, yd: 0.0009144, nmi: 1.852 };
    return (value * toKm[from]) / toKm[to];
  },
  note: '1 mile = 1,609344 km · 1 mille marin = 1,852 km.',
});

/* ------------------------------ Générateur d’itinéraires ---------------- */

const generateurItineraires = generatorTool({
  id: 'generateur-itineraires',
  title: 'Générateur d’itinéraires',
  category: 'Voyages & vacances',
  icon: 'Map',
  accent: 'yellow',
  description: 'Une trame de voyage jour par jour, à personnaliser selon vos envies.',
  keywords: ['itinéraire', 'itineraire', 'voyage', 'programme', 'générateur', 'vacances', 'activités', 'planning'],
  resultLabel: 'Votre itinéraire',
  display: 'text',
  buttonLabel: 'Créer l’itinéraire',
  fields: [
    { id: 'destination', label: 'Destination', type: 'text', default: 'Lisbonne' },
    { id: 'days', label: 'Nombre de jours', type: 'number', default: 4, min: 1, max: 14, integer: true, unit: 'jours' },
    { id: 'start', label: 'Date de départ', type: 'date', default: todayISO() },
    { id: 'style', label: 'Envies', type: 'select', default: 'mixte', options: [{ value: 'mixte', label: 'Un peu de tout' }, { value: 'culture', label: 'Culture et patrimoine' }, { value: 'nature', label: 'Nature et plein air' }, { value: 'gastronomie', label: 'Gastronomie' }, { value: 'detente', label: 'Détente' }, { value: 'famille', label: 'En famille' }], wide: true },
  ],
  note: 'Ce programme est une trame générique : vérifiez les horaires, les réservations et les distances sur place.',
  generate(v) {
    const destination = String(v.destination || 'votre destination').trim() || 'votre destination';
    const days = Math.max(1, Math.min(14, Math.round(Number(v.days) || 1)));
    const start = parseISODate(v.start) ? v.start : todayISO();
    const banks = {
      culture: ['un musée ou un monument emblématique', 'une visite guidée du centre historique', 'une exposition locale', 'un quartier à l’architecture remarquable'],
      nature: ['une promenade dans un parc ou un jardin', 'une randonnée facile aux environs', 'un point de vue sur la ville', 'une sortie au bord de l’eau'],
      gastronomie: ['un marché local', 'une spécialité dans une petite adresse', 'une visite de producteur ou un atelier cuisine', 'un café avec une pâtisserie locale'],
      detente: ['une matinée sans réveil', 'un spa ou une pause bien-être', 'un après-midi à flâner', 'un coucher de soleil tranquille'],
      famille: ['un parc avec aire de jeux', 'un musée adapté aux enfants', 'une activité interactive', 'une glace et un temps libre'],
      mixte: ['un lieu culturel', 'une balade dans un quartier vivant', 'une spécialité locale', 'un moment de détente'],
    };
    const pool = banks[v.style] || banks.mixte;
    const lines = [`Itinéraire de ${days} jour${days > 1 ? 's' : ''} à ${destination}`, ''];
    for (let i = 0; i < days; i += 1) {
      const date = addDateDuration(start, i, 'days');
      const morning = pool[i % pool.length];
      const afternoon = pool[(i + 1) % pool.length];
      const evening = i === days - 1 ? 'un dernier repas tranquille avant le départ' : pool[(i + 2) % pool.length];
      lines.push(`Jour ${i + 1} — ${formatFrenchDate(date, { weekday: true })}`);
      lines.push(`Matin : ${morning}.`);
      lines.push(`Après-midi : ${afternoon}.`);
      lines.push(`Soir : ${evening}.`);
      lines.push('');
    }
    lines.push('Astuce : gardez une demi-journée libre pour improviser et vérifiez les réservations la veille.');
    return {
      value: lines.join('\n'),
      sub: `${days} jour${days > 1 ? 's' : ''} · ${destination}`,
      copy: lines.join('\n'),
    };
  },
});

/* --------------------------------- Carnet de voyage ---------------------- */

const carnetVoyage = {
  id: 'carnet-voyage',
  title: 'Carnet de voyage',
  category: 'Voyages & vacances',
  icon: 'NotebookPen',
  accent: 'red',
  description: 'Gardez les souvenirs, les adresses et les petites histoires du voyage.',
  keywords: ['carnet', 'voyage', 'journal', 'souvenirs', 'notes', 'récit', 'vacances'],
  render() {
    return '<div class="travel-journal" data-journal-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-journal-root]');
    const key = 'boussole:tool:carnet-voyage:v1';
    let entries = [];
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      entries = Array.isArray(parsed) ? parsed : [];
    } catch { entries = []; }
    const save = () => {
      try { localStorage.setItem(key, JSON.stringify(entries)); } catch { /* mémoire seulement */ }
    };

    function render() {
      mount.innerHTML = `
        <div class="tracker">
          <div class="tracker__head">
            <div class="stat-grid tracker-stats">
              <div class="stat-tile"><strong>${entries.length}</strong><span>${entries.length > 1 ? 'Souvenirs' : 'Souvenir'}</span></div>
              <div class="stat-tile"><strong>${new Set(entries.map((entry) => entry.place).filter(Boolean)).size}</strong><span>Lieux</span></div>
            </div>
          </div>
          <form class="tracker-add tracker-add--notes" data-journal-form autocomplete="off">
            <div class="field-row">
              <div class="field">
                <label for="journal-title">Titre</label>
                <input class="input" id="journal-title" data-journal="title" type="text" placeholder="Ex. : première soirée à Lisbonne" maxlength="100" />
              </div>
              <div class="field">
                <label for="journal-place">Lieu</label>
                <input class="input" id="journal-place" data-journal="place" type="text" placeholder="Ex. : Alfama" maxlength="80" />
              </div>
            </div>
            <div class="field">
              <label for="journal-date">Date</label>
              <input class="input" id="journal-date" data-journal="date" type="date" value="${todayISO()}" />
            </div>
            <div class="field">
              <label for="journal-story">Votre souvenir</label>
              <textarea class="textarea" id="journal-story" data-journal="story" rows="4" placeholder="Une anecdote, une adresse, une impression…"></textarea>
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Plus')}<span>Ajouter au carnet</span></button>
          </form>
          <div class="tracker-list">
            ${entries.length ? entries.map((entry) => `
              <article class="tracker-note" data-entry-id="${escapeHtml(entry.id)}">
                <div class="tracker-note__head">
                  <div>
                    <h3>${escapeHtml(entry.title || 'Souvenir')}</h3>
                    <small>${escapeHtml(entry.place || 'Lieu non précisé')} · ${escapeHtml(formatFrenchDate(entry.date) || '')}</small>
                  </div>
                  <button type="button" class="tracker-del" data-journal-delete="${escapeHtml(entry.id)}" aria-label="Supprimer ce souvenir" title="Supprimer">${icon('X')}</button>
                </div>
                <p>${escapeHtml(entry.story || '').replace(/\n/g, '<br />')}</p>
              </article>`).join('') : '<p class="tracker-empty">Votre carnet est vide. Ajoutez un premier souvenir.</p>'}
          </div>
          <div class="tracker__foot">
            ${entries.length ? `<button type="button" class="text-btn" data-journal-clear>${icon('Trash2')}<span>Tout effacer</span></button>` : ''}
          </div>
          <div class="note">${icon('Info')}<p>Vos souvenirs restent sur cet appareil. Aucun texte n’est envoyé sur Internet.</p></div>
        </div>`;

      mount.querySelector('[data-journal-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const title = mount.querySelector('[data-journal="title"]').value.trim();
        const place = mount.querySelector('[data-journal="place"]').value.trim();
        const date = mount.querySelector('[data-journal="date"]').value;
        const story = mount.querySelector('[data-journal="story"]').value.trim();
        if (!title && !story) {
          showToast('Écrivez un titre ou un souvenir.');
          return;
        }
        entries.unshift({ id: uid('jr'), title: title || 'Souvenir', place, date, story, createdAt: Date.now() });
        save();
        render();
      });
      mount.querySelectorAll('[data-journal-delete]').forEach((btn) => {
        btn.addEventListener('click', () => {
          entries = entries.filter((entry) => entry.id !== btn.dataset.journalDelete);
          save();
          render();
        });
      });
      mount.querySelector('[data-journal-clear]')?.addEventListener('click', () => {
        entries = [];
        save();
        render();
        showToast('Carnet effacé.');
      });
    }

    render();
  },
};

/* ------------------------------ Compte à rebours ------------------------- */

const compteAReboursDepart = {
  id: 'compte-a-rebours-depart',
  title: 'Compte à rebours du départ',
  category: 'Voyages & vacances',
  icon: 'Plane',
  accent: 'ink',
  description: 'Les jours, heures et minutes qui vous séparent du prochain départ.',
  keywords: ['compte à rebours', 'départ', 'voyage', 'vacances', 'jours', 'heures', 'attente'],
  render() {
    return '<div class="travel-countdown" data-countdown-root></div>';
  },
  init(root) {
    const mount = root.querySelector('[data-countdown-root]');
    const key = 'boussole:tool:compte-a-rebours-depart:v1';
    const defaultDate = addDateDuration(todayISO(), 30, 'days');
    let target = `${defaultDate}T09:00`;
    try {
      const stored = localStorage.getItem(key);
      if (stored && !Number.isNaN(new Date(stored).getTime())) target = stored;
    } catch { /* valeur par défaut */ }

    let timer = null;
    const save = () => {
      try { localStorage.setItem(key, target); } catch { /* mémoire seulement */ }
    };

    function paint() {
      const targetDate = new Date(target);
      const diff = targetDate.getTime() - Date.now();
      const past = diff <= 0;
      const total = Math.max(0, diff);
      const days = Math.floor(total / 86400000);
      const hours = Math.floor((total % 86400000) / 3600000);
      const minutes = Math.floor((total % 3600000) / 60000);
      const seconds = Math.floor((total % 60000) / 1000);
      const values = mount.querySelectorAll('[data-count]');
      if (values.length === 4) {
        [days, hours, minutes, seconds].forEach((value, index) => {
          values[index].textContent = String(value).padStart(2, '0');
        });
      }
      const status = mount.querySelector('[data-countdown-status]');
      if (status) {
        status.textContent = past
          ? 'C’est le grand départ !'
          : `Départ le ${targetDate.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} à ${targetDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
        status.classList.toggle('is-past', past);
      }
    }

    function render() {
      const datePart = target.slice(0, 10);
      const timePart = target.slice(11, 16) || '09:00';
      mount.innerHTML = `
        <div class="tracker">
          <div class="countdown-grid" aria-live="polite">
            <div class="countdown-tile"><strong data-count>00</strong><span>jours</span></div>
            <div class="countdown-tile"><strong data-count>00</strong><span>heures</span></div>
            <div class="countdown-tile"><strong data-count>00</strong><span>minutes</span></div>
            <div class="countdown-tile"><strong data-count>00</strong><span>secondes</span></div>
          </div>
          <p class="countdown-status" data-countdown-status></p>
          <form class="tracker-add" data-countdown-form autocomplete="off">
            <div class="field">
              <label for="countdown-date">Date du départ</label>
              <input class="input" id="countdown-date" data-countdown="date" type="date" value="${escapeHtml(datePart)}" />
            </div>
            <div class="field">
              <label for="countdown-time">Heure</label>
              <input class="input" id="countdown-time" data-countdown="time" type="time" value="${escapeHtml(timePart)}" />
            </div>
            <button type="submit" class="btn btn--ink tracker-add__btn">${icon('Save')}<span>Enregistrer</span></button>
          </form>
          <div class="note">${icon('Info')}<p>Le compte à rebours tourne tant que cette fenêtre reste ouverte. Votre date est conservée dans le navigateur.</p></div>
        </div>`;
      mount.querySelector('[data-countdown-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const date = mount.querySelector('[data-countdown="date"]').value;
        const time = mount.querySelector('[data-countdown="time"]').value || '09:00';
        if (!parseISODate(date)) {
          showToast('Choisissez une date valide.');
          return;
        }
        target = `${date}T${time}`;
        save();
        paint();
        showToast('Date de départ enregistrée.');
      });
      paint();
    }

    render();
    timer = setInterval(paint, 1000);
    return () => clearInterval(timer);
  },
};

export const voyagesTools = [
  decalageHoraire,
  listeValise,
  checklistVoyage,
  planningVoyage,
  dureeSejour,
  budgetQuotidien,
  partageDepenses,
  convertisseurDistances,
  generateurItineraires,
  carnetVoyage,
  compteAReboursDepart,
];
