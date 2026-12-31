// One soft scroll for the whole site: the page and every pane inside it.
// It always runs: people with system animations off asked for the glide too, and it only moves when they scroll.
// Touch screens keep their own momentum.
const runs = new Map(), page = () => document.scrollingElement, SPEED = 7.2; // the same feel as the home page
let frame = 0, last = 0, held = null, heldAt = 0;
const max = el => el.scrollHeight - el.clientHeight;
const scrolls = el => el === page() ? max(el) > 1 : /auto|scroll/.test(getComputedStyle(el).overflowY) && max(el) > 1;
function step(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  for (const [el, r] of runs) {
    if (!el.isConnected || Math.abs(el.scrollTop - r.set) > 2) { runs.delete(el); continue; } // someone else moved it, such as the scrollbar
    r.to = Math.min(r.to, max(el)); r.at += (r.to - r.at) * (1 - Math.exp(-dt * SPEED * r.pace));
    const end = Math.abs(r.to - r.at) < .5; if (end) r.at = r.to;
    el.scrollTo({ top: r.at, behavior: 'instant' }); r.set = el.scrollTop; if (end) runs.delete(el);
  }
  frame = runs.size ? requestAnimationFrame(step) : 0;
}
export function glide(el, top, pace = 1) {
  const r = runs.get(el), at = r && Math.abs(el.scrollTop - r.set) <= 2 ? r.at : el.scrollTop;
  runs.set(el, { at, set: el.scrollTop, to: Math.max(0, Math.min(max(el), top)), pace });
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
}
export const stopGlide = el => runs.delete(el);
export const glideTo = (target, gap = 0) => glide(page(), target.getBoundingClientRect().top + page().scrollTop - gap, 1.2);
const goal = el => runs.get(el)?.to ?? el.scrollTop;
// The nearest pane that can still move this way, or else the page.
function find(node, way) { for (let el = node instanceof Element ? node : node?.parentElement; el && el !== document.body && el !== page(); el = el.parentElement) { if (scrolls(el) && (way < 0 ? goal(el) > 0 : goal(el) < max(el) - 1)) return el; if (el.tagName === 'DIALOG') return null; } return scrolls(page()) ? page() : null; }

export function wheel() {
  addEventListener('wheel', e => {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY || e.target.closest?.('select')) return;
    const now = performance.now(), inside = held?.isConnected && now - heldAt < 220 && (held === page() || held.contains(e.target)), el = inside ? held : find(e.target, e.deltaY); // one spin stays in one pane
    if (!el) { if (document.querySelector('dialog[open]')) e.preventDefault(); return; } e.preventDefault(); held = el; heldAt = now;
    glide(el, goal(el) + e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientHeight : 1.5));
  }, { passive: false });
}
// Calls move(distance, element, absolute) for the scrolling keys, unless something is using them.
export function keys(move) {
  addEventListener('keydown', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const t = e.target, k = e.key; if (t.closest?.('input,textarea,select,[contenteditable]') || k === ' ' && t.closest?.('button,a,summary')) return;
    const up = k === 'PageUp' || k === 'ArrowUp' || k === 'Home' || k === ' ' && e.shiftKey, el = find(t, up ? -1 : 1) ?? page(), leap = el.clientHeight * .88, d = { ArrowDown: 90, ArrowUp: -90, PageDown: leap, PageUp: -leap, ' ': up ? -leap : leap, Home: -Infinity, End: Infinity }[k];
    if (d === undefined) return; e.preventDefault(); move(d, el);
  });
}
export function smooth() {
  wheel(); keys((d, el) => glide(el, d === -Infinity ? 0 : d === Infinity ? max(el) : goal(el) + d));
  addEventListener('click', e => { // links within the page
    const a = e.target.closest?.('a[href^="#"]'), t = a && document.getElementById(a.hash.slice(1)); if (!t || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); history.pushState(null, '', a.hash); if (!t.hasAttribute('tabindex')) t.tabIndex = -1; t.focus({ preventScroll: true }); glideTo(t);
  });
}
