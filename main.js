const { app, BrowserWindow, clipboard, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const yaml = require('js-yaml');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');

let mainWindow;
let coreProcess = null;
let logs = [];

const state = {
  activeProfile: '',
  systemProxy: true,
  mixedPort: 7890,
};

function userRoot() { return path.join(app.getPath('userData'), 'data'); }
function profilesDir() { return path.join(userRoot(), 'profiles'); }
function settingsPath() { return path.join(userRoot(), 'settings.json'); }
function resourcePath(name) {
  const candidates = [
    path.join(process.resourcesPath, 'assets', name),
    path.join(__dirname, 'assets', name),
    path.join(path.dirname(process.execPath), 'resources', 'assets', name),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function defaultProfilePath(name) {
  const candidates = [path.join(__dirname, 'defaults', name), resourcePath(name)];
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function restoreDefaultProfiles(overwrite = false) {
  fs.mkdirSync(profilesDir(), { recursive: true });
  const defaults = [
    ['default-profile.yaml', 'Mulai-Impor-Profil.yaml'],
  ];
  const copied = [];
  for (const [sourceName, targetName] of defaults) {
    const source = defaultProfilePath(sourceName);
    const target = path.join(profilesDir(), targetName);
    if ((overwrite || !fs.existsSync(target)) && fs.existsSync(source)) {
      fs.writeFileSync(target, fs.readFileSync(source));
      copied.push(targetName);
    }
  }
  return copied;
}

function ensureData() {
  fs.mkdirSync(profilesDir(), { recursive: true });
  try { Object.assign(state, JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))); } catch {}
  restoreDefaultProfiles(false);
  const initial = path.join(profilesDir(), 'Mulai-Impor-Profil.yaml');
  if (!state.activeProfile || !fs.existsSync(path.join(profilesDir(), state.activeProfile))) {
    state.activeProfile = fs.existsSync(initial) ? path.basename(initial) : listProfiles()[0]?.name || '';
  }
  saveSettings();
}

function saveSettings() {
  fs.mkdirSync(userRoot(), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(state, null, 2));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b1220',
    title: 'Multi-PLink Modern',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('renderer/index.html');
}

function pushLog(line) {
  const text = String(line || '').trim();
  if (!text) return;
  logs.push(`[${new Date().toLocaleTimeString('id-ID')}] ${text}`);
  if (logs.length > 1000) logs = logs.slice(-1000);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('core:log', logs.at(-1));
}

function corePath() { return resourcePath('mihomo.exe'); }

function setSystemProxy(enabled, port) {
  if (process.platform !== 'win32') return Promise.resolve();
  const args = enabled
    ? ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '1', '/f']
    : ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '0', '/f'];
  return new Promise((resolve) => {
    execFile('reg.exe', args, () => {
      if (!enabled) return resolve();
      execFile('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', `127.0.0.1:${port}`, '/f'], () => resolve());
    });
  });
}

function profileSummary(fileName) {
  const filePath = path.join(profilesDir(), fileName);
  try {
    const doc = yaml.load(fs.readFileSync(filePath, 'utf8')) || {};
    const proxies = Array.isArray(doc.proxies) ? doc.proxies : [];
    return {
      name: fileName,
      active: state.activeProfile === fileName,
      proxies: proxies.length,
      ssh: proxies.filter((x) => x && x.type === 'ssh').length,
      openvpn: proxies.filter((x) => x && x.type === 'openvpn').length,
      socks5: proxies.filter((x) => x && x.type === 'socks5').length,
    };
  } catch (error) {
    return { name: fileName, active: false, proxies: 0, ssh: 0, openvpn: 0, socks5: 0, error: error.message };
  }
}

function listProfiles() {
  return fs.readdirSync(profilesDir())
    .filter((name) => /\.ya?ml$/i.test(name))
    .sort()
    .map(profileSummary);
}

function safeName(name, fallback = 'profil.yaml') {
  let value = String(name || fallback).replace(/[\\/:*?"<>|]/g, '_');
  if (!/\.ya?ml$/i.test(value)) value += '.yaml';
  return value;
}

function profilePath(name) {
  const fileName = path.basename(String(name || ''));
  if (!fileName || !/\.ya?ml$/i.test(fileName)) throw new Error('Nama profil tidak valid.');
  return path.join(profilesDir(), fileName);
}

function baseConfig(proxies) {
  const names = proxies.map((x) => x.name);
  return {
    'mixed-port': 7890,
    'allow-lan': false,
    mode: 'rule',
    'log-level': 'info',
    ipv6: false,
    dns: {
      enable: true,
      listen: '127.0.0.1:1053',
      ipv6: false,
      'enhanced-mode': 'redir-host',
      nameserver: ['https://8.8.8.8/dns-query', 'https://1.1.1.1/dns-query'],
      'proxy-server-nameserver': ['223.5.5.5', '8.8.8.8'],
      'default-nameserver': ['223.5.5.5', '8.8.8.8'],
    },
    proxies,
    'proxy-groups': [
      { name: 'PILIH OTOMATIS', type: 'url-test', url: 'https://www.gstatic.com/generate_204', interval: 180, tolerance: 100, lazy: false, proxies: names },
      { name: 'PILIH SERVER', type: 'select', proxies: ['PILIH OTOMATIS', ...names, 'DIRECT'] },
    ],
    rules: ['MATCH,PILIH SERVER'],
  };
}

function tagBlock(text, tag) {
  const match = text.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`, 'i'));
  return match ? match[1].trim() : '';
}

function ovpnToNode(text, username, password, label) {
  const remote = text.match(/^remote\s+(\S+)\s+(\d+)/mi);
  const proto = (text.match(/^proto\s+(\S+)/mi) || [null, 'udp'])[1].toLowerCase();
  if (!remote) throw new Error('Baris remote SERVER PORT tidak ditemukan.');
  const ca = tagBlock(text, 'ca');
  if (!ca) throw new Error('Sertifikat <ca> tidak tertanam pada OVPN.');
  const node = {
    name: label,
    type: 'openvpn',
    server: remote[1],
    port: Number(remote[2]),
    proto,
    udp: proto === 'udp',
    username,
    password,
    cipher: (text.match(/^cipher\s+(\S+)/mi) || [null, 'AES-128-CBC'])[1],
    'data-ciphers': ['AES-128-CBC'],
    'data-ciphers-fallback': 'AES-128-CBC',
    auth: (text.match(/^auth\s+(\S+)/mi) || [null, 'SHA1'])[1],
    dev: 'tun',
    ca,
  };
  const cert = tagBlock(text, 'cert');
  const key = tagBlock(text, 'key');
  const tlsAuth = tagBlock(text, 'tls-auth');
  const tlsCrypt = tagBlock(text, 'tls-crypt');
  if (cert) node.cert = cert;
  if (key) node.key = key;
  if (tlsAuth) { node['tls-auth'] = tlsAuth; node['key-direction'] = '1'; }
  if (tlsCrypt) node['tls-crypt'] = tlsCrypt;
  return node;
}

async function fetchText(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function decodeQrFile(filePath) {
  const data = fs.readFileSync(filePath);
  let image;
  if (/\.png$/i.test(filePath)) {
    const png = PNG.sync.read(data);
    image = { data: png.data, width: png.width, height: png.height };
  } else {
    image = jpeg.decode(data, { useTArray: true });
  }
  const result = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
  if (!result) throw new Error('QR code tidak terbaca dari gambar.');
  return result.data;
}

ipcMain.handle('settings:get', () => ({ ...state, coreExists: fs.existsSync(corePath()) }));
ipcMain.handle('settings:save', (_, next) => { Object.assign(state, next || {}); saveSettings(); return { ...state }; });
ipcMain.handle('profiles:list', () => listProfiles());
ipcMain.handle('profiles:activate', async (_, name) => {
  const target = profilePath(name);
  if (!fs.existsSync(target)) throw new Error('Profil tidak ditemukan.');
  if (coreProcess) {
    coreProcess.kill();
    coreProcess = null;
    await setSystemProxy(false, state.mixedPort || 7890);
  }
  state.activeProfile = path.basename(target); saveSettings(); return listProfiles();
});
ipcMain.handle('profiles:restore-defaults', () => {
  const copied = restoreDefaultProfiles(true);
  if (!copied.length) throw new Error('Berkas profil bawaan tidak ditemukan di dalam aplikasi.');
  state.activeProfile = 'Mulai-Impor-Profil.yaml';
  saveSettings();
  return { copied, profiles: listProfiles() };
});
ipcMain.handle('profiles:delete', (_, name) => {
  const target = profilePath(name);
  if (fs.existsSync(target)) fs.unlinkSync(target);
  if (state.activeProfile === path.basename(target)) state.activeProfile = listProfiles()[0]?.name || '';
  saveSettings(); return listProfiles();
});
ipcMain.handle('profiles:save-custom', (_, { name, content }) => {
  yaml.load(content);
  const target = safeName(name);
  fs.writeFileSync(path.join(profilesDir(), target), content, 'utf8');
  return profileSummary(target);
});
ipcMain.handle('profiles:import-link', async (_, url) => {
  const content = await fetchText(url);
  yaml.load(content);
  const target = safeName(`link-${Date.now()}.yaml`);
  fs.writeFileSync(path.join(profilesDir(), target), content, 'utf8');
  return profileSummary(target);
});
ipcMain.handle('profiles:choose-files', async (_, credentials) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Profil', extensions: ['yaml', 'yml', 'ovpn'] }],
  });
  if (result.canceled) return [];
  const imported = [];
  for (const source of result.filePaths) {
    const raw = fs.readFileSync(source, 'utf8');
    const base = path.basename(source);
    if (/\.ovpn$/i.test(base)) {
      const label = path.basename(base, path.extname(base)).replace(/[^a-z0-9_-]/gi, '-').toUpperCase();
      const node = ovpnToNode(raw, credentials?.username || 'vpn', credentials?.password || 'vpn', label);
      const target = safeName(`${label}.yaml`);
      fs.writeFileSync(path.join(profilesDir(), target), yaml.dump(baseConfig([node]), { lineWidth: 120, noRefs: true }), 'utf8');
      imported.push(profileSummary(target));
    } else {
      yaml.load(raw);
      const target = safeName(base);
      fs.copyFileSync(source, path.join(profilesDir(), target));
      imported.push(profileSummary(target));
    }
  }
  if (!state.activeProfile && imported[0]) state.activeProfile = imported[0].name;
  saveSettings();
  return imported;
});
ipcMain.handle('profiles:import-qr', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'Gambar QR', extensions: ['png', 'jpg', 'jpeg'] }] });
  if (result.canceled) return null;
  const payload = decodeQrFile(result.filePaths[0]);
  const content = /^https?:\/\//i.test(payload.trim()) ? await fetchText(payload.trim()) : payload;
  yaml.load(content);
  const target = safeName(`qr-${Date.now()}.yaml`);
  fs.writeFileSync(path.join(profilesDir(), target), content, 'utf8');
  return profileSummary(target);
});
ipcMain.handle('profiles:create-ssh', (_, account) => {
  if (!account?.host || !account?.username || !account?.password) throw new Error('Host, username, dan password wajib diisi.');
  const node = {
    name: account.name || 'SSH-01', type: 'ssh', server: account.host, port: Number(account.port || 22),
    username: account.username, password: account.password, 'ip-version': 'ipv4',
  };
  const target = safeName(`SSH-${account.name || '01'}.yaml`);
  fs.writeFileSync(path.join(profilesDir(), target), yaml.dump(baseConfig([node]), { lineWidth: 120, noRefs: true }), 'utf8');
  return profileSummary(target);
});
ipcMain.handle('profiles:validate', (_, name) => new Promise((resolve) => {
  const filePath = profilePath(name);
  execFile(corePath(), ['-t', '-f', filePath], { windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, output: `${stdout || ''}${stderr || ''}`.trim() }));
}));
ipcMain.handle('profiles:open-folder', () => shell.openPath(profilesDir()));

ipcMain.handle('core:start', async () => {
  if (coreProcess && !coreProcess.killed) return { ok: true, running: true };
  if (!fs.existsSync(corePath())) throw new Error('mihomo.exe tidak ditemukan di dalam aplikasi.');
  if (!state.activeProfile) throw new Error('Pilih profil terlebih dahulu.');
  const profile = path.join(profilesDir(), state.activeProfile);
  logs = [];
  coreProcess = spawn(corePath(), ['-d', userRoot(), '-f', profile], { windowsHide: true });
  coreProcess.stdout.on('data', (d) => pushLog(d));
  coreProcess.stderr.on('data', (d) => pushLog(d));
  coreProcess.on('exit', (code) => {
    pushLog(`Core berhenti dengan kode ${code}`);
    coreProcess = null;
    setSystemProxy(false, state.mixedPort || 7890);
  });
  await new Promise((r) => setTimeout(r, 900));
  if (!coreProcess) throw new Error(logs.at(-1) || 'Mihomo gagal dimulai.');
  if (state.systemProxy) await setSystemProxy(true, state.mixedPort || 7890);
  return { ok: true, running: true, pid: coreProcess.pid };
});
ipcMain.handle('core:stop', async () => {
  if (coreProcess) { coreProcess.kill(); coreProcess = null; }
  await setSystemProxy(false, state.mixedPort || 7890);
  return { ok: true, running: false };
});
ipcMain.handle('core:status', () => ({
  running: Boolean(coreProcess),
  pid: coreProcess?.pid || null,
  activeProfile: state.activeProfile,
  lastError: logs.slice().reverse().find((line) => /level=(error|fatal)|\berror\b|\bfailed\b/i.test(line)) || '',
}));
ipcMain.handle('core:logs', () => logs.slice(-500));
ipcMain.handle('core:copy-logs', () => {
  clipboard.writeText(logs.slice(-500).join('\n'));
  return true;
});

app.whenReady().then(() => { ensureData(); createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { if (coreProcess) coreProcess.kill(); setSystemProxy(false, state.mixedPort || 7890); });
