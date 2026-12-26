// QQ 群数据源：本机库只探测（加密未适配）；可用路径 = 导入 QQ 客户端导出的聊天记录 txt
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CANDIDATES = [
  'D:\\Program Files\\Tencent\\QQ Files\\Tencent Files',
  'C:\\Program Files\\Tencent\\QQ Files\\Tencent Files',
  path.join(process.env.USERPROFILE || '', 'Documents', 'Tencent Files'),
];

export function qqStatus() {
  const dbs = [];
  for (const root of CANDIDATES) {
    if (!fs.existsSync(root)) continue;
    let users = [];
    try { users = fs.readdirSync(root); } catch { continue; }
    for (const u of users) {
      const db = path.join(root, u, 'nt_qq', 'nt_db', 'nt_msg.db');
      if (fs.existsSync(db)) {
        const s = fs.statSync(db);
        dbs.push({ path: db, sizeMB: Math.round(s.size / 1048576 * 10) / 10, mtime: s.mtimeMs, account: u });
      }
    }
  }
  return {
    id: 'qq', name: 'QQ 群（本机 nt_msg.db）', platform: 'qq',
    detected: dbs.length > 0, dbs,
    adapter: 'pending',
    note: dbs.length
      ? '检测到 QQ NT 本地库（nt_msg.db），库是加密的：QQ 官方没开读取接口，社区抠密钥的做法要注入登录进程、有封号风险，工作台不做。可走的路是在 QQ 里导出群聊天记录 txt 再导入'
      : '未检测到 QQ NT 本地群消息库；可走的路是在 QQ 里导出群聊天记录 txt 再导入',
  };
}

// QQ 导出的聊天记录 txt：每条消息以「2026-12-25 21:03:11 昵称(123456)」开头，正文占后面若干行
const HEAD_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(.+?)\s*$/;
const NON_TEXT = /^\[(图片|表情|动画表情|语音|视频|文件|闪照|红包|转账|位置|链接|分享|小程序|聊天记录|戳一戳|拍一拍|撤回了一条消息)[^\]]*\]$/;

export function importQQText(store, { roomName, text }) {
  const room = String(roomName || '').trim().slice(0, 60) || 'QQ群';
  const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!src.trim()) throw new Error('内容是空的：先把 QQ 导出的 txt 文件选进来，或把内容粘贴到文本框');
  const lines = src.split('\n');
  const msgs = [];
  let cur = null, scanned = 0;
  const flush = () => {
    if (!cur) return;
    const done = cur;
    cur = null;
    const body = done.body.join('\n').trim();
    if (!body) return;
    if (NON_TEXT.test(body)) return;
    msgs.push({ ts: done.ts, name: done.name, qq: done.qq, text: body });
  };
  for (const line of lines) {
    const m = HEAD_RE.exec(line);
    if (m) {
      flush();
      const [, y, mo, d, h, mi, s, who] = m;
      const ts = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s || 0)).getTime();
      const w = who.match(/^(.+?)\s*[<(（\[]([^)）\]]+)[>)\]）]\s*$/);
      const name = (w ? w[1] : who).trim();
      const qq = w ? w[2].trim() : '';
      if (!Number.isFinite(ts)) { cur = null; continue; }
      scanned++;
      cur = { ts, name, qq, body: [] };
    } else if (cur) {
      if (/^[=\-_*]{6,}$/.test(line.trim())) continue;
      cur.body.push(line);
    }
  }
  flush();
  const since = Date.now() - (store.settings.scanDays || 30) * 86400000;
  let added = 0, outOfRange = 0;
  for (const x of msgs) {
    if (x.ts < since) { outOfRange++; continue; }
    const h = crypto.createHash('md5').update(x.name + '|' + x.text).digest('hex').slice(0, 10);
    const id = `qq:${room}:${x.ts}:${h}`;
    if (store.hasMessage(id)) continue;
    const msg = { id, p: 'qq', room, roomName: room, sender: x.qq || x.name, senderName: x.name.slice(0, 40), ts: x.ts, text: x.text.slice(0, 1000), t: 'text' };
    if (store.addMessage(msg)) added++;
  }
  const old = store.sources.qq && store.sources.qq.rooms && store.sources.qq.rooms[room];
  store.sources.qq = store.sources.qq || { rooms: {} };
  store.sources.qq.rooms = store.sources.qq.rooms || {};
  store.sources.qq.rooms[room] = { roomId: room, name: room, monitored: true, count: ((old && old.count) || 0) + added, last: added ? Date.now() : ((old && old.last) || 0), backend: 'txt-export' };
  store.sources.qq.lastSyncAt = Date.now();
  store.saveSources();
  return { scanned, parsed: msgs.length, added, outOfRange, room };
}