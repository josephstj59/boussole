import { icon, escapeHtml, copyText, showToast } from '../lib/ui.js';
import { callAI } from '../lib/ai.js';
import {
  AI_CATEGORY, formatAIText, recordAIUse, createStatusBanner, statusBannerHTML,
} from '../lib/ai-ui.js';
import { readDocumentFile, formatSize, DOC_ACCEPT, MAX_DOC_BYTES } from '../lib/doc-tools.js';

const STORAGE_KEY = 'boussole:ia-chat:v1';
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 8000;
const MAX_TOTAL_CHARS = 24000;
const MAX_DOC_CHARS = 6000;

const MODES = [
  { value: 'general', label: 'Question générale', placeholder: 'Posez votre question…' },
  { value: 'explain', label: 'Expliquer un sujet', placeholder: 'Quel sujet voulez-vous comprendre ?' },
  { value: 'summarize', label: 'Résumer un texte', placeholder: 'Collez le texte à résumer…' },
  { value: 'translate', label: 'Traduire', placeholder: 'Collez le texte à traduire…' },
  { value: 'correct', label: 'Corriger l’orthographe', placeholder: 'Collez le texte à corriger…' },
  { value: 'rephrase', label: 'Reformuler', placeholder: 'Collez le texte à reformuler…' },
  { value: 'ideas', label: 'Générer des idées', placeholder: 'Donnez le sujet : idées de repas, de cadeaux, de vidéos…' },
  { value: 'email', label: 'Écrire un e-mail', placeholder: 'À qui, pour quoi, quel ton ? Ajoutez les détails utiles.' },
  { value: 'document', label: 'Créer un document', placeholder: 'Décrivez le document : sujet, plan, longueur, destinataire…' },
  { value: 'code', label: 'Générer du code', placeholder: 'Décrivez le programme ou la fonction à écrire, avec le langage.' },
  { value: 'codehelp', label: 'Analyser ou corriger du code', placeholder: 'Collez votre code et expliquez le problème ou la question.' },
  { value: 'analyze', label: 'Analyser un document', placeholder: 'Collez le texte à analyser ou joignez un document.' },
];

const STYLES = [
  { value: 'clair', label: 'Clair et direct' },
  { value: 'simple', label: 'Très simple' },
  { value: 'formel', label: 'Formel' },
  { value: 'amical', label: 'Amical' },
  { value: 'creatif', label: 'Créatif' },
  { value: 'concis', label: 'Concis' },
  { value: 'detaille', label: 'Détaillé' },
  { value: 'humoristique', label: 'Humoristique' },
];

const LANGS = ['anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'néerlandais', 'arabe', 'chinois (mandarin)', 'japonais', 'russe'];

const QUICK = [
  { id: 'email', label: 'E-mail', mode: 'email', text: 'Écris un e-mail à [destinataire] pour [objectif].' },
  { id: 'explain', label: 'Expliquer', mode: 'explain', text: 'Explique-moi simplement : ' },
  { id: 'summarize', label: 'Résumer', mode: 'summarize', text: 'Résume ce texte en 5 points :\n\n' },
  { id: 'translate', label: 'Traduire', mode: 'translate', text: 'Traduis ce texte :\n\n' },
  { id: 'ideas', label: 'Idées', mode: 'ideas', text: 'Donne-moi 5 idées pour ' },
  { id: 'code', label: 'Code', mode: 'code', text: 'Écris un code en JavaScript qui ' },
];

const normalizeMessages = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string' && item.content.trim())
    .slice(-MAX_MESSAGES);

const totalChars = (list) => list.reduce((sum, item) => sum + item.content.length, 0);

const assistantTool = {
  id: 'assistant-ia',
  title: 'Assistant IA universel',
  category: AI_CATEGORY,
  family: 'assistant',
  families: ['assistant'],
  icon: 'Sparkles',
  accent: 'blue',
  description: 'Posez vos questions, rédigez, résumez, traduisez, corrigez, codez ou analysez un document. La conversation est conservée pendant la session.',
  keywords: ['assistant', 'chatbot', 'chat ia', 'question', 'réponse', 'traduire', 'résumer', 'corriger', 'reformuler', 'idées', 'e-mail', 'code', 'document', 'analyse'],

  render() {
    return `
      <div class="ai-chat" data-ai-chat>
        ${statusBannerHTML()}
        <div class="ai-chat__toolbar">
          <div class="field">
            <label for="ai-chat-mode">Mode de l’assistant</label>
            <div class="select-wrap">
              <select class="select" id="ai-chat-mode" data-chat="mode">
                ${MODES.map((mode) => `<option value="${mode.value}">${escapeHtml(mode.label)}</option>`).join('')}
              </select>${icon('ChevronDown')}
            </div>
          </div>
          <div class="field">
            <label for="ai-chat-style">Style de réponse</label>
            <div class="select-wrap">
              <select class="select" id="ai-chat-style" data-chat="style">
                ${STYLES.map((style) => `<option value="${style.value}">${escapeHtml(style.label)}</option>`).join('')}
              </select>${icon('ChevronDown')}
            </div>
          </div>
          <div class="field" data-chat="lang-wrap" hidden>
            <label for="ai-chat-lang">Langue cible</label>
            <div class="select-wrap">
              <select class="select" id="ai-chat-lang" data-chat="lang">
                ${LANGS.map((lang) => `<option value="${escapeHtml(lang)}">${escapeHtml(lang[0].toUpperCase() + lang.slice(1))}</option>`).join('')}
              </select>${icon('ChevronDown')}
            </div>
          </div>
        </div>

        <div class="ai-chat__quick" data-chat="quick" aria-label="Suggestions de départ">
          ${QUICK.map((item) => `<button type="button" class="quick-chip" data-quick="${item.id}">${escapeHtml(item.label)}</button>`).join('')}
        </div>

        <div class="ai-chat__messages" data-chat="messages" role="log" aria-live="polite" aria-label="Conversation avec l’assistant"></div>

        <div class="ai-chat__attach" data-chat="attach" hidden></div>

        <div class="ai-chat__composer">
          <label class="sr-only" for="ai-chat-input">Votre message</label>
          <textarea class="textarea ai-chat__input" id="ai-chat-input" data-chat="input" rows="3" placeholder="Posez votre question…" spellcheck="true"></textarea>
          <div class="ai-chat__actions">
            <input type="file" id="ai-chat-file" class="sr-only" accept="${DOC_ACCEPT}" data-chat="file" />
            <label class="btn btn--ghost btn--sm" for="ai-chat-file" title="Joindre un PDF, DOCX, TXT, CSV…">${icon('Upload')}<span>Joindre un document</span></label>
            <button type="button" class="btn btn--ghost btn--sm" data-chat="reset" title="Effacer la conversation">${icon('Trash2')}<span>Nouvelle conversation</span></button>
            <span class="ai-chat__count" data-chat="count">0 / ${MAX_MESSAGES} messages</span>
            <button type="button" class="btn btn--ink btn--sm" data-chat="send" disabled>${icon('Send')}<span>Envoyer</span></button>
          </div>
        </div>
        <p class="ai-progress" data-chat="progress" hidden role="status"><span class="ai-spinner" aria-hidden="true"></span><span>L’assistant rédige sa réponse…</span></p>
        <div class="note note--ai">${icon('Info')}<p>La conversation reste dans cet onglet, le temps de la session (12 messages maximum). L’assistant peut se tromper : vérifiez les informations importantes. N’envoyez pas de mots de passe ni de données bancaires.</p></div>
      </div>`;
  },

  init(root) {
    const q = (name) => root.querySelector(`[data-chat="${name}"]`);
    const messagesEl = q('messages');
    const inputEl = q('input');
    const fileEl = q('file');
    const attachEl = q('attach');
    const sendBtn = q('send');
    const resetBtn = q('reset');
    const progressEl = q('progress');
    const countEl = q('count');
    const modeEl = q('mode');
    const styleEl = q('style');
    const langEl = q('lang');
    const langWrap = q('lang-wrap');
    const banner = createStatusBanner(root, ['text']);

    let messages = [];
    let attachment = null;
    let busy = false;
    let readingFile = false;

    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) messages = normalizeMessages(JSON.parse(raw));
    } catch {
      messages = [];
    }

    const save = () => {
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      } catch {
        /* stockage de session indisponible */
      }
    };

    const modeDef = () => MODES.find((mode) => mode.value === modeEl.value) || MODES[0];

    const updateControls = () => {
      const blocked = Boolean(banner.blocked);
      const hasContent = Boolean(inputEl.value.trim() || attachment);
      sendBtn.disabled = busy || readingFile || blocked || !hasContent;
      sendBtn.classList.toggle('is-busy', busy);
      countEl.textContent = `${messages.length} / ${MAX_MESSAGES} messages`;
      inputEl.placeholder = modeDef().placeholder;
      langWrap.hidden = modeEl.value !== 'translate';
      progressEl.hidden = !busy;
      resetBtn.disabled = busy || (!messages.length && !attachment);
    };

    const scrollBottom = () => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    };

    const bubble = (role, content) => {
      const wrap = document.createElement('div');
      wrap.className = `ai-msg ai-msg--${role}`;
      const avatar = document.createElement('span');
      avatar.className = 'ai-msg__avatar';
      avatar.innerHTML = icon(role === 'user' ? 'User' : 'Sparkles');
      const body = document.createElement('div');
      body.className = 'ai-msg__body';
      if (role === 'assistant') {
        body.innerHTML = formatAIText(content);
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'ai-msg__copy';
        copy.setAttribute('aria-label', 'Copier la réponse');
        copy.title = 'Copier la réponse';
        copy.innerHTML = `${icon('Copy')}<span>Copier</span>`;
        copy.addEventListener('click', () => copyText(content, copy));
        body.appendChild(copy);
      } else {
        const p = document.createElement('p');
        p.textContent = content;
        body.appendChild(p);
      }
      wrap.append(avatar, body);
      return wrap;
    };

    const renderMessages = () => {
      messagesEl.innerHTML = '';
      if (!messages.length) {
        const empty = document.createElement('div');
        empty.className = 'ai-chat__empty';
        empty.innerHTML = `${icon('MessageSquare')}<p><strong>Bonjour ! Je suis l’assistant Boussole.</strong></p><p>Posez une question, choisissez un mode (résumer, traduire, e-mail, code…) ou joignez un document PDF, DOCX ou TXT.</p>`;
        messagesEl.appendChild(empty);
      } else {
        messages.forEach((message) => messagesEl.appendChild(bubble(message.role, message.content)));
      }
      scrollBottom();
    };

    const renderAttachment = () => {
      attachEl.innerHTML = '';
      if (!attachment) {
        attachEl.hidden = true;
        updateControls();
        return;
      }
      attachEl.hidden = false;
      const chip = document.createElement('div');
      chip.className = 'ai-attach-chip';
      chip.innerHTML = `${icon('FileText')}<span>${escapeHtml(attachment.name)} · ${escapeHtml(attachment.meta)}</span>`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Retirer le document joint');
      remove.innerHTML = icon('X');
      remove.addEventListener('click', () => {
        attachment = null;
        fileEl.value = '';
        renderAttachment();
      });
      chip.appendChild(remove);
      attachEl.appendChild(chip);
      updateControls();
    };

    const showBubbleError = (message) => {
      const err = document.createElement('div');
      err.className = 'ai-error ai-chat__error';
      err.setAttribute('role', 'alert');
      err.innerHTML = `${icon('CircleAlert')}<div><strong>La réponse n’a pas pu être générée.</strong><p>${escapeHtml(message)}</p></div>`;
      messagesEl.appendChild(err);
      scrollBottom();
    };

    const showLoadingBubble = () => {
      const loading = document.createElement('div');
      loading.className = 'ai-msg ai-msg--assistant ai-msg--loading';
      loading.dataset.chatLoading = '1';
      loading.innerHTML = `<span class="ai-msg__avatar">${icon('Sparkles')}</span><div class="ai-msg__body"><span class="ai-spinner" aria-hidden="true"></span><span>L’assistant rédige…</span></div>`;
      messagesEl.appendChild(loading);
      scrollBottom();
    };

    const trimForNew = (incomingChars) => {
      while (messages.length && (messages.length + 1 > MAX_MESSAGES || totalChars(messages) + incomingChars > MAX_TOTAL_CHARS)) {
        if (messages[0].role === 'user') messages.shift();
        if (messages.length && messages[0].role === 'assistant') messages.shift();
        if (messages.length === 0) break;
      }
    };

    const readAttachment = async (file) => {
      if (!file) return;
      if (file.size > MAX_DOC_BYTES) {
        showToast(`Fichier trop lourd : ${formatSize(MAX_DOC_BYTES)} maximum.`);
        fileEl.value = '';
        return;
      }
      readingFile = true;
      attachment = { name: file.name, meta: 'lecture…', text: '' };
      renderAttachment();
      updateControls();
      try {
        const doc = await readDocumentFile(file, { maxChars: MAX_DOC_CHARS });
        attachment = {
          name: file.name,
          meta: `${formatSize(file.size)}${doc.truncated ? ' · extrait de 6 000 caractères' : ''} · ${doc.chars.toLocaleString('fr-FR')} car.`,
          text: doc.text,
        };
        if (doc.truncated) showToast('Document long : seuls les 6 000 premiers caractères seront envoyés.');
      } catch (error) {
        attachment = null;
        fileEl.value = '';
        showToast(error?.message || 'Lecture du document impossible.');
      } finally {
        readingFile = false;
        renderAttachment();
        updateControls();
      }
    };

    let sending = false;
    const send = async () => {
      if (busy || sending || banner.blocked) return;
      const typed = inputEl.value.trim();
      if (!typed && !attachment) return;
      if (typed.length > MAX_MESSAGE_CHARS) {
        showToast('Message trop long : 8 000 caractères maximum par message.');
        return;
      }
      let content = typed;
      if (attachment) {
        const docText = attachment.text.slice(0, Math.max(0, MAX_MESSAGE_CHARS - content.length - 80));
        const header = `\n\n[DOCUMENT JOINT : ${attachment.name}]\n`;
        const tail = '\n[FIN DU DOCUMENT]';
        const room = MAX_MESSAGE_CHARS - content.length - header.length - tail.length;
        if (room > 200) content = `${content || 'Analyse le document joint et réponds à ma demande.'}${header}${docText.slice(0, room)}${tail}`;
        else content = `${content}\n\n[Document joint : ${attachment.name}]`;
      }
      if (modeEl.value === 'translate') content = `Langue cible : ${langEl.value}.\n\n${content}`;
      if (content.length > MAX_MESSAGE_CHARS) {
        showToast('Message trop long : 8 000 caractères maximum par message. Raccourcissez le texte ou le document.');
        return;
      }
      sending = true;
      const previous = attachment;
      trimForNew(content.length);
      messages.push({ role: 'user', content });
      save();
      // On garde le brouillon en cas d’échec pour ne pas perdre le message.
      inputEl.value = '';
      attachment = null;
      fileEl.value = '';
      renderAttachment();
      renderMessages();
      busy = true;
      updateControls();
      showLoadingBubble();
      try {
        const payload = {
          messages: messages.map((message) => ({ role: message.role, content: message.content })),
          mode: modeEl.value,
          style: styleEl.value,
        };
        const res = await callAI('chat', payload, { timeoutMs: 95000 });
        messagesEl.querySelector('[data-chat-loading]')?.remove();
        messages.push({ role: 'assistant', content: res.text });
        save();
        renderMessages();
        recordAIUse('assistant-ia', 'Assistant IA universel');
      } catch (error) {
        messagesEl.querySelector('[data-chat-loading]')?.remove();
        messages.pop();
        save();
        inputEl.value = typed;
        attachment = previous;
        renderAttachment();
        renderMessages();
        showBubbleError(error?.message || 'Une erreur est survenue. Réessayez dans un instant.');
        if (error?.code === 'feature_unavailable' || error?.code === 'ai_not_configured') await banner.load(true);
      } finally {
        sending = false;
        busy = false;
        updateControls();
        inputEl.focus();
      }
    };

    modeEl.addEventListener('change', updateControls);
    styleEl.addEventListener('change', updateControls);
    langEl.addEventListener('change', updateControls);
    inputEl.addEventListener('input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(220, Math.max(84, inputEl.scrollHeight))}px`;
      updateControls();
    });
    inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        send();
      }
    });
    sendBtn.addEventListener('click', send);
    fileEl.addEventListener('change', () => readAttachment(fileEl.files?.[0]));
    resetBtn.addEventListener('click', () => {
      if (busy) return;
      messages = [];
      attachment = null;
      fileEl.value = '';
      inputEl.value = '';
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        /* rien à nettoyer */
      }
      renderAttachment();
      renderMessages();
      updateControls();
      inputEl.focus();
    });
    q('quick').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-quick]');
      if (!btn) return;
      const item = QUICK.find((entry) => entry.id === btn.dataset.quick);
      if (!item) return;
      modeEl.value = item.mode;
      inputEl.value = item.text;
      updateControls();
      inputEl.focus();
      inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
      inputEl.dispatchEvent(new Event('input'));
    });

    renderAttachment();
    renderMessages();
    updateControls();
    banner.load().then(updateControls);
  },
};

export const assistantTools = [assistantTool];
