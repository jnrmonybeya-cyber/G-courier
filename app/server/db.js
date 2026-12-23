'use strict';
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { DB_FILE } = require('./config');
const { hashPassword } = require('./auth-hash');

const db = new DatabaseSync(DB_FILE);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('CHEF_SERVICE','OPERATEUR_SAISIE')),
  department    TEXT NOT NULL DEFAULT '',
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mails (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  reference        TEXT NOT NULL UNIQUE,
  direction        TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  subject          TEXT NOT NULL,
  correspondent    TEXT NOT NULL,
  priority         TEXT NOT NULL DEFAULT 'NORMALE' CHECK (priority IN ('BASSE','NORMALE','URGENTE')),
  status           TEXT NOT NULL DEFAULT 'RECU'
                       CHECK (status IN ('RECU','ASSIGNE','VALIDE','REJETE','ARCHIVE')),
  received_date    TEXT NOT NULL,
  document_date    TEXT,
  summary          TEXT,
  attachment_name  TEXT,
  attachment_path  TEXT,
  assigned_to_id   INTEGER REFERENCES users(id),
  assignment_note  TEXT,
  rejection_reason TEXT,
  created_by_id    INTEGER NOT NULL REFERENCES users(id),
  validated_by_id  INTEGER REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mail_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  mail_id    INTEGER NOT NULL REFERENCES mails(id) ON DELETE CASCADE,
  actor_id   INTEGER REFERENCES users(id),
  actor_role TEXT,
  action     TEXT NOT NULL
                  CHECK (action IN ('CREATION','ASSIGNATION','VALIDATION','REJET','RESOUMISSION','ARCHIVAGE','MODIFICATION')),
  comment    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_mails_created_by ON mails(created_by_id);
CREATE INDEX IF NOT EXISTS idx_mails_status     ON mails(status);
CREATE INDEX IF NOT EXISTS idx_mails_direction  ON mails(direction);
CREATE INDEX IF NOT EXISTS idx_events_mail      ON mail_events(mail_id);
`);

function one(sql, params = []) { return db.prepare(sql).all(...params)[0] || null; }
function all(sql, params = []) { return db.prepare(sql).all(...params); }
function run(sql, params = []) { return db.prepare(sql).run(...params); }

/** Référence unique : COUR-ENT-2026-0001 / COUR-SOR-2026-0001. */
function nextReference(direction) {
  const prefix = direction === 'IN' ? 'COUR-ENT' : 'COUR-SOR';
  const year = new Date().getFullYear();
  const base = `${prefix}-${year}-`;
  const row = one(`SELECT reference FROM mails WHERE reference LIKE ? ORDER BY id DESC LIMIT 1`, [base + '%']);
  let seq = 1;
  if (row) seq = Number(row.reference.slice(base.length)) + 1;
  return base + String(seq).padStart(4, '0');
}

function userPublic(u) {
  if (!u) return null;
  return {
    id: u.id, full_name: u.full_name, email: u.email,
    role: u.role, department: u.department || '', is_active: !!u.is_active, created_at: u.created_at
  };
}

function mailOut(m) {
  if (!m) return null;
  return {
    id: m.id, reference: m.reference, direction: m.direction, subject: m.subject,
    correspondent: m.correspondent, priority: m.priority, status: m.status,
    received_date: m.received_date, document_date: m.document_date, summary: m.summary,
    has_attachment: !!m.attachment_path, attachment_name: m.attachment_name,
    assigned_to: m.assigned_to_name || null, assigned_to_id: m.assigned_to_id,
    assignment_note: m.assignment_note, rejection_reason: m.rejection_reason,
    created_by: m.created_by_name || null, created_by_id: m.created_by_id,
    validated_by: m.validated_by_name || null,
    created_at: m.created_at, updated_at: m.updated_at
  };
}

const MAIL_SELECT = `
  SELECT m.*,
         cu.full_name AS created_by_name,
         au.full_name AS assigned_to_name,
         vu.full_name AS validated_by_name
  FROM mails m
  LEFT JOIN users cu ON cu.id = m.created_by_id
  LEFT JOIN users au ON au.id = m.assigned_to_id
  LEFT JOIN users vu ON vu.id = m.validated_by_id
`;

function eventOut(e) {
  return {
    id: e.id, mail_id: e.mail_id, action: e.action, comment: e.comment,
    actor_role: e.actor_role, created_at: e.created_at, actor: e.actor_name || 'Système'
  };
}

const EVENT_SELECT = `
  SELECT e.*, u.full_name AS actor_name
  FROM mail_events e LEFT JOIN users u ON u.id = e.actor_id
`;

function logEvent(mailId, actorId, actorRole, action, comment) {
  run(`INSERT INTO mail_events (mail_id, actor_id, actor_role, action, comment) VALUES (?,?,?,?,?)`,
    [mailId, actorId, actorRole || null, action, comment || null]);
  run(`UPDATE mails SET updated_at = datetime('now') WHERE id = ?`, [mailId]);
}

function seedIfEmpty() {
  const count = one(`SELECT COUNT(*) AS c FROM users`).c;
  if (count > 0) return;

  const users = [
    ['Aïssatou Diallo',  'chef@courrier.local',      'CHEF_SERVICE',    'Direction Générale', 'Chef@2026'],
    ['Moussa Traoré',    'operateur@courrier.local',  'OPERATEUR_SAISIE','Secrétariat',        'Saisie@2026']
  ];
  const ids = {};
  for (const [name, email, role, dept, pwd] of users) {
    const r = run(
      `INSERT INTO users (full_name, email, password_hash, role, department, is_active) VALUES (?,?,?,?,?,1)`,
      [name, email, hashPassword(pwd), role, dept]
    );
    ids[role] = Number(r.lastInsertRowid);
  }

  const today = new Date().toISOString().slice(0, 10);
  const seed = [
    // direction, subject, correspondent, priority, status, summary
    ['IN',  'Demande de stage — Direction générale',       'Cabinet du Ministre',     'URGENTE', 'RECU',    null],
    ['IN',  'Invitation comité de pilotage du 15 avril',   'Secrétariat Général',     'NORMALE', 'ASSIGNE', 'Dispatch vers bureau des méthodes.'],
    ['OUT', 'Réponse officielle — notification de marché', 'Société BATIPRO',         'URGENTE', 'VALIDE',  null],
    ['OUT', 'Transmission bordereau mensuel',              'Archives Nationales',     'NORMALE', 'ARCHIVE', null],
    ['IN',  'Réclamation usager — dossier n°2214',         'Guichet Citoyens',        'NORMALE', 'VALIDE',  null]
  ];
  for (const [dir, subject, correspondent, prio, status, assignNote] of seed) {
    const r = run(
      `INSERT INTO mails (reference, direction, subject, correspondent, priority, status,
         received_date, document_date, assignment_note, created_by_id, validated_by_id, assigned_to_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [nextReference(dir), dir, subject, correspondent, prio, status,
       today, today, assignNote,
       ids.OPERATEUR_SAISIE,
       ['VALIDE', 'ARCHIVE', 'ASSIGNE'].includes(status) ? ids.CHEF_SERVICE : null,
       ['ASSIGNE', 'VALIDE', 'ARCHIVE'].includes(status) ? ids.OPERATEUR_SAISIE : null]
    );
    const mailId = Number(r.lastInsertRowid);
    logEvent(mailId, ids.OPERATEUR_SAISIE, 'OPERATEUR_SAISIE', 'CREATION', 'Enregistrement initial du courrier.');
    if (['ASSIGNE', 'VALIDE', 'ARCHIVE'].includes(status)) {
      logEvent(mailId, ids.CHEF_SERVICE, 'CHEF_SERVICE', 'ASSIGNATION', assignNote || 'Dispatch vers le service désigné.');
    }
    if (['VALIDE', 'ARCHIVE'].includes(status)) {
      logEvent(mailId, ids.CHEF_SERVICE, 'CHEF_SERVICE', 'VALIDATION', 'Saisie contrôlée et courrier validé.');
    }
    if (status === 'ARCHIVE') {
      logEvent(mailId, ids.CHEF_SERVICE, 'CHEF_SERVICE', 'ARCHIVAGE', 'Dossier clôturé et archivé.');
    }
  }
}

seedIfEmpty();

module.exports = { db, one, all, run, nextReference, userPublic, mailOut, eventOut, MAIL_SELECT, EVENT_SELECT, logEvent };
