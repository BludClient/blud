// Turns a checked program into Solana bytecode (sBPF v3, the only version Solana still lets people deploy) and a .so file. No LLVM, no dependencies.
// Every value takes whole 8-byte slots. A function gets r1 = its arguments, r2 = where its result goes,
// and returns 0 in r0, or an error code that callers pass straight up.
import { compile, SourceError } from './engine.js';

export const ERRORS = { 1: 'A number overflowed', 2: 'Division by zero', 3: 'Shift out of range', 4: 'An assert failed', 5: 'A list position is out of range', 6: 'The program doesn’t hold that much money', 10: 'The instruction data is malformed', 11: 'Wrong number of accounts, or the same account twice', 12: 'The state account isn’t owned by this program', 13: 'The state account isn’t writable', 14: 'The state account has the wrong size', 15: 'The state account hasn’t been started', 16: 'The state account was already started', 17: 'The signer is missing', 18: 'An account for moving money is wrong' };
export const TOKEN = new Uint8Array([6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206, 235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140, 245, 133, 126, 255, 0, 169]); // TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA
export const HEAD = { sol: 16, token: 56 }, headOf = P => HEAD[P.money] ?? 8; // bytes before the state: marker, money held, then for tokens the vault and its bump
export const MAGIC = 0x3130_6475_6c42n; // "Blud01"
const TRAP = { over: 1, zero: 2, shift: 3, assert: 4, bounds: 5, funds: 6 };
const JMP = { ja: 0x05, jeq: 0x15, jgt: 0x25, jge: 0x35, jset: 0x45, jne: 0x55, jsgt: 0x65, jsge: 0x75, jlt: 0xa5, jle: 0xb5, jslt: 0xc5, jsle: 0xd5 };
const ALU = { add: 0x07, sub: 0x17, mul: 0x27, div: 0x37, or: 0x47, and: 0x57, lsh: 0x67, rsh: 0x77, mod: 0x97, xor: 0xa7, mov: 0xb7, arsh: 0xc7 };
const LD = { 1: 0x71, 2: 0x69, 4: 0x61, 8: 0x79 };
const NOT = { '==': 'jne', '!=': 'jeq', '<': 'jge', '<=': 'jgt', '>': 'jle', '>=': 'jlt' };
const signed = t => t[0] === 'i', bits = t => +t.slice(1), isInt = t => /^[iu]\d/.test(t ?? '');

export function build(src, { guard = false } = {}) {
  const P = compile(src), T = P.types, code = [], where = {};
  let labels = 0;
  const big = (m, at) => { throw new SourceError(m, at ?? { line: 1, col: 1 }); };
  /* ---------- layout ---------- */
  const size = t => { const d = T.get(t); if (!d) return 1; if (d.size) return d.size; const sum = fs => fs.reduce((n, f) => n + size(f.t ?? 'u64'), 0); return d.size = d.k === 'list' ? d.n * size(d.el) : d.k === 'struct' ? Math.max(1, sum(d.fields)) : 1 + Math.max(0, ...d.variants.map(v => sum(v.fields))); };
  const offset = (fields, name, base = 0) => { for (const f of fields) { if (f.name === name) return base; base += size(f.t ?? 'u64') * 8; } };
  const variant = (t, name) => { const d = T.get(t), i = d.variants.findIndex(v => v.name === name); return { i, v: d.variants[i] }; };
  // Blood failures become custom program errors, numbered from 6000 in source order.
  const errors = []; for (const d of T.values()) if (d.k === 'enum' && [...P.fns.values()].some(F => F.fails.includes(d.name))) d.variants.forEach((v, i) => errors.push({ code: 6000 + errors.length, name: v.name, of: d.name, i }));
  /* ---------- writing instructions ---------- */
  const ins = (op, dst = 0, src = 0, off = 0, imm = 0, extra) => { code.push({ op, dst, src, off, imm, line: from, ...extra }); };
  let from = 0; const lined = f => (n, ...a) => { const o = from; if (n?.at?.line) from = n.at.line; try { return f(n, ...a); } finally { from = o; } };
  const label = () => ++labels, put = l => { where[l] = code.length; };
  const alu = (o, d, x) => typeof x === 'string' ? ins(ALU[o] | 8, d, +x) : ins(ALU[o], d, 0, 0, x);
  const jump = (o, d, x, to) => typeof x === 'string' ? ins(JMP[o] | 8, d, +x, 0, 0, { to }) : ins(JMP[o], d, 0, 0, x, { to });
  const go = to => ins(JMP.ja, 0, 0, 0, 0, { to });
  const set = (r, v) => { v = BigInt.asIntN(64, v); if (v >= -(1n << 31n) && v < 1n << 31n) alu('mov', r, Number(v)); else { ins(0x18, r, 0, 0, Number(BigInt.asIntN(32, v)), { wide: BigInt.asUintN(64, v) }); ins(0, 0, 0, 0, Number(BigInt.asIntN(32, v >> 32n)), { half: true }); } };
  const ld = (r, b, off, n = 8) => ins(LD[n], r, b, off), st = (b, off, r) => ins(0x7b, b, r, off);

  let F, top, high, traps, loops;
  const alloc = n => { top += n; if (top > high) high = top; if (top > 500) big('This function needs more stack than Solana allows', F.at); return { b: 10, off: -8 * top }; };
  const trap = k => traps[k] ??= label();
  const at = (p, off) => ({ ...p, off: p.off + off });
  // A place is a register plus an offset, or an address kept in the argument block.
  const base = (p, r) => p.via === undefined ? p.b : (ld(r, p.on ?? 6, p.via), r);
  const load = (r, p) => { const b = base(p, r); ld(r, b, p.off); }, save = (p, r) => { const b = base(p, 5); st(b, p.off, r); };
  const copy = (d, s, n) => { if (d.b === s.b && d.off === s.off && d.via === s.via && d.on === s.on) return; if (n > 12) { address(3, s); address(5, d); alu('mov', 2, n); const l = label(); put(l); ld(4, 3, 0); st(5, 0, 4); alu('add', 3, 8); alu('add', 5, 8); alu('sub', 2, 1); jump('jne', 2, 0, l); return; } const sb = base(s, 3), db = base(d, 5); for (let i = 0; i < n; i++) { ld(4, sb, s.off + i * 8); st(db, d.off + i * 8, 4); } };
  const address = (r, p) => { if (p.via === undefined) alu('mov', r, String(p.b)); else ld(r, p.on ?? 6, p.via); if (p.off) alu('add', r, p.off); };
  const local = s => { const i = F.params[s]; if (i) return i.mut ? { via: i.off, off: 0 } : { b: 6, off: i.off }; return F.locals[s]; };

  /* ---------- expressions ---------- */
  const direct = n => n.k === 'name' ? n.slot === undefined ? null : local(n.slot) : n.k === 'field' ? (p => p && at(p, offset(T.get(n.on.t).fields, n.name)))(direct(n.on)) : n.k === 'index' && n.i.k === 'int' && n.i.v < T.get(n.on.t).n ? (p => p && at(p, Number(n.i.v) * size(n.t) * 8))(direct(n.on)) : null;
  // A list value at a position worked out while running: its address goes in a slot of its own.
  function element(n) { const p = place(n.on), a = alloc(1); scalar(n.i); jump('jge', 0, T.get(n.on.t).n, trap('bounds')); alu('mul', 0, size(n.t) * 8); address(1, p); alu('add', 0, '1'); save(a, 0); return { via: a.off, on: 10, off: 0 }; }
  function place(n) { const p = direct(n); if (p) return p; if (n.k === 'index') return element(n); if (n.k === 'field') return at(place(n.on), offset(T.get(n.on.t).fields, n.name)); const t = alloc(size(n.t)); into(n, t); return t; }
  const constant = n => n.k === 'int' ? n.v : n.k === 'bool' ? BigInt(n.v) : n.k === 'name' && n.slot === undefined && typeof n.value !== 'object' ? BigInt(n.value) : n.k === 'neg' && n.value.k === 'int' ? -n.value.v : null;
  const small = v => v !== null && v >= -(1n << 31n) && v < 1n << 31n;
  const scalar = lined(n => { // result in r0
    const c = constant(n); if (c !== null) return set(0, c);
    const p = direct(n); if (p) return load(0, p);
    switch (n.k) {
      case 'field': case 'index': return load(0, place(n));
      case 'bin': if (isInt(n.t)) { pair(n.l, n.r); return maths(n.op, n.t); }
      // falls through: a comparison
      case 'not': case 'is': { const no = label(), end = label(); cond(n, no); alu('mov', 0, 1); go(end); put(no); alu('mov', 0, 0); put(end); return; }
      case 'neg': scalar(n.value); set(1, -(1n << BigInt(bits(n.t) - 1))); jump('jeq', 0, '1', trap('over')); ins(0x87, 0); return;
      case 'method': if (n.len) return set(0, BigInt(n.len)); if (n.head) { load(0, place(n.on)); if (n.head === 'len') return; const no = label(); jump('jeq', 0, 0, no); alu('mov', 0, 1); put(no); if (n.head === 'none') alu('xor', 0, 1); return; } if (n.to) { scalar(n.on); return wrap(n.to); } if (n.copy) return scalar(n.on); if (n.num) return least(n);
    }
    const keep = top, d = alloc(1); into(n, d); load(0, d); top = keep;
  });
  function pair(l, r) { // l in r0, r in r1
    const c = constant(r), p = c === null && direct(r);
    if (c !== null) { scalar(l); set(1, c); } else if (p) { scalar(l); load(1, p); }
    else { const keep = top, a = alloc(1); scalar(l); save(a, 0); scalar(r); alu('mov', 1, '0'); load(0, a); top = keep; }
  }
  function wrap(t) { const gap = 64 - bits(t); if (gap) { alu('lsh', 0, gap); alu(signed(t) ? 'arsh' : 'rsh', 0, gap); } }
  function fits(t) { // r0 back in range for types under 64 bits
    const w = BigInt(bits(t)); if (w === 64n) return;
    if (!signed(t)) { set(2, (1n << w) - 1n); jump('jgt', 0, '2', trap('over')); return; }
    set(2, (1n << w - 1n) - 1n); jump('jsgt', 0, '2', trap('over')); set(2, -(1n << w - 1n)); jump('jslt', 0, '2', trap('over'));
  }
  function maths(op, t) {
    const s = signed(t), full = bits(t) === 64, over = () => trap('over');
    if (op === '&') return alu('and', 0, '1'); if (op === '|') return alu('or', 0, '1'); if (op === '^') return alu('xor', 0, '1');
    if (op === '<<' || op === '>>') { jump('jge', 1, bits(t), trap('shift')); if (op === '<<') { alu('lsh', 0, '1'); wrap(t); } else alu(s ? 'arsh' : 'rsh', 0, '1'); return; }
    if (op === '+' || op === '-') {
      if (!s) { if (op === '-') { jump('jlt', 0, '1', over()); alu('sub', 0, '1'); } else { alu('add', 0, '1'); full ? jump('jlt', 0, '1', over()) : fits(t); } return; }
      if (!full) { alu(op === '+' ? 'add' : 'sub', 0, '1'); return fits(t); }
      alu('mov', 2, '0'); alu(op === '+' ? 'add' : 'sub', 2, '1'); alu('mov', 3, '0'); alu('xor', 3, '2'); // a ^ result
      alu('mov', 4, op === '+' ? '1' : '0'); alu('xor', 4, op === '+' ? '2' : '1'); alu('and', 3, '4'); jump('jslt', 3, 0, over()); alu('mov', 0, '2'); return;
    }
    if (op === '*') {
      if (!full) { alu('mul', 0, '1'); return fits(t); }
      const end = label();
      if (s) { alu('mov', 4, '0'); alu('xor', 4, '1'); abs(0); abs(1); }
      jump('jeq', 0, 0, end); alu('mov', 2, '0'); alu('mul', 2, '1'); alu('mov', 3, '2'); alu('div', 3, '0'); jump('jne', 3, '1', over()); alu('mov', 0, '2');
      if (s) resign(); put(end); return;
    }
    jump('jeq', 1, 0, trap('zero'));
    if (!s) return alu(op === '/' ? 'div' : 'mod', 0, '1');
    { const ok = label(); jump('jne', 1, -1, ok); set(2, -(1n << BigInt(bits(t) - 1))); jump('jeq', 0, '2', over()); put(ok); }
    alu('mov', 4, '0'); if (op === '/') alu('xor', 4, '1'); abs(0); abs(1); alu(op === '/' ? 'div' : 'mod', 0, '1');
    { const plus = label(); jump('jsge', 4, 0, plus); ins(0x87, 0); put(plus); }
  }
  const abs = r => { const ok = label(); jump('jsge', r, 0, ok); ins(0x87, r); put(ok); };
  function resign() { // r0 is a size, r4 carries the sign; the most negative number is allowed
    const minus = label(), end = label(); jump('jslt', 4, 0, minus); jump('jslt', 0, 0, trap('over')); go(end);
    put(minus); set(3, 1n << 63n); jump('jgt', 0, '3', trap('over')); ins(0x87, 0); put(end);
  }
  function least(n) {
    const s = signed(n.t), keep = top, pick = (a, b, o) => { const end = label(), d = alloc(1); scalar(a); save(d, 0); scalar(b); load(1, d); jump((s ? 'js' : 'j') + o, 0, '1', end); alu('mov', 0, '1'); put(end); };
    const [a, b, c] = n.args.map(x => x.value);
    if (n.num !== 'clamp') pick(a, b, n.num === 'min' ? 'le' : 'ge');
    else { const [x, l, h] = [a, b, c].map(e => { const d = alloc(1); scalar(e); save(d, 0); return d; }), end = label(); load(0, x); load(1, l); { const up = label(); jump(s ? 'jsge' : 'jge', 0, '1', up); alu('mov', 0, '1'); go(end); put(up); } load(1, h); jump(s ? 'jsle' : 'jle', 0, '1', end); alu('mov', 0, '1'); put(end); }
    top = keep;
  }
  function cond(n, no) { // carries on when true, jumps to no when false
    const keep = top;
    if (n.k === 'bin' && n.op === '&&') { cond(n.l, no); cond(n.r, no); }
    else if (n.k === 'bin' && n.op === '||') { const more = label(), yes = label(); cond(n.l, more); go(yes); put(more); cond(n.r, no); put(yes); }
    else if (n.k === 'not') { const f = label(); cond(n.value, f); go(no); put(f); }
    else if (n.k === 'is') alternatives(n.pats, place(n.value), no);
    else if (n.k === 'bin' && T.has(n.l.t)) { const a = place(n.l), b = place(n.r), k = size(n.l.t), diff = n.op === '==' ? no : label(); for (let i = 0; i < k; i++) { load(0, at(a, i * 8)); load(1, at(b, i * 8)); jump('jne', 0, '1', diff); } if (n.op !== '==') { go(no); put(diff); } }
    else if (n.k === 'bin') { const c = constant(n.r), o = NOT[n.op], j = signed(n.l.t) && !/^j(eq|ne)$/.test(o) ? 'js' + o.slice(1) : o; if (small(c)) { scalar(n.l); jump(j, 0, Number(c), no); } else { pair(n.l, n.r); jump(j, 0, '1', no); } }
    else { scalar(n); jump('jeq', 0, 0, no); }
    top = keep;
  }
  function alternatives(ps, p, no) { const yes = label(); ps.forEach((q, i) => { const last = i === ps.length - 1, next = last ? no : label(); test(q, p, next); if (!last) { go(yes); put(next); } }); put(yes); }
  function test(q, p, no) {
    if (q.k === 'bind') { if (q.slot !== undefined) copy(local(q.slot), p, size(q.t)); return; }
    if (q.k === 'lit') { load(0, p); set(1, BigInt(q.v)); jump('jne', 0, '1', no); return; }
    const { i, v } = variant(q.t, q.name); load(0, p); jump('jne', 0, i, no);
    for (const s of q.subs) test(s.pat, at(p, 8 + offset(v.fields, s.name)), no);
  }
  function into(n, d) { // writes a value to d, which nothing else is using yet
    const keep = top;
    switch (n.k) {
      case 'variant': { const { i, v } = variant(n.t, n.name); let used = 1; alu('mov', 0, i); save(d, 0); for (const [f, x] of n.list) { into(x, at(d, 8 + offset(v.fields, f))); used += size(x.t); } if (used < size(n.t)) { alu('mov', 0, 0); for (; used < size(n.t); used++) save(at(d, used * 8), 0); } break; }
      case 'new': { const fs = T.get(n.t).fields; if (n.rest) copy(d, place(n.rest), size(n.t)); for (const [f, x] of n.list) if (x) into(x, at(d, offset(fs, f))); break; }
      case 'block': case 'if': case 'match': case 'fail': case 'return': run(n, d); break;
      case 'call': invoke(n, d); break;
      case 'text': { const b = new TextEncoder().encode(n.v), w = new Uint8Array(32); w.set(b); const v = new DataView(w.buffer); set(0, BigInt(b.length)); save(d, 0); for (let i = 0; i < 4; i++) { set(0, v.getBigInt64(i * 8, true)); save(at(d, 8 + i * 8), 0); } break; }
      case 'list': { const w = size(T.get(n.t).el), k = T.get(n.t).n; n.items.forEach((x, i) => into(x, at(d, i * w * 8))); if (n.n !== undefined && k > 1) { if (k * w <= 12) for (let i = 1; i < k; i++) copy(at(d, i * w * 8), d, w); else { address(3, d); address(5, at(d, w * 8)); alu('mov', 2, (k - 1) * w); const l = label(); put(l); ld(4, 3, 0); st(5, 0, 4); alu('add', 3, 8); alu('add', 5, 8); alu('sub', 2, 1); jump('jne', 2, 0, l); } } break; }
      case 'else': { const p = place(n.l), no = label(), end = label(); load(0, p); jump('jne', 0, 0, no); copy(d, at(p, 8), size(n.t)); go(end); put(no); into(n.r, d); put(end); break; }
      case 'method': if (n.fn) { invoke(n, d); break; } if (n.copy && T.has(n.t)) { into(n.on, d); break; }
      // falls through
      default: if (T.has(n.t)) copy(d, place(n), size(n.t)); else { scalar(n); save(d, 0); }
    }
    top = keep;
  }
  function invoke(n, d) {
    const G = plan(P.fns.get(n.fn)), a = alloc(Math.max(1, G.argSize));
    G.params.forEach((p, i) => { const x = n.argv[i].value, slot = at(a, p.off); if (p.mut) { address(0, place(x)); save(slot, 0); } else into(x, slot); });
    address(1, a); if (G.ret) address(2, d ?? alloc(size(G.ret)));
    ins(0x85, 0, 1, 0, 0, { fn: n.fn }); jump('jne', 0, 0, traps.up ??= label());
  }
  /* ---------- statements ---------- */
  const run = lined((n, d) => {
    const keep = top;
    switch (n.k) {
      case 'block': n.body.forEach((s, i) => i === n.body.length - 1 && d ? value(s, d) : run(s)); break;
      case 'let': into(n.value, F.locals[n.slot]); break;
      case 'set': { const v = n.rhs ?? n.value; let p = direct(n.to); if (T.has(n.to.t)) { const t = alloc(size(n.to.t)); into(v, t); copy(p ?? place(n.to), t, size(n.to.t)); } else if (p) { scalar(v); save(p, 0); } else { const t = alloc(1); scalar(v); save(t, 0); p = place(n.to); load(0, t); save(p, 0); } break; }
      case 'if': { const no = label(), end = label(); cond(n.cond, no); value(n.a, d); if (n.b) { go(end); put(no); value(n.b, d); put(end); } else put(no); break; }
      case 'match': { const p = place(n.value), end = label(); for (const a of n.arms) { const next = label(); alternatives(a.pats, p, next); if (a.guard) cond(a.guard, next); value(a.body, d); go(end); put(next); } put(end); break; }
      case 'assert': { cond(n.value, trap('assert')); break; }
      case 'fail': { const v = n.value, list = errors.filter(e => e.of === v.t); if (v.k === 'variant') alu('mov', 0, list.find(e => e.name === v.name).code); else { scalar({ ...v, t: 'u64' }); alu('add', 0, list[0].code); } ins(0x95); break; }
      case 'return': if (n.value) { const t = alloc(size(n.value.t)); into(n.value, t); copy({ b: 7, off: 0 }, t, size(n.value.t)); } alu('mov', 0, 0); ins(0x95); break;
      case 'while': { const go1 = label(), end = label(); put(go1); cond(n.cond, end); loops.push([end, go1]); run(n.body); loops.pop(); go(go1); put(end); break; }
      case 'for': {
        const x = alloc(1), z = alloc(1), go1 = label(), next = label(), end = label(), s = signed(n.a.t) ? 'js' : 'j';
        scalar(n.b); save(z, 0); scalar(n.a); save(x, 0); put(go1); load(0, x); load(1, z); jump(s + (n.inc ? 'gt' : 'ge'), 0, '1', end); save(F.locals[n.slot], 0);
        loops.push([end, next]); run(n.body); loops.pop(); put(next); load(0, x); if (n.inc) { load(1, z); jump('jeq', 0, '1', end); } alu('add', 0, 1); save(x, 0); go(go1); put(end); break;
      }
      case 'each': {
        const d = T.get(n.list.t), w = size(d.el), l = alloc(size(n.list.t)), i = alloc(1), a = alloc(1), go1 = label(), next = label(), end = label(); into(n.list, l); alu('mov', 0, 0); save(i, 0); address(0, l); save(a, 0);
        put(go1); load(0, i); jump('jge', 0, d.n, end); copy(F.locals[n.slot], { via: a.off, on: 10, off: 0 }, w); loops.push([end, next]); run(n.body); loops.pop();
        put(next); load(0, i); alu('add', 0, 1); save(i, 0); load(0, a); alu('add', 0, w * 8); save(a, 0); go(go1); put(end); break;
      }
      case 'break': go(loops.at(-1)?.[0] ?? big('There’s no loop to break out of', n.at)); break;
      case 'continue': go(loops.at(-1)?.[1] ?? big('There’s no loop to continue', n.at)); break;
      default: if (n.t && n.t !== 'never') into(n, d ?? alloc(size(n.t))); else if (n.fn) invoke(n); else if (n.cash) money(n); else big('Blud can’t compile this yet', n.at);
    }
    top = keep;
  });
  function money(n) { const a = alloc(1), v = n.args[0].value; scalar(v); save(a, 0); const p = place(n.on); load(0, p); load(1, a); if (n.cash === 'take') { alu('add', 0, '1'); jump('jlt', 0, '1', trap('over')); } else { jump('jgt', 1, '0', trap('funds')); alu('sub', 0, '1'); } save(p, 0); }
  const value = (n, d) => d && n.t && n.t !== 'never' ? into(n, d) : run(n, d);

  /* ---------- functions ---------- */
  function plan(f) { if (f.plan) return f.plan; let o = 0; const params = f.params.map(p => { const r = { mut: p.mut, t: p.t, off: o }; o += 8 * (p.mut ? 1 : size(p.t)); return r; }); return f.plan = { params, argSize: o / 8, ret: f.ret }; }
  const starts = {}, open = at => { top = high = 0; traps = {}; loops = []; F = { params: [], locals: {}, at }; };
  const close = () => { for (const [k, l] of Object.entries(traps)) { put(l); if (k !== 'up') alu('mov', 0, TRAP[k] ?? +k); ins(0x95); } };
  function func(name) {
    const f = P.fns.get(name), G = plan(f); starts[name] = code.length; from = f.d.at.line; open(f.d.at); F.params = G.params;
    for (const [s, t] of Object.entries(f.slots)) F.locals[s] = alloc(size(t));
    alu('mov', 6, '1'); if (f.ret) alu('mov', 7, '2');
    if (f.ret) { const t = alloc(size(f.ret)); value(f.body, t); if (f.body.t !== 'never') copy({ b: 7, off: 0 }, t, size(f.ret)); } else run(f.body);
    alu('mov', 0, 0); ins(0x95); close();
  }

  /* ---------- the entrypoint ---------- */
  const S = size(P.state), M = P.money, head = headOf(P), space = head + S * 8, DATA = 96;
  if (space > 8192) big('The state is too big: Blud allows 8 KB');
  starts['@entry'] = 0; open({ line: 1, col: 1 });
  const no = k => trap(String(k));
  {
    const A1 = DATA + space + 10240 + 8;
    alu('mov', 6, '1'); ld(0, 6, 0); jump('jne', 0, M === 'token' ? 6 : M ? 3 : P.signed ? 2 : 1, no(11)); ld(0, 6, 8, 1); jump('jne', 0, 255, no(11));
    ld(0, 6, 88); jump('jne', 0, space, no(14)); ld(0, 6, 10, 1); jump('jeq', 0, 0, no(13));
    alu('mov', 8, '6'); alu('add', 8, A1);
    let by; const held = { b: 6, off: DATA + 8 }, spot = []; const next = () => { ld(0, 8, 80); alu('add', 0, 7); alu('and', 0, -8); alu('add', 8, '0'); alu('add', 8, 88 + 10240 + 8); };
    if (P.signed) { ld(0, 8, 0, 1); jump('jne', 0, 255, no(11)); ld(0, 8, 1, 1); jump('jeq', 0, 0, no(17)); by = alloc(4); for (let i = 0; i < 4; i++) { ld(0, 8, 8 + i * 8); save(at(by, i * 8), 0); } if (M) save(spot[0] = alloc(1), 8); next(); }
    // The other accounts money needs, each a different one. The program that moves it must be the real one.
    const same32 = (r, off, bytes) => { const v = new DataView(bytes.buffer, bytes.byteOffset, 32); for (let i = 0; i < 4; i++) { ld(0, r, off + i * 8); set(1, v.getBigInt64(i * 8, true)); jump('jne', 0, '1', no(18)); } };
    if (M) { for (let i = 1; i < (M === 'token' ? 5 : 2); i++) { ld(0, 8, 0, 1); jump('jne', 0, 255, no(11)); save(spot[i] = alloc(1), 8); if (i === (M === 'token' ? 4 : 1)) same32(8, 8, M === 'token' ? TOKEN : new Uint8Array(32)); next(); } }
    ld(1, 8, 0); alu('add', 8, 8); alu('mov', 9, '8'); alu('add', 9, '1'); // r8 = data, r9 = its end, where the program's address sits
    for (let i = 0; i < 4; i++) { ld(0, 6, 48 + i * 8); ld(1, 9, i * 8); jump('jne', 0, '1', no(12)); }
    const take = (n, neg) => { alu('mov', 1, '8'); alu('add', 1, n); jump('jgt', 1, '9', no(10)); ld(0, 8, 0, n); if (neg && n < 8) { alu('lsh', 0, 64 - n * 8); alu('arsh', 0, 64 - n * 8); } alu('mov', 8, '1'); };
    const call = (name, a, ret) => { address(1, a); if (ret) ret(); ins(0x85, 0, 1, 0, 0, { fn: name }); jump('jne', 0, 0, traps.up ??= label()); };
    const read = (t, d) => {
      const q = T.get(t);
      if (t === 'bool') { take(1); jump('jgt', 0, 1, no(10)); save(d, 0); } else if (!q) { take(bits(t) / 8, signed(t)); save(d, 0); }
      else if (q.k === 'list') for (let i = 0; i < q.n; i++) read(q.el, at(d, i * size(q.el) * 8));
      else if (q.k === 'text') { // a length, then 32 bytes with nothing after the text
        take(1); jump('jgt', 0, 32, no(10)); save(d, 0); for (let i = 0; i < 4; i++) { const ok = label(), some = label(); take(8); save(at(d, 8 + i * 8), 0); load(1, d); jump('jge', 1, i * 8 + 8, ok); if (i) { jump('jgt', 1, i * 8, some); jump('jne', 0, 0, no(10)); go(ok); put(some); alu('sub', 1, i * 8); } else { const z = label(); jump('jne', 1, 0, z); jump('jne', 0, 0, no(10)); go(ok); put(z); } alu('lsh', 1, 3); alu('rsh', 0, '1'); jump('jne', 0, 0, no(10)); put(ok); }
      }
      else if (q.k === 'struct') for (const f of q.fields) read(f.t ?? 'u64', at(d, offset(q.fields, f.name)));
      else { take(1); choose(q, d); }
    };
    const choose = (q, d) => { // r0 = which variant
      save(d, 0); alu('mov', 1, 0); for (let i = 1; i < size(q.name); i++) save(at(d, i * 8), 1);
      const end = label(); q.variants.forEach((v, i) => { const next = label(); load(0, d); jump('jne', 0, i, next); for (const f of v.fields) read(f.t, at(d, 8 + offset(v.fields, f.name))); go(end); put(next); }); go(no(10)); put(end);
    };
    const begin = label(), state = { b: 6, off: DATA + head }; take(1); jump('jeq', 0, 0, begin);
    // apply
    set(1, MAGIC); ld(2, 6, DATA); jump('jne', 2, '1', no(15)); alu('sub', 0, 1);
    const act = alloc(size(P.action)); choose(T.get(P.action), act); jump('jne', 8, '9', no(10));
    if (M === 'token') { load(3, spot[2]); for (let i = 0; i < 4; i++) { ld(0, 3, 8 + i * 8); ld(1, 6, DATA + 16 + i * 8); jump('jne', 0, '1', no(18)); } }
    const was = M && alloc(1); if (M) { load(0, held); save(was, 0); }
    const before = guard && alloc(S); if (guard) copy(before, state, S);
    const G = plan(P.fns.get('apply')), a = alloc(G.argSize); address(0, state); save(a, 0); copy(at(a, 8), act, size(P.action)); if (P.signed) copy(at(a, 8 + 8 * size(P.action)), by, 4); if (M) { address(0, held); save(at(a, 8 + 8 * size(P.action) + 32), 0); }
    call('apply', a);
    if (guard) { const C = plan(P.fns.get('check')), c = alloc(C.argSize); [[before, S], [state, S], [act, size(P.action)], [by, 4], [held, 1]].slice(0, C.params.length).forEach(([p, n], i) => copy(at(c, C.params[i].off), p, n)); call('check', c); }
    if (M) settle(was, held, spot);
    alu('mov', 0, 0); ins(0x95);
    // start
    put(begin); const bump = M === 'token' && alloc(1); if (bump) { take(1); save(bump, 0); }
    jump('jne', 8, '9', no(10)); ld(0, 6, DATA); jump('jne', 0, 0, no(16)); if (bump) openVault(bump, spot);
    const b = P.startsSigned ? by : alloc(1); call('start', b, () => address(2, state)); set(0, MAGIC); st(6, DATA, 0); alu('mov', 0, 0); ins(0x95);
    close();
  }
  // Moves the difference between what was held before and what is held now, in one transfer.
  function settle(was, held, spot) {
    const n = alloc(1), pay = label(), end = label(), token = M === 'token'; load(0, held); load(1, was); jump('jeq', 0, '1', end); jump('jlt', 0, '1', pay);
    alu('sub', 0, '1'); save(n, 0); transfer(n, spot, token ? [1, 2, 0] : [0, -1], 0); go(end);
    put(pay); alu('sub', 1, '0'); save(n, 1);
    if (token) transfer(n, spot, [2, 1, 3], 1); else { load(1, n); ld(0, 6, 80); jump('jlt', 0, '1', trap('funds')); alu('sub', 0, '1'); st(6, 80, 0); load(3, spot[0]); ld(0, 3, 72); alu('add', 0, '1'); st(3, 72, 0); }
    put(end);
  }
  function whereIs(r, spot, i) { if (i < 0) { alu('mov', r, '6'); alu('add', r, 8); } else load(r, spot[i]); }
  // One call to the System or Token program. who lists the accounts; the last one signs for tokens, the first for SOL.
  function transfer(n, spot, who, own) {
    const token = M === 'token', data = alloc(2), metas = alloc(who.length * 2), infos = alloc(who.length * 7), ix = alloc(5), signs = token ? who.length - 1 : 0;
    load(0, n); alu('mov', 1, '0'); if (token) { alu('lsh', 0, 8); alu('or', 0, 3); alu('rsh', 1, 56); } else { alu('lsh', 0, 32); alu('or', 0, 2); alu('rsh', 1, 32); } save(data, 0); save(at(data, 8), 1);
    who.forEach((w, i) => {
      const m = at(metas, i * 16), f = at(infos, i * 56); whereIs(3, spot, w);
      alu('mov', 0, '3'); alu('add', 0, 8); save(m, 0); save(f, 0); alu('mov', 0, (token && i === 2 ? 0 : 1) | (i === signs ? 256 : 0)); save(at(m, 8), 0);
      alu('mov', 0, '3'); alu('add', 0, 72); save(at(f, 8), 0); ld(0, 3, 80); save(at(f, 16), 0); alu('mov', 0, '3'); alu('add', 0, 88); save(at(f, 24), 0); alu('mov', 0, '3'); alu('add', 0, 40); save(at(f, 32), 0); alu('mov', 0, 0); save(at(f, 40), 0);
      ld(0, 3, 0); alu('rsh', 0, 8); alu('and', 0, 0xffffff); save(at(f, 48), 0);
    });
    load(0, spot[token ? 4 : 1]); alu('add', 0, 8); save(ix, 0); address(0, metas); save(at(ix, 8), 0); set(0, BigInt(who.length)); save(at(ix, 16), 0); address(0, data); save(at(ix, 24), 0); set(0, token ? 9n : 12n); save(at(ix, 32), 0);
    let sig; if (own) { const seeds = seedList({ b: 6, off: DATA + 48 }); sig = alloc(2); address(0, seeds); save(sig, 0); set(0, 2n); save(at(sig, 8), 0); }
    address(1, ix); address(2, infos); alu('mov', 3, who.length); if (sig) { address(4, sig); alu('mov', 5, 1); } else { alu('mov', 4, 0); alu('mov', 5, 0); }
    ins(0x85, 0, 0, 0, -1, { sys: 'sol_invoke_signed_c' }); jump('jne', 0, 0, traps.up ??= label());
  }
  function seedList(bump) { const s = alloc(4); alu('mov', 0, '6'); alu('add', 0, 16); save(s, 0); set(0, 32n); save(at(s, 8), 0); address(0, bump); save(at(s, 16), 0); set(0, 1n); save(at(s, 24), 0); return s; }
  // The vault must be a clean token account that only this program can sign for. Its address is kept for good.
  function openVault(bump, spot) {
    const bad = trap('18'), key = alloc(4), seeds = seedList(bump); address(1, seeds); alu('mov', 2, 2); alu('mov', 3, '9'); address(4, key); ins(0x85, 0, 0, 0, -1, { sys: 'sol_create_program_address' }); jump('jne', 0, 0, bad);
    load(3, spot[2]); const v = new DataView(TOKEN.buffer); for (let i = 0; i < 4; i++) { ld(0, 3, 40 + i * 8); set(1, v.getBigInt64(i * 8, true)); jump('jne', 0, '1', bad); }
    ld(0, 3, 80); jump('jne', 0, 165, bad); for (let i = 0; i < 4; i++) { ld(0, 3, 88 + 32 + i * 8); load(1, at(key, i * 8)); jump('jne', 0, '1', bad); }
    ld(0, 3, 88 + 72, 1); jump('jne', 0, 0, bad); ld(0, 3, 88 + 108, 1); jump('jne', 0, 1, bad); ld(0, 3, 88 + 129, 1); jump('jne', 0, 0, bad);
    for (let i = 0; i < 4; i++) { ld(0, 3, 8 + i * 8); st(6, DATA + 16 + i * 8, 0); } load(0, bump); st(6, DATA + 48, 0);
  }
  const done = new Set(); for (let more = true; more;) { more = false; for (const c of [...code]) if (c.fn && !done.has(c.fn)) { done.add(c.fn); func(c.fn); more = true; } }
  code.forEach((c, i) => { if (c.to) { c.off = where[c.to] - i - 1; if (c.off > 32767 || c.off < -32768) big('This program is too long for one jump'); } if (c.fn) c.imm = starts[c.fn] - i - 1; if (c.sys) c.imm = murmur(c.sys); });

  const text = new Uint8Array(code.length * 8), v = new DataView(text.buffer);
  code.forEach((c, i) => { text[i * 8] = c.op; text[i * 8 + 1] = c.dst | c.src << 4; v.setInt16(i * 8 + 2, c.off, true); v.setInt32(i * 8 + 4, c.imm, true); });
  const calls = code.flatMap((c, i) => c.sys ? [[i, c.sys]] : []), elf = wrapElf(text), idl = describe();
  return { program: P, elf, text, calls: new Map(calls), asm: listing(code, starts).text, rows: listing(code, starts).rows, map: memory(), idl, space, guard, instructions: code.length };

  // Where every value of the state sits in its account.
  function memory() { const out = [{ at: 0, size: 8, name: 'marker', type: 'u64' }, ...M ? [{ at: 8, size: 8, name: 'money held', type: 'u64' }] : [], ...M === 'token' ? [{ at: 16, size: 32, name: 'vault', type: 'Key' }, { at: 48, size: 8, name: 'vault bump', type: 'u64' }] : []]; (function walk(t, name, o) { const d = T.get(t); if (!d) out.push({ at: o, size: 8, name, type: t }); else if (d.k === 'list' && T.has(d.el) && d.n <= 32) for (let i = 0; i < d.n; i++) walk(d.el, `${name}[${i}]`, o + i * size(d.el) * 8); else if (t === 'Key') out.push({ at: o, size: 32, name, type: 'Key' }); else if (d.k === 'struct') for (const f of d.fields) walk(f.t ?? 'u64', name ? `${name}.${f.name}` : f.name, o + offset(d.fields, f.name)); else out.push({ at: o, size: size(t) * 8, name, type: t }); })(P.state, '', head); return out; }

  function describe() {
    const plain = t => t.replace(/\W+/g, '_').replace(/^_|_$/g, ''), ty = t => { const d = T.get(t); return !d || d.k === 'text' ? t : d.k === 'list' ? { list: ty(d.el), length: d.n } : { defined: plain(t) }; }, name = (P.state[0].toLowerCase() + P.state.slice(1));
    const accounts = [{ name, writable: true, signer: false }, ...P.signed ? [{ name: 'by', writable: M === 'sol', signer: true }] : [], ...{ sol: [{ name: 'system_program', writable: false, signer: false }], token: [{ name: 'by_tokens', writable: true, signer: false }, { name: 'vault', writable: true, signer: false }, { name: 'vault_authority', writable: false, signer: false }, { name: 'token_program', writable: false, signer: false }] }[M] ?? []];
    return { format: 'blud-idl-1', name, ...M && { money: M }, instructions: [{ name: 'start', tag: 0, accounts, args: M === 'token' ? [{ name: 'bump', type: 'u8' }] : [] }, ...T.get(P.action).variants.map((x, i) => ({ name: x.name, tag: i + 1, accounts, args: x.fields.map(f => ({ name: /^\d/.test(f.name) ? 'value' + (f.name === '0' && x.fields.length === 1 ? '' : f.name) : f.name, type: ty(f.t) })) }))],
      state: { type: P.state, space, header: head }, types: [...T.values()].filter(d => /struct|enum/.test(d.k) && !d.money && d.name !== 'Key' && d.name !== P.action).map(d => d.k === 'struct' ? { name: plain(d.name), kind: 'struct', fields: d.fields.map(f => ({ name: f.name, type: ty(f.t) })) } : { name: plain(d.name), kind: 'enum', variants: d.variants.map(x => ({ name: x.name, fields: x.fields.map(f => ({ name: f.name, type: ty(f.t) })) })) }),
      errors: [...Object.entries(ERRORS).map(([c, message]) => ({ code: +c, message })), ...errors.map(e => ({ code: e.code, name: e.name }))] };
  }
}

const hex = n => (n < 0 ? '-0x' : '0x') + Math.abs(n).toString(16), sgn = n => (n < 0 ? ' - ' : ' + ') + Math.abs(n);
function listing(code, starts) {
  const names = Object.fromEntries(Object.entries(starts).map(([k, i]) => [i, k === '@entry' ? 'entrypoint' : k])), targets = new Set(code.flatMap((c, i) => c.to ? [i + 1 + c.off] : [])), op = Object.fromEntries(Object.entries({ ...ALU }).map(([k, v]) => [v, k])), jp = Object.fromEntries(Object.entries(JMP).map(([k, v]) => [v, k]));
  const rows = code.flatMap((c, i) => {
    if (c.half) return []; let t; const o = c.op, cls = o & 7;
    if (o === 0x18) t = `lddw r${c.dst}, 0x${c.wide.toString(16)}`; else if (o === 0x95) t = 'exit'; else if (o === 0x85) t = c.sys ? `syscall ${c.sys}` : `call ${c.fn}`; else if (o === 0x87) t = `neg64 r${c.dst}`;
    else if (cls === 1) t = `ldx${{ 0x71: 'b', 0x69: 'h', 0x61: 'w', 0x79: 'dw' }[o]} r${c.dst}, [r${c.src}${sgn(c.off)}]`; else if (o === 0x7b) t = `stxdw [r${c.dst}${sgn(c.off)}], r${c.src}`;
    else if (cls === 7) t = `${op[o & ~8]}64 r${c.dst}, ${o & 8 ? 'r' + c.src : hex(c.imm)}`; else if (o === 5) t = `ja L${i + 1 + c.off}`; else t = `${jp[o & ~8]} r${c.dst}, ${o & 8 ? 'r' + c.src : hex(c.imm)}, L${i + 1 + c.off}`;
    return [{ i, text: t, line: c.line, size: o === 0x18 ? 16 : 8, name: names[i], label: targets.has(i) ? `L${i}` : null }];
  });
  return { rows, text: rows.flatMap(r => [...r.name ? [`${r.i ? '\n' : ''}${r.name}:`] : [], ...r.label ? [`${r.label}:`] : [], '    ' + r.text]).join('\n') + '\n' };
}
// Version 3 files are strict: a header, one entry saying where the code loads, then the code.
function wrapElf(text) {
  const at = 120, code = 1n << 32n, out = new Uint8Array(at + text.length), v = new DataView(out.buffer), q = (o, n) => v.setBigUint64(o, BigInt(n), true), w = (o, n) => v.setUint32(o, n, true), h = (o, n) => v.setUint16(o, n, true);
  out.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); h(16, 3); h(18, 247); w(20, 1); q(24, code); q(32, 64); w(48, 3); h(52, 64); h(54, 56); h(56, 1); h(58, 64);
  w(64, 1); w(68, 1); q(72, at); q(80, code); q(88, code); q(96, text.length); q(104, text.length); q(112, 8);
  out.set(text, at); return out;
}
// Solana's own functions are called by the 32-bit Murmur3 hash of their name.
export function murmur(name) {
  const b = new TextEncoder().encode(name), m = Math.imul, rot = (x, n) => x << n | x >>> 32 - n; let h = 0, i = 0;
  for (; i + 4 <= b.length; i += 4) { h ^= m(rot(m(b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24, 0xcc9e2d51), 15), 0x1b873593); h = m(rot(h, 13), 5) + 0xe6546b64 | 0; }
  let k = 0; for (let j = b.length - 1; j >= i; j--) k = k << 8 | b[j]; if (i < b.length) h ^= m(rot(m(k, 0xcc9e2d51), 15), 0x1b873593);
  h ^= b.length; h = m(h ^ h >>> 16, 0x85ebca6b); h = m(h ^ h >>> 13, 0xc2b2ae35); return h ^ h >>> 16;
}
export const sha256 = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- data in and out ---------- */
export function encode(P, action, bump = 255) { // instruction data; null means start
  if (!action) return new Uint8Array(P.money === 'token' ? [0, bump] : [0]); const out = [], d = P.types.get(P.action), i = d.variants.findIndex(v => v.name === action.$tag); out.push(i + 1);
  const num = (n, w) => { for (let k = 0n; k < w; k += 8n) out.push(Number(BigInt.asUintN(64, n) >> k & 255n)); };
  const put = (t, v) => { const q = P.types.get(t); if (t === 'bool') out.push(+v); else if (!q) num(v, BigInt(t.slice(1))); else if (q.k === 'list') v.forEach(x => put(q.el, x)); else if (q.k === 'text') { const b = new TextEncoder().encode(v), w = new Uint8Array(32); if (b.length > 32) throw new Error('Text can hold up to 32 bytes'); w.set(b); out.push(b.length, ...w); } else if (q.k === 'struct') for (const f of q.fields) put(f.t ?? 'u64', v[f.name]); else { const j = q.variants.findIndex(x => x.name === v.$tag); out.push(j); for (const f of q.variants[j].fields) put(f.t, v[f.name]); } };
  for (const f of d.variants[i].fields) put(f.t, action[f.name]); return new Uint8Array(out);
}
export function decodeState(P, data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), T = P.types, size = t => T.get(t)?.size ?? 1;
  const get = (t, o) => { const q = T.get(t); if (t === 'bool') return v.getBigUint64(o, true) !== 0n; if (!q) return signed(t) ? v.getBigInt64(o, true) : v.getBigUint64(o, true); if (q.k === 'list') return Array.from({ length: q.n }, (_, i) => get(q.el, o + i * size(q.el) * 8)); if (q.k === 'text') return new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + o + 8, Number(v.getBigUint64(o, true)))); const r = {}; let fs = q.fields; if (q.k === 'enum') { const x = q.variants[Number(v.getBigUint64(o, true))]; r.$tag = x.name; fs = x.fields; o += 8; } for (const f of fs) { r[f.name] = get(f.t ?? 'u64', o); o += 8 * size(f.t); } return r; };
  const s = get(P.state, headOf(P)); if (P.money) s['@held'] = v.getBigUint64(8, true); return s;
}
