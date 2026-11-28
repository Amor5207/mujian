import { get, post } from './api.js';
import * as G from './gesture.js';

var I = function (d, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 22) + '" height="' + (s || 22) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
var ICON = {
  play: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
  back: I('M15 18l-6-6 6-6', 18),
  chevR: I('M9 18l6-6-6-6', 16),
  close: I('M18 6L6 18M6 6l12 12', 17),
  prev: I('M19 20L9 12l10-8zM5 19V5', 20),
  next: I('M5 4l10 8-10 8zM19 5v14', 20),
  vol: I('M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14', 20),
  mute: I('M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6', 20),
  full: I('M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3', 19),
  hand: I('M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11.5v-7a1.5 1.5 0 0 1 3 0V12M14 12V6.5a1.5 1.5 0 0 1 3 0V13M17 12.5a1.5 1.5 0 0 1 3 1v2.5a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L3.3 15a1.6 1.6 0 0 1 2.7-1.7L8 15.5', 17),
  gauge: I('M4 16a8 8 0 1 1 16 0M12 16l4-5', 15),
  side: I('M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM15 5v14', 17)
};
var SPEEDS = [0.75, 1, 1.25, 1.5, 2];
var GESTURE_HELP = '✋ 播放 · ✊ 暂停 · 左右滑 快退 / 快进 · 👍 下一集';
var RANGE = 50;
var SHUT = -0.05;
var CARD_HOLD = 1200, OPEN_HOLD = 850;
var skipFn = null;
function noop() {}

function fmt(t) { t = Math.max(0, Math.floor(t || 0)); var m = Math.floor(t / 60), s = t % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]); }); }
function epNo(ep, i) { return (ep && ep.index) || (i + 1); }
function cn(n) {
  var d = '零一二三四五六七八九';
  if (n < 10) return d[n];
  if (n < 20) return '十' + (n % 10 ? d[n % 10] : '');
  if (n < 100) return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '');
  return String(n);
}

/* Dual-video theatre player:
   - Auto-advance: NO curtain, instant swap into preloaded video element
   - Manual episode click: smooth red-velvet curtain close -> animated Act Card -> smooth curtain rise (WebGL + CSS fallback)
   - Always-accessible top exit bar + sidebar exit button + Esc + browser Back */
export function openPlayer(d, epIndex, opt) {
  opt = opt || {};
  var detail = d.detail || {}, eps = detail.episodes || [];
  if (!eps.length) { opt.toast && opt.toast('暂无可播放剧集'); return null; }
  var idx = Math.max(0, Math.min(epIndex || 0, eps.length - 1));

  var el = document.createElement('div');
  el.className = 'player'; el.id = 'player'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '播放器');
  el.innerHTML =
    '<div class="pl-stage">' +
      '<div class="pl-amb" id="pamb" aria-hidden="true"></div>' +
      /* Top theater bar at the TOP of the stage */
      '<header class="pl-top">' +
        '<button class="pl-back" id="pback" type="button" aria-label="返回上一页">' + ICON.back + '<span>返回</span></button>' +
        '<div class="ttl" id="pttl"></div>' +
        '<div class="pl-top-r">' +
          '<span class="pl-def" id="pdef"></span>' +
          '<span class="pl-live" id="pgs2"></span>' +
          '<button class="tbtn pl-side-toggle on" id="psideToggle" type="button" aria-label="收起或展开选集">' + ICON.side + '<span>选集</span></button>' +
        '</div>' +
      '</header>' +
      /* Center video frame */
      '<div class="pl-frame" id="plFrame"><div class="pl-main" id="plMain">' +
        '<video class="pl-v" playsinline preload="auto"></video><video class="pl-v" playsinline preload="auto"></video>' +
        '<div class="pl-poster" id="pPoster"><img alt=""></div>' +
        '<div class="pl-load" id="pload" aria-hidden="true"><i></i></div>' +
        '<div class="pl-center" id="pcenter" aria-hidden="true"></div>' +
        '<div class="pl-flash" id="pflash"></div>' +
        '<div class="pl-end" id="pend"></div>' +
        '<div class="pl-gest" id="pgestBox" hidden><video id="gvid" playsinline muted></video><span id="glab">手势</span></div>' +
      '</div></div>' +
      /* Bottom cinema console */
      '<div class="pl-bot" id="pbot">' +
        '<div class="pbar" id="pbar" role="slider" aria-label="播放进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0"><div class="track"><div class="buf" id="pbuf"></div><div class="cur" id="pcur"></div><div class="dot" id="pdot"></div></div><div class="tip" id="ptip">0:00</div></div>' +
        '<div class="pctl">' +
          '<div class="pgrp"><button class="pbtn" id="pprev" aria-label="上一集">' + ICON.prev + '</button>' +
          '<button class="pbtn big" id="ptoggle" aria-label="播放">' + ICON.play + '</button>' +
          '<button class="pbtn" id="pnext" aria-label="下一集">' + ICON.next + '</button></div>' +
          '<span class="ptime" id="ptime">0:00 / 0:00</span>' +
          '<span class="sp"></span>' +
          '<div class="pgrp"><button class="tbtn" id="pspeed">1×</button>' +
          '<button class="tbtn" id="pq">清晰度</button>' +
          '<button class="tbtn" id="pg">' + ICON.hand + '手势</button>' +
          '<div class="pl-vol-wrap"><button class="pbtn" id="pmute" aria-label="静音">' + ICON.vol + '</button><input class="pl-vol-range" id="pvol" type="range" min="0" max="1" step="0.05" value="1" aria-label="音量"></div>' +
          '<button class="pbtn" id="pfull" aria-label="全屏">' + ICON.full + '</button></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<aside class="pl-side" aria-label="剧集信息"><div class="pl-side-in">' +
      '<div class="pl-side-top"><p class="kicker">正在上演 · Now on</p><button class="pl-exit-btn" id="pcloseSide" type="button" aria-label="收起选集面板"><span>收起</span>' + ICON.chevR + '</button></div>' +
      '<h2>' + esc(detail.title || '') + '</h2><p class="sub" id="psub"></p>' +
      '<button class="pl-next" id="plnext" type="button"><img id="plnextimg" alt="" width="60" height="80"><span class="pl-next-info"><b>下一幕</b><small id="plnextep"></small><em class="pl-next-tag" id="plnextTag">待预加载</em></span><span class="go" aria-hidden="true">' + ICON.next + '</span></button>' +
      '<div class="eps-k-row"><p class="kicker">选集</p><span class="num mute-iv" id="pepcount"></span></div><div class="pl-ranges" id="pranges"></div><div class="pl-eps" id="peps"></div>' +
      '<div class="pl-tools"><span class="tbtn" id="pgs">' + ICON.gauge + '准备下一幕…</span></div>' +
      '<p class="pl-keys"><kbd>空格</kbd>播放 · <kbd>←</kbd><kbd>→</kbd>10 秒 · <kbd>N</kbd>下一集 · <kbd>F</kbd>全屏 · <kbd>Esc</kbd>退出</p>' +
    '</div></aside>';

  /* Act card above curtain */
  var act = document.createElement('div');
  act.className = 'pl-act'; act.id = 'plAct'; act.setAttribute('aria-hidden', 'true');
  act.innerHTML = '<span class="k">幕间 · MUJIAN</span><span class="h"></span><span class="n"></span><span class="t">幕</span><small></small><i class="pl-act-go">正在加载片源…</i>';

  /* CSS velvet curtain fallback (used when WebGL fx is unavailable) */
  var fbCurtain = document.createElement('div');
  fbCurtain.className = 'pl-curtain-fb'; fbCurtain.id = 'plCurtainFb'; fbCurtain.setAttribute('aria-hidden', 'true');
  fbCurtain.innerHTML = '<i class="curtain-l"></i><i class="curtain-r"></i>';

  document.body.appendChild(el);
  document.body.appendChild(fbCurtain);
  document.body.appendChild(act);
  document.body.classList.add('lock');

  var $ = function (id) { return document.getElementById(id); };
  var main = $('plMain'), frame = $('plFrame'), bar = $('pbar'), fx = opt.fx, reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var vids = Array.prototype.slice.call(el.querySelectorAll('video.pl-v')), cur = vids[0];
  var info = null, lastReport = 0, idleT = 0, dead = false, gest = null, stream = null, busy = false, gen = 0, timer = 0, guard = 0;
  var speed = 1, autoT = 0, curtainTimers = [], wantPlay = true, FAST_AUTO_MS = 450;
  function other() { return cur === vids[0] ? vids[1] : vids[0]; }
  function toast(m) { opt.toast && opt.toast(m); }
  function addCT(fn, ms) { var t = setTimeout(fn, ms); curtainTimers.push(t); return t; }
  function clearCT() { curtainTimers.forEach(clearTimeout); curtainTimers = []; }

  if (detail.cover) {
    $('pamb').style.backgroundImage = 'url("' + String(opt.thumb(detail.cover, 480, 640)).replace(/"/g, '') + '")';
    $('pPoster').firstElementChild.src = opt.thumb(detail.cover, 720, 1280);
  }
  try { history.pushState({ player: 1, from: location.hash || '#/' }, ''); } catch (e) {}

  /* ── layout: frame hugs the film's aspect ratio ── */
  function fit() {
    if (dead) return;
    main.style.width = '100%'; main.style.height = '100%';
  }

  /* ── chrome ── */
  function label() {
    if (dead || !$('pttl')) return;
    var ep = eps[idx], box = $('peps');
    $('pttl').innerHTML = '<b>' + esc(detail.title || '') + '</b><span class="ep-pill">第 ' + epNo(ep, idx) + ' 集</span>';
    $('psub').textContent = '第 ' + epNo(ep, idx) + ' 集 / 共 ' + eps.length + ' 集' + (info && info.definition ? ' · ' + info.definition : '');
    $('pepcount').textContent = '共 ' + eps.length + ' 集';
    $('pdef').textContent = (info && info.definition) ? info.definition : '';
    var nx = eps[idx + 1];
    if (nx) {
      $('plnext').hidden = false;
      $('plnextimg').src = opt.thumb(detail.cover, 200, 267);
      $('plnextep').textContent = '第 ' + epNo(nx, idx + 1) + ' 集';
    } else {
      $('plnext').hidden = true;
    }
    $('pprev').disabled = idx <= 0; $('pnext').disabled = idx >= eps.length - 1;
    Array.prototype.forEach.call(box.querySelectorAll('.ep'), function (b) {
      var on = +b.dataset.ep === idx;
      b.classList.toggle('on', on); b.classList.toggle('watched', +b.dataset.ep < idx);
      if (on) { b.setAttribute('aria-current', 'true'); box.scrollTop = Math.max(0, b.offsetTop - box.clientHeight * 0.5); } else b.removeAttribute('aria-current');
    });
    Array.prototype.forEach.call(el.querySelectorAll('.pl-ranges button'), function (b) { b.classList.toggle('on', Math.floor(idx / RANGE) === +b.dataset.r); });
  }
  function buildEps() {
    var box = $('peps');
    box.innerHTML = eps.map(function (ep, i) { return '<button class="ep' + (i === idx ? ' on' : '') + (i < idx ? ' watched' : '') + '" data-ep="' + i + '" aria-label="播放第 ' + epNo(ep, i) + ' 集">' + epNo(ep, i) + '</button>'; }).join('');
    var nr = Math.ceil(eps.length / RANGE), r = '';
    for (var k = 0; k < nr && nr > 1; k++) r += '<button data-r="' + k + '"' + (Math.floor(idx / RANGE) === k ? ' class="on"' : '') + '>' + (k * RANGE + 1) + '–' + Math.min(eps.length, (k + 1) * RANGE) + '</button>';
    $('pranges').innerHTML = r;
    Array.prototype.forEach.call(el.querySelectorAll('.pl-ranges button'), function (b) {
      b.addEventListener('click', function () { var t = box.querySelector('.ep[data-ep="' + (+b.dataset.r * RANGE) + '"]'); if (t) box.scrollTo({ top: Math.max(0, t.offsetTop - 8), behavior: reduced ? 'auto' : 'smooth' }); });
    });
  }
  function gearsMenu() {
    return ((info && info.gears) || []).map(function (g) { return { label: esc(g.definition || g.name || ''), sub: (g.codec || '').toUpperCase(), on: info && g.definition === info.definition, run: function () { setQuality(g.definition); } }; });
  }
  function speedMenu() {
    return SPEEDS.map(function (s) { return { label: s + '×', on: s === speed, run: function () { speed = s; cur.playbackRate = s; $('pspeed').textContent = s + '×'; } }; });
  }
  function menu(anchor, items) {
    var old = el.querySelector('.pmenu'); if (old) old.remove();
    if (!items.length) return;
    var m = document.createElement('div'); m.className = 'pmenu'; m.setAttribute('role', 'menu');
    items.forEach(function (it) {
      var b = document.createElement('button'); b.setAttribute('role', 'menuitem');
      b.innerHTML = '<span>' + it.label + '</span>' + (it.on ? '<small>●</small>' : (it.sub ? '<small>' + it.sub + '</small>' : ''));
      if (it.on) b.classList.add('on');
      b.addEventListener('click', function () { m.remove(); it.run(); });
      m.appendChild(b);
    });
    el.querySelector('.pl-stage').appendChild(m);
    var r = anchor.getBoundingClientRect(), sr = el.querySelector('.pl-stage').getBoundingClientRect();
    m.style.right = Math.max(12, sr.right - r.right) + 'px';
    m.style.bottom = (sr.bottom - r.top + 10) + 'px';
  }
  function setLoading(on) { main.classList.toggle('loading', !!on); }
  function ensurePlay() {
    if (dead || !wantPlay) return;
    var p = cur.play();
    if (p && p.catch) {
      p.catch(function (err) {
        if (dead || !wantPlay) return;
        if (err && err.name === 'NotAllowedError') {
          setPlayIcon(); pulse();
        } else if (cur.readyState < 3) {
          setLoading(true);
          cur.addEventListener('canplay', function () { if (!dead && wantPlay && cur.paused && !busy) cur.play().catch(noop); }, { once: true });
        }
      });
    }
  }

  /* ── sources & preloading ── */
  function standby(text, state) {
    if (dead) return;
    var b = $('pgs'), t = $('pgs2'), tag = $('plnextTag');
    if (b) { b.classList.toggle('done', state === 'done'); b.classList.toggle('ready', state === 'ready'); b.innerHTML = ICON.gauge + text; }
    if (t) { t.textContent = text; t.classList.toggle('ready', state === 'ready'); }
    if (tag) { tag.textContent = state === 'ready' ? '已预加载' : (state === 'loading' ? '预加载中…' : text); tag.classList.toggle('ready', state === 'ready'); }
  }
  function arm(i, cb) {
    var my = ++gen, v = other(), fin = false, tm = 0;
    function finish(ok, err) {
      if (fin || dead || my !== gen) return;
      fin = true; clearTimeout(tm);
      v.removeEventListener('canplay', onOk);
      v.removeEventListener('loadeddata', onOk);
      v.removeEventListener('error', onErr);
      cb(ok, err);
    }
    function onOk() { finish(true); }
    function onErr() { finish(false, new Error('视频解码或加载失败')); }
    if (v.dataset.ep === String(i) && v.getAttribute('src') && v._info) {
      if (v.readyState >= 3) return finish(true);
      v.addEventListener('canplay', onOk);
      v.addEventListener('loadeddata', onOk);
      v.addEventListener('error', onErr);
      tm = setTimeout(function () { finish(v.readyState >= 2); }, 6500);
      if (v.readyState < 2) v.load();
      return;
    }
    v.removeAttribute('src'); v._info = null; v.load();
    get('/play', { vid: eps[i].vid, q: opt.quality }).then(function (r) {
      if (dead || my !== gen) return;
      v._info = r; v.preload = 'auto'; v.src = r.src || r.url; v.playbackRate = speed; v.dataset.ep = String(i);
      v.addEventListener('canplay', onOk);
      v.addEventListener('loadeddata', onOk);
      v.addEventListener('error', onErr);
      tm = setTimeout(function () { finish(v.readyState >= 2); }, 6500);
      v.load();
    }).catch(function (e) { finish(false, e); });
  }
  function take() {
    var old = cur;
    cur = other(); info = cur._info || info;
    cur.playbackRate = speed;
    cur.muted = old.muted;
    cur.volume = old.volume;
    cur.classList.add('on'); old.classList.remove('on');
    old.pause(); old.removeAttribute('src'); old._info = null; old.dataset.ep = ''; old.load();
    $('pPoster').classList.toggle('off', cur.readyState >= 2);
    $('pend').classList.remove('on');
    fit(); label(); setPlayIcon(); preloadNext();
  }
  function preloadNext() {
    var j = idx + 1, v = other();
    if (j >= eps.length) return standby('已经是最后一集', 'done');
    if (v.dataset.ep === String(j) && v.getAttribute('src')) {
      if (v.readyState >= 3) standby('下一幕已预加载', 'ready');
      return;
    }
    standby('正在预加载下一幕…', 'loading');
    get('/play', { vid: eps[j].vid, q: opt.quality }).then(function (r) {
      if (dead || idx + 1 !== j) return;
      v._info = r; v.preload = 'auto'; v.src = r.src || r.url; v.dataset.ep = String(j); v.load();
      if (v.readyState >= 3) standby('下一幕已预加载', 'ready');
    }).catch(function () { if (!dead && idx + 1 === j) standby('下一幕待重试', 'done'); });
  }
  function setQuality(q) {
    opt.setQuality && opt.setQuality(q);
    var t = cur.currentTime || 0, wasPaused = cur.paused;
    var old = cur, nxt = other();
    setLoading(true);
    gen++; old.removeAttribute('src'); old.load(); old.dataset.ep = '';
    nxt.removeAttribute('src'); nxt.dataset.ep = ''; nxt.load();
    get('/play', { vid: eps[idx].vid, q: q }).then(function (r) {
      if (dead) return;
      info = r; old._info = r; old.src = r.src || r.url; old.playbackRate = speed; old.dataset.ep = String(idx);
      old.addEventListener('loadedmetadata', function () { try { old.currentTime = Math.min(t, Math.max(0, (old.duration || 0) - 0.3)); } catch (e) {} }, { once: true });
      if (!wasPaused) old.play().catch(noop);
      else setLoading(false);
      label(); preloadNext();
    }).catch(function (e) { setLoading(false); toast('切换清晰度失败：' + e.message); });
  }

  /* i: episode · why: start | auto | curtain · ready(): stage is ready */
  function play(i, why, ready) {
    if (i < 0 || i >= eps.length) return;
    if (why !== 'start') report(true);
    wantPlay = true;
    idx = i; label();
    arm(i, function (ok, err) {
      var v = other();
      if (!v.getAttribute('src') || (!ok && err)) {
        setLoading(false); $('pPoster').classList.add('off');
        showError(err ? err.message : '拿不到这一集的播放源');
        if (ready) ready(true);
        return;
      }
      take();
      if (why === 'start') {
        var s = (opt.startAt != null) ? opt.startAt : ((d.progress && (d.progress.episodeIndex || 0) === i) ? (d.progress.positionMs || 0) / 1000 : 0);
        if (s > 1) try { cur.currentTime = s; } catch (e) {}
      }
      if (why === 'curtain') {
        if (ready) ready(true);
      } else {
        ensurePlay();
        if (ready) ready(true);
      }
    });
  }

  /* Smooth curtain rise ONLY automatically once BOTH minHold elapsed AND episode is loaded */
  function curtainUp(minHold, useFb) {
    var t0 = performance.now(), ok = false, gone = false;
    function go() {
      if (dead || gone || !ok) return;
      var left = minHold - (performance.now() - t0);
      if (left > 0) { addCT(go, left + 24); return; }
      gone = true; clearTimeout(guard); hideAct();
      wantPlay = true;
      ensurePlay();
      if (useFb) {
        fbCurtain.classList.remove('shut');
        addCT(function () { fbCurtain.classList.remove('on'); busy = false; ensurePlay(); }, 860);
      } else if (fx) {
        fx.curtain({ from: SHUT, to: 1, dur: 1.0, block: true, done: function () { busy = false; ensurePlay(); } });
      } else {
        busy = false;
      }
    }
    return function ready() { ok = true; go(); };
  }

  function closeCurtainAndHold(i, onClosed) {
    busy = true;
    clearCT();
    if (fx && !reduced) {
      fx.curtain({
        from: 1, to: SHUT, dur: 0.72, post: 1e9, block: true,
        cue: function () {
          if (dead) return;
          cur.pause(); showAct(i);
          onClosed(false);
        }
      });
    } else {
      fbCurtain.classList.add('on');
      void fbCurtain.offsetWidth;
      fbCurtain.classList.add('shut');
      addCT(function () {
        if (dead) return;
        cur.pause(); showAct(i);
        onClosed(true);
      }, reduced ? 80 : 680);
    }
  }

  function switchEp(i, why) {
    if (i < 0 || i >= eps.length || busy || i === idx) return;
    clearInterval(autoT); $('pend').classList.remove('on');
    wantPlay = true;

    /* Auto-advance: instant without curtain if preloaded / loads within 450ms;
       if loading is slow (>450ms), automatically drop curtain until loaded then auto-open & play! */
    if (why !== 'manual') {
      var v = other();
      var readyNow = (v.dataset.ep === String(i) && v.getAttribute('src') && v._info && v.readyState >= 3);
      if (readyNow) return play(i, 'auto');

      var settled = false, curtainShown = false, upFn = null;
      var slowTimer = addCT(function () {
        if (settled || dead) return;
        curtainShown = true;
        closeCurtainAndHold(i, function (useFb) {
          upFn = curtainUp(CARD_HOLD, useFb);
          guard = setTimeout(function () { upFn && upFn(); }, 8000);
          if (settled) upFn();
        });
      }, FAST_AUTO_MS);

      report(true);
      idx = i; label();
      arm(i, function (ok, err) {
        settled = true;
        clearTimeout(slowTimer);
        var nv = other();
        if (!nv.getAttribute('src') || (!ok && err)) {
          setLoading(false); $('pPoster').classList.add('off');
          showError(err ? err.message : '拿不到这一集的播放源');
          if (curtainShown && upFn) upFn();
          return;
        }
        take();
        if (curtainShown) {
          if (upFn) upFn();
        } else {
          ensurePlay();
        }
      });
      return;
    }

    /* Manual episode selection: ALWAYS animate curtain close -> Act Card -> auto-open when loaded & auto-play */
    closeCurtainAndHold(i, function (useFb) {
      var up = curtainUp(reduced ? 320 : CARD_HOLD, useFb);
      guard = setTimeout(function () { up(); }, 8000);
      play(i, 'curtain', up);
    });
  }
  function showAct(i) {
    var a = act, n = epNo(eps[i], i);
    a.querySelector('.h').textContent = '第';
    a.querySelector('.n').textContent = cn(n);
    a.querySelector('small').textContent = '第 ' + n + ' 集 · 共 ' + eps.length + ' 集';
    a.classList.add('on');
  }
  function hideAct() { act.classList.remove('on'); }

  function report(force) {
    var ep = eps[idx]; if (!ep || !ep.vid) return;
    var pos = Math.round((cur.currentTime || 0) * 1000);
    if (!force && Math.abs(pos - lastReport) < 1500) return;
    lastReport = pos;
    post('/progress', { seriesId: detail.id, vid: ep.vid, title: detail.title || '', cover: detail.cover || '', index: idx, positionMs: pos, episodeCount: eps.length }).catch(function () {});
  }

  /* ── sync ── */
  var preloadRetried = -1;
  function sync() {
    if (dead || !$('pcur')) return;
    var c = cur.currentTime || 0, dur = cur.duration || 0, p = dur ? c / dur * 100 : 0;
    if (c > 0) $('pPoster').classList.add('off');
    if (dur > 0 && c / dur > 0.6 && preloadRetried !== idx) {
      preloadRetried = idx;
      if (idx + 1 < eps.length && other().dataset.ep !== String(idx + 1)) preloadNext();
    }
    if (scrub) return;
    $('pcur').style.width = p + '%'; $('pdot').style.left = p + '%';
    bar.setAttribute('aria-valuenow', Math.round(p)); bar.setAttribute('aria-valuetext', fmt(c) + ' / ' + fmt(dur));
    $('ptime').textContent = fmt(c) + ' / ' + fmt(dur);
    if (cur.buffered && cur.buffered.length) $('pbuf').style.width = (dur ? cur.buffered.end(cur.buffered.length - 1) / dur * 100 : 0) + '%';
  }
  function setPlayIcon() {
    var playing = !cur.paused && !cur.ended;
    $('ptoggle').innerHTML = playing ? ICON.pause : ICON.play; $('ptoggle').setAttribute('aria-label', playing ? '暂停' : '播放');
  }
  var pulseT = 0;
  function pulse() {
    var c = $('pcenter');
    c.innerHTML = cur.paused ? ICON.play : ICON.pause;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
    clearTimeout(pulseT);
    pulseT = setTimeout(function () { if (!dead && $('pcenter')) $('pcenter').classList.remove('show'); }, 600);
  }
  function flash(text, x) {
    var f = $('pflash'); f.textContent = text; f.style.left = (x || 50) + '%'; f.classList.add('show');
    clearTimeout(flash.t); flash.t = setTimeout(function () { f.classList.remove('show'); }, 700);
  }
  function toggle() { if (cur.paused) { wantPlay = true; if (cur.ended) cur.currentTime = 0; ensurePlay(); } else { wantPlay = false; cur.pause(); } pulse(); }
  function wake() {
    el.classList.remove('idle'); clearTimeout(idleT);
    idleT = setTimeout(function () { if (!cur.paused && !cur.ended && !el.querySelector('.pmenu')) el.classList.add('idle'); }, 3200);
  }

  function showError(msg) {
    var e = $('pend');
    e.innerHTML = '<div class="pl-end-in"><span class="kicker">这一幕出了点问题</span><h3>视频加载失败</h3><p>' + esc(msg || '可以换个清晰度再试') + '</p><div class="acts"><button class="btn btn-ivory" id="peretry">重试</button><button class="btn btn-line" id="peq">切换清晰度</button></div></div>';
    e.classList.add('on');
    $('peretry').addEventListener('click', function () { e.classList.remove('on'); play(idx, 'auto'); });
    $('peq').addEventListener('click', function () { menu($('pq'), gearsMenu()); });
  }

  /* End card: auto-advances into preloaded next episode without curtain */
  function nextCard() {
    var e = $('pend'), j = idx + 1, nx = eps[j];
    if (!nx) {
      e.innerHTML = '<div class="pl-end-in"><span class="kicker">全剧终</span><h3>已经看完了</h3><div class="acts"><button class="btn btn-ivory" id="perp">再看一遍</button><button class="btn btn-line" id="peexit">返回详情</button></div></div>';
      e.classList.add('on'); wake();
      $('perp').addEventListener('click', function () { e.classList.remove('on'); switchEp(0, 'manual'); });
      $('peexit').addEventListener('click', function () { close(); });
      return;
    }
    var ready = other().dataset.ep === String(j) && other().readyState >= 2;
    e.innerHTML = '<div class="pl-end-in next"><img src="' + esc(opt.thumb(detail.cover, 200, 267)) + '" alt=""><div><span class="kicker">' + (ready ? '已预加载 · 无缝连播' : '即将连播') + '</span><h3>第 ' + epNo(nx, j) + ' 集</h3><p><b class="num" id="pcd">3</b> 秒后自动上演</p><div class="acts"><button class="btn btn-solid" id="pego">立即播放</button><button class="btn btn-line" id="pecancel">先停一下</button></div></div></div>';
    e.classList.add('on');
    var left = 3, cd = $('pcd');
    $('pego').addEventListener('click', function () { clearInterval(autoT); e.classList.remove('on'); switchEp(j, 'auto'); });
    $('pecancel').addEventListener('click', function () { clearInterval(autoT); e.classList.remove('on'); });
    autoT = setInterval(function () { left--; if (left <= 0) { clearInterval(autoT); switchEp(j, 'auto'); return; } if (cd) cd.textContent = left; }, 1000);
  }

  /* ── video events ── */
  vids.forEach(function (v) {
    v.addEventListener('timeupdate', function () { if (v === cur) sync(); });
    v.addEventListener('progress', function () { if (v === cur) sync(); });
    v.addEventListener('loadedmetadata', function () { if (v === cur) { fit(); sync(); } });
    v.addEventListener('loadeddata', function () { if (v === cur) { setLoading(false); $('pPoster').classList.add('off'); if (wantPlay && cur.paused && !cur.ended && !busy) ensurePlay(); } });
    v.addEventListener('play', function () { if (v !== cur) return; setPlayIcon(); wake(); $('pend').classList.remove('on'); });
    v.addEventListener('canplay', function () {
      if (v !== cur && v.dataset.ep === String(idx + 1)) standby('下一幕已预加载', 'ready');
      if (v === cur) { setLoading(false); $('pPoster').classList.add('off'); if (wantPlay && cur.paused && !cur.ended && !busy) ensurePlay(); }
    });
    v.addEventListener('pause', function () { if (v !== cur) return; setPlayIcon(); wake(); });
    v.addEventListener('waiting', function () { if (v === cur) setLoading(true); });
    v.addEventListener('playing', function () { if (v !== cur) return; setLoading(false); setPlayIcon(); wake(); $('pPoster').classList.add('off'); $('pcenter').classList.remove('show'); });
    v.addEventListener('volumechange', setMuteIcon);
    v.addEventListener('ended', function () { if (v !== cur) return; report(true); setPlayIcon(); wake(); nextCard(); });
    v.addEventListener('error', function () {
      if (v !== cur || !v.getAttribute('src') || dead || busy || act.classList.contains('on')) return;
      setLoading(false); $('pPoster').classList.add('off'); showError('视频加载失败，可以换个清晰度重试');
    });
  });
  function setMuteIcon() { $('pmute').innerHTML = cur.muted || !cur.volume ? ICON.mute : ICON.vol; $('pmute').setAttribute('aria-label', cur.muted ? '取消静音' : '静音'); var pv = $('pvol'); if (pv) pv.value = cur.muted ? 0 : cur.volume; }

  $('ptoggle').addEventListener('click', toggle);
  $('pcenter').addEventListener('click', toggle);
  $('pback').addEventListener('click', function () { close(); });
  $('pcloseSide').addEventListener('click', function () { el.classList.add('side-collapsed'); $('psideToggle').classList.remove('on'); setTimeout(fit, 120); });
  $('pnext').addEventListener('click', function () { switchEp(idx + 1, 'manual'); });
  $('pprev').addEventListener('click', function () { switchEp(idx - 1, 'manual'); });
  $('plnext').addEventListener('click', function () { switchEp(idx + 1, 'manual'); });
  $('pmute').addEventListener('click', function () { cur.muted = !cur.muted; });
  $('pvol').addEventListener('input', function (e) { var v = parseFloat(e.target.value); cur.volume = v; cur.muted = v === 0; });
  $('psideToggle').addEventListener('click', function () {
    el.classList.toggle('side-collapsed');
    var collapsed = el.classList.contains('side-collapsed');
    $('psideToggle').classList.toggle('on', !collapsed);
    setTimeout(fit, 280);
  });
  $('pfull').addEventListener('click', fullscreen);
  $('pspeed').addEventListener('click', function () { menu($('pspeed'), speedMenu()); });
  $('pq').addEventListener('click', function () { menu($('pq'), gearsMenu()); });
  $('pg').addEventListener('click', toggleGesture);
  $('peps').addEventListener('click', function (e) { var b = e.target.closest('.ep'); if (b) switchEp(+b.dataset.ep, 'manual'); });
  window.addEventListener('resize', fit);
  var ro = ('ResizeObserver' in window) ? new ResizeObserver(fit) : null; if (ro) ro.observe(frame);
  document.addEventListener('fullscreenchange', fit);

  function seek(d) { if (!isFinite(cur.duration)) return; cur.currentTime = Math.max(0, Math.min(cur.duration, (cur.currentTime || 0) + d)); sync(); }
  var scrub = false;
  function posAt(e) { var r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); }
  function paintBar(p) { $('pcur').style.width = (p * 100) + '%'; $('pdot').style.left = (p * 100) + '%'; $('ptime').textContent = fmt(p * (cur.duration || 0)) + ' / ' + fmt(cur.duration || 0); }
  bar.addEventListener('pointerdown', function (e) { scrub = true; bar.setPointerCapture(e.pointerId); var p = posAt(e); paintBar(p); if (isFinite(cur.duration)) cur.currentTime = p * cur.duration; });
  bar.addEventListener('pointermove', function (e) {
    var p = posAt(e), tip = $('ptip');
    tip.style.left = (p * 100) + '%'; tip.textContent = fmt(p * (cur.duration || 0));
    if (scrub) { paintBar(p); if (isFinite(cur.duration)) cur.currentTime = p * cur.duration; }
  });
  bar.addEventListener('pointerup', function () { scrub = false; sync(); });
  bar.addEventListener('pointercancel', function () { scrub = false; sync(); });
  bar.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); seek(-10); }
    if (e.key === 'ArrowRight') { e.preventDefault(); seek(10); }
  });

  var lastTap = 0, tapX = 0, tapT = 0;
  main.addEventListener('click', function (e) {
    if (busy || e.target.closest('button,.pbar,.pmenu,.pl-gest,.pl-end')) return;
    var now = Date.now(), x = e.clientX;
    if (now - lastTap < 280 && Math.abs(x - tapX) < 60) {
      clearTimeout(tapT); lastTap = 0;
      var r = main.getBoundingClientRect(), side = (x - r.left) / r.width;
      if (side < 0.34) { seek(-10); flash('−10 秒', 20); } else if (side > 0.66) { seek(10); flash('+10 秒', 80); } else fullscreen();
    } else { lastTap = now; tapX = x; tapT = setTimeout(toggle, 240); }
  });
  function fullscreen() {
    if (document.fullscreenElement) { document.exitFullscreen().catch(function () {}); return; }
    if (el.requestFullscreen) el.requestFullscreen().catch(noop);
  }

  /* ── gesture ── */
  function stopGesture() {
    if (gest) { try { gest.stop(); } catch (e) {} gest = null; }
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    $('pgestBox').hidden = true; $('pg').classList.remove('on', 'wait');
  }
  function toggleGesture() {
    if (gest) { stopGesture(); toast('手势控制已关闭'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('当前环境不支持摄像头');
    $('pg').classList.add('wait');
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false }).then(async function (s) {
      stream = s;
      var box = $('pgestBox'), gv = $('gvid');
      box.hidden = false; gv.srcObject = s; await gv.play();
      gest = await G.createHandGesture(gv, function (g) {
        $('glab').textContent = { palm: '播放', fist: '暂停', thumb: '下一集', 'swipe-left': '快退', 'swipe-right': '快进' }[g] || g;
        if (g === 'palm') cur.play().catch(function () {}); else if (g === 'fist') cur.pause();
        else if (g === 'swipe-right') seek(10); else if (g === 'swipe-left') seek(-10);
        else if (g === 'thumb') switchEp(idx + 1, 'manual');
        wake();
      });
      $('pg').classList.remove('wait'); $('pg').classList.add('on');
      toast('手势已开启：' + GESTURE_HELP);
    }).catch(function (e) { stopGesture(); toast('无法开启摄像头：' + (e.name === 'NotAllowedError' ? '权限被拒绝' : e.message)); });
  }

  /* ── keys ── */
  function keys(e) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    var used = true;
    if (e.code === 'Space' || e.key === 'k') toggle();
    else if (e.key === 'ArrowRight' || e.key === 'l') seek(10);
    else if (e.key === 'ArrowLeft' || e.key === 'j') seek(-10);
    else if (e.key === 'ArrowUp') { cur.volume = Math.min(1, cur.volume + 0.1); cur.muted = false; }
    else if (e.key === 'ArrowDown') { cur.volume = Math.max(0, cur.volume - 0.1); }
    else if (e.key === 'n' || e.key === 'N') switchEp(idx + 1, 'manual');
    else if (e.key === 'p' || e.key === 'P') switchEp(idx - 1, 'manual');
    else if (e.key === 'm' || e.key === 'M') cur.muted = !cur.muted;
    else if (e.key === 'f' || e.key === 'F') fullscreen();
    else if (e.key === 'Escape') { var m = el.querySelector('.pmenu'); if (m) m.remove(); else if (!document.fullscreenElement) close(); }
    else used = false;
    if (used) { e.preventDefault(); wake(); }
  }
  window.addEventListener('keydown', keys, true);
  el.addEventListener('pointermove', wake);
  el.addEventListener('click', function (e) { if (!e.target.closest('.pmenu,#pspeed,#pq')) { var m = el.querySelector('.pmenu'); if (m) m.remove(); } });

  function close(fromHistory) {
    if (dead) return;
    dead = true; gen++;
    report(true);
    clearInterval(timer); clearInterval(autoT); clearTimeout(idleT); clearTimeout(tapT); clearTimeout(flash.t); clearTimeout(guard); clearTimeout(pulseT); clearCT(); skipFn = null; if (ro) ro.disconnect();
    act.remove();
    fbCurtain.remove();
    stopGesture();
    window.removeEventListener('keydown', keys, true); window.removeEventListener('resize', fit); document.removeEventListener('fullscreenchange', fit);
    vids.forEach(function (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} });
    var pos = { ep: idx, t: cur.currentTime || 0 };
    var ours = false; try { ours = !!(history.state && history.state.player); } catch (e) {}
    el.remove(); document.body.classList.remove('lock');
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    if (fx && fx.isBusy()) fx.stop();
    opt.onClose && opt.onClose(pos, !!fromHistory);
    if (!fromHistory && ours) history.back();
  }

  buildEps();
  if (window.innerWidth <= 1079) { el.classList.add('side-collapsed'); $('psideToggle').classList.remove('on'); }
  cur.classList.add('on');
  fit();
  if (fx && !reduced) {
    busy = true; showAct(idx);
    fx.curtain({ from: SHUT, to: SHUT, dur: 0.2, post: 1e9, block: true });
    var openUp = curtainUp(OPEN_HOLD, false);
    guard = setTimeout(function () { openUp(); }, 8000);
    play(idx, 'start', openUp);
  } else if (!reduced) {
    busy = true; showAct(idx);
    fbCurtain.classList.add('on', 'shut');
    var openUpFb = curtainUp(OPEN_HOLD, true);
    guard = setTimeout(function () { openUpFb(); }, 8000);
    play(idx, 'start', openUpFb);
  } else {
    play(idx, 'start');
  }
  setMuteIcon();
  timer = setInterval(function () { if (!cur.paused) report(false); }, 5000);
  wake();
  return { close: close, el: el, video: cur, switchEp: switchEp };
}
