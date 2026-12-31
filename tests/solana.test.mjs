// The interpreter and the compiled bytecode must agree on every transaction.
// With --cases it also writes them out for a real Solana runtime: see solana.py.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { compile, Trap, clone, person, drawAct } from '../lander/engine.js';
import { build, encode, decodeState, MAGIC } from '../lander/codegen.js';
import { execute, input } from '../lander/vm.js';
import { examples } from '../lander/examples.js'; import { programs } from './programs.mjs';
const all = { ...Object.fromEntries(examples.map(x => [x.id, x.source])), ...programs };
const out = {}, PID = new Uint8Array(32).fill(7), CODES = { 'division by zero': 2, 'shift out of range': 3, 'list position out of range': 5 };
const key = k => { const b = new Uint8Array(32); if (k) new DataView(b.buffer).setBigUint64(0, k['#0'], true); return b; };
const rng = seed => n => (seed = seed * 48271 % 2147483647) % n;
for (const [name, src] of Object.entries(all).filter(([, s]) => !compile(s).money)) test(`${name}: bytecode agrees with the interpreter`, () => {
  const B = build(src), P = B.program, r = rng(name.length * 7919 + 1), cases = []; let state, ref, most = 0, ok = 0; const seen = new Set();
  const send = (ix, by) => { const mem = input({ data: state, program: PID, ix, by: P.signed ? { key: key(by) } : null }), x = execute(B.text, mem); most = Math.max(most, x.used); return { code: x.error ?? Number(x.code), data: mem.slice(96, 96 + B.space) }; };
  const begin = () => { state = new Uint8Array(B.space); const s = send(new Uint8Array([0]), person(1)); assert.equal(s.code, 0); state = s.data; ref = P.start(); assert.deepEqual(decodeState(P, state), ref); };
  begin();
  for (let i = 0; i < 1500; i++) {
    if (i % 25 === 0) begin();
    const a = drawAct(P, r, Object.values(ref).filter(x => typeof x === 'bigint')), next = clone(ref); let want = 0;
    try { P.apply(next, a); } catch (e) { want = e instanceof Trap ? CODES[e.kind] ?? (/overflow/.test(e.kind) ? 1 : e.kind) : e.value ? B.idl.errors.find(x => x.name === e.value.$tag).code : (() => { throw e; })(); }
    const before = state, ix = encode(P, a), got = send(ix, a['@by']);
    assert.equal(got.code, want, `${i}: ${JSON.stringify(a, (_, v) => typeof v === 'bigint' ? String(v) : v)}`); seen.add(want);
    if (!want) { ref = next; state = got.data; ok++; assert.deepEqual(decodeState(P, state), ref); }
    if (i < 120) cases.push({ before: Buffer.from(before).toString('hex'), ix: Buffer.from(ix).toString('hex'), by: P.signed ? Number(a['@by']['#0']) : 0, code: want, after: Buffer.from(want ? before : got.data).toString('hex') });
  }
  console.log(`# ${name.padEnd(9)} ${String(B.elf.length).padStart(5)} bytes, ${ok} went through, up to ${most} compute units, codes ${[...seen].sort((a, b) => a - b).join(' ')}`);
  out[name] = { elf: Buffer.from(B.elf).toString('hex'), signed: P.signed, startsSigned: P.startsSigned, space: B.space, cases };
});
test('bad accounts and data are refused', () => {
  const B = build(examples.find(x => x.id === 'wallet').source), P = B.program, go = o => Number(execute(B.text, input({ data: new Uint8Array(B.space), program: PID, ix: new Uint8Array([0]), by: { key: key(person(1)) }, ...o })).code);
  const live = new Uint8Array(B.space); new DataView(live.buffer).setBigUint64(0, MAGIC, true);
  assert.equal(go({}), 0); assert.equal(go({ data: live }), 16); assert.equal(go({ ix: encode(P, { $tag: 'Deposit', 0: 1n }) }), 15); assert.equal(go({ owner: new Uint8Array(32) }), 12); assert.equal(go({ writable: false }), 13); assert.equal(go({ data: new Uint8Array(B.space + 8) }), 14); assert.equal(go({ by: { key: key(person(1)), signer: false } }), 17); assert.equal(go({ by: null }), 11);
  for (const ix of [[], [9], [1], [1, 2, 3], [0, 0], [255]]) assert.equal(go({ data: live, ix: new Uint8Array(ix) }), 10, String(ix));
});
test('a guarded build refuses the planted bug on chain', () => {
  const B = build(examples[0].source, { guard: true }), P = B.program; let data = new Uint8Array(B.space); const send = ix => { const mem = input({ data, program: PID, ix }), x = execute(B.text, mem); if (!x.code) data = mem.slice(96, 96 + B.space); return Number(x.code); };
  assert.equal(send(new Uint8Array([0])), 0); assert.equal(send(encode(P, { $tag: 'Deposit', 0: 5n })), 0); assert.equal(send(encode(P, { $tag: 'Lock' })), 0); assert.equal(send(encode(P, { $tag: 'Withdraw', 0: 1n })), 4);
});
test.after?.(() => {}); process.on('exit', () => { if (process.env.CASES) fs.writeFileSync(process.env.CASES, JSON.stringify(out)); });
