// A line chart that moves softly: rounded between points without inventing peaks, a cursor that glides along the line, and changes that morph.
const NS = 'http://www.w3.org/2000/svg', N = 480, L = 58, R = 16, T = 16, B = 28;
export function curve(v) { // monotone cubic: it passes through every point and never overshoots one
  const n = v.length; if (n < 2) return () => v[0] ?? 0; const d = Array.from({ length: n - 1 }, (_, i) => v[i + 1] - v[i]), m = v.map((_, i) => i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return t => { const i = Math.max(0, Math.min(n - 2, Math.floor(t))), u = t - i, a = u * u, b = a * u; return (2 * b - 3 * a + 1) * v[i] + (b - 2 * a + u) * m[i] + (3 * a - 2 * b) * v[i + 1] + (b - a) * m[i + 1]; };
}
export function lineChart(box, { format, ago, changed }) {
  box.innerHTML = '<svg aria-hidden="true"><defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8364b" stop-opacity=".3"/><stop offset="1" stop-color="#e8364b" stop-opacity=".02"/></linearGradient></defs><g class="axis"></g><path class="area" fill="url(#under)"/><path class="line" fill="none" stroke="#e8364b" stroke-width="2" stroke-linejoin="round"/><circle class="end" r="4" fill="#e8364b"/><g class="cursor" opacity="0"><line stroke="#f5ebe8" stroke-opacity=".55"/><circle r="9" fill="#e8364b" fill-opacity=".25"/><circle r="4.500" fill="#fff"/></g></svg><div class="tip" aria-hidden="true"><b></b><span></span></div>';
  const $ = q => box.querySelector(q), svg = $('svg'), area = $('.area'), line = $('.line'), endDot = $('.end'), cursor = $('.cursor'), rule = $('.cursor line'), dots = [...box.querySelectorAll('.cursor circle')], tip = $('.tip'), tv = $('.tip b'), tt = $('.tip span');
  let v = [], unit = '', top = 1, W = 0, H = 0, from = null, shape = null, goal = null, morph = 1, aim = null, pos = 0, seen = 0, frame = 0, last = 0, told = -2, shown = -1;
  const px = f => L + f * (W - L - R), py = f => T + (H - T - B) * (1 - f), near = f => Math.round(f * (v.length - 1)), at = f => { const i = Math.max(0, Math.min(N - 2, Math.floor(f * (N - 1)))), u = f * (N - 1) - i; return shape[i] * (1 - u) + shape[i + 1] * u; };
  function axis() {
    const raw = Math.max(...v) * 1.08 || 1, e = 10 ** Math.floor(Math.log10(raw / 4)), step = [1, 2, 2.5, 5, 10].map(k => k * e).find(k => raw / k <= 5); top = Math.ceil(raw / step) * step; const rows = Math.round(top / step), marks = W < 520 ? 2 : 4;
    $('.axis').innerHTML = Array.from({ length: rows + 1 }, (_, i) => `<line x1="${L}" x2="${W - R}" y1="${py(i / rows)}" y2="${py(i / rows)}"${i ? ' stroke-dasharray="2 4"' : ''}/><text x="${L - 12}" y="${py(i / rows) + 4}" text-anchor="end">${format(i * step)}</text>`).join('') + Array.from({ length: marks + 1 }, (_, i) => { const k = near(i / marks); return `<text x="${px(k / (v.length - 1))}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === marks ? 'end' : 'middle'}">${ago(v.length - 1 - k, true)}</text>`; }).join('');
  }
  function draw() {
    let d = ''; for (let i = 0; i < N; i++) d += `${i ? 'L' : 'M'}${px(i / (N - 1)).toFixed(2)} ${py(shape[i]).toFixed(2)}`;
    line.setAttribute('d', d); area.setAttribute('d', `${d}L${px(1)} ${py(0)}L${L} ${py(0)}Z`); endDot.setAttribute('cx', px(1)); endDot.setAttribute('cy', py(shape[N - 1]));
  }
  function hand() {
    cursor.setAttribute('opacity', seen.toFixed(3)); tip.style.opacity = seen; if (seen < .004) return; const x = px(pos), y = py(at(pos)), i = near(pos);
    rule.setAttribute('x1', x); rule.setAttribute('x2', x); rule.setAttribute('y1', T); rule.setAttribute('y2', H - B); for (const c of dots) { c.setAttribute('cx', x); c.setAttribute('cy', y); }
    if (i !== shown) { shown = i; tv.textContent = `${format(v[i])} ${unit}`; tt.textContent = ago(v.length - 1 - i); }
    const w = tip.offsetWidth, h = tip.offsetHeight, up = y - h - 18; tip.style.transform = `translate(${Math.max(L, Math.min(W - R - w, x - w / 2)).toFixed(2)}px,${Math.max(0, up).toFixed(2)}px)`;
  }
  function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now; let more = false;
    if (morph < 1) { morph = Math.min(1, morph + dt / .55); const e = 1 - (1 - morph) ** 3; shape = goal.map((g, i) => from[i] + (g - from[i]) * e); draw(); more = morph < 1; }
    const want = aim === null ? 0 : 1; seen += (want - seen) * (1 - Math.exp(-dt * 12)); if (Math.abs(want - seen) < .004) seen = want; else more = true;
    if (aim !== null) { pos += (aim - pos) * (1 - Math.exp(-dt * 16)); if (Math.abs(aim - pos) < .0002) pos = aim; else more = true; }
    hand(); frame = more ? requestAnimationFrame(tick) : 0;
  }
  const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  const tell = () => { const i = aim === null ? -1 : near(aim); if (i !== told) { told = i; changed(i < 0 ? v.length - 1 : i, v); } };
  const point = f => { if (v.length < 2) return; if (aim === null && seen < .05) pos = f; aim = f; tell(); wake(); };
  const move = e => { const r = box.getBoundingClientRect(); point(Math.max(0, Math.min(1, (e.clientX - r.left - L) / (r.width - L - R)))); }, leave = () => { aim = null; tell(); wake(); };
  box.addEventListener('pointermove', move); box.addEventListener('pointerdown', move); box.addEventListener('pointerleave', leave); box.addEventListener('blur', leave);
  box.addEventListener('keydown', e => { const n = v.length - 1, d = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key]; if (!d || n < 1) return; e.preventDefault(); point(Math.max(0, Math.min(n, (aim === null ? n : near(aim)) + d)) / n); });
  function lay() { W = box.clientWidth; H = box.clientHeight; svg.setAttribute('width', W); svg.setAttribute('height', H); if (v.length > 1 && W) { axis(); draw(); hand(); } }
  new ResizeObserver(lay).observe(box);
  return { set(values, name) { if (values.length < 2) return; v = values; unit = name; W = box.clientWidth; H = box.clientHeight; axis(); const f = curve(v); goal = Array.from({ length: N }, (_, i) => f(i / (N - 1) * (v.length - 1)) / top); from = shape ?? goal.map(() => 0); shape = from; morph = 0; shown = -1; told = -2; tell(); draw(); wake(); } };
}
