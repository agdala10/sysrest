'use strict';
/**
 * Sysrest - Base de datos (SQLite nativo de Node >= 22)
 * Agdala Ezequiel Hernandes - power by 2026
 */
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.SYSREST_DB || path.join(DATA_DIR, 'sysrest.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'waiter',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  price REAL NOT NULL DEFAULT 0,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS option_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 0,
  multi_select INTEGER NOT NULL DEFAULT 0,
  max_select INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS option_choices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price_delta REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS item_option_groups (
  item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, group_id)
);

CREATE TABLE IF NOT EXISTS dining_tables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  waiter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  table_id INTEGER REFERENCES dining_tables(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  order_type TEXT NOT NULL DEFAULT 'mesa',
  subtotal REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  tip REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  payment_method TEXT,
  amount_tendered REAL,
  amount_change REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  unit_price REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS order_item_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  choice_name TEXT NOT NULL,
  price_delta REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  amount REAL NOT NULL,
  reference TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  emailed_to TEXT,
  email_status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
`;

db.exec(SCHEMA);

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

const DEFAULT_SETTINGS = {
  restaurant_name: 'Sysrest Restaurant',
  restaurant_phone: '(000) 0000-0000',
  restaurant_address: 'Dirección del restaurante',
  tax_rate: 13,
  tip_rate: 10,
  currency: '$',
  currency_code: 'USD',
  receipt_footer: '¡Gracias por su visita!',
  receipt_size: '80mm',
  qr_enabled: true,
  smtp_host: '',
  smtp_port: 587,
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  notify_url: '',
};

function seedSettings() {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM settings').get();
  if (existing.c === 0) {
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) setSetting(k, v);
  } else {
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      if (getSetting(k, undefined) === undefined) setSetting(k, v);
    }
  }
}

function seedBase() {
  const u = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (u.c === 0) {
    db.prepare(
      'INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)'
    ).run('admin', 'Administrador', bcrypt.hashSync('admin123', 10), 'admin');
  }

  const c = db.prepare('SELECT COUNT(*) AS c FROM categories').get();
  if (c.c === 0) {
    const insCat = db.prepare('INSERT INTO categories (name, sort_order) VALUES (?,?)');
    const cats = ['Pupusas', 'Comidas', 'Bebidas', 'Postres'];
    const ids = cats.map((n, i) => insCat.run(n, i).lastInsertRowid);

    const insItem = db.prepare(
      'INSERT INTO menu_items (category_id, name, description, price, sort_order) VALUES (?,?,?,?,?)'
    );
    const insGroup = db.prepare(
      'INSERT INTO option_groups (name, required, multi_select, max_select, sort_order) VALUES (?,?,?,?,?)'
    );
    const insChoice = db.prepare(
      'INSERT INTO option_choices (group_id, name, price_delta) VALUES (?,?,?)'
    );
    const insLink = db.prepare(
      'INSERT INTO item_option_groups (item_id, group_id) VALUES (?,?)'
    );

    const pupusaGroup = insGroup.run('Relleno', 1, 0, 1, 0).lastInsertRowid;
    const fillings = [
      ['Frijol con queso', 0],
      ['Queso con loroco', 0],
      ['Revueltas (frijol + queso)', 0.5],
      ['Chicharrón con queso', 0.75],
      ['Ayote con queso', 0.5],
    ];
    for (const [n, d] of fillings) insChoice.run(pupusaGroup, n, d);

    const pupusaId = insItem.run(ids[0], 'Pupusas', 'Elija su relleno favorito', 1, 0).lastInsertRowid;
    insLink.run(pupusaId, pupusaGroup);

    const tamalGroup = insGroup.run('Relleno de tamal', 1, 0, 1, 1).lastInsertRowid;
    for (const n of ['Pollo', 'Cerdo', 'Maíz dulce']) insChoice.run(tamalGroup, n, 0);

    insItem.run(ids[1], 'Casado de pollo', 'Pollo, arroz, frijoles, ensalada y tortillas', 7.5, 0);
    insItem.run(ids[1], 'Casado de carne', 'Carne, arroz, frijoles, ensalada y tortillas', 8.25, 1);
    const tamalId = insItem.run(ids[1], 'Tamal', 'Tamal artesanal', 1.75, 2).lastInsertRowid;
    insLink.run(tamalId, tamalGroup);

    insItem.run(ids[2], 'Café', 'Café caliente', 0.75, 0);
    insItem.run(ids[2], 'Jugo de mango', 'Jugo natural de mango', 1.5, 1);
    insItem.run(ids[2], 'Refresco', 'Refresco de máquina', 1, 2);

    insItem.run(ids[3], 'Flan', 'Flan de caramelo', 1.5, 0);
    insItem.run(ids[3], 'Helado', 'Helado de la casa', 1, 1);
  }

  const t = db.prepare('SELECT COUNT(*) AS c FROM dining_tables').get();
  if (t.c === 0) {
    const ins = db.prepare('INSERT INTO dining_tables (name, sort_order) VALUES (?,?)');
    for (let i = 1; i <= 10; i++) ins.run(`Mesa ${i}`, i);
  }
}

seedSettings();
seedBase();

function allSettings() {
  const out = { ...DEFAULT_SETTINGS };
  const rows = db.prepare('SELECT key, value FROM settings').all();
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      out[r.key] = r.value;
    }
  }
  return out;
}

module.exports = { db, DB_PATH, DATA_DIR, getSetting, setSetting, allSettings, DEFAULT_SETTINGS };
