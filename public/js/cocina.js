/* ==========================================================================
   Sysrest — Pantalla de cocina (KDS)
   power by 2026 · Agdala Ezequiel Hernandes
   ========================================================================== */
const $ = (id) => document.getElementById(id);
let kdsOrders = [];
let lastReadyIds = new Set();
let soundOn = true;

(async function init() {
  if (!(await Sys.guard())) return;
  Sys.mountTopbar('Cocina', 'Pedidos en tiempo real', `<span class="badge-pill gray" id="liveBadge">🟢 En vivo</span>`);
  const tick = () => {
    const c = $('kdsClock');
    if (c) c.textContent = '🕒 ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };
  tick(); setInterval(tick, 30000);

  $('btnRefresh').onclick = loadOrders;
  $('soundToggle').onchange = (e) => (soundOn = e.target.checked);
  await loadOrders();
  listenEvents();
  setInterval(loadOrders, 30000); // respaldo por si se pierde la conexión
})();

async function loadOrders() {
  try {
    const r = await Sys.api('/orders?status=open');
    kdsOrders = (r.orders || []).filter((o) => ['pending', 'preparing', 'ready'].includes(o.status));
    render();
    checkNewReady();
  } catch (e) { /* ignore en reconexión */ }
}

function render() {
  const groups = {
    new: kdsOrders.filter((o) => o.status === 'pending'),
    prep: kdsOrders.filter((o) => o.status === 'preparing'),
    ready: kdsOrders.filter((o) => o.status === 'ready'),
  };
  $('cntNew').textContent = groups.new.length;
  $('cntPrep').textContent = groups.prep.length;
  $('cntReady').textContent = groups.ready.length;

  $('colNew').innerHTML = groups.new.map(card).join('') || emptyBox('Sin pedidos nuevos');
  $('colPrep').innerHTML = groups.prep.map(card).join('') || emptyBox('Nada en preparación');
  $('colReady').innerHTML = groups.ready.map(card).join('') || emptyBox('Sin órdenes listas');

  $('colNew').querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => act(btn));
  $('colPrep').querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => act(btn));
  $('colReady').querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => act(btn));
}

function emptyBox(t) {
  return `<div class="empty" style="padding:26px 10px"><div class="e-ico">🍽️</div><div class="small">${t}</div></div>`;
}

function card(o) {
  const mins = Sys.minutesSince(o.created_at);
  const late = mins >= 15;
  const items = o.items.map((i) => `
    <div class="kds-item">
      <span class="q">${i.quantity}×</span>
      <span><b>${Sys.esc(i.item_name)}</b>
        ${i.options.map((op) => `<span class="o">↳ ${Sys.esc(op.choice_name)}</span>`).join('')}
        ${i.notes ? `<span class="o">📝 ${Sys.esc(i.notes)}</span>` : ''}
      </span>
    </div>`).join('');
  const buttons =
    o.status === 'pending'
      ? `<button class="btn btn-primary btn-sm" data-act="preparing" data-id="${o.id}">🔥 Comenzar</button>`
      : o.status === 'preparing'
      ? `<button class="btn btn-success btn-sm" data-act="ready" data-id="${o.id}">✅ Orden lista</button>`
      : `<button class="btn btn-soft btn-sm" data-act="served" data-id="${o.id}">🍽️ Entregada</button>`;
  return `
    <div class="kds-card ${o.status}">
      <div class="kds-top">
        <span class="kds-code">${Sys.esc(o.code)}</span>
        <span class="badge-pill gray">${Sys.esc(o.table_name)}</span>
        <span class="badge-pill gray">${Sys.esc(o.waiter_name)}</span>
        <div class="spacer" style="flex:1"></div>
        <span class="timer ${late ? 'late' : ''}">⏱ ${mins} min</span>
      </div>
      ${o.notes ? `<div class="kds-note">📝 ${Sys.esc(o.notes)}</div>` : ''}
      <div class="kds-items">${items}</div>
      <div class="kds-actions">${buttons}</div>
    </div>`;
}

async function act(btn) {
  const status = btn.dataset.act;
  const id = Number(btn.dataset.id);
  btn.disabled = true;
  try {
    await Sys.api(`/orders/${id}/status`, { method: 'PUT', body: { status } });
    Sys.toast(
      status === 'preparing' ? '🔥 Preparación iniciada' :
      status === 'ready' ? '✅ Orden marcada como lista' : '🍽️ Orden entregada',
      'success', 2000
    );
    await loadOrders();
  } catch (e) {
    Sys.toast(e.message, 'error');
    btn.disabled = false;
  }
}

function checkNewReady() {
  if (!soundOn) return;
  const newly = kdsOrders.filter((o) => o.status === 'ready' && !lastReadyIds.has(o.id));
  if (newly.length) {
    newly.forEach((o) => lastReadyIds.add(o.id));
    beep();
  }
}

function listenEvents() {
  const token = localStorage.getItem('sysrest_token');
  const es = new EventSource(`/api/orders/events?token=${encodeURIComponent(token || '')}`);
  es.addEventListener('order:new', () => {
    loadOrders();
    beep(0.25);
  });
  es.addEventListener('order:update', loadOrders);
  es.addEventListener('order:ready', () => { loadOrders(); beep(); });
  es.onerror = () => { es.close(); setTimeout(listenEvents, 4000); };
}

function beep(vol = 0.35) {
  if (!soundOn) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notes = [660, 880];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'square'; osc.frequency.value = f;
      const t0 = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
      osc.start(t0); osc.stop(t0 + 0.18);
    });
  } catch { /* ignore */ }
}
