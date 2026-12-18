import './auto.css';
import {
  fmt, fmtFlex, money,
} from '../lib/ui.js';
import { calcTool, converterTool } from '../lib/toolkit.js';
import { trackerTool } from '../lib/tracker.js';

const CAT = 'Auto & déplacements';
const pad2 = (value) => String(value).padStart(2, '0');

/* ------------------------------ Aides dates ------------------------------ */

function localISO(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseLocalDate(iso) {
  if (typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function addYearsClamped(date, years) {
  const year = date.getFullYear() + years;
  const month = date.getMonth();
  return new Date(year, month, Math.min(date.getDate(), daysInMonth(year, month)));
}

function addMonthsClamped(date, months) {
  const total = date.getFullYear() * 12 + date.getMonth() + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  return new Date(year, month, Math.min(date.getDate(), daysInMonth(year, month)));
}

function formatDateFR(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

const TODAY = new Date();
const TODAY_MIDNIGHT = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate());
const LAST_CT_DEFAULT = localISO(addMonthsClamped(TODAY_MIDNIGHT, -18));

/* ======================================================================== */
/* 1. Consommation de carburant                                             */
/* ======================================================================== */

const consommationCarburant = calcTool({
  id: 'consommation-carburant',
  title: 'Consommation de carburant',
  category: CAT,
  icon: 'Fuel',
  accent: 'red',
  description: 'Passez des litres consommés aux L/100 km, aux MPG et au coût annuel.',
  keywords: ['carburant', 'consommation', 'litres', '100 km', 'mpg', 'essence', 'diesel', 'coût', 'cout', 'voiture', 'auto', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance parcourue', type: 'number', default: 600, min: 1, step: 1, unit: 'km' },
    { id: 'litres', label: 'Carburant consommé', type: 'number', default: 45, min: 0.1, step: 0.1, unit: 'L' },
    { id: 'prix', label: 'Prix du carburant', type: 'number', default: 1.75, min: 0, step: 0.01, unit: '€/L' },
    { id: 'kmAn', label: 'Kilométrage annuel', type: 'number', default: 12000, min: 0, step: 500, unit: 'km/an' },
  ],
  note: 'Le MPG affiché est le gallon américain (US). Le coût annuel est une projection au prix actuel, hors entretien et assurance.',
  resultLabel: 'Consommation moyenne',
  compute(values) {
    const distance = Number(values.distance);
    const litres = Number(values.litres);
    const price = Number(values.prix);
    const kmYear = Number(values.kmAn);
    if (![distance, litres, price, kmYear].every(Number.isFinite) || distance <= 0 || litres <= 0 || price < 0 || kmYear < 0) return null;
    const l100 = (litres / distance) * 100;
    const kmPerL = distance / litres;
    const mpgUs = kmPerL * 2.352145;
    const mpgUk = kmPerL * 2.824809;
    const cost100 = l100 * price;
    const annualLitres = (l100 / 100) * kmYear;
    const annualCost = annualLitres * price;
    return {
      value: `${fmt(l100, 1)} L/100 km`,
      sub: `${fmt(kmPerL, 2)} km/L · ${fmt(mpgUs, 1)} MPG US`,
      rows: [
        ['Kilomètres par litre', `${fmt(kmPerL, 2)} km/L`],
        ['MPG américain', fmt(mpgUs, 1)],
        ['MPG britannique', fmt(mpgUk, 1)],
        ['Coût aux 100 km', money(cost100)],
        ['Litres par an', `${fmt(annualLitres, 0)} L`],
        ['Coût annuel estimé', money(annualCost), true],
      ],
      copy: `Consommation : ${fmt(l100, 1)} L/100 km (${fmt(kmPerL, 2)} km/L, ${fmt(mpgUs, 1)} MPG US). Coût : ${money(cost100)} aux 100 km, ${money(annualCost)} par an pour ${fmt(kmYear, 0)} km.`,
    };
  },
});

/* ======================================================================== */
/* 2. Coût d’un trajet                                                      */
/* ======================================================================== */

const coutTrajet = calcTool({
  id: 'cout-trajet',
  title: 'Coût d’un trajet',
  category: CAT,
  icon: 'Route',
  accent: 'blue',
  description: 'Estimez le carburant, les péages et la part de chacun pour un trajet en voiture.',
  keywords: ['trajet', 'voyage', 'voiture', 'carburant', 'péages', 'peages', 'coût', 'cout', 'partage', 'aller-retour', 'auto', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance aller', type: 'number', default: 300, min: 1, step: 1, unit: 'km' },
    { id: 'conso', label: 'Consommation', type: 'number', default: 6.5, min: 0, step: 0.1, unit: 'L/100 km' },
    { id: 'prix', label: 'Prix du carburant', type: 'number', default: 1.75, min: 0, step: 0.01, unit: '€/L' },
    { id: 'peages', label: 'Péages', type: 'number', default: 25, min: 0, step: 1, unit: '€' },
    { id: 'personnes', label: 'Personnes à bord', type: 'number', default: 2, min: 1, step: 1, integer: true },
    { id: 'allerRetour', label: 'Compter l’aller-retour', type: 'checkbox', default: false },
  ],
  note: 'Le calcul ne comprend ni l’usure du véhicule, ni l’assurance, ni le stationnement. Pour un aller-retour, cochez la case.',
  resultLabel: 'Coût du trajet',
  compute(values) {
    const distance = Number(values.distance);
    const conso = Number(values.conso);
    const price = Number(values.prix);
    const peages = Number(values.peages);
    const people = Math.floor(Number(values.personnes));
    if (![distance, conso, price, peages, people].every(Number.isFinite) || distance <= 0 || conso < 0 || price < 0 || peages < 0 || people < 1) return null;
    const effectiveDistance = distance * (values.allerRetour ? 2 : 1);
    const litres = (effectiveDistance * conso) / 100;
    const fuel = litres * price;
    const total = fuel + peages;
    const perPerson = total / people;
    return {
      value: money(total),
      sub: `${fmt(effectiveDistance, 0)} km · ${money(perPerson)} par personne`,
      rows: [
        ['Distance totale', `${fmt(effectiveDistance, 0)} km`],
        ['Carburant consommé', `${fmt(litres, 1)} L`],
        ['Coût du carburant', money(fuel)],
        ['Péages', money(peages)],
        ['Coût total', money(total)],
        ['Par personne', money(perPerson), true],
      ],
      copy: `Trajet de ${fmt(effectiveDistance, 0)} km : ${money(fuel)} de carburant + ${money(peages)} de péages = ${money(total)}, soit ${money(perPerson)} par personne.`,
    };
  },
});

/* ======================================================================== */
/* 3. Frais kilométriques                                                   */
/* ======================================================================== */

const fraisKilometriques = calcTool({
  id: 'frais-kilometriques',
  title: 'Frais kilométriques',
  category: CAT,
  icon: 'Receipt',
  accent: 'yellow',
  description: 'Comparez un remboursement au barème avec le coût réel de votre véhicule.',
  keywords: ['frais', 'kilométriques', 'kilometriques', 'barème', 'bareme', 'remboursement', 'voiture', 'auto', 'assurance', 'entretien', 'carburant', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance parcourue', type: 'number', default: 12000, min: 1, step: 100, unit: 'km' },
    { id: 'bareme', label: 'Barème au kilomètre', type: 'number', default: 0.53, min: 0, step: 0.01, unit: '€/km' },
    { id: 'assurance', label: 'Assurance annuelle', type: 'number', default: 650, min: 0, step: 10, unit: '€' },
    { id: 'entretien', label: 'Entretien annuel', type: 'number', default: 500, min: 0, step: 10, unit: '€' },
    { id: 'carburant', label: 'Carburant annuel', type: 'number', default: 1100, min: 0, step: 10, unit: '€' },
  ],
  note: 'Barème personnalisable : vérifiez le barème officiel applicable à votre situation. Pour un trajet ponctuel, mettez 0 dans les frais annuels.',
  resultLabel: 'Remboursement estimé',
  compute(values) {
    const distance = Number(values.distance);
    const bareme = Number(values.bareme);
    const assurance = Number(values.assurance);
    const entretien = Number(values.entretien);
    const carburant = Number(values.carburant);
    if (![distance, bareme, assurance, entretien, carburant].every(Number.isFinite) || distance <= 0 || bareme < 0 || assurance < 0 || entretien < 0 || carburant < 0) return null;
    const remboursement = distance * bareme;
    const totalCost = assurance + entretien + carburant;
    const costPerKm = totalCost / distance;
    const difference = remboursement - totalCost;
    return {
      value: money(remboursement),
      sub: `${money(costPerKm)} de coût réel par km`,
      rows: [
        ['Distance', `${fmt(distance, 0)} km`],
        ['Barème', `${fmtFlex(bareme, 2)} €/km`],
        ['Remboursement', money(remboursement)],
        ['Coût annuel du véhicule', money(totalCost)],
        ['Coût réel par km', money(costPerKm)],
        ['Écart remboursement − coût', `${difference >= 0 ? '+' : ''}${money(difference)}`, true],
      ],
      copy: `Frais kilométriques : ${fmt(distance, 0)} km × ${fmtFlex(bareme, 2)} €/km = ${money(remboursement)}. Coût réel : ${money(totalCost)} (${money(costPerKm)}/km), écart : ${money(difference)}.`,
    };
  },
});

/* ======================================================================== */
/* 4. Coût des péages                                                       */
/* ======================================================================== */

const coutPeages = calcTool({
  id: 'cout-peages',
  title: 'Coût des péages',
  category: CAT,
  icon: 'Route',
  accent: 'blue',
  description: 'Additionnez carburant, péages et stationnement pour connaître le vrai coût d’un trajet.',
  keywords: ['péages', 'peages', 'autoroute', 'carburant', 'stationnement', 'parking', 'trajet', 'voiture', 'auto', 'coût', 'cout', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance', type: 'number', default: 450, min: 1, step: 1, unit: 'km' },
    { id: 'conso', label: 'Consommation', type: 'number', default: 6.5, min: 0, step: 0.1, unit: 'L/100 km' },
    { id: 'prix', label: 'Prix du carburant', type: 'number', default: 1.75, min: 0, step: 0.01, unit: '€/L' },
    { id: 'peages', label: 'Péages', type: 'number', default: 38, min: 0, step: 1, unit: '€' },
    { id: 'stationnement', label: 'Stationnement', type: 'number', default: 12, min: 0, step: 1, unit: '€' },
    { id: 'personnes', label: 'Personnes', type: 'number', default: 2, min: 1, step: 1, integer: true },
  ],
  note: 'Vérifiez le tarif des péages sur votre itinéraire : les prix varient selon le véhicule, la classe et le badge.',
  resultLabel: 'Coût total',
  compute(values) {
    const distance = Number(values.distance);
    const conso = Number(values.conso);
    const price = Number(values.prix);
    const peages = Number(values.peages);
    const parking = Number(values.stationnement);
    const people = Math.floor(Number(values.personnes));
    if (![distance, conso, price, peages, parking, people].every(Number.isFinite) || distance <= 0 || conso < 0 || price < 0 || peages < 0 || parking < 0 || people < 1) return null;
    const fuel = (distance * conso * price) / 100;
    const total = fuel + peages + parking;
    return {
      value: money(total),
      sub: `${money(fuel)} de carburant · ${money(peages)} de péages`,
      rows: [
        ['Carburant', money(fuel)],
        ['Péages', money(peages)],
        ['Stationnement', money(parking)],
        ['Coût total', money(total)],
        ['Par personne', money(total / people), true],
      ],
      copy: `Trajet : ${money(fuel)} de carburant + ${money(peages)} de péages + ${money(parking)} de stationnement = ${money(total)}, soit ${money(total / people)} par personne.`,
    };
  },
});

/* ======================================================================== */
/* 5. Budget vacances en voiture                                            */
/* ======================================================================== */

const budgetVacancesVoiture = calcTool({
  id: 'budget-vacances-voiture',
  title: 'Budget vacances en voiture',
  category: CAT,
  icon: 'Luggage',
  accent: 'yellow',
  description: 'Préparez le budget carburant, péages et petites dépenses d’un road trip.',
  keywords: ['vacances', 'road trip', 'voiture', 'budget', 'carburant', 'péages', 'peages', 'parking', 'entretien', 'voyage', 'auto', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance totale', type: 'number', default: 800, min: 1, step: 10, unit: 'km' },
    { id: 'conso', label: 'Consommation', type: 'number', default: 6.5, min: 0, step: 0.1, unit: 'L/100 km' },
    { id: 'prix', label: 'Prix du carburant', type: 'number', default: 1.75, min: 0, step: 0.01, unit: '€/L' },
    { id: 'peages', label: 'Péages', type: 'number', default: 60, min: 0, step: 1, unit: '€' },
    { id: 'parking', label: 'Stationnement', type: 'number', default: 40, min: 0, step: 1, unit: '€' },
    { id: 'entretien', label: 'Entretien / contrôle', type: 'number', default: 30, min: 0, step: 1, unit: '€' },
    { id: 'extras', label: 'Extras (cafés, imprévus)', type: 'number', default: 80, min: 0, step: 1, unit: '€' },
    { id: 'personnes', label: 'Voyageurs', type: 'number', default: 4, min: 1, step: 1, integer: true },
  ],
  note: 'Budget routier uniquement : il ne comprend ni l’hébergement, ni les repas, ni les activités sur place.',
  resultLabel: 'Budget voiture',
  compute(values) {
    const distance = Number(values.distance);
    const conso = Number(values.conso);
    const price = Number(values.prix);
    const peages = Number(values.peages);
    const parking = Number(values.parking);
    const entretien = Number(values.entretien);
    const extras = Number(values.extras);
    const people = Math.floor(Number(values.personnes));
    if (![distance, conso, price, peages, parking, entretien, extras, people].every(Number.isFinite) || distance <= 0 || conso < 0 || price < 0 || peages < 0 || parking < 0 || entretien < 0 || extras < 0 || people < 1) return null;
    const litres = (distance * conso) / 100;
    const fuel = litres * price;
    const total = fuel + peages + parking + entretien + extras;
    return {
      value: money(total),
      sub: `${money(total / people)} par personne · ${fmt(distance, 0)} km`,
      rows: [
        ['Carburant', `${money(fuel)} (${fmt(litres, 1)} L)`],
        ['Péages', money(peages)],
        ['Stationnement', money(parking)],
        ['Entretien / contrôle', money(entretien)],
        ['Extras', money(extras)],
        ['Budget total', money(total)],
        ['Par personne', money(total / people), true],
      ],
      copy: `Budget voiture pour ${fmt(distance, 0)} km : ${money(total)}, soit ${money(total / people)} par personne (carburant ${money(fuel)}, péages ${money(peages)}, parking ${money(parking)}, extras ${money(entretien + extras)}).`,
    };
  },
});

/* ======================================================================== */
/* 6. Suivi des dépenses auto                                               */
/* ======================================================================== */

const suiviDepensesAuto = trackerTool({
  id: 'suivi-depenses-auto',
  title: 'Dépenses auto',
  category: CAT,
  icon: 'Fuel',
  accent: 'red',
  description: 'Notez les pleins, assurances, réparations et péages pour connaître le coût réel de la voiture.',
  keywords: ['dépenses', 'depenses', 'voiture', 'auto', 'carburant', 'assurance', 'entretien', 'réparation', 'reparation', 'péages', 'peages', 'budget', 'suivi'],
  mode: 'ledger',
  inputLabel: 'Dépense',
  placeholder: 'Ex. : plein d’essence…',
  addLabel: 'Ajouter la dépense',
  totalLabel: 'Total dépensé',
  fields: [
    { id: 'amount', label: 'Montant', type: 'number', unit: '€', default: '', required: true, step: 'any' },
    {
      id: 'categorie', label: 'Catégorie', type: 'select', default: 'Carburant',
      options: ['Carburant', 'Assurance', 'Entretien', 'Réparation', 'Péages', 'Stationnement', 'Autre'],
    },
    { id: 'date', label: 'Date', type: 'date', default: localISO() },
  ],
  note: 'Les dépenses sont enregistrées sur cet appareil. Le total vous aide à suivre votre budget, sans banque ni compte.',
});

/* ======================================================================== */
/* 7. Suivi des entretiens                                                  */
/* ======================================================================== */

const suiviEntretiens = trackerTool({
  id: 'suivi-entretiens',
  title: 'Entretiens auto',
  category: CAT,
  icon: 'Settings2',
  accent: 'blue',
  description: 'Planifiez vidange, pneus et contrôle technique, avec une date et un kilométrage.',
  keywords: ['entretien', 'voiture', 'auto', 'vidange', 'pneus', 'contrôle technique', 'controle technique', 'kilométrage', 'kilometrage', 'révision', 'revision', 'suivi'],
  mode: 'tasks',
  inputLabel: 'Entretien à prévoir',
  placeholder: 'Ex. : vidange…',
  addLabel: 'Ajouter',
  totalLabel: 'Entretiens',
  fields: [
    { id: 'date', label: 'Échéance', type: 'date' },
    { id: 'km', label: 'Kilométrage', type: 'number', min: 0, step: 1000, unit: 'km' },
  ],
  note: 'Ajoutez une ligne par entretien, puis cochez-la une fois réalisée. Pour le prochain, créez une nouvelle ligne avec la date suivante.',
});

/* ======================================================================== */
/* 8. Rappel de contrôle technique                                          */
/* ======================================================================== */

const rappelControleTechnique = calcTool({
  id: 'rappel-controle-technique',
  title: 'Contrôle technique',
  category: CAT,
  icon: 'CalendarCheck',
  accent: 'red',
  description: 'Calculez la prochaine échéance du contrôle technique et le nombre de jours restants.',
  keywords: ['contrôle technique', 'controle technique', 'voiture', 'auto', 'échéance', 'echeance', 'rappel', 'date', 'mise en circulation', 'sécurité', 'securite'],
  fields: [
    {
      id: 'typeDate', label: 'Date de référence', type: 'select', default: 'derniere',
      options: [
        { value: 'derniere', label: 'Dernier contrôle technique' },
        { value: 'circulation', label: 'Mise en circulation du véhicule' },
      ],
    },
    { id: 'dateRef', label: 'Date', type: 'date', default: LAST_CT_DEFAULT },
  ],
  note: 'Règle générale pour une voiture particulière en France : premier contrôle dans les 4 ans suivant la mise en circulation, puis tous les 2 ans. Vérifiez votre cas particulier (utilitaire, collection, etc.).',
  resultLabel: 'Prochaine échéance',
  compute(values) {
    const reference = parseLocalDate(values.dateRef);
    if (!reference) return null;
    const today = new Date();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let next;
    if (values.typeDate === 'circulation') {
      next = addYearsClamped(reference, 4);
      while (next.getTime() < todayMidnight.getTime()) next = addYearsClamped(next, 2);
    } else {
      next = addYearsClamped(reference, 2);
    }
    const days = Math.round((next.getTime() - todayMidnight.getTime()) / 86_400_000);
    const status = days < 0 ? `Dépassé de ${fmtFlex(Math.abs(days), 0)} j` : days === 0 ? 'Aujourd’hui' : `Dans ${fmtFlex(days, 0)} j`;
    return {
      value: days < 0 ? `Dépassé de ${fmtFlex(Math.abs(days), 0)} j` : days === 0 ? 'Aujourd’hui' : `Dans ${fmtFlex(days, 0)} j`,
      sub: `${formatDateFR(next)} · ${status}`,
      rows: [
        ['Date de référence', formatDateFR(reference)],
        ['Type de date', values.typeDate === 'circulation' ? 'Mise en circulation' : 'Dernier contrôle'],
        ['Prochaine échéance', formatDateFR(next)],
        ['Jours restants', status, true],
      ],
      copy: `Contrôle technique : prochaine échéance le ${formatDateFR(next)} (${status}).`,
    };
  },
});

/* ======================================================================== */
/* 9. Rappel de vidange                                                     */
/* ======================================================================== */

const rappelVidange = calcTool({
  id: 'rappel-vidange',
  title: 'Rappel de vidange',
  category: CAT,
  icon: 'Gauge',
  accent: 'yellow',
  description: 'Estimez la prochaine vidange en kilomètres et en mois selon votre usage.',
  keywords: ['vidange', 'huile', 'voiture', 'auto', 'entretien', 'kilométrage', 'kilometrage', 'rappel', 'échéance', 'echeance', 'mécanicien', 'mecanicien'],
  fields: [
    { id: 'kmActuel', label: 'Kilométrage actuel', type: 'number', default: 85000, min: 0, step: 1000, unit: 'km' },
    { id: 'kmDerniere', label: 'Kilométrage à la dernière vidange', type: 'number', default: 75000, min: 0, step: 1000, unit: 'km' },
    { id: 'intervalle', label: 'Intervalle de vidange', type: 'number', default: 15000, min: 1000, step: 1000, unit: 'km' },
    { id: 'kmParAn', label: 'Kilométrage annuel', type: 'number', default: 12000, min: 1, step: 500, unit: 'km/an' },
  ],
  note: 'Respectez l’intervalle indiqué par le constructeur (kilomètres ou durée, selon le premier atteint). Ce calculateur est une estimation basée sur votre rythme annuel.',
  resultLabel: 'Prochaine vidange',
  compute(values) {
    const current = Number(values.kmActuel);
    const last = Number(values.kmDerniere);
    const interval = Number(values.intervalle);
    const perYear = Number(values.kmParAn);
    if (![current, last, interval, perYear].every(Number.isFinite) || current < 0 || last < 0 || interval <= 0 || perYear <= 0) return null;
    const nextKm = last + interval;
    const remaining = nextKm - current;
    const months = remaining > 0 ? remaining / (perYear / 12) : 0;
    const today = new Date();
    const estimate = addMonthsClamped(new Date(today.getFullYear(), today.getMonth(), today.getDate()), Math.ceil(months));
    const status = remaining <= 0 ? `Dépassée de ${fmtFlex(Math.abs(remaining), 0)} km` : `Dans ${fmtFlex(remaining, 0)} km`;
    return {
      value: remaining <= 0 ? 'À faire maintenant' : `Dans ${fmtFlex(remaining, 0)} km`,
      sub: remaining <= 0 ? status : `≈ dans ${fmtFlex(months, 1)} mois (${formatDateFR(estimate)})`,
      rows: [
        ['Dernière vidange', `${fmt(last, 0)} km`],
        ['Prochaine échéance', `${fmt(nextKm, 0)} km`],
        ['Kilométrage restant', `${fmtFlex(remaining, 0)} km`],
        ['Rythme annuel', `${fmt(perYear, 0)} km/an`],
        ['Estimation en mois', remaining <= 0 ? 'À faire' : `${fmtFlex(months, 1)} mois`],
        ['Statut', status, true],
      ],
      copy: `Vidange : prochaine échéance à ${fmt(nextKm, 0)} km, soit ${status}${remaining > 0 ? ` (environ ${fmtFlex(months, 1)} mois, vers le ${formatDateFR(estimate)})` : ''}.`,
    };
  },
});

/* ======================================================================== */
/* 10. Mensualités auto                                                     */
/* ======================================================================== */

const mensualitesAuto = calcTool({
  id: 'mensualites-auto',
  title: 'Mensualités auto',
  category: CAT,
  icon: 'CreditCard',
  accent: 'blue',
  description: 'Estimez la mensualité d’un crédit auto, assurance comprise.',
  keywords: ['crédit auto', 'credit auto', 'mensualité', 'mensualite', 'voiture', 'auto', 'apport', 'reprise', 'taux', 'assurance', 'financement', 'calcul'],
  fields: [
    { id: 'prix', label: 'Prix du véhicule', type: 'number', default: 24000, min: 0, step: 100, unit: '€' },
    { id: 'apport', label: 'Apport', type: 'number', default: 3000, min: 0, step: 100, unit: '€' },
    { id: 'reprise', label: 'Reprise de l’ancien véhicule', type: 'number', default: 0, min: 0, step: 100, unit: '€' },
    { id: 'taux', label: 'Taux annuel du crédit', type: 'number', default: 4.2, min: 0, step: 0.1, unit: '%' },
    { id: 'duree', label: 'Durée', type: 'number', default: 5, min: 0.5, max: 15, step: 0.5, unit: 'ans' },
    { id: 'assurance', label: 'Assurance mensuelle', type: 'number', default: 55, min: 0, step: 1, unit: '€/mois' },
  ],
  note: 'Estimation hors frais de dossier, carte grise et entretien. L’assurance est facultative : mettez 0 si vous ne voulez pas l’inclure.',
  resultLabel: 'Mensualité totale',
  compute(values) {
    const price = Number(values.prix);
    const down = Number(values.apport);
    const tradeIn = Number(values.reprise);
    const rate = Number(values.taux);
    const years = Number(values.duree);
    const insurance = Number(values.assurance);
    if (![price, down, tradeIn, rate, years, insurance].every(Number.isFinite) || price < 0 || down < 0 || tradeIn < 0 || rate < 0 || years <= 0 || years > 15 || insurance < 0) return null;
    const financed = Math.max(0, price - down - tradeIn);
    const months = Math.round(years * 12);
    const monthlyRate = rate / 100 / 12;
    const loan = financed === 0 ? 0 : monthlyRate === 0 ? financed / months : (financed * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
    const interest = loan * months - financed;
    const totalMonthly = loan + insurance;
    const totalPaid = down + tradeIn + loan * months + insurance * months;
    return {
      value: money(totalMonthly),
      sub: `${money(loan)} de crédit + ${money(insurance)} d’assurance`,
      rows: [
        ['Montant financé', money(financed)],
        ['Mensualité du crédit', money(loan)],
        ['Assurance mensuelle', money(insurance)],
        ['Mensualité totale', money(totalMonthly)],
        ['Intérêts du crédit', money(interest)],
        ['Total payé sur la durée', money(totalPaid), true],
      ],
      copy: `Crédit auto : ${money(totalMonthly)} par mois pendant ${months} mois (crédit ${money(loan)} + assurance ${money(insurance)}). Montant financé : ${money(financed)}, intérêts : ${money(interest)}, total payé : ${money(totalPaid)}.`,
    };
  },
});

/* ======================================================================== */
/* 11. Comparateur de consommation                                          */
/* ======================================================================== */

const comparateurConsommation = calcTool({
  id: 'comparateur-consommation',
  title: 'Comparateur de voitures',
  category: CAT,
  icon: 'ChartBar',
  accent: 'yellow',
  description: 'Comparez le coût carburant et entretien de deux véhicules sur plusieurs années.',
  keywords: ['comparateur', 'voiture', 'auto', 'consommation', 'carburant', 'coût', 'cout', 'entretien', 'achat', 'budget', '5 ans', 'calcul'],
  fields: [
    { id: 'prixA', label: 'Véhicule A — prix d’achat', type: 'number', default: 25000, min: 0, step: 500, unit: '€' },
    { id: 'consoA', label: 'Véhicule A — consommation', type: 'number', default: 5.5, min: 0, step: 0.1, unit: 'L/100 km' },
    { id: 'entretienA', label: 'Véhicule A — entretien annuel', type: 'number', default: 500, min: 0, step: 50, unit: '€/an' },
    { id: 'prixB', label: 'Véhicule B — prix d’achat', type: 'number', default: 21000, min: 0, step: 500, unit: '€' },
    { id: 'consoB', label: 'Véhicule B — consommation', type: 'number', default: 6.5, min: 0, step: 0.1, unit: 'L/100 km' },
    { id: 'entretienB', label: 'Véhicule B — entretien annuel', type: 'number', default: 450, min: 0, step: 50, unit: '€/an' },
    { id: 'kmAn', label: 'Kilométrage annuel commun', type: 'number', default: 12000, min: 1, step: 500, unit: 'km/an' },
    { id: 'prixCarburant', label: 'Prix du carburant', type: 'number', default: 1.75, min: 0, step: 0.01, unit: '€/L' },
    { id: 'annees', label: 'Durée de comparaison', type: 'number', default: 5, min: 1, max: 15, step: 1, unit: 'ans' },
  ],
  note: 'Comparaison hors assurance, décote, réparations imprévues et frais de financement. Les deux véhicules sont supposés rouler le même nombre de kilomètres.',
  resultLabel: 'Écart sur la durée',
  compute(values) {
    const priceA = Number(values.prixA);
    const consoA = Number(values.consoA);
    const maintA = Number(values.entretienA);
    const priceB = Number(values.prixB);
    const consoB = Number(values.consoB);
    const maintB = Number(values.entretienB);
    const kmYear = Number(values.kmAn);
    const fuelPrice = Number(values.prixCarburant);
    const years = Number(values.annees);
    if (![priceA, consoA, maintA, priceB, consoB, maintB, kmYear, fuelPrice, years].every(Number.isFinite) || priceA < 0 || consoA < 0 || maintA < 0 || priceB < 0 || consoB < 0 || maintB < 0 || kmYear <= 0 || fuelPrice < 0 || years <= 0) return null;
    const fuelA = (kmYear / 100) * consoA * fuelPrice;
    const fuelB = (kmYear / 100) * consoB * fuelPrice;
    const annualA = fuelA + maintA;
    const annualB = fuelB + maintB;
    const totalA = priceA + annualA * years;
    const totalB = priceB + annualB * years;
    const difference = totalB - totalA;
    const cheaper = difference > 0 ? 'A' : difference < 0 ? 'B' : null;
    return {
      value: difference === 0 ? 'Coût identique' : `${money(Math.abs(difference))} d’écart`,
      sub: difference === 0 ? `Sur ${fmt(years, 0)} ans` : `Véhicule ${cheaper} moins cher sur ${fmt(years, 0)} ans`,
      rows: [
        ['Véhicule A — carburant / an', money(fuelA)],
        ['Véhicule A — coût annuel', money(annualA)],
        ['Véhicule A — total avec achat', money(totalA)],
        ['Véhicule B — carburant / an', money(fuelB)],
        ['Véhicule B — coût annuel', money(annualB)],
        ['Véhicule B — total avec achat', money(totalB)],
        ['Écart B − A', `${difference >= 0 ? '+' : ''}${money(difference)}`, true],
      ],
      copy: `Comparaison sur ${fmt(years, 0)} ans : véhicule A ${money(totalA)}, véhicule B ${money(totalB)}. ${difference === 0 ? 'Coût identique.' : `Le véhicule ${cheaper} revient ${money(Math.abs(difference))} de moins.`}`,
    };
  },
});

/* ======================================================================== */
/* 12. Convertisseur de vitesse                                             */
/* ======================================================================== */

const SPEED_FACTORS = { kmh: 1 / 3.6, mph: 0.44704, ms: 1, kn: 0.5144444444444445 };

const convertisseurVitesse = converterTool({
  id: 'convertisseur-kmh-mph',
  title: 'Convertisseur km/h ↔ mph',
  category: CAT,
  icon: 'Gauge',
  accent: 'blue',
  description: 'Passez des km/h aux mph, m/s ou nœuds, pour la route comme pour la mer.',
  keywords: ['vitesse', 'km/h', 'mph', 'm/s', 'nœuds', 'noeuds', 'convertisseur', 'voiture', 'auto', 'bateau', 'conversion'],
  units: [
    { id: 'kmh', label: 'Kilomètres par heure (km/h)', symbol: 'km/h' },
    { id: 'mph', label: 'Miles par heure (mph)', symbol: 'mph' },
    { id: 'ms', label: 'Mètres par seconde (m/s)', symbol: 'm/s' },
    { id: 'kn', label: 'Nœuds (kn)', symbol: 'kn' },
  ],
  defaultValue: 100,
  defaultFrom: 'kmh',
  defaultTo: 'mph',
  convert(value, from, to) {
    if (!(from in SPEED_FACTORS) || !(to in SPEED_FACTORS)) return null;
    return (value * SPEED_FACTORS[from]) / SPEED_FACTORS[to];
  },
  note: 'Repères : 1 mph = 1,609344 km/h ; 1 nœud = 1,852 km/h ; 1 m/s = 3,6 km/h.',
  resultLabel: 'Vitesse convertie',
});

/* ======================================================================== */
/* 13. Autonomie électrique                                                 */
/* ======================================================================== */

const autonomieElectrique = calcTool({
  id: 'autonomie-electrique',
  title: 'Autonomie électrique',
  category: CAT,
  icon: 'BatteryCharging',
  accent: 'red',
  description: 'Estimez l’autonomie d’un véhicule électrique selon la batterie, la consommation et le froid.',
  keywords: ['autonomie', 'électrique', 'electrique', 'voiture', 'batterie', 'kwh', 'recharge', 'consommation', 'froid', 'hiver', 'auto', 'calcul'],
  fields: [
    { id: 'capacite', label: 'Capacité de la batterie', type: 'number', default: 52, min: 1, step: 1, unit: 'kWh' },
    { id: 'conso', label: 'Consommation moyenne', type: 'number', default: 16, min: 1, step: 0.5, unit: 'kWh/100 km' },
    { id: 'froid', label: 'Perte par temps froid', type: 'number', default: 15, min: 0, max: 80, step: 1, unit: '%' },
    { id: 'reserve', label: 'Réserve de sécurité', type: 'number', default: 10, min: 0, max: 50, step: 1, unit: '%' },
  ],
  note: 'Estimation indicative. L’autonomie réelle dépend de la vitesse, du relief, du chauffage ou de la climatisation, des pneus et du style de conduite.',
  resultLabel: 'Autonomie estimée',
  compute(values) {
    const capacity = Number(values.capacite);
    const conso = Number(values.conso);
    const coldLoss = Number(values.froid);
    const reserve = Number(values.reserve);
    if (![capacity, conso, coldLoss, reserve].every(Number.isFinite) || capacity <= 0 || conso <= 0 || coldLoss < 0 || coldLoss > 80 || reserve < 0 || reserve > 50) return null;
    const usable = capacity * (1 - reserve / 100);
    const normalRange = (usable / conso) * 100;
    const coldRange = normalRange * (1 - coldLoss / 100);
    return {
      label: 'Autonomie estimée par temps froid',
      value: `${fmtFlex(coldRange, 0)} km`,
      sub: `Par temps doux : ${fmtFlex(normalRange, 0)} km`,
      rows: [
        ['Capacité utile', `${fmtFlex(usable, 1)} kWh`],
        ['Autonomie théorique', `${fmtFlex(normalRange, 0)} km`],
        ['Perte par temps froid', `${fmtFlex(coldLoss, 0)} %`],
        ['Autonomie retenue', `${fmtFlex(coldRange, 0)} km`, true],
        ['Consommation', `${fmtFlex(conso, 1)} kWh/100 km`],
      ],
      copy: `Autonomie électrique : ${fmtFlex(coldRange, 0)} km par temps froid (${fmtFlex(normalRange, 0)} km par temps doux) avec ${fmtFlex(usable, 1)} kWh utiles et ${fmtFlex(conso, 1)} kWh/100 km.`,
    };
  },
});

export const autoTools = [
  consommationCarburant,
  coutTrajet,
  fraisKilometriques,
  coutPeages,
  budgetVacancesVoiture,
  suiviDepensesAuto,
  suiviEntretiens,
  rappelControleTechnique,
  rappelVidange,
  mensualitesAuto,
  comparateurConsommation,
  convertisseurVitesse,
  autonomieElectrique,
];
