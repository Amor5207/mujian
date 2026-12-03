import * as THREE from 'three';

/* ───────────────────────── shader chunks ───────────────────────── */
const NOISE = /* glsl */`
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int k = 0; k < 4; k++){ v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

const FILM = /* glsl */`
vec3 film(vec3 c, vec2 st, float grain, float vig, float time, vec2 res){
  float g = hash(st * res + vec2(fract(time * 13.73), fract(time * 7.31)) * 173.0) - 0.5;
  c += g * grain;
  float v = smoothstep(1.12, 0.30, length((st - 0.5) * vec2(1.12, 1.0)));
  c *= mix(1.0, v, vig);
  return c;
}
`;

const VERT_PLAIN = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/* poster card: subdivided plane, cursor ripple + gentle transition breath + lacquer glare */
const VERT_CARD = /* glsl */`
uniform vec2 uMouse; uniform float uHover; uniform float uTime; uniform float uMix; uniform float uMotion;
varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
void main(){
  vUv = uv;
  vec3 p = position;
  float warpEnv = sin(clamp(uMix, 0.0, 1.0) * 3.14159) * uMotion;
  float ripple = sin(uv.x * 5.2 + uv.y * 4.1 - uMix * 6.28318) * 0.065 * warpEnv;
  p.z += ripple + warpEnv * 0.04;                                 /* organic 3D wave warp that relaxes flat on arrival */
  vec2 dm = (uv - uMouse) * vec2(0.7, 1.0);
  float d = length(dm);
  float g = exp(-d * d * 70.0);
  p.z += g * uHover * 0.10 * uMotion;
  p.z += sin(d * 30.0 - uTime * 4.5) * exp(-d * 7.5) * 0.011 * uHover * uMotion;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWp = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/* smooth filmic cross-dissolve with subtle depth settle & warm lacquer sheen — no muddy gray wipe */
const FRAG_CARD = /* glsl */`
uniform sampler2D uA; uniform sampler2D uB;
uniform float uMix; uniform float uTime; uniform vec2 uMouse; uniform float uHover; uniform float uSheen;
uniform vec2 uRes; uniform float uLoadA; uniform float uLoadB; uniform float uMotion;
varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
${NOISE}
${FILM}
vec3 pick(sampler2D t, vec2 uv, float amt){
  uv = clamp(uv, 0.001, 0.999);
  return vec3(
    texture2D(t, clamp(uv + vec2(amt, 0.0), 0.001, 0.999)).r,
    texture2D(t, uv).g,
    texture2D(t, clamp(uv - vec2(amt, 0.0), 0.001, 0.999)).b
  );
}
void main(){
  vec2 st = vUv;
  vec2 dm = st - uMouse;
  float md = length(dm * vec2(0.7, 1.0));
  st -= dm * exp(-md * md * 60.0) * uHover * 0.032 * uMotion;

  float p = clamp(uMix, 0.0, 1.0);
  float e = p * p * p * (p * (p * 6.0 - 15.0) + 10.0);            /* smootherstep */
  float g = sin(p * 3.14159) * uMotion;                           /* 0 -> 1 -> 0 distortion envelope */

  /* organic liquid-lens warp transition: old cover warps smoothly into new cover and settles crisp (zero gray wipe) */
  float n1 = fbm(st * vec2(3.2, 4.2) + vec2(p * 1.4, -p * 0.9)) - 0.5;
  float n2 = fbm(st * vec2(3.8, 3.0) + vec2(-p * 1.1, p * 1.3) + 4.2) - 0.5;
  vec2 flow = vec2(n1, n2) * 0.14 * g;
  vec2 fromC = st - 0.5;
  float r2 = dot(fromC, fromC);
  vec2 lens = fromC * (r2 * 0.24 * g);

  vec2 uvA = st + flow * (0.4 + 0.9 * e) + lens * e;
  vec2 uvB = st - flow * (0.4 + 0.9 * (1.0 - e)) - lens * (1.0 - e);
  float ca = 0.0012 + 0.0075 * g;

  vec3 A = mix(vec3(0.06, 0.048, 0.042), pick(uA, uvA, ca), uLoadA);
  vec3 B = mix(vec3(0.06, 0.048, 0.042), pick(uB, uvB, ca), uLoadB);

  vec3 c = mix(A, B, e);
  c += vec3(1.0, 0.93, 0.82) * g * 0.035;

  vec3 V = normalize(cameraPosition - vWp);
  vec3 N = normalize(vN);
  vec3 L = normalize(vec3(-0.55, 0.75, 0.8));
  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 34.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  /* Keep the image warp without the diagonal specular sheen. */
  c = film(c, vUv, 0.022, 0.20, uTime, uRes);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* backdrop: single-pass cover crop (fixed double-cover bug), lush depth-of-field bokeh, theatrical scrim */
function makeFragBack(isWebGL2) {
  const softCoverFn = isWebGL2 ? /* glsl */`
/* pure hardware trilinear mipmap optical blur: real cover image stays recognizable with ZERO discrete-tap ghosting (重影) */
vec3 softCover(sampler2D tex, vec2 uv, float loaded){
  if (loaded < 0.5) return vec3(0.055, 0.036, 0.034);
  float lod = clamp(2.6 + uBlur * 2.4, 2.2, 4.6);
  vec3 mid = texture2D(tex, uv, lod).rgb;
  vec3 wide = texture2D(tex, uv, lod + 1.6).rgb;
  return mix(mid, wide, 0.38);
}
` : /* glsl */`
/* WebGL1 fallback soft blur for NPOT cover textures without mipmaps */
vec3 softCover(sampler2D tex, vec2 uv, float loaded){
  if (loaded < 0.5) return vec3(0.055, 0.036, 0.034);
  float r = 0.014 + uBlur * 0.018;
  vec2 d = vec2(r, r * (uRes.x / max(uRes.y, 1.0)));
  vec3 c = texture2D(tex, uv).rgb * 0.24;
  c += texture2D(tex, clamp(uv + vec2( d.x, 0.0), 0.002, 0.998)).rgb * 0.11;
  c += texture2D(tex, clamp(uv + vec2(-d.x, 0.0), 0.002, 0.998)).rgb * 0.11;
  c += texture2D(tex, clamp(uv + vec2(0.0,  d.y), 0.002, 0.998)).rgb * 0.11;
  c += texture2D(tex, clamp(uv + vec2(0.0, -d.y), 0.002, 0.998)).rgb * 0.11;
  c += texture2D(tex, clamp(uv + vec2( d.x,  d.y), 0.002, 0.998)).rgb * 0.08;
  c += texture2D(tex, clamp(uv + vec2(-d.x,  d.y), 0.002, 0.998)).rgb * 0.08;
  c += texture2D(tex, clamp(uv + vec2( d.x, -d.y), 0.002, 0.998)).rgb * 0.08;
  c += texture2D(tex, clamp(uv + vec2(-d.x, -d.y), 0.002, 0.998)).rgb * 0.08;
  return c;
}
`;
  return /* glsl */`
uniform sampler2D uA; uniform sampler2D uB;
uniform float uMix; uniform float uTime; uniform vec2 uRes; uniform float uTa; uniform float uTb;
uniform float uBlur; uniform float uBias; uniform float uDark; uniform float uZoom; uniform float uSpot;
uniform float uLoadA; uniform float uLoadB; uniform float uMotion; uniform float uFlip; uniform float uSide; uniform float uFlat;
varying vec2 vUv;
${NOISE}
${FILM}
vec2 cover(vec2 st, float ta, float bias){
  float va = uRes.x / max(uRes.y, 1.0);
  vec2 r = vec2(1.0, 1.0);
  if (ta > va) r.x = va / ta; else r.y = ta / max(va, 0.01);
  vec2 ctr = vec2(0.5, 0.5 + (0.5 - bias) * (1.0 - r.y));
  return clamp(ctr + (st - 0.5) * r, 0.002, 0.998);
}
${softCoverFn}
void main(){
  vec2 st = (vUv - 0.5) / (uZoom * 1.04) + 0.5;
  vec2 uvA = cover(st, uTa, uBias);
  vec2 uvB = cover(st, uTb, uBias);
  float p = uMix * uMix * (3.0 - 2.0 * uMix);

  vec3 a = softCover(uA, uvA, uLoadA);
  vec3 b = softCover(uB, uvB, uLoadB);
  vec3 c = mix(a, b, p);

  /* cinematic film grade: preserve real image mood & warmth without murky mud */
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(lum), c, 1.12) * vec3(1.03, 0.99, 0.95);
  c *= (1.0 - uDark * 0.56);

  /* smooth directional theatre scrim: protects typography on copy side while letting the cover breathe on stage side */
  float side = mix(vUv.x, 1.0 - vUv.x, uFlip);
  float copyScrim = mix(1.0 - uSide * 0.84, 1.0, smoothstep(0.12, 0.72, side));
  c *= copyScrim;

  /* top masthead & stage floor grounding */
  c *= mix(0.24, 1.0, smoothstep(0.0, 0.34, vUv.y));
  c *= 1.0 - 0.40 * smoothstep(0.76, 1.0, vUv.y);
  c = mix(c, c * 0.58, uFlat);

  /* subtle theatrical follow-spot */
  float spotX = mix(0.72, 0.28, uFlip);
  float sx = (vUv.x - spotX) * 1.85, sy = (vUv.y - 0.86) * 1.4;
  c += vec3(1.0, 0.85, 0.65) * exp(-(sx * sx + sy * sy)) * (uSpot * 0.65);

  c = film(c, vUv, 0.018, 0.38, uTime, uRes * 2.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
}

/* the board the poster is mounted on: lambert-lit edges give it real thickness */
const FRAG_SLAB = /* glsl */`
varying vec3 vN; varying vec2 vUv;
void main(){
  float l = dot(normalize(vN), normalize(vec3(-0.55, 0.75, 0.8))) * 0.5 + 0.5;
  vec3 c = mix(vec3(0.028, 0.022, 0.020), vec3(0.28, 0.22, 0.18), l * l);
  c += vec3(0.92, 0.80, 0.62) * pow(max(vUv.y, 0.0), 40.0) * 0.14;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* soft contact shadow behind the card */
const FRAG_SHADOW = /* glsl */`
varying vec2 vUv;
void main(){
  float d = length((vUv - 0.5) * vec2(1.9, 1.25));
  float a = smoothstep(0.62, 0.05, d);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * 0.75);
}
`;

/* ───────────────────────── texture pool ───────────────────────── */
const texCache = new Map();
let useMipmaps = true;
export function loadTexture(url) {
  if (!url) return null;
  let e = texCache.get(url);
  if (!e) {
    e = { tex: null, wait: [], ref: 0 };
    texCache.set(url, e);
    new THREE.TextureLoader().setCrossOrigin('anonymous').load(url, function (t) {
      t.colorSpace = THREE.SRGBColorSpace;
      if (useMipmaps) {
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = 4;
      } else {
        t.minFilter = THREE.LinearFilter;
        t.generateMipmaps = false;
      }
      e.tex = t;
      e.wait.forEach(function (f) { f(t); });
      e.wait = [];
    }, undefined, function () { e.wait = []; });
  }
  return {
    then(f) { if (e.tex) f(e.tex); else e.wait.push(f); },
    get() { return e.tex; }
  };
}
export function preloadTextures(urls) { (urls || []).forEach(function (u) { loadTexture(u); }); }

function createRenderer(canvas) {
  try {
    return new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'default' });
  } catch (e) {
    try {
      return new THREE.WebGLRenderer({ canvas: canvas, antialias: false, alpha: true });
    } catch (e2) {
      return null;
    }
  }
}

/* ───────────────────────── stage (hero / detail backdrop) ───────────────────────── */
export function createStage(canvas) {
  var renderer = createRenderer(canvas);
  if (!renderer) return null;
  var isWebGL2 = !!renderer.capabilities.isWebGL2;
  if (!isWebGL2) useMipmaps = false;
  var perf = { n: 0, sum: 0, level: 0 }, BASE_PR = Math.min(window.devicePixelRatio || 1, window.innerWidth < 1080 ? 1.5 : 2);
  function applyPR() { renderer.setPixelRatio(Math.max(0.4, BASE_PR * (1 - perf.level * 0.2))); }
  applyPR();
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  function fit(){ renderer.setSize(document.documentElement.clientWidth, window.innerHeight, false); }
  fit();

  var scene = new THREE.Scene();
  var FOV = 30, DIST = 10;
  var HV = 2 * DIST * Math.tan(FOV * Math.PI / 360);
  var camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, DIST);

  var backMat = new THREE.ShaderMaterial({
    vertexShader: VERT_PLAIN, fragmentShader: makeFragBack(isWebGL2),
    uniforms: {
      uA: { value: null }, uB: { value: null }, uMix: { value: 0 }, uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) }, uTa: { value: 0.7 }, uTb: { value: 0.7 },
      uBlur: { value: 1 }, uBias: { value: 0.26 }, uDark: { value: 0.36 }, uZoom: { value: 1 }, uSpot: { value: 0.22 },
      uLoadA: { value: 0 }, uLoadB: { value: 0 }, uMotion: { value: 1 }, uFlip: { value: 0 }, uSide: { value: 0.84 }, uFlat: { value: 0 }
    }
  });
  var back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backMat);
  back.position.z = -5;
  scene.add(back);

  var cardMat = new THREE.ShaderMaterial({
    vertexShader: VERT_CARD, fragmentShader: FRAG_CARD,
    uniforms: {
      uA: { value: null }, uB: { value: null }, uMix: { value: 0 }, uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) }, uHover: { value: 0 }, uSheen: { value: 1 },
      uRes: { value: new THREE.Vector2(1, 1) }, uLoadA: { value: 0 }, uLoadB: { value: 0 }, uMotion: { value: 1 }
    }
  });
  var card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 48, 64), cardMat);
  var slab = new THREE.Mesh(new THREE.BoxGeometry(1.014, 1.01, 0.05), new THREE.ShaderMaterial({ vertexShader: VERT_CARD, fragmentShader: FRAG_SLAB }));
  slab.position.z = -0.027;
  card.add(slab);
  var shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 1.34), new THREE.ShaderMaterial({
    vertexShader: VERT_PLAIN, fragmentShader: FRAG_SHADOW, transparent: true, depthWrite: false
  }));
  shadow.position.set(-0.075, -0.06, -0.55);
  card.add(shadow);
  scene.add(card);

  var state = {
    el: null, slot: null, cfg: null, visible: false, hasCard: true,
    current: null, curUrl: '', mixing: false, onMixEnd: null,
    hover: 0, hoverT: 0, mx: 0, my: 0, tmx: 0, tmy: 0,
    rect: { x: 0, y: 0, w: 1, h: 1, top: 0 }, slotRect: null,
    entering: 0, scrollY: 0, running: true, time: 0, paused: false
  };
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  var last = performance.now(), raf = 0;

  function apply(img) {
    if (!img || !img.image) return 0.7;
    return img.image.width / img.image.height;
  }
  function setA(t) { cardMat.uniforms.uA.value = t; backMat.uniforms.uA.value = t; cardMat.uniforms.uLoadA.value = t ? 1 : 0; backMat.uniforms.uLoadA.value = t ? 1 : 0; backMat.uniforms.uTa.value = apply(t); }
  function setB(t) { cardMat.uniforms.uB.value = t; backMat.uniforms.uB.value = t; cardMat.uniforms.uLoadB.value = t ? 1 : 0; backMat.uniforms.uLoadB.value = t ? 1 : 0; backMat.uniforms.uTb.value = apply(t); }

  function mount(el, opts) {
    state.el = el; state.cfg = opts || {};
    state.slot = document.getElementById('heroSlot');
    state.hasCard = !!state.slot && getComputedStyle(state.slot).display !== 'none';
    state.visible = true; state.entering = 1;
    canvas.style.opacity = '1';
    back.visible = true; card.visible = state.hasCard;
    backMat.uniforms.uBlur.value = state.cfg.blur != null ? state.cfg.blur : 0.72;
    backMat.uniforms.uDark.value = state.cfg.dark != null ? state.cfg.dark : 0.34;
    backMat.uniforms.uBias.value = state.cfg.bias != null ? state.cfg.bias : 0.28;
    backMat.uniforms.uSpot.value = state.cfg.spot != null ? state.cfg.spot : 0.24;
    backMat.uniforms.uFlip.value = state.cfg.flip ? 1 : 0;
    backMat.uniforms.uSide.value = state.hasCard ? (state.cfg.side != null ? state.cfg.side : 0.84) : 0;
    backMat.uniforms.uFlat.value = state.hasCard ? 0 : 1;
    state.zoom = state.cfg.zoom != null ? state.cfg.zoom : 1.04;
    cardMat.uniforms.uSheen.value = state.cfg.sheen != null ? state.cfg.sheen : 1;
    measure();
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('click', onClick);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }
  function unmount() {
    if (state.el) {
      state.el.removeEventListener('pointermove', onMove);
      state.el.removeEventListener('pointerleave', onLeave);
      state.el.removeEventListener('click', onClick);
    }
    state.el = null; state.slot = null; state.visible = false; state.current = null; state.curUrl = '';
    cardMat.uniforms.uMix.value = 0; backMat.uniforms.uMix.value = 0; state.mixing = false; state.onMixEnd = null;
    state.hover = 0; state.hoverT = 0; state.entering = 0;
    card.visible = false; back.visible = false;
    canvas.style.opacity = '0';
    renderer.setScissorTest(false); renderer.clear();
  }
  function measure() {
    if (!state.el) return;
    state.slot = document.getElementById('heroSlot');
    state.hasCard = !!state.slot && getComputedStyle(state.slot).display !== 'none';
    card.visible = state.hasCard;
    if (state.cfg) {
      backMat.uniforms.uSide.value = state.hasCard ? (state.cfg.side != null ? state.cfg.side : 0.84) : 0;
      backMat.uniforms.uFlat.value = state.hasCard ? 0 : 1;
    }
    var top = 0, n = state.el;
    while (n && n.offsetParent !== null && n.tagName !== 'BODY') { top += n.offsetTop; n = n.offsetParent; }
    if (!n || n.tagName !== 'BODY') { var r = state.el.getBoundingClientRect(); top = r.top + window.scrollY; }
    state.rect.w = state.el.offsetWidth; state.rect.h = state.el.offsetHeight; state.rect.top = top;
    state.slotRect = (state.hasCard && state.slot) ? state.slot.getBoundingClientRect() : null;
    state.layoutDirty = true;
  }
  function layout() {
    var R = state.rect, ppu = R.h / HV, Wv = HV * (R.w / R.h);
    var sc = ((DIST + 5) / DIST) * 1.3;
    back.scale.set(Wv * sc, HV * sc, 1);
    if (state.slotRect) {
      var s = state.slotRect, cx = s.left + s.width / 2 - (document.documentElement.clientWidth - R.w) / 2;
      var cy = s.top + window.scrollY - R.top + s.height / 2;
      var base = state.cfg.rot != null ? state.cfg.rot : -0.24;
      state.cardBase = { x: (cx - R.w / 2) / ppu, y: (R.h / 2 - cy) / ppu, w: s.width / ppu, h: s.height / ppu, rot: base };
    }
    state.layoutDirty = false;
  }
  function setTexture(url, instant) {
    if (!url || (url === state.curUrl && !instant)) return;
    state.curUrl = url;
    return loadTexture(url).then(function (t) {
      if (state.curUrl !== url) return;
      if (instant || !state.current) {
        setA(t); setB(t); state.current = t;
        cardMat.uniforms.uMix.value = 0; backMat.uniforms.uMix.value = 0; state.mixing = false;
      } else {
        if (state.mixing && cardMat.uniforms.uB.value) setA(cardMat.uniforms.uB.value);
        setB(t); state.mixing = true;
        cardMat.uniforms.uMix.value = 0.0001; backMat.uniforms.uMix.value = 0.0001;
      }
    });
  }
  function hit(px, py) {
    if (!state.hasCard || !card.visible) return false;
    var r = state.el.getBoundingClientRect();
    ndc.x = ((px - r.left) / r.width) * 2 - 1; ndc.y = -((py - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObject(card, false).length > 0;
  }
  function localUv(px, py) {
    var r = state.el.getBoundingClientRect();
    ndc.x = ((px - r.left) / r.width) * 2 - 1; ndc.y = -((py - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var h = raycaster.intersectObject(card, false)[0];
    return h ? h.uv : null;
  }
  function onMove(e) {
    if (!state.hasCard) return;
    var r = state.el.getBoundingClientRect();
    state.tmx = ((e.clientX - r.left) / r.width) * 2 - 1; state.tmy = -(((e.clientY - r.top) / r.height) * 2 - 1);
    var over = hit(e.clientX, e.clientY);
    state.hoverT = over ? 1 : 0;
    state.el.style.cursor = over ? 'pointer' : '';
    if (over) { var uv = localUv(e.clientX, e.clientY); if (uv) cardMat.uniforms.uMouse.value.set(uv.x, uv.y); }
  }
  function onLeave() { state.hoverT = 0; state.tmx = 0; state.tmy = 0; if (state.el) state.el.style.cursor = ''; }
  function onClick(e) {
    if (!state.hasCard) return;
    if (e.target.closest('a,button,input,form,.bill,.hero-copy,.det-copy')) return;
    if (hit(e.clientX, e.clientY) && state.cfg.onCard) state.cfg.onCard();
  }
  function loop(now) {
    raf = 0;
    if (!state.el) return;
    var raw = (now - last) / 1000, dt = Math.min(0.25, raw); last = now;
    if (state.paused || document.hidden) { raf = requestAnimationFrame(loop); return; }
    state.time += dt;
    var R = state.rect;
    var sy = window.scrollY, top = R.top - sy;
    var onScreen = top < window.innerHeight && top + R.h > 0;
    if (onScreen && !document.hidden) {
      if (state.layoutDirty) layout();
      if (!R.w || !R.h) { raf = requestAnimationFrame(loop); return; }
      var vh = window.innerHeight, glY = vh - (top + R.h);
      renderer.setViewport(0, glY, document.documentElement.clientWidth, R.h);
      renderer.setScissor(0, Math.max(0, glY), document.documentElement.clientWidth, R.h);
      renderer.setScissorTest(true);
      camera.aspect = document.documentElement.clientWidth / R.h; camera.updateProjectionMatrix();

      if (state.entering > 0) state.entering = Math.max(0, state.entering - dt * 0.9);
      var ent = 1 - Math.pow(state.entering, 2);
      var mo = reduced ? 0.35 : 1;
      state.mx += (state.tmx * mo - state.mx) * (1 - Math.pow(0.002, dt));
      state.my += (state.tmy * mo - state.my) * (1 - Math.pow(0.002, dt));
      state.hover += (state.hoverT * mo - state.hover) * (1 - Math.pow(0.0005, dt));

      var scroll = Math.max(0, -top) / Math.max(1, R.h);
      camera.position.x = state.mx * 0.48; camera.position.y = -state.my * 0.28;
      camera.lookAt(0, 0, 0);
      back.position.x = -state.mx * 0.10;
      back.position.y = scroll * HV * 0.36 - state.my * 0.05;

      var c = state.cardBase;
      if (c) {
        var mixTilt = state.mixing ? Math.sin(cardMat.uniforms.uMix.value * Math.PI) * 0.06 * mo : 0;
        card.position.set(c.x + state.mx * 0.09, c.y + scroll * HV * 0.2, 0);
        card.scale.set(c.w, c.h, 1);
        card.rotation.set((state.my * 0.1 - scroll * 0.32) * ent, c.rot * ent + state.mx * 0.16 * ent + mixTilt, 0);
        shadow.scale.set(1 + state.hover * 0.05, 1 + state.hover * 0.05, 1);
      }
      slab.visible = !state.mixing;
      var mu = cardMat.uniforms;
      if (state.mixing) {
        var p = mu.uMix.value + dt / (reduced ? 0.45 : 0.88);
        if (p >= 1) { setA(mu.uB.value); state.current = mu.uB.value; mu.uMix.value = 0; backMat.uniforms.uMix.value = 0; state.mixing = false; if (state.onMixEnd) { var f = state.onMixEnd; state.onMixEnd = null; f(); } }
        else { mu.uMix.value = p; backMat.uniforms.uMix.value = p; }
      }
      mu.uTime.value = state.time; mu.uHover.value = state.hover; mu.uMotion.value = mo;
      mu.uRes.value.set(R.w, R.h);
      backMat.uniforms.uTime.value = state.time;
      backMat.uniforms.uRes.value.set(R.w, R.h);
      backMat.uniforms.uZoom.value = state.zoom + scroll * 0.10;
      backMat.uniforms.uMotion.value = mo;
      perf.n++; perf.sum += Math.min(0.5, raw);
      if (perf.n >= (perf.level < 2 ? 4 : 24)) {
        if (perf.sum / perf.n > 0.034 && perf.level < 3) { perf.level++; applyPR(); }
        else if (perf.sum / perf.n < 0.014 && perf.level > 0) { perf.level--; applyPR(); }
        perf.n = 0; perf.sum = 0;
      }
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(loop);
  }

  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    state.paused = true;
  }, false);
  canvas.addEventListener('webglcontextrestored', function () {
    state.paused = false;
    fit();
    measure();
    if (state.el && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }, false);

  window.addEventListener('resize', function () {
    BASE_PR = Math.min(window.devicePixelRatio || 1, window.innerWidth < 1080 ? 1.5 : 2); perf.level = 0; perf.n = 0; perf.sum = 0;
    applyPR(); fit();
    measure();
  });
  return {
    mount: mount, unmount: unmount, measure: measure, setTexture: setTexture,
    reveal: function () { if (state.current) { setB(state.current); state.mixing = true; cardMat.uniforms.uMix.value = 0.0001; backMat.uniforms.uMix.value = 0.0001; } },
    preload: function (u) { if (u) loadTexture(u); },
    isCard: function () { return state.hasCard; },
    pause: function (v) { state.paused = !!v; },
    enter: function () { state.entering = 1; },
    hideCard: function () { card.visible = false; },
    hitTest: function (x, y) { return hit(x, y); },
    debug: function () { return { mounted: !!state.el, webgl2: isWebGL2, card: card.visible, base: state.cardBase, rect: state.rect, slot: state.slotRect, mix: cardMat.uniforms.uMix.value, tex: !!(cardMat.uniforms.uA.value), level: perf.level, pr: renderer.getPixelRatio(), entering: state.entering, time: state.time,
      progs: (renderer.info.programs || []).map(function (p) { return { name: p.name, cacheKey: p.cacheKey.slice(-24), diag: p.diagnostics ? JSON.stringify(p.diagnostics).slice(0, 1500) : null }; }) }; }
  };
}

/* ───────────────────────── fx layer (curtain + zoom-through) ───────────────────────── */
const VERT_QUAD = /* glsl */`
varying vec2 vSt;
void main(){ vSt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG_ZOOM = /* glsl */`
uniform sampler2D uTex; uniform vec4 uR0; uniform vec4 uR1; uniform float uP; uniform float uTime; uniform vec2 uRes;
uniform float uLoad; uniform float uMotion;
varying vec2 vSt;
${NOISE}
void main(){
  float f = clamp(uP / 0.8, 0.0, 1.0);
  float e = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 mn = mix(uR0.xy, uR1.xy, e);
  vec2 sz = mix(uR0.zw, uR1.zw, e);
  vec2 uv = (vSt - mn) / sz;
  float bulge = sin(e * 3.14159) * 0.04 * uMotion;
  uv = (uv - 0.5) * (1.0 - bulge * 2.0) + 0.5 + vec2(0.0, bulge * 0.3);
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float ca = 0.003 * sin(e * 3.14159) * uMotion;
  vec3 col = vec3(texture2D(uTex, clamp(uv + vec2(ca, 0.0), 0.0, 1.0)).r, texture2D(uTex, clamp(uv, 0.0, 1.0)).g, texture2D(uTex, clamp(uv - vec2(ca, 0.0), 0.0, 1.0)).b);
  col = mix(vec3(0.05, 0.04, 0.035), col, uLoad);
  float veil = smoothstep(0.0, 0.26, uP) * (1.0 - smoothstep(0.44, 0.92, uP)) * 0.9;
  vec3 c = mix(vec3(0.070, 0.059, 0.051), col, inside);
  float g = hash(vSt * uRes + fract(uTime) * 91.0) - 0.5;
  c += g * 0.025;
  float a = max(inside * step(uP, 0.999), veil);
  a *= 1.0 - smoothstep(0.44, 0.92, uP);
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const FRAG_CURTAIN = /* glsl */`
uniform float uOpen; uniform float uTime; uniform vec2 uRes;
varying vec2 vSt;
${NOISE}
void main(){
  vec2 st = vSt;
  float lx = abs(st.x - 0.5) * 2.0;
  float open = uOpen * 1.06;
  float lead = open + 0.012 * sin(st.y * 5.2 + uTime * 0.55) * (1.0 - max(uOpen, 0.0));
  float cx = lx - lead;
  if (cx < -0.006) discard;

  /* grand broad opera-house velvet drapes (~9 sculptural wide folds, NOT skinny stripes) */
  float gather = 1.0 / max(1.0 - max(uOpen, 0.0) * 0.52, 0.48);
  float taper = 1.0 + (st.y - 0.5) * 0.08;                        /* subtly tighter at top valance, fuller at floor */
  float foldPhase = (st.x - 0.5) * 9.0 * 6.28318 * gather * taper;
  float sway = sin(st.y * 1.6 + uTime * 0.32) * 0.14;
  float f1 = cos(foldPhase + sway);
  float f2 = cos(foldPhase * 2.0 + 0.7 - st.y * 0.6) * 0.22;
  float f = clamp((f1 * 0.82 + f2) * 0.5 + 0.5, 0.0, 1.0);

  /* aristocratic deep burgundy -> rich crimson velvet -> soft warm sheen */
  vec3 valley = vec3(0.20, 0.018, 0.032);
  vec3 body   = vec3(0.42, 0.042, 0.068);
  vec3 crest  = vec3(0.58, 0.072, 0.106);
  vec3 c = mix(valley, body, smoothstep(0.06, 0.62, f));
  c = mix(c, crest, smoothstep(0.58, 0.98, f));

  /* subtle velvet directional nap & gentle center stage glow */
  float nap = 0.97 + 0.03 * fbm(vec2(st.x * 28.0, st.y * 8.0));
  c *= nap;
  float centerGlow = exp(-pow((st.x - 0.5) * 1.55, 2.0) - pow((st.y - 0.54) * 1.65, 2.0));
  c += vec3(0.20, 0.035, 0.045) * centerGlow * (0.45 + 0.55 * f);
  c += vec3(1.0, 0.82, 0.68) * pow(f, 12.0) * 0.11;
  c += vec3(0.95, 0.74, 0.46) * exp(-max(cx, 0.0) * 32.0) * 0.18 * step(cx, 0.08);

  /* architectural top valance shadow & subtle floor grounding */
  c *= 0.76 + 0.24 * smoothstep(0.0, 0.24, st.y);
  c *= 1.0 - 0.36 * smoothstep(0.80, 1.0, st.y);

  /* restrained delicate antique-gold bottom hem (thin hairline trim) */
  float hem = 1.0 - smoothstep(0.005, 0.0085, st.y);
  c = mix(c, vec3(0.76, 0.59, 0.31), hem * 0.86);

  float a = smoothstep(-0.006, 0.006, cx);
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createFx(canvas) {
  var renderer = createRenderer(canvas);
  if (!renderer) return null;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  var scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  var zoomMat = new THREE.ShaderMaterial({
    vertexShader: VERT_QUAD, fragmentShader: FRAG_ZOOM, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uTex: { value: null }, uR0: { value: new THREE.Vector4() }, uR1: { value: new THREE.Vector4() }, uP: { value: 0 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uLoad: { value: 0 }, uMotion: { value: 1 } }
  });
  var curtainMat = new THREE.ShaderMaterial({
    vertexShader: VERT_QUAD, fragmentShader: FRAG_CURTAIN, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uOpen: { value: 0 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } }
  });
  var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), curtainMat);
  quad.frustumCulled = false; scene.add(quad);
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var act = null, raf = 0, last = 0, time = 0, frames = 0;
  var api = {};

  function rectToVec(r, v, pad) {
    var W = document.documentElement.clientWidth, H = window.innerHeight;
    pad = pad || 0;
    v.set((r.left - pad) / W, (H - r.bottom - pad) / H, (r.width + pad * 2) / W, (r.height + pad * 2) / H);
  }
  function size() {
    var W = document.documentElement.clientWidth, H = window.innerHeight;
    renderer.setSize(W, H, false);
    zoomMat.uniforms.uRes.value.set(W, H); curtainMat.uniforms.uRes.value.set(W, H);
  }
  function start(kind) {
    size(); act = kind; canvas.classList.add('on');
    canvas.classList.toggle('block', !!kind.block);
    renderer.render(scene, camera);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }
  function stop() { act = null; canvas.classList.remove('on', 'block'); if (raf) cancelAnimationFrame(raf); raf = 0; }

  /* the curtain: open = -0.05 closed … 1 open */
  function curtain(opt) {
    opt = opt || {};
    quad.material = curtainMat; curtainMat.uniforms.uOpen.value = opt.from != null ? opt.from : 0;
    var baseDur = opt.dur || 1.1;
    var a = {
      kind: 'curtain', t: 0, dur: reduced ? Math.max(0.65, baseDur * 0.72) : baseDur,
      from: curtainMat.uniforms.uOpen.value, to: opt.to != null ? opt.to : 1,
      done: opt.done, cue: opt.cue, cued: false,
      post: opt.post || 0, hold: opt.hold || 0, waiting: !!opt.wait, block: !!opt.block
    };
    api.act = a;
    start(a); return a;
  }
  function zoom(url, r0, r1, opt) {
    opt = opt || {};
    quad.material = zoomMat;
    var u = zoomMat.uniforms;
    rectToVec(r0, u.uR0.value); rectToVec(r1, u.uR1.value);
    u.uP.value = 0; u.uLoad.value = 0; u.uTex.value = null; u.uMotion.value = reduced ? 0.35 : 1;
    loadTexture(url).then(function (t) { if (act && act.kind === 'zoom') { u.uTex.value = t; u.uLoad.value = 1; } });
    var a = { kind: 'zoom', t: 0, dur: reduced ? 0.55 : (opt.dur || 0.9), midway: opt.midway, fired: false, done: opt.done,
      target: function (r) { rectToVec(r, u.uR1.value); } };
    api.act = a;
    start(a); return a;
  }
  function loop(now) {
    raf = 0;
    if (!act) return;
    frames++;
    try { tick(now); }
    catch (e) { console.error('[fx] curtain loop stopped:', e); stop(); return; }
    if (act) raf = requestAnimationFrame(loop);
  }
  function tick(now) {
    var dt = Math.min(0.5, (now - last) / 1000); last = now; time += dt;
    curtainMat.uniforms.uTime.value = time; zoomMat.uniforms.uTime.value = time;
    var a = act;
    if (a.kind === 'curtain') {
      if (a.waiting) { if (!a.waitT || now - a.waitT > 120) { a.waitT = now; renderer.render(scene, camera); } return; }
      if (a.hold > 0) { a.hold -= dt; }
      else {
        a.t += dt / a.dur;
        var p = Math.min(1, a.t), e = p < 0.5 ? 4.0 * p * p * p : 1.0 - Math.pow(-2.0 * p + 2.0, 3.0) / 2.0;
        curtainMat.uniforms.uOpen.value = a.from + (a.to - a.from) * e;
        if (p >= 1) {
          if (!a.cued) { a.cued = true; if (a.cue) a.cue(); }
          if (act !== a) { renderer.render(scene, camera); return; }
          if (a.post > 0) a.post -= dt;
          else { var d = a.done; stop(); if (d) d(); return; }
        }
      }
    } else {
      a.t += dt / a.dur; var q = Math.min(1, a.t);
      zoomMat.uniforms.uP.value = q;
      if (!a.fired && q >= 0.3) { a.fired = true; if (a.midway) a.midway(); }
      if (q >= 1) { var dz = a.done; stop(); if (dz) dz(); return; }
    }
    if (act) renderer.render(scene, camera);
  }
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
  }, false);
  canvas.addEventListener('webglcontextrestored', function () {
    size();
    if (act && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }, false);
  window.addEventListener('resize', function () { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); size(); });
  api.curtain = curtain; api.zoom = zoom; api.stop = stop; api.isBusy = function () { return !!act; };
  api.frames = function () { return frames; };
  api.release = function () { if (act && act.kind === 'curtain') act.waiting = false; };
  return api;
}
