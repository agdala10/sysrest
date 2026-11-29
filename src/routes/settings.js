'use strict';
/**
 * Sysrest - Rutas de ajustes (settings), respaldo y restauración
 */
const express = require('express');
const { db, allSettings, setSetting, getSetting } = require('../db');
const { authRequired, adminOnly } = require('../auth');
const { listBackups, createBackup, restoreBackup, deleteBackup } = require('../backup');

const router = express.Router();

router.get('/', authRequired, (_req, res) => {
  const s = allSettings();
  // No exponer credenciales SMTP completas al navegador
  res.json({
    settings: {
      ...s,
      smtp_pass: s.smtp_pass ? '••••••••' : '',
      smtp_pass_set: Boolean(s.smtp_pass),
    },
  });
});

router.put('/', authRequired, adminOnly, (req, res) => {
  const body = req.body || {};
  const allowed = [
    'restaurant_name', 'restaurant_phone', 'restaurant_address', 'tax_rate', 'tip_rate',
    'currency', 'currency_code', 'receipt_footer', 'receipt_size', 'qr_enabled',
    'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'notify_url',
  ];
  for (const key of allowed) {
    if (!(key in body)) continue;
    let value = body[key];
    if (key === 'tax_rate' || key === 'tip_rate') value = Math.max(0, Number(value || 0));
    if (key === 'smtp_port') value = Number(value || 587);
    if (key === 'qr_enabled') value = Boolean(value);
    if (key === 'smtp_pass' && value === '••••••••') continue;
    setSetting(key, value);
  }
  db.prepare(
    "INSERT INTO audit_log (user_id, action, details) VALUES (?, 'settings_update', ?)"
  ).run(req.user.id, JSON.stringify(body).slice(0, 500));
  res.json({ ok: true, message: 'Ajustes guardados', settings: allSettings() });
});

// ---------- Respaldo / restauración ----------
router.get('/backups', authRequired, adminOnly, (_req, res) => {
  res.json({ backups: listBackups() });
});

router.post('/backups', authRequired, adminOnly, (_req, res) => {
  try {
    const r = createBackup();
    res.json({ ok: true, message: `Respaldo creado: ${r.name}`, backup: r });
  } catch (e) {
    res.status(500).json({ error: 'Error al crear respaldo: ' + e.message });
  }
});

router.post('/backups/restore', authRequired, adminOnly, (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Nombre de archivo requerido' });
  try {
    const r = restoreBackup(name);
    if (!r.ok) return res.status(400).json(r);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: 'Error al restaurar: ' + e.message });
  }
});

router.delete('/backups/:name', authRequired, adminOnly, (req, res) => {
  const r = deleteBackup(req.params.name);
  res.status(r.ok ? 200 : 400).json(r);
});

// ---------- Cambio de contraseña del admin (desde ajustes) ----------
router.post('/admin-password', authRequired, adminOnly, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 4)
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 4 caracteres' });
  const bcrypt = require('bcryptjs');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(currentPassword), user.password_hash))
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(newPassword), 10), req.user.id);
  res.json({ ok: true, message: 'Contraseña de administrador actualizada' });
});

module.exports = router;
