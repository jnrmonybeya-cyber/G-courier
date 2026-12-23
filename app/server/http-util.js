'use strict';
const { MAX_BODY_BYTES } = require('./config');

function json(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Corps de requête trop volumineux (pièce jointe > 15 Mo).'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new HttpError(400, 'JSON invalide.'); }
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function fail(res, err) {
  const status = err instanceof HttpError ? err.status : 500;
  json(res, status, { error: err.message || 'Erreur interne.' });
}

module.exports = { json, readJson, readBody, HttpError, fail };
