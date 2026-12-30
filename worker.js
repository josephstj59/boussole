/* Boussole — Worker Cloudflare.
   - /api/fetch : relais de lecture de pages Web (voir ai/fetch-proxy.js).
   - /api/ai : relais IA multi-fournisseurs (voir ai/relay.js).
   - /api/weather : relais météo (voir ai/weather-proxy.js).
   - /api/links, /s/:slug, /api/transfers, /t/:id : partage et liens
     (voir share/router.js ; stockage D1 + R2, sans IA).
   - /api/account/*, /api/calendar/* : compte Google, synchronisation
     Supabase et Google Agenda (voir account/router.js).
   - /api/youtube/* : téléchargement YouTube MP3/MP4 via une API tierce
     (voir media/youtube.js).
   - /api/site/inspect : inspection d’un site public (statut, en-têtes, HTML)
     pour les outils de vérification de sites (voir site/inspect.js).
   La clé API reste dans l’environnement du Worker et n’est jamais envoyée
   au navigateur. */

import { handleFetch, jsonError } from './ai/fetch-proxy.js';
import { handleAI } from './ai/relay.js';
import { handleWeather } from './ai/weather-proxy.js';
import { handleShare } from './share/router.js';
import { handleAccount } from './account/router.js';
import { handleYoutube } from './media/youtube.js';
import { handleSiteInspect } from './site/inspect.js';

export { isPrivateHost, jsonError } from './ai/fetch-proxy.js';
export { handleWeather, resetWeatherCache, weatherApiToWmo, owmToWmo } from './ai/weather-proxy.js';
// Cloudflare Workers n’accepte que des fonctions comme exports nommés d’un
// module Worker : les constantes (AI_QUOTA, AI_MAX_*, AI_DEFAULT_*) restent
// dans ai/relay.js, ai/tasks.js et ai/providers.js et ne sont pas réexportées ici.
export { handleAI, getAIStatus, resetAICache } from './ai/relay.js';
export { handleShare } from './share/router.js';
export { cleanupShareStorage } from './share/db.js';
export { handleAccount } from './account/router.js';
export { handleYoutube } from './media/youtube.js';
export { handleSiteInspect } from './site/inspect.js';

const SHARE_PAGE_PATHS = /^\/(?:t|s)(?:\/|$)/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/fetch') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return jsonError(405, 'Méthode non autorisée.');
      }
      return handleFetch(request);
    }
    if (url.pathname === '/api/ai') {
      return handleAI(request, env);
    }
    if (url.pathname === '/api/weather') {
      return handleWeather(request, env);
    }
    if (url.pathname === '/api/site/inspect') {
      return handleSiteInspect(request);
    }
    const isAccountRoute = url.pathname === '/api/account/config'
      || url.pathname === '/api/account/status'
      || url.pathname === '/api/calendar/connect'
      || url.pathname === '/api/calendar/sync'
      || url.pathname === '/api/calendar/disconnect';
    if (isAccountRoute) {
      return handleAccount(request, env, ctx, url);
    }
    const isYoutubeRoute = url.pathname === '/api/youtube/config'
      || url.pathname === '/api/youtube/download'
      || url.pathname === '/api/youtube/progress';
    if (isYoutubeRoute) {
      return handleYoutube(request, env, ctx, url);
    }
    const isShareRoute = url.pathname === '/api/share/config'
      || url.pathname === '/api/links' || url.pathname.startsWith('/api/links/')
      || url.pathname === '/s' || url.pathname.startsWith('/s/')
      || url.pathname === '/api/transfers' || url.pathname.startsWith('/api/transfers/')
      || url.pathname === '/t' || url.pathname.startsWith('/t/');
    if (isShareRoute) {
      try {
        const response = await handleShare(request, env, ctx, url);
        if (response) return response;
      } catch (error) {
        console.error('Erreur du service de partage', error);
        if (SHARE_PAGE_PATHS.test(url.pathname)) {
          return new Response(
            '<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Service momentanément indisponible — Boussole</title></head><body style="font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 18px;line-height:1.6"><h1>Service momentanément indisponible</h1><p>Le service de partage ne répond pas pour le moment. Réessayez dans quelques minutes.</p><p><a href="/">Retour à Boussole</a></p></body></html>',
            { status: 500, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60' } },
          );
        }
        return jsonError(500, 'Le service de partage est momentanément indisponible. Réessayez dans quelques minutes.');
      }
    }
    return env.ASSETS.fetch(request);
  },
};
