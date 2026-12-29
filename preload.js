// WildCode 获客雷达 · preload
// 只暴露窗口控制（参照 wildcode-wallpaper 的 system 通道），其余一律走本地 HTTP 接口。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lrShell', {
  minimize: () => ipcRenderer.invoke('shell:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('shell:toggle-maximize'),
  close: () => ipcRenderer.invoke('shell:close'),
  isMaximized: () => ipcRenderer.invoke('shell:is-maximized'),
  onMaximizeChange: (cb) => {
    const listener = (_e, v) => cb(!!v);
    ipcRenderer.on('shell:maximize-changed', listener);
    return () => ipcRenderer.removeListener('shell:maximize-changed', listener);
  },
  // 托盘菜单指令：{ type:'go', view:'v8' } 或 { type:'sync' }
  onTrayCommand: (cb) => {
    const listener = (_e, cmd) => cb(cmd || {});
    ipcRenderer.on('tray:command', listener);
    return () => ipcRenderer.removeListener('tray:command', listener);
  },
  // 自动更新：状态查询、手动检查/下载/安装、打开 Releases
  getUpdateState: () => ipcRenderer.invoke('update:state'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openReleases: () => ipcRenderer.invoke('update:open-releases'),
  onUpdateState: (cb) => {
    const listener = (_e, v) => cb(v || {});
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
});