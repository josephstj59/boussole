/* Boussole — interface du compte, de la synchronisation et de Google Agenda. */

import { icon, escapeHtml } from './ui.js';
import { CALENDAR_SOURCES, CALENDAR_TOOL_IDS } from '../../shared/calendar-model.js';

const CALENDAR_SOURCE_BY_TOOL = new Map([
  ['gestionnaire-rendez-vous', CALENDAR_SOURCES.find((source) => source.id === 'rendezvous')],
  ['gestionnaire-evenements', CALENDAR_SOURCES.find((source) => source.id === 'evenements')],
  ['calendrier-hebdomadaire', CALENDAR_SOURCES.find((source) => source.id === 'semaine')],
  ['agenda-quotidien', CALENDAR_SOURCES.find((source) => source.id === 'journee')],
  ['rappels', CALENDAR_SOURCES.find((source) => source.id === 'rappels')],
]);

export function isCalendarTool(toolId) {
  return CALENDAR_TOOL_IDS.includes(toolId);
}

function formatRelative(timestamp) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return 'jamais';
  const seconds = Math.max(0, Math.round((Date.now() - value) / 1000));
  if (seconds < 45) return 'à l’instant';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `il y a ${days} j`;
  return new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(timestamp) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return '';
  return new Date(value).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function googleLogo() {
  return `<svg class="account-google-logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
  </svg>`;
}

function syncStatusPill(sync) {
  if (!sync) return '';
  if (sync.status === 'syncing') {
    return `<span class="account-pill account-pill--blue">${icon('LoaderCircle', 'account-spin')} Synchronisation…</span>`;
  }
  if (sync.status === 'error') return `<span class="account-pill account-pill--red">${icon('CircleAlert')} Erreur</span>`;
  if (sync.status === 'synced') return `<span class="account-pill account-pill--green">${icon('Check')} À jour</span>`;
  return `<span class="account-pill account-pill--muted">${icon('Cloud')} En attente</span>`;
}

function calendarStatusPill(state) {
  const cal = state.calendar || {};
  if (cal.status === 'syncing' || cal.status === 'connecting' || cal.busy) {
    return `<span class="account-pill account-pill--blue">${icon('LoaderCircle', 'account-spin')} ${cal.status === 'connecting' ? 'Connexion…' : 'Synchronisation…'}</span>`;
  }
  if (cal.connected) return `<span class="account-pill account-pill--green">${icon('Check')} Connecté</span>`;
  if (cal.error) return `<span class="account-pill account-pill--red">${icon('CircleAlert')} À reconnecter</span>`;
  return `<span class="account-pill account-pill--muted">${icon('Unlink')} Non connecté</span>`;
}

function setupBlock(state) {
  const guide = state.guideUrl || 'https://github.com/josephstj59/boussole/blob/main/docs/GOOGLE-SUPABASE-CLOUDFLARE.md';
  const supabaseOk = state.configured;
  const calendarOk = state.calendarConfigured;
  return `
    <div class="account-setup">
      <div class="account-setup__head">
        ${icon('Settings2')}
        <div>
          <h3>Configuration à terminer</h3>
          <p>Le site fonctionne déjà sans compte. Pour activer la connexion Google, la synchronisation et Google Agenda, suivez le guide pas à pas.</p>
        </div>
      </div>
      <ul class="account-checklist">
        <li class="${supabaseOk ? 'is-ok' : 'is-todo'}">${icon(supabaseOk ? 'CircleCheck' : 'CircleDot')}<span><strong>Supabase</strong> : <code>SUPABASE_URL</code> et <code>SUPABASE_ANON_KEY</code> dans Cloudflare, puis exécuter <code>supabase/schema.sql</code> dans Supabase → SQL Editor.</span></li>
        <li class="${calendarOk ? 'is-ok' : 'is-todo'}">${icon(calendarOk ? 'CircleCheck' : 'CircleDot')}<span><strong>Google Agenda</strong> : <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> et <code>TOKEN_ENCRYPTION_KEY</code> dans les variables du Worker Cloudflare.</span></li>
        <li class="${supabaseOk && calendarOk ? 'is-ok' : 'is-todo'}">${icon(supabaseOk && calendarOk ? 'CircleCheck' : 'CircleDot')}<span><strong>Comptes Google</strong> : activer le fournisseur Google dans Supabase et ajouter l’adresse du site dans les URL de redirection.</span></li>
      </ul>
      <div class="inline-actions info-actions">
        <a class="btn btn--ink btn--sm" href="${escapeHtml(guide)}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Ouvrir le guide complet (étapes détaillées)</span></a>
        <button type="button" class="btn btn--ghost btn--sm" data-account-action="refresh-status">${icon('RefreshCw')}<span>Revérifier la configuration</span></button>
      </div>
      ${state.setupError ? `<p class="account-alert account-alert--error">${icon('CircleAlert')}<span>${escapeHtml(state.setupError)}</span></p>` : ''}
    </div>`;
}

function signInBlock(state) {
  const busy = Boolean(state.authBusy);
  const calendarNote = state.calendarConfigured
    ? 'La connexion demande aussi l’accès à Google Agenda pour synchroniser vos rendez-vous, événements, agendas et rappels.'
    : 'Google Agenda n’est pas configuré côté serveur : la connexion Google et la synchronisation entre appareils fonctionneront quand même. Ajoutez les variables Agenda plus tard pour l’activer.';
  return `
    <div class="account-signin">
      <div class="account-signin__copy">
        <h3>Retrouvez votre Boussole sur tous vos appareils</h3>
        <p>Connectez-vous avec votre compte Google. Vos favoris, votre historique, vos listes, notes, budgets, habitudes et agendas sont enregistrés dans votre espace Supabase et retrouvés sur chaque appareil.</p>
      </div>
      <div class="account-signin__action">
        <button type="button" class="account-google-btn" data-account-action="sign-in"${busy ? ' disabled' : ''}>
          ${busy ? icon('LoaderCircle', 'account-spin') : googleLogo()}
          <span>${busy ? 'Redirection vers Google…' : 'Continuer avec Google'}</span>
        </button>
        <p class="account-fineprint">${icon('ShieldCheck')}<span>Un seul bouton : connexion Google, synchronisation des données et, si configuré, accès à Google Agenda. Vous pouvez continuer à utiliser Boussole sans compte.</span></p>
      </div>
      <p class="account-note">${icon('Info')}<span>${escapeHtml(calendarNote)}</span></p>
    </div>
    <div class="account-features">
      <div class="account-feature">${icon('RefreshCw')}<strong>Synchronisation automatique</strong><span>Favoris, historique, notes, tâches, budgets et réglages suivent d’un appareil à l’autre.</span></div>
      <div class="account-feature">${icon('CalendarClock')}<strong>Google Agenda</strong><span>Rendez-vous, événements, calendrier hebdomadaire, agenda quotidien et rappels sont copiés dans votre agenda Google.</span></div>
      <div class="account-feature">${icon('Lock')}<strong>Stockage protégé</strong><span>Chaque compte ne voit que ses propres données grâce aux règles de sécurité Supabase (RLS).</span></div>
    </div>
    <div class="account-config-status">
      <span class="${state.configured ? 'is-ok' : 'is-todo'}">${icon(state.configured ? 'CircleCheck' : 'CircleDot')} Supabase ${state.configured ? 'configuré' : 'non configuré'}</span>
      <span class="${state.calendarConfigured ? 'is-ok' : 'is-todo'}">${icon(state.calendarConfigured ? 'CircleCheck' : 'CircleDot')} Google Agenda ${state.calendarConfigured ? 'configuré' : 'non configuré'}</span>
    </div>`;
}

function signedInBlock(state) {
  const user = state.user || {};
  const displayName = user.name || user.email || 'Compte Google';
  const initial = (displayName.trim().charAt(0) || '?').toLocaleUpperCase('fr-FR');
  const sync = state.sync || {};
  const cal = state.calendar || {};
  const guide = state.guideUrl || 'https://github.com/josephstj59/boussole/blob/main/docs/GOOGLE-SUPABASE-CLOUDFLARE.md';
  const avatar = /^https:\/\//i.test(user.avatar || '')
    ? `<img class="account-avatar" src="${escapeHtml(user.avatar)}" alt="" width="54" height="54" referrerpolicy="no-referrer" />`
    : `<span class="account-avatar account-avatar--initial" aria-hidden="true">${escapeHtml(initial)}</span>`;

  const syncStats = [];
  if (sync.status === 'synced') {
    syncStats.push(`Dernière synchronisation : ${escapeHtml(formatRelative(sync.lastSyncAt))}`);
    if (sync.lastSyncAt) syncStats.push(escapeHtml(formatDateTime(sync.lastSyncAt)));
  } else if (sync.lastSyncAt) {
    syncStats.push(`Dernière synchronisation : ${escapeHtml(formatRelative(sync.lastSyncAt))}`);
  } else {
    syncStats.push('La première synchronisation se lance automatiquement.');
  }
  const syncBusy = sync.status === 'syncing';

  let calendarBlock = '';
  if (!state.calendarConfigured) {
    calendarBlock = `
      <div class="account-alert account-alert--warn">${icon('CircleAlert')}<span>Google Agenda n’est pas encore configuré côté serveur. Ajoutez <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> et <code>TOKEN_ENCRYPTION_KEY</code> dans les variables du Worker Cloudflare, puis rechargez la page.</span></div>`;
  } else if (cal.connected) {
    const calStats = [];
    calStats.push(cal.lastSyncAt ? `Dernière synchronisation : ${formatRelative(cal.lastSyncAt)}` : 'Connexion active, première synchronisation en attente.');
    if (cal.stats) {
      const bits = [];
      if (cal.stats.pushed) bits.push(`${cal.stats.pushed} envoyé${cal.stats.pushed > 1 ? 's' : ''}`);
      if (cal.stats.pulled) bits.push(`${cal.stats.pulled} récupéré${cal.stats.pulled > 1 ? 's' : ''}`);
      if (cal.stats.deletedInGoogle) bits.push(`${cal.stats.deletedInGoogle} supprimé${cal.stats.deletedInGoogle > 1 ? 's' : ''} dans Google`);
      if (bits.length) calStats.push(`Dernier échange : ${bits.join(', ')}`);
    }
    calendarBlock = `
      <div class="account-calendar-head">
        <span class="hint">${escapeHtml(calStats.join(' · '))}</span>
      </div>
      ${cal.error ? `<p class="account-alert account-alert--error">${icon('CircleAlert')}<span>${escapeHtml(cal.error)}</span></p>` : ''}
      <p>Les événements Boussole sont copiés dans l’agenda principal de votre compte Google. Une modification de titre, de date, d’heure ou de lieu faite dans Google Agenda est ramenée dans Boussole.</p>
      <div class="account-source-chips">${CALENDAR_SOURCES.map((source) => `<span>${icon('CalendarDays')}${escapeHtml(source.label)}</span>`).join('')}</div>
      <p class="account-fineprint">${icon('Info')}<span>Seuls les événements créés par Boussole sont synchronisés (repérés par une propriété privée). Les autres événements de votre Google Agenda ne sont ni lus, ni importés, ni modifiés.</span></p>
      <div class="inline-actions info-actions">
        <button type="button" class="btn btn--ink btn--sm" data-account-action="sync-calendar"${cal.busy || cal.status === 'syncing' ? ' disabled' : ''}>${cal.status === 'syncing' || cal.busy ? icon('LoaderCircle', 'account-spin') : icon('CalendarClock')}<span>${cal.status === 'syncing' || cal.busy ? 'Synchronisation…' : 'Synchroniser Google Agenda'}</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-account-action="disconnect-calendar"${cal.busy ? ' disabled' : ''}>${icon('Unlink')}<span>Déconnecter Google Agenda</span></button>
      </div>`;
  } else {
    const reauth = cal.needsAuthorization || cal.errorCode;
    calendarBlock = `
      <div class="account-calendar-head">
        <span class="hint">${cal.error ? '' : 'Autorisez Google Agenda pour activer la synchronisation.'}</span>
      </div>
      ${cal.error ? `<p class="account-alert account-alert--error">${icon('CircleAlert')}<span>${escapeHtml(cal.error)}</span></p>` : ''}
      <p>Google Agenda n’est pas encore relié à ce compte. Cliquez sur le bouton ci-dessous et acceptez l’accès à Google Agenda. Vos données Boussole restent intactes.</p>
      <div class="inline-actions info-actions">
        <button type="button" class="btn btn--ink btn--sm" data-account-action="authorize-calendar"${cal.busy ? ' disabled' : ''}>${cal.busy ? icon('LoaderCircle', 'account-spin') : googleLogo()}<span>${cal.busy ? 'Redirection vers Google…' : reauth ? 'Reconnecter Google Agenda' : 'Autoriser Google Agenda'}</span></button>
      </div>`;
  }

  return `
    <div class="account-identity">
      ${avatar}
      <div class="account-identity__text">
        <h3>${escapeHtml(displayName)}</h3>
        <p>${escapeHtml(user.email || '')}</p>
      </div>
      <span class="account-pill account-pill--green">${icon('Check')} Connecté</span>
    </div>

    <section class="account-card" aria-label="Synchronisation des données">
      <div class="account-card__head">
        <div class="account-card__title"><span class="account-card__icon">${icon('Cloud')}</span><div><h3>Synchronisation entre appareils</h3><p>Stockage : votre projet Supabase, avec accès limité à votre compte.</p></div></div>
        ${syncStatusPill(sync)}
      </div>
      ${sync.error ? `<p class="account-alert account-alert--error">${icon('CircleAlert')}<span>${escapeHtml(sync.error)}</span></p>` : ''}
      <p class="account-meta">${icon('RefreshCw')}<span>${syncStats.join(' · ')}</span></p>
      <p>Synchronisation automatique au démarrage, après chaque modification (avec un court délai), toutes les minutes et au retour sur la page. Les données sont aussi conservées localement pour fonctionner hors ligne.</p>
      <div class="inline-actions info-actions">
        <button type="button" class="btn btn--ink btn--sm" data-account-action="sync"${syncBusy || cal.busy ? ' disabled' : ''}>${syncBusy ? icon('LoaderCircle', 'account-spin') : icon('RefreshCw')}<span>${syncBusy ? 'Synchronisation…' : 'Synchroniser maintenant'}</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-account-action="sign-out">${icon('ArrowLeft')}<span>Se déconnecter</span></button>
      </div>
      <p class="account-fineprint">${icon('ShieldCheck')}<span>Sont synchronisés : favoris, historique, notes, tâches, budgets, habitudes, agendas, réglages et contenus des outils Boussole. Restent propres à ce navigateur : la session Google et les jetons de gestion des outils de partage.</span></p>
    </section>

    <section class="account-card" aria-label="Google Agenda">
      <div class="account-card__head">
        <div class="account-card__title"><span class="account-card__icon">${icon('CalendarClock')}</span><div><h3>Google Agenda</h3><p>Synchronisation à double sens des outils d’agenda.</p></div></div>
        ${calendarStatusPill(state)}
      </div>
      ${calendarBlock}
    </section>

    <section class="account-card account-card--danger" aria-label="Suppression des données">
      <div class="account-card__head">
        <div class="account-card__title"><span class="account-card__icon">${icon('Trash2')}</span><div><h3>Supprimer mes données</h3><p>Efface les données Boussole de cet appareil, celles du compte dans Supabase, la connexion Google Agenda et, si Google Agenda est connecté, les événements copiés dans Google Agenda par Boussole.</p></div></div>
      </div>
      <div class="inline-actions info-actions">
        <button type="button" class="btn btn--ghost btn--sm account-danger-btn" data-account-action="wipe">${icon('Trash2')}<span>Supprimer mes données (appareil + compte)</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-account-action="sync"${syncBusy || cal.busy ? ' disabled' : ''}>${icon('RefreshCw')}<span>Synchroniser avant de supprimer</span></button>
      </div>
      <p class="account-fineprint">${icon('Info')}<span>Votre compte Google, votre projet Supabase et les autres événements de votre Google Agenda ne sont pas supprimés. Pour supprimer aussi les copies Google Agenda, Google Agenda doit être connecté au moment de l’effacement. Vous restez connecté à Boussole, mais Google Agenda est déconnecté et devra être réautorisé.</span></p>
    </section>

    <p class="account-guide-link"><a href="${escapeHtml(guide)}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}<span>Guide d’installation et de dépannage (Google Cloud, Supabase, Cloudflare)</span></a></p>`;
}

export function accountPanelMarkup(state) {
  if (!state?.configLoaded) {
    return `<div class="account-panel" id="account-panel"><p class="account-loading">${icon('LoaderCircle', 'account-spin')}<span>Chargement du service de compte…</span></p></div>`;
  }
  const alerts = [];
  if (state.authError) {
    alerts.push(`<p class="account-alert account-alert--error" role="alert">${icon('CircleAlert')}<span>${escapeHtml(state.authError)}</span></p>`);
  }

  let body;
  if (!state.configured) {
    body = setupBlock(state);
  } else if (state.authStatus === 'signed_in' && state.user) {
    body = signedInBlock(state);
  } else if (state.authStatus === 'loading') {
    body = `<p class="account-loading">${icon('LoaderCircle', 'account-spin')}<span>Vérification de votre session Google…</span></p>`;
  } else {
    body = signInBlock(state);
    if (!state.calendarConfigured || state.setupError) body += setupBlock(state);
  }

  return `<div class="account-panel" id="account-panel">
    <div class="account-hero">
      <span class="account-hero__icon">${icon('UserRound')}</span>
      <div>
        <h3>Compte Google et synchronisation</h3>
        <p>Un compte facultatif pour retrouver vos données Boussole partout et relier vos agendas à Google Agenda. Sans compte, tous les outils continuent de fonctionner localement.</p>
      </div>
    </div>
    ${alerts.join('')}
    ${body}
  </div>`;
}

export function accountButtonState(state) {
  if (state?.authStatus === 'signed_in' && state.user) {
    const label = state.user.email || state.user.name || 'Compte Google';
    return {
      signedIn: true,
      busy: false,
      label: `Compte : ${label}`,
      title: `Compte : ${label}`,
    };
  }
  return {
    signedIn: false,
    busy: Boolean(state?.authBusy),
    label: 'Compte et synchronisation — se connecter avec Google',
    title: state?.configured === false ? 'Compte et synchronisation (configuration requise)' : 'Compte et synchronisation',
  };
}

export function calendarToolBarMarkup(state, toolId) {
  if (!isCalendarTool(toolId)) return '';
  const source = CALENDAR_SOURCE_BY_TOOL.get(toolId);
  const sourceLabel = source?.label || 'Agenda';
  if (!state?.configured) {
    return `<span class="cal-toolbar__text">${icon('CalendarClock')}<span>Google Agenda : service de compte non configuré.</span></span><button type="button" class="btn btn--ghost btn--sm" data-account-open>${icon('Settings2')}<span>Configurer</span></button>`;
  }
  if (state.authStatus !== 'signed_in' || !state.user) {
    return `<span class="cal-toolbar__text">${icon('CalendarClock')}<span>${escapeHtml(sourceLabel)} : connectez-vous pour synchroniser avec Google Agenda.</span></span><button type="button" class="btn btn--ghost btn--sm" data-account-open>${icon('LogIn')}<span>Se connecter avec Google</span></button>`;
  }
  if (!state.calendarConfigured) {
    return `<span class="cal-toolbar__text">${icon('CalendarClock')}<span>Google Agenda n’est pas configuré côté serveur.</span></span><button type="button" class="btn btn--ghost btn--sm" data-account-open>${icon('Settings2')}<span>Voir</span></button>`;
  }
  const cal = state.calendar || {};
  if (cal.connected) {
    const busy = cal.busy || cal.status === 'syncing';
    let detail;
    if (busy) detail = 'Synchronisation en cours…';
    else if (cal.error) detail = cal.error;
    else if (cal.lastSyncAt) detail = `Google Agenda · à jour ${formatRelative(cal.lastSyncAt)}`;
    else detail = 'Google Agenda connecté';
    return `<span class="cal-toolbar__text${cal.error ? ' is-error' : ''}">${busy ? icon('LoaderCircle', 'account-spin') : icon(cal.error ? 'CircleAlert' : 'CalendarClock')}<span>${escapeHtml(detail)}</span></span><button type="button" class="btn btn--ink btn--sm" data-calendar-sync${busy ? ' disabled' : ''}>${icon('RefreshCw')}<span>${busy ? 'Synchronisation…' : 'Synchroniser'}</span></button>`;
  }
  return `<span class="cal-toolbar__text${cal.error ? ' is-error' : ''}">${icon(cal.error ? 'CircleAlert' : 'CalendarClock')}<span>${escapeHtml(cal.error || 'Google Agenda n’est pas encore autorisé pour ce compte.')}</span></span><button type="button" class="btn btn--ghost btn--sm" data-account-open>${icon('CalendarClock')}<span>Autoriser Google Agenda</span></button>`;
}
