// WildCode 获客雷达 (WildCodeLeadRadar) · Electron 桌面壳
// 启动本地 HTTP 服务（server/index.mjs），再用一个无边框窗口加载它。
// 窗口壳参照 wildcode-wallpaper：frame:false + 自绘窗口按钮（preload 走 IPC），底色跟主题走。
const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = __dirname; // 打包后是 resources/app（asar 关闭，保持真实文件，server/tools 可直接 spawn）
// 开发时数据放项目 data/；打包后安装目录只读，数据改放用户目录（%APPDATA%\WildCode 获客雷达\data）
const DATA_DIR = app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(ROOT, 'data');
const DEFAULT_BG = '#121316'; // 岩灰主题底色，避免加载时白屏
let win = null;
let appServer = null;

// 只允许一个工作台实例在跑
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
}

app.setAppUserModelId('com.wildcode.leadradar');
app.setName('WildCode 获客雷达');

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
}

function createWindow(url) {
  win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: DEFAULT_BG,
    title: 'WildCode 获客雷达',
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
  win.once('ready-to-show', () => win.show());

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
      app.quit();
    });
  }
}

app.whenReady().then(async () => {
  try {
    registerShellIpc();
    const info = await startServer();
    createWindow(info.url);
  } catch (e) {
    dialog.showErrorBox('WildCode 获客雷达 启动失败', String(e && e.stack || e));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  try { if (appServer) appServer.stop(); } catch {}
  app.quit();
});
process.on('exit', () => { try { if (appServer) appServer.stop(); } catch {} });