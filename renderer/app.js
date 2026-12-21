const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
let profiles = [];
let running = false;
let currentDialogAction = null;
let armedDelete = '';

const pageInfo = {
  dashboard: ['Dashboard', 'Pantau dan kendalikan koneksi'],
  profiles: ['Profiles', 'Impor dan pilih konfigurasi YAML/OVPN'],
  ssh: ['Akun SSH', 'Buat profil SSH langsung untuk Mihomo'],
  logs: ['Log Koneksi', 'Informasi dari Mihomo core'],
  settings: ['Pengaturan', 'Atur proxy dan port lokal'],
};

function toast(message, error = false) {
  const el = $('#toast'); el.textContent = message; el.className = `show${error ? ' error' : ''}`;
  setTimeout(() => { el.className = ''; }, 3200);
}

function navigate(name) {
  $$('.nav').forEach((x) => x.classList.toggle('active', x.dataset.page === name));
  $$('.page').forEach((x) => x.classList.toggle('active', x.id === name));
  $('#pageTitle').textContent = pageInfo[name][0]; $('#pageSubtitle').textContent = pageInfo[name][1];
  if (name === 'logs') refreshLogs();
}

$$('.nav').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.page)));

async function refreshProfiles() {
  profiles = await window.appApi.listProfiles();
  const list = $('#profileList'); list.innerHTML = '';
  if (!profiles.length) list.innerHTML = '<p class="profile-meta">Belum ada profil. Impor melalui tombol di atas.</p>';
  for (const item of profiles) {
    const row = document.createElement('div'); row.className = `profile-item${item.active ? ' active' : ''}`;
    row.innerHTML = `<div><b>${escapeHtml(item.name)}</b><div class="profile-meta">${item.proxies} node · SSH ${item.ssh} · OpenVPN ${item.openvpn}${item.error ? ' · ERROR' : ''}</div></div><div class="profile-actions"><button data-a="use">Pilih</button><button data-a="test">Periksa</button><button class="danger" data-a="delete">Hapus</button></div>`;
    row.querySelector('[data-a="use"]').onclick = async () => { try { await window.appApi.activateProfile(item.name); toast('Profil dipilih'); await refreshAll(); } catch (e) { toast(e.message, true); } };
    row.querySelector('[data-a="test"]').onclick = async () => { try { const r = await window.appApi.validateProfile(item.name); toast(r.ok ? 'Konfigurasi valid' : r.output, !r.ok); } catch (e) { toast(e.message, true); } };
    const deleteButton = row.querySelector('[data-a="delete"]');
    deleteButton.onclick = async () => {
      if (armedDelete !== item.name) {
        armedDelete = item.name; deleteButton.textContent = 'Klik lagi';
        setTimeout(() => { if (armedDelete === item.name) { armedDelete = ''; deleteButton.textContent = 'Hapus'; } }, 3000);
        return;
      }
      try { armedDelete = ''; await window.appApi.deleteProfile(item.name); toast('Profil dihapus'); await refreshAll(); } catch (e) { toast(e.message, true); }
    };
    list.appendChild(row);
  }
}

function escapeHtml(value) { const d = document.createElement('div'); d.textContent = value; return d.innerHTML; }

async function refreshStatus() {
  const s = await window.appApi.coreStatus(); running = s.running;
  const hasError = running && Boolean(s.lastError);
  $('#coreBadge').textContent = running ? (hasError ? 'Berjalan · cek log' : 'Core berjalan') : 'Tidak berjalan';
  $('#coreBadge').className = `badge ${running ? 'online' : 'offline'}`;
  $('#connectionTitle').textContent = running ? (hasError ? 'Core hidup, ada server gagal' : 'Core berjalan') : 'Core berhenti';
  $('#powerButton').textContent = running ? '■' : '▶'; $('#powerButton').classList.toggle('stop', running);
  const active = profiles.find((x) => x.active);
  $('#activeProfileText').textContent = active ? active.name : 'Pilih profil pada menu Profiles';
  $('#statProfile').textContent = active?.name || '-'; $('#statNodes').textContent = active?.proxies || 0;
}

async function refreshAll() { await refreshProfiles(); await refreshStatus(); }

$('#powerButton').onclick = async () => {
  const wasRunning = running;
  try { wasRunning ? await window.appApi.stopCore() : await window.appApi.startCore(); await refreshStatus(); toast(wasRunning ? 'Core dihentikan' : 'Core berhasil dijalankan'); }
  catch (e) { toast(e.message, true); }
};

$('#importFile').onclick = async () => {
  const username = $('#ovpnUser').value.trim();
  const password = $('#ovpnPass').value;
  try { const items = await window.appApi.chooseFiles({ username, password }); if (items.length) toast(`${items.length} profil berhasil diimpor`); await refreshAll(); } catch (e) { toast(e.message, true); }
};
$('#importQr').onclick = async () => { try { const item = await window.appApi.importQr(); if (item) { toast('QR berhasil diimpor'); await refreshAll(); } } catch (e) { toast(e.message, true); } };
$('#importLink').onclick = () => openTextDialog({ title: 'Impor dari Link', label: 'Tempel URL profil YAML:', value: '', showName: false, action: async (text) => { await window.appApi.importLink(text.trim()); toast('Profil dari link berhasil diimpor'); await refreshAll(); } });
$('#importCustom').onclick = () => openTextDialog({ title: 'Custom YAML', label: 'Tempel konfigurasi YAML lengkap:', value: 'mixed-port: 7890\nproxies:\n', showName: true, name: `custom-${Date.now()}.yaml`, action: async (text, name) => { await window.appApi.saveCustom({ name, content: text }); toast('Custom YAML tersimpan'); await refreshAll(); } });
$('#openFolder').onclick = () => window.appApi.openProfilesFolder();
$('#restoreDefaults').onclick = async () => { try { await window.appApi.restoreDefaults(); toast('Profil bawaan dipulihkan'); await refreshAll(); } catch (e) { toast(e.message, true); } };

function openTextDialog({ title, label, value, showName, name = '', action }) {
  $('#dialogTitle').textContent = title; $('#dialogLabel').textContent = label; $('#dialogText').value = value;
  $('#dialogNameLabel').style.display = showName ? 'grid' : 'none'; $('#dialogName').value = name;
  currentDialogAction = action; $('#textDialog').showModal();
}
$('#dialogOk').onclick = async (event) => { event.preventDefault(); try { await currentDialogAction($('#dialogText').value, $('#dialogName').value); $('#textDialog').close(); } catch (e) { toast(e.message, true); } };

$('#createSsh').onclick = async () => { try {
  await window.appApi.createSsh({ name: $('#sshName').value, host: $('#sshHost').value, port: $('#sshPort').value, username: $('#sshUser').value, password: $('#sshPass').value });
  $('#sshPass').value = ''; toast('Profil SSH berhasil dibuat'); await refreshAll(); navigate('profiles');
} catch (e) { toast(e.message, true); } };

async function refreshLogs() { const data = await window.appApi.coreLogs(); $('#logOutput').textContent = data.join('\n') || 'Belum ada log.'; $('#logOutput').scrollTop = $('#logOutput').scrollHeight; }
window.appApi.onLog((line) => { const el = $('#logOutput'); if (el.textContent === 'Belum ada log.') el.textContent = ''; el.textContent += `${line}\n`; el.scrollTop = el.scrollHeight; });
$('#clearLog').onclick = () => { $('#logOutput').textContent = 'Belum ada log.'; };
$('#copyLog').onclick = async () => { await window.appApi.copyLogs(); toast('Log disalin. Tempelkan ke chat jika masih error.'); };

$('#saveSettings').onclick = async () => { await window.appApi.saveSettings({ systemProxy: $('#systemProxy').checked, mixedPort: Number($('#mixedPort').value || 7890) }); toast('Pengaturan disimpan'); };

async function init() {
  const settings = await window.appApi.getSettings(); $('#systemProxy').checked = settings.systemProxy; $('#mixedPort').value = settings.mixedPort;
  $('#coreCheck').textContent = settings.coreExists ? '✓ Mihomo core tersedia di dalam aplikasi.' : '✕ Mihomo core tidak ditemukan.';
  await refreshAll(); setInterval(refreshStatus, 2500);
}
init().catch((e) => toast(e.message, true));
