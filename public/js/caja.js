/* ==========================================================================
   Sysrest — Caja / Punto de venta
   power by 2026 · Agdala Ezequiel Hernandes
   ========================================================================== */
const S = Sys.state;
let menuItems = [];
let categories = [];
let tables = [];
let waiters = [];
let cart = [];
let currentCat = 'all';
let currentOrderId = null;
let editingItemId = null;
let editingUserId = null;
let simpleSaveHandler = null;
let reportPeriod = 'daily';
let reportOffset = 0;
let orderStatusFilter = 'open';

const $ = (id) => document.getElementById(id);

/* ---------------- Inicio ---------------- */
(async function init() {
  if (!(await Sys.guard(['admin']))) return;
  Sys.mountTopbar('Caja / Punto de venta', 'Cobros, tickets, menú y administración', `<span class="badge-pill gray" id="clock"></span>`);
  tickClock();
  await Promise.all([loadCategories(), loadMenu(), loadTables(), loadWaiters()]);
  renderPosCats();
  renderPosItems();
  updateTotals();
  bindUI();
  listenEvents();
})();

function tickClock() {
  const el = $('clock');
  if (!el) return;
  const upd = () => {
    el.textContent = '🕒 ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };
  upd();
  setInterval(upd, 20000);
}

/* ---------------- Carga de datos ---------------- */
async function loadCategories() {
  const r = await Sys.api('/menu/categories');
  categories = r.categories || [];
}
async function loadMenu() {
  const r = await Sys.api('/menu/items');
  menuItems = r.items || [];
  renderMenuTable();
  fillAssignSelect();
}
async function loadTables() {
  const r = await Sys.api('/menu/tables');
  tables = r.tables || [];
  const sel = $('posTable');
  sel.innerHTML = '<option value="">— Sin mesa —</option>' +
    tables.filter((t) => t.active).map((t) => `<option value="${t.id}">${Sys.esc(t.name)}</option>`).join('');
  renderTablesTable();
}
async function loadWaiters() {
  try {
    const r = await Sys.api('/auth/users');
    waiters = r.users || [];
    $('posWaiter').innerHTML = '<option value="">— Yo (Caja) —</option>' +
      waiters.filter((u) => u.active).map((u) => `<option value="${u.id}">${Sys.esc(u.name)}</option>`).join('');
    renderUsersTable();
  } catch { /* sólo admin */ }
}

/* ---------------- Navegación ---------------- */
function bindUI() {
  document.querySelectorAll('.nav a[data-view]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const v = a.dataset.view;
      document.querySelectorAll('.nav a[data-view]').forEach((x) => x.classList.remove('active'));
      a.classList.add('active');
      ['pos', 'orders', 'menu', 'reports', 'settings'].forEach((x) =>
        $('view-' + x).classList.toggle('hidden', x !== v)
      );
      if (v === 'orders') loadOrders();
      if (v === 'reports') loadReports();
      if (v === 'settings') { loadSettingsForm(); loadBackups(); }
      if (v === 'menu') renderMenuSection();
    });
  });

  $('posSearch').addEventListener('input', renderPosItems);
  $('posCats').addEventListener('click', (e) => {
    const c = e.target.closest('.cat-chip');
    if (!c) return;
    currentCat = c.dataset.cat;
    document.querySelectorAll('#posCats .cat-chip').forEach((x) => x.classList.toggle('active', x === c));
    renderPosItems();
  });

  $('btnClearCart').onclick = () => { cart = []; currentOrderId = null; renderCart(); Sys.toast('Ticket vaciado', 'info'); };
  $('btnSendKitchen').onclick = sendToKitchen;
  $('btnPay').onclick = openPayment;
  $('btnRefreshOrders').onclick = loadOrders;
  $('payMethod').onchange = togglePayFields;
  $('btnConfirmPay').onclick = () => confirmPayment();
  $('btnPrintReceipt').onclick = printReceipt;
  $('btnSendReceipt').onclick = sendReceipt;

  document.querySelectorAll('#orderFilter .tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('#orderFilter .tab').forEach((x) => x.classList.toggle('active', x === t));
      orderStatusFilter = t.dataset.status;
      loadOrders();
    };
  });

  document.querySelectorAll('#menuTabs .tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('#menuTabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      const tab = t.dataset.mtab;
      ['items', 'categories', 'options', 'tables'].forEach((x) =>
        $('menuPanel-' + x).classList.toggle('hidden', x !== tab)
      );
      $('btnNewItem').classList.toggle('hidden', tab !== 'items');
      $('btnNewCategory').classList.toggle('hidden', tab !== 'categories');
      $('btnNewGroup').classList.toggle('hidden', tab !== 'options');
      $('btnNewTable').classList.toggle('hidden', tab !== 'tables');
      renderMenuSection();
    };
  });

  $('btnNewItem').onclick = () => openItemModal();
  $('btnNewCategory').onclick = () => openSimpleModal('Nueva categoría', '<div class="field"><label>Nombre</label><input class="input" id="smVal"></div>',
    async (val) => { await Sys.api('/menu/categories', { method: 'POST', body: { name: val } }); });
  $('btnNewTable').onclick = () => openSimpleModal('Nueva mesa', '<div class="field"><label>Nombre de la mesa</label><input class="input" id="smVal"></div>',
    async (val) => { await Sys.api('/menu/tables', { method: 'POST', body: { name: val } }); });
  $('btnNewGroup').onclick = () => openGroupModal();

  $('btnSaveItem').onclick = saveItem;
  $('itDrop').onclick = () => $('itFile').click();
  $('itFile').onchange = handleFile;
  $('itDrop').addEventListener('dragover', (e) => { e.preventDefault(); $('itDrop').style.borderColor = 'var(--brand)'; });
  $('itDrop').addEventListener('drop', (e) => {
    e.preventDefault();
    $('itDrop').style.borderColor = '';
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  $('btnSaveSettings').onclick = saveSettings;
  $('btnSaveSmtp').onclick = saveSmtp;
  $('btnBackup').onclick = createBackup;
  $('btnNewUser').onclick = () => openUserModal();
  $('btnSaveUser').onclick = saveUser;

  document.querySelectorAll('#reportTabs .tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('#reportTabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      reportPeriod = t.dataset.period;
      reportOffset = 0;
      loadReports();
    };
  });
  $('btnPrevPeriod').onclick = () => { reportOffset++; loadReports(); };
  $('btnNextPeriod').onclick = () => { reportOffset = Math.max(0, reportOffset - 1); loadReports(); };
  $('btnExportCsv').onclick = exportCsv;
  $('assignItem').onchange = renderAssignGroups;

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.modal-back.open').forEach((m) => m.classList.remove('open'));
  });
}

function listenEvents() {
  const token = localStorage.getItem('sysrest_token');
  const es = new EventSource(`/api/orders/events?token=${encodeURIComponent(token || '')}`);
  es.addEventListener('order:new', () => {
    if (!$('view-orders').classList.contains('hidden')) loadOrders();
    updateOpenBadge();
  });
  es.addEventListener('order:update', () => {
    if (!$('view-orders').classList.contains('hidden')) loadOrders();
    updateOpenBadge();
  });
  es.addEventListener('order:paid', () => { if (!$('view-orders').classList.contains('hidden')) loadOrders(); updateOpenBadge(); });
  es.onerror = () => { es.close(); setTimeout(() => listenEvents(), 5000); };
}

async function updateOpenBadge() {
  try {
    const r = await Sys.api('/orders?status=open');
    const b = $('openBadge');
    b.textContent = r.orders.length;
    b.style.display = r.orders.length ? '' : 'none';
  } catch { /* ignore */ }
}

/* ---------------- POS: categorías y platos ---------------- */
function renderPosCats() {
  const el = $('posCats');
  el.innerHTML =
    `<button class="cat-chip ${currentCat === 'all' ? 'active' : ''}" data-cat="all">🍽️ Todo</button>` +
    categories.filter((c) => c.active).map((c) =>
      `<button class="cat-chip ${currentCat === String(c.id) ? 'active' : ''}" data-cat="${c.id}">${Sys.esc(c.name)}</button>`
    ).join('');
}

function renderPosItems() {
  const q = ($('posSearch').value || '').toLowerCase().trim();
  let list = menuItems.filter((i) => i.active);
  if (currentCat !== 'all') list = list.filter((i) => String(i.category_id) === currentCat);
  if (q) list = list.filter((i) => (i.name + ' ' + (i.description || '')).toLowerCase().includes(q));

  if (!list.length) {
    $('posItems').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="e-ico">🔍</div>No hay platos para mostrar</div>`;
    return;
  }
  $('posItems').innerHTML = list.map((i) => `
    <div class="item-card" data-item="${i.id}">
      <div class="item-img">${Sys.imgTag(i.image_path, i.name, '🍽️')}</div>
      <div class="item-info">
        <div class="item-name">${Sys.esc(i.name)}</div>
        ${i.description ? `<div class="item-desc">${Sys.esc(i.description)}</div>` : ''}
        ${i.option_groups?.length ? `<div class="item-opts">⚙️ ${i.option_groups.length} opción(es)</div>` : ''}
        <div class="item-price">${Sys.money(i.price)}</div>
      </div>
    </div>`).join('');

  $('posItems').querySelectorAll('.item-card').forEach((c) => {
    c.onclick = () => {
      const item = menuItems.find((x) => String(x.id) === c.dataset.item);
      openItemOptions(item);
    };
  });
}

/* ---------------- Opciones de plato ---------------- */
function openItemOptions(item) {
  if (!item.option_groups?.length) {
    addToCart(item, [], 1, '');
    return;
  }
  const box = $('optGroupsBox');
  const sel = {};
  box.innerHTML = item.option_groups.map((g) => {
    sel[g.id] = [];
    return `
      <div class="opt-group" data-gid="${g.id}">
        <h4>${Sys.esc(g.name)} ${g.required ? '<span class="req">Obligatorio</span>' : ''}
          ${g.multi_select ? `<span class="req" style="background:#eaf1ff;color:#1f52bd">Hasta ${g.max_select}</span>` : ''}</h4>
        <div class="opt-list">
          ${g.choices.filter((c) => c.active !== 0).map((c) => `
            <label class="opt-item" data-cid="${c.id}" data-price="${c.price_delta}" data-name="${Sys.esc(c.name)}">
              <input type="${g.multi_select ? 'checkbox' : 'radio'}" name="g${g.id}">
              <span class="o-name">${Sys.esc(c.name)}</span>
              <span class="o-price">${c.price_delta ? '+' + Sys.money(c.price_delta) : 'incluido'}</span>
            </label>`).join('')}
        </div>
      </div>`;
  }).join('') + `
    <div class="row">
      <div class="field"><label>Cantidad</label>
        <div class="qty-stepper"><button onclick="decQty()">−</button><span id="optQty">1</span><button onclick="incQty()">+</button></div>
      </div>
      <div class="field flex-1"><label>Notas para cocina</label><input class="input" id="optNotes" placeholder="Ej: sin cebolla, urgente..."></div>
    </div>`;

  box.querySelectorAll('.opt-item').forEach((el) => {
    const input = el.querySelector('input');
    // Se escucha 'change' en el input: llega con el estado final correcto.
    // Para radio (selección única) el navegador ya gestiona la exclusividad por `name`.
    input.onchange = () => {
      const gid = Number(el.closest('.opt-group').dataset.gid);
      const g = item.option_groups.find((x) => x.id === gid);
      if (g && g.multi_select && input.checked) {
        const checked = box.querySelectorAll(`.opt-group[data-gid="${gid}"] input:checked`);
        if (checked.length > g.max_select) {
          input.checked = false;
          Sys.toast(`Máximo ${g.max_select} opciones en "${g.name}"`, 'warn');
        }
      }
      box.querySelectorAll('.opt-item').forEach((o) =>
        o.classList.toggle('sel', !!o.querySelector('input').checked)
      );
    };
  });

  $('btnConfirmOptions').onclick = () => {
    const chosen = [];
    let missing = null;
    for (const g of item.option_groups) {
      const picked = box.querySelectorAll(`.opt-group[data-gid="${g.id}"] input:checked`);
      if (g.required && picked.length === 0 && !missing) missing = g;
      picked.forEach((inp) => {
        const li = inp.closest('.opt-item');
        chosen.push({ name: li.dataset.name, price_delta: Number(li.dataset.price || 0) });
      });
    }
    if (missing) {
      Sys.toast(`Debe elegir: ${missing.name}`, 'warn');
      return;
    }
    const qty = Number($('optQty').textContent);
    addToCart(item, chosen, qty, $('optNotes').value.trim());
    Sys.closeModal('modalOptions');
  };

  Sys.openModal('modalOptions');
  $('optModalTitle').textContent = item.name;
}

function incQty() { const el = $('optQty'); el.textContent = Number(el.textContent) + 1; }
function decQty() { const el = $('optQty'); if (Number(el.textContent) > 1) el.textContent = Number(el.textContent) - 1; }

/* ---------------- Carrito ---------------- */
function addToCart(item, options, qty, notes) {
  const key = JSON.stringify([item.id, options.map((o) => o.name), notes]);
  const found = cart.find((l) => l.key === key);
  if (found) found.quantity += qty;
  else {
    cart.push({
      key, item_id: item.id, name: item.name, price: Number(item.price),
      options, quantity: qty, notes: notes || '',
    });
  }
  renderCart();
  Sys.toast(`${item.name} agregado`, 'success', 1600);
}

function renderCart() {
  const el = $('posCart');
  if (!cart.length) {
    el.innerHTML = '<div class="empty"><div class="e-ico">🛒</div>Agregue platos al ticket</div>';
    updateTotals();
    return;
  }
  el.innerHTML = cart.map((l, idx) => {
    const unit = l.price + l.options.reduce((s, o) => s + Number(o.price_delta || 0), 0);
    return `
      <div class="cart-line">
        <div class="cart-qty">${l.quantity}</div>
        <div style="flex:1;min-width:0">
          <div class="cart-name">${Sys.esc(l.name)}</div>
          ${l.options.map((o) => `<div class="cart-opts">• ${Sys.esc(o.name)}${o.price_delta ? ' (+' + Sys.money(o.price_delta) + ')' : ''}</div>`).join('')}
          ${l.notes ? `<div class="cart-opts">📝 ${Sys.esc(l.notes)}</div>` : ''}
          <div class="row" style="gap:5px;margin-top:5px">
            <button class="btn btn-ghost btn-sm" onclick="cartQty(${idx},-1)">−</button>
            <button class="btn btn-ghost btn-sm" onclick="cartQty(${idx},1)">+</button>
            <button class="btn btn-danger btn-sm" onclick="cartRemove(${idx})">🗑️</button>
          </div>
        </div>
        <div class="cart-amt">${Sys.money(unit * l.quantity)}</div>
      </div>`;
  }).join('');
  updateTotals();
}

function cartQty(i, d) {
  cart[i].quantity += d;
  if (cart[i].quantity < 1) cart.splice(i, 1);
  renderCart();
}
function cartRemove(i) { cart.splice(i, 1); renderCart(); }

function updateTotals() {
  const st = Sys.state.settings || {};
  const { subtotal, tax, tip, total } = cartTotal();
  $('posTaxPct').textContent = Number(st.tax_rate || 0);
  $('posTipPct').textContent = Number(st.tip_rate || 0);
  $('posSubtotal').textContent = Sys.money(subtotal);
  $('posTax').textContent = Sys.money(tax);
  $('posTip').textContent = Sys.money(tip);
  $('posTotal').textContent = Sys.money(total);
}

/* ---------------- Envío a cocina / cobro ---------------- */
async function sendToKitchen() {
  if (!cart.length) return Sys.toast('El ticket está vacío', 'warn');
  try {
    const payload = {
      table_id: $('posTable').value || null,
      order_type: $('posType').value,
      notes: null,
      items: cart.map((l) => ({
        item_id: l.item_id, quantity: l.quantity, notes: l.notes || null,
        options: l.options.map((o) => ({ name: o.name, price_delta: o.price_delta })),
      })),
    };
    const r = await Sys.api('/orders', { method: 'POST', body: payload });
    currentOrderId = r.order.id;
    cart = [];
    renderCart();
    Sys.toast(`Orden ${r.order.code} enviada a cocina 🔥`, 'success');
    updateOpenBadge();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function cartTotal() {
  const st = Sys.state.settings || {};
  const taxRate = Number(st.tax_rate || 0) / 100;
  const tipRate = Number(st.tip_rate || 0) / 100;
  const subtotal = round2(
    cart.reduce((s, l) => {
      const unit = l.price + l.options.reduce((a, o) => a + Number(o.price_delta || 0), 0);
      return s + unit * l.quantity;
    }, 0)
  );
  const tax = round2(subtotal * taxRate);
  const tip = round2(subtotal * tipRate);
  return { subtotal, tax, tip, total: round2(subtotal + tax + tip) };
}

function openPayment() {
  if (!cart.length) {
    if (currentOrderId) return payExisting(currentOrderId);
    return Sys.toast('El ticket está vacío', 'warn');
  }
  const { total } = cartTotal();
  $('payTotalBox').innerHTML = `💰 Total a cobrar: <strong>${Sys.money(total)}</strong>`;
  $('payAmount').value = '';
  $('payRef').value = '';
  $('payChangeBox').classList.add('hidden');
  $('payMethod').value = 'cash';
  togglePayFields();
  $('btnConfirmPay').onclick = () => confirmPayment();
  Sys.openModal('modalPay');
}

async function payExisting(orderId) {
  const r = await Sys.api(`/orders/${orderId}/receipt-data`);
  const total = r.order.total;
  $('payTotalBox').innerHTML = `💰 Total a cobrar: <strong>${Sys.money(total)}</strong> <span class="muted small">(${r.order.code})</span>`;
  $('payAmount').value = '';
  $('payRef').value = '';
  $('payChangeBox').classList.add('hidden');
  $('payMethod').value = 'cash';
  togglePayFields();
  $('btnConfirmPay').onclick = () => confirmPayment(orderId);
  Sys.openModal('modalPay');
}

function togglePayFields() {
  const m = $('payMethod').value;
  $('payCashBox').classList.toggle('hidden', m !== 'cash');
  $('payRefBox').classList.toggle('hidden', m === 'cash');
  $('payChangeBox').classList.add('hidden');
}

function quickCash(v) {
  const { total } = cartTotal();
  const cur = Number($('payAmount').value || 0);
  $('payAmount').value = round2(cur + v).toFixed(2);
  showChange(total);
}
function payExact() {
  const { total } = cartTotal();
  $('payAmount').value = total.toFixed(2);
  showChange(total);
}
function showChange(total) {
  const amt = Number($('payAmount').value || 0);
  const box = $('payChangeBox');
  if (amt >= total && total > 0) {
    box.classList.remove('hidden');
    box.innerHTML = `💵 Cambio: <strong>${Sys.money(amt - total)}</strong>`;
  } else box.classList.add('hidden');
}

async function confirmPayment(orderId = null) {
  const method = $('payMethod').value;
  const body = { method, reference: $('payRef').value.trim() || null };
  if (method === 'cash') body.amount_tendered = Number($('payAmount').value || 0);
  try {
    let id = orderId;
    if (!id) {
      const payload = {
        table_id: $('posTable').value || null,
        order_type: $('posType').value,
        items: cart.map((l) => ({
          item_id: l.item_id, quantity: l.quantity, notes: l.notes || null,
          options: l.options.map((o) => ({ name: o.name, price_delta: o.price_delta })),
        })),
      };
      const r = await Sys.api('/orders', { method: 'POST', body: payload });
      id = r.order.id;
    }
    const paid = await Sys.api(`/orders/${id}/pay`, { method: 'POST', body });
    cart = [];
    currentOrderId = null;
    renderCart();
    Sys.closeModal('modalPay');
    Sys.toast(`Cobro realizado · ${paid.order.code}`, 'success');
    showReceipt(id);
    updateOpenBadge();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

/* ---------------- Órdenes ---------------- */
async function loadOrders() {
  try {
    const r = await Sys.api(`/orders?status=${orderStatusFilter}`);
    const tb = $('ordersTable').querySelector('tbody');
    if (!r.orders.length) {
      tb.innerHTML = '<tr><td colspan="8"><div class="empty"><div class="e-ico">📭</div>No hay órdenes en este estado</div></td></tr>';
      return;
    }
    tb.innerHTML = r.orders.map((o) => `
      <tr>
        <td class="bold">${Sys.esc(o.code)}</td>
        <td class="small muted nowrap">${Sys.esc(o.created_at)}</td>
        <td>${Sys.esc(o.table_name)}</td>
        <td>${Sys.esc(o.waiter_name)}</td>
        <td><span class="badge-pill ${o.status}">${statusLabel(o.status)}</span></td>
        <td class="small">${o.items.reduce((s, i) => s + i.quantity, 0)} art.</td>
        <td class="num">${Sys.money(o.total)}</td>
        <td class="num nowrap">
          ${o.status === 'paid' ? `<button class="btn btn-ghost btn-sm" onclick="showReceipt(${o.id})">🧾 Recibo</button>` :
            o.status === 'cancelled' ? '' :
            `<button class="btn btn-soft btn-sm" onclick="changeStatus(${o.id},'preparing')">🔥</button>
             <button class="btn btn-success btn-sm" onclick="payExisting(${o.id})">💳</button>
             <button class="btn btn-danger btn-sm" onclick="voidOrder(${o.id})">✕</button>`}
        </td>
      </tr>`).join('');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

function statusLabel(s) {
  return { pending: '🕒 Nueva', preparing: '🔥 Preparando', ready: '✅ Lista', served: '🍽️ Servida', paid: '💰 Pagada', cancelled: '✕ Anulada' }[s] || s;
}

async function changeStatus(id, status) {
  try { await Sys.api(`/orders/${id}/status`, { method: 'PUT', body: { status } }); loadOrders(); }
  catch (e) { Sys.toast(e.message, 'error'); }
}
function voidOrder(id) {
  Sys.confirmDialog('¿Desea anular esta orden?', async () => {
    try { await Sys.api(`/orders/${id}/void`, { method: 'POST' }); Sys.toast('Orden anulada', 'warn'); loadOrders(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Anular orden');
}

/* ---------------- Recibo ---------------- */
async function showReceipt(orderId) {
  try {
    const r = await Sys.api(`/orders/${orderId}/receipt-data`);
    const s = r.settings;
    const rows = r.items.map((i) => `
      <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px dashed #e2e8f0">
        <div><b>${i.quantity} x</b> ${Sys.esc(i.item_name)}
          ${i.options.map((o) => `<div style="font-size:11px;color:#64748b">• ${Sys.esc(o.choice_name)}</div>`).join('')}
        </div>
        <div>${Sys.money(i.unitTotal)}</div>
      </div>`).join('');
    $('receiptPreview').innerHTML = `
      <div style="text-align:center">
        <h3 style="margin:4px 0">${Sys.esc(s.restaurant_name)}</h3>
        <div style="font-size:11px;color:#64748b">${Sys.esc(s.restaurant_address)}</div>
        <div style="font-size:11px;color:#64748b">Tel: ${Sys.esc(s.restaurant_phone)}</div>
      </div>
      <hr style="border:0;border-top:1px dashed #cbd5e1;margin:8px 0">
      <div style="font-size:11px;color:#64748b">Recibo: ${Sys.esc(r.receiptNo)} · ${Sys.esc(r.order.code)}<br>${Sys.esc(r.order.created_at)} · ${Sys.esc(r.table)} · ${Sys.esc(r.waiter)}</div>
      <hr style="border:0;border-top:1px dashed #cbd5e1;margin:8px 0">
      ${rows}
      <hr style="border:0;border-top:1px dashed #cbd5e1;margin:8px 0">
      <div style="display:flex;justify-content:space-between;font-size:12px"><span>Subtotal</span><span>${Sys.money(r.order.subtotal)}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:12px"><span>IVA (${s.tax_rate}%)</span><span>${Sys.money(r.order.tax)}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:12px"><span>Propina (${s.tip_rate}%)</span><span>${Sys.money(r.order.tip)}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:18px;font-weight:800;margin-top:6px"><span>TOTAL</span><span>${Sys.money(r.order.total)}</span></div>
      ${r.qrDataUrl ? `<div style="text-align:center;margin-top:10px"><img src="${r.qrDataUrl}" style="width:104px;height:104px"><div style="font-size:10px;color:#64748b">Escanee para ver el detalle</div></div>` : ''}
      <div style="text-align:center;font-size:10px;color:#64748b;margin-top:8px">${Sys.esc(s.receipt_footer)}<br>Sysrest · power by 2026 · Agdala Ezequiel Hernandes</div>`;
    $('receiptPreview').dataset.orderId = orderId;
    Sys.openModal('modalReceipt');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

function printReceipt() {
  const id = $('receiptPreview').dataset.orderId;
  if (!id) return;
  const token = localStorage.getItem('sysrest_token') || '';
  const w = window.open(
    `/api/orders/${id}/receipt?print=1&token=${encodeURIComponent(token)}`,
    '_blank',
    'width=420,height=650'
  );
  if (!w) Sys.toast('Permita las ventanas emergentes para imprimir', 'warn');
}

async function sendReceipt() {
  const id = $('receiptPreview').dataset.orderId;
  const email = $('receiptEmail').value.trim();
  if (!id || !email) return Sys.toast('Ingrese el correo del cliente', 'warn');
  try {
    const r = await Sys.api(`/orders/${id}/send-receipt`, { method: 'POST', body: { email } });
    Sys.toast(r.message || 'Recibo enviado', 'success');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

/* ---------------- Gestión de menú ---------------- */
function renderMenuTable() {
  const tb = $('menuTable').querySelector('tbody');
  if (!menuItems.length) {
    tb.innerHTML = '<tr><td colspan="7"><div class="empty"><div class="e-ico">🍽️</div>No hay platos</div></td></tr>';
    return;
  }
  tb.innerHTML = menuItems.map((i) => `
    <tr>
      <td style="width:64px"><img src="${i.image_path || ''}" onerror="this.style.visibility='hidden'" style="width:46px;height:38px;object-fit:cover;border-radius:8px;background:#eef2f7"></td>
      <td><b>${Sys.esc(i.name)}</b><div class="small muted">${Sys.esc(i.description || '')}</div></td>
      <td class="small">${Sys.esc(i.category_name || '—')}</td>
      <td class="num">${Sys.money(i.price)}</td>
      <td class="small">${i.option_groups?.length ? i.option_groups.map((g) => Sys.esc(g.name)).join(', ') : '—'}</td>
      <td><span class="badge-pill ${i.active ? 'ready' : 'gray'}">${i.active ? 'Activo' : 'Inactivo'}</span></td>
      <td class="num nowrap">
        <button class="btn btn-ghost btn-sm" onclick="openItemModal(${i.id})" title="Editar plato">✏️</button>
        <button class="btn btn-soft btn-sm" onclick="openOptionsModal(${i.id})">⚙️</button>
        <button class="btn btn-danger btn-sm" onclick="deleteItem(${i.id})">🗑️</button>
      </td>
    </tr>`).join('');
}

function openItemModal(id = null) {
  editingItemId = id;
  const it = id ? menuItems.find((x) => x.id === id) : null;
  $('itemModalTitle').textContent = it ? 'Editar plato' : 'Nuevo plato';
  $('itName').value = it?.name || '';
  $('itDesc').value = it?.description || '';
  $('itPrice').value = it ? Number(it.price).toFixed(2) : '';
  $('itCat').innerHTML = '<option value="">— Sin categoría —</option>' +
    categories.map((c) => `<option value="${c.id}" ${it && it.category_id === c.id ? 'selected' : ''}>${Sys.esc(c.name)}</option>`).join('');
  $('itActive').checked = it ? !!it.active : true;
  $('itImage').value = it?.image_path || '';
  const prev = $('itPreview');
  if (it?.image_path) { prev.src = it.image_path; prev.classList.remove('hidden'); }
  else { prev.classList.add('hidden'); prev.removeAttribute('src'); }
  Sys.openModal('modalItem');
}

async function saveItem() {
  const body = {
    name: $('itName').value.trim(),
    description: $('itDesc').value.trim(),
    price: Number($('itPrice').value || 0),
    category_id: $('itCat').value || null,
    image_path: $('itImage').value || null,
    active: $('itActive').checked,
  };
  if (!body.name) return Sys.toast('El nombre es obligatorio', 'warn');
  try {
    if (editingItemId) await Sys.api(`/menu/items/${editingItemId}`, { method: 'PUT', body });
    else await Sys.api('/menu/items', { method: 'POST', body });
    Sys.toast(editingItemId ? 'Plato actualizado' : 'Plato creado', 'success');
    Sys.closeModal('modalItem');
    await loadMenu();
    renderPosItems();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

function handleFile(file) {
  if (!file.type.startsWith('image/')) return Sys.toast('Archivo no es una imagen', 'error');
  const fd = new FormData();
  fd.append('image', file);
  Sys.api('/menu/items/upload', { method: 'POST', body: fd })
    .then((r) => {
      $('itImage').value = r.path;
      const prev = $('itPreview');
      prev.src = r.path;
      prev.classList.remove('hidden');
      Sys.toast('Imagen cargada', 'success');
    })
    .catch((e) => Sys.toast(e.message, 'error'));
}

function deleteItem(id) {
  Sys.confirmDialog('¿Eliminar este plato del menú?', async () => {
    try { await Sys.api(`/menu/items/${id}`, { method: 'DELETE' }); Sys.toast('Plato eliminado', 'warn'); await loadMenu(); renderPosItems(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar plato');
}

/* Modal de opciones del plato (asignar grupos) */
async function openOptionsModal(itemId) {
  const item = menuItems.find((x) => x.id === itemId);
  if (!item) return;
  const allGroups = await Sys.api('/menu/items');
  const groups = [];
  for (const i of allGroups.items) {
    for (const g of i.option_groups) if (!groups.find((x) => x.id === g.id)) groups.push(g);
  }
  const box = $('optGroupsBox');
  const assigned = new Set((item.option_groups || []).map((g) => g.id));
  box.innerHTML = `
    <p class="muted small">Seleccione los grupos de opciones disponibles para <b>${Sys.esc(item.name)}</b></p>
    ${groups.map((g) => `
      <label class="opt-item ${assigned.has(g.id) ? 'sel' : ''}">
        <input type="checkbox" value="${g.id}" ${assigned.has(g.id) ? 'checked' : ''}>
        <span class="o-name">${Sys.esc(g.name)} ${g.required ? '<span class="req">obligatorio</span>' : ''}</span>
        <span class="o-price small muted">${g.choices?.length || 0} opciones</span>
      </label>`).join('')}`;

  const foot = $('modalOptions').querySelector('.modal-foot');
  foot.innerHTML = `
    <button class="btn btn-ghost" onclick="Sys.closeModal('modalOptions')">Cancelar</button>
    <button class="btn btn-primary" id="btnSaveItemGroups">💾 Guardar</button>`;
  $('btnSaveItemGroups').onclick = async () => {
    const ids = [...box.querySelectorAll('input:checked')].map((i) => Number(i.value));
    try {
      await Sys.api(`/menu/items/${itemId}/option-groups`, { method: 'PUT', body: { group_ids: ids } });
      Sys.toast('Opciones actualizadas', 'success');
      Sys.closeModal('modalOptions');
      await loadMenu();
    } catch (e) { Sys.toast(e.message, 'error'); }
  };
  $('optModalTitle').textContent = 'Opciones de ' + item.name;
  Sys.openModal('modalOptions');
}

/* ---------------- Pestaña de gestión ---------------- */
function renderMenuSection() {
  renderMenuTable();
  const tb = $('catTable').querySelector('tbody');
  tb.innerHTML = categories.map((c, i) => `
    <tr><td>${i + 1}</td><td><b>${Sys.esc(c.name)}</b></td>
      <td><span class="badge-pill ${c.active ? 'ready' : 'gray'}">${c.active ? 'Activa' : 'Inactiva'}</span></td>
      <td class="num nowrap">
        <button class="btn btn-ghost btn-sm" onclick="editCategory(${c.id})">✏️</button>
        <button class="btn btn-danger btn-sm" onclick="deleteCategory(${c.id})">🗑️</button>
      </td></tr>`).join('')
    || '<tr><td colspan="4"><div class="empty"><div class="e-ico">📂</div>Sin categorías</div></td></tr>';

  renderGroups();
  renderTablesTable();
}

function editCategory(id) {
  const c = categories.find((x) => x.id === id);
  openSimpleModal('Editar categoría', `
    <div class="field"><label>Nombre</label><input class="input" id="smVal" value="${Sys.esc(c.name)}"></div>
    <label class="switch"><input type="checkbox" id="smActive" ${c.active ? 'checked' : ''}><span class="track"></span> Activa</label>`,
    async (val) => {
      await Sys.api(`/menu/categories/${id}`, { method: 'PUT', body: { name: val, active: $('smActive').checked } });
    });
}
function deleteCategory(id) {
  Sys.confirmDialog('¿Eliminar esta categoría? Los platos quedarán sin categoría.', async () => {
    try { await Sys.api(`/menu/categories/${id}`, { method: 'DELETE' }); await loadCategories(); renderMenuSection(); renderPosCats(); renderPosItems(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar categoría');
}

function renderTablesTable() {
  const tb = $('tableTable').querySelector('tbody');
  if (!tb) return;
  tb.innerHTML = tables.map((t, i) => `
    <tr><td>${i + 1}</td><td><b>${Sys.esc(t.name)}</b></td>
      <td><span class="badge-pill ${t.active ? 'ready' : 'gray'}">${t.active ? 'Activa' : 'Inactiva'}</span></td>
      <td class="num nowrap">
        <button class="btn btn-ghost btn-sm" onclick="editTable(${t.id})">✏️</button>
        <button class="btn btn-danger btn-sm" onclick="deleteTable(${t.id})">🗑️</button>
      </td></tr>`).join('');
}
function editTable(id) {
  const t = tables.find((x) => x.id === id);
  openSimpleModal('Editar mesa', `
    <div class="field"><label>Nombre</label><input class="input" id="smVal" value="${Sys.esc(t.name)}"></div>
    <label class="switch"><input type="checkbox" id="smActive" ${t.active ? 'checked' : ''}><span class="track"></span> Activa</label>`,
    async (val) => { await Sys.api(`/menu/tables/${id}`, { method: 'PUT', body: { name: val, active: $('smActive').checked } }); });
}
function deleteTable(id) {
  Sys.confirmDialog('¿Eliminar esta mesa?', async () => {
    try { await Sys.api(`/menu/tables/${id}`, { method: 'DELETE' }); await loadTables(); renderMenuSection(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar mesa');
}

/* ---------------- Grupos de opciones ---------------- */
async function renderGroups() {
  const box = $('groupsList');
  if (!box) return;
  try {
    const r = await Sys.api('/menu/items');
    const groups = [];
    for (const i of r.items) for (const g of i.option_groups) if (!groups.find((x) => x.id === g.id)) groups.push(g);
    if (!groups.length) { box.innerHTML = '<div class="empty"><div class="e-ico">⚙️</div>Sin grupos. Cree uno para agregar opciones como rellenos de pupusa.</div>'; return; }
    box.innerHTML = groups.map((g) => `
      <div class="card" style="box-shadow:none">
        <div class="card-head" style="padding:12px 14px">
          <h3 style="font-size:14.5px">${Sys.esc(g.name)}</h3>
          <span class="badge-pill ${g.required ? 'ready' : 'gray'}">${g.required ? 'Obligatorio' : 'Opcional'}</span>
          <div class="spacer"></div>
          <button class="btn btn-ghost btn-sm" onclick="addChoice(${g.id})">➕ Opción</button>
          <button class="btn btn-danger btn-sm" onclick="deleteGroup(${g.id})">🗑️</button>
        </div>
        <div class="card-body tight">
          ${(g.choices || []).map((c) => `
            <div class="row" style="padding:6px 4px;border-bottom:1px solid var(--border)">
              <b style="flex:1">${Sys.esc(c.name)}</b>
              <span class="muted small">${c.price_delta ? '+' + Sys.money(c.price_delta) : 'sin costo'}</span>
              <button class="btn btn-ghost btn-sm" onclick="editChoice(${c.id},'${Sys.esc(c.name)}',${c.price_delta})">✏️</button>
              <button class="btn btn-danger btn-sm" onclick="deleteChoice(${c.id})">✕</button>
            </div>`).join('') || '<div class="muted small" style="padding:6px">Sin opciones</div>'}
        </div>
      </div>`).join('');
  } catch { /* ignore */ }
}

function openGroupModal() {
  openSimpleModal('Nuevo grupo de opciones', `
    <div class="field"><label>Nombre del grupo *</label><input class="input" id="smVal" placeholder="Ej: Relleno, Extras, Bebida..."></div>
    <label class="switch"><input type="checkbox" id="smReq"><span class="track"></span> Selección obligatoria</label>
    <label class="switch"><input type="checkbox" id="smMulti"><span class="track"></span> Permitir varias opciones</label>
    <div class="field"><label>Máximo de opciones (si multi)</label><input class="input" id="smMax" type="number" value="3" min="1"></div>`,
    async (val) => {
      await Sys.api('/menu/option-groups', {
        method: 'POST',
        body: { name: val, required: $('smReq').checked, multi_select: $('smMulti').checked, max_select: Number($('smMax').value || 1) },
      });
      Sys.toast('Grupo creado. Ahora asigne el grupo a un plato.', 'success');
    });
}
function deleteGroup(id) {
  Sys.confirmDialog('¿Eliminar este grupo de opciones?', async () => {
    try { await Sys.api(`/menu/option-groups/${id}`, { method: 'DELETE' }); await loadMenu(); renderGroups(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar grupo');
}
function addChoice(gid) {
  openSimpleModal('Nueva opción', `
    <div class="field"><label>Nombre *</label><input class="input" id="smVal" placeholder="Ej: Frijol con queso"></div>
    <div class="field"><label>Costo adicional</label><input class="input" id="smPrice" type="number" step="0.01" value="0"></div>`,
    async (val) => {
      await Sys.api(`/menu/option-groups/${gid}/choices`, { method: 'POST', body: { name: val, price_delta: Number($('smPrice').value || 0) } });
      await loadMenu(); renderGroups();
    });
}
function editChoice(id, name, delta) {
  openSimpleModal('Editar opción', `
    <div class="field"><label>Nombre</label><input class="input" id="smVal" value="${Sys.esc(name)}"></div>
    <div class="field"><label>Costo adicional</label><input class="input" id="smPrice" type="number" step="0.01" value="${delta}"></div>`,
    async (val) => {
      await Sys.api(`/menu/option-choices/${id}`, { method: 'PUT', body: { name: val, price_delta: Number($('smPrice').value || 0) } });
      await loadMenu(); renderGroups();
    });
}
function deleteChoice(id) {
  Sys.confirmDialog('¿Eliminar esta opción?', async () => {
    try { await Sys.api(`/menu/option-choices/${id}`, { method: 'DELETE' }); await loadMenu(); renderGroups(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar opción');
}

function fillAssignSelect() {
  const sel = $('assignItem');
  if (!sel) return;
  sel.innerHTML = menuItems.map((i) => `<option value="${i.id}">${Sys.esc(i.name)}</option>`).join('');
  renderAssignGroups();
}
async function renderAssignGroups() {
  const box = $('assignGroups');
  if (!box) return;
  const id = Number($('assignItem').value);
  const item = menuItems.find((x) => x.id === id);
  if (!item) { box.innerHTML = '<div class="muted small">Seleccione un plato</div>'; return; }
  const all = [];
  for (const i of menuItems) for (const g of i.option_groups) if (!all.find((x) => x.id === g.id)) all.push(g);
  if (!all.length) { box.innerHTML = '<div class="muted small">Cree grupos de opciones primero</div>'; return; }
  const assigned = new Set((item.option_groups || []).map((g) => g.id));
  box.innerHTML = all.map((g) => `
    <label class="opt-item ${assigned.has(g.id) ? 'sel' : ''}">
      <input type="checkbox" value="${g.id}" ${assigned.has(g.id) ? 'checked' : ''}>
      <span class="o-name">${Sys.esc(g.name)}</span>
      <span class="o-price small muted">${g.choices?.length || 0} opciones</span>
    </label>`).join('');
  box.querySelectorAll('input').forEach((inp) => {
    inp.onchange = async () => {
      const ids = [...box.querySelectorAll('input:checked')].map((i) => Number(i.value));
      try {
        await Sys.api(`/menu/items/${id}/option-groups`, { method: 'PUT', body: { group_ids: ids } });
        await loadMenu();
        Sys.toast('Asignación actualizada', 'success');
        renderAssignGroups();
      } catch (e) { Sys.toast(e.message, 'error'); }
    };
  });
}

/* ---------------- Ajustes ---------------- */
function loadSettingsForm() {
  const s = Sys.state.settings || {};
  $('setName').value = s.restaurant_name || '';
  $('setPhone').value = s.restaurant_phone || '';
  $('setAddress').value = s.restaurant_address || '';
  $('setTax').value = s.tax_rate ?? 0;
  $('setTip').value = s.tip_rate ?? 0;
  $('setCurrency').value = s.currency || '$';
  $('setFooter').value = s.receipt_footer || '';
  $('setReceiptSize').value = s.receipt_size || '80mm';
  $('setQr').checked = !!s.qr_enabled;
  $('smtpHost').value = s.smtp_host || '';
  $('smtpPort').value = s.smtp_port || 587;
  $('smtpUser').value = s.smtp_user || '';
  $('smtpFrom').value = s.smtp_from || '';
  $('smtpPass').value = '';
  $('smtpPass').placeholder = s.smtp_pass_set ? '•••••••• (guardada)' : '••••••••';
}

async function saveSettings() {
  const body = {
    restaurant_name: $('setName').value.trim(),
    restaurant_phone: $('setPhone').value.trim(),
    restaurant_address: $('setAddress').value.trim(),
    tax_rate: Number($('setTax').value || 0),
    tip_rate: Number($('setTip').value || 0),
    currency: $('setCurrency').value.trim() || '$',
    receipt_footer: $('setFooter').value.trim(),
    receipt_size: $('setReceiptSize').value,
    qr_enabled: $('setQr').checked,
  };
  try {
    await Sys.api('/settings', { method: 'PUT', body });
    await Sys.loadSettings();
    Sys.toast('Ajustes guardados', 'success');
    updateTotals();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

async function saveSmtp() {
  const body = {
    smtp_host: $('smtpHost').value.trim(),
    smtp_port: Number($('smtpPort').value || 587),
    smtp_user: $('smtpUser').value.trim(),
    smtp_from: $('smtpFrom').value.trim(),
  };
  const pass = $('smtpPass').value;
  if (pass) body.smtp_pass = pass;
  try {
    await Sys.api('/settings', { method: 'PUT', body });
    await Sys.loadSettings();
    Sys.toast('Configuración de correo guardada', 'success');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

/* ---------------- Usuarios ---------------- */
function renderUsersTable() {
  const tb = $('usersTable').querySelector('tbody');
  if (!tb || !waiters.length) return;
  tb.innerHTML = waiters.map((u) => `
    <tr>
      <td><b>${Sys.esc(u.username)}</b></td>
      <td>${Sys.esc(u.name)}</td>
      <td><span class="badge-pill ${u.role === 'admin' ? 'preparing' : 'gray'}">${u.role === 'admin' ? 'Administrador' : 'Mesero'}</span></td>
      <td><span class="badge-pill ${u.active ? 'ready' : 'cancelled'}">${u.active ? 'Activo' : 'Inactivo'}</span></td>
      <td class="num nowrap">
        <button class="btn btn-ghost btn-sm" onclick="editUser(${u.id})">✏️</button>
        <button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id})">🗑️</button>
      </td>
    </tr>`).join('');
}

function openUserModal(id = null) {
  editingUserId = id;
  const u = id ? waiters.find((x) => x.id === id) : null;
  $('userModalTitle').textContent = u ? 'Editar usuario' : 'Nuevo mesero';
  $('usUsername').value = u?.username || '';
  $('usUsername').disabled = !!u;
  $('usName').value = u?.name || '';
  $('usPass').value = '';
  $('usPass').placeholder = u ? 'Dejar vacío para no cambiar' : 'mínimo 4 caracteres';
  $('usRole').value = u?.role || 'waiter';
  $('userErr').classList.add('hidden');
  Sys.openModal('modalUser');
}

async function saveUser() {
  const err = $('userErr');
  err.classList.add('hidden');
  const body = {
    username: $('usUsername').value.trim(),
    name: $('usName').value.trim(),
    password: $('usPass').value,
    role: $('usRole').value,
  };
  if (!body.name || (!editingUserId && (!body.username || !body.password)))
    { err.textContent = 'Complete todos los campos obligatorios'; err.classList.remove('hidden'); return; }
  try {
    if (editingUserId) {
      const payload = { name: body.name, role: body.role };
      if (body.password) payload.password = body.password;
      await Sys.api(`/auth/users/${editingUserId}`, { method: 'PUT', body: payload });
    } else {
      await Sys.api('/auth/users', { method: 'POST', body });
    }
    Sys.toast(editingUserId ? 'Usuario actualizado' : 'Usuario creado', 'success');
    Sys.closeModal('modalUser');
    await loadWaiters();
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  }
}

function editUser(id) { openUserModal(id); }
function deleteUser(id) {
  Sys.confirmDialog('¿Eliminar este usuario?', async () => {
    try { await Sys.api(`/auth/users/${id}`, { method: 'DELETE' }); Sys.toast('Usuario eliminado', 'warn'); await loadWaiters(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar usuario');
}

/* ---------------- Backups ---------------- */
async function loadBackups() {
  try {
    const r = await Sys.api('/settings/backups');
    const tb = $('backupsTable').querySelector('tbody');
    if (!r.backups.length) {
      tb.innerHTML = '<tr><td colspan="4"><div class="empty"><div class="e-ico">💾</div>Sin respaldos. Cree uno para comenzar.</div></td></tr>';
      return;
    }
    tb.innerHTML = r.backups.map((b) => `
      <tr><td class="bold small">${Sys.esc(b.name)}</td>
        <td class="small muted">${new Date(b.created_at).toLocaleString('es-ES')}</td>
        <td class="num small">${(b.size / 1024).toFixed(1)} KB</td>
        <td class="num nowrap">
          <button class="btn btn-soft btn-sm" onclick="restoreBackup('${Sys.esc(b.name)}')">♻️ Restaurar</button>
          <button class="btn btn-danger btn-sm" onclick="deleteBackup('${Sys.esc(b.name)}')">🗑️</button>
        </td></tr>`).join('');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

async function createBackup() {
  try {
    const r = await Sys.api('/settings/backups', { method: 'POST' });
    Sys.toast(r.message, 'success');
    await loadBackups();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

function restoreBackup(name) {
  Sys.confirmDialog(
    `Restaurar "${name}" reemplazará todos los datos actuales. Se creará un respaldo de seguridad previo.`,
    async () => {
      try {
        const r = await Sys.api('/settings/backups/restore', { method: 'POST', body: { name } });
        Sys.toast(r.message || 'Restauración completada', 'success', 6000);
      } catch (e) { Sys.toast(e.message, 'error'); }
    }, 'Restaurar respaldo');
}
function deleteBackup(name) {
  Sys.confirmDialog(`¿Eliminar el respaldo "${name}"?`, async () => {
    try { await Sys.api(`/settings/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }); await loadBackups(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar respaldo');
}

/* ---------------- Modal simple ---------------- */
function openSimpleModal(title, bodyHtml, onSave) {
  $('simpleTitle').textContent = title;
  $('simpleBody').innerHTML = bodyHtml;
  simpleSaveHandler = onSave;
  Sys.openModal('modalSimple');
}
$('btnSimpleSave').onclick = async () => {
  if (!simpleSaveHandler) return;
  const btn = $('btnSimpleSave');
  btn.disabled = true;
  try {
    const val = ($('smVal')?.value || '').trim();
    if (!val) { Sys.toast('Complete el campo', 'warn'); return; }
    await simpleSaveHandler(val);
    Sys.closeModal('modalSimple');
    await loadMenu();
    await loadCategories();
    await loadTables();
    renderPosCats();
    renderPosItems();
    renderMenuSection();
  } catch (e) { Sys.toast(e.message, 'error'); }
  finally { btn.disabled = false; }
};

/* ---------------- Reportes ---------------- */
async function loadReports() {
  const box = $('reportBody');
  box.innerHTML = '<div class="empty"><div class="e-ico">⏳</div>Cargando reporte...</div>';
  try {
    const r = await Sys.api(`/reports/${reportPeriod}?offset=${reportOffset}`);
    const max = Math.max(...r.dailySeries.map((d) => d.total), 1);
    const methodLabel = { cash: '💵 Efectivo', card: '💳 Tarjeta', transfer: '🏦 Transferencia' };
    box.innerHTML = `
      <div class="grid grid-4">
        <div class="stat"><div class="stat-ico blue">🧾</div><div><div class="stat-val">${r.totals.orders}</div><div class="stat-lbl">Órdenes</div></div></div>
        <div class="stat"><div class="stat-ico green">💰</div><div><div class="stat-val">${Sys.money(r.totals.total)}</div><div class="stat-lbl">Ventas totales</div></div></div>
        <div class="stat"><div class="stat-ico orange">🎯</div><div><div class="stat-val">${Sys.money(r.averageTicket)}</div><div class="stat-lbl">Ticket promedio</div></div></div>
        <div class="stat"><div class="stat-ico purple">🏷️</div><div><div class="stat-val">${Sys.money(r.totals.tax + r.totals.tip)}</div><div class="stat-lbl">IVA + Propina</div></div></div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>📈 Ventas por día</h3><div class="spacer"></div><span class="muted small">${Sys.esc(r.start.slice(0, 10))} → ${Sys.esc(r.end.slice(0, 10))}</span></div>
          <div class="card-body">
            ${r.dailySeries.length ? `<div class="chart">${r.dailySeries.map((d) => `
              <div class="bar-wrap"><div class="bar" style="height:${Math.max(4, (d.total / max) * 100)}%"><span>${Sys.money(d.total)}</span></div>
              <div class="lbl"><strong>${d.orders}</strong>${d.day.slice(5)}</div></div>`).join('')}</div>` :
              '<div class="empty"><div class="e-ico">📉</div>Sin ventas en el período</div>'}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>💳 Métodos de pago</h3></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Método</th><th class="num">Órdenes</th><th class="num">Monto</th></tr></thead>
            <tbody>${r.byMethod.map((m) => `<tr><td>${methodLabel[m.method] || m.method}</td><td class="num">${m.count}</td><td class="num">${Sys.money(m.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted center">Sin datos</td></tr>'}</tbody>
            <tfoot><tr><th>Total</th><th class="num">${r.totals.orders}</th><th class="num">${Sys.money(r.totals.total)}</th></tr></tfoot>
          </table></div>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>🧑‍🍳 Ventas por mesero</h3></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Mesero</th><th class="num">Órdenes</th><th class="num">Monto</th></tr></thead>
            <tbody>${r.byWaiter.map((w) => `<tr><td>${Sys.esc(w.waiter || '—')}</td><td class="num">${w.count}</td><td class="num">${Sys.money(w.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted center">Sin datos</td></tr>'}</tbody>
          </table></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>🍽️ Platos más vendidos</h3></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Plato</th><th class="num">Cantidad</th><th class="num">Monto</th></tr></thead>
            <tbody>${r.topItems.map((t) => `<tr><td>${Sys.esc(t.name)}</td><td class="num">${t.qty}</td><td class="num">${Sys.money(t.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted center">Sin datos</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>🧾 Detalle de órdenes · ${Sys.esc(r.label)}</h3></div>
        <div class="table-wrap scroll-y max-h-420"><table class="tbl">
          <thead><tr><th>Código</th><th>Fecha</th><th>Mesa</th><th>Mesero</th><th>Método</th><th class="num">Subtotal</th><th class="num">IVA</th><th class="num">Propina</th><th class="num">Total</th></tr></thead>
          <tbody>${r.orders.map((o) => `<tr>
            <td class="bold">${Sys.esc(o.code)}</td><td class="small muted nowrap">${Sys.esc(o.created_at)}</td>
            <td>${Sys.esc(o.table_name || '—')}</td><td>${Sys.esc(o.waiter || '—')}</td>
            <td><span class="badge-pill ${o.payment_method}">${methodLabel[o.payment_method] || o.payment_method}</span></td>
            <td class="num">${Sys.money(o.subtotal)}</td><td class="num">${Sys.money(o.tax)}</td>
            <td class="num">${Sys.money(o.tip)}</td><td class="num">${Sys.money(o.total)}</td></tr>`).join('')
            || '<tr><td colspan="9" class="muted center">Sin órdenes pagadas</td></tr>'}</tbody>
        </table></div>
      </div>`;
  } catch (e) {
    box.innerHTML = `<div class="alert error">${Sys.esc(e.message)}</div>`;
  }
}

function exportCsv() {
  const token = localStorage.getItem('sysrest_token');
  window.open(`/api/reports/export/csv/${reportPeriod}?offset=${reportOffset}&token=${encodeURIComponent(token)}`, '_blank');
}
