export function voiceSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
export function startVoice(onText, onEnd) {
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  var rec = new SR();
  rec.lang = 'zh-CN'; rec.interimResults = false; rec.maxAlternatives = 1;
  rec.onresult = function (e) { try { onText(e.results[0][0].transcript); } catch (x) {} };
  rec.onerror = function () { onEnd && onEnd(); };
  rec.onend = function () { onEnd && onEnd(); };
  try { rec.start(); } catch (e) { onEnd && onEnd(); return null; }
  return rec;
}
var STOP = { '怎么': 1, '什么': 1, '可以': 1, '没有': 1, '就是': 1, '已经': 1, '如果': 1, '的': 1, '了': 1, '和': 1, '是': 1, '在': 1, '我': 1, '你': 1, '他': 1, '她': 1, '它': 1, '们': 1, '这': 1, '那': 1, '一个': 1, '一部': 1, '故事': 1, '剧情': 1, '开始': 1, '之后': 1, '然后': 1, '自己': 1, '为了': 1, '但是': 1, '因为': 1, '所以': 1 };
export function summarize(text) {
  if (!text) return '';
  var parts = String(text).split(/[。！？!?\n]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 6; });
  if (parts.length <= 2) return text;
  var freq = {};
  parts.forEach(function (s) { for (var i = 0; i < s.length - 1; i++) { var w = s.substr(i, 2); if (STOP[w]) continue; freq[w] = (freq[w] || 0) + 1; } });
  var scored = parts.map(function (s, idx) {
    var sc = 0; for (var i = 0; i < s.length - 1; i++) { var w = s.substr(i, 2); if (freq[w]) sc += freq[w]; }
    return { s: s, sc: sc / Math.sqrt(s.length), idx: idx };
  });
  scored.sort(function (a, b) { return b.sc - a.sc; });
  var pick = scored.slice(0, 2).sort(function (a, b) { return a.idx - b.idx; });
  return pick.map(function (x) { return x.s; }).join('。') + '。';
}
export function evidence(tags, text) {
  var t = String(text || '');
  return (tags || []).map(function (tag) {
    var full = t.indexOf(tag) >= 0, part = false;
    for (var i = 0; i + 2 <= tag.length && !part; i++) if (t.indexOf(tag.substr(i, 2)) >= 0) part = true;
    return { tag: tag, hit: full ? 2 : (part ? 1 : 0) };
  }).sort(function (a, b) { return b.hit - a.hit; });
}
export function logline(text) {
  var s = String(text || '').replace(/\s+/g, ''), m = s.match(/^(.{10,56}?[。！？!?])/);
  if (m) return m[1];
  var c = s.match(/^(.{8,42}?[，,；;])/);
  return c ? c[1].replace(/[，,；;]$/, '。') : s.slice(0, 44);
}
/* extract local story highlights / tropes from synopsis without external API */
var MOTIFS = [
  { key: '身份反转', rx: /反转|底牌|隐姓埋名|大佬|真相|身份|马甲/ },
  { key: '双强联手', rx: /联手|并肩|交锋|试探|双强|博弈/ },
  { key: '高能逆袭', rx: /逆袭|崛起|改写|归来|重登|缔造|力挽狂澜/ },
  { key: '悬疑探案', rx: /奇案|线索|阴谋|失踪|真相|验尸|抽丝剥茧|秘匣/ },
  { key: '高糖甜宠', rx: /闪婚|甜宠|宠|告白|温柔|火花|先婚后爱/ },
  { key: '宿命重生', rx: /重生|回到|前世|三百年|时间|遗憾/ },
  { key: '权谋大局', rx: /朝堂|权谋|豪门|财团|东厂|宗门|御窑/ },
  { key: '治愈共鸣', rx: /治愈|书店|温暖|挽回|敬仰|初心/ }
];
export function highlights(text) {
  var s = String(text || '');
  return MOTIFS.filter(function (m) { return m.rx.test(s); }).map(function (m) { return m.key; }).slice(0, 4);
}
export function watchPlan(n) {
  n = +n || 0;
  if (!n) return { tier: '待定档', badge: '即将上映', hours: '—', days: 0, desc: '开播后可按集追看' };
  var hrs = Math.max(0.5, Math.round((n * 2.0 / 60) * 10) / 10);
  var days = Math.ceil(n / 20);
  if (n <= 30) return { tier: '短篇精悍', badge: '一夜追完', hours: '约 ' + hrs + ' 小时', days: days, desc: '节奏紧凑，适合晚间一口气看完' };
  if (n <= 60) return { tier: '中篇连播', badge: '周末必追', hours: '约 ' + hrs + ' 小时', days: days, desc: '约 ' + days + ' 天追完，适合周末连刷' };
  if (n <= 90) return { tier: '长篇大戏', badge: '深度入戏', hours: '约 ' + hrs + ' 小时', days: days, desc: '按每天 20 集约 ' + days + ' 天追完' };
  return { tier: '超长史诗', badge: '长线陪伴', hours: '约 ' + hrs + ' 小时', days: days, desc: '体量扎实，按每天 20 集约 ' + days + ' 天追完' };
}
export async function askAI(cfg, question, context) {
  if (!cfg || !cfg.baseUrl) return null;
  var base = cfg.baseUrl.replace(/\/+$/, '');
  var url = /\/chat\/completions$/.test(base) ? base : (base + '/chat/completions');
  var body = {
    model: cfg.model || 'gpt-4o-mini',
    messages: [
      { role: 'system', content: '你是短剧观影助手，基于给出的剧情简介，用简洁中文回答用户，不要编造简介以外的情节。' },
      { role: 'user', content: '剧情简介：' + (context || '') + '\n用户问题：' + question }
    ],
    temperature: 0.6
  };
  var r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'authorization': 'Bearer ' + (cfg.key || '') }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('AI 请求失败 ' + r.status);
  var d = await r.json();
  return (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '';
}
export function rankBySeed(items, seedText) {
  if (!seedText) return items;
  var seed = {}; for (var i = 0; i < seedText.length - 1; i++) { var w = seedText.substr(i, 2); if (!STOP[w]) seed[w] = 1; }
  return items.slice().sort(function (a, b) {
    function sc(x) { var t = (x.title || '') + ' ' + (x.tag || '') + ' ' + (x.intro || ''); var n = 0; for (var i = 0; i < t.length - 1; i++) { if (seed[t.substr(i, 2)]) n++; } return n; }
    return sc(b) - sc(a);
  });
}
