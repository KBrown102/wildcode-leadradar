/* WildCode 获客雷达 · 前端（无框架，原生 JS） */
'use strict';

const S = {
  view: 'v0',
  overview: null,
  sources: null,
  pump: { view: 'all', platform: '', q: '' },
  ai: { filter: 'all', sel: null, limit: 20, data: null },
  inbox: { state: '', kind: '', q: '', sel: null },
  touch: { tab: 'todo', sel: null, cache: null },
  report: { date: '', data: null },
  webscan: {
    state: '', pf: '', run: '', q: '', sel: null,
    status: null, session: null,
    query: '小程序 报价 外包', kws: [], kwsSel: [],
    pfs: { tieba: true, bili: true, zhihu: true, xhs: true, douyin: false, x: false },
    pace: 'normal', maxKw: 4,
    scanning: false, es: null, log: [], pfState: {}, pfHits: {}, pfDone: {}, pfJobs: 0, pfTotal: 0, leadCount: 0, runScores: [], lastDone: false, runEnd: 0, runId: '', runStart: 0, scanBuf: [], blips: [], timer: null, pfModal: '',
  },
  radars: {}, // 当前挂载的雷达实例：ov / ws
  env: null,
  settings: null,
  el: {},
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('zh-CN');
const pad2 = n => String(n).padStart(2, '0');
const fmtTime = ts => { const d = new Date(ts); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtDay = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtFull = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtAgo = ts => {
  if (!ts) return '从未';
  const s = Math.max(0, Date.now() - ts) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  return Math.floor(s / 86400) + ' 天前';
};
const scoreCls = (sc) => sc >= 0.6 ? 'hot' : (sc >= 0.3 ? 'mid' : 'low');
const kindBadge = (k) => k === 'hard' ? '<span class="badge b-bad">硬需求</span>' : (k === 'soft' ? '<span class="badge b-soft">软信号</span>' : '<span class="badge b-none">噪声</span>');
const stateName = { new: '新线索', contacted: '已私聊', replied: '已回复', quoted: '已报价', won: '已成交', hold: '搁置', lost: '放弃' };
const stateBadge = (st) => {
  const cls = { new: 'b-bad', contacted: 'b-info', replied: 'b-info', quoted: 'b-warn', won: 'b-won', hold: 'b-none', lost: 'b-none' }[st] || 'b-none';
  return `<span class="badge ${cls}">${stateName[st] || st}</span>`;
};
const srcBadge = (p) => p === 'wechat' ? '<span class="src wx">微信群</span>' : (p === 'manual' ? '<span class="src">手动录入</span>' : '<span class="src group">抖音群</span>');

// 线性图标（lucide 风格，1.7 描边），替代原来的 emoji，和 WildCode 另外三个桌面工具同一套图标语言
const SRC_COL = { douyin: '#ff5c7a', wechat: '#3bd7b5', qq: '#6f8cff', manual: '#e5b654', webscan: '#9fe8ff' };
const STATE_COL = { new: '#e0907f', contacted: '#6f93cd', replied: '#7cc2a3', quoted: '#d8b878', won: '#4f9e7c', hold: '#8a95a6', lost: '#596170' };

function mountRadar(slot, canvas, opts) {
  if (!canvas || typeof HudRadar !== 'function') return null;
  if (S.radars[slot]) { try { S.radars[slot].destroy(); } catch (e) {} }
  const r = new HudRadar(canvas, opts || {});
  S.radars[slot] = r;
  return r;
}

const I = (() => {
  const svg = (inner, size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  return {
    refresh: svg('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>', 12),
    play: svg('<path d="M7 5v14l11-7z"/>', 12),
    download: svg('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>', 12),
    check: svg('<path d="M20 6 9 17l-5-5"/>', 12),
    music: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', 17),
    users: svg('<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.8"/><path d="M19 20a6.6 6.6 0 0 0-2-4.6"/>', 17),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-4.8A8.2 8.2 0 0 1 4 11.5a8.4 8.4 0 0 1 9-8.4 8.4 8.4 0 0 1 8 8.4z"/>', 17),
    search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.8-3.8"/>', 17),
    radar: svg('<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>', 12),
  };
})();

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  const res = await fetch(path, init);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error((data && data.error) || `请求失败 ${res.status}`);
  return data;
}

let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}
async function copyText(text, label) {
  if (!text) { toast('没有可复制的内容'); return; }
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast('已复制' + (label ? '：' + label : ''));
  } catch { toast('复制失败，请手动选中复制'); }
}

// ---------------- 任务浮层 ----------------
let taskPollTimer = null;
function showTaskbar(title) {
  $('#taskbar').hidden = false; $('#tbTitle').textContent = title; $('#tbFill').style.width = '0%'; $('#tbNote').textContent = '准备中…'; $('#tbLogs').textContent = ''; $('#tbNote').className = 'tb-note';
}
async function pollTask(taskId, onDone) {
  clearInterval(taskPollTimer);
  const tick = async () => {
    let t;
    try { t = await api('/api/tasks/' + encodeURIComponent(taskId)); } catch (e) { return; }
    $('#tbTitle').textContent = t.title;
    $('#tbFill').style.width = (t.pct || (t.status === 'done' ? 100 : 5)) + '%';
    $('#tbNote').textContent = t.note || (t.status === 'running' ? '执行中…' : '');
    $('#tbLogs').textContent = (t.logs || []).slice(-80).join('\n');
    $('#tbLogs').scrollTop = $('#tbLogs').scrollHeight;
    if (t.status !== 'running') {
      clearInterval(taskPollTimer);
      if (t.status === 'done') { $('#tbNote').className = 'tb-note tb-ok'; $('#tbNote').textContent = '已完成 ' + (t.note || ''); }
      else { $('#tbNote').className = 'tb-note tb-err'; $('#tbNote').textContent = '失败：' + (t.error || '未知错误'); }
      refreshHeader();
      try { if (onDone) await onDone(t); } catch (e) { console.error(e); }
    }
  };
  await tick();
  taskPollTimer = setInterval(tick, 900);
}
function startTask(taskId, onDone) {
  showTaskbar('任务已提交…');
  pollTask(taskId, onDone);
  return taskId;
}
$('#tbToggle').addEventListener('click', () => { const l = $('#tbLogs'); l.hidden = !l.hidden; $('#tbToggle').textContent = l.hidden ? '展开日志' : '收起日志'; });
$('#tbClose').addEventListener('click', () => { clearInterval(taskPollTimer); $('#taskbar').hidden = true; });

// ---------------- 路由 ----------------
function switchView(v) {
  S.view = v;
  // 侧边栏分了两组导航（获客流程 / 系统），统一按 data-view 高亮
  $$('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $$('.view').forEach(sec => sec.classList.toggle('on', sec.id === v));
  location.hash = v;
  const sc = $('#scroll'); if (sc) sc.scrollTop = 0;
  render(v);
}
$$('[data-view]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
$('#btnQuickSync').addEventListener('click', () => LR.sync('douyin'));

// ---------------- 窗口控制（无边框壳，preload 暴露 lrShell；浏览器方式打开时隐藏按钮） ----------------
function initShell() {
  const sh = window.lrShell;
  if (!sh) { document.body.classList.add('no-shell'); return; }
  $('#winMin').addEventListener('click', () => sh.minimize());
  $('#winClose').addEventListener('click', () => sh.close());
  const maxBtn = $('#winMax');
  const iconMax = maxBtn.innerHTML;
  const iconRestore = '<svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.1"><rect x="1.2" y="3.2" width="6.6" height="6.6" rx="1"/><path d="M3.6 3.2V1.9a.7.7 0 0 1 .7-.7h4.6a.7.7 0 0 1 .7.7v4.6a.7.7 0 0 1-.7.7H8"/></svg>';
  const setMax = (m) => { maxBtn.innerHTML = m ? iconRestore : iconMax; maxBtn.title = m ? '向下还原' : '最大化'; maxBtn.setAttribute('aria-label', maxBtn.title); };
  maxBtn.addEventListener('click', () => sh.toggleMaximize());
  sh.isMaximized().then(setMax).catch(() => {});
  if (sh.onMaximizeChange) sh.onMaximizeChange(setMax);
  // 托盘菜单：直达各屏 / 立即同步抖音群（主进程先把窗口显示出来再发指令）
  if (sh.onTrayCommand) sh.onTrayCommand((cmd) => {
    if (cmd.type === 'go' && /^v[0-9]$/.test(cmd.view)) switchView(cmd.view);
    else if (cmd.type === 'sync') LR.sync('douyin');
  });
}

async function refreshHeader() {
  try {
    const o = await api('/api/overview');
    S.overview = o;
    const p1 = $('#pillSync'), p2 = $('#pillLlm');
    p1.textContent = o.stats.lastSyncAt ? `最后同步 ${fmtAgo(o.stats.lastSyncAt)} · ${num(o.stats.raw)} 条` : '尚未同步';
    p1.className = 'pill ' + (o.stats.lastSyncAt ? (o.bg.syncing ? 'gold' : 'green') : 'red');
    p2.textContent = o.settings.llmEnabled ? '模型引擎已启用' : '规则引擎（未配模型）';
    p2.className = 'pill ' + (o.settings.llmEnabled ? 'gold' : '');
  } catch (e) { console.warn('refreshHeader', e); }
}

const renderers = { v0: renderOverview, v1: renderSources, v2: renderPump, v3: renderAi, v4: renderInbox, v5: renderTouch, v6: renderReport, v8: renderWebscan, v7: renderEnv, v9: renderSet };
async function render(v) {
  const el = $('#' + v); S.el[v] = el;
  try {
    await renderers[v](el);
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="card pad"><b style="color:var(--bad)">这一屏出错了：</b> ${esc(e.message)}<br><button class="btn sm" onclick="LR.render('${v}')">重试</button></div>`;
  }
}
async function reRender() { await refreshHeader(); await render(S.view); }

// ================= 总览 =================
async function renderOverview(el) {
  const o = await api('/api/overview'); S.overview = o;
  const st = o.stats;
  const dy = o.sources.douyin, wx = o.sources.wechat;
  const hardLeads = (await api('/api/leads?kind=hard')).leads.slice(0, 4);
  const pct = (a, b) => b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0;

  let verdict = '';
  if (st.raw === 0) {
    verdict = '还没有消息进来：去「① 多源接入」点「立即同步抖音群」。同步前需要 DouyinDataReview 装好并登录、开着「接收聊天」（没开着也能读它已经落盘的群消息）。';
  } else {
    verdict = `已扫描 ${num(st.raw)} 条群消息，规则粗筛留下 ${num(st.candidate)} 条候选；当前硬需求 ${st.hardLive} 条、软信号 ${st.softLive} 条，还没私聊的 ${st.states.new || 0} 条，跟进中 ${st.following} 条。` +
      (o.settings.llmEnabled ? ' 判定引擎：模型。' : ' 判定引擎：启发式规则（在「设置」里填模型 Key 可换成 LLM 判定）。') +
      (dy.running ? ' 抖音采集器运行中，新消息会实时落库。' : ' 抖音采集器没在运行，当前展示的是已落盘数据。');
  }

  const ch = o.charts || { daily: [], sources: {}, buckets: [0, 0, 0, 0, 0], scored: 0 };
  const ws = o.webscan || { total: 0, byPf: {}, runs: 0 };
  const active = !!o.bg.syncing;
  const stateSegs = ['new', 'contacted', 'replied', 'quoted', 'won', 'hold', 'lost'].map(k => ({ key: k, label: stateName[k], value: st.states[k] || 0, color: STATE_COL[k] }));
  const leadTotal = stateSegs.reduce((a, s) => a + s.value, 0);
  const scoreCols = ['rgba(var(--accent-rgb),.26)', 'rgba(var(--accent-rgb),.4)', 'rgba(var(--accent-rgb),.58)', 'rgba(224,144,127,.9)', '#ff8a7c'];
  const wsItems = Object.keys(WS_PF).map(k => ({ label: WS_PF[k].cn, value: (ws.byPf || {})[k] || 0, color: WS_PF[k].hex })).sort((a, b) => b.value - a.value);
  const wsMax = Math.max(1, ...wsItems.map(i => i.value));

  el.innerHTML = `
  <div class="verdict"><h3>现在的情况</h3><p>${esc(verdict)}</p></div>
  <div class="ov-top">
    <div class="card pad radar-card">
      <div class="rc-head">
        <b class="hud-tag">SCAN <i>//</i> 全域雷达</b>
        <span class="badge ${active ? 'b-ok' : 'b-none'}" id="ovRadarState">${active ? '同步扫描中' : '待机监听'}</span>
      </div>
      <div class="radar-stage">
        <canvas id="ovRadar" aria-label="全域扫描雷达"></canvas>
        <div class="rd-corner tl"><span>MESSAGES</span><b>${num(st.raw)}</b></div>
        <div class="rd-corner tr"><span>CANDIDATES</span><b>${num(st.candidate)}</b></div>
        <div class="rd-corner bl"><span>LEADS</span><b>${st.leads}</b></div>
        <div class="rd-corner br"><span>ROOMS</span><b>${st.monitoredRooms}/${st.totalRooms}</b></div>
      </div>
      <div class="rd-meta">${active ? '正在同步抖音群与微信群消息…' : `上次同步：${st.lastSyncAt ? fmtAgo(st.lastSyncAt) : '从未'} · ${o.settings.llmEnabled ? '模型判定' : '规则判定'} · 硬 ${st.hardLive} / 软 ${st.softLive}`}</div>
      <div class="actrow"><button class="btn sm acc" id="ovSyncBtn">${I.refresh} 立即同步</button><button class="btn sm" data-go="v8">打开平台搜索</button></div>
    </div>
    <div class="ov-charts">
      <div class="card pad chart-card">
        <div class="ch-head"><b>近 14 天消息趋势</b><span class="ch-lgd"><em class="raw"></em>消息 <em class="cand"></em>候选</span></div>
        ${HudCharts.columns(ch.daily)}
      </div>
      <div class="card pad chart-card">
        <div class="ch-head"><b>判定得分分布</b><span>候选 ${num(ch.scored || 0)} 条</span></div>
        ${HudCharts.histogram(ch.buckets, { labels: ['0–.2', '.2–.4', '.4–.6', '.6–.8', '.8–1'], colors: scoreCols })}
      </div>
      <div class="card pad chart-card">
        <div class="ch-head"><b>线索跟进构成</b><span>共 ${leadTotal} 条</span></div>
        ${HudCharts.donut(stateSegs, { size: 112, stroke: 11, centerValue: leadTotal, caption: '线索', total: leadTotal })}
      </div>
      <div class="card pad chart-card">
        <div class="ch-head"><b>平台搜索线索</b><span>${num(ws.total || 0)} 条 · ${ws.runs || 0} 批</span></div>
        ${ws.total ? HudCharts.bars(wsItems, { max: wsMax }) : '<div class="empty ch-empty">还没有平台搜索线索，去「平台搜索」扫一轮</div>'}
      </div>
    </div>
  </div>
  <div class="flow">
    <div class="fbox" data-go="v1"><div class="num">① 多源接入</div><h4>${st.monitoredRooms} 个群在监听</h4><p>抖音群 · 微信/QQ/网页源见接入页</p><div class="io">来源：${dy.installed ? 'DouyinDataReview 已装' : '采集器未装'} · 共 ${st.totalRooms} 个群</div></div>
    <div class="arrow">→</div>
    <div class="fbox" data-go="v2"><div class="num">② 消息泵</div><h4>${num(st.raw)} 进 / ${num(st.candidate)} 留</h4><p>规则砍掉 ${num(st.noise)} 条噪声</p><div class="io">今日新进 ${num(st.todayRaw)} 条</div></div>
    <div class="arrow">→</div>
    <div class="fbox" data-go="v3"><div class="num">③ AI 需求识别</div><h4>硬 ${st.hard} · 软 ${st.soft}</h4><p>预算 / 时间 / 联系方式 + 开场白</p><div class="io">${o.settings.llmEnabled ? '模型判定已启用' : '启发式规则兜底'}</div></div>
    <div class="arrow">→</div>
    <div class="fbox" data-go="v4"><div class="num">④ 线索收件箱</div><h4>${st.leads} 条线索</h4><p>新线索 ${st.states.new || 0} · 已私聊 ${st.states.contacted || 0}</p><div class="io">硬+软都在这里</div></div>
    <div class="arrow">→</div>
    <div class="fbox" data-go="v5"><div class="num">⑤ 人工触达</div><h4>跟进中 ${st.following} 条</h4><p>复制开场白 → 去抖音私信 → 回来点状态</p><div class="io">已成交 ${st.states.won || 0} 条</div></div>
    <div class="arrow">→</div>
    <div class="fbox" data-go="v6"><div class="num">⑥ 每日简报</div><h4>今日 Top ${o.report.top.length}</h4><p>一条汇总，直接复制发出去</p><div class="io">${esc(o.report.date)}</div></div>
  </div>

  <div class="grid2" style="margin-top:14px">
    <div class="card pad">
      <div style="font-weight:600;font-size:14px;margin-bottom:6px">来源状态</div>
      <div class="kv"><span>抖音群</span><b>${dy.installed ? '<span class="badge b-ok">已安装</span>' : '<span class="badge b-bad">未安装</span>'} ${dy.running ? '<span class="badge b-ok">采集器运行中</span>' : '<span class="badge b-warn">采集器未运行</span>'} ${dy.account && dy.account.loggedIn ? esc(dy.account.nickname || '已登录') : '<span class="badge b-none">未登录</span>'} · 库内 ${num(dy.dbTotal)} 条 / 共 ${st.totalRooms} 群，监听 ${st.monitoredRooms} 群</b></div>
      <div class="kv"><span>微信群</span><b>${wx.reachable ? `<span class="badge b-ok">chatlog 已连接</span> ${wx.rooms} 个群` : '<span class="badge b-none">未连接</span> 需自备 chatlog 本机服务（可选）'}</b></div>
      <div class="kv"><span>QQ 群</span><b>${o.sources.qq.detected ? '<span class="badge b-warn">检测到本地库 · 待适配</span>' : '<span class="badge b-none">待适配</span>'}</b></div>
      <div class="kv"><span>网页源</span><b><span class="badge b-none">评论区 / 搜索引擎 · 待接入</span></b></div>
      <div class="actrow"><button class="btn sm" data-go="v1">去多源接入</button><button class="btn sm" data-go="v7">环境与工具</button></div>
    </div>
    <div class="card pad">
      <div style="display:flex;align-items:center;gap:8px"><div style="font-weight:600;font-size:14px">今日简报</div><span style="font-size:12px;color:var(--muted)">${esc(o.report.date)}</span><button class="btn sm" style="margin-left:auto" data-go="v6">看完整简报</button></div>
      <div class="dstats" style="margin-top:8px">
        <div class="dst"><b>${num(o.report.stats.todayRaw)}</b><span>今日群消息</span></div>
        <div class="dst"><b>${num(o.report.stats.candidate)}</b><span>粗筛候选</span></div>
        <div class="dst"><b>${o.report.stats.hard}</b><span>硬需求</span></div>
        <div class="dst"><b>${o.report.stats.soft}</b><span>软信号</span></div>
      </div>
      ${o.report.top.length ? o.report.top.map((t, i) => `<div class="dlead"><span class="idx">${i + 1}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.summary)}</span><span class="sc ${scoreCls(t.score)}">${t.score.toFixed(2)}</span></div>`).join('') : '<div style="font-size:12.5px;color:var(--muted);padding:6px 0">今天还没有硬需求线索。</div>'}
    </div>
  </div>

  <div class="card pad" style="margin-top:14px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><div style="font-weight:600;font-size:14px">高意向线索（硬需求，先聊这些）</div><button class="btn sm" style="margin-left:auto" data-go="v4">全部线索 →</button></div>
    ${hardLeads.length ? hardLeads.map(l => `<div class="dlead"><span class="sc ${scoreCls(l.score)}">${l.score.toFixed(2)}</span><span style="flex:1;min-width:0"><b>${esc(l.room)}</b> · ${esc(l.sender)}：${esc((l.text || '').slice(0, 70))}</span>${stateBadge(l.state)}<button class="btn sm acc" data-touch="${esc(l.id)}">去跟进</button></div>`).join('') : '<div style="font-size:12.5px;color:var(--muted)">目前没有到硬需求线（≥0.6）的线索。软信号会先进收件箱，聊完硬的再扫软的。</div>'}
  </div>`;

  bindGo(el);
  el.querySelectorAll('[data-touch]').forEach(b => b.addEventListener('click', () => { S.touch.sel = b.dataset.touch; S.touch.tab = 'todo'; switchView('v5'); }));

  // 雷达：待机慢扫，同步时切高速并补回波；光点按来源上色
  const radar = mountRadar('ov', $('#ovRadar', el), { mode: active ? 'active' : 'idle', size: 260, palette: ['#ff8a7c', '#e0bf7f', '#7cc2a3', '#9fe8ff', '#c9a8ff'] });
  if (radar) {
    radar.blip({ color: SRC_COL.douyin, r: 0.42, ang: -0.4, strong: true }, { quiet: !active });
    radar.blip({ color: SRC_COL.wechat, r: 0.68, ang: 1.15 }, { quiet: true });
    radar.blip({ color: '#9fe8ff', r: 0.3, ang: 2.55 }, { quiet: true });
    radar.blip({ color: '#e5b654', r: 0.78, ang: 3.75 }, { quiet: true });
    if (active) radar.burst(5);
  }
  const ovSync = $('#ovSyncBtn', el);
  if (ovSync) ovSync.addEventListener('click', () => {
    if (radar) { radar.setMode('active'); radar.burst(4); }
    const bd = $('#ovRadarState', el); if (bd) { bd.className = 'badge b-ok'; bd.textContent = '同步扫描中'; }
    LR.sync('douyin');
  });
}
function bindGo(el) { el.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.go))); }

// ================= ① 多源接入 =================
async function renderSources(el) {
  const d = await api('/api/sources'); S.sources = d;
  const dy = d.douyin, wx = d.wechat, qq = d.qq;
  const rooms = d.rooms || [];
  const mon = rooms.filter(r => r.monitored);
  const plats = d.platforms || [];
  const presets = d.presets || [];
  const hiddenBuiltins = d.hiddenBuiltins || [];
  const roomRows = rooms.map(r => `
    <tr class="${r.monitored ? '' : 'dim'}">
      <td>${esc(r.name)}</td>
      <td>${r.monitored ? '<span class="badge b-ok">监听中</span>' : '<span class="badge b-none">未监控</span>'}</td>
      <td class="r">${num(r.count)}</td>
      <td class="r">${r.last ? fmtDay(r.last) : '—'}</td>
      <td class="r"><button class="btn sm" data-room="${esc(r.roomId)}" data-md="${r.monitored ? 0 : 1}">${r.monitored ? '暂停' : '恢复监听'}</button></td>
    </tr>`).join('');

  el.innerHTML = `
  <div class="vtitle"><h2>多源接入</h2><span>群聊、平台搜索都进同一个工作台；当前群聊能取数的是抖音群（DouyinDataReview）、微信群（WeFlow 服务）和 QQ 导出记录。评论区类还没接入；平台搜索的数据源可以在下面自己加、自己删。</span></div>
  <div class="srcgrid">
    <div class="srccard wide">
      <div class="sh">
        <div class="ic">${I.music}</div>
        <div><div class="nm">抖音群 · DouyinDataReview</div><div class="meta">读本机落盘的群消息库；采集器开着才收新消息</div></div>
        <div class="tags">
          ${dy.installed ? '<span class="badge b-ok">已安装</span>' : '<span class="badge b-bad">未安装</span>'}
          ${dy.running ? '<span class="badge b-ok">采集器运行中 · 实时接收</span>' : '<span class="badge b-warn">采集器未运行</span>'}
          ${dy.account && dy.account.loggedIn ? `<span class="badge b-info">已登录 · ${esc(dy.account.nickname)}</span>` : '<span class="badge b-none">未登录</span>'}
        </div>
      </div>
      <div class="meta">
        群消息库：<b>${num(dy.sqlite.total || 0)}</b> 条 · <b>${num(dy.sqlite.rooms || 0)}</b> 个群 · 库里最新消息 <b>${dy.sqlite.newest ? fmtFull(dy.sqlite.newest) : '—'}</b><br>
        本工作台监听 <b>${mon.length}</b> / ${rooms.length} 个群（近 ${d.settings.scanDays} 天回溯） · 已导入 <b>${num(S.overview ? S.overview.stats.raw : 0)}</b> 条 · 最后同步 <b>${d.lastSyncAt ? fmtFull(d.lastSyncAt) : '从未'}</b><br>
        <span style="font-size:11.5px">库路径：<code>${esc(dy.sqlite.path)}</code></span>
      </div>
      <div class="acts">
        <button class="btn acc sm" id="btnSyncDouyin" ${dy.installed ? '' : 'disabled'}>${I.refresh} 立即同步抖音群</button>
        <button class="btn sm" id="btnStartDy" ${dy.installed && !dy.running ? '' : 'disabled'}>${I.play} 启动采集器</button>
        <button class="btn sm" id="btnOpenDyData">打开数据目录</button>
        <button class="btn sm" data-go="v7">去「环境与工具」${dy.installed ? '' : '（安装采集器）'}</button>
      </div>
      ${dy.running ? '' : '<div class="meta" style="color:var(--warn)">采集器没在运行：现在只能同步它上次运行落盘的群消息。要收新消息：点「启动采集器」，在 DouyinDataReview 窗口里确认「接收聊天」开着（关窗后它会缩到托盘继续跑）。</div>'}
    </div>

    <div class="srccard wide">
      <div class="sh">
        <div class="ic">${I.users}</div>
        <div><div class="nm">抖音群清单</div><div class="meta">新发现的群按「关键词规则」自动判断是否监听；可以手动暂停 / 恢复。恢复后重新同步会把近 ${d.settings.scanDays} 天漏掉的消息补进来。关键词：<code>${esc(d.settings.roomKeyword)}</code></div></div>
        <div class="tags"><span class="badge b-ok">监听中 ${mon.length}</span><span class="badge b-none">未监控 ${rooms.length - mon.length}</span></div>
      </div>
      <div class="scroll-y">
        <table class="gtbl"><thead><tr><th>群</th><th>状态</th><th class="r">库内消息</th><th class="r">最近活跃</th><th class="r">操作</th></tr></thead><tbody>${roomRows || '<tr><td colspan="5" class="empty">还没有群：先同步一次抖音群</td></tr>'}</tbody></table>
      </div>
    </div>

    <div class="srccard wide">
      <div class="sh">
        <div class="ic">${I.chat}</div>
        <div><div class="nm">微信群 · WeFlow 本机服务</div><div class="meta">用 WeFlow-Lite（微信 4.0+）读本机微信群消息；微信客户端登录着、WeFlow 的 API 服务开着就同步</div></div>
        <div class="tags">
          ${wx.reachable && wx.ready !== false ? `<span class="badge b-ok">已连接${wx.backend === 'weflow' ? ' · WeFlow' : wx.backend === 'chatlog' ? ' · chatlog' : ''} · ${wx.rooms} 群</span>` : wx.reachable ? '<span class="badge b-warn">服务已开 · 还差一步</span>' : '<span class="badge b-none">未连接</span>'}
          ${wx.tokenConfigured ? '<span class="badge b-info">令牌已填</span>' : '<span class="badge b-none">令牌未填</span>'}
        </div>
      </div>
      <div class="meta">
        ${wx.reachable && wx.ready !== false
          ? `本机 ${wx.backend === 'weflow' ? 'WeFlow' : 'chatlog'} 服务可用（<code>${esc(wx.baseUrl)}</code>），识别到 <b>${wx.rooms}</b> 个群；同步时按关键词规则挑群、只取文本消息，近 ${d.settings.scanDays} 天。最后同步 <b>${d.wechatLastSyncAt ? fmtFull(d.wechatLastSyncAt) : '从未'}</b>`
          : `当前连不上：<b>${esc(wx.error || '没有服务')}</b><br>照这四步做一次就行：① 到「环境与工具」点「下载并安装 WeFlow」→「启动 WeFlow」；② 在 WeFlow 窗口里完成首次设置（允许读本机微信数据 → 连接微信 → 图片密钥自动获取）；③ WeFlow 里打开「设置 → API 服务 → 启动服务」；④ 把访问令牌复制到「环境与工具 → 微信群（WeFlow）」的令牌框，点保存。之后这里会变成「已连接」。`}
      </div>
      ${(d.wechatRooms || []).length ? `
      <div class="scroll-y" style="margin-top:10px">
        <table class="gtbl"><thead><tr><th>微信群</th><th>状态</th><th class="r">已导入</th><th class="r">最近</th><th class="r">操作</th></tr></thead><tbody>
        ${d.wechatRooms.slice(0, 120).map(r => `<tr class="${r.monitored ? '' : 'dim'}"><td>${esc(r.name)}</td><td>${r.monitored ? '<span class="badge b-ok">监听中</span>' : '<span class="badge b-none">未监控</span>'}</td><td class="r">${num(r.count || 0)}</td><td class="r">${r.last ? fmtDay(r.last) : '—'}</td><td class="r"><button class="btn sm" data-wroom="${esc(r.roomId || r.id)}" data-wmd="${r.monitored ? 0 : 1}">${r.monitored ? '暂停' : '恢复监听'}</button></td></tr>`).join('')}
        </tbody></table>
      </div>
      <div class="meta" style="margin-top:6px">新发现的群按「关键词规则」自动判断是否监听（和抖音群共用规则）；没命中的群先不拉，点「恢复监听」后会把它近 ${d.settings.scanDays} 天的消息补进来。</div>` : ''}
      <div class="acts">
        <button class="btn sm acc" id="btnSyncWx" ${wx.reachable && wx.ready !== false ? '' : 'disabled'}>${I.refresh} 同步微信群</button>
        <button class="btn sm" id="btnRecheckWx">重新检测</button>
        <button class="btn sm" data-go="v7">去环境与工具（安装 WeFlow / 填令牌）</button>
      </div>
    </div>

    <div class="srccard">
      <div class="sh">
        <div class="ic">${I.chat}</div>
        <div><div class="nm">QQ 群 · 本机 nt_msg.db / 导出记录</div><div class="meta">QQ NT 的本地库是加密的，没有免配置的一键读取方案</div></div>
        <div class="tags">${qq.detected ? '<span class="badge b-warn">检测到本地库 · 加密未适配</span>' : '<span class="badge b-none">未检测到 · 未接入</span>'}</div>
      </div>
      <div class="meta">
        ${esc(qq.note)}${qq.dbs && qq.dbs.length ? '<br>本地库：' + qq.dbs.map(x => `<code>${esc(x.path)}</code>（${x.sizeMB} MB）`).join('、') : ''}
        <br>能走的路：在 QQ 里选中群聊 → 右键「查看聊天记录」→ 右上角导出为 txt，然后到「环境与工具 → QQ 导出记录导入」粘贴/选择文件导入，导入后的消息和抖音、微信群走同一个消息泵、粗筛和打分。
      </div>
      <div class="acts">
        <button class="btn sm" data-go="v7">去导入 QQ 导出记录</button>
      </div>
    </div>

    <div class="srccard wide" id="dsCard">
      <div class="sh">
        <div class="ic">${I.radar}</div>
        <div><div class="nm">数据源管理 · 平台搜索</div><div class="meta">自己加减平台搜索的数据源：比如 BOSS直聘、猎聘、豆瓣、微博……新增后直接出现在「平台搜索」里，可选、可登录、可扫描；删除只从列表移除，已经抓到的线索还在库里。</div></div>
        <div class="tags"><span class="badge b-info">${plats.length} 个平台</span><button class="btn sm acc" id="btnAddDs">＋ 添加数据源</button></div>
      </div>
      <div id="dsForm" class="dsform" style="display:none">
        <div class="dspresets" id="dsPresets">
          ${presets.map(p => `<button type="button" class="btn sm" data-dspreset="${esc(p.key)}" title="${esc(p.tip || '')}">${esc(p.cn)}</button>`).join('')}
          <button type="button" class="btn sm" data-dspreset="">空白自定义</button>
        </div>
        <div class="dsgrid">
          <div><label>名称 *</label><input class="input" id="dsName" placeholder="比如：BOSS直聘" maxlength="24" style="width:100%"></div>
          <div><label>主题色</label><input class="input" id="dsColor" type="color" value="#18c8b8" style="width:100%;height:32px;padding:2px 4px"></div>
          <div style="grid-column:1/-1"><label>搜索地址模板 *（用 {kw} 代表关键词）</label><input class="input" id="dsUrl" placeholder="https://www.zhipin.com/web/geek/job?query={kw}" style="width:100%"></div>
          <div><label>登录页地址（可选）</label><input class="input" id="dsLogin" placeholder="https://www.zhipin.com/" style="width:100%"></div>
          <div><label>登录 Cookie 名（可选，逗号分隔）</label><input class="input" id="dsCookies" placeholder="例如 __zp_stoken__, zp_at" style="width:100%"></div>
        </div>
        <div class="meta" id="dsTip" style="margin-top:8px;font-size:11.5px;color:var(--muted)">选上面的模板可一键填好（BOSS直聘用专用抽取规则，其余按通用链接抽取）；也可以自己填任意站点搜索地址。保存后到「平台搜索」勾选它就能扫。</div>
        <div class="actrow" style="margin-top:10px"><button class="btn sm acc" id="btnSaveDs">保存数据源</button><button class="btn sm" id="btnCancelDs">取消</button></div>
      </div>
      <div class="scroll-y" style="margin-top:10px">
        <table class="gtbl"><thead><tr><th>数据源</th><th>搜索地址</th><th class="r">操作</th></tr></thead><tbody>
          ${plats.map(p => `<tr>
            <td><span class="pf-chip" style="--pf:${p.hex}">${esc(p.cn)}</span> ${p.builtin ? '<span class="badge b-none">内置</span>' : '<span class="badge b-info">自定义</span>'}${p.extractPreset === 'boss' ? '<span class="badge b-soft">专用抽取</span>' : ''}</td>
            <td style="max-width:360px"><code style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px" title="${esc(p.searchUrl)}">${esc(p.searchUrl)}</code></td>
            <td class="r" style="white-space:nowrap"><button class="btn sm" data-go="v8">去平台搜索</button> <button class="btn sm danger" data-del-pf="${esc(p.id)}" data-pfname="${esc(p.cn)}">删除</button></td>
          </tr>`).join('') || '<tr><td colspan="3" class="empty">一个平台都没有了：点右上角「添加数据源」加回来</td></tr>'}
        </tbody></table>
      </div>
      ${hiddenBuiltins.length ? `<div class="meta" style="margin-top:8px">已删掉的内置平台：${hiddenBuiltins.map(h => `<button class="btn sm" data-restore-pf="${esc(h.id)}" style="margin-left:4px">恢复 ${esc(h.cn)}</button>`).join('')}</div>` : ''}
      <div class="meta" style="margin-top:8px;font-size:11.5px;color:var(--muted)">要登录才能看的平台（BOSS直聘、小红书、知乎等）：添加后到「平台搜索」对应那一行点「登录」，在专用浏览器里登一次再扫；遇到验证码会停下来让你手动过。</div>
    </div>
  </div>`;

  bindGo(el);
  const $b = id => $('#' + id, el);
  $b('btnSyncDouyin').addEventListener('click', () => LR.sync('douyin'));
  $b('btnSyncWx').addEventListener('click', () => LR.sync('wechat'));
  $b('btnRecheckWx').addEventListener('click', () => reRender());
  $b('btnStartDy').addEventListener('click', async () => {
    try { const r = await api('/api/tools/douyin/start', { method: 'POST' }); startTask(r.taskId, async () => { setTimeout(() => reRender(), 2500); }); } catch (e) { toast(e.message); }
  });
  $b('btnOpenDyData').addEventListener('click', () => api('/api/open', { method: 'POST', body: { target: 'douyin' } }).catch(e => toast(e.message)));
  el.querySelectorAll('[data-room]').forEach(b => b.addEventListener('click', async () => {
    try {
      await api('/api/rooms/toggle', { method: 'POST', body: { platform: 'douyin', roomId: b.dataset.room, monitored: b.dataset.md === '1' } });
      toast(b.dataset.md === '1' ? '已恢复监听；重新同步会补齐最近的消息' : '已暂停监听');
      await reRender();
    } catch (e) { toast(e.message); }
  }));
  el.querySelectorAll('[data-wroom]').forEach(b => b.addEventListener('click', async () => {
    try {
      await api('/api/rooms/toggle', { method: 'POST', body: { platform: 'wechat', roomId: b.dataset.wroom, monitored: b.dataset.wmd === '1' } });
      toast(b.dataset.wmd === '1' ? '已恢复监听；重新同步会把最近的群消息补进来' : '已暂停监听');
      await reRender();
    } catch (e) { toast(e.message); }
  }));

  // —— 数据源管理：添加 / 删除 / 恢复内置平台 ——
  const dsForm = $b('dsForm');
  let dsPreset = '';
  $b('btnAddDs').addEventListener('click', () => {
    dsForm.style.display = dsForm.style.display === 'none' ? '' : 'none';
    if (dsForm.style.display !== 'none') { const nm = $b('dsName'); if (nm) nm.focus(); }
  });
  $b('btnCancelDs').addEventListener('click', () => { dsForm.style.display = 'none'; });
  el.querySelectorAll('[data-dspreset]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.dspreset;
    const p = presets.find(x => x.key === key) || null;
    dsPreset = p ? p.key : '';
    $b('dsName').value = p ? p.cn : '';
    $b('dsUrl').value = p ? p.searchUrl : '';
    $b('dsLogin').value = p ? (p.loginUrl || '') : '';
    $b('dsColor').value = p && /^#[0-9a-fA-F]{6}$/.test(p.hex || '') ? p.hex : '#18c8b8';
    $b('dsCookies').value = p ? (p.cookieNames || []).join(', ') : '';
    $b('dsTip').textContent = p ? (p.tip || '已按模板填好，可以直接保存或改搜索地址') : '自己填任意站点的搜索地址；地址里用 {kw} 代表关键词，不知道填什么就先选个模板看格式。';
  }));
  $b('btnSaveDs').addEventListener('click', async () => {
    const cn = $b('dsName').value.trim();
    const searchUrl = $b('dsUrl').value.trim();
    if (!cn) { toast('先填数据源名称'); return; }
    if (!searchUrl || !searchUrl.includes('{kw}')) { toast('搜索地址里要用 {kw} 当关键词占位符，比如 ?q={kw}', 3200); return; }
    try {
      const r = await api('/api/webscan/platforms', { method: 'POST', body: {
        cn, searchUrl, loginUrl: $b('dsLogin').value.trim(), hex: $b('dsColor').value.trim(),
        cookieNames: $b('dsCookies').value.split(/[\s,，]+/).map(x => x.trim()).filter(Boolean),
        preset: dsPreset, extractPreset: dsPreset === 'boss' ? 'boss' : 'generic',
      } });
      toast(`已添加数据源：${r.platform.cn}。去「平台搜索」勾选它就能扫`, 3600);
      await reRender();
    } catch (e) { toast(e.message, 3600); }
  });
  el.querySelectorAll('[data-del-pf]').forEach(btn => btn.addEventListener('click', async () => {
    try {
      const r = await api('/api/webscan/platforms/' + encodeURIComponent(btn.dataset.delPf), { method: 'DELETE' });
      toast(r.hiddenBuiltin ? `已删除内置平台「${btn.dataset.pfname}」，需要时可在下方恢复` : `已删除数据源「${btn.dataset.pfname}」`, 3200);
      await reRender();
    } catch (e) { toast(e.message); }
  }));
  el.querySelectorAll('[data-restore-pf]').forEach(btn => btn.addEventListener('click', async () => {
    try {
      await api('/api/webscan/platforms/restore', { method: 'POST', body: { id: btn.dataset.restorePf } });
      toast('已恢复内置平台');
      await reRender();
    } catch (e) { toast(e.message); }
  }));
}

// ================= ② 消息泵 =================
async function renderPump(el) {
  const p = S.pump;
  const qs = new URLSearchParams({ view: p.view, platform: p.platform, q: p.q, limit: '150' });
  const d = await api('/api/messages?' + qs.toString());
  const st = d.stats;
  const passPct = st.raw ? Math.round(st.candidate / st.raw * 100) : 0;
  const share = (n) => st.raw ? (Math.max(0, Math.round(n / st.raw * 1000) / 10)) : 0;
  const ovc = S.overview && S.overview.charts;
  const rows = d.items.map(m => {
    let tg = '';
    if (!m.coarse) tg = '<span class="badge b-warn">待粗筛</span>';
    else if (m.coarse.pass) {
      const ai = m.ai ? `<span class="sc ${scoreCls(m.ai.score)}" title="${m.ai.engine === 'llm' ? '模型判定' : '规则打分'}">${m.ai.score.toFixed(2)}</span>` : '';
      tg = `<span class="badge b-ok" title="${esc((m.coarse.reasons || []).join('；'))}">候选 · ${esc((m.coarse.reasons || [])[0] || '')}</span>${ai}`;
    } else {
      tg = `<span class="badge b-none" title="${esc((m.coarse.reasons || []).join('；'))}">丢弃 · ${esc((m.coarse.reasons || [])[0] || '')}</span>`;
    }
    return `<div class="mrow ${m.coarse && !m.coarse.pass ? 'drop' : ''}">
      <span class="tm">${fmtDay(m.ts).split(' ')[1]}</span>
      <span class="gr" title="${esc(m.room)} · ${fmtFull(m.ts)}">${esc(m.room || '—')}</span>
      <div class="bd"><span class="au">${esc(m.sender || '群友')}</span><span class="tx">${esc(m.text || (m.t === 'sticker' ? '[表情/图片]' : '[' + (m.t || '非文本') + ']'))}</span></div>
      <span class="tg">${tg}</span>
    </div>`;
  }).join('');

  el.innerHTML = `
  <div class="vtitle"><h2>消息泵</h2><span>群消息进来先洗一遍：再用 0 成本正则砍掉九成以上的水群、表情、广告，只把候选交给 AI 判定</span></div>
  <div class="statrow">
    <div class="stat"><b>${num(st.raw)}</b>已入库（近 ${S.settings ? S.settings.scanDays : 30} 天）</div>
    <div class="stat"><b>${num(st.todayRaw)}</b>今日新进</div>
    <div class="stat"><b>${num(st.candidate)}</b>粗筛候选</div>
    <div class="stat"><b>${num(st.noise)}</b>已丢弃</div>
    <div class="stat"><b>${num(st.unscored)}</b>待粗筛</div>
  </div>
  <div class="pump-viz">
    <div class="card pad pump-viz-card">
      <div class="ch-head"><b>粗筛漏斗</b><span>候选率 ${passPct}%</span></div>
      <div class="compbar" title="候选 ${num(st.candidate)} · 丢弃 ${num(st.noise)} · 待粗筛 ${num(st.unscored)}">
        <i class="c-ok" style="--w:${share(st.candidate)}%"></i><i class="c-drop" style="--w:${share(st.noise)}%"></i><i class="c-wait" style="--w:${share(st.unscored)}%"></i>
      </div>
      <div class="comp-lgd"><span><em class="c-ok"></em>候选 ${num(st.candidate)}</span><span><em class="c-drop"></em>丢弃 ${num(st.noise)}</span><span><em class="c-wait"></em>待粗筛 ${num(st.unscored)}</span></div>
    </div>
    <div class="card pad pump-viz-card">
      <div class="ch-head"><b>近 14 天进入消息</b><span class="ch-lgd"><em class="raw"></em>消息 <em class="cand"></em>候选</span></div>
      ${ovc ? HudCharts.columns(ovc.daily) : '<div class="empty ch-empty">趋势加载中…</div>'}
    </div>
  </div>
  <div class="mbar">
    <div class="seg" id="pumpView">
      <button data-v="all" class="${p.view === 'all' ? 'on' : ''}">全部</button>
      <button data-v="passed" class="${p.view === 'passed' ? 'on' : ''}">只看候选</button>
      <button data-v="dropped" class="${p.view === 'dropped' ? 'on' : ''}">只看丢弃</button>
    </div>
    <div class="seg" id="pumpPf">
      <button data-p="" class="${p.platform === '' ? 'on' : ''}">全部来源</button>
      <button data-p="douyin" class="${p.platform === 'douyin' ? 'on' : ''}">抖音群</button>
      <button data-p="wechat" class="${p.platform === 'wechat' ? 'on' : ''}">微信群</button>
      <button data-p="manual" class="${p.platform === 'manual' ? 'on' : ''}">手动录入</button>
    </div>
    <input class="insearch" id="pumpQ" placeholder="搜正文 / 群名 / 发言人…" value="${esc(p.q)}">
  </div>
  <div class="injectbar">
    <span style="font-size:12.5px;color:var(--muted)">试一条 →</span>
    <input class="i-room" id="injRoom" placeholder="群名（可选）" value="ai coding 交流群">
    <input class="i-name" id="injName" placeholder="发言人" value="测试同学">
    <input class="i-text" id="injText" placeholder="比如：有没有大佬能接个小程序外包，预算 5k，本周要">
    <button class="btn sm acc" id="btnInject">＋ 注入</button>
  </div>
  <div class="mfeed">${rows || '<div class="empty">没有符合条件的消息。去「多源接入」同步，或在上面注入一条试试规则。</div>'}</div>
  <div style="margin-top:8px;font-size:12.5px;color:var(--muted)">共 ${num(d.total)} 条，显示前 ${d.items.length} 条。规则只做减法：命中需求词 / 问句 + 技术词就放行成「候选」；带揽客词、群公告、纯表情、过短的直接丢。拿不准的都留给 ③ 去判。</div>`;

  el.querySelectorAll('#pumpView button').forEach(b => b.addEventListener('click', () => { S.pump.view = b.dataset.v; renderPump(el); }));
  el.querySelectorAll('#pumpPf button').forEach(b => b.addEventListener('click', () => { S.pump.platform = b.dataset.p; renderPump(el); }));
  const qInput = $('#pumpQ', el);
  let qTimer = null;
  qInput.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.pump.q = qInput.value.trim(); renderPump(el); }, 350); });
  $('#btnInject', el).addEventListener('click', async () => {
    const text = $('#injText', el).value.trim();
    if (!text) { toast('先写一句消息内容'); return; }
    try {
      const r = await api('/api/messages/inject', { method: 'POST', body: { roomName: $('#injRoom', el).value.trim(), senderName: $('#injName', el).value.trim(), text } });
      const m = r.message;
      if (m.coarse && m.coarse.pass) toast(m.ai ? `已进候选 · ${m.ai.score.toFixed(2)} ${m.ai.type === 'hard' ? '硬需求' : (m.ai.type === 'soft' ? '软信号' : '噪声')}` : '已进候选');
      else toast('被粗筛丢弃：' + ((m.coarse && m.coarse.reasons || []).join('；') || '未知'));
      S.pump.view = 'all'; await reRender();
    } catch (e) { toast(e.message); }
  });
}

// ================= ③ AI 需求识别 =================
async function renderAi(el) {
  const [d, settingsR, leadsR] = await Promise.all([api('/api/messages?view=passed&limit=400'), api('/api/settings'), api('/api/leads')]);
  S.settings = settingsR.settings;
  const llm = S.settings.llm;
  const items = d.items.filter(m => m.coarse && m.coarse.pass);
  const A = S.ai;
  if (!A.limit) A.limit = llm.maxPerRun || 20;
  const counts = { all: items.length, hard: 0, soft: 0, noise: 0, unscored: 0 };
  for (const m of items) { if (!m.ai) counts.unscored++; else { counts[m.ai.type] = (counts[m.ai.type] || 0) + 1; if (m.ai.engine !== 'llm') counts.unscored++; } }
  const filtered = items.filter(m => {
    if (A.filter === 'all') return true;
    if (A.filter === 'unscored') return !m.ai || m.ai.engine !== 'llm';
    return m.ai && m.ai.type === A.filter;
  });
  filtered.sort((a, b) => (b.ai ? b.ai.score : -1) - (a.ai ? a.ai.score : -1) || b.ts - a.ts);
  if (!A.sel || !filtered.find(m => m.id === A.sel)) A.sel = filtered[0] ? filtered[0].id : null;
  const sel = items.find(m => m.id === A.sel) || null;
  const leadByMsg = new Map((leadsR.leads || []).map(l => [l.msgId, l]));
  const lead = sel ? leadByMsg.get(sel.id) : null;

  const listHtml = filtered.map(m => `<div class="aiitem ${m.id === A.sel ? 'on' : ''}" data-id="${esc(m.id)}">
      <div class="t1"><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((m.text || '').slice(0, 40))}</span>${m.ai ? `<span class="sc ${scoreCls(m.ai.score)}">${m.ai.score.toFixed(2)}</span>` : '<span class="sc low">?</span>'}</div>
      <div class="t2">${esc(m.room)} · ${esc(m.sender)} · ${fmtDay(m.ts)}${m.ai ? ` · ${m.ai.type === 'hard' ? '硬需求' : (m.ai.type === 'soft' ? '软信号' : '噪声')}${m.ai.engine === 'llm' ? ' · 模型' : ' · 规则'}` : ''}</div>
    </div>`).join('');

  let detHtml = '<div class="empty">左边点一条候选看判定</div>';
  if (sel) {
    const ai = sel.ai;
    detHtml = `
      <div style="font-size:12px;color:var(--muted)">${esc(sel.room)} · <b style="color:var(--ink)">${esc(sel.sender)}</b> · ${fmtFull(sel.ts)} · 粗筛理由：${esc((sel.coarse.reasons || []).join('；'))}</div>
      <div class="chat"><div class="bub"><span class="bt">原话</span>${esc(sel.text)}</div></div>
      ${ai ? `
        <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;border-top:1px dashed var(--line);padding-top:10px">
          <div><div class="bigscore ${ai.type}">${ai.score.toFixed(2)}</div><div style="font-size:11px;color:var(--muted)">置信度 / 分数</div></div>
          <div>${kindBadge(ai.type)} <span class="badge ${ai.engine === 'llm' ? 'b-info' : 'b-none'}">${ai.engine === 'llm' ? '模型判定' + (ai.model ? ' · ' + esc(ai.model) : '') : '启发式规则打分'}</span></div>
          <div style="font-size:11.5px;color:var(--muted);margin-left:auto">分档：≥${S.settings.hardThreshold} 硬需求 · ${S.settings.softThreshold}–${S.settings.hardThreshold} 软信号 · &lt;${S.settings.softThreshold} 噪声</div>
        </div>
        <div class="kv" style="margin-top:8px"><span>一句话概括</span><b>${esc(ai.summary || '—')}</b></div>
        <div class="kv"><span>预算 / 价格</span><b>${esc((ai.fields && ai.fields.budget) || '—')}</b></div>
        <div class="kv"><span>时间要求</span><b>${esc((ai.fields && ai.fields.deadline) || '—')}</b></div>
        <div class="kv"><span>联系方式</span><b>${esc((ai.fields && ai.fields.contact) || '—')}</b></div>
        ${ai.opener ? `<div class="scr" style="margin-top:8px"><b>建议开场白</b><button class="btn sm cp" data-copy="${esc(ai.opener)}" data-label="开场白">复制</button>${esc(ai.opener)}</div>` : ''}
        <div class="actrow">
          ${lead ? `<button class="btn sm acc" id="btnGoLead" data-lead="${esc(lead.id)}">在收件箱打开（${esc(lead.id)}）</button>` : `<span class="badge b-none">未达收件箱阈值（&lt;${S.settings.softThreshold}）</span>`}
          ${ai.opener ? `<button class="btn sm" data-copy="${esc(ai.opener)}" data-label="开场白">复制开场白</button>` : ''}
        </div>` : '<div class="empty">这条还没打分</div>'}`;
  }

  el.innerHTML = `
  <div class="vtitle"><h2>AI 需求识别</h2><span>对粗筛留下的候选逐条判：硬需求 / 软信号 / 噪声、置信度、预算时间联系方式、一句概括和开场白</span></div>
  <div class="card pad" style="margin-bottom:12px">
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <div>${llm.enabled ? `<span class="badge b-ok">模型判定已启用</span> <b>${esc(llm.model)}</b> <span style="font-size:12px;color:var(--muted)">${esc(llm.baseUrl)}</span>` : '<span class="badge b-warn">当前未启用模型</span> <span style="font-size:12.5px;color:var(--muted)">正在用内置启发式规则打分（能分档、能抽预算/时间，但不理解语境）。到「设置 → 模型配置」填一个 OpenAI 兼容接口并勾选启用，就能用模型判。</span>'}</div>
      <div style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <span style="font-size:12px;color:var(--muted)">本次最多</span><input class="input" id="aiLimit" type="number" min="1" max="200" value="${A.limit}" style="width:70px">
        <button class="btn sm acc" id="btnAiLlm" ${llm.enabled ? '' : 'disabled title="先启用模型"'}>${I.play} 用模型判定</button>
        <button class="btn sm" id="btnAiHeur">${I.refresh} 用规则重算全部候选</button>
      </div>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-top:8px">候选 ${counts.all} 条：硬需求 ${counts.hard} · 软信号 ${counts.soft} · 噪声 ${counts.noise} · 还没用模型判的 ${counts.unscored} 条。模型判定按「分数高的、时间新的」优先。</div>
  </div>
  <div class="mbar">
    <div class="seg" id="aiFilter">
      <button data-f="all" class="${A.filter === 'all' ? 'on' : ''}">全部候选</button>
      <button data-f="hard" class="${A.filter === 'hard' ? 'on' : ''}">硬需求 ${counts.hard}</button>
      <button data-f="soft" class="${A.filter === 'soft' ? 'on' : ''}">软信号 ${counts.soft}</button>
      <button data-f="noise" class="${A.filter === 'noise' ? 'on' : ''}">噪声 ${counts.noise}</button>
      <button data-f="unscored" class="${A.filter === 'unscored' ? 'on' : ''}">未用模型判 ${counts.unscored}</button>
    </div>
  </div>
  <div class="aiwrap">
    <div class="ailist">${listHtml || '<div class="empty">没有候选</div>'}</div>
    <div class="aidet">${detHtml}</div>
  </div>`;

  el.querySelectorAll('#aiFilter button').forEach(b => b.addEventListener('click', () => { A.filter = b.dataset.f; renderAi(el); }));
  el.querySelectorAll('.aiitem').forEach(it => it.addEventListener('click', () => { A.sel = it.dataset.id; renderAi(el); }));
  el.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copyText(b.dataset.copy, b.dataset.label)));
  const gl = $('#btnGoLead', el); if (gl) gl.addEventListener('click', () => { S.inbox.sel = gl.dataset.lead; S.inbox.state = ''; S.inbox.kind = ''; S.inbox.q = ''; switchView('v4'); });
  $('#btnAiHeur', el).addEventListener('click', async () => {
    try { const r = await api('/api/pipeline/score', { method: 'POST', body: { mode: 'heuristic' } }); toast(`规则重算完成：${r.scored} 条更新`); await reRender(); } catch (e) { toast(e.message); }
  });
  $('#btnAiLlm', el).addEventListener('click', async () => {
    const limit = Math.max(1, Math.min(200, Number($('#aiLimit', el).value || 20)));
    A.limit = limit;
    try {
      const r = await api('/api/pipeline/score', { method: 'POST', body: { mode: 'llm', limit } });
      startTask(r.taskId, async (t) => {
        const res = t.result || {};
        toast(t.status === 'done' ? `模型判定完成：成功 ${res.scored || 0} 条，失败 ${res.failed || 0} 条` : '模型判定失败，点了展开日志看原因', 4000);
        await reRender();
      });
    } catch (e) { toast(e.message); }
  });
}

// ================= ④ 线索收件箱 =================
async function renderInbox(el) {
  const I = S.inbox;
  const d = await api('/api/leads?' + new URLSearchParams({ state: I.state, kind: I.kind, q: I.q }));
  const leads = d.leads;
  if (!I.sel || !leads.find(l => l.id === I.sel)) I.sel = leads[0] ? leads[0].id : null;

  const cards = leads.map(l => `<div class="lcard ${l.id === I.sel ? 'on' : ''}" data-id="${esc(l.id)}">
      <div class="l1"><span class="sc ${scoreCls(l.score)}">${l.score.toFixed(2)}</span>${kindBadge(l.kind)}<span class="ttl">${esc(l.summary || (l.text || '').slice(0, 40))}</span></div>
      <div class="l2">${esc((l.text || '').slice(0, 110))}</div>
      <div class="l3">${srcBadge(l.platform)}<span>${esc(l.room)}</span><span>· ${esc(l.sender)}</span><span>· ${fmtDay(l.ts)}</span>${stateBadge(l.state)}${l.engine === 'llm' ? '<span class="badge b-info">模型</span>' : ''}</div>
    </div>`).join('');

  let det = '<div class="detail"><div class="empty">左边选一条线索：这里会显示群里上下文、抽取的字段、可编辑的开场白和状态按钮。</div></div>';
  if (I.sel) {
    const r = await api('/api/leads/' + encodeURIComponent(I.sel));
    const l = r.lead;
    const ctx = (r.context || []).map(m => `<div class="bub ${m.mine ? 'me' : ''}"><span class="bt">${esc(m.sender)} · ${fmtTime(m.ts)}${m.mine ? ' · 这条是线索原话' : ''}</span>${esc(m.text)}</div>`).join('');
    det = `<div class="detail">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${stateBadge(l.state)}${kindBadge(l.kind)}<span class="sc ${scoreCls(l.score)}">${l.score.toFixed(2)}</span>${srcBadge(l.platform)}<span class="badge ${l.engine === 'llm' ? 'b-info' : 'b-none'}">${l.engine === 'llm' ? '模型判定' : '规则打分'}</span><span style="margin-left:auto;font-size:12px;color:var(--muted)">${esc(l.id)}</span></div>
      <h4 style="margin-top:8px">${esc(l.summary || (l.text || '').slice(0, 50))}</h4>
      <div style="font-size:12px;color:var(--muted)">群 <b style="color:var(--ink)">${esc(l.room)}</b> · 发言人 <b style="color:var(--ink)">${esc(l.sender)}</b> · ${fmtFull(l.ts)}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:8px">群里上下文（前后 10 分钟）</div>
      <div class="chat">${ctx || '<div class="bub"><span class="bt">原话</span>' + esc(l.text) + '</div>'}</div>
      <div class="kv"><span>预算 / 价格</span><b>${esc((l.fields && l.fields.budget) || '—')}</b></div>
      <div class="kv"><span>时间要求</span><b>${esc((l.fields && l.fields.deadline) || '—')}</b></div>
      <div class="kv"><span>联系方式</span><b>${esc((l.fields && l.fields.contact) || '—')}</b></div>
      <div style="font-size:12px;color:var(--muted);margin-top:8px">开场白（可改，改完保存）</div>
      <textarea class="input" id="inOpener" rows="3">${esc(l.opener || '')}</textarea>
      <div class="actrow">
        <button class="btn sm acc" id="btnCopyOpener">复制开场白</button>
        <button class="btn sm" id="btnSaveOpener">保存开场白</button>
        <button class="btn sm dark" id="btnToTouch">去跟进面板 →</button>
      </div>
      <div style="font-size:12px;color:var(--muted);margin-top:10px">快捷改状态</div>
      <div class="actrow">
        <button class="btn sm" data-st="contacted">已私聊</button>
        <button class="btn sm" data-st="replied">对方回了</button>
        <button class="btn sm" data-st="quoted">已报价</button>
        <button class="btn sm" data-st="won">谈成了</button>
        <button class="btn sm" data-st="hold">搁置</button>
        <button class="btn sm danger" data-st="lost">放弃</button>
      </div>
    </div>`;
    setTimeout(() => {
      const ta = $('#inOpener', el);
      $('#btnCopyOpener', el).addEventListener('click', () => copyText(ta.value, '开场白'));
      $('#btnSaveOpener', el).addEventListener('click', async () => {
        try { await api(`/api/leads/${encodeURIComponent(l.id)}/opener`, { method: 'POST', body: { opener: ta.value } }); toast('开场白已保存'); await renderInbox(el); } catch (e) { toast(e.message); }
      });
      $('#btnToTouch', el).addEventListener('click', () => { S.touch.sel = l.id; S.touch.tab = l.state === 'new' ? 'todo' : 'doing'; switchView('v5'); });
    }, 0);
  }

  el.innerHTML = `
  <div class="vtitle"><h2>线索收件箱</h2><span>群聊里判出来的硬需求和软信号都进这张表：带上下文、分数、抽取字段和可编辑的开场白</span></div>
  <div class="mbar">
    <div class="seg" id="inState">
      ${[['', '全部'], ['new', '新线索'], ['contacted', '已私聊'], ['replied', '已回复'], ['quoted', '已报价'], ['won', '已成交'], ['hold', '搁置'], ['lost', '放弃']].map(([v, n]) => `<button data-v="${v}" class="${I.state === v ? 'on' : ''}">${n}${d.counts[v] ? ' ' + d.counts[v] : ''}</button>`).join('')}
    </div>
    <div class="seg" id="inKind">
      <button data-k="" class="${I.kind === '' ? 'on' : ''}">全部类型</button>
      <button data-k="hard" class="${I.kind === 'hard' ? 'on' : ''}">硬需求</button>
      <button data-k="soft" class="${I.kind === 'soft' ? 'on' : ''}">软信号</button>
    </div>
    <input class="insearch" id="inQ" placeholder="搜需求 / 人 / 群…" value="${esc(I.q)}">
    <span style="margin-left:auto;font-size:12px;color:var(--muted)">当前 ${leads.length} 条 · 共 ${Object.values(d.counts).reduce((a, b) => a + b, 0)} 条</span>
  </div>
  <div class="inbox">
    <div class="leadlist">${cards || '<div class="card"><div class="empty">没有线索。同步后 AI 判定分数 ≥ 软信号阈值（' + (S.settings ? S.settings.softThreshold : 0.3) + '）的消息会自动进这里；也可以把筛选放宽到「全部状态」。</div></div>'}</div>
    ${det}
  </div>`;

  el.querySelectorAll('#inState button').forEach(b => b.addEventListener('click', () => { I.state = b.dataset.v; renderInbox(el); }));
  el.querySelectorAll('#inKind button').forEach(b => b.addEventListener('click', () => { I.kind = b.dataset.k; renderInbox(el); }));
  let qt = null;
  const q = $('#inQ', el);
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { I.q = q.value.trim(); renderInbox(el); }, 350); });
  el.querySelectorAll('.lcard').forEach(c => c.addEventListener('click', () => { I.sel = c.dataset.id; renderInbox(el); }));
  el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', async () => {
    try { await api(`/api/leads/${encodeURIComponent(I.sel)}/state`, { method: 'POST', body: { state: b.dataset.st } }); toast('状态已改成「' + stateName[b.dataset.st] + '」'); await renderInbox(el); } catch (e) { toast(e.message); }
  }));
}

// ================= ⑤ 人工触达 =================
function touchTemplates(l) {
  const snip = (l.text || '').replace(/\s+/g, ' ').slice(0, 34);
  return [
    { k: '问需求', t: `看到你在「${l.room}」说「${snip}」。先问两个：现在进度到哪一步（有没有现成方案/参考）？期望什么时候要？这两点定了我才敢给准数。` },
    { k: '给参照', t: `这块我们做过类似的：需求对齐后先出个能跑的版本，再按你的反馈改，小工具类一般一周左右。要是不介意，我先发一份实现思路/功能清单给你对照。` },
    { k: '给区间', t: `先给个范围：小工具 / 脚本 / 插件类 2k–5k，带后端、支付、部署和长期维护的一般 5k–2w+，差价主要看要不要接接口和维护。你们预算大概什么量级？时间上急不急？` },
  ];
}

async function renderTouch(el) {
  const d = await api('/api/leads');
  S.touch.cache = d.leads;
  const T = S.touch;
  const now = Date.now();
  const groups = {
    todo: d.leads.filter(l => l.state === 'new').sort((a, b) => b.score - a.score || b.ts - a.ts),
    doing: d.leads.filter(l => ['contacted', 'replied', 'quoted'].includes(l.state)).sort((a, b) => b.updatedAt - a.updatedAt),
    done: d.leads.filter(l => ['won', 'hold', 'lost'].includes(l.state)).sort((a, b) => b.updatedAt - a.updatedAt),
  };
  const list = groups[T.tab] || [];
  if (!T.sel || !d.leads.find(l => l.id === T.sel)) T.sel = list[0] ? list[0].id : null;

  const items = list.map(l => {
    const stale = l.state === 'contacted' && now - l.updatedAt > 48 * 3600 * 1000;
    return `<div class="lcard ${l.id === T.sel ? 'on' : ''}" data-id="${esc(l.id)}">
      <div class="l1"><span class="sc ${scoreCls(l.score)}">${l.score.toFixed(2)}</span>${kindBadge(l.kind)}${stateBadge(l.state)}${stale ? '<span class="badge b-bad">超 48h 未回</span>' : ''}<span class="ttl" style="flex:1">${esc(l.summary || (l.text || '').slice(0, 36))}</span></div>
      <div class="l3" style="margin-top:4px">${srcBadge(l.platform)}<span>${esc(l.room)}</span><span>· ${esc(l.sender)}</span><span>· ${fmtDay(l.ts)}</span></div>
    </div>`;
  }).join('');

  let det = `<div class="detail"><div class="empty">左边选一条线索开始跟进。</div></div>`;
  if (T.sel) {
    const r = await api('/api/leads/' + encodeURIComponent(T.sel));
    const l = r.lead;
    const ctx = (r.context || []).map(m => `<div class="bub ${m.mine ? 'me' : ''}"><span class="bt">${esc(m.sender)} · ${fmtTime(m.ts)}${m.mine ? ' · 线索原话' : ''}</span>${esc(m.text)}</div>`).join('');
    const tpls = touchTemplates(l);
    const stale = l.state === 'contacted' && now - l.updatedAt > 48 * 3600 * 1000;
    const events = [...(l.history || []).map(h => ({ ts: h.ts, text: `状态：${stateName[h.from] || h.from} → ${stateName[h.to] || h.to}${h.note ? '（' + h.note + '）' : ''}` })), ...(l.notes || []).filter(n => n.kind !== 'system').map(n => ({ ts: n.ts, text: '记录：' + n.text }))].sort((a, b) => b.ts - a.ts);
    det = `<div>
      <div class="detail" style="margin-bottom:12px">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${stateBadge(l.state)}${kindBadge(l.kind)}<span class="sc ${scoreCls(l.score)}">${l.score.toFixed(2)}</span>${srcBadge(l.platform)}<span style="margin-left:auto;font-size:12px;color:var(--muted)">${esc(l.id)}</span></div>
        <h4 style="margin-top:8px">${esc(l.summary || (l.text || '').slice(0, 50))}</h4>
        <div style="font-size:12px;color:var(--muted)">群 <b style="color:var(--ink)">${esc(l.room)}</b> · 发言人 <b style="color:var(--ink)">${esc(l.sender)}</b> · ${fmtFull(l.ts)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:8px">群里上下文</div>
        <div class="chat">${ctx || '<div class="bub"><span class="bt">原话</span>' + esc(l.text) + '</div>'}</div>
        <div class="actrow">
          <button class="btn sm" data-copy="${esc(l.sender)}" data-label="发言人昵称">复制昵称</button>
          <button class="btn sm" data-copy="${esc(l.room)}" data-label="群名">复制群名</button>
          <button class="btn sm" data-copy="${esc(l.opener || tpls[0].t)}" data-label="开场白">复制开场白</button>
          <button class="btn sm" data-copy="${esc(l.text)}" data-label="需求原话">复制原话</button>
        </div>
        ${stale ? `<div class="remind"><b>超过 48 小时没回。</b>可以换个角度再发一次：先给一条有用的信息（参考案例 / 报价区间），别重复问「在吗」。</div>` : ''}
      </div>
      <div class="detail" style="margin-bottom:12px">
        <div style="font-weight:600;font-size:13.5px;margin-bottom:2px">话术模板（按这条线索自动填好，复制去改）</div>
        ${tpls.map((t, i) => `<div class="scr"><b>${i + 1} · ${t.k}</b><button class="btn sm cp" data-copy="${esc(t.t)}" data-label="${t.k}话术">复制</button>${esc(t.t)}</div>`).join('')}
      </div>
      <div class="detail">
        <div style="font-weight:600;font-size:13.5px">跟进（状态回写到收件箱）</div>
        <ul class="tl">${events.length ? events.map(e => `<li><span>${fmtDay(e.ts)}</span>${esc(e.text)}</li>`).join('') : '<li><span>—</span>还没动过</li>'}</ul>
        <div class="formrow" style="margin-top:6px">
          <input class="input" id="tNote" placeholder="记一笔：发了什么、对方回了什么…" style="flex:1;min-width:180px">
          <button class="btn sm" id="btnAddNote">记一笔</button>
        </div>
        <div class="actrow">
          <button class="btn sm acc" data-st="contacted">已私聊</button>
          <button class="btn sm" data-st="replied">对方回了</button>
          <button class="btn sm" data-st="quoted">已报价</button>
          <button class="btn sm" data-st="won">谈成了</button>
          <button class="btn sm" data-st="hold">搁置</button>
          <button class="btn sm danger" data-st="lost">放弃</button>
        </div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:8px">机器人到收件箱就停手：工作台不会主动私信任何人。复制昵称/群名 → 在抖音里搜这个人 → 粘贴开场白，聊完回来点状态。</div>
      </div>
    </div>`;
    setTimeout(() => {
      el.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copyText(b.dataset.copy, b.dataset.label)));
      const nb = $('#btnAddNote', el);
      if (nb) nb.addEventListener('click', async () => {
        const text = $('#tNote', el).value.trim(); if (!text) { toast('先写点内容'); return; }
        try { await api(`/api/leads/${encodeURIComponent(l.id)}/note`, { method: 'POST', body: { text } }); toast('已记录'); await renderTouch(el); } catch (e) { toast(e.message); }
      });
      el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', async () => {
        try { await api(`/api/leads/${encodeURIComponent(l.id)}/state`, { method: 'POST', body: { state: b.dataset.st, note: b.dataset.st === 'contacted' ? '已私信' : '' } }); toast('状态 → ' + stateName[b.dataset.st]); if (b.dataset.st === 'contacted' && T.tab === 'todo') T.tab = 'doing'; await renderTouch(el); } catch (e) { toast(e.message); }
      }));
    }, 0);
  }

  el.innerHTML = `
  <div class="vtitle"><h2>人工触达</h2><span>机器人只做到收件箱：复制昵称和开场白，人在抖音/微信里聊，回来把状态点上</span></div>
  <div class="mbar">
    <div class="seg" id="touchTab">
      <button data-t="todo" class="${T.tab === 'todo' ? 'on' : ''}">待私聊 ${groups.todo.length}</button>
      <button data-t="doing" class="${T.tab === 'doing' ? 'on' : ''}">跟进中 ${groups.doing.length}</button>
      <button data-t="done" class="${T.tab === 'done' ? 'on' : ''}">已结束 ${groups.done.length}</button>
    </div>
    <span style="margin-left:auto;font-size:12px;color:var(--muted)">按分数从高到低排；跟进中的超 48 小时没回会标红</span>
  </div>
  <div class="touch">
    <div class="leadlist">${items || '<div class="card"><div class="empty">这个分组是空的。</div></div>'}</div>
    ${det}
  </div>`;

  el.querySelectorAll('#touchTab button').forEach(b => b.addEventListener('click', () => { T.tab = b.dataset.t; T.sel = null; renderTouch(el); }));
  el.querySelectorAll('.lcard').forEach(c => c.addEventListener('click', () => { T.sel = c.dataset.id; renderTouch(el); }));
}

// ================= ⑥ 每日简报 =================
async function renderReport(el) {
  const R = S.report;
  const d = await api('/api/report' + (R.date ? '?date=' + encodeURIComponent(R.date) : ''));
  R.data = d.report; R.date = d.report.date;
  const r = d.report;
  const st = r.stats;
  el.innerHTML = `
  <div class="vtitle"><h2>每日简报</h2><span>每天一份汇总：只把最值得先聊的 3 条放到最前面，直接复制发到微信/飞书</span></div>
  <div class="dgrid">
    <div>
      <div class="pushcard">
        <div class="ph">${I.radar} WildCode 获客雷达 · 每日简报 · 生成于 ${fmtFull(r.generatedAt)}</div>
        <h3>${esc(r.date)} 简报</h3>
        <div class="dstats">
          <div class="dst"><b>${num(st.todayRaw)}</b><span>今日群消息</span></div>
          <div class="dst"><b>${num(st.candidate)}</b><span>粗筛候选</span></div>
          <div class="dst"><b>${st.hard}</b><span>硬需求线索</span></div>
          <div class="dst"><b>${st.soft}</b><span>软信号线索</span></div>
        </div>
        ${r.top.map((t, i) => `<div class="dlead"><span class="idx">${i + 1}</span><span style="flex:1;min-width:0">${esc(t.summary)}</span><span class="sc ${scoreCls(t.score)}">${t.score.toFixed(2)}</span></div>`).join('') || '<div style="font-size:12.5px;color:var(--muted);padding:6px 0">没有硬需求线索，软信号在收件箱里。</div>'}
        <div class="dfoot">收件箱：硬 ${st.hardLive} · 软 ${st.softLive}；还没私聊 ${st.states.new || 0} 条 · 跟进中 ${st.following} 条<br>48 小时没回：${st.stale} 条</div>
        <pre class="report-text">${esc(r.text)}</pre>
        <div class="pbtns">
          <button class="btn sm acc" id="btnCopyReport">复制简报</button>
          <button class="btn sm" id="btnRegen">${I.refresh} 重新生成</button>
          <button class="btn sm" data-go="v4">打开线索收件箱</button>
        </div>
      </div>
    </div>
    <div>
      <div class="card pad">
        <div style="font-weight:600;font-size:14px;margin-bottom:4px">推送渠道</div>
        <div class="chan"><div>复制到微信 / 飞书<br><span class="hint">点「复制简报」后手动粘贴</span></div><span class="badge b-ok">已可用</span></div>
        <div class="chan"><div>飞书群机器人 / 工作台门户<br><span class="hint">接入后每天 ${(S.settings && S.settings.reportHour) ?? 9}:00 自动推送</span></div><span class="badge b-none">待接入</span></div>
        <div class="chan"><div>定时自动生成<br><span class="hint">工作台开着时，打开简报/总览就会按当天数据生成</span></div><span class="badge b-info">已内置</span></div>
        <div style="font-weight:600;font-size:13.5px;margin:12px 0 4px">历史简报</div>
        <div class="formrow">
          <select class="input" id="repDate">${d.dates.map(x => `<option value="${x}" ${x === r.date ? 'selected' : ''}>${x}</option>`).join('')}</select>
          <button class="btn sm" id="btnRepLoad">查看</button>
        </div>
      </div>
    </div>
  </div>`;
  bindGo(el);
  $('#btnCopyReport', el).addEventListener('click', () => copyText(r.text, '简报'));
  $('#btnRegen', el).addEventListener('click', async () => {
    try { const x = await api('/api/report/generate', { method: 'POST', body: { date: r.date } }); S.report.date = r.date; toast('已按最新数据重新生成'); await renderReport(el); } catch (e) { toast(e.message); }
  });
  $('#btnRepLoad', el).addEventListener('click', () => { S.report.date = $('#repDate', el).value; renderReport(el); });
}

// ================= ⑦ 环境与工具 =================
async function renderEnv(el) {
  const [env, st] = await Promise.all([api('/api/env'), api('/api/settings')]);
  S.env = env; S.settings = st.settings;
  const s = st.settings, dy = env.douyin, wx = env.wechat, qq = env.qq;
  const chk = env.checks;

  el.innerHTML = `
  <div class="vtitle"><h2>环境与工具</h2><span>缺什么环境、缺什么工具都在这里看和装；界面外观、模型、阈值去「设置」</span></div>

  <div class="envsec">
    <h3>运行环境检查 <small>Electron ${esc(env.runtime.electron || '浏览器模式')} · Node ${esc(env.runtime.node)} · Chrome ${esc(env.runtime.chrome)} · ${esc(env.runtime.platform)}/${esc(env.runtime.arch)}</small></h3>
    <div class="tbl-card">
    <table class="gtbl">
      <thead><tr><th>组件</th><th>状态</th><th>详情</th><th>缺了怎么办</th></tr></thead>
      <tbody>${chk.map(c => `<tr><td>${esc(c.name)}</td><td>${c.ok ? '<span class="badge b-ok">就绪</span>' : '<span class="badge b-warn">未就绪</span>'}</td><td>${esc(c.detail)}</td><td style="color:var(--muted)">${esc(c.hint || '')}</td></tr>`).join('')}</tbody>
    </table>
    </div>
    <div class="actrow"><button class="btn sm" id="btnRecheckEnv">${I.refresh} 重新检测</button></div>
  </div>

  <div class="envsec">
    <h3>数据源工具</h3>
    <div class="srcgrid">
      <div class="srccard wide" id="cardDouyin">
        <div class="sh">
          <div class="ic">${I.music}</div>
          <div><div class="nm">DouyinDataReview v1.57.0（抖音群采集器${dy.bundled ? ' · 项目内置' : ''}）</div><div class="meta">开源桌面工具（MIT）：用你自己的抖音登录态拉群消息，落盘成明文 SQLite 给工作台读</div></div>
          <div class="tags">${dy.bundled ? '<span class="badge b-info">项目内置</span>' : (dy.installed ? '<span class="badge b-ok">已安装</span>' : '<span class="badge b-bad">未安装</span>')}${dy.running ? '<span class="badge b-ok">运行中</span>' : '<span class="badge b-warn">未运行</span>'}${dy.account && dy.account.loggedIn ? `<span class="badge b-info">已登录 ${esc(dy.account.nickname)}</span>` : '<span class="badge b-none">未登录</span>'}</div>
        </div>
        <div class="meta">
          安装位置：<code>${esc(dy.exe)}</code>${dy.bundled ? '（已随项目分发，不用再下载安装）' : ''}<br>
          群消息库：<b>${num(dy.sqlite.total || 0)}</b> 条 · <b>${num(dy.sqlite.rooms || 0)}</b> 个群 · 最新 ${dy.sqlite.newest ? fmtFull(dy.sqlite.newest) : '—'} · <code>${esc(dy.sqlite.path)}</code><br>
          ${dy.bundled
            ? '内置说明：采集器本体（MIT 协议，原作者 LICENSE 随目录保留）已放在项目 tools\\DouyinDataReview；抖音登录态和群消息库不打包进项目，仍在本机用户目录 %APPDATA%\\内容数据工作台，换机器登录一次即可。'
            : `下载地址：GitHub Release（本机走 gh 代理镜像）；安装包约 146 MB，下载后先校验 SHA-256（<code>${esc(dy.installerSha256.slice(0, 16))}…</code>）再静默安装。`}
        </div>
        <div class="acts">
          <button class="btn sm acc" id="btnInstallDy" ${dy.installed ? 'disabled' : ''}>${dy.bundled ? I.check + ' 已内置' : (dy.installed ? I.check + ' 已安装' : I.download + ' 下载并安装 v1.57.0')}</button>
          <button class="btn sm" id="btnStartDyEnv" ${dy.running ? 'disabled' : ''}>${I.play} 启动采集器</button>
          <button class="btn sm" id="btnOpenDl">打开下载目录</button>
          <button class="btn sm" id="btnOpenData">打开 data 目录</button>
        </div>
        <div class="meta" style="font-size:11.5px">使用步骤：点「启动采集器」→ 在 DouyinDataReview 窗口里登录抖音 → 打开「接收聊天」→ 关窗会缩进托盘继续收。然后回「① 多源接入」点同步。</div>
        <div id="dyTaskArea"></div>
      </div>

      <div class="srccard wide" id="cardWeFlow">
        <div class="sh">
          <div class="ic">${I.chat}</div>
          <div><div class="nm">WeFlow-Lite v${esc(env.weflow ? env.weflow.version : '1.7.0')}（微信群读取）</div><div class="meta">开源本地工具（CC BY-NC-SA 4.0）：读本机微信 4.0+ 的群消息，开 API 服务后工作台即可同步；支持到微信 4.2.x</div></div>
          <div class="tags">
            ${env.weflow.installed ? '<span class="badge b-ok">已安装</span>' : '<span class="badge b-bad">未安装</span>'}
            ${env.weflow.running ? '<span class="badge b-ok">运行中</span>' : '<span class="badge b-warn">未运行</span>'}
            ${wx.reachable && wx.ready !== false ? `<span class="badge b-info">已连接 · ${wx.rooms} 群</span>` : '<span class="badge b-none">未连接</span>'}
          </div>
        </div>
        <div class="meta">
          安装位置：<code>${esc(env.weflow.exe)}</code> · API 服务：<code>${esc(wx.reachable ? wx.baseUrl : (env.weflow.api || 'http://127.0.0.1:5031'))}</code><br>
          下载地址：GitHub Release（本机走 gh 代理镜像）；安装包约 275 MB，下载后先校验 SHA-256（<code>${esc(String(env.weflow.installerSha256 || '').slice(0, 16))}…</code>）再静默安装。<br>
          不打包说明：WeFlow-Lite 采用 CC BY-NC-SA 4.0（非商用）协议，不能随 WildCode 产品一起分发，所以保留在线下载安装；安装包会缓存在项目 <code>tools\\downloads</code>，同一台机器重装不用再下。
          ${wx.error ? `<br><span style="color:var(--warn)">当前状态：${esc(wx.error)}</span>` : ''}
        </div>
        <div class="acts">
          <button class="btn sm acc" id="btnInstallWf" ${env.weflow.installed ? 'disabled' : ''}>${env.weflow.installed ? I.check + ' 已安装' : I.download + ' 下载并安装 v' + esc(env.weflow.version || '1.7.0')}</button>
          <button class="btn sm" id="btnStartWf" ${env.weflow.installed && !env.weflow.running ? '' : 'disabled'}>${I.play} 启动 WeFlow</button>
          <button class="btn sm" id="btnRecheckWxEnv">${I.refresh} 重新检测</button>
          <button class="btn sm" id="btnOpenWfSite">打开 WeFlow 发布页</button>
        </div>
        <div class="meta" style="font-size:12px;line-height:1.85">
          装好后的步骤（只做一次）：<br>
          1. 点「下载并安装」→「启动 WeFlow」。首次启动要解包运行环境，可能要等 3～4 分钟，之后会出现 WeFlow 窗口。<br>
          2. WeFlow 首次设置：打开「允许读取本机微信数据」→「连接微信」→ 图片密钥选「自动获取」。期间保持电脑版微信登录。<br>
          3. 进入 WeFlow 主界面后：设置 → API 服务 → 启动服务（默认端口 5031）。<br>
          4. 在同一页复制访问令牌，粘贴到下面令牌框 → 点「保存并检测」。变成「已连接 · N 群」后，回「① 多源接入」点「同步微信群」。
        </div>
        <div class="formrow">
          <input class="input" id="wfUrl" value="${esc(s.wechat.weflowUrl || 'http://127.0.0.1:5031')}" placeholder="WeFlow API 地址（默认 http://127.0.0.1:5031）" style="flex:1;min-width:190px;max-width:260px">
          <input class="input" id="wfToken" value="${esc(s.wechat.token || '')}" placeholder="访问令牌（WeFlow → 设置 → API 服务）" style="flex:1;min-width:200px">
          <button class="btn sm acc" id="btnWfSave">保存并检测</button>
        </div>
        <div id="wfTaskArea"></div>
      </div>

      <div class="srccard wide" id="cardQQ">
        <div class="sh">
          <div class="ic">${I.chat}</div>
          <div><div class="nm">QQ 群 · 导出记录导入</div><div class="meta">QQ NT 本地库（nt_msg.db）是加密的，没有免配置读取方案；走 QQ 自带的导出 txt 再导入</div></div>
          <div class="tags">${qq.detected ? '<span class="badge b-warn">检测到本地库 · 加密未适配</span>' : '<span class="badge b-none">未检测到本地库</span>'}<span class="badge b-info">支持导入 txt</span></div>
        </div>
        <div class="meta">
          ${esc(qq.note)}${qq.dbs && qq.dbs.length ? '<br>本机库：' + qq.dbs.map(x => `<code>${esc(x.path)}</code>（${x.sizeMB} MB）`).join('、') : ''}
        </div>
        <div class="meta" style="font-size:12px;line-height:1.85">
          怎么导：在 QQ 里打开那个群 → 右侧「聊天记录」→ 右上角菜单「导出消息记录」→ 选「文本文件(*.txt)」保存；回到这里选文件（或把 txt 内容粘到下面），填个群名，点导入。<br>
          导进来的是当前 QQ 里能翻到的记录（取决于你本地保留的历史），导入后和抖音群、微信群一样走粗筛、打分、线索收件箱。
        </div>
        <div class="formrow">
          <input class="input" id="qqRoom" placeholder="群名（比如：AI 开发者交流群）" style="flex:0 1 240px">
          <input type="file" id="qqFile" accept=".txt,text/plain" style="font-size:12px;color:var(--muted)">
          <button class="btn sm acc" id="btnQQImport">${I.download} 导入 QQ 记录</button>
        </div>
        <textarea class="input" id="qqText" rows="3" placeholder="没有文件也可以直接粘贴 QQ 导出的 txt 内容（第一行像：2026-12-25 21:03:11 张三(123456)）" style="margin-top:8px"></textarea>
        <div class="meta" id="qqImportOut"></div>
      </div>

      <div class="srccard">
        <div class="sh">
          <div class="ic">${I.search}</div>
          <div><div class="nm">Scrapling（网页抓取）</div><div class="meta">给后续「搜索引擎 / 评论区」网页源用的 Python 抓取库</div></div>
          <div class="tags">${env.scrapling.installed ? `<span class="badge b-ok">已安装 ${esc(env.scrapling.version)}</span>` : '<span class="badge b-none">未安装</span>'}</div>
        </div>
        <div class="meta">通过系统 Python 的 pip 安装（清华镜像源）。网页源本身还在「待接入」，这个装好先备着。</div>
        <div class="acts">
          <button class="btn sm acc" id="btnInstallScrapling">${I.download} 一键安装 / 升级（pip）</button>
        </div>
        <div id="scrTaskArea"></div>
      </div>

      </div>
  </div>

  <div class="envsec">
    <h3>目录</h3>
    <div class="card pad" style="font-size:12.5px;color:var(--muted)">
      <div class="kv"><span>程序目录</span><b>${esc(env.paths.root)}</b></div>
      <div class="kv"><span>数据目录</span><b>${esc(env.paths.data)}</b></div>
      <div class="kv"><span>工具下载</span><b>${esc(env.paths.downloads)}</b></div>
      <div class="actrow"><button class="btn sm" data-open="data">打开 data</button><button class="btn sm" data-open="tools">打开 tools</button><button class="btn sm" data-open="downloads">打开下载目录</button></div>
    </div>
  </div>`;

  // ---- 绑定 ----
  const B = (id) => document.getElementById(id);

  B('btnRecheckEnv').addEventListener('click', async () => { toast('重新检测中…'); await reRender(); });
  const attachTask = (areaId, taskId, onDone) => {
    const area = B(areaId); if (!area) return;
    area.innerHTML = '<div class="progress"><i id="pl-' + areaId + '"></i></div><pre class="tasklog" id="tl-' + areaId + '"></pre>';
    const timer = setInterval(async () => {
      try {
        const t = await api('/api/tasks/' + encodeURIComponent(taskId));
        const pl = B('pl-' + areaId), tl = B('tl-' + areaId);
        if (pl) pl.style.width = (t.pct || 5) + '%';
        if (tl) { tl.textContent = (t.logs || []).join('\n'); tl.scrollTop = tl.scrollHeight; }
        if (t.status !== 'running') {
          clearInterval(timer);
          if (t.status === 'done') { toast(t.title + ' 完成'); if (onDone) await onDone(); }
          else { toast('失败：' + (t.error || ''), 4000); }
        }
      } catch (e) { clearInterval(timer); }
    }, 900);
  };

  B('btnInstallDy').addEventListener('click', async () => {
    if (dy.installed) { toast('已经装好了'); return; }
    try {
      const r = await api('/api/tools/douyin/install', { method: 'POST' });
      showTaskbar('下载 DouyinDataReview v1.57.0…');
      pollTask(r.taskId, async () => { await renderEnv(el); });
    } catch (e) { toast(e.message); }
  });
  B('btnStartDyEnv').addEventListener('click', async () => {
    if (!dy.installed) { toast('先安装 DouyinDataReview'); return; }
    try { const r = await api('/api/tools/douyin/start', { method: 'POST' }); startTask(r.taskId, async () => { setTimeout(async () => { toast('已启动；稍等几秒让它把服务拉起来'); await renderEnv(el); }, 4000); }); } catch (e) { toast(e.message); }
  });
  B('btnOpenDl').addEventListener('click', () => api('/api/open', { method: 'POST', body: { target: 'downloads' } }).catch(e => toast(e.message)));
  B('btnOpenData').addEventListener('click', () => api('/api/open', { method: 'POST', body: { target: 'data' } }).catch(e => toast(e.message)));
  el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => api('/api/open', { method: 'POST', body: { target: b.dataset.open } }).catch(e => toast(e.message))));

  if (B('btnInstallWf')) B('btnInstallWf').addEventListener('click', async () => {
    try {
      const r = await api('/api/tools/weflow/install', { method: 'POST' });
      toast('开始下载 WeFlow-Lite（约 275 MB）…', 3000);
      attachTask('wfTaskArea', r.taskId, async () => { await renderEnv(el); });
    } catch (e) { toast(e.message); }
  });
  if (B('btnStartWf')) B('btnStartWf').addEventListener('click', async () => {
    try {
      const r = await api('/api/tools/weflow/start', { method: 'POST' });
      attachTask('wfTaskArea', r.taskId, async () => { setTimeout(async () => { toast('WeFlow 已拉起。首次启动要等 3～4 分钟出窗口，按页面上的 4 步做一次'); await renderEnv(el); }, 6000); });
    } catch (e) { toast(e.message); }
  });
  if (B('btnRecheckWxEnv')) B('btnRecheckWxEnv').addEventListener('click', async () => { toast('正在检测 WeFlow 服务…'); await renderEnv(el); });
  if (B('btnOpenWfSite')) B('btnOpenWfSite').addEventListener('click', () => window.open((env.weflow && env.weflow.releasePage) || 'https://github.com/hicccc77/WeFlow/releases', '_blank'));
  if (B('btnWfSave')) B('btnWfSave').addEventListener('click', async () => {
    try {
      await api('/api/settings', { method: 'POST', body: { wechat: { weflowUrl: B('wfUrl').value.trim() || 'http://127.0.0.1:5031', token: B('wfToken').value.trim() } } });
      toast('已保存，正在检测…'); await renderEnv(el);
    } catch (e) { toast(e.message); }
  });

  // QQ 导出记录导入
  if (B('qqFile')) B('qqFile').addEventListener('change', () => {
    const f = B('qqFile').files && B('qqFile').files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { B('qqText').value = String(rd.result || ''); B('qqImportOut').textContent = `已读入文件 ${f.name}（${(f.size / 1024).toFixed(0)} KB），点「导入 QQ 记录」`; };
    rd.onerror = () => { toast('读取文件失败'); };
    rd.readAsText(f, 'utf-8');
  });
  if (B('btnQQImport')) B('btnQQImport').addEventListener('click', async () => {
    const text = B('qqText').value;
    if (!text.trim()) { toast('先选 QQ 导出的 txt 文件，或把内容粘贴进来'); return; }
    B('qqImportOut').textContent = '正在解析并导入…';
    try {
      const r = await api('/api/sources/qq/import', { method: 'POST', body: { roomName: B('qqRoom').value.trim(), text } });
      B('qqImportOut').innerHTML = `已导入 <b>${r.added}</b> 条新消息到「${esc(r.room)}」（解析 ${r.parsed} 条文本 / 识别到 ${r.scanned} 条消息头${r.outOfRange ? '，' + r.outOfRange + ' 条早于回溯天数被跳过' : ''}）；粗筛候选 ${r.coarse.pass} 条。`;
      toast('QQ 记录已导入，去「线索收件箱」看结果');
      await refreshHeader();
    } catch (e) { B('qqImportOut').textContent = '导入失败：' + e.message; toast(e.message); }
  });
  B('btnInstallScrapling').addEventListener('click', async () => {
    try {
      const r = await api('/api/tools/scrapling/install', { method: 'POST' });
      attachTask('scrTaskArea', r.taskId, async () => { await renderEnv(el); });
    } catch (e) { toast(e.message); }
  });
}

// ================= ⑨ 设置 =================

// ================= 设置页：版本与更新 =================
let updateCache = null;
let updateBridgeBound = false;

function ensureUpdateBridge() {
  if (updateBridgeBound) return;
  updateBridgeBound = true;
  const sh = window.lrShell;
  if (!sh || !sh.getUpdateState) return;
  if (sh.onUpdateState) sh.onUpdateState((st) => { updateCache = st; paintUpdateState(st); });
  sh.getUpdateState().then((st) => { updateCache = st; paintUpdateState(st); }).catch(() => {});
}

function paintUpdateState(st) {
  const cur = document.getElementById('updCurrent');
  if (!cur) return;
  const badge = document.getElementById('updStatus');
  const detail = document.getElementById('updDetail');
  const notes = document.getElementById('updNotes');
  const actions = document.getElementById('updActions');
  const checkBtn = document.getElementById('btnCheckUpdate');
  const sh = window.lrShell;
  st = st || updateCache || { stage: 'idle', current: '' };
  cur.textContent = st.current ? ('v' + st.current) : '—';
  const labels = {
    idle: ['未检查', 'b-none'], checking: ['检查中…', 'b-warn'], available: ['有新版本', 'b-ok'],
    'up-to-date': ['已是最新', 'b-ok'], downloading: ['下载中', 'b-warn'], downloaded: ['待安装', 'b-ok'],
    error: ['检查失败', 'b-bad'], unsupported: ['不支持', 'b-none'],
  };
  const lb = labels[st.stage] || ['未检查', 'b-none'];
  if (badge) { badge.textContent = lb[0]; badge.className = 'badge ' + lb[1]; }
  if (notes) { notes.style.display = 'none'; notes.textContent = ''; }
  if (actions) actions.innerHTML = '';
  if (checkBtn) checkBtn.disabled = (st.stage === 'checking' || st.stage === 'downloading') || !sh || !sh.checkForUpdates;
  if (!detail) return;
  if (!sh || !sh.getUpdateState) {
    detail.textContent = st.message || '浏览器方式打开时不支持自动更新；安装版启动后会自动检查新版本。';
    return;
  }
  const add = (label, cls, fn) => {
    if (!actions) return;
    const b = document.createElement('button');
    b.className = 'btn sm' + (cls ? ' ' + cls : '');
    b.textContent = label;
    b.addEventListener('click', fn);
    actions.appendChild(b);
  };
  if (actions) actions.style.display = 'flex';
  switch (st.stage) {
    case 'checking':
      detail.textContent = '正在向 GitHub Releases 查询最新版本…';
      break;
    case 'up-to-date':
      detail.textContent = `当前已是最新版本${st.latest ? '（v' + st.latest + '）' : ''}。` + (st.checkedAt ? ` 检查时间：${new Date(st.checkedAt).toLocaleTimeString()}` : '');
      break;
    case 'available':
      detail.textContent = `发现新版本 v${st.latest}，当前 v${st.current}。`;
      if (notes) { notes.style.display = 'block'; notes.textContent = st.notes || '这个版本没有附发布说明。'; }
      add('下载更新', 'acc', async () => { checkBtn && (checkBtn.disabled = true); try { updateCache = await sh.downloadUpdate(); paintUpdateState(updateCache); } catch (e) { toast(e.message); } });
      add('打开发布页', '', () => sh.openReleases());
      break;
    case 'downloading':
      detail.textContent = `正在下载新版本${st.latest ? ' v' + st.latest : ''}：${st.percent ?? 0}%` + (st.total ? `（${(st.total / 1048576).toFixed(1)} MB）` : '');
      break;
    case 'downloaded':
      detail.textContent = `新版本 v${st.latest} 已下载完成，重启后生效；正在进行的同步或扫描会随重启结束。`;
      add('重启并安装', 'acc', () => sh.installUpdate());
      break;
    case 'error':
      detail.textContent = st.message || '检查更新失败，请稍后再试。';
      add('重试', 'acc', async () => { try { updateCache = await sh.checkForUpdates(); paintUpdateState(updateCache); } catch (e) { toast(e.message); } });
      add('打开发布页', '', () => sh.openReleases());
      break;
    case 'unsupported':
      detail.textContent = st.message || '当前版本不支持自动安装更新。';
      add('打开发布页', '', () => sh.openReleases());
      break;
    default:
      detail.textContent = '点「检查更新」向 GitHub Releases 查询新版本；安装版启动后也会每天自动检查一次。';
  }
}

async function renderSet(el) {
  const st = await api('/api/settings');
  S.settings = st.settings;
  const s = st.settings, llm = s.llm;

  // 外观：服务端存的是已保存值；LRTheme.current() 是当前预览值（点主题卡 / 改色会立刻套上）
  const ap = s.appearance || {};
  const savedLook = { theme: LRTheme.normalizeThemeId(ap.theme || LRTheme.DEFAULT_THEME), accent: LRTheme.isValidHex(ap.accent) ? ap.accent : '' };
  const look = LRTheme.current();
  const lookDirty = look.themeId !== savedLook.theme || (look.accent || '') !== savedLook.accent;
  const lookAccent = LRTheme.resolveAccent(look.themeId, look.accent);

  el.innerHTML = `
  <div class="vtitle"><h2>设置</h2><span>界面外观、模型接口、判定阈值与同步节奏都在这一页配；环境检测与工具安装去「环境与工具」</span></div>

  <div class="envsec">
    <h3>外观 <small>五套主题沿用 WildCode 壁纸的配色，每套自带一张背景素材；改强调色会当场预览</small></h3>
    <div class="card pad">
      <div class="themegrid" id="themeGrid">
        ${LRTheme.THEMES.map(t => {
          const acc = (t.id === look.themeId && look.accent) ? look.accent : t.accent;
          return `<button class="themecard ${t.id === look.themeId ? 'on' : ''}" data-theme="${t.id}" title="${t.label}">
            <div class="shot" style="background-image:url('/themes/${t.backdrop}')"><div class="mini" style="background:${t.base}"><i style="background:${acc}"></i></div></div>
            <div class="info"><b>${t.label}</b>${t.id === look.themeId ? '<small>当前</small>' : ''}<em style="margin-left:auto;background:${acc}"></em></div>
          </button>`;
        }).join('')}
      </div>
      <div class="formrow" style="margin-top:12px">
        <span style="font-size:12.3px;color:var(--muted)">强调色</span>
        <input type="color" class="colorpick" id="accentPick" value="${lookAccent}" title="自定义强调色">
        <span class="accent-chip" id="accentChip">${lookAccent.toUpperCase()}${look.accent ? '' : ' · 跟随主题'}</span>
        <button class="btn sm" id="btnAccentReset" ${look.accent ? '' : 'disabled'}>跟随主题</button>
        <span style="font-size:11.5px;color:${lookDirty ? 'var(--color-brand-light)' : 'var(--muted)'};margin-left:auto">${lookDirty ? '外观已改动，还没保存' : '已保存'}</span>
        <button class="btn sm acc" id="btnSaveLook">保存外观</button>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:7px">点主题卡或改强调色只会立刻预览；点「保存外观」写进 data/settings.json，下次打开还是这套（浏览器方式打开也一样）。</div>
    </div>
  </div>

  <div class="envsec">
    <h3>模型配置 <small>OpenAI 兼容接口：DeepSeek / 通义 / 火山方舟 / 本地 Ollama 都可以；不填就继续用启发式规则</small></h3>
    <div class="card pad">
      <div class="formrow" style="margin-bottom:8px">
        <span style="font-size:12.5px;color:var(--muted)">快捷填充：</span>
        <button class="btn sm" data-preset="deepseek">DeepSeek</button>
        <button class="btn sm" data-preset="dashscope">通义千问</button>
        <button class="btn sm" data-preset="ark">火山方舟</button>
        <button class="btn sm" data-preset="ollama">本地 Ollama</button>
      </div>
      <div class="formgrid">
        <label>启用模型判定</label><div><label style="display:inline-flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="llmEnabled" ${llm.enabled ? 'checked' : ''}> 同步后自动用模型判定新候选（每次最多 maxPerRun 条）</label></div>
        <label>接口地址 baseUrl</label><div><input class="input" id="llmBaseUrl" value="${esc(llm.baseUrl)}" style="width:100%"></div>
        <label>模型名</label><div><input class="input" id="llmModel" value="${esc(llm.model)}" style="width:100%"></div>
        <label>API Key</label><div><input class="input" id="llmKey" type="password" value="${esc(llm.apiKey)}" placeholder="sk-…（只存在本机 data/settings.json）" style="width:100%"></div>
        <label>单次最多判定</label><div class="formrow"><input class="input" id="llmMax" type="number" min="1" max="200" value="${llm.maxPerRun}" style="width:80px"><span style="font-size:12px;color:var(--muted)">条 / 次</span><span style="font-size:12px;color:var(--muted);margin-left:10px">超时</span><input class="input" id="llmTimeout" type="number" min="5" max="180" value="${llm.timeoutSec}" style="width:70px"><span style="font-size:12px;color:var(--muted)">秒</span></div>
      </div>
      <div class="actrow">
        <button class="btn sm acc" id="btnSaveLlm">保存模型配置</button>
        <button class="btn sm" id="btnTestLlm">测试连接</button>
        <span id="llmTestOut" style="font-size:12.5px"></span>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:6px">判定规则写在提示词里：≥${s.hardThreshold} 硬需求 · ${s.softThreshold}–${s.hardThreshold} 软信号 · &lt;${s.softThreshold} 噪声。Key 只保存在本机 data/settings.json，不会上传到别处（除了你自己填的模型接口）。</div>
    </div>
  </div>

  <div class="envsec">
    <h3>通用设置</h3>
    <div class="card pad">
      <div class="formgrid">
        <label>回溯天数</label><div class="formrow"><input class="input" id="setScanDays" type="number" min="1" max="365" value="${s.scanDays}" style="width:80px"><span style="font-size:12px;color:var(--muted)">每次同步读取最近 N 天的群消息</span></div>
        <label>硬需求阈值</label><div class="formrow"><input class="input" id="setHard" type="number" step="0.05" min="0.35" max="0.95" value="${s.hardThreshold}" style="width:90px"><span style="font-size:12px;color:var(--muted)">≥ 这个分数算硬需求</span></div>
        <label>软信号阈值</label><div class="formrow"><input class="input" id="setSoft" type="number" step="0.05" min="0.1" max="0.9" value="${s.softThreshold}" style="width:90px"><span style="font-size:12px;color:var(--muted)">≥ 这个分数进收件箱（软信号）</span></div>
        <label>自动同步</label><div class="formrow"><input type="checkbox" id="setAutoSync" ${s.autoSync ? 'checked' : ''}><span style="font-size:12px;color:var(--muted)">工作台开着时每</span><input class="input" id="setInterval" type="number" min="1" max="240" value="${s.syncIntervalMin}" style="width:70px"><span style="font-size:12px;color:var(--muted)">分钟同步一次</span></div>
        <label>同步后自动 AI</label><div class="formrow"><input type="checkbox" id="setAutoAi" ${s.autoAi ? 'checked' : ''}><span style="font-size:12px;color:var(--muted)">仅在启用模型时生效</span></div>
        <label>群监控关键词</label><div><input class="input" id="setRoomKw" value="${esc(s.roomKeyword)}" style="width:100%"></div>
        <div class="hint">新发现的群：群名命中这个正则就自动加入监听（大小写不敏感，用 | 分隔），可以随时在 ① 多源接入 手动暂停/恢复。</div>
      </div>
      <div class="actrow"><button class="btn sm acc" id="btnSaveGeneral">保存通用设置</button><span style="font-size:12px;color:var(--muted)">改阈值会立刻按新阈值重算已有候选的分档</span></div>
    </div>
  </div>

  <div class="envsec">
    <h3>版本与更新 <small>安装版支持自动下载并安装；启动后后台每天检查一次，也可以手动检查</small></h3>
    <div class="card pad" id="updateCard">
      <div class="formrow" style="flex-wrap:wrap;gap:10px">
        <span style="font-size:12.5px;color:var(--muted)">当前版本</span>
        <b id="updCurrent" style="font-size:14px">—</b>
        <span id="updStatus" class="badge b-none">读取中…</span>
        <span style="flex:1"></span>
        <button class="btn sm acc" id="btnCheckUpdate">检查更新</button>
      </div>
      <div id="updDetail" style="font-size:12px;color:var(--muted);margin-top:8px;line-height:1.75"></div>
      <div id="updNotes" style="display:none;margin-top:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;font-size:12px;color:var(--dim);white-space:pre-wrap;max-height:160px;overflow:auto"></div>
      <div class="actrow" id="updActions" style="display:none;gap:8px;flex-wrap:wrap"></div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:8px">仅 Windows 安装版支持自动下载并安装；便携版请点「打开发布页」下载新版。后台检查只在打包后的安装版里生效。</div>
    </div>
  </div>

  <div class="envsec">
    <h3>关于 WildCode <small>桌面壁纸 · 工具箱 · 桌面整理 · 获客雷达，各有独立官网与安装包，都收在 wildcode.cn</small></h3>
    <div class="card pad">
      <div class="formrow" style="flex-wrap:wrap;gap:8px">
        <button class="btn sm" data-series-url="https://wildcode.cn">WildCode 主页</button>
        <button class="btn sm" data-series-url="https://leadradar.wildcode.cn">获客雷达官网</button>
        <button class="btn sm" data-series-url="https://wallpaper.wildcode.cn">桌面壁纸</button>
        <button class="btn sm" data-series-url="https://toolbox.wildcode.cn">工具箱</button>
        <button class="btn sm" data-series-url="https://organizer.wildcode.cn">桌面整理</button>
        <button class="btn sm" data-series-url="https://github.com/KBrown102/wildcode-leadradar">GitHub 仓库</button>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:8px">反馈邮箱 835311973@qq.com</div>
    </div>
  </div>
`;

  // ---- 绑定 ----
  const B = (id) => document.getElementById(id);

  // 外观：点主题卡 / 改强调色立即预览（不落盘），点「保存外观」才写进 settings.json
  el.querySelectorAll('.themecard').forEach(c => c.addEventListener('click', () => {
    const now = LRTheme.current();
    LRTheme.apply(c.dataset.theme, now.accent);
    renderSet(el);
  }));
  const accentPick = B('accentPick');
  accentPick.addEventListener('input', () => {
    const now = LRTheme.current();
    LRTheme.apply(now.themeId, accentPick.value);
    const chip = B('accentChip'); if (chip) chip.textContent = accentPick.value.toUpperCase();
  });
  accentPick.addEventListener('change', () => renderSet(el));
  B('btnAccentReset').addEventListener('click', () => { const now = LRTheme.current(); LRTheme.apply(now.themeId, ''); renderSet(el); });
  B('btnSaveLook').addEventListener('click', async () => {
    const now = LRTheme.current();
    try {
      const r = await api('/api/settings', { method: 'POST', body: { appearance: { theme: now.themeId, accent: now.accent || '' } } });
      S.settings = r.settings;
      try { localStorage.setItem(LRTheme.LS_KEY, JSON.stringify({ theme: now.themeId, accent: now.accent || '' })); } catch {}
      toast('外观已保存'); renderSet(el);
    } catch (e) { toast(e.message); }
  });

  // 模型配置
  const presets = {
    deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    dashscope: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    ark: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-1-5-pro-32k-250115' },
    ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
  };
  el.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
    const p = presets[b.dataset.preset]; B('llmBaseUrl').value = p.baseUrl; B('llmModel').value = p.model; toast('已填入 ' + b.textContent + ' 的地址和模型名，记得填 Key 再保存');
  }));
  const collectLlm = () => ({ enabled: B('llmEnabled').checked, baseUrl: B('llmBaseUrl').value.trim(), model: B('llmModel').value.trim(), apiKey: B('llmKey').value.trim(), maxPerRun: Number(B('llmMax').value || 20), timeoutSec: Number(B('llmTimeout').value || 45) });
  B('btnSaveLlm').addEventListener('click', async () => {
    try { await api('/api/settings', { method: 'POST', body: { llm: collectLlm() } }); toast('模型配置已保存'); await refreshHeader(); await renderSet(el); } catch (e) { toast(e.message); }
  });
  B('btnTestLlm').addEventListener('click', async () => {
    const out = B('llmTestOut'); out.textContent = '先保存再测试…';
    try { await api('/api/settings', { method: 'POST', body: { llm: collectLlm() } }); } catch (e) { out.textContent = e.message; return; }
    const r = await api('/api/llm/test-direct', { method: 'POST' }).catch(e => ({ ok: false, error: e.message }));
    if (r.ok) { out.innerHTML = `<span style="color:var(--ok);font-weight:600">连接正常</span> · ${r.latencyMs}ms · 模型 ${esc(r.model || '')} 回复「${esc(r.reply || '')}」`; toast('模型连接正常'); }
    else { out.innerHTML = `<span style="color:var(--bad);font-weight:600">连接失败：</span>${esc(r.error || '未知错误')}`; }
    await refreshHeader();
  });

  // 通用设置
  B('btnSaveGeneral').addEventListener('click', async () => {
    try {
      await api('/api/settings', { method: 'POST', body: {
        scanDays: Number(B('setScanDays').value), hardThreshold: Number(B('setHard').value), softThreshold: Number(B('setSoft').value),
        autoSync: B('setAutoSync').checked, syncIntervalMin: Number(B('setInterval').value), autoAi: B('setAutoAi').checked, roomKeyword: B('setRoomKw').value.trim(),
      } });
      toast('通用设置已保存，阈值已重算'); await reRender();
    } catch (e) { toast(e.message); }
  });

  // 版本与更新
  ensureUpdateBridge();
  B('btnCheckUpdate').addEventListener('click', async () => {
    const sh = window.lrShell;
    if (!sh || !sh.checkForUpdates) return;
    try {
      updateCache = await sh.checkForUpdates();
      paintUpdateState(updateCache);
    } catch (e) { toast(e.message); }
  });
  if (updateCache) paintUpdateState(updateCache);
  else if (!window.lrShell) paintUpdateState({ stage: 'unsupported', current: '', message: '浏览器方式打开时不支持自动更新；安装版启动后会自动检查新版本。' });
  else paintUpdateState({ stage: 'idle', current: '', message: '正在读取版本信息…' });

  // 关于 WildCode：官网与系列入口
  el.querySelectorAll('[data-series-url]').forEach((btn) => btn.addEventListener('click', () => {
    window.open(btn.dataset.seriesUrl, '_blank', 'noopener');
  }));
}


// ================= ⑧ 平台搜索（获客雷达 1.0 / 2.0 合并） =================
const WS_PF_DEFAULT = {
  tieba: { cn: '贴吧', hex: '#ffb020' }, bili: { cn: 'B站', hex: '#9fe8ff' }, zhihu: { cn: '知乎', hex: '#3d7bff' },
  xhs: { cn: '小红书', hex: '#ff3d81' }, douyin: { cn: '抖音', hex: '#00e5ff' }, x: { cn: 'X', hex: '#e8f4ff' },
};
// 当前启用的平台（后端 /api/webscan/status 的 platforms 动态填充，支持在「多源接入」里加/删）
let WS_PF = { ...WS_PF_DEFAULT };
// 所有见过的平台（含已删除的），用来给历史线索兜底显示平台名
const WS_KNOWN = { ...WS_PF_DEFAULT };
function wsApplyPlatforms(list, known) {
  const arr = Array.isArray(list) ? list : Object.entries(WS_PF_DEFAULT).map(([id, p]) => ({ id, cn: p.cn, hex: p.hex }));
  for (const k of Object.keys(WS_PF)) delete WS_PF[k];
  for (const p of arr) {
    const id = p.id || p.pf; if (!id) continue;
    WS_PF[id] = { cn: p.cn || id, hex: p.hex || '#8a95a6' };
    WS_KNOWN[id] = WS_PF[id];
  }
  for (const p of (known || [])) {
    const id = p.id || p.pf; if (!id) continue;
    if (!WS_KNOWN[id]) WS_KNOWN[id] = { cn: p.cn || id, hex: p.hex || '#8a95a6' };
  }
  const W = S.webscan;
  for (const id of Object.keys(WS_PF)) {
    if (W.pfs[id] === undefined) W.pfs[id] = !['douyin', 'x'].includes(id);
  }
  if (W.pf && !WS_PF[W.pf]) W.pf = '';
}
function wsManagerHtml(plats, presets, hidden, usedPresetKeys) {
  const rows = (plats || []).map(p => `<tr>
      <td><span class="pf-chip" style="--pf:${esc(p.hex || '#8a95a6')}">${esc(p.cn)}</span></td>
      <td>${p.builtin ? '<span class="badge b-none">内置</span>' : '<span class="badge b-info">自定义</span>'}${p.extractPreset === 'boss' ? ' <span class="badge b-soft">专用抽取</span>' : ''}</td>
      <td style="max-width:320px"><code style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px" title="${esc(p.searchUrl || '')}">${esc(p.searchUrl || '')}</code></td>
      <td class="r" style="white-space:nowrap"><button class="btn sm danger" data-delpf="${esc(p.id)}" data-pfcn="${esc(p.cn)}" data-pfbuiltin="${p.builtin ? 1 : 0}">${p.builtin ? '屏蔽' : '删除'}</button></td>
    </tr>`).join('') || '<tr><td colspan="4" class="empty">当前没有启用的平台，从上面选个模板添加，或恢复被屏蔽的内置平台</td></tr>';
  const presetBtns = (presets || []).map(p => `<button type="button" class="btn sm" data-wsdpreset="${esc(p.key)}" title="${esc(p.tip || '')}">${esc(p.cn)}${usedPresetKeys.has(p.key) ? ' · 已添加' : ''}</button>`).join('');
  const hiddenBtns = (hidden || []).map(h => `<button class="btn sm" data-restorepf="${esc(h.id)}">恢复 ${esc(h.cn)}</button>`).join('');
  return `<div class="ws-pfmask" id="wsPfMask">
    <div class="ws-pfmodal card pad" role="dialog" aria-modal="true" aria-label="平台数据源管理">
      <div class="ws-h">
        <b>平台数据源管理</b>
        <span class="badge b-info">${(plats || []).length} 个启用</span>
        ${(hidden || []).length ? `<span class="badge b-none">${hidden.length} 个已屏蔽</span>` : ''}
        <button class="btn sm" id="wsPfClose" style="margin-left:auto">关闭</button>
      </div>
      <div class="ws-pfaddbox">
        <div class="ws-pfsub">添加新平台</div>
        <div class="dspresets">${presetBtns}<button type="button" class="btn sm" data-wsdpreset="">空白自定义</button></div>
        <div class="dsgrid">
          <div><label>名称 *</label><input class="input" id="wsDsName" placeholder="比如：BOSS直聘" maxlength="24" style="width:100%"></div>
          <div><label>主题色</label><input class="input" id="wsDsColor" type="color" value="#18c8b8" style="width:100%;height:32px;padding:2px 4px"></div>
          <div style="grid-column:1/-1"><label>搜索地址模板 *（用 {kw} 代表关键词）</label><input class="input" id="wsDsUrl" placeholder="https://www.zhipin.com/web/geek/job?query={kw}" style="width:100%"></div>
          <div><label>登录页地址（可选）</label><input class="input" id="wsDsLogin" placeholder="https://www.zhipin.com/" style="width:100%"></div>
          <div><label>登录 Cookie 名（可选，逗号分隔）</label><input class="input" id="wsDsCookies" placeholder="例如 __zp_stoken__, zp_at" style="width:100%"></div>
        </div>
        <div class="ws-tip" id="wsDsTip">选上面的模板可一键填好（BOSS直聘用职位卡片专用抽取，其余按通用链接抽取）；也可以自己填任意站点的搜索地址，地址里用 {kw} 代表关键词。</div>
        <div class="actrow" style="margin-top:10px"><button class="btn sm acc" id="wsDsSave">保存并添加</button><button class="btn sm" id="wsDsReset">清空表单</button></div>
      </div>
      <div class="ws-pfsub" style="margin-top:14px">当前启用的平台（屏蔽 / 删除只从列表移除，已有线索保留）</div>
      <div class="scroll-y ws-pflist-scroll">
        <table class="gtbl"><thead><tr><th>平台</th><th>来源</th><th>搜索地址</th><th class="r">操作</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
      ${(hidden || []).length ? `<div class="ws-tip">已屏蔽的内置平台：${hiddenBtns}</div>` : ''}
      <div class="ws-tip">要登录的平台：关闭这个窗口后，在左侧「扫描器」对应行点「登录」，在专用浏览器里登一次即可；遇到验证码会停下来让你手动过。</div>
    </div>
  </div>`;
}
const WS_STATE = { new: '新线索', contacted: '已触达', replied: '对方回了', quoted: '已报价', won: '谈成', hold: '搁置', lost: '放弃' };
const WS_EXPAND = [
  { test: /小程序|网站|官网|建站/i, kws: ['求推荐 小程序开发', '小程序 报价 多少钱', '有没有人做 网站', '外包 小程序 预算'] },
  { test: /AI|客服|智能体|大模型|机器人/i, kws: ['AI客服 定制', '智能体 开发 外包', '大模型 接入 报价', '客服 机器人 怎么做'] },
  { test: /游戏|unity|godot|小游戏|vibe/i, kws: ['Unity 小游戏 外包', '抖音小游戏 开发 报价', '接单 做游戏', '游戏 美术 外包'] },
  { test: /爬虫|抓取|数据|采集/i, kws: ['爬虫 定制 多少钱', '数据抓取 外包', '批量采集 需求', '接口 逆向 报价'] },
  { test: /视频|剪辑|抖音|运营/i, kws: ['短视频 代运营 报价', '剪辑 外包 接单', '抖音 起号 合作'] },
];
// 一句话 → 多组搜索词（沿用 1.0 的扩词规则）
function wsExpand(text) {
  const q = String(text || '').trim();
  if (!q) return [];
  const out = [];
  WS_EXPAND.forEach(g => { if (g.test.test(q)) out.push(...g.kws); });
  if (!out.length) {
    const t = q.slice(0, 14);
    out.push('求推荐 ' + t, t + ' 报价 多少钱', '有没有人做 ' + t, t + ' 外包 接单');
    if (/[a-zA-Z]/.test(t)) out.push(t + ' freelance');
  }
  return [...new Set(out)].slice(0, 8);
}
const pfBadge = (pf) => { const p = WS_PF[pf] || WS_KNOWN[pf] || {}; return `<span class="pf-chip" style="--pf:${p.hex || '#8a95a6'}">${esc(p.cn || pf)}</span>`; };

function wsLog(line, level) {
  const W = S.webscan;
  W.log.push({ t: Date.now(), line: String(line == null ? '' : line), level: level || 'i' });
  if (W.log.length > 400) W.log.shift();
  const box = $('#wsLog'); if (box) { box.textContent = W.log.map(x => x.line).join('\n'); box.scrollTop = box.scrollHeight; }
}
function wsStopScan() {
  const W = S.webscan;
  if (W.es) { try { W.es.close(); } catch {} W.es = null; }
  W.scanning = false;
  W.runEnd = Date.now();
  if (W.timer) { clearInterval(W.timer); W.timer = null; }
  if (S.radars.ws) S.radars.ws.setMode('idle');
}
const fmtElapsed = ms => { const s = Math.max(0, Math.round((ms || 0) / 1000)); return pad2(Math.floor(s / 60)) + ':' + pad2(s % 60); };
function wsProgress() {
  const W = S.webscan;
  if (W.lastDone) return 100;
  const total = W.pfJobs || 0; if (!total) return 0;
  const done = Object.values(W.pfDone || {}).reduce((a, b) => a + b, 0);
  return Math.min(97, Math.round(done / total * 100));
}
function wsRefreshScan(el) {
  const W = S.webscan;
  const box = $('#wsLog', el); if (box) { box.textContent = W.log.map(x => x.line).join('\n'); box.scrollTop = box.scrollHeight; }
  Object.keys(WS_PF).forEach(pf => {
    const c = $('#wps-' + pf, el); if (!c) return;
    const s = (W.pfState || {})[pf];
    c.textContent = s ? ({ ok: '有结果', run: '扫描中', needLogin: '要登录', needVerify: '要过验证', empty: '没结果', error: '出错' }[s.state] || s.state) : '待扫';
    c.className = 'ws-st ' + (s ? (s.state === 'ok' ? 'ok' : s.state === 'run' ? 'run' : 'warn') : '');
  });
  const btn = $('#wsRun', el);
  if (btn) { btn.disabled = W.scanning; btn.innerHTML = I.play + (W.scanning ? ' 扫描中…' : ' 开始扫描'); }
  const cnt = $('#wsCount', el); if (cnt) cnt.textContent = String(W.leadCount || 0);

  // —— 扫描态势面板（雷达卡）——
  if (el && el.querySelector('#wsScopeState')) {
    const badge = $('#wsScopeState', el);
    if (badge) { badge.textContent = W.scanning ? 'SCANNING' : 'IDLE'; badge.className = 'rd-corner tr' + (W.scanning ? ' live' : ''); }
    const mode = $('#wsScopeJobs', el); if (mode) mode.textContent = Object.values(W.pfDone || {}).reduce((a, b) => a + b, 0) + '/' + (W.pfJobs || 0);
    const scnt = $('#wsScopeCount', el); if (scnt) scnt.textContent = String(W.leadCount || 0);
    const tm = $('#wsScopeTime', el); if (tm && W.runStart) tm.textContent = fmtElapsed((W.runEnd || Date.now()) - W.runStart);
    const fill = $('#wsScopeFill', el); if (fill) fill.style.width = wsProgress() + '%';
    const chips = $('#wsScopePfs', el);
    if (chips) chips.innerHTML = Object.keys(WS_PF).map(pf => {
      const s = W.pfState[pf], hits = (W.pfHits || {})[pf] || 0;
      const stText = s ? ({ ok: '有结果', run: '扫描中', needLogin: '要登录', needVerify: '要过验证', empty: '无结果', error: '出错' }[s.state] || s.state) : (W.pfs[pf] ? '待扫' : '未选');
      return `<span class="ws-schip ${W.pfs[pf] ? 'on' : ''} ${s ? 'st-' + s.state : ''}" title="${esc(pf)} · ${esc(stText)}"><i style="background:${WS_PF[pf].hex}"></i><em>${WS_PF[pf].cn}</em><b>${hits}</b></span>`;
    }).join('');
    const barsBox = $('#wsScopeBars', el);
    if (barsBox) {
      const items = Object.keys(WS_PF).filter(pf => W.pfs[pf] || ((W.pfHits || {})[pf] || 0) > 0).map(pf => ({ label: WS_PF[pf].cn, value: (W.pfHits || {})[pf] || 0, color: WS_PF[pf].hex }));
      const mx = Math.max(1, ...items.map(i => i.value));
      barsBox.innerHTML = items.length ? HudCharts.bars(items, { max: mx }) : '<div class="empty ch-empty">本轮还没产出：光点会按平台累计在这里</div>';
    }
    const histBox = $('#wsScopeHist', el);
    if (histBox) {
      const vals = HudCharts.scoreBuckets(W.runScores || [], 100);
      histBox.innerHTML = HudCharts.histogram(vals, { labels: ['0–20', '20–40', '40–60', '60–80', '80–100'], colors: ['rgba(var(--accent-rgb),.26)', 'rgba(var(--accent-rgb),.4)', 'rgba(var(--accent-rgb),.58)', 'rgba(224,144,127,.9)', '#ff8a7c'] });
    }
  }
  if (S.radars.ws) S.radars.ws.setMode(W.scanning ? 'active' : 'idle');
}

function wsStartScan(el) {
  const W = S.webscan;
  const q = (W.query || '').trim();
  if (!q) { toast('先填一句要搜的需求'); return; }
  const kws = W.kws.filter((k, i) => W.kwsSel[i]);
  const platforms = Object.keys(WS_PF).filter(k => W.pfs[k]);
  if (!kws.length) { toast('至少留一组搜索词'); return; }
  if (!platforms.length) { toast('至少选一个平台'); return; }
  if (!W.status || !W.status.ok) { toast('扫描器还没起来，先点「启动扫描器」'); return; }
  wsStopScan();
  W.scanning = true; W.log = []; W.pfState = {}; W.pfHits = {}; W.pfDone = {}; W.leadCount = 0; W.scanBuf = [];
  W.runScores = []; W.blips = []; W.lastDone = false; W.runEnd = 0;
  W.pfJobs = kws.length * platforms.length; W.pfTotal = platforms.length;
  W.runId = 'R' + Date.now().toString(36); W.runStart = Date.now();
  const base = W.status.baseUrl || 'http://127.0.0.1:18766';
  const qs = new URLSearchParams({ query: q, kws: kws.join(','), platforms: platforms.join(','), pace: W.pace, maxKw: String(W.maxKw) });
  wsLog('开始：' + q + ' · ' + platforms.map(k => WS_PF[k].cn).join(' / ') + ' · ' + kws.length + ' 组词 · 节奏 ' + W.pace);
  let es;
  try { es = new EventSource(base + '/scan?' + qs.toString()); } catch (e) { toast('连不上扫描器：' + e.message); W.scanning = false; return; }
  W.es = es;
  if (S.view === 'v8') wsRefreshScan(el);
  es.onmessage = async e => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    if (d.evt === 'log') wsLog(d.msg, d.level);
    else if (d.evt === 'status') {
      W.pfState[d.platform] = { state: d.state, msg: d.msg || '', count: d.count };
      if (d.state !== 'run') W.pfDone[d.platform] = (W.pfDone[d.platform] || 0) + 1;
      if (S.view === 'v8') wsRefreshScan(el);
    }
    else if (d.evt === 'lead') {
      const l = d.data || {}; W.leadCount++;
      wsLog(`  + [${(WS_PF[l.platform] || {}).cn || l.platform}] ${String(l.title || '').slice(0, 40)}`);
      // 雷达打点：颜色按平台，≥80 分给亮圈
      const pfx = (WS_PF[l.platform] || {}).hex || '#9fe8ff';
      W.pfHits[l.platform || ''] = (W.pfHits[l.platform || ''] || 0) + 1;
      W.runScores = W.runScores || []; W.runScores.push(Number(l.score) || 0);
      const blip = { ang: Math.random() * Math.PI * 2, r: 0.22 + Math.random() * 0.66, color: pfx, strong: (Number(l.score) || 0) >= 80 };
      W.blips = W.blips || []; W.blips.push(blip); if (W.blips.length > 40) W.blips.shift();
      if (S.view === 'v8' && S.radars.ws) S.radars.ws.blip({ ang: blip.ang, r: blip.r, color: blip.color, strong: blip.strong });
      W.scanBuf.push(l);
      if (W.scanBuf.length >= 5) {
        const buf = W.scanBuf; W.scanBuf = [];
        try { await api('/api/webscan/ingest', { method: 'POST', body: { runId: W.runId, query: q, kws, platforms, pace: W.pace, startTs: W.runStart, leads: buf } }); } catch (err) { console.warn('ingest', err); }
      }
      if (S.view === 'v8') wsRefreshScan(el);
      const cnt = $('#wsCount'); if (cnt) cnt.textContent = String(W.leadCount);
    } else if (d.evt === 'done') {
      const rest = W.scanBuf; W.scanBuf = [];
      const dd = d.data || {};
      try {
        const r = await api('/api/webscan/ingest', { method: 'POST', body: { runId: W.runId, query: q, kws, platforms, pace: W.pace, startTs: W.runStart, endTs: Date.now(), leads: rest, done: true, stats: dd.stats || {}, error: dd.error || '' } });
        wsLog((dd.error ? '中断' : '完成') + '：这一轮新入库 ' + r.added + ' 条，重复 ' + r.dup + ' 条；本轮产出 ' + W.leadCount + ' 条');
      } catch (err) { wsLog('入库失败：' + err.message, 'w'); }
      W.lastDone = true;
      wsStopScan();
      if (S.view === 'v8') { toast('这一轮扫描结束'); await renderWebscan(el); }
    }
  };
  es.onerror = () => {
    if (W.es !== es) return;
    wsLog(W.scanning ? '扫描连接断开（扫描器被关掉或超时）' : '连接关闭', 'w');
    wsStopScan();
    if (S.view === 'v8') wsRefreshScan(el);
  };
}

async function renderWebscan(el) {
  const W = S.webscan;
  if (W.timer) { clearInterval(W.timer); W.timer = null; }
  let st = null;
  try { st = await api('/api/webscan/status'); } catch (e) { st = { ok: false, error: e.message, platforms: [] }; }
  W.status = st;
  wsApplyPlatforms(st && st.platforms, st && st.known);
  if (st && st.session) W.session = st.session;
  if (!W.kws.length) { W.kws = wsExpand(W.query); W.kwsSel = W.kws.map(() => true); }
  const presetList = (st && Array.isArray(st.presets)) ? st.presets : [];
  const hiddenBuiltins = (st && Array.isArray(st.hiddenBuiltins)) ? st.hiddenBuiltins : [];
  const platList = (st && Array.isArray(st.platforms)) ? st.platforms : [];
  const pfMeta = {};
  platList.forEach(p => { const id = p.id || p.pf; if (id) pfMeta[id] = p; });
  const usedPresets = new Set(platList.map(p => p.preset).filter(Boolean));

  let d = { total: 0, totalAll: 0, counts: {}, byPf: {}, runs: [], leads: [] };
  try { d = await api('/api/webscan/leads?' + new URLSearchParams({ state: W.state, pf: W.pf, run: W.run, q: W.q })); } catch (e) { console.warn(e); }
  if (!W.sel || !d.leads.find(l => l.id === W.sel)) W.sel = d.leads[0] ? d.leads[0].id : null;
  const cur = d.leads.find(l => l.id === W.sel);

  const sc = st && st.scanner;
  const sess = W.session && W.session.platforms ? W.session.platforms : null;
  const pfRows = Object.keys(WS_PF).map(k => {
    const s = sess ? sess[k] : null;
    const txt = s ? (s.ok ? '已登录' : '未登录') : '待检测';
    const cls = s ? (s.ok ? 'ok' : 'bad') : '';
    const meta = pfMeta[k] || {};
    return `<div class="ws-pfrow">${pfBadge(k)}<span class="ws-pfst ${cls}">${txt}</span><button class="btn sm ws-login" data-pf="${k}">登录</button><span class="ws-st" id="wps-${k}">待扫</span><button class="btn sm ws-pfdel" data-delpf="${esc(k)}" data-pfcn="${esc(WS_PF[k].cn)}" data-pfbuiltin="${meta.builtin ? 1 : 0}" title="${meta.builtin ? '从平台列表屏蔽，可随时恢复' : '从平台列表删除，已有线索保留'}">${meta.builtin ? '屏蔽' : '删除'}</button></div>`;
  }).join('') || '<div class="ws-tip">当前没有启用的平台，点上方「＋ 添加平台」添加，或到「管理 / 恢复平台」里恢复误屏蔽的内置平台。</div>';
  const quickBtns = presetList.map(p => {
    const has = usedPresets.has(p.key) || Object.keys(WS_PF).includes(p.key);
    return `<button class="btn sm ws-quickpf ${has ? 'added' : ''}" data-wsaddpreset="${esc(p.key)}" ${has ? 'disabled' : ''} title="${esc(p.tip || '')}">${has ? '已添加 · ' : '＋ '}${esc(p.cn)}</button>`;
  }).join('');
  const srcBar = `<div class="card pad ws-srcbar" id="wsSrcBar">
    <div class="ws-srcbar-head">
      <div>
        <div class="ws-srcbar-title"><b>平台数据源</b><span class="badge b-info">${Object.keys(WS_PF).length} 个启用</span>${hiddenBuiltins.length ? `<span class="badge b-none">${hiddenBuiltins.length} 个已屏蔽</span>` : ''}</div>
        <div class="ws-meta">要加 BOSS直聘、猎聘、豆瓣、微博或任意站点，点右边「＋ 添加平台」；不想用的平台在左侧扫描器列表行尾点「屏蔽 / 删除」，已屏蔽的内置平台可随时恢复。</div>
      </div>
      <div class="actrow" style="margin-left:auto">
        <button class="btn sm acc" id="wsAddPf">＋ 添加平台</button>
        <button class="btn sm" id="wsManagePf">管理 / 恢复平台</button>
      </div>
    </div>
    ${presetList.length ? `<div class="ws-quickrow"><span class="ws-lb">一键添加</span>${quickBtns}<button class="btn sm dark" id="wsCustomPf">＋ 自定义搜索地址</button></div>` : ''}
  </div>`;

  const kwChips = W.kws.map((k, i) => `<button class="ws-kw ${W.kwsSel[i] ? 'on' : ''}" data-kw="${i}">${esc(k)}</button>`).join('');
  const pfPicks = Object.keys(WS_PF).map(k => `<button class="ws-kw ws-pickb ${W.pfs[k] ? 'on' : ''}" data-wp="${k}"><i style="background:${WS_PF[k].hex}"></i>${WS_PF[k].cn}</button>`).join('');

  const stateBtns = [['', '全部'], ...Object.keys(WS_STATE).map(k => [k, WS_STATE[k]])].map(([v, n]) => `<button data-ws="${v}" class="${W.state === v ? 'on' : ''}">${n}${v && d.counts[v] ? ' ' + d.counts[v] : ''}</button>`).join('');
  const pfBtns = [['', '全部平台'], ...Object.keys(WS_PF).map(k => [k, WS_PF[k].cn])].map(([v, n]) => `<button data-wpf="${v}" class="${W.pf === v ? 'on' : ''}">${n}${v && d.byPf[v] ? ' ' + d.byPf[v] : ''}</button>`).join('');
  const runOpts = ['<option value="">全部检索批次</option>'].concat((d.runs || []).map(r => `<option value="${esc(r.id)}" ${W.run === r.id ? 'selected' : ''}>${esc(fmtDay(r.startTs || r.endTs || 0))} · ${esc(String(r.query || '').slice(0, 16))} · ${r.total || 0} 条${r.origin && r.origin !== 'scan' ? ' · 来自' + esc(r.origin) : ''}</option>`)).join('');

  const cards = d.leads.slice(0, 400).map(l => `<div class="lcard ${l.id === W.sel ? 'on' : ''}" data-id="${esc(l.id)}">
      <div class="l1"><span class="sc ${scoreCls(l.score / 100)}">${l.score}</span>${pfBadge(l.pf)}<span class="ttl">${esc(l.title)}</span></div>
      <div class="l2">${esc(String(l.snippet || '').slice(0, 110))}</div>
      <div class="l3"><span>${esc(l.authorName || '匿名')}</span><span>· ${fmtDay(l.ts)}</span>${(l.hits || []).slice(0, 2).map(h => `<span class="ws-hit">${esc(h)}</span>`).join('')}<span class="badge b-none">${esc(WS_STATE[l.state] || l.state || '新线索')}</span>${l.dupCount > 1 ? `<span class="badge b-none">重复 ${l.dupCount}</span>` : ''}</div>
    </div>`).join('');

  let det = '<div class="detail"><div class="empty">左边选一条平台线索：这里会显示原帖链接、命中词和三套开场白。</div></div>';
  if (cur) {
    const l = cur;
    det = `<div class="detail">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${pfBadge(l.pf)}<span class="badge b-none">${esc(WS_STATE[l.state] || '新线索')}</span><span class="sc ${scoreCls(l.score / 100)}">${l.score}</span>${l.origin && l.origin !== 'scan' ? `<span class="badge b-info">来自 ${esc(l.origin)}</span>` : ''}<span style="margin-left:auto;font-size:12px;color:var(--muted)">${esc(l.id)} · 抓到 ${fmtFull(l.ts)}</span></div>
      <h4 style="margin-top:8px">${esc(l.title)}</h4>
      <div style="font-size:12px;color:var(--muted)">作者 <b style="color:var(--ink)">${esc(l.authorName || '匿名')}</b>${l.forum ? ` · 版块 <b style="color:var(--ink)">${esc(l.forum)}</b>` : ''}${l.pubTime ? ` · 发布 ${fmtFull(l.pubTime)}` : ''}${l.query ? ` · 检索词「${esc(l.query)}」` : ''}</div>
      ${l.snippet ? `<div class="ws-snip">${esc(l.snippet)}</div>` : ''}
      <div class="actrow">
        ${l.url ? '<button class="btn sm acc" id="wsOpen">打开原帖 ↗</button>' : ''}
        ${l.searchUrl ? '<button class="btn sm" id="wsSearchOpen">看同词搜索页</button>' : ''}
        <button class="btn sm dark" id="wsCopyAll">复制三套开场白</button>
      </div>
      <div style="font-size:12px;color:var(--muted);margin-top:10px">命中词：${(l.hits || []).map(h => `<span class="ws-hit">${esc(h)}</span>`).join('') || '—'}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:10px">三套开场白（照着改成自己的再发，工作台不会替你去发）</div>
      ${(l.scripts || []).map((s, i) => `<div class="scr"><b>${esc(s.tag)}</b><span>${esc(s.text)}</span><button class="btn sm cp" data-cp="${i}">复制</button></div>`).join('')}
      <div style="font-size:12px;color:var(--muted);margin-top:10px">跟进状态</div>
      <div class="actrow">
        ${[['contacted', '已触达'], ['replied', '对方回了'], ['quoted', '已报价'], ['won', '谈成'], ['hold', '搁置'], ['lost', '放弃'], ['new', '改回新线索']].map(([v, n]) => `<button class="btn sm ${v === 'lost' ? 'danger' : ''}" data-wst="${v}">${n}</button>`).join('')}
      </div>
      <textarea class="input" id="wsNote" rows="2" placeholder="备注（比如：已在帖子里回复 / 对方给了微信）" style="margin-top:8px">${esc(l.note || '')}</textarea>
      <div class="actrow"><button class="btn sm" id="wsSaveNote">保存备注</button></div>
    </div>`;
  }

  const scanState = W.scanning ? '正在扫描…' : (st && st.ok ? '空闲' : '未启动');
  // 扫描态势雷达卡：右列得分分布：本轮有产出用本轮分数，否则用库里已有平台线索
  const histVals = (W.runScores && W.runScores.length) ? HudCharts.scoreBuckets(W.runScores, 100) : HudCharts.scoreBuckets((d.leads || []).map(l => l.score), 100);
  const histHtml = HudCharts.histogram(histVals, { labels: ['0–20', '20–40', '40–60', '60–80', '80–100'], colors: ['rgba(var(--accent-rgb),.26)', 'rgba(var(--accent-rgb),.4)', 'rgba(var(--accent-rgb),.58)', 'rgba(224,144,127,.9)', '#ff8a7c'] });
  const barItems = Object.keys(WS_PF).filter(pf => W.pfs[pf] || ((W.pfHits || {})[pf] || 0) > 0).map(pf => ({ label: WS_PF[pf].cn, value: (W.pfHits || {})[pf] || 0, color: WS_PF[pf].hex }));
  const barHtml = barItems.length ? HudCharts.bars(barItems, { max: Math.max(1, ...barItems.map(i => i.value)) }) : '<div class="empty ch-empty">本轮还没产出：光点会按平台累计在这里</div>';
  const prog0 = wsProgress();
  el.innerHTML = `
  <div class="vtitle"><h2>平台搜索</h2><span>沿用获客雷达 1.0 的扫描器：用本机 Chrome 打开各平台公开搜索页，把「求推荐 / 报价 / 外包」类帖子收进来。只读标题、链接、作者、时间，不发消息、不碰私信。平台列表就在下面「平台数据源」里直接添加、屏蔽或删除。</span></div>

  ${srcBar}

  <div class="card pad ws-scopecard">
    <div class="ws-scope-grid">
      <div class="radar-stage ws-stage">
        <canvas id="wsRadar" aria-label="平台扫描雷达"></canvas>
        <div class="rd-corner tl"><span>JOBS</span><b id="wsScopeJobs">${Object.values(W.pfDone || {}).reduce((a, b) => a + b, 0)}/${W.pfJobs || 0}</b></div>
        <div class="rd-corner tr${W.scanning ? ' live' : ''}" id="wsScopeState">${W.scanning ? 'SCANNING' : 'IDLE'}</div>
        <div class="rd-corner bl"><span>本轮收进</span><b id="wsScopeCount">${W.leadCount || 0}</b></div>
        <div class="rd-corner br"><span>耗时</span><b id="wsScopeTime">${fmtElapsed(W.runStart ? ((W.runEnd || Date.now()) - W.runStart) : 0)}</b></div>
      </div>
      <div class="ws-scope-mid">
        <div class="ws-h"><b>扫描态势</b><span class="badge ${W.scanning ? 'b-ok' : 'b-none'}">${W.scanning ? '扫描中' : '待机'}</span><span class="badge b-none">${esc(W.query || '未设目标')}</span></div>
        <div class="ws-target">当前目标 <b id="wsScopeQuery">${esc(W.query || '—')}</b></div>
        <div class="ws-progress" title="按平台 × 搜索词估算"><i id="wsScopeFill" style="width:${prog0}%"></i></div>
        <div class="ws-schiprow" id="wsScopePfs">${Object.keys(WS_PF).map(pf => {
          const s = W.pfState[pf], hits = (W.pfHits || {})[pf] || 0;
          const stText = s ? ({ ok: '有结果', run: '扫描中', needLogin: '要登录', needVerify: '要过验证', empty: '无结果', error: '出错' }[s.state] || s.state) : (W.pfs[pf] ? '待扫' : '未选');
          return `<span class="ws-schip ${W.pfs[pf] ? 'on' : ''} ${s ? 'st-' + s.state : ''}" title="${esc(pf)} · ${esc(stText)}"><i style="background:${WS_PF[pf].hex}"></i><em>${WS_PF[pf].cn}</em><b>${hits}</b></span>`;
        }).join('')}</div>
        <div class="ws-scopenote">${W.scanning ? '扫描线穿过光点即命中：颜色对应平台，亮圈 = 高分（≥80）。' : '点「开始扫描」后雷达切到高速扫描，每抓到一条线索打一个光点；结束后的光点会保留在这里。'}</div>
      </div>
      <div class="ws-scope-right">
        <div class="ws-rh"><b>本轮平台产出</b><span>${W.leadCount || 0} 条</span></div>
        <div id="wsScopeBars">${barHtml}</div>
        <div class="ws-rh" style="margin-top:8px"><b>得分分布</b><span>${W.runScores && W.runScores.length ? '本轮' : '库内平台线索'}</span></div>
        <div id="wsScopeHist">${histHtml}</div>
      </div>
    </div>
  </div>

  <div class="grid2 ws-grid">
    <div class="card pad">
      <div class="ws-h"><b>扫描器</b><span class="badge ${st && st.ok ? 'b-ok' : 'b-bad'}">${st && st.ok ? '运行中 · ' + st.port : '未启动'}</span><span class="badge b-none">${esc(scanState)}</span></div>
      <div class="kv"><span>浏览器</span><b>${sc ? esc((sc.browser || '?') + (sc.browserPath ? ' · ' + sc.browserPath : '')) : '—'}</b></div>
      <div class="kv"><span>专用配置</span><b class="mono">${sc ? esc(sc.profile || '') : '—'}</b></div>
      ${!st || !st.ok ? `<div class="ws-err">${esc((st && st.error) || '扫描器没起来')}<br>点下面「启动扫描器」重试；还不行看任务日志里的 [scan] 输出。</div>` : ''}
      ${W.session && W.session.warn ? `<div class="ws-tip">登录态提示：${esc(W.session.warn)}</div>` : ''}
      <div class="actrow">
        <button class="btn sm acc" id="wsStart">${I.play} ${st && st.ok ? '重启扫描器' : '启动扫描器'}</button>
        <button class="btn sm" id="wsSession">${I.check} 检测登录态</button>
        <button class="btn sm dark" id="wsImportCookies">导入本机 Chrome 登录态</button>
      </div>
      <div class="ws-pfs">${pfRows}</div>
      <div class="ws-tip">贴吧、B站不登录也能扫。其它平台（知乎 / 小红书 / 抖音 / X，以及自己添加的 BOSS直聘、豆瓣、微博等）点对应行「登录」，在弹出的专用浏览器里登录一次（和日常 Chrome 互不影响），登录完关掉那个窗口，回来点「检测登录态」。</div>
    </div>

    <div class="card pad">
      <div class="ws-h"><b>扫一轮</b><span class="badge b-none">只读搜索页 · 不发消息</span></div>
      <div class="ws-form">
        <input class="input" id="wsQuery" placeholder="一句话说清要找什么，比如：小程序 报价 外包" value="${esc(W.query)}">
        <div class="ws-kws" id="wsKws">${kwChips}</div>
        <div class="ws-row"><span class="ws-lb">平台</span><div class="ws-pick">${pfPicks}</div></div>
        <div class="ws-row">
          <span class="ws-lb">节奏</span>
          <select class="input ws-sel" id="wsPace">
            <option value="fast" ${W.pace === 'fast' ? 'selected' : ''}>快（约 2 秒/页，容易触发验证）</option>
            <option value="normal" ${W.pace === 'normal' ? 'selected' : ''}>正常</option>
            <option value="slow" ${W.pace === 'slow' ? 'selected' : ''}>慢（最稳）</option>
          </select>
          <span class="ws-lb">每组词最多</span>
          <select class="input ws-sel" id="wsMaxKw">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${W.maxKw === n ? 'selected' : ''}>${n} 页</option>`).join('')}</select>
        </div>
        <div class="actrow">
          <button class="btn acc" id="wsRun">${I.play} 开始扫描</button>
          <button class="btn sm" id="wsStop">停止</button>
          <span class="ws-stat">本轮收进 <b id="wsCount">${W.leadCount || 0}</b> 条</span>
        </div>
        <pre class="ws-log" id="wsLog"></pre>
      </div>
    </div>
  </div>

  <div class="card pad ws-leads">
    <div class="ws-h">
      <b>平台线索</b>
      <span class="ws-meta">共 ${d.totalAll} 条${(W.state || W.pf || W.q || W.run) ? ' · 当前筛出 ' + d.total + ' 条' : ''}</span>
      <span style="margin-left:auto"></span>
      <button class="btn sm" id="wsImportLegacy">${I.download} 导入 1.0 历史线索</button>
      <button class="btn sm" id="wsCsv">${I.download} 导出 CSV</button>
    </div>
    <div class="mbar">
      <div class="seg" id="wsStates">${stateBtns}</div>
      <div class="seg" id="wsPfs">${pfBtns}</div>
      <select class="input ws-sel" id="wsRunSel">${runOpts}</select>
      <input class="insearch" id="wsQ" placeholder="搜标题 / 摘要 / 作者 / 命中词…" value="${esc(W.q)}">
    </div>
    <div class="inbox">
      <div class="leadlist">${cards || `<div class="card"><div class="empty">还没有平台线索。在上面「扫一轮」点「开始扫描」；或者点右上角「导入 1.0 历史线索」把以前的 ${d.totalAll ? '记录' : '线索'}拉进来。</div></div>`}</div>
      ${det}
    </div>
  </div>
  ${W.pfModal ? wsManagerHtml(platList, presetList, hiddenBuiltins, usedPresets) : ''}`;

  const $b = (id) => el.querySelector('#' + id);
  // 平台扫描雷达：扫描中高速转，结束后保留本轮光点
  const wsRadar = mountRadar('ws', $b('wsRadar'), { mode: W.scanning ? 'active' : 'idle', size: 220, startAngle: -0.9, palette: Object.values(WS_PF).map(p => p.hex) });
  if (wsRadar) {
    (W.blips || []).slice(-28).forEach(b => wsRadar.blip(b, { quiet: true }));
    if (W.scanning) wsRadar.burst(3);
  }
  wsRefreshScan(el);
  if (W.scanning) {
    W.timer = setInterval(() => {
      if (S.view !== 'v8' || !W.scanning) { clearInterval(W.timer); W.timer = null; return; }
      const tm = $('#wsScopeTime', el); if (tm) tm.textContent = fmtElapsed(Date.now() - W.runStart);
    }, 1000);
  }

  // 扫描器按钮
  if ($b('wsStart')) $b('wsStart').addEventListener('click', async () => {
    try { const r = await api('/api/webscan/ensure', { method: 'POST' }); toast(r.ok ? '扫描器已就绪' : ('启动失败：' + r.error), 3200); await renderWebscan(el); } catch (e) { toast(e.message); }
  });
  if ($b('wsSession')) $b('wsSession').addEventListener('click', async () => {
    try { toast('正在读登录态…'); const r = await api('/api/webscan/session', { method: 'POST', body: {} }); W.session = r; if (r.error && !r.platforms) toast('检测失败：' + r.error, 4000); await renderWebscan(el); } catch (e) { toast(e.message); }
  });
  if ($b('wsImportCookies')) $b('wsImportCookies').addEventListener('click', async () => {
    try {
      toast('正在导入本机 Chrome 登录态…');
      const r = await api('/api/webscan/import-cookies', { method: 'POST' });
      toast(r.msg || r.err || '已处理', 6000);
      if (r.ok) { try { W.session = await api('/api/webscan/session', { method: 'POST', body: {} }); } catch {} await renderWebscan(el); }
    } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('.ws-login').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await api('/api/webscan/open', { method: 'POST', body: { platform: b.dataset.pf } });
      if (r.ok) toast('已打开专用浏览器：' + ((WS_PF[b.dataset.pf] || {}).cn || '') + ' 登录页。登录完关掉窗口，回来点「检测登录态」', 5200);
      else toast('打开失败：' + (r.msg || r.err || '未知原因'), 4000);
    } catch (e) { toast(e.message); }
  }));

  // 关键词与扫描选项
  const qInput = $b('wsQuery');
  let qt = null;
  qInput.addEventListener('input', () => {
    W.query = qInput.value;
    clearTimeout(qt);
    qt = setTimeout(() => {
      W.kws = wsExpand(W.query); W.kwsSel = W.kws.map(() => true);
      const box = $b('wsKws'); if (box) {
        box.innerHTML = W.kws.map((k, i) => `<button class="ws-kw on" data-kw="${i}">${esc(k)}</button>`).join('') || '<span class="ws-tip">输入一句话后这里会出现自动扩出来的几组搜索词，可以逐组点掉</span>';
        box.querySelectorAll('.ws-kw').forEach(b => b.addEventListener('click', () => {
          const i = Number(b.dataset.kw); W.kwsSel[i] = !W.kwsSel[i]; b.classList.toggle('on', W.kwsSel[i]);
        }));
      }
    }, 300);
  });
  el.querySelectorAll('#wsKws .ws-kw').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.kw); W.kwsSel[i] = !W.kwsSel[i]; b.classList.toggle('on', W.kwsSel[i]);
  }));
  el.querySelectorAll('[data-wp]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.wp; W.pfs[k] = !W.pfs[k]; b.classList.toggle('on', W.pfs[k]);
  }));
  $b('wsPace').addEventListener('change', () => { W.pace = $b('wsPace').value; });
  $b('wsMaxKw').addEventListener('change', () => { W.maxKw = Number($b('wsMaxKw').value) || 4; });
  $b('wsRun').addEventListener('click', () => wsStartScan(el));
  $b('wsStop').addEventListener('click', () => { const was = W.scanning; wsStopScan(); wsLog('已手动停止'); if (S.view === 'v8') wsRefreshScan(el); if (was) toast('已停止本轮扫描'); });

  // 线索筛选
  el.querySelectorAll('#wsStates button').forEach(b => b.addEventListener('click', () => { W.state = b.dataset.ws; renderWebscan(el); }));
  el.querySelectorAll('#wsPfs button').forEach(b => b.addEventListener('click', () => { W.pf = b.dataset.wpf; renderWebscan(el); }));
  $b('wsRunSel').addEventListener('change', () => { W.run = $b('wsRunSel').value; renderWebscan(el); });
  let qq = null;
  $b('wsQ').addEventListener('input', () => { clearTimeout(qq); qq = setTimeout(() => { W.q = $b('wsQ').value.trim(); renderWebscan(el); }, 350); });
  el.querySelectorAll('.lcard').forEach(c => c.addEventListener('click', () => { W.sel = c.dataset.id; renderWebscan(el); }));

  // 导入历史 / 导出 CSV
  $b('wsImportLegacy').addEventListener('click', async () => {
    try {
      toast('正在合并 1.0 / 2.0 历史线索…');
      const r = await api('/api/webscan/import-legacy', { method: 'POST' });
      toast(`合并完成：新增 ${r.added} 条，已有跳过 ${r.skipped} 条，共 ${r.total} 条线索 / ${r.runsTotal} 条检索记录`, 5000);
      await renderWebscan(el);
    } catch (e) { toast(e.message); }
  });
  $b('wsCsv').addEventListener('click', () => {
    const p = new URLSearchParams({ state: W.state, pf: W.pf, run: W.run, q: W.q });
    const a = document.createElement('a');
    a.href = '/api/webscan/export.csv?' + p.toString();
    a.download = '平台线索-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    toast('已开始导出 CSV');
  });

  // —— 平台数据源：添加 / 屏蔽 / 删除 / 恢复 ——
  const openPfModal = async (mode) => {
    W.pfModal = mode;
    await renderWebscan(el);
    if (mode === 'add') { const nm = $b('wsDsName'); if (nm) { nm.focus(); nm.scrollIntoView({ block: 'center' }); } }
  };
  const addPlatformPreset = async (key) => {
    const p = presetList.find(x => x.key === key); if (!p) return;
    try {
      const r = await api('/api/webscan/platforms', { method: 'POST', body: {
        cn: p.cn, searchUrl: p.searchUrl, loginUrl: p.loginUrl || '', hex: p.hex,
        cookieNames: p.cookieNames || [], preset: p.key, extractPreset: p.extractPreset || (p.key === 'boss' ? 'boss' : 'generic'),
      } });
      W.pfs[r.platform.id] = true;
      toast(`已添加平台「${r.platform.cn}」，登录 / 勾选 / 扫描里已经出现`, 3600);
      await renderWebscan(el);
    } catch (e) { toast(e.message, 3600); }
  };
  if ($b('wsAddPf')) $b('wsAddPf').addEventListener('click', () => openPfModal('add'));
  if ($b('wsCustomPf')) $b('wsCustomPf').addEventListener('click', () => openPfModal('add'));
  if ($b('wsManagePf')) $b('wsManagePf').addEventListener('click', () => openPfModal('manage'));
  if ($b('wsPfClose')) $b('wsPfClose').addEventListener('click', () => openPfModal(''));
  if ($b('wsPfMask')) $b('wsPfMask').addEventListener('click', (ev) => { if (ev.target === $b('wsPfMask')) openPfModal(''); });
  el.querySelectorAll('[data-wsaddpreset]').forEach(b => b.addEventListener('click', () => addPlatformPreset(b.dataset.wsaddpreset)));
  let dsPreset = '';
  const fillDs = (key) => {
    const p = presetList.find(x => x.key === key) || null;
    dsPreset = p ? p.key : '';
    if (!$b('wsDsName')) return;
    $b('wsDsName').value = p ? p.cn : '';
    $b('wsDsUrl').value = p ? p.searchUrl : '';
    $b('wsDsLogin').value = p ? (p.loginUrl || '') : '';
    $b('wsDsColor').value = p && /^#[0-9a-fA-F]{6}$/.test(p.hex || '') ? p.hex : '#18c8b8';
    $b('wsDsCookies').value = p ? (p.cookieNames || []).join(', ') : '';
    $b('wsDsTip').textContent = p ? (p.tip || '已按模板填好，可以直接保存或改搜索地址') : '自己填任意站点的搜索地址；地址里用 {kw} 代表关键词，不知道填什么就先选个模板看格式。';
  };
  el.querySelectorAll('[data-wsdpreset]').forEach(btn => btn.addEventListener('click', () => fillDs(btn.dataset.wsdpreset)));
  if ($b('wsDsReset')) $b('wsDsReset').addEventListener('click', () => { fillDs(''); const nm = $b('wsDsName'); if (nm) nm.focus(); });
  if ($b('wsDsSave')) $b('wsDsSave').addEventListener('click', async () => {
    const cn = $b('wsDsName').value.trim();
    const searchUrl = $b('wsDsUrl').value.trim();
    if (!cn) { toast('先填数据源名称'); return; }
    if (!searchUrl || !searchUrl.includes('{kw}')) { toast('搜索地址里要用 {kw} 当关键词占位符，比如 ?q={kw}', 3200); return; }
    try {
      const p = presetList.find(x => x.key === dsPreset) || null;
      const r = await api('/api/webscan/platforms', { method: 'POST', body: {
        cn, searchUrl, loginUrl: $b('wsDsLogin').value.trim(), hex: $b('wsDsColor').value.trim(),
        cookieNames: $b('wsDsCookies').value.split(/[\s,，]+/).map(x => x.trim()).filter(Boolean),
        preset: dsPreset, extractPreset: dsPreset === 'boss' ? 'boss' : ((p && p.extractPreset) || 'generic'),
      } });
      W.pfs[r.platform.id] = true;
      W.pfModal = '';
      toast(`已添加平台「${r.platform.cn}」，登录 / 勾选 / 扫描里已经出现`, 3600);
      await renderWebscan(el);
    } catch (e) { toast(e.message, 3600); }
  });
  const removePlatform = async (btn) => {
    const id = btn.dataset.delpf, cn = btn.dataset.pfcn || '', isBuiltin = btn.dataset.pfbuiltin === '1';
    try {
      const r = await api('/api/webscan/platforms/' + encodeURIComponent(id), { method: 'DELETE' });
      delete W.pfs[id]; if (W.pf === id) W.pf = '';
      toast(isBuiltin || r.hiddenBuiltin ? `已屏蔽内置平台「${cn}」，可在「管理 / 恢复平台」里恢复；已有线索保留` : `已删除平台「${cn}」，已有线索保留`, 3600);
      await renderWebscan(el);
    } catch (e) { toast(e.message, 3200); }
  };
  el.querySelectorAll('[data-delpf]').forEach(btn => btn.addEventListener('click', () => removePlatform(btn)));
  el.querySelectorAll('[data-restorepf]').forEach(btn => btn.addEventListener('click', async () => {
    try {
      await api('/api/webscan/platforms/restore', { method: 'POST', body: { id: btn.dataset.restorepf } });
      toast('已恢复内置平台');
      await renderWebscan(el);
    } catch (e) { toast(e.message, 3200); }
  }));

  // 详情区动作
  if (cur) {
    const openUrl = async (url) => { try { await api('/api/webscan/open-url', { method: 'POST', body: { url } }); } catch (e) { toast(e.message); } };
    if ($b('wsOpen')) $b('wsOpen').addEventListener('click', () => openUrl(cur.url));
    if ($b('wsSearchOpen')) $b('wsSearchOpen').addEventListener('click', () => openUrl(cur.searchUrl));
    $b('wsCopyAll').addEventListener('click', () => copyText((cur.scripts || []).map(s => `【${s.tag}】${s.text}`).join('\n\n'), '三套开场白'));
    el.querySelectorAll('.detail .scr .cp').forEach(b => b.addEventListener('click', () => { const s = (cur.scripts || [])[Number(b.dataset.cp)]; if (s) copyText(s.text, s.tag); }));
    el.querySelectorAll('[data-wst]').forEach(b => b.addEventListener('click', async () => {
      try { await api(`/api/webscan/leads/${encodeURIComponent(cur.id)}/state`, { method: 'POST', body: { state: b.dataset.wst } }); toast('状态已改成「' + WS_STATE[b.dataset.wst] + '」'); await renderWebscan(el); } catch (e) { toast(e.message); }
    }));
    $b('wsSaveNote').addEventListener('click', async () => {
      try {
        const note = $b('wsNote').value;
        await api(`/api/webscan/leads/${encodeURIComponent(cur.id)}/state`, { method: 'POST', body: { state: cur.state || 'new', note } });
        toast('备注已保存'); await renderWebscan(el);
      } catch (e) { toast(e.message); }
    });
  }
}

// ================= 全局动作 =================
const LR = {
  render: (v) => render(v),
  async sync(platform) {
    // 同步一开始就把总览雷达切到高速扫描，任务结束后 reRender 会按真实状态收回来
    if (S.radars.ov) { S.radars.ov.setMode('active'); S.radars.ov.burst(3); }
    const bd = document.querySelector('#ovRadarState');
    if (bd) { bd.className = 'badge b-ok'; bd.textContent = '同步扫描中'; }
    try {
      const r = await api('/api/sources/sync', { method: 'POST', body: { platform } });
      startTask(r.taskId, async () => { toast('同步完成'); await reRender(); });
    } catch (e) { toast(e.message); }
  },
  async mark(leadId, state) {
    try { await api(`/api/leads/${encodeURIComponent(leadId)}/state`, { method: 'POST', body: { state } }); toast('状态已更新'); await reRender(); } catch (e) { toast(e.message); }
  },
};
window.LR = LR;

// ---------------- 启动 ----------------
(async function boot() {
  initShell();
  try {
    const st = await api('/api/settings'); S.settings = st.settings; S.ai.limit = st.settings.llm.maxPerRun || 20;
    // 外观以服务端为准（清缓存/换浏览器不丢）；服务端没收过就沿用本地缓存并在启动时已套上
    const ap = st.settings.appearance;
    if (ap && ap.theme) {
      const th = LRTheme.normalizeThemeId(ap.theme), ac = LRTheme.isValidHex(ap.accent) ? ap.accent : '';
      LRTheme.apply(th, ac);
      try { localStorage.setItem(LRTheme.LS_KEY, JSON.stringify({ theme: th, accent: ac })); } catch {}
    } else {
      const now = LRTheme.current(); LRTheme.apply(now.themeId, now.accent); // 补上背景层
    }
    await refreshHeader();
    const hash = (location.hash || '').replace('#', '');
    const start = /^v[0-9]$/.test(hash) ? hash : 'v0';
    S.view = start;
    $$('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === start));
    $$('.view').forEach(sec => sec.classList.toggle('on', sec.id === start));
    await render(start);
  } catch (e) {
    document.querySelector('#scroll').innerHTML = `<div class="card pad">启动失败：${esc(e.message)}。<br>确认本地服务在跑（默认 http://127.0.0.1:47890）。</div>`;
  }
  // 顶部状态每 15 秒刷新；消息泵在停留时每 10 秒自动刷新一次
  setInterval(refreshHeader, 15000);
  setInterval(() => {
    if (S.view !== 'v2') return;
    const ae = document.activeElement;
    if (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) return;
    if (!$('#taskbar').hidden) return;
    renderPump(S.el.v2).catch(() => {});
  }, 10000);
})();