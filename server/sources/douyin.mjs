// 抖音群数据源：读取 DouyinDataReview 落盘的群消息 SQLite（%APPDATA%\内容数据工作台\collector\group-history\messages.sqlite）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
// 项目内置的采集器（随工作台一起分发，免下载安装；MIT 协议，保留原作者 LICENSE）
const BUNDLED_DDR = path.join(__dir, '..', '..', 'tools', 'DouyinDataReview', 'DouyinDataReview.exe');
// 采集器写数据的目录（抖音登录态、聊天库都在这里；按机器用户目录放，不随项目走，避免把登录态打包出去）
const DDR_USERDATA = path.join(process.env.APPDATA || '', '内容数据工作台', 'collector');

export const DDR = {
  appName: 'DouyinDataReview',
  version: '1.57.0',
  exe: path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DouyinDataReview', 'DouyinDataReview.exe'),
  bundledExe: BUNDLED_DDR,
  dataDir: DDR_USERDATA,
  sqlite: path.join(process.env.APPDATA || '', '内容数据工作台', 'collector', 'group-history', 'messages.sqlite'),
  accounts: path.join(process.env.APPDATA || '', '内容数据工作台', 'collector', 'accounts.json'),
  installedMarker: path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DouyinDataReview', 'DouyinDataReview.exe'),
  apiBase: 'http://127.0.0.1:47652',
  installerName: 'DouyinDataReview-Setup-1.57.0.exe',
  // 之前在本机实测校验过的安装包 SHA-256
  installerSha256: '8a752961ff086f637120dfcf59c3ee43d7e951813e686a02cd52e6e70d94763a',
  installerUrls: [
    'https://hk.gh-proxy.com/https://github.com/ZhangYukwiver/DouyinDataReview/releases/download/v1.57.0/DouyinDataReview-Setup-1.57.0.exe',
    'https://github.com/ZhangYukwiver/DouyinDataReview/releases/download/v1.57.0/DouyinDataReview-Setup-1.57.0.exe',
  ],
};

export function ddrExe() {
  if (fs.existsSync(DDR.bundledExe)) return DDR.bundledExe;
  if (fs.existsSync(DDR.exe)) return DDR.exe;
  return '';
}
export function ddrBundled() { return fs.existsSync(DDR.bundledExe); }

export function readAccounts() {
  try {
    const doc = JSON.parse(fs.readFileSync(DDR.accounts, 'utf8'));
    const act = (doc.accounts || []).find(a => a.id === doc.activeId) || (doc.accounts || [])[0];
    if (!act) return null;
    return { nickname: act.nickname || '', uid: act.uid || '', loggedIn: !!act.loggedIn, lastSyncedAt: act.lastSyncedAt || null };
  } catch { return null; }
}

export async function pingCollector() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(DDR.apiBase + '/v1/status', { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return { running: false };
    let body = null;
    try { body = await res.json(); } catch {}
    return { running: true, status: body };
  } catch { return { running: false }; }
}

function fileInfo(p) {
  try { const s = fs.statSync(p); return { exists: true, size: s.size, mtime: s.mtimeMs }; }
  catch { return { exists: false, size: 0, mtime: 0 }; }
}

/** 源状态：给「多源接入」和「环境与工具」页用 */
export async function douyinStatus() {
  const resolved = ddrExe();
  const installed = !!resolved;
  const bundled = ddrBundled();
  const acc = readAccounts();
  const sql = fileInfo(DDR.sqlite);
  const ping = await pingCollector();
  let db = null;
  if (sql.exists) {
    try {
      const d = new DatabaseSync(DDR.sqlite, { readOnly: true });
      const total = d.prepare('select count(*) c from messages').get().c;
      const rooms = d.prepare('select count(distinct room) c from messages').get().c;
      const newest = d.prepare('select max(sent) s from messages').get().s;
      db = { total, rooms, newest };
      d.close();
    } catch (e) { db = { error: e.message }; }
  }
  return {
    id: 'douyin', name: '抖音群（DouyinDataReview）', platform: 'douyin',
    installed, bundled, running: ping.running, exe: resolved, installedExe: DDR.exe, apiBase: DDR.apiBase,
    account: acc, sqlite: { ...sql, path: DDR.sqlite, ...(db || {}) },
  };
}

function refreshRoomsMap(store, db) {
  // 群名在每条消息的 body.conversationName 里，取每个群最新的名字
  let list = [];
  try {
    list = db.prepare(`select room, json_extract(body,'$.conversationName') nm, count(*) c, max(sent) last
                       from messages group by room, nm order by c desc`).all();
  } catch {
    const rooms = db.prepare('select room, count(*) c, max(sent) last from messages group by room order by c desc').all();
    list = rooms.map(r => {
      let nm = '';
      try { nm = db.prepare('select json_extract(body,\'$.conversationName\') nm from messages where room=? limit 1').get(r.room)?.nm || ''; } catch {}
      return { ...r, nm };
    });
  }
  const byRoom = new Map();
  for (const r of list) {
    const cur = byRoom.get(r.room);
    if (!cur) byRoom.set(r.room, { roomId: r.room, name: r.nm || ('群' + String(r.room).slice(-6)), count: r.c, last: r.last });
    else { cur.count += r.c; if ((r.nm || '').length > cur.name.length) cur.name = r.nm; if (r.last > cur.last) cur.last = r.last; }
  }
  const prev = store.sources.douyin.rooms || {};
  const re = new RegExp(store.settings.roomKeyword || 'AI|开发|游戏', 'i');
  const next = {};
  for (const [rid, info] of byRoom) {
    const old = prev[rid];
    const monitored = old ? !!old.monitored : re.test(info.name);
    next[rid] = { roomId: rid, name: info.name, count: info.count, last: info.last, monitored };
  }
  store.sources.douyin.rooms = next;
  return next;
}

/**
 * 从 SQLite 导入最近 scanDays 天的群消息（按消息 id 去重，可反复调用）
 * @returns {{scanned:number, added:number, rooms:number, candidates:number}}
 */
export function importDouyin(store, { snapshotDir } = {}) {
  const sqlite = DDR.sqlite;
  if (!fs.existsSync(sqlite)) throw new Error('没有找到 DouyinDataReview 的群消息库：' + sqlite + '（先在「环境与工具」里安装并运行抖音采集器，打开「接收聊天」）');
  // 复制一份快照再读，避免和正在写的应用抢锁
  const snapDir = snapshotDir || path.join(store.dataDir, '.cache');
  fs.mkdirSync(snapDir, { recursive: true });
  const snap = path.join(snapDir, 'douyin-snapshot.sqlite');
  fs.copyFileSync(sqlite, snap);
  for (const ext of ['-wal', '-shm']) {
    if (fs.existsSync(sqlite + ext)) { try { fs.copyFileSync(sqlite + ext, snap + ext); } catch {} }
  }
  const db = new DatabaseSync(snap);
  let scanned = 0, added = 0, candidates = 0;
  try {
    const rooms = refreshRoomsMap(store, db);
    const since = Date.now() - (store.settings.scanDays || 14) * 86400000;
    // 成员昵称
    const memberMap = new Map();
    try {
      for (const r of db.prepare('select room, sender, name from members').all()) if (r.name) memberMap.set(r.room + '|' + r.sender, r.name);
    } catch {}

    const stmt = db.prepare('select room, id, sent, sender, body from messages where sent >= ? order by sent asc');
    const rows = stmt.all(since);
    for (const r of rows) {
      scanned++;
      const roomInfo = rooms[r.room];
      if (!roomInfo || !roomInfo.monitored) continue; // 没勾监控的群不进流水线
      const mid = 'dy:' + r.room + ':' + r.id;
      if (store.hasMessage(mid)) continue;
      let body = {};
      try { body = JSON.parse(r.body || '{}'); } catch {}
      const roomName = body.conversationName || roomInfo.name || '';
      let senderName = memberMap.get(r.room + '|' + r.sender) || '';
      if (!senderName) senderName = '群友' + String(r.sender || r.id).slice(-4);
      const m = {
        id: mid, p: 'douyin', room: r.room, roomName,
        sender: String(r.sender || body.senderId || ''),
        senderName: String(senderName).slice(0, 40),
        ts: Number(r.sent) || Date.now(),
        text: body.text == null ? '' : String(body.text).slice(0, 1000),
        t: body.type || 'text',
      };
      if (store.addMessage(m)) added++;
    }
    const wm = db.prepare('select max(sent) s from messages').get().s || 0;
    store.sources.douyin.roomCount = Object.keys(rooms).length;
    store.sources.douyin.dbNewest = wm;
  } finally {
    try { db.close(); } catch {}
  }
  store.sources.douyin.lastSyncAt = Date.now();
  store.saveSources();
  return { scanned, added };
}