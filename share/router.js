/* Boussole — routeur du partage : liens courts, transferts de fichiers et
   configuration publique des limites réelles. */

import { jsonResponse, errorResponse } from './util.js';
import { ensureShareSchema, maybeCleanup } from './db.js';
import { handleLinksRoute, publicLinkConfig } from './links.js';
import { handleTransfersRoute, publicTransferConfig } from './transfers.js';
import { renderTransferUnavailablePage, htmlResponse } from './pages.js';

export async function handleShareConfig(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, 'method_not_allowed', 'Méthode non autorisée.', {}, { allow: 'GET, HEAD' });
  }
  const links = publicLinkConfig();
  const transfer = publicTransferConfig(env);
  let available = Boolean(env && env.DB);
  if (available) {
    try {
      await ensureShareSchema(env);
    } catch {
      available = false;
    }
  }
  links.enabled = available;
  transfer.enabled = available && Boolean(env.FILES);
  const body = { available, transfer: { ...transfer, enabled: transfer.enabled }, links };
  if (request.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  return jsonResponse(body);
}

export async function handleShare(request, env, ctx, url) {
  const path = url.pathname;
  if (!(path === '/api/share/config' || path.startsWith('/api/links') || path.startsWith('/s/') || path === '/s'
    || path.startsWith('/api/transfers') || path.startsWith('/t/'))) {
    return null;
  }
  if (!env || !env.DB) {
    if (path.startsWith('/t')) {
      const page = renderTransferUnavailablePage(503);
      return htmlResponse(request.method === 'HEAD' ? '' : page.html, page.status);
    }
    return errorResponse(503, 'share_unavailable', 'Le service de partage n’est pas configuré sur cet hébergement.');
  }
  maybeCleanup(env, ctx);
  if (path === '/api/share/config') return handleShareConfig(request, env);
  if (path === '/api/links' || path.startsWith('/api/links/') || path === '/s' || path.startsWith('/s/')) {
    return handleLinksRoute(request, env, ctx, url);
  }
  if (path === '/api/transfers' || path.startsWith('/api/transfers/') || path === '/t' || path.startsWith('/t/')) {
    return handleTransfersRoute(request, env, ctx, url);
  }
  return null;
}

export { maybeCleanup, ensureShareSchema };
