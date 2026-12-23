'use strict';
/**
 * Suite de tests sécurité — G-Courrier
 * =====================================
 * Vérifie que chaque vecteur d'attaque retourne le bon code HTTP
 * et ne modifie pas l'état de l'application.
 *
 * Usage : serveur démarré (npm start) puis
 *   node server/tests/e2e-security.js
 *
 * Couvre (dans l'ordre du rapport d'audit) :
 *   #1  Broken Access Control  — opérateur appelle endpoints chef
 *   #2  Privilege Escalation   — mass assignment sur PATCH /users
 *   #3  IDOR/BOLA              — accès courrier d'autrui par id
 *   #4  Authentification       — brute-force, session expirée, compte désactivé
 *   #5  XSS Stored             — payload dans subject/comment → échappé en réponse
 *   #6  Workflow Integrity     — transitions illégales par appel direct
 *   #7  Upload/Path Traversal  — extension spoofée, path traversal
 *   #8  En-têtes HTTP          — présence CSP, X-Frame-Options, X-Content-Type-Options
 *   #9  Logs/Fuite d'info      — réponses d'erreur génériques (pas de stack trace)
 */
const BASE = process.env.BASE_URL || 'http://localhost:4260';
let failures = 0, passes = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  PASS  ${label}`);
    passes++;
  } else {
    console.log(`  FAIL  ${label}${detail ? ' -- ' + detail : ''}`);
    failures++;
  }
}

function client() {
  let cookie = null;
  return {
    async call(method, path, body) {
      const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) };
      const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      let data = null; try { data = await res.json(); } catch {}
      return { status: res.status, data, headers: res.headers };
    },
    async login(email, password) { return this.call('POST', '/api/auth/login', { email, password }); },
    clearSession() { cookie = null; }
  };
}

(async () => {
  const stamp = Date.now().toString(36);

  /* ============================================================
     SETUP : créer un opérateur de test via le chef
     ============================================================ */
  const chef = client();
  await chef.login('chef@courrier.local', 'Chef@2026');

  const opResp = await chef.call('POST', '/api/users', {
    full_name: 'Op Securite', email: `sec.${stamp}@test.local`,
    department: 'Test', role: 'OPERATEUR_SAISIE', tempPassword: 'SecTest@2026'
  });
  const opEmail = opResp.data?.user?.email;
  const opId    = opResp.data?.user?.id;

  const op = client();
  await op.login(opEmail, 'SecTest@2026');

  /* Créer un courrier de référence (appartenant au chef) */
  const cm = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: 'Courrier de reference securite',
    correspondent: 'MinTest', priority: 'NORMALE', received_date: '2026-01-01'
  });
  const chefMailId = cm.data?.mail?.id;

  /* Créer un courrier appartenant à l'opérateur */
  const opCm = await op.call('POST', '/api/mails', {
    direction: 'OUT', subject: 'Courrier operateur securite',
    correspondent: 'ArchTest', priority: 'NORMALE', received_date: '2026-01-01'
  });
  const opMailId = opCm.data?.mail?.id;

  /* ============================================================
     #1 — BROKEN ACCESS CONTROL
     ============================================================ */
  console.log('\n[#1] Broken Access Control — Opérateur appelle endpoints Chef');

  check('POST /api/users -> 403',
    (await op.call('POST', '/api/users', { full_name: 'X', email: 'x@x.fr', role: 'CHEF_SERVICE', tempPassword: 'Xxx@2026' })).status === 403);

  check('GET /api/users -> 403',
    (await op.call('GET', '/api/users')).status === 403);

  check('GET /api/stats -> 403',
    (await op.call('GET', '/api/stats')).status === 403);

  check('POST actions/VALIDER (courrier op) -> 403',
    (await op.call('POST', `/api/mails/${opMailId}/actions`, { action: 'VALIDER', comment: 'hack' })).status === 403);

  check('POST actions/ASSIGNER (courrier op) -> 403',
    (await op.call('POST', `/api/mails/${opMailId}/actions`, { action: 'ASSIGNER', assignedToId: opId, comment: 'hack' })).status === 403);

  check('POST actions/ARCHIVER (courrier chef) -> 403 ou 403',
    (await op.call('POST', `/api/mails/${chefMailId}/actions`, { action: 'ARCHIVER' })).status === 403);

  /* ============================================================
     #2 — PRIVILEGE ESCALATION / MASS ASSIGNMENT
     ============================================================ */
  console.log('\n[#2] Privilege Escalation — Mass Assignment');

  /* Tenter d'élever son propre rôle via PATCH /api/users/:id (endpoint chef uniquement) */
  check('PATCH /api/users/:id par opérateur -> 403',
    (await op.call('PATCH', `/api/users/${opId}`, { role: 'CHEF_SERVICE' })).status === 403);

  /* Le chef envoie des champs non whitelistés (password_hash, id, created_at) : doivent être ignorés. */
  const massResp = await chef.call('PATCH', `/api/users/${opId}`, {
    full_name: 'Legit Name',
    password_hash: '$INJECTED$hash$here',  // doit être ignoré
    id: 999,                               // doit être ignoré
    created_at: '1970-01-01'              // doit être ignoré
  });
  check('Mass assignment password_hash ignoré',
    massResp.status === 200 &&
    massResp.data?.user?.id === opId &&
    massResp.data?.user?.full_name === 'Legit Name');

  /* Vérifier que le login avec le hash injecté ne fonctionne pas */
  const loginAfterMass = await (client()).login(opEmail, '$INJECTED$hash$here');
  check('Login avec hash injecté échoue (401)',
    loginAfterMass.status === 401);

  /* ============================================================
     #3 — IDOR / BOLA
     ============================================================ */
  console.log('\n[#3] IDOR/BOLA — Accès aux ressources d\'autrui');

  check('Opérateur lit courrier du chef -> 403',
    (await op.call('GET', `/api/mails/${chefMailId}`)).status === 403);

  check('Opérateur lit timeline courrier chef -> 403',
    (await op.call('GET', `/api/mails/${chefMailId}/events`)).status === 403);

  check('Opérateur télécharge PJ courrier chef -> 403 ou 404',
    [403, 404].includes((await op.call('GET', `/api/mails/${chefMailId}/attachment`)).status));

  check('Opérateur modifie courrier chef -> 403',
    (await op.call('PATCH', `/api/mails/${chefMailId}`, { subject: 'Hack!' })).status === 403);

  /* L'opérateur lit le registre global : ne doit voir QUE ses saisies */
  const scope = await op.call('GET', '/api/mails');
  const ids   = (scope.data?.mails || []).map(m => m.id);
  check('Opérateur ne voit que ses saisies (pas les courriers du chef)',
    !ids.includes(chefMailId) && ids.includes(opMailId), `ids=${ids}`);

  /* ============================================================
     #4 — AUTHENTIFICATION & SESSIONS
     ============================================================ */
  console.log('\n[#4] Authentification & Sessions');

  check('Login identifiants incorrects -> 401',
    (await (client()).login('chef@courrier.local', 'wrongpass')).status === 401);

  check('Login compte inexistant -> 401 (pas d\'énumération)',
    (await (client()).login(`noone.${stamp}@test.local`, 'pass')).status === 401);

  /* Compte désactivé */
  await chef.call('PATCH', `/api/users/${opId}`, { is_active: false });
  check('Login compte désactivé -> 403',
    (await (client()).login(opEmail, 'SecTest@2026')).status === 403);
  /* Réactiver pour la suite */
  await chef.call('PATCH', `/api/users/${opId}`, { is_active: true });

  /* Session sans cookie */
  const noSession = client();
  check('Appel API sans session -> 401',
    (await noSession.call('GET', '/api/mails')).status === 401);

  /* Vérifier les attributs du cookie de session */
  const loginResp = await (client()).call('POST', '/api/auth/login',
    { email: 'chef@courrier.local', password: 'Chef@2026' });
  const setCookie = loginResp.headers.get('set-cookie') || '';
  check('Cookie HttpOnly présent',    setCookie.toLowerCase().includes('httponly'));
  check('Cookie SameSite=Strict',     setCookie.toLowerCase().includes('samesite=strict'));
  check('Cookie non vide',            setCookie.includes('courrier_session=') && !setCookie.includes('courrier_session=;'));

  /* ============================================================
     #5 — XSS STORED (vérification d'encodage dans la réponse)
     ============================================================ */
  console.log('\n[#5] XSS Stored — Payload dans les champs texte');

  const xssPayload = '<script>alert(1)</script>';
  const xssCorr    = '"><img src=x onerror=alert(2)>';
  const xssResp    = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: xssPayload, correspondent: xssCorr,
    priority: 'NORMALE', received_date: '2026-01-01'
  });
  check('Payload XSS créé sans erreur (injection en DB)',
    xssResp.status === 201);

  /* La réponse JSON doit contenir les données brutes (l'échappement se fait dans le HTML).
     Ce qui est important : le serveur NE DOIT PAS exécuter le payload.
     Vérifier que le subject retourné = payload brut (pas de transformation serveur). */
  check('Subject retourné = payload brut (échappement côté client)',
    xssResp.data?.mail?.subject === xssPayload);

  /* Vérifier que le commentaire REJET est également stocké brut */
  const xssMailId  = xssResp.data?.mail?.id;
  await chef.call('POST', `/api/mails/${xssMailId}/actions`, {
    action: 'REJETER', comment: `<script>steal()</script> motif de rejet`
  });
  const detail = await chef.call('GET', `/api/mails/${xssMailId}`);
  check('Commentaire rejet stocké brut (échappement HTML côté client)',
    detail.data?.mail?.rejection_reason?.includes('<script>'));

  /* ============================================================
     #6 — INTÉGRITÉ DU WORKFLOW (transitions illégales)
     ============================================================ */
  console.log('\n[#6] Workflow Integrity — Transitions interdites par appel direct');

  /* Créer un courrier RECU -> l'archiver directement (saute VALIDER) */
  const wfMail = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: 'Test workflow direct', correspondent: 'X',
    priority: 'NORMALE', received_date: '2026-01-01'
  });
  const wfId = wfMail.data?.mail?.id;

  check('RECU -> ARCHIVER directement -> 409',
    (await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'ARCHIVER' })).status === 409);

  check('Action inconnue -> 400',
    (await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'APPROUVER' })).status === 400);

  /* REJETER sans motif (ou motif trop court) -> 400 */
  check('REJETER sans motif -> 400',
    (await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'REJETER', comment: 'ab' })).status === 400);

  /* Flux valide puis transition depuis état terminal */
  await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'VALIDER', comment: 'ok' });
  await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'ARCHIVER', comment: 'ok' });
  check('Depuis ARCHIVE : toute action -> 409',
    (await chef.call('POST', `/api/mails/${wfId}/actions`, { action: 'VALIDER' })).status === 409);

  /* ============================================================
     #7 — UPLOAD & PATH TRAVERSAL
     ============================================================ */
  console.log('\n[#7] Upload & Path Traversal');

  /* Pièce jointe avec mauvaise extension */
  const badExt = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: 'Test PJ ext', correspondent: 'X',
    priority: 'NORMALE', received_date: '2026-01-01',
    attachment: { name: 'malware.exe', data: Buffer.from('MZ').toString('base64') }
  });
  check('Extension .exe refusée -> 400',
    badExt.status === 400 || (badExt.status === 201 && !badExt.data?.mail?.has_attachment));

  /* Extension PDF mais magic bytes invalides (spoofing) */
  const spoofed = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: 'Test PJ spoof', correspondent: 'X',
    priority: 'NORMALE', received_date: '2026-01-01',
    attachment: { name: 'doc.pdf', data: Buffer.from('NOMAGIIC').toString('base64') }
  });
  check('PDF avec mauvais magic bytes refusé -> 400', spoofed.status === 400);

  /* Path traversal dans le nom de fichier */
  const traversal = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: 'Test path traversal', correspondent: 'X',
    priority: 'NORMALE', received_date: '2026-01-01',
    attachment: { name: '../../../etc/passwd.pdf', data: Buffer.from('%PDF-1.4').toString('base64') }
  });
  /* Le nom doit être assaini (basename gardé) ou refusé */
  if (traversal.status === 201) {
    check('Path traversal assaini (fichier dans UPLOAD_DIR)',
      traversal.data?.mail?.attachment_name && !traversal.data.mail.attachment_name.includes('..'));
  } else {
    check('Path traversal refusé -> 400', traversal.status === 400);
  }

  /* ============================================================
     #8 — EN-TÊTES HTTP DE SÉCURITÉ
     ============================================================ */
  console.log('\n[#8] En-têtes HTTP de sécurité');

  const pageResp = await fetch(BASE + '/');
  const h = k => pageResp.headers.get(k) || '';

  check('Content-Security-Policy présent',   h('content-security-policy').length > 0);
  check("CSP contient default-src 'self'",   h('content-security-policy').includes("default-src 'self'"));
  check("CSP contient frame-ancestors 'none'", h('content-security-policy').includes("frame-ancestors 'none'"));
  check('X-Content-Type-Options: nosniff',   h('x-content-type-options') === 'nosniff');
  check('X-Frame-Options: DENY',             h('x-frame-options') === 'DENY');
  check('Referrer-Policy: no-referrer',      h('referrer-policy') === 'no-referrer');
  check('Permissions-Policy présent',        h('permissions-policy').length > 0);
  check('Cache-Control: no-store (API)',
    (await fetch(BASE + '/api/auth/me')).headers.get('cache-control') === 'no-store');

  /* ============================================================
     #9 — FUITE D'INFORMATION / MESSAGES D'ERREUR
     ============================================================ */
  console.log('\n[#9] Fuite d\'information');

  /* Les erreurs ne doivent pas contenir de stack trace */
  const e500 = await fetch(BASE + '/api/mails/99999999');
  const e500body = await e500.json().catch(() => ({}));
  check('Erreur 404 : pas de stack trace dans la réponse',
    !JSON.stringify(e500body).includes('at ') && !JSON.stringify(e500body).includes('node:'));

  /* Les mots de passe ne doivent jamais apparaître dans les réponses */
  const userList = await chef.call('GET', '/api/users');
  check('Liste utilisateurs : pas de password_hash dans la réponse',
    !JSON.stringify(userList.data).includes('password_hash') &&
    !JSON.stringify(userList.data).includes('password'));

  /* ============================================================
     BILAN
     ============================================================ */
  const total = passes + failures;
  console.log(`\n${'='.repeat(60)}`);
  console.log(`BILAN SÉCURITÉ : ${passes}/${total} tests passés${failures > 0 ? ` — ${failures} ÉCHEC(S)` : ' — TOUS PASSÉS'}`);
  console.log('='.repeat(60));

  process.exit(failures === 0 ? 0 : 1);
})().catch(err => { console.error('Erreur inattendue :', err); process.exit(1); });
