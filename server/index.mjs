// WildCode 获客雷达 · · 本地 HTTP 服务
// 既能被 Electron 主进程 import 启动，也能 `node server/index.mjs` 单独跑（浏览器访问）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Store } from './store.mjs';
import { runCoarse, runHeuristic, runLlm, syncAll, injectMessage, buildReport, ensureReport, reapplyThresholds } from './pipeline.mjs';
import { douyinStatus } from './sources/douyin.mjs';
import { wechatStatus } from './sources/wechat.mjs';
import { qqStatus, importQQText } from './sources/qq.mjs';
import { createTaskRunner, envInfo, makeToolActions } from './tools.mjs';
import { testConnection } from './llm.mjs';
import { createWebScan } from './webscan.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(__dirname, '..', 'web');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 5e6) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { if (!data) return resolve({}); try { resolve(JSON.parse(data)); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
const toDay = (ts) => { const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

export function createApp({ rootDir, dataDir, port = 47890 } = {}) {
  const appRoot = rootDir || path.join(__dirname, '..');
  const dDir = dataDir || path.join(appRoot, 'data');
  const store = new Store(dDir);
  store.appRoot = appRoot;
  const runner = createTaskRunner();
  const actions = makeToolActions(runner, store);
  // 平台搜索（1.0 扫描器 + 线索库合并）
  const webscan = createWebScan({ appRoot, dataDir: dDir, log: m => console.log(m) });
  const bg = { syncing: false, lastRunAt: 0, lastError: '', lastSummary: null };

  async function doSync({ platforms = ['douyin', 'wechat'], auto = false, log = () => {} } = {}) {
    if (bg.syncing) return { skipped: true, reason: '正在同步中' };
    bg.syncing = true; bg.lastError = '';
    try {
      const r = await syncAll(store, { platforms, log });
      // 自动 AI（只有配置了模型且打开自动开关才跑）
      let llm = null;
      if (store.settings.llm.enabled && store.settings.autoAi) {
        try { llm = await runLlm(store, { limit: store.settings.llm.maxPerRun || 20, log }); log(`模型判定：${llm.scored} 条成功 / ${llm.failed} 条失败`); }
        catch (e) { llm = { scored: 0, failed: 0, errors: [e.message] }; log('模型判定失败：' + e.message); }
      }
      bg.lastRunAt = Date.now(); bg.lastSummary = { ...r, llm, auto, at: Date.now() };
      return bg.lastSummary;
    } catch (e) { bg.lastError = e.message; throw e; }
    finally { bg.syncing = false; }
  }

  async function overview() {
    const stats = store.stats();
    const today = toDay(Date.now());
    const rep = ensureReport(store, today);
    const dy = await douyinStatus();
    const wx = await wechatStatus(store.settings);
    const hard = store.leadsDoc.leads.filter(l => l.kind === 'hard' && l.state !== 'lost').length;
    const soft = store.leadsDoc.leads.filter(l => l.kind === 'soft' && l.state !== 'lost').length;
    const follow = store.leadsDoc.leads.filter(l => l.state === 'contacted').length;
    return {
      stats: { ...stats, hardLive: hard, softLive: soft, following: follow },
      sources: {
        douyin: { installed: dy.installed, running: dy.running, account: dy.account, rooms: stats.monitoredRooms, totalRooms: stats.totalRooms, dbTotal: dy.sqlite.total || 0, newest: dy.sqlite.newest || 0 },
        wechat: { reachable: wx.reachable, ready: wx.ready !== false, rooms: wx.rooms, error: wx.error, backend: wx.backend || '', backendName: wx.backend === 'weflow' ? 'WeFlow' : wx.backend === 'chatlog' ? 'chatlog' : '' },
        qq: (() => { const q = qqStatus(); return { detected: q.detected, adapter: q.adapter }; })(),
      },
      bg, report: rep,
      charts: store.chartData(14),
      webscan: webscan.summary(14),
      settings: { scanDays: store.settings.scanDays, llmEnabled: store.settings.llm.enabled, autoSync: store.settings.autoSync },
    };
  }

  async function handle(req, res) {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    const method = req.method || 'GET';

    // ---------- 静态资源 ----------
    if (!p.startsWith('/api/')) {
      let f = p === '/' ? '/index.html' : p;
      const file = path.join(WEB_DIR, path.normalize(f).replace(/^([/\\])+/, ''));
      if (!file.startsWith(WEB_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }

    try {
      // ---------- 总览 ----------
      if (method === 'GET' && p === '/api/overview') return sendJson(res, 200, await overview());

      // ---------- 数据源 ----------
      if (method === 'GET' && p === '/api/sources') {
        const dy = await douyinStatus();
        const wx = await wechatStatus(store.settings);
        const qq = qqStatus();
        const rooms = Object.values(store.sources.douyin.rooms || {}).sort((a, b) => (b.monitored - a.monitored) || (b.count - a.count));
        const wxRooms = Object.values(store.sources.wechat.rooms || {}).sort((a, b) => (b.monitored - a.monitored) || ((b.last || 0) - (a.last || 0)));
        return sendJson(res, 200, {
          douyin: dy, wechat: wx, qq, rooms, wechatRooms: wxRooms,
          platforms: webscan.platforms.list(), presets: webscan.platforms.presets(), hiddenBuiltins: webscan.platforms.hiddenBuiltins(),
          lastSyncAt: store.sources.douyin.lastSyncAt || null,
          wechatLastSyncAt: store.sources.wechat.lastSyncAt || null,
          bg, settings: { scanDays: store.settings.scanDays, roomKeyword: store.settings.roomKeyword, autoSync: store.settings.autoSync, syncIntervalMin: store.settings.syncIntervalMin },
        });
      }
      if (method === 'POST' && p === '/api/sources/sync') {
        const body = await readBody(req);
        const platforms = body.platform === 'wechat' ? ['wechat'] : (body.platform === 'all' ? ['douyin', 'wechat'] : ['douyin']);
        const title = platforms.includes('wechat') && platforms.includes('douyin') ? '同步全部来源' : (platforms[0] === 'wechat' ? '同步微信群' : '同步抖音群');
        const id = runner.start(title, async (ctx) => {
          const r = await doSync({ platforms, log: ctx.log });
          ctx.progress(100, '完成');
          return r;
        });
        return sendJson(res, 200, { taskId: id });
      }
      if (method === 'POST' && p === '/api/sources/qq/import') {
        const body = await readBody(req);
        const r = importQQText(store, { roomName: body.roomName, text: body.text });
        const coarse = runCoarse(store);
        const heur = runHeuristic(store);
        store.flushMessages(); store.saveLeads();
        return sendJson(res, 200, { ...r, coarse, heur });
      }
      if (method === 'POST' && p === '/api/rooms/toggle') {
        const body = await readBody(req);
        const platform = body.platform === 'wechat' ? 'wechat' : 'douyin';
        const room = (store.sources[platform].rooms || {})[body.roomId];
        if (!room) return sendJson(res, 404, { error: '没有这个群' });
        room.monitored = body.monitored === undefined ? !room.monitored : !!body.monitored;
        store.saveSources();
        return sendJson(res, 200, { ok: true, room });
      }

      // ---------- 消息泵 ----------
      if (method === 'GET' && p === '/api/messages') {
        const view = u.searchParams.get('view') || 'all';
        const platform = u.searchParams.get('platform') || '';
        const q = (u.searchParams.get('q') || '').trim().toLowerCase();
        const limit = Math.min(400, Number(u.searchParams.get('limit') || 150));
        let list = store.messages;
        if (platform) list = list.filter(m => m.p === platform);
        if (view === 'passed') list = list.filter(m => m.coarse && m.coarse.pass);
        else if (view === 'dropped') list = list.filter(m => m.coarse && !m.coarse.pass);
        if (q) list = list.filter(m => (m.text || '').toLowerCase().includes(q) || (m.roomName || '').toLowerCase().includes(q) || (m.senderName || '').toLowerCase().includes(q));
        const st = store.stats();
        return sendJson(res, 200, {
          total: list.length, stats: st,
          items: list.slice(0, limit).map(m => ({ id: m.id, p: m.p, room: m.roomName, sender: m.senderName, ts: m.ts, text: m.text, t: m.t, coarse: m.coarse || null, ai: m.ai ? { score: m.ai.score, type: m.ai.type, engine: m.ai.engine, model: m.ai.model || '', summary: m.ai.summary || '', fields: m.ai.fields || {}, opener: m.ai.opener || '' } : null })),
        });
      }
      if (method === 'POST' && p === '/api/messages/inject') {
        const body = await readBody(req);
        if (!body.text || !String(body.text).trim()) return sendJson(res, 400, { error: '内容不能为空' });
        const m = injectMessage(store, { roomName: body.roomName || '手动录入', senderName: body.senderName || '测试发言', text: body.text });
        return sendJson(res, 200, { message: m });
      }
      if (method === 'POST' && p === '/api/pipeline/coarse') {
        const r = runCoarse(store); runHeuristic(store);
        return sendJson(res, 200, { ...r, stats: store.stats() });
      }
      if (method === 'POST' && p === '/api/pipeline/score') {
        const body = await readBody(req);
        if (body.mode === 'heuristic') {
          const r = runHeuristic(store, { force: true });
          return sendJson(res, 200, { ok: true, ...r, stats: store.stats() });
        }
        // LLM
        if (!store.settings.llm.enabled) return sendJson(res, 400, { error: '还没启用模型：先到「环境与工具」填模型地址/Key 并勾选启用' });
        const limit = Math.max(1, Math.min(200, Number(body.limit || store.settings.llm.maxPerRun || 20)));
        const id = runner.start(`AI 判定 ${limit} 条候选`, async (ctx) => {
          const r = await runLlm(store, { limit, log: ctx.log });
          return r;
        });
        return sendJson(res, 200, { taskId: id });
      }

      // ---------- 线索 ----------
      if (method === 'GET' && p === '/api/leads') {
        const state = u.searchParams.get('state') || '';
        const kind = u.searchParams.get('kind') || '';
        const q = (u.searchParams.get('q') || '').trim().toLowerCase();
        let leads = store.leadsDoc.leads.slice();
        if (state) leads = leads.filter(l => l.state === state);
        if (kind) leads = leads.filter(l => l.kind === kind);
        if (q) leads = leads.filter(l => [l.text, l.room, l.sender, l.summary, l.id].join(' ').toLowerCase().includes(q));
        leads.sort((a, b) => (b.score - a.score) || (b.ts - a.ts));
        const counts = {};
        for (const l of store.leadsDoc.leads) counts[l.state] = (counts[l.state] || 0) + 1;
        return sendJson(res, 200, { total: leads.length, counts, leads });
      }
      let mm;
      if ((mm = p.match(/^\/api\/leads\/([^/]+)$/)) && method === 'GET') {
        const lead = store.getLead(decodeURIComponent(mm[1]));
        if (!lead) return sendJson(res, 404, { error: '线索不存在' });
        const ctxMsgs = store.messages.filter(m => m.room === lead.roomId && Math.abs(m.ts - lead.ts) <= 10 * 60 * 1000 && m.t === 'text').sort((a, b) => a.ts - b.ts).slice(-14)
          .map(m => ({ id: m.id, ts: m.ts, sender: m.senderName, text: m.text, mine: m.id === lead.msgId }));
        return sendJson(res, 200, { lead, context: ctxMsgs });
      }
      if ((mm = p.match(/^\/api\/leads\/([^/]+)\/state$/)) && method === 'POST') {
        const body = await readBody(req);
        const allow = ['new', 'contacted', 'replied', 'quoted', 'won', 'hold', 'lost'];
        if (!allow.includes(body.state)) return sendJson(res, 400, { error: '未知状态' });
        const lead = store.setLeadState(decodeURIComponent(mm[1]), body.state, body.note || '');
        return lead ? sendJson(res, 200, { lead }) : sendJson(res, 404, { error: '线索不存在' });
      }
      if ((mm = p.match(/^\/api\/leads\/([^/]+)\/note$/)) && method === 'POST') {
        const body = await readBody(req);
        if (!body.text || !String(body.text).trim()) return sendJson(res, 400, { error: '内容不能为空' });
        const lead = store.addLeadNote(decodeURIComponent(mm[1]), String(body.text).slice(0, 500));
        return lead ? sendJson(res, 200, { lead }) : sendJson(res, 404, { error: '线索不存在' });
      }
      if ((mm = p.match(/^\/api\/leads\/([^/]+)\/opener$/)) && method === 'POST') {
        const body = await readBody(req);
        const lead = store.getLead(decodeURIComponent(mm[1]));
        if (!lead) return sendJson(res, 404, { error: '线索不存在' });
        lead.opener = String(body.opener || '').slice(0, 300); lead.updatedAt = Date.now(); store.saveLeads();
        return sendJson(res, 200, { lead });
      }

      // ---------- 简报 ----------
      if (method === 'GET' && p === '/api/report') {
        const day = u.searchParams.get('date') || toDay(Date.now());
        const rep = ensureReport(store, day);
        return sendJson(res, 200, { report: rep, dates: Object.keys(store.reports).sort().reverse().slice(0, 14) });
      }
      if (method === 'POST' && p === '/api/report/generate') {
        const body = await readBody(req);
        const day = body.date || toDay(Date.now());
        store.reports[day] = buildReport(store, day); store.saveReports();
        return sendJson(res, 200, { report: store.reports[day] });
      }

      // ---------- 设置 ----------
      if (method === 'GET' && p === '/api/settings') return sendJson(res, 200, { settings: store.settings });
      if (method === 'POST' && p === '/api/settings') {
        const body = await readBody(req);
        const s = store.settings;
        const num = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
        if (body.scanDays !== undefined) s.scanDays = num(body.scanDays, s.scanDays, 1, 365);
        const oldHard = s.hardThreshold, oldSoft = s.softThreshold;
        if (body.hardThreshold !== undefined) s.hardThreshold = num(body.hardThreshold, s.hardThreshold, 0.35, 0.95);
        if (body.softThreshold !== undefined) s.softThreshold = num(body.softThreshold, s.softThreshold, 0.1, s.hardThreshold - 0.05);
        if (body.hardThreshold !== undefined && s.softThreshold >= s.hardThreshold) s.softThreshold = Math.max(0.05, s.hardThreshold - 0.1);
        if (body.autoSync !== undefined) s.autoSync = !!body.autoSync;
        if (body.syncIntervalMin !== undefined) s.syncIntervalMin = num(body.syncIntervalMin, s.syncIntervalMin, 1, 240);
        if (body.autoAi !== undefined) s.autoAi = !!body.autoAi;
        if (body.reportHour !== undefined) s.reportHour = num(body.reportHour, s.reportHour, 0, 23);
        if (body.roomKeyword !== undefined) s.roomKeyword = String(body.roomKeyword).slice(0, 200);
        if (body.llm && typeof body.llm === 'object') {
          const l = body.llm;
          if (l.enabled !== undefined) s.llm.enabled = !!l.enabled;
          if (l.baseUrl !== undefined) s.llm.baseUrl = String(l.baseUrl).trim().slice(0, 300);
          if (l.model !== undefined) s.llm.model = String(l.model).trim().slice(0, 100);
          if (l.apiKey !== undefined) s.llm.apiKey = String(l.apiKey).trim().slice(0, 300);
          if (l.maxPerRun !== undefined) s.llm.maxPerRun = num(l.maxPerRun, s.llm.maxPerRun, 1, 200);
          if (l.timeoutSec !== undefined) s.llm.timeoutSec = num(l.timeoutSec, s.llm.timeoutSec, 5, 180);
        }
        if (body.wechat && typeof body.wechat === 'object') {
          if (body.wechat.baseUrl !== undefined) s.wechat.baseUrl = String(body.wechat.baseUrl).trim().slice(0, 200);
          if (body.wechat.weflowUrl !== undefined) s.wechat.weflowUrl = String(body.wechat.weflowUrl).trim().slice(0, 200);
          if (body.wechat.token !== undefined) s.wechat.token = String(body.wechat.token).trim().slice(0, 300);
          if (body.wechat.mode !== undefined && ['auto', 'weflow', 'chatlog'].includes(body.wechat.mode)) s.wechat.mode = body.wechat.mode;
        }
        if (body.appearance && typeof body.appearance === 'object') {
          const a = body.appearance;
          const THEME_IDS = ['rock', 'sea', 'pine', 'sand', 'paper'];
          if (a.theme !== undefined && THEME_IDS.includes(a.theme)) s.appearance.theme = a.theme;
          if (a.accent !== undefined) {
            const ac = String(a.accent).trim();
            s.appearance.accent = /^#[0-9a-fA-F]{6}$/.test(ac) ? ac : '';
          }
        }
        store.saveSettings();
        if (s.hardThreshold !== oldHard || s.softThreshold !== oldSoft) { reapplyThresholds(store); }
        return sendJson(res, 200, { settings: s });
      }

      // ---------- 环境与工具 ----------
      if (method === 'GET' && p === '/api/env') return sendJson(res, 200, await envInfo(store));
      if (method === 'POST' && p === '/api/tools/douyin/install') return sendJson(res, 200, { taskId: actions.installDouyin() });
      if (method === 'POST' && p === '/api/tools/douyin/start') return sendJson(res, 200, { taskId: actions.startDouyin() });
      if (method === 'POST' && p === '/api/tools/weflow/install') return sendJson(res, 200, { taskId: actions.installWeFlow() });
      if (method === 'POST' && p === '/api/tools/weflow/start') return sendJson(res, 200, { taskId: actions.startWeFlow() });
      if (method === 'POST' && p === '/api/tools/scrapling/install') return sendJson(res, 200, { taskId: actions.installScrapling() });
      if (method === 'POST' && p === '/api/tools/chatlog/download') return sendJson(res, 200, { taskId: actions.notAvailable() });
      if (method === 'POST' && p === '/api/tools/llm/test') return sendJson(res, 200, { taskId: actions.testLlm() });
      if (method === 'GET' && p === '/api/tasks') return sendJson(res, 200, { tasks: runner.list() });
      if ((mm = p.match(/^\/api\/tasks\/([^/]+)$/)) && method === 'GET') {
        const t = runner.get(decodeURIComponent(mm[1]));
        return t ? sendJson(res, 200, t) : sendJson(res, 404, { error: '任务不存在' });
      }
      if (method === 'POST' && p === '/api/open') {
        const body = await readBody(req);
        const map = { data: store.dataDir, tools: path.join(appRoot, 'tools'), downloads: path.join(appRoot, 'tools', 'downloads'), douyin: path.join(process.env.APPDATA || '', '内容数据工作台', 'collector') };
        const dir = map[body.target];
        if (!dir) return sendJson(res, 400, { error: '未知目录' });
        try { fs.mkdirSync(dir, { recursive: true }); spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref(); } catch {}
        return sendJson(res, 200, { ok: true, dir });
      }
      if (method === 'POST' && p === '/api/llm/test-direct') {
        const r = await testConnection(store.settings).catch(e => ({ ok: false, error: e.message }));
        return sendJson(res, 200, r);
      }

      // ---------- 平台搜索（获客雷达 1.0 / 2.0 合并） ----------
      if (method === 'GET' && p === '/api/webscan/platforms') {
        return sendJson(res, 200, { platforms: webscan.platforms.list(), presets: webscan.platforms.presets(), hiddenBuiltins: webscan.platforms.hiddenBuiltins() });
      }
      if (method === 'POST' && p === '/api/webscan/platforms') {
        const body = await readBody(req);
        try {
          const platform = webscan.platforms.save(body);
          return sendJson(res, 200, { ok: true, platform, platforms: webscan.platforms.list(), hiddenBuiltins: webscan.platforms.hiddenBuiltins() });
        } catch (e) { return sendJson(res, 400, { error: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/platforms/restore') {
        const body = await readBody(req);
        try {
          webscan.platforms.restore(body.id);
          return sendJson(res, 200, { ok: true, platforms: webscan.platforms.list(), hiddenBuiltins: webscan.platforms.hiddenBuiltins() });
        } catch (e) { return sendJson(res, 400, { error: e.message }); }
      }
      if (method === 'DELETE' && (mm = p.match(/^\/api\/webscan\/platforms\/([^/]+)$/))) {
        try {
          const r = webscan.platforms.remove(decodeURIComponent(mm[1]));
          return sendJson(res, 200, { ...r, platforms: webscan.platforms.list(), hiddenBuiltins: webscan.platforms.hiddenBuiltins() });
        } catch (e) { return sendJson(res, 400, { error: e.message }); }
      }
      if (method === 'GET' && p === '/api/webscan/status') return sendJson(res, 200, await webscan.status());
      if (method === 'POST' && p === '/api/webscan/ensure') {
        try { const h = await webscan.ensure(); return sendJson(res, 200, { ok: true, scanner: h }); }
        catch (e) { return sendJson(res, 200, { ok: false, error: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/session') {
        const body = await readBody(req);
        try { return sendJson(res, 200, await webscan.probeSession(body.platforms)); }
        catch (e) { return sendJson(res, 200, { platforms: {}, source: 'none', warn: e.message, error: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/open') {
        const body = await readBody(req);
        try { return sendJson(res, 200, await webscan.openLogin(String(body.platform || ''))); }
        catch (e) { return sendJson(res, 200, { ok: false, msg: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/import-cookies') {
        try { return sendJson(res, 200, await webscan.importCookies()); }
        catch (e) { return sendJson(res, 200, { ok: false, msg: e.message }); }
      }
      if (method === 'GET' && p === '/api/webscan/leads') {
        return sendJson(res, 200, webscan.list({ state: u.searchParams.get('state') || '', pf: u.searchParams.get('pf') || '', q: (u.searchParams.get('q') || '').trim(), run: u.searchParams.get('run') || '' }));
      }
      if (method === 'POST' && p === '/api/webscan/ingest') {
        const body = await readBody(req);
        try { return sendJson(res, 200, webscan.ingest(body)); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/import-legacy') {
        try { return sendJson(res, 200, webscan.importLegacy()); } catch (e) { return sendJson(res, 500, { error: e.message }); }
      }
      if (method === 'GET' && p === '/api/webscan/export.csv') {
        const csv = webscan.csv({ state: u.searchParams.get('state') || '', pf: u.searchParams.get('pf') || '', q: (u.searchParams.get('q') || '').trim(), run: u.searchParams.get('run') || '' });
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="platform-leads.csv"', 'Cache-Control': 'no-store' });
        return res.end(csv);
      }
      if ((mm = p.match(/^\/api\/webscan\/leads\/([^/]+)\/state$/)) && method === 'POST') {
        const body = await readBody(req);
        try {
          const lead = webscan.setState(decodeURIComponent(mm[1]), body.state, body.note);
          return lead ? sendJson(res, 200, { lead }) : sendJson(res, 404, { error: '线索不存在' });
        } catch (e) { return sendJson(res, 400, { error: e.message }); }
      }
      if (method === 'POST' && p === '/api/webscan/open-url') {
        const body = await readBody(req);
        const url = String(body.url || '');
        if (!/^https?:\/\//i.test(url)) return sendJson(res, 400, { error: '只支持 http/https 链接' });
        try { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {}
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: '接口不存在：' + method + ' ' + p });
    } catch (e) {
      return sendJson(res, 500, { error: e.message || String(e) });
    }
  }

  const server = http.createServer((req, res) => { handle(req, res).catch(e => { try { sendJson(res, 500, { error: e.message }); } catch {} }); });

  // 后台定时同步
  let timer = null;
  function startScheduler() {
    if (timer) return;
    timer = setInterval(() => {
      if (!store.settings.autoSync || bg.syncing) return;
      if (Date.now() - bg.lastRunAt < (store.settings.syncIntervalMin || 5) * 60000) return;
      bg.lastRunAt = Date.now();
      doSync({ platforms: ['douyin', 'wechat'] }).catch(() => {});
    }, 30000);
    if (timer.unref) timer.unref();
  }

  function start() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        const actual = typeof addr === 'object' && addr ? addr.port : port;
        startScheduler();
        resolve({ port: actual, url: `http://127.0.0.1:${actual}`, store });
      });
    });
  }
  function stop() { try { server.close(); } catch {} if (timer) clearInterval(timer); try { webscan.stop(); } catch {} }
  return { start, stop, server, store, doSync, bg };
}

// 直接 node server/index.mjs 启动
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LR_PORT || 47890);
  const app = createApp({ port });
  app.start().then(({ url }) => {
    console.log('[WildCode 获客雷达] 服务已启动：' + url);
    if (process.env.LR_OPEN === '1') {
      const cmd = process.platform === 'win32' ? 'cmd' : 'xdg-open';
      const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
      spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
    }
  }).catch(e => { console.error('启动失败：' + e.message); process.exit(1); });
}