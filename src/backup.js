'use strict';
/**
 * Sysrest - Backup y Restore (SQLite + archivos subidos)
 */
const fs = require('node:fs');
const path = require('node:path');
const { db, DB_PATH } = require('./db');

const ROOT = path.join(__dirname, '..');
const BACKUP_DIR = path.join(ROOT, 'backups');
const UPLOAD_DIR = path.join(ROOT, 'uploads');

fs.mkdirSync(BACKUP_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db') || f.endsWith('.zip'))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, size: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function createBackup() {
  const name = `sysrest-backup-${stamp()}.db`;
  const dest = path.join(BACKUP_DIR, name);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  // Copia de imágenes subidas
  const imgDest = path.join(BACKUP_DIR, `imagenes-${stamp()}`);
  if (fs.existsSync(UPLOAD_DIR)) {
    fs.cpSync(UPLOAD_DIR, imgDest, { recursive: true });
  }
  return { ok: true, name, path: dest, images: imgDest };
}

function restoreBackup(fileName) {
  const safe = path.basename(fileName);
  const src = path.join(BACKUP_DIR, safe);
  if (!fs.existsSync(src)) return { ok: false, error: 'Archivo de respaldo no encontrado' };

  // Guardar copia de seguridad del estado actual antes de restaurar
  const pre = `sysrest-pre-restore-${stamp()}.db`;
  try {
    db.exec(`VACUUM INTO '${path.join(BACKUP_DIR, pre).replace(/'/g, "''")}'`);
  } catch {
    /* ignorar */
  }

  const tmp = path.join(BACKUP_DIR, `tmp-${Date.now()}.db`);
  fs.copyFileSync(src, tmp);

  // Cerrar conexiones WAL y reemplazar
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    /* ignorar */
  }
  db.close();
  fs.copyFileSync(tmp, DB_PATH);
  for (const suffix of ['-wal', '-shm']) {
    const f = DB_PATH + suffix;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  fs.unlinkSync(tmp);
  return { ok: true, message: 'Restauración completada. Reinicie el servidor para aplicar todos los cambios.', preRestore: pre };
}

function deleteBackup(fileName) {
  const safe = path.basename(fileName);
  const p = path.join(BACKUP_DIR, safe);
  if (!fs.existsSync(p)) return { ok: false, error: 'No existe' };
  fs.unlinkSync(p);
  return { ok: true };
}

module.exports = { listBackups, createBackup, restoreBackup, deleteBackup, BACKUP_DIR, UPLOAD_DIR };
