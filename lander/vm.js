// A small sBPF v3 machine: runs one instruction of a compiled program and counts compute units.
const IN = 0x400000000n, STACK = 0x200000000n, MASK = (1n << 64n) - 1n;
// Any list of accounts: { key, signer, writable, owner, lamports, data }. Offsets of each account come back too.
export function inputs(accounts, ix, program) {
  const pad = n => (n + 7) & ~7, seen = new Map(), out = new Uint8Array(16 + ix.length + 32 + accounts.reduce((n, a) => n + 88 + pad(a.data.length) + 10248, 0)), v = new DataView(out.buffer), at = []; v.setBigUint64(0, BigInt(accounts.length), true); let o = 8;
  accounts.forEach((a, i) => { const k = a.key.join(); at.push(o); if (seen.has(k)) { out[o] = seen.get(k); o += 8; return; } seen.set(k, i); out.set([255, +!!a.signer, +!!a.writable], o); out.set(a.key, o + 8); out.set(a.owner, o + 40); v.setBigUint64(o + 72, BigInt(a.lamports), true); v.setBigUint64(o + 80, BigInt(a.data.length), true); out.set(a.data, o + 88); o += 88 + pad(a.data.length) + 10248; });
  v.setBigUint64(o, BigInt(ix.length), true); out.set(ix, o + 8); out.set(program, o + 8 + ix.length); return { mem: out.slice(0, o + 40 + ix.length), at };
}
export function input({ data, owner, writable = true, by, ix, program }) { // Solana's aligned input layout
  const n = by ? 2 : 1, out = new Uint8Array(8 + (88 + 10240 + 8) * n + data.length + 8 + ix.length + 32), v = new DataView(out.buffer); v.setBigUint64(0, BigInt(n), true); let o = 8;
  const acc = (sign, write, key, own, d) => { out.set([255, +sign, +write], o); out.set(key, o + 8); out.set(own, o + 40); v.setBigUint64(o + 80, BigInt(d.length), true); out.set(d, o + 88); o += 88 + d.length + 10240 + 8; };
  acc(false, writable, new Uint8Array(32).fill(9), owner ?? program, data); if (by) acc(by.signer ?? true, false, by.key, new Uint8Array(32), new Uint8Array());
  v.setBigUint64(o, BigInt(ix.length), true); out.set(ix, o + 8); out.set(program, o + 8 + ix.length); return out;
}
export function execute(text, mem, limit = 200_000, { calls, authority } = {}) {
  const T = new DataView(text.buffer, text.byteOffset, text.byteLength), M = new DataView(mem.buffer, mem.byteOffset, mem.byteLength), stack = new Uint8Array(64 * 4096), K = new DataView(stack.buffer), r = new Array(11).fill(0n), frames = [];
  r[1] = IN; r[10] = STACK + 4096n; let pc = 0, used = 0; const s = BigInt.asIntN, u = x => x & MASK;
  const at = (a, n) => { a = u(a); if (a >= IN && a + BigInt(n) <= IN + BigInt(mem.length)) return [M, Number(a - IN)]; if (a >= STACK && a + BigInt(n) <= STACK + BigInt(stack.length)) return [K, Number(a - STACK)]; throw new Error(`Access violation at 0x${a.toString(16)}`); };
  // The two Solana functions Blud programs call. Moving money here follows the System and Token programs' own rules.
  const q = a => { const [m, o] = at(a, 8); return m.getBigUint64(o, true); }, raw = (a, n) => { const [m, o] = at(a, n); return new Uint8Array(m.buffer, m.byteOffset + o, n); }, hex = a => raw(a, 32).join();
  function system(name) {
    r[0] = 0n; if (name === 'sol_create_program_address') { used += 1500; const a = authority(raw(q(r[1]), 32), raw(q(r[1] + 16n), 1)[0], raw(r[3], 32)); if (a) raw(r[4], 32).set(a); else r[0] = 1n; return; }
    used += 1000; const program = hex(q(r[1])), metas = q(r[1] + 8n), n = Number(q(r[1] + 16n)), data = q(r[1] + 24n); let signer = null;
    if (r[5]) { const s = q(r[4]); signer = authority(raw(q(s), 32), raw(q(s + 16n), 1)[0], raw(IN + BigInt(mem.length - 32), 32)); }
    const who = Array.from({ length: n }, (_, i) => { const m = metas + BigInt(i * 16), k = hex(q(m)), f = Array.from({ length: Number(r[3]) }, (_, j) => r[2] + BigInt(j * 56)).find(f => hex(q(f)) === k), flags = q(m + 8n), have = q(f + 48n); if (flags & 256n && !(have & 1n) && signer?.join() !== k || flags & 1n && !(have >> 8n & 1n)) return null; return { k, lamports: q(f + 8n), data: q(f + 24n), owner: hex(q(f + 32n)) }; });
    if (who.includes(null)) return { error: 'privilege escalation' };
    if (program === new Uint8Array(32).join()) { used += 150; const v = q(data) >> 32n | (q(data + 8n) & 0xffffffffn) << 32n, [a, b] = who, have = q(a.lamports), [m, o] = at(a.lamports, 8), [m2, o2] = at(b.lamports, 8); if (have < v) return { code: 1n, outside: true }; m.setBigUint64(o, have - v, true); m2.setBigUint64(o2, q(b.lamports) + v, true); return; }
    const v = q(data) >> 8n | (q(data + 8n) & 255n) << 56n, [a, b, c] = who; if (a.owner !== program || b.owner !== program) return { error: 'not a token account' }; if (hex(a.data) !== hex(b.data)) return { code: 3n, outside: true }; const have = q(a.data + 64n); if (have < v) return { code: 1n, outside: true }; if (hex(a.data + 32n) !== c.k) return { code: 4n, outside: true };
    const [m, o] = at(a.data + 64n, 8), [m2, o2] = at(b.data + 64n, 8); m.setBigUint64(o, have - v, true); m2.setBigUint64(o2, q(b.data + 64n) + v, true);
  }
  for (;;) {
    if (++used > limit) return { error: 'ran out of compute units', used }; if (pc * 8 >= text.length) throw new Error('Ran off the end');
    const o = pc * 8, op = text[o], d = text[o + 1] & 15, x = text[o + 1] >> 4, off = T.getInt16(o + 2, true), imm = T.getInt32(o + 4, true), c = op & 7; pc++;
    if (op === 0x18) { r[d] = BigInt(imm >>> 0) | BigInt(T.getUint32(pc * 8 + 4, true)) << 32n; pc++; continue; }
    if (op === 0x95) { if (!frames.length) return { code: r[0], used }; const f = frames.pop(); pc = f.pc; r.splice(6, 5, ...f.keep); continue; }
    if (op === 0x85 && calls?.has(pc - 1)) { const e = system(calls.get(pc - 1)); if (e) return { ...e, used }; continue; }
    if (op === 0x85) { frames.push({ pc, keep: r.slice(6) }); if (frames.length >= 64) return { error: 'too many nested calls', used }; r[10] += 4096n; pc += imm; continue; }
    if (c === 1) { const n = { 0x71: 1, 0x69: 2, 0x61: 4, 0x79: 8 }[op], [m, a] = at(r[x] + BigInt(off), n); r[d] = n === 8 ? m.getBigUint64(a, true) : BigInt(n === 4 ? m.getUint32(a, true) : n === 2 ? m.getUint16(a, true) : m.getUint8(a)); continue; }
    if (op === 0x7b) { const [m, a] = at(r[d] + BigInt(off), 8); m.setBigUint64(a, r[x], true); continue; }
    const b = op & 8 ? r[x] : u(BigInt(imm)), a = r[d];
    if (op === 0x87) { r[d] = u(-a); continue; }
    if (c === 7) { const k = op >> 4; if ((k === 3 || k === 9) && !b) throw new Error('Division by zero'); r[d] = u(k === 0 ? a + b : k === 1 ? a - b : k === 2 ? a * b : k === 3 ? a / b : k === 4 ? a | b : k === 5 ? a & b : k === 6 ? a << (b & 63n) : k === 7 ? a >> (b & 63n) : k === 9 ? a % b : k === 10 ? a ^ b : k === 11 ? b : s(64, a) >> (b & 63n)); continue; }
    const j = op >> 4, S = s(64, a), B = s(64, b); if (j === 0 || (j === 1 ? a === b : j === 2 ? a > b : j === 3 ? a >= b : j === 5 ? a !== b : j === 6 ? S > B : j === 7 ? S >= B : j === 10 ? a < b : j === 11 ? a <= b : j === 12 ? S < B : j === 13 ? S <= B : false)) pc += off;
  }
}

// A program with its state account and a wallet for each signer, for running transactions one after another.
export function chain(B, { program = new Uint8Array(32).fill(7), key = new Uint8Array(32).fill(9), authority = () => new Uint8Array(32).fill(8), token, funds = 10n ** 15n } = {}) {
  const M = B.program.money, zero = new Uint8Array(32), rich = new Map(), rent = BigInt(128 + B.space) * 6960n, vault = new Uint8Array(32).fill(6), mint = new Uint8Array(32).fill(5), boss = authority(key, 255, program);
  const purse = (owner, n) => { const d = new Uint8Array(165), v = new DataView(d.buffer); d.set(mint); d.set(owner, 32); v.setBigUint64(64, n, true); d[108] = 1; return d; };
  const me = { data: new Uint8Array(B.space), lamports: rent, vault: M === 'token' ? purse(boss, 0n) : null }, name = k => k.join(), own = k => { if (!rich.has(name(k))) { const t = k.slice(); t[31] = 1; rich.set(name(k), { lamports: funds, tokens: t, purse: M === 'token' ? purse(k, funds) : null }); } return rich.get(name(k)); };
  const accounts = by => { const w = by && own(by), out = [{ key, writable: true, owner: program, lamports: me.lamports, data: me.data }]; if (by) out.push({ key: by, signer: true, writable: M === 'sol', owner: zero, lamports: w.lamports, data: new Uint8Array() });
    if (M === 'sol') out.push({ key: zero, owner: zero, lamports: 1n, data: new Uint8Array(), builtin: true });
    if (M === 'token') out.push({ key: w.tokens, writable: true, owner: token, lamports: 2039280n, data: w.purse }, { key: vault, writable: true, owner: token, lamports: 2039280n, data: me.vault }, { key: boss, owner: zero, lamports: 0n, data: new Uint8Array() }, { key: token, owner: zero, lamports: 1n, data: new Uint8Array(), builtin: true }); return out; };
  const after = (list, { mem, at }) => { const v = new DataView(mem.buffer); return list.map((a, i) => ({ lamports: v.getBigUint64(at[i] + 72, true), data: mem.slice(at[i] + 88, at[i] + 88 + a.data.length) })); };
  return { accounts, own, me, send(ix, by, list = accounts(by)) {
    const box = inputs(list, ix, program), x = execute(B.text, box.mem, 200_000, { calls: B.calls, authority }), ok = x.code === 0n, now = ok ? after(list, box) : list; if (ok) { me.data = now[0].data; me.lamports = now[0].lamports; if (by && M) { const w = own(by); w.lamports = now[1].lamports; if (M === 'token') { w.purse = now[2].data; me.vault = now[3].data; } } }
    return { ...x, ok, list, now };
  } };
}
