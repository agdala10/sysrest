'use strict';
/**
 * Sysrest - Rutas de autenticación y usuarios
 */
const express = require('express');
const { db } = require('../db');
const { signUser, hashPassword, verifyPassword, authRequired, adminOnly } = require('../auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Usuario y contraseña son obligatorios' });
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  if (!user.active) return res.status(403).json({ error: 'Usuario inactivo, contacte al administrador' });
  const token = signUser(user);
  res.json({
    token,
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
  });
});

router.get('/me', authRequired, (req, res) => res.json({ user: req.user }));

router.post('/change-password', authRequired, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 4)
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 4 caracteres' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(currentPassword, user.password_hash))
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user.id);
  res.json({ ok: true, message: 'Contraseña actualizada' });
});

// --- Gestión de meseros (solo admin) ---
router.get('/users', authRequired, adminOnly, (_req, res) => {
  const users = db
    .prepare('SELECT id, username, name, role, active, created_at FROM users ORDER BY name')
    .all();
  res.json({ users });
});

router.post('/users', authRequired, adminOnly, (req, res) => {
  const { username, name, password, role } = req.body || {};
  if (!username || !name || !password)
    return res.status(400).json({ error: 'Nombre de usuario, nombre y contraseña son obligatorios' });
  const uname = String(username).trim();
  if (uname.length < 3) return res.status(400).json({ error: 'El usuario debe tener al menos 3 caracteres' });
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (exists) return res.status(400).json({ error: 'Ese nombre de usuario ya existe' });
  const info = db
    .prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
    .run(uname, String(name).trim(), hashPassword(password), role === 'admin' ? 'admin' : 'waiter');
  res.json({ ok: true, id: Number(info.lastInsertRowid), message: 'Usuario creado' });
});

router.put('/users/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { name, password, active, role } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(name).trim(), id);
  if (role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role === 'admin' ? 'admin' : 'waiter', id);
  if (active !== undefined) db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  if (password) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  res.json({ ok: true, message: 'Usuario actualizado' });
});

router.delete('/users/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'No puede eliminar su propio usuario' });
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Usuario eliminado' });
});

module.exports = router;
