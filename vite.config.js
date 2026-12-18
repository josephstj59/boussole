import { defineConfig } from 'vite';
import { Readable } from 'node:stream';
import worker from './worker.js';
import { createLocalShareEnv } from './share/local-adapter.js';

/* En développement, Vite ne sert pas worker.js. Ce petit relais appelle le
   même gestionnaire que la production pour que les outils Web, le relais IA
   et « Partage et liens » fonctionnent. Les clés (GEMINI_API_KEY, ARK_API_KEY)
   restent côté processus Node, jamais dans le bundle client, et ne sont lues
   que si elles sont présentes dans l’environnement.
   Pour « Partage et liens », un adaptateur local imite D1 (node:sqlite) et R2
   (dossier temporaire) : les données ne quittent pas la machine de dev. */
function pageRelayPlugin() {
  return {
    name: 'boussole-page-relay',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathname = (req.url || '').split('?')[0];
        const isAiRoute = pathname === '/api/fetch' || pathname === '/api/ai' || pathname === '/api/weather';
        const isShareRoute = pathname === '/api/share/config'
          || pathname === '/api/links' || pathname.startsWith('/api/links/')
          || pathname === '/s' || pathname.startsWith('/s/')
          || pathname === '/api/transfers' || pathname.startsWith('/api/transfers/')
          || pathname === '/t' || pathname.startsWith('/t/');
        if (!isAiRoute && !isShareRoute) return next();
        try {
          // Derrière le proxy de prévisualisation, l’en-tête Host est l’adresse
          // interne du serveur Vite. On reconstruit l’origine publique à partir
          // de l’en-tête Origin (ou Referer) du navigateur pour que les liens
          // courts et les liens de transfert générés soient réellement utilisables.
          const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
          let publicOrigin = '';
          for (const candidate of [req.headers.origin, req.headers.referer]) {
            if (!candidate) continue;
            try {
              const parsed = new URL(candidate);
              if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                publicOrigin = parsed.origin;
                break;
              }
            } catch {
              /* ignoré */
            }
          }
          if (!publicOrigin) {
            const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
            const host = forwardedHost || req.headers.host || 'localhost';
            publicOrigin = `${forwardedProto === 'https' ? 'https' : 'http'}://${host}`;
          }
          const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
          let body;
          if (hasBody) {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            body = Buffer.concat(chunks);
          }
          const localShare = isShareRoute ? createLocalShareEnv() : null;
          const headers = { ...req.headers };
          if (isShareRoute) headers['x-boussole-dev-ip'] = req.socket.remoteAddress || '127.0.0.1';
          const options = { method: req.method, headers };
          if (hasBody) options.body = body;
          const request = new Request(new URL(req.url, publicOrigin), options);
          const env = {
            ASSETS: { fetch: () => new Response('Introuvable', { status: 404 }) },
            GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
            GEMINI_MODEL: process.env.GEMINI_MODEL || '',
            GEMINI_IMAGE_MODEL: process.env.GEMINI_IMAGE_MODEL || '',
            GEMINI_TTS_MODEL: process.env.GEMINI_TTS_MODEL || '',
            GEMINI_TTS_VOICE: process.env.GEMINI_TTS_VOICE || '',
            GEMINI_BASE_URL: process.env.GEMINI_BASE_URL || '',
            ARK_API_KEY: process.env.ARK_API_KEY || '',
            ARK_MODEL: process.env.ARK_MODEL || '',
            ARK_BASE_URL: process.env.ARK_BASE_URL || '',
            AI_PROVIDER: process.env.AI_PROVIDER || '',
            CLE_API_METEO: process.env.CLE_API_METEO || '',
            METEO_PROVIDER: process.env.METEO_PROVIDER || '',
            DB: localShare?.DB,
            FILES: localShare?.FILES,
            BOUSSOLE_DEV: localShare ? '1' : '',
          };
          const ctx = { waitUntil: (promise) => Promise.resolve(promise).catch(() => {}) };
          const response = await worker.fetch(request, env, ctx);
          res.statusCode = response.status;
          const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === 'set-cookie') return;
            res.setHeader(key, value);
          });
          if (cookies.length) res.setHeader('set-cookie', cookies);
          else {
            const singleCookie = response.headers.get('set-cookie');
            if (singleCookie) res.setHeader('set-cookie', singleCookie);
          }
          if (req.method === 'HEAD' || !response.body) {
            res.end();
            return;
          }
          const stream = Readable.fromWeb(response.body);
          stream.on('error', () => {
            if (!res.headersSent) res.statusCode = 502;
            res.end();
          });
          stream.pipe(res);
        } catch (error) {
          res.statusCode = 500;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: error?.message || 'Relais indisponible.' }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [pageRelayPlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2022',
  },
});
