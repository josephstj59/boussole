import test from 'node:test';
import assert from 'node:assert/strict';
import * as calc from '../src/lib/calc.js';

const close = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
};

test('pourcentages', () => {
  close(calc.percentOf(15, 80), 12);
  close(calc.percentShare(30, 200), 15);
  assert.equal(calc.percentShare(1, 0), null);
  close(calc.percentChange(120, 150), 25);
  close(calc.percentChange(200, 150), -25);
  assert.equal(calc.percentChange(0, 10), null);
});

test('remise cumulée', () => {
  const r = calc.discountBreakdown(89.9, 30, 10);
  close(r.final, 56.637);
  close(r.saved, 33.263);
  close(r.effectivePercent, 37);
  const capped = calc.discountBreakdown(50, 150);
  close(capped.final, 0);
  close(capped.saved, 50);
});

test('addition, pourboire et partage', () => {
  const r = calc.tipBreakdown(64.5, 15, 2);
  close(r.tip, 9.675);
  close(r.total, 74.175);
  close(r.perPerson, 37.0875);
  const solo = calc.tipBreakdown(10, 0, 0);
  assert.equal(solo.people, 1);
  close(solo.perPerson, 10);
});

test('TVA dans les deux sens', () => {
  const a = calc.vatConvert(100, 20, 'htToTtc');
  close(a.ht, 100);
  close(a.vat, 20);
  close(a.ttc, 120);
  const b = calc.vatConvert(120, 20, 'ttcToHt');
  close(b.ht, 100);
  close(b.vat, 20);
  close(b.ttc, 120);
  const food = calc.vatConvert(100, 5.5, 'htToTtc');
  close(food.ttc, 105.5);
});

test('mensualités de prêt', () => {
  const r = calc.loanPayment(20000, 4.5, 5);
  close(r.monthly, ((20000 * 0.00375) / (1 - Math.pow(1.00375, -60))), 1e-9);
  assert.equal(r.months, 60);
  close(r.total, r.monthly * 60, 1e-6);
  close(r.interest, r.total - 20000, 1e-6);
  const zero = calc.loanPayment(12000, 0, 2);
  close(zero.monthly, 500);
  close(zero.interest, 0);
  assert.equal(calc.loanPayment(0, 3, 5).monthly, 0);
});

test('projection d’épargne', () => {
  const r = calc.savingsProjection(1000, 150, 10, 3);
  const i = 0.03 / 12;
  const n = 120;
  const expected = 1000 * Math.pow(1 + i, n) + 150 * ((Math.pow(1 + i, n) - 1) / i);
  close(r.final, expected, 1e-6);
  close(r.contributed, 19000);
  close(r.interest, expected - 19000, 1e-6);
  const noRate = calc.savingsProjection(500, 100, 2, 0);
  close(noRate.final, 2900);
  close(noRate.interest, 0);
});

test('conversion d’unités', () => {
  close(calc.convertUnit(10, 'longueur', 'km', 'mi'), 6.213711922373339, 1e-9);
  close(calc.convertUnit(1, 'longueur', 'in', 'cm'), 2.54, 1e-9);
  close(calc.convertUnit(1, 'masse', 'kg', 'lb'), 2.2046226218487757, 1e-9);
  close(calc.convertUnit(0, 'temperature', 'c', 'f'), 32);
  close(calc.convertUnit(212, 'temperature', 'f', 'c'), 100, 1e-9);
  close(calc.convertUnit(0, 'temperature', 'k', 'c'), -273.15, 1e-9);
  close(calc.convertUnit(1, 'volume', 'l', 'cup'), 4);
  close(calc.convertUnit(5, 'donnees', 'go', 'mo'), 5000);
  close(calc.convertUnit(100, 'vitesse', 'kmh', 'mph'), 62.13711922373339, 1e-9);
  close(calc.convertUnit(2, 'duree', 'h', 'min'), 120);
  close(calc.convertUnit(1, 'surface', 'm2', 'cm2'), 10000, 1e-6);
  assert.equal(calc.convertUnit(1, 'longueur', 'km', 'nope'), null);
  assert.equal(calc.convertUnit(NaN, 'longueur', 'km', 'mi'), null);
});

test('convertisseur de recettes', () => {
  const flourCup = calc.convertRecipe('farine', 1, 'cup');
  close(flourCup.ml, 250);
  close(flourCup.grams, 132.5);
  close(flourCup.tbsp, 250 / 15);
  close(flourCup.tsp, 50);
  const flourGram = calc.convertRecipe('farine', 100, 'g');
  close(flourGram.ml, 100 / 0.53);
  const water = calc.convertRecipe('eau', 2, 'cl');
  close(water.grams, 20);
  close(water.ml, 20);
  assert.equal(calc.convertRecipe('inconnu', 1, 'cup'), null);
  assert.equal(calc.convertRecipe('farine', -1, 'g'), null);
});

test('doseur de café', () => {
  const r = calc.coffeeDose(2, 60);
  close(r.waterMl, 500);
  close(r.coffeeG, 30);
  close(r.ratio, 1000 / 60);
  close(r.tbsp, 5);
  const moka = calc.coffeeDose(1, 100);
  close(moka.coffeeG, 25);
});

test('mots de passe', () => {
  const options = { upper: true, lower: true, digits: true, symbols: true, avoidAmbiguous: false };
  const res = calc.buildPassword(24, options);
  assert.equal(res.password.length, 24);
  assert.match(res.password, /[A-Z]/);
  assert.match(res.password, /[a-z]/);
  assert.match(res.password, /[0-9]/);
  assert.match(res.password, /[!@#$%^&*()\-_=+\[\]{};:,.?]/);
  assert.ok(res.entropy > 140);
  const safe = calc.buildPassword(32, { ...options, avoidAmbiguous: true });
  assert.doesNotMatch(safe.password, /[0O1lIo]/);
  assert.equal(calc.buildPassword(10, {}).password, '');
  const tiny = calc.buildPassword(2, options);
  assert.equal(tiny.password.length, 4);
  assert.equal(calc.passwordStrength(30).label, 'Faible');
  assert.equal(calc.passwordStrength(50).label, 'Correct');
  assert.equal(calc.passwordStrength(70).label, 'Solide');
  assert.equal(calc.passwordStrength(100).label, 'Blindé');
  const a = calc.buildPassword(20, options).password;
  const b = calc.buildPassword(20, options).password;
  assert.notEqual(a, b);
});

test('analyse de texte', () => {
  const r = calc.analyzeText('Bonjour le monde. Ceci est un test !');
  assert.equal(r.words, 7);
  assert.equal(r.sentences, 2);
  assert.equal(r.paragraphs, 1);
  assert.equal(r.chars, 'Bonjour le monde. Ceci est un test !'.length);
  assert.equal(r.charsNoSpaces, r.chars - 7);
  close(r.readingMinutes, 7 / 200);
  const multi = calc.analyzeText('Premier paragraphe.\n\nDeuxième paragraphe !\nSuite.');
  assert.equal(multi.paragraphs, 3);
  assert.equal(multi.sentences, 3);
  const empty = calc.analyzeText('   ');
  assert.equal(empty.words, 0);
  assert.equal(empty.sentences, 0);
  assert.equal(empty.paragraphs, 0);
  assert.equal(empty.chars, 3);
});

test('mots fréquents', () => {
  const words = calc.topWords('Le chat mange. Le chat dort. Un chat heureux et le chien.');
  assert.equal(words[0].word, 'chat');
  assert.equal(words[0].count, 3);
  assert.ok(!words.some((w) => w.word === 'le'));
  assert.equal(words.length, 5);
});

test('transformations de texte', () => {
  assert.equal(calc.TEXT_TRANSFORMS.upper('Été à Paris'), 'ÉTÉ À PARIS');
  assert.equal(calc.TEXT_TRANSFORMS.lower('ÉTÉ À PARIS'), 'été à paris');
  assert.equal(
    calc.TEXT_TRANSFORMS.sentence('bonjour. comment ça va ?\nsuite ici'),
    'Bonjour. Comment ça va ?\nSuite ici',
  );
  assert.equal(calc.TEXT_TRANSFORMS.title('les petits outils du quotidien'), 'Les Petits Outils Du Quotidien');
  assert.equal(
    calc.TEXT_TRANSFORMS.stripAccents("Élève à l'école, cœur et ŒUF, garçon"),
    "Eleve a l'ecole, coeur et OEUF, garcon",
  );
  assert.equal(calc.TEXT_TRANSFORMS.trimSpaces('  un   deux \n\n  trois  '), 'un deux\n\ntrois');
  assert.equal(calc.TEXT_TRANSFORMS.removeEmptyLines('un\n\n  \ndeux\n'), 'un\ndeux');
  assert.equal(calc.TEXT_TRANSFORMS.sortLines('zèbre\nÂne\nbanane\n10\n2'), '2\n10\nÂne\nbanane\nzèbre');
});

test('nombres entiers en lettres', () => {
  const cases = {
    0: 'zéro',
    1: 'un',
    17: 'dix-sept',
    21: 'vingt et un',
    70: 'soixante-dix',
    71: 'soixante et onze',
    80: 'quatre-vingts',
    81: 'quatre-vingt-un',
    90: 'quatre-vingt-dix',
    91: 'quatre-vingt-onze',
    99: 'quatre-vingt-dix-neuf',
    100: 'cent',
    101: 'cent un',
    200: 'deux cents',
    201: 'deux cent un',
    280: 'deux cent quatre-vingts',
    1000: 'mille',
    1001: 'mille un',
    2000: 'deux mille',
    21000: 'vingt et un mille',
    71000: 'soixante et onze mille',
    80000: 'quatre-vingt mille',
    100000: 'cent mille',
    200000: 'deux cent mille',
    280000: 'deux cent quatre-vingt mille',
    1000000: 'un million',
    2000000: 'deux millions',
    200000000: 'deux cents millions',
    80000000: 'quatre-vingts millions',
    1000000000: 'un milliard',
    1234567: 'un million deux cent trente-quatre mille cinq cent soixante-sept',
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(calc.integerToFrenchWords(Number(input)), expected, `pour ${input}`);
  }
  assert.equal(
    calc.integerToFrenchWords(999999999999n),
    'neuf cent quatre-vingt-dix-neuf milliards neuf cent quatre-vingt-dix-neuf millions neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf',
  );
  assert.throws(() => calc.integerToFrenchWords(1000000000000n), RangeError);
  assert.throws(() => calc.integerToFrenchWords(-1), RangeError);
});

test('montants en euros en lettres', () => {
  assert.equal(calc.amountToFrenchEuros(1234.56), 'mille deux cent trente-quatre euros et cinquante-six centimes');
  assert.equal(calc.amountToFrenchEuros(1), 'un euro');
  assert.equal(calc.amountToFrenchEuros(2), 'deux euros');
  assert.equal(calc.amountToFrenchEuros(0), 'zéro euro');
  assert.equal(calc.amountToFrenchEuros(0.01), 'zéro euro et un centime');
  assert.equal(calc.amountToFrenchEuros(0.5), 'zéro euro et cinquante centimes');
  assert.equal(calc.amountToFrenchEuros(80.8), 'quatre-vingts euros et quatre-vingts centimes');
  assert.equal(calc.amountToFrenchEuros(200), 'deux cents euros');
  assert.equal(calc.amountToFrenchEuros(1000000), "un million d'euros");
  assert.equal(calc.amountToFrenchEuros(1000000.5), "un million d'euros et cinquante centimes");
  assert.equal(calc.amountToFrenchEuros(2500000), 'deux millions cinq cent mille euros');
  assert.equal(calc.amountToFrenchEuros(-12.5), 'moins douze euros et cinquante centimes');
  assert.equal(calc.amountToFrenchEuros(1.005), 'un euro et un centime');
  assert.throws(() => calc.amountToFrenchEuros(NaN), TypeError);
  assert.throws(() => calc.amountToFrenchEuros(1e14), RangeError);
});

test('dates : validation et écarts', () => {
  assert.ok(calc.parseISODate('2024-02-29'));
  assert.equal(calc.parseISODate('2023-02-29'), null);
  assert.equal(calc.parseISODate('2024-13-01'), null);
  assert.equal(calc.parseISODate('bonjour'), null);
  assert.equal(calc.daysBetween('2026-01-01', '2026-01-31'), 30);
  assert.equal(calc.daysBetween('2026-01-31', '2026-01-01'), -30);
  assert.equal(calc.daysBetween('bad', '2026-01-01'), null);
  assert.equal(calc.weekdaysBetween('2026-01-01', '2026-01-08'), 5);
  assert.equal(calc.weekdaysBetween('2026-01-03', '2026-01-05'), 0);
  assert.equal(calc.weekdaysBetween('2026-01-08', '2026-01-01'), 5);
  assert.equal(calc.weekdaysBetween('2026-01-01', '2026-01-01'), 0);
});

test('dates : différences calendaires', () => {
  assert.deepEqual(calc.calendarDiff('2020-01-15', '2026-03-10'), {
    years: 6,
    months: 1,
    days: 23,
    negative: false,
  });
  assert.deepEqual(calc.calendarDiff('2024-01-31', '2024-03-01'), {
    years: 0,
    months: 1,
    days: 1,
    negative: false,
  });
  assert.deepEqual(calc.calendarDiff('2024-02-29', '2025-02-28'), {
    years: 1,
    months: 0,
    days: 0,
    negative: false,
  });
  assert.deepEqual(calc.calendarDiff('2026-03-10', '2020-01-15'), {
    years: 6,
    months: 1,
    days: 23,
    negative: true,
  });
  assert.deepEqual(calc.calendarDiff('2026-01-01', '2026-01-01'), {
    years: 0,
    months: 0,
    days: 0,
    negative: false,
  });
});

test('dates : ajout et retrait de durées', () => {
  assert.equal(calc.addDateDuration('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(calc.addDateDuration('2024-01-31', 1, 'months'), '2024-02-29');
  assert.equal(calc.addDateDuration('2024-02-29', 1, 'years'), '2025-02-28');
  assert.equal(calc.addDateDuration('2026-12-15', 30, 'days'), '2027-01-14');
  assert.equal(calc.addDateDuration('2026-12-15', 2, 'weeks', 'subtract'), '2026-12-01');
  assert.equal(calc.addDateDuration('2026-03-31', 1, 'months', 'subtract'), '2026-02-28');
  assert.equal(calc.addDateDuration('2026-12-15', 0, 'days'), '2026-12-15');
  assert.equal(calc.addDateDuration('nope', 1, 'days'), null);
  assert.equal(calc.addDateDuration('2026-12-15', 1, 'siècles'), null);
});

test('âge exact et prochain anniversaire', () => {
  const a = calc.computeAge('1990-06-15', '2026-12-15');
  assert.equal(a.valid, true);
  assert.equal(a.years, 36);
  assert.equal(a.months, 6);
  assert.equal(a.days, 0);
  assert.equal(a.totalMonths, 438);
  assert.equal(a.totalDays, 13332);
  assert.equal(a.totalWeeks, 1904);
  assert.equal(a.nextBirthdayISO, '2027-06-15');
  assert.equal(a.daysToNextBirthday, 182);

  const today = calc.computeAge('1990-12-15', '2026-12-15');
  assert.equal(today.years, 36);
  assert.equal(today.nextBirthdayISO, '2026-12-15');
  assert.equal(today.daysToNextBirthday, 0);

  const newborn = calc.computeAge('2026-12-15', '2026-12-15');
  assert.equal(newborn.years, 0);
  assert.equal(newborn.totalDays, 0);

  const leap = calc.computeAge('2000-02-29', '2026-03-01');
  assert.equal(leap.valid, true);
  assert.equal(leap.years, 26);
  assert.equal(leap.months, 0);
  assert.equal(leap.days, 1);
  assert.equal(leap.nextBirthdayISO, '2027-02-28');
  assert.equal(leap.daysToNextBirthday, 364);

  assert.deepEqual(calc.computeAge('2030-01-01', '2026-12-15'), { valid: false, reason: 'future' });
  assert.deepEqual(calc.computeAge('nope', '2026-12-15'), { valid: false, reason: 'invalid' });
});

test('cycles de sommeil', () => {
  const bed = calc.computeSleepTimes('23:00', 'bedtime');
  assert.deepEqual(bed.map((c) => c.time), ['08:15', '06:45', '05:15', '03:45']);
  assert.equal(bed[0].dayOffset, 1);
  assert.equal(bed[0].sleepMinutes, 540);
  assert.equal(bed.find((c) => c.recommended).cycles, 5);

  const late = calc.computeSleepTimes('23:30', 'bedtime');
  assert.equal(late[0].time, '08:45');
  assert.equal(late[0].dayOffset, 1);

  const wake = calc.computeSleepTimes('07:00', 'wake');
  assert.deepEqual(wake.map((c) => c.time), ['21:45', '23:15', '00:45', '02:15']);
  assert.equal(wake[0].dayOffset, -1);
  assert.equal(wake[1].dayOffset, -1);
  assert.equal(wake[2].dayOffset, 0);
  assert.equal(calc.computeSleepTimes('25:00', 'wake'), null);
  assert.equal(calc.computeSleepTimes('', 'bedtime'), null);
});

test('IMC et catégories', () => {
  const normal = calc.bmiResult(68, 170);
  close(normal.bmi, 68 / (1.7 * 1.7));
  assert.equal(normal.category, 'Corpulence normale');
  assert.equal(normal.tone, 'blue');
  close(normal.healthyMin, 18.5 * 1.7 * 1.7);
  close(normal.healthyMax, 24.9 * 1.7 * 1.7);
  assert.equal(calc.bmiResult(50, 170).category, 'Insuffisance pondérale');
  assert.equal(calc.bmiResult(80, 170).category, 'Surpoids');
  assert.equal(calc.bmiResult(100, 170).category, 'Obésité modérée');
  assert.equal(calc.bmiResult(115, 170).category, 'Obésité sévère');
  assert.equal(calc.bmiResult(150, 170).category, 'Obésité morbide');
});

test('métabolisme de base et besoins quotidiens', () => {
  const female = calc.dailyEnergy({ sex: 'femme', age: 30, height: 170, weight: 65, activity: 'moderee' });
  close(female.bmr, 1401.5);
  close(female.maintenance, 1401.5 * 1.55);
  close(female.activityExtra, 1401.5 * 0.55);
  const male = calc.dailyEnergy({ sex: 'homme', age: 30, height: 170, weight: 65, activity: 'moderee' });
  close(male.bmr, 1567.5);
  close(male.maintenance, 1567.5 * 1.55);
  const sedentary = calc.dailyEnergy({ sex: 'femme', age: 30, height: 170, weight: 65, activity: 'inconnue' });
  close(sedentary.factor, 1.2);
});

test('coût de l’électricité', () => {
  const r = calc.electricityCost({ watts: 100, hoursPerDay: 4, daysPerMonth: 30, pricePerKwh: 0.25 });
  close(r.kwhPerDay, 0.4);
  close(r.kwhPerMonth, 12);
  close(r.kwhPerYear, 144);
  close(r.costPerHour, 0.025);
  close(r.costPerDay, 0.1);
  close(r.costPerMonth, 3);
  close(r.costPerYear, 36);
});

test('fuseaux horaires', () => {
  const winter = calc.convertTimeZone('2026-01-15', '10:00', 'Europe/Paris', 'Asia/Tokyo');
  assert.equal(winter.target.time, '18:00');
  assert.match(winter.target.date, /jeudi 15 janvier 2026/);
  assert.equal(winter.source.time, '10:00');
  assert.equal(winter.diffMinutes, 480);
  assert.equal(winter.sourceOffsetMinutes, 60);
  assert.equal(winter.targetOffsetMinutes, 540);

  const summer = calc.convertTimeZone('2026-07-15', '10:00', 'Europe/Paris', 'Asia/Tokyo');
  assert.equal(summer.target.time, '17:00');
  assert.equal(summer.diffMinutes, 420);

  const ny = calc.convertTimeZone('2026-01-15', '10:00', 'America/New_York', 'Europe/Paris');
  assert.equal(ny.target.time, '16:00');
  assert.equal(ny.diffMinutes, 360);

  const india = calc.convertTimeZone('2026-01-15', '10:00', 'Europe/Paris', 'Asia/Kolkata');
  assert.equal(india.target.time, '14:30');
  assert.equal(india.diffMinutes, 270);

  const nextDay = calc.convertTimeZone('2026-01-15', '23:30', 'Europe/Paris', 'Asia/Tokyo');
  assert.equal(nextDay.target.time, '07:30');
  assert.match(nextDay.target.date, /vendredi 16 janvier 2026/);

  const wall = calc.getZonedWallClock(new Date('2026-01-15T09:00:00Z'), 'Europe/Paris');
  assert.deepEqual(wall, { date: '2026-01-15', time: '10:00' });
  assert.equal(calc.convertTimeZone('bad', '10:00', 'Europe/Paris', 'Asia/Tokyo'), null);
});

test('tirage au sort', () => {
  let seed = 42;
  const rand = (max) => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed % max;
  };
  const entries = ['Camille', 'Louis', 'Inès', 'Noah', 'Jade'];
  const winners = calc.pickWinners(entries, 2, rand);
  assert.equal(winners.length, 2);
  assert.equal(new Set(winners).size, 2);
  assert.ok(winners.every((w) => entries.includes(w)));
  assert.equal(calc.pickWinners(entries, 99, rand).length, 5);
  assert.equal(calc.pickWinners(entries, 0, rand).length, 1);
  const shuffled = calc.secureShuffle([1, 2, 3, 4], () => 0);
  assert.deepEqual(shuffled, [2, 3, 4, 1]);
  assert.deepEqual(entries, ['Camille', 'Louis', 'Inès', 'Noah', 'Jade']);
});

test('mise en forme des nombres', () => {
  assert.equal(calc.formatNumber(1234.567, { decimals: 2 }), '1 234,57');
  assert.equal(calc.formatNumber(NaN), '—');
  assert.equal(calc.formatSmart(0), '0');
  assert.equal(calc.formatSmart(10), '10');
  assert.match(calc.formatEuro(1234.5), /1\s234,5\s€/);
  assert.match(calc.formatEuro(1234), /1\s234\s€/);
  assert.equal(calc.formatEuro(NaN), '—');
});
