// WildCode 获客雷达 · 数据层
// 所有运行数据落在 data/ 目录：settings.json / sources.json / leads.json / reports.json / messages.jsonl
import fs from 'node:fs';
import path from 'node:path';

export function defaultSettings() {
  return {
    scanDays: 30,            // 首次/每次同步只取最近 N 天的消息
    hardThreshold: 0.6,      // ≥0.6 判为硬需求
    softThreshold: 0.3,      // 0.3–0.6 判为软信号，<0.3 噪声
    autoSync: true,
    syncIntervalMin: 5,
    autoAi: true,            // 同步后自动跑一次 AI 识别
    llm: {
      enabled: false,
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiKey: '',
      maxPerRun: 20,
      timeoutSec: 45,
    },
    reportHour: 9,
    roomKeyword: 'AI|coding|code|编程|开发|游戏|技术|vibe|skill|agent|智能|模型|python|unity|程序员|前端|后端|算法|提示词|接单|外包|独立游戏|制作人|ue5|unreal|blender',
    wechat: { mode: 'auto', weflowUrl: 'http://127.0.0.1:5031', baseUrl: 'http://127.0.0.1:5030', token: '' },
    // 界面外观：主题 id（rock/sea/pine/sand/paper）+ 自定义强调色（空 = 跟随主题）
    appearance: { theme: 'rock', accent: '' },
  };
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return structuredClone(fallback);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    // 文件损坏时留个备份，不让整个工作台起不来
    try { fs.copyFileSync(file, file + '.broken-' + Date.now()); } catch {}
    return structuredClone(fallback);
  }
}
function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function mergeDeep(dst, src) {
  for (const k of Object.keys(src || {})) {
    if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) {
      mergeDeep(dst[k], src[k]);
    } else if (dst[k] === undefined) {
      dst[k] = src[k];
    }
  }
  return dst;
}

export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });

    const s = readJson(path.join(dataDir, 'settings.json'), defaultSettings());
    // 已保存的值优先，settings.json 里没写的键用默认值补齐
    const merged = mergeDeep(s && typeof s === 'object' && !Array.isArray(s) ? s : {}, defaultSettings());
    this.settings = merged;
    // 旧版本存过的界面模式字段已废弃，读到时顺手清掉
    if (this.settings.appearance) delete this.settings.appearance.uiMode;

    this.sources = readJson(path.join(dataDir, 'sources.json'), {});
    if (!this.sources.douyin) this.sources.douyin = { watermarkSent: 0, watermarkId: '', lastSyncAt: null, rooms: {} };
    if (!this.sources.wechat) this.sources.wechat = { lastSyncAt: null, rooms: {} };

    this.leadsDoc = readJson(path.join(dataDir, 'leads.json'), { seq: 0, leads: [] });
    if (!Array.isArray(this.leadsDoc.leads)) this.leadsDoc = { seq: 0, leads: [] };
    this.reports = readJson(path.join(dataDir, 'reports.json'), {});

    this.messages = [];
    this.msgIndex = new Map();
    this._msgFile = path.join(dataDir, 'messages.jsonl');
    this._loadMessages();
    this._dirtyMsg = new Set();   // 新增消息 id
    this._changedMsg = new Set(); // 分析结果有变的消息 id
  }

  _loadMessages() {
    if (!fs.existsSync(this._msgFile)) return;
    const raw = fs.readFileSync(this._msgFile, 'utf8');
    let n = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const m = JSON.parse(line);
        this.messages.push(m); this.msgIndex.set(m.id, m); n++;
      } catch {}
    }
    this.messages.sort((a, b) => b.ts - a.ts); // 新的在前，界面直接按顺序取
    if (n > 0 && process.env.LR_DEBUG) console.log('[store] loaded messages', n);
  }

  saveSettings() { writeJson(path.join(this.dataDir, 'settings.json'), this.settings); }
  saveSources() { writeJson(path.join(this.dataDir, 'sources.json'), this.sources); }
  saveLeads() { writeJson(path.join(this.dataDir, 'leads.json'), this.leadsDoc); }
  saveReports() { writeJson(path.join(this.dataDir, 'reports.json'), this.reports); }

  hasMessage(id) { return this.msgIndex.has(id); }

  addMessage(m) {
    if (this.msgIndex.has(m.id)) return false;
    this.messages.push(m);
    this.msgIndex.set(m.id, m);
    this._dirtyMsg.add(m.id);
    return true;
  }

  markChanged(m) {
    if (this._dirtyMsg.has(m.id)) return;
    this._changedMsg.add(m.id);
  }

  // 把新增/改动过的消息落盘：追加新行，改动的重写整份（量小时可接受）
  flushMessages() {
    if (this._dirtyMsg.size === 0 && this._changedMsg.size === 0) return;
    if (this._changedMsg.size === 0) {
      const lines = [];
      for (const id of this._dirtyMsg) lines.push(JSON.stringify(this.msgIndex.get(id)));
      fs.appendFileSync(this._msgFile, lines.join('\n') + '\n', 'utf8');
    } else {
      // 先追加新行，再整体重写（保证改动也落盘）
      const tmp = this._msgFile + '.tmp';
      const lines = this.messages.map(m => JSON.stringify(m));
      fs.writeFileSync(tmp, lines.join('\n') + '\n', 'utf8');
      fs.renameSync(tmp, this._msgFile);
    }
    this._dirtyMsg.clear();
    this._changedMsg.clear();
    this.messages.sort((a, b) => b.ts - a.ts);
  }

  // ---------- 线索 ----------
  newLeadId() {
    this.leadsDoc.seq = (this.leadsDoc.seq || 0) + 1;
    return 'L-' + String(this.leadsDoc.seq).padStart(4, '0');
  }
  findLeadByMsg(msgId) { return this.leadsDoc.leads.find(l => l.msgId === msgId); }
  getLead(id) { return this.leadsDoc.leads.find(l => l.id === id); }

  // 按消息的 AI 判定结果，新建或更新线索
  syncLeadFromMessage(m) {
    const ai = m.ai;
    const soft = this.settings.softThreshold;
    if (!ai || ai.score < soft || ai.type === 'noise') {
      // 没有判定 / 不达线：原先建过线索且还没人动过的就撤掉；已经跟进过的保留
      const old = this.findLeadByMsg(m.id);
      if (old && old.state === 'new') {
        this.leadsDoc.leads = this.leadsDoc.leads.filter(l => l.id !== old.id);
      }
      return null;
    }
    let lead = this.findLeadByMsg(m.id);
    const now = Date.now();
    if (!lead) {
      lead = {
        id: this.newLeadId(), msgId: m.id,
        platform: m.p, roomId: m.room, room: m.roomName || '',
        senderId: m.sender || '', sender: m.senderName || '群友',
        ts: m.ts, text: m.text,
        score: ai.score, kind: ai.type,
        summary: ai.summary || '', fields: ai.fields || {}, opener: ai.opener || '',
        engine: ai.engine || 'heuristic',
        state: 'new', notes: [], history: [{ ts: now, from: 'new', to: 'new', note: '进收件箱' }],
        createdAt: now, updatedAt: now,
      };
      this.leadsDoc.leads.push(lead);
    } else {
      lead.score = ai.score; lead.kind = ai.type;
      lead.summary = ai.summary || lead.summary;
      lead.fields = ai.fields || lead.fields;
      lead.opener = ai.opener || lead.opener;
      lead.engine = ai.engine || lead.engine;
      lead.updatedAt = now;
    }
    return lead;
  }

  setLeadState(id, to, note) {
    const lead = this.getLead(id);
    if (!lead) return null;
    const from = lead.state;
    lead.state = to;
    lead.updatedAt = Date.now();
    lead.history.push({ ts: lead.updatedAt, from, to, note: note || '' });
    if (note) lead.notes.push({ ts: lead.updatedAt, text: note, kind: 'system' });
    this.saveLeads();
    return lead;
  }
  addLeadNote(id, text) {
    const lead = this.getLead(id);
    if (!lead) return null;
    lead.notes.push({ ts: Date.now(), text, kind: 'manual' });
    lead.updatedAt = Date.now();
    this.saveLeads();
    return lead;
  }

  // ---------- 统计 ----------
  stats() {
    const soft = this.settings.softThreshold, hard = this.settings.hardThreshold;
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const t0 = dayStart.getTime();
    let raw = this.messages.length, candidate = 0, noise = 0, unscored = 0;
    let hardN = 0, softN = 0, todayRaw = 0, todayHard = 0, todaySoft = 0;
    for (const m of this.messages) {
      if (m.ts >= t0) todayRaw++;
      if (!m.coarse) { unscored++; continue; }
      if (!m.coarse.pass) { noise++; continue; }
      candidate++;
      if (m.ai) {
        if (m.ai.score >= hard) { hardN++; if (m.ts >= t0) todayHard++; }
        else if (m.ai.score >= soft) { softN++; if (m.ts >= t0) todaySoft++; }
      }
    }
    const states = { new: 0, contacted: 0, replied: 0, quoted: 0, won: 0, hold: 0, lost: 0 };
    for (const l of this.leadsDoc.leads) states[l.state] = (states[l.state] || 0) + 1;
    const rooms = this.sources.douyin.rooms || {};
    const monitoredRooms = Object.values(rooms).filter(r => r.monitored).length;
    return {
      raw, candidate, noise, unscored, hard: hardN, soft: softN, todayRaw, todayHard, todaySoft,
      leads: this.leadsDoc.leads.length, states,
      monitoredRooms, totalRooms: Object.keys(rooms).length,
      lastSyncAt: this.sources.douyin.lastSyncAt || null,
    };
  }

  // 图表用的聚合数据：近 N 天消息/候选、来源构成、候选得分分布（0–0.2 到 0.8–1 五档）
  chartData(days = 14) {
    const MS = 86400000;
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const t0 = dayStart.getTime() - (days - 1) * MS;
    const keyOf = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const daily = [], idx = new Map();
    for (let i = 0; i < days; i++) {
      const d = new Date(t0 + i * MS);
      const o = { key: keyOf(d.getTime()), label: `${d.getMonth() + 1}/${d.getDate()}`, raw: 0, cand: 0 };
      daily.push(o); idx.set(o.key, o);
    }
    const sources = {};
    const buckets = [0, 0, 0, 0, 0];
    let scored = 0;
    for (const m of this.messages) {
      if (m.ts >= t0) {
        const o = idx.get(keyOf(m.ts));
        if (o) { o.raw++; if (m.coarse && m.coarse.pass) o.cand++; }
      }
      if (m.p) sources[m.p] = (sources[m.p] || 0) + 1;
      if (m.coarse && m.coarse.pass && m.ai && Number.isFinite(m.ai.score)) {
        scored++;
        buckets[Math.min(4, Math.max(0, Math.floor(m.ai.score / 0.2)))]++;
      }
    }
    return { daily, sources, buckets, scored };
  }
}

export { readJson, writeJson };