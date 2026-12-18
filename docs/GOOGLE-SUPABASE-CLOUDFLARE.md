# Guide pas à pas — Compte Google, synchronisation Supabase et Google Agenda

Ce guide configure tout ce qui est nécessaire pour que, sur Boussole :

1. vous vous connectiez avec **Google** (via Supabase Auth) ;
2. vos données Boussole (favoris, historique, notes, listes, budgets, habitudes, agendas, réglages…) se synchronisent **entre vos appareils** grâce à **Supabase** ;
3. les cinq outils d’agenda (**Gestionnaire de rendez-vous**, **Gestionnaire d’événements**, **Calendrier hebdomadaire**, **Agenda quotidien**, **Rappels**) se synchronisent **à double sens** avec **Google Agenda**.

Le site continue de fonctionner sans compte : la connexion est entièrement facultative.

> **Temps nécessaire :** environ 25 à 35 minutes la première fois.
> **Ce qu’il vous faut :** le site déjà déployé sur Cloudflare Workers (URL publique), un compte Google, un compte Supabase (gratuit) et un compte Google Cloud (gratuit).
> **Ne mettez jamais les secrets dans GitHub, dans `wrangler.jsonc` ou dans un message.** Ils se saisissent uniquement dans Cloudflare (et dans `.dev.vars` pour vos tests locaux, fichier ignoré par Git).

---

## 0. Avant de commencer : notez vos trois adresses

| Élément | Exemple | Où le trouver |
|---|---|---|
| `URL_SITE` | `https://boussole.mon-sous-domaine.workers.dev` | Tableau de bord Cloudflare → Workers & Pages → votre Worker → onglet du site (ou domaine personnalisé). **Sans slash final.** |
| Nom du Worker | `boussole` | Doit correspondre à `"name"` dans `wrangler.jsonc`. |
| `PROJECT_REF` | `abcdefghijklmnop` | Tableau de bord Supabase → Project Settings → General → Reference ID (aussi visible dans l’URL du tableau de bord). L’adresse API est `https://<PROJECT_REF>.supabase.co`. |

Si vous utilisez un domaine personnalisé (par exemple `https://boussole.exemple.fr`), utilisez-le comme `URL_SITE` et ajoutez aussi l’adresse `*.workers.dev` dans les listes d’URL (étapes 5 et 6).

### Variables à saisir au final (étape 7)

| Variable Cloudflare | Nature | Où l’obtenir | Secret ? |
|---|---|---|---|
| `SUPABASE_URL` | Texte | Supabase → Project Settings → API : `https://<PROJECT_REF>.supabase.co` | Non (mais peut être mise en secret) |
| `SUPABASE_ANON_KEY` | Secret | Supabase → Project Settings → API : clé **anon public** (ou **publishable** `sb_publishable_…`) | Oui |
| `GOOGLE_CLIENT_ID` | Texte | Google Cloud → Clients OAuth → votre client Web | Non |
| `GOOGLE_CLIENT_SECRET` | Secret | Google Cloud → Clients OAuth → votre client Web (affiché une fois) | Oui |
| `TOKEN_ENCRYPTION_KEY` | Secret | Générée par vous (32 octets aléatoires en base64, commande à l’étape 7) | Oui |

> **Important :** n’utilisez **jamais** la clé `service_role` ou `sb_secret_…` de Supabase pour `SUPABASE_ANON_KEY`. Boussole n’a pas besoin de clé secrète Supabase : la clé publique + les règles RLS suffisent, et le Worker chiffre lui-même le jeton Google Agenda.

---

## 1. Créer le projet Supabase

1. Ouvrez <https://supabase.com/dashboard> et connectez-vous (ou créez un compte gratuit).
2. Cliquez sur **New project**.
3. Renseignez :
   - **Project name** : `boussole` (peu importe) ;
   - **Database Password** : cliquez sur **Generate a password** et conservez-le de votre côté (Boussole ne s’en sert pas) ;
   - **Region** : une région proche de vous, par exemple **West EU (Paris)** ou **Central EU (Frankfurt)** ;
   - **Plan** : **Free**.
4. Cliquez sur **Create new project** et attendez la fin de la préparation (1 à 2 minutes).

---

## 2. Créer les tables Supabase (schéma SQL)

1. Dans le menu de gauche du projet Supabase, ouvrez **SQL Editor**.
2. Cliquez sur **New query**.
3. Ouvrez le fichier [`supabase/schema.sql`](../supabase/schema.sql) du dépôt, copiez **tout** son contenu et collez-le dans l’éditeur.
4. Cliquez sur **Run** (ou `Ctrl` + `Entrée`).
5. Le message **Success. No rows returned** doit s’afficher. Le script est réexécutable sans risque (il ne supprime aucune donnée).

**Vérification :** menu de gauche → **Table Editor** → vous devez voir exactement ces trois tables :

- `boussole_sync_documents` (vos données Boussole synchronisées) ;
- `boussole_google_calendar` (jeton Google Agenda chiffré) ;
- `boussole_calendar_links` (liens entre un événement Boussole et sa copie Google).

> Ne désactivez pas **Row Level Security (RLS)** : les politiques créées par le script garantissent que chaque compte ne voit que ses propres lignes (`auth.uid() = user_id`). Les droits anonymes sont révoqués.

---

## 3. Récupérer l’URL et la clé publique Supabase

1. Dans Supabase : **Project Settings** (roue dentée en bas à gauche), puis **API** (ou **API Keys** dans les nouvelles versions du tableau de bord).
2. Copiez **Project URL** : `https://<PROJECT_REF>.supabase.co`. Ce sera `SUPABASE_URL`.
3. Copiez la clé publique :
   - soit la ligne **anon / public** (clé qui commence généralement par `eyJ…`) ;
   - soit la clé **publishable** (`sb_publishable_…`) si votre projet utilise les nouvelles clés API.
   
   Ce sera `SUPABASE_ANON_KEY`.
4. Ne copiez **pas** la clé `service_role` / `secret` / `sb_secret_…`.

---

## 4. Configurer Google Cloud (connexion Google + Google Agenda)

Connectez-vous à <https://console.cloud.google.com/> avec le compte Google qui administrera le projet (vous pourrez ensuite autoriser n’importe quel compte Google comme utilisateur test).

### 4.1 Créer le projet Google Cloud

1. En haut de la page, cliquez sur le sélecteur de projet → **New project**.
2. Nom : `Boussole` → **Create**.
3. Vérifiez que le projet `Boussole` est bien sélectionné en haut.

### 4.2 Activer l’API Google Calendar

1. Menu ☰ → **APIs & Services** → **Library** (Bibliothèque).
2. Recherchez **Google Calendar API**.
3. Ouvrez-la et cliquez sur **Enable** (Activer).

### 4.3 Écran de consentement OAuth (Google Auth Platform)

Les libellés Google évoluent : selon la date, ces écrans s’appellent **APIs & Services → OAuth consent screen** ou **Google Auth Platform → Audience / Branding / Data Access**. Le contenu est le même.

1. Ouvrez **APIs & Services → OAuth consent screen** (ou **Google Auth Platform → Audience**).
2. Type d’utilisateur : **External** (Externe) → **Create**.
3. Remplissez :
   - **App name** : `Boussole` ;
   - **User support email** : votre adresse Gmail ;
   - **Developer contact information** : votre adresse Gmail.
4. Enregistrez (**Save and continue** / **Create**).
5. Dans **Audience** (ou **Test users**), cliquez sur **Add users** et ajoutez **toutes les adresses Gmail** que vous utiliserez pour vous connecter (au moins la vôtre). Tant que l’application est en mode **Testing**, seuls ces comptes peuvent se connecter.
6. Ouvrez **Data Access** (ou **Scopes** / **Scopes for Google APIs**) :
   - vérifiez que `openid`, `.../auth/userinfo.email` et `.../auth/userinfo.profile` sont présents (par défaut) ;
   - cliquez sur **Add or remove scopes** ;
   - dans le filtre, tapez `calendar.events` ;
   - cochez **`https://www.googleapis.com/auth/calendar.events`** (créer, lire, modifier, supprimer les événements de vos agendas) ;
   - cliquez sur **Update**, puis **Save**.

> En mode **Testing**, Google affiche un avertissement « Google n’a pas validé cette application ». C’est normal : cliquez sur **Advanced** (Paramètres avancés) → **Go to Boussole (unsafe)** / **Continuer**. Pour un usage strictement personnel avec quelques comptes, le mode Testing suffit (voir la limite des 7 jours au dépannage). Passer en **Production** avec le scope `calendar.events` demande une vérification Google.

### 4.4 Créer le client OAuth Web

1. Ouvrez **APIs & Services → Credentials** (ou **Google Auth Platform → Clients**), puis **Create credentials → OAuth client ID** (ou **Create client**).
2. **Application type** : **Web application**.
3. **Name** : `Boussole Web`.
4. **Authorized JavaScript origins** (Origines JavaScript autorisées) → **Add URI** :
   - `URL_SITE` (par exemple `https://boussole.mon-sous-domaine.workers.dev`) ;
   - `http://localhost:3000` (pour les tests locaux facultatifs).
5. **Authorized redirect URIs** (URI de redirection autorisés) → **Add URI** :
   - `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
   
   C’est **l’adresse de rappel Supabase**, pas l’adresse du site. Vous pouvez la copier telle quelle depuis Supabase : **Authentication → Providers → Google → Callback URL (for OAuth)** (étape 5). Le moindre caractère différent provoque `redirect_uri_mismatch`.
6. Cliquez sur **Create**.
7. Copiez le **Client ID** (se termine par `.apps.googleusercontent.com`) et le **Client secret** (commence par `GOCSPX-`). Le secret n’est affiché qu’à la création : conservez-le, vous le saisirez dans Supabase puis dans Cloudflare.

---

## 5. Activer le fournisseur Google dans Supabase

1. Dans Supabase : **Authentication** → **Providers** (ou **Sign In / Providers**).
2. Trouvez **Google** et cliquez dessus.
3. Activez l’interrupteur **Enable Sign in with Google** (ou **Enable**).
4. Collez :
   - **Client ID** : votre Client ID Google (`…apps.googleusercontent.com`) ;
   - **Client Secret** : votre secret Google (`GOCSPX-…`).
5. Cliquez sur **Save**.
6. Sur cette même page, copiez **Callback URL (for OAuth)** : elle doit être exactement `https://<PROJECT_REF>.supabase.co/auth/v1/callback`, identique à l’URI ajoutée dans Google Cloud à l’étape 4.4.

> L’application demande elle-même les scopes `openid email profile` et `https://www.googleapis.com/auth/calendar.events` au moment de la connexion. Aucun réglage de scope supplémentaire n’est nécessaire dans Supabase.

---

## 6. Déclarer les URL de redirection dans Supabase

1. Dans Supabase : **Authentication** → **URL Configuration**.
2. **Site URL** : `URL_SITE` (par exemple `https://boussole.mon-sous-domaine.workers.dev`).
3. **Redirect URLs** → **Add URL**, ajoutez :
   - `URL_SITE/**` (par exemple `https://boussole.mon-sous-domaine.workers.dev/**`) ;
   - `http://localhost:3000/**` (tests locaux facultatifs) ;
   - si vous utilisez aussi un domaine personnalisé ou l’adresse `workers.dev` en plus de `URL_SITE` : `https://boussole.mon-sous-domaine.workers.dev/**` et/ou `https://boussole.votre-domaine.fr/**`.
4. Cliquez sur **Save**.

> Sans `URL_SITE/**`, Supabase refuse de revenir sur votre site ou renvoie vers la mauvaise adresse.

---

## 7. Ajouter les variables dans Cloudflare Workers

1. Ouvrez le tableau de bord Cloudflare → **Workers & Pages** → votre Worker **boussole**.
2. Onglet **Settings** → **Variables and Secrets** (ou **Variables** → **Environment variables**).
3. Choisissez l’environnement **Production** (et refaites-le pour **Preview** si vous déployez des préversions).
4. Ajoutez une par une les cinq variables suivantes :

   | Nom | Valeur | Type |
   |---|---|---|
   | `SUPABASE_URL` | `https://<PROJECT_REF>.supabase.co` | Text / Texte |
   | `SUPABASE_ANON_KEY` | clé **anon public** ou **publishable** (`sb_publishable_…`) | Secret |
   | `GOOGLE_CLIENT_ID` | `…apps.googleusercontent.com` | Text / Texte |
   | `GOOGLE_CLIENT_SECRET` | `GOCSPX-…` | Secret |
   | `TOKEN_ENCRYPTION_KEY` | voir commande ci-dessous | Secret |

5. **Générer `TOKEN_ENCRYPTION_KEY`** (32 octets aléatoires encodés en base64). Dans un terminal :
   - macOS, Linux, Git Bash :
     ```bash
     openssl rand -base64 32
     ```
   - avec Node.js (Windows PowerShell, cmd, macOS, Linux) :
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     ```
   
   Copiez la chaîne obtenue telle quelle (une seule ligne, sans guillemets ni espaces). Elle doit représenter exactement 32 octets une fois décodée ; si elle est trop courte ou invalide, Google Agenda reste « non configuré » dans Boussole.
   
   > Conservez cette clé en lieu sûr. Si vous la changez ou la perdez, les jetons Google Agenda déjà enregistrés deviennent illisibles : il suffira de cliquer sur **Reconnecter Google Agenda** dans Boussole pour les remplacer. Ne la mettez ni dans GitHub, ni dans `wrangler.jsonc`, ni dans un fichier public.

6. Cliquez sur **Save** / **Deploy** après chaque ajout (ou une seule fois à la fin).
7. **Déployez une nouvelle version** pour que les variables soient prises en compte : bouton **Deploy** / **Retry deployment** dans **Deployments**, ou nouveau commit sur `main` (Cloudflare Workers Builds reconstruit et redéploie automatiquement).
8. Vérifiez dans un navigateur :
   ```
   URL_SITE/api/account/config
   ```
   (par exemple `https://boussole.mon-sous-domaine.workers.dev/api/account/config`)
   Vous devez obtenir un JSON de ce type (sans aucun secret) :
   ```json
   {
     "configured": true,
     "supabaseUrl": "https://<PROJECT_REF>.supabase.co",
     "supabaseAnonKey": "sb_publishable_…",
     "calendarConfigured": true,
     "guideUrl": "https://github.com/josephstj59/boussole/blob/main/docs/GOOGLE-SUPABASE-CLOUDFLARE.md"
   }
   ```
   - `"configured": false` → `SUPABASE_URL` ou `SUPABASE_ANON_KEY` manque ou est invalide, ou la nouvelle version n’est pas déployée.
   - `"calendarConfigured": false` → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ou `TOKEN_ENCRYPTION_KEY` manque ou la clé n’est pas un base64 valide de 32 octets.

### Tests locaux facultatifs (avant de tester en production)

1. Copiez `.dev.vars.example` en `.dev.vars` à la racine du projet, puis remplissez les cinq mêmes variables (`.dev.vars` est ignoré par Git).
2. Si vous utilisez `npm run dev` (http://localhost:3000), les URL `http://localhost:3000` (Google → origines JavaScript) et `http://localhost:3000/**` (Supabase → Redirect URLs) doivent être autorisées ; c’est déjà prévu aux étapes 4.4 et 6.
3. Lancez `npm run dev`, ouvrez http://localhost:3000, cliquez sur l’icône de compte en haut à droite, puis **Continuer avec Google**.
4. Note : pour `npx wrangler dev` (port 8787 par défaut), ajoutez `http://localhost:8787/**` dans Supabase (Redirect URLs) et `http://localhost:8787` dans Google (origines JavaScript).

---

## 8. Déployer le code puis rafraîchir le site

1. Le code de cette fonctionnalité est publié sur la branche `main` du dépôt `josephstj59/boussole`. Cloudflare Workers Builds doit lancer automatiquement un build ; attendez le statut vert dans **Deployments**.
2. Ouvrez `URL_SITE` puis forcez le rechargement pour remplacer l’ancienne version en cache : `Ctrl` + `Shift` + `R` (Windows/Linux) ou `Cmd` + `Shift` + `R` (Mac). Le service worker passe en `boussole-v17`.
3. En haut à droite, une nouvelle icône **compte** (silhouette) apparaît à côté de l’icône d’aide. Cliquez dessus : le panneau **Compte & synchro** s’ouvre. Si tout est configuré, la liste de vérification est verte et le bouton **Continuer avec Google** est affiché.

---

## 9. Vérifier que tout fonctionne (checklist complète)

### 9.1 Connexion Google

- [ ] Cliquer sur l’icône **compte** (en haut à droite) → panneau **Compte & synchro** → **Continuer avec Google**.
- [ ] Choisir votre compte Google (ajouté comme utilisateur test à l’étape 4.3).
- [ ] Sur l’écran de consentement, vérifier que la case **Google Agenda** (« Voir, modifier, partager et supprimer tous vos événements Google Agenda » / accès aux événements) est cochée, puis **Continuer**.
- [ ] Vous revenez automatiquement sur Boussole. Le panneau se rouvre et affiche votre nom, votre adresse e-mail, le badge **Connecté** et « Synchronisation entre appareils » avec le badge **À jour** (ou « En attente » le temps de la première synchronisation).
- [ ] La carte **Google Agenda** affiche **Connecté** (au besoin après quelques secondes).
- [ ] L’icône de compte en haut à droite porte un point vert.

### 9.2 Synchronisation entre appareils (Supabase)

- [ ] Sur cet appareil : ajoutez un favori, modifiez une note ou une liste. Le badge de synchronisation passe à **Synchronisation…** puis **À jour** en quelques secondes (ou cliquez sur **Synchroniser maintenant**).
- [ ] Ouvrez `URL_SITE` sur un deuxième appareil ou dans une fenêtre de navigation privée, cliquez sur l’icône de compte → **Continuer avec Google** → même compte Google.
- [ ] Vos favoris, votre historique, vos notes, listes, budgets, habitudes, agendas et réglages sont retrouvés.
- [ ] Modifiez un élément sur le deuxième appareil, attendez 2 secondes ou cliquez sur **Synchroniser maintenant**, puis rechargez le premier appareil : la modification apparaît.
- [ ] Dans Supabase → **Table Editor** → `boussole_sync_documents`, vous voyez des lignes avec votre `user_id` et vos clés `boussole:…`.

### 9.3 Synchronisation Google Agenda (aller-retour)

Ouvrez un outil d’agenda, par exemple **Gestionnaire de rendez-vous** (catégorie Organisation). Une barre **Google Agenda** apparaît en haut de l’outil : elle indique « Google Agenda · à jour … » et un bouton **Synchroniser**.

- [ ] Ajoutez un rendez-vous (titre, date, heure, lieu) dans Boussole, puis cliquez sur **Synchroniser** dans la barre de l’outil (ou dans la carte Google Agenda du panneau Compte) et attendez le message de confirmation.
- [ ] Ouvrez <https://calendar.google.com> sur votre **agenda principal** : l’événement y est, avec le bon titre, la bonne date, la bonne heure, le lieu et la description « Ajouté depuis Boussole · Rendez-vous ».
- [ ] Modifiez dans Google Agenda le **titre**, l’**heure** ou le **lieu** de cet événement. Revenez dans Boussole (ou rechargez la page), ouvrez l’outil : cliquez sur **Synchroniser** (ou attendez la synchronisation automatique, au plus tard 5 minutes). La modification apparaît dans Boussole.
- [ ] Supprimez l’événement dans Boussole, puis synchronisez : il disparaît de Google Agenda.
- [ ] Recréez un événement dans Boussole, synchronisez, puis supprimez-le dans Google Agenda : après synchronisation dans Boussole, il disparaît de l’outil Boussole.
- [ ] Refaites un test rapide avec les autres outils : **Gestionnaire d’événements**, **Calendrier hebdomadaire**, **Agenda quotidien**, **Rappels**.
- [ ] Vérifiez qu’un événement personnel déjà présent dans votre Google Agenda (créé sans Boussole) n’est **ni modifié, ni supprimé, ni importé** dans Boussole.

> **Limites voulues :** seuls les événements créés par Boussole sont synchronisés (ils portent une propriété privée `boussoleSource=boussole`). Les éléments cochés « faits » (rendez-vous/événements/rappels terminés) ne sont pas envoyés à Google. Un événement déplacé dans Google Agenda depuis l’**Agenda quotidien** (organisé par date et par heure) est recréé au nouveau créneau à la synchronisation suivante ; les autres outils conservent le même identifiant d’événement.

### 9.4 Comptes multiples sur le même navigateur

- [ ] Cliquez sur **Se déconnecter** dans le panneau Compte. Vos données locales restent sur l’appareil.
- [ ] Connectez-vous avec un **autre** compte Google test : Boussole efface d’abord les données locales de l’ancien compte, puis charge celles du nouveau (aucun mélange).
- [ ] Reconnectez-vous avec le premier compte : après la synchronisation, ses données reviennent depuis Supabase et Google Agenda.

### 9.5 Suppression complète (facultatif, à faire seulement si vous voulez tout effacer)

Dans **Compte & synchro** → carte **Supprimer mes données** → **Supprimer mes données (appareil + compte)** → cliquer une seconde fois pour confirmer. Sont supprimés : les données Boussole de l’appareil, les lignes du compte dans les trois tables Supabase (données synchronisées, jeton Google Agenda, liens) et les événements copiés dans Google Agenda **si Google Agenda est connecté**. Votre compte Google et les autres événements de votre agenda ne sont pas touchés. Vous restez connecté à Boussole, mais Google Agenda est déconnecté : un clic sur **Autoriser Google Agenda** permet de le relier de nouveau.

---

## 10. Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| Le panneau affiche « Configuration à terminer » ou « service de compte non configuré » | Variables Supabase absentes ou version pas redéployée | Vérifier `SUPABASE_URL` et `SUPABASE_ANON_KEY` dans Cloudflare, puis **redéployer** et ouvrir `/api/account/config`. |
| « Google Agenda n’est pas configuré côté serveur » (`calendarConfigured: false`) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ou `TOKEN_ENCRYPTION_KEY` manquant / clé de chiffrement invalide | Vérifier les trois variables ; régénérer `TOKEN_ENCRYPTION_KEY` avec la commande de l’étape 7 (32 octets base64, une seule ligne) ; redéployer. |
| Google affiche **`Error 400: redirect_uri_mismatch`** | L’URI de redirection Google ne correspond pas au callback Supabase | Dans Google Cloud → Clients → votre client Web → **Authorized redirect URIs**, ajouter exactement `https://<PROJECT_REF>.supabase.co/auth/v1/callback` (copiée depuis Supabase → Authentication → Providers → Google). Attendre 1 à 5 minutes. |
| Message « Adresse de retour refusée » ou retour sur une mauvaise page / `localhost` | URL de redirection non autorisée dans Supabase | Authentication → URL Configuration : Site URL = `URL_SITE`, et ajouter `URL_SITE/**` dans Redirect URLs. Sauvegarder. |
| « Le fournisseur Google n’est pas activé dans Supabase » | Fournisseur Google désactivé ou identifiants absents | Authentication → Providers → Google : activer, coller Client ID + Client Secret, **Save**. |
| Google affiche « Accès bloqué », « application non validée » ou `access_denied` | Compte non ajouté en utilisateur test (mode Testing), ou autorisation refusée | Google Auth Platform → **Audience** → **Test users** : ajouter l’adresse Gmail utilisée. Sur l’avertissement, **Advanced → Continue**. Recommencer la connexion et accepter les cases. |
| « L’autorisation Google Agenda est insuffisante / n’a pas été accordée » | La case Google Agenda n’a pas été cochée sur l’écran de consentement | Panneau Compte & synchro → **Reconnecter Google Agenda** (ou **Autoriser Google Agenda**) → sur l’écran Google, cocher l’accès à Google Agenda → Continuer. |
| « Google a refusé l’autorisation Agenda (jeton expiré ou révoqué) » | En mode **Testing**, Google expire les jetons de rafraîchissement au bout de **7 jours** ; ou accès révoqué dans votre compte Google | Cliquer sur **Reconnecter Google Agenda** et accepter de nouveau. Pour éviter de recommencer chaque semaine : publier l’application Google en **Production** (vérification Google requise pour `calendar.events`) ou, pour un usage intime, refaire l’autorisation chaque semaine. |
| « La base Supabase n’est pas initialisée » / code `42P01` / `PGRST205` | `supabase/schema.sql` n’a pas été exécuté dans le bon projet | Ouvrir **SQL Editor** du projet correspondant à `SUPABASE_URL`, coller et exécuter tout `supabase/schema.sql`, puis cliquer sur **Synchroniser maintenant**. |
| « Supabase a refusé l’accès (règles RLS) » | Politiques RLS absentes ou droits révoqués | Réexécuter `supabase/schema.sql` (idempotent), ne pas désactiver RLS. Vérifier que `SUPABASE_ANON_KEY` est bien la clé publique, pas une clé restreinte. |
| Erreur « Votre session a expiré » / 401 | Session Supabase ancienne ou projet Supabase en pause | Se déconnecter puis se reconnecter. Vérifier l’état du projet dans Supabase (un projet Free en pause se réveille depuis le tableau de bord). |
| La synchronisation des données ne se fait pas | Hors ligne, erreur réseau/Supabase, ou mauvaise clé | Vérifier le badge d’erreur dans Compte & synchro, cliquer sur **Synchroniser maintenant**, regarder la console du navigateur (F12). Vérifier `/api/account/config` et les lignes de `boussole_sync_documents` dans Supabase. |
| Un autre appareil ne reçoit pas les modifications | Comptes Google différents, ou synchronisation pas encore lancée | Vérifier que l’adresse e-mail affichée est identique sur les deux appareils ; cliquer sur **Synchroniser maintenant** des deux côtés puis attendre quelques secondes. |
| Les événements Boussole n’arrivent pas dans Google Agenda | API Calendar non activée, scope manquant, Google Agenda non connecté, ou barre indiquant une erreur | Vérifier l’étape 4.2 (API **Google Calendar API** activée) et 4.3 (scope `…/auth/calendar.events` dans Data Access) ; dans le panneau Compte, vérifier **Google Agenda : Connecté** ; cliquer sur **Synchroniser**. Vérifier aussi que l’élément n’est pas coché « fait » et que sa date est valide. |
| Une modification faite dans Google Agenda ne revient pas | Synchronisation automatique pas encore passée, ou modification locale plus récente | Cliquer sur **Synchroniser** dans la barre de l’outil (ou sur **Synchroniser Google Agenda** dans le panneau). En cas de conflit, la modification locale Boussole est prioritaire. La synchronisation automatique de l’agenda se fait toutes les 5 minutes maximum lorsque la page est ouverte. |
| « Impossible de vérifier l’état de Google Agenda » | Problème réseau ou Worker non redéployé | Recharger la page, vérifier `/api/account/config`, redéployer le Worker après modification des variables. |
| Les événements Google Agenda déjà copiés restent après une déconnexion de Google Agenda | La déconnexion retire seulement l’accès de Boussole à Google | Se reconnecter à Google Agenda puis utiliser **Supprimer mes données** (les copies Boussole sont supprimées), ou supprimer les événements manuellement dans Google Agenda. |

### Comprendre ce qui est synchronisé

- **Entre appareils (Supabase)** : toutes les clés `localStorage` préfixées `boussole:` (favoris, historique, notes, tâches, budgets, habitudes, agendas, réglages, contenus des outils…), **sauf** les données techniques de synchronisation, la session Google, et les jetons de gestion des outils de partage (`boussole:links:v1`, `boussole:transfers:v1`). La fusion se fait par horodatage : la modification la plus récente gagne (le serveur gagne en cas d’égalité exacte). Les suppressions sont propagées par des marqueurs de suppression.
- **Avec Google Agenda** : uniquement les événements des outils Gestionnaire de rendez-vous, Gestionnaire d’événements, Calendrier hebdomadaire, Agenda quotidien et Rappels, dans l’**agenda principal**, via des événements créés par Boussole et repérés par `extendedProperties.private.boussoleSource = boussole`. Le jeton de rafraîchissement Google est chiffré en AES-256-GCM côté Worker et stocké dans Supabase ; il n’est jamais renvoyé au navigateur. La clé de chiffrement reste dans les secrets Cloudflare.
- **Sécurité Supabase** : RLS activée sur les trois tables, chaque utilisateur authentifié n’accède qu’à ses lignes (`auth.uid() = user_id`), aucun accès anonyme, aucune clé `service_role`.
- **Coûts** : offres gratuites de Supabase, Cloudflare et Google Cloud suffisantes pour un usage personnel (sous réserve des quotas de chaque service).
