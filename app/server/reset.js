'use strict';
// Réinitialise les données : supprime la base SQLite, le secret de session
// et les pièces jointes ; le seed de démonstration repartira au démarrage suivant.
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');

for (const f of [cfg.DB_FILE, `${cfg.DB_FILE}-wal`, `${cfg.DB_FILE}-shm`, cfg.SECRET_FILE]) {
  try { fs.rmSync(f, { force: true }); } catch {}
}
let cleared = 0;
for (const name of fs.readdirSync(cfg.UPLOAD_DIR)) {
  fs.rmSync(path.join(cfg.UPLOAD_DIR, name), { force: true }); cleared++;
}
console.log(`Données réinitialisées (${cleared} pièce(s) jointe(s) supprimée(s)). Relancez « npm start ».`);
