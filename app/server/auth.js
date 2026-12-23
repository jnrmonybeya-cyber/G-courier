'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const cfg = require('./config');

// Clé de signature persistée (32 octets aléatoires générés une fois).
// NE PAS hardcoder de secret ici. En production : variable d'environnement SESSION_SECRET.
let SECRET;
if (process.env.SESSION_SECRET) {
  SECRET = Buffer.from(process.env.SESSION_SECRET, 'hex');
  if (SECRET.length !== 32) {
    console.error('[SECURITE] SESSION_SECRET doit être un hex de 64 caractères (32 octets).');
    process.exit(1);
  }
} else {
  try { SECRET = fs.readFileSync(cfg.SECRET_FILE); } catch {
    SECRET = crypto.randomBytes(32);
    fs.writeFileSync(cfg.SECRET_FILE, SECRET);
    // Avertissement pédagogique : en production, injecter SESSION_SECRET via l'environnement.
    console.warn('[SECURITE] Session secret auto-généré. En production : définir SESSION_SECRET=<64_hex_chars> dans .env');
  }
}

function b64url(buf) { return Buffer.from(buf).toString('base64url'); }

function signSession(userId) {
  const exp = Date.now() + cfg.SESSION_TTL_MS;
  const payload = `${b64url(JSON.stringify({ uid: userId }))}.${b64url(String(exp))}`;
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const exp = Number(Buffer.from(parts[1], 'base64url').toString());
  if (!Number.isFinite(exp) || exp < Date.now()) return null;
  try {
    return JSON.parse(Buffer.from(parts[0], 'base64url').toString()).uid;
  } catch { return null; }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

module.exports = { signSession, verifySessionToken, parseCookies, SESSION_COOKIE: cfg.SESSION_COOKIE };

