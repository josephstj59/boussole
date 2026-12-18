/* Boussole — branchement autonome du compte, de la synchronisation Supabase
   et de Google Agenda sur l’application existante. Ce module est importé en
   tête de src/main.js par le greffon Vite « boussole-account-boot » : il ne
   modifie aucun fichier de l’application et ajoute son interface (bouton de
   la barre du haut, fenêtre Compte & synchro, barre Google Agenda dans les
   cinq outils d’agenda concernés). */

import '../styles/account.css';
import { icon, showToast } from './ui.js';
import {
  disconnectCalendar,
  getAccountState,
  initAccount,
  signInWithGoogle,
  signOut,
  subscribeAccount,
  syncCalendarNow,
  syncNow,
  wipeAccountData,
} from './account.js';
import {
  accountButtonState,
  accountPanelMarkup,
  calendarToolBarMarkup,
  isCalendarTool,
} from './account-ui.js';

const REOPEN_KEY = 'boussole:account:reopen';
const RELOAD_GUARD_KEY = 'boussole:account:reload-guard';
const INFO_COPY = [
  [
    'Votre tableau de bord personnel, calculé à partir de ce qui est enregistré dans ce navigateur. Aucune information ne part ailleurs.',
    'Votre tableau de bord personnel, calculé à partir de ce qui est enregistré dans ce navigateur. Sans compte connecté, rien ne part ailleurs. Si vous activez la synchronisation, ces données sont copiées dans votre espace Supabase.',
  ],
  [
    'La synchronisation entre appareils n’est pas disponible : il n’y a ni compte ni serveur de stockage. L’export/import manuel la remplace.',
    'Pour retrouver vos données sur un autre appareil, cliquez sur l’icône Compte en haut à droite : connexion Google et stockage Supabase. L’export/import manuel reste disponible.',
  ],
  [
    'La synchronisation automatique entre appareils n’est pas disponible : il n’y a ni compte ni stockage serveur de vos données. La sauvegarde passe par l’export et l’import d’un fichier JSON dans ',
    'La synchronisation entre appareils est disponible en option via l’icône Compte en haut à droite (connexion Google et stockage Supabase). Sinon, la sauvegarde passe par l’export et l’import d’un fichier JSON dans ',
  ],
  [
    'Favoris, historique, notes, listes, budgets, réglages et notes attribuées aux outils sont gardés dans le stockage local du navigateur.',
    'Favoris, historique, notes, listes, budgets, réglages et notes attribuées aux outils sont gardés dans le stockage local du navigateur. Si vous activez Compte & synchro, ces données (hors jetons de partage et données techniques) sont aussi copiées dans votre espace Supabase personnel protégé par RLS, et le jeton Google Agenda est chiffré côté serveur.',
  ],
  [
    'Aucun cookie publicitaire, aucun outil de mesure d’audience, aucun profil, aucune inscription.',
    'Aucun cookie publicitaire, aucun outil de mesure d’audience, aucun profil, aucune inscription obligatoire (un compte Google facultatif sert uniquement à la synchronisation).',
  ],
  [
    'Il ne propose ni compte utilisateur, ni service payant, ni messagerie de contact.',
    'Il ne propose ni service payant ni messagerie de contact. Un compte Google facultatif permet la synchronisation Supabase et Google Agenda.',
  ],
];
const SUBTITLE_COPY = [
  [
    'Tout reste sur cet appareil.',
    'Sans compte, tout reste sur cet appareil ; avec Compte & synchro, ces données sont aussi copiées dans Supabase.',
  ],
];

let accountSnapshot = getAccountState();
let accountDialog = null;
let accountModal = null;
let accountContent = null;
let navAccount = null;
let accountDot = null;
let accountWipeArmed = false;
let accountWipeTimer = 0;
let reloadTimer = 0;

/* -------------------------------- Interface ------------------------------ */

function injectNavAccount() {
  navAccount = document.getElementById('nav-account');
  if (!navAccount) {
    const help = document.getElementById('nav-help');
    navAccount = document.createElement('button');
    navAccount.type = 'button';
    navAccount.className = 'xb-iconbtn';
    navAccount.id = 'nav-account';
    navAccount.innerHTML = `${icon('UserRound')}<span class="xb-account-dot" id="account-dot" hidden></span>`;
    if (help?.parentNode) help.parentNode.insertBefore(navAccount, help);
    else document.body.append(navAccount);
  }
  accountDot = document.getElementById('account-dot');
}

function injectAccountDialog() {
  if (document.getElementById('account-dialog')) {
    accountDialog = document.getElementById('account-dialog');
  } else {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog class="tool-dialog info-dialog" id="account-dialog" aria-labelledby="account-title">
        <div class="tool-modal info-modal accent-blue" id="account-modal">
          <div class="tool-modal__bar">
            <div class="tool-modal__identity">
              <span class="tool-modal__icon" aria-hidden="true">${icon('Cloud')}</span>
              <div class="tool-modal__titles">
                <span class="tool-modal__cat">BOUSSOLE</span>
                <h2 id="account-title">Compte et synchronisation</h2>
              </div>
            </div>
            <div class="tool-modal__controls">
              <button type="button" class="close-btn" id="account-close" aria-label="Fermer la fenêtre" title="Fermer (Échap)">${icon('X')}</button>
            </div>
          </div>
          <div class="info-content" id="account-content"></div>
        </div>
      </dialog>`);
    accountDialog = document.getElementById('account-dialog');
  }
  accountModal = document.getElementById('account-modal');
  accountContent = document.getElementById('account-content');
}

function syncModalOpenClass() {
  const anyOpen = Boolean(document.querySelector('dialog[open]'));
  document.documentElement.classList.toggle('modal-open', anyOpen);
}

function resetAccountWipe() {
  accountWipeArmed = false;
  clearTimeout(accountWipeTimer);
  accountWipeTimer = 0;
}

function refreshAccountPanel() {
  if (!accountContent || !accountDialog?.open) return;
  const scroll = accountModal?.scrollTop || 0;
  accountContent.innerHTML = accountPanelMarkup(accountSnapshot);
  if (accountModal) accountModal.scrollTop = scroll;
}

function openAccountDialog() {
  if (!accountDialog) return;
  resetAccountWipe();
  refreshAccountPanel();
  if (!accountDialog.open) {
    accountDialog.showModal();
    document.documentElement.classList.add('modal-open');
  }
  refreshAccountPanel();
  window.setTimeout(syncModalOpenClass, 0);
  window.setTimeout(syncModalOpenClass, 60);
}

function closeAccountDialog() {
  resetAccountWipe();
  if (accountDialog?.open) accountDialog.close();
  window.setTimeout(syncModalOpenClass, 0);
}

function applyAccountSnapshot(snapshot) {
  accountSnapshot = snapshot;
  const info = accountButtonState(snapshot);
  if (navAccount) {
    navAccount.classList.toggle('is-signed-in', info.signedIn);
    navAccount.classList.toggle('is-busy', Boolean(info.busy));
    navAccount.setAttribute('aria-label', info.label);
    navAccount.title = info.title;
  }
  if (accountDot) accountDot.hidden = !info.signedIn;
  refreshAccountPanel();
  refreshCalendarBar();
}

/* ------------------------- Barre Google Agenda (outils) ------------------ */

function activeToolId() {
  const match = /^#outil\/(.+)$/.exec(window.location.hash || '');
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function refreshCalendarBar() {
  const toolDialog = document.getElementById('tool-dialog');
  const body = document.getElementById('tool-body');
  if (!body) return;
  const toolId = activeToolId();
  const shouldShow = Boolean(toolDialog?.open) && isCalendarTool(toolId);
  let host = document.getElementById('tool-calendar-bar');
  if (!shouldShow) {
    if (host) host.remove();
    return;
  }
  const markup = calendarToolBarMarkup(accountSnapshot, toolId);
  if (!host) {
    host = document.createElement('div');
    host.className = 'cal-toolbar';
    host.id = 'tool-calendar-bar';
    body.insertAdjacentElement('afterbegin', host);
  }
  if (host.innerHTML === markup) return;
  const hadFocus = document.activeElement?.matches?.('[data-calendar-sync]');
  host.innerHTML = markup;
  if (hadFocus) host.querySelector('[data-calendar-sync]')?.focus({ preventScroll: true });
}

function observeToolDialog() {
  const toolDialog = document.getElementById('tool-dialog');
  if (toolDialog) {
    new MutationObserver(() => refreshCalendarBar()).observe(toolDialog, {
      attributes: true,
      attributeFilter: ['open'],
    });
  }
  const body = document.getElementById('tool-body');
  if (body) {
    new MutationObserver(() => refreshCalendarBar()).observe(body, { childList: true });
  }
  window.addEventListener('hashchange', () => window.setTimeout(refreshCalendarBar, 0));
  window.addEventListener('popstate', () => window.setTimeout(refreshCalendarBar, 0));
  refreshCalendarBar();
}

/* ------------------- Rechargement après données distantes ---------------- */

function handleAccountDataApplied({ keys = [], reason = '' } = {}) {
  const hasChanges = keys.length > 0 || reason === 'account-switch' || reason === 'wipe';
  refreshAccountPanel();
  refreshCalendarBar();
  if (!hasChanges) return;
  if (accountDialog?.open || reason === 'wipe' || reason === 'login') {
    try {
      sessionStorage.setItem(REOPEN_KEY, '1');
    } catch {
      /* stockage de session indisponible */
    }
  }
  const signature = `${reason}:${[...keys].sort().join('|')}`;
  try {
    const guard = JSON.parse(sessionStorage.getItem(RELOAD_GUARD_KEY) || 'null');
    if (guard && guard.signature === signature && Date.now() - Number(guard.at || 0) < 5000) {
      return;
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({ signature, at: Date.now() }));
  } catch {
    /* stockage de session indisponible */
  }
  clearTimeout(reloadTimer);
  reloadTimer = window.setTimeout(() => window.location.reload(), 220);
}

/* ------------------------ Textes d’information à jour -------------------- */

function replaceTextNodes(root, replacements) {
  if (!root || !replacements?.length) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    let value = node.nodeValue || '';
    let changed = false;
    for (const [from, to] of replacements) {
      if (value.includes(from)) {
        value = value.split(from).join(to);
        changed = true;
      }
    }
    if (changed) node.nodeValue = value;
  }
}

function patchInfoCopy() {
  const infoContent = document.getElementById('info-content');
  if (infoContent) {
    const apply = () => replaceTextNodes(infoContent, INFO_COPY);
    apply();
    new MutationObserver(apply).observe(infoContent, { childList: true });
  }
  const subtitle = document.getElementById('collection-subtitle');
  if (subtitle) {
    const apply = () => replaceTextNodes(subtitle, SUBTITLE_COPY);
    apply();
    new MutationObserver(apply).observe(subtitle, { childList: true, characterData: true, subtree: true });
  }
}

/* --------------------------------- Actions ------------------------------- */

function wireAccountActions() {
  navAccount?.addEventListener('click', () => openAccountDialog());

  accountContent?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-account-action]');
    if (!btn) return;
    const action = btn.dataset.accountAction;
    if (action !== 'wipe') resetAccountWipe();
    try {
      if (action === 'sign-in' || action === 'authorize-calendar') {
        await signInWithGoogle();
        return;
      }
      if (action === 'sign-out') {
        await signOut();
        return;
      }
      if (action === 'sync') {
        await syncNow();
        return;
      }
      if (action === 'sync-calendar') {
        await syncCalendarNow();
        return;
      }
      if (action === 'disconnect-calendar') {
        await disconnectCalendar();
        return;
      }
      if (action === 'refresh-status') {
        window.location.reload();
        return;
      }
      if (action === 'wipe') {
        if (!accountWipeArmed) {
          accountWipeArmed = true;
          btn.classList.add('is-armed');
          const label = btn.querySelector('span');
          if (label) label.textContent = 'Cliquez à nouveau pour tout supprimer';
          clearTimeout(accountWipeTimer);
          accountWipeTimer = window.setTimeout(() => {
            accountWipeArmed = false;
            refreshAccountPanel();
          }, 6000);
          return;
        }
        resetAccountWipe();
        btn.disabled = true;
        const result = await wipeAccountData();
        showToast(result.googleCleanup === false
          ? 'Données supprimées de l’appareil et du compte. Google Agenda n’a pas pu être nettoyé.'
          : 'Données supprimées de l’appareil, du compte et de Google Agenda.');
      }
    } catch (error) {
      showToast(error?.message || 'Action impossible. Réessayez.');
      refreshAccountPanel();
    }
  });

  accountDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeAccountDialog();
  });
  accountDialog?.addEventListener('click', (event) => {
    if (event.target === accountDialog) closeAccountDialog();
  });
  accountDialog?.addEventListener('close', () => {
    resetAccountWipe();
    window.setTimeout(syncModalOpenClass, 0);
  });
  document.getElementById('account-close')?.addEventListener('click', closeAccountDialog);

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-calendar-sync]');
    if (!btn) return;
    event.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true;
    syncCalendarNow().catch((error) => {
      showToast(error?.message || 'Synchronisation Google Agenda impossible.');
      applyAccountSnapshot(getAccountState());
    });
  });

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-account-open]');
    if (!btn) return;
    event.preventDefault();
    const toolDialog = document.getElementById('tool-dialog');
    if (toolDialog?.open) document.getElementById('tool-close')?.click();
    const infoDialog = document.getElementById('info-dialog');
    if (infoDialog?.open) document.getElementById('info-close')?.click();
    openAccountDialog();
  });
}

/* --------------------------------- Démarrage ----------------------------- */

function boot() {
  injectNavAccount();
  injectAccountDialog();
  observeToolDialog();
  patchInfoCopy();
  wireAccountActions();
  subscribeAccount(applyAccountSnapshot);
  applyAccountSnapshot(getAccountState());

  let reopen = false;
  try {
    reopen = sessionStorage.getItem(REOPEN_KEY) === '1';
    if (reopen) sessionStorage.removeItem(REOPEN_KEY);
  } catch {
    /* stockage de session indisponible */
  }
  if (reopen) openAccountDialog();

  initAccount({
    onDataApplied: handleAccountDataApplied,
    onRequestAccountPanel: () => openAccountDialog(),
  });
  window.setTimeout(syncModalOpenClass, 0);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
