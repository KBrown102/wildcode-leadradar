// 流水线：同步导入 → 规则粗筛 → 启发式/LLM 判定 → 线索
import { coarseCheck, heuristicScore } from './scoring.mjs';
import { importDouyin } from './sources/douyin.mjs';
import { importWechat } from './sources/wechat.mjs';
import { llmScoreBatch } from './llm.mjs';

export function runCoarse(store) {
  let changed = 0, pass = 0;
  for (const m of store.messages) {
    const c = coarseCheck(m, store.settings);
    const prev = m.coarse;
    if (!prev || prev.pass !== c.pass || prev.reasons.join('|') !== c.reasons.join('|')) { m.coarse = c; store.markChanged(m); changed++; }
    if (m.coarse.pass) pass++;
    else if (m.ai) { m.ai = null; store.syncLeadFromMessage(m); } // 被规则拦下的旧判定清掉（未跟进的线索一并撤下）
  }
  store.flushMessages();
  store.saveLeads();
  return { changed, pass };
}

/** 启发式打分；候选里没有 ai 的才打分（已有结果的等 LLM 覆盖或重新算） */
export function runHeuristic(store, { force = false } = {}) {
  let scored = 0;
  const pending = [];
  for (const m of store.messages) {
    if (!m.coarse || !m.coarse.pass) continue;
    if (m.ai && !force && m.ai.engine !== 'heuristic') continue; // LLM 判过的保留
    if (!m.ai || force || m.ai.engine === 'heuristic') {
      const prev = m.ai;
      const next = heuristicScore(m, store.settings);
      if (!prev || prev.score !== next.score || prev.type !== next.type) { m.ai = next; store.markChanged(m); scored++; store.syncLeadFromMessage(m); }
    }
  }
  store.flushMessages();
  store.saveLeads();
  return { scored };
}

/** 把线索的 kind 按当前阈值重算（改阈值后调） */
export function reapplyThresholds(store) {
  const hard = store.settings.hardThreshold, soft = store.settings.softThreshold;
  for (const m of store.messages) {
    if (!m.ai) continue;
    const s = m.ai.score;
    m.ai.type = s >= hard ? 'hard' : (s >= soft ? 'soft' : 'noise');
  }
  // 线索同步：新加入的 / 撤下未跟进的
  for (const m of store.messages) if (m.ai) store.syncLeadFromMessage(m);
  store.saveLeads();
}

/** LLM 批量判定，返回 {scored, failed, errors} */
export async function runLlm(store, { limit = 20, log = () => {} } = {}) {
  const soft = store.settings.softThreshold;
  const seen = new Set();
  const pending = [];
  // 先挑启发式给过分、还没被 LLM 判过的；分数高的优先，其次时间新的
  const cands = store.messages
    .filter(m => m.coarse && m.coarse.pass && m.ai && m.ai.engine !== 'llm' && m.ai.score >= Math.max(0.2, soft - 0.1))
    .sort((a, b) => (b.ai.score - a.ai.score) || (b.ts - a.ts));
  for (const m of cands) { if (pending.length >= limit) break; if (seen.has(m.id)) continue; seen.add(m.id); pending.push(m); }

  let scored = 0, failed = 0; const errors = [];
  const batchSize = 8;
  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize);
    log(`AI 判定第 ${Math.floor(i / batchSize) + 1} 批（${batch.length} 条）…`);
    try {
      const { results } = await llmScoreBatch(store.settings, batch.map(m => ({ id: m.id, room: m.roomName, sender: m.senderName, text: m.text })));
      for (const m of batch) {
        const r = results.get(m.id);
        if (!r) { failed++; continue; }
        m.ai = { ...r, at: Date.now() };
        store.markChanged(m);
        store.syncLeadFromMessage(m);
        scored++;
      }
    } catch (e) {
      failed += batch.length;
      errors.push(e.message || String(e));
      log('这一批失败：' + (e.message || e));
      if (errors.length >= 2) break; // 连续失败就不硬刷了
    }
  }
  store.flushMessages(); store.saveLeads();
  return { scored, failed, errors, requested: pending.length };
}

/**
 * 一次完整同步（可指定来源）
 */
export async function syncAll(store, { platforms = ['douyin', 'wechat'], log = () => {} } = {}) {
  const result = { imported: { douyin: 0, wechat: 0 }, errors: [] };
  for (const p of platforms) {
    try {
      if (p === 'douyin') { const r = importDouyin(store); result.imported.douyin = r.added; log(`抖音群：扫描最近 ${store.settings.scanDays} 天 ${r.scanned} 条，新增 ${r.added} 条`); }
      else if (p === 'wechat') { const r = await importWechat(store); result.imported.wechat = r.added; result.wechat = r; log(`微信群：扫描 ${r.scanned} 条，新增 ${r.added} 条（共 ${r.rooms} 个群，监听 ${r.monitored} 个）` + (r.errors && r.errors.length ? '；有 ' + r.errors.length + ' 个群报错：' + r.errors[0] : '')); }
    } catch (e) { result.errors.push(p + '：' + e.message); log(p + ' 同步失败：' + e.message); }
  }
  const coarse = runCoarse(store);
  log(`规则粗筛：候选中 ${coarse.pass} 条，本轮有变化 ${coarse.changed} 条`);
  const heur = runHeuristic(store);
  log(`启发式打分：${heur.scored} 条`);
  store.saveSources();
  store.flushMessages(); store.saveLeads();
  return { ...result, coarse, heur };
}

/** 单条注入（测试/手动录入），立即跑粗筛和启发式 */
export function injectMessage(store, { roomName, senderName, text }) {
  const id = 'manual:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const m = { id, p: 'manual', room: 'manual', roomName: roomName || '手动录入', sender: 'manual', senderName: senderName || '测试发言', ts: Date.now(), text: String(text || '').slice(0, 1000), t: 'text' };
  store.addMessage(m);
  m.coarse = coarseCheck(m, store.settings);
  if (m.coarse.pass) { m.ai = heuristicScore(m, store.settings); store.syncLeadFromMessage(m); }
  store.flushMessages(); store.saveLeads();
  return m;
}

/** 生成某天的简报 */
export function buildReport(store, dateStr) {
  const day = dateStr || new Date().toISOString().slice(0, 10);
  const d0 = new Date(day + 'T00:00:00').getTime();
  const d1 = d0 + 86400000;
  const ws = store.stats();
  const leads = store.leadsDoc.leads.slice().sort((a, b) => (b.score - a.score) || (b.ts - a.ts));
  const hard = leads.filter(l => l.kind === 'hard' && l.state !== 'lost');
  const soft = leads.filter(l => l.kind === 'soft' && l.state !== 'lost');
  const top = hard.slice(0, 3).map(l => ({ id: l.id, score: l.score, room: l.room, sender: l.sender, summary: l.summary || l.text.slice(0, 50), opener: l.opener }));
  const newLeads = leads.filter(l => l.createdAt >= d0 && l.createdAt < d1).length;
  const now = Date.now();
  const stale = store.leadsDoc.leads.filter(l => l.state === 'contacted' && now - l.updatedAt > 48 * 3600 * 1000);
  const pendingMany = store.leadsDoc.leads.filter(l => l.state === 'new').length;
  const md = day.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${Number(m)}月${Number(d)}日`);
  const lines = [];
  lines.push(`📡 WildCode 获客雷达 · ${md} 简报`);
  lines.push(`扫描群消息 ${ws.raw} 条（今日 ${ws.todayRaw}），粗筛候选 ${ws.candidate} 条，硬需求 ${ws.hard} 条 / 软信号 ${ws.soft} 条，新增线索 ${newLeads} 条`);
  lines.push('');
  lines.push('🔥 先聊这 ' + top.length + ' 条高意向');
  if (!top.length) lines.push('（今天没有硬需求线索；软信号里有 ' + soft.length + ' 条可以先养着）');
  top.forEach((t, i) => {
    lines.push(`${i + 1}. [${t.score.toFixed(2)}] ${t.summary}`);
    if (t.opener) lines.push(`   → 开场白：${t.opener}`);
  });
  lines.push('');
  lines.push(`🧭 收件箱：硬需求 ${hard.length} 条，软信号 ${soft.length} 条；还没私聊的 ${pendingMany} 条`);
  lines.push(`⏰ 48 小时没回的：${stale.length} 条${stale.length ? '（' + stale.map(s => s.id + ' ' + s.sender).join('、') + '）' : ''}`);
  lines.push('→ 打开工作台「线索收件箱」处理');
  const liveStats = { ...ws, hardLive: hard.length, softLive: soft.length, following: ws.states.contacted || 0 };
  const sig = JSON.stringify([ws.raw, ws.candidate, liveStats.hardLive, liveStats.softLive, ws.leads, ws.states.new || 0, liveStats.following, stale.length, top.map(t => t.id + ':' + t.score)]);
  return { date: day, generatedAt: now, sig, stats: { ...liveStats, newLeads, stale: stale.length }, top, text: lines.join('\n') };
}

/** 报告和当前数据对不上就重算（总览、日报页共用） */
export function ensureReport(store, dateStr) {
  const day = dateStr || new Date().toISOString().slice(0, 10);
  const fresh = buildReport(store, day);
  const old = store.reports[day];
  if (!old || old.sig !== fresh.sig) { store.reports[day] = fresh; store.saveReports(); return fresh; }
  return old;
}