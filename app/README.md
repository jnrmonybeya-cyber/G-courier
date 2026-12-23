# Application de Gestion du Courrier Administratif

Registre numérique du courrier entrant/sortant avec séparation stricte des interfaces
**Chef de Service Courrier (`CHEF_SERVICE`)** et **Opérateur de Saisie (`OPERATEUR_SAISIE`)**.

## Démarrage

```powershell
cd "c:\Users\HP PROBOOK LAPTOP I7\Desktop\courier\app"
npm start          # http://localhost:4260
npm run reset      # optionnel : réinitialise base, sessions et pièces jointes
```

Aucune dépendance à installer : Node.js ≥ 22.5 (serveur HTTP natif + `node:sqlite`).
La base SQLite, le secret de session et les scans sont créés automatiquement dans
`../data/` et `../uploads/`.

## Comptes de démonstration

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| Chef de Service Courrier | chef@courrier.local | Chef@2026 |
| Opérateur de Saisie | operateur@courrier.local | Saisie@2026 |

## Arborescence

```
app/
  package.json                 scripts start / reset
  server/
    index.js                   serveur HTTP : statique + SPA + /api
    api.js                     table de routage REST (chaque route porte sa permission)
    rbac.js                    matrice RBAC serveur (source de vérité)
    auth.js                    sessions signées HMAC (cookie HttpOnly)
    auth-hash.js               hachage scrypt des mots de passe
    db.js                      schéma SQLite + seed de démonstration
    http-util.js, config.js    utilitaires HTTP / constantes
  public/
    index.html                 shell applicatif
    css/styles.css             charte (bleu #1e3a5f, accent #0d9488, fond #f8fafc)
    js/
      navigationConfig.js      source UNIQUE des onglets (clé de permission par module)
      usePermissions.js        hook de permissions (miroir client de rbac.js)
      api.js                   client REST
      ui.js                    badges, toasts, squelettes, échappement HTML
      app.js                   routeur + gardes (login / redirection / 403)
      views/                   login, dashboard, mails, mail-detail, saisie, users, forbidden
```

## Modèle de données (SQLite)

- `users(id, full_name, email UNIQUE, password_hash, role, is_active, created_at)`
- `mails(id, reference UNIQUE, direction IN|OUT, subject, sender, recipient, priority,
  status, date_reception, date_document, attachment_name, attachment_path,
  assigned_to_id, assignment_note, created_by_id, validated_by_id, created_at, updated_at)`
- `mail_events(id, mail_id, actor_id, action, comment, created_at)` — journal horodaté.

Statuts : `BROUILLON → EN_ATTENTE → VALIDE | REJETE → ASSIGNE → EN_COURS → CLOTURE`.
Référence générée serveur : `ENT-AAAA-0001` / `SOR-AAAA-0001`.

## Matrice de permissions (server/rbac.js = usePermissions.js)

| Permission | Chef de Service | Opérateur de Saisie |
|---|---|---|
| users.manage / users.list | ✔ | ✘ |
| mails.create / viewOwn / editOwnDraft | ✔ | ✔ |
| mails.viewAll (registre global) | ✔ | ✘ (SQL filtrée sur `created_by_id`) |
| mails.validate / assign / drive | ✔ | ✘ |
| stats.view (tableau de bord) | ✔ | ✘ |

## Endpoints protégés

| Méthode & route | Accès |
|---|---|
| POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me | public (session) |
| POST /api/users — GET /api/users — PATCH /api/users/:id | `users.manage` / `users.list` (chef) |
| POST /api/mails | `mails.create` (les deux rôles) |
| GET /api/mails, GET /api/mails/:id, GET /api/mails/:id/events | `mails.viewOwn` (opérateur : périmètre restreint en SQL) |
| PATCH /api/mails/:id | brouillon/rejeté uniquement pour l’auteur ; courrier non clôturé pour le chef |
| GET /api/mails/:id/attachment | auteur ou chef |
| POST /api/mails/:id/actions (VALIDER, REJETER, ASSIGNER, DEMARER, RELANCER, CLOTURER) | permission propre à chaque transition (chef) |
| GET /api/stats | `stats.view` (chef) |

Sécurité : mots de passe scrypt ; cookie de session `HttpOnly` signé HMAC et relu en base
à chaque requête (changement de rôle ou désactivation immédiatement effectifs) ;
validation stricte des entrées (direction, priorité, statut, dates, rôle, email) ;
pièces jointes limitées à PDF/PNG/JPG ≤ 12 Mo et servies après contrôle d’accès.

## Masquage des onglets (RBAC à trois niveaux)

1. `navigationConfig` + `usePermissions()` : la sidebar n’affiche que les modules
   autorisés (l’Opérateur voit *Saisie* et *Mes saisies*, jamais *Utilisateurs*,
   *Tableau de bord*, ni les actions de validation/assignation).
2. Gardes de routes dans `app.js` : accès direct par URL à `/utilisateurs` ou
   `/dashboard` avec un compte Opérateur → page **403** et retour vers `/saisie`.
3. Vérification serveur sur chaque endpoint (403 JSON) + filtrage SQL du périmètre.
