/* 获客雷达 · 真扫描器
 * 用你自己的 Chrome（专用 profile，端口 9222）去打开各平台搜索页，抽结果回给界面。
 * 不登录平台账号、不发消息、不碰私信，只用公开搜索页。
 *
 * 起法：node scan.js  （或 双击 start.bat）
 * 接口：
 *   GET /health                      探活
 *   GET /scan?query=&kws=a,b&platforms=tieba,bili&pace=normal   SSE 流
 *       事件：log / status / lead / done
 *   GET /                            状态页
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const PORT = Number(process.env.LEADRADAR_SCAN_PORT || 18766);
// 默认只听本机；局域网部署时由工作台中心设 LEADRADAR_HOST=0.0.0.0
const HOST = process.env.LEADRADAR_HOST || '127.0.0.1';
const CDP_PORT = Number(process.env.LEADRADAR_CDP_PORT || 9222);
const PROFILE = process.env.LEADRADAR_PROFILE ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'LeadRadar', 'profile');
/* 浏览器：按顺序找本机装着的 Chromium 内核浏览器（Chrome / Edge / Brave / Chromium），
   Edge 是 Win10/11 自带的，没装 Chrome 也能用；CHROME_PATH 或 LEADRADAR_BROWSER 可手动指定 */
function findBrowser() {
  const env = (process.env.CHROME_PATH || process.env.LEADRADAR_BROWSER || '').trim();
  if (env) {
    if (fs.existsSync(env)) return { name: path.basename(env, '.exe'), path: env };
    return { name: null, path: null, err: '环境变量 CHROME_PATH / LEADRADAR_BROWSER 指的浏览器不存在：' + env };
  }
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const la = process.env.LOCALAPPDATA;
  const cands = [
    ['Chrome', pf.map(b => path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'))],
    ['Edge', pf.map(b => path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))],
    ['Brave', pf.map(b => path.join(b, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'))],
    ['Chromium', pf.map(b => path.join(b, 'Chromium', 'Application', 'chrome.exe'))
      .concat(la ? [path.join(la, 'Chromium', 'Application', 'chrome.exe')] : [])]
  ];
  for (const [name, list] of cands) {
    for (const p of list) if (fs.existsSync(p)) return { name, path: p };
  }
  return { name: null, path: null, err: '没找到 Chrome / Edge：装一个 Chrome 或 Edge 就能扫' };
}
const BROWSER = findBrowser();
const CHROME = BROWSER.path || '';
/* 2.0：默认无窗口（headless=new），不再弹浏览器窗口；要看得见方便调试就设 LEADRADAR_HEADLESS=0 */
const HEADLESS = process.env.LEADRADAR_HEADLESS !== '0';
/* 导入登录态用哪个浏览器的配置：装了 Chrome 就用 Chrome，只有 Edge 就用 Edge */
function pickUserData() {
  const la = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const list = [];
  if (process.env.LEADRADAR_CHROME_DATA) list.push(['自定义配置', process.env.LEADRADAR_CHROME_DATA]);
  list.push(['Chrome', path.join(la, 'Google', 'Chrome', 'User Data')]);
  list.push(['Edge', path.join(la, 'Microsoft', 'Edge', 'User Data')]);
  for (const [name, dir] of list) {
    try {
      if (fs.existsSync(path.join(dir, 'Default', 'Network', 'Cookies')) &&
        fs.existsSync(path.join(dir, 'Local State'))) return { name, dir };
    } catch (_) {}
  }
  return { name: null, dir: list[0][1] };
}
const CHROME_DATA = pickUserData().dir;
const HUD_FILE = path.join(__dirname, '..', '获客雷达_2.0.html');
// 存档目录：默认跟着项目走；同一台机器跑多份实例时用 LEADRADAR_DATA_DIR 指到各自目录
const DATA_DIR = process.env.LEADRADAR_DATA_DIR
  ? path.resolve(process.env.LEADRADAR_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const STORE_L = path.join(DATA_DIR, 'leads.json');
const STORE_R = path.join(DATA_DIR, 'runs.json');
// 2.0：每日巡检设置（页面读、页面写；服务端只负责存，保证换浏览器/换手机都是同一份）
const SETTINGS_F = path.join(DATA_DIR, 'settings.json');
const DEF_SETTINGS = { daily: { enabled: false, time: '09:00', last: '' } };
function readSettings(){
  try {
    const j = JSON.parse(fs.readFileSync(SETTINGS_F, 'utf8')) || {};
    return { daily: Object.assign({}, DEF_SETTINGS.daily, j.daily || {}) };
  } catch(_){ return JSON.parse(JSON.stringify(DEF_SETTINGS)); }
}
function writeSettings(patch){
  const cur = readSettings();
  if (patch && patch.daily) Object.assign(cur.daily, patch.daily);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_F, JSON.stringify(cur, null, 2));
  return cur;
}

/* 登录态判定表：只看关键 cookie 名在不在，不读值 */
const PF_COOKIE = {
  xhs:    { cn: '小红书', hosts: ['xiaohongshu.com'],             names: ['web_session'],                 login: 'https://www.xiaohongshu.com' },
  douyin: { cn: '抖音',   hosts: ['douyin.com'],                   names: ['sessionid_ss', 'sessionid', 'sid_tt'], login: 'https://www.douyin.com' },
  zhihu:  { cn: '知乎',   hosts: ['zhihu.com'],                    names: ['z_c0'],                        login: 'https://www.zhihu.com/signin' },
  bili:   { cn: 'B站',    hosts: ['bilibili.com'],                 names: ['SESSDATA'],                    login: 'https://passport.bilibili.com/login' },
  tieba:  { cn: '贴吧',   hosts: ['baidu.com'],                    names: ['BDUSS'],                       login: 'https://tieba.baidu.com' },
  x:      { cn: 'X',      hosts: ['x.com', 'twitter.com'],         names: ['auth_token', 'ct0'],           login: 'https://x.com/i/flow/login' }
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

function withTimeout(p, ms, tag) {
  return Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(tag || '超时')), ms))
  ]);
}

/* ---------------- 平台定义：搜索地址 + 预热地址 + 抽取脚本 ---------------- */
const HOSTS = {
  tieba: 'https://tieba.baidu.com',
  bili: 'https://search.bilibili.com',
  zhihu: 'https://www.zhihu.com',
  xhs: 'https://www.xiaohongshu.com',
  douyin: 'https://www.douyin.com',
  x: 'https://x.com'
};

const ADAPTER = {
  tieba: {
    cn: '贴吧',
    warm: 'https://tieba.baidu.com/',
    url: kw => 'https://tieba.baidu.com/f/search/res?ie=utf-8&qw=' + encodeURIComponent(kw),
    extract: `(() => {
      const cards = [...document.querySelectorAll('.thread-content-box')];
      const out = cards.map(c => {
        const t = c.querySelector('.title-wrap span, .title-wrap');
        const ab = c.querySelector('.abstract-wrap span');
        const a = c.querySelector('a.item-link-bg[href*="/p/"], a[href*="/p/"]');
        const au = c.querySelector('.forum-attention.user');
        const fm = c.querySelector('.forum-name-text');
        const top = c.querySelector('.top-title');
        const txt = top ? top.innerText : '';
        const m = txt.match(/发布于\\s*([\\d]{4}-[\\d]{1,2}-[\\d]{1,2})/);
        return {
          title: t ? t.innerText.trim() : '',
          snippet: ab ? ab.innerText.trim() : '',
          url: a ? a.href.replace(/[?#].*$/, '') : '',
          author: au ? au.innerText.trim() : '',
          forum: fm ? fm.innerText.trim() : '',
          date: m ? m[1] : ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  },

  bili: {
    cn: 'B站',
    warm: 'https://www.bilibili.com/',
    url: kw => 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(kw),
    extract: `(() => {
      const cards = [...document.querySelectorAll('.bili-video-card')];
      const out = cards.map(c => {
        const t = c.querySelector('.bili-video-card__info--tit');
        const a = c.querySelector('a[href*="/video/"]');
        const au = c.querySelector('.bili-video-card__info--author');
        const dt = c.querySelector('.bili-video-card__info--date');
        return {
          title: t ? t.innerText.trim() : '',
          snippet: '',
          url: a ? a.href.split('?')[0] : '',
          author: au ? au.innerText.replace(/^·\\s*/, '').trim() : '',
          date: dt ? dt.innerText.replace(/^·\\s*/, '').trim() : ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  },

  zhihu: {
    cn: '知乎',
    warm: 'https://www.zhihu.com/',
    url: kw => 'https://www.zhihu.com/search?type=content&q=' + encodeURIComponent(kw),
    extract: `(() => {
      const items = [...document.querySelectorAll('.SearchResult-Card, .List-item, .Card')];
      const out = items.map(c => {
        const t = c.querySelector('.ContentItem-title');
        const a = c.querySelector('a[href*="/question/"], a[href*="/answer/"], a[href*="/zvideo/"]');
        const au = c.querySelector('.AuthorInfo-name');
        const dt = c.querySelector('.ContentItem-time');
        const rich = c.querySelector('.RichText');
        return {
          title: t ? t.innerText.trim() : '',
          snippet: rich ? rich.innerText.trim().slice(0, 120) : '',
          url: a ? a.href : '',
          author: au ? au.innerText.trim() : '',
          date: dt ? dt.innerText.replace(/^编辑于|^发布于/, '').trim() : ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  },

  xhs: {
    cn: '小红书',
    warm: 'https://www.xiaohongshu.com/',
    url: kw => 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(kw),
    extract: `(() => {
      const items = [...document.querySelectorAll('section.note-item, .note-item')];
      const out = items.map(c => {
        const a = c.querySelector('a[href*="/explore/"], a[href*="/search_result/"]');
        const t = c.querySelector('.title span, .title');
        const au = c.querySelector('.author .name, .name');
        return {
          title: t ? t.innerText.trim() : '',
          snippet: '',
          url: a ? a.href : '',
          author: au ? au.innerText.trim() : '',
          date: ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  },

  douyin: {
    cn: '抖音',
    warm: 'https://www.douyin.com/',
    url: kw => 'https://www.douyin.com/search/' + encodeURIComponent(kw),
    extract: `(() => {
      const items = [...document.querySelectorAll('li[data-e2e="scroll-list-item"], [data-e2e="search-card"]')];
      const out = items.map(c => {
        const a = c.querySelector('a[href*="/video/"], a[href*="/note/"]');
        const t = c.querySelector('[data-e2e="search-card-title"], .search-card-title, .title');
        const au = c.querySelector('[data-e2e="search-card-user"], .user-name, .author');
        return {
          title: t ? t.innerText.trim() : '',
          snippet: '',
          url: a ? a.href : '',
          author: au ? au.innerText.trim() : '',
          date: ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  },

  x: {
    cn: 'X',
    warm: 'https://x.com/home',
    url: kw => 'https://x.com/search?q=' + encodeURIComponent(kw) + '&f=live',
    extract: `(() => {
      const items = [...document.querySelectorAll('article[data-testid="tweet"]')];
      const out = items.map(c => {
        const t = c.querySelector('[data-testid="tweetText"]');
        const a = c.querySelector('a[href*="/status/"]');
        const au = c.querySelector('[data-testid="User-Name"]');
        const tm = c.querySelector('time');
        return {
          title: t ? t.innerText.trim().slice(0, 160) : '',
          snippet: '',
          url: a ? a.href : '',
          author: au ? au.innerText.replace(/\\n/g, ' ').trim().slice(0, 40) : '',
          date: tm ? (tm.getAttribute('datetime') || '') : ''
        };
      }).filter(x => x.title && x.url);
      return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText||'').slice(0,200) });
    })()`
  }
};

/* ---------------- 自定义平台：从 data/webscan/platforms.json 现读，加/删后下次扫描立即生效 ---------------- */
const PLATFORMS_F = path.join(DATA_DIR, 'platforms.json');
function loadPlatformState() {
  try {
    const j = JSON.parse(fs.readFileSync(PLATFORMS_F, 'utf8')) || {};
    return {
      custom: Array.isArray(j.custom) ? j.custom.filter(x => x && x.id && x.cn && x.searchUrl) : [],
      hidden: Array.isArray(j.hidden) ? j.hidden : []
    };
  } catch (_) { return { custom: [], hidden: [] }; }
}
function pageExtractExpr(preset) {
  function inPage(preset) {
    const clean = s => (s || '').replace(/\s+/g, ' ').trim();
    const abs = h => { try { return new URL(h, location.href).href; } catch (_) { return h || ''; } };
    let out = [];
    if (preset === 'boss') {
      let cards = [...document.querySelectorAll('.job-card-wrapper, .job-card-box, li.job-card-wrapper')];
      if (!cards.length) cards = [...document.querySelectorAll('[class*="job-card"]')].filter(c => c.querySelector('a[href*="/job_detail/"]'));
      const seen = new Set();
      for (const c of cards) {
        const a = c.querySelector('a[href*="/job_detail/"]') || c.querySelector('a[href]');
        if (!a) continue;
        const href = abs(a.getAttribute('href') || '');
        if (!href || seen.has(href)) continue;
        const t = c.querySelector('.job-name, .job-title, [class*="job-name"], [class*="job-title"]');
        const sal = c.querySelector('.salary, [class*="salary"]');
        const co = c.querySelector('.company-name, [class*="company-name"], .company-info .name');
        const area = c.querySelector('.job-area, [class*="job-area"]');
        const tags = [...c.querySelectorAll('.tag-list li, [class*="tag-list"] li, [class*="tag-list"] span')].map(x => clean(x.innerText)).filter(Boolean).slice(0, 5);
        const title = clean(t ? t.innerText : '') || clean(a.innerText).slice(0, 90);
        if (!title) continue;
        seen.add(href);
        out.push({
          title,
          snippet: [clean(sal ? sal.innerText : ''), tags.join(' ')].filter(Boolean).join(' · ').slice(0, 220),
          url: href,
          author: co ? clean(co.innerText).slice(0, 50) : '',
          forum: area ? clean(area.innerText).slice(0, 30) : '',
          date: ''
        });
      }
    } else {
      const bad = /login|signin|register|passport|download|about|help|privacy|agreement|javascript:|mailto:|tel:/i;
      const anchors = [...document.querySelectorAll('a[href]')];
      const seen = new Set();
      for (const a of anchors) {
        const href = abs(a.getAttribute('href') || '');
        if (!/^https?:/i.test(href) || bad.test(href)) continue;
        if (href.split('#')[0] === location.href.split('#')[0]) continue;
        const title = clean(a.innerText || a.getAttribute('title') || a.getAttribute('aria-label') || '').slice(0, 120);
        if (title.length < 6 || title.length > 120) continue;
        if (seen.has(href)) continue;
        const box = a.closest('li, article, .item, .result, .card, .search-item, [class*="item"]') || a.parentElement;
        const snip = clean(box ? box.innerText : '').replace(title, '').trim().slice(0, 200);
        seen.add(href);
        out.push({ title, snippet: snip, url: href, author: '', forum: '', date: '' });
        if (out.length >= 35) break;
      }
    }
    return JSON.stringify({ items: out, count: out.length, pageTitle: document.title, text: (document.body.innerText || '').slice(0, 200) });
  }
  return '(' + inPage.toString() + ')(' + JSON.stringify(preset === 'boss' ? 'boss' : 'generic') + ')';
}
function originOfUrl(u) {
  try { return new URL(String(u || '').replace(/\{kw\}/g, 'k')).origin; } catch (_) { return ''; }
}
function customAdapter(c) {
  const url = String(c.searchUrl || '');
  const warm = c.warm || originOfUrl(c.loginUrl || url);
  const ex = c.extractPreset || c.preset || 'generic';
  return {
    cn: c.cn,
    warm,
    url: kw => url.replace(/\{kw\}/g, encodeURIComponent(kw)),
    extract: pageExtractExpr(ex),
    loginWords: ex === 'boss' ? ['登录/注册', '立即登录', '登录后查看', '请先登录'] : []
  };
}
function buildRegistry() {
  const st = loadPlatformState();
  const hidden = new Set(st.hidden);
  const adapter = {}, cookies = {};
  for (const k of Object.keys(ADAPTER)) {
    if (hidden.has(k)) continue;
    adapter[k] = ADAPTER[k];
    if (PF_COOKIE[k]) cookies[k] = PF_COOKIE[k];
  }
  for (const c of st.custom) {
    if (!c || !c.id || !c.searchUrl || adapter[c.id] || ADAPTER[c.id]) continue;
    adapter[c.id] = customAdapter(c);
    const host = String(c.host || '').replace(/^www\./i, '').toLowerCase() || originOfUrl(c.loginUrl || c.searchUrl).replace(/^https?:\/\//i, '');
    cookies[c.id] = {
      cn: c.cn,
      hosts: host ? host.split(',').map(x => x.trim()).filter(Boolean) : [],
      names: Array.isArray(c.cookieNames) ? c.cookieNames : [],
      login: c.loginUrl || c.warm || ('https://' + host)
    };
  }
  return { adapter, cookies };
}

const BLOCK_WORDS = ['安全验证', '验证码', '安全限制', '存在风险', '请求存在异常', '访问频繁', '请完成下方验证', '异常访问'];
const LOGIN_WORDS = ['扫码登录', '请先登录', '登录后查看', '登录后你可以', '立即登录'];

const DEMAND_RE = /(求|有没有|谁能|谁会|谁做|找人|需要|想找|接单|报价|预算|多少钱|外包|急|合作|兼职|招人|付费|有偿|定制|代做|帮忙做)/;
const NOISE_RE = /(教程|教学|源码|案例|避雷|测评|开箱|分享|干货|合集|课程|毕设|毕业设计)/;

function demandish(it) {
  const txt = (it.title || '') + ' ' + (it.snippet || '');
  if (!DEMAND_RE.test(txt)) return false;
  if (NOISE_RE.test(it.title || '') && !/(求|有没有|找|需要|接单|报价|预算|多少钱)/.test(it.title || '')) return false;
  return true;
}

function judgePage(res, cn) {
  const txt = (res.text || '') + ' ' + (res.pageTitle || '');
  if (BLOCK_WORDS.some(w => txt.includes(w) || (res.pageTitle || '').includes(w))) return 'needVerify';
  if (res.count === 0) {
    if (LOGIN_WORDS.some(w => txt.includes(w))) return 'needLogin';
    // 知乎未登录时搜索页会直接回「未搜索到相关内容」，不能当成真没结果
    if (/未搜索到相关内容/.test(txt)) return 'needLogin';
    return 'empty';
  }
  return 'ok';
}

/* ---------------- CDP ---------------- */
let chromeProc = null;

async function cdpVersion() {
  try {
    const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/version', { signal: AbortSignal.timeout(1500) });
    return await r.json();
  } catch (_) { return null; }
}

async function ensureChrome() {
  let v = await cdpVersion();
  if (v) return v;
  if (!CHROME) throw new Error(BROWSER.err || '没找到浏览器');
  const args = [
    '--user-data-dir=' + PROFILE,
    '--remote-debugging-port=' + CDP_PORT,
    '--no-first-run', '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    'about:blank'
  ];
  if (HEADLESS) args.unshift('--headless=new', '--disable-gpu', '--no-sandbox');
  chromeProc = spawn(CHROME, args, { detached: true, stdio: 'ignore' });
  chromeProc.unref();
  for (let i = 0; i < 40; i++) {
    v = await cdpVersion();
    if (v) {
      chromeProc.__browserName = BROWSER.name;
      return v;
    }
    await sleep(400);
  }
  throw new Error((BROWSER.name || '浏览器') + ' 没起来（端口 ' + CDP_PORT + '）');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pend = new Map();
    ws.onopen = () => resolve({
      send(method, params, sessionId) {
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params: params || {}, sessionId }));
        return new Promise((res, rej) => {
          pend.set(mid, { res, rej });
          setTimeout(() => { if (pend.has(mid)) { pend.delete(mid); rej(new Error('timeout ' + method)); } }, 30000);
        });
      },
      close() { try { ws.close(); } catch (_) {} }
    });
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.id && pend.has(m.id)) {
        const p = pend.get(m.id); pend.delete(m.id);
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
      }
    };
    ws.onerror = () => reject(new Error('ws 连不上'));
  });
}

async function newTab(browser, url) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  await browser.send('Page.enable', {}, sessionId);
  await browser.send('Runtime.enable', {}, sessionId);
  if (url) await browser.send('Page.navigate', { url }, sessionId);
  return { targetId, sessionId };
}

async function evalIn(browser, sessionId, expr) {
  const r = await browser.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails.exception && r.exceptionDetails.exception.description;
    throw new Error(d || r.exceptionDetails.text);
  }
  return r.result && r.result.value;
}

/* ---------------- 时间解析 ---------------- */
function parseDate(s) {
  if (!s) return null;
  s = String(s).trim();

  // 相对时间：刚刚 / N分钟前 / N小时前 / 昨天 / 前天 / N天前 / N周前 / N个月前
  const now = Date.now();
  let m = s.match(/([0-9]+)\s*分钟前/);
  if (m) return now - (+m[1]) * 60000;
  m = s.match(/([0-9]+)\s*小时前/);
  if (m) return now - (+m[1]) * 3600000;
  if (s.includes('刚刚')) return now;
  if (s.includes('昨天')) return now - 86400000;
  if (s.includes('前天')) return now - 2 * 86400000;
  m = s.match(/([0-9]+)\s*天前/);
  if (m) return now - (+m[1]) * 86400000;
  m = s.match(/([0-9]+)\s*周前/);
  if (m) return now - (+m[1]) * 7 * 86400000;
  m = s.match(/([0-9]+)\s*个月前/);
  if (m) return now - (+m[1]) * 30 * 86400000;

  m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  m = s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  m = s.match(/(\d{1,2})-(\d{1,2})(?!\d)/);
  if (m) {
    const y = new Date().getFullYear();
    return new Date(y, +m[1] - 1, +m[2]).getTime();
  }
  const t = Date.parse(s.replace(/[·\s]+/g, ' ').trim());
  return isNaN(t) ? null : t;
}

/* ---------------- 单个平台 × 单个关键词 ---------------- */
async function waitReady(browser, sessionId, expr, ms) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < ms) {
    try {
      last = JSON.parse(await evalIn(browser, sessionId, expr));
      const txt = (last.text || '') + ' ' + (last.pageTitle || '');
      if (last.count > 0) return { res: last, waited: Date.now() - t0 };
      if (BLOCK_WORDS.some(w => txt.includes(w))) return { res: last, waited: Date.now() - t0 };
    } catch (_) {}
    await sleep(500);
  }
  return { res: last || { items: [], count: 0, pageTitle: '', text: '' }, waited: Date.now() - t0 };
}

async function scanOne(browser, pf, kw, pace, adapterMap) {
  const ad = (adapterMap || ADAPTER)[pf];
  const tab = await newTab(browser, ad.url(kw));
  const { res, waited } = await waitReady(browser, tab.sessionId, ad.extract, pace.ready);
  if (!res) return { state: 'error', msg: '抽取失败', items: [] };
  let state = judgePage(res, ad.cn);
  if (state === 'empty' && res.count === 0 && Array.isArray(ad.loginWords) && ad.loginWords.some(w => ((res.text || '') + ' ' + (res.pageTitle || '')).includes(w))) state = 'needLogin';
  // 要登录 / 要过验证时把标签页留在浏览器里，让人手动处理（验证闸门）
  const keep = state === 'needVerify' || state === 'needLogin';
  if (!keep) { try { await browser.send('Target.closeTarget', { targetId: tab.targetId }); } catch (_) {} }
  return {
    state,
    keep,
    pageTitle: res.pageTitle,
    count: res.count,
    waited,
    debug: ((res.text || '').replace(/\s+/g, ' ').slice(0, 120)),
    items: (res.items || []).map(x => ({
      platform: pf,
      title: x.title,
      snippet: x.snippet || '',
      url: x.url,
      authorName: x.author || '',
      pubTime: parseDate(x.date),
      hits: [kw],
      forum: x.forum || ''
    }))
  };
}

/* ---------------- 一次任务 ---------------- */
const PACE = {
  fast:   { wait: [1400, 2400], rest: [5, 9], every: 6, ready: 7000 },
  normal: { wait: [2600, 4200], rest: [9, 16], every: 5, ready: 13000 },
  slow:   { wait: [4200, 7000], rest: [16, 28], every: 4, ready: 20000 }
};

async function runJob(job, emit) {
  const pace = PACE[job.pace] || PACE.normal;
  const stats = { leads: 0, byPf: {}, stateByPf: {}, pages: 0 };
  emit('log', '扫描器启动：' + job.platforms.length + ' 个平台 × ' + job.kws.length + ' 组词，节奏 ' + (job.pace || 'normal'));

  let ver;
  try { ver = await ensureChrome(); }
  catch (e) {
    emit('log', '起不来浏览器：' + e.message, 'w');
    emit('done', { error: e.message, stats });
    return;
  }
  emit('log', '已接上专用浏览器（端口 ' + CDP_PORT + '）', 'd');
  const browser = await connect(ver.webSocketDebuggerUrl);

  const REG = job.adapter || ADAPTER;
  try {
    for (const pf of job.platforms) {
      const ad = REG[pf];
      if (!ad) { emit('log', '跳过未知平台 ' + pf, 'w'); continue; }
      stats.byPf[pf] = 0;
      emit('status', { platform: pf, state: 'run', msg: ad.cn + ' 开始' });

      // 预热：先访问一次首页，让 cookie 落地（贴吧/知乎没有这步会直接被判风险）
      try {
        const w = await newTab(browser, ad.warm);
        await sleep(rnd(1500, 2600));
        await browser.send('Target.closeTarget', { targetId: w.targetId });
      } catch (_) {}

      const kws = job.kws.filter(Boolean).slice(0, job.maxKw);
      for (let i = 0; i < kws.length; i++) {
        const kw = kws[i];
        emit('log', '查 ' + ad.cn + '：' + kw);
        let r;
        try { r = await withTimeout(scanOne(browser, pf, kw, pace, REG), pace.ready + 14000, '单页超时'); }
        catch (e) {
          if (pf === 'x' && /超时/.test(e.message)){
            emit('status', { platform: pf, state: 'needLogin', msg: 'X 未登录（看到登录墙）' });
            emit('log', 'X 大概率是登录墙：先在专用浏览器里登录 X，再扫', 'w');
            break;
          }
          emit('log', ad.cn + ' 出错：' + e.message, 'w');
          continue;
        }
        stats.pages++;

        stats.stateByPf[pf] = r.state;
        emit('status', { platform: pf, state: r.state, msg: ad.cn + ' ' + stateText(r.state), count: stats.byPf[pf] + (r.items ? r.items.length : 0) });

        if (r.state === 'ok') {
          const raw = r.items;
          const kept = raw.filter(demandish).slice(0, 20);
          const dropped = raw.length - kept.length;
          kept.forEach(it => { emit('lead', it); stats.byPf[pf]++; stats.leads++; });
          emit('log', ad.cn + ' 拿到 ' + raw.length + ' 条，留 ' + kept.length + ' 条像需求的' + (dropped ? '（滤掉 ' + dropped + ' 条教程/广告/吐槽）' : '') + '（' + kw + '）');
        } else if (r.state === 'needVerify') {
          emit('log', ad.cn + ' 弹验证页了（' + (r.pageTitle || '空白页') + '）。标签页留在浏览器里，手动过完验证后重新扫描', 'w');
          emit('status', { platform: pf, state: 'needVerify', msg: ad.cn + ' 等手动过验证' });
          break;   // 这个平台先停，别硬刷
        } else if (r.state === 'needLogin') {
          emit('log', ad.cn + ' 要登录：在「登录态检测器」里点 ' + ad.cn + ' 的「登录」登一次，回来再扫', 'w');
          emit('status', { platform: pf, state: 'needLogin', msg: ad.cn + ' 未登录' });
          break;
        } else if (r.state === 'empty') {
          emit('log', ad.cn + ' 这组词没结果（' + kw + '）：页面「' + (r.pageTitle || '') + '」· ' + (r.debug || '空白'));
        }

        if (i === kws.length - 1) break;
        if ((i + 1) % pace.every === 0) await sleep(rnd(pace.rest[0], pace.rest[1]) * 1000);
        else await sleep(rnd(pace.wait[0], pace.wait[1]) / 2);
      }
      await sleep(rnd(800, 1600));
    }
  } catch (e) {
    emit('log', '任务中断：' + e.message, 'w');
  } finally {
    browser.close();
  }
  emit('done', { stats });
}

function stateText(s) {
  return { ok: '有结果', needVerify: '要过验证', needLogin: '要登录', empty: '没结果', error: '出错' }[s] || s;
}

/* ---------------- HTTP + SSE ---------------- */
/* ---------------- 登录态检测（原 probe.js 并进来，一个服务全包） ---------------------------- */
function cdpAllCookies() {
  return new Promise(async (resolve, reject) => {
    try {
      const v = await cdpVersion();
      const wsUrl = v && v.webSocketDebuggerUrl;
      if (!wsUrl) return reject(new Error('no ws url'));
      const ws = new WebSocket(wsUrl);
      const id = 1;
      const timer = setTimeout(() => { try { ws.close(); } catch (_) {} reject(new Error('cdp timeout')); }, 5000);
      ws.onopen = () => ws.send(JSON.stringify({ id, method: 'Storage.getCookies', params: {} }));
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.id !== id) return;
        clearTimeout(timer);
        try { ws.close(); } catch (_) {}
        if (m.error) return reject(new Error(m.error.message));
        resolve(((m.result && m.result.cookies) || []).map(c => ({ name: String(c.name), domain: String(c.domain || '') })));
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('cdp ws error')); };
    } catch (e) { reject(e); }
  });
}

function diskCookies() {
  const p1 = path.join(PROFILE, 'Default', 'Network', 'Cookies');
  const p2 = path.join(PROFILE, 'Network', 'Cookies');
  const src = fs.existsSync(p1) ? p1 : (fs.existsSync(p2) ? p2 : null);
  if (!src) return null;
  const tmp = path.join(os.tmpdir(), 'lr_cookies_' + Date.now() + '.db');
  let copied = false;
  for (let i = 0; i < 3 && !copied; i++) {
    try { fs.copyFileSync(src, tmp); copied = true; } catch (_) { const t = Date.now(); while (Date.now() - t < 250) {} }
  }
  if (!copied) throw new Error('Cookies 库被占用，先把专用窗口关掉再检测');
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(tmp, { readOnly: true });
    const rows = db.prepare('SELECT name, host_key FROM cookies').all();
    db.close();
    return rows.map(r => ({ name: String(r.name), domain: String(r.host_key || '') }));
  } finally { try { fs.unlinkSync(tmp); } catch (_) {} }
}

async function probeSession(platforms) {
  const reg = buildRegistry();
  const COOK = reg.cookies;
  let source = 'disk', cookies = null, warn = null;
  try { cookies = await cdpAllCookies(); source = 'cdp'; }
  catch (_) { try { cookies = diskCookies(); } catch (e) { warn = e.message; } }
  const keys = Array.isArray(platforms) && platforms.length ? platforms : Object.keys(COOK);
  if (!cookies) {
    const out = {};
    keys.forEach(k => { if (COOK[k]) out[k] = { cn: COOK[k].cn, ok: false, name: null }; });
    return { platforms: out, source: 'none', profile: PROFILE, warn: warn || '专用 profile 还没有 cookie 库，先点某个平台的「登录」开一次窗口' };
  }
  const out = {};
  keys.forEach(k => {
    const p = COOK[k];
    if (!p) return;
    if (!p.names || !p.names.length) { out[k] = { cn: p.cn, ok: false, name: null }; return; }
    let hit = null;
    for (const c of cookies) {
      if (!p.names.includes(c.name)) continue;
      if (!p.hosts.some(h => c.domain.toLowerCase().includes(h))) continue;
      hit = c; break;
    }
    out[k] = { cn: p.cn, ok: !!hit, name: hit ? hit.name : null };
  });
  return { platforms: out, source, profile: PROFILE, warn, count: cookies.length };
}

function pidsOnPort(port){
  return new Promise(resolve => {
    execFile('netstat', ['-ano'], (err, stdout) => {
      if (err) return resolve([]);
      const set = new Set();
      String(stdout).split(/\r?\n/).forEach(line => {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 5 && cols[1].endsWith(':' + port) && /LISTEN/i.test(cols[3])) set.add(cols[4]);
      });
      resolve([...set]);
    });
  });
}
function killPid(pid){
  return new Promise(resolve => execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve()));
}

async function openLoginWindow(pf) {
  const p = buildRegistry().cookies[pf];
  const url = p ? p.login : 'about:blank';
  if (!CHROME) return { ok: false, err: BROWSER.err || '没找到浏览器' };

  // 后台无窗口模式下，先把这个 headless 实例关掉，否则同一个 profile 打不开第二个可见窗口
  const v = await cdpVersion();
  if (v){
    if (HEADLESS){
      const pids = await pidsOnPort(CDP_PORT);
      for (const pid of pids) await killPid(pid);
      for (let i = 0; i < 25; i++){ if (!(await cdpVersion())) break; await sleep(200); }
    } else {
      // 已经有一个可见窗口：直接在里面开个新标签，别再起新进程
      try {
        const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/new?' + encodeURIComponent(url), { method: 'PUT', signal: AbortSignal.timeout(2500) });
        if (r.ok) return { ok: true, url, reused: true };
      } catch (_) {}
    }
  }

  try {
    const child = spawn(CHROME, [
      '--user-data-dir=' + PROFILE,
      '--remote-debugging-port=' + CDP_PORT,
      '--no-first-run', '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--new-window',
      url
    ], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, url, profile: PROFILE, headful: true };
  } catch (e) { return { ok: false, err: e.message }; }
}

const HEAD = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
};
// 界面文件每次现读现发，必须禁止缓存，否则手机 Safari 会一直吐旧版（旧版没有手机排版）
const NO_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0' };

const PAGE = `<!doctype html><meta charset="utf-8"><title>获客雷达 · 真扫描器</title>
<style>
 body{margin:0;background:#05070d;color:#e8f4ff;font:13px/1.7 "JetBrains Mono",Consolas,"Microsoft YaHei",monospace}
 .w{max-width:820px;margin:0 auto;padding:34px 24px}
 h1{font-size:15px;letter-spacing:.22em;color:#00e5ff;margin:0 0 6px;font-weight:600}
 .s{font-size:11px;color:rgba(232,244,255,.45);margin-bottom:20px}
 table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px}
 th,td{text-align:left;padding:7px 9px;border-bottom:1px dashed rgba(0,229,255,.12)}
 th{font-size:10px;letter-spacing:.1em;color:rgba(232,244,255,.4);font-weight:400}
 .ok{color:#00e5ff}.warn{color:#ffb020}.bad{color:#ff3d81}
 input{background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.3);color:#e8f4ff;padding:6px 9px;font:inherit;width:100%}
 button{background:#00e5ff;color:#041018;border:0;padding:7px 14px;font:inherit;font-weight:700;cursor:pointer;margin-top:8px}
 pre{background:rgba(0,0,0,.4);border:1px solid rgba(0,229,255,.12);padding:10px;height:280px;overflow:auto;font-size:11.5px;white-space:pre-wrap}
 .tip{font-size:11px;color:rgba(232,244,255,.55);line-height:1.95;margin-top:16px;border-left:2px solid rgba(0,229,255,.5);padding-left:12px}
</style>
<div class="w">
 <h1>SCANNER · 真扫描器</h1>
 <div class="s">用你自己的浏览器打开公开搜索页，只读标题 / 链接 / 作者 / 时间</div>
 <table id="pf"><thead><tr><th>平台</th><th>状态</th><th>说明</th></tr></thead><tbody></tbody></table>
 <div style="display:flex;gap:8px"><input id="q" placeholder="搜什么，比如：小程序 报价 外包" value="小程序 报价 外包">
 <button onclick="go()" style="white-space:nowrap">扫一遍</button></div>
 <pre id="out">等待开始…</pre>
 <div class="tip">
  · 贴吧、B站 公开搜索页直接能拿；知乎/小红书/抖音/X 要先在「登录态检测器」里用专用窗口登录一次<br>
  · 遇到验证码/安全验证，程序会停下来提示你手动过，不会硬刷<br>
  · 页面上只会打开搜索页，不会点开发帖、不发消息
 </div>
</div>
<script>
const PFS={tieba:'贴吧',bili:'B站',zhihu:'知乎',xhs:'小红书',douyin:'抖音',x:'X'};
const tb=document.querySelector('#pf tbody');
tb.innerHTML=Object.keys(PFS).map(k=>'<tr id="r-'+k+'"><td>'+PFS[k]+'</td><td class="s0">待测</td><td class="m0" style="color:rgba(232,244,255,.4)">—</td></tr>').join('');
const out=document.getElementById('out');
function log(s){out.textContent+=s+'\\n';out.scrollTop=out.scrollHeight;}
function setState(k,state,msg){
  const r=document.getElementById('r-'+k); if(!r)return;
  const st=r.children[1], m=r.children[2];
  st.textContent=state; m.textContent=msg||'';
  st.className = state==='ok'?'ok':(state==='run'?'':(state==='needLogin'||state==='needVerify'?'warn':'bad'));
}
function go(){
  const q=document.getElementById('q').value.trim();
  out.textContent='';
  const es=new EventSource('/scan?query='+encodeURIComponent(q)+'&kws='+encodeURIComponent(q)+'&platforms='+Object.keys(PFS).join(',')+'&pace=normal');
  es.onmessage=e=>{
    let d;try{d=JSON.parse(e.data)}catch(_){return}
    if(d.evt==='log')log(d.msg)
    if(d.evt==='status')setState(d.platform,d.state,d.msg)
    if(d.evt==='lead')log('  + ['+PFS[d.data.platform]+'] '+d.data.title.slice(0,40))
    if(d.evt==='done'){log('DONE '+JSON.stringify(d.data.stats||{}));es.close()}
  };
  es.onerror=()=>{log('连接断了');es.close()};
}
</script>`;

function sseHead(res) {
  res.writeHead(200, Object.assign({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  }, HEAD));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') { res.writeHead(204, HEAD); return res.end(); }

  if (u.pathname === '/') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, NO_CACHE, HEAD));
    return res.end(PAGE);
  }

  if (u.pathname === '/health') {
    let cdp = false;
    try { cdp = !!(await cdpVersion()); } catch (_) {}
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
    return res.end(JSON.stringify({ ok: true, cdp, profile: PROFILE, dataDir: DATA_DIR, port: PORT, platforms: Object.keys(buildRegistry().adapter),
      browser: BROWSER.name, browserPath: CHROME, browserErr: BROWSER.err || null }));
  }

  // 主界面直接由本服务托管，省得拿 file:// 打开还要跟 18766 跨域打交道
  if (u.pathname === '/app') {
    if (!fs.existsSync(HUD_FILE)) {
      res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, HEAD));
      return res.end('找不到界面文件：' + HUD_FILE);
    }
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, NO_CACHE, HEAD));
    return res.end(fs.readFileSync(HUD_FILE, 'utf8'));
  }

  if (u.pathname === '/session') {
    let body = {};
    if (req.method === 'POST') {
      body = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (_) { r({}); } }); });
    }
    try {
      const j = await probeSession(body.platforms);
      res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
      return res.end(JSON.stringify(j));
    } catch (e) {
      res.writeHead(500, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
      return res.end(JSON.stringify({ platforms: {}, source: 'none', warn: e.message }));
    }
  }

  if (u.pathname === '/open') {
    const body = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (_) { r({}); } }); });
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
    return res.end(JSON.stringify(await openLoginWindow(body.platform)));
  }

  // 存档：历史不吊在浏览器 localStorage 上，落成本机文件，换浏览器/换入口都还在
  if (u.pathname === '/store') {
    if (req.method === 'POST') {
      const body = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 8e6) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (_) { r({}); } }); });
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        if (Array.isArray(body.leads)) fs.writeFileSync(STORE_L, JSON.stringify(body.leads));
        if (Array.isArray(body.runs)) fs.writeFileSync(STORE_R, JSON.stringify(body.runs));
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify({ ok: true, leads: (body.leads || []).length, runs: (body.runs || []).length }));
      } catch (e) {
        res.writeHead(500, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify({ ok: false, err: e.message }));
      }
    }
    const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || []; } catch (_) { return []; } };
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
    return res.end(JSON.stringify({ leads: read(STORE_L), runs: read(STORE_R) }));
  }

  // 每日巡检设置：GET 读、POST 合并写
  if (u.pathname === '/settings') {
    if (req.method === 'POST') {
      const body = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (_) { r({}); } }); });
      try {
        const j = writeSettings(body);
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify(Object.assign({ ok: true }, j)));
      } catch (e) {
        res.writeHead(500, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify({ ok: false, err: e.message }));
      }
    }
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
    return res.end(JSON.stringify(readSettings()));
  }

  // 把本机日常 Chrome 的登录态搬进专用 profile（Chrome 必须完全关闭，否则 cookie 库被独占锁）
  if (u.pathname === '/import-cookies') {
    const SRC = pickUserData();
    const out = { ok: false, from: SRC.dir, browser: SRC.name, to: PROFILE, platforms: {} };
    try {
      if (await cdpVersion()) {
        out.needClose = 'leadradar-chrome';
        out.msg = '专用浏览器还开着，先把那个窗口全部关掉再点导入';
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify(out));
      }
      const srcCookies = path.join(SRC.dir, 'Default', 'Network', 'Cookies');
      const srcState = path.join(SRC.dir, 'Local State');
      if (!fs.existsSync(srcCookies) || !fs.existsSync(srcState)) {
        const br = BROWSER.name || 'Chrome';
        out.msg = '找不到本机 ' + (SRC.name || br) + ' 的 Default 配置（路径：' + SRC.dir + '）。先正常打开一次 ' + br + ' 登录各平台，再回来导入';
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify(out));
      }
      // 试探锁：浏览器开着时这里会失败
      try { fs.closeSync(fs.openSync(srcCookies, 'r')); }
      catch (e) {
        out.needClose = 'chrome';
        out.msg = '你自己的 ' + (SRC.name || 'Chrome') + ' 还开着，它把 cookie 库锁死了。全部关掉（含后台进程）后再点一次导入';
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
        return res.end(JSON.stringify(out));
      }

      const dstNet = path.join(PROFILE, 'Default', 'Network');
      fs.mkdirSync(dstNet, { recursive: true });
      const cp = (s, d) => { if (fs.existsSync(s)) fs.copyFileSync(s, d); };
      cp(srcState, path.join(PROFILE, 'Local State'));
      ['Cookies', 'Cookies-wal', 'Cookies-shm'].forEach(f => cp(path.join(SRC.dir, 'Default', 'Network', f), path.join(dstNet, f)));
      // 书签/偏好不搬，只搬要用的两样
      out.ok = true;

      try {
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(path.join(dstNet, 'Cookies'), { readOnly: true });
        const rows = db.prepare('select host_key,name from cookies').all();
        db.close();
        const NAMES = { xhs: 'web_session', douyin: 'sessionid_ss', douyin2: 'sessionid', zhihu: 'z_c0', bili: 'SESSDATA', tieba: 'BDUSS', x: 'auth_token' };
        const hit = (hk, n) => rows.some(r => r.host_key.includes(hk) && r.name === n);
        out.platforms = {
          xhs: hit('xiaohongshu', 'web_session'),
          douyin: hit('douyin', 'sessionid_ss') || hit('douyin', 'sessionid'),
          zhihu: hit('zhihu', 'z_c0'),
          bili: hit('bilibili', 'SESSDATA'),
          tieba: hit('baidu', 'BDUSS'),
          x: hit('x.com', 'auth_token')
        };
        out.cookieCount = rows.length;
        out.msg = '搬完了，共 ' + rows.length + ' 条 cookie。打开扫描或检测器看看登录态认不认';
      } catch (e) {
        out.msg = '文件搬过去了，但读 cookie 名单失败：' + e.message + '（新版浏览器 cookie 有加密，打开浏览器实测一下）';
      }
    } catch (e) {
      out.msg = '导入失败：' + e.message;
    }
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, HEAD));
    return res.end(JSON.stringify(out));
  }

  if (u.pathname === '/scan') {
    const q = u.searchParams.get('query') || '小程序 报价';
    const kws = (u.searchParams.get('kws') || q).split(',').map(s => s.trim()).filter(Boolean).slice(0, 8);
    const REG = buildRegistry().adapter;
    const platforms = (u.searchParams.get('platforms') || 'tieba,bili').split(',').map(s => s.trim()).filter(k => REG[k]);
    const pace = u.searchParams.get('pace') || 'normal';
    const maxKw = Math.max(1, Math.min(6, Number(u.searchParams.get('maxKw') || 4)));

    sseHead(res);
    const emit = (evt, data, level) => {
      const payload = { evt, ...(evt === 'log' ? { msg: data, level: level || 'i' } : { data }) };
      if (evt === 'status') { Object.assign(payload, data); delete payload.data; }
      res.write('data: ' + JSON.stringify(payload) + '\n\n');
    };
    const hb = setInterval(() => res.write(': keep\n\n'), 15000);
    emit('log', '收到任务：' + q + '（' + platforms.length + ' 平台 / ' + kws.length + ' 词）');
    runJob({ query: q, kws, platforms, pace, maxKw, adapter: REG }, emit)
      .catch(e => emit('log', '任务失败：' + e.message, 'w'))
      .finally(() => { clearInterval(hb); try { res.end(); } catch (_) {} });
    req.on('close', () => clearInterval(hb));
    return;
  }

  res.writeHead(404, Object.assign({ 'Content-Type': 'application/json' }, HEAD));
  res.end(JSON.stringify({ error: 'not found' }));
});

server.listen(PORT, HOST, () => {
  console.log('[scan] http://' + (HOST === '0.0.0.0' ? '127.0.0.1' : HOST) + ':' + PORT + '  listen=' + HOST + '  profile=' + PROFILE);
  if (process.argv.includes('--open')) {
    execFile('cmd', ['/c', 'start', '', 'http://127.0.0.1:' + PORT + '/app'], () => {});
  }
});
server.on('error', e => { console.log('[scan] 启动失败：' + e.message); process.exit(1); });
