// 平台搜索（获客雷达 1.0 / 2.0 的扫描器与线索库，合并进 3.0 工作台）
// - 扫描器沿用 1.0 的 scan.js（复制在 tools/scanner/scan.js），由本模块按需拉起子进程（默认 127.0.0.1:18766）
// - 线索、检索记录落在 data/webscan/ 下，不再依赖浏览器 localStorage
// - 打分与三套开场白沿用 1.0 的规则，只是去掉随机数，改成按标题哈希取固定值（同一帖重扫分数不变）
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const SCAN_PORT = Number(process.env.LR_WEBSCAN_PORT || 18766);
const SCAN_HOST = '127.0.0.1';
const SCAN_BASE = `http://${SCAN_HOST}:${SCAN_PORT}`;

export const PF_CN = { tieba: '贴吧', bili: 'B站', zhihu: '知乎', xhs: '小红书', douyin: '抖音', x: 'X' };
export const PF_HEX = { xhs: '#ff3d81', douyin: '#00e5ff', zhihu: '#3d7bff', x: '#e8f4ff', tieba: '#ffb020', bili: '#9fe8ff' };
const PF_ORDER = ['tieba', 'bili', 'zhihu', 'xhs', 'douyin', 'x'];
const SEARCH_URL = {
  tieba: k => 'https://tieba.baidu.com/f/search/res?qw=' + encodeURIComponent(k),
  bili: k => 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(k),
  zhihu: k => 'https://www.zhihu.com/search?type=content&q=' + encodeURIComponent(k),
  xhs: k => 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(k),
  douyin: k => 'https://www.douyin.com/search/' + encodeURIComponent(k),
  x: k => 'https://x.com/search?q=' + encodeURIComponent(k),
};

const STATE_NAME = { new: '新线索', contacted: '已触达', replied: '对方回了', quoted: '已报价', won: '谈成', hold: '搁置', lost: '放弃' };

// ---- 1.0 的打分与开场白规则（固定化，去掉随机）----
const INTENT_W = ['求推荐', '有没有', '找', '报价', '多少钱', '预算', '外包', '接单', '急', '合作', '求', '谁能', '怎么收费', '报价单', '长期'];
const BUDGET_RE = /([0-9]{1,2}(\.\d)?\s*[kK万wW])|([0-9]{3,6}\s*元)|预算/;
const CASES = ['预约排号小程序', '企业官网 + SEO', 'AI 客服知识库', '小游戏 Demo', '公开数据采集', '后台管理系统'];
const DELIVER = ['只做前端页面', '连后端一起', '上线后还要维护', '先出个可跑的 Demo'];
const EXTRA = ['对接企业微信', '后台管理端', '数据迁移', '多端适配'];
const hashStr = s => { let h = 0; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h; };
export function scoreOf(title, hits = []) {
  const t = String(title || '');
  let s = 34;
  INTENT_W.forEach(w => { if (t.includes(w)) s += 6; });
  if (BUDGET_RE.test(t)) s += 14;
  if (/急|尽快|这周|马上/.test(t)) s += 6;
  if (/合作|长期|分单/.test(t)) s += 5;
  s += Math.min(18, hits.length * 6);
  if (/学生党|免费|白嫖/.test(t)) s -= 14;
  s += hashStr(t) % 4;
  return Math.max(28, Math.min(97, s));
}
export function scriptsOf(lead) {
  const kw = (lead.hits && lead.hits[0]) || lead.query || '这个需求';
  const h = hashStr((lead.title || '') + kw);
  const c = CASES[h % CASES.length];
  const d = DELIVER[(h >> 3) % DELIVER.length];
  const e = EXTRA[(h >> 5) % EXTRA.length];
  return [
    { tag: '问需求', text: `你这条写的是「${kw}」。先不报价，问两个：一是有没有现成的参考样式；二是要${d}吗？这两点定了我才敢给准数。` },
    { tag: '给参照', text: `上周刚交付过一个${c}，跟你这个场景很像，能复用一半。你要是愿意，我先发个录屏给你看效果，觉得对路子再聊价。` },
    { tag: '给区间', text: `直接给个范围：3k–8k，含${d}。差价主要看你要不要${e}。你现在的量级大概是？` },
  ];
}

function readJson(file, fallback) {
  try { if (!fs.existsSync(file)) return structuredClone(fallback); return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return structuredClone(fallback); }
}
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function hasNode() {
  return new Promise(resolve => {
    execFile('node', ['--version'], { timeout: 4000, windowsHide: true }, (err, out) => resolve(!err && /^v\d+/.test(String(out || '').trim())));
  });
}

export function createWebScan({ appRoot, dataDir, log = () => {} } = {}) {
  const dir = path.join(dataDir, 'webscan');
  const script = path.join(appRoot, 'tools', 'scanner', 'scan.js');
  const leadsFile = path.join(dir, 'leads.json');
  const runsFile = path.join(dir, 'runs.json');
  let db = null;              // { seq, leads }
  let runs = null;            // [run]
  let child = null;
  let session = null;         // 最近一次登录态检测结果
  let starting = null;

  function load() {
    if (!db) { db = readJson(leadsFile, { seq: 0, leads: [] }); if (!Array.isArray(db.leads)) db = { seq: 0, leads: [] }; if (!db.seq) db.seq = db.leads.reduce((m, l) => Math.max(m, Number(String(l.id || '').replace(/\D/g, '')) || 0), 0); }
    if (!runs) { const r = readJson(runsFile, { runs: [] }); runs = Array.isArray(r) ? r : (Array.isArray(r.runs) ? r.runs : []); }
  }
  function saveLeads() { writeJson(leadsFile, db); }
  function saveRuns() { writeJson(runsFile, { runs }); }

  async function health(timeoutMs = 1200) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(SCAN_BASE + '/health', { signal: ctrl.signal });
      if (!res.ok) return null;
      const j = await res.json();
      return j && j.ok ? j : null;
    } catch { return null; }
    finally { clearTimeout(timer); }
  }

  async function spawnScanner() {
    if (!fs.existsSync(script)) throw new Error('找不到扫描器脚本：' + script);
    const env = {
      ...process.env,
      LEADRADAR_SCAN_PORT: String(SCAN_PORT),
      LEADRADAR_DATA_DIR: dir,
    };
    let exe = 'node', args = [script], extra = {};
    if (!(await hasNode())) {
      // 系统没装 node 时，用工作台自带 Electron 以 Node 模式跑
      exe = process.execPath; args = [script]; extra = { ELECTRON_RUN_AS_NODE: '1' };
      log('[webscan] 系统 node 不可用，改用工作台内置 Node 运行扫描器');
    }
    const c = spawn(exe, args, { env: { ...env, ...extra }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    c.stdout && c.stdout.on('data', d => log('[scan] ' + String(d).trim().slice(0, 300)));
    c.stderr && c.stderr.on('data', d => log('[scan:err] ' + String(d).trim().slice(0, 300)));
    c.on('exit', (code, sig) => { log(`[webscan] 扫描器退出 code=${code} sig=${sig || ''}`); if (child === c) child = null; });
    c.on('error', e => log('[webscan] 扫描器启动失败：' + e.message));
    child = c;
  }

  // 扫描器没起就拉起来；返回 health 对象
  async function ensure() {
    let h = await health();
    if (h) return h;
    if (!starting) {
      starting = (async () => {
        try { await spawnScanner(); } catch (e) { starting = null; throw e; }
        const t0 = Date.now();
        while (Date.now() - t0 < 9000) {
          await new Promise(r => setTimeout(r, 400));
          const hh = await health(800);
          if (hh) { starting = null; return hh; }
        }
        starting = null;
        throw new Error('扫描器 9 秒内没有起来（看任务日志里的 [scan] 输出；多半是端口 ' + SCAN_PORT + ' 被占或没装 node）');
      })();
    }
    return starting;
  }

  async function callScanner(method, p, body, timeoutMs = 20000) {
    await ensure();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const init = { method, headers: {} };
      if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
      const res = await fetch(SCAN_BASE + p, { ...init, signal: ctrl.signal });
      const text = await res.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      if (!res.ok) throw new Error((data && (data.error || data.warn || data.msg)) || `扫描器返回 ${res.status}`);
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('扫描器响应超时（' + p + '）');
      throw e;
    } finally { clearTimeout(timer); }
  }

  function platformList() { return PF_ORDER.map(k => ({ pf: k, cn: PF_CN[k], hex: PF_HEX[k] })); }

  async function status() {
    load();
    let h = null, err = '';
    try { h = await ensure(); } catch (e) { err = e.message; }
    return {
      ok: !!h, port: SCAN_PORT, baseUrl: SCAN_BASE, error: err,
      scanner: h ? { browser: h.browser, browserPath: h.browserPath, browserErr: h.browserErr || null, cdp: !!h.cdp, profile: h.profile, platforms: h.platforms || [] } : null,
      platforms: platformList(), dataDir: dir,
      counts: { leads: db.leads.length, runs: runs.length },
      session: session || null,
    };
  }

  async function probeSession(platforms) {
    const r = await callScanner('POST', '/session', { platforms }, 20000);
    session = { ...r, at: Date.now() };
    return session;
  }
  async function openLogin(platform) { return callScanner('POST', '/open', { platform }, 30000); }
  async function importCookies() { return callScanner('POST', '/import-cookies', {}, 30000); }

  function keyOf(l) { return `${l.pf}|${l.url ? 'u:' + l.url : 't:' + (l.title || '')}`; }
  function titleKey(l) { return `${l.pf}|t:${String(l.title || '').replace(/\s+/g, '').slice(0, 60)}`; }

  function mapOf() {
    const byKey = new Map(), byTitle = new Map();
    for (const l of db.leads) { byKey.set(keyOf(l), l); if (!byTitle.has(titleKey(l))) byTitle.set(titleKey(l), l); }
    return { byKey, byTitle };
  }

  // 入库：payload = { runId, query, kws, platforms, pace, leads:[...], done, stats, dup, startTs, endTs }
  function ingest(payload = {}) {
    load();
    const { byKey, byTitle } = mapOf();
    const runId = payload.runId || ('R' + Date.now().toString(36));
    const rawLeads = Array.isArray(payload.leads) ? payload.leads : [];
    let added = 0, dup = 0;
    const touched = [];
    for (const raw of rawLeads) {
      const pf = String(raw.platform || raw.pf || '');
      if (!PF_CN[pf]) continue;
      const title = String(raw.title || '').trim().slice(0, 200);
      if (!title) continue;
      const url = String(raw.url || raw.postUrl || '').trim().slice(0, 500);
      const cand = { pf, title, url };
      let old = byKey.get(keyOf(cand)) || byTitle.get(titleKey(cand));
      const hit = Array.isArray(raw.hits) && raw.hits.length ? String(raw.hits[0]) : (payload.kws && payload.kws[0]) || payload.query || '';
      if (old) {
        old.dupCount = (old.dupCount || 1) + 1;
        if (hit && !(old.hits || []).includes(hit)) old.hits = [...(old.hits || []), hit];
        const sc = scoreOf(old.title, old.hits || []);
        if (sc > (old.score || 0)) old.score = sc;
        old.lastSeenAt = Date.now();
        if (!touched.includes(old.id)) touched.push(old.id);
        dup++;
        continue;
      }
      const hits = Array.isArray(raw.hits) && raw.hits.length ? [...new Set(raw.hits.map(String))] : (hit ? [hit] : []);
      const lead = {
        id: 'W' + (++db.seq),
        pf, title,
        snippet: String(raw.snippet || '').slice(0, 300),
        url,
        searchUrl: SEARCH_URL[pf] ? SEARCH_URL[pf](hits[0] || payload.query || title) : '',
        authorName: String(raw.authorName || raw.author || '').slice(0, 60),
        forum: String(raw.forum || '').slice(0, 60),
        pubTime: Number.isFinite(Number(raw.pubTime)) && Number(raw.pubTime) > 0 ? Number(raw.pubTime) : null,
        ts: Date.now(),
        hits,
        score: scoreOf(title, hits),
        state: 'new',
        dupCount: 1,
        demo: false,
        query: String(payload.query || '').slice(0, 80),
        runId,
        origin: 'scan',
        note: '',
      };
      lead.scripts = scriptsOf(lead);
      db.leads.push(lead);
      byKey.set(keyOf(lead), lead); byTitle.set(titleKey(lead), lead);
      if (!touched.includes(lead.id)) touched.push(lead.id);
      added++;
    }
    // 检索记录：扫描结束时落一条
    if (payload.done) {
      const stats = payload.stats || {};
      const dist = {};
      for (const id of touched) { const l = db.leads.find(x => x.id === id); if (l) dist[l.pf] = (dist[l.pf] || 0) + 1; }
      const run = {
        id: runId, query: String(payload.query || ''), kws: payload.kws || [], platforms: payload.platforms || [],
        pace: payload.pace || 'normal', startTs: payload.startTs || Date.now(), endTs: payload.endTs || Date.now(),
        total: touched.length, dup: payload.dup != null ? payload.dup : (stats.dup || 0), dist, leadIds: touched, demo: false, origin: 'scan',
        note: payload.error ? ('中断：' + payload.error) : '',
      };
      const i = runs.findIndex(r => r.id === runId);
      if (i >= 0) runs[i] = run; else runs.unshift(run);
      if (runs.length > 120) runs.length = 120;
      saveRuns();
    }
    saveLeads();
    return { added, dup, touched: touched.length, total: db.leads.length, runId };
  }

  function list({ state = '', pf = '', q = '', run = '' } = {}) {
    load();
    let leads = db.leads.slice();
    if (state) leads = leads.filter(l => (l.state || 'new') === state);
    if (pf) leads = leads.filter(l => l.pf === pf);
    if (run) {
      const r = runs.find(x => x.id === run);
      const ids = new Set(r ? (r.leadIds || []) : []);
      leads = leads.filter(l => ids.has(l.id) || l.runId === run);
    }
    if (q) { const k = String(q).toLowerCase(); leads = leads.filter(l => [l.title, l.snippet, l.authorName, l.forum, l.query, (l.hits || []).join(' ')].join(' ').toLowerCase().includes(k)); }
    leads.sort((a, b) => (b.score - a.score) || (b.ts - a.ts));
    const counts = {};
    for (const l of db.leads) counts[l.state || 'new'] = (counts[l.state || 'new'] || 0) + 1;
    const byPf = {};
    for (const l of db.leads) byPf[l.pf] = (byPf[l.pf] || 0) + 1;
    return { total: leads.length, totalAll: db.leads.length, counts, byPf, runs: runs.slice(0, 60), leads };
  }

  function setState(id, state, note) {
    load();
    const allow = ['new', 'contacted', 'replied', 'quoted', 'won', 'hold', 'lost'];
    if (!allow.includes(state)) throw new Error('未知状态');
    const l = db.leads.find(x => x.id === id);
    if (!l) return null;
    l.state = state; l.updatedAt = Date.now();
    if (note !== undefined) l.note = String(note).slice(0, 300);
    saveLeads();
    return l;
  }

  function csv({ state = '', pf = '', q = '', run = '' } = {}) {
    const { leads } = list({ state, pf, q, run });
    const qc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
    const fmtT = ts => { if (!ts) return ''; const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    const head = ['编号', '平台', '标题', '摘要', '原帖链接', '作者', '版块', '发布时间', '抓取时间', '分数', '状态', '命中词', '检索词', '检索批次', '状态备注'];
    const lines = [head.map(qc).join(',')];
    for (const l of leads) {
      lines.push([l.id, PF_CN[l.pf] || l.pf, l.title, l.snippet, l.url, l.authorName, l.forum || '', fmtT(l.pubTime), fmtT(l.ts), l.score, STATE_NAME[l.state] || l.state || '新线索', (l.hits || []).join(' / '), l.query || '', l.runId || '', l.note || ''].map(qc).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  // 合并 1.0 / 2.0 的历史线索与检索记录（读它们目录下的 data/leads.json、data/runs.json）
  function importLegacy(extraDirs) {
    load();
    const dirs = [];
    if (Array.isArray(extraDirs)) dirs.push(...extraDirs);
    const up2 = path.resolve(appRoot, '..', '..');
    dirs.push(path.join(up2, '获客雷达2.0', 'data'), path.join(up2, '获客雷达', 'data'));
    const { byKey, byTitle } = mapOf();
    const result = { added: 0, updated: 0, skipped: 0, runsAdded: 0, runsSkipped: 0, sources: [] };
    const runIds = new Set(runs.map(r => r.id));
    for (const d of dirs) {
      const lf = path.join(d, 'leads.json'), rf = path.join(d, 'runs.json');
      if (!fs.existsSync(lf)) continue;
      const tag = /2\.0/.test(d) ? '2.0' : '1.0';
      const srcLeads = readJson(lf, []);
      const arr = Array.isArray(srcLeads) ? srcLeads : (Array.isArray(srcLeads.leads) ? srcLeads.leads : []);
      let touch = 0;
      for (const raw of arr) {
        const pf = String(raw.pf || raw.platform || '');
        if (!PF_CN[pf]) { result.skipped++; continue; }
        const title = String(raw.title || '').trim().slice(0, 200);
        if (!title) { result.skipped++; continue; }
        const url = String(raw.postUrl || raw.url || '').trim().slice(0, 500);
        const cand = { pf, title, url };
        const old = byKey.get(keyOf(cand)) || byTitle.get(titleKey(cand));
        const hits = Array.isArray(raw.hits) && raw.hits.length ? raw.hits.map(String) : (raw.query ? [raw.query] : []);
        if (old) {
          // 同一帖：合并命中词，保留较高分
          const merged = [...new Set([...(old.hits || []), ...hits])];
          if (merged.length !== (old.hits || []).length) old.hits = merged;
          if (!old.snippet && raw.snippet) old.snippet = String(raw.snippet).slice(0, 300);
          if (!old.authorName && (raw.authorName || raw.author)) old.authorName = String(raw.authorName || raw.author).slice(0, 60);
          if (!old.searchUrl && raw.searchUrl) old.searchUrl = raw.searchUrl;
          if (!old.pubTime && raw.pubTime) old.pubTime = raw.pubTime;
          const sc = Math.max(old.score || 0, Number(raw.score) || 0);
          if (sc !== old.score) old.score = sc;
          if (!old.dupCount) { old.dupCount = raw.dupCount || 1; result.updated++; }
          else result.skipped++;
          continue;
        }
        const lead = {
          id: 'W' + (++db.seq),
          pf, title,
          snippet: String(raw.snippet || '').slice(0, 300),
          url,
          searchUrl: raw.searchUrl || (SEARCH_URL[pf] ? SEARCH_URL[pf](hits[0] || raw.query || title) : ''),
          authorName: String(raw.authorName || raw.author || '').slice(0, 60),
          authorId: raw.authorId == null ? null : String(raw.authorId).slice(0, 60),
          forum: String(raw.forum || '').slice(0, 60),
          pubTime: Number(raw.pubTime) > 0 ? Number(raw.pubTime) : null,
          ts: Number(raw.ts) > 0 ? Number(raw.ts) : Date.parse(raw.caughtAt || '') || Date.now(),
          hits,
          score: Number(raw.score) || scoreOf(title, hits),
          state: raw.state || 'new',
          dupCount: raw.dupCount || 1,
          demo: !!raw.demo,
          query: String(raw.query || '').slice(0, 80),
          runId: String(raw.runId || ''),
          origin: tag,
          legacyId: raw.id || '',
          note: raw.note || '',
        };
        lead.scripts = Array.isArray(raw.scripts) && raw.scripts.length ? raw.scripts : scriptsOf(lead);
        db.leads.push(lead);
        byKey.set(keyOf(lead), lead); byTitle.set(titleKey(lead), lead);
        result.added++; touch++;
      }
      if (fs.existsSync(rf)) {
        const srcRuns = readJson(rf, []);
        const rarr = Array.isArray(srcRuns) ? srcRuns : (Array.isArray(srcRuns.runs) ? srcRuns.runs : []);
        for (const r of rarr) {
          if (!r || !r.id || runIds.has(r.id)) { result.runsSkipped++; continue; }
          // 旧 leadIds 映射到新的 W 编号
          const newIds = [];
          if (Array.isArray(r.leadIds)) {
            for (const oldId of r.leadIds) {
              const hit = db.leads.find(l => l.legacyId === oldId && l.origin === tag);
              if (hit) newIds.push(hit.id);
            }
          }
          runs.unshift({
            id: String(r.id), query: String(r.query || ''), kws: r.kws || [], platforms: Object.keys(r.dist || {}),
            pace: r.pace || 'normal', startTs: r.startTs || 0, endTs: r.endTs || 0,
            total: r.total != null ? r.total : newIds.length, dup: r.dup || 0, dist: r.dist || {}, leadIds: newIds,
            demo: !!r.demo, origin: tag,
          });
          runIds.add(String(r.id)); result.runsAdded++;
        }
      }
      result.sources.push({ dir: d, tag, leads: arr.length, added: touch });
    }
    runs.sort((a, b) => (b.startTs || b.endTs || 0) - (a.startTs || a.endTs || 0));
    saveLeads(); saveRuns();
    result.total = db.leads.length; result.runsTotal = runs.length;
    return result;
  }

  // 总览页图表用聚合：总量、按平台、按天抓取数（近 days 天）、得分五档
  function summary(days = 14) {
    load();
    const MS = 86400000;
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const t0 = dayStart.getTime() - (days - 1) * MS;
    const keyOf = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const daily = [], idx = new Map();
    for (let i = 0; i < days; i++) {
      const d = new Date(t0 + i * MS);
      const o = { key: keyOf(d.getTime()), label: `${d.getMonth() + 1}/${d.getDate()}`, n: 0 };
      daily.push(o); idx.set(o.key, o);
    }
    const byPf = {}, counts = {}, buckets = [0, 0, 0, 0, 0];
    for (const l of db.leads) {
      byPf[l.pf] = (byPf[l.pf] || 0) + 1;
      const st = l.state || 'new'; counts[st] = (counts[st] || 0) + 1;
      const sc = Number(l.score) || 0;
      buckets[Math.min(4, Math.max(0, Math.floor(sc / 20)))]++;
      if (l.ts >= t0) { const o = idx.get(keyOf(l.ts)); if (o) o.n++; }
    }
    const last = runs[0] || null;
    return { total: db.leads.length, byPf, counts, daily, buckets, runs: runs.length, lastTs: last ? (last.endTs || last.startTs || 0) : 0 };
  }

  function stop() { try { if (child) child.kill(); } catch {} child = null; }

  return { status, ensure, probeSession, openLogin, importCookies, ingest, list, summary, setState, csv, importLegacy, stop, health, dir, SCAN_PORT };
}