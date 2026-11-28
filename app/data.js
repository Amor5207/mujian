import { get } from './api.js';

/* ── helpers ── */
export function sid(x) { return (x && (x.id || x.seriesId)) || ''; }
export function thumb(url, w, h) {
  if (!url) return url;
  return String(url).replace(/~[^/]*$/, '~tplv-shrink:' + (w || 360) + ':' + (h || 480) + '.image');
}
export function dedupe(list, seen) {
  var out = [], own = seen || new Set();
  (list || []).forEach(function (x) { var k = sid(x); if (!k || own.has(k)) return; own.add(k); out.push(x); });
  return out;
}
export function plays(n) {
  n = +n || 0; if (!n) return '';
  if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, '') + ' 亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万';
  return String(n);
}
export function tags(x, n) {
  var t = String((x && (x.category || x.tag)) || '').split(/[,，、\s]+/).filter(Boolean);
  var out = [], s = new Set();
  t.forEach(function (v) { if (s.has(v) || v.length > 6) return; s.add(v); out.push(v); });
  return out.slice(0, n || 3);
}

/* ── request queue (keeps the backend cosy) + GET cache ── */
var inflight = new Map(), cache = new Map(), ages = new Map(), queue = [], ACTIVE = 0, MAX = 7;
/* payloads worth keeping across reloads and back-navigation (same tab = same session) */
var PERSIST = { '/home': 6e5 }, SK = 'mj.c:';
function persist(key, d) { try { sessionStorage.setItem(SK + key, JSON.stringify({ t: ages.get(key), d: d })); } catch (e) {} }
(function seed() {
  try {
    for (var i = sessionStorage.length - 1; i >= 0; i--) {
      var k = sessionStorage.key(i); if (!k || k.indexOf(SK) !== 0) continue;
      var o = null; try { o = JSON.parse(sessionStorage.getItem(k)); } catch (e) {}
      var path = k.slice(SK.length).split('?')[0];
      if (!o || !PERSIST[path] || Date.now() - o.t > PERSIST[path]) { sessionStorage.removeItem(k); continue; }
      cache.set(k.slice(SK.length), o.d); ages.set(k.slice(SK.length), o.t);
    }
  } catch (e) {}
})();
export function cacheAge(path) { var a = 0; ages.forEach(function (v, k) { if (k.indexOf(path + '?') === 0) a = Math.max(a, v); }); return a ? Date.now() - a : Infinity; }
function pump() {
  while (ACTIVE < MAX && queue.length) { var job = queue.shift(); ACTIVE++; job(function () { ACTIVE--; pump(); }); }
}
export function fetchJSON(path, query, opt) {
  var noCache = path === '/history' || (opt && opt.cache === false);
  var key = path + '?' + JSON.stringify(query || {});
  if (!noCache && cache.has(key)) return Promise.resolve(cache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  var p = new Promise(function (resolve, reject) {
    (opt && opt.urgent ? queue.unshift : queue.push).call(queue, function (done) {
      get(path, query).then(function (d) {
        done();
        if (!noCache || PERSIST[path]) { cache.set(key, d); ages.set(key, Date.now()); if (PERSIST[path]) persist(key, d); }
        resolve(d);
      }, function (e) { done(); reject(e); });
    });
    pump();
  }).finally(function () { inflight.delete(key); });
  inflight.set(key, p);
  return p;
}
export function clearCache() { cache.clear(); }

/* ── paged feed ──
   pick(d) → { items, next, more, session, cell }
   warm(n) loads n pages in parallel (cursor = first + i·step)
   more_() loads the page after the last one received                       */
export function Feed(path, pick, opt) {
  opt = opt || {};
  var first = opt.first || 0;
  var f = {
    path: path, pick: pick, extra: Object.assign({}, opt.extra), cursorKey: opt.cursorKey || 'offset',
    items: [], seen: new Set(), res: new Map(), pending: new Map(),
    next: first, more: true, step: opt.step || 0, session: opt.session || '', cell: opt.cell || '',
    listeners: [], error: null, seq: !!opt.sequential
  };
  f.on = function (cb) { f.listeners.push(cb); return function () { f.listeners = f.listeners.filter(function (x) { return x !== cb; }); }; };
  function emit() {
    var out = [], ks = Array.from(f.res.keys()).sort(function (a, b) { return a - b; });
    ks.forEach(function (k) { (f.res.get(k).items || []).forEach(function (x) { out.push(x); }); });
    f.seen = new Set(); f.items = dedupe(out, f.seen);
    var last = ks.length ? f.res.get(ks[ks.length - 1]) : null;
    if (last) {
      var n = last.next;
      f.next = (n === undefined || n === null) ? ks[ks.length - 1] + (f.step || ((last.items || []).length || 10)) : n;
      f.more = last.more !== false && (last.items || []).length > 0 && f.next !== -1;
    }
    f.listeners.slice().forEach(function (cb) { try { cb(f); } catch (e) {} });
  }
  f.load = function (cursor) {
    if (f.res.has(cursor)) return Promise.resolve(f.res.get(cursor));
    if (f.pending.has(cursor)) return f.pending.get(cursor);
    var q = Object.assign({}, f.extra);
    q[f.cursorKey] = cursor;
    if (f.session) q.session = f.session;
    var p = fetchJSON(f.path, q).then(function (d) {
      var r = f.pick(d); r.items = r.items || [];
      f.res.set(cursor, r);
      if (r.session) f.session = r.session;
      if (r.cell) f.cell = r.cell;
      f.pending.delete(cursor);
      emit();
      return r;
    }).catch(function (e) { f.error = e; f.pending.delete(cursor); emit(); throw e; });
    f.pending.set(cursor, p);
    return p;
  };
  f.warm = function (n) {
    return f.load(first).then(function (r) {
      if (!f.step) f.step = (r && typeof r.next === 'number' && r.next > first) ? r.next - first : ((r && r.items && r.items.length) || 10);
      if (f.seq) {                                /* one chain: the upstream repeats itself when paged in parallel */
        var chain = Promise.resolve();
        for (var j = 1; j < n; j++) (function () { chain = chain.then(function () { return f.more_().catch(function () { return null; }); }); })();
        return chain;
      }
      var rest = [];
      for (var i = 1; i < n; i++) { (function (c) { rest.push(f.load(c).catch(function () { return null; })); })(first + i * f.step); }
      return Promise.all(rest);
    });
  };
  f.more_ = function () {
    if (!f.more || f.next === undefined || f.next === -1) return Promise.resolve(null);
    return f.load(f.next).catch(function () { return null; });
  };
  return f;
}

/* feed factories */
export function forYouFeed(home) {
  var fy = (home && home.forYou) || {};
  var f = Feed('/foryou', function (d) { var p = d.page || d; return { items: p.items || [], next: p.next, more: p.more, session: d.session, cell: d.cell }; },
    { extra: { channel: '', cell: fy.cell || home.cell || '' }, session: fy.session || home.session || '', step: 6, sequential: true });
  if (fy.items && fy.items.length) {
    f.res.set(0, { items: fy.items, next: fy.next, more: fy.more, session: fy.session, cell: fy.cell });
    f.next = fy.next; f.more = fy.more !== false; f.items = dedupe(fy.items, f.seen); f.seen = new Set(f.items.map(sid));
  }
  return f;
}
export function rankFeed(board, extra) {
  return Feed('/rank', function (d) { return { items: d.items || [], next: d.next, more: d.more, session: d.session }; }, { extra: Object.assign({ board: board }, extra || {}) });
}
export function categoryFeed(q) {
  return Feed('/category', function (d) { return { items: d.items || [], next: d.next, more: d.more, session: d.session }; }, { extra: q });
}
export function searchFeed(q) {
  return Feed('/search', function (d) { return { items: d.items || [], next: (d.page || 1) + 1, more: d.more !== false }; }, { extra: { q: q }, first: 1, step: 1, cursorKey: 'page' });
}

/* standard sets */
export var BOARD_IDS = ['ranklist_hot_play_sc', 'ranklist_new_rank_sc', 'ranklist_hot_search_sc', 'ranklist_chase_update', 'ranklist_prestige', 'ranklist_must_watch', 'ranklist_followed', 'ranklist_hot_sc'];
export var BOARD_FALLBACK = { ranklist_hot_sc: '推荐榜', ranklist_hot_play_sc: '热播榜', ranklist_prestige: '臻果榜', ranklist_new_rank_sc: '新剧榜', ranklist_hot_search_sc: '热搜榜', ranklist_chase_update: '追更榜', ranklist_must_watch: '必看榜', ranklist_followed: '收藏榜' };
export var TYPES = [{ id: 'human', label: '真人剧' }, { id: 'comic_series_rank', label: '漫剧' }, { id: 'ai_playlet', label: 'AI 剧' }];
