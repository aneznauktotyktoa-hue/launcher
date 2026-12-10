const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { Client, Authenticator } = require('minecraft-launcher-core');

const MC = '1.21.11';
const root = path.join(app.getPath('appData'), '.eclips');
const modsDir = path.join(root, 'mods');
const cfgFile = path.join(root, 'settings.json');
const MODS = [
  { slug: 'eclips-visuals', name: 'Eclips Visuals', desc: 'Свои визуалы: шляпы, хитбоксы, HUD (меню на правом Shift)', bundled: true },
  { slug: 'fabric-api', name: 'Fabric API', desc: 'Нужен почти всем модам' },
  { slug: 'sodium', name: 'Sodium', desc: 'Быстрая отрисовка, больше FPS' },
  { slug: 'iris', name: 'Iris Shaders', desc: 'Поддержка шейдеров' },
  { slug: 'zoomify', name: 'Zoomify', desc: 'Плавный зум на клавишу' },
  { slug: 'visuality', name: 'Visuality', desc: 'Частицы и мелкие эффекты' },
  { slug: 'lambdynamiclights', name: 'LambDynamicLights', desc: 'Свет от предметов в руке' }
];
const defaults = {
  nick: 'Player', ram: 4, java: '', minimize: true,
  mods: { 'eclips-visuals': true, 'fabric-api': true, sodium: true, iris: true, zoomify: true, visuality: true, lambdynamiclights: false }
};

let win, busy = false;
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);
const log = (m) => send('log', String(m).trim());

function loadSettings() {
  try { const s = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); return { ...defaults, ...s, mods: { ...defaults.mods, ...(s.mods || {}) } }; }
  catch { return { ...defaults }; }
}
function saveSettings(s) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify(s, null, 2));
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'EclipsLauncher/1.0' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function download(url, file) {
  const r = await fetch(url, { headers: { 'User-Agent': 'EclipsLauncher/1.0' } });
  if (!r.ok) throw new Error(`Не скачалось: ${url}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}


const runtimeDir = path.join(root, 'runtime');
function findJava() {
  try {
    for (const d of fs.readdirSync(runtimeDir)) {
      const p = path.join(runtimeDir, d, 'bin', 'java.exe');
      if (fs.existsSync(p)) return p;
    }
  } catch {}
  return null;
}
function unzip(zip, dest) {
  return new Promise((res, rej) => {
    execFile('tar', ['-xf', zip, '-C', dest], e => {
      if (!e) return res();
      execFile('powershell', ['-NoProfile', '-Command',
        `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dest}' -Force`], e2 => e2 ? rej(e2) : res());
    });
  });
}
async function ensureJava(s) {
  if (s.java && s.java !== 'java') return s.java;
  let j = findJava();
  if (j) return j;
  send('stage', 'Скачиваю Java 21 (один раз, ~50 МБ)…');
  log('Скачиваю Java 21…');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const zip = path.join(root, 'java21.zip');
  await download('https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse', zip);
  await unzip(zip, runtimeDir);
  try { fs.unlinkSync(zip); } catch {}
  j = findJava();
  if (!j) throw new Error('Не удалось установить Java автоматически.');
  return j;
}

async function installFabric() {
  const list = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${MC}`);
  const loader = (list.find(x => x.loader.stable) || list[0]).loader.version;
  const id = `fabric-loader-${loader}-${MC}`;
  const file = path.join(root, 'versions', id, `${id}.json`);
  if (!fs.existsSync(file)) {
    log(`Скачиваю Fabric Loader ${loader}…`);
    await download(`https://meta.fabricmc.net/v2/versions/loader/${MC}/${loader}/profile/json`, file);
  }
  return id;
}

async function installMod(m) {
  const q = `game_versions=${encodeURIComponent(JSON.stringify([MC]))}&loaders=${encodeURIComponent('["fabric"]')}`;
  const v = await getJson(`https://api.modrinth.com/v2/project/${m.slug}/version?${q}`);
  if (!v.length) throw new Error(`нет версии под ${MC}`);
  const f = v[0].files.find(x => x.primary) || v[0].files[0];
  await download(f.url, path.join(modsDir, `${m.slug}.jar`));
}

async function syncMods(s) {
  fs.mkdirSync(modsDir, { recursive: true });
  for (const m of MODS) {
    const file = path.join(modsDir, `${m.slug}.jar`);
    if (m.bundled) {
      if (s.mods[m.slug]) {
        try { fs.writeFileSync(file, fs.readFileSync(path.join(__dirname, 'assets', `${m.slug}.jar`))); }
        catch (e) { log(`Не удалось установить ${m.name}: ${e.message}`); }
      } else if (fs.existsSync(file)) fs.unlinkSync(file);
      continue;
    }
    if (!s.mods[m.slug]) { if (fs.existsSync(file)) fs.unlinkSync(file); continue; }
    if (fs.existsSync(file)) continue;
    try { log(`Скачиваю мод ${m.name}…`); await installMod(m); }
    catch (e) { log(`Пропускаю ${m.name}: ${e.message}`); }
  }
}

async function play() {
  if (busy) return;
  busy = true;
  try {
    const s = loadSettings();
    if (!s.nick.trim()) throw new Error('Введи ник в настройках.');
    const javaPath = await ensureJava(s);
    send('stage', 'Проверяю Fabric…');
    const id = await installFabric();
    send('stage', 'Проверяю моды…');
    await syncMods(s);
    send('stage', 'Скачиваю файлы игры…');
    const l = new Client();
    l.on('progress', e => send('progress', { task: e.task, total: e.total, type: e.type }));
    l.on('debug', log);
    l.on('data', m => { log(m); if (/Setting user|LWJGL/.test(m)) send('stage', 'Игра запущена'); });
    l.on('close', c => { send('closed', c); win && win.restore(); busy = false; });
    const proc = await l.launch({
      authorization: Authenticator.getAuth(s.nick.trim()),
      root, javaPath,
      version: { number: MC, type: 'release', custom: id },
      memory: { max: `${s.ram}G`, min: '1G' }
    });
    if (!proc) throw new Error('Не удалось запустить. Подробности смотри во вкладке «Журнал».');
    send('stage', 'Запускаю Minecraft…');
    if (s.minimize) win.minimize();
  } catch (e) {
    send('error', e.message);
    busy = false;
  }
}

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 980, height: 640, minWidth: 820, minHeight: 560,
    backgroundColor: '#130a0e', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());

ipcMain.handle('state', () => ({ settings: loadSettings(), mods: MODS, mc: MC, root }));
ipcMain.handle('save', (_, s) => saveSettings(s));
ipcMain.handle('play', play);
ipcMain.handle('folder', () => { fs.mkdirSync(root, { recursive: true }); shell.openPath(root); });
