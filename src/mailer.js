'use strict';
/**
 * Sysrest - Envío de recibos por correo (nodemailer)
 */
const nodemailer = require('nodemailer');
const { db, allSettings } = require('./db');
const { buildReceipt, renderReceiptHtml } = require('./receipt');

function getTransporter(settings) {
  if (!settings.smtp_host || !settings.smtp_user) return null;
  return nodemailer.createTransport({
    host: settings.smtp_host,
    port: Number(settings.smtp_port || 587),
    secure: Number(settings.smtp_port) === 465,
    auth: { user: settings.smtp_user, pass: settings.smtp_pass },
  });
}

async function sendReceiptEmail(orderId, to) {
  const settings = allSettings();
  const data = await buildReceipt(orderId);
  if (!data) throw new Error('Orden no encontrada');
  const transporter = getTransporter(settings);
  if (!transporter) {
    return {
      ok: false,
      error: 'SMTP no configurado. Vaya a Ajustes > Correo y configure el servidor SMTP.',
    };
  }
  const html = renderReceiptHtml(data);
  const receiptNo = data.receiptNo;
  try {
    await transporter.sendMail({
      from: settings.smtp_from || settings.smtp_user,
      to,
      subject: `${settings.restaurant_name} - Recibo ${receiptNo}`,
      html,
      text: `Gracias por su visita. Total: ${data.money(data.order.total)} - Orden ${data.order.code}`,
    });
    db.prepare(
      'INSERT INTO receipts (order_id, number, emailed_to, email_status) VALUES (?,?,?,?)'
    ).run(orderId, receiptNo, to, 'enviado');
    return { ok: true, message: `Recibo enviado a ${to}` };
  } catch (e) {
    db.prepare(
      'INSERT INTO receipts (order_id, number, emailed_to, email_status) VALUES (?,?,?,?)'
    ).run(orderId, receiptNo, to, `error: ${e.message}`);
    return { ok: false, error: e.message };
  }
}

module.exports = { sendReceiptEmail };
