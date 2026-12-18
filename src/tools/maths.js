import { secureRandomInt } from '../lib/calc.js';
import {
  icon, num, fmtFlex, copyText, escapeHtml, showToast, copyButton, breakdownRows,
  segHTML, bindTabs, optionsHTML, debounce,
} from '../lib/ui.js';
import { calcTool, textTool } from '../lib/toolkit.js';
import './maths.css';

const CATEGORY = 'Calculs & maths';

/* ============================ Expressions sûres ========================== */

const MATH_CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

const MATH_FUNCTIONS = {
  sin: (v, degrees) => Math.sin(degrees ? (v * Math.PI) / 180 : v),
  cos: (v, degrees) => Math.cos(degrees ? (v * Math.PI) / 180 : v),
  tan: (v, degrees) => Math.tan(degrees ? (v * Math.PI) / 180 : v),
  asin: (v, degrees) => (degrees ? (Math.asin(v) * 180) / Math.PI : Math.asin(v)),
  acos: (v, degrees) => (degrees ? (Math.acos(v) * 180) / Math.PI : Math.acos(v)),
  atan: (v, degrees) => (degrees ? (Math.atan(v) * 180) / Math.PI : Math.atan(v)),
  sqrt: (v) => Math.sqrt(v),
  abs: (v) => Math.abs(v),
  ln: (v) => Math.log(v),
  log: (v) => Math.log10(v),
  log10: (v) => Math.log10(v),
  log2: (v) => Math.log2(v),
  exp: (v) => Math.exp(v),
  floor: (v) => Math.floor(v),
  ceil: (v) => Math.ceil(v),
  round: (v) => Math.round(v),
};

function tokenizeExpression(input) {
  const source = String(input ?? '')
    .replace(/\*\*/g, '^')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/,/g, '.');
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    const numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (numberMatch) {
      tokens.push({ type: 'number', value: Number(numberMatch[0]) });
      index += numberMatch[0].length;
      continue;
    }
    const identMatch = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(source.slice(index));
    if (identMatch) {
      tokens.push({ type: 'ident', value: identMatch[0].toLowerCase() });
      index += identMatch[0].length;
      continue;
    }
    if ('+-*/^%()'.includes(char)) {
      tokens.push({ type: 'op', value: char });
      index += 1;
      continue;
    }
    throw new Error(`Caractère inattendu : « ${char} »`);
  }
  return tokens;
}

class ExpressionParser {
  constructor(tokens, options = {}) {
    this.tokens = tokens;
    this.index = 0;
    this.options = options;
  }

  peek() {
    return this.tokens[this.index] || null;
  }

  next() {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  expect(value) {
    const token = this.next();
    if (!token || token.value !== value) throw new Error(`Il manque « ${value} » dans l’expression.`);
    return token;
  }

  parse() {
    if (!this.tokens.length) throw new Error('Saisissez une expression à calculer.');
    const value = this.parseExpression();
    if (this.peek()) throw new Error(`Élément inattendu : « ${this.peek().value} ».`);
    return value;
  }

  parseExpression() {
    let value = this.parseTerm();
    while (this.peek()?.type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const operator = this.next().value;
      const right = this.parseTerm();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  parseTerm() {
    let value = this.parseUnary();
    while (true) {
      const token = this.peek();
      if (token?.type === 'op' && ['*', '/', '%'].includes(token.value)) {
        this.next();
        const right = this.parseUnary();
        if ((token.value === '/' || token.value === '%') && right === 0) {
          value = token.value === '/' ? Infinity : NaN;
        } else if (token.value === '*') {
          value *= right;
        } else if (token.value === '/') {
          value /= right;
        } else {
          value %= right;
        }
        continue;
      }
      // Multiplication implicite : 2x, 3(4+1), 2 sin(30)…
      if (token && (token.type === 'number' || token.type === 'ident' || (token.type === 'op' && token.value === '('))) {
        value *= this.parseUnary();
        continue;
      }
      break;
    }
    return value;
  }

  parseUnary() {
    const token = this.peek();
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      this.next();
      const value = this.parseUnary();
      return token.value === '-' ? -value : value;
    }
    return this.parsePower();
  }

  parsePower() {
    const base = this.parsePrimary();
    if (this.peek()?.type === 'op' && this.peek().value === '^') {
      this.next();
      return Math.pow(base, this.parseUnary());
    }
    return base;
  }

  parsePrimary() {
    const token = this.next();
    if (!token) throw new Error('Expression incomplète.');
    if (token.type === 'number') return token.value;
    if (token.type === 'op' && token.value === '(') {
      const value = this.parseExpression();
      this.expect(')');
      return value;
    }
    if (token.type === 'ident') {
      const name = token.value;
      if (this.peek()?.type === 'op' && this.peek().value === '(' && MATH_FUNCTIONS[name]) {
        this.next();
        const argument = this.parseExpression();
        this.expect(')');
        return MATH_FUNCTIONS[name](argument, Boolean(this.options.degrees));
      }
      if (name === 'x') {
        if (this.options.x === undefined || this.options.x === null) {
          throw new Error('La variable x n’est pas définie dans ce calcul.');
        }
        return Number(this.options.x);
      }
      if (Object.prototype.hasOwnProperty.call(MATH_CONSTANTS, name)) return MATH_CONSTANTS[name];
      throw new Error(`Symbole inconnu : « ${name} ».`);
    }
    throw new Error(`Expression inattendue près de « ${token.value} ».`);
  }
}

function evaluateExpression(expression, options = {}) {
  return new ExpressionParser(tokenizeExpression(expression), options).parse();
}

function cleanNumber(value) {
  if (!Number.isFinite(value)) return value;
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function mathText(value, decimals = 10) {
  if (!Number.isFinite(value)) return '—';
  return fmtFlex(cleanNumber(value), decimals);
}

function gcd(a, b) {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y) [x, y] = [y, x % y];
  return x;
}

function lcm(a, b) {
  return Math.abs(a * b) / gcd(a, b);
}

function parseNumberList(input) {
  return String(input ?? '')
    .replace(/;/g, ' ')
    .split(/\s+/)
    .flatMap((raw) => {
      const token = raw.trim().replace(/,+$/, '');
      if (!token) return [];
      if (/^-?\d+(?:[.,]\d+)?$/.test(token)) return [num(token)];
      if (/^-?\d+(?:,\d+)+$/.test(token)) return token.split(',').map((part) => num(part));
      return [num(token)];
    })
    .filter((value) => Number.isFinite(value));
}

function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds)) return '—';
  const sign = totalSeconds < 0 ? '− ' : '';
  const absolute = Math.abs(Math.round(totalSeconds));
  const hours = Math.floor(absolute / 3600);
  const minutes = Math.floor((absolute % 3600) / 60);
  const seconds = absolute % 60;
  const parts = [];
  if (hours) parts.push(`${hours} h`);
  if (minutes) parts.push(`${minutes} min`);
  if (seconds || !parts.length) parts.push(`${seconds} s`);
  return `${sign}${parts.join(' ')}`;
}

/* ============================ Calculatrice classique ===================== */

const calculatriceClassique = {
  id: 'calculatrice-classique',
  title: 'Calculatrice classique',
  category: CATEGORY,
  icon: 'Calculator',
  accent: 'blue',
  description: 'Une calculatrice simple avec clavier visuel, clavier physique et historique.',
  keywords: ['calculatrice', 'classique', 'addition', 'soustraction', 'multiplication', 'division', 'pourcentage', 'calcul', 'clavier'],
  render() {
    const keys = [
      ['C', 'clear', 'calc-key--clear'], ['CE', 'clear-entry', 'calc-key--clear'], ['←', 'back', 'calc-key--clear'], ['÷', 'op:/', 'calc-key--operator'],
      ['7', '7'], ['8', '8'], ['9', '9'], ['×', 'op:*', 'calc-key--operator'],
      ['4', '4'], ['5', '5'], ['6', '6'], ['−', 'op:-', 'calc-key--operator'],
      ['1', '1'], ['2', '2'], ['3', '3'], ['+', 'op:+', 'calc-key--operator'],
      ['%', 'percent'], ['0', '0'], [',', '.'], ['±', 'sign'],
      ['00', '00'], ['=', 'equals', 'calc-key--equals'],
    ];
    return `
      <div class="tool-grid">
        <div class="tool-form calc-pad" data-calc="pad" tabindex="0" aria-label="Clavier de la calculatrice">
          <p class="hint">Cliquez sur le clavier puis tapez au clavier physique. Entrée calcule, Échap efface.</p>
          <div class="calc-keys">
            ${keys.map(([label, key, extra = '']) => `<button type="button" class="calc-key ${extra}" data-calc-key="${key}" aria-label="${label === '←' ? 'Effacer le dernier chiffre' : label === '±' ? 'Changer le signe' : label}">${label}</button>`).join('')}
          </div>
          <div class="calc-meta">
            <span><kbd>Entrée</kbd> calculer</span>
            <span><kbd>Échap</kbd> effacer</span>
          </div>
        </div>
        <aside class="result-card calc-result" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat</span>${copyButton('classic-copy')}</div>
          <p class="calc-expression" data-calc="expression">Prêt à calculer</p>
          <div class="result-value calc-display" data-calc="display" role="status">0</div>
          <div class="breakdown" data-calc="history"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-calc="${name}"]`);
    const display = q('display');
    const expressionEl = q('expression');
    const historyEl = q('history');
    const copyBtn = root.querySelector('#classic-copy');
    let current = '0';
    let stored = null;
    let operator = null;
    let waiting = false;
    let error = false;
    let expression = '';
    let history = [];

    const symbols = { '+': '+', '-': '−', '*': '×', '/': '÷' };
    const displayCurrent = () => {
      if (error) return 'Erreur';
      return current.replace('.', ',');
    };
    const paint = () => {
      display.textContent = displayCurrent();
      expressionEl.textContent = expression || 'Prêt à calculer';
      copyBtn.disabled = error || !current;
    };
    const paintHistory = () => {
      historyEl.innerHTML = history.length
        ? `<p class="section-label">Derniers calculs</p>${breakdownRows(history.map(([label, value]) => [label, value]))}`
        : '';
    };
    const resetAll = () => {
      current = '0';
      stored = null;
      operator = null;
      waiting = false;
      error = false;
      expression = '';
      paint();
    };
    const resetEntry = () => {
      current = '0';
      error = false;
      waiting = false;
      paint();
    };
    const inputDigit = (digit) => {
      if (error || waiting) {
        current = '0';
        error = false;
        waiting = false;
      }
      if (digit === '.') {
        if (!current.includes('.')) current += '.';
      } else if (current === '0') {
        current = digit;
      } else if (current.replace('-', '').replace('.', '').length < 14) {
        current += digit;
      }
      paint();
    };
    const toggleSign = () => {
      if (error || current === '0') return;
      current = current.startsWith('-') ? current.slice(1) : `-${current}`;
      paint();
    };
    const backspace = () => {
      if (error || waiting) {
        resetEntry();
        return;
      }
      current = current.length > 1 ? current.slice(0, -1) : '0';
      if (current === '-' || current === '') current = '0';
      paint();
    };
    const percent = () => {
      if (error) return;
      current = String(cleanNumber(Number(current) / 100));
      paint();
    };
    const calculate = (a, b, op) => {
      if (op === '+') return a + b;
      if (op === '-') return a - b;
      if (op === '*') return a * b;
      if (op === '/') {
        if (b === 0) throw new Error('Division par zéro');
        return a / b;
      }
      return b;
    };
    const chooseOperator = (op) => {
      if (error) resetAll();
      if (operator && !waiting) {
        try {
          const result = calculate(stored, Number(current), operator);
          if (!Number.isFinite(result)) throw new Error('Résultat impossible');
          current = String(cleanNumber(result));
          stored = Number(current);
        } catch {
          error = true;
          current = 'Erreur';
          expression = 'Opération impossible';
          paint();
          return;
        }
      } else if (!operator) {
        stored = Number(current);
      }
      operator = op;
      waiting = true;
      expression = `${mathText(stored)} ${symbols[op]}`;
      paint();
    };
    const equals = () => {
      if (!operator || error) return;
      const left = stored;
      const right = Number(current);
      try {
        const result = calculate(left, right, operator);
        if (!Number.isFinite(result)) throw new Error('Résultat impossible');
        const label = `${mathText(left)} ${symbols[operator]} ${mathText(right)}`;
        history = [[label, mathText(result)], ...history].slice(0, 5);
        current = String(cleanNumber(result));
        expression = `${label} =`;
        stored = null;
        operator = null;
        waiting = true;
        error = false;
        paint();
        paintHistory();
      } catch {
        error = true;
        current = 'Erreur';
        expression = 'Division par zéro impossible';
        paint();
      }
    };
    const handleKey = (key) => {
      if (/^\d$/.test(key)) inputDigit(key);
      else if (key === '.' || key === ',') inputDigit('.');
      else if (key === '+' || key === '-' || key === '*' || key === '/') chooseOperator(key);
      else if (key === '=' || key === 'Enter') equals();
      else if (key === 'Backspace') backspace();
      else if (key === 'Escape' || key === 'Delete' || key === 'c' || key === 'C') resetAll();
      else if (key === '%') percent();
    };

    q('pad').addEventListener('click', (event) => {
      const button = event.target.closest('[data-calc-key]');
      if (!button) return;
      const key = button.dataset.calcKey;
      if (key.startsWith('op:')) chooseOperator(key.slice(3));
      else if (key === 'equals') equals();
      else if (key === 'clear') resetAll();
      else if (key === 'clear-entry') resetEntry();
      else if (key === 'back') backspace();
      else if (key === 'sign') toggleSign();
      else if (key === 'percent') percent();
      else if (key === '00') { inputDigit('0'); inputDigit('0'); }
      else inputDigit(key);
    });
    q('pad').addEventListener('keydown', (event) => {
      if (event.target.closest('input, textarea, select')) return;
      const handled = /^[0-9.,+\-*/=%]$/.test(event.key) || ['Enter', 'Backspace', 'Escape', 'Delete', 'c', 'C'].includes(event.key);
      if (!handled) return;
      event.preventDefault();
      handleKey(event.key);
    });
    copyBtn.addEventListener('click', () => copyText(displayCurrent(), copyBtn));
    paint();
    paintHistory();
  },
};

/* =========================== Calculatrice scientifique =================== */

const calculatriceScientifique = {
  id: 'calculatrice-scientifique',
  title: 'Calculatrice scientifique',
  category: CATEGORY,
  icon: 'SquareFunction',
  accent: 'ink',
  description: 'Calculez des expressions avec parenthèses, puissances, racines et fonctions trigonométriques.',
  keywords: ['calculatrice', 'scientifique', 'sinus', 'cosinus', 'tangente', 'logarithme', 'racine', 'puissance', 'expression', 'maths'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="sci-expr">Expression à calculer</label>
            <input class="input mono" id="sci-expr" data-sci="expr" type="text" value="sin(30) + sqrt(16)" autocomplete="off" spellcheck="false" />
            <p class="hint">Opérateurs : + − × ÷ ^ ( ). Fonctions : sin, cos, tan, asin, acos, atan, sqrt, abs, ln, log, exp, floor, ceil, round. Constantes : pi, e.</p>
          </div>
          <div class="field">
            <label for="sci-angle">Unité des angles</label>
            <div class="select-wrap">
              <select class="select" id="sci-angle" data-sci="angle">
                <option value="deg">Degrés</option>
                <option value="rad">Radians</option>
              </select>
              ${icon('ChevronDown')}
            </div>
          </div>
          <div class="field">
            <span class="field-label">Exemples</span>
            <div class="pill-group" role="group" aria-label="Exemples de calculs">
              <button type="button" class="pill" data-sci-example="sin(30) + sqrt(16)">sin(30) + √16</button>
              <button type="button" class="pill" data-sci-example="2^10">2^10</button>
              <button type="button" class="pill" data-sci-example="ln(e)">ln(e)</button>
              <button type="button" class="pill" data-sci-example="(3 + 4) * 5">(3 + 4) × 5</button>
            </div>
          </div>
          <button type="button" class="btn btn--ink btn--block" data-sci="calculate">${icon('Play')}<span>Calculer</span></button>
          <div class="note">${icon('Info')}<p>Le calcul est fait dans votre navigateur. <code>log</code> est en base 10, <code>ln</code> en base e. La variable x n’est pas disponible ici.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Résultat</span>${copyButton('sci-copy')}</div>
          <div class="result-value" data-sci="result">4,5</div>
          <p class="result-sub" data-sci="sub">sin(30) + sqrt(16)</p>
          <div class="breakdown" data-sci="history"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-sci="${name}"]`);
    const exprInput = q('expr');
    const angleSelect = q('angle');
    const resultEl = q('result');
    const subEl = q('sub');
    const historyEl = q('history');
    const copyBtn = root.querySelector('#sci-copy');
    let copyValue = '';
    let history = [];

    function renderHistory() {
      historyEl.innerHTML = history.length
        ? `<p class="section-label">Derniers calculs</p>${breakdownRows(history.map(([label, value]) => [label, value]))}`
        : '';
    }

    function evaluate({ record = false } = {}) {
      const expression = exprInput.value.trim();
      if (!expression) {
        resultEl.textContent = '—';
        subEl.textContent = 'Saisissez une expression.';
        subEl.classList.remove('is-error');
        copyBtn.disabled = true;
        return;
      }
      try {
        const value = evaluateExpression(expression, { degrees: angleSelect.value === 'deg' });
        if (!Number.isFinite(value)) throw new Error('Résultat non défini : vérifiez le domaine de la fonction ou une division par zéro.');
        const text = mathText(value);
        resultEl.textContent = text;
        subEl.textContent = `${expression} = ${text}`;
        subEl.classList.remove('is-error');
        copyValue = `${expression} = ${text}`;
        copyBtn.disabled = false;
        if (record) {
          history = [[expression, text], ...history].slice(0, 5);
          renderHistory();
        }
      } catch (error) {
        resultEl.textContent = '—';
        subEl.textContent = error.message || 'Expression invalide.';
        subEl.classList.add('is-error');
        copyBtn.disabled = true;
      }
    }

    const schedule = debounce(() => evaluate(), 120);
    exprInput.addEventListener('input', schedule);
    angleSelect.addEventListener('change', () => evaluate());
    exprInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        evaluate({ record: true });
      }
    });
    q('calculate').addEventListener('click', () => evaluate({ record: true }));
    root.querySelectorAll('[data-sci-example]').forEach((btn) => {
      btn.addEventListener('click', () => {
        exprInput.value = btn.dataset.sciExample;
        evaluate({ record: true });
        exprInput.focus();
      });
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    evaluate();
    renderHistory();
  },
};

/* ============================== Graphique =============================== */

function niceStep(range, target = 8) {
  const raw = range / target;
  const exponent = Math.floor(Math.log10(raw));
  const fraction = raw / 10 ** exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

function tickLabel(value) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
}

const calculatriceGraphique = {
  id: 'calculatrice-graphique',
  title: 'Calculatrice graphique',
  category: CATEGORY,
  icon: 'ChartSpline',
  accent: 'blue',
  description: 'Tracez une fonction y = f(x) et explorez la courbe sur la plage de votre choix.',
  keywords: ['graphique', 'courbe', 'fonction', 'tracer', 'graph', 'sinus', 'parabole', 'maths', 'visualiser'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="graph-expr">Fonction f(x)</label>
            <input class="input mono" id="graph-expr" data-graph="expr" type="text" value="sin(x)" autocomplete="off" spellcheck="false" />
            <p class="hint">Exemples : sin(x), x^2/4 - 2, 1/x, sqrt(abs(x)).</p>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="graph-xmin">x minimum</label>
              <input class="input" id="graph-xmin" data-graph="xmin" type="number" value="-10" step="any" />
            </div>
            <div class="field">
              <label for="graph-xmax">x maximum</label>
              <input class="input" id="graph-xmax" data-graph="xmax" type="number" value="10" step="any" />
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="graph-ymin">y minimum</label>
              <input class="input" id="graph-ymin" data-graph="ymin" type="number" value="-5" step="any" disabled />
            </div>
            <div class="field">
              <label for="graph-ymax">y maximum</label>
              <input class="input" id="graph-ymax" data-graph="ymax" type="number" value="5" step="any" disabled />
            </div>
          </div>
          <label class="check">
            <input type="checkbox" id="graph-auto-y" data-graph="autoy" checked />
            <span class="check__box">${icon('Check')}</span>
            <span class="check__label">Ajuster automatiquement l’axe Y</span>
          </label>
          <div class="field">
            <span class="field-label">Fenêtres rapides</span>
            <div class="pill-group" role="group" aria-label="Fenêtres de graphique">
              <button type="button" class="pill" data-graph-range="-10,10">−10 à 10</button>
              <button type="button" class="pill" data-graph-range="-6.283,6.283">−2π à 2π</button>
              <button type="button" class="pill" data-graph-range="-2,2">Zoom −2 à 2</button>
            </div>
          </div>
          <div class="note">${icon('Info')}<p>La courbe est calculée point par point dans votre navigateur. Les valeurs non définies sont ignorées.</p></div>
        </div>
        <aside class="result-card graph-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Courbe</span>${copyButton('graph-copy')}</div>
          <canvas class="graph-canvas" data-graph="canvas" width="720" height="420" role="img" aria-label="Graphique de la fonction"></canvas>
          <p class="result-sub" data-graph="status"></p>
          <div class="breakdown" data-graph="rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-graph="${name}"]`);
    const canvas = q('canvas');
    const ctx = canvas.getContext('2d');
    const exprInput = q('expr');
    const xminInput = q('xmin');
    const xmaxInput = q('xmax');
    const yminInput = q('ymin');
    const ymaxInput = q('ymax');
    const autoY = q('autoy');
    const status = q('status');
    const rows = q('rows');
    const copyBtn = root.querySelector('#graph-copy');
    let copyValue = '';

    function setAutoY() {
      yminInput.disabled = autoY.checked;
      ymaxInput.disabled = autoY.checked;
    }

    function draw() {
      const width = canvas.width;
      const height = canvas.height;
      const pad = 38;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      const xmin = num(xminInput.value);
      const xmax = num(xmaxInput.value);
      const expression = exprInput.value.trim();
      if (!Number.isFinite(xmin) || !Number.isFinite(xmax) || xmin >= xmax) {
        status.textContent = 'La borne x minimum doit être inférieure à la borne x maximum.';
        status.classList.add('is-error');
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      if (!expression) {
        status.textContent = 'Saisissez une fonction de x.';
        status.classList.add('is-error');
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      const samples = [];
      let syntaxError = null;
      for (let px = 0; px <= width - pad * 2; px += 1) {
        const x = xmin + (px / (width - pad * 2)) * (xmax - xmin);
        try {
          const y = evaluateExpression(expression, { x });
          if (Number.isFinite(y)) samples.push({ x, y, px });
        } catch (error) {
          syntaxError = error;
          break;
        }
      }
      if (syntaxError) {
        status.textContent = syntaxError.message || 'Fonction invalide.';
        status.classList.add('is-error');
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      if (!samples.length) {
        status.textContent = 'Aucune valeur réelle à tracer sur cette plage.';
        status.classList.add('is-error');
        rows.innerHTML = '';
        copyBtn.disabled = true;
        return;
      }
      let ymin;
      let ymax;
      if (autoY.checked) {
        const values = samples.map((sample) => sample.y);
        ymin = Math.min(...values);
        ymax = Math.max(...values);
        if (ymin === ymax) {
          ymin -= 1;
          ymax += 1;
        }
        const padding = (ymax - ymin) * 0.12;
        ymin -= padding;
        ymax += padding;
      } else {
        ymin = num(yminInput.value);
        ymax = num(ymaxInput.value);
        if (!Number.isFinite(ymin) || !Number.isFinite(ymax) || ymin >= ymax) {
          status.textContent = 'La borne y minimum doit être inférieure à la borne y maximum.';
          status.classList.add('is-error');
          rows.innerHTML = '';
          copyBtn.disabled = true;
          return;
        }
      }
      const plotW = width - pad * 2;
      const plotH = height - pad * 2;
      const mapX = (x) => pad + ((x - xmin) / (xmax - xmin)) * plotW;
      const mapY = (y) => pad + plotH - ((y - ymin) / (ymax - ymin)) * plotH;
      const xStep = niceStep(xmax - xmin);
      const yStep = niceStep(ymax - ymin);
      ctx.font = '11px "DM Sans", system-ui, sans-serif';
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#e8e4da';
      ctx.fillStyle = '#6b665e';
      for (let x = Math.ceil(xmin / xStep) * xStep; x <= xmax + xStep * 0.01; x += xStep) {
        const px = mapX(x);
        ctx.beginPath();
        ctx.moveTo(px, pad);
        ctx.lineTo(px, height - pad);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillText(tickLabel(x), px, height - pad + 16);
      }
      for (let y = Math.ceil(ymin / yStep) * yStep; y <= ymax + yStep * 0.01; y += yStep) {
        const py = mapY(y);
        ctx.beginPath();
        ctx.moveTo(pad, py);
        ctx.lineTo(width - pad, py);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(tickLabel(y), pad - 8, py + 4);
      }
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      if (xmin <= 0 && xmax >= 0) {
        const axisX = mapX(0);
        ctx.beginPath();
        ctx.moveTo(axisX, pad);
        ctx.lineTo(axisX, height - pad);
        ctx.stroke();
      }
      if (ymin <= 0 && ymax >= 0) {
        const axisY = mapY(0);
        ctx.beginPath();
        ctx.moveTo(pad, axisY);
        ctx.lineTo(width - pad, axisY);
        ctx.stroke();
      }
      ctx.strokeStyle = '#2857f5';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let started = false;
      let previousY = null;
      for (const sample of samples) {
        const px = pad + sample.px;
        const py = mapY(sample.y);
        if (py < pad - plotH || py > height - pad + plotH || (previousY !== null && Math.abs(sample.y - previousY) > (ymax - ymin) * 6)) {
          started = false;
        }
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
        previousY = sample.y;
      }
      ctx.stroke();
      status.textContent = `y = ${expression} · x de ${tickLabel(xmin)} à ${tickLabel(xmax)}`;
      status.classList.remove('is-error');
      rows.innerHTML = breakdownRows([
        ['Fonction', `y = ${escapeHtml(expression)}`],
        ['Fenêtre X', `${tickLabel(xmin)} → ${tickLabel(xmax)}`],
        ['Fenêtre Y', `${tickLabel(ymin)} → ${tickLabel(ymax)}`],
        ['Points tracés', `${samples.length}`, true],
      ]);
      canvas.setAttribute('aria-label', `Graphique de y = ${expression} entre ${tickLabel(xmin)} et ${tickLabel(xmax)}`);
      copyValue = `y = ${expression} sur [${tickLabel(xmin)} ; ${tickLabel(xmax)}]`;
      copyBtn.disabled = false;
    }

    const schedule = debounce(draw, 100);
    [exprInput, xminInput, xmaxInput, yminInput, ymaxInput].forEach((input) => input.addEventListener('input', schedule));
    autoY.addEventListener('change', () => {
      setAutoY();
      draw();
    });
    root.querySelectorAll('[data-graph-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [min, max] = btn.dataset.graphRange.split(',');
        xminInput.value = min;
        xmaxInput.value = max;
        draw();
      });
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    setAutoY();
    draw();
  },
};

/* ================================ Fractions ============================== */

function fractionText(numerator, denominator) {
  if (denominator === 1) return String(numerator);
  return `${numerator}/${denominator}`;
}

function mixedFraction(numerator, denominator) {
  if (numerator === 0) return '0';
  const sign = numerator < 0 ? '−' : '';
  const absolute = Math.abs(numerator);
  const whole = Math.floor(absolute / denominator);
  const rest = absolute % denominator;
  if (!whole) return `${sign}${rest}/${denominator}`;
  if (!rest) return `${sign}${whole}`;
  return `${sign}${whole} ${rest}/${denominator}`;
}

const fractions = calcTool({
  id: 'fractions',
  title: 'Calculatrice de fractions',
  category: CATEGORY,
  icon: 'ChartPie',
  accent: 'red',
  description: 'Additionnez, soustrayez, multipliez ou divisez des fractions, puis simplifiez le résultat.',
  keywords: ['fractions', 'fraction', 'numérateur', 'denominateur', 'dénominateur', 'simplifier', 'addition', 'soustraction', 'multiplication', 'division'],
  fields: [
    { id: 'n1', label: 'Numérateur 1', type: 'number', default: 1, step: 1 },
    { id: 'd1', label: 'Dénominateur 1', type: 'number', default: 2, step: 1 },
    { id: 'op', label: 'Opération', type: 'select', default: '+', options: [{ value: '+', label: 'Addition (+)' }, { value: '-', label: 'Soustraction (−)' }, { value: '*', label: 'Multiplication (×)' }, { value: '/', label: 'Division (÷)' }] },
    { id: 'n2', label: 'Numérateur 2', type: 'number', default: 1, step: 1 },
    { id: 'd2', label: 'Dénominateur 2', type: 'number', default: 3, step: 1 },
  ],
  compute(v) {
    if (![v.n1, v.d1, v.n2, v.d2].every(Number.isInteger) || v.d1 === 0 || v.d2 === 0) return null;
    let numerator;
    let denominator;
    if (v.op === '+') {
      numerator = v.n1 * v.d2 + v.n2 * v.d1;
      denominator = v.d1 * v.d2;
    } else if (v.op === '-') {
      numerator = v.n1 * v.d2 - v.n2 * v.d1;
      denominator = v.d1 * v.d2;
    } else if (v.op === '*') {
      numerator = v.n1 * v.n2;
      denominator = v.d1 * v.d2;
    } else {
      if (v.n2 === 0) return { value: '—', sub: 'Impossible de diviser par une fraction nulle.', rows: [] };
      numerator = v.n1 * v.d2;
      denominator = v.d1 * v.n2;
    }
    if (denominator < 0) {
      numerator *= -1;
      denominator *= -1;
    }
    const divisor = gcd(numerator, denominator);
    const simpleN = numerator / divisor;
    const simpleD = denominator / divisor;
    const decimal = simpleN / simpleD;
    const operation = `${fractionText(v.n1, v.d1)} ${v.op === '*' ? '×' : v.op === '/' ? '÷' : v.op === '-' ? '−' : '+'} ${fractionText(v.n2, v.d2)}`;
    return {
      label: 'Résultat simplifié',
      value: fractionText(simpleN, simpleD),
      sub: `${operation} = ${fractionText(simpleN, simpleD)}`,
      rows: [
        ['Opération', operation],
        ['Avant simplification', fractionText(numerator, denominator)],
        ['Fraction simplifiée', fractionText(simpleN, simpleD), true],
        ['Nombre mixte', mixedFraction(simpleN, simpleD)],
        ['Valeur décimale', mathText(decimal, 8)],
      ],
      copy: `${operation} = ${fractionText(simpleN, simpleD)} (${mathText(decimal, 8)})`,
    };
  },
  note: 'Les dénominateurs ne doivent pas être nuls. Le résultat est automatiquement réduit avec le PGCD.',
});

/* ============================== Moyennes ================================= */

const moyenne = textTool({
  id: 'moyenne',
  title: 'Calculatrice de moyenne',
  category: CATEGORY,
  icon: 'ChartColumn',
  accent: 'blue',
  description: 'Collez une liste de nombres pour obtenir la moyenne, la médiane et l’étendue.',
  keywords: ['moyenne', 'médiane', 'mediane', 'minimum', 'maximum', 'somme', 'nombres', 'statistiques', 'calcul'],
  inputLabel: 'Vos nombres',
  placeholder: 'Ex. : 12, 15, 9, 18, 14',
  defaultValue: '12, 15, 9, 18, 14',
  rows: 4,
  outputLabel: 'Votre série en chiffres',
  run(input) {
    const values = parseNumberList(input);
    if (!values.length) throw new Error('Ajoutez au moins un nombre (séparé par une virgule, un espace ou un retour à la ligne).');
    const sorted = [...values].sort((a, b) => a - b);
    const sum = values.reduce((total, value) => total + value, 0);
    const average = sum / values.length;
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    return [
      `Nombre de valeurs : ${values.length}`,
      `Somme : ${mathText(sum)}`,
      `Moyenne : ${mathText(average)}`,
      `Médiane : ${mathText(median)}`,
      `Minimum : ${mathText(sorted[0])}`,
      `Maximum : ${mathText(sorted[sorted.length - 1])}`,
      `Étendue : ${mathText(sorted[sorted.length - 1] - sorted[0])}`,
    ].join('\n');
  },
  note: 'La moyenne est la somme divisée par le nombre de valeurs. La médiane coupe la série en deux.',
});

const moyennePonderee = textTool({
  id: 'moyenne-ponderee',
  title: 'Moyenne pondérée',
  category: CATEGORY,
  icon: 'Scale',
  accent: 'yellow',
  description: 'Calculez une moyenne avec des coefficients, comme un bulletin scolaire.',
  keywords: ['moyenne pondérée', 'moyenne ponderee', 'coefficients', 'notes', 'bulletin', 'scolaire', 'matières', 'matieres', 'calcul'],
  inputLabel: 'Notes et coefficients',
  placeholder: 'Ex. : Mathématiques : 15 (coeff 4)',
  defaultValue: 'Mathématiques : 15 (coeff 4)\nFrançais : 12 (coeff 3)\nHistoire : 14 (coeff 2)',
  rows: 5,
  outputLabel: 'Moyenne pondérée',
  run(input) {
    const lines = String(input ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) throw new Error('Ajoutez au moins une ligne avec une note et un coefficient.');
    const entries = [];
    const ignored = [];
    for (const line of lines) {
      const coefficientMatch = /coeff(?:icient)?\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(line) || /[x*]\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(line);
      const numbers = line.match(/-?\d+(?:[.,]\d+)?/g) || [];
      let note;
      let coefficient;
      if (coefficientMatch) {
        coefficient = num(coefficientMatch[1]);
        note = num(numbers[0]);
      } else if (numbers.length >= 2) {
        note = num(numbers[0]);
        coefficient = num(numbers[numbers.length - 1]);
      }
      if (!Number.isFinite(note) || !Number.isFinite(coefficient) || coefficient <= 0) {
        ignored.push(line);
        continue;
      }
      entries.push({ line, note, coefficient });
    }
    if (!entries.length) throw new Error('Aucune ligne valide. Utilisez par exemple « Maths : 15 (coeff 4) ».');
    const totalCoefficients = entries.reduce((sum, entry) => sum + entry.coefficient, 0);
    const weighted = entries.reduce((sum, entry) => sum + entry.note * entry.coefficient, 0) / totalCoefficients;
    const details = entries.map((entry) => `${entry.line} → ${mathText(entry.note)} × ${mathText(entry.coefficient)}`).join('\n');
    return {
      output: `Moyenne pondérée : ${mathText(weighted)} / 20\nTotal des coefficients : ${mathText(totalCoefficients)}\n\n${details}`,
      note: ignored.length ? `${ignored.length} ligne(s) ignorée(s) : utilisez un format comme « Maths : 15 (coeff 4) ».` : '',
    };
  },
  note: 'Chaque ligne doit contenir une note et un coefficient. Les notes sont supposées sur 20.',
});

/* ============================ Proportionnalité =========================== */

const regleDeTrois = calcTool({
  id: 'regle-de-trois',
  title: 'Règle de trois',
  category: CATEGORY,
  icon: 'ArrowLeftRight',
  accent: 'blue',
  description: 'Trouvez la quatrième valeur d’une proportion en un clin d’œil.',
  keywords: ['règle de trois', 'regle de trois', 'proportion', 'proportionnalité', 'produit en croix', 'quatrième proportionnelle', 'calcul'],
  fields: [
    { id: 'a', label: 'a', type: 'number', default: 4, step: 'any' },
    { id: 'b', label: 'b', type: 'number', default: 10, step: 'any' },
    { id: 'c', label: 'c', type: 'number', default: 6, step: 'any' },
  ],
  compute(v) {
    if (![v.a, v.b, v.c].every(Number.isFinite) || v.a === 0) return null;
    const result = (v.b * v.c) / v.a;
    return {
      label: 'Valeur manquante',
      value: mathText(result),
      sub: `Si ${mathText(v.a)} correspond à ${mathText(v.b)}, alors ${mathText(v.c)} correspond à ${mathText(result)}.`,
      rows: [
        ['Produit en croix', `${mathText(v.b)} × ${mathText(v.c)}`],
        ['Division par a', `÷ ${mathText(v.a)}`],
        ['Résultat', mathText(result), true],
      ],
      copy: `Règle de trois : ${mathText(v.a)} → ${mathText(v.b)} ; ${mathText(v.c)} → ${mathText(result)}.`,
    };
  },
  note: 'La règle de trois s’applique aux grandeurs proportionnelles. « a » ne doit pas être nul.',
});

const proportionnalite = calcTool({
  id: 'proportionnalite',
  title: 'Proportionnalité',
  category: CATEGORY,
  icon: 'ChartLine',
  accent: 'yellow',
  description: 'Retrouvez une valeur manquante dans un tableau de proportionnalité.',
  keywords: ['proportionnalité', 'proportionnalite', 'tableau', 'coefficient', 'valeur manquante', 'proportion', 'calcul'],
  fields: [
    { id: 'missing', label: 'Valeur à trouver', type: 'select', default: 'y2', options: [{ value: 'y2', label: 'y₂ (associée à x₂)' }, { value: 'x2', label: 'x₂ (associée à y₂)' }, { value: 'y1', label: 'y₁ (associée à x₁)' }, { value: 'x1', label: 'x₁ (associée à y₁)' }] },
    { id: 'x1', label: 'x₁', type: 'number', default: 4, step: 'any' },
    { id: 'y1', label: 'y₁', type: 'number', default: 6, step: 'any' },
    { id: 'x2', label: 'x₂', type: 'number', default: 10, step: 'any' },
    { id: 'y2', label: 'y₂', type: 'number', default: 15, step: 'any' },
  ],
  compute(v) {
    if (![v.x1, v.y1, v.x2, v.y2].every(Number.isFinite)) return null;
    let coefficient;
    let result;
    let label;
    if (v.missing === 'y2') {
      if (v.x1 === 0) return null;
      coefficient = v.y1 / v.x1;
      result = coefficient * v.x2;
      label = 'y₂';
    } else if (v.missing === 'x2') {
      if (v.x1 === 0) return null;
      coefficient = v.y1 / v.x1;
      if (coefficient === 0) return null;
      result = v.y2 / coefficient;
      label = 'x₂';
    } else if (v.missing === 'y1') {
      if (v.x2 === 0) return null;
      coefficient = v.y2 / v.x2;
      result = coefficient * v.x1;
      label = 'y₁';
    } else {
      if (v.x2 === 0 || v.y2 === 0) return null;
      coefficient = v.y2 / v.x2;
      result = v.y1 / coefficient;
      label = 'x₁';
    }
    if (!Number.isFinite(result)) return null;
    return {
      label: 'Valeur manquante',
      value: `${label} = ${mathText(result)}`,
      sub: `Coefficient de proportionnalité : ${mathText(coefficient)}`,
      rows: [
        ['Coefficient k', mathText(coefficient)],
        ['Relation', `y = ${mathText(coefficient)} × x`],
        ['Valeur trouvée', `${label} = ${mathText(result)}`, true],
      ],
      copy: `Proportionnalité : coefficient ${mathText(coefficient)}, ${label} = ${mathText(result)}.`,
    };
  },
  note: 'Le coefficient est le quotient y ÷ x. Les valeurs doivent rester proportionnelles.',
});

/* ============================== Puissances & racines ===================== */

const puissances = calcTool({
  id: 'puissances',
  title: 'Puissances',
  category: CATEGORY,
  icon: 'SquareFunction',
  accent: 'blue',
  description: 'Calculez une puissance et voyez le carré, le cube et l’inverse.',
  keywords: ['puissance', 'exposant', 'carré', 'carre', 'cube', 'inverse', 'maths', 'calcul'],
  fields: [
    { id: 'base', label: 'Base', type: 'number', default: 2, step: 'any' },
    { id: 'exponent', label: 'Exposant', type: 'number', default: 10, step: 'any' },
  ],
  compute(v) {
    if (![v.base, v.exponent].every(Number.isFinite)) return null;
    const result = Math.pow(v.base, v.exponent);
    if (!Number.isFinite(result)) {
      return { value: '—', sub: 'Résultat trop grand ou non réel. Essayez des valeurs plus petites.', rows: [] };
    }
    return {
      label: 'Résultat',
      value: mathText(result),
      sub: `${mathText(v.base)} exposant ${mathText(v.exponent)}`,
      rows: [
        ['Carré', mathText(Math.pow(v.base, 2))],
        ['Cube', mathText(Math.pow(v.base, 3))],
        ['Inverse', result !== 0 ? mathText(1 / result) : '—'],
        ['Résultat', mathText(result), true],
      ],
      copy: `${mathText(v.base)}^${mathText(v.exponent)} = ${mathText(result)}`,
    };
  },
  note: 'Un exposant négatif donne l’inverse de la puissance. Une base négative avec un exposant fractionnaire peut ne pas avoir de résultat réel.',
});

const racines = calcTool({
  id: 'racines',
  title: 'Racines',
  category: CATEGORY,
  icon: 'Radical',
  accent: 'red',
  description: 'Calculez une racine carrée, cubique ou n-ième.',
  keywords: ['racine', 'racine carrée', 'racine cubique', 'racine n-ième', 'radical', 'maths', 'calcul'],
  fields: [
    { id: 'value', label: 'Nombre', type: 'number', default: 2, step: 'any' },
    { id: 'type', label: 'Type de racine', type: 'select', default: '2', options: [{ value: '2', label: 'Racine carrée (√)' }, { value: '3', label: 'Racine cubique (∛)' }, { value: 'n', label: 'Racine n-ième' }] },
    { id: 'degree', label: 'Degré n (si n-ième)', type: 'number', default: 4, min: 2, max: 100, step: 1 },
  ],
  compute(v) {
    if (![v.value, v.degree].every(Number.isFinite)) return null;
    const degree = v.type === 'n' ? Math.trunc(v.degree) : Number(v.type);
    if (!Number.isInteger(degree) || degree < 2) return null;
    if (v.value < 0 && degree % 2 === 0) {
      return { value: '—', sub: 'Une racine d’indice pair d’un nombre négatif n’est pas un nombre réel.', rows: [] };
    }
    const result = v.value < 0 ? -Math.pow(Math.abs(v.value), 1 / degree) : Math.pow(v.value, 1 / degree);
    const clean = cleanNumber(result);
    return {
      label: 'Racine',
      value: mathText(clean),
      sub: `Racine ${degree === 2 ? 'carrée' : degree === 3 ? 'cubique' : `${degree}-ième`} de ${mathText(v.value)}`,
      rows: [
        ['Nombre', mathText(v.value)],
        ['Indice', String(degree)],
        ['Racine', mathText(clean), true],
        ['Vérification', mathText(Math.pow(clean, degree))],
      ],
      copy: `Racine ${degree}-ième de ${mathText(v.value)} = ${mathText(clean)}`,
    };
  },
  note: 'La racine carrée d’un nombre négatif n’est pas réelle. Les racines d’indice impair acceptent les nombres négatifs.',
});

/* ================================ Équations ============================== */

const equations = calcTool({
  id: 'equations',
  title: 'Résoudre une équation',
  category: CATEGORY,
  icon: 'SquareFunction',
  accent: 'ink',
  description: 'Résolvez une équation du premier ou du second degré, avec le détail du calcul.',
  keywords: ['équation', 'equation', 'premier degré', 'second degré', 'discriminant', 'racines', 'inconnue', 'algèbre', 'maths'],
  fields: [
    { id: 'type', label: 'Type d’équation', type: 'select', default: 'deg2', options: [{ value: 'deg1', label: 'Premier degré : ax + b = c' }, { value: 'deg2', label: 'Second degré : ax² + bx + c = 0' }] },
    { id: 'a', label: 'a', type: 'number', default: 1, step: 'any' },
    { id: 'b', label: 'b', type: 'number', default: -3, step: 'any' },
    { id: 'c', label: 'c', type: 'number', default: 2, step: 'any' },
  ],
  compute(v) {
    if (![v.a, v.b, v.c].every(Number.isFinite)) return null;
    if (v.type === 'deg1') {
      if (v.a === 0) {
        return {
          label: 'Solution',
          value: v.b === v.c ? 'Toutes les valeurs' : 'Aucune solution',
          sub: v.b === v.c ? 'L’égalité est toujours vraie.' : 'L’égalité n’est jamais vraie.',
          rows: [['Équation', `${mathText(v.a)}x + ${mathText(v.b)} = ${mathText(v.c)}`]],
        };
      }
      const x = (v.c - v.b) / v.a;
      return {
        label: 'Solution',
        value: `x = ${mathText(x)}`,
        sub: `${mathText(v.a)}x + ${mathText(v.b)} = ${mathText(v.c)}`,
        rows: [
          ['Équation', `${mathText(v.a)}x + ${mathText(v.b)} = ${mathText(v.c)}`],
          ['On isole x', `x = (${mathText(v.c)} − ${mathText(v.b)}) ÷ ${mathText(v.a)}`],
          ['Solution', `x = ${mathText(x)}`, true],
        ],
        copy: `Solution de ${mathText(v.a)}x + ${mathText(v.b)} = ${mathText(v.c)} : x = ${mathText(x)}.`,
      };
    }
    if (v.a === 0) {
      if (v.b === 0) {
        return { value: v.c === 0 ? 'Toutes les valeurs' : 'Aucune solution', sub: 'Le coefficient a est nul : l’équation n’est pas du second degré.', rows: [] };
      }
      const x = -v.c / v.b;
      return { label: 'Solution', value: `x = ${mathText(x)}`, sub: 'a = 0 : l’équation devient du premier degré.', rows: [['Solution', `x = ${mathText(x)}`, true]] };
    }
    const discriminant = v.b * v.b - 4 * v.a * v.c;
    const equation = `${mathText(v.a)}x² + ${mathText(v.b)}x + ${mathText(v.c)} = 0`;
    if (discriminant > 0) {
      const root = Math.sqrt(discriminant);
      const x1 = (-v.b - root) / (2 * v.a);
      const x2 = (-v.b + root) / (2 * v.a);
      return {
        label: 'Deux solutions réelles',
        value: `x₁ = ${mathText(x1)} · x₂ = ${mathText(x2)}`,
        sub: `Discriminant Δ = ${mathText(discriminant)} > 0`,
        rows: [
          ['Équation', equation],
          ['Discriminant Δ', mathText(discriminant)],
          ['x₁', mathText(x1)],
          ['x₂', mathText(x2), true],
        ],
        copy: `Solutions de ${equation} : x₁ = ${mathText(x1)}, x₂ = ${mathText(x2)}.`,
      };
    }
    if (discriminant === 0) {
      const x = -v.b / (2 * v.a);
      return {
        label: 'Une solution double',
        value: `x = ${mathText(x)}`,
        sub: 'Discriminant Δ = 0',
        rows: [['Équation', equation], ['Discriminant Δ', '0'], ['Solution double', `x = ${mathText(x)}`, true]],
        copy: `Solution double de ${equation} : x = ${mathText(x)}.`,
      };
    }
    const real = -v.b / (2 * v.a);
    const imaginary = Math.sqrt(-discriminant) / (2 * v.a);
    return {
      label: 'Deux solutions complexes',
      value: `${mathText(real)} ± ${mathText(Math.abs(imaginary))}i`,
      sub: `Discriminant Δ = ${mathText(discriminant)} < 0`,
      rows: [
        ['Équation', equation],
        ['Discriminant Δ', mathText(discriminant)],
        ['Partie réelle', mathText(real)],
        ['Partie imaginaire', `${mathText(Math.abs(imaginary))}i`, true],
      ],
      copy: `Solutions complexes de ${equation} : ${mathText(real)} ± ${mathText(Math.abs(imaginary))}i.`,
    };
  },
  note: 'Pour le second degré, Δ = b² − 4ac. Les solutions complexes sont affichées lorsque Δ est négatif.',
});

/* ================================ PGCD / PPCM ============================ */

const pgcdPpcm = calcTool({
  id: 'pgcd-ppcm',
  title: 'PGCD et PPCM',
  category: CATEGORY,
  icon: 'Grid3x3',
  accent: 'blue',
  description: 'Trouvez le plus grand commun diviseur et le plus petit commun multiple de deux entiers.',
  keywords: ['pgcd', 'ppcm', 'plus grand commun diviseur', 'plus petit commun multiple', 'diviseur', 'multiple', 'nombres', 'maths'],
  fields: [
    { id: 'a', label: 'Premier entier', type: 'number', default: 48, min: 0, step: 1 },
    { id: 'b', label: 'Second entier', type: 'number', default: 18, min: 0, step: 1 },
  ],
  compute(v) {
    if (!Number.isInteger(v.a) || !Number.isInteger(v.b) || v.a < 0 || v.b < 0) return null;
    if (v.a === 0 && v.b === 0) return { value: '—', sub: 'Le PGCD de 0 et 0 n’est pas défini.', rows: [] };
    const pgcd = gcd(v.a, v.b);
    const ppcm = v.a === 0 || v.b === 0 ? 0 : lcm(v.a, v.b);
    return {
      label: 'PGCD',
      value: mathText(pgcd),
      sub: `PPCM : ${mathText(ppcm)}`,
      rows: [
        ['PGCD', mathText(pgcd)],
        ['PPCM', mathText(ppcm), true],
        ['Produit a × b', mathText(v.a * v.b)],
        ['Vérification', `PGCD × PPCM = ${mathText(pgcd * ppcm)}`],
      ],
      copy: `PGCD(${v.a}, ${v.b}) = ${pgcd} ; PPCM(${v.a}, ${v.b}) = ${ppcm}.`,
    };
  },
  note: 'Le PGCD et le PPCM se calculent sur des entiers positifs. Le PPCM de 0 et d’un autre nombre vaut 0.',
});

/* ============================== Géométrie =============================== */

const UNIT_SYMBOLS = { m: 'm', cm: 'cm', mm: 'mm', km: 'km', dm: 'dm' };

const surface = calcTool({
  id: 'surface',
  title: 'Calcul de surface',
  category: CATEGORY,
  icon: 'Shapes',
  accent: 'yellow',
  description: 'Calculez l’aire d’un rectangle, d’un triangle, d’un disque ou d’un trapèze.',
  keywords: ['surface', 'aire', 'rectangle', 'carré', 'carre', 'triangle', 'disque', 'trapèze', 'trapeze', 'géométrie', 'm2'],
  fields: [
    { id: 'shape', label: 'Figure', type: 'select', default: 'rectangle', options: [{ value: 'rectangle', label: 'Rectangle' }, { value: 'carre', label: 'Carré' }, { value: 'triangle', label: 'Triangle' }, { value: 'disque', label: 'Disque' }, { value: 'trapeze', label: 'Trapèze' }] },
    { id: 'a', label: 'Dimension A (longueur, côté, base ou rayon)', type: 'number', default: 10, min: 0, step: 'any' },
    { id: 'b', label: 'Dimension B (largeur ou petite base)', type: 'number', default: 5, min: 0, step: 'any' },
    { id: 'h', label: 'Hauteur (triangle ou trapèze)', type: 'number', default: 4, min: 0, step: 'any' },
    { id: 'unit', label: 'Unité', type: 'select', default: 'm', options: ['m', 'cm', 'mm', 'km'] },
  ],
  compute(v) {
    if (![v.a, v.b, v.h].every(Number.isFinite) || v.a < 0 || v.b < 0 || v.h < 0) return null;
    let area;
    let formula;
    if (v.shape === 'rectangle') { area = v.a * v.b; formula = 'Longueur × largeur'; }
    else if (v.shape === 'carre') { area = v.a * v.a; formula = 'Côté × côté'; }
    else if (v.shape === 'triangle') { area = (v.a * v.h) / 2; formula = 'Base × hauteur ÷ 2'; }
    else if (v.shape === 'disque') { area = Math.PI * v.a * v.a; formula = 'π × rayon²'; }
    else { area = ((v.a + v.b) * v.h) / 2; formula = '(Grande base + petite base) × hauteur ÷ 2'; }
    const unit = UNIT_SYMBOLS[v.unit] || v.unit;
    return {
      label: 'Surface',
      value: `${mathText(area)} ${unit}²`,
      sub: formula,
      rows: [
        ['Figure', v.shape === 'carre' ? 'Carré' : v.shape === 'trapeze' ? 'Trapèze' : v.shape === 'disque' ? 'Disque' : v.shape === 'triangle' ? 'Triangle' : 'Rectangle'],
        ['Formule', formula],
        ['Surface', `${mathText(area)} ${unit}²`, true],
      ],
      copy: `Surface : ${mathText(area)} ${unit}² (${formula}).`,
    };
  },
  note: 'Les dimensions doivent être dans la même unité. Pour un disque, la dimension A est le rayon.',
});

const volume = calcTool({
  id: 'volume',
  title: 'Calcul de volume',
  category: CATEGORY,
  icon: 'Box',
  accent: 'blue',
  description: 'Calculez le volume d’un pavé, d’un cylindre, d’une sphère ou d’une pyramide.',
  keywords: ['volume', 'pavé', 'pave', 'cube', 'cylindre', 'cône', 'cone', 'sphère', 'sphere', 'pyramide', 'géométrie', 'litres', 'm3'],
  fields: [
    { id: 'shape', label: 'Solide', type: 'select', default: 'pave', options: [{ value: 'pave', label: 'Pavé droit' }, { value: 'cube', label: 'Cube' }, { value: 'cylindre', label: 'Cylindre' }, { value: 'cone', label: 'Cône' }, { value: 'sphere', label: 'Sphère' }, { value: 'pyramide', label: 'Pyramide' }] },
    { id: 'a', label: 'Dimension A (longueur, côté ou rayon)', type: 'number', default: 10, min: 0, step: 'any' },
    { id: 'b', label: 'Dimension B (largeur)', type: 'number', default: 5, min: 0, step: 'any' },
    { id: 'h', label: 'Hauteur', type: 'number', default: 4, min: 0, step: 'any' },
    { id: 'unit', label: 'Unité', type: 'select', default: 'm', options: ['m', 'dm', 'cm', 'mm'] },
  ],
  compute(v) {
    if (![v.a, v.b, v.h].every(Number.isFinite) || v.a < 0 || v.b < 0 || v.h < 0) return null;
    let result;
    let formula;
    if (v.shape === 'pave') { result = v.a * v.b * v.h; formula = 'Longueur × largeur × hauteur'; }
    else if (v.shape === 'cube') { result = v.a ** 3; formula = 'Côté³'; }
    else if (v.shape === 'cylindre') { result = Math.PI * v.a ** 2 * v.h; formula = 'π × rayon² × hauteur'; }
    else if (v.shape === 'cone') { result = (Math.PI * v.a ** 2 * v.h) / 3; formula = 'π × rayon² × hauteur ÷ 3'; }
    else if (v.shape === 'sphere') { result = (4 / 3) * Math.PI * v.a ** 3; formula = '4/3 × π × rayon³'; }
    else { result = (v.a * v.b * v.h) / 3; formula = 'Longueur × largeur × hauteur ÷ 3'; }
    const unit = UNIT_SYMBOLS[v.unit] || v.unit;
    const liters = result * (v.unit === 'm' ? 1000 : v.unit === 'dm' ? 1 : v.unit === 'cm' ? 0.001 : 0.000001);
    return {
      label: 'Volume',
      value: `${mathText(result)} ${unit}³`,
      sub: formula,
      rows: [
        ['Solide', v.shape === 'pave' ? 'Pavé droit' : v.shape === 'cone' ? 'Cône' : v.shape === 'sphere' ? 'Sphère' : v.shape === 'pyramide' ? 'Pyramide' : v.shape === 'cylindre' ? 'Cylindre' : 'Cube'],
        ['Formule', formula],
        ['Volume', `${mathText(result)} ${unit}³`, true],
        ['Équivalent en litres', `${mathText(liters)} L`],
      ],
      copy: `Volume : ${mathText(result)} ${unit}³ (${mathText(liters)} L).`,
    };
  },
  note: 'Pour le cylindre et le cône, la dimension A est le rayon. Pour la sphère, seule la dimension A est utilisée.',
});

const perimetre = calcTool({
  id: 'perimetre',
  title: 'Calcul de périmètre',
  category: CATEGORY,
  icon: 'Ruler',
  accent: 'red',
  description: 'Calculez le périmètre d’un rectangle, d’un triangle, d’un cercle ou d’un polygone.',
  keywords: ['périmètre', 'perimetre', 'rectangle', 'carré', 'carre', 'triangle', 'cercle', 'polygone', 'géométrie', 'contour'],
  fields: [
    { id: 'shape', label: 'Figure', type: 'select', default: 'rectangle', options: [{ value: 'rectangle', label: 'Rectangle' }, { value: 'carre', label: 'Carré' }, { value: 'triangle', label: 'Triangle' }, { value: 'cercle', label: 'Cercle' }, { value: 'polygone', label: 'Polygone régulier' }] },
    { id: 'a', label: 'Longueur, côté, base ou rayon', type: 'number', default: 10, min: 0, step: 'any' },
    { id: 'b', label: 'Largeur', type: 'number', default: 5, min: 0, step: 'any' },
    { id: 'c', label: 'Troisième côté (triangle)', type: 'number', default: 7, min: 0, step: 'any' },
    { id: 'n', label: 'Nombre de côtés (polygone)', type: 'number', default: 6, min: 3, max: 20, step: 1 },
    { id: 'unit', label: 'Unité', type: 'select', default: 'm', options: ['m', 'cm', 'mm', 'km'] },
  ],
  compute(v) {
    if (![v.a, v.b, v.c, v.n].every(Number.isFinite) || v.a < 0 || v.b < 0 || v.c < 0) return null;
    let result;
    let formula;
    if (v.shape === 'rectangle') { result = 2 * (v.a + v.b); formula = '2 × (longueur + largeur)'; }
    else if (v.shape === 'carre') { result = 4 * v.a; formula = '4 × côté'; }
    else if (v.shape === 'triangle') { result = v.a + v.b + v.c; formula = 'Côté 1 + côté 2 + côté 3'; }
    else if (v.shape === 'cercle') { result = 2 * Math.PI * v.a; formula = '2 × π × rayon'; }
    else {
      if (!Number.isInteger(v.n) || v.n < 3) return null;
      result = v.n * v.a;
      formula = 'Nombre de côtés × côté';
    }
    const unit = UNIT_SYMBOLS[v.unit] || v.unit;
    return {
      label: 'Périmètre',
      value: `${mathText(result)} ${unit}`,
      sub: formula,
      rows: [
        ['Figure', v.shape === 'carre' ? 'Carré' : v.shape === 'cercle' ? 'Cercle' : v.shape === 'polygone' ? 'Polygone régulier' : v.shape === 'triangle' ? 'Triangle' : 'Rectangle'],
        ['Formule', formula],
        ['Périmètre', `${mathText(result)} ${unit}`, true],
      ],
      copy: `Périmètre : ${mathText(result)} ${unit} (${formula}).`,
    };
  },
  note: 'Pour un cercle, la dimension A est le rayon. Pour un polygone régulier, tous les côtés ont la même longueur.',
});

/* ============================ Vitesse, distance, temps ================== */

const calculDistance = calcTool({
  id: 'calcul-distance',
  title: 'Calculer une distance',
  category: CATEGORY,
  icon: 'Route',
  accent: 'blue',
  description: 'Distance = vitesse × temps. Idéal pour préparer un trajet.',
  keywords: ['distance', 'vitesse', 'temps', 'trajet', 'route', 'kilomètres', 'kilometres', 'calcul', 'voyage'],
  fields: [
    { id: 'speed', label: 'Vitesse', type: 'number', default: 90, min: 0, step: 'any' },
    { id: 'speedUnit', label: 'Unité de vitesse', type: 'select', default: 'kmh', options: [{ value: 'kmh', label: 'km/h' }, { value: 'ms', label: 'm/s' }] },
    { id: 'hours', label: 'Heures', type: 'number', default: 2, min: 0, step: 1 },
    { id: 'minutes', label: 'Minutes', type: 'number', default: 15, min: 0, max: 59, step: 1 },
  ],
  compute(v) {
    if (![v.speed, v.hours, v.minutes].every(Number.isFinite) || v.speed < 0 || v.hours < 0 || v.minutes < 0) return null;
    const durationHours = v.hours + v.minutes / 60;
    const distance = v.speed * durationHours;
    const isKm = v.speedUnit === 'kmh';
    return {
      label: 'Distance parcourue',
      value: `${mathText(distance)} ${isKm ? 'km' : 'm'}`,
      sub: `à ${mathText(v.speed)} ${isKm ? 'km/h' : 'm/s'} pendant ${formatDuration(durationHours * 3600)}`,
      rows: [
        ['Vitesse', `${mathText(v.speed)} ${isKm ? 'km/h' : 'm/s'}`],
        ['Durée', formatDuration(durationHours * 3600)],
        ['Distance', `${mathText(distance)} ${isKm ? 'km' : 'm'}`, true],
        ['Autre unité', isKm ? `${mathText(distance * 1000)} m` : `${mathText(distance / 1000)} km`],
      ],
      copy: `Distance : ${mathText(distance)} ${isKm ? 'km' : 'm'} à ${mathText(v.speed)} ${isKm ? 'km/h' : 'm/s'} pendant ${formatDuration(durationHours * 3600)}.`,
    };
  },
  note: 'La distance est calculée à vitesse constante, sans pause ni variation.',
});

const calculVitesse = calcTool({
  id: 'calcul-vitesse',
  title: 'Calculer une vitesse',
  category: CATEGORY,
  icon: 'Gauge',
  accent: 'red',
  description: 'Vitesse = distance ÷ temps. Obtenez aussi l’allure en minutes par kilomètre.',
  keywords: ['vitesse', 'distance', 'temps', 'allure', 'km/h', 'm/s', 'trajet', 'course', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance', type: 'number', default: 42, min: 0, step: 'any' },
    { id: 'distanceUnit', label: 'Unité de distance', type: 'select', default: 'km', options: [{ value: 'km', label: 'Kilomètres' }, { value: 'm', label: 'Mètres' }] },
    { id: 'hours', label: 'Heures', type: 'number', default: 0, min: 0, step: 1 },
    { id: 'minutes', label: 'Minutes', type: 'number', default: 30, min: 0, max: 59, step: 1 },
    { id: 'seconds', label: 'Secondes', type: 'number', default: 0, min: 0, max: 59, step: 1 },
  ],
  compute(v) {
    if (![v.distance, v.hours, v.minutes, v.seconds].every(Number.isFinite) || v.distance < 0 || v.hours < 0 || v.minutes < 0 || v.seconds < 0) return null;
    const seconds = v.hours * 3600 + v.minutes * 60 + v.seconds;
    if (seconds <= 0) return null;
    const meters = v.distanceUnit === 'km' ? v.distance * 1000 : v.distance;
    const kmh = (meters / 1000) / (seconds / 3600);
    const ms = meters / seconds;
    const paceSeconds = kmh > 0 ? 3600 / kmh : null;
    return {
      label: 'Vitesse moyenne',
      value: `${mathText(kmh)} km/h`,
      sub: `${mathText(ms)} m/s · allure ${paceSeconds === null ? '—' : `${formatDuration(paceSeconds)} / km`}`,
      rows: [
        ['Distance', `${mathText(v.distance)} ${v.distanceUnit}`],
        ['Durée', formatDuration(seconds)],
        ['Vitesse', `${mathText(kmh)} km/h`, true],
        ['Vitesse en m/s', `${mathText(ms)} m/s`],
        ['Allure', paceSeconds === null ? '—' : `${formatDuration(paceSeconds)} / km`],
      ],
      copy: `Vitesse moyenne : ${mathText(kmh)} km/h (${mathText(ms)} m/s) pour ${mathText(v.distance)} ${v.distanceUnit} en ${formatDuration(seconds)}.`,
    };
  },
  note: 'La vitesse moyenne ne tient pas compte des arrêts. L’allure est le temps nécessaire pour parcourir un kilomètre.',
});

const calculTemps = calcTool({
  id: 'calcul-temps',
  title: 'Calculer un temps de trajet',
  category: CATEGORY,
  icon: 'Timer',
  accent: 'yellow',
  description: 'Temps = distance ÷ vitesse. Prévoyez la durée d’un trajet.',
  keywords: ['temps', 'durée', 'duree', 'trajet', 'distance', 'vitesse', 'heures', 'minutes', 'voyage', 'calcul'],
  fields: [
    { id: 'distance', label: 'Distance', type: 'number', default: 210, min: 0, step: 'any' },
    { id: 'distanceUnit', label: 'Unité de distance', type: 'select', default: 'km', options: [{ value: 'km', label: 'Kilomètres' }, { value: 'm', label: 'Mètres' }] },
    { id: 'speed', label: 'Vitesse', type: 'number', default: 90, min: 0, step: 'any' },
    { id: 'speedUnit', label: 'Unité de vitesse', type: 'select', default: 'kmh', options: [{ value: 'kmh', label: 'km/h' }, { value: 'ms', label: 'm/s' }] },
  ],
  compute(v) {
    if (![v.distance, v.speed].every(Number.isFinite) || v.distance < 0 || v.speed <= 0) return null;
    const meters = v.distanceUnit === 'km' ? v.distance * 1000 : v.distance;
    const mps = v.speedUnit === 'kmh' ? v.speed / 3.6 : v.speed;
    const seconds = meters / mps;
    return {
      label: 'Durée du trajet',
      value: formatDuration(seconds),
      sub: `${mathText(v.distance)} ${v.distanceUnit} à ${mathText(v.speed)} ${v.speedUnit === 'kmh' ? 'km/h' : 'm/s'}`,
      rows: [
        ['Distance', `${mathText(v.distance)} ${v.distanceUnit}`],
        ['Vitesse', `${mathText(v.speed)} ${v.speedUnit === 'kmh' ? 'km/h' : 'm/s'}`],
        ['Durée', formatDuration(seconds), true],
        ['En heures décimales', `${mathText(seconds / 3600)} h`],
        ['En minutes', `${mathText(seconds / 60)} min`],
      ],
      copy: `Durée : ${formatDuration(seconds)} pour ${mathText(v.distance)} ${v.distanceUnit} à ${mathText(v.speed)} ${v.speedUnit === 'kmh' ? 'km/h' : 'm/s'}.`,
    };
  },
  note: 'Calcul à vitesse constante, sans pause. Ajoutez une marge pour les imprévus.',
});

const calculatriceDuree = calcTool({
  id: 'calculatrice-duree',
  title: 'Calculatrice de durée',
  category: CATEGORY,
  icon: 'Hourglass',
  accent: 'ink',
  description: 'Additionnez ou soustrayez des heures, minutes et secondes.',
  keywords: ['durée', 'duree', 'temps', 'heures', 'minutes', 'secondes', 'addition', 'soustraction', 'calculatrice'],
  fields: [
    { id: 'h1', label: 'Heures (durée 1)', type: 'number', default: 1, min: 0, step: 1 },
    { id: 'm1', label: 'Minutes (durée 1)', type: 'number', default: 30, min: 0, step: 1 },
    { id: 's1', label: 'Secondes (durée 1)', type: 'number', default: 0, min: 0, step: 1 },
    { id: 'op', label: 'Opération', type: 'select', default: '+', options: [{ value: '+', label: 'Addition (+)' }, { value: '-', label: 'Soustraction (−)' }] },
    { id: 'h2', label: 'Heures (durée 2)', type: 'number', default: 0, min: 0, step: 1 },
    { id: 'm2', label: 'Minutes (durée 2)', type: 'number', default: 45, min: 0, step: 1 },
    { id: 's2', label: 'Secondes (durée 2)', type: 'number', default: 0, min: 0, step: 1 },
  ],
  compute(v) {
    if (![v.h1, v.m1, v.s1, v.h2, v.m2, v.s2].every(Number.isFinite) || [v.h1, v.m1, v.s1, v.h2, v.m2, v.s2].some((value) => value < 0)) return null;
    const first = v.h1 * 3600 + v.m1 * 60 + v.s1;
    const second = v.h2 * 3600 + v.m2 * 60 + v.s2;
    const total = v.op === '-' ? first - second : first + second;
    return {
      label: 'Durée totale',
      value: formatDuration(total),
      sub: `${formatDuration(first)} ${v.op === '-' ? '−' : '+'} ${formatDuration(second)}`,
      rows: [
        ['Durée 1', formatDuration(first)],
        ['Durée 2', formatDuration(second)],
        ['Résultat', formatDuration(total), true],
        ['En heures décimales', `${mathText(total / 3600)} h`],
        ['En minutes', `${mathText(total / 60)} min`],
        ['En secondes', `${mathText(total)} s`],
      ],
      copy: `Durée : ${formatDuration(total)} (${mathText(total / 3600)} h).`,
    };
  },
  note: 'Les minutes et secondes sont normalisées automatiquement. Une soustraction peut donner une durée négative.',
});

/* ============================ Chiffres romains =========================== */

const ROMAN_VALUES = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

function toRoman(number) {
  let remaining = number;
  let result = '';
  for (const [value, symbol] of ROMAN_VALUES) {
    while (remaining >= value) {
      result += symbol;
      remaining -= value;
    }
  }
  return result;
}

function fromRoman(roman) {
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < roman.length; i += 1) {
    const current = values[roman[i]];
    const next = values[roman[i + 1]];
    total += next > current ? -current : current;
  }
  return total;
}

const chiffresRomains = textTool({
  id: 'chiffres-romains',
  title: 'Chiffres romains',
  category: CATEGORY,
  icon: 'BookOpen',
  accent: 'red',
  description: 'Convertissez un nombre en chiffres romains, ou l’inverse.',
  keywords: ['chiffres romains', 'romain', 'romains', 'conversion', 'numération', 'numerotation', 'histoire', 'calcul'],
  inputLabel: 'Nombre ou chiffre romain',
  placeholder: 'Ex. : 2026 ou MMXXVI',
  defaultValue: '2026',
  controls: [
    { id: 'direction', label: 'Sens de conversion', type: 'select', default: 'toRoman', options: [{ value: 'toRoman', label: 'Nombre arabe → romain' }, { value: 'fromRoman', label: 'Romain → nombre arabe' }] },
  ],
  outputLabel: 'Conversion',
  run(input, values) {
    const value = String(input ?? '').trim();
    if (!value) throw new Error('Saisissez un nombre ou un chiffre romain.');
    if (values.direction === 'toRoman') {
      const number = Number(value.replace(/\s/g, ''));
      if (!Number.isInteger(number) || number < 1 || number > 3999) throw new Error('Entrez un nombre entier entre 1 et 3999.');
      return `${number} = ${toRoman(number)}`;
    }
    const roman = value.toUpperCase().replace(/\s/g, '');
    if (!/^[IVXLCDM]+$/.test(roman)) throw new Error('Utilisez uniquement les lettres I, V, X, L, C, D et M.');
    const number = fromRoman(roman);
    if (number < 1 || number > 3999 || toRoman(number) !== roman) throw new Error('Ce chiffre romain n’est pas valide ou n’est pas écrit sous sa forme canonique.');
    return `${roman} = ${number}`;
  },
  note: 'Les chiffres romains classiques vont de 1 (I) à 3999 (MMMCMXCIX).',
});

/* ============================ Tables de multiplication =================== */

const tablesMultiplication = {
  id: 'tables-multiplication',
  title: 'Tables de multiplication',
  category: CATEGORY,
  icon: 'Grid3x3',
  accent: 'yellow',
  description: 'Révisez une table de 1 à 12 ou entraînez-vous avec des questions aléatoires.',
  keywords: ['tables', 'multiplication', 'réviser', 'reviser', 'entraînement', 'entrainement', 'calcul mental', 'école', 'ecole', 'enfants'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          ${segHTML('Mode', [{ value: 'table', label: 'Voir une table' }, { value: 'quiz', label: 'S’entraîner' }], 'table')}
          <div data-panel="table">
            <div class="field">
              <label for="tables-n">Table de…</label>
              <div class="select-wrap">
                <select class="select" id="tables-n" data-tables="table">${optionsHTML(Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), label: `Table de ${i + 1}` })), '7')}</select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <p class="hint">La table complète s’affiche dans le résultat. Vous pouvez la copier.</p>
          </div>
          <div data-panel="quiz" hidden>
            <div class="field">
              <label for="tables-quiz-table">Table à réviser</label>
              <div class="select-wrap">
                <select class="select" id="tables-quiz-table" data-tables="quiz-table">
                  <option value="all">Toutes les tables</option>
                  ${optionsHTML(Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), label: `Table de ${i + 1}` })), '')}
                </select>
                ${icon('ChevronDown')}
              </div>
            </div>
            <div class="field">
              <label for="tables-answer">Votre réponse</label>
              <div class="control"><input class="input" id="tables-answer" data-tables="answer" type="number" inputmode="numeric" step="1" placeholder="?" /></div>
            </div>
            <div class="inline-actions">
              <button type="button" class="btn btn--ink" data-tables="check">${icon('Check')}<span>Vérifier</span></button>
              <button type="button" class="btn btn--ghost" data-tables="new">${icon('RefreshCw')}<span>Nouvelle question</span></button>
            </div>
            <p class="hint" data-tables="feedback"></p>
          </div>
          <div class="note">${icon('Info')}<p>Astuce : une table de multiplication, c’est une suite de multiples. 7 × 3, c’est 7 + 7 + 7.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label" data-tables="label">Table de multiplication</span>${copyButton('tables-copy')}</div>
          <div class="result-value" data-tables="result">Table de 7</div>
          <p class="result-sub" data-tables="sub">Les 12 premiers multiples</p>
          <div class="breakdown" data-tables="rows"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-tables="${name}"]`);
    const tableSelect = q('table');
    const quizTable = q('quiz-table');
    const answer = q('answer');
    const feedback = q('feedback');
    const label = q('label');
    const result = q('result');
    const sub = q('sub');
    const rows = q('rows');
    const copyBtn = root.querySelector('#tables-copy');
    let mode = 'table';
    let copyValue = '';
    let quiz = { a: 7, b: 3, answered: false, correct: 0, total: 0 };

    function renderTable() {
      const n = Number(tableSelect.value);
      label.textContent = 'Table de multiplication';
      result.textContent = `Table de ${n}`;
      sub.textContent = 'Les 12 premiers multiples';
      rows.innerHTML = breakdownRows(Array.from({ length: 12 }, (_, index) => [`${n} × ${index + 1}`, String(n * (index + 1)), index === 11]));
      copyValue = `Table de ${n}\n${Array.from({ length: 12 }, (_, index) => `${n} × ${index + 1} = ${n * (index + 1)}`).join('\n')}`;
      copyBtn.disabled = false;
    }

    function renderQuiz() {
      label.textContent = 'Entraînement';
      result.textContent = `Combien font ${quiz.a} × ${quiz.b} ?`;
      sub.textContent = quiz.answered ? (feedback.textContent || 'Réponse vérifiée.') : 'Entrez votre réponse puis cliquez sur Vérifier.';
      const score = quiz.total ? Math.round((quiz.correct / quiz.total) * 100) : 0;
      rows.innerHTML = breakdownRows([
        ['Bonnes réponses', String(quiz.correct)],
        ['Questions', String(quiz.total)],
        ['Score', `${score} %`, true],
      ]);
      copyValue = `${quiz.a} × ${quiz.b} = ?`;
      copyBtn.disabled = false;
    }

    function newQuestion() {
      const selected = quizTable.value;
      quiz.a = selected === 'all' ? secureRandomInt(12) + 1 : Number(selected);
      quiz.b = secureRandomInt(12) + 1;
      quiz.answered = false;
      answer.value = '';
      feedback.textContent = '';
      renderQuiz();
      answer.focus();
    }

    function checkAnswer() {
      if (quiz.answered) return;
      const value = num(answer.value);
      if (!Number.isFinite(value)) {
        showToast('Entrez un nombre.');
        answer.focus();
        return;
      }
      quiz.total += 1;
      const isCorrect = value === quiz.a * quiz.b;
      if (isCorrect) quiz.correct += 1;
      quiz.answered = true;
      feedback.textContent = isCorrect ? 'Bonne réponse !' : `Non, ${quiz.a} × ${quiz.b} = ${quiz.a * quiz.b}.`;
      renderQuiz();
      showToast(isCorrect ? 'Bonne réponse !' : `La réponse était ${quiz.a * quiz.b}.`);
      answer.focus();
    }

    bindTabs(root, (value) => {
      mode = value;
      root.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== value;
      });
      if (mode === 'table') renderTable();
      else {
        if (!quiz.total && !quiz.answered) newQuestion();
        else renderQuiz();
      }
    });
    tableSelect.addEventListener('change', renderTable);
    quizTable.addEventListener('change', newQuestion);
    q('check').addEventListener('click', checkAnswer);
    q('new').addEventListener('click', newQuestion);
    answer.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (quiz.answered) newQuestion();
      else checkAnswer();
    });
    copyBtn.addEventListener('click', () => copyText(copyValue, copyBtn));
    renderTable();
  },
};

/* ================================ Arrondis =============================== */

const arrondis = calcTool({
  id: 'calculatrice-arrondis',
  title: 'Arrondir un nombre',
  category: CATEGORY,
  icon: 'CircleDot',
  accent: 'blue',
  description: 'Arrondissez un nombre au nombre de décimales choisi, à l’entier supérieur ou inférieur.',
  keywords: ['arrondi', 'arrondir', 'décimales', 'decimales', 'entier', 'supérieur', 'inférieur', 'maths', 'calcul'],
  fields: [
    { id: 'value', label: 'Nombre à arrondir', type: 'number', default: 12.3456, step: 'any' },
    { id: 'decimals', label: 'Décimales', type: 'number', default: 2, min: 0, max: 10, step: 1 },
    { id: 'mode', label: 'Mode', type: 'select', default: 'round', options: [{ value: 'round', label: 'Arrondi le plus proche' }, { value: 'ceil', label: 'Entier supérieur' }, { value: 'floor', label: 'Entier inférieur' }] },
  ],
  compute(v) {
    if (![v.value, v.decimals].every(Number.isFinite) || !Number.isInteger(v.decimals) || v.decimals < 0) return null;
    const factor = 10 ** v.decimals;
    let result;
    if (v.mode === 'ceil') result = Math.ceil(v.value * factor) / factor;
    else if (v.mode === 'floor') result = Math.floor(v.value * factor) / factor;
    else result = Math.round(v.value * factor) / factor;
    return {
      label: 'Nombre arrondi',
      value: mathText(result, v.decimals),
      sub: `${mathText(v.value)} → ${mathText(result, v.decimals)}`,
      rows: [
        ['Nombre de départ', mathText(v.value)],
        ['Décimales', String(v.decimals)],
        ['Mode', v.mode === 'ceil' ? 'Supérieur' : v.mode === 'floor' ? 'Inférieur' : 'Plus proche'],
        ['Résultat', mathText(result, v.decimals), true],
      ],
      copy: `Arrondi : ${mathText(result, v.decimals)}`,
    };
  },
  note: 'L’arrondi au plus proche suit la règle classique. Pour les nombres négatifs, « supérieur » et « inférieur » restent mathématiques.',
});

export const mathsTools = [
  calculatriceClassique,
  calculatriceScientifique,
  calculatriceGraphique,
  fractions,
  moyenne,
  moyennePonderee,
  regleDeTrois,
  proportionnalite,
  puissances,
  racines,
  equations,
  pgcdPpcm,
  surface,
  volume,
  perimetre,
  calculDistance,
  calculVitesse,
  calculTemps,
  calculatriceDuree,
  chiffresRomains,
  tablesMultiplication,
  arrondis,
];
