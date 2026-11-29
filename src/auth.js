'use strict';
/**
 * Sysrest - Autenticación (JWT + bcryptjs)
 */
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

const SECRET = process.env.SYSREST_SECRET || 'sysrest-agdala-ezequiel-hernandes-2026';
const TOKEN_TTL = '12h';

function signUser(user) {
  return jwt.sign(
    { id: user.id, username: user.username, name: user.name, role: user.role },
    SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

function hashPassword(pass) {
  return bcrypt.hashSync(String(pass), 10);
}

function verifyPassword(pass, hash) {
  try {
    return bcrypt.compareSync(String(pass), hash);
  } catch {
    return false;
  }
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  let token = header.startsWith('Bearer ') ? header.slice(7) : null;
  // Ventanas nuevas (imprimir recibo / exportar CSV) no pueden enviar cabeceras.
  if (!token && req.query && req.query.token) token = String(req.query.token);
  if (!token) return res.status(401).json({ error: 'No autenticado' });
  try {
    const payload = jwt.verify(token, SECRET);
    const user = db
      .prepare('SELECT id, username, name, role, active FROM users WHERE id = ?')
      .get(payload.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Usuario inactivo' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Sesión expirada' });
  }
}

function adminOnly(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Solo el administrador puede realizar esta acción' });
  }
  next();
}

module.exports = { signUser, hashPassword, verifyPassword, authRequired, adminOnly, SECRET };
