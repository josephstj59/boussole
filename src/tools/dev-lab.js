import {
  icon, escapeHtml, copyText, showToast, formatFileSize,
} from '../lib/ui.js';
import { downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs,
} from '../lib/lab-utils.js';
import {
  decodeJwt, JWT_CLAIMS, jwtTimeInfo, validateCron, describeCron, nextCronRuns,
  parseSvgPath, serializeSvgPath, svgDocumentFromPath, ANIMATION_TYPES, buildAnimationCss,
  normalizeShadowLayer, buildBoxShadow, textToAsciiBanner, imageToAscii,
} from '../lib/dev-lab.js';

function jsonBase64Url(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const jwtDecoder = {
  id: 'jwt-decoder',
  title: 'JWT Decoder',
  category: 'Développement et programmation',
  icon: 'KeyRound',
  accent: 'blue',
  description: 'Décodez localement un jeton JWT (en-tête, contenu, dates d’expiration et de validité) sans envoyer le jeton ni vérifier sa signature.',
  keywords: ['jwt', 'jeton', 'token', 'décoder', 'decode', 'base64', 'authentification', 'auth', 'payload', 'json web token', 'claims'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="jwt-input">Jeton JWT</label>
            <textarea class="textarea mono" id="jwt-input" rows="6" spellcheck="false" autocomplete="off" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.signature"></textarea>
            <p class="hint">Collez le jeton complet (les 3 parties séparées par des points). Le préfixe « Bearer » est accepté et retiré.</p>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-jwt="decode">${icon('KeyRound')}<span>Décoder</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-jwt="example">${icon('Sparkles')}<span>Charger un exemple</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-jwt="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-jwt="status" role="status" aria-live="polite">Collez un jeton JWT pour le décoder.</p>
          <div class="note">${icon('ShieldCheck')}<p><strong>Confidentialité :</strong> le décodage se fait dans votre navigateur ; le jeton n’est ni envoyé ni enregistré. Un JWT n’est pas chiffré : ne collez pas ici un jeton de production contenant des secrets.</p></div>
          <div class="note note--warn">${icon('TriangleAlert')}<p><strong>Limite :</strong> la signature n’est pas vérifiée (Boussole n’a pas la clé). Un jeton correctement décodé n’est donc pas forcément valide ; utilisez la bibliothèque de votre serveur pour le vérifier.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Jeton décodé</span><span class="result-badge" data-jwt="badge" hidden></span></div>
          <div class="img-placeholder" data-jwt="empty">
            <span class="img-placeholder__icon">${icon('KeyRound')}</span>
            <strong>Aucun jeton décodé</strong>
            <p>Collez un JWT puis cliquez sur « Décoder » (le décodage se lance aussi automatiquement à la saisie).</p>
          </div>
          <div data-jwt="result" hidden>
            <div class="lab-section-head"><h3 class="lab-subtitle">En-tête</h3><button type="button" class="btn btn--ghost btn--sm" data-jwt="copy-header">${icon('Copy')}<span>Copier</span></button></div>
            <pre class="text-output" data-jwt="header"></pre>
            <div class="lab-section-head"><h3 class="lab-subtitle">Contenu (payload)</h3><button type="button" class="btn btn--ghost btn--sm" data-jwt="copy-payload">${icon('Copy')}<span>Copier</span></button></div>
            <pre class="text-output" data-jwt="payload"></pre>
            <h3 class="lab-subtitle">Champs et dates</h3>
            <div class="breakdown" data-jwt="claims"></div>
            <h3 class="lab-subtitle">Signature (non vérifiée)</h3>
            <p class="hint mono lab-break" data-jwt="signature"></p>
            <button type="button" class="btn btn--ghost btn--sm" data-jwt="copy-signature" style="margin-top:8px">${icon('Copy')}<span>Copier la signature</span></button>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-jwt="${name}"]`);
    const input = root.querySelector('#jwt-input');
    const status = q('status');
    const empty = q('empty');
    const result = q('result');
    const badge = q('badge');
    const headerEl = q('header');
    const payloadEl = q('payload');
    const claimsEl = q('claims');
    const signatureEl = q('signature');
    let current = null;
    let timer = 0;

    function showEmpty() {
      current = null;
      result.hidden = true;
      empty.hidden = false;
      badge.hidden = true;
    }
    function decode(showErrors = true) {
      const text = input.value.trim();
      if (!text) {
        showEmpty();
        if (showErrors) setStatus(status, 'Collez un jeton JWT pour le décoder.', '');
        else setStatus(status, 'Collez un jeton JWT pour le décoder.');
        return;
      }
      try {
        const decoded = decodeJwt(text);
        current = decoded;
        headerEl.textContent = decoded.headerText;
        payloadEl.textContent = decoded.payloadText;
        signatureEl.textContent = decoded.signature || '(aucune signature)';
        const times = jwtTimeInfo(decoded.payload, Date.now());
        const timeByClaim = new Map(times.map((item) => [item.claim, item]));
        const keys = Object.keys(decoded.payload);
        const rows = keys.map((key) => {
          const raw = decoded.payload[key];
          const label = JWT_CLAIMS[key] ? `${JWT_CLAIMS[key]} (${key})` : key;
          const time = timeByClaim.get(key);
          let display;
          let sub = '';
          if (time) {
            const date = time.date;
            const formatted = date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'medium' });
            display = formatted;
            sub = `${time.detail} · valeur brute ${raw}`;
            return `<div class="breakdown__row lab-claim is-${escapeHtml(time.state)}"><div><span>${escapeHtml(label)}</span><small>${escapeHtml(sub)}</small></div><strong>${escapeHtml(display)}</strong></div>`;
          }
          if (raw !== null && typeof raw === 'object') display = JSON.stringify(raw);
          else display = String(raw);
          if (display.length > 120) display = `${display.slice(0, 117)}…`;
          return `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span></div><strong class="lab-break">${escapeHtml(display)}</strong></div>`;
        }).join('');
        const stateRows = times.map((item) => {
          const label = `Date « ${item.claim} » (${JWT_CLAIMS[item.claim] || item.claim})`;
          return `<div class="breakdown__row lab-claim is-${escapeHtml(item.state)}"><div><span>${escapeHtml(label)}</span><small>${escapeHtml(item.detail)}</small></div><strong>${escapeHtml(item.date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))}</strong></div>`;
        }).join('');
        claimsEl.innerHTML = (stateRows + rows) || '<p class="hint">Le contenu ne comporte aucun champ.</p>';
        const alg = decoded.header.alg ? String(decoded.header.alg) : 'alg ?';
        const typ = decoded.header.typ ? String(decoded.header.typ) : '';
        badge.hidden = false;
        badge.textContent = typ ? `${alg} · ${typ}` : alg;
        empty.hidden = true;
        result.hidden = false;
        const expired = times.find((item) => item.claim === 'exp' && item.state === 'expired');
        const notYet = times.find((item) => item.claim === 'nbf' && item.state === 'warn');
        if (!decoded.hasSignature || /^none$/i.test(String(decoded.header.alg || ''))) {
          setStatus(status, 'Jeton décodé, mais il n’a pas de signature (alg « none ») : ne lui faites pas confiance.', 'error');
        } else if (expired) {
          setStatus(status, `Jeton décodé, mais il est expiré (${expired.detail.toLowerCase()}).`, 'error');
        } else if (notYet) {
          setStatus(status, `Jeton décodé, mais il n’est pas encore valide (${notYet.detail.toLowerCase()}).`, '');
        } else {
          setStatus(status, `Jeton décodé : ${keys.length} champ${keys.length > 1 ? 's' : ''} dans le contenu. Signature non vérifiée.`, 'success');
        }
      } catch (error) {
        showEmpty();
        setStatus(status, error?.message || 'Jeton JWT illisible. Vérifiez qu’il comporte bien 3 parties séparées par des points.', 'error');
      }
    }
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => decode(false), 250);
    });
    q('decode').addEventListener('click', () => decode(true));
    q('example').addEventListener('click', () => {
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: 'HS256', typ: 'JWT' };
      const payload = { sub: '1234567890', name: 'Demo Boussole', role: 'admin', iat: now - 60, exp: now + 3600 };
      input.value = `${jsonBase64Url(header)}.${jsonBase64Url(payload)}.c2lnbmF0dXJlLWRlLWRlbW9uc3RyYXRpb24`;
      decode(true);
    });
    root.querySelectorAll('[data-jwt^="copy-"]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!current) return;
        const which = button.dataset.jwt.replace('copy-', '');
        const map = { header: current.headerText, payload: current.payloadText, signature: current.signature || '(aucune signature)' };
        if (map[which]) copyText(map[which], button);
      });
    });
    q('reset').addEventListener('click', () => {
      clearTimeout(timer);
      input.value = '';
      showEmpty();
      setStatus(status, 'Décodeur réinitialisé. Collez un jeton JWT.');
    });
    return () => { clearTimeout(timer); };
  },
};

/* ==========================================================================
   2. CSS Animation Generator
   ========================================================================== */

const animDefaults = { type: 'fade', duration: 1, delay: 0, timing: 'ease', iteration: 'infinite', direction: 'normal', fill: 'both', distance: 30 };

const cssAnimationGenerator = {
  id: 'css-animation-generator',
  title: 'CSS Animation Generator',
  category: 'Développement et programmation',
  icon: 'Sparkles',
  accent: 'yellow',
  description: 'Composez une animation CSS (@keyframes + animation) avec aperçu animé en direct, réglages de durée, délai, courbe et répétition, puis copiez le code.',
  keywords: ['css', 'animation', 'keyframes', 'transition', 'effet', 'web', 'développeur', 'css animation', 'bounce', 'pulse', 'spin'],
  render() {
    const typeOptions = Object.entries(ANIMATION_TYPES).map(([key, item]) => `<option value="${key}">${escapeHtml(item.label)}</option>`).join('');
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="control-grid">
            <div class="field">
              <label for="cag-type">Type d’animation</label>
              <div class="select-wrap"><select class="select" id="cag-type" data-anim="type">${typeOptions}</select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cag-timing">Courbe de vitesse</label>
              <div class="select-wrap"><select class="select" id="cag-timing" data-anim="timing">
                <option value="ease">ease (douce)</option><option value="linear">linear (linéaire)</option><option value="ease-in">ease-in</option>
                <option value="ease-out">ease-out</option><option value="ease-in-out">ease-in-out</option><option value="cubic-bezier(0.68, -0.55, 0.27, 1.55)">Rebond élastique</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cag-duration">Durée</label>
              <div class="control"><input class="input" id="cag-duration" type="number" min="0.1" max="30" step="0.1" value="1" data-anim="duration" /><span class="control__suffix">s</span></div>
            </div>
            <div class="field">
              <label for="cag-delay">Délai</label>
              <div class="control"><input class="input" id="cag-delay" type="number" min="0" max="20" step="0.1" value="0" data-anim="delay" /><span class="control__suffix">s</span></div>
            </div>
            <div class="field">
              <label for="cag-iteration">Répétitions</label>
              <div class="select-wrap"><select class="select" id="cag-iteration" data-anim="iteration">
                <option value="infinite">Infinie</option><option value="1">1 fois</option><option value="2">2 fois</option><option value="3">3 fois</option><option value="5">5 fois</option><option value="10">10 fois</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cag-direction">Direction</label>
              <div class="select-wrap"><select class="select" id="cag-direction" data-anim="direction">
                <option value="normal">Normale</option><option value="alternate">Aller-retour</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cag-fill">État après l’animation</label>
              <div class="select-wrap"><select class="select" id="cag-fill" data-anim="fill">
                <option value="both">Conserver la fin (both)</option><option value="none">Revenir à l’état initial (none)</option>
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="cag-distance">Distance (glissement)</label>
              <div class="control"><input class="input" id="cag-distance" type="number" min="4" max="200" step="1" value="30" data-anim="distance" /><span class="control__suffix">px</span></div>
            </div>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-anim="replay">${icon('RotateCw')}<span>Rejouer l’aperçu</span></button>
            <button type="button" class="btn btn--ink btn--sm" data-anim="copy">${icon('Copy')}<span>Copier le CSS</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-anim="download">${icon('Download')}<span>.css</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-anim="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-anim="status" role="status" aria-live="polite">Aperçu prêt : modifiez les réglages pour voir l’animation en direct.</p>
          <div class="lab-anim-stage" aria-hidden="true">
            <div class="lab-anim-box" data-anim="box">Aperçu</div>
          </div>
          <div class="note">${icon('Info')}<p>Copiez la règle <code>@keyframes</code> et la classe <code>.animation-cible</code> dans votre feuille de style, puis ajoutez <code>animation-cible</code> à la classe de l’élément à animer. Pour respecter les utilisateurs sensibles au mouvement, vous pouvez envelopper l’animation dans <code>@media (prefers-reduced-motion: no-preference)</code>.</p></div>
        </div>
        <aside class="result-card" aria-live="polite">
          <div class="result-head"><span class="result-label">Code CSS</span><span class="result-badge" data-anim="badge">fade</span></div>
          <pre class="text-output" data-anim="code" tabindex="0"></pre>
          <div class="breakdown" data-anim="breakdown"></div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-anim="${name}"]`);
    const box = q('box');
    const codeEl = q('code');
    const badge = q('badge');
    const breakdown = q('breakdown');
    const status = q('status');
    let current = null;

    function readValues() {
      const get = (name) => root.querySelector(`[data-anim="${name}"]`).value;
      return {
        type: get('type'), duration: Number(get('duration')), delay: Number(get('delay')),
        timing: get('timing'), iteration: get('iteration'), direction: get('direction'), fill: get('fill'), distance: Number(get('distance')),
      };
    }
    function applyAnimation() {
      box.style.animation = 'none';
      // Force le navigateur à réinitialiser l’animation avant de la relancer.
      void box.offsetWidth;
      box.style.animation = current.shorthand;
    }
    function refresh(restart = false) {
      const values = readValues();
      current = buildAnimationCss(values);
      codeEl.textContent = current.css;
      badge.textContent = current.label;
      breakdown.innerHTML = [
        ['Durée', `${String(current.duration).replace('.', ',')} s`],
        ['Délai', `${String(current.delay).replace('.', ',')} s`],
        ['Répétitions', current.iteration === 'infinite' ? 'Infinie' : `${current.iteration} fois`],
        ['Raccourci', current.shorthand],
      ].map(([label, value]) => `<div class="breakdown__row"><div><span>${escapeHtml(label)}</span></div><strong class="lab-break">${escapeHtml(value)}</strong></div>`).join('');
      applyAnimation();
      if (restart) setStatus(status, `Animation « ${current.label} » rejouée.`, 'success');
      savePrefs('css-animation-generator', values);
      window.dispatchEvent(new CustomEvent('boussole:data-change', { detail: { key: 'css-animation-generator' } }));
    }
    root.querySelectorAll('[data-anim]').forEach((control) => {
      if (!['SELECT', 'INPUT'].includes(control.tagName)) return;
      control.addEventListener('input', () => refresh(false));
      control.addEventListener('change', () => refresh(false));
    });
    q('replay').addEventListener('click', () => refresh(true));
    q('copy').addEventListener('click', () => { if (current) copyText(current.css, q('copy')); });
    q('download').addEventListener('click', () => {
      if (!current) return;
      downloadText('animation.css', `${current.css}\n`, 'text/css;charset=utf-8');
      showToast('Fichier CSS téléchargé');
    });
    function applyValues(values) {
      const merged = { ...animDefaults, ...(values && typeof values === 'object' ? values : {}) };
      if (!ANIMATION_TYPES[merged.type]) merged.type = animDefaults.type;
      const set = (name, value) => {
        const el = root.querySelector(`[data-anim="${name}"]`);
        if (!el) return;
        if (el.tagName === 'SELECT') {
          if ([...el.options].some((option) => option.value === String(value))) el.value = String(value);
        } else el.value = String(value);
      };
      set('type', merged.type); set('duration', merged.duration); set('delay', merged.delay); set('timing', merged.timing);
      set('iteration', merged.iteration); set('direction', merged.direction); set('fill', merged.fill); set('distance', merged.distance);
    }
    q('reset').addEventListener('click', () => {
      applyValues(animDefaults);
      clearPrefs('css-animation-generator');
      refresh(true);
      setStatus(status, 'Générateur réinitialisé : fondu d’apparition de 1 seconde, répété à l’infini.', 'success');
    });
    applyValues(loadPrefs('css-animation-generator', null));
    refresh(false);
  },
};

/* ==========================================================================
   3. Box Shadow Generator
   ========================================================================== */

export const shadowDefaults = () => [{ x: 0, y: 10, blur: 25, spread: -5, color: '#111111', opacity: 0.25, inset: false }];

export const devLabTools = [
  jwtDecoder,
  cssAnimationGenerator,
];
