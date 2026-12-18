/* Boussole — pages HTML servies par le Worker pour les liens de partage.
   - Page destinataire d’un transfert (/t/:id), avec ou sans mot de passe.
   - Pages d’erreur claires : expiré, supprimé, désactivé, introuvable.
   Tout le contenu dynamique passe par escapeHtml(). */

import { escapeHtml, formatBytes, formatUtcFr } from './util.js';

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const LOGO_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <rect width="48" height="48" rx="14" fill="#111111"/>
  <circle cx="24" cy="24" r="16.5" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width="1.5"/>
  <path d="M24 5.5 29.2 21.8 24 24 18.8 21.8Z" fill="#FFD02E"/>
  <path d="M42.5 24 26.2 29.2 24 24 26.2 18.8Z" fill="#F0442D"/>
  <path d="M24 42.5 18.8 26.2 24 24 29.2 26.2Z" fill="#2B59FF"/>
  <path d="M5.5 24 21.8 18.8 24 24 21.8 29.2Z" fill="#FFFFFF"/>
  <circle cx="24" cy="24" r="3.8" fill="#111111" stroke="#FFFFFF" stroke-width="2"/>
</svg>`;

const FILE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`;
const ARCHIVE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 8v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/></svg>`;
const LOCK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const CLOCK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
const TRASH_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>`;
const LINK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>`;

const PAGE_CSS = `
:root{--ink:#111;--paper:#fff;--muted:#5c5952;--red:#ef442f;--red-ink:#cf3220;--yellow:#ffd02e;--yellow-soft:#fff7d4;--blue:#2857f5;--blue-soft:#edf2ff;--ink-soft:#f4f1e9;--line:#ece8de}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font-family:"DM Sans","Segoe UI",system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.6;font-weight:450;overflow-x:hidden}
a{color:inherit}
img,svg{max-width:100%}
button,input{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--blue);outline-offset:3px}
.topbar{border-bottom:2px solid var(--ink);background:#fff}
.topbar__inner{max-width:940px;margin:0 auto;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none;font-family:Georgia,"Times New Roman",serif;font-weight:750;font-size:23px;letter-spacing:-.02em}
.brand svg{width:38px;height:38px;display:block}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:2px solid var(--ink);border-radius:999px;background:var(--yellow);font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;white-space:nowrap}
.wrap{max-width:800px;margin:0 auto;padding:30px 20px 48px}
.hero{display:flex;align-items:flex-start;gap:14px;margin-bottom:18px}
.hero__icon{display:grid;place-items:center;width:54px;height:54px;flex:none;border:2px solid var(--ink);border-radius:16px;background:var(--yellow);box-shadow:3px 3px 0 var(--ink)}
.hero__icon svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.hero__icon--red{background:var(--red);color:#fff}
.hero__icon--blue{background:var(--blue);color:#fff}
.hero__icon--soft{background:var(--ink-soft)}
.kicker{margin:0 0 4px;font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
h1{font-family:Georgia,"Times New Roman",serif;font-size:clamp(27px,5vw,38px);line-height:1.12;letter-spacing:-.025em;margin:0 0 8px}
.lead{margin:0;color:var(--muted);font-size:15.5px;overflow-wrap:anywhere}
.card{margin-top:20px;padding:22px;border:2px solid var(--ink);border-radius:22px;background:#fff;box-shadow:6px 6px 0 var(--ink)}
.card--soft{background:var(--ink-soft);box-shadow:none}
.card h2{font-family:Georgia,"Times New Roman",serif;font-size:21px;line-height:1.25;margin:0 0 10px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px;margin:0 0 16px}
.meta__item{padding:9px 11px;border:2px solid var(--ink);border-radius:12px;background:#fff;min-width:0}
.meta__item span{display:block;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
.meta__item strong{display:block;margin-top:2px;font-size:13.5px;line-height:1.35;overflow-wrap:anywhere}
.files{display:flex;flex-direction:column;gap:8px;margin:14px 0 16px}
.file{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 11px;border:2px solid var(--ink);border-radius:13px;background:#fff;min-width:0}
.file__icon{display:grid;place-items:center;width:38px;height:38px;flex:none;border:2px solid var(--ink);border-radius:10px;background:var(--yellow-soft)}
.file__icon svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.file__main{flex:1;min-width:120px}
.file__main strong{display:block;font-size:14px;line-height:1.35;overflow-wrap:anywhere}
.file__main small{display:block;color:var(--muted);font-size:12px;overflow-wrap:anywhere}
.actions{display:flex;flex-wrap:wrap;gap:9px;align-items:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:9px 15px;border:2px solid var(--ink);border-radius:12px;background:#fff;color:var(--ink);font-weight:750;font-size:14px;line-height:1.2;text-decoration:none;cursor:pointer;box-shadow:2px 2px 0 var(--ink);transition:transform .12s ease,box-shadow .12s ease,background-color .12s ease;text-align:center}
.btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.btn:hover{transform:translate(-1px,-1px);box-shadow:3px 3px 0 var(--ink)}
.btn:active{transform:translate(1px,1px);box-shadow:1px 1px 0 var(--ink)}
.btn--ink{background:var(--ink);color:#fff}
.btn--yellow{background:var(--yellow);color:var(--ink)}
.btn--sm{min-height:36px;padding:6px 11px;font-size:12.5px;border-radius:10px}
.btn--block{width:100%}
.btn:disabled{opacity:.55;cursor:not-allowed;transform:none;box-shadow:none}
.field{margin:0 0 12px}
.field label{display:block;margin-bottom:5px;font-size:13px;font-weight:750}
.input{display:block;width:100%;min-height:46px;padding:10px 13px;border:2px solid var(--ink);border-radius:12px;background:#fff;font-size:16px}
.input:focus{outline:3px solid var(--blue);outline-offset:1px}
.note{margin-top:14px;padding:11px 13px;border:2px solid var(--ink);border-radius:13px;background:var(--yellow-soft);font-size:13.5px;line-height:1.5}
.note--blue{background:var(--blue-soft)}
.note--error{background:#ffe1dc;color:var(--red-ink);font-weight:650}
.note strong{font-weight:800}
.status{display:inline-flex;align-items:center;gap:6px;margin:0 0 10px;padding:4px 10px;border:1.5px solid var(--ink);border-radius:999px;background:var(--yellow-soft);font-size:12px;font-weight:750}
.status--bad{background:#ffe1dc}
.status--ok{background:#dff5df}
.footer{margin-top:24px;text-align:center;color:var(--muted);font-size:13px;line-height:1.65}
.footer a{font-weight:700;color:var(--ink)}
.small{font-size:12.5px;color:var(--muted);line-height:1.5;overflow-wrap:anywhere}
@media (max-width:560px){
  .topbar__inner{padding:12px 14px}
  .brand{font-size:20px}
  .brand svg{width:34px;height:34px}
  .badge{font-size:10px;padding:3px 8px}
  .wrap{padding:22px 14px 36px}
  .card{padding:16px;border-radius:18px;box-shadow:4px 4px 0 var(--ink)}
  .hero__icon{width:46px;height:46px;border-radius:14px}
  .hero__icon svg{width:23px;height:23px}
  .btn{flex:1 1 auto}
  .file .btn{flex:1 1 100%}
}
`;

function pageShell({ title, body, script = '' }) {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="theme-color" content="#ffffff" />
  <title>${escapeHtml(title)} — Boussole</title>
  <style>${PAGE_CSS}</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar__inner">
      <a class="brand" href="/" aria-label="Boussole — accueil">${LOGO_SVG}<span>Boussole</span></a>
      <span class="badge">Partage et liens</span>
    </div>
  </header>
  <main class="wrap">${body}</main>
  <footer class="footer">
    <p>Service proposé par <a href="/#dossier/partage-liens">Boussole</a> · <a href="/#outil/file-transfer">File Transfer</a> · <a href="/#outil/link-shortener">Link Shortener</a></p>
  </footer>
  ${script ? `<script>${script}</script>` : ''}
</body>
</html>`;
}

export function htmlResponse(html, status = 200, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'content-security-policy': PAGE_CSP,
      ...extraHeaders,
    },
  });
}

function localTimeScript() {
  return `(function(){document.querySelectorAll('time[data-local]').forEach(function(el){var d=new Date(el.getAttribute('datetime'));if(!isNaN(d.getTime())){try{el.textContent=d.toLocaleString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});}catch(e){}}});})();`;
}

const TOOL_URLS = {
  transfer: '/#outil/file-transfer',
  shortener: '/#outil/link-shortener',
  category: '/#dossier/partage-liens',
};

/* ============================ Transfert : états ========================== */

export function renderTransferNoticePage(kind, { id = '', expiresAt = null } = {}) {
  const configs = {
    expired: {
      status: 410,
      icon: 'blue',
      iconSvg: CLOCK_ICON,
      kicker: 'Lien de transfert expiré',
      title: 'Ce lien de transfert a expiré',
      lead: `Les fichiers ne sont plus disponibles${expiresAt ? ` depuis le ${formatUtcFr(expiresAt)}` : ''}. Ils ont été supprimés du stockage.`,
      badge: 'Expiré',
      badgeClass: 'status--bad',
      note: 'Demandez à l’expéditeur de créer un nouveau transfert pour obtenir un nouveau lien.',
    },
    deleted: {
      status: 410,
      icon: 'red',
      iconSvg: TRASH_ICON,
      kicker: 'Transfert supprimé',
      title: 'Ce transfert a été supprimé',
      lead: 'L’expéditeur a supprimé ce transfert avant la fin de sa durée de validité. Les fichiers ne sont plus disponibles.',
      badge: 'Supprimé',
      badgeClass: 'status--bad',
      note: 'Si vous avez encore besoin de ces fichiers, demandez à l’expéditeur un nouveau lien.',
    },
    missing: {
      status: 404,
      icon: 'soft',
      iconSvg: TRASH_ICON,
      kicker: 'Transfert introuvable',
      title: 'Transfert introuvable',
      lead: 'Ce lien de transfert n’existe pas, n’est pas encore prêt ou a été supprimé.',
      badge: 'Introuvable',
      badgeClass: 'status--bad',
      note: 'Vérifiez que l’adresse complète du lien a bien été copiée.',
    },
    file_missing: {
      status: 404,
      icon: 'red',
      iconSvg: TRASH_ICON,
      kicker: 'Fichier introuvable',
      title: 'Ce fichier n’est plus disponible',
      lead: 'Le fichier demandé est introuvable ou a été supprimé. Le transfert a peut-être expiré entre-temps.',
      badge: 'Fichier introuvable',
      badgeClass: 'status--bad',
      note: 'Revenez à la page du transfert ou demandez un nouveau lien à l’expéditeur.',
    },
    unavailable: {
      status: 503,
      icon: 'soft',
      iconSvg: CLOCK_ICON,
      kicker: 'Service indisponible',
      title: 'Le transfert est momentanément indisponible',
      lead: 'Le service de stockage ne répond pas pour le moment. Réessayez dans quelques minutes.',
      badge: 'Indisponible',
      badgeClass: 'status--bad',
      note: 'Aucun fichier n’est supprimé par cette indisponibilité.',
    },
  };
  const config = configs[kind] || configs.missing;
  const body = `
    <div class="hero">
      <span class="hero__icon hero__icon--${config.icon}">${config.iconSvg}</span>
      <div>
        <p class="kicker">${escapeHtml(config.kicker)}</p>
        <h1>${escapeHtml(config.title)}</h1>
        <p class="lead">${escapeHtml(config.lead)}</p>
      </div>
    </div>
    <section class="card">
      <span class="status ${config.badgeClass}">${escapeHtml(config.badge)}</span>
      <p style="margin:0 0 14px">${escapeHtml(config.note)}</p>
      <div class="actions">
        <a class="btn btn--ink" href="${TOOL_URLS.transfer}">Créer un nouveau transfert</a>
        <a class="btn" href="/">Retour à Boussole</a>
      </div>
    </section>`;
  return { html: pageShell({ title: config.title, body }), status: config.status };
}

export function renderTransferUnavailablePage(status = 503) {
  const config = renderTransferNoticePage('unavailable');
  return { html: config.html, status };
}

/* ========================= Transfert : destinataire ====================== */

export function renderTransferPasswordPage({ id, transfer, fileCount, totalSize }) {
  const unlockUrl = `/api/transfers/${encodeURIComponent(id)}/unlock`;
  const body = `
    <div class="hero">
      <span class="hero__icon hero__icon--blue">${LOCK_ICON}</span>
      <div>
        <p class="kicker">Transfert protégé</p>
        <h1>Ce transfert est protégé par mot de passe</h1>
        <p class="lead">Saisissez le mot de passe fourni par l’expéditeur pour afficher et télécharger les fichiers.</p>
      </div>
    </div>
    <section class="card">
      <div class="meta">
        <div class="meta__item"><span>Contenu</span><strong>${fileCount} fichier${fileCount > 1 ? 's' : ''} · ${escapeHtml(formatBytes(totalSize))}</strong></div>
        <div class="meta__item"><span>Expire le</span><strong><time datetime="${new Date(transfer.expires_at).toISOString()}" data-local>${escapeHtml(formatUtcFr(transfer.expires_at))}</time></strong></div>
      </div>
      <form id="unlock-form" novalidate>
        <div class="field">
          <label for="unlock-password">Mot de passe du transfert</label>
          <input class="input" id="unlock-password" name="password" type="password" autocomplete="current-password" maxlength="64" required autofocus />
        </div>
        <p class="note note--error" id="unlock-error" role="alert" hidden></p>
        <button class="btn btn--ink btn--block" id="unlock-submit" type="submit">${LOCK_ICON}<span>Déverrouiller le transfert</span></button>
      </form>
      <p class="small" style="margin:12px 0 0">Le mot de passe est vérifié sur le serveur et n’est jamais enregistré en clair. Les tentatives sont limitées pour empêcher les essais en masse.</p>
    </section>`;
  const script = `
    (function(){
      var form=document.getElementById('unlock-form');
      var input=document.getElementById('unlock-password');
      var error=document.getElementById('unlock-error');
      var submit=document.getElementById('unlock-submit');
      if(!form)return;
      form.addEventListener('submit',async function(event){
        event.preventDefault();
        error.hidden=true;
        var password=input.value;
        if(!password){error.textContent='Saisissez le mot de passe.';error.hidden=false;input.focus();return;}
        submit.disabled=true;
        try{
          var response=await fetch(${JSON.stringify(unlockUrl)},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:password}),credentials:'same-origin'});
          var data=null;try{data=await response.json();}catch(e){}
          if(response.ok){window.location.reload();return;}
          error.textContent=(data&&data.error)||'Déverrouillage impossible. Réessayez.';
          error.hidden=false;
          input.select();
        }catch(e){
          error.textContent='Connexion impossible. Vérifiez votre réseau puis réessayez.';
          error.hidden=false;
        }finally{submit.disabled=false;}
      });
    })();`;
  const html = pageShell({
    title: 'Transfert protégé par mot de passe',
    body,
    script: `${localTimeScript()}\n${script}`,
  });
  return { html, status: 200 };
}

function fileTypeLabel(mime, name) {
  const type = String(mime || '').toLowerCase();
  const ext = /\.([a-z0-9]{1,10})$/i.exec(String(name || ''));
  if (type === 'application/pdf') return 'PDF';
  if (type.startsWith('image/')) return `Image ${type.slice(6).toUpperCase()}`;
  if (type.startsWith('video/')) return `Vidéo ${type.slice(6).toUpperCase()}`;
  if (type.startsWith('audio/')) return `Audio ${type.slice(6).toUpperCase()}`;
  if (type.includes('zip')) return 'Archive ZIP';
  if (type.includes('word') || type.includes('document')) return 'Document';
  if (type.includes('sheet') || type.includes('excel')) return 'Tableur';
  if (type.includes('presentation') || type.includes('powerpoint')) return 'Présentation';
  if (type.startsWith('text/')) return `Texte ${type.slice(5).toUpperCase()}`;
  if (ext) return `Fichier .${ext[1].toLowerCase()}`;
  return 'Fichier';
}

export function renderTransferRecipientPage({ id, transfer, files }) {
  const encodedId = encodeURIComponent(id);
  const expiresIso = new Date(transfer.expires_at).toISOString();
  const fileRows = files.map((file) => `
    <div class="file">
      <span class="file__icon">${FILE_ICON}</span>
      <div class="file__main">
        <strong>${escapeHtml(file.name)}</strong>
        <small>${escapeHtml(fileTypeLabel(file.mime, file.name))} · ${escapeHtml(formatBytes(file.size))}</small>
      </div>
      <a class="btn btn--sm" href="/api/transfers/${encodedId}/files/${encodeURIComponent(file.id)}" download="${escapeHtml(file.name)}">Télécharger</a>
    </div>`).join('');
  const body = `
    <div class="hero">
      <span class="hero__icon">${FILE_ICON}</span>
      <div>
        <p class="kicker">Fichiers partagés avec vous</p>
        <h1>Votre transfert est prêt</h1>
        <p class="lead">${files.length} fichier${files.length > 1 ? 's' : ''} · ${escapeHtml(formatBytes(transfer.total_size))} · ${transfer.password_hash ? 'protégé par mot de passe' : 'aucun compte requis pour télécharger'}.</p>
      </div>
    </div>
    <section class="card">
      <div class="meta">
        <div class="meta__item"><span>Expire le</span><strong><time datetime="${expiresIso}" data-local>${escapeHtml(formatUtcFr(transfer.expires_at))}</time></strong></div>
        <div class="meta__item"><span>Téléchargements du lot</span><strong>${Number(transfer.downloads) || 0}</strong></div>
        <div class="meta__item"><span>Envoyé le</span><strong><time datetime="${new Date(transfer.created_at).toISOString()}" data-local>${escapeHtml(formatUtcFr(transfer.created_at))}</time></strong></div>
      </div>
      <div class="files">${fileRows}</div>
      <div class="actions">
        <a class="btn btn--ink" href="/api/transfers/${encodedId}/zip">${ARCHIVE_ICON}<span>Tout télécharger en ZIP</span></a>
        <button type="button" class="btn" id="copy-link">${LINK_ICON}<span>Copier ce lien</span></button>
      </div>
      <p class="note note--blue" style="margin-bottom:0"><strong>À vérifier avant d’ouvrir :</strong> ces fichiers proviennent de l’expéditeur du lien. Ne les ouvrez que si vous faites confiance à cette personne. Les liens de téléchargement restent actifs jusqu’à l’expiration indiquée.</p>
    </section>`;

  const script = `
    (function(){
      ${localTimeScript()}
      var copy=document.getElementById('copy-link');
      if(copy){copy.addEventListener('click',async function(){
        var text=window.location.href;
        var ok=false;
        try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);ok=true;}}catch(e){}
        if(!ok){try{var area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();ok=document.execCommand('copy');area.remove();}catch(e){}}
        var label=copy.querySelector('span');
        if(label)label.textContent=ok?'Lien copié !':'Copie impossible';
        setTimeout(function(){if(label)label.textContent='Copier ce lien';},2000);
      });}
    })();`;
  const html = pageShell({ title: 'Votre transfert de fichiers', body, script });
  return { html, status: 200 };
}

/* ========================== Lien court : états =========================== */

export function renderShortLinkNoticePage(kind, { expiresAt = null } = {}) {
  const configs = {
    expired: {
      status: 410,
      icon: 'blue',
      iconSvg: CLOCK_ICON,
      kicker: 'Lien court expiré',
      title: 'Ce lien court a expiré',
      lead: `Ce lien n’est plus actif depuis le ${formatUtcFr(expiresAt)}. Il ne redirige plus vers sa destination.`,
      badge: 'Expiré',
      badgeClass: 'status--bad',
      note: 'Demandez au créateur du lien de vous en fournir un nouveau.',
    },
    disabled: {
      status: 410,
      icon: 'red',
      iconSvg: CLOCK_ICON,
      kicker: 'Lien court désactivé',
      title: 'Ce lien court est désactivé',
      lead: 'Le créateur du lien l’a désactivé. Il ne redirige plus vers sa destination pour le moment.',
      badge: 'Désactivé',
      badgeClass: 'status--bad',
      note: 'Si le lien a été réactivé entre-temps, rechargez cette page dans quelques minutes.',
    },
    missing: {
      status: 404,
      icon: 'soft',
      iconSvg: LINK_ICON,
      kicker: 'Lien court introuvable',
      title: 'Lien introuvable ou supprimé',
      lead: 'Ce lien court n’existe pas ou son créateur l’a supprimé. Il ne redirige plus.',
      badge: 'Introuvable',
      badgeClass: 'status--bad',
      note: 'Vérifiez l’adresse complète du lien : les majuscules et les minuscules comptent.',
    },
    unavailable: {
      status: 503,
      icon: 'soft',
      iconSvg: LINK_ICON,
      kicker: 'Service indisponible',
      title: 'Le raccourcisseur est momentanément indisponible',
      lead: 'Le service de liens courts ne répond pas pour le moment. Réessayez dans quelques minutes.',
      badge: 'Indisponible',
      badgeClass: 'status--bad',
      note: 'Le problème est temporaire ; aucun lien n’est supprimé.',
    },
  };
  const config = configs[kind] || configs.missing;
  const body = `
    <div class="hero">
      <span class="hero__icon hero__icon--${config.icon}">${config.iconSvg}</span>
      <div>
        <p class="kicker">${escapeHtml(config.kicker)}</p>
        <h1>${escapeHtml(config.title)}</h1>
        <p class="lead">${escapeHtml(config.lead)}</p>
      </div>
    </div>
    <section class="card">
      <span class="status ${config.badgeClass}">${escapeHtml(config.badge)}</span>
      <p style="margin:0 0 14px">${escapeHtml(config.note)}</p>
      <div class="actions">
        <a class="btn btn--ink" href="${TOOL_URLS.shortener}">Raccourcir un lien</a>
        <a class="btn" href="/">Retour à Boussole</a>
      </div>
    </section>`;
  return { html: pageShell({ title: config.title, body }), status: config.status };
}
