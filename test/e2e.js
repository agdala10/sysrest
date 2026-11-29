const BASE = 'http://localhost:3111/api';
let token = '';

async function call(method, path, body, isForm = false) {
  const opt = { method, headers: {} };
  if (token) opt.headers['Authorization'] = 'Bearer ' + token;
  if (body) {
    if (isForm) opt.body = body;
    else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  }
  const r = await fetch(BASE + path, opt);
  const ct = r.headers.get('content-type') || '';
  const d = ct.includes('json') ? await r.json() : await r.text();
  return { status: r.status, data: d };
}

function check(name, cond, extra = '') {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' → ' + extra : ''}`);
  if (!cond) process.exitCode = 1;
}

(async () => {
  // 1. Login admin
  let r = await call('POST', '/auth/login', { username: 'admin', password: 'admin123' });
  check('Login admin', r.status === 200 && r.data.token, r.data.error || '');
  token = r.data.token;

  // 2. Login incorrecto
  r = await call('POST', '/auth/login', { username: 'admin', password: 'malo' });
  check('Login con clave incorrecta rechazado', r.status === 401);

  // 3. Crear mesero
  const uname = 'carlos_' + Date.now().toString().slice(-5);
  r = await call('POST', '/auth/users', { username: uname, name: 'Carlos Pérez', password: 'carlos123' });
  check('Crear mesero', r.status === 200, r.data.error || '');

  // 4. Login mesero
  r = await call('POST', '/auth/login', { username: uname, password: 'carlos123' });
  check('Login mesero', r.status === 200 && r.data.user.role === 'waiter', r.data.error || '');
  const meseroToken = r.data.token;
  const adminToken = token;

  // 5. Menú con opciones
  token = meseroToken;
  r = await call('GET', '/menu/items?active=1');
  const pupusa = r.data.items.find((i) => i.name === 'Pupusas');
  check('Menú cargado con opciones', !!pupusa && pupusa.option_groups.length > 0,
    pupusa ? `grupos: ${pupusa.option_groups.map(g=>g.name).join(',')}` : 'no encontrada');

  // 6. Crear orden con opción "Queso con loroco"
  token = meseroToken;
  const loroco = pupusa.option_groups[0].choices.find((c) => c.name.includes('loroco'));
  r = await call('POST', '/orders', {
    table_id: 1, order_type: 'mesa', notes: 'prueba automática',
    items: [{ item_id: pupusa.id, quantity: 3, options: [{ name: loroco.name, price_delta: loroco.price_delta }] }],
  });
  check('Crear orden con opción', r.status === 200 && r.data.order.items[0].options.length === 1, r.data.error || '');
  const orderId = r.data.order?.id;
  check('Total calcula IVA+propina', r.data.order && r.data.order.total > r.data.order.subtotal,
    `sub=${r.data.order?.subtotal} total=${r.data.order?.total}`);

  // 7. No autorizado a tocar menú
  r = await call('POST', '/menu/items', { name: 'X', price: 1 });
  check('Mesero NO puede crear platos', r.status === 403, 'status=' + r.status);

  // 7b. Mesero NO puede cobrar (caja es exclusiva de admin)
  r = await call('POST', `/orders/${orderId}/pay`, { method: 'cash', amount_tendered: 100 });
  check('Mesero NO puede cobrar (solo caja)', r.status === 403, 'status=' + r.status);

  // 7c. Mesero NO puede ver reportes ni ajustes
  r = await call('GET', '/reports/daily');
  check('Mesero NO accede a reportes', r.status === 403, 'status=' + r.status);
  r = await call('PUT', '/settings', { restaurant_name: 'Hack' });
  check('Mesero NO modifica ajustes', r.status === 403, 'status=' + r.status);
  r = await call('POST', '/settings/backups');
  check('Mesero NO crea backups', r.status === 403, 'status=' + r.status);

  // 8. Estado cocina
  token = adminToken;
  r = await call('PUT', `/orders/${orderId}/status`, { status: 'preparing' });
  check('Marcar preparando', r.status === 200 && r.data.order.status === 'preparing');

  r = await call('PUT', `/orders/${orderId}/status`, { status: 'ready' });
  check('Marcar orden lista', r.status === 200 && r.data.order.status === 'ready');

  // 9. Cobro insuficiente
  r = await call('POST', `/orders/${orderId}/pay`, { method: 'cash', amount_tendered: 0.5 });
  check('Cobro insuficiente rechazado', r.status === 400, r.data.error || '');

  // 10. Cobro efectivo
  token = adminToken;
  r = await call('POST', `/orders/${orderId}/pay`, { method: 'cash', amount_tendered: 100 });
  check('Cobro efectivo OK', r.status === 200 && r.data.order.status === 'paid', r.data.error || '');
  check('Cambio calculado', r.data.order && r.data.order.amount_change > 0, `cambio=${r.data.order?.amount_change}`);

  // 11. Cobro tarjeta
  r = await call('POST', '/orders', { table_id: 2, order_type: 'mesa', items: [{ item_id: pupusa.id, quantity: 1, options: [] }] });
  const order2 = r.data.order.id;
  r = await call('POST', `/orders/${order2}/pay`, { method: 'card', reference: 'AUTO-999' });
  check('Cobro tarjeta OK', r.status === 200 && r.data.order.payment_method === 'card');

  // 12. Recibo con QR
  token = adminToken;
  r = await call('GET', `/orders/${orderId}/receipt-data`);
  check('Recibo generado con QR', r.status === 200 && !!r.data.qrDataUrl && r.data.qrDataUrl.startsWith('data:image'));
  check('Recibo incluye IVA y propina', r.data.order.tax > 0 && r.data.order.tip > 0);
  r = await call('GET', `/orders/${orderId}/receipt`);
  check('HTML de recibo imprimible', r.status === 200 && typeof r.data === 'string' && r.data.includes('TOTAL'));

  // 13. Reportes (solo admin)
  token = adminToken;
  for (const p of ['daily', 'weekly', 'biweekly', 'monthly']) {
    r = await call('GET', `/reports/${p}`);
    check(`Reporte ${p}`, r.status === 200 && r.data.totals.orders >= 2, `órdenes=${r.data.totals?.orders} total=${r.data.totals?.total}`);
  }
  r = await call('GET', '/reports/export/csv/daily');
  check('Export CSV', r.status === 200 && String(r.data).includes('Codigo'));

  // 14. Settings
  token = adminToken;
  r = await call('GET', '/settings');
  check('Settings cargados', r.status === 200 && r.data.settings.tax_rate !== undefined);
  r = await call('PUT', '/settings', { restaurant_name: 'Comedor Sysrest', tax_rate: 15, tip_rate: 12 });
  check('Guardar settings', r.status === 200);
  r = await call('GET', '/settings');
  check('Settings persistidos', r.data.settings.restaurant_name === 'Comedor Sysrest' && r.data.settings.tax_rate === 15);

  // 15. Backup
  token = adminToken;
  r = await call('POST', '/settings/backups');
  check('Crear backup', r.status === 200 && !!r.data.backup?.name, r.data.backup?.name || r.data.error || '');
  const backupName = r.data.backup?.name;
  r = await call('GET', '/settings/backups');
  check('Listar backups', r.status === 200 && r.data.backups.length > 0);

  // 16. Crear categoría/plato
  token = adminToken;
  r = await call('POST', '/menu/categories', { name: 'Especialidades' });
  check('Crear categoría', r.status === 200);
  const catId = r.data.id;
  r = await call('POST', '/menu/items', { name: 'Yuca frita', price: 3.5, category_id: catId });
  check('Crear plato', r.status === 200);
  const yucaId = r.data.id;
  r = await call('PUT', `/menu/items/${yucaId}`, { price: 4.25 });
  check('Editar precio plato', r.status === 200);
  r = await call('GET', '/menu/items');
  check('Plato actualizado visible', r.data.items.find((i) => i.id === yucaId)?.price === 4.25);

  // 17. Upload imagen
  const fd = new FormData();
  fd.append('image', new Blob([Buffer.from('fake-image-data')], { type: 'image/png' }), 'test.png');
  r = await call('POST', '/menu/items/upload', fd, true);
  check('Subir imagen', r.status === 200 && r.data.path?.startsWith('/uploads/'), r.data.error || '');

  // 18. Tablas
  r = await call('GET', '/menu/tables');
  check('Listar mesas', r.status === 200 && r.data.tables.length >= 10);

  // 19. Usuario no puede ver reportes (re-verificación tras cambio de rol)
  token = meseroToken;
  r = await call('GET', '/reports/daily');
  check('Mesero NO accede a reportes (2da vez)', r.status === 403);

  // 20. Eventos SSE (recepción)
  token = meseroToken;
  const controller = new AbortController();
  const sse = await fetch(BASE + '/orders/events?token=' + token, { signal: controller.signal });
  check('SSE conectado', sse.status === 200);
  controller.abort();

  console.log('\n=== PRUEBAS COMPLETADAS ===');
})();
