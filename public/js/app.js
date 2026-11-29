/* ==========================================================================
   Sysrest — Utilidades compartidas (API, sesión, UI)
   power by 2026 · Agdala Ezequiel Hernandes
   ========================================================================== */
const API = '/api';

const Sys = (() => {
  const state = {
    user: null,
    settings: null,
    token: localStorage.getItem('sysrest_token') || '',
    currency: '$',
  };

  /* ---------- API ---------- */
  async function api(path, options = {}) {
    const opts = { method: 'GET', headers: {}, ...options };
    if (opts.body && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    if (state.token) opts.headers['Authorization'] = `Bearer ${state.token}`;
    const res = await fetch(API + path, opts);
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) data = await res.json().catch(() => null);
    else data = await res.text();
    if (!res.ok) {
      const msg = (data && data.error) || `Error ${res.status}`;
      if (res.status === 401 && state.token) {
        logout(true);
      }
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ---------- Sesión ---------- */
  async function login(username, password) {
    const r = await api('/auth/login', { method: 'POST', body: { username, password } });
    state.token = r.token;
    state.user = r.user;
    localStorage.setItem('sysrest_token', r.token);
    localStorage.setItem('sysrest_user', JSON.stringify(r.user));
    await loadSettings();
    return r.user;
  }

  function logout(silent = false) {
    state.token = '';
    state.user = null;
    localStorage.removeItem('sysrest_token');
    localStorage.removeItem('sysrest_user');
    if (!silent) location.reload();
  }

  function restoreUser() {
    try {
      const u = JSON.parse(localStorage.getItem('sysrest_user') || 'null');
      if (state.token && u) state.user = u;
    } catch { /* ignore */ }
    return state.user;
  }

  async function loadSettings() {
    try {
      const r = await api('/settings');
      state.settings = r.settings;
      state.currency = r.settings.currency || '$';
      document.querySelectorAll('[data-cur]').forEach((el) => {
        el.textContent = state.currency;
      });
    } catch {
      state.settings = state.settings || { currency: '$' };
    }
    return state.settings;
  }

  /* ---------- UI ---------- */
  function money(v) {
    const n = Number(v || 0);
    return `${state.currency}${n.toFixed(2)}`;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#039;' }[c])
    );
  }

  function toast(msg, type = 'info', ms = 3600) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      document.body.appendChild(box);
    }
    const icons = { success: '✅', error: '⛔', warn: '⚠️', info: 'ℹ️' };
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<span class="t-ico">${icons[type] || icons.info}</span><span>${esc(msg)}</span>`;
    box.appendChild(t);
    setTimeout(() => {
      t.style.transition = '.25s';
      t.style.opacity = '0';
      t.style.transform = 'translateX(20px)';
      setTimeout(() => t.remove(), 250);
    }, ms);
  }

  function openModal(id) {
    const m = document.getElementById(id);
    if (m) m.classList.add('open');
  }
  function closeModal(id) {
    const m = document.getElementById(id);
    if (m) m.classList.remove('open');
  }

  function confirmDialog(message, onConfirm, title = 'Confirmar') {
    const modal = document.createElement('div');
    modal.className = 'modal-back open';
    modal.innerHTML = `
      <div class="modal narrow">
        <div class="modal-head"><h3>⚠️ ${esc(title)}</h3></div>
        <div class="modal-body"><p style="margin:0">${esc(message)}</p></div>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-x>Cancelar</button>
          <button class="btn btn-danger" data-ok>Sí, continuar</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('[data-x]').onclick = () => modal.remove();
    modal.querySelector('[data-ok]').onclick = async () => {
      modal.remove();
      await onConfirm();
    };
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  /* ---------- Imágenes ---------- */
  function imgTag(path, alt, fallbackIcon = '🍽️') {
    if (path) return `<img src="${esc(path)}" alt="${esc(alt)}" loading="lazy" onerror="this.style.display='none'">`;
    return `<span>${fallbackIcon}</span>`;
  }

  /* ---------- Reloj ---------- */
  function timeAgo(iso) {
    const t = new Date(String(iso).replace(' ', 'T'));
    const diff = Math.floor((Date.now() - t.getTime()) / 1000);
    if (diff < 60) return 'hace instantes';
    if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
    return t.toLocaleDateString('es-ES');
  }

  function minutesSince(iso) {
    const t = new Date(String(iso).replace(' ', 'T'));
    return Math.floor((Date.now() - t.getTime()) / 60000);
  }

  /* ---------- Topbar común ---------- */
  function mountTopbar(title, subtitle, extras = '') {
    const el = document.getElementById('topbar');
    if (!el) return;
    el.innerHTML = `
      <button class="menu-toggle" onclick="document.querySelector('.sidebar').classList.toggle('open')">☰</button>
      <div>
        <h1>${esc(title)}</h1>
        <div class="sub">${esc(subtitle)}</div>
      </div>
      <div class="spacer"></div>
      ${extras}
      <div class="row" style="gap:9px">
        <span class="badge-pill gray" title="Sesión activa">👤 ${esc(state.user?.name || 'Invitado')}</span>
        <button class="btn btn-ghost btn-sm" onclick="Sys.logout()">🚪 Salir</button>
      </div>`;
  }

  async function guard(roles = null) {
    restoreUser();
    if (!state.token) {
      location.href = '/login.html';
      return false;
    }
    if (roles && state.user && !roles.includes(state.user.role)) {
      document.body.innerHTML = `<div class="login-wrap"><div class="login-card">
        <div class="login-logo">🔒</div>
        <h2>Acceso restringido</h2>
        <p class="tag">No tiene permisos para ver esta sección.</p>
        <a class="btn btn-primary btn-block btn-lg" href="/">Ir a Caja</a></div></div>`;
      return false;
    }
    await loadSettings();
    return true;
  }

  return {
    state, api, login, logout, restoreUser, loadSettings, money, esc, toast,
    openModal, closeModal, confirmDialog, imgTag, timeAgo, minutesSince,
    mountTopbar, guard,
  };
})();

window.Sys = Sys;
