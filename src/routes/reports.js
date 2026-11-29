'use strict';
/**
 * Sysrest - Rutas de reportes (diario, semanal, quincenal, mensual)
 */
const express = require('express');
const { db } = require('../db');
const { authRequired, adminOnly } = require('../auth');

const router = express.Router();

router.use(authRequired, adminOnly);

function periodRange(period, offset = 0) {
  const now = new Date();
  let start = new Date(now);
  let end = new Date(now);
  let label = '';
  let days = 1;

  switch (period) {
    case 'daily': {
      start.setDate(now.getDate() - offset);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setHours(23, 59, 59, 999);
      label = 'Diario';
      days = 1;
      break;
    }
    case 'weekly': {
      const day = (now.getDay() + 6) % 7; // lunes=0
      start.setDate(now.getDate() - day - offset * 7);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      label = 'Semanal';
      days = 7;
      break;
    }
    case 'biweekly': {
      const day = (now.getDay() + 6) % 7;
      start.setDate(now.getDate() - day - offset * 14);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setDate(end.getDate() + 13);
      end.setHours(23, 59, 59, 999);
      label = 'Quincenal';
      days = 14;
      break;
    }
    case 'monthly': {
      start = new Date(now.getFullYear(), now.getMonth() - offset, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0, 23, 59, 59, 999);
      label = 'Mensual';
      days = 30;
      break;
    }
    default:
      throw new Error('Período no válido');
  }
  return { start, end, label, days };
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

router.get('/:period', (req, res) => {
  const period = req.params.period;
  let range;
  try {
    range = periodRange(period, Number(req.query.offset || 0));
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const start = fmt(range.start);
  const end = fmt(range.end);

  const totals = db
    .prepare(
      `SELECT
        COUNT(*) AS orders,
        COALESCE(SUM(subtotal),0) AS subtotal,
        COALESCE(SUM(tax),0) AS tax,
        COALESCE(SUM(tip),0) AS tip,
        COALESCE(SUM(total),0) AS total
       FROM orders WHERE status='paid' AND created_at BETWEEN ? AND ?`
    )
    .get(start, end);

  const byMethod = db
    .prepare(
      `SELECT payment_method AS method, COUNT(*) AS count, COALESCE(SUM(total),0) AS amount
       FROM orders WHERE status='paid' AND created_at BETWEEN ? AND ? GROUP BY payment_method`
    )
    .all(start, end);

  const byWaiter = db
    .prepare(
      `SELECT u.name AS waiter, COUNT(*) AS count, COALESCE(SUM(o.total),0) AS amount
       FROM orders o LEFT JOIN users u ON u.id=o.waiter_id
       WHERE o.status='paid' AND o.created_at BETWEEN ? AND ?
       GROUP BY u.name ORDER BY amount DESC`
    )
    .all(start, end);

  const topItems = db
    .prepare(
      `SELECT oi.item_name AS name, SUM(oi.quantity) AS qty, COALESCE(SUM(oi.unit_price*oi.quantity),0) AS amount
       FROM order_items oi JOIN orders o ON o.id=oi.order_id
       WHERE o.status='paid' AND o.created_at BETWEEN ? AND ?
       GROUP BY oi.item_name ORDER BY qty DESC LIMIT 15`
    )
    .all(start, end);

  const dailySeries = db
    .prepare(
      `SELECT substr(created_at,1,10) AS day, COUNT(*) AS orders, COALESCE(SUM(total),0) AS total
       FROM orders WHERE status='paid' AND created_at BETWEEN ? AND ?
       GROUP BY day ORDER BY day`
    )
    .all(start, end);

  const allOrders = db
    .prepare(
      `SELECT id, code, payment_method, subtotal, tax, tip, total, created_at,
              (SELECT name FROM users WHERE id=orders.waiter_id) AS waiter,
              (SELECT name FROM dining_tables WHERE id=orders.table_id) AS table_name
       FROM orders WHERE status='paid' AND created_at BETWEEN ? AND ? ORDER BY created_at DESC`
    )
    .all(start, end);

  res.json({
    period,
    label: range.label,
    start,
    end,
    totals,
    byMethod,
    byWaiter,
    topItems,
    dailySeries,
    orders: allOrders,
    averageTicket: totals.orders ? totals.total / totals.orders : 0,
  });
});

router.get('/export/csv/:period', (req, res) => {
  const period = req.params.period;
  let range;
  try {
    range = periodRange(period, Number(req.query.offset || 0));
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const start = fmt(range.start);
  const end = fmt(range.end);
  const rows = db
    .prepare(
      `SELECT code, created_at, payment_method, subtotal, tax, tip, total
       FROM orders WHERE status='paid' AND created_at BETWEEN ? AND ? ORDER BY created_at`
    )
    .all(start, end);
  const header = 'Codigo,Fecha,Metodo,Subtotal,IVA,Propina,Total';
  const csv = [
    header,
    ...rows.map(
      (r) =>
        `"${r.code}","${r.created_at}","${r.payment_method}",${Number(r.subtotal).toFixed(2)},${Number(
          r.tax
        ).toFixed(2)},${Number(r.tip).toFixed(2)},${Number(r.total).toFixed(2)}`
    ),
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="sysrest-${period}.csv"`);
  res.send('﻿' + csv);
});

module.exports = router;
