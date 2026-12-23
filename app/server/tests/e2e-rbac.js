'use strict';
/**
 * Tests de non-régression RBAC + machine à états (Prompt 3).
 * Schéma : statuts RECU / ASSIGNE / VALIDE / REJETE / ARCHIVE
 * Référence : COUR-ENT-AAAA-NNNN / COUR-SOR-AAAA-NNNN
 * Usage : `npm start` puis `node server/tests/e2e-rbac.js`
 */
const BASE = process.env.BASE_URL || 'http://localhost:4260';
let failures = 0;

function check(label, condition, detail = '') {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? ` -- ${detail}` : ''}`);
  if (!condition) failures++;
}

function client() {
  let cookie = null;
  return {
    async call(method, path, body) {
      const res = await fetch(BASE + path, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      let data = null;
      try { data = await res.json(); } catch {}
      return { status: res.status, data };
    },
    async login(email, password) {
      const r = await this.call('POST', '/api/auth/login', { email, password });
      check(`login ${email} (${r.status})`, r.status === 200, r.data?.error || '');
      return r.data?.user || null;
    }
  };
}

(async () => {
  const stamp = Date.now().toString(36);
  const opMail   = `op.${stamp}@courrier.local`;
  const chefMail = `chef2.${stamp}@courrier.local`;

  // Anonyme
  const anon = client();
  check('anonyme: GET /api/users -> 401', (await anon.call('GET', '/api/users')).status === 401);

  // Chef de démonstration
  const chef = client();
  const chefUser = await chef.login('chef@courrier.local', 'Chef@2026');
  const chefUserId = chefUser?.id;
  check('chef: GET /api/stats -> 200', (await chef.call('GET', '/api/stats')).status === 200);

  // Création d'un opérateur
  const co = await chef.call('POST', '/api/users', {
    full_name: 'Operateur E2E', email: opMail, department: 'Secrétariat',
    role: 'OPERATEUR_SAISIE', tempPassword: 'E2Etest@2026'
  });
  check('chef: création opérateur -> 201', co.status === 201, JSON.stringify(co.data?.user || co.data?.error));
  const opId = co.data?.user?.id;
  check('chef: role créé = OPERATEUR_SAISIE', co.data?.user?.role === 'OPERATEUR_SAISIE');

  // Création d'un second chef
  const co2 = await chef.call('POST', '/api/users', {
    full_name: 'Chef E2E', email: chefMail, department: 'Direction',
    role: 'CHEF_SERVICE', tempPassword: 'E2Echef@2026'
  });
  check('chef: création second chef -> 201', co2.status === 201);

  // Création d'un courrier (nouveau schéma : correspondent, received_date, RECU)
  const cm = await chef.call('POST', '/api/mails', {
    direction: 'IN', subject: `E2E entrant ${stamp}`,
    correspondent: 'Ministère', priority: 'URGENTE', received_date: '2026-01-15'
  });
  check('chef: création courrier -> 201', cm.status === 201, cm.data?.mail?.reference || JSON.stringify(cm.data));
  const mailId = cm.data?.mail?.id;
  check('chef: référence auto COUR-ENT-AAAA-NNNN', /^COUR-ENT-\d{4}-\d{4}$/.test(String(cm.data?.mail?.reference)));
  check('chef: statut initial RECU', cm.data?.mail?.status === 'RECU');

  // Timeline à la création
  const ev0 = await chef.call('GET', `/api/mails/${mailId}/events`);
  check('chef: timeline non vide à la création', (ev0.data?.events || []).length >= 1, `mailId=${mailId}`);

  // Machine à états : RECU -> ASSIGNE
  const a = await chef.call('POST', `/api/mails/${mailId}/actions`, { action: 'ASSIGNER', assignedToId: opId, comment: 'Dispatch E2E' });
  check('chef: ASSIGNER -> ASSIGNE', a.data?.mail?.status === 'ASSIGNE', JSON.stringify(a.data?.error || ''));

  // ASSIGNE -> VALIDE
  const v = await chef.call('POST', `/api/mails/${mailId}/actions`, { action: 'VALIDER', comment: 'Contrôle OK' });
  check('chef: VALIDER -> VALIDE', v.data?.mail?.status === 'VALIDE', JSON.stringify(v.data?.error || ''));

  // VALIDE -> ARCHIVE
  const ar = await chef.call('POST', `/api/mails/${mailId}/actions`, { action: 'ARCHIVER', comment: 'Archivé' });
  check('chef: ARCHIVER -> ARCHIVE', ar.data?.mail?.status === 'ARCHIVE', JSON.stringify(ar.data?.error || ''));

  // Transition invalide depuis ARCHIVE
  const bad = await chef.call('POST', `/api/mails/${mailId}/actions`, { action: 'VALIDER' });
  check('chef: transition invalide refusée (409)', bad.status === 409);

  // Action inconnue
  const unk = await chef.call('POST', `/api/mails/${mailId}/actions`, { action: 'FANTAISIE' });
  check('action inconnue refusée (400)', unk.status === 400);

  // PJ absente -> 404
  const pj = await chef.call('GET', `/api/mails/${mailId}/attachment`);
  check('chef: PJ absente -> 404 propre', pj.status === 404);

  // Connexion opérateur
  const op = client();
  await op.login(opMail, 'E2Etest@2026');

  for (const path of ['/api/users', '/api/stats']) {
    const r = await op.call('GET', path);
    check(`opérateur: GET ${path} -> 403`, r.status === 403);
  }

  // Action workflow par opérateur -> 403
  const actOp = await op.call('POST', `/api/mails/${mailId}/actions`, { action: 'ARCHIVER' });
  check('opérateur: action workflow -> 403', actOp.status === 403);

  // Courrier d'autrui -> 403
  const foreign = await op.call('GET', `/api/mails/${mailId}`);
  check('opérateur: courrier d\'autrui -> 403', foreign.status === 403);

  // Opérateur crée un courrier (statut RECU, pas BROUILLON)
  const own = await op.call('POST', '/api/mails', {
    direction: 'OUT', subject: `E2E sortant ${stamp}`,
    correspondent: 'Archives', priority: 'NORMALE', received_date: '2026-01-16'
  });
  check('opérateur: courrier créé -> RECU', own.data?.mail?.status === 'RECU', String(own.data?.mail?.reference));
  const ownId = own.data?.mail?.id;

  // Le chef rejette le courrier de l'opérateur (motif obligatoire)
  const rejShort = await chef.call('POST', `/api/mails/${ownId}/actions`, { action: 'REJETER', comment: 'ab' });
  check('rejet motif trop court -> 400', rejShort.status === 400);

  const rejOk = await chef.call('POST', `/api/mails/${ownId}/actions`, { action: 'REJETER', comment: 'Pièce jointe manquante - à corriger' });
  check('chef: REJETER -> REJETE', rejOk.data?.mail?.status === 'REJETE');

  // Opérateur corrige et re-soumet (REJETE -> RECU)
  const fix = await op.call('PATCH', `/api/mails/${ownId}`, {
    subject: `E2E sortant corrigé ${stamp}`,
    direction: 'OUT', correspondent: 'Archives',
    priority: 'NORMALE', received_date: '2026-01-16'
  });
  check('opérateur: correction REJETE -> RECU', fix.data?.mail?.status === 'RECU');

  // Périmètre opérateur : ne voit que ses saisies
  const scope = await op.call('GET', '/api/mails');
  const visibleIds = (scope.data?.mails || []).map(m => m.id);
  check('opérateur: périmètre limité à ses saisies',
    visibleIds.includes(ownId) && !visibleIds.includes(mailId),
    `visible=${visibleIds.length}`);

  // Chef voit tout
  const all = await chef.call('GET', '/api/mails');
  const allIds = (all.data?.mails || []).map(m => m.id);
  check('chef: registre global inclut tous les courriers', allIds.includes(mailId) && allIds.includes(ownId));

  // Désactivation -> session rejetée
  const deact = await chef.call('PATCH', `/api/users/${opId}`, { is_active: false });
  check('chef: désactivation opérateur -> 200', deact.status === 200);
  const stillIn = await op.call('GET', '/api/mails');
  check('opérateur désactivé: session rejetée (401)', stillIn.status === 401);

  // Promotion chef -> accès stats rétabli
  await chef.call('PATCH', `/api/users/${opId}`, { is_active: true, role: 'CHEF_SERVICE' });
  const promoted = await op.call('GET', '/api/stats');
  check('promotion CHEF_SERVICE: /api/stats -> 200', promoted.status === 200);

  // Auto-désactivation refusée
  const selfDis = await chef.call('PATCH', `/api/users/${chefUserId}`, { is_active: false });
  check('auto-désactivation refusée (409)', selfDis.status === 409);

  console.log(failures === 0
    ? '\nTOUS LES TESTS RBAC/WORKFLOW SONT PASSES.'
    : `\n${failures} test(s) en echec.`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(err => { console.error('Erreur E2E :', err); process.exit(1); });
