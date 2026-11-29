'use strict';
/**
 * Sysrest - Servidor principal
 * Sistema de restaurante: Caja (POS), Meseros (web), Cocina (web), Ajustes y Reportes
 * Desarrollado por Agdala Ezequiel Hernandes - power by 2026
 */
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');

const { db, DB_PATH } = require('./src/db');
const authRoutes = require('./src/routes/auth');
const menuRoutes = require('./src/routes/menu');
const { router: orderRoutes } = require('./src/routes/orders');
const settingsRoutes = require('./src/routes/settings');
const reportsRoutes = require('./src/routes/reports');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Registro simple de auditoría
app.use((req, _res, next) => {
  if (req.path.startsWith('/api') && req.method !== 'GET') {
    try {
      db.prepare(
        "INSERT INTO audit_log (user_id, action, details) VALUES (NULL, ?, ?)"
      ).run(req.method + ' ' + req.path, JSON.stringify(req.body || {}).slice(0, 300));
    } catch {
      /* auditoría no crítica */
    }
  }
  next();
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// API
app.use('/api/auth', authRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/reports', reportsRoutes);

app.get('/api/health', (_req, res) => {
  const count = db.prepare('SELECT COUNT(*) AS c FROM menu_items').get().c;
  res.json({ ok: true, app: 'Sysrest', version: '1.0.0', menu_items: count, time: new Date().toISOString() });
});

// Páginas
const pages = {
  '/': 'caja.html',
  '/caja': 'caja.html',
  '/mesero': 'mesero.html',
  '/cocina': 'cocina.html',
  '/ajustes': 'ajustes.html',
};
for (const [route, file] of Object.entries(pages)) {
  app.get(route, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file)));
}

app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

app.use((err, _req, res, _next) => {
  console.error('[Sysrest]', err);
  res.status(err.status || 500).json({ error: err.message || 'Error interno del servidor' });
});

const server = app.listen(PORT, HOST, () => {
  console.log('──────────────────────────────────────────────');
  console.log('  Sysrest 1.0.0  •  power by 2026');
  console.log('  Agdala Ezequiel Hernandes');
  console.log('  agdala.sv@gmail.com');
  console.log(`  Caja:     http://localhost:${PORT}/`);
  console.log(`  Mesero:   http://localhost:${PORT}/mesero`);
  console.log(`  Cocina:   http://localhost:${PORT}/cocina`);
  console.log(`  Ajustes:  http://localhost:${PORT}/ajustes`);
  console.log(`  BD: ${DB_PATH}`);
  console.log('──────────────────────────────────────────────');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error('');
    console.error(`⛔ El puerto ${PORT} ya está ocupado.`);
    console.error(`   Si Sysrest ya está abierto, use: http://localhost:${PORT}`);
    console.error(`   Para reiniciarlo:  ./start.sh --restart`);
    console.error(`   Para usar otro puerto:  PORT=3001 ./start.sh`);
    console.error('');
    process.exit(1);
  }
  console.error('[Sysrest] Error al iniciar el servidor:', err.message);
  process.exit(1);
});
