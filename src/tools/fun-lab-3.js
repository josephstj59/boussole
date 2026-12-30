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
import { loadImg, wrapCanvasLines, saveCanvasPng } from './fun-lab.js';
import { BOARD_W, BOARD_H, BOARD_DEFAULT_TITLE, boardDefaultState, BOARD_QUOTES } from './fun-lab-2.js';

const conspiracyBoard = {
  id: 'conspiracy-board',
  title: 'Conspiracy Board',
  category: 'Jeux et divertissement',
  icon: 'Map',
  accent: 'red',
  description: 'Créez un tableau d’enquête fictif et humoristique : notes déplaçables, photos, liens rouges entre les indices et export en PNG. Aucune théorie réelle, promis.',
  keywords: ['enquête', 'tableau', 'conspiration', 'indices', 'liens', 'notes', 'mystère', 'fictif', 'humour', 'conspiracy board', 'detective', 'polar'],
  render() {
    return `
      <div class="tool-grid">
        <div class="tool-form">
          <div class="field">
            <label for="csb-title">Titre de l’enquête (fictive)</label>
            <input class="input" id="csb-title" type="text" maxlength="70" value="${escapeHtml(BOARD_DEFAULT_TITLE)}" autocomplete="off" data-board="title" />
          </div>
          <div class="inline-actions">
            <button type="button" class="btn btn--ink btn--sm" data-board="add-note">${icon('Plus')}<span>Ajouter une note</span></button>
            <label class="btn btn--ghost btn--sm lab-file-btn" for="csb-image">${icon('ImagePlus')}<span>Ajouter une image</span><input type="file" id="csb-image" accept="image/*" hidden /></label>
            <button type="button" class="btn btn--ghost btn--sm" data-board="export">${icon('Download')}<span>Exporter en PNG</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-board="clear">${icon('Trash2')}<span>Tout effacer</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-board="reset">${icon('RotateCcw')}<span>Réinitialiser</span></button>
          </div>
          <p class="plus-status" data-board="status" role="status" aria-live="polite">Faites glisser les notes et les photos. Cliquez sur « Relier » sur deux éléments pour les relier.</p>
          <div class="note note--warn">${icon('TriangleAlert')}<p><strong>Enquête 100 % fictive et humoristique :</strong> ne l’utilisez pas pour accuser quelqu’un de réel (surtout pas le chat). Les notes et images restent dans votre navigateur ; les images ajoutées y sont réduites et enregistrées localement pour retrouver votre tableau.</p></div>
        </div>
        <aside class="result-card result-card--wide" aria-live="polite">
          <div class="result-head"><span class="result-label">Tableau d’enquête</span><span class="result-badge" data-board="badge">0 élément</span></div>
          <div class="lab-board" data-board="board">
            <svg class="lab-board__lines" data-board="lines" viewBox="0 0 ${BOARD_W} ${BOARD_H}" preserveAspectRatio="none" aria-hidden="true"></svg>
            <div class="lab-board__items" data-board="items"></div>
            <p class="lab-board__empty" data-board="empty" hidden>Tableau vide : ajoutez une note ou une image.</p>
            <div class="lab-board__caption" aria-hidden="true">${icon('Pin')} Dossier n° 047 · pièces à conviction (entièrement inventées)</div>
          </div>
        </aside>
      </div>`;
  },
  init(root) {
    const q = (name) => root.querySelector(`[data-board="${name}"]`);
    const titleInput = q('title');
    const board = q('board');
    const lines = q('lines');
    const itemsEl = q('items');
    const emptyEl = q('empty');
    const badge = q('badge');
    const status = q('status');
    const imageInput = root.querySelector('#csb-image');
    let state = boardDefaultState();
    let linkingFrom = null;
    let drag = null;
    let drawFrame = 0;
    let resizeObserver = null;

    function newId() {
      return `i${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
    }
    function persist() {
      savePrefs('conspiracy-board', state);
    }
    function itemById(id) { return state.items.find((item) => item.id === id) || null; }

    function renderItems() {
      itemsEl.innerHTML = state.items.map((item, index) => {
        const linking = linkingFrom === item.id;
        const linked = linkingFrom && linkingFrom !== item.id;
        const left = `${(item.x / BOARD_W) * 100}%`;
        const top = `${(item.y / BOARD_H) * 100}%`;
        const controls = `<div class="lab-board-item__bar">
            <span class="lab-board-item__num" title="${item.type === 'image' ? 'Photo' : 'Note'}">${item.type === 'image' ? icon('Image') : `#${index + 1}`}</span>
            <span class="lab-board-item__tools">
              <button type="button" class="lab-board-btn${linking ? ' is-active' : ''}" data-board-link="${item.id}" aria-label="Relier cet élément" title="${linking ? 'Annuler le lien' : 'Relier à un autre élément'}">${icon('Link2')}</button>
              <button type="button" class="lab-board-btn" data-board-delete="${item.id}" aria-label="Supprimer cet élément" title="Supprimer">${icon('Trash2')}</button>
            </span>
          </div>`;
        if (item.type === 'image') {
          return `<div class="lab-board-item is-image${linking ? ' is-linking' : ''}${linked ? ' is-link-target' : ''}" data-board-item="${item.id}" style="left:${left};top:${top}">${controls}<img src="${item.dataUrl}" alt="Photo ajoutée au tableau (${index + 1})" draggable="false" /></div>`;
        }
        return `<div class="lab-board-item is-note${linking ? ' is-linking' : ''}${linked ? ' is-link-target' : ''}" data-board-item="${item.id}" style="left:${left};top:${top}">${controls}<textarea class="lab-board-note" rows="3" maxlength="220" aria-label="Texte de la note ${index + 1}" data-board-text="${item.id}" placeholder="Votre indice…">${escapeHtml(item.text || '')}</textarea></div>`;
      }).join('');
      emptyEl.hidden = state.items.length > 0;
      badge.textContent = `${state.items.length} élément${state.items.length > 1 ? 's' : ''} · ${state.links.length} lien${state.links.length > 1 ? 's' : ''}`;
      scheduleDrawLines();
    }
    function drawLines() {
      drawFrame = 0;
      const boardRect = board.getBoundingClientRect();
      if (!boardRect.width) return;
      const centerOf = (id) => {
        const el = itemsEl.querySelector(`[data-board-item="${id}"]`);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return {
          x: ((rect.left + rect.width / 2 - boardRect.left) / boardRect.width) * BOARD_W,
          y: ((rect.top + rect.height / 2 - boardRect.top) / boardRect.height) * BOARD_H,
        };
      };
      const parts = [];
      for (const link of state.links) {
        const a = centerOf(link.from);
        const b = centerOf(link.to);
        if (!a || !b) continue;
        parts.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="rgba(0,0,0,0.28)" stroke-width="7" stroke-linecap="round" />`);
        parts.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="#d7263d" stroke-width="4" stroke-linecap="round" />`);
      }
      lines.innerHTML = parts.join('');
    }
    function scheduleDrawLines() {
      if (drawFrame) return;
      drawFrame = requestAnimationFrame(drawLines);
    }

    titleInput.addEventListener('input', () => {
      state.title = titleInput.value.slice(0, 70);
      persist();
    });
    q('add-note').addEventListener('click', () => {
      if (state.items.length >= 20) { setStatus(status, 'Le tableau est limité à 20 éléments pour rester lisible.', 'error'); return; }
      const note = { id: newId(), type: 'note', x: 60 + Math.round(Math.random() * 620), y: 60 + Math.round(Math.random() * 400), text: 'Nouvelle piste…' };
      state.items.push(note);
      linkingFrom = null;
      renderItems();
      persist();
      const textarea = itemsEl.querySelector(`[data-board-text="${note.id}"]`);
      textarea?.focus();
      textarea?.select();
      setStatus(status, BOARD_QUOTES[Math.floor(Math.random() * BOARD_QUOTES.length)], 'success');
    });
    imageInput.addEventListener('change', async () => {
      const file = imageInput.files?.[0];
      if (!file) return;
      if (state.items.length >= 20) { setStatus(status, 'Le tableau est limité à 20 éléments pour rester lisible.', 'error'); imageInput.value = ''; return; }
      if (file.size > 10 * 1024 * 1024) { setStatus(status, `« ${file.name} » dépasse 10 Mo : utilisez une image plus légère.`, 'error'); imageInput.value = ''; return; }
      let url = '';
      try {
        url = URL.createObjectURL(file);
        const image = await loadImg(url);
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const w = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        state.items.push({ id: newId(), type: 'image', x: 80 + Math.round(Math.random() * 560), y: 60 + Math.round(Math.random() * 360), dataUrl });
        linkingFrom = null;
        renderItems();
        persist();
        setStatus(status, 'Photo ajoutée au tableau (réduite à 320 px et stockée uniquement dans ce navigateur).', 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Ajout de l’image impossible.', 'error');
      } finally {
        if (url) URL.revokeObjectURL(url);
        imageInput.value = '';
      }
    });
    itemsEl.addEventListener('input', (event) => {
      const textarea = event.target.closest('[data-board-text]');
      if (!textarea) return;
      const item = itemById(textarea.dataset.boardText);
      if (!item) return;
      item.text = textarea.value.slice(0, 220);
      persist();
      scheduleDrawLines();
    });
    function handleRelink(id) {
      if (!linkingFrom) {
        linkingFrom = id;
        renderItems();
        persist();
        setStatus(status, 'Élément sélectionné : cliquez sur l’icône « Relier » d’un second élément pour tracer un lien rouge (ou sur la même icône pour annuler).', 'success');
        return;
      }
      if (linkingFrom === id) {
        linkingFrom = null;
        renderItems();
        setStatus(status, 'Lien annulé.');
        return;
      }
      const exists = state.links.some((link) => (link.from === linkingFrom && link.to === id) || (link.from === id && link.to === linkingFrom));
      if (!exists) state.links.push({ from: linkingFrom, to: id });
      linkingFrom = null;
      renderItems();
      persist();
      setStatus(status, exists ? 'Ces deux éléments étaient déjà reliés.' : 'Lien rouge ajouté entre les deux éléments.', exists ? '' : 'success');
    }
    itemsEl.addEventListener('click', (event) => {
      const linkBtn = event.target.closest('[data-board-link]');
      if (linkBtn) { handleRelink(linkBtn.dataset.boardLink); return; }
      const deleteBtn = event.target.closest('[data-board-delete]');
      if (deleteBtn) {
        const id = deleteBtn.dataset.boardDelete;
        state.items = state.items.filter((item) => item.id !== id);
        state.links = state.links.filter((link) => link.from !== id && link.to !== id);
        if (linkingFrom === id) linkingFrom = null;
        renderItems();
        persist();
        setStatus(status, 'Élément supprimé (ainsi que ses liens).', 'success');
      }
    });
    // Glisser-déposer des éléments (souris, doigt, stylet)
    itemsEl.addEventListener('pointerdown', (event) => {
      if (event.target.closest('textarea, button, input, label')) return;
      const el = event.target.closest('[data-board-item]');
      if (!el) return;
      const item = itemById(el.dataset.boardItem);
      if (!item) return;
      event.preventDefault();
      const rect = board.getBoundingClientRect();
      drag = {
        id: item.id, pointerId: event.pointerId,
        startX: event.clientX, startY: event.clientY, originX: item.x, originY: item.y,
        scaleX: BOARD_W / Math.max(1, rect.width), scaleY: BOARD_H / Math.max(1, rect.height),
      };
      el.classList.add('is-dragging');
      try { el.setPointerCapture?.(event.pointerId); } catch { /* ignoré */ }
    });
    itemsEl.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const item = itemById(drag.id);
      if (!item) return;
      const el = itemsEl.querySelector(`[data-board-item="${drag.id}"]`);
      if (!el) return;
      item.x = clamp(Math.round(drag.originX + (event.clientX - drag.startX) * drag.scaleX), 0, BOARD_W - 130);
      item.y = clamp(Math.round(drag.originY + (event.clientY - drag.startY) * drag.scaleY), 0, BOARD_H - 90);
      el.style.left = `${(item.x / BOARD_W) * 100}%`;
      el.style.top = `${(item.y / BOARD_H) * 100}%`;
      scheduleDrawLines();
    });
    function endDrag(event) {
      if (!drag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
      const el = itemsEl.querySelector(`[data-board-item="${drag.id}"]`);
      el?.classList.remove('is-dragging');
      drag = null;
      persist();
      scheduleDrawLines();
    }
    itemsEl.addEventListener('pointerup', endDrag);
    itemsEl.addEventListener('pointercancel', endDrag);
    itemsEl.addEventListener('lostpointercapture', () => { if (drag) { drag = null; scheduleDrawLines(); } });

    q('clear').addEventListener('click', () => {
      state = { title: titleInput.value.slice(0, 70), items: [], links: [] };
      linkingFrom = null;
      renderItems();
      persist();
      setStatus(status, 'Tableau effacé. Ajoutez une note ou une image pour recommencer l’enquête.', 'success');
    });
    q('reset').addEventListener('click', () => {
      state = boardDefaultState();
      titleInput.value = state.title;
      linkingFrom = null;
      clearPrefs('conspiracy-board');
      renderItems();
      persist();
      setStatus(status, 'Enquête réinitialisée avec le dossier d’origine (entièrement fictif).', 'success');
    });

    q('export').addEventListener('click', async () => {
      if (!state.items.length) { setStatus(status, 'Le tableau est vide : ajoutez au moins une note avant de l’exporter.', 'error'); return; }
      const button = q('export');
      button.disabled = true;
      try {
        const header = 86;
        const width = BOARD_W;
        const height = BOARD_H + header;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        // Fond liège
        ctx.fillStyle = '#c99a63';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        for (let i = 0; i < 140; i += 1) {
          const rx = (i * 173) % width;
          const ry = (i * 97) % height;
          ctx.beginPath();
          ctx.arc(rx, ry, 2 + (i % 3), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#2a1c0e';
        ctx.fillRect(0, 0, width, header);
        ctx.fillStyle = '#f6ecd8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = '700 26px Georgia, serif';
        ctx.fillText(`Dossier : ${state.title || 'Enquête sans titre'}`.slice(0, 64), 28, 34);
        ctx.font = '400 15px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillStyle = '#d8c6a4';
        ctx.fillText('Tableau d’enquête 100 % fictif et humoristique — Boussole', 28, 62);
        // Liens
        const sizes = new Map();
        state.items.forEach((item) => sizes.set(item.id, item.type === 'image' ? { w: 170, h: 120 } : { w: 170, h: 104 }));
        ctx.lineCap = 'round';
        state.links.forEach((link) => {
          const a = itemById(link.from);
          const b = itemById(link.to);
          if (!a || !b) return;
          const sa = sizes.get(a.id);
          const sb = sizes.get(b.id);
          ctx.beginPath();
          ctx.moveTo(a.x + sa.w / 2, header + a.y + sa.h / 2);
          ctx.lineTo(b.x + sb.w / 2, header + b.y + sb.h / 2);
          ctx.strokeStyle = 'rgba(0,0,0,0.28)';
          ctx.lineWidth = 7;
          ctx.stroke();
          ctx.strokeStyle = '#d7263d';
          ctx.lineWidth = 4;
          ctx.stroke();
        });
        // Images décodées
        const imageMap = new Map();
        await Promise.all(state.items.filter((item) => item.type === 'image').map(async (item) => {
          try { imageMap.set(item.id, await loadImg(item.dataUrl)); } catch { /* image ignorée */ }
        }));
        // Éléments
        const notesColors = ['#fff3a3', '#ffd6a5', '#c7f0c2', '#bfe3ff', '#f8c8dc'];
        state.items.forEach((item, index) => {
          const size = sizes.get(item.id);
          const x = item.x;
          const y = header + item.y;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.3)';
          ctx.shadowBlur = 12;
          ctx.shadowOffsetY = 5;
          if (item.type === 'image') {
            ctx.fillStyle = '#fffdf8';
            ctx.fillRect(x, y, size.w, size.h);
            ctx.restore();
            ctx.save();
            ctx.beginPath();
            ctx.rect(x + 7, y + 7, size.w - 14, size.h - 20);
            ctx.clip();
            const image = imageMap.get(item.id);
            if (image) {
              const scale = Math.max((size.w - 14) / image.naturalWidth, (size.h - 20) / image.naturalHeight);
              const dw = image.naturalWidth * scale;
              const dh = image.naturalHeight * scale;
              ctx.drawImage(image, x + 7 + ((size.w - 14) - dw) / 2, y + 7 + ((size.h - 20) - dh) / 2, dw, dh);
            } else {
              ctx.fillStyle = '#e8e0d0';
              ctx.fillRect(x + 7, y + 7, size.w - 14, size.h - 20);
            }
            ctx.restore();
            ctx.strokeStyle = 'rgba(0,0,0,0.12)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, size.w - 1, size.h - 1);
          } else {
            ctx.fillStyle = notesColors[index % notesColors.length];
            ctx.fillRect(x, y, size.w, size.h);
            ctx.restore();
            ctx.fillStyle = '#2b2418';
            ctx.font = '600 13px "Comic Sans MS", "Segoe Print", system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            const lines = wrapCanvasLines(ctx, item.text || '', size.w - 20, 4);
            lines.forEach((line, lineIndex) => ctx.fillText(line, x + 10, y + 12 + lineIndex * 18));
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.beginPath();
            ctx.arc(x + size.w / 2, y + 5, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        ctx.fillStyle = 'rgba(42,28,14,0.72)';
        ctx.font = '400 14px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('Enquête fictive — Boussole', width - 18, height - 14);
        await saveCanvasPng(canvas, `tableau-enquete-${safeBaseName(state.title, 'fictif')}.png`);
        showToast('Tableau exporté en PNG');
        setStatus(status, 'Tableau exporté en PNG (les notes sont raccourcies à 4 lignes sur l’image).', 'success');
      } catch (error) {
        setStatus(status, error?.message || 'Export PNG impossible dans ce navigateur.', 'error');
      } finally {
        button.disabled = false;
      }
    });

    const saved = loadPrefs('conspiracy-board', null);
    if (saved && typeof saved === 'object' && Array.isArray(saved.items) && Array.isArray(saved.links)) {
      const items = saved.items
        .filter((item) => item && (item.type === 'note' || item.type === 'image') && Number.isFinite(Number(item.x)) && Number.isFinite(Number(item.y)))
        .slice(0, 20)
        .map((item) => (item.type === 'image' && typeof item.dataUrl !== 'string'
          ? null
          : { id: String(item.id || newId()), type: item.type, x: clamp(Math.round(Number(item.x)), 0, BOARD_W - 130), y: clamp(Math.round(Number(item.y)), 0, BOARD_H - 90), ...(item.type === 'image' ? { dataUrl: item.dataUrl } : { text: String(item.text || '').slice(0, 220) }) }))
        .filter(Boolean);
      const ids = new Set(items.map((item) => item.id));
      const links = saved.links.filter((link) => link && ids.has(link.from) && ids.has(link.to) && link.from !== link.to).slice(0, 60);
      state = { title: typeof saved.title === 'string' ? saved.title.slice(0, 70) : BOARD_DEFAULT_TITLE, items, links };
    }
    titleInput.value = state.title;
    renderItems();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => scheduleDrawLines());
      resizeObserver.observe(board);
    }
    window.addEventListener('resize', scheduleDrawLines);
    return () => {
      if (drawFrame) cancelAnimationFrame(drawFrame);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', scheduleDrawLines);
    };
  },
};

/* ==========================================================================
   4. Fake Wanted Generator
   ========================================================================== */

export const WANTED_THEMES = {
  western: { label: 'Affiche western', bg: '#e9d6ad', paper: '#f3e5c3', ink: '#3a2410', accent: '#8a2b16', soft: '#d9c291', muted: '#6b4d2c', stamp: '#b3261e' },
  neon: { label: 'Néon nocturne', bg: '#140f2e', paper: '#1c1640', ink: '#f5f0ff', accent: '#ffb703', soft: '#3a2b72', muted: '#b9b0dd', stamp: '#ff4d8d' },
  presse: { label: 'Vieux journal', bg: '#ece8df', paper: '#f7f4ec', ink: '#161616', accent: '#161616', soft: '#d4cfc2', muted: '#55524b', stamp: '#b3261e' },
};
export const WANTED_DEFAULT = {
  name: 'Le Mystérieux Voleur de Chaussettes', crime: 'Vol de chaussettes dépareillées en série (avec préméditation)',
  reward: '1 000 000 de mercis', city: 'Boussole-Ville', signs: 'Sourire en coin, toujours une chaussette dépareillée, ne résiste pas à un tiroir entrouvert',
  theme: 'western',
};
export const WANTED_CRIMES = [
  'Vol de chaussettes dépareillées en série (avec préméditation)',
  'Revente illégale de blagues de bureau',
  'Grignotage nocturne du dernier biscuit',
  'Abus de « vu » sur les messages de groupe',
  'Détournement de la dernière part de pizza',
  'Stationnement prolongé devant la machine à café',
];

export const funLabTools3 = [
  conspiracyBoard,
];
