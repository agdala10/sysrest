'use strict';
/**
 * Sysrest - Rutas de menú (categorías, platos, grupos de opciones, mesas)
 */
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const multer = require('multer');
const { db } = require('../db');
const { authRequired, adminOnly } = require('../auth');
const { UPLOAD_DIR } = require('../backup');

const router = express.Router();

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    const base = 'img-' + Date.now() + '-' + Math.round(Math.random() * 1e6) + ext;
    cb(null, base);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Solo se permiten imágenes (png, jpg, gif, webp)'));
  },
});

// ---------- Categorías ----------
router.get('/categories', authRequired, (_req, res) => {
  const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order, name').all();
  res.json({ categories: rows });
});

router.post('/categories', authRequired, adminOnly, (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre de la categoría es obligatorio' });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM categories').get().m;
  const info = db.prepare('INSERT INTO categories (name, sort_order) VALUES (?,?)').run(String(name).trim(), max + 1);
  res.json({ ok: true, id: Number(info.lastInsertRowid), message: 'Categoría creada' });
});

router.put('/categories/:id', authRequired, adminOnly, (req, res) => {
  const { name, active, sort_order } = req.body || {};
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id));
  if (!cat) return res.status(404).json({ error: 'Categoría no encontrada' });
  if (name) db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(String(name).trim(), cat.id);
  if (active !== undefined) db.prepare('UPDATE categories SET active = ? WHERE id = ?').run(active ? 1 : 0, cat.id);
  if (sort_order !== undefined) db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').run(Number(sort_order), cat.id);
  res.json({ ok: true, message: 'Categoría actualizada' });
});

router.delete('/categories/:id', authRequired, adminOnly, (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true, message: 'Categoría eliminada' });
});

// ---------- Platos ----------
router.get('/items', authRequired, (req, res) => {
  const onlyActive = req.query.active === '1';
  const items = db
    .prepare(
      `SELECT mi.*, c.name AS category_name FROM menu_items mi
       LEFT JOIN categories c ON c.id = mi.category_id
       ${onlyActive ? "WHERE mi.active = 1 AND (c.active = 1 OR c.id IS NULL)" : ''}
       ORDER BY c.sort_order, mi.sort_order, mi.name`
    )
    .all();
  const groups = db.prepare('SELECT * FROM option_groups ORDER BY sort_order, name').all();
  const choices = db.prepare('SELECT * FROM option_choices ORDER BY id').all();
  const links = db.prepare('SELECT * FROM item_option_groups').all();
  const byGroup = {};
  for (const c of choices) (byGroup[c.group_id] ||= []).push(c);
  const byItem = {};
  for (const l of links) {
    const g = groups.find((x) => x.id === l.group_id);
    if (!g) continue;
    (byItem[l.item_id] ||= []).push({ ...g, choices: byGroup[g.id] || [] });
  }
  res.json({ items: items.map((i) => ({ ...i, option_groups: byItem[i.id] || [] })) });
});

router.post('/items', authRequired, adminOnly, (req, res) => {
  const { name, description, price, category_id, image_path, active } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre del plato es obligatorio' });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM menu_items').get().m;
  const info = db
    .prepare(
      'INSERT INTO menu_items (category_id, name, description, price, image_path, active, sort_order) VALUES (?,?,?,?,?,?,?)'
    )
    .run(
      category_id || null,
      String(name).trim(),
      description || null,
      Number(price || 0),
      image_path || null,
      active === false ? 0 : 1,
      max + 1
    );
  res.json({ ok: true, id: Number(info.lastInsertRowid), message: 'Plato creado' });
});

router.put('/items/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Plato no encontrado' });
  const { name, description, price, category_id, image_path, active, sort_order } = req.body || {};
  if (name) db.prepare('UPDATE menu_items SET name = ? WHERE id = ?').run(String(name).trim(), id);
  if (description !== undefined) db.prepare('UPDATE menu_items SET description = ? WHERE id = ?').run(description, id);
  if (price !== undefined) db.prepare('UPDATE menu_items SET price = ? WHERE id = ?').run(Number(price || 0), id);
  if (category_id !== undefined) db.prepare('UPDATE menu_items SET category_id = ? WHERE id = ?').run(category_id || null, id);
  if (image_path !== undefined) db.prepare('UPDATE menu_items SET image_path = ? WHERE id = ?').run(image_path || null, id);
  if (active !== undefined) db.prepare('UPDATE menu_items SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  if (sort_order !== undefined) db.prepare('UPDATE menu_items SET sort_order = ? WHERE id = ?').run(Number(sort_order), id);
  res.json({ ok: true, message: 'Plato actualizado' });
});

router.delete('/items/:id', authRequired, adminOnly, (req, res) => {
  db.prepare('DELETE FROM menu_items WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true, message: 'Plato eliminado' });
});

router.post('/items/upload', authRequired, adminOnly, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
    res.json({ ok: true, path: `/uploads/${req.file.filename}`, url: req.file.filename });
  });
});

// ---------- Grupos de opciones ----------
router.post('/option-groups', authRequired, adminOnly, (req, res) => {
  const { name, required, multi_select, max_select, item_ids } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });
  const info = db
    .prepare('INSERT INTO option_groups (name, required, multi_select, max_select) VALUES (?,?,?,?)')
    .run(
      String(name).trim(),
      required ? 1 : 0,
      multi_select ? 1 : 0,
      Number(max_select || (multi_select ? 3 : 1))
    );
  const gid = Number(info.lastInsertRowid);
  if (Array.isArray(item_ids) && item_ids.length) {
    const st = db.prepare('INSERT OR IGNORE INTO item_option_groups (item_id, group_id) VALUES (?,?)');
    for (const iid of item_ids) st.run(Number(iid), gid);
  }
  res.json({ ok: true, id: gid, message: 'Grupo de opciones creado' });
});

router.post('/option-groups/:id/choices', authRequired, adminOnly, (req, res) => {
  const gid = Number(req.params.id);
  const { name, price_delta } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre de la opción es obligatorio' });
  const info = db
    .prepare('INSERT INTO option_choices (group_id, name, price_delta) VALUES (?,?,?)')
    .run(gid, String(name).trim(), Number(price_delta || 0));
  res.json({ ok: true, id: Number(info.lastInsertRowid), message: 'Opción agregada' });
});

router.delete('/option-choices/:id', authRequired, adminOnly, (req, res) => {
  db.prepare('DELETE FROM option_choices WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true, message: 'Opción eliminada' });
});

router.put('/option-choices/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { name, price_delta, active } = req.body || {};
  if (name) db.prepare('UPDATE option_choices SET name = ? WHERE id = ?').run(String(name).trim(), id);
  if (price_delta !== undefined)
    db.prepare('UPDATE option_choices SET price_delta = ? WHERE id = ?').run(Number(price_delta || 0), id);
  if (active !== undefined) db.prepare('UPDATE option_choices SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  res.json({ ok: true, message: 'Opción actualizada' });
});

router.put('/option-groups/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { name, required, multi_select, max_select } = req.body || {};
  if (name) db.prepare('UPDATE option_groups SET name = ? WHERE id = ?').run(String(name).trim(), id);
  if (required !== undefined) db.prepare('UPDATE option_groups SET required = ? WHERE id = ?').run(required ? 1 : 0, id);
  if (multi_select !== undefined)
    db.prepare('UPDATE option_groups SET multi_select = ? WHERE id = ?').run(multi_select ? 1 : 0, id);
  if (max_select !== undefined)
    db.prepare('UPDATE option_groups SET max_select = ? WHERE id = ?').run(Number(max_select || 1), id);
  res.json({ ok: true, message: 'Grupo actualizado' });
});

router.delete('/option-groups/:id', authRequired, adminOnly, (req, res) => {
  db.prepare('DELETE FROM option_groups WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true, message: 'Grupo eliminado' });
});

router.put('/items/:id/option-groups', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { group_ids } = req.body || {};
  db.prepare('DELETE FROM item_option_groups WHERE item_id = ?').run(id);
  if (Array.isArray(group_ids)) {
    const st = db.prepare('INSERT OR IGNORE INTO item_option_groups (item_id, group_id) VALUES (?,?)');
    for (const g of group_ids) st.run(id, Number(g));
  }
  res.json({ ok: true, message: 'Opciones del plato actualizadas' });
});

// ---------- Mesas ----------
router.get('/tables', authRequired, (_req, res) => {
  const tables = db.prepare('SELECT * FROM dining_tables ORDER BY sort_order, name').all();
  res.json({ tables });
});

router.post('/tables', authRequired, adminOnly, (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre de la mesa es obligatorio' });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM dining_tables').get().m;
  const info = db.prepare('INSERT INTO dining_tables (name, sort_order) VALUES (?,?)').run(String(name).trim(), max + 1);
  res.json({ ok: true, id: Number(info.lastInsertRowid), message: 'Mesa creada' });
});

router.put('/tables/:id', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { name, active } = req.body || {};
  if (name) db.prepare('UPDATE dining_tables SET name = ? WHERE id = ?').run(String(name).trim(), id);
  if (active !== undefined) db.prepare('UPDATE dining_tables SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  res.json({ ok: true, message: 'Mesa actualizada' });
});

router.delete('/tables/:id', authRequired, adminOnly, (req, res) => {
  db.prepare('DELETE FROM dining_tables WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true, message: 'Mesa eliminada' });
});

module.exports = router;
