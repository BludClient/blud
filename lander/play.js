import { compile, attack, replay, asTest, showAction, show, who, SourceError } from './engine.js';
import { panels } from './panels.js';
import { build, encode, TOKEN } from './codegen.js';
import { chain } from './vm.js';
import { smooth, glide, glideTo, stopGlide } from './smooth.js';
smooth();
import { examples } from './examples.js';

const $ = id => document.getElementById(id), src = $('source'), out = $('out'), res = $('result');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = n => n.toLocaleString('en');
const store = { get: k => { try { return localStorage.getItem('blud:' + k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem('blud:' + k) : localStorage.setItem('blud:' + k, v); } catch { /* private mode */ } } };
const DROP = '<svg viewBox="-8 -11 16 21" aria-hidden="true"><path d="M0-10C2.500-5.500 6.500-2 6.500 3A6.500 6.500 0 0 1-6.500 3C-6.500-2-2.500-5.500 0-10Z"/></svg>';
let now = examples[0], job = null, marks = {}, last = null, seed = 1;

/* ---------- editor ---------- */
const WORD = /(\/\/.*)|\b(fn|struct|enum|const|let|mut|if|else|match|fail|return|assert|for|in|while|is|fails|break|continue|pub|true|false)\b|\b(\d[\d_]*\w*)\b|\b([A-Z]\w*)\b/g;
const colour = line => { let r = '', at = 0; for (const m of line.matchAll(WORD)) { r += esc(line.slice(at, m.index)) + `<span class="${m[1] ? 'c' : m[2] ? 'k' : m[3] ? 'n' : 't'}">${esc(m[0])}</span>`; at = m.index + m[0].length; } return r + esc(line.slice(at)); };
const paint = () => { $('paint').innerHTML = src.value.split('\n').map((l, i) => `<div class="${marks[i + 1] ?? ''}">${colour(l) || ' '}</div>`).join(''); };
const mark = (line, kind) => { marks = line ? { [line]: kind } : {}; paint(); };
function reveal(line) { const e = document.querySelector('.editor'), row = $('paint').children[line - 1]; if (row && (row.offsetTop < e.scrollTop || row.offsetTop + 60 > e.scrollTop + e.clientHeight)) glide(e, row.offsetTop - e.clientHeight / 2); }
// Goes through the browser's own editing, so Ctrl+Z still works.
function put(from, to, text) { src.focus({ preventScroll: true }); src.setSelectionRange(from, to); if (!document.execCommand('insertText', false, text)) { src.setRangeText(text, from, to, 'end'); changed(); } }

function verify() {
  try { const t = performance.now(), b = build(src.value), ms = performance.now() - t; $('problem').textContent = ''; $('built').textContent = `Compiled in ${ms.toFixed(1)} ms: ${num(b.instructions)} instructions, ${num(b.elf.length)} bytes`; more.update(); return true; }
  catch (e) { if (!(e instanceof SourceError)) throw e; $('problem').textContent = `Line ${e.line}: ${e.message}`; $('built').textContent = ''; mark(e.line, 'bad'); more.update(); return false; }
}
let wait;
function changed() {
  stop(); marks = {}; paint(); $('problem').textContent = '';
  const same = src.value === now.source; $('reset').hidden = same; store.set(now.id, same ? null : src.value);
  if (res.dataset.state !== 'idle') idle();
  clearTimeout(wait); wait = setTimeout(verify, 450);
}
src.addEventListener('input', changed);
// Where the text cursor is, shown below and matched with the assembly.
function caret() { const t = src.value.slice(0, src.selectionStart), line = t.split('\n').length; $('caret').textContent = `Ln ${line}, Col ${src.selectionStart - t.lastIndexOf('\n')}`; if (document.activeElement === src) more.line(line); }
document.addEventListener('selectionchange', caret); src.addEventListener('click', caret); src.addEventListener('keyup', caret);
let free = false;
src.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
  else if (e.key === 'Escape') { free = true; return; }
  else if (e.key === 'Tab' && !e.shiftKey && !free) { e.preventDefault(); put(src.selectionStart, src.selectionEnd, '    '); }
  else if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault(); const a = src.selectionStart, line = src.value.slice(src.value.lastIndexOf('\n', a - 1) + 1, a);
    put(a, src.selectionEnd, '\n' + /^ */.exec(line)[0] + (/\{\s*$/.test(line) ? '    ' : ''));
  }
  free = false;
});

/* ---------- running ---------- */
const more = panels({ source: () => src.value, name: () => now.id, el: $('panel'), pick(line) { mark(line, 'new'); reveal(line); } });
function tab(k) { for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === k); res.hidden = k !== 'attack'; $('panel').hidden = k === 'attack'; more.show(k); }
$('tabs').addEventListener('click', e => { if (e.target.dataset.tab) tab(e.target.dataset.tab); });
function stop() { if (job) { job.end(); job = null; } $('go').textContent = 'Attack'; }
function go(seconds = 5) {
  if (job) { const j = job; stop(); clean(j.stats, j.ms, true); return; }
  clearTimeout(wait); marks = {}; paint(); if (!verify()) { idle(); return; }
  tab('attack');
  const data = { source: src.value, seed: seed++, seconds }, j = job = { stats: null, ms: 0, end() {} };
  $('go').textContent = 'Stop'; res.dataset.state = 'run'; out.innerHTML = '<p>Attacking</p><p class="big" id="count" aria-live="off">0</p><p class="sub">transactions tried</p>';
  const tell = m => {
    if (job !== j) return; j.stats = m.stats; j.ms = m.ms;
    if (!m.done) { $('count').textContent = num(m.stats.sent); return; }
    stop(); m.found ? broken(m.found, m.stats, m.ms) : clean(m.stats, m.ms);
  };
  // Runs beside the page, or in short slices on it where workers are not allowed.
  const here = () => { if (job !== j) return; let id; const A = attack(compile(data.source), data.seed), t0 = performance.now(); j.end = () => clearTimeout(id); (function tick() { const r = A.run(10), ms = performance.now() - t0, done = r.done || ms > seconds * 1000; if (!done) id = setTimeout(tick); tell({ stats: A.stats, ms, done, found: r.found }); })(); };
  try { const w = new Worker(new URL('worker.js', import.meta.url), { type: 'module' }); j.end = () => w.terminate(); w.onmessage = e => tell(e.data); w.onerror = e => { e.preventDefault(); w.terminate(); here(); }; w.postMessage(data); } catch { here(); }
}

/* ---------- results ---------- */
function idle() { res.dataset.state = 'idle'; last = null; out.innerHTML = '<h2>Ready when you are</h2><p class="sub">Press Attack, or Ctrl and Enter in the editor. Blud looks for a list of transactions that breaks the rule in check().</p>'; }
const flat = (v, pre = '') => Object.entries(v).flatMap(([k, x]) => x && typeof x === 'object' && !Array.isArray(x) && !('$tag' in x) && !('#0' in x) ? flat(x, `${pre}${k}.`) : [[pre + k, show(x)]]).map(([k, x]) => [k === '@held' ? 'money held' : k, x]);
const state = (v, old) => { const o = old && new Map(flat(old)); return flat(v).map(([k, x]) => o && o.get(k) !== x ? `<b>${esc(k)} ${esc(x)}</b>` : `${esc(k)} ${esc(x)}`).join(', '); };
// Runs the same steps on the compiled bytecode, for the exact bytes sent and compute units used.
function onChain(P, acts) {
  try {
    const b = build(src.value), key = k => { const o = new Uint8Array(32), v = new DataView(o.buffer); Object.values(k).forEach((x, i) => v.setBigUint64(i * 8, x, true)); return o; }, w = chain(b, { token: TOKEN });
    const send = (ix, by) => { const r = w.send(ix, by && key(by)); return { hex: [...ix].map(x => x.toString(16).padStart(2, '0')).join(' '), used: r.used }; }, first = acts.find(a => a['@by'])?.['@by'];
    return [send(encode(P, null), first && { ...first, '#0': 1n }), ...acts.map(a => send(encode(P, a), a['@by']))];
  } catch { return null; }
}
function broken(found, stats, ms) {
  const P = compile(src.value), r = replay(P, found.acts), b = r.steps.at(-1).broken, n = r.steps.length, sent = onChain(P, found.acts), raw = i => sent ? `<small>${sent[i].hex.length > 60 ? sent[i].hex.slice(0, 59) + '…' : sent[i].hex}</small><small>${num(sent[i].used)} CU</small>` : '';
  last = asTest(P, found.acts); res.dataset.state = 'broken'; mark(b.line, 'hit'); reveal(b.line);
  const sides = b.left !== undefined && /^(.+?)\s*(?<![<>])(?:==|!=|<=|>=|<|>)(?![<>=])\s*(.+)$/.exec(b.text);
  const fix = now.fix && src.value.split(now.fix[0]).length === 2 && !src.value.includes(now.fix[1]);
  out.innerHTML = `<h2>Broken in ${n} ${n === 1 ? 'step' : 'steps'}</h2>
    <ol class="steps"><li>${DROP}<code>${P.startsSigned ? '<i>Alice</i> ' : ''}start()</code><span>${state(r.start)}</span>${raw(0)}</li>${r.steps.map((s, i) => `<li>${DROP}<code>${who(s.action) ? `<i>${esc(who(s.action))}</i> ` : ''}${esc(showAction(s.action))}</code><span>${s.rejected ? `rejected: ${esc(s.rejected)}` : state(s.after, s.before)}</span>${raw(i + 1)}</li>`).join('')}</ol>
    <div class="rule"><code>${esc(b.text)}</code><p>${sides ? `${esc(sides[1])} is ${esc(show(b.left))} and ${esc(sides[2])} is ${esc(show(b.right))}. ` : ''}Line ${b.line}.</p></div>
    <div class="acts">${fix ? '<button class="main" id="fix">Fix it and attack again</button>' : ''}<button id="copy">Copy as a Blood test</button></div>
    <p class="fine">Under each step are the instruction bytes and the compute units it uses. Found after ${num(stats.sent)} ${stats.sent === 1 ? 'transaction' : 'transactions'} in ${Math.max(1, Math.round(ms))} ms, then cut from ${found.original.length} to ${n}. ${n === 1 ? '' : found.proven ? 'Every shorter list using the numbers 0 to 3 was tried, and none of them breaks this rule.' : 'A shorter list may still exist.'}</p>`;
  stopGlide(out); res.scrollTop = out.scrollTop = 0; toResult();
}
function clean(stats, ms, stopped) {
  if (!stats) { idle(); return; }
  const never = Object.entries(stats.kinds).filter(([, v]) => !v.ok).map(([k]) => k);
  res.dataset.state = 'clean';
  out.innerHTML = `<h2>${stopped ? 'Stopped, nothing broke yet' : 'Nothing broke'}</h2><p class="sub">${num(stats.sent)} transactions in ${(ms / 1000).toFixed(1)} seconds, ${num(Math.round(stats.sent / Math.max(ms, 1) * 1000))} a second, in ${num(stats.runs)} random runs of up to 24. That’s a good sign, not a proof.</p>
    <table><thead><tr><th>Transaction</th><th>Went through</th><th>Rejected</th></tr></thead><tbody>${Object.entries(stats.kinds).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${num(v.ok)}</td><td>${num(v.no)}</td></tr>`).join('')}</tbody></table>
    ${never.length ? `<p class="warn">${esc(never.join(' and '))} never went through, so what happens after it was not tested.</p>` : ''}
    <div class="acts"><button class="main" id="longer">Attack for 30 seconds</button></div>`;
  toResult();
}
let asked = false;
const toResult = () => { if (asked && innerWidth <= 860) glideTo(res); };
out.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; asked = true;
  if (b.id === 'longer') go(30);
  if (b.id === 'fix') {
    const at = src.value.indexOf(now.fix[0]), first = src.value.slice(0, at).split('\n').length; put(at, at + now.fix[0].length, now.fix[1]); src.blur();
    go(); marks = { [first]: 'new' }; paint(); reveal(first);
  }
  if (b.id === 'copy') { const text = last; try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { const p = document.createElement('pre'); p.className = 'rule'; p.style.overflowX = 'auto'; p.textContent = text; b.parentNode.after(p); b.remove(); getSelection().selectAllChildren(p); } setTimeout(() => { if (b.isConnected) b.textContent = 'Copy as a Blood test'; }, 1600); }
});
$('go').addEventListener('click', () => { asked = true; go(); });
$('reset').addEventListener('click', () => { put(0, src.value.length, now.source); src.blur(); go(); });
$('file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > 200000) { $('problem').textContent = 'That file is too big. Blud reads files up to 200 KB.'; return; }
  const text = (await f.text()).replaceAll('\r\n', '\n'); open('own', false); put(0, src.value.length, text); go();
});

/* ---------- programs ---------- */
$('programs').innerHTML = examples.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
$('programs').addEventListener('change', e => { history.replaceState(null, '', '#' + e.target.value); open(e.target.value); });
function open(id, run = true) {
  stop(); now = examples.find(x => x.id === id) ?? examples[0];
  $('programs').value = now.id;
  src.value = store.get(now.id) ?? now.source; $('blurb').textContent = now.blurb; $('fname').textContent = now.id + '.blood'; $('reset').hidden = src.value === now.source; $('problem').textContent = '';
  stopGlide(document.querySelector('.editor')); document.querySelector('.editor').scrollTop = 0; mark(); idle(); if (run) go();
}
addEventListener('hashchange', () => { asked = false; open(location.hash.slice(1)); });
open(location.hash.slice(1));
