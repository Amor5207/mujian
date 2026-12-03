import { get, post } from './api.js';
import * as AI from './ai.js';
import { createStage, createFx, loadTexture } from './stage.js';
import { sid, thumb, dedupe, plays, tags, fetchJSON, forYouFeed, rankFeed, categoryFeed, searchFeed, BOARD_FALLBACK, TYPES, cacheAge } from './data.js';
import { openPlayer } from './player.js';

/* ───────────────── state ───────────────── */
var app = document.getElementById('app'), toastEl = document.getElementById('toast'), modalEl = document.getElementById('modal');
var RM = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
var NOGL = /[?&]nogl=1/.test(location.search);
var PHONE = false;
var stage = NOGL ? null : createStage(document.getElementById('glStage'));
var fx = NOGL ? null : createFx(document.getElementById('glFx'));
if (!stage) document.documentElement.classList.add('nogl');

function defSettings() { return { quality: '720p', ai: { baseUrl: '', key: '', model: '' } }; }
function loadSettings() { try { var o = JSON.parse(localStorage.getItem('mj.settings') || '{}'); return Object.assign(defSettings(), o, { ai: Object.assign(defSettings().ai, o.ai || {}) }); } catch (e) { return defSettings(); } }
function saveSettings() { try { localStorage.setItem('mj.settings', JSON.stringify(S.settings)); } catch (e) {} }

var S = { me: { loggedIn: false }, caps: {}, opts: null, hist: [], feed: null, boards: {}, rankFeeds: {}, types: {}, settings: loadSettings(), view: '', token: 0, player: null, open: null, currentHash: '' };
var COVER = new Map(), META = new Map(), TITLES = new Map();
var hero = null;

/* ───────────────── tiny helpers ───────────────── */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]); }); }
function pad2(n) { n = +n || 0; return n < 10 ? '0' + n : String(n); }
function $(id) { return document.getElementById(id); }
function remember(x) {
  var id = sid(x); if (!id) return x;
  if (x.cover) COVER.set(id, x.cover);
  if (x.title) TITLES.set(id, x.title);
  if (x.category) META.set(id, x.category);
  return x;
}
function toast(msg) {
  toastEl.innerHTML = '<div class="t">' + esc(msg) + '</div>';
  toastEl.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(function () { toastEl.classList.remove('on'); }, 2600);
}
function openModal(html, cls) {
  modalEl.innerHTML = '<div class="modal' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
  modalEl.classList.add('on');
  var f = modalEl.querySelector('input,button'); if (f) f.focus();
}
function closeModal() {
  if (modalEl._stop) { modalEl._stop(); modalEl._stop = null; }
  modalEl.classList.remove('on'); modalEl.innerHTML = '';
}
modalEl.addEventListener('click', function (e) { if (e.target === modalEl) closeModal(); });
window.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && modalEl.classList.contains('on')) closeModal();
  if (e.key === '/' && !S.player && !modalEl.classList.contains('on') && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) {
    var hs = $('hsearch'); if (hs) { e.preventDefault(); hs.focus(); }
  }
});

var I = function (d, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 18) + '" height="' + (s || 18) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
var ICON = {
  play: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  playSm: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  heart: I('M12 20s-7-4.5-9-9a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c-2 4.5-9 9-9 9z', 16),
  share: I('M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 15V4M7 9l5-5 5 5', 16),
  bell: I('M6 8a6 6 0 0 1 12 0v5l2 4H4l2-4zM10 20a2 2 0 0 0 4 0', 16),
  close: I('M18 6L6 18M6 6l12 12', 18),
  refresh: I('M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6', 15),
  arrow: I('M5 12h14M13 6l6 6-6 6', 16),
  chev: I('M9 6l6 6-6 6', 15),
  chevL: I('M15 6l-6 6 6 6', 15)
};

/* ───────────────── chrome ───────────────── */
function mast(active, opt) {
  opt = opt || {};
  var links = [['home', '首页', '/'], ['category', '分类', '/category'], ['rank', '榜单', '/rank'], ['mine', '我的', '/mine']];
  var nav = links.map(function (l) { return '<a href="' + l[2] + '"' + (active === l[0] ? ' class="on" aria-current="page"' : '') + '>' + l[1] + '</a>'; }).join('');
  var me = S.me || {}, name = me.profile && me.profile.name;
  var acct = me.loggedIn
    ? '<button class="avatar" id="acctBtn" aria-label="我的账户">' + (me.profile && me.profile.avatar ? '<img src="' + esc(me.profile.avatar) + '" alt="">' : esc((name || '我')[0])) + '</button>'
    : '<button class="btn btn-solid btn-sm" id="loginBtn">登录</button>';
  return '<header class="mast' + (opt.stage ? ' on-stage' : ' solid') + '" id="mast"><div class="mast-in">' +
    '<a class="seal" href="/" aria-label="幕间 首页"><b class="seal-box" aria-hidden="true"><i>幕</i><i>间</i></b><span>MUJIAN</span></a>' +
    '<div class="credits" aria-label="项目技术"><a href="https://www.workbuddy.cn/" target="_blank" rel="noopener noreferrer" title="WorkBuddy"><img src="app/icons/workbuddy.svg" alt="WorkBuddy"></a><span aria-hidden="true">×</span><a href="https://www.zhipuai.cn/" target="_blank" rel="noopener noreferrer" title="GLM-5.4"><img src="app/icons/glm.png" alt="GLM-5.4"></a><span aria-hidden="true">×</span><a href="https://github.com/Amor5207/lvguo-core" target="_blank" rel="noopener noreferrer" title="Lvguo Core"><img src="app/icons/lvguo.png" alt="Lvguo Core"></a></div>' +
    '<nav class="nav" aria-label="主导航">' + nav + '</nav>' + 
    '<div class="mast-r"><form class="search" id="hsearchForm" role="search">' + ICON.search +
    '<input id="hsearch" name="q" type="search" autocomplete="off" aria-label="搜索短剧" placeholder="搜索剧名、演员、题材…">' +
    '<button type="button" class="mic" id="micBtn" aria-label="语音搜索">' + ICON.mic + '</button></form>' + acct + '</div></div></header>';
}
function foot() {
  return '<footer class="foot"><div class="wrap foot-in"><a class="seal" href="/" aria-label="幕间"><b class="seal-box" aria-hidden="true"><i>幕</i><i>间</i></b></a><span>MUJIAN · 短剧，也该被当成电影</span><span class="sp"></span><span>内容由 lvguo-core 提供 · Core ' + esc(S.caps.coreVersion || '—') + '</span></div></footer>';
}

/* scroll restoration without racing with player history state */
function holdScroll() {
  var y = S.restoreY || 0, main = document.getElementById('main');
  if (y && main) main.style.minHeight = (y + window.innerHeight) + 'px';
  window.scrollTo(0, y);
  return function done() { if (main) main.style.minHeight = ''; window.scrollTo(0, y); S.restoreY = 0; openingReady(); };
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('scroll', function () {
  if (S.player || (history.state && history.state.player)) return;
  clearTimeout(holdScroll._t);
  holdScroll._t = setTimeout(function () {
    if (S.player || (history.state && history.state.player)) return;
    try { history.replaceState(Object.assign({}, history.state, { y: window.scrollY }), ''); } catch (e) {}
  }, 240);
}, { passive: true });

function shell(active, body, opt) {
  hero = null;
  document.documentElement.classList.toggle('light-page', !(opt && opt.stage));
  app.innerHTML = mast(active, opt) + '<main id="main">' + body + '</main>' + foot();
  bindMast();
  updateMast();
  return holdScroll();
}
function bindMast() {
  var f = $('hsearchForm');
  if (f) f.addEventListener('submit', function (e) { e.preventDefault(); var q = ($('hsearch').value || '').trim(); if (q) navigate('/search?q=' + encodeURIComponent(q)); });
  var mic = $('micBtn');
  if (mic) mic.addEventListener('click', function () {
    if (!AI.voiceSupported()) return toast('当前浏览器不支持语音识别');
    mic.classList.add('rec');
    AI.startVoice(function (t) { navigate('/search?q=' + encodeURIComponent(t)); }, function () { mic.classList.remove('rec'); });
  });
  var lb = $('loginBtn'); if (lb) lb.addEventListener('click', loginModal);
  var ab = $('acctBtn'); if (ab) ab.addEventListener('click', function () { navigate('/mine'); });
}
function updateMast() {
  var m = $('mast'); if (!m) return;
  var sec = document.querySelector('.stage-sec'), y = window.scrollY;
  var over = sec && (sec.offsetTop - y) < 40 && (sec.offsetTop + sec.offsetHeight - y) > 60;
  m.classList.toggle('on-stage', !!over);
  m.classList.toggle('solid', !over);
}
function pageH(title, en, sub) {
  return '<div class="page-h"><p class="kicker" style="color:var(--red)">' + en + '</p><h1 class="display">' + title + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div>';
}
function dragRail(rail) {
  if (!rail) return;
  var down = false, sx = 0, sl = 0, moved = false;
  rail.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse' || e.button) return; down = true; sx = e.clientX; sl = rail.scrollLeft; moved = false; });
  rail.addEventListener('pointermove', function (e) { if (!down) return; var dx = e.clientX - sx; if (Math.abs(dx) > 5) { moved = true; rail.classList.add('grabbing'); rail.scrollLeft = sl - dx; } });
  ['pointerup', 'pointerleave'].forEach(function (ev) { rail.addEventListener(ev, function () { down = false; rail.classList.remove('grabbing'); }); });
  rail.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
}

/* ───────────────── cards & skeletons ───────────────── */
function subline(x) {
  var eps = x.episodes || x.episodeCount, t = tags(x, 2).join(' '), out = [];
  if (eps) out.push('全 ' + eps + ' 集');
  if (t) out.push(t);
  if (!out.length && x.plays) out.push(plays(x.plays) + ' 播放');
  return out.join(' · ');
}
function pc(x, o) {
  o = o || {}; remember(x);
  var id = sid(x), w = o.w || 360, h = o.h || 480;
  var rank = o.rank ? '<i class="pc-rank' + (o.rank <= 3 ? ' top' : '') + '" aria-hidden="true">' + pad2(o.rank) + '</i>' : '';
  var epBadge = (!o.rank && (x.episodes || x.episodeCount)) ? '<span class="pc-ep-badge">' + (x.episodes || x.episodeCount) + '集</span>' : '';
  return '<a class="pc" href="/detail/' + esc(id) + '">' +
    '<span class="pc-im skel-bg"><img loading="lazy" decoding="async" width="' + w + '" height="' + h + '" src="' + esc(thumb(x.cover, w, h)) + '" alt="' + esc(x.title || '') + '" onload="this.classList.add(\'ok\')">' + rank + epBadge +
    '<span class="pc-play" aria-hidden="true">' + ICON.playSm + '</span></span>' +
    '<span class="pc-t">' + esc(x.title || '') + '</span>' + (o.bare ? '' : '<span class="pc-s">' + esc(subline(x)) + '</span>') + '</a>';
}
function cwCard(x) {
  remember(x);
  var i = x.episodeIndex || 0, n = x.episodeCount || 0, pr = n ? Math.min(100, (i + (x.positionMs > 0 ? 0.5 : 0)) / n * 100) : 0;
  return '<div class="pc cw"><a class="pc-im skel-bg" href="/detail/' + esc(x.seriesId) + '"><img loading="lazy" decoding="async" width="480" height="300" src="' + esc(thumb(x.cover, 480, 480)) + '" alt="' + esc(x.title || '') + '" onload="this.classList.add(\'ok\')">' +
    '<span class="cw-ep">看到第 ' + (i + 1) + ' 集' + (n ? ' / 共 ' + n + ' 集' : '') + '</span><span class="cw-prog"><b style="width:' + pr + '%"></b></span>' +
    '<button type="button" class="cw-play-btn" data-play="' + esc(x.seriesId) + '" data-ep="' + i + '" aria-label="继续播放第 ' + (i + 1) + ' 集">' + ICON.playSm + '<span>接着播</span></button></a>' +
    '<a class="pc-t" href="/detail/' + esc(x.seriesId) + '">' + esc(x.title || '') + '</a></div>';
}
function bar(w, h, extra) { return '<span class="skel sk-bar" style="width:' + w + ';height:' + h + ';' + (extra || '') + '"></span>'; }
function cardSkeleton(bare) {
  return '<div class="pc-sk"><div class="skel" style="aspect-ratio:3/4"></div>' +
    bar('78%', '14px', 'display:block;margin-top:10px') +
    (bare ? '' : bar('52%', '11px', 'display:block;margin-top:6px')) + '</div>';
}
function skeletonGrid(cls, n, bare) {
  var s = ''; for (var i = 0; i < (n || 10); i++) s += cardSkeleton(bare);
  return '<div class="' + (cls || 'pgrid') + '">' + s + '</div>';
}
function heroSkeleton() {
  return '<p class="kicker">' + bar('210px', '12px', 'display:inline-block;opacity:.35') + '</p><h1 class="display sk-title">' + bar('86%', '1.1em', 'display:block;margin:18px 0 12px') + bar('58%', '1.1em', 'display:block') + '</h1><ul class="meta">' + bar('64px', '26px', 'display:inline-block;border-radius:999px') + bar('96px', '26px', 'display:inline-block;border-radius:999px') + bar('92px', '26px', 'display:inline-block;border-radius:999px') + '</ul><p class="lede sk-lede">' + bar('100%', '14px', 'display:block') + bar('92%', '14px', 'display:block') + bar('70%', '14px', 'display:block') + '</p><div class="acts">' + bar('150px', '54px', 'display:inline-block;border-radius:999px;opacity:.6') + bar('112px', '54px', 'display:inline-block;border-radius:999px;opacity:.3') + '</div>';
}
function billSkeleton() {
  var s = ''; for (var i = 0; i < 6; i++) s += '<li>' + bar('28px', '13px', 'display:block;opacity:.3') + bar('82%', '13px', 'display:block;margin-top:12px;opacity:.18') + '</li>';
  return s;
}
function secSkeleton(wide) {
  return '<section class="sec"><div class="sec-h"><span class="sec-i">··</span>' + bar('112px', '26px', 'display:block') + '</div>' +
    (wide ? '<div class="rail rail-wide">' + Array(6).join('<div class="pc-sk"><div class="skel" style="aspect-ratio:16/10"></div>' + bar('64%', '13px', 'display:block;margin-top:10px') + '</div>') + '</div>' : skeletonGrid('pgrid pgrid-5', 10, true)) + '</section>';
}
function listSkeleton(n) {
  var s = ''; for (var i = 0; i < (n || 5); i++) s += '<div class="sk-rk"><span class="skel sk-bar" style="width:46px;height:38px"></span><div class="skel" style="width:78px;aspect-ratio:3/4"></div><div class="sk-l">' + bar('52%', '17px', 'display:block') + bar('34%', '12px', 'display:block;margin-top:10px') + '</div></div>';
  return s;
}
function boardTabsSkeleton() {
  var s = ''; for (var i = 0; i < 8; i++) s += '<div style="padding:12px 0 12px 16px;border-left:2px solid var(--line)">' + bar((54 + (i % 3) * 14) + '%', '16px', 'display:block') + '</div>';
  return '<div id="boardTabs" class="board-tabs">' + s + '</div>';
}
function mineSkeleton(n) { return skeletonGrid('pgrid pgrid-5', n || 10); }
function detailHeroSkeleton(title) {
  return '<p class="kicker">' + bar('110px', '12px', 'display:inline-block;opacity:.35') + '</p>' +
    (title ? '<h1 class="display">' + esc(title) + '</h1>' : '<h1 class="display sk-title">' + bar('78%', '1.05em', 'display:block;margin:16px 0 12px') + bar('48%', '1.05em', 'display:block') + '</h1>') +
    '<ul class="meta">' + bar('68px', '26px', 'display:inline-block;border-radius:999px') + bar('84px', '26px', 'display:inline-block;border-radius:999px') + bar('108px', '26px', 'display:inline-block;border-radius:999px') + '</ul>' +
    '<p class="lede sk-lede">' + bar('100%', '14px', 'display:block') + bar('94%', '14px', 'display:block') + bar('66%', '14px', 'display:block') + '</p>' +
    '<div class="acts">' + bar('156px', '54px', 'display:inline-block;border-radius:999px;opacity:.6') + bar('110px', '54px', 'display:inline-block;border-radius:999px;opacity:.35') + bar('102px', '54px', 'display:inline-block;border-radius:999px;opacity:.25') + '</div>';
}
function detailBodySkeleton() {
  var eps = ''; for (var i = 0; i < 18; i++) eps += '<div class="skel" style="height:46px;border-radius:9px"></div>';
  return '<div class="playbill-card sk-pb"><div class="pb-kpis">' +
    Array(5).join('<div class="pb-kpi"><span class="skel sk-bar" style="width:52%;height:11px;display:block"></span><span class="skel sk-bar" style="width:74%;height:24px;display:block;margin-top:10px"></span></div>') +
    '</div>' + bar('88%', '18px', 'display:block;margin-top:20px') + bar('62%', '14px', 'display:block;margin-top:10px') + '</div>' +
    '<div class="sec"><div class="sec-h">' + bar('120px', '26px', 'display:block') + '</div><div class="eps">' + eps + '</div></div>';
}

/* ───────────────── hero (the stage) ───────────────── */
function fallbackBg(cover, flip) {
  var g = flip
    ? 'linear-gradient(270deg,rgba(12,10,9,.88) 0%,rgba(12,10,9,.52) 48%,rgba(12,10,9,.18) 80%,rgba(12,10,9,.46) 100%)'
    : 'linear-gradient(90deg,rgba(12,10,9,.88) 0%,rgba(12,10,9,.52) 48%,rgba(12,10,9,.16) 80%,rgba(12,10,9,.46) 100%)';
  return g + ',radial-gradient(ellipse 65% 65% at ' + (flip ? '25%' : '75%') + ' 32%,rgba(194,18,27,.16),transparent 70%),linear-gradient(0deg,#0c0a09 0%,rgba(12,10,9,.68) 14%,transparent 38%),linear-gradient(180deg,rgba(12,10,9,.68),transparent 24%),url("' + String(cover || '').replace(/"/g, '') + '") center 24%/cover no-repeat #0c0a09';
}
function mountStage(el, cfg) {
  if (!stage) return;
  var wide = window.innerWidth >= 1080;
  stage.mount(el, Object.assign({ rot: -0.24, blur: 0.54, dark: 0.24, bias: 0.26, spot: 0.22, sheen: 1, zoom: 1.02, side: 0.82 }, cfg, wide ? {} : { blur: 0.45, dark: 0.24, bias: 0.2, zoom: 1.3, spot: 0.14, side: 0, rot: -0.18 }));
}
function heroCopy(it, i, n) {
  var id = sid(it), meta = [];
  tags(it, 1).forEach(function (t) { meta.push('<li class="hot">' + esc(t) + '</li>'); });
  if (it.episodes) meta.push('<li>全 ' + it.episodes + ' 集</li>');
  if (it.plays) meta.push('<li>' + plays(it.plays) + ' 播放</li>');
  return '<div class="hero-kicker-row"><p class="kicker"><span>正在上映 · Now showing</span><span class="no num">' + pad2(i + 1) + ' / ' + pad2(n) + '</span></p></div>' +
    '<h1 class="display">' + esc(it.title || '') + '</h1><ul class="meta">' + meta.join('') + '</ul>' +
    '<p class="lede">' + esc(it.intro || '') + '</p><div class="acts"><button class="btn btn-solid btn-lg" data-play="' + esc(id) + '" data-ep="0">' + ICON.play + '立即播放</button>' +
    '<a class="btn btn-line btn-lg" href="/detail/' + esc(id) + '">详情</a></div>';
}
function showFeature(i, instant) {
  if (!hero || !hero.items.length) return;
  hero.i = (i + hero.items.length) % hero.items.length; hero.t = 0;
  var it = hero.items[hero.i], copy = $('heroCopy'), bill = $('heroBill');
  if (stage) stage.setTexture(it.cover, instant);
  else { var el = $('hero'); if (el) el.style.background = fallbackBg(it.cover); }
  var put = function () { copy.innerHTML = heroCopy(it, hero.i, hero.items.length); copy.classList.remove('anim-out'); void copy.offsetWidth; if (!instant && !RM) copy.classList.add('anim-in'); };
  if (instant || RM) put(); else { copy.classList.remove('anim-in'); copy.classList.add('anim-out'); clearTimeout(showFeature._t); showFeature._t = setTimeout(put, 240); }
  if (bill) bill.querySelectorAll('li').forEach(function (li, k) { li.classList.toggle('on', k === hero.i); li.querySelector('button').setAttribute('aria-pressed', k === hero.i ? 'true' : 'false'); });
  hero.bar = bill ? bill.querySelector('li.on .bar b') : null;
}
function startHero(items) {
  var feat = items.slice(0, 6);
  hero = { items: feat, i: 0, t: 0, dur: 9, active: false };
  var bill = $('heroBill');
  bill.innerHTML = feat.map(function (it, i) { return '<li' + (i ? '' : ' class="on"') + '><button type="button" aria-pressed="' + (i ? 'false' : 'true') + '"><img class="bill-th" src="' + esc(thumb(it.cover, 96, 134)) + '" alt=""><span class="bill-meta"><span class="n">' + pad2(i + 1) + '</span><span class="t">' + esc(it.title || '') + '</span></span><span class="bar"><b></b></span></button></li>'; }).join('');
  bill.querySelectorAll('button').forEach(function (b, i) { b.addEventListener('click', function () { showFeature(i); hero.paused = true; clearTimeout(startHero._h); startHero._h = setTimeout(function () { hero && (hero.paused = false); }, 2600); }); });
  var elHero = $('hero');
  if (elHero) {
    elHero.addEventListener('click', function (e) {
      var nb = e.target.closest('[data-hnav]');
      if (nb && hero) { showFeature(hero.i + parseInt(nb.dataset.hnav, 10)); hero.paused = true; clearTimeout(startHero._h); startHero._h = setTimeout(function () { hero && (hero.paused = false); }, 2600); }
    });
    elHero.addEventListener('pointerenter', function () { if (hero) hero.hoverPause = true; });
    elHero.addEventListener('pointerleave', function () { if (hero) hero.hoverPause = false; });
  }
  var el = $('hero');
  mountStage(el, { onCard: function () { var it = hero.items[hero.i]; if (it) goDetail(sid(it), $('heroSlot'), it.cover); } });
  if (!stage && feat[0]) el.style.background = fallbackBg(feat[0].cover);
  showFeature(0, true);
  if (stage) { feat.slice(1, 5).forEach(function (it) { it.cover && stage.preload(it.cover); }); }
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { if (!hero) return; es.forEach(function (e) { hero.active = e.intersectionRatio > 0.35; }); }, { threshold: [0, 0.35, 1] }).observe(el);
}
function heroTick(dt) {
  if (!hero || RM || !hero.active || hero.paused || hero.hoverPause || document.hidden || S.player) return;
  hero.t += dt;
  var p = Math.min(1, hero.t / hero.dur);
  if (hero.bar) hero.bar.style.transform = 'scaleX(' + p + ')';
  if (p >= 1) showFeature(hero.i + 1);
}
var lastT = performance.now();
(function uiLoop(now) {
  var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  heroTick(dt); updateMast();
  requestAnimationFrame(uiLoop);
})(lastT);

/* ───────────────── navigation: zoom-through ───────────────── */
function landingRect() {
  var W = window.innerWidth, H = window.innerHeight;
  if (W < 1080) { var w = Math.min(W, H * 0.7), h = w / 0.7; return { left: (W - w) / 2, top: (H - h) / 2, width: w, height: h }; }
  var gut = Math.min(72, Math.max(20, W * 0.042)), sh = Math.min(H * 0.6, 580), dh = Math.max(660, Math.min(H * 0.9, 900));
  return { left: Math.max(0, (W - 1680) / 2) + gut, top: (dh - sh) / 2, width: sh * 0.7, height: sh };
}
function goDetail(id, fromEl, cover) {
  var go = function () { if (parseHash().path === '/detail/' + id) detailView(id); else navigate('/detail/' + id); };
  var r0 = fromEl && fromEl.getBoundingClientRect();
  if (!fx || !r0 || !r0.width || fx.isBusy() || !cover) return go();
  if (stage) stage.hideCard();
  var z = fx.zoom(cover, r0, landingRect(), { midway: function () {
    go();
    setTimeout(function () { var s = $('heroSlot'); if (s && s.offsetWidth) z.target(s.getBoundingClientRect()); }, 90);
  } });
}
app.addEventListener('click', function (e) {
  if (e.target.closest('[data-play]')) return;
  var a = e.target.closest('a[href^="/detail/"]');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
    e.preventDefault();
    var id = a.getAttribute('href').slice(8);
    goDetail(id, a.querySelector('.pc-im') || a.querySelector('.rk-im') || a.querySelector('.pb-sim-im') || a, COVER.get(id));
  }
});
function startPlayer(d, ep, startAt) {
  clearTimeout(holdScroll._t);
  if (document.body.classList.contains('curtain')) {
    document.body.classList.remove('curtain');
    var cue = $('openCue'); if (cue) { cue.classList.add('off'); setTimeout(function () { cue.remove(); }, 700); }
    var fb = $('openCurtainFb'); if (fb) fb.remove();
  }
  if (S.player) S.player.close(true);
  if (stage) stage.pause(true);
  S.resume = { p: parseHash().path, hash: location.pathname + location.search, y: window.scrollY };
  S.player = openPlayer(d, ep, {
    quality: S.settings.quality, fx: fx, toast: toast, thumb: thumb, startAt: startAt,
    setQuality: function (q) { S.settings.quality = q; saveSettings(); },
    onClose: function (pos, fromHistory) {
      S.player = null;
      if (stage) stage.pause(false);
      if (!fromHistory && S.resume) S.resume.pop = true;
      if (pos && S.view === 'detail' && S.detail) {
        S.detail.progress = { episodeIndex: pos.ep, positionMs: Math.round(pos.t * 1000) };
        var b = $('playBtn'); if (b) b.innerHTML = ICON.play + (pos.t > 3 ? '接着看第 ' + (pos.ep + 1) + ' 集' : '从第 ' + (pos.ep + 1) + ' 集看');
        var dr = $('detRanges');
        if (dr) {
          var targetR = Math.floor(pos.ep / 30);
          var rb = dr.querySelector('[data-dr="' + targetR + '"]');
          if (rb && !rb.classList.contains('on')) rb.click();
        }
        var box = $('eps'); if (box) Array.prototype.forEach.call(box.querySelectorAll('.ep'), function (e) { var i = +e.dataset.ep; e.classList.toggle('on', i === pos.ep); e.classList.toggle('watched', i < pos.ep); if (i === pos.ep) e.setAttribute('aria-current', 'true'); else e.removeAttribute('aria-current'); });
      }
    }
  });
}
var playRequest = 0;
function clearPlayWait() { playRequest++; var wait = $('playWait'); if (wait) { wait.remove(); if (fx && fx.isBusy()) fx.stop(); } }
async function playById(id, ep, startAt) {
  if (S.detail && S.detail.detail && S.detail.detail.id === id) { clearPlayWait(); startPlayer(S.detail, ep || 0, startAt); return; }
  clearPlayWait();
  var request = playRequest, wait = document.createElement('div');
  wait.id = 'playWait'; wait.className = 'play-wait'; wait.setAttribute('role', 'status');
  wait.innerHTML = '<button type="button" class="play-wait-close" aria-label="取消播放">' + ICON.close + '</button><div class="play-wait-inner"><strong>正在准备放映</strong><i></i></div>';
  if (fx) { wait.classList.add('has-curtain'); fx.curtain({ from: -0.05, to: -0.05, wait: true }); }
  document.body.appendChild(wait);
  wait.querySelector('button').addEventListener('click', clearPlayWait);
  try {
    var d = await fetchJSON('/detail', { id: id }, { urgent: true });
    if (request !== playRequest) return;
    clearPlayWait(); startPlayer(d, ep || 0, startAt);
  } catch (e) { if (request === playRequest) { clearPlayWait(); toast(e.message); } }
}
document.addEventListener('click', function (e) {
  var pl = e.target.closest('[data-play]');
  if (pl) { e.preventDefault(); e.stopPropagation(); var ep = parseInt(pl.dataset.ep, 10); playById(pl.dataset.play, isNaN(ep) ? 0 : ep); }
});

/* ───────────────── boards / types components ───────────────── */
function boardName(id) {
  var b = S.opts && (S.opts.boards || []).filter(function (x) { return x.id === id; })[0];
  return (b && b.label) || BOARD_FALLBACK[id] || id;
}
function boardFeed(id) {
  if (!S.boards[id]) S.boards[id] = rankFeed(id);
  return S.boards[id];
}
function boardTabs(cur) {
  var ids = (S.opts && S.opts.boards || []).map(function (b) { return b.id; });
  ids = ids.length ? ids : Object.keys(BOARD_FALLBACK);
  return '<nav class="board-tabs" id="boardTabs" role="tablist" aria-label="榜单">' + ids.map(function (id, i) {
    return '<button role="tab" aria-selected="' + (id === cur) + '" data-board="' + esc(id) + '" class="' + (id === cur ? 'on' : '') + '"><i>' + pad2(i + 1) + '</i>' + esc(boardName(id)) + '</button>';
  }).join('') + '</nav>';
}
function paintBoards(mode, cur, done) {
  var body = $('boardBody'), tabs = $('boardTabs');
  if (!body || !tabs) return;
  var feed = boardFeed(cur);
  if (body._off) { body._off(); body._off = null; }
  if (body._stop) { body._stop(); body._stop = null; }
  if (mode === 'list') {
    body._off = feed.on(function () { if (feed.error && !feed.items.length) body.innerHTML = '<div class="empty"><b>榜单加载失败</b>稍后再试</div>'; });
    body._stop = stream(body, feed, { list: true, laid: done, done: function (n) { return '<div class="feed-end"><b>榜单到底了</b>共 ' + n + ' 部</div>'; } });
    if (!feed.res.size) feed.warm(2).catch(function () {});
    return;
  }
  var paint = function () {
    if (!document.body.contains(body)) return;
    var items = feed.items.slice(0, 10);
    if (!items.length) {
      if (feed.pending.size > 0 || (!feed.res.size && !feed.error)) { body.innerHTML = skeletonGrid('pgrid pgrid-5', 10); return; }
      body.innerHTML = '<div class="empty"><b>' + (feed.error ? '榜单加载失败' : '这个榜单暂时空着') + '</b>' + (feed.error ? '稍后再试' : '换个榜单看看') + '</div>';
      return;
    }
    body.innerHTML = '<div class="pgrid pgrid-5">' + items.map(function (x, i) { return pc(x, { rank: i + 1 }); }).join('') + '</div>';
  };
  body._off = feed.on(paint);
  if (!feed.res.size) { body.innerHTML = skeletonGrid('pgrid pgrid-5', 10); feed.warm(2).catch(function () {}); }
  else { paint(); if (feed.items.length < 10 && feed.more && !feed.pending.size) feed.more_().catch(function () {}); }
}
function rkRow(x, i) {
  remember(x);
  return '<a class="rk' + (i < 3 ? ' top' : '') + '" href="/detail/' + esc(sid(x)) + '"><span class="rk-n num" aria-hidden="true">' + pad2(i + 1) + '</span>' +
    '<span class="rk-im skel-bg"><img loading="lazy" decoding="async" width="92" height="123" src="' + esc(thumb(x.cover, 200, 267)) + '" alt="' + esc(x.title || '') + '" onload="this.classList.add(\'ok\')"></span>' +
    '<span class="rk-t"><b>' + esc(x.title || '') + '</b><small>' + esc(subline(x) || '—') + '</small></span><span class="rk-go">观看' + ICON.chev + '</span></a>';
}
function paintTypes(cur) {
  var grid = $('typeGrid'); if (!grid) return;
  var feed = S.types[cur] || (S.types[cur] = categoryFeed({ type: cur, board: 'ranklist_hot_sc' }));
  var more = $('typeMore'); if (more) more.href = '/category?type=' + encodeURIComponent(cur);
  var paint = function () {
    if (!document.body.contains(grid)) return;
    var items = feed.items.slice(0, 12);
    if (items.length) { grid.innerHTML = '<div class="pgrid">' + items.map(function (x) { return pc(x); }).join('') + '</div>'; return; }
    if (feed.pending.size > 0 || (!feed.res.size && !feed.error)) { grid.innerHTML = skeletonGrid('pgrid', 12); return; }
    grid.innerHTML = '<div class="empty"><b>' + (feed.error ? '加载失败' : '暂无相关剧集') + '</b></div>';
  };
  grid._off && grid._off();
  grid._off = feed.on(paint);
  if (!feed.res.size) { grid.innerHTML = skeletonGrid('pgrid', 12); feed.warm(1).catch(function () {}); }
  else { paint(); if (feed.items.length < 12 && feed.more && !feed.pending.size) feed.more_().catch(function () {}); }
}

/* ───────────────── 场刊速览 (rich theatre playbill notes) ───────────────── */
function localPool() {
  var out = [], add = function (l) { (l || []).forEach(function (x) { if (x && x.title) out.push(x); }); };
  add(S.home && S.home.forYou && S.home.forYou.items); add(S.hist); add(S.feed && S.feed.items);
  Object.keys(S.boards).forEach(function (b) { add(S.boards[b].items); });
  return dedupe(out);
}
function warmBoards(after) {
  ensureOptions().then(function () {
    var ids = ((S.opts && S.opts.boards) || []).map(function (b) { return b.id; }).filter(function (id) { var f = S.boards[id]; return !f || !f.res.size; });
    return Promise.all(ids.slice(0, 8).map(function (id) { return boardFeed(id).warm(1).catch(function () { return null; }); }));
  }).then(after, after);
}
function paintProof(s, eps, actors, d) {
  var box = $('proofBox'); if (!box) return;
  var all = tags(s, 14), n = eps.length;
  var plan = AI.watchPlan(n);
  var evList = AI.evidence(all, (s.title || '') + '。' + (s.intro || ''));
  var hitMap = {}, hitCount = 0;
  evList.forEach(function (e) { if (e.hit) { hitMap[e.tag] = e.hit; hitCount++; } });
  var motifs = AI.highlights((s.title || '') + '。' + (s.intro || ''));
  var rk = [];
  Object.keys(S.boards).forEach(function (b) {
    var i = S.boards[b].items.findIndex(function (x) { return sid(x) === s.id; });
    if (i >= 0) rk.push({ name: boardName(b), rank: i + 1, id: b });
  });
  rk.sort(function (a, b) { return a.rank - b.rank; });
  var mine = tags(s, 8);
  var sim = localPool().map(function (x) {
    var shared = tags(x, 8).filter(function (t) { return mine.indexOf(t) >= 0; });
    return { x: x, shared: shared, n: shared.length };
  }).filter(function (o) { return o.n && sid(o.x) !== s.id; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 4);
  var prog = d && d.progress, seen = prog ? (prog.episodeIndex || 0) : -1;
  var seenPct = (n && seen >= 0) ? Math.min(100, Math.round(((seen + 1) / n) * 100)) : 0;

  var topRankHtml = rk.length
    ? '<a class="pb-rank-link" href="/rank?board=' + esc(rk[0].id) + '"><b>' + esc(rk[0].name) + '</b> #' + rk[0].rank + '</a>' + (rk.length > 1 ? '<small>另登 ' + (rk.length - 1) + ' 个榜单</small>' : '<small>实时在榜佳作</small>')
    : '<b>新锐推荐</b><small>场刊编辑精选</small>';

  var heatHtml = s.heat
    ? '<b>' + esc(s.heat) + '</b><small>' + (s.plays ? plays(s.plays) + ' 次播放' : '持续升温中') + '</small>'
    : (s.plays ? '<b>' + plays(s.plays) + '</b><small>全网累计播放</small>' : '<b>待统计</b><small>新片上映</small>');

  var matchPct = all.length ? Math.round((hitCount / all.length) * 100) : 0;
  var matchHtml = all.length
    ? '<b>' + hitCount + ' / ' + all.length + '</b><small>简介实锤率 ' + matchPct + '%</small>'
    : '<b>—</b><small>暂无题材标签</small>';

  var simHtml = sim.length
    ? '<div class="pb-sim-grid">' + sim.map(function (o) {
        remember(o.x);
        var xid = sid(o.x);
        return '<a class="pb-sim" href="/detail/' + esc(xid) + '">' +
          '<span class="pb-sim-im skel-bg"><img loading="lazy" decoding="async" src="' + esc(thumb(o.x.cover, 200, 267)) + '" alt="' + esc(o.x.title || '') + '" onload="this.classList.add(\'ok\')"></span>' +
          '<span class="pb-sim-info"><b>' + esc(o.x.title || '') + '</b><small>' + esc(o.shared.slice(0, 2).join(' · ')) + (o.x.episodes ? ' · 全 ' + o.x.episodes + ' 集' : '') + '</small></span></a>';
      }).join('') + '</div>'
    : '<p class="pb-empty">正在整理同题材片单，稍后刷新可查看更多推荐。</p>';

  box.innerHTML =
    '<div class="pb-head">' +
      '<div class="pb-head-l"><span class="sec-i">01</span><div><h2>场刊速览</h2><span class="pb-en">PLAYBILL NOTES · 本机实时解析</span></div></div>' +
      '<div class="pb-badges"><span class="pb-stamp">' + esc(plan.tier) + ' · ' + esc(plan.badge) + '</span>' +
      (seen >= 0 ? '<span class="pb-prog-pill">已看第 ' + (seen + 1) + ' 集 (' + seenPct + '%)</span>' : '') + '</div>' +
    '</div>' +
    '<div class="pb-kpis">' +
      '<div class="pb-kpi"><span>篇幅与时长</span><b>' + (n ? '全 ' + n + ' 集' : '待定档') + '</b><small>' + esc(plan.hours) + ' · ' + esc(plan.desc) + '</small></div>' +
      '<div class="pb-kpi"><span>热度与人气</span>' + heatHtml + '</div>' +
      '<div class="pb-kpi"><span>在榜席位</span>' + topRankHtml + '</div>' +
      '<div class="pb-kpi"><span>题材契合</span>' + matchHtml + '</div>' +
    '</div>' +
    '<div class="pb-grid">' +
      '<div class="pb-col">' +
        '<div class="pb-block"><span class="pb-lab">一句话导赏</span><blockquote class="pb-quote">' + esc(AI.logline(s.intro || '') || '暂无剧情简介') + '</blockquote>' +
        (motifs.length ? '<div class="pb-motifs">' + motifs.map(function (m) { return '<span>✦ ' + esc(m) + '</span>'; }).join('') + '</div>' : '') + '</div>' +
        (all.length ? '<div class="pb-block"><div class="pb-lab-row"><span class="pb-lab">题材图谱</span><small>点击标签检索同题材 · 红标为简介实锤</small></div><div class="pb-tags">' +
          all.map(function (t) {
            var cls = hitMap[t] === 2 ? 'hit' : (hitMap[t] === 1 ? 'part' : '');
            return '<a class="pb-tag ' + cls + '" href="/search?q=' + encodeURIComponent(t) + '">' + esc(t) + '</a>';
          }).join('') + '</div></div>' : '') +
        (actors.length ? '<div class="pb-block"><span class="pb-lab">领衔出演</span><div class="pb-cast">' +
          actors.slice(0, 8).map(function (a) { return '<a class="pb-actor" href="/search?q=' + encodeURIComponent(a) + '">' + esc(a) + '</a>'; }).join('') + '</div></div>' : '') +
      '</div>' +
      '<div class="pb-col pb-col-sim">' +
        '<div class="pb-lab-row"><span class="pb-lab">同场加演 · 题材相近</span><small>本地片单实时匹配</small></div>' +
        simHtml +
        (rk.length > 1 ? '<div class="pb-ranks-all"><span class="pb-lab">上榜全览</span><div class="pb-tags">' + rk.map(function (r) { return '<a class="pb-tag part" href="/rank?board=' + esc(r.id) + '">' + esc(r.name) + ' 第 ' + r.rank + ' 名</a>'; }).join('') + '</div></div>' : '') +
      '</div>' +
    '</div>';
}

/* ───────────────── views ───────────────── */
function navigate(url) {
  if (location.pathname + location.search === url) return;
  history.pushState({}, '', url); route();
}
if (location.hash.indexOf('#/') === 0) history.replaceState(history.state, '', location.hash.slice(1));
document.addEventListener('click', function (e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var a = e.target.closest('a[href^="/"]');
  if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
  e.preventDefault(); navigate(a.pathname + a.search);
});
function parseHash() {
  var raw = location.pathname + location.search, qi = raw.indexOf('?'), query = {};
  if (qi >= 0) new URLSearchParams(raw.slice(qi + 1)).forEach(function (v, k) { query[k] = v; });
  return { path: qi >= 0 ? raw.slice(0, qi) : raw, query: query };
}

function buildHouse(hist) {
  var n = 1, html = '';
  if (hist.length) html += '<section class="sec"><div class="sec-h"><span class="sec-i">' + pad2(n++) + '</span><h2>接着上次看</h2><span class="sec-en">Continue</span><span class="right"><a class="link" href="/mine?tab=history">全部记录' + ICON.chev + '</a></span></div><div class="rail rail-wide" id="histRail">' + hist.slice(0, 14).map(cwCard).join('') + '</div></section>';
  html += '<section class="sec"><div class="sec-h"><span class="sec-i">' + pad2(n++) + '</span><h2>榜单</h2><span class="sec-en">Rankings</span><span class="right"><a class="link" href="/rank">完整榜单' + ICON.chev + '</a></span></div><div class="boards">' + boardTabsSkeleton() + '<div class="board-body" id="boardBody" role="tabpanel" aria-label="榜单内容"></div></div></section>';
  html += '<section class="sec"><div class="sec-h"><span class="sec-i">' + pad2(n++) + '</span><h2>想看哪一类</h2><span class="sec-en">Genres</span><span class="right"><a class="link" id="typeMore" href="/category">全部类型' + ICON.chev + '</a></span></div><div class="genre-bar"><div class="seg" id="typeSeg" role="tablist" aria-label="类型">' + ((S.opts.types && S.opts.types.length ? S.opts.types : TYPES).filter(function (t) { return t && t.id && t.id !== 'all'; })).map(function (t, ti) { return '<button role="tab" aria-selected="' + (ti === 0) + '" data-type="' + esc(t.id) + '" class="' + (ti === 0 ? 'on' : '') + '">' + esc(t.label) + '</button>'; }).join('') + '</div><div class="genre-quick">' + ['古装', '悬疑', '甜宠', '逆袭', '重生', '都市'].map(function (g) { return '<a class="chip" href="/category?sel=' + encodeURIComponent('题材:' + g) + '">' + g + '</a>'; }).join('') + '</div></div><div id="typeGrid"></div></section>';
  $('houseParts').innerHTML = html;
  dragRail($('histRail'));
  var curBoard = 'ranklist_hot_play_sc';
  $('boardTabs').outerHTML = boardTabs(curBoard);
  $('boardTabs').querySelectorAll('[data-board]').forEach(function (b) { b.addEventListener('click', function () { curBoard = b.dataset.board; $('boardTabs').querySelectorAll('[data-board]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); paintBoards('grid', curBoard); }); });
  paintBoards('grid', curBoard);
  (S.opts.boards || []).map(function (b) { return b.id; }).filter(function (id) { return id !== curBoard; }).slice(0, 3).forEach(function (id) { boardFeed(id).warm(1).catch(function () {}); });
  var firstTypeBtn = $('typeSeg') && $('typeSeg').querySelector('[data-type]');
  paintTypes(firstTypeBtn ? firstTypeBtn.dataset.type : 'human');
  $('typeSeg').querySelectorAll('[data-type]').forEach(function (b) { b.addEventListener('click', function () { $('typeSeg').querySelectorAll('[data-type]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); paintTypes(b.dataset.type); }); });
}

async function homeView() {
  var token = ++S.token;
  S.view = 'home'; document.title = '幕间 MUJIAN · 短剧，也该被当成电影';
  document.documentElement.classList.remove('light-page');
  app.innerHTML = mast('home', { stage: true }) + '<main id="main"><section class="hero stage-sec" id="hero" aria-label="正在上映"><div class="hero-slot" id="heroSlot" aria-hidden="true"></div><div class="hero-copy" id="heroCopy">' + heroSkeleton() + '</div><ol class="bill" id="heroBill" aria-label="节目单">' + billSkeleton() + '</ol></section>' +
    '<div class="house"><div class="wrap" id="homeBody"><div id="houseParts">' + secSkeleton(true) + secSkeleton(false) + secSkeleton(false) + '</div>' +
    '<section class="sec"><div class="sec-h"><span class="sec-i">' + pad2(4) + '</span><h2>今日场刊</h2><span class="sec-en">Playbill</span><span class="right"><span class="mute num" id="feedCount"></span></span></div><div id="feedBox"></div></section></div></div></main>' + foot();
  bindMast();
  var doneScroll = holdScroll();
  var histP = fetchJSON('/history', { limit: 40 }).catch(function () { return { items: [] }; }), optsP = ensureOptions();
  var homeP = fetchJSON('/home');
  Promise.all([histP, optsP]).then(function (r) { if (token === S.token) buildHouse(r[0].items || []); });
  var home, hist;
  try { var rs = await Promise.all([homeP, histP]); home = rs[0]; hist = rs[1].items || []; }
  catch (e) {
    if (token !== S.token) return;
    $('heroCopy').innerHTML = '<p class="lede">场刊拿不到了：' + esc(e.message) + '</p><div class="acts"><button class="btn btn-ivory btn-lg" id="retryBtn">再试一次</button></div>';
    $('retryBtn').addEventListener('click', homeView); openingReady();
    return;
  }
  if (token !== S.token) return;
  S.home = home; S.hist = hist;
  if (cacheAge('/home') > 6e4) fetchJSON('/home', {}, { cache: false }).catch(function () {});
  var feed = forYouFeed(home); S.feed = feed;

  var seed = hist.map(function (h) { return (h.title || '') + ' ' + (h.tag || ''); }).join(' ');
  var pool = dedupe((home.forYou && home.forYou.items || []).concat(hist.map(function (h) { return { id: h.seriesId, title: h.title, cover: h.cover, episodes: h.episodeCount }; })));
  var feat = AI.rankBySeed(pool, seed);
  if (opening() && stage && feat[0] && feat[0].cover) await Promise.race([new Promise(function (r) { loadTexture(feat[0].cover).then(r, r); }), new Promise(function (r) { setTimeout(r, 1600); })]);
  if (token !== S.token) return;
  startHero(feat);
  doneScroll();

  stream($('feedBox'), feed, {
    count: function (n) { var c = $('feedCount'); if (c) c.textContent = n + ' 部'; },
    done: function (n) { return '<div class="feed-end"><b>今天的场刊翻完了</b>共 ' + n + ' 部，去分类里再逛逛</div>'; },
    empty: '<div class="empty"><b>场刊暂时翻不开</b>稍后再来</div>'
  });
  feed.warm(5).catch(function () {});
  updateMast();
}

async function detailView(id) {
  var token = ++S.token;
  S.view = 'detail';
  var previewCover = COVER.get(id) || '';
  var done = shell('', '<section class="det stage-sec" id="hero"><div class="det-in"><div class="hero-slot det-slot" id="heroSlot" aria-hidden="true">' + (previewCover ? '<img class="det-preview" src="' + esc(previewCover) + '" alt="">' : '<div class="skel" style="width:100%;height:100%;border-radius:10px"></div>') + '</div><div class="det-copy" id="detCopy">' + detailHeroSkeleton(TITLES.get(id)) + '</div></div></section><div class="house"><div class="wrap" id="detBody" style="padding:clamp(24px,3.2vw,44px) 0 10px">' + detailBodySkeleton() + '</div></div>', { stage: true });
  var d, earlyStage = false;
  if (previewCover) {
    var bg = document.createElement('div'); bg.className = 'det-preview-bg';
    bg.style.backgroundImage = 'url("' + previewCover.replace(/["\\\n\r]/g, '') + '")';
    $('hero').prepend(bg);
    if (stage) {
      earlyStage = true;
      mountStage($('hero'), { rot: 0.22, flip: true, blur: 0.52, dark: 0.26, bias: 0.26, spot: 0.18, sheen: 1, zoom: 1.02, onCard: function () { if (d) startPlayer(d, curDetailEp()); } });
      Promise.resolve(stage.setTexture(previewCover, true)).then(function () {
        if (token !== S.token) return;
        stage.reveal(); bg.remove(); var slot = $('heroSlot'); if (slot) slot.innerHTML = '';
      });
    }
  }
  try { d = await fetchJSON('/detail', { id: id }, { cache: false, urgent: true }); } catch (e) { if (token !== S.token) return; $('detCopy').innerHTML = '<p class="lede">加载失败：' + esc(e.message) + '</p>'; $('detBody').innerHTML = '<button class="btn btn-line" onclick="history.back()">返回</button>'; done(); return; }
  if (token !== S.token) return;
  S.detail = d; remember(d.detail);
  if (!d.detail.category && META.get(id)) d.detail.category = META.get(id);
  var s = d.detail || {}, eps = s.episodes || [], prog = d.progress, startEp = prog ? (prog.episodeIndex || 0) : 0;
  var actors = (s.actors || []).map(function (a) { return typeof a === 'string' ? a : (a.name || a.title || ''); }).filter(Boolean);
  var seasons = [];
  if (s.multiSeason) { try { seasons = (await fetchJSON('/seasons', { id: id })).items || []; } catch (e) {} }
  if (token !== S.token) return;
  document.title = (s.title || '详情') + ' · 幕间';
  var slotEl = $('heroSlot');
  var meta = [];
  tags(s, 2).forEach(function (t) { meta.push('<li class="hot">' + esc(t) + '</li>'); });
  if (eps.length) meta.push('<li>全 ' + eps.length + ' 集</li>');
  if (s.plays) meta.push('<li>' + plays(s.plays) + ' 播放</li>');
  var acts = (eps.length ? '<button class="btn btn-solid btn-lg" id="playBtn">' + ICON.play + (prog ? '接着看第 ' + (startEp + 1) + ' 集' : '立即播放') + '</button>' : '') +
    '<button class="btn btn-line btn-lg" id="favBtn" aria-pressed="' + !!d.favorite + '">' + ICON.heart + (d.favorite ? '已追剧' : '追剧') + '</button>' +
    (!eps.length ? '<button class="btn btn-line btn-lg" id="resvBtn">' + ICON.bell + (d.reserved ? '已预约' : '预约上线') + '</button>' : '') +
    '<button class="btn btn-line btn-lg" id="shareBtn">' + ICON.share + '分享</button>';
  $('detCopy').className = 'det-copy';
  $('detCopy').innerHTML = '<button type="button" class="det-back" id="detBack">' + ICON.chevL + '<span>返回</span></button><p class="kicker"><span>' + esc(tags(s, 1)[0] || '场刊') + '</span><span class="no num">' + (s.seasonIndex ? '第 ' + s.seasonIndex + ' 季' : '') + '</span></p><h1 class="display">' + esc(s.title || '') + '</h1>' +
    '<ul class="meta">' + meta.join('') + '</ul><p class="lede">' + esc(s.intro || '') + '</p><div class="acts det-acts">' + acts + '</div>' +
    (actors.length ? '<p class="actors">' + actors.slice(0, 6).map(function (a) { return '<span>' + esc(a) + '</span>'; }).join('') + '</p>' : '');

  var watch = (d.progress && d.progress.episodeIndex) || 0, DET_R = 30, curRange = Math.floor(startEp / DET_R);
  function renderDetEps(rIdx) {
    var st = rIdx * DET_R, ed = Math.min(eps.length, st + DET_R);
    return eps.slice(st, ed).map(function (e, k) {
      var i = st + k;
      return '<button class="ep' + (i === startEp ? ' on' : '') + (i < watch ? ' watched' : '') + '" data-play="' + esc(s.id) + '" data-ep="' + i + '" aria-label="播放第 ' + ((e.index || i + 1)) + ' 集"' + (i === startEp ? ' aria-current="true"' : '') + '>' + (e.index || i + 1) + '</button>';
    }).join('');
  }
  var detRangesHtml = '';
  if (eps.length > DET_R) {
    for (var rk = 0; rk < Math.ceil(eps.length / DET_R); rk++) {
      detRangesHtml += '<button type="button" class="chip' + (rk === curRange ? ' on' : '') + '" data-dr="' + rk + '">' + (rk * DET_R + 1) + '–' + Math.min(eps.length, (rk + 1) * DET_R) + '</button>';
    }
  }
  var epsHtml = eps.length
    ? '<section class="sec" style="padding-top:clamp(26px,3.2vw,44px)"><div class="sec-h"><span class="sec-i">02</span><h2>选集</h2><span class="sec-en">Episodes</span><span class="right"><span class="mute num">共 ' + eps.length + ' 集</span></span></div>' +
      (detRangesHtml ? '<div class="det-ranges" id="detRanges">' + detRangesHtml + '</div>' : '') +
      '<div class="eps" id="eps">' + renderDetEps(curRange) + '</div></section>'
    : '<section class="sec"><div class="empty"><b>尚未上线</b>上线后可以在这里选集</div></section>';
  var seaHtml = seasons.length > 1 ? '<div class="seasons">' + seasons.map(function (x) { return '<a class="chip' + (x.id === id ? ' on' : '') + '" href="/detail/' + esc(x.id) + '">第 ' + (x.number || '') + ' 季</a>'; }).join('') + '</div>' : '';
  $('detBody').innerHTML = seaHtml + '<section class="playbill-card" id="proofBox" aria-label="场刊速览"></section>' + epsHtml + '';
  paintProof(s, eps, actors, d);
  done();
  warmBoards(function () { if (token === S.token) paintProof(s, eps, actors, d); });
  function curDetailEp() { return (S.detail && S.detail.progress && typeof S.detail.progress.episodeIndex === 'number') ? S.detail.progress.episodeIndex : startEp; }
  if (!earlyStage) mountStage($('hero'), { rot: 0.22, flip: true, blur: 0.52, dark: 0.26, bias: 0.26, spot: 0.18, sheen: 1, zoom: 1.02, onCard: function () { startPlayer(d, curDetailEp()); } });
  var db = $('detBack'); if (db) db.addEventListener('click', function () { if (history.length > 1) history.back(); else navigate('/'); });
  var dr = $('detRanges');
  if (dr) dr.querySelectorAll('[data-dr]').forEach(function (b) {
    b.addEventListener('click', function () {
      var rIdx = +b.dataset.dr;
      dr.querySelectorAll('[data-dr]').forEach(function (x) { x.classList.toggle('on', x === b); });
      var box = $('eps'); if (box) box.innerHTML = renderDetEps(rIdx);
    });
  });
  if (stage && !earlyStage) { Promise.resolve(stage.setTexture(s.cover || previewCover, true)).then(function () { if (token !== S.token) return; var el = $('hero'); if (el) el.style.background = ''; if (slotEl) slotEl.innerHTML = ''; }); } else if (!stage) { $('hero').style.background = fallbackBg(s.cover || previewCover, true); if (slotEl && !previewCover && s.cover) slotEl.innerHTML = '<img class="det-preview" src="' + esc(s.cover) + '" alt="">'; }
  var fav = !!d.favorite, fb = $('favBtn');
  fb.classList.add('fav'); fb.classList.toggle('on', fav);
  fb.addEventListener('click', async function () {
    try { await post('/favorite', { seriesId: id, add: !fav }); fav = !fav; fb.classList.toggle('on', fav); fb.setAttribute('aria-pressed', fav); fb.innerHTML = ICON.heart + (fav ? '已追剧' : '追剧'); toast(fav ? '已加入追剧' : '已取消追剧'); } catch (e) { toast(e.message); }
  });
  var pb = $('playBtn'); if (pb) pb.addEventListener('click', function () { startPlayer(d, curDetailEp()); });
  var rb = $('resvBtn');
  if (rb) rb.addEventListener('click', async function () { try { await post('/reservation', { seriesId: id, add: !d.reserved }); d.reserved = !d.reserved; rb.innerHTML = ICON.bell + (d.reserved ? '已预约' : '预约上线'); toast(d.reserved ? '已预约，上线时提醒你' : '已取消预约'); } catch (e) { toast(e.message); } });
  $('shareBtn').addEventListener('click', async function () {
    var url = location.origin + '/detail/' + id;
    try { if (navigator.share) await navigator.share({ title: s.title || '', url: url }); else { await navigator.clipboard.writeText(url); toast('链接已复制'); } } catch (e) {}
  });
}

async function rankView(q) {
  var token = ++S.token;
  S.view = 'rank'; document.title = '榜单 · 幕间';
  var done = shell('rank', '<div class="page"><div class="wrap">' +
    '<div class="cat-head"><div class="cat-head-l"><p class="kicker" style="color:var(--red)">Rankings · 剧场榜单</p><h1 class="display">榜单</h1></div>' +
    '<div class="cat-head-r" id="rkHeadR"><span class="cat-pill cat-pill-board">热播榜</span></div></div>' +
    '<div class="boards">' + boardTabsSkeleton() + '<div class="board-body" id="boardBody" role="tabpanel">' + listSkeleton(6) + '</div></div></div></div>');
  await ensureOptions(); if (token !== S.token) return;
  var cur = q.board || 'ranklist_hot_play_sc';
  var paint = function () {
    var hr = $('rkHeadR'); if (hr) hr.innerHTML = '<span class="cat-pill cat-pill-board">' + esc(boardName(cur)) + '</span>';
    $('boardTabs').outerHTML = boardTabs(cur);
    $('boardTabs').querySelectorAll('[data-board]').forEach(function (b) {
      b.addEventListener('click', function () {
        cur = b.dataset.board;
        var nh = '/rank?board=' + encodeURIComponent(cur);
        S.currentHash = nh;
        try { history.replaceState(history.state, '', nh); } catch (e) {}
        paint();
      });
    });
    paintBoards('list', cur, done);
  };
  paint();
}

var CAT = { type: '', board: '', sel: {}, expanded: {}, feed: null };
async function categoryView(q) {
  var token = ++S.token;
  S.view = 'category'; document.title = '分类 · 幕间';
  var done = shell('category',
    '<div class="page"><div class="wrap">' +
    '<div class="cat-head">' +
      '<div class="cat-head-l"><p class="kicker" style="color:var(--red)">Browse · 剧目检索</p><h1 class="display">分类</h1></div>' +
      '<div class="cat-head-r" id="catHeadR"><span class="skel sk-bar" style="width:180px;height:28px;border-radius:999px"></span></div>' +
    '</div>' +
    '<div class="browse"><aside class="filters" id="catF" aria-label="筛选"><div class="sk-sec">' +
      bar('68px', '12px', 'display:block') + bar('100%', '34px', 'display:block;border-radius:999px') +
      bar('64px', '12px', 'display:block;margin-top:16px') + bar('92%', '30px', 'display:block;border-radius:999px') + bar('78%', '30px', 'display:block;border-radius:999px') +
      bar('64px', '12px', 'display:block;margin-top:16px') + bar('96%', '30px', 'display:block;border-radius:999px') +
    '</div></aside>' +
    '<div class="brows-res"><div id="catBody">' + skeletonGrid('pgrid pgrid-5', 20) + '</div></div></div></div></div>');
  await ensureOptions(); if (token !== S.token) return;
  /* Use only effective options actually returned by backend (filter out empty/invalid entries) */
  var boards = (S.opts.boards || []).filter(function (b) { return b && b.id && b.label; });
  var rawTypes = (S.opts.types && S.opts.types.length ? S.opts.types : TYPES);
  var allTypes = rawTypes.filter(function (t) { return t && t.id && t.label; });
  var firstBoard = boards[0] ? boards[0].id : 'ranklist_hot_sc';
  var firstType = allTypes[0] ? allTypes[0].id : 'all';
  CAT.type = (q.type && allTypes.some(function (t) { return t.id === q.type; })) ? q.type : firstType;
  CAT.board = (q.board && boards.some(function (b) { return b.id === q.board; })) ? q.board : firstBoard;
  CAT.sel = {}; CAT.expanded = {};
  if (q.sel) q.sel.split(',').forEach(function (p) { var i = p.indexOf(':'); if (i > 0) CAT.sel[p.slice(0, i)] = p.slice(i + 1); });
  var body = $('catBody'), filters = $('catF');
  var MAX_VISIBLE = 9; /* 3 columns x 3 rows */

  function validGroups(board) {
    return ((board && board.groups) || []).map(function (g) {
      var seen = {};
      var items = (g.items || []).filter(function (it) {
        if (!it || !it.id || !it.label || it.id === '0' || it.id === 'all' || seen[it.id]) return false;
        seen[it.id] = 1;
        return true;
      });
      return { name: g.name, items: items };
    }).filter(function (g) { return g.name && g.items.length > 0; });
  }
  function summary() {
    var board = boards.filter(function (b) { return b.id === CAT.board; })[0], groups = validGroups(board);
    var activePills = [];
    var t = allTypes.filter(function (x) { return x.id === CAT.type; })[0];
    if (t && t.id !== firstType) activePills.push({ kind: 'type', label: t.label });
    Object.keys(CAT.sel).forEach(function (g) {
      var it = (groups.filter(function (x) { return x.name === g; })[0] || { items: [] }).items.filter(function (x) { return x.id === CAT.sel[g]; })[0];
      if (it) activePills.push({ kind: 'sel', group: g, label: it.label });
    });
    return { board: board && board.label, pills: activePills };
  }
  function renderHeadRight(count) {
    var sum = summary(), hr = $('catHeadR'); if (!hr) return;
    var pillsHtml = '<span class="cat-pill cat-pill-board">' + esc(sum.board || '全部频道') + '</span>' +
      sum.pills.map(function (p) {
        return '<button type="button" class="cat-pill cat-pill-rm" data-rm-kind="' + esc(p.kind) + '" data-rm-group="' + esc(p.group || '') + '">' + esc(p.label) + '<i>×</i></button>';
      }).join('');
    hr.innerHTML = '<div class="cat-active-pills">' + pillsHtml + '</div>' +
      '<div class="cat-head-meta"><span class="cat-count num" id="catCount">' + (count != null ? '共 ' + count + ' 部' : '') + '</span>' +
      (sum.pills.length || CAT.board !== firstBoard ? '<button class="cat-reset" id="catReset" type="button">重置筛选</button>' : '') + '</div>';
    hr.querySelectorAll('[data-rm-kind]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.rmKind === 'type') CAT.type = firstType;
        else delete CAT.sel[b.dataset.rmGroup];
        build(); reload();
      });
    });
    var rs = $('catReset');
    if (rs) rs.addEventListener('click', function () { CAT.type = firstType; CAT.board = firstBoard; CAT.sel = {}; build(); reload(); });
  }
  function renderChipGrid(secKey, items, renderItem, activeIdx) {
    var needToggle = items.length > MAX_VISIBLE;
    var expanded = !!CAT.expanded[secKey] || (needToggle && activeIdx >= MAX_VISIBLE - 1);
    var shown = (needToggle && !expanded) ? items.slice(0, MAX_VISIBLE - 1) : items;
    var html = '<div class="chips f-grid">' + shown.map(renderItem).join('');
    if (needToggle) {
      html += '<button type="button" class="chip chip-more" data-expand="' + esc(secKey) + '">' + (expanded ? '收起' : '更多') + '</button>';
    }
    html += '</div>';
    return html;
  }
  function build() {
    var board = boards.filter(function (b) { return b.id === CAT.board; })[0], groups = validGroups(board);
    var html = '';
    if (allTypes.length > 1) {
      var ti = allTypes.findIndex(function (t) { return t.id === CAT.type; });
      html += '<div class="f-sec"><p class="f-lab">类型</p>' + renderChipGrid('__type', allTypes, function (t) {
        var on = t.id === CAT.type;
        return '<button class="chip' + (on ? ' on' : '') + '" data-ct="' + esc(t.id) + '" aria-pressed="' + on + '" title="' + esc(t.label) + '">' + esc(t.label) + '</button>';
      }, ti) + '</div>';
    }
    if (boards.length > 1) {
      var bi = boards.findIndex(function (b) { return b.id === CAT.board; });
      html += '<div class="f-sec"><p class="f-lab">频道</p>' + renderChipGrid('__board', boards, function (b) {
        var on = b.id === CAT.board;
        return '<button class="chip' + (on ? ' on' : '') + '" data-cb="' + esc(b.id) + '" aria-pressed="' + on + '" title="' + esc(b.label) + '">' + esc(b.label) + '</button>';
      }, bi) + '</div>';
    }
    groups.forEach(function (g) {
      var gi = g.items.findIndex(function (it) { return CAT.sel[g.name] === it.id; });
      html += '<div class="f-sec"><p class="f-lab">' + esc(g.name) + '</p>' + renderChipGrid(g.name, g.items, function (it) {
        var on = CAT.sel[g.name] === it.id;
        return '<button class="chip' + (on ? ' on' : '') + '" data-cg="' + esc(g.name) + '" data-ci="' + esc(it.id) + '" aria-pressed="' + on + '" title="' + esc(it.label) + '">' + esc(it.label) + '</button>';
      }, gi) + '</div>';
    });
    filters.innerHTML = html;
    filters.querySelectorAll('[data-ct]').forEach(function (b) { b.addEventListener('click', function () { CAT.type = b.dataset.ct; build(); reload(); }); });
    filters.querySelectorAll('[data-cb]').forEach(function (b) { b.addEventListener('click', function () { CAT.board = b.dataset.cb; CAT.sel = {}; build(); reload(); }); });
    filters.querySelectorAll('[data-cg]').forEach(function (b) { b.addEventListener('click', function () { var g = b.dataset.cg, i = b.dataset.ci; if (CAT.sel[g] === i) delete CAT.sel[g]; else CAT.sel[g] = i; build(); reload(); }); });
    filters.querySelectorAll('[data-expand]').forEach(function (b) { b.addEventListener('click', function () { var k = b.dataset.expand; CAT.expanded[k] = !CAT.expanded[k]; build(); }); });
  }
  function syncCatHash() {
    var ps = new URLSearchParams();
    if (CAT.type && CAT.type !== firstType) ps.set('type', CAT.type);
    if (CAT.board && CAT.board !== firstBoard) ps.set('board', CAT.board);
    var sels = Object.keys(CAT.sel).map(function (g) { return g + ':' + CAT.sel[g]; });
    if (sels.length) ps.set('sel', sels.join(','));
    var nh = '/category' + (ps.toString() ? '?' + ps.toString() : '');
    S.currentHash = nh;
    try { history.replaceState(history.state, '', nh); } catch (e) {}
  }
  function reload() {
    syncCatHash();
    if (body._stop) { body._stop(); body._stop = null; }
    var qObj = { board: CAT.board };
    if (CAT.type && CAT.type !== 'all') qObj.type = CAT.type;
    var sels = Object.keys(CAT.sel).map(function (g) { return g + ':' + CAT.sel[g]; });
    if (sels.length) qObj.sel = sels;
    CAT.feed = categoryFeed(qObj);
    var feed = CAT.feed;
    renderHeadRight(null);
    body._stop = stream(body, feed, {
      gridCls: 'pgrid pgrid-5',
      laid: done,
      count: function (n) { renderHeadRight(n); },
      done: function (n) { return '<div class="feed-end"><b>已展示全部结果</b>共 ' + n + ' 部</div>'; },
      empty: '<div class="empty" style="margin-top:8px"><b>' + (feed.error ? '加载失败' : '没有匹配的剧集') + '</b>' + (feed.error ? '稍后再试' : '换个筛选条件试试') + '</div>'
    });
    feed.warm(2).catch(function () {});
  }
  build();
  reload();
}

/* Automatic infinite-scroll stream: shows skeleton rows immediately while fetching, never a "Load More" button */
function stream(box, feed, opt) {
  opt = opt || {};
  var list = !!opt.list, gridCls = opt.gridCls || 'pgrid', shown = 0, dead = false, off = null, laid = false, io = null;
  var inner = document.createElement('div'); inner.className = list ? 'rk-list' : gridCls;
  var end = document.createElement('div'); end.className = 'feed-end';
  function cols() { var n = getComputedStyle(inner).gridTemplateColumns.split(' ').filter(Boolean); return n.length || 5; }
  function clearSkels() {
    Array.prototype.forEach.call(inner.querySelectorAll('.stream-sk'), function (n) { n.remove(); });
  }
  function showSkels(minRows) {
    clearSkels();
    var frag = document.createDocumentFragment();
    if (list) {
      var cnt = minRows || 6;
      var tmp = document.createElement('div'); tmp.innerHTML = listSkeleton(cnt);
      while (tmp.firstChild) { tmp.firstChild.classList.add('stream-sk'); frag.appendChild(tmp.firstChild); }
    } else {
      var c = cols(), rem = (c - (shown % c)) % c;
      var total = rem + c * (minRows || 2);
      for (var i = 0; i < total; i++) {
        var t = document.createElement('div'); t.innerHTML = cardSkeleton(false);
        t.firstChild.classList.add('stream-sk');
        frag.appendChild(t.firstChild);
      }
    }
    inner.appendChild(frag);
  }
  function triggerMore() {
    if (dead || S.player || !feed.more || feed.pending.size) return;
    showSkels(list ? 6 : 2);
    feed.more_().then(function () { if (!dead) paint(); }, function () { if (!dead) paint(); });
  }
  function paint() {
    if (dead) return;
    if (!document.body.contains(box)) return stop();
    clearSkels();
    var frag = document.createDocumentFragment();
    feed.items.slice(shown).forEach(function (x, k) {
      var t = document.createElement('div');
      t.innerHTML = list ? rkRow(x, shown + k) : pc(x, opt.card ? opt.card(x) : undefined);
      frag.appendChild(t.firstChild);
    });
    inner.appendChild(frag); shown = feed.items.length;
    if (opt.count) opt.count(shown);
    if (!laid && (shown || (!feed.more && !feed.pending.size))) { laid = true; if (opt.laid) opt.laid(); }
    if (!feed.items.length && !feed.pending.size && !feed.res.size && !feed.error) { end.innerHTML = ''; showSkels(list ? 6 : 2); }
    else if (!feed.items.length && !feed.pending.size) end.innerHTML = opt.empty || '';
    else if (feed.more) { end.innerHTML = ''; if (feed.pending.size) showSkels(list ? 6 : 2); }
    else end.innerHTML = opt.done ? opt.done(shown) : '<div class="feed-end"><b>翻完了</b>共 ' + shown + ' 部</div>';
    check();
  }
  function check() {
    if (dead || S.player) return;
    if (!document.body.contains(box)) return stop();
    if (feed.more && !feed.pending.size && end.getBoundingClientRect().top < window.innerHeight + 1100) triggerMore();
  }
  function stop() {
    if (dead) return; dead = true;
    if (off) off(); off = null;
    if (io) { io.disconnect(); io = null; }
    window.removeEventListener('scroll', check); window.removeEventListener('resize', check);
  }
  box.innerHTML = ''; box.appendChild(inner); box.appendChild(end);
  showSkels(list ? 10 : 4);
  off = feed.on(paint);
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) check(); }, { rootMargin: '900px 0px' });
    io.observe(end);
  }
  window.addEventListener('scroll', check, { passive: true }); window.addEventListener('resize', check);
  check();
  return stop;
}

async function searchView(q) {
  var token = ++S.token;
  S.view = 'search'; document.title = (q ? q + ' · ' : '') + '搜索 · 幕间';
  var done = shell('search', '<div class="page"><div class="wrap">' +
    '<form class="bigsearch" id="bigsearch" role="search" style="margin-bottom:clamp(22px,3vw,36px)">' + ICON.search.replace('width="18" height="18"', 'width="24" height="24"') +
    '<input type="search" name="q" autocomplete="off" aria-label="搜索关键词" placeholder="搜索剧名、演员、题材…"' + (q ? ' value="' + esc(q) + '"' : '') + '>' +
    '<button type="button" class="pbtn" id="bigMic" aria-label="语音搜索">' + ICON.mic.replace('width="17" height="17"', 'width="22" height="22"') + '</button>' +
    '<button class="btn btn-solid" type="submit">搜索</button></form><div id="sres"></div></div></div>');
  $('bigsearch').addEventListener('submit', function (e) { e.preventDefault(); var v = (e.target.q.value || '').trim(); if (v) navigate('/search?q=' + encodeURIComponent(v)); });
  var mic = $('bigMic');
  mic.addEventListener('click', function () {
    if (!AI.voiceSupported()) return toast('当前浏览器不支持语音识别');
    mic.classList.add('rec');
    AI.startVoice(function (t) { $('bigsearch').q.value = t; navigate('/search?q=' + encodeURIComponent(t)); }, function () { mic.classList.remove('rec'); });
  });
  var res = $('sres');
  if (!q) {
    res.innerHTML = '<p class="note" style="margin-bottom:12px">大家在搜</p><div class="chips">' + ['龙王', '闪婚', '重生', '逆袭', '战神', '千金', '总裁', '古装'].map(function (w) { return '<a class="chip" href="/search?q=' + encodeURIComponent(w) + '">' + w + '</a>'; }).join('') + '</div><p class="note" style="margin-top:26px">输入剧名、演员或题材；点右边的麦克风可以直接说话。</p>';
    if (!RM) { var inp = $('bigsearch').q; inp.focus(); }
    done();
    return;
  }
  var feed = searchFeed(q);
  res.innerHTML = '<div class="brows-h" style="margin-bottom:18px"><span>「' + esc(q) + '」的检索结果</span><span class="mute num" id="sCount">检索中…</span></div><div id="sBody"></div>';
  stream($('sBody'), feed, {
    gridCls: 'pgrid pgrid-5',
    laid: done,
    count: function (n) { var c = $('sCount'); if (c) c.textContent = n ? '共 ' + n + ' 部' : ''; },
    done: function (n) { return '<div class="feed-end"><b>翻完了</b>共 ' + n + ' 部</div>'; },
    empty: '<div class="empty"><b>' + (feed.error ? '搜索失败' : '没有找到相关短剧') + '</b>' + (feed.error ? '稍后再试' : '换个关键词试试，或者用语音说一说') + '</div>'
  });
  feed.warm(2).catch(function () {});
}

function rowHtml(id, title, cover, sub, hist) {
  return pc({ id: id, title: title, cover: cover, tag: sub });
}
async function mineView(tab) {
  var token = ++S.token;
  S.view = 'mine'; document.title = '我的 · 幕间';
  var done, tabs = [['history', '观看历史'], ['fav', '我的追剧'], ['reserve', '我的预约']];
  done = shell('mine', '<div class="page"><div class="wrap">' + pageH('我的', 'My theatre', '追剧、进度和预约都在这里。') +
    '<div class="seg" role="tablist" aria-label="我的">' + tabs.map(function (t) { return '<button role="tab" aria-selected="' + (t[0] === tab) + '" data-mtab="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
    '<div id="mbody">' + mineSkeleton(10) + '</div>' +
    '</div></div>');
  done();
  app.querySelectorAll('[data-mtab]').forEach(function (b) { b.addEventListener('click', function () { navigate('/mine?tab=' + b.dataset.mtab); }); });
  var body = $('mbody'), html = '';
  if (!S.me.loggedIn) {
    html = '<div class="empty" style="margin-top:6px"><b>还没有登录</b>登录后，追剧和观看进度会跟着你走<br><button class="btn btn-solid" id="login3" style="margin-top:16px">登录</button></div>';
  } else {
    try {
      if (tab === 'fav') {
        var f = (await fetchJSON('/favorites', {}, { cache: false })).items || [];
        html = f.length ? '<div class="pgrid pgrid-5">' + f.map(function (x) { return rowHtml(x.seriesId || x.id, x.title, x.cover, x.episodes ? '全 ' + x.episodes + ' 集' : ''); }).join('') + '</div>' : '<div class="empty"><b>还没有追剧</b>在剧集详情页点「追剧」即可收藏</div>';
      } else if (tab === 'reserve') {
        var r = await fetchJSON('/reservations', {}, { cache: false }), on = r.online || [], up = r.upcoming || [];
        html = (on.length || up.length) ? '<div class="pgrid pgrid-5">' + on.concat(up).map(function (x) { return rowHtml(x.seriesId || x.id, x.title, x.cover, x.online ? '已上线' : '待上线'); }).join('') + '</div>' : '<div class="empty"><b>没有预约</b>在未上线剧集的详情页可以预约</div>';
      } else {
        var h = (await fetchJSON('/history', { limit: 5000 }, { cache: false })).items || [];
        html = h.length ? '<div class="pgrid pgrid-5">' + h.map(function (x) { return rowHtml(x.seriesId, x.title, x.cover, '看到第 ' + ((x.episodeIndex || 0) + 1) + ' 集' + (x.episodeCount ? ' / 共 ' + x.episodeCount + ' 集' : ''), x); }).join('') + '</div>' : '<div class="empty"><b>还没有观看记录</b>去首页挑一部开始追</div>';
      }
    } catch (e) { html = '<div class="empty"><b>加载失败</b>' + esc(e.message) + '<br><button class="btn btn-line btn-sm" id="mineRetry" style="margin-top:16px">重试</button></div>'; }
  }
  if (token !== S.token || !document.body.contains(body)) return;
  body.innerHTML = html;
  var l3 = $('login3'); if (l3) l3.addEventListener('click', loginModal);
  var retry = $('mineRetry'); if (retry) retry.addEventListener('click', function () { mineView(tab); });
}

/* ───────────────── optimized login modal ───────────────── */
var LM_TAB = 'qr';
function loginModal(tab) {
  if (typeof tab !== 'string') tab = '';
  LM_TAB = tab || LM_TAB || 'qr';
  openModal(
    '<div class="lm-top">' +
      '<div class="lm-brand"><b class="seal-box" aria-hidden="true"><i>幕</i><i>间</i></b><div><h3>登录幕间</h3><p>同步追剧清单与跨设备观看进度</p></div></div>' +
      '<button type="button" class="lm-x" id="lmClose" aria-label="关闭">' + ICON.close + '</button>' +
    '</div>' +
    '<div class="seg lm-tabs" role="tablist" aria-label="登录方式"><button type="button" role="tab" data-lm="qr" aria-selected="false">扫码登录</button><button type="button" role="tab" data-lm="phone" aria-selected="false">短信登录</button></div>' +
    '<div class="lm-pane" id="lmQr" role="tabpanel" aria-label="扫码登录"><div class="lm-qr-wrap"><div class="skel lm-qr-skel"></div></div><p class="lm-state">正在生成安全二维码…</p></div>' +
    '<div class="lm-pane" id="lmPhone" role="tabpanel" aria-label="短信登录" hidden>' +
      '<div id="lmPhoneForm">' +
        '<label class="lm-lab" for="lmPhoneNo">手机号码</label><div class="field lm-phone-group"><span class="lm-pre">+86</span><i class="lm-div" aria-hidden="true"></i><input class="inp" id="lmPhoneNo" type="tel" inputmode="numeric" autocomplete="tel" maxlength="11" placeholder="请输入 11 位手机号"></div>' +
        '<label class="lm-lab" for="lmCode">短信验证码</label><div class="field"><input class="inp code" id="lmCode" inputmode="numeric" autocomplete="one-time-code" spellcheck="false" maxlength="6" placeholder="6 位验证码"><button class="btn btn-line btn-sm lm-send" id="lmSend" type="button">获取验证码</button></div>' +
        '<p class="lm-err" id="lmErr" aria-live="polite"></p>' +
        '<button class="btn btn-solid lm-go" id="lmLogin" type="button">立即登录</button>' +
        '<p class="lm-tip">验证码 60 秒内限发一次 · 账号信息仅用于同步观影记录</p>' +
      '</div>' +
      '<div id="lmMfa" class="lm-mfa" hidden>' +
        '<div class="lm-mfa-hd">需要短信二次验证</div>' +
        '<p class="lm-mfa-tip">请使用本机手机号发送下方短信内容到指定号码，发送完成后点击下方按钮确认登录：</p>' +
        '<div class="lm-mfa-rows">' +
          '<div class="lm-mfa-row"><div><span>接收号码</span><code id="lmMfaNum"></code></div><button type="button" class="btn btn-line btn-sm lm-copy" data-copy="lmMfaNum">复制</button></div>' +
          '<div class="lm-mfa-row"><div><span>短信内容</span><code id="lmMfaContent"></code></div><button type="button" class="btn btn-line btn-sm lm-copy" data-copy="lmMfaContent">复制</button></div>' +
        '</div>' +
        '<p class="lm-err" id="lmMfaErr" aria-live="polite"></p>' +
        '<button class="btn btn-solid lm-go" id="lmVerify" type="button">我已发送，完成验证</button>' +
        '<button class="btn btn-line lm-mfa-back" id="lmMfaBack" type="button">返回修改手机号</button>' +
      '</div>' +
    '</div>',
    'modal-login'
  );
  var pane = { qr: $('lmQr'), phone: $('lmPhone') };
  function show(t) {
    LM_TAB = t;
    modalEl.querySelectorAll('[data-lm]').forEach(function (b) { var on = b.dataset.lm === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    Object.keys(pane).forEach(function (k) { pane[k].hidden = k !== t; });
    var f = t === 'phone' ? $('lmPhoneNo') : $('lmClose'); if (f) f.focus();
  }
  modalEl.querySelectorAll('[data-lm]').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.lm); }); });
  $('lmClose').addEventListener('click', closeModal);
  show(LM_TAB);

  /* QR flow */
  var poll = 0, token = '', cd = 0;
  function stopAll() { clearInterval(poll); poll = 0; clearInterval(cd); cd = 0; }
  modalEl._stop = stopAll;
  function fetchQr() {
    var box = pane.qr; token = ''; clearInterval(poll); poll = 0;
    box.innerHTML = '<div class="lm-qr-wrap"><div class="skel lm-qr-skel"></div></div><p class="lm-state">正在生成安全二维码…</p>';
    post('/login/start', {}).then(function (r) {
      if (!document.body.contains(box)) return;
      token = r.token;
      box.innerHTML = '<div class="lm-qr-wrap"><div class="lm-qr-frame"><img class="lm-qr" src="' + esc(r.qr) + '" alt="登录二维码"><div class="lm-qr-mask" id="lmMask" hidden><span>二维码已过期</span><button class="btn btn-solid btn-sm" id="lmRefresh" type="button">' + ICON.refresh + '刷新二维码</button></div></div></div>' +
        '<p class="lm-state" id="lmState" aria-live="polite"><i class="lm-dot"></i>请使用红果短剧 App 扫码登录</p>' +
        '';
      $('lmRefresh').addEventListener('click', fetchQr);
      poll = setInterval(function () {
        if (!document.body.contains(box)) return stopAll();
        get('/login/poll', { token: token }).then(function (st) {
          if (!document.body.contains(box)) return;
          var el = $('lmState'), mask = $('lmMask'), state = st && st.state;
          if (state === 'confirmed') { stopAll(); el.innerHTML = '<i class="lm-dot ok"></i>登录成功，正在进入…'; el.classList.add('ok'); done(); }
          else if (state === 'expired') { clearInterval(poll); poll = 0; el.textContent = '二维码已过期，请刷新重试'; box.querySelector('.lm-qr').classList.add('off'); mask.hidden = false; }
          else if (state === 'scanned' || state === 'pending' || state === 'scanning') el.innerHTML = '<i class="lm-dot ok"></i>已扫码，请在手机上点击确认';
        }).catch(function () {});
      }, 2000);
    }).catch(function (e) {
      if (!document.body.contains(box)) return;
      box.innerHTML = '<div class="empty lm-empty"><b>二维码暂不可用</b>' + esc(e.message) + '</div><button class="btn btn-line btn-sm" id="lmRetry" type="button">' + ICON.refresh + '重试</button>';
      $('lmRetry').addEventListener('click', fetchQr);
    });
  }
  var busy = false;
  async function done() {
    if (busy) return; busy = true;
    try { S.me = await get('/me'); } catch (e) {}
    busy = false; closeModal(); toast('登录成功');
    var m = $('mast'); if (m) { m.outerHTML = mast(S.view, { stage: !!(stage && stage.isCard()) }); bindMast(); updateMast(); }
    if (S.view === 'mine' || S.view === 'settings') route();
  }
  fetchQr();

  /* Phone SMS flow */
  var sess = '', left = 0;
  var phoneEl = $('lmPhoneNo'), codeEl = $('lmCode'), send = $('lmSend'), errEl = $('lmErr');
  function setErr(m) { if (errEl) errEl.textContent = m || ''; }
  function tick() { send.textContent = left > 0 ? left + 's 后重发' : '获取验证码'; send.disabled = left > 0; }
  phoneEl.addEventListener('input', function () { setErr(''); });
  codeEl.addEventListener('input', function () { setErr(''); });
  send.addEventListener('click', async function () {
    var v = phoneEl.value.replace(/\D/g, '');
    if (!/^1\d{10}$/.test(v)) { setErr('请输入正确的 11 位中国大陆手机号'); phoneEl.focus(); return; }
    setErr(''); send.disabled = true; send.textContent = '发送中…';
    try {
      var x = await post('/login/phone/send', { phone: v }); sess = x.sessionId || '';
      toast('验证码已发送'); left = 60; clearInterval(cd); cd = setInterval(function () { left--; tick(); if (left <= 0) clearInterval(cd); }, 1000); tick();
      codeEl.focus();
    } catch (e) { send.disabled = false; tick(); setErr(e.message); }
  });
  phoneEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') send.click(); });
  codeEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') $('lmLogin').click(); });
  var phoneForm = $('lmPhoneForm'), mfaBox = $('lmMfa'), mfaErr = $('lmMfaErr');
  function showMfa(number, content) {
    if ($('lmMfaNum')) $('lmMfaNum').textContent = number || '—';
    if ($('lmMfaContent')) $('lmMfaContent').textContent = content || '—';
    if (mfaErr) mfaErr.textContent = '';
    if (phoneForm) phoneForm.hidden = true;
    if (mfaBox) mfaBox.hidden = false;
  }
  function hideMfa() {
    if (mfaBox) mfaBox.hidden = true;
    if (phoneForm) phoneForm.hidden = false;
    if (mfaErr) mfaErr.textContent = '';
  }
  modalEl.querySelectorAll('.lm-copy').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var t = $(btn.dataset.copy), val = t ? t.textContent.trim() : '';
      if (!val || val === '—') return;
      if (navigator.clipboard) navigator.clipboard.writeText(val).then(function () { toast('已复制：' + val); }, function () { toast('请长按或选中复制'); });
      else toast('请选中上方内容复制');
    });
  });
  if ($('lmMfaBack')) $('lmMfaBack').addEventListener('click', hideMfa);
  if ($('lmVerify')) $('lmVerify').addEventListener('click', async function () {
    var vb = $('lmVerify');
    if (mfaErr) mfaErr.textContent = '';
    vb.disabled = true; vb.textContent = '验证中…';
    try {
      var r = await post('/login/phone/verify', { sessionId: sess });
      if (r && r.status === 'ok') { stopAll(); done(); return; }
      if (mfaErr) mfaErr.textContent = (r && r.message) || '尚未检测到短信，请确认已发送后重试';
    } catch (e) {
      if (mfaErr) mfaErr.textContent = e.message;
    }
    vb.disabled = false; vb.textContent = '我已发送，完成验证';
  });
  $('lmLogin').addEventListener('click', async function () {
    var code = codeEl.value.trim();
    if (!sess) { setErr('请先点击「获取验证码」'); return; }
    if (!/^\d{4,8}$/.test(code)) { setErr('请输入收到的 4–8 位数字验证码'); codeEl.focus(); return; }
    setErr('');
    var b = $('lmLogin'); b.disabled = true; b.textContent = '登录中…';
    try {
      var x = await post('/login/phone/login', { sessionId: sess, code: code });
      if (x && x.status === 'ok') { stopAll(); done(); }
      else if (x && x.status === 'mfa') { showMfa(x.number, x.content); }
      else { setErr((x && x.message) || '等待确认，请稍后重试'); }
    } catch (e) { setErr(e.message); }
    b.disabled = false; b.textContent = '立即登录';
  });
}

/* ───────────────── boot & bulletproof router ───────────────── */
async function ensureOptions() {
  if (S.opts) return S.opts;
  try { S.opts = await fetchJSON('/category/options', { type: '' }); } catch (e) { S.opts = { boards: [], types: [] }; }
  return S.opts;
}
var openT = 0;
function opening() { return !!(S.open && !S.open.released); }
function openingReady() {
  if (!opening()) return;
  S.open.released = true; clearTimeout(openT);
  document.body.classList.remove('opening'); document.body.classList.add('opened');
  if (stage) stage.enter();
  if (fx) { setTimeout(function () { fx.release(); }, 220); }
  else {
    var veil = $('veil'); if (veil) { veil.classList.add('off'); setTimeout(function () { veil.remove(); }, 450); }
    var fb = $('openCurtainFb');
    if (fb) {
      setTimeout(function () {
        fb.classList.remove('shut');
        setTimeout(function () { fb.remove(); openingDone(); }, 860);
      }, 180);
    } else {
      setTimeout(openingDone, 450);
    }
  }
}
function welcome() {
  try { if (localStorage.getItem('mj.welcome.v1')) return; } catch (e) {}
  openModal('<p class="kicker" id="welcomeTitle">WELCOME · 幕间</p><div class="welcome-credits"><a href="https://www.workbuddy.cn/" target="_blank" rel="noopener noreferrer"><img src="app/icons/workbuddy.svg" alt="WorkBuddy"></a><span>×</span><a href="https://www.zhipuai.cn/" target="_blank" rel="noopener noreferrer"><img src="app/icons/glm.png" alt="GLM-5.4"></a><span>×</span><a href="https://github.com/Amor5207/lvguo-core" target="_blank" rel="noopener noreferrer"><img src="app/icons/lvguo.png" alt="Lvguo Core"></a></div><p>由 <a href="https://www.workbuddy.cn/" target="_blank" rel="noopener noreferrer">WorkBuddy</a> 和 <a href="https://www.zhipuai.cn/" target="_blank" rel="noopener noreferrer">GLM-5.4</a> 辅助开发，基于 <a href="https://github.com/Amor5207/lvguo-core" target="_blank" rel="noopener noreferrer">lvguo-core</a>。</p><p>页面及功能由 AI 辅助生成，可能存在错误或不完善之处；展示内容来自第三方，准确性、完整性和可用性无法保证，请自行判断。</p><div class="welcome-actions"><button class="btn btn-solid" id="welcomeOk">我知道了</button></div>', 'welcome-modal');
  modalEl.querySelector('.modal').setAttribute('aria-labelledby', 'welcomeTitle');
  function dismiss() { try { localStorage.setItem('mj.welcome.v1', '1'); } catch (e) {} closeModal(); }
  $('welcomeOk').onclick = dismiss;
}
function openingDone() { welcome(); document.body.classList.remove('curtain'); var cue = $('openCue'); if (cue) { cue.classList.add('off'); setTimeout(function () { cue.remove(); }, 700); } }
function startOpening() {
  var veil = $('veil');
  S.open = { released: false };
  document.body.classList.add('opening', 'curtain');
  if (fx) {
    fx.curtain({ from: -0.05, wait: true, dur: 1.35, done: openingDone });
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (veil) { veil.classList.add('off'); setTimeout(function () { veil.remove(); }, 500); }
    }); });
  } else {
    var fb = document.createElement('div');
    fb.id = 'openCurtainFb';
    fb.className = 'pl-curtain-fb on shut';
    fb.setAttribute('aria-hidden', 'true');
    fb.innerHTML = '<div class="curtain-l"></div><div class="curtain-r"></div>';
    document.body.appendChild(fb);
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (veil) { veil.classList.add('off'); setTimeout(function () { veil.remove(); }, 500); }
    }); });
  }
  openT = setTimeout(openingReady, 9000);
}
function route(ev) {
  clearPlayWait();
  clearTimeout(holdScroll._t);
  var hash = location.pathname + location.search;
  var r = parseHash(), p = r.path, q = r.query;
  var isPop = !!(ev && ev.type === 'popstate');
  var isHash = !!(ev && ev.type === 'hashchange');

  /* Case 1: browser Back while player is open -> close player, keep current page intact */
  if (isPop && S.player) {
    var y1 = (S.resume && typeof S.resume.y === 'number') ? S.resume.y : window.scrollY;
    S.resume = null; S.restoreY = 0;
    S.player.close(true);
    window.scrollTo(0, y1); window.dispatchEvent(new Event('scroll'));
    return;
  }
  /* Case 2: player's own close() called history.back() -> consume popstate without repainting */
  if (isPop && S.resume && S.resume.pop && S.resume.hash === hash) {
    var y2 = (history.state && typeof history.state.y === 'number') ? history.state.y : S.resume.y;
    S.resume = null; S.restoreY = 0;
    window.scrollTo(0, y2); window.dispatchEvent(new Event('scroll'));
    return;
  }
  /* Avoid duplicate render when both popstate & hashchange fire for the same hash */
  if (isHash && hash === S.currentHash && !S.player) return;

  S.currentHash = hash;
  S.resume = null;
  document.body.classList.remove('opened');
  S.restoreY = !isPop ? 0 : ((history.state && typeof history.state.y === 'number') ? history.state.y : 0);
  if (S.player) S.player.close(true);
  if (stage) stage.unmount();
  closeModal();
  if (p === '/' || p === '') return homeView();
  if (p.indexOf('/detail/') === 0) return detailView(p.slice(8));
  if (p === '/search') return searchView(q.q || '');
  if (p === '/rank') return rankView(q);
  if (p === '/category') return categoryView(q);
  if (p === '/mine') return mineView(q.tab || 'history');
  return homeView();
}
window.__mj = S;
window.__gl = { stage: stage, fx: fx };
if (!PHONE) { fetchJSON('/home').catch(function () {}); fetchJSON('/history', { limit: 40 }).catch(function () {}); ensureOptions(); }
(async function boot() {
  if (PHONE) return;
  startOpening();
  var cs = get('/capabilities').catch(function () { return {}; }), ms = get('/me').catch(function () { return { loggedIn: false }; });
  S.caps = await cs; S.me = await ms;
  window.addEventListener('popstate', route);

  route();
})();

/* Overlay scrollbar for the document; native scrolling and keyboard controls stay intact. */
(function () {
  if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  var track = document.createElement('div'), thumb = document.createElement('div'), timer;
  track.className = 'page-scrollbar'; track.setAttribute('aria-hidden', 'true');
  thumb.className = 'page-scrollbar-thumb'; track.appendChild(thumb); document.body.appendChild(track);
  document.documentElement.classList.add('overlay-scrollbar');
  function update() {
    var root = document.documentElement, total = root.scrollHeight, view = root.clientHeight, range = Math.max(0, total - view);
    var height = Math.max(38, view * view / Math.max(total, 1));
    track.hidden = !range || !!document.getElementById('player');
    thumb.style.height = height + 'px'; thumb.style.transform = 'translateY(' + (range ? (view - height) * window.scrollY / range : 0) + 'px)';
  }
  function show() { update(); track.classList.add('active'); clearTimeout(timer); timer = setTimeout(function () { track.classList.remove('active'); }, 1200); }
  window.addEventListener('scroll', show, { passive: true }); window.addEventListener('resize', update);
  if (window.ResizeObserver) new ResizeObserver(update).observe(document.body);
  track.addEventListener('pointerdown', function (e) {
    e.preventDefault(); track.setPointerCapture(e.pointerId); track.classList.add('dragging');
    var startY = e.clientY, startScroll = window.scrollY, isThumb = e.target === thumb;
    function move(ev) {
      var root = document.documentElement, range = root.scrollHeight - root.clientHeight, travel = root.clientHeight - thumb.offsetHeight;
      if (travel > 0) window.scrollTo(0, isThumb ? startScroll + (ev.clientY - startY) * range / travel : (ev.clientY - thumb.offsetHeight / 2) * range / travel);
    }
    function end() { track.classList.remove('dragging'); track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', end); track.removeEventListener('pointercancel', end); show(); }
    track.addEventListener('pointermove', move); track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
    if (!isThumb) move(e);
  });
  update();
})();
