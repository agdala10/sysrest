/* ==========================================================================
   Sysrest — Página de Ajustes standalone (acceso rápido)
   power by 2026 · Agdala Ezequiel Hernandes
   ========================================================================== */
const $ = (id) => document.getElementById(id);

(async function init() {
  if (!(await Sys.guard(['admin']))) return;
  Sys.mountTopbar('Ajustes', 'Configuración del sistema', `<a class="btn btn-ghost btn-sm" href="/">← Ir a Caja</a>`);
  loadSettingsForm();
  loadBackups();
  loadUsers();
})();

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
  $('smtpPass').placeholder = s.smtp_pass_set ? '•••••••• (guardada)' : '••••••••';
}

$('btnSaveSettings').onclick = async () => {
  try {
    await Sys.api('/settings', {
      method: 'PUT',
      body: {
        restaurant_name: $('setName').value.trim(),
        restaurant_phone: $('setPhone').value.trim(),
        restaurant_address: $('setAddress').value.trim(),
        tax_rate: Number($('setTax').value || 0),
        tip_rate: Number($('setTip').value || 0),
        currency: $('setCurrency').value.trim() || '$',
        receipt_footer: $('setFooter').value.trim(),
        receipt_size: $('setReceiptSize').value,
        qr_enabled: $('setQr').checked,
      },
    });
    await Sys.loadSettings();
    Sys.toast('Ajustes guardados', 'success');
  } catch (e) { Sys.toast(e.message, 'error'); }
};

$('btnSaveSmtp').onclick = async () => {
  const body = {
    smtp_host: $('smtpHost').value.trim(),
    smtp_port: Number($('smtpPort').value || 587),
    smtp_user: $('smtpUser').value.trim(),
    smtp_from: $('smtpFrom').value.trim(),
  };
  if ($('smtpPass').value) body.smtp_pass = $('smtpPass').value;
  try {
    await Sys.api('/settings', { method: 'PUT', body });
    await Sys.loadSettings();
    Sys.toast('Configuración de correo guardada', 'success');
  } catch (e) { Sys.toast(e.message, 'error'); }
};

async function loadUsers() {
  try {
    const r = await Sys.api('/auth/users');
    $('usersTable').querySelector('tbody').innerHTML = r.users.map((u) => `
      <tr><td><b>${Sys.esc(u.username)}</b></td><td>${Sys.esc(u.name)}</td>
      <td><span class="badge-pill ${u.role === 'admin' ? 'preparing' : 'gray'}">${u.role === 'admin' ? 'Admin' : 'Mesero'}</span></td>
      <td><span class="badge-pill ${u.active ? 'ready' : 'cancelled'}">${u.active ? 'Activo' : 'Inactivo'}</span></td>
      <td class="num nowrap">
        <button class="btn btn-ghost btn-sm" onclick="toggleUser(${u.id},${u.active ? 0 : 1})">${u.active ? '🚫' : '✅'}</button>
        <button class="btn btn-danger btn-sm" onclick="delUser(${u.id})">🗑️</button>
      </td></tr>`).join('');
  } catch { /* ignore */ }
}

function toggleUser(id, active) {
  Sys.api(`/auth/users/${id}`, { method: 'PUT', body: { active: !!active } })
    .then(() => { Sys.toast('Usuario actualizado', 'success'); loadUsers(); })
    .catch((e) => Sys.toast(e.message, 'error'));
}
function delUser(id) {
  Sys.confirmDialog('¿Eliminar este usuario?', async () => {
    try { await Sys.api(`/auth/users/${id}`, { method: 'DELETE' }); Sys.toast('Usuario eliminado', 'warn'); loadUsers(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar usuario');
}

$('btnChangePwd').onclick = async () => {
  const current = $('pwdCurrent').value;
  const n1 = $('pwdNew').value;
  const n2 = $('pwdNew2').value;
  if (!current || !n1) return Sys.toast('Complete todos los campos', 'warn');
  if (n1 !== n2) return Sys.toast('Las contraseñas nuevas no coinciden', 'warn');
  if (n1.length < 4) return Sys.toast('La nueva contraseña debe tener al menos 4 caracteres', 'warn');
  try {
    await Sys.api('/settings/admin-password', { method: 'POST', body: { currentPassword: current, newPassword: n1 } });
    Sys.toast('Contraseña actualizada', 'success');
    $('pwdCurrent').value = ''; $('pwdNew').value = ''; $('pwdNew2').value = '';
  } catch (e) { Sys.toast(e.message, 'error'); }
};

async function loadBackups() {  try {
    const r = await Sys.api('/settings/backups');
    const tb = $('backupsTable').querySelector('tbody');
    tb.innerHTML = r.backups.length ? r.backups.map((b) => `
      <tr><td class="bold small">${Sys.esc(b.name)}</td>
        <td class="small muted">${new Date(b.created_at).toLocaleString('es-ES')}</td>
        <td class="num small">${(b.size / 1024).toFixed(1)} KB</td>
        <td class="num nowrap">
          <button class="btn btn-soft btn-sm" onclick="restore('${Sys.esc(b.name)}')">♻️ Restaurar</button>
          <button class="btn btn-danger btn-sm" onclick="delBackup('${Sys.esc(b.name)}')">🗑️</button>
        </td></tr>`).join('')
      : '<tr><td colspan="4"><div class="empty"><div class="e-ico">💾</div>Sin respaldos</div></td></tr>';
  } catch (e) { Sys.toast(e.message, 'error'); }
}

$('btnBackup').onclick = async () => {
  try {
    const r = await Sys.api('/settings/backups', { method: 'POST' });
    Sys.toast(r.message, 'success');
    loadBackups();
  } catch (e) { Sys.toast(e.message, 'error'); }
};

function restore(name) {
  Sys.confirmDialog(`Restaurar "${name}" reemplazará los datos actuales. Se guardará un respaldo previo.`, async () => {
    try {
      const r = await Sys.api('/settings/backups/restore', { method: 'POST', body: { name } });
      Sys.toast(r.message || 'Restauración completada', 'success', 6000);
    } catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Restaurar respaldo');
}
function delBackup(name) {
  Sys.confirmDialog(`¿Eliminar "${name}"?`, async () => {
    try { await Sys.api(`/settings/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }); loadBackups(); }
    catch (e) { Sys.toast(e.message, 'error'); }
  }, 'Eliminar respaldo');
}
