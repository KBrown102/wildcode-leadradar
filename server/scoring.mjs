// 规则粗筛 + 启发式打分（不调模型的兜底引擎）
// 设计目标：0 成本规则先把水群/表情/系统消息砍掉，只把「可能是需求」的候选送进 AI 判定。

export const RULES = {
  demand: [
    '接单', '外包', '有偿', '付费', '报价', '预算', '定制', '约稿', '代做', '求推荐', '推荐', '找人',
    '谁能', '谁会', '有没有人', '有没有会', '有没有大佬', '求助', '请问', '请教', '怎么', '如何',
    '多少钱', '价格', '收费', '能帮', '帮做', '合作', '招人', '招聘', '兼职', '实习', '谁懂', '哪家',
    '想找', '求带', '大佬', '咨询', '购买', '下单', '做个', '做一个', '搭建', '部署', '开发',
  ],
  tech: [
    'ai', '人工智能', '大模型', '智能体', 'agent', '工作流', '脚本', '插件', '自动化', '游戏', 'unity',
    'ue', 'ue5', '小程序', 'app', '网站', '爬虫', '模型', 'bot', '机器人', 'python', 'node', '编程',
    '代码', '开发', '接口', 'api', '软件', '系统', '工具', '提示词', 'comfyui', 'stable diffusion',
    'gpt', 'claude', 'deepseek', 'cursor', 'vibe', 'vibecoding', '独立游戏', '3d', '渲染', '建模', '切片', '游戏开发',
  ],
  // 同行揽客 / 广告（不是买家需求）
  seller: [
    '专业接单', '接单中', '长期接单', '欢迎咨询', '有需要滴滴', '有需要联系', '滴滴我', '低价', '包过',
    '代写', '刷单', '点赞', '互赞', '互粉', '互助', '打卡', '签到', '教程', '课程', '训练营',
    '领资料', '免费领', '接单啦', '折扣', '优惠', '承接', '代练', '带做', '有单子', '一手资源', '源头', '稳定机场',
  ],
  // 水群/无信息量
  chatter: ['哈哈哈', '哈哈', '呵呵', '嗯嗯', '好的', '谢谢', '收到', '打卡', '签到', '来了', '在吗', '早上好', '晚安', '111', '666', '+1'],
};

const hasAny = (text, words) => {
  const low = text.toLowerCase();
  const hits = [];
  for (const w of words) if (low.includes(w)) hits.push(w);
  return hits;
};

/** 粗筛一条消息。返回 { pass, reasons, hits } */
export function coarseCheck(m, settings = {}) {
  const reasons = [];
  if (m.t && m.t !== 'text') {
    return { pass: false, reasons: [m.t === 'system' ? '系统消息' : (m.t === 'sticker' ? '表情/图片' : '非文本(' + m.t + ')')], hits: [] };
  }
  const raw = (m.text || '').trim();
  if (!raw) return { pass: false, reasons: ['空消息'], hits: [] };
  if (raw.length < 5) return { pass: false, reasons: ['过短'], hits: [] };
  if (/^\[?(群公告|系统消息|群通知)\]?/.test(raw) || /撤回了一条消息|加入了群聊|移出了群聊|拍了拍|修改群名为/.test(raw)) {
    return { pass: false, reasons: ['群公告/系统提示'], hits: [] };
  }
  if (/^https?:\/\/\S+$/.test(raw)) return { pass: false, reasons: ['纯链接'], hits: [] };
  if (/^(.)\1{3,}$/.test(raw)) return { pass: false, reasons: ['刷屏'], hits: [] };

  const demandHits = hasAny(raw, RULES.demand);
  const techHits = hasAny(raw, RULES.tech);
  const sellerHits = hasAny(raw, RULES.seller);
  const chatterHits = hasAny(raw, RULES.chatter);
  const isQ = /[?？]|吗|呢|怎么|如何|有没有|谁能|谁会|求|哪家|哪个|多少钱|能不能|可不可以/.test(raw);
  const hits = [...new Set([...demandHits, ...techHits])];

  // 同行揽客：带揽客词且不是在问问题 → 直接丢
  if (sellerHits.length && !isQ) {
    return { pass: false, reasons: ['揽客/广告:' + sellerHits.slice(0, 2).join(',')], hits };
  }
  // 纯水群
  if (chatterHits.length && raw.length < 12 && !demandHits.length) {
    return { pass: false, reasons: ['水群'], hits };
  }

  if (demandHits.length) {
    reasons.push('需求词:' + demandHits.slice(0, 3).join('/'));
    if (isQ) reasons.push('问句');
    if (techHits.length) reasons.push('技术词:' + techHits.slice(0, 2).join('/'));
    return { pass: true, reasons, hits };
  }
  if (isQ && techHits.length) {
    reasons.push('问句', '技术词:' + techHits.slice(0, 2).join('/'));
    return { pass: true, reasons, hits };
  }
  if (isQ) {
    reasons.push('问句');
    return { pass: true, reasons, hits };
  }
  return { pass: false, reasons: ['未命中需求词'], hits };
}

const round2 = n => Math.round(n * 100) / 100;
const clip = (s, n) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function extractFields(text) {
  const budget = (text.match(/预算[^，。,.!?\n]{0,14}/) || text.match(/\d+(?:\.\d+)?\s*(?:元|块钱|块|k|K|w|W|万|千|rmb|RMB)/) || [''])[0];
  const deadline = (text.match(/(今天|明天|后天|本周|这周|下周|月底|月初|尽快|加急|马上|周末|这几天|近期)/) || [''])[0];
  const contact = (text.match(/(?:微信|vx|VX|v信|wx|QQ|qq|电话|手机)[:：\s]*([A-Za-z0-9_\-]{5,})/) || ['', ''])[1];
  return { budget, deadline, contact };
}

function buildOpener(m, kind, snip) {
  const room = m.roomName || '群里';
  if (kind === 'hard') {
    return `你好，在「${room}」看到你发的消息（${snip}）。这块我们做过类似的项目，想了解下具体需求和进度，方便的话聊两句？`;
  }
  return `你好，在「${room}」看到你在问「${snip}」，我们这边做这块比较多，有需要可以问我，不打扰的话简单聊两句？`;
}

/** 启发式打分：输出和 LLM 一致的 ai 对象结构 */
export function heuristicScore(m, settings = {}) {
  const raw = clip(m.text, 2000);
  const demandHits = hasAny(raw, RULES.demand);
  const techHits = hasAny(raw, RULES.tech);
  const sellerHits = hasAny(raw, RULES.seller);
  const chatterHits = hasAny(raw, RULES.chatter);

  const hasNeed = /我(想|要|需要|这边|们|有个)|我想|想要|需要|有没有|谁能|谁会|哪位|找人|求推荐|求带|求助|请教|请问|大佬|能不能|可不可以|帮(我|忙|做)|有没有人/.test(raw);
  const hasDirect = /外包|有偿|付费|预算|报价|定制|约稿|代做|招人|招聘|兼职|合作|做一个|做个|搭建|部署|接单|开发|推荐/.test(raw);
  const askPrice = /多少钱|怎么收费|收费|价格|报价|预算/.test(raw);
  const isQ = /[?？]|吗|呢|怎么|如何|有没有|谁能|谁会|求|哪家|哪个|多少钱|能不能|可不可以/.test(raw);
  const urgent = /急|尽快|今天|明天|本周|这周|下周|月底|马上|加急|周末/.test(raw);
  const isAnswering = (/^@|你(直接|可以|让|就|把)|直接去|就行|就好|按照/.test(raw)) && !/我(想|要|需要)/.test(raw);
  const sellIntent = /怎么卖|能卖|收点钱|变现|有人要吗|出售|代卖|怎么变现/.test(raw);

  let score = 0;
  if (hasDirect) score += 0.28;
  if (hasNeed) score += 0.14;
  if (askPrice) score += 0.14;
  if (urgent) score += 0.05;
  if (techHits.length) score += techHits.length > 1 ? 0.1 : 0.06;
  if (isQ) score += 0.04;
  if (raw.length >= 18) score += 0.03;
  if (sellerHits.length) score -= 0.3;
  if (chatterHits.length) score -= 0.15;
  if (isAnswering) score -= 0.25;
  if (sellIntent) score -= 0.22;
  // 只有泛问句、没有需求/价格/自己的诉求，压一档
  if (!hasNeed && !hasDirect && !askPrice) score = Math.min(score, 0.32);
  score = Math.max(0, Math.min(0.95, score));
  score = round2(score);

  const hardT = settings.hardThreshold ?? 0.6;
  const softT = settings.softThreshold ?? 0.3;
  const kind = score >= hardT ? 'hard' : (score >= softT ? 'soft' : 'noise');
  const fields = extractFields(raw);
  const snip = clip(raw, 26);
  const summary = `${m.roomName || '群聊'} · ${m.senderName || '群友'}：${clip(raw, 48)}`;
  return {
    score, type: kind, summary,
    fields,
    opener: kind === 'noise' ? '' : buildOpener(m, kind, snip),
    engine: 'heuristic', at: Date.now(),
  };
}