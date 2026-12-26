// LLM 需求识别（OpenAI 兼容接口：DeepSeek / 通义 / 火山 / Ollama / 任意中转）
// 未配置时不上场，由 scoring.mjs 的启发式引擎兜底。

const SYSTEM_PROMPT = `你是「获客雷达」的需求识别器。给你一批来自技术/开发群的聊天发言，逐条判断发言者是不是在表达某种「需要外部服务/工具/人手/学习帮助」的需求，并打分。

评分口径（0~1）：
- 0.6~1.0 hard：明确的需求方。求职外包、定制开发、采购工具、找人做项目、有偿求助、招人合作，且能看出要做什么。
- 0.3~0.6 soft：软信号。泛泛求助、问方案、问价格、吐槽某个痛点、表达想学/想找人带，未必马上成交。
- 0~0.3 noise：水群、纯讨论技术、同行揽客/广告（例如「专业接单，有需要私聊」「低价代做」）、表情、系统消息。

只输出 JSON，不要 markdown 代码块，格式：
{"items":[{"id":"原样返回输入里的 id","score":0.0,"type":"hard|soft|noise","summary":"一句话说清这个人想要什么，不超过40字","budget":"提到的预算/价格，没有留空","deadline":"提到的时间要求，没有留空","contact":"提到的联系方式，没有留空","opener":"如果你是接单方，第一句私聊开场白，口语、不油腻、不超过60字"}]}
必须为输入的每一条都输出一项，id 原样返回。`;

function endpoint(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  return /\/chat\/completions$/.test(b) ? b : b + '/chat/completions';
}

async function chat(settings, messages, { maxTokens = 1600 } = {}) {
  const llm = settings.llm || {};
  const url = endpoint(llm.baseUrl);
  if (!url) throw new Error('未填写模型服务地址');
  const timeout = (llm.timeoutSec || 45) * 1000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (llm.apiKey) headers.Authorization = 'Bearer ' + llm.apiKey;
    const res = await fetch(url, {
      method: 'POST', headers, signal: ctrl.signal,
      body: JSON.stringify({ model: llm.model, temperature: 0.1, messages, max_tokens: maxTokens }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`模型接口返回 ${res.status}：${text.slice(0, 200)}`);
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('模型接口返回的不是 JSON：' + text.slice(0, 120)); }
    const content = data?.choices?.[0]?.message?.content ?? '';
    return { content: typeof content === 'string' ? content : JSON.stringify(content), usage: data.usage || null, model: data.model || llm.model };
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonLoose(text) {
  let t = String(text || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s >= 0 && e > s) t = t.slice(s, e + 1);
  return JSON.parse(t);
}

export async function testConnection(settings) {
  const t0 = Date.now();
  const r = await chat(settings, [
    { role: 'system', content: '你是连通性测试助手，只回复两个字：正常' },
    { role: 'user', content: 'ping' },
  ], { maxTokens: 16 });
  return { ok: true, latencyMs: Date.now() - t0, model: r.model, reply: String(r.content).trim().slice(0, 40) };
}

/** 批量判定：items = [{id, room, sender, text}]，返回 Map(id -> ai 对象) */
export async function llmScoreBatch(settings, items) {
  const user = JSON.stringify({
    messages: items.map(it => ({ id: it.id, group: it.room || '', sender: it.sender || '', text: String(it.text || '').slice(0, 500) })),
  });
  const r = await chat(settings, [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ], { maxTokens: 2400 });
  const obj = parseJsonLoose(r.content);
  const list = Array.isArray(obj) ? obj : (Array.isArray(obj.items) ? obj.items : []);
  const hardT = settings.hardThreshold ?? 0.6, softT = settings.softThreshold ?? 0.3;
  const out = new Map();
  for (const it of list) {
    if (!it || it.id == null) continue;
    let score = Number(it.score);
    if (!Number.isFinite(score)) score = 0;
    if (score > 1) score = score / 100;
    score = Math.max(0, Math.min(1, Math.round(score * 100) / 100));
    let type = String(it.type || '').toLowerCase();
    if (!['hard', 'soft', 'noise'].includes(type)) type = score >= hardT ? 'hard' : (score >= softT ? 'soft' : 'noise');
    // 口径以阈值配置为准，避免模型自报的 type 和 score 打架
    if (type !== 'noise') type = score >= hardT ? 'hard' : (score >= softT ? 'soft' : 'noise');
    out.set(String(it.id), {
      score, type,
      summary: String(it.summary || '').slice(0, 80),
      fields: { budget: it.budget || '', deadline: it.deadline || '', contact: it.contact || '' },
      opener: type === 'noise' ? '' : String(it.opener || '').slice(0, 160),
      engine: 'llm', model: r.model, at: Date.now(),
    });
  }
  return { results: out, usage: r.usage };
}