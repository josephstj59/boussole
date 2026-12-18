import './langues.css';
import { analyzeText, secureRandomInt, secureShuffle } from '../lib/calc.js';
import {
  icon, fmtFlex, copyText, copyButton, escapeHtml, showToast, debounce,
} from '../lib/ui.js';
import {
  textTool, generatorTool, fieldHTML, readFields, downloadText, splitLines,
} from '../lib/toolkit.js';
import { aiEngineField, bindAIEngine, callAI } from '../lib/ai.js';

/* ------------------------------- Utilitaires ----------------------------- */

const pick = (items) => items[secureRandomInt(items.length)];
const shuffle = (items) => secureShuffle(items, secureRandomInt);
const todayLong = () => new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const cap = (text) => (text ? text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1) : '');
const matchCase = (source, target) => {
  if (!source) return target;
  if (source.length > 1 && source === source.toLocaleUpperCase('fr-FR')) return target.toLocaleUpperCase('fr-FR');
  if (source[0] === source[0].toLocaleUpperCase('fr-FR')) return cap(target);
  return target;
};
const minutesLabel = (minutes) => {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 min';
  if (minutes < 1) return 'moins d’une minute';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
};
const quote = (text) => `« ${text} »`;
const aiModelSuffix = (res) => (res.model ? ` ${res.model}` : '');
async function runTextAI(task, payload, doneLabel) {
  const res = await callAI(task, payload);
  return {
    output: res.text,
    note: `${doneLabel} par le modèle IA${aiModelSuffix(res)} via le relais Boussole. Relisez le résultat.`,
  };
}

/* ============================ Temps de parole ============================ */

const tempsParole = textTool({
  id: 'temps-parole',
  title: 'Temps de lecture et de parole',
  category: 'Texte & langues',
  icon: 'Mic',
  accent: 'blue',
  description: 'Estimez combien de temps prend un texte à lire ou à dire à voix haute.',
  keywords: ['temps de lecture', 'temps de parole', 'lecture', 'parole', 'oral', 'discours', 'présentation', 'combien de temps', 'mots par minute'],
  inputLabel: 'Votre texte',
  defaultValue: 'Boussole réunit des outils simples pour le quotidien. Prenez le temps de choisir celui qui vous convient, puis ajustez les valeurs. Le résultat apparaît immédiatement, sans compte et sans envoi de données.',
  outputLabel: 'Temps estimés',
  downloadExt: '.txt',
  run(input) {
    if (!input.trim()) return '';
    const stats = analyzeText(input);
    const reading = stats.words / 200;
    const slowReading = stats.words / 150;
    const speech = stats.words / 130;
    return {
      output: [
        `Lecture silencieuse (200 mots/min) : ${minutesLabel(reading)}`,
        `Lecture attentive (150 mots/min) : ${minutesLabel(slowReading)}`,
        `À voix haute (130 mots/min) : ${minutesLabel(speech)}`,
        '',
        `${fmtFlex(stats.words, 0)} mots · ${fmtFlex(stats.sentences, 0)} phrases · ${fmtFlex(stats.chars, 0)} caractères`,
      ].join('\n'),
      note: 'Estimations moyennes : le rythme réel dépend du texte, de la respiration et du public.',
    };
  },
});

/* ========================= Correcteur d’orthographe ====================== */

const SPELL_SAMPLE = "Bonjour, je voudrais savoir si vous etes disponible demain. Malheuresement, je ne peut pas venir plus tot à cause d'un rendez vous. Je suis desole. Je reste disponible si ca vous arrange, aparament demain est plus simple.";

const SPELL_RULES = [
  [/\bmalheuresement\b/gi, 'malheureusement'],
  [/\bmalgrés\b/gi, 'malgré'],
  [/\bparmis\b/gi, 'parmi'],
  [/\btrés\b/gi, 'très'],
  [/\baprés\b/gi, 'après'],
  [/\bdeja\b/gi, 'déjà'],
  [/\bvoila\b/gi, 'voilà'],
  [/\bca\b/gi, 'ça'],
  [/\betes\b/gi, 'êtes'],
  [/\bdesole\b/gi, 'désolé'],
  [/\bdesolee\b/gi, 'désolée'],
  [/\bdesoles\b/gi, 'désolés'],
  [/\bdesolees\b/gi, 'désolées'],
  [/\baparament\b/gi, 'apparemment'],
  [/\bévidament\b/gi, 'évidemment'],
  [/\bevidament\b/gi, 'évidemment'],
  [/\bcourrament\b/gi, 'couramment'],
  [/\bnecessaire\b/gi, 'nécessaire'],
  [/\bnecessaires\b/gi, 'nécessaires'],
  [/\binterressant\b/gi, 'intéressant'],
  [/\binterressante\b/gi, 'intéressante'],
  [/\binterressants\b/gi, 'intéressants'],
  [/\binterressantes\b/gi, 'intéressantes'],
  [/\bprofessionel\b/gi, 'professionnel'],
  [/\bprofessionelle\b/gi, 'professionnelle'],
  [/\bprofessionels\b/gi, 'professionnels'],
  [/\bprofessionelles\b/gi, 'professionnelles'],
  [/\bexcelent\b/gi, 'excellent'],
  [/\bexcelente\b/gi, 'excellente'],
  [/\bdevelopement\b/gi, 'développement'],
  [/\bdeveloppement\b/gi, 'développement'],
  [/\bdevelopper\b/gi, 'développer'],
  [/\bentrainement\b/gi, 'entraînement'],
  [/\bentrainements\b/gi, 'entraînements'],
  [/\baddresse\b/gi, 'adresse'],
  [/\bconnection\b/gi, 'connexion'],
  [/\bconnections\b/gi, 'connexions'],
  [/\bparceque\b/gi, 'parce que'],
  [/\baujourdhui\b/gi, "aujourd'hui"],
  [/\brendez vous\b/gi, 'rendez-vous'],
  [/\bpeut etre\b/gi, 'peut-être'],
  [/\bpeutetre\b/gi, 'peut-être'],
  [/\bci joint\b/gi, 'ci-joint'],
  [/\bplus tot\b/gi, 'plus tôt'],
  [/\bplutot\b/gi, 'plutôt'],
  [/\baussi tot\b/gi, 'aussi tôt'],
  [/\bquand meme\b/gi, 'quand même'],
  [/\bcomme meme\b/gi, 'quand même'],
  [/\bvoir meme\b/gi, 'voire même'],
  [/\bvoir même\b/gi, 'voire même'],
  [/\bje peut\b/gi, 'je peux'],
  [/\bje veut\b/gi, 'je veux'],
  [/\btu a\b/gi, 'tu as'],
  [/\btu est\b/gi, 'tu es'],
];

function correctCommonTypos(text) {
  let output = String(text ?? '');
  const applied = [];
  for (const [regex, replacement] of SPELL_RULES) {
    let count = 0;
    output = output.replace(regex, (match) => {
      count += 1;
      return matchCase(match, replacement);
    });
    if (count) applied.push({ from: regex.source.replace(/\\b/g, '').replace(/\\s\+/g, ' '), to: replacement, count });
  }
  return { output, applied };
}

const correcteurOrthographe = {
  id: 'correcteur-orthographe',
  title: 'Correcteur d’orthographe',
  category: 'Texte & langues',
  icon: 'SpellCheck',
  accent: 'red',
  description: 'Repérez les fautes fréquentes et corrigez-les en un clic, sans envoyer votre texte.',
  keywords: ['correcteur', 'orthographe', 'fautes', 'corriger', 'relecture', 'spellcheck', 'texte', 'français'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="spell-input">Votre texte</label>
            <textarea class="textarea textarea--tall" id="spell-input" spellcheck="true" lang="fr">${escapeHtml(SPELL_SAMPLE)}</textarea>
            <p class="hint">Les soulignés rouges viennent du correcteur de votre navigateur. Le bouton corrige aussi une liste de fautes françaises fréquentes.</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" id="spell-fix">${icon('WandSparkles')}<span>Corriger les fautes courantes</span></button>
            <button type="button" class="btn btn--ghost" id="spell-clear">${icon('Eraser')}<span>Effacer</span></button>
          </div>
          <div class="note">${icon('Info')}<p>Correction locale et limitée : seules les tournures courantes listées sont reconnues. Relisez toujours avant d’envoyer un texte important.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Texte corrigé</span>${copyButton('spell-copy')}</div>
          <textarea class="textarea spell-output" id="spell-output" rows="9" spellcheck="false" aria-label="Texte corrigé"></textarea>
          <p class="result-sub" id="spell-status"></p>
          <div class="check-report" id="spell-report"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#spell-input');
    const output = root.querySelector('#spell-output');
    const status = root.querySelector('#spell-status');
    const report = root.querySelector('#spell-report');
    const copyBtn = root.querySelector('#spell-copy');

    function apply() {
      const result = correctCommonTypos(input.value);
      output.value = result.output;
      const total = result.applied.reduce((sum, item) => sum + item.count, 0);
      status.textContent = total
        ? `${total} correction${total > 1 ? 's' : ''} proposée${total > 1 ? 's' : ''}. Vous pouvez modifier le résultat avant de le copier.`
        : 'Aucune faute courante repérée. Vérifiez les soulignés de votre navigateur.';
      report.innerHTML = result.applied.length
        ? `<p class="section-label">Corrections appliquées</p><ul class="correction-list">${result.applied
            .map((item) => `<li><span>${escapeHtml(item.from)}</span>${icon('ArrowRight')}<strong>${escapeHtml(item.to)}</strong><small>${item.count}×</small></li>`)
            .join('')}</ul>`
        : '';
      copyBtn.disabled = !output.value;
    }

    root.querySelector('#spell-fix').addEventListener('click', apply);
    root.querySelector('#spell-clear').addEventListener('click', () => {
      input.value = '';
      output.value = '';
      status.textContent = 'Collez un texte pour commencer.';
      report.innerHTML = '';
      copyBtn.disabled = true;
      input.focus();
    });
    copyBtn.addEventListener('click', () => copyText(output.value, copyBtn));
    apply();
  },
};

/* =========================== Correcteur de grammaire ===================== */

const GRAMMAR_SAMPLE = "Ma sœur et moi somme aller au marché. Il à oublié son sac aussi. Il a laissé sa veste, et sa va être difficile de la retrouver. Ou est ton sac ? Je ne sait pas où il est. Leur voitures sont garées là, mais il leur faut de l'essence. Il c'est trompé de chemin, et il et très en retard.";

const ADJECTIVES = 'grand|grande|grands|grandes|petit|petite|petits|petites|beau|belle|beaux|belles|bon|bonne|bons|bonnes|mauvais|mauvaise|mauvais|mauvaises|content|contente|contents|contentes|triste|tristes|fatigué|fatiguée|fatigués|fatiguées|prêt|prête|prêts|prêtes|clair|claire|clairs|claires|normal|normale|normaux|normales|possible|possibles|important|importante|importants|importantes|difficile|difficiles|facile|faciles|vrai|vraie|vrais|vraies|faux|fausse|nécessaire|nécessaires|utile|utiles|inutile|inutiles|gentil|gentille|gentils|gentilles|sympa|sympas|intéressant|intéressante|intéressants|intéressantes|magnifique|magnifiques|super|génial|géniale|géniaux|géniales|correct|correcte|corrects|correctes|sûr|sûre|sûrs|sûres|simple|simples|rapide|rapides|lent|lente|lents|lentes|cher|chère|chers|chères|libre|libres|occupé|occupée|occupés|occupées|malade|malades|blessé|blessée|blessés|blessées|marié|mariée|mariés|mariées|fier|fière|fiers|fières|heureux|heureuse|heureux|heureuses|désolé|désolée|désolés|désolées|parti|partie|partis|parties|arrivé|arrivée|arrivés|arrivées|resté|restée|restés|restées|tombé|tombée|tombés|tombées|fini|finie|finis|finies|très';

const GRAMMAR_RULES = [
  {
    id: 'a-à-verbe',
    label: 'a / à',
    regex: /\b(il|elle|on|ça|cela|qui)\s+(a|à)\s+(un|une|le|la|les|des|du|mon|ma|mes|ton|ta|tes|son|sa|ses|leur|leurs|beaucoup|peu|trop|assez|bien|mal|déjà|encore|jamais|toujours|besoin|envie|peur|raison|tort|oublié|été|eu|fait|dit|vu|pris|mis|ouvert|fermé|donné|trouvé|acheté|mangé|bu|dormi|parti|arrivé|venu|allé|resté|tombé|reçu|voulu|pu|dû|su)\b/gi,
    fix: (m, subject, verb, rest) => `${subject} a ${rest}`,
    why: 'Ici, « a » est le verbe avoir. « À » est une préposition.',
  },
  {
    id: 'a-à-locution',
    label: 'a / à',
    regex: /\b(vais|vas|va|allons|allez|vont|venir|partir|arriver|rester|revenir|rentrer|commencer|continuer|apprendre|essayer|réussir|penser|tenir|chercher|aider|servir)\s+(a|à)\s+(pied|cheval|vélo|Paris|Lyon|Marseille|Bordeaux|Lille|Toulouse|Nice|Nantes|Strasbourg|Montpellier|Rennes|Bruxelles|Genève|Londres|Rome|Madrid|Barcelone|Lisbonne|Berlin|New York|Tokyo|la|le|les|l'|un|une|des|mon|ma|mes|ton|ta|tes|son|sa|ses|leur|leurs|cette|ce|ces|travers|partir|présent|propos|bientôt|nouveau|peu près|demi|minuit|midi|gauche|droite)\b/gi,
    fix: (m, verb, prep, rest) => `${verb} à ${rest}`,
    why: 'Après un verbe de déplacement, on écrit « à » avec un accent.',
  },
  {
    id: 'et-est-adjectif',
    label: 'et / est',
    regex: new RegExp(`\\b(il|elle|on|cela|ça|qui)\\s+(et|est)\\s+(${ADJECTIVES})\\b`, 'gi'),
    fix: (m, subject, verb, rest) => `${subject} est ${rest}`,
    why: '« Est » est le verbe être. « Et » relie deux éléments.',
  },
  {
    id: 'cest-et',
    label: 'et / est',
    regex: /\b(c['’]|ce|ça|cela)\s*(et|est)\s+(un|une|le|la|les|des|mon|ma|mes|ton|ta|tes|son|sa|ses|ce|cette|très|trop|bien|vrai|clair|normal|possible|important|difficile|facile)\b/gi,
    fix: (m, subject, verb, rest) => `c'est ${rest}`,
    why: 'La forme correcte est « c’est » (cela est).',
  },
  {
    id: 'sa-ça',
    label: 'sa / ça',
    regex: /\b(sa|ça|ca)\s+(va|fait|marche|passe|semble|dépend|coûte|arrive|change|peut|doit|sera|serait|est|sert|donne|prend|dit|signifie|compte|importe)\b/gi,
    fix: (m, det, verb) => `ça ${verb}`,
    why: 'Devant un verbe, on écrit « ça » (démonstratif). « Sa » est un possessif.',
  },
  {
    id: 'ou-où',
    label: 'ou / où',
    regex: /\b(ou|où)\s+(est|sont|es|êtes|se trouve|se trouvent|habite|habitent)\b/gi,
    fix: (m, word, verb) => `où ${verb}`,
    why: 'On écrit « où » avec un accent pour poser une question ou indiquer un lieu.',
  },
  {
    id: 'la-là',
    label: 'la / là',
    regex: /\b(la|là)\s+(bas|haut|dedans|dehors)\b/gi,
    fix: (m, word, rest) => `là-${rest}`,
    why: 'L’adverbe de lieu « là » prend un accent et un trait d’union dans « là-bas », « là-haut ».',
  },
  {
    id: 'ce-se-verbe',
    label: 'ce / se',
    regex: /\b(il|elle|on|qui)\s+(ce|se)\s+(demande|souvient|passe|sent|trouve|rend|met|prend|dit|doit|peut|veut|lance|jette|retourne|réveille|promène|lève|couche|appelle|nomme|sert|donne)\b/gi,
    fix: (m, subject, pronoun, verb) => `${subject} se ${verb}`,
    why: 'Devant un verbe pronominal, on écrit « se ».',
  },
  {
    id: 'ce-se-nom',
    label: 'ce / se',
    regex: /\b(ce|se)\s+(matin|soir|jour|week-end|mois|printemps|livre|document|dossier|projet|produit|service|moment)\b/gi,
    fix: (m, pronoun, noun) => `ce ${noun}`,
    why: 'Devant un nom, on écrit « ce » (démonstratif).',
  },
  {
    id: 'leur-verbe',
    label: 'leur / leurs',
    regex: /\b(leur|leurs)\s+(est|sont|a|ont|faut|fallait|semble|semblent|plaît|plaisent|appartient|appartiennent|permet|permettent|reste|restent)\b/gi,
    fix: (m, det, verb) => `leur ${verb}`,
    why: 'Devant un verbe, « leur » est un pronom et reste invariable.',
  },
  {
    id: 'leur-nom',
    label: 'leur / leurs',
    regex: /\b(leur|leurs)\s+(voiture|voitures|maison|maisons|enfant|enfants|ami|amis|parent|parents|idée|idées|projet|projets|travail|travaux|devoir|devoirs|clé|clés|affaire|affaires)\b/gi,
    fix: (m, det, noun) => {
      const plural = /s$/.test(noun) || noun === 'travaux' || noun === 'devoirs';
      return `${plural ? 'leurs' : 'leur'} ${noun}`;
    },
    why: '« Leurs » s’accorde avec un nom pluriel ; « leur » avec un nom singulier.',
  },
  {
    id: 'sest-cest-pronom',
    label: 's’est / c’est',
    regex: /\b(il|elle|on)\s+(s'est|c'est)\s+([\p{L}'-]+)\b/giu,
    fix: (m, subject, verb, rest) => `${subject} s'est ${rest}`,
    why: 'Avec un verbe pronominal au passé composé, on écrit « s’est ».',
  },
  {
    id: 'sest-cest-demonstratif',
    label: 's’est / c’est',
    regex: /\b(s'est|c'est)\s+(un|une|des|le|la|les|mon|ma|mes|ton|ta|tes|son|sa|ses|ce|cette|très|trop|vraiment|important|possible|normal|clair|difficile|facile|bon|mauvais)\b/gi,
    fix: (m, verb, rest) => `c'est ${rest}`,
    why: 'Pour présenter quelque chose, on écrit « c’est ».',
  },
  {
    id: 'je-sait',
    label: 'sait / sais',
    regex: /\b(je)\s+(ne\s+)?(sait)\b/gi,
    fix: (m, subject, ne, verb) => `${subject} ${ne || ''}sais`,
    why: 'Avec « je », on écrit « sais » ; « sait » va avec il, elle ou on.',
  },
];

function analyzeGrammar(text) {
  const source = String(text ?? '');
  const found = [];
  const seen = new Set();
  for (const rule of GRAMMAR_RULES) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags.includes('g') ? rule.regex.flags : `${rule.regex.flags}g`);
    let match;
    while ((match = regex.exec(source)) !== null) {
      const fixed = rule.fix(...match);
      if (!fixed || fixed === match[0]) continue;
      const key = `${rule.id}:${match.index}:${match[0]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const start = Math.max(0, match.index - 28);
      const end = Math.min(source.length, match.index + match[0].length + 28);
      found.push({
        rule: rule.label,
        why: rule.why,
        excerpt: match[0],
        fixed,
        context: `${start > 0 ? '… ' : ''}${source.slice(start, end).trim()}${end < source.length ? ' …' : ''}`,
        index: match.index,
      });
      if (match[0].length === 0) regex.lastIndex += 1;
    }
  }
  return found.sort((a, b) => a.index - b.index).slice(0, 40);
}

const correcteurGrammaire = {
  id: 'correcteur-grammaire',
  title: 'Correcteur de grammaire',
  category: 'Texte & langues',
  icon: 'SearchCheck',
  accent: 'yellow',
  description: 'Repérez les confusions fréquentes (a/à, et/est, sa/ça…) et voyez une correction proposée.',
  keywords: ['grammaire', 'correcteur', 'a à', 'et est', 'sa ça', 'ce se', 'ou où', 'leur leurs', 'homophones', 'relecture'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="grammar-input">Votre texte</label>
            <textarea class="textarea textarea--tall" id="grammar-input" spellcheck="false">${escapeHtml(GRAMMAR_SAMPLE)}</textarea>
            <p class="hint">L’analyse se met à jour pendant la frappe. Chaque point est une piste à vérifier, pas une correction automatique.</p>
          </div>
          <div class="note">${icon('Info')}<p>Repérage local de confusions fréquentes. Le contexte peut parfois donner raison à la formulation d’origine : relisez toujours le passage signalé.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Points à vérifier</span>${copyButton('grammar-copy')}</div>
          <p class="result-sub" id="grammar-status"></p>
          <div class="grammar-report" id="grammar-report"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#grammar-input');
    const status = root.querySelector('#grammar-status');
    const report = root.querySelector('#grammar-report');
    const copyBtn = root.querySelector('#grammar-copy');
    let reportText = '';

    function refresh() {
      const found = analyzeGrammar(input.value);
      status.textContent = found.length
        ? `${found.length} point${found.length > 1 ? 's' : ''} à vérifier.`
        : 'Aucune confusion fréquente repérée dans ce texte.';
      report.innerHTML = found.length
        ? `<ul class="grammar-list">${found
            .map((item) => `
              <li class="grammar-item">
                <div class="grammar-item__top"><span class="grammar-tag">${escapeHtml(item.rule)}</span><small>${escapeHtml(item.context)}</small></div>
                <p><span class="grammar-wrong">${escapeHtml(item.excerpt)}</span>${icon('ArrowRight')}<strong>${escapeHtml(item.fixed)}</strong></p>
                <small>${escapeHtml(item.why)}</small>
              </li>`)
            .join('')}</ul>`
        : '<p class="tracker-empty">Rien à signaler pour l’instant. Essayez avec un texte plus long.</p>';
      reportText = found.length
        ? found.map((item) => `- « ${item.excerpt} » → « ${item.fixed} » (${item.rule})`).join('\n')
        : 'Aucune confusion fréquente repérée.';
      copyBtn.disabled = !input.value.trim();
    }

    input.addEventListener('input', debounce(refresh, 160));
    copyBtn.addEventListener('click', () => copyText(reportText, copyBtn));
    refresh();
  },
};

/* ============================== Reformulateur ============================ */

const REFORMULATION_STYLES = {
  clair: {
    label: 'Plus clair et plus court',
    replacements: [
      [/\bdu coup\b/gi, 'donc'],
      [/\ben fait\b,?\s*/gi, ''],
      [/\bun petit peu\b/gi, 'un peu'],
      [/\bdans le but de\b/gi, 'pour'],
      [/\bafin de\b/gi, 'pour'],
      [/\bau niveau de\b/gi, 'sur'],
      [/\bdans le cadre de\b/gi, 'pour'],
      [/\bil est important de noter que\b/gi, ''],
      [/\bforce est de constater que\b/gi, ''],
      [/\bde manière générale\b/gi, 'généralement'],
      [/\bà l'heure actuelle\b/gi, 'aujourd’hui'],
      [/\bfaire en sorte de\b/gi, 'veiller à'],
    ],
  },
  simple: {
    label: 'Plus simple',
    replacements: [
      [/\bdu coup\b/gi, 'donc'],
      [/\ben fait\b,?\s*/gi, ''],
      [/\bpar conséquent\b/gi, 'donc'],
      [/\btoutefois\b/gi, 'mais'],
      [/\bnéanmoins\b/gi, 'mais'],
      [/\bcependant\b/gi, 'mais'],
      [/\bactuellement\b/gi, 'maintenant'],
      [/\bultérieurement\b/gi, 'plus tard'],
      [/\bpréalablement\b/gi, 'avant'],
      [/\bafin de\b/gi, 'pour'],
      [/\bil convient de\b/gi, 'il faut'],
      [/\bvous avez la possibilité de\b/gi, 'vous pouvez'],
      [/\bnous vous prions de bien vouloir\b/gi, 'merci de'],
    ],
  },
  formel: {
    label: 'Plus formel',
    replacements: [
      [/\bdu coup\b/gi, 'par conséquent'],
      [/\ben fait\b,?\s*/gi, 'en réalité, '],
      [/\bmais\b/gi, 'toutefois'],
      [/\bdonc\b/gi, 'par conséquent'],
      [/\baussi\b/gi, 'également'],
      [/\btrès\b/gi, 'particulièrement'],
      [/\bje pense que\b/gi, 'j’estime que'],
      [/\bje voudrais\b/gi, 'je souhaite'],
      [/\bmerci de\b/gi, 'je vous remercie de'],
      [/\bpas mal de\b/gi, 'un certain nombre de'],
    ],
  },
};

function splitLongSentences(text) {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => {
      const words = sentence.trim().split(/\s+/);
      if (words.length < 28) return sentence.trim();
      const splitAt = sentence.search(/,\s+(?:et|mais|car|donc|or|ni)\s+/i);
      if (splitAt > 20) {
        const first = sentence.slice(0, splitAt).trim();
        const second = sentence.slice(splitAt).replace(/^,\s*/, '').trim();
        return `${cap(first)}. ${cap(second)}`;
      }
      return sentence.trim();
    })
    .join(' ');
}

function reformulate(text, style) {
  const config = REFORMULATION_STYLES[style] || REFORMULATION_STYLES.clair;
  let output = String(text ?? '').trim();
  if (!output) return '';
  for (const [regex, replacement] of config.replacements) {
    output = output.replace(regex, replacement);
  }
  output = output.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1');
  output = output.replace(/(^|[.!?…]\s+)([a-zà-ÿ])/g, (m, sep, letter) => sep + letter.toLocaleUpperCase('fr-FR'));
  if (style === 'clair') output = splitLongSentences(output);
  return output.trim();
}

const reformulateur = textTool({
  id: 'reformulateur',
  title: 'Reformulateur de texte',
  category: 'Texte & langues',
  icon: 'WandSparkles',
  accent: 'blue',
  description: 'Allégez, simplifiez ou rendez un texte plus formel : mode local sans envoi par défaut, ou modèle IA sur demande.',
  keywords: ['reformuler', 'réécrire', 'reecrire', 'simplifier', 'formel', 'clair', 'style', 'texte', 'synonymes', 'ia', 'intelligence artificielle', 'modèle'],
  inputLabel: 'Texte à retravailler',
  defaultValue: 'Du coup, en fait, je pense que ce projet est très intéressant mais il faut faire en sorte de le rendre un petit peu plus clair. Dans le but de gagner du temps, nous allons faire une réunion afin de parler de ce sujet.',
  controls: [
    {
      id: 'style',
      label: 'Style de réécriture',
      type: 'select',
      default: 'clair',
      options: [
        { value: 'clair', label: 'Plus clair et plus court' },
        { value: 'simple', label: 'Plus simple' },
        { value: 'formel', label: 'Plus formel' },
      ],
    },
    { ...aiEngineField(), wide: true },
  ],
  outputLabel: 'Proposition de réécriture',
  downloadExt: '.txt',
  actionLabel: 'Reformuler',
  autorun: false,
  note: 'Relisez toujours la proposition : une réécriture peut modifier une nuance.',
  onInit(root, { execute }) {
    // Aperçu local gratuit à l’ouverture : aucun appel IA tant que l’utilisateur
    // n’a pas choisi explicitement le mode IA et cliqué sur le bouton.
    bindAIEngine(root).then((state) => {
      if (state && !state.touched && state.engine === 'local') execute();
    });
  },
  async run(input, values) {
    if (!input.trim()) return '';
    if (values.engine === 'ai') return runTextAI('reformulate', { text: input, style: values.style }, 'Texte réécrit');
    return {
      output: reformulate(input, values.style),
      note: 'Réécriture guidée locale, sans IA : vérifiez le sens et le ton avant de réutiliser le texte.',
    };
  },
});

/* ================================ Résumeur =============================== */

const STOP_WORDS = new Set('au aux avec ce ces dans de des du elle elles en et eux il ils je la le les leur leurs lui ma mais me meme mes moi mon ne nos notre nous on ou par pas pour qu que quel quelle quelles quels qui sa se ses son sont sur ta te tes toi ton tu un une vos votre vous c d j l m n s t y a ai as avons avez ont est es sommes etes suis sera seront serait seraient etait etaient fut furent soit soient avoir etre fait faire plus moins tres tout tous toute toutes aussi encore deja sans sous entre vers chez donc car ni or comme lors cette cet celui celle ceux celles dont quand alors si'.split(/\s+/));

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 12);
}

function summarize(text, mode) {
  const sentences = splitSentences(text);
  if (!sentences.length) return { output: '', note: 'Écrivez quelques phrases pour obtenir un résumé.' };
  let wanted;
  if (mode === '20') wanted = Math.max(1, Math.round(sentences.length * 0.2));
  else if (mode === '30') wanted = Math.max(1, Math.round(sentences.length * 0.3));
  else wanted = Number(mode) || 3;
  wanted = Math.min(sentences.length, wanted);
  if (sentences.length <= wanted) {
    return { output: sentences.join(' '), note: `Texte déjà court : ${sentences.length} phrase${sentences.length > 1 ? 's' : ''}.` };
  }
  const frequencies = new Map();
  for (const sentence of sentences) {
    for (const token of sentence.toLocaleLowerCase('fr-FR').match(/[\p{L}\p{N}]+/gu) || []) {
      if (token.length < 3 || STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
      frequencies.set(token, (frequencies.get(token) || 0) + 1);
    }
  }
  const scored = sentences.map((sentence, index) => {
    const tokens = sentence.toLocaleLowerCase('fr-FR').match(/[\p{L}\p{N}]+/gu) || [];
    const score = tokens.reduce((sum, token) => sum + (frequencies.get(token) || 0), 0) / Math.sqrt(Math.max(4, tokens.length));
    const positionBonus = index === 0 ? 1.8 : index === sentences.length - 1 ? 0.8 : 0;
    return { sentence, index, score: score + positionBonus };
  });
  const chosen = scored.sort((a, b) => b.score - a.score).slice(0, wanted).sort((a, b) => a.index - b.index);
  return {
    output: chosen.map((item) => item.sentence).join(' '),
    note: `Résumé extractif : ${wanted} phrase${wanted > 1 ? 's' : ''} sur ${sentences.length} (${Math.round((wanted / sentences.length) * 100)} % du texte).`,
  };
}

const resumeur = textTool({
  id: 'resumeur',
  title: 'Résumeur de texte',
  category: 'Texte & langues',
  icon: 'AlignLeft',
  accent: 'ink',
  description: 'Gardez l’essentiel d’un texte long : résumé extractif local par défaut, ou modèle IA sur demande.',
  keywords: ['résumé', 'resume', 'résumer', 'synthèse', 'synthese', 'condensé', 'texte long', 'extrait', 'lecture', 'ia', 'intelligence artificielle', 'modèle'],
  inputLabel: 'Texte à résumer',
  defaultValue: 'Le télétravail s’est installé dans de nombreuses entreprises. Les salariés apprécient la souplesse des horaires et la réduction des trajets. Les équipes doivent toutefois apprendre à communiquer autrement. Les outils numériques facilitent les échanges, mais ils peuvent aussi multiplier les interruptions. Pour bien fonctionner, le télétravail demande des règles claires et des temps de présence communs. Les managers ont un rôle important : ils doivent fixer des objectifs lisibles et garder un contact régulier avec chacun. Enfin, la qualité de l’environnement de travail à la maison compte autant que les outils utilisés.',
  controls: [
    {
      id: 'mode',
      label: 'Longueur du résumé',
      type: 'select',
      default: '3',
      options: [
        { value: '3', label: '3 phrases' },
        { value: '5', label: '5 phrases' },
        { value: '20', label: 'Environ 20 % du texte' },
        { value: '30', label: 'Environ 30 % du texte' },
      ],
    },
    { ...aiEngineField(), wide: true },
  ],
  outputLabel: 'Résumé',
  downloadExt: '.txt',
  actionLabel: 'Résumer',
  autorun: false,
  note: 'Le mode local (par défaut) produit un résumé extractif sans envoi. Le mode IA, choisi explicitement, envoie le texte au relais Boussole (clé côté serveur) et consomme une demande du quota.',
  onInit(root, { execute }) {
    bindAIEngine(root).then((state) => {
      if (state && !state.touched && state.engine === 'local') execute();
    });
  },
  async run(input, values) {
    if (!input.trim()) return '';
    if (values.engine === 'ai') return runTextAI('summarize', { text: input, mode: values.mode }, 'Résumé produit');
    return summarize(input, values.mode);
  },
});

/* =============================== Traducteur ============================== */

const TRANSLATION_LANGUAGES = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'Anglais' },
  { id: 'es', label: 'Espagnol' },
  { id: 'de', label: 'Allemand' },
  { id: 'it', label: 'Italien' },
  { id: 'pt', label: 'Portugais' },
  { id: 'nl', label: 'Néerlandais' },
  { id: 'ar', label: 'Arabe' },
];

const langOptions = (selected) => TRANSLATION_LANGUAGES
  .map((lang) => `<option value="${lang.id}"${lang.id === selected ? ' selected' : ''}>${escapeHtml(lang.label)}</option>`)
  .join('');

function decodeEntities(value) {
  const text = String(value ?? '');
  if (!text.includes('&')) return text;
  try {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return doc.documentElement.textContent || text;
  } catch {
    return text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }
}

const traducteur = {
  id: 'traducteur',
  title: 'Traducteur multilingue',
  category: 'Texte & langues',
  icon: 'Languages',
  accent: 'red',
  description: 'Traduisez un court texte dans huit langues, avec un service en ligne optionnel.',
  keywords: ['traducteur', 'traduction', 'traduire', 'langue', 'anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'néerlandais', 'arabe', 'multilingue'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field-row">
            <div class="field">
              <label for="tr-source">Langue de départ</label>
              <div class="select-wrap"><select class="select" id="tr-source">${langOptions('fr')}</select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="tr-target">Langue d’arrivée</label>
              <div class="select-wrap"><select class="select" id="tr-target">${langOptions('en')}</select>${icon('ChevronDown')}</div>
            </div>
          </div>
          <div class="field">
            <div class="field-label-row"><label for="tr-input">Texte à traduire</label><span class="length-value" id="tr-count">0 / 500</span></div>
            <textarea class="textarea" id="tr-input" rows="7" maxlength="500" spellcheck="false">Bonjour, comment allez-vous ? J’espère que tout va bien.</textarea>
            <p class="hint">500 caractères maximum par envoi. Le texte n’est transmis qu’au clic sur « Traduire ».</p>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="tr-go">${icon('Languages')}<span>Traduire</span></button>
          <div class="note">${icon('Info')}<p>La traduction utilise <strong>MyMemory</strong>, un service externe gratuit. Le texte saisi lui est envoyé pour être traduit ; Boussole ne le conserve pas. Une connexion Internet est nécessaire.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Traduction</span>${copyButton('tr-copy')}</div>
          <pre class="text-output" id="tr-output" tabindex="0">Choisissez les langues, écrivez votre texte puis cliquez sur « Traduire ».</pre>
          <p class="text-output__note" id="tr-note" hidden></p>
        </aside>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#tr-input');
    const source = root.querySelector('#tr-source');
    const target = root.querySelector('#tr-target');
    const output = root.querySelector('#tr-output');
    const note = root.querySelector('#tr-note');
    const count = root.querySelector('#tr-count');
    const go = root.querySelector('#tr-go');
    const copyBtn = root.querySelector('#tr-copy');
    let current = '';
    let requestSeq = 0;

    function paintCount() {
      count.textContent = `${Array.from(input.value).length} / 500`;
    }

    function setNote(message, error = false) {
      note.hidden = !message;
      note.textContent = message || '';
      note.classList.toggle('is-error', error);
    }

    async function translate() {
      const text = input.value.trim();
      if (!text) {
        showToast('Écrivez d’abord un texte à traduire.');
        input.focus();
        return;
      }
      if (source.value === target.value) {
        setNote('Choisissez deux langues différentes.', true);
        return;
      }
      const seq = ++requestSeq;
      go.disabled = true;
      go.querySelector('span').textContent = 'Traduction…';
      output.textContent = 'Traduction en cours…';
      output.classList.remove('has-content');
      copyBtn.disabled = true;
      setNote('');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(source.value)}|${encodeURIComponent(target.value)}`;
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error('Le service de traduction ne répond pas pour le moment.');
        const data = await response.json();
        if (seq !== requestSeq) return;
        const status = Number(data.responseStatus ?? 200);
        const translated = decodeEntities(data.responseData?.translatedText || '').trim();
        if (status !== 200 || !translated) {
          throw new Error(data.responseDetails || 'Traduction impossible. Le quota gratuit est peut-être atteint.');
        }
        if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|NO QUERY SPECIFIED/i.test(translated)) {
          throw new Error('Le service a refusé cette demande. Raccourcissez le texte ou réessayez plus tard.');
        }
        current = translated;
        output.textContent = translated;
        output.classList.add('has-content');
        copyBtn.disabled = false;
        setNote('Traduit par MyMemory (service externe). Vérifiez les nuances et le contexte avant un usage important.');
      } catch (error) {
        if (seq !== requestSeq) return;
        current = '';
        output.textContent = '—';
        output.classList.remove('has-content');
        copyBtn.disabled = true;
        const message = error?.name === 'AbortError'
          ? 'Le service met trop de temps à répondre. Vérifiez votre connexion et réessayez.'
          : error?.message || 'Traduction impossible pour le moment.';
        setNote(message, true);
      } finally {
        clearTimeout(timer);
        if (seq === requestSeq) {
          go.disabled = false;
          go.querySelector('span').textContent = 'Traduire';
        }
      }
    }

    input.addEventListener('input', paintCount);
    go.addEventListener('click', translate);
    copyBtn.disabled = true;
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    paintCount();
  },
};

/* ============================ Détecteur de langue ======================== */

const LANGUAGE_PROFILES = {
  fr: { label: 'Français', words: 'le la les de des du un une et est dans pour que qui avec pas plus sur au aux ce cette sont vous nous je il elle se ne en tres mais ou comme etre avoir fait aussi leur leurs votre notre mon ma mes ton ta tes ses son sa'.split(' ') },
  en: { label: 'Anglais', words: 'the and is are of to in that it for with on you this be as not have was we they at by from or but an will can my your all about would there their what when who how'.split(' ') },
  es: { label: 'Espagnol', words: 'el la los las de que y en un una es por con para no se del al lo como mas pero sus le ya este si porque esta son muy me mi tu te su nos os hay cuando donde quien'.split(' ') },
  de: { label: 'Allemand', words: 'der die das und ist in zu den von mit sich des auf fur nicht ein eine als auch es an werden aus er hat dass sie nach bei um am sind noch wie einem uber einen so zum war haben nur oder aber vor zur bis mehr durch man sein wird'.split(' ') },
  it: { label: 'Italien', words: 'il lo la gli le di che e un una per con non del dei al alla come piu ma sono nel della si da a in mi ti ci questo questa molto anche suo sua essere avere fare quando dove chi'.split(' ') },
  pt: { label: 'Portugais', words: 'o a os as de que e em um uma para com nao do da dos das no na por mais como mas foi ao ele ela sao voce muito tambem seu sua ser ter fazer esta quando onde quem'.split(' ') },
  nl: { label: 'Néerlandais', words: 'de het een en van is in dat op te voor met niet zijn er aan om ook als bij maar door over deze worden uit nog naar dan heeft hij zij wij jullie ik je u kan moet wel geen veel meer'.split(' ') },
};

const normalizeLangToken = (value) => String(value).toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9'-]/g, '');

function detectLanguage(text) {
  const tokens = (String(text ?? '').toLocaleLowerCase('fr-FR').match(/[\p{L}'-]+/gu) || []).map(normalizeLangToken).filter(Boolean);
  if (!tokens.length) return null;
  const scores = Object.entries(LANGUAGE_PROFILES).map(([id, profile]) => {
    const words = new Set(profile.words.map(normalizeLangToken));
    const matched = tokens.filter((token) => words.has(token));
    return { id, label: profile.label, score: matched.length, matched: [...new Set(matched)].slice(0, 6) };
  }).sort((a, b) => b.score - a.score);
  const top = scores[0];
  const second = scores[1];
  const confidence = Math.min(99, Math.round((top.score / Math.max(1, tokens.length)) * 145));
  return { top, second, scores, tokens: tokens.length, confidence };
}

const detecteurLangue = textTool({
  id: 'detecteur-langue',
  title: 'Détecteur de langue',
  category: 'Texte & langues',
  icon: 'Globe',
  accent: 'ink',
  description: 'Devinez la langue d’un texte parmi sept langues européennes, sans connexion.',
  keywords: ['langue', 'détecter', 'detecter', 'français', 'anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'néerlandais', 'identification'],
  inputLabel: 'Texte à analyser',
  defaultValue: 'Bonjour, je voudrais réserver une table pour deux personnes ce soir. Est-ce que vous avez encore de la place ?',
  outputLabel: 'Langue probable',
  run(input) {
    if (!input.trim()) return '';
    const result = detectLanguage(input);
    if (!result) return '';
    const others = result.scores.slice(1, 4).map((item) => `${item.label} (${item.score})`).join(' · ');
    return {
      output: [
        `Langue la plus probable : ${result.top.label}`,
        `Confiance indicative : ${result.confidence} %`,
        `Indices reconnus : ${result.top.matched.length ? result.top.matched.join(', ') : 'aucun mot-outil caractéristique'}`,
        '',
        `Autres hypothèses : ${others || '—'}`,
        `${result.tokens} mots analysés.`,
      ].join('\n'),
      note: 'Détection heuristique fondée sur des mots-outils : un texte court ou métissé peut être mal classé.',
    };
  },
});

/* ============================ Générateur de texte ======================== */

const TEXT_STYLES = {
  narratif: {
    label: 'Narratif',
    intro: (s) => `Tout commence par une idée simple : ${s}.`,
    middle: [
      (s) => 'Sur le moment, personne ne mesure vraiment ce qui se joue. Un détail accroche le regard, puis un autre.',
      (s) => 'Peu à peu, le rythme change. Ce qui semblait banal devient une petite histoire que l’on a envie de raconter.',
      (s) => 'Il y a des hésitations, quelques détours, et cette impression que le temps s’est arrêté juste assez longtemps.',
    ],
    end: (s) => `À la fin, il reste une impression claire : les meilleures scènes naissent souvent de peu de chose. Et ${s} en fait partie.`,
  },
  descriptif: {
    label: 'Descriptif',
    intro: (s) => `Le point de départ : ${s}.`,
    middle: [
      (s) => 'La lumière tombe doucement, les contours se précisent et les couleurs gagnent en intensité.',
      (s) => 'On remarque d’abord les détails simples : un reflet, un mouvement, une texture que l’on n’avait pas vue.',
      (s) => 'L’atmosphère change selon l’angle et le moment. Chaque regard ajoute une nuance à l’ensemble.',
    ],
    end: (s) => `Il suffit de s’arrêter quelques secondes pour voir ${s} autrement.`,
  },
  poetique: {
    label: 'Poétique',
    intro: (s) => `Quelque part, ${s} respire.`,
    middle: [
      (s) => 'Les mots se posent comme des feuilles sur l’eau, sans bruit, sans urgence.',
      (s) => 'Le jour avance et la lumière invente des chemins que personne n’avait prévus.',
      (s) => 'Il reste des silences, des éclats, et cette manière qu’a le monde de recommencer.',
    ],
    end: (s) => `Alors on garde ${s} au creux de la mémoire, comme une petite lumière.`,
  },
  professionnel: {
    label: 'Professionnel',
    intro: (s) => `Objet : première approche de ${s}.`,
    middle: [
      (s) => 'Ce document propose un cadre simple pour comprendre le sujet et identifier les prochaines étapes.',
      (s) => 'Les premiers éléments montrent l’intérêt d’une approche progressive, avec des objectifs mesurables et des points de suivi réguliers.',
      (s) => 'Pour avancer, il est utile de préciser le périmètre, les ressources disponibles et les personnes responsables de chaque action.',
    ],
    end: (s) => `La prochaine étape consiste à transformer cette première réflexion sur ${s} en un plan d’action concret.`,
  },
};

function buildGeneratedText(subject, style, length) {
  const config = TEXT_STYLES[style] || TEXT_STYLES.narratif;
  const s = quote(subject.trim() || 'un sujet à explorer');
  const count = Math.max(1, Math.min(4, Number(length) || 2));
  if (count === 1) return `${config.intro(s)} ${config.end(s)}`;
  const middle = shuffle(config.middle).slice(0, Math.max(0, count - 2));
  return [config.intro(s), ...middle, config.end(s)].join('\n\n');
}

const generateurTexte = generatorTool({
  id: 'generateur-texte',
  title: 'Générateur de texte',
  category: 'Texte & langues',
  icon: 'Feather',
  accent: 'yellow',
  description: 'Écrivez un texte sur votre sujet : banques de phrases locales par défaut, ou modèle IA sur demande.',
  keywords: ['générateur', 'texte', 'écrire', 'amorce', 'inspiration', 'paragraphe', 'rédaction', 'style', 'narratif', 'poétique', 'ia', 'intelligence artificielle', 'modèle'],
  fields: [
    { id: 'subject', label: 'Sujet ou point de départ', type: 'text', default: 'une matinée de pluie en ville', wide: true },
    { id: 'style', label: 'Style', type: 'select', default: 'narratif', options: Object.entries(TEXT_STYLES).map(([value, item]) => ({ value, label: item.label })) },
    { id: 'length', label: 'Longueur', type: 'select', default: '2', options: [{ value: '1', label: '1 paragraphe' }, { value: '2', label: '2 paragraphes' }, { value: '3', label: '3 paragraphes' }, { value: '4', label: '4 paragraphes' }] },
    { ...aiEngineField(), wide: true },
  ],
  buttonLabel: 'Générer le texte',
  resultLabel: 'Texte généré',
  display: 'text',
  autorun: false,
  note: 'Le mode local (par défaut) assemble un texte dans votre navigateur, sans envoi. Le mode IA, choisi explicitement, envoie le sujet et les réglages au relais Boussole (clé côté serveur) et consomme une demande du quota.',
  onInit(root, { execute }) {
    bindAIEngine(root).then((state) => {
      if (state && !state.touched && state.engine === 'local') execute();
    });
  },
  async generate(values) {
    const subject = String(values.subject || '').trim();
    if (!subject) return { value: '—', sub: 'Indiquez un sujet pour commencer.' };
    if (values.engine === 'ai') {
      const res = await callAI('generate', { subject, style: values.style, length: values.length });
      const label = TEXT_STYLES[values.style]?.label || 'Narratif';
      return {
        value: res.text,
        sub: `${label} · ${values.length} paragraphe${Number(values.length) > 1 ? 's' : ''} · modèle IA`,
        note: `Texte généré par le modèle IA${aiModelSuffix(res)} via le relais Boussole. Relisez le résultat.`,
        copy: res.text,
      };
    }
    const text = buildGeneratedText(subject, values.style, values.length);
    return {
      value: text,
      sub: `${TEXT_STYLES[values.style]?.label || 'Narratif'} · ${values.length} paragraphe${Number(values.length) > 1 ? 's' : ''}`,
      note: 'Texte assemblé localement, sans IA.',
      copy: text,
    };
  },
});

/* ============================ Générateur de lettres ====================== */

const LETTER_TYPES = {
  reclamation: {
    label: 'Réclamation',
    body: (details) => `Par la présente, je souhaite vous signaler un problème concernant : ${details}.\n\nJe vous remercie de bien vouloir examiner cette situation et de me proposer une solution dans les meilleurs délais. Je reste disponible pour vous fournir tout justificatif utile.`,
    closing: 'Dans l’attente de votre réponse, je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
  },
  resiliation: {
    label: 'Résiliation',
    body: (details) => `Par la présente, je vous informe de ma décision de résilier mon contrat concernant : ${details}.\n\nJe vous remercie de prendre en compte cette demande à la date indiquée et de me confirmer par écrit la fin de nos engagements, ainsi que les éventuelles sommes restant dues.`,
    closing: 'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
  },
  demande: {
    label: 'Demande',
    body: (details) => `Par la présente, je souhaite vous adresser une demande concernant : ${details}.\n\nJe vous remercie de bien vouloir étudier ma demande et de me faire connaître votre réponse. Je reste à votre disposition pour tout complément d’information.`,
    closing: 'Dans l’attente de votre retour, je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
  },
  remerciement: {
    label: 'Remerciement',
    body: (details) => `Je tenais à vous remercier chaleureusement pour : ${details}.\n\nVotre attention a été très appréciée et je souhaitais vous en faire part.`,
    closing: 'Avec mes remerciements renouvelés, je vous adresse mes sincères salutations.',
  },
};

function buildLetter(values) {
  const type = LETTER_TYPES[values.type] || LETTER_TYPES.demande;
  const details = String(values.details || '').trim() || '[précisez ici les détails importants]';
  const lines = [];
  if (values.sender) lines.push(String(values.sender).trim(), '');
  if (values.recipient) lines.push(String(values.recipient).trim(), '');
  lines.push(todayLong(), '');
  if (values.object) lines.push(`Objet : ${String(values.object).trim()}`, '');
  lines.push('Madame, Monsieur,', '', type.body(details), '', type.closing);
  if (values.sender) lines.push('', String(values.sender).trim());
  return lines.join('\n');
}

const generateurLettres = textTool({
  id: 'generateur-lettres',
  title: 'Générateur de lettres',
  category: 'Texte & langues',
  icon: 'FilePenLine',
  accent: 'blue',
  description: 'Préparez une lettre de réclamation, de résiliation, de demande ou de remerciement.',
  keywords: ['lettre', 'courrier', 'réclamation', 'resiliation', 'résiliation', 'demande', 'remerciement', 'modèle', 'administratif'],
  input: false,
  actionLabel: 'Rédiger la lettre',
  controls: [
    { id: 'type', label: 'Type de lettre', type: 'select', default: 'reclamation', options: Object.entries(LETTER_TYPES).map(([value, item]) => ({ value, label: item.label })) },
    { id: 'sender', label: 'Votre nom', type: 'text', default: 'Camille Martin' },
    { id: 'recipient', label: 'Destinataire', type: 'text', default: 'Service client — Entreprise Exemple' },
    { id: 'object', label: 'Objet', type: 'text', default: 'Demande de remboursement', wide: true },
    { id: 'details', label: 'Détails à intégrer', type: 'textarea', default: 'la commande n° 12345 reçue incomplète le 12 décembre', wide: true, rows: 4 },
  ],
  outputLabel: 'Lettre prête à personnaliser',
  downloadExt: '.txt',
  downloadName: 'lettre-boussole',
  note: 'Modèle général : adaptez les formules, les dates et les références à votre situation.',
  run(input, values) {
    return { output: buildLetter(values), note: 'Vérifiez les informations personnelles et les références avant d’envoyer.' };
  },
});

/* ============================= Générateur d’e-mails ====================== */

function buildEmail(values) {
  const recipient = String(values.recipient || '').trim() || 'Madame, Monsieur';
  const sender = String(values.sender || '').trim() || '[Votre nom]';
  const subject = String(values.subject || '').trim() || '[Objet de l’e-mail]';
  const details = String(values.details || '').trim() || '[précisez votre demande]';
  const tone = values.tone;
  let intro;
  let closing;
  if (tone === 'relance') {
    intro = `Je me permets de revenir vers vous concernant ${details}.`;
    closing = 'Je vous remercie par avance pour votre retour et reste à votre disposition.';
  } else if (tone === 'remerciement') {
    intro = `Je tenais à vous remercier pour ${details}.`;
    closing = 'Votre aide a été précieuse et je vous en suis reconnaissant(e).';
  } else if (tone === 'contact') {
    intro = `Je vous contacte au sujet de ${details}.`;
    closing = 'Je serais ravi(e) d’échanger avec vous pour préciser la suite.';
  } else {
    intro = `Je vous adresse cet e-mail concernant ${details}.`;
    closing = 'Je vous remercie pour votre attention et reste à votre disposition pour tout complément.';
  }
  return `Objet : ${subject}\n\nBonjour ${recipient},\n\n${intro}\n\n${closing}\n\nBien cordialement,\n${sender}`;
}

const generateurEmails = textTool({
  id: 'generateur-emails',
  title: 'Générateur d’e-mails',
  category: 'Texte & langues',
  icon: 'Send',
  accent: 'ink',
  description: 'Écrivez un e-mail professionnel clair à partir de quelques informations.',
  keywords: ['email', 'e-mail', 'mail', 'courriel', 'professionnel', 'relance', 'demande', 'remerciement', 'contact'],
  input: false,
  actionLabel: 'Rédiger l’e-mail',
  controls: [
    { id: 'tone', label: 'Type de message', type: 'select', default: 'demande', options: [{ value: 'demande', label: 'Demande' }, { value: 'relance', label: 'Relance' }, { value: 'remerciement', label: 'Remerciement' }, { value: 'contact', label: 'Prise de contact' }] },
    { id: 'recipient', label: 'Destinataire', type: 'text', default: 'Madame Dupont' },
    { id: 'sender', label: 'Votre nom', type: 'text', default: 'Camille Martin' },
    { id: 'subject', label: 'Objet', type: 'text', default: 'Demande d’informations', wide: true },
    { id: 'details', label: 'Points à aborder', type: 'textarea', default: 'votre offre de formation et les prochaines sessions disponibles', wide: true, rows: 4 },
  ],
  outputLabel: 'E-mail prêt à envoyer',
  downloadExt: '.txt',
  downloadName: 'email-boussole',
  note: 'Modèle à relire : adaptez le ton et les informations à votre relation avec le destinataire.',
  run(input, values) {
    return { output: buildEmail(values), note: 'Relisez l’objet, les noms et les dates avant d’envoyer.' };
  },
});

/* ================================ Générateur de CV ======================= */

const CV_ACCENTS = {
  blue: { main: '#2857f5', soft: '#edf2ff', ink: '#ffffff' },
  red: { main: '#ef442f', soft: '#ffede8', ink: '#ffffff' },
  yellow: { main: '#ffd02e', soft: '#fff7d4', ink: '#111111' },
  ink: { main: '#111111', soft: '#f4f1e9', ink: '#ffffff' },
};

const CV_FIELDS = [
  { id: 'name', label: 'Prénom et nom', type: 'text', default: 'Camille Martin' },
  { id: 'role', label: 'Titre du CV', type: 'text', default: 'Développeuse web junior' },
  { id: 'email', label: 'E-mail', type: 'text', default: 'camille.martin@email.fr' },
  { id: 'phone', label: 'Téléphone', type: 'text', default: '06 12 34 56 78' },
  { id: 'city', label: 'Ville', type: 'text', default: 'Lyon, France' },
  { id: 'accent', label: 'Couleur du CV', type: 'select', default: 'blue', options: [{ value: 'blue', label: 'Bleu' }, { value: 'red', label: 'Rouge' }, { value: 'yellow', label: 'Jaune' }, { value: 'ink', label: 'Noir' }] },
  { id: 'summary', label: 'Profil en quelques lignes', type: 'textarea', default: 'Développeuse web junior passionnée par les interfaces simples et accessibles. J’aime transformer des besoins concrets en solutions claires, utiles et bien testées.', wide: true, rows: 3 },
  { id: 'experiences', label: 'Expériences — une par ligne : Poste | Entreprise | Dates | Description', type: 'textarea', default: 'Développeuse front-end | Studio Mistral | 2025–2026 | Intégration de maquettes, composants accessibles et tests navigateur.\nStagiaire web | Atelier Numérique | 2024 | Création d’une page de ressources et amélioration du formulaire de contact.', wide: true, rows: 4 },
  { id: 'education', label: 'Formations — une par ligne : Diplôme | École | Année', type: 'textarea', default: 'Bachelor Développement web | École Numérique de Lyon | 2025\nBTS Services informatiques | Lycée Jean Moulin | 2023', wide: true, rows: 3 },
  { id: 'skills', label: 'Compétences — séparées par des virgules', type: 'textarea', default: 'HTML, CSS, JavaScript, Git, Accessibilité, Figma, Travail en équipe, Anglais B2', wide: true, rows: 2 },
];

function cvEntries(text, kind) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((part) => part.trim());
      if (kind === 'experience') return { title: parts[0] || '', place: parts[1] || '', dates: parts[2] || '', description: parts[3] || '' };
      return { title: parts[0] || '', place: parts[1] || '', dates: parts[2] || '' };
    });
}

function cvContent(data) {
  const name = String(data.name || '').trim() || 'Votre nom';
  const role = String(data.role || '').trim();
  const contacts = [data.email, data.phone, data.city].map((value) => String(value || '').trim()).filter(Boolean);
  const summary = String(data.summary || '').trim();
  const experiences = cvEntries(data.experiences, 'experience');
  const education = cvEntries(data.education, 'education');
  const skills = String(data.skills || '').split(',').map((skill) => skill.trim()).filter(Boolean);
  return `
    <header class="cv-head">
      <div><h1>${escapeHtml(name)}</h1>${role ? `<p class="cv-role">${escapeHtml(role)}</p>` : ''}</div>
      ${contacts.length ? `<ul class="cv-contact">${contacts.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
    </header>
    <div class="cv-body">
      ${summary ? `<section class="cv-section"><h2>Profil</h2><p>${escapeHtml(summary).replace(/\n/g, '<br />')}</p></section>` : ''}
      ${experiences.length ? `<section class="cv-section"><h2>Expériences</h2>${experiences.map((item) => `<div class="cv-item"><div class="cv-item__head"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.dates)}</span></div>${item.place ? `<em>${escapeHtml(item.place)}</em>` : ''}${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}</div>`).join('')}</section>` : ''}
      ${education.length ? `<section class="cv-section"><h2>Formations</h2>${education.map((item) => `<div class="cv-item"><div class="cv-item__head"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.dates)}</span></div>${item.place ? `<em>${escapeHtml(item.place)}</em>` : ''}</div>`).join('')}</section>` : ''}
      ${skills.length ? `<section class="cv-section"><h2>Compétences</h2><ul class="cv-skills">${skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('')}</ul></section>` : ''}
    </div>`;
}

function cvDocument(data, content) {
  const accent = CV_ACCENTS[data.accent] || CV_ACCENTS.blue;
  const name = String(data.name || 'CV').trim() || 'CV';
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>CV — ${escapeHtml(name)}</title>
<style>
  :root { --cv-accent: ${accent.main}; --cv-soft: ${accent.soft}; --cv-accent-ink: ${accent.ink}; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f4f1e9; color: #111; font-family: 'DM Sans', Arial, sans-serif; line-height: 1.5; }
  .cv-sheet { width: 210mm; min-height: 297mm; margin: 18px auto; padding: 18mm; background: #fff; box-shadow: 0 8px 30px rgba(0,0,0,.12); }
  .cv-head { display: flex; justify-content: space-between; gap: 24px; padding: 22px; background: var(--cv-accent); color: var(--cv-accent-ink); border-radius: 14px; }
  .cv-head h1 { margin: 0; font-family: Georgia, serif; font-size: 34px; line-height: 1.1; }
  .cv-role { margin: 6px 0 0; font-weight: 700; opacity: .9; }
  .cv-contact { margin: 0; padding: 0; list-style: none; text-align: right; font-size: 12px; }
  .cv-body { padding-top: 22px; }
  .cv-section { margin-bottom: 20px; }
  .cv-section h2 { margin: 0 0 8px; padding-bottom: 4px; border-bottom: 2px solid var(--cv-accent); font-size: 14px; letter-spacing: .08em; text-transform: uppercase; }
  .cv-section p { margin: 0; font-size: 13px; }
  .cv-item { margin-bottom: 11px; }
  .cv-item__head { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
  .cv-item__head span { color: #5c5952; white-space: nowrap; font-size: 12px; }
  .cv-item em { display: block; color: var(--cv-accent); font-size: 12px; font-style: normal; font-weight: 700; }
  .cv-item p { margin: 3px 0 0; color: #444; font-size: 12.5px; }
  .cv-skills { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .cv-skills li { padding: 3px 9px; border-radius: 999px; background: var(--cv-soft); font-size: 12px; font-weight: 700; }
  @media print { body { background: #fff; } .cv-sheet { margin: 0; box-shadow: none; width: auto; min-height: 0; padding: 0; } @page { margin: 14mm; } }
  @media (max-width: 720px) { .cv-sheet { width: 100%; padding: 18px; } .cv-head { flex-direction: column; } .cv-contact { text-align: left; } }
</style></head><body><main class="cv-sheet">${content}</main></body></html>`;
}

const generateurCv = {
  id: 'generateur-cv',
  title: 'Générateur de CV',
  category: 'Texte & langues',
  icon: 'IdCard',
  accent: 'yellow',
  description: 'Remplissez un formulaire simple et obtenez un CV propre à télécharger ou à imprimer.',
  keywords: ['cv', 'curriculum vitae', 'générateur', 'candidature', 'emploi', 'expérience', 'formation', 'compétences', 'imprimer'],
  render() {
    return `
      <div class="tool-grid cv-tool">
        <div class="tool-form">
          <div class="control-grid">${CV_FIELDS.map((field) => fieldHTML('gcv', field)).join('')}</div>
          <div class="inline-actions cv-actions">
            <button type="button" class="btn btn--ink" id="gcv-download">${icon('Download')}<span>Télécharger en HTML</span></button>
            <button type="button" class="btn btn--ghost" id="gcv-print">${icon('Printer')}<span>Imprimer / PDF</span></button>
          </div>
          <div class="note">${icon('ShieldCheck')}<p>Vos informations restent dans cette fenêtre et ne sont pas enregistrées. Téléchargez le fichier pour les conserver.</p></div>
        </div>
        <div class="cv-stage">
          <div class="cv-preview" id="gcv-preview" aria-live="polite"></div>
        </div>
      </div>`;
  },
  init(root) {
    const preview = root.querySelector('#gcv-preview');
    const downloadBtn = root.querySelector('#gcv-download');
    const printBtn = root.querySelector('#gcv-print');
    let currentData = null;
    let currentContent = '';

    function refresh() {
      currentData = readFields(CV_FIELDS, root);
      currentContent = cvContent(currentData);
      const accent = CV_ACCENTS[currentData.accent] || CV_ACCENTS.blue;
      preview.style.setProperty('--cv-accent', accent.main);
      preview.style.setProperty('--cv-soft', accent.soft);
      preview.style.setProperty('--cv-accent-ink', accent.ink);
      preview.innerHTML = currentContent;
    }

    function safeName() {
      return String(currentData?.name || 'cv').toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cv';
    }

    downloadBtn.addEventListener('click', () => {
      refresh();
      downloadText(`cv-${safeName()}.html`, cvDocument(currentData, currentContent), 'text/html;charset=utf-8');
      showToast('CV téléchargé en HTML');
    });

    printBtn.addEventListener('click', () => {
      refresh();
      const old = document.getElementById('gcv-print-frame');
      old?.remove();
      const frame = document.createElement('iframe');
      frame.id = 'gcv-print-frame';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      document.body.appendChild(frame);
      const doc = frame.contentDocument;
      if (!doc) {
        showToast('Impression indisponible : téléchargez le CV en HTML.');
        return;
      }
      doc.open();
      doc.write(cvDocument(currentData, currentContent));
      doc.close();
      setTimeout(() => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch {
          showToast('Impression indisponible : téléchargez le CV en HTML.');
        }
      }, 200);
    });

    root.querySelectorAll('[data-field]').forEach((el) => {
      el.addEventListener('input', refresh);
      el.addEventListener('change', refresh);
    });
    refresh();
  },
};

/* ========================= Lettre de motivation ========================== */

function buildMotivationLetter(values) {
  const name = String(values.name || '').trim() || '[Votre nom]';
  const role = String(values.role || '').trim() || '[intitulé du poste]';
  const company = String(values.company || '').trim() || '[nom de l’entreprise]';
  const strengths = String(values.strengths || '').trim();
  const experience = String(values.experience || '').trim();
  return [
    name,
    '',
    todayLong(),
    '',
    company,
    '',
    `Objet : candidature au poste de ${role}`,
    '',
    'Madame, Monsieur,',
    '',
    `Je vous adresse ma candidature pour le poste de ${role} au sein de ${company}. Votre activité et les missions décrites ont retenu mon attention.`,
    '',
    experience ? `Mon parcours : ${experience}.` : 'Mon parcours m’a permis de développer des compétences utiles pour ce poste.',
    '',
    strengths ? `Ce que je peux apporter : ${strengths}.` : 'Je souhaite mettre mes compétences et ma motivation au service de votre équipe.',
    '',
    'Je serais heureux(se) de pouvoir échanger avec vous afin de présenter ma motivation et de répondre à vos questions.',
    '',
    'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
    '',
    name,
  ].join('\n');
}

const generateurMotivation = textTool({
  id: 'generateur-lettres-motivation',
  title: 'Lettre de motivation',
  category: 'Texte & langues',
  icon: 'Briefcase',
  accent: 'red',
  description: 'Structurez une lettre de motivation claire à partir de votre parcours et du poste visé.',
  keywords: ['lettre de motivation', 'motivation', 'candidature', 'emploi', 'poste', 'entreprise', 'recrutement', 'cv'],
  input: false,
  actionLabel: 'Rédiger la lettre',
  controls: [
    { id: 'name', label: 'Votre nom', type: 'text', default: 'Camille Martin' },
    { id: 'role', label: 'Poste visé', type: 'text', default: 'développeur web junior' },
    { id: 'company', label: 'Entreprise', type: 'text', default: 'Studio Mistral' },
    { id: 'experience', label: 'Parcours en une phrase', type: 'textarea', default: 'une formation en développement web et deux projets réalisés en équipe', wide: true, rows: 2 },
    { id: 'strengths', label: 'Vos atouts pour ce poste', type: 'textarea', default: 'la rigueur, l’envie d’apprendre et le goût des interfaces accessibles', wide: true, rows: 2 },
  ],
  outputLabel: 'Lettre de motivation',
  downloadExt: '.txt',
  downloadName: 'lettre-motivation-boussole',
  note: 'Modèle à personnaliser : remplacez les exemples par vos expériences réelles et vérifiez le nom du destinataire.',
  run(input, values) {
    return { output: buildMotivationLetter(values), note: 'Relisez et adaptez chaque phrase à l’offre et à l’entreprise.' };
  },
});

/* =========================== Générateur de descriptions ================== */

function buildDescriptions(values) {
  const name = String(values.name || '').trim() || 'Votre produit';
  const audience = String(values.audience || '').trim() || 'tous les jours';
  const tone = values.tone;
  const features = String(values.features || '')
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  const featureText = features.length ? features.join(', ') : 'des détails pensés pour simplifier le quotidien';
  const short = `${name} réunit ${featureText}. Une solution simple pour ${audience}, sans complication inutile.`;
  const detailed = [
    `${name} — l’essentiel, bien pensé`,
    '',
    `${name} a été imaginé pour ${audience}. Il réunit ${featureText}.`,
    '',
    'Points forts :',
    ...(features.length ? features.map((feature) => `• ${cap(feature)}`) : ['• Une utilisation simple', '• Un format pratique', '• Une approche sans superflu']),
    '',
    tone === 'premium' ? 'Une expérience soignée, pensée pour durer.' : tone === 'chaleureux' ? 'Un compagnon du quotidien, tout simplement.' : 'Simple à comprendre, facile à adopter.',
  ].join('\n');
  const social = `✨ ${name} : ${featureText}.\n\nPour ${audience}, parce que les bonnes idées n’ont pas besoin d’être compliquées.\n\nDites-nous ce que vous en pensez en commentaire 👇`;
  return `${short}\n\n---\n\n${detailed}\n\n---\n\n${social}`;
}

const generateurDescriptions = textTool({
  id: 'generateur-descriptions',
  title: 'Générateur de descriptions',
  category: 'Texte & langues',
  icon: 'FileText',
  accent: 'blue',
  description: 'Obtenez trois versions d’une description de produit ou de service.',
  keywords: ['description', 'produit', 'service', 'fiche produit', 'rédaction', 'e-commerce', 'argumentaire', 'présentation'],
  input: false,
  actionLabel: 'Rédiger les descriptions',
  controls: [
    { id: 'name', label: 'Nom du produit ou service', type: 'text', default: 'Carnet Boussole' },
    { id: 'features', label: 'Caractéristiques — une par ligne', type: 'textarea', default: 'papier épais et agréable\nformat poche\nfermeture élastique\npages numérotées', wide: true, rows: 4 },
    { id: 'audience', label: 'Public', type: 'text', default: 'les personnes qui aiment noter leurs idées en déplacement' },
    { id: 'tone', label: 'Ton', type: 'select', default: 'simple', options: [{ value: 'simple', label: 'Simple et direct' }, { value: 'premium', label: 'Premium' }, { value: 'chaleureux', label: 'Chaleureux' }] },
  ],
  outputLabel: 'Trois propositions',
  downloadExt: '.txt',
  downloadName: 'descriptions-boussole',
  note: 'Les textes sont assemblés localement à partir de vos informations. Vérifiez les promesses et les caractéristiques avant publication.',
  run(input, values) {
    return { output: buildDescriptions(values), note: 'Adaptez les formulations à votre charte éditoriale et à votre public.' };
  },
});

/* ============================ Générateur de citations ==================== */

const QUOTES = [
  { text: 'Rien ne sert de courir ; il faut partir à point.', author: 'Jean de La Fontaine', theme: 'sagesse' },
  { text: 'Patience et longueur de temps font plus que force ni que rage.', author: 'Jean de La Fontaine', theme: 'sagesse' },
  { text: 'Le cœur a ses raisons que la raison ne connaît point.', author: 'Blaise Pascal', theme: 'sagesse' },
  { text: 'Il faut cultiver notre jardin.', author: 'Voltaire', theme: 'sagesse' },
  { text: 'Fais ce que dois, advienne que pourra.', author: 'Proverbe', theme: 'sagesse' },
  { text: 'La nuit porte conseil.', author: 'Proverbe', theme: 'sagesse' },
  { text: 'Tout vient à point à qui sait attendre.', author: 'Proverbe', theme: 'sagesse' },
  { text: 'Qui vivra verra.', author: 'Proverbe', theme: 'sagesse' },
  { text: 'Qui trouve un ami trouve un trésor.', author: 'Proverbe', theme: 'amitie' },
  { text: 'L’amitié est une âme en deux corps.', author: 'Aristote', theme: 'amitie' },
  { text: 'Un ami fidèle est un refuge assuré.', author: 'Proverbe', theme: 'amitie' },
  { text: 'Mieux vaut un ami de près qu’un parent de loin.', author: 'Proverbe', theme: 'amitie' },
  { text: 'C’est en forgeant qu’on devient forgeron.', author: 'Proverbe', theme: 'travail' },
  { text: 'Petit à petit, l’oiseau fait son nid.', author: 'Proverbe', theme: 'travail' },
  { text: 'La patience est la clé de bien des portes.', author: 'Proverbe', theme: 'travail' },
  { text: 'Après l’effort, le réconfort.', author: 'Proverbe', theme: 'travail' },
  { text: 'Vouloir, c’est pouvoir.', author: 'Proverbe', theme: 'travail' },
  { text: 'Heureux qui, comme Ulysse, a fait un beau voyage.', author: 'Joachim du Bellay', theme: 'voyage' },
  { text: 'Les voyages forment la jeunesse.', author: 'Proverbe', theme: 'voyage' },
  { text: 'Le véritable voyage de découverte ne consiste pas à chercher de nouveaux paysages, mais à avoir de nouveaux yeux.', author: 'Marcel Proust', theme: 'voyage' },
  { text: 'Qui veut voyager loin ménage sa monture.', author: 'Proverbe', theme: 'voyage' },
  { text: 'Après la pluie, le beau temps.', author: 'Proverbe', theme: 'bonheur' },
  { text: 'Le bonheur est fait de petits riens.', author: 'Proverbe', theme: 'bonheur' },
  { text: 'Tout est bien qui finit bien.', author: 'Proverbe', theme: 'bonheur' },
  { text: 'Il n’y a pas de vent favorable pour celui qui ne sait où il va.', author: 'Sénèque', theme: 'liberte' },
  { text: 'L’homme est né libre, et partout il est dans les fers.', author: 'Jean-Jacques Rousseau', theme: 'liberte' },
  { text: 'Qui ne risque rien n’a rien.', author: 'Proverbe', theme: 'liberte' },
  { text: 'Mieux vaut tard que jamais.', author: 'Proverbe', theme: 'liberte' },
];

const QUOTE_THEMES = [
  { value: 'tous', label: 'Tous les thèmes' },
  { value: 'sagesse', label: 'Sagesse' },
  { value: 'amitie', label: 'Amitié' },
  { value: 'travail', label: 'Travail' },
  { value: 'voyage', label: 'Voyage' },
  { value: 'bonheur', label: 'Bonheur' },
  { value: 'liberte', label: 'Liberté' },
];

const generateurCitations = {
  id: 'generateur-citations',
  title: 'Générateur de citations',
  category: 'Texte & langues',
  icon: 'Quote',
  accent: 'yellow',
  description: 'Trouvez une citation classique ou un proverbe pour accompagner un texte.',
  keywords: ['citation', 'citations', 'proverbe', 'inspiration', 'phrase', 'auteur', 'sagesse', 'amitié', 'voyage'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="quote-theme">Thème</label>
            <div class="select-wrap"><select class="select" id="quote-theme">${QUOTE_THEMES.map((theme) => `<option value="${theme.value}">${escapeHtml(theme.label)}</option>`).join('')}</select>${icon('ChevronDown')}</div>
          </div>
          <button type="button" class="btn btn--ink btn--block" id="quote-new">${icon('RefreshCw')}<span>Nouvelle citation</span></button>
          <div class="note">${icon('Info')}<p>Sélection locale de citations classiques et de proverbes. Vérifiez l’attribution si vous publiez la citation dans un contexte académique.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Citation</span>${copyButton('quote-copy')}</div>
          <blockquote class="quote-result" id="quote-text">—</blockquote>
          <cite class="quote-author" id="quote-author"></cite>
          <div class="breakdown" id="quote-rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const theme = root.querySelector('#quote-theme');
    const text = root.querySelector('#quote-text');
    const author = root.querySelector('#quote-author');
    const rows = root.querySelector('#quote-rows');
    const copyBtn = root.querySelector('#quote-copy');
    let current = '';

    function generate() {
      const pool = theme.value === 'tous' ? QUOTES : QUOTES.filter((item) => item.theme === theme.value);
      const item = pick(pool.length ? pool : QUOTES);
      current = `${item.text} — ${item.author}`;
      text.textContent = item.text;
      author.textContent = item.author;
      rows.innerHTML = `<div class="breakdown__row"><span>Thème</span><strong>${escapeHtml(QUOTE_THEMES.find((t) => t.value === item.theme)?.label || item.theme)}</strong></div>`;
      copyBtn.disabled = false;
    }

    root.querySelector('#quote-new').addEventListener('click', generate);
    theme.addEventListener('change', generate);
    copyBtn.addEventListener('click', () => copyText(current, copyBtn));
    generate();
  },
};

/* ============================== Générateur de noms ======================= */

const NAME_STYLES = {
  moderne: { prefixes: ['Nova', 'Studio', 'Atelier', 'Maison', 'Collectif', 'Lab'], suffixes: ['Lab', 'Studio', '& Co', 'Collectif', 'Works', 'Club'] },
  poetique: { prefixes: ['Lune', 'Rivière', 'Aurore', 'Ciel', 'Jardin', 'Éclat'], suffixes: ['des Bois', 'de Lune', 'Céleste', 'Sauvage', 'des Champs', 'd’Été'] },
  nature: { prefixes: ['Forêt', 'Source', 'Mont', 'Vallée', 'Herbe', 'Océan'], suffixes: ['Sauvage', 'Nature', 'Verte', 'Vivante', 'des Cimes', 'du Large'] },
  tech: { prefixes: ['Byte', 'Pixel', 'Nova', 'Data', 'Code', 'Cloud'], suffixes: ['Lab', 'Tech', 'Studio', 'Works', 'Systems', 'Loop'] },
};

const ANIMAL_NAMES = ['Milo', 'Nala', 'Pixel', 'Luna', 'Filou', 'Nougat', 'Java', 'Sacha', 'Moka', 'Plume', 'Tao', 'Ziggy'];
const CHARACTER_NAMES = ['Ariane', 'Malo', 'Nora', 'Sacha', 'Lina', 'Elias', 'Maya', 'Noé', 'Iris', 'Tao', 'Alba', 'Nino'];

const generateurNoms = generatorTool({
  id: 'generateur-noms',
  title: 'Générateur de noms',
  category: 'Texte & langues',
  icon: 'Sparkles',
  accent: 'red',
  description: 'Trouvez des idées de noms pour un projet, une marque, un animal ou un personnage.',
  keywords: ['noms', 'nom', 'marque', 'projet', 'animal', 'personnage', 'trouver un nom', 'idées', 'branding'],
  fields: [
    { id: 'keywords', label: 'Mots-clés ou thème', type: 'text', default: 'voyage, nature, calme', wide: true },
    { id: 'type', label: 'Type de nom', type: 'select', default: 'projet', options: [{ value: 'projet', label: 'Projet' }, { value: 'marque', label: 'Marque' }, { value: 'animal', label: 'Animal' }, { value: 'personnage', label: 'Personnage' }] },
    { id: 'style', label: 'Style', type: 'select', default: 'moderne', options: [{ value: 'moderne', label: 'Moderne' }, { value: 'poetique', label: 'Poétique' }, { value: 'nature', label: 'Nature' }, { value: 'tech', label: 'Tech' }] },
  ],
  buttonLabel: 'Proposer des noms',
  resultLabel: 'Idées de noms',
  display: 'text',
  note: 'Vérifiez la disponibilité d’un nom de marque ou d’un domaine avant de l’utiliser publiquement.',
  generate(values) {
    const keywords = String(values.keywords || '').split(/[,;\s]+/).map((word) => word.trim()).filter(Boolean);
    const base = keywords[0] ? cap(keywords[0]) : 'Boussole';
    const second = keywords[1] ? cap(keywords[1]) : '';
    let names = [];
    if (values.type === 'animal') names = shuffle(ANIMAL_NAMES).slice(0, 10);
    else if (values.type === 'personnage') names = shuffle(CHARACTER_NAMES).slice(0, 10);
    else {
      const style = NAME_STYLES[values.style] || NAME_STYLES.moderne;
      const prefixes = shuffle(style.prefixes);
      const suffixes = shuffle(style.suffixes);
      names = [
        `${base} ${suffixes[0]}`,
        `${prefixes[0]} ${base}`,
        `${base}${second || 'a'}`,
        `${prefixes[1]} ${base} ${suffixes[1]}`,
        `${base} & ${second || 'compagnie'}`,
        `${prefixes[2]} ${second || base}`,
        `${base} ${suffixes[2]}`,
        `${prefixes[3]} ${base}`,
        `${base} ${suffixes[3]}`,
        `${prefixes[4]} ${second || base} ${suffixes[4]}`,
      ];
    }
    const unique = [...new Set(names)].slice(0, 10);
    return {
      value: unique.map((name, index) => `${index + 1}. ${name}`).join('\n'),
      sub: `${unique.length} propositions · ${values.type} · ${values.style}`,
      copy: unique.join('\n'),
    };
  },
});

/* ============================== Générateur de slogans =================== */

const SLOGAN_TEMPLATES = {
  direct: [
    (n, k) => `${n}. ${k}, sans détour.`,
    (n, k) => `${n} : l’essentiel, tout simplement.`,
    (n, k) => `Avec ${n}, ${k} devient simple.`,
    (n, k) => `${n}. Fait pour ${k}.`,
    (n, k) => `Le choix ${n} pour ${k}.`,
    (n, k) => `${n} — ${k}, et rien de plus.`,
  ],
  inspirant: [
    (n, k) => `Avec ${n}, donnez vie à ${k}.`,
    (n, k) => `${n} : votre élan vers ${k}.`,
    (n, k) => `Chaque jour, un pas vers ${k} avec ${n}.`,
    (n, k) => `${n}, là où ${k} commence.`,
    (n, k) => `Imaginez ${k}. Maintenant, imaginez ${n}.`,
    (n, k) => `${n} : la différence se construit.`,
  ],
  humoristique: [
    (n, k) => `${n} : parce que ${k}, c’est déjà assez compliqué.`,
    (n, k) => `${n}. Parce qu’on a tous mieux à faire que ${k}.`,
    (n, k) => `Avec ${n}, ${k} devient (presque) un plaisir.`,
    (n, k) => `${n} : le remède à ${k} qui ne fait pas de bruit.`,
    (n, k) => `${n}. Testé et approuvé par des gens très sérieux.`,
    (n, k) => `${n} : ${k} sans le mode d’emploi.`,
  ],
  elegant: [
    (n, k) => `${n} — l’art de ${k}.`,
    (n, k) => `Pour ${k}, choisissez ${n}.`,
    (n, k) => `${n}, une certaine idée de ${k}.`,
    (n, k) => `L’élégance de ${k}, signée ${n}.`,
    (n, k) => `${n} : ${k}, autrement.`,
    (n, k) => `Quand ${k} rencontre ${n}.`,
  ],
};

const generateurSlogans = generatorTool({
  id: 'generateur-slogans',
  title: 'Générateur de slogans',
  category: 'Texte & langues',
  icon: 'Megaphone',
  accent: 'ink',
  description: 'Trouvez des slogans courts pour une marque, un projet ou une campagne.',
  keywords: ['slogan', 'accroche', 'marque', 'campagne', 'publicité', 'baseline', 'signature', 'communication'],
  fields: [
    { id: 'name', label: 'Nom de la marque ou du projet', type: 'text', default: 'Boussole' },
    { id: 'keyword', label: 'Mot-clé ou promesse', type: 'text', default: 'les petits outils du quotidien' },
    { id: 'tone', label: 'Ton', type: 'select', default: 'direct', options: [{ value: 'direct', label: 'Direct' }, { value: 'inspirant', label: 'Inspirant' }, { value: 'humoristique', label: 'Humoristique' }, { value: 'elegant', label: 'Élégant' }] },
  ],
  buttonLabel: 'Proposer des slogans',
  resultLabel: 'Slogans proposés',
  display: 'text',
  note: 'Vérifiez qu’un slogan n’est pas déjà utilisé et qu’il correspond à votre positionnement.',
  generate(values) {
    const name = String(values.name || '').trim() || 'Votre marque';
    const keyword = String(values.keyword || '').trim() || 'l’essentiel';
    const templates = SLOGAN_TEMPLATES[values.tone] || SLOGAN_TEMPLATES.direct;
    const slogans = shuffle(templates).map((template) => template(name, keyword));
    return {
      value: slogans.map((slogan, index) => `${index + 1}. ${slogan}`).join('\n'),
      sub: `${slogans.length} propositions · ton ${values.tone}`,
      copy: slogans.join('\n'),
    };
  },
});

/* ============================== Générateur de listes ==================== */

const LIST_BANKS = {
  week_end: {
    label: 'Week-end',
    items: ['Tester un marché local', 'Faire une courte randonnée', 'Visiter un musée gratuit', 'Cuisiner un plat que l’on ne fait jamais', 'Lire au soleil pendant une heure', 'Appeler un ami que l’on voit peu', 'Ranger une seule pièce de la maison', 'Faire une balade à vélo', 'Découvrir une librairie indépendante', 'Préparer un pique-nique', 'Prendre un long bain', 'Écrire trois choses qui se sont bien passées'],
  },
  voyage: {
    label: 'Voyage',
    items: ['Choisir une destination à moins de trois heures de chez soi', 'Préparer une liste de valise minimaliste', 'Réserver une visite locale avec un guide', 'Apprendre dix mots de la langue du pays', 'Prévoir une journée sans programme', 'Copier les documents importants hors ligne', 'Emporter un carnet pour noter les impressions', 'Chercher un marché ou une fête locale', 'Prévoir une gourde et une batterie externe', 'Vérifier les horaires de transport', 'Préparer une playlist de route', 'Garder un peu de place dans le sac'],
  },
  lectures: {
    label: 'Lectures',
    items: ['Un classique de la littérature française', 'Un recueil de nouvelles', 'Un roman policier qui se passe à l’étranger', 'Un essai court sur un sujet qui vous intrigue', 'Une bande dessinée historique', 'Un livre de poésie à ouvrir au hasard', 'Un roman d’aventure pour l’été', 'Une biographie inspirante', 'Un livre sur la nature', 'Un roman jeunesse à relire', 'Un recueil de lettres', 'Un livre choisi uniquement pour sa couverture'],
  },
  films: {
    label: 'Films & séries',
    items: ['Une comédie française des années 90', 'Un film d’animation pour petits et grands', 'Un documentaire sur un métier inconnu', 'Un film de voyage', 'Une série courte en trois épisodes', 'Un classique du cinéma noir', 'Un film avec une bande originale mémorable', 'Une comédie romantique sans prise de tête', 'Un film d’aventure familial', 'Un documentaire sur la cuisine', 'Un film en langue étrangère sous-titré', 'Un épisode pilote à redécouvrir'],
  },
  enfants: {
    label: 'Activités enfants',
    items: ['Construire une cabane avec des coussins', 'Dessiner un animal imaginaire', 'Préparer des cookies ensemble', 'Faire une chasse au trésor dans la maison', 'Créer un petit théâtre de marionnettes', 'Lire une histoire à voix haute', 'Faire un collage avec des magazines', 'Apprendre un tour de magie simple', 'Sortir observer les oiseaux', 'Inventer une chanson', 'Faire un puzzle', 'Créer un jeu de société maison'],
  },
  repas: {
    label: 'Repas de la semaine',
    items: ['Une soupe de légumes rôtis', 'Des pâtes au pesto et tomates cerises', 'Un curry de pois chiches', 'Une salade de lentilles et feta', 'Des galettes de légumes', 'Un riz sauté aux légumes', 'Une tarte fine aux courgettes', 'Un dahl de lentilles corail', 'Des wraps de poulet et crudités', 'Une quiche sans viande', 'Un gratin de pâtes', 'Un bol de céréales et légumes rôtis'],
  },
  bien_etre: {
    label: 'Bien-être',
    items: ['Marcher dix minutes sans téléphone', 'Boire un grand verre d’eau', 'Faire cinq minutes de respiration lente', 'Étirer le dos et les épaules', 'Écrire trois gratitudes', 'Ranger un petit espace', 'Prendre une pause sans écran', 'Appeler une personne qui fait du bien', 'Préparer une tisane', 'Lire quelques pages', 'Ouvrir la fenêtre cinq minutes', 'Se coucher quinze minutes plus tôt'],
  },
};

const generateurListes = generatorTool({
  id: 'generateur-listes',
  title: 'Générateur de listes',
  category: 'Texte & langues',
  icon: 'ListTodo',
  accent: 'blue',
  description: 'Trouvez des idées pour un week-end, un voyage, des lectures ou un repas.',
  keywords: ['liste', 'idées', 'idees', 'week-end', 'voyage', 'lectures', 'films', 'repas', 'bien-être', 'activités enfants'],
  fields: [
    { id: 'theme', label: 'Thème', type: 'select', default: 'week_end', options: Object.entries(LIST_BANKS).map(([value, item]) => ({ value, label: item.label })) },
    { id: 'count', label: 'Nombre d’idées', type: 'select', default: '8', options: [{ value: '5', label: '5 idées' }, { value: '8', label: '8 idées' }, { value: '10', label: '10 idées' }] },
  ],
  buttonLabel: 'Tirer des idées',
  resultLabel: 'Idées à piocher',
  display: 'text',
  note: 'Suggestions générales : adaptez-les à vos envies, à votre budget et à votre temps disponible.',
  generate(values) {
    const bank = LIST_BANKS[values.theme] || LIST_BANKS.week_end;
    const count = Math.min(Number(values.count) || 8, bank.items.length);
    const items = shuffle(bank.items).slice(0, count);
    return {
      value: items.map((item, index) => `${index + 1}. ${item}`).join('\n'),
      sub: `${count} idées · ${bank.label}`,
      copy: items.join('\n'),
    };
  },
});

/* ============================== Inverseur de texte ======================= */

const inverseurTexte = textTool({
  id: 'inverseur-texte',
  title: 'Inverseur de texte',
  category: 'Texte & langues',
  icon: 'ArrowLeftRight',
  accent: 'ink',
  description: 'Inversez les caractères, les mots ou les lignes d’un texte.',
  keywords: ['inverser', 'inversion', 'texte à l’envers', 'mots', 'lignes', 'caractères', 'miroir'],
  inputLabel: 'Votre texte',
  defaultValue: 'Boussole rassemble des outils simples pour le quotidien.',
  controls: [{ id: 'mode', label: 'Inverser', type: 'select', default: 'words', options: [{ value: 'chars', label: 'Les caractères' }, { value: 'words', label: 'Les mots' }, { value: 'lines', label: 'Les lignes' }] }],
  outputLabel: 'Texte inversé',
  downloadExt: '.txt',
  run(input, values) {
    if (!input.trim()) return '';
    if (values.mode === 'chars') return Array.from(input).reverse().join('');
    if (values.mode === 'lines') return input.split(/\r?\n/).reverse().join('\n');
    return input.trim().split(/\s+/).reverse().join(' ');
  },
});

/* ============================== Mélangeur de mots ======================== */

const melangeurMots = textTool({
  id: 'melangeur-mots',
  title: 'Mélangeur de mots',
  category: 'Texte & langues',
  icon: 'Shuffle',
  accent: 'yellow',
  description: 'Mélangez aléatoirement les mots ou les lignes d’un texte.',
  keywords: ['mélanger', 'melanger', 'mélangeur', 'shuffle', 'aléatoire', 'mots', 'lignes', 'liste'],
  inputLabel: 'Votre texte',
  defaultValue: 'un\ndeux\ntrois\nquatre\ncinq',
  controls: [{ id: 'mode', label: 'Mélanger', type: 'select', default: 'lines', options: [{ value: 'words', label: 'Les mots' }, { value: 'lines', label: 'Les lignes' }] }],
  outputLabel: 'Résultat mélangé',
  downloadExt: '.txt',
  run(input, values) {
    if (!input.trim()) return '';
    if (values.mode === 'words') return shuffle(input.trim().split(/\s+/)).join(' ');
    return shuffle(input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)).join('\n');
  },
});

/* ============================== Comparateur de textes ==================== */

function tokenSet(text) {
  return new Set((String(text).toLocaleLowerCase('fr-FR').match(/[\p{L}\p{N}]+/gu) || []).filter((token) => token.length > 1));
}

function lineDiff(aText, bText) {
  const a = String(aText).split(/\r?\n/);
  const b = String(bText).split(/\r?\n/);
  if (a.length > 500 || b.length > 500) {
    const max = Math.max(a.length, b.length);
    const rows = [];
    for (let i = 0; i < max; i += 1) {
      if (a[i] === b[i]) rows.push(`= ${a[i] ?? ''}`);
      else {
        if (a[i] !== undefined) rows.push(`− ${a[i]}`);
        if (b[i] !== undefined) rows.push(`+ ${b[i]}`);
      }
    }
    return { rows, added: b.filter((line, i) => line !== a[i]).length, removed: a.filter((line, i) => line !== b[i]).length, common: a.filter((line, i) => line === b[i]).length, limited: true };
  }
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let common = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push(`= ${a[i]}`);
      common += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push(`− ${a[i]}`);
      removed += 1;
      i += 1;
    } else {
      rows.push(`+ ${b[j]}`);
      added += 1;
      j += 1;
    }
  }
  while (i < n) { rows.push(`− ${a[i]}`); removed += 1; i += 1; }
  while (j < m) { rows.push(`+ ${b[j]}`); added += 1; j += 1; }
  return { rows, added, removed, common, limited: false };
}

const comparateurTextes = textTool({
  id: 'comparateur-textes',
  title: 'Comparateur de textes',
  category: 'Texte & langues',
  icon: 'Combine',
  accent: 'blue',
  description: 'Comparez deux versions d’un texte et repérez les lignes ajoutées ou supprimées.',
  keywords: ['comparer', 'comparateur', 'diff', 'différence', 'texte', 'versions', 'lignes', 'relecture'],
  inputLabel: 'Premier texte',
  defaultValue: 'Le projet avance bien.\nLa réunion est prévue mardi.\nIl reste deux points à valider.\nLa livraison est prévue vendredi.',
  second: { label: 'Second texte', defaultValue: 'Le projet avance bien.\nLa réunion est prévue mercredi.\nIl reste trois points à valider.\nLa livraison est prévue vendredi.' },
  outputLabel: 'Comparaison',
  downloadExt: '.txt',
  run(a, values, b) {
    if (!a.trim() || !b.trim()) throw new Error('Remplissez les deux textes pour lancer la comparaison.');
    const setA = tokenSet(a);
    const setB = tokenSet(b);
    const union = new Set([...setA, ...setB]);
    const intersection = [...setA].filter((token) => setB.has(token));
    const similarity = union.size ? Math.round((intersection.length / union.size) * 100) : 100;
    const diff = lineDiff(a, b);
    const header = [
      `Similarité (mots) : ${similarity} %`,
      `Lignes : ${a.split(/\r?\n/).length} dans le premier · ${b.split(/\r?\n/).length} dans le second`,
      `${diff.common} ligne${diff.common > 1 ? 's' : ''} commune${diff.common > 1 ? 's' : ''} · ${diff.removed} retirée${diff.removed > 1 ? 's' : ''} · ${diff.added} ajoutée${diff.added > 1 ? 's' : ''}`,
      '',
      '--- Différences ---',
    ];
    return {
      output: [...header, ...diff.rows].join('\n'),
      note: diff.limited ? 'Textes longs : comparaison ligne par ligne simplifiée.' : 'Comparaison exacte, ligne par ligne. La casse et les espaces comptent.',
    };
  },
});

/* =========================== Recherche et remplacement =================== */

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const rechercheRemplacement = textTool({
  id: 'recherche-remplacement',
  title: 'Recherche et remplacement',
  category: 'Texte & langues',
  icon: 'Replace',
  accent: 'red',
  description: 'Remplacez un mot ou une expression dans un texte, avec options de casse et de mot entier.',
  keywords: ['rechercher', 'remplacer', 'recherche', 'remplacement', 'mot entier', 'texte', 'corriger'],
  inputLabel: 'Votre texte',
  defaultValue: 'Le chat dort sur le canapé. Le chat mange, puis le chat retourne dormir.',
  controls: [
    { id: 'find', label: 'Rechercher', type: 'text', default: 'chat' },
    { id: 'replace', label: 'Remplacer par', type: 'text', default: 'chien' },
    { id: 'caseSensitive', label: 'Respecter la casse', type: 'checkbox', default: false },
    { id: 'wholeWord', label: 'Mot entier uniquement', type: 'checkbox', default: true },
  ],
  outputLabel: 'Texte modifié',
  downloadExt: '.txt',
  run(input, values) {
    if (!input) return '';
    const find = String(values.find || '');
    if (!find) return { output: input, note: 'Indiquez le texte à rechercher.' };
    let pattern = escapeRegExp(find);
    if (values.wholeWord) pattern = `(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`;
    let regex;
    try {
      regex = new RegExp(pattern, `${values.caseSensitive ? 'g' : 'gi'}u`);
    } catch {
      throw new Error('Cette recherche n’est pas valide.');
    }
    const matches = input.match(regex) || [];
    const output = input.replace(regex, String(values.replace ?? ''));
    return {
      output,
      note: matches.length ? `${matches.length} remplacement${matches.length > 1 ? 's' : ''} effectué${matches.length > 1 ? 's' : ''}.` : 'Aucune occurrence trouvée.',
    };
  },
});

/* ================================ Lorem ipsum ============================ */

const LOREM_WORDS = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');

function loremSentence() {
  const count = 8 + secureRandomInt(8);
  const words = Array.from({ length: count }, () => pick(LOREM_WORDS));
  return `${cap(words.join(' '))}.`;
}

function loremParagraph(first = false) {
  const sentences = Array.from({ length: 4 + secureRandomInt(3) }, () => loremSentence());
  if (first) sentences[0] = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
  return sentences.join(' ');
}

const loremIpsum = textTool({
  id: 'lorem-ipsum',
  title: 'Générateur de Lorem Ipsum',
  category: 'Texte & langues',
  icon: 'Pilcrow',
  accent: 'ink',
  description: 'Générez un texte de remplissage pour une maquette ou une mise en page.',
  keywords: ['lorem', 'ipsum', 'texte de remplissage', 'maquette', 'placeholder', 'faux texte', 'mise en page'],
  input: false,
  actionLabel: 'Générer le texte',
  controls: [
    { id: 'paragraphs', label: 'Paragraphes', type: 'select', default: '3', options: Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} paragraphe${i ? 's' : ''}` })) },
    { id: 'start', label: 'Commencer par « Lorem ipsum dolor sit amet… »', type: 'checkbox', default: true, wide: true },
  ],
  outputLabel: 'Texte de remplissage',
  downloadExt: '.txt',
  note: 'Texte fictif sans signification, réservé aux maquettes et aux tests de mise en page.',
  run(input, values) {
    const count = Math.max(1, Math.min(10, Number(values.paragraphs) || 3));
    const paragraphs = Array.from({ length: count }, (_, index) => loremParagraph(Boolean(values.start) && index === 0));
    return { output: paragraphs.join('\n\n'), note: `${count} paragraphe${count > 1 ? 's' : ''} généré${count > 1 ? 's' : ''}.` };
  },
});

/* =============================== Texte et binaire ======================== */

const texteBinaire = textTool({
  id: 'texte-binaire',
  title: 'Convertisseur texte / binaire',
  category: 'Texte & langues',
  icon: 'Binary',
  accent: 'blue',
  description: 'Convertissez un texte en binaire UTF-8 et inversement.',
  keywords: ['binaire', 'texte', 'convertisseur', 'utf-8', 'octets', 'encoder', 'décoder', 'informatique'],
  inputLabel: 'Texte ou binaire',
  defaultValue: 'Bonjour',
  controls: [{ id: 'mode', label: 'Sens de conversion', type: 'select', default: 'encode', options: [{ value: 'encode', label: 'Texte → binaire' }, { value: 'decode', label: 'Binaire → texte' }] }],
  outputLabel: 'Résultat',
  downloadExt: '.txt',
  run(input, values) {
    if (!input.trim()) return '';
    if (values.mode === 'encode') {
      const bytes = new TextEncoder().encode(input);
      return { output: Array.from(bytes).map((byte) => byte.toString(2).padStart(8, '0')).join(' '), note: `${bytes.length} octet${bytes.length > 1 ? 's' : ''} UTF-8.` };
    }
    const clean = input.replace(/\s+/g, '');
    if (!clean || !/^[01]+$/.test(clean) || clean.length % 8 !== 0) {
      throw new Error('Entrez uniquement des groupes de 8 bits (0 et 1), séparés ou non par des espaces.');
    }
    const bytes = clean.match(/.{8}/g).map((bits) => parseInt(bits, 2));
    try {
      return { output: new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)), note: `${bytes.length} octet${bytes.length > 1 ? 's' : ''} décodé${bytes.length > 1 ? 's' : ''}.` };
    } catch {
      throw new Error('Ces bits ne forment pas un texte UTF-8 valide.');
    }
  },
});

/* =============================== Texte et ASCII ========================== */

const texteAscii = textTool({
  id: 'texte-ascii',
  title: 'Convertisseur texte / ASCII',
  category: 'Texte & langues',
  icon: 'Hash',
  accent: 'yellow',
  description: 'Affichez les codes Unicode d’un texte, en décimal ou en hexadécimal, et revenez au texte.',
  keywords: ['ascii', 'unicode', 'codes', 'caractères', 'décimal', 'hexadécimal', 'encoder', 'décoder'],
  inputLabel: 'Texte ou codes',
  defaultValue: 'Bonjour',
  controls: [{ id: 'mode', label: 'Sens de conversion', type: 'select', default: 'decimal', options: [{ value: 'decimal', label: 'Texte → codes décimaux' }, { value: 'hex', label: 'Texte → codes hexadécimaux' }, { value: 'decode', label: 'Codes → texte' }] }],
  outputLabel: 'Résultat',
  downloadExt: '.txt',
  run(input, values) {
    if (!input.trim()) return '';
    if (values.mode === 'decode') {
      const tokens = input.trim().split(/[\s,;]+/).filter(Boolean);
      try {
        const chars = tokens.map((token) => {
          const code = /^0x/i.test(token) ? parseInt(token.slice(2), 16) : Number(token);
          if (!Number.isInteger(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw new Error('Code invalide');
          return String.fromCodePoint(code);
        });
        return { output: chars.join(''), note: `${tokens.length} code${tokens.length > 1 ? 's' : ''} décodé${tokens.length > 1 ? 's' : ''}.` };
      } catch {
        throw new Error('Un ou plusieurs codes sont invalides. Utilisez des nombres décimaux ou des codes hexadécimaux précédés de 0x.');
      }
    }
    const chars = Array.from(input);
    return {
      output: chars.map((char) => {
        const code = char.codePointAt(0);
        return values.mode === 'hex' ? `0x${code.toString(16).toUpperCase().padStart(4, '0')}` : String(code);
      }).join(' '),
      note: 'Au-delà de 127, il s’agit de codes Unicode : l’ASCII strict ne couvre que les caractères de base.',
    };
  },
});

/* =============================== Markdown → HTML ========================= */

function inlineMarkdown(raw) {
  const codeSpans = [];
  let text = String(raw).replace(/`([^`]+)`/g, (m, code) => {
    codeSpans.push(code);
    return `%%CODE${codeSpans.length - 1}%%`;
  });
  text = escapeHtml(text);
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    const decoded = url.replace(/&amp;/g, '&');
    const safe = /^(https?:|mailto:|tel:|#|\/(?!\/)|\.\/)/i.test(decoded) || /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/|$)/i.test(decoded);
    if (!safe) return label;
    const href = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/|$)/i.test(decoded) ? `https://${decoded}` : decoded;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  text = text.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
  text = text.replace(/%%CODE(\d+)%%/g, (m, index) => `<code>${escapeHtml(codeSpans[Number(index)] || '')}</code>`);
  return text;
}

function mdToHtml(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim().replace(/[^\w-]/g, '');
      const buffer = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) { buffer.push(lines[i]); i += 1; }
      i += 1;
      html += `<pre><code${lang ? ` class="language-${lang}"` : ''}>${escapeHtml(buffer.join('\n'))}</code></pre>`;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      html += `<h${level}>${inlineMarkdown(heading[2].trim())}</h${level}>`;
      i += 1;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { html += '<hr />'; i += 1; continue; }
    if (/^\s*>\s?/.test(line)) {
      const buffer = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { buffer.push(lines[i].replace(/^\s*>\s?/, '')); i += 1; }
      html += `<blockquote>${mdToHtml(buffer.join('\n'))}</blockquote>`;
      continue;
    }
    if (/^\s*(?:[-*+])\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*(?:[-*+])\s+/.test(lines[i])) { items.push(`<li>${inlineMarkdown(lines[i].replace(/^\s*(?:[-*+])\s+/, ''))}</li>`); i += 1; }
      html += `<ul>${items.join('')}</ul>`;
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(`<li>${inlineMarkdown(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`); i += 1; }
      html += `<ol>${items.join('')}</ol>`;
      continue;
    }
    const paragraph = [];
    while (
      i < lines.length && lines[i].trim() &&
      !/^(```|#{1,6}\s|\s*>|\s*(?:[-*+])\s+|\s*\d+[.)]\s+)/.test(lines[i]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])
    ) { paragraph.push(lines[i].trim()); i += 1; }
    if (!paragraph.length) { paragraph.push(lines[i].trim()); i += 1; }
    html += `<p>${inlineMarkdown(paragraph.join('\n')).replace(/\n/g, '<br />')}</p>`;
  }
  return html || '<p class="md-empty">L’aperçu s’affichera ici…</p>';
}

function markdownDocument(html) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Document Markdown</title><style>body{max-width:760px;margin:40px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.65;color:#111}pre{overflow:auto;padding:14px;background:#f4f1e9;border-radius:10px}code{font-family:ui-monospace,monospace;background:#f4f1e9;padding:2px 5px;border-radius:4px}pre code{padding:0;background:none}blockquote{margin-left:0;padding-left:16px;border-left:4px solid #ffd02e;color:#555}a{color:#2857f5}hr{border:0;border-top:2px solid #111}</style></head><body>${html}</body></html>`;
}

const markdownHtml = {
  id: 'markdown-html',
  title: 'Convertisseur Markdown / HTML',
  category: 'Texte & langues',
  icon: 'CodeXml',
  accent: 'red',
  description: 'Écrivez en Markdown, voyez l’aperçu et récupérez le HTML propre à copier.',
  keywords: ['markdown', 'html', 'convertisseur', 'md', 'aperçu', 'documentation', 'texte', 'code'],
  render() {
    return `
      <div class="md-layout">
        <div class="md-panes">
          <div class="field">
            <label for="md-input">Markdown</label>
            <textarea class="textarea textarea--tall" id="md-input" spellcheck="false"># Boussole\n\nDes outils **simples** pour le quotidien.\n\n- Calculer\n- Convertir\n- Organiser\n\n> Une bonne réponse commence souvent par une bonne question.\n\n[En savoir plus](https://example.com).</textarea>
          </div>
          <div class="md-preview-wrap">
            <span class="field-label">Aperçu</span>
            <div class="md-preview" id="md-preview" aria-live="polite"></div>
          </div>
        </div>
        <aside class="result-card">
          <div class="result-head"><span class="result-label">HTML généré</span>${copyButton('md-copy')}</div>
          <pre class="text-output" id="md-html" tabindex="0"></pre>
          <div class="tool-actions"><button type="button" class="btn btn--ghost btn--sm" id="md-download">${icon('Download')}<span>Télécharger le HTML</span></button></div>
          <div class="note">${icon('ShieldCheck')}<p>Le HTML brut est échappé et les liens dangereux ne sont pas activés. L’aperçu reste local.</p></div>
        </aside>
      </div>`;
  },
  init(root) {
    const input = root.querySelector('#md-input');
    const preview = root.querySelector('#md-preview');
    const htmlOut = root.querySelector('#md-html');
    const copyBtn = root.querySelector('#md-copy');
    const downloadBtn = root.querySelector('#md-download');
    let currentHtml = '';

    function refresh() {
      currentHtml = mdToHtml(input.value);
      preview.innerHTML = currentHtml;
      htmlOut.textContent = currentHtml;
      const hasText = Boolean(input.value.trim());
      copyBtn.disabled = !hasText;
      downloadBtn.disabled = !hasText;
    }

    input.addEventListener('input', debounce(refresh, 120));
    copyBtn.addEventListener('click', () => copyText(currentHtml, copyBtn));
    downloadBtn.addEventListener('click', () => {
      downloadText('document-boussole.html', markdownDocument(currentHtml), 'text/html;charset=utf-8');
      showToast('Document HTML téléchargé');
    });
    refresh();
  },
};

export const languesTools = [
  tempsParole,
  correcteurOrthographe,
  correcteurGrammaire,
  reformulateur,
  resumeur,
  traducteur,
  detecteurLangue,
  generateurTexte,
  generateurLettres,
  generateurEmails,
  generateurCv,
  generateurMotivation,
  generateurDescriptions,
  generateurCitations,
  generateurNoms,
  generateurSlogans,
  generateurListes,
  inverseurTexte,
  melangeurMots,
  comparateurTextes,
  rechercheRemplacement,
  loremIpsum,
  texteBinaire,
  texteAscii,
  markdownHtml,
];
