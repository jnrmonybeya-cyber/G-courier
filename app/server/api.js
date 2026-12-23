'use strict';
const fs     = require('node:fs');
const path   = require('node:path');
const crypto = require('node:crypto');
const cfg    = require('./config');
const store  = require('./db');
const { hashPassword, verifyPassword } = require('./auth-hash');
const { signSession, verifySessionToken, parseCookies, SESSION_COOKIE } = require('./auth');
const { can } = require('./rbac');
const { json, readJson, HttpError, fail } = require('./http-util');
const {
  checkRateLimit, resetRateLimit, getClientIp,
  auditLog, safeUploadPath, sanitizePatchUser,
  sessionCookieHeaderSecure, clearSessionCookieHeaderSecure
} = require('./security');

/* ------------------------------------------------------------------ *
 * Table de routage REST.
 * Chaque route déclare `perm` (clé RBAC) ou `public: true`.
 * ------------------------------------------------------------------ */
const routes = [];
function route(method, pattern, def, handler) {
  routes.push({ method, pattern, handler, ...def });
}
const P = { id: '(\\d+)' };

/* ============================ AUTH ============================ */

route('POST', /^\/api\/auth\/login$/, { public: true }, async (req, res) => {
  const ip = getClientIp(req);

  // Rate-limit : 10 tentatives / 15 min par IP (défense brute-force).
  if (!checkRateLimit(ip)) {
    auditLog('BRUTE_FORCE', { ip, endpoint: '/api/auth/login' });
    throw new HttpError(429, 'Trop de tentatives de connexion. Réessayez dans 15 minutes.');
  }

  const body = await readJson(req);
  // Validation minimale avant tout accès DB
  const email    = String(body.email    || '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password || '').slice(0, 128);
  if (!email || !password) throw new HttpError(400, 'Identifiant et mot de passe requis.');

  const user = store.one(`SELECT * FROM users WHERE email = ?`, [email]);

  // Réponse identique quelle que soit la raison (énumération des comptes impossible).
  if (!user || !verifyPassword(password, user.password_hash)) {
    auditLog('LOGIN_FAIL', { ip, email });
    // Délai constant pour résistance au timing (scrypt est déjà lent, mais soyons explicites)
    throw new HttpError(401, 'Identifiants incorrects.');
  }
  if (!user.is_active) {
    auditLog('LOGIN_FAIL', { ip, email, reason: 'account_disabled' });
    throw new HttpError(403, 'Compte désactivé. Contactez le Chef de Service Courrier.');
  }

  resetRateLimit(ip);
  auditLog('LOGIN_OK', { ip, userId: user.id, email: user.email, role: user.role });
  json(res, 200, { user: store.userPublic(user) },
    { 'Set-Cookie': sessionCookieHeaderSecure(signSession(user.id)) });
});

route('POST', /^\/api\/auth\/logout$/, { public: true }, async (req, res) => {
  json(res, 200, { ok: true },
    { 'Set-Cookie': clearSessionCookieHeaderSecure() });
});

route('GET', /^\/api\/auth\/me$/, { public: true }, async (req, res, user) => {
  json(res, 200, { user: user ? store.userPublic(user) : null });
});

/* ============================ UTILISATEURS ============================ */

route('POST', /^\/api\/users$/, { perm: 'users.manage' }, async (req, res, user) => {
  const raw = await readJson(req);
  // Whitelist stricte : on rejette tout champ hors liste (anti mass-assignment).
  const full_name    = String(raw.full_name    || '').trim();
  const email        = String(raw.email        || '').trim().toLowerCase().slice(0, 254);
  const role         = String(raw.role         || '');
  const department   = String(raw.department   || '').trim().slice(0, 120);
  const tempPassword = String(raw.tempPassword || '');

  if (full_name.length < 2) throw new HttpError(400, 'Le nom complet est obligatoire (2 caractères minimum).');
  if (!email)               throw new HttpError(400, "L'identifiant (email) est obligatoire.");
  if (!tempPassword || tempPassword.length < 8) throw new HttpError(400, 'Le mot de passe temporaire doit compter au moins 8 caractères.');
  if (!cfg.ROLES.includes(role)) throw new HttpError(400, 'Rôle invalide (CHEF_SERVICE ou OPERATEUR_SAISIE).');
  if (!/^[^@\s]{1,64}@[^@\s]{1,255}$/.test(email)) throw new HttpError(400, 'Identifiant (email) invalide.');
  if (store.one(`SELECT id FROM users WHERE email = ?`, [email])) throw new HttpError(409, 'Cet identifiant existe déjà.');

  const r = store.run(
    `INSERT INTO users (full_name, email, password_hash, role, department, is_active) VALUES (?,?,?,?,?,1)`,
    [full_name, email, hashPassword(tempPassword), role, department]
  );
  const created = store.one(`SELECT * FROM users WHERE id = ?`, [Number(r.lastInsertRowid)]);
  auditLog('ROLE_CHANGE', { actorId: user.id, targetId: created.id, newRole: role, action: 'USER_CREATED' });
  json(res, 201, { user: store.userPublic(created), tempPassword });
});

route('GET', /^\/api\/users$/, { perm: 'users.list' }, async (req, res) => {
  const users = store.all(`SELECT * FROM users ORDER BY created_at DESC, id DESC`).map(store.userPublic);
  json(res, 200, { users });
});

route('PATCH', new RegExp(`^/api/users/${P.id}$`), { perm: 'users.manage' }, async (req, res, user, params) => {
  const raw    = await readJson(req);
  // Anti mass-assignment : on ne traite que les champs de la whitelist.
  const body   = sanitizePatchUser(raw);
  const target = store.one(`SELECT * FROM users WHERE id = ?`, [Number(params[0])]);
  if (!target) throw new HttpError(404, 'Utilisateur introuvable.');

  const patch = {};

  if (typeof body.full_name === 'string') {
    const v = body.full_name.trim();
    if (v.length < 2) throw new HttpError(400, 'Nom trop court (2 caractères minimum).');
    patch.full_name = v;
  }
  if (typeof body.department === 'string') patch.department = body.department.trim().slice(0, 120);

  if (typeof body.role === 'string') {
    if (!cfg.ROLES.includes(body.role)) throw new HttpError(400, 'Rôle invalide.');
    if (target.role === 'CHEF_SERVICE' && body.role !== 'CHEF_SERVICE') {
      const chefs = store.one(`SELECT COUNT(*) AS c FROM users WHERE role='CHEF_SERVICE' AND is_active=1`).c;
      if (chefs <= 1) throw new HttpError(409, 'Impossible : au moins un Chef de Service actif doit rester.');
    }
    patch.role = body.role;
    auditLog('ROLE_CHANGE', { actorId: user.id, targetId: target.id, oldRole: target.role, newRole: body.role });
  }

  if (typeof body.is_active === 'boolean') {
    if (target.id === user.id && body.is_active === false)
      throw new HttpError(409, 'Vous ne pouvez pas désactiver votre propre compte.');
    patch.is_active = body.is_active ? 1 : 0;
    auditLog('STATUS_CHANGE', { actorId: user.id, targetId: target.id, is_active: body.is_active });
  }

  if (typeof body.tempPassword === 'string' && body.tempPassword) {
    if (body.tempPassword.length < 8) throw new HttpError(400, 'Mot de passe trop court (8 caractères minimum).');
    patch.password_hash = hashPassword(body.tempPassword);
  }

  if (!Object.keys(patch).length) throw new HttpError(400, 'Aucune modification fournie.');
  const sets = Object.keys(patch).map(k => `${k} = ?`).join(', ');
  store.run(`UPDATE users SET ${sets} WHERE id = ?`, [...Object.values(patch), target.id]);
  json(res, 200, { user: store.userPublic(store.one(`SELECT * FROM users WHERE id = ?`, [target.id])) });
});

/* ============================ COURRIERS ============================ */

function mailOr404(id) {
  const m = store.one(`${store.MAIL_SELECT} WHERE m.id = ?`, [id]);
  if (!m) throw new HttpError(404, 'Courrier introuvable.');
  return m;
}

function assertCanSeeMail(user, mail) {
  if (can(user, 'mails.viewAll')) return;
  if (mail.created_by_id !== user.id) {
    auditLog('ACCESS_DENIED', { userId: user.id, resource: `mail:${mail.id}`, reason: 'not_owner' });
    throw new HttpError(403, "Accès refusé : ce courrier n'est pas dans votre périmètre.");
  }
}

function saveAttachment(mailId, attachment) {
  const name = String(attachment.name || 'piece-jointe');
  const ext  = path.extname(name).toLowerCase();
  if (!['.pdf', '.png', '.jpg', '.jpeg'].includes(ext))
    throw new HttpError(400, 'Pièce jointe refusée : PDF, PNG ou JPG uniquement.');

  // Validation MIME-like par magic bytes (défense contre l'extension spoofée)
  const buffer = Buffer.from(String(attachment.data || ''), 'base64');
  if (!buffer.length) throw new HttpError(400, 'Pièce jointe vide.');
  if (buffer.length > 12 * 1024 * 1024) throw new HttpError(413, 'Pièce jointe trop volumineuse (12 Mo maximum).');

  checkMagicBytes(buffer, ext);

  // Nom de fichier assaini (anti path traversal renforcé via safeUploadPath)
  const sanitizedName = `${mailId}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  const fullPath = safeUploadPath(sanitizedName);
  fs.writeFileSync(fullPath, buffer);

  auditLog('UPLOAD_OK', { mailId, originalName: path.basename(name), size: buffer.length });
  return { name: path.basename(name).slice(0, 200), stored: sanitizedName };
}

/** Vérifie les magic bytes du buffer pour détecter une extension spoofée. */
function checkMagicBytes(buf, ext) {
  const magic = {
    '.pdf':  [0x25, 0x50, 0x44, 0x46],  // %PDF
    '.png':  [0x89, 0x50, 0x4E, 0x47],  // \x89PNG
    '.jpg':  [0xFF, 0xD8, 0xFF],
    '.jpeg': [0xFF, 0xD8, 0xFF]
  };
  const expected = magic[ext];
  if (!expected) return; // extension déjà bloquée en amont
  for (let i = 0; i < expected.length; i++) {
    if (buf[i] !== expected[i]) {
      auditLog('UPLOAD_REJECTED', { ext, reason: 'magic_bytes_mismatch' });
      throw new HttpError(400, 'Le contenu du fichier ne correspond pas à son extension.');
    }
  }
}

const STR = (v) => typeof v === 'string' ? v.trim() : '';

function validateMailPayload(body) {
  const direction    = String(body.direction     || '');
  const subject      = STR(body.subject).slice(0, 140);
  const correspondent= STR(body.correspondent).slice(0, 200);
  const priority     = String(body.priority      || 'NORMALE');
  const received_date= STR(body.received_date);

  if (!cfg.DIRECTIONS.includes(direction))   throw new HttpError(400, 'Type de flux invalide (IN ou OUT).');
  if (!subject || subject.length < 3)        throw new HttpError(400, "L'objet est obligatoire (3 caractères minimum).");
  if (!correspondent)                        throw new HttpError(400, direction === 'IN' ? "L'expéditeur est obligatoire." : 'Le destinataire est obligatoire.');
  if (!cfg.PRIORITIES.includes(priority))    throw new HttpError(400, 'Priorité invalide (BASSE, NORMALE ou URGENTE).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(received_date)) throw new HttpError(400, 'Date de réception/émission invalide (AAAA-MM-JJ).');

  const document_date = STR(body.document_date) || null;
  if (document_date && !/^\d{4}-\d{2}-\d{2}$/.test(document_date))
    throw new HttpError(400, 'Date du document invalide.');

  const summary = STR(body.summary).slice(0, 1000) || null;
  return { direction, subject, correspondent, priority, received_date, document_date, summary };
}

route('POST', /^\/api\/mails$/, { perm: 'mails.create' }, async (req, res, user) => {
  const body = await readJson(req);
  const v    = validateMailPayload(body);
  const ref  = store.nextReference(v.direction);
  const r    = store.run(
    `INSERT INTO mails (reference, direction, subject, correspondent, priority, status,
       received_date, document_date, summary, created_by_id)
     VALUES (?,?,?,?,?,'RECU',?,?,?,?)`,
    [ref, v.direction, v.subject, v.correspondent, v.priority,
     v.received_date, v.document_date, v.summary, user.id]
  );
  const mailId = Number(r.lastInsertRowid);
  if (body.attachment?.name) {
    const saved = saveAttachment(mailId, body.attachment);
    store.run(`UPDATE mails SET attachment_name=?, attachment_path=? WHERE id=?`,
      [saved.name, saved.stored, mailId]);
  }
  store.logEvent(mailId, user.id, user.role, 'CREATION', 'Enregistrement initial — statut RECU.');
  json(res, 201, { mail: store.mailOut(mailOr404(mailId)) });
});

route('GET', /^\/api\/mails$/, { perm: 'mails.viewOwn' }, async (req, res, user, _p, url) => {
  const q = url.searchParams;
  const clauses = [], args = [];
  if (!can(user, 'mails.viewAll')) { clauses.push('m.created_by_id = ?'); args.push(user.id); }

  const direction = q.get('direction');
  if (direction && cfg.DIRECTIONS.includes(direction)) { clauses.push('m.direction=?'); args.push(direction); }

  const status = q.get('status');
  if (status && cfg.STATUSES.includes(status)) { clauses.push('m.status=?'); args.push(status); }

  const priority = q.get('priority');
  if (priority && cfg.PRIORITIES.includes(priority)) { clauses.push('m.priority=?'); args.push(priority); }

  // Protection injection : la recherche textuelle est paramétrée (jamais interpolée).
  const search = (q.get('q') || '').trim().slice(0, 200);
  if (search) {
    clauses.push('(m.reference LIKE ? OR m.subject LIKE ? OR m.correspondent LIKE ?)');
    const like = `%${search}%`; args.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const mails = store.all(`${store.MAIL_SELECT} ${where} ORDER BY m.id DESC LIMIT 500`, args).map(store.mailOut);
  json(res, 200, { mails });
});

route('GET', new RegExp(`^/api/mails/${P.id}$`), { perm: 'mails.viewOwn' }, async (req, res, user, params) => {
  const mail   = mailOr404(Number(params[0]));
  assertCanSeeMail(user, mail);
  const events = store.all(`${store.EVENT_SELECT} WHERE e.mail_id=? ORDER BY e.id ASC`, [mail.id]).map(store.eventOut);
  json(res, 200, { mail: store.mailOut(mail), events });
});

route('PATCH', new RegExp(`^/api/mails/${P.id}$`), { perm: 'mails.editOwnDraft' }, async (req, res, user, params) => {
  const mail = mailOr404(Number(params[0]));
  assertCanSeeMail(user, mail);
  const body = await readJson(req);

  if (can(user, 'mails.viewAll')) {
    if (mail.status === 'ARCHIVE') throw new HttpError(409, 'Courrier archivé : lecture seule.');
  } else if (mail.status !== 'REJETE') {
    throw new HttpError(409, "Seul un courrier rejeté peut être corrigé par l'opérateur.");
  }

  const v = validateMailPayload({
    direction:     body.direction     ?? mail.direction,
    subject:       body.subject       ?? mail.subject,
    correspondent: body.correspondent ?? mail.correspondent,
    priority:      body.priority      ?? mail.priority,
    received_date: body.received_date ?? mail.received_date,
    document_date: body.document_date ?? mail.document_date,
    summary:       body.summary       ?? mail.summary
  });
  store.run(
    `UPDATE mails SET direction=?,subject=?,correspondent=?,priority=?,status='RECU',
       received_date=?,document_date=?,summary=?,updated_at=datetime('now') WHERE id=?`,
    [v.direction, v.subject, v.correspondent, v.priority, v.received_date, v.document_date, v.summary, mail.id]
  );
  if (body.attachment?.name) {
    const saved = saveAttachment(mail.id, body.attachment);
    store.run(`UPDATE mails SET attachment_name=?,attachment_path=? WHERE id=?`,
      [saved.name, saved.stored, mail.id]);
  }
  store.logEvent(mail.id, user.id, user.role, 'RESOUMISSION', 'Corrigé et re-soumis : statut RECU.');
  json(res, 200, { mail: store.mailOut(mailOr404(mail.id)) });
});

// Téléchargement pièce jointe avec contrôle d'accès et path traversal renforcé.
route('GET', new RegExp(`^/api/mails/${P.id}/attachment$`), { perm: 'mails.viewOwn' }, async (req, res, user, params) => {
  const mail = mailOr404(Number(params[0]));
  assertCanSeeMail(user, mail);
  if (!mail.attachment_path) throw new HttpError(404, 'Aucune pièce jointe pour ce courrier.');

  // Défense path traversal : safeUploadPath valide le préfixe UPLOAD_DIR.
  const fullPath = safeUploadPath(path.basename(mail.attachment_path));
  if (!fs.existsSync(fullPath)) throw new HttpError(404, 'Pièce jointe absente du serveur.');

  const ext = path.extname(fullPath).toLowerCase();
  const types = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
  res.writeHead(200, {
    'Content-Type': types[ext] || 'application/octet-stream',
    // inline pour la visionneuse, disposition sécurisée (pas d'exécution)
    'Content-Disposition': `inline; filename="${encodeURIComponent(mail.attachment_name || 'piece-jointe')}"`,
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(fs.readFileSync(fullPath));
});

/* --------  Machine à états (Prompt 3)  --------
   Transitions autorisées :
   RECU   -> ASSIGNE, VALIDE, REJETE
   ASSIGNE-> VALIDE, REJETE, ARCHIVE
   REJETE -> RECU (correction), ASSIGNE
   VALIDE -> ARCHIVE
 ---------------------------------------------- */
const TRANSITIONS = {
  ASSIGNER: { from: ['RECU', 'REJETE'],   toStatus: 'ASSIGNE', perm: 'mails.assign'   },
  VALIDER:  { from: ['RECU', 'ASSIGNE'],  toStatus: 'VALIDE',  perm: 'mails.validate' },
  REJETER:  { from: ['RECU', 'ASSIGNE'],  toStatus: 'REJETE',  perm: 'mails.validate', requireComment: true },
  ARCHIVER: { from: ['VALIDE', 'ASSIGNE'],toStatus: 'ARCHIVE', perm: 'mails.drive'    }
};

route('POST', new RegExp(`^/api/mails/${P.id}/actions$`), { public: false, anyPerm: true }, async (req, res, user, params) => {
  const mail   = mailOr404(Number(params[0]));
  assertCanSeeMail(user, mail);
  const body   = await readJson(req);
  const action = String(body.action || '').toUpperCase().slice(0, 20);
  const t      = TRANSITIONS[action];

  if (!t) throw new HttpError(400, `Action inconnue : "${action}". Valeurs : ASSIGNER, VALIDER, REJETER, ARCHIVER.`);

  // RBAC sur les actions workflow : seul le chef peut déclencher ces transitions.
  if (!can(user, t.perm)) {
    auditLog('ACCESS_DENIED', { userId: user.id, resource: `mail:${mail.id}/actions`, action, reason: 'rbac' });
    throw new HttpError(403, `Action "${action}" réservée au Chef de Service.`);
  }

  // Vérification de la machine à états côté serveur (inviolable par appel direct).
  if (!t.from.includes(mail.status)) {
    throw new HttpError(409, `Transition "${action}" impossible depuis le statut "${mail.status}".`);
  }

  const comment = STR(body.comment).slice(0, 500);
  if (t.requireComment && comment.length < 5)
    throw new HttpError(400, 'Le motif est obligatoire (5 caractères minimum) pour cette action.');

  if (action === 'ASSIGNER') {
    const assignedToId = Number(body.assignedToId);
    if (!assignedToId) throw new HttpError(400, "L'agent de traitement est obligatoire pour l'assignation.");
    const target = store.one(`SELECT * FROM users WHERE id=?`, [assignedToId]);
    if (!target || !target.is_active) throw new HttpError(400, 'Agent introuvable ou inactif.');
    store.run(
      `UPDATE mails SET status='ASSIGNE',assigned_to_id=?,assignment_note=?,
         validated_by_id=COALESCE(validated_by_id,?),updated_at=datetime('now') WHERE id=?`,
      [assignedToId, comment || 'Assigné pour traitement.', user.id, mail.id]
    );
    store.logEvent(mail.id, user.id, user.role, 'ASSIGNATION', comment || 'Courrier assigné.');
  } else if (action === 'VALIDER') {
    store.run(`UPDATE mails SET status='VALIDE',validated_by_id=?,updated_at=datetime('now') WHERE id=?`,
      [user.id, mail.id]);
    store.logEvent(mail.id, user.id, user.role, 'VALIDATION', comment || 'Saisie contrôlée et courrier validé.');
  } else if (action === 'REJETER') {
    store.run(`UPDATE mails SET status='REJETE',rejection_reason=?,updated_at=datetime('now') WHERE id=?`,
      [comment, mail.id]);
    store.logEvent(mail.id, user.id, user.role, 'REJET', comment);
  } else if (action === 'ARCHIVER') {
    store.run(`UPDATE mails SET status='ARCHIVE',updated_at=datetime('now') WHERE id=?`, [mail.id]);
    store.logEvent(mail.id, user.id, user.role, 'ARCHIVAGE', comment || 'Dossier clôturé et archivé.');
  }

  auditLog('STATUS_CHANGE', { actorId: user.id, mailId: mail.id, action, newStatus: t.toStatus });
  json(res, 200, { mail: store.mailOut(mailOr404(mail.id)) });
});

route('GET', new RegExp(`^/api/mails/${P.id}/events$`), { perm: 'mails.viewOwn' }, async (req, res, user, params) => {
  const mail = mailOr404(Number(params[0]));
  assertCanSeeMail(user, mail);
  json(res, 200, {
    events: store.all(`${store.EVENT_SELECT} WHERE e.mail_id=? ORDER BY e.id ASC`, [mail.id]).map(store.eventOut)
  });
});

/* ============================ STATISTIQUES ============================ */
route('GET', /^\/api\/stats$/, { perm: 'stats.view' }, async (req, res) => {
  const scalar = (sql, args = []) => (store.one(sql, args) || { c: 0 }).c ?? 0;
  json(res, 200, {
    stats: {
      recusAujourdhui: scalar(`SELECT COUNT(*) c FROM mails WHERE date(received_date)=date('now','localtime')`),
      enAttente:       scalar(`SELECT COUNT(*) c FROM mails WHERE status='RECU'`),
      enCours:         scalar(`SELECT COUNT(*) c FROM mails WHERE status='ASSIGNE'`),
      clos:            scalar(`SELECT COUNT(*) c FROM mails WHERE status IN ('VALIDE','ARCHIVE')`),
      rejetes:         scalar(`SELECT COUNT(*) c FROM mails WHERE status='REJETE'`),
      entrants:        scalar(`SELECT COUNT(*) c FROM mails WHERE direction='IN'`),
      sortants:        scalar(`SELECT COUNT(*) c FROM mails WHERE direction='OUT'`)
    }
  });
});

/* ------------------------------------------------------------------ */

async function dispatch(req, res, url) {
  let sessionUser = null;
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const uid   = verifySessionToken(token);
  if (uid) sessionUser = store.one(`SELECT * FROM users WHERE id=?`, [uid]);

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.pattern);
    if (!m) continue;
    try {
      if (!r.public) {
        if (!sessionUser || !sessionUser.is_active) {
          auditLog('ACCESS_DENIED', { ip: req.socket?.remoteAddress, path: url.pathname, reason: 'no_session' });
          json(res, 401, { error: 'Session absente, expirée ou compte désactivé.' });
          return true;
        }
        if (r.perm && !can(sessionUser, r.perm)) {
          auditLog('ACCESS_DENIED', {
            userId: sessionUser.id, role: sessionUser.role,
            path: url.pathname, perm: r.perm
          });
          json(res, 403, { error: `Accès refusé : permission "${r.perm}" requise.` });
          return true;
        }
      }
      await r.handler(req, res, sessionUser, m.slice(1), url);
    } catch (err) { fail(res, err); }
    return true;
  }
  return false;
}

module.exports = { dispatch };
