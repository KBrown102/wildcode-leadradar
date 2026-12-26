// 环境检查 + 工具下载/部署任务
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { DDR, douyinStatus, ddrExe, ddrBundled } from './sources/douyin.mjs';
import { wechatStatus } from './sources/wechat.mjs';
import { qqStatus } from './sources/qq.mjs';

export const WEFLOW = {
  name: 'WeFlow-Lite',
  version: '1.7.0',
  installerName: 'WeFlow-Lite-1.7.0-x64-Setup.exe',
  installerSha256: '016d94b58b6a9c44a20e9ea07c6a3d65fcf3bee715e73330ac596edad863de9e',
  installerUrls: [
    'https://gh-proxy.com/https://github.com/hicccc77/WeFlow/releases/download/v1.7.0/WeFlow-Lite-1.7.0-x64-Setup.exe',
    'https://github.com/hicccc77/WeFlow/releases/download/v1.7.0/WeFlow-Lite-1.7.0-x64-Setup.exe',
  ],
  exe: path.join(process.env.LOCALAPPDATA || '', 'Programs', 'WeFlow-Lite', 'WeFlow-Lite.exe'),
  api: 'http://127.0.0.1:5031',
  releasePage: 'https://github.com/hicccc77/WeFlow/releases',
};

export async function weflowStatus() {
  const installed = fs.existsSync(WEFLOW.exe);
  let running = false;
  if (installed) {
    const r = await execFileP('tasklist', ['/FI', 'IMAGENAME eq WeFlow-Lite.exe', '/NH']);
    running = /WeFlow-Lite\.exe/i.test(r.stdout);
  }
  return { installed, running, exe: WEFLOW.exe, version: WEFLOW.version, api: WEFLOW.api };
}

export function execFileP(exe, args, { timeout = 15000, cwd } = {}) {
  return new Promise(resolve => {
    execFile(exe, args, { timeout, cwd, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? err.message : '' });
    });
  });
}

const MB = n => (n / 1048576).toFixed(1) + ' MB';

// ---------------- 任务队列 ----------------
export function createTaskRunner() {
  const tasks = new Map();
  let seq = 0;
  function start(title, fn) {
    const id = 't' + (++seq) + '-' + Date.now().toString(36);
    const task = { id, title, status: 'running', pct: 0, note: '', logs: [], startedAt: Date.now(), endedAt: null, result: null, error: '' };
    tasks.set(id, task);
    const ctx = {
      log: (line) => { task.logs.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })}  ${line}`); if (task.logs.length > 300) task.logs.shift(); },
      progress: (pct, note) => { if (pct != null) task.pct = Math.max(0, Math.min(100, Math.round(pct))); if (note != null) task.note = note; },
    };
    (async () => {
      try {
        const result = await fn(ctx);
        task.result = result === undefined ? null : result;
        task.status = 'done'; task.pct = 100; task.note = '完成';
      } catch (e) {
        task.status = 'error'; task.error = e.message || String(e); task.note = '失败';
        ctx.log('失败：' + task.error);
      } finally { task.endedAt = Date.now(); }
    })();
    return id;
  }
  return { start, get: id => tasks.get(id) || null, list: () => [...tasks.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 20) };
}

async function download(url, dest, ctx, extraHeaders = {}) {
  ctx.log('开始下载：' + url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20 * 60 * 1000);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': 'WildCodeLeadRadar/3.0', ...extraHeaders } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length') || 0);
    const tmp = dest + '.part';
    const ws = fs.createWriteStream(tmp);
    let got = 0, last = 0;
    for await (const chunk of res.body) {
      ws.write(chunk); got += chunk.length;
      const now = Date.now();
      if (now - last > 400) { last = now; ctx.progress(total ? got / total * 100 : 0, `下载中 ${MB(got)}${total ? ' / ' + MB(total) : ''}`); }
    }
    await new Promise((ok, bad) => { ws.end(ok); ws.on('error', bad); });
    fs.renameSync(tmp, dest);
    ctx.log('下载完成：' + MB(got));
    return got;
  } finally { clearTimeout(timer); }
}

function sha256File(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try { let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); }
  finally { fs.closeSync(fd); }
  return h.digest('hex');
}

function runStreaming(exe, args, ctx, { cwd, timeout = 15 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    ctx.log('执行：' + exe + ' ' + args.join(' '));
    const child = spawn(exe, args, { cwd, windowsHide: true, shell: false });
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('执行超时')); }, timeout);
    let out = '';
    const onData = d => { const s = d.toString(); out += s; for (const line of s.split(/\r?\n/)) if (line.trim()) ctx.log(line.trim().slice(0, 200)); };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, out }); });
  });
}

// ---------------- 环境检查 ----------------
export async function envInfo(store) {
  const [nodeR, pyR, pipR, scrR, dy, wx, wf] = await Promise.all([
    execFileP('node', ['--version']),
    execFileP('python', ['--version']),
    execFileP('python', ['-m', 'pip', '--version']),
    execFileP('python', ['-m', 'pip', 'show', 'scrapling']),
    douyinStatus(),
    wechatStatus(store.settings),
    weflowStatus(),
  ]);
  const scrVer = (scrR.stdout.match(/Version:\s*(\S+)/) || [])[1] || '';
  const rootDir = store.appRoot;
  const electronExe = path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe');
  const checks = [
    { id: 'douyin', name: 'DouyinDataReview（抖音群采集器）', ok: dy.installed, detail: dy.bundled ? `已随项目内置 v${DDR.version}（tools\\DouyinDataReview）` : (dy.installed ? '本机已安装 v' + DDR.version : '未内置也未安装'), hint: '项目内置，免下载安装；直接点「启动采集器」，登录抖音并打开「接收聊天」即可' },
    { id: 'electron', name: 'Electron 桌面壳', ok: fs.existsSync(electronExe) || !!process.versions.electron, detail: process.versions.electron && !fs.existsSync(electronExe) ? '已打包运行（v' + process.versions.electron + '）' : (fs.existsSync(electronExe) ? 'electron.exe 就绪（' + (process.versions.electron ? 'v' + process.versions.electron : 'v45.8.2') + '）' : '未找到 node_modules/electron/dist/electron.exe'), hint: '工作台自身运行依赖；源码运行需要 npm install 并下载 Electron 二进制，安装版/便携版自带' },
    { id: 'node', name: 'Node.js 运行时', ok: nodeR.code === 0, detail: nodeR.code === 0 ? '系统 node ' + nodeR.stdout.trim() + '；工作台内置 ' + process.versions.node : '未检测到系统 node（工作台内置 ' + process.versions.node + ' 可独立运行）', hint: '仅命令行调试/跑外部脚本时需要，可到 nodejs.org 或 npmmirror 下载' },
    { id: 'python', name: 'Python', ok: pyR.code === 0, detail: pyR.code === 0 ? pyR.stdout.trim() + (pipR.code === 0 ? '；' + pipR.stdout.trim() : '；pip 不可用') : '未检测到 python', hint: '装 Scrapling 网页抓取时需要；到 python.org 下载 3.10+ 并勾选 Add to PATH' },
    { id: 'scrapling', name: 'Scrapling 网页抓取', ok: !!scrVer, detail: scrVer ? '已安装 ' + scrVer : '未安装', hint: '给「搜索引擎 / 评论区」类网页源做抓取，点右侧按钮可一键 pip 安装' },
    { id: 'weflow', name: 'WeFlow-Lite（微信群读取）', ok: wf.installed, detail: wf.installed ? `已安装 v${wf.version}${wf.running ? ' · 正在运行' : ' · 未运行'}` : `未安装（v${wf.version}）`, hint: '读本机微信 4.0+ 群消息的本地工具。点右侧「下载并安装」→「启动 WeFlow」→ 在 WeFlow 窗口里完成首次设置（连接微信）→ 设置 → API 服务 → 启动服务，把访问令牌复制到下面微信群设置里' },
  ];
  return {
    runtime: { electron: process.versions.electron || '', node: process.versions.node, chrome: process.versions.chrome, platform: process.platform, arch: process.arch, pid: process.pid },
    paths: { root: rootDir, data: store.dataDir, tools: path.join(rootDir, 'tools'), downloads: path.join(rootDir, 'tools', 'downloads') },
    checks,
    douyin: { ...dy, installerSha256: DDR.installerSha256 },
    wechat: wx,
    weflow: { ...wf, installerSha256: WEFLOW.installerSha256, releasePage: WEFLOW.releasePage },
    qq: qqStatus(),
    scrapling: { installed: !!scrVer, version: scrVer },
  };
}

// ---------------- 安装动作 ----------------
export function makeToolActions(runner, store) {
  const root = store.appRoot;
  const downloadDir = path.join(root, 'tools', 'downloads');
  const chatlogDir = path.join(root, 'tools', 'chatlog');

  function installDouyin() {
    return runner.start('下载并安装 DouyinDataReview v' + DDR.version, async (ctx) => {
      if (ddrBundled()) { ctx.log('项目已内置采集器：' + DDR.bundledExe + '，不需要下载安装'); return { installed: true, exe: DDR.bundledExe, bundled: true, skipped: true }; }
      fs.mkdirSync(downloadDir, { recursive: true });
      const installer = path.join(downloadDir, DDR.installerName);
      const cached = path.join(process.env.USERPROFILE || '', 'Downloads', DDR.installerName);
      let needDownload = true;
      if (fs.existsSync(installer) && sha256File(installer) === DDR.installerSha256) {
        ctx.log('已有校验通过的安装包：' + installer); needDownload = false;
      } else if (fs.existsSync(cached) && sha256File(cached) === DDR.installerSha256) {
        ctx.log('复用本机已下载的安装包：' + cached); fs.copyFileSync(cached, installer); needDownload = false;
      }
      if (needDownload) {
        let lastErr = null;
        for (const url of DDR.installerUrls) {
          try { await download(url, installer, ctx); lastErr = null; break; }
          catch (e) { lastErr = e; ctx.log('该地址失败（' + e.message + '），换下一个'); }
        }
        if (lastErr) throw new Error('所有下载地址都失败：' + lastErr.message);
        ctx.progress(96, '校验安装包 SHA-256');
        const got = sha256File(installer);
        if (got !== DDR.installerSha256) { try { fs.unlinkSync(installer); } catch {} throw new Error('安装包 SHA-256 与公布值不一致，已删除：' + got); }
        ctx.log('SHA-256 校验通过');
      }
      if (fs.existsSync(DDR.exe)) { ctx.log('已检测到安装目录：' + DDR.exe + '，跳过安装'); return { installed: true, exe: DDR.exe, skipped: true }; }
      ctx.progress(97, '正在静默安装');
      const r = await runStreaming(installer, ['/S'], ctx, { timeout: 5 * 60 * 1000 });
      if (r.code !== 0) ctx.log('安装程序退出码 ' + r.code + '（NSIS 静默安装偶有非 0，继续检查是否装好）');
      for (let i = 0; i < 20 && !fs.existsSync(DDR.exe); i++) await new Promise(r2 => setTimeout(r2, 1500));
      if (!fs.existsSync(DDR.exe)) throw new Error('安装后仍未找到 ' + DDR.exe + '，请手动运行安装包：' + installer);
      ctx.log('安装完成：' + DDR.exe);
      return { installed: true, exe: DDR.exe };
    });
  }

  function installScrapling() {
    return runner.start('安装 Scrapling（pip）', async (ctx) => {
      ctx.progress(5, 'pip install scrapling');
      const r = await runStreaming('python', ['-m', 'pip', 'install', '-U', 'scrapling', '-i', 'https://pypi.tuna.tsinghua.edu.cn/simple'], ctx, { timeout: 10 * 60 * 1000 });
      if (r.code !== 0) throw new Error('pip 安装失败，退出码 ' + r.code + '（看日志里最后几行）');
      return { installed: true };
    });
  }

  function startDouyin() {
    return runner.start('启动 DouyinDataReview', async (ctx) => {
      const exe = ddrExe();
      if (!exe) throw new Error('没找到 DouyinDataReview：项目内置目录 tools\\DouyinDataReview 和本机安装目录都没有，请点「下载并安装」');
      ctx.log('启动：' + exe + (exe === DDR.bundledExe ? '（项目内置）' : '（本机安装）'));
      const child = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(exe) });
      child.unref();
      ctx.log('已拉起进程。抖音登录态和群消息库存在用户目录（%APPDATA%\\内容数据工作台），首次使用需在应用窗口里登录抖音并打开「接收聊天」');
      return { launched: true, exe };
    });
  }

  function testLlm() {
    return runner.start('测试模型连接', async (ctx) => {
      ctx.log(`请求 ${store.settings.llm.baseUrl} 模型 ${store.settings.llm.model}`);
      const { testConnection } = await import('./llm.mjs');
      const r = await testConnection(store.settings);
      ctx.log(`连接成功，耗时 ${r.latencyMs}ms，模型回复：${r.reply}`);
      return r;
    });
  }

  function installWeFlow() {
    return runner.start('下载并安装 WeFlow-Lite v' + WEFLOW.version, async (ctx) => {
      fs.mkdirSync(downloadDir, { recursive: true });
      const installer = path.join(downloadDir, WEFLOW.installerName);
      let needDownload = true;
      if (fs.existsSync(installer) && sha256File(installer) === WEFLOW.installerSha256) {
        ctx.log('已有校验通过的安装包：' + installer); needDownload = false;
      }
      if (needDownload) {
        let lastErr = null;
        for (const url of WEFLOW.installerUrls) {
          try { await download(url, installer, ctx); lastErr = null; break; }
          catch (e) { lastErr = e; ctx.log('该地址失败（' + e.message + '），换下一个'); }
        }
        if (lastErr) throw new Error('所有下载地址都失败：' + lastErr.message);
        ctx.progress(96, '校验安装包 SHA-256');
        const got = sha256File(installer);
        if (got !== WEFLOW.installerSha256) { try { fs.unlinkSync(installer); } catch {} throw new Error('安装包 SHA-256 与公布值不一致，已删除：' + got); }
        ctx.log('SHA-256 校验通过');
      }
      if (fs.existsSync(WEFLOW.exe)) { ctx.log('已检测到安装目录：' + WEFLOW.exe + '，跳过安装'); return { installed: true, exe: WEFLOW.exe, skipped: true }; }
      ctx.progress(97, '正在静默安装');
      const r = await runStreaming(installer, ['/S'], ctx, { timeout: 8 * 60 * 1000 });
      if (r.code !== 0) ctx.log('安装程序退出码 ' + r.code + '（NSIS 静默安装偶有非 0，继续检查是否装好）');
      for (let i = 0; i < 40 && !fs.existsSync(WEFLOW.exe); i++) await new Promise(r2 => setTimeout(r2, 1500));
      if (!fs.existsSync(WEFLOW.exe)) throw new Error('安装后仍未找到 ' + WEFLOW.exe + '，请手动运行安装包：' + installer);
      ctx.log('安装完成：' + WEFLOW.exe);
      return { installed: true, exe: WEFLOW.exe };
    });
  }

  function startWeFlow() {
    return runner.start('启动 WeFlow-Lite', async (ctx) => {
      if (!fs.existsSync(WEFLOW.exe)) throw new Error('还没安装 WeFlow-Lite，先点「下载并安装」');
      const st = await weflowStatus();
      if (st.running) { ctx.log('WeFlow-Lite 已在运行'); return { launched: true, already: true }; }
      ctx.log('启动：' + WEFLOW.exe);
      const child = spawn(WEFLOW.exe, [], { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(WEFLOW.exe) });
      child.unref();
      ctx.log('已拉起进程。首次启动要解包运行环境，可能要等 1～4 分钟；进入界面后按引导完成「连接微信」（图片密钥选自动获取），');
      ctx.log('之后在 WeFlow 里打开「设置 → API 服务 → 启动服务」，把访问令牌复制到本页「微信群」设置，再点「重新检测」。');
      return { launched: true };
    });
  }

  return {
    installDouyin, installScrapling, startDouyin, testLlm, installWeFlow, startWeFlow,
    chatlogDir,
    notAvailable: (tool) => runner.start('chatlog 下载', async (ctx) => {
      ctx.log('chatlog 官方仓库已于 2025-10 停止公开分发，工作台不再内置它的下载。');
      ctx.log('如果你本机已有 chatlog，直接在它的界面里开启 HTTP 服务（默认 127.0.0.1:5030），然后回到「多源接入」点「重新检测」。');
      throw new Error('chatlog 需自备，不在工作台内下载');
    }),
  };
}