import { defineConfig } from 'vite';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import worker from './worker.js';
import { createLocalShareEnv } from './share/local-adapter.js';

/* En développement, les variables facultatives peuvent être placées dans
   .dev.vars (même format que Wrangler, ignoré par Git) ou dans
   l’environnement du terminal. */
function readDevVars() {
  const vars = {};
  try {
    const file = path.resolve(process.cwd(), '.dev.vars');
    if (!fs.existsSync(file)) return vars;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      let value = trimmed.slice(index + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (key) vars[key] = value;
    }
  } catch {
    /* .dev.vars facultatif */
  }
  return vars;
}

const DEV_VARS = readDevVars();
const devEnv = (name) => process.env[name] || DEV_VARS[name] || '';

/* Le module de compte (interface, synchronisation, Google Agenda) est branché
   sur l’application existante sans modifier src/main.js : ce greffon ajoute
   son import en tête de main.js, en développement comme au build Cloudflare. */
function accountBootPlugin() {
  return {
    name: 'boussole-account-boot',
    enforce: 'pre',
    transform(code, id) {
      const cleanId = id.split('?')[0].replace(/\\/g, '/');
      if (!cleanId.endsWith('/src/main.js')) return null;
      if (code.includes("./lib/account-boot.js")) return null;
      return { code: `import './lib/account-boot.js';\n${code}`, map: null };
    },
  };
}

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
        const isAiRoute = pathname === '/api/fetch' || pathname === '/api/ai' || pathname === '/api/weather' || pathname === '/api/site/inspect';
        const isAccountRoute = pathname === '/api/account/config'
          || pathname === '/api/account/status'
          || pathname === '/api/calendar/connect'
          || pathname === '/api/calendar/sync'
          || pathname === '/api/calendar/disconnect';
        const isShareRoute = pathname === '/api/share/config'
          || pathname === '/api/links' || pathname.startsWith('/api/links/')
          || pathname === '/s' || pathname.startsWith('/s/')
          || pathname === '/api/transfers' || pathname.startsWith('/api/transfers/')
          || pathname === '/t' || pathname.startsWith('/t/');
        const isYoutubeRoute = pathname === '/api/youtube/config'
          || pathname === '/api/youtube/download'
          || pathname === '/api/youtube/progress';
        if (!isAiRoute && !isShareRoute && !isAccountRoute && !isYoutubeRoute) return next();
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
            SUPABASE_URL: devEnv('SUPABASE_URL'),
            SUPABASE_ANON_KEY: devEnv('SUPABASE_ANON_KEY'),
            GOOGLE_CLIENT_ID: devEnv('GOOGLE_CLIENT_ID'),
            GOOGLE_CLIENT_SECRET: devEnv('GOOGLE_CLIENT_SECRET'),
            TOKEN_ENCRYPTION_KEY: devEnv('TOKEN_ENCRYPTION_KEY'),
            RAPIDAPI_KEY: devEnv('RAPIDAPI_KEY'),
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
  plugins: [accountBootPlugin(), pageRelayPlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2022',
  },
});
