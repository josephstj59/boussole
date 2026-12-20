# Boussole — Outils du quotidien

Boussole réunit **592 outils pratiques dans 25 dossiers thématiques**, dont 78 outils IA, utilisables directement dans le navigateur, sans compte. Les convertisseurs classiques (Audio, Vidéo, Document, Code) fonctionnent localement, sans IA ; le module « Speech to text en direct » s’appuie sur la reconnaissance vocale du navigateur. Deux outils en ligne, **YTMP3** et **YTMP4** (dossier « Vidéo et YouTube »), préparent le téléchargement d’une vidéo YouTube en audio MP3 ou en vidéo MP4 via une API tierce, avec la clé facultative `RAPIDAPI_KEY`.

## Structure

- `index.html`, `src/` : application front-end (Vite, JavaScript vanilla).
- `public/` : service worker, manifeste PWA, polices et modules WASM (7-Zip, RAR, AVIF).
- `worker.js`, `ai/`, `share/`, `account/`, `media/` : Worker Cloudflare (relais IA, lecture de pages, météo, partage de fichiers et liens courts, compte Google et Agenda, téléchargement YouTube).
- `share/local-adapter.js` : adaptateurs D1/R2 locaux pour Vite et les tests (non déployé).
- `wrangler.jsonc` : configuration Cloudflare Workers (assets statiques + Worker ; stockage D1/R2 optionnel en commentaire).
- `tests/` : suite de tests Node.
- `site.json`, `sites.manifest.json` : hébergement Freebuff d’origine, non utilisés par Cloudflare. Pour Cloudflare, seul `wrangler.jsonc` fait foi.

## Développement local

Prérequis : Node.js **22.19 ou plus récent** (exigé par Wrangler 4.176 et Vite 8).

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # suite de tests
npm run build    # génère ./dist
```

Les clés facultatives (`GEMINI_API_KEY`, `ARK_API_KEY`, `CLE_API_METEO`, `SAFE_BROWSING_API_KEY`, `RAPIDAPI_KEY`, etc.) se placent dans `.dev.vars` ou dans l’environnement. Voir `.dev.vars.example`.

## Déploiement Cloudflare Workers

Le dépôt est prêt pour **Cloudflare Workers Builds** (déploiement automatique à chaque envoi sur `main`) ou pour un déploiement manuel avec Wrangler. La configuration par défaut déploie le site complet et les outils IA ; le stockage partagé (D1/R2) est optionnel et expliqué plus bas.

### Workers Builds (recommandé)

1. Ouvrir le tableau de bord Cloudflare → **Workers & Pages** → **Créer** → **Workers Builds** → **Importer un dépôt**.
2. Choisir le dépôt GitHub `josephstj59/boussole`, la branche de production `main` et le nom de Worker `boussole` (il doit correspondre à `name` dans `wrangler.jsonc`).
3. Régler :
   - Répertoire racine : `/`
   - Commande de build : `npm run build`
   - Commande de déploiement : `npx wrangler deploy`
4. Enregistrer et déployer. Cloudflare installe les dépendances, construit `dist/`, puis déploie le Worker avec ses fichiers statiques.
5. Ajouter les secrets facultatifs dans **Settings → Variables and Secrets** du Worker :
   - `GEMINI_API_KEY` : outils IA (sans clé, ils restent en mode local quand c’est possible).
   - `CLE_API_METEO` : service météo.
   - `SAFE_BROWSING_API_KEY` : filtrage des liens courts.
   - `RAPIDAPI_KEY` : outils YTMP3 et YTMP4 (API tierce YouTube Info & Download sur RapidAPI, plan gratuit). Voir « Téléchargement YouTube » ci-dessous.
   - `ARK_API_KEY` : fournisseur IA alternatif.

Aucun stockage n’est nécessaire pour cette première mise en ligne : elle fonctionne avec le jeton généré automatiquement par Workers Builds. Le site est disponible sur `https://boussole.<sous-domaine>.workers.dev` et peut être associé à un domaine personnalisé dans Cloudflare.

### Activer le stockage (partage de fichiers, liens courts, quotas IA durables)

Sans D1/R2, le partage de fichiers et les liens courts sont désactivés (message clair dans l’outil) et les quotas IA restent limités en mémoire par instance du Worker. Pour les activer, créez les ressources puis déclarez les liaisons dans `wrangler.jsonc`.

**Méthode manuelle (fiable avec le jeton par défaut de Workers Builds) :**

1. Activer R2 dans le tableau de bord Cloudflare (**R2 Object Storage** → activer R2) si ce n’est pas déjà fait.
2. En local, avec votre compte Cloudflare :

   ```bash
   npx wrangler login
   npx wrangler d1 create boussole-db      # copiez le database_id affiché
   npx wrangler r2 bucket create boussole-files
   ```

3. Dans `wrangler.jsonc`, décommenter les blocs `d1_databases` et `r2_buckets`, remplacer `REMPLACER_PAR_L_ID_D1` par l’identifiant copié, et garder `"database_name": "boussole-db"` et `"bucket_name": "boussole-files"`.
4. Si Workers Builds refuse la liaison D1, ouvrir **My Profile → API Tokens**, éditer le jeton **Workers Builds** et ajouter la permission **Account → D1 → Edit**, puis relancer le build.
5. Envoyer sur `main`. Le schéma de base est créé automatiquement par le Worker au premier appel du partage.

**Méthode automatique :** Wrangler peut créer la base et le bucket au premier déploiement. Pour cela, activer R2 sur le compte, ajouter la permission **Account → D1 → Edit** au jeton **Workers Builds**, puis décommenter les deux blocs dans `wrangler.jsonc` en retirant `"database_id"` (garder `"binding": "DB"` et `"binding": "FILES"`). Sans ces deux prérequis, le provisionnement D1/R2 échoue (erreurs Cloudflare `10021`/`10042`).

### Déploiement manuel

```bash
npm install
npx wrangler login
npm run deploy   # npm run build puis wrangler deploy
```

Pour ajouter un secret :

```bash
npx wrangler secret put GEMINI_API_KEY
```

### Vérification locale du Worker

```bash
npm run build
npx wrangler dev   # http://localhost:8787
```

`wrangler dev` utilise le même runtime Cloudflare (workerd) que la production. Les blocs D1/R2 commentés peuvent être décommentés pour tester le partage en local (ressources simulées par Wrangler).

## Téléchargement YouTube (YTMP3 / YTMP4)

Les outils **YTMP3** et **YTMP4** (dossier « Vidéo et YouTube ») demandent au Worker de préparer le fichier avec l’API tierce **YouTube Info & Download API** hébergée sur RapidAPI, puis téléchargent le fichier directement depuis le lien temporaire fourni par ce service (aucun fichier ne transite par Boussole). Sans clé, les deux outils affichent un message clair et restent désactivés.

1. Créer un compte gratuit sur RapidAPI, puis ouvrir la fiche de l’API : <https://rapidapi.com/valsuttlej53/api/youtube-info-download-api>.
2. S’abonner au plan **Basic (0 $, gratuit)** : 500 unités par jour, soit environ 125 téléchargements MP3 ou MP4 par jour (4 unités par téléchargement jusqu’à 1080p).
3. Copier la clé `X-RapidAPI-Key` affichée dans le bloc de code de l’onglet **Endpoints** (ou dans le tableau de bord RapidAPI → **API Keys**).
4. Dans Cloudflare → Worker `boussole` → **Settings → Variables and Secrets**, ajouter `RAPIDAPI_KEY` (type Secret) pour la production, puis déployer ou relancer le dernier déploiement.

Limites et cadre : le plan gratuit est plafonné à 500 unités par jour ; une fois le quota atteint, l’API refuse les demandes et les outils l’indiquent clairement. Les liens de téléchargement renvoyés par le service sont temporaires. Le Worker limite aussi les conversions par connexion (15 par tranche de 10 minutes). Téléchargez uniquement des contenus que vous avez le droit d’utiliser (vos propres vidéos, licence Creative Commons, ou contenus pour lesquels YouTube propose un téléchargement) : YouTube interdit le téléchargement non autorisé dans ses conditions d’utilisation.

## Fonctionnement hors ligne et sécurité

- Les conversions classiques (Audio, Vidéo, Document, Code) s’effectuent dans le navigateur ; FFmpeg.wasm et les décodeurs sont chargés à la demande.
- Le service worker met en cache l’interface pour un usage hors ligne.
- Les clés API restent dans l’environnement du Worker et ne sont jamais envoyées au navigateur.
- Le partage de fichiers utilise D1 (métadonnées, quotas) et R2 (contenu), avec nettoyage automatique des données expirées.
