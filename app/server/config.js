'use strict';
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, '..', 'data');
const UPLOAD_DIR = path.join(ROOT, '..', 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

module.exports = {
  PORT: Number(process.env.PORT || 4260),
  HTTPS: process.env.HTTPS === '1' || process.env.NODE_ENV === 'production',
  ROOT,
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE: path.join(DATA_DIR, 'courrier.db'),
  SECRET_FILE: path.join(DATA_DIR, 'session.secret'),
  SESSION_TTL_MS: 8 * 60 * 60 * 1000,
  SESSION_COOKIE: 'courrier_session',
  MAX_BODY_BYTES: 15 * 1024 * 1024,
  ROLES: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
  DIRECTIONS: ['IN', 'OUT'],
  PRIORITIES: ['BASSE', 'NORMALE', 'URGENTE'],
  // Machine à états unifiée (Prompt 3) :
  // RECU → ASSIGNE → VALIDE → ARCHIVE ; REJETE possible depuis RECU ou ASSIGNE
  STATUSES: ['RECU', 'ASSIGNE', 'VALIDE', 'REJETE', 'ARCHIVE'],
  ALLOWED_ATTACHMENT_MIME: ['application/pdf', 'image/png', 'image/jpeg']
};
