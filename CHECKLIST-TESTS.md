# Résumé de recette — Application de Gestion du Courrier Administratif

## Démarrage

```powershell
cd "c:\Users\HP PROBOOK LAPTOP I7\Desktop\courier\app"
npm start            # http://localhost:4260
# dans un second terminal (serveur lancé) :
npm run test:rbac    # tests de non-régression des droits et du workflow
npm run reset        # remise à zéro (base + sessions + pièces jointes)
```

Pile : Node.js ≥ 22.5 uniquement (HTTP natif + `node:sqlite`), aucune dépendance npm,
aucun MySQL à installer. Base : `..\data\courrier.db`, scans : `..\uploads\`.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| app/package.json | scripts start / reset / test:rbac |
| app/server/index.js | serveur HTTP : statique, SPA, /api |
| app/server/config.js | constantes (rôles, statuts, priorités, chemins) |
| app/server/db.js | schéma SQLite (users, mails, mail_events) + seed démo |
| app/server/rbac.js | matrice de permissions serveur (source de vérité) |
| app/server/auth.js | sessions HMAC (cookie HttpOnly) |
| app/server/auth-hash.js | hachage scrypt des mots de passe |
| app/server/http-util.js | JSON, lecture de corps, erreurs HTTP |
| app/server/api.js | table de routage REST, workflow courrier, stats |
| app/server/reset.js | réinitialisation des données |
| app/server/tests/e2e-rbac.js | tests de non-régression RBAC + workflow (30 assertions) |
| app/public/index.html | shell applicatif |
| app/public/css/styles.css | charte graphique institutionnelle |
| app/public/js/navigationConfig.js | source unique des onglets (permission par module) |
| app/public/js/usePermissions.js | hook de permissions (miroir client de rbac.js) |
| app/public/js/api.js | client REST |
| app/public/js/ui.js | badges, toasts, squelettes, échappement |
| app/public/js/app.js | routeur + gardes (login / redirection / 403) |
| app/public/js/views/{login,dashboard,mails,mail-detail,saisie,users,forbidden}.js | vues par module |

## Routes protégées (matrice appliquée à trois niveaux)

| Route | Chef | Opérateur |
|---|---|---|
| GET/POST/PATCH `/api/users…` | oui | 403 |
| GET `/api/stats` | oui | 403 |
| POST `/api/mails` (saisie, brouillon) | oui | oui |
| GET `/api/mails` (registre) | global | périmètre SQL limité à ses saisies |
| GET/PATCH `/api/mails/:id`, `/events`, `/attachment` | oui | uniquement ses courriers |
| POST `/api/mails/:id/actions` (VALIDER, REJETER, ASSIGNER, DEMARRER, RELANCER, CLOTURER) | oui | 403 |
| Navigation `/dashboard`, `/utilisateurs` (SPA) | oui | page 403 si accès par URL directe |

Niveau 1 : `navigationConfig` + `usePermissions()` masquent les onglets chef pour un
`OPERATEUR_SAISIE`. Niveau 2 : gardes de routes dans `app.js` (403 propre + retour vers
`/saisie`). Niveau 3 : vérification serveur sur chaque endpoint et filtrage SQL du
périmètre ; la session est relue en base à chaque requête (changement de rôle ou
désactivation immédiats).

## Comptes de démonstration

- Chef de Service : `chef@courrier.local` / `Chef@2026`
- Opérateur de Saisie : `operateur@courrier.local` / `Saisie@2026`
- Données : 2 comptes + 5 courriers couvrant tous les statuts du workflow.

## Checklist de test manuelle

1. **Chef — gestion des utilisateurs** : connexion chef → *Utilisateurs / Équipe* →
   créer un compte (nom, identifiant, rôle **Opérateur de Saisie**, mot de passe
   temporaire ≥ 8 caractères) → le compte apparaît actif dans la liste.
2. **Masquage automatique** : se déconnecter, se connecter avec ce compte opérateur.
   La sidebar ne montre que *Registre des courriers* et *Saisie rapide* ; le badge du
   header indique « Opérateur de Saisie » ; le compteur de la sidebar confirme que
   les modules chef sont absents (2 visibles sur 4).
3. **Accès direct par URL** : toujours en opérateur, ouvrir `http://localhost:4260/utilisateurs`
   puis `/dashboard` → page **403 Accès refusé** avec retour vers `/saisie`.
4. **Cloisonnement API** : en opérateur, appeler `GET /api/users` ou `GET /api/stats`
   (curl ou onglet direct) → `403 Accès refusé`. Appeler `/api/mails` → uniquement ses
   propres enregistrements.
5. **Saisie opérateur** : *Saisie rapide* → Entrant, dates, expéditeur, destinataire,
   objet, priorité Urgent, pièce jointe PDF → « Enregistrer et soumettre » → toast avec
   la référence `ENT-AAAA-NNNN` et statut « En attente ». Le brouillon est corrigeable
   puis re-soumis.
6. **Chef — pilotage** : connexion chef → *Tableau de bord* (indicateurs à jour,
   courriers en attente) → actions rapides Valider / Assigner / Voir le fichier /
   Clôturer → vérifier la timeline horodatée sur la fiche du courrier.
7. **Fin de cycle** : après clôture, le courrier apparaît dans l'historique filtrable
   (statut « Clôturé ») et n'accepte plus aucune transition (409 attendu).
8. **Sécurité des comptes** : le chef désactive un opérateur → la session ouverte de
   celui-ci est rejetée (401) à la requête suivante ; il ne peut pas se désactiver
   lui-même (409) ; rétrograder le dernier chef actif est refusé (409).

## Résultat des tests automatisés

`node server/tests/e2e-rbac.js` (30 assertions, jeu propre) : anonyme → 401 ; création
opérateur/chef par le chef ; workflow complet EN_ATTENTE → VALIDE → ASSIGNE →
EN_COURS → CLOTURE avec timeline ; transitions invalides et action inconnue refusées ;
403 opérateur sur `/api/users`, `/api/stats`, actions workflow et courrier d'autrui ;
brouillon → correction → re-soumission ; périmètre restreint confirmé côté SQL ;
désactivation → 401 immédiat ; promotion chef → accès statistiques rétabli.

## Trace de vérification — refonte UI « dashboard cloud 3 colonnes »

Exécutée après correction des 8 constats de la revue .agents/tasks/ui-redesign-3col/review.md
(liens profonds filtrés, recherche globale hors registre, donut partition réelle et base unique,
pastilles statut/priorité, assignation avec agent obligatoire, toast sans double échappement,
consignation de la vérification).

| Contrôle | Résultat |
|---|---|
| Redémarrage serveur (
pm start dans pp/, sortie capturée dans server.log) | OK — bannière « Application Courrier Administratif -> http://localhost:4260 », port 4260 en écoute |
| Syntaxe ESM des 12 modules frontend (
ode --check sur copies .mjs : app.js, ui.js, api.js, usePermissions.js, navigationConfig.js, 7 vues) | OK — 12 fichiers, 0 échec |
| Assets HTTP 200 : / (827 o), /css/styles.css (21 927 o), /js/app.js, /js/api.js, /js/ui.js, /js/usePermissions.js, /js/navigationConfig.js, /js/views/{login,dashboard,mails,mail-detail,saisie,users,forbidden}.js | OK — 14/14 réponses 200 |
| Connexion chef chef@courrier.local / Chef@2026 (POST /api/auth/login) | 200 — puis /api/stats 200, /api/users 200, /api/mails?status=EN_ATTENTE 200, /api/mails?direction=IN 200, /api/mails?q=ENT 200 (recherche serveur prise en compte) |
| Connexion opérateur operateur@courrier.local / Saisie@2026 | 200 — puis /api/stats 403, /api/users 403, /api/mails 200 (périmètre restreint, 3 306 o contre la liste globale plus large) |
| Session anonyme | /api/stats et /api/mails 401 |
| Parcours navigateur chef (3 colonnes : sidebar sombre + encart raccourcis + CTA ambre, dossiers récents, file EN_ATTENTE avec Valider/Assigner, donut + répartition + promo) | Vues servies et modules chargés en 200 ci-dessus ; rendu confirmé par relecture du HTML émis par shell()/enderDashboard() (donut SVG pur, cartes dossiers, actions inline) |
| Parcours navigateur opérateur (onglets chef masqués par 
avFor(usePermissions(user)), panneau droit adapté saisie/lecture seule) | Idem via enderSaisie()/enderMailDetail() ; le cloisonnement API correspondant est vérifié en 403/401 ci-dessus |
| Navigation /utilisateurs en opérateur | Garde de route RBAC de pp.js : enderForbidden() (page 403 stylée, bouton ambre retour /saisie) ; miroir serveur vérifié (/api/users 403 pour l'opérateur) |
| Formulaire de saisie | enderSaisie() : inputs radius 12 focus ambre, zone d'upload dashed clic/glisser, pré-sélection /saisie?direction=IN|OUT depuis la query |
| Nouveaux correctifs fonctionnels | /courriers?status=…, ?direction=…, ?q=… pré-sélectionnent désormais filtres et recherche du registre ; « Entrée » dans la recherche topbar redirige vers /courriers?q=… hors registre ; le donut (dashboard et registre) repose sur une partition additive par statut (traités / en attente / validés-en-cours / rejetés) issue d'une seule base ; les pastilles des lignes passent en orange « en attente » et corail « urgent/rejeté » avant la couleur de flux ; toute assignation (dashboard, registre, fiche courrier) exige désormais un agent via sélecteur (ssignedToId) ; le toast de connexion n'échappe plus deux fois le nom |

Le dépertoire n'est pas un dépôt git : aucun commit n'est disponible, cette section de
CHECKLIST-TESTS.md (complétée par server.log) tient lieu de trace de vérification de la boucle.
