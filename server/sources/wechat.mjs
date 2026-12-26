// 微信群数据源：两种本机后端，自动探测
//  1) WeFlow（推荐，微信 4.0+）：WeFlow 设置 → API 服务 → 启动服务，默认 http://127.0.0.1:5031
//     鉴权：Authorization: Bearer <访问令牌>（令牌在 WeFlow 的 API 服务页复制，填到工作台设置里）
//     接口：GET /api/v1/health（免鉴权）→ GET /api/v1/sessions → GET /api/v1/messages?talker=&limit=&offset=&start=&end=
//  2) chatlog（旧版，官方 2025-10 已停止分发）：默认 http://127.0.0.1:5030，只需本机已有服务
// 两个后端都没有时，这条源显示「未连接」，不影响其他源。

const TRIM = (b) => String(b || '').replace(/\/+$/, '');

export function weflowBase(settings) {
  return TRIM((settings.wechat && settings.wechat.weflowUrl) || 'http://127.0.0.1:5031');
}
function chatlogBase(settings) {
  return TRIM((settings.wechat && settings.wechat.baseUrl) || 'http://127.0.0.1:5030');
}
function tokenOf(settings) {
  return String((settings.wechat && settings.wechat.token) || '').trim();
}

async function rawGet(url, { token = '', timeoutMs = 4000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(url, { headers, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 非 JSON 留给调用方报错 */ }
    return { ok: res.ok, status: res.status, json, text };
  } finally { clearTimeout(timer); }
}

function pickArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['sessions', 'messages', 'data', 'items', 'list', 'rows', 'chatrooms', 'result', 'records']) if (Array.isArray(v[k])) return v[k];
    for (const k of Object.keys(v)) if (Array.isArray(v[k])) return v[k];
  }
  return [];
}
const firstOf = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return ''; };

function weflowErrorHint(status, json, text) {
  const msg = (json && (json.message || json.error || json.msg)) || String(text || '').slice(0, 120);
  if (status === 401 || status === 403) return 'WeFlow 需要访问令牌：在 WeFlow 里打开「设置 → API 服务」，复制访问令牌，填到「环境与工具 → 微信群（WeFlow）」的令牌框里再点检测';
  if (status === 503) return 'WeFlow 账号还没就绪：在 WeFlow 首次设置里完成「连接微信」（自动获取图片密钥），等它进入主界面后再检测';
  if (status === 404) return 'WeFlow 的 API 路径不认识（版本不一致？' + msg + '）';
  return `WeFlow 返回 ${status}：${msg}`;
}

// 探测 WeFlow：health 免鉴权；通了再带令牌取会话
async function probeWeFlow(settings) {
  const base = weflowBase(settings);
  const out = { id: 'wechat', name: '微信群（WeFlow）', platform: 'wechat', backend: 'weflow', baseUrl: base, reachable: false, ready: false, rooms: 0, chatrooms: [], error: '', tokenConfigured: !!tokenOf(settings) };
  // health 可能因版本不同路径不同，两个都试
  let h = null, hErr = '';
  for (const p of ['/api/v1/health', '/health']) {
    try { const r = await rawGet(base + p, { timeoutMs: 1500 }); if (r.ok || r.status === 401 || r.status === 503) { h = r; break; } hErr = 'HTTP ' + r.status; } catch (e) { hErr = e.name === 'AbortError' ? '连接超时' : ('连不上 ' + base + '（WeFlow 没启动，或还没在「设置 → API 服务」里点启动服务）'); }
  }
  if (!h) { out.error = hErr || '连不上'; return out; }
  out.reachable = true;
  // 取会话列表（群清单）
  try {
    const r = await rawGet(base + '/api/v1/sessions?limit=1000', { token: tokenOf(settings), timeoutMs: 8000 });
    if (!r.ok) { out.error = weflowErrorHint(r.status, r.json, r.text); return out; }
    const arr = pickArray(r.json);
    const groups = arr.filter(s => {
      const type = s.sessionType || s.session_type;
      const numType = s.type ?? s.chatType;
      const uname = String(firstOf(s, ['username', 'userName', 'talker', 'id', 'sessionId', 'strUsrName']) || '');
      return type === 'group' || numType === 1 || numType === '1' || /@chatroom$/i.test(uname);
    });
    out.ready = true;
    out.rooms = groups.length;
    out.chatrooms = groups.slice(0, 2000).map(s => ({
      id: String(firstOf(s, ['username', 'userName', 'talker', 'id', 'sessionId', 'strUsrName'])),
      name: String(firstOf(s, ['displayName', 'nickname', 'name', 'remark', 'chatroomName', 'title']) || '未命名群'),
      last: Number(firstOf(s, ['lastTimestamp', 'lastTime', 'timestamp', 'updateTime']) || 0) * (String(firstOf(s, ['lastTimestamp', 'lastTime', 'timestamp', 'updateTime']) || '').length <= 10 ? 1000 : 1),
      count: Number(firstOf(s, ['messageCount', 'msgCount', 'count']) || 0),
    })).filter(c => c.id);
    if (out.chatrooms.length !== groups.length && out.chatrooms.length === 0) out.error = '会话列表返回了数据，但没认出群字段（WeFlow 版本差异，请把 /api/v1/sessions 的返回发给开发者）';
  } catch (e) { out.error = e.name === 'AbortError' ? '读取会话超时' : e.message; }
  return out;
}

async function probeChatlog(settings) {
  const b = chatlogBase(settings);
  const out = { id: 'wechat', name: '微信群（chatlog）', platform: 'wechat', backend: 'chatlog', baseUrl: b, reachable: false, ready: false, rooms: 0, chatrooms: [], error: '', tokenConfigured: !!tokenOf(settings) };
  try {
    const r = await rawGet(b + '/api/v1/chatroom', { token: tokenOf(settings), timeoutMs: 3000 });
    if (!r.ok) { out.error = `chatlog 返回 ${r.status}`; return out; }
    const arr = pickArray(r.json);
    out.reachable = true; out.ready = true; out.rooms = arr.length;
    out.chatrooms = arr.slice(0, 1000).map(x => ({
      id: String(firstOf(x, ['id', 'chatroomname', 'chatroom_name', 'chatroomName', 'talker', 'name'])),
      name: String(firstOf(x, ['name', 'nickname', 'remark', 'displayName', 'chatroomname']) || '未命名群'),
    })).filter(x => x.id);
  } catch (e) {
    out.error = e.name === 'AbortError' ? '连接超时（chatlog 服务没开？）' : e.message;
  }
  return out;
}

export async function wechatStatus(settings) {
  const mode = String((settings.wechat && settings.wechat.mode) || 'auto');
  const wf = await probeWeFlow(settings);
  if (wf.reachable || mode === 'weflow') return wf;
  const cl = await probeChatlog(settings);
  if (cl.reachable || mode === 'chatlog') return cl;
  // 两个都没起来：优先把 WeFlow 的提示带出去
  return { ...wf, error: wf.error, chatlogError: cl.error };
}

function fmtDate(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function toMs(raw) {
  if (raw == null || raw === '') return NaN;
  if (typeof raw === 'number') return raw < 1e12 ? raw * 1000 : raw;
  const n = Number(raw);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  return Date.parse(raw);
}

async function importWeFlow(store, st) {
  const base = st.baseUrl, token = tokenOf(store.settings);
  const prev = store.sources.wechat.rooms || {};
  const re = new RegExp(store.settings.roomKeyword || 'AI|开发', 'i');
  const since = Date.now() - (store.settings.scanDays || 14) * 86400000;
  const sinceDay = fmtDate(since);
  const endDay = fmtDate(Date.now());
  const LIMIT = 500;
  let scanned = 0, added = 0, skippedNonText = 0; const errors = [];

  for (const r of st.chatrooms) {
    const old = prev[r.id];
    // 新群：按关键词规则自动判断；老群：沿用用户开关
    const monitored = old ? !!old.monitored : re.test(r.name);
    let roomAdded = 0;
    if (monitored) {
      let offset = 0, hasMore = true;
      for (let page = 0; page < 40 && hasMore; page++) {
        const qs = new URLSearchParams({ talker: r.id, limit: String(LIMIT), offset: String(offset), start: sinceDay, end: endDay });
        let r2;
        try { r2 = await rawGet(`${base}/api/v1/messages?${qs}`, { token, timeoutMs: 20000 }); } catch (e) { errors.push(r.name + '：' + (e.name === 'AbortError' ? '超时' : e.message)); break; }
        if (!r2.ok) { errors.push(r.name + '：' + weflowErrorHint(r2.status, r2.json, r2.text)); break; }
        const items = pickArray(r2.json);
        if (!items.length) break;
        for (const it of items) {
          scanned++;
          const ts = toMs(firstOf(it, ['createTime', 'create_time', 'timestamp', 'time', 'msgTime']));
          if (!Number.isFinite(ts) || ts < since) continue;
          const baseType = Number(firstOf(it, ['baseType', 'base_type', 'msgType', 'type']) || NaN);
          const localType = Number(firstOf(it, ['localType', 'local_type']) || 0);
          const bt = Number.isFinite(baseType) ? baseType : (localType ? (localType % 4294967296) : 1);
          // 只要文本消息（baseType 1）；图片/语音/卡片等在整条消息记录里不需要
          if (bt !== 1) { skippedNonText++; continue; }
          const text = String(firstOf(it, ['content', 'parsedContent', 'rawContent', 'text']) || '').trim();
          if (!text) continue;
          const isSend = Number(firstOf(it, ['isSend', 'is_send']) || 0);
          const sender = String(firstOf(it, ['senderUsername', 'sender', 'senderWxid', 'fromUser']) || (isSend ? 'self' : ''));
          const name = String(firstOf(it, ['senderName', 'senderNickname', 'nickname', 'displayName']) || sender || '群成员');
          const seq = String(firstOf(it, ['localId', 'local_id', 'serverId', 'server_id', 'msgId', 'id', 'seqId']) || (ts + ':' + sender + ':' + text.slice(0, 16)));
          const mid = `wx:${r.id}:${seq}`;
          if (store.hasMessage(mid)) continue;
          const m = { id: mid, p: 'wechat', room: r.id, roomName: r.name, sender, senderName: name.slice(0, 40), ts, text: text.slice(0, 1000), t: 'text' };
          if (store.addMessage(m)) { added++; roomAdded++; }
        }
        const more = r2.json && (r2.json.hasMore ?? r2.json.has_more);
        hasMore = more === true || (more === undefined && items.length >= LIMIT);
        offset += items.length;
      }
    }
    prev[r.id] = { roomId: r.id, name: r.name, monitored, count: (old && old.count || 0) + roomAdded, last: roomAdded ? Date.now() : (old && old.last) || 0, backend: 'weflow' };
    // 拉取过程中可能出现新群/改名：每次循环后及时把列表落下来，已处理的群不被覆盖
    store.sources.wechat.rooms = prev;
  }
  store.sources.wechat.rooms = prev;
  store.sources.wechat.lastSyncAt = Date.now();
  store.sources.wechat.backend = 'weflow';
  store.saveSources();
  return { scanned, added, rooms: st.chatrooms.length, monitored: Object.values(prev).filter(x => x.monitored).length, skippedNonText, errors: errors.slice(0, 5) };
}

async function importChatlog(store, st) {
  const base = st.baseUrl, token = tokenOf(store.settings);
  const rooms = st.chatrooms || [];
  const prev = store.sources.wechat.rooms || {};
  const re = new RegExp(store.settings.roomKeyword || 'AI|开发', 'i');
  const since = Date.now() - (store.settings.scanDays || 14) * 86400000;
  let scanned = 0, added = 0;
  for (const r of rooms) {
    const old = prev[r.id];
    const monitored = old ? !!old.monitored : re.test(r.name);
    let roomAdded = 0;
    if (monitored && r.id) {
      let offset = 0;
      for (let page = 0; page < 20; page++) {
        const url = `${base}/api/v1/chatlog?time=${fmtDate(since)}~${fmtDate(Date.now())}&talker=${encodeURIComponent(r.id)}&format=json&limit=500&offset=${offset}`;
        let r2;
        try { r2 = await rawGet(url, { token, timeoutMs: 15000 }); } catch { break; }
        if (!r2.ok) break;
        const items = pickArray(r2.json);
        if (!items.length) break;
        for (const it of items) {
          scanned++;
          const ts = toMs(firstOf(it, ['time', 'timestamp', 'ts', 'createTime', 'CreateTime']));
          if (!Number.isFinite(ts) || ts < since) continue;
          const sender = String(firstOf(it, ['sender', 'senderName', 'from', 'fromUser', 'talker']) || '');
          const name = String(firstOf(it, ['nickname', 'senderName', 'displayName', 'fromName']) || sender);
          const text = String(firstOf(it, ['content', 'text', 'msg', 'message', 'contentText']) || '');
          const msgType = String(firstOf(it, ['type', 'msgType', 'localType']) || 'text');
          const seq = String(firstOf(it, ['seq', 'id', 'localId']) || (ts + ':' + sender + ':' + text.slice(0, 16)));
          const mid = `wx:${r.id}:${seq}`;
          if (store.hasMessage(mid)) continue;
          const m = { id: mid, p: 'wechat', room: r.id, roomName: r.name, sender, senderName: name.slice(0, 40), ts, text: text.slice(0, 1000), t: (/text|1/i.test(msgType) ? 'text' : 'other') };
          if (store.addMessage(m)) { added++; roomAdded++; }
        }
        if (items.length < 500) break;
        offset += items.length;
      }
    }
    prev[r.id] = { roomId: r.id, name: r.name, monitored, count: (old && old.count || 0) + roomAdded, last: roomAdded ? Date.now() : (old && old.last) || 0, backend: 'chatlog' };
  }
  store.sources.wechat.rooms = prev;
  store.sources.wechat.lastSyncAt = Date.now();
  store.sources.wechat.backend = 'chatlog';
  store.saveSources();
  return { scanned, added, rooms: rooms.length, monitored: Object.values(prev).filter(x => x.monitored).length };
}

/** 从当前可用的后端拉最近 scanDays 天的群消息 */
export async function importWechat(store) {
  const st = await wechatStatus(store.settings);
  if (!st.reachable) {
    throw new Error('连不上微信群后端（WeFlow ' + weflowBase(store.settings) + '）。' + (st.error || '') + (st.tokenConfigured ? '' : '（还没填访问令牌）'));
  }
  if (!st.ready) throw new Error(st.error || '微信群后端还没就绪');
  return st.backend === 'weflow' ? importWeFlow(store, st) : importChatlog(store, st);
}