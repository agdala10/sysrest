/* ==========================================================================
   Sysrest — Vista de mesero (tablet / celular)
   power by 2026 · Agdala Ezequiel Hernandes
   ========================================================================== */
const $ = (id) => document.getElementById(id);
let wItems = [], wCats = [], wTables = [];
let wCart = [];
let wCat = 'all';
let wCurrentOrder = null; // {id, code, status}
let notifiedOrders = new Set();

function togglePwd() {
  const p = $('password');
  p.type = p.type === 'password' ? 'text' : 'password';
}

/* ---------------- Login ---------------- */
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('loginError');
  err.classList.add('hidden');
  $('loginBtn').disabled = true;
  $('loginBtn').textContent = '⏳ Entrando...';
  try {
    await Sys.login($('username').value.trim(), $('password').value);
    await startApp();
  } catch (e2) {
    err.textContent = e2.message;
    err.classList.remove('hidden');
    $('loginBtn').disabled = false;
    $('loginBtn').textContent = '🔓 Entrar';
  }
});

/* ---------------- Init ---------------- */
(async function init() {
  Sys.restoreUser();
  if (Sys.state.token) {
    try {
      await Sys.loadSettings();
      const me = await Sys.api('/auth/me');
      Sys.state.user = me.user;
      await startApp();
    } catch {
      Sys.logout(true);
      $('loginView').classList.remove('hidden');
    }
  }
})();

async function startApp() {
  $('loginView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  Sys.mountTopbar('Mesero', 'Tome su pedido y envíelo a cocina', `<span class="badge-pill gray" id="wClock"></span><button class="btn btn-soft btn-sm" id="btnEnableNotif">🔔 Activar avisos</button>`);
  const notifBtn = $('btnEnableNotif');
  if (notifBtn) {
    const updateNotifBtn = () => {
      if (!('Notification' in window)) { notifBtn.style.display = 'none'; return; }
      if (Notification.permission === 'granted') {
        notifBtn.textContent = '🔔 Avisos activos';
        notifBtn.classList.remove('btn-soft');
        notifBtn.classList.add('btn-ghost');
      }
    };
    updateNotifBtn();
    notifBtn.onclick = async () => {
      if (!('Notification' in window)) return Sys.toast('Este dispositivo no soporta notificaciones', 'warn');
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        Sys.toast('Avisos activados: le avisaremos cuando su orden esté lista', 'success');
        updateNotifBtn();
      } else {
        Sys.toast('Permiso de notificaciones denegado. Se usará el aviso en pantalla y sonido.', 'warn');
      }
    };
  }
  const tick = () => {
    const c = $('wClock');
    if (c) c.textContent = '🕒 ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };
  tick(); setInterval(tick, 30000);

  await loadAll();
  renderTables();
  renderCats();
  renderItems();
  renderCart();
  bindUI();
  listenEvents();
  loadMyOrders();
}

async function loadAll() {
  const [cats, items, tabs] = await Promise.all([
    Sys.api('/menu/categories'),
    Sys.api('/menu/items?active=1'),
    Sys.api('/menu/tables'),
  ]);
  wCats = cats.categories || [];
  wItems = items.items || [];
  wTables = tabs.tables || [];
  $('wTable').innerHTML = '<option value="">— Sin mesa —</option>' +
    wTables.filter((t) => t.active).map((t) => `<option value="${t.id}">${Sys.esc(t.name)}</option>`).join('');
}

/* ---------------- UI ---------------- */
function bindUI() {
  document.querySelectorAll('.nav a[data-wview]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      const v = a.dataset.wview;
      document.querySelectorAll('.nav a[data-wview]').forEach((x) => x.classList.toggle('active', x === a));
      ['tables', 'order', 'status'].forEach((x) => $('wview-' + x).classList.toggle('hidden', x !== v));
      if (v === 'status') loadMyOrders();
    };
  });

  $('btnGoOrder').onclick = () => {
    switchView('order');
    renderItems();
  };
  $('btnBackTables').onclick = () => switchView('tables');
  $('wSearch').addEventListener('input', renderItems);
  $('wCats').addEventListener('click', (e) => {
    const c = e.target.closest('.cat-chip');
    if (!c) return;
    wCat = c.dataset.cat;
    document.querySelectorAll('#wCats .cat-chip').forEach((x) => x.classList.toggle('active', x === c));
    renderItems();
  });
  $('wClear').onclick = () => { wCart = []; renderCart(); };
  $('btnSendOrder').onclick = sendOrder;
}

function switchView(v) {
  document.querySelectorAll('.nav a[data-wview]').forEach((x) => x.classList.toggle('active', x.dataset.wview === v));
  ['tables', 'order', 'status'].forEach((x) => $('wview-' + x).classList.toggle('hidden', x !== v));
}

/* ---------------- Mesas ---------------- */
function renderTables() {
  const active = wTables.filter((t) => t.active);
  $('tableGrid').innerHTML = active.map((t) => `
    <button class="table-btn" data-table="${t.id}">
      <span class="tb-ico">🪑</span>${Sys.esc(t.name)}
    </button>`).join('');
  $('tableGrid').querySelectorAll('.table-btn').forEach((b) => {
    b.onclick = () => {
      $('wTable').value = b.dataset.table;
      document.querySelectorAll('.table-btn').forEach((x) => x.classList.toggle('active', x === b));
      Sys.toast(`Mesa ${wTables.find((t) => t.id === Number(b.dataset.table)).name} seleccionada`, 'success', 1400);
      switchView('order');
      renderItems();
    };
  });
}

/* ---------------- Menú ---------------- */
function renderCats() {
  $('wCats').innerHTML =
    `<button class="cat-chip ${wCat === 'all' ? 'active' : ''}" data-cat="all">🍽️ Todo</button>` +
    wCats.filter((c) => c.active).map((c) =>
      `<button class="cat-chip ${wCat === String(c.id) ? 'active' : ''}" data-cat="${c.id}">${Sys.esc(c.name)}</button>`
    ).join('');
}

function renderItems() {
  const q = ($('wSearch').value || '').toLowerCase().trim();
  let list = wItems.filter((i) => i.active);
  if (wCat !== 'all') list = list.filter((i) => String(i.category_id) === wCat);
  if (q) list = list.filter((i) => (i.name + ' ' + (i.description || '')).toLowerCase().includes(q));

  if (!list.length) {
    $('wItems').innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="e-ico">🔍</div>No hay platos disponibles</div>';
    return;
  }
  $('wItems').innerHTML = list.map((i) => `
    <div class="item-card" data-item="${i.id}">
      <div class="item-img">${Sys.imgTag(i.image_path, i.name, '🍽️')}</div>
      <div class="item-info">
        <div class="item-name">${Sys.esc(i.name)}</div>
        ${i.description ? `<div class="item-desc">${Sys.esc(i.description)}</div>` : ''}
        ${i.option_groups?.length ? `<div class="item-opts">⚙️ Elija sus opciones</div>` : ''}
        <div class="item-price">${Sys.money(i.price)}</div>
      </div>
    </div>`).join('');

  $('wItems').querySelectorAll('.item-card').forEach((c) => {
    c.onclick = () => {
      const item = wItems.find((x) => String(x.id) === c.dataset.item);
      openOptions(item);
    };
  });
}

/* ---------------- Opciones ---------------- */
function openOptions(item) {
  if (!item.option_groups?.length) {
    addToCart(item, [], 1, '');
    return;
  }
  $('mOptsTitle').textContent = item.name;
  $('mOptsBody').innerHTML = item.option_groups.map((g) => `
    <div class="opt-group" data-gid="${g.id}">
      <h4>${Sys.esc(g.name)} ${g.required ? '<span class="req">Obligatorio</span>' : ''}
        ${g.multi_select ? `<span class="req" style="background:#eaf1ff;color:#1f52bd">Hasta ${g.max_select}</span>` : ''}</h4>
      <div class="opt-list">
        ${g.choices.filter((c) => c.active !== 0).map((c) => `
          <label class="opt-item" data-price="${c.price_delta}" data-name="${Sys.esc(c.name)}">
            <input type="${g.multi_select ? 'checkbox' : 'radio'}" name="wg${g.id}">
            <span class="o-name">${Sys.esc(c.name)}</span>
            <span class="o-price">${c.price_delta ? '+' + Sys.money(c.price_delta) : 'incluido'}</span>
          </label>`).join('')}
      </div>
    </div>`).join('') + `
    <div class="row">
      <div class="field"><label>Cantidad</label>
        <div class="qty-stepper"><button onclick="decW()">−</button><span id="wQty">1</span><button onclick="incW()">+</button></div>
      </div>
      <div class="field flex-1"><label>Notas</label><input class="input" id="wOptNotes" placeholder="Ej: sin cebolla"></div>
    </div>`;

  $('mOptsBody').querySelectorAll('.opt-item').forEach((el) => {
    const input = el.querySelector('input');
    // 'change' entrega el estado final; el navegador gestiona exclusividad de radios por name.
    input.onchange = () => {
      const gid = Number(el.closest('.opt-group').dataset.gid);
      const g = item.option_groups.find((x) => x.id === gid);
      if (g && g.multi_select && input.checked) {
        const checked = $('mOptsBody').querySelectorAll(`.opt-group[data-gid="${gid}"] input:checked`);
        if (checked.length > g.max_select) {
          input.checked = false;
          Sys.toast(`Máximo ${g.max_select} opciones`, 'warn');
        }
      }
      $('mOptsBody').querySelectorAll('.opt-item').forEach((o) =>
        o.classList.toggle('sel', !!o.querySelector('input').checked)
      );
    };
  });

  $('mOptsFoot').innerHTML = `
    <button class="btn btn-ghost" onclick="Sys.closeModal('modalOpts')">Cancelar</button>
    <button class="btn btn-primary" id="btnAddOpts">✓ Agregar</button>`;
  $('btnAddOpts').onclick = () => {
    const chosen = [];
    let missing = null;
    for (const g of item.option_groups) {
      const picked = $('mOptsBody').querySelectorAll(`.opt-group[data-gid="${g.id}"] input:checked`);
      if (g.required && picked.length === 0 && !missing) missing = g;
      picked.forEach((inp) => {
        const li = inp.closest('.opt-item');
        chosen.push({ name: li.dataset.name, price_delta: Number(li.dataset.price || 0) });
      });
    }
    if (missing) return Sys.toast(`Debe elegir: ${missing.name}`, 'warn');
    addToCart(item, chosen, Number($('wQty').textContent), $('wOptNotes').value.trim());
    Sys.closeModal('modalOpts');
  };
  Sys.openModal('modalOpts');
}

function incW() { $('wQty').textContent = Number($('wQty').textContent) + 1; }
function decW() { const e = $('wQty'); if (Number(e.textContent) > 1) e.textContent = Number(e.textContent) - 1; }

/* ---------------- Carrito ---------------- */
function addToCart(item, options, qty, notes) {
  const key = JSON.stringify([item.id, options.map((o) => o.name), notes]);
  const found = wCart.find((l) => l.key === key);
  if (found) found.quantity += qty;
  else wCart.push({
    key, item_id: item.id, name: item.name, price: Number(item.price),
    options, quantity: qty, notes: notes || '',
  });
  renderCart();
  Sys.toast(`${item.name} agregado`, 'success', 1500);
}

function renderCart() {
  const el = $('wCart');
  if (!wCart.length) {
    el.innerHTML = '<div class="empty"><div class="e-ico">🛒</div>Agregue platos al pedido</div>';
    updateTotals();
    return;
  }
  el.innerHTML = wCart.map((l, i) => {
    const unit = l.price + l.options.reduce((s, o) => s + Number(o.price_delta || 0), 0);
    return `
      <div class="cart-line">
        <div class="cart-qty">${l.quantity}</div>
        <div style="flex:1;min-width:0">
          <div class="cart-name">${Sys.esc(l.name)}</div>
          ${l.options.map((o) => `<div class="cart-opts">• ${Sys.esc(o.name)}${o.price_delta ? ' (+' + Sys.money(o.price_delta) + ')' : ''}</div>`).join('')}
          ${l.notes ? `<div class="cart-opts">📝 ${Sys.esc(l.notes)}</div>` : ''}
          <div class="row" style="gap:5px;margin-top:5px">
            <button class="btn btn-ghost btn-sm" onclick="wQty(${i},-1)">−</button>
            <button class="btn btn-ghost btn-sm" onclick="wQty(${i},1)">+</button>
            <button class="btn btn-danger btn-sm" onclick="wDel(${i})">🗑️</button>
          </div>
        </div>
        <div class="cart-amt">${Sys.money(unit * l.quantity)}</div>
      </div>`;
  }).join('');
  updateTotals();
}

function wQty(i, d) {
  wCart[i].quantity += d;
  if (wCart[i].quantity < 1) wCart.splice(i, 1);
  renderCart();
}
function wDel(i) { wCart.splice(i, 1); renderCart(); }

function updateTotals() {
  const st = Sys.state.settings || {};
  const taxRate = Number(st.tax_rate || 0) / 100;
  const tipRate = Number(st.tip_rate || 0) / 100;
  const subtotal = wCart.reduce((s, l) => {
    const unit = l.price + l.options.reduce((a, o) => a + Number(o.price_delta || 0), 0);
    return s + unit * l.quantity;
  }, 0);
  $('wTaxPct').textContent = st.tax_rate || 0;
  $('wTipPct').textContent = st.tip_rate || 0;
  $('wSubtotal').textContent = Sys.money(subtotal);
  $('wTax').textContent = Sys.money(subtotal * taxRate);
  $('wTip').textContent = Sys.money(subtotal * tipRate);
  $('wTotal').textContent = Sys.money(subtotal * (1 + taxRate + tipRate));
}

/* ---------------- Envío ---------------- */
async function sendOrder() {
  if (!wCart.length) return Sys.toast('Agregue al menos un plato', 'warn');
  try {
    const payload = {
      table_id: $('wTable').value || null,
      order_type: $('wType').value,
      notes: $('wNotes').value.trim() || null,
      items: wCart.map((l) => ({
        item_id: l.item_id, quantity: l.quantity, notes: l.notes || null,
        options: l.options.map((o) => ({ name: o.name, price_delta: o.price_delta })),
      })),
    };
    const r = await Sys.api('/orders', { method: 'POST', body: payload });
    wCart = [];
    $('wNotes').value = '';
    renderCart();
    wCurrentOrder = { id: r.order.id, code: r.order.code, status: r.order.status };
    Sys.toast(`Pedido ${r.order.code} enviado a la cocina 🔥`, 'success');
    switchView('status');
    loadMyOrders();
  } catch (e) { Sys.toast(e.message, 'error'); }
}

/* ---------------- Estado / notificaciones ---------------- */
async function loadMyOrders() {
  try {
    const r = await Sys.api('/orders?mine=1&limit=30');
    const list = r.orders || [];
    const open = list.filter((o) => ['pending', 'preparing', 'ready'].includes(o.status));
    const badge = $('notifyBadge');
    const readyCount = open.filter((o) => o.status === 'ready').length;
    badge.textContent = readyCount;
    badge.style.display = readyCount ? '' : 'none';

    if (!list.length) {
      $('statusList').innerHTML = '<div class="card"><div class="empty"><div class="e-ico">📋</div>Ud. aún no tiene pedidos</div></div>';
      return;
    }
    const st = { pending: ['🕒 En espera', 'pending'], preparing: ['🔥 Preparando', 'preparing'], ready: ['✅ Lista para recoger', 'ready'], paid: ['💰 Pagada', 'paid'], cancelled: ['✕ Anulada', 'cancelled'] };
    $('statusList').innerHTML = list.map((o) => {
      const [lbl, cls] = st[o.status] || [o.status, 'gray'];
      return `
        <div class="card">
          <div class="card-body row">
            <div class="stat-ico ${o.status === 'ready' ? 'green' : 'blue'}" style="width:46px;height:46px;border-radius:12px;display:grid;place-items:center;font-size:20px;background:${o.status === 'ready' ? 'var(--ok-soft)' : 'var(--brand-soft)'};color:${o.status === 'ready' ? '#1e8449' : 'var(--brand-dark)'}">
              ${o.status === 'ready' ? '🔔' : '🧾'}
            </div>
            <div style="flex:1;min-width:0">
              <div class="row"><b style="font-size:16px">${Sys.esc(o.code)}</b><span class="badge-pill ${cls}">${lbl}</span></div>
              <div class="small muted">${o.items.reduce((s, i) => s + i.quantity, 0)} artículo(s) · ${Sys.esc(o.table_name)} · ${Sys.esc(o.created_at)}</div>
            </div>
            <div class="bold">${Sys.money(o.total)}</div>
          </div>
          ${o.status === 'ready' ? `<div class="card-body" style="padding-top:0"><div class="alert success">✅ ¡Su orden está lista! Pase a la caja para el cobro.</div></div>` : ''}
        </div>`;
    }).join('');
  } catch (e) { Sys.toast(e.message, 'error'); }
}

function listenEvents() {
  const token = localStorage.getItem('sysrest_token');
  const es = new EventSource(`/api/orders/events?token=${encodeURIComponent(token || '')}`);
  es.addEventListener('order:ready', (ev) => {
    let o = null;
    try { o = JSON.parse(ev.data); } catch { return; }
    if (o.waiter_id !== Sys.state.user?.id) return;
    if (!notifiedOrders.has(o.id)) {
      notifiedOrders.add(o.id);
      notify(`🔔 Orden ${o.code} lista`, `Su orden para ${o.table_name} está lista para recoger.`);
      Sys.toast(`¡Orden ${o.code} lista para recoger!`, 'success', 8000);
    }
    loadMyOrders();
  });
  es.addEventListener('order:new', loadMyOrders);
  es.addEventListener('order:update', loadMyOrders);
  es.addEventListener('order:paid', loadMyOrders);
  es.onerror = () => { es.close(); setTimeout(listenEvents, 5000); };
}

function notify(title, body) {
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') Notification.requestPermission();
    if (Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/favicon.ico', tag: 'sysrest-ready' });
    }
  } catch { /* ignore */ }
  // Sonido de alerta
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine'; osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.start(); osc.stop(ctx.currentTime + 0.6);
  } catch { /* ignore */ }
}
