import * as T from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.min.js';
import Lenis from 'https://cdn.jsdelivr.net/npm/lenis@1.1.20/dist/lenis.mjs';
import { keys } from './smooth.js';
import { outline, GAP } from './mark.js';

const canvas = document.getElementById('stage');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { PI, sin, cos, min, max, abs } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;

const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
gl.toneMapping = T.ACESFilmicToneMapping;
gl.setClearColor('#080304', 1);
const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.1, 60);
// the red glow behind everything, with a little noise so it never bands
const G = { at: { value: new T.Vector2(0.7, 0.5) }, size: { value: new T.Vector2(0.5, 0.62) }, power: { value: 0.6 } };
const back = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
  uniforms: G, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,1.,1.);}',
  fragmentShader: `varying vec2 v;uniform vec2 at,size;uniform float power;void main(){float d=1.-smoothstep(0.,1.,length((v-at)/size));
    float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
    gl_FragColor=vec4(mix(vec3(.031,.012,.016),vec3(.34,.025,.075),d*d*power)+n/255.,1.);}`
}));
back.frustumCulled = false; back.renderOrder = -1; scene.add(back);

/* ---------- studio: the metal and the blood reflect the same softboxes ---------- */
{
  const room = new T.Scene(); 
  // a graded grey room, so polished metal shows steel and not only black
  const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256);
  [[0, '#e8dedb'], [0.3, '#8d7f7e'], [0.47, '#2a2122'], [0.53, '#0c0708'], [0.72, '#4b3536'], [1, '#7c2029']].forEach(s => l.addColorStop(...s)); g.fillStyle = l; g.fillRect(0, 0, 8, 256);
  const sky = new T.CanvasTexture(c); sky.colorSpace = T.SRGBColorSpace;
  room.add(new T.Mesh(new T.SphereGeometry(20, 32, 32), new T.MeshBasicMaterial({ map: sky, side: T.BackSide })));
  const box = (x, y, z, w, h, c, k) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  box(-5, 7, 5, 7, 3.4, '#fff3ee', 7);
  box(8, 3, 2, 1.6, 9, '#ffe8e0', 5);
  box(-9, -1, 0, 1.2, 8, '#ffd8ce', 2.6);
  box(3, -7, 4, 9, 2, '#d0142a', 3);
  box(0, 2, -9, 12, 3, '#ff5c66', 1.2);
  const pm = new T.PMREMGenerator(gl);
  scene.environment = pm.fromScene(room, 0.015).texture;
}

/* ---------- the metal mark: one swept bar with an opening on the right ---------- */
const mark = new T.Group(); scene.add(mark);
const chrome = new T.MeshPhysicalMaterial({ color: '#e9e2e0', metalness: 1, roughness: 0.13, envMapIntensity: 1.3, transparent: true });
{
  const pts = outline(0.115).map(([x, y]) => new T.Vector3(x, y, 0)), path = new T.CatmullRomCurve3(pts), S = 360, R = 40;
  const pos = [], idx = [], c = new T.Vector3(), t = new T.Vector3();
  const n = S + 1;
  for (let i = 0; i <= S; i++) {
    // cluster rings near both ends, where the bar closes into a dome
    const u = i / S; path.getPointAt(u, c); path.getTangentAt(u, t);
    const len = path.getLength(), d = min(u, 1 - u) * len, base = 0.25, cap = d < base ? Math.sqrt(max(0, 1 - (1 - d / base) ** 2)) : 1;
    for (let j = 0; j < R; j++) { const a = j / R * PI * 2, q = base * cap; pos.push(c.x - t.y * cos(a) * q, c.y + t.x * cos(a) * q, sin(a) * q * 1.12); }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R; idx.push(a, a + R, b, b, a + R, b + R); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  chrome.side = T.DoubleSide; mark.add(new T.Mesh(g, chrome));
}

/* ---------- the blood: a real liquid surface, so drops join and pull apart ---------- */
const drops = Array.from({ length: 5 }, () => new T.Vector4(0, 0, 0, 0.001));
const U = { drops: { value: drops }, body: { value: new T.Vector4(0, -0.35, 0, 0.8) }, tip: { value: 1 }, wob: { value: 0.02 }, time: { value: 0 }, px: { value: 0.001 }, eye: { value: new T.Vector3() }, cur: { value: new T.Vector3(9, 9, 0) }, axis: { value: new T.Vector3(0, 0, -1) }, pull: { value: 0 }, dent: { value: 0 }, girth: { value: 0.5 }, stirred: { value: 0 } };
const blood = new T.Mesh(new T.BoxGeometry(9, 7.4, 4.4), new T.ShaderMaterial({
  uniforms: U, transparent: true,
  vertexShader: 'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `
  varying vec3 v; uniform vec4 drops[5]; uniform vec4 body; uniform float tip,wob,time,px,pull,dent,stirred,girth; uniform vec3 cur,axis; uniform vec3 eye; uniform mat4 modelMatrix,projectionMatrix;
  float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*h*k/6.;}
  float cone(vec3 p,float a,float b,float h){vec2 q=vec2(length(p.xz),p.y);float s=(a-b)/h,c=sqrt(1.-s*s),k=dot(q,vec2(-s,c));
    if(k<0.)return length(q)-a; if(k>c*h)return length(q-vec2(0.,h))-b; return dot(q,vec2(c,s))-a;}
  float map(vec3 p){
    vec3 o=p-cur; float far=length(o);
    p+=o*pull*exp(-far*far*.8);                                        // outside the blood: it reaches for the cursor
    float w=wob*(sin(p.x*3.1+time*1.7)*sin(p.y*2.7-time*1.3)*sin(p.z*3.3+time*1.1)+.45*sin(p.x*6.3-time*2.3+p.y*4.)*sin(p.z*5.7+time*1.9));
    float d=body.w>.02?cone(p-body.xyz,body.w,body.w*.12,body.w*(1.02+.75*tip)):9.;
    for(int i=0;i<5;i++) if(drops[i].w>.012) d=smin(d,length(p-drops[i].xyz)-drops[i].w,min(.55,drops[i].w*1.5));
    d+=w+stirred*.1*sin(far*8.-time*7.)*exp(-far*1.7);                 // ripples from a moving cursor
    if(dent>.01){float line=length(cross(o,axis)),r=line-girth*dent,k=.26,h=max(k-abs(d+r),0.)/k;      // over the blood: it opens right through, along the line of sight
      d=max(d,-r)+h*h*h*k/6.; float ring=(line-girth*1.6)/(girth*.8); d-=dent*girth*.4*exp(-ring*ring);}   // and the liquid gathers in a thick rim
    return d;}
  vec3 nor(vec3 p){vec2 e=vec2(.0025,-.0025);return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
  float pane(vec3 r,vec3 c,vec2 s,float b){vec3 f=normalize(c),x=normalize(cross(vec3(0,1,0),f)),y=cross(f,x);float k=dot(r,f);if(k<=0.)return 0.;
    vec2 q=abs(vec2(dot(r,x),dot(r,y))/k*length(c))-s;return (1.-smoothstep(-b,b,q.x))*(1.-smoothstep(-b,b,q.y));}
  vec3 studio(vec3 r){return vec3(1.,.95,.93)*4.5*pane(r,vec3(-5,7,5),vec2(3.4,1.6),.35)+vec3(1.,.9,.87)*3.2*pane(r,vec3(8,3,2),vec2(.8,4.4),.3)
    +vec3(1.,.8,.76)*1.5*pane(r,vec3(-9,-1,0),vec2(.6,4.),.4)+vec3(.8,.07,.14)*1.8*pane(r,vec3(3,-7,4),vec2(4.5,1.),.8);}
  void main(){
    vec3 rd=normalize(v-eye),inv=1./rd,a=(-vec3(4.5,3.7,2.2)-eye)*inv,b=(vec3(4.5,3.7,2.2)-eye)*inv,hi=max(a,b);
    float end=min(hi.x,min(hi.y,hi.z)),t=length(v-eye),best=1e3,at=t,d; bool hit=false;
    for(int i=0;i<96;i++){d=map(eye+rd*t);float r=d/t;if(r<best){best=r;at=t;} if(d<.0012){hit=true;break;} t+=d*.62;if(t>end)break;}
    float al=hit?1.:1.-smoothstep(0.,px*1.3,best); if(al<.01)discard;
    vec3 p=eye+rd*at,n=nor(p); mat3 M=mat3(modelMatrix); vec3 N=normalize(M*n),D=normalize(M*rd);
    float ndv=clamp(-dot(N,D),0.,1.),fr=.045+.955*pow(1.-ndv,5.);
    vec3 L=normalize(vec3(-5,7,5)); float dif=.5+.5*dot(N,L);
    float thin=clamp(map(p+rd*.75)/.45+1.,0.,1.);                       // little liquid behind: light comes through
    vec3 col=mix(vec3(.045,.0004,.003),vec3(.27,.0015,.008),dif*dif);
    col+=vec3(.5,.004,.012)*thin*thin*(.2+.5*dif)+vec3(.34,.002,.012)*pow(1.-ndv,3.)*.4;
    col+=studio(reflect(D,N))*fr*1.5+vec3(1.)*pow(max(dot(reflect(D,N),L),0.),220.)*.8;
    gl_FragColor=vec4(col,al);
    vec4 cp=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); gl_FragDepth=cp.z/cp.w*.5+.5;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
}));
blood.material.fragmentShader = blood.material.fragmentShader.replace('uniform mat4 modelMatrix,projectionMatrix;', 'uniform mat4 modelMatrix;uniform mat4 projectionMatrix;');
blood.renderOrder = 2; blood.frustumCulled = false; mark.add(blood);
const shell = mark.children[0];

/* ---------- scroll ---------- */
// The glide always runs: it only ever answers the visitor's own scrolling.
const lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1.6, anchors: { duration: 1.3 } });
keys(d => lenis.scrollTo(d === -Infinity ? 0 : d === Infinity ? lenis.limit : Math.max(0, Math.min(lenis.limit, lenis.targetScroll + d)), { lerp: 0.12 }));
const parts = [...document.querySelectorAll('[data-ch]')], copies = parts.map(p => p.querySelector('.copy'));
const steps = [...document.querySelectorAll('#steps li')];
let W = 1, H = 1, phone = false, spans = [], ratio = min(devicePixelRatio, innerWidth <= 760 ? 1.5 : 1.75);
const measure = () => {
  W = innerWidth; H = canvas.clientHeight || innerHeight; phone = W <= 760;
  gl.setPixelRatio(ratio); gl.setSize(W, H, false); cam.aspect = W / H;
  spans = parts.map(p => { const top = p.getBoundingClientRect().top + scrollY; return [top, top + p.offsetHeight - innerHeight]; });
  U.px.value = 2 * Math.tan(cam.fov * PI / 360) / (H * ratio);
};
//        x     y    z    turn  tilt
const K = [
  [0, 0, 0, -0.42, 0.06],
  [0, 0, 0.6, 0.62, -0.05],
  [0, 0, 1.2, -0.12, 0.1],
  [-0.75, 0, 0, -0.42, 0.02],
  [0, 0, 0, 0, 0],
  [0, 0, 0.3, 0.22, 0.03]
];
// The cursor on a spring, so the metal has weight and settles instead of snapping.
const mouse = { x: 0, y: 0, a: 0, b: 0, va: 0, vb: 0, on: 0, live: 0 };
const ray = new T.Raycaster(), ndc = new T.Vector2(), inv = new T.Matrix4(), hit = new T.Vector3(), hand = new T.Vector3(9, 9, 0), was = new T.Vector3();
const spring = dt => {
  for (const [p, v, to] of [['a', 'va', mouse.x * mouse.on], ['b', 'vb', mouse.y * mouse.on]]) { mouse[v] += (to - mouse[p]) * 46 * dt; mouse[v] *= Math.exp(-7.5 * dt); mouse[p] += mouse[v] * dt; }
};
// Where the cursor meets the blood, in the mark's own space.
const touch = dt => {
  ray.setFromCamera(ndc.set(mouse.x, mouse.y), cam); inv.copy(blood.matrixWorld).invert(); ray.ray.applyMatrix4(inv);
  const k = -ray.ray.origin.z / ray.ray.direction.z; hit.copy(ray.ray.origin).addScaledVector(ray.ray.direction, k);
  if (mouse.live < 0.02) hand.copy(hit);
  was.copy(hand); hand.lerp(hit, 1 - Math.exp(-dt * 13)); mouse.live = mix(mouse.live, mouse.on, 1 - Math.exp(-dt * 6));
  let gap = 9, w = 0.8;
  for (const b of [U.body.value, ...drops]) if (b.w > 0.03) {
    const d = Math.hypot(hand.x - b.x, hand.y - b.y), e = d - b.w; if (e < gap) { gap = e; w = b.w; }
  }
  const over = 1 - ease(-0.2, 0.2, gap), fast = min(1, was.distanceTo(hand) / max(dt, 0.004) / 5);
  U.cur.value.set(hand.x, hand.y, 0); U.axis.value.copy(hand).sub(U.eye.value).normalize(); U.girth.value = mix(U.girth.value, w * 0.44, 1 - Math.exp(-dt * 8));
  U.dent.value = over * mouse.live; U.pull.value = (1 - over) * mouse.live * 1.05 * (1 - ease(0.6, 1.8, gap));
  // the drop also leans: toward the cursor from outside, away from it when pressed
  const b = U.body.value, dx = hand.x - b.x, dy = hand.y - b.y, m = Math.hypot(dx, dy) || 1, lean = mouse.live * (mix(0.13, -0.08, over) * (1 - ease(1.6, 3.6, m))) * min(1, m * 2);
  b.x += dx / m * lean; b.y += dy / m * lean; b.w *= 1 + U.pull.value * 0.24;   // keep its volume while stretched
  U.stirred.value = mix(U.stirred.value, fast * mouse.live, 1 - Math.exp(-dt * (fast > U.stirred.value ? 9 : 2.2)));
};
const put = (i, x, y, z, r) => drops[i].set(x, y, z, max(r, 0.001));

const pose = (y, t) => {
  const q = spans.map(([a, b]) => clamp((y - a) / max(1, b - a)));
  let c = 0; for (let i = 0; i < 5; i++) c += clamp((y - spans[i][1]) / max(1, spans[i + 1][0] - spans[i][1]));
  const i = min(4, Math.floor(c)), f = ease(0, 1, c - i), k = K[i].map((v, n) => mix(v, K[i + 1][n], f));
  const wide = clamp((W / H - 0.8) / 0.8), size = phone ? 0.66 : mix(0.8, 1, wide);

  // text arrives and leaves with the scroll, never on a timer
  copies.forEach((el, n) => {
    const [a, b] = spans[n], vh = innerHeight, inn = n ? clamp((y - a + vh * 0.42) / (vh * 0.36)) : 1, out = n < 5 ? clamp((b + vh * 0.38 - y) / (vh * 0.34)) : 1;
    el.style.opacity = min(inn, out, 0.999);
  });

  mark.position.set(k[0] * (phone ? 0.45 : 1) + mouse.a * 0.16, k[1] + sin(t * 0.7) * 0.05 + mouse.b * 0.12, k[2]);
  mark.rotation.set(k[4] - mouse.b * 0.38, k[3] + sin(t * 0.45) * 0.07 + mouse.a * 0.55 + (q[1] - 0.5) * 0.3 * (1 - clamp(abs(c - 1))), -mouse.a * 0.07);
  cam.position.set(0, 0, 11.6 / size); cam.lookAt(0, 0, 0);
  if (phone) cam.setViewOffset(W, H, 0, H * 0.17, W, H); else cam.setViewOffset(W, H, -W * mix(0.17, 0.215, wide), 0, W, H);

  // metal steps back while the three drops are on stage
  const away = ease(3.35, 3.95, c) * (1 - ease(4.1, 4.75, c));
  shell.position.z = -away * 5; shell.scale.setScalar(1 + away * 0.25); chrome.opacity = 1 - away; shell.visible = away < 0.995; chrome.depthWrite = away < 0.5;

  // liquid
  const stir = ease(1.3, 2, c) * (1 - ease(2.7, 3.1, c)), leak = clamp(ease(2.55, 3, c) * 0.45 + ease(0, 1, q[3]) * 0.55), home = ease(4.08, 4.9, c);
  const drained = ease(0.3, 1, leak) * 0.45 + ease(3.05, 3.9, c) * 0.55, full = max(1 - drained, home);
  U.wob.value = 0.014 + stir * 0.085 + 0.03 * sin(PI * home); U.tip.value = mix(1, 0.35, stir);
  U.body.value.set(0, -0.42, 0, full < 0.03 ? 0 : 0.84 * Math.cbrt(full));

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
  G.power.value = mix(0.6, 1, max(stir, away)); G.at.value.set(phone ? 0.5 : 0.7, (phone ? 0.68 : 0.5) + sin(c) * 0.04); G.size.value.set(phone ? 0.95 : 0.52, phone ? 0.45 : 0.7);
};

let lastY = scrollY, last = 0, slow = 0, seen = 0, shown = false;
const frame = now => {
  requestAnimationFrame(frame);
  lenis.raf(now);
  const raw = (now - last) / 1000 || 0, dt = min(0.05, raw); last = now;
  if (scrollY > spans[5][1] + innerHeight * 1.05) return;
  // step the resolution down once if this device can't keep up
  if (!document.hidden && raw < 0.3 && ++seen > 40) { slow = mix(slow, raw, 0.04); if (seen > 130 && slow > 0.021 && ratio > 0.8) { ratio = max(0.8, ratio * 0.8); measure(); seen = 0; slow = 0; } }
  spring(dt);
  // with reduced motion nothing moves by itself; scrolling and the cursor are what stir the liquid
  const y = lenis.animatedScroll;
  U.time.value += still ? min(0.05, abs(y - lastY) / 260 + U.stirred.value * dt) : dt; lastY = y;
  pose(y, U.time.value);
  cam.updateMatrixWorld(); mark.updateMatrixWorld();
  U.eye.value.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inv.copy(blood.matrixWorld).invert()); touch(dt);
  gl.render(scene, cam);
  if (!shown) { shown = true; canvas.classList.add('on'); }
};
addEventListener('resize', measure);
const aim = e => { mouse.x = e.clientX / W * 2 - 1; mouse.y = 1 - e.clientY / H * 2; mouse.on = 1; };
const leave = () => { mouse.on = 0; };
addEventListener('pointermove', aim, { passive: true }); addEventListener('pointerdown', aim, { passive: true });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType !== 'mouse') leave(); });
document.documentElement.addEventListener('pointerleave', leave);
measure(); document.fonts?.ready.then(measure);
requestAnimationFrame(frame);

// The first paint of the closing section makes the graphics driver build new shaders, which would
// stall mid-scroll. Paint an unseen copy while the page is still fading in, then remove it.
{
  const warm = document.createElement('div'); warm.setAttribute('aria-hidden', 'true'); warm.inert = true;
  warm.style.cssText = 'position:fixed;inset:0;overflow:hidden;opacity:.004;pointer-events:none;z-index:4';
  const put = el => { el.style.cssText += ';position:absolute;left:0;right:0;top:0;padding-top:0'; warm.append(el); };
  document.querySelectorAll('.after > *').forEach(el => { const box = el.parentNode.cloneNode(false); box.append(el.cloneNode(true)); put(box); }); put(document.querySelector('footer').cloneNode(true)); // each block once, so none is first drawn mid-scroll
  (document.fonts?.ready ?? Promise.resolve()).then(() => { document.body.append(warm); setTimeout(() => warm.remove(), 900); });
}
