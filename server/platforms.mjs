// 平台搜索数据源注册表（内置 + 用户手动添加）
// 落盘：data/webscan/platforms.json  —— { custom: [...], hidden: ['x', ...] }
// 扫描器 scan.js 直接读同一份文件来构造适配器，所以加/删后下一次扫描立即生效，无需重启
import fs from 'node:fs';
import path from 'node:path';

export const BUILTINS = [
  { id: 'tieba', cn: '贴吧', hex: '#ffb020', searchUrl: 'https://tieba.baidu.com/f/search/res?ie=utf-8&qw={kw}', loginUrl: 'https://tieba.baidu.com', host: 'baidu.com', cookieNames: ['BDUSS'], extractPreset: 'builtin' },
  { id: 'bili', cn: 'B站', hex: '#9fe8ff', searchUrl: 'https://search.bilibili.com/all?keyword={kw}', loginUrl: 'https://passport.bilibili.com/login', host: 'bilibili.com', cookieNames: ['SESSDATA'], extractPreset: 'builtin' },
  { id: 'zhihu', cn: '知乎', hex: '#3d7bff', searchUrl: 'https://www.zhihu.com/search?type=content&q={kw}', loginUrl: 'https://www.zhihu.com/signin', host: 'zhihu.com', cookieNames: ['z_c0'], extractPreset: 'builtin' },
  { id: 'xhs', cn: '小红书', hex: '#ff3d81', searchUrl: 'https://www.xiaohongshu.com/search_result?keyword={kw}', loginUrl: 'https://www.xiaohongshu.com', host: 'xiaohongshu.com', cookieNames: ['web_session'], extractPreset: 'builtin' },
  { id: 'douyin', cn: '抖音', hex: '#00e5ff', searchUrl: 'https://www.douyin.com/search/{kw}', loginUrl: 'https://www.douyin.com', host: 'douyin.com', cookieNames: ['sessionid_ss', 'sessionid', 'sid_tt'], extractPreset: 'builtin' },
  { id: 'x', cn: 'X', hex: '#e8f4ff', searchUrl: 'https://x.com/search?q={kw}&f=live', loginUrl: 'https://x.com/i/flow/login', host: 'x.com', cookieNames: ['auth_token', 'ct0'], extractPreset: 'builtin' },
];
const BUILTIN_IDS = new Set(BUILTINS.map(b => b.id));

// “添加数据源”里的现成模板（只是表单预填，不点添加不会出现在列表里）
export const PRESETS = [
  { key: 'boss', cn: 'BOSS直聘', hex: '#18c8b8', searchUrl: 'https://www.zhipin.com/web/geek/job?query={kw}&city=100010000', loginUrl: 'https://www.zhipin.com/', cookieNames: ['__zp_stoken__', 'zp_at', 'wt2'], extractPreset: 'boss', tip: '招聘/外包需求：职位搜索页；需要登录，城市参数在地址里改（100010000=全国）' },
  { key: 'liepin', cn: '猎聘', hex: '#e8a33d', searchUrl: 'https://www.liepin.com/zhaopin/?key={kw}', loginUrl: 'https://www.liepin.com/', cookieNames: [], extractPreset: 'generic', tip: '职位搜索页；通用抽取，可能需要先登录' },
  { key: 'zhaopin', cn: '智联招聘', hex: '#4d8ee8', searchUrl: 'https://sou.zhaopin.com/?kw={kw}', loginUrl: 'https://www.zhaopin.com/', cookieNames: [], extractPreset: 'generic', tip: '职位搜索页；通用抽取' },
  { key: 'douban', cn: '豆瓣', hex: '#4caf50', searchUrl: 'https://www.douban.com/group/search?cat=1013&q={kw}', loginUrl: 'https://accounts.douban.com/passport/login', cookieNames: ['dbcl2'], extractPreset: 'generic', tip: '豆瓣小组搜索（找外包/接单帖）；通用抽取' },
  { key: 'weibo', cn: '微博', hex: '#e6654f', searchUrl: 'https://s.weibo.com/weibo?q={kw}', loginUrl: 'https://weibo.com/login.php', cookieNames: ['SUB'], extractPreset: 'generic', tip: '微博实时搜索；通用抽取，未登录常只给前几页' },
];
const PRESET_MAP = new Map(PRESETS.map(p => [p.key, p]));

function hostOf(url) {
  try { return new URL(String(url || '').replace(/\{kw\}/g, 'k')).hostname.replace(/^www\./i, '').toLowerCase(); } catch { return ''; }
}
function originOf(url) {
  try { return new URL(String(url || '').replace(/\{kw\}/g, 'k')).origin; } catch { return ''; }
}
function cleanId(s) { return String(s || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24); }
function cleanCookies(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[\s,，]+/);
  return [...new Set(arr.map(x => String(x).trim()).filter(Boolean))].slice(0, 10);
}

export function createPlatformRegistry({ dir }) {
  const file = path.join(dir, 'platforms.json');
  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
      const custom = Array.isArray(j.custom) ? j.custom.filter(x => x && x.id && x.cn && x.searchUrl) : [];
      const hidden = Array.isArray(j.hidden) ? j.hidden.filter(x => BUILTIN_IDS.has(x)) : [];
      return { custom, hidden };
    } catch { return { custom: [], hidden: [] }; }
  }
  function save(state) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ custom: state.custom, hidden: state.hidden }, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }
  function normalizeCustom(c) {
    return {
      id: c.id, cn: c.cn, hex: /^#[0-9a-fA-F]{6}$/.test(c.hex || '') ? c.hex : '#7aa2f7',
      searchUrl: c.searchUrl, loginUrl: c.loginUrl || '', host: c.host || hostOf(c.loginUrl || c.searchUrl),
      warm: c.warm || originOf(c.loginUrl || c.searchUrl), cookieNames: cleanCookies(c.cookieNames),
      preset: c.preset || '', extractPreset: c.extractPreset || (c.preset === 'boss' ? 'boss' : 'generic'),
      createdAt: c.createdAt || Date.now(), updatedAt: c.updatedAt || Date.now(),
    };
  }
  function listAll() {
    const st = load();
    const hidden = new Set(st.hidden);
    const builtin = BUILTINS.map(b => ({ ...b, builtin: true, hidden: hidden.has(b.id) }));
    const custom = st.custom.map(c => normalizeCustom(c));
    return { builtin, custom, hidden };
  }
  // 当前启用（未被删除）的平台，给界面选择/扫描用
  function list() {
    const { builtin, custom } = listAll();
    return [...builtin.filter(b => !b.hidden), ...custom].map(p => ({
      id: p.id, pf: p.id, cn: p.cn, hex: p.hex, builtin: !!p.builtin,
      searchUrl: p.searchUrl, loginUrl: p.loginUrl, host: p.host, cookieNames: p.cookieNames || [],
      preset: p.preset || '', extractPreset: p.extractPreset || 'generic',
    }));
  }
  function known() {
    const { builtin, custom } = listAll();
    return [...builtin, ...custom].map(p => ({ id: p.id, cn: p.cn, hex: p.hex, builtin: !!p.builtin, hidden: !!p.hidden }));
  }
  function hiddenBuiltins() {
    const { builtin } = listAll();
    return builtin.filter(b => b.hidden).map(b => ({ id: b.id, cn: b.cn, hex: b.hex }));
  }
  function info(id) {
    const { builtin, custom } = listAll();
    return builtin.find(b => b.id === id) || custom.find(c => c.id === id) || null;
  }
  function presets() { return PRESETS.map(p => ({ ...p })); }

  // 新增或更新一个自定义数据源
  function savePlatform(input = {}) {
    const cn = String(input.cn || '').trim().slice(0, 24);
    if (!cn) throw new Error('先填数据源名称');
    let id = cleanId(input.id || input.preset || '');
    if (!id) id = 'pf' + Date.now().toString(36);
    if (BUILTIN_IDS.has(id)) throw new Error('不能改成内置平台的标识，换个 id 或留空自动生成');
    let searchUrl = String(input.searchUrl || '').trim().slice(0, 600);
    if (!/^https?:\/\//i.test(searchUrl)) throw new Error('搜索地址要以 http:// 或 https:// 开头');
    if (!searchUrl.includes('{kw}')) throw new Error('搜索地址里要保留 {kw} 当关键词占位符，例如 https://example.com/search?q={kw}');
    try { new URL(searchUrl.replace(/\{kw\}/g, 'test')); } catch { throw new Error('搜索地址格式不对'); }
    let loginUrl = String(input.loginUrl || '').trim().slice(0, 600);
    if (loginUrl && !/^https?:\/\//i.test(loginUrl)) loginUrl = '';
    let hex = String(input.hex || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = '#7aa2f7';
    const presetKey = String(input.preset || '').trim();
    const preset = PRESET_MAP.get(presetKey);
    let extractPreset = String(input.extractPreset || (preset ? preset.extractPreset : 'generic'));
    if (!['boss', 'generic'].includes(extractPreset)) extractPreset = 'generic';
    let cookieNames = cleanCookies(input.cookieNames);
    if (!cookieNames.length && preset) cookieNames = [...(preset.cookieNames || [])];
    const host = (String(input.host || '').trim().toLowerCase() || hostOf(loginUrl || searchUrl)).replace(/^www\./, '');
    const st = load();
    const idx = st.custom.findIndex(x => x.id === id);
    const rec = normalizeCustom({
      id, cn, hex, searchUrl, loginUrl, host,
      warm: originOf(loginUrl || searchUrl),
      cookieNames, preset: preset ? presetKey : '', extractPreset,
      createdAt: idx >= 0 ? st.custom[idx].createdAt : Date.now(), updatedAt: Date.now(),
    });
    if (idx >= 0) st.custom[idx] = rec; else st.custom.push(rec);
    save(st);
    return rec;
  }

  // 删除：内置平台 = 隐藏（之后可恢复），自定义 = 从列表删除
  function remove(id) {
    const pid = cleanId(id);
    const st = load();
    if (BUILTIN_IDS.has(pid)) {
      if (!st.hidden.includes(pid)) st.hidden.push(pid);
      save(st);
      return { ok: true, id: pid, hiddenBuiltin: true };
    }
    const before = st.custom.length;
    st.custom = st.custom.filter(x => x.id !== pid);
    if (st.custom.length === before) throw new Error('没有这个数据源');
    save(st);
    return { ok: true, id: pid, hiddenBuiltin: false };
  }
  function restore(id) {
    const pid = cleanId(id);
    const st = load();
    st.hidden = st.hidden.filter(x => x !== pid);
    save(st);
    return { ok: true, id: pid };
  }

  return { file, list, listAll, known, hiddenBuiltins, info, presets, save: savePlatform, remove, restore };
}