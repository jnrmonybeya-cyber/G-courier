# Refonte UI « dashboard cloud 3 colonnes » — G·Courrier

La refonte remplace intégralement la feuille de style et les sept vues du frontend par un layout à trois colonnes : sidebar sombre `#2B3044` avec encart de raccourcis `#343A52` et CTA ambre `#FFA800`, zone centrale `#F4F6FA` (dossiers récents, registre, mini-cartes), panneau droit blanc avec donut SVG pur, répartition par flux et carte promotionnelle rôle-dépendante. La grille CSS est bien `240px 1fr 300px` avec repli en deux colonnes puis une seule, la police Plus Jakarta Sans est chargée depuis Google Fonts uniquement, et aucune dépendance npm n'a été ajoutée : les icônes sont des SVG inline regroupés dans un nouveau module `js/ui.js`, qui centralise aussi l'échappement HTML, les badges, les toasts et les squelettes animés. Le socle applicatif est intact : `app/server/*`, `js/api.js`, `js/usePermissions.js` et `js/navigationConfig.js` portent des horodatages antérieurs à la fenêtre d'édition de la refonte, les gardes de session/RBAC de `app.js` n'ont pas bougé, et le masquage des onglets chef (`stats.view`, `users.manage`) pour `OPERATEUR_SAISIE` reste porté par `navFor(usePermissions(user))`. En revanche, plusieurs raccourcis introduits par la refonte elle-même sont morts ou partiellement branchés : les liens filtrés vers le registre perdent leur paramètre d'URL, la recherche globale de la topbar n'agit que sur la vue registre, et la sémantique des segments du donut mélange des populations qui se recouvrent.

**Watch for:** liens profonds `/courriers?status=…` et `?direction=…` silencieusement ignorés ; barre de recherche globale inactive hors du registre ; donut dont les segments additionnent entrants + sortants + statuts ; pastilles de lignes colorées par flux uniquement (jamais orange « en attente » ni corail « urgent ») ; vérification navigateur consignée nulle part.

**Verdict**: NEEDS_CHANGES

## High-level view

La navigation reste la source unique `navigationConfig.js`, filtrée par permission côté client, doublée du garde de route 403 dans `app.js` et de la matrice serveur : un opérateur ne voit ni Tableau de bord ni Utilisateurs, et y accéder par URL directe affiche la page 403 stylée. C'est le point le plus sensible de la refonte et il est préservé bout en bout.

Le panneau droit devient un hôte partagé (`#aside`) que chaque vue remplit via `asidePanel()` : donut de traitement et répartition sur le dashboard et le registre, aide contextuelle sur la saisie, actions de workflow sur la fiche courrier, formulaire de création de compte côté chef sur la vue utilisateurs. Le défaut commun est la sémantique du donut, dont les segments additionnent des populations qui se recouvrent, et le fait que la carte promotionnelle par défaut du shell est immédiatement écrasée par chaque vue (donc jamais visible en pratique).

Le dashboard chef assemble dossiers récents, file des dix courriers en attente avec actions Valider/Assigner inline, mini-cartes assignées et panneau statistique à partir de trois appels API parallèles ; les statistiques du donut proviennent de `/api/stats` tandis que urgents et validés sont recalculés côté client sur la liste des mails, deux bases différentes mélangées dans le même anneau.

Le registre garde ses filtres (type, statut, priorité) sous forme de chips pill, sa recherche globale debouncée de 300 ms, et ses actions rapides rôle-dépendantes ; la saisie conserve création, brouillon, correction de brouillon/rejet, upload clic-glisser base64. Deux raccourcis de la refonte restent néanmoins sans effet : les liens profonds avec paramètres d'URL et la recherche globale sur les autres vues.

La contrainte « `app.js` ajustable uniquement dans `shell()` et `renderLoginOnly()` » n'est pas respectée à la lettre : un import de `ui.js` et l'affectation de `state.routeTitle` touchent aussi le haut du fichier et le corps de `render()`. Les gardes, la session et les imports de vues sont inchangés, donc sans impact comportemental, mais c'est un écart formel au cahier des charges.

La traçabilité de la vérification demandée au codeur est incomplète : le dépôt n'est pas un dépôt git (aucun commit à relire), `CHECKLIST-TESTS.md` documente la recette RBAC/workflow et référence bien les nouveaux fichiers, et `server.log` atteste d'un démarrage sur le port 4260, mais rien ne consigne les chargements d'assets ni le parcours navigateur (chef trois colonnes + donut, masquage opérateur, 403, formulaire stylé).

<details>
<summary>Issues (8)</summary>

1. **Liens profonds filtrés ignorés** — `mails.js` n'initialise jamais ses filtres depuis `location.search`, donc `/courriers?status=EN_ATTENTE` et `/courriers?direction=IN` (cartes dossiers du dashboard, CTA « Ouvrir la file », promo du shell) affichent le registre non filtré. Lire `URLSearchParams` au rendu et pré-sélectionner les chips correspondantes.
2. **Recherche globale morte hors registre** — l'input `#global-search` de la topbar n'est branché que dans `mails.js` ; sur dashboard, saisie, utilisateurs et fiche courrier, la saisie ne déclenche rien et est perdue à la navigation suivante (le shell est reconstruit). Rediriger vers `/courriers?q=…` ou masquer l'input hors registre.
3. **Segments du donut non additifs** — l'anneau additionne `entrants + sortants + clos + urgents` (populations qui se recouvrent), donc les longueurs d'arcs ne représentent aucune partition et contredisent le pourcentage central (`clos / total`). Construire les segments sur une partition (traités / en attente / rejets, ou flux uniquement).
4. **Bases mélangées dans le donut du dashboard** — `clos`, `enAttente`, `entrants` viennent de `/api/stats` (périmètre global) tandis que `urgents` et le dénominateur `mails.length` sont recalculés sur la liste chargée : les proportions n'ont pas d'unité commune. Tout dériver de la même réponse.
5. **Pastilles de lignes non conformes à la charte** — `rowDot()` colore par direction (bleu entrant, menthe sortant) sauf pour clôturé/brouillon ; les pastilles orange « en attente » et corail « urgent » prévues par la charte n'apparaissent jamais dans les tableaux. Faire primer statut/priorité sur direction pour les cas prévus.
6. **Assignation rapide sans destinataire** — le bouton « Assigner » du dashboard et du registre n'envoie qu'un commentaire issu d'un `prompt()` ; le serveur accepte `assignedToId` absent et laisse `assigned_to` à null, donc le courrier passe « Assigné » sans agent. Réutiliser le sélecteur d'agent de la fiche courrier ou exiger `assignedToId`.
7. **Échappement dans un toast textContent** — `login.js` passe le nom complet déjà échappé HTML à `toast()`, qui utilise `textContent` : un nom avec apostrophe s'affiche avec son entité littérale (`O&#39;Brien`). Supprimer `esc()` à cet endroit.
8. **Vérification navigateur non consignée** — aucun git (donc aucun message de commit), `server.log` réduit au démarrage sur 4260, et `CHECKLIST-TESTS.md` ne consigne ni les codes 200 des assets ni le parcours chef/opérateur/403/saisie demandé. Compléter la trace de vérification.

</details>

<details>
<summary>Details</summary>

### Périmètre protégé et couche RBAC

Les fichiers déclarés intouchables (`app/server/*`, `js/api.js`, `js/usePermissions.js`, `js/navigationConfig.js`) portent tous des horodatements antérieurs (19:21–19:23) à la fenêtre d'édition de la refonte (20:24–20:27), alors que styles, shell et vues ont été réécrits ; sans historique git, c'est une présomption forte mais non prouvée ligne à ligne. La chaîne de masquage est intacte et confirmée : `navigationConfig.js` attache `stats.view` à `/dashboard` et `users.manage` à `/utilisateurs`, `usePermissions.js` renvoie `can() === false` pour ces clés quand le rôle est `OPERATEUR_SAISIE`, la sidebar n'affiche alors que « Registre des courriers » et « Saisie rapide », et le garde de route de `app.js` déclenche la vue 403 stylée (pastille corail 403, cadenas SVG, bouton ambre de retour vers `/saisie`) sur accès direct.

### Shell trois colonnes et écarts sur `app.js`

Le shell reconstruit à chaque rendu les trois régions : sidebar (marque `G·Courrier` avec point ambre, icônes SVG stroke 1.5 px, barre active de 3 px `#FFA800`, encart `#343A52` de raccourcis « Saisir Entrant / Saisir Sortant », CTA pleine largeur « + Nouveau courrier »), zone centrale (topbar recherche + titre + badge de rôle + déconnexion) et panneau droit (cloche avec pastille ambre, engrenage, avatar initiales sur ambre, hôte `#aside`). Les attributs dont dépend l'interception globale des liens (`href` internes, exclusion des `/api/`) et le bouton `#logout` sont conservés ; les actions de vues reposent toujours sur des attributs `data-action`, `data-quick`, `data-toggle`, `data-role`, `data-reset` liés dans chaque vue. Deux retouches sortent néanmoins du périmètre autorisé : l'import des utilitaires `ui.js` en tête de fichier et l'affectation de `state.routeTitle` dans `render()` pour alimenter le titre de la topbar. Les gardes de session, la redirection post-connexion (`/dashboard` chef, `/saisie` opérateur) et le 403 par permission sont identiques à l'ancien comportement, donc l'écart est formel, pas comportemental ; il vaut la peine d'être explicité au demandeur plutôt que refactoré à froid. Hors session, login plein écran et écran de démarrage occupent toute la grille via `grid-column: 1 / -1` sur `#app { display: contents }` — c'est ce qui évite qu'ils héritent des colonnes du shell.

### Panneau droit : hôte partagé et carte promo jamais vue

`asidePanel()` remplace le contenu de `#aside` à chaque rendu de vue, et chaque vue le fait systématiquement (donut pour dashboard et registre, aide pour saisie, actions pour fiche, formulaire pour utilisateurs). Conséquence directe : la carte promotionnelle rôle-dépendante émise par `shell()` (« Pilotage du service » / « Saisie du jour ») est écrasée avant d'être affichée dans tous les cas navigables ; seule celle des vues est visible. Les raccourcis de l'encart sidebar fonctionnent, eux, correctement : `/saisie?direction=IN` passe par le routeur (le `pathname` ignore la query) et `saisie.js` pré-sélectionne bien le type de flux depuis `location.search` — preuve que la lecture de la query était à la portée du composant registre aussi.

### Donut et statistiques

Le widget donut est du SVG pur sans dépendance : arcs calculés par `stroke-dasharray`/`stroke-dashoffset` sur un anneau de rayon 54, pourcentage central et libellé « Traités », couleurs exactes de la charte (`#2DCE98`, `#FFA800`, `#4E8DF5`, `#F06449`). Le calcul des segments est le point faible, confirmé à la lecture : sur le dashboard, les valeurs additionnées sont `stats.clos`, `stats.enAttente`, `stats.entrants` et un compteur `urgents` recalculé sur la liste des mails ; un courrier clôturé entrant urgent est donc compté trois fois dans la circonférence, et le pourcentage central (`stats.clos / mails.length`) n'a aucun lien arithmétique avec l'anneau affiché. La vue registre reproduit le même schéma (`traités`, `mails.length - traites`, `entrants`, `urgents`). Un analyste qui lira l'anneau en tirera des proportions fausses ; une partition par statut (clos / en attente / rejets / reste) ou par flux suffirait à rétablir la cohérence.

### Registre : filtres, recherche et actions rapides

Les filtres type/statut/priorité persistent dans une variable de module entre navigations, la recherche topbar debounce 300 ms et alimente le paramètre `q` du `GET /api/mails`, et les boutons rapides respectent strictement le RBAC client miroir du serveur : Valider/Assigner/Démarrer/Clôturer pour le chef, seul « Corriger » pour l'opérateur sur brouillon ou rejet. Le point confirmé à corriger est l'initialisation : `renderMails()` repart de `lastFilters` sans jamais lire `location.search`, alors que la refonte a semé des liens profonds filtrés partout (cartes dossiers, « Ouvrir la file », « Registre complet ») ; tous atterrissent sur un registre non filtré. Symétriquement, l'input `#global-search` n'a de gestionnaire que dans cette vue : sur les quatre autres vues authentifiées, la topbar affiche une recherche fonctionnellement morte.

### Saisie, fiche courrier et gestion des comptes

La saisie centrale conserve tout le comportement métier — brouillon, soumission, correction de brouillon/rejet via `PATCH` avec `resubmit`, pièce jointe en base64 validée côté serveur (extension, 12 Mo), pré-sélection du flux depuis la query de l'encart sidebar — avec l'aide contextuelle à droite et une zone d'upload dashed activable au clic comme au glisser-déposer. La fiche courrier garde la timeline centrale et, côté chef, le formulaire d'actions complet avec sélecteur d'agent — précisément l'endroit où l'assignation peut porter un `assignedToId`, ce qui rend d'autant plus visible la version raccourcie « prompt + commentaire seul » du dashboard et du registre, qui produit des courriers « Assignés » sans destinataire (`assigned_to` nul, affiché « — » dans les tableaux). La vue utilisateurs respecte la maquette demandée (table centrale, formulaire de création dans le panneau droit) sur des appels inchangés, sans nouvelle préoccupation au-delà de la réinitialisation de mot de passe par `prompt()`, déjà présente dans la maquette d'origine.

### Vérification et syntaxe

Les douze modules JS (shell, utilitaires, api, permissions, navigation, sept vues) passent un contrôle de syntaxe ESM (`node --check` sur copie `.mjs`) ; le serveur statique sert `.js` en `text/javascript` et `.css` en `text/css`, donc tous les imports du module racine chargeront avec le bon type MIME. La trace de vérification reste toutefois lacunaire : le répertoire n'est pas un dépôt git — aucun commit ni message du codeur à relire —, `server.log` ne contient que la bannière de démarrage sur `http://localhost:4260`, et `CHECKLIST-TESTS.md` documente la recette RBAC/workflow (30 assertions côté serveur, parcours manuels) sans consigner les codes 200 des assets ni le parcours visuel demandé (connexion chef trois colonnes + donut + dossiers récents, masquage des onglets en opérateur, 403 stylé sur `/utilisateurs`, formulaire de saisie avec zone d'upload). Selon les règles de cette revue, les suites n'ont pas été relancées ; seule la vérification statique ci-dessus a été faite.

</details>

<details>
<summary>File map</summary>

- `app/public/index.html` — import Google Fonts Plus Jakarta Sans (preconnect + stylesheet) ajouté, shell applicatif inchangé par ailleurs.
- `app/public/css/styles.css` — réécriture complète : variables de charte, grille trois colonnes 240/1fr/300, composants sidebar/topbar/cartes/tableaux/badges/donut/stat/promo/boutons/inputs/drop-zone/timeline, animations et paliers responsive.
- `app/public/js/ui.js` — nouveau module utilitaire : échappement HTML, icônes SVG stroke 1.5 px, avatars initiales, donut SVG, lignes de stats, badges, toasts, squelettes.
- `app/public/js/app.js` — shell trois colonnes réécrit dans `shell()` ; `renderLoginOnly()` adapte le titre ; hors périmètre autorisé : import `ui.js` et affectation `state.routeTitle` dans `render()` ; gardes session/RBAC inchangées.
- `app/public/js/views/login.js` — écran plein écran dégradé, carte blanche radius 24, hint comptes démo, toast d'accueil.
- `app/public/js/views/dashboard.js` — dossiers récents (3 cartes), file des 10 courriers en attente avec Valider/Assigner inline, mini-cartes assignées, donut + répartition + promo « Validation rapide ».
- `app/public/js/views/mails.js` — registre avec chips de filtres persistants, recherche topbar debouncée, actions rapides par rôle, panneau droit stats + promo « Saisie rapide ».
- `app/public/js/views/saisie.js` — formulaire central, zone d'upload dashed clic/glisser, pré-sélection du flux depuis la query, correction brouillon/rejet, aide contextuelle à droite.
- `app/public/js/views/users.js` — table centrale équipe/comptes + formulaire de création dans le panneau droit.
- `app/public/js/views/mail-detail.js` — fiche + timeline centrales, actions workflow chef avec sélecteur d'agent à droite, panneau lecture seule/correction pour l'opérateur.
- `app/public/js/views/forbidden.js` — page 403 centrée stylée avec bouton de retour ambre vers l'espace du rôle.
- Non modifiés (horodatements antérieurs à la refonte) : `app/server/*` (dont `api.js`, `rbac.js`, `index.js`), `app/public/js/api.js`, `app/public/js/usePermissions.js`, `app/public/js/navigationConfig.js`.
- Traces de vérification consultées : `CHECKLIST-TESTS.md` (recette RBAC/workflow, référence des nouveaux fichiers), `server.log` (démarrage port 4260). Aucun historique git disponible.

</details>
