'use strict'
// Lift Off pitch, build C: a night globe drawn by one small hand-written WebGL program set, no library.
// All Earth points (land dots, city lights) sit on the GPU from the start; each frame the CPU only sets a few
// uniforms and projects ten cities, so a slow phone CPU barely matters.
;(() => {
const D = Math.PI / 180, TAU = Math.PI * 2, GA = Math.PI * (3 - Math.sqrt(5))
// name, lat, lon, readout. The route is the trip that started Lift Off: Ottawa to Japan. Readout words are decoration.
const STOPS = [
  ['Ottawa', 45.4215, -75.6972, 'Lift Off'], ['Toronto', 43.6532, -79.3832, 'The problem'], ['London', 51.5072, -0.1276, 'The idea'],
  ['Vancouver', 49.2827, -123.1207, 'How it works'], ['Honolulu', 21.3069, -157.8583, 'Live today'], ['Taipei', 25.033, 121.5654, 'Early testers'],
  ['Seoul', 37.5665, 126.978, 'Who it is for'], ['Osaka', 34.6937, 135.5023, 'What is next'], ['Kyoto', 35.0116, 135.7681, 'The team'],
  ['Tokyo', 35.6762, 139.6503, 'The ask'],
]
const N = STOPS.length
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a, b, t) => a + (b - a) * t
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const vec = (lat, lon) => [Math.cos(lat * D) * Math.cos(lon * D), Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D)]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
function slerp(a, b, t) {
  const w = Math.acos(clamp(dot(a, b), -1, 1))
  if (w < 1e-6) return a.slice()
  const s0 = Math.sin((1 - t) * w) / Math.sin(w), s1 = Math.sin(t * w) / Math.sin(w)
  return [s0 * a[0] + s1 * b[0], s0 * a[1] + s1 * b[1], s0 * a[2] + s1 * b[2]]
}
const V = STOPS.map((s) => vec(s[1], s[2]))
const CARLETON = vec(45.3876, -75.696) // decoration on stop 1: where Lift Off began
const EXPLORE_C = vec(73, 168) // over the Bering Strait: every stop, London included, within 55 degrees of the centre
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const easeOut = (t) => 1 - (1 - t) ** 3

// ——— page bits ———
const $ = (s) => document.querySelector(s)
const body = document.body, cv = $('#gl'), veil = $('#veil')
const cards = [...document.querySelectorAll('.card')]
const carl = $('#carl'), readout = $('#readout'), dotsEl = $('#dots'), here = $('#here'), hereTag = $('#here .tag'), pinsEl = $('#pins'), leads = $('#leads')
const btnBack = $('#back'), btnNext = $('#next'), capEl = $('#cap')
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const dotBtns = STOPS.map((s, i) => {
  const li = document.createElement('li'), b = document.createElement('button')
  b.type = 'button'; b.setAttribute('aria-label', `Stop ${i + 1}: ${s[0]}, ${s[3]}`)
  b.addEventListener('click', () => goTo(i))
  li.appendChild(b); dotsEl.appendChild(li); return b
})
const pins = STOPS.map((s, i) => {
  const b = document.createElement('button')
  b.type = 'button'; b.className = 'pin'
  b.innerHTML = `<b>${String(i + 1).padStart(2, '0')}</b><span>${s[3]}</span>`
  b.setAttribute('aria-label', `Open stop ${i + 1}, ${s[0]}: ${s[3]}`)
  b.addEventListener('click', () => openFromGlobe(i))
  pinsEl.appendChild(b); return b
})
for (const f of document.querySelectorAll('.photo figcaption')) f.title = f.textContent
const leadLines = STOPS.map(() => leads.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'line')))
// Osaka, Kyoto and Tokyo sit within 4 degrees: when their pins crowd (on a phone) one "Japan" bubble stands for them
// and opens a short list of the three
const JP = [7, 8, 9]
const jBtn = document.createElement('button'), jList = document.createElement('div'), jLine = leads.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'line'))
jBtn.type = 'button'; jBtn.className = 'pin group'; jBtn.innerHTML = '<b>08–10</b><span>Japan</span>'
jBtn.setAttribute('aria-expanded', 'false'); jBtn.setAttribute('aria-label', 'Japan: stops 8 to 10')
jList.className = 'jlist'; jList.setAttribute('role', 'group'); jList.setAttribute('aria-label', 'Stops in Japan')
for (const i of JP) {
  const b = document.createElement('button')
  b.type = 'button'; b.innerHTML = `<b>${String(i + 1).padStart(2, '0')}</b><span>${STOPS[i][3]}</span><i>${STOPS[i][0]}</i>`
  b.setAttribute('aria-label', `Open stop ${i + 1}, ${STOPS[i][0]}: ${STOPS[i][3]}`)
  b.addEventListener('click', () => { openJ(false); openFromGlobe(i) })
  jList.appendChild(b)
}
pinsEl.append(jBtn, jList)
let jOpen = false
const openJ = (on) => { jOpen = on; jList.classList.toggle('on', on); jBtn.setAttribute('aria-expanded', String(on)); need() }
jBtn.addEventListener('click', () => openJ(!jOpen))

// ——— layout: where the globe sits for the whole Earth and for a city ———
let W = innerWidth, H = innerHeight, DPR = 1
const phone = () => W <= 760
function layout() {
  const m = Math.min(W, H)
  if (phone()) {
    // the city sits at a fixed height above the tallest card, so the globe never jumps when the card changes
    const baseR = Math.min(W * 0.46, (H - 150) * 0.42)
    // whole Earth: centred between the header and the hint in explore and on the way in or out of it; flights keep C's anchor
    const exY = mode === 'explore' || (anim && anim.kind !== 'fly') ? (56 + H - 110) / 2 : (H - 80) * 0.47 + 10
    return { baseR, cityR: (W * 0.5) / Math.sin(3.6 * D), ex: [W / 2, exY], cx: [W / 2, Math.max(120, H * 0.23)] }
  }
  const cardRight = $('#cards').getBoundingClientRect().right || 504 // the card grows with the window
  return { baseR: m * 0.38, cityR: (m * 0.5) / Math.sin(4.8 * D), ex: [W / 2, H / 2 - 8], cx: [(cardRight + W) / 2, H * 0.48] }
}

// ——— camera: centre (unit vector), level 0 (whole Earth) to 1 (city), anchor 0 (centre) to 1 (beside the card) ———
const cam = { c: V[0].slice(), level: 1, anchor: 1 }
let anim = null, mode = 'tour', cur = 0, shown = 0, legsDone = 0, flight = null // flight: { pts, dir } of the leg in the air
function view() {
  const L = layout()
  const R = L.baseR * Math.pow(L.cityR / L.baseR, cam.level)
  const ax = mix(L.ex[0], L.cx[0], cam.anchor), ay = mix(L.ex[1], L.cx[1], cam.anchor)
  const o = norm(cam.c), lat = Math.asin(clamp(o[2], -1, 1)), lon = Math.atan2(o[1], o[0])
  const e = [-Math.sin(lon), Math.cos(lon), 0]
  const n = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)]
  return { R, ax, ay, e, n, o, L }
}
const project = (v, p) => [v.ax + v.R * dot(p, v.e), v.ay - v.R * dot(p, v.n), dot(p, v.o)]

// ——— a flight's path: the great circle, lifted in the middle so it reads as an arc ———
function legPoints(a, b, n = 200) {
  const w = Math.acos(clamp(dot(a, b), -1, 1)), lift = 0.012 + (0.16 * w) / Math.PI, out = new Float32Array((n + 1) * 4)
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = slerp(a, b, t), r = 1 + lift * Math.sin(Math.PI * t)
    out.set([p[0] * r, p[1] * r, p[2] * r, t], i * 4)
  }
  return out
}
function along(pts, f) {
  const n = pts.length / 4 - 1, x = clamp(f) * n, i = Math.min(n - 1, Math.floor(x)), t = x - i
  return [0, 1, 2].map((j) => pts[i * 4 + j] + (pts[(i + 1) * 4 + j] - pts[i * 4 + j]) * t)
}

// ——— WebGL ———
const gl = cv.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false })
let ok = !!gl
const HI = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`
// 1. Sky, night face and the amber rim, all from one full-screen triangle.
const SKY_VS = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }'
const SKY_FS = HI + `
uniform vec2 uC; uniform float uR, uDpr, uFade;
// a hash without sin(): sin()*43758 keeps only about 8 bits, which made stars rare, clumped and size-dependent
vec3 hash3(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
void main(){
  vec2 q = (gl_FragCoord.xy - uC) / uR;
  float r = length(q);
  vec2 L = normalize(vec2(0.86, 0.5));           // the sun is just below the horizon, up and right
  float side = dot(q / max(r, 1e-4), L);
  float lit = smoothstep(-0.35, 0.95, side);
  float glow = mix(0.30, 1.0, lit);              // the site's rim runs all the way round, brightest toward the sun
  float aa = 1.4 * uDpr / uR;
  vec3 col = vec3(0.0);
  // stars: one chance per 5 css px cell, placed at random inside it (no grid), a soft round dot of about 1.5 css px,
  // so the density and size are the same at every screen size and pixel ratio
  vec2 sp = gl_FragCoord.xy / uDpr, cell = floor(sp / 5.0);
  vec3 h = hash3(cell);
  if (h.x > 0.9955) {
    vec2 d = sp - (cell + 0.2 + 0.6 * h.yz) * 5.0;
    float b = 0.22 + 0.78 * pow(fract(h.x * 431.7), 4.0);
    col += vec3(1.0, 0.95, 0.88) * b * exp(-dot(d, d) * 1.6) * smoothstep(1.03, 1.35, r);
  }
  // air glow outside the limb: a long soft haze and a tighter amber band, one smooth fall-off
  float o = max(r - 1.0, 0.0);
  col += vec3(1.0, 0.62, 0.30) * (0.13 * exp(-o * 4.5) + 0.26 * exp(-o * 18.0)) * glow;
  // the night face: warm black, an amber glow rising toward the limb to meet the haze
  vec3 face = mix(vec3(0.020, 0.016, 0.013), vec3(0.055, 0.040, 0.030), pow(r, 3.0));
  face += vec3(1.0, 0.66, 0.36) * 0.36 * exp(-(1.0 - min(r, 1.0)) * 16.0) * glow;
  float inside = 1.0 - smoothstep(1.0 - aa, 1.0, r);
  col = mix(col, face, inside);
  // the limb itself: a thin ring on both sides of the edge, white-hot only on the sunny side
  float e = abs(r - 1.0);
  col += vec3(1.0, 0.82, 0.62) * exp(-e * 70.0) * 0.50 * glow;
  col += vec3(1.0, 0.96, 0.90) * exp(-e * 260.0) * 0.55 * lit;
  gl_FragColor = vec4(col * uFade, 1.0);
}`
// 2. Points on the sphere: land dots and city lights (and the ten cities and the jet, with mode 1).
const PT_VS = `
attribute vec3 aP; attribute float aB;
uniform vec3 uE, uN, uO; uniform vec2 uC, uRes; uniform float uR, uDpr, uSp, uK, uMin, uMax, uMode, uA;
varying float vA;
void main(){
  float x = dot(aP, uE), y = dot(aP, uN), z = dot(aP, uO);
  vec2 q = vec2(x, y);
  // hidden when behind the Earth (lifted points may peek round the limb)
  if (z < 0.0 && dot(q, q) < 1.0) { gl_Position = vec4(9.0, 9.0, 9.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 p = uC + uR * q;
  gl_Position = vec4(p / uRes * 2.0 - 1.0, 0.0, 1.0);
  float s, a;
  if (uMode < 0.5) {
    s = uR * uSp * uK * mix(0.75, 1.15, aB);
    a = uA * mix(0.35, 1.0, aB) * smoothstep(0.0, 0.22, z);
  } else { s = aB * uDpr; a = uA * smoothstep(-0.05, 0.08, z + (1.0 - step(dot(q, q), 1.0))); }
  // below 2 px a soft dot vanishes: keep it 2 px and dim it by its area instead
  if (s < 2.0 * uDpr) { a *= max(s * s / (4.0 * uDpr * uDpr), 0.12); s = 2.0 * uDpr; }
  s = min(s, uMax * uDpr);
  gl_PointSize = s; vA = a;
}`
const PT_FS = `precision mediump float;
uniform vec3 uCol; uniform float uSharp;
varying float vA;
void main(){
  vec2 d = gl_PointCoord * 2.0 - 1.0; float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * uSharp) * (1.0 - r2);
  gl_FragColor = vec4(uCol * a * vA, 1.0);
}`
// 3. Arcs: the route flown so far (faint) and the leg in the air (bright at the head).
const ARC_VS = `
attribute vec4 aP;
uniform vec3 uE, uN, uO; uniform vec2 uC, uRes; uniform float uR, uHead, uDir, uFaint, uDpr, uSize;
varying float vA;
void main(){
  float x = dot(aP.xyz, uE), y = dot(aP.xyz, uN), z = dot(aP.xyz, uO);
  vec2 q = vec2(x, y);
  float vis = (z > 0.0 || dot(q, q) > 1.0) ? 1.0 : 0.0;
  gl_Position = vec4((uC + uR * q) / uRes * 2.0 - 1.0, 0.0, 1.0);
  float a = uFaint;
  if (uHead >= 0.0) { float d = (uHead - aP.w) * uDir; a = d < 0.0 ? 0.0 : 0.22 + 0.78 * exp(-d * 5.0); }
  vA = a * vis; gl_PointSize = uSize * uDpr;
}`
const ARC_FS = `precision mediump float;
uniform vec3 uCol; uniform float uPts, uTop, uSoft; uniform vec4 uCut0, uCut1;
varying float vA;
float outside(vec4 r){ vec2 p = gl_FragCoord.xy; vec2 d = max(r.xy - p, p - r.zw); return smoothstep(0.0, uSoft, max(d.x, d.y)); }
void main(){
  // the trail runs behind the card: nothing is drawn over the card, the bar or the header
  float a = outside(uCut0) * outside(uCut1) * (1.0 - smoothstep(uTop - uSoft, uTop, gl_FragCoord.y));
  if (a <= 0.0) discard;
  if (uPts > 0.5) { vec2 d = gl_PointCoord * 2.0 - 1.0; float r2 = dot(d, d); if (r2 > 1.0) discard; a *= exp(-r2 * 3.0) * 0.35; }
  gl_FragColor = vec4(uCol * vA * a, 1.0);
}`

function program(vs, fs) {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k] = gl.getUniformLocation(p, k) }
  return { p, u, a: (k) => gl.getAttribLocation(p, k) }
}
let SKY, PT, ARC, triBuf, spotBuf, routeBuf, legBuf, routeCount = 0
const sets = [] // { buf, count, sp, kind }
const spotData = new Float32Array((N + 2) * 4)
if (ok) {
  try {
    SKY = program(SKY_VS, SKY_FS); PT = program(PT_VS, PT_FS); ARC = program(ARC_VS, ARC_FS)
    triBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, triBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    spotBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, spotBuf); gl.bufferData(gl.ARRAY_BUFFER, spotData.byteLength, gl.DYNAMIC_DRAW)
    const route = []
    for (let i = 0; i < N - 1; i++) route.push(legPoints(V[i], V[i + 1]))
    const all = new Float32Array(route.reduce((s, r) => s + r.length, 0)); let off = 0
    for (const r of route) { all.set(r, off); off += r.length }
    routeCount = all.length / 4
    routeBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, routeBuf); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW)
    legBuf = gl.createBuffer()
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE)
  } catch (err) { console.warn('WebGL setup failed, showing cards only:', err.message); ok = false }
}
const LEG_N = 201

// ——— Earth data: four Fibonacci-lattice point sets, made once by build/build.py ———
function decode(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf)
  let k = v.getUint32(0, true), off = 4 + 16 * k
  for (let s = 0; s < k; s++) {
    const NN = v.getUint32(4 + 16 * s, true), cnt = v.getUint32(8 + 16 * s, true), vb = v.getUint32(12 + 16 * s, true), bb = v.getUint32(16 + 16 * s, true)
    const out = new Float32Array(cnt * 4)
    let p = off, idx = -1
    for (let j = 0; j < cnt; j++) {
      let d = 0, sh = 0, c
      do { c = b[p++]; d += (c & 127) * 2 ** sh; sh += 7 } while (c & 128)
      idx += d
      const z = 1 - (2 * idx + 1) / NN, r = Math.sqrt(1 - z * z), lon = (idx * GA) % TAU
      out[j * 4] = r * Math.cos(lon); out[j * 4 + 1] = r * Math.sin(lon); out[j * 4 + 2] = z
      out[j * 4 + 3] = bb ? b[off + vb + j] / 255 : 0.5
    }
    off += vb + bb
    sets.push({ data: out, count: cnt, sp: Math.sqrt((4 * Math.PI) / NN), lights: bb > 0, fine: NN > 500000 })
  }
}
let earthReady = false
if (ok) {
  fetch('earth.bin').then((r) => { if (!r.ok) throw new Error('earth.bin ' + r.status); return r.arrayBuffer() }).then((buf) => {
    decode(buf)
    for (const s of sets) { s.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, s.buf); gl.bufferData(gl.ARRAY_BUFFER, s.data, gl.STATIC_DRAW); s.data = null }
    earthReady = true; fadeIn = performance.now(); need(); requestAnimationFrame(() => { window.__globeAt = performance.now() })
  }).catch((err) => console.warn('Earth data missing:', err.message))
}
let fadeIn = 0

function size() {
  W = innerWidth; H = innerHeight
  DPR = Math.min(devicePixelRatio || 1, phone() ? 2 : 2)
  const w = Math.round(W * DPR), h = Math.round(H * DPR)
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
}

function draw(now) {
  const v = view()
  window.__pitch?.onFrame?.(now, v)
  placeMarks(v)
  if (!ok) return
  const w = cv.width, h = cv.height, k = DPR
  gl.viewport(0, 0, w, h)
  const C = [v.ax * k, h - v.ay * k], R = v.R * k
  const fade = earthReady ? smooth(0, 500, now - fadeIn) : 0
  const arcsOnly = window.__arcsOnly // check.py: draw only the flight lines, to test where they may go
  // sky
  gl.disable(gl.BLEND)
  if (arcsOnly) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT) } else {
  gl.useProgram(SKY.p)
  gl.uniform2f(SKY.u.uC, C[0], C[1]); gl.uniform1f(SKY.u.uR, R); gl.uniform1f(SKY.u.uDpr, k); gl.uniform1f(SKY.u.uFade, 0.35 + 0.65 * fade)
  gl.bindBuffer(gl.ARRAY_BUFFER, triBuf)
  const la = SKY.a('a'); gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.disableVertexAttribArray(la)
  }
  gl.enable(gl.BLEND)
  // points
  const P = PT
  gl.useProgram(P.p)
  gl.uniform3fv(P.u.uE, v.e); gl.uniform3fv(P.u.uN, v.n); gl.uniform3fv(P.u.uO, v.o)
  gl.uniform2f(P.u.uC, C[0], C[1]); gl.uniform2f(P.u.uRes, w, h); gl.uniform1f(P.u.uR, R); gl.uniform1f(P.u.uDpr, k)
  const aP = P.a('aP'), aB = P.a('aB')
  gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aB)
  const zoom = cam.level // 0 whole Earth, 1 city
  for (const s of arcsOnly ? [] : sets) {
    let A, K, mx, col, sharp
    if (!s.lights) { // land: faint warm dots; the fine set takes over as the camera comes in
      A = (s.fine ? smooth(0.45, 0.8, zoom) : 1 - smooth(0.5, 0.85, zoom)) * 0.2; K = 0.55; mx = 7; col = [0.78, 0.6, 0.47]; sharp = 2.2
    } else if (!s.fine) { // coarse lights: dots far out, a soft glow under the fine lights close in
      A = mix(1.0, 0.12, smooth(0.5, 0.9, zoom)); K = mix(0.9, 1.9, smooth(0.4, 1, zoom)); mx = 34; col = [1.0, 0.78, 0.55]; sharp = mix(2.2, 3.5, zoom)
    } else { // fine lights near the stops
      A = smooth(0.42, 0.78, zoom) * 1.05; K = 1.05; mx = 22; col = [1.0, 0.86, 0.68]; sharp = 2.4
    }
    A *= fade
    if (A < 0.004) continue
    gl.uniform1f(P.u.uSp, s.sp); gl.uniform1f(P.u.uK, K); gl.uniform1f(P.u.uMax, mx); gl.uniform1f(P.u.uMode, 0); gl.uniform1f(P.u.uA, A)
    gl.uniform3fv(P.u.uCol, col); gl.uniform1f(P.u.uSharp, sharp)
    gl.bindBuffer(gl.ARRAY_BUFFER, s.buf)
    gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aB, 1, gl.FLOAT, false, 16, 12)
    gl.drawArrays(gl.POINTS, 0, s.count)
  }
  gl.disableVertexAttribArray(aP); gl.disableVertexAttribArray(aB)
  // arcs: route so far, then the leg in the air
  gl.useProgram(ARC.p)
  gl.uniform3fv(ARC.u.uE, v.e); gl.uniform3fv(ARC.u.uN, v.n); gl.uniform3fv(ARC.u.uO, v.o)
  gl.uniform2f(ARC.u.uC, C[0], C[1]); gl.uniform2f(ARC.u.uRes, w, h); gl.uniform1f(ARC.u.uR, R); gl.uniform1f(ARC.u.uDpr, k)
  const cut = (r) => r ? [r.left * k - 8 * k, h - r.bottom * k - 8 * k, r.right * k + 8 * k, h - r.top * k + 8 * k] : [-99, -99, -98, -98]
  gl.uniform4fv(ARC.u.uCut0, cut(now < cutUntil ? cutRect : null)); gl.uniform4fv(ARC.u.uCut1, cut(barRect)); gl.uniform1f(ARC.u.uTop, h - topCut * k); gl.uniform1f(ARC.u.uSoft, 8 * k)
  const aA = ARC.a('aP'); gl.enableVertexAttribArray(aA)
  const doneLegs = mode === 'explore' ? N - 1 : legsDone
  if (doneLegs > 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, routeBuf); gl.vertexAttribPointer(aA, 4, gl.FLOAT, false, 0, 0)
    gl.uniform1f(ARC.u.uHead, -1); gl.uniform1f(ARC.u.uFaint, 0.5 * fade); gl.uniform3f(ARC.u.uCol, 1.0, 0.79, 0.54); gl.uniform1f(ARC.u.uPts, 0)
    for (let i = 0; i < doneLegs; i++) gl.drawArrays(gl.LINE_STRIP, i * LEG_N, LEG_N)
  }
  let jet = null
  if (flight) {
    gl.bindBuffer(gl.ARRAY_BUFFER, legBuf); gl.vertexAttribPointer(aA, 4, gl.FLOAT, false, 0, 0)
    gl.uniform1f(ARC.u.uHead, flight.head); gl.uniform1f(ARC.u.uDir, flight.dir); gl.uniform3f(ARC.u.uCol, 1.0, 0.86, 0.68)
    gl.uniform1f(ARC.u.uPts, 0); gl.drawArrays(gl.LINE_STRIP, 0, LEG_N)
    gl.uniform1f(ARC.u.uPts, 1); gl.uniform1f(ARC.u.uSize, 9); gl.uniform3f(ARC.u.uCol, 1.0, 0.62, 0.3); gl.drawArrays(gl.POINTS, 0, LEG_N)
    jet = along(flight.pts, flight.head)
  }
  gl.disableVertexAttribArray(aA)
  if (arcsOnly) return
  // the ten cities and the jet, as bright spots
  gl.useProgram(P.p)
  let n = 0
  for (let i = 0; i < N; i++) {
    const big = mode === 'tour' && !anim && i === cur
    spotData.set([V[i][0], V[i][1], V[i][2], big ? 26 : mode === 'explore' ? 14 : 10], n * 4); n++
  }
  if (mode === 'tour' && !anim && cur === 0) { spotData.set([...CARLETON, 9], n * 4); n++ }
  if (jet) { spotData.set([jet[0], jet[1], jet[2], 34], n * 4); n++ }
  gl.bindBuffer(gl.ARRAY_BUFFER, spotBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, spotData.subarray(0, n * 4))
  gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aB)
  gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aB, 1, gl.FLOAT, false, 16, 12)
  gl.uniform1f(P.u.uMode, 1); gl.uniform1f(P.u.uMax, 64)
  gl.uniform1f(P.u.uA, 0.95 * fade); gl.uniform3f(P.u.uCol, 1.0, 0.72, 0.42); gl.uniform1f(P.u.uSharp, 3.2); gl.drawArrays(gl.POINTS, 0, n)
  // a white-hot core on the same spots
  for (let i = 0; i < n; i++) spotData[i * 4 + 3] *= 0.32
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, spotData.subarray(0, n * 4))
  gl.uniform1f(P.u.uA, fade); gl.uniform3f(P.u.uCol, 1.0, 0.97, 0.92); gl.uniform1f(P.u.uSharp, 1.6); gl.drawArrays(gl.POINTS, 0, n)
  gl.disableVertexAttribArray(aP); gl.disableVertexAttribArray(aB)
}

// ——— DOM marks that follow the globe ———
const BUBBLE = [[1, -1], [-1, 1.2], [1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1.2], [-1, 1.4], [1, -1.6], [1, 0.6]]
function placeMarks(v) {
  // the tour's city tag
  const p = project(v, V[cur])
  const onTag = mode === 'tour' && !anim && p[2] > 0
  here.classList.toggle('on', onTag)
  if (onTag) { here.style.transform = `translate3d(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px,0)` }
  const pc = project(v, CARLETON), onCarl = onTag && cur === 0
  carl.classList.toggle('on', onCarl)
  if (onCarl) carl.style.transform = `translate3d(${pc[0].toFixed(1)}px,${pc[1].toFixed(1)}px,0)`
  altitude()
  if (mode !== 'explore') { for (const l of leadLines) l.setAttribute('visibility', 'hidden'); jLine.setAttribute('visibility', 'hidden'); jBtn.classList.remove('on'); if (jOpen) openJ(false); return }
  // explore: bubbles beside their pins, pushed apart where cities crowd (the Japan stops sit within a degree)
  const items = [], qs = V.map((p) => project(v, p))
  const jq = JP.map((i) => qs[i]), group = jq.every((q) => q[2] > 0.12) && Math.max(...jq.map((a) => Math.max(...jq.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))))) < 40
  const add = (el, line, px, py, [dx, dy]) => {
    const bw = el.offsetWidth || 120, bh = el.offsetHeight || 26
    let x = px + (dx > 0 ? 18 : -18 - bw)
    if (x < 8) x = px + 18 // no room on that side: use the other
    else if (x + bw > W - 8) x = px - 18 - bw
    items.push({ el, line, px, py, w: bw, h: bh, x, y: py + dy * 22 - bh / 2, k: items.length })
  }
  for (let i = 0; i < N; i++) {
    const q = qs[i], vis = q[2] > 0.12 && !(group && JP.includes(i))
    pins[i].classList.toggle('on', vis)
    if (!vis) { leadLines[i].setAttribute('visibility', 'hidden'); continue }
    add(pins[i], leadLines[i], q[0], q[1], BUBBLE[i])
  }
  jBtn.classList.toggle('on', group)
  if (group) add(jBtn, jLine, (jq[0][0] + jq[1][0] + jq[2][0]) / 3, (jq[0][1] + jq[1][1] + jq[2][1]) / 3, [1, 0.6])
  else { jLine.setAttribute('visibility', 'hidden'); if (jOpen) openJ(false) }
  const top = 64, bottom = H - (phone() ? 150 : 130)
  for (let it = 0; it < 40; it++) { // relax: separate overlapping bubbles vertically, inside the screen
    for (const a of items) { a.x = clamp(a.x, 8, W - a.w - 8); a.y = clamp(a.y, top, bottom - a.h) }
    let moved = false
    for (const a of items) for (const b of items) {
      if (a.k >= b.k) continue
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + 6, oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + 6
      if (ox > 0 && oy > 0) { const s = (a.y + a.h / 2 <= b.y + b.h / 2 ? 1 : -1) * oy / 2; a.y -= s; b.y += s; moved = true }
    }
    if (!moved) break
  }
  for (const a of items) {
    a.el.style.transform = `translate3d(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px,0)`
    if (a.el === jBtn) jList.style.transform = `translate3d(${clamp(a.x, 8, W - 228).toFixed(1)}px,${(a.y + a.h + 6 + 128 > H - 150 ? a.y - 6 - 128 : a.y + a.h + 6).toFixed(1)}px,0)`
    const l = a.line, ex = a.x + a.w / 2 < a.px ? a.x + a.w : a.x, ey = clamp(a.py, a.y + 4, a.y + a.h - 4)
    l.setAttribute('x1', a.px.toFixed(1)); l.setAttribute('y1', a.py.toFixed(1)); l.setAttribute('x2', ex.toFixed(1)); l.setAttribute('y2', ey.toFixed(1))
    l.setAttribute('visibility', Math.hypot(ex - a.px, ey - a.py) > 10 ? 'visible' : 'hidden')
  }
}

// ——— frame loop: runs only while something moves ———
let raf = 0, drag = null, spin = null
function need() { if (!raf) raf = requestAnimationFrame(frame) }
function frame(now) {
  raf = 0
  let more = false
  if (anim) more = stepAnim(now) || more
  if (spin) more = stepSpin(now) || more
  if (earthReady && now - fadeIn < 520) more = true
  draw(now)
  if (more) need()
}
function stepAnim(now) {
  const a = anim, u = clamp((now - a.t0) / a.dur)
  if (a.kind === 'fly') {
    // pull out, cross, push in: every curve starts and ends at rest, so nothing jumps
    const b = smooth(0, 0.42, u) * (1 - smooth(0.58, 1, u))
    const s = easeIO(smooth(0.06, 0.94, u))
    cam.c = slerp(a.from.c, a.to.c, s)
    cam.level = mix(mix(a.from.level, a.to.level, u), a.peak, b)
    cam.anchor = mix(mix(a.from.anchor, a.to.anchor, u), 0.25, b)
    flight.head = a.dir > 0 ? s : 1 - s
  } else {
    const s = easeIO(u)
    cam.c = slerp(a.from.c, a.to.c, s)
    cam.level = mix(a.from.level, a.to.level, a.kind === 'out' ? easeOut(u) : s)
    cam.anchor = mix(a.from.anchor, a.to.anchor, s)
  }
  if (u >= 1) { finish(); return false }
  return true
}
function finish() {
  if (!anim) return
  const a = anim
  anim = null; flight = null
  Object.assign(cam, { c: a.to.c.slice(), level: a.to.level, anchor: a.to.anchor })
  a.done?.()
  need()
}

// ——— the tour ———
function setCard(i) {
  shown = i
  cards.forEach((c, j) => {
    const on = j === i && mode === 'tour'
    c.classList.toggle('on', on)
    c.setAttribute('aria-hidden', on ? 'false' : 'true')
    c.inert = !on
  })
  loadPhoto(i); loadPhoto(i + 1)
  measureCuts()
}
function hideCards() {
  if (cards.some((c) => c.classList.contains('on'))) cutUntil = performance.now() + 340 // the card's fade-out
  cards.forEach((c) => { c.classList.remove('on'); c.inert = true; c.setAttribute('aria-hidden', 'true') })
}
let cutRect = null, cutUntil = 0, barRect = null, topCut = 0
function measureCuts() {
  const c = cards.find((x) => x.classList.contains('on'))
  if (c) { const r = c.getBoundingClientRect(); cutRect = { left: r.left, right: r.right, top: r.top - 10, bottom: r.bottom }; cutUntil = Infinity } // measured mid fade-in, 10 px low
  barRect = $('#bar').getBoundingClientRect(); topCut = Math.max($('#readout').getBoundingClientRect().bottom, $('.logo').getBoundingClientRect().bottom) + 6
}
function loadPhoto(i) {
  const img = cards[i]?.querySelector('img[data-src]')
  if (!img) return
  img.addEventListener('load', () => img.classList.add('ok'), { once: true })
  img.src = img.dataset.src; img.removeAttribute('data-src')
}
let where = '', lastAlt = -1
function altitude(force) { // decoration: a cruising height that follows the camera, 0 m on the ground
  const m = Math.round((mode === 'explore' ? 1 : 1 - cam.level) * 11 * 10) * 100
  if (!force && m === lastAlt) return
  lastAlt = m
  if (mode === 'tour' && !anim && cur > 0) { readout.textContent = phone() ? `Stop ${String(cur + 1).padStart(2, '0')} · ${STOPS[cur][0]}` : where; return } // on the ground: no altitude
  readout.textContent = phone() ? `${m.toLocaleString('en-US')} m · ${mode === 'explore' ? 'Explore' : anim && anim.kind === 'fly' ? where : STOPS[cur][0]}` : `Altitude ${m.toLocaleString('en-US')} m · ${where}`
}
function chrome() {
  body.classList.toggle('explore', mode === 'explore')
  dotBtns.forEach((b, i) => {
    b.className = mode === 'tour' && i === cur ? 'now' : mode === 'explore' || i < cur ? 'done' : ''
    if (mode === 'tour' && i === cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current')
  })
  dotsEl.style.setProperty('--p', mode === 'explore' ? 1 : cur / (N - 1))
  btnBack.disabled = mode === 'tour' && cur === 0 && !anim
  btnNext.querySelector('span').textContent = mode === 'tour' && cur === N - 1 ? 'Globe' : 'Next'
  where = mode === 'explore' ? 'Explore · 10 stops' : anim && anim.kind === 'fly' ? `${STOPS[anim.fromI][0]} → ${STOPS[anim.toI][0]}` : cur === 0 ? 'Ottawa · on the runway' : `Stop ${String(cur + 1).padStart(2, '0')} of ${N} · ${STOPS[cur][0]}`
  altitude(true)
  hereTag.textContent = STOPS[cur][0]
  capEl.textContent = mode === 'explore' ? 'Explore · 10 stops' : phone() ? `${String(cur + 1).padStart(2, '0')}/${N} · ${STOPS[cur][0]}` : `Stop ${String(cur + 1).padStart(2, '0')} of ${N} · ${STOPS[cur][0]}`
}
function cityCam(i) { return { c: V[i].slice(), level: 1, anchor: 1 } }
function fitLevel(w) { // the zoom level that keeps both ends of a hop of w radians in view
  const L = layout(), m = phone() ? Math.min(W, H * 0.46) : Math.min(W - ($('#cards').getBoundingClientRect().right || 504), H)
  const R = (m * 0.36) / Math.max(Math.sin(Math.min(w * 0.5 + 0.03, Math.PI / 2)), 1e-3)
  return clamp(Math.log(Math.max(R, L.baseR) / L.baseR) / Math.log(L.cityR / L.baseR), 0, 1)
}
function jump(fn) { // reduced motion: a short fade instead of any flight
  veil.classList.add('on')
  setTimeout(() => { fn(); need(); requestAnimationFrame(() => veil.classList.remove('on')) }, 170)
}
function goTo(i) {
  if (anim) { finish(); return } // a second press lands the flight at once
  i = clamp(i, 0, N - 1)
  if (mode === 'explore') { openFromGlobe(i); return }
  if (i === cur) return
  const from = cur
  if (reduce.matches) {
    jump(() => { cur = i; legsDone = Math.max(legsDone, i); Object.assign(cam, cityCam(i)); chrome(); setCard(i) })
    return
  }
  hideCards()
  const dir = i > from ? 1 : -1, a = i > from ? V[from] : V[i], b = i > from ? V[i] : V[from]
  const pts = legPoints(a, b, LEG_N - 1)
  gl && ok && (gl.bindBuffer(gl.ARRAY_BUFFER, legBuf), gl.bufferData(gl.ARRAY_BUFFER, pts, gl.DYNAMIC_DRAW))
  flight = { pts, dir, head: dir > 0 ? 0 : 1 }
  const w = Math.acos(clamp(dot(V[from], V[i]), -1, 1))
  legsDone = Math.min(from, i)
  cur = i
  shown = i
  anim = { kind: 'fly', t0: performance.now(), dur: clamp(1500 + 1500 * (w / Math.PI) * 1.6, 1500, 3000), from: { ...cam, c: cam.c.slice() }, to: cityCam(i), peak: fitLevel(w), dir, fromI: from, toI: i,
    done: () => { legsDone = i; chrome(); setCard(i) } }
  chrome(); need()
}
function toExplore() {
  if (anim) { finish(); return }
  if (mode === 'explore') return
  hideCards()
  const enter = () => { mode = 'explore'; legsDone = N - 1; chrome(); hideCards(); need() }
  if (reduce.matches) { jump(() => { Object.assign(cam, { c: EXPLORE_C.slice(), level: 0, anchor: 0 }); enter() }); return }
  const c = cur === N - 1 && legsDone >= N - 1 ? EXPLORE_C.slice() : norm(slerp(cam.c, EXPLORE_C, 0.35))
  mode = 'explore'
  anim = { kind: 'out', t0: performance.now(), dur: 1700, from: { ...cam, c: cam.c.slice() }, to: { c, level: 0, anchor: 0 }, done: enter }
  chrome(); need()
}
function openFromGlobe(i) {
  if (anim) { finish(); return }
  spin = null
  const show = () => { mode = 'tour'; cur = i; legsDone = Math.max(legsDone, i); chrome(); setCard(i) }
  if (reduce.matches) { jump(() => { mode = 'tour'; Object.assign(cam, cityCam(i)); show() }); return }
  mode = 'tour'; cur = i; shown = i
  anim = { kind: 'in', t0: performance.now(), dur: 1600, from: { ...cam, c: cam.c.slice() }, to: cityCam(i), done: show }
  chrome(); hideCards(); need()
}
function restart() {
  if (anim) finish()
  spin = null
  const show = () => { mode = 'tour'; cur = 0; legsDone = 0; chrome(); setCard(0) }
  if (reduce.matches) { jump(() => { mode = 'tour'; cur = 0; legsDone = 0; Object.assign(cam, cityCam(0)); show() }); return }
  mode = 'tour'; cur = 0; legsDone = 0; shown = 0
  anim = { kind: 'in', t0: performance.now(), dur: 1800, from: { ...cam, c: cam.c.slice() }, to: cityCam(0), done: show }
  chrome(); hideCards(); need()
}
const next = () => { if (anim) return finish(); mode === 'explore' ? null : cur === N - 1 ? toExplore() : goTo(cur + 1) }
const back = () => { if (anim) return finish(); mode === 'explore' ? openFromGlobe(N - 1) : goTo(cur - 1) }
btnNext.addEventListener('click', next)
btnBack.addEventListener('click', back)
$('#globe').addEventListener('click', toExplore)
$('#restart').addEventListener('click', restart)
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const k = e.key, onButton = e.target instanceof HTMLButtonElement
  if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !onButton)) { e.preventDefault(); next() }
  else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); back() }
  else if (k === 'Escape' || k === 'g') toExplore()
  else if (k === 'Home' || k === 'r') restart()
  else if (/^[0-9]$/.test(k)) { const i = k === '0' ? 9 : +k - 1; mode === 'explore' ? openFromGlobe(i) : goTo(i) }
})

// ——— touch and mouse: swipe between stops in the tour, drag the globe in explore ———
let gest = null
addEventListener('pointerdown', (e) => {
  if (jOpen && !e.target.closest('.jlist, .group')) openJ(false)
  if (e.button !== 0 || e.target.closest('button, a')) return
  if (mode === 'explore' && e.target === cv && !anim) {
    spin = null
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0 }
    cv.setPointerCapture?.(e.pointerId)
  } else if (mode === 'tour') gest = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }
})
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return
  const v = view(), dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(1, e.timeStamp - drag.t)
  turn(dx, dy, v.R)
  const k = Math.min(1, dt / 50)
  drag.vx = mix(drag.vx, dx / dt, k); drag.vy = mix(drag.vy, dy / dt, k)
  drag.x = e.clientX; drag.y = e.clientY; drag.t = e.timeStamp
  need()
})
function turn(dx, dy, R) { // drag the globe like a ball under the finger
  const o = norm(cam.c), lat = Math.asin(clamp(o[2], -1, 1)), lon = Math.atan2(o[1], o[0])
  const nl = clamp(lat + dy / R, -70 * D, 75 * D), nlo = lon - dx / (R * Math.max(Math.cos(lat), 0.3))
  cam.c = vec(nl / D, nlo / D)
}
function endDrag(e) {
  if (drag && e.pointerId === drag.id) {
    const fresh = e.timeStamp - drag.t < 80
    if (fresh && Math.hypot(drag.vx, drag.vy) > 0.05) { spin = { vx: drag.vx, vy: drag.vy, t: performance.now() }; need() }
    drag = null
  }
  if (gest && e.pointerId === gest.id) {
    const dx = e.clientX - gest.x, dy = e.clientY - gest.y
    if (e.type === 'pointerup' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && e.timeStamp - gest.t < 900) dx < 0 ? next() : back()
    gest = null
  }
}
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag)
function stepSpin(now) {
  const dt = Math.min(48, now - spin.t); spin.t = now
  const R = view().R
  turn(spin.vx * dt, spin.vy * dt, R)
  const f = Math.exp(-dt / 380); spin.vx *= f; spin.vy *= f
  if (Math.hypot(spin.vx, spin.vy) < 0.004) { spin = null; return false }
  return true
}

// ——— start ———
addEventListener('resize', () => { size(); chrome(); measureCuts(); need() })
reduce.addEventListener?.('change', () => body.classList.toggle('reduce', reduce.matches))
const q = new URLSearchParams(location.search)
size()
if (q.has('explore')) { mode = 'explore'; legsDone = N - 1; Object.assign(cam, { c: EXPLORE_C.slice(), level: 0, anchor: 0 }); hideCards() }
else { cur = clamp((parseInt(q.get('s')) || 1) - 1, 0, N - 1); legsDone = cur; Object.assign(cam, cityCam(cur)); setCard(cur) }
chrome()
if (!ok) body.classList.add('noglobe')
need()
document.fonts?.ready.then(need)
requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove('boot')))
window.__pitch = { state: () => ({ mode, cur, flying: !!anim, cards: cards.findIndex((c) => c.classList.contains('on')) }), ready: () => earthReady || !ok, redraw: () => { draw(performance.now()) },
  cam: () => { const v = view(); return { o: v.o, e: v.e, n: v.n, R: v.R, ax: v.ax, ay: v.ay } } }
})()
