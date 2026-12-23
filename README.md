# G-Courrier — Application de Gestion du Courrier Administratif

Application web de gestion du courrier entrant/sortant avec séparation stricte des interfaces **Chef de Service Courrier** (`CHEF_SERVICE`) et **Opérateur de Saisie** (`OPERATEUR_SAISIE`).

> **Stack** : Node.js ≥ 22.5 — zéro dépendance npm (HTTP natif + `node:sqlite` + scrypt natif). Aucune installation de paquets requise.

---

## Démarrage rapide

```bash
cd app
npm start          # http://localhost:4260
```

### Réinitialiser les données de démo
```bash
npm run reset      # Supprime la DB, les sessions et les uploads
npm start          # Recrée automatiquement 2 comptes + 5 courriers de démo
```

### Lancer les tests
```bash
npm run test:rbac  # 31 tests RBAC et workflow
npm run test:sec   # 41 tests de sécurité
npm run test:all   # 72 tests en séquence
```

---

## Comptes de démonstration

| Rôle | Email | Mot de passe |
|---|---|---|
| Chef de Service Courrier | `chef@courrier.local` | `Chef@2026` |
| Opérateur de Saisie | `operateur@courrier.local` | `Saisie@2026` |

---

## Architecture

```
courier/
├── app/
│   ├── package.json              # scripts start / reset / test:*
│   ├── server/
│   │   ├── index.js              # Serveur HTTP (statique + SPA + /api)
│   │   ├── api.js                # Routeur REST (permissions sur chaque route)
│   │   ├── rbac.js               # Matrice de permissions (source de vérité)
│   │   ├── security.js           # Middleware sécurité centralisé
│   │   ├── auth.js               # Sessions HMAC-SHA256 (cookie HttpOnly)
│   │   ├── auth-hash.js          # Hachage scrypt des mots de passe
│   │   ├── db.js                 # Schéma SQLite + seed de démo
│   │   ├── config.js             # Constantes et variables d'environnement
│   │   ├── http-util.js          # Utilitaires JSON/erreurs HTTP
│   │   ├── reset.js              # Script de réinitialisation
│   │   └── tests/
│   │       ├── e2e-rbac.js       # 31 tests RBAC + workflow
│   │       └── e2e-security.js   # 41 tests sécurité
│   └── public/
│       ├── index.html            # Shell SPA (3 colonnes)
│       ├── css/styles.css        # Charte graphique (dashboard cloud)
│       └── js/
│           ├── app.js            # Routeur + gardes RBAC côté client
│           ├── navigationConfig.js  # Source unique des onglets
│           ├── usePermissions.js    # Hook de permissions (miroir de rbac.js)
│           ├── api.js               # Client REST
│           ├── ui.js                # Badges, toasts, donut SVG, icônes
│           └── views/           # login, dashboard, mails, mail-detail,
│                                #   saisie, users, forbidden
├── .gitignore
├── .env.example                  # Template de configuration production
├── README.md
├── CHECKLIST-TESTS.md
└── RAPPORT-SECURITE.md
```

---

## Modèle de données

| Table | Colonnes clés |
|---|---|
| `users` | `id`, `full_name`, `email`, `password_hash` (scrypt), `role`, `department`, `is_active`, `created_at` |
| `mails` | `id`, `reference` (`COUR-ENT/SOR-AAAA-NNNN`), `direction` IN/OUT, `subject`, `correspondent`, `priority` BASSE/NORMALE/URGENTE, `status` RECU→ASSIGNE→VALIDE→ARCHIVE, `rejection_reason`, `attachment_*`, FK vers users |
| `mail_events` | `id`, `mail_id`, `actor_id`, `actor_role`, `action`, `comment`, `created_at` — journal horodaté immuable |

**Machine à états :**
```
RECU ──→ ASSIGNE ──→ VALIDE ──→ ARCHIVE
  │          │
  └──→ REJETE ←──┘
         │
         └──→ RECU (correction par l'opérateur)
```

---

## RBAC à trois niveaux

| Niveau | Mécanisme |
|---|---|
| **UI** | `navigationConfig.js` + `usePermissions.js` masquent les onglets chef pour l'opérateur |
| **Routeur client** | Gardes de routes dans `app.js` → page 403 si accès direct par URL |
| **API serveur** | Permission vérifiée sur chaque endpoint (`rbac.js`) + cloisonnement SQL (`created_by_id`) + session relue en base à chaque requête |

---

## Sécurité (voir `RAPPORT-SECURITE.md` pour le rapport complet)

| Contrôle | Mécanisme |
|---|---|
| Mots de passe | scrypt (Node.js natif), jamais en clair ni dans les réponses |
| Sessions | HMAC-SHA256, cookie `HttpOnly; SameSite=Strict; Secure` (prod) |
| Rate-limit | 10 tentatives / 15 min par IP sur `/api/auth/login` |
| En-têtes HTTP | CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` |
| Mass Assignment | Whitelist stricte sur `PATCH /api/users` |
| Upload | Magic bytes, liste noire d'extensions exécutables, `safeUploadPath()` |
| Audit log | JSON-Lines sur LOGIN, ACCESS_DENIED, ROLE_CHANGE, STATUS_CHANGE, UPLOAD_REJECTED |

---

## Configuration production

Copier `.env.example` en `.env` et renseigner :

```bash
SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
HTTPS=1
PORT=4260
AUDIT_LOG=/var/log/gcourrier/audit.jsonl
```

> `data/` et `.env` sont dans `.gitignore` — ne jamais les committer.
