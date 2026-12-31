// The flat mark: a bar with an opening, and liquid that follows the scroll and opens around the cursor.
import Lenis from 'https://cdn.jsdelivr.net/npm/lenis@1.1.20/dist/lenis.mjs';
import { keys } from './smooth.js';
import { GAP } from './mark.js';

const canvas = document.getElementById('stage'), ring = document.getElementById('ring');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { PI, sin, cos, min, max, abs } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;

/* ---------- the outline: blood runs up both sides and the white follows it ---------- */
const arms = [...ring.querySelectorAll('path')].map(e => { const len = e.getTotalLength(); e.setAttribute('pathLength', len); e.style.strokeDasharray = `${len} ${len + 1}`; return { e, len }; }), long = max(...arms.map(a => a.len));
let born = 0, run = 0, drawn = -1;
const flow = z => { // z: 0 is empty, 1 is the finished white outline
  z = clamp(z); if (z === drawn) return; mend(); drawn = z;
  arms.forEach(({ e, len }, i) => { const l = min(len, long * (i < 2 ? ease(0, 0.7, z) : ease(0.2, 1, z))); e.style.strokeDashoffset = len - l; e.style.visibility = l > 0.001 && (i > 1 || z < 1) ? 'inherit' : 'hidden'; });
};

/* ---------- the outline under the cursor: it parts like liquid, gathers at the cut and flows shut ---------- */
const read = e => e.getAttribute('d').slice(1).split('L').map(p => p.split(' ').map(Number));
const line = [...read(arms[0].e).reverse(), ...read(arms[1].e).slice(1)], end = line.length - 1, NS = 'http://www.w3.org/2000/svg';
const part = (tag, more) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries({ fill: '#f5ebe8', stroke: 'none', ...more })) e.setAttribute(k, v); e.style.visibility = 'hidden'; arms[0].e.parentNode.append(e); return e; };
const skin = part('path', { fill: 'none', stroke: '#f5ebe8' }), swell = [part('path'), part('path')], bead = [part('circle'), part('circle')];
const cut = { at: 0, tail: 0, wide: 0, v: 0 }; let shut = true;
const spot = i => { i = clamp(i, 0, end); const n = min(end - 1, Math.floor(i)), f = i - n, p = line[n], q = line[n + 1]; return [mix(p[0], q[0], f), mix(p[1], q[1], f)]; };
const join = pts => 'M' + pts.map(p => `${p[0].toFixed(3)} ${p[1].toFixed(3)}`).join('L');
function mend() { if (shut) return; shut = true; cut.wide = cut.v = 0; for (const e of [skin, ...swell, ...bead]) e.style.visibility = 'hidden'; }
const open = dt => {
  const hx = hand[0], hy = -hand[1]; let near = 9, at = 0; line.forEach(([x, y], i) => { const d = Math.hypot(hx - x, hy - y); if (d < near) { near = d; at = i; } });
  let want = drawn >= 1 ? mouse.live * (1 - ease(0.3, 0.8, near)) * 7.8 : 0; if (shut && want < 0.05) return;
  // over to another stretch of the line: close here first, then open there
  if (abs(at - cut.at) > 14 && want > 0) { if (cut.wide < 0.6) cut.at = cut.tail = at; else want = 0; } else if (want > 0) cut.at = mix(cut.at, at, 1 - Math.exp(-dt * 22));
  cut.tail = mix(cut.tail, cut.at, 1 - Math.exp(-dt * 6));
  for (let k = 0, n = max(1, Math.ceil(dt * 240)), h = dt / n; k < n; k++) { cut.v += (want - cut.wide) * 190 * h; cut.v *= Math.exp(-15 * h); cut.wide += cut.v * h; if (cut.wide < 0) { cut.wide = 0; cut.v = 0; } }
  shut = want < 0.05 && cut.wide < 0.05; const from = min(cut.at, cut.tail) - cut.wide, to = max(cut.at, cut.tail) + cut.wide, full = clamp(cut.wide / 7.8, 0, 1.15);
  const sides = shut ? [] : [[from, -1], [to, 1]], runs = shut ? [line] : [];
  sides.forEach(([i, way], n) => {
    const on = way < 0 ? i > 0 : i < end; for (const e of [swell[n], bead[n]]) e.style.visibility = on ? 'inherit' : 'hidden'; if (!on) return;
    runs.push(way < 0 ? [...line.slice(0, Math.floor(i) + 1), spot(i)] : [spot(i), ...line.slice(Math.ceil(i))]);
    // what was pushed aside gathers at the end, so the line is a little thicker there
    const A = [], B = [], room = way < 0 ? i : end - i; // a short piece has less to gather
    for (let k = 0; k <= 11; k++) { const j = i + way * k; if (j < 0 || j > end) break; const p = spot(j), u = spot(j - 0.6), v = spot(j + 0.6), dx = v[0] - u[0], dy = v[1] - u[1], l = Math.hypot(dx, dy) || 1, w = 0.25 + 0.05 * full * Math.exp(-((k / 4.6) ** 2)) * clamp((room - k) / 5); A.push([p[0] - dy / l * w, p[1] + dx / l * w]); B.unshift([p[0] + dy / l * w, p[1] - dx / l * w]); }
    swell[n].setAttribute('d', join([...A, ...B]) + 'Z'); const [x, y] = spot(i); bead[n].setAttribute('cx', x); bead[n].setAttribute('cy', y); bead[n].setAttribute('r', 0.25 + 0.05 * full * clamp(room / 5));
  });
  if (shut) for (const e of [...swell, ...bead]) e.style.visibility = 'hidden';
  skin.setAttribute('d', runs.map(join).join('')); skin.style.visibility = shut ? 'hidden' : 'inherit'; for (const { e } of arms.slice(2)) e.style.visibility = shut ? 'inherit' : 'hidden';
};

/* ---------- the liquid: one flat colour, so drops join and pull apart ---------- */
const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true }), at = {};
if (gl) {
  const make = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }, p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, `precision highp float;
  uniform vec3 drops[5],body; uniform vec2 mid,cur; uniform float unit,turn,tip,wob,time,pull,dent,girth,stirred;
  float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*h*k/6.;}
  float drop(vec2 p,float a,float b,float h){vec2 q=vec2(abs(p.x),p.y);float s=(a-b)/h,c=sqrt(1.-s*s),k=dot(q,vec2(-s,c));
    if(k<0.)return length(q)-a; if(k>c*h)return length(q-vec2(0.,h))-b; return dot(q,vec2(c,s))-a;}
  void main(){
    vec2 p=(gl_FragCoord.xy-mid)/unit; float c=cos(turn),s=sin(turn); p=vec2(c*p.x+s*p.y,-s*p.x+c*p.y);
    vec2 o=p-cur; float far=length(o);
    p+=o*pull*exp(-far*far*.8);                                       // outside the liquid: it reaches for the cursor
    float d=body.z>.02?drop(p-body.xy,body.z,body.z*.1,body.z*(1.02+.75*tip)):9.;
    for(int i=0;i<5;i++) if(drops[i].z>.012) d=smin(d,length(p-drops[i].xy)-drops[i].z,min(.55,drops[i].z*1.5));
    d+=wob*(sin(p.x*3.1+time*1.7)*sin(p.y*2.7-time*1.3)+.2*sin(p.x*4.3-time*2.3+p.y*3.))+stirred*.06*sin(far*8.-time*7.)*exp(-far*1.7);
    if(dent>.01){float r=far-girth*dent,k=.26,h=max(k-abs(d+r),0.)/k;  // over the liquid: it opens right through
      d=max(d,-r)+h*h*h*k/6.; float rim=(far-girth*1.6)/(girth*.8); d-=dent*girth*.4*exp(-rim*rim);}
    float al=clamp(.5-d*unit,0.,1.); gl_FragColor=vec4(vec3(.878,.098,.184)*al,al);
  }`)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  for (const n of ['drops', 'body', 'mid', 'cur', 'unit', 'turn', 'tip', 'wob', 'time', 'pull', 'dent', 'girth', 'stirred']) at[n] = gl.getUniformLocation(p, n);
}
const drops = Array.from({ length: 5 }, () => [0, 0, 0.001]), put = (i, x, y, z, r) => { drops[i][0] = x; drops[i][1] = y; drops[i][2] = max(r, 0.001); };
let body = [0, -0.42, 0.84], tip = 1, wob = 0.012, time = 0;

/* ---------- scroll ---------- */
// The glide always runs: it only ever answers the visitor's own scrolling.
const lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1.6, anchors: { duration: 1.3 } });
keys(d => lenis.scrollTo(d === -Infinity ? 0 : d === Infinity ? lenis.limit : Math.max(0, Math.min(lenis.limit, lenis.targetScroll + d)), { lerp: 0.12 }));
const parts = [...document.querySelectorAll('[data-ch]')], copies = parts.map(p => p.querySelector('.copy'));
const steps = [...document.querySelectorAll('#steps li')];
let free = 999, W = 1, H = 1, phone = false, spans = [], ratio = min(devicePixelRatio, 2);
const measure = () => {
  W = innerWidth; H = canvas.clientHeight || innerHeight; phone = W <= 760; canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); gl?.viewport(0, 0, canvas.width, canvas.height);
  { const p = copies[0].parentNode.getBoundingClientRect(), t = copies[0].getBoundingClientRect(); free = t.top - p.top; } // room above the first headline on a phone
  spans = parts.map(p => { const top = p.getBoundingClientRect().top + scrollY; return [top, top + p.offsetHeight - innerHeight]; });
};
//         x    zoom  turn
const K = [[0, 1, 0], [0, 1.06, -0.1], [0, 1.12, 0.05], [-0.75, 1, 0], [0, 1, 0], [0, 1.03, 0]];
const view = { x: 0, y: 0, s: 100, turn: 0 };
const mouse = { x: 0, y: 0, on: 0, live: 0 }, hand = [9, 9], cur = { pull: 0, dent: 0, girth: 0.37, stirred: 0 };
// Where the cursor meets the liquid, in the mark's own space.
const touch = dt => {
  const px = ((mouse.x + 1) / 2 * W - view.x) / view.s, py = (view.y - (1 - mouse.y) / 2 * H) / view.s, c = cos(view.turn), s = sin(view.turn), x = c * px + s * py, y = -s * px + c * py;
  if (mouse.live < 0.02) { hand[0] = x; hand[1] = y; }
  const [ox, oy] = hand, f = 1 - Math.exp(-dt * 13); hand[0] = mix(ox, x, f); hand[1] = mix(oy, y, f); mouse.live = mix(mouse.live, mouse.on, 1 - Math.exp(-dt * 6));
  let gap = 9, w = 0.8; for (const b of [body, ...drops]) if (b[2] > 0.03) { const e = Math.hypot(hand[0] - b[0], hand[1] - b[1]) - b[2]; if (e < gap) { gap = e; w = b[2]; } }
  const over = 1 - ease(-0.2, 0.2, gap), fast = min(1, Math.hypot(hand[0] - ox, hand[1] - oy) / max(dt, 0.004) / 5);
  cur.girth = mix(cur.girth, w * 0.44, 1 - Math.exp(-dt * 8)); cur.dent = over * mouse.live; cur.pull = (1 - over) * mouse.live * 1.05 * (1 - ease(0.6, 1.8, gap));
  // the drop also leans: toward the cursor from outside, away from it when pressed
  const dx = hand[0] - body[0], dy = hand[1] - body[1], m = Math.hypot(dx, dy) || 1, lean = mouse.live * (mix(0.13, -0.08, over) * (1 - ease(1.6, 3.6, m))) * min(1, m * 2);
  body[0] += dx / m * lean; body[1] += dy / m * lean; body[2] *= 1 + cur.pull * 0.2;
  cur.stirred = mix(cur.stirred, fast * mouse.live, 1 - Math.exp(-dt * (fast > cur.stirred ? 9 : 2.2)));
};

const pose = (y, t) => {
  const q = spans.map(([a, b]) => clamp((y - a) / max(1, b - a)));
  let c = 0; for (let i = 0; i < 5; i++) c += clamp((y - spans[i][1]) / max(1, spans[i + 1][0] - spans[i][1]));
  const i = min(4, Math.floor(c)), f = ease(0, 1, c - i), k = K[i].map((v, n) => mix(v, K[i + 1][n], f)), wide = clamp((W / H - 0.8) / 0.8);

  // text arrives and leaves with the scroll, never on a timer
  copies.forEach((el, n) => {
    const [a, b] = spans[n], vh = innerHeight, inn = n ? clamp((y - a + vh * 0.42) / (vh * 0.36)) : 1, out = n < 5 ? clamp((b + vh * 0.38 - y) / (vh * 0.34)) : 1;
    el.style.opacity = min(inn, out, 0.999);
  });

  view.s = H / 6.4 * (phone ? 0.62 : mix(0.74, 0.92, wide)) * k[1]; view.turn = k[2];
  view.x = W * (phone ? 0.5 : 0.5 + mix(0.17, 0.215, wide)) + k[0] * (phone ? 0.45 : 1) * view.s; view.y = H * (phone ? 0.33 : 0.5);
  if (phone) { const top = 62, room = max(60, free - top - 14), first = 1 - ease(0.1, 0.7, c); if (room / 4.75 < view.s) { view.s = mix(view.s, room / 4.75, first); view.y = mix(view.y, top + room * 0.52, first); } }
  // the bar steps back while the three drops are on stage
  const away = ease(3.35, 3.95, c) * (1 - ease(4.1, 4.75, c)), size = view.s * (1 - away * 0.12);
  ring.style.transform = `translate(${view.x}px,${view.y}px) rotate(${-view.turn}rad) scale(${size / 100})`; ring.style.opacity = c < 4.02 ? 1 - ease(3.35, 3.95, c) : 1;
  flow(c < 4.02 ? run : (c - 4.42) / 0.5); // once when the page opens, and again with the scroll when the drops come home

  // liquid
  const stir = ease(1.3, 2, c) * (1 - ease(2.7, 3.1, c)), leak = clamp(ease(2.55, 3, c) * 0.45 + ease(0, 1, q[3]) * 0.55), home = ease(4.08, 4.9, c);
  const drained = ease(0.3, 1, leak) * 0.45 + ease(3.05, 3.9, c) * 0.55, full = max(1 - drained, home);
  wob = 0.003 + stir * 0.045 + 0.012 * sin(PI * home); tip = mix(1, 0.35, stir);
  body = [0, -0.42, full < 0.03 ? 0 : 0.84 * Math.cbrt(full)];

  const [gx, gy] = GAP, fall = ease(0.7, 0.97, q[4]) * (1 - home), row = ease(3.1, 3.95, c);
  for (let n = 0; n < 3; n++) {
    // out through the opening one after another, then into a row, then home again
    const u = clamp(leak * 1.5 - n * 0.25), out = ease(0, 1, u), lit = q[4] > [0.06, 0.36, 0.66][n] && c >= 3.99 ? 1 : 0;
    drops[n].lit = mix(drops[n].lit ?? 0, lit, 0.07);
    const lx = mix(0, gx + (phone ? 0.6 : 1.35) - n * (phone ? 0.4 : 0.6), out), ly = mix(-0.42, gy + 0.25 * sin(n * 2.1) + 0.2, out) , lr = (0.36 - n * 0.055) * ease(0, 0.35, u);
    const rx = (n - 1) * (phone ? 1.18 : 1.6), ry = (phone ? 0.1 : 0) + sin(t * 0.9 + n * 1.3) * 0.06 - (n === 2 ? fall * 5 : 0), rr = (phone ? 0.42 : 0.54) + drops[n].lit * (phone ? 0.08 : 0.12);
    const e = ease(n * 0.12, 0.76 + n * 0.12, row), h = ease(n * 0.1, 0.8 + n * 0.1, home);
    const X = mix(mix(lx, rx, e), 0, h), Y = mix(mix(ly, ry, e), -0.42, h);
    put(n, X, Y, 0, mix(lr, rr, e) * (1 - ease(0.82, 1, h)));
  }
  // churn inside the metal
  const spin = t * 1.1 + c * 3; put(3, cos(spin) * 0.42 * stir, -0.35 + sin(spin * 1.3) * 0.6 * stir, sin(spin) * 0.25 * stir, 0.36 * stir);
  // the clot: closes the opening in the first and the last view
  const start = 1 - ease(0.15, 0.85, c), seal = ease(4.55, 5, c), s = max(start, seal);
  put(4, mix(0.3, gx, s), mix(-0.4, gy, s), 0, 0.3 * ease(0, 0.6, s));

  steps.forEach((el, n) => el.classList.toggle('on', q[4] > [0.06, 0.36, 0.66][n]));
};

let lastY = scrollY, last = 0, slow = 0, seen = 0, shown = false;
const frame = now => {
  requestAnimationFrame(frame); lenis.raf(now);
  const raw = (now - last) / 1000 || 0, dt = min(0.05, raw); last = now; if (scrollY > spans[5][1] + innerHeight * 1.05) return;
  // step the resolution down if this device can't keep up
  if (!document.hidden && raw < 0.3 && ++seen > 40) { slow = mix(slow, raw, 0.04); if (seen > 130 && slow > 0.021 && ratio > 1) { ratio = max(1, ratio * 0.8); measure(); seen = 0; slow = 0; } }
  // with reduced motion nothing moves by itself; scrolling and the cursor are what stir the liquid
  const y = lenis.animatedScroll; time += still ? min(0.05, abs(y - lastY) / 260 + cur.stirred * dt) : dt; lastY = y;
  run = born ? (now - born) / 1300 : 0; pose(y, time); touch(dt); open(dt);
  if (gl) {
    gl.uniform3fv(at.drops, drops.flat()); gl.uniform3fv(at.body, body); gl.uniform2f(at.mid, view.x * ratio, (H - view.y) * ratio); gl.uniform2fv(at.cur, hand); gl.uniform1f(at.unit, view.s * ratio);
    for (const [k, v] of Object.entries({ turn: view.turn, tip, wob, time, ...cur })) gl.uniform1f(at[k], v); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  if (!shown) { shown = true; born = now + 150; document.body.classList.add('on'); }
};
addEventListener('resize', measure);
const aim = e => { mouse.x = e.clientX / W * 2 - 1; mouse.y = 1 - e.clientY / H * 2; mouse.on = 1; };
const leave = () => { mouse.on = 0; };
addEventListener('pointermove', aim, { passive: true }); addEventListener('pointerdown', aim, { passive: true });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType !== 'mouse') leave(); });
document.documentElement.addEventListener('pointerleave', leave);
measure(); document.fonts?.ready.then(measure); new ResizeObserver(measure).observe(copies[0]);
requestAnimationFrame(frame);
