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
import { loadImg, wrapCanvasLines, fitFontSize, drawWrappedCenter, saveCanvasPng } from './fun-lab.js';
import { WANTED_THEMES, WANTED_DEFAULT, WANTED_CRIMES } from './fun-lab-3.js';

const fakeWantedGenerator = {
  id: 'fake-wanted-generator',
  title: 'Fake Wanted Generator',
  category: 'Jeux et divertissement',
  icon: 'Stamp',
  accent: 'yellow',
  description: 'Créez une affiche de « recherche » humoristique et fictive : nom, délit, récompense, photo ou silhouette, thème et export PNG prêt à partager.',
  keywords: ['wanted', 'affiche', 'recherché', 'fictif', 'humour', 'far west', 'avis', 'recherche', 'fake wanted', 'blague', 'poster'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="fwg-name">Nom du « recherché »</label>
            <input class="input" id="fwg-name" type="text" maxlength="48" value="${escapeHtml(WANTED_DEFAULT.name)}" autocomplete="off" data-wanted="name" />
          </div>
          <div class="field">
            <label for="fwg-crime">Délit (absurde de préférence)</label>
            <input class="input" id="fwg-crime" type="text" maxlength="110" value="${escapeHtml(WANTED_DEFAULT.crime)}" autocomplete="off" data-wanted="crime" />
          </div>
          <div class="field">
            <label for="fwg-crime-idea">Idées de délits</label>
            <div class="select-wrap"><select class="select" id="fwg-crime-idea" data-wanted="crimeIdea">
              <option value="">— Choisir une idée —</option>
              ${WANTED_CRIMES.map((crime, index) => `<option value="${index}">${escapeHtml(crime)}</option>`).join('')}
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="control-grid">
            <div class="field">
              <label for="fwg-reward">Récompense</label>
              <input class="input" id="fwg-reward" type="text" maxlength="40" value="${escapeHtml(WANTED_DEFAULT.reward)}" autocomplete="off" data-wanted="reward" />
            </div>
            <div class="field">
              <label for="fwg-city">Ville</label>
              <input class="input" id="fwg-city" type="text" maxlength="30" value="${escapeHtml(WANTED_DEFAULT.city)}" autocomplete="off" data-wanted="city" />
            </div>
          </div>
          <div class="field">
            <label for="fwg-signs">Signes particuliers</label>
            <input class="input" id="fwg-signs" type="text" maxlength="110" value="${escapeHtml(WANTED_DEFAULT.signs)}" autocomplete="off" data-wanted="signs" />
          </div>
          <div class="field">
            <label for="fwg-theme">Style de l’affiche</label>
            <div class="select-wrap"><select class="select" id="fwg-theme" data-wanted="theme">
              ${Object.entries(WANTED_THEMES).map(([key, theme]) => `<option value="${key}">${escapeHtml(theme.label)}</option>`).join('')}
            </select>${icon('ChevronDown')}</div>
          </div>
          <div class="lab-toolbar">
            <label class="btn btn--ghost btn--sm lab-file-btn" for="fwg-photo">${icon('ImagePlus')}<span>Ajouter une photo (facultatif)</span><input type="file" id="fwg-photo" accept="image/*" hidden /></label>
            <button type="button" class="btn btn--ghost btn--sm" data-wanted="remove-photo" hidden>${icon('X')}<span>Retirer la photo</span></button>
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink" data-wanted="download">${icon('Download')}<span>Télécharger le PNG</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-wanted="copy">${icon('Copy')}<span>Copier l’avis</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-wanted="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-wanted="status" role="status" aria-live="polite">Modifiez les champs : l’affiche se met à jour.</p>
          <div class="note note--warn">${icon('TriangleAlert')}<p><strong>Humour uniquement :</strong> cette affiche est fictive et ne désigne aucune personne réelle. La mention « FICTIF » est imprimée sur l’image ; ne l’utilisez pas pour harceler ou signaler quelqu’un. La photo reste dans votre navigateur (réduite et enregistrée localement).</p></div>
        </div>
        <aside class="result-card result-card--wide" aria-live="polite">
          <div class="result-head"><span class="result-label">Aperçu de l’affiche</span><span class="result-badge" data-wanted="badge">800 × 1100 px</span></div>
          <canvas class="lab-canvas lab-canvas--poster" data-wanted="canvas" width="800" height="1100" aria-label="Aperçu de l’affiche de recherche humoristique"></canvas>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-wanted="${name}"]`);
    const canvas = q('canvas');
    const ctx = canvas.getContext('2d');
    const status = q('status');
    const crimeIdea = q('crimeIdea');
    const fileInput = root.querySelector('#fwg-photo');
    const removeBtn = q('remove-photo');
    let photoDataUrl = '';
    let photoImg = null;
    let timer = 0;

    function readValues() {
      return {
        name: q('name').value.trim().slice(0, 48) || 'Personnage mystère',
        crime: q('crime').value.trim().slice(0, 110) || 'Délit mystérieux (probablement le dernier biscuit)',
        reward: q('reward').value.trim().slice(0, 40) || 'Un grand merci',
        city: q('city').value.trim().slice(0, 30) || 'Boussole-Ville',
        signs: q('signs').value.trim().slice(0, 110) || 'Aucun signe particulier, ce qui est très suspect',
        theme: WANTED_THEMES[q('theme').value] ? q('theme').value : 'western',
      };
    }
    function drawPoster() {
      const values = readValues();
      const theme = WANTED_THEMES[values.theme];
      const W = 800;
      const H = 1100;
      const sans = '"Arial Black", Impact, system-ui, sans-serif';
      const serif = 'Georgia, "Times New Roman", serif';
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);
      // Texture papier
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = theme.soft;
      for (let i = 0; i < 90; i += 1) {
        const x = (i * 197) % W;
        const y = (i * 131) % H;
        ctx.fillRect(x, y, 2 + (i % 4), 2 + (i % 3));
      }
      ctx.restore();
      // Cadres
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 12;
      ctx.strokeRect(22, 22, W - 44, H - 44);
      ctx.lineWidth = 3;
      ctx.strokeRect(42, 42, W - 84, H - 84);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // En-tête
      ctx.fillStyle = theme.ink;
      ctx.font = `600 20px ${serif}`;
      ctx.fillText('AVIS DE RECHERCHE  ·  AFFICHE 100 % FICTIVE', W / 2, 78);
      // RECHERCHÉ
      let titleSize = 112;
      ctx.font = `900 ${titleSize}px ${sans}`;
      while (ctx.measureText('RECHERCHÉ').width > W - 150 && titleSize > 60) {
        titleSize -= 4;
        ctx.font = `900 ${titleSize}px ${sans}`;
      }
      ctx.fillStyle = theme.accent;
      ctx.fillText('RECHERCHÉ', W / 2, 172);
      // Délit
      ctx.fillStyle = theme.muted;
      ctx.font = `italic 400 22px ${serif}`;
      ctx.fillText('pour', W / 2, 234);
      ctx.fillStyle = theme.ink;
      ctx.font = `italic 700 28px ${serif}`;
      const crimeLines = wrapCanvasLines(ctx, values.crime, 660, 2);
      drawWrappedCenter(ctx, crimeLines, W / 2, 268, 34, 2);
      // Photo
      const px = 170;
      const py = 338;
      const pw = 460;
      const ph = 376;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = theme.paper;
      ctx.fillRect(px - 14, py - 14, pw + 28, ph + 28);
      ctx.restore();
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 5;
      ctx.strokeRect(px - 14, py - 14, pw + 28, ph + 28);
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, ph);
      ctx.clip();
      ctx.fillStyle = theme.soft;
      ctx.fillRect(px, py, pw, ph);
      if (photoImg) {
        const scale = Math.max(pw / photoImg.naturalWidth, ph / photoImg.naturalHeight);
        const dw = photoImg.naturalWidth * scale;
        const dh = photoImg.naturalHeight * scale;
        ctx.drawImage(photoImg, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
      } else {
        // Silhouette mystère
        ctx.fillStyle = theme.muted;
        ctx.beginPath();
        ctx.arc(px + pw / 2, py + 138, 68, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(px + pw / 2, py + ph + 30, 150, 150, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = theme.soft;
        ctx.font = `900 92px ${sans}`;
        ctx.fillText('?', px + pw / 2, py + 144);
      }
      ctx.restore();
      // Bandeau nom
      ctx.fillStyle = theme.accent;
      ctx.fillRect(64, 752, W - 128, 74);
      ctx.fillStyle = theme.bg;
      const nameSize = fitFontSize(ctx, values.name, { weight: '900', family: sans, maxWidth: W - 170, maxSize: 42, minSize: 20 });
      ctx.font = `900 ${nameSize}px ${sans}`;
      ctx.fillText(values.name, W / 2, 790);
      // Signes particuliers
      ctx.fillStyle = theme.muted;
      ctx.font = `700 15px ${sans}`;
      ctx.fillText('SIGNES PARTICULIERS', W / 2, 852);
      ctx.fillStyle = theme.ink;
      ctx.font = `italic 400 21px ${serif}`;
      const signLines = wrapCanvasLines(ctx, values.signs, 640, 2);
      drawWrappedCenter(ctx, signLines, W / 2, 880, 26, 2);
      // Récompense
      ctx.fillStyle = theme.muted;
      ctx.font = `700 17px ${sans}`;
      ctx.fillText('RÉCOMPENSE', W / 2, 950);
      ctx.fillStyle = theme.accent;
      const rewardSize = fitFontSize(ctx, values.reward, { weight: '900', family: sans, maxWidth: W - 160, maxSize: 44, minSize: 22 });
      ctx.font = `900 ${rewardSize}px ${sans}`;
      ctx.fillText(values.reward, W / 2, 996);
      // Pied
      ctx.fillStyle = theme.muted;
      ctx.font = `400 16px ${serif}`;
      const dateText = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      ctx.fillText(`${values.city} · ${dateText}`, W / 2, 1042);
      ctx.font = `italic 400 14px ${serif}`;
      ctx.fillText('Affiche humoristique et fictive — aucune vraie personne n’est recherchée (sauf le chat, peut-être).', W / 2, 1072);
      // Tampon FICTIF
      ctx.save();
      ctx.translate(W - 128, 118);
      ctx.rotate(-0.22);
      ctx.strokeStyle = theme.stamp;
      ctx.fillStyle = theme.stamp;
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.9;
      ctx.strokeRect(-86, -26, 172, 52);
      ctx.font = `900 30px ${sans}`;
      ctx.fillText('FICTIF', 0, 2);
      ctx.restore();
    }
    function persist() {
      savePrefs('fake-wanted-generator', { ...readValues(), photoDataUrl });
    }
    function scheduleDraw() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (photoDataUrl && (!photoImg || photoImg.dataset.src !== photoDataUrl)) {
          try {
            const img = await loadImg(photoDataUrl);
            img.dataset.src = photoDataUrl;
            photoImg = img;
          } catch { photoImg = null; }
        } else if (!photoDataUrl) photoImg = null;
        drawPoster();
        persist();
      }, 110);
    }
    function applyValues(values) {
      const merged = { ...WANTED_DEFAULT, ...(values && typeof values === 'object' ? values : {}) };
      q('name').value = String(merged.name).slice(0, 48);
      q('crime').value = String(merged.crime).slice(0, 110);
      q('reward').value = String(merged.reward).slice(0, 40);
      q('city').value = String(merged.city).slice(0, 30);
      q('signs').value = String(merged.signs).slice(0, 110);
      q('theme').value = WANTED_THEMES[merged.theme] ? merged.theme : 'western';
      crimeIdea.value = '';
    }
    root.querySelectorAll('[data-wanted]').forEach((control) => {
      if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(control.tagName)) return;
      const eventName = control.tagName === 'SELECT' ? 'change' : 'input';
      control.addEventListener(eventName, () => { if (control === crimeIdea) return; scheduleDraw(); });
    });
    crimeIdea.addEventListener('change', () => {
      if (crimeIdea.value === '') return;
      const crime = WANTED_CRIMES[Number(crimeIdea.value)];
      if (!crime) return;
      q('crime').value = crime;
      drawPoster();
      persist();
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) {
        setStatus(status, `« ${file.name} » dépasse 10 Mo : utilisez une photo plus légère.`, 'error');
        fileInput.value = '';
        return;
      }
      let url = '';
      try {
        url = URL.createObjectURL(file);
        const image = await loadImg(url);
        const size = 520;
        const scale = Math.min(1, size / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const w = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = h;
        tmp.getContext('2d').drawImage(image, 0, 0, w, h);
        photoDataUrl = tmp.toDataURL('image/jpeg', 0.85);
        photoImg = await loadImg(photoDataUrl);
        photoImg.dataset.src = photoDataUrl;
        removeBtn.hidden = false;
        drawPoster();
        persist();
        setStatus(status, 'Photo ajoutée à l’affiche (réduite à 520 px, stockée uniquement dans ce navigateur).', 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Lecture de la photo impossible.', 'error');
      } finally {
        if (url) URL.revokeObjectURL(url);
        fileInput.value = '';
      }
    });
    removeBtn.addEventListener('click', () => {
      photoDataUrl = '';
      photoImg = null;
      removeBtn.hidden = true;
      drawPoster();
      persist();
      setStatus(status, 'Photo retirée : la silhouette mystère reprend sa place.', 'success');
    });
    q('download').addEventListener('click', async () => {
      q('download').disabled = true;
      try {
        drawPoster();
        persist();
        const filename = `affiche-recherche-${safeBaseName(q('name').value, 'fictive')}.png`;
        await saveCanvasPng(canvas, filename);
        showToast('Affiche téléchargée');
        setStatus(status, `Affiche exportée en PNG (800 × 1100 px) : ${filename}.`, 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Export PNG impossible dans ce navigateur.', 'error');
      } finally {
        q('download').disabled = false;
      }
    });
    q('copy').addEventListener('click', () => {
      const v = readValues();
      copyText(`AVIS DE RECHERCHE (fictif et humoristique)\n\nRecherché : ${v.name}\nPour : ${v.crime}\nSignes particuliers : ${v.signs}\nRécompense : ${v.reward}\nLieu : ${v.city}\n\nAffiche 100 % fictive — pour rire uniquement.`, q('copy'));
    });
    q('reset').addEventListener('click', () => {
      clearTimeout(timer);
      photoDataUrl = '';
      photoImg = null;
      removeBtn.hidden = true;
      clearPrefs('fake-wanted-generator');
      applyValues(WANTED_DEFAULT);
      drawPoster();
      setStatus(status, 'Affiche réinitialisée.', 'success');
    });
    const saved = loadPrefs('fake-wanted-generator', null);
    applyValues(saved);
    if (saved && typeof saved.photoDataUrl === 'string' && saved.photoDataUrl.startsWith('data:image/')) {
      photoDataUrl = saved.photoDataUrl;
      removeBtn.hidden = false;
    }
    (async () => {
      if (photoDataUrl) {
        try {
          const img = await loadImg(photoDataUrl);
          img.dataset.src = photoDataUrl;
          photoImg = img;
        } catch { photoImg = null; }
      }
      drawPoster();
    })();
    return () => { clearTimeout(timer); };
  },
};

/* ==========================================================================
   5. Chaos Button
   ========================================================================== */

export const CHAOS_COLORS = ['#ff4d6d', '#ffb703', '#3a86ff', '#2ec4b6', '#9b5de5', '#ff7b00', '#06d6a0', '#f72585'];
export const CHAOS_EMOJIS = ['🎉', '✨', '💥', '🌀', '🪩', '🍕', '🦆', '🚀', '⭐', '🎈', '🍀', '👾', '🧨', '🎺'];
export const CHAOS_QUIPS = [
  'Les lois de la physique demandent une pause.', 'Un canard quelque part a hoché la tête.', 'Le chaos a été livré en temps et en heure.',
  'Aucune donnée n’a été envoyée, seulement des paillettes.', 'Effet 100 % local, 0 % utile, 100 % satisfaisant.', 'Le bouton a fait son travail : absolument rien de productif.',
  'Quelque part, une particule a changé d’avis.', 'Rapport sérieux : c’était très divertissant.',
];
export const CHAOS_VISUAL = [
  { id: 'confetti', label: 'Pluie de confettis' },
  { id: 'emojis', label: 'Bouffée d’émojis' },
  { id: 'bubbles', label: 'Bulles savonneuses' },
  { id: 'shake', label: 'Tremblement de scène' },
  { id: 'zoom', label: 'Zoom comique' },
  { id: 'hue', label: 'Virage psychédélique' },
  { id: 'letters', label: 'Explosion de lettres' },
];
export const CHAOS_SOUND = [
  { id: 'boing', label: 'Boing ressortissant' },
  { id: 'fanfare', label: 'Mini fanfare' },
  { id: 'pop', label: 'Pop bulle' },
  { id: 'whoosh', label: 'Whoosh cosmique' },
  { id: 'arpeggio', label: 'Arpège étincelant' },
  { id: 'kazoo', label: 'Kazoo approximatif' },
];

export const funLabTools4 = [
  fakeWantedGenerator,
];
