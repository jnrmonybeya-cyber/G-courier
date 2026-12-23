'use strict';
const http = require('node:http');
const fs   = require('node:fs');
const path = require('node:path');
const cfg  = require('./config');
const api  = require('./api');
const { applySecurityHeaders, applyCors } = require('./security');
require('./db'); // initialisation + seed démo

const PUBLIC_DIR = path.join(cfg.ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.ico':  'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';

  // Défense path traversal : normaliser et vérifier le préfixe.
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(path.resolve(PUBLIC_DIR) + path.sep) &&
      file !== path.resolve(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return true;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;

  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  res.end(fs.readFileSync(file));
  return true;
}

const server = http.createServer(async (req, res) => {
  // 1. En-têtes de sécurité sur TOUTES les réponses (CSP, XCTO, XFO, RP…)
  applySecurityHeaders(res);

  // 2. CORS (same-origin uniquement sauf ALLOWED_ORIGINS configuré)
  if (applyCors(req, res)) return; // pré-vol OPTIONS traité

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // 3. API REST
  if (url.pathname.startsWith('/api/')) {
    try {
      const handled = await api.dispatch(req, res, url);
      if (!handled) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{"error":"Endpoint inconnu."}');
      }
    } catch (err) {
      // Message générique côté client, détail uniquement dans les logs serveur.
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end('{"error":"Erreur serveur inattendue."}');
      }
      console.error('[ERREUR]', err.message, err.stack);
    }
    return;
  }

  // 4. Fichiers statiques (SPA + assets)
  if (req.method !== 'GET' || serveStatic(req, res, url.pathname)) return;

  // 5. Toute autre route GET → shell SPA (le routeur client gère le 403/404)
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html')));
});

server.listen(cfg.PORT, () => {
  console.log(`\nG-Courrier -> http://localhost:${cfg.PORT}`);
  console.log('Comptes demo : chef@courrier.local / Chef@2026  |  operateur@courrier.local / Saisie@2026');
  if (!process.env.SESSION_SECRET) {
    console.warn('[SECURITE] SESSION_SECRET non défini : secret auto-généré (OK pour dev, NON pour prod).');
  }
});
