'use strict';
/**
 * Sysrest - Servicio de recibos (HTML imprimible + QR)
 */
const QRCode = require('qrcode');
const { db, allSettings } = require('./db');

function money(v, settings) {
  const n = Number(v || 0);
  return `${settings.currency || '$'}${n.toFixed(2)}`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"')
    .replace(/'/g, '&#039;');
}

async function buildReceipt(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const settings = allSettings();
  const waiter = order.waiter_id
    ? db.prepare('SELECT name FROM users WHERE id = ?').get(order.waiter_id)
    : null;
  const table = order.table_id
    ? db.prepare('SELECT name FROM dining_tables WHERE id = ?').get(order.table_id)
    : null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(orderId);

  const lines = [];
  for (const it of items) {
    const opts = db
      .prepare('SELECT choice_name, price_delta FROM order_item_options WHERE order_item_id = ?')
      .all(it.id);
    const unit = Number(it.unit_price) + opts.reduce((s, o) => s + Number(o.price_delta || 0), 0);
    lines.push({
      ...it,
      options: opts,
      unitTotal: unit * Number(it.quantity),
    });
  }

  let qrDataUrl = null;
  if (settings.qr_enabled) {
    const payload = JSON.stringify({
      o: order.code,
      t: order.total,
      d: order.created_at,
      r: settings.restaurant_name,
    });
    try {
      qrDataUrl = await QRCode.toDataURL(payload, {
        margin: 1,
        width: 220,
        color: { dark: '#111827', light: '#ffffff' },
      });
    } catch {
      qrDataUrl = null;
    }
  }

  const receiptNo = db.prepare('SELECT number FROM receipts WHERE order_id = ?').get(orderId)?.number || `R-${order.code}`;

  return {
    order,
    items: lines,
    settings,
    waiter: waiter?.name || 'Caja',
    table: table?.name || 'Para llevar',
    receiptNo,
    qrDataUrl,
    money: (v) => money(v, settings),
  };
}

function renderReceiptHtml(data, autoPrint = false) {
  const { order, items, settings, waiter, table, receiptNo, qrDataUrl, money } = data;
  const rows = items
    .map(
      (i) => `
      <tr class="item">
        <td>
          <div class="iname">${escapeHtml(i.item_name)}</div>
          ${i.options.map((o) => `<div class="opt">- ${escapeHtml(o.choice_name)}${o.price_delta ? ` (+${money(o.price_delta)})` : ''}</div>`).join('')}
          ${i.notes ? `<div class="opt">* ${escapeHtml(i.notes)}</div>` : ''}
          <div class="qty">${i.quantity} x ${money(i.unit_price)}</div>
        </td>
        <td class="amount">${money(i.unitTotal)}</td>
      </tr>`
    )
    .join('');

  const methodLabel =
    { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia' }[order.payment_method] ||
    order.payment_method ||
    '-';

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>Recibo ${escapeHtml(receiptNo)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; padding:10px; background:#fff; color:#111; font-family: "Courier New", ui-monospace, monospace; font-size:12px; }
  .r { width:${settings.receipt_size === '58mm' ? '58mm' : '80mm'}; margin:0 auto; }
  .center { text-align:center; }
  h1 { font-size:16px; margin:4px 0; }
  .muted { color:#444; }
  hr { border:0; border-top:1px dashed #000; margin:6px 0; }
  table { width:100%; border-collapse:collapse; }
  td { vertical-align:top; padding:2px 0; }
  td.amount { text-align:right; white-space:nowrap; }
  .iname { font-weight:bold; }
  .opt { padding-left:8px; font-size:11px; }
  .qty { font-size:11px; }
  .tot { font-size:13px; font-weight:bold; }
  .big { font-size:15px; }
  .qr { width:110px; height:110px; margin:6px auto 2px; display:block; }
  .meta { display:flex; justify-content:space-between; }
  .foot { margin-top:8px; font-size:11px; }
  @media print { body { padding:0; } .noprint { display:none !important; } }
</style></head>
<body>
<div class="r">
  <div class="center">
    <h1>${escapeHtml(settings.restaurant_name)}</h1>
    <div class="muted">${escapeHtml(settings.restaurant_address)}</div>
    <div class="muted">Tel: ${escapeHtml(settings.restaurant_phone)}</div>
  </div>
  <hr>
  <div class="meta"><span>Recibo: ${escapeHtml(receiptNo)}</span><span>${escapeHtml(order.created_at)}</span></div>
  <div class="meta"><span>Orden: ${escapeHtml(order.code)}</span><span>${escapeHtml(table)}</span></div>
  <div class="meta"><span>Mesero: ${escapeHtml(waiter)}</span><span>${escapeHtml(order.order_type)}</span></div>
  <hr>
  <table>${rows}</table>
  <hr>
  <div class="meta"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
  <div class="meta"><span>IVA (${Number(settings.tax_rate)}%)</span><span>${money(order.tax)}</span></div>
  <div class="meta"><span>Propina (${Number(settings.tip_rate)}%)</span><span>${money(order.tip)}</span></div>
  <div class="meta tot"><span>TOTAL</span><span class="big">${money(order.total)}</span></div>
  <hr>
  <div class="meta"><span>Método</span><span>${escapeHtml(methodLabel)}</span></div>
  ${order.payment_method === 'cash' && order.amount_tendered != null ? `<div class="meta"><span>Recibido</span><span>${money(order.amount_tendered)}</span></div>
  <div class="meta"><span>Cambio</span><span>${money(order.amount_change)}</span></div>` : ''}
  ${qrDataUrl ? `<img class="qr" src="${qrDataUrl}" alt="QR"><div class="center muted">Escanee para ver el detalle de la orden</div>` : ''}
  <div class="center foot">${escapeHtml(settings.receipt_footer)}</div>
  <div class="center foot muted">Sysrest · power by 2026<br>Agdala Ezequiel Hernandes · agdala.sv@gmail.com</div>
</div>
${autoPrint ? `<script>
  window.addEventListener('load', function () {
    var img = document.querySelector('.qr');
    function go() { setTimeout(function () { window.print(); }, 250); }
    if (img && !img.complete) { img.addEventListener('load', go); img.addEventListener('error', go); }
    else { go(); }
  });
</script>` : ''}
</body></html>`;
}

module.exports = { buildReceipt, renderReceiptHtml };
