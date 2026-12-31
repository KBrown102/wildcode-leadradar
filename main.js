// WildCode 获客雷达 (WildCodeLeadRadar) · Electron 桌面壳
// 启动本地 HTTP 服务（server/index.mjs），再用一个无边框窗口加载它。
// 窗口壳参照 wildcode-wallpaper：frame:false + 自绘窗口按钮（preload 走 IPC），底色跟主题走。
// 右下角系统托盘（参照 WildCode 桌面壁纸 / 工具箱）：关窗收进托盘继续后台跑，托盘菜单可直达各屏、立即同步、开关开机自启、退出。
const { app, BrowserWindow, Menu, Tray, nativeImage, shell, dialog, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = __dirname; // 打包后是 resources/app（asar 关闭，保持真实文件，server/tools 可直接 spawn）
// 开发时数据放项目 data/；打包后安装目录只读，数据改放用户目录（%APPDATA%\WildCode 获客雷达\data）
const DATA_DIR = app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(ROOT, 'data');
const DEFAULT_BG = '#121316'; // 岩灰主题底色，避免加载时白屏
const APP_TITLE = 'WildCode 获客雷达';
const TRAY_PREFS_FILE = path.join(DATA_DIR, 'tray.json');
const UPDATE_CHECK_FILE = path.join(DATA_DIR, 'update-check.json');
const RELEASE_REPO = 'KBrown102/wildcode-leadradar';
const RELEASE_PAGE = `https://github.com/${RELEASE_REPO}/releases`;
const UPDATE_CHECK_INTERVAL_MS = 24 * 3600 * 1000;
const UPDATE_FEED_FALLBACK_URL = 'https://github.com/' + RELEASE_REPO + '/releases/latest/download/';
const TRAY_VIEWS = [
  { id: 'v0', label: '总览' },
  { id: 'v1', label: '多源接入' },
  { id: 'v8', label: '平台搜索' },
  { id: 'v2', label: '消息泵' },
  { id: 'v3', label: 'AI 需求识别' },
  { id: 'v4', label: '线索收件箱' },
  { id: 'v5', label: '人工触达' },
  { id: 'v6', label: '每日简报' },
  { id: 'v7', label: '环境与工具' },
  { id: 'v9', label: '设置' },
];

let win = null;
let appServer = null;
let serverUrl = '';
let isQuitting = false;
let tray = null;
let trayMenu = null;
let trayStatsTimer = null;
let trayHintShown = false;
let trayPrefs = { closeToTray: true }; // 关窗时收进托盘（默认开）；托盘菜单里可关
let updateState = { stage: 'idle', current: app.getVersion() };
let updateInitialized = false;
let updateBootTimer = null;
let updateIntervalTimer = null;
let updateFeed = 'default'; // default = app-update.yml 里的源；github = 检查失败后的备用源

// 只允许一个工作台实例在跑
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { showMainWindow(); });
}

app.setAppUserModelId('com.wildcode.leadradar');
app.setName(APP_TITLE);

async function startServer() {
  const mod = await import(pathToFileURL(path.join(ROOT, 'server', 'index.mjs')).href);
  let lastErr = null;
  for (let port = 47890; port < 47896; port++) {
    try {
      const inst = mod.createApp({ rootDir: ROOT, dataDir: DATA_DIR, port });
      const info = await inst.start();
      appServer = inst;
      return info;
    } catch (e) {
      lastErr = e;
      if (e.code !== 'EADDRINUSE') throw e; // 端口被占就换下一个
    }
  }
  throw lastErr || new Error('端口都被占用');
}

// ================= 自动更新（electron-updater + GitHub Releases；旧安装包仍保留 GitHub 备用源） =================
function isPortableBuild() {
  return !!process.env.PORTABLE_EXECUTABLE_FILE;
}

function broadcastUpdate() {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('update:state', updateState);
  }
}

function patchUpdate(next) {
  updateState = { ...updateState, ...next };
  broadcastUpdate();
}

function friendlyUpdateError(err) {
  const raw = err instanceof Error ? err.message : String(err);
  if (/ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(raw)) return '连不上更新服务器，网络不通或太慢，可以过会儿再试';
  if (/404/.test(raw)) return '没有找到发布版本，可能还没发布过 Release';
  if (/403|Forbidden|UserDisable/i.test(raw)) return '下载源返回 403（可能已停用），备用源也没连上；请稍后重试或打开发布页手动下载';
  if (/net::|ERR_/i.test(raw)) return '下载中断了，检查网络后重试';
  if (/sha512|checksum|integrity/i.test(raw)) return '下载的文件校验失败，可能被中断或被篡改，重新下载一次';
  return raw.length > 160 ? raw.slice(0, 160) + '…' : raw;
}

function initUpdater() {
  if (updateInitialized) return;
  updateInitialized = true;
  updateState = { stage: 'idle', current: app.getVersion() };
  if (!app.isPackaged) {
    updateState = { ...updateState, stage: 'unsupported', message: '开发模式不检查更新' };
    return;
  }
  if (isPortableBuild()) {
    updateState = { ...updateState, stage: 'unsupported', message: '便携版不支持自动安装更新，请使用安装版，或到 Releases 下载新版' };
    return;
  }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => patchUpdate({ stage: 'checking', message: undefined }));
  autoUpdater.on('update-available', (info) => {
    patchUpdate({
      stage: 'available', latest: info.version,
      notes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
      publishedAt: info.releaseDate, releaseUrl: `${RELEASE_PAGE}/tag/v${info.version}`,
      checkedAt: new Date().toISOString(), message: undefined,
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    patchUpdate({ stage: 'up-to-date', latest: info.version, checkedAt: new Date().toISOString(), message: undefined });
  });
  autoUpdater.on('download-progress', (pr) => {
    patchUpdate({ stage: 'downloading', percent: Math.round(pr.percent * 10) / 10, transferred: pr.transferred, total: pr.total, bytesPerSecond: pr.bytesPerSecond });
  });
  autoUpdater.on('update-downloaded', (info) => {
    patchUpdate({ stage: 'downloaded', latest: info.version, percent: 100, message: undefined });
  });
  autoUpdater.on('error', (err) => {
    console.error('[Update] error:', err);
    patchUpdate({ stage: 'error', message: friendlyUpdateError(err) });
  });
}

function waitUpdateOutcome(timeoutMs = 25000) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      autoUpdater.off('update-available', done);
      autoUpdater.off('update-not-available', done);
      autoUpdater.off('error', done);
      resolve(updateState);
    };
    const timer = setTimeout(done, timeoutMs);
    autoUpdater.once('update-available', done);
    autoUpdater.once('update-not-available', done);
    autoUpdater.once('error', done);
  });
}

async function runUpdateCheckOnce() {
  patchUpdate({ stage: 'checking', message: undefined });
  const pending = waitUpdateOutcome();
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    console.error('[Update] check failed:', err);
    if (updateState.stage !== 'error') patchUpdate({ stage: 'error', message: friendlyUpdateError(err) });
    await pending;
    return updateState;
  }
  return await pending;
}

async function checkForUpdates() {
  if (!app.isPackaged) {
    updateState = { ...updateState, stage: 'unsupported', message: '开发模式不检查更新' };
    broadcastUpdate();
    return updateState;
  }
  if (isPortableBuild()) {
    updateState = { ...updateState, stage: 'unsupported', message: '便携版不支持自动安装更新，请使用安装版，或到 Releases 下载新版' };
    broadcastUpdate();
    return updateState;
  }
  try {
    let st = await runUpdateCheckOnce();
    if (st.stage === 'error' && updateFeed === 'default') {
      console.warn('[Update] 默认更新源检查失败，改用 GitHub Releases 重试');
      autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_FEED_FALLBACK_URL });
      updateFeed = 'github';
      st = await runUpdateCheckOnce();
    }
    return st;
  } catch (err) {
    console.error('[Update] check failed:', err);
    patchUpdate({ stage: 'error', message: friendlyUpdateError(err) });
    return updateState;
  }
}

async function downloadUpdate() {
  if (updateState.stage !== 'available' && updateState.stage !== 'error') return updateState;
  try {
    patchUpdate({ stage: 'downloading', percent: 0, message: undefined });
    await autoUpdater.downloadUpdate();
  } catch (err) {
    console.error('[Update] download failed:', err);
    patchUpdate({ stage: 'error', message: friendlyUpdateError(err) });
  }
  return updateState;
}

function installUpdate() {
  if (updateState.stage !== 'downloaded') return false;
  isQuitting = true;
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
}

function openReleasePage() {
  shell.openExternal(updateState.releaseUrl || RELEASE_PAGE);
}

function localDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function checkUpdatesIfDue() {
  if (!app.isPackaged || isPortableBuild()) return;
  const today = localDateKey();
  try {
    const j = JSON.parse(fs.readFileSync(UPDATE_CHECK_FILE, 'utf8'));
    if (j && j.lastCheck === today) return;
  } catch {}
  const result = await checkForUpdates();
  if (result.stage === 'available' || result.stage === 'up-to-date') {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(UPDATE_CHECK_FILE, JSON.stringify({ lastCheck: today, checkedAt: new Date().toISOString() }, null, 2));
    } catch (e) { console.warn('save update check failed', e); }
  }
}

function scheduleBackgroundUpdateCheck() {
  if (!app.isPackaged || isPortableBuild()) return;
  updateBootTimer = setTimeout(() => { checkUpdatesIfDue(); }, 30000);
  updateIntervalTimer = setInterval(() => { checkUpdatesIfDue(); }, UPDATE_CHECK_INTERVAL_MS);
}

async function runManualUpdateCheck(fromTray) {
  const st = await checkForUpdates();
  if (fromTray && tray) {
    try {
      if (st.stage === 'available') {
        showMainWindow();
        sendTrayCommand({ type: 'go', view: 'v9' });
        tray.displayBalloon({ iconType: 'info', title: '发现新版本', content: `WildCode 获客雷达 v${st.latest} 可用，打开设置即可下载。` });
      } else if (st.stage === 'up-to-date') {
        tray.displayBalloon({ iconType: 'info', title: 'WildCode 获客雷达', content: `当前已是最新版本 v${st.current}` });
      } else if (st.stage === 'error') {
        tray.displayBalloon({ iconType: 'warning', title: '检查更新失败', content: st.message || '请稍后再试' });
      }
    } catch {}
  }
  return st;
}

// 窗口控制：渲染层的自绘按钮经 preload 调到这里
function registerShellIpc() {
  ipcMain.handle('shell:minimize', () => { win?.minimize(); return true; });
  ipcMain.handle('shell:toggle-maximize', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('shell:close', () => { win?.close(); return true; });
  ipcMain.handle('shell:is-maximized', () => !!win?.isMaximized());
  ipcMain.handle('update:state', () => updateState);
  ipcMain.handle('update:check', () => checkForUpdates());
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:install', () => installUpdate());
  ipcMain.handle('update:open-releases', () => { openReleasePage(); return true; });
}

// ================= 托盘 =================
function loadTrayPrefs() {
  try {
    const j = JSON.parse(fs.readFileSync(TRAY_PREFS_FILE, 'utf8'));
    trayPrefs.closeToTray = j.closeToTray !== false;
  } catch { trayPrefs.closeToTray = true; }
}
function saveTrayPrefs() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(TRAY_PREFS_FILE, JSON.stringify({ closeToTray: trayPrefs.closeToTray !== false }, null, 2));
  } catch (e) { console.warn('save tray prefs failed', e); }
}

function isWinShown() {
  return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
}
function showMainWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  rebuildTrayMenu();
}
function hideMainWindow() {
  if (!win || win.isDestroyed()) return;
  win.hide();
  if (process.platform === 'win32' && tray && !trayHintShown) {
    trayHintShown = true;
    try {
      tray.displayBalloon({
        iconType: 'info',
        title: 'WildCode 获客雷达仍在后台运行',
        content: '窗口已收进右下角托盘，同步、扫描和消息泵会继续跑。单击托盘图标恢复窗口，右键托盘图标可退出。',
      });
    } catch {}
  }
  rebuildTrayMenu();
}
function toggleMainWindow() {
  if (isWinShown() && win.isFocused()) hideMainWindow();
  else showMainWindow();
}
function quitApp() {
  isQuitting = true;
  app.quit();
}

function sendTrayCommand(cmd) {
  showMainWindow();
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => { if (win && !win.isDestroyed()) wc.send('tray:command', cmd); });
  else wc.send('tray:command', cmd);
}

// 开机自启：安装版用自身 exe；便携版用 electron-builder 提供的原始 exe 路径；源码开发态不可用
function autostartTarget() {
  if (process.env.PORTABLE_EXECUTABLE_FILE) return { path: process.env.PORTABLE_EXECUTABLE_FILE, args: [] };
  if (app.isPackaged) return { path: app.getPath('exe'), args: [] };
  return null;
}
function getAutostartState() {
  const t = autostartTarget();
  if (!t) return false;
  try { return !!app.getLoginItemSettings({ path: t.path, args: t.args }).openAtLogin; } catch { return false; }
}
function setAutostart(on) {
  const t = autostartTarget();
  if (!t) return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!on, path: t.path, args: t.args, name: 'WildCodeLeadRadar' });
  } catch (e) { console.warn('set autostart failed', e); }
}

function createTrayIcon() {
  // 和窗口/任务栏用同一套产品图标（app.ico 内含 16–256 多尺寸）；WildCode 系列托盘统一不放别的图
  const candidates = process.platform === 'win32'
    ? ['app.ico', 'app_icon_256.png', 'app_icon_1024.png']
    : ['app_icon_256.png', 'app.ico'];
  for (const name of candidates) {
    const p = path.join(ROOT, 'assets', name);
    if (!fs.existsSync(p)) continue;
    try {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    } catch {}
  }
  return null;
}

function rebuildTrayMenu() {
  if (!tray) return;
  const shown = isWinShown();
  const auto = getAutostartState();
  trayMenu = Menu.buildFromTemplate([
    { label: shown ? '隐藏到托盘' : '显示主窗口', click: () => (isWinShown() ? hideMainWindow() : showMainWindow()) },
    { type: 'separator' },
    { label: '打开页面', submenu: TRAY_VIEWS.map(v => ({ label: v.label, click: () => sendTrayCommand({ type: 'go', view: v.id }) })) },
    { label: '立即同步抖音群', click: () => sendTrayCommand({ type: 'sync' }) },
    { type: 'separator' },
    {
      label: '关闭窗口时最小化到托盘', type: 'checkbox', checked: trayPrefs.closeToTray !== false,
      click: (item) => { trayPrefs.closeToTray = !!item.checked; saveTrayPrefs(); rebuildTrayMenu(); },
    },
    {
      label: '开机自动启动', type: 'checkbox', checked: auto, enabled: !!autostartTarget(),
      click: (item) => { setAutostart(item.checked); rebuildTrayMenu(); },
    },
    { type: 'separator' },
    { label: '检查更新', click: () => { runManualUpdateCheck(true); } },
    { label: `退出 ${APP_TITLE}`, click: () => quitApp() },
  ]);
  tray.setContextMenu(trayMenu);
}

async function refreshTrayStats() {
  if (!tray || !serverUrl) return;
  try {
    const r = await fetch(serverUrl + '/api/overview');
    if (!r.ok) return;
    const o = await r.json();
    const s = o.stats || {};
    const parts = [`线索 ${s.leads ?? 0}`, `候选 ${s.candidate ?? 0}`, `消息 ${s.raw ?? 0}`];
    if (o.bg && o.bg.syncing) parts.push('正在同步');
    tray.setToolTip(`${APP_TITLE} · ${parts.join(' · ')}`);
  } catch {}
}

function createTray() {
  if (tray) return;
  try {
    const icon = createTrayIcon();
    if (!icon) { console.warn('tray icon missing'); return; }
    tray = new Tray(icon);
    tray.setToolTip(APP_TITLE);
    tray.on('click', () => toggleMainWindow());
    tray.on('right-click', () => rebuildTrayMenu());
    rebuildTrayMenu();
    refreshTrayStats();
    trayStatsTimer = setInterval(refreshTrayStats, 30000);
  } catch (e) {
    console.warn('create tray failed', e);
    tray = null;
  }
}

function destroyTray() {
  if (trayStatsTimer) { clearInterval(trayStatsTimer); trayStatsTimer = null; }
  if (tray) { try { tray.destroy(); } catch {} tray = null; }
}

function createWindow(url) {
  win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: DEFAULT_BG,
    title: APP_TITLE,
    autoHideMenuBar: true,
    frame: false,
    maximizable: true,
    fullscreenable: false,
    show: false,
    icon: (process.platform === 'win32' && fs.existsSync(path.join(ROOT, 'assets', 'app.ico'))) ? path.join(ROOT, 'assets', 'app.ico')
      : (fs.existsSync(path.join(ROOT, 'assets', 'app_icon_256.png')) ? path.join(ROOT, 'assets', 'app_icon_256.png')
        : (fs.existsSync(path.join(ROOT, 'web', 'icon.png')) ? path.join(ROOT, 'web', 'icon.png') : undefined)),
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.show(); rebuildTrayMenu(); });

  // 点 X / Alt+F4：默认收进托盘（不退出，服务继续跑）；托盘菜单里关掉这个选项后才是真退出
  win.on('close', (e) => {
    if (isQuitting) return;
    if (tray && trayPrefs.closeToTray !== false) {
      e.preventDefault();
      hideMainWindow();
    }
  });

  // 窗口显隐/最小化变化时同步托盘菜单首项文案
  const syncTrayMenu = () => rebuildTrayMenu();
  win.on('show', syncTrayMenu);
  win.on('hide', syncTrayMenu);
  win.on('minimize', syncTrayMenu);
  win.on('restore', syncTrayMenu);

  // 最大化状态推给渲染层，顶栏按钮据此切换图标
  win.on('maximize', () => win?.webContents.send('shell:maximize-changed', true));
  win.on('unmaximize', () => win?.webContents.send('shell:maximize-changed', false));

  win.webContents.setWindowOpenHandler(({ url: target }) => { shell.openExternal(target); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) { win.webContents.reload(); event.preventDefault(); }
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) { win.webContents.toggleDevTools(); event.preventDefault(); }
  });
  win.loadURL(url);
  win.on('closed', () => { win = null; });

  // 自动化截图辅助（自检用）：LR_SHOT=路径 LR_SHOT_VIEW=v3 [LR_SHOT_THEME=sea] node electron .
  if (process.env.LR_SHOT) {
    win.webContents.once('did-finish-load', async () => {
      const view = process.env.LR_SHOT_VIEW || '';
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      await wait(2400);
      if (process.env.LR_SHOT_THEME) {
        try { await win.webContents.executeJavaScript(`window.LRTheme && LRTheme.apply(${JSON.stringify(process.env.LR_SHOT_THEME)})`); } catch (e) { console.error('theme failed', e); }
        await wait(600);
      }
      if (view) {
        try {
          const r = await win.webContents.executeJavaScript(`(() => { const b = document.querySelector('[data-view="${view}"]'); if (!b) return 'no-tab'; b.click(); return 'clicked:' + document.querySelector('button[data-view].on')?.dataset.view; })();`);
          console.log('switch view:', view, '->', r);
        } catch (e) { console.error('switch view failed', e); }
        await wait(2600);
      }
      if (process.env.LR_SHOT_JS) { try { await win.webContents.executeJavaScript(process.env.LR_SHOT_JS); await wait(900); } catch (e) { console.error('shot js failed', e); } }
      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.LR_SHOT, img.toPNG());
        console.log('shot saved:', process.env.LR_SHOT);
      } catch (e) { console.error('shot failed', e); }
      quitApp();
    });
  }
}

app.whenReady().then(async () => {
  try {
    initUpdater();
    registerShellIpc();
    loadTrayPrefs();
    const info = await startServer();
    serverUrl = info.url;
    createWindow(info.url);
    createTray();
    scheduleBackgroundUpdateCheck();
  } catch (e) {
    dialog.showErrorBox('WildCode 获客雷达 启动失败', String(e && e.stack || e));
    app.quit();
  }
});

app.on('before-quit', () => { isQuitting = true; });
app.on('will-quit', () => {
  if (updateBootTimer) clearTimeout(updateBootTimer);
  if (updateIntervalTimer) clearInterval(updateIntervalTimer);
  destroyTray();
});
app.on('window-all-closed', () => {
  try { if (appServer) appServer.stop(); } catch {}
  app.quit();
});
process.on('exit', () => { try { if (appServer) appServer.stop(); } catch {} });