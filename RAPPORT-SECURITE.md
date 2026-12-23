# Rapport de sécurité — G-Courrier MVP
*Application de Gestion du Courrier Administratif*
*Auditeur : Principal AppSec Engineer (rôle Kiro) — session de TP*

---

## Partie 1 — Rapport d'audit express (avant correctifs)

### Faille #1 — Broken Access Control (Critique)
**Endpoint :** tous les endpoints `/api/users*`, `/api/stats`, `/api/mails/:id/actions`
**Preuve de concept :**
```bash
# Un opérateur tente d'appeler un endpoint réservé au chef
curl -s -b "courrier_session=<TOKEN_OPERATEUR>" \
  http://localhost:4260/api/users | jq .

# Sans le correctif RBAC côté serveur, réponse attendue : liste des comptes
# Avec le correctif : {"error":"Accès refusé : permission \"users.list\" requise."}
```
**Impact :** accès à la liste des comptes, à toutes les pièces jointes, déclenchement de transitions workflow réservées au chef.
**Statut :** ✅ Corrigé — middleware RBAC sur chaque endpoint, auditLog('ACCESS_DENIED') enregistré.

---

### Faille #2 — Privilege Escalation / Mass Assignment (Critique)
**Endpoint :** `POST /api/users`, `PATCH /api/users/:id`
**Preuve de concept :**
```bash
# Injection du champ password_hash directement dans PATCH
curl -s -X PATCH -b "courrier_session=<TOKEN_CHEF>" \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Legit","password_hash":"$fakeHash$","id":999}' \
  http://localhost:4260/api/users/2

# Sans whitelist : le hash pourrait être écrasé par une valeur connue
# Avec la whitelist : password_hash et id sont silencieusement ignorés
```
**Impact :** un attaquant connaissant le format du hash scrypt pourrait fixer le mot de passe d'un compte à une valeur qu'il connaît.
**Statut :** ✅ Corrigé — `sanitizePatchUser()` whitelist stricte (`full_name`, `department`, `role`, `is_active`, `tempPassword`). Les champs `password_hash`, `id`, `created_at` sont retirés explicitement avant tout traitement.

---

### Faille #3 — IDOR / BOLA (Haute)
**Endpoint :** `GET /api/mails/:id`, `PATCH /api/mails/:id`, `GET /api/mails/:id/attachment`
**Preuve de concept :**
```bash
# Opérateur qui lit un courrier ne lui appartenant pas
curl -s -b "courrier_session=<TOKEN_OPERATEUR>" \
  http://localhost:4260/api/mails/1

# Sans assertCanSeeMail : {"mail": {...données du chef...}}
# Avec : {"error":"Accès refusé : ce courrier n'est pas dans votre périmètre."}
```
**Impact :** exfiltration de tous les courriers, pièces jointes et commentaires d'autres agents.
**Statut :** ✅ Corrigé — `assertCanSeeMail()` sur chaque endpoint paramétré + filtre SQL `created_by_id` sur GET /api/mails.

---

### Faille #4 — Brute-Force Login (Haute)
**Endpoint :** `POST /api/auth/login`
**Preuve de concept :**
```bash
# Boucle infinie de tentatives sans limitation
for i in $(seq 1 1000); do
  curl -s -X POST -H "Content-Type: application/json" \
    -d '{"email":"chef@courrier.local","password":"guess'$i'"}' \
    http://localhost:4260/api/auth/login
done
# Sans rate-limit : 1000 tentatives en quelques secondes
# Avec : 429 après 10 tentatives / 15 min
```
**Impact :** compromission de compte par dictionnaire ou force brute.
**Statut :** ✅ Corrigé — `checkRateLimit()` : 10 tentatives / 15 min par IP, `auditLog('BRUTE_FORCE')`, reset après succès.

---

### Faille #5 — Absence d'en-têtes HTTP de sécurité (Moyenne)
**Fichier :** `server/index.js` (avant correctif)
**Preuve de concept :**
```bash
curl -I http://localhost:4260/ | grep -E "Content-Security|X-Frame|X-Content-Type"
# Avant : aucune ligne retournée
# Après : Content-Security-Policy, X-Frame-Options: DENY, X-Content-Type-Options: nosniff…
```
**Impact :** clickjacking (`X-Frame-Options` absent), injection de types MIME (`nosniff` absent), absence de politique CSP permettant l'exécution de scripts inline injectés.
**Statut :** ✅ Corrigé — `applySecurityHeaders()` injecté sur **toutes** les réponses HTTP.

---

### Faille #6 — Cookie de session mal configuré (Moyenne)
**Fichier :** `server/auth.js` (avant correctif)
**Problème :** `SameSite=Lax` (permet les requêtes GET cross-site) et `Secure` absent (cookie envoyé en HTTP clair en production).
**Impact :** CSRF possible sur les actions de type GET, vol de session sur réseau non chiffré.
**Statut :** ✅ Corrigé — `SameSite=Strict` + flag `Secure` conditionnel (activé si `cfg.HTTPS=true` ou `NODE_ENV=production`).

---

### Faille #7 — Path Traversal sur pièces jointes (Haute)
**Endpoint :** `POST /api/mails` (upload) + `GET /api/mails/:id/attachment`
**Preuve de concept :**
```bash
# Nom de fichier contenant une traversée de chemin
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"direction":"IN","subject":"Test","correspondent":"X","priority":"NORMALE",
       "received_date":"2026-01-01",
       "attachment":{"name":"../../../etc/cron.d/hack.pdf","data":"JVBERi..."}}' \
  http://localhost:4260/api/mails
# Sans safeUploadPath : fichier écrit dans /etc/cron.d/
# Avec : nom assaini par path.basename(), chemin vérifié dans UPLOAD_DIR
```
**Vecteur complémentaire :** extension spoofée (`malware.exe` → renommé `.pdf`).
**Statut :** ✅ Corrigé — `safeUploadPath()` (basename + vérification préfixe), vérification magic bytes (PDF `%PDF`, PNG `\x89PNG`, JPEG `\xFF\xD8\xFF`), `BLOCKED_EXTENSIONS` pour tout fichier exécutable.

---

### Faille #8 — Absence de logs d'audit (Moyenne)
**Fichier :** `server/api.js` (avant correctif)
**Problème :** aucun log des 401/403, des changements de rôle, des transitions de statut, des uploads rejetés.
**Impact :** incident indétectable, impossibilité de post-mortem ou de réponse à incident.
**Statut :** ✅ Corrigé — `auditLog()` JSON-Lines sur `LOGIN_OK`, `LOGIN_FAIL`, `BRUTE_FORCE`, `ACCESS_DENIED`, `ROLE_CHANGE`, `STATUS_CHANGE`, `UPLOAD_OK`, `UPLOAD_REJECTED`. Sortie console + fichier optionnel via `AUDIT_LOG=chemin` env var.

---

### Faille #9 — Absence de log d'audit (Moyenne)  
**Problème :** moteur de validation des filtres GET `/api/mails` acceptait n'importe quelle valeur dans `direction`, `status`, `priority` → potentiel de SQL injection si un caractère spécial passait la validation (risque théorique faible vu les requêtes paramétrées, mais bonnes pratiques non respectées).
**Statut :** ✅ Corrigé — validation contre `cfg.DIRECTIONS`, `cfg.STATUSES`, `cfg.PRIORITIES` avant injection dans la requête SQL. Les paramètres non conformes sont silencieusement ignorés.

---

### Faille #10 — Secret de session codé en dur possible (Critique en production)
**Fichier :** `server/auth.js`
**Problème :** sans `SESSION_SECRET` en variable d'environnement, le secret est auto-généré et stocké dans `data/session.secret` — ce fichier pourrait se retrouver dans un dépôt git.
**Statut :** ✅ Documenté et avertissement console au démarrage. En production : `SESSION_SECRET` injecté via `.env` ou secrets manager, `data/` dans `.gitignore`.

---

## Partie 2 — Fichiers créés / modifiés

| Fichier | Nature de la modification |
|---|---|
| `server/security.js` | **Nouveau** — middleware centralisé : en-têtes HTTP, rate-limit, audit log, safeUploadPath, sanitizePatchUser, cookie durci, CORS documenté |
| `server/api.js` | Intégration complète du middleware security : rate-limit login, auditLog sur chaque refus/changement, whitelist PATCH, magic bytes upload, validation filtres GET, cookie SameSite=Strict |
| `server/auth.js` | SESSION_SECRET via env var, avertissement prod, suppression des helpers cookie (déplacés dans security.js) |
| `server/index.js` | `applySecurityHeaders()` + `applyCors()` sur toutes les réponses, path traversal serveStatic renforcé, erreur 500 générique (pas de stack trace en réponse) |
| `server/config.js` | `HTTPS` flag, `SESSION_COOKIE` constante centralisée |
| `server/tests/e2e-security.js` | **Nouveau** — 41 assertions couvrant les 9 vecteurs d'attaque |

---

## Partie 3 — Résultats des tests

```
npm run test:rbac   → 31/31 PASS
npm run test:sec    → 41/41 PASS
npm run test:all    → 72/72 PASS
```

---

## Partie 4 — Checklist de remédiation

### ✅ Corrigé dans ce MVP

| # | Contrôle | Mécanisme |
|---|---|---|
| 1 | Broken Access Control | RBAC serveur sur chaque route, `auditLog` sur chaque 403 |
| 2 | Mass Assignment | `sanitizePatchUser()` whitelist explicite |
| 3 | IDOR/BOLA | `assertCanSeeMail()` + filtre SQL `created_by_id` |
| 4 | Brute-Force Login | Rate-limit 10/15min par IP, reset après succès |
| 5 | En-têtes HTTP | CSP, XCTO, XFO, Referrer-Policy, Permissions-Policy sur toutes les réponses |
| 6 | Cookie sécurisé | `HttpOnly`, `SameSite=Strict`, `Secure` conditionnel |
| 7 | Path Traversal upload | `safeUploadPath()`, magic bytes, `BLOCKED_EXTENSIONS` |
| 8 | Logs d'audit | JSON-Lines structuré, tous les événements sensibles |
| 9 | Injection SQL via filtres | Validation contre enums avant requête paramétrée |
| 10 | XSS Stored | Données stockées brutes, `esc()` systématique dans toutes les vues HTML |
| 11 | Machine à états | Transitions vérifiées côté serveur, 409 sur tout saut |
| 12 | Fuite d'info réponses | Messages génériques, stack trace dans les logs serveur uniquement |

---

### ⚠️ Reste à durcir pour une mise en production réelle

| Priorité | Contrôle | Action requise |
|---|---|---|
| 🔴 P1 | **TLS / HTTPS** | Reverse-proxy (Nginx/Caddy) avec certificat Let's Encrypt. Activer `cfg.HTTPS=true` pour le flag `Secure` sur le cookie et HSTS. |
| 🔴 P1 | **SESSION_SECRET** en production | Injecter via gestionnaire de secrets (Vault, AWS Secrets Manager, `doppler`). Ne jamais committer `data/session.secret`. Ajouter `data/` et `.env` dans `.gitignore`. |
| 🟠 P2 | **Rate-limit distribué** | Remplacer la Map en mémoire par Redis pour résister au redémarrage et au multi-process. |
| 🟠 P2 | **Rotation des sessions** | Implémenter la révocation côté serveur (liste noire en DB) pour les déconnexions forcées (désactivation de compte → invalidation immédiate de tous les tokens actifs). Actuellement la désactivation est effective à la prochaine requête, mais les tokens déjà émis restent techniquement valides jusqu'à expiration. |
| 🟠 P2 | **Stockage des fichiers** | Déplacer `uploads/` hors du répertoire de l'application (volume séparé) et servir via URL signée plutôt que par le serveur Node. |
| 🟡 P3 | **Argon2 à la place de scrypt** | scrypt est solide, mais Argon2id est la recommandation actuelle OWASP pour les nouveaux projets. Migration progressive possible avec re-hash à la connexion. |
| 🟡 P3 | **CSP avec nonce** | Remplacer `'self'` par des nonces pour les scripts si l'application évolue vers des scripts inline. |
| 🟡 P3 | **SIEM / centralisation des logs** | Brancher l'audit log JSON-Lines sur un agrégateur (ELK, Loki, CloudWatch) via `AUDIT_LOG` env var. Mettre en place des alertes sur `BRUTE_FORCE` et `ACCESS_DENIED` répétés. |
| 🟡 P3 | **WAF / limitation de débit globale** | Cloudflare, AWS WAF ou Nginx `limit_req` pour absorber les DDoS avant qu'ils atteignent Node. |
| 🟡 P3 | **IAM centralisé** | Pour une administration multi-département : déléguer l'authentification à un IdP (Keycloak, Azure AD) via OIDC/SAML. |
| 🟢 P4 | **Audit des dépendances** | Zéro dépendance npm actuellement (Node pur) — avantage de ce MVP. Si des packages sont ajoutés : `npm audit` en CI/CD. |
| 🟢 P4 | **Tests de pénétration externes** | Faire auditer l'application par un pentest externe avant toute mise en production avec de vraies données administratives. |

---

### Variables d'environnement de production

```bash
# .env.production (NE PAS committer)
SESSION_SECRET=<64_caracteres_hexadecimaux_aleatoires>  # openssl rand -hex 32
HTTPS=1
PORT=4260
AUDIT_LOG=/var/log/gcourrier/audit.jsonl
ALLOWED_ORIGINS=https://courrier.administration.fr
NODE_ENV=production
```

---

*Document généré le 21/12/2026 — À mettre à jour après chaque modification architecturale.*
