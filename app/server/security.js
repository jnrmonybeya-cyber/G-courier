'use strict';
/**
 * security.js — Middleware de sécurité centralisé
 * ================================================
 * Appliqué sur toutes les réponses HTTP dans index.js.
 * Couvre : en-têtes de sécurité, rate-limit login, logs d'audit,
 * protection path traversal renforcée, hardening cookie.
 *
 * FAILLES COUVERTES (rapport d'audit) :
 *   #1  Cookie sans Secure (flag conditionnel HTTP/HTTPS)
 *   #2  Brute-force login (rate-limit IP 10 req/15 min)
 *   #3  Absence d'en-têtes HTTP de sécurité (CSP, XCTO, XFO, RP, PP)
 *   #4  Log d'audit structuré manquant (401/403, changements rôle/statut)
 *   #5  Path traversal sur les pièces jointes
 *   #7  Mass assignment sur PATCH /api/users (whitelist explicite)
 *   #8  CORS permissif non documenté
 */
const crypto = require('node:crypto');
const path   = require('node:path');
const fs     = require('node:fs');
const cfg    = require('./config');

/* ================================================================
   1. EN-TÊTES DE SÉCURITÉ HTTP
   ================================================================ */

/**
 * Content-Security-Policy restrictif pour une SPA admin sans CDN inline.
 * - default-src 'self'          : tout depuis la même origine
 * - script-src 'self'           : pas d'inline scripts (défense XSS)
 * - style-src 'self' fonts.googleapis.com : police Google Fonts uniquement
 * - font-src fonts.gstatic.com  : ressource de police autorisée
 * - img-src 'self' data:        : images locales + data URI (avatars SVG)
 * - connect-src 'self'          : fetch() uniquement vers l'API locale
 * - object-src 'none'           : interdit Flash/plugins
 * - frame-ancestors 'none'      : interdit le clickjacking par iframe
 * - base-uri 'self'             : empêche l'injection de <base>
 * - form-action 'self'          : les formulaires ne postent que localement
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

/** Injecte les en-têtes de sécurité sur toute réponse. */
function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy',    CSP);
  res.setHeader('X-Content-Type-Options',     'nosniff');
  res.setHeader('X-Frame-Options',            'DENY');
  res.setHeader('Referrer-Policy',            'no-referrer');
  res.setHeader('Permissions-Policy',         'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection',           '0');  // désactivé : CSP est la bonne défense
  // HSTS : uniquement si HTTPS. En HTTP local on l'omet pour ne pas casser les tests.
  if (cfg.HTTPS) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // Empêche le cache des réponses sensibles
  if (!res.getHeader('Cache-Control')) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

/* ================================================================
   2. RATE-LIMIT SUR /api/auth/login (défense brute-force)
   ================================================================ */

/**
 * Compteur en mémoire par IP. Fenêtre glissante de WINDOW_MS.
 * Pas de Redis nécessaire pour un MVP local.
 * À remplacer par un store Redis/DB en production.
 *
 * Seuils :
 *   - 10 tentatives par fenêtre de 15 min → 429
 *   - Fenêtre partiellement glissante (bucket simple, assez pour le TP)
 */
const RATE_LIMIT = {
  MAX:       10,
  WINDOW_MS: 15 * 60 * 1000
};
const rateBuckets = new Map(); // ip -> { count, windowStart }

function getClientIp(req) {
  // En production derrière un reverse-proxy, lire X-Forwarded-For en faisant confiance au proxy.
  // Ici (dev local) on prend l'adresse TCP directe.
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Vérifie et incrémente le compteur de tentatives de connexion.
 * Renvoie true si la requête est autorisée, false si limitée.
 */
function checkRateLimit(ip) {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.windowStart > RATE_LIMIT.WINDOW_MS) {
    bucket = { count: 0, windowStart: now };
    rateBuckets.set(ip, bucket);
  }
  bucket.count++;
  return bucket.count <= RATE_LIMIT.MAX;
}

/** Libère le compteur après une authentification réussie (pas de pénalité). */
function resetRateLimit(ip) {
  rateBuckets.delete(ip);
}

// Nettoyage périodique des buckets expirés (toutes les 15 min).
setInterval(() => {
  const cutoff = Date.now() - RATE_LIMIT.WINDOW_MS;
  for (const [ip, bucket] of rateBuckets) {
    if (bucket.windowStart < cutoff) rateBuckets.delete(ip);
  }
}, RATE_LIMIT.WINDOW_MS).unref();

/* ================================================================
   3. LOG D'AUDIT STRUCTURÉ
   ================================================================ */

const LOG_FILE = process.env.AUDIT_LOG || null; // ex: AUDIT_LOG=data/audit.log

/**
 * Journalise un événement de sécurité.
 * Format JSON-Lines : une ligne par événement, ingérable par un SIEM.
 *
 * @param {'ACCESS_DENIED'|'LOGIN_OK'|'LOGIN_FAIL'|'BRUTE_FORCE'
 *         |'ROLE_CHANGE'|'STATUS_CHANGE'|'UPLOAD_REJECTED'} type
 * @param {object} detail - données contextuelles
 */
function auditLog(type, detail = {}) {
  const entry = {
    ts:   new Date().toISOString(),
    type,
    ...detail
  };
  const line = JSON.stringify(entry);
  // Sortie console (toujours, pour le TP)
  console.log('[AUDIT]', line);
  // Sortie fichier (optionnelle, activée via AUDIT_LOG env var)
  if (LOG_FILE) {
    try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch {}
  }
}

/* ================================================================
   4. PROTECTION PATH TRAVERSAL SUR LES PIÈCES JOINTES
   ================================================================ */

/**
 * Vérifie qu'un chemin de fichier est bien contenu dans UPLOAD_DIR
 * et qu'il n'est pas exécutable (extension bloquée).
 * Lève une erreur si la vérification échoue.
 */
const BLOCKED_EXTENSIONS = new Set([
  '.js', '.ts', '.mjs', '.cjs', '.php', '.py', '.rb', '.sh', '.bat',
  '.cmd', '.ps1', '.exe', '.dll', '.so', '.jar', '.war', '.html', '.htm',
  '.svg', '.xml', '.xsl'
]);

function safeUploadPath(filename) {
  // 1. Nettoyer le nom : on ne garde que le basename, sans composantes de chemin.
  const base = path.basename(filename).replace(/\.\./g, '');
  if (!base || base === '.') throw new Error('Nom de fichier invalide.');

  // 2. Vérifier l'extension.
  const ext = path.extname(base).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new Error(`Extension "${ext}" refusée pour les pièces jointes.`);
  }

  // 3. Construire le chemin complet et vérifier qu'il reste dans UPLOAD_DIR.
  const full = path.resolve(cfg.UPLOAD_DIR, base);
  if (!full.startsWith(path.resolve(cfg.UPLOAD_DIR))) {
    throw new Error('Tentative de path traversal détectée.');
  }
  return full;
}

/* ================================================================
   5. WHITELIST STRICTE POUR PATCH /api/users (anti mass-assignment)
   ================================================================ */

/**
 * Champs autorisés par rôle pour PATCH /api/users/:id.
 * Tout champ absent de cette liste est silencieusement ignoré
 * (jamais propagé vers la DB).
 */
const PATCH_USER_WHITELIST = new Set([
  'full_name', 'department', 'role', 'is_active', 'tempPassword'
]);

/**
 * Filtre un objet de patch entrant et ne retient que les champs de la whitelist.
 * Renvoie l'objet filtré. Si aucun champ valide n'est présent, renvoie {}.
 */
function sanitizePatchUser(body) {
  if (!body || typeof body !== 'object') return {};
  const out = {};
  for (const key of PATCH_USER_WHITELIST) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      out[key] = body[key];
    }
  }
  // Défense explicite : interdire l'injection directe du hash
  delete out.password_hash;
  delete out.id;
  delete out.created_at;
  return out;
}

/* ================================================================
   6. HARDENING DU COOKIE DE SESSION
   ================================================================ */

/**
 * Génère l'en-tête Set-Cookie durci.
 * - HttpOnly  : inaccessible au JS du navigateur (défense XSS → vol de session)
 * - SameSite=Strict : bloque les requêtes cross-site (défense CSRF stricte)
 * - Secure    : uniquement sur HTTPS (désactivé en HTTP local pour le TP)
 * - Path=/    : portée globale
 * - Max-Age   : expiration explicite
 */
const { SESSION_COOKIE, SESSION_TTL_MS } = require('./config');

function sessionCookieHeaderSecure(token) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (cfg.HTTPS) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookieHeaderSecure() {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (cfg.HTTPS) parts.push('Secure');
  return parts.join('; ');
}

/* ================================================================
   7. CORS — POLITIQUE RESTRICTIVE DOCUMENTÉE
   ================================================================ */

/**
 * Pour ce MVP (SPA servie depuis la même origine), CORS n'est pas
 * nécessaire : toutes les requêtes fetch() sont same-origin.
 * On refuse explicitement les requêtes cross-origin non attendues
 * en ne renvoyant jamais Access-Control-Allow-Origin à un tiers.
 *
 * À activer si un frontend tiers (ex. app mobile) doit consommer l'API :
 *   ALLOWED_ORIGINS=https://app.exemple.fr
 */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return; // requête same-origin ou non-navigateur
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin',      origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods',     'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers',     'Content-Type');
    res.setHeader('Vary',                             'Origin');
  }
  // Pré-vol CORS
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true; // signal "requête traitée"
  }
}

/* ================================================================
   EXPORTS
   ================================================================ */
module.exports = {
  applySecurityHeaders,
  checkRateLimit,
  resetRateLimit,
  getClientIp,
  auditLog,
  safeUploadPath,
  sanitizePatchUser,
  sessionCookieHeaderSecure,
  clearSessionCookieHeaderSecure,
  applyCors,
  RATE_LIMIT
};
