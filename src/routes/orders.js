'use strict';
/**
 * Sysrest - Rutas de órdenes (mesero, cocina, caja) + eventos en vivo (SSE)
 */
const express = require('express');
const { db, getSetting, allSettings } = require('../db');
const { authRequired, adminOnly } = require('../auth');
const { buildReceipt, renderReceiptHtml } = require('../receipt');
const { sendReceiptEmail } = require('../mailer');

const router = express.Router();

// ---------- Bus de eventos en vivo ----------
const clients = new Set();

function broadcast(event, data, filter = () => true) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) {
    try {
      if (filter(c)) c.res.write(payload);
    } catch {
      clients.delete(c);
    }
  }
}

router.get('/events', authRequired, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, at: new Date().toISOString() })}\n\n`);
  const client = { res, user: req.user };
  clients.add(client);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* ignore */
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(client);
  });
});

// ---------- Helpers ----------
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function nextCode() {
  const row = db.prepare("SELECT code FROM orders WHERE code LIKE 'ORD-%' ORDER BY id DESC LIMIT 1").get();
  const last = row ? parseInt(row.code.split('-')[1], 10) || 0 : 0;
  return `ORD-${String(last + 1).padStart(4, '0')}`;
}

function loadOrder(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return null;
  const waiter = order.waiter_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(order.waiter_id) : null;
  const table = order.table_id ? db.prepare('SELECT name FROM dining_tables WHERE id = ?').get(order.table_id) : null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  for (const it of items) {
    it.options = db
      .prepare('SELECT choice_name, price_delta FROM order_item_options WHERE order_item_id = ?')
      .all(it.id);
  }
  return { ...order, waiter_name: waiter?.name || 'Caja', table_name: table?.name || 'Para llevar', items };
}

// ---------- Crear orden (mesero o caja) ----------
router.post('/', authRequired, (req, res) => {
  const { table_id, order_type, notes, items } = req.body || {};
  if (!Array.isArray(items) || items.length === 0)
    return res.status(400).json({ error: 'La orden debe tener al menos un plato' });

  const settings = allSettings();
  const taxRate = Number(settings.tax_rate || 0) / 100;
  const tipRate = Number(settings.tip_rate || 0) / 100;

  const code = nextCode();
  let subtotal = 0;
  const prepared = [];

  for (const raw of items) {
    const menuItem = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(Number(raw.item_id));
    if (!menuItem) continue;
    const qty = Math.max(1, Number(raw.quantity || 1));
    const opts = Array.isArray(raw.options) ? raw.options : [];
    const delta = opts.reduce((s, o) => s + Number(o.price_delta || 0), 0);
    const unit = Number(menuItem.price) + delta;
    subtotal += unit * qty;
    prepared.push({ menuItem, qty, opts, notes: raw.notes || null, unit });
  }

  if (!prepared.length) return res.status(400).json({ error: 'No se encontraron platos válidos en la orden' });

  const subR = round2(subtotal);
  const tax = round2(subR * taxRate);
  const tip = round2(subR * tipRate);
  const total = round2(subR + tax + tip);

  const info = db
    .prepare(
      `INSERT INTO orders (code, waiter_id, table_id, status, order_type, subtotal, tax, tip, total, notes)
       VALUES (?,?,?,'pending',?,?,?,?,?,?)`
    )
    .run(
      code,
      req.user.id,
      table_id || null,
      order_type || 'mesa',
      subR,
      tax,
      tip,
      total,
      notes || null
    );
  const orderId = Number(info.lastInsertRowid);

  const insItem = db.prepare(
    'INSERT INTO order_items (order_id, item_id, item_name, unit_price, quantity, notes) VALUES (?,?,?,?,?,?)'
  );
  const insOpt = db.prepare(
    'INSERT INTO order_item_options (order_item_id, choice_name, price_delta) VALUES (?,?,?)'
  );
  for (const p of prepared) {
    const oi = insItem.run(orderId, p.menuItem.id, p.menuItem.name, p.menuItem.price, p.qty, p.notes);
    const oid = Number(oi.lastInsertRowid);
    for (const o of p.opts) insOpt.run(oid, o.name || o.choice_name, Number(o.price_delta || 0));
  }

  const order = loadOrder(orderId);
  broadcast('order:new', order, (c) => c.user.role === 'admin' || c.user.id === req.user.id || true);
  res.json({ ok: true, order });
});

// ---------- Listar órdenes ----------
router.get('/', authRequired, (req, res) => {
  const { status, mine, limit } = req.query;
  const clauses = [];
  const params = [];
  if (status && status !== 'all') {
    if (status === 'open') {
      clauses.push("status IN ('pending','preparing','ready')");
    } else {
      clauses.push('status = ?');
      params.push(status);
    }
  }
  if (mine === '1') {
    clauses.push('waiter_id = ?');
    params.push(req.user.id);
  }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const lim = Math.min(Number(limit || 100), 500);
  const orders = db
    .prepare(
      `SELECT id FROM orders ${where} ORDER BY id DESC LIMIT ${lim}`
    )
    .all(...params)
    .map((r) => loadOrder(r.id));
  res.json({ orders });
});

router.get('/:id', authRequired, (req, res) => {
  const order = loadOrder(Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
  res.json({ order });
});

// ---------- Actualizar estado (cocina / caja) ----------
router.put('/:id/status', authRequired, (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  const valid = ['pending', 'preparing', 'ready', 'served', 'cancelled'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Estado no válido' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
  db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(status, id);
  const updated = loadOrder(id);

  if (status === 'ready') {
    broadcast('order:ready', updated);
  }
  broadcast('order:update', updated);
  res.json({ ok: true, order: updated });
});

// ---------- Cobro (caja) ----------
router.post('/:id/pay', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const { method, amount_tendered, reference, tip_override } = req.body || {};
  if (!['cash', 'card', 'transfer'].includes(method))
    return res.status(400).json({ error: 'Método de pago inválido' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
  if (order.status === 'paid') return res.status(400).json({ error: 'Esta orden ya fue cobrada' });

  const settings = allSettings();
  const subtotal = round2(Number(order.subtotal));
  const tax = round2(Number(order.tax));
  const tip =
    tip_override !== undefined && tip_override !== null && tip_override !== ''
      ? round2(Number(tip_override))
      : round2(Number(order.tip));
  const total = round2(subtotal + tax + tip);

  if (method === 'cash') {
    const tendered = round2(Number(amount_tendered || 0));
    if (tendered + 1e-9 < total)
      return res.status(400).json({ error: `El monto recibido es menor al total (${settings.currency}${total.toFixed(2)})` });
    const change = round2(tendered - total);
    db.prepare(
      `UPDATE orders SET status='paid', payment_method=?, amount_tendered=?, amount_change=?,
       subtotal=?, tax=?, tip=?, total=?, paid_at=datetime('now','localtime'), updated_at=datetime('now','localtime')
       WHERE id=?`
    ).run(method, tendered, change, subtotal, tax, tip, total, id);
  } else {
    db.prepare(
      `UPDATE orders SET status='paid', payment_method=?, subtotal=?, tax=?, tip=?, total=?,
       paid_at=datetime('now','localtime'), updated_at=datetime('now','localtime') WHERE id=?`
    ).run(method, subtotal, tax, tip, total, id);
  }

  db.prepare('INSERT INTO payments (order_id, method, amount, reference) VALUES (?,?,?,?)').run(
    id,
    method,
    total,
    reference || null
  );
  const receiptNo = `R-${order.code}`;
  db.prepare('INSERT OR IGNORE INTO receipts (order_id, number) VALUES (?,?)').run(id, receiptNo);

  const updated = loadOrder(id);
  broadcast('order:paid', updated);
  res.json({ ok: true, order: updated });
});

router.post('/:id/void', authRequired, adminOnly, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE orders SET status='cancelled', updated_at=datetime('now','localtime') WHERE id=?").run(id);
  broadcast('order:update', loadOrder(id));
  res.json({ ok: true, message: 'Orden anulada' });
});

// ---------- Recibos ----------
router.get('/:id/receipt', authRequired, adminOnly, async (req, res) => {
  const data = await buildReceipt(Number(req.params.id));
  if (!data) return res.status(404).json({ error: 'Orden no encontrada' });
  res.type('html').send(renderReceiptHtml(data, req.query.print === '1'));
});

router.get('/:id/receipt-data', authRequired, adminOnly, async (req, res) => {
  const data = await buildReceipt(Number(req.params.id));
  if (!data) return res.status(404).json({ error: 'Orden no encontrada' });
  res.json(data);
});

router.post('/:id/send-receipt', authRequired, adminOnly, async (req, res) => {
  const { email } = req.body || {};
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return res.status(400).json({ error: 'Correo electrónico no válido' });
  const result = await sendReceiptEmail(Number(req.params.id), email);
  if (result.ok) broadcast('receipt:sent', { order_id: Number(req.params.id), email });
  res.status(result.ok ? 200 : 500).json(result);
});

module.exports = { router, broadcast, clients };
