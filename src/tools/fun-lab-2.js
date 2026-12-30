import {
  icon, escapeHtml, copyText, showToast,
} from '../lib/ui.js';
import { downloadBlob, downloadText } from '../lib/toolkit.js';
import {
  setStatus, clamp, loadPrefs, savePrefs, clearPrefs, canvasToBlob, safeBaseName,
} from '../lib/lab-utils.js';
import {
  LIFE_RPG_STAT_KEYS, LIFE_RPG_STAT_LABELS, createLifeCharacter, applyLifeXp, lifeCharacterToText,
  generateUniverse, universeToText,
} from '../lib/daily-lab.js';
import { wrapCanvasLines, fitFontSize, drawWrappedCenter, saveCanvasPng, CERT_THEMES, CERT_PRESETS, CERT_DEFAULT } from './fun-lab.js';

const uselessCertificateGenerator = {
  id: 'useless-certificate-generator',
  title: 'Useless Certificate Generator',
  category: 'Jeux et divertissement',
  icon: 'Award',
  accent: 'yellow',
  description: 'Générez un diplôme humoristique personnalisé (titre, bénéficiaire, motif, thème) et téléchargez-le en image PNG. Parfaitement inutile, donc indispensable.',
  keywords: ['certificat', 'diplôme', 'attestation', 'humour', 'drôle', 'récompense', 'prix', 'certificate', 'useless', 'fictif', 'médaille'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="ucg-recipient">Bénéficiaire</label>
            <input class="input" id="ucg-recipient" type="text" maxlength="48" value="${escapeHtml(CERT_DEFAULT.recipient)}" autocomplete="off" data-cert="recipient" />
          </div>
          <div class="field">
            <label for="ucg-preset">Idée de titre (remplit le titre et le motif)</label>
            <div class="select-wrap"><select class="select" id="ucg-preset" data-cert="preset">
              <option value="">— Choisir une idée —</option>
              ${CERT_PRESETS.map((preset, index) => `<option value="${index}">${escapeHtml(preset.title)}</option>`).join('')}
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="field">
            <label for="ucg-title">Titre du certificat</label>
            <input class="input" id="ucg-title" type="text" maxlength="90" value="${escapeHtml(CERT_DEFAULT.title)}" autocomplete="off" data-cert="title" />
          </div>
          <div class="field">
            <label for="ucg-reason">Motif (pourquoi ce certificat ?)</label>
            <textarea class="textarea" id="ucg-reason" rows="3" maxlength="260" data-cert="reason">${escapeHtml(CERT_DEFAULT.reason)}</textarea>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="ucg-theme">Thème</label>
              <div class="select-wrap"><select class="select" id="ucg-theme" data-cert="theme">
                ${Object.entries(CERT_THEMES).map(([key, theme]) => `<option value="${key}">${escapeHtml(theme.label)}</option>`).join('')}
              </select>${icon('ChevronDown')}</div>
            </div>
            <div class="field">
              <label for="ucg-signer">Signé par</label>
              <input class="input" id="ucg-signer" type="text" maxlength="60" value="${escapeHtml(CERT_DEFAULT.signer)}" autocomplete="off" data-cert="signer" />
            </div>
          </div>
          <label class="check lab-check"><input type="checkbox" id="ucg-date" checked data-cert="showDate" /><span class="check__box">${icon('Check')}</span><span class="check__label">Afficher la date du jour</span></label>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-cert="download">${icon('Download')}<span>Télécharger le PNG</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-cert="copy">${icon('Copy')}<span>Copier le texte</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-cert="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-cert="status" role="status" aria-live="polite">Modifiez les champs : l’aperçu se met à jour.</p>
          <div class="note">${icon('Info')}<p><strong>Document humoristique et fictif :</strong> ce certificat n’a aucune valeur officielle. Le texte « Document fictif » figure sur l’image exportée. Tout est dessiné dans votre navigateur, rien n’est envoyé.</p></div>
        </div>
        <aside class="result-card result-card--wide" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu du certificat</span><span class="result-badge" data-cert="badge">1200 × 850 px</span></div>
          <canvas class="lab-canvas lab-canvas--cert" data-cert="canvas" width="1200" height="850" aria-label="Aperçu du certificat humoristique"></canvas>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-cert="${name}"]`);
    const canvas = q('canvas');
    const ctx = canvas.getContext('2d');
    const status = q('status');
    const presetSel = q('preset');
    let timer = 0;

    function readValues() {
      return {
        recipient: q('recipient').value.trim().slice(0, 48) || 'Quelqu’un de très méritant',
        title: q('title').value.trim().slice(0, 90) || 'Certificat de mérite exceptionnel',
        reason: q('reason').value.trim().slice(0, 260) || 'Pour avoir fait quelque chose de remarquable… ou presque.',
        signer: q('signer').value.trim().slice(0, 60) || 'Le Comité des Petites Victoires',
        theme: CERT_THEMES[q('theme').value] ? q('theme').value : 'parchemin',
        showDate: q('showDate').checked,
      };
    }
    function draw() {
      const values = readValues();
      const theme = CERT_THEMES[values.theme];
      const W = 1200;
      const H = 850;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);
      // Halo décoratif discret
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = theme.soft;
      ctx.beginPath();
      ctx.arc(W - 90, H - 70, 230, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(70, 60, 170, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Bordures
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 10;
      ctx.strokeRect(32, 32, W - 64, H - 64);
      ctx.strokeStyle = theme.ink;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 2;
      ctx.strokeRect(54, 54, W - 108, H - 108);
      ctx.globalAlpha = 1;
      // Ornements d’angle
      [[54, 54], [W - 54, 54], [54, H - 54], [W - 54, H - 54]].forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.fillStyle = theme.accent;
        ctx.fill();
      });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // En-tête
      ctx.fillStyle = theme.accent;
      ctx.font = '700 19px Georgia, "Times New Roman", serif';
      ctx.fillText('BOUSSOLE  ·  CERTIFICAT OFFICIEUX (ET PARFAITEMENT INUTILE)', W / 2, 104);
      // Titre
      ctx.fillStyle = theme.ink;
      ctx.font = '700 50px Georgia, "Times New Roman", serif';
      const titleLines = wrapCanvasLines(ctx, values.title, 960, 3);
      let y = titleLines.length >= 3 ? 164 : titleLines.length === 2 ? 184 : 204;
      drawWrappedCenter(ctx, titleLines, W / 2, y, 58, 3);
      y += titleLines.length * 58 + 4;
      // Bénéficiaire
      ctx.fillStyle = theme.muted;
      ctx.font = 'italic 400 24px Georgia, "Times New Roman", serif';
      ctx.fillText('décerné avec solennité à', W / 2, y + 8);
      y += 62;
      ctx.fillStyle = theme.ink;
      const nameSize = fitFontSize(ctx, values.recipient, { weight: '700', style: 'italic', family: 'Georgia, "Times New Roman", serif', maxWidth: 960, maxSize: 70, minSize: 28 });
      ctx.font = `italic 700 ${nameSize}px Georgia, "Times New Roman", serif`;
      ctx.fillText(values.recipient, W / 2, y);
      y += Math.round(nameSize * 0.85) + 22;
      // Filet
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 180, y);
      ctx.lineTo(W / 2 + 180, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(W / 2, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      y += 46;
      // Motif
      ctx.fillStyle = theme.ink;
      ctx.font = '400 25px Georgia, "Times New Roman", serif';
      const reasonLines = wrapCanvasLines(ctx, values.reason, 800, 4);
      const reasonStart = Math.max(y, 520);
      drawWrappedCenter(ctx, reasonLines, W / 2, reasonStart, 36, 4);
      // Bas de page
      const bottomY = 716;
      ctx.strokeStyle = theme.ink;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.5;
      if (values.showDate) {
        ctx.beginPath();
        ctx.moveTo(110, bottomY + 16);
        ctx.lineTo(400, bottomY + 16);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(W - 420, bottomY + 16);
      ctx.lineTo(W - 110, bottomY + 16);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = theme.muted;
      ctx.font = '400 18px Georgia, "Times New Roman", serif';
      if (values.showDate) {
        const dateText = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
        ctx.fillText(`Fait à Boussole-Ville, le ${dateText}`, 255, bottomY + 42);
      }
      const signerSize = fitFontSize(ctx, values.signer, { weight: '700', style: 'italic', family: 'Georgia, "Times New Roman", serif', maxWidth: 300, maxSize: 24, minSize: 14 });
      ctx.fillStyle = theme.ink;
      ctx.font = `italic 700 ${signerSize}px Georgia, "Times New Roman", serif`;
      ctx.fillText(values.signer, W - 265, bottomY + 44);
      ctx.fillStyle = theme.muted;
      ctx.font = '400 15px Georgia, "Times New Roman", serif';
      ctx.fillText('Signature (très) officielle', W - 265, bottomY + 68);
      // Sceau
      const sealX = W / 2;
      const sealY = 694;
      ctx.beginPath();
      ctx.arc(sealX, sealY, 56, 0, Math.PI * 2);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sealX, sealY, 45, 0, Math.PI * 2);
      ctx.strokeStyle = theme.bg;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = theme.bg;
      ctx.font = '700 42px Georgia, "Times New Roman", serif';
      ctx.fillText('★', sealX, sealY + 3);
      // Mention fictive
      ctx.fillStyle = theme.muted;
      ctx.font = 'italic 400 16px Georgia, "Times New Roman", serif';
      ctx.fillText('Document 100 % fictif et humoristique — aucune valeur officielle, mais beaucoup de fierté.', W / 2, H - 76);
    }
    function persist() {
      const values = readValues();
      savePrefs('useless-certificate-generator', values);
    }
    function scheduleDraw() {
      clearTimeout(timer);
      timer = setTimeout(() => { draw(); persist(); }, 100);
    }
    function applyValues(values) {
      const merged = { ...CERT_DEFAULT, ...(values && typeof values === 'object' ? values : {}) };
      q('recipient').value = String(merged.recipient).slice(0, 48);
      q('title').value = String(merged.title).slice(0, 90);
      q('reason').value = String(merged.reason).slice(0, 260);
      q('signer').value = String(merged.signer).slice(0, 60);
      q('theme').value = CERT_THEMES[merged.theme] ? merged.theme : 'parchemin';
      q('showDate').checked = merged.showDate !== false;
      presetSel.value = '';
    }
    root.querySelectorAll('[data-cert]').forEach((control) => {
      if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(control.tagName)) return;
      const eventName = control.tagName === 'SELECT' || control.type === 'checkbox' ? 'change' : 'input';
      control.addEventListener(eventName, () => { if (control === presetSel) return; scheduleDraw(); });
    });
    presetSel.addEventListener('change', () => {
      if (presetSel.value === '') return;
      const preset = CERT_PRESETS[Number(presetSel.value)];
      if (!preset) return;
      q('title').value = preset.title;
      q('reason').value = preset.reason;
      draw();
      persist();
      setStatus(status, `Titre et motif chargés : « ${preset.title} ». Ajustez-les librement.`, 'success');
    });
    q('download').addEventListener('click', async () => {
      q('download').disabled = true;
      try {
        draw();
        persist();
        const filename = `certificat-${safeBaseName(q('recipient').value, 'certificat')}.png`;
        await saveCanvasPng(canvas, filename);
        showToast('Certificat téléchargé');
        setStatus(status, `Certificat exporté en PNG (1200 × 850 px) : ${filename}.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Export PNG impossible dans ce navigateur.', 'error');
      } finally {
        q('download').disabled = false;
      }
    });
    q('copy').addEventListener('click', () => {
      const values = readValues();
      const text = [`CERTIFICAT — ${values.title}`, '', `Décerné à : ${values.recipient}`, `Motif : ${values.reason}`, `Signé par : ${values.signer}`, '', 'Document 100 % fictif et humoristique — aucune valeur officielle.'].join('\n');
      copyText(text, q('copy'));
    });
    q('reset').addEventListener('click', () => {
      clearTimeout(timer);
      clearPrefs('useless-certificate-generator');
      applyValues(CERT_DEFAULT);
      draw();
      setStatus(status, 'Certificat réinitialisé.', 'success');
    });
    applyValues(loadPrefs('useless-certificate-generator', null));
    draw();
    return () => { clearTimeout(timer); };
  },
};

/* ==========================================================================
   3. Conspiracy Board — tableau d’enquête fictif
   ========================================================================== */

export const BOARD_W = 1000;
export const BOARD_H = 640;
export const BOARD_DEFAULT_TITLE = 'La disparition du dernier biscuit';
export const boardDefaultState = () => ({
  title: BOARD_DEFAULT_TITLE,
  items: [
    { id: 'n1', type: 'note', x: 50, y: 50, text: '23 h 14 : le dernier biscuit du paquet disparaît du placard.' },
    { id: 'n2', type: 'note', x: 400, y: 36, text: 'Le chat dormait… mais avait des miettes sur la moustache.' },
    { id: 'n3', type: 'note', x: 760, y: 130, text: 'Témoin clé : le grille-pain n’a rien vu.' },
    { id: 'n4', type: 'note', x: 250, y: 340, text: 'Piste : une chaise déplacée près du comptoir.' },
    { id: 'n5', type: 'note', x: 600, y: 380, text: 'Conclusion : coupable probable = faim de minuit.' },
  ],
  links: [
    { from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }, { from: 'n1', to: 'n4' }, { from: 'n2', to: 'n5' }, { from: 'n4', to: 'n5' },
  ],
});
export const BOARD_QUOTES = [
  'Le tableau ne ment jamais… sauf quand il invente.',
  'Chaque note rapproche (un peu) de la vérité.',
  'Une nouvelle piste, encore plus absurde que la précédente.',
  'L’enquête avance. Le biscuit, lui, reste introuvable.',
];

export const funLabTools2 = [
  uselessCertificateGenerator,
];
